// Legacy: what a completed life passes on to the next creature (docs/adult-a4-plan.md section 18). A life that retires leaves ONE gift for the creature that hatches next: its
// colour, its strength (+3 on its most trained stat) or its favourite toy (the Bond head start). This file holds the rules and every word of it, so the screen and the tests read
// the same strings. Pure: no screen code. The words follow the spec's copy rule ("retire, complete, pass on", never a word of loss).

import { STATS } from "../data/forms/stats";
import { tuning } from "../data/tuning";
import { bondLevel, bondOf, isAdultSave } from "./bond";
import { formName } from "./retire";
import type { Creature, GiftKind, Legacy, RetiredLife, Save } from "./state";
import type { CombatStat } from "./types";

export const giftKinds: GiftKind[] = ["tint", "stat", "toy"];

export const statNames: Record<CombatStat, string> = { vit: "Vitality", str: "Strength", def: "Defense", spi: "Spirit", spd: "Speed" };

// What a creature earned over its life, written on its record when it retires: its most trained stat and the points (the first of vit, str, def, spi, spd on a tie; nothing when it
// trained nothing) and its Bond level. The gift it was given is not in `trained`, so it never counts here: a gift is not passed on again.
export function earnedBy(c: Creature): { best?: { stat: CombatStat; points: number }; bond: number } {
  let best: { stat: CombatStat; points: number } | undefined;
  for (const stat of STATS) {
    const points = c.trained?.[stat] ?? 0;
    if (points > (best?.points ?? 0)) best = { stat, points };
  }
  return { ...(best ? { best } : {}), bond: bondLevel(c) };
}

// The life whose gift is waiting for the living creature, or null. A record is found by its flag, not by its place in the list.
export function waitingLife(save: Save): RetiredLife | null {
  return save.retired.find((life) => life.waiting === true) ?? null;
}

export interface Offer {
  kind: GiftKind;
  earned: boolean;
  stat?: CombatStat; // the strength: the stat that gets the bonus
}

// The three gifts and which of them this life earned: the colour always; the strength when its most trained stat had `statMinTrained` points; the toy when its Bond reached `toyLevel`.
// A record with no `best` trained nothing, and one with no `bond` earned no toy.
export function giftOffers(life: RetiredLife): Offer[] {
  const t = tuning.legacy;
  return [
    { kind: "tint", earned: true },
    { kind: "stat", earned: (life.best?.points ?? 0) >= t.statMinTrained, ...(life.best ? { stat: life.best.stat } : {}) },
    { kind: "toy", earned: (life.bond ?? 0) >= t.toyLevel },
  ];
}

export type GiftRefusal = "not-adult" | "unavailable" | "nothing" | "has-gift" | "not-earned";

// Why this gift cannot be passed on now, in the order the action checks: Adult Mode only, no living creature, nothing waiting, the creature already wears a gift, the life did not earn it.
// With no `kind` it asks the same for the "No gift" button. `save` must already be caught up to now.
export function giftRefusal(save: Save, kind: GiftKind | null): GiftRefusal | null {
  if (!isAdultSave(save)) return "not-adult";
  const c = save.creature;
  if (save.phase !== "alive" || !c) return "unavailable";
  const life = waitingLife(save);
  if (!life) return "nothing";
  if (c.legacy) return "has-gift";
  if (kind !== null && !giftOffers(life).some((offer) => offer.kind === kind && offer.earned)) return "not-earned";
  return null;
}

// What the creature has been given, built from the life that gave it.
export function legacyOf(life: RetiredLife, kind: GiftKind): Legacy {
  if (kind === "stat") return { kind, from: life.formId, stat: life.best?.stat ?? "str" }; // (only asked for a life that earned it, which has `best`)
  if (kind === "tint") return { kind, from: life.formId, ...(life.perfect === true ? { perfect: true as const } : {}) };
  return { kind, from: life.formId };
}

// The Bond a creature starts with when it is given the toy: the XP of level `toyStartLevel`, never less than it has.
export function toyXp(c: Creature): number {
  return Math.max(bondOf(c).xp, tuning.bond.levelAt[tuning.legacy.toyStartLevel - 1] as number);
}

const kindNames: Record<GiftKind, string> = { tint: "its colour", stat: "its strength", toy: "its favourite toy" };

export const legacyText = {
  heading: (name: string) => `A gift from ${name}`,
  intro: (name: string) => `Pass one gift from ${name}'s life on to your new creature.`,
  title: { tint: "Its colour", stat: "Its strength", toy: "Its favourite toy" } as Record<GiftKind, string>,
  effect: {
    tint: (name: string) => `Your creature wears ${name}'s colour for its whole life. Looks only.`,
    stat: (stat: CombatStat) => `+${tuning.legacy.statBonus} ${statNames[stat]} for its whole life.`,
    toy: `Your creature's Bond starts at level ${tuning.legacy.toyStartLevel}.`,
  },
  perfectColour: "A perfect life: the colour is gold.",
  star: "Perfect life",
  // A gift the life did not earn: what it needed, and what this life had when there is a figure for it.
  unearned: (kind: GiftKind, life: RetiredLife): string => {
    if (kind === "stat") {
      const need = `Needs ${tuning.legacy.statMinTrained} trained points in one stat`;
      return life.best ? `${need}; this life trained ${statNames[life.best.stat]} ${life.best.points}` : `${need}; this life trained none`;
    }
    const need = `Needs Bond level ${tuning.legacy.toyLevel}`;
    return life.bond !== undefined ? `${need}; this life reached ${life.bond}` : need;
  },
  later: "Decide later",
  none: "No gift",
  passButton: "Pass on a gift",
  passed: (kind: GiftKind, name: string, stat?: CombatStat): string => {
    if (kind === "stat" && stat) return `${name}'s gift: +${tuning.legacy.statBonus} ${statNames[stat]}`;
    if (kind === "toy") return `${name}'s gift: Bond level ${tuning.legacy.toyStartLevel}`; // (short: the note sits over the room, under the Decorate button)
    return `${name}'s gift: its colour`;
  },
  logPassed: (kind: GiftKind, name: string): string => `${name} passed on ${kindNames[kind]}`,
  logNotPassed: (name: string): string => `${name}'s gift was not passed on`,
  logNone: (name: string): string => `${name}'s gift was set aside`,
  // The Book's "This creature" line, in Adult Mode: what the creature was given.
  wears: (legacy: Legacy, soft = false): string => {
    const name = formName(legacy.from, soft);
    if (legacy.kind === "stat" && legacy.stat) return `Gift from ${name}: +${tuning.legacy.statBonus} ${statNames[legacy.stat]}`;
    if (legacy.kind === "toy") return `Gift from ${name}: its favourite toy, Bond started at level ${tuning.legacy.toyStartLevel}`;
    return `Gift from ${name}: its colour`;
  },
  waiting: (name: string) => `${name} left a gift for your new creature.`,
  // The Completed lives row, in Adult Mode: what the life gave.
  gave: (kind: GiftKind): string => `Passed on ${kindNames[kind]}`,
  // The retire card, in Adult Mode.
  retireGift: (name: string) => `When the new egg hatches, you can pass one gift from ${name}'s life on to it.`,
  retireOlder: (older: string, name: string) => `${older}'s gift has not been passed on yet; if ${name} retires now it will not be.`,
};
