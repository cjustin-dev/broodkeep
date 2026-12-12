// The wild creatures a creature of one stage can meet: a fight's foe and a visitor (game/befriend.ts) are drawn from the same list.
// The special is a rare leftover, not a wild kid, and a secret is never a wild creature. Pure data: nothing here reads a save.
import { combatTuning } from "./combat";
import { isSecret } from "./fields";
import { forms } from "./forms";
import { specialId } from "./special";
import { stageOrder } from "../game/types";
import type { Form, Stage } from "../game/types";

// The forms of one stage that a wild creature can be, in the order of the form list (a draw from it must not move when the list is rebuilt).
export function kinOf(stage: Stage): Form[] {
  return Object.values(forms).filter((f) => f.stage === stage && f.id !== specialId && !isSecret(f.id));
}

// Whether a fight (or a visit) can meet this form at all: it is a form of the game, of a stage that can fight, and neither the special nor a secret.
// `kinOf`'s filter for any stage a fight can meet (not before `combatTuning.minStage`). A save's `met` list holds only these (state.ts migrateSave).
export function isMeetable(formId: string): boolean {
  if (!Object.prototype.hasOwnProperty.call(forms, formId)) return false;
  const form = forms[formId]!;
  return stageOrder.indexOf(form.stage) >= stageOrder.indexOf(combatTuning.minStage) && form.id !== specialId && !isSecret(form.id);
}
