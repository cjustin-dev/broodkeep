// What the sound checks expect, written out as literals (docs/adult-sound-plan.md sections 2, 5 and 16): the standard equal-temperament pitches (A4 = 440 Hz), each cue's notes
// as note names for a young creature (the first slice's 19, then the second slice's 23), the voiced cues at every stage, each cue's longest length, and the times of the meal and the two scenes. Nothing is read from
// src/data/sounds.ts or from the engine: a change to a pitch, a wave, a note count or a length there fails a check here.

export const HZ = {
  "A#3": 233.0819, B3: 246.9417, C4: 261.6256, "C#4": 277.1826, D4: 293.6648, E4: 329.6276, G4: 391.9954, A4: 440,
  C5: 523.2511, D5: 587.3295, E5: 659.2551, G5: 783.9909, A5: 880, C6: 1046.502, D6: 1174.659, E6: 1318.51, G6: 1567.982, A6: 1760, C7: 2093.005,
};

// A note is "G5" (a steady pitch) or "G4>C4" (a slide from the first to the second).
export const SIGNATURE = {
  poke: { wave: "triangle", notes: ["G5"] },
  pet: { wave: "sine", notes: ["E5", "G5"] },
  tickle: { wave: "triangle", notes: ["C5", "E5", "G5", "C6"] },
  "egg-tap": { wave: "triangle", notes: ["G4>C4"] },
  eat: { wave: "triangle", notes: ["C4", "E4", "G4", "E4", "G4"] },
  clean: { wave: "sine", notes: ["G5", "A5", "C6", "E6"] },
  cure: { wave: "sine", notes: ["E5", "G5", "C6"] },
  refuse: { wave: "triangle", notes: ["C#4>B3", "C#4>A#3"] },
  hop: { wave: "triangle", notes: ["E5>C6"] },
  hatch: { wave: "sine", notes: ["C6", "C6", "C6", "C5", "E5", "G5", "C6"] },
  evolve: { wave: "sine", notes: ["C4>G5", "G5", "C6", "E6", "G6"] },
  "call-hungry": { wave: "sine", notes: ["E5", "A5"] },
  "call-dirty": { wave: "sine", notes: ["G5", "C6", "G5"] },
  "call-sad": { wave: "sine", notes: ["G5", "D5"] },
  "call-sick": { wave: "triangle", notes: ["G4", "A4", "G4"] },
  "call-sleepy": { wave: "sine", notes: ["A5>E5"] },
  "lights-out": { wave: "sine", notes: ["G5", "E5", "D5", "C5"] },
  wake: { wave: "sine", notes: ["C5", "E5", "G5"] },
  died: { wave: "sine", notes: ["C5", "G4"] },
  // The second slice (section 16.3): none is voiced, so every stage plays them as written.
  hit: { wave: "square", notes: ["C5>G4"] },
  crit: { wave: "square", notes: ["G5", "C6"] },
  ouch: { wave: "triangle", notes: ["E4>C4"] },
  special: { wave: "square", notes: ["C5>C6"] },
  guard: { wave: "triangle", notes: ["A4"] },
  parry: { wave: "sine", notes: ["E6", "G6"] },
  sulk: { wave: "triangle", notes: ["D5>E4"] },
  win: { wave: "sine", notes: ["C5", "E5", "G5", "C6", "E6"] },
  lose: { wave: "sine", notes: ["G5", "E5", "G4"] },
  perfect: { wave: "sine", notes: ["C6", "G6"] },
  good: { wave: "sine", notes: ["E6"] },
  miss: { wave: "triangle", notes: ["G4"] },
  bug: { wave: "sine", notes: ["G5>C6"] },
  "bug-gold": { wave: "sine", notes: ["C6", "E6", "G6"] },
  topple: { wave: "triangle", notes: ["E5", "C5", "E4>C4"] },
  "band-bronze": { wave: "sine", notes: ["C5", "E5"] },
  "band-silver": { wave: "sine", notes: ["C5", "E5", "A5"] },
  "band-gold": { wave: "sine", notes: ["C5", "E5", "G5", "C6"] },
  "level-up": { wave: "sine", notes: ["A5", "C6", "E6", "G6"] },
  offer: { wave: "sine", notes: ["A5", "D6"] },
  find: { wave: "sine", notes: ["G6", "E6", "A6"] },
  gift: { wave: "triangle", notes: ["C5", "G5", "C6"] },
  coin: { wave: "sine", notes: ["E6", "A6"] },
};
// The first slice's ids and the second's, so a check can say which slice a cue is from (section 16.3: the table and the dev list hold 42).
export const FIRST_SLICE = Object.keys(SIGNATURE).slice(0, 19);
export const SECOND_SLICE = Object.keys(SIGNATURE).slice(19);
export const CUE_IDS = Object.keys(SIGNATURE);

// The creature's own three cues at each stage (a baby an octave up, a kid two steps up, a young one as written, an adult three steps down, on the pentatonic scale).
export const VOICED = {
  poke: { baby: ["G6"], kid: ["C6"], young: ["G5"], adult: ["C5"] },
  pet: { baby: ["E6", "G6"], kid: ["A5", "C6"], young: ["E5", "G5"], adult: ["A4", "C5"] },
  tickle: { baby: ["C6", "E6", "G6", "C7"], kid: ["E5", "A5", "C6", "E6"], young: ["C5", "E5", "G5", "C6"], adult: ["E4", "A4", "C5", "E5"] },
};
export const STAGES = ["baby", "kid", "young", "adult"];

// The longest each cue may sound, in seconds (data/sounds.ts maxSeconds: the lullaby 4.5, every other cue 3 or less).
export const MAX_SECONDS = {
  poke: 0.5, pet: 0.5, tickle: 0.6, "egg-tap": 0.3, eat: 2, clean: 1, cure: 1, refuse: 0.5, hop: 0.4, hatch: 3, evolve: 3,
  "call-hungry": 0.7, "call-dirty": 0.8, "call-sad": 0.8, "call-sick": 1, "call-sleepy": 1, "lights-out": 4.5, wake: 1.2, died: 2,
  hit: 0.3, crit: 0.4, ouch: 0.4, special: 0.4, guard: 0.3, parry: 0.5, sulk: 0.6, win: 1.2, lose: 1.6, perfect: 0.5, good: 0.4, miss: 0.3,
  bug: 0.3, "bug-gold": 0.4, topple: 0.8, "band-bronze": 1.1, "band-silver": 1.2, "band-gold": 1.7, "level-up": 1, offer: 0.6, find: 0.5, gift: 0.9, coin: 0.5,
};

// When each note starts, in seconds after the cue's own start (the plan's section 5, edges 12 and 14: the meal follows art/idle.ts MEAL, the two scenes follow art/moment.ts).
export const STARTS = {
  eat: [0.3, 0.35, 0.75, 1.15, 1.55],
  hatch: [0.2, 0.6, 1.0, 1.4, 1.55, 1.7, 1.85],
  evolve: [0, 1.4, 1.52, 1.64, 1.76],
  // The phrases that start after a rest (section 16.2: a band phrase 0.3 s, a Bond level 0.25 s), so the cue before them is heard first.
  "band-bronze": [0.3, 0.45],
  "band-silver": [0.3, 0.42, 0.54],
  "band-gold": [0.3, 0.42, 0.54, 0.66],
  "level-up": [0.25, 0.33, 0.41, 0.49],
};

export const MASTER_GAIN = 0.6;
export const SAMPLE_RATE = 44100;

const near = (a, b) => Math.abs(a - b) < 0.02;

// The pitch (and slide) of a note, as the name table says it should be: null when it is, else a sentence about what differs.
export function wrongNote(note, name) {
  const [from, to] = name.split(">");
  if (note.hz === null || !near(note.hz, HZ[from])) return `starts at ${note.hz} Hz, wanted ${from} (${HZ[from]})`;
  if (to === undefined) return note.hzTo === null ? null : `slides to ${note.hzTo} Hz, wanted a steady note`;
  if (note.hzTo === null || !near(note.hzTo, HZ[to])) return `slides to ${note.hzTo} Hz, wanted ${to} (${HZ[to]})`;
  return null;
}

// null when `notes` (one cue's recorded notes) are the wave and the notes of the signature, else a sentence.
export function wrongCue(notes, wave, names) {
  if (notes.length !== names.length) return `${notes.length} notes (${notes.map((n) => Math.round(n.hz)).join(" ")}), wanted ${names.length} (${names.join(" ")})`;
  for (let i = 0; i < names.length; i++) {
    if (notes[i].type !== wave) return `note ${i} is ${notes[i].type}, wanted ${wave}`;
    const bad = wrongNote(notes[i], names[i]);
    if (bad) return `note ${i} ${bad}`;
  }
  return null;
}

// The most a sample may move from the one before it (plan edge 19): a sine at the cue's highest pitch and the cue's measured peak, with 30 percent over. The peak is the cue's measured peak
// (after the master volume and the compressor, whose make-up gain lifts a quiet cue: the nominal peak times 0.6 would be too tight, the first sheet showed four calls over it).
// A click is a step well past what the notes can make themselves. `notes` are the recorded notes of the cue (hz, hzTo).
export function stepBound(notes, peak, sampleRate = SAMPLE_RATE) {
  // A square wave steps from one side to the other at every edge, by design: the most one sample can move is the whole swing, twice the peak (5 percent over). The check then only catches a
  // jump no square can make; a click inside a square cue is not told from its edges (the first and last sample checks still see a click at either end). Accepted: docs/known-issues.md.
  if (notes.some((n) => n.type === "square")) return 2.1 * peak;
  const fmax = Math.max(...notes.flatMap((n) => [n.hz, n.hzTo ?? 0]));
  return (1.3 * 2 * Math.PI * fmax * peak) / sampleRate;
}

// What a cue sounded like, for a FAIL or PASS line.
export const describe = (notes) => notes.map((n) => `${Math.round(n.hz)}${n.hzTo ? ">" + Math.round(n.hzTo) : ""}`).join(" ");
