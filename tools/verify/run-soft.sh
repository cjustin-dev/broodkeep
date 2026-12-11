#!/bin/bash
# The Soft Mode browser checks against the built game (dist/), docs/soften-plan.md section 4.
#   ./run-soft.sh [checker flags]   flags: --only id1,id2  --sizes 320x568@1  --modes kid
# The exit code is the checker's (soft-browser.mjs lists its exit codes in its header); 2 also when the saved games could not be made. Output: $VERIFY_OUT/soft-browser.out
. "$(dirname "$0")/lib.sh"
"$HERE/gen-saves-soft.sh" > "$VERIFY_OUT/gen-saves-soft.log" 2>&1 || { echo "gen-saves-soft failed (see $VERIFY_OUT/gen-saves-soft.log)" >&2; exit 2; }
# A Ctrl-C or a kill, even during the wait for the server to answer, must not leave vite preview on the port: the next run would refuse to start.
trap 'stop_server "$SERVER_PID"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
serve_dist 4173
PID=$SERVER_PID
cd "$HERE" || exit 2
node soft-browser.mjs --base http://127.0.0.1:4173 "$@" > "$VERIFY_OUT/soft-browser.out" 2>&1
rc=$?
stop_server "$PID"
tail -n 3 "$VERIFY_OUT/soft-browser.out"
exit $rc
