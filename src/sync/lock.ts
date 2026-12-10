// The PIN lock's decisions, with no screen, no storage and no network in them: the pad in src/ui/PinPad.tsx draws what these functions
// decide and does what they ask for, and vitest runs them as plain functions. The rules are in docs/profiles-plan.md section 11.2 items 4 to 6.

import type { Profile } from "./profiles";

// ---- Which door asks for a PIN ----

export type GateAction = "enter" | "settings" | "dev" | "lock";

// `unlock`: the open or chosen profile's own PIN. `any-adult`: the PIN of any grown-up on the account.
export type Gate = { answer: "free" } | { answer: "never" } | { answer: "ask"; mode: "unlock" | "any-adult"; hashes: string[] };

const FREE: Gate = { answer: "free" };
const ask = (hashes: string[]): Gate => ({ answer: "ask", mode: "unlock", hashes });

// `openId` is the profile being opened or open (null: the first one); `list` is the list the page holds (null: not known on this device yet).
// With no list nothing is known about the open profile, and nothing asks and nothing is refused (the plan treats it as the first one of the account, an
// adult with no PIN). An id that is not in a known list is treated the same way: no profile can be removed yet, so that cannot happen.
export function gateFor(action: GateAction, openId: number | null, list: readonly Profile[] | null): Gate {
  const open = list === null ? undefined : openId === null ? list[0] : list.find((profile) => profile.id === openId);
  const kid = open?.kind === "kid";
  const own = open?.pinHash;
  switch (action) {
    case "enter":
    case "lock":
      // The door asks for the profile's own PIN; the Lock part asks it before it changes or removes it. A kid has no PIN and nothing to lock.
      return own === undefined ? FREE : ask([own]);
    case "dev":
      if (kid) return { answer: "never" }; // a kid never reaches the developer panel, whether or not any adult has a PIN
      return own === undefined ? FREE : ask([own]);
    case "settings": {
      if (!kid) return FREE;
      const hashes = [...(list ?? [])]
        .filter((profile) => profile.kind === "adult" && profile.pinHash !== undefined)
        .sort((a, b) => a.id - b.id)
        .map((profile) => profile.pinHash!);
      return hashes.length === 0 ? FREE : { answer: "ask", mode: "any-adult", hashes };
    }
  }
}

// The warning line of the Lock part: a kid is on the account and a grown-up has no PIN, so that kid can open that grown-up's player.
export const kidsCanOpenAnAdult = (list: readonly Profile[]): boolean =>
  list.some((profile) => profile.kind === "kid") && list.some((profile) => profile.kind === "adult" && profile.pinHash === undefined);

// ---- Wrong tries ----

export const WRONG_LIMIT = 5; // the fifth wrong entry in a row starts a wait
export const WAIT_MS = 60_000; // flat: the wait never grows

// What `pin-tries` holds on the device: wrong entries so far, and the moment the wait ends (0: no wait).
export interface Tries {
  count: number;
  until: number;
}

export interface TryStore {
  load(): Promise<unknown>;
  write(record: Tries): Promise<void>;
}

export type Entry = { outcome: "right" } | { outcome: "wrong"; until?: number } | { outcome: "waiting"; until: number };

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

// What is stored, or an empty record when it cannot be read or is not { count, until } of finite, non-negative numbers. A wait further
// ahead than WAIT_MS (a clock set back) counts as WAIT_MS.
async function read(store: TryStore, now: number): Promise<Tries> {
  let raw: unknown;
  try {
    raw = await store.load();
  } catch {
    return { count: 0, until: 0 };
  }
  const { count, until } = (typeof raw === "object" && raw !== null ? raw : {}) as Partial<Tries>;
  if (!finite(count) || !finite(until)) return { count: 0, until: 0 };
  return { count, until: Math.min(until, now + WAIT_MS) };
}

async function save(store: TryStore, record: Tries): Promise<void> {
  try {
    await store.write(record);
  } catch {
    // The wait is a convenience on this device: with storage failing there is none.
  }
}

// One entry of a whole PIN. It makes no network request and never waits for one. `check` says whether a PIN makes a hash (src/sync/pin.ts).
export async function tryEntry(input: {
  pin: string;
  hashes: readonly string[];
  tries: TryStore;
  now: () => number;
  check: (pin: string, hash: string) => Promise<boolean>;
}): Promise<Entry> {
  const { pin, hashes, tries, now, check } = input;
  const started = now();
  const before = await read(tries, started);
  if (started < before.until) return { outcome: "waiting", until: before.until }; // no hash is computed and nothing is counted

  for (const hash of hashes) {
    let match = false;
    try {
      match = await check(pin, hash);
    } catch {
      // A check that fails is a wrong entry, so a failing WebCrypto cannot give free tries.
    }
    if (match) {
      await save(tries, { count: 0, until: 0 });
      return { outcome: "right" };
    }
  }

  // Read again: another window may have counted or set a wait while the hashes were computing.
  const at = now();
  const latest = await read(tries, at);
  if (at < latest.until) return { outcome: "wrong" };
  const count = latest.count + 1;
  if (count < WRONG_LIMIT) {
    await save(tries, { count, until: 0 });
    return { outcome: "wrong" };
  }
  const until = at + WAIT_MS;
  await save(tries, { count: 0, until });
  return { outcome: "wrong", until };
}

// The seconds a wait still has to run, rounded up so the last millisecond shows as 1 and never 0.
export const secondsLeft = (until: number, now: number): number => Math.max(0, Math.ceil((until - now) / 1000));

// ---- The pad's steps ----

export type PadMode = "unlock" | "any-adult" | "set" | "change" | "clear";
export type PadStage = "check" | "new" | "again"; // the current PIN, a new PIN, the new PIN a second time

export interface PadState {
  mode: PadMode;
  stage: PadStage;
  digits: string; // typed so far, at most four
  first: string; // the first of two new entries
  phase: "idle" | "checking" | "done"; // done ignores everything that comes after it
  attempt: number; // the number of the check whose result counts
  shakes: number; // goes up on every wrong entry or mismatch, so the pad can shake again
  why: "wrong" | "mismatch" | null; // what the last shake was for, until the next key (the words for a screen reader)
  waitUntil: number | null;
  hashes: string[];
  cancelable: boolean;
}

export type PadEvent =
  | { type: "digit"; digit: string }
  | { type: "backspace" }
  | { type: "cancel" }
  | { type: "result"; attempt: number; entry: Entry }
  | { type: "gate"; gate: { answer: "free" } | { answer: "ask"; hashes: string[] } }
  | { type: "waitOver" };

// `open`: let the player in (the profile, Settings or the developer panel). `remove`: send the removal of the PIN. `close`: close with nothing
// sent (the PIN was cleared elsewhere meanwhile). `save`: send this new PIN.
export type PadEffect =
  | { do: "check"; pin: string; attempt: number; hashes: string[] }
  | { do: "finish"; result: "open" | "remove" | "close" | "save"; pin?: string }
  | { do: "cancel" };

export interface PadStep {
  state: PadState;
  effects: PadEffect[];
}

export function startPad(mode: PadMode, hashes: readonly string[], cancelable: boolean): PadState {
  return {
    mode,
    stage: mode === "set" ? "new" : "check",
    digits: "",
    first: "",
    phase: "idle",
    attempt: 0,
    shakes: 0,
    why: null,
    waitUntil: null,
    hashes: [...hashes],
    cancelable,
  };
}

// The start pad has a Cancel only when the picker can come back: two or more players and a choice that can be kept for the session.
export const startPadCancelable = (players: number, canRemember: boolean): boolean => players >= 2 && canRemember;

const sameHashes = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((hash, index) => hash === b[index]);

const stay = (state: PadState): PadStep => ({ state, effects: [] });

// `change` goes on from the current PIN to the new one. The attempt number moves on so that a check still in flight is dropped.
const onToNewPin = (state: PadState): PadState => ({ ...state, stage: "new", digits: "", first: "", phase: "idle", attempt: state.attempt + 1, waitUntil: null });

// A right entry, or (`free`) the news that the PIN was cleared elsewhere, which lets the player through without one.
function through(state: PadState, how: "right" | "free"): PadStep {
  const done = { ...state, phase: "done" as const };
  switch (state.mode) {
    case "unlock":
    case "any-adult":
      return { state: done, effects: [{ do: "finish", result: "open" }] };
    case "clear":
      return { state: done, effects: [{ do: "finish", result: how === "right" ? "remove" : "close" }] };
    case "change":
      return stay(onToNewPin(state));
    case "set":
      return stay(state); // a set pad has no current PIN to be right about
  }
}

export function padStep(state: PadState, event: PadEvent): PadStep {
  if (state.phase === "done") return stay(state);
  switch (event.type) {
    case "cancel":
      return state.cancelable ? { state: { ...state, phase: "done" }, effects: [{ do: "cancel" }] } : stay(state);

    case "waitOver":
      return stay({ ...state, waitUntil: null });

    case "backspace":
      if (state.phase !== "idle" || state.waitUntil !== null) return stay(state);
      return stay({ ...state, digits: state.digits.slice(0, -1), why: null });

    case "digit": {
      if (state.phase !== "idle" || state.waitUntil !== null || !/^[0-9]$/.test(event.digit)) return stay(state);
      const digits = state.digits + event.digit;
      if (digits.length < 4) return stay({ ...state, digits, why: null });
      if (state.stage === "check") {
        const attempt = state.attempt + 1;
        return { state: { ...state, digits, why: null, phase: "checking", attempt }, effects: [{ do: "check", pin: digits, attempt, hashes: [...state.hashes] }] };
      }
      if (state.stage === "new") return stay({ ...state, stage: "again", first: digits, digits: "", why: null });
      if (digits === state.first) return { state: { ...state, digits, phase: "done" }, effects: [{ do: "finish", result: "save", pin: digits }] };
      return stay({ ...state, stage: "new", first: "", digits: "", shakes: state.shakes + 1, why: "mismatch" }); // a mismatch starts over and keeps nothing
    }

    case "result": {
      if (state.phase !== "checking" || event.attempt !== state.attempt) return stay(state);
      const { entry } = event;
      if (entry.outcome === "right") return through(state, "right");
      const next = { ...state, digits: "", phase: "idle" as const };
      if (entry.outcome === "waiting") return stay({ ...next, waitUntil: entry.until });
      return stay({ ...next, shakes: state.shakes + 1, why: "wrong", waitUntil: entry.until ?? null });
    }

    case "gate": {
      if (state.mode === "set" || (state.mode === "change" && state.stage !== "check")) return stay(state);
      if (event.gate.answer === "free") return through(state, "free");
      if (sameHashes(state.hashes, event.gate.hashes)) return stay(state);
      return stay({ ...state, hashes: [...event.gate.hashes] });
    }
  }
}

// ---- Coming back to the front ----

// The part of `document` the pad's refresh needs; a test passes an EventTarget that has a `visibilityState`.
export interface VisibilitySource {
  readonly visibilityState: string;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
}

// Calls `refresh` when the page becomes visible (not when it becomes hidden). The returned function removes the listener.
export function watchVisible(doc: VisibilitySource, refresh: () => void): () => void {
  const onChange = () => {
    if (doc.visibilityState === "visible") refresh();
  };
  doc.addEventListener("visibilitychange", onChange);
  return () => doc.removeEventListener("visibilitychange", onChange);
}
