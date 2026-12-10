// An adult's PIN on the server: the PATCH that sets, replaces and clears a hash, and the shape of every profile the server sends. The server never
// checks a PIN and looks at a hash only for its shape (docs/profiles-plan.md section 11.2 items 1 and 2, and the unit bullet "Server PATCH").
import { pbkdf2Sync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onRequestGet as listProfiles, onRequestPatch as patchProfile, onRequestPost as addProfile } from "../functions/api/profiles";
import { onRequestPost as register } from "../functions/api/register";
import { call, cookieOf, key, newTestDb } from "./cloud-helpers";
import type { Sent, TestDb } from "./cloud-helpers";

let t: TestDb;
beforeEach(() => {
  t = newTestDb();
});
afterEach(() => vi.restoreAllMocks());

// Made by Node's own PBKDF2, in the format of src/sync/pin.ts, so these tests do not lean on the code that makes hashes.
const hashOf = (pin: string, rounds = 200_000): string => {
  const salt = Buffer.from(Array.from({ length: 16 }, (_, index) => index));
  return `pbkdf2$${rounds}$${salt.toString("base64url")}$${pbkdf2Sync(pin, salt, rounds, 32, "sha256").toString("base64url")}`;
};
const HASH = hashOf("1234", 100_000); // the fewest rounds the format allows: quick
const OTHER = hashOf("4321", 100_000);

async function signUp(username: string): Promise<string> {
  return cookieOf(await call(register, t.env, "/api/register", { body: { username, key: key("a"), code: "family-code" } }));
}
const list = (cookie?: string): Promise<Sent> => call(listProfiles, t.env, "/api/profiles", { method: "GET", cookie });
const add = (cookie: string, body: unknown): Promise<Sent> => call(addProfile, t.env, "/api/profiles", { method: "POST", cookie, body });
const patch = (cookie: string | undefined, body: unknown, env = t.env): Promise<Sent> => call(patchProfile, env, "/api/profiles", { method: "PATCH", cookie, body });
const stored = (): (string | null)[] => (t.raw.prepare("SELECT pin_hash FROM profiles ORDER BY id").all() as { pin_hash: string | null }[]).map((row) => row.pin_hash);

describe("setting, replacing and clearing a PIN", () => {
  it("sets a hash, answers with the profile and its hash, and the list carries it", async () => {
    const ann = await signUp("ann");
    const sent = await patch(ann, { id: 1, pinHash: HASH });
    expect(sent.status).toBe(200);
    expect(sent.body).toEqual({ id: 1, name: "Player", kind: "adult", pinHash: HASH });
    expect(stored()).toEqual([HASH]);
    expect((await list(ann)).body).toEqual({ profiles: [{ id: 1, name: "Player", kind: "adult", pinHash: HASH }] });
  });

  it("replaces a hash with another", async () => {
    const ann = await signUp("ann");
    await patch(ann, { id: 1, pinHash: HASH });
    expect((await patch(ann, { id: 1, pinHash: OTHER })).body.pinHash).toBe(OTHER);
    expect(stored()).toEqual([OTHER]);
  });

  it("clears a hash with null: the answer and the list have no pinHash key at all, and the column is NULL", async () => {
    const ann = await signUp("ann");
    await patch(ann, { id: 1, pinHash: HASH });
    const sent = await patch(ann, { id: 1, pinHash: null });
    expect(sent.status).toBe(200);
    expect(sent.body).toEqual({ id: 1, name: "Player", kind: "adult" });
    expect(Object.keys(sent.body)).toEqual(["id", "name", "kind"]);
    expect(stored()).toEqual([null]);
    expect(Object.keys((await list(ann)).body.profiles[0])).toEqual(["id", "name", "kind"]);
  });

  it("accepts the rounds at both ends of the range and refuses one round either side", async () => {
    const ann = await signUp("ann");
    expect((await patch(ann, { id: 1, pinHash: hashOf("1234", 100_000) })).status).toBe(200);
    expect((await patch(ann, { id: 1, pinHash: hashOf("1234", 1_000_000) })).status).toBe(200);
    expect((await patch(ann, { id: 1, pinHash: hashOf("1234", 99_999) })).status).toBe(400);
    expect((await patch(ann, { id: 1, pinHash: hashOf("1234", 1_000_001) })).status).toBe(400);
    expect(stored()).toEqual([hashOf("1234", 1_000_000)]);
  });

  it("takes the write on a database that stops at migration 0003", async () => {
    t = newTestDb({}, 3);
    const ann = await signUp("ann");
    expect((await patch(ann, { id: 1, pinHash: HASH })).status).toBe(200);
    expect(stored()).toEqual([HASH]);
  });

  it("changes only the profile it names", async () => {
    const ann = await signUp("ann");
    await add(ann, { name: "Mum", kind: "adult" });
    await patch(ann, { id: 2, pinHash: HASH });
    expect(stored()).toEqual([null, HASH]);
  });
});

describe("what a PIN request is refused for", () => {
  it("is another account's profile or one that does not exist: 404, and nothing is written", async () => {
    const ann = await signUp("ann");
    await signUp("bob");
    expect((await patch(ann, { id: 2, pinHash: HASH })).status).toBe(404); // bob's first profile
    expect((await patch(ann, { id: 99, pinHash: HASH })).status).toBe(404);
    expect(stored()).toEqual([null, null]);
  });

  it("is a kid, for a hash and for null, and the table's own CHECK is the second line", async () => {
    const ann = await signUp("ann");
    await add(ann, { name: "Mia", kind: "kid" });
    for (const pinHash of [HASH, null]) {
      const sent = await patch(ann, { id: 2, pinHash });
      expect(sent.status).toBe(400);
      expect(sent.body).toEqual({ error: "A kid profile cannot have a PIN." });
    }
    expect(stored()).toEqual([null, null]);
    expect(() => t.raw.exec(`UPDATE profiles SET pin_hash = '${HASH}' WHERE id = 2`)).toThrow(/CHECK/);
  });

  it("is both a name and a PIN, neither, or a key it does not know", async () => {
    const ann = await signUp("ann");
    for (const body of [{ id: 1, name: "Mia", pinHash: HASH }, { id: 1 }, { id: 1, pinHash: HASH, kind: "kid" }, { id: 1, pinHash: HASH, extra: 1 }, { pinHash: HASH }, { id: "1", pinHash: HASH }, { id: 0, pinHash: HASH }]) {
      expect((await patch(ann, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(stored()).toEqual([null]);
  });

  it("is a hash that is not in the format: wrong type, empty, a prefix, a length, a character, long text", async () => {
    const ann = await signUp("ann");
    const [, rounds, salt, hash] = HASH.split("$") as [string, string, string, string];
    const bad: unknown[] = [
      5,
      true,
      {},
      [],
      [HASH],
      undefined,
      "",
      "1234",
      `argon2$${rounds}$${salt}$${hash}`,
      `pbkdf2$${rounds}$${salt.slice(1)}$${hash}`,
      `pbkdf2$${rounds}$${salt}$${hash}a`,
      `pbkdf2$${rounds}$${salt}$${hash.slice(1)}+`,
      `pbkdf2$0${rounds}$${salt}$${hash}`,
      "x".repeat(500),
    ];
    for (const pinHash of bad) expect((await patch(ann, { id: 1, pinHash })).status, JSON.stringify(pinHash)?.slice(0, 50)).toBe(400);
    expect((await patch(ann, { id: 1, pinHash: "x".repeat(5000) })).status).toBe(413); // over the small body cap, refused before it is read
    expect(stored()).toEqual([null]);
  });

  it("needs a session", async () => {
    await signUp("ann");
    expect((await patch(undefined, { id: 1, pinHash: HASH })).status).toBe(401);
    expect(stored()).toEqual([null]);
  });

  it("never repeats the hash it was sent in an answer or in the log", async () => {
    const ann = await signUp("ann");
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const secret = `pbkdf2$200000$${"A".repeat(22)}$${"B".repeat(42)}`; // one character short: refused
    const refused = await patch(ann, { id: 1, pinHash: secret });
    expect(JSON.stringify(refused.body)).not.toContain(secret);
    const failing = { ...t.env, DB: { ...t.env.DB, prepare: (sql: string) => (/UPDATE profiles SET pin_hash/.test(sql) ? fail() : t.env.DB.prepare(sql)) } };
    const broken = await patch(ann, { id: 1, pinHash: HASH }, failing);
    expect(broken.status).toBe(500);
    expect(JSON.stringify(broken.body)).not.toContain(HASH);
    // a database that does not say one row changed is the other error this route throws: its text is logged too
    const blind = { ...t.env, DB: { ...t.env.DB, prepare: (sql: string) => (/UPDATE profiles SET pin_hash/.test(sql) ? withMeta(t.env.DB.prepare(sql), {}) : t.env.DB.prepare(sql)) } };
    const unsure = await patch(ann, { id: 1, pinHash: HASH }, blind);
    expect(unsure.status).toBe(500);
    expect(JSON.stringify(unsure.body)).not.toContain(HASH);
    expect(log.mock.calls.length).toBeGreaterThan(0); // (the failure was logged, so the check below reads something)
    for (const text of log.mock.calls.flat().map(String)) {
      expect(text).not.toContain(HASH);
      expect(text).not.toContain(secret);
    }
  });

  it("is never read as saved when the database does not say that one row changed (no count, or 0)", async () => {
    const ann = await signUp("ann");
    for (const meta of [{}, { changes: 0 }]) {
      const blind = { ...t.env, DB: { ...t.env.DB, prepare: (sql: string) => (/UPDATE profiles SET pin_hash/.test(sql) ? withMeta(t.env.DB.prepare(sql), meta) : t.env.DB.prepare(sql)) } };
      const sent = await patch(ann, { id: 1, pinHash: HASH }, blind);
      expect(sent.status, JSON.stringify(meta)).toBe(500);
      expect(sent.body).toEqual({ error: "Something went wrong. Please try again." });
    }
  });
});

// A statement whose run() fails, and one whose run() answers with the meta it is given in place of the real one.
function fail(): never {
  throw new Error("the database is down");
}
function withMeta(statement: ReturnType<TestDb["env"]["DB"]["prepare"]>, meta: { changes?: number }): ReturnType<TestDb["env"]["DB"]["prepare"]> {
  const wrap = (inner: typeof statement): typeof statement => ({
    ...inner,
    bind: (...values: unknown[]) => wrap(inner.bind(...values)),
    run: async () => ({ ...(await inner.run()), meta }),
  });
  return wrap(statement);
}

describe("the shape of every profile the server sends", () => {
  it("has pinHash only on an adult that has a PIN: a profile with none has neither pinHash nor pin_hash", async () => {
    const ann = await signUp("ann");
    await add(ann, { name: "Mia", kind: "kid" });
    await add(ann, { name: "Mum", kind: "adult" });
    await patch(ann, { id: 3, pinHash: HASH });
    const { profiles } = (await list(ann)).body;
    expect(profiles).toEqual([
      { id: 1, name: "Player", kind: "adult" },
      { id: 2, name: "Mia", kind: "kid" },
      { id: 3, name: "Mum", kind: "adult", pinHash: HASH },
    ]);
    for (const profile of profiles) expect(profile).not.toHaveProperty("pin_hash");
  });

  it("answers a rename with the hash when the profile has one, and without when it has none", async () => {
    const ann = await signUp("ann");
    await patch(ann, { id: 1, pinHash: HASH });
    expect((await patch(ann, { id: 1, name: "Ann" })).body).toEqual({ id: 1, name: "Ann", kind: "adult", pinHash: HASH });
    await patch(ann, { id: 1, pinHash: null });
    expect((await patch(ann, { id: 1, name: "Annie" })).body).toEqual({ id: 1, name: "Annie", kind: "adult" });
  });

  it("never carries a hash on a new profile (POST)", async () => {
    const ann = await signUp("ann");
    const sent = await add(ann, { name: "Mum", kind: "adult" });
    expect(sent.status).toBe(201);
    expect(sent.body).toEqual({ id: 2, name: "Mum", kind: "adult" });
  });
});
