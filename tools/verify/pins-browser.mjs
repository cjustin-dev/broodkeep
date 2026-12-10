// Browser checks for the PIN lock (profiles slice 2, docs/profiles-plan.md section 11.3): the pad at the picker, at Settings and at the developer panel, Cancel,
// the wait after five wrong entries, the Lock part of Settings, what follows the account's list, and the layout of the pad. Real clicks and keys throughout.
//
// Run: node pins-browser.mjs --base http://127.0.0.1:4186 --code family-code [--only id1,id2] [--sizes 320x568@1,360x640@2]   (run-pins.sh starts the server and the database)
// Exit: 0 when no check failed and at least one ran; 1 when any FAIL; 2 when the script broke (a requested --only id ran zero times, an unknown id, a bad flag, no Playwright, Chromium did not start, the browser failed to close); 2 wins over 1 when both happen.
// A check that throws or times out prints a FAIL line, never a crash. Each check names the windows it runs in (META).
// The accounts are made through the real sign up route of the server the run script started (a fresh local database each run), and the device's record is written into
// IndexedDB the way a signed in device holds it. Expected values are literals or come from Node's own PBKDF2 (hashOf below), never from the game's code.
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";

// Playwright is not a dependency of the game. PLAYWRIGHT_FROM names a package.json next to a node_modules that has it.
const require = createRequire(process.env.PLAYWRIGHT_FROM ?? join(homedir(), "homelab-dashboard", "package.json"));
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch (err) {
  console.error(`script error: playwright not found (set PLAYWRIGHT_FROM to a package.json next to a node_modules that has it): ${err.message}`);
  process.exit(2);
}

const CHECK_TIMEOUT_MS = 120_000;
const T0 = 1795359600000; // the frozen clock starts at 2026-11-22T15:00:00Z
const WAIT_MS = 60_000; // the wait after the fifth wrong entry (plan 11.2 item 4), written out here

const PHONE = [[390, 844, 1]];
const PHONES = [[320, 568, 1], [320, 568, 2], [360, 640, 1], [360, 640, 2], [390, 844, 1], [390, 844, 2]];
const SIDEWAYS = [[740, 360, 2], [844, 390, 2]];
const META = {
  "pad-pick": { sizes: PHONE },
  "pad-reload": { sizes: PHONE },
  "no-pin-free": { sizes: PHONE },
  "pad-only-player": { sizes: PHONE },
  "pad-cancel": { sizes: PHONE },
  "pad-late-answers": { sizes: PHONE },
  "pad-keys": { sizes: PHONE },
  "pad-no-words": { sizes: PHONE },
  "settings-kid": { sizes: PHONE },
  "settings-kid-free": { sizes: PHONE },
  "settings-adult-free": { sizes: PHONE },
  "dev-adult": { sizes: PHONE },
  "dev-kid": { sizes: PHONE },
  "dev-nopin": { sizes: PHONE },
  "tries-wait": { sizes: PHONE },
  "lock-flows": { sizes: PHONE },
  "lock-part": { sizes: PHONE },
  "warning-line": { sizes: PHONE },
  "signed-out-free": { sizes: PHONE },
  "gate-refresh": { sizes: PHONE },
  "fit-pad": { sizes: [...PHONES, ...SIDEWAYS] },
};
const ALL_IDS = Object.keys(META);

// ---------- arguments ----------

const argv = process.argv.slice(2);
const flag = (name) => {
  const at = argv.indexOf(name);
  if (at === -1) return null;
  const value = argv[at + 1];
  if (value === undefined || value.startsWith("--")) {
    console.error(`script error: ${name} needs a value`);
    process.exit(2);
  }
  return value;
};
for (const arg of argv) {
  if (arg.startsWith("--") && !["--base", "--code", "--only", "--sizes"].includes(arg)) {
    console.error(`script error: unknown flag ${arg}`);
    process.exit(2);
  }
}
const BASE = flag("--base");
const CODE = flag("--code") ?? "family-code";
if (!BASE) {
  console.error("script error: --base is required");
  process.exit(2);
}
const ONLY = flag("--only");
const wanted = ONLY === null ? ALL_IDS : ONLY.split(",").map((id) => id.trim());
for (const id of wanted) {
  if (!ALL_IDS.includes(id)) {
    console.error(`script error: unknown check id "${id}" (known: ${ALL_IDS.join(", ")})`);
    process.exit(2);
  }
}
const SIZES = flag("--sizes");
const sizeFilter =
  SIZES === null
    ? null
    : SIZES.split(",").map((text) => {
        const m = /^(\d+)x(\d+)@(\d)$/.exec(text.trim());
        if (!m) {
          console.error(`script error: bad size "${text}" (want 390x844@1)`);
          process.exit(2);
        }
        return [Number(m[1]), Number(m[2]), Number(m[3])];
      });

// ---------- small helpers ----------

// The uncaught errors of every page a check opened (one list per window); the runner fails the check that raised one. (A check that timed out keeps running: a window it
// opens after that, and the errors of it, are blamed on the check that runs next. A misplaced FAIL in a run that already failed, never a pass.)
const PAGE_ERRORS = [];
// The windows a check opened; the runner closes them when the check ends, so a long run is not slowed by the canvases of the ones before.
const OPEN_CONTEXTS = [];

// How long a read of "nothing opened" waits. pad-pick prints how long an opening takes (the game on screen and its first save request, from the last key: 73, 75 and 44 ms in the
// three shake-out runs, whose outputs are not kept in the repo); 2,000 ms is a judgment, far above that, not a measured bound.
const QUIET_MS = 2000;

const oneLine = (text) => String(text).replace(/\s+/g, " ").slice(0, 600);

function expect(condition, what) {
  if (!condition) throw new Error(what);
}
function expectEq(actual, expected, what) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${what}: expected ${e}, got ${a}`);
}

function withTimeout(promise, ms) {
  let timer;
  const expired = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms / 1000} s`)), ms);
  });
  return Promise.race([promise, expired]).finally(() => clearTimeout(timer));
}

// A PIN hash made by Node's own PBKDF2, in the format of src/sync/pin.ts (written out here, not read from the game). 100,000 rounds is the fewest the format allows.
function hashOf(pin, rounds = 100_000) {
  const salt = randomBytes(16);
  return `pbkdf2$${rounds}$${salt.toString("base64url")}$${pbkdf2Sync(pin, salt, rounds, 32, "sha256").toString("base64url")}`;
}
// Does this hash come from this PIN? Computed here, so a hash the game made is checked by code that is not the game's.
function hashMatches(hash, pin) {
  const m = /^pbkdf2\$(\d+)\$([A-Za-z0-9_-]{22})\$([A-Za-z0-9_-]{43})$/.exec(hash ?? "");
  if (!m) return false;
  return pbkdf2Sync(pin, Buffer.from(m[2], "base64url"), Number(m[1]), 32, "sha256").toString("base64url") === m[3];
}

// ---------- the accounts and the device ----------

// Runs in the page: makes the account through the real routes, then its profiles, then their PINs. `spec` is [{ name, kind, pinHash }], the first one the account's first
// profile (an adult). Answers the list the server holds.
async function makeAccount({ username, code, spec }) {
  const send = async (method, path, body) => {
    const response = await fetch(path, { method, credentials: "same-origin", headers: body === undefined ? {} : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${JSON.stringify(data)}`);
    return data;
  };
  await send("POST", "/api/register", { username, key: "a".repeat(43), code });
  let { profiles } = await send("GET", "/api/profiles");
  const first = profiles[0];
  if (spec[0].name !== first.name) await send("PATCH", "/api/profiles", { id: first.id, name: spec[0].name });
  for (const wantedProfile of spec.slice(1)) await send("POST", "/api/profiles", { name: wantedProfile.name, kind: wantedProfile.kind });
  ({ profiles } = await send("GET", "/api/profiles"));
  for (const [index, wantedProfile] of spec.entries()) {
    if (wantedProfile.pinHash) await send("PATCH", "/api/profiles", { id: profiles[index].id, pinHash: wantedProfile.pinHash });
  }
  return (await send("GET", "/api/profiles")).profiles;
}

// Runs in the page: writes records into IndexedDB (db "broodkeep", store "kv"), the way the game keeps them.
async function seedKv(records) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open("broodkeep", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("kv");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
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

// Runs in the page: one record of the kv store, as plain JSON.
async function readKv(key) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open("broodkeep", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("kv");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const value = await new Promise((resolve, reject) => {
    const request = db.transaction("kv", "readonly").objectStore("kv").get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return JSON.parse(JSON.stringify(value === undefined ? null : value));
}

// One window of the game on a signed in device, with the requests the checks read counted. `size` is the viewport and the pixel ratio; `mobile` makes it a phone (touch, and a page that
// overflows widens the window the page sees).
async function openWindow(browser, size, { context = null, init = null, clock = false, mobile = false } = {}) {
  const [width, height, ratio] = size;
  const ownContext = context ?? (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: ratio, isMobile: mobile, hasTouch: mobile, serviceWorkers: "block" }));
  if (context === null) OPEN_CONTEXTS.push(ownContext); // (a window of a context the caller made is closed with that context)
  const page = await ownContext.newPage();
  const seen = { saves: 0, saveQueries: [], lists: 0, errors: [] };
  PAGE_ERRORS.push(seen.errors);
  page.on("request", (request) => {
    const { pathname, search } = new URL(request.url());
    if (pathname === "/api/save") {
      seen.saves += 1;
      seen.saveQueries.push(search);
    }
    if (pathname === "/api/profiles" && request.method() === "GET") seen.lists += 1;
  });
  page.on("pageerror", (error) => seen.errors.push(error.message));
  if (init) await page.addInitScript(init);
  if (clock) {
    await page.clock.install({ time: T0 });
    await page.clock.setFixedTime(T0);
  }
  return { context: ownContext, page, seen };
}

// Makes an account and a signed in device that knows it, then starts the game on that device. `spec`: [{ name, kind, pin }]. Answers { username, list, ...window }.
async function signedInDevice(browser, size, spec, options = {}) {
  const { start = true } = options;
  const win = await openWindow(browser, size, options);
  const { page } = win;
  const username = `u${randomBytes(5).toString("hex")}`;
  const stub = `${BASE}/blank`;
  await page.route(stub, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>blank</title>" }));
  await page.goto(stub);
  const list = await page.evaluate(makeAccount, { username, code: CODE, spec: spec.map((p) => ({ name: p.name, kind: p.kind, pinHash: p.pin ? hashOf(p.pin) : null })) });
  await page.evaluate(seedKv, {
    cloud: { username, signedIn: true, revision: 0, savedAt: 0, dirty: false },
    profiles: { username, list },
  });
  await page.unroute(stub);
  win.seen.lists = 0;
  if (start) await page.goto(`${BASE}/`);
  return { ...win, username, list, idOf: (name) => list.find((profile) => profile.name === name)?.id };
}

// ---------- reading the page ----------

const dialog = (page) => page.locator('[role="dialog"][aria-label="PIN"]');
const roomCanvas = (page) => page.locator("canvas.room");
const settingsPanel = (page) => page.locator('[role="dialog"][aria-label="Settings"]');
const devPanel = (page) => page.locator('[role="dialog"][aria-label="Developer mode"]');
const tile = (page, name) => page.locator(".who-tile", { hasText: name });

const padOn = async (page) => (await dialog(page).count()) > 0;
const pickerOn = async (page) => (await page.locator(".picker-grid").count()) > 0;
const gameOn = async (page) => (await roomCanvas(page).count()) > 0;
const filled = (page) => page.locator('.pad-dot[data-filled="true"]').count();

async function waitFor(page, what, test, ms = 8000) {
  try {
    await page.waitForFunction(test, undefined, { timeout: ms, polling: 100 }); // (interval polling: a frozen page clock must not stop it)
  } catch {
    throw new Error(`timed out waiting for ${what}`);
  }
}
const waitPad = (page, ms) => dialog(page).waitFor({ state: "visible", timeout: ms ?? 8000 });
const waitGame = (page, ms) => roomCanvas(page).waitFor({ state: "visible", timeout: ms ?? 8000 });
const waitPicker = (page) => page.locator(".picker-grid").waitFor({ state: "visible", timeout: 8000 });

// Real clicks on the keys of the pad.
async function clickKeys(page, text) {
  for (const digit of text) await page.locator(".pad-keys button", { hasText: new RegExp(`^${digit}$`) }).click({ timeout: 5000 });
}
// Keys from the keyboard.
async function pressKeys(page, text) {
  for (const digit of text) await page.keyboard.press(digit);
}

// A wrong entry: typed, then the dots clear and the pad has shaken.
async function wrongEntry(page, pin, how = "click") {
  if (how === "click") await clickKeys(page, pin);
  else await pressKeys(page, pin);
  await waitFor(page, "the dots to shake and clear after a wrong entry (a pad that took the entry as the next step, or as a right one, does neither)", () => document.querySelectorAll('.pad-dot[data-filled="true"]').length === 0 && document.querySelector('.pad-dots[data-shaking="true"]') !== null);
}

// The visible text of the pad, without the line that is only for a screen reader.
const padText = (page) =>
  dialog(page).evaluate((el) => {
    const status = el.querySelector('[role="status"]');
    return (el.innerText ?? "").replace(status?.textContent ?? "", "").trim();
  });
const padStatus = (page) => dialog(page).locator('[role="status"]').textContent();

// ---------- the checks ----------

const CHECKS = {};
const check = (id, run) => (CHECKS[id] = run);

const MIA = { name: "Mia", kind: "kid" };

// Starts the game for the profile with a PIN, the picker first (two players): the tile is tapped and the pad asked for.
check("pad-pick", async ({ browser, size }) => {
  // Ben, the second grown-up, holds the PIN: a build that opened the first profile whatever tile was tapped would be seen in the save requests.
  const dev = await signedInDevice(browser, size, [{ name: "Player", kind: "adult" }, { name: "Ben", kind: "adult", pin: "1234" }, MIA]);
  const { page, seen } = dev;
  await waitPicker(page);
  await tile(page, "Ben").click();
  await waitPad(page);
  expect(!(await pickerOn(page)), "the picker is still on screen behind the pad");
  expect(!(await gameOn(page)) && seen.saves === 0, "a game opened before the PIN was entered");
  expectEq(await filled(page), 0, "dots filled on a fresh pad");
  await wrongEntry(page, "0000");
  expect(await padOn(page), "the pad closed after a wrong entry");
  expect(!(await gameOn(page)) && seen.saves === 0, "a wrong entry opened the game");
  await clickKeys(page, "1234");
  const lastKey = Date.now();
  await waitGame(page);
  for (let waited = 0; seen.saves === 0 && waited < 50; waited++) await page.waitForTimeout(100);
  const openedIn = Date.now() - lastKey;
  expect(seen.saves > 0, "the game opened but no /api/save request followed");
  const benQuery = `?profile=${dev.idOf("Ben")}`;
  expect(seen.saveQueries.every((query) => query === benQuery), `the save requests are not all for Ben's profile (${benQuery}): ${seen.saveQueries.join(" ")}`);
  expect(!(await padOn(page)), "the pad is still on screen after a right entry");
  return `pad, wrong entry stays, right entry opens Ben's game (screen and /api/save request, ${openedIn} ms after the last key)`;
});

// After a right entry a reload asks again: nothing is remembered.
check("pad-reload", async ({ browser, size }) => {
  const dev = await signedInDevice(browser, size, [{ name: "Player", kind: "adult", pin: "1234" }, MIA]);
  const { page, seen } = dev;
  await waitPicker(page);
  await tile(page, "Player").click();
  await waitPad(page);
  await clickKeys(page, "1234");
  await waitGame(page);
  for (let waited = 0; seen.saves === 0 && waited < 50; waited++) await page.waitForTimeout(100); // (the first save is in; a later one in flight would still be counted after the reset and the count below would fail: a false FAIL, never a false pass)
  expect(seen.saves > 0, "the game opened but no /api/save request followed");
  seen.saves = 0;
  await page.reload();
  await waitPad(page);
  await page.waitForTimeout(400);
  expect(!(await gameOn(page)), "a reload opened the game without asking again");
  expect(await padOn(page), "no pad after a reload");
  expectEq(seen.saves, 0, "save requests after the reload, before any entry");
  return "a reload after a right entry asks for the PIN again";
});

// An adult with no PIN opens with no pad. Paired with pad-pick: the same flow with a PIN shows the pad.
check("no-pin-free", async ({ browser, size }) => {
  const paired = await signedInDevice(browser, size, [{ name: "Player", kind: "adult", pin: "1234" }, MIA]);
  await waitPicker(paired.page);
  await tile(paired.page, "Player").click();
  await waitPad(paired.page); // the paired case: with a PIN the pad does show
  const dev = await signedInDevice(browser, size, [{ name: "Player", kind: "adult" }, MIA]);
  const { page, seen } = dev;
  await waitPicker(page);
  await tile(page, "Player").click();
  await waitGame(page);
  await page.waitForTimeout(300);
  expect(!(await padOn(page)), "a pad showed for a profile with no PIN");
  expect(seen.saves > 0, "the game opened but no /api/save request followed");
  return "no pad for an adult with no PIN (the same flow with a PIN does show it)";
});

// One player: the pad at every start, no Cancel.
check("pad-only-player", async ({ browser, size }) => {
  const dev = await signedInDevice(browser, size, [{ name: "Player", kind: "adult", pin: "1234" }]);
  const { page, seen } = dev;
  await waitPad(page);
  expectEq(await page.locator(".pad-cancel").count(), 0, "Cancel buttons on the only player's pad");
  expect(!(await gameOn(page)) && seen.saves === 0, "the game opened before the PIN");
  await clickKeys(page, "1234");
  await waitGame(page);
  await page.reload();
  await waitPad(page);
  expectEq(await page.locator(".pad-cancel").count(), 0, "Cancel buttons after a reload");
  expect(!(await gameOn(page)), "a reload opened the only player's game without the PIN");
  return "one player: the pad at every start and no Cancel";
});

// Cancel at the start pad shows the picker in place; digits typed after it open nothing; a reload shows the picker; no Cancel without a kept choice.
check("pad-cancel", async ({ browser, size }) => {
  const dev = await signedInDevice(browser, size, [{ name: "Player", kind: "adult", pin: "1234" }, MIA]);
  const { page, seen } = dev;
  await waitPicker(page);
  await page.evaluate(() => (window.__noReload = "still the same page"));
  await tile(page, "Player").click();
  await waitPad(page);
  expectEq(await page.locator(".pad-cancel").count(), 1, "Cancel buttons on a start pad with two players");
  await page.locator(".pad-cancel").click();
  await waitPicker(page);
  expect(!(await padOn(page)), "the pad is still on screen after Cancel");
  expectEq(await page.evaluate(() => window.__noReload), "still the same page", "the page was reloaded by Cancel");
  // A tile tapped at once opens a pad (or a game): a guard that is not renewed would ignore the tap.
  await tile(page, "Player").click();
  await waitPad(page);
  await page.locator(".pad-cancel").click();
  await waitPicker(page);
  // The digits of the right PIN typed after Cancel open nothing.
  await pressKeys(page, "1234");
  await page.waitForTimeout(QUIET_MS);
  expect(await pickerOn(page), "the picker went away after digits typed following Cancel");
  expect(!(await gameOn(page)) && seen.saves === 0, "digits typed after Cancel opened a game");
  expect(!(await padOn(page)), "a pad came back after digits typed following Cancel");
  // A reload shows the picker: the choice was cleared.
  await page.reload();
  await waitPicker(page);
  expect(!(await padOn(page)), "a reload after Cancel asked for the PIN: the choice was kept");
  // The other profile (a kid) opens from the renewed picker.
  await tile(page, "Mia").click();
  await waitGame(page);
  // With the choice unable to be kept (sessionStorage throws) and two players, the start opens the first profile's pad, and it has no Cancel.
  const blocked = () => Object.defineProperty(window, "sessionStorage", { get() { throw new DOMException("blocked", "SecurityError"); } });
  const other = await signedInDevice(browser, size, [{ name: "Player", kind: "adult", pin: "1234" }, MIA], { init: blocked });
  await waitPad(other.page);
  expectEq(await other.page.locator(".pad-cancel").count(), 0, "Cancel buttons when the choice cannot be kept");
  expect(!(await pickerOn(other.page)), "a picker showed on a device that cannot keep a choice");
  return "Cancel shows the picker in place, digits after it open nothing, a reload shows the picker, a tile works again; no Cancel when the choice cannot be kept";
});

// The start pad's list request is held, Cancel is pressed, and the answer is released with a list in which that profile has no PIN: nothing opens.
check("pad-late-answers", async ({ browser, size }) => {
  const dev = await signedInDevice(browser, size, [{ name: "Player", kind: "adult", pin: "1234" }, MIA]);
  const { page, seen, list } = dev;
  await waitPicker(page);
  let release = () => undefined;
  const held = new Promise((resolve) => (release = resolve));
  let asked = 0;
  await page.route("**/api/profiles", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    asked += 1;
    await held;
    return route.fulfill({ json: { profiles: list.map(({ id, name, kind }) => ({ id, name, kind })) } }); // the same list with no PIN on it
  });
  await tile(page, "Player").click();
  await waitPad(page);
  for (let waited = 0; asked < 1 && waited < 50; waited++) await page.waitForTimeout(100);
  expect(asked >= 1, "the pad did not ask for the list when it opened");
  await page.locator(".pad-cancel").click();
  await waitPicker(page);
  release();
  await page.waitForTimeout(QUIET_MS);
  expect(await pickerOn(page), "the picker went away when the held answer arrived");
  expect(!(await gameOn(page)) && seen.saves === 0, "a late answer opened a game after Cancel");
  expect(!(await padOn(page)), "a pad came back when the held answer arrived");
  return "a list answer that arrives after Cancel opens nothing";
});

// Digits and Backspace from the keyboard work like the keys; Escape does nothing.
check("pad-keys", async ({ browser, size }) => {
  const dev = await signedInDevice(browser, size, [{ name: "Player", kind: "adult", pin: "1234" }]);
  const { page } = dev;
  await waitPad(page);
  await pressKeys(page, "123");
  expectEq(await filled(page), 3, "dots filled after three keyboard digits");
  await page.keyboard.press("Backspace");
  expectEq(await filled(page), 2, "dots filled after Backspace");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  expect(await padOn(page), "Escape closed the pad");
  expectEq(await filled(page), 2, "dots filled after Escape");
  await pressKeys(page, "3");
  expectEq(await filled(page), 3, "dots filled after a digit typed following Escape");
  await wrongEntry(page, "3", "keys"); // 1, 2, 3 and then 3: a wrong entry
  expect(await padOn(page), "the pad closed after a wrong entry from the keyboard");
  await pressKeys(page, "1234");
  await waitGame(page);
  return "keyboard digits and Backspace work, Escape does nothing";
});

// ---------- more helpers for the checks ----------

// Opens the game as one profile: the picker's tile when the account has several, then the pad when `pin` is given.
async function enterAs(dev, name, pin = null) {
  const { page } = dev;
  if (dev.list.length > 1) {
    await waitPicker(page);
    await tile(page, name).click();
  }
  if (pin) {
    await waitPad(page);
    await clickKeys(page, pin);
  }
  await waitGame(page);
}

const settingsButton = (page) => page.getByRole("button", { name: "Settings", exact: true });
const openSettings = (page) => settingsButton(page).click({ timeout: 5000 });
const closeSettings = (page) => settingsPanel(page).getByRole("button", { name: "Close", exact: true }).click({ timeout: 5000 });
const tapVersion = async (page, times = 7) => {
  for (let i = 0; i < times; i++) await page.locator("button.version").click({ timeout: 5000 });
};
const lockPart = (page) => settingsPanel(page).locator("fieldset", { has: page.locator("legend", { hasText: /^Lock$/ }) });
const lockButton = (page, name) => lockPart(page).getByRole("button", { name, exact: true });
const WARNING = "Kids can open a grown-up player that has no PIN.";

// What the page sends to /api/profiles with PATCH, as parsed bodies, in order.
function recordPatches(page) {
  const bodies = [];
  page.on("request", (request) => {
    if (request.method() === "PATCH" && new URL(request.url()).pathname === "/api/profiles") bodies.push(JSON.parse(request.postData() ?? "null"));
  });
  return bodies;
}

// The server's list changes behind the page's back: a PATCH made from a page of the same session that is not the one under test.
async function serverPatch(dev, body) {
  const helper = await dev.context.newPage();
  await helper.route(`${BASE}/blank`, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>blank</title>" }));
  await helper.goto(`${BASE}/blank`);
  const answer = await helper.evaluate(async (payload) => {
    const response = await fetch("/api/profiles", { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    return response.status;
  }, body);
  await helper.close();
  expectEq(answer, 200, "the server's answer to a change made behind the page's back");
}

// ---------- the pad: words, Settings, the developer panel ----------

// In every state the pad is on screen (its role and its four dots), shows no word, and the status line for a screen reader carries the words.
check("pad-no-words", async ({ browser, size }) => {
  const seenStates = [];
  const look = async (page, label) => {
    expect(await padOn(page), `${label}: no pad on screen`);
    expectEq(await page.locator(".pad-dot").count(), 4, `${label}: dots`);
    const text = await padText(page);
    expect(/^[0-9\s]*$/.test(text), `${label}: visible text is not only digits: ${JSON.stringify(text)}`);
    const status = await padStatus(page);
    expect(/[A-Za-z]{3,}/.test(status ?? ""), `${label}: the status line has no words: ${JSON.stringify(status)}`);
    seenStates.push(label);
  };
  const dev = await signedInDevice(browser, size, [{ name: "Player", kind: "adult", pin: "1234" }]);
  const { page } = dev;
  await waitPad(page);
  await look(page, "idle");
  await wrongEntry(page, "0000");
  await look(page, "wrong entry");
  for (let n = 0; n < 4; n++) await wrongEntry(page, "0000");
  await waitFor(page, "the wait number", () => (document.querySelector(".pad-wait")?.textContent ?? "") !== "");
  await look(page, "wait");
  // the mismatch of a new PIN: an adult with no PIN sets one in Settings
  const second = await signedInDevice(browser, size, [{ name: "Player", kind: "adult" }]);
  await waitGame(second.page);
  await openSettings(second.page);
  await lockButton(second.page, "Set a PIN").click();
  await waitPad(second.page);
  await clickKeys(second.page, "1111");
  await clickKeys(second.page, "2222");
  await waitFor(second.page, "the dots to clear after a mismatch", () => document.querySelectorAll('.pad-dot[data-filled="true"]').length === 0 && document.querySelector('.pad-dots[data-shaking="true"]') !== null);
  await look(second.page, "mismatch");
  return `no word in ${seenStates.join(", ")}; the status line has words`;
});

// A kid's Settings ask any grown-up's PIN while one exists (with none they open at once: settings-kid-free, the paired check).
check("settings-kid", async ({ browser, size }) => {
  const dev = await signedInDevice(browser, size, [{ name: "Player", kind: "adult", pin: "1111" }, { name: "Ben", kind: "adult", pin: "2222" }, MIA]);
  const { page } = dev;
  await enterAs(dev, "Mia");
  await openSettings(page);
  await waitPad(page);
  expect((await settingsPanel(page).count()) === 0, "Settings opened before a PIN");
  await wrongEntry(page, "9999");
  expect((await padOn(page)) && (await settingsPanel(page).count()) === 0, "a wrong PIN let the kid into Settings");
  // Cancel closes the pad and Settings stay shut; the next tap asks again
  expectEq(await page.locator(".pad-cancel").count(), 1, "Cancel buttons on the Settings pad");
  await page.locator(".pad-cancel").click();
  await page.waitForTimeout(300);
  expect(!(await padOn(page)) && (await settingsPanel(page).count()) === 0, "Cancel at the Settings pad left the pad up or opened Settings");
  await openSettings(page);
  await waitPad(page);
  await clickKeys(page, "2222"); // the second grown-up's PIN
  await settingsPanel(page).waitFor({ state: "visible", timeout: 8000 });
  expect(!(await padOn(page)), "the pad is still on screen after the right PIN");
  await closeSettings(page);
  await openSettings(page);
  await waitPad(page);
  await clickKeys(page, "1111"); // the first grown-up's
  await settingsPanel(page).waitFor({ state: "visible", timeout: 8000 });
  return "a kid's Settings ask; either grown-up's PIN opens them, a wrong one does not; Cancel closes the pad and the next tap asks again";
});

check("settings-kid-free", async ({ browser, size }) => {
  const paired = await signedInDevice(browser, size, [{ name: "Player", kind: "adult", pin: "1111" }, MIA]);
  await enterAs(paired, "Mia");
  await openSettings(paired.page);
  await waitPad(paired.page); // the paired case: with a grown-up's PIN the pad does show
  const dev = await signedInDevice(browser, size, [{ name: "Player", kind: "adult" }, MIA]);
  await enterAs(dev, "Mia");
  await openSettings(dev.page);
  await settingsPanel(dev.page).waitFor({ state: "visible", timeout: 8000 });
  expect(!(await padOn(dev.page)), "a pad showed for a kid's Settings when no grown-up has a PIN");
  return "no grown-up PIN: a kid's Settings open at once (with one, the pad shows)";
});

// A grown-up's Settings never ask, with a PIN set on that profile; the developer panel does (paired).
check("settings-adult-free", async ({ browser, size }) => {
  const dev = await signedInDevice(browser, size, [{ name: "Player", kind: "adult", pin: "1234" }, MIA]);
  const { page } = dev;
  await enterAs(dev, "Player", "1234");
  await openSettings(page);
  await settingsPanel(page).waitFor({ state: "visible", timeout: 8000 });
  expect(!(await padOn(page)), "Settings asked a PIN in the grown-up's own profile");
  await tapVersion(page);
  await waitPad(page); // the paired case: the same profile's developer panel asks
  expect((await devPanel(page).count()) === 0, "the developer panel opened before the PIN");
  return "Settings of an adult with a PIN open at once; the seventh tap asks";
});

// The seventh tap: the adult's own PIN, and not another adult's.
check("dev-adult", async ({ browser, size }) => {
  const dev = await signedInDevice(browser, size, [{ name: "Player", kind: "adult", pin: "1111" }, { name: "Ben", kind: "adult", pin: "2222" }, MIA]);
  const { page } = dev;
  await enterAs(dev, "Player", "1111");
  await openSettings(page);
  await tapVersion(page, 6);
  await page.waitForTimeout(300);
  expect(!(await padOn(page)) && (await devPanel(page).count()) === 0, "six taps already did something");
  await tapVersion(page, 1);
  await waitPad(page);
  expect((await devPanel(page).count()) === 0, "the developer panel opened before the PIN");
  await wrongEntry(page, "2222"); // the other grown-up's PIN
  expect((await padOn(page)) && (await devPanel(page).count()) === 0, "another grown-up's PIN opened the developer panel");
  // Cancel closes the pad, Settings stay open and the panel stays shut; seven more taps ask again
  expectEq(await page.locator(".pad-cancel").count(), 1, "Cancel buttons on the developer pad");
  await page.locator(".pad-cancel").click();
  await page.waitForTimeout(300);
  expect(!(await padOn(page)) && (await devPanel(page).count()) === 0 && (await settingsPanel(page).count()) === 1, "Cancel at the developer pad left the pad up, opened the panel or closed Settings");
  await tapVersion(page, 7);
  await waitPad(page);
  await clickKeys(page, "1111");
  await devPanel(page).waitFor({ state: "visible", timeout: 8000 });
  return "the seventh tap asks this adult's own PIN; the other adult's is refused; Cancel closes the pad and the next seven taps ask again";
});

// A kid's seventh tap does nothing, with no grown-up PIN in the account (so Settings are free); the same taps open the panel in an adult profile (paired).
check("dev-kid", async ({ browser, size }) => {
  const adult = await signedInDevice(browser, size, [{ name: "Player", kind: "adult" }, MIA]);
  await enterAs(adult, "Player");
  await openSettings(adult.page);
  await tapVersion(adult.page);
  await devPanel(adult.page).waitFor({ state: "visible", timeout: 8000 }); // the paired case: the same seven taps open it in an adult profile with no PIN
  const dev = await signedInDevice(browser, size, [{ name: "Player", kind: "adult" }, MIA]);
  const { page } = dev;
  await enterAs(dev, "Mia");
  await openSettings(page);
  await settingsPanel(page).waitFor({ state: "visible", timeout: 8000 });
  await tapVersion(page);
  await page.waitForTimeout(500);
  expect((await devPanel(page).count()) === 0, "a kid reached the developer panel");
  expect(!(await padOn(page)), "a pad showed for a kid's seventh tap");
  return "a kid's seventh tap does nothing (an adult's opens the developer panel)";
});

check("dev-nopin", async ({ browser, size }) => {
  const paired = await signedInDevice(browser, size, [{ name: "Player", kind: "adult", pin: "1234" }]);
  await enterAs(paired, "Player", "1234");
  await openSettings(paired.page);
  await tapVersion(paired.page);
  await waitPad(paired.page); // the paired case: with a PIN the seventh tap asks
  const dev = await signedInDevice(browser, size, [{ name: "Player", kind: "adult" }]);
  await waitGame(dev.page);
  await openSettings(dev.page);
  await tapVersion(dev.page);
  await devPanel(dev.page).waitFor({ state: "visible", timeout: 8000 });
  expect(!(await padOn(dev.page)), "a pad showed for an adult with no PIN");
  return "an adult with no PIN opens the developer panel at once";
});

// ---------- the wrong tries and their wait (a frozen page clock) ----------

const waitNumber = async (page) => ((await page.locator(".pad-wait").textContent()) ?? "").trim();
const keysDisabled = (page) => page.locator(".pad-keys button").evaluateAll((buttons) => buttons.length > 0 && buttons.every((button) => button.disabled));
const keysEnabled = (page) => page.locator(".pad-keys button").evaluateAll((buttons) => buttons.length > 0 && buttons.every((button) => !button.disabled));
// Moves the page's frozen date to `ms` after T0 and lets the pad's timer run once.
async function atMs(page, ms) {
  await page.clock.setFixedTime(T0 + ms);
  await page.clock.runFor(1000);
  await page.waitForTimeout(150);
}
const oneAdult = [{ name: "Player", kind: "adult", pin: "1234" }];

check("tries-wait", async ({ browser, size }) => {
  // A. four wrong and then a right one works, and afterwards four wrong again do not wait (the right entry cleared the count)
  {
    const dev = await signedInDevice(browser, size, oneAdult, { clock: true });
    const { page } = dev;
    await waitPad(page);
    for (let n = 1; n <= 4; n++) {
      await wrongEntry(page, "0000");
      expectEq(await waitNumber(page), "", `wait shown after wrong entry ${n}`);
      expect(await keysEnabled(page), `keys disabled after wrong entry ${n}`);
    }
    await clickKeys(page, "1234");
    await waitGame(page);
    await page.reload();
    await waitPad(page);
    for (let n = 1; n <= 4; n++) {
      await wrongEntry(page, "0000");
      expectEq(await waitNumber(page), "", `wait shown after wrong entry ${n} following a right one`);
    }
  }
  // B. the fifth wrong entry waits 60 seconds; the number counts down; keys are dead during it; an entry at the end is accepted
  {
    const dev = await signedInDevice(browser, size, oneAdult, { clock: true });
    const { page } = dev;
    await waitPad(page);
    for (let n = 1; n <= 4; n++) await wrongEntry(page, "0000");
    expectEq(await waitNumber(page), "", "wait shown after the fourth wrong entry");
    await wrongEntry(page, "0000"); // the fifth
    expectEq(await waitNumber(page), "60", "seconds shown after the fifth wrong entry");
    expect(await keysDisabled(page), "keys are live during the wait");
    for (const [ms, shown] of [[1000, "59"], [30_000, "30"], [59_000, "1"], [59_999, "1"]]) {
      await atMs(page, ms);
      expectEq(await waitNumber(page), shown, `seconds shown ${ms} ms into the wait`);
    }
    await pressKeys(page, "1234"); // typed 1 ms before the end: nothing happens and the wait is not extended
    await page.waitForTimeout(300);
    expectEq(await filled(page), 0, "dots filled by digits typed during the wait");
    expectEq(await waitNumber(page), "1", "seconds shown after digits typed during the wait");
    expect(!(await gameOn(page)), "digits typed during the wait opened the game");
    await atMs(page, 60_000);
    expectEq(await waitNumber(page), "", "wait still shown at its end");
    expect(await keysEnabled(page), "keys still disabled at the end of the wait");
    await clickKeys(page, "1234");
    await waitGame(page);
  }
  // C. after the wait four wrong entries and then a right one work: the count started again at 0
  {
    const dev = await signedInDevice(browser, size, oneAdult, { clock: true });
    const { page } = dev;
    await waitPad(page);
    for (let n = 1; n <= 5; n++) await wrongEntry(page, "0000");
    await atMs(page, 60_000);
    for (let n = 1; n <= 4; n++) {
      await wrongEntry(page, "0000");
      expectEq(await waitNumber(page), "", `wait shown after wrong entry ${n} following the wait`);
    }
    await clickKeys(page, "1234");
    await waitGame(page);
  }
  // D. a reload during the wait still waits
  {
    const dev = await signedInDevice(browser, size, oneAdult, { clock: true });
    const { page } = dev;
    await waitPad(page);
    for (let n = 1; n <= 5; n++) await wrongEntry(page, "0000");
    await atMs(page, 30_000);
    await page.reload();
    await waitPad(page);
    await clickKeys(page, "1234"); // the right PIN: the pad only learns of the wait from the stored record, when an entry is made
    await waitFor(page, "the wait after a reload during the wait", () => (document.querySelector(".pad-wait")?.textContent ?? "") !== "");
    expect(await keysDisabled(page), "keys live after a reload during the wait");
    expect(!(await gameOn(page)), "a right entry typed after a reload got in during the wait");
  }
  // E. a second window of the same context honours a wait the first set; a refused entry is not counted
  {
    const dev = await signedInDevice(browser, size, oneAdult, { clock: true });
    const { page, context } = dev;
    await waitPad(page);
    for (let n = 1; n <= 5; n++) await wrongEntry(page, "0000");
    const second = await openWindow(browser, size, { context, clock: true });
    await second.page.goto(`${BASE}/`);
    await waitPad(second.page);
    await clickKeys(second.page, "1234"); // the right PIN, typed in a window that does not know of the wait yet
    await waitFor(second.page, "the second window to show the wait", () => (document.querySelector(".pad-wait")?.textContent ?? "") !== "");
    expect(!(await gameOn(second.page)), "a right entry typed in the second window got in during the first window's wait");
    await atMs(second.page, 60_000);
    for (let n = 1; n <= 4; n++) {
      await wrongEntry(second.page, "0000");
      expectEq(await waitNumber(second.page), "", `wait shown after wrong entry ${n} in the second window (a refused entry was counted)`);
    }
    await clickKeys(second.page, "1234");
    await waitGame(second.page);
  }
  return "four wrong then right, five wrong waits 60 s (60, 59, 30, 1, 1 shown; keys dead; the end accepted), the count restarts after the wait, a reload and a second window honour it";
});

// ---------- the Lock part ----------

check("lock-flows", async ({ browser, size }) => {
  const dev = await signedInDevice(browser, size, [{ name: "Player", kind: "adult" }, MIA]);
  const { page } = dev;
  const patches = recordPatches(page);
  const playerId = dev.idOf("Player");
  await enterAs(dev, "Player");
  await openSettings(page);
  // A first PIN is typed twice; a mismatch sets nothing and keeps neither entry.
  await lockButton(page, "Set a PIN").click();
  await waitPad(page);
  await clickKeys(page, "1111");
  await clickKeys(page, "2222");
  await waitFor(page, "the dots to clear after a mismatch", () => document.querySelectorAll('.pad-dot[data-filled="true"]').length === 0 && document.querySelector('.pad-dots[data-shaking="true"]') !== null);
  await page.waitForTimeout(300);
  expectEq(patches.length, 0, "requests sent after a mismatch");
  await clickKeys(page, "3333");
  await clickKeys(page, "3333");
  await lockButton(page, "Change PIN").waitFor({ state: "visible", timeout: 8000 });
  expectEq(patches.length, 1, "requests sent after the first PIN");
  expectEq(Object.keys(patches[0]).sort(), ["id", "pinHash"], "keys of the set request");
  expect(patches[0].id === playerId && hashMatches(patches[0].pinHash, "3333"), "the set request is not for Player with a hash of the PIN typed twice (the body is not printed: it holds a hash)");
  expect(!hashMatches(patches[0].pinHash, "1111") && !hashMatches(patches[0].pinHash, "2222"), "the set hash is made from an entry of the mismatched round");
  // Changing asks for the current PIN first.
  await lockButton(page, "Change PIN").click();
  await waitPad(page);
  await wrongEntry(page, "4444"); // a new PIN typed where the current one is asked
  await page.waitForTimeout(200);
  expectEq(patches.length, 1, "requests sent by a change before the current PIN was right");
  await clickKeys(page, "3333");
  await waitFor(page, "the pad to go on to the new PIN", () => document.querySelectorAll('.pad-dot[data-filled="true"]').length === 0 && document.querySelector('.pad-dots[data-checking="true"]') === null);
  expectEq(patches.length, 1, "requests sent before the new PIN was typed");
  await clickKeys(page, "5555");
  await clickKeys(page, "5555");
  for (let waited = 0; patches.length < 2 && waited < 80; waited++) await page.waitForTimeout(100); // (the second request, once the hash is made)
  await page.waitForTimeout(500); // (a third request would come from the same finished entry; 500 ms is a judgment, not a measured bound)
  expectEq(patches.length, 2, "requests sent after the change");
  expect(hashMatches(patches[1].pinHash, "5555"), "the changed hash is not made from 5555");
  // Removing asks for the current PIN first, and sends null.
  await lockButton(page, "Remove PIN").click();
  await waitPad(page);
  await wrongEntry(page, "0000");
  await page.waitForTimeout(200);
  expectEq(patches.length, 2, "requests sent by a removal before the current PIN was right");
  await clickKeys(page, "5555");
  await lockButton(page, "Set a PIN").waitFor({ state: "visible", timeout: 8000 });
  expectEq(patches.length, 3, "requests sent after the removal");
  expect(Object.keys(patches[2]).sort().join() === "id,pinHash" && patches[2].id === playerId && patches[2].pinHash === null, "the removal request is not { id: Player's, pinHash: null } (the body is not printed: it could hold a hash)");
  return "set twice (a mismatch sets nothing), change and remove each ask the current PIN first";
});

check("lock-part", async ({ browser, size }) => {
  // shown to a signed in grown-up with the list known; Set, Change and Remove send a string, a string and null; an offline Set says it was not saved
  const dev = await signedInDevice(browser, size, [{ name: "Player", kind: "adult" }, MIA]);
  const { page, context } = dev;
  const patches = recordPatches(page);
  await enterAs(dev, "Player");
  await openSettings(page);
  expectEq(await lockPart(page).count(), 1, "Lock parts in a signed in grown-up's Settings");
  await lockButton(page, "Set a PIN").click();
  await waitPad(page);
  await clickKeys(page, "1234");
  await clickKeys(page, "1234");
  await lockButton(page, "Remove PIN").waitFor({ state: "visible", timeout: 8000 });
  expect(typeof patches[0]?.pinHash === "string", "Set did not send a hash string");
  await lockButton(page, "Remove PIN").click();
  await waitPad(page);
  await clickKeys(page, "1234");
  await lockButton(page, "Set a PIN").waitFor({ state: "visible", timeout: 8000 });
  expect(patches[1]?.pinHash === null, "Remove did not send a null pinHash (the body is not printed: it could hold a hash)");
  // offline: the PIN is not saved, and nothing pretends it is
  await context.setOffline(true);
  await lockButton(page, "Set a PIN").click();
  await waitPad(page);
  await clickKeys(page, "5678");
  await clickKeys(page, "5678");
  const notSaved = lockPart(page).locator('p[role="status"]', { hasText: "was not saved" });
  await notSaved.waitFor({ state: "visible", timeout: 8000 });
  const said = (await notSaved.textContent()) ?? "";
  expect(/^The PIN was not saved\. Cannot reach the server\.$/.test(said.trim()), `the offline message is not "The PIN was not saved. Cannot reach the server.": ${said}`);
  expectEq(await lockButton(page, "Set a PIN").count(), 1, "Set buttons after an offline Set (the list must not show a PIN)");
  const stored = await page.evaluate(readKv, "profiles");
  expect(!("pinHash" in stored.list[0]), "the stored list got a PIN from an offline Set");
  await context.setOffline(false);
  // not in a kid's Settings
  const kidDev = await signedInDevice(browser, size, [{ name: "Player", kind: "adult" }, MIA]);
  await enterAs(kidDev, "Mia");
  await openSettings(kidDev.page);
  await settingsPanel(kidDev.page).waitFor({ state: "visible", timeout: 8000 });
  await kidDev.page.waitForTimeout(400);
  expectEq(await lockPart(kidDev.page).count(), 0, "Lock parts in a kid's Settings");
  // not on a signed out device
  const out = await signedInDevice(browser, size, [{ name: "Player", kind: "adult" }, MIA]);
  await out.page.evaluate(seedKv, { cloud: { username: out.username, signedIn: false, revision: 0, savedAt: 0, dirty: false } });
  await out.page.evaluate(() => sessionStorage.clear());
  await out.page.goto(`${BASE}/`);
  await waitGame(out.page);
  await openSettings(out.page);
  await settingsPanel(out.page).waitFor({ state: "visible", timeout: 8000 });
  await out.page.waitForTimeout(400);
  expectEq(await lockPart(out.page).count(), 0, "Lock parts on a signed out device");
  return "shown to a signed in grown-up, not a kid or a signed out device; Set sends a string, Remove sends null; an offline Set says it was not saved and changes nothing";
});

check("warning-line", async ({ browser, size }) => {
  const combos = [
    ["a kid and a grown-up with no PIN", [{ name: "Player", kind: "adult" }, MIA], null, true],
    ["a kid and every grown-up has a PIN", [{ name: "Player", kind: "adult", pin: "1234" }, MIA], "1234", false],
    ["no kid and a grown-up with no PIN", [{ name: "Player", kind: "adult" }], null, false],
    ["no kid and a grown-up with a PIN", [{ name: "Player", kind: "adult", pin: "1234" }], "1234", false],
    ["a kid, one grown-up with a PIN (read there) and one with none", [{ name: "Player", kind: "adult", pin: "1234" }, { name: "Ben", kind: "adult" }, MIA], "1234", true],
  ];
  for (const [label, spec, pin, shown] of combos) {
    const dev = await signedInDevice(browser, size, spec);
    await enterAs(dev, "Player", pin);
    await openSettings(dev.page);
    await lockPart(dev.page).waitFor({ state: "visible", timeout: 8000 });
    expectEq(await lockPart(dev.page).getByText(WARNING).count(), shown ? 1 : 0, `warning lines with ${label}`);
  }
  return "the warning shows exactly while a kid exists and a grown-up has no PIN (five combinations)";
});

check("signed-out-free", async ({ browser, size }) => {
  const dev = await signedInDevice(browser, size, [{ name: "Player", kind: "adult", pin: "1234" }, MIA]);
  const { page } = dev;
  await waitPicker(page);
  await tile(page, "Player").click();
  await waitPad(page); // the paired case: the same device, signed in, asks
  await page.evaluate(seedKv, { cloud: { username: dev.username, signedIn: false, revision: 0, savedAt: 0, dirty: false } }); // the stored list still has the PIN
  await page.evaluate(() => sessionStorage.clear());
  await page.goto(`${BASE}/`);
  await waitGame(page);
  expect(!(await padOn(page)), "a signed out device asked for a PIN");
  expect(!(await pickerOn(page)), "a signed out device showed the picker");
  return "a signed out start has no pad even with PINs in the stored list (signed in, the same device asks)";
});

// ---------- what the pad does with the account's list ----------

// Holds, never answers, or fails the page's list requests (GET /api/profiles), and counts them.
async function controlList(page) {
  const ctl = { mode: "pass", asked: 0, held: [] };
  await page.route("**/api/profiles", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    ctl.asked += 1;
    if (ctl.mode === "hold") await new Promise((resolve) => ctl.held.push(resolve));
    if (ctl.mode === "never") return new Promise(() => undefined);
    if (ctl.mode === "fail") return route.abort();
    return route.continue();
  });
  ctl.releaseAll = () => ctl.held.splice(0).forEach((resolve) => resolve());
  return ctl;
}
const fireVisible = (page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
const fireHidden = (page) =>
  page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    delete document.visibilityState;
  });
const settle = (page) => page.waitForTimeout(600);

check("gate-refresh", async ({ browser, size }) => {
  const spec = [{ name: "Player", kind: "adult", pin: "1234" }, MIA];
  // 1. a PIN cleared on the server before the pad opens: the pad opens, its answer is held, then released, and the player is let in with no entry
  {
    const dev = await signedInDevice(browser, size, spec, { start: false });
    const { page } = dev;
    const ctl = await controlList(page);
    ctl.mode = "hold";
    await serverPatch(dev, { id: dev.idOf("Player"), pinHash: null });
    await page.goto(`${BASE}/`);
    await waitPicker(page);
    await tile(page, "Player").click();
    await waitPad(page);
    for (let waited = 0; ctl.asked < 1 && waited < 50; waited++) await page.waitForTimeout(100);
    expect(ctl.asked >= 1, "the pad did not ask for the list when it opened");
    expect(!(await gameOn(page)), "the game opened before the held answer came");
    ctl.releaseAll();
    await waitGame(page);
  }
  // 2. cleared while the pad is up: after the page comes back to the front the player is let in with no entry
  {
    const dev = await signedInDevice(browser, size, spec);
    const { page } = dev;
    await waitPicker(page);
    await tile(page, "Player").click();
    await waitPad(page);
    await settle(page);
    await serverPatch(dev, { id: dev.idOf("Player"), pinHash: null });
    expect(await padOn(page) && !(await gameOn(page)), "the pad went away before the page came back to the front");
    await fireVisible(page);
    await waitGame(page);
  }
  // 3. changed while the pad is up: the old PIN is a wrong entry, the new one is right, and no list request follows the refresh's own
  // 4. one visibilitychange sends exactly one list request, and a hidden one none
  {
    const dev = await signedInDevice(browser, size, spec);
    const { page } = dev;
    const ctl = await controlList(page);
    await waitPicker(page);
    await tile(page, "Player").click();
    await waitPad(page);
    await settle(page);
    const base = ctl.asked;
    expect(base >= 1, "the pad did not ask for the list when it opened");
    await fireVisible(page);
    await settle(page);
    expectEq(ctl.asked, base + 1, "list requests after one visibilitychange to visible");
    await fireHidden(page);
    await settle(page);
    expectEq(ctl.asked, base + 1, "list requests after a visibilitychange to hidden");
    await serverPatch(dev, { id: dev.idOf("Player"), pinHash: hashOf("5678") });
    await fireVisible(page);
    await settle(page);
    const after = ctl.asked;
    expectEq(after, base + 2, "list requests after the second visibilitychange to visible");
    await wrongEntry(page, "1234"); // the old PIN is wrong now
    expectEq(ctl.asked, after, "list requests sent by a wrong entry");
    expect(!(await gameOn(page)), "the old PIN opened the game after the server changed it");
    await clickKeys(page, "5678");
    await waitGame(page);
  }
  // 5. a list request that never answers, or fails, does not stop the pad: a wrong entry is counted at once
  for (const mode of ["never", "fail"]) {
    const dev = await signedInDevice(browser, size, spec, { start: false });
    const { page } = dev;
    const ctl = await controlList(page);
    ctl.mode = mode;
    await page.goto(`${BASE}/`);
    await waitPicker(page);
    await tile(page, "Player").click();
    await waitPad(page);
    await wrongEntry(page, "0000");
    expectEq(await page.evaluate(readKv, "pin-tries"), { count: 1, until: 0 }, `the tries record after a wrong entry with a list request that ${mode === "never" ? "never answers" : "fails"}`);
    await clickKeys(page, "1234");
    await waitGame(page);
  }
  // 6. a kid's Settings pad: the PIN cleared on the server lets the player in after the page comes back to the front
  {
    const dev = await signedInDevice(browser, size, spec);
    const { page } = dev;
    await enterAs(dev, "Mia");
    await openSettings(page);
    await waitPad(page);
    await settle(page);
    expect((await settingsPanel(page).count()) === 0, "Settings opened before the PIN or the refresh");
    await serverPatch(dev, { id: dev.idOf("Player"), pinHash: null });
    await fireVisible(page);
    await settingsPanel(page).waitFor({ state: "visible", timeout: 8000 });
  }
  return "the pad follows the list: released, cleared, changed, one request per visible event, a dead request does not block, a kid's Settings pad follows too";
});

// ---------- the layout of the pad and the Lock part ----------

// Run in the page. Everything wrong with the pad at a window of W x H, as text ([] when nothing). The measures are the boxes the page drew (getBoundingClientRect, and a Range around
// what is written in a key), never scrollWidth alone: the pad scrolls and clips, which scrollWidth does not show. `cancel` and `waiting` say what the state should show, so a pad
// that lost its Cancel key or its seconds fails here and is not measured as another state.
function padProblems({ W, H, cancel, waiting }) {
  const problems = [];
  const pad = document.querySelector(".pad");
  if (!pad) return ["no pad on screen"];
  const rect = (el) => el.getBoundingClientRect();
  const at = (r) => `${r.left.toFixed(1)},${r.top.toFixed(1)} ${r.width.toFixed(1)}x${r.height.toFixed(1)}`;
  const label = (el) => el.getAttribute("aria-label") ?? ((el.textContent ?? "").trim().slice(0, 12) || el.tagName);
  if (document.documentElement.scrollWidth > W) problems.push(`page scrollWidth ${document.documentElement.scrollWidth} is past ${W}`);
  const p = rect(pad);
  if (Math.abs(p.left) > 1 || Math.abs(p.top) > 1 || Math.abs(p.width - W) > 1 || Math.abs(p.height - H) > 1) problems.push(`the pad is ${at(p)}, not the ${W}x${H} window`);
  if (pad.scrollHeight > pad.clientHeight + 1 || pad.scrollWidth > pad.clientWidth + 1) problems.push(`the pad scrolls: content ${pad.scrollWidth}x${pad.scrollHeight} in ${pad.clientWidth}x${pad.clientHeight}`);
  for (const el of pad.querySelectorAll("*")) {
    if (el.closest(".pad-status")) continue; // the line for a screen reader is one clipped pixel
    const r = rect(el);
    if (r.left < -0.5 || r.top < -0.5 || r.right > W + 0.5 || r.bottom > H + 0.5) problems.push(`${el.tagName} "${label(el)}" at ${at(r)} is past the window`);
  }
  const keys = [...pad.querySelectorAll(".pad-keys button")];
  const cancelKey = pad.querySelector(".pad-cancel");
  if (keys.length !== 11) problems.push(`${keys.length} keys in the grid, not 11`);
  if ((cancelKey !== null) !== cancel) problems.push(`Cancel is ${cancelKey ? "there" : "missing"}, expected ${cancel ? "there" : "missing"}`);
  const waitText = (pad.querySelector(".pad-wait")?.textContent ?? "").trim();
  if ((waitText !== "") !== waiting) problems.push(`the seconds are ${waitText === "" ? "missing" : `"${waitText}"`}, expected ${waiting ? "a number" : "none"}`);
  const touchable = cancelKey ? [...keys, cancelKey] : keys;
  for (const key of touchable) {
    const r = rect(key);
    if (r.width < 44 || r.height < 44) problems.push(`key "${label(key)}" is ${r.width.toFixed(1)} x ${r.height.toFixed(1)}, under 44`);
    const inside = (inner, what) => {
      if (inner.width > 0 && (inner.left < r.left - 0.5 || inner.right > r.right + 0.5 || inner.top < r.top - 0.5 || inner.bottom > r.bottom + 0.5)) problems.push(`${what} of key "${label(key)}" at ${at(inner)} is outside the key ${at(r)}`);
    };
    const range = document.createRange();
    range.selectNodeContents(key);
    inside(range.getBoundingClientRect(), "the content");
    const drawn = key.querySelector("svg");
    if (drawn) inside(rect(drawn), "the drawing");
  }
  const parts = [["lock picture", pad.querySelector(".pad-top > img")], ["dots", pad.querySelector(".pad-dots")], ...touchable.map((key) => [`key "${label(key)}"`, key])];
  if (waiting) parts.push(["seconds", pad.querySelector(".pad-wait")]);
  if (parts.some(([, el]) => el === null)) return [...problems, "a part of the pad is missing"];
  for (let a = 0; a < parts.length; a++) {
    for (let b = a + 1; b < parts.length; b++) {
      const x = rect(parts[a][1]);
      const y = rect(parts[b][1]);
      const w = Math.min(x.right, y.right) - Math.max(x.left, y.left);
      const h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
      if (w > 0.5 && h > 0.5) problems.push(`${parts[a][0]} and ${parts[b][0]} overlap (${w.toFixed(1)} x ${h.toFixed(1)})`);
    }
  }
  const wait = pad.querySelector(".pad-wait");
  if (waiting && wait) {
    const range = document.createRange();
    range.selectNodeContents(wait);
    const t = range.getBoundingClientRect();
    const w = rect(wait);
    if (t.left < w.left - 0.5 || t.right > w.right + 0.5 || t.top < w.top - 0.5 || t.bottom > w.bottom + 0.5) problems.push(`the seconds at ${at(t)} are outside their box ${at(w)}`);
  }
  return problems;
}

// Run in the page. The Lock part of Settings at window width W: its words (each line of each text, by Range), its buttons and its box, against the panel and the window. `buttons` is
// the list of button names it must show, `status` the status line (or ""), `warning` whether the line about kids shows: a part in another state fails here.
function lockProblems({ W, buttons, status, warning }) {
  const problems = [];
  const panel = document.querySelector('[role="dialog"][aria-label="Settings"]');
  if (!panel) return ["no Settings panel on screen"];
  const part = [...panel.querySelectorAll("fieldset")].find((f) => (f.querySelector("legend")?.textContent ?? "").trim() === "Lock");
  if (!part) return ["no Lock part in Settings"];
  const at = (r) => `${r.left.toFixed(1)},${r.top.toFixed(1)} ${r.width.toFixed(1)}x${r.height.toFixed(1)}`;
  const pr = panel.getBoundingClientRect();
  const box = part.getBoundingClientRect();
  const right = Math.min(pr.right, W) + 0.5;
  if (document.documentElement.scrollWidth > W) problems.push(`page scrollWidth ${document.documentElement.scrollWidth} is past ${W}`);
  if (box.left < pr.left - 0.5 || box.right > right) problems.push(`the Lock part ${at(box)} is past the panel ${at(pr)} or the window`);
  const names = [...part.querySelectorAll("button")].map((b) => (b.textContent ?? "").trim());
  if (JSON.stringify(names) !== JSON.stringify(buttons)) problems.push(`buttons ${JSON.stringify(names)}, expected ${JSON.stringify(buttons)}`);
  const lines = [...part.querySelectorAll("p")].map((e) => (e.textContent ?? "").trim());
  if (!lines.some((line) => line.startsWith("Dad has"))) problems.push("the hint line is missing");
  const kidsLine = "Kids can open a grown-up player that has no PIN.";
  const others = lines.filter((line) => !line.startsWith("Dad has") && line !== kidsLine);
  if (JSON.stringify(others) !== JSON.stringify(status === "" ? [] : [status])) problems.push(`status lines ${JSON.stringify(others)}, expected ${JSON.stringify(status)}`);
  if (lines.includes(kidsLine) !== warning) problems.push(`the line about kids is ${warning ? "missing" : "there"}`);
  const walker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
  let texts = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if ((node.textContent ?? "").trim() === "") continue;
    texts += 1;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const r of range.getClientRects()) {
      if (r.left < box.left - 0.5 || r.right > box.right + 0.5 || r.right > right) problems.push(`text "${(node.textContent ?? "").trim().slice(0, 20)}" line ${at(r)} is past the Lock part ${at(box)}`);
    }
  }
  if (texts < 3) problems.push(`only ${texts} texts read in the Lock part`);
  for (const button of part.querySelectorAll("button")) {
    const r = button.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(button);
    const t = range.getBoundingClientRect();
    if (t.left < r.left - 0.5 || t.right > r.right + 0.5 || t.top < r.top - 0.5 || t.bottom > r.bottom + 0.5) problems.push(`the words of "${(button.textContent ?? "").trim()}" ${at(t)} are outside the button ${at(r)}`);
    if (r.right > right) problems.push(`button "${(button.textContent ?? "").trim()}" ${at(r)} is past the window`);
  }
  return problems;
}

check("fit-pad", async ({ browser, size }) => {
  const [W, H] = size;
  const done = [];
  const pad = async (page, what, state) => {
    expectEq(await page.evaluate(padProblems, { W, H, ...state }), [], `${what}`);
    done.push(what);
  };
  const lock = async (page, what, state) => {
    expectEq(await page.evaluate(lockProblems, { W, ...state }), [], `${what}`);
    done.push(what);
  };
  const options = { mobile: true, clock: true };
  // 1. the start pad of an account with two players (Cancel), then the same pad in a wait
  {
    const dev = await signedInDevice(browser, size, [{ name: "Dad", kind: "adult", pin: "1234" }, MIA], options);
    const { page } = dev;
    await waitPicker(page);
    await tile(page, "Dad").click();
    await waitPad(page);
    await pad(page, "start pad with Cancel", { cancel: true, waiting: false });
    for (let n = 1; n <= 5; n++) await wrongEntry(page, "0000");
    expectEq(await waitNumber(page), "60", "seconds shown after the fifth wrong entry");
    await pad(page, "start pad in a wait", { cancel: true, waiting: true });
  }
  // 2. the start pad of an account with one player: no Cancel
  {
    const dev = await signedInDevice(browser, size, [{ name: "Dad", kind: "adult", pin: "1234" }], options);
    await waitPad(dev.page);
    await pad(dev.page, "start pad without Cancel", { cancel: false, waiting: false });
  }
  // 3. a kid taps Settings: the pad asks for a grown-up's PIN; the page behind it (the game) is measured first
  {
    const dev = await signedInDevice(browser, size, [{ name: "Dad", kind: "adult", pin: "1234" }, MIA], options);
    const { page } = dev;
    await enterAs(dev, "Mia");
    // (read until two reads 150 ms apart agree: a page still laying out right after it opened may be wider for a moment; one that stays wider fails, and so does one that never agrees in 20 reads)
    let before = -1;
    let settled = false;
    for (let reads = 0; reads < 20 && !settled; reads++) {
      const now = await page.evaluate(() => document.documentElement.scrollWidth);
      settled = now === before;
      before = now;
      if (!settled) await page.waitForTimeout(150);
    }
    expect(settled, `the width of the game behind the pad was still changing after 20 reads (last read ${before})`);
    if (before > W) {
      const wide = await page.evaluate((limit) => [...document.querySelectorAll("body *")].filter((el) => el.getBoundingClientRect().right > limit + 0.5).slice(0, 3).map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)}`), W);
      throw new Error(`the game behind the pad is ${before} wide in a ${W} window, after the width stopped changing; reaching past it: ${wide.join(", ") || "nothing found"}`);
    }
    await openSettings(page);
    await waitPad(page);
    await pad(page, "Settings pad", { cancel: true, waiting: false });
  }
  // 4. a grown-up's seventh tap on the version: the developer pad
  {
    const dev = await signedInDevice(browser, size, [{ name: "Dad", kind: "adult", pin: "1234" }, MIA], options);
    const { page } = dev;
    await enterAs(dev, "Dad", "1234");
    await openSettings(page);
    await tapVersion(page, 7);
    await waitPad(page);
    await pad(page, "developer pad", { cancel: true, waiting: false });
  }
  // 5. the Lock part of a grown-up with no PIN, the Set pad over Settings, the part again once the PIN is saved, and then the Change and Remove pads over it
  {
    const dev = await signedInDevice(browser, size, [{ name: "Dad", kind: "adult" }, MIA], options);
    const { page } = dev;
    await enterAs(dev, "Dad");
    await openSettings(page);
    await lockPart(page).scrollIntoViewIfNeeded({ timeout: 5000 });
    await lock(page, "Lock part with no PIN", { buttons: ["Set a PIN"], status: "", warning: true });
    await lockButton(page, "Set a PIN").click();
    await waitPad(page);
    await clickKeys(page, "123");
    await pad(page, "Set pad over Settings", { cancel: true, waiting: false });
    await clickKeys(page, "41234");
    await settingsPanel(page).locator('p[role="status"]', { hasText: "PIN saved." }).waitFor({ state: "visible", timeout: 8000 });
    await lockPart(page).scrollIntoViewIfNeeded({ timeout: 5000 });
    await lock(page, "Lock part with a PIN and its status", { buttons: ["Change PIN", "Remove PIN"], status: "PIN saved.", warning: false });
    for (const [button, what] of [["Change PIN", "Change pad over Settings"], ["Remove PIN", "Remove pad over Settings"]]) {
      await lockButton(page, button).click();
      await waitPad(page);
      await pad(page, what, { cancel: true, waiting: false });
      await page.locator(".pad-cancel").click();
      await dialog(page).waitFor({ state: "hidden", timeout: 5000 });
    }
  }
  return `${done.length} states measured at ${W}x${H}: ${done.join("; ")}`;
});

// ---------- the runner ----------

const sizeKey = ([w, h, r]) => `${w}x${h}@${r}`;
const windowsFor = (id) => {
  const sizes = META[id].sizes;
  return sizeFilter === null ? sizes : sizes.filter((size) => sizeFilter.some((f) => sizeKey(f) === sizeKey(size)));
};

let browser;
try {
  browser = await chromium.launch();
} catch (error) {
  console.error(`script error: Chromium did not start: ${oneLine(error?.message ?? error)}`);
  process.exit(2);
}
let passed = 0;
let failed = 0;
const ranZero = [];
try {
  for (const id of wanted) {
    const windows = windowsFor(id);
    if (windows.length === 0) ranZero.push(id);
    for (const size of windows) {
      const label = `${id}@${sizeKey(size)}`;
      try {
        PAGE_ERRORS.length = 0;
        const note = await withTimeout(CHECKS[id]({ browser, size }), CHECK_TIMEOUT_MS);
        await new Promise((resolve) => setTimeout(resolve, 300)); // (an error the page raises a moment after the check's last step; 300 ms is a judgment, a later one is not seen)
        const raised = PAGE_ERRORS.flat().map((message) => String(message).split("\n")[0]);
        if (raised.length > 0) throw new Error(`the page raised an uncaught error: ${raised.slice(0, 2).join(" | ")}`);
        passed += 1;
        console.log(`PASS ${label}: ${oneLine(note ?? "")}`);
      } catch (error) {
        failed += 1;
        console.log(`FAIL ${label}: ${oneLine(error?.message ?? error)}`);
      } finally {
        await Promise.allSettled(OPEN_CONTEXTS.splice(0).map((open) => open.close()));
      }
    }
  }
} catch (error) {
  console.error(`script error: ${oneLine(error?.message ?? error)}`);
  process.exitCode = 2;
} finally {
  try {
    await browser.close();
  } catch (error) {
    console.error(`script error: the browser did not close: ${oneLine(error?.message ?? error)}`);
    process.exitCode = 2;
  }
}
console.log(`SUMMARY passed=${passed} failed=${failed}`);
if (process.exitCode === 2) process.exit(2);
if (ONLY !== null && ranZero.length > 0) {
  console.error(`script error: ran zero times: ${ranZero.join(", ")}`);
  process.exit(2);
}
process.exit(failed > 0 ? 1 : passed > 0 ? 0 : 2);

