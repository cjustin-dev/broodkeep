// What each sound plays (docs/adult-sound-plan.md). A cue is a few notes of a synthesized wave, so the game needs no sound files.
// A note's pitch is a number of semitones above C5 (523.25 Hz), so the tunes read as music: 0 is C5, 7 is G5, -12 is C4.
// Every tonal cue stays on the C major pentatonic scale (C D E G A, in any octave), so any two of them sound well together.
// A cue marked `free` may leave the scale (a refusal is a flat little "no"). Times are seconds from the start of the cue.
import type { Stage } from "../game/types";

// Copies of art/idle.ts MEAL (drop, bite) and art/moment.ts HATCH.pop and EVOLVE.swap, in seconds. They are copied because data/ does not import from art/;
// tests/sound-plan.test.ts fails if either side moves, so a meal's bites and a scene's flash stay in step with the sound.
const MEAL_DROP_SEC = 0.35;
const MEAL_BITE_SEC = 0.4;
const HATCH_POP_SEC = 1.4;
const EVOLVE_SWAP_SEC = 1.4;
export const sceneTimes = { mealDrop: MEAL_DROP_SEC, mealBite: MEAL_BITE_SEC, hatchPop: HATCH_POP_SEC, evolveSwap: EVOLVE_SWAP_SEC } as const;

export type CueId =
  | "poke"
  | "pet"
  | "tickle"
  | "egg-tap"
  | "eat"
  | "clean"
  | "cure"
  | "refuse"
  | "hop"
  | "hatch"
  | "evolve"
  | "call-hungry"
  | "call-dirty"
  | "call-sad"
  | "call-sick"
  | "call-sleepy"
  | "lights-out"
  | "wake"
  | "died";

export type Wave = "sine" | "triangle" | "square";

export interface NoteDef {
  at: number; // seconds after the cue starts
  semi: number; // semitones above C5
  len: number; // seconds
  to?: number; // slide to this many semitones by the end of the note
}

export interface CueDef {
  wave: Wave;
  peak: number; // each note's loudest point, 0 to 1, before the master gain
  notes: NoteDef[];
  voiced?: true; // the creature's own sound: its pitch moves with its stage (`voices`)
  free?: true; // may leave the pentatonic scale
  maxSeconds: number; // the cue must be over by then
}

// The numbers the sound engine runs on. All of them can be tuned by ear without touching the code.
export const soundTuning = {
  c5Hz: 523.2511,
  masterGain: 0.6, // after every note, before the compressor
  attackSec: 0.005, // each note rises from silence over this long, so nothing clicks
  tailSec: 0.02, // a note's oscillator keeps running this long after its fade has finished
  minGapMs: 70, // the same cue within this many milliseconds of its last play is ignored
  maxVoices: 12, // notes sounding or waiting at once; a cue that would go past this is dropped
  liveJumpMinutes: 2, // a step that moves the game clock by more than this many minutes is a catch-up, a skip or a synced save, and plays nothing
  awayMs: 5000, // a tick that comes this much real time after the last one means the page was away (a phone in a pocket): what the clock did meanwhile plays nothing
  firstNoteSec: 0.01, // a cue starts this long after the call, so the first note can fade in
} as const;

// The pentatonic scale, as semitones above the tonic. A voice moves a cue by STEPS of this scale, not semitones, so a baby's chirp and an adult's call stay on the scale.
export const scale = [0, 2, 4, 7, 9] as const;

// A creature's pitch moves with its stage: a baby chirps an octave up (5 steps), a kid 2 steps up, a young one as written, an adult 3 steps down.
export const voices: Record<Stage, number> = { baby: 5, kid: 2, young: 0, adult: -3 };

const tune = (seconds: number, ...notes: NoteDef[]): { notes: NoteDef[]; maxSeconds: number } => ({ notes, maxSeconds: seconds });

export const cues: Record<CueId, CueDef> = {
  // Touch: one short blip, a soft purr of two notes, four quick notes up.
  poke: { wave: "triangle", peak: 0.35, voiced: true, ...tune(0.5, { at: 0, semi: 7, len: 0.09 }) },
  pet: { wave: "sine", peak: 0.3, voiced: true, ...tune(0.5, { at: 0, semi: 4, len: 0.12 }, { at: 0.09, semi: 7, len: 0.16 }) },
  tickle: {
    wave: "triangle",
    peak: 0.3,
    voiced: true,
    ...tune(0.6, { at: 0, semi: 0, len: 0.1 }, { at: 0.07, semi: 4, len: 0.1 }, { at: 0.14, semi: 7, len: 0.1 }, { at: 0.21, semi: 12, len: 0.14 }),
  },
  "egg-tap": { wave: "triangle", peak: 0.4, ...tune(0.3, { at: 0, semi: -5, len: 0.07, to: -12 }) },

  // Care. The meal follows art/idle.ts MEAL: the food lands at the drop, and bite k is taken at the drop plus k bites.
  eat: {
    wave: "triangle",
    peak: 0.3,
    ...tune(
      2,
      { at: MEAL_DROP_SEC - 0.05, semi: -12, len: 0.05 },
      { at: MEAL_DROP_SEC, semi: -8, len: 0.07 },
      { at: MEAL_DROP_SEC + MEAL_BITE_SEC, semi: -5, len: 0.07 },
      { at: MEAL_DROP_SEC + 2 * MEAL_BITE_SEC, semi: -8, len: 0.07 },
      { at: MEAL_DROP_SEC + 3 * MEAL_BITE_SEC, semi: -5, len: 0.09 },
    ),
  },
  clean: {
    wave: "sine",
    peak: 0.25,
    ...tune(1, { at: 0, semi: 7, len: 0.1 }, { at: 0.06, semi: 9, len: 0.1 }, { at: 0.12, semi: 12, len: 0.1 }, { at: 0.18, semi: 16, len: 0.16 }),
  },
  cure: { wave: "sine", peak: 0.28, ...tune(1, { at: 0, semi: 4, len: 0.18 }, { at: 0.12, semi: 7, len: 0.18 }, { at: 0.24, semi: 12, len: 0.3 }) },
  refuse: { wave: "triangle", peak: 0.3, free: true, notes: [{ at: 0, semi: -11, len: 0.1, to: -13 }, { at: 0.14, semi: -11, len: 0.12, to: -14 }], maxSeconds: 0.5 },
  hop: { wave: "triangle", peak: 0.3, ...tune(0.4, { at: 0, semi: 4, len: 0.14, to: 12 }) },

  // The two scenes (art/moment.ts). The tune starts at the cue and the bright part lands when the picture flashes (the pop, the swap).
  hatch: {
    wave: "sine",
    peak: 0.3,
    ...tune(
      3,
      { at: 0.2, semi: 12, len: 0.04 },
      { at: 0.6, semi: 12, len: 0.04 },
      { at: 1.0, semi: 12, len: 0.04 },
      { at: HATCH_POP_SEC, semi: 0, len: 0.25 },
      { at: HATCH_POP_SEC + 0.15, semi: 4, len: 0.25 },
      { at: HATCH_POP_SEC + 0.3, semi: 7, len: 0.25 },
      { at: HATCH_POP_SEC + 0.45, semi: 12, len: 0.6 },
    ),
  },
  evolve: {
    wave: "sine",
    peak: 0.25,
    ...tune(
      3,
      { at: 0, semi: -12, len: 1.3, to: 7 },
      { at: EVOLVE_SWAP_SEC, semi: 7, len: 0.25 },
      { at: EVOLVE_SWAP_SEC + 0.12, semi: 12, len: 0.25 },
      { at: EVOLVE_SWAP_SEC + 0.24, semi: 16, len: 0.25 },
      { at: EVOLVE_SWAP_SEC + 0.36, semi: 19, len: 0.7 },
    ),
  },

  // A call is asked once, gently. Each kind has its own shape, so a child who cannot read can tell them apart: up, bounce, down, low trill, one slow fall.
  "call-hungry": { wave: "sine", peak: 0.25, ...tune(0.7, { at: 0, semi: 4, len: 0.14 }, { at: 0.16, semi: 9, len: 0.2 }) },
  "call-dirty": { wave: "sine", peak: 0.25, ...tune(0.8, { at: 0, semi: 7, len: 0.1 }, { at: 0.12, semi: 12, len: 0.1 }, { at: 0.24, semi: 7, len: 0.16 }) },
  "call-sad": { wave: "sine", peak: 0.25, ...tune(0.8, { at: 0, semi: 7, len: 0.16 }, { at: 0.2, semi: 2, len: 0.26 }) },
  "call-sick": { wave: "triangle", peak: 0.25, ...tune(1, { at: 0, semi: -5, len: 0.18 }, { at: 0.22, semi: -3, len: 0.18 }, { at: 0.44, semi: -5, len: 0.26 }) },
  "call-sleepy": { wave: "sine", peak: 0.22, ...tune(1, { at: 0, semi: 9, len: 0.55, to: 4 }) },

  // The day's rhythm: a lullaby of four slow notes down, a morning chime of three notes up, and a slow pair for a goodbye.
  "lights-out": {
    wave: "sine",
    peak: 0.2,
    ...tune(4.5, { at: 0, semi: 7, len: 0.9 }, { at: 0.8, semi: 4, len: 0.9 }, { at: 1.6, semi: 2, len: 0.9 }, { at: 2.4, semi: 0, len: 1.4 }),
  },
  wake: { wave: "sine", peak: 0.22, ...tune(1.2, { at: 0, semi: 0, len: 0.3 }, { at: 0.18, semi: 4, len: 0.3 }, { at: 0.36, semi: 7, len: 0.5 }) },
  died: { wave: "sine", peak: 0.2, ...tune(2, { at: 0, semi: 0, len: 0.8 }, { at: 0.5, semi: -5, len: 1.2 }) },
};

export const cueIds = Object.keys(cues) as CueId[];
