// The gift card as the game holds it (src/ui/game.ts: giftDue, giftShowing, putGiftOff, askForGift, setMenuOpen, passGift), docs/adult-a4-plan.md section 18. The rules are in legacy.test.ts and the
// picture and the card are checked in a browser; what a field visit's clocks and an initiative do under the card is two more rows in tappables-game.test.ts and initiative-game.test.ts.
// Time is a fake clock. Every game here is a baby that hatched after a completed Hollowbloom, so a gift waits for it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HATCH, stepMoment } from "../src/art/moment";
import { retireCreature } from "../src/game/actions";
import { forceEvolve, forceHatch } from "../src/game/dev";
import { waitingLife } from "../src/game/legacy";
import type { CombatStat } from "../src/game/types";
import { writeSave } from "../src/sync/local";
import { Game } from "../src/ui/game";
import { aliveSave, at } from "./helpers";

vi.mock("../src/sync/local", () => ({ writeSave: vi.fn(() => Promise.resolve()) })); // (the real one needs a browser, as in game-save-hook.test.ts)

const T = at(10);
let game: Game;
let told: boolean[];
let woken: number;

function start(opts: { adult?: boolean; trained?: Partial<Record<CombatStat, number>>; bondXp?: number } = {}): Game {
  vi.setSystemTime(T);
  const save = aliveSave("hollowbloom", T);
  save.settings.adultMode = true; // (a retire in Adult Mode is what leaves a gift waiting)
  if (opts.trained) save.creature!.trained = opts.trained;
  if (opts.bondXp !== undefined) save.creature!.bond = { xp: opts.bondXp, chain: 0, at: 0 };
  expect(retireCreature(save, T)).toBe("retired");
  forceHatch(save, "blip", T);
  save.settings.adultMode = opts.adult ?? true;
  game = new Game(save);
  told = [];
  woken = 0;
  game.onSave = (byPlayer) => told.push(byPlayer);
  game.subscribe(() => woken++);
  vi.mocked(writeSave).mockClear();
  return game;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis); // the game uses window.setTimeout
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("when a gift is due", () => {
  it("a living creature with a waiting gift and no gift worn, in Adult Mode: due, and the card shows", () => {
    start();
    expect(game.giftDue()).toBe(true);
    expect(game.giftShowing()).toBe(true);
  });

  it("not in Kid Mode, even with a gift waiting in the save (a profile that switched modes): no card", () => {
    start({ adult: false });
    expect(waitingLife(game.save)).not.toBeNull(); // (the Adult Mode retire left it)
    expect([game.giftDue(), game.giftShowing()]).toEqual([false, false]);
  });

  it("not when nothing waits, when the creature already wears a gift, for an egg, or for a dead creature", () => {
    start();
    delete waitingLife(game.save)!.waiting;
    expect(game.giftDue()).toBe(false);

    start();
    game.save.creature!.legacy = { kind: "tint", from: "hollowbloom" };
    expect(game.giftDue()).toBe(false);

    start();
    game.save.phase = "egg";
    expect(game.giftDue()).toBe(false);

    start();
    game.save.phase = "dead";
    expect(game.giftDue()).toBe(false);
  });

  it("still due while the creature sleeps or is away on a job: the choice changes only the creature", () => {
    start();
    game.save.creature!.sleep = "night";
    expect([game.giftDue(), game.giftShowing()]).toEqual([true, true]);
    game.save.creature!.sleep = null;
    game.save.creature!.job = { spot: "meadow", startedAt: T, endsAt: T + 3600_000 };
    expect([game.giftDue(), game.giftShowing()]).toEqual([true, true]);
  });
});

describe("what the card waits behind", () => {
  const rows: Record<string, { on: (g: Game) => void; off: (g: Game) => void }> = {
    "the habitat screen": { on: (g) => g.setScreen("habitat"), off: (g) => g.setScreen("room") },
    "the arena screen": { on: (g) => g.setScreen("arena"), off: (g) => g.setScreen("room") },
    "Decorate mode": { on: (g) => (g.decor = { selected: null, wall: null }), off: (g) => (g.decor = null) },
    "a hatch or evolve scene": { on: (g) => (g.view.moment = { kind: "evolve", time: 0 }), off: (g) => (g.view.moment = null) },
    "a haul card waiting": {
      on: (g) => g.save.hauls.push({ spot: "meadow", at: T, coins: 3, material: "fiber", amount: 1 }),
      off: (g) => (g.save.hauls = []),
    },
    "an open panel": { on: (g) => g.setMenuOpen(true), off: (g) => g.setMenuOpen(false) },
    "a meal in progress": { on: (g) => (g.view.snack = { food: "pellet", x: 0, y: 0 }), off: (g) => (g.view.snack = null) },
  };
  for (const [name, row] of Object.entries(rows)) {
    it(`${name}: the gift stays due, the card is not shown, and it shows again when that ends`, () => {
      start();
      row.on(game);
      expect([game.giftDue(), game.giftShowing()]).toEqual([true, false]);
      row.off(game);
      expect([game.giftDue(), game.giftShowing()]).toEqual([true, true]);
    });
  }

  it("a panel that opens and closes wakes the screens once each way, and one that is already as told wakes nothing", () => {
    start();
    game.setMenuOpen(false);
    expect(woken).toBe(0);
    game.setMenuOpen(true);
    expect([woken, game.menuOpen]).toEqual([1, true]);
    game.setMenuOpen(true);
    expect(woken).toBe(1);
    game.setMenuOpen(false);
    expect([woken, game.menuOpen]).toEqual([2, false]);
  });
});

describe('"Decide later" and the Book\'s "Pass on a gift"', () => {
  it("puts the card away for this creature, wakes the screens, and is not a change the player made (nothing is saved)", () => {
    start();
    const before = JSON.stringify(game.save);
    game.putGiftOff();
    expect([game.giftDue(), game.giftShowing()]).toEqual([true, false]);
    expect(woken).toBe(1);
    vi.advanceTimersByTime(5000);
    expect(told).toEqual([]);
    expect(vi.mocked(writeSave)).not.toHaveBeenCalled();
    expect(JSON.stringify(game.save)).toBe(before);
  });

  it("stays away through ticks, and comes back for another creature (another bornAt) or when the Book asks for it", () => {
    start();
    game.putGiftOff();
    for (let k = 0; k < 30; k++) {
      vi.advanceTimersByTime(1000);
      game.tick();
    }
    expect(game.giftShowing()).toBe(false);
    game.askForGift();
    expect(game.giftShowing()).toBe(true);
    expect(woken).toBeGreaterThan(0);

    game.putGiftOff();
    expect(game.giftShowing()).toBe(false);
    game.save.creature!.bornAt += 1; // another creature hatched
    expect(game.giftShowing()).toBe(true);
  });

  it("a reload is a new Game: the card is back (the choice to wait is view state, never saved)", () => {
    start();
    game.putGiftOff();
    const reloaded = new Game(JSON.parse(JSON.stringify(game.save)));
    expect(reloaded.giftShowing()).toBe(true);
  });
});

describe("choosing on the card (passGift)", () => {
  it("the colour: the creature wears it, the card goes, the creature hops, and a note says what it was given", () => {
    start();
    expect(game.passGift("tint")).toBe("passed");
    expect(game.save.creature!.legacy).toEqual({ kind: "tint", from: "hollowbloom" });
    expect([game.giftDue(), game.giftShowing()]).toEqual([false, false]);
    expect(game.view.pose).toBe("happy");
    expect(game.note).toBe("Hollowbloom's gift: its colour");
    expect(told).toEqual([]); // (the save is due a moment later: the debounce)
    vi.advanceTimersByTime(1000);
    expect(told).toEqual([true]); // (a change the player made: it is saved and sent to the account)
  });

  it("the strength: its stat and +3 in the note", () => {
    start({ trained: { spi: 9 } });
    expect(game.passGift("stat")).toBe("passed");
    expect(game.save.creature!.legacy).toEqual({ kind: "stat", from: "hollowbloom", stat: "spi" });
    expect(game.note).toBe("Hollowbloom's gift: +3 Spirit");
  });

  it("the toy: Bond level 2 in the note", () => {
    start({ bondXp: 800 });
    expect(game.passGift("toy")).toBe("passed");
    expect(game.save.creature!.bond!.xp).toBe(300);
    expect(game.note).toBe("Hollowbloom's gift: Bond level 2");
  });

  it("a creature that sleeps gets the gift and the note, and does not hop out of bed", () => {
    start();
    game.save.creature!.sleep = "night";
    const pose = game.view.pose;
    expect(game.passGift("tint")).toBe("passed");
    expect(game.view.pose).toBe(pose);
    expect(game.note).toBe("Hollowbloom's gift: its colour");
  });

  it("a second tap on a gift (a double tap, or an open copy of the card) changes nothing and says nothing new", () => {
    start();
    expect(game.passGift("tint")).toBe("passed");
    game.clearNote();
    const after = JSON.stringify(game.save);
    expect(game.passGift("stat")).toBe("nothing");
    expect(game.passGift("tint")).toBe("nothing");
    expect(JSON.stringify(game.save)).toBe(after);
    expect(game.note).toBeNull();
  });

  it("a gift the life did not earn is refused, with no note and nothing changed", () => {
    start();
    const before = JSON.stringify(game.save);
    expect(game.passGift("stat")).toBe("not-earned");
    expect(game.passGift("toy")).toBe("not-earned");
    expect(JSON.stringify(game.save)).toBe(before);
    expect(game.note).toBeNull();
  });

  it("in Kid Mode nothing is passed and no note is made", () => {
    start({ adult: false });
    const before = JSON.stringify(game.save);
    expect(game.passGift("tint")).toBe("not-adult");
    expect(JSON.stringify(game.save)).toBe(before);
    expect(game.note).toBeNull();
  });
});

describe("the hatch scene", () => {
  // The Stage is not here: once a frame it calls stepMoment and then noteScene, and so does this.
  function frame(dt: number): void {
    stepMoment(game.view, game.save, dt);
    game.noteScene();
  }

  it("the card waits for a hatch the screen has not seen yet, and for its scene, and shows when the scene is over (the screens are woken then)", () => {
    vi.setSystemTime(T);
    const save = aliveSave("hollowbloom", T);
    save.settings.adultMode = true;
    expect(retireCreature(save, T)).toBe("retired");
    game = new Game(save); // an egg, with a gift waiting
    woken = 0;
    game.subscribe(() => woken++);
    frame(0.016); // the screen has looked at the egg
    forceHatch(game.save, "blip", T); // the egg hatches (the catch-up does the same while the app is closed)
    expect(game.giftDue()).toBe(true);
    expect(game.giftShowing()).toBe(false); // the save has changed and the screen has not started the scene yet
    frame(0.016);
    expect(game.view.moment?.kind).toBe("hatch");
    expect(game.giftShowing()).toBe(false);
    const wokenAtStart = woken;
    expect(wokenAtStart).toBeGreaterThan(0); // (the scene starting woke the screens)
    frame(HATCH.length - 0.5);
    expect(game.view.moment).not.toBeNull();
    expect(game.giftShowing()).toBe(false);
    frame(1); // past the end of the scene
    expect(game.view.moment).toBeNull();
    expect(game.giftShowing()).toBe(true);
    expect(woken).toBeGreaterThan(wokenAtStart); // (the scene ending woke the screens: nothing else would have, for up to a minute)
  });

  it("a creature that evolves in its sleep has no scene: the card is held back until the Stage has seen the new form, and the screens are woken then", () => {
    start();
    frame(0.016); // the screen has looked at the baby
    forceEvolve(game.save, "pebblin", T);
    game.save.creature!.sleep = "night"; // (the catch-up evolved it in its bed)
    game.changed(false); // what tick() does when the catch-up moved the save
    expect(game.giftDue()).toBe(true);
    expect(game.giftShowing()).toBe(false); // the save is ahead of the screen
    woken = 0;
    frame(0.016); // asleep: stepMoment starts no scene, it only takes the new form in
    expect(game.view.moment).toBeNull();
    expect(game.giftShowing()).toBe(true);
    expect(woken).toBe(1); // (and nothing else would have woken the screens for up to a minute)
  });

  it("a game that loads with a creature already alive has no scene to wait for", () => {
    start();
    frame(0.016);
    expect(game.view.moment).toBeNull();
    expect(game.giftShowing()).toBe(true);
  });
});
