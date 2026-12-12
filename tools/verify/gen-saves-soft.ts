// Builds the saved games the Soft Mode browser checks start from (docs/soften-plan.md sections 4 to 6): saves/soft-<scenario>-<mode>-<on|off>.json, the
// kid and adult mode of each scenario with Soft Mode switched on and off. It uses the repo's game rules (read-only) to build each save and to prove, before it is written,
// that the rules really do what the scenario is for (a creature dies, in a bed that was moved); it writes JSON to $VERIFY_OUT/saves and nothing to the repo.
// Run it with ./gen-saves-soft.sh, which bundles it first and sets TZ=UTC (bedtime reads the clock's hour; the browser window is in UTC). The game time a scenario starts at is in
// the save itself (lastSimulatedAt): the browser script starts its fake clock there.
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { layoutOfSave } from "../../src/art/homeLayout";
import { bookIds, lineageOf } from "../../src/data/book";
import { fieldOfForm, openFieldIds, planOf } from "../../src/data/fields";
import { forms } from "../../src/data/forms";
import { isMeetable } from "../../src/data/kin";
import { discover } from "../../src/game/book";
import { secretHidden } from "../../src/game/recipes";
import { beginFight } from "../../src/game/combat/fight";
import { makeCreature, simulateTo } from "../../src/game/sim";
import { newSave } from "../../src/game/state";
import type { Creature, Save } from "../../src/game/state";
import { isUntouched } from "../../src/sync/sync";

type Mode = "kid" | "adult";

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY_MS = 24 * HOUR;
// The game time every scenario starts at (UTC): daylight, so no night overlay changes a colour the browser checks count.
const DAY = Date.UTC(2026, 10, 22, 15, 0, 0);

// An adult with a red iris, a nickname (Sooty), a soft amber iris and no custom mouths: the creature of every scenario. Read from the data so a renamed id fails here, loudly.
const ID = "sootsnarl";
if (!forms[ID] || forms[ID]!.stage !== "adult") throw new Error(`${ID} is not an adult form`);

// A living creature at home at `t`, awake and well, with its line in the Book. `set` changes it.
function living(mode: Mode, soft: boolean, t: number, set: (c: Creature, save: Save) => void = () => undefined): Save {
  const save = newSave(t, 1234);
  if (mode === "adult") save.settings.adultMode = true;
  if (soft) save.settings.softMode = true;
  const creature = makeCreature(ID, t - 3 * HOUR, save.egg!.pattern);
  Object.assign(creature.stats, { hunger: 80, happiness: 90, energy: 90, hygiene: 90, wellness: 90 });
  save.creature = creature;
  save.egg = null;
  save.phase = "alive";
  for (const id of lineageOf(ID)) discover(save, id, t - 3 * HOUR);
  save.lastSimulatedAt = t;
  set(creature, save);
  return save;
}

// One that runs out of care in the first game minute: wellness at 0 for 479 minutes already, and the 480th ends it (tuning.deathAfterWellnessZeroMinutes). The rules play two
// game minutes, so the saved game is a dead creature as the game itself leaves it.
function dead(mode: Mode, soft: boolean, set: (c: Creature, save: Save) => void = () => undefined): Save {
  const save = living(mode, soft, DAY, (c, s) => {
    Object.assign(c.stats, { hunger: 0, wellness: 0 });
    c.wellnessZeroMinutes = 479;
    set(c, s);
  });
  simulateTo(save, DAY + 2 * MINUTE);
  return save;
}

// The bed moved two tiles right and two down: the rules in art/homeLayout.ts keep it (proven below), and it is no longer where the starter layout has it.
const MOVED_BED = { col: 3, row: 3 };
const moveBed = (_c: Creature, save: Save): void => {
  save.home = { pieces: { bed: MOVED_BED } };
};
// The Book with every form raised that the checks look at, and a retired life of the creature's form (its picture is a Book picture of its own).
function withBook(save: Save): Save {
  save.book = bookIds();
  save.retired = [{ formId: ID, bornAt: DAY - 9 * DAY_MS, retiredAt: DAY - 6 * DAY_MS }];
  return save;
}

// The wild creature the Arena scenario meets: another adult with a red iris (its own is #e83a2a, src/data/forms/sky.ts), so a flipped switch is seen on both fighters.
const FOE_ID = "spitewing";
if (!forms[FOE_ID] || forms[FOE_ID]!.stage !== "adult") throw new Error(`${FOE_ID} is not an adult form`);
// The wild creature is drawn from the game's random state when the fight begins (fight.ts beginFight); a state is searched for that draws the foe above, and the proof plays the draw again.
const foeOf = (save: Save): string => beginFight(JSON.parse(JSON.stringify(save)) as Save, JSON.parse(JSON.stringify(save.creature)) as Creature, DAY).foe.formId;
function foeState(): number {
  for (let state = 1; state < 20_000; state++) {
    const save = living("adult", false, DAY);
    save.rngState = state;
    if (foeOf(save) === FOE_ID) return state;
  }
  throw new Error(`no random state in 20,000 draws ${FOE_ID} as the wild creature`);
}
const FOE_STATE = foeState();

// Befriending (docs/befriend-plan.md section 4): the forms a player has only met. The first open field that is not the creature's own: its kid and its fourth young (the secret adult's
// parent) and the wild creature above, none of them in the Book, which holds only the creature's own line (`living` raises it). The secret adult of that field must stay hidden from
// the Book's recipe even though its parent is met: the proof says so.
const OTHER_FIELD = openFieldIds.find((f) => f !== fieldOfForm(ID))!;
const OTHER_SECRET = planOf(OTHER_FIELD).secret;
const META = [planOf(OTHER_FIELD).kid, planOf(OTHER_FIELD).youngOther, FOE_ID];

interface Scenario {
  build: (mode: Mode, soft: boolean) => Save;
  proof: (save: Save) => string | null;
}
const scenarios: Record<string, Scenario> = {
  // Awake at home, with the whole Book and a retired life: the pictures of every screen.
  living: {
    build: (m, s) => withBook(living(m, s, DAY)),
    proof: (save) => (save.phase === "alive" && save.creature?.formId === ID ? null : `phase is ${save.phase}`),
  },
  // Ran out of care: hunger at 0, so the cause is hunger.
  "dead-home": {
    build: (m, s) => dead(m, s),
    proof: (save) => (save.phase === "dead" && save.death?.cause === "hunger" ? null : `phase ${save.phase}, death ${JSON.stringify(save.death)}`),
  },
  // Awake at home, and the first wild creature it meets is the foe above (a tap on Fight starts it).
  arena: {
    build: (m, s) => {
      const save = living(m, s, DAY);
      save.rngState = FOE_STATE;
      return save;
    },
    proof: (save) => (foeOf(save) === FOE_ID ? null : `the wild creature is ${foeOf(save)}`),
  },
  // Awake at home, ready for a visit (a tap on Arena, then on Visit): the creature is an adult of the Sky field, so its tray holds all five foods.
  visit: {
    build: (m, s) => living(m, s, DAY),
    proof: (save) => (save.phase === "alive" && save.creature?.formId === ID && save.met.length === 0 ? null : `phase ${save.phase}, met ${JSON.stringify(save.met)}`),
  },
  // The same, with forms the player has only met (see META above): the Book shows them with Soft Mode on and as dark shapes with it off.
  "visit-book": {
    build: (m, s) => {
      const save = living(m, s, DAY);
      save.met = [...META];
      return save;
    },
    proof: (save) => {
      if (!META.every((id) => isMeetable(id) && !save.book.includes(id) && save.met.includes(id))) return `met ${JSON.stringify(save.met)}, book ${JSON.stringify(save.book)}`;
      return secretHidden(OTHER_SECRET, new Set(save.book)) ? null : `the secret ${OTHER_SECRET} is not hidden`;
    },
  },
  // A new egg nobody has done anything with (the sync's own test of that, `isUntouched`): the game a signed-in device must not send over the account's.
  egg: {
    build: (m, s) => {
      const save = newSave(DAY, 1234);
      if (m === "adult") save.settings.adultMode = true;
      if (s) save.settings.softMode = true;
      return save;
    },
    proof: (save) => (isUntouched(save) ? null : "the egg is not an untouched one (sync.ts isUntouched)"),
  },
  // Dead and sick: the cause is sickness (hunger above 0), and `sick` stays true on the dead creature.
  "dead-sick": {
    build: (m, s) =>
      dead(m, s, (c) => {
        c.stats.hunger = 40;
        c.sick = true;
      }),
    proof: (save) => (save.phase === "dead" && save.death?.cause === "sickness" && save.creature?.sick === true ? null : `phase ${save.phase}, death ${JSON.stringify(save.death)}, sick ${save.creature?.sick}`),
  },
  // Died on a job: the job stays in the save.
  "dead-job": {
    build: (m, s) =>
      dead(m, s, (c) => {
        c.job = { spot: "meadow", startedAt: DAY - 10 * MINUTE, endsAt: DAY + 6 * HOUR };
      }),
    proof: (save) => (save.phase === "dead" && save.creature?.job !== null && save.creature?.job !== undefined ? null : `phase ${save.phase}, job ${JSON.stringify(save.creature?.job)}`),
  },
  // Wearing the crown when it ran out of care (a hat is drawn on an asleep creature, not on a grave).
  "dead-hat": {
    build: (m, s) =>
      dead(m, s, (_c, save) => {
        save.owned = ["hat-knit", "hat-acorn", "hat-fisher", "hat-crown"];
        save.hat = "hat-crown";
      }),
    proof: (save) => (save.phase === "dead" && save.hat === "hat-crown" ? null : `phase ${save.phase}, hat ${save.hat}`),
  },
  // The bed moved in Decorate mode, then it ran out of care.
  "dead-bed-moved": {
    build: (m, s) => dead(m, s, moveBed),
    proof: (save) => {
      const bed = layoutOfSave(save).bed;
      return save.phase === "dead" && bed?.col === MOVED_BED.col && bed?.row === MOVED_BED.row ? null : `phase ${save.phase}, bed ${JSON.stringify(bed)}`;
    },
  },
};

const outDir = join(process.env.VERIFY_OUT ?? join(tmpdir(), "broodkeep-verify"), "saves") + "/";
mkdirSync(outDir, { recursive: true });
let written = 0;
for (const [name, scenario] of Object.entries(scenarios)) {
  for (const mode of ["kid", "adult"] as const) {
    for (const soft of [false, true]) {
      const save = scenario.build(mode, soft);
      const why = scenario.proof(JSON.parse(JSON.stringify(save)) as Save);
      if (why) throw new Error(`scenario ${name} (${mode}, soft ${soft}) does not do what it is for: ${why}`);
      // Soft Mode is saved only when it is on: a save with it off is a save from before the switch existed.
      if (soft !== (save.settings.softMode === true)) throw new Error(`scenario ${name} (${mode}, soft ${soft}) has softMode ${save.settings.softMode}`);
      writeFileSync(`${outDir}soft-${name}-${mode}-${soft ? "on" : "off"}.json`, JSON.stringify(save, null, 2) + "\n");
      written++;
    }
  }
}
console.log(`wrote ${written} saves (${Object.keys(scenarios).length} scenarios, kid and adult, soft on and off)`);
