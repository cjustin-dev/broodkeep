// The PIN on the device's side: the api functions hand back what the parser read, and the list the page holds (Roster) follows the account
// (docs/profiles-plan.md section 11.3, the unit bullets "The fetch path" and "Roster"). The lock's own rules are in lock.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "../src/sync/cloud";
import type { Reply } from "../src/sync/cloud";
import type { Profile } from "../src/sync/profiles";
import { Roster, parseStoredRoster, refreshStored } from "../src/sync/roster";
import type { RosterApi, StoredRoster } from "../src/sync/roster";

const HASH = "pbkdf2$200000$AAECAwQFBgcICQoLDA0ODw$UCb67joTBPxs1iyVkC1ZY0AXft5NUBiXB9OaJnIOj7o";
const OTHER = "pbkdf2$200000$AAECAwQFBgcICQoLDA0ODw$ueuQGmUtyDBBn0yR-0LcNVtOvp2Krps69SlNDDjt4xI";
const ann: Profile = { id: 4, name: "Ann", kind: "adult" };
const mia: Profile = { id: 7, name: "Mia", kind: "kid" };
const ben: Profile = { id: 9, name: "Ben", kind: "adult" };
const LIST = [ann, mia, ben];

describe("the api functions hand back what the parser read", () => {
  let calls: { method: string; url: string; body: string | undefined }[];
  let answer: () => Response;
  beforeEach(() => {
    calls = [];
    answer = () => new Response("{}", { status: 200 });
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      calls.push({ method: init.method ?? "GET", url, body: init.body as string | undefined });
      return answer();
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  const say = (body: unknown, status = 200) => (answer = () => new Response(JSON.stringify(body), { status }));

  it("keeps a good hash and drops a bad one from the list, and a kid's, without refusing the list", async () => {
    const raw = [{ ...ann, pinHash: HASH }, { ...mia, pinHash: HASH }, { ...ben, pinHash: "not-a-hash" }];
    say({ profiles: raw });
    expect(await client.fetchProfiles()).toEqual({ ok: true, value: [{ ...ann, pinHash: HASH }, mia, ben] });
  });

  it("reads the list the way the stored list is read back at the next start", async () => {
    const raw = [{ ...ann, pinHash: HASH }, { ...mia, pinHash: "x" }, { ...ben, pinHash: "pbkdf2$99999$AAECAwQFBgcICQoLDA0ODw$UCb67joTBPxs1iyVkC1ZY0AXft5NUBiXB9OaJnIOj7o" }];
    say({ profiles: raw });
    const fetched = await client.fetchProfiles();
    expect(fetched.ok && fetched.value).toEqual(parseStoredRoster({ username: "ann", list: raw })!.list);
  });

  it("drops a bad hash from the answer to a rename, an add and a new PIN", async () => {
    say({ ...ann, name: "Annie", pinHash: "bad" });
    expect(await client.renameProfile(4, "Annie")).toEqual({ ok: true, value: { ...ann, name: "Annie" } });
    say({ ...ben, pinHash: "bad" }, 201);
    expect(await client.addProfile("Ben", "adult")).toEqual({ ok: true, value: ben });
    say({ ...ann, pinHash: "bad" });
    expect(await client.setPin(4, HASH)).toEqual({ ok: true, value: ann });
  });

  it("keeps a good hash in the answer to a new PIN and a rename", async () => {
    say({ ...ann, pinHash: HASH });
    expect(await client.setPin(4, HASH)).toEqual({ ok: true, value: { ...ann, pinHash: HASH } });
    expect(await client.renameProfile(4, "Ann")).toEqual({ ok: true, value: { ...ann, pinHash: HASH } });
  });

  it("sends a PIN as { id, pinHash }: a string to set it, null to remove it", async () => {
    say({ ...ann, pinHash: HASH });
    await client.setPin(4, HASH);
    say(ann);
    await client.setPin(4, null);
    expect(calls.map((call) => [call.method, call.url, call.body])).toEqual([
      ["PATCH", "/api/profiles", JSON.stringify({ id: 4, pinHash: HASH })],
      ["PATCH", "/api/profiles", JSON.stringify({ id: 4, pinHash: null })],
    ]);
  });

  it("still refuses a list that is not a list, and an answer to a new PIN that is not a profile", async () => {
    for (const body of [{ profiles: "x" }, { profiles: {} }, { profiles: [] }, { profiles: null }, [], null]) {
      say(body);
      expect((await client.fetchProfiles()).ok, JSON.stringify(body)).toBe(false);
    }
    for (const body of [{}, null, { id: 4, name: "Ann" }, [ann]]) {
      say(body);
      expect((await client.setPin(4, HASH)).ok, JSON.stringify(body)).toBe(false);
    }
  });

  it("passes on the server's words and the offline message for a PIN that was refused or not sent", async () => {
    say({ error: "A kid profile cannot have a PIN." }, 400);
    expect(await client.setPin(7, HASH)).toEqual({ ok: false, error: { kind: "refused", message: "A kid profile cannot have a PIN." } });
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("offline");
    });
    expect(await client.setPin(4, HASH)).toMatchObject({ ok: false, error: { kind: "offline" } });
  });
});

// ---- the list the page holds ----

const ok = <T>(value: T) => Promise.resolve({ ok: true as const, value });
const bad = (message: string) => Promise.resolve({ ok: false as const, error: { kind: "refused" as const, message } });
const later = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
};

describe("the list the page holds and the open profile", () => {
  let api: { [K in keyof RosterApi]: ReturnType<typeof vi.fn> };
  let written: StoredRoster[];
  const make = (username: string | null, list: Profile[] | null, openId: number | null = null): Roster =>
    new Roster(username, list, openId, true, api as unknown as RosterApi, { write: async (record) => void written.push(record) });
  beforeEach(() => {
    api = { list: vi.fn(() => ok(LIST)), add: vi.fn(), rename: vi.fn(), setPin: vi.fn() };
    written = [];
  });

  it("reads the open profile from the list: the first when no id is open, the one named otherwise, none when the list is not known", () => {
    expect(make("ann", LIST).openProfile).toBe(ann);
    expect(make("ann", LIST, 9).openProfile).toBe(ben);
    expect(make("ann", LIST, 7).openProfile).toBe(mia);
    expect(make("ann", null).openProfile).toBeNull();
    expect(make("ann", null, 9).openProfile).toBeNull();
    expect(make("ann", LIST, 99).openProfile).toBeNull();
  });

  describe("setting a PIN", () => {
    it("updates the list and the stored record from the server's answer", async () => {
      api.setPin.mockReturnValue(ok({ ...ann, pinHash: HASH }));
      const roster = make("ann", LIST);
      expect(await roster.setPin(4, HASH)).toBeNull();
      expect(api.setPin).toHaveBeenCalledWith(4, HASH);
      expect(roster.list).toEqual([{ ...ann, pinHash: HASH }, mia, ben]);
      expect(written).toEqual([{ username: "ann", list: [{ ...ann, pinHash: HASH }, mia, ben] }]);
    });

    it("removes a PIN with null, and the profile has no pinHash key again", async () => {
      api.setPin.mockReturnValue(ok(ann));
      const roster = make("ann", [{ ...ann, pinHash: HASH }, mia]);
      expect(await roster.setPin(4, null)).toBeNull();
      expect(api.setPin).toHaveBeenCalledWith(4, null);
      expect(roster.list).toEqual([ann, mia]);
      expect("pinHash" in roster.list![0]!).toBe(false);
    });

    it("changes nothing from a refusal or an offline answer, and says what went wrong", async () => {
      api.setPin.mockReturnValue(bad("Cannot reach the server. Your game is still saved on this device."));
      const roster = make("ann", LIST);
      expect(await roster.setPin(4, HASH)).toBe("Cannot reach the server. Your game is still saved on this device.");
      expect(roster.list).toEqual(LIST);
      expect(written).toEqual([]);
    });

    // (the offline text of cloud.ts, "Your game is still saved on this device.", is about the game, which a PIN is not)
    it("says only that the server cannot be reached when it is offline", async () => {
      api.setPin.mockReturnValue(Promise.resolve({ ok: false as const, error: { kind: "offline" as const, message: "Cannot reach the server. Your game is still saved on this device." } }));
      const roster = make("ann", LIST);
      expect(await roster.setPin(4, HASH)).toBe("Cannot reach the server.");
      expect(roster.list).toEqual(LIST);
    });

    it("is one change at a time: a second call while the first is on its way is turned away and sends nothing", async () => {
      const first = later<Reply<Profile>>();
      api.setPin.mockReturnValueOnce(first.promise);
      const roster = make("ann", LIST);
      const sending = roster.setPin(4, HASH);
      expect(await roster.setPin(4, OTHER)).toBe("One moment, the last change is still being saved.");
      expect(api.setPin).toHaveBeenCalledTimes(1);
      first.resolve(await ok({ ...ann, pinHash: HASH }));
      expect(await sending).toBeNull();
      expect(roster.list![0]).toEqual({ ...ann, pinHash: HASH });
    });

    it("drops an answer that arrives after the account changed, and writes nothing for it", async () => {
      const slow = later<Reply<Profile>>();
      api.setPin.mockReturnValueOnce(slow.promise);
      api.list.mockReturnValue(ok([{ id: 11, name: "Zed", kind: "adult" }]));
      const roster = make("ann", LIST);
      const sending = roster.setPin(4, HASH);
      await roster.account("zed"); // signed in as someone else meanwhile: the list is dropped, then the new account's list arrives
      const before = written.length;
      slow.resolve(await ok({ ...ann, pinHash: HASH }));
      expect(await sending).toBe("The account changed while the PIN was being saved. Please check it."); // never null: that would read as "PIN saved"
      expect(roster.list).toEqual([{ id: 11, name: "Zed", kind: "adult" }]);
      expect(written).toHaveLength(before);
    });
  });

  describe("looking at the account", () => {
    it("applies only the newest of two overlapping answers: the older one, released last, is dropped, writes nothing and returns null", async () => {
      const older = later<Reply<Profile[]>>();
      const newer = [ann, { ...mia, name: "Mimi" }];
      api.list.mockReturnValueOnce(older.promise).mockReturnValueOnce(ok(newer));
      const roster = make("ann", null);
      const first = roster.refresh();
      expect(await roster.refresh()).toEqual(newer);
      older.resolve(await ok(LIST));
      expect(await first).toBeNull();
      expect(roster.list).toEqual(newer);
      expect(written).toEqual([{ username: "ann", list: newer }]);
    });

    it("returns the list it applied, and null when the look failed or nobody is signed in", async () => {
      expect(await make("ann", null).refresh()).toEqual(LIST);
      api.list.mockReturnValue(bad("no"));
      expect(await make("ann", LIST).refresh()).toBeNull();
      expect(await make(null, null).refresh()).toBeNull();
    });

    it("returns null when the player signed out or in as someone else while it was on its way", async () => {
      const slow = later<Reply<Profile[]>>();
      api.list.mockReturnValueOnce(slow.promise);
      const roster = make("ann", LIST);
      const looking = roster.refresh();
      await roster.account(null);
      slow.resolve(await ok(LIST));
      expect(await looking).toBeNull();
      expect(roster.list).toBeNull();
    });
  });
});

describe("the start pad's own look at the list", () => {
  let written: StoredRoster[];
  const store = { write: async (record: StoredRoster) => void written.push(record) };
  beforeEach(() => {
    written = [];
  });

  it("keeps the list for the picker, tagged with the username, and returns it", async () => {
    expect(await refreshStored("ann", { list: () => ok(LIST) }, store)).toEqual(LIST);
    expect(written).toEqual([{ username: "ann", list: LIST }]);
  });

  it("returns null and leaves the stored list alone when the look failed", async () => {
    expect(await refreshStored("ann", { list: () => bad("no") }, store)).toBeNull();
    expect(written).toEqual([]);
  });

  it("applies only the newest of two overlapping looks: the older answer, released last, is dropped and writes nothing", async () => {
    const older = later<Reply<Profile[]>>();
    const newer = [ann, mia];
    let asked = 0;
    const api = { list: () => (++asked === 1 ? older.promise : ok(newer)) };
    const first = refreshStored("ann", api, store);
    expect(await refreshStored("ann", api, store)).toEqual(newer);
    older.resolve(await ok(LIST));
    expect(await first).toBeNull();
    expect(written).toEqual([{ username: "ann", list: newer }]);
  });
});
