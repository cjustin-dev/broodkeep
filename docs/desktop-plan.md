# Desktop layout: side panels on a wide window (plan, version 3, 2026-12-23)

Branch `desktop-plan`, off `origin/main` e55d86d (PR #74, merged). Started on the owner's "its merged. continue" (2026-12-22), which I read as: start the last unbuilt item of Phase 7. Plan only: no game code is touched.
Nothing here is built. A planned value is written "will"; behaviour nobody ran is written "not tried". Every code fact below was read in the code at e55d86d on 2026-12-22 (file and line given).
The picks in section 3 are mine, under the owner's standing orders of 2026-11-25 ("build out the rest") and 2026-11-28 ("a beautiful, engaging game"); the owner can change any of them (section 7).

What the spec says is one line, `CLAUDE.md:260`: Phase 7 ends with "desktop layout tuning (side panels for stats and log instead of a stretched phone screen)". `docs/known-issues.md:34` says "Desktop shows the phone column (480 px max). Real desktop layout is Phase 7 in the plan."
`docs/decisions.md:635` says "the desktop layout is a later slice" and `:645-646` list "the desktop layout" under "Not built, on purpose". There is no design for it: which panels, which "log", which window sizes, which mode.

## 1. Scope

In: on a wide, tall window, Adult Mode shows the stats and the Care Log as side panels beside the unchanged room column. Everything under a wide window stays exactly as it is.
Out (each is a later slice or the owner's call): a bigger room on a big screen, a desktop layout for Kid Mode, a wide layout for the full-screen panels (Settings, Book, Shop, Growth Forecast, Dev), keyboard shortcuts, a window-size setting.

## 2. What is there now (read at e55d86d; the pixel figures are observed live in a scratch run of the current build, not saved in the repo)

- One column. `.app` (`src/ui/app.css:58-66`) is `max-width: 480px`, centred, `display: flex; flex-direction: column`, padding 14 px 16 px. `App.tsx:127` renders `<main class="app">`; its children are the header (and, in Kid Mode, `WhoChip`), `<Stage>`, `.dock`, `HaulCard`, `GiftCard`, then the full-window layers: the panels, `TrainGame` and `PinPad` (`App.tsx:127-186`).
- Two headers. Adult Mode renders `AdultHeader` (`src/ui/AdultHud.tsx:222`), which renders a `header.adult-top` (`:235`) holding the status strip, an optional bond card, the five stat tiles and a context line. Kid Mode renders `header.top` (`App.tsx:139-146`: five icon-and-bar stats and two icon buttons, no text) and, under it, `WhoChip` (`App.tsx:148`; `src/ui/PlayersSection.tsx:21-30`), a "Switch player" button that shows only when another profile exists.
- Panels are full-screen layers; `.panel-body` is `max-width: 480px` (`app.css:777`), and `body:has(.panel)` locks the page behind (`app.css:2207`).
- The "log": the dev event log (`save.log`, `src/game/state.ts:148`) is Dev-panel only. The Care Log is Adult Mode's: the last eight care mistakes of the stage (`src/game/forecast.ts:388`, `logOf` at `:392`), shown only inside the Growth Forecast panel (`src/ui/ForecastPanel.tsx:191-203`, the block headed "Care log").
- Existing wide-window rules: none. The only size rules are `max-width: 359px` (`app.css:252`) and three `@media (orientation: landscape) and (max-height: 520px)` blocks (`:1311`, `:2213`, `:2730`) for a phone on its side.
- Observed live (scratch script, current build, frozen clock, pixel ratio 1 only; ratio 2 is measured at the contact sheet, section 6 step 1; an Adult creature at home): at 1280 x 800 the column sits at x 400 to 880 and 800 px of the 1280 are empty; the header is 201 px tall, the stage 389 px; at 1920 x 1080 the stage is 669 px tall and still 448 px wide; at 1024 x 768 the Adult page is 795 px tall, so it scrolls 27 px; at 820 x 1180 the column is 480 px wide. Kid Mode's header is 60 px tall at every size.
- `tools/verify/kid-compare.mjs` visits 320 x 568, 360 x 640 and 390 x 844 only (`SIZES`, lines 50-54): it cannot see a change that applies from 900 px up.

## 3. Decisions (mine; defaults stand unless the owner says otherwise; every sentence here is what the build will do)

1. **Trigger: CSS only.** One media query, `(min-width: 900px) and (min-height: 600px)`. No script, no setting. A phone on its side (932 x 430, 844 x 390) is under 600 px tall and keeps the column; a tablet upright (820 x 1180) is under 900 px wide and keeps the column.
2. **Adult Mode, wide: three columns.** Left: the header's contents (status strip, bond card, the five stat tiles, the context line), laid out as a panel. Centre: the room, the nav and the care buttons, the same 448 px column as today. Right: a "Care log" panel. The centre column keeps `.stage { flex: 1 }` and the dock under it (`app.css:74-84`), so in a tall window the room takes the spare height and the care buttons sit at the bottom, as on a tall phone. The DOM order does not change (the header stays first), so the Tab order and the screen reader's reading order are the phone's. The side panels get no `z-index`: every full-window layer (`.panel` 10, `.haul` 9, `.gift` 9, `.pad` 20) covers them.
3. **The Care Log panel** shows the same lines as the Growth Forecast panel's "Care log" block. The block becomes one small component used by both places, so the two cannot differ. It will show only while a creature is alive; with no mistakes it reads "No care mistakes in this stage.", as the Forecast panel does now. Below the breakpoint it is not shown (`display: none`, so a phone neither draws nor reads it twice). While any `.panel` is open the side panels are hidden (`body:has(.panel) .side { visibility: hidden }`, the pattern of the lock rule at `app.css:2207`), because the page behind a panel stays in the DOM (the Forecast panel is `role="dialog"` without `aria-modal`, `ForecastPanel.tsx:102`) and the screen reader would find the Care log twice.
4. **Kid Mode is unchanged at every size.** `CLAUDE.md` section 7.10 asks for "no reading required outside settings and adult menus" and its header is icons only, so a Care Log has no place there and its five icon stats already fit a column. A wide window shows the same centred column.
5. **The room does not grow.** The stage stays 448 px wide. A bigger room means new canvas-scale rules (the room canvas size depends on the pixel ratio: `src/ui/Stage.tsx:180`, `:190`), a risk of its own; it is offered in section 7, not built.
6. **The full-screen panels are unchanged.** They open over the wide layout as they do now, `max-width: 480px`, and lock the page behind.
7. **No new size is fixed in this plan.** The side panels' widths, the stat tiles' arrangement in a narrow column and the gaps come from a contact sheet (section 6, step 1), because a layout figure summed on paper was wrong once (A1's header; the figures are in `~/CLAUDE.md`'s layout rule).

## 4. Edge cases (each is a browser check and a mutant, section 5; written before the code)

1. Window width at the breakpoint: 899 x 800 is the column, 900 x 800 has the panels (both neighbours).
2. Window height at the breakpoint: 1100 x 599 is the column, 1100 x 600 has the panels. A phone on its side (932 x 430) is the column.
3. Sizes in use: 900 x 600 (the narrowest wide window), 1024 x 768, 1280 x 800, 1920 x 1080, at pixel ratios 1 and 2. Nothing overflows sideways (`scrollWidth <= W`, W the width the run set); no element inside a panel ends past W; every string fits its box (a Range, not rounded `scrollWidth`).
4. The page does not scroll vertically at 1024 x 768 in Adult Mode (it scrolls 27 px today), because the header leaves the centre column. Not tried; the check reads it.
5. States: an Adult creature at home, away on a job, in a fight, an egg, a young one, a dead one. The left panel shows what the header shows now in each; the right panel only while alive.
6. The Care Log at 0 lines, 8 lines (the cap, `mistakeLogMax: 8` at `src/data/tuning.ts:80`) and with the "earlier ones are not listed" line; a long form name in the header; a bond card open in the left panel.
7. Resize across the breakpoint, both ways, with each of these showing: the bond card, the Haul card, a PIN pad with digits typed, and in the habitat a job card. Nothing is lost and nothing closes by itself.
8. Switching profile Adult to Kid and back while wide: the panels leave and return, the Kid column is the unchanged one.
9. Kid Mode at 1280 x 800 and 1920 x 1080 has the same rectangles as `origin/main`'s build (the compare gate visits neither size today: section 2 and section 5).
10. Tab order from the page's start is the same list of controls, in the same order, wide and narrow.
11. Each full-window layer opened over the wide layout (a panel, the Haul card, the Gift card, the PIN pad, the training game) covers the side panels (the point at each side panel's centre belongs to the layer), locks the page behind it where the phone locks it (`body:has(.panel)`, `:has(.gift)`, `:has(.pad)`: `app.css:2207`, `:2937`, `:1329`), and closes with its own button.
12. The Care log is read once: with no panel open the accessibility tree holds one "Care log" heading (the side panel's); with the Growth Forecast panel open it holds one (the Forecast block's), because the side panel is hidden while a panel is open. Not tried.
13. In a tall wide window (1920 x 1080) the room takes the spare height and the dock sits at the bottom of the window, as on a tall phone (`app.css:81-84`). Not tried.

## 5. Verification (sized to this slice; each check has a mutant)

New files: `tools/verify/desktop-browser.mjs` (Playwright, frozen clock, real mouse and keys, saves from the existing generators, expected values literals), `run-desktop.sh` (with the trap block of `run-soft.sh:7-10`), `mutate-desktop-ui.py` (copy under `$VERIFY_OUT`, ports from a block no other script uses, picked by a grep of `tools/verify/run-*.sh` and `mutate-*.py` at build time, `--check-targets`, `--only`).
Gates before the counted run: typecheck, `npm test` (a unit test that `CareLog` renders the same lines as the Forecast block for 0, 1, 8 and 9 mistakes), build with no new warning, `run-browser.sh` and `run-habitat.sh` on the new build against their `origin/main` baselines, Kid compare at pixel ratios 1 and 2 (phone sizes: 0 differences expected).
The Kid compare gets two more sizes, 1280 x 800 and 1920 x 1080 (`SIZES`), so edge case 9 is a gate and not a claim; the old sizes stay.

| Check id | What it reads | Mutant that must fail it |
|---|---|---|
| `wide-columns` | at 1280 x 800 and 1920 x 1080 the left panel, the stage and the right panel are in that order, side by side, no overlap, the stage 448 px wide | swap the grid areas; drop the grid |
| `wide-stats` | the five tiles sit in the left panel and show the save's literal values | the tiles stay in the centre column |
| `wide-log` | the right panel's lines, for saves with 0, 3 and 8 mistakes and one with more mistakes than the log keeps (the "earlier ones are not listed" line), equal literals worked from each save's `mistakeLog` and counters | the panel reads the wrong stage's log; the unlisted line dropped |
| `log-same-as-forecast` | the Forecast panel's "Care log" lines equal the side panel's | a second copy of the component with different wording |
| `break-width` | 899 column, 900 panels | `min-width: 899px`; `min-width: 901px` |
| `break-height` | 599 column, 600 panels; 932 x 430 is the column | `min-height: 599px`; `min-height: 601px`; the height clause dropped |
| `kid-wide` | Kid at 1280 x 800 and 1920 x 1080: no panel, same rects as `main` | the right panel rendered in Kid Mode |
| `fit-wide` | no overflow, strings fit, with the bond card open and the longest form name (900 x 600, 1024 x 768, 1280 x 800 and 1920 x 1080, ratios 1 and 2) | a longer string; a `width` too small |
| `no-page-scroll` | no vertical page scroll at 1024 x 768 in Adult Mode | the header left in the centre column |
| `resize-keeps` | edge case 7: each of the four is still open after the window crosses the breakpoint and back, and the PIN digits are kept | the layout read from `matchMedia` with the app keyed on it (`<main key={wide}>`), which remounts |
| `profile-switch` | edge case 8 | the panel stays after a switch to Kid |
| `tab-order` | edge case 10: the same ordered control list wide and narrow | the left panel moved ahead in the DOM |
| `layers-over` | edge case 11, for each of the five layers | a `z-index` of 30 on the side panels; the lock rule scoped to the narrow layout |
| `dock-bottom` | edge case 13: at 1280 x 800 and 1920 x 1080 the dock's bottom edge is 18 px above the window's bottom (the `.app` padding, `app.css:62`) and the stage fills the height between | `flex: 1` dropped from the wide rule |
| `states` | edge case 5: for each saved state the left panel's text equals the header's text on the phone-size build of the same save, and the right panel is there only while alive | the right panel rendered with no creature |
| `log-heading-once` | edge case 12: the accessibility tree has one "Care log" heading with no panel open and one with the Growth Forecast open (Playwright's role queries skip hidden elements) | the `visibility: hidden` rule left out; the side panel shown below the breakpoint |

A real screen reader, a real desktop browser other than Chromium and a real mouse wheel on the side panels stay in "Not checked", as for earlier slices.

## 6. Order of work (one pull request)

1. Contact sheet first: the current build and a mock of the three columns at 900 x 600, 1024 x 768, 1280 x 800 and 1920 x 1080, Adult and Kid, looked at before any test is written; the sizes in section 3.7 come from it.
2. `CareLog` component and its unit test; the Forecast panel uses it.
3. The CSS and the one added element; no change under the breakpoint.
4. `desktop-browser.mjs`, `run-desktop.sh`, `mutate-desktop-ui.py`; a cheap-model review of the three before any run; a hand run of every mutant; then the counted batch with one marker.
5. Docs (`known-issues.md:34` marked fixed, `decisions.md`, `README`, `CLAUDE.md:260` says it is built), then stop for the owner.

## 7. For the owner (defaults stand unless you say otherwise)

1. Do you want this slice at all? Default yes, in the small form above. The other answer is to drop it: Phase 7 is then done and `known-issues.md:34` becomes a deliberate choice, "the phone column on a desktop".
2. By "log" I read the Care Log (this stage's care mistakes). The dev event log is hidden behind seven taps and a PIN, so a side panel for it would be a dev tool, not a feature. Right?
3. Kid Mode on a wide window: unchanged (default), or also side stats?
4. A bigger room on a big screen is not in this slice. Do you want it as its own slice later?
5. A tablet held upright and a phone on its side keep today's column. Fine?

## 8. Review log

Review 1 (version 1, commit f413767, one cheap `reviewer` run, report saved as `desktop-plan-review-1.txt`, scratch-only): FINDINGS 10, all true, all answered in version 2 (the dispositions are in `docs/progress.md`, "Desktop layout plan").
Review 2 (version 2, delta f413767..a6a9439, one cheap `reviewer` run, report saved as `desktop-plan-review-2.txt`, scratch-only): FINDINGS 3, all true, all answered in version 3 (dispositions in `docs/progress.md`, "Desktop layout plan"). All three sit in version 2's own edits or rows, so the review loop stops here (each round's fixes add claims).
Version 3: not reviewed; each changed claim was re-checked by `grep`.

## 9. As built (2026-12-23, branch `desktop-build`; every sentence here is what was built, the results are in `docs/progress.md`, "Desktop layout build")

Where the build differs from sections 3 to 5:

- **The class is `.care-side`** (the plan said `.side`), and it is the Care log panel only. The left panel is the existing `header.adult-top`, which got no new class.
- **The hide rule covers the Care log panel only.** `body:has(.panel) .care-side { visibility: hidden }` (section 3.3 wrote it for both side panels): the header is in the page once, so it needs none.
- **`resize-keeps` reads three cards,** the bond card, the habitat job card and the Welcome back card (`.haul`), through 1280 x 800, a phone window and 1280 x 800 again. Edge case 7 also named a PIN pad: it is not read, because a real pad needs the cloud server and an account (`pins-browser.mjs`).
- **`layers-over` uses real elements for `.panel` (Settings) and `.haul` (the Welcome back card) and empty elements that carry the class for `.gift` and `.pad`.** It checks the layers' CSS (what covers the right panel, where the page locks), not the Gift card or the PIN pad as components. "Closes with its own button" is read for Settings only. The training game is a `.panel` too (`TrainGame.tsx`) but is not opened by this check.
- **`profile-switch` turns the Adult Mode checkbox in Settings off and on** at 1280 x 800; it does not switch between roster players.
- **A fight is not checked at a wide size.**
- **Edge case 10 differs from what the plan wrote** ("the same list"): the first stops are the phone page's in the same order, and a Care log panel that scrolls is one extra Tab stop after the last button (Chromium 153 makes a scrolling box focusable; observed live, other browsers not tried). It is in `docs/known-issues.md`.
- **Edge cases 12 and 13** (marked "Not tried" above) are read by `log-heading-once` and `dock-bottom`.
- **The Kid compare gate** (`tools/verify/kid-compare.mjs`, `SIZES`) now visits 1280 x 800 and 1920 x 1080 besides the three phone sizes. It loads Kid saves only, so it proves Kid Mode unchanged at those sizes; it never visits Adult Mode, which `desktop-browser.mjs` does.
