# A5: Secret adults (plan v3, 2026-12-02, branch `adult-a5`, off `origin/main` 0f2a69a; v1 (commit 210456c) went to a cheap-model reviewer, 14 findings, section 11; v2 (commit bafecfa) went to a second, 17 findings, section 12)

The last slice of the adult track (docs/adult-expansion-spec.md, Spec 8 part 4, lines 534 to 537). A4.5 is merged and live (PR #60). The owner's blanket approval of 2026-11-25 ("build out the rest", A3 to A5) and the reply of 2026-11-28 ("your suggestions are fine ... a beautiful engaging game") cover this slice. One pull request; I never merge.

## 1. What the sources say, and what is open

- Paradise plan, `docs/paradise-plan.md:85`: "Three secret adults need shells connected during the young stage (a Land shell with a Water and a Sky shell; how connecting works here is open, and it probably needs accounts). They wait."
- Spec 8 part 4, `docs/adult-expansion-spec.md:534-537`: secrets ship after accounts exist (they do: cloud saves are live since PR #17 and #19). Each secret needs a discoverable in-game hint, a recipe an adult can execute from the Forecast panel, and a Book entry that records how it was found.
- `docs/decisions.md:673` dropped the spec's "??? 64 / 65" slot with riddle hints from Found Gifts. Found Gifts, if they give Book clues, point at ordinary missing entries only.
- Spec "Do Not Build", `docs/adult-expansion-spec.md:645-652`: "New creatures before the loop above works", and line 652 adds "the 64 + 1 secret are already more collection than the current loop can honour". That line was written before A1 to A4.5 were built; the loop is merged now (PR #60 is the last piece), and the owner's approval of 2026-11-25 ("build out the rest", A3 to A5) and of 2026-11-28 ("your suggestions are fine ... a beautiful engaging game") is the explicit go-ahead for new creatures in A5. It is also question 8 below. PvP and a second player are not planned (CLAUDE.md section 9). CLAUDE.md:262 and docs/adult-expansion-spec.md:565 name phase A5 "Share it"; this plan shares nothing (question 7).
- Open: what "connecting a shell" is in a game with one player per profile. My reading, below, needs no second player and no server.

## 2. The design (mine, each changeable)

**A shell is time spent in another field while young.** A young creature that spends 15 awake minutes in a field (one cell, `tuning.growth.fieldCellMinutes`) has met that field. The three fields keep the same minutes they keep for a baby (`counters.fieldMinutes`), which already exists in the save and is already reset at each evolution, so the saved shape does not change and no version bump is needed. Today only a baby counts them (`countFieldMinute`, growth.ts:57).

**The recipe for a secret adult** (one per field, three in all):

1. The creature is the field's fourth young: `youngOther` (Sporeling in the Land, Bellet in the Water, Wisplet in the Sky). That young comes from a kid fed pellets and treats only, or kept tied (recipes.ts `youngOther`). It is the odd one out, so a secret has one parent and the Book keeps its rule that every form comes after its parent.
2. In the young stage it earns tier 1 care: 5 hunger cells, 5 happy cells, 0 mistakes (`tierOf`, growth.ts).
3. And it has at least 2 cells (30 awake minutes) in each of the other two fields while young. Its own field counts nothing toward this.

Then, at the end of the young stage (48 hours), it grows into the secret adult of its field instead of the tier 1 adult. Missing any one of the three gives the ordinary adult of the tier it earned. The ordinary tier 1 adult stays reachable: stay in the home or the own field. A Book collector chooses.

**Working names and looks (mine; the names go in the plan so tests and strings can use them; the look is checked on a contact sheet before any test):** Land: Mossmantle, a Hollowbloom-line bloom whose cap carries a spiral shell and a feather. Water: Pearlbell, a Stormbell-line bell with a pearl and a leaf. Sky: Dawnquill, a Galecrown-line cloud with a quill crest and a shell. Each is an adult (48 px), two drawings, original (no Bandai characters), gritty and cute like the rest. Roles: Land tank, Water caster, Sky quick. They get the adult budget like every adult, so a secret is rare, not stronger.

**Where a player meets it:**

- The Book gets a page "Secret" after "Special": three cells, `bookTotal` becomes 68. A cell is a silhouette until raised (as every cell is). Kid Mode's cell already prints a hint under every unraised creature (BookPanel.tsx:29-30, `hintFor`); a secret gets the same line once its parent young is raised ("Shells from both other fields"), so Kid Mode shows that one line and no more. Adult Mode's cell has no hint line; its card (`RecipeCard`, BookPanel.tsx:54) shows the recipe steps, and for a secret only once the parent young is raised (before that the card says "A secret form. It grows from a creature you have not raised yet."), so the page is a secret until the chase has begun.
- The Forecast (Adult Mode) shows, for a young that is an odd young, two rows with the other two fields and their cells out of 2 (a row's value stops at 2, its pips are 2 and it takes at most the taps that reach 2), under the heading "Care and shells", and the leader becomes the secret when the three conditions hold now. The rows reuse the existing "field" what-if input. The tier 2 rival "Tier 1" (`tierRivals`) names the secret when the young already has both shells.
- The evolve scene, the Book star, the retire card and the legacy gift work for any adult form (A4.5, `formColour` reads the drawing).
- A secret adult that was raised with no mistake in the baby and kid stages too earns the Perfect star (it is tier 1 care by definition): `adultTier` (growth.ts:37) returns 1 for a secret, so `isPerfectGrowUp` (perfect.ts:37) works unchanged. The Forecast's data tier (forecast.ts:449 after the edit) is 1 too, so the Forecast screen's lead line checks `isSecret` first and reads "Adult · secret", never "tier 1 of 4". `recipes.ts` (`stepText` :75, `describeForm` :109) check for a secret before they ask for the tier, so the words say "secret", never "tier 1".
- When a secret is grown the log says how: "Mossmantle grew up in secret from Sporeling: tier 1 care and shells from the Water and the Sky" (sim.ts `evolveIfReady`, written after `evolveTo` has logged the "evolved into" line; a form forced from the dev panel goes through `evolveTo` alone and earns no line). The two fields are the other two by definition: `evolveTo` resets the counters, and a secret needs both, so the line reads no counter. The log is capped at 300 lines, so it is a note, not a record; the Book entry's way of showing how a secret is found (Spec 8 part 4, line 536) is its recipe card, and whether that is enough is question 9.
- A secret never appears as a wild opponent (fight.ts:44 already leaves the special out; the secrets join it).

## 3. What is true today (each fact grepped on 2026-12-02 on `adult-a5`, head 0f2a69a)

- `countFieldMinute(c)`: growth.ts:57, called from sim.ts:65; returns unless the creature is a baby, awake, not away, and not at home.
- `pickAdult(c)`: growth.ts:137, `planOf(field).adults[c.formId]?.[tierOf(c) - 1]`; `leadingForm` growth.ts:143 and `nextForm` growth.ts:172 both go through it for a young.
- `FieldPlan`: fields.ts:10, with `adults` a record of four-tuples by young id (fields.ts:15). `youngOther` is already in the plan.
- `adultTier(formId)`: growth.ts:37; its users are forecast.ts:418, recipes.ts:86 and :116, perfect.ts:37. A secret is in no tuple, so it returns null.
- The Book: data/book.ts, `bookPages` (:27) builds the pages from the plans; `lineageOf` (:49); `hintFor` (:69); `bookTotal` (:44). tests/book.test.ts:26 and :28 pin the Book's ids to `Object.keys(forms)`; tests/recipes.test.ts:26 pins `bookIds()` at 65.
- Recipes: game/recipes.ts, `stepText` (:75), `recipeOf` (:91), `describeForm` (:109); the adult tier texts are `recipeText.adult` (:48).
- Forecast rows: forecast.ts `rowsOf`, the baby case lists the fields with a `field` input (:118), the young case is at :148; the what-if `add.fieldMinutes` exists (forecast.ts:37, :50, :71).
- Forms: data/forms/index.ts builds `forms` from `baby`, `land`, `water`, `sky`, `special`; stats are derived from stage and role (forms/stats.ts); adult budget 93.
- Every place that lists all forms: DevPanel.tsx:163 (the "force form" list); fight.ts:44 (the wild opponent, uses `!== specialId`); tests/helpers.ts:29 and tests/combatGolden.ts:28 (both use `!== specialId`; the golden file tests/fixtures/combat-golden.json pins the stage lists); tests/data.test.ts, face.test.ts, art.test.ts, recolour.test.ts, retire.test.ts, hats.test.ts, initiatives.test.ts (all iterate every form).
- `fieldOfForm` (fields.ts:88-94) finds a form by its plan's kid, young or adults, so a secret is found in none and returns null today. Callers (grepped): ui/game.ts:358 (the rhythm game's field), dishes.ts:25 and :38, data/book.ts:54 and :72, DevTree.tsx:34, growth.ts:50 (`menuOf`), :127 (`pickYoung`), :138 (`pickAdult`), forecast.ts:132, :266, :463, :483, :485, :508, recipes.ts:78 and :113.
- Saves: `isSave` (state.ts:224) needs `version === 3`; a newer version would make an older build discard the save, so a version bump is not an option. The loader does not check the creature's form id. `book` is not filtered by known forms, `perfect` is (state.ts:283 and :289, as read by the reviewer).
- Kid Mode's `Cell` (BookPanel.tsx:25-31) prints `hint` for an unraised form; `AdultCell` (:39-51) does not; `RecipeCard` is Adult Mode's detail (:54-92).
- `isLocked` (forecast.ts:255-286), young case: compares tiers only. `ruleOf` young (forecast.ts:393-398) and the "Still open" line (:443) name cells and mistakes only.
- `evolveTo` (sim.ts:124-141) logs "`from` evolved into `name`" and calls `discover` (the Book's "New in the Creature Book: ..." line at game/book.ts:12).
- tests/growth-fields.test.ts:9-18 replaces `../src/data/fields` with a mock that has `planOf` (plans without a `secret`), `openFieldIds`, `fieldIds`, `fields` and a `fieldOfForm` that returns null; growth.ts must reach the secret only through those (no new named import from fields in growth.ts).
- Tests that pin the form count: data.test.ts:124-126 (`inField` is 1 + 4 + 16 = 21 per field, becomes 22 for a field with a secret), hats.test.ts:179 (`65 * 13 * 2 * 4` pictures, becomes 68), book.test.ts:28 (bookTotal equals the form count: stays true), :31-33 (the title says "then the special" and the last page must be [[specialId]]).
- Art: tools/art/paradise/ (lib.py draws a body and stamps the face from src/data/face-patterns.json; one file per young line; emit_ts.py writes the TypeScript; face_hashes.py writes tests/fixtures/face-hashes.json, which tests/face.test.ts compares).
- The odd young and their tier 1 adults: Sporeling and Hollowbloom (Land), Bellet and Stormbell (Water), Wisplet and Galecrown (Sky) (fields.ts, grepped).

## 4. Decisions (mine)

1. **Shells are field cells in the young stage; no new saved field, no version bump.** `countFieldMinute` counts for a baby and for a young. Its own field's minutes are counted too and ignored. (Nothing else reads a young's `fieldMinutes`: the dev panel's field inputs and the Forecast baby rows only.)
2. **Two cells in each other field (30 awake minutes).** `tuning.growth.shellCells = 2`. A young stage lasts 48 hours, so 60 minutes of visiting is cheap, and the cost is a choice, not a grind. `[tune]`.
3. **Tier 1 is required.** The secret is the best adult of a creature that also explored. It needs no new care rule.
4. **Only the odd young, one secret per field.** `FieldPlan.secret: string` (the adult id), its parent is `youngOther` by definition.
5. **The Book total is 68.** The page is called "Secret". The 65 stays the number of ordinary creatures. Three places read the total from the data and change by themselves: BookPanel.tsx:300 ("{raised} of {bookTotal()} creatures raised"), the log line at game/book.ts:12 and `bookPercent` at hud.ts:247. **Visible cost:** a player who has all 65 now reads "65 of 68" and 95 percent (floor of 95.6) until the secrets are raised. perfect.ts:53 only has the old number in a comment (fixed in the same change).
6. **Recipe words** (new, in recipes.ts, every string in one place as now): `recipeText.secret(fieldNames)`: "Young: after 48 hours, with 5 hunger cells, 5 happy cells and no mistakes, and at least 2 cells (30 awake minutes) in each of the Water and the Sky." The words name fields, never a creature.
7. **Hint line**: Kid Mode's cell prints "Shells from both other fields" once the parent young is raised (the cell prints a hint for every unraised form), nothing before. Adult Mode's cell has no hint line: its card holds one line ("A secret form. It grows from a creature you have not raised yet.") before the parent is raised and the four-step recipe after.
8. **No new sound, no new item, no new food, no second player, no code to share, no server change.**
9. **`fieldOfForm` finds a secret** (in the Land for Mossmantle, and so on): its menu, its rhythm field, its Book lineage and its words need it. `adultTier` returns 1 for a secret, and the recipe words check `isSecret` first.
10. **Shell minutes count while the app is closed**, as a baby's field minutes do (the catch-up in sim.ts:40-65 runs `countFieldMinute` for each minute). A young left in the Water for an hour has 4 cells there. That is the same rule as the baby stage, not a loophole: nothing here is a streak, a timer or a loss.
11. **No version bump, and an old build is an accepted cost.** A build from before this slice that opens a save whose creature is a secret throws in `getForm` (not tried on a device), and one that loads and saves a cloud save drops the secret id from `perfect` (the star). Every earlier new form (Dustpuff, the colour gift's `legacy`) had the same limit, the app updates when its tabs are closed (no `clientsClaim`), and a version gate would make the old build discard the save, which is worse. Recorded in known-issues.md.
12. **The recipe card shows how a secret is found, and one log line notes how it was grown; no new saved record** (the log is capped at 300 lines, so it is not a record). Whether the card alone meets Spec 8 part 4, line 536 ("a Book entry that records how it was found") is question 9.
13. **CLAUDE.md is not edited by this slice** (the hub rule: its edits need approval). The lines it will need are proposed in progress.md: section 6 (CLAUDE.md:138 says 64 creatures and the special as the 65th; it will need the three secrets as the 66th to 68th) and section 9 (CLAUDE.md:262, the name "Share it", question 7).

## 5. Edge cases (before the code; each gets a test, "(b)" a browser check)

1. A baby, a young and no other stage counts field minutes; a young at home, asleep or away on a job counts none (same rule as the baby today). A kid and an adult count none.
2. Boundaries at the minute: 29 minutes in a field is 1 cell, 30 is 2. With 2 cells in one other field and 1 in the other: ordinary adult. With 2 and 2, tier 1 care, odd young: the secret. Each other field alone (Water only, Sky only) fails. Own-field minutes never count, even at 999.
3. Tier boundary: tier 2 care (one mistake, or 4 hunger cells) with 2 and 2: the ordinary tier 2 adult. A mistake made after the shells were earned still voids the secret (the tier is read at the end).
4. Only the odd young: a Cragpup with 2 and 2 and tier 1 care grows into Gravelhorn.
5. "Other fields" is the two open fields that are not the creature's own (`openFieldIds` minus `fieldOfForm`), not a fixed pair per field.
6. `leadingForm` and `nextForm` give the secret when the three conditions hold at the moment of the check, and only after `youngHours` for `nextForm`.
7. Forecast: the rows exist for an odd young in Adult Mode and not for another young, a kid or Kid Mode; a what-if tap adds 15 minutes to a field (one cell); the leader line names the secret when it would win; a what-if that gives one field 2 cells and the other 1 keeps the ordinary leader.
8. Book: `bookIds()` has 68 ids, each once; `lineageOf(secret)` is [baby, kid, odd young, secret]; `hintFor` is null until the parent is found; `recipeOf(secret)` has four steps whose last names the other two fields and no creature; `describeForm` reads "a secret adult in the Land"; `nextToFind` skips nothing it should not (a Book with everything but the secrets points at the first secret).
9. Perfect star: a secret grown with 0 lifetime mistakes earns it; with one baby mistake it does not and is still raised.
10. Fights: over 200 seeded adult fights none draws a secret; the golden fixture is unchanged (the helper leaves the secrets out).
11. Saves: a young saved before this ships loads and plays on (no new field, `fieldMinutes` is `{}`); a hostile save with a huge `fieldMinutes` value for a young cannot make an unlisted form (the secret is chosen from the plan, never from the save).
12. Art: each secret passes `lib.problems` (the size, the palette, the face letters, no cut-off edge, no floating pixel, a second drawing that differs) and the face hash fixture holds them; the colour rule of A4.5 (`formColour`, the hue swap) gives a sensible result on all three (looked at on a contact sheet).
13. Retire and the legacy gift work on a secret (an adult is an adult: the A4.5 tests that iterate adults include them).
14. Kid Mode: the Book's Secret page shows three silhouettes and, once the odd young is raised, the one hint line under the matching cell and under no other (Kid Mode's cell prints a hint for every unraised form); the count line reads "of 68". The Kid compare does not visit the Book (kid-compare.mjs waits for the Book button only) and its saves hold no secret, so the Kid Mode Book has its own check in `secret-browser.mjs` (section 8), and the progress entry says what the Kid compare visits.
15. The dev panel's form list shows them and a forced evolve to one works (the evolve scene, the Book star and the log line).
16. `fieldOfForm(secret)` is the field of its young, `menuOf` gives a Water secret the Water foods, the rhythm game gets the right field, `recipeOf` and `describeForm` read "a secret adult in the Water". The Forecast screen's lead line for a secret (a living adult, and a young whose leader is the secret) reads "Adult · secret" and never "tier 1 of 4", and the what-if line reads "With these changes: Mossmantle. That is different from now." with no "(tier 1)" (a browser check reads both lines; found on the contact sheet and by reading the panel's code).
17. Forecast `isLocked`: a tier 1 odd young with time left that can still reach both shell cells is not locked, and one that cannot is; the rule lines for an odd young say what the shells are (words only in Adult Mode, as the Forecast already is); the rows are headed "Care and shells" for an odd young and "Care" for another.
18. A 60 minute catch-up in the Water, with the app closed, gives a young 4 cells there.
19. The Book card: before the parent young is raised a secret's card holds only the one secret line (no field name, no food, no step, and no "Keep caring" note: the note belongs to the recipe, which is hidden); after, the recipe with its four steps and no creature name. A browser check reads the card text.
20. The log line on a secret reads "X grew up in secret from Y: tier 1 care and shells from the A and the B" (the other two fields; it reads no counter, see section 2); the line for an ordinary adult is unchanged. It is written by `evolveIfReady` (real growth), so a secret forced from the dev panel logs only "evolved into".
21. A save with a secret creature and one with the secret id in `book` and `perfect` load and keep them (the current loader); an unknown id still drops from `perfect`.
22. tests/growth-fields.test.ts still passes with its mock (growth.ts reads the secret through `planOf(...).secret` and `fieldOfForm`).
23. A passive device: the shell minutes are in the saved game (`counters.fieldMinutes`) and travel with the whole save, which the newest save wins. A device left open and idle keeps the creature where its copy last put it (at home, say) while the phone's copy earns the shells there, so after the same hour the phone's copy has the cells and the idle copy has none; a save made by a player on the idle device after the one in use takes the whole save back, shells included, the same rule as every counter (known-issues.md, "An older device can ..."). A save that only carries the clock forward does not count (sync.ts:207-208). Test: two copies of one young, one in the Water and one at home, after 30 minutes: the first keeps `{water: 30}` through the loader and the second `{}`.
24. A shell row: its value stops at 2 (a third cell never reads "3 / 2"), its pips are 2, and it offers at most the taps that reach 2 (none at 2 cells).
25. A young that moves between fields keeps each field's minutes on their own: 20 in the Water, 20 in the Sky, 10 in the Water, 10 in the Sky reads 20/0, 20/20, 30/20, 30/30 and only the last has both shells.
26. A hand-edited count (a string, a negative, null, NaN, infinity) for a young's field minutes: no crash, and the form is always one of the game's forms (the secret is chosen from the plan, never from the save); a negative, null, NaN or text count is no shell. The loader does not coerce counters (it checks none; every counter is the player's own save), so a string that was saved reads as a number to the arithmetic that compares it and concatenates when a minute is added (YAGNI: the hand-edited save reaches only forms of the plan).
27. `tierRivals`: an odd young at tier 2 with both shells is offered the secret as its rival, labelled "Secret" (not "Tier 1", which would describe a secret as a tier); without both shells, the ordinary tier 1 adult labelled "Tier 1".
28. The dev panel shows two shell-minute inputs for an odd young (the other two fields), as it shows the field minutes of a baby. Typechecked; not tried in a browser (no verify script reaches the dev panel).

## 6. Mutation targets (each must fail its named test or check; the runners will hold the list)

`countFieldMinute` still baby only; the count for a kid or adult; own field counted as a shell; the cell size off by one minute (29 and 30); one shell cell short passes (1 and 2); `shellCells` read as 1; tier 1 not required; tier 2 gives the secret; the odd young test removed (any young gives it); `nextForm` ignores `youngHours`; `leadingForm` does not see the secret; `isPerfectGrowUp` rejects a secret; the fight list includes secrets; the Book page missing or in the wrong place; `lineageOf` gives the wrong parent; the hint shown before the parent is found; the Forecast rows shown for every young; the Forecast rows shown in Kid Mode; the recipe names a creature; `fieldOfForm` without the secrets; `adultTier` null for a secret (the star and the card words); `isLocked` without the shell bound; the card shows the recipe before the parent is raised; the log line missing or naming the wrong fields; the hint shown before the parent is raised; `shellFields` a fixed pair (edge 5); the catch-up counts every other minute (edge 18, named check: the 60 minute test; a "last minute only" mutant is not one text replace, since `stepMinute` does not see the end of the batch); the minutes of a stay credited to a fixed field (edge 25); `migrateSave` drops a secret from `perfect` (edge 21); the shell row's value unclamped (edge 24); the Forecast lead line says "tier 1 of 4" for a secret (edge 16); the Kid cell shows the hint before the parent is raised, and the Secret page missing from the Kid Mode Book (edge 14); `tierRivals` names the ordinary adult for an odd young with its shells, labels the secret "Tier 1", or offers the secret without the shells (edge 27). Edge 13 (retire and the gift on a secret) has a test and no mutant: no line of `retire.ts`, `legacy.ts` or `recolour.ts` names a secret, so a mutant would have to add one.

## 7. Files

New: `src/data/forms/secret.ts` (the three forms, generated), `tools/art/paradise/secret_*.py` (the drawings), `tests/secret.test.ts`, `tools/verify/secret-browser.mjs`, `tools/verify/gen-saves-secret.ts` and `.sh`, `tools/verify/mutate-secret-unit.py`, `tools/verify/mutate-secret-ui.py`. Changed: `src/data/fields.ts` (the `secret` field of the plan, `fieldOfForm`, `isSecret`), `src/data/forms/index.ts`, `src/data/tuning.ts` (`shellCells`), `src/game/growth.ts` (`countFieldMinute`, `adultTier`, `pickAdult`, and the comments at :56), `src/data/book.ts`, `src/game/recipes.ts`, `src/game/forecast.ts` (rows, `isLocked`, `ruleOf`, `tierRivals`, the "Still open" line), `src/game/sim.ts` (the log line), `src/game/state.ts` (comments at :35 and :82), `src/game/combat/fight.ts`, `src/ui/BookPanel.tsx` (`RecipeCard`), `src/ui/ForecastPanel.tsx` (the lead line, the heading), `src/ui/DevTree.tsx` (the shell-minute inputs), `tests/helpers.ts`, `tests/combatGolden.ts` (the same leave-out as the special), `tests/data.test.ts`, `tests/hats.test.ts`, `tests/book.test.ts`, `tests/recipes.test.ts` (the literals and the title of the banned-words test, "for any of the 68 creatures of the Book"), `tests/growth-fields.test.ts` (only if the mock needs a field), `tests/fixtures/face-hashes.json`, `tools/art/paradise/emit_ts.py`, `face_hashes.py` and `selftest.py` (the secret roster; already done and checked: the existing generated files came out byte for byte the same), docs (progress, decisions, known-issues). CLAUDE.md is not edited (decision 13).

## 8. Verification (as the earlier slices; the numbers are in docs/progress.md, section A5)

Order: typecheck, `npm test`, build with warnings compared to `main`; the contact sheet of the three secrets (every variant on one sheet, looked at before any test: the look, the recolour in all three gift colours, the face rules); the browser checker at 320, 360 and 390 at ratio 1 and 2 and the landscape windows (the Book's Secret page in Adult Mode and in Kid Mode (the count line, three silhouettes, the hint only after the odd young is raised, the card text), the Forecast rows, heading and lead line, a young that reaches the secret in a fake clock run, the evolve scene); both mutation runners; the Kid compare; every new script and test reviewed by a cheap-model fresh-eyes agent before it counts; the ten older runners' `--list` and `--check-targets` after the edit to shared constants.

## 9. Not built, on purpose

A second player or a shell code to share, a server change, secrets from any young, secrets at tiers below 1, a fourth secret, a "shell" item or a Found Gift clue, a riddle slot in the Book before the parent is raised (decisions.md:673), any sound, a gallery page, new foods.

## 10. Questions for the owner (none blocks the build; my picks are above)

1. Is "a shell" = time in the other two fields (my reading, one player), or do you want a real link between two players? (The second needs a server and is not planned.)
2. Tier 1 care required (my pick), or tier 2 enough?
3. Only the odd young of each field (my pick), or any young?
4. The Book counts the secrets (68 total, my pick; a full Book of 65 then reads 95 percent), or a bonus row beside the 65 (the Book stays 100 percent, but a separate count is more code)?
5. The names Mossmantle, Pearlbell and Dawnquill, and the looks (my choice, shown on the contact sheet).
6. 30 minutes in each of the other two fields (my pick, `[tune]`).
7. CLAUDE.md:262 and the spec (line 565) call phase A5 "Share it"; nothing here is shared (my reading of the shells). Keep the name, or rename the phase "Secrets"? (CLAUDE.md is not edited without your yes.)
8. Spec line 652 says new creatures wait until the loop works; I read your approval of 2026-11-25 and 2026-11-28 as the go-ahead. Say so if not.
9. Spec 8 part 4, line 536 wants "a Book entry that records how it was found". I read that as the recipe card (the path to the secret), not a saved record of the one life that found it. A saved record would be a new field on the creature or the Book (no version bump, but more code and more for an old build to drop). Is the card enough?

## 11. What the review of v1 changed (2026-12-02, cheap-model reviewer on commit 210456c: 14 findings (3 high, 6 medium, 5 low); report text scratch-only in `a5/review-plan-1.md`)

All 14 checked against the code before accepting. 14 accepted, 3 of them with a different fix from the one proposed.

1. HIGH, `fieldOfForm` finds no secret: accepted, decision 9 and edge case 16.
2. HIGH, `adultTier` null for a secret: accepted with a different fix (it returns 1 and the recipe words check `isSecret` first, because the star and the Forecast tier then work unchanged), decision 9.
3. HIGH, old build and passive device, no version bump: accepted as a cost, not a gate (a bump makes the old build discard the save), decision 11, edge case 21, known-issues.md.
4. MEDIUM, hint in Kid Mode and Adult Mode: accepted with a correction (Kid Mode's cell already prints a hint for every unraised form, so the secret's hint shows there; Adult Mode's card is the place for the recipe, gated on the parent), section 2 and edge case 19.
5. MEDIUM, `isLocked` and `ruleOf` for the shells: accepted, edge case 17.
6. MEDIUM, tests that break: accepted, sections 3 and 7.
7. MEDIUM, the generator: accepted (done: emit_ts.py, face_hashes.py and selftest.py take the secret roster; the existing generated files came out identical), section 7.
8. MEDIUM, spec line 652: accepted, section 1 and question 8.
9. MEDIUM, a record of how it was found: accepted with the smallest fix (one log line and the recipe on the card, no saved record), decision 12. Withdrawn after review 2: the log is capped, so it is no record; question 9 (section 12 item 6).
10. LOW, the face rule claim: accepted, the claim is replaced by what `lib.problems` checks (edge case 12).
11. LOW, catch-up counts shell minutes: accepted as intended, decision 10 and edge case 18.
12. LOW, growth-fields.test.ts mock: accepted, edge case 22 and section 3.
13. LOW, comments: accepted, section 7.
14. LOW, the phase name: accepted as question 7.

## 12. What the review of v2 changed (2026-12-02, cheap-model reviewer on commit bafecfa: 17 findings (0 high, 9 medium, 8 low); report text scratch-only in `a5/review-plan-2.md`)

The reviewer read the committed plan only (no game code existed at bafecfa), so some findings name code that the working tree has changed since. Each was checked against the working tree and against `0f2a69a` (main) before accepting. 17 accepted in part or in whole; 5 were already true in the code and only the plan text changed; 1 is answered with an owner question instead of code.

1. MEDIUM, `tierRivals` offers the ordinary adult as the tier 1 rival to an odd young with its shells: accepted. The code already names the secret there (forecast.ts `tierRivals`); the plan did not list it. Section 7 lists it, edge 27, test "offers the secret, labelled Secret, as the rival ...", mutant in section 6.
2. MEDIUM, the log line cannot read the visited minutes (`evolveTo` resets the counters first): accepted as a plan defect. The code's line reads no counter: the other two fields are the secret's definition. Section 2 and edge 20 now say that.
3. MEDIUM, `hintFor` gives no hint for a secret after the parent is raised: already handled in the code (`if (isSecret(formId)) return secretHint`, after the parent check) with a positive test ("hints at a secret only once the young it grows from is raised"). Decision 7 and edge 14 now say where the hint shows.
4. MEDIUM, the Forecast screen would read "tier 1 of 4" for a secret: accepted, a real defect, fixed: `Lead` in ForecastPanel.tsx reads "Adult · secret" when `isSecret(shown)`. Section 2 and edge 16 corrected (the claim that forecast.ts:418 works unchanged was only true of the data); a browser check reads the line; mutant in section 6.
5. MEDIUM, the card would show the "Keep caring" note before the parent is raised: not a defect in the code (`RecipeCard` takes `recipe = null` while the secret is hidden and the note is part of the recipe). Edge 19 now names the note and asks the browser check to read the card text.
6. MEDIUM, the log is capped at 300, so one log line is no record: accepted. Decision 12 no longer calls the log a record; question 9 asks the owner whether the recipe card is enough. Section 11 item 9 is withdrawn (it said "accepted").
7. MEDIUM, Kid or Adult Mode for the hint: accepted, plan text only. Decision 7 and edges 14 and 19 now agree with section 2: Kid Mode's cell prints the hint, Adult Mode's card holds the recipe.
8. MEDIUM, the Kid compare does not visit the Book: accepted. Edge 14 and section 8 add a Kid Mode Book check to `secret-browser.mjs` (count line, three silhouettes, the hint only after the parent, fit at 320, 360, 390), with mutants.
9. MEDIUM, no passive-device edge: accepted. Edge 23, a test ("keeps a young's shell minutes in the saved game, and a copy left at home earns none"), a known-issues entry (to write).
10. LOW, the shell row values: the code already had pips 2 and `maxTaps` of 2 minus the cells; its value was not clamped, so 3 cells would read "3 / 2". Fixed (the value stops at 2); edge 24, test "stops a shell row at the cells the secret needs"; the test was shown failing on its own assertion with the clamp removed.
11. LOW, line citations: accepted, section 3 corrected (`evolveTo` sim.ts:124-141, `isLocked` forecast.ts:255-286); every other citation of section 3 re-checked against `0f2a69a`.
12. LOW, CLAUDE.md citations: accepted in part. "Share it" is at CLAUDE.md:262 (grepped) and at spec line 565 (added). The Book of 65 is not in section 7.8: CLAUDE.md:138 says 64 creatures and the special (the 65th); decision 13 and question 7 corrected.
13. LOW, the "Care" heading: accepted, fixed ("Care and shells" for an odd young), edge 17.
14. LOW, the dev panel: accepted, fixed (the shell-minute inputs for an odd young, as for a baby's field minutes); edge 28; typechecked, not tried in a browser.
15. LOW, edges without a mutant: accepted. Section 6 holds mutants for edges 5, 18, 21 and 25 (new); edge 13 has a test and no mutant, with the reason. The creature-moved-between-fields edge is new (25) with a test.
16. LOW, the banned-words test title: already 68 in the working tree; section 7 lists the title among the changed literals.
17. LOW, hostile counts: accepted as an edge and a test (edge 26); the proposed coercion on load is declined (YAGNI, the loader reads no counter strictly and a hand-edited save reaches only forms of the plan).

## 13. What the reviews of the code and the scripts changed (2026-12-02, cheap-model reviewers on commit d76ab36)

Review 3 read the game code and tests against `0f2a69a`: 10 findings (0 high, 1 medium, 9 low); report text scratch-only in `a5/review-code-1.md`. Review 4 read the verification scripts and `tests/secret.test.ts`: 13 findings (0 high, 2 medium, 11 low); report text scratch-only in `a5/review-scripts-1.md`. Each was checked against the file before it was accepted.

Review 3:

1. MEDIUM, the rival list labelled the secret "Tier 1": accepted. The label is "Secret" (forecast.ts `tierRivals`), edge 27, unit test with both outcomes.
2. LOW, a form forced from the dev panel wrote the "grew up in secret ... shells" line: accepted. The line moved from `evolveTo` to `evolveIfReady`; the forced-evolve test asserts no such line and no star.
3. LOW, a comment named `earnsSecret`, which does not exist: accepted, now `hasShells`.
4. LOW, perfect.ts comment "N of 65": accepted, now "N of <the Book's total>".
5. LOW, the "29 is none" title: accepted (review 4 item 4 found it too).
6. LOW, the "saved before shells counted" test: accepted in part. See review 4 item 2: the shape is the real old one, so the title now says why no migration is needed.
7. LOW, the "huge count" title: accepted, retitled to what it asserts.
8. LOW, an unused import: accepted, removed.
9. LOW, the fight test's creature count included the secrets: accepted, filtered with `isSecret`.
10. LOW, plausible: a tier 2 young with no shells yet gets an ordinary tier 1 rival that does not say the secret needs shells: declined. The lead line and the "Still open" line already say what a secret needs, and the rival names the adult that tier 1 care gives now; nothing is wrong in the brief's terms.

Review 4:

1. MEDIUM, the zero-run check covered every id on a full run narrowed by `--sizes` or `--modes`: accepted. It now covers only the ids named by `--only`.
2. MEDIUM, the "saved before shells counted" test used a fresh save: accepted in part. Every evolve resets the counters (sim.ts `freshCounters`) and `main` counted a baby's minutes only (`origin/main` growth.ts:57-61), so a young saved by the old build has `fieldMinutes: {}`, which is what the test builds; the test now asserts that raw shape and its title says no migration is needed. A creature saved with no `fieldMinutes` key at all is a shape no build wrote (`migrateSave` reads no counter and `fieldCells` would throw on it, as it already does for a baby): not tested, not a defect of this slice.
3. LOW, the passive-device title claimed a merge nothing ran: accepted, the parenthetical is cut. A real sync of two saves is not tried (sync.ts:207-208 is the rule; it is a known limit).
4. LOW, the "29 is none" title and the missing 44 case: accepted, retitled, 44 gives 2 cells and 45 gives 3.
5. LOW, the gift colour asserted only a hex shape: accepted. The expected literals were counted from the first drawings by a script that does not call `formColour`: Mossmantle `#e8dcc0` (the cream stalk, 392 pixels, ahead of the cap's 329), Pearlbell `#3c8d9c`, Dawnquill `#f6d4b8`.
6. LOW, the title promised a recipe the test does not check: accepted, the phrase is cut (the recipe words are asserted in the test above it).
7. LOW, `fit-book` measured only the first card in Adult Mode: accepted, all three cards.
8. LOW, a missing Playwright exited 1: accepted, exit 2 with a message.
9. LOW, the montage dropped the last frame and mislabelled the rest: accepted, it reads the 7 frames written and labels each with its clock time; the header is corrected.
10. LOW, `run-secret.sh` returned 1 for a script error of the sheet: accepted, if/then.
11. LOW, a generator comment had the stage the wrong way round: accepted, reworded.
12. LOW, plausible, the 40 pixel floors were not derived: accepted. The floor stays 40 and its source is written next to it (329 pixels of C in Mossmantle's drawing, 106 of B in Hollowbloom's; the first run counted 8840 and 2610 canvas pixels at 360x640 ratio 2, scratch run).
13. LOW, an unused import: accepted (the same as review 3 item 8).

Review 5 read the two new mutation runners and the edited scripts at 1773ac9: 9 findings (1 high, 2 medium, 6 low); report text scratch-only in `a5/review-runners-1.md`. All 9 accepted (5 in part, noted):

1. HIGH, the UI mutant `tier2-rival-ordinary-ui` still held the text from before the "Secret" label edit (0 occurrences): accepted and fixed. `--check-targets` of the UI runner had not been run on it yet; the review found it first.
2. MEDIUM, no mutant for `isPerfectGrowUp` (plan section 6 names it): accepted. `perfect-rejects-secret` (perfect.ts, with the `isSecret` import as its second edit), named test: the simulation test that asserts the star.
3. MEDIUM, the gift-colour test title claimed "commonest": accepted. The title now says what is asserted (the literal); the derivation stays in the comment, recounted by the reviewer (392, 575, 491) and by me.
4. LOW, section 6 named a "last minute only" mutant the runner does not hold: accepted. The plan now names the mutant the runner has (every other minute); the named one is not one text replace.
5. LOW, `card-hidden-for-all` replaces only the prefix of its line: accepted in part. The effect is the intended one (the `isSecret` test goes, the parent clause stays, so an ordinary form with an unraised parent is hidden too); a comment on the mutant says so.
6. LOW, two unused title constants (`D_PLAN`, `G_OWN`): accepted, deleted.
7. LOW, a missing or unreadable saved game printed FAIL (exit 1) in the checker: accepted, a `ScriptError` now exits 2.
8. LOW, the old-save test title promised "earns shells": accepted, retitled to "counts field minutes from then on", which it asserts.
9. LOW, `--equivalents` on the UI runner reported RUN OK with an empty list: accepted, it stops with exit 2. (One difference from the legacy runner's machinery, noted in the runner's docstring.)

Review 6 read the delta of the review 5 fixes (1773ac9..590a072): 4 findings (0 high, 1 medium, 3 low); report text scratch-only in `a5/review-delta-1.md`. All 4 accepted:

1. MEDIUM, the older recipes checker's "end of the panel" loops still ended on the Special page, which is no longer the last (the Secret page is): accepted. Both loops (`layout-cards` and `card-touch`) now also tap the Secret page's cell 0, their messages say "at or near the end", and the comment in `gen-saves-recipes.ts` is corrected.
2. LOW, the PASS text of `card-texts` said "63 names" (68 less the 2 raised is 66): accepted, the number is computed from `names.length - raisedNames.size`.
3. LOW, the checker's header still said a check never crashes the run: accepted, one sentence names the `ScriptError` exception (exit 2).
4. LOW, progress.md said 12 "of 65 creatures raised" strings (it was 13, counted from `1773ac9:tools/verify/recipes-browser.mjs`): accepted, corrected.

Review 7 read the edit that review 6 caused in the older recipes checker (590a072..a32bb5b): 1 finding (0 high, 0 medium, 1 low); report text scratch-only in `a5/review-old-checker-1.md`. Accepted: the messages and the PASS text of `card-touch` said the cells were "at the end of the panel", but only the Secret cell is on the last row (the panel is scrolled to its end before each tap). They now say what is measured. That wording fix (three strings, commit eeab0a3) was not reviewed again: it changes no code path (`node --check` passes, the diff is the strings only).
