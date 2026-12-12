#!/usr/bin/env python3
"""Mutation runner for the SCREEN side of Legacy (Broodkeep, A4.5, docs/adult-a4-plan.md section 18): the gift card (its words, its keys and focus, who sees it), choosing a gift and what it
changes (the colour in the room, the strength and the toy's notes, the saved game), "Decide later" and "No gift", the Book's line, button and receipts, the retire card's extra lines, the
colour in the room, the habitat, the arena and the Book's pictures (and the cache names they sit under), a sick or hatted creature in colour, Kid Mode's untouched Book, and the layout and the
touch behaviour of the card. The rules and the words (who earns which gift, the hue swap, the loader) are the unit runner's: mutate-legacy-unit.py.

Works only on a copy of the repo at $VERIFY_OUT/legacy-ui-copy (never the real repo).
Each mutant is one or more exact text replaces in the copy. The copy is rebuilt, served by
`vite preview` on port 4188 (the only port this runner uses; 4180-4189 are reserved for the mutation runners), and
the browser checker legacy-browser.mjs runs with only the check ids that the mutant must break, at the window size the mutant names.

Usage:
  python3 mutate-legacy-ui.py    --check-targets   verify each `old` occurs exactly once in the copy; print the table
  python3 mutate-legacy-ui.py    --check-targets --equivalents   the same for the EQUIVALENT list (a displaced one is only found this way)
  python3 mutate-legacy-ui.py                      clean baseline, every mutant, final clean rebuild
  python3 mutate-legacy-ui.py    --equivalents     clean baseline, then the EQUIVALENT mutants: every check must still pass (SURVIVED) for the run to be OK
  python3 mutate-legacy-ui.py    --only id1,id2    by hand: only these mutants (with --equivalents: from the EQUIVALENT list), the clean baseline only on the ids they name

Exit codes: 0 every mutant CAUGHT (with --equivalents: every one SURVIVED) and the final checks pass; 1 some mutant not as expected, or a final check
failed; 2 the run stopped (copy out of sync, clean build failed its own checks, build or serve broke).

Edge cases this runner handles (each is a path in the code, not only a happy path):
  - an `old` text that occurs 0 or 2+ times: that mutant is ERROR and is not applied
  - a build that breaks for one mutant: ERROR for that mutant, the file is restored
  - a checker that hangs: killed by process group after 4 minutes, ERROR
  - a served page that is not the build just made: the run refuses to count that mutant (ERROR)
  - a server already answering on the port before ours starts: the run stops (exit 2) instead of testing the wrong server
  - the clean-build baseline runs every check id at ONE size (360x640@2, both modes where a check has both); a mutant runs only the ids it must break, at its own size: the
    all-sizes proof for the clean build is a separate full run of legacy-browser.mjs (run-legacy.sh). A mutant that names another size (320x568@2, 740x360@2) first gets a
    clean run of its ids at that size; a failure there stops the run (exit 2) before any mutant is counted
  - Ctrl-C or SIGTERM mid-mutant: the file under edit is restored in a `finally`, servers are stopped
  - a checker exit 1 whose FAIL lines name only other ids: CAUGHT-BY-OTHER, not CAUGHT
  - a checker exit 1 with no FAIL line at all: ERROR (a crash that looks like a failure)
  - a checker exit 0 on a mutant: SURVIVED
  - the final clean rebuild must match the first clean build (file names and hashes) and the copy's
    src/ must match the real src/ (diff -r empty), else the run is not OK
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
COPY = os.path.join(VERIFY_OUT, "legacy-ui-copy")
CHECKER = os.path.join(HERE, "legacy-browser.mjs")
LOGS = os.path.join(VERIFY_OUT, "mutate-legacy-ui-logs")
PORT = 4188  # ports 4180-4189 are the mutation runners'; this one uses 4188 only
SIZE = "360x640@2"
SMALL = "320x568@2"  # the window where a text or a star that is too wide for its box shows
BUILD_TIMEOUT = 600
BASELINE_TIMEOUT = 1500
MUTANT_TIMEOUT = 240

ALL_IDS = [
    "card-words", "card-kid", "card-focus", "choose-colour", "choose-others", "later-none", "book-pass-on", "book-lines", "book-face", "retire-lines", "flow", "haul-first",
    "pre-a45", "screens", "screens-sick-hat", "fit-card", "fit-book", "gift-touch",
]
SIDE = "740x360@2"  # a phone on its side: the card is taller than the window

CARD = "src/ui/GiftCard.tsx"
GAME = "src/ui/game.ts"
BOOK = "src/ui/BookPanel.tsx"
CSS = "src/ui/app.css"
SCENE = "src/art/scene.ts"
HAB = "src/art/habitat.ts"
ARENA = "src/art/arena.ts"
FACE = "src/art/face.ts"
ACT = "src/game/actions.ts"
LEG = "src/game/legacy.ts"
STATE = "src/game/state.ts"

# Text that more than one place repeats is anchored on a neighbour.
PICK_CLICK = "onClick={() => game.passGift(offer.kind)}"
LATER_CLICK = "onClick={() => game.putGiftOff()}"
NONE_CLICK = "onClick={() => game.act((save, now) => declineGift(save, now))}"
LIFE_BUTTON_CSS = ".btn.gift-pick,\n.gift-row {\n  display: flex;\n  align-items: center;\n  gap: 12px;\n  width: 100%;\n  min-height: 64px;"
CARD_CSS = ".gift-card {\n  width: min(420px, 100%);\n  max-height: 100%;\n  overflow-y: auto;\n  overscroll-behavior: contain;\n  touch-action: pan-y;"
BODY_LOCK_CSS = "body:has(.gift) {\n  overflow: hidden;\n}"
GIFT_TOUCH_CSS = "  background: rgba(18, 12, 32, 0.78);\n  overscroll-behavior: contain;\n  touch-action: none;\n"
FACE_RETIRE_WHO = '{formId && <Face formId={formId} colour={colour} soft={isSoft(game.save)} />}\n          <p class="hint">'
SCENE_KEY = '${hat ? `:${hat}` : ""}${colourKey(rc)}${softKey(soft)}`, tint);'
HAB_KEY = '${hat ? `:${hat}` : ""}${colourKey(rc)}${softKey(soft)}`, tint);'
ARENA_IDLE = "faceSprite(form, kind, blink ? 0 : (frame as 0 | 1), null, rc, soft), `form:${form.id}:${kind}:${blink ? 0 : frame}${colourKey(rc)}${softKey(soft)}`);"


# edits: (file, old, new), applied in order. `old` must occur exactly once in that file of the copy.
# expect: check ids, one of which must FAIL for the mutant to count as caught. kid_only: the checker runs --modes kid. size: the window the checker runs at.
def m(id, expect, what, edits, size="360x640@2", kid_only=False):
    return dict(id=id, expect=expect, kid_only=kid_only, size=size, what=what, edits=edits)


MUTANTS = [
    # the card's words
    m("card-has-no-dates", ["card-words"], "the card does not say when the life began and ended", [(CARD, "          {lifeDates(life)}\n", "")]),
    m("card-has-no-star", ["card-words"], "a Perfect life's card has no star", [(CARD, '{life.perfect === true && (\n            <span class="gift-star"', '{false && (\n            <span class="gift-star"')]),
    m("gold-words-missing", ["card-words"], "the colour's row does not say the colour is gold", [(CARD, '+ (life.perfect === true ? ` ${legacyText.perfectColour}` : "")', '+ ""')]),
    m("unearned-gift-is-a-button", ["card-words"], "every gift is a button, earned or not", [(CARD, "{offer.earned ? (", "{true ? (")]),
    m("unearned-words-missing", ["card-words"], "a gift the life did not earn does not say what it needed", [(CARD, "{legacyText.unearned(offer.kind, life)}", '{""}')]),
    m("card-is-not-modal", ["card-words"], "the card does not say it is modal", [(CARD, ' aria-modal="true"', "")]),
    m("card-has-no-name", ["card-words"], "the card's dialog has no name", [(CARD, " aria-label={legacyText.heading(name)}", "")]),
    # who sees it
    m("kid-gets-the-card", ["card-kid"], "a Kid Mode creature with a gift waiting is shown the card", [(GAME, "return isAdultMode(this.save) && this.save.phase === \"alive\" && !!c && !c.legacy && waitingLife(this.save) !== null;", 'return this.save.phase === "alive" && !!c && !c.legacy && waitingLife(this.save) !== null;')], kid_only=True),
    m("kid-book-says-the-gift", ["card-kid"], "the Kid Mode Book has the gift line", [(BOOK, "{adult && <GiftLine game={game} onClose={onClose} />}", "<GiftLine game={game} onClose={onClose} />")], kid_only=True),
    m("kid-lives-say-what-they-gave", ["card-kid"], "the Kid Mode lives list says what each life passed on", [(BOOK, "{adult && life.passed && (", "{life.passed && (")], kid_only=True),
    # keys and focus
    m("focus-not-given-to-the-card", ["card-focus"], "the first gift is not focused when the card shows", [(CARD, '    card.current?.querySelector<HTMLButtonElement>("button.gift-pick")?.focus(); // the first gift the life earned (the colour, always)\n', "")]),
    m("focus-goes-to-decide-later", ["card-focus"], "Decide later is focused, not the first gift", [(CARD, 'querySelector<HTMLButtonElement>("button.gift-pick")?.focus()', 'querySelector<HTMLButtonElement>(".gift-actions button")?.focus()')]),
    m("card-has-no-tab-trap", ["card-focus"], "Tab walks out of the card into the page behind it", [(CARD, '    document.addEventListener("keydown", trap);\n', "")]),
    m("trap-forgets-shift-tab", ["card-focus"], "Shift+Tab from the first gift walks out of the card", [(CARD, "} else if (e.shiftKey && here === first) {", "} else if (false && e.shiftKey && here === first) {")]),
    m("trap-ignores-a-focus-left-on-the-page", ["card-focus"], "after a click on the dim part Tab walks on into the page behind the card", [(CARD, "if (!here || !card.current?.contains(here)) {", "if (false) {")]),
    m("card-covers-the-hatch-scene", ["flow"], "the card is not held back by a hatch scene", [(GAME, "this.decor !== null || this.sceneOn() || this.save.hauls.length > 0", "this.decor !== null || this.save.hauls.length > 0")]),
    m("card-returns-in-the-scene-tail", ["flow"], "the card is let back at 1.8 s of the 2.6 s hatch scene, over the shells and the hop", [(GAME, "return this.view.moment !== null || sceneDue(this.view, this.save);", "return (this.view.moment !== null && this.view.moment.time < 1.8) || sceneDue(this.view, this.save);")]),
    m("scene-end-wakes-nobody", ["flow"], "the screens are not woken when a scene ends, so the card does not come back (after the clock jump that hatches the egg no tick moves time: simulateTo returns 0, so changed() is not called, and this flow has no initiative or field visit to wake them)", [(GAME, "    this.sceneWas = on;\n    this.listeners.forEach((listener) => listener());", "    this.sceneWas = on;\n    if (on) this.listeners.forEach((listener) => listener());")]),
    # choosing
    m("colour-button-passes-the-strength", ["choose-colour"], "every gift on the card passes the strength", [(CARD, PICK_CLICK, 'onClick={() => game.passGift("stat")}')]),
    m("toy-button-passes-the-colour", ["choose-others"], "the toy passes the colour", [(CARD, PICK_CLICK, 'onClick={() => game.passGift(offer.kind === "toy" ? "tint" : offer.kind)}')]),
    m("passing-says-nothing", ["choose-others"], "no note over the room says what was given", [(GAME, "this.say(legacyText.passed(kind, formName(c.legacy.from, isSoft(this.save)), c.legacy.stat));", "void 0;")]),
    m("loader-drops-the-gift", ["choose-colour"], "the loader forgets the creature's gift", [(STATE, "    if (legacy) value.creature.legacy = legacy;\n    else delete value.creature.legacy;", "    delete value.creature.legacy;")]),
    # putting off and setting aside
    m("later-sets-the-gift-aside", ["later-none"], "Decide later throws the gift away for good", [(CARD, LATER_CLICK, NONE_CLICK)]),
    m("no-gift-only-puts-it-off", ["later-none"], "No gift only puts the card off until a reload", [(CARD, NONE_CLICK, LATER_CLICK)]),
    m("later-does-not-hide-the-card", ["later-none", "book-pass-on"], "Decide later leaves the card up", [(GAME, "this.giftLaterFor = this.save.creature?.bornAt ?? null;", "this.giftLaterFor = null;")]),
    m("book-cannot-bring-the-card-back", ["book-pass-on"], "the Book's button does not bring the card back after Decide later", [(GAME, "askForGift(): void {\n    this.giftLaterFor = null;", "askForGift(): void {\n    this.giftLaterFor = this.giftLaterFor;")]),
    m("book-button-leaves-the-book-open", ["book-pass-on"], "the Book's button does not close the Book", [(BOOK, "game.askForGift();\n          onClose();", "game.askForGift();")]),
    m("card-waits-for-nothing", ["haul-first"], "the card shows over the welcome-back card", [(GAME, "this.decor !== null || this.sceneOn() || this.save.hauls.length > 0 || this.menuOpen || this.view.snack !== null;\n  }\n\n  // A hatch or evolve scene is playing", "this.decor !== null || this.sceneOn() || this.menuOpen || this.view.snack !== null;\n  }\n\n  // A hatch or evolve scene is playing")]),
    # the Book
    m("book-never-says-the-gift", ["book-lines"], "the Book does not say what the creature was given", [(BOOK, "  if (c?.legacy) {", "  if (false && c?.legacy) {")]),
    m("lives-swatch-missing", ["book-lines"], "a life that passed on its colour shows no swatch", [(BOOK, '{life.passed === "tint" && <span class="gift-swatch small"', '{false && <span class="gift-swatch small"')]),
    m("lives-swatch-is-always-yellow", ["book-lines"], "every swatch is the same yellow", [(BOOK, 'style={{ background: legacyColour({ legacy: legacyOf(life, "tint") }) ?? undefined }}', 'style={{ background: "#f0b838" }}')]),
    # the retire card
    m("retire-card-says-the-gift-to-kids", ["retire-lines"], "the Kid Mode retire card has the gift line", [(BOOK, '{adult && <p class="hint retire-gift">{legacyText.retireGift(status.name)}</p>}', '<p class="hint retire-gift">{legacyText.retireGift(status.name)}</p>')]),
    m("retire-card-warns-kids-of-an-older-gift", ["retire-lines"], "the Kid Mode retire card warns of an older gift", [(BOOK, "const older = adult ? waitingLife(game.save) : null;", "const older = waitingLife(game.save);")]),
    m("retire-card-never-warns-of-an-older-gift", ["retire-lines"], "the Adult Mode retire card never warns of an older gift", [(BOOK, '{older && <p class="hint retire-older">', '{false && <p class="hint retire-older">')]),
    m("retire-keeps-the-older-gift-waiting", ["retire-lines"], "a retire leaves the older unclaimed gift waiting", [(ACT, "    if (older.waiting !== true) continue;\n    delete older.waiting;", "    if (older.waiting !== true) continue;")]),
    m("retire-leaves-no-gift-waiting", ["flow", "retire-lines"], "a retire never leaves a gift waiting", [(ACT, "    ...(isAdultSave(save) ? { waiting: true as const } : {}),", "")]),
    m("kid-retire-leaves-a-gift-waiting", ["retire-lines"], "a Kid Mode retire leaves a gift waiting too", [(ACT, "    ...(isAdultSave(save) ? { waiting: true as const } : {}),", "    waiting: true as const,")]),
    m("the-newest-life-always-waits", ["pre-a45"], "a save with no waiting gift is shown its newest life's gift", [(LEG, "return save.retired.find((life) => life.waiting === true) ?? null;", "return save.retired[save.retired.length - 1] ?? null;")]),
    # the Book's picture
    m("book-picture-of-the-creature-is-plain", ["book-face"], "the Book's picture of the creature does not wear its colour", [(BOOK, FACE_RETIRE_WHO, '{formId && <Face formId={formId} soft={isSoft(game.save)} />}\n          <p class="hint">')]),
    m("book-picture-id-ignores-the-colour", ["book-face"], "the Book's pictures of a form share one cache name, coloured or not", [(BOOK, "id={`book:face:${formId}${colourKey(colour)}${softKey(soft)}`}", "id={`book:face:${formId}${softKey(soft)}`}")]),
    m("lives-row-wears-the-creatures-colour", ["book-face"], "a completed life's picture wears the living creature's colour", [(BOOK, "<Face formId={life.formId} soft={isSoft(game.save)} />", "<Face formId={life.formId} colour={legacyColour(game.save.creature)} soft={isSoft(game.save)} />")]),
    # the colour on every screen
    m("room-picture-is-plain", ["choose-colour", "screens"], "the room draws the plain picture under the colour's key", [(SCENE, "const picture = faceSprite(form, kind, frame, hat, rc, soft);", "const picture = faceSprite(form, kind, frame, hat, null, soft);")]),
    m("room-key-ignores-the-colour", ["choose-colour", "screens"], "the room's picture is cached without the colour in its key", [(SCENE, SCENE_KEY, '${hat ? `:${hat}` : ""}${softKey(soft)}`, tint);')]),
    m("habitat-picture-is-plain", ["screens"], "the habitat draws the plain picture", [(HAB, "const picture = faceSprite(form, kind, frame, hat, rc, soft);", "const picture = faceSprite(form, kind, frame, hat, null, soft);")]),
    m("habitat-key-ignores-the-colour", ["screens"], "the habitat's picture is cached without the colour in its key", [(HAB, HAB_KEY, '${hat ? `:${hat}` : ""}${softKey(soft)}`, tint);')]),
    m("arena-picture-is-plain", ["screens"], "the arena draws the plain picture (the fifth argument of faceSprite, the colour, is null; its key still names the colour)", [(ARENA, ARENA_IDLE, "faceSprite(form, kind, blink ? 0 : (frame as 0 | 1), null, null, soft), `form:${form.id}:${kind}:${blink ? 0 : frame}${colourKey(rc)}${softKey(soft)}`);")]),
    m("arena-key-ignores-the-colour", ["screens"], "the arena's picture is cached without the colour in its key", [(ARENA, ARENA_IDLE, "faceSprite(form, kind, blink ? 0 : (frame as 0 | 1), null, rc, soft), `form:${form.id}:${kind}:${blink ? 0 : frame}${softKey(soft)}`);")]),
    m("hat-is-put-on-the-plain-body", ["screens-sick-hat"], "a hat is drawn on the plain body, not the coloured one", [(FACE, "withHat(faceSprite(form, kind, frame, null, recolour, soft), hat,", "withHat(faceSprite(form, kind, frame, null, null, soft), hat,")]),
    m("hat-pictures-share-one-name", ["screens-sick-hat"], "the plain and the coloured picture with a hat share one cache name", [(FACE, "const hatKey = `${key}:${hat}`;", "const hatKey = `${form.id}:${kind}:${rows === form.idle ? 0 : 1}:${hat}`;")]),
    m("sick-green-is-dropped-under-a-colour", ["screens-sick-hat"], "a sick creature that wears a colour is not tinted", [(SCENE, '        : c.sick && !softDead // (a creature that died sick would otherwise keep the green tint while it sleeps)\n          ? { color: "#7bdc6a", amount: 0.4 }', '        : c.sick && !softDead && !rc\n          ? { color: "#7bdc6a", amount: 0.4 }')]),
    # the layout of the card
    m("card-is-420-wide", ["fit-card"], "the card is at least 420 px wide, whatever the window (a plain `width: 420px` is card-is-420-wide-plain in --equivalents: it must pass, because the flex item shrinks to the window)", [(CSS, ".gift-card {\n  width: min(420px, 100%);", ".gift-card {\n  min-width: 420px;\n  width: min(420px, 100%);")], size=SMALL),
    m("gift-button-is-short", ["fit-card"], "the gifts' buttons are 30 px high", [(CSS, LIFE_BUTTON_CSS, LIFE_BUTTON_CSS.replace("min-height: 64px;", "min-height: 20px;\n  height: 30px;\n  overflow: hidden;"))]),
    m("card-is-taller-than-the-window", ["fit-card"], "the card has no maximum height", [(CSS, CARD_CSS, CARD_CSS.replace("  max-height: 100%;\n", ""))], size=SIDE),
    m("card-does-not-scroll", ["fit-card"], "the card does not scroll when the window is short", [(CSS, CARD_CSS, CARD_CSS.replace("overflow-y: auto;", "overflow-y: visible;"))], size=SIDE),
    m("worn-line-does-not-wrap", ["fit-book"], "the Book's gift line runs on one line past the window", [(CSS, ".gift-worn {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n}", ".gift-worn {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  white-space: nowrap;\n}")], size=SMALL),
    m("receipt-does-not-wrap", ["fit-book"], "a completed life's receipt runs on one line past the window", [(CSS, ".book-life-gave {\n  font-size: 0.85rem;\n  color: var(--ink-soft);\n  overflow-wrap: anywhere;\n}", ".book-life-gave {\n  font-size: 1.6rem;\n  color: var(--ink-soft);\n  white-space: nowrap;\n}")], size=SMALL),
    # the finger
    m("page-moves-behind-the-card", ["gift-touch"], "the page behind the card scrolls under a finger (no body lock, the dim part takes touch)", [(CSS, BODY_LOCK_CSS, BODY_LOCK_CSS.replace("overflow: hidden;", "overflow: auto;")), (CSS, GIFT_TOUCH_CSS, GIFT_TOUCH_CSS.replace("touch-action: none;", "touch-action: auto;"))], size=SMALL),
    m("card-ignores-a-finger", ["gift-touch"], "a finger cannot scroll the card", [(CSS, CARD_CSS, CARD_CSS.replace("touch-action: pan-y;", "touch-action: none;"))], size=SIDE),
]

# Equivalent (not in the counted list: each is argued from the code and `--equivalents` applies each one, exiting 0 only when every check still passes, which is the proof that the argument holds):
#  - the body lock removed ALONE: the dim part still takes no touch (touch-action: none) and the card's overscroll-behavior stops a scroll chaining out of it, so a finger cannot move the page.
#  - the dim part's touch-action: none removed ALONE: the body is locked (overflow: hidden), so the page has nothing to scroll.
#  - the card's width as a plain 420px instead of min(420px, 100%): a flex item shrinks to the window (card-is-420-wide-plain; the counted mutant is min-width: 420px).
#  - overscroll-behavior: contain removed from the card ALONE and from the dim part ALONE: the body lock and touch-action: none each already keep the page still.
EQUIVALENT = [
    m("body-lock-removed-alone", ["gift-touch"], "the body is not locked while the card is up (the dim part and the card still guard)", [(CSS, BODY_LOCK_CSS, BODY_LOCK_CSS.replace("overflow: hidden;", "overflow: auto;"))], size=SMALL),
    m("dim-part-takes-touch-alone", ["gift-touch"], "the dim part takes touch (the body is still locked)", [(CSS, GIFT_TOUCH_CSS, GIFT_TOUCH_CSS.replace("touch-action: none;", "touch-action: auto;"))], size=SMALL),
    m("card-chains-alone", ["gift-touch"], "the card lets a scroll chain out of it (the dim part and the body still guard)", [(CSS, CARD_CSS, CARD_CSS.replace("  overscroll-behavior: contain;\n", ""))], size=SIDE),
    m("card-is-420-wide-plain", ["fit-card"], "the card is 420 px wide with no min() (a flex item shrinks to the window, so nothing changes at 320 px)", [(CSS, ".gift-card {\n  width: min(420px, 100%);", ".gift-card {\n  width: 420px;")], size=SMALL),
    m("dim-part-chains-alone", ["gift-touch"], "the dim part lets a scroll chain (the body is still locked)", [(CSS, GIFT_TOUCH_CSS, GIFT_TOUCH_CSS.replace("  overscroll-behavior: contain;\n", ""))], size=SMALL),
]

# Not mutated, and NOT argued equivalent (no check sees them; they are looked at on the contact sheet and listed in docs/known-issues.md, section Legacy, A4.5):
#  - the arena's fight picture (arena.ts drawFighter) and the hatch and evolve scenes (moment.ts) wearing the colour: a fight and a scene need a running game state no check here sets up.
#  - the happy hop and the heart after a gift (they play on a timer the page measures only by sight).
#  - App telling the game a panel is open (setMenuOpen): with the panel up the card is hidden by the App itself.
#  - the card's picture of each gift (swatch or icon): no check reads a picture's pixels on the card.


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
    fails = re.findall(r"^FAIL (\S+)", text, re.M)
    if rc == 1:
        named = "FAIL " + ",".join(sorted(set(fails)))
        if any(f in expect for f in fails):
            return "CAUGHT", named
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
        rc, text = run_checker(server.base, m["expect"], modes, MUTANT_TIMEOUT, log_path, m["size"])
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
    """Every check id the checker has must be named by at least one mutant, and ALL_IDS here must be the checker's own list."""
    with open(CHECKER, encoding="utf-8") as f:
        text = f.read()
    block = re.search(r"const META = \{(.*?)\n\};", text, re.S)
    theirs = re.findall(r'^  "?([a-z0-9-]+)"?:', block.group(1), re.M) if block else []
    problems = []
    if theirs != ALL_IDS:
        problems.append(f"ALL_IDS differs from the checker's list: {sorted(set(theirs) ^ set(ALL_IDS))}")
    named = {i for m in MUTANTS for i in m["expect"]}
    problems += [f"no mutant must fail {i}" for i in ALL_IDS if i not in named]
    problems += [f"mutant {m['id']} expects {i}, which is not a check id" for m in MUTANTS for i in m["expect"] if i not in ALL_IDS]
    return problems


def run(args):
    gaps = coverage_problems()
    if gaps:
        raise Stop("coverage: " + "; ".join(gaps))
    if args.equivalents:
        MUTANTS[:] = EQUIVALENT  # (the coverage check above ran on the real list)
    baseline_ids = ALL_IDS
    if args.only:
        wanted = args.only.split(",")
        unknown = [i for i in wanted if i not in {m["id"] for m in MUTANTS}]
        if unknown:
            raise Stop(f"--only names mutants that are not in the list being run: {unknown}")
        MUTANTS[:] = [m for m in MUTANTS if m["id"] in wanted]
        baseline_ids = sorted({i for m in MUTANTS for i in m["expect"]})  # (a by-hand run: the clean build is checked only on the ids these mutants name)
    if not args.check_targets:
        gen = subprocess.run([os.path.join(HERE, "gen-saves-legacy.sh")], capture_output=True, text=True)
        if gen.returncode != 0:
            raise Stop("gen-saves-legacy.sh failed:\n" + gen.stdout[-800:] + gen.stderr[-800:])
    ensure_copy()
    same, diff_text = copy_matches_real()
    if not same:
        raise Stop("the copy differs from the repo before the run (delete $VERIFY_OUT/legacy-ui-copy to start again):\n" + diff_text)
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
    ap = argparse.ArgumentParser(description="Mutation runner for the Legacy screen checks (A4.5).")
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
