# Soften mode (the last piece of Phase 5)

Started 2026-12-11 on the owner's "start the soften mode plan", the next item of the order I gave (Kid-compare Book page, PINs, soften mode), under the
standing orders of 2026-11-25 ("build out the rest", one pull request per slice, the owner merges) and 2026-11-28 ("a beautiful, engaging game").
Branch `soften-mode` in ~/broodkeep-a3, off `origin/main` 7ac232c.
Status: **plan version 4** (review 1 of version 1 found 18 problems, review 2 of version 2 found 14 and review 3 of version 3 found 15; section 8 and `docs/progress.md` say what was done with each;
version 4 is not reviewed yet). **Nothing is built.** Facts below were read in the code on that commit; a number written "will" is a plan, and a
behaviour written "not tried" has not been run.

What the spec already says (all in CLAUDE.md): line 140, "creatures with a scary edge get a rounder, friendlier 'soft look' and a cute nickname for that
profile, and death becomes 'fell asleep' followed by a new egg. Which of the 64 forms get a soft look is decided when Phase 5 starts"; line 129, the
`profiles` row lists "soften mode" and says it "comes with its own slice"; line 227, the Book "reads as 'forms you have met'"; line 231, "Befriend visitors
(soften mode option)". `docs/decisions.md:614` says visitor befriending waits for soften mode, and `docs/profiles-plan.md:269` says soften mode "needs the
soft looks decided". This plan decides them.

## 1. Scope

Soft mode is a switch for one player (each profile has its own save, so its own switch). With it on:

1. **Friendly faces.** A young or adult creature loses the angry brows and the two fang pixels of its standing look and wears a plain smile. Six creatures
   with a red or orange eye get an amber one. **No body is redrawn.**
2. **No death.** When care runs out the creature "fell asleep". It is drawn asleep in its bed (blanket and z, no grey, no tombstone); the card, the screen
   reader text and the Adult HUD say "fell asleep"; the sound is the bedtime cue; and the next step is the same New egg button.
3. **Gentler names.** A creature whose name sounds scary (Murkfang, Spitewing) shows a nickname (Murky, Buzzy) wherever the player reads its name. This is
   the last step of the build and can be cut without touching the others.

Not in (each is its own later slice, or a question for the owner in section 7):

- **Befriending visitors** (CLAUDE.md:231, Phase 7). It is a new way to play (rules, a screen, a save field), not a relabel, and `decisions.md:614` puts it
  after soften mode.
- **The Book wording "met"** (CLAUDE.md:227). "Met" only makes sense once a creature can be met without being raised, which is befriending. Until then the
  Book keeps "raised"; changing it now would rename a count without changing what it counts.
- **Redrawing a body.** Tusks, horns, spikes and bat wings stay (section 3, decision 5).
- **Fights.** Nobody dies in a fight (CLAUDE.md 7.6) and the lose text already reads "needs a rest" (`src/ui/ArenaBar.tsx:53`, `src/ui/Stage.tsx:75`).
- Play limits and quiet hours (their own Phase 5 slice), removing a profile, a lock stronger than the PIN screen lock, a D1 column or migration.

## 2. What is there now (read in the code on `main` 7ac232c, 2026-12-11)

**The field is waiting, and nothing else is.** `grep -rn -i "soften\|softLook\|soft look"` over `src functions migrations tests tools` finds three lines:
`src/game/types.ts:39` (a comment), `:53` (`softLook: null; // scary forms get a soft look in Phase 5`) and `src/data/forms/index.ts:15` (sets `softLook: null`
on every form). No test reads it.

**The setting.** A player's settings live in the save: `settings: { sleepStartHour, sleepEndHour, adultMode?: boolean }` (`src/game/state.ts:146`), where
"only `true` turns it on" (`isAdultMode`, `src/game/hud.ts:27`). `migrateSave` does not touch `settings` (the only `settings` lines in `state.ts` are the type
and `newSave`, `:146` and `:192`). Settings has a "Display" part with the Adult Mode checkbox (`src/ui/SettingsPanel.tsx:84-103`). The account's profile row
has no soften column (`migrations/0003_profiles.sql`).

**The gate.** `gateFor("settings", ...)` (`src/sync/lock.ts:31-38`): an adult profile's Settings are free; a kid profile's Settings ask for any adult's PIN
when some adult has one, and are free when none has.

**Death.** `src/game/care.ts:128-137` sets `phase = "dead"` and `death = { at, cause }` and logs `Died (cause)`. The words the player reads: `deathText` and
`DeathCard` (`src/ui/App.tsx:37-56`, "has passed away." and a cause line, with the New egg button; shown instead of the action bar at `:152`), the screen
reader text (`src/ui/Stage.tsx:66`), and "Passed away" on the Adult HUD (`src/ui/AdultHud.tsx:84`, `src/game/hud.ts:310`). The log line "Died (...)" is read
only in the developer panel (`src/ui/DevPanel.tsx:227`; the other `.log` hits in `src/ui` are the Forecast's own list). The scene
(`src/art/scene.ts`): `dead` at `:124`, a grey tint at `:130-133`, no hat at `:144`, not on the bed and at the grave spot at `:147-149`, a tombstone at
`:163-165`; the lights-off overlay is for `alive && c.sleep` only (`:193-194`). `pickFace` returns the lying picture for asleep and dead alike, but only an asleep
creature breathes (`src/art/face.ts:240-241`). Both worlds have `spots.bed`, `spots.dead` and `spots.stone` (`src/art/spots.ts`; the home's bed is
`bedLying`). The camera's Find button aims at the grave for a dead creature and at the bed for an asleep one (`src/ui/Stage.tsx:198-199`). A dead creature is always in the home world: `worldOf` (`Stage.tsx:109-112`) gives the one-line
world only to an alive creature in a field, the habitat or the arena (`atHabitat` and `atArena` need an alive creature, `src/ui/game.ts:144-150`). Death clears `call` and `sleep` (`care.ts:134-135`) but not `sick`, so a creature that
died sick would keep the green sick tint (`scene.ts:130-134`) if it were drawn as an asleep one. `Nav` shows only for an alive creature (`App.tsx:156`), so it
is hidden while dead.

**Sound.** `cueBetween` returns `"died"` for alive to dead (`src/audio/listen.ts:29`); `Game.listen()` calls it (`src/ui/game.ts:822-828`). The `died` cue is at
`src/data/sounds.ts:178` and the bedtime cue `lights-out` at `:172`. Tests: `tests/sound-listen.test.ts` (the pure function) and `tests/sound-game.test.ts`
(the wiring, with `tests/soundFake.ts`).

**Faces.** A drawing has no face; the engine stamps one (`stampFace`, `src/art/face.ts:99-148`) from `src/data/face-patterns.json`, which the Python tools in
`tools/art/paradise/` read too (`lib.stamp_face`, `lib.py:117`), and `tests/face.test.ts:14` checks the game against hashes the Python wrote
(`tests/fixtures/face-hashes.json`). In the young and adult styles the `open` and `up` looks are `{ brows: "angry", mouth: "neutral" }`, and the `neutral`
mouth is `T......T` over `MMMMMMMM` (adult; the young one is `T....T` over `MMMMMM`): the two fangs. `happy` is arch brows and `smile`; `sad` is worried brows,
a frown and a tear. The kid style has no brows and its `neutral` mouth is a 6 wide smile (`M....M`, `.MMMM.`), so a baby or kid already looks friendly.
11 forms replace some mouths with their own (`hollowbloom, ashwing, hearthwing, sootsnarl, dimwick, chirplet, gildcrest, downwren, peckjack, slumpfinch,
murkfang`; Murkfang's own `neutral`, `smile` and `yawn` carry 51 `T` pixels each, its `frown` 14 and its `flat` 12, a jagged maw); 2 sky forms have `mouth: null` (no mouth
to stamp, `src/data/forms/sky.ts:12` and `:72`). 14 forms carry `T` pixels in their body drawing (tusks, fangs, teeth).
**Red or orange eyes:** six forms have an iris `I` that is red or orange and bright (rule: hue under 0.08 or over 0.93, saturation over 0.45, brightness at
least 0.6): scorchlet `#ff6a3a`, ashwing `#ff6a3a`, sootsnarl `#ff5a2a`, spitewing `#e83a2a`, smogrump `#ff7a3a`, spinewad `#ff9a4a` (computed by script
2026-12-11; the dark brown irises of dugling and four others fail the brightness floor and are not counted).

**Where a creature is drawn.** `faceSprite(form, kind, frame, hat, recolour)` (`face.ts:215`) is the one factory, cached by a key that ends in
`colourKey(recolour)` (`:217`). It has **15 calls in 9 files** outside `face.ts` (`ForecastPanel` 1, `Picker` 1, `ShopPanel` 1, `moment` 2, `BookPanel` 4,
`TrainGame` 1, `habitat` 1, `arena` 2, `scene` 2; `face.ts` also calls itself twice, at `:221`, for the hatless picture and the second frame), and **11 picture ids built with `colourKey`** in the same 9 files (`ForecastPanel.tsx:42`,
`Picker.tsx:20`, `ShopPanel.tsx:56`, `moment.ts:155` and `:164`, `BookPanel.tsx:119`, `TrainGame.tsx:351`, `habitat.ts:127`, `arena.ts:185` and `:264`,
`scene.ts:146`), plus **3 Book ids**, `book:${found ? "face" : "dark"}:${id}` at `BookPanel.tsx:27,46,64`, which have no colour part (a Book silhouette is the same
picture in one colour, `src/art/silhouette.ts`), 14 ids in all. `Pic` and `spriteCanvas` cache by id (`src/ui/Icon.tsx:15-19`, `src/art/pixel.ts:34-37`; read, not
run). A picture whose id lacks the new flag would keep showing the old picture after the switch is flipped.

**Names.** A form's name reaches the player at 20 lines (review 1 counted them; checked): `Stage.tsx:65,72,665`, `ForecastPanel.tsx:45,140`,
`BookPanel.tsx:28,44,47,59,130,138,217,251` (`:130` goes through `legacyText.wears`, which calls `formName` at `src/game/legacy.ts:111`), `AdultHud.tsx:83,231`,
`App.tsx:45`, `GiftCard.tsx:63` (the heading and the intro), `retire.ts:39` (the retire card's name; `:44` is where `formName` is defined), `game.ts:562` (a spoken
line) and `forecast.ts:245`. The log lines (`sim.ts`, `book.ts`, `actions.ts`, `perfect.ts`, `fight.ts`) are printed only by the developer panel (`DevPanel.tsx:227`).

**Size.** The main chunk is 658.15 kB (the counted build of slice 2; `src`, `tests` and `tools` have not changed since) against the warning limit 670
(`vite.config.ts:38`): 11.85 kB of room.

**Sync.** Profile settings travel inside the save, which is the existing cloud save path. The rule is "the newest touch wins", a device that is open and
idle must not win over the device in use, and the older save goes to the backups (`docs/cloud-saves.md:47-51`); tests for a whole save are
`tests/cloud-sync.test.ts:231` and `:339`, none for one setting.

## 3. Decisions (mine unless it says owner)

1. **The switch lives in the save, not on the server.** `settings.softMode?: boolean`, only `true` turns it on, exactly like `adultMode`. No migration, no
   server route, no change to the profile row or the profiles list; the owner has nothing to run in D1. Why not a profile column (CLAUDE.md:129 lists it
   there): the game reads it from the open profile's save anyway, so a column would be a second copy that has to stay in step, plus a migration to run
   before the merge. CLAUDE.md:129 then needs one edit (section 7, question 7).
2. **Who can flip it.** Anyone who can open that profile's Settings, which is the lock that is already built (decision 4 of `profiles-plan.md`): an adult
   profile is free; a kid profile asks for any adult's PIN when some adult has one. **No new lock code.** The hole is the same as the other Settings holes
   (`profiles-plan.md` 11.2 item 6e): with no adult PIN set, a child can flip it. It is written in `known-issues.md` at build time.
3. **Default off for every profile**, a kid's included. The grown-up switches it on once in the kid's Settings. (Question 2 offers "on for new kid profiles";
   it needs the profile's kind at the moment a fresh save is made, which is more plumbing for one tap saved.)
4. **The switch changes how a state is shown, not the state.** A dead creature stays `phase: "dead"` with its `death` record. So soft mode never touches the
   rules (`care.ts`, `sim.ts`, `actions.ts` are unchanged), cloud saves need nothing new, and flipping the switch while the card is up swaps the tombstone
   and the bed at once, both ways. Deliberate, and written in known-issues.
5. **The soft look is made by the engine and a little data; no body is redrawn.** The owner's spec leaves the choice of which forms to me
   (CLAUDE.md:140). A quick scratch mock (2026-12-11, scratch only, `soft-mock.png` in the scratchpad) of 16 of the edgiest forms with these changes looked
   friendly: no brows, the kid smile for the mouth, own mouths ignored, a red iris turned amber. Murkfang's maw became a small smile. **Not softened, on
   purpose:** tusks (Brinetusk, Tuskmole, Rustgill), horns (Gravelhorn), spikes (Spinewad, Murkfang's fins), bat wings (Ashwing, Sootsnarl): with a smiling
   face they read as features, not threats. The owner may name a form to redraw; that would be its own art step.
6. **Which looks change.** In the young and adult styles only `open` and `up` (the two with angry brows) take a soft version: no brows, the mouth `soft`
   (the kid style's `neutral` mouth, `M....M` over `.MMMM.`, 6 wide, which centres on every canvas size: 20, 24, 36 and 48; not the kid `smile`, which is 4 wide).
   Every other look keeps the style's standard pattern, **except that a form's own custom mouths are ignored in every look while soft is on** (Murkfang's
   `smile` is also jagged, and `happy` uses `smile`; so `half` and `closed`, which use `flat`, change for all 11 custom-mouth forms, and `happy`, `yawn` and `sad` change for the 10 that define `smile`, `yawn` and
   `frown`: all but Hollowbloom, which defines only `neutral` and `flat`, `src/data/forms/land.ts:1704`). A form with
   `mouth: null` stays mouthless. A kid or baby form is pixel-identical in soft mode (no brows, the same mouth, no custom mouths), so the rule can run on
   every form without a case per stage.
7. **One source for the patterns.** The soft entries go in `face-patterns.json` (a `soft` block per style: the two looks and the `soft` mouth), read by
   `face.ts` and by `lib.stamp_face` (a new `soft` argument), so a contact sheet still shows what the game shows, and `face_hashes.py` writes a `soft` set
   of hashes into the same fixture that `tests/face.test.ts` already compares.
8. **The soft eye is data.** `src/data/soft.ts` holds `softLooks: Record<formId, { palette: { I: "#..." } }>` for the six forms (and nothing else), merged
   into `Form.softLook` in `src/data/forms/index.ts:15` (the type gets `{ palette: Record<string, string> } | null`). The amber is chosen on the contact sheet
   (the mock used hue 0.11, saturation 0.8, brightness 0.95). A recoloured creature (the legacy gift) keeps its soft iris: the colour swap never touches the
   face letters (`FACE_LETTERS`, `src/art/recolour.ts:9`, which includes `I`).
9. **Plumbing, so a site cannot be missed.** `faceSprite` gets a sixth parameter `soft`, optional and `false` by default. It is not required because
   `tsconfig.json` includes `tests`, and a required parameter would fail `npm run typecheck` at the 49 `faceSprite(` lines in `tests/` (`book` 1, `face` 9,
   `hats` 21, `recolour` 18). What catches a missed `src` site is the scan that already exists, `tests/recolour.test.ts:183-246` (its parser `callsIn` is at
   `:191-213`): it reads every `faceSprite(` call in `src`, pins the count (15), pins the text of the calls that pass no fifth argument and never a literal
   `null` there, and requires a file that passes a colour to mention `colourKey(`. Its own title says "that each key carries it is the browser's
   cross-screen check and its mutants" (`:240`), and the flag is done the same way. The scan is extended: each call passes a sixth argument that is not a literal
   (`true`, `false`, `null`, `undefined`), a file that passes it mentions `softKey(`, and its pinned list of plain calls goes (the blanket call in `scene.ts` and the
   three Book calls pass `soft` too, the blanket because its rows come from the soft picture). The cache key and the picture ids gain a `softKey(soft)` next to
   `colourKey(...)`: the 14 ids of section 2, of which the 7 `spriteCanvas` ids of the form `form:...` (`moment` 2, `habitat`, `arena` 2, `scene`, `ShopPanel`) will be
   built by one new exported helper (today they are seven inline template literals: `arena.ts:185,264`, `habitat.ts:127`, `moment.ts:155,164`, `scene.ts:146`,
   `ShopPanel.tsx:56`). `face.ts` calls itself twice at `:221` (the hatless picture, and the frame-0 picture a hat needs on the second frame): both pass `soft` too, or a hatted soft
   picture would be built on a normal face. The scan leaves `face.ts` out (`tests/recolour.test.ts:214-215`: its two recursive calls are held by the hat test), so case 12
   holds them, with a mutant. That each id carries it is case 15 on every screen, with one mutant per site. There is no scan that pins the 14 ids:
   `Picker.tsx` builds its id in a variable (`:20`, used at `:24`), and a scan for ids would also match the `egg:` and `icon:` ids of the same files (and the `field:` ids of `field.ts:17` and `forecast.ts:120`).
   `isSoft(save)` lives in a small new `src/game/soft.ts`. `drawHabitat` already has the save (`habitat.ts:136`); `drawMomentUnder` does not (`moment.ts:126`), so it
   takes the flag as a parameter from its caller.
10. **The fell-asleep picture is the asleep picture, through a soft-dead branch.** A dead creature is not `asleep` in the scene (death clears `c.sleep`,
    `care.ts:135`), so `scene.ts` gets one flag, `softDead = dead && soft`, and treats it as asleep and in bed wherever the code asks: `inBed` and `onBed` true at
    once (in the home it does not walk first), the face from `pickFace(view, true, false)` (the breathing lying picture; `pickFace` never breathes for a dead
    one, `face.ts:241`), the hat worn (`scene.ts:144` is `dead ? null : ...`), the blanket and the floating z, at `spots.bed(size)`, no tombstone, and **no
    tint at all**: a creature that died sick would otherwise get the green sick tint, so the tint is skipped for `softDead`. The room does not dim: the
    lights-out overlay stays for `alive && c.sleep`, because a dim room under the card all day would look like a fault (section 7 question 3 asks if you
    want it dimmed). The camera's Find (`Stage.tsx:197-198`) checks `job` first (aim at the bubble) and dead second: a creature that dies away keeps its `job` (`care.ts` never clears it,
    and `sim.ts:61-63` runs `stepCare` whatever the job), so the soft-dead branch goes before the job check, and soft off keeps today's behaviour (the bubble), which
    goes into known-issues. The scene's `off.dy` is 0 for a soft-dead creature (as for a dead one; the view's pose offsets may be stale), the picture flips with
    `view.facing` as now (a lying picture may face either way, as an asleep one does), and `moodOf` is unchanged (it still says `dead`, which only stops a meal at
    `idle.ts:239`). A dead creature has no tappables on the ground: `dropVisitIfGone` ends the visit when it died (`game.ts:576-579`; `tapEligible` needs an alive creature, `:490-493`),
    so `scene.ts:161` draws none; `retire.ts:40` reads `c.job` only after `retireRefusal` has turned a dead creature away (`:20`). `Nav` and the action bar stay hidden while dead, as now. The grave, the tombstone
    and `MEMORIAL` (the reserved floor, `src/data/home.ts:191`) stay as they are, so the old scene and the layout rules do not change; a soft player just
    cannot put a solid piece on the old grave tiles, which nobody sees. A dead creature is always in the home world, so the one-line room's `spots.dead` is
    not reached and needs no soft case.
11. **Words.** A new `src/data/soft.ts` table holds every soft string (the card title and a hint per cause, the screen reader line, the HUD label and the Settings hint); the old
    strings stay where they are. Proposed text (the owner's copy review, section 7 question 3): title `"{name} fell asleep."`; hints `hunger` "It got very
    hungry and needed a long rest.", `sickness` "It was not feeling well and needed a long rest.", `neglect` "It was alone for a long time and needed a long
    rest."; screen reader "{name} fell asleep."; HUD "Fell asleep". The button stays "New egg". CLAUDE.md:124 says "goes to sleep" and :140 "fell asleep"; the card uses "fell asleep" because it shows what has
    already happened, and :124 needs no edit.
12. **Sound.** `cueBetween(before, after, soft)` (an optional third parameter, `false` by default, so the 26 calls in `tests/sound-listen.test.ts` stay) returns
    `"lights-out"` instead of `"died"` for alive to dead when soft is on; every other transition, and the jump rule that silences a catch-up, are untouched.
    `Game.listen()` (`game.ts:822-828`, the only `src` caller) passes `isSoft(this.save)`, and `tests/sound-game.test.ts` covers that wiring. The cue is a lullaby of
    four slow notes down (`sounds.ts:171-175`), which fits a creature going to sleep; `lights-out` is only its id.
13. **Nicknames (the last step).** A table in `src/data/soft.ts`: formId to nickname, only for names that sound scary. Proposed (the owner's call, question 4):
    Murkfang Murky, Gutterfang Gutty, Rustgill Rusty, Spinewad Spiny, Sootsnarl Sooty, Spitewing Buzzy, Scrapjaw Scrappy, Tuskmole Tuskie, Bogviper Bogsy,
    Rampclaw Rampy, Chipclaw Chippy, Tatterwing Tatty. One helper `nameOf(formId, soft)` returns the nickname when soft and listed, else the form's name; `formName` (`retire.ts:44`, used by the Book, the gift card,
    the retire card and the spoken line) takes the flag, and the 20 sites of section 2 call one or the other. This is the costly part of the slice (20 sites, one
    of them through `legacyText.wears`), which is why it is last and can be cut. The log lines keep real names (developer panel only). A nickname is never longer than the name it replaces, is
    unique among all names and nicknames, and is plain ASCII, so the Book cells that fit now still fit.
14. **Dev panel unchanged.** "Egg after death" and "Dev: creature died" keep their words (adult only, behind the 7 taps and the PIN).
15. **Bundle.** Estimate 3 to 5 kB (patterns, two small tables, three branches); it stays under 670 if so. It is measured after the build, not assumed. If it
    ends above 670 the owner picks: raise the limit again, or a lazy chunk (the same choice as `profiles-plan.md` 11.5 item 1).

## 4. Edge cases (written before the code; each browser case names its mutant in section 5, a case with none is a unit test)

**The switch.**
1. Only `true` turns soft on: `false`, missing, `"true"`, `1`, `"yes"`, `{}` are off (unit; same rule as `adultMode`).
2. A save round trip (`JSON.stringify`, `migrateSave`) keeps `softMode: true` and does not add one to a save without it (unit).
3. The checkbox is in Settings (Display), off by default in an adult and a kid profile, and a tap saves it (read from the save in IndexedDB, a literal
   expected value). It survives a reload. It is 44 px high at 320, 360 and 390 at ratios 1 and 2 and on 740x360 and 844x390 (measured, not by eye).
4. In a kid profile when an adult has a PIN, the checkbox does not exist in the page until the pad is passed (the gate that is built).
5. The idle device and the touch. Flipping the switch goes through `game.act` like Adult Mode's checkbox, so it is a touch and device A's save is the newest.
   (a) Unit, `tests/cloud-sync.test.ts` with its harness: device B was open and idle with soft off (only its clock moved: not dirty); when B looks again it takes
   A's game and soft stays on; B does not upload over it; it asserts before the sync that B's copy has soft off and is not dirty. (b) Browser, signed in. The page is seeded with `seedKv`
   (`tools/verify/pins-browser.mjs:169-184`) with the record `cloud` = `{ username, signedIn: true, revision: 0, savedAt: 0, dirty: false }` in the IndexedDB database `broodkeep`,
   store `kv` (`src/sync/local.ts:8-9`; the first profile's key is `cloud`, a second one's `cloud:<id>`, `roster.ts:14-15`), as `pins-browser.mjs:240` does. The clock is frozen with
   `page.clock.setFixedTime` and then `page.clock.pauseAt` (`tools/verify/README.md:260`: `setFixedTime` alone leaves timers running), because the send is a `setTimeout` of
   `SYNC_DELAY_MS` = 30,000 (`sync.ts:7,217`); the script calls no `runFor`. Tap the checkbox, then read the `cloud` record at once: `dirty` is true and `savedAt` is the frozen
   clock (a literal). The page is not reloaded and not hidden between the tap and the read (`cloud.flush()` runs on a hidden page and on a reload, `main.tsx:109,119`,
   `App.tsx:91`; it would push and clear `dirty`, `sync.ts:283`). What the start-up pull gets with no server behind it is not tried: the case either answers the sync requests
   with a `page.route` stub (an account with no game, `save: null`, which `planAfterPull` turns into `nothing` for an untouched device, `sync.ts:55-60`) or runs against the
   local D1 server of `pins-browser.mjs`; chosen when the script is written.

**The face.**
6. For every form and every look, the game's soft stamp equals the Python soft stamp pixel for pixel (hash fixture), and the normal stamp still equals its
   hashes (the fixture keeps the old set unchanged).
7. A kid or baby form: soft equals normal for every look (unit, over the whole stage).
8. A young or adult form: the looks other than `open` and `up` are unchanged by soft when the form has no custom mouths; with custom mouths only the mouth
   rows differ and only in the looks that used a custom mouth.
9. The two mouthless forms stay mouthless (no `M` pixel) under soft.
10. The soft mouth centres on 20, 24, 36 and 48 wide pictures without throwing, for every form.
11. The six red or orange eyes: the test finds them with its own hue code (not the data's), asserts the list equals the six ids, asserts each has a soft iris,
    that no soft iris passes the red or orange rule, that the soft palette changes only `I`, and that the soft iris differs from the pupil `K` and the gloss `W`.
    A form that is not on the list has `softLook: null`.
12. Soft with the legacy colour (recolour) and with a hat: the body hue and the hat are as normal, the iris is the soft one (unit on the sprite rows and palette). A hatted soft picture shows the soft face (no brows, the soft mouth) on both frames (unit on the rows
    outside the hat's pixels; it holds the two recursive calls at `face.ts:221`).
13. The cache: soft and normal are separate entries; the same call twice returns the same object; flipping soft on and off returns each entry again (unit).
14. Every `faceSprite(` call in `src` outside `face.ts` passes a sixth argument that is not a literal, and every file that passes it mentions `softKey(` (the
    extended scan of decision 9; the call count is computed from the code, so a new call changes it and fails the test). That each of the 14 ids carries the flag
    is case 15's job.
15. Flipping the switch while a screen is open redraws at once, with no reload, on every screen that draws a creature: the room, a Book cell, an open Book card and a retired life's face in the Book (`BookPanel.tsx:119`), the Forecast picture, the arena (both fighters, the foe too), the habitat, the Train game's face, the hatch scene and the Shop preview (browser, each by a
    pixel read of the iris at a known spot; expected colours are literals from the data).
15b. The Picker tile reads its own profile's soft flag when it mounts (the picker shows only at the start of a session, so nothing flips under it): two
    profiles, one soft and one not, and the two tiles' irises differ accordingly (browser).

**Fell asleep.**
16. Soft off, dead: unchanged. The tombstone pixels are there and the body is grey tinted (browser, literal colours); the card reads "has passed away."
17. Soft on, dead, in the home (a dead creature is always in the home world): the lying creature is at the bed's spot, the blanket and z are drawn, the
    tombstone spot shows the floor, and no body pixel has the grey tint (browser).
17b. Soft on, dead of sickness (`sick` true): no body pixel has the green sick tint either (browser).
18. Soft on, dead, in the home with the bed moved in Decorate mode: the creature is at the moved bed (browser; the expected position is a literal pixel position worked out by hand for the saved layout, not read from `bedLying`). The
    camera's Find goes to the bed, not the grave.
18b. Soft on, a creature that died on a job (its `job` stays in the save): Find goes to the bed, not the bubble (browser, literal position). Soft off, the same save:
    Find still goes to the bubble (today's behaviour, pinned so a change is noticed).
19. Soft on, dead: the visible words contain "fell asleep" and none of the banned words of case 27 (browser reads the page text; a unit test scans
    the whole `softText` table for the same words as well).
20. Each death cause (`hunger`, `sickness`, `neglect`) has a soft hint (unit over the keys of `deathText`, so a new cause without one fails).
21. Soft on, Adult Mode on: the HUD label and the context line say "Fell asleep" (unit on `contextLine` and the stage label helper). Soft on and alive, an
    egg, away, asleep: every one of those lines equals the soft-off line (unit over the same saves).
22. New egg from the soft card works as before: a fresh egg, `death` cleared, the card gone (browser).
23. A hat is worn in the fell-asleep picture (an asleep creature wears it) (browser pixel).
24. Sound: soft on, alive to dead gives `"lights-out"`; soft off gives `"died"`; the big-jump rule still gives nothing in both; wake, lights-out and call
    cues are the same in both (unit on `cueBetween`, table over the transitions); and `Game` plays the soft cue (`tests/sound-game.test.ts` style, fake engine).
25. Flip soft on and off while the card is up: the picture and the words follow each time and `save.death` is unchanged (browser reads the saved record).

**Nicknames.**
26. `nameOf` returns the nickname only when soft is on and the form is listed; unknown ids keep the existing fallback ("A creature" in `retire.ts:44`).
27. The table: every key is a real form id; nicknames are unique, differ from every form name, are never longer than the name they replace, plain ASCII
    letters, and contain none of the banned words: die, died, dies, dying, dead, death, passed away, gone, kill (unit; the same list serves case 19's scan of the soft
    text table).
28. No file in `src/ui` or `src/game` prints a form's name except through `nameOf` or `formName` (a source scan that matches `.name` on a form, `formName(`,
    `getForm(` and `forms[`, with an allow list: the 20 sites of section 2, the two helper bodies (`formName` at `retire.ts:44` and its call in `legacy.ts:111`), `DevTree.tsx`, `DevPanel.tsx` and the log lines; the list is computed at build and
    written in the test).
29. The Book shows the nickname in a raised cell and on its card with soft on, the real name with it off, and an unraised cell stays "???" (browser). Each
    name fits its box: a Range measure at 320, 360, 390 and `scrollWidth <= W` on every screen touched.

**Layout.** 30. The new Settings line and its hint: no overflow at 320, 360, 390 (ratios 1 and 2) and on the two landscape phone windows; `scrollWidth <= W`
where W is the width the run set.

## 5. Mutants (a unit runner `mutate-soft-unit.py` and a screen runner `mutate-soft-ui.py`, in the pattern of `mutate-pins-*`; a unit mutant names the test that must fail when the runner is written, a screen mutant names its case in brackets or the case it belongs to)

Unit (the failing test is named when the runner is written): `isSoft` as `Boolean(...)` (case 1); the soft brows kept on `open`; on `up` not overridden; the
soft mouth not applied; custom mouths ignored only for `open` and `up`; custom mouths not ignored; soft changing the `sad` brows; a mouth added to a mouthless form (case 9); the soft mouth off centre by one; a soft iris dropped from each of the six (six mutants, one per form); a soft iris equal to the old one; the soft palette replacing the whole palette; recolour dropped when soft; the soft
cache key missing from the key; the mention of `softKey(` removed from a file that passes `soft` (the file-level scan); a literal `false` passed as the sixth argument (the scan); one `faceSprite(` call left without the sixth argument (the scan); `migrateSave` resetting `settings` (case 2); `planAfterPull` returning `push` for a clean device that sees another revision, so an idle device uploads over the one in use (case 5a); the hat dropped when soft is on (case 12); `soft` not passed at the two `face.ts:221` calls (case 12); `nameOf` reading the form's name with no fallback for an unknown id (case 26); a nickname with a non-ASCII letter (case 27); the death hint missing for one cause; a banned word in a hint;
`contextLine` soft label ignored; the AdultHud label ignored; `cueBetween` ignoring soft; the jump rule skipped in the soft branch; `Game.listen` not
passing the flag; `nameOf` ignoring soft; `nameOf` returning a nickname when soft is off; a duplicate nickname; a nickname equal to a form's name (case 27); a nickname key that is not a form id (case 27); a nickname longer than its name; a nickname with a banned word; a name read left in
`src/ui` or `src/game` (the scan).

Not mutated, argued equivalent: soft applied to the kid style. The kid style has no brows and its `neutral` mouth is the soft mouth, and no kid form has custom
mouths, so the output is equal and no test can fail it (case 7 stays as a plain test). It is applied once by hand at build before it is written into an
equivalents list.

Screen: the checkbox missing; the checkbox writing `adultMode`; the toggle not saving; the checkbox 30 px high (case 3); the checkbox changing the save without `game.act`, so the flip is not a touch (case 5); the Settings gate not reaching the
checkbox (a kid profile with an adult PIN shows it with no pad); `softKey` dropped from the `scene` id, from the `arena` ids, from the `moment` ids, from
`ShopPanel`, from `Picker` (case 15b), from `habitat`, from `TrainGame`, from the three Book ids, from the retired-life id (`BookPanel.tsx:119`), from `Forecast` (each fails the redraw check of case 15 on its own
screen); the hat left off the fell-asleep picture (case 23); the sick tint kept (case 17b); the tombstone not drawn when soft is off, and the card text swapped whatever the switch (case 16); the soft-dead Find branch placed after the job check, and taken when soft is off (case 18b, two mutants); the flip clearing `save.death` (case 25); a nickname wider than a Book
cell (case 29); the Settings hint set to no wrap (case 30); the scene ignoring soft; the tombstone drawn when soft; the grey tint
kept when soft; the bed spot not used in the home; Find still at the grave; the card text not swapped; the New egg button missing on the soft card; a
nickname not used in the Book; a nickname used when soft is off. Argued equivalents (if any) are applied once by hand before they are written down.

## 6. Order of work and gates

Each step ends with the gates that apply, and the review of each new script comes before its first counted run (the working rules).

1. **Contact sheet first.** Extend `tools/art/paradise/lib.py` (`stamp_face` soft argument), `sheet.py` (a `--soft` mode that puts normal and soft side by
   side for all 68 forms: open, happy, sad) and `face_hashes.py` (the soft set); add the cases to `selftest.py`. Look at the sheet before any test is written.
   Choose the amber there.
2. **The switch and the data:** `settings.softMode`, `src/game/soft.ts`, the Settings checkbox, `src/data/soft.ts`, the patterns in `face-patterns.json`,
   `stampFace` soft, `Form.softLook`. No screen draws soft yet. Unit tests (cases 1, 2, 5a, 6 to 13).
3. **Plumbing:** the optional `soft` argument at the 15 calls and at the two recursive calls in `face.ts:221`, and `softKey` at the 14 ids; the extended scan in `tests/recolour.test.ts` (decision 9), which is case 14. Gate: **Kid compare against `main` with soft off must say 0 differences
   over 78 pages** (the regression gate for the plumbing). It does not visit Settings (`known-issues.md:757`) and it throws on any
   save that is neither an egg nor alive (`tools/verify/kid-compare.mjs:111-112`), so a dead creature is never compared; Settings and the dead scene are
   the browser script's job (the start pad and the developer panel are not touched by this slice). Then the browser cases 3, 4, 5b, 15, 15b and 30.
4. **Fell asleep:** scene, the card, the aria text, the HUDs, the sound, Find. Cases 16 to 25 (20, 21 and 24 are unit tests, the others browser).
5. **Nicknames:** `nameOf`, `formName` and the 20 sites; cases 26 to 29.
6. **Verification tools:** `tools/verify/soft-browser.mjs` (with `run-soft.sh` on `lib.sh`, saves from a `gen-saves-soft.ts`), the two mutation runners, a
   contact sheet script for the browser screens. Reviewed (cheap model, no files created) before any run; then the counted batch under one `touch`.
7. **Older runners:** after the edits, run every unit runner's `--list` and every screen runner's `--check-targets` and `--check-targets --equivalents`
   (`face.ts`, `scene.ts`, `Stage.tsx`, `App.tsx`, `hud.ts`, `listen.ts`, `BookPanel.tsx` and `SettingsPanel.tsx` are targets of earlier slices) and repair
   displaced mutants before this slice's own run.
8. **Final gate:** `npm run typecheck`, `npm test` (warnings compared with `main`, which now prints 5 SQLite notices: the 4 it had, plus the one the PIN slice's `tests/cloud-pin.test.ts` added, as the slice 2 entry in `docs/progress.md` says), `npm run build` (no warnings, the chunk against 670),
   Kid compare 0 differences, the Pages check run on the PR head, then the merge-time texts.

Reviews: plan reviews by a cheap `reviewer` until one finds nothing (the pattern of slices 1 and 2; a review of review prose is briefed "report only defects
of fact in the changed lines"), code reviews as built, one review of the results entry.

Docs to touch at build: `docs/known-issues.md` (decisions 2 and 4, the tusks), `docs/decisions.md` (decisions 1, 5, 6 and 10), `docs/progress.md`, `src/data/README.md`
and `src/audio/README.md` if they list what they hold, and, after the owner's yes, CLAUDE.md:129 and :140 (section 7, question 7).

## 7. For the owner (defaults stand unless you say otherwise)

1. **Name of the switch.** Default "Soft Mode", with the hint "Friendlier faces. A creature that runs out of care is shown asleep in its bed, with no grave. It is
   saved for this player only." (parallel to "Adult Mode").
2. **Default for a new kid profile.** Default: off, and the grown-up turns it on. Alternative: on for every new kid profile (more plumbing).
3. **The "fell asleep" words** in decision 11, and whether the room should dim (default: it does not; decision 10). Say what you want to read to a child.
4. **Nicknames** in decision 13: keep, change a name, or drop them (the last step can be left out).
5. **Tusks, horns, spikes and wings stay** (decision 5). Name any form you want redrawn and I will plan it as its own art step.
6. **Befriending visitors and the Book wording "met"** wait for their own slice (section 1). Say if you want either in this one.
7. **Project CLAUDE.md edits (need your yes, not applied):** line 129, replace `soften mode, settings)`. For now the settings (sleeping hours) stay inside the
   save, and soften mode comes with its own slice.` with `settings)`. The settings, soft mode included, live inside the save.`; line 140, replace the last
   sentence ("Which of the 64 forms ... Phase 5 starts.") with the decision as built.
8. **The holes** (decision 2): a profile without an adult PIN can be flipped by the child using it. Same as the other Settings holes; no new lock.
9. **A suggestion, not in the plan:** on the Picker, show a creature that fell asleep with closed eyes (today a dead creature's tile shows the awake face,
   `Picker.tsx:19`). One condition and one more case. Default: not done. **Built 2026-12-12 at the owner's request** (docs/decisions.md, "Picker shows a creature that fell asleep").

## 8. Review log

**Review 1** (cheap-model `reviewer`, version 1 at 695c66f, brief `brief-soften-plan-1.md`, scratch-only): **18 findings**, report saved verbatim as
`review-soften-plan-1.md` (scratch-only). All 18 were checked against the code and taken (the full dispositions, with the reviewer's words, are in
`docs/progress.md`): 1 (20 name sites, not 15), 2 and 3 (the tests would not typecheck with a required argument; decision 9 now makes it optional and extends the
existing scan in `tests/recolour.test.ts`), 4 (decision 6 reworded), 5 (CLAUDE.md:124 named in decision 11), 6 (a dead creature is home-only), 7 (habitat and
TrainGame added), 8 (Book ids), 9 (the equivalent mutant dropped), 10 (literal bed pixels), 11 (mutants added), 12 (habitat has the save), 13 (the soft-dead
scene branch written out), 14 (`neutral`), 15 (the lullaby choice stated), 16 (the Picker case restated), 17 (sick tint), 18 (`MEMORIAL` stays).
The reviewer also reported one stray redirect attempt, denied; no file was created.

**Review 2** (cheap-model `reviewer`, the delta 695c66f to 83f766c, brief `brief-soften-plan-2.md`, scratch-only): **14 findings**, report saved verbatim as `review-soften-plan-2.md`
(scratch-only). All 14 were checked and taken (dispositions with the reviewer's words are in `docs/progress.md`): 1 (Hollowbloom defines only two mouths), 2 and 3 (the
14-id scan could not work and a literal `false` would pass; decision 9 now extends the existing file-level scan and refuses a literal), 4 (Find checks `job`
first; case 18b), 5 (case 5 got a browser half), 6 (`BookPanel.tsx:119`), 7 (step order), 8 (case 16 mutants), 9 (helper bodies on the allow list), 10 (`off.dy`,
flip, `moodOf` decided), 11 (section 5 header), 12 and 13 (citations), 14 (two quotes in `docs/progress.md`). The scope notes (four unit cases with no mutant, the banned
list unnamed) were taken too.

**Review 3** (cheap-model `reviewer`, the delta 83f766c to befa18b, brief `brief-soften-plan-3.md`, scratch-only): **15 findings**, report saved verbatim as `review-soften-plan-3.md`
(scratch-only). All 15 were checked against the code and the saved reports and taken (dispositions with the reviewer's words are in `docs/progress.md`): 1 (`face.ts:221` calls
itself twice and both calls must pass `soft`: case 12 and a mutant), 2 (the `form:` helper is new, so "will be"), 3 and 4 (case 5b names `pauseAt`, the seeded record, the
stub or server and no reload), 5 to 7 (mutants for cases 5a, 18b soft off and 27), 8 (the Settings hint no longer says "passing away" and joins the scanned table), 9 (the
`field:` ids are in other files), 10 (steps 3 and 4, case 30), 11 (the Next line), 12, 13 and 15 (three quotes in `docs/progress.md`), 14 (the test title is quoted). The
two reads the reviewer did not trace (`scene.ts:161`, `retire.ts:40`) were traced and need no change (decision 10).

(Version 4 has not been reviewed; its new citations were grepped, not reviewed.)
