#!/usr/bin/env python3
"""Mutation runner for the SCREEN side of Adult Mode on a wide window (Broodkeep, docs/desktop-plan.md).

Works only on a copy of the repo at $VERIFY_OUT/desktop-ui-copy (never the real repo).
Each mutant is one or more exact text replaces in the copy. The copy is rebuilt, served by
`vite preview` on port 4192 (the only port this runner uses; 4192-4199 are reserved for it), and
the browser checker desktop-browser.mjs runs with only the check ids that the mutant must break.

Usage:
  python3 mutate-desktop-ui.py --check-targets   verify each `old` occurs exactly once in the copy; print the table
  python3 mutate-desktop-ui.py --only id1,id2    by hand: only these mutants, the clean baseline only on the ids they name
  python3 mutate-desktop-ui.py                   clean baseline (all check ids), every mutant, final clean rebuild

Exit codes: the `return` lines of run() and the handlers in main(). Verdicts: verdict(). The checker prints one
`FAIL <id>` line per failed check (desktop-browser.mjs).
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
COPY = os.path.join(VERIFY_OUT, "desktop-ui-copy")
CHECKER = os.path.join(HERE, "desktop-browser.mjs")
LOGS = os.path.join(VERIFY_OUT, "mutate-desktop-ui-logs")
PORT = 4192  # ports 4192-4199 are this runner's; it uses 4192 only
BUILD_TIMEOUT = 600
BASELINE_TIMEOUT = 1500
MUTANT_TIMEOUT = 240

ALL_IDS = [
    "wide-columns", "wide-stats", "wide-log", "log-same-as-forecast", "break-width", "break-height", "kid-wide", "fit-wide",
    "no-page-scroll", "resize-keeps", "profile-switch", "tab-order", "layers-over", "dock-bottom", "states", "log-heading-once",
]

APP = "src/ui/App.tsx"
CARE = "src/ui/CareLog.tsx"
FORECAST = "src/ui/ForecastPanel.tsx"
CSS = "src/ui/app.css"

MEDIA = "@media (min-width: 900px) and (min-height: 600px) {"
SIDE_RULE = "  .app:has(> .adult-top) > .care-side {\n    display: block;\n    grid-column: 3;"
CONTAIN = "    contain: size;\n    overflow-y: auto;\n  }"

# edits: (file, old, new), applied in order. `old` must occur exactly once in that file of the copy.
# expect: check ids that must FAIL for the mutant to count as caught.
MUTANTS = [
    dict(id="panels-swapped", expect=["wide-columns"],
         what="the header goes to the right column and the Care log to the left",
         edits=[(CSS, "  .app:has(> .adult-top) > .adult-top {\n    grid-column: 1;", "  .app:has(> .adult-top) > .adult-top {\n    grid-column: 3;"),
                (CSS, SIDE_RULE, "  .app:has(> .adult-top) > .care-side {\n    display: block;\n    grid-column: 1;")]),
    dict(id="no-grid", expect=["wide-columns"],
         what="the wide rule makes the app a flex box, not a grid",
         edits=[(CSS, "    display: grid;\n    grid-template-columns: minmax(0, 340px) 448px minmax(0, 340px);", "    display: flex;\n    grid-template-columns: minmax(0, 340px) 448px minmax(0, 340px);")]),
    dict(id="tiles-in-a-line", expect=["wide-stats"],
         what="the five stat tiles stay in one row in the narrow column",
         edits=[(CSS, "  .app:has(> .adult-top) .astats {\n    grid-template-columns: minmax(0, 1fr);", "  .app:has(> .adult-top) .astats {\n    grid-template-columns: repeat(5, minmax(0, 1fr));")]),
    dict(id="log-lines-dropped", expect=["wide-log"],
         what="the side panel shows no lines of the log",
         edits=[(CARE, "<CareLog log={logOf(c, game.now())} />", "<CareLog log={{ ...logOf(c, game.now()), lines: [] }} />")]),
    dict(id="unlisted-line-dropped", expect=["wide-log"],
         what="the 'earlier ones are not listed' line is never drawn",
         edits=[(CARE, "{log.unlisted > 0 && <li>", "{false && <li>")]),
    dict(id="forecast-has-its-own-log", expect=["log-same-as-forecast"],
         what="the Growth Forecast panel draws its own Care log block that always says none",
         edits=[(FORECAST, "<CareLog log={f.log} />", '<section class="fc-block"><h3>Care log</h3><p class="fc-note">No care mistakes in this stage.</p></section>')]),
    dict(id="min-width-899", expect=["break-width"],
         what="the wide rule starts at 899 px wide",
         edits=[(CSS, MEDIA, "@media (min-width: 899px) and (min-height: 600px) {")]),
    dict(id="min-width-901", expect=["break-width"],
         what="the wide rule starts at 901 px wide",
         edits=[(CSS, MEDIA, "@media (min-width: 901px) and (min-height: 600px) {")]),
    dict(id="min-height-599", expect=["break-height"],
         what="the wide rule starts at 599 px tall",
         edits=[(CSS, MEDIA, "@media (min-width: 900px) and (min-height: 599px) {")]),
    dict(id="min-height-601", expect=["break-height"],
         what="the wide rule starts at 601 px tall",
         edits=[(CSS, MEDIA, "@media (min-width: 900px) and (min-height: 601px) {")]),
    dict(id="no-height-clause", expect=["break-height"],
         what="the wide rule has no height clause (a phone on its side gets the panels)",
         edits=[(CSS, MEDIA, "@media (min-width: 900px) {")]),
    dict(id="grid-also-for-kid", expect=["kid-wide"],
         what="the wide grid applies to Kid Mode's page too",
         edits=[(CSS, "  .app:has(> .adult-top) {\n    max-width: none;", "  .app {\n    max-width: none;")]),
    dict(id="log-lines-do-not-wrap", expect=["fit-wide"],
         what="the side panel's lines do not wrap",
         edits=[(CSS, CONTAIN, "    contain: size;\n    overflow-y: auto;\n    white-space: nowrap;\n  }")]),
    dict(id="strip-does-not-wrap", expect=["fit-wide"],
         what="the name, stage and buttons stay on one line in the narrow left column",
         edits=[(CSS, "  .app:has(> .adult-top) .strip {\n    flex-wrap: wrap;", "  .app:has(> .adult-top) .strip {\n    flex-wrap: nowrap;")]),
    dict(id="log-panel-not-contained", expect=["no-page-scroll"],
         what="a long log stretches the grid rows (no size containment)",
         edits=[(CSS, CONTAIN, "    overflow-y: auto;\n  }")]),
    dict(id="remount-on-resize", expect=["resize-keeps"],
         what="the whole app is remounted when the window crosses the wide breakpoint",
         edits=[(APP, '  const save = game.save;\n  return (\n    <main class="app">',
                 '  const save = game.save;\n  const [wide, setWide] = useState(false);\n  useEffect(() => {\n    const q = window.matchMedia("(min-width: 900px) and (min-height: 600px)");\n    const sync = (): void => setWide(q.matches);\n    sync();\n    q.addEventListener("change", sync);\n    return () => q.removeEventListener("change", sync);\n  }, []);\n  return (\n    <main class="app" key={String(wide)}>')]),
    dict(id="care-log-stays-in-kid", expect=["profile-switch"],
         what="the Care log is drawn and shown in Kid Mode too",
         edits=[(APP, "{isAdultMode(save) && <CareLogSide game={game} />}", "<CareLogSide game={game} />"),
                (CSS, SIDE_RULE, "  .app > .care-side {\n    display: block;\n    grid-column: 3;")]),
    dict(id="care-panel-first-stop", expect=["tab-order"],
         what="the Care log panel is the first stop of the Tab order (wide only)",
         edits=[(CARE, '<aside class="care-side">', '<aside class="care-side" tabIndex={1}>')]),
    dict(id="side-over-the-layers", expect=["layers-over"],
         what="the Care log panel has a z-index above every full-window layer",
         edits=[(CSS, "    grid-row: 1 / span 2;\n    contain: size;", "    grid-row: 1 / span 2;\n    position: relative;\n    z-index: 30;\n    contain: size;")]),
    dict(id="lock-only-on-phones", expect=["layers-over"],
         what="a panel locks the page behind it only below the wide breakpoint",
         edits=[(CSS, "body:has(.panel) {\n  overflow: hidden;\n}", "@media (max-width: 899px) {\n  body:has(.panel) {\n    overflow: hidden;\n  }\n}")]),
    dict(id="rows-do-not-fill", expect=["dock-bottom"],
         what="the room row does not take the spare height (the buttons float up)",
         edits=[(CSS, "    grid-template-rows: 1fr auto;\n    justify-content: center;", "    grid-template-rows: auto auto;\n    align-content: start;\n    justify-content: center;")]),
    dict(id="care-panel-without-creature", expect=["states"],
         what="the Care log panel is drawn (empty) for an egg and a creature that is gone",
         edits=[(CARE, '  if (!c) return null;\n  return (\n    <aside class="care-side">\n      <CareLog log={logOf(c, game.now())} />',
                 '  return (\n    <aside class="care-side">\n      <CareLog log={c ? logOf(c, game.now()) : { lines: [], unlisted: 0 }} />')]),
    dict(id="not-hidden-under-a-panel", expect=["log-heading-once"],
         what="the Care log panel stays visible (and read) while a panel is open",
         edits=[(CSS, "body:has(.panel) .care-side {\n  visibility: hidden;\n}", "body:has(.panel) .care-side {\n  visibility: visible;\n}")]),
    dict(id="care-panel-on-phones", expect=["log-heading-once"],
         what="the Care log panel is shown on a phone too",
         edits=[(CSS, ".care-side {\n  display: none;\n}", ".care-side {\n  display: block;\n}")]),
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


def run_checker(base, ids, timeout, log_path):
    cmd = ["node", CHECKER, "--base", base, "--only", ",".join(ids)]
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
        log_path = os.path.join(LOGS, f"check-{m['id']}.log")
        rc, text = run_checker(server.base, m["expect"], MUTANT_TIMEOUT, log_path)
        return verdict(rc, text, m["expect"])
    except Infra as e:
        return "ERROR", str(e)
    finally:
        if server is not None:
            server.stop()
        for f, b in originals.items():
            write_bytes(os.path.join(COPY, f), b)


def print_targets(rows):
    print(f"{'id':<30} {'file':<22} {'expect':<22} {'old count':<10} status", flush=True)
    for m, err, counts in rows:
        files = ",".join(sorted({f.split('/')[-1] for f, _o, _n in m["edits"]}))
        status = "OK" if err is None else f"ERROR {err}"
        print(f"{m['id']:<30} {files:<22} {','.join(m['expect']):<22} "
              f"{','.join(str(c) for c in counts):<10} {status}", flush=True)


def coverage_problems():
    """Every check id the checker has must be named by at least one mutant, and ALL_IDS here must be the checker's own list."""
    with open(CHECKER, encoding="utf-8") as f:
        text = f.read()
    block = re.search(r"const ALL_IDS = \[(.*?)\n\];", text, re.S)
    theirs = re.findall(r'"([a-z-]+)"', block.group(1)) if block else []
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
    baseline_ids = ALL_IDS
    if args.only:
        wanted = args.only.split(",")
        unknown = [i for i in wanted if i not in {m["id"] for m in MUTANTS}]
        if unknown:
            raise Stop(f"--only names mutants that are not in the list being run: {unknown}")
        MUTANTS[:] = [m for m in MUTANTS if m["id"] in wanted]
        baseline_ids = sorted({i for m in MUTANTS for i in m["expect"]})  # (a by-hand run: the clean build is checked only on the ids these mutants name)
    if not args.check_targets:
        gen = subprocess.run([os.path.join(HERE, "gen-saves-desktop.sh")], capture_output=True, text=True)
        if gen.returncode != 0:
            raise Stop("gen-saves-desktop.sh failed:\n" + gen.stdout[-800:] + gen.stderr[-800:])
    ensure_copy()
    same, diff_text = copy_matches_real()
    if not same:
        raise Stop("the copy differs from the repo before the run (delete $VERIFY_OUT/desktop-ui-copy to start again):\n" + diff_text)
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
        rc, text = run_checker(base.base, baseline_ids, BASELINE_TIMEOUT, base_log)
        base.stop()
    except Infra as e:
        raise Stop(f"clean build: {e}")
    last = text.strip().splitlines()[-1:] if text.strip() else ["(no output)"]
    print(f"baseline checker on the clean build: exit {rc}; last line: {last[0]}", flush=True)
    if rc != 0:
        raise Stop(f"the clean build fails its own checks: checker exit {rc} (log {base_log})")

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
    print(f"{'id':<30} {'file':<22} {'expect':<22} {'verdict':<17} detail")
    for m, v, detail in results:
        files = ",".join(sorted({f.split('/')[-1] for f, _o, _n in m["edits"]}))
        print(f"{m['id']:<30} {files:<22} {','.join(m['expect']):<22} {v:<17} {detail}")
    counts = Counter(v for _m, v, _d in results)
    print(f"SUMMARY caught={counts['CAUGHT']} other={counts['CAUGHT-BY-OTHER']} "
          f"survived={counts['SURVIVED']} error={counts['ERROR']} of {len(results)}", flush=True)
    ok = counts["CAUGHT"] == len(results) and final_ok
    print("RUN OK" if ok else "RUN NOT OK", flush=True)
    return 0 if ok else 1


def main():
    ap = argparse.ArgumentParser(description="Mutation runner for the wide-window screen checks (docs/desktop-plan.md).")
    ap.add_argument("--check-targets", action="store_true",
                    help="only verify that each old text occurs exactly once in the copy, and print the table")
    ap.add_argument("--only", help="run only these mutants (ids, comma separated), with the clean baseline on the check ids they name: for a by-hand look; not a counted run")
    args = ap.parse_args()
    assert PORT in range(4192, 4200), "this runner may use only ports 4192-4199"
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
