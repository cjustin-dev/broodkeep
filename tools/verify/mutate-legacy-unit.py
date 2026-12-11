#!/usr/bin/env python3
# Mutation runner for the RULES of Legacy (Broodkeep, adult slice A4.5, docs/adult-a4-plan.md section 18): what a life earns and what is offered (game/legacy.ts), the retire's record and the
# waiting flag, choosing and setting aside (game/actions.ts), the strength gift (game/combat/stats.ts), the loader's checks of every new saved field (game/state.ts), the colour swap and "its
# colour" (art/recolour.ts, art/face.ts), the card's gate and what a choice does in the game (ui/game.ts), and every number and word. The screen side (the card, the Book, the pictures in a
# browser) is the UI runner's: mutate-legacy-ui.py.
#
# It works on a COPY of the repo (legacy-unit-copy/), never on the real tree. Each mutant is one exact text replace whose `old` must occur exactly once in its file. Only the test file named in
# `expect_file` runs per mutant: a mutant counts only when ITS named test fails, so the rest of the suite cannot change the verdict. The baseline runs the WHOLE suite, which must pass
# unchanged. `--equivalents` runs the whole suite for each EQUIVALENT mutant.
#
#   python3 mutate-legacy-unit.py --list   checks each `old` occurs once in the real files (the EQUIVALENT ones too), prints the table, runs no tests
#   python3 mutate-legacy-unit.py          makes a fresh copy, runs the baseline, then every mutant, then checks the copy
#   python3 mutate-legacy-unit.py --only id1,id2   the same, for these mutants only
#   python3 mutate-legacy-unit.py --equivalents    runs the EQUIVALENT list (the mutants argued to change nothing) instead: exit 0 only when every one of them leaves every test passing
#
# Exit: 0 every mutant CAUGHT; 1 some mutant not CAUGHT (or an occurrence count is not 1); 2 baseline failed, the copy differs at the end, or an unknown or empty --only id.
# With --equivalents the codes are reversed for the mutants: 0 when every one of them SURVIVED (changed nothing), 1 when one is caught or fails any test; 2 as above.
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
COPY = os.path.join(VERIFY_OUT, "legacy-unit-copy")
ORIG = os.path.join(VERIFY_OUT, "legacy-unit-orig")
OUT = os.path.join(VERIFY_OUT, "legacy-unit-out")
T_LEG = "tests/legacy.test.ts"
T_REC = "tests/recolour.test.ts"
T_GAME = "tests/gift-game.test.ts"
T_TAP = "tests/tappables-game.test.ts"
T_INIT = "tests/initiative-game.test.ts"
TESTS = [T_LEG, T_REC, T_GAME, T_TAP, T_INIT]
BASELINE = []  # the whole suite
VITEST_ARGS = ["--cache=false", "--fsModuleCache=false", "--reporter=json"]
TEST_FILE = T_LEG
TIMEOUT_S = 600
EQUIV_MODE = False

F_LEG = "src/game/legacy.ts"
F_ACT = "src/game/actions.ts"
F_STATS = "src/game/combat/stats.ts"
F_STATE = "src/game/state.ts"
F_TUNING = "src/data/tuning.ts"
F_RC = "src/art/recolour.ts"
F_FACE = "src/art/face.ts"
F_GAME = "src/ui/game.ts"


def mut(id, file, old, new, expect, test=T_LEG, also=()):
    # `also`: more (old, new) replaces in the same file, applied after the first; each `old` must occur exactly once too (for a mutant that needs two edits at once)
    return dict(id=id, file=file, old=old, new=new, expect=expect, expect_file=test, also=tuple(also))


# Test titles (substrings of the full test names)
L_TIE = "a tie goes to the first of vit, str, def, spi, spd"
L_NONE = "a life that trained nothing leaves no `best` (no key at all)"
L_BOND = "its Bond level: 299 XP is level 1, 300 is 2, 799 is 2, 800 is 3; no Bond is level 1"
L_BEST = "its most trained stat and the points"
L_NUMBERS = "the numbers are 5 trained points and Bond level 3, +3 for the whole life, and a Bond that starts at level 2"
L_STAT5 = "the strength from 5 trained points: 4 is not enough, 5 is"
L_TOY3 = "the toy from Bond level 3: 2 is not enough, 3 is"
L_COLOUR_ALWAYS = "the colour is always offered"
L_WAIT_ADULT = "an Adult Mode retire puts `waiting` on the new record, and only on it"
L_WAIT_KID = "a Kid Mode retire leaves nothing waiting"
L_WAIT_FLAG = "`waitingLife` is the record that carries the flag, not the newest one"
L_WAIT_SECOND = "a second retire takes `waiting` off the first, once, with a log line: at most one gift waits"
L_WAIT_KID_OLDER = "a Kid Mode retire also takes an older waiting gift off, and leaves none"
L_PASS_COLOUR = "the colour: the creature gets it, the life gets its receipt and stops waiting, one log line, the Book is as it was"
L_PASS_GOLD = "a perfect life's colour carries the star (gold)"
L_PASS_STAT = "the strength: +3 on that stat only, and the hit points follow when it is vitality"
L_PASS_TOY = "the toy: Bond starts at level 2 (300 XP) when it was lower, and stays when it was higher; the chain and the last pet are not touched"
L_NO_GIFT = "sets it aside: nothing waits, no receipt, no gift on the creature"
L_CATCHUP = "catches the game up first: a creature that died in the time since the last step is not given the gift"
L_NOT_EARNED = "a gift the life did not earn"
L_KID_REFUSED = "Kid Mode (the same check as the other adult actions)"
L_ORDER = "a second choice after the first"
L_HAS_GIFT = "a creature that already wears a gift"
L_L_WAITING = "`waiting` is kept only when it is `true`"
L_L_LAST = "of several records that wait, only the last stays: at most one gift waits"
L_L_PASSED = "`passed` is one of the three kinds; a bad one is dropped alone; a gift that was given is not still waiting"
L_L_WEARS = "`waiting` goes when the living creature already wears a gift"
L_L_BEST = "`best` needs a combat stat and a positive whole number of points; a bad one is dropped alone"
L_L_BOND = "`bond` is a whole number from 1 to 10; a bad one is dropped alone"
L_L_KINDS = "a creature's gift: each kind whole, or none"
L_L_PERFECT = "a creature's gift: `perfect` is kept only when it is `true`, and only on the colour"
L_L_BADGIFT = "a creature's gift: a bad kind, a missing or bad stat for the strength, or a `from` that is not a string is dropped"
L_WORDS = "no string a gift says or shows holds a banned word"
L_SENTENCES = "the sentences the card shows, as written (a literal for each kind)"

R_STRENGTH = "the swap strength is 0.6"
R_BLUE = "gives every body letter the hue of a blue colour and moves its saturation 0.6 of the way, keeping its brightness"
R_FACE = "the eight face letters keep their colours, the others all change (but black)"
R_BRIGHT = "every body colour keeps its brightness (the largest channel) and gains the hue"
R_INPUT = "does not change the palette it is given"
R_FORMCOLOUR = "each of the three rules is pinned by a form that a wrong rule would colour differently"
R_TIE = "a tie goes to the smaller hex string, whatever the order they were counted in"
R_LEGACYCOLOUR = "its form's colour for the colour gift, gold for a perfect life's, none for the other gifts and for no gift"
R_KEY = "the cache key part is empty for no colour and carries the colour otherwise"
R_ROWS = "keeps the rows and the face letters, and changes the body colours"
R_CACHE = "a plain picture is not changed by a recoloured one, in either order"
R_HAT = "a hat on the first and on the second drawing sits on a recoloured body and keeps its own colours"

G_KID = "not in Kid Mode, even with a gift waiting in the save"
G_NOT_DUE = "not when nothing waits, when the creature already wears a gift, for an egg, or for a dead creature"
G_HABITAT = "the habitat screen: the gift stays due, the card is not shown, and it shows again when that ends"
G_PANEL = "an open panel: the gift stays due, the card is not shown, and it shows again when that ends"
G_LATER = "puts the card away for this creature, wakes the screens, and is not a change the player made (nothing is saved)"
G_LATER_BORN = "stays away through ticks, and comes back for another creature (another bornAt) or when the Book asks for it"
G_MENU = "a panel that opens and closes wakes the screens once each way"
G_SCENE = "the card waits for a hatch the screen has not seen yet, and for its scene, and shows when the scene is over (the screens are woken then)"
G_SCENE_SLEEP = "a creature that evolves in its sleep has no scene: the card is held back until the Stage has seen the new form, and the screens are woken then"
G_PASS_COLOUR = "the colour: the creature wears it, the card goes, the creature hops, and a note says what it was given"
G_PASS_STAT = "the strength: its stat and +3 in the note"
G_PASS_TOY = "the toy: Bond level 2 in the note"
G_ASLEEP = "a creature that sleeps gets the gift and the note, and does not hop out of bed"
G_DOUBLE = "a second tap on a gift (a double tap, or an open copy of the card) changes nothing and says nothing new"
TAP_ROW = "a gift card waiting: no spawn for 120 s"
INIT_ROW = "a gift card waiting: makes none for 120 seconds"

MUTANTS = [
    # ---- what a life earns (game/legacy.ts earnedBy) ----
    mut("earned-tie-to-last", F_LEG, "if (points > (best?.points ?? 0)) best = { stat, points };", "if (points >= (best?.points ?? 0)) best = { stat, points };", L_TIE),
    mut("earned-zero-counts", F_LEG, "if (points > (best?.points ?? 0)) best = { stat, points };", "if (points > (best?.points ?? -1)) best = { stat, points };", L_NONE),
    mut("earned-bond-fixed", F_LEG, "bond: bondLevel(c) };", "bond: 1 };", L_BOND),
    mut("earned-best-dropped", F_LEG, "return { ...(best ? { best } : {}), bond: bondLevel(c) };", "return { bond: bondLevel(c) };", L_BEST),
    # ---- what waits ----
    mut("waiting-life-is-newest", F_LEG, "return save.retired.find((life) => life.waiting === true) ?? null;", "return save.retired[save.retired.length - 1] ?? null;", L_WAIT_FLAG),
    mut("retire-waiting-in-kid-mode", F_ACT, "...(isAdultSave(save) ? { waiting: true as const } : {}),", "waiting: true as const,", L_WAIT_KID),
    mut("retire-waiting-never", F_ACT, "...(isAdultSave(save) ? { waiting: true as const } : {}),", "", L_WAIT_ADULT),
    mut("retire-older-keeps-waiting", F_ACT, "    delete older.waiting;\n", "", L_WAIT_SECOND),
    mut("retire-older-no-log", F_ACT, "    logEvent(save, nowMs, legacyText.logNotPassed(formName(older.formId)));\n", "", L_WAIT_SECOND),
    mut("retire-older-only-in-adult", F_ACT, "for (const older of save.retired) {", "for (const older of isAdultSave(save) ? save.retired : []) {", L_WAIT_KID_OLDER),
    mut("retire-best-dropped", F_ACT, "    ...(earned.best ? { best: earned.best } : {}),\n", "", L_BEST),
    mut("retire-bond-dropped", F_ACT, "    bond: earned.bond,\n", "", L_BOND),
    # ---- what is offered ----
    mut("offers-stat-needs-more", F_LEG, "earned: (life.best?.points ?? 0) >= t.statMinTrained,", "earned: (life.best?.points ?? 0) > t.statMinTrained,", L_STAT5),
    mut("offers-stat-needs-less", F_LEG, "earned: (life.best?.points ?? 0) >= t.statMinTrained,", "earned: (life.best?.points ?? 0) >= t.statMinTrained - 1,", L_STAT5),
    mut("offers-toy-needs-more", F_LEG, "earned: (life.bond ?? 0) >= t.toyLevel }", "earned: (life.bond ?? 0) > t.toyLevel }", L_TOY3),
    mut("offers-toy-needs-less", F_LEG, "earned: (life.bond ?? 0) >= t.toyLevel }", "earned: (life.bond ?? 0) >= t.toyLevel - 1 }", L_TOY3),
    mut("offers-colour-needs-training", F_LEG, '{ kind: "tint", earned: true },', '{ kind: "tint", earned: life.best !== undefined },', L_COLOUR_ALWAYS),
    mut("offers-stat-without-stat", F_LEG, "...(life.best ? { stat: life.best.stat } : {}) },", "},", L_STAT5),
    # ---- the numbers ----
    mut("tuning-stat-bonus", F_TUNING, "statBonus: 3,", "statBonus: 4,", L_NUMBERS),
    mut("tuning-stat-min", F_TUNING, "statMinTrained: 5,", "statMinTrained: 6,", L_NUMBERS),
    mut("tuning-toy-level", F_TUNING, "toyLevel: 3,", "toyLevel: 4,", L_NUMBERS),
    mut("tuning-toy-start", F_TUNING, "toyStartLevel: 2,", "toyStartLevel: 3,", L_NUMBERS),
    mut("tuning-recolour", F_TUNING, "recolour: 0.6,", "recolour: 0.5,", R_STRENGTH, T_REC),
    mut("tuning-gold", F_TUNING, 'gold: "#f2c14e",', 'gold: "#f2c14f",', R_LEGACYCOLOUR, T_REC),
    # ---- choosing and setting aside (game/actions.ts) ----
    mut("choose-no-catch-up", F_ACT, "export function chooseGift(save: Save, kind: GiftKind, nowMs: number): GiftResult {\n  aliveOrAway(save, nowMs); // catches up (it hides an away creature from `alive`, and this gift does not need it at home)\n", "export function chooseGift(save: Save, kind: GiftKind, nowMs: number): GiftResult {\n", L_CATCHUP),
    mut("decline-no-catch-up", F_ACT, "export function declineGift(save: Save, nowMs: number): DeclineResult {\n  aliveOrAway(save, nowMs);\n", "export function declineGift(save: Save, nowMs: number): DeclineResult {\n", L_CATCHUP),
    mut("choose-no-receipt", F_ACT, "  life.passed = kind;\n", "", L_PASS_COLOUR),
    mut("choose-still-waiting", F_ACT, "  delete life.waiting;\n  logEvent(save, nowMs, legacyText.logPassed(", "  logEvent(save, nowMs, legacyText.logPassed(", L_PASS_COLOUR),
    mut("choose-toy-no-bond", F_ACT, '  if (kind === "toy") c.bond = { ...bondOf(c), xp: toyXp(c) };\n', "", L_PASS_TOY),
    mut("choose-toy-resets-chain", F_ACT, "c.bond = { ...bondOf(c), xp: toyXp(c) };", "c.bond = { xp: toyXp(c), chain: 0, at: 0 };", L_PASS_TOY),
    mut("toy-lowers-bond", F_LEG, "return Math.max(bondOf(c).xp, tuning.bond.levelAt[tuning.legacy.toyStartLevel - 1] as number);", "return tuning.bond.levelAt[tuning.legacy.toyStartLevel - 1] as number;", L_PASS_TOY),
    mut("toy-level-off-by-one", F_LEG, "tuning.bond.levelAt[tuning.legacy.toyStartLevel - 1] as number);", "tuning.bond.levelAt[tuning.legacy.toyStartLevel] as number);", L_PASS_TOY),
    mut("legacy-perfect-dropped", F_LEG, '  if (kind === "tint") return { kind, from: life.formId, ...(life.perfect === true ? { perfect: true as const } : {}) };', '  if (kind === "tint") return { kind, from: life.formId };', L_PASS_GOLD),
    mut("decline-keeps-waiting", F_ACT, "  delete life.waiting;\n  logEvent(save, nowMs, legacyText.logNone(", "  logEvent(save, nowMs, legacyText.logNone(", L_NO_GIFT),
    # ---- refusals (game/legacy.ts giftRefusal) ----
    mut("refusal-adult-removed", F_LEG, '  if (!isAdultSave(save)) return "not-adult";\n', "", L_KID_REFUSED),
    mut("refusal-earned-removed", F_LEG, 'if (kind !== null && !giftOffers(life).some((offer) => offer.kind === kind && offer.earned)) return "not-earned";', "", L_NOT_EARNED),
    mut("refusal-has-gift-removed", F_LEG, '  if (c.legacy) return "has-gift";\n', "", L_HAS_GIFT),
    mut("refusal-order-gift-first", F_LEG, '  if (!life) return "nothing";\n  if (c.legacy) return "has-gift";\n', '  if (c.legacy) return "has-gift";\n  if (!life) return "nothing";\n', L_ORDER),
    # ---- the strength gift (game/combat/stats.ts) ----
    mut("bonus-other-stats", F_STATS, "c.legacy.stat === stat ? tuning.legacy.statBonus : 0;", "c.legacy.stat !== stat ? tuning.legacy.statBonus : 0;", L_PASS_STAT),
    mut("bonus-not-added", F_STATS, "(c.trained?.[stat] ?? 0) + legacyBonus(c, stat);", "(c.trained?.[stat] ?? 0);", L_PASS_STAT),
    # ---- the loader (game/state.ts) ----
    mut("loader-first-waiting", F_STATE, "for (let i = value.retired.length - 1; i >= 0; i--) {", "for (let i = 0; i < value.retired.length; i++) {", L_L_LAST),
    mut("loader-wears-ignored", F_STATE, "    if (kept || wears) delete life.waiting;", "    if (kept) delete life.waiting;", L_L_WEARS),
    mut("loader-waiting-beats-passed", F_STATE, "  if (isGiftKind(v.passed)) life.passed = v.passed;\n  else if (v.waiting === true) life.waiting = true;", "  if (isGiftKind(v.passed)) life.passed = v.passed;\n  if (v.waiting === true) life.waiting = true;", L_L_PASSED),
    mut("loader-waiting-truthy", F_STATE, "  else if (v.waiting === true) life.waiting = true;", "  else if (v.waiting) life.waiting = true;", L_L_WAITING),
    mut("loader-passed-any-string", F_STATE, "  if (isGiftKind(v.passed)) life.passed = v.passed;", '  if (typeof v.passed === "string") life.passed = v.passed as GiftKind;', L_L_PASSED),
    mut("loader-best-zero-points", F_STATE, "isWhole(best.points, 1, Number.MAX_SAFE_INTEGER)", "isWhole(best.points, 0, Number.MAX_SAFE_INTEGER)", L_L_BEST),
    mut("loader-best-any-stat", F_STATE, "best !== null && isCombatStat(best.stat) && isWhole(", "best !== null && typeof best.stat === \"string\" && isWhole(", L_L_BEST),
    mut("loader-bond-zero", F_STATE, "isWhole(v.bond, 1, tuning.bond.levelAt.length)", "isWhole(v.bond, 0, tuning.bond.levelAt.length)", L_L_BOND),
    mut("loader-bond-eleven", F_STATE, "isWhole(v.bond, 1, tuning.bond.levelAt.length)", "isWhole(v.bond, 1, tuning.bond.levelAt.length + 1)", L_L_BOND),
    mut("loader-gift-from-any", F_STATE, 'if (!isGiftKind(v.kind) || typeof v.from !== "string") return undefined;', "if (!isGiftKind(v.kind)) return undefined;", L_L_BADGIFT),
    mut("loader-gift-stat-unchecked", F_STATE, 'if (v.kind === "stat") return isCombatStat(v.stat) ? { kind: "stat", from: v.from, stat: v.stat } : undefined;', 'if (v.kind === "stat") return { kind: "stat", from: v.from, stat: v.stat as CombatStat };', L_L_BADGIFT),
    mut("loader-gift-perfect-truthy", F_STATE, '...(v.perfect === true ? { perfect: true as const } : {}) };\n  return { kind: "toy"', '...(v.perfect ? { perfect: true as const } : {}) };\n  return { kind: "toy"', L_L_PERFECT),
    mut("loader-gift-perfect-on-toy", F_STATE, '  return { kind: "toy", from: v.from };', '  return { kind: "toy", from: v.from, ...(v.perfect === true ? { perfect: true as const } : {}) };', L_L_PERFECT),
    # ---- the colour swap (art/recolour.ts, art/face.ts) ----
    mut("recolour-face-letters-swap", F_RC, "if (FACE_LETTERS.includes(letter)) {\n      out[letter] = hex;", "if (false) {\n      out[letter] = hex;", R_FACE, T_REC),
    mut("recolour-brightness-lost", F_RC, "out[letter] = toHex(hsvToRgb([hue, s * (1 - k) + sat * k, v]));", "out[letter] = toHex(hsvToRgb([hue, s * (1 - k) + sat * k, 1]));", R_BRIGHT, T_REC),
    mut("recolour-hue-kept", F_RC, "out[letter] = toHex(hsvToRgb([hue, s * (1 - k) + sat * k, v]));", "out[letter] = toHex(hsvToRgb([rgbToHsv(toRgb(hex))[0], s * (1 - k) + sat * k, v]));", R_BLUE, T_REC),
    mut("recolour-saturation-whole", F_RC, "out[letter] = toHex(hsvToRgb([hue, s * (1 - k) + sat * k, v]));", "out[letter] = toHex(hsvToRgb([hue, sat, v]));", R_BLUE, T_REC),
    mut("recolour-edits-input", F_RC, "const out: Record<string, string> = {};\n  for (const [letter, hex] of Object.entries(palette)) {\n    if (FACE_LETTERS", "const out: Record<string, string> = palette;\n  for (const [letter, hex] of Object.entries(palette)) {\n    if (FACE_LETTERS", R_INPUT, T_REC),
    mut("colour-counts-outline", F_RC, "if (!open) count.set(hex, (count.get(hex) ?? 0) + 1);", "count.set(hex, (count.get(hex) ?? 0) + 1);", R_FORMCOLOUR, T_REC),
    mut("colour-counts-face-letters", F_RC, 'if (letter === "." || FACE_LETTERS.includes(letter) || !hex) continue;', 'if (letter === "." || !hex) continue;', R_FORMCOLOUR, T_REC),
    mut("colour-reads-second-drawing", F_RC, "form.idle.forEach((row, y) => {\n      for (let x = 0; x < row.length; x++) {\n        const letter = row[x] as string;\n        const hex = form.palette[letter];\n        if (letter === \".\" || FACE_LETTERS.includes(letter) || !hex) continue;\n        const open = [form.idle[y - 1]?.[x], form.idle[y + 1]?.[x], row[x - 1], row[x + 1]]", "form.idle2.forEach((row, y) => {\n      for (let x = 0; x < row.length; x++) {\n        const letter = row[x] as string;\n        const hex = form.palette[letter];\n        if (letter === \".\" || FACE_LETTERS.includes(letter) || !hex) continue;\n        const open = [form.idle2[y - 1]?.[x], form.idle2[y + 1]?.[x], row[x - 1], row[x + 1]]", R_FORMCOLOUR, T_REC),
    mut("colour-tie-to-larger", F_RC, "(n === best && hex < (found as string))", "(n === best && hex > (found as string))", R_TIE, T_REC),
    mut("legacy-colour-gold-ignored", F_RC, "return legacy.perfect === true ? tuning.legacy.gold : formColour(legacy.from);", "return formColour(legacy.from);", R_LEGACYCOLOUR, T_REC),
    mut("legacy-colour-any-kind", F_RC, 'if (legacy?.kind !== "tint") return null;', "if (!legacy) return null;", R_LEGACYCOLOUR, T_REC),
    mut("colour-key-empty", F_RC, 'export const colourKey = (colour: string | null): string => (colour ? `:rc${colour}` : "");', 'export const colourKey = (colour: string | null): string => "";', R_KEY, T_REC),
    mut("face-key-without-colour", F_FACE, "${rows === form.idle ? 0 : 1}${colourKey(recolour)}${softKey(soft)}`;", "${rows === form.idle ? 0 : 1}${softKey(soft)}`;", R_CACHE, T_REC),
    mut("face-hat-first-plain", F_FACE, "withHat(faceSprite(form, kind, frame, null, recolour, soft), hat,", "withHat(faceSprite(form, kind, frame, null, null, soft), hat,", R_HAT, T_REC),
    mut("face-base-palette-plain", F_FACE, "const palette = recolour ? recolourPalette(form.palette, recolour) : form.palette;", "const palette = form.palette;", R_ROWS, T_REC),
    # ---- the words ----
    mut("words-banned-word", F_LEG, '  none: "No gift",', '  none: "Lose the gift",', L_WORDS),
    mut("words-toy-need", F_LEG, "const need = `Needs Bond level ${tuning.legacy.toyLevel}`;", "const need = `Bond level ${tuning.legacy.toyLevel} is needed`;", L_SENTENCES),
    mut("words-heading", F_LEG, "heading: (name: string) => `A gift from ${name}`,", "heading: (name: string) => `A present from ${name}`,", L_SENTENCES),
    # ---- the card's gate and a choice in the game (ui/game.ts) ----
    mut("due-adult-removed", F_GAME, 'return isAdultMode(this.save) && this.save.phase === "alive" && !!c && !c.legacy && waitingLife(this.save) !== null;', 'return this.save.phase === "alive" && !!c && !c.legacy && waitingLife(this.save) !== null;', G_KID, T_GAME),
    mut("due-gift-worn-ignored", F_GAME, '&& !!c && !c.legacy && waitingLife', '&& !!c && waitingLife', G_NOT_DUE, T_GAME),
    mut("due-phase-ignored", F_GAME, 'isAdultMode(this.save) && this.save.phase === "alive" && !!c && !c.legacy', "isAdultMode(this.save) && !!c && !c.legacy", G_NOT_DUE, T_GAME),
    mut("showing-ignores-blocks", F_GAME, "this.save.creature?.bornAt !== this.giftLaterFor && !this.cardBlocked();", "this.save.creature?.bornAt !== this.giftLaterFor;", G_HABITAT, T_GAME),
    mut("showing-ignores-panel", F_GAME, "this.save.creature?.bornAt !== this.giftLaterFor && !this.cardBlocked();", "this.save.creature?.bornAt !== this.giftLaterFor && this.screen === \"room\";", G_PANEL, T_GAME),
    mut("showing-ignores-later", F_GAME, "return this.giftDue() && this.save.creature?.bornAt !== this.giftLaterFor && !this.cardBlocked();", "return this.giftDue() && !this.cardBlocked();", G_LATER, T_GAME),
    mut("later-for-any-creature", F_GAME, "this.save.creature?.bornAt !== this.giftLaterFor &&", "this.giftLaterFor === null &&", G_LATER_BORN, T_GAME),
    mut("later-is-a-change", F_GAME, "    this.giftLaterFor = this.save.creature?.bornAt ?? null;\n    this.listeners.forEach((listener) => listener());", "    this.giftLaterFor = this.save.creature?.bornAt ?? null;\n    this.changed();", G_LATER, T_GAME),
    mut("later-wakes-nothing", F_GAME, "    this.giftLaterFor = this.save.creature?.bornAt ?? null;\n    this.listeners.forEach((listener) => listener());", "    this.giftLaterFor = this.save.creature?.bornAt ?? null;", G_LATER, T_GAME),
    mut("ask-keeps-later", F_GAME, "    this.giftLaterFor = null;\n    this.listeners.forEach((listener) => listener());", "    this.listeners.forEach((listener) => listener());", G_LATER_BORN, T_GAME),
    mut("scene-due-ignored", F_GAME, "return this.view.moment !== null || sceneDue(this.view, this.save);", "return this.view.moment !== null;", G_SCENE, T_GAME),
    mut("scene-gate-removed", F_GAME, "this.decor !== null || this.sceneOn() || this.save.hauls.length > 0", "this.decor !== null || this.save.hauls.length > 0", G_SCENE, T_GAME),
    mut("scene-end-wakes-nobody", F_GAME, "    this.sceneWas = on;\n    this.listeners.forEach((listener) => listener());", "    this.sceneWas = on;\n    if (on) this.listeners.forEach((listener) => listener());", G_SCENE, T_GAME),
    mut("changed-forgets-the-scene", F_GAME, "    this.sceneWas = this.sceneOn(); //", "    //", G_SCENE_SLEEP, T_GAME),
    mut("menu-always-wakes", F_GAME, "    if (this.menuOpen === open) return;\n", "", G_MENU, T_GAME),
    mut("pass-no-note", F_GAME, "    this.say(legacyText.passed(kind, formName(c.legacy.from, isSoft(this.save)), c.legacy.stat));\n", "", G_PASS_COLOUR, T_GAME),
    mut("pass-no-hop", F_GAME, '      triggerPose(this.view, "happy");\n', "", G_PASS_COLOUR, T_GAME),
    mut("pass-hops-asleep", F_GAME, "    if (!c.sleep && !c.job) {\n      triggerPose", "    if (true) {\n      triggerPose", G_ASLEEP, T_GAME),
    mut("pass-note-wrong-stat", F_GAME, "formName(c.legacy.from, isSoft(this.save)), c.legacy.stat));", "formName(c.legacy.from, isSoft(this.save)), undefined));", G_PASS_STAT, T_GAME),
    mut("visit-ignores-card", F_GAME, "    return this.cardBlocked() || this.giftShowing();", "    return this.cardBlocked();", TAP_ROW, T_TAP),
    mut("initiative-ignores-card", F_GAME, "this.view.snack !== null || this.giftShowing();", "this.view.snack !== null;", INIT_ROW, T_INIT),
]

# Mutants argued to change nothing a test can see. Each must leave the whole suite passing (`--equivalents`); the argument is in the comment.
EQUIVALENT = [
    # `kind` is "stat" for exactly the creatures that have a `stat` (the loader and legacyOf only ever write one for the strength), so the second test alone gives the same answer.
    mut("bonus-kind-check-dropped", F_STATS, 'return c.legacy?.kind === "stat" && c.legacy.stat === stat ?', "return c.legacy?.stat === stat ?", "(none)", T_LEG),
    # `legacyOf` is only asked for a life that earned the strength (`best.points >= 5`), which has `best`: the default stat is never read.
    mut("legacy-of-default-stat", F_LEG, 'stat: life.best?.stat ?? "str" }', 'stat: life.best?.stat ?? "vit" }', "(none)", T_LEG),
    # `withHat` reads only the ROWS of its `first` argument (the crown row it keeps the hat near), and a recolour never changes rows, so the plain picture gives the same hat as the recoloured one.
    mut("face-hat-second-plain", F_FACE, "second ? faceSprite(form, kind, 0, null, recolour, soft) : undefined", "second ? faceSprite(form, kind, 0, null, null, soft) : undefined", "(none)", T_REC),
    # The flag is only ever written as `true` (the retire, the loader), so `=== true` and truthy find the same record.
    mut("waiting-life-truthy", F_LEG, "find((life) => life.waiting === true)", "find((life) => life.waiting)", "(none)", T_LEG),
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
