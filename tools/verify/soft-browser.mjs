// Browser checks for Soft Mode (docs/soften-plan.md section 4): the Settings checkbox (its tap, its save, its size and layout), the scene and the words of a creature that ran out
// of care with the switch off and on (the grave and the grey, or asleep in its bed with the blanket), the fell-asleep card, and flipping the switch while the card is up.
//
// Run: node soft-browser.mjs --base http://127.0.0.1:4190 [--only id1,id2] [--sizes 320x568@1,360x640@2] [--modes kid,adult]   (node soft-browser.mjs --list prints the check ids)
// Exit: 0 when no check failed and at least one ran; 1 when any FAIL; 2 when the script broke (a requested --only id ran zero times, an unknown id, a bad flag, a saved game that cannot
// be read: gen-saves-soft.sh was not run, or a crash outside a check). A check that throws or times out prints a FAIL line, never a crash. Each check says which windows and modes it runs
// in (META). The saves come from gen-saves-soft.ts (saves/soft-<scenario>-<mode>-<on|off>.json). Expected values are literals here (the words from the plan, the colours worked out with
// an independent copy of the tint arithmetic, the saved record read back from IndexedDB); the page's own functions are never used to compute them. Real input throughout: mouse clicks
// and key presses. What a screen reader says is read from the page's aria-label, and what a player sees from the words on the page.
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

// Playwright is not a dependency of the game. PLAYWRIGHT_FROM names a package.json next to a node_modules that has it.
const require = createRequire(process.env.PLAYWRIGHT_FROM ?? join(homedir(), "homelab-dashboard", "package.json"));
const { chromium } = require("playwright");

// Everything these scripts make (saves, screenshots, builds, copies) goes to VERIFY_OUT, never into the repo.
const OUT = process.env.VERIFY_OUT ?? join(tmpdir(), "broodkeep-verify");
const SAVES = join(OUT, "saves");
const CHECK_TIMEOUT_MS = 180_000;

const ONE = [[360, 640, 2]];
const TWO = [[360, 640, 1], [360, 640, 2]];
const PHONES = [[320, 568, 1], [320, 568, 2], [360, 640, 1], [360, 640, 2], [390, 844, 1], [390, 844, 2]];
const SIDEWAYS = [[740, 360, 2], [844, 390, 2]];
const ALL = [...PHONES, ...SIDEWAYS];
const BOTH = ["kid", "adult"];
const META = {
  "settings-flip": { sizes: ONE, modes: BOTH },
  "settings-fit": { sizes: ALL, modes: BOTH },
  "dead-off": { sizes: TWO, modes: BOTH },
  "dead-on": { sizes: TWO, modes: BOTH },
  "dead-sick": { sizes: ONE, modes: ["kid"] },
  "dead-hat": { sizes: ONE, modes: ["kid"] },
  "dead-bed": { sizes: ONE, modes: ["kid"] },
  "dead-job": { sizes: ONE, modes: ["kid"] },
  "flip-card": { sizes: ONE, modes: BOTH },
  "new-egg": { sizes: ONE, modes: BOTH },
  "touch-cloud": { sizes: ONE, modes: BOTH },
  "book-names": { sizes: ONE, modes: BOTH },
  "book-fit": { sizes: ALL, modes: BOTH },
  gate: { sizes: ONE, modes: BOTH },
};
// Case 15: one id for each place a creature is drawn (PLACES, below, adds them), so a mutant that breaks one place fails its own id.
const ALL_IDS = [];

// ---------- the literals ----------

// Sootsnarl (the creature of every scenario): the body colours of its picture, the same four after the grey tint of a grave (the plan's rule: 0.75 toward #8a8a8a, each channel rounded
// half up) and after the green of sickness (0.4 toward #7bdc6a). Worked out with Python's arithmetic from the palette in src/data/forms/sky.ts, never by the game's mixColor.
const C = {
  plainBody: ["#5a4c58", "#3a3040", "#80728a", "#6a5c74"],
  greyBody: ["#7e7b7e", "#767478", "#88848a", "#827f85"],
  sickBody: ["#67865f", "#547551", "#7e9c7d", "#718f70"],
  tomb: ["#9aa0a6", "#6b7078"], // the tombstone's stone and cross
  blanket: ["#ff8fb3"], // the blanket's cloth
  mattress: ["#6d86e0"], // the bed's mattress (src/art/room.ts drawBed): no other piece of the home has this colour
  crown: ["#4aa8e8"], // the Stone Crown's gem
  redIris: ["#ff5a2a"], // Sootsnarl's own iris
  softIris: ["#f2b030"], // the soft amber
  lid: ["#ff7a4a"], // Sootsnarl's lid colour (the letter A, src/data/forms/sky.ts): a shut or half-shut eye draws it, the open look has none
  foeIris: ["#e83a2a"], // Spitewing's own iris (the wild creature of the "arena" saves)
};

// The words (the plan's decisions 10 and 11 and the retire/Book copy), written out here and never read from the game.
const W = {
  offTitle: "Sootsnarl has passed away.",
  offHint: "It went too long without food.",
  onTitle: "Sooty fell asleep.",
  onHint: "It got very hungry and needed a long rest.",
  onHintSick: "It was not feeling well and needed a long rest.",
  hud: "Fell asleep", // the Adult HUD's stage label and context line
  offHud: "Passed away",
  label: "Soft Mode",
  hint: "Friendlier faces. A creature that runs out of care is shown asleep in its bed, with no grave. It is saved for this player only.",
};
// The nicknamed forms, as the player reads them: real name and nickname (the plan's decision 13), written out here and never read from the game. Murkfang is the one the names check leaves out of the Book.
const NICKS = [
  ["Murkfang", "Murky"], ["Gutterfang", "Gutty"], ["Rustgill", "Rusty"], ["Spinewad", "Spiny"], ["Sootsnarl", "Sooty"], ["Spitewing", "Buzzy"],
  ["Scrapjaw", "Scrappy"], ["Tuskmole", "Tuskie"], ["Bogviper", "Bogsy"], ["Rampclaw", "Rampy"], ["Chipclaw", "Chippy"], ["Tatterwing", "Tatty"],
];
const UNRAISED = "murkfang";
// What a soft player must never read about a creature (case 27's list).
const BANNED = /\b(die|died|dies|dying|dead|death|passed away|gone|kill)\b/i;

// A signed-in device: the record the game keeps about the account (db "broodkeep", store "kv", key "cloud"; revision 0 is a device that never met the account) and the account's players.
const CLOUD_USER = "softcheck";
const CLOUD_BEFORE = { username: CLOUD_USER, signedIn: true, revision: 0, savedAt: 0, dirty: false };
const PIN = "1111";
const WRONG_PIN = "9999";
// A PIN hash made by Node's own PBKDF2 in the format of src/sync/pin.ts (written out here, not read from the game); 100,000 rounds is the fewest the format allows.
function hashOf(pin) {
  const salt = randomBytes(16);
  return `pbkdf2$100000$${salt.toString("base64url")}$${pbkdf2Sync(pin, salt, 100_000, 32, "sha256").toString("base64url")}`;
}
const SOLO = [{ id: 1, name: "Player", kind: "adult" }]; // one player, no PIN
const GROWN_UP_AND_KID = () => [{ id: 1, name: "Player", kind: "adult", pinHash: hashOf(PIN) }, { id: 2, name: "Mia", kind: "kid" }];

// ---------- small helpers ----------

class ScriptError extends Error {}

function expectEq(actual, expected, what) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${what}: expected ${e}, got ${a}`);
}
const oneLine = (text) => String(text).replace(/\s+/g, " ").slice(0, 600);
function withTimeout(promise, ms) {
  let timer;
  const expired = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms / 1000} s`)), ms);
  });
  return Promise.race([promise, expired]).finally(() => clearTimeout(timer));
}
function seedOf(scenario, mode, soft) {
  const file = join(SAVES, `soft-${scenario}-${mode}-${soft ? "on" : "off"}.json`);
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    throw new ScriptError(`cannot read the saved game ${file}: ${err.message}`);
  }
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

// Runs in the page: writes records into IndexedDB (db "broodkeep", store "kv"), the way the game keeps them.
async function seedKv(records) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open("broodkeep", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("kv");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  await new Promise((resolve, reject) => {
    const tx = db.transaction("kv", "readwrite");
    for (const [key, value] of Object.entries(records)) tx.objectStore("kv").put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  db.close();
}

// Runs in the page: one record of the kv store, as plain JSON (null when there is none).
async function readKv(key) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open("broodkeep", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("kv");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const value = await new Promise((resolve, reject) => {
    const req = db.transaction("kv", "readonly").objectStore("kv").get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return JSON.parse(JSON.stringify(value === undefined ? null : value));
}

// Runs in the page: reads the saved game back (plain JSON).
async function readSave() {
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

// Runs in the page: how many pixels of the room's picture are exactly each group's colours (fully opaque ones only), and the box round them (null when there are none).
function countColours(groups) {
  const canvas = document.querySelector("canvas.room");
  if (!canvas) throw new Error("no room canvas");
  const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
  const key = (hex) => (parseInt(hex.slice(1, 3), 16) << 16) | (parseInt(hex.slice(3, 5), 16) << 8) | parseInt(hex.slice(5, 7), 16);
  const sets = Object.fromEntries(Object.entries(groups).map(([name, list]) => [name, new Set(list.map(key))]));
  const counts = Object.fromEntries(Object.keys(groups).map((name) => [name, 0]));
  const boxes = Object.fromEntries(Object.keys(groups).map((name) => [name, { x0: Infinity, y0: Infinity, x1: -1, y1: -1 }]));
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] !== 255) continue;
    const k = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    for (const [name, set] of Object.entries(sets)) {
      if (!set.has(k)) continue;
      counts[name] += 1;
      const p = i / 4;
      const x = p % canvas.width;
      const y = Math.floor(p / canvas.width);
      const box = boxes[name];
      box.x0 = Math.min(box.x0, x);
      box.y0 = Math.min(box.y0, y);
      box.x1 = Math.max(box.x1, x);
      box.y1 = Math.max(box.y1, y);
    }
  }
  const bounds = Object.fromEntries(Object.entries(boxes).map(([name, box]) => [name, box.x1 < 0 ? null : box]));
  return { counts, bounds, width: canvas.width };
}

// An account with one player and no game yet (what a new account answers), for a signed-in device's requests. The look at the account's game is counted; any other request is kept, for the
// check to fail on (a send of the game is one: a touch must be only marked, not sent, until the timer runs out).
async function stubAccount(page, profiles) {
  const seen = { looks: 0, other: [] };
  await page.route("**/api/**", (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === "GET" && path === "/api/save") {
      seen.looks += 1;
      return route.fulfill({ json: { revision: 0, savedAt: 0, save: null } });
    }
    if (req.method() === "GET" && path === "/api/profiles") return route.fulfill({ json: { profiles } });
    seen.other.push(`${req.method()} ${path}`);
    return route.fulfill({ status: 500, json: {} });
  });
  return seen;
}

// Runs in the page: exact-colour pixel counts (fully opaque pixels) in each picture the spec names: `selector` picks elements (`nth`: only that one of them), `inside` picks the pictures in each; a picture
// is a <canvas> or an <img> (drawn at its own size onto a scratch canvas). One counts object for each picture.
async function countIn({ selector, nth, inside, groups }) {
  let elements = [...document.querySelectorAll(selector)];
  if (nth !== undefined) elements = elements.slice(nth, nth + 1);
  if (inside) elements = elements.flatMap((el) => [...el.querySelectorAll(inside)]);
  const key = (hex) => (parseInt(hex.slice(1, 3), 16) << 16) | (parseInt(hex.slice(3, 5), 16) << 8) | parseInt(hex.slice(5, 7), 16);
  const sets = Object.fromEntries(Object.entries(groups).map(([name, list]) => [name, new Set(list.map(key))]));
  const rows = [];
  for (const el of elements) {
    let canvas = el;
    if (!(el instanceof HTMLCanvasElement)) {
      await el.decode();
      canvas = document.createElement("canvas");
      canvas.width = el.naturalWidth;
      canvas.height = el.naturalHeight;
      canvas.getContext("2d").drawImage(el, 0, 0);
    }
    const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    const counts = Object.fromEntries(Object.keys(groups).map((name) => [name, 0]));
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] !== 255) continue;
      const k = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
      for (const [name, set] of Object.entries(sets)) if (set.has(k)) counts[name] += 1;
    }
    rows.push(counts);
  }
  return rows;
}

const READY = 'button[aria-label^="Creature Book"]'; // the game has loaded its save once this button is on screen (both modes have it)
const frames = (g, ms = 60) => g.page.clock.runFor(ms);

// Opens the built game in a fresh window on the saved game of `scenario`, the fake clock at the save's own time. `edit` changes the save before it is seeded.
// `extra.account` = { profiles, playing, also }: a signed-in device (the `cloud` record and the players seeded, the account stubbed, `seen` on the result) playing the profile with the id `playing`
// (its saved game is the scenario's; the first profile's is at "save", another one's at "save:<id>", src/sync/roster.ts keysFor); `playing` null: no profile picked, so the picker is what comes up,
// and `also` ({ "save:2": save }) holds the other players' games. `extra.pause`: the clock is held after the load, so it moves only under runFor (the frames of the first seconds are not run).
async function openGame(env, scenario, mode, soft, track, edit, extra = {}) {
  const save = seedOf(scenario, mode, soft);
  if (edit) edit(save);
  const t = save.lastSimulatedAt;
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
  await page.clock.install({ time: t });
  await page.clock.setFixedTime(t);
  const stub = `${env.base}/seed`;
  await page.route(stub, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>seed</title>" }));
  const account = extra.account ?? null;
  const seen = account ? await stubAccount(page, account.profiles) : null;
  await page.goto(stub);
  if (account) {
    const saveKey = account.playing === null || account.playing === account.profiles[0].id ? "save" : `save:${account.playing}`;
    await page.evaluate(seedKv, { [saveKey]: save, ...(account.also ?? {}), cloud: CLOUD_BEFORE, profiles: { username: CLOUD_USER, list: account.profiles } });
    if (account.playing !== null) await page.evaluate((id) => sessionStorage.setItem("bk-profile", String(id)), account.playing); // the picked profile (src/sync/choice.ts)
  } else await page.evaluate(seedSave, save);
  await page.goto(`${env.base}/`);
  await page.waitForSelector(account && account.playing === null ? ".picker-grid" : READY, { timeout: 20000 });
  await page.waitForTimeout(300);
  const g = { page, save, t, env, mode, seen };
  if (extra.pause) await page.clock.pauseAt(t + 60_000); // from here the clock moves only under runFor (the send timer is 30 s)
  else await frames(g, 3000); // the first frames: the home is framed and the creature stands where it stands
  return g;
}

const counts = async (g, groups) => g.page.evaluate(countColours, groups);
const pageText = (g) => g.page.evaluate(() => document.body.innerText);
const ariaOfPicture = (g) => g.page.locator("canvas.room").getAttribute("aria-label");

// The home's zoom (device pixels per game pixel): the largest whole number that fits its 192 pixels in the square picture, at most round(2.5 x ratio) (written out here, as sound-lib.mjs has it).
const zoomOf = (env, width) => Math.min(Math.max(1, Math.round(2.5 * env.dpr)), Math.max(1, Math.floor(width / 192)));

const findButton = (g) => g.page.getByRole("button", { name: /^Find / });

// Pans the camera away with the arrow keys (the picture has the focus) until the Find button shows, taps it and lets the camera glide to the end: what a player does who has looked around.
async function panAwayThenFind(g, key) {
  await g.page.locator("canvas.room").focus();
  for (let i = 0; i < 40 && (await findButton(g).count()) === 0; i++) {
    await g.page.keyboard.press(key);
    await frames(g, 100);
  }
  expectEq(await findButton(g).count(), 1, `the Find button after panning with ${key}`);
  await findButton(g).click({ timeout: 5000 });
  await frames(g, 2000);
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

const settingsPanel = (page) => page.locator('section.panel[role="dialog"][aria-label="Settings"]');
async function openSettings(g) {
  await g.page.getByRole("button", { name: "Settings", exact: true }).click({ timeout: 5000 });
  await settingsPanel(g.page).waitFor({ state: "visible", timeout: 5000 });
  await frames(g, 100);
}
async function closeSettings(g) {
  await settingsPanel(g.page).getByRole("button", { name: "Close", exact: true }).click({ timeout: 5000 });
  await settingsPanel(g.page).waitFor({ state: "hidden", timeout: 5000 });
  await frames(g, 300);
}
const softLabel = (g) => settingsPanel(g.page).locator("label.check", { hasText: W.label });
const softChecked = (g) => softLabel(g).locator("input").isChecked();
// Taps the Soft Mode checkbox the way a player does: one real click on its label.
async function tapSoft(g) {
  await softLabel(g).click({ timeout: 5000 });
  await frames(g, 300);
}
// Settings, a tap on the checkbox, and out again.
async function flipSoft(g) {
  await openSettings(g);
  await tapSoft(g);
  await closeSettings(g);
}

// The dead card's words: the heading, the hint under it and the buttons (null when the card is not there).
const deadCard = (g) =>
  g.page.evaluate(() => {
    const card = document.querySelector("section.death");
    if (!card) return null;
    return { title: card.querySelector(".death-title")?.textContent?.trim() ?? null, hint: card.querySelector(".hint")?.textContent?.trim() ?? null, buttons: [...card.querySelectorAll("button")].map((b) => b.textContent.trim()) };
  });

// Runs in the page: the words of the open Book: every cell's name, every cell button's name for a screen reader, and the title of an open card.
function bookWords() {
  const panel = document.querySelector("section.panel");
  const texts = (selector) => [...panel.querySelectorAll(selector)].map((e) => e.textContent.trim());
  return {
    names: texts("li.book-cell .book-name"),
    labels: [...panel.querySelectorAll("li.book-cell button")].map((b) => b.getAttribute("aria-label")),
    cards: [...panel.querySelectorAll(".book-card")].map((c) => ({ label: c.getAttribute("aria-label"), title: c.querySelector("h4")?.textContent.trim() ?? null, text: c.textContent })),
  };
}

// Runs in the page: what overflows the window of width W in the open Book: the page's scrollWidth, every element of the panel past W, and each name's lines (a Range, not the rounded scrollWidth) inside its own box.
function bookFitProblems([width]) {
  const problems = [];
  const doc = document.documentElement;
  if (doc.scrollWidth > width) problems.push(`page scrollWidth ${doc.scrollWidth} > ${width}`);
  const panel = document.querySelector("section.panel");
  if (!panel) return ["no panel"];
  for (const el of panel.querySelectorAll("*")) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.right > width + 0.5) problems.push(`${el.tagName.toLowerCase()}.${el.getAttribute("class") ?? ""} ends at ${Math.round(r.right)}`);
  }
  const names = panel.querySelectorAll(".book-name, .book-card h4, .book-life-name");
  if (names.length < 60) problems.push(`only ${names.length} names to measure`);
  for (const el of names) {
    const range = document.createRange();
    range.selectNodeContents(el);
    const box = el.getBoundingClientRect();
    for (const r of range.getClientRects()) {
      if (r.width === 0) continue;
      if (r.left < box.left - 0.5 || r.right > box.right + 0.5 || r.left < -0.5 || r.right > width + 0.5) problems.push(`"${el.textContent.trim()}" has a line from ${Math.round(r.left)} to ${Math.round(r.right)} in a box from ${Math.round(box.left)} to ${Math.round(box.right)}`);
    }
  }
  return problems.slice(0, 8);
}

// Runs in the page: what overflows the window of width W in the open Settings panel, and whether the Soft Mode row is the 44 px a finger needs.
function settingsFitProblems([width, label, hint]) {
  const problems = [];
  const doc = document.documentElement;
  if (doc.scrollWidth > width) problems.push(`page scrollWidth ${doc.scrollWidth} > ${width}`);
  const panel = document.querySelector('section.panel[role="dialog"][aria-label="Settings"]');
  if (!panel) return ["no Settings panel"];
  for (const el of panel.querySelectorAll("*")) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.right > width + 0.5) problems.push(`${el.tagName.toLowerCase()}.${el.getAttribute("class") ?? ""} ends at ${Math.round(r.right)}`);
  }
  const row = [...panel.querySelectorAll("label.check")].find((l) => l.textContent.includes(label));
  if (!row) return [...problems, "no Soft Mode row"];
  const h = row.getBoundingClientRect().height;
  if (h < 44) problems.push(`the Soft Mode row is ${h.toFixed(1)} px high (44 needed)`);
  const box = row.querySelector("input").getBoundingClientRect();
  if (box.height < 1 || box.width < 1) problems.push("the checkbox has no size");
  // the hint's lines sit inside its own box (measured with a Range, not the rounded scrollWidth)
  const p = [...panel.querySelectorAll("p.hint")].find((e) => e.textContent.trim() === hint);
  if (!p) return [...problems, "no Soft Mode hint"];
  const range = document.createRange();
  range.selectNodeContents(p);
  const pr = p.getBoundingClientRect();
  for (const r of range.getClientRects()) {
    if (r.width === 0) continue;
    if (r.left < pr.left - 0.5 || r.right > pr.right + 0.5) problems.push(`a hint line ends at ${Math.round(r.right)} in a box ending at ${Math.round(pr.right)}`);
  }
  return problems.slice(0, 6);
}

// ---------- case 15: every place a creature is drawn ----------

// Sootsnarl's iris in the picture of each place: its own red before the switch is turned on, the soft amber after. A picture the cache holds from before the flip, or one drawn without the
// flag, still has the red. Each place: `modes` (the screens that exist in Kid Mode and Adult Mode), `scenario`, `panel` (a panel that covers the picture, so it is closed before Settings open
// and opened again after), `foe` (the place also counts the wild creature's iris), `show` (brings the place up and counts the irises in its picture) and `leave` (how a place that is not closed with its panel's Close button is left).
const IRIS = { red: C.redIris, amber: C.softIris };
const LIVE = 6; // the reads of a place drawn live (irisIn)
const sumRows = (rows) => rows.reduce((total, row) => Object.fromEntries(Object.keys(row).map((k) => [k, (total[k] ?? 0) + row[k]])), {});
// A creature drawn live blinks (0.16 s, then 2.5 to 5.5 s until the next, src/art/idle.ts BLINK) and a blink has no iris (the closed eyes are lid cells only, src/data/face-patterns.json): one read of the Kid habitat after the flip found 0 and 0 in a run. A live place is
// read `samples` times, 100 ms of the page's clock apart, and each colour keeps its largest count: the red of a stale picture and the amber of a redrawn one are each in every sample that is not a blink (a blink spans at most two of the six).
async function irisIn(g, spec, more = {}, samples = 1) {
  let best = null;
  for (let i = 0; i < samples; i++) {
    if (i > 0) await frames(g, 100);
    const rows = await g.page.evaluate(countIn, { ...spec, groups: { ...IRIS, ...more } });
    if (rows.length === 0) throw new Error(`no picture for ${JSON.stringify(spec)}`);
    const now = sumRows(rows);
    best = best ? Object.fromEntries(Object.keys(now).map((k) => [k, Math.max(best[k], now[k])])) : now;
  }
  return best;
}
const clickNamed = (g, name, opts = {}) => g.page.getByRole("button", { name, ...opts }).click({ timeout: 5000 });
const gotoScreen = async (g, label) => {
  await g.page.locator(`button[aria-label="${label}"]`).click({ timeout: 5000 });
  await frames(g, 800);
};
const openBook = async (g) => {
  await clickNamed(g, /^Creature Book/);
  await frames(g, 300);
};
const closePanel = async (g) => {
  await g.page.locator("section.panel .panel-head").getByRole("button", { name: "Close", exact: true }).click({ timeout: 5000 }); // (an open Book card has a Close of its own)
  await frames(g, 300);
};
// The index of the Book's cell for Sootsnarl among all the cells, read while the switch is off (the cell's name then is its real one), kept for the visit after the flip.
async function cellIndex(g) {
  if (g.cell === undefined) {
    g.cell = await g.page.evaluate((name) => [...document.querySelectorAll("li.book-cell")].findIndex((li) => li.querySelector(".book-name")?.textContent === name), "Sootsnarl");
    if (g.cell < 0) throw new Error("no Book cell named Sootsnarl");
  }
  return g.cell;
}
const CELL_FACE = ":scope > img, :scope > button > img"; // the face (the star of a perfect creature is in a strip of its own)

const PLACES = {
  room: {
    modes: BOTH,
    panel: false,
    show: (g) => irisIn(g, { selector: "canvas.room" }, {}, LIVE),
  },
  habitat: {
    modes: BOTH,
    panel: false,
    show: async (g) => {
      await gotoScreen(g, "Habitat");
      return irisIn(g, { selector: "canvas.room" }, {}, LIVE);
    },
  },
  arena: {
    modes: BOTH,
    scenario: "arena",
    panel: false,
    foe: true,
    show: async (g) => {
      if (!g.fighting) {
        await gotoScreen(g, "Arena");
        await clickNamed(g, "Fight a wild creature");
        await frames(g, 1500);
        g.fighting = true;
      }
      return irisIn(g, { selector: "canvas.room" }, { foeRed: C.foeIris }, LIVE);
    },
  },
  // The arena before a fight starts: only the player's creature is drawn (a different picture id from the fight's, src/art/arena.ts).
  "arena-waiting": {
    modes: BOTH,
    scenario: "arena",
    panel: false,
    show: async (g) => {
      if (!g.inArena) {
        await gotoScreen(g, "Arena");
        g.inArena = true;
      }
      return irisIn(g, { selector: "canvas.room" }, {}, LIVE);
    },
  },
  "book-cell": {
    modes: BOTH,
    panel: true,
    show: async (g) => {
      await openBook(g);
      return irisIn(g, { selector: "li.book-cell", nth: await cellIndex(g), inside: CELL_FACE });
    },
  },
  "book-card": {
    modes: ["adult"],
    panel: true,
    show: async (g) => {
      await openBook(g);
      await g.page.locator("#book-cell-sootsnarl").click({ timeout: 5000 });
      await frames(g, 300);
      return irisIn(g, { selector: "#book-card-sootsnarl .book-card-face", inside: "img" });
    },
  },
  "book-life": {
    modes: BOTH,
    panel: true,
    show: async (g) => {
      await openBook(g);
      return irisIn(g, { selector: ".book-life-face", inside: "img" });
    },
  },
  forecast: {
    modes: ["adult"],
    panel: true,
    show: async (g) => {
      await clickNamed(g, /^Growth Forecast/);
      await frames(g, 300);
      return irisIn(g, { selector: ".fc-lead", inside: "img" });
    },
  },
  shop: {
    modes: ["adult"],
    panel: true,
    show: async (g) => {
      await clickNamed(g, "Shop", { exact: true });
      await frames(g, 300);
      await g.page.locator("button.shop-pick", { hasText: /^Knit Cap/ }).click({ timeout: 5000 }); // a hat: the preview then shows the creature wearing it
      await frames(g, 300);
      return irisIn(g, { selector: "canvas.shop-preview" });
    },
  },
  train: {
    modes: ["adult"],
    panel: true,
    show: async (g) => {
      await gotoScreen(g, "Arena");
      await g.page.locator('button[aria-label^="Train"]').click({ timeout: 5000 });
      await frames(g, 300);
      await g.page.locator(".train-picker .btn:nth-child(2)").click({ timeout: 5000 }); // Rhythm Grove, the game that shows the creature's face beside the track
      await frames(g, 100);
      await g.page.locator("section.panel .btn.wide").click({ timeout: 5000 }); // Go
      await frames(g, 100);
      return irisIn(g, { selector: ".rhythm-face", inside: "img" });
    },
    leave: async (g) => {
      await g.page.getByRole("button", { name: "Quit", exact: true }).click({ timeout: 5000 });
      await frames(g, 300);
    },
  },
};
const placeClose = (place) => place.leave ?? closePanel;

function redrawCheck(name) {
  const place = PLACES[name];
  return async (open) => {
    const g = await open(place.scenario ?? "living", false);
    const before = await place.show(g);
    if (!(before.red > 0)) throw new Error(`before the flip: no red iris in the picture (${JSON.stringify(before)})`);
    if (place.foe && !(before.foeRed > 0)) throw new Error(`before the flip: no red iris on the wild creature (${JSON.stringify(before)})`);
    if (before.amber !== 0) throw new Error(`before the flip: amber in the picture already (${JSON.stringify(before)})`);
    if (place.panel) await placeClose(place)(g);
    await flipSoft(g);
    const after = await place.show(g);
    if (after.red !== 0 || (place.foe && after.foeRed !== 0)) throw new Error(`after the flip: the picture still has the red iris (before ${JSON.stringify(before)}, after ${JSON.stringify(after)})`);
    if (!(after.amber > 0)) throw new Error(`after the flip: no amber iris (before ${JSON.stringify(before)}, after ${JSON.stringify(after)})`);
    return `red ${before.red} to ${after.red}, amber ${before.amber} to ${after.amber}${place.foe ? `, the wild creature's red ${before.foeRed} to ${after.foeRed}` : ""}`;
  };
}

// ---------- the checks: each returns a detail string, or throws ----------

const checks = {
  // 3: the checkbox is in Settings, off in a new game, a tap saves it (read from the saved record), it survives a reload, and a second tap turns it off.
  "settings-flip": async (open) => {
    const g = await open("living", false);
    await openSettings(g);
    expectEq(await softChecked(g), false, "the checkbox at the start");
    await tapSoft(g);
    expectEq(await softChecked(g), true, "the checkbox after one tap");
    const saved = await savedGame(g);
    expectEq(saved.settings.softMode, true, "the saved softMode after one tap");
    await g.page.reload();
    await g.page.waitForSelector(READY, { timeout: 20000 });
    await frames(g, 500);
    await openSettings(g);
    expectEq(await softChecked(g), true, "the checkbox after a reload");
    await tapSoft(g);
    expectEq(await softChecked(g), false, "the checkbox after the second tap");
    expectEq((await savedGame(g)).settings.softMode, false, "the saved softMode after the second tap");
    return "off at the start, a tap saves true, a reload keeps it, a second tap saves false";
  },

  // 3 and 30: the row is 44 px high, nothing in the panel passes the window's width, the hint's lines sit in their box.
  "settings-fit": async (open, env) => {
    const g = await open("living", false);
    await openSettings(g);
    expectEq(await settingsPanel(g.page).locator("p.hint", { hasText: W.hint }).count(), 1, "the Soft Mode hint on the page");
    const problems = await g.page.evaluate(settingsFitProblems, [env.w, W.label, W.hint]);
    expectEq(problems, [], "the Settings layout");
    return "the Soft Mode row is at least 44 px high and nothing passes the window";
  },

  // 16: with the switch off, a creature that ran out of care is as it always was: grey at the grave, the tombstone, "has passed away".
  "dead-off": async (open, env) => {
    const g = await open("dead-home", false);
    const { counts: n } = await counts(g, C);
    if (!(n.greyBody > 20 && n.tomb > 20)) throw new Error(`no grey body or no tombstone: ${JSON.stringify(n)}`);
    expectEq([n.plainBody, n.blanket], [0, 0], "plain body pixels and blanket pixels with the switch off");
    expectEq(await deadCard(g), { title: W.offTitle, hint: W.offHint, buttons: ["New egg"] }, "the card");
    expectEq(await ariaOfPicture(g), W.offTitle, "what a screen reader says");
    const text = await pageText(g);
    if (/fell asleep/i.test(text)) throw new Error("the words fell asleep are on the page with the switch off");
    if (env.mode === "adult" && !text.includes(W.offHud)) throw new Error(`the Adult HUD does not say ${W.offHud}`);
    return `grey ${n.greyBody}, tombstone ${n.tomb}, the card and the HUD say passed away`;
  },

  // 17, 19, 21, 23 (the words): with the switch on it is asleep in its bed: no grey, no tombstone, the blanket, and the words say fell asleep and none of the words of loss.
  "dead-on": async (open, env) => {
    const g = await open("dead-home", true);
    const { counts: n } = await counts(g, C);
    if (!(n.plainBody > 20 && n.blanket > 100)) throw new Error(`the body is not drawn plain on a blanket: ${JSON.stringify(n)}`);
    expectEq([n.greyBody, n.tomb, n.sickBody], [0, 0, 0], "grey body, tombstone and sick pixels with the switch on");
    expectEq(await deadCard(g), { title: W.onTitle, hint: W.onHint, buttons: ["New egg"] }, "the card");
    expectEq(await ariaOfPicture(g), W.onTitle, "what a screen reader says");
    const text = await pageText(g);
    const loss = BANNED.exec(text);
    if (loss) throw new Error(`the page says "${loss[0]}"`);
    if (env.mode === "adult" && !text.includes(W.hud)) throw new Error(`the Adult HUD does not say ${W.hud}`);
    if (env.mode === "kid" && text.includes(W.hud)) throw new Error("the Kid header says Fell asleep");
    return `plain body ${n.plainBody}, blanket ${n.blanket}, no grey and no tombstone, the words say fell asleep`;
  },

  // 17b: dead of sickness, soft on: the green of sickness is not on the body either. (With the switch off the grey wins, as it always did.)
  "dead-sick": async (open) => {
    const on = await open("dead-sick", true);
    const a = (await counts(on, C)).counts;
    if (!(a.plainBody > 20)) throw new Error(`no plain body: ${JSON.stringify(a)}`);
    expectEq([a.sickBody, a.greyBody, a.tomb], [0, 0, 0], "sick, grey and tombstone pixels with the switch on");
    expectEq((await deadCard(on)).hint, W.onHintSick, "the hint for sickness");
    const off = await open("dead-sick", false);
    const b = (await counts(off, C)).counts;
    if (!(b.greyBody > 20)) throw new Error(`no grey body with the switch off: ${JSON.stringify(b)}`);
    expectEq(b.sickBody, 0, "sick pixels with the switch off");
    return `soft: plain ${a.plainBody}, no sick tint; off: grey ${b.greyBody}`;
  },

  // 23: the hat it wore is drawn on the creature that fell asleep (a grave has none): the check reads that the crown's gem is in the picture; where the creature lies is dead-bed's.
  "dead-hat": async (open) => {
    const on = await open("dead-hat", true);
    const a = (await counts(on, C)).counts;
    if (!(a.crown >= 1)) throw new Error(`the crown's gem is not drawn: ${JSON.stringify(a)}`);
    const off = await open("dead-hat", false);
    expectEq((await counts(off, C)).counts.crown, 0, "the crown's gem with the switch off");
    return `soft: crown gem ${a.crown} px; off: none`;
  },

  // 17 and 18: the blanket is centred on the bed's own mattress and rests on it, in the starter bed and in a bed moved in Decorate mode, and the moved bed's blanket is exactly two tiles
  // (2 x 24 game pixels) lower than the starter one (the picture's height is one screen, so the camera does not move up or down).
  "dead-bed": async (open, env) => {
    const rows = [];
    const blankets = [];
    for (const scenario of ["dead-home", "dead-bed-moved"]) {
      const g = await open(scenario, true);
      const { counts: n, bounds, width } = await counts(g, C);
      const z = zoomOf(env, width);
      if (!(n.blanket > 100 && n.mattress > 0)) throw new Error(`${scenario}: no blanket or no mattress (${JSON.stringify(n)})`);
      const blanket = bounds.blanket;
      const bed = bounds.mattress;
      const off = (blanket.x0 + blanket.x1) / 2 - (bed.x0 + bed.x1) / 2;
      if (Math.abs(off) > 2 * z) throw new Error(`${scenario}: the blanket's centre is ${off} px from the mattress's (more than ${2 * z})`);
      const gap = bed.y0 - blanket.y1;
      if (gap < 0 || gap > 2 * z + 1) throw new Error(`${scenario}: the blanket's bottom is ${gap} px above the mattress's top (0 to ${2 * z + 1} needed)`);
      blankets.push(blanket);
      rows.push(`${scenario}: blanket ${JSON.stringify(blanket)}`);
    }
    const dy = blankets[1].y0 - blankets[0].y0;
    const z = zoomOf(env, (await counts(await open("dead-home", true), C)).width);
    if (Math.abs(dy - 2 * 24 * z) > 1) throw new Error(`the moved bed's blanket is ${dy} px lower than the starter one, wanted ${2 * 24 * z} (two tiles at zoom ${z})`);
    return `${rows.join("; ")}; the moved bed is ${dy} px lower (two tiles)`;
  },

  // 18b: died on a job (the job stays in the save). Look away with the arrow keys and tap Find. Soft on, Find goes to the bed, where the creature lies when there is no job (the same box round its
  // body as the same scene without the job). Soft off, today's behaviour: Find goes to the job's bubble, so the grave stays out of the picture; the check reads only that no grave, grey body or plain body is in the picture after Find (pinned, so a change is noticed).
  "dead-job": async (open, env) => {
    const tol = 2 * env.dpr;
    const home = await open("dead-home", true);
    const want = (await counts(home, C)).bounds.blanket;
    const on = await open("dead-job", true);
    await panAwayThenFind(on, "ArrowRight");
    const a = await counts(on, C);
    if (!a.bounds.blanket || !want) throw new Error(`soft: no blanket in view after Find (${JSON.stringify(a.counts)})`);
    // The same scene without the job is framed by the same Find rule, so that comparison alone cannot tell the bed from the grave: the grave's middle is at x 180
    // (src/data/home.ts DEAD_TILE column 7: 7 * 24 + 12) and the starter bed's at x 60 (column 1: 1 * 24 + 8, plus half of BED_WIDTH 56), 120 game pixels apart, so the mattress lies
    // wholly inside the picture only when Find goes to the bed.
    const bed = a.bounds.mattress;
    if (!bed || !(bed.x0 > 0 && bed.x1 < a.width - 1)) throw new Error(`soft: after Find the mattress is not wholly in the picture (${JSON.stringify(bed)}, picture ${a.width} px wide)`);
    for (const k of ["x0", "y0", "x1", "y1"]) if (Math.abs(a.bounds.blanket[k] - want[k]) > tol) throw new Error(`soft: after Find the blanket's ${k} is ${a.bounds.blanket[k]}, and ${want[k]} for the same creature that had no job (more than ${tol} px)`);
    const off = await open("dead-job", false);
    await panAwayThenFind(off, "ArrowLeft");
    const b = (await counts(off, C)).counts;
    expectEq([b.greyBody, b.tomb, b.plainBody], [0, 0, 0], "grey body, tombstone and plain body in view after Find with the switch off");
    return `soft: Find lands on the bed (blanket ${JSON.stringify(a.bounds.blanket)}); off: no grave, grey body or plain body in view after Find`;
  },

  // 25: the switch flipped while the card is up: the picture and the words follow each time, and the saved death is untouched.
  "flip-card": async (open) => {
    const g = await open("dead-home", true);
    const death = seedOf("dead-home", g.mode, true).death;
    const state = async () => {
      const n = (await counts(g, C)).counts;
      return { title: (await deadCard(g)).title, grey: n.greyBody > 20, plain: n.plainBody > 20, tomb: n.tomb > 20 };
    };
    expectEq(await state(), { title: W.onTitle, grey: false, plain: true, tomb: false }, "the card at the start (soft)");
    await flipSoft(g);
    expectEq(await state(), { title: W.offTitle, grey: true, plain: false, tomb: true }, "after the switch is turned off");
    let saved = await savedGame(g);
    expectEq([saved.phase, saved.death, saved.settings.softMode], ["dead", death, false], "the saved record with the switch off");
    await flipSoft(g);
    expectEq(await state(), { title: W.onTitle, grey: false, plain: true, tomb: false }, "after the switch is turned on again");
    saved = await savedGame(g);
    expectEq([saved.phase, saved.death, saved.settings.softMode], ["dead", death, true], "the saved record with the switch on again");
    return "the picture and the words follow the switch both ways; phase and death unchanged";
  },

  // 5b: the idle device and the touch, the browser half. A signed-in device (revision 0, not dirty) holding an untouched egg: a tap on the Soft Mode checkbox is a touch, so the cloud record
  // says dirty with the frozen clock as its time, and nothing is sent yet. The game saves 600 ms (of its clock) after a change and the mark is made by that save (src/ui/game.ts, changed()), so the
  // clock is moved 1 s once, after the tap: the 30 s send timer is armed by that save, so it is 29 s away. Not reloaded and not hidden between the tap and the read: that would send the game
  // and clear the mark.
  "touch-cloud": async (open) => {
    const g = await open("egg", false, undefined, { account: { profiles: SOLO, playing: 1 }, pause: true });
    expectEq(await g.page.evaluate(readKv, "cloud"), CLOUD_BEFORE, "the cloud record before the tap");
    expectEq(g.seen.looks >= 1, true, "the start-up look at the account (a signed-in device asks)");
    await openSettings(g);
    expectEq(await softChecked(g), false, "the checkbox before the tap");
    await softLabel(g).click({ timeout: 5000 });
    expectEq(await softChecked(g), true, "the checkbox after the tap");
    await g.page.clock.runFor(1000);
    let after = null;
    for (let i = 0; i < 20; i++) {
      after = await g.page.evaluate(readKv, "cloud");
      if (after && after.dirty) break;
      await g.page.waitForTimeout(100); // real time: the page's own clock is held
    }
    // (savedAt is the page's Date.now, which setFixedTime holds at the start time in openGame: runFor moves only the timers)
    expectEq(after, { ...CLOUD_BEFORE, savedAt: g.t, dirty: true }, "the cloud record after the tap");
    expectEq(g.seen.other, [], "requests other than the look at the account (nothing is sent yet)");
    return `dirty is true and savedAt is the frozen clock (${g.t}) after one tap, nothing sent`;
  },

  // 4: in a kid's profile, with a grown-up's PIN on the account, the Soft Mode checkbox is not in the page until the pad has been passed: a wrong PIN leaves it out, the right one opens Settings.
  gate: async (open) => {
    const g = await open("egg", false, undefined, { account: { profiles: GROWN_UP_AND_KID(), playing: 2 } });
    const pad = g.page.locator('[role="dialog"][aria-label="PIN"]');
    const keys = async (text) => {
      for (const digit of text) await g.page.locator(".pad-keys button", { hasText: new RegExp(`^${digit}$`) }).click({ timeout: 5000 });
    };
    const there = async () => ({ panel: await settingsPanel(g.page).count(), checkbox: await g.page.locator("label.check", { hasText: W.label }).count() });
    await g.page.getByRole("button", { name: "Settings", exact: true }).click({ timeout: 5000 });
    await pad.waitFor({ state: "visible", timeout: 8000 });
    expectEq(await there(), { panel: 0, checkbox: 0 }, "Settings and the checkbox while the pad is up");
    await keys(WRONG_PIN);
    try {
      await g.page.waitForFunction(() => document.querySelectorAll('.pad-dot[data-filled="true"]').length === 0 && document.querySelector('.pad-dots[data-shaking="true"]') !== null, undefined, { timeout: 8000, polling: 100 });
    } catch {
      throw new Error("timed out waiting for the dots to shake and clear after a wrong PIN");
    }
    expectEq([await pad.count(), await there()], [1, { panel: 0, checkbox: 0 }], "the pad, Settings and the checkbox after a wrong PIN");
    await keys(PIN);
    await settingsPanel(g.page).waitFor({ state: "visible", timeout: 8000 });
    expectEq([await pad.count(), await there()], [0, { panel: 1, checkbox: 1 }], "the pad, Settings and the checkbox after the right PIN");
    return "no Settings and no checkbox behind the pad or after a wrong PIN; the right PIN opens Settings with the checkbox";
  },

  // 15b: the picker shows each player's creature with that player's own switch: two players with the same creature, one with Soft Mode on (the picker is only up at the start of a session, so nothing flips
  // under it). The first tile keeps the red iris, the second shows the soft amber.
  "redraw-picker": async (open, env) => {
    const profiles = [{ id: 1, name: "Ann", kind: "adult" }, { id: 2, name: "Ben", kind: "adult" }];
    const g = await open("living", false, undefined, { account: { profiles, playing: null, also: { "save:2": seedOf("living", env.mode, true) } } });
    const tile = (nth) => irisIn(g, { selector: ".who-tile", nth, inside: "img" });
    const [first, second] = [await tile(0), await tile(1)];
    expectEq([first.red > 0, first.amber], [true, 0], "the first tile (Soft Mode off): red iris pixels and amber pixels");
    expectEq([second.red, second.amber > 0], [0, true], "the second tile (Soft Mode on): red iris pixels and amber pixels");
    return `first tile red ${first.red}, amber ${first.amber}; second tile red ${second.red}, amber ${second.amber}`;
  },

  // The picker shows a creature that fell asleep with its eyes shut (docs/soften-plan.md section 7, item 9; the owner asked for it on 2026-12-12). Four players, each with Sootsnarl: awake with the switch off, awake
  // with it on, out of care with it on (it fell asleep), out of care with it off (the room shows its grave; its tile draws the open face, as before). Only the third shuts its eyes: no iris pixel, red or amber, and the lids instead. The counts are literals worked out
  // from the data: a tile is 96 px for the picture's 48 cells, drawn at ceil(96 * 2 / 48) = 4 px a cell side (Pic in src/ui/Icon.tsx), so 16 px a cell; the open look has 16 iris cells (256 px), the closed look has
  // 10 lid cells (a row of five for each eye, adult style in src/data/face-patterns.json: 160 px) and none of the open look's iris.
  "picker-asleep": async (open, env) => {
    const players = [
      { name: "Ann", scenario: "living", soft: false, want: { red: 256, amber: 0, lid: 0 } },
      { name: "Ben", scenario: "living", soft: true, want: { red: 0, amber: 256, lid: 0 } },
      { name: "Cy", scenario: "dead-home", soft: true, want: { red: 0, amber: 0, lid: 160 } },
      { name: "Di", scenario: "dead-home", soft: false, want: { red: 256, amber: 0, lid: 0 } },
    ];
    const profiles = players.map((p, i) => ({ id: i + 1, name: p.name, kind: "adult" }));
    const also = Object.fromEntries(players.slice(1).map((p, i) => [`save:${i + 2}`, seedOf(p.scenario, env.mode, p.soft)]));
    const g = await open(players[0].scenario, players[0].soft, undefined, { account: { profiles, playing: null, also } });
    const seen = [];
    for (const [nth, p] of players.entries()) {
      const got = await irisIn(g, { selector: ".who-tile", nth, inside: "img" }, { lid: C.lid });
      expectEq(got, p.want, `${p.name}'s tile (${p.scenario}, Soft Mode ${p.soft ? "on" : "off"}): red iris, amber iris and lid pixels`);
      seen.push(`${p.name} red ${got.red} amber ${got.amber} lid ${got.lid}`);
    }
    // The tile is a square, and the lying picture is wider than it is tall (isWide in src/art/face.ts): it has the same iris and lid pixels but would be squeezed. A standing picture is 48 cells at 4 px: 192 x 192.
    const shapes = await g.page.evaluate(() => [...document.querySelectorAll(".who-tile img")].map((img) => [img.naturalWidth, img.naturalHeight]));
    expectEq(shapes, players.map(() => [192, 192]), "each tile's picture size in pixels (width, height)");
    return `${seen.join("; ")}; every picture 192 x 192`;
  },

  // 29 (the words): the Book names a raised form by its nickname with Soft Mode on and by its real name with it off, on the cell, its button's name and (Adult Mode) its card; the one form left out of the
  // Book stays "???" (and its card "Not raised yet") whatever the switch says, and never gives its name away.
  "book-names": async (open, env) => {
    const rows = [];
    for (const soft of [true, false]) {
      const g = await open("living", soft, (save) => {
        save.book = save.book.filter((id) => id !== UNRAISED);
      });
      await openBook(g);
      const words = await g.page.evaluate(bookWords);
      const shown = NICKS.filter(([real]) => real.toLowerCase() !== UNRAISED).map(([real, nick]) => (soft ? nick : real));
      const hidden = NICKS.filter(([real]) => real.toLowerCase() !== UNRAISED).map(([real, nick]) => (soft ? real : nick));
      for (const name of shown) expectEq(words.names.filter((n) => n === name).length, 1, `cells named ${name} (soft ${soft})`);
      for (const name of hidden) expectEq(words.names.filter((n) => n === name).length, 0, `cells named ${name} (soft ${soft})`);
      expectEq(words.names.filter((n) => n === "???").length, 1, `cells that read ??? (soft ${soft})`);
      for (const word of ["Murkfang", "Murky"]) {
        if (words.names.includes(word) || words.labels.some((l) => l && l.includes(word))) throw new Error(`the unraised form's ${word} is on the Book (soft ${soft})`);
      }
      if (env.mode === "adult") {
        const nick = (real) => NICKS.find(([r]) => r === real)[1];
        const sooty = soft ? nick("Sootsnarl") : "Sootsnarl";
        expectEq(words.labels.includes(`${sooty}, raised`) || words.labels.some((l) => l && l.startsWith(`${sooty}, raised`)), true, `a cell button named ${sooty} (soft ${soft})`);
        await g.page.locator("#book-cell-sootsnarl").click({ timeout: 5000 });
        await frames(g, 300);
        const card = (await g.page.evaluate(bookWords)).cards;
        expectEq(card.map((c) => [c.label, c.title]), [[sooty, sooty]], `the open card of a raised form (soft ${soft})`);
        await g.page.locator("#book-cell-murkfang").click({ timeout: 5000 });
        await frames(g, 300);
        const dark = (await g.page.evaluate(bookWords)).cards;
        expectEq(dark.map((c) => [c.label, c.title]), [["Not raised yet", "Not raised yet"]], `the open card of the unraised form (soft ${soft})`);
        if (/Murkfang|Murky/.test(dark[0].text)) throw new Error(`the unraised form's card gives its name away (soft ${soft})`);
      }
      rows.push(`soft ${soft}: ${shown.length} raised names as ${soft ? "nicknames" : "real names"}, one ???`);
    }
    return rows.join("; ");
  },

  // 29 (the fit) and 30's way of measuring: with Soft Mode on (the nicknames) the Book's names sit inside their boxes and the window, and the page does not scroll sideways, at every phone width and on the
  // two landscape windows, with a card open in Adult Mode (its title is a name too).
  "book-fit": async (open, env) => {
    const g = await open("living", true);
    await openBook(g);
    if (env.mode === "adult") {
      await g.page.locator("#book-cell-sootsnarl").click({ timeout: 5000 });
      await frames(g, 300);
    }
    const problems = await g.page.evaluate(bookFitProblems, [env.w]);
    expectEq(problems, [], "the Book's layout");
    return `every name inside its box and the window (${env.w} px wide)`;
  },

  // 15 (the evolve scene): in one window, with the clock held: with Soft Mode off the developer panel evolves Sootsnarl (red iris) into Dugling; the scene draws the old form on its own colours for its first 1.4 s
  // (src/art/moment.ts EVOLVE.swap), flickering to white now and then, so the frames sampled (every 100 ms for 1.2 s) have the red iris in some. The switch is turned on, the creature goes back to Sootsnarl
  // (the scene runs out) and is evolved into Dugling again: now no sampled frame has the red and some have the amber (a picture the cache held from before the flip would have the red). The new form fades
  // in under a white tint, so its colours are not exact: that second picture is not visited here.
  "redraw-evolve": async (open) => {
    const g = await open("living", false, undefined, { pause: true });
    const evolveTo = async (label) => {
      await openSettings(g);
      for (let i = 0; i < 7; i++) await g.page.locator("button.version").click({ timeout: 5000 });
      const dev = g.page.locator('[role="dialog"][aria-label="Developer mode"]');
      await dev.waitFor({ state: "visible", timeout: 5000 });
      await dev.locator("label.slider", { hasText: /^Form/ }).locator("select").selectOption({ label });
      await dev.getByRole("button", { name: "Evolve to it", exact: true }).click({ timeout: 5000 });
      await dev.getByRole("button", { name: "Close", exact: true }).click({ timeout: 5000 });
    };
    const sample = async () => {
      let red = 0;
      let amber = 0;
      for (let i = 0; i < 12; i++) {
        await g.page.clock.runFor(100);
        const [n] = await g.page.evaluate(countIn, { selector: "canvas.room", groups: IRIS });
        red = Math.max(red, n.red);
        amber = Math.max(amber, n.amber);
      }
      return { red, amber };
    };
    await evolveTo("Dugling (young)");
    const off = await sample();
    expectEq((await savedGame(g)).creature.formId, "dugling", "the form after the first evolve");
    await g.page.clock.runFor(4000); // the scene runs out (EVOLVE.length is 3 s)
    await flipSoft(g);
    await evolveTo("Sootsnarl (adult)");
    await g.page.clock.runFor(4000);
    expectEq((await savedGame(g)).creature.formId, "sootsnarl", "the form after the evolve back");
    await evolveTo("Dugling (young)");
    const on = await sample();
    expectEq((await savedGame(g)).creature.formId, "dugling", "the form after the last evolve");
    if (!(off.red > 0 && off.amber === 0)) throw new Error(`soft off: the old form's red iris is not in some frame (${JSON.stringify(off)})`);
    if (!(on.red === 0 && on.amber > 0)) throw new Error(`soft on: red in some frame or no amber in any (${JSON.stringify(on)})`);
    return `soft off: red ${off.red}, amber ${off.amber}; soft on: red ${on.red}, amber ${on.amber} (most of any frame)`;
  },

  // 22: a new egg from the soft card works as it always did: a fresh egg, `death` cleared, the card gone.
  "new-egg": async (open) => {
    const g = await open("dead-home", true);
    await g.page.getByRole("button", { name: "New egg", exact: true }).click({ timeout: 5000 });
    await frames(g, 500);
    expectEq(await deadCard(g), null, "the card after New egg");
    const saved = await savedGame(g);
    expectEq([saved.phase, saved.death, saved.creature, saved.settings.softMode], ["egg", null, null, true], "the saved record after New egg");
    return "an egg, death cleared, the card gone, Soft Mode still on";
  },
};

META["redraw-picker"] = { sizes: ONE, modes: BOTH };
META["picker-asleep"] = { sizes: ONE, modes: BOTH };
META["redraw-evolve"] = { sizes: ONE, modes: BOTH };
for (const name of Object.keys(PLACES)) {
  META[`redraw-${name}`] = { sizes: ONE, modes: PLACES[name].modes };
  checks[`redraw-${name}`] = redrawCheck(name);
}
ALL_IDS.push(...Object.keys(META));

async function runCheck(id, env) {
  const track = [];
  const open = (scenario, soft, edit, extra) => openGame(env, scenario, env.mode, soft, track, edit, extra);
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
  if (process.argv.slice(2).join(" ") === "--list") {
    console.log(ALL_IDS.join("\n")); // the check ids, one a line (the mutation runner reads them)
    return 0;
  }
  const args = parseArgs(process.argv.slice(2));
  if (!args.base) throw new Error("--base <url> is required");
  const base = args.base.replace(/\/$/, "");
  const ids = args.only ? args.only.split(",") : ALL_IDS;
  for (const id of ids) if (!ALL_IDS.includes(id)) throw new Error(`unknown check id: ${id}`);
  const modeFilter = args.modes ? args.modes.split(",") : null;
  for (const m of modeFilter ?? []) if (!BOTH.includes(m)) throw new Error(`unknown mode: ${m}`);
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
  const neverRan = ids.filter((id) => ran[id] === 0);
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
