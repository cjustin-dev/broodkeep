#!/usr/bin/env python3
"""Mutation runner for the SCREEN side of the PIN lock (Broodkeep, profiles slice 2, docs/profiles-plan.md section 11.3): the pad at the picker, at Settings and at the developer panel, Cancel in
place, the keys and the wait, the Lock part of Settings, what follows the account's list, a signed out start, and the layout of the pad. The rules of the tries, the gates and the hash are the
unit runner's: mutate-pins-unit.py. A name that is in both runners is one fault mutated once in each; each runner catches it by its own named check.

Works only on a copy of the repo at $VERIFY_OUT/pins-ui-copy (never the real repo).
Each mutant is one or more exact text replaces in the copy. The copy is rebuilt (`vite build`), served by `wrangler pages dev` on port 4184 with a fresh local D1 (all migrations applied; the only
port this runner uses; 4180-4189 are reserved for the mutation runners, which are run one at a time), and the browser checker pins-browser.mjs runs with only the check ids that the mutant must
break, at the window size the mutant names.

Usage:
  python3 mutate-pins-ui.py    --check-targets   verify each `old` occurs exactly once in the copy; print the table
  python3 mutate-pins-ui.py    --check-targets --equivalents   the same for the EQUIVALENT list (a displaced one is only found this way)
  python3 mutate-pins-ui.py                      clean baseline, every mutant, final clean rebuild
  python3 mutate-pins-ui.py    --equivalents     clean baseline, then the EQUIVALENT mutants: every check must still pass (SURVIVED) for the run to be OK
  python3 mutate-pins-ui.py    --only id1,id2    by hand: only these mutants (with --equivalents: from the EQUIVALENT list), the clean baseline only on the ids they name

Exit codes: 0 every mutant CAUGHT (with --equivalents: every one SURVIVED) and the final checks pass; 1 some mutant not as expected, or a final check
failed; 2 the run stopped (copy out of sync, clean build failed its own checks, build or serve broke); 130 interrupted (Ctrl-C).

Edge cases this runner handles (each is a path in the code, not only a happy path):
  - an `old` text that occurs 0 or 2+ times: that mutant is ERROR and is not applied
  - a build that breaks for one mutant: ERROR for that mutant, the file is restored
  - a checker that hangs: killed by process group after 5 minutes, ERROR
  - a served page that is not the build just made: the run refuses to count that mutant (ERROR)
  - a server already answering on the port before ours starts: the run stops (exit 2) instead of testing the wrong server
  - each server start makes a new database and applies the migrations, so no mutant sees the accounts of an earlier one
  - the clean-build baseline runs every check id at ONE size (390x844@1; fit-pad runs there in its own window list); a mutant runs only the ids it must break, at its own size: a mutant that names
    another size gets a clean run of its ids at that size first; a failure there stops the run (exit 2) before any mutant is counted
  - Ctrl-C or SIGTERM mid-mutant: the file under edit is restored in a `finally`, servers are stopped (wrangler leaves children behind, so the whole process group is stopped)
  - a checker exit 1 whose FAIL lines name only other ids: CAUGHT-BY-OTHER, not CAUGHT
  - a checker exit 1 with no FAIL line at all: ERROR (a crash that looks like a failure); exit 2 (the script broke) is ERROR
  - a checker exit 0 on a mutant: SURVIVED
  - the final clean rebuild must match the first clean build (file names and hashes) and the copy's build inputs must match the real ones (diff -r empty), else the run is not OK
The machinery below the lists is adapted from mutate-secret-ui.py (A5): wrangler and a new database in place of `vite preview`, and these differences: `target_rows` applies a mutant's edits in order
(each `old` is counted in the text the earlier edits left); `verdict` takes the check id from the part of a FAIL token before the first `@` (`fit-pad@360x640@2` is `fit-pad`); BUILD_INPUTS also holds functions, migrations, wrangler.toml and tsconfig.json; with
--equivalents every check id must pass (the list's own expects are replaced by ALL_IDS); there is no step that generates saved games.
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
# Everything this runner makes (the copy, the database, the logs) goes to VERIFY_OUT, never into the repo.
VERIFY_OUT = os.environ.get("VERIFY_OUT") or os.path.join(tempfile.gettempdir(), "broodkeep-verify")
COPY = os.path.join(VERIFY_OUT, "pins-ui-copy")
CHECKER = os.path.join(HERE, "pins-browser.mjs")
LOGS = os.path.join(VERIFY_OUT, "mutate-pins-ui-logs")
DB = os.path.join(VERIFY_OUT, "pins-ui-d1")
CODE = "family-code"
PORT = 4184  # ports 4180-4189 are the mutation runners'; this one uses 4184 only
SIZE = "390x844@1"
PORTRAIT = "360x640@2"  # a window where the keys are measured (fit-pad)
SMALL = "320x568@1"  # the narrowest window
SIDEWAYS = "740x360@2"
BUILD_TIMEOUT = 600
BASELINE_TIMEOUT = 2400
MUTANT_TIMEOUT = 300

ALL_IDS = [
    "pad-pick", "pad-reload", "no-pin-free", "pad-only-player", "pad-cancel", "pad-late-answers", "pad-keys", "pad-no-words", "settings-kid", "settings-kid-free", "settings-adult-free",
    "dev-adult", "dev-kid", "dev-nopin", "tries-wait", "lock-flows", "lock-part", "warning-line", "signed-out-free", "gate-refresh", "fit-pad",
]

MAIN = "src/main.tsx"
APP = "src/ui/App.tsx"
PAD = "src/ui/PinPad.tsx"
LOCKUI = "src/ui/LockSection.tsx"
LOCK = "src/sync/lock.ts"
ROSTER = "src/sync/roster.ts"
CSS = "src/ui/app.css"

# The texts of src/sync/lock.ts that several mutants edit
ENTER_PIN_CHECK = 'if (gate.answer !== "ask" || username === null || list === null) {'
CASE_ENTER_ASK = '''    case "enter":
    case "lock":
      // The door asks for the profile's own PIN; the Lock part asks it before it changes or removes it. A kid has no PIN and nothing to lock.
      return own === undefined ? FREE : ask([own]);'''
DEV_RETURN = '''      if (kid) return { answer: "never" }; // a kid never reaches the developer panel, whether or not any adult has a PIN
      return own === undefined ? FREE : ask([own]);'''
DIGIT_GUARD = 'if (state.phase !== "idle" || state.waitUntil !== null || !/^[0-9]$/.test(event.digit)) return stay(state);'
BACKSPACE_GUARD = '      if (state.phase !== "idle" || state.waitUntil !== null) return stay(state);\n      return stay({ ...state, digits: state.digits.slice(0, -1), why: null });'
CANCEL_DONE = '{ state: { ...state, phase: "done" }, effects: [{ do: "cancel" }] }'
FOLLOW_AT_OPEN = "    follow();\n    return watchVisible(document, follow);"
SET_FIRST = '      if (state.stage === "new") return stay({ ...state, stage: "again", first: digits, digits: "", why: null });\n'


# edits: (file, old, new), applied in order. `old` must occur exactly once in that file of the copy.
# expect: check ids, one of which must FAIL for the mutant to count as caught. size: the window the checker runs at.
def m(id, expect, what, edits, size=SIZE):
    return dict(id=id, expect=expect, size=size, what=what, edits=edits)


MUTANTS = [
    # ---- the start pad (main.tsx enter, pick) ----
    m("pick-gate-skipped", ["pad-pick"], "a profile with a PIN opens at once, with no pad", [(MAIN, ENTER_PIN_CHECK, "if (true) {")]),
    m("unlock-remembered", ["pad-reload"], "a right entry is remembered for the session: a reload does not ask again",
      [(MAIN, '    const gate = gateFor("enter", profile?.id ?? null, list);', '    const gate = sessionStorage.getItem("bk-unlocked") === String(profile?.id ?? "") ? ({ answer: "free" } as ReturnType<typeof gateFor>) : gateFor("enter", profile?.id ?? null, list);'),
       (MAIN, "        onFinish={() => void open(root, device, remember, profile, list)}", '        onFinish={() => {\n          sessionStorage.setItem("bk-unlocked", String(profile?.id ?? ""));\n          void open(root, device, remember, profile, list);\n        }}')]),
    m("ask-without-pin", ["no-pin-free"], "a grown-up with no PIN gets a pad", [(LOCK, CASE_ENTER_ASK, CASE_ENTER_ASK.replace("return own === undefined ? FREE : ask([own]);", "return ask(own === undefined ? [] : [own]);"))]),
    m("only-player-skips", ["pad-only-player"], "an account with one player opens with no pad", [(MAIN, ENTER_PIN_CHECK, 'if (gate.answer !== "ask" || username === null || list === null || list.length < 2) {')]),
    # ---- Cancel (main.tsx, lock.ts) ----
    m("cancel-keeps-choice", ["pad-cancel"], "Cancel shows the picker but keeps the choice, so a reload comes back to the pad", [(MAIN, "          writeChoice(null);\n          pick(list);", "          pick(list);")]),
    m("cancel-stale-guard", ["pad-cancel"], "the picker after Cancel has the first picker's guard, so a tile tapped there does nothing",
      [(MAIN, "  const pick = (list: Profile[]): void => {\n    let opening = false;", "  let opening = false;\n  const pick = (list: Profile[]): void => {")]),
    m("cancel-not-done", ["pad-cancel"], "after Cancel the pad's state machine is still live and its key listener stays: the right PIN typed then opens the game",
      [(LOCK, CANCEL_DONE, '{ state, effects: [{ do: "cancel" }] }'), (PAD, '    return () => document.removeEventListener("keydown", onKey);', "    return () => undefined;")]),
    m("open-first-not-picked", ["pad-pick"], "a right entry opens the first profile's game, whichever tile was tapped",
      [(MAIN, "        onFinish={() => void open(root, device, remember, profile, list)}", "        onFinish={() => void open(root, device, remember, list[0] ?? profile, list)}")]),
    m("cancel-without-remember", ["pad-cancel"], "the pad has a Cancel when the choice cannot be kept", [(LOCK, "players >= 2 && canRemember;", "players >= 2;")]),
    # ---- late answers ----
    m("late-answer-opens", ["pad-late-answers"], "a list answer that comes after Cancel lets the player in", [(LOCK, '  if (state.phase === "done") return stay(state);\n  switch (event.type) {', "  switch (event.type) {")]),
    # ---- keys ----
    m("keys-ignored", ["pad-keys"], "the keyboard does nothing", [(PAD, '    document.addEventListener("keydown", onKey);', "    void onKey;")]),
    m("page-error-uncaught", ["pad-keys"], "the pad throws an uncaught error a moment after it opens (the checker must fail the check that was running)",
      [(PAD, "  const dialog = useRef<HTMLDivElement>(null);", '  const dialog = useRef<HTMLDivElement>(null);\n  useEffect(() => void setTimeout(() => { throw new Error("uncaught in the pad"); }, 0), []);')]),
    m("escape-closes", ["pad-keys"], "Escape cancels the pad", [(PAD, '      if (event.key === "Backspace") dispatch({ type: "backspace" });', '      if (event.key === "Escape") latest.current.onCancel();\n      else if (event.key === "Backspace") dispatch({ type: "backspace" });')]),
    # ---- no words ----
    m("visible-words", ["pad-no-words"], "the wait shows a word beside its number", [(PAD, '{waiting ? seconds : ""}', '{waiting ? `Wait ${seconds}` : ""}')]),
    # ---- Settings and the developer panel (App.tsx, lock.ts) ----
    m("settings-first-adult-only", ["settings-kid"], "only the first grown-up's PIN opens a kid's Settings", [(LOCK, ".map((profile) => profile.pinHash!);", ".map((profile) => profile.pinHash!)\n        .slice(0, 1);")]),
    m("settings-kid-ungated", ["settings-kid"], "Settings open with no pad in every profile (both gears call the one function), a kid's included", [(APP, 'const openSettings = (): void => through("settings", () => setPanel("settings"));', 'const openSettings = (): void => setPanel("settings");')]),
    m("settings-always-asks", ["settings-kid-free"], "a kid's Settings ask with no grown-up PIN to ask for", [(LOCK, "return hashes.length === 0 ? FREE : {", "return {")]),
    m("settings-adult-asks", ["settings-adult-free"], "a grown-up's Settings ask the grown-up's own PIN", [(LOCK, "      if (!kid) return FREE;", "      if (!kid) return own === undefined ? FREE : ask([own]);")]),
    m("dev-ungated", ["dev-adult"], "the seventh tap opens the developer panel with no pad", [(APP, 'onDev={() => through("dev", () => setPanel("dev"))}', 'onDev={() => setPanel("dev")}')]),
    m("dev-asks-any-adult", ["dev-adult"], "another grown-up's PIN opens the developer panel",
      [(LOCK, DEV_RETURN, '      if (kid) return { answer: "never" };\n      return { answer: "ask", mode: "any-adult", hashes: (list ?? []).filter((p) => p.kind === "adult" && p.pinHash !== undefined).map((p) => p.pinHash!) };')]),
    m("dev-kid-opens", ["dev-kid"], "a kid's seventh tap opens the developer panel", [(LOCK, DEV_RETURN, "      if (kid) return FREE;\n      return own === undefined ? FREE : ask([own]);")]),
    m("dev-asks-without-pin", ["dev-nopin"], "a grown-up with no PIN gets a pad at the developer panel", [(LOCK, DEV_RETURN, '      if (kid) return { answer: "never" };\n      return ask(own === undefined ? [] : [own]);')]),
    m("cancel-ignored-in-dev-pad", ["dev-adult"], "the developer pad has no Cancel", [(APP, "          cancelable\n          refresh={() => roster.refresh()}", '          cancelable={pad.action !== "dev"}\n          refresh={() => roster.refresh()}')]),
    m("cancel-ignored-in-settings-pad", ["settings-kid"], "a kid's Settings pad has no Cancel", [(APP, "          cancelable\n          refresh={() => roster.refresh()}", '          cancelable={pad.action !== "settings"}\n          refresh={() => roster.refresh()}')]),
    # ---- the tries and the wait (lock.ts; the same texts as the unit runner) ----
    m("wait-not-kept", ["tries-wait"], "the wait is not written down, so a reload does not wait", [(LOCK, "  await save(tries, { count: 0, until });", "  await save(tries, { count: 0, until: 0 });")]),
    m("keys-live-during-wait", ["tries-wait"], "the keys and the digits of the keyboard work during a wait",
      [(PAD, '<button class="btn pad-key" disabled={waiting} onClick={press(digit)}>', '<button class="btn pad-key" disabled={false} onClick={press(digit)}>'),
       (PAD, '<button class="btn pad-key" disabled={waiting} onClick={press("0")}>', '<button class="btn pad-key" disabled={false} onClick={press("0")}>'),
       (PAD, 'aria-label="Delete" disabled={waiting}', 'aria-label="Delete" disabled={false}'),
       (LOCK, DIGIT_GUARD, 'if (state.phase !== "idle" || !/^[0-9]$/.test(event.digit)) return stay(state);'),
       (LOCK, BACKSPACE_GUARD, '      if (state.phase !== "idle") return stay(state);\n      return stay({ ...state, digits: state.digits.slice(0, -1), why: null });')]),
    m("try-during-wait-checked", ["tries-wait"], "an entry during another window's wait is checked, so the right PIN opens",
      [(LOCK, '  if (started < before.until) return { outcome: "waiting", until: before.until }; // no hash is computed and nothing is counted\n', "")]),
    m("wait-30-seconds", ["tries-wait"], "the wait is 30 seconds", [(LOCK, "export const WAIT_MS = 60_000;", "export const WAIT_MS = 30_000;")]),
    m("wait-59-seconds", ["tries-wait"], "the wait is 59 seconds", [(LOCK, "export const WAIT_MS = 60_000;", "export const WAIT_MS = 59_000;")]),
    m("wait-61-seconds", ["tries-wait"], "the wait is 61 seconds", [(LOCK, "export const WAIT_MS = 60_000;", "export const WAIT_MS = 61_000;")]),
    m("wait-edge-off-by-one", ["tries-wait"], "an entry at the very moment the wait ends is refused", [(LOCK, "if (started < before.until) return", "if (started <= before.until) return")]),
    m("fifth-wrong-no-wait", ["tries-wait"], "the fifth wrong entry does not wait", [(LOCK, "if (count < WRONG_LIMIT) {", "if (count < WRONG_LIMIT + 1) {")]),
    m("wait-after-fourth", ["tries-wait"], "the fourth wrong entry already waits", [(LOCK, "if (count < WRONG_LIMIT) {", "if (count < WRONG_LIMIT - 1) {")]),
    m("count-kept-after-wait", ["tries-wait"], "the count is not cleared when a wait starts, so one wrong entry after a wait waits again", [(LOCK, "  await save(tries, { count: 0, until });", "  await save(tries, { count, until });")]),
    m("refused-try-counts", ["tries-wait"], "an entry refused during a wait is counted",
      [(LOCK, '  if (started < before.until) return { outcome: "waiting", until: before.until };', '  if (started < before.until) {\n    await save(tries, { count: before.count + 1, until: before.until });\n    return { outcome: "waiting", until: before.until };\n  }\n  if (false) return { outcome: "waiting", until: before.until };')]),
    m("right-keeps-count", ["tries-wait"], "a right entry leaves the count of wrong ones",
      [(LOCK, '    if (match) {\n      await save(tries, { count: 0, until: 0 });\n      return { outcome: "right" };\n    }\n', '    if (match) return { outcome: "right" };\n')]),
    # ---- setting, changing and removing (LockSection.tsx, lock.ts) ----
    m("set-once", ["lock-flows"], "a new PIN is saved after one entry", [(LOCK, SET_FIRST, '      if (state.stage === "new") return { state: { ...state, digits, phase: "done" }, effects: [{ do: "finish", result: "save", pin: digits }] };\n')]),
    m("change-without-current", ["lock-flows"], "Change PIN does not ask the current PIN", [(LOCKUI, 'onClick={() => ask("change")}', 'onClick={() => setPad({ mode: "set", hashes: [] })}')]),
    m("clear-without-current", ["lock-flows"], "Remove PIN does not ask the current PIN", [(LOCKUI, 'onClick={() => ask("clear")}', 'onClick={() => void finish("remove")}')]),
    # ---- the Lock part ----
    m("lock-part-in-kid", ["lock-part"], "a kid's Settings show the Lock part", [(LOCKUI, 'profile === null || profile.kind !== "adult") return null;', "profile === null) return null;")]),
    m("remove-keeps-pin", ["lock-part"], "Remove PIN sends the old hash, not null", [(LOCKUI, "const failure = await roster.setPin(profile.id, hash);", "const failure = await roster.setPin(profile.id, removing ? (profile.pinHash ?? null) : hash);")]),
    m("offline-pretends-saved", ["lock-part"], "a PIN that was not saved is reported as saved", [(LOCKUI, "    if (failure) return failed(failure);\n", "")]),
    m("warning-any-kid", ["warning-line"], "the warning shows whenever a kid exists",
      [(LOCK, 'list.some((profile) => profile.kind === "kid") && list.some((profile) => profile.kind === "adult" && profile.pinHash === undefined);', 'list.some((profile) => profile.kind === "kid");')]),
    # ---- what the pad does with the account's list (PinPad.tsx, App.tsx) ----
    m("gate-no-refresh", ["gate-refresh"], "the pad does not look at the list when it opens", [(PAD, FOLLOW_AT_OPEN, "    return watchVisible(document, follow);")]),
    m("refresh-not-applied", ["gate-refresh"], "a look at the list when the page comes back is made but its answer is ignored",
      [(PAD, "    return watchVisible(document, follow);", "    return watchVisible(document, () => void latest.current.refresh?.());")]),
    m("visibility-refresh-dropped", ["gate-refresh"], "the pad does not listen for the page coming back", [(PAD, FOLLOW_AT_OPEN, "    follow();\n    return () => undefined;")]),
    m("settings-refresh-not-applied", ["gate-refresh"], "the one pad of App.tsx (the Settings pad of a kid, and the developer pad too) has no look at the list of its own", [(APP, "          refresh={() => roster.refresh()}", "          refresh={null}")]),
    m("refresh-blocks-entry", ["gate-refresh"], "no pad takes digits until its first look at the list has answered (a pad with no look, the Set pad, never does)",
      [(PAD, "  const dialog = useRef<HTMLDivElement>(null);", "  const dialog = useRef<HTMLDivElement>(null);\n  const answered = useRef(false);"),
       (PAD, "        if (list === null) return;", "        answered.current = true;\n        if (list === null) return;"),
       (PAD, "    const next = padStep(live.current, event);", "    if (event.type === \"digit\" && !answered.current) return;\n    const next = padStep(live.current, event);")]),
    # ---- a signed out device (roster.ts decideStart, main.tsx) ----
    m("signed-out-asks", ["signed-out-free"], "a signed out device with a stored list that has a PIN asks for it",
      [(ROSTER, 'if (roster === null || roster.username !== username) return { kind: "open", profile: null, list: null };', 'if (roster === null) return { kind: "open", profile: null, list: null };'),
       (MAIN, ENTER_PIN_CHECK, 'if (gate.answer !== "ask" || list === null) {')]),
    # ---- the layout (app.css) ----
    m("lock-pads-no-cancel", ["fit-pad"], "the Change and Remove pads of the Lock part have no Cancel", [(LOCKUI, "          cancelable\n          refresh={pad.mode", '          cancelable={pad.mode === "set"}\n          refresh={pad.mode')], size=PORTRAIT),
    m("key-too-small", ["fit-pad"], "the keys are 43 px high", [(CSS, "  min-height: 60px;\n  font-size: 1.5rem;", "  min-height: 43px;\n  font-size: 1.5rem;")], size=PORTRAIT),
    m("key-too-small-sideways", ["fit-pad"], "the keys are 43 px high in a window on its side", [(CSS, "    min-height: 48px;\n    font-size: 1.3rem;", "    min-height: 43px;\n    font-size: 1.3rem;")], size=SIDEWAYS),
    m("cancel-too-small", ["fit-pad"], "the Cancel key is 43 px high", [(CSS, "  min-height: 48px;\n  width: 96px;", "  min-height: 43px;\n  width: 96px;")], size=PORTRAIT),
    m("pad-wider-than-window", ["fit-pad"], "the pad body is 420 px wide, wider than a 320 px window", [(CSS, "  position: relative;\n  width: min(100%, 360px);", "  position: relative;\n  width: 420px;")], size=SMALL),
    m("lock-hint-nowrap", ["fit-pad"], "the hint lines of Settings do not wrap and run out of the Lock part", [(CSS, ".hint {\n  margin: 0;", ".hint {\n  white-space: nowrap;\n  margin: 0;")], size=SMALL),
]

# Mutants argued to change nothing a check can see. Each must leave every check passing (`--equivalents`); the argument is in the comment. (Not mutated, and not argued equivalent: the shake and pulse
# animations of the dots, the focus return when a wait starts, the sticky hover of the last key pressed on a touch screen. No check reads them; docs/known-issues.md names them when the slice merges.)
EQUIVALENT = [
    # After a mismatch the pad keeps the first entry. `state.first` is read in ONE place (lock.ts, the `again` stage: `digits === state.first`), and the `again` stage is entered only by the line that sets
    # `first: digits`, so a stale `first` is overwritten before anything reads it. The unit runner has the same mutant and its test reads the state, which is where the difference shows.
    m("set-mismatch-keeps-first", ["lock-flows"], "after a mismatch the first entry is still the one to match",
      [(LOCK, 'stage: "new", first: "", digits: "", shakes: state.shakes + 1, why: "mismatch"', 'stage: "new", digits: "", shakes: state.shakes + 1, why: "mismatch"')]),
    # The Lock part on a signed out device. `Roster.list` is null whenever `username` is null: the constructor is given a list only by `decideStart`, which drops a stored list that is not the signed in
    # account's (roster.ts `roster.username !== username`); `account()` sets both together; `take` is called by `refresh` (returns at once with no username) and by add, rename and setPin (each needs a list
    # and an unchanged username). So `roster.list === null` already hides the part, and the `!roster.signedIn` test next to it is a second guard that no reachable state tells apart.
    m("lock-part-signed-out", ["lock-part"], "a signed out device shows the Lock part", [(LOCKUI, "if (!roster.signedIn || roster.list === null", "if (roster.list === null")]),
]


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


# What the build and the server read. The copy is made once, so each of these must still equal the real one before and after a run.
BUILD_INPUTS = ["src", "public", "functions", "migrations", "index.html", "vite.config.ts", "pwa-manifest.ts", "package.json", "wrangler.toml", "tsconfig.json"]  # (tsconfig.json: esbuild takes the JSX settings from it)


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
    """wrangler pages dev of the copy's dist and functions on PORT, with a database made new for this server, in its own process group."""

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
        if os.path.lexists(DB):
            shutil.rmtree(DB)
        os.makedirs(DB)
        migrate_log = os.path.join(LOGS, f"migrate-{self.label}.log")
        rc = run_group(["npx", "wrangler", "d1", "migrations", "apply", "broodkeep", "--local", "--persist-to", DB], COPY, migrate_log, 300)
        if rc != 0:
            raise Infra(f"wrangler d1 migrations apply exit {rc}, log {migrate_log}")
        log_path = os.path.join(LOGS, f"wrangler-{self.label}.log")
        out = open(log_path, "w", encoding="utf-8")
        try:
            self.proc = subprocess.Popen(
                ["npx", "wrangler", "pages", "dev", "dist", "--ip", "127.0.0.1", "--port", str(PORT), "--persist-to", DB, "--binding", f"SIGNUP_CODE={CODE}"],
                cwd=COPY, stdout=out, stderr=subprocess.STDOUT, start_new_session=True)
        finally:
            out.close()  # the child keeps its own copy of the descriptor
        ACTIVE.append(self)
        deadline = time.time() + 90
        while time.time() < deadline:
            if self.proc.poll() is not None:
                raise Infra(f"wrangler exited early, log {log_path}")
            try:
                with urllib.request.urlopen(self.base + "/", timeout=2) as r:
                    if r.status == 200:
                        if self.proc.poll() is not None:  # our own process died while something else answered
                            raise Infra(f"wrangler exited while the port answered, log {log_path}")
                        return
            except OSError:
                pass
            time.sleep(0.5)
        raise Infra(f"wrangler not answering after 90 s, log {log_path}")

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


def run_checker(base, ids, timeout, log_path, size):
    cmd = ["node", CHECKER, "--base", base, "--code", CODE, "--only", ",".join(ids), "--sizes", size]
    rc = run_group(cmd, HERE, log_path, timeout)
    with open(log_path, encoding="utf-8", errors="replace") as f:
        return rc, f.read()


def verdict(rc, text, expect):
    if rc == "timeout":
        return "ERROR", "checker timed out"
    if rc == 0:
        return "SURVIVED", "checker exit 0"
    fails = [f.split("@")[0] for f in re.findall(r"^FAIL (\S+)", text, re.M)]  # "fit-pad@360x640@2" is the check "fit-pad"
    if rc == 1:
        named = "FAIL " + ",".join(sorted(set(fails)))
        if any(f in expect for f in fails):
            return "CAUGHT", named
        if fails:
            return "CAUGHT-BY-OTHER", named
        return "ERROR", "checker exit 1 with no FAIL line"
    return "ERROR", f"checker exit {rc}"


def target_rows():
    """For each mutant: (mutant, error or None, occurrence counts of each old in the copy's file). Each count is taken in the text left by the edits before it."""
    rows = []
    for mu in MUTANTS:
        err, counts = None, []
        texts = {}
        for f, old, new in mu["edits"]:
            text = texts.get(f)
            if text is None:
                text = read_text(os.path.join(COPY, f))
            n = text.count(old)
            counts.append(n)
            if n != 1 and err is None:
                err = f"{f}: old text occurs {n} times (need exactly 1)"
            texts[f] = text.replace(old, new, 1) if n == 1 else text
        rows.append((mu, err, counts))
    return rows


def apply_edits(mu):
    for f, old, new in mu["edits"]:
        p = os.path.join(COPY, f)
        text = read_text(p)
        n = text.count(old)
        if n != 1:
            raise Infra(f"{mu['id']}: old text occurs {n} times in {f} at apply time")
        write_text(p, text.replace(old, new, 1))


def run_mutant(mu):
    files = sorted({f for f, _o, _n in mu["edits"]})
    originals = {f: read_bytes(os.path.join(COPY, f)) for f in files}
    server = None
    try:
        apply_edits(mu)
        dist = os.path.join(COPY, "dist")
        build(mu["id"])
        server = Server(mu["id"])
        server.start()
        verify_serving(server.base, dist)
        log_path = os.path.join(LOGS, f"check-{mu['id']}.log")
        rc, text = run_checker(server.base, mu["expect"], MUTANT_TIMEOUT, log_path, mu["size"])
        return verdict(rc, text, mu["expect"])
    except Infra as e:
        return "ERROR", str(e)
    finally:
        if server is not None:
            server.stop()
        for f, b in originals.items():
            write_bytes(os.path.join(COPY, f), b)


def print_targets(rows):
    print(f"{'id':<32} {'file':<26} {'expect':<18} {'size':<10} {'old counts':<12} status", flush=True)
    for mu, err, counts in rows:
        files = ",".join(sorted({f.split('/')[-1] for f, _o, _n in mu["edits"]}))
        status = "OK" if err is None else f"ERROR {err}"
        print(f"{mu['id']:<32} {files:<26} {','.join(mu['expect']):<18} {mu['size']:<10} {','.join(str(c) for c in counts):<12} {status}", flush=True)


def coverage_problems():
    """Every check id the checker has must be named by at least one mutant, and ALL_IDS here must be the checker's own list."""
    with open(CHECKER, encoding="utf-8") as f:
        text = f.read()
    block = re.search(r"const META = \{(.*?)\n\};", text, re.S)
    theirs = re.findall(r'^  "?([a-z0-9-]+)"?:', block.group(1), re.M) if block else []
    problems = []
    if theirs != ALL_IDS:
        problems.append(f"ALL_IDS differs from the checker's list: {sorted(set(theirs) ^ set(ALL_IDS))}")
    named = {i for mu in MUTANTS for i in mu["expect"]}
    problems += [f"no mutant must fail {i}" for i in ALL_IDS if i not in named]
    problems += [f"mutant {mu['id']} expects {i}, which is not a check id" for mu in MUTANTS for i in mu["expect"] if i not in ALL_IDS]
    ids = [mu["id"] for mu in MUTANTS]
    problems += [f"mutant id {i} is used twice" for i, n in Counter(ids).items() if n > 1]
    return problems


def run(args):
    gaps = coverage_problems()
    if gaps:
        raise Stop("coverage: " + "; ".join(gaps))
    if args.equivalents:
        if not EQUIVALENT:
            raise Stop("the EQUIVALENT list is empty: there is nothing for --equivalents to run (it would report RUN OK with no mutant checked)")
        MUTANTS[:] = [dict(mu, expect=ALL_IDS) for mu in EQUIVALENT]  # (the coverage check above ran on the real list; an equivalent mutant must leave EVERY check passing, so every id runs)
    baseline_ids = ALL_IDS
    if args.only:
        wanted = args.only.split(",")
        unknown = [i for i in wanted if i not in {mu["id"] for mu in MUTANTS}]
        if unknown:
            raise Stop(f"--only names mutants that are not in the list being run: {unknown}")
        MUTANTS[:] = [mu for mu in MUTANTS if mu["id"] in wanted]
        baseline_ids = sorted({i for mu in MUTANTS for i in mu["expect"]})  # (a by-hand run: the clean build is checked only on the ids these mutants name)
    ensure_copy()
    same, diff_text = copy_matches_real()
    if not same:
        raise Stop("the copy differs from the repo before the run (delete $VERIFY_OUT/pins-ui-copy to start again):\n" + diff_text)
    rows = target_rows()
    if args.check_targets:
        print_targets(rows)
        bad = [mu["id"] for mu, err, _c in rows if err is not None]
        print(f"targets: {len(rows) - len(bad)} of {len(rows)} OK", flush=True)
        return 0 if not bad else 1

    dist = os.path.join(COPY, "dist")
    base_log = os.path.join(LOGS, "baseline.log")
    try:
        m0 = build("clean-1")
        base = Server("baseline")
        base.start()
        verify_serving(base.base, dist)
        rc, text = run_checker(base.base, baseline_ids, BASELINE_TIMEOUT, base_log, SIZE)
        # a mutant that names its own window gets a clean run in that window first: a clean build that fails there would make every mutant of that window read as caught
        own = {}
        for mu in MUTANTS:
            if mu["size"] != SIZE:
                own.setdefault(mu["size"], set()).update(mu["expect"])
        own_runs = []
        for size, ids in sorted(own.items()):
            own_log = os.path.join(LOGS, f"baseline-{size}.log")
            own_runs.append((size, run_checker(base.base, sorted(ids), MUTANT_TIMEOUT, own_log, size)[0], own_log))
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
    for mu, err, _c in rows:
        if err is not None:
            results.append((mu, "ERROR", err))
            print(f"{mu['id']}: ERROR ({err})", flush=True)
            continue
        v, detail = run_mutant(mu)
        results.append((mu, v, detail))
        print(f"{mu['id']}: {v} ({detail})", flush=True)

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
    print(f"{'id':<32} {'file':<26} {'expect':<18} {'verdict':<17} detail")
    for mu, v, detail in results:
        files = ",".join(sorted({f.split('/')[-1] for f, _o, _n in mu["edits"]}))
        print(f"{mu['id']:<32} {files:<26} {','.join(mu['expect']):<18} {v:<17} {detail}")
    counts = Counter(v for _m, v, _d in results)
    print(f"SUMMARY caught={counts['CAUGHT']} other={counts['CAUGHT-BY-OTHER']} survived={counts['SURVIVED']} error={counts['ERROR']} of {len(results)}", flush=True)
    ok = (counts["SURVIVED"] if args.equivalents else counts["CAUGHT"]) == len(results) and final_ok
    print("RUN OK" if ok else "RUN NOT OK", flush=True)
    return 0 if ok else 1


def main():
    ap = argparse.ArgumentParser(description="Mutation runner for the PIN lock's screen checks (profiles slice 2).")
    ap.add_argument("--check-targets", action="store_true", help="only verify that each old text occurs exactly once in the copy, and print the table")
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
