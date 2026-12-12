// What the clock does without a tap: a call starts, the creature falls asleep or wakes, it dies. `Game.changed()` takes a snapshot of the save each time and asks
// which cue, if any, the step from the last snapshot deserves (docs/adult-sound-plan.md, 2.4). Pure: no audio here.
import { soundTuning } from "../data/sounds";
import type { CueId } from "../data/sounds";
import { forms } from "../data/forms";
import { MINUTE } from "../game/time";
import type { CallKind, Phase, Save } from "../game/state";
import type { Stage } from "../game/types";

export interface Snap {
  phase: Phase;
  bornAt: number | null; // the living creature (a new one is not "a call began")
  call: CallKind | null;
  asleep: boolean;
  at: number; // save.lastSimulatedAt: how far the game clock has run
}

export function snapOf(save: Save): Snap {
  const c = save.phase === "alive" ? save.creature : null;
  return { phase: save.phase, bornAt: c ? c.bornAt : null, call: c ? c.call : null, asleep: c ? c.sleep !== null : false, at: save.lastSimulatedAt };
}

// The one cue for a step, by priority: a death, a waking, a falling asleep, a new call. Nothing when the clock moved back or more than
// `liveJumpMinutes` forward in one step: that is a catch-up after the app was closed, a skip, a sped-up clock or a saved game from another device,
// and the player did not watch it happen. Nothing either when it is another creature (a hatch, a retire) or the phase changed some other way.
export function cueBetween(before: Snap, after: Snap, soft = false): CueId | null {
  const moved = after.at - before.at;
  if (moved < 0 || moved > soundTuning.liveJumpMinutes * MINUTE) return null;
  if (before.phase === "alive" && after.phase === "dead") return soft ? "lights-out" : "died"; // Soft Mode: the bedtime lullaby, not the goodbye
  if (before.phase !== "alive" || after.phase !== "alive" || before.bornAt !== after.bornAt) return null;
  if (before.asleep && !after.asleep) return "wake";
  if (!before.asleep && after.asleep) return "lights-out";
  if (after.call !== null && after.call !== before.call) return `call-${after.call}`;
  return null;
}

// The stage of the living creature, which pitches its own cues; null for an egg, a death or a form the game does not know.
export function voiceOf(save: Save): Stage | null {
  if (save.phase !== "alive" || !save.creature) return null;
  return forms[save.creature.formId]?.stage ?? null;
}
