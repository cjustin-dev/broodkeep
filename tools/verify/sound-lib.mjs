// Shared by sound-sheet.mjs and sound-browser.mjs (docs/adult-sound-plan.md section 8): opens the built game on a fake clock with sound-probe.js in front of Web Audio,
// moves the clock, opens Settings and the dev list, taps the creature, and reads back the notes the app scheduled. Nothing here is part of the game.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const PROBE = readFileSync(join(HERE, "sound-probe.js"), "utf8");

// Playwright is not a dependency of the game. PLAYWRIGHT_FROM names a package.json next to a node_modules that has it.
export function loadChromium() {
  const require = createRequire(process.env.PLAYWRIGHT_FROM ?? join(homedir(), "homelab-dashboard", "package.json"));
  try {
    return require("playwright").chromium;
  } catch (err) {
    console.error(`script error: playwright not found (set PLAYWRIGHT_FROM to a package.json next to a node_modules that has it): ${err.message}`);
    process.exit(2);
  }
}

// Everything these scripts make (saves, screenshots, builds, copies) goes to VERIFY_OUT, never into the repo.
export const OUT = process.env.VERIFY_OUT ?? join(tmpdir(), "broodkeep-verify");
export const SAVES = join(OUT, "saves");
export const MIN = 60_000;
export const HOUR = 3_600_000;

// A saved game the run cannot read is the script's problem (exit 2, not a FAIL line): gen-saves-sound.sh was not run, or wrote another name.
export class ScriptError extends Error {}
export function seedOf(scenario, mode) {
  const file = join(SAVES, `sound-${scenario}-${mode}.json`);
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    throw new ScriptError(`cannot read the saved game ${file}: ${err.message}`);
  }
}

export function expectEq(actual, expected, what) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${what}: expected ${e}, got ${a}`);
}
export const oneLine = (text) => String(text).replace(/\s+/g, " ").slice(0, 600);
export function withTimeout(promise, ms) {
  let timer;
  const expired = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms / 1000} s`)), ms);
  });
  return Promise.race([promise, expired]).finally(() => clearTimeout(timer));
}

// Runs in the page: writes the save into IndexedDB (db "broodkeep", store "kv", key "save").
async function seedSave(save) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open("broodkeep", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("kv");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  await new Promise((resolve, reject) => {
    const tx = db.transaction("kv", "readwrite");
    tx.objectStore("kv").put(save, "save");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  db.close();
}

// Runs in the page: reads the saved game back (plain JSON).
export async function readSave() {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open("broodkeep", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("kv");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const value = await new Promise((resolve, reject) => {
    const req = db.transaction("kv", "readonly").objectStore("kv").get("save");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return JSON.parse(JSON.stringify(value === undefined ? null : value));
}

export const READY = 'button[aria-label^="Creature Book"]'; // the game has loaded its save once this button is on screen (both modes have it)

// Opens the built game in a fresh window. `opts`: sound = the probe's mode ("real", "render", "throws", "none"); still = the creature stays where the game put it (Math.random
// is fixed, as in bond-browser.mjs); paused = the page's clock stops after the first frames and moves only under runFor, fastForward and jump (the arena checks read a tap's time to the
// millisecond; see combat-browser.mjs); draws = the numbers the game's own random draws take, in order, once the page is up (as init-browser.mjs does: the page's Math.random reads window.__q
// and gives 0.99 when it is empty; the game keeps that function and the global is then swapped for a constant 0.99, so only the game takes from the queue; it replaces `still`); storage = localStorage keys written before the game loads; renderSeconds = the length of the offline buffer in "render" mode. Date.now is fixed
// (setFixedTime) and only advance() and jump() move it, so the one second tick runs when the script says.
// Returns a handle { page, save, t, errors }: `t` is the game's clock now, in ms; advance() and jump() move it.
export async function openGame(env, scenario, mode, track, opts = {}) {
  const { sound = "real", still = false, paused = false, draws = null, storage = {}, renderSeconds = 150 } = opts;
  const save = seedOf(scenario, mode);
  const t = save.lastSimulatedAt; // the game time a scenario opens at is the save's own
  const context = await env.browser.newContext({
    viewport: { width: env.w, height: env.h },
    deviceScaleFactor: env.dpr,
    locale: "en-US",
    timezoneId: "UTC",
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console: ${msg.text()}`);
  });
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  track.push({ context, errors });
  await page.addInitScript({ content: `window.__SOUND_MODE__ = ${JSON.stringify(sound)}; window.__RENDER_SECONDS__ = ${renderSeconds};` });
  await page.addInitScript({ content: PROBE });
  if (still && !draws) await page.addInitScript(() => (Math.random = () => 0.99)); // every choice is "stay and look around"
  if (draws) {
    await page.addInitScript(() => {
      window.__q = [];
      Math.random = () => (window.__q.length ? window.__q.shift() : 0.99);
    });
  }
  await page.clock.install({ time: t });
  await page.clock.setFixedTime(t);
  const stub = `${env.base}/seed`;
  await page.route(stub, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>seed</title>" }));
  await page.goto(stub);
  await page.evaluate(seedSave, save);
  if (Object.keys(storage).length > 0) await page.evaluate((kv) => Object.entries(kv).forEach(([k, v]) => localStorage.setItem(k, v)), storage);
  await page.goto(`${env.base}/`);
  await page.waitForSelector(READY, { timeout: 20000 });
  await page.waitForTimeout(400);
  const g = { page, save, t, errors, env, mode };
  await frames(g, 100); // the first frames: the home is framed
  if (draws) {
    await page.evaluate((q) => {
      window.__q.push(...q);
      Math.random = () => 0.99;
    }, draws);
  }
  if (paused) await page.clock.pauseAt(t + 60_000); // the game's own clock (Date.now) stays fixed at t: only timers, frames and performance.now move
  return g;
}

// Runs the page's frames and timers for `ms` of fake time without moving the game's clock.
export const frames = (g, ms = 60) => g.page.clock.runFor(ms);

// The game's clock and the page's timers move together, one second at a time, and the one second tick runs once each time: time the player watched. (fastForward fires each due timer
// once, so a second costs one tick and one frame, not sixty frames of drawing as runFor would.)
export async function advance(g, seconds) {
  for (let i = 0; i < seconds; i++) {
    g.t += 1000;
    await g.page.clock.setFixedTime(g.t);
    await g.page.clock.fastForward(1000);
  }
  await g.page.waitForTimeout(20);
}

// One tick after a gap: the game's clock moved `ms` in one step, as when a page comes back from the pocket.
export async function jump(g, ms) {
  g.t += ms;
  await g.page.clock.setFixedTime(g.t);
  await g.page.clock.runFor(1000);
  await g.page.waitForTimeout(20);
}

// ---------- what the app scheduled ----------

// Runs in the page: every note the probe saw, as plain numbers. hz = the pitch at the start, hzTo = the slide's end pitch or null, start and stop are the context's seconds, end is where the
// note's fade ends (its length), peak is the level the fade-in reaches, and group is the cue the note belongs to (notes made in one synchronous run).
function readNotes() {
  return window.__sound.notes.map((n) => {
    const set = n.freq.find((c) => c[0] === "setValueAtTime");
    const slide = n.freq.find((c) => c[0] === "exponentialRampToValueAtTime");
    const up = n.gain ? n.gain.find((c) => c[0] === "linearRampToValueAtTime") : null;
    const down = n.gain ? n.gain.find((c) => c[0] === "exponentialRampToValueAtTime") : null;
    return {
      group: n.group,
      type: n.type,
      hz: set ? set[1] : null,
      hzTo: slide ? slide[1] : null,
      start: n.starts.length > 0 ? n.starts[0] : null,
      stop: n.stops.length > 0 ? n.stops[n.stops.length - 1] : null,
      end: down ? down[2] : null,
      peak: up ? up[1] : null,
      attackAt: up ? up[2] : null,
      from: n.gain && n.gain[0] ? n.gain[0][1] : null,
    };
  });
}
export const notesOf = (g) => g.page.evaluate(readNotes);

// The cues heard so far: one array of notes per group, in the order they were played.
export async function cuesHeard(g) {
  const notes = await notesOf(g);
  const groups = [];
  for (const n of notes) {
    if (groups.length === 0 || groups[groups.length - 1].group !== n.group) groups.push({ group: n.group, notes: [] });
    groups[groups.length - 1].notes.push(n);
  }
  return groups.map((x) => x.notes);
}
export const heardCount = async (g) => (await cuesHeard(g)).length;

// ---------- panels ----------

export const settingsPanel = (page) => page.locator('section.panel[role="dialog"][aria-label="Settings"]');
export const devPanel = (page) => page.locator('section.panel[role="dialog"][aria-label="Developer mode"]');

export async function openSettings(g) {
  await g.page.getByRole("button", { name: "Settings", exact: true }).click({ timeout: 5000 });
  await settingsPanel(g.page).waitFor({ state: "visible", timeout: 5000 });
  await frames(g, 100);
}

// Settings, then seven taps on the version line: Developer mode.
export async function openDev(g) {
  await openSettings(g);
  const version = g.page.locator("button.version");
  for (let i = 0; i < 7; i++) await version.click({ timeout: 5000 });
  await devPanel(g.page).waitFor({ state: "visible", timeout: 5000 });
  await frames(g, 100);
}

export const cueButtons = (page) => devPanel(page).getByRole("group", { name: "Sounds", exact: true }).getByRole("button");
export const cueButton = (page, id) => devPanel(page).getByRole("group", { name: "Sounds", exact: true }).getByRole("button", { name: id, exact: true });

// ---------- the creature on the picture ----------

// Runs in the page: the room canvas' size in device pixels and its place on the screen.
function canvasBox() {
  const c = document.querySelector("canvas.room");
  const r = c.getBoundingClientRect();
  return { w: c.width, left: r.left, top: r.top };
}

// The picture's zoom (device pixels per game pixel): the largest whole number that fits the home's 192 pixels in the square picture, at most round(2.5 x ratio) (as bond-browser.mjs).
export async function geometry(g) {
  const box = await g.page.evaluate(canvasBox);
  const z = Math.min(Math.max(1, Math.round(2.5 * g.env.dpr)), Math.max(1, Math.floor(box.w / 192)));
  return { box, vp: box.w, z };
}
// Where a world point is on the screen (CSS pixels), for a camera centred on (384, 96) at zoom z.
const screenOf = (geo, dpr, [wx, wy]) => [geo.box.left + (geo.vp / 2 + (wx - 384) * geo.z) / dpr, geo.box.top + (geo.vp / 2 + (wy - 96) * geo.z) / dpr];
// Where a creature that stays where the game put it stands: the living room (the home's middle), a little below the picture's middle.
export async function creaturePoint(g) {
  return screenOf(await geometry(g), g.env.dpr, [384, 120]);
}

// A tap with the mouse: down, 60 ms of fake time, up. `ms` holds longer (a pet).
export async function press(g, [x, y], ms = 60) {
  await g.page.mouse.move(x, y);
  await g.page.mouse.down();
  let left = ms;
  while (left > 0) {
    const step = Math.min(100, left);
    await g.page.clock.runFor(step);
    left -= step;
  }
  await g.page.mouse.up();
  await g.page.waitForTimeout(30);
  await frames(g, 40);
}
