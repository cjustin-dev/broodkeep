# Desktop layout: side panels on a wide window (plan, version 1, 2026-12-22)

Branch `desktop-plan`, off `origin/main` e55d86d (PR #74, merged). Started on the owner's "its merged. continue" (2026-12-22), which I read as: start the last unbuilt item of Phase 7. Plan only: no game code is touched.
Nothing here is built. A planned value is written "will"; behaviour nobody ran is written "not tried". Every code fact below was read in the code at e55d86d on 2026-12-22 (file and line given).
The picks in section 3 are mine, under the owner's standing orders of 2026-11-25 ("build out the rest") and 2026-11-28 ("a beautiful, engaging game"); the owner can change any of them (section 7).

What the spec says is one line, `CLAUDE.md:260`: Phase 7 ends with "desktop layout tuning (side panels for stats and log instead of a stretched phone screen)". `docs/known-issues.md:34` says "Desktop shows the phone column (480 px max). Real desktop layout is Phase 7 in the plan."
`docs/decisions.md:635` and `:646` left it for "a later slice". There is no design for it: which panels, which "log", which window sizes, which mode.

## 1. Scope

In: on a wide, tall window, Adult Mode shows the stats and the Care Log as side panels beside the unchanged room column. Everything under a wide window stays exactly as it is.
Out (each is a later slice or the owner's call): a bigger room on a big screen, a desktop layout for Kid Mode, a wide layout for the full-screen panels (Settings, Book, Shop, Growth Forecast, Dev), keyboard shortcuts, a window-size setting.

## 2. What is there now (read at e55d86d; the pixel figures are observed live in a scratch run of the current build, not saved in the repo)

- One column. `.app` (`src/ui/app.css:58-66`) is `max-width: 480px`, centred, `display: flex; flex-direction: column`, padding 14 px 16 px. `App.tsx:127` renders `<main class="app">`; its children are the header, `<Stage>`, `.dock`, the cards, then the full-screen panels.
- Two headers. Adult Mode renders `AdultHeader` (`src/ui/AdultHud.tsx:222`: a `header.adult-top` holding the status strip, an optional bond card, the five stat tiles and a context line). Kid Mode renders `header.top` (`App.tsx:139`: five icon-and-bar stats and two icon buttons, no words).
- Panels are full-screen layers; `.panel-body` is `max-width: 480px` (`app.css:777`), and `body:has(.panel)` locks the page behind (`app.css:2207`).
- The "log": the dev event log (`save.log`, `src/game/state.ts:148`) is Dev-panel only. The Care Log is Adult Mode's: the last eight care mistakes of the stage (`src/game/forecast.ts:388`, `logOf` at `:392`), shown only inside the Growth Forecast panel (`src/ui/ForecastPanel.tsx:191-203`, the block headed "Care log").
- Existing wide-window rules: none. The only size rules are `max-width: 359px` (`app.css:252`) and three `@media (orientation: landscape) and (max-height: 520px)` blocks (`:1311`, `:2213`, `:2730`) for a phone on its side.
- Observed live (scratch script, current build, frozen clock, an Adult creature at home): at 1280 x 800 the column sits at x 400 to 880 and 800 px of the 1280 are empty; the header is 201 px tall, the stage 389 px; at 1920 x 1080 the stage is 669 px tall and still 448 px wide; at 1024 x 768 the Adult page is 795 px tall, so it scrolls 27 px; at 820 x 1180 the column is 480 px wide. Kid Mode's header is 60 px tall at every size.
- `tools/verify/kid-compare.mjs` visits 320 x 568, 360 x 640 and 390 x 844 only (`SIZES`, lines 50-54): it cannot see a change that applies from 900 px up.

## 3. Decisions (mine; defaults stand unless the owner says otherwise; every sentence here is what the build will do)

1. **Trigger: CSS only.** One media query, `(min-width: 900px) and (min-height: 600px)`. No script, no setting. A phone on its side (932 x 430, 844 x 390) is under 600 px tall and keeps the column; a tablet upright (820 x 1180) is under 900 px wide and keeps the column.
2. **Adult Mode, wide: three columns.** Left: the header's contents (status strip, bond card, the five stat tiles, the context line), laid out as a panel. Centre: the room, the nav and the care buttons, the same 448 px column as today. Right: a "Care log" panel. The DOM order does not change (the header stays first), so the Tab order and the screen reader's reading order are the phone's.
3. **The Care Log panel** shows the same lines as the Growth Forecast panel's "Care log" block. The block becomes one small component used by both places, so the two cannot differ. It will show only while a creature is alive; with no mistakes it reads "No care mistakes in this stage.", as the Forecast panel does now. Below the breakpoint it is not shown (`display: none`, so a phone neither draws nor reads it twice).
4. **Kid Mode is unchanged at every size.** It has no words (`CLAUDE.md` section 7.10), so a "log" has nothing to say there, and its five icon stats already fit a column. A wide window shows the same centred column.
5. **The room does not grow.** The stage stays 448 px wide. A bigger room means new canvas-scale rules (the room canvas size depends on the pixel ratio), a risk of its own; it is offered in section 7, not built.
6. **The full-screen panels are unchanged.** They open over the wide layout as they do now, `max-width: 480px`, and lock the page behind.
7. **No new size is fixed in this plan.** The side panels' widths, the stat tiles' arrangement in a narrow column and the gaps come from a contact sheet (section 6, step 1), because a layout figure summed on paper was wrong once (A1's header was planned at +60 px and measured at +117 to +161).

## 4. Edge cases (each is a browser check and a mutant, section 5; written before the code)

1. Window width at the breakpoint: 899 x 800 is the column, 900 x 800 has the panels (both neighbours).
2. Window height at the breakpoint: 1100 x 599 is the column, 1100 x 600 has the panels. A phone on its side (932 x 430) is the column.
3. Sizes in use: 900 x 600 (the narrowest wide window), 1024 x 768, 1280 x 800, 1920 x 1080, at pixel ratios 1 and 2. Nothing overflows sideways (`scrollWidth <= W`, W the width the run set); no element inside a panel ends past W; every string fits its box (a Range, not rounded `scrollWidth`).
4. The page does not scroll vertically at 1024 x 768 in Adult Mode (it scrolls 27 px today), because the header leaves the centre column. Not tried; the check reads it.
5. States: an Adult creature at home, away on a job, in a fight, an egg, a young one, a dead one. The left panel shows what the header shows now in each; the right panel only while alive.
6. The Care Log at 0 lines, 8 lines (the cap, `mistakeLogMax: 8` at `src/data/tuning.ts:80`) and with the "earlier ones are not listed" line; a long form name in the header; a bond card open in the left panel.
7. Resize across the breakpoint with a panel, the bond card, a PIN pad and an open job card showing: nothing is lost, nothing closes by itself.
8. Switching profile Adult to Kid and back while wide: the panels leave and return, the Kid column is the unchanged one.
9. Kid Mode at 1280 x 800 and 1920 x 1080 has the same rectangles as `origin/main`'s build (the compare gate does not visit these sizes: section 5).
10. Tab order from the page's start is the same list of controls, in the same order, wide and narrow.
11. A full-screen panel opened over the wide layout still locks the page behind it and still closes with its button.
12. A new dead-end: the Care Log panel's lines must not be read twice by a screen reader (once in the panel, once in the Forecast panel) because only one of them is on screen at a time. Not tried.

## 5. Verification (sized to this slice; each check has a mutant)

New files: `tools/verify/desktop-browser.mjs` (Playwright, frozen clock, real mouse and keys, saves from the existing generators, expected values literals), `run-desktop.sh` (with the trap block of `run-soft.sh:7-10`), `mutate-desktop-ui.py` (copy under `$VERIFY_OUT`, ports from a block no other script uses, picked by a grep of `tools/verify/run-*.sh` and `mutate-*.py` at build time, `--check-targets`, `--only`).
Gates before the counted run: typecheck, `npm test` (a unit test that `CareLog` renders the same lines as the Forecast block for 0, 1, 8 and 9 mistakes), build with no new warning, `run-browser.sh` and `run-habitat.sh` on the new build against their `origin/main` baselines, Kid compare at pixel ratios 1 and 2 (phone sizes: 0 differences expected).
The Kid compare gets one more size, 1280 x 800 (`SIZES`), so edge case 9 is a gate and not a claim; the old sizes stay.

| Check id | What it reads | Mutant that must fail it |
|---|---|---|
| `wide-columns` | at 1280 x 800 and 1920 x 1080 the left panel, the stage and the right panel are in that order, side by side, no overlap, the stage 448 px wide | swap the grid areas; drop the grid |
| `wide-stats` | the five tiles sit in the left panel and show the save's literal values | the tiles stay in the centre column |
| `wide-log` | the right panel's lines equal the literals worked from the save's `mistakeLog` | the panel reads the wrong stage's log |
| `log-same-as-forecast` | the Forecast panel's "Care log" lines equal the side panel's | a second copy of the component with different wording |
| `break-width` | 899 column, 900 panels | `min-width: 899px`; `min-width: 901px` |
| `break-height` | 599 column, 600 panels; 932 x 430 is the column | `min-height: 599px`; `min-height: 601px`; the height clause dropped |
| `kid-wide` | Kid at 1280 x 800: no panel, same rects as `main` | the right panel rendered in Kid Mode |
| `fit-wide` | no overflow, strings fit (900 x 600 and 1280 x 800, ratios 1 and 2) | a longer string; a `width` too small |
| `no-page-scroll` | no vertical page scroll at 1024 x 768 in Adult Mode | the header left in the centre column |
| `resize-keeps` | edge case 7 | the layout switch remounts the game |
| `profile-switch` | edge case 8 | the panel stays after a switch to Kid |
| `tab-order` | edge case 10: the same ordered control list wide and narrow | the left panel moved ahead in the DOM |
| `panel-over` | edge case 11 | `body:has(.panel)` lock rule scoped to the narrow layout |
| `states` | edge case 5: for each saved state the left panel's text equals the header's text on the phone-size build of the same save, and the right panel is there only while alive | the right panel rendered with no creature |
| `log-heading-once` | edge case 12: the wide page's accessibility tree holds one "Care log" heading (the Forecast panel is closed) and the Forecast panel opened over it adds none to the side panel | the side panel rendered below the breakpoint too |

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

Version 1: not reviewed yet.
