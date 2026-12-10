# Sound pass (plan v3, 2026-12-09, branch `adult-sound`, off `origin/main` cb4702c; v1 (commit 759894f) went to a cheap-model reviewer, 21 findings, section 11; v2 (commit ba5d43a) went to a second, 14 findings, section 12)

The owner said "start the sound pass" on 2026-12-09 and then "go ahead with your picks" (both genuine messages). Every earlier slice left sound out and wrote down why: progress.md:1164 ("a sound pass ... needs a yes"), decisions.md:1172 and :1188 ("sound (its own slice, needs the owner's yes)"), decisions.md:1129 ("a tick on a hit comes with the sound phase"), and :1158 and :1205, which list sound among the things not built. The standing orders of 2026-11-25 ("one PR per slice") and 2026-11-28 ("a beautiful, engaging game") cover how it is built. The owner merges; I do not.

Two slices, one PR each. **S1** is the engine, the mute switch, the dev-mode listening list and the sounds of the home: touches, meals, calls, sleep, hatch and evolve. **S2** is the arena, the three training games and the Adult Mode extras; it gets its own plan section when S1 has merged. This file plans S1 in full and S2 in outline.

## 1. What the sources say, and what is open

- `CLAUDE.md:49`: "Synthesized chiptune bleeps with the Web Audio API. No sound files needed, tiny, mute toggle."
- `CLAUDE.md:222`: poking, petting and tickling "each give a different reaction and sound". `CLAUDE.md:226`: call bubbles carry "a soft sound, never nagging". `CLAUDE.md:246` (Kid UI): "a sound cue when it needs attention". `CLAUDE.md:260` (Phase 7): "synthesized sound with mute toggle". Section 7.8 also lists "Evolution moments: glow, flash, fanfare, then the reveal" and a lights-out ritual with a lullaby.
- `docs/adult-expansion-spec.md:235`, `:239`, `:270`: every training game is playable with the sound off, and "no required audio cues". So every cue here repeats something the screen already shows. Nothing reads whether sound is on.
- `docs/adult-a4-plan.md:109`: "a tick on every hit can come with the sound phase". `docs/known-issues.md:646`: there is no latency setting, so a hit tick plays when the tap lands and is never scheduled to a beat.
- Open: what the sounds are like. I cannot hear them. Section 8 says what I can measure and what only the owner can judge.

## 2. The design (mine, each changeable)

1. **Sound is a twin of what is already on screen.** A cue plays at the place the picture reacts, and never on its own idea. No cue changes a save, a timer or a button.
2. **Five small parts, no sound files:**
   - `src/data/sounds.ts`: the cue list as data (notes as semitones above C5, start, length, wave), the numbers (master gain, the same-cue gap, the voice cap, the quiet rule's limit), the scale, and the creature's voice: a number of scale steps per stage.
   - `src/audio/plan.ts`: pure. A cue id and a stage become a list of notes with frequencies, start and end times and peaks. The unit tests read this.
   - `src/audio/engine.ts`: `createEngine(env)` where `env` gives the context factory, the clock and "is the page hidden". It owns unlock, mute (and the mute flag in `localStorage`, this device only: a phone in a quiet room is not a setting of the game, and the save syncs to the cloud), the gap, the voice cap and all error handling. Tests give it a fake context.
   - `src/audio/cue.ts`: `cue(id, voice?)` hands the id to an installed sink and does nothing when none is installed (so game rules and tests never touch audio). `src/audio/index.ts` installs the real engine and the gesture and visibility listeners.
   - `src/audio/listen.ts`: `snapOf(save)`, `cueBetween(a, b)` and `voiceOf(save)` (the creature's stage, or null).
3. **A pleasant sound, by rule.** Tonal cues use only C major pentatonic (semitones 0, 2, 4, 7, 9 of any octave around C5), so any two of them agree; this holds for the voiced cues at every stage too, because a voice moves a cue by steps of the scale, not by semitones. Waves are sine and triangle for the home; square belongs to S2's fights. Each note has a 5 ms attack from silence and a decay to silence. A master gain and a compressor sit before the speakers. The one cue marked `free` (the refusal) may leave the scale; it is low, short and soft.
4. **Two ways a cue fires.**
   - *At a site*, where the code already shows the reaction: the cue call goes next to the `triggerPose`, `startEating` or `addSparkles` line it belongs with (sites in section 3).
   - *From a snapshot diff*, for what time does, not a tap. `Snap` is `{ phase, bornAt, call, asleep, at }` where `at` is `save.lastSimulatedAt`. `Game.changed()` takes `snapOf(save)`, **stores it first**, then asks `cueBetween(last, now)` for at most one cue, by priority: died, wake, lights-out, a new call, and offers it to the sink. The snapshot advances whether or not the engine plays the cue (hidden, muted, inside the gap, locked), so a call that rose while the page was hidden is never voiced when it returns.
   - **The quiet rule** has three parts, and any one of them keeps a step silent. (1) Game time, in `cueBetween`: `at` moved back, or forward by more than 2 game minutes (`liveJumpMinutes`). That covers the constructor's catch-up, a synced save that is hours old (the sync path hands `replaceSave` an old save and the next tick catches it up), a dev skip and a 1000x clock. (2) Real time, in `Game.tick`: the tick comes more than 5 seconds (`awayMs`) after the last one, which means the page was away (a phone in a pocket moves the game clock by only a minute or two, which part 1 alone would voice on return). (3) The dev clock: any tick while `devSpeed` is above 1 (at 10x and 100x a tick moves `at` by two minutes at most). `replaceSave` also resets the snapshot without a sound; the constructor stores the first snapshot after its own catch-up tick (the first `listen` only stores). The whole listen step sits in a try and catch, so a failing diff can never skip the save or the rest of the tick.
   - The diff only reads the creature during the same life: another `bornAt` (a hatch after a death) is not "a call began" or "it fell asleep". `died` is alive to dead only. A retire (alive to egg) and a new egg (dead to egg) are silent in S1. A change of call kind during one life counts as a new call, voiced once: a new need is a new sound, and there is no cooldown (YAGNI; the owner can ask for one).
5. **The creature has a voice.** Its three own cues (`poke`, `pet`, `tickle`, the voiced set) move by steps of the scale for its stage: baby +5 (an octave), kid +2, young 0, adult -3 (`voices` in `data/sounds.ts`, planned values). A baby chirps high and an adult speaks low, and they still agree with every other cue.
6. **Calls never nag.** One short motif when a call starts, five motifs (one per `CallKind`) with different shapes so a child who cannot read can tell hungry from sick. It does not repeat while the call lasts, and none plays while the page is hidden.
7. **Every gesture wakes a sleeping engine.** The first pointerdown or keydown creates the context. Every later one calls `unlock()` again, which resumes a context that is not running (after a hidden page, or a phone call), so sound returns at the next touch.

### S1 cues (19)

| Cue | Voiced | Fires at | Sound |
|---|---|---|---|
| `poke` | yes | every tap on a living, awake creature that is not the third quick tap (so a fast triple plays poke, poke, tickle) | one short high blip |
| `pet` | yes | each pet by an awake creature, the repeat every 800 ms while held included (the gap keeps it from stacking) | soft two-note purr |
| `tickle` | yes | the third quick tap | four quick rising notes |
| `egg-tap` | no | a tap on the egg, hatched or not | a wooden knock |
| `eat` | no | a meal that was eaten (`result === "ate"`) | a landing tick at 0.30 s, just before the first bite, then one bite at `MEAL.drop + k * MEAL.bite` for k = 0 to 3 |
| `clean` | no | the creature was cleaned | a short rising sparkle |
| `cure` | no | medicine cured it | three soft rising notes |
| `refuse` | no | inside `shake()` (`ActionBar.tsx:40`, called from `onFood`, `onPlace`, `onFeedButton`, `onMedicine`, `onLights`) and in the four places that call `triggerPose(.., "refuse")` directly (:52, :69, :106, :116), which become `shake()` | two low flat notes, `free` |
| `hop` | no | the creature was taken somewhere (`ActionBar.onPlace` only; the hop at a job start, `HabitatBar.tsx:54`, and at a fight start, `ArenaBar.tsx:238`, go to S2) | a small rising slide |
| `hatch` | no | the hatch scene starts (`Stage.tsx` where `sceneNow` flips; a scene that a catch-up started sounds too, because the picture is on screen); the bright part starts at `HATCH.pop` | three cracks, then a bright arpeggio |
| `evolve` | no | the evolve scene starts; the bright part starts at `EVOLVE.swap` | a rising glow, then a bright arpeggio |
| `call-hungry`, `call-dirty`, `call-sad`, `call-sick`, `call-sleepy` | no | a call starts | rising pair, bounce, falling pair, low trill, one slow fall |
| `lights-out` | no | the creature falls asleep, by the lights button or by the clock | four slow soft notes (the lullaby) |
| `wake` | no | it wakes while the page is open | three rising notes, soft |
| `died` | no | the creature dies while the page is open (alive to dead) | a slow falling pair |

### S2 (outline only; its own plan section later)

Arena hit, crit, guard, parry, miss and the win and lose phrases; the timing pad's Perfect, Good and Early; the three training games' hit, miss and result phrases (Bronze, Silver, Gold); Adult Mode extras: the initiative offer, the four field tappables, a Bond level-up, the shop, a paid request, a gift, the Perfect star, a retire and a secret's reveal. The square wave belongs here, and so does an optional start offset on the sink if a cue ever needs to be timed.

## 3. What is true today (each fact grepped on 2026-12-09 on `adult-sound`, head cb4702c; the reviewer rechecked the lines at 759894f)

- No audio code: `grep -rn AudioContext src` finds nothing; `src/audio/` held `README.md`, one line.
- `Game` (`src/ui/game.ts`): `lastReal` :106, `constructor` :119 (ends with a catch-up `tick()`), `changed` :734, `tick` :750, `act` :762, `replaceSave` :768. `simulateTo` (`game/sim.ts:26-54`) returns the minutes of game time it covered and moves `save.lastSimulatedAt`; a dev skip goes through `act` (`DevPanel.tsx:73`); the dev speeds are 1, 10, 100 and 1000 (`DevPanel.tsx:29`); the one-second tick and the tick on return are `App.tsx:95-97`.
- The settings are `save.settings` (`src/game/state.ts:146`: sleep hours and `adultMode`), so they sync with the cloud save. The mute flag is deliberately not there. `SettingsPanel.tsx` has a "Display" fieldset with the Adult Mode checkbox (`label.check`); the new "Sound" fieldset goes beside it. There is **no PIN today**: tapping the version 7 times calls `onDev()` directly (`SettingsPanel.tsx:37-43`; the comment at :2 says Phase 5 will add one). `sync/choice.ts` uses `sessionStorage` behind try and catch; nothing in `src` uses `localStorage` yet.
- Where the picture reacts today: `ActionBar.tsx` `shake` :40, `onFood` :43, `onPlace` :59, `onFeedButton` :73, `onClean` :88, `onMedicine` :96, `onLights` :109; `Stage.tsx` `pet` :393, `tap` :403 (egg wobble, tickle on 3 taps within 1200 ms, else startle), the pet repeat `setInterval(.., 800)` :506 and :527, the frame step capped at 0.25 s :237, and the scene notice at :267 (`sceneNow` flips when `view.moment` appears; `Moment.kind` is "hatch" or "evolve", `art/moment.ts:27`). `art/idle.ts` has `MEAL = { drop: 0.35, bite: 0.4, bites: 4 }` :106 and `foodLeft` :182 (bite k is taken at `drop + k * bite`); `art/moment.ts` has `HATCH.pop` 1.4 and `EVOLVE.swap` 1.4 (:35-36).
- A creature's call is `creature.call` (`state.ts:90`), set and cleared in `game/care.ts:134-165`; `creature.sleep` is non-null while asleep. `Phase` is "egg", "alive" or "dead".
- `Stage` type: `"baby" | "kid" | "young" | "adult"` (`game/types.ts:14`), a form's `stage` (`game/types.ts:42`).
- Vitest runs in plain Node (`vite.config.ts` `test.include` only; no DOM). Tests already build a `Game` with `vi.mock("../src/sync/local", ...)`, `vi.useFakeTimers()` and `vi.stubGlobal("window", globalThis)` (`tests/game-save-hook.test.ts:10-26`).
- The Kid compare (`tools/verify/kid-compare.mjs`) visits the pages `room`, `room-feed`, `habitat` and `arena`, not Settings. A new Settings fieldset is therefore not covered by it, and the new browser check must cover it.
- Bundle: measured on 2026-12-09 at cb4702c with the new data file and planner in the tree but unused: `index-Cma5vBq8.js` 636.71 kB (the same file as A5's final build), limit 650, so 13.29 kB is left. S1's budget is 6 kB (the real figure comes from the build after the code is in).

## 4. Decisions (mine; the owner's "go ahead with your picks" of 2026-12-09 closes the ones marked "pick")

1. Sound is **on by default** (pick), quiet, and starts only after the player's first touch or key (browsers require it). Nothing is queued before that.
2. **One switch in Settings** (pick): a checkbox, "Sound effects", saved on this device in `localStorage`. No volume slider (the phone has one). A speaker button on the room is offered, not built.
3. **Both modes get the same S1 sounds** (pick). `CLAUDE.md:222` and `:246` do not limit them to Adult Mode, and Kid Mode needs the call sound most.
4. **No music** (pick). The only long piece is the 4-note lullaby at lights-out.
5. **Audio never breaks the game.** `cue()` and the engine catch everything; a missing or failing `AudioContext` means silence.
6. **The page hidden means silent**, and the context is suspended while hidden and resumed when shown (or at the next gesture).
7. **A dev-mode list**: one button per cue, to listen to each, in the dev panel (7 taps on the version; there is no PIN yet and the list gets no gate of its own). It is what the owner uses to judge the sounds, and what the browser check clicks.
8. **The creature's voice changes with its stage** (pick), by scale steps.
9. **Tuning values are "will", not "is"**: master gain 0.6, same-cue gap 70 ms, voice cap 12 notes, attack 5 ms, each note then decaying exponentially to -80 dB over its whole length, a 10 ms offset before a cue's first note (`firstNoteSec`, added by the engine), per-note peak between 0.15 and 0.5, the sum of peaks of notes sounding together at most 1.0, the quiet rule 2 game minutes and 5 seconds of real time. They are set by the shake-out in section 8, then pinned.
10. Pitch is `523.2511 * 2 ** (semi / 12)`; the tests pin the literal frequencies from the standard equal-temperament table (C4 261.63, D4 293.66, E4 329.63, G4 392.00, A4 440.00, C5 523.25 ... G6 1567.98), not the formula.
11. **S2 is a second PR** (pick).

## 5. Edge cases (before the code; each gets a test; "(b)" a browser check)

1. A cue before the first gesture is dropped; no context exists yet; nothing throws.
2. The first pointerdown or keydown creates the context and resumes it; a later cue then plays. (b)
3. `AudioContext` undefined, its constructor throws, or `resume()` rejects: silence, no throw, the game goes on.
4. A context that is not running after the page returned (or an interruption) is resumed by the next gesture; until then, silence. Test with a fake context whose state is "suspended".
5. Muted: no note is created for any cue; the flag survives a reload; unmuting plays the next cue; muting while a long cue plays (the lullaby) stops it at once. (b)
6. `localStorage` throws on read or write (private window): default is sound on for this visit, the switch still works for the visit, nothing throws.
7. The same cue less than 70 ms after its last play is dropped; at exactly 70 ms it plays (tests at 69, 70, 71). A cue whose notes would take the live note count above 12 is dropped whole (tests with 11, 12 and 13 in all); finished notes release their nodes.
8. The page is hidden: no cue plays, notes still to come are cut (a lullaby does not finish when the page returns), the snapshot advances anyway, and a call that rose while the page was away is not voiced on return, whether the return tick moved the game clock by one minute or by three (the real-time part of the quiet rule). (b)
9. The quiet rule, at its own resolution: a step that moves `at` by exactly 2 game minutes may play, by 3 plays nothing (tests at 2 and 3 minutes); a tick 5000 ms after the last may play, one 5001 ms after plays nothing; a tick at 10x or 100x plays nothing. It covers the constructor's catch-up, a tick after the page was away (90 seconds, a call raised in it), a synced save 3 hours behind (the next tick), a dev skip, and `replaceSave`. A step that moves `at` back (a clock rewind) plays nothing either. (b for a reload with a hungry save)
10. A new creature (another `bornAt`) is not "a call began" or "it fell asleep"; a retire (alive to egg) and a new egg (dead to egg) are silent.
11. Two changes in one step play one cue, by the priority died, wake, lights-out, call; a change of call kind is a new call.
12. The egg: `egg-tap` plays for a tap that does not hatch and for the one that does; a hatch then plays `hatch` once, from the scene start, with the bright part `HATCH.pop` after it; evolve at `EVOLVE.swap`. A stalled frame (the scene's step is capped at 0.25 s) can leave the picture's flash a little behind the sound: accepted.
13. Nothing shows, nothing sounds: a pet or a poke on a sleeping creature plays nothing. (b) A tap on an away creature cannot happen (`Stage.tsx:501` and `:519` return before a hold starts), so there is no guard and no mutant for it.
14. `eat` bites land at `MEAL.drop + k * MEAL.bite`, k = 0 to 3 (0.35, 0.75, 1.15, 1.55 s); the landing tick is just before the first.
15. Sound changes no state: the same save and the same actions give the same saved bytes with the sink on and off; a sink that throws changes nothing. `cue()` takes only an id and a stage, so nothing it receives can be changed.
16. The voiced set (poke, pet, tickle) moves by the pinned steps per stage; at every stage every note is on the scale and between 110 and 2,800 Hz; an unvoiced cue ignores the stage.
17. The Settings checkbox has an accessible name, a 44 px target, fits in 320, 360 and 390 wide windows with no overflow (a Range, not `scrollWidth`) and in 740x360 and 844x390 on its side. (b)
18. The dev list shows every cue id and nothing else; each button plays its cue. (b)
19. Measured by rendering each cue in an offline context: peak at most 0.98 (no clipping) and at least 0.05 (audible); the first and the last sample of the whole render under 0.01; no sample-to-sample step above that cue's own bound, `1.3 * 2 * pi * (its highest pitch) * (its overlapping peaks * 0.6) / 44,100`, worked out in the check from the cue data (a click is a step well past what the loudest note can make by itself; a flat 0.15 would be three times too loose); length within the cue's own `maxSeconds` in `data/sounds.ts`. The `attack-zero` mutant is caught by the engine test on the ramp time, not by this measure (a sine starts at zero without an attack). (b)
20. Kid and Adult Mode play the same S1 cue at the same site. (b)
21. A passive device (an idle tablet, only its clock moving) plays only what its own ticks show: a call it sees start, once. If a synced save that is older than what the player is using is adopted (`replaceSave`), nothing plays then, and nothing plays when the next tick catches it up (the Game test with a save four hours behind).
22. The held pet: the repeat every 800 ms plays `pet` each time, and none after the hold ends. (b)
23. Two tabs on one device each run their own ticks and each plays its own sounds: accepted, not tried.
24. A scene that a catch-up started (a hatch or evolve while the app was closed) sounds when the picture plays it, as it does for a scene the player watched; after a fresh page load the engine is locked until the first touch, so such a scene is silent unless the player has touched the page first. Not tried in a browser.

## 6. Mutation targets (each must fail its named test or check; the runners will hold the list)

*Unit* (`mutate-sound-unit.py`, planned ids): `freq-base-wrong`, `semitone-ratio-wrong`, `voice-steps-ignored`, `voice-as-semitones`, `baby-voice-too-high`, `attack-zero`, `muted-still-plays`, `muted-not-saved`, `prefs-throws`, `later-gesture-no-resume`, `hidden-still-plays`, `hidden-keeps-notes`, `gap-drops-at-70`, `gap-plays-at-69`, `gap-not-enforced`, `voice-cap-off-by-one-low`, `voice-cap-off-by-one-high`, `voice-cap-ignored`, `resume-rejection-uncaught`, `engine-error-escapes`, `cue-throws-reaches-action`, `mute-keeps-voices`, `listen-call-start-missed`, `listen-call-repeats`, `listen-kind-change-silent`, `listen-wake-missed`, `listen-sleep-missed`, `listen-died-missed`, `listen-new-creature-voiced`, `listen-retire-voiced-as-died`, `listen-new-egg-voiced`, `listen-priority-wrong`, `listen-two-cues`, `jump-gate-off`, `jump-gate-too-tight`, `jump-gate-too-loose`, `rewind-voiced`, `away-gate-off`, `away-gate-too-tight`, `away-gate-too-loose`, `dev-speed-voiced`, `listen-stores-only-on-cue`, `diff-throws-reaches-changed`, `first-listen-voices`, `replace-save-voiced`, `unmute-keeps-silence`, `hatch-fanfare-late`, `evolve-fanfare-late`, `cue-off-scale`, `eat-bites-off-timing`, `hatch-fanfare-early`, `evolve-fanfare-early`, `gain-over-cap`, `cue-too-long`, `voiced-cue-unvoiced`, `unvoiced-cue-voiced`.

*Screen* (`mutate-sound-ui.py`, planned ids): one for each site (`poke-silent`, `pet-silent`, `pet-repeat-silent`, `tickle-silent`, `egg-tap-silent`, `eat-silent`, `clean-silent`, `cure-silent`, `refuse-silent`, `shake-silent`, `hop-silent`, `hatch-silent`, `evolve-silent`), `poke-on-sleeping`, `pet-on-sleeping-voiced`, `kid-mode-silent`, `mute-ignored-by-settings`, `settings-not-persisted`, `dev-list-wrong-cue`, `dev-list-extra-entry`, `first-gesture-not-unlocking`, `context-before-gesture`, `hidden-not-suspended`, `sound-checkbox-small`, `sound-checkbox-no-label`, `sound-fieldset-overflows`, `peak-floor-ignored` (the browser render check).

Argued equivalent, to be applied once before they go in a "not mutated" list: `plays-before-unlock` and `no-context-throws` (as one-place unit changes: `ctx` and `master` are set together, and a null context throws inside the engine's try and stays silent; edge 1 is covered by the screen mutant `context-before-gesture`), a sink that changes the save (edge 15: `cue()` receives an id and a stage, so there is nothing to mutate; the throwing sink mutants cover the rest), two tabs (edge 23: not reachable in one page).

A mutant of code the page or test cannot reach is equivalent and is not written. Each id gets one real run by hand before the counted run, and `--list`, `--check-targets` and `--check-targets --equivalents` run after the last edit to any file a runner targets (including review fixes).

## 7. Files

- New: `src/data/sounds.ts`, `src/audio/{plan,engine,cue,listen,index}.ts`, `tests/sound-plan.test.ts`, `tests/sound-engine.test.ts`, `tests/sound-listen.test.ts`, `tests/sound-game.test.ts`, `tools/verify/{sound-probe.js,sound-lib.mjs,sound-browser.mjs,run-sound.sh,gen-saves-sound.ts,gen-saves-sound.sh,sound-sheet.mjs,mutate-sound-unit.py,mutate-sound-ui.py}` (`sound-probe.js` is the init script that records the notes the built app schedules and renders a cue offline; `sound-lib.mjs` opens a game and the panels for the other two; the sheet script draws its own sheet in a page, so there is no montage script: Python here has no numpy or matplotlib).
- Edited: `src/ui/game.ts` (the snapshot and its gating), `src/ui/ActionBar.tsx`, `src/ui/Stage.tsx`, `src/ui/SettingsPanel.tsx`, `src/ui/DevPanel.tsx`, `src/main.tsx` (install), `src/audio/README.md`, `docs/{progress,decisions,known-issues}.md`.
- Not edited without approval: `CLAUDE.md` (7.8 and Phase 7 will say sound is built; proposed in progress.md).

## 8. Verification

Steps in the order the rules ask: the plan review first (this file, twice), then the code, then a contact sheet before any assertion, then the scripts' review, then the counted runs.

- **Gates:** typecheck, `npm test`, `npm run build`, with the warnings compared with `main` and the bundle measured against the 650 kB limit (base 636.71 kB).
- **Contact sheet** (`sound-sheet.mjs`): every cue rendered through the built app's own engine in an offline context, one waveform and one spectrogram each, on one sheet that I look at, with the measured peak, length and first and last samples printed under each.
- **Browser check** (`sound-browser.mjs`): Playwright with real clicks; an init script replaces `AudioContext` with a recording or offline one. It reads, for each S1 site, the notes the app created (count and first frequency, from independent literals), silence when muted or hidden or on catch-up, the mute flag after a reload, the Settings layout at 320, 360 and 390 (ratio 1 and 2) and on its side, and the dev list.
- **Kid compare** against `main`: 0 differences expected on its four pages; it does not visit Settings, so the Settings fieldset is covered only by the check above.
- **Not checked, and written as such:** how any cue sounds (pleasant, too loud or too shrill on a phone speaker), headphones and Bluetooth delay, iOS (its ringer switch may silence Web Audio; not tried), Android Chrome's autoplay rule on a real phone, browsers other than Chromium, and whether a real `AudioContext` whose `resume()` is refused behaves like the fake one. The measured numbers (peak, clicks, length, pitch) are real; "it sounds good" is the owner's to judge, and the dev list is how.

## 9. Not built, on purpose

Background music, a volume slider, a speaker button on the room, per-form voices (only a pitch per stage), sound files, a latency setting, haptics (vibration), sounds for button presses that have no on-screen outcome (a plain tray open, a nav tap), a start offset on the sink, a gate on the dev list, and any S2 cue.

## 10. Questions for the owner (CLOSED 2026-12-09: "go ahead with your picks", so each pick stands)

1. Sound on by default, quiet. 2. A single checkbox in Settings, no speaker button on the room. 3. The same S1 sounds in Kid Mode. 4. A creature voice that changes with its stage. 5. No background music. 6. S2 as a second PR.

## 11. What the review of v1 changed (2026-12-09, cheap-model reviewer on commit 759894f: 21 findings (1 high, 10 medium, 10 low); report text scratch-only; every disposition is in docs/progress.md, section Sound pass)

The high one (a synced save is not silent for its next tick) and findings 2 and 3 (a dev skip, the constructor) share one fix: the quiet rule counts game time moved (`at`), not real time (section 2.4, edge 9). Also changed: `refuse` goes inside `shake()` (4); edge 19's click test is the whole render's first and last sample and the largest step (5); voices move by scale steps so every voiced cue stays on the scale (6); the snapshot advances before the cue is offered (7); each edge case has a mutant or a stated equivalence (8); the dev list has no PIN gate because there is no PIN yet (9); `died` is alive to dead only and retire and new egg are silent (10); every gesture resumes a stopped context and two tabs are accepted (11); the gap and the cap are tested at both neighbours (12); the voiced set is named once (13); poke on every tap that is not the third (14); a kind change is a new call (15); the bundle base was measured (18); the decisions.md quotes cite lines exactly (19); the mute flag folds into `engine.ts` (20). Accepted: a stalled frame can put the flash behind the sound (17). Declined: a start offset on the sink in S1 (21).

## 12. What the review of v2 changed (2026-12-09, cheap-model reviewer on commit ba5d43a: 14 findings (0 high, 6 medium, 8 low); report text scratch-only; every disposition is in docs/progress.md, section Sound pass)

The quiet rule grew two more parts (section 2.4, edge 9): a tick more than 5 real seconds after the last plays nothing (a page away for 90 seconds moves the game clock by one minute, which the game-time part alone would voice on return), and a tick at any dev speed above 1 plays nothing (only 1000x was gated). The whole listen step sits in a try and catch so a failing diff cannot skip the save (5). The click measure is a per-cue bound worked out from the cue data, and the plan says what the envelope is (4). Scenes that a catch-up started are accepted and written as edge 24 (3). Six edge cases got mutants and an away creature is argued unreachable (6, 11). Also: the `hop` sites are named and the habitat and arena hops go to S2 (7); the `eat` wording (8); `firstNoteSec` is named (9); a call-kind change is voiced once with no cooldown (10); an older saved game adopted by `replaceSave` is edge 21 (12); two line citations (13); each cue's own `maxSeconds` (14).

## 13. What the review of the code (3) changed (2026-12-09, cheap-model reviewer on commit 4a9d0e4: 11 findings (0 high, 3 medium, 8 low); report text scratch-only; every disposition is in docs/progress.md, section Sound pass)

Hiding the page now cuts the notes still to come before it suspends the context (finding 1; mutant `hidden-keeps-notes`). Three Game and engine tests were added or made able to fail (2, 3, 10), and the weak titles were fixed (7 to 9). The dev list says so when sound is off (11). `plays-before-unlock` and `no-context-throws` are argued equivalent and replaced by the screen mutant `context-before-gesture` (5). Accepted: the away rule lives in `tick()` only (4). Confirmed by running the mutant: the `cueBetween` spy reaches Game (6).
