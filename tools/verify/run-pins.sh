#!/bin/bash
# The PIN lock (profiles slice 2, docs/profiles-plan.md section 11) in a browser, against the built game (dist/) and its real routes: wrangler serves dist/ and functions/ with a
# fresh local D1 (all migrations applied) that this script makes each run, so every run starts with no accounts.
#   ./run-pins.sh --sheet            takes the contact-sheet pictures (pins-sheet.mjs) into $VERIFY_OUT/pins-sheet and stitches one picture per window (stitch-pins.py); no assertions
#   ./run-pins.sh [checker flags]    runs the checks of pins-browser.mjs; flags: --only id1,id2  --sizes 320x568@1  (see the head of that file)
# Environment: PINS_PORT (default 4186) is the port; PINS_ROOT is the tree to serve (default this repo: the mutation runner points it at its copy).
# The exit code is the checker's for a checks run (the Exit line at the head of pins-browser.mjs) and that of pins-sheet.mjs, or of stitch-pins.py when it runs, for --sheet; 2 when the run could not start; 130 on Ctrl-C and 143 on TERM (the traps below); the shell's own code (127) when node or python3 is missing. Output: $VERIFY_OUT/pins-browser.out for a checks run; $VERIFY_OUT/pins-sheet.out and the pictures in $VERIFY_OUT/pins-sheet for --sheet
. "$(dirname "$0")/lib.sh"
PORT=${PINS_PORT:-4186}
TREE=${PINS_ROOT:-$ROOT}
CODE=family-code
# A Ctrl-C or a kill, even during the wait for the server to answer, must not leave wrangler on the port (it leaves child processes when only its wrapper is killed, so the
# whole process group goes): the next run would refuse to start.
SERVER_PID=
trap '[ -n "$SERVER_PID" ] && stop_server "$SERVER_PID"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
[ -f "$TREE/dist/index.html" ] || { echo "no dist/index.html in $TREE: run npm run build first" >&2; exit 2; }
if [ "$TREE" = "$ROOT" ]; then require_dist; fi
DB="$VERIFY_OUT/pins-d1"
rm -rf "$DB"
mkdir -p "$DB"
cd "$TREE" || exit 2
npx wrangler d1 migrations apply broodkeep --local --persist-to "$DB" > "$VERIFY_OUT/pins-migrate.log" 2>&1 || { echo "migrations failed (see $VERIFY_OUT/pins-migrate.log)" >&2; exit 2; }
serve "$PORT" "$VERIFY_OUT/pins-wrangler.log" npx wrangler pages dev dist --ip 127.0.0.1 --port "$PORT" --persist-to "$DB" --binding SIGNUP_CODE="$CODE"
cd "$HERE" || exit 2
if [ "$1" = "--sheet" ]; then
  node pins-sheet.mjs --base "http://127.0.0.1:$PORT" --code "$CODE" --out "$VERIFY_OUT/pins-sheet" > "$VERIFY_OUT/pins-sheet.out" 2>&1
  rc=$?
  tail -n 5 "$VERIFY_OUT/pins-sheet.out"
  [ "$rc" -eq 0 ] && { python3 stitch-pins.py; rc=$?; }
  exit $rc
fi
node pins-browser.mjs --base "http://127.0.0.1:$PORT" --code "$CODE" "$@" > "$VERIFY_OUT/pins-browser.out" 2>&1
rc=$?
grep -E '^(FAIL|SUMMARY)|^script error' "$VERIFY_OUT/pins-browser.out"
grep -q '^SUMMARY' "$VERIFY_OUT/pins-browser.out" || tail -n 5 "$VERIFY_OUT/pins-browser.out" # (every failed check and the summary; a run with no summary crashed, so its last lines too; the whole output is in the file)
exit $rc
