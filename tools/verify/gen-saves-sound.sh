#!/bin/bash
# Writes the saved games the sound pass's contact sheet and browser checks start from to $VERIFY_OUT/saves (sound-<scenario>-<mode>.json).
# The run scripts call it each time, so the saves follow src/game/state.ts. TZ=UTC: bedtime reads the clock's hour, and the browser window is in UTC.
. "$(dirname "$0")/lib.sh"
cd "$ROOT" || exit 2
npx esbuild "$HERE/gen-saves-sound.ts" --bundle --platform=node --format=esm --outfile="$VERIFY_OUT/gen-saves-sound.mjs" --log-level=warning || exit 2
TZ=UTC node "$VERIFY_OUT/gen-saves-sound.mjs"
