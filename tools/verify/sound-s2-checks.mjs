// Browser checks for the sound pass S2 (docs/adult-sound-plan.md section 16): the arena, the three training games and the Adult Mode extras. sound-browser.mjs runs them with its own
// (it imports S2_META and s2Checks from here; the runner, the windows and the report are its). The arena and training checks run on a paused fake clock (openGame's `paused`) with the probe in
// "render" mode: its clock is set from the page's clock before every 8 ms step, so a cue's first note says when the app called it, to within one step. The extras and quiet-s2 checks run in
// real mode with the clock running, as the first slice's checks do. Nothing is read from the game's own audio code:
// the cues of a fight come from sound-arena-expect.json (written by gen-saves-sound.ts from the fight's own events and the numbers of art/arena.ts), the pad's cue from the word on the screen.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SAVES, ScriptError, advance, creaturePoint, cuesHeard, expectEq, frames, jump, press as touch } from "./sound-lib.mjs";
import { CUE_IDS, SIGNATURE, STARTS, VOICED, describe, wrongCue } from "./sound-expect.mjs";

const FIRST_NOTE_SEC = 0.01; // the engine starts a cue this long after the call (data/sounds.ts firstNoteSec, written out)
const RING_MS = 900; // the pad's ring meets its circle this long after the pad opens (data/combat.ts timed.ringMs)
const CLOSE_MS = 1100; // and the pad closes by itself (ring + the Good window 160 + the grace 40)
const ROUND_MS = 3200; // a round plays back in under 3 s
const NOTE_CLEAR_MS = 6500; // a note stays over the room 6 s (game.ts NOTE_MS)
const EARLY_SLACK = 0.03; // a cue is never called before its moment; the probe's stamp may be one 8 ms step behind, so a stamp this much early is the limit (a margin of 22 ms)
const LATE_SLACK = 0.1; // and the first frame after the moment is at most one frame (17 ms) and one step later: 100 ms leaves a margin of 75 ms

const ONE = [[390, 844, 1]];
const BOTH = ["kid", "adult"];
export const S2_META = {
  arena: { sizes: ONE, modes: BOTH },
  "arena-pad": { sizes: ONE, modes: ["adult"] },
  "arena-hide": { sizes: ONE, modes: ["adult"] },
  "arena-resize": { sizes: ONE, modes: ["adult"] },
  "adult-off": { sizes: ONE, modes: ["adult"] },
  "train-bug": { sizes: ONE, modes: ["adult"] },
  "train-result": { sizes: ONE, modes: ["adult"] },
  "train-rhythm": { sizes: ONE, modes: ["adult"] },
  "train-stack": { sizes: ONE, modes: ["adult"] },
  extras: { sizes: ONE, modes: BOTH },
  "extras-init": { sizes: ONE, modes: ["adult"] },
  "quiet-s2": { sizes: ONE, modes: ["adult"] },
};

// ---------- the page's clock and fingers ----------

// The page's clock in seconds, and the probe's clock set to it (so a cue called now is stamped now).
const stamp = (g) => g.page.evaluate(() => (window.__renderClock = performance.now() / 1000));
// Moves the paused clock `ms` in steps (8 ms by default), the probe's clock set before each step.
async function run(g, ms, step = 8) {
  for (let left = ms; left > 0; left -= step) {
    await stamp(g);
    await g.page.clock.runFor(Math.min(step, left));
  }
  await stamp(g);
}

// Runs in the page: where the middle of the first element that matches is, after scrolling it into the middle of the window; null when there is none. `text` picks the first match whose own
// text starts with it (a label or a button without an aria-label).
function boxOf({ selector, text }) {
  const all = [...document.querySelectorAll(selector)];
  const el = text === undefined ? all[0] : all.find((e) => e.textContent.trim().startsWith(text));
  if (!el) return null;
  el.scrollIntoView({ block: "center", behavior: "instant" });
  const r = el.getBoundingClientRect();
  return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
}
// A real mouse click in the middle of the element (the locator's own click waits for animation frames, which a paused clock never runs).
async function tapSel(g, selector, text) {
  const b = await g.page.evaluate(boxOf, { selector, text });
  if (!b) throw new Error(`nothing on the screen matches ${selector}${text === undefined ? "" : ` "${text}"`}`);
  await g.page.mouse.click(b.x, b.y);
  await g.page.waitForTimeout(20);
}
const press = async (g, selector) => {
  const b = await g.page.evaluate(boxOf, { selector });
  if (!b) throw new Error(`nothing on the screen matches ${selector}`);
  await g.page.mouse.move(b.x, b.y);
  await g.page.mouse.down(); // the pad takes its tap at pointer down
  await g.page.mouse.up();
  await g.page.waitForTimeout(20);
};
const hideTab = (g, hidden) =>
  g.page.evaluate((h) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
const readText = (g, selector) => g.page.evaluate((sel) => document.querySelector(sel)?.textContent.replace(/\s+/g, " ").trim() ?? null, selector);

// ---------- what was heard ----------

// The notes of cue `id` (a voiced cue at `stage`: the checks use adult creatures).
const namesOf = (id, stage) => (VOICED[id] ? VOICED[id][stage] : SIGNATURE[id].notes);
// A group of notes (what one synchronous run of the app scheduled) cut into the cues it holds, longest signature first: a pet and the level-up it earns come in one group. A piece that matches
// no cue is one cue called "unknown(...)".
function splitCues(notes, stage = "adult") {
  const out = [];
  for (let i = 0; i < notes.length; ) {
    const fits = CUE_IDS.filter((id) => i + namesOf(id, stage).length <= notes.length && wrongCue(notes.slice(i, i + namesOf(id, stage).length), SIGNATURE[id].wave, namesOf(id, stage)) === null);
    fits.sort((a, b) => namesOf(b, stage).length - namesOf(a, stage).length);
    if (fits.length === 0) {
      out.push({ id: `unknown(${describe(notes.slice(i))})`, notes: notes.slice(i) });
      break;
    }
    const n = namesOf(fits[0], stage).length;
    out.push({ id: fits[0], notes: notes.slice(i, i + n) });
    i += n;
  }
  return out;
}
// Every cue heard so far: its id and the clock second it was called at (the first note's start less the engine's 10 ms and the cue's own rest).
async function heard(g) {
  const cues = [];
  for (const notes of await cuesHeard(g)) {
    for (const { id, notes: own } of splitCues(notes)) cues.push({ id, at: own[0].start - FIRST_NOTE_SEC - (STARTS[id] ? STARTS[id][0] : 0) });
  }
  return cues;
}
const idsOf = (cues) => cues.map((c) => c.id);

// A round's cues against what it must sound: `wanted` is [{ id, at }] with `at` seconds after the round began (`t0`, the page's clock then). Order and number are exact; each time is
// between its moment less EARLY_SLACK and its moment plus `late` (LATE_SLACK; a round found again after a stall may be as late as the 0.25 s a moment is kept for, data/sounds.ts staleSec).
function expectRound(cues, t0, wanted, what, late = LATE_SLACK) {
  expectEq(idsOf(cues), wanted.map((w) => w.id), `${what}: the cues`);
  cues.forEach((c, i) => {
    const rel = c.at - t0;
    if (rel < wanted[i].at - EARLY_SLACK || rel > wanted[i].at + late) {
      throw new Error(`${what}: ${c.id} was called ${rel.toFixed(3)} s into the round, its moment is ${wanted[i].at} s (it may be ${EARLY_SLACK} s early or ${late} s late)`);
    }
  });
}

// ---------- the fights ----------

function expectedFights() {
  const file = join(SAVES, "sound-arena-expect.json");
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    throw new ScriptError(`cannot read ${file}: ${err.message}`);
  }
}

// Opens a fight scenario on the paused clock and starts the fight with two real clicks (the Arena tab, then Fight). The `hop` of the start is the only cue heard.
async function startFight(open, scenario) {
  const g = await open(scenario, { sound: "render", still: true, paused: true });
  await tapSel(g, 'button[aria-label="Arena"]');
  await run(g, 200);
  const before = await cueCount(g);
  const t0 = await stamp(g);
  await tapSel(g, 'button[aria-label="Fight a wild creature"]');
  await run(g, 200);
  const first = (await heard(g)).slice(before);
  expectRound(first, t0, [{ id: "hop", at: 0 }], "the start of the fight");
  return g;
}

const BUTTON = { attack: "Attack", guard: "Guard", special: "Special" };
// Plays one round with real clicks and returns { cues, t0 }: the cues heard in it and the page's clock when it began. Adult Mode (`adult`): the action opens the pad, and a tap `offset` ms after the
// ring meets the circle (null: no tap, the pad closes by itself) begins the round. Kid Mode: the action begins it at once. `until` is the ms the round gets before it is read.
async function playRound(g, { choice, offset }, adult, { until = ROUND_MS, during = null } = {}) {
  const before = await cueCount(g);
  const opened = await stamp(g);
  await tapSel(g, `button[aria-label="${BUTTON[choice]}"]`);
  let t0 = opened;
  if (adult) {
    await run(g, 24);
    if ((await g.page.evaluate(() => document.querySelector(".timing-pad") !== null)) === false) throw new Error(`no timing pad after a click on ${BUTTON[choice]}`);
    if (offset === null) {
      await run(g, CLOSE_MS + 40 - 24, 20); // the pad closes by itself and the round plays as Normal
      t0 = opened + CLOSE_MS / 1000;
    } else {
      await run(g, RING_MS + offset - 24, 20);
      t0 = await stamp(g);
      await press(g, ".timing-pad");
    }
  }
  let spent = 0;
  if (during) spent = await during(t0);
  await run(g, until - spent);
  return { cues: (await heard(g)).slice(before), t0 };
}

// ---------- the training games ----------

// The cue each judge of the two graded games must give (docs/adult-sound-plan.md 16.5 edges 10 and 11), written out here: the judge itself is read from the screen (`data-judge`).
const RHYTHM_CUE = { perfect: "perfect", good: "good", stray: "miss", miss: "miss" };
const STACK_CUE = { perfect: "perfect", good: "good", wobble: "miss", topple: "topple" };
const BAND_CUE = { Bronze: "band-bronze", Silver: "band-silver", Gold: "band-gold" };

// The Arena tab, the Train button, the game's button on the start card and Go: the run is on the screen.
async function startTrain(g, name) {
  await tapSel(g, 'button[aria-label="Arena"]');
  await run(g, 200);
  await tapSel(g, 'button[aria-label^="Train"]');
  await run(g, 100);
  await tapSel(g, ".train-picker button", name);
  await run(g, 50);
  await tapSel(g, "section.panel .btn.wide");
  await run(g, 60);
  if (!(await g.page.evaluate(() => document.querySelector(".train-field") !== null))) throw new Error(`no field on the screen after Go for ${name}`);
}

// Runs in the page: the bugs on the field (where, which kind) and the field's own box.
function bugsNow() {
  const f = document.querySelector(".train-field").getBoundingClientRect();
  return {
    field: { l: f.left, t: f.top, r: f.right, b: f.bottom },
    bugs: [...document.querySelectorAll(".bug")].map((el) => {
      const r = el.getBoundingClientRect();
      return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2, l: r.left, t: r.top, r: r.right, b: r.bottom, kind: el.getAttribute("data-kind") };
    }),
  };
}
const click = async (g, x, y) => {
  await g.page.mouse.click(x, y);
  await g.page.waitForTimeout(15);
};
const cueCount = async (g) => (await heard(g)).length; // cues, not note groups: the checks index heard() with it
const bandOfCard = (g) => g.page.evaluate(() => /^(Bronze|Silver|Gold)/.exec(document.querySelector(".train-lines li")?.textContent ?? "")?.[1] ?? null);

// After the run: the result card says a band, and exactly one phrase for it sounded after the run's own last cue.
async function expectBandPhrase(g, before, what) {
  await run(g, 1500, 50);
  const band = await bandOfCard(g);
  if (band === null) throw new Error(`${what}: no result card with a band line after the run`);
  const after = (await heard(g)).slice(before);
  const phrases = after.filter((c) => c.id.startsWith("band-"));
  expectEq(phrases.map((c) => c.id), [BAND_CUE[band]], `${what}: the band phrases after a run the card calls ${band}`);
  return { band, after };
}

// ---------- the extras (real mode, the clock running as in the first slice's checks) ----------

// The first touch: a key press makes the engine's context, and the check waits until it runs.
async function gesture(g) {
  await g.page.keyboard.press("Shift");
  for (let waited = 0; waited < 3000; waited += 50) {
    if ((await g.page.evaluate(() => window.__sound.contexts[0]?.state ?? null)) === "running") return;
    await g.page.waitForTimeout(50);
  }
  throw new Error("the audio context did not run after a key press");
}
// Every cue heard so far, as ids (the creatures here are adults).
const idsNow = async (g) => (await heard(g)).map((c) => c.id);
const since = async (g, n) => (await idsNow(g)).slice(n);

// Runs in the page: what the canvas says about an offer: its kind and where its bubble is in the window (data-initiative, data-bubble: x, y, width, height from the canvas's top left).
function offerNow() {
  const canvas = document.querySelector("canvas.room");
  canvas.scrollIntoView({ block: "center", behavior: "instant" });
  const r = canvas.getBoundingClientRect();
  const raw = canvas.getAttribute("data-bubble");
  const [x, y, w, h] = raw === null ? [0, 0, 0, 0] : raw.split(",").map(Number);
  return { kind: canvas.getAttribute("data-initiative"), at: raw === null ? null : [r.left + x + w / 2, r.top + y + h / 2], label: canvas.getAttribute("aria-label") };
}
// Game seconds until an offer shows (the first comes 60 to 90 s after the start: data/initiatives.ts delayMs), one second at a time as the game's own tick goes.
async function untilOffer(g, limit = 100) {
  for (let s = 0; s < limit; s++) {
    await advance(g, 1);
    const o = await g.page.evaluate(offerNow);
    if (o.kind !== null) return { ...o, seconds: s + 1 };
  }
  throw new Error(`no offer on the canvas in ${limit} game seconds`);
}

export const s2Checks = {
  // Edges 1 to 5, 8 and the fight's `hop` (plan 16.5): a whole fight in each mode, round by round, the cues and their times against what sound-arena-expect.json says that fight's own events
  // are (Kid Mode's fight has no pad; the Adult fight taps Perfect, Good and Early and a Perfect guard that parries). The last round ends with the end phrase.
  arena: async (open, env) => {
    const adult = env.mode === "adult";
    const plan = expectedFights()[env.mode];
    const g = await startFight(open, "fight");
    let sounded = 0;
    for (const [i, round] of plan.rounds.entries()) {
      const { cues, t0 } = await playRound(g, round, adult);
      expectRound(cues, t0, round.cues, `round ${i + 1} (${round.choice}${round.offset === null ? "" : `, tap at ${round.offset} ms`})`);
      sounded += cues.length;
    }
    await run(g, 1000);
    expectEq((await heard(g)).length, 1 + sounded, "the cues heard in the whole fight (the hop of its start and each round's)");
    return `${plan.rounds.length} rounds, ${sounded} cues, each at its moment: ${[...new Set(plan.rounds.flatMap((r) => r.cues.map((c) => c.id)))].join(" ")}`;
  },

  // Edge 7: the pad's cue is the word's twin. Every grade and action: the word on the screen after the round decides (Perfect or Good, then the cue; Early, Late, no tap, a Perfect guard that parried
  // nothing: none). The long fight goes on as long as the check wants.
  "arena-pad": async (open) => {
    const g = await startFight(open, "fight-long");
    const rounds = [
      { choice: "attack", offset: 0 },
      { choice: "attack", offset: 120 },
      { choice: "attack", offset: -200 },
      { choice: "attack", offset: 180 },
      { choice: "attack", offset: null },
    ];
    const seen = new Map(); // word (or "") -> number of rounds
    const check = async (round, wantedWord) => {
      const intent = await readText(g, ".arena-move"); // what the wild creature will do (read before the pad opens)
      const { cues } = await playRound(g, round, true, { until: 1500 });
      const word = await readText(g, ".reason");
      const padIds = idsOf(cues).filter((id) => id === "perfect" || id === "good");
      const wanted = word === null ? [] : word.startsWith("Perfect ") ? ["perfect"] : word.startsWith("Good ") ? ["good"] : [];
      expectEq(padIds, wanted, `the pad's cue for ${round.choice} at ${round.offset} (the screen said ${JSON.stringify(word)}, the wild creature was about to ${intent})`);
      if (wantedWord !== undefined) expectEq(word, wantedWord, `the word for ${round.choice} at ${round.offset}`);
      seen.set(word ?? "", (seen.get(word ?? "") ?? 0) + 1);
      await run(g, NOTE_CLEAR_MS - 1500, 500); // the note goes away before the next round
      return { word, intent, padIds };
    };
    await check(rounds[0], "Perfect attack");
    await check(rounds[1], "Good attack");
    await check(rounds[2], "Early");
    await check(rounds[3], "Late");
    await check(rounds[4], null);
    // a Perfect guard: with the wild creature's attack it parries (the word, the cue); without it, nothing is said and nothing sounds
    const guards = { parried: 0, wasted: 0 };
    for (let i = 0; i < 12 && (guards.parried === 0 || guards.wasted === 0); i++) {
      const r = await check({ choice: "guard", offset: 0 });
      if (r.word === "Perfect guard") guards.parried++;
      else if (r.word === null) guards.wasted++;
      else throw new Error(`a Perfect guard said ${JSON.stringify(r.word)}`);
    }
    if (guards.parried === 0 || guards.wasted === 0) throw new Error(`in 12 guards the wild creature's move gave ${guards.parried} parried and ${guards.wasted} wasted Perfect guards: the check needs both`);
    const meter = await readText(g, ".arena-nums");
    if (!/Special 3\/3/.test(meter ?? "")) throw new Error(`the Special meter should be full after the guards, the screen says ${JSON.stringify(meter)}`);
    await check({ choice: "special", offset: 0 }, "Perfect special");
    await check({ choice: "guard", offset: 120 }, "Good guard");
    return `${[...seen].map(([w, n]) => `${w || "(no word)"} x${n}`).join(", ")}: the cue follows the word every time`;
  },

  // Edge 6: a page that was hidden through a round and comes back: only moments at most 0.25 s old sound, the rest of the round sounds at its time. Round 4 of the Adult fight is hit 0.2,
  // special 0.5, ouch 0.7 (no pad cue: an Early tap); the page is hidden 0.1 s in and back at 0.6 s, so the hit is 0.4 s old and the special 0.1 s old.
  "arena-hide": async (open) => {
    const plan = expectedFights().adult.rounds;
    const g = await startFight(open, "fight");
    for (const round of plan.slice(0, 3)) await playRound(g, round, true, { until: ROUND_MS });
    const round = plan[3];
    expectEq(round.cues.map((c) => c.id), ["hit", "special", "ouch"], "the fourth round of the Adult fight (a change of the fight needs this check rewritten)");
    const { cues, t0 } = await playRound(g, round, true, {
      until: ROUND_MS,
      during: async () => {
        await run(g, 100);
        await hideTab(g, true); // no frames while a page is hidden: the clock jumps and the first frame after the return finds the round 0.6 s old
        await hideTab(g, false);
        await g.page.evaluate(() => (window.__renderClock = performance.now() / 1000 + 0.5)); // the first frame runs inside the jump: its cue is stamped with the time the jump ends
        await g.page.clock.fastForward(500);
        await run(g, 40);
        return 640; // ms since the round began
      },
    });
    expectRound(cues, t0, round.cues.filter((c) => c.id !== "hit"), "the round that came back (the hit was 0.4 s old and is skipped; the special and the ouch sound)", 0.25 + 0.03);
    return "back after 0.6 s: the 0.4 s old hit was skipped, the special (0.1 s old) and the ouch (at its own time) sounded";
  },

  // Edge 23: a window that turns in the middle of a round: the last handled time lives in a ref, so a blow that already sounded is not heard again. Round 3 is good 0, hit 0.2, ouch 0.7:
  // the window turns 0.3 s in (the hit was 0.1 s old, inside the 0.25 s a restart from the beginning would replay).
  "arena-resize": async (open) => {
    const plan = expectedFights().adult.rounds;
    const g = await startFight(open, "fight");
    for (const round of plan.slice(0, 2)) await playRound(g, round, true, { until: ROUND_MS });
    const round = plan[2];
    expectEq(round.cues.map((c) => c.id), ["good", "hit", "ouch"], "the third round of the Adult fight (a change of the fight needs this check rewritten)");
    const { cues, t0 } = await playRound(g, round, true, {
      until: ROUND_MS,
      during: async () => {
        await run(g, 300);
        const size = g.page.viewportSize();
        await g.page.setViewportSize({ width: size.height, height: size.width }); // the phone turned on its side
        await run(g, 100);
        return 400; // ms since the round began
      },
    });
    expectRound(cues, t0, round.cues, "the round across a turn of the window");
    return "turned 0.3 s into the round: good, hit and ouch each sounded once";
  },

  // Edge 24: Adult Mode switched off in the middle of a timed fight (Settings opens over the picture; the fight keeps its pad): the pad's cue is silent, the blows' cues are not.
  "adult-off": async (open) => {
    const plan = expectedFights().adult.rounds;
    const g = await startFight(open, "fight");
    await playRound(g, plan[0], true, { until: ROUND_MS });
    await tapSel(g, 'button[aria-label="Settings"]');
    await run(g, 200);
    await tapSel(g, "label.check", "Adult Mode");
    await run(g, 100);
    expectEq(await g.page.evaluate(() => [...document.querySelectorAll("label.check")].find((l) => l.textContent.trim().startsWith("Adult Mode"))?.querySelector("input")?.checked), false, "the Adult Mode checkbox after the click");
    await tapSel(g, "section.panel button", "Close");
    await run(g, 200);
    const round = plan[1];
    expectEq(idsOf(round.cues).includes("perfect"), true, "the second round of the Adult fight sounds a Perfect with Adult Mode on");
    const { cues, t0 } = await playRound(g, round, true, { until: ROUND_MS });
    expectRound(cues, t0, round.cues.filter((c) => c.id !== "perfect" && c.id !== "good"), "the round after Adult Mode went off (the same blows, no pad cue)");
    return `with Adult Mode off the round sounded ${idsOf(cues).join(", ")} and no pad cue (with it on: ${idsOf(round.cues).join(", ")})`;
  },

  // Edge 9: Bug Catch. A catch sounds `bug` (`bug-gold` for a golden one, by the kind the screen shows), a tap on the empty field `miss`, a second press on a bug already taken nothing, a press on
  // the Paused card (it covers the whole field, so no tap reaches the field while paused) nothing. The kind comes from the screen (data-kind); what makes a bug golden is the game tests' business.
  "train-bug": async (open) => {
    const g = await open("stage-adult", { sound: "render", still: true, paused: true });
    await startTrain(g, "Bug Catch");
    let normal = 0;
    let golden = 0;
    let missed = false;
    let doubled = false;
    for (let t = 0; t < 70_000 && (normal < 3 || golden < 1); t += 100) {
      await run(g, 100, 50);
      const { field, bugs } = await g.page.evaluate(bugsNow);
      if (bugs.length === 0) continue;
      const bug = bugs[0];
      const before = await cueCount(g);
      if (!doubled && bug.kind !== "golden") {
        doubled = true; // two fingers on the same bug in one frame: the second press finds it already taken (the screen draws again after both)
        await g.page.evaluate(() => {
          const el = document.querySelector(".bug");
          for (let i = 0; i < 2; i++) el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
        });
        expectEq(idsOf((await heard(g)).slice(before)), ["bug"], "the cues for two presses on one bug in the same frame (one catch)");
        normal++;
        continue;
      }
      await click(g, bug.x, bug.y);
      const got = (await heard(g)).slice(before);
      expectEq(idsOf(got), [bug.kind === "golden" ? "bug-gold" : "bug"], `the cue for a ${bug.kind} bug`);
      if (bug.kind === "golden") golden++;
      else normal++;
      if (!missed) {
        const free = [[field.l + 6, field.t + 6], [field.r - 6, field.t + 6], [field.l + 6, field.b - 6], [field.r - 6, field.b - 6]].find(([x, y]) => bugs.every((b) => x < b.l - 4 || x > b.r + 4 || y < b.t - 4 || y > b.b + 4));
        if (free) {
          missed = true;
          const m = await cueCount(g);
          await click(g, free[0], free[1]);
          expectEq(idsOf((await heard(g)).slice(m)), ["miss"], "the cue for a tap on the empty field");
        }
      }
    }
    if (normal < 3 || golden < 1 || !missed) throw new Error(`the run gave ${normal} plain and ${golden} golden catches and ${missed ? "a" : "no"} free spot for a miss: the check needs 3, 1 and a miss`);
    // paused: the Paused card over the field takes the press and goes on, and no cue sounds (a press on the running field afterwards is not tried)
    await tapSel(g, ".train-buttons .btn");
    await run(g, 200);
    const frozen = await cueCount(g);
    const f = await g.page.evaluate(bugsNow);
    const spot = [f.field.l + 6, f.field.t + 6];
    await click(g, spot[0], spot[1]);
    expectEq(await cueCount(g), frozen, "cues for a press on the Paused card");
    expectEq(await g.page.evaluate(() => document.querySelector(".train-paused") === null), true, "the Paused card after that press (it should have gone on)");
    return `${normal} plain and ${golden} golden catches, a miss on the empty field, two presses on one bug in a frame (one cue) and a press on the Paused card (none): each as the screen's kind says`;
  },

  // Edge 12: the result phrase. A whole Bug Catch run (the first bug on the field is pressed every 250 ms, at least ten catches); then the card's band decides which phrase, and it sounds once,
  // after the run's last cue.
  "train-result": async (open) => {
    const g = await open("stage-adult", { sound: "render", still: true, paused: true });
    await startTrain(g, "Bug Catch");
    let catches = 0;
    let before = 0; // the cues heard before the step that ended the run
    for (let t = 0; t < 90_000; t += 250) {
      before = (await heard(g)).length;
      await run(g, 250, 50);
      if (await g.page.evaluate(() => document.querySelector(".train-lines") !== null)) break;
      const { bugs } = await g.page.evaluate(bugsNow);
      if (bugs[0]) {
        await click(g, bugs[0].x, bugs[0].y);
        catches++;
      }
    }
    if (catches < 10) throw new Error(`only ${catches} catches in the run: the check proves little`);
    const { band } = await expectBandPhrase(g, before, "the Bug Catch run");
    // Done puts the card away and says nothing more
    const n = (await heard(g)).length;
    await tapSel(g, "section.panel .btn.wide");
    await run(g, 1500, 50);
    expectEq((await heard(g)).length, n, "cues after Done");
    return `${catches} catches, the card said ${band}: one ${BAND_CUE[band]}, nothing after Done (the phrase's 0.3 s rest is the cue's own data: render-metrics and tests/sound-plan.test.ts pin it)`;
  },

  // Edge 10: Rhythm Grove. Notes are tapped on the line (Perfect), a little late (Good), never (a miss) and in the gaps between notes (a stray); every time a cue sounds it is the one the judge on the
  // screen asks for, once; Pause and Resume say nothing; the run's end brings the card's band phrase. The judge is read from the screen: what earns a Perfect or a Good is pinned by tests/rhythm.test.ts.
  "train-rhythm": async (open) => {
    const g = await open("stage-adult", { sound: "render", still: true, paused: true });
    await startTrain(g, "Rhythm Grove");
    const seen = new Map();
    let judged = 0;
    let last = await cueCount(g);
    // The line over the track as the player reads it: a new line comes with its cue in the same frame, so a line that changed while no cue came is a silent judge.
    const lineKey = () => g.page.evaluate(() => {
      const el = document.querySelector(".rhythm-said");
      return el ? `${el.dataset.judge ?? ""}|${el.dataset.delta ?? ""}|${el.textContent}` : "";
    });
    let lastLine = await lineKey();
    const tap = async () => {
      await press(g, ".rhythm-pad");
    };
    const after = async (why) => {
      const now = await cueCount(g);
      if (now === last) return false;
      lastLine = await lineKey();
      const judge = await g.page.evaluate(() => document.querySelector(".rhythm-said")?.dataset.judge ?? null);
      const got = (await heard(g)).slice(last);
      expectEq(idsOf(got), [RHYTHM_CUE[judge]], `the cue ${why} (the line over the track says "${judge}")`);
      seen.set(judge, (seen.get(judge) ?? 0) + 1);
      if (judge !== "stray") judged++; // a note left the track: judged by a tap or gone by
      last = now;
      return true;
    };
    let paused = false;
    for (let t = 0; t < 120_000; t += 16) {
      await run(g, 16, 16);
      if (await g.page.evaluate(() => document.querySelector(".train-lines") !== null)) break;
      const view = await g.page.evaluate(() => {
        const track = document.querySelector(".rhythm-track");
        const line = document.querySelector(".rhythm-line");
        if (!track || !line) return null;
        const y = line.getBoundingClientRect().top + line.getBoundingClientRect().height / 2;
        return { y, h: track.clientHeight, notes: [...document.querySelectorAll("[data-note]")].map((n) => n.getBoundingClientRect().top + n.getBoundingClientRect().height / 2) };
      });
      if (!view) continue;
      const pxPerMs = (0.74 * view.h) / 1600; // the line is 74 percent down and a note takes 1600 ms to get there: a way to aim the taps, not an expectation
      const dts = view.notes.map((ny) => (view.y - ny) / pxPerMs).sort((a, b) => Math.abs(a) - Math.abs(b)); // ms until each note's time (negative: it has gone by)
      if (await after("heard in the run")) continue; // a miss or a judged tap that sounded by itself
      expectEq(await lineKey(), lastLine, "the line over the track after a tap or a note that went by with no cue (a judge that sounded nothing)");
      const near = dts[0];
      const pick = judged % 4; // the notes in turn: on the line (Perfect), 110 ms late (Good), not tapped (a miss), on the line; one tap in the middle of a gap (a stray)
      if (near !== undefined && pick !== 2 && ((pick !== 1 && near <= 4 && near > -60) || (pick === 1 && near <= -110 && near > -150))) {
        await tap();
        await after("for a tap on a note");
      } else if (judged >= 1 && !seen.has("stray") && (near === undefined || near >= 250)) {
        await tap(); // the land song's notes are at most 625 ms apart, so the nearest note is at most 312 ms away: 250 ms or more is a tap with no note within the 160 ms window
        await after("for a tap with no note near");
      }
      if (!paused && judged >= 5 && (seen.get("perfect") ?? 0) > 0 && (seen.get("good") ?? 0) > 0 && (seen.get("miss") ?? 0) > 0 && seen.has("stray")) {
        paused = true;
        const n = await cueCount(g);
        await tapSel(g, ".train-buttons .btn"); // Pause
        await run(g, 300, 50);
        await tapSel(g, ".train-paused"); // Resume
        await run(g, 100, 50);
        expectEq((await cueCount(g)) - n, 0, "cues for Pause and Resume (a redraw must not play the line again)");
        last = await cueCount(g);
      }
    }
    if (!paused) throw new Error("the run ended before Pause and Resume were pressed: the check needs one Pause and one Resume");
    for (const j of ["perfect", "good", "stray", "miss"]) if (!seen.has(j)) throw new Error(`the run never showed a "${j}" judge (saw ${[...seen].map(([k, v]) => `${k} x${v}`).join(", ") || "none"}): the check needs all four`);
    const { band } = await expectBandPhrase(g, last, "the Rhythm Grove run");
    return `${[...seen].map(([k, v]) => `${k} x${v}`).join(", ")}: each cue the judge's; Pause and Resume silent; the card said ${band} and ${BAND_CUE[band]} sounded once`;
  },

  // Edge 11: Stack & Balance. A drop at the base's middle (Perfect), off to one side (Good), at the far end (the first bad drop is forgiven: a wobble) and again (the stack falls); each cue is the one the
  // judge on the screen asks for; a press before the next block has come says nothing; the fall is followed by the card's band phrase. The judge is read from the screen: what earns a Perfect or
  // a Good is pinned by tests/stack.test.ts.
  "train-stack": async (open) => {
    const g = await open("stage-adult", { sound: "render", still: true, paused: true });
    await startTrain(g, "Stack & Balance");
    const seen = [];
    let last = await cueCount(g);
    const dx = () =>
      g.page.evaluate(() => {
        const mover = document.querySelector(".stack-mover");
        const top = document.querySelector(".stack-block");
        const field = document.querySelector(".train-field");
        if (!mover || !top || getComputedStyle(mover).visibility === "hidden") return null;
        const m = mover.getBoundingClientRect();
        const b = top.getBoundingClientRect();
        return ((m.left + m.right) / 2 - (b.left + b.right) / 2) / (field.getBoundingClientRect().width / 1000); // field units
      });
    // wait until the mover is `want` units (in size, not side) from the top block, then drop
    const dropAt = async (want, tol, label) => {
      for (let t = 0; t < 30_000; t += 8) {
        await run(g, 8, 8);
        const d = await dx();
        if (d !== null && (want === Infinity ? Math.abs(d) >= 320 : Math.abs(Math.abs(d) - want) <= tol)) {
          await press(g, ".stack-pad");
          const judge = await g.page.evaluate(() => document.querySelector(".stack-said")?.dataset.judge ?? null);
          const got = (await heard(g)).slice(last);
          expectEq(idsOf(got), [STACK_CUE[judge]], `the cue for the ${label} drop (the line over the field says "${judge}")`);
          seen.push(judge);
          last = await cueCount(g);
          return judge;
        }
      }
      throw new Error(`the mover was never ${want} units from the top block in 30 s (${label})`);
    };
    await dropAt(0, 6, "Perfect");
    const gap = await cueCount(g);
    await press(g, ".stack-pad"); // the next block has not come: a press places nothing
    expectEq((await cueCount(g)) - gap, 0, "cues for a press before the next block has come");
    await dropAt(90, 8, "Good");
    await dropAt(Infinity, 0, "first bad");
    const before = last;
    await dropAt(Infinity, 0, "second bad");
    for (const j of ["perfect", "good", "wobble", "topple"]) if (!seen.includes(j)) throw new Error(`the four drops showed ${seen.join(", ")}: the check needs all four judges, missing "${j}"`);
    const { band } = await expectBandPhrase(g, before + 1, "the Stack & Balance run");
    return `${seen.join(", ")}: each cue the judge's; the early press silent; the card said ${band} and ${BAND_CUE[band]} sounded once after the fall`;
  },

  // Edges 13, 15 and 16, the sites in the screens: a pet and a tickle that earn a new Bond level (a `level-up` after the cue that earned it; none in Kid Mode, whatever the save holds), a Buy that
  // goes through (`coin`) and one that is refused (nothing), and the start of a job (`hop`, in both modes: the habitat is a Kid screen).
  extras: async (open, env) => {
    const adult = env.mode === "adult";
    const notes = [];
    {
      const g = await open("bond-pet", { still: true });
      await gesture(g);
      await touch(g, await creaturePoint(g), 2200); // pets at 450, 1,250 and 2,050 ms: the first takes the Bond to 300 XP, level 2
      await frames(g, 600);
      expectEq(await idsNow(g), adult ? ["pet", "level-up", "pet", "pet"] : ["pet", "pet", "pet"], "a held pet one XP short of a Bond level");
      notes.push(adult ? "a pet that levels up: pet, level-up (once), pet, pet" : "Kid Mode: three pets, no level-up");
    }
    {
      const g = await open("bond-tickle", { still: true });
      await gesture(g);
      await frames(g, 1300);
      const at = await creaturePoint(g);
      for (let i = 0; i < 3; i++) {
        await touch(g, at);
        await frames(g, 100);
      }
      await frames(g, 600);
      expectEq(await idsNow(g), adult ? ["poke", "poke", "tickle", "level-up"] : ["poke", "poke", "tickle"], "three quick taps three XP short of a Bond level");
      notes.push(adult ? "a tickle that levels up: poke, poke, tickle, level-up" : "Kid Mode: poke, poke, tickle, no level-up");
    }
    if (adult) {
      const g = await open("shop", { still: true });
      await gesture(g);
      await g.page.getByRole("button", { name: "Shop", exact: true }).click({ timeout: 5000 });
      await g.page.locator('section.panel[aria-label="Shop"]').waitFor({ state: "visible", timeout: 5000 });
      await frames(g, 100);
      await g.page.getByRole("button", { name: "Buy Wallpaper: Meadow", exact: true }).click({ timeout: 5000 });
      await frames(g, 300);
      expectEq(await idsNow(g), ["coin"], "a purchase that goes through");
      await g.page.getByRole("button", { name: "Buy Wallpaper: Dusk", exact: true }).click({ timeout: 5000, force: true }); // (no Stone: aria-disabled, the click still lands)
      await frames(g, 300);
      expectEq(await idsNow(g), ["coin"], "the cues after a purchase that was refused");
      notes.push("a Buy: coin; a refused Buy: nothing more");
    }
    {
      const g = await open("stage-adult", { still: true });
      await gesture(g);
      await g.page.getByRole("button", { name: "Habitat", exact: true }).click({ timeout: 5000 });
      await frames(g, 200);
      const spot = g.page.getByRole("button", { name: "Bug meadow", exact: true });
      await spot.click({ timeout: 5000 });
      await frames(g, 200);
      if (adult) {
        expectEq(await idsNow(g), [], "the cues after the first tap on a spot (it only opens the card)");
        await spot.click({ timeout: 5000 }); // the second tap on the same spot sends
        await frames(g, 300);
      }
      expectEq(await idsNow(g), ["hop"], "the cues after a job was sent");
      notes.push("a job sent: hop");
    }
    return notes.join("; ");
  },

  // Edges 13 to 15: the initiatives. The first offer (a gift: the draws are all 0.99) is announced by `offer` once as it shows; a tap on it plays `gift`. A ball (a draw of 0.1) one toss short of a
  // Bond level: `offer`, then `hop` and `level-up`. A craving for meat (0.5385, 0.375) answered by feeding it, eight XP short of a level: `offer`, then `eat` and `level-up`.
  "extras-init": async (open) => {
    const notes = [];
    const offered = async (g, kind, label) => {
      await gesture(g);
      const o = await untilOffer(g);
      expectEq(o.kind, kind, `the kind of the first offer (${label})`);
      await frames(g, 300);
      expectEq(await idsNow(g), ["offer"], `the cues when the ${kind} offer showed (${label})`);
      return o;
    };
    {
      const g = await open("stage-adult", { draws: [] });
      const o = await offered(g, "gift", "all draws 0.99");
      await touch(g, o.at);
      await frames(g, 600);
      expectEq(await idsNow(g), ["offer", "gift"], "the cues after the gift was taken");
      notes.push(`gift offer at ${o.seconds} s: offer, then gift`);
    }
    {
      const g = await open("bond-play", { draws: [0.1, 0] });
      const o = await offered(g, "play", "a draw of 0.1");
      await touch(g, o.at);
      await frames(g, 800);
      expectEq(await idsNow(g), ["offer", "hop", "level-up"], "the cues after the ball was tossed (a toss earns 2 XP, 298 to 300)");
      notes.push(`ball offer at ${o.seconds} s: offer, then hop and level-up`);
    }
    {
      const g = await open("bond-craving", { draws: [0.5385, 0.375, 0] });
      const o = await offered(g, "craving", "draws 0.5385 and 0.375");
      const food = /wants ([a-z ]+)\./.exec(o.label ?? "")?.[1];
      if (!food) throw new Error(`the picture's name does not say what the creature wants: ${o.label}`);
      await g.page.getByRole("group", { name: "Care", exact: true }).getByRole("button", { name: /^Feed/ }).click({ timeout: 5000 });
      await g.page.getByRole("group", { name: "Choose food", exact: true }).getByRole("button", { name: new RegExp(`^${food}$`, "i") }).click({ timeout: 5000 });
      await frames(g, 800);
      expectEq(await idsNow(g), ["offer", "eat", "level-up"], `the cues after a meal of ${food} for a craving of ${food} (8 XP, 292 to 300)`);
      notes.push(`craving offer (${food}) at ${o.seconds} s: offer, then eat and level-up`);
    }
    return notes.join("; ");
  },

  // Edge 14: an offer made in a tick that came after the page was away (6 s since the last tick: over the 5 s of data/sounds.ts awayMs) is made silently; the same offer in the game's own seconds
  // announces itself (extras-init). One such tick adds at most 2 s to the initiative clock (data/initiatives.ts clockCapMs), and the first offer is 60 to 90 s in, so the gaps repeat until it shows.
  "quiet-s2": async (open) => {
    const g = await open("stage-adult", { draws: [] });
    await gesture(g);
    let ticks = 0;
    let offer = null;
    for (; ticks < 60 && offer === null; ticks++) {
      await jump(g, 6000);
      const o = await g.page.evaluate(offerNow);
      if (o.kind !== null) offer = o;
    }
    if (offer === null) throw new Error("no offer in 60 away ticks (proof that something happened is missing)");
    await frames(g, 600);
    expectEq(offer.kind, "gift", "the kind of the offer made in an away tick");
    expectEq(await idsNow(g), [], "the cues for an offer made in a tick that came after a 6 s gap");
    return `an offer made after ${ticks} away ticks showed (a gift) and sounded nothing`;
  },
};
