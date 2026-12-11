// What the clock does without a tap, and which cue it deserves (audio/listen.ts). Times are written out in minutes, not read from the tuning.
import { describe, expect, it } from "vitest";
import { cueBetween, snapOf, voiceOf } from "../src/audio/listen";
import type { Snap } from "../src/audio/listen";
import { newSave } from "../src/game/state";
import { MINUTE } from "../src/game/time";
import { aliveSave, at } from "./helpers";

const T = at(10);
const snap = (over: Partial<Snap> = {}): Snap => ({ phase: "alive", bornAt: 5, call: null, asleep: false, at: T, ...over });
const later = (minutes: number, over: Partial<Snap> = {}): Snap => snap({ at: T + minutes * MINUTE, ...over });

describe("snapOf", () => {
  it("reads the phase, the creature's birth, its call, its sleep and how far the clock has run", () => {
    const save = aliveSave("blip", T);
    const c = save.creature!;
    c.call = "sad";
    c.sleep = "nap";
    expect(snapOf(save)).toEqual({ phase: "alive", bornAt: c.bornAt, call: "sad", asleep: true, at: save.lastSimulatedAt });
    c.sleep = null;
    expect(snapOf(save).asleep).toBe(false);
  });

  it("has no creature for an egg or a death", () => {
    const egg = newSave(T, 1);
    expect(snapOf(egg)).toEqual({ phase: "egg", bornAt: null, call: null, asleep: false, at: egg.lastSimulatedAt });
    const dead = aliveSave("blip", T);
    dead.phase = "dead";
    expect(snapOf(dead).bornAt).toBeNull();
    expect(snapOf(dead).phase).toBe("dead");
  });
});

describe("cueBetween: a call", () => {
  it("plays the call's own cue when one starts, for each kind", () => {
    for (const kind of ["hungry", "dirty", "sad", "sick", "sleepy"] as const) expect(cueBetween(snap(), later(1, { call: kind }))).toBe(`call-${kind}`);
  });

  it("plays nothing for a call that goes on, or one that is answered", () => {
    expect(cueBetween(snap({ call: "hungry" }), later(1, { call: "hungry" }))).toBeNull();
    expect(cueBetween(snap({ call: "hungry" }), later(1))).toBeNull();
  });

  it("counts a change of kind as a new call", () => {
    expect(cueBetween(snap({ call: "hungry" }), later(1, { call: "sick" }))).toBe("call-sick");
  });
});

describe("cueBetween: sleep, waking and death", () => {
  it("plays the lullaby when the creature falls asleep and the chime when it wakes", () => {
    expect(cueBetween(snap(), later(1, { asleep: true }))).toBe("lights-out");
    expect(cueBetween(snap({ asleep: true }), later(1))).toBe("wake");
  });

  it("plays the goodbye when it dies", () => {
    expect(cueBetween(snap(), later(1, { phase: "dead", bornAt: null }))).toBe("died");
  });

  it("plays one cue by priority: a death, then a waking, then a falling asleep, then a call", () => {
    expect(cueBetween(snap({ call: "sad" }), later(1, { phase: "dead", bornAt: null, call: "hungry" }))).toBe("died");
    expect(cueBetween(snap({ asleep: true }), later(1, { call: "hungry" }))).toBe("wake");
    expect(cueBetween(snap(), later(1, { asleep: true, call: "hungry" }))).toBe("lights-out");
  });
});

describe("cueBetween: Soft Mode", () => {
  const dead = { phase: "dead", bornAt: null } as const;

  it("plays the lullaby, not the goodbye, when a soft player's creature runs out of care", () => {
    expect(cueBetween(snap(), later(1, dead), true)).toBe("lights-out");
    expect(cueBetween(snap(), later(1, dead), false)).toBe("died");
    expect(cueBetween(snap(), later(1, dead))).toBe("died"); // the argument is optional: off
  });

  it("keeps the quiet rule for a death in both modes, at the minute", () => {
    for (const soft of [true, false]) {
      expect(cueBetween(snap(), later(2, dead), soft)).toBe(soft ? "lights-out" : "died");
      expect(cueBetween(snap(), later(3, dead), soft)).toBeNull();
      expect(cueBetween(snap(), later(-1, dead), soft)).toBeNull();
    }
  });

  it("leaves every other cue as it is, soft or not", () => {
    for (const soft of [true, false]) {
      expect(cueBetween(snap({ asleep: true }), later(1), soft)).toBe("wake");
      expect(cueBetween(snap(), later(1, { asleep: true }), soft)).toBe("lights-out");
      expect(cueBetween(snap(), later(1, { call: "sick" }), soft)).toBe("call-sick");
      expect(cueBetween(snap(), later(1, { bornAt: 6, asleep: true }), soft)).toBeNull(); // another creature
      expect(cueBetween(snap({ phase: "dead", bornAt: null }), later(1, { phase: "egg", bornAt: null }), soft)).toBeNull(); // a new egg
      expect(cueBetween(snap({ phase: "egg", bornAt: null }), later(1, dead), soft)).toBeNull();
      expect(cueBetween(snap(), snap(), soft)).toBeNull();
    }
  });
});

describe("cueBetween: what is not a sound", () => {
  it("plays nothing for another creature, a retire, a new egg or a hatch", () => {
    expect(cueBetween(snap(), later(1, { bornAt: 6, call: "hungry", asleep: true }))).toBeNull(); // another creature
    expect(cueBetween(snap(), later(1, { phase: "egg", bornAt: null }))).toBeNull(); // a retire
    expect(cueBetween(snap({ phase: "dead", bornAt: null }), later(1, { phase: "egg", bornAt: null }))).toBeNull(); // a new egg
    expect(cueBetween(snap({ phase: "egg", bornAt: null }), later(1, { call: "hungry" }))).toBeNull(); // a hatch
    expect(cueBetween(snap({ phase: "egg", bornAt: null }), later(1, { phase: "dead", bornAt: null }))).toBeNull();
  });

  it("plays nothing when nothing changed", () => {
    expect(cueBetween(snap(), snap())).toBeNull();
  });
});

describe("cueBetween: the quiet rule counts game minutes", () => {
  it("plays a step of up to 2 minutes and nothing for 3, at the minute", () => {
    expect(cueBetween(snap(), later(0, { call: "hungry" }))).toBe("call-hungry"); // a tap: the clock did not move
    expect(cueBetween(snap(), later(1, { call: "hungry" }))).toBe("call-hungry");
    expect(cueBetween(snap(), later(2, { call: "hungry" }))).toBe("call-hungry");
    expect(cueBetween(snap(), later(3, { call: "hungry" }))).toBeNull();
    expect(cueBetween(snap(), later(180, { call: "hungry" }))).toBeNull(); // a saved game 3 hours behind
  });

  it("applies to every kind of cue, a death included", () => {
    expect(cueBetween(snap(), later(3, { phase: "dead", bornAt: null }))).toBeNull();
    expect(cueBetween(snap(), later(3, { asleep: true }))).toBeNull();
    expect(cueBetween(snap({ asleep: true }), later(3))).toBeNull();
  });

  it("plays nothing when the clock moved back (the device clock was wrong)", () => {
    expect(cueBetween(snap(), later(-1, { call: "hungry" }))).toBeNull();
    expect(cueBetween(snap(), later(-180, { call: "hungry" }))).toBeNull();
  });
});

describe("voiceOf", () => {
  it("is the stage of the living creature", () => {
    expect(voiceOf(aliveSave("blip", T))).toBe("baby");
  });

  it("is null for an egg, a death and a form the game does not know", () => {
    expect(voiceOf(newSave(T, 1))).toBeNull();
    const dead = aliveSave("blip", T);
    dead.phase = "dead";
    expect(voiceOf(dead)).toBeNull();
    const odd = aliveSave("blip", T);
    odd.creature!.formId = "no-such-form";
    expect(voiceOf(odd)).toBeNull();
  });
});
