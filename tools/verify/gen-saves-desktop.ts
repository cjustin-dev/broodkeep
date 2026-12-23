// Builds the saved games the desktop browser checks start from (saves/desk-<scenario>.json). It uses the repo's game rules (read-only) and
// writes plain JSON to $VERIFY_OUT/saves. Nothing is written to the repo. Run it with ./gen-saves-desktop.sh, which bundles this file first.
// Every save is an Adult Mode save (settings.adultMode) except kid-home, which has no such key (Kid Mode).
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { forms } from "../../src/data/forms";
import { spots } from "../../src/data/habitat";
import { discover } from "../../src/game/book";
import { makeCreature } from "../../src/game/sim";
import { newSave } from "../../src/game/state";
import type { CallKind, Creature, Save } from "../../src/game/state";

// Game time for every save: 2026-11-22T15:00:00Z (the checker freezes the page's clock there). The creatures hatched on 2026-11-12T10:00:00Z.
const T = Date.UTC(2026, 10, 22, 15, 0, 0);
const BORN = Date.UTC(2026, 10, 12, 10, 0, 0);
const MINUTE = 60_000;
const HOUR = 3_600_000;

const ADULT = "gravelhorn"; // src/data/forms/land.ts: stage "adult"
const YOUNG = "cragpup"; // stage "young"

// The adult form with the longest name (the first of them in id order when two tie): the header's name has to fit its column.
const longest = Object.values(forms)
  .filter((f) => f.stage === "adult")
  .sort((a, b) => b.name.length - a.name.length || a.id.localeCompare(b.id))[0]!;

// A living creature at home at T, well fed and rested; `kind` is Adult Mode or Kid Mode.
function living(kind: "adult" | "kid", formId: string, change?: (c: Creature) => void): Save {
  const save = newSave(T, 1234);
  if (kind === "adult") save.settings.adultMode = true;
  const creature = makeCreature(formId, BORN, save.egg!.pattern);
  creature.stageStartedAt = BORN;
  Object.assign(creature.stats, { hunger: 70, happiness: 90, energy: 90, hygiene: 90, wellness: 90 });
  change?.(creature);
  save.creature = creature;
  save.egg = null;
  save.phase = "alive";
  discover(save, formId, BORN);
  save.lastSimulatedAt = T;
  return save;
}

// `kept` entries in the care log, three hours apart, the newest at 12:00 pm (T - 3 h), and `total` care mistakes counted.
const mistakes = (kept: number, total: number) => (c: Creature) => {
  const calls: CallKind[] = ["hungry", "sad", "dirty", "sick", "sleepy", "hungry", "dirty", "sad"];
  c.counters.careMistakes = total;
  c.counters.mistakeLog = Array.from({ length: kept }, (_, i) => ({ at: T - (kept - i) * 3 * HOUR, call: calls[i]! }));
};

const scenarios: Record<string, () => Save> = {
  log0: () => living("adult", ADULT),
  log3: () => living("adult", ADULT, mistakes(3, 3)),
  log8: () => living("adult", ADULT, mistakes(8, 8)), // exactly the cap (tuning.calls.mistakeLogMax is 8)
  log11: () => living("adult", ADULT, mistakes(8, 11)), // eleven counted, eight kept: "3 earlier ones are not listed."
  longname: () => living("adult", longest.id, mistakes(8, 11)),
  egg: () => {
    const save = newSave(T, 1234);
    save.settings.adultMode = true;
    return save;
  },
  young: () => living("adult", YOUNG),
  dead: () => {
    const save = living("adult", ADULT);
    save.phase = "dead";
    save.death = { at: T - HOUR, cause: "neglect" };
    return save;
  },
  away: () =>
    living("adult", ADULT, (c) => {
      c.job = { spot: "rocks", startedAt: T - 4 * MINUTE, endsAt: T + 4 * MINUTE }; // half way (the habitat saves' away-rocks)
      c.stats.energy -= spots.rocks.energyCost;
    }),
  "kid-home": () => living("kid", ADULT),
};

const outDir = join(process.env.VERIFY_OUT ?? join(tmpdir(), "broodkeep-verify"), "saves") + "/";
mkdirSync(outDir, { recursive: true });
for (const [name, build] of Object.entries(scenarios)) {
  const save = build();
  const file = `${outDir}desk-${name}.json`;
  writeFileSync(file, JSON.stringify(save, null, 2) + "\n");
  const c = save.creature;
  console.log(`wrote ${file} phase=${save.phase} creature=${c?.formId ?? "null"} adultMode=${save.settings.adultMode === true} mistakes=${c?.counters.careMistakes ?? "-"}`);
}
