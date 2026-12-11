// The PIN lock's decisions (src/sync/lock.ts): which door asks, the wrong tries and their wait, the pad's steps and the page coming back to the
// front. No screen, storage or network is involved; the cases are in docs/profiles-plan.md section 11.3 (the unit bullets after "Hash").
import { describe, expect, it, vi } from "vitest";
import {
  WAIT_MS,
  gateFor,
  kidsCanOpenAnAdult,
  padStep,
  secondsLeft,
  startPad,
  startPadCancelable,
  tryEntry,
  watchVisible,
} from "../src/sync/lock";
import type { Entry, PadEffect, PadEvent, PadMode, PadState, TryStore, Tries } from "../src/sync/lock";
import type { Profile } from "../src/sync/profiles";

// ---- Which door asks ----

const hA = "hash-of-A";
const hB = "hash-of-B";
const A: Profile = { id: 2, name: "Ann", kind: "adult", pinHash: hA };
const B: Profile = { id: 5, name: "Ben", kind: "adult", pinHash: hB };
const C: Profile = { id: 8, name: "Cy", kind: "adult" };
const K: Profile = { id: 3, name: "Kay", kind: "kid" };
const L: Profile = { id: 6, name: "Lou", kind: "kid" };
const LIST = [B, A, K, C, L]; // not in id order on purpose
const free = { answer: "free" };
const never = { answer: "never" };
const unlock = (...hashes: string[]) => ({ answer: "ask", mode: "unlock", hashes });
const anyAdult = (...hashes: string[]) => ({ answer: "ask", mode: "any-adult", hashes });
const noPin = (profile: Profile): Profile => ({ id: profile.id, name: profile.name, kind: profile.kind });

describe("which door asks for a PIN", () => {
  it("enter: a profile with a PIN asks for its own, one without opens, a kid opens", () => {
    expect(gateFor("enter", A.id, LIST)).toEqual(unlock(hA));
    expect(gateFor("enter", B.id, LIST)).toEqual(unlock(hB));
    expect(gateFor("enter", C.id, LIST)).toEqual(free);
    expect(gateFor("enter", K.id, LIST)).toEqual(free);
  });

  it("enter follows the stored list: the same list asks with a PIN in it and opens without (the first open after a PIN is set elsewhere)", () => {
    expect(gateFor("enter", A.id, [noPin(A), K])).toEqual(free);
    expect(gateFor("enter", A.id, [A, K])).toEqual(unlock(hA));
  });

  it("settings: an adult opens at once, with a PIN or without", () => {
    expect(gateFor("settings", A.id, LIST)).toEqual(free);
    expect(gateFor("settings", C.id, LIST)).toEqual(free);
  });

  it("settings in a kid profile asks any grown-up's PIN, in id order whatever the order of the list", () => {
    expect(gateFor("settings", K.id, LIST)).toEqual(anyAdult(hA, hB));
    expect(gateFor("settings", L.id, [B, A, L])).toEqual(anyAdult(hA, hB));
  });

  it("settings in a kid profile with one grown-up's PIN asks that one, and with none opens", () => {
    expect(gateFor("settings", K.id, [noPin(B), A, K, C])).toEqual(anyAdult(hA));
    expect(gateFor("settings", K.id, [B, noPin(A), K, C])).toEqual(anyAdult(hB));
    expect(gateFor("settings", K.id, [noPin(A), noPin(B), K, C])).toEqual(free);
  });

  it("dev: a kid gets nothing, whether or not any grown-up has a PIN", () => {
    expect(gateFor("dev", K.id, LIST)).toEqual(never);
    expect(gateFor("dev", K.id, [noPin(A), K])).toEqual(never);
  });

  it("dev: an adult with a PIN asks for its own only, even when another grown-up has one; an adult with none opens", () => {
    expect(gateFor("dev", A.id, LIST)).toEqual(unlock(hA));
    expect(gateFor("dev", B.id, LIST)).toEqual(unlock(hB));
    expect(gateFor("dev", C.id, LIST)).toEqual(free);
  });

  it("lock: asks the open profile's own PIN before a change or removal; a profile with none, and a kid, are free", () => {
    expect(gateFor("lock", A.id, LIST)).toEqual(unlock(hA));
    expect(gateFor("lock", B.id, LIST)).toEqual(unlock(hB));
    expect(gateFor("lock", C.id, LIST)).toEqual(free);
    expect(gateFor("lock", K.id, LIST)).toEqual(free);
  });

  it("with no list every action is free, for any open id", () => {
    for (const openId of [null, A.id, K.id]) {
      for (const action of ["enter", "settings", "dev", "lock"] as const) expect(gateFor(action, openId, null), `${action} ${openId}`).toEqual(free);
    }
  });

  it("no open id means the first profile of the list", () => {
    expect(gateFor("enter", null, [B, A, K])).toEqual(unlock(hB));
    expect(gateFor("dev", null, [K, A])).toEqual(never);
    expect(gateFor("enter", null, [C, A])).toEqual(free);
  });

  it("an id that is not in the list is treated like an unknown list", () => {
    expect(gateFor("enter", 99, LIST)).toEqual(free);
    expect(gateFor("dev", 99, LIST)).toEqual(free);
  });
});

describe("the warning line of the Lock part", () => {
  it("is on exactly while a kid exists and a grown-up has no PIN", () => {
    expect(kidsCanOpenAnAdult([A, K])).toBe(false); // every adult has a PIN
    expect(kidsCanOpenAnAdult([A, B, K, L])).toBe(false);
    expect(kidsCanOpenAnAdult([C, K])).toBe(true);
    expect(kidsCanOpenAnAdult([A, C, K])).toBe(true); // one grown-up with none is enough
    expect(kidsCanOpenAnAdult([C, noPin(A)])).toBe(false); // no kid
    expect(kidsCanOpenAnAdult([C])).toBe(false);
    expect(kidsCanOpenAnAdult([])).toBe(false);
  });
});

// ---- Wrong tries ----

const NOW = 1_000_000;
const MS = 60_000; // a literal: WAIT_MS imported here could not catch that constant changing (the first test of "wrong tries" pins it as well)

function store(initial: unknown = null) {
  const fake = {
    record: initial as unknown,
    loads: 0,
    writes: [] as Tries[],
    async load() {
      fake.loads += 1;
      return fake.record;
    },
    async write(record: Tries) {
      fake.writes.push(record);
      fake.record = record;
    },
  };
  return fake;
}

const hashOf = (pin: string) => `h:${pin}`;
const checkWith = () => vi.fn(async (pin: string, hash: string) => hash === hashOf(pin));

function harness(initial: unknown = null) {
  const tries = store(initial);
  const clock = { t: NOW };
  const check = checkWith();
  const entry = (pin: string, hashes: string[] = [hashOf("1234")]) => tryEntry({ pin, hashes, tries: tries as TryStore, now: () => clock.t, check });
  return { tries, clock, check, entry };
}

describe("wrong tries", () => {
  it("counts four wrong entries without a wait, and the fifth starts a flat 60 second wait with the count back at 0", async () => {
    expect(WAIT_MS).toBe(60_000);
    const { tries, entry } = harness();
    for (let n = 1; n <= 4; n++) {
      expect(await entry("0000")).toEqual({ outcome: "wrong" });
      expect(tries.record).toEqual({ count: n, until: 0 });
    }
    expect(await entry("0000")).toEqual({ outcome: "wrong", until: NOW + MS });
    expect(tries.record).toEqual({ count: 0, until: NOW + MS });
  });

  it("refuses a try before the wait ends with no hash computed and nothing counted, and takes one at the end", async () => {
    const { tries, clock, check, entry } = harness({ count: 0, until: NOW + MS });
    clock.t = NOW + MS - 1;
    expect(await entry("1234")).toEqual({ outcome: "waiting", until: NOW + MS });
    expect(await entry("0000")).toEqual({ outcome: "waiting", until: NOW + MS });
    expect(check).not.toHaveBeenCalled();
    expect(tries.writes).toEqual([]);
    expect(tries.record).toEqual({ count: 0, until: NOW + MS });
    clock.t = NOW + MS;
    expect(await entry("1234")).toEqual({ outcome: "right" });
    expect(check).toHaveBeenCalledTimes(1);
  });

  it("starts the count again at 0 when a wait is over: four wrong, then a right one, with no new wait in between", async () => {
    const { tries, clock, entry } = harness();
    for (let n = 0; n < 5; n++) await entry("0000");
    clock.t = NOW + MS;
    for (let n = 1; n <= 4; n++) {
      expect(await entry("0000"), `wrong ${n} after the wait`).toEqual({ outcome: "wrong" });
      expect(tries.record).toEqual({ count: n, until: 0 });
    }
    expect(await entry("1234")).toEqual({ outcome: "right" });
  });

  it("waits again after another five wrong entries, the same flat 60 seconds", async () => {
    const { clock, entry } = harness();
    for (let n = 0; n < 5; n++) await entry("0000");
    clock.t = NOW + MS + 5_000;
    for (let n = 0; n < 4; n++) await entry("0000");
    expect(await entry("0000")).toEqual({ outcome: "wrong", until: NOW + MS + 5_000 + MS });
  });

  it("clears the count on a right entry: four wrong, a right one, then four wrong do not wait", async () => {
    const { tries, entry } = harness();
    for (let n = 0; n < 4; n++) await entry("0000");
    expect(await entry("1234")).toEqual({ outcome: "right" });
    expect(tries.record).toEqual({ count: 0, until: 0 });
    for (let n = 1; n <= 4; n++) expect(await entry("0000")).toEqual({ outcome: "wrong" });
    expect(await entry("0000")).toEqual({ outcome: "wrong", until: NOW + MS });
  });

  it("counts a wait up to 60,000 ms ahead as it is and one further ahead (a clock set back) as 60,000", async () => {
    for (const [ahead, shown] of [[MS - 1, MS - 1], [MS, MS], [MS + 1, MS], [10 * MS, MS]] as const) {
      const { entry } = harness({ count: 0, until: NOW + ahead });
      expect(await entry("1234"), `${ahead} ahead`).toEqual({ outcome: "waiting", until: NOW + shown });
    }
  });

  it("reads a record that is not { count, until } of finite, non-negative numbers as empty", async () => {
    const bad: unknown[] = [null, undefined, "x", 7, [], {}, { count: 1 }, { until: 5 }, { count: "3", until: 0 }, { count: -1, until: 0 }, { count: 0, until: -1 }, { count: NaN, until: 0 }, { count: 2, until: Infinity }, { count: Infinity, until: 0 }, { count: 4, until: NaN }];
    for (const record of bad) {
      const { tries, entry } = harness(record);
      expect(await entry("0000"), JSON.stringify(record)).toEqual({ outcome: "wrong" });
      expect(tries.record, JSON.stringify(record)).toEqual({ count: 1, until: 0 });
    }
  });

  it("counts a record that cannot be read as empty, with nothing remembered in memory between tries", async () => {
    const tries = store();
    tries.load = async () => {
      throw new Error("blocked");
    };
    const writes: Tries[] = [];
    tries.write = async (record) => {
      writes.push(record);
      throw new Error("blocked");
    };
    const entry = (pin: string) => tryEntry({ pin, hashes: [hashOf("1234")], tries: tries as TryStore, now: () => NOW, check: checkWith() });
    for (let n = 0; n < 6; n++) expect(await entry("0000")).toEqual({ outcome: "wrong" });
    expect(writes).toEqual(Array.from({ length: 6 }, () => ({ count: 1, until: 0 }))); // every try starts from the stored count, which is nothing
    expect(await entry("1234")).toEqual({ outcome: "right" });
  });

  it("is not stopped by a write that fails: the answer is still given", async () => {
    const tries = store();
    tries.write = async () => {
      throw new Error("blocked");
    };
    const entry = (pin: string) => tryEntry({ pin, hashes: [hashOf("1234")], tries: tries as TryStore, now: () => NOW, check: checkWith() });
    expect(await entry("0000")).toEqual({ outcome: "wrong" });
    expect(await entry("1234")).toEqual({ outcome: "right" });
  });

  it("counts one entry once however many hashes it is checked against", async () => {
    const { tries, check, entry } = harness();
    expect(await entry("0000", ["a", "b", "c"])).toEqual({ outcome: "wrong" });
    expect(check).toHaveBeenCalledTimes(3);
    expect(tries.record).toEqual({ count: 1, until: 0 });
  });

  it("counts a check that throws as a wrong entry, and goes on to the next hash", async () => {
    const tries = store();
    const throwing = async () => {
      throw new Error("crypto failed");
    };
    const run = (check: (pin: string, hash: string) => Promise<boolean>, hashes: string[]) => tryEntry({ pin: "1234", hashes, tries: tries as TryStore, now: () => NOW, check });
    expect(await run(throwing, ["a"])).toEqual({ outcome: "wrong" });
    expect(tries.record).toEqual({ count: 1, until: 0 });
    const second = async (_pin: string, hash: string) => {
      if (hash === "a") throw new Error("crypto failed");
      return hash === "b";
    };
    expect(await run(second, ["a", "b"])).toEqual({ outcome: "right" });
  });

  it("checks the hashes in the order given and stops at the first match", async () => {
    const hashes = [hashOf("1111"), hashOf("2222"), hashOf("3333")];
    const first = harness();
    expect(await first.entry("1111", hashes)).toEqual({ outcome: "right" });
    expect(first.check.mock.calls).toEqual([["1111", hashOf("1111")]]);
    const third = harness();
    expect(await third.entry("3333", hashes)).toEqual({ outcome: "right" });
    expect(third.check.mock.calls.map(([, hash]) => hash)).toEqual(hashes);
    const none = harness();
    expect(await none.entry("9999", hashes)).toEqual({ outcome: "wrong" });
    expect(none.check.mock.calls.map(([, hash]) => hash)).toEqual(hashes);
  });

  it("reads the record again before counting: a count another window wrote meanwhile is kept, and a wait it set is not overwritten", async () => {
    const counted = harness();
    counted.check.mockImplementation(async () => {
      counted.tries.record = { count: 2, until: 0 }; // the other window counted two while this one was hashing
      return false;
    });
    expect(await counted.entry("0000")).toEqual({ outcome: "wrong" });
    expect(counted.tries.record).toEqual({ count: 3, until: 0 });

    const waited = harness();
    const theirs = { count: 0, until: NOW + 30_000 };
    waited.check.mockImplementation(async () => {
      waited.tries.record = theirs; // the other window reached its fifth wrong entry meanwhile
      return false;
    });
    expect(await waited.entry("0000")).toEqual({ outcome: "wrong" });
    expect(waited.tries.record).toBe(theirs);
    expect(waited.tries.writes).toEqual([]);
  });

  it("reads the record before any hash: a wait the stored record holds is honoured whatever the entry", async () => {
    const { tries, check, entry } = harness({ count: 3, until: NOW + 1 });
    expect(await entry("1234")).toEqual({ outcome: "waiting", until: NOW + 1 });
    expect(tries.loads).toBe(1);
    expect(check).not.toHaveBeenCalled();
  });
});

describe("how long a wait still has to run", () => {
  it("rounds up, so the last millisecond shows 1 and the end shows 0", () => {
    expect(secondsLeft(NOW + MS, NOW)).toBe(60);
    expect(secondsLeft(NOW + MS, NOW + 1)).toBe(60);
    expect(secondsLeft(NOW + MS, NOW + 1_000)).toBe(59);
    expect(secondsLeft(NOW + MS, NOW + MS - 1)).toBe(1);
    expect(secondsLeft(NOW + MS, NOW + MS)).toBe(0);
    expect(secondsLeft(NOW + MS, NOW + MS + 5)).toBe(0);
  });
});

// ---- The pad's steps ----

interface Run {
  state: PadState;
  effects: PadEffect[];
}

// Feeds events one after another and collects every effect asked for.
function play(state: PadState, ...events: PadEvent[]): Run {
  const effects: PadEffect[] = [];
  for (const event of events) {
    const next = padStep(state, event);
    state = next.state;
    effects.push(...next.effects);
  }
  return { state, effects };
}

type Answer = Extract<PadEvent, { type: "gate" }>["gate"];
const digits = (text: string): PadEvent[] => [...text].map((digit) => ({ type: "digit", digit }));
const result = (attempt: number, entry: Entry): PadEvent => ({ type: "result", attempt, entry });
const WRONG: Entry = { outcome: "wrong" };
const RIGHT: Entry = { outcome: "right" };
const pad = (mode: PadMode, hashes: string[] = [hA], cancelable = true) => startPad(mode, hashes, cancelable);
const finishes = (effects: PadEffect[]) => effects.filter((effect) => effect.do === "finish");

describe("the pad: checking a PIN", () => {
  it("asks for a check when the fourth digit is typed, with the hashes it holds and an attempt number", () => {
    const run = play(pad("unlock"), ...digits("123"));
    expect(run.effects).toEqual([]);
    expect(run.state.digits).toBe("123");
    const full = play(run.state, ...digits("4"));
    expect(full.effects).toEqual([{ do: "check", pin: "1234", attempt: 1, hashes: [hA] }]);
    expect(full.state.phase).toBe("checking");
  });

  it("takes no second entry while one is being checked", () => {
    const run = play(pad("unlock"), ...digits("1234"), ...digits("5678"), { type: "backspace" });
    expect(run.effects).toHaveLength(1);
    expect(run.state.digits).toBe("1234");
    expect(run.state.phase).toBe("checking");
  });

  it("goes back to entry on a wrong entry: the dots clear, the pad shakes, and the next entry is a new attempt", () => {
    const run = play(pad("unlock"), ...digits("1234"), result(1, WRONG));
    expect(run.state).toMatchObject({ phase: "idle", digits: "", shakes: 1, why: "wrong", waitUntil: null });
    expect(play(run.state, ...digits("4")).state.why).toBeNull(); // the next key clears the reason
    const again = play(run.state, ...digits("4321"));
    expect(again.effects).toEqual([{ do: "check", pin: "4321", attempt: 2, hashes: [hA] }]);
  });

  it("goes back to entry when the check threw (the entry comes back as a wrong one)", async () => {
    const tries = store();
    const throwing = async () => {
      throw new Error("crypto failed");
    };
    const first = play(pad("unlock"), ...digits("1234"));
    const [effect] = first.effects as [Extract<PadEffect, { do: "check" }>];
    const entry = await tryEntry({ pin: effect.pin, hashes: effect.hashes, tries: tries as TryStore, now: () => NOW, check: throwing });
    const back = play(first.state, result(effect.attempt, entry));
    expect(back.state).toMatchObject({ phase: "idle", digits: "", shakes: 1 });
    expect(tries.record).toEqual({ count: 1, until: 0 });
  });

  it("shows a wait when the fifth wrong entry sets one or a try is refused, takes no keys during it, and takes them again when it is over", () => {
    const waiting = play(pad("unlock"), ...digits("1234"), result(1, { outcome: "wrong", until: NOW + MS }));
    expect(waiting.state).toMatchObject({ phase: "idle", shakes: 1, waitUntil: NOW + MS });
    const typed = play(waiting.state, ...digits("1234"), { type: "backspace" });
    expect(typed.state).toEqual(waiting.state);
    expect(typed.effects).toEqual([]);
    const over = play(waiting.state, { type: "waitOver" }, ...digits("12"));
    expect(over.state).toMatchObject({ waitUntil: null, digits: "12" });

    const refused = play(pad("unlock"), ...digits("1234"), result(1, { outcome: "waiting", until: NOW + 5_000 }));
    expect(refused.state).toMatchObject({ phase: "idle", digits: "", shakes: 0, waitUntil: NOW + 5_000 });
  });

  it("deletes the last digit with Backspace and does nothing on an empty entry", () => {
    expect(play(pad("unlock"), ...digits("12"), { type: "backspace" }).state.digits).toBe("1");
    expect(play(pad("unlock"), { type: "backspace" }).state.digits).toBe("");
  });

  it("ignores anything that is not one digit", () => {
    for (const digit of ["a", "", "12", " ", "١"]) expect(play(pad("unlock"), { type: "digit", digit }).state.digits, JSON.stringify(digit)).toBe("");
  });

  it("opens on a right entry, once: every later digit, result, answer, Cancel and timer is ignored", () => {
    const done = play(pad("unlock"), ...digits("1234"), result(1, RIGHT));
    expect(done.effects).toEqual([{ do: "check", pin: "1234", attempt: 1, hashes: [hA] }, { do: "finish", result: "open" }]);
    expect(done.state.phase).toBe("done");
    const events: PadEvent[] = [...digits("1234"), { type: "backspace" }, result(1, RIGHT), result(2, WRONG), { type: "gate", gate: { answer: "free" } }, { type: "gate", gate: { answer: "ask", hashes: [hB] } }, { type: "cancel" }, { type: "waitOver" }];
    for (const event of events) {
      const next = padStep(done.state, event);
      expect(next.effects, JSON.stringify(event)).toEqual([]);
      expect(next.state, JSON.stringify(event)).toBe(done.state);
    }
  });

  it("drops a result that arrives after Cancel", () => {
    const run = play(pad("unlock"), ...digits("1234"), { type: "cancel" }, result(1, RIGHT));
    expect(finishes(run.effects)).toEqual([]);
    expect(run.effects.at(-1)).toEqual({ do: "cancel" });
    expect(run.state.phase).toBe("done");
  });

  it("drops a result of an older attempt, and one that arrives when nothing is being checked", () => {
    const wrong = play(pad("unlock"), ...digits("1234"), result(1, WRONG), ...digits("5678"));
    expect(play(wrong.state, result(1, RIGHT)).effects).toEqual([]); // attempt 1 is over, attempt 2 is the one checking
    const idle = play(pad("unlock"));
    expect(play(idle.state, result(0, RIGHT)).effects).toEqual([]);
    expect(play(idle.state, result(1, RIGHT)).effects).toEqual([]);
  });
});

describe("the pad: following the list", () => {
  it("lets the player in without an entry when the PIN was cleared, in unlock and any-adult, also while an entry is being checked", () => {
    for (const mode of ["unlock", "any-adult"] as const) {
      expect(finishes(play(pad(mode), { type: "gate", gate: { answer: "free" } }).effects), mode).toEqual([{ do: "finish", result: "open" }]);
      const checking = play(pad(mode), ...digits("1234"), { type: "gate", gate: { answer: "free" } }, result(1, RIGHT));
      expect(finishes(checking.effects), mode).toEqual([{ do: "finish", result: "open" }]);
    }
  });

  it("closes a clear pad with nothing sent when the PIN was cleared, and sends the removal on a right entry", () => {
    expect(play(pad("clear"), { type: "gate", gate: { answer: "free" } }).effects).toEqual([{ do: "finish", result: "close" }]);
    expect(finishes(play(pad("clear"), ...digits("1234"), result(1, RIGHT)).effects)).toEqual([{ do: "finish", result: "remove" }]);
  });

  it("moves a change pad on to the new PIN when the PIN was cleared, and drops the check that was running", () => {
    const run = play(pad("change"), ...digits("1234"), { type: "gate", gate: { answer: "free" } });
    expect(run.state).toMatchObject({ stage: "new", phase: "idle", digits: "", attempt: 2 });
    expect(run.effects).toHaveLength(1); // the check; nothing finished
    const late = play(run.state, result(1, RIGHT));
    expect(late.state).toBe(run.state);
    expect(late.effects).toEqual([]);
    const idle = play(pad("change"), { type: "gate", gate: { answer: "free" } });
    expect(idle.state).toMatchObject({ stage: "new", phase: "idle" });
    expect(idle.effects).toEqual([]);
  });

  it("replaces the hashes with another list's for the next entry only: a check already running keeps the ones it started with, and its result still counts", () => {
    const first = play(pad("unlock", [hA]), ...digits("1234"));
    const swapped = play(first.state, { type: "gate", gate: { answer: "ask", hashes: [hB] } });
    expect(first.effects).toEqual([{ do: "check", pin: "1234", attempt: 1, hashes: [hA] }]);
    expect(swapped.state.hashes).toEqual([hB]);
    expect(swapped.state.phase).toBe("checking");
    const next = play(swapped.state, result(1, WRONG), ...digits("5678"));
    expect(next.effects).toEqual([{ do: "check", pin: "5678", attempt: 2, hashes: [hB] }]);
  });

  it("changes nothing for an answer with the same hashes", () => {
    const start = pad("unlock", [hA, hB]);
    expect(padStep(start, { type: "gate", gate: { answer: "ask", hashes: [hA, hB] } }).state).toBe(start);
    expect(padStep(start, { type: "gate", gate: { answer: "ask", hashes: [hB, hA] } }).state.hashes).toEqual([hB, hA]);
  });

  it("takes no answer on a set pad", () => {
    const start = pad("set", []);
    for (const gate of [{ answer: "free" }, { answer: "ask", hashes: [hA] }] satisfies Answer[]) {
      const next = padStep(start, { type: "gate", gate });
      expect(next.state).toBe(start);
      expect(next.effects).toEqual([]);
    }
  });

  it("takes no answer on a change pad once the new PIN steps have begun", () => {
    const begun = play(pad("change"), ...digits("1234"), result(1, RIGHT), ...digits("55"));
    expect(begun.state).toMatchObject({ stage: "new", digits: "55" });
    for (const gate of [{ answer: "free" }, { answer: "ask", hashes: [hB] }] satisfies Answer[]) {
      const next = padStep(begun.state, { type: "gate", gate });
      expect(next.state).toBe(begun.state);
      expect(next.effects).toEqual([]);
    }
    const again = play(begun.state, ...digits("55"));
    expect(again.state.stage).toBe("again");
    expect(padStep(again.state, { type: "gate", gate: { answer: "free" } }).state).toBe(again.state);
  });
});

describe("the pad: a new PIN", () => {
  it("asks for it twice and saves it when the two match", () => {
    const first = play(pad("set", []), ...digits("4821"));
    expect(first.effects).toEqual([]); // the first entry saves nothing: it only waits for the second
    expect(first.state).toMatchObject({ stage: "again", first: "4821", digits: "", phase: "idle" });
    const run = play(first.state, ...digits("4821"));
    expect(run.effects).toEqual([{ do: "finish", result: "save", pin: "4821" }]);
    expect(run.state.phase).toBe("done");
  });

  it("starts over on a mismatch, sets nothing and keeps neither entry", () => {
    const mismatch = play(pad("set", []), ...digits("1111"), ...digits("2222"));
    expect(mismatch.effects).toEqual([]);
    expect(mismatch.state).toMatchObject({ stage: "new", first: "", digits: "", shakes: 1, why: "mismatch", phase: "idle" });
    const saved = play(mismatch.state, ...digits("3333"), ...digits("3333"));
    expect(saved.effects).toEqual([{ do: "finish", result: "save", pin: "3333" }]);
    // the entries of the failed round do not count towards the next
    expect(play(mismatch.state, ...digits("2222"), ...digits("2222")).effects).toEqual([{ do: "finish", result: "save", pin: "2222" }]);
    expect(play(mismatch.state, ...digits("3333"), ...digits("1111")).effects).toEqual([]);
  });

  it("makes no check on a set pad", () => {
    expect(play(pad("set", []), ...digits("1234")).effects).toEqual([]);
  });

  it("needs the current PIN first in change: the first entry is a check, then the new PIN twice, then it saves", () => {
    const first = play(pad("change"), ...digits("1234"));
    expect(first.effects).toEqual([{ do: "check", pin: "1234", attempt: 1, hashes: [hA] }]);
    expect(first.state.stage).toBe("check");
    const wrong = play(first.state, result(1, WRONG));
    expect(wrong.state.stage).toBe("check");
    const right = play(first.state, result(1, RIGHT));
    expect(right.state).toMatchObject({ stage: "new", phase: "idle", digits: "" });
    expect(right.effects).toEqual([]);
    const saved = play(right.state, ...digits("9876"), ...digits("9876"));
    expect(saved.effects).toEqual([{ do: "finish", result: "save", pin: "9876" }]);
  });

  it("starts the new PIN over, not the current one, on a mismatch in change", () => {
    const run = play(pad("change"), ...digits("1234"), result(1, RIGHT), ...digits("1111"), ...digits("2222"));
    expect(run.state).toMatchObject({ stage: "new", first: "", shakes: 1 });
  });

  it("needs the current PIN in clear before it sends the removal", () => {
    const start = play(pad("clear"), ...digits("1234"));
    expect(finishes(start.effects)).toEqual([]);
    expect(start.state.phase).toBe("checking");
    expect(finishes(play(start.state, result(1, WRONG)).effects)).toEqual([]);
  });
});

describe("the pad: Cancel", () => {
  const modes: PadMode[] = ["unlock", "any-adult", "set", "change", "clear"];

  it("is accepted in every mode, ends in done and asks to cancel once", () => {
    for (const mode of modes) {
      const run = play(pad(mode, mode === "set" ? [] : [hA]), { type: "cancel" });
      expect(run.effects, mode).toEqual([{ do: "cancel" }]);
      expect(run.state.phase, mode).toBe("done");
      expect(play(run.state, { type: "cancel" }, ...digits("1234")).effects, mode).toEqual([]);
    }
  });

  it("is accepted while an entry is being checked and while a wait runs", () => {
    const checking = play(pad("unlock"), ...digits("1234"), { type: "cancel" });
    expect(checking.effects.at(-1)).toEqual({ do: "cancel" });
    const waiting = play(pad("unlock"), ...digits("1234"), result(1, { outcome: "wrong", until: NOW + MS }), { type: "cancel" });
    expect(waiting.effects.at(-1)).toEqual({ do: "cancel" });
    expect(waiting.state.phase).toBe("done");
  });

  it("is ignored by a pad that has none (the start pad of one player, or of a device that cannot keep a choice)", () => {
    const start = pad("unlock", [hA], false);
    const next = padStep(start, { type: "cancel" });
    expect(next.state).toBe(start);
    expect(next.effects).toEqual([]);
  });

  it("is offered on the start pad only with two or more players and a choice that can be kept", () => {
    expect(startPadCancelable(2, true)).toBe(true);
    expect(startPadCancelable(5, true)).toBe(true);
    expect(startPadCancelable(1, true)).toBe(false);
    expect(startPadCancelable(0, true)).toBe(false);
    expect(startPadCancelable(2, false)).toBe(false);
    expect(startPadCancelable(1, false)).toBe(false);
  });
});

// ---- Coming back to the front ----

class FakeDocument extends EventTarget {
  visibilityState = "hidden";
  show(state: "visible" | "hidden") {
    this.visibilityState = state;
    this.dispatchEvent(new Event("visibilitychange"));
  }
}

describe("watching the page come to the front", () => {
  it("refreshes when the page becomes visible and not when it becomes hidden", () => {
    const doc = new FakeDocument();
    const refresh = vi.fn();
    watchVisible(doc, refresh);
    doc.show("hidden");
    expect(refresh).not.toHaveBeenCalled();
    doc.show("visible");
    expect(refresh).toHaveBeenCalledTimes(1);
    doc.show("visible");
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("stops when the returned function is called", () => {
    const doc = new FakeDocument();
    const refresh = vi.fn();
    const stop = watchVisible(doc, refresh);
    stop();
    doc.show("visible");
    expect(refresh).not.toHaveBeenCalled();
  });
});
