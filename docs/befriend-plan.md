# Befriending visitors and the Book's "met" (plan, version 2, 2026-12-12)

Branch `befriend-visitors`, off `origin/main` bb42876 (PR #69, Soft Mode, merged). Started on the owner's "start the Picker suggestion and befriending" (2026-12-12).
Nothing here is built. A planned value is written "will"; behaviour nobody ran is written "not tried". Every code fact below was read in the code at bb42876
on 2026-12-12 (file and line given); the picks in section 3 are mine, under the owner's standing order of 2026-11-25 ("build out the rest") and 2026-11-28
("a beautiful, engaging game"), and the owner can change any of them (section 7). Version 2 answers the 20 findings of plan review 1 (section 8).

What the spec already says (all in `CLAUDE.md`): line 231, "**Befriend visitors (soften mode option):** a wild creature can become a visitor you feed
and befriend instead of fighting, using the same art and data with different rules."; line 227, the Book "In soften mode it reads as 'forms you have met'";
line 260, Phase 7 ends with "visitor befriending for soften mode". `docs/decisions.md:614` says befriending waits for soften mode (now built), and
`docs/soften-plan.md` section 1 left both for "their own slice". That is the whole spec: there is no design for the rules, the screen or the save field.

**Words.** The player's word is "visit" (a button, a card). The code already uses `Visit`, `tapVisit`, `endVisit` and `dropVisitIfGone` for the Adult Mode field visit
(`src/game/tappables.ts:23`, `src/ui/game.ts:121`, `:568`, `:577`), so this slice's code says **meeting**: `src/game/befriend.ts`, `Game.meeting`, `Meeting`, `startMeeting`, `offerFood`, `finishMeeting`. The two never share state.

## 1. Scope

A Soft Mode player (`save.settings.softMode === true`, `src/game/soft.ts:6`) gets a way to meet a wild creature without a fight:

1. **A visit.** A third button on the Arena screen. A wild creature of the player's own stage arrives (the same pool a fight draws from), shows a food it would like,
   and the player offers foods. Three right offers make a friend. A wrong offer is a polite no, never a loss: the visitor stays, nothing is spent, nothing is lost.
2. **A friend is remembered.** The form goes into a new list on the save, `met`.
3. **The Book says "met".** With Soft Mode on, a form that was raised or befriended is filled in, and the Book's count line says "met" (CLAUDE.md:227).

Not in: ambient visitors in the room or a field (nobody asked; its own idea), a new picture or icon (decision 9), removing the Fight button (decision 1),
new sounds (decision 10), a server or D1 change (the list lives inside the save JSON, as `book` does), play limits, and anything for a profile with Soft Mode off.

## 2. What is there now (read in the code at bb42876, 2026-12-12)

- **The Arena is a screen of its own** (`Screen = "room" | "habitat" | "arena"`, `src/ui/game.ts:58`). Its idle buttons are in `src/ui/ArenaBar.tsx`: Kid Mode has one
  big Fight button, picture only (`:323-336`); Adult Mode has Fight and Train with a word under each (`:305-321`).
- **What a fight saves.** The rounds live on `Game.arena` and are not saved (`game.ts:95`), but the start is: `Game.fight()` (`game.ts:277-281`) calls `startFight`, which spends the energy,
  advances `save.rngState`, and logs a line (`src/game/combat/fight.ts:52`, `:54`, `:57`), and then `changed()`, which schedules a save (`game.ts:766`). `endFight` (`actions.ts:344`) writes the result; leaving (`game.ts:307-310`) saves nothing more.
  `changed()` clears the fight when the creature is gone or has evolved (`game.ts:760`: it reads only `phase` and `formId`, not Soft Mode, sleep, a job or sickness).
- **Who a creature meets in a fight:** `beginFight` (`fight.ts:41-61`) draws from `kin`, the forms of the creature's own stage that are not the special and not a secret (`fight.ts:45`;
  `specialId` is "dustpuff", `src/data/special.ts:3`; `isSecret`, `src/data/fields.ts:103`), with the save's own generator (`makeRng(save.rngState)` at `fight.ts:42`, written back at `:52`).
  Counted on 2026-12-12 with a script over `src/data/forms` (scratch-only): 68 forms (1 baby, 4 kid, 12 young, 51 adult, 3 of them secret); a fight can meet **63** (kid, young, adult, minus the special and the secrets).
- **Who may fight:** `fightRefusal` (`fight.ts:23`: job, asleep, sick, below the kid stage, tired) and, in `startFight`, `aliveOrAway` (`actions.ts:45`, `:335-337`), which is where a dead creature is refused.
- **Fights are gentle in every mode, not only in Soft Mode.** Nobody dies in a fight (CLAUDE.md 7.6) and the lose text is "needs a rest" (`ArenaBar.tsx:53`, `Stage.tsx:77`). Nothing under `src/game/combat` reads Soft Mode (grep `soft`, no hit).
- **Nothing else depends on fighting.** `counters.wins` and `counters.battles` are written (`fight.ts:88`, `:98`) and read nowhere in `src`; growth reads servings and care cells (`growth.ts`), not wins. `rung` is read by the HUD line (`hud.ts:333-334`), the arena picture,
  `AdultHud.tsx:233` and the dev panel, and reset at an evolution (`sim.ts:144`). A fight pays coins, a material and a trained stat, and counts for a "fight" request on the Adult Mode board (`requests.ts:59`, `:83`, `:200`; `fight.ts:119`).
  So a Soft Mode player who never fights loses coins and training, not growth.
- **Foods.** The tray for a creature is `menuOf` (`growth.ts:51`): pellets, the three foods of its own field, and the treat. Foods are unlimited (`foods.ts:1`). `dustpuff` is the one kid with no field (`fieldOfForm`, `fields.ts:92-99`, returns null; `dishes.ts:22-25` says so), so its tray is pellets and the treat.
- **What eating does** (`feed`, `actions.ts:57-90`): changes hunger, happiness and wellness, may make a creature sick on treats, counts servings and care cells (growth reads them) and counts for a "feed" request. An offered food in a visit will do none of this (decision 4).
- **The Book** is `Save.book`: forms the player has *raised* (`state.ts:151`; `discover`, `book.ts`). A cell is "found" when its id is in it (`BookPanel.tsx:277`); hints and "Next to find" read it. The count line is `{raised} of {bookTotal()} creatures raised`,
  shown in **both** modes (`BookPanel.tsx:304`); the card, with its "raised" line, exists in Adult Mode only. The Adult HUD's percent reads `save.book.length` (`hud.ts:249` `bookPercent`, `AdultHud.tsx:88`).
- **A new save field is added in `migrateSave`** and the version stays 3 (`state.ts:279-289`). `retired` (`:287`) and `perfect` (`:289`) keep only valid entries; `book` (`:283`) is only replaced when it is not an array. `met` will follow `perfect`.
- **Sounds** are 42 named cues (`src/data/sounds.ts:19`), including `eat`, `refuse` (the "no" the care buttons play, `docs/adult-sound-plan.md:45`), `gift`, `coin` and `win`, looked up through tables (`src/audio/sites.ts`).
- **Icons:** there is no heart icon (`IconName`, `sprites.ts:25`); the game draws its own heart effect with `icon("wellness")` (`scene.ts:188`, `idle.ts:33`, `:211`).
- **Settings can be opened over the Arena**: the Soft Mode check `redraw-arena` turns the switch with the arena up (docs/soften-plan.md section 4, case 15).
- **A field visit already has its own generator**, "never the save's own generator" (`game.ts:109-110`, `tapRand` and `tapRng`), so a test can script it.

## 3. Decisions (mine; defaults stand unless the owner says otherwise)

1. **A visit is added next to Fight, not instead of it.** CLAUDE.md:231 says "instead of fighting". Taking Fight away from a Soft Mode player would also take their coins from fights, their training and their "fight" requests (section 2).
   Fights are already gentle in every mode (section 2), so Soft Mode gives no reason to remove them. In Soft Mode the Arena shows Visit and Fight; with it off nothing changes.
2. **Who may visit:** the creature must be alive (`aliveOrAway`, as `startFight`) and pass `fightRefusal` without its "tired" rule: not away on a job, not asleep, not sick, at least a kid. A visit costs no energy. Soft Mode must be on.
3. **The visitor** is a form drawn from the fight's own pool for the creature's stage (`kin`, section 2; one shared helper, so a fight and a visit cannot drift apart), using **a generator of the visit's own** (`tapRand` and `tapRng` are the precedent):
   a visit never moves `save.rngState` and never changes which creature the next fight meets. It is drawn with its soft look and, where it has one, its nickname (`formName(id, true)`). It is not a creature the player owns: no Book "raised", no stats, no coins from it.
4. **How a friend is made.** The visitor shows one food it wants, as a picture in a bubble, chosen with the same generator from the creature's tray without the treat (pellets and the field's three foods). A creature with no field (`dustpuff`) is only ever asked for pellets.
   Offering the wanted food gives one heart and the visitor picks its next wish; any other food gives a "no, thank you" and nothing else. Three hearts make a friend. There is no timer, no limit and no penalty.
   **An offered food is not a meal:** it changes no stat, counts no serving or care cell, makes no creature sick (the treat can be offered and refused like any wrong food) and counts for no request.
5. **Nothing is saved while a visit runs**: no energy, no random state, no log line (this differs from a fight, section 2). Leaving early forgets the hearts and writes nothing. Finishing writes the save once (decision 6).
6. **What a finished visit pays (numbers in `src/data/tuning.ts`, mine):** the creature's happiness goes up by 10 (clamped to its maximum); the first friendship with a form also adds it to `met`, pays 5 coins and logs "Made friends with <name>";
   a repeat visit from a friend pays the happiness only. A visit and a friend count for **no** request (the board's types are unchanged).
7. **The save field:** `Save.met: string[]`, form ids in the order first befriended, no duplicates, only ids a fight can meet (63 today; the same filter as `kin` without the stage: kid, young and adult, not the special, not a secret). Version stays 3; `migrateSave`
   adds `[]` and keeps only valid entries, as `perfect` does (an unknown id is dropped, whatever build wrote it; the version cannot tell). It is kept when Soft Mode is turned off and shown to no profile with the switch off. When another device's newer save wins, a `met` can be lost like any other change (the same as `book`;
   `functions/_lib/saves.ts` keeps the older save as a backup): accepted, and written in known-issues.
8. **The Book with Soft Mode on:** a form is found when it is in `book` or in `met` (the cell shows the picture and name as today). The count line says "{n} of {total} creatures met" with n the forms raised or befriended; in Kid Mode that is the same existing line with one word changed, and no new line is added.
   Adult Mode's card says "You met this one" for a form that was only befriended and keeps "raised" for a raised one. Hints and "Next to find" keep reading `book` only (a friend does not unlock a hint: it was not raised). `bookPercent` follows the same rule (the union with Soft Mode on, `book` alone with it off) so the Adult HUD and the Book agree.
   With Soft Mode off the Book and the HUD are unchanged.
9. **No new art.** The Visit button is the existing `happiness` icon; the visitor is the fight's own picture of that form standing where the foe stands; the wanted food is a bubble with the food's icon (`drawBubble`, as the arena draws "tree" and "house", `arena.ts:257-258`);
   the hearts are three of the game's own heart, `wellness` (`scene.ts:188`), lit or dim (dim by CSS opacity: not tried). A dedicated heart icon would be a small art step of its own; the owner may ask for it.
10. **No new sounds.** A right offer plays `eat`, a wrong one `refuse`, the third heart `gift`; a table in `src/audio/sites.ts` holds the rows so the tests pin them.
11. **Both modes.** Kid Mode: pictures only (the friend card shows the picture and three lit hearts; its accessible name says "<name> is your friend now. Tap to continue."). Adult Mode: the word "Visit" under the button, the name on the friend card, and the HUD line "Arena · visiting <name>" (`hud.ts:332-334`).
12. **A visit ends by itself** when Soft Mode is turned off, the creature is no longer alive, has evolved, falls asleep, goes on a job or gets sick: one rule in `changed()` beside the fight's, `meeting` set to null when `phase !== "alive"`, the form changed, or
    `!isSoft(save)` or the start refusal (decision 2) is not null. A late tap then finds no visit and does nothing.

## 4. Edge cases (each is a unit test or a browser check and a mutant; the lists are written before the code; section 5 maps each decision to its checks)

Rules (unit, `src/game/befriend.ts`, will exist):
- refusal order and each refusal (dead, away, asleep, sick, below kid); "tired" does NOT refuse and no energy is spent; Soft Mode off refuses;
- the visitor is always in `kin` of the creature's stage; a pool of two (a forced draw) reaches both; the generator is the visit's own: `save.rngState`, `save.log` and every stat are unchanged by starting, offering, leaving and finishing except as decision 6 says, and the next fight meets the same foe with or without a visit before it (same seed);
- the wanted food is always in the tray and never the treat: a Land, a Water and a Sky creature, and `dustpuff` (pellets only);
- a right offer: +1 heart and a new wish; a wrong offer (including the treat): nothing changes anywhere; the third right offer finishes it exactly at 3 (tests at 2 and 3 hearts); an offer when there is no visit does nothing;
- an offered food is not a meal: hunger, happiness, wellness, `recentCandy`, the servings and care-cell counters and the request board are unchanged after any sequence of offers;
- finishing: the first friendship adds to `met`, pays the coins once and logs one line; a repeat pays no coins and adds nothing; no duplicate in `met`; happiness stops at its maximum (a creature already at 100); no request counts;
- the end rule (decision 12): each of Soft Mode off, dead, evolved, asleep, on a job, sick ends the visit at 0, 1 and 2 hearts; a creature that is still able keeps it through a minute of simulated time (nothing is time-based);
- `migrateSave`: no `met` gives `[]`; junk (a number, null, a non-string, an unknown id, the special, a secret, a duplicate) is dropped and never throws; the order of the valid ones is kept;
- Soft Mode off keeps `met` in the save and shows nothing of it: the count, the cells, `bookPercent`; with it on `bookPercent` and the count line agree.

Screens (browser, both modes, 320, 360 and 390 at ratio 1 and 2, a phone on its side, real taps):
- the Visit button shows only with Soft Mode on, is a 44 px target, and a refused tap shows its icon (as Fight's); Fight is still there (decision 1);
- a visit: the bubble shows the wanted food; a wrong tap changes no heart; a right tap lights one; the third ends it with the friend card; leaving at 2 hearts forgets them;
- double tap on a food does not give two hearts; a tap during the friend card's guard period does nothing (as the timed fight's result card, `combatTuning.timed.resultGuardMs`);
- Settings turned to Soft Mode off with a visit open at 2 hearts: the Arena shows its idle bar and the next tap finds no visit; the same with the creature put to sleep (the clock moved past bedtime) and on a job;
- the Book with Soft Mode on shows a befriended form found and a raised one found, the count line says "met" in both modes and the Adult card says "You met this one"; with it off the same save shows the old Book (a form that is only befriended stays a silhouette);
- no overflow (`scrollWidth <= W`), nothing clipped, names fit the cell (a nickname and a real name), at every window above; the bar does not move the picture;
- the account's "touch": a finished visit saves and marks the cloud record as changed like any play (`touch-cloud` pattern); a visit that is left writes nothing (the record is not marked).

## 5. Verification (sized to this slice; each decision has a check and a mutant)

| Decision | Unit (`tests/befriend.test.ts`) | Browser (`soft-browser.mjs`, new scenario `visit` in `gen-saves-soft.ts`) |
|---|---|---|
| 1 Fight stays | | `visit-bar`: both buttons with Soft Mode on, Fight only with it off |
| 2 who may visit, no energy | refusals, energy unchanged | `visit-bar`: refused icon |
| 3 visitor pool and own generator | `kin`, pool of two, `save.rngState` unchanged, next foe unchanged | |
| 4 wish, hearts, not a meal | wish in tray, hearts, nothing else changes | `visit-play`: wrong, right, third |
| 5 nothing saved until the end | leave writes nothing | `visit-play`, `visit-touch` |
| 6 pay | coins once, happiness clamp, log, no request | `visit-play` (the card) |
| 7 `met` and migrate | junk list, bound 63 | |
| 8 the Book | `bookPercent`, found set | `visit-book`: both modes, on and off |
| 9 art | | `visit-fit`: hearts, bubble, card at every window |
| 10 sounds | table pin | |
| 11 both modes | HUD line | `visit-play` in Kid and Adult |
| 12 ends by itself | each end at 0, 1, 2 hearts | `visit-ends`: Soft Mode off, sleep, job |

Mutation runners: `mutate-befriend-unit.py` for the rules, new mutants in `mutate-soft-ui.py` for the screens (each check id named by at least one; neighbour values at 2 and 3 hearts, 62 and 63 ids). The Kid compare against `origin/main`: its pages include the Arena for every living Kid save (`kid-compare.mjs:107-116`) and those saves have Soft Mode off, so it must read 0 differences. A contact sheet of the bar, the bubble, the hearts and the friend card at 320 and 390 before any test.
The older checkers that read the arena or the Book run once on the new build (`soft-browser.mjs` all ids, `retire-browser.mjs`). Fresh-eyes reviews of the plan until one finds nothing, of the code and of the results entry. Not checked: a real phone, a screen reader beyond the labels, other browsers.

## 6. Order of work (one pull request)

1. Plan reviews, then the owner's answers (section 7). 2. `befriend.ts` and its tests, with the shared `kin` helper (a refactor of `beginFight` that a test pins: the same draw for the same seed). 3. `migrateSave`, the tuning, the cue table, `bookPercent`.
4. The screen: bar, picture, friend card, the end rule, the Book. 5. Browser checks, mutants, contact sheet, Kid compare. 6. Docs (`decisions.md`, `known-issues.md`, `progress.md`, `src/game/README.md`, `tools/verify/README.md`) and, after the owner's yes, CLAUDE.md lines 227, 231 and 260.

## 7. For the owner (defaults stand unless you say otherwise)

1. **Visit next to Fight** (default) or **instead of Fight** in Soft Mode (CLAUDE.md:231's words). Fights are already gentle in every mode, so the question is only whether a Soft Mode player keeps coins from fights, training and "fight" requests. Instead would remove those.
2. **Three hearts, one wanted food at a time, no penalty** (default), or something richer (a favourite food learned over several visits, a friend who comes back and brings a gift). Richer is its own slice.
3. **The pay:** 10 happiness per finished visit, 5 coins once per form (default). Say if you want more, less or none.
4. **The Book's words with Soft Mode on:** "met" in the count line (both modes) and on the Adult card; raised or befriended forms found; hints unchanged; the Adult HUD percent agrees (default).
5. **A heart icon** as a small art step (default: not built; the game's own `wellness` heart is used).
6. **Kid Mode too** (default yes; Soft Mode is per player, not per mode).
7. **CLAUDE.md lines 227, 231 and 260** edited to say how it was built (needs your yes, not applied).
8. **Not built unless you ask:** visitors that come by themselves in the room or a field; friends shown anywhere but the Book; Soft Mode forgetting `met` when it is turned off; a friend that survives another device's newer save (it is lost like a Book entry).

## 8. Review log

**Plan review 1** (cheap-model `reviewer`, version 1 at 54f4715; report saved verbatim as `befriend-plan-review-1.txt`, scratch-only; **20 findings**; it read the plan and the code through git and says what it did not read). I checked each claim in the code before acting; all 20 were true and are taken in this version:
1 (the bound is 63, not 65: counted by script, section 2 and decision 7); 2 (`dustpuff` is a kid with no field: section 2, decisions 4, edge cases); 3 ("a fight is not saved" was false for its start: section 2 and decision 5 rewritten); 4 (Soft Mode does not make fights gentle: decision 1 and owner question 1 rewritten);
5 (`migrateSave` does not filter `book`: section 2); 6 (wins and battles are written and never read; the `rung` readers listed); 7 (the game's heart is `wellness`: decision 9); 8 (`bookPercent` follows the Book: decision 8); 9 (a visit open when Soft Mode is turned off: decision 12, edge cases, check `visit-ends`);
10 (sleep, a job or sickness mid-visit: decision 12); 11 (the visit has its own generator: decision 3); 12 (an offered food is not a meal: decision 4, edge cases); 13 (no request counts a visit: decision 6); 14 (a `met` lost to another device's newer save: decision 7, owner item 8, known-issues at build);
15 (name collision: the code says "meeting", the player says "visit"); 16 (Kid Mode words: decision 8 and 11 say what changes); 17 (the dead-creature refusal named: decision 2); 18 (the decision-to-check table in section 5); 19 ("unknown ids are dropped", no version talk: decision 7); 20 (`src/game/hud.ts`, not `hud.ts`).
Open after the dispositions: 0. Version 2 is not yet reviewed.
