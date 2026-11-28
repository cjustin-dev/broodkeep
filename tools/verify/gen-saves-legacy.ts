// Builds the saved games the Legacy contact sheet and browser checks start from (saves/legacy-<scenario>-<mode>.json). It uses the repo's game rules (read-only) and writes plain
// JSON to $VERIFY_OUT/saves. Nothing is written to the repo. Run it with ./gen-saves-legacy.sh, which bundles it first. The plan is docs/adult-a4-plan.md section 18.
// A waiting gift is made the way the game makes it: a grown creature retires in Adult Mode and the egg hatches (retireCreature, forceHatch). Only the "old record" scenario edits a record by hand.
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bookIds, lineageOf } from "../../src/data/book";
import { getForm } from "../../src/data/forms";
import { retireCreature } from "../../src/game/actions";
import { discover } from "../../src/game/book";
import { forceHatch } from "../../src/game/dev";
import { makeCreature } from "../../src/game/sim";
import { newSave } from "../../src/game/state";
import type { Creature, Legacy, Save } from "../../src/game/state";
import type { CombatStat } from "../../src/game/types";

type Mode = "kid" | "adult";

// Game time for every save: 2026-11-22T15:00:00Z (daylight, awake), as the other generators have it.
const T = Date.UTC(2026, 10, 22, 15, 0, 0);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// The forms the scenarios use (ids read from src/data/forms: blip a baby, pebblin a kid, scorchlet a young, the rest adults).
const BABY = "blip";
const KID = "pebblin";
const YOUNG = "scorchlet";
const ADULT = "hollowbloom";
const YELLOW = "honeyfuzz";
const TEAL = "murkfang";

// A living creature of the form at home at T, awake and well, in the Book with its line. `set` changes it before the Book is filled.
function living(mode: Mode, formId: string, set: (c: Creature, save: Save) => void = () => undefined): Save {
  const save = newSave(T, 1234);
  if (mode === "adult") save.settings.adultMode = true;
  const creature = makeCreature(formId, T - 3 * HOUR, save.egg!.pattern);
  Object.assign(creature.stats, { hunger: 80, happiness: 90, energy: 90, hygiene: 90, wellness: 90 });
  save.creature = creature;
  save.egg = null;
  save.phase = "alive";
  for (const id of lineageOf(formId)) discover(save, id, T - 3 * HOUR);
  save.lastSimulatedAt = T;
  set(creature, save);
  return save;
}

// A grown creature that retires in Adult Mode, and the baby that hatches after it: a gift waits for the baby.
function afterRetire(formId: string, set: (c: Creature) => void, mode: Mode = "adult"): Save {
  const save = living("adult", formId, (c) => set(c));
  if (retireCreature(save, T) !== "retired") throw new Error(`${formId} would not retire`);
  forceHatch(save, BABY, T);
  save.lastSimulatedAt = T;
  if (mode === "kid") save.settings.adultMode = false;
  return save;
}

const worn = (mode: Mode, formId: string, legacy: Legacy, set: (c: Creature, save: Save) => void = () => undefined): Save =>
  living(mode, formId, (c, save) => {
    c.legacy = legacy;
    set(c, save);
  });

const scenarios: Record<string, (mode: Mode) => Save> = {
  // The card: a life that earned all three gifts (Strength 14 and a Bond level 3), one that earned the colour only, a Perfect life (gold) with a Vitality 8 and Bond level 3, and a
  // waiting record from before the fields existed (no best, no bond).
  "card-all": (mode) => afterRetire(YELLOW, (c) => {
    c.trained = { str: 14, spd: 6 };
    c.bond = { xp: 1000, chain: 0, at: 0 };
  }, mode),
  "card-colour": (mode) => afterRetire(TEAL, () => undefined, mode),
  "card-gold": (mode) => afterRetire(ADULT, (c) => {
    c.perfect = true;
    c.trained = { vit: 8 };
    c.bond = { xp: 800, chain: 0, at: 0 };
  }, mode),
  "card-old": (mode) => {
    const save = afterRetire(YELLOW, () => undefined, mode);
    for (const life of save.retired) {
      delete life.best;
      delete life.bond;
    }
    return save;
  },
  // A grown-up that has not been given its gift yet (the player put the card off): the Book has the button and the retire card has both extra lines.
  "adult-waiting": (mode) =>
    living(mode, ADULT, (_c, save) => {
      save.retired = [{ formId: YELLOW, bornAt: T - 12 * DAY, retiredAt: T - 9 * DAY, waiting: true, best: { stat: "str", points: 14 }, bond: 3 }];
      discover(save, YELLOW, T - 9 * DAY);
    }),
  // A gift waits for a baby that wears a crown: the plain picture with the hat is drawn first, then the colour is passed on.
  "card-hat": (mode) => {
    const save = afterRetire(YELLOW, () => undefined, mode);
    save.owned = ["hat-knit", "hat-acorn", "hat-fisher", "hat-crown"];
    save.hat = "hat-crown";
    return save;
  },
  // A gift waits and a welcome-back card waits too: the haul card shows first.
  "card-haul": (mode) => {
    const save = afterRetire(YELLOW, () => undefined, mode);
    save.hauls = [{ spot: "meadow", at: T - HOUR, coins: 3, material: "fiber", amount: 1 }];
    return save;
  },
  // A save from before this slice: completed lives with the four old fields only (one Perfect), no gift anywhere, a plain adult.
  "pre-a45": (mode) =>
    living(mode, ADULT, (_c, save) => {
      save.retired = [
        { formId: YELLOW, bornAt: T - 30 * DAY, retiredAt: T - 27 * DAY },
        { formId: TEAL, bornAt: T - 26 * DAY, retiredAt: T - 22 * DAY, perfect: true },
      ];
      discover(save, YELLOW, T - 27 * DAY);
      discover(save, TEAL, T - 22 * DAY);
    }),
  // The creature wearing a gift: the colour on a baby, a kid, a young, an adult and an adult in gold; a hat on a coloured adult; sick, asleep; the strength and the toy (the Book's line).
  "worn-baby": (mode) => worn(mode, BABY, { kind: "tint", from: TEAL }),
  "worn-kid": (mode) => worn(mode, KID, { kind: "tint", from: YELLOW }),
  "worn-young": (mode) => worn(mode, YOUNG, { kind: "tint", from: TEAL }),
  "worn-adult": (mode) => worn(mode, ADULT, { kind: "tint", from: YELLOW }),
  "worn-gold": (mode) => worn(mode, ADULT, { kind: "tint", from: YELLOW, perfect: true }),
  "worn-hat": (mode) => worn(mode, TEAL, { kind: "tint", from: YELLOW }, (_c, save) => {
    save.owned = ["hat-knit", "hat-acorn", "hat-fisher", "hat-crown"];
    save.hat = "hat-crown";
  }),
  "worn-sick": (mode) => worn(mode, ADULT, { kind: "tint", from: TEAL }, (c) => (c.sick = true)),
  "worn-asleep": (mode) => worn(mode, ADULT, { kind: "tint", from: TEAL }, (c) => (c.sleep = "night")),
  "worn-stat": (mode) => worn(mode, ADULT, { kind: "stat", from: YELLOW, stat: "str" as CombatStat }),
  "worn-toy": (mode) => worn(mode, ADULT, { kind: "toy", from: YELLOW }, (c) => (c.bond = { xp: 300, chain: 0, at: 0 })),
  // Completed lives with their receipts: a colour, a gold colour (a Perfect life), a strength, a toy, none passed, a gift still waiting, and a form this version does not know.
  lives: (mode) =>
    living(mode, ADULT, (_c, save) => {
      save.book = bookIds();
      save.retired = [
        { formId: YELLOW, bornAt: T - 30 * DAY, retiredAt: T - 27 * DAY, passed: "tint", best: { stat: "str", points: 14 }, bond: 3 },
        { formId: TEAL, bornAt: T - 26 * DAY, retiredAt: T - 22 * DAY, perfect: true, passed: "tint", bond: 2 },
        { formId: ADULT, bornAt: T - 21 * DAY, retiredAt: T - 17 * DAY, passed: "stat", best: { stat: "vit", points: 9 }, bond: 1 },
        { formId: YELLOW, bornAt: T - 16 * DAY, retiredAt: T - 12 * DAY, passed: "toy", bond: 4 },
        { formId: TEAL, bornAt: T - 11 * DAY, retiredAt: T - 8 * DAY },
        { formId: "constructor", bornAt: T - 7 * DAY, retiredAt: T - 5 * DAY, passed: "tint" },
        { formId: YELLOW, bornAt: T - 4 * DAY, retiredAt: T - 2 * DAY, waiting: true, best: { stat: "spd", points: 6 }, bond: 3 },
      ];
    }),
};

const outDir = join(process.env.VERIFY_OUT ?? join(tmpdir(), "broodkeep-verify"), "saves") + "/";
mkdirSync(outDir, { recursive: true });
for (const [name, build] of Object.entries(scenarios)) {
  for (const mode of ["kid", "adult"] as const) {
    writeFileSync(`${outDir}legacy-${name}-${mode}.json`, JSON.stringify(build(mode), null, 2) + "\n");
  }
  console.log(`wrote legacy-${name}-kid.json and legacy-${name}-adult.json`);
}
// The names of the forms the scenarios use, from the repo's own data: a check that looks for a name reads it from here, not from the page.
writeFileSync(`${outDir}legacy-names.json`, JSON.stringify({ baby: getForm(BABY).name, kid: getForm(KID).name, young: getForm(YOUNG).name, adult: getForm(ADULT).name, yellow: getForm(YELLOW).name, teal: getForm(TEAL).name }) + "\n");
console.log("wrote legacy-names.json");
