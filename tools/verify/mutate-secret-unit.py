#!/usr/bin/env python3
# Mutation runner for the RULES of the secret adults (Broodkeep, adult slice A5, docs/adult-a5-plan.md section 6): the shell minutes a young counts (game/growth.ts), when a secret is grown and
# what the growth log says (game/growth.ts, game/sim.ts), the field a secret belongs to (data/fields.ts), the Book's Secret page, lineage, hint and card (data/book.ts, game/recipes.ts), the
# Forecast's shell rows, rival, lock and rule lines (game/forecast.ts), the fight list (game/combat/fight.ts), the loader (game/state.ts) and the numbers (data/tuning.ts). The screen side (the
# Book, the Forecast and the pictures in a browser) is the UI runner's: mutate-secret-ui.py.
#
# It works on a COPY of the repo (secret-unit-copy/), never on the real tree. Each mutant is one exact text replace whose `old` must occur exactly once in its file. Only the test file named in
# `expect_file` runs per mutant: a mutant counts only when ITS named test fails, so the rest of the suite cannot change the verdict. The baseline runs the WHOLE suite, which must pass
# unchanged. `--equivalents` runs the whole suite for each EQUIVALENT mutant.
#
#   python3 mutate-secret-unit.py --list   checks each `old` occurs once in the real files (the EQUIVALENT ones too), prints the table, runs no tests
#   python3 mutate-secret-unit.py          makes a fresh copy, runs the baseline, then every mutant, then checks the copy
#   python3 mutate-secret-unit.py --only id1,id2   the same, for these mutants only
#   python3 mutate-secret-unit.py --equivalents    runs the EQUIVALENT list (the mutants argued to change nothing) instead: exit 0 only when every one of them leaves every test passing
#
# Exit: 0 every mutant CAUGHT; 1 some mutant not CAUGHT (or an occurrence count is not 1); 2 baseline failed, the copy differs at the end, or an unknown or empty --only id.
# With --equivalents the codes are reversed for the mutants: 0 when every one of them SURVIVED (changed nothing), 1 when one is caught or fails any test; 2 as above.
# The machinery below the lists is the one of mutate-legacy-unit.py (A4.5), unchanged but for the names.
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
COPY = os.path.join(VERIFY_OUT, "secret-unit-copy")
ORIG = os.path.join(VERIFY_OUT, "secret-unit-orig")
OUT = os.path.join(VERIFY_OUT, "secret-unit-out")
T_SEC = "tests/secret.test.ts"
TESTS = [T_SEC]
BASELINE = []  # the whole suite
VITEST_ARGS = ["--cache=false", "--fsModuleCache=false", "--reporter=json"]
TEST_FILE = T_SEC
TIMEOUT_S = 600
EQUIV_MODE = False

F_GROWTH = "src/game/growth.ts"
F_FIELDS = "src/data/fields.ts"
F_BOOK = "src/data/book.ts"
F_REC = "src/game/recipes.ts"
F_FC = "src/game/forecast.ts"
F_SIM = "src/game/sim.ts"
F_FIGHT = "src/game/combat/fight.ts"
F_PERFECT = "src/game/perfect.ts"
F_STATE = "src/game/state.ts"
F_TUNING = "src/data/tuning.ts"


def mut(id, file, old, new, expect, test=T_SEC, also=()):
    # `also`: more (old, new) replaces in the same file, applied after the first; each `old` must occur exactly once too (for a mutant that needs two edits at once)
    return dict(id=id, file=file, old=old, new=new, expect=expect, expect_file=test, also=tuple(also))


# Test titles (substrings of the full test names in tests/secret.test.ts)
D_TIER = "calls a secret tier 1, so the star and the Forecast tier work, and no ordinary adult is changed"
D_FOODS = "gives a secret the foods of its own field (it is of that field)"
S_CELL = "counts 15 awake minutes in a field as a cell, for a young (29 minutes is one cell, 30 is two, 44 is two, 45 is three)"
S_NONE = "counts nothing at home, asleep, or away on a job; and nothing for a kid or an adult"
S_CATCHUP = "keeps counting while the app is closed: a 60 minute catch-up in the Water is 4 cells"
S_MOVES = "adds up the minutes of a young that moves between the fields, each field on its own"
S_OTHERS = "names the two fields a young has not grown up in"
S_ODD = "is odd only for a field's fourth young, and has shells only with 2 cells in each other field"
G_GROWS = "grows each odd young into its field's secret with tier 1 care and both shells, after the 48 hours and not a minute sooner"
G_ORDINARY = "gives the ordinary adult of the tier when one shell is short, a cell short, or the care is under tier 1"
G_OTHERYOUNG = "leaves the other young alone: a Cragpup with every shell and tier 1 care is a Gravelhorn"
G_SIM = "is chosen by the simulation: the creature changes form, the star is awarded, the Book has it and the log says how"
B_PAGE = "has a Secret page after the Special, holds 68 creatures, and each secret once"
B_LINE = "gives a secret the line [baby, kid, the field's fourth young, itself]"
B_HINT = "hints at a secret only once the young it grows from is raised"
B_RECIPE = "writes the recipe in four steps whose last names the other two fields and no creature"
B_DESCRIBE = "describes a secret by its field and never by a tier"
B_CARD = "keeps a secret's card to one line until the young it grows from is raised"
B_NEXT = "points at the first secret when all 65 ordinary creatures are raised"
F_WILD = "never meet a secret as the wild creature, in 300 seeded adult fights"
FC_ROWS = "shows a shell row for each other field on a field's fourth young, and on no other creature"
FC_CLAMP = "stops a shell row at the cells the secret needs: 45 minutes is 2 of 2 and nothing more to try, not 3 of 2"
FC_WHATIF = "previews the secret when the taps give both shells, and keeps the ordinary adult for one"
FC_LOCKED = "is not locked while the shells can still be earned in the awake minutes left, and locked when they cannot"
FC_RULES = "says in the rules what an odd young can become, and the Still open line names the shells"
FC_RIVAL = "offers the secret, labelled Secret, as the rival of an odd young at tier 2 that has its shells"
V_KEEPS = "loads a creature that is a secret, and keeps its Book entry and its star"
V_HOSTILE = "reads a hand-edited count (a string, a negative, null, NaN) without a crash, and only ever names a form of the plan"
V_SAVED = "keeps a young's shell minutes in the saved game, and a copy left at home earns none"
G_FORCED = "can be forced by the dev panel, with the log line and the star left to the real path"

MUTANTS = [
    # ---- the shell minutes (game/growth.ts countFieldMinute, game/sim.ts) ----
    mut("count-baby-only", F_GROWTH, 'if (stage !== "baby" && stage !== "young") return;', 'if (stage !== "baby") return;', S_CELL),
    mut("count-kid-too", F_GROWTH, 'if (stage !== "baby" && stage !== "young") return;', 'if (stage !== "baby" && stage !== "young" && stage !== "kid") return;', S_NONE),
    mut("count-adult-too", F_GROWTH, 'if (stage !== "baby" && stage !== "young") return;', 'if (stage !== "baby" && stage !== "young" && stage !== "adult") return;', S_NONE),
    mut("count-at-home", F_GROWTH, 'if (c.place === "home" || c.sleep !== null || c.job) return;', "if (c.sleep !== null || c.job) return;", S_NONE),
    mut("count-asleep", F_GROWTH, 'if (c.place === "home" || c.sleep !== null || c.job) return;', 'if (c.place === "home" || c.job) return;', S_NONE),
    mut("count-away", F_GROWTH, 'if (c.place === "home" || c.sleep !== null || c.job) return;', 'if (c.place === "home" || c.sleep !== null) return;', S_NONE),
    mut("count-fixed-field", F_GROWTH, "c.counters.fieldMinutes[c.place] = (c.counters.fieldMinutes[c.place] ?? 0) + 1;", "c.counters.fieldMinutes.water = (c.counters.fieldMinutes.water ?? 0) + 1;", S_MOVES),
    mut("count-every-other-minute", F_SIM, "        countFieldMinute(save.creature);", "        if (t % (2 * 60_000) === 0) countFieldMinute(save.creature);", S_CATCHUP),
    mut("tuning-cell-16", F_TUNING, "fieldCellMinutes: 15,", "fieldCellMinutes: 16,", S_CELL),
    mut("tuning-cell-14", F_TUNING, "fieldCellMinutes: 15,", "fieldCellMinutes: 14,", S_CELL),
    mut("tuning-shell-cells-1", F_TUNING, "shellCells: 2,", "shellCells: 1,", S_ODD),
    mut("tuning-shell-cells-3", F_TUNING, "shellCells: 2,", "shellCells: 3,", G_GROWS),
    # ---- the other two fields, the odd young and the shells (game/growth.ts) ----
    mut("shells-own-field", F_GROWTH, "return openFieldIds.filter((id) => id !== own);", "return [...openFieldIds];", S_OTHERS),
    mut("shells-fixed-pair", F_GROWTH, "return openFieldIds.filter((id) => id !== own);", "return openFieldIds.slice(1);", S_OTHERS),
    mut("shells-one-field-enough", F_GROWTH, "shellFields(c).every((id) => fieldCells(c, id) >= g.shellCells)", "shellFields(c).some((id) => fieldCells(c, id) >= g.shellCells)", S_ODD),
    mut("shells-nan-counts", F_GROWTH, "shellFields(c).every((id) => fieldCells(c, id) >= g.shellCells)", "shellFields(c).every((id) => !(fieldCells(c, id) < g.shellCells))", V_HOSTILE),
    mut("odd-any-young", F_GROWTH, "planOf(own).youngOther === c.formId;", "true;", G_OTHERYOUNG),
    mut("odd-not-only-young-stage", F_GROWTH, 'own !== null && getForm(c.formId).stage === "young" && planOf(own).youngOther === c.formId', 'own !== null && getForm(c.formId).stage === "baby" && planOf(own).youngOther === c.formId', S_ODD),
    # ---- when a secret is grown (game/growth.ts pickAdult, nextForm, adultTier) ----
    mut("pick-tier-not-required", F_GROWTH, "if (tierOf(c) === 1 && hasShells(c)) return planOf(field).secret;", "if (hasShells(c)) return planOf(field).secret;", G_ORDINARY),
    mut("pick-tier-2-enough", F_GROWTH, "if (tierOf(c) === 1 && hasShells(c)) return planOf(field).secret;", "if (tierOf(c) <= 2 && hasShells(c)) return planOf(field).secret;", G_ORDINARY),
    mut("pick-never-secret", F_GROWTH, "if (tierOf(c) === 1 && hasShells(c)) return planOf(field).secret;", "if (false) return planOf(field).secret;", G_GROWS),
    mut("next-ignores-young-hours", F_GROWTH, 'return hours >= g.youngHours ? pickAdult(c) : null;', "return pickAdult(c);", G_GROWS),
    mut("adult-tier-null", F_GROWTH, "for (const id of openFieldIds) if (planOf(id).secret === formId) return 1;\n", "", D_TIER),
    mut("adult-tier-2", F_GROWTH, "for (const id of openFieldIds) if (planOf(id).secret === formId) return 1;\n", "for (const id of openFieldIds) if (planOf(id).secret === formId) return 2;\n", D_TIER),
    # isPerfectGrowUp (game/perfect.ts) rejecting a secret: the star list would never hold one (`isSecret` is imported by the second edit)
    mut("perfect-rejects-secret", F_PERFECT, "return adultTier(nextFormId) === 1 && lifeMistakes(c) === 0;", "return adultTier(nextFormId) === 1 && !isSecret(nextFormId) && lifeMistakes(c) === 0;", G_SIM,
        also=[('import { adultTier } from "./growth";', 'import { adultTier } from "./growth";\nimport { isSecret } from "../data/fields";')]),
    # ---- the field of a secret, the log line (data/fields.ts, game/sim.ts) ----
    mut("field-of-secret-null", F_FIELDS, "young.includes(formId) || plan.secret === formId || ", "young.includes(formId) || ", D_FOODS),
    mut("log-line-missing", F_SIM, "  if (isSecret(next)) {\n    // How a secret is found", "  if (false) {\n    // How a secret is found", G_SIM),
    mut("log-line-all-fields", F_SIM, "const others = openFieldIds.filter((id) => id !== fieldOfForm(next)).map", "const others = openFieldIds.map", G_SIM),
    mut("log-line-when-forced", F_SIM, "  logEvent(save, t, `${from} evolved into ${getForm(formId).name}`);\n", "  logEvent(save, t, `${from} evolved into ${getForm(formId).name}`);\n  if (isSecret(formId)) logEvent(save, t, `${getForm(formId).name} grew up in secret from ${from}`);\n", G_FORCED),
    # ---- the Book (data/book.ts, game/recipes.ts) ----
    mut("book-page-missing", F_BOOK, '      { title: "Secret", rows: [secretIds] },\n', "", B_PAGE),
    mut("book-page-before-special", F_BOOK, '      { title: "Special", rows: [[specialId]] },\n      { title: "Secret", rows: [secretIds] },\n', '      { title: "Secret", rows: [secretIds] },\n      { title: "Special", rows: [[specialId]] },\n', B_PAGE),
    mut("book-page-one-secret", F_BOOK, '{ title: "Secret", rows: [secretIds] },', '{ title: "Secret", rows: [secretIds.slice(0, 2)] },', B_PAGE),
    mut("lineage-wrong-parent", F_BOOK, "if (isSecret(formId)) return [baby, plan.kid, plan.youngOther, formId];", "if (isSecret(formId)) return [baby, plan.kid, formId];", B_LINE),
    mut("hint-before-parent", F_BOOK, "if (!found.has(parent)) return null;", "if (!found.has(parent) && !isSecret(formId)) return null;", B_HINT),
    mut("hint-text", F_BOOK, 'export const secretHint = "Shells from both other fields";', 'export const secretHint = "Shells from other fields";', B_HINT),
    mut("hint-never", F_BOOK, "if (isSecret(formId)) return secretHint;", "if (isSecret(formId)) return null;", B_HINT),
    mut("recipe-names-creature", F_REC, '`and at least ${g.shellCells} cells (${g.shellCells * g.fieldCellMinutes} awake minutes) in each of the ${others.join(" and the ")}.`,', '`and at least ${g.shellCells} cells (${g.shellCells * g.fieldCellMinutes} awake minutes) in each of the ${others.join(" and the ")}, as Mossmantle did.`,', B_RECIPE),
    mut("recipe-secret-step-missing", F_REC, "  if (isSecret(formId)) return recipeText.secret(openFieldIds.filter((id) => id !== field).map((id) => fields[id].name));\n", "", B_RECIPE),
    mut("describe-by-tier", F_REC, "    if (isSecret(formId)) return `a secret adult${place}`;\n", "", B_DESCRIBE),
    mut("card-hidden-after-parent", F_REC, " && !found.has(formId) && !found.has(lineageOf(formId).at(-2) as string);", " && !found.has(formId);", B_CARD),
    mut("card-hidden-for-all", F_REC, "return isSecret(formId) && !found.has(formId)", "return !found.has(formId)", B_CARD),  # the parent clause stays: only the isSecret test goes, so an ordinary form is "hidden" too
    mut("next-skips-secrets", F_REC, "  for (const id of bookIds()) {\n    if (found.has(id)) continue;\n    const recipe = recipeOf(id);", "  for (const id of bookIds()) {\n    if (found.has(id) || isSecret(id)) continue;\n    const recipe = recipeOf(id);", B_NEXT),
    # ---- the fight list (game/combat/fight.ts) ----
    mut("fight-list-has-secrets", "src/data/kin.ts", " && f.id !== specialId && !isSecret(f.id));", " && f.id !== specialId);", F_WILD),
    # ---- the Forecast (game/forecast.ts) ----
    mut("rows-for-every-young", F_FC, "      if (isOddYoung(c)) {\n        const secret = planOf(fieldOfForm(c.formId)!).secret;", "      if (true) {\n        const secret = planOf(fieldOfForm(c.formId)!).secret;", FC_ROWS),
    mut("row-value-unclamped", F_FC, "value: Math.min(g.shellCells, fieldCells(c, id)),", "value: fieldCells(c, id),", FC_CLAMP),
    mut("row-taps-unclamped", F_FC, "maxTaps: Math.max(0, g.shellCells - fieldCells(c, id)),", "maxTaps: g.shellCells,", FC_CLAMP),
    mut("row-per-tap-1", F_FC, "perTap: g.fieldCellMinutes,\n            maxTaps: Math.max(0, g.shellCells", "perTap: 1,\n            maxTaps: Math.max(0, g.shellCells", FC_WHATIF),
    mut("row-leads-never", F_FC, "leads: leader === secret,", "leads: false,", FC_WHATIF),
    mut("rival-ordinary-for-secret", F_FC, "const better = secretNext ? planOf(field).secret : adults[tier - 2]!;", "const better = adults[tier - 2]!;", FC_RIVAL),
    mut("rival-labelled-tier-for-secret", F_FC, 'const label = secretNext ? "Secret" : `Tier ${tier - 1}`;', "const label = `Tier ${tier - 1}`;", FC_RIVAL),
    mut("rival-secret-without-shells", F_FC, "const secretNext = tier === 2 && hasShells(c);", "const secretNext = tier === 2;", FC_RIVAL),
    mut("locked-without-shell-bound", F_FC, "      if (canStillGainShells(c, left)) return false;\n", "", FC_LOCKED),
    mut("locked-needs-no-minutes", F_FC, "return need <= left;", "return true;", FC_LOCKED),
    mut("rule-line-missing", F_FC, "        ...(isOddYoung(c)\n          ? [", "        ...(false\n          ? [", FC_RULES),
    mut("still-open-no-shells", F_FC, '${isOddYoung(c) ? ", shells" : ""}', '${""}', FC_RULES),
    # ---- the loader (game/state.ts) ----
    mut("loader-drops-adults-from-perfect", F_STATE, "Object.prototype.hasOwnProperty.call(forms, id)))] : [];", 'Object.prototype.hasOwnProperty.call(forms, id) && forms[id]!.stage !== "adult"))] : [];', V_KEEPS),
    mut("loader-drops-field-minutes", F_STATE, "  if (!isSave(value)) return null;\n  // A save from before the Creature Book", "  if (!isSave(value)) return null;\n  if (value.creature) value.creature.counters.fieldMinutes = {};\n  // A save from before the Creature Book", V_SAVED),
]

# Mutants argued to change nothing a test can see. Each must leave the whole suite passing (`--equivalents`); the argument is in the comment.
EQUIVALENT = [
    # The young's own field minutes are counted and read by nothing (`shellFields` leaves the own field out, `fieldCells` of it is shown nowhere, plan decision 1), so not counting them changes no form, row or line.
    mut("own-field-not-counted", F_GROWTH, "  c.counters.fieldMinutes[c.place] = (c.counters.fieldMinutes[c.place] ?? 0) + 1;\n}", '  if (stage === "young" && c.place === fieldOfForm(c.formId)) return;\n  c.counters.fieldMinutes[c.place] = (c.counters.fieldMinutes[c.place] ?? 0) + 1;\n}', "(none)", T_SEC),
]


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
    return re.findall(r'\bit\(\s*"((?:[^"\\]|\\.)*)"', text)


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
