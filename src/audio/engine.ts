// The sound engine: turns a cue into notes on a Web Audio context. It is the only place that knows about the browser's audio, and it is written against
// the small interfaces below, so the tests give it a fake context. It never throws: no context, a refused resume, a muted switch or a hidden page
// all mean silence (docs/adult-sound-plan.md, decision 5).
import { soundTuning } from "../data/sounds";
import type { CueId } from "../data/sounds";
import type { Stage } from "../game/types";
import { planCue } from "./plan";
import type { PlannedNote } from "./plan";

// The part of Web Audio the engine uses. A real `AudioContext` is cast to `ContextLike` once, in audio/index.ts.
export interface ParamLike {
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  exponentialRampToValueAtTime(value: number, time: number): unknown;
  cancelScheduledValues(time: number): unknown;
}
export interface NodeLike {
  connect(to: unknown): unknown;
  disconnect(): unknown;
}
export interface GainLike extends NodeLike {
  gain: ParamLike;
}
export interface OscLike extends NodeLike {
  type: string;
  frequency: ParamLike;
  onended: (() => void) | null;
  start(time: number): void;
  stop(time?: number): void;
}
export interface ContextLike {
  currentTime: number;
  destination: unknown;
  state: string;
  resume(): Promise<void>;
  suspend(): Promise<void>;
  createGain(): GainLike;
  createOscillator(): OscLike;
  createDynamicsCompressor(): NodeLike;
}
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
export interface EngineEnv {
  makeContext(): ContextLike | null; // null when the browser has no Web Audio; may throw
  nowMs(): number;
  hidden(): boolean; // the page is not on screen
  storage: StorageLike | null; // where the mute switch is kept (this device); null when the browser gives none
}
export interface Engine {
  play(id: CueId, voice?: Stage | null): boolean; // true when notes were scheduled
  unlock(): void; // every touch or key press calls this: the first one makes the context, a later one wakes a stopped one
  onVisibility(hidden: boolean): void; // the page was hidden or shown
  muted(): boolean;
  setMuted(muted: boolean): void;
  voices(): number; // notes sounding or waiting (for the tests)
}

const KEY = "broodkeep-sound";
const SILENCE = 0.0001; // a fade ends here (-80 dB), as exponential ramps cannot reach 0
const MUTE_FADE_SEC = 0.03;

export function readMuted(storage: StorageLike | null): boolean {
  try {
    return storage?.getItem(KEY) === "off";
  } catch {
    return false; // private windows can refuse storage: sound stays on for the visit
  }
}

export function writeMuted(storage: StorageLike | null, muted: boolean): void {
  try {
    if (muted) storage?.setItem(KEY, "off");
    else storage?.removeItem(KEY);
  } catch {
    // the switch still works for this visit
  }
}

export function createEngine(env: EngineEnv): Engine {
  let muted = readMuted(env.storage);
  let ctx: ContextLike | null = null;
  let master: GainLike | null = null;
  const lastPlay = new Map<CueId, number>();
  const sounding = new Set<OscLike>();

  const wake = (): void => {
    try {
      if (ctx && ctx.state !== "running") ctx.resume().catch(() => undefined);
    } catch {
      // a refused resume is silence until the next touch
    }
  };

  const schedule = (context: ContextLike, out: GainLike, note: PlannedNote, t0: number): void => {
    const osc = context.createOscillator();
    const gain = context.createGain();
    const start = t0 + note.start;
    const end = t0 + note.end;
    osc.type = note.wave;
    osc.frequency.setValueAtTime(note.freq, start);
    if (note.freqTo !== null) osc.frequency.exponentialRampToValueAtTime(note.freqTo, end);
    gain.gain.setValueAtTime(SILENCE, start);
    gain.gain.linearRampToValueAtTime(note.peak, start + soundTuning.attackSec);
    gain.gain.exponentialRampToValueAtTime(SILENCE, end);
    osc.connect(gain);
    gain.connect(out);
    osc.start(start);
    osc.stop(end + soundTuning.tailSec);
    sounding.add(osc); // counted only once it is really scheduled, so a failing node leaks no voice
    osc.onended = () => {
      sounding.delete(osc);
      osc.disconnect();
      gain.disconnect();
    };
  };

  return {
    play(id, voice = null) {
      try {
        if (!ctx || !master || muted || env.hidden()) return false;
        if (ctx.state !== "running") return false; // a stopped context holds its clock: a cue scheduled on it would burst out at the next resume
        const now = env.nowMs();
        const last = lastPlay.get(id);
        if (last !== undefined && now - last < soundTuning.minGapMs) return false;
        const notes = planCue(id, voice);
        if (sounding.size + notes.length > soundTuning.maxVoices) return false;
        lastPlay.set(id, now);
        const t0 = ctx.currentTime + soundTuning.firstNoteSec;
        for (const note of notes) schedule(ctx, master, note, t0);
        return true;
      } catch {
        return false;
      }
    },

    unlock() {
      try {
        if (!ctx) {
          const made = env.makeContext();
          if (!made) return;
          const out = made.createGain();
          out.gain.setValueAtTime(muted ? 0 : soundTuning.masterGain, 0);
          const squash = made.createDynamicsCompressor(); // two cues at once never clip
          out.connect(squash);
          squash.connect(made.destination);
          ctx = made;
          master = out;
        }
        wake();
      } catch {
        ctx = null;
        master = null;
      }
    },

    onVisibility(hidden) {
      try {
        if (!ctx) return;
        if (hidden) {
          // A suspended context keeps the notes it was given and plays them when it wakes: a lullaby cut by a hidden page would finish at the next touch.
          const t = ctx.currentTime;
          for (const osc of sounding) osc.stop(t);
          sounding.clear();
          ctx.suspend().catch(() => undefined);
        } else wake();
      } catch {
        // nothing to do: the next touch wakes it
      }
    },

    muted: () => muted,

    setMuted(next) {
      muted = next;
      writeMuted(env.storage, next);
      try {
        if (!ctx || !master) return;
        const t = ctx.currentTime;
        master.gain.cancelScheduledValues(t); // a fade from an earlier mute must not carry on after an unmute
        if (next) {
          master.gain.setValueAtTime(soundTuning.masterGain, t);
          master.gain.linearRampToValueAtTime(0, t + MUTE_FADE_SEC); // a short fade, so cutting a long cue does not click
          for (const osc of sounding) osc.stop(t + MUTE_FADE_SEC);
          sounding.clear();
        } else master.gain.setValueAtTime(soundTuning.masterGain, t);
      } catch {
        // the flag is set and saved; a failing context stays silent
      }
    },

    voices: () => sounding.size,
  };
}
