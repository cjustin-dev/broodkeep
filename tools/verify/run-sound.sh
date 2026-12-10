#!/bin/bash
# The sound pass's pictures and browser checks against the built game (dist/), docs/adult-sound-plan.md section 8.
#   ./run-sound.sh --sheet          renders every cue offline and draws the contact sheet (sound-sheet.mjs) into $VERIFY_OUT/sheet; no assertions
#   ./run-sound.sh [checker flags]  runs the checks of sound-browser.mjs; flags: --only id1,id2  --sizes 320x568@1  --modes kid
# The exit code is the script's: 0 all passed, 1 a check failed, 2 the run could not start. Output: $VERIFY_OUT/sound-browser.out
. "$(dirname "$0")/lib.sh"
"$HERE/gen-saves-sound.sh" > "$VERIFY_OUT/gen-saves-sound.log" 2>&1 || { echo "gen-saves-sound failed (see $VERIFY_OUT/gen-saves-sound.log)" >&2; exit 2; }
# A Ctrl-C or a kill, even during the wait for the server to answer, must not leave vite preview on the port: the next run would refuse to start.
trap 'stop_server "$SERVER_PID"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
serve_dist 4190
PID=$SERVER_PID
cd "$HERE" || exit 2
if [ "$1" = "--sheet" ]; then
  node sound-sheet.mjs --base http://127.0.0.1:4190 --out "$VERIFY_OUT/sheet" > "$VERIFY_OUT/sound-sheet.out" 2>&1
  rc=$?
  stop_server "$PID"
  cat "$VERIFY_OUT/sound-sheet.out"
  exit $rc
fi
node sound-browser.mjs --base http://127.0.0.1:4190 "$@" > "$VERIFY_OUT/sound-browser.out" 2>&1
rc=$?
stop_server "$PID"
tail -n 3 "$VERIFY_OUT/sound-browser.out"
exit $rc
