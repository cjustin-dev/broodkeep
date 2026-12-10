#!/usr/bin/env python3
# Mutation runner for the RULES of the PIN lock (Broodkeep, profiles slice 2, docs/profiles-plan.md section 11.3): the PIN text and its hash (sync/pin.ts, the format in sync/profiles.ts), what the
# parser makes of a pinHash, the wrong tries and the wait (sync/lock.ts tryEntry), which door asks (gateFor), the pad's steps (padStep), the watcher of the page coming to the front, the api functions
# (sync/cloud.ts), the roster (sync/roster.ts) and the server's PIN route (functions/). The screen side (the pad, the Lock part and Settings in a browser) is the UI runner's: mutate-pins-ui.py.
# A name that is in both runners is one fault mutated once in each; each runner must catch it by its own named check. The list holds more than the plan's names: the plan says every rule a bullet
# states gets a mutant when its test is written, and a few rules (the keys during a wait, a non-digit key, secondsLeft, the warning line, the open profile) had none named.
# cancel-ignored-in-dev-pad is not here: the step function cannot tell the developer pad from the start pad (both are mode unlock); the UI runner mutates the cancelable prop of the developer pad.
#
# It works on a COPY of the repo (pins-unit-copy/), never on the real tree. Each mutant is one exact text replace whose `old` must occur exactly once in its file. Only the test file named in
# `expect_file` runs per mutant: a mutant counts only when ITS named test fails, so the rest of the suite cannot change the verdict. The baseline runs the WHOLE suite, which must pass
# unchanged. `--equivalents` runs the whole suite for each EQUIVALENT mutant.
#
#   python3 mutate-pins-unit.py --list   checks each `old` occurs once in the real files (the EQUIVALENT ones too) and each expected title exists, prints the table, runs no tests
#   python3 mutate-pins-unit.py          makes a fresh copy, runs the baseline, then every mutant, then checks the copy
#   python3 mutate-pins-unit.py --only id1,id2   the same, for these mutants only
#   python3 mutate-pins-unit.py --equivalents    runs the EQUIVALENT list (the mutants argued to change nothing) instead: exit 0 only when every one of them leaves every test passing
#
# Exit: 0 every mutant CAUGHT; 1 some mutant not CAUGHT (or an occurrence count is not 1); 2 baseline failed, the copy differs at the end, an unknown or empty --only id, or --equivalents with an empty EQUIVALENT list.
# With --equivalents the codes are reversed for the mutants: 0 when every one of them SURVIVED (changed nothing), 1 when one is caught or fails any test; 2 as above.
# The machinery below the lists is the one of mutate-secret-unit.py (A5), unchanged but for the names and the EQUIVALENT guard in main().
import argparse
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
REAL = os.path.abspath(os.path.join(HERE, "..", ".."))  # the repo this file is in
# Everything this runner makes (the copy, the logs) goes to VERIFY_OUT, never into the repo.
VERIFY_OUT = os.environ.get("VERIFY_OUT") or os.path.join(tempfile.gettempdir(), "broodkeep-verify")
COPY = os.path.join(VERIFY_OUT, "pins-unit-copy")
ORIG = os.path.join(VERIFY_OUT, "pins-unit-orig")
OUT = os.path.join(VERIFY_OUT, "pins-unit-out")
T_PIN = "tests/pin.test.ts"
T_LOCK = "tests/lock.test.ts"
T_CPIN = "tests/cloud-pin.test.ts"
T_DEV = "tests/pin-device.test.ts"
TESTS = [T_PIN, T_LOCK, T_CPIN, T_DEV]
BASELINE = []  # the whole suite
VITEST_ARGS = ["--cache=false", "--fsModuleCache=false", "--reporter=json"]
TEST_FILE = T_LOCK
TIMEOUT_S = 600
EQUIV_MODE = False


def mut(id, file, old, new, expect, test=T_LOCK, also=()):
    # `also`: more (old, new) replaces in the same file, applied after the first; each `old` must occur exactly once too (for a mutant that needs two edits at once)
    return dict(id=id, file=file, old=old, new=new, expect=expect, expect_file=test, also=tuple(also))


F_PIN = "src/sync/pin.ts"
F_PROFILES = "src/sync/profiles.ts"
F_LOCK = "src/sync/lock.ts"
F_CLOUD = "src/sync/cloud.ts"
F_ROSTER = "src/sync/roster.ts"
F_VALID = "functions/_lib/validation.ts"
F_DB = "functions/_lib/db.ts"
F_API = "functions/api/profiles.ts"

# Test titles (substrings of the full test names)
# tests/pin.test.ts: the PIN text, the hash and the parser
P_FOUR = "is exactly four ASCII digits, leading zeros kept"
P_REFUSED = "is refused when it is too short or too long, empty, spaced, not digits, or digits of another script"
P_TEXT = "is text: a number is never a PIN"
H_FORMAT = "is pbkdf2$rounds$salt$hash with a 22 character salt and a 43 character result"
H_VECTOR = "matches a fixed vector computed by Node's pbkdf2Sync at 200,000 rounds"
H_SALT = "is different each time for one PIN (a random salt), and each still checks"
H_NOTPIN = "is not made for text that is not a PIN"
H_OTHERPIN = "is checked by the PIN that made it and by no other"
H_ROUNDS = "is checked at 100,000 and at 1,000,000 rounds and refused at 99,999 and 1,000,001, without throwing"
H_GARBAGE = "is refused without throwing when it is not in the format"
H_CHECKNOTPIN = "is not checked for text that is not a PIN, even against its own hash"
PP_KEPT = "is kept on an adult when it is in the format"
PP_NONE = "is a profile of the exact old shape when there is none: no key at all"
PP_BAD = "reads each bad hash as no PIN for that profile, and keeps the profile"
PP_KID = "is dropped from a kid, who has no PIN"
PP_LIST = "keeps the list when one row has a bad hash, and the good rows keep theirs"
# tests/lock.test.ts: the gates, the tries, the pad
G_ENTER = "enter: a profile with a PIN asks for its own, one without opens, a kid opens"
G_STORED = "enter follows the stored list"
G_SETTINGS_ADULT = "settings: an adult opens at once, with a PIN or without"
G_SETTINGS_KID = "settings in a kid profile asks any grown-up's PIN, in id order whatever the order of the list"
G_SETTINGS_ONE = "settings in a kid profile with one grown-up's PIN asks that one, and with none opens"
G_DEV_KID = "dev: a kid gets nothing, whether or not any grown-up has a PIN"
G_DEV_ADULT = "dev: an adult with a PIN asks for its own only, even when another grown-up has one; an adult with none opens"
G_LOCK = "lock: asks the open profile's own PIN before a change or removal; a profile with none, and a kid, are free"
G_NOLIST = "with no list every action is free, for any open id"
G_UNKNOWN_ID = "an id that is not in the list is treated like an unknown list"
W_LINE = "is on exactly while a kid exists and a grown-up has no PIN"
T_FIVE = "counts four wrong entries without a wait, and the fifth starts a flat 60 second wait with the count back at 0"
T_REFUSED = "refuses a try before the wait ends with no hash computed and nothing counted, and takes one at the end"
T_AGAIN0 = "starts the count again at 0 when a wait is over: four wrong, then a right one, with no new wait in between"
T_CLEARS = "clears the count on a right entry: four wrong, a right one, then four wrong do not wait"
T_CLAMP = "counts a wait up to 60,000 ms ahead as it is and one further ahead (a clock set back) as 60,000"
T_SHAPE = "reads a record that is not { count, until } of finite, non-negative numbers as empty"
T_UNREADABLE = "counts a record that cannot be read as empty, with nothing remembered in memory between tries"
T_WRITEFAIL = "is not stopped by a write that fails: the answer is still given"
T_ONCE = "counts one entry once however many hashes it is checked against"
T_THROW = "counts a check that throws as a wrong entry, and goes on to the next hash"
T_ORDER = "checks the hashes in the order given and stops at the first match"
T_REREAD = "reads the record again before counting: a count another window wrote meanwhile is kept, and a wait it set is not overwritten"
T_READFIRST = "reads the record before any hash: a wait the stored record holds is honoured whatever the entry"
T_SECONDS = "rounds up, so the last millisecond shows 1 and the end shows 0"
PAD_ASK = "asks for a check when the fourth digit is typed, with the hashes it holds and an attempt number"
PAD_SECOND = "takes no second entry while one is being checked"
PAD_WRONG = "goes back to entry on a wrong entry: the dots clear, the pad shakes, and the next entry is a new attempt"
PAD_THREW = "goes back to entry when the check threw (the entry comes back as a wrong one)"
PAD_WAIT = "shows a wait when the fifth wrong entry sets one or a try is refused, takes no keys during it, and takes them again when it is over"
PAD_BACKSPACE = "deletes the last digit with Backspace and does nothing on an empty entry"
PAD_NONDIGIT = "ignores anything that is not one digit"
PAD_RIGHT = "opens on a right entry, once: every later digit, result, answer, Cancel and timer is ignored"
PAD_AFTER_CANCEL = "drops a result that arrives after Cancel"
PAD_OLDER = "drops a result of an older attempt, and one that arrives when nothing is being checked"
FOLLOW_FREE = "lets the player in without an entry when the PIN was cleared, in unlock and any-adult, also while an entry is being checked"
FOLLOW_CLEAR = "closes a clear pad with nothing sent when the PIN was cleared, and sends the removal on a right entry"
FOLLOW_CHANGE = "moves a change pad on to the new PIN when the PIN was cleared, and drops the check that was running"
FOLLOW_REPLACE = "replaces the hashes with another list's for the next entry only: a check already running keeps the ones it started with"
FOLLOW_SAME = "changes nothing for an answer with the same hashes"
FOLLOW_SET = "takes no answer on a set pad"
FOLLOW_LATE = "takes no answer on a change pad once the new PIN steps have begun"
NEW_TWICE = "asks for it twice and saves it when the two match"
NEW_MISMATCH = "starts over on a mismatch, sets nothing and keeps neither entry"
NEW_CHANGE = "needs the current PIN first in change: the first entry is a check, then the new PIN twice, then it saves"
NEW_CLEAR = "needs the current PIN in clear before it sends the removal"
CANCEL_ALL = "is accepted in every mode, ends in done and asks to cancel once"
CANCEL_BUSY = "is accepted while an entry is being checked and while a wait runs"
CANCEL_OFFER = "is offered on the start pad only with two or more players and a choice that can be kept"
WATCH_VIS = "refreshes when the page becomes visible and not when it becomes hidden"
WATCH_STOP = "stops when the returned function is called"
# tests/pin-device.test.ts: the api functions and the roster
D_DROP_BAD = "drops a bad hash from the answer to a rename, an add and a new PIN"
D_KEEP_LIST = "keeps a good hash and drops a bad one from the list, and a kid's, without refusing the list"
D_NOTLIST = "still refuses a list that is not a list, and an answer to a new PIN that is not a profile"
D_BODY = "sends a PIN as { id, pinHash }: a string to set it, null to remove it"
D_OPEN = "reads the open profile from the list: the first when no id is open, the one named otherwise, none when the list is not known"
R_UPDATE = "updates the list and the stored record from the server's answer"
R_OFFLINE = "says only that the server cannot be reached when it is offline"
R_ONE = "is one change at a time: a second call while the first is on its way is turned away and sends nothing"
R_LATE = "drops an answer that arrives after the account changed, and writes nothing for it"
R_NEWEST = "applies only the newest of two overlapping answers: the older one, released last, is dropped, writes nothing and returns null"
R_RETURNS = "returns the list it applied, and null when the look failed or nobody is signed in"
S_FAILED = "returns null and leaves the stored list alone when the look failed"
S_NEWEST = "applies only the newest of two overlapping looks: the older answer, released last, is dropped and writes nothing"
# tests/cloud-pin.test.ts: the server
C_SET = "sets a hash, answers with the profile and its hash, and the list carries it"
C_CLEAR = "clears a hash with null: the answer and the list have no pinHash key at all, and the column is NULL"
C_404 = "is another account's profile or one that does not exist: 404, and nothing is written"
C_KID = "is a kid, for a hash and for null, and the table's own CHECK is the second line"
C_SHAPE = "is both a name and a PIN, neither, or a key it does not know"
C_BADHASH = "is a hash that is not in the format: wrong type, empty, a prefix, a length, a character, long text"
C_SESSION = "needs a session"
C_NOREPEAT = "never repeats the hash it was sent in an answer or in the log"
C_CHANGES = "is never read as saved when the database does not say that one row changed (no count, or 0)"
C_WIRE = "has pinHash only on an adult that has a PIN: a profile with none has neither pinHash nor pin_hash"
C_POST = "never carries a hash on a new profile (POST)"

SHAPE = r'''const PIN_HASH_SHAPE = /^pbkdf2\$([1-9][0-9]{5,6})\$([A-Za-z0-9_-]{22})\$([A-Za-z0-9_-]{43})$/;'''
CASE_ENTER = r'''    case "enter":
    case "lock":
'''
DEV_RETURN = r'''      if (kid) return { answer: "never" }; // a kid never reaches the developer panel, whether or not any adult has a PIN
      return own === undefined ? FREE : ask([own]);'''
CAT_RIGHT = r'''    if (match) {
      await save(tries, { count: 0, until: 0 });
      return { outcome: "right" };
    }
'''
CATCH_CHECK = r'''    } catch {
      // A check that fails is a wrong entry, so a failing WebCrypto cannot give free tries.
    }'''
ASK_PLAIN = r'''    case "enter":
    case "lock":
      // The door asks for the profile's own PIN; the Lock part asks it before it changes or removes it. A kid has no PIN and nothing to lock.
      return own === undefined ? FREE : ask([own]);'''

MUTANTS = [
    # ---- the PIN text (sync/pin.ts isPin) ----
    mut("pin-length-5", F_PIN, r'''/^[0-9]{4}$/.test(value)''', r'''/^[0-9]{4,5}$/.test(value)''', P_REFUSED, T_PIN),
    mut("pin-length-3", F_PIN, r'''/^[0-9]{4}$/.test(value)''', r'''/^[0-9]{3,4}$/.test(value)''', P_REFUSED, T_PIN),
    mut("pin-numeric-type", F_PIN, r'''typeof value === "string" && /^[0-9]{4}$/.test(value)''', r'''/^[0-9]{4}$/.test(value as string)''', P_TEXT, T_PIN),
    mut("pin-unicode-digits", F_PIN, r'''/^[0-9]{4}$/.test(value)''', r'''/^\p{Nd}{4}$/u.test(value)''', P_REFUSED, T_PIN),
    mut("pin-nondigit-ok", F_PIN, r'''/^[0-9]{4}$/.test(value)''', r'''/^.{4}$/.test(value)''', P_REFUSED, T_PIN),
    mut("pin-space-ok", F_PIN, r'''/^[0-9]{4}$/.test(value)''', r'''/^\s*[0-9]{4}\s*$/.test(value)''', P_REFUSED, T_PIN),
    mut("pin-no-leading-zero", F_PIN, r'''/^[0-9]{4}$/.test(value)''', r'''/^[1-9][0-9]{3}$/.test(value)''', P_FOUR, T_PIN),
    # ---- the hash (sync/pin.ts, the format in sync/profiles.ts) ----
    mut("salt-reused", F_PIN, r'''crypto.getRandomValues(new Uint8Array(SALT_BYTES))''', r'''new Uint8Array(SALT_BYTES)''', H_SALT, T_PIN),
    mut("rounds-min-99999", F_PROFILES, r'''export const PIN_ROUNDS_MIN = 100_000;''', r'''export const PIN_ROUNDS_MIN = 99_999;''', H_ROUNDS, T_PIN, also=[(r'''([1-9][0-9]{5,6})''', r'''([1-9][0-9]{4,6})''')]),
    mut("rounds-min-100001", F_PROFILES, r'''export const PIN_ROUNDS_MIN = 100_000;''', r'''export const PIN_ROUNDS_MIN = 100_001;''', H_ROUNDS, T_PIN),
    mut("rounds-max-999999", F_PROFILES, r'''export const PIN_ROUNDS_MAX = 1_000_000;''', r'''export const PIN_ROUNDS_MAX = 999_999;''', H_ROUNDS, T_PIN),
    mut("rounds-max-1000001", F_PROFILES, r'''export const PIN_ROUNDS_MAX = 1_000_000;''', r'''export const PIN_ROUNDS_MAX = 1_000_001;''', H_ROUNDS, T_PIN),
    mut("hash-rounds-changed", F_PIN, r'''export const PIN_ROUNDS = 200_000;''', r'''export const PIN_ROUNDS = 200_001;''', H_VECTOR, T_PIN),
    mut("hash-rounds-199999", F_PIN, r'''export const PIN_ROUNDS = 200_000;''', r'''export const PIN_ROUNDS = 199_999;''', H_VECTOR, T_PIN),
    mut("hash-length-unchecked", F_PROFILES, r'''([A-Za-z0-9_-]{43})$/;''', r'''([A-Za-z0-9_-]{43,})$/;''', H_GARBAGE, T_PIN),
    mut("hash-chars-unchecked", F_PROFILES, r'''\$([A-Za-z0-9_-]{43})$/;''', r'''\$([^$]{43})$/;''', H_GARBAGE, T_PIN),
    mut("check-throws-on-garbage", F_PIN, r'''if (!parts || !isPin(pin)) return false;''', r'''if (!isPin(pin)) return false;''', H_GARBAGE, T_PIN),
    mut("check-skips-pin-shape", F_PIN, r'''if (!parts || !isPin(pin)) return false;''', r'''if (!parts) return false;''', H_CHECKNOTPIN, T_PIN),
    mut("check-inverted", F_PIN, r'''=== parts.hash;''', r'''!== parts.hash;''', H_OTHERPIN, T_PIN),
    mut("check-ignores-stored-rounds", F_PIN, r'''fromBase64Url(parts.salt), parts.rounds)''', r'''fromBase64Url(parts.salt), PIN_ROUNDS)''', H_ROUNDS, T_PIN),
    mut("hash-skips-pin-shape", F_PIN, r'''  if (!isPin(pin)) throw new Error("A PIN is four digits.");
''', "", H_NOTPIN, T_PIN),
    # ---- what the parser makes of a pinHash (sync/profiles.ts) ----
    mut("bad-pinhash-refuses-list", F_PROFILES, r'''  return kind === "adult" && isPinHash(pinHash) ? { id, name, kind, pinHash } : { id, name, kind };''',
        r'''  if (pinHash !== undefined && !isPinHash(pinHash)) return null;
  return kind === "adult" && isPinHash(pinHash) ? { id, name, kind, pinHash } : { id, name, kind };''', PP_LIST, T_PIN),
    mut("kid-hash-kept", F_PROFILES, r'''return kind === "adult" && isPinHash(pinHash) ?''', r'''return isPinHash(pinHash) ?''', PP_KID, T_PIN),
    mut("adult-hash-dropped", F_PROFILES, r'''isPinHash(pinHash) ? { id, name, kind, pinHash } : { id, name, kind };''', r'''isPinHash(pinHash) ? { id, name, kind } : { id, name, kind };''', PP_KEPT, T_PIN),
    mut("none-has-undefined-key", F_PROFILES, r'''{ id, name, kind, pinHash } : { id, name, kind };''', r'''{ id, name, kind, pinHash } : { id, name, kind, pinHash: undefined };''', PP_NONE, T_PIN),
    mut("format-prefix-loose", F_PROFILES, r'''/^pbkdf2\$([1-9][0-9]{5,6})''', r'''/^[a-z0-9]+\$([1-9][0-9]{5,6})''', PP_BAD, T_PIN),
    mut("parse-lengths-unchecked", F_PROFILES, r'''([A-Za-z0-9_-]{22})\$([A-Za-z0-9_-]{43})$/;''', r'''([A-Za-z0-9_-]+)\$([A-Za-z0-9_-]+)$/;''', PP_BAD, T_PIN),
    mut("parse-chars-unchecked", F_PROFILES, r'''([A-Za-z0-9_-]{22})\$([A-Za-z0-9_-]{43})$/;''', r'''([^$]{22})\$([^$]{43})$/;''', PP_BAD, T_PIN),
    mut("parse-empty-ok", F_PROFILES, r'''text is string => readPinHash(text) !== null;''', r'''text is string => readPinHash(text) !== null || text === "";''', PP_BAD, T_PIN),
    mut("parse-long-string-ok", F_PROFILES, r'''text is string => readPinHash(text) !== null;''', r'''text is string => readPinHash(text) !== null || (typeof text === "string" && text.length > 1000);''', PP_BAD, T_PIN),
    # ---- the tries (sync/lock.ts tryEntry, read, save, secondsLeft) ----
    mut("wait-edge-off-by-one", F_LOCK, r'''if (started < before.until) return''', r'''if (started <= before.until) return''', T_REFUSED, T_LOCK),
    mut("refused-try-counts", F_LOCK, r'''  if (started < before.until) return { outcome: "waiting", until: before.until };''', r'''  if (started < before.until) {
    await save(tries, { count: before.count + 1, until: before.until });
    return { outcome: "waiting", until: before.until };
  }
  if (false) return { outcome: "waiting", until: before.until };''', T_REFUSED, T_LOCK),
    mut("count-kept-after-wait", F_LOCK, r'''  await save(tries, { count: 0, until });''', r'''  await save(tries, { count, until });''', T_AGAIN0, T_LOCK),
    mut("right-keeps-count", F_LOCK, CAT_RIGHT, r'''    if (match) return { outcome: "right" };
''', T_CLEARS, T_LOCK),
    mut("clamp-60001", F_LOCK, r'''Math.min(until, now + WAIT_MS)''', r'''Math.min(until, now + WAIT_MS + 1)''', T_CLAMP, T_LOCK),
    mut("clamp-59999", F_LOCK, r'''Math.min(until, now + WAIT_MS)''', r'''Math.min(until, now + WAIT_MS - 1)''', T_CLAMP, T_LOCK),
    mut("fifth-wrong-no-wait", F_LOCK, r'''if (count < WRONG_LIMIT) {''', r'''if (count < WRONG_LIMIT + 1) {''', T_FIVE, T_LOCK),
    mut("wait-after-fourth", F_LOCK, r'''if (count < WRONG_LIMIT) {''', r'''if (count < WRONG_LIMIT - 1) {''', T_FIVE, T_LOCK),
    mut("wait-30-seconds", F_LOCK, r'''export const WAIT_MS = 60_000;''', r'''export const WAIT_MS = 30_000;''', T_FIVE, T_LOCK),
    mut("wait-61-seconds", F_LOCK, r'''export const WAIT_MS = 60_000;''', r'''export const WAIT_MS = 61_000;''', T_FIVE, T_LOCK),
    mut("tries-not-read-first", F_LOCK, r'''  if (started < before.until) return { outcome: "waiting", until: before.until }; // no hash is computed and nothing is counted
''', "", T_READFIRST, T_LOCK),
    mut("count-uses-stale-read", F_LOCK, r'''  const latest = await read(tries, at);''', r'''  const latest = before;''', T_REREAD, T_LOCK),
    mut("bad-record-trusted", F_LOCK, r'''  if (!finite(count) || !finite(until)) return { count: 0, until: 0 };
''', "", T_SHAPE, T_LOCK),
    mut("unreadable-record-throws", F_LOCK, r'''  } catch {
    return { count: 0, until: 0 };
  }
  const { count, until }''', r'''  } finally {
    // (no catch: a failing read throws)
  }
  const { count, until }''', T_UNREADABLE, T_LOCK),
    mut("write-failure-throws", F_LOCK, r'''  } catch {
    // The wait is a convenience on this device: with storage failing there is none.
  }''', r'''  } catch (error) {
    throw error;
  }''', T_WRITEFAIL, T_LOCK),
    mut("entry-counts-per-hash", F_LOCK, CAT_RIGHT, CAT_RIGHT + r'''    await save(tries, { count: (await read(tries, started)).count + 1, until: 0 });
''', T_ONCE, T_LOCK),
    mut("throw-not-counted", F_LOCK, CATCH_CHECK, r'''    } catch {
      return { outcome: "wrong" };
    }''', T_THROW, T_LOCK),
    mut("any-adult-checks-all", F_LOCK, CAT_RIGHT, r'''    if (match) {
      await save(tries, { count: 0, until: 0 });
      for (const rest of hashes.slice(hashes.indexOf(hash) + 1)) await check(pin, rest).catch(() => false);
      return { outcome: "right" };
    }
''', T_ORDER, T_LOCK),
    mut("entry-order-reversed", F_LOCK, r'''  for (const hash of hashes) {''', r'''  for (const hash of [...hashes].reverse()) {''', T_ORDER, T_LOCK),
    mut("seconds-floor", F_LOCK, r'''Math.max(0, Math.ceil((until - now) / 1000))''', r'''Math.max(0, Math.floor((until - now) / 1000))''', T_SECONDS, T_LOCK),
    mut("seconds-negative", F_LOCK, r'''Math.max(0, Math.ceil((until - now) / 1000))''', r'''Math.ceil((until - now) / 1000)''', T_SECONDS, T_LOCK),
    # ---- which door asks (sync/lock.ts gateFor, kidsCanOpenAnAdult) ----
    mut("settings-first-adult-only", F_LOCK, r'''.map((profile) => profile.pinHash!);''', r'''.map((profile) => profile.pinHash!)
        .slice(0, 1);''', G_SETTINGS_KID, T_LOCK),
    mut("any-adult-id-order", F_LOCK, r'''.sort((a, b) => a.id - b.id)''', r'''.sort((a, b) => b.id - a.id)''', G_SETTINGS_KID, T_LOCK),
    mut("settings-asks-without-pin", F_LOCK, r'''profile.kind === "adult" && profile.pinHash !== undefined)''', r'''profile.kind === "adult")''', G_SETTINGS_ONE, T_LOCK),
    mut("settings-adult-asks", F_LOCK, r'''      if (!kid) return FREE;''', r'''      if (!kid) return own === undefined ? FREE : ask([own]);''', G_SETTINGS_ADULT, T_LOCK),
    mut("settings-always-asks", F_LOCK, r'''      return hashes.length === 0 ? FREE : {''', r'''      return {''', G_SETTINGS_ONE, T_LOCK),
    mut("dev-kid-opens", F_LOCK, DEV_RETURN, r'''      if (kid) return FREE; // (mutant)
      return own === undefined ? FREE : ask([own]);''', G_DEV_KID, T_LOCK),
    mut("dev-asks-any-adult", F_LOCK, DEV_RETURN, r'''      if (kid) return { answer: "never" };
      return { answer: "ask", mode: "any-adult", hashes: (list ?? []).filter((p) => p.kind === "adult" && p.pinHash !== undefined).map((p) => p.pinHash!) };''', G_DEV_ADULT, T_LOCK),
    mut("dev-asks-without-pin", F_LOCK, DEV_RETURN, r'''      if (kid) return { answer: "never" };
      return ask(own === undefined ? [] : [own]);''', G_DEV_ADULT, T_LOCK),
    mut("unknown-list-asks", F_LOCK, ASK_PLAIN, r'''    case "enter":
    case "lock":
      return own === undefined ? (list === null ? ask([]) : FREE) : ask([own]);''', G_NOLIST, T_LOCK),
    mut("enter-ignores-pin", F_LOCK, ASK_PLAIN, r'''    case "enter":
    case "lock":
      return FREE;''', G_ENTER, T_LOCK),
    mut("lock-asks-other-adult", F_LOCK, CASE_ENTER, r'''    case "lock":
      if (own !== undefined) return ask((list ?? []).filter((p) => p.kind === "adult" && p.id !== open?.id && p.pinHash !== undefined).map((p) => p.pinHash!));
    // falls through
    case "enter":
''', G_LOCK, T_LOCK),
    mut("lock-free-with-pin", F_LOCK, CASE_ENTER, r'''    case "lock":
      return FREE;
    case "enter":
''', G_LOCK, T_LOCK),
    mut("open-id-ignored", F_LOCK, r'''openId === null ? list[0] : list.find((profile) => profile.id === openId)''', r'''list[0]''', G_DEV_ADULT, T_LOCK),
    mut("id-not-found-first", F_LOCK, r'''list.find((profile) => profile.id === openId);''', r'''(list.find((profile) => profile.id === openId) ?? list[0]);''', G_UNKNOWN_ID, T_LOCK),
    mut("warning-needs-no-kid", F_LOCK, r'''  list.some((profile) => profile.kind === "kid") && list.some(''', r'''  list.some(''', W_LINE, T_LOCK),
    mut("warning-adult-with-pin", F_LOCK, r'''profile.kind === "adult" && profile.pinHash === undefined);''', r'''profile.kind === "adult" && profile.pinHash !== undefined);''', W_LINE, T_LOCK),
    # ---- the pad's steps (sync/lock.ts padStep, startPad, through) ----
    mut("set-mismatch-keeps-first", F_LOCK, r'''stage: "new", first: "", digits: "", shakes: state.shakes + 1, why: "mismatch"''', r'''stage: "new", digits: "", shakes: state.shakes + 1, why: "mismatch"''', NEW_MISMATCH, T_LOCK),
    mut("set-once", F_LOCK, r'''      if (state.stage === "new") return stay({ ...state, stage: "again", first: digits, digits: "", why: null });
''', r'''      if (state.stage === "new") return { state: { ...state, digits, phase: "done" }, effects: [{ do: "finish", result: "save", pin: digits }] };
''', NEW_TWICE, T_LOCK),
    mut("new-first-not-stored", F_LOCK, r'''stage: "again", first: digits, digits: ""''', r'''stage: "again", first: "", digits: ""''', NEW_TWICE, T_LOCK),
    mut("mismatch-saves", F_LOCK, r'''      if (digits === state.first) return''', r'''      if (true) return''', NEW_MISMATCH, T_LOCK),
    mut("change-no-current", F_LOCK, r'''stage: mode === "set" ? "new" : "check",''', r'''stage: mode === "set" || mode === "change" ? "new" : "check",''', NEW_CHANGE, T_LOCK),
    mut("clear-no-current", F_LOCK, r'''stage: mode === "set" ? "new" : "check",''', r'''stage: mode === "set" || mode === "clear" ? "new" : "check",''', NEW_CLEAR, T_LOCK),
    mut("second-entry-while-checking", F_LOCK, r'''if (state.phase !== "idle" || state.waitUntil !== null || !/^[0-9]$/.test(event.digit)) return stay(state);''', r'''if (state.waitUntil !== null || !/^[0-9]$/.test(event.digit)) return stay(state);''', PAD_SECOND, T_LOCK),
    mut("throw-stays-checking", F_LOCK, CATCH_CHECK, r'''    } catch (error) {
      throw error;
    }''', PAD_THREW, T_LOCK),
    mut("keys-live-during-wait", F_LOCK, r'''if (state.phase !== "idle" || state.waitUntil !== null || !/^[0-9]$/.test(event.digit)) return stay(state);''', r'''if (state.phase !== "idle" || !/^[0-9]$/.test(event.digit)) return stay(state);''', PAD_WAIT, T_LOCK),
    mut("backspace-live-during-wait", F_LOCK, r'''      if (state.phase !== "idle" || state.waitUntil !== null) return stay(state);
      return stay({ ...state, digits: state.digits.slice(0, -1), why: null });''', r'''      if (state.phase !== "idle") return stay(state);
      return stay({ ...state, digits: state.digits.slice(0, -1), why: null });''', PAD_WAIT, T_LOCK),
    mut("wait-over-ignored", F_LOCK, r'''      return stay({ ...state, waitUntil: null });''', r'''      return stay(state);''', PAD_WAIT, T_LOCK),
    mut("wait-not-shown", F_LOCK, r'''      if (entry.outcome === "waiting") return stay({ ...next, waitUntil: entry.until });''', r'''      if (entry.outcome === "waiting") return stay(next);''', PAD_WAIT, T_LOCK),
    mut("digit-not-validated", F_LOCK, r'''state.waitUntil !== null || !/^[0-9]$/.test(event.digit)) return stay(state);
      const digits''', r'''state.waitUntil !== null) return stay(state);
      const digits''', PAD_NONDIGIT, T_LOCK),
    mut("backspace-clears-all", F_LOCK, r'''digits: state.digits.slice(0, -1), why: null''', r'''digits: "", why: null''', PAD_BACKSPACE, T_LOCK),
    mut("wrong-no-signal", F_LOCK, r'''shakes: state.shakes + 1, why: "wrong", waitUntil''', r'''why: null, waitUntil''', PAD_WRONG, T_LOCK),
    mut("entries-after-right", F_LOCK, r'''  if (state.phase === "done") return stay(state);
  switch (event.type) {''', r'''  switch (event.type) {''', PAD_RIGHT, T_LOCK),
    mut("late-answer-opens", F_LOCK, r'''{ state: { ...state, phase: "done" }, effects: [{ do: "cancel" }] }''', r'''{ state: { ...state }, effects: [{ do: "cancel" }] }''', CANCEL_ALL, T_LOCK),
    # The same edit as late-answer-opens, run against the other test that must catch it (a hash result that arrives after Cancel): 131 ids, 130 distinct edits.
    mut("late-result-after-cancel", F_LOCK, r'''{ state: { ...state, phase: "done" }, effects: [{ do: "cancel" }] }''', r'''{ state: { ...state }, effects: [{ do: "cancel" }] }''', PAD_AFTER_CANCEL, T_LOCK),
    # `through()` is what a right entry and a `free` end in, so this is a hash result that arrives after one of those (after Cancel: late-result-after-cancel).
    mut("late-result-applied", F_LOCK, r'''  const done = { ...state, phase: "done" as const };''', r'''  const done = { ...state };''', PAD_RIGHT, T_LOCK),
    mut("stale-check-result-applied", F_LOCK, r'''if (state.phase !== "checking" || event.attempt !== state.attempt) return stay(state);''', r'''if (state.phase !== "checking") return stay(state);''', PAD_OLDER, T_LOCK),
    mut("late-result-while-idle", F_LOCK, r'''if (state.phase !== "checking" || event.attempt !== state.attempt) return stay(state);''', r'''if (event.attempt !== state.attempt) return stay(state);''', PAD_OLDER, T_LOCK),
    mut("set-takes-gate-answer", F_LOCK, r'''if (state.mode === "set" || (state.mode === "change" && state.stage !== "check")) return stay(state);''', r'''if (state.mode === "change" && state.stage !== "check") return stay(state);''', FOLLOW_SET, T_LOCK),
    mut("change-takes-answer-late", F_LOCK, r'''if (state.mode === "set" || (state.mode === "change" && state.stage !== "check")) return stay(state);''', r'''if (state.mode === "set") return stay(state);''', FOLLOW_LATE, T_LOCK),
    mut("ask-answer-ignored", F_LOCK, r'''      return stay({ ...state, hashes: [...event.gate.hashes] });''', r'''      return stay(state);''', FOLLOW_REPLACE, T_LOCK),
    mut("gate-swap-mid-check", F_LOCK, r'''      return stay({ ...state, hashes: [...event.gate.hashes] });''', r'''      return stay({ ...state, hashes: [...event.gate.hashes], attempt: state.attempt + 1 });''', FOLLOW_REPLACE, T_LOCK),
    mut("same-hashes-replace", F_LOCK, r'''      if (sameHashes(state.hashes, event.gate.hashes)) return stay(state);
''', "", FOLLOW_SAME, T_LOCK),
    mut("free-ignored", F_LOCK, r'''      if (event.gate.answer === "free") return through(state, "free");''', r'''      if (event.gate.answer === "free") return stay(state);''', FOLLOW_FREE, T_LOCK),
    mut("free-change-closes", F_LOCK, r'''    case "change":
      return stay(onToNewPin(state));''', r'''    case "change":
      return { state: done, effects: [{ do: "finish", result: "close" }] };''', FOLLOW_CHANGE, T_LOCK),
    mut("free-change-keeps-check", F_LOCK, r'''phase: "idle", attempt: state.attempt + 1, waitUntil: null });''', r'''phase: "idle", attempt: state.attempt, waitUntil: null });''', FOLLOW_CHANGE, T_LOCK),
    mut("free-clear-sends", F_LOCK, r'''result: how === "right" ? "remove" : "close"''', r'''result: "remove"''', FOLLOW_CLEAR, T_LOCK),
    mut("cancel-in-only-player", F_LOCK, r'''players >= 2 && canRemember;''', r'''players >= 1 && canRemember;''', CANCEL_OFFER, T_LOCK),
    mut("cancel-without-remember", F_LOCK, r'''players >= 2 && canRemember;''', r'''players >= 2;''', CANCEL_OFFER, T_LOCK),
    mut("cancel-ignored-in-settings-pad", F_LOCK, r'''return state.cancelable ? {''', r'''return state.cancelable && state.mode !== "any-adult" ? {''', CANCEL_ALL, T_LOCK),
    mut("cancel-ignored-in-lock-modes", F_LOCK, r'''return state.cancelable ? {''', r'''return state.cancelable && state.mode !== "set" && state.mode !== "change" && state.mode !== "clear" ? {''', CANCEL_ALL, T_LOCK),
    mut("cancel-ignored-while-busy", F_LOCK, r'''return state.cancelable ? {''', r'''return state.cancelable && state.phase === "idle" && state.waitUntil === null ? {''', CANCEL_BUSY, T_LOCK),
    # ---- coming back to the front (sync/lock.ts watchVisible) ----
    mut("listener-not-removed", F_LOCK, r'''return () => doc.removeEventListener("visibilitychange", onChange);''', r'''return () => {};''', WATCH_STOP, T_LOCK),
    mut("refresh-when-hidden", F_LOCK, r'''if (doc.visibilityState === "visible") refresh();''', r'''refresh();''', WATCH_VIS, T_LOCK),
    # ---- the api functions (sync/cloud.ts) ----
    mut("fetch-returns-raw", F_CLOUD, r'''value: parseProfileList(reply.value.profiles)! }''', r'''value: reply.value.profiles }''', D_KEEP_LIST, T_DEV),
    mut("setpin-answer-raw", F_CLOUD, r'''readProfile(await ask("PATCH", "/api/profiles", isProfile, { id, pinHash }))''', r'''await ask("PATCH", "/api/profiles", isProfile, { id, pinHash })''', D_DROP_BAD, T_DEV),
    mut("rename-answer-raw", F_CLOUD, r'''readProfile(await ask("PATCH", "/api/profiles", isProfile, { id, name }))''', r'''await ask("PATCH", "/api/profiles", isProfile, { id, name })''', D_DROP_BAD, T_DEV),
    mut("add-answer-raw", F_CLOUD, r'''readProfile(await ask("POST", "/api/profiles", isProfile, { name, kind }))''', r'''await ask("POST", "/api/profiles", isProfile, { name, kind })''', D_DROP_BAD, T_DEV),
    mut("list-not-list-accepted", F_CLOUD, r'''isObject(data) && parseProfileList(data.profiles) !== null;''', r'''isObject(data);''', D_NOTLIST, T_DEV),
    mut("setpin-sends-wrong-body", F_CLOUD, r'''isProfile, { id, pinHash }))''', r'''isProfile, { id, pin: pinHash }))''', D_BODY, T_DEV),
    # ---- the roster (sync/roster.ts) ----
    mut("setpin-late-answer-kept", F_ROSTER, r'''if (this.username !== username || this.list === null) return "The account changed while the PIN was being saved. Please check it.";''', r'''if (this.list === null) return "The account changed while the PIN was being saved. Please check it.";''', R_LATE, T_DEV),
    # `change()` is the one guard of add, rename and setPin, so this edit removes it for all three; the test it names reads setPin's.
    mut("setpin-concurrent", F_ROSTER, r'''    if (this.busy) return "One moment, the last change is still being saved.";
''', "", R_ONE, T_DEV),
    mut("setpin-offline-text", F_ROSTER, r'''return reply.error.kind === "offline" ? "Cannot reach the server." : reply.error.message;''', r'''return reply.error.message;''', R_OFFLINE, T_DEV),
    mut("setpin-keeps-old-profile", F_ROSTER, r'''(profile.id === id ? changed : profile)''', r'''profile''', R_UPDATE, T_DEV),
    mut("open-profile-first-always", F_ROSTER, r'''const id = this.openId ?? this.firstId;''', r'''const id = this.firstId;''', D_OPEN, T_DEV),
    mut("refresh-stale-answer-applied", F_ROSTER, r'''if (this.username !== username || request !== this.requests) return null;''', r'''if (this.username !== username) return null;''', R_NEWEST, T_DEV),
    mut("refresh-returns-nothing", F_ROSTER, r'''return reply.ok ? reply.value : null;
  }''', r'''return null;
  }''', R_RETURNS, T_DEV),
    mut("refresh-stored-writes-bad", F_ROSTER, r'''if (!reply.ok || request !== storedRequests) return null;''', r'''if (request !== storedRequests) return null;''', S_FAILED, T_DEV),
    mut("refresh-stored-stale-answer-applied", F_ROSTER, r'''if (!reply.ok || request !== storedRequests) return null;''', r'''if (!reply.ok) return null;''', S_NEWEST, T_DEV),
    # ---- the server (functions/) ----
    mut("changes-missing-is-ok", F_DB, r'''if (result.meta.changes !== 1) throw new Error("the database did not say that one profile got a PIN");''', r'''if (result.meta.changes === 0) throw new Error("the database did not say that one profile got a PIN");''', C_CHANGES, T_CPIN),
    mut("kid-pin-allowed", F_DB, r'''  if ((await findProfile(env, accountId, id)).kind !== "adult") throw new HttpError(400, "A kid profile cannot have a PIN.");
''', "", C_KID, T_CPIN),
    mut("other-account-writes", F_DB, r'''.prepare("UPDATE profiles SET pin_hash = ? WHERE id = ? AND account_id = ? AND kind = 'adult'").bind(pinHash, id, accountId)''', r'''.prepare("UPDATE profiles SET pin_hash = ? WHERE id = ? AND kind = 'adult'").bind(pinHash, id)''', C_404, T_CPIN,
        also=[(r'''"SELECT id, name, kind, pin_hash FROM profiles WHERE id = ? AND account_id = ?").bind(id, accountId)''', r'''"SELECT id, name, kind, pin_hash FROM profiles WHERE id = ?").bind(id)''')]),
    # `> 3` lets { id, name, pinHash } through (the fault the id names) and also a body with fewer keys: the named test checks each bad shape.
    mut("both-keys-accepted", F_VALID, r'''Object.keys(body).length !== 2''', r'''Object.keys(body).length > 3''', C_SHAPE, T_CPIN),
    mut("clear-refused", F_VALID, r'''if (body.pinHash !== null && !isPinHash(body.pinHash))''', r'''if (!isPinHash(body.pinHash))''', C_CLEAR, T_CPIN),
    mut("bad-hash-accepted-by-server", F_VALID, r'''if (body.pinHash !== null && !isPinHash(body.pinHash))''', r'''if (body.pinHash !== null && typeof body.pinHash !== "string")''', C_BADHASH, T_CPIN),
    mut("null-pinhash-key", F_DB, r'''(typeof pin_hash === "string" ? { id, name, kind, pinHash: pin_hash } : { id, name, kind })''', r'''({ id, name, kind, pinHash: pin_hash } as WireProfile)''', C_WIRE, T_CPIN),
    mut("wire-hash-dropped", F_DB, r'''(typeof pin_hash === "string" ? { id, name, kind, pinHash: pin_hash } : { id, name, kind })''', r'''({ id, name, kind })''', C_SET, T_CPIN),
    mut("list-without-pin", F_DB, r'''"SELECT id, name, kind, pin_hash FROM profiles WHERE account_id = ? ORDER BY id"''', r'''"SELECT id, name, kind FROM profiles WHERE account_id = ? ORDER BY id"''', C_SET, T_CPIN),
    mut("post-carries-pinhash", F_DB, r'''"SELECT id, name, kind FROM profiles WHERE account_id = ? AND name_key = ?"''', r'''"SELECT id, name, kind, pin_hash FROM profiles WHERE account_id = ? AND name_key = ?"''', C_POST, T_CPIN),
    mut("hash-in-error", F_DB, r'''throw new Error("the database did not say that one profile got a PIN");''', r'''throw new Error(`the database did not say that one profile got a PIN: ${pinHash}`);''', C_NOREPEAT, T_CPIN),
    mut("patch-without-session", F_API, r'''  requireSameSiteJson(ctx.request);
  const { accountId } = await requireSession(ctx, Date.now());
  const change''', r'''  requireSameSiteJson(ctx.request);
  const accountId = 1;
  const change''', C_SESSION, T_CPIN),
]

# Mutants argued to change nothing a test can see. Each must leave the whole suite passing (`--equivalents`); the argument is in the comment.
EQUIVALENT = []


def read(path):
    with open(path, encoding="utf-8", newline="") as f:
        return f.read()


def write(path, text):
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write(text)


def short(text, width):
    text = " ".join(str(text).split())
    return text if len(text) <= width else text[: width - 3] + "..."


def short_file(name):
    for marker in ("/tests/", "/src/"):
        if marker in name:
            return name[name.index(marker) + 1 :]
    return name


def top_ignore(directory, names):
    if os.path.abspath(directory) == REAL:
        return {n for n in names if n in ("node_modules", "dist", ".git")}
    return set()


def fresh_copy():
    if os.path.lexists(COPY):
        shutil.rmtree(COPY)  # COPY is a directory this script made with copytree; a symlink at that path would make rmtree raise, which stops the run before anything is broken
    shutil.copytree(REAL, COPY, ignore=top_ignore, symlinks=True)
    os.symlink(os.path.join(REAL, "node_modules"), os.path.join(COPY, "node_modules"))


def run_vitest(name, files):
    jpath = os.path.join(OUT, name + ".json")
    if os.path.exists(jpath):
        os.remove(jpath)
    with open(os.path.join(OUT, name + ".log"), "w", encoding="utf-8") as log:
        # its own process group, so a timeout or Ctrl-C kills vitest's node children too, not only the npx parent
        proc = subprocess.Popen(["npx", "vitest", "run", *files] + VITEST_ARGS + ["--outputFile=" + jpath], cwd=COPY, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
        try:
            rc = proc.wait(timeout=TIMEOUT_S)
        except BaseException:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            proc.wait()
            raise
    data = None
    if os.path.exists(jpath):
        with open(jpath, encoding="utf-8") as f:
            data = json.load(f)
    return rc, data


def failures(data):
    out = []
    for tr in data.get("testResults", []):
        got = False
        for a in tr.get("assertionResults", []):
            if a.get("status") == "failed":
                out.append((short_file(tr["name"]), a["fullName"]))
                got = True
        if tr.get("status") == "failed" and not got:
            out.append((short_file(tr["name"]), "<suite failed to load>"))
    return out


def verdict(m, rc, data):
    if data is None:
        return "ERROR", "no JSON report (exit %s)" % rc, []
    fails = failures(data)
    if rc not in (0, 1):
        return "ERROR", "vitest exit %s" % rc, fails
    if (rc == 1) != bool(fails):
        return "ERROR", "exit %s does not match %d failed tests" % (rc, len(fails)), fails
    want_file = m.get("expect_file", TEST_FILE)  # a mutant in a helper shared with startNewEgg is guarded by that test, in another file
    matched = [f for f in fails if f[0].endswith(want_file) and m["expect"] in f[1]]
    if matched:
        return "CAUGHT", "", fails
    if fails:
        return "CAUGHT-BY-OTHER", "named test did not fail", fails
    return "SURVIVED", "", fails


def occurrences(m):
    """How many times the first `old` occurs in the real file; a mutant with `also` replaces counts 0 if any of those does not occur exactly once."""
    text = read(os.path.join(REAL, m["file"]))
    if any(text.count(o) != 1 for o, _ in m["also"]):
        return 0
    return text.count(m["old"])


def row_title_ok(test_file, expect):
    """A title made from a table row, `it(`${name}: tail`)`: `expect` is "<row key>: <tail>". The row key must be a key of a table in the file and the first 40 characters of the tail must be in the file."""
    key, _, tail = expect.partition(": ")
    text = read(os.path.join(REAL, test_file))
    return ('"%s":' % key) in text and tail[:40] in text


def titles_of(test_file):
    """The titles of the `it(...)` tests in a test file (double-quoted, as this repo writes them)."""
    text = read(os.path.join(REAL, test_file))
    return re.findall(r'\bit\(\s*"((?:[^"\\]|\\.)*)"', text)


def do_list():
    bad = 0
    known = {f: titles_of(f) for f in TESTS}
    for m in MUTANTS if EQUIV_MODE else MUTANTS + EQUIVALENT:
        f = m.get("expect_file", TEST_FILE)
        if m["expect"] != "(none)" and not any(m["expect"] in t for t in known[f]) and not row_title_ok(f, m["expect"]):
            bad += 1
            print("NO TEST TITLE in %s contains the expect of %s: %s" % (f, m["id"], m["expect"]))
    print("%-32s %5s  %-22s %-22s %s" % ("id", "count", "file", "expect_file", "expect (title substring)"))
    rows = MUTANTS if EQUIV_MODE else MUTANTS + EQUIVALENT  # (the default list checks the EQUIVALENT texts too: they must occur once as well)
    for m in rows:
        n = occurrences(m)
        if n != 1:
            bad += 1
        print("%-32s %5d  %-22s %-22s %s" % (m["id"], n, m["file"], m.get("expect_file", TEST_FILE).split("/")[-1], m["expect"]))
    print("LIST total=%d bad=%d" % (len(rows), bad))
    return 0 if bad == 0 else 1


def do_run():
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(ORIG, exist_ok=True)
    if not os.path.isdir(os.path.join(REAL, "node_modules")):
        print("node_modules missing in the real repo; cannot run vitest")
        return 2
    fresh_copy()
    print("copy made: %s (node_modules symlinked to the real repo)" % COPY)

    # Baseline: no mutation, must pass.
    try:
        rc, data = run_vitest("baseline", BASELINE)
    except Exception as e:  # a hung or missing vitest is a stop (exit 2), not a traceback
        print("BASELINE FAILED to run: %r" % (e,))
        return 2
    if rc != 0 or data is None or data.get("numFailedTests") != 0 or data.get("numPassedTests", 0) == 0:
        print("BASELINE FAILED: exit %s, failed %s, passed %s (see %s)" % (rc, data and data.get("numFailedTests"), data and data.get("numPassedTests"), os.path.join(OUT, "baseline.log")))
        return 2
    print("BASELINE ok: exit 0, %d tests passed" % data["numPassedTests"])

    results = []
    fatal = None
    for m in MUTANTS:
        path = os.path.join(COPY, m["file"])
        orig = read(path)
        n = orig.count(m["old"])
        bad_also = [o for o, _ in m["also"] if orig.count(o) != 1]
        if n != 1 or bad_also:
            results.append((m, "ERROR", "old occurs %d times in the copy%s" % (n, (", and %d `also` text(s) do not occur exactly once" % len(bad_also)) if bad_also else ""), []))
            continue
        write(os.path.join(ORIG, m["file"].replace("/", "__")), orig)
        try:
            text = orig.replace(m["old"], m["new"], 1)
            for o, nw in m["also"]:
                if text.count(o) != 1:  # the earlier replaces moved or copied it
                    raise RuntimeError("an `also` old text does not occur exactly once after the earlier replaces")
                text = text.replace(o, nw, 1)
            write(path, text)
            rc, data = run_vitest(m["id"], BASELINE if EQUIV_MODE else [m.get("expect_file", TEST_FILE)])  # an EQUIVALENT mutant must leave every test of the baseline passing, the Kid ones too
            v, note, fails = verdict(m, rc, data)
        except Exception as e:  # a runner problem is an ERROR, the loop goes on
            v, note, fails = "ERROR", "runner exception: %r" % (e,), []
        finally:
            write(path, orig)
            if read(path) != orig:
                fatal = "restore failed for " + m["file"]
        results.append((m, v, note, fails))
        print("%-32s %s" % (m["id"], v), flush=True)
        if fatal:
            break
    if fatal:
        print("FATAL:", fatal)
        return 2

    # The copy must match the real tree again.
    same = True
    for sub in ("src", "tests"):
        d = subprocess.run(["diff", "-r", os.path.join(REAL, sub), os.path.join(COPY, sub)], capture_output=True, text=True)
        if d.returncode != 0:
            same = False
            print("DIFF in %s (rc %d):\n%s" % (sub, d.returncode, d.stdout[:2000] + d.stderr[:500]))
    print("COPY CHECK: src and tests %s the real repo" % ("identical to" if same else "DIFFER from"))

    print()
    print("%-32s %-17s %-55s %s" % ("id", "verdict", "expect (title substring)", "failed titles (shortened)"))
    counts = {"CAUGHT": 0, "CAUGHT-BY-OTHER": 0, "SURVIVED": 0, "ERROR": 0}
    for m, v, note, fails in results:
        counts[v] += 1
        shown = [short(t, 70) for _, t in fails[:2]]
        if len(fails) > 2:
            shown.append("(+%d more)" % (len(fails) - 2))
        extra = (" [" + note + "]") if note else ""
        print("%-32s %-17s %-55s %s%s" % (m["id"], v, short(m["expect"], 55), " | ".join(shown), extra))
    print()
    print("SUMMARY caught=%d other=%d survived=%d error=%d of %d" % (counts["CAUGHT"], counts["CAUGHT-BY-OTHER"], counts["SURVIVED"], counts["ERROR"], len(MUTANTS)))
    if not same:
        return 2
    if EQUIV_MODE:
        return 0 if counts["SURVIVED"] == len(MUTANTS) else 1
    return 0 if counts["CAUGHT"] == len(MUTANTS) else 1


def main():
    global EQUIV_MODE
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--list", action="store_true", help="check the occurrences and print the mutants; run no tests")
    ap.add_argument("--equivalents", action="store_true", help="run the EQUIVALENT mutants instead: each must leave every test passing (SURVIVED), else the argument for leaving it out is wrong")
    ap.add_argument("--only", help="run only these mutants (comma separated ids), after the same baseline; the summary counts only them (an unknown or empty id stops the run, exit 2)")
    args = ap.parse_args()
    if args.equivalents:
        EQUIV_MODE = True
        MUTANTS[:] = EQUIVALENT
        if not MUTANTS:
            print("the EQUIVALENT list is empty: there is nothing to run")  # (a run of zero mutants must not read as a pass)
            return 2
    if args.only is not None:
        ids = [i.strip() for i in args.only.split(",")]
        known = {m["id"] for m in MUTANTS}
        bad = [i for i in ids if i not in known]  # (an empty id is never known)
        if bad:
            print("unknown or empty mutant id: %s" % bad)
            return 2
        MUTANTS[:] = [m for m in MUTANTS if m["id"] in ids]
    if args.list:
        return do_list()
    return do_run()


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda signum, frame: sys.exit(143))  # SystemExit runs the restore in each `finally`
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("interrupted: the copy's current file was restored in its finally")
        sys.exit(130)
