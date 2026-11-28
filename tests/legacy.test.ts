// Legacy (game/legacy.ts, retireCreature / chooseGift / declineGift in game/actions.ts, the gift fields in game/state.ts): a completed life leaves one gift for the next creature.
// The unit side: what a life earns, what waits, what is offered, what each gift does, the refusals, the loader and the words. The screen side (the card, the Book, the pictures) is
// checked in a browser. Expected values are literals, not the functions under test.
import { describe, expect, it } from "vitest";
import { combatTuning } from "../src/data/combat";
import { getForm } from "../src/data/forms";
import { tuning } from "../src/data/tuning";
import { chooseGift, declineGift, retireCreature, startNewEgg } from "../src/game/actions";
import { bondAtLeast, bondLevel } from "../src/game/bond";
import { addTrained, maxHp, statTotal } from "../src/game/combat/stats";
import { forceEvolve, forceHatch, killCreature, spawnEgg } from "../src/game/dev";
import { earnedBy, giftOffers, giftRefusal, legacyText, statNames, waitingLife } from "../src/game/legacy";
import { migrateSave } from "../src/game/state";
import type { Legacy, RetiredLife, Save } from "../src/game/state";
import { HOUR } from "../src/game/time";
import type { CombatStat } from "../src/game/types";
import { aliveSave, at } from "./helpers";

const T = at(10);
const clone = (save: Save): Save => JSON.parse(JSON.stringify(save)) as Save;

interface Life {
  adult?: boolean; // Adult Mode when it retires (the default)
  trained?: Partial<Record<CombatStat, number>>;
  bondXp?: number;
  perfect?: boolean;
}

// An adult that retires, then the baby that hatches after it: the waiting gift is for the baby.
function afterRetire(life: Life = {}): Save {
  const save = aliveSave("hollowbloom", T);
  save.settings.adultMode = life.adult ?? true;
  const c = save.creature!;
  if (life.trained) c.trained = life.trained;
  if (life.bondXp !== undefined) c.bond = { xp: life.bondXp, chain: 0, at: 0 };
  if (life.perfect) c.perfect = true;
  expect(retireCreature(save, T)).toBe("retired");
  forceHatch(save, "blip", T);
  return save;
}

const lastLife = (save: Save): RetiredLife => save.retired[save.retired.length - 1]!;

describe("what a life earns, written when it retires (both modes)", () => {
  it("its most trained stat and the points", () => {
    const save = afterRetire({ trained: { str: 18, spd: 9 } });
    expect(lastLife(save).best).toEqual({ stat: "str", points: 18 });
  });

  it("a tie goes to the first of vit, str, def, spi, spd", () => {
    expect(lastLife(afterRetire({ trained: { spd: 7, spi: 7, vit: 7 } })).best).toEqual({ stat: "vit", points: 7 });
    expect(lastLife(afterRetire({ trained: { spd: 7, spi: 7 } })).best).toEqual({ stat: "spi", points: 7 });
  });

  it("a life that trained nothing leaves no `best` (no key at all)", () => {
    expect("best" in lastLife(afterRetire())).toBe(false);
    expect("best" in lastLife(afterRetire({ trained: { str: 0 } }))).toBe(false);
  });

  it("its Bond level: 299 XP is level 1, 300 is 2, 799 is 2, 800 is 3; no Bond is level 1", () => {
    expect(lastLife(afterRetire({ bondXp: 299 })).bond).toBe(1);
    expect(lastLife(afterRetire({ bondXp: 300 })).bond).toBe(2);
    expect(lastLife(afterRetire({ bondXp: 799 })).bond).toBe(2);
    expect(lastLife(afterRetire({ bondXp: 800 })).bond).toBe(3);
    expect(lastLife(afterRetire()).bond).toBe(1);
  });

  it("Kid Mode writes the same record (only the waiting flag differs)", () => {
    const kid = lastLife(afterRetire({ adult: false, trained: { def: 6 }, bondXp: 800 }));
    expect(kid).toEqual({ formId: "hollowbloom", bornAt: T, retiredAt: T, best: { stat: "def", points: 6 }, bond: 3 });
  });

  it("earnedBy counts the trained points only: the strength gift is not in them", () => {
    const save = aliveSave("hollowbloom", T);
    const c = save.creature!;
    c.trained = { str: 5 };
    c.legacy = { kind: "stat", from: "pebblin", stat: "str" };
    expect(earnedBy(c).best).toEqual({ stat: "str", points: 5 });
  });
});

describe("what waits", () => {
  it("an Adult Mode retire puts `waiting` on the new record, and only on it", () => {
    const save = afterRetire();
    expect(save.retired).toEqual([{ formId: "hollowbloom", bornAt: T, retiredAt: T, bond: 1, waiting: true }]);
    expect(waitingLife(save)).toBe(save.retired[0]);
  });

  it("`waitingLife` is the record that carries the flag, not the newest one", () => {
    const save = aliveSave("hollowbloom", T);
    save.retired = [
      { formId: "honeyfuzz", bornAt: T - 3, retiredAt: T - 2, waiting: true },
      { formId: "murkfang", bornAt: T - 2, retiredAt: T - 1, passed: "tint" },
    ];
    expect(waitingLife(save)).toBe(save.retired[0]);
    delete save.retired[0]!.waiting;
    expect(waitingLife(save)).toBeNull();
  });

  it("a Kid Mode retire leaves nothing waiting", () => {
    const save = afterRetire({ adult: false });
    expect(waitingLife(save)).toBeNull();
    expect("waiting" in lastLife(save)).toBe(false);
  });

  it("a second retire takes `waiting` off the first, once, with a log line: at most one gift waits", () => {
    const save = afterRetire();
    forceEvolve(save, "hollowbloom", T);
    save.creature!.perfect = undefined;
    expect(retireCreature(save, T)).toBe("retired");
    expect(save.retired.map((l) => l.waiting === true)).toEqual([false, true]);
    expect(save.log.filter((l) => l.text === "Hollowbloom's gift was not passed on")).toHaveLength(1);
  });

  it("a Kid Mode retire also takes an older waiting gift off, and leaves none", () => {
    const save = afterRetire();
    forceEvolve(save, "hollowbloom", T);
    save.settings.adultMode = false;
    expect(retireCreature(save, T)).toBe("retired");
    expect(save.retired.map((l) => l.waiting === true)).toEqual([false, false]);
    expect(save.log.some((l) => l.text === "Hollowbloom's gift was not passed on")).toBe(true);
  });
});

describe("what is offered", () => {
  const record = (over: Partial<RetiredLife>): RetiredLife => ({ formId: "hollowbloom", bornAt: T, retiredAt: T, ...over });

  it("the numbers are 5 trained points and Bond level 3, +3 for the whole life, and a Bond that starts at level 2", () => {
    expect(tuning.legacy.statMinTrained).toBe(5);
    expect(tuning.legacy.toyLevel).toBe(3);
    expect(tuning.legacy.statBonus).toBe(3);
    expect(tuning.legacy.toyStartLevel).toBe(2);
  });

  it("the colour is always offered", () => {
    expect(giftOffers(record({}))[0]).toEqual({ kind: "tint", earned: true });
    expect(giftOffers(record({ bond: 1 }))[0]?.earned).toBe(true);
  });

  it("the strength from 5 trained points: 4 is not enough, 5 is", () => {
    expect(giftOffers(record({ best: { stat: "str", points: 4 } }))[1]).toEqual({ kind: "stat", earned: false, stat: "str" });
    expect(giftOffers(record({ best: { stat: "str", points: 5 } }))[1]).toEqual({ kind: "stat", earned: true, stat: "str" });
  });

  it("the toy from Bond level 3: 2 is not enough, 3 is", () => {
    expect(giftOffers(record({ bond: 2 }))[2]).toEqual({ kind: "toy", earned: false });
    expect(giftOffers(record({ bond: 3 }))[2]).toEqual({ kind: "toy", earned: true });
  });

  it("a record with neither field offers the colour only", () => {
    expect(giftOffers(record({})).map((o) => o.earned)).toEqual([true, false, false]);
  });
});

describe("passing a gift on", () => {
  it("the colour: the creature gets it, the life gets its receipt and stops waiting, one log line, the Book is as it was", () => {
    const save = afterRetire();
    const book = [...save.book];
    expect(chooseGift(save, "tint", T)).toBe("passed");
    expect(save.creature!.legacy).toEqual({ kind: "tint", from: "hollowbloom" });
    expect(save.retired[0]).toEqual({ formId: "hollowbloom", bornAt: T, retiredAt: T, bond: 1, passed: "tint" });
    expect(waitingLife(save)).toBeNull();
    expect(save.log.filter((l) => l.text === "Hollowbloom passed on its colour")).toHaveLength(1);
    expect(save.book).toEqual(book);
  });

  it("a perfect life's colour carries the star (gold)", () => {
    const save = afterRetire({ perfect: true });
    chooseGift(save, "tint", T);
    expect(save.creature!.legacy).toEqual({ kind: "tint", from: "hollowbloom", perfect: true });
  });

  it("the strength: +3 on that stat only, and the hit points follow when it is vitality", () => {
    const save = afterRetire({ trained: { str: 18 } });
    const c = save.creature!;
    const before = Object.fromEntries((["vit", "str", "def", "spi", "spd"] as CombatStat[]).map((s) => [s, statTotal(c, s)]));
    expect(chooseGift(save, "stat", T)).toBe("passed");
    expect(c.legacy).toEqual({ kind: "stat", from: "hollowbloom", stat: "str" });
    expect(statTotal(c, "str")).toBe((before.str as number) + 3);
    for (const stat of ["vit", "def", "spi", "spd"] as CombatStat[]) expect(statTotal(c, stat), stat).toBe(before[stat]);
    expect(save.retired[0]?.passed).toBe("stat");

    const vit = afterRetire({ trained: { vit: 9 } });
    const hp = maxHp(vit.creature!);
    chooseGift(vit, "stat", T);
    expect(combatTuning.hpPerVit).toBe(3);
    expect(maxHp(vit.creature!)).toBe(hp + 9);
  });

  it("the strength survives an evolution (trained points are halved, the +3 is not) and is not held back by the training cap", () => {
    const save = afterRetire({ trained: { str: 18 } });
    chooseGift(save, "stat", T);
    const c = save.creature!;
    c.trained = { str: 10 };
    forceEvolve(save, "pebblin", T); // a kid: trained 10 becomes 5
    expect(c.trained).toEqual({ str: 5 });
    expect(c.legacy?.stat).toBe("str");
    expect(statTotal(c, "str")).toBe(getForm("pebblin").baseStats.str + 5 + 3);
    c.trained = { str: combatTuning.trainedCap.kid };
    expect(addTrained(c, "str", 5)).toBe(0); // capped
    expect(statTotal(c, "str")).toBe(getForm("pebblin").baseStats.str + 12 + 3);
  });

  it("the toy: Bond starts at level 2 (300 XP) when it was lower, and stays when it was higher; the chain and the last pet are not touched", () => {
    const save = afterRetire({ bondXp: 800 });
    save.creature!.bond = { xp: 100, chain: 4, at: 777 };
    expect(chooseGift(save, "toy", T)).toBe("passed");
    expect(save.creature!.bond).toEqual({ xp: 300, chain: 4, at: 777 });
    expect(save.creature!.legacy).toEqual({ kind: "toy", from: "hollowbloom" });
    expect(bondLevel(save.creature!)).toBe(2);

    const high = afterRetire({ bondXp: 800 });
    high.creature!.bond = { xp: 1000, chain: 0, at: 0 };
    chooseGift(high, "toy", T);
    expect(high.creature!.bond?.xp).toBe(1000);

    const none = afterRetire({ bondXp: 800 });
    expect(none.creature!.bond).toBeUndefined();
    chooseGift(none, "toy", T);
    expect(none.creature!.bond).toEqual({ xp: 300, chain: 0, at: 0 });
  });

  it("a toy chosen in Adult Mode is still level 2 after Adult Mode is turned off and on again", () => {
    const save = afterRetire({ bondXp: 800 });
    chooseGift(save, "toy", T);
    save.settings.adultMode = false;
    expect(bondAtLeast(save, 2)).toBe(false); // (Kid Mode never shows a Bond)
    expect(bondLevel(save.creature!)).toBe(2); // (the data stays on the creature)
    save.settings.adultMode = true;
    expect(bondAtLeast(save, 2)).toBe(true);
  });

  it("works while the creature is asleep and while it is away on a job", () => {
    const asleep = afterRetire();
    asleep.creature!.sleep = "night";
    expect(chooseGift(asleep, "tint", T)).toBe("passed");
    const away = afterRetire();
    away.creature!.job = { spot: "meadow", startedAt: T, endsAt: T + HOUR };
    expect(chooseGift(away, "tint", T)).toBe("passed");
    expect(away.creature!.job).not.toBeNull();
  });

  it("\"No gift\" sets it aside: nothing waits, no receipt, no gift on the creature", () => {
    const save = afterRetire();
    expect(declineGift(save, T)).toBe("set-aside");
    expect(waitingLife(save)).toBeNull();
    expect("passed" in save.retired[0]!).toBe(false);
    expect(save.creature!.legacy).toBeUndefined();
    expect(chooseGift(save, "tint", T)).toBe("nothing");
  });

  it("a creature that dies before choosing leaves the gift waiting for the next one", () => {
    const save = afterRetire();
    killCreature(save, T);
    expect(waitingLife(save)).not.toBeNull();
    expect(startNewEgg(save, T)).toBe(true);
    expect(waitingLife(save)).not.toBeNull();
    forceHatch(save, "blip", T);
    expect(chooseGift(save, "tint", T)).toBe("passed");
  });

  it("one gift per creature, and a Gen 5 is not stronger than a Gen 2: the next retire carries the earned points, not the gift", () => {
    const save = afterRetire({ trained: { str: 18 } });
    chooseGift(save, "stat", T);
    const c = save.creature!;
    c.trained = { str: 5 };
    forceEvolve(save, "hollowbloom", T); // an adult again, its own 5 trained points (halved by the evolution: 2)
    c.trained = { str: 5 };
    expect(retireCreature(save, T)).toBe("retired");
    expect(lastLife(save).best).toEqual({ stat: "str", points: 5 }); // not 8
    expect(save.creature).toBeNull();
  });
});

describe("what is refused (the save is left as it was)", () => {
  const refused = (save: Save, kind: Parameters<typeof chooseGift>[1], code: string): void => {
    const before = JSON.stringify(save);
    expect(chooseGift(save, kind, T), code).toBe(code);
    expect(JSON.stringify(save), code).toBe(before);
  };

  it("nothing waiting", () => {
    refused(aliveSave("hollowbloom", T), "tint", "not-adult"); // (Kid Mode checks first)
    const adult = aliveSave("hollowbloom", T);
    adult.settings.adultMode = true;
    refused(adult, "tint", "nothing");
  });

  it("an egg, and a dead creature", () => {
    const save = afterRetire();
    const egg = clone(save);
    egg.creature = null;
    egg.phase = "egg";
    egg.egg = { pattern: "speckled", startedAt: T, shavedMinutes: 0 };
    refused(egg, "tint", "unavailable");
    const dead = clone(save);
    killCreature(dead, T);
    refused(dead, "tint", "unavailable");
  });

  it("a gift the life did not earn", () => {
    const save = afterRetire(); // no training, Bond level 1
    refused(save, "stat", "not-earned");
    refused(save, "toy", "not-earned");
  });

  it("a second choice after the first", () => {
    const save = afterRetire({ bondXp: 800 });
    chooseGift(save, "tint", T);
    refused(save, "toy", "nothing");
  });

  it("a creature that already wears a gift", () => {
    const save = afterRetire();
    save.creature!.legacy = { kind: "toy", from: "pebblin" };
    refused(save, "tint", "has-gift");
  });

  it("Kid Mode (the same check as the other adult actions)", () => {
    const save = afterRetire();
    save.settings.adultMode = false;
    refused(save, "tint", "not-adult");
    expect(declineGift(save, T)).toBe("not-adult");
  });

  it("catches the game up first: a creature that died in the time since the last step is not given the gift, and \"No gift\" says the same", () => {
    const later = T + 30 * 24 * HOUR; // (a month of nobody looking after a baby)
    for (const act of [(save: Save) => chooseGift(save, "tint", later), (save: Save) => declineGift(save, later)]) {
      const save = afterRetire();
      expect(act(save)).toBe("unavailable");
      expect(save.phase).toBe("dead");
      expect(waitingLife(save)).not.toBeNull(); // (the gift still waits for the next creature)
      expect(save.creature!.legacy).toBeUndefined();
    }
  });

  it("`giftRefusal` gives the same answers, with no kind for \"No gift\"", () => {
    const save = afterRetire();
    expect(giftRefusal(save, null)).toBeNull();
    expect(giftRefusal(save, "tint")).toBeNull();
    expect(giftRefusal(save, "stat")).toBe("not-earned");
    expect(giftRefusal(save, null)).toBeNull(); // ("No gift" never asks what was earned)
  });
});

describe("two devices (whole save, newest wins, no merge)", () => {
  it("two copies of one save each choose a different gift, and each is self-consistent: one gift, one receipt, nothing waiting", () => {
    const base = afterRetire({ bondXp: 800 });
    const phone = clone(base);
    const tablet = clone(base);
    expect(chooseGift(phone, "toy", T)).toBe("passed");
    expect(chooseGift(tablet, "tint", T)).toBe("passed");
    expect(phone.creature!.legacy?.kind).toBe("toy");
    expect(phone.retired[0]?.passed).toBe("toy");
    expect(tablet.creature!.legacy?.kind).toBe("tint");
    expect(tablet.retired[0]?.passed).toBe("tint");
    for (const save of [phone, tablet]) expect(waitingLife(save)).toBeNull();
  });

  it("a copy that did not choose still has the gift waiting and no gift on its creature, and can choose exactly once", () => {
    const base = afterRetire();
    const other = clone(base);
    chooseGift(base, "tint", T);
    expect(waitingLife(other)).not.toBeNull();
    expect(other.creature!.legacy).toBeUndefined();
    expect(chooseGift(other, "tint", T)).toBe("passed");
    expect(chooseGift(other, "tint", T)).toBe("nothing");
  });
});

describe("the dev panel", () => {
  it("`forceHatch` replaces the creature with one that has no gift, and a waiting gift stays waiting for it", () => {
    const save = afterRetire();
    chooseGift(save, "tint", T);
    forceHatch(save, "blip", T);
    expect(save.creature!.legacy).toBeUndefined();
    const waiting = afterRetire();
    forceHatch(waiting, "pebblin", T);
    expect(waitingLife(waiting)).not.toBeNull();
  });

  it("`forceEvolve` keeps the gift", () => {
    const save = afterRetire();
    chooseGift(save, "tint", T);
    forceEvolve(save, "pebblin", T);
    expect(save.creature!.legacy).toEqual({ kind: "tint", from: "hollowbloom" });
  });

  it("`spawnEgg` leaves a waiting gift waiting", () => {
    const save = afterRetire();
    spawnEgg(save, T);
    expect(waitingLife(save)).not.toBeNull();
  });
});

describe("the loader (migrateSave)", () => {
  const base = (): Save => clone(afterRetire({ trained: { str: 18 }, bondXp: 800 }));
  const load = (edit: (save: Record<string, unknown>) => void): Save => {
    const save = base() as unknown as Record<string, unknown>;
    edit(save);
    return migrateSave(save) as Save;
  };
  const life = (over: Record<string, unknown>): Record<string, unknown> => ({ formId: "hollowbloom", bornAt: 1, retiredAt: 2, ...over });

  it("keeps a whole record, and a save written by this version loads as it was", () => {
    const save = base();
    expect(migrateSave(clone(save))).toEqual(save);
  });

  it("a save from before this slice loads to a literal expected save: the records as they were, no gift anywhere", () => {
    const old = load((s) => {
      s.retired = [{ formId: "hollowbloom", bornAt: 1, retiredAt: 2 }, { formId: "pebblin", bornAt: 3, retiredAt: 4, perfect: true }];
    });
    expect(old.retired).toEqual([
      { formId: "hollowbloom", bornAt: 1, retiredAt: 2 },
      { formId: "pebblin", bornAt: 3, retiredAt: 4, perfect: true },
    ]);
    expect(waitingLife(old)).toBeNull();
    expect(old.creature!.legacy).toBeUndefined();
  });

  it("`waiting` is kept only when it is `true`", () => {
    expect(load((s) => (s.retired = [life({ waiting: true })])).retired[0]?.waiting).toBe(true);
    for (const bad of ["yes", 1, false, null, {}]) expect("waiting" in load((s) => (s.retired = [life({ waiting: bad })])).retired[0]!, String(bad)).toBe(false);
  });

  it("of several records that wait, only the last stays: at most one gift waits", () => {
    const loaded = load((s) => (s.retired = [life({ waiting: true }), life({ waiting: true }), life({})]));
    expect(loaded.retired.map((l) => l.waiting === true)).toEqual([false, true, false]);
    const two = load((s) => (s.retired = [life({ waiting: true }), life({ waiting: true })]));
    expect(two.retired.map((l) => l.waiting === true)).toEqual([false, true]);
  });

  it("`passed` is one of the three kinds; a bad one is dropped alone; a gift that was given is not still waiting", () => {
    expect(load((s) => (s.retired = [life({ passed: "stat" })])).retired[0]?.passed).toBe("stat");
    // (the record that was given is the LAST one here: only the last record that waits keeps the flag, so it is the one a loader that let `waiting` stand beside `passed` would show)
    const loaded = load((s) => (s.retired = [life({ passed: "luck", waiting: true }), life({ passed: "tint", waiting: true })]));
    expect(loaded.retired[0]).toEqual({ formId: "hollowbloom", bornAt: 1, retiredAt: 2, waiting: true }); // (the bad `passed` goes, the rest stays)
    expect(loaded.retired[1]).toEqual({ formId: "hollowbloom", bornAt: 1, retiredAt: 2, passed: "tint" });
  });

  it("`waiting` goes when the living creature already wears a gift", () => {
    const loaded = load((s) => {
      s.retired = [life({ waiting: true })];
      (s.creature as Record<string, unknown>).legacy = { kind: "toy", from: "pebblin" };
    });
    expect(waitingLife(loaded)).toBeNull();
    expect(loaded.creature!.legacy).toEqual({ kind: "toy", from: "pebblin" });
  });

  it("`best` needs a combat stat and a positive whole number of points; a bad one is dropped alone", () => {
    expect(load((s) => (s.retired = [life({ best: { stat: "spd", points: 3 } })])).retired[0]?.best).toEqual({ stat: "spd", points: 3 });
    for (const bad of [{ stat: "luck", points: 3 }, { stat: "str", points: 0 }, { stat: "str", points: -2 }, { stat: "str", points: 2.5 }, { stat: "str", points: "3" }, { points: 3 }, "str", 7, null, []]) {
      const loaded = load((s) => (s.retired = [life({ best: bad, bond: 2 })]));
      expect("best" in loaded.retired[0]!, JSON.stringify(bad)).toBe(false);
      expect(loaded.retired[0]?.bond, JSON.stringify(bad)).toBe(2); // (the rest of the record stays)
    }
  });

  it("`bond` is a whole number from 1 to 10; a bad one is dropped alone", () => {
    for (const good of [1, 2, 10]) expect(load((s) => (s.retired = [life({ bond: good })])).retired[0]?.bond, String(good)).toBe(good);
    for (const bad of [0, 11, -1, 2.5, "2", null, NaN]) {
      const loaded = load((s) => (s.retired = [life({ bond: bad, perfect: true })]));
      expect("bond" in loaded.retired[0]!, String(bad)).toBe(false);
      expect(loaded.retired[0]?.perfect, String(bad)).toBe(true);
    }
  });

  it("a record that is not well-formed is dropped, and the flags of the others stay on their own records (no index to move)", () => {
    const loaded = load((s) => (s.retired = [{ formId: 5 }, null, life({ waiting: true, bond: 2 }), "x", life({ passed: "toy" })]));
    expect(loaded.retired).toEqual([
      { formId: "hollowbloom", bornAt: 1, retiredAt: 2, bond: 2, waiting: true },
      { formId: "hollowbloom", bornAt: 1, retiredAt: 2, passed: "toy" },
    ]);
  });

  it("a creature's gift: each kind whole, or none", () => {
    const legacyOf = (raw: unknown): Legacy | undefined => load((s) => ((s.creature as Record<string, unknown>).legacy = raw)).creature!.legacy;
    expect(legacyOf({ kind: "tint", from: "pebblin" })).toEqual({ kind: "tint", from: "pebblin" });
    expect(legacyOf({ kind: "tint", from: "pebblin", perfect: true })).toEqual({ kind: "tint", from: "pebblin", perfect: true });
    expect(legacyOf({ kind: "stat", from: "pebblin", stat: "def" })).toEqual({ kind: "stat", from: "pebblin", stat: "def" });
    expect(legacyOf({ kind: "toy", from: "pebblin" })).toEqual({ kind: "toy", from: "pebblin" });
    expect(legacyOf({ kind: "tint", from: "a-form-from-the-future" })).toEqual({ kind: "tint", from: "a-form-from-the-future" }); // (the form may be newer)
  });

  it("a creature's gift: `perfect` is kept only when it is `true`, and only on the colour", () => {
    const legacyOf = (raw: unknown): Legacy | undefined => load((s) => ((s.creature as Record<string, unknown>).legacy = raw)).creature!.legacy;
    for (const bad of ["yes", 1, false, null]) expect(legacyOf({ kind: "tint", from: "pebblin", perfect: bad }), String(bad)).toEqual({ kind: "tint", from: "pebblin" });
    expect(legacyOf({ kind: "toy", from: "pebblin", perfect: true })).toEqual({ kind: "toy", from: "pebblin" });
    expect(legacyOf({ kind: "stat", from: "pebblin", stat: "str", perfect: true })).toEqual({ kind: "stat", from: "pebblin", stat: "str" });
  });

  it("a creature's gift: a bad kind, a missing or bad stat for the strength, or a `from` that is not a string is dropped", () => {
    const legacyOf = (raw: unknown): Legacy | undefined => load((s) => ((s.creature as Record<string, unknown>).legacy = raw)).creature!.legacy;
    for (const bad of [{ kind: "luck", from: "pebblin" }, { kind: "stat", from: "pebblin" }, { kind: "stat", from: "pebblin", stat: "luck" }, { kind: "tint", from: 5 }, { kind: "tint" }, { from: "pebblin" }, 5, "tint", [], null]) {
      expect(legacyOf(bad), JSON.stringify(bad)).toBeUndefined();
    }
  });

  it("a hostile save never throws (JSON-shaped input only: a saved game comes out of JSON.parse)", () => {
    const hostile = JSON.parse(
      JSON.stringify([
        null, 5, "x", [], {},
        { formId: "a", bornAt: 1, retiredAt: 2, best: [], bond: {}, passed: [], waiting: [] },
        { formId: "a", bornAt: 1, retiredAt: 2, best: { stat: {}, points: [] } },
        { formId: "a", bornAt: 1, retiredAt: 2, best: { stat: "str", points: 1e308 }, bond: 1e308 },
        { formId: "a", bornAt: 1, retiredAt: 2, best: { __proto__: { stat: "str", points: 3 } } },
      ]),
    );
    expect(() => load((s) => (s.retired = hostile))).not.toThrow();
    for (const raw of [null, 5, "x", [], { kind: {}, from: [] }, { kind: "stat", from: "a", stat: [] }, { kind: "tint", from: "a", perfect: {} }]) {
      expect(() => load((s) => ((s.creature as Record<string, unknown>).legacy = raw)), JSON.stringify(raw)).not.toThrow();
    }
  });
});

describe("the words", () => {
  // The copy rule (Spec 8: no word of loss or failure): whole words, any case. The same list as the Perfect test's (the Retire test's with the words of failure added).
  const banned = /\b(sacrifice|release|lose|lost|loss|delete|die|death|forever|gone|fail|failed|failure|wrong|bad|poor|worse|ruined|miss|missed)\b/i;
  const names = ["Pebblin", "Hollowbloom", "Murkfang", "A creature"];
  const life: RetiredLife = { formId: "pebblin", bornAt: T, retiredAt: T, best: { stat: "str", points: 3 }, bond: 2 };

  it("the scan catches a banned word and lets longer words through", () => {
    expect(banned.test("a Forever gift")).toBe(true);
    expect(banned.test("Foreverlasting")).toBe(false);
  });

  it("no string a gift says or shows holds a banned word", () => {
    const strings: string[] = [
      legacyText.perfectColour,
      legacyText.star,
      legacyText.later,
      legacyText.none,
      legacyText.passButton,
      legacyText.effect.toy,
      ...Object.values(legacyText.title),
      ...Object.values(statNames),
    ];
    for (const name of names) {
      strings.push(legacyText.heading(name), legacyText.intro(name), legacyText.effect.tint(name), legacyText.waiting(name), legacyText.retireGift(name), legacyText.logNotPassed(name), legacyText.logNone(name));
      for (const other of names) strings.push(legacyText.retireOlder(other, name));
      for (const kind of ["tint", "stat", "toy"] as const) {
        strings.push(legacyText.passed(kind, name, "spd"), legacyText.logPassed(kind, name), legacyText.gave(kind));
        strings.push(legacyText.wears({ kind, from: "pebblin", stat: "def" }));
      }
    }
    for (const stat of ["vit", "str", "def", "spi", "spd"] as CombatStat[]) strings.push(legacyText.effect.stat(stat));
    for (const kind of ["stat", "toy"] as const) strings.push(legacyText.unearned(kind, life), legacyText.unearned(kind, { formId: "pebblin", bornAt: T, retiredAt: T }));
    expect(strings.length).toBeGreaterThan(60);
    for (const text of strings) expect(banned.test(text), text).toBe(false);
  });

  it("the sentences the card shows, as written (a literal for each kind)", () => {
    expect(legacyText.heading("Pebblin")).toBe("A gift from Pebblin");
    expect(legacyText.effect.stat("str")).toBe("+3 Strength for its whole life.");
    expect(legacyText.effect.toy).toBe("Your creature's Bond starts at level 2.");
    expect(legacyText.unearned("toy", { formId: "pebblin", bornAt: T, retiredAt: T, bond: 2 })).toBe("Needs Bond level 3; this life reached 2");
    expect(legacyText.unearned("stat", { formId: "pebblin", bornAt: T, retiredAt: T })).toBe("Needs 5 trained points in one stat; this life trained none");
    expect(legacyText.unearned("stat", life)).toBe("Needs 5 trained points in one stat; this life trained Strength 3");
    expect(legacyText.unearned("toy", { formId: "pebblin", bornAt: T, retiredAt: T })).toBe("Needs Bond level 3");
    expect(legacyText.passed("stat", "Pebblin", "spd")).toBe("Pebblin's gift: +3 Speed");
    expect(legacyText.passed("toy", "Pebblin")).toBe("Pebblin's gift: Bond level 2");
    expect(legacyText.passed("tint", "Pebblin")).toBe("Pebblin's gift: its colour");
    expect(legacyText.intro("Pebblin")).toBe("Pass one gift from Pebblin's life on to your new creature.");
    expect(legacyText.wears({ kind: "toy", from: "pebblin" })).toBe("Gift from Pebblin: its favourite toy, Bond started at level 2");
    expect(legacyText.retireGift("Hollowbloom")).toBe("When the new egg hatches, you can pass one gift from Hollowbloom's life on to it.");
  });
});
