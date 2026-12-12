// Soft Mode (docs/soften-plan.md): a per-player switch, saved in the save like Adult Mode. It changes how a state is shown (faces, the words and picture for a
// creature that ran out of care, nicknames), never the state: care.ts, sim.ts and actions.ts do not read it.
import type { Save } from "./state";

// Soft Mode is on only when the saved setting is exactly `true` (a missing field, or any other value, is off).
export const isSoft = (save: Save): boolean => save.settings.softMode === true;
