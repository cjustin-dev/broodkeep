// The one door the game uses to ask for a sound: `cue("eat")`. It hands the id to whatever is installed (audio/index.ts installs the real engine in the
// browser) and does nothing when nothing is. The game's rules and the tests never touch Web Audio, and a sound can never break an action.
import type { CueId } from "../data/sounds";
import type { Stage } from "../game/types";

export type Sink = (id: CueId, voice: Stage | null) => void;

let sink: Sink | null = null;

export function setSink(next: Sink | null): void {
  sink = next;
}

// `voice` is the creature's stage for the three cues that are its own voice; every other cue ignores it.
export function cue(id: CueId, voice: Stage | null = null): void {
  if (!sink) return;
  try {
    sink(id, voice);
  } catch {
    // a sound that fails is silence, never an error in the game
  }
}
