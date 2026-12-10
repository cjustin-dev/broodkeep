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
import { clean, feed, giveMedicine, startFight, tapEgg, toggleLights } from "../../src/game/actions";
import { playRound } from "../../src/game/combat/battle";
import type { BattleAction, BattleEvent } from "../../src/game/combat/battle";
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
function living(mode: Mode, stage: Stage, t: number, set: (c: Creature, save: Save) => void = () => undefined, seed = 1234): Save {
  const save = newSave(t, seed);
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

// ---------- the arena (docs/adult-sound-plan.md section 16.5, edges 1 to 8) ----------
// A fight the browser check plays round by round. The battle is seeded by the save (rngState), so the same save and the same choices give the same blows every time: the generator searches the
// first seed whose scripted rounds show every kind of blow the check is for, plays that fight with the game's own battle rules, and writes what the arena must sound as sound-arena-expect.json:
// for each round the choice, the tap's offset from the ring meeting the circle (null: no tap; a Kid fight has no pad), and the cues with their seconds from the start of the round. The cue of a
// blow and the times are written here again, from the event's own fields and the numbers of art/arena.ts FX (the calm 0.4, the strike 0.5, the hit 0.2) and the plan (the end phrase 0.25 s
// after the knock-out blow); nothing is read from src/audio. The pad's cue is at 0 s (it sounds as the round starts), and the cues of a round are in time order.
type Round = { choice: BattleAction; offset: number | null };
// Adult Mode's pad: a Perfect guard (offset 0), Perfect, Good (+120), Early (-200) and a special; then plain attacks with no tap, until the fight is over.
const ADULT_SCRIPT: Round[] = [{ choice: "guard", offset: 0 }, { choice: "attack", offset: 0 }, { choice: "attack", offset: 120 }, { choice: "attack", offset: -200 }, { choice: "special", offset: 0 }];
const KID_SCRIPT: Round[] = [{ choice: "attack", offset: null }, { choice: "guard", offset: null }, { choice: "attack", offset: null }, { choice: "special", offset: null }];
const GRADES = [[80, "perfect"], [160, "good"]] as const; // the pad's windows (data/rhythm.ts timingWindows), written out here
const gradeOf = (offset: number | null): "perfect" | "good" | "normal" => (offset === null ? "normal" : (GRADES.find(([limit]) => Math.abs(offset) <= limit)?.[1] ?? "normal"));

type ExpectedCue = { id: string; at: number };
type ExpectedRound = { choice: BattleAction; offset: number | null; cues: ExpectedCue[] };
const round3 = (x: number): number => Math.round(x * 1000) / 1000;
function cuesOfRound(events: BattleEvent[], over: "won" | "lost" | null, pad: string | null): ExpectedCue[] {
  const cues: ExpectedCue[] = pad ? [{ id: pad, at: 0 }] : [];
  const up = events.filter((e) => e.kind === "guard" || e.kind === "sulk");
  for (const e of up) cues.push({ id: e.kind, at: 0 });
  let start = up.length > 0 ? 0.4 : 0; // the blows wait for a guard or a sulk to go up
  for (const e of events.filter((x) => x.kind === "attack" || x.kind === "special")) {
    if (e.kind === "special") cues.push({ id: "special", at: start });
    const id = e.parried ? "parry" : e.actor === "foe" ? "ouch" : e.crit ? "crit" : "hit";
    cues.push({ id, at: start + 0.2 });
    if (e.ko && over) cues.push({ id: over === "won" ? "win" : "lose", at: start + 0.2 + 0.25 });
    start += 0.5;
  }
  return cues.map((c) => ({ id: c.id, at: round3(c.at) })).sort((a, b) => a.at - b.at);
}

// The word the pad says after a round that sounds as a cue (game/combat/timing.ts): "Perfect <action>" (a guard only when it parried) and "Good <action>".
const padCueOf = (choice: BattleAction, grade: string, parried: boolean): string | null =>
  grade === "perfect" ? (choice === "guard" && !parried ? null : "perfect") : grade === "good" ? "good" : null;

function playFight(mode: Mode, seed: number): { save: Save; rounds: ExpectedRound[]; seen: Set<string> } | null {
  const save = living(mode, "adult", DAY, (c) => { c.stats.discipline = 100; }, seed); // never sulks
  const copy = JSON.parse(JSON.stringify(save)) as Save;
  const started = startFight(copy, DAY);
  if (started.status !== "started") throw new Error(`the fight did not start: ${started.status}`);
  const b = started.battle;
  const script = mode === "adult" ? ADULT_SCRIPT : KID_SCRIPT;
  const rounds: ExpectedRound[] = [];
  const seen = new Set<string>();
  for (let i = 0; !b.over && i < 40; i++) {
    const wanted = script[i] ?? { choice: "attack" as const, offset: null };
    const choice = wanted.choice === "special" && b.me.meter < 3 ? "attack" : wanted.choice; // the Special button waits for a full meter (combatTuning.meterMax)
    const offset = mode === "adult" ? wanted.offset : null;
    playRound(b, choice, undefined, mode === "adult" ? gradeOf(offset) : "normal");
    const parried = b.events.some((e) => e.parried);
    const pad = mode === "adult" ? padCueOf(choice, gradeOf(offset), parried) : null;
    const cues = cuesOfRound(b.events, b.over, pad);
    cues.forEach((c) => seen.add(c.id));
    rounds.push({ choice, offset, cues });
  }
  return b.over ? { save, rounds, seen } : null;
}
// What the check is for: a guard, a parried blow, a crit, a plain hit, the foe's blow, a special and the end phrase (Kid Mode has no pad, so no parry).
const NEEDED: Record<Mode, string[]> = { adult: ["guard", "parry", "crit", "hit", "ouch", "special", "win", "perfect", "good"], kid: ["guard", "hit", "ouch", "special", "win"] };
const fights: Partial<Record<Mode, ReturnType<typeof playFight>>> = {};
function fightFor(mode: Mode): NonNullable<ReturnType<typeof playFight>> {
  const known = fights[mode];
  if (known) return known;
  for (let seed = 1; seed <= 5000; seed++) {
    const played = playFight(mode, seed);
    if (played && NEEDED[mode].every((id) => played.seen.has(id))) return (fights[mode] = played) as NonNullable<ReturnType<typeof playFight>>;
  }
  throw new Error(`no seed up to 5000 gives a ${mode} fight with ${NEEDED[mode].join(", ")}`);
}

const bondNear = (m: Mode, xp: number): Save => {
  const save = living(m, "adult", DAY, (c) => { c.bond = { xp, chain: 0, at: 0 }; });
  if (save.creature?.formId !== "gravelhorn") throw new Error(`the first adult form is ${save.creature?.formId}: the initiative draws below are worked out for gravelhorn`);
  return save;
};
const bondProof = (xp: number) => (after: Save): string | null => (after.creature?.bond?.xp === xp ? null : `Bond XP is ${after.creature?.bond?.xp}, wanted ${xp}`);

const scenarios: Record<string, Scenario> = {
  // A fight to play through the arena (the seed is the one fightFor found); the proof is in fightFor.
  fight: { build: (m) => fightFor(m).save, proof: none },
  // A Bond level one thing away (the browser check `extras`, `extras-init`; data/tuning.ts bond.levelAt: level 2 at 300 XP): a pet earns 1, a tickle 3, a toss 2, a craving answered 8. The initiative
  // checks draw Gravelhorn's offers (its weights at Bond level 1), so the form is asserted.
  "bond-pet": { build: (m) => bondNear(m, 299), proof: bondProof(299), atStart: true },
  "bond-tickle": { build: (m) => bondNear(m, 297), proof: bondProof(297), atStart: true },
  "bond-play": { build: (m) => bondNear(m, 298), proof: bondProof(298), atStart: true },
  "bond-craving": { build: (m) => bondNear(m, 292), proof: bondProof(292), atStart: true },
  // The shop: coins and herbs for the Meadow wallpaper (12 coins and 2 Herbs) and nothing else (Dusk wants Stone, the bed 35 coins).
  shop: {
    build: (m) => living(m, "adult", DAY, (_c, save) => { save.coins = 30; save.inventory = { herb: 2 }; }),
    proof: (after) => (after.coins === 30 ? null : `coins are ${after.coins}`),
    atStart: true,
  },
  // A fight that goes on for as many rounds as the check wants (5,000 trained Vitality at the boss rung, as combat-browser.mjs does): the pad's words are read round after round.
  "fight-long": {
    build: (m) => living(m, "adult", DAY, (c) => { c.trained = { vit: 5000 }; c.rung = 5; c.stats.discipline = 100; }),
    proof: (after) => answers(after, [["a fight", asked(after, (copy, now) => startFight(copy, now).status), "started"]]),
    atStart: true,
  },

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
writeFileSync(`${outDir}sound-arena-expect.json`, JSON.stringify({ kid: { seed: fightFor("kid").save.rngState, rounds: fightFor("kid").rounds }, adult: { seed: fightFor("adult").save.rngState, rounds: fightFor("adult").rounds } }, null, 1) + "\n");
console.log(`wrote ${Object.keys(scenarios).length} scenarios, kid and adult`);
