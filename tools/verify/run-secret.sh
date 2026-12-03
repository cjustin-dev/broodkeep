#!/bin/bash
# The A5 (secret adults) pictures and browser checks against the built game (dist/).
#   ./run-secret.sh --sheet          takes the contact-sheet pictures (secret-sheet.mjs) and makes the sheets (montage-secret.py) in $VERIFY_OUT/sheet; no assertions
#   ./run-secret.sh [checker flags]  runs the checks of secret-browser.mjs; flags: --only id1,id2  --sizes 320x568@1  --modes kid
# The exit code is the script's: 0 all passed, 1 a check failed, 2 the run could not start. Output: $VERIFY_OUT/secret-browser.out
. "$(dirname "$0")/lib.sh"
"$HERE/gen-saves-secret.sh" > "$VERIFY_OUT/gen-saves-secret.log" 2>&1 || { echo "gen-saves-secret failed (see $VERIFY_OUT/gen-saves-secret.log)" >&2; exit 2; }
# A Ctrl-C or a kill, even during the wait for the server to answer, must not leave vite preview on the port: the next run would refuse to start.
trap 'stop_server "$SERVER_PID"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
serve_dist 4180
PID=$SERVER_PID
cd "$HERE" || exit 2
if [ "$1" = "--sheet" ]; then
  node secret-sheet.mjs --base http://127.0.0.1:4180 --out "$VERIFY_OUT/sheet" > "$VERIFY_OUT/secret-sheet.out" 2>&1
  rc=$?
  stop_server "$PID"
  if [ $rc -eq 0 ]; then
    python3 montage-secret.py "$VERIFY_OUT/sheet" >> "$VERIFY_OUT/secret-sheet.out" 2>&1
    rc=$?
  fi
  tail -n 5 "$VERIFY_OUT/secret-sheet.out"
  exit $rc
fi
node secret-browser.mjs --base http://127.0.0.1:4180 "$@" > "$VERIFY_OUT/secret-browser.out" 2>&1
rc=$?
stop_server "$PID"
tail -n 3 "$VERIFY_OUT/secret-browser.out"
exit $rc
