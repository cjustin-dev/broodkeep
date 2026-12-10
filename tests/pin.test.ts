// A PIN, its hash, and how a profile's `pinHash` is read (src/sync/pin.ts, src/sync/profiles.ts). The lock's decisions are in lock.test.ts.
// The cases are in docs/profiles-plan.md section 11.3 (unit bullets "PIN text", "Hash" and "parseProfile").
import { pbkdf2Sync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PIN_ROUNDS, checkPin, hashPin, isPin } from "../src/sync/pin";
import { PIN_ROUNDS_MAX, PIN_ROUNDS_MIN, isPinHash, parseProfile, parseProfileList, readPinHash } from "../src/sync/profiles";

const SALT = Uint8Array.from({ length: 16 }, (_, index) => index);
// The same text made by Node's own pbkdf2Sync and Buffer, not by the code under test.
const reference = (pin: string, rounds: number, salt: Uint8Array = SALT): string =>
  `pbkdf2$${rounds}$${Buffer.from(salt).toString("base64url")}$${pbkdf2Sync(pin, salt, rounds, 32, "sha256").toString("base64url")}`;
const VECTOR_1234 = "pbkdf2$200000$AAECAwQFBgcICQoLDA0ODw$UCb67joTBPxs1iyVkC1ZY0AXft5NUBiXB9OaJnIOj7o";
const VECTOR_0042 = "pbkdf2$200000$AAECAwQFBgcICQoLDA0ODw$ueuQGmUtyDBBn0yR-0LcNVtOvp2Krps69SlNDDjt4xI";
const FEW = 100_000; // the fewest rounds the checker accepts, to keep the tests quick

describe("a PIN", () => {
  it("is exactly four ASCII digits, leading zeros kept", () => {
    for (const pin of ["1234", "0000", "0042", "9999"]) expect(isPin(pin)).toBe(true);
  });

  it("is refused when it is too short or too long, empty, spaced, not digits, or digits of another script", () => {
    for (const pin of ["123", "12345", "", " 1234", "1234 ", "12 34", "abcd", "12a4", "١٢٣٤", "１２３４", "-123", "1.23"]) {
      expect(isPin(pin), JSON.stringify(pin)).toBe(false);
    }
  });

  it("is text: a number is never a PIN", () => {
    expect(isPin(1234)).toBe(false);
    expect(isPin(42)).toBe(false);
    expect(isPin(null)).toBe(false);
    expect(isPin(undefined)).toBe(false);
  });
});

describe("a PIN hash", () => {
  it("is pbkdf2$rounds$salt$hash with a 22 character salt and a 43 character result", async () => {
    const text = await hashPin("1234");
    const [prefix, rounds, salt, hash, ...rest] = text.split("$");
    expect(prefix).toBe("pbkdf2");
    expect(rounds).toBe("200000");
    expect(salt).toHaveLength(22);
    expect(hash).toHaveLength(43);
    expect(rest).toEqual([]);
    expect(isPinHash(text)).toBe(true);
  });

  it("matches a fixed vector computed by Node's pbkdf2Sync at 200,000 rounds", async () => {
    expect(PIN_ROUNDS).toBe(200_000);
    expect(await hashPin("1234", undefined, SALT)).toBe(VECTOR_1234);
    expect(await hashPin("0042", undefined, SALT)).toBe(VECTOR_0042);
    expect(await hashPin("1234", 100_000, SALT)).toBe(reference("1234", 100_000));
  });

  it("is different each time for one PIN (a random salt), and each still checks", async () => {
    const first = await hashPin("1234", FEW);
    const second = await hashPin("1234", FEW);
    expect(first).not.toBe(second);
    expect(await checkPin("1234", first)).toBe(true);
    expect(await checkPin("1234", second)).toBe(true);
  });

  it("is not made for text that is not a PIN", async () => {
    await expect(hashPin("123")).rejects.toThrow();
    await expect(hashPin("12345")).rejects.toThrow();
  });

  it("is checked by the PIN that made it and by no other", async () => {
    expect(await checkPin("1234", VECTOR_1234)).toBe(true);
    expect(await checkPin("1235", VECTOR_1234)).toBe(false);
    expect(await checkPin("0042", VECTOR_1234)).toBe(false);
    expect(await checkPin("0042", VECTOR_0042)).toBe(true);
  });

  it("is checked at 100,000 and at 1,000,000 rounds and refused at 99,999 and 1,000,001, without throwing", async () => {
    expect(PIN_ROUNDS_MIN).toBe(100_000);
    expect(PIN_ROUNDS_MAX).toBe(1_000_000);
    expect(await checkPin("1234", reference("1234", 100_000))).toBe(true);
    expect(await checkPin("1234", reference("1234", 1_000_000))).toBe(true);
    // Both hashes are right for their rounds, so only the range refuses them.
    expect(await checkPin("1234", reference("1234", 99_999))).toBe(false);
    expect(await checkPin("1234", reference("1234", 1_000_001))).toBe(false);
  });

  it("is refused without throwing when it is not in the format", async () => {
    const good = reference("1234", FEW);
    const [prefix, rounds, salt, hash] = good.split("$") as [string, string, string, string];
    const bad = [
      "",
      "1234",
      `argon2$${rounds}$${salt}$${hash}`,
      `pbkdf2$${rounds}$${salt.slice(1)}$${hash}`, // salt one short
      `pbkdf2$${rounds}$${salt}a$${hash}`, // salt one long
      `pbkdf2$${rounds}$${salt}$${hash.slice(1)}`, // hash one short
      `pbkdf2$${rounds}$${salt}$${hash}a`, // hash one long
      `pbkdf2$${rounds}$${salt.slice(1)}+$${hash}`, // a character outside base64url
      `pbkdf2$${rounds}$${salt}$${hash.slice(1)}=`,
      `${prefix}$${rounds}$${salt}`, // a field missing
      `${good}$x`, // a field too many
      `pbkdf2$0${rounds}$${salt}$${hash}`, // rounds with a leading zero
      `pbkdf2$1e5$${salt}$${hash}`,
    ];
    for (const text of bad) {
      expect(isPinHash(text), text).toBe(false);
      expect(await checkPin("1234", text), text).toBe(false);
    }
    expect(await checkPin("1234", good)).toBe(true);
  });

  it("is not checked for text that is not a PIN, even against its own hash", async () => {
    expect(await checkPin("123", reference("123", FEW))).toBe(false);
    expect(await checkPin("", VECTOR_1234)).toBe(false);
  });

  it("reads its parts, and nothing from a text that is not a hash", () => {
    expect(readPinHash(VECTOR_1234)).toEqual({ rounds: 200_000, salt: "AAECAwQFBgcICQoLDA0ODw", hash: "UCb67joTBPxs1iyVkC1ZY0AXft5NUBiXB9OaJnIOj7o" });
    expect(readPinHash(null)).toBeNull();
    expect(readPinHash(1234)).toBeNull();
    expect(readPinHash("pbkdf2")).toBeNull();
  });
});

describe("a profile's pinHash as the parser reads it", () => {
  const adult = { id: 4, name: "Player", kind: "adult" };
  const kid = { id: 7, name: "Mia", kind: "kid" };
  const good = VECTOR_1234;
  const [, , salt, hash] = good.split("$") as [string, string, string, string];

  it("is kept on an adult when it is in the format", () => {
    expect(parseProfile({ ...adult, pinHash: good })).toEqual({ ...adult, pinHash: good });
  });

  it("is a profile of the exact old shape when there is none: no key at all", () => {
    for (const raw of [adult, { ...adult, pinHash: null }, { ...adult, pinHash: undefined }]) {
      const profile = parseProfile(raw);
      expect(profile).toEqual(adult);
      expect(Object.keys(profile!)).toEqual(["id", "name", "kind"]);
    }
  });

  it("reads each bad hash as no PIN for that profile, and keeps the profile", () => {
    const bad = [
      "",
      "x".repeat(5000),
      `argon2$200000$${salt}$${hash}`,
      `pbkdf2$99999$${salt}$${hash}`,
      `pbkdf2$1000001$${salt}$${hash}`,
      `pbkdf2$200000$${salt.slice(1)}$${hash}`,
      `pbkdf2$200000$${salt}a$${hash}`,
      `pbkdf2$200000$${salt}$${hash.slice(1)}`,
      `pbkdf2$200000$${salt}$${hash}a`,
      `pbkdf2$200000$${salt.slice(1)}+$${hash}`,
      `pbkdf2$200000$${salt}$${hash.slice(1)}/`,
      1234,
      {},
      [],
    ];
    for (const pinHash of bad) {
      const profile = parseProfile({ ...adult, pinHash });
      expect(profile, JSON.stringify(pinHash)?.slice(0, 40)).toEqual(adult);
      expect(profile && "pinHash" in profile).toBe(false);
    }
  });

  it("is dropped from a kid, who has no PIN", () => {
    expect(parseProfile({ ...kid, pinHash: good })).toEqual(kid);
  });

  it("keeps the list when one row has a bad hash, and the good rows keep theirs", () => {
    const list = parseProfileList([{ ...adult, pinHash: good }, { ...kid, pinHash: good }, { id: 9, name: "Ann", kind: "adult", pinHash: "nope" }]);
    expect(list).toEqual([{ ...adult, pinHash: good }, kid, { id: 9, name: "Ann", kind: "adult" }]);
  });
});
