// Browser checks for the sound pass S1 (docs/adult-sound-plan.md sections 5 and 8) and, from sound-s2-checks.mjs, S2 (section 16). The built game runs in Chromium on a fake clock with sound-probe.js in front of Web Audio, and the
// checks drive it with real mouse clicks and key presses: which cue each site plays (the notes the app really scheduled), silence where a sound must not play (muted, hidden, catch-up,
// away, dev speed, asleep), the Settings switch and its flag, the dev list, the length, peak and clicks of every cue (rendered offline), and a game with no working Web Audio.
//
// Run: node sound-browser.mjs --base http://127.0.0.1:4190 [--only id1,id2] [--sizes 320x568@1,360x640@2] [--modes kid,adult]
// Exit: 0 when no check failed and at least one ran; 1 when any FAIL; 2 when the script broke (a requested --only id ran zero times, an unknown id, a bad flag, or a crash outside a check).
// A check that throws or times out prints a FAIL line, never a crash, with one exception: a ScriptError (a saved game that cannot be read: gen-saves-sound.sh was not run) leaves the run an
// error. Each check says which windows and modes it runs in (META). What the checks expect is written out in sound-expect.mjs (pitches, note counts, waves, lengths, times), not read from the
// game. It cannot say how a cue sounds, and headless Chromium plays to no speaker: loudness on a phone, the iOS ringer switch and other browsers are "not tried" (plan section 8).
import {
  READY, ScriptError, advance, cueButton, cueButtons, cuesHeard, creaturePoint, devPanel, expectEq, frames, heardCount, jump, loadChromium, oneLine, openDev, openGame, openSettings, press, readSave,
  settingsPanel, withTimeout,
} from "./sound-lib.mjs";
import { S2_META, s2Checks } from "./sound-s2-checks.mjs";
import { CUE_IDS, MASTER_GAIN, MAX_SECONDS, SAMPLE_RATE, SIGNATURE, STAGES, STARTS, VOICED, describe, stepBound, wrongCue } from "./sound-expect.mjs";

const chromium = loadChromium();
const CHECK_TIMEOUT_MS = 240_000;
const SLOT = 6; // seconds each cue gets in an offline render (sound-sheet.mjs has the same)
const FIRST_NOTE_SEC = 0.01; // the engine starts a cue this long after the call (tuning firstNoteSec: a written-out copy, so a change to it fails the timing check)

const ONE = [[390, 844, 1]];
const PHONES = [[320, 568, 1], [320, 568, 2], [360, 640, 1], [360, 640, 2], [390, 844, 1], [390, 844, 2]];
const SIDEWAYS = [[740, 360, 2], [844, 390, 2]];
const ALL = [...PHONES, ...SIDEWAYS];
const BOTH = ["kid", "adult"];
const META = {
  unlock: { sizes: ONE, modes: BOTH },
  touch: { sizes: ONE, modes: BOTH },
  "touch-asleep": { sizes: ONE, modes: BOTH },
  "care-eat-clean-cure": { sizes: ONE, modes: BOTH },
  "care-refuse": { sizes: ONE, modes: BOTH },
  "care-hop-lights": { sizes: ONE, modes: BOTH },
  scenes: { sizes: ONE, modes: BOTH },
  calls: { sizes: ONE, modes: BOTH },
  "time-cues": { sizes: ONE, modes: BOTH },
  quiet: { sizes: ONE, modes: BOTH },
  hide: { sizes: ONE, modes: ["adult"] },
  mute: { sizes: ONE, modes: BOTH },
  "settings-fit": { sizes: ALL, modes: BOTH },
  "dev-list": { sizes: ONE, modes: BOTH },
  "render-metrics": { sizes: ONE, modes: ["adult"] },
  "safe-load": { sizes: ONE, modes: BOTH },
  ...S2_META, // the second slice's checks (sound-s2-checks.mjs)
};
const ALL_IDS = Object.keys(META);

// The words the plan fixes (the Settings fieldset, edge 17), written out here and never read from the game.
const SOUND_LABEL = "Sound effects";
const SOUND_HINT = "Short bleeps for taps, meals, calls and bedtime. Nothing in the game needs sound. It is saved on this device only.";
const DEV_HINT = "Sound effects are off in Settings, so these stay silent."; // the line the dev list shows while sound is off (src/ui/DevPanel.tsx)
const WALK_BUDGET_MS = 1400; // a sleeping creature walks 20 game pixels a second from the page's first frame, and the page's clock runs on in real time: past this the touch of touch-asleep may be off the creature
const FLAG = "broodkeep-sound"; // the localStorage key of the mute switch, and the value "off" (plan section 2.2)

// ---------- small helpers ----------

// One cue's notes against the plan: the wave and the pitches of `id` (a voiced cue at `stage`).
function expectCue(notes, id, stage, what) {
  const names = VOICED[id] ? VOICED[id][stage] : SIGNATURE[id].notes;
  const bad = wrongCue(notes, SIGNATURE[id].wave, names);
  if (bad) throw new Error(`${what}: ${bad}`);
}

// The cues heard since `from` are exactly `wanted` ([id] or [id, stage]), in order.
function expectHeard(heard, wanted, what) {
  const got = heard.map(describe);
  if (heard.length !== wanted.length) throw new Error(`${what}: ${heard.length} cue(s) heard (${got.join(" | ") || "none"}), wanted ${wanted.length} (${wanted.map((w) => w[0]).join(", ")})`);
  heard.forEach((notes, i) => expectCue(notes, wanted[i][0], wanted[i][1] ?? "young", `${what}, cue ${i + 1} (${wanted[i][0]})`));
}
const since = async (g, n) => (await cuesHeard(g)).slice(n);
// The second slice's `offer` (A5 D6): an Adult Mode creature is offered something 60 to 90 s into a long wait, and the first slice's scenes and bedtime checks wait that long. They were written
// before the cue existed and are about their own cues, so these two leave the offers out; extras-init and quiet-s2 (sound-s2-checks.mjs) are about the offers.
const isOffer = (notes) => wrongCue(notes, SIGNATURE.offer.wave, SIGNATURE.offer.notes) === null;
const cuesNoOffers = async (g) => (await cuesHeard(g)).filter((notes) => !isOffer(notes));
const countNoOffers = async (g) => (await cuesNoOffers(g)).length;

const ctxState = (page) => page.evaluate(() => (window.__sound.contexts[0] ? window.__sound.contexts[0].state : null));
async function waitState(page, want, ms = 3000) {
  let state = await ctxState(page);
  for (let waited = 0; state !== want && waited < ms; waited += 50) {
    await page.waitForTimeout(50);
    state = await ctxState(page);
  }
  return state;
}

// The first touch: a key press does nothing in the game, and wakes the sound (the engine makes its context on the first touch or key).
async function gesture(g) {
  await g.page.keyboard.press("Shift");
  expectEq(await waitState(g.page, "running"), "running", "the context after a key press");
}

// Lets the game's save timer fire, then reads the saved game until two reads 250 ms apart agree.
async function savedGame(g) {
  await g.page.clock.runFor(1000);
  let before = JSON.stringify(await g.page.evaluate(readSave));
  for (let i = 0; i < 8; i++) {
    await g.page.waitForTimeout(250);
    const now = JSON.stringify(await g.page.evaluate(readSave));
    if (now === before) return JSON.parse(now);
    before = now;
  }
  throw new Error("the saved game kept changing for two seconds");
}

const care = (page, name) => page.getByRole("group", { name: "Care", exact: true }).getByRole("button", { name });
const hideTab = (page, hidden) =>
  page.evaluate((h) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
const soundLabel = (page) => settingsPanel(page).locator("label.check", { hasText: SOUND_LABEL });
const localFlag = (page) => page.evaluate((k) => localStorage.getItem(k), FLAG);

// Plays `ids` one by one from the dev list in a render-mode page: each cue gets its own slot of the one offline buffer, and the earlier ones are released first (a real context would have
// finished them), so the engine's cap of twelve notes never drops a cue. Returns the notes of each cue, in slot-relative seconds.
async function playAll(g, ids, whenOpen = async () => undefined) {
  await openDev(g);
  await whenOpen();
  for (let k = 0; k < ids.length; k++) {
    await g.page.evaluate((t) => (window.__renderClock = t), k * SLOT);
    await cueButton(g.page, ids[k]).click({ timeout: 5000 });
    await g.page.waitForTimeout(40);
  }
  const heard = await cuesHeard(g);
  if (heard.length !== ids.length) throw new Error(`${ids.length} dev buttons were clicked and ${heard.length} cues played (${heard.map(describe).join(" | ")})`);
  return heard.map((notes, k) => notes.map((n) => ({ ...n, start: n.start - k * SLOT, end: n.end - k * SLOT, stop: n.stop - k * SLOT })));
}

// Runs in the page: what overflows a window of width W in the open panel's Sound fieldset (the box of each element, and each line of text by a Range).
function fitProblems(W) {
  const problems = [];
  const doc = document.documentElement;
  if (doc.scrollWidth > W) problems.push(`page scrollWidth ${doc.scrollWidth} > ${W}`);
  const dialog = document.querySelector('section.panel[role="dialog"]');
  if (!dialog) return ["no dialog"];
  for (const el of dialog.querySelectorAll("*")) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.right > W + 0.5) problems.push(`${el.tagName.toLowerCase()}.${el.getAttribute("class") ?? ""} ends at ${Math.round(r.right)}`);
  }
  const roots = [...dialog.querySelectorAll("fieldset")].filter((f) => f.querySelector("legend")?.textContent.trim() === "Sound");
  if (roots.length !== 1) problems.push(`${roots.length} Sound fieldsets`);
  for (const root of roots) {
    for (const el of [root, ...root.querySelectorAll("*")]) {
      if (![...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim() !== "")) continue;
      const box = el.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      for (const r of range.getClientRects()) {
        if (r.width === 0) continue;
        if (r.left < box.left - 0.5 || r.right > box.right + 0.5 || r.right > W + 0.5) {
          problems.push(`${el.tagName.toLowerCase()} "${el.textContent.trim().slice(0, 30)}" line ends at ${Math.round(r.right)} in a box ending at ${Math.round(box.right)}`);
        }
      }
    }
  }
  return problems.slice(0, 6);
}

// Runs in the page: the Sound fieldset's words and the label's size.
function soundFacts() {
  const dialog = document.querySelector('section.panel[role="dialog"]');
  const fs = [...dialog.querySelectorAll("fieldset")].filter((f) => f.querySelector("legend")?.textContent.trim() === "Sound");
  if (fs.length !== 1) return { fieldsets: fs.length };
  const label = fs[0].querySelector("label.check");
  const box = label.getBoundingClientRect();
  const norm = (s) => s.replace(/\s+/g, " ").trim();
  return {
    fieldsets: 1,
    legend: norm(fs[0].querySelector("legend").textContent),
    label: norm(label.textContent),
    hint: norm(fs[0].querySelector("p.hint")?.textContent ?? ""),
    checkboxes: fs[0].querySelectorAll('input[type="checkbox"]').length,
    height: box.height,
    width: box.width,
  };
}

// ---------- the checks: each returns a detail string, or throws ----------

const checks = {
  ...s2Checks, // the second slice's checks (sound-s2-checks.mjs)
  // Edges 1 and 2: no context before a touch, one after it, and it runs.
  unlock: async (open) => {
    const g = await open("stage-young", { still: true });
    await advance(g, 3);
    expectEq(await g.page.evaluate(() => window.__sound.contexts.length), 0, "audio contexts made before any touch");
    expectEq(await heardCount(g), 0, "cues scheduled before any touch");
    const at = await creaturePoint(g);
    await press(g, at);
    expectEq(await g.page.evaluate(() => window.__sound.contexts.length), 1, "audio contexts after the first touch");
    expectEq(await waitState(g.page, "running"), "running", "the context after the first touch");
    const n = await heardCount(g); // (the very first cue may be dropped while the context starts: accepted, plan section 4)
    await frames(g, 300);
    await press(g, at);
    expectHeard(await since(g, n), [["poke", "young"]], "a tap once the context runs");
    expectEq(await g.page.evaluate(() => window.__sound.contexts.length), 1, "audio contexts after the second touch");
    const k = await open("stage-young", { still: true });
    expectEq(await k.page.evaluate(() => window.__sound.contexts.length), 0, "audio contexts before a key press");
    await gesture(k); // (a key press alone: the context is made and runs)
    expectEq(await k.page.evaluate(() => window.__sound.contexts.length), 1, "audio contexts after a key press");
    return "no context before a touch, one running context after it, and the next tap plays; a key press alone makes one too";
  },

  // Edges 12 (no), 16, 20, 22: a tap, three quick taps and a held pet at every stage, in both modes.
  touch: async (open) => {
    const seen = [];
    for (const stage of STAGES) {
      const g = await open(`stage-${stage}`, { still: true });
      const at = await creaturePoint(g);
      await press(g, at);
      await waitState(g.page, "running");
      await frames(g, 1300); // the quick-tap window of that first tap runs out
      let n = await heardCount(g);
      await press(g, at);
      expectHeard(await since(g, n), [["poke", stage]], `one tap at ${stage}`);
      await frames(g, 1300);
      n = await heardCount(g);
      for (let i = 0; i < 3; i++) {
        await press(g, at);
        await frames(g, 100);
      }
      expectHeard(await since(g, n), [["poke", stage], ["poke", stage], ["tickle", stage]], `three quick taps at ${stage}`);
      await frames(g, 1300);
      n = await heardCount(g);
      await press(g, at, 2200); // pets at 450, 1,250 and 2,050 ms
      expectHeard(await since(g, n), [["pet", stage], ["pet", stage], ["pet", stage]], `a held pet at ${stage}`);
      n = await heardCount(g);
      await frames(g, 3000);
      expectEq(await heardCount(g), n, `cues after the hold ended at ${stage}`);
      seen.push(`${stage} ${describe((await cuesHeard(g))[n - 1])}`);
    }
    return `poke, tickle (3 taps) and pet (3 pets, none after the hold) at each stage: ${seen.join("; ")}`;
  },

  // Edge 13: nothing shows, nothing sounds. A tap and a hold on a creature that sleeps play nothing. A sleeping creature walks to its bed (20 game pixels a second, from the living room's
  // middle: tools/verify/home-browser.mjs "home-asleep"), so each touch is made on a fresh page right after the first touch, while it still stands where an awake creature stands. The picture's
  // words say it is asleep in the living room, and the same touch on an awake creature is the control: it must play.
  "touch-asleep": async (open) => {
    const touches = [
      ["a tap", 60, [["poke", "young"]]],
      ["a 2.2 s hold", 2200, [["pet", "young"], ["pet", "young"], ["pet", "young"]]],
    ];
    const ages = [];
    for (const [what, ms, wanted] of touches) {
      const awake = await open("stage-young", { still: true });
      await gesture(awake);
      await press(awake, await creaturePoint(awake), ms);
      await frames(awake, 1000);
      expectHeard(await cuesHeard(awake), wanted, `${what} on the awake creature (the control)`);
      const g = await open("asleep", { still: true });
      await gesture(g);
      const words = await g.page.locator("canvas.room").getAttribute("aria-label");
      if (!/ is asleep\. In the living room\.$/.test(words ?? "")) throw new Error(`the picture says "${words}", wanted the creature asleep in the living room, under the touch`);
      const age = await g.page.evaluate(() => performance.now());
      if (age > WALK_BUDGET_MS) throw new Error(`the page is ${Math.round(age)} ms old at ${what}, over the ${WALK_BUDGET_MS} ms a creature walking at 20 px a second needs to stay under the touch: the run is too slow for this check`);
      ages.push(Math.round(age));
      await press(g, await creaturePoint(g), ms);
      await frames(g, 1000);
      expectEq(await heardCount(g), 0, `cues for ${what} on a sleeping creature`);
    }
    return `no cue for a tap and a 2.2 s hold on a creature asleep in the living room (the touches came ${ages.join(" and ")} ms into the page, limit ${WALK_BUDGET_MS}), where the same touches on an awake creature play a poke and three pets`;
  },

  // Edge 14 and the care sites: a meal, a cleaning and the medicine, each plays its cue once.
  "care-eat-clean-cure": async (open) => {
    let g = await open("stage-young", { still: true });
    await gesture(g);
    await care(g.page, /^Feed/).click({ timeout: 5000 });
    await g.page.getByRole("group", { name: "Choose food", exact: true }).getByRole("button", { name: "Pellets", exact: true }).click({ timeout: 5000 });
    await frames(g, 300);
    expectHeard(await cuesHeard(g), [["eat"]], "a meal of pellets");
    g = await open("dirty-sick", { still: true });
    await gesture(g);
    await care(g.page, /^Clean up/).click({ timeout: 5000 });
    await frames(g, 300);
    await care(g.page, /medicine/i).click({ timeout: 5000 });
    await frames(g, 300);
    expectHeard(await cuesHeard(g), [["clean"], ["cure"]], "cleaning, then medicine");
    return "eat (5 notes), clean (4) and cure (3) once each";
  },

  // The refusals: a full creature will not eat, a well one takes no medicine, one that is not tired will not nap. Each plays the refusal once.
  "care-refuse": async (open) => {
    const g = await open("stage-full", { still: true });
    await gesture(g);
    // (Adult Mode marks a button that will refuse as aria-disabled and still answers a click with the shake, so the clicks are forced past the tool's enabled check: a real mouse click still lands)
    await care(g.page, /^Feed/).click({ timeout: 5000, force: true });
    const tray = g.page.getByRole("group", { name: "Choose food", exact: true });
    if (await tray.count()) await tray.getByRole("button", { name: "Pellets", exact: true }).click({ timeout: 5000 }); // (Kid Mode opens the tray, Adult Mode says no at the button)
    await frames(g, 150);
    await care(g.page, /medicine/i).click({ timeout: 5000, force: true });
    await frames(g, 150);
    await care(g.page, /^(Lights off|Nap)$/).click({ timeout: 5000, force: true });
    await frames(g, 150);
    expectHeard(await cuesHeard(g), [["refuse"], ["refuse"], ["refuse"]], "a full creature refusing food, medicine and the lights");
    return "three refusals, three refuse cues (food, medicine, lights)";
  },

  // The creature taken to a field (the hop), and the lights: the lullaby when it falls asleep, the chime when it is woken (both come from the clock, not the button).
  "care-hop-lights": async (open) => {
    let g = await open("stage-young", { still: true });
    await gesture(g);
    await care(g.page, /^Go/).click({ timeout: 5000 });
    const places = g.page.getByRole("group", { name: "Where to go", exact: true }).getByRole("button");
    const labels = await places.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? e.textContent));
    const field = labels.findIndex((l) => !/locked|home/i.test(l));
    if (field < 0) throw new Error(`no open field to go to (${labels.join(", ")})`);
    await places.nth(field).click({ timeout: 5000 });
    await frames(g, 200);
    expectHeard(await cuesHeard(g), [["hop"]], `going to ${labels[field]}`);
    g = await open("tired", { still: true });
    await gesture(g);
    await care(g.page, /^(Lights off|Nap)$/).click({ timeout: 5000 });
    await frames(g, 200);
    expectHeard(await cuesHeard(g), [["lights-out"]], "the lights off for a tired creature");
    await care(g.page, /^(Lights off|Wake)$/).click({ timeout: 5000 });
    await frames(g, 200);
    expectHeard(await cuesHeard(g), [["lights-out"], ["wake"]], "the lights off, then on");
    return "hop to a field, lights-out when it naps, wake when it is woken";
  },

  // Edge 12: an egg tap that does not hatch, and the one that does (a knock, then the hatch cue once the picture starts its scene), and a growing up.
  scenes: async (open) => {
    let g = await open("egg-fresh", { still: true });
    const at = await creaturePoint(g);
    await press(g, at);
    await waitState(g.page, "running");
    await frames(g, 300);
    let n = await countNoOffers(g);
    await press(g, at);
    expectHeard((await cuesNoOffers(g)).slice(n), [["egg-tap"]], "a tap that does not hatch the egg");
    await frames(g, 3000);
    expectEq(((await cuesNoOffers(g)).slice(n)).length, 1, "cues after an egg tap that does not hatch");
    g = await open("egg-ready", { still: true });
    await gesture(g);
    await press(g, await creaturePoint(g));
    await frames(g, 4000);
    expectHeard(await cuesNoOffers(g), [["egg-tap"], ["hatch"]], "the tap that hatches the egg");
    await frames(g, 5000);
    expectEq(await countNoOffers(g), 2, "cues after the hatch scene ended (the hatch plays once)");
    g = await open("evolve-soon", { still: true });
    await gesture(g);
    await advance(g, 200); // the stage ends in three game minutes
    await frames(g, 1000);
    expectHeard(await cuesNoOffers(g), [["evolve"]], "a young growing up");
    await frames(g, 6000);
    expectEq(await countNoOffers(g), 1, "cues after the evolve scene ended (the evolve plays once)");
    return "egg-tap alone, egg-tap then hatch (once), evolve (once)";
  },

  // Edges 8 and 11: each call plays its own tune once, when it starts, and does not repeat while it lasts.
  calls: async (open) => {
    const seen = [];
    for (const kind of ["hungry", "dirty", "sad", "sick", "sleepy"]) {
      const g = await open(`call-${kind}`, { still: true });
      await gesture(g);
      expectEq(await heardCount(g), 0, `cues before the ${kind} call`);
      await advance(g, 30);
      expectEq(await heardCount(g), 0, `cues 30 s in, before the first game minute is over and the ${kind} call has started`);
      await advance(g, 40);
      expectHeard(await cuesHeard(g), [[`call-${kind}`]], `the ${kind} call`);
      await advance(g, 120);
      expectEq(await heardCount(g), 1, `cues two minutes into the ${kind} call (it does not repeat)`);
      seen.push(`${kind} ${describe((await cuesHeard(g))[0])}`);
    }
    return seen.join("; ");
  },

  // The clock's own cues: it falls asleep at bedtime, wakes in the morning, and dies.
  "time-cues": async (open) => {
    let g = await open("bedtime-soon", { still: true });
    await gesture(g);
    await advance(g, 80);
    expectEq(await countNoOffers(g), 0, "cues at 19:59:20, before bedtime");
    await advance(g, 70);
    expectHeard(await cuesNoOffers(g), [["lights-out"]], "bedtime");
    g = await open("wake-soon", { still: true });
    await gesture(g);
    await advance(g, 80);
    expectEq(await countNoOffers(g), 0, "cues at 06:59:20, before the morning");
    await advance(g, 70);
    expectHeard(await cuesNoOffers(g), [["wake"]], "morning");
    g = await open("dying", { still: true });
    await gesture(g);
    await advance(g, 90);
    expectHeard(await cuesNoOffers(g), [["died"]], "a death");
    const saved = await savedGame(g);
    expectEq(saved.phase, "dead", "the saved game's phase after the death cue");
    return "lights-out at 20:00, wake at 07:00, died once";
  },

  // Edges 8 and 9: time the player did not watch plays nothing. A dev skip of an hour (the game clock jumps; there is no context at load, so the catch-up of a closed game cannot be heard here: the unit
  // tests hold that rule), a tick after the page was away (the game clock moved only a minute), a sped-up clock, a hidden page.
  quiet: async (open) => {
    let g = await open("call-hungry", { still: true });
    await gesture(g);
    await openDev(g);
    await devPanel(g.page).getByRole("group", { name: "Skip ahead", exact: true }).getByRole("button", { name: "+1h", exact: true }).click({ timeout: 5000 });
    await devPanel(g.page).getByRole("button", { name: "Close", exact: true }).click({ timeout: 5000 });
    await frames(g, 300);
    expectEq((await savedGame(g)).creature.call, "hungry", "the call raised in the skipped hour (proof that something happened)");
    expectEq(await heardCount(g), 0, "cues for a call raised in a skipped hour");

    g = await open("call-hungry", { still: true });
    await gesture(g);
    await jump(g, 90_000); // one tick, 90 s later: the game clock moves one minute and the call starts in it
    expectEq((await savedGame(g)).creature.call, "hungry", "the call raised in the away minute (proof that something happened)");
    await advance(g, 120);
    expectEq(await heardCount(g), 0, "cues for a call raised while the page was away, now or afterwards");

    g = await open("call-hungry", { still: true });
    await gesture(g);
    await openDev(g);
    await devPanel(g.page).getByRole("button", { name: "100x", exact: true }).click({ timeout: 5000 });
    await devPanel(g.page).getByRole("button", { name: "Close", exact: true }).click({ timeout: 5000 });
    await advance(g, 5);
    expectEq((await savedGame(g)).creature.call, "hungry", "the call raised at 100x (proof that something happened)");
    expectEq(await heardCount(g), 0, "cues at 100x");

    g = await open("call-hungry", { still: true });
    await gesture(g);
    await hideTab(g.page, true);
    expectEq(await waitState(g.page, "suspended"), "suspended", "the context while the page is hidden");
    await advance(g, 70);
    await hideTab(g.page, false);
    expectEq(await waitState(g.page, "running"), "running", "the context after the page is shown again");
    await advance(g, 10);
    expectEq((await savedGame(g)).creature.call, "hungry", "the call raised while hidden (proof that something happened)");
    expectEq(await heardCount(g), 0, "cues for a call raised while the page was hidden, now or when it came back");
    return "silent: a skipped hour, an away tick (90 s), 100x, a hidden page; each time the call did start";
  },

  // Decision 6 and the cut: hiding the page suspends the context and stops the notes still to come, so a lullaby does not finish when the page returns.
  hide: async (open) => {
    const g = await open("stage-young", { still: true });
    await openDev(g);
    expectEq(await waitState(g.page, "running"), "running", "the context before the lullaby");
    await cueButton(g.page, "lights-out").click({ timeout: 5000 });
    await g.page.waitForTimeout(150);
    await hideTab(g.page, true);
    expectEq(await waitState(g.page, "suspended"), "suspended", "the context while hidden");
    const now = await g.page.evaluate(() => window.__sound.contexts[0].currentTime); // (read after the hide: the context's clock only moves forward)
    const stops = await g.page.evaluate(() => window.__sound.notes.map((n) => n.stops));
    const cut = stops.filter((s) => s.length >= 2);
    if (stops.length !== 4) throw new Error(`${stops.length} notes were scheduled for the lullaby, wanted 4`);
    if (cut.length < 2) throw new Error(`hiding the page stopped ${cut.length} of 4 lullaby notes, wanted the ones still to come (stop calls per note: ${stops.map((s) => s.length).join(" ")})`);
    for (const s of cut) {
      if (!(s[s.length - 1] <= now + 0.001 && s[s.length - 1] < s[0])) throw new Error(`a cut note's last stop ${s[s.length - 1]} is not at the hide (the context's clock reads ${now}) and before its own end ${s[0]}`);
    }
    await hideTab(g.page, false);
    expectEq(await waitState(g.page, "running"), "running", "the context after the page is shown again");
    return `${cut.length} of 4 lullaby notes were stopped when the page was hidden`;
  },

  // Edge 5: the switch. Off by default means on; unchecking it plays nothing more, saves "off" on this device, survives a reload, and checking it plays again. A cue in the air is cut.
  mute: async (open) => {
    const g = await open("stage-young", { still: true, sound: "render" }); // (the offline probe: its clock is the script's, so the lullaby is still sounding at the switch on any machine)
    await openSettings(g);
    expectEq(await soundLabel(g.page).locator("input").isChecked(), true, "the Sound checkbox on a new device");
    expectEq(await localFlag(g.page), null, "the saved flag on a new device");
    // a cue in the air (the lullaby, from the dev list) and then the switch: Settings is one tap from the dev list
    for (let i = 0; i < 7; i++) await g.page.locator("button.version").click({ timeout: 5000 });
    expectEq(await devPanel(g.page).getByText(DEV_HINT).count(), 0, "the dev list's sound-off hint while sound is on");
    expectEq(await waitState(g.page, "running"), "running", "the context before the lullaby");
    await cueButton(g.page, "lights-out").click({ timeout: 5000 });
    const started = await g.page.evaluate(() => window.__sound.contexts[0].currentTime);
    await devPanel(g.page).getByRole("button", { name: "Close", exact: true }).click({ timeout: 5000 });
    await openSettings(g);
    await soundLabel(g.page).click({ timeout: 5000 });
    const mutedAt = await g.page.evaluate(() => window.__sound.contexts[0].currentTime);
    expectEq(await soundLabel(g.page).locator("input").isChecked(), false, "the Sound checkbox after unchecking it");
    expectEq(await localFlag(g.page), "off", "the saved flag after unchecking");
    const calls = await g.page.evaluate(() => window.__sound.gains[0]);
    const last = calls.slice(-3);
    if (last[0][0] !== "cancelScheduledValues" || last[1][0] !== "setValueAtTime" || last[1][1] !== MASTER_GAIN || last[2][0] !== "linearRampToValueAtTime" || last[2][1] !== 0 || Math.abs(last[2][2] - last[1][2] - 0.03) > 1e-6) {
      throw new Error(`the master volume's last three calls were ${JSON.stringify(last)}, wanted a cancel, the volume at ${MASTER_GAIN}, and a 30 ms fade to 0`);
    }
    const stops = await g.page.evaluate(() => window.__sound.notes.map((n) => n.stops));
    const cut = stops.filter((s) => s.length >= 2 && Math.abs(s[s.length - 1] - last[2][2]) < 1e-6);
    if (cut.length === 0) throw new Error(`no lullaby note was cut at the end of the mute fade (stops per note: ${JSON.stringify(stops)}; muted at ${mutedAt.toFixed(2)} s, the cue began at ${started.toFixed(2)} s)`);
    for (let i = 0; i < 7; i++) await g.page.locator("button.version").click({ timeout: 5000 }); // the dev list says why it is silent while sound is off
    expectEq(await devPanel(g.page).getByText(DEV_HINT).count(), 1, "the dev list's sound-off hint while sound is off");
    await devPanel(g.page).getByRole("button", { name: "Close", exact: true }).click({ timeout: 5000 });
    await openSettings(g);
    await settingsPanel(g.page).getByRole("button", { name: "Close", exact: true }).click({ timeout: 5000 });
    const n = await heardCount(g);
    await frames(g, 300);
    await press(g, await creaturePoint(g));
    await frames(g, 1300);
    expectEq(await heardCount(g), n, "cues for a tap while muted");
    await g.page.reload();
    await g.page.waitForSelector(READY, { timeout: 20000 });
    await g.page.waitForTimeout(400);
    await frames(g, 200);
    expectEq(await localFlag(g.page), "off", "the saved flag after a reload");
    await openSettings(g);
    expectEq(await soundLabel(g.page).locator("input").isChecked(), false, "the Sound checkbox after a reload");
    await settingsPanel(g.page).getByRole("button", { name: "Close", exact: true }).click({ timeout: 5000 });
    await press(g, await creaturePoint(g));
    await frames(g, 1300);
    expectEq(await heardCount(g), 0, "cues for a tap while muted after a reload (a new page)");
    await openSettings(g);
    await soundLabel(g.page).click({ timeout: 5000 });
    expectEq(await soundLabel(g.page).locator("input").isChecked(), true, "the Sound checkbox after checking it again");
    expectEq(await localFlag(g.page), null, "the saved flag after checking it again");
    const back = (await g.page.evaluate(() => window.__sound.gains[0])).slice(-1)[0];
    expectEq(back.slice(0, 2), ["setValueAtTime", MASTER_GAIN], "the master volume's last call after unmuting");
    await settingsPanel(g.page).getByRole("button", { name: "Close", exact: true }).click({ timeout: 5000 });
    await frames(g, 300);
    await press(g, await creaturePoint(g));
    expectHeard(await cuesHeard(g), [["poke", "young"]], "the next tap after unmuting");
    return `unchecked: flag "off", the volume faded in 30 ms, ${cut.length} note(s) cut, silent for a tap and after a reload; checked: flag gone, the next tap plays`;
  },

  // Edge 17: the Settings checkbox in every window: its name, its words, a 44 px target, no overflow (boxes and each line of text by a Range).
  "settings-fit": async (open, env) => {
    const g = await open("stage-young", { still: true });
    await openSettings(g);
    const named = g.page.getByRole("checkbox", { name: SOUND_LABEL, exact: true });
    expectEq(await named.count(), 1, `checkboxes named "${SOUND_LABEL}"`);
    await soundLabel(g.page).scrollIntoViewIfNeeded();
    await g.page.waitForTimeout(250);
    const f = await g.page.evaluate(soundFacts);
    expectEq([f.fieldsets, f.legend, f.label, f.hint, f.checkboxes], [1, "Sound", SOUND_LABEL, SOUND_HINT, 1], "the Sound fieldset's words");
    if (f.height < 44 || f.width < 44) throw new Error(`the checkbox's label is ${f.width.toFixed(1)} x ${f.height.toFixed(1)}, wanted at least 44 x 44`);
    const problems = await g.page.evaluate(fitProblems, env.w);
    if (problems.length > 0) throw new Error(problems.join("; "));
    return `${f.width.toFixed(0)} x ${f.height.toFixed(0)} px target, no overflow`;
  },

  // Edge 18: the dev list is every cue and nothing else, and each button plays its own cue (the adult stage: the unvoiced cues must not move, the voiced ones are an adult's).
  "dev-list": async (open) => {
    const g = await open("stage-adult", { sound: "render" });
    const heard = await playAll(g, CUE_IDS, async () => {
      expectEq(await cueButtons(g.page).evaluateAll((els) => els.map((e) => e.textContent.trim())), CUE_IDS, "the dev list's buttons");
    });
    CUE_IDS.forEach((id, k) => expectCue(heard[k], id, "adult", `the ${id} button`));
    return `${CUE_IDS.length} buttons, each plays its cue (voiced ones at the adult stage)`;
  },

  // Edge 19 and the timing of the meal and the two scenes: every cue rendered offline and measured. Peak, a click at either end, the largest step, the length.
  "render-metrics": async (open) => {
    const g = await open("stage-young", { sound: "render", renderSeconds: CUE_IDS.length * SLOT + SLOT }); // one slot a cue (42 x 6 s is more than the default 150 s buffer), and one over
    const heard = await playAll(g, CUE_IDS);
    const master = await g.page.evaluate(() => window.__sound.gains[0][0]);
    expectEq(master.slice(0, 2), ["setValueAtTime", MASTER_GAIN], "the master volume's first call");
    const rows = await g.page.evaluate(([slot, draws]) => window.__soundRender(slot, draws), [SLOT, CUE_IDS.map((id) => MAX_SECONDS[id])]);
    const lines = [];
    CUE_IDS.forEach((id, k) => {
      const r = rows[k];
      const bound = stepBound(heard[k], r.peak, SAMPLE_RATE);
      if (r.peak > 0.98) throw new Error(`${id}: peak ${r.peak.toFixed(3)} is over 0.98 (clipping)`);
      if (r.peak < 0.05) throw new Error(`${id}: peak ${r.peak.toFixed(3)} is under 0.05 (hardly audible)`);
      if (r.clipped > 0) throw new Error(`${id}: ${r.clipped} samples at full scale`);
      if (!r.first || r.first.v >= 0.01) throw new Error(`${id}: the first sound is ${r.first ? r.first.v : "missing"}, wanted under 0.01 (a click at the start)`);
      if (!r.last || r.last.v >= 0.01) throw new Error(`${id}: the last sound is ${r.last ? r.last.v : "missing"}, wanted under 0.01 (a click at the end)`);
      if (r.maxStep > bound) throw new Error(`${id}: a step of ${r.maxStep.toFixed(4)} between two samples, the cue's notes allow ${bound.toFixed(4)} (a click)`);
      if (r.length <= 0.03) throw new Error(`${id}: only ${r.length.toFixed(3)} s of sound`);
      if (r.length > MAX_SECONDS[id]) throw new Error(`${id}: ${r.length.toFixed(3)} s of sound, the cue may take ${MAX_SECONDS[id]}`);
      if (STARTS[id]) {
        const starts = heard[k].map((n) => n.start - FIRST_NOTE_SEC);
        if (starts.length !== STARTS[id].length || starts.some((s, i) => Math.abs(s - STARTS[id][i]) > 0.002)) {
          throw new Error(`${id}: notes start at ${starts.map((s) => s.toFixed(3)).join(" ")}, wanted ${STARTS[id].join(" ")}`);
        }
      }
      lines.push(`${id} ${r.length.toFixed(2)}s peak ${r.peak.toFixed(2)}`);
    });
    return `${CUE_IDS.length} cues: no clipping, no click, each audible and within its length; meal and scene notes on time. ${lines.join(", ")}`;
  },

  // Edge 3 and the install: a browser with no Web Audio, or one whose AudioContext throws, still loads the game and plays on; the switch and the dev list work and make no sound.
  "safe-load": async (open) => {
    for (const sound of ["none", "throws"]) {
      const g = await open("stage-young", { still: true, sound });
      await press(g, await creaturePoint(g));
      await frames(g, 300);
      await openDev(g);
      await cueButton(g.page, "poke").click({ timeout: 5000 });
      await devPanel(g.page).getByRole("button", { name: "Close", exact: true }).click({ timeout: 5000 });
      await openSettings(g);
      await soundLabel(g.page).click({ timeout: 5000 });
      expectEq(await soundLabel(g.page).locator("input").isChecked(), false, `the Sound checkbox after unchecking it with AudioContext "${sound}"`);
      expectEq(await localFlag(g.page), "off", `the saved flag after unchecking it with AudioContext "${sound}"`);
      await soundLabel(g.page).click({ timeout: 5000 });
      expectEq(await soundLabel(g.page).locator("input").isChecked(), true, `the Sound checkbox after checking it again with AudioContext "${sound}"`);
      expectEq(await localFlag(g.page), null, `the saved flag after checking it again with AudioContext "${sound}"`);
      expectEq(await g.page.evaluate(() => window.__sound.notes.length), 0, `notes scheduled with AudioContext "${sound}"`);
      expectEq(await g.page.locator("canvas.room").count(), 1, `the picture with AudioContext "${sound}"`);
    }
    return "with no AudioContext and with one that throws: the game loads, a tap and a dev button raise no error, and the Settings switch and its saved flag follow the clicks";
  },
};

// ---------- the runner ----------

async function runCheck(id, env) {
  const track = [];
  const open = (scenario, opts) => openGame(env, scenario, env.mode, track, opts);
  try {
    const detail = await withTimeout(checks[id](open, env), CHECK_TIMEOUT_MS);
    const errors = track.flatMap((t) => t.errors);
    if (errors.length > 0) throw new Error(`the page reported errors: ${errors.slice(0, 3).join(" | ")}`);
    return detail;
  } finally {
    for (const t of track) await t.context.close().catch(() => {});
  }
}

const FLAGS = ["base", "only", "sizes", "modes"];

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (!flag.startsWith("--")) throw new Error(`unexpected argument ${flag}`);
    const name = flag.slice(2);
    if (!FLAGS.includes(name)) throw new Error(`unknown flag ${flag} (known: ${FLAGS.map((f) => "--" + f).join(", ")})`);
    if (i + 1 >= argv.length || argv[i + 1] === "" || argv[i + 1].startsWith("--")) throw new Error(`${flag} needs a non-empty value`);
    out[name] = argv[i + 1];
    i++;
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.base) throw new Error("--base <url> is required");
  const base = args.base.replace(/\/$/, "");
  const ids = args.only ? args.only.split(",") : ALL_IDS;
  for (const id of ids) if (!ALL_IDS.includes(id)) throw new Error(`unknown check id: ${id}`);
  const modeFilter = args.modes ? args.modes.split(",") : null;
  for (const m of modeFilter ?? []) if (!["kid", "adult"].includes(m)) throw new Error(`unknown mode: ${m}`);
  const sizeFilter = args.sizes
    ? args.sizes.split(",").map((s) => {
        const match = /^(\d+)x(\d+)@(\d+)$/.exec(s);
        if (!match) throw new Error(`bad size ${s} (want WxH@ratio)`);
        return `${match[1]}x${match[2]}@${match[3]}`;
      })
    : null;

  const browser = await chromium.launch({ headless: true });
  const ran = Object.fromEntries(ALL_IDS.map((id) => [id, 0]));
  let n = 0;
  let f = 0;
  try {
    for (const id of ALL_IDS) {
      if (!ids.includes(id)) continue;
      for (const mode of META[id].modes) {
        if (modeFilter && !modeFilter.includes(mode)) continue;
        for (const [w, h, dpr] of META[id].sizes) {
          if (sizeFilter && !sizeFilter.includes(`${w}x${h}@${dpr}`)) continue;
          const label = `[${mode} ${w}x${h}@${dpr}]`;
          let line;
          try {
            const detail = await runCheck(id, { browser, base, mode, w, h, dpr });
            line = `PASS ${id} ${label} ${oneLine(detail)}`;
          } catch (err) {
            if (err instanceof ScriptError) throw err;
            f++;
            line = `FAIL ${id} ${label} ${oneLine(err && err.message ? err.message : err)}`;
          }
          n++;
          ran[id]++;
          console.log(line);
        }
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }
  console.log(`SUMMARY ${n} checks, ${f} failed`);
  // Only ids the caller named count: a full run narrowed by --sizes or --modes leaves some checks with no window, and that is not a script error.
  const neverRan = args.only ? ids.filter((id) => ran[id] === 0) : [];
  if (neverRan.length > 0) {
    console.error(`requested check id(s) ran zero times: ${neverRan.join(", ")}`);
    return 2;
  }
  if (n === 0) return 2;
  return f > 0 ? 1 : 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    console.error(`script error: ${err && err.stack ? err.stack : err}`);
    console.log("SUMMARY script error (no result)");
    process.exitCode = 2;
  },
);
