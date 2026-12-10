// The sounds of an arena round (docs/adult-sound-plan.md section 16). The round is already laid out in time by art/arena.ts `playback`; the Stage draws it every frame, and asks this
// file which cues belong to the stretch of time since its last frame. Pure: no screen, no audio, no clock.
import type { Playback } from "../art/arena";
import { arenaTimes } from "../data/sounds";
import type { CueId } from "../data/sounds";
import type { BattleEvent } from "../game/combat/battle";

export interface ArenaMoment {
  at: number; // seconds from the start of the round
  id: CueId;
}

// The cue for a blow that lands. A parried blow lands on nothing. My creature's blow is `hit` (`crit` when it was a crit); every blow of the foe is `ouch`.
export function blowCue(event: BattleEvent): CueId {
  if (event.parried) return "parry";
  if (event.actor === "foe") return "ouch";
  return event.crit ? "crit" : "hit";
}

// Every moment of a round, in time order: a guard or a sulk at its start, a special's launch at its start, a blow when it lands, and the end phrase `koPhraseSec` after the knock-out blow.
export function arenaMoments(play: Playback, over: "won" | "lost" | null): ArenaMoment[] {
  const moments: ArenaMoment[] = [];
  for (const step of play.steps) {
    const { event } = step;
    if (event.kind === "guard") moments.push({ at: step.start, id: "guard" });
    else if (event.kind === "sulk") moments.push({ at: step.start, id: "sulk" });
    else if (step.hitAt !== null) {
      if (event.kind === "special") moments.push({ at: step.start, id: "special" });
      moments.push({ at: step.hitAt, id: blowCue(event) });
      if (event.ko && over !== null) moments.push({ at: step.hitAt + arenaTimes.koPhraseSec, id: over === "won" ? "win" : "lose" });
    }
  }
  return moments.sort((a, b) => a.at - b.at);
}

// The cues whose moment is after `from` and not after `to` (seconds into the round), in time order. A moment the frame finds more than `staleSec` after its time is dropped: the picture's own
// burst for it is over by then. The comparison is in whole milliseconds, so a moment exactly 0.25 s old still sounds and one 0.251 s old does not.
export function arenaCuesBetween(play: Playback, over: "won" | "lost" | null, from: number, to: number): CueId[] {
  const staleMs = Math.round(arenaTimes.staleSec * 1000);
  return arenaMoments(play, over)
    .filter((m) => m.at > from && m.at <= to && Math.round((to - m.at) * 1000) <= staleMs)
    .map((m) => m.id);
}
