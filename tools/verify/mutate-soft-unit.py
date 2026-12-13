#!/usr/bin/env python3
# Mutation runner for the RULES of Soft Mode (Broodkeep, docs/soften-plan.md sections 4 and 5, "Unit"): the switch and its save, the soft face (the stamp, the iris, the cache), the nickname and the words tables, the HUD
# text, the name a player reads, the idle device's rule for the account, and the sound's cue for a creature that ran out of care. The screen side (the Settings checkbox, the pictures and the cache id of every place
# a creature is drawn, the Book's names and fit) is the UI runner's: mutate-soft-ui.py. A name that is in both runners is one fault mutated once in each; each runner catches it by its own named check.
#
# It works on a COPY of the repo (soft-unit-copy/), never on the real tree. Each mutant is one exact text replace whose `old` must occur exactly once in its file. Only the test file named in
# `expect_file` runs per mutant: a mutant counts only when ITS named test fails, so the rest of the suite cannot change the verdict. The baseline runs the WHOLE suite, which must pass
# unchanged. `--equivalents` runs the whole suite for each EQUIVALENT mutant.
#
#   python3 mutate-soft-unit.py --list   checks each `old` occurs once in the real files (the EQUIVALENT ones too) and each expected title is a test's title, prints the table, runs no tests
#   python3 mutate-soft-unit.py          makes a fresh copy, runs the baseline, then every mutant, then checks the copy
#   python3 mutate-soft-unit.py --only id1,id2   the same, for these mutants only
#   python3 mutate-soft-unit.py --equivalents    runs the EQUIVALENT list (the mutants argued to change nothing) instead: exit 0 only when every one of them leaves every test passing
#
# Exit: 0 every mutant CAUGHT; 1 some mutant not CAUGHT (or an occurrence count is not 1); 2 baseline failed, the copy differs at the end, or an unknown or empty --only id.
# With --equivalents the codes are reversed for the mutants: 0 when every one of them SURVIVED (changed nothing), 1 when one is caught or fails any test; 2 as above.
# The machinery below the lists is the one of mutate-sound-unit.py, unchanged but for the names and for `titles_of`, which also reads the title of an `it.each(table)("title")`.
import argparse
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
REAL = os.path.abspath(os.path.join(HERE, "..", ".."))  # the repo this file is in
# Everything this runner makes (the copy, the logs) goes to VERIFY_OUT, never into the repo.
VERIFY_OUT = os.environ.get("VERIFY_OUT") or os.path.join(tempfile.gettempdir(), "broodkeep-verify")
COPY = os.path.join(VERIFY_OUT, "soft-unit-copy")
ORIG = os.path.join(VERIFY_OUT, "soft-unit-orig")
OUT = os.path.join(VERIFY_OUT, "soft-unit-out")
T_SOFT = "tests/soft.test.ts"
T_WORDS = "tests/soft-words.test.ts"
T_FACE = "tests/face.test.ts"
T_RECOLOUR = "tests/recolour.test.ts"
T_CLOUD = "tests/cloud-sync.test.ts"
T_LISTEN = "tests/sound-listen.test.ts"
T_GAME = "tests/sound-game.test.ts"
TESTS = [T_SOFT, T_WORDS, T_FACE, T_RECOLOUR, T_CLOUD, T_LISTEN, T_GAME]
BASELINE = []  # the whole suite
VITEST_ARGS = ["--cache=false", "--fsModuleCache=false", "--reporter=json"]
TEST_FILE = T_SOFT
TIMEOUT_S = 600
EQUIV_MODE = False

F_SWITCH = "src/game/soft.ts"
F_FACE = "src/art/face.ts"
F_PATTERNS = "src/data/face-patterns.json"
F_SOFT = "src/data/soft.ts"
F_STATE = "src/game/state.ts"
F_SYNC = "src/sync/sync.ts"
F_LISTEN = "src/audio/listen.ts"
F_GAMEUI = "src/ui/game.ts"
F_HUD = "src/game/hud.ts"
F_RETIRE = "src/game/retire.ts"
F_FORECAST = "src/game/forecast.ts"
F_ADULTHUD = "src/ui/AdultHud.tsx"
F_PICKER = "src/ui/Picker.tsx"
F_FPANEL = "src/ui/ForecastPanel.tsx"
F_TRAIN = "src/ui/TrainGame.tsx"
F_BOOK = "src/ui/BookPanel.tsx"


def mut(id, file, old, new, expect, test=T_SOFT, also=()):
    # `also`: more (old, new) replaces in the same file, applied after the first; each `old` must occur exactly once too (for a mutant that needs two edits at once)
    return dict(id=id, file=file, old=old, new=new, expect=expect, expect_file=test, also=tuple(also))


# Test titles (substrings of the full test names)
SWITCH_OFF = "is off, like Adult Mode's setting"
ROUND_TRIP = "a save round trip keeps softMode: true and does not add one to a save without it"
ONLY_OPEN_UP = "a young or adult without its own mouths changes only in open and up, in the brow rows and the mouth rows"
SOFT_MOUTH = "the soft mouth is the 6 wide kid smile, in the middle of a 36 or 48 wide picture, for every young and adult form"
OWN_MOUTHS = "a form with its own mouths: the looks that did not use one are unchanged; the ones that did differ only in the mouth rows"
NO_THROW = "every look of every form stamps soft without throwing, on both drawings"
OWN_MOUTHS = "a form with its own mouths: the looks that did not use one are unchanged; the ones that did differ only in the mouth rows"
MOUTHLESS = "the two mouthless forms stay mouthless soft (no M pixel in any look)"
SIX_EYES = "each of the six has a soft iris that is not red or orange; nobody else has a soft look"
PALETTE_ONLY_I = "the soft picture's palette differs from the normal one only at the iris letter, and only for those six"
RECOLOURED = "a recoloured soft picture has the normal recolour's body colours and the soft iris"
CACHE = "soft and normal are separate entries, the same call gives the same picture, and flipping back gives each again"
HATTED = "is the hatless soft picture with the hat on it"
PY_PARITY = "match the Python library picture for picture"
SCAN_LITERAL = "each call passes a sixth argument that is not a literal"
SCAN_KEY = "a file that passes it mentions softKey("
IDLE_DEVICE = "never lets a device left open and idle with Soft Mode off beat the device where it was switched on"
FALLBACK = "is the real name for every form when Soft Mode is off, and A creature for an id the game does not know"
NICK_LETTERS = "are never longer than the name they replace, and are plain letters"
HINT_EACH = "has a soft hint for each cause the normal card has a hint for, and a different one"
NO_LOSS_WORDS = "say nothing of a creature dying (every string of the table, the name filled in)"
HUD_DEAD = "says Fell asleep for a creature that ran out of care, even with a job still set, and Passed away with Soft Mode off"
HUD_SOURCE = "has the Adult HUD take its stage label from deadLabel, not a literal of its own"
LULLABY = "plays the lullaby, not the goodbye, when a soft player's creature runs out of care"
QUIET_RULE = "keeps the quiet rule for a death in both modes, at the minute"
LULLABY_GAME = "plays the lullaby, not the goodbye, when a soft player's creature dies, and nothing for the egg that follows"
NICK_ONLY_SOFT = "is the nickname only when Soft Mode is on and the form has one"
NICK_UNIQUE = "differ from every form name and from each other, ignoring case"
NICK_KEYS = "have a real form id for every key"
NICK_NO_LOSS = "say nothing of a creature dying"
SCAN_NAMES = "reads a name straight off a form only in the log lines and in formName itself"
SCAN_FLAG = "calls formName without the flag only in the log lines"
FORECAST_WORDS = "reaches the Growth Forecast: its words with Soft Mode on are the words with it off, with each real name swapped for its nickname"
RETIRE_WORDS = "reaches the retire card and the gift line"

# The JSON's soft block, written out once for the young style and once for the adult one: both have the same text, so each `old` carries what follows its block (the next style, or the end of the file).
SOFT_LOOKS = '          "open": { "eyes": "open", "mouth": "soft" },\n          "up": { "eyes": "up", "mouth": "soft" }\n        }\n      }\n'
AFTER_YOUNG = '    },\n    "adult": {'
AFTER_ADULT = "    }\n  }\n}"
FACE_ASLEEP_MOUTH = "const mouth = (soft ? undefined : face.mouths?.[spec.mouth]) ?? softPart?.mouths[spec.mouth] ?? style.mouths[spec.mouth]!;"
SOFT_RETURN = "return soft && Object.prototype.hasOwnProperty.call(nicknames, formId) ? nicknames[formId]! : form.name;"
SOOTSNARL_NICK = '  sootsnarl: "Sooty",'
HAT_RECURSION = "withHat(faceSprite(form, kind, frame, null, recolour, soft), hat,"
HAT_SECOND = "second ? faceSprite(form, kind, 0, null, recolour, soft) : undefined"
LISTEN_JUMP = "  if (moved < 0 || moved > soundTuning.liveJumpMinutes * MINUTE) return null;\n"
RETIRED_LINE = "  value.retired = Array.isArray(value.retired) ? value.retired.filter(isRetiredLife).map(coerceLife) : [];\n"
PUSH_LINE = '  return meta.dirty ? "push" : "adopt"; // another device saved since: the server decides which is newer when this one pushes'

MUTANTS = [
    # ---- the switch and its save (cases 1 and 2) ----
    mut("issoft-boolean", F_SWITCH, "save.settings.softMode === true", "Boolean(save.settings.softMode)", SWITCH_OFF),
    mut("migrate-resets-settings", F_STATE, RETIRED_LINE, RETIRED_LINE + "  value.settings = { sleepStartHour: value.settings.sleepStartHour, sleepEndHour: value.settings.sleepEndHour };\n", ROUND_TRIP),
    # ---- the soft face (cases 6 to 12) ----
    mut("soft-brows-kept-open-adult", F_PATTERNS, SOFT_LOOKS + AFTER_ADULT, SOFT_LOOKS.replace('"open": { "eyes": "open",', '"open": { "eyes": "open", "brows": "angry",') + AFTER_ADULT, ONLY_OPEN_UP),
    mut("soft-brows-kept-open-young", F_PATTERNS, SOFT_LOOKS + AFTER_YOUNG, SOFT_LOOKS.replace('"open": { "eyes": "open",', '"open": { "eyes": "open", "brows": "angry",') + AFTER_YOUNG, ONLY_OPEN_UP),
    mut("soft-brows-kept-up-adult", F_PATTERNS, SOFT_LOOKS + AFTER_ADULT, SOFT_LOOKS.replace('"up": { "eyes": "up",', '"up": { "eyes": "up", "brows": "angry",') + AFTER_ADULT, ONLY_OPEN_UP),
    mut("soft-up-not-overridden", F_PATTERNS, SOFT_LOOKS + AFTER_ADULT, '          "open": { "eyes": "open", "mouth": "soft" }\n        }\n      }\n' + AFTER_ADULT, ONLY_OPEN_UP),
    mut("soft-mouth-not-applied", F_PATTERNS, SOFT_LOOKS + AFTER_ADULT, SOFT_LOOKS.replace('"open": { "eyes": "open", "mouth": "soft" }', '"open": { "eyes": "open", "mouth": "neutral" }') + AFTER_ADULT, SOFT_MOUTH),
    mut("soft-changes-sad", F_PATTERNS, SOFT_LOOKS + AFTER_ADULT, SOFT_LOOKS.replace('"up": { "eyes": "up", "mouth": "soft" }', '"up": { "eyes": "up", "mouth": "soft" },\n          "sad": { "eyes": "open", "mouth": "frown", "tear": true }') + AFTER_ADULT, ONLY_OPEN_UP),
    mut("own-mouths-used-when-soft", F_FACE, FACE_ASLEEP_MOUTH, FACE_ASLEEP_MOUTH.replace("(soft ? undefined : face.mouths?.[spec.mouth])", "face.mouths?.[spec.mouth]"), OWN_MOUTHS),
    mut("own-mouths-ignored-always", F_FACE, FACE_ASLEEP_MOUTH, FACE_ASLEEP_MOUTH.replace("(soft ? undefined : face.mouths?.[spec.mouth])", "undefined"), PY_PARITY, T_FACE),
    mut("mouth-added-to-mouthless", F_FACE, "  if (face.mouth !== null) {", "  if (face.mouth !== null || soft) {", MOUTHLESS),
    mut("soft-mouth-off-centre", F_FACE, "const left = mouth.x ?? Math.floor((w - width) / 2);", "const left = mouth.x ?? Math.floor((w - width) / 2) + (soft ? 1 : 0);", NO_THROW),
    mut("soft-iris-dropped-scorchlet", F_SOFT, '  scorchlet: { palette: { I: "#f2b030" } },\n', "", SIX_EYES),
    mut("soft-iris-dropped-ashwing", F_SOFT, '  ashwing: { palette: { I: "#f2b030" } },\n', "", SIX_EYES),
    mut("soft-iris-dropped-sootsnarl", F_SOFT, '  sootsnarl: { palette: { I: "#f2b030" } },\n', "", SIX_EYES),
    mut("soft-iris-dropped-spitewing", F_SOFT, '  spitewing: { palette: { I: "#f2b030" } },\n', "", SIX_EYES),
    mut("soft-iris-dropped-smogrump", F_SOFT, '  smogrump: { palette: { I: "#f2b030" } },\n', "", SIX_EYES),
    mut("soft-iris-dropped-spinewad", F_SOFT, '  spinewad: { palette: { I: "#f2b030" } },\n', "", SIX_EYES),
    mut("soft-iris-equal-old", F_SOFT, '  sootsnarl: { palette: { I: "#f2b030" } },', '  sootsnarl: { palette: { I: "#ff5a2a" } },', SIX_EYES),
    mut("soft-palette-replaces-whole", F_FACE, "{ ...palette, ...form.softLook.palette }", "{ ...form.softLook.palette }", PALETTE_ONLY_I),
    mut("recolour-dropped-when-soft", F_FACE, "const palette = recolour ? recolourPalette(form.palette, recolour) : form.palette;", "const palette = recolour && !soft ? recolourPalette(form.palette, recolour) : form.palette;", RECOLOURED),
    mut("hat-dropped-when-soft", F_FACE, "  if (hat !== null) {", "  if (hat !== null && !soft) {", HATTED),
    mut("soft-not-passed-to-hatless", F_FACE, HAT_RECURSION, HAT_RECURSION.replace(", recolour, soft)", ", recolour)"), HATTED),
    # ---- the cache (cases 13 and 14) ----
    mut("soft-cache-key-missing", F_FACE, "${colourKey(recolour)}${softKey(soft)}`; // (a recoloured", "${colourKey(recolour)}`; // (a recoloured", CACHE),
    mut("softkey-mention-removed", F_PICKER, "${colourKey(rc)}${softKey(soft)}` : `who:egg", "${colourKey(rc)}` : `who:egg", SCAN_KEY, T_RECOLOUR),
    mut("sixth-argument-literal-false", F_FPANEL, 'faceSprite(form, "open", 0, null, rc, soft)', 'faceSprite(form, "open", 0, null, rc, false)', SCAN_LITERAL, T_RECOLOUR),
    mut("sixth-argument-missing", F_TRAIN, 'faceSprite(getForm(c.formId), "open", 0, null, rc, soft)', 'faceSprite(getForm(c.formId), "open", 0, null, rc)', SCAN_LITERAL, T_RECOLOUR),
    # ---- the idle device (case 5a) ----
    mut("plan-pushes-for-a-clean-device", F_SYNC, PUSH_LINE, PUSH_LINE.replace('meta.dirty ? "push" : "adopt"', '"push"'), IDLE_DEVICE, T_CLOUD),
    # ---- the words (cases 19 to 21) ----
    mut("hint-missing-neglect", F_SOFT, '    neglect: "It was alone for a long time and needed a long rest.",\n', "", HINT_EACH, T_WORDS),
    mut("banned-word-in-hint", F_SOFT, '    hunger: "It got very hungry and needed a long rest.",', '    hunger: "It got very hungry and died.",', NO_LOSS_WORDS, T_WORDS),
    mut("deadlabel-soft-ignored", F_HUD, 'export const deadLabel = (save: Save): string => (isSoft(save) ? softText.hud : "Passed away");', 'export const deadLabel = (save: Save): string => "Passed away";', HUD_DEAD, T_WORDS),
    mut("contextline-literal", F_HUD, '  if (save.phase === "dead") return deadLabel(save);', '  if (save.phase === "dead") return "Passed away";', HUD_DEAD, T_WORDS),
    mut("adulthud-literal-label", F_ADULTHUD, 'const stage = save.phase === "dead" ? deadLabel(save) :', 'const stage = save.phase === "dead" ? "Passed away" :', HUD_SOURCE, T_WORDS),
    # ---- the sound (case 22's cue) ----
    mut("cue-ignores-soft", F_LISTEN, 'return soft ? "lights-out" : "died";', 'return "died";', LULLABY, T_LISTEN),
    mut("soft-branch-skips-jump-rule", F_LISTEN, LISTEN_JUMP, '  if (soft && before.phase === "alive" && after.phase === "dead") return "lights-out";\n' + LISTEN_JUMP, QUIET_RULE, T_LISTEN),
    mut("listen-not-passing-flag", F_GAMEUI, "cueBetween(before, now, isSoft(this.save))", "cueBetween(before, now)", LULLABY_GAME, T_GAME),
    # ---- the names (cases 26 to 28) ----
    mut("formname-fallback-is-the-id", F_RETIRE, '  if (!form) return "A creature";\n', '  if (!form) return formId;\n', FALLBACK, T_WORDS),
    mut("formname-ignores-soft", F_RETIRE, SOFT_RETURN, SOFT_RETURN.replace("soft && ", "false && "), NICK_ONLY_SOFT, T_WORDS),
    mut("formname-nickname-when-off", F_RETIRE, SOFT_RETURN, SOFT_RETURN.replace("soft && ", ""), NICK_ONLY_SOFT, T_WORDS),
    mut("nickname-non-ascii", F_SOFT, SOOTSNARL_NICK, '  sootsnarl: "Sootÿ",', NICK_LETTERS, T_WORDS),
    mut("nickname-duplicate", F_SOFT, SOOTSNARL_NICK, '  sootsnarl: "Murky",', NICK_UNIQUE, T_WORDS),
    mut("nickname-equals-form-name", F_SOFT, SOOTSNARL_NICK, '  sootsnarl: "Spitewing",', NICK_UNIQUE, T_WORDS),
    mut("nickname-key-not-form-id", F_SOFT, SOOTSNARL_NICK, '  sootsnarlx: "Sooty",', NICK_KEYS, T_WORDS),
    mut("nickname-longer-than-name", F_SOFT, SOOTSNARL_NICK, '  sootsnarl: "Sootysnarlsooty",', NICK_LETTERS, T_WORDS),
    mut("nickname-banned-word", F_SOFT, SOOTSNARL_NICK, '  sootsnarl: "Dead",', NICK_NO_LOSS, T_WORDS),
    mut("name-read-off-a-form", F_BOOK, "const name = found ? formName(id, soft) : soft ? cardText.notMet : cardText.notRaised;", "const name = found ? form.name : soft ? cardText.notMet : cardText.notRaised;", SCAN_NAMES, T_WORDS),
    mut("formname-called-without-flag", F_ADULTHUD, "formName(c.formId, isSoft(save))", "formName(c.formId)", SCAN_FLAG, T_WORDS),
    mut("forecast-name-ignores-soft", F_FORECAST, '(id ? formName(id, soft) : "nothing")', '(id ? formName(id) : "nothing")', FORECAST_WORDS, T_WORDS),
    mut("retire-card-ignores-soft", F_RETIRE, "const name = formName(c.formId, isSoft(save));", "const name = formName(c.formId);", RETIRE_WORDS, T_WORDS),
]

# Mutants argued to change nothing a test can see. Each must leave the whole suite passing (`--equivalents`); the argument is in the comment.
EQUIVALENT = [
    # The second `faceSprite` call of the hat branch makes the first drawing that `withHat` reads only for its crown row and its centre (art/hat.ts `crownRow`, which reads only which cells of
    # a row are transparent) and is made only for a picture that is not wide (`second = frame === 1 && !isWide(kind)`, face.ts). For those, a soft picture has the same transparent cells as the
    # normal one (a scratch check over every form, 13 kinds and both frames: the pictures whose cells differ are all droop* and lie*, which are wide), so nothing that is drawn changes
    # (docs/soften-plan.md case 12).
    mut("soft-not-passed-at-second-hatless", F_FACE, HAT_SECOND, HAT_SECOND.replace(", recolour, soft)", ", recolour)"), "(none)"),
    # The kid style has no brows and its neutral mouth is the soft mouth, so a soft block on it gives the same pictures (docs/soften-plan.md, "Not mutated, argued equivalent").
    mut("soft-block-on-the-kid-style", F_PATTERNS, '        "sad": { "eyes": "open", "mouth": "frown", "blush": true, "tear": true }\n      }\n    },\n    "young": {',
        '        "sad": { "eyes": "open", "mouth": "frown", "blush": true, "tear": true }\n      },\n      "soft": {\n        "mouths": { "soft": { "dy": 0, "rows": ["M....M", ".MMMM."] } },\n        "looks": {\n          "open": { "eyes": "open", "mouth": "soft", "blush": true },\n          "up": { "eyes": "up", "mouth": "soft", "blush": true }\n        }\n      }\n    },\n    "young": {', "(none)"),
]

# Not mutated (no test names them; docs/known-issues.md lists them): the evolve scene's second picture (its colours are tinted, so no browser check reads them) and the dead scene's y offset
# for a fell-asleep creature.


def read(path):
    with open(path, encoding="utf-8", newline="") as f:
        return f.read()


def write(path, text):
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write(text)


def short(text, width):
    text = " ".join(str(text).split())
    return text if len(text) <= width else text[: width - 3] + "..."


def short_file(name):
    for marker in ("/tests/", "/src/"):
        if marker in name:
            return name[name.index(marker) + 1 :]
    return name


def top_ignore(directory, names):
    if os.path.abspath(directory) == REAL:
        return {n for n in names if n in ("node_modules", "dist", ".git")}
    return set()


def fresh_copy():
    if os.path.lexists(COPY):
        shutil.rmtree(COPY)  # COPY is a directory this script made with copytree; a symlink at that path would make rmtree raise, which stops the run before anything is broken
    shutil.copytree(REAL, COPY, ignore=top_ignore, symlinks=True)
    os.symlink(os.path.join(REAL, "node_modules"), os.path.join(COPY, "node_modules"))


def run_vitest(name, files):
    jpath = os.path.join(OUT, name + ".json")
    if os.path.exists(jpath):
        os.remove(jpath)
    with open(os.path.join(OUT, name + ".log"), "w", encoding="utf-8") as log:
        # its own process group, so a timeout or Ctrl-C kills vitest's node children too, not only the npx parent
        proc = subprocess.Popen(["npx", "vitest", "run", *files] + VITEST_ARGS + ["--outputFile=" + jpath], cwd=COPY, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
        try:
            rc = proc.wait(timeout=TIMEOUT_S)
        except BaseException:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            proc.wait()
            raise
    data = None
    if os.path.exists(jpath):
        with open(jpath, encoding="utf-8") as f:
            data = json.load(f)
    return rc, data


def failures(data):
    out = []
    for tr in data.get("testResults", []):
        got = False
        for a in tr.get("assertionResults", []):
            if a.get("status") == "failed":
                out.append((short_file(tr["name"]), a["fullName"]))
                got = True
        if tr.get("status") == "failed" and not got:
            out.append((short_file(tr["name"]), "<suite failed to load>"))
    return out


def verdict(m, rc, data):
    if data is None:
        return "ERROR", "no JSON report (exit %s)" % rc, []
    fails = failures(data)
    if rc not in (0, 1):
        return "ERROR", "vitest exit %s" % rc, fails
    if (rc == 1) != bool(fails):
        return "ERROR", "exit %s does not match %d failed tests" % (rc, len(fails)), fails
    want_file = m.get("expect_file", TEST_FILE)  # a mutant in a helper shared with startNewEgg is guarded by that test, in another file
    matched = [f for f in fails if f[0].endswith(want_file) and m["expect"] in f[1]]
    if matched:
        return "CAUGHT", "", fails
    if fails:
        return "CAUGHT-BY-OTHER", "named test did not fail", fails
    return "SURVIVED", "", fails


def occurrences(m):
    """How many times the first `old` occurs in the real file; a mutant with `also` replaces counts 0 if any of those does not occur exactly once."""
    text = read(os.path.join(REAL, m["file"]))
    if any(text.count(o) != 1 for o, _ in m["also"]):
        return 0
    return text.count(m["old"])


def row_title_ok(test_file, expect):
    """A title made from a table row, `it(`${name}: tail`)`: `expect` is "<row key>: <tail>". The row key must be a key of a table in the file and the first 40 characters of the tail must be in the file."""
    key, _, tail = expect.partition(": ")
    text = read(os.path.join(REAL, test_file))
    return ('"%s":' % key) in text and tail[:40] in text


def titles_of(test_file):
    """The titles of the `it(...)` tests in a test file (double-quoted, as this repo writes them)."""
    text = read(os.path.join(REAL, test_file))
    return re.findall(r'\bit(?:\.each\([^)]*\))?\(\s*"((?:[^"\\]|\\.)*)"', text)


def do_list():
    bad = 0
    known = {f: titles_of(f) for f in TESTS}
    for m in MUTANTS if EQUIV_MODE else MUTANTS + EQUIVALENT:
        f = m.get("expect_file", TEST_FILE)
        if m["expect"] != "(none)" and not any(m["expect"] in t for t in known[f]) and not row_title_ok(f, m["expect"]):
            bad += 1
            print("NO TEST TITLE in %s contains the expect of %s: %s" % (f, m["id"], m["expect"]))
    print("%-32s %5s  %-22s %-22s %s" % ("id", "count", "file", "expect_file", "expect (title substring)"))
    rows = MUTANTS if EQUIV_MODE else MUTANTS + EQUIVALENT  # (the default list checks the EQUIVALENT texts too: they must occur once as well)
    for m in rows:
        n = occurrences(m)
        if n != 1:
            bad += 1
        print("%-32s %5d  %-22s %-22s %s" % (m["id"], n, m["file"], m.get("expect_file", TEST_FILE).split("/")[-1], m["expect"]))
    print("LIST total=%d bad=%d" % (len(rows), bad))
    return 0 if bad == 0 else 1


def do_run():
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(ORIG, exist_ok=True)
    if not os.path.isdir(os.path.join(REAL, "node_modules")):
        print("node_modules missing in the real repo; cannot run vitest")
        return 2
    fresh_copy()
    print("copy made: %s (node_modules symlinked to the real repo)" % COPY)

    # Baseline: no mutation, must pass.
    try:
        rc, data = run_vitest("baseline", BASELINE)
    except Exception as e:  # a hung or missing vitest is a stop (exit 2), not a traceback
        print("BASELINE FAILED to run: %r" % (e,))
        return 2
    if rc != 0 or data is None or data.get("numFailedTests") != 0 or data.get("numPassedTests", 0) == 0:
        print("BASELINE FAILED: exit %s, failed %s, passed %s (see %s)" % (rc, data and data.get("numFailedTests"), data and data.get("numPassedTests"), os.path.join(OUT, "baseline.log")))
        return 2
    print("BASELINE ok: exit 0, %d tests passed" % data["numPassedTests"])

    results = []
    fatal = None
    for m in MUTANTS:
        path = os.path.join(COPY, m["file"])
        orig = read(path)
        n = orig.count(m["old"])
        bad_also = [o for o, _ in m["also"] if orig.count(o) != 1]
        if n != 1 or bad_also:
            results.append((m, "ERROR", "old occurs %d times in the copy%s" % (n, (", and %d `also` text(s) do not occur exactly once" % len(bad_also)) if bad_also else ""), []))
            continue
        write(os.path.join(ORIG, m["file"].replace("/", "__")), orig)
        try:
            text = orig.replace(m["old"], m["new"], 1)
            for o, nw in m["also"]:
                if text.count(o) != 1:  # the earlier replaces moved or copied it
                    raise RuntimeError("an `also` old text does not occur exactly once after the earlier replaces")
                text = text.replace(o, nw, 1)
            write(path, text)
            rc, data = run_vitest(m["id"], BASELINE if EQUIV_MODE else [m.get("expect_file", TEST_FILE)])  # an EQUIVALENT mutant must leave every test of the baseline passing, the Kid ones too
            v, note, fails = verdict(m, rc, data)
        except Exception as e:  # a runner problem is an ERROR, the loop goes on
            v, note, fails = "ERROR", "runner exception: %r" % (e,), []
        finally:
            write(path, orig)
            if read(path) != orig:
                fatal = "restore failed for " + m["file"]
        results.append((m, v, note, fails))
        print("%-32s %s" % (m["id"], v), flush=True)
        if fatal:
            break
    if fatal:
        print("FATAL:", fatal)
        return 2

    # The copy must match the real tree again.
    same = True
    for sub in ("src", "tests"):
        d = subprocess.run(["diff", "-r", os.path.join(REAL, sub), os.path.join(COPY, sub)], capture_output=True, text=True)
        if d.returncode != 0:
            same = False
            print("DIFF in %s (rc %d):\n%s" % (sub, d.returncode, d.stdout[:2000] + d.stderr[:500]))
    print("COPY CHECK: src and tests %s the real repo" % ("identical to" if same else "DIFFER from"))

    print()
    print("%-32s %-17s %-55s %s" % ("id", "verdict", "expect (title substring)", "failed titles (shortened)"))
    counts = {"CAUGHT": 0, "CAUGHT-BY-OTHER": 0, "SURVIVED": 0, "ERROR": 0}
    for m, v, note, fails in results:
        counts[v] += 1
        shown = [short(t, 70) for _, t in fails[:2]]
        if len(fails) > 2:
            shown.append("(+%d more)" % (len(fails) - 2))
        extra = (" [" + note + "]") if note else ""
        print("%-32s %-17s %-55s %s%s" % (m["id"], v, short(m["expect"], 55), " | ".join(shown), extra))
    print()
    print("SUMMARY caught=%d other=%d survived=%d error=%d of %d" % (counts["CAUGHT"], counts["CAUGHT-BY-OTHER"], counts["SURVIVED"], counts["ERROR"], len(MUTANTS)))
    if not same:
        return 2
    if EQUIV_MODE:
        return 0 if counts["SURVIVED"] == len(MUTANTS) else 1
    return 0 if counts["CAUGHT"] == len(MUTANTS) else 1


def main():
    global EQUIV_MODE
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--list", action="store_true", help="check the occurrences and print the mutants; run no tests")
    ap.add_argument("--equivalents", action="store_true", help="run the EQUIVALENT mutants instead: each must leave every test passing (SURVIVED), else the argument for leaving it out is wrong")
    ap.add_argument("--only", help="run only these mutants (comma separated ids), after the same baseline; the summary counts only them (an unknown or empty id stops the run, exit 2)")
    args = ap.parse_args()
    if args.equivalents:
        EQUIV_MODE = True
        MUTANTS[:] = EQUIVALENT
    if args.only is not None:
        ids = [i.strip() for i in args.only.split(",")]
        known = {m["id"] for m in MUTANTS}
        bad = [i for i in ids if i not in known]  # (an empty id is never known)
        if bad:
            print("unknown or empty mutant id: %s" % bad)
            return 2
        MUTANTS[:] = [m for m in MUTANTS if m["id"] in ids]
    if args.list:
        return do_list()
    return do_run()


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda signum, frame: sys.exit(143))  # SystemExit runs the restore in each `finally`
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("interrupted: the copy's current file was restored in its finally")
        sys.exit(130)
