#!/usr/bin/env python3
"""Mutation runner for the SCREEN side of the sound pass, slices S1 and S2 (Broodkeep, docs/adult-sound-plan.md sections 6, 8 and 16). S1: which cue each tap and button plays, the quiet rules (a catch-up,
an away tick, a racing dev clock, a hidden page), the Settings switch and its saved flag, the dev list, the length, peak and clicks of every cue rendered offline, and a game with no working Web Audio.
S2 is the arena, the three training games and the adult extras (plan section 16), guarded by the checks in sound-s2-checks.mjs.
The planner, the engine and the listening rules in isolation are the unit runner's: mutate-sound-unit.py; its S2 rules (the arena's moments, the judge tables, the Game's cue sites and the cue data) are there too.

Works only on a copy of the repo at $VERIFY_OUT/sound-ui-copy (never the real repo).
Each mutant is one or more exact text replaces in the copy. The copy is rebuilt, served by
`vite preview` on port 4180 (the only port this runner uses; 4180-4189 are reserved for the mutation runners, which are run one at a time), and
the browser checker sound-browser.mjs runs with only the check ids that the mutant must break, at the window size the mutant names.

Usage:
  python3 mutate-sound-ui.py    --check-targets   verify each `old` occurs exactly once in the copy; print the table
  python3 mutate-sound-ui.py    --check-targets --equivalents   the same for the EQUIVALENT list (a displaced one is only found this way)
  python3 mutate-sound-ui.py                      clean baseline, every mutant, final clean rebuild
  python3 mutate-sound-ui.py    --equivalents     clean baseline, then the EQUIVALENT mutants, each run against EVERY check id (both modes, one window): all must still pass (SURVIVED) for the run to be OK
  python3 mutate-sound-ui.py    --only id1,id2    by hand: only these mutants (with --equivalents: from the EQUIVALENT list), the clean baseline only on the ids they name

Exit codes: 0 every mutant CAUGHT (with --equivalents: every one SURVIVED) and the final checks pass; 1 some mutant not as expected, or a final check
failed; 2 the run stopped (copy out of sync, clean build failed its own checks, build or serve broke).

Edge cases this runner handles (each is a path in the code, not only a happy path):
  - an `old` text that occurs 0 or 2+ times: that mutant is ERROR and is not applied
  - a build that breaks for one mutant: ERROR for that mutant, the file is restored
  - a checker that hangs: killed by process group after MUTANT_TIMEOUT (600 s; BASELINE_TIMEOUT for --equivalents), ERROR
  - a served page that is not the build just made: the run refuses to count that mutant (ERROR)
  - a server already answering on the port before ours starts: the run stops (exit 2) instead of testing the wrong server
  - the clean-build baseline runs every check id at ONE size (390x844@1, both modes where a check has both; settings-fit has more windows in the full run of run-sound.sh); a mutant runs only the ids it
    must break, at its own size: the all-sizes proof for the clean build is a separate full run of sound-browser.mjs (run-sound.sh). A mutant that names another size (320x568@1) first gets a clean run
    of its ids at that size; a failure there stops the run (exit 2) before any mutant is counted
  - Ctrl-C or SIGTERM mid-mutant: the file under edit is restored in a `finally`, servers are stopped
  - a checker exit 1 whose FAIL lines name only other ids: CAUGHT-BY-OTHER, not CAUGHT
  - a checker exit 1 with no FAIL line at all: ERROR (a crash that looks like a failure)
  - a checker exit 0 on a mutant: SURVIVED
  - a CAUGHT row prints the first FAIL message of the id it was expected to break, so the failure is read, not only counted
  - the final clean rebuild must match the first clean build (file names and hashes) and the copy's
    src/ must match the real src/ (diff -r empty), else the run is not OK
The machinery below the lists is the one of mutate-secret-ui.py (A5), unchanged but for the names, the port, the saved games it generates and the printed FAIL message.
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
COPY = os.path.join(VERIFY_OUT, "sound-ui-copy")
CHECKER = os.path.join(HERE, "sound-browser.mjs")
S2_CHECKS = os.path.join(HERE, "sound-s2-checks.mjs")  # the S2 checks' own list of ids (S2_META), read with the checker's META
LOGS = os.path.join(VERIFY_OUT, "mutate-sound-ui-logs")
PORT = 4180  # ports 4180-4189 are the mutation runners'; the runners are run one at a time
SIZE = "390x844@1"
SMALL = "320x568@1"  # the window where a text that is too wide for its box shows
BUILD_TIMEOUT = 600
BASELINE_TIMEOUT = 2400
MUTANT_TIMEOUT = 600  # one check times out at 240 s (sound-browser.mjs CHECK_TIMEOUT_MS) and a mutant may name two ids in two modes
EQUIV_RUN = False  # set by run() for --equivalents: an equivalent mutant is run against EVERY check id, not only its own

ALL_IDS = [
    "unlock", "touch", "touch-asleep", "care-eat-clean-cure", "care-refuse", "care-hop-lights", "scenes", "calls", "time-cues", "quiet", "hide", "mute", "settings-fit", "dev-list",
    "render-metrics", "safe-load",
    # S2 (sound-s2-checks.mjs S2_META, in its order)
    "arena", "arena-pad", "arena-hide", "arena-resize", "adult-off", "train-bug", "train-result", "train-rhythm", "train-stack", "extras", "extras-init", "quiet-s2",
]

STAGE = "src/ui/Stage.tsx"
ACTION = "src/ui/ActionBar.tsx"
SETTINGS = "src/ui/SettingsPanel.tsx"
DEV = "src/ui/DevPanel.tsx"
INDEX = "src/audio/index.ts"
ENGINE = "src/audio/engine.ts"
LISTEN = "src/audio/listen.ts"
GAME = "src/ui/game.ts"
SOUNDS = "src/data/sounds.ts"
CSS = "src/ui/app.css"
MAIN = "src/main.tsx"
ARENA = "src/audio/arena.ts"  # S2
SITES = "src/audio/sites.ts"
TRAIN = "src/ui/TrainGame.tsx"
ARENABAR = "src/ui/ArenaBar.tsx"
HABITAT = "src/ui/HabitatBar.tsx"
SHOP = "src/ui/ShopPanel.tsx"

# The first of the two petting-hold sites in Stage.tsx (the home's); the second is the fields' old picture and has the same lines, so each edit carries the line before it.
HOLD_OLD = '      const h: Hold = { id: e.pointerId, petted: false };\n      if (game.save.phase === "alive") {\n        h.timer = window.setTimeout(() => {\n          pet(h);\n          h.repeat = window.setInterval(() => pet(h), 800);\n        }, 450);'


# edits: (file, old, new), applied in order. `old` must occur exactly once in that file of the copy.
# expect: check ids, one of which must FAIL for the mutant to count as caught. kid_only: the checker runs --modes kid. size: the window the checker runs at.
def m(id, expect, what, edits, size=SIZE, kid_only=False):
    return dict(id=id, expect=expect, kid_only=kid_only, size=size, what=what, edits=edits)


MUTANTS = [
    # the first touch: no context before it, one after it, from a key as well
    m("first-gesture-not-unlocking", ["unlock"], "no touch or key press wakes the engine: no context is ever made",
      [(INDEX, '  for (const type of ["pointerdown", "pointerup", "keydown"]) window.addEventListener(type, wake, { capture: true });', "  void wake;")]),
    m("context-before-gesture", ["unlock"], "the context is made when the engine is installed, before any touch", [(INDEX, "  const wake = (): void => made.unlock();", "  const wake = (): void => made.unlock();\n  made.unlock();")]),
    m("context-per-touch", ["unlock"], "every touch makes a new context", [(ENGINE, "        if (!ctx) {\n          const made = env.makeContext();", "        if (true) {\n          const made = env.makeContext();")]),
    m("keydown-not-unlocking", ["unlock"], "a key press does not wake the engine", [(INDEX, '["pointerdown", "pointerup", "keydown"]', '["pointerdown", "pointerup"]')]),
    m("install-removed", ["mute", "settings-fit"], "the engine is never installed: no Sound switch, no cue", [(MAIN, "  installSound(); // sound is silent until the player first touches the page", "")]),
    # taps on the creature: the cue, its voice, the three taps, the hold
    m("poke-silent", ["touch"], "a tap plays nothing", [(STAGE, '      triggerPose(game.view, "startle");\n      cue("poke", voiceOf(game.save));', '      triggerPose(game.view, "startle");')]),
    m("poke-unvoiced", ["touch"], "a tap plays the young creature's poke at every stage", [(STAGE, 'cue("poke", voiceOf(game.save));', 'cue("poke");')]),
    m("pet-silent", ["touch"], "a pet plays nothing", [(STAGE, '    cue("pet", voiceOf(game.save));\n', "")]),
    m("pet-unvoiced", ["touch"], "a pet plays the young creature's purr at every stage", [(STAGE, 'cue("pet", voiceOf(game.save));', 'cue("pet");')]),
    m("tickle-silent", ["touch"], "three quick taps play no tickle", [(STAGE, '      cue("tickle", voiceOf(game.save));\n', "")]),
    m("tickle-unvoiced", ["touch"], "the tickle is the young creature's at every stage", [(STAGE, 'cue("tickle", voiceOf(game.save));', 'cue("tickle");')]),
    m("tickle-at-two", ["touch"], "two quick taps tickle", [(STAGE, "if (taps.current.length >= 3) {", "if (taps.current.length >= 2) {")]),
    m("tickle-at-four", ["touch"], "three quick taps do not tickle", [(STAGE, "if (taps.current.length >= 3) {", "if (taps.current.length >= 4) {")]),
    m("pet-repeat-missed", ["touch"], "a hold pets once and not again every 0.8 s", [(STAGE, HOLD_OLD, HOLD_OLD.replace("          h.repeat = window.setInterval(() => pet(h), 800);\n", ""))]),
    m("pet-starts-late", ["touch"], "a hold's first pet comes at 1.1 s, not 0.45 s", [(STAGE, HOLD_OLD, HOLD_OLD.replace("}, 450);", "}, 1100);"))]),
    m("adult-voice-wrong", ["touch"], "an adult's voice is two steps down, not three", [(SOUNDS, "{ baby: 5, kid: 2, young: 0, adult: -3 }", "{ baby: 5, kid: 2, young: 0, adult: -2 }")]),
    # a sleeping creature: no poke, no pet
    m("poke-on-sleeping", ["touch-asleep"], "a tap on a sleeping creature pokes it", [(STAGE, '    if (save.phase !== "alive" || save.creature?.sleep) return;\n    const now = performance.now();', '    if (save.phase !== "alive") return;\n    const now = performance.now();')]),
    m("pet-on-sleeping-voiced", ["touch-asleep"], "a hold on a sleeping creature plays the pet", [(STAGE, '    if (result.asleep) return;\n    triggerPose(game.view, "happy");\n    cue("pet"', '    triggerPose(game.view, "happy");\n    cue("pet"')]),
    # care
    m("eat-silent", ["care-eat-clean-cure"], "a meal plays nothing", [(ACTION, '      startEating(game.view, id);\n      cue("eat");', "      startEating(game.view, id);")]),
    m("clean-silent", ["care-eat-clean-cure"], "cleaning plays nothing", [(ACTION, '      addSparkles(game.view, 4);\n      cue("clean");', "      addSparkles(game.view, 4);")]),
    m("cure-silent", ["care-eat-clean-cure"], "medicine plays nothing", [(ACTION, '      addSparkles(game.view, 4);\n      cue("cure");', "      addSparkles(game.view, 4);")]),
    m("refuse-silent", ["care-refuse"], "no refusal plays a sound (the shared shake)", [(ACTION, '    cue("refuse"); // the same little "no" wherever a refusal is shown\n', "")]),
    m("refuse-food-silent-kid", ["care-refuse"], "Kid Mode: a full creature's refusal of food plays nothing", [(ACTION, '    } else if (result === "full") shake();\n    if (levelUp) {', "    }\n    if (levelUp) {")], kid_only=True),
    m("refuse-food-silent-adult", ["care-refuse"], "Adult Mode: the Feed button's refusal plays nothing", [(ACTION, '    else {\n      if (why === "full") shake();\n      setTray(null);\n    }', "    else {\n      setTray(null);\n    }")]),
    m("refuse-medicine-silent-kid", ["care-refuse"], "Kid Mode: medicine for a well creature is refused with no sound", [(ACTION, '    } else if (result === "not-sick") shake();', "    }")], kid_only=True),
    m("refuse-medicine-silent-adult", ["care-refuse"], "Adult Mode: the medicine button's refusal plays nothing", [(ACTION, '      if (why === "not-sick") shake();\n', "")]),
    m("refuse-lights-silent-kid", ["care-refuse"], "Kid Mode: the lights for a creature that is not tired are refused with no sound", [(ACTION, '    if (result === "not-tired") shake(); // (falling asleep has its own sound, from the clock: audio/listen.ts)', "    void result; // (falling asleep has its own sound, from the clock: audio/listen.ts)")], kid_only=True),
    m("refuse-lights-silent-adult", ["care-refuse"], "Adult Mode: the lights button's refusal plays nothing", [(ACTION, '      if (why === "not-tired") shake();\n', "")]),
    m("hop-silent", ["care-hop-lights"], "going to a field plays nothing", [(ACTION, '      triggerPose(game.view, "hop");\n      cue("hop");', '      triggerPose(game.view, "hop");')]),
    # the picture's scenes
    m("egg-tap-silent", ["scenes"], "an egg tap plays nothing", [(STAGE, '      cue("egg-tap");\n', "")]),
    m("hatch-silent", ["scenes"], "the hatch scene plays nothing", [(STAGE, "if (game.view.moment) cue(game.view.moment.kind);", 'if (game.view.moment && game.view.moment.kind !== "hatch") cue(game.view.moment.kind);')]),
    m("evolve-silent", ["scenes"], "the growing-up scene plays nothing", [(STAGE, "if (game.view.moment) cue(game.view.moment.kind);", 'if (game.view.moment && game.view.moment.kind !== "evolve") cue(game.view.moment.kind);')]),
    # what the clock does: the calls, bedtime, the morning, a death
    m("call-silent", ["calls"], "no call plays its tune", [(GAME, "if (id !== null) cue(id, voiceOf(this.save));", "if (id !== null) void id;")]),
    m("call-kind-wrong", ["calls"], "every call plays the hungry tune", [(LISTEN, "return `call-${after.call}`;", 'return "call-hungry";')]),
    m("call-repeats", ["calls"], "a call is voiced again at every step while it lasts", [(LISTEN, "if (after.call !== null && after.call !== before.call) return", "if (after.call !== null) return")]),
    m("call-sleepy-wave-wrong", ["calls"], "the sleepy call is a triangle wave", [(SOUNDS, '"call-sleepy": { wave: "sine"', '"call-sleepy": { wave: "triangle"')]),
    m("died-silent", ["time-cues"], "a death plays nothing", [(LISTEN, '  if (before.phase === "alive" && after.phase === "dead") return soft ? "lights-out" : "died"; // Soft Mode: the bedtime lullaby, not the goodbye', '  if (false) return "died";')]),
    m("wake-silent", ["time-cues"], "the morning plays nothing", [(LISTEN, '  if (before.asleep && !after.asleep) return "wake";', '  if (false) return "wake";')]),
    m("lights-out-silent", ["time-cues"], "bedtime plays nothing", [(LISTEN, '  if (!before.asleep && after.asleep) return "lights-out";', '  if (false) return "lights-out";')]),
    # time the player did not watch
    m("away-gate-off", ["quiet"], "a call raised while the page was away is voiced", [(GAME, "this.quiet = elapsed > soundTuning.awayMs || this.devSpeed > 1;", "this.quiet = this.devSpeed > 1;")]),
    m("away-gate-loose", ["quiet"], "a tick 90 s after the last is not away (the gate is 500 s)", [(GAME, "this.quiet = elapsed > soundTuning.awayMs || this.devSpeed > 1;", "this.quiet = elapsed > soundTuning.awayMs * 100 || this.devSpeed > 1;")]),
    m("dev-speed-voiced", ["quiet"], "a call raised at 100x is voiced", [(GAME, "this.quiet = elapsed > soundTuning.awayMs || this.devSpeed > 1;", "this.quiet = elapsed > soundTuning.awayMs;")]),
    m("jump-gate-off", ["quiet"], "a call raised in a skipped hour (a big step in game time) is voiced", [(LISTEN, "if (moved < 0 || moved > soundTuning.liveJumpMinutes * MINUTE) return null;", "if (moved < 0) return null;")]),
    m("hidden-not-suspended", ["hide", "quiet"], "the page being hidden does not reach the engine", [(INDEX, '  document.addEventListener("visibilitychange", () => made.onVisibility(document.visibilityState === "hidden"));\n', "")]),
    m("hidden-never-suspends", ["hide"], "a hidden page stops its notes but never suspends the context", [(ENGINE, "          ctx.suspend().catch(() => undefined);\n        } else wake();", "        } else wake();")]),
    m("hidden-keeps-notes", ["hide"], "a hidden page suspends the context with the lullaby's notes still to come", [(ENGINE, "          for (const osc of sounding) osc.stop(t);\n          sounding.clear();\n          ctx.suspend()", "          ctx.suspend()")]),
    m("shown-never-wakes", ["hide"], "a page shown again does not wake the context", [(ENGINE, "        } else wake();\n      } catch {\n        // nothing to do: the next touch wakes it", "        }\n      } catch {\n        // nothing to do: the next touch wakes it")]),
    m("lights-out-lost-note", ["hide"], "the lullaby has three notes, not four", [(SOUNDS, ", { at: 2.4, semi: 0, len: 1.4 }),", "),")]),
    # the switch: Settings, the saved flag, the dev list's hint
    m("settings-ignores-switch", ["mute", "safe-load"], "the checkbox changes and the engine is not told", [(SETTINGS, "                  sound.setMuted(!on);\n", "")]),
    m("settings-switch-inverted", ["mute"], "the engine is told the opposite of the checkbox", [(SETTINGS, "sound.setMuted(!on);", "sound.setMuted(on);")]),
    m("settings-checkbox-stale", ["mute"], "the checkbox always opens checked, whatever was saved", [(SETTINGS, "useState(sound ? !sound.muted() : false)", "useState(true)")]),
    m("settings-not-persisted", ["mute", "safe-load"], "muting is not saved on the device", [(ENGINE, "      muted = next;\n      writeMuted(env.storage, next);", "      muted = next;")]),
    m("muted-flag-not-read", ["mute"], "a new page ignores the saved flag", [(ENGINE, 'return storage?.getItem(KEY) === "off";', "return false;")]),
    m("flag-key-wrong", ["mute"], "the flag is saved under another name", [(ENGINE, 'const KEY = "broodkeep-sound";', 'const KEY = "broodkeep-snd";')]),
    m("muted-still-plays", ["mute"], "a muted engine still plays", [(ENGINE, "if (!ctx || !master || muted || env.hidden()) return false;", "if (!ctx || !master || env.hidden()) return false;")]),
    m("unmute-keeps-silence", ["mute"], "checking the box again puts the volume back to nothing", [(ENGINE, "        } else master.gain.setValueAtTime(soundTuning.masterGain, t);", "        }")]),
    m("mute-fade-too-long", ["mute"], "the mute fade takes 300 ms, not 30", [(ENGINE, "const MUTE_FADE_SEC = 0.03;", "const MUTE_FADE_SEC = 0.3;")]),
    m("mute-keeps-voices", ["mute"], "muting does not cut a cue in the air", [(ENGINE, "          for (const osc of sounding) osc.stop(t + MUTE_FADE_SEC);\n          sounding.clear();\n", "")]),
    m("master-gain-wrong", ["render-metrics", "mute"], "the master volume is 0.5, not 0.6", [(SOUNDS, "masterGain: 0.6, // after every note", "masterGain: 0.5, // after every note")]),
    m("dev-hint-missing", ["mute"], "the dev list never says why it is silent", [(DEV, '{soundEngine()?.muted() && <p class="hint">', '{false && <p class="hint">')]),
    m("dev-hint-always", ["mute"], "the dev list says it is silent while sound is on", [(DEV, '{soundEngine()?.muted() && <p class="hint">', '{true && <p class="hint">')]),
    # the Settings fieldset: its words, its size, its fit
    m("sound-settings-hidden", ["settings-fit"], "the Sound fieldset is not drawn", [(SETTINGS, "{sound && (", "{false && (")]),
    m("sound-legend-renamed", ["settings-fit"], "the fieldset's legend reads Sounds", [(SETTINGS, "<legend>Sound</legend>", "<legend>Sounds</legend>")]),
    m("sound-checkbox-no-label", ["settings-fit"], "the checkbox has no words, so no name", [(SETTINGS, "              />\n              Sound effects\n            </label>", "              />\n            </label>")]),
    m("sound-hint-words-changed", ["settings-fit"], "the hint under the checkbox says something else", [(SETTINGS, "Short bleeps for taps, meals, calls and bedtime.", "Short bleeps for taps, meals and calls.")]),
    m("sound-hint-nowrap", ["settings-fit"], "the hint does not wrap and runs out of the panel", [(SETTINGS, '<p class="hint">Short bleeps for taps', '<p class="hint" style="white-space: nowrap">Short bleeps for taps')], size=SMALL),
    m("sound-checkbox-small", ["settings-fit"], "a check's label has a 20 px minimum height, under its content's 28 px (measured), so it is 28 px tall, under the 44 px target", [(CSS, ".check {\n  justify-content: flex-start;\n  min-height: 44px;\n}", ".check {\n  justify-content: flex-start;\n  min-height: 20px;\n}")]),
    # the dev list
    m("dev-list-wrong-cue", ["dev-list"], "every dev button plays the poke", [(DEV, "onClick={() => cue(id, voiceOf(save))}", 'onClick={() => cue("poke", voiceOf(save))}')]),
    m("dev-list-unvoiced", ["dev-list"], "the dev buttons play the young creature's voice at every stage", [(DEV, "onClick={() => cue(id, voiceOf(save))}", "onClick={() => cue(id)}")]),
    m("dev-list-missing-entry", ["dev-list"], "the first cue has no button", [(DEV, "{cueIds.map((id) => (", "{cueIds.slice(1).map((id) => (")]),
    m("dev-list-extra-entry", ["dev-list"], "the first cue has two buttons", [(DEV, "{cueIds.map((id) => (", "{[...cueIds, cueIds[0]!].map((id) => (")]),
    # the cue's length, loudness, clicks and timing, rendered offline
    m("poke-too-quiet", ["render-metrics"], "the poke's peak is 0.05, under the floor", [(SOUNDS, 'poke: { wave: "triangle", peak: 0.35,', 'poke: { wave: "triangle", peak: 0.05,')]),
    m("eat-too-loud", ["render-metrics"], "the meal's peak is 8, over the ceiling", [(SOUNDS, '  eat: {\n    wave: "triangle",\n    peak: 0.3,', '  eat: {\n    wave: "triangle",\n    peak: 8,')]),
    m("died-too-long", ["render-metrics"], "the goodbye's last note is 2.4 s long, past its 2 s", [(SOUNDS, "{ at: 0.5, semi: -5, len: 1.2 }", "{ at: 0.5, semi: -5, len: 2.4 }")]),
    m("gain-starts-loud", ["render-metrics"], "a note starts at its peak, not from silence: a click", [(ENGINE, "    gain.gain.setValueAtTime(SILENCE, start);", "    gain.gain.setValueAtTime(note.peak, start);")]),
    m("cue-click-no-decay", ["render-metrics"], "a note ends with a jump from its peak to silence: a click", [(ENGINE, "    gain.gain.exponentialRampToValueAtTime(SILENCE, end);", "    gain.gain.setValueAtTime(SILENCE, end);")]),
    m("note-stopped-early", ["render-metrics"], "each note is stopped 20 ms after it starts, in the middle of its fade", [(ENGINE, "    osc.stop(end + soundTuning.tailSec);", "    osc.stop(start + 0.02);")]),
    m("meal-bite-late", ["render-metrics"], "the bites of a meal come every 0.45 s, not 0.4", [(SOUNDS, "const MEAL_BITE_SEC = 0.4;", "const MEAL_BITE_SEC = 0.45;")]),
    m("hatch-pop-early", ["render-metrics"], "the hatch fanfare starts at 1.3 s, not 1.4", [(SOUNDS, "const HATCH_POP_SEC = 1.4;", "const HATCH_POP_SEC = 1.3;")]),
    m("evolve-swap-late", ["render-metrics"], "the growing-up fanfare starts at 1.5 s, not 1.4", [(SOUNDS, "const EVOLVE_SWAP_SEC = 1.4;", "const EVOLVE_SWAP_SEC = 1.5;")]),
    # a browser with no working Web Audio
    m("unlock-throws-escapes", ["safe-load"], "a context that cannot be made throws out of the touch handler", [(ENGINE, "      } catch {\n        ctx = null;\n        master = null;\n      }", "      } catch (e) {\n        throw e;\n      }")]),
    # ---- S2 (plan section 16; the checks are in sound-s2-checks.mjs) ----
    # the arena: the round's cues (arenaCuesBetween, the pad's word), the end phrase
    m("arena-from-not-reset", ["arena"], "a new round keeps the last moment of the old one: the first cue of the next round is never heard",
      [(STAGE, "              heard.play = arena.play;\n              heard.t = -1;\n", "              heard.play = arena.play;\n")]),
    m("arena-no-stale-after-hide", ["arena-hide"], "the 0.25 s limit on a moment is gone: a page that comes back plays the whole backlog",
      [(ARENA, "Math.round((to - m.at) * 1000) <= staleMs)", "Math.round((to - m.at) * 1000) <= staleMs + 1e9)")]),
    m("arena-kid-silent", ["arena"], "Kid Mode plays no arena cue (the same blows, silent)",
      [(STAGE, "heard.t, arenaT)) cue(id);", "heard.t, arenaT)) if (isAdultMode(game.save)) cue(id);")]),
    m("arena-from-in-closure", ["arena-resize"], "a turn of the window forgets the round's cue history: a blow 0.1 s old is heard again",
      [(STAGE, "    const resize = (): void => {\n      const dpr = window.devicePixelRatio || 1;\n", "    const resize = (): void => {\n      arenaHeard.current = { play: null, t: -1 };\n      const dpr = window.devicePixelRatio || 1;\n")]),
    m("pad-cue-silent", ["arena-pad"], "the pad's Perfect or Good plays nothing",
      [(GAME, "      if (padCue) cue(padCue);", "      if (padCue) void padCue;")]),
    m("pad-cue-in-kid", ["adult-off"], "the pad's cue ignores Adult Mode: it sounds with the mode switched off",
      [(GAME, "const padCue = isAdultMode(this.save) ? timingCue(word) : null;", "const padCue = timingCue(word);")]),
    m("pad-perfect-as-good", ["arena-pad"], "a Perfect on the pad sounds the Good cue",
      [(SITES, 'if (word.startsWith("Perfect ")) return "perfect";', 'if (word.startsWith("Perfect ")) return "good";')]),
    m("blow-crit-as-hit", ["arena"], "a critical blow sounds the plain hit",
      [(ARENA, '  return event.crit ? "crit" : "hit";', '  return "hit";')]),
    m("special-launch-silent", ["arena"], "a special's launch plays nothing",
      [(ARENA, '      if (event.kind === "special") moments.push({ at: step.start, id: "special" });\n', "")]),
    m("end-phrase-swapped", ["arena"], "a won fight ends on the lose phrase, and a lost one on the win phrase",
      [(ARENA, 'id: over === "won" ? "win" : "lose"', 'id: over === "won" ? "lose" : "win"')]),
    # Bug Catch, Rhythm Grove, Stack & Balance, and the result phrase
    m("bug-gold-as-bug", ["train-bug"], "a golden bug sounds the plain bug",
      [(TRAIN, 'cue(golden ? "bug-gold" : "bug");', 'cue("bug");')]),
    m("bug-catch-silent", ["train-bug"], "a catch plays nothing",
      [(TRAIN, '      cue(golden ? "bug-gold" : "bug");\n', "")]),
    m("bug-field-miss-silent", ["train-bug"], "a tap on the empty field plays nothing",
      [(TRAIN, '      cue("miss");\n', "")]),
    m("rhythm-stray-silent", ["train-rhythm"], "a stray tap plays nothing",
      [(TRAIN, "      cue(rhythmCue[said.judge]);", '      if (said.judge !== "stray") cue(rhythmCue[said.judge]);')]),
    m("rhythm-miss-silent", ["train-rhythm"], "a note that went by plays nothing",
      [(TRAIN, "      cue(rhythmCue[said.judge]);", '      if (said.judge !== "miss") cue(rhythmCue[said.judge]);')]),
    m("rhythm-replays-on-draw", ["train-rhythm"], "every redraw of the same judge sounds it again",
      [(TRAIN, "    if (said && said.n !== shown.current && saidEl.current) {\n      shown.current = said.n;\n      saidEl.current.textContent = saidLine(said);", "    if (said && saidEl.current) {\n      shown.current = said.n;\n      saidEl.current.textContent = saidLine(said);")]),
    m("rhythm-perfect-as-good", ["train-rhythm"], "a Perfect note sounds the Good cue",
      [(SITES, 'export const rhythmCue: Record<RhythmSaid["judge"], CueId> = { perfect: "perfect",', 'export const rhythmCue: Record<RhythmSaid["judge"], CueId> = { perfect: "good",')]),
    m("stack-topple-silent", ["train-stack"], "the stack falling plays nothing",
      [(TRAIN, "      cue(stackCue[said.judge]);", '      if (said.judge !== "topple") cue(stackCue[said.judge]);')]),
    m("stack-early-drop-voiced", ["train-stack"], "a press before the next block has come sounds a whiff",
      [(TRAIN, "    if (dropStack(run)) bump();", '    if (dropStack(run)) bump();\n    else cue("miss");')]),
    m("stack-good-as-perfect", ["train-stack"], "a Good drop sounds the Perfect cue",
      [(SITES, 'perfect: "perfect", good: "good", wobble', 'perfect: "perfect", good: "perfect", wobble')]),
    m("stack-wobble-as-topple", ["train-stack"], "a forgiven wobble sounds the stack falling",
      [(SITES, 'wobble: "miss", topple: "topple"', 'wobble: "topple", topple: "topple"')]),
    m("band-silent", ["train-result"], "a run's result phrase plays nothing",
      [(GAME, "cue(bandCue[result.band]);", "void bandCue[result.band];")]),
    m("band-swapped", ["train-result"], "a Bronze run sounds the Gold phrase, and a Gold run the Bronze one",
      [(SITES, 'export const bandCue: Record<Band, CueId> = { bronze: "band-bronze", silver: "band-silver", gold: "band-gold" };', 'export const bandCue: Record<Band, CueId> = { bronze: "band-gold", silver: "band-silver", gold: "band-bronze" };')]),
    # the adult extras: the Bond level, the start of a job or a toss, a Buy, an offer, a gift
    m("level-up-silent-on-feed", ["extras-init"], "a meal that gives a new Bond level plays no level-up",
      [(ACTION, '      addHeart(game.view);\n      cue("level-up");\n', "      addHeart(game.view);\n")]),
    m("level-up-silent-in-burst", ["extras-init"], "a new Bond level from a toss, a pet or a tickle plays no level-up",
      [(STAGE, '    addHeart(game.view);\n    cue("level-up");\n', "    addHeart(game.view);\n")]),
    m("level-up-without-level", ["extras-init", "extras"], "the level-up plays after every pet, tickle and toss, new level or not",
      [(STAGE, '    if (!result.levelUp) return;\n    addSparkles(game.view, 8);\n    addHeart(game.view);\n    cue("level-up");\n', '    cue("level-up");\n    if (!result.levelUp) return;\n    addSparkles(game.view, 8);\n    addHeart(game.view);\n')]),
    m("hop-job-silent", ["extras"], "sending a creature to a habitat spot plays no hop",
      [(HABITAT, '      triggerPose(game.view, "hop");\n      cue("hop");', '      triggerPose(game.view, "hop");')]),
    m("hop-fight-silent", ["arena"], "the start of a fight plays no hop",
      [(ARENABAR, '      triggerPose(game.view, "hop");\n      cue("hop");', '      triggerPose(game.view, "hop");')]),
    m("hop-toss-silent", ["extras-init"], "a ball that is tossed plays no hop",
      [(STAGE, '    if (result.kind === "play") cue("hop");\n', "")]),
    m("coin-on-refused-buy", ["extras"], "a Buy click that is refused plays the coin too",
      [(SHOP, '          onClick={() => {\n            if (refusal === null && game.act((s, now) => buy(s, id, now)) === "bought") cue("coin");\n          }}', '          onClick={() => {\n            cue("coin");\n            if (refusal === null) game.act((s, now) => buy(s, id, now));\n          }}')]),
    m("offer-silent", ["extras-init"], "an offer that shows plays nothing",
      [(GAME, 'if (dtMs <= soundTuning.awayMs && this.devSpeed === 1) cue("offer");', 'if (dtMs <= soundTuning.awayMs && this.devSpeed === 1) void dtMs;')]),
    m("offer-gate-off", ["quiet-s2"], "an offer made in an away tick, or at dev speed, is announced",
      [(GAME, 'if (dtMs <= soundTuning.awayMs && this.devSpeed === 1) cue("offer");', 'if (true) cue("offer");')]),
    m("gift-silent", ["extras-init"], "taking a gift from an offer plays nothing",
      [(GAME, '      this.say(note);\n      cue("gift");', '      this.say(note);')]),
    # the render metrics and the dev list
    m("miss-too-quiet", ["render-metrics"], "the whiff's peak is 0.05, under the floor",
      [(SOUNDS, 'miss: { wave: "triangle", peak: 0.15,', 'miss: { wave: "triangle", peak: 0.05,')]),
    m("win-too-long", ["render-metrics"], "the won fight's last note starts at 1.0 s, so the sound is still audible past the cue's 1.2 s (a longer len alone only lengthens the decayed tail, which the check does not hear)",
      [(SOUNDS, "{ at: 0.4, semi: 16, len: 0.5 }),", "{ at: 1.0, semi: 16, len: 0.5 }),")]),
    m("dev-list-first-19-only", ["dev-list"], "the dev list shows only the first 19 cues",
      [(DEV, "{cueIds.map((id) => (", "{cueIds.slice(0, 19).map((id) => (")]),
]

# Mutants argued to change nothing a CHECK can see (each is applied once with --equivalents and every check must pass; the slice's entry in docs/progress.md records that run; the unit runner, mutate-sound-unit.py, has the mutant that guards the code):
#  - hidden-flag-ignored: the engine's own "hidden" test is off, but a hidden page's context is suspended, and the engine drops a cue while the context is not running (the unit mutant hidden-still-plays).
#  - pointerdown-not-unlocking: a press (mouse or finger) sends pointerdown and pointerup, and pointerup unlocks; which of the two counts on a phone is not something Chromium here can tell.
#  - later-touch-no-resume: a later touch does not wake a context that is not running; the checks wake it by showing the page, and never touch a suspended context (the unit mutant later-gesture-no-resume).
#  - first-snapshot-before-catchup: the game's first look is taken before its catch-up tick. Equivalent for the CHECKS only: a page load's catch-up runs before any touch, when no audio context exists, and no check opens the profile Picker, where a Game is made after a tap (src/main.tsx onPick); in the game the mutant would voice a catch-up of two minutes or less there, and the unit mutant first-listen-voices holds it (the real code is silent because `heard` is null during the constructor's tick).
#  - no-audio-guard-removed: makeContext builds `new Ctor()` with no check that it exists; the engine's try and catch in unlock() leaves silence (a throw inside is the same as no context).
#  - bug-double-tap-voiced: Bug Catch's `caught` plays its cue before `catchBug` says the bug was still there. A second finger on a bug that is already taken lands within a frame of the first (the check dispatches both presses at once), and the engine drops the same cue twice within 70 ms, so the probe hears nothing more; no unit test reaches `TrainGame.tsx` with a spy sink.
EQUIVALENT = [
    m("hidden-flag-ignored", ["quiet"], "the engine's hidden test is off", [(INDEX, '    hidden: () => document.visibilityState === "hidden",', "    hidden: () => false,")]),
    m("pointerdown-not-unlocking", ["unlock"], "pointerdown does not wake the engine (pointerup and keydown do)", [(INDEX, '["pointerdown", "pointerup", "keydown"]', '["pointerup", "keydown"]')]),
    m("later-touch-no-resume", ["hide"], "a later touch does not wake a stopped context", [(ENGINE, "          ctx = made;\n          master = out;\n        }\n        wake();", "          ctx = made;\n          master = out;\n          wake();\n        }")]),
    m("first-snapshot-before-catchup", ["quiet"], "the game's first look is taken before its catch-up", [(GAME, "    this.tick(); // catch up on any time the app was closed\n    this.heard = snapOf(save); // what the catch-up did was not watched, so it is not voiced: the first thing heard is the next change\n", "    this.heard = snapOf(save);\n    this.tick(); // catch up on any time the app was closed\n")]),
    m("bug-double-tap-voiced", ["train-bug"], "a second press on a bug that is already taken plays its cue too (the engine's 70 ms gap drops it)",
      [(TRAIN, '    if (catchBug(run, id) !== null) {\n      cue(golden ? "bug-gold" : "bug");\n      bump();', '    cue(golden ? "bug-gold" : "bug");\n    if (catchBug(run, id) !== null) {\n      bump();')]),
    m("no-audio-guard-removed", ["safe-load"], "makeContext builds a context without checking that the browser has one", [(INDEX, "return Ctor ? (new Ctor() as unknown as ContextLike) : null;", "return new Ctor!() as unknown as ContextLike;")]),
]

# Not mutated, and NOT argued equivalent (no check sees them; they are listed in docs/known-issues.md, section Sound pass, S1):
#  - the sink that changes with a saved game put in by the account (two tabs, `replaceSave`): the unit runner has replace-save-voiced; no browser check opens two tabs.
#  - real loudness, the iOS ringer switch, a real phone, a browser other than Chromium, and a real hidden tab's timer throttling: "not tried" in the plan (section 8).
#  - the Sound fieldset showing in a browser with no AudioContext (the engine object exists): a known finding, not a defect of the checks.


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


def run_checker(base, ids, modes, timeout, log_path, size):
    cmd = ["node", CHECKER, "--base", base, "--only", ",".join(ids), "--sizes", size]
    if modes:
        cmd += ["--modes", modes]
    rc = run_group(cmd, HERE, log_path, timeout)
    with open(log_path, encoding="utf-8", errors="replace") as f:
        return rc, f.read()


def verdict(rc, text, expect):
    if rc == "timeout":
        return "ERROR", "checker timed out"
    if rc == 0:
        return "SURVIVED", "checker exit 0"
    found = re.findall(r"^FAIL (\S+) \[[^\]]*\] (.*)$", text, re.M)
    fails = [i for i, _msg in found]
    if rc == 1:
        named = "FAIL " + ",".join(sorted(set(fails)))
        if any(f in expect for f in fails):
            msg = next(msg for i, msg in found if i in expect)  # the first message of an id the mutant had to break: read it, do not only count it
            return "CAUGHT", f"{named} :: {msg[:170]}"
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
        modes = "kid" if m["kid_only"] else None
        log_path = os.path.join(LOGS, f"check-{m['id']}.log")
        ids = ALL_IDS if EQUIV_RUN else m["expect"]
        rc, text = run_checker(server.base, ids, modes, BASELINE_TIMEOUT if EQUIV_RUN else MUTANT_TIMEOUT, log_path, m["size"])
        return verdict(rc, text, m["expect"])
    except Infra as e:
        return "ERROR", str(e)
    finally:
        if server is not None:
            server.stop()
        for f, b in originals.items():
            write_bytes(os.path.join(COPY, f), b)


def print_targets(rows):
    print(f"{'id':<28} {'file':<22} {'expect':<16} {'modes':<6} {'old count':<10} status", flush=True)
    for m, err, counts in rows:
        files = ",".join(sorted({f.split('/')[-1] for f, _o, _n in m["edits"]}))
        status = "OK" if err is None else f"ERROR {err}"
        print(f"{m['id']:<28} {files:<22} {','.join(m['expect']):<16} {'kid' if m['kid_only'] else 'both':<6} "
              f"{','.join(str(c) for c in counts):<10} {status}", flush=True)


def coverage_problems():
    """Every check id the checker has must be named by at least one mutant, and ALL_IDS here must be the checker's own list."""
    with open(CHECKER, encoding="utf-8") as f:
        text = f.read()
    with open(S2_CHECKS, encoding="utf-8") as f:
        s2_text = f.read()
    block = re.search(r"const META = \{(.*?)\n\};", text, re.S)  # S1's ids; its last line spreads in S2_META
    s2_block = re.search(r"const S2_META = \{(.*?)\n\};", s2_text, re.S)  # S2's ids, in the same order
    theirs = re.findall(r'^  "?([a-z0-9-]+)"?:', block.group(1), re.M) if block else []
    theirs += re.findall(r'^  "?([a-z0-9-]+)"?:', s2_block.group(1), re.M) if s2_block else []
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
    if args.equivalents:
        if not EQUIVALENT:
            raise Stop("the EQUIVALENT list is empty: there is nothing for --equivalents to run (it would report RUN OK with no mutant checked)")
        MUTANTS[:] = EQUIVALENT  # (the coverage check above ran on the real list)
        global EQUIV_RUN
        EQUIV_RUN = True
    baseline_ids = ALL_IDS
    if args.only:
        wanted = args.only.split(",")
        unknown = [i for i in wanted if i not in {m["id"] for m in MUTANTS}]
        if unknown:
            raise Stop(f"--only names mutants that are not in the list being run: {unknown}")
        MUTANTS[:] = [m for m in MUTANTS if m["id"] in wanted]
        baseline_ids = sorted({i for m in MUTANTS for i in m["expect"]})  # (a by-hand run: the clean build is checked only on the ids these mutants name)
    if not args.check_targets:
        gen = subprocess.run([os.path.join(HERE, "gen-saves-sound.sh")], capture_output=True, text=True)
        if gen.returncode != 0:
            raise Stop("gen-saves-sound.sh failed:\n" + gen.stdout[-800:] + gen.stderr[-800:])
    ensure_copy()
    same, diff_text = copy_matches_real()
    if not same:
        raise Stop("the copy differs from the repo before the run (delete $VERIFY_OUT/sound-ui-copy to start again):\n" + diff_text)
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
        rc, text = run_checker(base.base, baseline_ids, None, BASELINE_TIMEOUT, base_log, SIZE)
        # a mutant that names its own window gets a clean run in that window first: a clean build that fails there would make every mutant of that window read as caught
        own = {}
        for mu in MUTANTS:
            if mu["size"] != SIZE:
                own.setdefault(mu["size"], set()).update(mu["expect"])
        own_runs = []
        for size, ids in sorted(own.items()):
            own_log = os.path.join(LOGS, f"baseline-{size}.log")
            own_runs.append((size, run_checker(base.base, sorted(ids), None, MUTANT_TIMEOUT, own_log, size)[0], own_log))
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
    print(f"{'id':<28} {'file':<22} {'expect':<16} {'verdict':<17} detail")
    for m, v, detail in results:
        files = ",".join(sorted({f.split('/')[-1] for f, _o, _n in m["edits"]}))
        print(f"{m['id']:<28} {files:<22} {','.join(m['expect']):<16} {v:<17} {detail}")
    counts = Counter(v for _m, v, _d in results)
    print(f"SUMMARY caught={counts['CAUGHT']} other={counts['CAUGHT-BY-OTHER']} "
          f"survived={counts['SURVIVED']} error={counts['ERROR']} of {len(results)}", flush=True)
    ok = (counts["SURVIVED"] if args.equivalents else counts["CAUGHT"]) == len(results) and final_ok
    print("RUN OK" if ok else "RUN NOT OK", flush=True)
    return 0 if ok else 1


def main():
    ap = argparse.ArgumentParser(description="Mutation runner for the sound pass's screen checks (S1).")
    ap.add_argument("--check-targets", action="store_true",
                    help="only verify that each old text occurs exactly once in the copy, and print the table")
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
