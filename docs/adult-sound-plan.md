# Sound pass (plan v1, 2026-12-09, branch `adult-sound`, off `origin/main` cb4702c)

The owner said "start the sound pass" on 2026-12-09 (a genuine message). Every earlier slice left sound out and wrote down why: progress.md:1164 ("a sound pass ... needs a yes"), decisions.md:1129, 1158, 1172, 1188 and 1205 ("sound (its own slice, needs the owner's yes)"). The standing orders of 2026-11-25 ("one PR per slice") and 2026-11-28 ("a beautiful, engaging game") cover how it is built. The owner merges; I do not.

Two slices, one PR each. **S1** is the engine, the mute switch, the dev-mode listening list and the sounds of the home: touches, meals, calls, sleep, hatch and evolve. **S2** is the arena, the three training games and the Adult Mode extras. S2 gets its own plan section when S1 has merged. This file plans S1 in full and S2 in outline.

## 1. What the sources say, and what is open

- `CLAUDE.md:49`: "Synthesized chiptune bleeps with the Web Audio API. No sound files needed, tiny, mute toggle."
- `CLAUDE.md:222`: poking, petting and tickling "each give a different reaction and sound". `CLAUDE.md:226`: call bubbles carry "a soft sound, never nagging". `CLAUDE.md:246` (Kid UI): "a sound cue when it needs attention". `CLAUDE.md:260` (Phase 7): "synthesized sound with mute toggle". Section 7.8 also lists "Evolution moments: glow, flash, fanfare, then the reveal" and a lights-out ritual with a lullaby.
- `docs/adult-expansion-spec.md:235`, `:239`, `:270`: every training game is playable with the sound off, and "no required audio cues". So every cue here repeats something the screen already shows. Nothing reads whether sound is on.
- `docs/adult-a4-plan.md:109`: "a tick on every hit can come with the sound phase". `docs/known-issues.md:646`: there is no latency setting, so a hit tick plays when the tap lands and is never scheduled to a beat.
- Open: what the sounds are like. I cannot hear them. Section 8 says what I can measure and what only the owner can judge.

## 2. The design (mine, each changeable)

1. **Sound is a twin of what is already on screen.** A cue plays at the place the picture reacts, and never on its own idea. No cue changes a save, a timer or a button.
2. **Five small parts, no sound files:**
   - `src/data/sounds.ts`: the cue list as data (notes as semitones above C5, start, length, wave), the numbers (master gain, the same-cue gap, the voice cap), and the creature's voice: a pitch offset per stage.
   - `src/audio/plan.ts`: pure. A cue id and a voice become a list of notes with frequencies, start and end times and peaks. The unit tests read this.
   - `src/audio/engine.ts`: `createEngine(env)` where `env` gives the context, the clock and "is the page hidden". It owns unlock, mute, the gap, the voice cap and all error handling. Tests give it a fake context.
   - `src/audio/cue.ts`: `cue(id, voice?)` hands the id to an installed sink and does nothing when none is installed (so game rules and tests never touch audio). `src/audio/index.ts` installs the real engine and the gesture and visibility listeners; `src/audio/listen.ts` turns two snapshots of a save into at most one cue (section 2.4).
   - `src/audio/prefs.ts`: the mute flag in `localStorage` (this device only: a phone in a quiet room is not a setting of the game, and the save syncs to the cloud).
3. **A pleasant sound, by rule.** Tonal cues use only C major pentatonic (semitones 0, 2, 4, 7, 9 of any octave around C5), so any two cues played together agree. Waves are sine and triangle for the creature and the home, square only for S2's fights. Each note has a 5 ms attack from silence and a decay to silence, so nothing clicks. A master gain and a compressor sit before the speakers. Cues marked `free` (the refusal, the death) may leave the scale; they are low, short and soft.
4. **Two ways a cue fires.**
   - *At a site*, where the code already shows the reaction: the cue call goes next to the `triggerPose`, `startEating` or `addSparkles` line it belongs with (sites in section 3).
   - *From a snapshot diff*, for what time does, not a tap: `Game.changed()` compares `snapOf(save)` (phase, creature `bornAt`, `call`, asleep) with the last one and plays at most one cue, by priority: died, wake, lights-out, a new call. The snapshot is set without a sound by the constructor's catch-up, by `replaceSave`, and by any tick that covers more than 3 seconds of real time (the page coming back, a long frame stall). A call that rose while the page was hidden is never voiced after.
5. **The creature has a voice.** Its own cues (`poke`, `pet`, `tickle`, `happy`-type ones) shift by a semitone offset for its stage: baby +7, kid +4, young 0, adult -5 (`voices` in `data/sounds.ts`, planned values). A baby chirps high and an adult speaks low, for the price of five numbers.
6. **Calls never nag.** One short motif when a call starts, five motifs (one per `CallKind`) that differ in contour so a child who cannot read can tell hungry from sick. It does not repeat while the call lasts, and none plays while the page is hidden.

### S1 cues (19)

| Cue | Voiced | Fires at | Sound |
|---|---|---|---|
| `poke` | yes | a single tap on a living, awake creature | one short high blip |
| `pet` | yes | a pet, if it is awake (the repeat every 800 ms while held also plays it, quieter, rotating three pitches) | soft two-note purr |
| `tickle` | yes | the third quick tap | four quick rising notes |
| `egg-tap` | no | a tap on the egg, hatched or not | a wooden knock |
| `eat` | no | a meal that was eaten (`result === "ate"`) | a thud at `MEAL.drop`, then one bite per `MEAL.bite`, four times |
| `clean` | no | the creature was cleaned | a short rising sparkle |
| `cure` | no | medicine cured it | three soft rising notes |
| `refuse` | no | wherever the creature shakes its head (every `triggerPose(.., "refuse")` in ActionBar) | two low flat notes, `free` |
| `hop` | no | the creature was taken somewhere | a small rising slide |
| `hatch` | no | the hatch scene starts; the fanfare starts at `HATCH.pop` | cracks, then a bright arpeggio |
| `evolve` | no | the evolve scene starts; the fanfare starts at `EVOLVE.swap` | a rising glow, then a bright arpeggio |
| `call-hungry`, `call-dirty`, `call-sad`, `call-sick`, `call-sleepy` | no | a call starts | a gentle two-note motif each |
| `lights-out` | no | the creature falls asleep, by the lights button or by the clock | four slow soft notes (the lullaby) |
| `wake` | no | it wakes while the page is open | three rising notes, soft |
| `died` | no | the creature dies or goes to sleep for good while the page is open | a slow falling pair, `free` |

### S2 (outline only; its own plan section later)

Arena hit, crit, guard, parry, miss and the win and lose phrases; the timing pad's Perfect, Good and Early; the three training games' hit, miss and result phrases (Bronze, Silver, Gold); Adult Mode extras: the initiative offer, the four field tappables, a Bond level-up, the shop, a paid request, a gift, the Perfect star, a retire and a secret's reveal. The square wave belongs here.

## 3. What is true today (each fact grepped on 2026-12-09 on `adult-sound`, head cb4702c)

- No audio code: `grep -rn AudioContext src` finds nothing; `src/audio/` holds `README.md`, one line.
- `Game` (`src/ui/game.ts`): `constructor` :119 (ends with a catch-up `tick()`), `changed` :734, `tick` :750, `act` :762, `replaceSave` :768. `tick()` knows the real time since the last tick (`elapsed`).
- The settings are `save.settings` (`src/game/state.ts:146`: sleep hours and `adultMode`), so they sync with the cloud save. The mute flag is deliberately not there. `SettingsPanel.tsx` has a "Display" fieldset with the Adult Mode checkbox (`label.check`); the new "Sound" fieldset goes beside it. `sync/choice.ts` uses `sessionStorage` behind try and catch; nothing in `src` uses `localStorage` yet.
- Where the picture reacts today: `ActionBar.tsx` `onFood` :43, `onPlace` :59, `onClean` :88, `onMedicine` :96, `onLights` :109; `Stage.tsx` `pet` :393, `tap` :403 (egg wobble, tickle on 3 taps within 1200 ms, else startle), the pet repeat `setInterval(.., 800)` :506 and :527, and the scene notice at :267 (`sceneNow` flips when `view.moment` appears; `Moment.kind` is "hatch" or "evolve", `art/moment.ts:26`). `art/idle.ts` has `MEAL = { drop: 0.35, bite: 0.4, bites: 4 }` :106; `art/moment.ts` has `HATCH.pop` 1.4 and `EVOLVE.swap` 1.4 (:35-36).
- A creature's call is `creature.call` (`state.ts:90`), set and cleared in `game/care.ts:134-165`; `creature.sleep` is non-null while asleep.
- `Stage` type: `"baby" | "kid" | "young" | "adult"` (`game/types.ts:14`).
- Vitest runs in plain Node (`vite.config.ts` `test.include` only; no DOM). Tests already build a `Game` (`tests/game-save-hook.test.ts`, `tests/game-note.test.ts`); I will read how they stub `window` before writing mine.
- The Kid compare (`tools/verify/kid-compare.mjs`) visits the pages `room`, `room-feed`, `habitat` and `arena`, not Settings. A new Settings fieldset is therefore not covered by it, and the new browser check must cover it.
- Bundle: 636.71 kB of the 650 kB limit at A5, so 13.29 kB is left (A5's recorded build). `main` has not changed in code since. S1's budget is 6 kB (will be measured after the build, not assumed).

## 4. Decisions (mine)

1. Sound is **on by default**, quiet, and starts only after the player's first touch or key (browsers require it). Nothing is queued before that.
2. **One switch in Settings** (a checkbox, "Sound effects", saved on this device in `localStorage`). No volume slider (the phone has one). A speaker button on the room is offered, not built.
3. **Both modes get the same S1 sounds.** `CLAUDE.md:222` and `:246` do not limit them to Adult Mode, and Kid Mode needs the call sound most.
4. **No music.** The only long piece is the 4-note lullaby at lights-out.
5. **Audio never breaks the game.** `cue()` and the engine catch everything; a missing or failing `AudioContext` means silence.
6. **The page hidden means silent**, and the context is suspended while hidden and resumed when shown.
7. **A dev-mode list** (Settings, 7 taps on the version, then PIN as today): one button per cue, to listen to each. It is what the owner uses to judge the sounds, and what the browser check clicks.
8. **Tuning values are "will", not "is"**: master gain 0.6, same-cue gap 70 ms, voice cap 12 notes, attack 5 ms, per-note peak between 0.15 and 0.5, the sum of peaks of notes sounding together at most 1.0. They are set by the shake-out in section 8, then pinned.
9. Pitch from `Math.pow(2, semi / 12) * 523.2511` (C5 = 523.2511 Hz); the tests pin the literal frequencies, not the formula.

## 5. Edge cases (before the code; each gets a test; "(b)" a browser check)

1. A cue before the first gesture is dropped; no context exists yet; nothing throws.
2. The first pointerdown or keydown creates the context and resumes it; a later cue then plays. (b)
3. `AudioContext` undefined, its constructor throws, or `resume()` rejects: silence, no throw, the game goes on.
4. Muted: no note is created for any cue; the flag survives a reload; unmuting plays the next cue; muting while a long cue plays (the lullaby) stops it at once. (b)
5. `localStorage` throws on read or write (private window): default is sound on for this visit, the switch still works for the visit, nothing throws.
6. The same cue twice within the gap (69, 70, 71 ms, the number's own resolution) plays once, once, twice. Twenty taps in a second never exceed the voice cap; finished notes release their nodes.
7. The page is hidden: no cue plays and a call that rose meanwhile is not voiced when the page returns. (b)
8. Catch-up: opening a game after hours, a tick of more than 3 seconds, `replaceSave` (cloud load, profile switch) and a dev skip play nothing. (b)
9. A new creature (another `bornAt`) is not "a call began" or "it fell asleep".
10. Two changes in one step play one cue, by the priority died, wake, lights-out, call.
11. The egg: `egg-tap` plays for a tap that does not hatch and for the one that does; a hatch then plays `hatch` once, from the scene start, and the fanfare lands on `HATCH.pop` after the start. The evolve fanfare lands on `EVOLVE.swap`.
12. A pet on a sleeping creature, a poke on a sleeping creature, and a tap on an away creature play nothing, because nothing reacts on screen.
13. `eat` bites land on `MEAL.drop + k * MEAL.bite`; the cue is no longer than the eating pose.
14. The same save and the same actions give the same saved bytes with the sink on and off (sound changes no state). A sink that throws changes nothing either.
15. The creature's stage shifts only the voiced cues, by the pinned offsets; no voiced cue leaves the audible range (110 to 2,800 Hz) at any stage.
16. The Settings checkbox has an accessible name, a 44 px target, fits in 320, 360 and 390 wide windows with no overflow (a Range, not `scrollWidth`), and in 740x360 and 844x390 on its side. (b)
17. The dev list shows every cue id and nothing else; each button plays its cue. (b)
18. Loudness and clicks (measured by rendering each cue in an offline context): peak at most 0.98 (no clipping), at least 0.05 (audible), first and last 5 ms under 0.01 (no click), length within its cap (3.0 s; the lullaby 4.5 s). (b)
19. Kid and Adult Mode play the same S1 cue at the same site. (b)
20. A passive device (an idle tablet, only its clock moving) plays only what its own ticks show; a sync that replaces the save plays nothing (edge 8).

## 6. Mutation targets (each must fail its named test or check; the runners will hold the list)

*Unit* (`mutate-sound-unit.py`, planned ids): `freq-base-wrong`, `semitone-ratio-wrong`, `voice-offset-ignored`, `attack-zero`, `muted-still-plays`, `muted-not-saved`, `prefs-throws`, `plays-before-unlock`, `hidden-still-plays`, `gap-not-enforced`, `gap-off-by-one`, `voice-cap-ignored`, `no-context-throws`, `resume-rejection-uncaught`, `engine-error-escapes`, `mute-keeps-voices`, `listen-call-start-missed`, `listen-call-repeats`, `listen-wake-missed`, `listen-sleep-missed`, `listen-died-missed`, `listen-new-creature-voiced`, `listen-priority-wrong`, `listen-two-cues`, `quiet-catchup-voiced` (constructor), `quiet-replace-voiced`, `quiet-long-tick-voiced`, `cue-off-scale`, `eat-bites-off-timing`, `hatch-fanfare-early`, `evolve-fanfare-early`, `gain-over-cap`, `cue-too-long`, `voiced-cue-unvoiced`, `unvoiced-cue-voiced`.

*Screen* (`mutate-sound-ui.py`, planned ids): one for each site (`poke-silent`, `pet-silent`, `tickle-silent`, `egg-tap-silent`, `eat-silent`, `clean-silent`, `cure-silent`, `refuse-silent`, `hop-silent`, `hatch-silent`, `evolve-silent`), `mute-ignored-by-settings`, `settings-not-persisted`, `dev-list-wrong-cue`, `first-gesture-not-unlocking`, `hidden-not-suspended`, plus the Settings layout (`sound-fieldset-overflows`).

A mutant of code the page or test cannot reach is equivalent and is not written. Each id gets one real run by hand before the counted run, and `--list`, `--check-targets` and `--check-targets --equivalents` run after the last edit to any file a runner targets (including review fixes).

## 7. Files

- New: `src/data/sounds.ts`, `src/audio/{plan,engine,cue,prefs,listen,index}.ts`, `tests/sound-plan.test.ts`, `tests/sound-engine.test.ts`, `tests/sound-listen.test.ts`, `tests/sound-game.test.ts`, `tools/verify/{sound-browser.mjs,run-sound.sh,gen-saves-sound.ts,gen-saves-sound.sh,sound-sheet.mjs,montage-sound.py,mutate-sound-unit.py,mutate-sound-ui.py}`.
- Edited: `src/ui/game.ts` (the snapshot and its gating), `src/ui/ActionBar.tsx`, `src/ui/Stage.tsx`, `src/ui/SettingsPanel.tsx`, `src/ui/DevPanel.tsx`, `src/main.tsx` (install), `src/audio/README.md`, `docs/{progress,decisions,known-issues}.md`.
- Not edited without approval: `CLAUDE.md` (7.8 and Phase 7 will say sound is built; proposed in progress.md).

## 8. Verification

Steps in the order the rules ask: the plan review first (this file), then the code, then a contact sheet before any assertion, then the scripts' review, then the counted runs.

- **Gates:** typecheck, `npm test`, `npm run build`, with the warnings compared with `main` and the bundle measured against the 650 kB limit.
- **Contact sheet** (`sound-sheet.mjs`, `montage-sound.py`): every cue rendered through the built app's own engine in an offline context, one waveform and one spectrogram each, on one sheet that I look at, with the measured peak, length and first and last samples printed under each.
- **Browser check** (`sound-browser.mjs`): Playwright with real clicks; an init script replaces `AudioContext` with a recording or offline one. It reads, for each S1 site, the notes the app created (count and first frequency, from independent literals), silence when muted or hidden or on catch-up, the mute flag after a reload, the Settings layout at 320, 360 and 390 (ratio 1 and 2) and on its side, and the dev list.
- **Kid compare** against `main`: 0 differences expected on its four pages; it does not visit Settings, so the Settings fieldset is covered only by the check above.
- **Not checked, and written as such:** how any cue sounds (pleasant, too loud or too shrill on a phone speaker), headphones and Bluetooth delay, iOS (its ringer switch may silence Web Audio; not tried), Android Chrome's autoplay rule on a real phone, browsers other than Chromium, and whether a real `AudioContext` that `resume()` rejects behaves like the fake one. The measured numbers (peak, clicks, length, pitch) are real; "it sounds good" is the owner's to judge, and the dev list is how.

## 9. Not built, on purpose

Background music, a volume slider, a speaker button on the room, per-form voices (only a pitch per stage), sound files, a latency setting, haptics (vibration), sounds for button presses that have no on-screen outcome (a plain tray open, a nav tap), and any S2 cue.

## 10. Questions for the owner (none blocks the build; my picks are above)

1. Sound on by default, quiet (my pick), or off until switched on?
2. A single checkbox in Settings (my pick), or also a speaker button on the room?
3. The same S1 sounds in Kid Mode as in Adult Mode (my pick)?
4. A creature voice that changes with its stage (my pick), or one pitch for all?
5. No background music (my pick); would you want a quiet loop for the home later?
6. S2 (arena, training games, Adult extras) as a second PR (my pick).
