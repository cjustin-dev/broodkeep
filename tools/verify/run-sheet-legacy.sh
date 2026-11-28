#!/bin/bash
# The Legacy contact sheet (A4.5): the gift card in four states and at five window sizes, the creature wearing each gift, the Book's line, button and receipts, and Kid Mode for comparison,
# as $VERIFY_OUT/sheets-legacy/sheet-<W>x<H>-<group>.png. Look at these before trusting any check about the layout.
. "$(dirname "$0")/lib.sh"
"$HERE/gen-saves-legacy.sh" > "$VERIFY_OUT/gen-saves-legacy.log" 2>&1 || { echo "gen-saves-legacy failed (see $VERIFY_OUT/gen-saves-legacy.log)" >&2; exit 2; }
# A Ctrl-C or a kill, even during the wait for the server to answer, must not leave vite preview on the port: the next run would refuse to start.
# (SERVER_PID is set inside serve(), before its wait loop; an empty one is harmless to stop_server.)
trap 'stop_server "$SERVER_PID"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
serve_dist 4178
PID=$SERVER_PID
cd "$HERE" || exit 2
node sheet-legacy.mjs --base http://127.0.0.1:4178 > "$VERIFY_OUT/sheet-legacy.out" 2>&1
rc=$?
stop_server "$PID"
tail -n 2 "$VERIFY_OUT/sheet-legacy.out"
[ $rc -eq 0 ] || exit $rc
python3 stitch-legacy.py
