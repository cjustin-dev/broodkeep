#!/usr/bin/env python3
"""Mutation runner for the SCREEN side of Soft Mode (Broodkeep, docs/soften-plan.md sections 4 and 5): the Settings checkbox (its tap, its save, its size, the gate before it, the touch it makes), the picture
and the words of a creature that ran out of care (grave and grey, or asleep in its bed), Find, the cache id of every place a creature is drawn (the redraw checks of case 15), and the nicknames in the Book.
The face stamp, the nickname table, the words table, the HUD text and the sound rules in isolation are the unit runner's: mutate-soft-unit.py. A name that is in both runners is one fault mutated once in each;
each runner catches it by its own named check.

Works only on a copy of the repo at $VERIFY_OUT/soft-ui-copy (never the real repo).
Each mutant is one or more exact text replaces in the copy. The copy is rebuilt, served by
`vite preview` on port 4181 (the only port this runner uses; 4180-4189 are reserved for the mutation runners, which are run one at a time), and
the browser checker soft-browser.mjs runs with only the check ids that the mutant must break, at the window size the mutant names.

Usage:
  python3 mutate-soft-ui.py    --check-targets   verify each `old` occurs exactly once in the copy; print the table
  python3 mutate-soft-ui.py    --check-targets --equivalents   the same for the EQUIVALENT list (a displaced one is only found this way)
  python3 mutate-soft-ui.py                      clean baseline, every mutant, final clean rebuild
  python3 mutate-soft-ui.py    --equivalents     clean baseline, then the EQUIVALENT mutants, each run against EVERY check id (both modes, one window): all must still pass (SURVIVED) for the run to be OK
  python3 mutate-soft-ui.py    --only id1,id2    by hand: only these mutants (with --equivalents: from the EQUIVALENT list), the clean baseline only on the ids they name

Exit codes: 0 every mutant CAUGHT (with --equivalents: every one SURVIVED) and the final checks pass; 1 some mutant not as expected, or a final check
failed; 2 the run stopped (copy out of sync, clean build failed its own checks, build or serve broke).

Edge cases this runner handles (each is a path in the code, not only a happy path):
  - an `old` text that occurs 0 or 2+ times: that mutant is ERROR and is not applied
  - a build that breaks for one mutant: ERROR for that mutant, the file is restored
  - a checker that hangs: killed by process group after MUTANT_TIMEOUT (600 s; BASELINE_TIMEOUT for --equivalents), ERROR
  - a served page that is not the build just made: the run refuses to count that mutant (ERROR)
  - a server already answering on the port before ours starts: the run stops (exit 2) instead of testing the wrong server
  - the clean-build baseline runs every check id at ONE size (360x640@2, both modes where a check has both; settings-fit and book-fit have more windows in the full run of run-soft.sh); a mutant runs only the
    ids it must break, at its own size: the all-sizes proof for the clean build is a separate full run of soft-browser.mjs (run-soft.sh). A mutant that names another size (320x568@1) first gets a clean run
    of its ids at that size; a failure there stops the run (exit 2) before any mutant is counted
  - Ctrl-C or SIGTERM mid-mutant: the file under edit is restored in a `finally`, servers are stopped
  - a checker exit 1 whose FAIL lines name only other ids: CAUGHT-BY-OTHER, not CAUGHT
  - a checker exit 1 with no FAIL line at all: ERROR (a crash that looks like a failure)
  - a checker exit 0 on a mutant: SURVIVED
  - a CAUGHT row prints the first FAIL message of the id it was expected to break, so the failure is read, not only counted
  - the final clean rebuild must match the first clean build (file names and hashes) and the copy's
    src/ must match the real src/ (diff -r empty), else the run is not OK
The machinery below the lists is the one of mutate-sound-ui.py, unchanged but for the names, the port, the window, the saved games it generates and where the check ids come from (`soft-browser.mjs --list`).
"""

import argparse
import hashlib
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
REAL = os.path.abspath(os.path.join(HERE, "..", ".."))  # the repo this file is in
# Everything this runner makes (the copy, the logs) goes to VERIFY_OUT, never into the repo.
VERIFY_OUT = os.environ.get("VERIFY_OUT") or os.path.join(tempfile.gettempdir(), "broodkeep-verify")
COPY = os.path.join(VERIFY_OUT, "soft-ui-copy")
CHECKER = os.path.join(HERE, "soft-browser.mjs")
LOGS = os.path.join(VERIFY_OUT, "mutate-soft-ui-logs")
PORT = 4181  # ports 4180-4189 are the mutation runners'; the runners are run one at a time
SIZE = "360x640@2"  # the window every check of soft-browser.mjs has (and the one the Settings and Book layout checks share with the redraw checks)
SMALL = "320x568@1"  # the window where a text that is too wide for its box shows
BUILD_TIMEOUT = 600
BASELINE_TIMEOUT = 2400
MUTANT_TIMEOUT = 600  # one check times out at 180 s (soft-browser.mjs CHECK_TIMEOUT_MS) and a mutant may name two ids in two modes
EQUIV_RUN = False  # set by run() for --equivalents: an equivalent mutant is run against EVERY check id, not only its own


def checker_ids():
    """The checker's own list of check ids (`soft-browser.mjs --list`): the redraw ids come from its table of places, so they are not read from its text."""
    done = subprocess.run(["node", CHECKER, "--list"], capture_output=True, text=True)
    ids = done.stdout.split()
    if done.returncode != 0 or not ids:
        sys.exit(f"cannot read the check ids from {CHECKER} --list (exit {done.returncode}): {done.stderr[-300:]}")
    return ids


ALL_IDS = checker_ids()

SETTINGS = "src/ui/SettingsPanel.tsx"
APP = "src/ui/App.tsx"
STAGE = "src/ui/Stage.tsx"
SCENE = "src/art/scene.ts"
ARENA = "src/art/arena.ts"
HABITAT = "src/art/habitat.ts"
MOMENT = "src/art/moment.ts"
PICKER = "src/ui/Picker.tsx"
PICKER_KIND = 'soft && save?.phase === "dead" ? "closed" : "open"'
SHOP = "src/ui/ShopPanel.tsx"
TRAIN = "src/ui/TrainGame.tsx"
BOOK = "src/ui/BookPanel.tsx"
FORECAST = "src/ui/ForecastPanel.tsx"
RETIRE = "src/game/retire.ts"
SOFTDATA = "src/data/soft.ts"
HUD = "src/game/hud.ts"
CSS = "src/ui/app.css"
ARENABAR = "src/ui/ArenaBar.tsx"
GAME = "src/ui/game.ts"
BOOKDATA = "src/game/book.ts"
TUNING = "src/data/tuning.ts"
MEETING = "src/game/befriend.ts"


# edits: (file, old, new), applied in order. `old` must occur exactly once in that file of the copy.
# expect: check ids, one of which must FAIL for the mutant to count as caught. kid_only: the checker runs --modes kid. size: the window the checker runs at.
def m(id, expect, what, edits, size=SIZE, kid_only=False):
    return dict(id=id, expect=expect, kid_only=kid_only, size=size, what=what, edits=edits)


SOFT_SET = "save.settings.softMode = on;"
SOFT_ACT = "                game.act((save) => {\n                  save.settings.softMode = on;\n                });"
FIND_SOFT = '    if (save.phase === "dead" && isSoft(save)) return { ...spots.bed(side), size: side };'
FIND_NOTE = " // asleep in its bed (before the job check: a creature that died away keeps its job)"
FIND_JOB = '    if (save.creature?.job && game.view.world === "home") return { x: spots.bubble.x, y: spots.bubble.y, size: 14 };'
STONE = "      if (dead) {\n        const stone = spots.stone(size);"
CELL_PIC = 'id={`book:${found ? "face" : "dark"}:${id}${softKey(soft)}`} px={Math.round(sprite.rows.length * 1.5)} />'
CELL_PIC_OFF = CELL_PIC.replace("${softKey(soft)}", "")
CELL_KID = "      <Pic sprite={found ? sprite : silhouette(sprite)} " + CELL_PIC + '\n      <span class="book-name">{found ? formName(id, soft) : "???"}</span>'
CELL_ADULT = "        <Pic sprite={found ? sprite : silhouette(sprite)} " + CELL_PIC + '\n        <span class="book-name">{found ? formName(id, soft) : cardText.hidden}</span>'
CELL_CARD = "          <Pic sprite={found ? sprite : silhouette(sprite)} " + CELL_PIC + '\n        </span>\n        <div class="book-card-title">'

MUTANTS = [
    # the switch in Settings: there, writing the right setting, saved, and a touch
    m("checkbox-missing", ["settings-flip"], "the Soft Mode checkbox is not rendered",
      [(SETTINGS, '          <label class="check">\n            <input\n              type="checkbox"\n              checked={isSoft(game.save)}', '          {false && <label class="check">\n            <input\n              type="checkbox"\n              checked={isSoft(game.save)}'),
       (SETTINGS, "            Soft Mode\n          </label>", "            Soft Mode\n          </label>}")]),
    m("checkbox-writes-adultmode", ["settings-flip"], "the checkbox turns Adult Mode on, not Soft Mode", [(SETTINGS, SOFT_SET, "save.settings.adultMode = on;")]),
    m("toggle-not-saving", ["settings-flip"], "the checkbox changes the game in memory and never saves it", [(SETTINGS, SOFT_ACT, "                game.save.settings.softMode = on;")]),
    m("flip-not-a-touch", ["touch-cloud"], "the flip is saved but is not counted as a change by the player, so the account's mark is not made",
      [(SETTINGS, SOFT_ACT, "                game.save.settings.softMode = on;\n                game.changed(false);")]),
    m("flip-clears-death", ["flip-card"], "turning the switch clears the saved death", [(SETTINGS, SOFT_SET, SOFT_SET + "\n                  save.death = null;")]),
    m("gate-bypassed", ["gate"], "Settings open with no pad, whatever the profile", [(APP, 'const openSettings = (): void => through("settings", () => setPanel("settings"));', 'const openSettings = (): void => setPanel("settings");')]),
    m("checkbox-30px", ["settings-fit"], "a checkbox row is 30 px high, not 44", [(CSS, ".check {\n  justify-content: flex-start;\n  min-height: 44px;\n}", ".check {\n  justify-content: flex-start;\n  min-height: 30px;\n}")]),
    m("hint-no-wrap", ["settings-fit"], "the Soft Mode hint does not wrap", [(SETTINGS, '<p class="hint">{softText.settingsHint}</p>', '<p class="hint" style={{ whiteSpace: "nowrap" }}>{softText.settingsHint}</p>')], size=SMALL),
    # the picture of a creature that ran out of care
    m("scene-ignores-soft", ["dead-on"], "the scene never takes the fell-asleep picture", [(SCENE, 'const softDead = save.phase === "dead" && isSoft(save);', 'const softDead = save.phase === "dead" && false;')]),
    m("tombstone-when-soft", ["dead-on"], "the tombstone is drawn for the fell-asleep creature too", [(SCENE, STONE, "      if (dead || softDead) {\n        const stone = spots.stone(size);")]),
    m("tombstone-not-drawn-soft-off", ["dead-off"], "the tombstone is never drawn", [(SCENE, STONE, "      if (false) {\n        const stone = spots.stone(size);")]),
    m("grey-tint-kept-when-soft", ["dead-on"], "the fell-asleep creature keeps the grave's grey", [(SCENE, "      const tint = dead\n        ? {", "      const tint = dead || softDead\n        ? {")]),
    m("sick-tint-kept", ["dead-sick"], "a creature that died sick keeps the green sick tint asleep", [(SCENE, "        : c.sick && !softDead //", "        : c.sick //")]),
    m("hat-dropped-asleep", ["dead-hat"], "the hat is left off the fell-asleep creature", [(SCENE, "const hat = dead ? null : hatOf(save);", "const hat = dead || softDead ? null : hatOf(save);")]),
    m("bed-spot-not-used", ["dead-bed"], "the fell-asleep creature lies at the grave's x, not the bed's", [(SCENE, "const x = Math.round(dead ? grave.x : onBed ? bed.x : view.x + off.dx);", "const x = Math.round(dead || softDead ? grave.x : onBed ? bed.x : view.x + off.dx);")]),
    # the words of the card, the screen reader and the HUD
    m("card-text-not-swapped", ["dead-on"], "the card says passed away whatever the switch", [(APP, "{soft ? softLine(softText.title, name) : `${name} has passed away.`}", "{`${name} has passed away.`}")]),
    m("card-text-swapped-always", ["dead-off"], "the card says fell asleep whatever the switch", [(APP, "{soft ? softLine(softText.title, name) : `${name} has passed away.`}", "{softLine(softText.title, name)}")]),
    m("card-hint-not-swapped", ["dead-on"], "the card's hint is the old one with the switch on", [(APP, "{soft ? softText.hint[death.cause] : deathText[death.cause]}", "{deathText[death.cause]}")]),
    m("aria-not-swapped", ["dead-on"], "the picture's name for a screen reader says passed away with the switch on",
      [(STAGE, "return isSoft(save) ? softLine(softText.aria, name) : `${name} has passed away.`;", "return `${name} has passed away.`;")]),
    m("new-egg-missing-on-soft-card", ["new-egg"], "the soft card has no New egg button",
      [(APP, '      <button class="btn wide" onClick={() => game.act((s, now) => startNewEgg(s, now))}>', '      {!soft && <button class="btn wide" onClick={() => game.act((s, now) => startNewEgg(s, now))}>'),
       (APP, "        <span>New egg</span>\n      </button>", "        <span>New egg</span>\n      </button>}")]),
    m("hud-label-ignored", ["dead-on"], "Adult Mode's HUD says Passed away with the switch on", [(HUD, 'export const deadLabel = (save: Save): string => (isSoft(save) ? softText.hud : "Passed away");', 'export const deadLabel = (save: Save): string => "Passed away";')]),
    # Find
    m("find-soft-dead-after-job", ["dead-job"], "Find looks at the job's bubble before the bed for a creature that died away",
      [(STAGE, FIND_SOFT + FIND_NOTE + "\n" + FIND_JOB, FIND_JOB + "\n" + FIND_SOFT)]),
    m("find-soft-taken-when-off", ["dead-job"], "Find goes to the bed for a creature that died away with the switch off too", [(STAGE, FIND_SOFT, '    if (save.phase === "dead") return { ...spots.bed(side), size: side };')]),
    m("find-at-grave", ["dead-job"], "Find goes to the grave spot for the fell-asleep creature", [(STAGE, FIND_SOFT, '    if (save.phase === "dead" && isSoft(save)) return { ...spots.dead(side), size: side };')]),
    # the cache id of each place a creature is drawn: without the soft part, the picture from before the flip is shown again
    m("softkey-scene", ["redraw-room"], "the room's picture id has no soft part", [(SCENE, "${colourKey(rc)}${softKey(soft)}`, tint);", "${colourKey(rc)}`, tint);")]),
    m("softkey-habitat", ["redraw-habitat"], "the habitat's picture id has no soft part", [(HABITAT, "${colourKey(rc)}${softKey(soft)}`, tint);", "${colourKey(rc)}`, tint);")]),
    m("softkey-arena-a", ["redraw-arena"], "the arena's first picture id has no soft part", [(ARENA, "${colourKey(colour)}${softKey(soft)}`, tint);", "${colourKey(colour)}`, tint);")]),
    m("softkey-arena-b", ["redraw-arena-waiting"], "the arena's waiting picture (before a fight) has an id with no soft part", [(ARENA, "${colourKey(rc)}${softKey(soft)}`);", "${colourKey(rc)}`);")]),
    m("softkey-moment-old-form", ["redraw-evolve"], "the evolve scene's old-form picture id has no soft part", [(MOMENT, "${softKey(soft)}`, tint), middle - size / 2,", "`, tint), middle - size / 2,")]),
    m("softkey-picker", ["redraw-picker"], "the picker's tile picture id has no soft part", [(PICKER, "${colourKey(rc)}${softKey(soft)}` : `who:egg", "${colourKey(rc)}` : `who:egg")]),
    # the picker's tile of a creature that fell asleep (docs/soften-plan.md section 7, item 9)
    m("picker-asleep-shown-awake", ["picker-asleep"], "the picker's tile of a creature that fell asleep has its eyes open", [(PICKER, PICKER_KIND, '"open"')]),
    m("picker-dead-always-shut", ["picker-asleep"], "the picker shuts the eyes of a dead creature's tile with Soft Mode off too", [(PICKER, PICKER_KIND, 'save?.phase === "dead" ? "closed" : "open"')]),
    m("picker-soft-always-shut", ["picker-asleep"], "the picker shuts the eyes of every tile with Soft Mode on, awake creatures too", [(PICKER, PICKER_KIND, 'soft ? "closed" : "open"')]),
    m("picker-asleep-half-lids", ["picker-asleep"], "the picker's tile of a creature that fell asleep has half-shut eyes", [(PICKER, PICKER_KIND, 'soft && save?.phase === "dead" ? "half" : "open"')]),
    m("picker-asleep-lying", ["picker-asleep"], "the picker's tile of a creature that fell asleep is the lying picture, in a square tile", [(PICKER, PICKER_KIND, 'soft && save?.phase === "dead" ? "lie0" : "open"')]),
    m("picker-kind-not-in-id", ["picker-asleep"], "the picker's tile picture id does not say which face it is, so one that slept and one that did not share a picture", [(PICKER, "${creature.formId}:${kind}${colourKey(rc)}", "${creature.formId}${colourKey(rc)}")]),
    m("softkey-shop", ["redraw-shop"], "the Shop preview's picture id has no soft part", [(SHOP, "${colourKey(wearing.colour)}${softKey(wearing.soft)}`);", "${colourKey(wearing.colour)}`);")]),
    m("softkey-train", ["redraw-train"], "the Rhythm Grove face's picture id has no soft part", [(TRAIN, "${colourKey(rc)}${softKey(soft)}`} px=", "${colourKey(rc)}`} px=")]),
    m("softkey-book-cell-kid", ["redraw-book-cell"], "the Kid Mode Book cell's picture id has no soft part", [(BOOK, CELL_KID, CELL_KID.replace(CELL_PIC, CELL_PIC_OFF))], kid_only=True),
    m("softkey-book-cell-adult", ["redraw-book-cell"], "the Adult Mode Book cell's picture id has no soft part", [(BOOK, CELL_ADULT, CELL_ADULT.replace(CELL_PIC, CELL_PIC_OFF))]),
    m("softkey-book-card", ["redraw-book-card"], "the open Book card's picture id has no soft part", [(BOOK, CELL_CARD, CELL_CARD.replace(CELL_PIC, CELL_PIC_OFF))]),
    m("softkey-book-life", ["redraw-book-life"], "the picture id of a creature's life in the Book has no soft part", [(BOOK, "${colourKey(colour)}${softKey(soft)}`} px=", "${colourKey(colour)}`} px=")]),
    m("softkey-forecast", ["redraw-forecast"], "the Forecast's leading picture id has no soft part", [(FORECAST, "${colourKey(rc)}${softKey(soft)}`} px=", "${colourKey(rc)}`} px=")]),
    # the names in the Book
    m("nickname-missing-kid-cell", ["book-names"], "a raised cell of Kid Mode's Book shows the real name with the switch on", [(BOOK, '<span class="book-name">{found ? formName(id, soft) : "???"}</span>', '<span class="book-name">{found ? formName(id) : "???"}</span>')], kid_only=True),
    m("nickname-missing-adult-cell", ["book-names"], "a raised cell of Adult Mode's Book shows the real name with the switch on", [(BOOK, '<span class="book-name">{found ? formName(id, soft) : cardText.hidden}</span>', '<span class="book-name">{found ? formName(id) : cardText.hidden}</span>')]),
    m("nickname-missing-card", ["book-names"], "an open card shows the real name with the switch on", [(BOOK, "const name = found ? formName(id, soft) : soft ? cardText.notMet : cardText.notRaised;", "const name = found ? formName(id) : soft ? cardText.notMet : cardText.notRaised;")]),
    m("unraised-name-leaks", ["book-names"], "a cell of a form that is not raised shows its name", [(BOOK, '<span class="book-name">{found ? formName(id, soft) : "???"}</span>', '<span class="book-name">{formName(id, soft)}</span>')], kid_only=True),
    m("nickname-when-soft-off", ["book-names"], "the nickname is shown with the switch off",
      [(RETIRE, "return soft && Object.prototype.hasOwnProperty.call(nicknames, formId) ? nicknames[formId]! : form.name;", "return Object.prototype.hasOwnProperty.call(nicknames, formId) ? nicknames[formId]! : form.name;")]),
    m("nickname-wider-than-cell", ["book-fit"], "Sootsnarl's nickname is 30 letters in one word and a word may no longer break inside a cell (.book-name has overflow-wrap: anywhere: the nickname alone wraps, which is why the second edit)", [(SOFTDATA, '  sootsnarl: "Sooty",', '  sootsnarl: "Sootysootysootysootysootysooty",'), (CSS, "  line-height: 1.2;\n  overflow-wrap: anywhere;\n}\n\n.book-hint {", "  line-height: 1.2;\n  overflow-wrap: normal;\n}\n\n.book-hint {")], size=SMALL),
    # ---- befriending visitors (docs/befriend-plan.md section 5): the screens. The rules in isolation are the unit runner's (mutate-befriend-unit.py); the ones below are the same faults seen from a browser ----
    # the bar (visit-bar)
    m("visit-button-40px", ["visit-bar"], "the Visit button is 40 px high, not 44", [(ARENABAR, 'ref={visitButton} aria-label="Visit a wild creature"', 'ref={visitButton} style={{ minHeight: "40px", height: "40px" }} aria-label="Visit a wild creature"')]),
    m("three-buttons-too-wide", ["visit-bar"], "Adult Mode's Fight, Train and Visit are 120 px each, so the row is wider than 320", [(CSS, ".trainbtns.three {\n  grid-template-columns: repeat(3, minmax(0, 1fr));\n}", ".trainbtns.three {\n  grid-template-columns: repeat(3, 120px);\n}")], size=SMALL),
    m("visit-shown-with-soft-off", ["visit-bar"], "Adult Mode's row shows Visit with Soft Mode off", [(ARENABAR, "{soft && visitBtn}", "{visitBtn}")]),
    m("fight-missing-with-visit", ["visit-bar"], "Kid Mode's Fight button is gone when Soft Mode adds Visit", [(ARENABAR, '          <button class="btn" aria-label="Fight a wild creature" onClick={onFight}>\n            <Icon name="swords" px={40} />\n          </button>\n          {visitBtn}', "          {visitBtn}")], kid_only=True),
    m("refusal-shows-nothing", ["visit-bar"], "a refused Visit tap shows no picture", [(ARENABAR, 'if (status === "started") setNote(null);\n    else {\n      const icon = refusalIcon[status];\n      if (icon) show(icon);', 'if (status === "started") setNote(null);\n    else {\n      const icon = refusalIcon[status];\n      if (icon && false) show(icon);')]),
    m("visit-not-aria-disabled", ["visit-bar"], "a refused Visit button does not say it is disabled", [(ARENABAR, "aria-disabled={meetingRefusal(c) !== null ? true : undefined}", "aria-disabled={undefined}")]),
    # the play (visit-play)
    m("bubble-shows-the-treat", ["visit-play"], "the wish bubble always shows the treat", [(ARENA, "drawBubble(ctx, meeting.wish, ARENA.foeX - 6,", 'drawBubble(ctx, "treat", ARENA.foeX - 6,')]),
    m("bubble-never-drawn", ["visit-play"], "the wish bubble is never drawn", [(ARENA, "if (meeting.wish !== null) drawBubble(", "if (false) drawBubble(")]),
    m("card-keeps-the-bubble", ["visit-play"], "the bubble stays up over a visitor that is a friend already", [(STAGE, "wish: game.meeting.card ? null : game.meeting.wish }", "wish: game.meeting.wish }")]),
    m("hearts-light-one-too-many", ["visit-play"], "a right offer lights one heart more than it has given", [(ARENABAR, "data-lit={i < n}", "data-lit={i <= n}")]),
    m("card-ignores-the-guard", ["visit-play"], "a tap on the friend card closes it at once, with no guard", [(ARENABAR, "if (game.tapFriendCard()) refocusVisit.current = true;", "game.leaveMeeting();\n    refocusVisit.current = true;")]),
    m("status-names-the-treat", ["visit-play"], "the hidden status line always says the visitor would like the treat", [(ARENABAR, "const wishLine = `${name} would like ${foods[meeting.wish].name}.`;", "const wishLine = `${name} would like ${foods.treat.name}.`;")]),
    m("kid-reads-leave", ["visit-play"], "Kid Mode's Leave button carries the word", [(ARENABAR, '{adult && <Word text="Leave" />}', '<Word text="Leave" />')], kid_only=True),
    m("kid-card-shows-the-name", ["visit-play"], "Kid Mode's friend card carries the name", [(ARENABAR, '{adult && <span class="friend-name">{name}</span>}', '<span class="friend-name">{name}</span>')], kid_only=True),
    m("adult-card-without-name", ["visit-play"], "Adult Mode's friend card has no name", [(ARENABAR, '{adult && <span class="friend-name">{name}</span>}', "")]),
    m("adult-visit-without-word", ["visit-play"], "Adult Mode's Visit button has no word", [(ARENABAR, '{adult && <Word text="Visit" />}', "")]),
    m("wish-may-repeat", ["visit-play"], "the next wish may be the food just given (a double tap would give two hearts)", [(MEETING, "const pool = options.length >= 2 && last !== null ? options.filter((f) => f !== last) : options;", "const pool = options;")]),
    m("happiness-nine", ["visit-play"], "a friendship adds 9 happiness", [(TUNING, "    happiness: 10, // what a finished visit adds", "    happiness: 9, // what a finished visit adds")]),
    m("coins-six", ["visit-play"], "the first friendship pays 6 coins", [(TUNING, "    coins: 5, // what the first friendship with a form pays", "    coins: 6, // what the first friendship with a form pays")]),
    m("pay-repeat-pays", ["visit-play"], "a repeat friendship pays the coins again", [(MEETING, "if (save.met.includes(visitor)) return { repeat: true };", "if (save.met.includes(visitor)) { /* paid again */ }")]),
    m("pay-no-log-line", ["visit-play"], "a friendship writes no log line", [(MEETING, "  logEvent(save, nowMs, `Made friends with ${formName(visitor)}`);\n", "")]),
    m("finish-puts-the-card-away", ["visit-play"], "the third heart ends the visit with no card", [(GAME, "m.card = { repeat: paid.repeat, shownAt: performance.now() };", "m.card = null;\n    this.meeting = null;")]),
    m("visitor-always-first", ["visit-play"], "the visitor is always the first creature of the list", [(MEETING, "return rng.pick(kinOf(stage)).id;", "return kinOf(stage)[0]!.id;")]),
    # the record (visit-touch)
    m("offer-marks-the-record", ["visit-touch"], "an offer marks the account's record, as a player's change", [(GAME, "    cue(meetingCue[result]);\n", "    cue(meetingCue[result]);\n    this.changed();\n")]),
    m("start-marks-the-record", ["visit-touch"], "starting a visit marks the account's record", [(GAME, 'this.meeting = newMeeting(c, this.meetRng(Math.floor(this.meetRand() * 2 ** 32)));\n    this.listeners.forEach((listener) => listener());\n    return "started";', 'this.meeting = newMeeting(c, this.meetRng(Math.floor(this.meetRand() * 2 ** 32)));\n    this.changed();\n    this.listeners.forEach((listener) => listener());\n    return "started";')]),
    m("leave-marks-the-record", ["visit-touch"], "leaving a visit marks the account's record", [(GAME, "    if (!this.meeting) return;\n    this.meeting = null;\n", "    if (!this.meeting) return;\n    this.meeting = null;\n    this.changed();\n")]),
    m("finish-marks-nothing", ["visit-touch"], "a finished visit marks nothing and saves nothing", [(GAME, "    m.card = { repeat: paid.repeat, shownAt: performance.now() };\n    this.changed();\n", "    m.card = { repeat: paid.repeat, shownAt: performance.now() };\n")]),
    # the Book (visit-book)
    m("book-cells-ignore-met-kid", ["visit-book"], "Kid Mode's Book cells show only the raised forms", [(BOOK, "<Cell id={id} found={shown.has(id)}", "<Cell id={id} found={found.has(id)}")], kid_only=True),
    m("book-cells-ignore-met-adult", ["visit-book"], "Adult Mode's Book cells show only the raised forms", [(BOOK, "<AdultCell id={id} found={shown.has(id)}", "<AdultCell id={id} found={found.has(id)}")]),
    m("count-line-counts-raised", ["visit-book"], "the count line counts the raised forms with Soft Mode on", [(BOOK, "{soft ? met : raised} of {bookTotal()}", "{raised} of {bookTotal()}")]),
    m("count-line-says-raised", ["visit-book"], "the count line says raised with Soft Mode on", [(BOOK, 'creatures {soft ? "met" : "raised"}', "creatures raised")]),
    m("card-words-swapped", ["visit-book"], "the Adult card says Raised for a met-only form and You met this one for a raised one", [(BOOK, "{raised.has(id) ? cardText.raised : cardText.met}", "{raised.has(id) ? cardText.met : cardText.raised}")]),
    m("secret-opens-after-met", ["visit-book"], "the secret adult's recipe opens once its parent was only met", [(BOOK, "raised={found} onClose={() => close(open)}", "raised={shown} onClose={() => close(open)}")]),
    m("cell-label-says-raised", ["visit-book"], "an Adult cell's name for a screen reader says raised with Soft Mode on", [(BOOK, "cellLabel(found, formName(id, soft), perfect, soft)", "cellLabel(found, formName(id, soft), perfect)")]),
    m("hint-reads-met", ["visit-book"], "the Kid Book's hints read the met forms too, so the forms that could grow from one get a hint", [(BOOK, "hint={hintFor(id, found)}", "hint={hintFor(id, shown)}")], kid_only=True),
    m("next-reads-met", ["visit-book"], "Next to find reads the met forms too, so it skips a kid that was only met", [(BOOK, "{adult && <NextLine found={found} />}", "{adult && <NextLine found={shown} />}")]),
    m("shown-ignores-met", ["visit-book"], "the shown set is the raised forms alone", [(BOOKDATA, "return new Set(isSoft(save) ? [...save.book, ...save.met] : save.book);", "return new Set(save.book);")]),
    # the picture and the dock (visit-fit)
    m("visitor-not-drawn", ["visit-fit"], "the visitor is never drawn", [(ARENA, "drawSprite(ctx, sprite, ARENA.foeX - size / 2, ARENA.feetY - size + bob, { flipX: true });", "")]),
    m("visitor-on-the-left", ["visit-fit"], "the visitor is drawn where the player's creature stands", [(ARENA, "ARENA.foeX - size / 2, ARENA.feetY - size + bob", "ARENA.meX - size / 2, ARENA.feetY - size + bob")]),
    m("visitor-drawn-before-the-visit", ["visit-fit"], "a visitor is drawn in the idle arena", [(STAGE, "game.meeting ? { formId: game.meeting.visitor, wish: game.meeting.card ? null : game.meeting.wish } : null", 'game.meeting ? { formId: game.meeting.visitor, wish: game.meeting.card ? null : game.meeting.wish } : { formId: "fogsag", wish: null }')]),
    m("hearts-too-far-apart", ["visit-fit"], "the hearts are 80 px apart, so the bar is wider than the dock", [(CSS, ".hearts {\n  display: inline-flex;\n  gap: 8px;\n}", ".hearts {\n  display: inline-flex;\n  gap: 80px;\n}")], size=SMALL),
    m("tray-runs-past-the-dock", ["visit-fit"], "the visit's five foods keep the shared tray's columns and run 4 px past the dock at 320", [(CSS, ".tray.offer {\n  grid-auto-columns: minmax(0, 1fr);\n}", ".tray.offer {\n}")], size=SMALL),
    m("visit-bar-taller-than-idle", ["visit-fit"], "the visit's tray has 60 px of padding under it, so the dock is taller during a visit than before it", [(CSS, ".tray.offer {\n  grid-auto-columns: minmax(0, 1fr);\n}", ".tray.offer {\n  grid-auto-columns: minmax(0, 1fr);\n  padding-bottom: 60px;\n}")]),
    m("friend-card-taller-than-idle", ["visit-fit"], "the friend card has 60 px of padding under it, so the dock is taller with the card up", [(CSS, ".result.friend {\n  gap: 16px;\n}", ".result.friend {\n  gap: 16px;\n  padding-bottom: 60px;\n}")]),
    m("two-hearts-drawn", ["visit-fit"], "the bar draws two hearts, not three", [(ARENABAR, "{Array.from({ length: tuning.befriend.hearts }, (_, i) => (", "{Array.from({ length: 2 }, (_, i) => (")]),
    m("leave-30px", ["visit-fit"], "the Leave button is 30 px high", [(CSS, ".btn.visit-leave {\n  min-height: 44px;", ".btn.visit-leave {\n  min-height: 30px;")]),
    # the ends (visit-ends)
    m("settings-end-the-visit", ["visit-ends"], "opening Settings ends the visit", [(APP, 'const openSettings = (): void => through("settings", () => setPanel("settings"));', 'const openSettings = (): void => through("settings", () => {\n    game.leaveMeeting();\n    setPanel("settings");\n  });')]),
    m("end-rule-soft-off", ["visit-ends"], "turning Soft Mode off leaves the visit open", [(GAME, "|| !isSoft(this.save) || meetingRefusal(c) !== null;", "|| meetingRefusal(c) !== null;")]),
    m("end-rule-refusal", ["visit-ends"], "a creature that fell asleep keeps its visit", [(GAME, "|| !isSoft(this.save) || meetingRefusal(c) !== null;", "|| !isSoft(this.save);")]),
    m("set-screen-keeps-the-visit", ["visit-ends"], "going to another screen leaves the visit open", [(GAME, "      this.meeting = null; // and a visit's hearts\n", "")]),
    m("leave-does-not-leave", ["visit-ends"], "the Leave button leaves nothing", [(ARENABAR, "    refocusVisit.current = true;\n    game.leaveMeeting();", "    refocusVisit.current = true;")]),
    m("focus-not-back-on-visit", ["visit-ends"], "focus is not put back on the Visit button after Leave or the card", [(ARENABAR, "      visitButton.current?.focus();", "")]),
    # keys and names (visit-keys)
    m("first-food-not-focused", ["visit-keys"], "starting a visit does not put focus on the first food", [(ARENABAR, "useEffect(() => first.current?.focus(), []);", "useEffect(() => undefined, []);")]),
    m("card-not-focused", ["visit-keys"], "the friend card does not take focus", [(ARENABAR, "useEffect(() => button.current?.focus(), []); // the third heart moves focus here", "useEffect(() => undefined, []);")]),
    m("food-name-without-offer", ["visit-keys"], "a food button's name is the food's alone, with no Offer", [(ARENABAR, "aria-label={`Offer ${foods[id].name}`}", "aria-label={foods[id].name}")]),
    m("leave-name-short", ["visit-keys"], "the Leave button's name is Leave", [(ARENABAR, 'aria-label="Leave the visit"', 'aria-label="Leave"')]),
    m("hearts-name-missing", ["visit-keys"], "the hearts have no name for a screen reader", [(ARENABAR, "aria-label={label ? `${n} of ${tuning.befriend.hearts} hearts` : undefined}", "aria-label={undefined}")]),
]

# Argued equivalent (every check must still pass): the same test of the setting written another way.
EQUIVALENT = [
    m("checkbox-checked-by-setting", ["settings-flip"], "the checkbox reads the saved setting itself, not through isSoft (the same test)", [(SETTINGS, "checked={isSoft(game.save)}", "checked={game.save.settings.softMode === true}")]),
    m("find-test-by-setting", ["dead-job"], "Find's test for the switch reads the saved setting itself, not through isSoft (the same test)", [(STAGE, FIND_SOFT, '    if (save.phase === "dead" && save.settings.softMode === true) return { ...spots.bed(side), size: side };')]),
    m("stars-read-met", ["visit-book"], "the Book's stars and the card's perfect mark read the shown forms, not the raised ones (the same while a perfect form is always a raised one: `awardPerfect` pushes the creature's own form, and `discover` puts it in the Book in the same step, sim.ts)", [(BOOK, "bookIds().filter((id) => found.has(id) && starred.has(id)).length", "bookIds().filter((id) => shown.has(id) && starred.has(id)).length"), (BOOK, "found={shown.has(id)} perfect={found.has(id) && starred.has(id)}", "found={shown.has(id)} perfect={shown.has(id) && starred.has(id)}"), (BOOK, "found={shown.has(open)} perfect={found.has(open) && starred.has(open)}", "found={shown.has(open)} perfect={shown.has(open) && starred.has(open)}")]),
    m("book-names-do-not-wrap", ["visit-book"], "a Book name does not wrap (the same while every real name fits on one line: the measurement above `.book-name` in app.css, all names on one line at 390, 360 and 320; the long-word case is `nickname-wider-than-cell`)", [(CSS, "  line-height: 1.2;\n  overflow-wrap: anywhere;\n}\n\n.book-hint {", "  line-height: 1.2;\n  white-space: nowrap;\n}\n\n.book-hint {")]),
]

# Not mutated, and not argued equivalent (no browser check sees them; docs/known-issues.md lists them):
#  - the evolve scene's second picture (the new form, fading in under a white tint): its colours are not exact, so no check reads them; the unit scan sees only that the file mentions softKey(.
#  - the dead-scene's y offset for the fell-asleep creature (`dead || softDead ? 0 : off.dy`): the checks' creature stands still when it runs out of care, so the pose offset is 0 either way.


class Infra(Exception):
    """A build, serve or fetch failed for one mutant (ERROR), or for the clean build (stop)."""


class Stop(Exception):
    """The run cannot go on: exit 2."""


ACTIVE = []  # servers started and not yet stopped; stopped in main's finally


def _on_term(signum, frame):
    raise KeyboardInterrupt


def stop_group(proc, grace=5):
    """Stop a process and anything in its process group (it was started with start_new_session)."""
    def send(sig):
        try:
            os.killpg(proc.pid, sig)
        except ProcessLookupError:
            pass
    send(signal.SIGTERM)
    try:
        proc.wait(timeout=grace)
    except subprocess.TimeoutExpired:
        send(signal.SIGKILL)
        proc.wait()
    send(signal.SIGKILL)  # children the leader left behind (no-op when none are left)


def run_group(cmd, cwd, log_path, timeout):
    """Run cmd in its own process group. Returns the exit code, or the string 'timeout' (the group is stopped)."""
    with open(log_path, "w", encoding="utf-8") as out:
        proc = subprocess.Popen(cmd, cwd=cwd, stdout=out, stderr=subprocess.STDOUT, start_new_session=True)
    try:
        return proc.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        stop_group(proc)
        return "timeout"
    except KeyboardInterrupt:
        stop_group(proc)
        raise


def read_bytes(p):
    with open(p, "rb") as f:
        return f.read()


def write_bytes(p, b):
    with open(p, "wb") as f:
        f.write(b)


def read_text(p):
    with open(p, encoding="utf-8", newline="") as f:
        return f.read()


def write_text(p, s):
    with open(p, "w", encoding="utf-8", newline="") as f:
        f.write(s)


def sha256_bytes(b):
    return hashlib.sha256(b).hexdigest()


def dist_manifest(dist):
    rows = []
    for root, _dirs, files in os.walk(dist):
        for name in files:
            p = os.path.join(root, name)
            rows.append((os.path.relpath(p, dist), sha256_bytes(read_bytes(p))))
    return sorted(rows)


def ensure_copy():
    """Make the copy the first time: the repo without node_modules, dist and .git, and node_modules symlinked to the real one."""
    if os.path.isdir(COPY):
        return
    print(f"creating copy {COPY}", flush=True)
    shutil.copytree(REAL, COPY, ignore=shutil.ignore_patterns("node_modules", "dist", ".git"))
    os.symlink(os.path.join(REAL, "node_modules"), os.path.join(COPY, "node_modules"))


# What the build reads. The copy is made once, so each of these must still equal the real one before and after a run.
BUILD_INPUTS = ["src", "public", "index.html", "vite.config.ts", "pwa-manifest.ts", "package.json"]


def copy_matches_real():
    """(True, '') when every build input of the copy equals the real one (diff -r prints nothing); else (False, the diff)."""
    ok, text = True, ""
    for name in BUILD_INPUTS:
        r = subprocess.run(["diff", "-r", os.path.join(REAL, name), os.path.join(COPY, name)], capture_output=True, text=True)
        if r.returncode != 0 or r.stdout != "":
            ok = False
            text += r.stdout + r.stderr
    return ok, text


def build(label):
    log_path = os.path.join(LOGS, f"build-{label}.log")
    rc = run_group(["npx", "vite", "build"], COPY, log_path, BUILD_TIMEOUT)
    if rc != 0:
        raise Infra(f"vite build ({label}) exit {rc}, log {log_path}")
    dist = os.path.join(COPY, "dist")
    if not os.path.isfile(os.path.join(dist, "index.html")):
        raise Infra(f"vite build ({label}) wrote no dist/index.html")
    with open(log_path, encoding="utf-8", errors="replace") as f:
        warn_lines = sum(1 for line in f if "warn" in line.lower())
    print(f"build {label}: ok ({warn_lines} output lines mention warn)", flush=True)
    return dist_manifest(dist)


def http_get(url):
    try:
        with urllib.request.urlopen(url, timeout=10) as r:
            return r.read()
    except OSError as e:
        raise Infra(f"GET {url}: {e}")


class Server:
    """vite preview of the copy's dist on PORT, in its own process group."""

    def __init__(self, label):
        self.label = label
        self.base = f"http://127.0.0.1:{PORT}"
        self.proc = None

    def start(self):
        try:
            socket.create_connection(("127.0.0.1", PORT), timeout=1).close()  # any listener counts, whatever it answers to "/"
        except OSError:
            pass  # nothing listens on the port: good
        else:
            # a server already on the port (left by an earlier run killed with SIGKILL): it would answer for the new one and never be stopped
            raise Stop(f"something already answers on {self.base}: stop it first (find it with `ss -ltnp | grep {PORT}`)")
        log_path = os.path.join(LOGS, f"preview-{self.label}.log")
        out = open(log_path, "w", encoding="utf-8")
        try:
            self.proc = subprocess.Popen(
                ["npx", "vite", "preview", "--outDir", "dist", "--host", "127.0.0.1",
                 "--port", str(PORT), "--strictPort"],
                cwd=COPY, stdout=out, stderr=subprocess.STDOUT, start_new_session=True)
        finally:
            out.close()  # the child keeps its own copy of the descriptor
        ACTIVE.append(self)
        deadline = time.time() + 60
        while time.time() < deadline:
            if self.proc.poll() is not None:
                raise Infra(f"vite preview exited early, log {log_path}")
            try:
                with urllib.request.urlopen(self.base + "/", timeout=2) as r:
                    if r.status == 200:
                        if self.proc.poll() is not None:  # our own process died while something else answered
                            raise Infra(f"vite preview exited while the port answered, log {log_path}")
                        return
            except OSError:
                pass
            time.sleep(0.5)
        raise Infra(f"vite preview not answering after 60 s, log {log_path}")

    def stop(self):
        if self.proc is not None:
            stop_group(self.proc)
            self.proc = None
        if self in ACTIVE:
            ACTIVE.remove(self)


def verify_serving(base, dist):
    """The server must serve the build in dist: the index and every js/css it names must match dist byte for byte."""
    index = http_get(base + "/")
    if index != read_bytes(os.path.join(dist, "index.html")):
        raise Infra("served / differs from dist/index.html (the server is not serving this build)")
    refs = re.findall(r'(?:src|href)="(/[^"]+\.(?:js|css))"', index.decode("utf-8", "replace"))
    if not refs:
        raise Infra("index.html names no js or css asset")
    for ref in refs:
        local = os.path.join(dist, ref.lstrip("/"))
        if not os.path.isfile(local):
            raise Infra(f"{ref} is named by index.html but is not in dist")
        if http_get(base + ref) != read_bytes(local):
            raise Infra(f"served {ref} differs from dist (the server is not serving this build)")
    return len(refs)


def run_checker(base, ids, modes, timeout, log_path, size):
    cmd = ["node", CHECKER, "--base", base, "--only", ",".join(ids), "--sizes", size]
    if modes:
        cmd += ["--modes", modes]
    rc = run_group(cmd, HERE, log_path, timeout)
    with open(log_path, encoding="utf-8", errors="replace") as f:
        return rc, f.read()


def verdict(rc, text, expect):
    if rc == "timeout":
        return "ERROR", "checker timed out"
    if rc == 0:
        return "SURVIVED", "checker exit 0"
    found = re.findall(r"^FAIL (\S+) \[[^\]]*\] (.*)$", text, re.M)
    fails = [i for i, _msg in found]
    if rc == 1:
        named = "FAIL " + ",".join(sorted(set(fails)))
        if any(f in expect for f in fails):
            msg = next(msg for i, msg in found if i in expect)  # the first message of an id the mutant had to break: read it, do not only count it
            return "CAUGHT", f"{named} :: {msg[:170]}"
        if fails:
            return "CAUGHT-BY-OTHER", named
        return "ERROR", "checker exit 1 with no FAIL line"
    return "ERROR", f"checker exit {rc}"


def target_rows():
    """For each mutant: (mutant, error or None, occurrence counts of each old in the copy's file)."""
    rows = []
    for m in MUTANTS:
        err, counts = None, []
        for f, old, _new in m["edits"]:
            n = read_text(os.path.join(COPY, f)).count(old)
            counts.append(n)
            if n != 1 and err is None:
                err = f"{f}: old text occurs {n} times (need exactly 1)"
        rows.append((m, err, counts))
    return rows


def apply_edits(m):
    for f, old, new in m["edits"]:
        p = os.path.join(COPY, f)
        text = read_text(p)
        n = text.count(old)
        if n != 1:
            raise Infra(f"{m['id']}: old text occurs {n} times in {f} at apply time")
        write_text(p, text.replace(old, new, 1))


def run_mutant(m):
    files = sorted({f for f, _o, _n in m["edits"]})
    originals = {f: read_bytes(os.path.join(COPY, f)) for f in files}
    server = None
    try:
        apply_edits(m)
        dist = os.path.join(COPY, "dist")
        build(m["id"])
        server = Server(m["id"])
        server.start()
        verify_serving(server.base, dist)
        modes = "kid" if m["kid_only"] else None
        log_path = os.path.join(LOGS, f"check-{m['id']}.log")
        ids = ALL_IDS if EQUIV_RUN else m["expect"]
        rc, text = run_checker(server.base, ids, modes, BASELINE_TIMEOUT if EQUIV_RUN else MUTANT_TIMEOUT, log_path, m["size"])
        return verdict(rc, text, m["expect"])
    except Infra as e:
        return "ERROR", str(e)
    finally:
        if server is not None:
            server.stop()
        for f, b in originals.items():
            write_bytes(os.path.join(COPY, f), b)


def print_targets(rows):
    print(f"{'id':<28} {'file':<22} {'expect':<16} {'modes':<6} {'old count':<10} status", flush=True)
    for m, err, counts in rows:
        files = ",".join(sorted({f.split('/')[-1] for f, _o, _n in m["edits"]}))
        status = "OK" if err is None else f"ERROR {err}"
        print(f"{m['id']:<28} {files:<22} {','.join(m['expect']):<16} {'kid' if m['kid_only'] else 'both':<6} "
              f"{','.join(str(c) for c in counts):<10} {status}", flush=True)


def coverage_problems():
    """Every check id the checker has must be named by at least one mutant (ALL_IDS is the checker's own list), and a mutant may name only real ids."""
    named = {i for m in MUTANTS for i in m["expect"]}
    problems = [f"no mutant must fail {i}" for i in ALL_IDS if i not in named]
    problems += [f"mutant {m['id']} expects {i}, which is not a check id" for m in MUTANTS for i in m["expect"] if i not in ALL_IDS]
    return problems


def run(args):
    gaps = coverage_problems()
    if gaps:
        raise Stop("coverage: " + "; ".join(gaps))
    if args.equivalents:
        if not EQUIVALENT:
            raise Stop("the EQUIVALENT list is empty: there is nothing for --equivalents to run (it would report RUN OK with no mutant checked)")
        MUTANTS[:] = EQUIVALENT  # (the coverage check above ran on the real list)
        global EQUIV_RUN
        EQUIV_RUN = True
    baseline_ids = ALL_IDS
    if args.only:
        wanted = args.only.split(",")
        unknown = [i for i in wanted if i not in {m["id"] for m in MUTANTS}]
        if unknown:
            raise Stop(f"--only names mutants that are not in the list being run: {unknown}")
        MUTANTS[:] = [m for m in MUTANTS if m["id"] in wanted]
        baseline_ids = sorted({i for m in MUTANTS for i in m["expect"]})  # (a by-hand run: the clean build is checked only on the ids these mutants name)
    if not args.check_targets:
        gen = subprocess.run([os.path.join(HERE, "gen-saves-soft.sh")], capture_output=True, text=True)
        if gen.returncode != 0:
            raise Stop("gen-saves-soft.sh failed:\n" + gen.stdout[-800:] + gen.stderr[-800:])
    ensure_copy()
    same, diff_text = copy_matches_real()
    if not same:
        raise Stop("the copy differs from the repo before the run (delete $VERIFY_OUT/soft-ui-copy to start again):\n" + diff_text)
    rows = target_rows()
    if args.check_targets:
        print_targets(rows)
        bad = [m["id"] for m, err, _c in rows if err is not None]
        print(f"targets: {len(rows) - len(bad)} of {len(rows)} OK", flush=True)
        return 0 if not bad else 1

    dist = os.path.join(COPY, "dist")
    base_log = os.path.join(LOGS, "baseline.log")
    try:
        m0 = build("clean-1")
        base = Server("baseline")
        base.start()
        verify_serving(base.base, dist)
        rc, text = run_checker(base.base, baseline_ids, None, BASELINE_TIMEOUT, base_log, SIZE)
        # a mutant that names its own window gets a clean run in that window first: a clean build that fails there would make every mutant of that window read as caught
        own = {}
        for mu in MUTANTS:
            if mu["size"] != SIZE:
                own.setdefault(mu["size"], set()).update(mu["expect"])
        own_runs = []
        for size, ids in sorted(own.items()):
            own_log = os.path.join(LOGS, f"baseline-{size}.log")
            own_runs.append((size, run_checker(base.base, sorted(ids), None, MUTANT_TIMEOUT, own_log, size)[0], own_log))
        base.stop()
    except Infra as e:
        raise Stop(f"clean build: {e}")
    last = text.strip().splitlines()[-1:] if text.strip() else ["(no output)"]
    print(f"baseline checker on the clean build: exit {rc}; last line: {last[0]}", flush=True)
    if rc != 0:
        raise Stop(f"the clean build fails its own checks: checker exit {rc} (log {base_log})")
    for size, own_rc, own_log in own_runs:
        print(f"clean build at {size} (the window some mutants name): exit {own_rc}", flush=True)
        if own_rc != 0:
            raise Stop(f"the clean build fails its checks at {size}: checker exit {own_rc} (log {own_log})")

    results = []
    for m, err, _c in rows:
        if err is not None:
            results.append((m, "ERROR", err))
            print(f"{m['id']}: ERROR ({err})", flush=True)
            continue
        v, detail = run_mutant(m)
        results.append((m, v, detail))
        print(f"{m['id']}: {v} ({detail})", flush=True)

    final_ok = True
    same, diff_text = copy_matches_real()
    if not same:
        final_ok = False
        print("final: the copy differs from the repo after the run:\n" + diff_text, flush=True)
    try:
        m1 = build("clean-2")
    except Infra as e:
        raise Stop(f"final clean rebuild: {e}")
    if m1 != m0:
        final_ok = False
        names = sorted(set(m0) ^ set(m1))
        print(f"final: dist differs from the first clean build; files that differ: {names}", flush=True)
    else:
        print(f"final: dist equals the first clean build ({len(m1)} files, names and hashes)", flush=True)

    print()
    print(f"{'id':<28} {'file':<22} {'expect':<16} {'verdict':<17} detail")
    for m, v, detail in results:
        files = ",".join(sorted({f.split('/')[-1] for f, _o, _n in m["edits"]}))
        print(f"{m['id']:<28} {files:<22} {','.join(m['expect']):<16} {v:<17} {detail}")
    counts = Counter(v for _m, v, _d in results)
    print(f"SUMMARY caught={counts['CAUGHT']} other={counts['CAUGHT-BY-OTHER']} "
          f"survived={counts['SURVIVED']} error={counts['ERROR']} of {len(results)}", flush=True)
    ok = (counts["SURVIVED"] if args.equivalents else counts["CAUGHT"]) == len(results) and final_ok
    print("RUN OK" if ok else "RUN NOT OK", flush=True)
    return 0 if ok else 1


def main():
    ap = argparse.ArgumentParser(description="Mutation runner for Soft Mode's screen checks.")
    ap.add_argument("--check-targets", action="store_true",
                    help="only verify that each old text occurs exactly once in the copy, and print the table")
    ap.add_argument("--only", help="run only these mutants (ids, comma separated), with the clean baseline on the check ids they name: for a by-hand look; not a counted run")
    ap.add_argument("--equivalents", action="store_true", help="run the EQUIVALENT mutants instead: each must leave every check passing (SURVIVED)")
    args = ap.parse_args()
    assert PORT in range(4180, 4190), "this runner may use only ports 4180-4189"
    os.makedirs(LOGS, exist_ok=True)
    signal.signal(signal.SIGTERM, _on_term)
    try:
        return run(args)
    except KeyboardInterrupt:
        print("interrupted: servers stopped; any file under edit was restored", flush=True)
        return 130
    except Stop as e:
        print(f"STOP: {e}", flush=True)
        return 2
    finally:
        for s in list(ACTIVE):
            s.stop()


if __name__ == "__main__":
    sys.exit(main())
