#!/usr/bin/env python3
# Mutation runner for the sound pass S1's RULES (Broodkeep, docs/adult-sound-plan.md section 6, "Unit"): the pitch maths and the voice (audio/plan.ts, data/sounds.ts), the engine's unlock, mute,
# hide, gap and voice cap and its error handling (audio/engine.ts), the cue door (audio/cue.ts), what the clock earns a cue (audio/listen.ts) and what the Game keeps quiet (ui/game.ts).
# The screen side (the sites, the Settings switch, the dev list and the rendered cues in a browser) is the UI runner's: mutate-sound-ui.py.
#
# It works on a COPY of the repo (sound-unit-copy/), never on the real tree. Each mutant is one exact text replace whose `old` must occur exactly once in its file. Only the test file named in
# `expect_file` runs per mutant: a mutant counts only when ITS named test fails, so the rest of the suite cannot change the verdict. The baseline runs the WHOLE suite, which must pass
# unchanged. `--equivalents` runs the whole suite for each EQUIVALENT mutant.
#
#   python3 mutate-sound-unit.py --list   checks each `old` occurs once in the real files (the EQUIVALENT ones too), prints the table, runs no tests
#   python3 mutate-sound-unit.py          makes a fresh copy, runs the baseline, then every mutant, then checks the copy
#   python3 mutate-sound-unit.py --only id1,id2   the same, for these mutants only
#   python3 mutate-sound-unit.py --equivalents    runs the EQUIVALENT list (the mutants argued to change nothing) instead: exit 0 only when every one of them leaves every test passing
#
# Exit: 0 every mutant CAUGHT; 1 some mutant not CAUGHT (or an occurrence count is not 1); 2 baseline failed, the copy differs at the end, or an unknown or empty --only id.
# With --equivalents the codes are reversed for the mutants: 0 when every one of them SURVIVED (changed nothing), 1 when one is caught or fails any test; 2 as above.
# The machinery below the lists is the one of mutate-secret-unit.py (A5), unchanged but for the names.
import argparse
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
REAL = os.path.abspath(os.path.join(HERE, "..", ".."))  # the repo this file is in
# Everything this runner makes (the copy, the logs) goes to VERIFY_OUT, never into the repo.
VERIFY_OUT = os.environ.get("VERIFY_OUT") or os.path.join(tempfile.gettempdir(), "broodkeep-verify")
COPY = os.path.join(VERIFY_OUT, "sound-unit-copy")
ORIG = os.path.join(VERIFY_OUT, "sound-unit-orig")
OUT = os.path.join(VERIFY_OUT, "sound-unit-out")
T_PLAN = "tests/sound-plan.test.ts"
T_ENG = "tests/sound-engine.test.ts"
T_LIS = "tests/sound-listen.test.ts"
T_GAME = "tests/sound-game.test.ts"
T_ARENA = "tests/sound-arena.test.ts"
T_SITES = "tests/sound-sites.test.ts"
T_S2 = "tests/sound-s2-game.test.ts"
TESTS = [T_PLAN, T_ENG, T_LIS, T_GAME, T_ARENA, T_SITES, T_S2]
BASELINE = []  # the whole suite
VITEST_ARGS = ["--cache=false", "--fsModuleCache=false", "--reporter=json"]
TEST_FILE = T_ENG
TIMEOUT_S = 600
EQUIV_MODE = False

F_SOUNDS = "src/data/sounds.ts"
F_PLAN = "src/audio/plan.ts"
F_ENGINE = "src/audio/engine.ts"
F_CUE = "src/audio/cue.ts"
F_LISTEN = "src/audio/listen.ts"
F_GAME = "src/ui/game.ts"
F_ARENA = "src/audio/arena.ts"
F_SITES = "src/audio/sites.ts"


def mut(id, file, old, new, expect, test=T_ENG, also=()):
    # `also`: more (old, new) replaces in the same file, applied after the first; each `old` must occur exactly once too (for a mutant that needs two edits at once)
    return dict(id=id, file=file, old=old, new=new, expect=expect, expect_file=test, also=tuple(also))


# Test titles (substrings of the full test names)
P_FREQ = "turns semitones above C5 into the equal-temperament frequency"
P_PIN = "pins the scale, the C5 pitch and the tuning numbers by their values"
P_VOICE = "moves a voiced cue with the creature's stage"
P_SCALE = "keeps every cue that is not free on the pentatonic scale, slides included"
P_LEN = "keeps each cue inside its length, with room for a fade, and its notes from stacking past full volume"
P_LIST = "holds the 42 cues (19 of the first slice and 23 of the second), and the creature's own three are the voiced ones"
P_EAT = "takes a bite at the drop plus each bite's time"
P_HATCH = "cracks three times, then plays the bright arpeggio when the egg breaks"
P_EVOLVE = "glides up through the change, then plays the bright arpeggio at the swap"
E_CTX = "makes the context on the first touch, builds master volume into a compressor into the speakers, and wakes it"
E_LATER = "wakes a stopped context on a later touch"
E_NOTES = "makes one oscillator per note, with the planned wave, pitches and times, and a fade in and out"
E_MUTE = "plays nothing when muted, keeps the switch on this device, and a new engine reads it"
E_FADE = "fades out and stops a long cue that is playing, and puts the volume back when unmuted"
E_STORE = "works when the browser refuses storage"
E_HIDE = "plays nothing, suspends the context while hidden, and wakes it when shown"
E_CUT = "cuts the notes still to come when it is hidden"
E_GAP = "drops a repeat under 70 ms after the last play and plays one at exactly 70 ms"
E_CAP = "drops a cue whole when its notes would take the live notes past 12, and plays one that makes exactly 12"
E_ERR = "returns false, throws nothing and leaks no voice when a node fails part way through a cue"
E_REFUSED = "survives a resume that is refused"
E_SINK = "swallows an error thrown by the sink, so a sound can never break an action"
L_START = "plays the call's own cue when one starts, for each kind"
L_GOES = "plays nothing for a call that goes on, or one that is answered"
L_KIND = "counts a change of kind as a new call"
L_SLEEP = "plays the lullaby when the creature falls asleep and the chime when it wakes"
L_DIED = "plays the goodbye when it dies"
L_PRIO = "plays one cue by priority"
L_OTHER = "plays nothing for another creature, a retire, a new egg or a hatch"
L_JUMP = "plays a step of up to 2 minutes and nothing for 3, at the minute"
L_BACK = "plays nothing when the clock moved back"
G_ONCE = "plays a call that starts in the next minute, once, with the creature's stage"
G_CATCHUP = "plays nothing for a call raised while a closed game caught up, and does not replay it afterwards"
G_FIRST = "plays nothing for a call raised in the minute or two a closed game had to catch up"
G_REPLACE = "plays nothing when the same creature is put in with a call it did not have, in the same minute"
G_AWAY = "plays nothing for a call raised while the page was away for 90 seconds, though the clock moved only a minute"
G_BOUNDARY = "plays a call raised by a tick 5000 ms after the last one, and nothing for one 5001 ms after it"
G_SPEED = "plays nothing at 10x and 100x, where a tick moves the clock by two minutes at most"
G_THROWS = "cannot skip the save when the diff itself throws"
G_AGAIN = "plays again for a call that was answered and then comes back, since each look is stored"

MUTANTS = [
    # ---- pitch and the voice (data/sounds.ts, audio/plan.ts) ----
    mut("freq-base-wrong", F_SOUNDS, "c5Hz: 523.2511,", "c5Hz: 440,", P_FREQ, T_PLAN),
    mut("semitone-ratio-wrong", F_PLAN, "soundTuning.c5Hz * 2 ** (semi / 12)", "soundTuning.c5Hz * 2 ** (semi / 11)", P_FREQ, T_PLAN),
    mut("voice-steps-ignored", F_PLAN, "const steps = def.voiced && voice ? voices[voice] : 0;", "const steps = 0;", P_VOICE, T_PLAN),
    mut("voice-as-semitones", F_PLAN, "semitoneFreq(steps === 0 ? semi : shiftSteps(semi, steps))", "semitoneFreq(semi + steps)", P_VOICE, T_PLAN),
    mut("baby-voice-too-high", F_SOUNDS, "{ baby: 5, kid: 2, young: 0, adult: -3 }", "{ baby: 7, kid: 2, young: 0, adult: -3 }", P_PIN, T_PLAN),
    mut("master-gain-wrong", F_SOUNDS, "masterGain: 0.6,", "masterGain: 1,", P_PIN, T_PLAN),
    mut("voiced-cue-unvoiced", F_SOUNDS, "peak: 0.35, voiced: true,", "peak: 0.35,", P_LIST, T_PLAN),
    mut("unvoiced-cue-voiced", F_SOUNDS, '"egg-tap": { wave: "triangle", peak: 0.4,', '"egg-tap": { wave: "triangle", peak: 0.4, voiced: true,', P_LIST, T_PLAN),
    mut("cue-off-scale", F_SOUNDS, "{ at: 0.06, semi: 9, len: 0.1 }", "{ at: 0.06, semi: 10, len: 0.1 }", P_SCALE, T_PLAN),
    mut("gain-over-cap", F_SOUNDS, "poke: { wave: \"triangle\", peak: 0.35,", "poke: { wave: \"triangle\", peak: 0.9,", P_LEN, T_PLAN),
    mut("cue-too-long", F_SOUNDS, "tune(0.5, { at: 0, semi: 7, len: 0.09 })", "tune(0.5, { at: 0, semi: 7, len: 0.9 })", P_LEN, T_PLAN),
    mut("eat-bites-off-timing", F_SOUNDS, "{ at: MEAL_DROP_SEC + MEAL_BITE_SEC, semi: -5, len: 0.07 }", "{ at: MEAL_DROP_SEC + MEAL_BITE_SEC + 0.1, semi: -5, len: 0.07 }", P_EAT, T_PLAN),
    mut("hatch-fanfare-late", F_SOUNDS, "{ at: HATCH_POP_SEC, semi: 0, len: 0.25 }", "{ at: HATCH_POP_SEC + 0.1, semi: 0, len: 0.25 }", P_HATCH, T_PLAN),
    mut("hatch-fanfare-early", F_SOUNDS, "{ at: HATCH_POP_SEC, semi: 0, len: 0.25 }", "{ at: HATCH_POP_SEC - 0.1, semi: 0, len: 0.25 }", P_HATCH, T_PLAN),
    mut("evolve-fanfare-late", F_SOUNDS, "{ at: EVOLVE_SWAP_SEC, semi: 7, len: 0.25 }", "{ at: EVOLVE_SWAP_SEC + 0.1, semi: 7, len: 0.25 }", P_EVOLVE, T_PLAN),
    mut("evolve-fanfare-early", F_SOUNDS, "{ at: EVOLVE_SWAP_SEC, semi: 7, len: 0.25 }", "{ at: EVOLVE_SWAP_SEC - 0.1, semi: 7, len: 0.25 }", P_EVOLVE, T_PLAN),

    # ---- the engine (audio/engine.ts) ----
    mut("attack-zero", F_ENGINE, "gain.gain.linearRampToValueAtTime(note.peak, start + soundTuning.attackSec);", "gain.gain.linearRampToValueAtTime(note.peak, start);", E_NOTES),
    mut("compressor-skipped", F_ENGINE, "out.connect(squash);\n          squash.connect(made.destination);", "out.connect(made.destination);", E_CTX),
    mut("master-gain-not-applied", F_ENGINE, "out.gain.setValueAtTime(muted ? 0 : soundTuning.masterGain, 0);", "out.gain.setValueAtTime(muted ? 0 : 1, 0);", E_CTX),
    mut("muted-still-plays", F_ENGINE, "if (!ctx || !master || muted || env.hidden()) return false;", "if (!ctx || !master || env.hidden()) return false;", E_MUTE),
    mut("muted-not-saved", F_ENGINE, "      muted = next;\n      writeMuted(env.storage, next);", "      muted = next;", E_MUTE),
    mut("prefs-throws", F_ENGINE, '  try {\n    return storage?.getItem(KEY) === "off";\n  } catch {\n    return false; // private windows can refuse storage: sound stays on for the visit\n  }', '  return storage?.getItem(KEY) === "off";', E_STORE),
    mut("later-gesture-no-resume", F_ENGINE, "          ctx = made;\n          master = out;\n        }\n        wake();", "          ctx = made;\n          master = out;\n          wake();\n        }", E_LATER),
    mut("hidden-still-plays", F_ENGINE, "if (!ctx || !master || muted || env.hidden()) return false;", "if (!ctx || !master || muted) return false;", E_HIDE),
    mut("hidden-keeps-notes", F_ENGINE, "          for (const osc of sounding) osc.stop(t);\n          sounding.clear();\n          ctx.suspend()", "          ctx.suspend()", E_CUT),
    mut("gap-drops-at-70", F_ENGINE, "if (last !== undefined && now - last < soundTuning.minGapMs) return false;", "if (last !== undefined && now - last <= soundTuning.minGapMs) return false;", E_GAP),
    mut("gap-plays-at-69", F_ENGINE, "if (last !== undefined && now - last < soundTuning.minGapMs) return false;", "if (last !== undefined && now - last < soundTuning.minGapMs - 1) return false;", E_GAP),
    mut("gap-not-enforced", F_ENGINE, "if (last !== undefined && now - last < soundTuning.minGapMs) return false;", "if (last !== undefined && false) return false;", E_GAP),
    mut("voice-cap-off-by-one-low", F_ENGINE, "if (sounding.size + notes.length > soundTuning.maxVoices) return false;", "if (sounding.size + notes.length >= soundTuning.maxVoices) return false;", E_CAP),
    mut("voice-cap-off-by-one-high", F_ENGINE, "if (sounding.size + notes.length > soundTuning.maxVoices) return false;", "if (sounding.size + notes.length > soundTuning.maxVoices + 1) return false;", E_CAP),
    mut("voice-cap-ignored", F_ENGINE, "if (sounding.size + notes.length > soundTuning.maxVoices) return false;", "if (false) return false;", E_CAP),
    mut("resume-rejection-uncaught", F_ENGINE, "if (ctx && ctx.state !== \"running\") ctx.resume().catch(() => undefined);", "if (ctx && ctx.state !== \"running\") ctx.resume();", E_REFUSED),
    mut("engine-error-escapes", F_ENGINE, "        return true;\n      } catch {\n        return false;\n      }", "        return true;\n      } catch (e) {\n        throw e;\n      }", E_ERR),
    mut("mute-keeps-voices", F_ENGINE, "          for (const osc of sounding) osc.stop(t + MUTE_FADE_SEC);\n          sounding.clear();\n", "", E_FADE),
    mut("unmute-keeps-silence", F_ENGINE, "        } else master.gain.setValueAtTime(soundTuning.masterGain, t);", "        }", E_FADE),
    mut("cue-throws-reaches-action", F_CUE, "  try {\n    sink(id, voice);\n  } catch {\n    // a sound that fails is silence, never an error in the game\n  }", "  sink(id, voice);", E_SINK),

    # ---- what the clock earns a cue (audio/listen.ts) ----
    mut("listen-call-start-missed", F_LISTEN, "if (after.call !== null && after.call !== before.call) return `call-${after.call}`;", "if (false) return `call-${after.call}`;", L_START, T_LIS),
    mut("listen-call-repeats", F_LISTEN, "if (after.call !== null && after.call !== before.call) return `call-${after.call}`;", "if (after.call !== null) return `call-${after.call}`;", L_GOES, T_LIS),
    mut("listen-kind-change-silent", F_LISTEN, "if (after.call !== null && after.call !== before.call) return `call-${after.call}`;", "if (after.call !== null && before.call === null) return `call-${after.call}`;", L_KIND, T_LIS),
    mut("listen-wake-missed", F_LISTEN, 'if (before.asleep && !after.asleep) return "wake";', 'if (false) return "wake";', L_SLEEP, T_LIS),
    mut("listen-sleep-missed", F_LISTEN, 'if (!before.asleep && after.asleep) return "lights-out";', 'if (false) return "lights-out";', L_SLEEP, T_LIS),
    mut("listen-died-missed", F_LISTEN, 'if (before.phase === "alive" && after.phase === "dead") return soft ? "lights-out" : "died";', 'if (false) return soft ? "lights-out" : "died";', L_DIED, T_LIS),
    mut("listen-new-creature-voiced", F_LISTEN, 'if (before.phase !== "alive" || after.phase !== "alive" || before.bornAt !== after.bornAt) return null;', 'if (before.phase !== "alive" || after.phase !== "alive") return null;', L_OTHER, T_LIS),
    mut("listen-retire-voiced-as-died", F_LISTEN, 'if (before.phase === "alive" && after.phase === "dead") return soft ? "lights-out" : "died";', 'if (before.phase === "alive" && after.phase !== "alive") return soft ? "lights-out" : "died";', L_OTHER, T_LIS),
    mut("listen-new-egg-voiced", F_LISTEN, 'if (before.phase === "alive" && after.phase === "dead") return soft ? "lights-out" : "died";', 'if (before.phase === "dead" && after.phase === "egg") return "wake";\n  if (before.phase === "alive" && after.phase === "dead") return soft ? "lights-out" : "died";', L_OTHER, T_LIS),
    mut("listen-priority-wrong", F_LISTEN, 'if (before.asleep && !after.asleep) return "wake";', 'if (after.call !== null && after.call !== before.call) return `call-${after.call}`;\n  if (before.asleep && !after.asleep) return "wake";', L_PRIO, T_LIS),
    mut("jump-gate-off", F_LISTEN, "if (moved < 0 || moved > soundTuning.liveJumpMinutes * MINUTE) return null;", "if (moved < 0) return null;", L_JUMP, T_LIS),
    mut("jump-gate-too-tight", F_LISTEN, "moved > soundTuning.liveJumpMinutes * MINUTE", "moved >= soundTuning.liveJumpMinutes * MINUTE", L_JUMP, T_LIS),
    mut("jump-gate-too-loose", F_LISTEN, "moved > soundTuning.liveJumpMinutes * MINUTE", "moved > (soundTuning.liveJumpMinutes + 1) * MINUTE", L_JUMP, T_LIS),
    mut("rewind-voiced", F_LISTEN, "if (moved < 0 || moved > soundTuning.liveJumpMinutes * MINUTE) return null;", "if (moved > soundTuning.liveJumpMinutes * MINUTE) return null;", L_BACK, T_LIS),

    # ---- what the Game keeps quiet (ui/game.ts listen, tick, constructor, replaceSave) ----
    mut("listen-two-cues", F_GAME, "if (id !== null) cue(id, voiceOf(this.save));", "if (id !== null) {\n        cue(id, voiceOf(this.save));\n        cue(id, voiceOf(this.save));\n      }", G_ONCE, T_GAME),
    mut("away-gate-off", F_GAME, "this.quiet = elapsed > soundTuning.awayMs || this.devSpeed > 1;", "this.quiet = this.devSpeed > 1;", G_AWAY, T_GAME),
    mut("away-gate-too-tight", F_GAME, "this.quiet = elapsed > soundTuning.awayMs || this.devSpeed > 1;", "this.quiet = elapsed >= soundTuning.awayMs || this.devSpeed > 1;", G_BOUNDARY, T_GAME),
    mut("away-gate-too-loose", F_GAME, "this.quiet = elapsed > soundTuning.awayMs || this.devSpeed > 1;", "this.quiet = elapsed > soundTuning.awayMs + 1 || this.devSpeed > 1;", G_BOUNDARY, T_GAME),
    mut("dev-speed-voiced", F_GAME, "this.quiet = elapsed > soundTuning.awayMs || this.devSpeed > 1;", "this.quiet = elapsed > soundTuning.awayMs;", G_SPEED, T_GAME),
    mut("listen-stores-only-on-cue", F_GAME, "      this.heard = now;\n      if (before === null || this.quiet) return;\n      const id = cueBetween(before, now, isSoft(this.save));\n      if (id !== null) cue(id, voiceOf(this.save));", "      if (before === null || this.quiet) return;\n      const id = cueBetween(before, now, isSoft(this.save));\n      if (id !== null) {\n        this.heard = now;\n        cue(id, voiceOf(this.save));\n      }", G_AGAIN, T_GAME),
    mut("listen-skips-store-when-quiet", F_GAME, "      this.heard = now;\n      if (before === null || this.quiet) return;", "      if (this.quiet) return;\n      this.heard = now;\n      if (before === null) return;", G_AWAY, T_GAME),
    mut("diff-throws-reaches-changed", F_GAME, "    } catch {\n      // a sound that fails must never skip", "    } catch (e) {\n      throw e;\n      // a sound that fails must never skip", G_THROWS, T_GAME),
    mut("first-listen-voices", F_GAME, "    this.tick(); // catch up on any time the app was closed\n    this.heard = snapOf(save); // what the catch-up did was not watched, so it is not voiced: the first thing heard is the next change\n", "    this.heard = snapOf(save);\n    this.tick(); // catch up on any time the app was closed\n", G_FIRST, T_GAME),
    mut("replace-save-voiced", F_GAME, "    this.save = save;\n    this.heard = snapOf(save); // a game put in", "    this.save = save;\n    // a game put in", G_REPLACE, T_GAME),

    # ---- S2: the arena's cues (audio/arena.ts, data/sounds.ts; tests/sound-arena.test.ts) ----
    mut("arena-moment-at-from-repeats", F_ARENA, "m.at > from && m.at <= to", "m.at >= from && m.at <= to", "takes a moment after `from` and not after `to`", T_ARENA),
    mut("arena-moment-at-to-missed", F_ARENA, "m.at <= to", "m.at < to", "takes a moment after `from` and not after `to`", T_ARENA),
    mut("arena-first-frame-skips-zero", F_ARENA, "m.at > from", "m.at > Math.max(from, 0)", "sounds what lies at the very start in the first frame", T_ARENA),
    mut("arena-stale-off", F_ARENA, " && Math.round((to - m.at) * 1000) <= staleMs", "", "drops a moment found more than 0.25 s after its time", T_ARENA),
    mut("arena-stale-too-tight", F_ARENA, "<= staleMs)", "< staleMs)", "drops a moment found more than 0.25 s after its time", T_ARENA),
    mut("arena-stale-too-loose", F_ARENA, "<= staleMs)", "<= staleMs + 1)", "drops a moment found more than 0.25 s after its time", T_ARENA),
    mut("arena-crit-as-hit", F_ARENA, 'return event.crit ? "crit" : "hit";', 'return "hit";', "is hit for my blow, crit for my crit", T_ARENA),
    mut("arena-foe-blow-as-hit", F_ARENA, 'if (event.actor === "foe") return "ouch";', "", "is hit for my blow, crit for my crit", T_ARENA),
    mut("arena-foe-crit-as-crit", F_ARENA, 'if (event.actor === "foe") return "ouch";', 'if (event.actor === "foe") return event.crit ? "crit" : "ouch";', "is hit for my blow, crit for my crit", T_ARENA),
    mut("arena-parried-as-hit", F_ARENA, 'if (event.parried) return "parry";', "", "sounds a parried blow as parry", T_ARENA),
    mut("arena-special-launch-silent", F_ARENA, 'if (event.kind === "special") moments.push({ at: step.start, id: "special" });', "", "sounds a special's launch at its start", T_ARENA),
    mut("arena-guard-silent", F_ARENA, 'if (event.kind === "guard") moments.push({ at: step.start, id: "guard" });', 'if (event.kind === "guard") {}', "starts the blows after the calm (0.4 s) when a guard or a sulk goes up", T_ARENA),
    mut("arena-sulk-silent", F_ARENA, 'if (event.kind === "sulk") moments.push({ at: step.start, id: "sulk" });', 'if (event.kind === "sulk") {}', "starts the blows after the calm (0.4 s) when a guard or a sulk goes up", T_ARENA),
    mut("arena-end-swapped", F_ARENA, 'id: over === "won" ? "win" : "lose"', 'id: over === "won" ? "lose" : "win"', "puts the end phrase 0.25 s after the knock-out blow, win when I won", T_ARENA),
    mut("arena-end-at-hit", F_ARENA, "at: step.hitAt + arenaTimes.koPhraseSec", "at: step.hitAt", "puts the end phrase 0.25 s after the knock-out blow", T_ARENA),
    mut("arena-end-twice", F_ARENA, 'if (event.ko && over !== null) moments.push({', 'if (event.ko && over !== null) moments.push({ at: step.hitAt + arenaTimes.koPhraseSec, id: over === "won" ? "win" : "lose" });\n      if (event.ko && over !== null) moments.push({', "puts the end phrase 0.25 s after the knock-out blow", T_ARENA),
    mut("arena-end-while-fighting", F_ARENA, "if (event.ko && over !== null)", "if (event.ko)", "and none for a fight that goes on", T_ARENA),
    mut("s2-cue-too-many-notes", F_SOUNDS, "{ at: 0.4, semi: 16, len: 0.5 }),", "{ at: 0.4, semi: 16, len: 0.5 }, " + ", ".join(["{ at: 0.4, semi: 16, len: 0.5 }"] * 8) + "),", "drops no cue to the 12-note cap", T_ARENA),

    # ---- S2: the pad's word and the judge tables (audio/sites.ts; tests/sound-sites.test.ts) ----
    mut("pad-late-voiced", F_SITES, 'if (word.startsWith("Good ")) return "good";', 'if (word.startsWith("Good ")) return "good";\n  if (word.startsWith("Late")) return "miss";', "plays Perfect and Good for those words and nothing for Early, Late or no word", T_SITES),
    mut("pad-sulk-voiced", F_SITES, 'if (word.startsWith("Good ")) return "good";', 'if (word.startsWith("Good ")) return "good";\n  if (word.startsWith("Sulking")) return "miss";', "plays nothing for a sulk's line or any other sentence", T_SITES),
    mut("pad-no-tap-voiced", F_SITES, "if (word === null) return null;", 'if (word === null) return "miss";', "plays Perfect and Good for those words and nothing for Early, Late or no word", T_SITES),
    mut("pad-good-as-perfect", F_SITES, 'if (word.startsWith("Good ")) return "good";', 'if (word.startsWith("Good ")) return "perfect";', "plays Perfect and Good for those words", T_SITES),
    mut("rhythm-perfect-as-good", F_SITES, '{ perfect: "perfect", good: "good", stray: "miss", miss: "miss" }', '{ perfect: "good", good: "good", stray: "miss", miss: "miss" }', "turns each of Rhythm Grove's lines into its cue", T_SITES),
    mut("stack-wobble-as-topple", F_SITES, 'wobble: "miss", topple: "topple"', 'wobble: "topple", topple: "topple"', "turns each of Stack & Balance's lines into its cue", T_SITES),
    mut("stack-good-as-perfect", F_SITES, '{ perfect: "perfect", good: "good", wobble: "miss"', '{ perfect: "perfect", good: "perfect", wobble: "miss"', "turns each of Stack & Balance's lines into its cue", T_SITES),
    mut("band-swapped", F_SITES, '{ bronze: "band-bronze", silver: "band-silver", gold: "band-gold" }', '{ bronze: "band-gold", silver: "band-silver", gold: "band-bronze" }', "turns each band into its own phrase", T_SITES),

    # ---- S2: the Game's cues (ui/game.ts; tests/sound-s2-game.test.ts) ----
    mut("pad-unparried-perfect-guard-voiced", F_GAME, "const padCue = isAdultMode(this.save) ? timingCue(word) : null;", 'const padCue = isAdultMode(this.save) ? (timing === "perfect" ? "perfect" : timingCue(word)) : null;', "plays Perfect for a Perfect guard only when it parried a blow", T_S2),
    mut("pad-cue-in-kid", F_GAME, "const padCue = isAdultMode(this.save) ? timingCue(word) : null;", "const padCue = timingCue(word);", "plays no pad cue in an untimed Kid Mode fight", T_S2),
    mut("band-uncounted-voiced", F_GAME, 'if (!("burst" in result) && result.counted) cue(bandCue[result.band]);', 'if (!("burst" in result)) cue(bandCue[result.band]);', "plays nothing for a run with no catch", T_S2),
    # (a burst result has no `counted` and no `band`, so dropping only the `burst` test is equivalent: see the EQUIVALENT list. This one lets a burst through that test and reads its missing band.)
    mut("band-burst-voiced", F_GAME, 'if (!("burst" in result) && result.counted) cue(bandCue[result.band]);', 'if ("burst" in result || result.counted) cue(bandCue[(result as { band: never }).band]);', "the run of its burst ends with no phrase", T_S2),
    mut("band-twice", F_GAME, 'if (!("burst" in result) && result.counted) cue(bandCue[result.band]);', 'if (!("burst" in result) && result.counted) { cue(bandCue[result.band]); cue(bandCue[result.band]); }', "plays the band phrase of a counted run, once", T_S2),
    mut("offer-gate-off", F_GAME, 'if (dtMs <= soundTuning.awayMs && this.devSpeed === 1) cue("offer");', 'cue("offer");', "plays when the tick was 5,000 ms after the last", T_S2),
    mut("offer-gate-too-tight", F_GAME, "dtMs <= soundTuning.awayMs", "dtMs < soundTuning.awayMs", "plays when the tick was 5,000 ms after the last", T_S2),
    mut("offer-gate-too-loose", F_GAME, "dtMs <= soundTuning.awayMs", "dtMs <= soundTuning.awayMs + 1", "plays when the tick was 5,000 ms after the last", T_S2),
    mut("offer-dev-speed-voiced", F_GAME, "dtMs <= soundTuning.awayMs && this.devSpeed === 1", "dtMs <= soundTuning.awayMs", "nor at dev speed 10", T_S2),
    mut("offer-on-drop", F_GAME, "  dropInitiative(): void {\n", '  dropInitiative(): void {\n    cue("offer");\n', "plays nothing when an initiative is dropped", T_S2),
    mut("find-on-empty-rustle", F_GAME, 'if (r.found) cue("find");', 'cue("find");', "plays find for a rustle that found something", T_S2),
    mut("find-twice", F_GAME, 'this.reactTo(p, "hop", "sparkle");\n      cue("find");', 'this.reactTo(p, "hop", "sparkle");\n      cue("find");\n      cue("find");', "plays find for a sparkle and for a pickup, once", T_S2),
    mut("gift-silent", F_GAME, 'if (result !== "passed" || !c?.legacy) return result;\n    cue("gift");', 'if (result !== "passed" || !c?.legacy) return result;', "plays when a gift is passed on the card", T_S2),
    mut("tappable-bug-silent", F_GAME, 'cue("bug");\n      this.startBurst();', "this.startBurst();", "plays a bug's cue for a bug on the ground", T_S2),
    mut("coin-on-quiet-request", F_GAME, 'if (!this.quiet) cue("coin");', 'cue("coin");', "plays nothing for a request that time paid while the page was away", T_S2),
    mut("coin-dev-speed-voiced", F_GAME, "this.quiet = elapsed > soundTuning.awayMs || this.devSpeed > 1;", "this.quiet = elapsed > soundTuning.awayMs;", "plays nothing for a request paid in a step of a sped-up dev clock", T_S2),
    mut("s2-sink-throws-reaches-action", F_CUE, "  try {\n    sink(id, voice);\n  } catch {\n    // a sound that fails is silence, never an error in the game\n  }", "  sink(id, voice);", "gives the same saved game with the sink off, recording and throwing", T_S2),
    mut("coin-per-request", F_GAME, 'if (!this.quiet) cue("coin");', 'if (!this.quiet) for (let k = 0; k < done - this.seenDone; k++) cue("coin");', "plays one coin, not two, when one meal finishes two requests", T_S2),

    # ---- S2: the tunes and the numbers of the cues (data/sounds.ts; tests/sound-plan.test.ts) ----
    mut("crit-equals-hit", F_SOUNDS, 'crit: { wave: "square", peak: 0.2, ...tune(0.4, { at: 0, semi: 7, len: 0.06 }, { at: 0.06, semi: 12, len: 0.12 }) },', 'crit: { wave: "square", peak: 0.2, ...tune(0.4, { at: 0, semi: 0, len: 0.08, to: -5 }) },', "tells a crit from a hit", T_PLAN),
    mut("ouch-equals-hit", F_SOUNDS, 'ouch: { wave: "triangle", peak: 0.35, ...tune(0.4, { at: 0, semi: -8, len: 0.12, to: -12 }) },', 'ouch: { wave: "triangle", peak: 0.35, ...tune(0.4, { at: 0, semi: 0, len: 0.08, to: -5 }) },', "tells a crit from a hit", T_PLAN),
    mut("win-equals-lose", F_SOUNDS, "tune(1.2, { at: 0, semi: 0, len: 0.1 }, { at: 0.1, semi: 4, len: 0.1 }, { at: 0.2, semi: 7, len: 0.1 }, { at: 0.3, semi: 12, len: 0.1 }, { at: 0.4, semi: 16, len: 0.5 })", "tune(1.2, { at: 0, semi: 7, len: 0.3 }, { at: 0.35, semi: 4, len: 0.3 }, { at: 0.7, semi: -5, len: 0.6 })", "tells a crit from a hit", T_PLAN),
    mut("perfect-equals-good", F_SOUNDS, "perfect: { wave: \"sine\", peak: 0.28, ...tune(0.5, { at: 0, semi: 12, len: 0.08 }, { at: 0.07, semi: 19, len: 0.2 }) },", "perfect: { wave: \"sine\", peak: 0.28, ...tune(0.5, { at: 0, semi: 16, len: 0.14 }) },", "tells a crit from a hit", T_PLAN),
    mut("band-bronze-equals-gold", F_SOUNDS, '"band-bronze": { wave: "sine", peak: 0.25, ...tune(1.1, { at: 0.3, semi: 0, len: 0.15 }, { at: 0.45, semi: 4, len: 0.4 }) },', '"band-bronze": { wave: "sine", peak: 0.25, ...tune(1.1, { at: 0.3, semi: 0, len: 0.12 }, { at: 0.42, semi: 4, len: 0.12 }, { at: 0.54, semi: 7, len: 0.12 }, { at: 0.66, semi: 12, len: 0.7 }) },', "gives no two cues the same wave and the same pitches", T_PLAN),
    mut("level-up-equals-clean", F_SOUNDS, "{ at: 0.25, semi: 9, len: 0.1 }, { at: 0.33, semi: 12, len: 0.1 }, { at: 0.41, semi: 16, len: 0.1 }, { at: 0.49, semi: 19, len: 0.3 }", "{ at: 0.25, semi: 7, len: 0.1 }, { at: 0.33, semi: 9, len: 0.1 }, { at: 0.41, semi: 12, len: 0.1 }, { at: 0.49, semi: 16, len: 0.3 }", "gives no two cues the same wave and the same pitches", T_PLAN),
    mut("band-silver-equals-wake", F_SOUNDS, "{ at: 0.54, semi: 9, len: 0.4 }", "{ at: 0.54, semi: 7, len: 0.4 }", "gives no two cues the same wave and the same pitches", T_PLAN),
    mut("copy-recoil-drifts", F_SOUNDS, "staleSec: 0.25,", "staleSec: 0.3,", "copies the arena's burst time the art uses", T_PLAN),
    mut("s2-cue-off-scale", F_SOUNDS, 'hit: { wave: "square", peak: 0.2, ...tune(0.3, { at: 0, semi: 0, len: 0.08, to: -5 }) },', 'hit: { wave: "square", peak: 0.2, ...tune(0.3, { at: 0, semi: 1, len: 0.08, to: -5 }) },', "keeps every cue that is not free on the pentatonic scale, slides included", T_PLAN),
    mut("s2-peak-too-high", F_SOUNDS, 'hit: { wave: "square", peak: 0.2,', 'hit: { wave: "square", peak: 0.6,', "pins each of the 23 cues by its wave, peak, length limit and notes", T_PLAN),
    mut("s2-note-out-of-range", F_SOUNDS, "{ at: 0.1, semi: 21, len: 0.12 }", "{ at: 0.1, semi: 40, len: 0.12 }", "keeps every note of every cue between 110 and 2,800 Hz", T_PLAN),
    mut("s2-cue-voiced", F_SOUNDS, 'hit: { wave: "square", peak: 0.2,', 'hit: { wave: "square", peak: 0.2, voiced: true,', "makes none of them the creature's voice or a free note", T_PLAN),
    mut("s2-cue-free", F_SOUNDS, 'hit: { wave: "square", peak: 0.2,', 'hit: { wave: "square", peak: 0.2, free: true,', "makes none of them the creature's voice or a free note", T_PLAN),
    mut("s2-id-missing", F_SOUNDS, '  coin: { wave: "sine", peak: 0.25, ...tune(0.5, { at: 0, semi: 16, len: 0.06 }, { at: 0.07, semi: 21, len: 0.25 }) },\n', "", "holds the 42 cues (19 of the first slice and 23 of the second)", T_PLAN, also=(('  | "gift"\n  | "coin";', '  | "gift";'),)),
    mut("s2-cue-too-long", F_SOUNDS, 'sulk: { wave: "triangle", peak: 0.3, ...tune(0.6,', 'sulk: { wave: "triangle", peak: 0.3, ...tune(0.3,', "keeps each cue inside its length, with room for a fade", T_PLAN),
    mut("level-up-no-rest", F_SOUNDS, "{ at: 0.25, semi: 9, len: 0.1 }", "{ at: 0, semi: 9, len: 0.1 }", "rests 0.25 s before the first note of a new Bond level", T_PLAN),
    mut("band-no-rest", F_SOUNDS, "{ at: 0.3, semi: 0, len: 0.15 }", "{ at: 0, semi: 0, len: 0.15 }", "lets the three band phrases grow", T_PLAN),
]

# Mutants argued to change nothing a test can see. Each must leave the whole suite passing (`--equivalents`); the argument is in the comment.
EQUIVALENT = [
    # `ctx` and `master` are set together in unlock(), so a null `ctx` always comes with a null `master`: the guard on `master` alone keeps the engine silent before the first touch.
    mut("plays-before-unlock", F_ENGINE, "if (!ctx || !master || muted || env.hidden()) return false;", "if (!master || muted || env.hidden()) return false;", "(none)"),
    # A null context from `makeContext` would throw at `made.createGain()`, inside unlock()'s try, which sets both to null: the same silence, and the next touch tries again.
    mut("no-context-throws", F_ENGINE, "          if (!made) return;\n", "", "(none)"),
    # A `BurstResult` has no `counted` and no `band` (game/training.ts), so without the `burst` test the line reads `undefined` and plays nothing: the test is the type guard that narrows `result`.
    mut("band-burst-guard-removed", F_GAME, 'if (!("burst" in result) && result.counted) cue(bandCue[result.band]);', "if (result.counted) cue(bandCue[result.band]);", "(none)"),
]


def read(path):
    with open(path, encoding="utf-8", newline="") as f:
        return f.read()


def write(path, text):
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write(text)


def short(text, width):
    text = " ".join(str(text).split())
    return text if len(text) <= width else text[: width - 3] + "..."


def short_file(name):
    for marker in ("/tests/", "/src/"):
        if marker in name:
            return name[name.index(marker) + 1 :]
    return name


def top_ignore(directory, names):
    if os.path.abspath(directory) == REAL:
        return {n for n in names if n in ("node_modules", "dist", ".git")}
    return set()


def fresh_copy():
    if os.path.lexists(COPY):
        shutil.rmtree(COPY)  # COPY is a directory this script made with copytree; a symlink at that path would make rmtree raise, which stops the run before anything is broken
    shutil.copytree(REAL, COPY, ignore=top_ignore, symlinks=True)
    os.symlink(os.path.join(REAL, "node_modules"), os.path.join(COPY, "node_modules"))


def run_vitest(name, files):
    jpath = os.path.join(OUT, name + ".json")
    if os.path.exists(jpath):
        os.remove(jpath)
    with open(os.path.join(OUT, name + ".log"), "w", encoding="utf-8") as log:
        # its own process group, so a timeout or Ctrl-C kills vitest's node children too, not only the npx parent
        proc = subprocess.Popen(["npx", "vitest", "run", *files] + VITEST_ARGS + ["--outputFile=" + jpath], cwd=COPY, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
        try:
            rc = proc.wait(timeout=TIMEOUT_S)
        except BaseException:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            proc.wait()
            raise
    data = None
    if os.path.exists(jpath):
        with open(jpath, encoding="utf-8") as f:
            data = json.load(f)
    return rc, data


def failures(data):
    out = []
    for tr in data.get("testResults", []):
        got = False
        for a in tr.get("assertionResults", []):
            if a.get("status") == "failed":
                out.append((short_file(tr["name"]), a["fullName"]))
                got = True
        if tr.get("status") == "failed" and not got:
            out.append((short_file(tr["name"]), "<suite failed to load>"))
    return out


def verdict(m, rc, data):
    if data is None:
        return "ERROR", "no JSON report (exit %s)" % rc, []
    fails = failures(data)
    if rc not in (0, 1):
        return "ERROR", "vitest exit %s" % rc, fails
    if (rc == 1) != bool(fails):
        return "ERROR", "exit %s does not match %d failed tests" % (rc, len(fails)), fails
    want_file = m.get("expect_file", TEST_FILE)  # a mutant in a helper shared with startNewEgg is guarded by that test, in another file
    matched = [f for f in fails if f[0].endswith(want_file) and m["expect"] in f[1]]
    if matched:
        return "CAUGHT", "", fails
    if fails:
        return "CAUGHT-BY-OTHER", "named test did not fail", fails
    return "SURVIVED", "", fails


def occurrences(m):
    """How many times the first `old` occurs in the real file; a mutant with `also` replaces counts 0 if any of those does not occur exactly once."""
    text = read(os.path.join(REAL, m["file"]))
    if any(text.count(o) != 1 for o, _ in m["also"]):
        return 0
    return text.count(m["old"])


def row_title_ok(test_file, expect):
    """A title made from a table row, `it(`${name}: tail`)`: `expect` is "<row key>: <tail>". The row key must be a key of a table in the file and the first 40 characters of the tail must be in the file."""
    key, _, tail = expect.partition(": ")
    text = read(os.path.join(REAL, test_file))
    return ('"%s":' % key) in text and tail[:40] in text


def titles_of(test_file):
    """The titles of the `it(...)` tests in a test file (double-quoted, as this repo writes them)."""
    text = read(os.path.join(REAL, test_file))
    return re.findall(r'\bit\(\s*"((?:[^"\\]|\\.)*)"', text)


def do_list():
    bad = 0
    known = {f: titles_of(f) for f in TESTS}
    for m in MUTANTS if EQUIV_MODE else MUTANTS + EQUIVALENT:
        f = m.get("expect_file", TEST_FILE)
        if m["expect"] != "(none)" and not any(m["expect"] in t for t in known[f]) and not row_title_ok(f, m["expect"]):
            bad += 1
            print("NO TEST TITLE in %s contains the expect of %s: %s" % (f, m["id"], m["expect"]))
    print("%-32s %5s  %-22s %-22s %s" % ("id", "count", "file", "expect_file", "expect (title substring)"))
    rows = MUTANTS if EQUIV_MODE else MUTANTS + EQUIVALENT  # (the default list checks the EQUIVALENT texts too: they must occur once as well)
    for m in rows:
        n = occurrences(m)
        if n != 1:
            bad += 1
        print("%-32s %5d  %-22s %-22s %s" % (m["id"], n, m["file"], m.get("expect_file", TEST_FILE).split("/")[-1], m["expect"]))
    print("LIST total=%d bad=%d" % (len(rows), bad))
    return 0 if bad == 0 else 1


def do_run():
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(ORIG, exist_ok=True)
    if not os.path.isdir(os.path.join(REAL, "node_modules")):
        print("node_modules missing in the real repo; cannot run vitest")
        return 2
    fresh_copy()
    print("copy made: %s (node_modules symlinked to the real repo)" % COPY)

    # Baseline: no mutation, must pass.
    try:
        rc, data = run_vitest("baseline", BASELINE)
    except Exception as e:  # a hung or missing vitest is a stop (exit 2), not a traceback
        print("BASELINE FAILED to run: %r" % (e,))
        return 2
    if rc != 0 or data is None or data.get("numFailedTests") != 0 or data.get("numPassedTests", 0) == 0:
        print("BASELINE FAILED: exit %s, failed %s, passed %s (see %s)" % (rc, data and data.get("numFailedTests"), data and data.get("numPassedTests"), os.path.join(OUT, "baseline.log")))
        return 2
    print("BASELINE ok: exit 0, %d tests passed" % data["numPassedTests"])

    results = []
    fatal = None
    for m in MUTANTS:
        path = os.path.join(COPY, m["file"])
        orig = read(path)
        n = orig.count(m["old"])
        bad_also = [o for o, _ in m["also"] if orig.count(o) != 1]
        if n != 1 or bad_also:
            results.append((m, "ERROR", "old occurs %d times in the copy%s" % (n, (", and %d `also` text(s) do not occur exactly once" % len(bad_also)) if bad_also else ""), []))
            continue
        write(os.path.join(ORIG, m["file"].replace("/", "__")), orig)
        try:
            text = orig.replace(m["old"], m["new"], 1)
            for o, nw in m["also"]:
                if text.count(o) != 1:  # the earlier replaces moved or copied it
                    raise RuntimeError("an `also` old text does not occur exactly once after the earlier replaces")
                text = text.replace(o, nw, 1)
            write(path, text)
            rc, data = run_vitest(m["id"], BASELINE if EQUIV_MODE else [m.get("expect_file", TEST_FILE)])  # an EQUIVALENT mutant must leave every test of the baseline passing, the Kid ones too
            v, note, fails = verdict(m, rc, data)
        except Exception as e:  # a runner problem is an ERROR, the loop goes on
            v, note, fails = "ERROR", "runner exception: %r" % (e,), []
        finally:
            write(path, orig)
            if read(path) != orig:
                fatal = "restore failed for " + m["file"]
        results.append((m, v, note, fails))
        print("%-32s %s" % (m["id"], v), flush=True)
        if fatal:
            break
    if fatal:
        print("FATAL:", fatal)
        return 2

    # The copy must match the real tree again.
    same = True
    for sub in ("src", "tests"):
        d = subprocess.run(["diff", "-r", os.path.join(REAL, sub), os.path.join(COPY, sub)], capture_output=True, text=True)
        if d.returncode != 0:
            same = False
            print("DIFF in %s (rc %d):\n%s" % (sub, d.returncode, d.stdout[:2000] + d.stderr[:500]))
    print("COPY CHECK: src and tests %s the real repo" % ("identical to" if same else "DIFFER from"))

    print()
    print("%-32s %-17s %-55s %s" % ("id", "verdict", "expect (title substring)", "failed titles (shortened)"))
    counts = {"CAUGHT": 0, "CAUGHT-BY-OTHER": 0, "SURVIVED": 0, "ERROR": 0}
    for m, v, note, fails in results:
        counts[v] += 1
        shown = [short(t, 70) for _, t in fails[:2]]
        if len(fails) > 2:
            shown.append("(+%d more)" % (len(fails) - 2))
        extra = (" [" + note + "]") if note else ""
        print("%-32s %-17s %-55s %s%s" % (m["id"], v, short(m["expect"], 55), " | ".join(shown), extra))
    print()
    print("SUMMARY caught=%d other=%d survived=%d error=%d of %d" % (counts["CAUGHT"], counts["CAUGHT-BY-OTHER"], counts["SURVIVED"], counts["ERROR"], len(MUTANTS)))
    if not same:
        return 2
    if EQUIV_MODE:
        return 0 if counts["SURVIVED"] == len(MUTANTS) else 1
    return 0 if counts["CAUGHT"] == len(MUTANTS) else 1


def main():
    global EQUIV_MODE
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--list", action="store_true", help="check the occurrences and print the mutants; run no tests")
    ap.add_argument("--equivalents", action="store_true", help="run the EQUIVALENT mutants instead: each must leave every test passing (SURVIVED), else the argument for leaving it out is wrong")
    ap.add_argument("--only", help="run only these mutants (comma separated ids), after the same baseline; the summary counts only them (an unknown or empty id stops the run, exit 2)")
    args = ap.parse_args()
    if args.equivalents:
        EQUIV_MODE = True
        MUTANTS[:] = EQUIVALENT
    if args.only is not None:
        ids = [i.strip() for i in args.only.split(",")]
        known = {m["id"] for m in MUTANTS}
        bad = [i for i in ids if i not in known]  # (an empty id is never known)
        if bad:
            print("unknown or empty mutant id: %s" % bad)
            return 2
        MUTANTS[:] = [m for m in MUTANTS if m["id"] in ids]
    if args.list:
        return do_list()
    return do_run()


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda signum, frame: sys.exit(143))  # SystemExit runs the restore in each `finally`
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("interrupted: the copy's current file was restored in its finally")
        sys.exit(130)
