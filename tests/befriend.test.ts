// Befriending visitors (Soft Mode, docs/befriend-plan.md): the rules in game/befriend.ts and the visit on `Game` (ui/game.ts). Section 4 of the plan lists each case; the mutants of
// `tools/verify/mutate-befriend-unit.py` break one rule each and name the test here that must fail.
// The setups are the ones the neighbouring game tests use (game-save-hook.test.ts, sound-s2-game.test.ts): fake timers, a stubbed `window`, the write to the device replaced.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setSink } from "../src/audio/cue";
import { forms, getForm } from "../src/data/forms";
import { fieldOfForm, planOf } from "../src/data/fields";
import { kinOf, isMeetable } from "../src/data/kin";
import { secret } from "../src/data/forms/secret";
import { specialId } from "../src/data/special";
import { tuning } from "../src/data/tuning";
import { startFight } from "../src/game/actions";
import { cardTapAllowed, newMeeting, nextWish, wishOptions } from "../src/game/befriend";
import { forceEvolve, resetAll } from "../src/game/dev";
import { menuOf } from "../src/game/growth";
import { makeRng } from "../src/game/rng";
import type { Rng } from "../src/game/rng";
import { migrateSave, newSave } from "../src/game/state";
import type { Save } from "../src/game/state";
import { MINUTE } from "../src/game/time";
import type { FoodId } from "../src/game/types";
import { writeSave } from "../src/sync/local";
import { Game } from "../src/ui/game";
import { aliveSave, at, careState, stageForm } from "./helpers";

// The write to the device is replaced (the real one needs a browser).
vi.mock("../src/sync/local", () => ({ writeSave: vi.fn(() => Promise.resolve()) }));

const T0 = at(10);
let told: boolean[];
let heard: string[];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  vi.stubGlobal("window", globalThis); // the game saves with window.setTimeout
  told = [];
  heard = [];
  setSink((id) => heard.push(id));
});
afterEach(() => {
  setSink(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.mocked(writeSave).mockClear();
});

// A generator that returns the given numbers in turn (the last one for ever): `pick` takes the item at floor(value * length), so 0 is the first and 0.9999 the last.
function scripted(values: number[]): Rng {
  let i = 0;
  const next = (): number => values[Math.min(i++, values.length - 1)]!;
  return { next, int: (min, max) => min + Math.floor(next() * (max - min + 1)), chance: (p) => next() < p, pick: (items) => items[Math.floor(next() * items.length)]!, state: () => 0 };
}

// The independent copy of what a fight (and so a visit) can meet: the forms of one stage that are not the special and not one of the three secrets, read from the secret file.
const secretIds = secret.map((f) => f.id);
const oldKin = (stage: string): string[] => Object.values(forms).filter((f) => f.stage === stage && f.id !== "dustpuff" && !secretIds.includes(f.id)).map((f) => f.id);

// A game on the arena screen with Soft Mode on (and Adult Mode on request), for a creature of the given form (a kid by default).
function game(over: { form?: string; soft?: boolean; adult?: boolean; set?: Parameters<typeof careState>[1]; save?: Save } = {}): Game {
  vi.setSystemTime(T0);
  const save = over.save ?? careState(over.form ?? stageForm("kid"), over.set ?? {}, T0);
  if (over.soft ?? true) save.settings.softMode = true;
  if (over.adult) save.settings.adultMode = true;
  const g = new Game(save);
  g.screen = "arena";
  g.onSave = (byPlayer) => told.push(byPlayer);
  told = [];
  return g;
}

const json = (g: Game): string => JSON.stringify(g.save);
const wish = (g: Game): FoodId => g.meeting!.wish;
const wrongFood = (g: Game): FoodId => menuOf(g.save.creature!).find((f) => f !== wish(g))!;
const right = (g: Game) => g.offerFood(wish(g));

describe("who may have a visitor (decision 2)", () => {
  it("answers in the order of the plan: Soft Mode off, no creature, a visit open, something else open, then the creature's own reasons", () => {
    expect(game({ soft: false, save: newSave(T0, 1) }).startMeeting()).toBe("soft-off"); // an egg and Soft Mode off: the switch is read first
    expect(game({ soft: false }).startMeeting()).toBe("soft-off");
    const egg = newSave(T0, 1);
    expect(game({ save: egg }).startMeeting()).toBe("no-creature"); // an egg
    const dead = careState(stageForm("kid"), {}, T0);
    dead.phase = "dead";
    expect(game({ save: dead }).startMeeting()).toBe("no-creature"); // a dead creature

    const open = game();
    expect(open.startMeeting()).toBe("started");
    open.decor = { selected: null, wall: null };
    expect(open.startMeeting()).toBe("open"); // "open" is read before "elsewhere"

    const busy = game({ set: { away: true, sleep: "night", sick: true } });
    busy.decor = { selected: null, wall: null };
    expect(busy.startMeeting()).toBe("elsewhere"); // "elsewhere" is read before the creature's own reasons
    busy.decor = null;
    expect(busy.startMeeting()).toBe("busy"); // a job first,
    expect(game({ set: { sleep: "nap", sick: true } }).startMeeting()).toBe("asleep"); // then asleep,
    expect(game({ set: { sick: true } }).startMeeting()).toBe("sick"); // then sick,
    expect(game({ save: (() => { const s = aliveSave("blip", T0); s.creature!.sick = true; return s; })() }).startMeeting()).toBe("sick"); // (a sick baby is sick before it is too young)
    expect(game({ form: "blip" }).startMeeting()).toBe("too-young"); // then too young (a baby)
  });

  it("refuses for each reason, and a tired creature is allowed and keeps its energy", () => {
    for (const [set, said] of [
      [{ away: true }, "busy"],
      [{ sleep: "night" }, "asleep"],
      [{ sleep: "nap" }, "asleep"],
      [{ sick: true }, "sick"],
    ] as const) {
      const g = game({ set });
      expect(g.startMeeting(), JSON.stringify(set)).toBe(said);
      expect(g.meeting, JSON.stringify(set)).toBeNull();
    }
    const tired = game({ set: { energy: 0 } });
    expect(tired.startMeeting()).toBe("started"); // "tired" does not refuse
    expect(tired.save.creature!.stats.energy).toBe(0); // and no energy is spent
    const rested = game();
    const before = rested.save.creature!.stats.energy;
    rested.startMeeting();
    expect(rested.save.creature!.stats.energy).toBe(before);
  });

  it("is refused while a fight, a training game, Decorate mode or a scene is up", () => {
    const fighting = game();
    expect(fighting.fight()).toBe("started");
    expect(fighting.startMeeting()).toBe("elsewhere");

    const training = game({ form: stageForm("adult"), adult: true });
    expect(training.startTraining()).toBe("started");
    expect(training.startMeeting()).toBe("elsewhere");

    const decor = game();
    decor.decor = { selected: null, wall: null };
    expect(decor.startMeeting()).toBe("elsewhere");

    const playing = game();
    playing.view.moment = { kind: "evolve", time: 0 }; // a hatch or evolve scene playing
    expect(playing.startMeeting()).toBe("elsewhere");

    const due = game();
    due.view.shown = { phase: "other" }; // the save has a creature the screen has not looked at yet: a scene is due
    expect(due.startMeeting()).toBe("elsewhere");
  });

  it("reads the live state first: a bedtime that came since the last tick refuses it, and a job that ended since is allowed (the test calls no tick())", () => {
    vi.setSystemTime(at(19, 59));
    const sleepy = new Game(careState(stageForm("kid"), {}, at(19, 59)));
    sleepy.save.settings.softMode = true;
    vi.setSystemTime(at(20, 30));
    expect(sleepy.startMeeting()).toBe("asleep");

    const away = game({ set: { away: true } }); // the job ends 3 minutes after T0
    vi.setSystemTime(T0 + 10 * MINUTE);
    expect(away.startMeeting()).toBe("started");
  });

  it("a visit that bedtime came for ends when Visit is tapped again: the answer is asleep, not open (`startMeeting` ticks first)", () => {
    vi.setSystemTime(at(19, 59));
    const g = new Game(careState(stageForm("kid"), {}, at(19, 59)));
    g.save.settings.softMode = true;
    expect(g.startMeeting()).toBe("started");
    vi.setSystemTime(at(20, 30)); // no tick() by the test: the second startMeeting must move the clock itself
    expect(g.startMeeting()).toBe("asleep");
    expect(g.meeting).toBeNull();
  });
});

describe("who comes, and what it wants (decisions 3 and 4)", () => {
  it("is always a form of the player's creature's own stage that a fight can meet", () => {
    for (const stage of ["kid", "young", "adult"] as const) {
      const pool = oldKin(stage);
      expect(kinOf(stage).map((f) => f.id)).toEqual(pool);
      for (const seed of [0, 0.13, 0.5, 0.87, 0.9999]) {
        const g = game({ form: stageForm(stage) });
        g.meetRng = () => scripted([seed, seed]);
        expect(g.startMeeting()).toBe("started");
        expect(pool, `${stage} ${seed}`).toContain(g.meeting!.visitor);
      }
    }
  });

  it("reaches the first and the last of the pool (a forced draw), and the first and last wish", () => {
    const pool = oldKin("young");
    const options = wishOptions(careState(stageForm("young"), {}, T0).creature!);
    const first = game({ form: stageForm("young") });
    first.meetRng = () => scripted([0, 0]);
    first.startMeeting();
    expect(first.meeting!.visitor).toBe(pool[0]);
    expect(wish(first)).toBe(options[0]);
    const last = game({ form: stageForm("young") });
    last.meetRng = () => scripted([0.9999, 0.9999]);
    last.startMeeting();
    expect(last.meeting!.visitor).toBe(pool[pool.length - 1]);
    expect(wish(last)).toBe(options[options.length - 1]);
  });

  it("asks for pellets or one of the three foods of the player's creature's own field, never the treat; a creature with no field is asked for pellets only", () => {
    for (const id of Object.keys(forms)) {
      const form = getForm(id);
      if (form.stage === "baby") continue;
      const c = aliveSave(id, T0).creature!;
      const options = wishOptions(c);
      expect(options, id).not.toContain("treat");
      const field = fieldOfForm(id);
      expect(options, id).toEqual(["pellet", ...(field ? planOf(field).foods : [])]);
    }
    expect(wishOptions(aliveSave(specialId, T0).creature!)).toEqual(["pellet"]);
    for (const field of ["land", "water", "sky"] as const) {
      const form = Object.values(forms).find((f) => f.stage === "kid" && fieldOfForm(f.id) === field)!;
      expect(wishOptions(aliveSave(form.id, T0).creature!)).toHaveLength(4);
    }
  });

  it("picks a next wish that differs from the last when there are two or more to pick from, and repeats with one", () => {
    const options: FoodId[] = ["pellet", "meat", "carrot", "worm"];
    for (const last of options) for (const draw of [0, 0.2, 0.4, 0.6, 0.8, 0.9999]) expect(nextWish(scripted([draw]), options, last), `${last} ${draw}`).not.toBe(last);
    expect(nextWish(scripted([0.5]), ["pellet"], "pellet")).toBe("pellet");
    expect(nextWish(scripted([0.5]), options, null)).toBe(options[2]); // the first wish of a visit has no last
  });

  it("draws with the visit's own generator: starting, offering, leaving and finishing never move `save.rngState`, and the next fight meets the same foe with or without a visit", () => {
    const base = careState(stageForm("kid"), {}, T0);
    base.settings.softMode = true;
    const withVisit = game({ save: structuredClone(base) });
    const without = game({ save: structuredClone(base) });
    const seedBefore = withVisit.save.rngState;
    withVisit.startMeeting();
    right(withVisit);
    withVisit.offerFood(wrongFood(withVisit));
    right(withVisit);
    right(withVisit); // the third heart: a friend
    expect(withVisit.save.rngState).toBe(seedBefore);
    withVisit.leaveMeeting();
    expect(withVisit.save.rngState).toBe(seedBefore);
    expect(withVisit.fight()).toBe("started");
    expect(without.fight()).toBe("started");
    expect(withVisit.arena!.battle.foe.formId).toBe(without.arena!.battle.foe.formId);
    expect(withVisit.save.rngState).toBe(without.save.rngState);
  });

  it("is the same draw a fight made before the shared `kin` helper (an independent copy of the old filter, the same seed)", () => {
    for (const stage of ["kid", "young", "adult"] as const) {
      const save = careState(stageForm(stage), {}, T0);
      const expected = makeRng(save.rngState).pick(oldKin(stage));
      const started = startFight(save, T0);
      expect(started.status).toBe("started");
      if (started.status === "started") expect(started.battle.foe.formId, stage).toBe(expected);
    }
  });
});

describe("offers (decision 4)", () => {
  it("a right offer gives one heart and a new wish; a wrong offer, the treat included, changes nothing anywhere", () => {
    const g = game();
    g.startMeeting();
    const before = json(g);
    const wishBefore = wish(g);
    expect(g.offerFood(wrongFood(g))).toBe("wrong");
    expect(g.offerFood("treat")).toBe("wrong");
    expect(json(g)).toBe(before);
    expect(g.meeting!.hearts).toBe(0);
    expect(wish(g)).toBe(wishBefore);
    expect(right(g)).toBe("right");
    expect(g.meeting!.hearts).toBe(1);
    expect(wish(g)).not.toBe(wishBefore); // the next wish is a different food
    expect(right(g)).toBe("right");
    expect(g.meeting!.hearts).toBe(2);
    expect(g.meeting!.card).toBeNull(); // two hearts are not a friend
  });

  it("the third right offer finishes it, exactly at 3: and offers after it do nothing", () => {
    const g = game();
    g.startMeeting();
    right(g);
    right(g);
    expect(g.meeting!.card).toBeNull();
    expect(right(g)).toBe("friend");
    expect(g.meeting!.hearts).toBe(tuning.befriend.hearts);
    expect(tuning.befriend.hearts).toBe(3);
    expect(g.meeting!.card).not.toBeNull();
    const after = json(g);
    expect(right(g)).toBeNull(); // the card is up: a late tap pays nothing more
    expect(g.offerFood("treat")).toBeNull();
    expect(json(g)).toBe(after);
  });

  it("an offer when there is no visit does nothing, and neither does one after the end rule became true without a tick", () => {
    const g = game();
    const before = json(g);
    expect(g.offerFood("pellet")).toBeNull();
    expect(heard).toEqual([]);
    expect(json(g)).toBe(before);

    g.startMeeting();
    g.save.settings.softMode = false; // turned off, and no tick() has run since
    const wishNow = wish(g);
    expect(g.offerFood(wishNow)).toBeNull();
    expect(g.meeting).toBeNull();
    expect(heard).toEqual([]);
  });

  it("an offered food is not a meal and not care: nothing but the pay of the finish changes, and `neglectMinutes` stays at 230", () => {
    const g = game();
    g.save.creature!.counters.neglectMinutes = 230;
    const before = JSON.parse(json(g)) as Save;
    g.startMeeting();
    right(g);
    g.offerFood("treat");
    g.offerFood(wrongFood(g));
    right(g);
    expect(JSON.parse(json(g))).toEqual(before); // two hearts and some no's: the save is what it was
    right(g); // the third: a friend
    const visitor = g.meeting!.visitor;
    const expected = structuredClone(before);
    expected.creature!.stats.happiness = Math.min(100, before.creature!.stats.happiness + 10);
    expected.coins = before.coins + 5;
    expected.met = [visitor];
    expected.log.push({ at: T0, text: `Made friends with ${forms[visitor]!.name}` });
    expect(JSON.parse(json(g))).toEqual(expected); // an independent copy of the pay: 10 happiness, 5 coins, `met`, one log line, and nothing else
    expect(g.save.creature!.counters.neglectMinutes).toBe(230);
  });
});

describe("what a finished visit pays (decision 6)", () => {
  // A visit whose visitor is forced (draw 0 is the first of the pool), finished at once.
  function befriend(g: Game): void {
    g.meetRng = () => scripted([0, 0.3, 0.6, 0.9, 0.3]);
    expect(g.startMeeting()).toBe("started");
    right(g);
    right(g);
    expect(right(g)).toBe("friend");
  }

  it("adds 10 happiness (a creature at 50 reads 60, one at 95 reads 100, one at 100 stays) and, the first time, 5 coins to a known purse and one log line", () => {
    for (const [happiness, reads] of [[50, 60], [95, 100], [100, 100]] as const) {
      const g = game();
      g.save.creature!.stats.happiness = happiness;
      g.save.coins = 7;
      const logs = g.save.log.length;
      befriend(g);
      expect(g.save.creature!.stats.happiness, `${happiness}`).toBe(reads);
      expect(g.save.coins).toBe(12);
      expect(g.save.met).toEqual([g.meeting!.visitor]);
      expect(g.save.log.length).toBe(logs + 1);
      expect(g.save.log.at(-1)!.text).toBe(`Made friends with ${forms[g.meeting!.visitor]!.name}`);
    }
  });

  it("a repeat pays the happiness only, adds nothing to `met` and logs nothing; no request counts", () => {
    const g = game({ adult: true });
    befriend(g);
    const card1 = g.meeting!.card!;
    expect(card1.repeat).toBe(false);
    g.leaveMeeting();
    g.save.coins = 40;
    g.save.creature!.stats.happiness = 50;
    const logs = g.save.log.length;
    const board = JSON.stringify(g.save.board);
    befriend(g); // the same visitor again (the same forced draw)
    expect(g.meeting!.card!.repeat).toBe(true);
    expect(g.save.coins).toBe(40);
    expect(g.save.creature!.stats.happiness).toBe(60);
    expect(g.save.met).toHaveLength(1);
    expect(g.save.log.length).toBe(logs);
    expect(JSON.stringify(g.save.board)).toBe(board); // the request board is untouched
  });

  it("keeps the card open after the finish, a late end rule then loses nothing, and closing the card clears the visit so a new one starts at 0 hearts", () => {
    const g = game();
    befriend(g);
    expect(g.meeting!.card).not.toBeNull();
    const met = [...g.save.met];
    const coins = g.save.coins;
    g.save.settings.softMode = false;
    g.changed(false); // the end rule: Soft Mode is off
    expect(g.meeting).toBeNull();
    expect(g.save.met).toEqual(met); // the pay was already saved
    expect(g.save.coins).toBe(coins);

    const h = game();
    befriend(h);
    h.leaveMeeting(); // (the card's tap after its guard does this)
    expect(h.meeting).toBeNull();
    expect(h.startMeeting()).toBe("started");
    expect(h.meeting!.hearts).toBe(0);
    expect(h.meeting!.card).toBeNull();
  });
});

describe("the friend card's guard (decision 13)", () => {
  it("counts a tap at 599 ms as too early and 600 and 601 as late enough, and the tuning number is 600", () => {
    expect(cardTapAllowed(0, 599)).toBe(false);
    expect(cardTapAllowed(0, 600)).toBe(true);
    expect(cardTapAllowed(0, 601)).toBe(true);
    expect(cardTapAllowed(1000, 1599)).toBe(false);
    expect(cardTapAllowed(1000, 1600)).toBe(true);
    expect(tuning.befriend.cardGuardMs).toBe(600);
  });

  it("the card ignores a tap within the guard and closes the visit after it", () => {
    const g = game();
    g.startMeeting();
    right(g);
    right(g);
    right(g);
    const at0 = g.meeting!.card!.shownAt;
    expect(g.tapFriendCard(at0 + 599)).toBe(false);
    expect(g.meeting).not.toBeNull();
    expect(g.tapFriendCard(at0 + 600)).toBe(true);
    expect(g.meeting).toBeNull();
    expect(g.tapFriendCard(at0 + 5000)).toBe(false); // nothing left to close
  });
});

describe("conflicts with a fight and training (decision 2, the other way)", () => {
  it("`fight()` during a visit returns \"unavailable\", spends no energy and marks nothing; `startTraining` and `startBurst` return \"elsewhere\"", () => {
    const g = game({ form: stageForm("adult"), adult: true });
    g.startMeeting();
    const energy = g.save.creature!.stats.energy;
    const seed = g.save.rngState;
    const before = json(g);
    expect(g.fight()).toBe("unavailable");
    expect(g.arena).toBeNull();
    expect(g.save.creature!.stats.energy).toBe(energy);
    expect(g.save.rngState).toBe(seed);
    expect(json(g)).toBe(before);
    g.saveNow();
    expect(told).toEqual([false]); // no `true`: the refusal returned before `changed()`
    expect(g.startTraining()).toBe("elsewhere");
    expect(g.startBurst()).toBe("elsewhere");
    expect(g.training).toBeNull();
  });
});

describe("the account's record (decisions 5 and 14)", () => {
  it("start, offers and leave add no `true` to the recorded flags and leave the save JSON identical; the finish adds exactly one", () => {
    const g = game();
    const before = json(g);
    const changed = vi.spyOn(g, "changed");
    g.startMeeting();
    right(g);
    g.offerFood("treat");
    right(g);
    g.saveNow();
    expect(changed).not.toHaveBeenCalled(); // (the clock is frozen, so no tick moves it either)
    expect(told).toEqual([false]); // (a save is written on every call: the player did nothing)
    expect(json(g)).toBe(before);
    g.leaveMeeting();
    g.saveNow();
    expect(told).toEqual([false, false]);
    expect(json(g)).toBe(before);

    g.startMeeting();
    right(g);
    right(g);
    expect(right(g)).toBe("friend");
    expect(changed).toHaveBeenCalledTimes(1); // the finish calls changed() once (two calls would still record one `true`)
    g.saveNow();
    expect(told).toEqual([false, false, true]); // exactly one `true`, from the finish
    g.saveNow();
    expect(told).toEqual([false, false, true, false]);
  });

  it("a minute of simulated time with a visit open adds only `false` (the clock's own save), and keeps the visit", () => {
    const g = game();
    g.startMeeting();
    right(g);
    vi.setSystemTime(Date.now() + MINUTE);
    g.tick();
    g.saveNow();
    expect(told).toEqual([false]);
    expect(g.meeting).not.toBeNull();
    expect(g.meeting!.hearts).toBe(1); // nothing is time-based
  });

  it("a reload (a fresh Game from the saved JSON) has no visit, and the save is what it was before the visit", () => {
    const g = game();
    const before = json(g);
    g.startMeeting();
    right(g);
    right(g);
    expect(json(g)).toBe(before);
    const fresh = new Game(JSON.parse(json(g)) as Save);
    expect(fresh.meeting).toBeNull();
    expect(json(fresh)).toBe(before);
  });
});

describe("a visit ends by itself (decision 12)", () => {
  const ends: Array<[string, (g: Game) => void]> = [
    ["Soft Mode off", (g) => (g.save.settings.softMode = false)],
    ["a dead creature", (g) => (g.save.phase = "dead")],
    ["an evolved creature", (g) => (g.save.creature!.formId = Object.values(forms).find((f) => f.stage === "adult" && f.id !== g.save.creature!.formId)!.id)],
    ["another creature of the same form (`bornAt`)", (g) => (g.save.creature!.bornAt += 1)],
    ["a creature asleep", (g) => (g.save.creature!.sleep = "night")],
    ["a creature on a job", (g) => (g.save.creature!.job = { spot: "meadow", startedAt: T0, endsAt: T0 + 5 * MINUTE })],
    ["a sick creature", (g) => (g.save.creature!.sick = true)],
  ];

  it.each(ends)("ends at 0, 1 and 2 hearts when there is %s", (name, apply) => {
    for (const hearts of [0, 1, 2]) {
      const g = game();
      g.startMeeting();
      for (let i = 0; i < hearts; i++) right(g);
      expect(g.meeting!.hearts).toBe(hearts);
      apply(g);
      g.changed(false);
      expect(g.meeting, `${name} at ${hearts}`).toBeNull();
    }
  });

  it("a stale tap after the end finds no visit and counts nothing", () => {
    const g = game();
    g.startMeeting();
    right(g);
    g.save.creature!.sick = true; // no changed() yet: a tap comes between two ticks
    const before = json(g);
    expect(g.offerFood(wish(g))).toBeNull();
    expect(g.tapFriendCard(1e9)).toBe(false);
    expect(json(g)).toBe(before);
    expect(g.meeting).toBeNull();
  });

  it("`replaceSave` clears it; `setScreen(\"room\")` clears it and `setScreen(\"arena\")` from the arena does not", () => {
    const a = game();
    a.startMeeting();
    right(a);
    a.replaceSave(careState(stageForm("kid"), {}, T0));
    expect(a.meeting).toBeNull();

    const same = game(); // the same creature with Soft Mode on: the end rule would keep this visit, so only `replaceSave`'s own clear ends it
    same.startMeeting();
    right(same);
    same.replaceSave(JSON.parse(json(same)) as Save);
    expect(same.meeting).toBeNull();

    const b = game();
    b.startMeeting();
    b.setScreen("arena"); // already there: nothing changes
    expect(b.meeting).not.toBeNull();
    b.setScreen("room");
    expect(b.meeting).toBeNull();
    b.setScreen("arena");
    expect(b.meeting).toBeNull();
    expect(b.startMeeting()).toBe("started");
    expect(b.meeting!.hearts).toBe(0); // going to the room and back starts again at 0
  });
});

describe("what the player hears (decision 10)", () => {
  it("plays eat for a right offer, refuse for a wrong one and gift for the third heart, one cue each and none when there is no visit", () => {
    const g = game();
    g.offerFood("pellet");
    expect(heard).toEqual([]);
    g.startMeeting();
    expect(heard).toEqual([]); // starting is silent
    right(g);
    expect(heard).toEqual(["eat"]);
    g.offerFood("treat");
    expect(heard).toEqual(["eat", "refuse"]);
    right(g);
    right(g);
    expect(heard).toEqual(["eat", "refuse", "eat", "gift"]);
    g.offerFood("pellet"); // the card is up
    expect(heard).toEqual(["eat", "refuse", "eat", "gift"]);
  });
});

describe("the `met` list in a save (decision 7)", () => {
  const meetable = Object.values(forms).filter((f) => f.stage !== "baby" && f.id !== "dustpuff" && !secretIds.includes(f.id)).map((f) => f.id);

  it("has exactly the 63 forms a fight can meet, by an independent filter", () => {
    expect(meetable).toHaveLength(63);
    expect(Object.keys(forms).filter(isMeetable).sort()).toEqual([...meetable].sort());
  });

  it("starts as an empty list in a new save and in the dev panel's new game", () => {
    const fresh = newSave(T0, 1);
    expect(fresh.met).toEqual([]);
    expect(resetAll(fresh, T0, 2).met).toEqual([]);
  });

  it("is added by `migrateSave` as [] when a save has none, and a save without it is still a save", () => {
    const raw = JSON.parse(JSON.stringify(newSave(T0, 1))) as Record<string, unknown>;
    delete raw.met;
    const migrated = migrateSave(raw);
    expect(migrated).not.toBeNull();
    expect(migrated!.met).toEqual([]);
  });

  it("keeps the valid ids in order and drops junk (a number, null, a non-string, an unknown id, the baby, the special, a secret, a duplicate) without throwing", () => {
    const [a, b, c] = [meetable[0]!, meetable[30]!, meetable[62]!];
    const baby = Object.values(forms).find((f) => f.stage === "baby")!.id;
    const raw = JSON.parse(JSON.stringify(newSave(T0, 1))) as Record<string, unknown>;
    raw.met = [5, null, undefined, { id: a }, "nope", "constructor", baby, specialId, secretIds[0], b, a, c, b, secretIds[2]];
    expect(migrateSave(raw)!.met).toEqual([b, a, c]);
    raw.met = "not a list";
    expect(migrateSave(raw)!.met).toEqual([]);
    raw.met = null;
    expect(migrateSave(raw)!.met).toEqual([]);
    for (const id of meetable) expect(isMeetable(id), id).toBe(true);
    for (const id of [baby, specialId, ...secretIds, "nope", "constructor"]) expect(isMeetable(id), id).toBe(false);
  });
});

describe("the visitor and the player's creature", () => {
  it("a visit is not about a creature that evolved from under it: `forceEvolve` ends it", () => {
    const g = game({ form: stageForm("young") });
    g.startMeeting();
    const target = Object.values(forms).find((f) => f.stage === "adult")!.id;
    forceEvolve(g.save, target, T0);
    g.changed();
    expect(g.meeting).toBeNull();
  });

  it("builds a visit for a creature with a generator and holds who it began with", () => {
    const c = careState(stageForm("kid"), {}, T0).creature!;
    const m = newMeeting(c, scripted([0, 0]));
    expect(m.bornAt).toBe(c.bornAt);
    expect(m.formId).toBe(c.formId);
    expect(m.hearts).toBe(0);
    expect(m.card).toBeNull();
  });
});
