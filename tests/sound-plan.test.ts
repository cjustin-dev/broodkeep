// The cue data and the planner (data/sounds.ts, audio/plan.ts): what each sound is made of, before any audio exists.
// Expected pitches are the standard equal-temperament table (A4 = 440 Hz), not the formula the code uses.
import { describe, expect, it } from "vitest";
import { FX } from "../src/art/arena";
import { EVOLVE, HATCH } from "../src/art/moment";
import { MEAL } from "../src/art/idle";
import { arenaTimes, cueIds, cues, scale, sceneTimes, soundTuning, voices } from "../src/data/sounds";
import type { CueId } from "../src/data/sounds";
import { planCue, semitoneFreq, shiftSteps } from "../src/audio/plan";
import type { Stage } from "../src/game/types";

const HZ = { C4: 261.6256, E4: 329.6276, G4: 391.9954, A4: 440, C5: 523.2511, D5: 587.3295, E5: 659.2551, G5: 783.9909, A5: 880, C6: 1046.502, E6: 1318.51, G6: 1567.982 };
const stages: Stage[] = ["baby", "kid", "young", "adult"];
const inScale = (semi: number): boolean => (scale as readonly number[]).includes(((semi % 12) + 12) % 12);
// The semitone a frequency stands for, counted from C5 (rounded: the planner's frequencies are exact semitones).
const semiOf = (hz: number): number => Math.round(12 * Math.log2(hz / 523.2511));

describe("pitch", () => {
  it("turns semitones above C5 into the equal-temperament frequency", () => {
    const table: Array<[number, number]> = [[-12, HZ.C4], [-8, HZ.E4], [-5, HZ.G4], [-3, HZ.A4], [0, HZ.C5], [2, HZ.D5], [4, HZ.E5], [7, HZ.G5], [9, HZ.A5], [12, HZ.C6], [16, HZ.E6], [19, HZ.G6]];
    for (const [semi, hz] of table) expect(semitoneFreq(semi), `semitone ${semi}`).toBeCloseTo(hz, 2);
  });

  it("pins the scale, the C5 pitch and the tuning numbers by their values", () => {
    expect([...scale]).toEqual([0, 2, 4, 7, 9]);
    expect(soundTuning).toEqual({ c5Hz: 523.2511, masterGain: 0.6, attackSec: 0.005, tailSec: 0.02, minGapMs: 70, maxVoices: 12, liveJumpMinutes: 2, awayMs: 5000, firstNoteSec: 0.01 });
    expect(voices).toEqual({ baby: 5, kid: 2, young: 0, adult: -3 });
  });
});

describe("shiftSteps (a voice moves a note along the scale, not by semitones)", () => {
  it("moves up and down by scale steps, across octaves and below the tonic", () => {
    expect(shiftSteps(7, 5)).toBe(19); // a whole octave up
    expect(shiftSteps(7, 2)).toBe(12); // G, then A, then C an octave up
    expect(shiftSteps(7, -3)).toBe(0); // G, E, D, C
    expect(shiftSteps(4, -3)).toBe(-3); // E, D, C, then A below
    expect(shiftSteps(0, -3)).toBe(-8); // C, A, G, E below
    expect(shiftSteps(-12, -1)).toBe(-15); // C4 one step down is A3
    expect(shiftSteps(12, 5)).toBe(24);
    expect(shiftSteps(9, 1)).toBe(12);
    expect(shiftSteps(7, 0)).toBe(7);
  });

  it("leaves a note that is not on the scale where it was", () => {
    expect(shiftSteps(1, 2)).toBe(1);
    expect(shiftSteps(-11, 5)).toBe(-11);
  });
});

describe("planCue", () => {
  it("lists the notes of a cue with real frequencies, times and peaks", () => {
    const [note, ...rest] = planCue("poke", "young");
    expect(rest).toEqual([]);
    expect(note!.start).toBe(0);
    expect(note!.end).toBeCloseTo(0.09, 6);
    expect(note!.freq).toBeCloseTo(HZ.G5, 2);
    expect(note!.freqTo).toBeNull();
    expect(note!.peak).toBe(0.35);
    expect(note!.wave).toBe("triangle");
  });

  it("gives a sliding note its end pitch", () => {
    const [knock] = planCue("egg-tap");
    expect(knock!.freq).toBeCloseTo(HZ.G4, 2);
    expect(knock!.freqTo).toBeCloseTo(HZ.C4, 2);
  });

  it("moves a voiced cue with the creature's stage: a baby an octave up, an adult three steps down", () => {
    const first = (stage: Stage | null): number => planCue("poke", stage)[0]!.freq;
    expect(first("baby")).toBeCloseTo(HZ.G6, 2);
    expect(first("kid")).toBeCloseTo(HZ.C6, 2);
    expect(first("young")).toBeCloseTo(HZ.G5, 2);
    expect(first("adult")).toBeCloseTo(HZ.C5, 2);
    expect(first(null)).toBeCloseTo(HZ.G5, 2);
  });

  it("does not move a cue that is not voiced", () => {
    for (const id of cueIds.filter((cueId) => !cues[cueId].voiced)) {
      for (const stage of stages) expect(planCue(id, stage), id).toEqual(planCue(id));
    }
  });
});

describe("the cue list", () => {
  it("holds the 42 cues (19 of the first slice and 23 of the second), and the creature's own three are the voiced ones", () => {
    const first = ["call-dirty", "call-hungry", "call-sad", "call-sick", "call-sleepy", "clean", "cure", "died", "eat", "egg-tap", "evolve", "hatch", "hop", "lights-out", "pet", "poke", "refuse", "tickle", "wake"];
    const second = ["band-bronze", "band-gold", "band-silver", "bug", "bug-gold", "coin", "crit", "find", "gift", "good", "guard", "hit", "level-up", "lose", "miss", "offer", "ouch", "parry", "perfect", "special", "sulk", "topple", "win"];
    expect(first).toHaveLength(19);
    expect(second).toHaveLength(23);
    expect([...cueIds].sort()).toEqual([...first, ...second].sort());
    expect(cueIds.filter((id) => cues[id].voiced).sort()).toEqual(["pet", "poke", "tickle"]);
    expect(cueIds.filter((id) => cues[id].free)).toEqual(["refuse"]);
  });

  it("keeps every cue that is not free on the pentatonic scale, slides included", () => {
    for (const id of cueIds.filter((cueId) => !cues[cueId].free)) {
      for (const note of cues[id].notes) {
        expect(inScale(note.semi), `${id} at ${note.at}`).toBe(true);
        if (note.to !== undefined) expect(inScale(note.to), `${id} slide at ${note.at}`).toBe(true);
      }
    }
  });

  it("keeps each cue inside its length, with room for a fade, and its notes from stacking past full volume", () => {
    for (const id of cueIds) {
      const notes = planCue(id);
      const def = cues[id];
      expect(Math.max(...notes.map((n) => n.end)), `${id} length`).toBeLessThanOrEqual(def.maxSeconds);
      expect(def.peak, `${id} peak`).toBeGreaterThanOrEqual(0.15);
      expect(def.peak, `${id} peak`).toBeLessThanOrEqual(0.5);
      for (const n of notes) {
        expect(n.start, id).toBeGreaterThanOrEqual(0);
        expect(n.end - n.start, `${id} note length`).toBeGreaterThanOrEqual(0.04); // room for the attack and the fade
        const together = notes.filter((m) => m.start <= n.start && m.end > n.start).length; // notes sounding when this one starts
        expect(together * def.peak, `${id} at ${n.start}`).toBeLessThanOrEqual(1);
      }
    }
    expect(cues["lights-out"].maxSeconds).toBe(4.5);
    expect(cueIds.filter((id) => id !== "lights-out").every((id) => cues[id].maxSeconds <= 3)).toBe(true);
  });

  it("keeps the voiced cues on the scale and in the range of the ear at every stage", () => {
    for (const id of cueIds.filter((cueId) => cues[cueId].voiced)) {
      for (const stage of stages) {
        for (const note of planCue(id, stage)) {
          for (const hz of [note.freq, note.freqTo ?? note.freq]) {
            expect(hz, `${id} ${stage}`).toBeGreaterThanOrEqual(110);
            expect(hz, `${id} ${stage}`).toBeLessThanOrEqual(2800);
            expect(inScale(semiOf(hz)), `${id} ${stage} ${hz}`).toBe(true);
          }
        }
      }
    }
  });

  it("gives the five calls five different tunes, and only the sick one is low", () => {
    const calls = (["call-hungry", "call-dirty", "call-sad", "call-sick", "call-sleepy"] as CueId[]).map((id) => cues[id]);
    const tunes = calls.map((def) => def.notes.map((n) => (n.to === undefined ? `${n.semi}` : `${n.semi}>${n.to}`)).join(" "));
    expect(new Set(tunes).size).toBe(5);
    expect(cues["call-sick"].notes.every((n) => n.semi < 0)).toBe(true);
    for (const id of ["call-hungry", "call-dirty", "call-sad", "call-sleepy"] as CueId[]) expect(cues[id].notes.every((n) => n.semi > 0), id).toBe(true);
  });
});

describe("the sound keeps time with the picture", () => {
  it("copies the meal and scene times the art uses, by value and by the art's own numbers", () => {
    expect(sceneTimes).toEqual({ mealDrop: 0.35, mealBite: 0.4, hatchPop: 1.4, evolveSwap: 1.4 });
    expect(sceneTimes.mealDrop).toBe(MEAL.drop);
    expect(sceneTimes.mealBite).toBe(MEAL.bite);
    expect(sceneTimes.hatchPop).toBe(HATCH.pop);
    expect(sceneTimes.evolveSwap).toBe(EVOLVE.swap);
    expect(MEAL.bites).toBe(4); // the four bites below
  });

  it("takes a bite at the drop plus each bite's time, with a landing tick just before the first", () => {
    const starts = planCue("eat").map((n) => n.start);
    expect(starts).toHaveLength(5);
    [0.3, 0.35, 0.75, 1.15, 1.55].forEach((want, i) => expect(starts[i]!, `note ${i}`).toBeCloseTo(want, 6));
  });

  it("cracks three times, then plays the bright arpeggio when the egg breaks", () => {
    const notes = cues.hatch.notes;
    expect(notes.slice(0, 3).map((n) => n.at)).toEqual([0.2, 0.6, 1.0]);
    const bright = notes.slice(3);
    expect(bright.map((n) => n.semi)).toEqual([0, 4, 7, 12]);
    [1.4, 1.55, 1.7, 1.85].forEach((want, i) => expect(bright[i]!.at, `bright ${i}`).toBeCloseTo(want, 6));
  });

  it("glides up through the change, then plays the bright arpeggio at the swap", () => {
    const [glow, ...bright] = cues.evolve.notes;
    expect(glow!.at).toBe(0);
    expect(glow!.to).toBe(7);
    expect(glow!.len).toBeLessThan(1.4); // the glide is over before the swap
    expect(bright.map((n) => n.semi)).toEqual([7, 12, 16, 19]);
    [1.4, 1.52, 1.64, 1.76].forEach((want, i) => expect(bright[i]!.at, `bright ${i}`).toBeCloseTo(want, 6));
  });
});

describe("the second slice's cues (the arena, the graded taps, the training games, the Adult Mode extras)", () => {
  // Each new cue as built, written out on purpose (a change to a tune, a peak or a length fails here and is made twice by hand): wave, nominal peak, longest it may be, and its notes as at:semitone:length (and >slide target).
  const second: Array<[CueId, string, number, number, string]> = [
    ["hit", "square", 0.2, 0.3, "0:0:0.08>-5"],
    ["crit", "square", 0.2, 0.4, "0:7:0.06 0.06:12:0.12"],
    ["ouch", "triangle", 0.35, 0.4, "0:-8:0.12>-12"],
    ["special", "square", 0.18, 0.4, "0:0:0.2>12"],
    ["guard", "triangle", 0.3, 0.3, "0:-3:0.1"],
    ["parry", "sine", 0.28, 0.5, "0:16:0.06 0.05:19:0.2"],
    ["sulk", "triangle", 0.3, 0.6, "0:2:0.35>-8"],
    ["win", "sine", 0.25, 1.2, "0:0:0.1 0.1:4:0.1 0.2:7:0.1 0.3:12:0.1 0.4:16:0.5"],
    ["lose", "sine", 0.22, 1.6, "0:7:0.3 0.35:4:0.3 0.7:-5:0.6"],
    ["perfect", "sine", 0.28, 0.5, "0:12:0.08 0.07:19:0.2"],
    ["good", "sine", 0.25, 0.4, "0:16:0.14"],
    ["miss", "triangle", 0.15, 0.3, "0:-5:0.06"],
    ["bug", "sine", 0.28, 0.3, "0:7:0.07>12"],
    ["bug-gold", "sine", 0.28, 0.4, "0:12:0.07 0.06:16:0.07 0.12:19:0.14"],
    ["topple", "triangle", 0.3, 0.8, "0:4:0.16 0.16:0:0.16 0.32:-8:0.3>-12"],
    ["band-bronze", "sine", 0.25, 1.1, "0.3:0:0.15 0.45:4:0.4"],
    ["band-silver", "sine", 0.25, 1.2, "0.3:0:0.12 0.42:4:0.12 0.54:9:0.4"],
    ["band-gold", "sine", 0.25, 1.7, "0.3:0:0.12 0.42:4:0.12 0.54:7:0.12 0.66:12:0.7"],
    ["level-up", "sine", 0.22, 1, "0.25:9:0.1 0.33:12:0.1 0.41:16:0.1 0.49:19:0.3"],
    ["offer", "sine", 0.22, 0.6, "0:9:0.1 0.12:14:0.2"],
    ["find", "sine", 0.22, 0.5, "0:19:0.05 0.05:16:0.05 0.1:21:0.12"],
    ["gift", "triangle", 0.25, 0.9, "0:0:0.15 0.15:7:0.15 0.3:12:0.35"],
    ["coin", "sine", 0.25, 0.5, "0:16:0.06 0.07:21:0.25"],
  ];
  const written = (id: CueId): string => cues[id].notes.map((n) => `${n.at}:${n.semi}:${n.len}${n.to === undefined ? "" : `>${n.to}`}`).join(" ");

  it("pins each of the 23 cues by its wave, peak, length limit and notes", () => {
    expect(second).toHaveLength(23);
    for (const [id, wave, peak, max, notes] of second) {
      expect(cues[id].wave, `${id} wave`).toBe(wave);
      expect(cues[id].peak, `${id} peak`).toBe(peak);
      expect(cues[id].maxSeconds, `${id} max`).toBe(max);
      expect(written(id), `${id} notes`).toBe(notes);
    }
  });

  it("uses the square wave for the arena's hit, crit and special, and for no other cue", () => {
    for (const id of ["hit", "crit", "special"] as CueId[]) expect(cues[id].wave, id).toBe("square");
    for (const id of cueIds.filter((cueId) => !["hit", "crit", "special"].includes(cueId))) expect(cues[id].wave, id).not.toBe("square");
  });

  it("makes none of them the creature's voice or a free note, and none ignores the stage differently", () => {
    for (const [id] of second) {
      expect(cues[id].voiced, id).toBeUndefined();
      expect(cues[id].free, id).toBeUndefined();
      for (const stage of stages) expect(planCue(id, stage), `${id} ${stage}`).toEqual(planCue(id));
    }
  });

  it("gives every one of the 42 cues a tune of its own", () => {
    const tunes = cueIds.map((id) => `${cues[id].wave} ${written(id)}`);
    expect(new Set(tunes).size).toBe(cueIds.length);
  });

  it("keeps every note of every cue between 110 and 2,800 Hz", () => {
    for (const id of cueIds) {
      for (const note of planCue(id)) {
        for (const hz of [note.freq, note.freqTo ?? note.freq]) {
          expect(hz, id).toBeGreaterThanOrEqual(110);
          expect(hz, id).toBeLessThanOrEqual(2800);
        }
      }
    }
  });

  it("tells a crit from a hit, the foe's blow from mine, a win from a loss and a Perfect from a Good", () => {
    expect(written("crit")).not.toBe(written("hit"));
    expect(written("ouch")).not.toBe(written("hit"));
    expect(written("win")).not.toBe(written("lose"));
    expect(written("perfect")).not.toBe(written("good"));
    expect(written("bug-gold")).not.toBe(written("bug"));
  });

  it("lets the three band phrases grow: 2, 3 and 4 notes, each longer than the last, all after a 0.3 s rest", () => {
    const bands = (["band-bronze", "band-silver", "band-gold"] as CueId[]).map((id) => planCue(id));
    expect(bands.map((notes) => notes.length)).toEqual([2, 3, 4]);
    const ends = bands.map((notes) => Math.max(...notes.map((n) => n.end)));
    expect(ends[0]!).toBeLessThan(ends[1]!);
    expect(ends[1]!).toBeLessThan(ends[2]!);
    for (const notes of bands) expect(notes[0]!.start).toBeCloseTo(0.3, 6);
  });

  it("gives no two cues the same wave and the same pitches (a listener, and the browser checker, tell cues apart by their notes: level-up first matched clean's four)", () => {
    const shape = (id: CueId): string => `${cues[id].wave} ${cues[id].notes.map((n) => `${n.semi}${n.to === undefined ? "" : ">" + n.to}`).join(" ")}`;
    const seen = new Map<string, CueId>();
    for (const id of cueIds) {
      const key = shape(id);
      expect(seen.get(key), `${id} has the wave and pitches of ${seen.get(key)} (${key})`).toBeUndefined();
      seen.set(key, id);
    }
    expect(seen.size).toBe(42);
  });

  it("rests 0.25 s before the first note of a new Bond level", () => {
    expect(cues["level-up"].notes[0]!.at).toBe(0.25);
  });

  it("copies the arena's burst time the art uses, by value and by the art's own number", () => {
    expect(arenaTimes).toEqual({ staleSec: 0.25, koPhraseSec: 0.25 });
    expect(arenaTimes.staleSec).toBe(FX.recoil);
    expect(arenaTimes.koPhraseSec).toBe(FX.recoil);
  });
});
