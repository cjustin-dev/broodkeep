// The PIN pad: a full-screen layer that draws what src/sync/lock.ts decides and does what it asks for. It shows no words (a child meets it at the
// picker, CLAUDE.md 7.10): a lock picture, four dots that shake on a wrong entry and pulse while a PIN is checked, and the seconds of a wait as a
// number. The words are in aria-labels and in one hidden status line for a screen reader. (docs/profiles-plan.md section 11.2 item 5.)
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { loadTries, writeTries } from "../sync/local";
import { padStep, secondsLeft, startPad, tryEntry, watchVisible } from "../sync/lock";
import type { Gate, PadEvent, PadMode, PadState } from "../sync/lock";
import { checkPin } from "../sync/pin";
import type { Profile } from "../sync/profiles";
import { Icon } from "./Icon";

export type PadResult = "open" | "remove" | "close" | "save";

interface Props {
  mode: PadMode;
  hashes: readonly string[]; // what an entry is checked against (none for a new PIN)
  cancelable: boolean;
  refresh: (() => Promise<Profile[] | null>) | null; // looks at the account's list: the pad follows it (null: this pad has no use for it)
  regate: (list: Profile[]) => Gate; // what the door says about the list that came back
  onFinish: (result: PadResult, pin?: string) => void; // called once, on the way into the done state
  onCancel: () => void;
}

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

// What a screen reader hears: the question, then what just happened.
function words({ mode, stage, phase, why, waitUntil }: PadState, waitSeconds: number): string {
  if (phase === "checking") return "Checking";
  if (waitUntil !== null) return `Too many wrong tries. Wait ${waitSeconds} seconds.`;
  if (why === "wrong") return "Wrong PIN. Try again.";
  if (why === "mismatch") return "The two PINs were different. Enter the new PIN again from the start.";
  if (stage === "new") return "Enter a new PIN";
  if (stage === "again") return "Enter the new PIN again";
  return mode === "clear" ? "Enter your PIN to remove it" : mode === "change" ? "Enter your current PIN" : "Enter PIN";
}

export function PinPad(props: Props) {
  const [state, setState] = useState(() => startPad(props.mode, props.hashes, props.cancelable));
  const [now, setNow] = useState(() => Date.now());
  const live = useRef(state); // the newest state, so a result that arrives later is applied to it and not to the one the handler saw
  const latest = useRef(props); // the parent's newest callbacks
  latest.current = props;
  const dialog = useRef<HTMLDivElement>(null);

  const dispatch = useCallback(function dispatch(event: PadEvent): void {
    const next = padStep(live.current, event);
    live.current = next.state;
    setState(next.state);
    for (const effect of next.effects) {
      if (effect.do === "check") {
        void tryEntry({ pin: effect.pin, hashes: effect.hashes, tries: { load: loadTries, write: writeTries }, now: Date.now, check: checkPin }).then((entry) =>
          dispatch({ type: "result", attempt: effect.attempt, entry }),
        );
      } else if (effect.do === "finish") latest.current.onFinish(effect.result, effect.pin);
      else latest.current.onCancel();
    }
  }, []);

  // Focus stays on the pad: at its start, and when a wait disables the key that had it (a disabled key drops focus to the page behind).
  const waiting = state.waitUntil !== null;
  useEffect(() => dialog.current?.focus(), [waiting]);

  // Keys from a keyboard (desktop browsers, and the browser checks). Escape does nothing: one that closed the start pad would be a way past the lock.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      if (event.key === "Backspace") dispatch({ type: "backspace" });
      else if (/^[0-9]$/.test(event.key)) dispatch({ type: "digit", digit: event.key });
      else return;
      event.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [dispatch]);

  // The pad follows the account's list: it looks when it opens and when the page comes back to the front, and never waits for the answer.
  useEffect(() => {
    if (latest.current.refresh === null) return;
    const follow = (): void => {
      void latest.current.refresh?.().then((list) => {
        if (list === null) return;
        const gate = latest.current.regate(list);
        if (gate.answer === "free") dispatch({ type: "gate", gate: { answer: "free" } });
        else if (gate.answer === "ask") dispatch({ type: "gate", gate: { answer: "ask", hashes: gate.hashes } });
      });
    };
    follow();
    return watchVisible(document, follow);
  }, [dispatch]);

  // A wait: redraw the seconds each second, and end it at its moment.
  useEffect(() => {
    const until = state.waitUntil;
    if (until === null) return;
    let timer = 0;
    const tick = (): void => {
      const at = Date.now();
      setNow(at);
      if (at >= until) dispatch({ type: "waitOver" });
      else timer = window.setTimeout(tick, Math.min(1000, until - at));
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [state.waitUntil, dispatch]);

  const seconds = waiting ? secondsLeft(state.waitUntil!, now) : 0;
  const announced = useMemo(() => (state.waitUntil === null ? 0 : secondsLeft(state.waitUntil, Date.now())), [state.waitUntil]); // (said once, not every second)
  const press = (digit: string) => () => dispatch({ type: "digit", digit });

  return (
    <div class="pad" role="dialog" aria-label="PIN" tabIndex={-1} ref={dialog}>
      <div class="pad-body">
        <div class="pad-top">
          <Icon name="lock" px={56} />
          <span class="pad-wait" aria-hidden="true">
            {waiting ? seconds : ""}
          </span>
          <div class="pad-dots" key={state.shakes} data-shaking={state.why !== null} data-checking={state.phase === "checking"} aria-hidden="true">
            {[0, 1, 2, 3].map((place) => (
              <span class="pad-dot" data-filled={place < state.digits.length} />
            ))}
          </div>
        </div>
        <div class="pad-keys">
          {DIGITS.map((digit) => (
            <button class="btn pad-key" disabled={waiting} onClick={press(digit)}>
              {digit}
            </button>
          ))}
          <span />
          <button class="btn pad-key" disabled={waiting} onClick={press("0")}>
            0
          </button>
          <button class="btn pad-key" aria-label="Delete" disabled={waiting} onClick={() => dispatch({ type: "backspace" })}>
            <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9 5h11v14H9L3 12z" />
              <path d="M12.5 9.5l5 5M17.5 9.5l-5 5" />
            </svg>
          </button>
        </div>
        {state.cancelable && (
          <button class="btn pad-cancel" aria-label="Cancel" onClick={() => dispatch({ type: "cancel" })}>
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        )}
        <p class="pad-status" role="status">
          {words(state, announced)}
        </p>
      </div>
    </div>
  );
}
