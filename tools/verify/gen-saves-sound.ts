// Builds the saved games the sound pass's contact sheet and browser checks start from (saves/sound-<scenario>-<mode>.json). It uses the repo's game rules (read-only) to
// build each save and to prove, before it is written, that the rules really do what the scenario is for (a call starts, a creature dies, an egg hatches); it writes JSON
// to $VERIFY_OUT/saves and nothing to the repo. Run it with ./gen-saves-sound.sh, which bundles it first and sets TZ=UTC (bedtime reads the clock's hour).
// The plan is docs/adult-sound-plan.md (sections 5 and 8). A scenario is a state the rules can reach. The game time a scenario starts at is in the save itself
// (lastSimulatedAt): the browser script starts its fake clock there, reading it from the file.
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { forms } from "../../src/data/forms";
import { discover } from "../../src/game/book";
import { clean, feed, giveMedicine, tapEgg, toggleLights } from "../../src/game/actions";
import { makeCreature, simulateTo } from "../../src/game/sim";
import { newSave } from "../../src/game/state";
import type { Creature, Save } from "../../src/game/state";
import type { Stage } from "../../src/game/types";

type Mode = "kid" | "adult";

const MINUTE = 60_000;
const HOUR = 3_600_000;
// Game times (UTC; the browser window is in UTC too): daylight and awake, a minute or two before bedtime (20:00), asleep at night, and just before waking (07:00).
const DAY = Date.UTC(2026, 10, 22, 15, 0, 0);
const BEDTIME_SOON = Date.UTC(2026, 10, 22, 19, 58, 0);
const NIGHT = Date.UTC(2026, 10, 22, 22, 0, 0);
const WAKE_SOON = Date.UTC(2026, 10, 23, 6, 58, 0);

// The first form of each stage in the data (a name from the game's own lists, so the generator needs no id typed here).
const formOf = (stage: Stage): string => {
  const form = Object.values(forms).find((f) => f.stage === stage);
  if (!form) throw new Error(`no form of stage ${stage}`);
  return form.id;
};

// A living creature at home at `t`, awake and well. `set` changes it.
function living(mode: Mode, stage: Stage, t: number, set: (c: Creature, save: Save) => void = () => undefined): Save {
  const save = newSave(t, 1234);
  if (mode === "adult") save.settings.adultMode = true;
  const creature = makeCreature(formOf(stage), t - 3 * HOUR, save.egg!.pattern);
  Object.assign(creature.stats, { hunger: 80, happiness: 90, energy: 90, hygiene: 90, wellness: 90 });
  save.creature = creature;
  save.egg = null;
  save.phase = "alive";
  discover(save, creature.formId, t - 3 * HOUR);
  save.lastSimulatedAt = t;
  set(creature, save);
  return save;
}

// One need that is 0.05 above its calling line (tuning.calls) and falls under it in the first game minute: the rules, not this file, start the call.
const NEED = 25.05;

// What a care scenario is for, asked of the game's own actions on a copy of the save (after the two game minutes `prove` plays): the answer each action gives.
const asked = <T,>(after: Save, act: (copy: Save, now: number) => T): T => act(JSON.parse(JSON.stringify(after)) as Save, after.lastSimulatedAt);
const answers = (after: Save, wanted: Array<[string, string, string]>): string | null => {
  const said = wanted.map(([what, got, want]) => (got === want ? null : `${what} gives "${got}", wanted "${want}"`)).filter((x) => x !== null);
  return said.length === 0 ? null : said.join("; ");
};

// atStart: the proof must also hold for the saved game as the browser opens it (the care scenarios are used at once, with no game minute played).
type Scenario = { build: (mode: Mode) => Save; proof: (after: Save) => string | null; tap?: "tapped" | "hatched"; atStart?: true };
const calls = (kind: string) => (after: Save): string | null => (after.creature?.call === kind ? null : `call is ${after.creature?.call}, wanted ${kind}`);
const none = (): string | null => null;

const scenarios: Record<string, Scenario> = {
  // A creature of each stage, awake and well at home in daylight: the taps, the pet, the dev list and the Settings checks.
  "stage-baby": { build: (m) => living(m, "baby", DAY), proof: none },
  "stage-kid": { build: (m) => living(m, "kid", DAY), proof: none },
  "stage-young": { build: (m) => living(m, "young", DAY), proof: none },
  "stage-adult": { build: (m) => living(m, "adult", DAY), proof: none },
  // Full (food is refused), not sick (medicine is refused), not tired (the lights are refused), and a creature with dirt to clean and a sickness to cure.
  "stage-full": {
    build: (m) => living(m, "young", DAY, (c) => Object.assign(c.stats, { hunger: 100, energy: 100 })),
    proof: (after) =>
      answers(after, [
        ["food", asked(after, (s, now) => feed(s, "pellet", now)), "full"],
        ["medicine", asked(after, (s, now) => giveMedicine(s, now)), "not-sick"],
        ["the lights", asked(after, (s, now) => toggleLights(s, now)), "not-tired"],
      ]),
    atStart: true,
  },
  // Tired enough to nap (energy under 90, tuning.napBelowEnergy): the lights button puts it down.
  tired: {
    build: (m) => living(m, "young", DAY, (c) => { c.stats.energy = 50; }),
    proof: (after) => answers(after, [["the lights", asked(after, (s, now) => toggleLights(s, now)), "napping"]]),
    atStart: true,
  },
  "dirty-sick": {
    build: (m) => living(m, "young", DAY, (c) => {
      c.poop = 1;
      c.stats.hygiene = 60;
      c.sick = true;
      c.stats.wellness = 60;
    }),
    proof: (after) =>
      answers(after, [
        ["cleaning", asked(after, (s, now) => clean(s, now)), "cleaned"],
        ["medicine", asked(after, (s, now) => giveMedicine(s, now)), "cured"],
      ]),
    atStart: true,
  },
  // Each call starts within the two game minutes the proof plays (the browser check reads the first one: nothing at 30 s, the call by 70 s).
  "call-hungry": { build: (m) => living(m, "young", DAY, (c) => { c.stats.hunger = NEED; }), proof: calls("hungry") },
  "call-dirty": { build: (m) => living(m, "young", DAY, (c) => { c.stats.hygiene = NEED; }), proof: calls("dirty") },
  "call-sad": { build: (m) => living(m, "young", DAY, (c) => { c.stats.happiness = NEED; }), proof: calls("sad") },
  "call-sleepy": { build: (m) => living(m, "young", DAY, (c) => { c.stats.energy = 15.05; }), proof: calls("sleepy") },
  "call-sick": { build: (m) => living(m, "young", DAY, (c) => { c.sick = true; c.stats.wellness = 60; }), proof: calls("sick") },
  // Dies in the first game minute: wellness 0 for 479 minutes already, and the 480th ends it (tuning.deathAfterWellnessZeroMinutes).
  dying: {
    build: (m) => living(m, "young", DAY, (c) => {
      Object.assign(c.stats, { hunger: 0, wellness: 0 });
      c.wellnessZeroMinutes = 479;
    }),
    proof: (after) => (after.phase === "dead" ? null : `phase is ${after.phase}`),
  },
  // Bedtime in two minutes (20:00), and waking in two (07:00).
  "bedtime-soon": {
    build: (m) => living(m, "young", BEDTIME_SOON),
    proof: (after) => (after.creature?.sleep === "night" ? null : `sleep is ${after.creature?.sleep}`),
  },
  "wake-soon": {
    build: (m) => living(m, "young", WAKE_SOON, (c) => { c.sleep = "night"; c.stats.energy = 100; }),
    proof: (after) => (after.creature?.sleep === null ? null : `sleep is ${after.creature?.sleep}`),
  },
  // Asleep for the night, well in the middle of it: a poke or a pet shows nothing and must sound nothing.
  asleep: { build: (m) => living(m, "young", NIGHT, (c) => { c.sleep = "night"; }), proof: (after) => (after.creature?.sleep === "night" ? null : "woke") },
  // An egg that has waited 5 minutes (a tap does not hatch it), and one that one tap hatches (29.6 minutes waited, a tap takes 0.5 off: 30.1).
  "egg-fresh": {
    build: (m) => {
      const save = newSave(DAY, 1234);
      if (m === "adult") save.settings.adultMode = true;
      save.egg!.startedAt = DAY - 5 * MINUTE;
      return save;
    },
    proof: (after) => (after.phase === "egg" ? null : "hatched"),
    tap: "tapped",
  },
  "egg-ready": {
    build: (m) => {
      const save = newSave(DAY, 1234);
      if (m === "adult") save.settings.adultMode = true;
      save.egg!.startedAt = DAY - 29.6 * MINUTE;
      return save;
    },
    proof: (after) => (after.phase === "egg" ? null : "hatched by itself"), // a tap does the hatching: no game minute has passed here
    tap: "hatched",
  },
  // A young that grows up in three minutes (its 48 hour stage ends, with the care and field minutes the rules ask for).
  "evolve-soon": {
    build: (m) => living(m, "young", DAY, (c) => {
      c.stageStartedAt = DAY - (48 * 60 - 3) * MINUTE;
      c.pastMistakes = 0;
      Object.assign(c.counters, { hungerCells: 5, happyCells: 5, careMistakes: 0, fieldMinutes: { land: 30, water: 28, sky: 10 } });
    }),
    proof: (after) => (after.creature && forms[after.creature.formId]?.stage === "adult" ? null : `form is ${after.creature?.formId}`),
  },
};

// Proof: play the rules two game minutes (none for the egg that one tap must hatch, five for the evolve) on a copy, and ask what the scenario is for; a scenario with atStart (the care saves, used at once) is asked on the saved game as it opens too.
function prove(name: string, mode: Mode, s: Scenario): void {
  const copy: Save = JSON.parse(JSON.stringify(s.build(mode)));
  const to = copy.lastSimulatedAt + (name === "egg-ready" ? 0 : name === "evolve-soon" ? 5 : 2) * MINUTE;
  simulateTo(copy, to);
  let why = s.proof(copy);
  if (!why && s.atStart) why = s.proof(JSON.parse(JSON.stringify(s.build(mode))) as Save);
  if (!why && s.tap) {
    const result = tapEgg(copy, copy.lastSimulatedAt);
    if (result !== s.tap) why = `a tap on the egg gives ${result}, wanted ${s.tap}`;
  }
  if (why) throw new Error(`scenario ${name} (${mode}) does not do what it is for: ${why}`);
}

const outDir = join(process.env.VERIFY_OUT ?? join(tmpdir(), "broodkeep-verify"), "saves") + "/";
mkdirSync(outDir, { recursive: true });
for (const [name, scenario] of Object.entries(scenarios)) {
  for (const mode of ["kid", "adult"] as const) {
    prove(name, mode, scenario);
    writeFileSync(`${outDir}sound-${name}-${mode}.json`, JSON.stringify(scenario.build(mode), null, 2) + "\n");
  }
}
console.log(`wrote ${Object.keys(scenarios).length} scenarios, kid and adult`);
