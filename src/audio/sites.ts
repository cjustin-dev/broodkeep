// Which cue a graded tap or a result gets (docs/adult-sound-plan.md section 16.2). Plain tables and one word test, so the screens only look the answer up and the tests can pin each row.
// Each table is keyed by the judge the screen shows for the same tap (`data-judge`), so a sound and its line over the track cannot disagree.
import type { CueId } from "../data/sounds";
import type { Band } from "../data/training";
import type { OfferResult } from "../game/befriend";
import type { RhythmSaid } from "../game/rhythm";
import type { StackJudge } from "../game/stack";

// Rhythm Grove: a note hit on the beat, a note hit near it; a tap with no note near it (a stray) and a note that went by (a miss) are both a whiff.
export const rhythmCue: Record<RhythmSaid["judge"], CueId> = { perfect: "perfect", good: "good", stray: "miss", miss: "miss" };

// Stack & Balance: a block lost and forgiven (a wobble) is a whiff; the stack falling is its own sound.
export const stackCue: Record<StackJudge, CueId> = { perfect: "perfect", good: "good", wobble: "miss", topple: "topple" };

// A visit (game/befriend.ts): the wanted food is eaten, any other food is a polite no, the third heart is a gift. No new sounds.
export const meetingCue: Record<OfferResult, CueId> = { right: "eat", wrong: "refuse", friend: "gift" };

// The phrase for a counted run, by its band.
export const bandCue: Record<Band, CueId> = { bronze: "band-bronze", silver: "band-silver", gold: "band-gold" };

// The arena's timing pad says a word after a round (game/combat/timing.ts `timingWord`): "Perfect attack", "Good guard", "Early", "Late", a sulk's line or nothing.
// Only the first two are sounds: a tap outside the Good window gets no sound, so a sound never scolds.
export function timingCue(word: string | null): CueId | null {
  if (word === null) return null;
  if (word.startsWith("Perfect ")) return "perfect";
  if (word.startsWith("Good ")) return "good";
  return null;
}
