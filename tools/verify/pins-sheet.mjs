// The contact sheet of the PIN lock (profiles slice 2, docs/profiles-plan.md section 11.3). It has NO assertions: it takes pictures, and I look at them before the layout check
// (fit-pad in pins-browser.mjs) is written. One picture per scenario and window, in a mobile window (isMobile, hasTouch), at the window's own size (not full page):
//   start-empty   the start pad opened from a picker tile (two players: Cancel is there)       start-2     the same with two digits typed
//   start-only    the start pad of an account with one player (no Cancel)                      wait        the pad after five wrong entries: the seconds and the keys disabled
//   settings-pad  a kid taps Settings: the pad that asks for a grown-up's PIN                  lock-nopin  the Lock part of an adult with no PIN (the warning line shows)
//   lock-pin      the Lock part of an adult with a PIN (Change and Remove)                     lock-set-3  the Set pad over Settings with three digits typed
//   lock-saved    the Lock part after a PIN was set (the status line)
// Not taken: the shake after a wrong entry and the pulse while a PIN is checked (animations; a picture is taken with them settled).
// Run: node pins-sheet.mjs --base http://127.0.0.1:4186 [--code family-code] [--out DIR] [--only id,id] [--sizes 360x640@2]   (run-pins.sh --sheet starts the server and the database)
// Pictures: DIR/<W>x<H>@<ratio>-<scenario>.png. Exit: 0 every picture taken; 1 a scenario failed (named); 2 the script broke (bad flag, no Playwright, the output directory or Chromium could not be made or started).
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const require = createRequire(process.env.PLAYWRIGHT_FROM ?? join(homedir(), "homelab-dashboard", "package.json"));
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch (err) {
  console.error(`script error: playwright not found (set PLAYWRIGHT_FROM to a package.json next to a node_modules that has it): ${err.message}`);
  process.exit(2);
}

const SIZES = [[320, 568, 1], [320, 568, 2], [360, 640, 1], [360, 640, 2], [390, 844, 1], [390, 844, 2], [740, 360, 2], [844, 390, 2]];
const IDS = ["start-empty", "start-2", "start-only", "wait", "settings-pad", "lock-nopin", "lock-pin", "lock-set-3", "lock-saved"];

const argv = process.argv.slice(2);
for (const arg of argv) {
  if (arg.startsWith("--") && !["--base", "--code", "--out", "--only", "--sizes"].includes(arg)) {
    console.error(`script error: unknown flag ${arg}`);
    process.exit(2);
  }
}
const flag = (name, fallback = null) => {
  const at = argv.indexOf(name);
  if (at === -1) return fallback;
  const value = argv[at + 1];
  if (value === undefined || value.startsWith("--")) {
    console.error(`script error: ${name} needs a value`);
    process.exit(2);
  }
  return value;
};
const BASE = flag("--base");
const CODE = flag("--code", "family-code");
const OUT = flag("--out", join(process.env.VERIFY_OUT ?? join(tmpdir(), "broodkeep-verify"), "pins-sheet"));
if (!BASE) {
  console.error("script error: --base is required");
  process.exit(2);
}
const only = flag("--only");
const wantedIds = only === null ? IDS : only.split(",").map((id) => id.trim());
for (const id of wantedIds) {
  if (!IDS.includes(id)) {
    console.error(`script error: unknown scenario "${id}" (known: ${IDS.join(", ")})`);
    process.exit(2);
  }
}
const sizeText = flag("--sizes");
const sizes =
  sizeText === null
    ? SIZES
    : sizeText.split(",").map((text) => {
        const m = /^(\d+)x(\d+)@(\d)$/.exec(text.trim());
        if (!m) {
          console.error(`script error: bad size "${text}" (want 390x844@1)`);
          process.exit(2);
        }
        return [Number(m[1]), Number(m[2]), Number(m[3])];
      });

// A PIN hash made by Node's own PBKDF2, in the format of src/sync/pin.ts (100,000 rounds is the fewest the format allows).
function hashOf(pin) {
  const salt = randomBytes(16);
  return `pbkdf2$100000$${salt.toString("base64url")}$${pbkdf2Sync(pin, salt, 100_000, 32, "sha256").toString("base64url")}`;
}

// Runs in the page: the account through the real routes, its profiles, their PINs. `spec` is [{ name, kind, pinHash }], the first one the account's first profile (an adult).
async function makeAccount({ username, code, spec }) {
  const send = async (method, path, body) => {
    const response = await fetch(path, { method, credentials: "same-origin", headers: body === undefined ? {} : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${JSON.stringify(data)}`);
    return data;
  };
  await send("POST", "/api/register", { username, key: "a".repeat(43), code });
  let { profiles } = await send("GET", "/api/profiles");
  if (spec[0].name !== profiles[0].name) await send("PATCH", "/api/profiles", { id: profiles[0].id, name: spec[0].name });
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

// A mobile window with an account made on the server and a device that is signed in to it; the game is started on it.
async function device(browser, [width, height, ratio], spec) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: ratio, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  try {
    const page = await context.newPage();
    const username = `u${randomBytes(5).toString("hex")}`;
    const stub = `${BASE}/blank`;
    await page.route(stub, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>blank</title>" }));
    await page.goto(stub);
    const list = await page.evaluate(makeAccount, { username, code: CODE, spec: spec.map((p) => ({ name: p.name, kind: p.kind, pinHash: p.pin ? hashOf(p.pin) : null })) });
    await page.evaluate(seedKv, { cloud: { username, signedIn: true, revision: 0, savedAt: 0, dirty: false }, profiles: { username, list } });
    await page.unroute(stub);
    await page.goto(`${BASE}/`);
    return { context, page };
  } catch (error) {
    await context.close(); // (the caller has no handle on it yet)
    throw error;
  }
}

const dialog = (page) => page.locator('[role="dialog"][aria-label="PIN"]');
const settingsPanel = (page) => page.locator('[role="dialog"][aria-label="Settings"]');
const lockPart = (page) => settingsPanel(page).locator("fieldset", { has: page.locator("legend", { hasText: /^Lock$/ }) });
const tile = (page, name) => page.locator(".who-tile", { hasText: name });
const waitPicker = (page) => page.locator(".picker-grid").waitFor({ state: "visible", timeout: 8000 });
const waitPad = (page) => dialog(page).waitFor({ state: "visible", timeout: 8000 });
const waitGame = (page) => page.locator("canvas.room").waitFor({ state: "visible", timeout: 8000 });
async function keys(page, text) {
  for (const digit of text) await page.locator(".pad-keys button", { hasText: new RegExp(`^${digit}$`) }).click({ timeout: 5000 });
}
// After a wrong entry: the dots have cleared again.
const dotsClear = (page) => page.waitForFunction(() => document.querySelectorAll('.pad-dot[data-filled="true"]').length === 0, undefined, { timeout: 8000, polling: 100 });
async function toSettings(page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click({ timeout: 5000 });
}
async function toLockPart(page) {
  await settingsPanel(page).waitFor({ state: "visible", timeout: 8000 });
  await lockPart(page).scrollIntoViewIfNeeded({ timeout: 5000 });
}

const DAD = { name: "Dad", kind: "adult", pin: "1234" };
const DAD_FREE = { name: "Dad", kind: "adult" };
const MIA = { name: "Mia", kind: "kid" };

const SCENARIOS = {
  "start-empty": { spec: [DAD, MIA], run: async (page) => { await waitPicker(page); await tile(page, "Dad").click(); await waitPad(page); } },
  "start-2": { spec: [DAD, MIA], run: async (page) => { await waitPicker(page); await tile(page, "Dad").click(); await waitPad(page); await keys(page, "12"); } },
  "start-only": { spec: [DAD], run: async (page) => { await waitPad(page); } },
  wait: {
    spec: [DAD],
    run: async (page) => {
      await waitPad(page);
      for (let i = 0; i < 5; i++) {
        await keys(page, "1111");
        await dotsClear(page);
      }
      await page.waitForFunction(() => (document.querySelector(".pad-wait")?.textContent ?? "").trim() !== "", undefined, { timeout: 8000, polling: 100 });
    },
  },
  "settings-pad": { spec: [DAD, MIA], run: async (page) => { await waitPicker(page); await tile(page, "Mia").click(); await waitGame(page); await toSettings(page); await waitPad(page); } },
  "lock-nopin": { spec: [DAD_FREE, MIA], run: async (page) => { await waitPicker(page); await tile(page, "Dad").click(); await waitGame(page); await toSettings(page); await toLockPart(page); } },
  "lock-pin": { spec: [DAD, MIA], run: async (page) => { await waitPicker(page); await tile(page, "Dad").click(); await waitPad(page); await keys(page, "1234"); await waitGame(page); await toSettings(page); await toLockPart(page); } },
  "lock-set-3": {
    spec: [DAD_FREE, MIA],
    run: async (page) => {
      await waitPicker(page);
      await tile(page, "Dad").click();
      await waitGame(page);
      await toSettings(page);
      await toLockPart(page);
      await page.getByRole("button", { name: "Set a PIN", exact: true }).click();
      await waitPad(page);
      await keys(page, "123");
    },
  },
  "lock-saved": {
    spec: [DAD_FREE, MIA],
    run: async (page) => {
      await waitPicker(page);
      await tile(page, "Dad").click();
      await waitGame(page);
      await toSettings(page);
      await toLockPart(page);
      await page.getByRole("button", { name: "Set a PIN", exact: true }).click();
      await waitPad(page);
      await keys(page, "12341234");
      await settingsPanel(page).locator('p[role="status"]', { hasText: "PIN saved." }).waitFor({ state: "visible", timeout: 8000 });
      await toLockPart(page);
    },
  },
};

let browser;
try {
  mkdirSync(OUT, { recursive: true });
  browser = await chromium.launch();
} catch (error) {
  console.error(`script error: could not make ${OUT} or start Chromium: ${String(error?.message ?? error).replace(/\s+/g, " ").slice(0, 300)}`);
  process.exit(2);
}
let taken = 0;
const failed = [];
for (const size of sizes) {
  for (const id of wantedIds) {
    const name = `${size[0]}x${size[1]}@${size[2]}-${id}`;
    let dev = null;
    try {
      dev = await device(browser, size, SCENARIOS[id].spec);
      await SCENARIOS[id].run(dev.page);
      await dev.page.waitForTimeout(400); // (the entry transitions have ended)
      await dev.page.screenshot({ path: join(OUT, `${name}.png`), animations: "disabled" });
      taken += 1;
      console.log(`shot ${name}`);
    } catch (err) {
      failed.push(name);
      console.log(`FAIL ${name}: ${String(err.message).replace(/\s+/g, " ").slice(0, 300)}`);
    } finally {
      if (dev) await dev.context.close();
    }
  }
}
await browser.close();
console.log(`SHEET: ${taken} pictures taken, ${failed.length} failed${failed.length ? ` (${failed.join(", ")})` : ""}, in ${OUT}`);
process.exit(failed.length ? 1 : 0);
