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
const SYNCED_REVISION = 3; // a device that has met the account's game: its record and the account's answer agree on this revision, so the start-up look sends nothing (src/sync/sync.ts planAfterPull)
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
async function stubAccount(page, profiles, server = null) {
  const seen = { looks: 0, other: [] };
  await page.route("**/api/**", (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === "GET" && path === "/api/save") {
      seen.looks += 1;
      return route.fulfill({ json: server ? { revision: server.revision, savedAt: 0, save: server.save } : { revision: 0, savedAt: 0, save: null } });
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
// and `also` ({ "save:2": save }) holds the other players' games. `account.synced`: the account's game is this one at the same revision (the device's record says SYNCED_REVISION, not dirty), so a touched game is not sent at start-up.
// `extra.random`: Math.random answers this number in every page of the context (the seed of a visit, src/ui/game.ts meetRand). `extra.pause`: the clock is held after the load, so it moves only under runFor (the frames of the first seconds are not run).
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
  if (extra.random !== undefined) await context.addInitScript((r) => { Math.random = () => r; }, extra.random);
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
  const seen = account ? await stubAccount(page, account.profiles, account.synced ? { revision: SYNCED_REVISION, save } : null) : null;
  await page.goto(stub);
  if (account) {
    const saveKey = account.playing === null || account.playing === account.profiles[0].id ? "save" : `save:${account.playing}`;
    await page.evaluate(seedKv, { [saveKey]: save, ...(account.also ?? {}), cloud: account.synced ? { ...CLOUD_BEFORE, revision: SYNCED_REVISION } : CLOUD_BEFORE, profiles: { username: CLOUD_USER, list: account.profiles } });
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
        const word = soft ? "met" : "raised"; // Soft Mode's Book says "met" (docs/befriend-plan.md decision 8)
        expectEq(words.labels.includes(`${sooty}, ${word}`) || words.labels.some((l) => l && l.startsWith(`${sooty}, ${word}`)), true, `a cell button named ${sooty} (soft ${soft})`);
        await g.page.locator("#book-cell-sootsnarl").click({ timeout: 5000 });
        await frames(g, 300);
        const card = (await g.page.evaluate(bookWords)).cards;
        expectEq(card.map((c) => [c.label, c.title]), [[sooty, sooty]], `the open card of a raised form (soft ${soft})`);
        await g.page.locator("#book-cell-murkfang").click({ timeout: 5000 });
        await frames(g, 300);
        const dark = (await g.page.evaluate(bookWords)).cards;
        const darkWords = soft ? "Not met yet" : "Not raised yet";
        expectEq(dark.map((c) => [c.label, c.title]), [[darkWords, darkWords]], `the open card of the unraised form (soft ${soft})`);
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

// ---------- befriending visitors (docs/befriend-plan.md sections 4 and 5) ----------

// The seed of a visit is Math.random() (src/ui/game.ts meetRand), so these pages get a Math.random that always answers 0.15. A probe (scratch-only) ran the plan's rules on that seed for the
// `visit` save's Sootsnarl: the visitor is Fogsag, and three right offers in a row are wished Chicken, Syrup, Corn. Fogsag's iris is #4a5a74 (palette I of its form), a colour that neither
// Sootsnarl's picture (soft amber) nor the arena holds, so a pixel of it in the picture is the visitor's.
const VISIT_SEED = 0.15;
const VISIT = {
  who: "Fogsag",
  iris: "#4a5a74",
  wishes: ["Chicken", "Syrup", "Corn"],
  tray: ["Pellets", "Chicken", "Corn", "Syrup", "Treat"], // the creature's tray: pellets, its field's three foods, the treat (never wished)
};
// The wish bubble: 12 x 12 game pixels at (88, 48) in the arena's 128 x 128 picture (the foe's x, 94, less 6; the visitor's feet, 112, less its 48 rows and 16: drawVisitor in src/art/arena.ts). The food's
// 8 x 8 icon is drawn inside it. BUBBLE_CELLS: the cells of each colour in each food's icon (the rows in src/art/sprites.ts, counted by a probe); a food's pixels in the box are its cells times the scale squared.
const BUBBLE_BOX = [88, 48, 100, 60];
const BUBBLE_COLOURS = { yellow: ["#ffd25a"], orange: ["#f08a24"], brown: ["#8a5a3a"], cream: ["#f5e6c8"], green: ["#5cb85c"], dark: ["#5e3a22"] };
const BUBBLE_CELLS = {
  Pellets: { yellow: 18, orange: 6 },
  Chicken: { yellow: 5, orange: 15, brown: 16, cream: 6 },
  Corn: { yellow: 16, orange: 4, green: 12 },
  Syrup: { yellow: 1, orange: 15, brown: 4, cream: 18, dark: 4 },
};
// The forms the `visit-book` save has only met (gen-saves-soft.ts META): a kid and a young of the Land and the wild creature of the `arena` saves, with the nickname Soft Mode gives it; the Land's secret adult
// is behind the young. Its recipe's steps are blip, pebblin, sporeling, mossmantle (src/data/recipes).
const MET = [["pebblin", "Pebblin", "Pebblin"], ["sporeling", "Sporeling", "Sporeling"], ["spitewing", "Spitewing", "Buzzy"]];
const SECRET = "mossmantle";
const SECRET_HINT = "A secret form. It grows from a creature you have not raised yet.";
// The Kid Book's hints for the `visit-book` save, which has raised 4 forms (Sootsnarl's line) and only met the three of MET: a hint is shown for a cell that is not shown and whose parent is RAISED, so the forms that could
// grow from a met one have none. Worked out from the saved game with `hintFor` over `bookIds()` (scratch probe, not kept): 8 with Soft Mode on; with it off the met kid
// Pebblin is not shown, so its cell has its hint too. With the hints read from the met forms as well there would be 16 on.
const HINTS_ON = ["Take a baby to the Water", "Feed it lots of corn", "Feed it lots of syrup", "Pellets only, or an even mix", "Perfect care", "Good care", "Neglect it", "Leave a baby or kid alone for hours"];
const HINTS_OFF = ["Take a baby to the Land", ...HINTS_ON];
// Adult Mode's "Next to find" line reads the raised forms: the first form not raised is the Land's kid, Pebblin, which the save only met (with the met forms read too it would be the young Cragpup).
const NEXT_LINE = "Next to find: a kid in the Land.";

// Runs in the page: the pixels of each group's colours (fully opaque ones) inside a box of the picture, the box in game pixels (the arena's picture is 128 x 128 of them), and the picture's scale.
function countBox({ box, groups }) {
  const canvas = document.querySelector("canvas.room");
  if (!canvas) throw new Error("no room canvas");
  const scale = canvas.width / 128;
  const [x0, y0, x1, y1] = box.map((v) => Math.round(v * scale));
  const data = canvas.getContext("2d").getImageData(x0, y0, x1 - x0, y1 - y0).data;
  const key = (hex) => (parseInt(hex.slice(1, 3), 16) << 16) | (parseInt(hex.slice(3, 5), 16) << 8) | parseInt(hex.slice(5, 7), 16);
  const sets = Object.fromEntries(Object.entries(groups).map(([name, list]) => [name, new Set(list.map(key))]));
  const counts = Object.fromEntries(Object.keys(groups).map((name) => [name, 0]));
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] !== 255) continue;
    const k = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    for (const [name, set] of Object.entries(sets)) if (set.has(k)) counts[name] += 1;
  }
  return { counts, scale };
}

// Runs in the page: the words in the dock under the picture (every text node, none of the hidden status line's), or null when there is no dock.
function dockWords() {
  const dock = document.querySelector(".actions");
  if (!dock) return null;
  const words = [];
  const walker = document.createTreeWalker(dock, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent.trim();
    if (text && !node.parentElement.closest(".pad-status")) words.push(text);
  }
  return words;
}

// Runs in the page: the words of the page outside the dock and the picture (the Adult HUD's lines among them).
function textOutsideDock() {
  const copy = document.body.cloneNode(true);
  for (const el of copy.querySelectorAll(".actions, canvas, script, style")) el.remove();
  return copy.textContent.replace(/\s+/g, " ").trim();
}

// Runs in the page: the idle bar's buttons (the row Fight, Train and Visit share), each with its name and its box.
function barButtons() {
  const group = document.querySelector(".trainbtns");
  const buttons = [...document.querySelectorAll(".trainbtns button")].map((b) => {
    const r = b.getBoundingClientRect();
    return { name: b.getAttribute("aria-label"), disabled: b.getAttribute("aria-disabled"), w: r.width, h: r.height, left: r.left, right: r.right };
  });
  return { three: group ? group.classList.contains("three") : false, buttons };
}

// Runs in the page: what overflows or is clipped in the dock under the picture (the idle bar, the visit bar or the friend card): the page's scrollWidth, every element past the window or outside the dock,
// a button smaller than the 44 px a finger needs, a word with a line outside its own box (a Range, not the rounded scrollWidth), and the hearts (three, each with a size).
function dockProblems([width, hearts]) {
  const problems = [];
  if (document.documentElement.scrollWidth > width) problems.push(`page scrollWidth ${document.documentElement.scrollWidth} > ${width}`);
  const dock = document.querySelector(".actions");
  if (!dock) return ["no dock"];
  const box = dock.getBoundingClientRect();
  for (const el of dock.querySelectorAll("*")) {
    if (el.closest(".pad-status")) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    const what = `${el.tagName.toLowerCase()}.${el.getAttribute("class") ?? ""}`;
    if (r.left < -0.5 || r.right > width + 0.5) problems.push(`${what} runs from ${Math.round(r.left)} to ${Math.round(r.right)} in a window ${width} wide`);
    else if (r.left < box.left - 0.5 || r.right > box.right + 0.5) problems.push(`${what} runs from ${Math.round(r.left)} to ${Math.round(r.right)} outside the dock (${Math.round(box.left)} to ${Math.round(box.right)})`);
  }
  for (const b of dock.querySelectorAll("button")) {
    const r = b.getBoundingClientRect();
    if (r.height < 44 || r.width < 44) problems.push(`${b.getAttribute("aria-label")} is ${r.width.toFixed(1)} x ${r.height.toFixed(1)} px (44 needed)`);
  }
  for (const el of dock.querySelectorAll(".word, .friend-name")) {
    const range = document.createRange();
    range.selectNodeContents(el);
    const own = el.getBoundingClientRect();
    for (const r of range.getClientRects()) {
      if (r.width === 0) continue;
      if (r.left < own.left - 0.5 || r.right > own.right + 0.5 || r.right > width + 0.5) problems.push(`"${el.textContent.trim()}" has a line from ${Math.round(r.left)} to ${Math.round(r.right)} in a box from ${Math.round(own.left)} to ${Math.round(own.right)}`);
    }
  }
  const shown = [...dock.querySelectorAll(".hearts")].filter((h) => h.getBoundingClientRect().width > 0);
  for (const h of shown) {
    const cells = [...h.querySelectorAll(".heart")];
    if (cells.length !== hearts || cells.some((c) => c.getBoundingClientRect().width < 1)) problems.push(`the hearts: ${cells.length} cells, wanted ${hearts}, each with a size`);
  }
  if (shown.length === 0 && dock.querySelector(".hearts")) problems.push("the hearts have no size");
  return problems.slice(0, 8);
}

const dockHeight = (g) => g.page.evaluate(() => Math.round(document.querySelector(".actions").getBoundingClientRect().height * 10) / 10);
const visitButton = (g) => g.page.getByRole("button", { name: "Visit a wild creature", exact: true });
const fightButton = (g) => g.page.getByRole("button", { name: "Fight a wild creature", exact: true });
const leaveButton = (g) => g.page.getByRole("button", { name: "Leave the visit", exact: true });
const offerButton = (g, food) => g.page.getByRole("button", { name: `Offer ${food}`, exact: true });
const friendCard = (g) => g.page.locator("button.result.friend");
const heartsLit = (g) => g.page.locator('.hearts .heart[data-lit="true"]').count();
const statusLine = async (g) => (await g.page.locator('.pad-status[role="status"]').first().textContent()).trim();
const foodButtons = (g) => g.page.locator("button.food-offer").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
const focused = (g) => g.page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.tagName ?? null);
const wishLine = (food) => `${VISIT.who} would like ${food}.`;
const startVisit = async (g) => {
  await visitButton(g).click({ timeout: 5000 });
  await frames(g, 300);
};
const offer = async (g, food) => {
  await offerButton(g, food).click({ timeout: 5000 });
  await frames(g, 300);
};
// The offers that give n hearts: the wished food each time, in the order the probe found.
const rightOffers = async (g, n) => {
  for (let i = 0; i < n; i++) await offer(g, VISIT.wishes[i]);
};
const pictureRect = (g) =>
  g.page.evaluate(() => {
    window.scrollTo(0, 0);
    const r = document.querySelector("canvas.room").getBoundingClientRect();
    return [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 10) / 10);
  });
// The picture's pixels of the visitor's iris colour, read LIVE times 100 ms apart and the largest kept (a creature drawn live blinks, and a blink has no iris).
async function visitorIn(g) {
  let best = null;
  for (let i = 0; i < LIVE; i++) {
    if (i > 0) await frames(g, 100);
    const r = await counts(g, { iris: [VISIT.iris] });
    if (best === null || r.counts.iris > best.counts.iris) best = r;
  }
  return best;
}
// The wish bubble shows this food: each colour's pixels in the bubble's box are the food's cells of that colour times the scale squared.
async function expectBubble(g, food, what) {
  const { counts: got, scale } = await g.page.evaluate(countBox, { box: BUBBLE_BOX, groups: BUBBLE_COLOURS });
  if (!Number.isInteger(scale) || scale < 1) throw new Error(`${what}: the picture's scale is ${scale}, not a whole number`);
  const want = Object.fromEntries(Object.keys(BUBBLE_COLOURS).map((k) => [k, (BUBBLE_CELLS[food][k] ?? 0) * scale * scale]));
  expectEq(got, want, `${what}: the bubble's pixels of each colour (scale ${scale}) for ${food}`);
}
// The wish bubble is gone: none of the food colours is in its box (a visitor that is a friend has what it wanted).
async function expectNoBubble(g, what) {
  const { counts: got } = await g.page.evaluate(countBox, { box: BUBBLE_BOX, groups: BUBBLE_COLOURS });
  expectEq(got, Object.fromEntries(Object.keys(BUBBLE_COLOURS).map((k) => [k, 0])), `${what}: the bubble's pixels of each colour (none)`);
}
// Taps the friend card with a real click.
const tapCard = async (g) => {
  await friendCard(g).click({ timeout: 5000 });
  await frames(g, 100);
};
// Presses a key (Tab, or Shift+Tab) until the focused element has this name, at most 80 times.
async function tabTo(g, name, key = "Tab") {
  for (let i = 0; i < 80; i++) {
    if ((await focused(g)) === name) return;
    await g.page.keyboard.press(key);
  }
  throw new Error(`${key} never reached ${name} (focus is on ${await focused(g)})`);
}

Object.assign(checks, {
  // 1, 2 and 13 (the bar): with Soft Mode on the idle bar holds Fight and Visit (and Train in Adult Mode), every button 44 px or more and inside the window; with it off there is no Visit and the bar is the old one (Kid:
  // the wide Fight button alone; Adult: Fight and Train in the two-column row). A refused Visit (a creature on a job, one that is sick) starts nothing and shows a picture of its own in both modes, and says so
  // with aria-disabled.
  "visit-bar": async (open, env) => {
    const adult = env.mode === "adult";
    const on = await open("visit", true);
    await gotoScreen(on, "Arena");
    const bar = await on.page.evaluate(barButtons);
    expectEq(
      bar.buttons.map((b) => b.name),
      adult ? ["Fight a wild creature", "Train: play a training game", "Visit a wild creature"] : ["Fight a wild creature", "Visit a wild creature"],
      "the idle bar's buttons with Soft Mode on",
    );
    expectEq(bar.three, adult, "the idle row is the three-button row (Adult Mode only)");
    const small = bar.buttons.filter((b) => b.h < 44 || b.w < 44 || b.left < -0.5 || b.right > env.w + 0.5);
    expectEq(small, [], `buttons under 44 px or outside the window (${env.w} px wide)`);
    expectEq(bar.buttons.map((b) => b.disabled), bar.buttons.map(() => null), "aria-disabled on a creature that may visit");
    const off = await open("visit", false);
    await gotoScreen(off, "Arena");
    expectEq(await visitButton(off).count(), 0, "Visit buttons with Soft Mode off");
    expectEq(await fightButton(off).count(), 1, "Fight buttons with Soft Mode off");
    if (adult) {
      const row = await off.page.evaluate(barButtons);
      expectEq([row.three, row.buttons.map((b) => b.name)], [false, ["Fight a wild creature", "Train: play a training game"]], "the Adult row with Soft Mode off");
    } else {
      expectEq([await off.page.locator("button.btn.wide.fight").count(), await off.page.locator(".trainbtns").count()], [1, 0], "the Kid bar with Soft Mode off (the wide Fight button alone)");
    }
    const refusals = {
      job: (save) => {
        save.creature.job = { spot: "meadow", startedAt: save.lastSimulatedAt - 10 * 60_000, endsAt: save.lastSimulatedAt + 6 * 3_600_000 };
      },
      sick: (save) => {
        save.creature.sick = true;
      },
    };
    const pictures = {};
    for (const [why, edit] of Object.entries(refusals)) {
      const g = await open("visit", true, edit);
      await gotoScreen(g, "Arena");
      expectEq((await g.page.evaluate(barButtons)).buttons.find((b) => b.name === "Visit a wild creature").disabled, "true", `aria-disabled on Visit for a creature that is ${why}`);
      await visitButton(g).click({ timeout: 5000, force: true }); // (aria-disabled is for a screen reader: the button still takes the tap, and Playwright would wait for it to be "enabled")
      await frames(g, 200);
      expectEq([await leaveButton(g).count(), await g.page.locator(".hearts").count()], [0, 0], `a visit bar after a Visit tap for a creature that is ${why}`);
      pictures[why] = await g.page.locator(".note img").evaluateAll((els) => els.map((e) => e.getAttribute("src")));
      expectEq(pictures[why].length, 1, `pictures in the note row after a refused Visit (${why})`);
    }
    if (pictures.job[0] === pictures.sick[0]) throw new Error("the refusals for a job and for sickness show the same picture");
    return "Visit with Fight (and Train); none with Soft Mode off; refused taps show a picture each and start nothing";
  },

  // 4, 6, 11 and 15 (the play): a whole visit with real taps. Wrong, right, a double tap, the third; the bubble's food, the hearts and the status line at each step; the pay (read back from the saved game: +10
  // happiness from 50, 5 coins once, one log line, the form in `met`); the friend card and its guard (a tap about 300 ms after it appears does nothing, one about 1200 ms after closes it); a repeat of the same
  // visitor pays happiness only. Kid Mode shows no word in the dock; Adult Mode shows Fight, Train, Visit, then Leave, then the visitor's name; the page outside the dock reads the same before a visit and at its start (the numbers beside the Arena line change when it finishes).
  "visit-play": async (open, env) => {
    const adult = env.mode === "adult";
    const g = await open("visit", true, (save) => {
      save.creature.stats.happiness = 50;
    }, { random: VISIT_SEED });
    const coins = g.save.coins;
    await gotoScreen(g, "Arena");
    const words = async (want, what) => expectEq(await g.page.evaluate(dockWords), want, `the words in the dock ${what}`);
    const outside = await g.page.evaluate(textOutsideDock);
    await words(adult ? ["Fight", "Train", "Visit"] : [], "before a visit");
    await startVisit(g);
    expectEq([await heartsLit(g), await statusLine(g), await foodButtons(g)], [0, wishLine("Chicken"), VISIT.tray.map((f) => `Offer ${f}`)], "the start of a visit: lit hearts, the status line, the tray");
    await expectBubble(g, "Chicken", "at the start");
    await words(adult ? ["Leave"] : [], "during a visit");
    expectEq(await g.page.evaluate(textOutsideDock), outside, "the words outside the dock during a visit");
    await offer(g, "Pellets"); // a wrong food
    expectEq([await heartsLit(g), await statusLine(g)], [0, "No, thank you."], "after a wrong offer");
    await expectBubble(g, "Chicken", "after a wrong offer");
    await offer(g, "Chicken");
    expectEq([await heartsLit(g), await statusLine(g)], [1, `1 of 3 hearts. ${wishLine("Syrup")}`], "after the first right offer");
    await expectBubble(g, "Syrup", "after the first right offer");
    await offerButton(g, "Syrup").dblclick({ timeout: 5000 }); // a double tap: the first tap is right, and the next wish differs, so the second is wrong
    await frames(g, 300);
    expectEq([await heartsLit(g), await offerButton(g, "Corn").count()], [2, 1], "after a double tap on the wanted food (one heart)");
    await expectBubble(g, "Corn", "after the second right offer");
    await offerButton(g, "Corn").dblclick({ timeout: 5000 }); // the third heart as a double tap: one friend, and the second tap must not put the card away unseen
    await frames(g, 300);
    expectEq([await friendCard(g).count(), await leaveButton(g).count(), await heartsLit(g)], [1, 0, 3], "the friend card, the bar and the lit hearts after the third offer");
    expectEq(await friendCard(g).getAttribute("aria-label"), `${VISIT.who} is your friend. Tap to continue.`, "the friend card's name");
    await words(adult ? [VISIT.who] : [], "on the friend card");
    await expectNoBubble(g, "with the friend card up");
    expectEq((await g.page.evaluate(textOutsideDock)).includes("Arena · rung 1 of 5"), adult, "the Adult HUD's Arena line with the card up (a finish changes the numbers beside it: the creature's mood and the Book's share)");
    await tapCard(g); // about 300 ms after it appeared: the guard keeps it (600 ms)
    expectEq(await friendCard(g).count(), 1, "the friend card after a tap about 300 ms after it appeared");
    await frames(g, 900);
    await tapCard(g); // about 1200 ms after: it closes
    expectEq([await friendCard(g).count(), await visitButton(g).count()], [0, 1], "the friend card and the Visit button after a tap about 1200 ms after the card appeared");
    let saved = await savedGame(g);
    expectEq([saved.creature.stats.happiness, saved.coins, saved.met], [60, coins + 5, ["fogsag"]], "happiness, coins and met after the first friendship");
    expectEq(saved.log.filter((e) => e.text === "Made friends with Fogsag").length, 1, "log lines about the friendship");
    // the same visitor again (the generator is forced): it came to visit again and pays happiness only
    await startVisit(g);
    await rightOffers(g, 3);
    expectEq(await friendCard(g).getAttribute("aria-label"), `${VISIT.who} came to visit again. Tap to continue.`, "the friend card of a repeat visit");
    await frames(g, 700);
    await tapCard(g);
    expectEq(await visitButton(g).count(), 1, "the Visit button after the repeat visit's card");
    saved = await savedGame(g);
    expectEq([saved.creature.stats.happiness, saved.coins, saved.met, saved.log.filter((e) => e.text === "Made friends with Fogsag").length], [70, coins + 5, ["fogsag"], 1], "happiness, coins, met and log lines after a repeat visit");
    return "wrong, right, a double tap, the third; bubble and status at each step; +10 happiness, 5 coins once, one log line; the card guard at 300 and 1200 ms; a repeat pays happiness only";
  },

  // 5, 14 (the touch): the touch-cloud pattern. A signed-in device whose record agrees with the account's game. A visit that is started, played and left marks nothing and changes no saved byte; a finished one
  // marks the record (dirty, with the frozen clock as its time) and sends nothing yet.
  "visit-touch": async (open) => {
    const synced = { ...CLOUD_BEFORE, revision: SYNCED_REVISION };
    const g = await open("visit", true, undefined, { account: { profiles: SOLO, playing: 1, synced: true }, pause: true, random: VISIT_SEED });
    expectEq(await g.page.evaluate(readKv, "cloud"), synced, "the cloud record before anything");
    await gotoScreen(g, "Arena");
    const read = async () => {
      await g.page.clock.runFor(1000);
      await g.page.waitForTimeout(300); // real time: the page's own clock is held
      return g.page.evaluate(readKv, "cloud");
    };
    const savedBefore = await savedGame(g);
    expectEq(await read(), synced, "the cloud record after going to the Arena");
    await startVisit(g);
    await offer(g, "Pellets");
    await offer(g, "Chicken");
    await offer(g, "Pellets");
    await leaveButton(g).click({ timeout: 5000 });
    await frames(g, 300);
    expectEq(await read(), synced, "the cloud record after a visit that was started, played and left");
    expectEq(await savedGame(g), savedBefore, "the saved game after a visit that was started, played and left");
    await startVisit(g);
    await rightOffers(g, 3);
    await g.page.clock.runFor(1000);
    let after = null;
    for (let i = 0; i < 20; i++) {
      after = await g.page.evaluate(readKv, "cloud");
      if (after && after.dirty) break;
      await g.page.waitForTimeout(100);
    }
    expectEq(after, { ...synced, savedAt: g.t, dirty: true }, "the cloud record after a finished visit");
    expectEq(g.seen.other, [], "requests other than the look at the account (nothing is sent yet)");
    return `unmarked after a visit that was left (the saved game unchanged); dirty with savedAt ${g.t} after a finished one; nothing sent`;
  },

  // 8 (the Book): the `visit-book` save has raised Sootsnarl's line and only met a kid and a young of the Land and a wild adult. Soft Mode on: they are found cells with their names (the wild adult by its
  // nickname), the count line says "N of 68 creatures met" (N from the save: the raised and the met without repeats), in Adult Mode the cells say "<name>, met" and the cards say "You met this one" for a
  // met one and "Raised" for a raised one, and the Land's secret adult stays hidden behind its met young (no recipe steps, the hint, "Not met yet"). Soft Mode off: the same save shows the old Book.
  "visit-book": async (open, env) => {
    const adult = env.mode === "adult";
    const rows = [];
    for (const soft of [true, false]) {
      const g = await open("visit-book", soft);
      const raised = g.save.book;
      expectEq(raised.length, 4, "the visit-book save has raised four forms (the hint and Next to find literals are worked out for them)");
      const reads = new Set([...raised, ...(soft ? g.save.met : [])]).size;
      await openBook(g);
      const words = await g.page.evaluate(bookWords);
      expectEq(words.names.filter((n) => n === "???").length, 68 - reads, `cells that read ??? (soft ${soft})`);
      for (const [, real, nick] of MET) {
        const shown = soft ? nick : real;
        expectEq(words.names.filter((n) => n === shown).length, soft ? 1 : 0, `cells named ${shown} (soft ${soft})`);
        if (!soft && words.names.includes(nick)) throw new Error(`the met form's nickname ${nick} is on the Book with Soft Mode off`);
      }
      const line = await g.page.locator("section.panel p.hint").first().textContent();
      expectEq(line.replace(/\s+/g, " ").trim().startsWith(soft ? `${reads} of 68 creatures met` : `${raised.length} of 68 creatures raised`), true, `the count line (soft ${soft}): ${oneLine(line)}`);
      if (!adult) {
        const hints = await g.page.locator("section.panel .book-hint").allTextContents();
        expectEq([...hints].sort(), [...(soft ? HINTS_ON : HINTS_OFF)].sort(), `the hints on the Book's cells (soft ${soft}): a met form's children get none`);
      } else {
        const next = (await g.page.locator("section.panel .book-next").textContent()).replace(/\s+/g, " ").trim();
        expectEq(next.startsWith(NEXT_LINE), true, `Next to find (soft ${soft}): ${oneLine(next)}`);
      }
      if (adult) {
        for (const [, real, nick] of MET) {
          const found = words.labels.filter((l) => l && l.startsWith(soft ? `${nick}, ` : `${real}, `));
          expectEq(found, soft ? [`${nick}, met`] : [], `cell buttons named ${soft ? nick : real} (soft ${soft})`);
        }
        const card = async (id) => {
          await g.page.locator(`#book-cell-${id}`).click({ timeout: 5000 });
          await frames(g, 300);
          return (await g.page.evaluate(bookWords)).cards;
        };
        const met = await card("pebblin");
        expectEq(met.map((c) => c.title), [soft ? "Pebblin" : "Not raised yet"], `the card of the met-only form (soft ${soft})`);
        if (soft) {
          if (!met[0].text.includes("You met this one") || met[0].text.includes("Raised")) throw new Error(`the met-only form's card does not say "You met this one" alone: ${oneLine(met[0].text)}`);
          const own = await card("sootsnarl");
          if (!own[0].text.includes("Raised") || own[0].text.includes("You met this one")) throw new Error(`the raised form's card does not say "Raised" alone: ${oneLine(own[0].text)}`);
        }
        const secret = await card(SECRET);
        expectEq(secret.map((c) => c.title), [soft ? "Not met yet" : "Not raised yet"], `the card of the secret adult (soft ${soft})`);
        if (!secret[0].text.includes(SECRET_HINT)) throw new Error(`the secret adult's card does not give its hint: ${oneLine(secret[0].text)}`);
        expectEq(await g.page.locator(".book-card .book-step").count(), 0, `recipe steps on the secret adult's card (soft ${soft}): its parent was only met`);
      }
      if (soft) expectEq(await g.page.evaluate(bookFitProblems, [env.w]), [], "the Book's layout with the met forms");
      rows.push(`soft ${soft}: ${reads} read, ${68 - reads} ???`);
    }
    return rows.join("; ");
  },

  // 9 (the picture and the dock): before the visit the picture holds no pixel of the visitor's iris colour and the dock has no hearts; during it the picture holds some (read six times 100 ms apart, the largest
  // kept), all in the right half where a foe stands, and the wish bubble shows the food; the dock (idle bar, visit bar, friend card) overflows nothing, clips nothing and keeps every button at 44 px; and the
  // picture is in the same place in all three. The check fails on zero.
  "visit-fit": async (open, env) => {
    const g = await open("visit", true, undefined, { random: VISIT_SEED });
    await gotoScreen(g, "Arena");
    const idle = await pictureRect(g);
    const idleHeight = await dockHeight(g);
    if (!(idleHeight > 0)) throw new Error(`the idle dock is ${idleHeight} px high`);
    expectEq((await visitorIn(g)).counts.iris, 0, "pixels of the visitor's iris colour before the visit");
    expectEq(await g.page.evaluate(dockProblems, [env.w, 3]), [], "the idle bar's layout");
    await startVisit(g);
    expectEq(await dockHeight(g), idleHeight, "the dock's height during a visit");
    expectEq(await pictureRect(g), idle, "the picture's place during a visit");
    const seen = await visitorIn(g);
    if (!(seen.counts.iris >= 20)) throw new Error(`the visitor is not drawn: ${seen.counts.iris} pixels of ${VISIT.iris}`);
    if (!(seen.bounds.iris.x0 >= seen.width / 2)) throw new Error(`the visitor's pixels start at x ${seen.bounds.iris.x0} in a picture ${seen.width} wide (a foe stands in the right half)`);
    await expectBubble(g, "Chicken", "at the start");
    expectEq(await g.page.evaluate(dockProblems, [env.w, 3]), [], "the visit bar's layout");
    await rightOffers(g, 3);
    expectEq(await friendCard(g).count(), 1, "the friend card after three right offers");
    expectEq(await dockHeight(g), idleHeight, "the dock's height with the friend card up");
    expectEq(await pictureRect(g), idle, "the picture's place with the friend card up");
    expectEq(await g.page.evaluate(dockProblems, [env.w, 3]), [], "the friend card's layout");
    await frames(g, 700);
    await tapCard(g);
    expectEq(await dockHeight(g), idleHeight, "the dock's height after the card");
    expectEq(await pictureRect(g), idle, "the picture's place after the card");
    expectEq((await visitorIn(g)).counts.iris, 0, "pixels of the visitor's iris colour after the visit");
    return `the visitor's pixels 0, then ${seen.counts.iris}, then 0; the picture at ${JSON.stringify(idle)} and the dock ${idleHeight} px high in every state; the dock fits at ${env.w} px`;
  },

  // 12 (the ends): each way a visit stops. Soft Mode turned off with a visit open at 2 hearts (Settings opened and closed with it still on leaves the visit open); the creature put to sleep (the clock moved
  // past bedtime); the Arena left and come back to; Leave; the friend card closed; a reload. Each time the next visit starts at 0 hearts, or none can start. (A creature that goes on a job during a visit is
  // not tried here: the Arena's only way to a job is to leave it, which ends the visit anyway; the unit test covers the end by job.)
  "visit-ends": async (open, env) => {
    const rows = [];
    const fresh = async (edit) => {
      const g = await open("visit", true, edit, { random: VISIT_SEED });
      await gotoScreen(g, "Arena");
      await startVisit(g);
      await rightOffers(g, 2);
      expectEq([await heartsLit(g), await offerButton(g, "Corn").count()], [2, 1], "a visit at 2 hearts");
      return g;
    };
    const newVisitAtZero = async (g, what) => {
      expectEq([await leaveButton(g).count(), await friendCard(g).count()], [0, 0], `${what}: the visit bar or the card is still up`);
      await startVisit(g);
      expectEq([await heartsLit(g), await statusLine(g)], [0, wishLine("Chicken")], `${what}: the next visit's hearts and wish`);
    };
    // Settings opened and closed with Soft Mode still on: the visit stays; Soft Mode turned off: it ends, and with it back on the next visit starts at 0.
    let g = await fresh();
    await openSettings(g);
    await closeSettings(g);
    expectEq([await heartsLit(g), await leaveButton(g).count(), await offerButton(g, "Corn").count()], [2, 1, 1], "after Settings were opened and closed (Soft Mode still on)");
    await flipSoft(g);
    expectEq([await leaveButton(g).count(), await visitButton(g).count(), await fightButton(g).count()], [0, 0, 1], "after Soft Mode was turned off: no visit bar, no Visit button, Fight there");
    await flipSoft(g);
    await newVisitAtZero(g, "Soft Mode off and on");
    expectEq((await savedGame(g)).met, [], "met after visits that were never finished");
    rows.push("Settings keep it, Soft Mode off ends it");
    // The clock moved past bedtime (8 pm: the save is at 3 pm): the creature falls asleep, the visit ends, and a Visit tap shows a picture and starts nothing.
    g = await fresh();
    await g.page.clock.setFixedTime(g.t + 6 * 3_600_000);
    await frames(g, 3000);
    expectEq([await leaveButton(g).count(), await visitButton(g).count()], [0, 1], "after the clock moved past bedtime: no visit bar, the Visit button there");
    await visitButton(g).click({ timeout: 5000, force: true }); // (aria-disabled: see visit-bar)
    await frames(g, 200);
    expectEq([await leaveButton(g).count(), await g.page.locator(".note img").count()], [0, 1], "a Visit tap on a creature that fell asleep: no visit and a picture");
    rows.push("sleep ends it");
    // The room and back: the Arena's visit is dropped. Leave and the friend card: back to the idle bar with the Visit button focused.
    g = await fresh();
    await gotoScreen(g, "Room");
    await gotoScreen(g, "Arena");
    await newVisitAtZero(g, "the Arena left and come back to");
    rows.push("leaving the Arena ends it");
    g = await fresh();
    await leaveButton(g).click({ timeout: 5000 });
    await frames(g, 300);
    expectEq(await focused(g), "Visit a wild creature", "focus after Leave");
    await newVisitAtZero(g, "Leave");
    g = await fresh();
    await offer(g, "Corn");
    expectEq(await friendCard(g).count(), 1, "the friend card after the third offer");
    await frames(g, 700);
    await tapCard(g);
    expectEq(await focused(g), "Visit a wild creature", "focus after the friend card");
    await newVisitAtZero(g, "the friend card closed");
    rows.push("Leave and the card end it, focus back on Visit");
    // A reload with a visit open at 2 hearts: no visit after it, and the saved game holds the literals it had before the visit.
    g = await fresh();
    const before = g.save;
    await g.page.reload();
    await g.page.waitForSelector(READY, { timeout: 20000 });
    await frames(g, 500);
    await gotoScreen(g, "Arena");
    expectEq([await leaveButton(g).count(), await visitButton(g).count()], [0, 1], "after a reload: no visit bar, the Visit button there");
    const saved = await savedGame(g);
    expectEq([saved.coins, saved.met, saved.creature.stats.happiness], [before.coins, [], before.creature.stats.happiness], "coins, met and happiness after a reload");
    rows.push("a reload ends it and saves nothing");
    return rows.join("; ");
  },

  // 13 (keys and names): a whole visit with Tab, Enter and Space. Tab to Arena and press Enter, Tab to Visit and press Enter: focus is on the first food; Tab to the wished food and press Space; wrong foods
  // change nothing; the third right offer puts focus on the friend card; Enter after its guard closes it and focus is on Visit; Shift+Tab to Leave and Enter go back to Visit. The names are the ones decision 13 gives.
  "visit-keys": async (open) => {
    const g = await open("visit", true, undefined, { random: VISIT_SEED });
    await tabTo(g, "Arena");
    await g.page.keyboard.press("Enter");
    await frames(g, 800);
    await tabTo(g, "Visit a wild creature");
    await g.page.keyboard.press("Enter");
    await frames(g, 300);
    expectEq(await focused(g), "Offer Pellets", "focus after Visit (the first food)");
    expectEq([await g.page.getByRole("group", { name: "Visit", exact: true }).count(), await g.page.getByRole("group", { name: "Offer a food", exact: true }).count(), await g.page.getByRole("img", { name: "0 of 3 hearts", exact: true }).count()], [1, 1, 1], "the groups and the hearts' name");
    await g.page.keyboard.press("Enter"); // Pellets: wrong
    await frames(g, 200);
    expectEq([await heartsLit(g), await focused(g)], [0, "Offer Pellets"], "after a wrong offer by keyboard: no heart, focus stays on the food");
    for (const food of VISIT.wishes) {
      await tabTo(g, `Offer ${food}`, food === "Corn" ? "Shift+Tab" : "Tab"); // the tray runs Pellets, Chicken, Corn, Syrup, Treat: Corn is wished after Syrup
      await g.page.keyboard.press(food === "Syrup" ? "Space" : "Enter");
      await frames(g, 200);
    }
    expectEq([await friendCard(g).count(), await focused(g)], [1, `${VISIT.who} is your friend. Tap to continue.`], "the friend card and focus after the third right offer");
    await frames(g, 700);
    await g.page.keyboard.press("Enter");
    await frames(g, 300);
    expectEq([await friendCard(g).count(), await focused(g)], [0, "Visit a wild creature"], "after the card was closed by keyboard: focus on Visit");
    await g.page.keyboard.press("Enter");
    await frames(g, 300);
    expectEq(await focused(g), "Offer Pellets", "focus after a second Visit");
    await g.page.keyboard.press("Shift+Tab");
    expectEq(await focused(g), "Leave the visit", "Shift+Tab from the first food");
    await g.page.keyboard.press("Enter");
    await frames(g, 300);
    expectEq([await leaveButton(g).count(), await focused(g)], [0, "Visit a wild creature"], "after Leave by keyboard: focus on Visit");
    return "Tab, Enter and Space only: Arena, Visit, a wrong food, three right foods, the card, Visit again, Leave; focus and names as the plan says";
  },
});
META["visit-bar"] = { sizes: ALL, modes: BOTH };
META["visit-play"] = { sizes: ONE, modes: BOTH };
META["visit-touch"] = { sizes: ONE, modes: BOTH };
META["visit-book"] = { sizes: ALL, modes: BOTH };
META["visit-fit"] = { sizes: ALL, modes: BOTH };
META["visit-ends"] = { sizes: ONE, modes: BOTH };
META["visit-keys"] = { sizes: ONE, modes: BOTH };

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
