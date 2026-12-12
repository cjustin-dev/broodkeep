// Befriending visitors (docs/befriend-plan.md): a Soft Mode player meets a wild creature without a fight. The visitor shows one food it wants; three right offers
// make a friend. The rules are here, with no screen code; `Game` (ui/game.ts) holds the open visit (`Game.meeting`), which is never saved. Only a finished visit changes the save.
// The words here are "meeting": the code already says `Visit` for the Adult Mode field visit (tappables.ts), and the two never share state.
import { kinOf } from "../data/kin";
import { getForm } from "../data/forms";
import { tuning } from "../data/tuning";
import { fightRefusal } from "./combat/fight";
import type { FightRefusal } from "./combat/fight";
import { menuOf } from "./growth";
import { formName } from "./retire";
import { clamp, logEvent } from "./state";
import type { Creature, Save } from "./state";
import type { Rng } from "./rng";
import type { FoodId, Stage } from "./types";

// An open visit: who came, what it wants and how many hearts it has. `bornAt` and `formId` are the player's creature that began it (an evolution or a new egg ends it).
// `card` is set after the third heart: the friend card the visit stays open showing until a tap after its guard closes it.
export interface Meeting {
  bornAt: number;
  formId: string;
  visitor: string;
  wish: FoodId;
  hearts: number;
  rng: Rng; // the visit's own generator: it never touches the save's `rngState`, so a visit changes no later fight
  card: { repeat: boolean; shownAt: number } | null; // `shownAt` is on the performance clock (ms), as the timed fight's result card is
}

// What an offer said: the wanted food, any other food, or the wanted food that was the third heart.
export type OfferResult = "right" | "wrong" | "friend";

// What `Game.startMeeting` says, in the order it checks. `"tired"` is never one of them: a visit costs no energy.
export type StartMeetingResult = "started" | "soft-off" | "no-creature" | "open" | "elsewhere" | Exclude<FightRefusal, "tired">;

// Why this creature cannot have a visitor right now (the order of a fight's reasons: job, asleep, sick, too young), or null. "tired" does not refuse.
export function meetingRefusal(c: Creature): Exclude<FightRefusal, "tired"> | null {
  const r = fightRefusal(c);
  return r === "tired" ? null : r;
}

// The foods the visitor can ask for: this player's creature's own tray without the treat, so every wish is on a button the player has.
export function wishOptions(c: Creature): FoodId[] {
  return menuOf(c).filter((f) => f !== "treat");
}

// The next wish, drawn with the visit's own generator: never the food just given when there are two or more to pick from (with one, pellets, it repeats).
export function nextWish(rng: Rng, options: FoodId[], last: FoodId | null): FoodId {
  const pool = options.length >= 2 && last !== null ? options.filter((f) => f !== last) : options;
  return rng.pick(pool);
}

// A visitor of the player's creature's own stage, from the same list a fight draws its foe from.
export function pickVisitor(rng: Rng, stage: Stage): string {
  return rng.pick(kinOf(stage)).id;
}

// A visit for this creature, with a generator made from `seed`. The first wish is drawn after the visitor, from the same generator.
export function newMeeting(c: Creature, rng: Rng): Meeting {
  const visitor = pickVisitor(rng, getForm(c.formId).stage);
  return { bornAt: c.bornAt, formId: c.formId, visitor, wish: nextWish(rng, wishOptions(c), null), hearts: 0, rng, card: null };
}

// Whether a tap on the friend card counts yet: a double tap on the third food must not put the card away unseen.
export function cardTapAllowed(shownAtMs: number, nowMs: number): boolean {
  return nowMs - shownAtMs >= tuning.befriend.cardGuardMs;
}

// The third heart: the creature's happiness goes up (to its maximum), and the first friendship with this form is remembered, pays coins and is logged.
// Returns whether this form had been befriended before (the card says "came to visit again"). A repeat pays the happiness only.
export function payFriend(save: Save, c: Creature, visitor: string, nowMs: number): { repeat: boolean } {
  c.stats.happiness = clamp(c.stats.happiness + tuning.befriend.happiness);
  if (save.met.includes(visitor)) return { repeat: true };
  save.met.push(visitor);
  save.coins += tuning.befriend.coins;
  logEvent(save, nowMs, `Made friends with ${formName(visitor)}`);
  return { repeat: false };
}
