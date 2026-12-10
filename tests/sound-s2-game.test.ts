// The sounds S2 adds at the Game's own sites (ui/game.ts: round, finishTraining, stepInitiative, answerInitiative, tapTappable, passGift, announceRequests), docs/adult-sound-plan.md section 16.
// The sink records what the game asks for; nothing here touches Web Audio. The setups are the ones the neighbouring game tests use (arena.test.ts, training-game.test.ts, initiative-game.test.ts,
// tappables-game.test.ts, gift-game.test.ts, game-note.test.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setSink } from "../src/audio/cue";
import type { Rng } from "../src/game/rng";
import { feed, goTo, retireCreature } from "../src/game/actions";
import type { Request } from "../src/game/board";
import { forceHatch } from "../src/game/dev";
import { MINUTE } from "../src/game/time";
import { catchBug, step } from "../src/game/training";
import type { BugCatchState } from "../src/game/training";
import { writeSave } from "../src/sync/local";
import { Game } from "../src/ui/game";
import { aliveSave, at, careState, stageForm } from "./helpers";

// The write to the device is replaced (the real one needs a browser).
vi.mock("../src/sync/local", () => ({ writeSave: vi.fn(() => Promise.resolve()) }));

const T0 = at(10);
let heard: string[];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  vi.stubGlobal("window", globalThis); // the game saves with window.setTimeout
  heard = [];
  setSink((id) => heard.push(id));
});
afterEach(() => {
  setSink(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const run = (g: Game, seconds: number): void => {
  for (let k = 0; k < seconds; k++) {
    vi.advanceTimersByTime(1000);
    g.tick();
  }
};

// An adult in Adult Mode (or Kid Mode), the way the training and initiative tests start one.
function adultGame(adult = true): Game {
  vi.setSystemTime(T0);
  const save = careState(stageForm("adult"), {}, T0);
  save.settings.adultMode = adult;
  const g = new Game(save);
  vi.mocked(writeSave).mockClear();
  heard = [];
  return g;
}

describe("the arena's timing pad says a word, and the word's cue plays with it", () => {
  // A fight of a kid-stage form (pebblin), with sulking off so the round is the one asked for; `foe` is the move the wild creature has shown it will make next.
  function fightGame(opts: { adult?: boolean; foe?: "attack" | "guard" | "special" } = {}): Game {
    vi.setSystemTime(T0 + 1000);
    const save = aliveSave("pebblin", T0);
    save.settings.adultMode = opts.adult ?? true;
    const g = new Game(save);
    g.setScreen("arena");
    expect(g.fight()).toBe("started");
    g.arena!.battle.sulkChance = 0;
    if (opts.foe && g.arena!.battle.timed) g.arena!.battle.foeNext = opts.foe;
    heard = [];
    return g;
  }

  it("plays Perfect for a Perfect attack and Good for a Good one, once each", () => {
    const g = fightGame({ foe: "guard" });
    g.round("attack", "perfect", 3);
    expect(heard.filter((id) => id === "perfect")).toEqual(["perfect"]);
    expect(heard).not.toContain("good");
    const h = fightGame({ foe: "guard" });
    h.round("attack", "good", -40);
    expect(heard.filter((id) => id === "good")).toEqual(["good"]);
    expect(heard).not.toContain("perfect");
  });

  // (the blows' cues come from the Stage frame, not from the round: tests/sound-arena.test.ts)
  it("plays nothing for Early, Late and a pad nobody tapped", () => {
    for (const [timing, offset] of [["normal", -200], ["normal", 200], ["normal", null]] as const) {
      const g = fightGame({ foe: "guard" });
      g.round("attack", timing, offset);
      expect(heard, `${timing} ${offset}`).toEqual([]);
    }
  });

  it("plays nothing for a Perfect tap when the creature sulks (the line is the sulk's)", () => {
    const g = fightGame({ foe: "guard" });
    g.arena!.battle.sulkChance = 1;
    g.round("attack", "perfect", 0);
    expect(g.arena!.battle.events.some((e) => e.kind === "sulk")).toBe(true);
    expect(g.note).toContain("Sulking"); // the pad's line is the sulk's
    expect(heard).toEqual([]);
  });

  it("plays Perfect for a Perfect guard only when it parried a blow", () => {
    const parried = fightGame({ foe: "attack" });
    parried.round("guard", "perfect", 0);
    expect(heard.filter((id) => id === "perfect")).toEqual(["perfect"]);
    const wasted = fightGame({ foe: "guard" });
    wasted.round("guard", "perfect", 0);
    expect(heard).not.toContain("perfect");
  });

  it("plays no pad cue in an untimed Kid Mode fight, and none when Adult Mode was switched off during a timed one", () => {
    const kid = fightGame({ adult: false });
    expect(kid.arena!.battle.timed).toBe(false);
    kid.round("attack", "perfect", 0); // (nothing in Kid Mode sends a grade; the word is for the timed pad only)
    expect(heard).not.toContain("perfect");
    const g = fightGame({ foe: "guard" });
    g.save.settings.adultMode = false;
    g.round("attack", "perfect", 0);
    expect(heard).not.toContain("perfect");
  });
});

describe("the result of a training run", () => {
  function play(g: Game, catches: number, score?: number): void {
    g.startTraining();
    g.beginTraining();
    const run = g.training!.run! as BugCatchState;
    for (let k = 0; k < catches; k++) {
      while (run.bugs.length === 0) step(run, 10);
      catchBug(run, run.bugs[0]!.id);
    }
    while (!run.over) step(run, 100);
    if (score !== undefined) run.score = score;
    heard = [];
    g.finishTraining();
  }

  it("plays the band phrase of a counted run, once, and nothing for a second finish", () => {
    const g = adultGame();
    play(g, 1);
    expect((g.training!.result as { band: string }).band).toBe("bronze");
    expect(heard).toEqual(["band-bronze"]);
    g.finishTraining(); // the guard against a second pay
    expect(heard).toEqual(["band-bronze"]);
  });

  it("plays the gold phrase for a gold score", () => {
    const g = adultGame();
    play(g, 1, 1_000_000);
    expect((g.training!.result as { band: string }).band).toBe("gold");
    expect(heard).toEqual(["band-gold"]);
  });

  it("plays nothing for a run with no catch (it pays nothing and counts for nothing)", () => {
    const g = adultGame();
    play(g, 0);
    expect((g.training!.result as { counted: boolean }).counted).toBe(false);
    expect(heard).toEqual([]);
  });

  it("goes on playing for a run started in Adult Mode after the setting is switched off (its screen and its pay go on)", () => {
    const g = adultGame();
    g.startTraining();
    g.beginTraining();
    const run = g.training!.run! as BugCatchState;
    while (run.bugs.length === 0) step(run, 10);
    catchBug(run, run.bugs[0]!.id);
    while (!run.over) step(run, 100);
    g.save.settings.adultMode = false;
    heard = [];
    g.finishTraining();
    expect(heard).toEqual(["band-bronze"]);
  });
});

// The generators the tappable tests use: a field visit whose draws are written out.
function rngOf(...values: number[]): Rng {
  const next = (): number => (values.length > 1 ? (values.shift() as number) : (values[0] as number));
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    chance: (p) => next() < p,
    pick: (items) => items[Math.floor(next() * items.length)] as (typeof items)[number],
    state: () => 0,
  };
}
const drawFor = (n: number, min: number, max: number): number => (n - min + 0.5) / (max - min + 1);
const xDraw = (x: number): number => drawFor(x, 12, 108);
const yDraw = (y: number): number => drawFor(y, 96, 109);
const SPARKLE = 0.1;
const RUSTLE = 0.4;
const BUG = 0.7;
const PICKUP = 0.9;

function fieldGame(rng: Rng): Game {
  const g = adultGame();
  Object.assign(g.view, { x: 40, y: 112, size: 32 });
  g.tapRand = () => 0.5;
  g.tapRng = () => rng;
  g.act((save, now) => goTo(save, "land", now));
  heard = [];
  return g;
}

describe("a field's tappables", () => {
  it("plays find for a sparkle and for a pickup, once, and nothing for the second tap", () => {
    const g = fieldGame(rngOf(0, SPARKLE, xDraw(80), yDraw(100), 0.999999, 0.9));
    run(g, 20);
    g.tapTappable(1);
    expect(heard).toEqual(["find"]);
    g.tapTappable(1);
    expect(heard).toEqual(["find"]);
    const p = fieldGame(rngOf(0, PICKUP, xDraw(80), yDraw(100), 0.999999));
    run(p, 20);
    p.tapTappable(1);
    expect(heard).toEqual(["find"]);
  });

  it("plays find for a rustle that found something, and nothing for a rustle that gave only a moment together", () => {
    const found = fieldGame(rngOf(0, RUSTLE, xDraw(100), yDraw(100), 0.999999, 0.49, 0.1));
    run(found, 20);
    found.tapTappable(1);
    expect(heard).toEqual(["find"]);
    const moment = fieldGame(rngOf(0, RUSTLE, xDraw(100), yDraw(100), 0.999999, 0.5));
    run(moment, 20);
    moment.tapTappable(1);
    expect(moment.note).toContain("A moment together");
    expect(heard).toEqual([]);
  });

  it("plays a bug's cue for a bug on the ground, and the run of its burst ends with no phrase", () => {
    const g = fieldGame(rngOf(0, BUG, xDraw(80), yDraw(100), 0.999999));
    run(g, 20);
    g.tapTappable(1);
    expect(heard).toEqual(["bug"]);
    const burst = g.training!;
    expect(burst.burst).toBeTruthy();
    const bugs = burst.run as BugCatchState;
    while (bugs.bugs.length === 0) step(bugs, 10);
    catchBug(bugs, bugs.bugs[0]!.id);
    while (!bugs.over) step(bugs, 100);
    g.finishTraining();
    expect((g.training!.result as { burst?: boolean }).burst).toBe(true);
    expect(heard).toEqual(["bug"]);
  });
});

describe("an initiative's offer", () => {
  function waiting(ms: number): Game {
    const g = adultGame();
    g.rand = () => 0;
    Object.assign(g, { initiativeWait: ms });
    heard = [];
    return g;
  }

  it("plays once when an initiative is made, and not for an initiative that is not made", () => {
    const g = waiting(1000);
    g.stepInitiative(500);
    expect(heard).toEqual([]);
    g.stepInitiative(500);
    expect(g.initiative).not.toBeNull();
    expect(heard).toEqual(["offer"]);
    g.stepInitiative(500);
    expect(heard).toEqual(["offer"]);
  });

  it("plays nothing when an initiative is dropped, whether directly or by a step that finds it over, or when the game is blocked and there is nothing to make", () => {
    const g = waiting(1000);
    g.stepInitiative(1000);
    expect(heard).toEqual(["offer"]);
    heard = [];
    g.dropInitiative();
    expect(g.initiative).toBeNull();
    expect(heard).toEqual([]);
    const over = waiting(1000);
    over.stepInitiative(1000);
    expect(over.initiative).not.toBeNull();
    heard = [];
    Object.assign(over, { initiativeClock: (over as unknown as { initiativeClock: number }).initiativeClock + 10_000_000 }); // far past the bubble's life
    over.stepInitiative(100);
    expect(over.initiative).toBeNull();
    expect(heard).toEqual([]);
    const blocked = waiting(1000);
    blocked.save.settings.adultMode = false; // Kid Mode has no initiatives: the step drops at once and makes none
    blocked.stepInitiative(5000);
    expect(blocked.initiative).toBeNull();
    expect(heard).toEqual([]);
  });

  it("plays when the tick was 5,000 ms after the last, and not 5,001 ms after, nor at dev speed 10", () => {
    const edge = waiting(1000);
    edge.stepInitiative(5000);
    expect(heard).toEqual(["offer"]);
    const away = waiting(1000);
    away.stepInitiative(5001);
    expect(away.initiative).not.toBeNull();
    expect(heard).toEqual([]);
    const fast = waiting(1000);
    Object.assign(fast, { devSpeed: 10 });
    fast.stepInitiative(2000);
    expect(fast.initiative).not.toBeNull();
    expect(heard).toEqual([]);
  });
});

describe("a gift", () => {
  it("plays when a creature takes the gift from an initiative's bubble, once", () => {
    const g = adultGame();
    g.initiative = { kind: "gift", bornAt: g.save.creature!.bornAt, at: 0, food: null, gift: { kind: "coins", amount: 2 }, tosses: 0, playFrom: null };
    expect(g.answerInitiative()).toEqual({ kind: "gift", levelUp: null, over: true });
    expect(heard).toEqual(["gift"]);
    expect(g.answerInitiative()).toBeNull();
    expect(heard).toEqual(["gift"]);
  });

  it("plays when a gift is passed on the card, and not for a gift that cannot be passed", () => {
    vi.setSystemTime(T0);
    const save = aliveSave("hollowbloom", T0);
    save.settings.adultMode = true;
    expect(retireCreature(save, T0)).toBe("retired");
    forceHatch(save, "blip", T0);
    const g = new Game(save);
    heard = [];
    expect(g.passGift("tint")).toBe("passed");
    expect(heard).toEqual(["gift"]);
    expect(g.passGift("tint")).not.toBe("passed");
    expect(heard).toEqual(["gift"]);
  });
});

describe("a paid request", () => {
  const wanted = (o: Pick<Request, "type" | "target"> & Partial<Request>): Request => ({ id: 0, have: 0, item: null, drewAt: T0, ...o });
  const busy = (n: number) => Array.from({ length: n }, () => ({ doneAt: T0, coins: 0, item: null }));

  it("plays one coin when the player's meal finishes a request, and not again for a change that paid nothing", () => {
    const g = adultGame();
    g.save.board.open = [wanted({ type: "feed", target: "pellet" })];
    g.save.board.waits = busy(2);
    g.act((s, now) => feed(s, "pellet", now));
    expect(heard).toEqual([]); // one meal of two
    g.act((s, now) => feed(s, "pellet", now));
    expect(g.save.board.done).toBe(1);
    expect(heard).toEqual(["coin"]);
    g.changed(); // nothing new was paid
    expect(heard).toEqual(["coin"]);
  });

  it("plays one coin, not two, when one meal finishes two requests", () => {
    const g = adultGame();
    g.save.board.open = [wanted({ id: 0, type: "feed", target: "pellet", have: 1 }), wanted({ id: 1, type: "feed", target: "pellet", have: 1 })];
    g.save.board.waits = busy(2);
    g.act((s, now) => feed(s, "pellet", now));
    expect(g.save.board.done).toBe(2);
    expect(heard).toEqual(["coin"]);
  });

  it("plays nothing for a request paid in a step of a sped-up dev clock", () => {
    const fast = adultGame();
    fast.save.owned = ["feeding-mat"];
    fast.save.board.open = [wanted({ type: "buy", target: "feeding-mat", item: "stew" })];
    fast.save.board.waits = busy(2);
    Object.assign(fast, { devSpeed: 100 });
    vi.setSystemTime(T0 + 2000); // two real seconds are 200 game seconds
    fast.tick();
    expect(fast.save.board.done).toBe(1);
    expect(heard).toEqual([]);
  });

  it("gives the same saved game with the sink off, recording and throwing", () => {
    const play = (sink: ((id: string) => void) | null): string => {
      setSink(sink);
      const g = adultGame();
      g.save.board.open = [wanted({ type: "feed", target: "pellet", have: 1 })];
      g.save.board.waits = busy(2);
      g.act((s, now) => feed(s, "pellet", now)); // pays the request: coin
      g.initiative = { kind: "gift", bornAt: g.save.creature!.bornAt, at: 0, food: null, gift: { kind: "coins", amount: 2 }, tosses: 0, playFrom: null };
      g.answerInitiative(); // takes the gift: gift
      return JSON.stringify(g.save);
    };
    const off = play(null);
    const asked: string[] = [];
    const recording = play((id) => asked.push(id));
    expect(asked).toEqual(["coin", "gift"]); // the sink was really asked
    const throwing = play(() => {
      throw new Error("sound failed");
    });
    expect(recording).toBe(off);
    expect(throwing).toBe(off);
  });

  it("plays nothing for a request that time paid while the page was away; in Kid Mode a request is not paid at all, so there is nothing to sound", () => {
    const away = adultGame();
    away.save.owned = ["feeding-mat"];
    away.save.board.open = [wanted({ type: "buy", target: "feeding-mat", item: "stew" })];
    away.save.board.waits = busy(2);
    vi.setSystemTime(T0 + 40 * MINUTE);
    away.tick();
    expect(away.save.board.done).toBe(1);
    expect(heard).toEqual([]);
    const kid = adultGame(false);
    kid.save.board.open = [wanted({ type: "feed", target: "pellet" })];
    kid.save.board.waits = busy(1);
    kid.act((s, now) => feed(s, "pellet", now));
    expect(kid.save.board.done).toBe(0); // (the board does not run in Kid Mode, so the cue needs no Adult Mode gate of its own)
    expect(heard).toEqual([]);
  });
});
