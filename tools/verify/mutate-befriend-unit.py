#!/usr/bin/env python3
# Mutation runner for the RULES of befriending visitors (Broodkeep, docs/befriend-plan.md sections 3 to 5, "Unit"): who may have a visitor, who comes and what it wants, the offers and the three hearts, what a
# finished visit pays, the friend card's guard, the conflicts with a fight and with training, the record's flags (a visit marks the save only when it finishes), the end rule, the sounds, the `met` list in a save, and the
# Book's two sets. The screen side (the Visit button, the visit bar, the picture, the card, the Book's cells) is the UI runner's: mutate-soft-ui.py. A name that is in both runners is one fault mutated once in each; each
# runner catches it by its own named check.
#
# It works on a COPY of the repo (befriend-unit-copy/), never on the real tree. Each mutant is one exact text replace whose `old` must occur exactly once in its file. Only the test file named in
# `expect_file` runs per mutant: a mutant counts only when ITS named test fails, so the rest of the suite cannot change the verdict. The baseline runs the WHOLE suite, which must pass
# unchanged. `--equivalents` runs the whole suite for each EQUIVALENT mutant (two, argued below the mutant list).
#
#   python3 mutate-befriend-unit.py --list   checks each `old` occurs once in the real files and each expected title is a test's title, prints the table, runs no tests
#   python3 mutate-befriend-unit.py          makes a fresh copy, runs the baseline, then every mutant, then checks the copy
#   python3 mutate-befriend-unit.py --only id1,id2   the same, for these mutants only
#   python3 mutate-befriend-unit.py --equivalents    runs the EQUIVALENT list (the mutants argued to change nothing) instead: exit 0 only when every one of them leaves every test passing
#
# Exit: 0 every mutant CAUGHT; 1 some mutant not CAUGHT (or an occurrence count is not 1); 2 baseline failed, the copy differs at the end, or an unknown or empty --only id.
# With --equivalents the codes are reversed for the mutants: 0 when every one of them SURVIVED (changed nothing), 1 when one is caught or fails any test; 2 as above.
# The machinery below the lists is the one of mutate-soft-unit.py, unchanged but for the names.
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
COPY = os.path.join(VERIFY_OUT, "befriend-unit-copy")
ORIG = os.path.join(VERIFY_OUT, "befriend-unit-orig")
OUT = os.path.join(VERIFY_OUT, "befriend-unit-out")
T_MEET = "tests/befriend.test.ts"
T_BOOK = "tests/book.test.ts"
T_SITES = "tests/sound-sites.test.ts"
TESTS = [T_MEET, T_BOOK, T_SITES]
BASELINE = []  # the whole suite
VITEST_ARGS = ["--cache=false", "--fsModuleCache=false", "--reporter=json"]
TEST_FILE = T_MEET
TIMEOUT_S = 600
EQUIV_MODE = False

F_MEET = "src/game/befriend.ts"
F_GAME = "src/ui/game.ts"
F_TUNING = "src/data/tuning.ts"
F_KIN = "src/data/kin.ts"
F_STATE = "src/game/state.ts"
F_BOOK = "src/game/book.ts"
F_HUD = "src/game/hud.ts"
F_RECIPES = "src/game/recipes.ts"
F_SITES = "src/audio/sites.ts"


def mut(id, file, old, new, expect, test=T_MEET, also=()):
    # `also`: more (old, new) replaces in the same file, applied after the first; each `old` must occur exactly once too (for a mutant that needs two edits at once)
    return dict(id=id, file=file, old=old, new=new, expect=expect, expect_file=test, also=tuple(also))


# Test titles (substrings of the full test names)
ORDER = "answers in the order of the plan"
REASONS = "refuses for each reason, and a tired creature is allowed and keeps its energy"
ELSEWHERE = "is refused while a fight, a training game, Decorate mode or a scene is up"
CLOCK = "reads the live state first"
TICK = "a visit that bedtime came for ends when Visit is tapped again"
OWN_STAGE = "is always a form of the player's creature's own stage that a fight can meet"
POOL_ENDS = "reaches the first and the last of the pool"
WISH_SET = "asks for pellets or one of the three foods"
WISH_DIFF = "picks a next wish that differs from the last"
OWN_RNG = "draws with the visit's own generator"
SAME_DRAW = "is the same draw a fight made before the shared"
RIGHT_WRONG = "a right offer gives one heart and a new wish; a wrong offer"
THIRD = "the third right offer finishes it, exactly at 3"
NOT_CARE = "an offered food is not a meal and not care"
PAY = "adds 10 happiness"
REPEAT = "a repeat pays the happiness only"
CARD_OPEN = "keeps the card open after the finish"
GUARD_NUM = "counts a tap at 599 ms as too early"
GUARD_CARD = "the card ignores a tap within the guard"
CONFLICT = "`fight()` during a visit returns"
FLAGS = "start, offers and leave add no `true` to the recorded flags"
MINUTE = "a minute of simulated time with a visit open"
ENDS = "ends at 0, 1 and 2 hearts when there is"
STALE = "a stale tap after the end finds no visit"
REPLACE = "`replaceSave` clears it"
CUES = "plays eat for a right offer"
MET63 = "has exactly the 63 forms a fight can meet"
MET_NEW = "starts as an empty list in a new save"
MET_MIGRATE = "is added by `migrateSave` as []"
MET_JUNK = "keeps the valid ids in order and drops junk"
SHOWN = "shows the raised forms alone with Soft Mode off"
PERCENT = "makes the share found follow `shown`"
LABEL = "in a cell's label with Soft Mode on and keeps every old word with it off"
SITE_CUES = "turns each answer of a visit into an existing cue"

TUNE_HEARTS = "    hearts: 3, // right offers that make a friend"
TUNE_HAPPY = "    happiness: 10, // what a finished visit adds"
TUNE_COINS = "    coins: 5, // what the first friendship with a form pays"
TUNE_GUARD = "    cardGuardMs: 600, // the friend card ignores a tap"
START_ELSEWHERE = 'if (this.arena || this.training || this.decor || this.sceneOn()) return "elsewhere";'
NEW_MEETING = "this.meeting = newMeeting(c, this.meetRng(Math.floor(this.meetRand() * 2 ** 32)));"
OFFER_CUE = "    cue(meetingCue[result]);\n"
FIGHT_BLOCK = 'if (this.meeting) return "unavailable";'
TRAIN_TAIL = '    if (this.training) return "open";\n    if (this.arena || this.meeting || this.view.moment !== null || this.decor) return "elsewhere";'
TRAIN_HEAD = '    this.tick();\n    const c = this.save.creature;\n    if (this.save.phase !== "alive" || !c) return "no-creature";\n'
BURST_HEAD = 'startBurst(): StartTrainingResult {\n    if (!isAdultMode(this.save)) return "adult-only";\n    const c = this.save.creature;\n    if (this.save.phase !== "alive" || !c) return "no-creature";\n'
OVER = 'return !m || this.save.phase !== "alive" || !c || c.bornAt !== m.bornAt || c.formId !== m.formId || !isSoft(this.save) || meetingRefusal(c) !== null;'
MET_LINE = '  value.met = Array.isArray(value.met) ? [...new Set(value.met.filter((id): id is string => typeof id === "string" && isMeetable(id)))] : [];'
FINISH = "    m.card = { repeat: paid.repeat, shownAt: performance.now() };\n    this.changed();\n"
SHOWN_LINE = "return new Set(isSoft(save) ? [...save.book, ...save.met] : save.book);"
PERCENT_LINE = "isSoft(save) ? shownForms(save).size : save.book.length"
CELL_WORD = 'const word = soft ? "met" : "raised";'
MEETABLE_LINE = "return stageOrder.indexOf(form.stage) >= stageOrder.indexOf(combatTuning.minStage) && form.id !== specialId && !isSecret(form.id);"
KIN_LINE = "return Object.values(forms).filter((f) => f.stage === stage && f.id !== specialId && !isSecret(f.id));"
MEETING_CUES = 'export const meetingCue: Record<OfferResult, CueId> = { right: "eat", wrong: "refuse", friend: "gift" };'


def over(drop):
    # the end rule without one of its terms
    return mut("end-rule-" + drop[0], F_GAME, OVER, OVER.replace(drop[1], ""), ENDS)


MUTANTS = [
    # ---- decision 4 and the numbers: hearts, pay, guard, at both neighbours ----
    mut("hearts-two", F_TUNING, TUNE_HEARTS, TUNE_HEARTS.replace("hearts: 3", "hearts: 2"), THIRD),
    mut("hearts-four", F_TUNING, TUNE_HEARTS, TUNE_HEARTS.replace("hearts: 3", "hearts: 4"), THIRD),
    mut("happiness-nine", F_TUNING, TUNE_HAPPY, TUNE_HAPPY.replace("happiness: 10", "happiness: 9"), PAY),
    mut("happiness-eleven", F_TUNING, TUNE_HAPPY, TUNE_HAPPY.replace("happiness: 10", "happiness: 11"), PAY),
    mut("coins-four", F_TUNING, TUNE_COINS, TUNE_COINS.replace("coins: 5", "coins: 4"), PAY),
    mut("coins-six", F_TUNING, TUNE_COINS, TUNE_COINS.replace("coins: 5", "coins: 6"), PAY),
    mut("guard-599", F_TUNING, TUNE_GUARD, TUNE_GUARD.replace("600", "599"), GUARD_NUM),
    mut("guard-601", F_TUNING, TUNE_GUARD, TUNE_GUARD.replace("600", "601"), GUARD_NUM),
    mut("guard-strict", F_MEET, "return nowMs - shownAtMs >= tuning.befriend.cardGuardMs;", "return nowMs - shownAtMs > tuning.befriend.cardGuardMs;", GUARD_NUM),
    mut("guard-ignored-by-the-card", F_GAME, "if (!m?.card || !cardTapAllowed(m.card.shownAt, nowMs)) return false;", "if (!m?.card) return false;", GUARD_CARD),
    # ---- decision 2: who may have a visitor, and the conflicts ----
    mut("tired-refuses", F_MEET, 'return r === "tired" ? null : r;', "return r;", REASONS),
    mut("start-no-soft-check", F_GAME, '    if (!isSoft(this.save)) return "soft-off";\n    this.tick();\n    const c = aliveOrAway', "    this.tick();\n    const c = aliveOrAway", ORDER),
    mut("start-no-tick", F_GAME, '    this.tick();\n    const c = aliveOrAway(this.save, this.now());\n    if (!c) return "no-creature";\n    if (this.meeting) return "open";', '    const c = aliveOrAway(this.save, this.now());\n    if (!c) return "no-creature";\n    if (this.meeting) return "open";', TICK),
    mut("start-no-open-check", F_GAME, '    if (this.meeting) return "open";\n    if (this.arena || this.training', "    if (this.arena || this.training", ORDER),
    mut("start-no-refusal", F_GAME, "    const refusal = meetingRefusal(c);\n    if (refusal !== null) return refusal;\n", "", REASONS),
    mut("elsewhere-no-arena", F_GAME, START_ELSEWHERE, START_ELSEWHERE.replace("this.arena || ", ""), ELSEWHERE),
    mut("elsewhere-no-training", F_GAME, START_ELSEWHERE, START_ELSEWHERE.replace("this.training || ", ""), ELSEWHERE),
    mut("elsewhere-no-decor", F_GAME, START_ELSEWHERE, START_ELSEWHERE.replace("this.decor || ", ""), ELSEWHERE),
    mut("elsewhere-no-scene", F_GAME, START_ELSEWHERE, START_ELSEWHERE.replace(" || this.sceneOn()", ""), ELSEWHERE),
    mut("fight-not-blocked", F_GAME, FIGHT_BLOCK, "", CONFLICT),
    mut("fight-blocked-after-changed", F_GAME, FIGHT_BLOCK, 'if (this.meeting) { this.changed(); return "unavailable"; }', CONFLICT),
    mut("training-not-blocked", F_GAME, TRAIN_HEAD + TRAIN_TAIL, TRAIN_HEAD + TRAIN_TAIL.replace("this.meeting || ", ""), CONFLICT),
    mut("burst-not-blocked", F_GAME, BURST_HEAD + TRAIN_TAIL, BURST_HEAD + TRAIN_TAIL.replace("this.meeting || ", ""), CONFLICT),
    # ---- decision 3: the visitor and the generator ----
    mut("visitor-always-first", F_MEET, "return rng.pick(kinOf(stage)).id;", "return kinOf(stage)[0]!.id;", POOL_ENDS),
    mut("visitor-always-last", F_MEET, "return rng.pick(kinOf(stage)).id;", "return kinOf(stage)[kinOf(stage).length - 1]!.id;", POOL_ENDS),
    mut("visitor-stage-fixed", F_MEET, "const visitor = pickVisitor(rng, getForm(c.formId).stage);", 'const visitor = pickVisitor(rng, "adult");', OWN_STAGE),
    mut("start-moves-rng-state", F_GAME, NEW_MEETING, "this.save.rngState += 1;\n    " + NEW_MEETING, OWN_RNG),
    mut("start-writes-a-log-line", F_GAME, NEW_MEETING, 'this.save.log.push({ at: this.now(), text: "Visit" });\n    ' + NEW_MEETING, FLAGS),
    mut("kin-reordered", F_KIN, KIN_LINE, KIN_LINE.replace(");", ").reverse();"), SAME_DRAW),
    mut("kin-has-the-special", F_KIN, KIN_LINE, KIN_LINE.replace("f.id !== specialId && ", ""), OWN_STAGE),
    mut("kin-has-secrets", F_KIN, KIN_LINE, KIN_LINE.replace(" && !isSecret(f.id)", ""), OWN_STAGE),
    # ---- decision 4: the wish, the hearts, not a meal ----
    mut("wish-has-the-treat", F_MEET, 'return menuOf(c).filter((f) => f !== "treat");', "return menuOf(c);", WISH_SET),
    mut("wish-may-repeat", F_MEET, "const pool = options.length >= 2 && last !== null ? options.filter((f) => f !== last) : options;", "const pool = options;", WISH_DIFF),
    mut("wish-filters-with-one", F_MEET, "options.length >= 2 && last !== null", "options.length >= 1 && last !== null", WISH_DIFF),
    mut("offer-after-card-pays", F_GAME, "if (!m || m.card || !c) return null;", "if (!m || !c) return null;", THIRD),
    mut("offer-wrong-counts", F_GAME, "if (food === m.wish) {", 'if (food === m.wish || food === "pellet") {', RIGHT_WRONG),
    mut("offer-wrong-feeds", F_GAME, OFFER_CUE, OFFER_CUE + '    if (result === "wrong") c.stats.hunger = Math.min(100, c.stats.hunger + 1);\n', RIGHT_WRONG),
    mut("offer-right-is-care", F_GAME, OFFER_CUE, OFFER_CUE + '    if (result === "right") c.counters.neglectMinutes = 0;\n', NOT_CARE),
    # ---- decision 6: the pay and the card ----
    mut("pay-no-clamp", F_MEET, "c.stats.happiness = clamp(c.stats.happiness + tuning.befriend.happiness);", "c.stats.happiness = c.stats.happiness + tuning.befriend.happiness;", PAY),
    mut("pay-repeat-pays", F_MEET, "if (save.met.includes(visitor)) return { repeat: true };", "if (save.met.includes(visitor)) { /* paid again */ }", REPEAT),
    mut("pay-not-remembered", F_MEET, "  save.met.push(visitor);\n", "", PAY),
    mut("pay-no-coins", F_MEET, "  save.coins += tuning.befriend.coins;\n", "", PAY),
    mut("pay-no-log-line", F_MEET, "  logEvent(save, nowMs, `Made friends with ${formName(visitor)}`);\n", "", PAY),
    mut("finish-puts-the-card-away", F_GAME, "m.card = { repeat: paid.repeat, shownAt: performance.now() };", "m.card = null;\n    this.meeting = null;", CARD_OPEN),
    # ---- decisions 5 and 14: only the finish marks the record, once ----
    mut("offer-marks-the-record", F_GAME, OFFER_CUE, OFFER_CUE + "    this.changed();\n", FLAGS),
    mut("start-marks-the-record", F_GAME, NEW_MEETING + '\n    this.listeners.forEach((listener) => listener());\n    return "started";', NEW_MEETING + '\n    this.changed();\n    this.listeners.forEach((listener) => listener());\n    return "started";', FLAGS),
    mut("leave-marks-the-record", F_GAME, "    if (!this.meeting) return;\n    this.meeting = null;\n", "    if (!this.meeting) return;\n    this.meeting = null;\n    this.changed();\n", FLAGS),
    mut("finish-marks-nothing", F_GAME, FINISH, FINISH.replace("    this.changed();\n", ""), FLAGS),
    mut("finish-marks-twice", F_GAME, FINISH, FINISH + "    this.changed();\n", FLAGS),
    mut("tick-marks-the-record", F_GAME, "if (this.meeting && this.meetingOver()) this.meeting = null; // the visit's end rule", "if (this.meeting && this.meetingOver()) this.meeting = null;\n    if (this.meeting) this.playerChanged = true; // the visit's end rule", MINUTE),
    # ---- decision 12: the end rule ----
    over(("not-alive", 'this.save.phase !== "alive" || ')),
    over(("born-at", "c.bornAt !== m.bornAt || ")),
    over(("form-id", "c.formId !== m.formId || ")),
    over(("soft-off", "!isSoft(this.save) || ")),
    over(("refusal", " || meetingRefusal(c) !== null")),
    mut("end-after-a-minute", F_GAME, NEW_MEETING, NEW_MEETING + "\n    (this as unknown as { meetStart: number }).meetStart = this.now();", MINUTE,
        also=[(OVER, OVER.replace("meetingRefusal(c) !== null;", "meetingRefusal(c) !== null || this.now() - (this as unknown as { meetStart: number }).meetStart >= 60_000;"))]),
    mut("changed-skips-the-end-rule", F_GAME, "    if (this.meeting && this.meetingOver()) this.meeting = null; // the visit's end rule", "    // (no end rule here)", ENDS),
    mut("live-meeting-skips-the-end-rule", F_GAME, "    if (this.meeting && this.meetingOver()) {\n      this.meeting = null;\n      this.listeners", "    if (false as boolean) {\n      this.meeting = null;\n      this.listeners", STALE),
    mut("set-screen-keeps-the-visit", F_GAME, "      this.meeting = null; // and a visit's hearts\n", "", REPLACE),
    mut("replace-save-keeps-the-visit", F_GAME, "    this.meeting = null; // (and a visit: it belongs to the old game's creature)\n", "", REPLACE),
    # ---- decision 10: the sounds ----
    mut("cue-dropped", F_GAME, OFFER_CUE, "", CUES),
    mut("cue-right-is-gift", F_SITES, MEETING_CUES, MEETING_CUES.replace('right: "eat"', 'right: "gift"'), SITE_CUES, T_SITES),
    mut("cue-wrong-is-eat", F_SITES, MEETING_CUES, MEETING_CUES.replace('wrong: "refuse"', 'wrong: "eat"'), SITE_CUES, T_SITES),
    mut("cue-friend-is-eat", F_SITES, MEETING_CUES, MEETING_CUES.replace('friend: "gift"', 'friend: "eat"'), SITE_CUES, T_SITES),
    # ---- decision 7: the `met` list ----
    mut("meetable-has-the-special", F_KIN, MEETABLE_LINE, MEETABLE_LINE.replace(" && form.id !== specialId", ""), MET63),
    mut("meetable-has-secrets", F_KIN, MEETABLE_LINE, MEETABLE_LINE.replace(" && !isSecret(form.id)", ""), MET63),
    mut("meetable-has-the-baby", F_KIN, MEETABLE_LINE, MEETABLE_LINE.replace("stageOrder.indexOf(combatTuning.minStage)", "0"), MET63),
    mut("meetable-drops-pebblin", F_KIN, MEETABLE_LINE, MEETABLE_LINE.replace("&& form.id !== specialId", '&& form.id !== specialId && form.id !== "pebblin"'), MET63),
    mut("meetable-no-own-key-check", F_KIN, "  if (!Object.prototype.hasOwnProperty.call(forms, formId)) return false;\n  const form = forms[formId]!;", "  const form = forms[formId]!;", MET_JUNK),
    mut("new-save-has-no-met", F_STATE, "    perfect: [],\n    met: [],\n    owned: [],", "    perfect: [],\n    owned: [],", MET_NEW),
    mut("migrate-adds-nothing", F_STATE, MET_LINE, "", MET_MIGRATE),
    mut("migrate-keeps-duplicates", F_STATE, "[...new Set(value.met.filter((id): id is string => typeof id === \"string\" && isMeetable(id)))]", 'value.met.filter((id): id is string => typeof id === "string" && isMeetable(id))', MET_JUNK),
    mut("migrate-keeps-junk", F_STATE, 'typeof id === "string" && isMeetable(id)', 'typeof id === "string"', MET_JUNK),
    mut("migrate-resets-met", F_STATE, MET_LINE, MET_LINE + "\n  value.met = [];", MET_JUNK),
    # ---- decision 8: the Book's two sets ----
    mut("shown-ignores-soft", F_BOOK, SHOWN_LINE, "return new Set([...save.book, ...save.met]);", SHOWN, T_BOOK),
    mut("shown-ignores-met", F_BOOK, SHOWN_LINE, "return new Set(save.book);", SHOWN, T_BOOK),
    mut("percent-ignores-met", F_HUD, PERCENT_LINE, "save.book.length", PERCENT, T_BOOK),
    mut("percent-ignores-soft", F_HUD, PERCENT_LINE, "new Set([...save.book, ...save.met]).size", PERCENT, T_BOOK),
    mut("label-says-raised-when-soft", F_RECIPES, CELL_WORD, 'const word = "raised";', LABEL, T_BOOK),
    mut("label-says-met-always", F_RECIPES, CELL_WORD, 'const word = "met";', LABEL, T_BOOK),
]

# Mutants argued to change nothing a test can see (each ran once by hand and survived, 2026-12-12):
#  - end-rule-no-creature: `!c` in `meetingOver` is the type guard for `save.creature` (null only in the egg phase, which `phase !== "alive"` already ends), so with a phase of "alive" it is never true for a save the game writes (`newSave`, `putInNewEgg` and dev.ts set it null with phase "egg"); `isSave` checks the phase string only, so a stored save with phase "alive" and no creature is not covered.
#  - set-screen-arena-clears-it: `setScreen` clearing the visit on a move TO the arena too. A visit is only started by the Visit button of the Arena bar (its only call site is `src/ui/ArenaBar.tsx`: `grep -rn "startMeeting(" src` finds that and the definition in game.ts),
#    and leaving the arena clears it, so no visit is open on any other screen, and a move arena to arena returns first (`this.screen === screen`).
EQUIVALENT = [
    over(("no-creature", "!c || ")),
    mut("set-screen-arena-clears-it", F_GAME, "      this.meeting = null; // and a visit's hearts\n    }", "    }\n    this.meeting = null;", REPLACE),
]

# Not mutated here (the screens' side, in mutate-soft-ui.py): the Visit button and its 44 px, the visit bar, the picture, the card's words and the Book's cells. A creature that goes on a job during a visit is not mutated
# on its own: the job leg of the end rule is `meetingRefusal`'s first reason, and the "refusal" mutant above removes it for all four reasons together; the unit test of each end (ENDS) loops over the reasons.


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
