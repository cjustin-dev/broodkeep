// The tables that turn what a screen says into a cue (audio/sites.ts), docs/adult-sound-plan.md section 16.2: Rhythm Grove's judges, Stack & Balance's judges, a run's band and the arena pad's word.
// The pad's words come from game/combat/timing.ts `timingWord`; each row below is written out by hand, with what `timingWord` says for it.
import { describe, expect, it } from "vitest";
import { bandCue, meetingCue, rhythmCue, stackCue, timingCue } from "../src/audio/sites";
import { timingWord } from "../src/game/combat/timing";
import type { Timing } from "../src/game/combat/timing";
import type { BattleAction } from "../src/game/combat/battle";

describe("the judge tables", () => {
  it("turns each of Rhythm Grove's lines into its cue: a stray tap and a missed note are the same whiff", () => {
    expect(rhythmCue).toEqual({ perfect: "perfect", good: "good", stray: "miss", miss: "miss" });
  });

  it("turns each of Stack & Balance's lines into its cue: a forgiven block is a whiff, the fall has its own sound", () => {
    expect(stackCue).toEqual({ perfect: "perfect", good: "good", wobble: "miss", topple: "topple" });
  });

  it("turns each band into its own phrase", () => {
    expect(bandCue).toEqual({ bronze: "band-bronze", silver: "band-silver", gold: "band-gold" });
  });

  it("turns each answer of a visit into an existing cue: a right food is eaten, any other food is a polite no, the third heart is a gift", () => {
    expect(meetingCue).toEqual({ right: "eat", wrong: "refuse", friend: "gift" });
  });
});

describe("the pad's word", () => {
  // [action, grade, offset in ms (null: nobody tapped), a blow was parried, the word the pad says, the cue]
  const rows: Array<[BattleAction, Timing, number | null, boolean, string | null, string | null]> = [
    ["attack", "perfect", 0, false, "Perfect attack", "perfect"],
    ["special", "perfect", 5, false, "Perfect special", "perfect"],
    ["guard", "perfect", 0, true, "Perfect guard", "perfect"],
    ["guard", "perfect", 0, false, null, null], // a Perfect guard that parried nothing says nothing
    ["attack", "good", -40, false, "Good attack", "good"],
    ["guard", "good", 60, false, "Good guard", "good"],
    ["special", "good", 60, false, "Good special", "good"],
    ["attack", "normal", -200, false, "Early", null],
    ["attack", "normal", 200, false, "Late", null],
    ["attack", "normal", null, false, null, null], // the pad closed by itself
  ];

  it("plays Perfect and Good for those words and nothing for Early, Late or no word", () => {
    for (const [action, grade, offset, parried, word, cue] of rows) {
      expect(timingWord(action, grade, offset, parried), `${action} ${grade} ${offset}`).toBe(word);
      expect(timingCue(word), `${action} ${grade} ${offset}`).toBe(cue);
    }
  });

  it("plays nothing for a sulk's line or any other sentence", () => {
    expect(timingCue("Sulking: discipline too low. Training helps.")).toBeNull();
    expect(timingCue("")).toBeNull();
    expect(timingCue("Perfect")).toBeNull(); // (a word is "Perfect attack": the action follows)
    expect(timingCue("Goodbye")).toBeNull();
  });
});
