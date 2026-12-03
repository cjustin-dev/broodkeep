// Builds the saved games the secret adults' contact sheet and browser checks start from (saves/secret-<scenario>-<mode>.json). It uses the repo's game rules (read-only) and writes plain
// JSON to $VERIFY_OUT/saves. Nothing is written to the repo. Run it with ./gen-saves-secret.sh, which bundles it first. The plan is docs/adult-a5-plan.md sections 5 and 8.
// A scenario is a state the rules can reach: a young with the care cells and the field minutes a played stage ends with, an adult that grew from it, the Book as the game fills it
// (lineageOf). The names are literals here (ids read from src/data/forms): sporeling is the Land's fourth young, hollowbloom its tier 1 adult, mossmantle its secret.
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bookIds, lineageOf } from "../../src/data/book";
import { isSecret } from "../../src/data/fields";
import { discover } from "../../src/game/book";
import { makeCreature } from "../../src/game/sim";
import { newSave } from "../../src/game/state";
import type { Creature, Save } from "../../src/game/state";
import type { FieldId, Place } from "../../src/game/types";

type Mode = "kid" | "adult";

// Game time for every save: 2026-11-22T15:00:00Z (daylight, awake), as the other generators have it.
const T = Date.UTC(2026, 10, 22, 15, 0, 0);
const MINUTE = 60_000;
const HOUR = 3_600_000;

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

// A young with tier 1 care so far (5 hunger cells, 5 happy cells, no mistake) and the given minutes in each field; its 48 hour stage ends `leftMinutes` minutes after T (default 40 hours: 8 hours of it are gone).
function young(mode: Mode, formId: string, minutes: Partial<Record<FieldId, number>>, opts: { place?: Place; leftMinutes?: number; hunger?: number; happy?: number } = {}): Save {
  return living(mode, formId, (c) => {
    c.stageStartedAt = T - (48 * 60 - (opts.leftMinutes ?? 40 * 60)) * MINUTE;
    c.place = opts.place ?? "home";
    c.pastMistakes = 0;
    Object.assign(c.counters, { hungerCells: opts.hunger ?? 5, happyCells: opts.happy ?? 5, careMistakes: 0, fieldMinutes: { ...minutes } });
  });
}

// An adult wearing a gift: its colour (the hue of the form it came from), gold for a Perfect life; `hat` puts the Stone Crown on it.
function worn(mode: Mode, formId: string, from: string | null, opts: { perfect?: boolean; hat?: boolean } = {}): Save {
  return living(mode, formId, (c, save) => {
    if (from) c.legacy = { kind: "tint", from, ...(opts.perfect ? { perfect: true } : {}) };
    if (opts.hat) {
      save.owned = ["hat-knit", "hat-acorn", "hat-fisher", "hat-crown"];
      save.hat = "hat-crown";
    }
  });
}

const scenarios: Record<string, (mode: Mode) => Save> = {
  // The Forecast: a Sporeling with nothing yet; one field done and the other not (10 minutes, "10 of 15"); both fields done (the leader is the secret); more than the 2 cells
  // (45 and 90 minutes); both fields done but a hunger cell short (tier 2); and a young that is not the fourth one (no shell rows).
  "odd-none": (mode) => young(mode, "sporeling", {}),
  "odd-one": (mode) => young(mode, "sporeling", { water: 30, sky: 10 }),
  "odd-both": (mode) => young(mode, "sporeling", { water: 30, sky: 30 }),
  "odd-over": (mode) => young(mode, "sporeling", { water: 45, sky: 90 }),
  "odd-tier2": (mode) => young(mode, "sporeling", { water: 30, sky: 30 }, { hunger: 4 }),
  "plain-young": (mode) => young(mode, "cragpup", { water: 30, sky: 30 }),
  // A Sporeling that grows up three minutes from now, in the Water: with 28 and 30 minutes it earns its second Water cell in two minutes (the secret), with 28 and 10 it never does.
  "grow-secret": (mode) => young(mode, "sporeling", { water: 28, sky: 30 }, { place: "water", leftMinutes: 3 }),
  "grow-ordinary": (mode) => young(mode, "sporeling", { water: 28, sky: 10 }, { place: "water", leftMinutes: 3 }),
  // The Book: a Pebblin (nothing of a secret known), the Sporeling raised (the hint under Mossmantle), Mossmantle raised with its star.
  "book-none": (mode) => living(mode, "pebblin"),
  "book-parent": (mode) => living(mode, "sporeling"),
  // ... the Sporeling, the Bellet and the Wisplet all raised (the three hints, the three recipes), and all 65 ordinary creatures raised (the count 65 of 68, the percent, the next line).
  "book-parents": (mode) => living(mode, "sporeling", (_c, save) => {
    for (const id of [...lineageOf("bellet"), ...lineageOf("wisplet")]) discover(save, id, T - 3 * HOUR);
  }),
  "book-all65": (mode) => living(mode, "gravelhorn", (_c, save) => {
    for (const id of bookIds().filter((formId) => !isSecret(formId))) discover(save, id, T - 3 * HOUR);
  }),
  "book-raised": (mode) => living(mode, "mossmantle", (c, save) => {
    c.pastMistakes = 0;
    save.perfect = ["mossmantle"];
  }),
  // The look in the room: each secret plain, in a gift colour from each of two forms (Honeyfuzz yellow, Murkfang teal), in gold (a Perfect life), and under the Stone Crown.
  ...Object.fromEntries(
    ["mossmantle", "pearlbell", "dawnquill"].flatMap((id) => [
      [`look-${id}-plain`, (mode: Mode) => worn(mode, id, null)],
      [`look-${id}-yellow`, (mode: Mode) => worn(mode, id, "honeyfuzz")],
      [`look-${id}-teal`, (mode: Mode) => worn(mode, id, "murkfang")],
      [`look-${id}-gold`, (mode: Mode) => worn(mode, id, "honeyfuzz", { perfect: true })],
      [`look-${id}-hat`, (mode: Mode) => worn(mode, id, null, { hat: true })],
    ]),
  ),
};

const outDir = join(process.env.VERIFY_OUT ?? join(tmpdir(), "broodkeep-verify"), "saves") + "/";
mkdirSync(outDir, { recursive: true });
for (const [name, build] of Object.entries(scenarios)) {
  for (const mode of ["kid", "adult"] as const) {
    writeFileSync(`${outDir}secret-${name}-${mode}.json`, JSON.stringify(build(mode), null, 2) + "\n");
  }
}
console.log(`wrote ${Object.keys(scenarios).length} scenarios, kid and adult`);
