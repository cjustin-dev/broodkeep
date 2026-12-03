# A5: Secret adults (plan v1, 2026-12-02, before any code, branch `adult-a5`, off `origin/main` 0f2a69a)

The last slice of the adult track (docs/adult-expansion-spec.md, Spec 8 part 4, lines 534 to 537). A4.5 is merged and live (PR #60). The owner's blanket approval of 2026-11-25 ("build out the rest", A3 to A5) and the reply of 2026-11-28 ("your suggestions are fine ... a beautiful engaging game") cover this slice. One pull request; I never merge.

## 1. What the sources say, and what is open

- Paradise plan, `docs/paradise-plan.md:85`: "Three secret adults need shells connected during the young stage (a Land shell with a Water and a Sky shell; how connecting works here is open, and it probably needs accounts). They wait."
- Spec 8 part 4, `docs/adult-expansion-spec.md:534-537`: secrets ship after accounts exist (they do: cloud saves are live since PR #17 and #19). Each secret needs a discoverable in-game hint, a recipe an adult can execute from the Forecast panel, and a Book entry that records how it was found.
- `docs/decisions.md:673` dropped the spec's "??? 64 / 65" slot with riddle hints from Found Gifts. Found Gifts, if they give Book clues, point at ordinary missing entries only.
- Spec "Do Not Build", `docs/adult-expansion-spec.md:645-653`: "New creatures before the loop above works". The loop (A1 to A4.5) works and is merged. PvP and a second player are not planned (CLAUDE.md section 9).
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

- The Book gets a page "Secret" after "Special": three cells, `bookTotal` becomes 68. A cell is a silhouette until raised (as every cell is). In Adult Mode the card shows the recipe, and the hint line appears once the odd young is raised ("Shells from both other fields"). Kid Mode shows only the pictures, as for every form.
- The Forecast (Adult Mode) shows, for a young that is an odd young, two rows with the other two fields and their cells out of 2, and the leader becomes the secret when the three conditions hold now. The rows reuse the existing "field" what-if input.
- The evolve scene, the Book star, the retire card and the legacy gift work for any adult form (A4.5, `formColour` reads the drawing).
- A secret adult that was raised with no mistake in the baby and kid stages too earns the Perfect star (it is tier 1 care by definition): `isPerfectGrowUp` (perfect.ts:37) is changed to accept a secret.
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
- Art: tools/art/paradise/ (lib.py draws a body and stamps the face from src/data/face-patterns.json; one file per young line; emit_ts.py writes the TypeScript; face_hashes.py writes tests/fixtures/face-hashes.json, which tests/face.test.ts compares).
- The odd young and their tier 1 adults: Sporeling and Hollowbloom (Land), Bellet and Stormbell (Water), Wisplet and Galecrown (Sky) (fields.ts, grepped).

## 4. Decisions (mine)

1. **Shells are field cells in the young stage; no new saved field, no version bump.** `countFieldMinute` counts for a baby and for a young. Its own field's minutes are counted too and ignored. (Nothing else reads a young's `fieldMinutes`: the dev panel's field inputs and the Forecast baby rows only.)
2. **Two cells in each other field (30 awake minutes).** `tuning.growth.shellCells = 2`. A young stage lasts 48 hours, so 60 minutes of visiting is cheap, and the cost is a choice, not a grind. `[tune]`.
3. **Tier 1 is required.** The secret is the best adult of a creature that also explored. It needs no new care rule.
4. **Only the odd young, one secret per field.** `FieldPlan.secret: string` (the adult id), its parent is `youngOther` by definition.
5. **The Book total is 68.** The page is called "Secret". The 65 stays the number of ordinary creatures. Three places read the total from the data and change by themselves: BookPanel.tsx:300 ("{raised} of {bookTotal()} creatures raised"), the log line at game/book.ts:12 and `bookPercent` at hud.ts:247. **Visible cost:** a player who has all 65 now reads "65 of 68" and 95 percent (floor of 95.6) until the secrets are raised. perfect.ts:53 only has the old number in a comment (fixed in the same change).
6. **Recipe words** (new, in recipes.ts, every string in one place as now): `recipeText.secret(fieldNames)`: "Young: after 48 hours, with 5 hunger cells, 5 happy cells and no mistakes, and at least 2 cells (30 awake minutes) in each of the Water and the Sky." The words name fields, never a creature.
7. **Hint line** (Book card, Adult Mode): "Shells from both other fields" once the parent young is raised; nothing before.
8. **No new sound, no new item, no new food, no second player, no code to share, no server change.**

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
12. Art: each secret passes the face rules and the size rules (two drawings, 48 px, six `W` pixels, an empty last row) and the face hash fixture holds them; the colour rule of A4.5 (`formColour`, the hue swap) gives a sensible result on all three (looked at on a contact sheet).
13. Retire and the legacy gift work on a secret (an adult is an adult: the A4.5 tests that iterate adults include them).
14. Kid Mode: the Book's Secret page shows pictures only; the Kid compare still reads 0 differences against `main` on its pages (it visits the room, habitat and arena and its saves hold no secret, and it does not visit the Book: said so in the progress entry).
15. The dev panel's form list shows them and a forced evolve to one works (the evolve scene, the Book star and the log line).

## 6. Mutation targets (each must fail its named test or check; the runners will hold the list)

`countFieldMinute` still baby only; the count for a kid or adult; own field counted as a shell; the cell size off by one minute (29 and 30); one shell cell short passes (1 and 2); `shellCells` read as 1; tier 1 not required; tier 2 gives the secret; the odd young test removed (any young gives it); `nextForm` ignores `youngHours`; `leadingForm` does not see the secret; `isPerfectGrowUp` rejects a secret; the fight list includes secrets; the Book page missing or in the wrong place; `lineageOf` gives the wrong parent; the hint shown before the parent is found; the Forecast rows shown for every young; the Forecast rows shown in Kid Mode; the recipe names a creature.

## 7. Files

New: `src/data/forms/secret.ts` (the three forms, generated), `tools/art/paradise/secret_*.py` (the drawings), `tests/secret.test.ts`, `tools/verify/secret-browser.mjs`, `tools/verify/gen-saves-secret.ts` and `.sh`, `tools/verify/mutate-secret-unit.py`, `tools/verify/mutate-secret-ui.py`. Changed: `src/data/fields.ts` (the `secret` field of the plan), `src/data/forms/index.ts`, `src/data/tuning.ts` (`shellCells`), `src/game/growth.ts`, `src/data/book.ts`, `src/game/recipes.ts`, `src/game/forecast.ts`, `src/game/perfect.ts`, `src/game/combat/fight.ts`, the Forecast and Book screens, `tests/helpers.ts`, `tests/combatGolden.ts` (the same leave-out as the special), the tests that pin 65 (book, recipes), `tests/fixtures/face-hashes.json`, docs (progress, decisions, known-issues, CLAUDE.md section 7.8 and the Book count line).

## 8. Verification (as the earlier slices; the numbers are written after the runs)

Order: typecheck, `npm test`, build with warnings compared to `main`; the contact sheet of the three secrets (every variant on one sheet, looked at before any test: the look, the recolour in all three gift colours, the face rules); the browser checker at 320, 360 and 390 at ratio 1 and 2 and the landscape windows (the Book's Secret page, the Forecast rows, a young that reaches the secret in a fake clock run, the evolve scene); both mutation runners; the Kid compare; every new script and test reviewed by a cheap-model fresh-eyes agent before it counts; the ten older runners' `--list` and `--check-targets` after the edit to shared constants.

## 9. Not built, on purpose

A second player or a shell code to share, a server change, secrets from any young, secrets at tiers below 1, a fourth secret, a "shell" item or a Found Gift clue, a riddle slot in the Book before the parent is raised (decisions.md:673), any sound, a gallery page, new foods.

## 10. Questions for the owner (none blocks the build; my picks are above)

1. Is "a shell" = time in the other two fields (my reading, one player), or do you want a real link between two players? (The second needs a server and is not planned.)
2. Tier 1 care required (my pick), or tier 2 enough?
3. Only the odd young of each field (my pick), or any young?
4. The Book counts the secrets (68 total, my pick; a full Book of 65 then reads 95 percent), or a bonus row beside the 65 (the Book stays 100 percent, but a separate count is more code)?
5. The names Mossmantle, Pearlbell and Dawnquill, and the looks (my choice, shown on the contact sheet).
6. 30 minutes in each of the other two fields (my pick, `[tune]`).
