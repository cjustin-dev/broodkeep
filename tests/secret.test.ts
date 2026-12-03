// The secret adults (docs/adult-a5-plan.md): one per field, grown from the field's fourth young with tier 1 care and 2 cells (30 awake minutes) in EACH of the
// other two fields while young. Rules, the Book page, the recipe words, the Forecast rows, the log line, the Perfect star and the wild creatures.
// A hand-built state here is one the rules can reach: a young with its cells and field minutes set is what a played stage ends as.
import { describe, expect, it } from "vitest";
import { fieldOfForm, fields, isSecret, openFieldIds, planOf, secretIds } from "../src/data/fields";
import { forms } from "../src/data/forms";
import { bookIds, bookPages, hintFor, lineageOf, secretHint } from "../src/data/book";
import { tuning } from "../src/data/tuning";
import { formColour } from "../src/art/recolour";
import { goTo, retireCreature } from "../src/game/actions";
import { beginFight } from "../src/game/combat/fight";
import { forceEvolve } from "../src/game/dev";
import { forecast, whatIf } from "../src/game/forecast";
import { adultTier, fieldCells, hasShells, isOddYoung, leadingForm, menuOf, nextForm, shellFields } from "../src/game/growth";
import { cardText, describeForm, nextToFind, recipeOf, recipeText, secretHidden } from "../src/game/recipes";
import { simulateTo } from "../src/game/sim";
import { migrateSave } from "../src/game/state";
import type { Creature } from "../src/game/state";
import { HOUR, MINUTE } from "../src/game/time";
import type { FieldId } from "../src/game/types";
import { aliveSave, at, careState } from "./helpers";

const g = tuning.growth;
const t0 = at(8);

// The three secrets: [field, odd young, secret, the two other fields]. Written as literals (the tests below check the data against them).
const CASES: Array<[FieldId, string, string, [FieldId, FieldId]]> = [
  ["land", "sporeling", "mossmantle", ["water", "sky"]],
  ["water", "bellet", "pearlbell", ["land", "sky"]],
  ["sky", "wisplet", "dawnquill", ["land", "water"]],
];

// A young of the form with tier 1 care and the given minutes in each field.
function young(formId: string, minutes: Partial<Record<FieldId, number>>, care: { hunger?: number; happy?: number; mistakes?: number } = {}): Creature {
  const c = aliveSave(formId, t0).creature!;
  Object.assign(c.counters, { hungerCells: care.hunger ?? 5, happyCells: care.happy ?? 5, careMistakes: care.mistakes ?? 0, fieldMinutes: { ...minutes } });
  return c;
}
const late = (c: Creature): number => c.stageStartedAt + g.youngHours * HOUR;

describe("the data", () => {
  it("has one secret for each field, from the field's fourth young, and the plan says so", () => {
    expect(secretIds).toEqual(["mossmantle", "pearlbell", "dawnquill"]);
    for (const [field, odd, secret] of CASES) {
      expect(planOf(field).youngOther, field).toBe(odd);
      expect(planOf(field).secret, field).toBe(secret);
      expect(forms[secret]!.stage, secret).toBe("adult");
      expect(fieldOfForm(secret), secret).toBe(field);
      expect(isSecret(secret), secret).toBe(true);
    }
    expect(isSecret("gravelhorn")).toBe(false);
    expect(isSecret("constructor")).toBe(false);
    expect(tuning.growth.shellCells).toBe(2);
    expect(tuning.growth.fieldCellMinutes).toBe(15);
  });

  it("calls a secret tier 1, so the star and the Forecast tier work, and no ordinary adult is changed", () => {
    for (const [, , secret] of CASES) expect(adultTier(secret), secret).toBe(1);
    expect(adultTier("gravelhorn")).toBe(1);
    expect(adultTier("cindermane")).toBe(2);
    expect(adultTier("sporeling")).toBeNull();
  });

  it("gives a secret the foods of its own field (it is of that field)", () => {
    expect(menuOf(aliveSave("pearlbell", t0).creature!)).toEqual(["pellet", ...planOf("water").foods, "treat"]);
    expect(menuOf(aliveSave("dawnquill", t0).creature!)).toEqual(["pellet", ...planOf("sky").foods, "treat"]);
  });
});

describe("shells: a young's minutes in the fields", () => {
  it("counts 15 awake minutes in a field as a cell, for a young (29 minutes is one cell, 30 is two, 44 is two, 45 is three)", () => {
    const save = aliveSave("sporeling", t0);
    const c = save.creature!;
    goTo(save, "water", t0);
    simulateTo(save, t0 + 29 * MINUTE);
    expect([c.counters.fieldMinutes.water, fieldCells(c, "water")]).toEqual([29, 1]);
    simulateTo(save, t0 + 30 * MINUTE);
    expect([c.counters.fieldMinutes.water, fieldCells(c, "water")]).toEqual([30, 2]);
    simulateTo(save, t0 + 44 * MINUTE);
    expect([c.counters.fieldMinutes.water, fieldCells(c, "water")]).toEqual([44, 2]);
    simulateTo(save, t0 + 45 * MINUTE);
    expect([c.counters.fieldMinutes.water, fieldCells(c, "water")]).toEqual([45, 3]);
  });

  it("counts nothing at home, asleep, or away on a job; and nothing for a kid or an adult", () => {
    const home = aliveSave("sporeling", t0);
    simulateTo(home, t0 + 30 * MINUTE);
    expect(home.creature!.counters.fieldMinutes).toEqual({});
    const night = at(23); // asleep for the night (a nap at eight in the morning would end at once)
    const asleep = careState("sporeling", { place: "water", sleep: "night" }, night);
    simulateTo(asleep, night + 20 * MINUTE);
    expect(asleep.creature!.sleep).toBe("night");
    expect(asleep.creature!.counters.fieldMinutes.water ?? 0).toBe(0);
    const away = careState("sporeling", { place: "water", away: true }, t0);
    simulateTo(away, t0 + 2 * MINUTE); // (the job takes 3 minutes: these two are still away)
    expect(away.creature!.counters.fieldMinutes.water ?? 0).toBe(0);
    for (const id of ["pebblin", "gravelhorn", "mossmantle"]) {
      const save = aliveSave(id, t0);
      goTo(save, "water", t0);
      simulateTo(save, t0 + 30 * MINUTE);
      expect(save.creature!.counters.fieldMinutes.water ?? 0, id).toBe(0);
    }
  });

  it("keeps counting while the app is closed: a 60 minute catch-up in the Water is 4 cells", () => {
    const save = aliveSave("sporeling", t0);
    goTo(save, "water", t0);
    simulateTo(save, t0 + 60 * MINUTE); // one stretch, as a catch-up after the app was closed
    expect([save.creature!.counters.fieldMinutes.water, fieldCells(save.creature!, "water")]).toEqual([60, 4]);
  });

  it("adds up the minutes of a young that moves between the fields, each field on its own", () => {
    const save = aliveSave("sporeling", t0);
    const c = save.creature!;
    const stays: Array<[FieldId, number]> = [["water", 20], ["sky", 20], ["water", 10], ["sky", 10]];
    let now = t0;
    const seen: Array<[number, number]> = [];
    for (const [field, minutes] of stays) {
      goTo(save, field, now);
      now += minutes * MINUTE;
      simulateTo(save, now);
      seen.push([c.counters.fieldMinutes.water ?? 0, c.counters.fieldMinutes.sky ?? 0]);
    }
    expect(seen).toEqual([[20, 0], [20, 20], [30, 20], [30, 30]]);
    expect(hasShells(c)).toBe(true);
  });

  it("names the two fields a young has not grown up in", () => {
    for (const [, odd, , others] of CASES) expect(shellFields(aliveSave(odd, t0).creature!), odd).toEqual(others);
  });

  it("is odd only for a field's fourth young, and has shells only with 2 cells in each other field", () => {
    for (const [field, odd, , others] of CASES) {
      expect(isOddYoung(aliveSave(odd, t0).creature!), odd).toBe(true);
      expect(isOddYoung(aliveSave(Object.keys(planOf(field).adults).find((y) => y !== odd)!, t0).creature!), field).toBe(false);
      expect(hasShells(young(odd, { [others[0]]: 30, [others[1]]: 30 })), odd).toBe(true);
      expect(hasShells(young(odd, { [others[0]]: 30, [others[1]]: 29 })), `${odd} one minute short`).toBe(false);
      expect(hasShells(young(odd, { [others[0]]: 29, [others[1]]: 30 })), `${odd} one minute short, the other`).toBe(false);
      expect(hasShells(young(odd, { [others[0]]: 30 })), `${odd} one field only`).toBe(false);
      expect(hasShells(young(odd, { [others[1]]: 999 })), `${odd} the other field only`).toBe(false);
      expect(hasShells(young(odd, { [field]: 999, [others[0]]: 30, [others[1]]: 29 })), `${odd} its own field counts for nothing`).toBe(false);
    }
    expect(hasShells(young("cragpup", { water: 60, sky: 60 }))).toBe(false); // not an odd young
    expect(hasShells(aliveSave("pebblin", t0).creature!)).toBe(false);
  });
});

describe("growing up with shells", () => {
  it("grows each odd young into its field's secret with tier 1 care and both shells, after the 48 hours and not a minute sooner", () => {
    for (const [, odd, secret, others] of CASES) {
      const c = young(odd, { [others[0]]: 30, [others[1]]: 30 });
      expect(leadingForm(c), odd).toBe(secret);
      expect(nextForm(c, late(c) - MINUTE), `${odd} too early`).toBeNull();
      expect(nextForm(c, late(c)), odd).toBe(secret);
    }
  });

  it("gives the ordinary adult of the tier when one shell is short, a cell short, or the care is under tier 1", () => {
    const hollow = planOf("land").adults["sporeling"]!;
    expect(nextForm(young("sporeling", { water: 30, sky: 29 }), late(young("sporeling", {}))), "a minute short").toBe(hollow[0]);
    expect(leadingForm(young("sporeling", { water: 30 })), "one field").toBe(hollow[0]);
    expect(leadingForm(young("sporeling", { water: 30, sky: 30 }, { hunger: 4 })), "4 hunger cells").toBe(hollow[1]);
    expect(leadingForm(young("sporeling", { water: 30, sky: 30 }, { happy: 4 })), "4 happy cells").toBe(hollow[1]);
    expect(leadingForm(young("sporeling", { water: 30, sky: 30 }, { mistakes: 1 })), "one mistake").toBe(hollow[1]);
    expect(leadingForm(young("sporeling", { water: 30, sky: 30 }, { mistakes: 2 })), "two mistakes").toBe(hollow[2]);
    expect(leadingForm(young("sporeling", { water: 30, sky: 30 }, { mistakes: 6 })), "six mistakes").toBe(hollow[3]);
  });

  it("leaves the other young alone: a Cragpup with every shell and tier 1 care is a Gravelhorn", () => {
    expect(leadingForm(young("cragpup", { water: 60, sky: 60 }))).toBe("gravelhorn");
    expect(leadingForm(young("dugling", { water: 60, sky: 60 }))).toBe(planOf("land").adults["dugling"]![0]);
  });

  it("does not count the young's own field, and needs the OTHER two (a Water young needs Land and Sky)", () => {
    expect(leadingForm(young("bellet", { water: 999, land: 30, sky: 30 }))).toBe("pearlbell");
    expect(leadingForm(young("bellet", { water: 999, land: 30 }))).toBe(planOf("water").adults["bellet"]![0]);
    expect(leadingForm(young("bellet", { water: 30, sky: 30 }))).toBe(planOf("water").adults["bellet"]![0]); // Land is missing
  });

  it("is chosen by the simulation: the creature changes form, the star is awarded, the Book has it and the log says how", () => {
    const save = aliveSave("sporeling", t0);
    const c = save.creature!;
    c.pastMistakes = 0; // raised from the egg with no mistake in the baby and kid stages (a hand-made young has no record, and no star)
    Object.assign(c.counters, { hungerCells: 5, happyCells: 5, careMistakes: 0, fieldMinutes: { water: 30, sky: 30 } });
    c.stageStartedAt = t0 - g.youngHours * HOUR + 2 * MINUTE;
    simulateTo(save, t0 + 5 * MINUTE);
    expect(c.formId).toBe("mossmantle");
    expect(save.book).toContain("mossmantle");
    expect(save.perfect).toContain("mossmantle"); // no mistake in the whole life: tier 1 care by definition, so the star
    const lines = save.log.map((e) => e.text);
    expect(lines).toContain("Sporeling evolved into Mossmantle");
    expect(lines).toContain("Mossmantle grew up in secret from Sporeling: tier 1 care and shells from the Water and the Sky");
    expect(lines.filter((l) => l.includes("grew up in secret"))).toHaveLength(1);
  });

  it("earns the star only for a life with no mistake at all, and is raised either way; an ordinary adult gets no secret line", () => {
    const save = aliveSave("sporeling", t0);
    const c = save.creature!;
    c.pastMistakes = 1; // a mistake in the baby or kid stage
    Object.assign(c.counters, { hungerCells: 5, happyCells: 5, careMistakes: 0, fieldMinutes: { water: 30, sky: 30 } });
    c.stageStartedAt = t0 - g.youngHours * HOUR + 2 * MINUTE;
    simulateTo(save, t0 + 5 * MINUTE);
    expect(c.formId).toBe("mossmantle");
    expect(save.book).toContain("mossmantle");
    expect(save.perfect).not.toContain("mossmantle");
    const plain = aliveSave("sporeling", t0);
    Object.assign(plain.creature!.counters, { hungerCells: 5, happyCells: 5, careMistakes: 0, fieldMinutes: { water: 30 } });
    plain.creature!.stageStartedAt = t0 - g.youngHours * HOUR + 2 * MINUTE;
    simulateTo(plain, t0 + 5 * MINUTE);
    expect(plain.creature!.formId).toBe("hollowbloom");
    expect(plain.log.some((e) => e.text.includes("in secret"))).toBe(false);
  });

  it("can be forced by the dev panel, with the log line and the star left to the real path", () => {
    const save = aliveSave("sporeling", t0);
    forceEvolve(save, "pearlbell", t0);
    expect(save.creature!.formId).toBe("pearlbell");
    expect(save.book).toContain("pearlbell");
    expect(save.log.some((e) => /in secret/.test(e.text)), "a form forced by hand earned nothing, and the log does not say it did").toBe(false);
    expect(save.perfect).toEqual([]);
  });
});

describe("the Book", () => {
  it("has a Secret page after the Special, holds 68 creatures, and each secret once", () => {
    expect(bookPages().map((p) => p.title).at(-1)).toBe("Secret");
    expect(bookPages().at(-1)!.rows).toEqual([["mossmantle", "pearlbell", "dawnquill"]]);
    expect(bookIds()).toHaveLength(68);
    expect(new Set(bookIds()).size).toBe(68);
  });

  it("gives a secret the line [baby, kid, the field's fourth young, itself]", () => {
    for (const [field, odd, secret] of CASES) expect(lineageOf(secret), secret).toEqual(["blip", planOf(field).kid, odd, secret]);
  });

  it("hints at a secret only once the young it grows from is raised", () => {
    for (const [, odd, secret] of CASES) {
      expect(hintFor(secret, new Set(["blip"])), `${secret} nothing raised`).toBeNull();
      expect(hintFor(secret, new Set(["blip", odd])), `${secret} the odd young raised`).toBe(secretHint);
    }
    expect(secretHint).toBe("Shells from both other fields");
  });

  it("writes the recipe in four steps whose last names the other two fields and no creature", () => {
    for (const [, , secret, others] of CASES) {
      const steps = recipeOf(secret)!.steps;
      expect(steps.map((s) => s.stage), secret).toEqual(["baby", "kid", "young", "adult"]);
      expect(steps.at(-1)!.text, secret).toBe(recipeText.secret(others.map((id) => fields[id].name)));
      for (const f of Object.values(forms)) expect(new RegExp(`\\b${f.name.toLowerCase()}\\b`).test(steps.at(-1)!.text.toLowerCase()), `${f.name} in ${secret}`).toBe(false);
    }
    expect(recipeText.secret(["Water", "Sky"])).toBe(
      "Young: after 48 hours, with 5 hunger cells (a feeding that fills it up), 5 happy cells (happiness reaching full) and no mistakes, and at least 2 cells (30 awake minutes) in each of the Water and the Sky.",
    );
  });

  it("describes a secret by its field and never by a tier", () => {
    expect(describeForm("mossmantle")).toBe("a secret adult in the Land");
    expect(describeForm("pearlbell")).toBe("a secret adult in the Water");
    expect(describeForm("dawnquill")).toBe("a secret adult in the Sky");
    expect(describeForm("gravelhorn")).toBe("a tier 1 adult in the Land");
  });

  it("keeps a secret's card to one line until the young it grows from is raised", () => {
    expect(secretHidden("mossmantle", new Set(["blip"]))).toBe(true);
    expect(secretHidden("mossmantle", new Set(["blip", "pebblin", "sporeling"]))).toBe(false);
    expect(secretHidden("mossmantle", new Set(["mossmantle"]))).toBe(false); // raised: its card is open
    expect(secretHidden("gravelhorn", new Set(["blip"]))).toBe(false);
    expect(cardText.secretHidden).toBe("A secret form. It grows from a creature you have not raised yet.");
  });

  it("points at the first secret when all 65 ordinary creatures are raised", () => {
    const all = new Set(bookIds().filter((id) => !isSecret(id)));
    expect(nextToFind(all)!.formId).toBe("mossmantle");
    expect(nextToFind(all)!.label).toBe("a secret adult in the Land");
    expect(nextToFind(new Set(bookIds()))).toBeNull();
  });
});

describe("fights", () => {
  it("never meet a secret as the wild creature, in 300 seeded adult fights", () => {
    const save = aliveSave("gravelhorn", t0);
    const seen = new Set<string>();
    for (let seed = 1; seed <= 300; seed++) {
      save.rngState = seed * 2654435761 % 4294967296;
      seen.add(beginFight(save, save.creature!, t0).foe.formId);
    }
    for (const id of secretIds) expect(seen.has(id), id).toBe(false);
    expect(seen.size).toBeGreaterThan(20); // (the draw does reach the ordinary adults)
  });
});

describe("the Forecast", () => {
  const now = t0;
  const withTime = (c: Creature, minutesLeft: number): Creature => {
    c.stageStartedAt = now - (g.youngHours * 60 - minutesLeft) * MINUTE;
    return c;
  };

  it("shows a shell row for each other field on a field's fourth young, and on no other creature", () => {
    for (const [, odd, , others] of CASES) {
      const rows = forecast(young(odd, { [others[0]]: 20 }), now).rows;
      const shells = rows.filter((r) => r.id.startsWith("shell:"));
      expect(shells.map((r) => r.id), odd).toEqual(others.map((id) => `shell:${id}`));
      expect(shells.map((r) => r.label), odd).toEqual(others.map((id) => `${fields[id].name} shells`));
      expect(shells[0]!.value).toBe(1);
      expect(shells[0]!.pips).toBe(2);
      expect(shells[0]!.note).toBe(`5 of 15 awake minutes toward the next cell. The secret needs 2 here`);
    }
    for (const id of ["cragpup", "pebblin", "gravelhorn", "mossmantle"]) {
      expect(forecast(aliveSave(id, t0).creature!, now).rows.filter((r) => r.id.startsWith("shell:")), id).toEqual([]);
    }
  });

  it("stops a shell row at the cells the secret needs: 45 minutes is 2 of 2 and nothing more to try, not 3 of 2", () => {
    const rows = forecast(young("sporeling", { water: 45, sky: 90 }), now).rows.filter((r) => r.id.startsWith("shell:"));
    expect(rows.map((r) => [r.value, r.pips, r.maxTaps])).toEqual([[2, 2, 0], [2, 2, 0]]);
    expect(forecast(young("sporeling", { water: 15 }), now).rows.find((r) => r.id === "shell:water")!.maxTaps).toBe(1);
    expect(rows.map((r) => r.note)).toEqual(["Enough: the secret needs 2 here", "Enough: the secret needs 2 here"]);
    expect(forecast(young("sporeling", { water: 29 }), now).rows.find((r) => r.id === "shell:water")!.note).toBe("14 of 15 awake minutes toward the next cell. The secret needs 2 here");
  });

  it("previews the secret when the taps give both shells, and keeps the ordinary adult for one", () => {
    const c = young("sporeling", {});
    expect(whatIf(c, now, { "shell:water": 2, "shell:sky": 2 }).leader).toBe("mossmantle");
    expect(whatIf(c, now, { "shell:water": 2, "shell:sky": 1 }).leader).toBe(planOf("land").adults["sporeling"]![0]);
    expect(whatIf(c, now, { "shell:water": 99, "shell:sky": 99 }).leader).toBe("mossmantle"); // cut back to the 2 cells a row can take
    expect(whatIf(young("sporeling", { water: 30, sky: 30 }), now, {}).leader).toBe("mossmantle");
    expect(forecast(young("sporeling", { water: 30, sky: 30 }), now).rows.find((r) => r.id === "shell:water")!.leads).toBe(true);
  });

  it("is not locked while the shells can still be earned in the awake minutes left, and locked when they cannot", () => {
    const open = forecast(withTime(young("sporeling", { water: 30, sky: 20 }), 10), now); // 10 more minutes needed, 11 counted as left
    expect(open.confidence!.kind).toBe("open");
    const locked = forecast(withTime(young("sporeling", { water: 30, sky: 14 }), 10), now); // 16 more minutes needed
    expect(locked.confidence!.kind).toBe("locked");
    const ordinary = forecast(withTime(young("cragpup", { water: 0, sky: 0 }), 10), now); // not an odd young: nothing to wait for
    expect(ordinary.confidence!.kind).toBe("locked");
  });

  it("says in the rules what an odd young can become, and the Still open line names the shells", () => {
    expect(forecast(young("sporeling", {}), now).rule.at(-1)).toBe(
      "With tier 1 care and 2 cells (30 awake minutes) in each of the other fields during this stage, it grows into the field's secret adult instead of tier 1.",
    );
    expect(forecast(young("cragpup", {}), now).rule).toHaveLength(3);
    expect(forecast(young("sporeling", {}), now).confidence!.text).toContain("cells, shells and mistakes can still change the outcome");
    expect(forecast(young("cragpup", {}), now).confidence!.text).toContain("cells and mistakes can still change the tier");
  });

  it("offers the secret, labelled Secret, as the rival of an odd young at tier 2 that has its shells", () => {
    const withShells = forecast(young("sporeling", { water: 30, sky: 30 }, { hunger: 4 }), now).rivals;
    expect(withShells.map((r) => [r.label, r.becomes]), "the tier 1 rival is the secret, and it is not called tier 1").toEqual([["Secret", "mossmantle"], ["Tier 3", "needlecap"]]);
    expect(withShells[0]!.text.startsWith("Secret (Mossmantle): ")).toBe(true);
    const noShells = forecast(young("sporeling", { water: 30 }, { hunger: 4 }), now).rivals;
    expect(noShells.map((r) => [r.label, r.becomes])).toEqual([["Tier 1", "hollowbloom"], ["Tier 3", "needlecap"]]);
  });
});

describe("saved games", () => {
  it("loads a creature that is a secret, and keeps its Book entry and its star", () => {
    const save = aliveSave("pearlbell", t0);
    save.book = ["blip", "pearlbell"];
    save.perfect = ["pearlbell"];
    const loaded = migrateSave(JSON.parse(JSON.stringify(save)))!;
    expect(loaded.creature!.formId).toBe("pearlbell");
    expect(loaded.book).toEqual(["blip", "pearlbell"]);
    expect(loaded.perfect).toEqual(["pearlbell"]);
  });

  it("still drops an id that is not a form from the star list, and tier 4 care names the tier 4 adult whatever the shell minutes are", () => {
    const save = aliveSave("sporeling", t0);
    save.perfect = ["pearlbell", "not-a-form", "constructor"];
    const loaded = migrateSave(JSON.parse(JSON.stringify(save)))!;
    expect(loaded.perfect).toEqual(["pearlbell"]);
    const hostile = young("sporeling", { water: 1e12, sky: 1e12 }, { hunger: 0, happy: 0, mistakes: 9 });
    expect(leadingForm(hostile)).toBe(planOf("land").adults["sporeling"]![3]); // tier 4 care wins whatever the minutes
    expect(openFieldIds).toHaveLength(3);
  });

  it("reads a hand-edited count (a string, a negative, null, NaN) without a crash, and only ever names a form of the plan", () => {
    const listed = new Set(Object.keys(forms));
    for (const bad of ["30", "abc", -5, null, Number.NaN, Number.POSITIVE_INFINITY] as unknown as number[]) {
      const c = young("sporeling", {});
      c.counters.fieldMinutes = { water: bad, sky: bad };
      expect(listed.has(leadingForm(c) as string), `${String(bad)}`).toBe(true);
      expect(() => forecast(c, t0), `${String(bad)}`).not.toThrow();
    }
    for (const bad of ["abc", -5, null, Number.NaN] as unknown as number[]) {
      const c = young("sporeling", {});
      c.counters.fieldMinutes = { water: bad, sky: bad };
      expect(hasShells(c), `${String(bad)} is no shell`).toBe(false);
    }
  });

  it("keeps a young's shell minutes in the saved game, and a copy left at home earns none", () => {
    const phone = aliveSave("sporeling", t0);
    goTo(phone, "water", t0);
    const tablet = JSON.parse(JSON.stringify(phone)) as typeof phone;
    tablet.creature!.place = "home"; // the idle device: its copy stays where it was, and only its clock moves
    simulateTo(phone, t0 + 30 * MINUTE);
    simulateTo(tablet, t0 + 30 * MINUTE);
    const back = (s: typeof phone): Creature => migrateSave(JSON.parse(JSON.stringify(s)))!.creature!;
    expect(back(phone).counters.fieldMinutes).toEqual({ water: 30 });
    expect(back(tablet).counters.fieldMinutes).toEqual({});
  });

  it("retires like any adult, and the gift colour of each secret is its literal in the table below", () => {
    // Literals counted from the first drawing of each form in src/data/forms/secret.ts (pixels with no see-through neighbour, face letters left out): Mossmantle's cream stalk (392 pixels,
    // ahead of the 329 of its green cap), Pearlbell's body (575), Dawnquill's body (491).
    const colours: Record<string, string> = { mossmantle: "#e8dcc0", pearlbell: "#3c8d9c", dawnquill: "#f6d4b8" };
    for (const [, , secret] of CASES) {
      const save = aliveSave(secret, t0);
      expect(retireCreature(save, t0), secret).toBe("retired");
      expect(formColour(secret), secret).toBe(colours[secret]);
    }
  });

  it("loads a young whose saved field minutes are {}, and it counts field minutes from then on", () => {
    // No migration is needed: the saved shape is the same. Every evolve resets the counters (sim.ts freshCounters) and origin/main counted a baby's minutes only, so a young saved by main has {}.
    // (A creature saved with no fieldMinutes key at all is not a shape any build wrote: makeCreature and every evolve set it.)
    const raw = JSON.parse(JSON.stringify(aliveSave("sporeling", t0)));
    expect(raw.creature.counters.fieldMinutes).toEqual({});
    const loaded = migrateSave(raw)!;
    expect(loaded.creature!.counters.fieldMinutes).toEqual({});
    expect(hasShells(loaded.creature!)).toBe(false);
    goTo(loaded, "water", t0);
    simulateTo(loaded, t0 + 30 * MINUTE);
    expect(loaded.creature!.counters.fieldMinutes).toEqual({ water: 30 });
  });
});
