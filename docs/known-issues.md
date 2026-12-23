# Broodkeep known issues and gotchas

> 2026-11-21: sections below that talk about the 20 forms, the old evolution tree, the old 16 to 32 pixel sizes or the 96 pixel
> room are history. The Paradise growth design (docs/paradise-plan.md, milestone 3) replaced them; the live list is
> "Paradise growth, game side" at the end of this file.

## Cloudflare Pages

- **`_headers` does not apply to Functions responses.** Only static files get them. `functions/_lib/response.ts` must set
  `Cache-Control: no-store`, nosniff and the other security headers itself.
- **Unknown paths return `index.html` with status 200.** Seen live: `/api/anything` returns the placeholder page. Once
  Functions exist, unknown API routes should return a JSON 404.
- **"Retry deployment" rebuilds the OLD commit.** After merging a fix, look for the new deployment for the merge commit.
  Retrying the failed row fails the same way (seen 2026-11-20: `Cannot find cwd: /opt/buildhome/repo/creatures`).
- **Two setup flows.** The Workers flow shows a "Deploy command" box (`npx wrangler deploy`). The Pages flow does not.
  This project is Pages. If you see a deploy command, you are in the wrong flow.
- **The project builds from `main`.** (At the first build the game sat in `creatures/`, which had to be on `main` before the build could pass; since 2026-11-22 the game is at the repo root.)
- **Renaming the GitHub repo does not rename the Cloudflare label.** The old project kept showing `kharbranth`. Cloudflare's
  docs do not cover renames. Moot now, the old project was deleted.

## Phase 1 game (accepted for now)

- **Dev mode asks a PIN only when the grown-up has set one (profiles slice 2).** Settings, then tap the version line 7 times:
  in an adult profile with a PIN it asks that PIN (no other grown-up's), in an adult profile with no PIN it opens, in a kid
  profile it does nothing. A kid can still open a grown-up's player that has no PIN, and so its developer panel: the owner's
  decision 4 (docs/profiles-plan.md section 3), and the Lock part of Settings says so in one line.
- **Food and medicine are unlimited.** There is no inventory until the habitat and crafting phases.
- **Bedtime uses the device clock** (`hourOf` uses local time). Travelling or changing timezone moves bedtime. Revisit
  with profiles in Phase 5.
- **Off-grid `bornAt` on a tap hatch.** `tapEgg` calls `hatchIfReady` with the tap's exact time, so a hatch by tap can
  stamp `bornAt` between simulated minutes. Under a minute, harmless, but it is the one place "identical save however
  time is split" is not strictly true.
- **The egg has no visible "tap me" hint.** Only the screen reader label says it. Easy to add if testers do not find it.
- **Desktop shows the phone column in Kid Mode** (480 px max, on purpose: docs/desktop-plan.md 3.4). Adult Mode got side panels at 900 x 600 and over on 2026-12-23 (branch `desktop-build`; `docs/decisions.md`, "Desktop layout").
- **The Care log side panel is an extra Tab stop while it scrolls.** In Chromium 153 (observed live in the checker's run, 2026-12-23) a scrolling box is focusable, so at 900 x 600 with eight log lines Tab reaches the panel after the last button; the other 20 stops are the phone page's, in the same order. Other browsers: not tried. Not checked either: a screen reader (the hide rule while a panel is open is reasoning), a fight at a wide size, the PIN pad when the window is resized.
- **The call bubble blinks** (hidden half a second in every two). Intended. Ask testers whether it feels nagging.
- **Not usable without touch or a mouse (accessibility, reported by the review, not built).** In the egg phase the only
  way to help it hatch is a pointer on the canvas. Petting and tickling also need a pointer. The food tray comes before
  the Feed button in tab order and focus does not move into it. Settings and Dev panels have no Escape key, no focus
  return to the gear and do not block the page behind them. Fine for a phone game, worth doing in Phase 7.
- **Dev "Hatch this form now" and "New egg" replace a living creature without asking.** Dev only.

## Emotes (accepted for now)

- **"Squash" is really a one pixel shift.** `drawSprite`'s `height` option drops whole rows, and these sprites have an
  empty bottom row, so the awake breathing bob and the chewing bob are just the sprite moving down one pixel. Real squash
  frames would need hand-drawn pictures, which Phase 2 did not add (the emotes stay derived from one picture per form). The lying-down picture is separate and is a true flat shape.
- **One meal at a time.** Feeding again during a meal replaces the food on the floor and restarts the eating.
- **The mouth only changes for a yawn.** A sad creature has the same small mouth as a happy one, the sadness is in the
  heavy eyelids, the slump and the tears. Eyes only look up (at falling food) or stay as drawn, there is no looking around.
- **The slumped yawn mouth is a wide red oval** (the mouth grows with the widened body), and reads as a small plus sign at
  a glance. Hand-drawn frames would fix it.
- **Sick shows as droop, green tint and sway.** There is no separate "sick" face, and a sad and sick creature look alike
  apart from the tears.
- **The feelings use fixed cut-offs** (hungry under 25, sleepy under 25, sad under 30), the same idea as the red part of the
  stat bars. They are in `moodOf` in `scene.ts`.
- **The blanket sits on top of the bed,** it is a pink rectangle, not a drawing that follows the creature's shape.
- **Happy eyes last only as long as the happy hop (0.8 s).** That is when the look shows, so after a meal, a pet, a
  clean, a cure, a hatch or an evolve it is a short flash of joy, not a lasting mood. The hatch and evolve scenes draw
  their own open-eyed picture, so the arches show after the pop, not during it. On a sad creature the happy look is
  slumped and has no tears while it lasts (that is drawing code in `scene.ts`, so no test covers it). Checked as stills (all 20 forms, standing and slumped) and in a headless phone
  browser after a meal, not on a real phone.

## Phase 2: forms, tree and scenes (accepted for now)

- **Most Champion and Ultimate paths cannot fire in normal play yet.** Their rules use training, battles, jobs and trained
  stats (strength, defense, spirit) and discipline, which do not exist until Phase 3 and later, so those numbers read 0.
  Today a creature takes the rules that use care mistakes, feeding and happiness, and otherwise the fallback path. Dev mode
  can set the missing numbers (Dev panel, "Numbers for later systems"). The tree viewer marks every such rule "not in the
  game yet".
- **A fully attentive player gets the same few forms.** With care alone: Blip or Drip, Pip, then Fennix or Mothlet,
  then Lumiwing, then Aurelith. The other branches need Phase 3 or neglect.
- **All numbers in the tree are first guesses** (thresholds, and 6, 24, 72, 120 hours per stage from the plan). Example: a
  baby can only eat about 3 to 4 foods in 6 hours without candy, so "lots of feeding" (5 foods) needs a little candy.
  Tune them in the form files after real play.
- **Discipline has no way to rise.** The stat exists and the tree reads it (Citadrake), but nothing changes it, so it sits
  at 50 unless dev mode moves it.
- **Some pictures are plain.** Thornback's spikes are small, Smudge reads as a grumpy blob more than smoke, and Bastion and
  Citadrake have blocky towers. Checked as stills only. All 20 were also checked standing, sad and asleep in the room.
- **The hatch and evolve scenes have no automated drawing tests.** The timing and state are tested, the drawing was checked
  by eye on frames from a headless phone browser, not on a real phone. They do not stop for `prefers-reduced-motion`, like
  the rest of the canvas motion. The flash is one fade at 80% white, and the old form flickers 2 to 5 times a second.
- **An evolution while the app was closed plays its scene when the app opens,** from the form on screen when it was last
  open to the form it is now. If it grew through two stages while away, the scene shows the first form turning into the last.
- **A creature that evolves in its sleep gets no scene,** it simply is the new form when it wakes. Dev "Hatch this form
  now" and "Evolve to it" play the scenes (handy for looking at them), except "Hatch" on a dead creature.
- **Drip reaches Nubbin only through training** (the plan's line for Drip), so until Phase 3 a Drip becomes Pip or Smudge.
  Blip can also reach Nubbin by lots of feeding.

## Creature redesign (accepted for now)

- **Big creatures look small in bed.** The bed is 32 wide and a lying Champion or Ultimate fills it. The pink blanket starts
  at the mouth row, so on the tall designs it covers most of the body and only the head, ears, horns or wings show. Fine for
  a sleeping monster, but a bigger bed or a blanket that follows the body would look better (Phase 4 redecorates the room).
- **Big creatures have less floor.** A 32 pixel creature walks over 38 pixels of the 96 wide room and often stands in front
  of the bed. Food is still an 8 pixel icon on the floor beside it, which reads small next to an Ultimate.
- **Lying and slumped are squashed copies.** `lieDown` drops rows and doubles columns at even spacing, so detailed designs
  (Citadrake's towers, Aurelith's wings, Hollowking's staff) get flatter and a little distorted. All 20 were checked on a
  contact sheet in every look. Hand-drawn lying pictures would fix it.
- **Shut eyes can be hard to see.** Only the happy arch has a contrast rule. By a rough measure (the dark shut-eye line
  against the pixel above it) seven forms are under 3 to 1: Shellby, Mothlet, Pyrefang, Thornback, Citadrake, Dreadmaw and
  Hollowking. On Shellby, Mothlet and Hollowking that pixel is outline, so the shut eye merges into it. Not looked at in
  the room beyond the contact sheet.
- **Dreadmaw and Hollowking yawn into a dark oval,** because their `M` pixels are colored like the surface they sit on. It
  showed as a dark oval on the contact sheet (not looked at in the room).
- **No automated test covers the drawing.** `scene.ts` and the drawing parts of `moment.ts` were checked by eye in a
  headless phone browser (all 20 forms standing, sad, asleep, plus hungry, eating, petting, sick and dead for five), not on
  a real phone. The motion itself (two drawings swapping every half second, a step each quarter second) is untested as
  motion: the owner should judge whether the pace feels right.
- **A sleeping creature's tap area is the standing square** at the bed spot, bigger than the lying body. A tap above the
  lying creature still counts.
- **The two babies have no second drawing,** so they only bob. They were not redrawn.

## Phase 3 slice 1: the habitat (accepted for now)

- **Coins and materials have no use yet.** Coins first buy habitat upgrades in slice 3; materials are used by crafting in
  Phase 4. They are only collected and shown in the bag.
- **A job pays up to a minute after its bar fills,** because the simulation moves in whole game minutes and a job can start
  between two of them.
- **A creature out at night looks awake and working** in the habitat even though care has put it to sleep, and it pays when
  it gets home. A creature at home at night is not drawn outside: a bubble says it is in bed.
- **A job already out is not stopped** by night or sickness (the checks are made at set-off, and a job is at most 8 minutes).
  A creature that dies on the way pays nothing and the job stays on the dead creature.
- **A welcome-back card that was never dismissed** can show later on an egg or after a death. The coins are already banked.
- **The habitat's night tint follows the clock** (night is 8 pm to 5 am, like the room window), not the sleeping hours in
  Settings.
- **A big creature covers the spot it works at** (a 32 pixel creature is a third of the picture). The progress bar sits on top.
- **Tapping the habitat picture does nothing;** the spots are the buttons under it. The picture has a text description for
  screen readers, but not per spot.
- **The creature's calls are not shown in the habitat,** and while it is out a hungry or dirty creature cannot be cared for
  (call it back). A job is at most 8 minutes against a call patience of 60.
- **The drawing code is only tested for placement** (`tests/habitat-art.test.ts`: boxes inside the picture, no overlaps, no
  spot covered at home, the lock). How it looks was checked in a headless phone browser, not on a real phone.
- **Dev mode cannot set chores below the real count** (it stores the difference above it).

## Phase 3 slice 2: combat and the arena (accepted for now)

- **A fight is not saved.** Closing the app, reloading or tapping Run away in the middle of one forgets it. The energy spent to
  start it stays spent and nothing else changes (no coins, no HP lost, no `battles` count).
- **The checks are made once, when the fight starts.** A creature that falls asleep or sick in the middle of a fight keeps
  fighting. Only a death or an evolution ends it.
- **The boss is close to out of reach untrained, and trained to the cap everything is easy.** Simulated win rate by rung for an
  untrained creature at full HP is 97 to 100%, 79 to 91%, 52 to 68%, 13 to 21% and 1 to 5% for the boss; with the three stats at
  the stage cap it is 98 to 100% at every rung (see decisions.md). All numbers are first guesses.
- **The only way to train a stat is to win fights** (1 point a win, 2 for the boss, in the stat of the action used most). There is
  no Train action, so the `training` evolution metric still reads 0 and the paths that need it (Blip and Drip to Nubbin, Smudge
  to Gruntle) are not reachable without dev mode.
- **Discipline never rises,** so the sulk rule (a creature ignoring a command) is dormant at the starting 50, and the paths that
  need discipline 60 (Thornback and Bastion to Citadrake) are not reachable without dev mode.
- **The wild creature can be the same form as the player's** (a mirror match). Its picture is the same, flipped, with a red tint
  on the boss.
- **A material from a fight is always 1 of a kind** the creature's stage can gather. Like coins, nothing uses it yet.
- **The picture says HP and the meter with bars and pips only,** no numbers, and the screen-reader text gives each side's HP
  percent when the screen next redraws (after a round, not during its blows).
- **An evolve scene is not drawn on the arena or habitat screen,** so a creature that evolves while the player is there changes
  form without the scene.
- **The result is paid when the last round is played,** a moment before the picture finishes showing the last blow. Closing the
  app in that moment keeps the result.
- **The drawing code is only tested for the timeline and the placement** (`tests/arena.test.ts`: the order and timing of a round,
  the HP replay, the fighters inside the picture and never overlapping). How it looks and moves was checked in a headless phone
  browser as still frames, not on a real phone, and the pace has not been judged as motion.

## Backend (Phase 5)

- **PBKDF2 iteration cap.** Workers is reported to cap PBKDF2 at 100,000, below the OWASP figure of 600,000 for SHA-256.
  Not confirmed in a primary source. Check before choosing the number.
- **Safari and Secure cookies on http://localhost** may be refused. Test login in Chrome or Firefox locally.
- **The newest touch wins, even a touch that changes nothing** (found 2026-11-22 by a review of the signed out fix). `Game.act` marks a
  player change for any tap, so petting a sleeping creature or cleaning a clean one makes that device's game "newer", signed in or
  (since 2026-11-22) signed out. If another device played later but this one is touched after, this device's older game wins at the
  next sync and the other game goes to the account's backups, which no screen can restore yet. Fix when it matters: have `act` count a
  change only when the save actually changed, and show the backups to restore from.

## Tooling

- **`npm audit`: 4 moderate warnings** (2026-11-20), a `minimatch` denial-of-service advisory in dev tooling. Not in the
  shipped bundle. Re-check before Phase 5.
- **The dev server has no security headers.** Running `npm run dev` does not apply `public/_headers`. Use `npm run build` then
  `npx wrangler pages dev dist` to see the real headers.
- **Phone screenshots with Playwright.** Playwright 1.65.1 wants a chromium revision that is not installed here, so pass
  `executablePath` for a cached one. `page.clock` fakes JS timers and `Date` but not CSS animations, so wait in real time
  (about 450 ms) after opening a panel or a half faded screenshot results. `clock.fastForward` rejects `72:00:00`, pass
  milliseconds.
- **Pixel drawings end in two outline layers.** In `tools/art/bk.py`, `put(ring=True)` rings each part and `outline()` rings the
  whole drawing, so a part ends up with a 2 pixel dark edge and a drawing that fills its canvas has outline pixels on the
  canvas edge. That is fine. A part is cut off only if a non-outline letter sits on the edge. The Python sample scripts
  (session scratch folder) draw an unknown palette letter as magenta without complaint, so check that every letter used is in
  the palette before looking at a sheet. Odd-width faces or mouths on an even-width canvas sit half a pixel off centre.
  `tools/art/paradise/lib.py` now enforces these: a missing palette letter, a cut-off edge, a detached piece of any size (not
  joined up, down, left or right to the biggest piece), a face piece that lands off the picture (`Canvas.px` drops those
  silently, so `put_face` raises), and a mouth that is not centered, custom `x` included. A custom mouth gives its own `x` and
  must still have equal margins, so draw a jaw or beak symmetric about the picture's middle line: teeth must stay on columns the
  cavity has (Murkfang's first jaw had one tooth column too many and sat half a pixel right).
- **Art library gaps left on purpose** (2026-11-21, cheap-model review): a custom mouth with no `rows` key, or a face-patterns
  look with no `eyes` key, can still crash the checks with a `KeyError` instead of a report, and custom mouths are not checked
  for face letters (their other letters are caught by the palette check). Only the Paradise art scripts write these, so a
  traceback is acceptable. Fix them if a second person ever writes creature files.
- **Land art, seen in the blind reviews (2026-11-21).** (1) The sad look reads mainly through the 2 pixel blue tear, and on
  grey or blue-grey bodies (Moonlop, Gutterfang, Tuskmole) it is faint; a body-specific `tear` color through `with_face` fixes
  one creature without touching the face system. (2) Frame two of every drawing is a small accent (an ear, a tail, a claw), on
  purpose: `idle.ts` already bobs and squashes every sprite. (3) The nine creatures drawn before milestone 2 (Gravelhorn and the
  Water and Sky creatures) place feet claws with `int(x + cx - 1)` from a left-side formula, so the right foot's claws are a
  shifted copy of the left one's, up to 3 px off a true mirror. The new files use `sym()` for them. The nine are not changed
  because the owner has seen them. (4) Mossheap's fringe and Needlecap's needles were off by one from a mirror before the
  review; both now mirror about the middle.

## Paradise growth, game side (accepted for now)

- **A creature in a field walks only the left part of the picture.** The walking limit is shared with the room (`walkRight` 84, so
  food never lands on the bed), so the right side of the Land field (the arch and the bog) is never reached.
- **The field is always dusk.** The room follows the clock, the field picture does not.
- **A tap on a locked field only makes the creature shake its head.** The habitat's spots show a small icon saying why; the
  picker does not. The lock badge on the button is the only explanation.
- **The wall rule for food cannot be reached any more.** `startEating` turns the creature away from a wall closer than 8 pixels,
  but the walking area now stops at 8, where the food just fits. The test uses x = 4 to check the rule itself.
- **The new screen code has no automated test.** The places tray, the field drawing and the Stage hookup were checked with
  Playwright screenshots of the running game (a script in the session scratch folder, not in the repo). The placement numbers, the
  field data, `goTo` and the face stamping are tested.
- **Icons are placeholders.** The signpost, Land, Water and Sky icons and the redrawn pellet and treat are 8 x 8 and crude.
- **`emit_ts.py` needs Pillow** (the field is drawn with it). `selftest.py` skips its field cases without it.
- **A job does not send a creature home from a field.** `startJob` and `callBack` leave `place` alone, so after the job the
  creature is back in the field it left and its field minutes count again. Bedtime and naps do send it home. The owner chose to
  leave it this way (2026-11-21), so it is a decision, not a gap.
- **The dev tree's option lists have no `key`s.** No visible effect in Preact for these short, fixed lists.
- **A field with no picture would show the room.** `drawField` returns false for a field without a picture and the room is drawn. All
  three fields have one now, so nothing tests that fallback (the old test of it checked nothing once Sky opened and was rewritten).

## Paradise Water slice (accepted for now)

- **The Water names and animals are my choice** (plan section 4); the owner has not been asked. A redraw or rename is cheap until
  Sky starts.
- **A creature in the Water field walks only the left part of the picture**, like the Land one (the shared `walkRight` 84), so the
  ruined arch and the glowing anemones on the right are never reached. The Water picture is always the same light (no clock).
- **The JavaScript grew from 205.6 KB to 319 KB** with the 21 Water forms (64.6 KB gzipped). All three fields will be about 430 KB
  (an estimate). See plan section 7.
- **A face mirrors about the picture's centre column.** The anchor gives the left eye and the right eye is the mirror, so a head
  that is not centred on x = 24 gets a right eye outside the body (`lib.problems` reports it). Wilteel's head is centred and its
  body trails to one side for that reason.
- **The three new food icons are 8 x 8 placeholders.** The shrimp (a curled red body with orange stripes) is the weakest; at that
  size it is close to a bird.
- **Some Water drawings read ambiguously on a blind look** (cheap-model check): Limpseal as a seal sitting up (medium), Droopstar
  as a slumped starfish (medium), Wilteel's dim lure stalk as stray dots. Left as they are; the owner can ask for redraws.
- **The `assert`s in `land_all.py` and `water_all.py` vanish under `python3 -O`**, so a drawn creature left out of `ORDER` would be
  dropped without a message. Run the tools without `-O`.

## Paradise Sky slice (accepted for now)

- **The Sky names and animals are my choice** (plan section 4); the owner has not been asked. "Cinderling" (Sky kid) and "Cindermane"
  (Land adult, live) share a prefix; left alone because Cindermane is live.
- **Cinderling and Scorchlet have no mouth** (`mouth: null`, the beak is part of the body), so their beak never opens or lowers. The
  other beaked forms (Ashwing and the 8 new ones) draw the beak as a mouth pattern and do open and lower. Scorchlet could get
  `beak_mouths` like Chirplet: a scope suggestion; the owner moved on without asking for it (2026-11-21), so it stays as it is.
- **A beak and the claws are the creature's tooth colour.** They are drawn with the letter T, which `lib.with_face()` sets from
  `tooth=` after the palette, so a palette entry "T" is overwritten without a message (8 such entries were removed). A bird with an
  orange beak needs a different letter.
- **A sleeping beaked form has no M pixel** (a closed beak is drawn in the beak's colours), so `blanketBox` falls back to starting
  the blanket about 55 percent of the way down. Eyes still show above it (seen on Cinderling, Chirplet, Peckjack and Downwren in the running game); the per-form test now
  checks "below the eyes" and "at the mouth when there is one".
- **Weaker readings on a blind look** (cheap-model check, left as drawn): Cinderling's orange belly patch under the beak reads as a
  second mouth; Ashwing and Sootsnarl have close silhouettes (the same line, tiers 1 and 3); Wisplet and Softnimbus are both pale
  clouds; Gildcrest's teal wings read as arms; Paleveil's blue spots can read as headphones; Smogrump's smoke wisp as a chimney;
  Fogsag as a ghost or tadpole (the hook reads like a question mark). On the field, the far islands read as downward triangles
  and the fallen column as a fence.
- **Smogrump's two feet are 1 px off a mirrored pair** and Wisplet's side lobes differ in size: smoke and cloud are meant to be lumpy.
- **The chicken icon is close to the meat icon** (cream bone ends on a brown-orange roast). A Sky tray never shows meat, so they
  are never side by side. 8 x 8 placeholders, like the rest.
- **The Sky picture looks muted while a creature sleeps.** The "lights off" overlay (40 percent dark blue) is the same for every place.
- **The JavaScript is 436.7 KB (77.9 KB gzipped)** with all three fields (64 forms), up from 319 KB. See plan section 7.

## Cloud saves (accepted for now)

- **No password reset.** Usernames are only login names and nothing is sent. A forgotten password means the owner resets the account by
  hand in the D1 console (delete the account row, or replace `password_hash` with a hash made from a new key).
- **A username is easy to guess, and anyone can use it to block that account for 15 minutes.** Names like `kid` are not secret (an
  email at least looked private), and five wrong tries for a name from any address fill its 15 minute allowance. Signing up still needs
  the family code, and a wrong password is slowed by the per username and per address limits, so guessing gets nowhere fast; the cost is
  that someone who knows a name can keep that account locked out. Accepted for a family game.
- **Accounts made with an email before 2026-11-22 cannot be signed in to.** They stay in the table. Rename or delete them in the D1
  console if one ever mattered (as far as I know the owner had not signed up for real by then).
- **Password strength is only checked in the browser** (8 to 128 characters). The server sees a 43 character key, never the password,
  so it cannot tell a weak password from a strong one. Anyone can also send the server a key made some other way.
- **Signing in stretches the password 600,000 times in the browser.** That took about 64 ms in headless Chromium on this machine; on a
  phone it is not measured (expect a fraction of a second to a second or two on an old one). The button says "One moment...".
- **The free plan's 10 ms CPU limit is not tested live.** Per request the server only does a SHA-256, a few SQL statements and JSON
  work; the local `wrangler pages dev` run does not enforce the limit. Check the first days of real use in the Cloudflare dashboard.
- **The rate limit checks and records in two steps**, so a burst of requests sent at the same moment can get past the limit (a few
  dozen at once instead of 5). Each guess also costs the guesser 600,000 rounds of PBKDF2, so it was left. An atomic "reserve a
  slot first" version is a scope suggestion.
- **Restoring a backup is by hand.** The account keeps the 10 newest older saves (`save_backups`), but nothing in the game lists or
  restores them. The `revision` of a backup that lost a conflict is the revision that device last synced, not the save's own.
- **The server cannot check that a save is a valid game**, only that it is JSON with `version: 3` under 256,000 bytes. The game
  checks it again when it takes one in; one it cannot read is not taken (a message says so) and the device keeps its own.
- **Changes made while a send is on its way can be lost.** If the answer is "kept-server" (another device's game was newer), this
  device takes that game, and anything the player did in those few hundred milliseconds goes with the old one. The game that was sent
  is in the account's backups.
- **A "which game do you keep?" question is only shown in Settings.** If the page is reopened before answering, the question comes
  back there, and nothing is sent until it is answered. There is no marker on the gear button.
- **A device whose clock is more than a day ahead cannot send saves** (the server refuses a `savedAt` that far ahead, so a wrong
  clock cannot make its saves win for ever). The player sees "That request was not understood."
- **Signing out while offline ends the session only on this device.** The session at the server (and its cookie, which the game
  cannot see because it is HttpOnly) stays valid for up to 90 days. The message says so.
- **An unsent change from one account is sent to the next account that signs in on the same device** if that account has no
  game yet (the game belongs to the device; signing out first tries to send it to the first account).
- **An untouched egg whose sleep hours were changed** still counts as untouched, so signing in replaces it with the account's game
  (the account's game has its own sleep hours).
- **No end to end test in CI.** The browser run (three devices, real Chromium, `wrangler pages dev`, local D1) is a script kept
  outside the repository; the unit tests use a `node:sqlite` stand in for D1 (see decisions.md).
## Creature Book (accepted for now)

- **The book belongs to one save, not to the family.** CLAUDE.md section 7.8 says "family-wide": that waits for accounts and profiles
  (Phase 5). Until then a new save starts with an empty book.
- **Hints point at the next step of the tree.** A player can read "Feed it lots of fish" off a missing young once its kid is raised.
  That is the intent. The care hints are in words, so a tier boundary change in `tuning.ts` does not update them: the hint strings are
  in `data/book.ts`.
- **A form made with the dev tools skips its ancestors.** `forceHatch` adds only the form it names, so a book can hold an adult whose
  kid and young are still dark. Dev mode only.
- **The UI has no unit test.** The tests cover the data, the record and the save; the panel was checked with screenshots only.
- **The book icon is an 8 x 8 placeholder**, like the other icons.
- **Names are small: at most 0.72rem (about 11 pixels), and about 9 pixels on a 320 pixel wide screen,** under the app's 0.8rem floor,
  so each of the 64 fits one line (measured at 390, 360 and 320 wide). A new name longer than Hollowbloom (10 letters) can break
  mid-word; the layout is four equal columns because a tier row is one column per young.
- **Old saves get a guess.** A save from before the book is credited with the forms its living creature went through, and nothing
  else: a creature that died earlier left no record, so its forms are not in the book.

## The special form (accepted for now)

- **Cleaning or giving medicine while it sleeps counts as care**, so a player can stop the 4 hour clock overnight with the Clean up button
  (Feed is disabled and a pet is refused while it sleeps). It is real care and the buttons allow it, but the owner's words were "feed,
  clean or play". The fix, if wanted, is one `c.sleep` check in `clean` and `giveMedicine`.
- **The Book hint is vague on purpose:** "Leave a baby or kid alone for hours". It does not say "awake" or "4".
- **There is one special for all three fields,** so a neglected baby never shows which field it would have chosen. It is a leftover
  that grows no further (a 24 px creature for the rest of its life). It can still do jobs and fights like any kid.
- **Dustpuff's name and look are my choice.** It is a pale grey-lilac blob and sits quietly against the Land field and the Sky field
  (looked at); a brighter or scarier special is a redraw.
- **A save made before the counter** starts counting from the moment the game loads (a missing counter reads as 0), so a baby already
  neglected for hours gets a fresh 4 hours.
- **The dev panel can show the count but not set it.** Skip ahead and the time multiplier are the way to reach the special.
- **Three existing tests changed to keep a baby or kid looked after** (a pet an hour, `petUntil`). A new test that leaves a baby alone for
  more than 4 awake hours will find the special, not the safety net.
- **The JavaScript is 441.9 KB (79.1 KB gzipped)**, up from 436.7 KB before the Book and the special (439.5 KB with the Book). See plan section 7.

## Installable app (accepted for now)

- **An update reaches a phone only when the player taps "Update now" in Settings, or after the app has been closed completely and opened
  again.** Until then it keeps running the version it has. A later change to the save format would make the server refuse that old copy's
  saves ("That save is not from a version this server knows.") until it updates.
- **No install button in the game.** The player installs from the browser: Android Chrome menu, "Install app"; iPhone Safari, Share,
  "Add to Home Screen". Chrome may also offer it by itself.
- **Not tried on a real phone:** how the installed icon is cropped (the round and rounded masks), the start screen, the status bar colour
  on iPhone (`black`), and whether an iPhone home screen app keeps its own storage apart from Safari (it may start with a new egg; signing in
  to the account brings the game over, and the "which game to keep" question protects an existing one). The checks so far are a headless
  desktop Chromium and the files themselves.
- **The first visit is not controlled by the worker.** It starts working from the next load or visit. Starting offline needs one visit with a
  connection first.
- **No "ready offline" message.** The player cannot tell that the files were kept.
- **Sign in and saving to the account still need a connection**, as before: offline they say so and the game stays saved on the device.
- **`tools/pwa-icons.py --check` is not part of `npm test`** (it needs Python and Pillow, like the other art tools). `tests/pwa.test.ts`
  checks the icon files' sizes, not their pictures.
- **The JavaScript is 456.7 KB (84.6 KB gzipped, the figures `vite build` prints)** plus a 5.7 KB piece for the update helper, up from 453.0 KB (83.1 KB gzipped).
- **Two windows of the game open at once** (the installed app next to a browser tab): tapping "Update now" in one reloads only that one. The other
  keeps running the old version, still showing its own notice, until its player taps too (that tap reloads it at once, checked in a browser) or
  reloads; the new worker already serves the new files.
  Two windows also each hold their own copy of the game and both write the one saved game (the later write wins); that was so before the app.
- **When saving is blocked in the browser (the red "Saving is blocked" warning), "Update now" still reloads** and the progress since the last
  good save is lost, as it would be on closing the page. The notice then leaves out "Your game is saved first." `writeSave` reports no failure
  to its caller, so `saveNow()` answers when the write was tried, not when it worked.
- **On "Update now" the game is saved on the device before the reload, but the upload to the account is only started** (a keepalive request,
  which the browser lets finish after the page goes; it is skipped for a save over 60 KB). If it does not arrive, the next visit sends it.
- **The header has a narrow-screen rule under 360 px (`@media (max-width: 359px)` in `src/ui/app.css`), checked by hand only.** Before it, the page
  scrolled sideways by 24 px at 320 px (the header needs 360 px at its normal sizes; found 2026-11-22, there since the Creature Book's second gear
  button). Measured at 300 to 390 px with a script that is not in the repo; nothing under 300 px was looked at. A change to the header, the gear
  buttons or the stat cells needs the same measurement at 320, 360 and 390 px (scrollWidth not above the width).
- **The update notice reuses the red `.notice` look**, made for warnings, for good news.
- **Empty stat bars hide their fill (`.stat[aria-valuenow="0"] .fill` in `src/ui/app.css`), checked by hand only.** Before, a one pixel reddish sliver could
  show at the left edge of an empty bar where it sat at a fraction of a pixel (found 2026-11-22, there before the app; worst at 390 px and at
  300 or 320 px on 2x and 3x screens). A script that reads screenshot pixels (not in the repo) measured 300 to 412 px at pixel ratios 1, 2 and 3:
  worst deviation 88 before, 14 after (edge anti-aliasing alone reaches about 16). A change to the stat bars needs the same measurement.

## Profiles slice 1 (2026-11-22)

- **The header is 24 px too wide at 320 px on `main`**, with or without profiles (the gear button ends at 344 px). The fix is in the
  `pwa-install` pull request. The profile screens are measured as no wider than the same screen signed out, and nothing inside the
  Settings dialog may reach past the screen (the browser run checks both at 320, 360 and 390 px).
- **At 320 x 568 the switch chip makes the page 16 px taller than the screen** (584 px against 568 px). The buttons still end at 566 px,
  so only the space under them scrolls. Not fixed: that size is rare, and the chip keeps a 40 px touch height.
- **A reload does not wait for the "changed" mark to be written.** Switching profile (and a session that ends in another profile) saves
  the game and starts the send, then reloads. If the mark written a moment earlier had not landed and the send also failed, the profile
  reopens as unchanged and its last change stays on this device until the profile changes again. Rare (a tap in the last few
  milliseconds before a switch, then no network).
- **The shell has no unit test.** `src/main.tsx` (key wiring, the switch, the end of a session, the double tap guard) is covered by the
  browser run only; that script is not in the repo (it lives in the session scratchpad and needs `wrangler pages dev` with a local D1).
- **A blocked or private window plays the first profile every time**, with no picker (a choice cannot be kept); Settings says so.
- **Real D1 is not checked.** The migration and the conditional insert ran on SQLite 3.51.2 and on wrangler's local D1; the live
  database's report of `changes` for `INSERT ... SELECT` and its text for the unique index are the owner's live check (plan section 9).


## Adult Mode header (A1.1, 2026-11-22)

- **On `main`, every living creature's room scrolls 28 px sideways at 320 px wide** (the page is 348 px wide). The egg, the dead creature,
  the habitat and the arena do not. Cause (read, not fixed): `.care` is `grid-template-columns: repeat(5, 1fr)`, whose columns will not shrink
  below their content, and five buttons need about 312 px against 288 px of room. Found by the Kid Mode comparison (the same on `main` and the
  branch; Adult Mode adds nothing to it). Likely fix, one line, a Kid Mode change and so the owner's call: `repeat(5, minmax(0, 1fr))`.
  A1.3 rebuilds the care row anyway.
- **The adult header is tall:** 177 to 221 px, so at 320 x 568 and 360 x 640 the care buttons are below the fold and the page scrolls
  (643 to 687 px against 568 and 640). It fits from 360 x 780 up. See decisions.md (A1.1) for the numbers.
  **Those page heights were measured at pixel ratio 1; real phones are worse** (measured 2026-11-22 for the A1.3 plan): the Adult Mode room page at 360 x 640 is 723 px at ratio 2 (83 px below the window) and 702 px at
  ratio 3 (62 below), against 659 (19 below) at ratio 1; at 320 x 568 it is 674 px (106 below) at every ratio. The room is bigger on a real phone (decisions.md, "Space and size").
- **The Adult Mode setting can come back after being switched off or on** if a second device that was playing an older copy saves later
  (newest save wins, like every field in the save).
- **The "!" mark can stay up to a minute after the need is met:** it follows `creature.call`, which the simulation updates once per game minute.
- **Time to empty ignores that night is coming** (the rate is slower asleep) and that a nap ends by itself; the card says "at this rate".
- **A device clock set back leaves `stageStartedAt` in the future.** The countdown never reads more than the stage's length or less than zero; the stored value is unchanged (old gap).
- **CLAUDE.md section 7.1 says discipline "drops over time".** In the code nothing lowers it, and only the dev panel writes it. The owner's file to fix.
- **Names:** the Switch button's player name ends in an ellipsis when it is too long for its column (checked with 20 of the widest letter at 320, 360, 390 and 480 px).
- **Tooling for the browser runs (not in the repo):** two `wrangler pages dev` servers started at the same moment clash on workerd's internal socket ("Address already in
  use (socket direct:1:default)"): start them one after the other and give each its own `--port` and `--inspector-port`. And do not seed a page's storage by opening an image or a
  text file of the site: the browser's own viewer for those puts an inline style on the page, the site's security policy blocks it and logs a "Content Security Policy" error (152 of
  them in one run, the same on `main`): open a stub page served by the test script instead.

## Growth Forecast (A1.2, 2026-11-22)

Found while planning and reviewing A1.2, in the game as it is (none are new, none are fixed here):

- **A tie in a baby's cells goes to the egg pattern's field even when that field is behind.** `netField` (`growth.ts`): Land 2 cells, Water 2
  cells, Sky 0 and a swirled egg grows into Sky's kid. The code's comment says so and the forecast states it ("a tie goes to the field of its egg
  pattern: Sky"); it may feel odd in play. A change is the owner's call.
- **Away on a job, a creature's calls still count and cannot be answered.** `updateCalls` has no job check and `alive()` refuses feed, clean,
  medicine and touch while a job is set, so an unanswered call goes on toward a mistake. Jobs last 3 to 8 minutes against 60 for a mistake, so
  it needs a call that was already running. The care clock for the special does not count job time (`countNeglectMinute`); the panel says so.
- **A job started before bedtime goes on while the creature sleeps.** `updateSleep` moves it home but does not clear `c.job`.
- **A device clock set back leaves `stageStartedAt` in the future.** The stage then runs until real time catches up with it (the same gap
  as the header's, A1.1). The forecast shows the real, longer time and says the clock was set back; the header still clamps its own countdown.
- **"Locked" is rare on purpose.** A kid can only be locked when the rivals cannot get the meals in time (hunger full and an hour or two left), a
  young one only at tier 4 or in the last minutes. "Still open" claims nothing.
- **The forecast is as live as the game's catch-up** (about once a second, on whole minutes): the bounds count from the creature's
  `lastSimulatedAt`, so a page that is a little behind never says Locked too early.
- **Not checked:** a real phone, browsers other than Chromium, a screen reader reading the panel.

## Honest buttons (A1.3, 2026-11-22)

- **Dimmed words are at 0.55 opacity**, which measures 4.56:1 against the dimmed button (over the 4.5:1 line; the first build at 0.4 gave 3.1:1). The dimmed look is weaker than Kid Mode's
  `:disabled` look (0.4), which is unchanged. One line (`.btn[aria-disabled="true"]` in `app.css`) sets it.
- **The note is a status region, 6 s, three lines at most.** It was not read with a screen reader. It is replaced by the next note, not queued.
- **Tap, then game state.** A tap on a care button first catches the game up to the clock (the same step the one-second timer takes), so a button that
  was lit a moment ago can answer "night" at once. That catch-up can change the saved game (time that was due is simulated); it never marks the player as having played.
- **No Room dot and no Arena dot, and no notes for poke, pet and tickle** (the owner dropped them). The header's "!" still shows a waiting call in Adult Mode.
- **The page is still taller than the window on a 320x568 and 360x640 phone** (674 and 723 px at pixel ratio 2): A1.3 adds no height (words are inside the buttons), but it does not remove any either (A1.1 question 1).
- **Kid Mode's care row changed** (owner's word): `minmax(0, 1fr)` columns, so it no longer runs 28 px past a 320 px window. At 320 wide the five Kid buttons are 51 px wide instead of 60, with the 48 px icon inside.
- **The egg's progress fill** reports a negative left edge (`span.fill`, -10 px at 320 wide). It is clipped by its bar (`overflow: hidden`), so nothing shows and nothing scrolls; it is the same on `main`.


## Retire (A1.4, 2026-11-23)

- **An older device can undo a retire.** Cloud saves keep the newest save per profile (the older one goes to the backups). A device that was idle with the old game, adult still at home, and is played after the retire on another device saves a newer game and brings the creature back; the retire stays only in the backup. The card promises only what the game does on the device it is used on. Nothing is merged across devices on purpose (not in A1.4).
- **The list is per profile, and the Book it sits in is too**, while CLAUDE.md section 7.8 calls the Book "family-wide". The mismatch was there before; the owner decides which is meant.
- **Kid Mode players read a card.** CLAUDE.md section 7.10 says no reading is needed outside settings and adult menus; the owner's answer 2 asked for Retire in both modes. The Book panel is not part of the room or header, but the question card is text. An owner question, not a defect.
- **No cap on completed lives.** A record is 73 characters, and up to 148 once A4.5 fills in every field (`JSON.stringify` of a record with the longest form id, 11 letters, `perfect`, `best` with points at the adult cap of 40 (`trainedCap`; a loaded save may hold any whole number, which `coerceLife` keeps), `bond` and `passed`; `waiting` and `passed` never coexist); beside a full 300-entry log (the rest of the save taken as 20,000 to 22,000 characters, from the earlier figures) the 60,000-character keepalive line is passed after 520 to 547 short records or 256 to 270 long ones, and the server's 256,000-byte limit after 3,205 to 3,232 short or 1,581 to 1,594 long (the smaller number of each pair is the 22,000 end; the figures are the whole records that fit). A life takes days of real play, so this is not reachable now; a cap or a trim would be a decision for the owner.
- **A retired creature's unseen haul cards stay** and show for the next creature (nothing in the card says so). Harmless: the coins and materials were earned.
- **The card's buttons once looked like plain text (found on the contact sheet, fixed 2026-11-23 on the owner's "not lazy text").** `.btn.small` has no edge and the card has the same fill, and `fit-tap` measures height only, so no check saw it. Every button of the section now has its own fill and a light edge, and the `btn-look` check (with a control button that must be flagged) and two mutants guard it. Kept here as a reminder that a check has to measure what the owner sees: look at the contact sheet before trusting the gates.
- **Opening the card scrolls the panel up a little at 320 wide** (focus goes to "Keep playing", the safe answer, so the card's title can scroll out of view). The confirm label no longer leaves a lone "on": it wraps balanced ("Retire, complete, / pass on"). The scroll is cosmetic and was left on purpose: moving focus elsewhere would make the dangerous answer the first one a keyboard or screen reader user lands on.
- **The A1.4 verification scripts are in the repo now** (`tools/verify/`, README inside, owner answer 5, 2026-11-23). What they make (saved games, screenshots, builds, copies, logs) goes to `$VERIFY_OUT` (the system temp folder by default) and is not kept: run the scripts again for a result. They need Playwright from outside the game (`~/homelab-dashboard` or `PLAYWRIGHT_FROM`) and Pillow for the contact sheet.

## Spot cards, the job card and an honest call back (A2.1, 2026-11-23)

- **An older device can undo a call back.** Cloud saves keep the newest save per profile, so a device left open on the old game (the job still running, no call back coins) that saves after the device in use brings the job back and the early haul is replaced by the full one that device's own clock pays when the job ends. There is no double pay: each save holds only its own haul (tests/callback.test.ts, "the passive device"). The same rule as the Retire entry above; nothing is merged across devices.
- **The button's words can only be a moment old.** The words are drawn once a second and the haul only grows with time, so a tap a moment after the draw pays the same or more, never less (a test sweeps this).
- **A call back that pays a coin and no material, or a material and no coin, shows one row on the "Welcome back" card.** A call back that earned nothing leaves no card. Kid Mode gets the card too when a call back pays (the owner's answer to Q1).
- **The energy a trip took does not come back,** and the job card says so before the tap. A call back does not count as a chore (the growth counter keeps counting finished jobs only).
- **The habitat page scrolls on a small phone, with or without a card.** On `main` the Adult habitat page is already taller than a 320x568 or 360x640 window (698 and 747 px); a card makes it 117 to 194 px taller, and the job card 124 to 143 px. The cards scroll themselves into view, so the player sees them, but the page is not made to fit (A1.1 question 1, the owner's).
- **A tap on a shut spot no longer shows the note over the picture** (A1.3's behaviour): the card carries the reason. The note still appears when a Send reaches a spot that has become shut since the card was drawn.
- **A Feed tray open while the creature goes away has no check in A2.1;** the code is not part of this slice (Retire's `tray-reset` covers it).
- **Not checked:** a real phone, a screen reader reading the cards, browsers other than Chromium.
- **Prettier has no config file in this repo, and the code is written at `--print-width 150`.** `npx prettier --write` at its default width (80) reflows whole files into a huge diff (A2.1 hit it and had to redo it). Run `npx prettier --print-width 150 --check <files>` on the files you changed, never on the tree.
- **A script that clicks a shut spot must use `click({ force: true })`.** The spots are `aria-disabled` buttons, not `disabled` ones (A1.3), so a Playwright click waits for them to become "enabled" and hangs. The real tap reaches the handler, which is what the card relies on.

## The shop (A2.2a, 2026-11-23)

- **The Shop opens from the nav, which shows only for a living creature.** During the egg and dead phases there is no way to open it (the buy rules themselves work in any phase). The owner may want it reachable from the Book or the egg screen.
- **An older device can undo a purchase.** Cloud saves keep the newest save per profile, so a device left open on the old game (nothing bought) that saves after the device in use brings the old wallet back and the purchase is gone. Same newest-save-wins rule as Retire and the call back.
- **An older app version drops item ids it does not know.** `migrateSave` keeps only the ids it has; a save written by a build with more items, opened by an older build, loses the extra items on its next save.
- **Fish has no use until A2.2b** (it is earned and shown, but nothing costs it).
- **The Close button's style is the old panel button;** the shop's `btn-look` check leaves it out on purpose (it is not one of the shop's own buttons).
- **No Escape key closes the panel,** like every other panel in the game; the plan's first draft said it would.
- **Two player types earn nothing useful from the habitat (measured, not changed):** looking in once a day in the morning loses the creature on day 3, once a day in the evening earns 0 coins because the energy has run down by 19:00. See the A2.2a section of decisions.md.
- **Not checked:** a real phone, a screen reader reading the shop, browsers other than Chromium.

## The shop's foods (A2.2b, 2026-11-23)

- **A Kid Mode profile that owns a dish sees the dish row in its Feed tray.** What a player owns works in both modes (the A2.2a rule); only the shop that sells dishes is Adult Mode only. A profile that owns nothing sees no change.
- **The dish row adds one button row (76 px) to the open Feed tray.** The Adult habitat page already scrolls at 320x568 and 360x640 on `main`, so a kid with dishes scrolls a little further there.
- **A dish is offered only to a kid with a field.** A young, an adult, a baby, the special form and an egg show no dish row (their servings are not counted), so a dish bought for a creature that has already grown up waits for the next egg's kid stage.
- **In Adult Mode a full creature cannot open the Feed tray at all** (the Feed button says "Not hungry: ..."), so a dish tap at full cannot be made there. Kid Mode opens the tray and the action refuses the tap.
- **A recipe card names the two kinds ("the light food"), not the six foods;** the tray button's label names both foods of the creature's own field.
- **An older device can take a dish back, and an older app version drops the five ids it does not know,** the same two limits as the A2.2a items (newest save wins; `migrateSave` keeps only the ids it has).
- **No dish for the pellet or the treat, no craving, no stock or count of dishes:** a dish is bought once and is there at every meal (the spec's craving food is A3).
- **Nine older run scripts that start a server had no `trap` for it (FIXED 2026-12-22 on `post-befriend-followups`, commit d571c44)** (`run-browser.sh`, `run-habitat.sh`, `run-bond.sh`, `run-kid.sh`, `run-shop.sh`, `run-sheet.sh`, `run-sheet-bond.sh`, `run-sheet-habitat.sh`, `run-sheet-shop.sh`: `grep -L 'trap ' tools/verify/run-*.sh` listed these and `run-income.sh` and `run-sheet-hats.sh`, which have no `serve` call, and now lists only those two; counted again 2026-12-12, the bullet said seven); an interrupted run left its server on its port and the next run refused to start until it was stopped. The two A2.2b scripts have the trap. **Fixed 2026-12-22:** each of the nine now has the `run-soft.sh` block (`trap 'stop_server "$SERVER_PID"' EXIT`, `trap 'exit 130' INT`, `trap 'exit 143' TERM`); `run-kid.sh` has an adapted one that stops both its servers. What the trap protects, from a scratch proof on a copy of the repo (38 runs, scratch-only): a Ctrl-C while a script waits for its server: as committed the eight one-server scripts end with exit 130 and no port held, and with the trap lines taken out port 4173 stays held (8 of 8 each). A Ctrl-C while a Playwright checker runs leaves no server with or without the trap for those eight (Playwright closes the browser it launched on Ctrl-C: its `handleSIGINT` option, default true, "Close the browser process on Ctrl-C" in `playwright-core` 1.63.0 `types.d.ts`; the checkers have no SIGINT handler of their own (`grep` over `tools/verify/*.mjs` finds none) and run on to their end with every browser call failing, e.g. `SUMMARY 32 checks, 31 failed` in the saved `run-bond.sh` log; that the script then reaches its own `stop_server` is inferred from exit 130 and no port held), so that is not what the trap is for. `run-kid.sh`: its two `python3 -m http.server` servers answered before the proof could signal during their start-up wait (4 of 4 runs NOT RUN), so that wait is not proven. As committed a signal during the checker leaves nothing held (exit 130); with the trap lines taken out the script was still running 120 s after the signal (cause not established); with one of the two stop calls taken out the other server stays held (`$OLD` out: 4190; `$SERVER_PID` out: 4191; 2 of 2 runs).
- **The checker run scripts print only the last three lines of the checker's output** (20 of the `run-*.sh` files, for example `run-desktop.sh`, end with `tail -n 3`; `run-kid.sh` prints the last line of each of its three outputs). The per-check lines, with their figures, are in `$VERIFY_OUT/<name>.out` (`desktop-browser.out`, `soft-browser.out`, `kid-dpr1.out` and so on). A batch that saves only the script's own stdout loses them; save the `.out` files too (found 2026-12-23, review 4 of the desktop build entry).
- **Not checked:** a dead or retired creature closing the tray (unchanged behaviour, not touched by this slice), a real phone, a screen reader reading the dish buttons, browsers other than Chromium.

## The request board (A2.3, 2026-11-24)

- **An older device takes `board` away, and the newest save wins whole.** An older app version ignores the field, and a save from another device replaces this one as a document, with its coins and its board together, so a request is never paid twice; the coins paid on the device that lost are lost with it (the same rule as every field since A2.2a).
- **Nothing expires, so a request type the player never does holds its slot for good.** A player who never fights keeps a fight request open (and the oldest one past 3 days pays +25%, which is the only push). The board is three slots, never more.
- **A hand-edited save with a request id of 9007199254740991 (the largest whole number the game reads) makes the draw count stop rising:** the next id would be 2^53, and 2^53 + 1 is 2^53 again, so later requests would share an id. Not fixed: only a hand-edited save can hold such an id (a played game draws one request per few minutes), and `migrateBoard` already drops a later duplicate id.
- **The repo has no Prettier config:** the files follow `--print-width 160` (found by trying widths against main's files), so a plain `prettier --check` reports most old files. `state.ts` and `ShopPanel.tsx` already differ from it on main, and so do the older tests and `tools/verify` scripts. Check only the files you add or change, at width 160, and compare a file already on main with its own `origin/main` copy before calling a difference yours.
- **The Shop panel's list scroll position is read once (shop-scroll check):** the check reads the page's scroll about 200 ms after the tab click and requires the wheel not to move it further; a smooth scroll started by that click and still moving would fail a correct build. It has not flaked in any run.
- **`26dvh` is not tested:** the room picture in the Shop is at most 26dvh high (26vh where dvh is unknown). Headless Chromium has no toolbar, so dvh and vh are the same there; on a phone with the browser toolbar showing, the picture is meant to follow the visible window. A real phone is the check.
- **A short phone shows a small room picture in the Shop:** at 320 x 568 the picture is 148 px, was 256 px, to leave a card of the list in view; with the Undo bar showing (10 seconds after a purchase) the list is 113 px high.
- **The panels' touch behaviour is checked in Chromium only:** `shop-touch` and `panel-touch` use a mobile window with touch events sent through the browser's protocol. iOS Safari (its rubber band, and whether `overflow: hidden` on the body and `overscroll-behavior` stop a touch scroll there: not looked up, not tested), pull-to-refresh on Android and a real finger's momentum are not covered; a real phone is the check. `body:has()` needs Chrome 105, Safari 15.4 or Firefox 121; an older browser keeps the page behind scrollable.
- **On a phone on its side, a 320 px high window with the Undo bar scrolls the Shop's left column:** at 640 x 320 the column is 54 px taller than the window and at 568 x 320 69 px (at 740 x 360 and 844 x 390 it fits); a drag on it scrolls it to its end (54 of 54 and 69 of 69) and the Undo bar then ends at the window's bottom. Checked once by hand with a throwaway script (scratch-only, not kept), not by `shop-touch`, whose landscape windows are 740 x 360 and 844 x 390. Windows between 320 and 360 px high were not measured.
- **The haul card does not lock the page behind it:** the page-lock rule is `body:has(.panel)`, and `.panel` and `.haul` are the only two `position: fixed` boxes in `app.css` (grep). The haul card is a small card and was not tested with a finger; it is not a panel.
- **A pellet request is cheap:** hunger limits it to about one meal in 3 awake hours, and it pays 2 coins (the measured day counts it).
- **A field minute rounds as the baby's field count does:** up to 59 seconds at a change of place are credited to the place the creature was in when the minute was simulated, so 20 minutes can come from 19 minutes and a bit.
- **A clock set 3 days forward gives the oldest request its +25% at once** (game time is the player's clock; accepted).
- **The requests drawn depend on how the game was played** (the draw reads the simulation's state, which the care actions change): the same save and time give the same board, two different play histories do not.
- **After a catch-up longer than 15 minutes the note over the room says that a request was paid and not how much** (the slot that said it is gone). Saving the totals in the board would make it exact (an offer).
- **A request the creature cannot do is dropped at the next minute and its progress is lost** (a new baby after a retire, the special form, a purchase it cannot pay for); the other requests keep theirs.
- **Two run scripts more that start a server:** `run-board.sh` and `run-sheet-board.sh` have the `trap`, but a TERM sent to the script's own PID waits until its foreground `node` ends before the trap stops the server (Ctrl-C and a normal end are fine); the older run scripts have the same wait, and seven of them have no `trap` at all (see the A2.2b entry).
- **Not checked:** a real phone, a screen reader reading the board, browsers other than Chromium, a request finished by a won fight or a finished job in the browser (the unit tests count both; the browser checks finish a request with two meals).

## The home, H1 (2026-11-25)

- **The picture takes every finger that lands on it (`touch-action: none`), so the page cannot be scrolled from the picture.** On a phone where the Adult page is taller than the window (723 px at 360 x 640) the player must start a scroll off the picture (the header, the buttons). The checks prove the page behind stays put under a finger dragged on the picture (and that a finger above it does scroll the page). If this feels wrong on a real phone, the choice is `touch-action: pan-y` (a vertical drag scrolls the page and the home can then only be panned sideways) or a pan handle; I took `none` because the owner asked to move the camera with a finger anywhere on the picture.
- **The camera does not follow a sleeping creature** (the owner's answer, by design): while it walks to the bed in another room the picture stays where it was and the Find button shows.
- **Only the Room screen at home is the home.** The fields, the habitat and the arena keep the old side view and the one-line walk; the creature does not appear in the home while it is on a job (a bubble over the middle of the living room says it is away) or in the fields.
- **Left from the source review (11 findings, 9 fixed):** (5) what an evolve while asleep in the home does to the creature's place is unverified: growth does not run asleep, so only the developer's force-evolve can reach it (not tried in a browser); (11) `roomOf` gives the first partition column to the bedroom and the second to the kitchen (a creature standing in a doorway column is named for the room it just left): a judgement, no one asked.
- **The Shop's wallpaper, mat and bed pictures are crops of the home** at fixed corners (`drawHomePreview`); an item whose spot is changed in Decorate mode (H2) will need its crop looked at again.
- **Run scripts:** `run-home.sh` has the `trap`, but a TERM sent to the script's own PID waits until its foreground `node` ends before the trap stops the server (Ctrl-C and a normal end are fine), as `run-board.sh` does. `lib.sh`'s busy-port check cannot tell a leftover server of an earlier run from someone else's.
- **`.fc-confidence` has a side-border style that a design hook flags** (`src/ui/app.css`; older than this slice, left).
- **The older Shop and dishes checks read the home through the camera** (`liveRoom` pans with the arrow keys and `worldPixelOf` computes the device pixel): they rely on `canvas.room` taking the keyboard focus (asserted) and on the default-zoom rule, which is written again in the page. If the zoom rule changes, change `worldPixelOf` in `shop-browser.mjs` and `dishes-browser.mjs`. They no longer read the Dusk preview's bed or a wall under the Feeding Mat card (the living-room and kitchen pictures do not contain them), and `mutate-shop-ui.py`'s room mutants now break the home's drawing: the old one-line room's own look, shown while the creature is away on a job, is read by none of these checks. The creature wanders in real time in those suites; `liveRoom` pins `Math.random` so it stops starting walks, which holds because the pin lands inside its first 2 second idle pose.
- **Not checked:** a real phone and real fingers (the touch is CDP's), a screen reader reading the room name, iOS Safari and browsers other than Chromium, a mouse wheel or trackpad pinch (the picture has no wheel zoom), and a window resized while the picture is open (the checks open each window at its size).

## The home layout in the save, H2a (2026-11-25)

- **Nothing in the game writes `save.home` yet:** H2a only reads it, so a player sees no change until H2b (the Decorate screen). A hand-edited or cloud-synced `home` is the only way to see it.
- **`foodTile` checks only the left tile below a two-wide creature** (H1 behaviour, finding 27 of the plan's review): when both sides are walls the food goes on the tile below the creature's left tile only, whatever the right tile has below it. The starter layout has three such places for a one-tile kid ((0, 2), (22, 2) and (29, 2), the last between the counter and the fridge, which the `idle-home` test pins) and three for a two-wide creature ((4, 2), (8, 2) and (11, 2)), computed from `isFloor` and `fits` on 2026-11-25, and every one has floor below both of its tiles, so the starter is safe; a moved layout can make a place whose right tile has no floor below it, and the food could then land under a piece (not tried). Left for H2b, where the player can make that layout.
- **A moved layout counts as "touched" for cloud sync:** `isUntouched` returns false for a save with a `home`, so an egg whose furniture was moved is not silently replaced by the account's game (it asks). Moving a sofa and nothing else therefore makes a new game "worth keeping"; the alternative (a layout alone does not count) would lose the furniture of a player who decorated before hatching.
- **A layout that breaks a rule is dropped whole, silently:** `layoutOf` gives the starter layout and the save keeps the bad `home` as it is (it is not rewritten), so if a later rule change makes it valid again it comes back. No message tells the player.
- **The browser checks' clock is not paused** (found 2026-11-25): `setFixedTime` fixes `Date.now`, but timers and frames run in real time between a check's steps and `runFor` jumps them forward on top. The H1 checks and the older suites passed because they have tolerances; a check that needs exact timing (a hold of 450 ms, a count of frames) should pause the clock first. `home-layout` avoids it by reading both pictures it compares from one page. Not changed in the older scripts.
- **Not checked in a browser:** a layout that changes while the page is open (the Stage's `useLayout` + `reseat` are unit-tested, and H2b is the first slice that can change one) and a layout that covers the tile the creature first stands on (`startAnchor` and `reseat` are unit-tested).
- **The unit mutation list does not mutate** the cache's `known.clear()` at 32 entries, the early return of `useLayout`, or the `fits(start)` check of rule 5 (equivalent or invisible to any test; the reasons are in the comment above `MUTANTS` in `mutate-home-unit.py`).
- **The habitat check `card-lines` has a race (found 2026-11-25, not caused by H2a; FIXED 2026-12-22 on `post-befriend-followups`, commit d571c44):** it taps each spot and then waits for "a card is visible", but the previous spot's card is still on screen, so the wait returns at once and the title is sometimes read before the new card renders (`Herb patch: title: expected ["Herb patch: Herbs"], got ["Bug meadow: Fiber"]`). Evidence: the full habitat suite failed this one check in both of my full runs on the H2a build (360 x 640@1, then 320 x 568@2: 107 of 108 passed each time); on H1's pushed tip (260e295) it failed once in 36 isolated runs of the check and passed one full run; on the H2a build it passed 39 of 39 isolated runs, and a scratch copy of the script that waits for THIS spot's title (`card(page).locator("h4").filter({ hasText: lines.title }).waitFor(...)` in place of `card(page).waitFor(...)`) passed the full suite, 108 of 108. I cannot rule out that H2a shifts the odds (two full runs failed against one passed on H1). Suggested scope improvement, one line in `habitat-browser.mjs`; left alone because the habitat script is not part of this slice. **Fixed 2026-12-22 as suggested:** the wait in `card-lines` is now on this spot's title (`.waitFor({ state: "visible", timeout: 5000 }).catch(() => {})`, so a missing card fails at the next assertion, not at the wait). Shown on a scratch build in which a switch to another spot shows the previous spot's card for 400 ms (scratch-only): the old check failed 3 of 3 with the message above, the new one passed 3 of 3, and the old one passed on the clean build. Counted batch (HEAD d571c44, marker 09:53:09 on 2026-12-22): `run-habitat.sh` 108 checks, 0 failed; `mutate-habitat-ui.py` 26 of 26 caught, among them `first-tap-sends` (`cards on screen: expected 1, got 0`), `spot-not-pressed` (`pressed: expected "true", got null`) and `card-title-from-wrong-spot` (`title: expected ["Bug meadow: Fiber"], got ["Pond: Fish"]`), each `FAIL card-lines`. `card-switch` had the same pattern and was fixed the same way on 2026-12-22 (`followups-2`, commit 86fd057: it waits for `Trees: Wood`): on the same 400 ms lag build the old check failed 3 of 3 (`title after switching: expected ["Trees: Wood"], got ["Pond: Fish"]`) and the new one passed 3 of 3 (and on the clean build 3 of 3 each). Counted batch 2026-12-22 (marker 11:17:58, HEAD 86fd057): `run-habitat.sh` 108 checks, 0 failed (six `card-switch` runs, all PASS); `mutate-habitat-ui.py` 26 of 26 caught, `card-does-not-switch` by `card-switch`.

## Decorate mode, H2b (2026-11-25)

- **Opening Decorate mode ends a meal picture** (found in H2a's `reseat`, which `startDecor` calls): a creature that was eating stands still and the snack picture goes. The stats and the food are not touched. Left as it is.
- **With six to eight pieces in the tray the dock grows a row and, on a tall phone, the picture moves up** (measured by `decorate-fit` on 2026-11-25: the dock grows 62 CSS px; the picture moves up 31 at 390 x 844@3 in both modes; in Kid Mode 21 at 320 x 568@2, 25 at 360 x 640@2 and 31 at 360 x 640@1; in Adult Mode 0 at those three windows, where the page scrolls instead). It also happens in the middle of a session when the sixth piece goes into the tray, or comes out. With five or fewer pieces the dock is 150 px as before and the picture does not move. The CSS comment first claimed the picture never moved: that was written from the CSS and never measured on a tall window, and the cheap-model review's reading was right. Listed under Open for the owner in progress.md.
- **A tap on a tray icon does nothing, and says nothing, when no spot is allowed** (`bringOut` returns false when `nearestSpot` finds none): a home so full that the piece has nowhere to go. Not tried in a browser or a unit test; with the starter home's floor it is hard to reach.
- **The rules are tested on the shared function, not through the browser, for three cases:** a piece on a protected tile (the egg, poop or the grave's block), a piece that closes a doorway or hems the bed in, and the bed with its front off the floor. The browser checks drive a refusal by the wall's top row (a drag and an arrow key) and by an overlap with the table; the contact sheet shows the partition column's red outline but asserts nothing about it. `tests/home-edit.test.ts` pins each of the other cases (a doorway test first expected a creature two tiles tall and was corrected: a creature's footprint is one tile tall, the feet line).
- **A refused drop gives no spoken reason** (pick 1): only the red outline and the piece going back.
- **`foodTile` (the H2a note "left for H2b") was re-read:** it returns only a tile where `isFloor` is true under the layout in force, or the creature's own tile, so food is never put under a solid piece. How it looks beside a piece drawn in front of it was not tried in a browser.
- **Two redundant guards are not mutated:** the `endHold()` the Stage calls each frame while decorating and the early `return` in `onPointerDown`'s Decorate branch each keep the 450 ms pet hold from starting, so removing one alone changes nothing (the mutant `creature-is-petted-in-decorate-mode` removes both).
- **The browser script's geometry for an unlisted window** (1024 x 768@1, the mouse check) derives the zoom from the canvas width instead of a measured table; the other four windows are listed with measured values.
- **The fourth cheap-model review's fixes were not reviewed again** (they were its own suggestions: label checks and a tile-middle point in the contact sheet, an exact assertion at the tall window in `decorate-fit`, one more mutant).
- **Design hook:** `.fc-confidence`'s `border-left` in `app.css` (the Growth Forecast, A1.2) is flagged by the design hook; it is older code outside this slice and was left as it is. Offered as scope: restyle it.
- **The habitat check race** (H2a section above) is still there; not touched.

## A wallpaper for each room, H2c (2026-11-25)

- **The Shop's wallpaper preview shows the wallpaper in the living room even when the living room has its own wallpaper** (`lookWith` in `ShopPanel.tsx`, found by the first cheap-model review). Buying sets the whole-home default only, so the living room keeps its own; the bedroom and kitchen (if they follow the default) take the new one. Left as it is (decisions.md "Home H2c", pick 3); listed under Open for the owner.
- **With six to eight pieces in the tray, selecting a wall swaps the tray's two rows for one row of swatches,** so the dock gets shorter and, on a tall phone, the picture moves down (H2b's known issue the other way round: the same 62 CSS px of dock height that H2b measured, half of it on the picture at 390 x 844@3). Worked out from H2b's figures; not measured again for the swatch row.
- **No hint when no wallpaper is owned:** the dock offers only the plain swatch, which is on the wall already. Unchanged on purpose.
- **A wall cannot be selected from the keyboard** (the arrow keys pan or move a piece; there is no key that selects a wall), the same as for pieces.
- **Fractional zoom:** not checked. The picture's zoom is a whole number of device pixels per game pixel, so the clip between two rooms' walls should fall on whole pixels; a pinch that ends between two zooms was not looked at.
- **Four mutants of `mutate-home-ui.py` are stale since H2a/H2b** (`find-button-small`, `solid-pieces-at-the-starter-place`, `flat-pieces-at-the-starter-place`, `bed-art-at-the-starter-place`: their `old` text no longer occurs once). They fail the same way on `home-h2b`; they were not part of this slice and were left. Offered as scope: repair them.

- **A pixel probe in Decorate mode must avoid the selection outline.** The outline is a dark edge plus two white lines, at rows 0-2 at the top of a wall and rows 45-47 at the bottom, so a probe of the baseboard at y 46 reads white while a wall is selected. `decorate-walls` probes y 44 (the baseboard's first row, `y 44-47`). The first run of the check failed on exactly this.
- **[STALE since 2026-12-11: `mutate-shop-ui.py` has defined `--only` since commit 749e6f3, and on 2026-12-22 `grep -l 'add_argument("--only"' tools/verify/mutate-*.py` lists 36 of the 44 runners, `mutate-habitat-ui.py` among them since 86fd057.]** **`mutate-shop-ui.py` has no `--only` flag** (six runners define it: `mutate-board-ui.py`, `mutate-decorate-ui.py`, `mutate-decorate-unit.py`, `mutate-home-ui.py`, `mutate-home-unit.py`, `mutate-walls-unit.py`; the other nine do not). A chain step that passed `--only` to it exited 2 with no mutant run; the full 34 were run instead (34 caught).
- **An edit to a file an earlier slice's mutation list targets displaces mutants.** H2c's edits left targets that no longer occurred exactly once in five runners (`mutate-decorate-ui.py`, `mutate-decorate-unit.py`, `mutate-home-ui.py`, `mutate-home-unit.py`, `mutate-shop-ui.py`); each was found by that runner's `--check-targets` (or `--list`) and repaired. Run those on every runner whose target file the slice touches, before the slice's own mutation run.

## Hats, A2.4 (2026-11-25)

- **Hats look small on the wide adult heads.** There are two sizes only (7 wide for a baby and a kid, 13 wide for a young and an adult) against a crown row of 15 to 43 cells for the adults and 14 to 22 for the young (measured on the hat contact sheet's pictures, 2026-11-25); the Fisher Hat on a Hollowbloom reads as a small yellow cap on the shop contact sheet. Offered, not built: a third, wider size (plan question 3).
- **Where a hat does not show, by choice (plan question 1):** inside the arena's fights (`drawFighter`), in the hatch and evolve scenes (`moment.ts`), in the Book, the Growth Forecast and the profile picker. Only the arena's waiting picture (no fight started) is checked in a browser (`hat-places`: no cap there); the fight pictures and the hatch and evolve scenes are not tried.
- **The sick and dead tints cover the hat with the rest of the picture** (a hat is part of the picture it is drawn on): a sick creature's cap is green-tinted (checked, `hat-places`), and a dead creature is drawn with no hat at all (checked in the tinted colour, because the dead tint changes the cap's colour whichever way it is drawn: a plain-colour count said 0 either way and let a mutant through until review 3 found it).
- **Kid Mode has no Shop,** so a Kid Mode profile cannot put a hat on or take it off; a hat worn in Adult Mode still shows in Kid Mode (`hat-kid`), as a wallpaper does.
- **A hat's preview with no living creature is not tried:** the Shop's nav button exists only while the creature is alive, but the panel stays open if the creature dies while it is open (found by review 5, from `App.tsx`), and then the `pickedHat && c` guard in `ShopPanel.tsx` draws no creature while the picture's label still says "Your creature wearing <hat>". No browser check reaches it and no mutant of its `&& c` is written.
- **A second standing drawing may move the hat by 2 rows and 2 columns at most** (`MAX_HOP` in `art/hat.ts`): one form (droopstar) lifts a claw 10 rows higher in its second drawing and carried the hat with it before the hold; no form's measured pictures need more than 2 now (plan edge 29), but a new form that moves its head more would show the hat off its head in that drawing.
- **CLAUDE.md section 7.7 still says "hats draw at one anchor point per form"** (old gear design). A2.4 uses one rule on the finished picture instead and leaves CLAUDE.md alone, because an edit to it needs the owner's approval (open for the owner, progress.md).
- **Not tried:** a real phone, browsers other than Chromium, the cross-tab clicks of plan edge 25 (wear on the Items tab, a reward hat arriving on the Requests tab, in one session).
- **An edit to the Shop's `Preview` displaced three mutants in two runners** (`preview-ignores-the-card`, `preview-not-redrawn` in `mutate-shop-ui.py`, `room-picture-in-the-list` in `mutate-board-ui.py`); `--check-targets` found them and they were repaired before the run. The four stale `mutate-home-ui.py` mutants listed under H2c are still stale (not this slice's files).

## The house grows, H3 (2026-11-25)

- **An older cached build loses the Playroom, and its save can win.** A copy of the game from before H3 does not know `room-play`: on load it drops the item from `owned`, drops the whole `home.walls` object (one unknown room name makes `coerceWalls` refuse it) and, when a piece was put in the Playroom, reads the layout as the starter one (a piece past the three rooms breaks rule 1; with nothing in the Playroom the layout reads as saved). When it saves, "newest save wins" and the household keeps the loss. This is the hazard of every new item; the only defence is the one the owner already has: close the game fully after a deploy so that the installed copy updates (progress.md, Open for the owner).
- **Undoing the Playroom can lose a layout when the bed was in it.** The bed goes back to its starter place (1, 1). If another piece the player has put on those tiles is in the way, the layout breaks a rule and `layoutOf` returns the starter layout whole, so the player's other moves are lost. Not tried in a browser; the unit test covers the bed alone.
- **A mended layout is a read, so it can differ from what the save holds.** A table at (30, 4) that closes the new doorway is shown put away and offered in the tray; the save still says (30, 4) until the player moves, bins or wallpapers something, and then the repaired layout is what is saved. A device that has not yet received the purchase (an idle one, until a newer save arrives) still shows the table where it was.
- **The empty room.** The Playroom holds only the nine pieces the home already has, one of each; a player who has put all nine in the first three rooms has to move them to use it. New furniture is a later slice (asked of the owner).
- **The Shop's picture for the Playroom is the same before and after the purchase** and shows no furniture in it (the preview layout is the starter one, which has nothing there).
- **The tie-break of the mender is by the order of `KINDS`, not by where a piece stands**: a dresser at (30, 3) and a table at (30, 5) are the same distance from the doorway and the dresser goes first either way (a unit test).
- **Not tried:** a real phone, browsers other than Chromium, a profile on the account (cloud) that buys the room on one device and opens another.
- **The habitat check `card-lines` failed once in one full run and passed afterwards (2026-11-25).** It read "Bug meadow: Fiber" where it expected "Herb patch: Herbs" (adult 320x568@2, the second spot of the loop); two isolated reruns and a second full run passed (108 of 108). Likely cause, not reproduced: after a tap on the next spot the check waits for the card to be visible, but the previous spot's card already is, so the wait returns at once and the title can still be the old one; the loop would need to wait for the new title. The check and the card's files are unchanged by H3, but `Stage.tsx` and `game.ts` are changed and also host the habitat page, so I cannot rule an H3 effect out from this alone. The A2.4 slice recorded the same suite failing once on `card-switch` (also a tap on a new spot, then a wait for a card that is already visible), unexplained, before H3 existed: so the intermittency predates this slice. `card-lines` FIXED 2026-12-22 on `post-befriend-followups` (d571c44; see "The habitat check `card-lines` has a race" above, with a mutant of the card's title). `card-switch` (a tap on a new spot, then a wait for a card that is already visible) is FIXED the same way 2026-12-22 (`followups-2`, 86fd057; see the `card-lines` entry above): the race is reproduced there on a scratch lag build (not the real build), the one failure recorded on it in A2.4 itself was not.

## Bond, A3.1 (2026-11-25)

- **A pet once a minute at full happiness earns a growth cell each time, in Kid Mode and Adult Mode (old code, found by review 3 of A3.1).** `countCareCells` counts a touch that takes happiness from under 100 to 100; the decay of 0.083 a minute brings it under 100 between two pets a minute apart, so each pet counts. Both modes stop after the window has gained 15 (8 pets of 2). Measured (`tools/verify/growth-bond.ts`, run 2026-11-25, young creature from happiness 70, clock hours with the night included): five cells after 3.0 clock hours in Kid Mode and 1.1 in Adult Mode, because the Adult taper lifts happiness to 100 sooner. Not changed: Kid Mode stays as it is and the owner has not been asked about the growth rule. Offered fix: count a cell only when happiness was below 100 by more than one hour's decay.
- **The dev time speed above about 2.5 times breaks the chain.** `at` is game time, so a held finger's 800 ms reads as more than the 2,000 ms gap at 3 times speed (tests/bond.test.ts shows the numbers); a hold earns 1 XP a pet and never the 2 of a tenth pet. Dev mode only.
- **Kid Mode and Adult Mode share one happiness window.** After 30 Adult pets the window has gained 34, so a Kid pet in the same hour pays 0, and the reverse: a window a Kid hold filled to 15 starts an Adult pet at the half rate. Only a profile that is switched between the modes inside one hour sees it. Pinned by a test; not asked of the owner.
- **An older build keeps `bond` and earns nothing into it.** `migrateSave` passes a creature through, so an unknown field survives a save; a newer build then continues from the XP that is there (plan edge 15). Unlike the Playroom (docs/home-plan.md G20), nothing is lost.
- **The level 2 bounce is checked in unit tests with pinned rolls, not in a browser.** The browser checks stub `Math.random` to keep the creature still, which also keeps a fond creature from bouncing. The wiring (`moodOf` gives `fond`, `updateView` reads it) has a unit test each.
- **A burst's sparkle count is not checked in a browser.** With `Math.random` stubbed every sparkle of a burst lands on one spot, so `bond-burst` checks "at least one sparkle", never 3 against 8.
- **The Bond card's close on death is not tried.** The card closes when there is no living creature (an effect in `AdultHeader`); no browser check kills the creature with the card open.
- **The chip's pop ending when the creature changes is not tried.** A level-up pop still running when the creature changes (a profile switch, a retire, a death inside 1.6 s) had its timer cleared by the effect's cleanup and left `data-pop="true"` on the next creature (review 4 of A3.1, read from the code); the effect now sets it false on that path. No check drives it, so no mutant is written for it.
- **The chip's finger target is checked to a range, not to the pixel.** `bond-card` finds the chip 5 px above and below it and not 14 px out; the 6 px in the stylesheet (44 px in all) is by construction.
- **In this mobile test window an overflowing page widens `window.innerWidth` to its own width, so `scrollWidth <= innerWidth` cannot fail (found by a surviving mutant, A3.1).** With a 400 px bar that does not shrink in a 360 px window, a probe read `innerWidth` 467, `scrollWidth` 467 and the chip ending at 467 (the visual viewport stayed 360). `bond-browser.mjs` now passes the window's width in (`fitProblems(env.w)`), and `bar-wider-than-the-window` fails on `page scrollWidth 467 > the window's width 360`. `retire-browser.mjs`, `shop-browser.mjs` and `home-browser.mjs` compare `scrollWidth` with `innerWidth` the same way; `board`, `dishes`, `decorate` and `habitat-browser.mjs` and `kid-compare.mjs` also mention `innerWidth` and were not read. Not tried: whether those pages are blind. Offered, not done (outside A3.1): probe one overflowing page per script, then pass the window's width in.
- **Not tried:** a real phone, browsers other than Chromium, the chip with a screen reader.

## Bug Catch and the training session, A3.2 (2026-11-25)

- **The band lines are written from a model, not from people.** `tests/trainBot.ts` is a stand-in for an average adult's first day (450 to 850 ms to see a bug, one tap every 480 ms, a 115 unit miss). Gold is 25.7 to 27.3 percent of its runs. Nobody has played the game with it: a real player may reach Gold far more or far less often (question 3). A player who taps the first bug every 250 ms with a real touch and never misses scores 2,520 in an adult run (107 caught, 11 golden) against a Gold line of 910, so a good player sees Gold every time.
- **A slow device runs the session slower than real time.** One call to the engine counts at most 100 ms, so under 10 frames a second a 75 second session lasts longer than 75 seconds on the clock. That is on purpose (a stalled page must not jump the bugs). Not measured on a real phone.
- **A field under 288 px is easier than the model.** The bug button is 15.3 percent of the field and never under 44 px; the model's 76 unit radius holds from a 288 px field up. A phone on its side has a shorter field, so the 44 px floor makes the target a little bigger. Not measured.
- **Two devices that disagree on the day each count from the start.** The day count is the device's own local day (`localDay`), saved in the creature. A device a day ahead reads the stored day as the past and starts again; a deliberate clock set back of two days or more refills the day's full-reward sessions. A set back of one day keeps the count. Rewards pace the game; they are not a protected score. Not asked of the owner.
- **An older build keeps `training` and does not write it.** `migrateSave` passes unknown creature fields through (read, not tried: no older build was run), so a newer build then continues from the count that is there, or from a count that is a day old and starts again. Nothing is lost.
- **Keyboard focus is not trapped and not returned.** The overlay is a `role="dialog"` with `aria-modal`, but nothing keeps Tab inside it (no panel in the game does) and after Go or an Enter catch the focus falls to the page body. A bug can be caught from the keyboard (a click with `detail` 0), but a keyboard player has to tab to each bug. Not tried with a screen reader.
- **The hidden-page check synthesizes the event.** Headless Chromium does not hide the first page when a second page is brought to front, so `train-hidden` dispatches `visibilitychange` itself and says so. A real hidden tab was not tried.
- **The long result card is fit-checked at five windows** (320x568@1, 360x640@2, 390x844@3, 740x360@2 and 844x390@3, in `train-run`); the other four variants of `train-fit`'s nine windows check the one-line "No bugs caught" card only. The layout is width driven. At 320 the line "Speed: full reward, 1 of 3 today" ends about 2 px from the edge; it wraps and cannot overflow.
- **Adult training changes Kid Mode fights on a switched profile.** Same creature, same stats. Kid Mode cannot start a session, and its pages and rules are unchanged (checked by the Kid compare, `tools/verify/kid-compare.mjs`).
- **The golden bug's size is looked at, not measured.** It is drawn at 92 percent of its button against 70 for a plain bug; the button is the same size. The contact sheet shows it; no check measures the picture.
- **Not tried:** a real phone, browsers other than Chromium, the overlay with a screen reader, a real hidden tab, a device slower than the 100 ms cap allows for.

## Initiatives, A3.3 (2026-11-26)

- **A craving does not double a food's serving.** It pays Bond XP 8 (the spec asked for a doubled serving, which the Growth Forecast's bound cannot take without a change to `forecast.ts:271,493` and A1.2's pinned results). Asked of the owner.
- **Gifts have no daily cap.** About one gift per three or four minutes of open play, about half of a first job's pay. A tester who leaves the game open collects them. Asked of the owner.
- **Three of the spec's six initiative kinds are built** (play, craving, gift). The play is the toss only; no request type exists for play.
- **The offer waits for the creature to be in view.** A creature the camera has left makes no offer (the countdown holds); a showing offer keeps fading while it is out of view. The Find button is how the player gets it back. The creature half off the edge counts as out of view.
- **A different food that is eaten drops the craving at the next tick** (its meal on the plate blocks the offers), not at once and with no message. A refused feed (full) leaves it.
- **The bubble's bob is one pixel outside the box the hit test uses.** The slack (14 CSS pixels in the home, 6 game pixels in a field) covers it. Accepted.
- **Blind spots of the browser run** (no check reads them; the contact sheet shows the first two): the hop and sparkles after an answer, the level-up burst after a craving's meal, the Bond card not blocking an offer, a meal on the plate blocking one (the unit tests of the Game own that), the order of an offer against a call (the Game never has both), and the hit test's slack and its pose offset (three argued-equivalent mutants, `mutate-init-ui.py --equivalents`).
- **The header cards sit above the picture.** The Bond card pushes the picture down but did not cover the bubble at 320x568 and 360x640 (contact sheet). A header taller than the window at a size the sheet did not draw could.
- **The offer clock counts foreground time, one tick a second.** Each time in the browser checks is good to plus or minus a second. A phone that throttles the timer to once a minute adds at most 2 seconds a tick, so an offer takes longer on a throttled page; not measured on a real phone.
- **A finger's drag in a field is taken over by the page's scroll** (the browser sends `pointercancel`, so no lift reaches the ball), while a mouse drag is not; a check that a release away from the ball pays nothing needs a mouse (`init-field` has both). A drag in the home pans the camera and ends the hold, so a lift after it never reaches the bubble either (the `home-drag-answers` mutant is argued equivalent).
- **Not tried:** a real phone, browsers other than Chromium, a screen reader reading the offer, a real hidden tab, two devices on one account (an offer is never saved, so there is nothing to sync).

## Field tappables, A3.4 (2026-11-26)

- **A visit is one stay.** Leaving a field (home, another field, a job, sleep) ends it, and coming back starts a new one with a new first wait (20 to 40 s) and a new pickup. A player who hops between fields collects the pickup each time (1 Wood, Fish or Stone). Accepted; asked of the owner with the payoffs.
- **The pictures are small on purpose** (8 game pixels, 16 to 21 CSS pixels); the touch box around each is 48 to 64 CSS pixels across (measured at 320, 360 and 390). Placeholder art, like the icons.
- **The rustle's tuft has low contrast on the Sky field's ground** (contact sheet, 2026-11-26). Not changed.
- **A wait can pass 40 s by under one step** (the next wait is set at the step that sees the spawn, as the initiatives'). Recorded in decisions.md.
- **A thing waits for a free spot.** When all six tries are in the way (a creature standing in the middle of the band, other things around it) the spawn is tried again at the next step with a new kind draw; with four showing it waits until one is gone.
- **No keyboard path** to a tappable, as for petting and the initiatives' ball.
- **A tap in the one tick after the screen got covered pays nothing** and removes nothing (the picture's list is empty at the next frame); a player who tapped the instant a panel opened sees no reaction.
- **Blind spots of the browser run** (no check reads them): the order a picture and the creature are drawn in when they overlap (a thing is placed clear of the creature, so they rarely do), the hop, sparkles and heart after a tap, the Bond level burst after a rustle, the note's fade. The unit tests own the Game side of each.
- **Not tried:** a real phone, browsers other than Chromium, a screen reader reading the ground sentence, a real hidden tab (the clock is gated on the game's own ticks), two devices on one account (nothing about a visit is saved or shared; only the pay of a tap is).

## Rhythm Grove, A4.1 (2026-11-26)

- **No latency setting.** A phone's touch and the screen's frame each add a few tens of milliseconds, and a Bluetooth headphone more, but this game has no sound and no setting to shift the notes. The windows (Perfect 80 ms, Good 160 ms) were not tuned against a real device. Not tried on a phone.
- **The band lines come from a model, not people.** Silver 75 and Gold 93, 89 and 85 percent are written from a stand-in player (`tests/rhythmBot.ts`: a normal draw of the timing error, a spread of 55, 65 and 75 ms for kid, young and adult), which reaches Gold in 21.1, 25.9 and 22.1 percent of its runs (measured by `rhythm-bands.ts`, seeded, reproduced 2026-11-26). A real player's spread can be larger or smaller; the lines are in `rhythmTuning.rows` in `data/rhythm.ts`, a starting value like the rest of the tuning.
- **A steady tapper's best is 67.5 percent** (the adult Land song at its worst interval, measured by `rhythm-bands.ts`; the test sweeps 40 to 700 ms every 10 ms at eight phases and asserts only that none reaches 75), so the Silver line of 75 is out of the reach of tapping at a beat unrelated to the song. A tapper who found a beat that fits one song's pattern is not in the sweep.
- **A slow phone sees a long session.** The engine counts at most 100 ms a frame (as Bug Catch's), so under 10 frames a second the 75 second song takes 750 / fps seconds: 112 s at 6.7 fps, 125 s at 6.
- **At the closest pairs the notes' pictures touch on a small track.** The pictures are 40 CSS pixels and a note travels 0.74 of the track's side in 1,600 ms. Computed from that (not measured): the closest adult pair on Sky (277.8 ms apart) touches when the track is under about 311 px across, and the closest adult pair on Land (312.5 ms) under about 277 px. In the contact sheet (`play-sky` at 320x568@2, looked at 2026-11-27) two notes' pictures do touch. The windows of those pairs overlap too (a gap under 320 ms), so a tap in both goes to the closer note.
- **Two taps cannot hit one note, and a late tap is a stray.** A judged tap settles its note. A second tap on the same beat finds no unsettled note near it and costs 30. Recorded so a player who double taps is not a surprise.
- **A run with no note hit pays nothing**, not even Discipline: a deviation from the spec (decisions.md, A4.1).
- **The only keyboard path is the focused pad.** Enter on it was tried (`rg-a11y`: a Perfect); Space was not tried, and no other key is bound.
- **Blind spots of the browser run** (no check reads them): the colours of the notes, the track and the face (no check reads a pixel), and the order the pictures are drawn in when two overlap. The contact sheet shows them.
- **The hidden-page check sends the event by hand.** Headless Chromium may not report the page hidden, so `rg-hidden` dispatches `visibilitychange` itself after setting the state. A real hidden tab was not tried.
- **Not tried:** a real phone, headphone latency, browsers other than Chromium, a screen reader reading the pad and the dialog, two devices on one account (a session is not saved or shared, only its pay).

## The real clock and the dev clock offset (2026-11-27)

- **While a dev offset is set, the Growth Forecast's clock times ("until 3:00 pm", "by Sat 3:00 pm", the mistake log) and the day words ("today", "tomorrow") are on the sped-up game clock**, not the real one, and so are the training sessions counted for a day. `forecast()` takes no save, so it has no offset to take off. Only dev mode sets an offset. Accepted until the owner says the forecast should show real times too (the change: pass the offset to `forecast` and take it off in `when` and `dayText`).
- **The Dev panel's event log times are game time** too.
- **The offset is saved, and the cloud save uploads the whole save**, so an offset set on one device may reach another device that signs in to the same profile (not checked against the server's validation). Before this change that showed as a wrong header clock and a wrong bedtime on the other device; now only the forecast, the day counts and the log carry it. `resetAll` keeps the offset on purpose (its `nowMs` is game time).
- **A dev skip-ahead no longer gives the skipped hours their own nights.** The creature is awake, or asleep, for the whole skip as the real clock has it when you press the button. A skip of 12 hours at a real 2 pm is lived awake (it ends awake, with the stats decayed at the awake rate); one at a real 9 pm is lived asleep and never wakes at the skipped 7 am. Before the change it ran the game's own hours, so it slept the skipped night. The same goes for a sped-up tick: all of its minutes read the real now. Written in decisions.md.
- **A sped-up tick after a long pause reads the real now for every minute of its catch-up** (dev mode with a speed above 1 left on while the page sits in the background; its timers are throttled, not tried): a real night inside the pause is not lived, and the creature is awake or asleep for all of it as the real clock has it when the page comes back. At speed 1 the catch-up is exact. Accepted; decisions.md has the fix (map each minute to its own real moment) and why it was not built.
- **A skip that starts with no sleep state can fall asleep in its first minute** (a real 9 pm start: "Fell asleep for the night" is logged one minute in).
- **Not tried:** a real phone, the cloud sync of an offset, the light in the habitat, the arena and the Shop preview, and a long multiplier run across a real bedtime in a browser (the `Game` tests step across it under fake timers).

## Stack & Balance, A4.2 (2026-11-27)

- **The band lines come from a model, not people.** Silver 1000, 1000 and 800 and Gold 1460, 1620 and 1660 (kid, young, adult) are written from a stand-in player (`tests/stackBot.ts`: a normal draw of the timing error with a spread of 55, 65 and 75 ms, a drop at a random moment 3 percent of the time), which reaches Gold in 23.6, 22.6 and 24.4 percent of its runs and Silver in 99.9, 97.4 and 93.6 percent (`tools/verify/stack-bands.ts`, seeded, run 2026-11-27). A real player's spread can be larger or smaller; the lines are in `stackTuning.rows` in `data/stack.ts`, starting values like the rest of the tuning.
- **On adult, 15.0 percent of the stand-in's runs end in a topple** (0.5 percent kid, 4.5 young). The second bad drop ends the run and the standing seconds stop counting, so on adult a run with a bad habit ends early. A starting value; the number comes from the model.
- **A player who drops once and waits scores a Bronze** (385, 390 and 390 at best, from the standing seconds), as one catch in Bug Catch or one note in Rhythm Grove is a Bronze. The best steady tapper scores 35 (the model: `stack-bands.ts` and a test that sweeps a drop every 40 to 700 ms at 20 phases each, which asserts under Silver and under 100).
- **A tap inside the 400 ms gap after a drop does nothing and says nothing.** It costs no points and counts for nothing, and the moving block is hidden until the next block has come, so a tap that comes a little early after a drop is lost without a word. The same gap is what stops a stack of Perfects inside one window.
- **A narrow block is hard to land.** The Perfect window is capped at half the narrower of the two blocks, and with both blocks at the 20 unit minimum only a Perfect holds (within 10 units): there is no Good at that width, and a miss is a bad drop.
- **After a streak a block can hang out past the one below.** A Perfect keeps the coming block's width and snaps it to the top block's centre, so a block that grew by 30 overhangs by 15 on each side. By design (a picture of the streak's reward); the stack's own balance is not simulated.
- **A block could in principle be drawn past the field's edge; none was.** Blocks stay inside the field unless a Perfect's wider block is centred near a wall. 12,000 stand-in runs (4,000 a stage) and 60,000 runs of a player who aimed left of the top block's centre on purpose (20,000 a stage, scratch-only: `a42/edge/edge2.ts`) put no block past the field; the nearest any left edge came was 80 units from the wall (kid 110). That is a search, not a proof. The field clips whatever sticks out (`overflow: hidden`).
- **Go and Done stay on the screen, which covers a line at 320 x 568.** `.train .btn.wide` is sticky at the bottom of the scrolling panel. On the Stack start card at 320 x 568 the reward line ("Strength: full reward, 1 of 3 today") sits half under the button's halo at first sight and scrolls clear (seen on the contact sheet, `pick-stack` and `pick-spent`, 2026-11-27; at 360 x 640 and on its side the card fits whole). The button is the same for Bug Catch and Rhythm Grove.
- **The bundle's room is nearly used.** The counted build is 596.68 kB against `chunkSizeWarningLimit` 600 (3.32 kB left; A4.1's build was 590.42). A fourth big feature needs a code split or a raised limit (a decision for the owner).
- **A slow phone sees a long session.** The engine counts at most 100 ms a frame, so under 10 frames a second the 75 second run takes 750 / fps seconds (computed, not measured: 112 s at 6.7 fps). A drop is judged at the engine's own clock, which moves in 10 ms steps and can be up to a frame and a step behind the tap: about 6 to 10 units of the adult block's travel at 60 frames a second (computed: 0.36 units a millisecond, 16.7 ms for a frame, under 10 ms of carry).
- **The hidden-page check sends the event by hand** when Chromium does not report the page hidden (`sb-hidden`, as `rg-hidden`). A real hidden tab was not tried.
- **Blind spots of the browser run** (no check reads them): the colours of the blocks, the field and the words, the base block's colour against the stack's, and the order things are drawn in. The contact sheet shows them.
- **The only keyboard path is the focused pad.** Enter on it was tried (`sb-a11y`: a Perfect); Space was not, and no other key is bound.
- **Hand-built fixtures in the pay tests are not reachable by play.** `finished(...)` in `tests/stack-game.test.ts` writes counts to land on a band line (the Gold fixture has more block points than 29 Perfects and 4 Goods can score, even in one streak). `payStack` reads only the score and the counts, so this is a fair input; the one fixture that was impossible (a run with no block and 30 seconds of standing) was removed during the build.
- **Not tried:** a real phone, touch latency, browsers other than Chromium, a screen reader on the pad and the dialog, two devices on one account (a session is not saved or shared, only its pay).

## Timed combat, A4.3 (2026-11-28)

- **The ring is drawn a little after the graded moment.** The grade counts from the `performance.now()` read when the pad opens; the ring's CSS animation starts one render and a frame later, so it seems to meet the circle some tens of milliseconds after the instant that is graded. Not measured. A player who taps when the ring seems to meet the circle is graded a few tens of milliseconds late, which cannot move a tap out of the 80 ms Perfect window unless the delay is longer than that.
- **The acceptance gate is missed in 10 of the 45 boss cells.** The spec says no fight outcome is 0 or 100 percent across training levels and play qualities; ten cells have no win in 2000 fights: untrained (0 points) passive play in all three forms, untrained good and perfect play in two of them (Gravelhorn and Murkfang), and passive play at 10 points in all three. The three bands and the pair and barely-beats tests pass. This is the plan's own reading and the build did not relax it; the pull request asks (progress.md has the numbers).
- **A Kid Mode Run button is 42 px wide at 320.** The Kid fight row's last column is 0.6fr; the timed row uses 0.7fr (44 px). Not changed: Kid Mode is held byte for byte by the golden record, and the Kid screen was not part of this slice.
- **A pad left alone plays a Normal round.** By design (a player who looks away loses the grade, not the round), but a tap that comes in the last 40 ms after the Good window ends still finds the pad open and is graded Normal.
- **The drawn burst of a parried blow is not asserted.** `drawStrikes` skips the burst for a parried blow; no unit test reads canvas pixels and the screen runner cannot hold a 100 ms flash still. It was looked at on the contact sheet only.
- **The numbers rows' `flex-wrap: wrap` is untested.** Nobody applied its removal in a browser (not tried). By the CSS rules the spans would shrink to one word each and wrap inside, so `cb-layout` (which looks for overflow past the window and clipped text) could not fail on it, though the row's height would change. The rows' fit is measured at nine sizes and the wrap is not mutated.
- **Pre-existing, not from this slice:** `mutate-board-ui.py` has one displaced mutant, `room-picture-in-the-list` (its `old` text in `ShopPanel.tsx` is gone; `--check-targets` says 37 of 38 OK, as on `main`).
- **Not tried:** a real phone, touch latency on a real screen, a screen reader on the pad, browsers other than Chromium, a real hidden tab during a pad.

## Book recipes and the Perfect star, A4.4 (2026-11-28)

- **A cloud sync overwrites the star lists.** `save.perfect` travels in the whole save like the Book and the completed lives (no list in the save is merged): a device that played offline and saves after the one in use replaces the whole save, stars included, and the loser goes to the backups. An idle device that changed nothing does not push (read from `src/sync/sync.ts`, not tried). Merging the three lists is a cloud-save change of its own.
- **An older build drops a life's `perfect`.** Its `migrateSave` passes the top-level `perfect` and a creature's `pastMistakes` and `perfect` through, as it does `bond` and `training`, but its `retired` filter rebuilds each record from three fields, so a life's star is gone on its next save (read from the code, not tried: no older build is run).
- **A creature made before this build, or hatched or evolved past its baby stage in the dev panel, can never earn the star.** There is no record of its earlier stages (`lifeMistakes` is null), by design: a young that made three mistakes as a baby must not get a star. The Forecast says nothing to it.
- **The loader keeps any real form id in `save.perfect`,** the baby and the special among them, once each; the Book counts a star only for an id that is also in `save.book`, and `perfect.ts` never awards one to either. A save edited by hand can therefore hold ids the game would not have written.
- **A cell's and a card's DOM ids hold the form id** (`book-cell-<form>`, `book-card-<form>`), which is the creature's lowercase name, so an unraised creature's name is in the page's markup, though never in its text or in any `aria-label`. Nobody sees it without the developer tools. Index-based ids would hide it; not changed.
- **Not mutated, and why:** the dark shape of an unraised creature's card (its picture is drawn, no check reads pixels), the `data-open` ring on a cell, and the focus ring. They were looked at on the contact sheet only. The "Done" pill's `0.75rem` is under the `0.8rem` floor that a comment in `app.css` names (the file already has `0.7rem` and `0.75rem` rules), and its tint writes `rgba(103, 216, 138, ...)` out instead of using `--good`, as two rules did before this slice.
- **The Kid Mode comparison visits the Book since 2026-12-10, but not every state of it.** `kid-compare.mjs` dumps the room, its Feed tray, the habitat, the arena and the open Creature Book (the panel over the room, every Kid save, an egg's too: 78 pages in all) at pixel ratio 1 and 2. It does not visit a Book card that is open, a scrolled Book, a fight in progress, Settings or Developer mode, so its 0 differences says nothing about those. Before this the Kid Book was held by each slice's own checks: `kid-markup` and a CSS diff (158 lines added, 0 removed, 19 new selectors) in A4.4, `card-kid` and the CSS in A4.5, `book-kid` and `fit-book` in A5 (the older notes in progress.md say the compare does not visit the Book, and the A4.5 and A5 bullets below say it did not when they were written).
- **A Book cell's face overhangs its cell by 2.25 px on each side at 320 wide, in Kid Mode too.** The face is `rows * 1.5` px (72 px for the largest drawings) and a quarter-width cell at 320 is 67.5 px; the 6 px gap holds it. It is a baseline from `main`, so `layout-cells` allows 2.5 px at 320 wide and 0.5 px in wider windows, and asks that every face is in the middle of its cell. Whether it shows on screen was not looked at on its own; it is measured, and it is the same on `main`.
- **No check queries the recipe card's face slot.** The card's `.book-card-face` is 72 px wide like the completed lives' `.book-life-face`, but the retire check `face-slot` reads only the second and `layout-cards` asks only that the card's elements are inside the window and its text inside its boxes. A later edit that narrows the card's slot alone would pass.
- **Not tried:** a real phone, a screen reader on the card and the star, browsers other than Chromium.

## Legacy, A4.5 (2026-11-28)

- **A gold gift can look like a yellow ancestor's colour.** A Perfect Honeyfuzz life gives gold `#f2c14e` and an ordinary one gives Honeyfuzz's `#f0b838`; on the creature the two are close (the swatch, the star and the words on the card tell them apart). No shimmer was built (decisions.md, A4.5, not built).
- **The colour of a form is a rule, not a choice.** `formColour` is the most common interior colour of the form's first drawing, so a pale or grey form gives a pale or silvery gift, and every life of one form gives the same colour. A completed life of a form this version does not know (a save from a newer build) offers a colour that shows nothing: its swatch is the panel colour and the creature stays plain (the browser check `book-lines` reads this row).
- **`docs/art-direction.md` rule 5 ("`K` is the outline on every form") is not true of the kid Pebblin**, whose outline is the body letter `O`. A kid's or young's outline therefore shifts with the colour and an adult's `K` outline stays dark. The rule was not edited here.
- **The card scrolls inside itself on a small window.** The card is the window's height at most. Measured by `fit-card` in the counted run of 2026-11-28 (the card with three gifts to pick, and the gold card in brackets; `run-legacy.sh --only fit-card` prints them again): 32 px (68) taller than the window at 320 x 568, 180 px (198) at 740 x 360 and 150 px (168) at 844 x 390, none at 360 x 640 and 390 x 844, at both pixel ratios where both ran. At 320 x 568 the "No gift" button is below the fold until the card is scrolled; "Decide later" is above it. The page behind does not move (a real touch drag; `gift-touch`).
- **Two redundant guards keep the page still behind the card** (`body:has(.gift) { overflow: hidden }` and `.gift { touch-action: none }`; the card itself pans up and down only and does not chain). Each alone is enough, so the runner lists each removed alone as an EQUIVALENT mutant and removes both together as a counted one. A later edit that drops one is safe, and one that drops both is caught by `gift-touch`.
- **Whole-save, newest wins in the cloud, no merge.** A gift chosen on one device can be undone by a save from another device that wins, and an open card disappears when a newer save replaces the game (the star lists work the same way, owner-accepted). Two real devices were not tried; the sync code was read (`sync.ts:206-210`: a clock-only save is not pushed).
- **The focus is not given back when the card closes.** "Decide later" and "No gift" remove the card and the focus falls to the page (a reviewer's finding; not built, decisions.md): the card shows by itself after a hatch, or after a Book button that has just closed, so there is usually nothing to give it back to.
- **A meal on the plate ends without waking the screens** (`view.snack`, as before this slice). The card waits for a meal (`cardBlocked`), but a meal and the card cannot overlap in practice (a creature eats only after the card has been dealt with or put off).
- **The upper bound of `best.points` is not pinned by a test** (the loader keeps a positive whole number; a record cannot grow it, since a life's trained points are capped by stage).
- **What the checks do not see:** a creature that evolves in its sleep with the card waiting (a unit test only, `tests/gift-game.test.ts`; no browser step reaches it); the arena's fight picture and the hatch and evolve scenes wearing the colour (they need a running fight or scene state no check sets up; the unit grep guard holds that every picture call passes a colour and the keys carry it); the happy hop after a gift (the checks read the pictures 700 ms and again 2.2 s after the card, because the first read lands inside the 0.8 s hop and two mutants of the picture cache survived it); App telling the game that a panel is open (with a panel up the App hides the card itself); the picture on each gift row (swatch or icon). The Kid Mode compare with `main` did not visit the Book when this was written (it has since 2026-12-10: see the A4.4 bullet on the comparison), so Kid's Book was held by the check `card-kid` (its words and elements equal those of the same save with every gift field removed) and the CSS (every new rule sits on a class only Adult markup carries).
- **The arena's idle picture is checked only straight after the gift.** Every screen shares one picture cache, and once the room or the habitat has drawn the coloured idle picture under a key (the habitat uses the same key shape as the arena), the arena's own picture for that key is never shown (the counted mutant `arena-picture-is-plain` survived a run that read the arena about 2 s after the gift: 0.7 s wait, the room, then 0.7 s each on the habitat and the arena). `screens` now opens the arena about 0.3 s after passing the colour on (the click, then a 250 ms wait; the time is not stamped), inside the 0.8 s happy hop, while the room has drawn no coloured idle picture and the habitat is not open; the arena's blink frame (`closed:0`, 0.16 s in every 3.4 s) is not forced and may be hidden the same way.
- **The unit runner's per-mutant run uses only the named test file.** A mutant that another file's test would catch is still reported as survived unless that file is named (`also=`); the three `sceneDue`/`noteScene` mutants name `tests/gift-game.test.ts`.
- **Not tried:** a real phone, a screen reader on the card, browsers other than Chromium, two real devices.

## Secret adults, A5 (2026-12-02)

- **An older build that opens a save whose creature is a secret throws.** `getForm` throws "Unknown creature form" on an id it does not know (`src/data/forms/index.ts:18-21`), so a tab still running the build from before this slice cannot load a secret's save; and an older build that loads and saves a cloud save drops the secret id from `perfect` (the Perfect star). Not tried on a device. Every earlier new form (Dustpuff, the colour gift) has the same limit; the app updates when its tabs are closed (no `clientsClaim`), and a version gate would make the old build discard the save (plan decision 11).
- **A passive device can undo shell minutes.** The minutes are in the saved game (`counters.fieldMinutes`) and travel with the whole save, which the newest save wins. A device left open and idle only moves its clock forward, and a save that only does that is not pushed (`src/sync/sync.ts:207-208`), but the first real save made on it (a feeding, say) carries its old, lower minutes and can replace the phone's. Two real devices were not tried; a unit test shows that a copy left at home earns none, and nothing runs a real sync of two saves.
- **A full Book of 65 reads 95 percent.** The Book counts 68 now and the percent is a floor (65 of 68 is 95.6). The line "65 of 68 creatures raised" is by design (plan decision 5).
- **A gift colour paints the three tokens too.** The colour swap covers every letter except the face letters, so in Honeyfuzz yellow or Murkfang teal the shell, the feather and the leaf take the body's hue and are no longer told apart by colour (looked at on the contact sheet, `a5/verify/sheet/sheet-looks.png`, scratch-only; no check reads it). A secret with no gift keeps its own token colours (the gold Perfect variant is a tint too, so its tokens change as well).
- **The dev panel's shell-minute inputs for an odd young were typechecked and never run in a browser** (`src/ui/DevTree.tsx`).
- **Mossmantle's gift colour is its cream stalk, not its green cap.** The rule is "the commonest colour inside the first drawing" (`formColour`): 392 stalk pixels against 329 cap pixels. The test pins the literal (`tests/secret.test.ts`).
- **The Kid Mode compare with `main` did not visit the Book when this was written** (it has since 2026-12-10: see the A4.4 bullet on the comparison), so the Kid Secret page was held by the browser checks `book-kid` and `fit-book`, not by the compare.
- **A creature saved with no `counters.fieldMinutes` key at all would throw in `fieldCells`.** No build wrote that shape (`makeCreature` and every evolve set it) and `migrateSave` reads no counter; the same was true for a baby before this slice, so it is not new.
- **Bundle: 636.71 kB of the 650 kB limit** (`vite.config.ts` `chunkSizeWarningLimit`), 13.29 kB left; `origin/main` (8c23c1e) builds to 618.83 kB, so this slice added 17.88 kB. Measured from the build of 2026-12-02 on this tree; `src` has not changed since.
- **Not tried:** a real phone, a screen reader on the Secret page or the Forecast shell rows, browsers other than Chromium, two real devices.

## Sound pass, S1 (2026-12-09)

- **Not tried:** a real phone (loudness, clicks on a speaker, Bluetooth delay), the iOS ringer switch (it may silence Web Audio), Android Chrome's autoplay rule on a real phone, browsers other than Chromium, a real hidden tab's timer throttling (the checks fake a hide by overriding `document.visibilityState` and sending `visibilitychange`), and whether a real `AudioContext` whose `resume()` is refused behaves like the test's fake.
- **`poke` is quiet.** In headless Chromium the browser's compressor adds make-up gain, which lifts the longer cues and leaves a single short blip behind: poke measures a peak of about 0.083 (measured on the first sheet; scratch-only) against 0.18 to 0.30 for the other cues. Whether that is right on a phone is the owner's to judge with the dev list; the number to change is `cues.poke.peak` in `data/sounds.ts`.
- **The first cue of a session can be dropped.** The context is made on the first touch and resumed asynchronously; a cue asked before it runs is dropped (`play` returns false), not queued. The checks wait for "running" or take a baseline after the first touch.
- **A catch-up is silent for two reasons, and a browser check sees only the first.** A page load's catch-up runs before any touch, so no context exists to play it; a scene that a catch-up started sounds when the picture plays it only if a touch has happened. A `Game` made after a touch (a tap on the profile Picker, `src/main.tsx` `onPick`; a synced save goes through `replaceSave`) is silent because its first look is taken after its catch-up (`heard` is null during the constructor's tick, `src/ui/game.ts`) and because of the game-time gate; the unit tests and the unit mutant `first-listen-voices` hold that, and no browser check opens the Picker (not tried).
- **The real-time part of the quiet rule lives in `tick()`.** An action that runs before the return tick fires could voice a call raised while the page was away; browsers send `visibilitychange` first, which runs the tick. Not widened: a test in `listen()` would also silence the lights button's own sound (it comes from the clock) after any 5 second stall.
- **Two tabs each play their own sounds** (each page has its own engine and its own ticks); not tested.
- **A change of call kind is voiced once, with no cooldown** (a new kind is a new need).
- **The Sound fieldset shows in a browser with no `AudioContext`** (the engine object exists; the switch and the dev list work and make no sound; the `safe-load` check covers it).
- **A pet repeats every 0.8 s while held** (the first at 450 ms), and each repeat is the same short cue.
- **The step bound of the offline check has a blind spot:** it is `1.3 x 2 pi x (highest pitch) x (measured peak) / 44,100`, so a click smaller than about a fifth of the peak at a wave's crest (0.19 x peak for a top note of C6, a young tickle's; 0.39 x peak for C7, a baby tickle's; evolve's G6 gives 0.29) is not seen; the first and last samples are checked separately (under 0.01).
- **`attack-zero` is caught by the engine unit test, not by the offline render** (a sine starts at zero without an attack).
- **A tap on the creature once it lies in its bed is not tested:** a sleeping creature walks to the bed at 20 game pixels a second and the bed is out of view. `touch-asleep` touches it within 1.4 s of the page's start (`WALK_BUDGET_MS`), while it still stands in the living room, and fails (as "too slow") when the page is more than 1,400 ms old at the touch, because the page's clock runs on in real time. The page's age counts the load of the page as well as the walk, so a slow machine can fail it on a correct build (the guard can only fail a run, never excuse one); the press is not asserted to land on the creature, so a miss inside the 1.4 s still passes with no cue.
- **Bundle: 643.69 kB of the 650 kB limit** (`vite.config.ts` `chunkSizeWarningLimit`), 6.31 kB left; `origin/main` (cb4702c) builds to 636.71 kB, so S1 added 6.98 kB, 0.98 kB over its 6 kB budget. Both builds were made on 2026-12-09 and 2026-12-10 from these trees (`src` unchanged since b5b4d6d), with no warning line in either build output. If S2 costs as much as S1 it will go over the limit: it will need a lazy chunk or a raised limit.
- **Tests: 2,883 in 72 files pass; the output has 4 SQLite `ExperimentalWarning` notices** (the known baseline; main's test output was not re-read in this session).
- **The Kid compare does not visit Settings,** so the Sound fieldset is covered only by the `settings-fit` check (and the unit tests for its words).

## Sound pass, S2 (2026-12-10)

- **Not tried:** how any S2 cue sounds on a phone speaker, whether the sound trails the picture by a device's output delay (there is no latency setting), a real fight on a phone, iOS, browsers other than Chromium, a real hidden tab. What the cues sound like is the owner's to judge with the dev list (Settings, seven taps on the version): `miss` is deliberately the quietest cue, and every "my picks" item of the plan's 16.9 stands until it is changed after listening.
- **A panel opened over a round keeps sounding.** The Stage frame runs under the panels (Settings, Shop, Book), so a round's blows and its end phrase play on behind one. Accepted; not gated.
- **Leaving a fight cuts its sounds.** Running away, or tapping the result card (in a timed fight only after its 600 ms guard), stops the rest of the round. The result card is on the screen from the start of the last round (`ArenaBar.tsx` shows it as soon as the battle is over), so a tap before the end phrase (in a timed fight, after the result card's 600 ms guard) cuts the remaining blows and the phrase. Accepted.
- **Two guards in one round play one `guard`.** Both creatures guard at 0 s and the engine drops the same cue inside 70 ms (S1's rule, per id). The same holds for two bugs caught at the same moment. Accepted.
- **A training run started in Adult Mode keeps all its cues, band phrase included, when Adult Mode is switched off during it,** because its screen goes on and its pay is made. (The pad of a timed fight is the other case: its cue goes silent when Adult Mode is switched off during the fight, and the blows still sound.)
- **After a stall the sound lags the frame by up to 0.25 s.** A moment found later than that is skipped; the picture draws a late blow's burst by its age, so the two are late together. The engine adds its own 10 ms.
- **A Bond level paid by a training result or a Bug Catch burst is silent** (its card says it); only a sparkle burst has `level-up`.
- **The step check cannot see a click in the middle of a square cue.** The offline check's step bound is `1.3 x 2 pi x highest pitch x measured peak / 44,100`; a square wave has a jump at every half period, so for a cue with a square note the runner doubles the bound (`2.1 x peak`, `tools/verify/sound-expect.mjs` `stepBound`), which is 0.34 to 0.37 for the three square cues (measured peaks 0.16 to 0.18). Their measured steps are 0.19 to 0.22, and the sine formula would give them 0.017 to 0.034 and fail all three (computed from the contact sheet's output of 2026-12-10, scratch-only). A click inside a square cue is therefore not told from its edges; the first and last sample checks (under 0.01) still apply.
- **The expected arena cues come from a generator, not literals.** `gen-saves-sound.ts` plays the fight with the game's own `startFight` and `playRound` and writes each round's events and cue times; a bug in the battle rules would change both the page and the expectation. The mapping from an event to a cue is held by the literals of `tests/sound-arena.test.ts`.
- **Not tried:** the `level-up` of a rustle's burst (it goes through the same `levelBurst` as the toss and the pet, which `extras-init` reaches), the lack of a `hop` on a sparkle tap, and a paused Rhythm Grove field (reachable only by keyboard) staying silent. No test or check reaches these three, and the screen mutation list has no mutant for them.
- **The Kid compare does not see sound,** and S2's Kid-visible changes are the arena's cues and the job-start and fight-start `hop`s.
- **Bundle: 647.35 kB of the 650 kB limit** (`vite.config.ts` `chunkSizeWarningLimit`), 2.65 kB left; `origin/main` (4f9e7a0) builds to 643.69 kB, so S2 added 3.66 kB (gzipped 144.90 against 143.89 kB). Both builds were made on 2026-12-10 (S2's from commit 80c0813, with `src` unchanged since d1db583, whose only `src` change was a comment), with no warning line in either build output. The next slice that adds code to the main chunk is likely to go over the limit: it will need a lazy chunk or a raised limit, which is the owner's call.

## PIN lock (profiles slice 2, 2026-12-10)

- **The lock has holes by design** (docs/profiles-plan.md section 3 decisions 4 and 5 and 11.2 item 6e): a grown-up profile with no PIN opens for anyone, a kid
  there can set a first PIN and lock the grown-up out, nothing locks again while the game stays open, and the PIN is a screen lock (the server never
  checks it, and anyone holding a device's storage can try all 10,000 PINs offline). The owner's list in section 11.5 has each one.
- **No focus trap, and the page behind the pad is not inert.** Focus goes back to the pad when a wait starts or ends (`PinPad.tsx:61`), but Tab can leave
  the pad for the page behind it. No check reads it.
- **The last key pressed stays lit.** The pad's keys are `.btn`, and the global `.btn:hover` (`app.css:215`) sets a background, so a key under a pointer that
  has not moved stays highlighted. Seen on the contact sheet; not fixed on purpose.
- **The picker does not refresh the list when it opens** (decision 5 asked for it; slice 1 never built it). The list is read at start, when the page
  comes back to the front and when the start pad opens, so a PIN set on another device can be missed until then.
- **A hung hash check leaves the pad on "checking"** (no timeout, plan 11.2 item 11), and **a right entry can wipe a wait that another window set while this
  one was hashing.** Both accepted.
- **The shake and the pulse of the dots are not checked.** The browser script reads `data-shaking`, not the movement.
- **Escape on a pad that has a Cancel is not checked.** `pad-keys` presses Escape on the single player's pad (no Cancel), where a way past the lock would be
  at stake; a build whose Escape cancelled a start pad with a Cancel would pass, and gains nothing the Cancel key does not already give.
- **A signed in device with no list is not a browser case.** The Lock part's guard has three overlapping tests (signed out, no list, no open profile), so no single
  one can be mutated to a fault the browser can see (`lock-part-signed-out` mutates one alone and is argued equivalent); the browser checks the signed out and the kid cases.
- **Two older tools do not compare `tsconfig.json`** (the JSX settings come from it): `BUILD_INPUTS` of `tools/verify/mutate-secret-ui.py` and `require_dist` in
  `tools/verify/lib.sh`. The PIN runner (`mutate-pins-ui.py`) does. Not fixed: those belong to merged slices.
- **Two unexplained reads of `fit-pad` on 2026-12-10, open.** One full run of the browser script failed `fit-pad@740x360@2` and `fit-pad@844x390@2` with click timeouts
  ("performing click action", 5,000 ms); a rerun of those two windows then passed 2 of 2 (observed live; the saved `pins-shake2.txt` has the summary only and names no window); another read "the game behind the pad is 373 wide in a 360 window" once at 360x640@2. Neither came back
  in later runs (three reruns of that window, observed live, outputs not saved, and a full run of 28 of 28, `pins-shake4-full.txt`, which has `PASS fit-pad@360x640@2`; and the counted run of 2026-12-10, 28 of 28, with `PASS` at 360x640@2, 740x360@2 and 844x390@2, output scratch-only). The causes are **not established**. Closing each check's windows when it ends and waiting for
  the width to settle were changes made for them, not proven fixes; a failing read now names the elements past the window. The game behind the Settings pad is read by `scrollWidth` against the window's width (a scan of element rects runs only to name what reaches past it); the Settings panel's rect is not compared with the page behind it (accepted, review 2B-18).
- **The PIN write ran on wrangler's local D1 only.** The live database's `pin_hash` column and the `changes` count of the update are the owner's live check
  (`SELECT pin_hash FROM profiles;` in the D1 Console, plan 11.5).

## Soft Mode (2026-12-11)

- **The lock has the same holes as the rest of Settings.** A kid profile asks for an adult's PIN to open Settings when an adult has one set (browser check `gate`: a wrong PIN keeps Settings shut and the right one opens them). With no adult PIN set, a child can flip the switch; no check reads that case (docs/profiles-plan.md section 11.2 item 6e).
- **Flipping the switch while the card is up swaps the picture and the words at once, both ways, and the saved death is untouched** (browser check `flip-card`). Deliberate: the switch changes how a state is shown.
- **Not softened, on purpose:** tusks (Brinetusk, Tuskmole, Rustgill), horns (Gravelhorn), spikes (Spinewad, Murkfang's fins) and bat wings (Ashwing, Sootsnarl). A smiling face makes them features. The owner may name a form to redraw; that is its own art step.
- **Find with Soft Mode off still goes to the job's bubble for a creature that died on a job** (the job stays in the save), so the grave is out of view. That is today's behaviour; with it on, Find goes to the bed first (`Stage.tsx` `targetBox`; checks `dead-job`, mutants `find-soft-dead-after-job`, `find-soft-taken-when-off`, `find-at-grave`).
- **The old grave tiles stay reserved.** `MEMORIAL` (`src/data/home.ts`) is unchanged, so a Soft Mode player cannot put a solid piece where the tombstone would stand, and nobody sees why.
- **A baby or kid looks the same soft or not** (no brows, the same mouth, no own mouths: `tests/soft.test.ts`), so the soft face only shows from the young stage up.
- **Not read by any check or mutant:** the evolve scene's second picture (the new form fading in under a white tint, so its colours are not exact: `redraw-evolve` reads the old form only, and the unit scan sees only that the file mentions `softKey(`); the pose offset line for a creature that fell asleep (`dead || softDead ? 0 : off.dy`, `scene.ts`; the checks' creature stands still when it runs out of care, so the offset is 0 either way); the Book's layout with Soft Mode off (`book-fit` runs with it on, where the nicknames are).
- **Kid compare visits no creature that ran out of care** (`kid-compare.mjs` stops at a save that is not an egg or alive), so the grave scene with Soft Mode off is not compared with `main` pixel for pixel; the `dead-off`, `dead-sick`, `dead-hat` and `flip-card` checks of `soft-browser.mjs` read its colours and words.
- **The picker's tile of a creature that ran out of care, with Soft Mode off, shows its open eyes** (it never drew the grave or the grey; today's face). The tile of one that fell asleep, with it on, has its eyes shut (`picker-asleep`).
- **Kid compare has no picker page** (`grep -c -i -E "picker|who-tile" tools/verify/kid-compare.mjs` prints 0), so no gate compares the picker with `main`; `picker-asleep` reads four tiles and `redraw-picker` two. `pins-browser.mjs` and `pins-sheet.mjs` find the tiles by name and tap them (grep for `naturalWidth`, `getImageData`, `toDataURL` and `.src` finds nothing in either).
- **Not checked:** a real phone, a screen reader beyond the picture's label and the card, browsers other than Chromium.
- **`mutate-retire-ui.py` makes no saved games** (`grep gen-saves` in it finds nothing): its checker `retire-browser.mjs` reads `$VERIFY_OUT/saves/<scenario>-<mode>.json` (line 333), which `./gen-saves.sh` writes. Run that first into the same `VERIFY_OUT`, or the baseline stops: a run into an empty directory (reproduced 2026-12-11) printed "SUMMARY 42 checks, 42 failed", each failure an ENOENT on one of those files. A run after `gen-saves.sh` passed (step 7).
- **A check that counts the pixels of a creature drawn live reads it once and can land on a blink** (0.16 s, `BLINK` in `src/art/idle.ts`, no iris). `soft-browser.mjs` reads its four live places six times (decisions.md); older checkers that read a live picture once are not changed (the arena's own blink frame is noted above, in the section on the arena's idle picture).

## Befriending plan (2026-12-12)

- **A new open state on `Game` has seven places that must agree, and the plan reviews found them one at a time:** `setScreen` (`src/ui/game.ts:169`), `fight()` (`:277-281`, which calls `changed()` on every path, a refusal included, so a refusal that must not mark the save returns before it), `startTraining` (`:338`, its "elsewhere" line `:344`), `initiativeBlocked()` (`:409-415`), `startBurst` (`:702`, "elsewhere" `:707`), `changed()` (`:753`, which ends the arena by `formId` and phase and training by `bornAt`) and `replaceSave` (`:790`). List all seven before writing the rules of a new state (a visit, a Decorate mode, a fight). Line numbers are those of `origin/main` bb42876.

## Befriending visitors (2026-12-12, built)

- **An open visit is not saved, and an idle second device is not told about it** (plan decision 14, accepted). A visit adds nothing to the save while it runs (the clock still saves the device's own copy every simulated minute, as it always does), so a device left open on the visit screen cannot beat the device in use; only a finished visit changes the save. A reload forgets an open visit.
- **The end of a visit by a job is a unit test only.** `tests/befriend.test.ts` ends a visit seven ways (`it.each(ends)`: Soft Mode off, a dead creature, an evolved one, another `bornAt`, asleep, on a job, sick) at 0, 1 and 2 hearts. The browser check `visit-ends` ends one by Settings with the switch off, by bedtime, by leaving the Arena, by Leave, by closing the card and by a reload; its comment says a job is not tried there because the Arena's only way to a job is to leave it, which ends the visit anyway (claim read from the comment, not tried).
- **The browser checks force `Math.random`.** The seed of a visit is `Math.random()` (`meetRand` in `src/ui/game.ts`), so `soft-browser.mjs` gives every visit page a `Math.random` that always answers 0.15 (`extra.random`) and reads the visitor, the wish and each offer from literals worked out for that seed. Every other caller in those pages answers 0.15 too (`grep -rn 'Math.random' src`: the initiative draws `rand`, the field visit seed `tapRand`, Bug Catch's seed, the creature's idle motion in `Stage.tsx` and `addSparkles`), so the creature's idle moves in those pages are not the ones a player sees. The visit checks read the visitor's picture (`visitorIn`, six reads), not the player's creature's motion.
- **The Feed tray runs 4 px past the dock at 320 px on `origin/main` too** (five 52 px food buttons in `.tray`'s `1fr` columns: 292 px in a 288 px box, the baseline `FOOD_ROW_OVERFLOW = { 320: 4 }` in `tools/verify/dishes-browser.mjs`, read off `origin/main` 2f4bc0b on 2026-11-24 with a scratch probe; `visit-fit` measured the same 4 px for the visit's tray). It is not changed here: only the visit's tray has the `.tray.offer` rule. Not tried: the Feed tray at 320 with the shared rule fixed.
- **The wish bubble is drawn on the arena picture, so the wanted food is in the status line for a screen reader** (`.pad-status`, `role="status"`). A screen reader was not run: only the label strings and the live region's words are read by `visit-play` and `visit-keys`.
- **`startMeeting` reads `this.meeting` without `liveMeeting()`**, so a visit whose end rule is already true would answer "open" until the next `changed()`. Not shown reachable: every input of the end rule (the clock, the creature, the switch) moves through a path that calls `changed()` (review 1a, unverified note; not tried by a test).
- **`bookPercent` counts `shownForms(save).size` with Soft Mode on and `save.book.length` with it off, and the Book's count line intersects either with `bookIds()`.** They differ only for an id in `save.book` that this version does not know (`migrateSave` filters `met`, not `book`); the same difference existed with `save.book.length` before this slice.
- **The Book counts a befriended form as found only with Soft Mode on.** Turning the switch off hides every `met` form again (`shownForms` returns `save.book` as a set); the `met` list stays in the save and comes back when the switch is turned on. `met` is not cleared by anything.
- **The forms a visit can meet are the 63 a fight can meet** (`isMeetable`, `src/data/kin.ts`: kid, young and adult, no baby, special or secret forms), so the Book's "of 68 creatures met" cannot reach 68 by visits alone: the baby, the special form and the secret forms are raised or not met.
- **The Kid compare shows Soft-Mode-off pages only.** Its saves come from `gen-saves.ts`, which never sets `softMode` (grep), so a visit, the Visit button and the Book's "met" words are not in its 78 pages; `soft-browser.mjs` covers them. `differences=0` on the counted run means the pages the compare visits did not change.
- **`run-browser.sh` (`retire-browser.mjs`) fails `card-open` in Adult Mode on `origin/main` too (found 2026-12-12; FIXED 2026-12-22 on `post-befriend-followups`, commit d571c44).** The adult Retire card gained a second paragraph in A4.5 (`legacyText.retireGift`, `BookPanel.tsx:218`, commit 9f100b0, 2026-11-28); the checker's expected list (`TXT.cardBody` only) was last edited at A1.4 (fd03dab). `run-browser.sh` on `origin/main` efe34a1 and on `befriend-visitors` both print `252 checks, 6 failed`, the same six ids (adult, three widths, ratios 1 and 2). The checker cuts a failure message at 500 characters, so the extra paragraph is not visible in its output. A fix is one expected list in `retire-browser.mjs` (and a look at `mutate-retire-ui.py`, whose baseline reads the same checker: not tried). **Fixed 2026-12-22 as suggested:** `card-open` now reads `env.mode` and expects `[TXT.cardBody, TXT.gift]` in Adult Mode and `[TXT.cardBody]` in Kid Mode (`TXT.gift` is the text of `legacyText.retireGift("Gravelhorn")`). Counted batch (HEAD d571c44, marker 09:53:09 on 2026-12-22): `run-browser.sh` 252 checks, 0 failed (6 failed before); `mutate-retire-ui.py` baseline 42 checks, 0 failed, and 26 of 26 mutants caught, the two new ones (`gift-line-hidden-from-adults`, `gift-line-shown-to-kids`) by `card-open`. The 500-character cut in `oneLine` stays: a scratch copy cut at 4,000 characters printed the `got` list for both mutants (hidden: expected [body, gift], got [body]; shown to kids: expected [body], got [body, gift]).
- **Not checked:** a real phone, a screen reader, browsers other than Chromium, the visit with the sound on (the cues `eat`, `refuse` and `gift` are read in `tests/sound-sites.test.ts` only).

## Verify tools: Ctrl-C and the run scripts (2026-12-22)

- **In the tool shell job control is on, so `setsid cmd &` forks and `$!` is not the server's PID.** Two `vite preview` servers (4185, 4186) stayed up after a hand run for that reason (diagnosed live, not saved) and were stopped by their listener's process group. Start a hand-run server as one `node` process (`exec node .../vite.js preview ...`), or find the listener with `ss -ltnp`; check `ss -ltn | grep ':41[0-9][0-9]'` after each hand run.
- **A background job of a non-interactive shell shares its parent's process group and starts with SIGINT ignored; `set -m` gives it its own group and the default signals** (seen in a scratch experiment, not saved). A harness that sends "Ctrl-C" to a script starts it with `set -m` and signals the group.
- **Bash runs a script's EXIT trap when the script gets SIGINT or SIGTERM, not SIGKILL, and a trap waits for the foreground child to end** (each seen once live; the experiment file was deleted, not saved).
- **A harness cannot signal during the start-up wait of `python3 -m http.server`:** 4 of 4 attempts on `run-kid.sh` found the server already answering (a 0.05 s poll against a fast start is the reasoned cause, not measured). Use a mutant of the trap line in `run` mode instead.
