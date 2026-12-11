// An adult profile's PIN: four digits, kept as text, stretched in the browser and stored on the profile as a hash. It is a screen lock for
// a shared tablet, not a security boundary: the server never checks a PIN (docs/profiles-plan.md section 11.2 items 2 and 3).

import { fromBase64Url, stretch, toBase64Url } from "./account-rules";
import { readPinHash } from "./profiles";

export const PIN_ROUNDS = 200_000;
const SALT_BYTES = 16;

// Exactly four ASCII digits, as text ("0042" stays "0042"; a number is never a PIN).
export const isPin = (value: unknown): value is string => typeof value === "string" && /^[0-9]{4}$/.test(value);

// "pbkdf2$<rounds>$<salt>$<hash>" with a new random salt (so two hashes of one PIN differ).
export async function hashPin(pin: string, rounds = PIN_ROUNDS, salt: Uint8Array<ArrayBuffer> = crypto.getRandomValues(new Uint8Array(SALT_BYTES))): Promise<string> {
  if (!isPin(pin)) throw new Error("A PIN is four digits.");
  return `pbkdf2$${rounds}$${toBase64Url(salt)}$${toBase64Url(await stretch(pin, salt, rounds))}`;
}

// Does this PIN make this hash? False, never a throw, for a hash that is not in the format and for text that is not a PIN. (A plain
// comparison: anyone who holds the hash can try every PIN offline, so a constant-time one would buy nothing.)
export async function checkPin(pin: string, stored: string): Promise<boolean> {
  const parts = readPinHash(stored);
  if (!parts || !isPin(pin)) return false;
  return toBase64Url(await stretch(pin, fromBase64Url(parts.salt), parts.rounds)) === parts.hash;
}
