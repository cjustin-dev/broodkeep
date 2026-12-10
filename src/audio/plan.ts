// A cue becomes a list of notes with real frequencies and times (data/sounds.ts has the cues). Pure: no audio here, so the tests can read it exactly.
import { cues, scale, soundTuning, voices } from "../data/sounds";
import type { CueId, Wave } from "../data/sounds";
import type { Stage } from "../game/types";

export interface PlannedNote {
  start: number; // seconds after the cue starts
  end: number; // seconds after the cue starts
  freq: number; // Hz at the start of the note
  freqTo: number | null; // Hz at its end when it slides, otherwise null
  peak: number;
  wave: Wave;
}

// The pitch of a note `semi` semitones above C5, in Hz.
export function semitoneFreq(semi: number): number {
  return soundTuning.c5Hz * 2 ** (semi / 12);
}

// A note moved `steps` steps along the pentatonic scale (negative is down). A note that is not on the scale is returned as it was.
export function shiftSteps(semi: number, steps: number): number {
  const octave = Math.floor(semi / 12);
  const at = scale.indexOf((((semi % 12) + 12) % 12) as (typeof scale)[number]);
  if (at < 0) return semi;
  const moved = at + steps;
  return (octave + Math.floor(moved / scale.length)) * 12 + scale[((moved % scale.length) + scale.length) % scale.length]!;
}

// The notes of a cue. A voiced cue is moved by the creature's stage (`voice`); any other cue ignores it.
export function planCue(id: CueId, voice: Stage | null = null): PlannedNote[] {
  const def = cues[id];
  const steps = def.voiced && voice ? voices[voice] : 0;
  const pitch = (semi: number): number => semitoneFreq(steps === 0 ? semi : shiftSteps(semi, steps));
  return def.notes.map((note) => ({
    start: note.at,
    end: note.at + note.len,
    freq: pitch(note.semi),
    freqTo: note.to === undefined ? null : pitch(note.to),
    peak: def.peak,
    wave: def.wave,
  }));
}
