// The Creature Book's record: the forms the player has raised, kept on the save (so it outlives one creature) and added to the moment a
// creature takes a form, whether it hatched into it or grew into it. What the book shows is in data/book.ts and ui/BookPanel.tsx.
import { bookTotal } from "../data/book";
import { getForm } from "../data/forms";
import { isSoft } from "./soft";
import { logEvent } from "./state";
import type { Save } from "./state";

// Note that the player now has a creature of this form. Returns true the first time, false if it was already in the book.
export function discover(save: Save, formId: string, t: number): boolean {
  if (save.book.includes(formId)) return false;
  save.book.push(formId);
  logEvent(save, t, `New in the Creature Book: ${getForm(formId).name} (${save.book.length} of ${bookTotal()})`);
  return true;
}

// What the Book shows as found (docs/befriend-plan.md decision 8): the forms raised, and with Soft Mode on also the forms befriended in a visit. With the switch off it is `book` alone.
// Hints, "Next to find", the star count and the Adult card's Done marks and secret gate keep reading `book` (the raised set): a creature only met was never raised.
export function shownForms(save: Save): Set<string> {
  return new Set(isSoft(save) ? [...save.book, ...save.met] : save.book);
}
