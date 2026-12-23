#!/bin/bash
# The desktop browser checks (the wide window, docs/desktop-plan.md) against the built game (dist/). Extra arguments go to the checker: --only id1,id2
# The exit code is the checker's: 0 all passed, 1 a check failed, 2 the run could not start. Output: $VERIFY_OUT/desktop-browser.out
. "$(dirname "$0")/lib.sh"
"$HERE/gen-saves-desktop.sh" > "$VERIFY_OUT/gen-saves-desktop.log" 2>&1 || { echo "gen-saves-desktop failed (see $VERIFY_OUT/gen-saves-desktop.log)" >&2; exit 2; }
# A Ctrl-C or a kill, even during the wait for the server to answer, must not leave vite preview on the port: the next run would refuse to start.
trap 'stop_server "$SERVER_PID"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
serve_dist 4173
PID=$SERVER_PID
cd "$HERE" || exit 2
node desktop-browser.mjs --base http://127.0.0.1:4173 "$@" > "$VERIFY_OUT/desktop-browser.out" 2>&1
rc=$?
stop_server "$PID"
tail -n 3 "$VERIFY_OUT/desktop-browser.out"
exit $rc
