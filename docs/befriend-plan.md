# Befriending visitors and the Book's "met" (plan, version 1, 2026-12-12)

Branch `befriend-visitors`, off `origin/main` bb42876 (PR #69, Soft Mode, merged). Started on the owner's "start the Picker suggestion and befriending" (2026-12-12).
Nothing here is built. A planned value is written "will"; behaviour nobody ran is written "not tried". Every code fact below was read in the code at bb42876
on 2026-12-12 (file and line given); the picks in section 3 are mine, under the owner's standing order of 2026-11-25 ("build out the rest") and 2026-11-28
("a beautiful, engaging game"), and the owner can change any of them (section 7).

What the spec already says (all in `CLAUDE.md`): line 231, "**Befriend visitors (soften mode option):** a wild creature can become a visitor you feed
and befriend instead of fighting, using the same art and data with different rules."; line 227, the Book "In soften mode ... reads as 'forms you have met'";
line 260, Phase 7 ends with "visitor befriending for soften mode". `docs/decisions.md:614` says befriending waits for soften mode (now built), and
`docs/soften-plan.md` section 1 left both for "their own slice". That is the whole spec: there is no design for the rules, the screen or the save field.

## 1. Scope

A Soft Mode player (`save.settings.softMode === true`, `src/game/soft.ts:6`) gets a way to meet a wild creature without a fight:

1. **A visit.** A third button on the Arena screen. A wild creature of the player's own stage arrives (the same draw a fight uses), shows a food it would like,
   and the player offers foods. Three right offers make a friend. A wrong offer is a polite no, never a loss: the visitor stays, nothing is spent, nothing is lost.
2. **A friend is remembered.** The form goes into a new list on the save, `met`.
3. **The Book says "met".** With Soft Mode on, a form that was raised or befriended is filled in, and the Book's words say "met" (CLAUDE.md:227).

Not in: any ambient visitors in the room or a field (nobody asked; its own idea), a new picture or icon (section 3, decision 9), removing the Fight button (decision 1),
new sounds (decision 10), a server or D1 change (the list lives inside the save JSON, as `book` does), play limits, and anything for a profile with Soft Mode off.

## 2. What is there now (read in the code at bb42876, 2026-12-12)

- **The Arena is a screen of its own** (`Screen = "room" | "habitat" | "arena"`, `src/ui/game.ts:58`). Its idle buttons are in `src/ui/ArenaBar.tsx`: Kid Mode has one
  big Fight button (picture only, `ArenaBar.tsx:323-336`), Adult Mode has Fight and Train with a word under each (`:305-321`).
- **A fight is not saved.** It lives on `Game.arena` (`game.ts:95`); closing the app forgets it, and only `endFight` writes the save (`actions.ts:344`).
  `game.ts:760` clears it when the creature is gone or has evolved. A visit will follow the same rule.
- **Who a creature meets in a fight:** `beginFight` (`src/game/combat/fight.ts:41-61`) draws one form of the creature's own stage that is not the special and not a secret
  (`kin`, `fight.ts:45`; `specialId` is "dustpuff", `src/data/special.ts:3`; `isSecret`, `src/data/fields.ts:103`), using the save's own random generator. A visit will use the same `kin`
  through one shared helper, so a visitor is always something a fight could have met.
- **Nothing else depends on fighting.** `grep` for `counters.wins`, `counters.battles` and `rung` outside `fight.ts` finds only the HUD line, the arena picture, the dev panel and the
  per-evolution reset (`sim.ts:144`): growth does not read wins. A fight pays coins, a material, a trained stat, and counts for a "fight" request on the Adult Mode board
  (`src/game/requests.ts:59`, `:83`, `:200`). So a Soft Mode player who never fights loses coins and training, not growth.
- **Foods.** The tray for a creature is `menuOf` (`src/game/growth.ts:51`): pellets, the three foods of its own field, and the treat. Foods are unlimited (`src/data/foods.ts:1`).
- **The Book** is `Save.book`: the forms the player has *raised*, in order, no duplicates (`src/game/state.ts:151`; `discover`, `src/game/book.ts`). A cell is "found" when its id is in it
  (`src/ui/BookPanel.tsx:277`); hints and "Next to find" read it too. Soft Mode changes only names there today.
- **A new save field is added in `migrateSave`** and the version stays 3 (`state.ts:279-289`: `book`, `retired`, `perfect` each have a line that keeps only valid ids).
- **Sounds** are 42 named cues (`src/data/sounds.ts:19`), including `eat`, `refuse`, `gift`, `coin` and `win`, looked up through tables so the screens never invent one
  (`src/audio/sites.ts`).
- **Icons:** there is no heart (`IconName`, `src/art/sprites.ts:25`); `happiness`, `star` and the food icons exist.

## 3. Decisions (mine; defaults stand unless the owner says otherwise)

1. **A visit is added next to Fight, not instead of it.** CLAUDE.md:231 says "instead of fighting"; taking Fight away from a Soft Mode player would also take their coins from fights, their
   training and their "fight" requests (section 2). Soft Mode already makes a fight gentle (nobody dies, "needs a rest"). So in Soft Mode the Arena shows Visit and Fight; with it off nothing changes.
2. **Who may visit:** the same as who may fight, except energy. A creature that is away on a job, asleep, sick or a baby cannot (`fightRefusal`, `fight.ts:23`, without the "tired" rule), and a visit costs no energy.
3. **The visitor** is drawn by the fight's own rule (`kin`, section 2), with its soft look and, where it has one, its nickname (`formName(id, true)`). It is not a creature the player owns: no Book "raised", no stats.
4. **How a friend is made.** The visitor shows one food it wants, as a picture in a bubble, chosen from the player's own tray without the treat (pellets and the field's three foods; so the player always has it).
   Offering that food gives one heart and the visitor picks its next wish; any other food gives a "no, thank you" and nothing else. Three hearts make a friend. There is no timer, no limit and no penalty.
5. **A visit is not saved until it ends.** Hearts live on the screen like a fight's rounds. Leaving early (the Run button's place) costs nothing and forgets the hearts. Finishing writes the save once.
6. **What a finished visit pays (numbers will be tuned, in `src/data/tuning.ts`):** the creature's happiness goes up a little (the visit was nice); the first friendship with a form also pays a few coins and adds the form to `met`.
   A repeat visit from a friend pays the happiness only (no coin farming). The starting numbers will be 10 happiness, and `befriendCoins` = 5 coins once per form (mine; the owner may change them).
7. **The save field:** `Save.met: string[]` (form ids, first-befriended order, no duplicates, only ids of forms a fight can meet, at most one per form: 65 at most). Version stays 3; `migrateSave` adds `[]` and keeps only valid ids (as `perfect` does). It is never shown to a profile with Soft Mode off,
   and it is kept when Soft Mode is turned off.
8. **The Book with Soft Mode on:** a form is found when it is in `book` or in `met`; its cell shows the picture and name as today. The card's line says "You met this one" for a form that was only befriended and keeps "raised" for a raised one;
   the count line says "met" with the number of forms raised or befriended. Hints and "Next to find" keep reading `book` only (a friend does not unlock a hint: it was not raised). With Soft Mode off the Book is unchanged.
9. **No new art.** The visitor is the fight's own picture of that form, standing on the right where the foe stands. The wanted food is a bubble with the food's icon (the same `drawBubble` the arena uses for "tree" and "house"). The hearts are three of the existing `happiness` icon, dim and lit. A heart icon would be a small art step of its own; the owner may ask for it.
10. **No new sounds.** Offering a right food plays `eat`, a wrong one `refuse`, the third heart `gift`; a table in `src/audio/sites.ts` holds the rows so the tests can pin them.
11. **Both modes.** Kid Mode: pictures only. Adult Mode: the words "Visit" and "Friends" under the icons, and the HUD line says "Arena · visiting <name>" (`hud.ts:332-334`).
12. **The visit ends when Soft Mode turns off** or the creature changes (the rule at `game.ts:760`), so the Visit screen never shows with the switch off.

## 4. Edge cases (each gets a unit test or a browser check, and a mutant; the lists are written before the code)

Rules (unit, `src/game/visit.ts`, will exist):
- refusal order and each refusal (busy, asleep, sick, too young) and that "tired" does NOT refuse; Soft Mode off refuses (no visit for a profile without the switch);
- the visitor is always in `kin` of the creature's stage, never the special or a secret; the draw uses and advances the save's random state and nothing else; a pool of two forms (a forced draw) reaches both;
- the wanted food is always in the tray, never the treat, whatever the creature's field (a baby has no field: babies are refused anyway); two creatures of different fields;
- a right offer: +1 heart, new wish; a wrong offer: nothing changes; the third right offer ends the visit as a friend, exactly at 3 (test 2 and 3 hearts);
- finishing: first time adds to `met` and pays coins once, a repeat pays no coins, `met` has no duplicate, the happiness is capped at its maximum (a creature already at 100);
- nothing time-based: a visit across a catch-up changes nothing (it is not in the save); the passive device: only `met` grows, the newest save wins as for `book`;
- `migrateSave`: no `met` → `[]`; junk (a number, a null, an unknown id, a duplicate, a non-string) is dropped and never throws; a `met` from a newer version with a form this build lacks is dropped;
- Soft Mode off keeps `met` in the save and shows nothing of it (Book counts and cells as today);
- a dead creature (it fell asleep) cannot visit: `phase !== "alive"`.

Screens (browser, both modes, 320, 360, 390 at ratio 1 and 2 and a phone on its side, real taps):
- the Visit button shows only with Soft Mode on, is a 44 px target, and a refused tap shows its icon (as Fight's);
- a visit: the bubble shows the wanted food; a wrong tap changes no heart; a right tap lights one; the third ends it with the friend card; leaving at 2 hearts forgets them;
- double tap on a food does not give two hearts; a tap during the friend card's guard period does nothing (as the timed fight's result card, `combatTuning.timed.resultGuardMs`);
- the Book with Soft Mode on shows a befriended form found with "met" and a raised one with "raised"; with it off the same save shows the old Book (pixel-identical cell for a befriended form that is not raised: still a silhouette);
- no overflow (`scrollWidth <= W`), nothing clipped, names fit the cell (a nickname and a real name), at every window above; the bar does not move the picture;
- the account's "touch": a finished visit saves and marks the cloud record as changed like any play (`touch-cloud` pattern).

## 5. Verification (sized to this slice: smaller than Soft Mode, same discipline)

`tests/visit.test.ts` (rules, migrate, tuning pins, table of cues), additions to `tests/soft-words.test.ts` if words are added; checks in `tools/verify/soft-browser.mjs` (its saves, harness and `redraw-<place>` pattern already exist) with a new scenario `visit` in `gen-saves-soft.ts`; one mutation runner for the rules (`mutate-visit-unit.py`) and mutants for the screens in `mutate-soft-ui.py`; the Kid compare against `origin/main` (its Arena page has the Fight button and the Kid saves have Soft Mode off, so it must read 0 differences, and it visits the Arena: check
`kid-compare.mjs` before saying so); a contact sheet of the bar, the bubble, the hearts and the friend card at 320 and 390 before any test; the older checkers that read the arena or the Book run once on the new build (`soft-browser.mjs` all ids, `retire-browser.mjs` for the Book); fresh-eyes reviews of the plan until one finds nothing, of the code, and of the results entry. Not checked: a real phone, a screen reader beyond the labels, other browsers.

## 6. Order of work (one pull request)

1. Plan reviews, then the owner's answers (section 7). 2. `visit.ts` and its tests with the shared `kin` helper (a refactor of `beginFight` that a test pins: the same draw for the same seed). 3. `migrateSave`, the tuning, the cue table.
4. The screen: bar, picture, friend card, Book. 5. Browser checks, mutants, contact sheet, Kid compare. 6. Docs (`decisions.md`, `known-issues.md`, `progress.md`, `src/game/README.md`, `tools/verify/README.md`) and, after the owner's yes, CLAUDE.md lines 227, 231 and 260.

## 7. For the owner (defaults stand unless you say otherwise)

1. **Visit next to Fight** (default) or **instead of Fight** in Soft Mode (CLAUDE.md:231's words). Instead would remove coins from fights, training and "fight" requests for those players.
2. **Three hearts, one wanted food at a time, no penalty** (default), or something richer (a favourite food learned over several visits, a friend who comes back and brings a gift). Richer is its own slice.
3. **The pay:** 10 happiness per finished visit, 5 coins once per form (default). Say if you want more, less or none.
4. **The Book's words with Soft Mode on:** "met" for raised or befriended forms, hints unchanged (default).
5. **A heart icon** as a small art step (default: not built; the `happiness` icon stands in).
6. **Kid Mode too** (default yes; Soft Mode is per player, not per mode).
7. **CLAUDE.md lines 227, 231 and 260** edited to say how it was built (needs your yes, not applied).
8. **Not built unless you ask:** visitors that come by themselves in the room or a field; friends shown anywhere but the Book; Soft Mode forgetting `met` when it is turned off.

## 8. Review log

Version 1, not yet reviewed.
