// Browser checks for the secret adults (A5, docs/adult-a5-plan.md sections 5 and 8): the Book's Secret page in Adult Mode and in Kid Mode (the Kid compare does not visit the Book), the
// recipe cards, the count and percent, the Forecast's shell rows, headings, lead line and what-if line, a young that grows up into a secret (and one that does not) on the fake clock, and the layout.
//
// Run: node secret-browser.mjs --base http://127.0.0.1:4180 [--only id1,id2] [--sizes 320x568@1,360x640@2] [--modes kid,adult]
// Exit: 0 when no check failed and at least one ran; 1 when any FAIL; 2 when the script broke (a requested --only id ran zero times, an unknown id, a bad flag, or a crash outside a check).
// A check that throws or times out prints a FAIL line, never a crash, with one exception: a ScriptError (a saved game that cannot be read: gen-saves-secret.sh was not run) leaves the run and exits 2.
// Each check says which windows it runs in (META).
// The saves come from gen-saves-secret (saves/secret-<scenario>-<mode>.json, written beforehand). Expected values are literals here (the words from the plan, the colours from the palettes in
// src/data/forms); the page's own functions are never used to compute them. Real input throughout: mouse clicks on the real buttons.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

// Playwright is not a dependency of the game. PLAYWRIGHT_FROM names a package.json next to a node_modules that has it.
const require = createRequire(process.env.PLAYWRIGHT_FROM ?? join(homedir(), "homelab-dashboard", "package.json"));
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch (err) {
  // Exit 1 means "a check failed" here, so a missing Playwright is a script error (2).
  console.error(`script error: playwright not found (set PLAYWRIGHT_FROM to a package.json next to a node_modules that has it): ${err.message}`);
  process.exit(2);
}

// Everything these scripts make (saves, screenshots, builds, copies) goes to VERIFY_OUT, never into the repo.
const OUT = process.env.VERIFY_OUT ?? join(tmpdir(), "broodkeep-verify");
const SAVES = join(OUT, "saves");

// Game time 2026-11-22T15:00:00Z (frozen).
const T = 1795359600000;
const MIN = 60_000;
const CHECK_TIMEOUT_MS = 150_000;

// Colours in the room picture, from the palettes in src/data/forms: Mossmantle's cap (letter C of its palette in forms/secret.ts) and Hollowbloom's body (letter B of its palette in forms/land.ts).
const C = { mossCap: "#4f7a3a", hollowBody: "#3d8058" };
// The least number of exact-colour pixels a drawn creature must show: a "was it drawn at all" floor, not a size check. Counted from the drawings (idle frame 0, 48 x 48 drawing pixels):
// Mossmantle has 329 pixels of C, Hollowbloom 106 of B. The first run in the 360x640 ratio-2 window counted 8840 and 2610 canvas pixels (scratch run; each PASS line prints its own count).
// A creature not drawn, or drawn in another palette, gives 0.
const MIN_COLOUR_PIXELS = 40;

const ONE = [[360, 640, 2]];
const PHONES = [[320, 568, 1], [320, 568, 2], [360, 640, 1], [360, 640, 2], [390, 844, 1], [390, 844, 2]];
const SIDEWAYS = [[740, 360, 2], [844, 390, 2]];
const ALL = [...PHONES, ...SIDEWAYS];
const BOTH = ["kid", "adult"];
const META = {
  "book-adult": { sizes: ONE, modes: ["adult"] },
  "book-kid": { sizes: ONE, modes: ["kid"] },
  "book-all65": { sizes: ONE, modes: ["adult"] },
  "forecast-rows": { sizes: ONE, modes: ["adult"] },
  "forecast-kid": { sizes: ONE, modes: ["kid"] },
  "grows-secret": { sizes: ONE, modes: BOTH },
  "grows-ordinary": { sizes: ONE, modes: BOTH },
  "fit-book": { sizes: ALL, modes: BOTH },
  "fit-forecast": { sizes: ALL, modes: ["adult"] },
};
const ALL_IDS = Object.keys(META);

// The words the plan fixes (decisions 6 and 7, edge cases 19 and 20), written out here and never read from the game.
const SECRET_STEP = (others) =>
  `Young: after 48 hours, with 5 hunger cells (a feeding that fills it up), 5 happy cells (happiness reaching full) and no mistakes, and at least 2 cells (30 awake minutes) in each of the ${others}.`;
const HIDDEN_LINE = "A secret form. It grows from a creature you have not raised yet.";
const HINT = "Shells from both other fields";
const NOTE_FULL = "Enough: the secret needs 2 here";
const NOTE_NONE = "0 of 15 awake minutes toward the next cell. The secret needs 2 here";
const NOTE_TEN = "10 of 15 awake minutes toward the next cell. The secret needs 2 here";

// ---------- small helpers ----------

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

// Runs in the page: how many pixels of the room's picture are exactly each of these colours (fully opaque ones only).
function countColours(wanted) {
  const canvas = document.querySelector("canvas.room");
  if (!canvas) throw new Error("no room canvas");
  const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
  const key = (hex) => (parseInt(hex.slice(1, 3), 16) << 16) | (parseInt(hex.slice(3, 5), 16) << 8) | parseInt(hex.slice(5, 7), 16);
  const byKey = new Map(wanted.map((hex) => [key(hex), hex]));
  const out = Object.fromEntries(wanted.map((hex) => [hex, 0]));
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] !== 255) continue;
    const hex = byKey.get((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
    if (hex) out[hex] += 1;
  }
  return out;
}

// Runs in the page: what the Book says, as text. `cells` are the cells of the Secret page; `card` is the open card (Adult Mode), or null.
function bookFacts() {
  const norm = (s) => s.replace(/\s+/g, " ").trim();
  const dialog = document.querySelector('section.panel[role="dialog"][aria-label="Creature Book"]');
  if (!dialog) throw new Error("the Book is not open");
  const pages = [...dialog.querySelectorAll("section.book-page")];
  const secret = pages.filter((p) => norm(p.querySelector("h3")?.textContent ?? "") === "Secret");
  const cells = secret.length === 1
    ? [...secret[0].querySelectorAll("li.book-cell")].map((li) => ({
        name: norm(li.querySelector(".book-name")?.textContent ?? ""),
        found: li.getAttribute("data-found"),
        hint: li.querySelector(".book-hint") ? norm(li.querySelector(".book-hint").textContent) : null,
        label: li.querySelector("button")?.getAttribute("aria-label") ?? null,
      }))
    : null;
  const card = dialog.querySelector(".book-card");
  const steps = card ? [...card.querySelectorAll("ol.book-steps li")] : [];
  return {
    titles: pages.map((p) => norm(p.querySelector("h3")?.textContent ?? "")),
    secretPages: secret.length,
    count: norm(dialog.querySelector(".panel-body > p.hint")?.textContent ?? ""),
    next: norm(dialog.querySelector("p.book-next")?.textContent ?? ""),
    cells,
    card: card
      ? {
          name: norm(card.querySelector("h4")?.textContent ?? ""),
          text: card.textContent.replace(/\s+/g, " ").trim(),
          steps: steps.map((li) => norm(li.firstChild.textContent)),
          done: steps.map((li) => li.getAttribute("data-done")),
          hints: [...card.querySelectorAll("p.hint")].map((e) => norm(e.textContent)),
          star: !!card.querySelector(".book-card-star"),
        }
      : null,
  };
}

// Runs in the page: the Secret page's row against a row of four: its cells' width, and the gaps left and right of the three.
function secretRowMetrics() {
  const page = [...document.querySelectorAll("section.book-page")].find((p) => p.querySelector("h3")?.textContent.trim() === "Secret");
  const four = [...document.querySelectorAll("ul.book-row")].find((u) => u.children.length === 4);
  if (!page || !four) throw new Error("no Secret page or no row of four");
  const ul = page.querySelector("ul.book-row");
  const cells = [...ul.children].map((li) => li.getBoundingClientRect());
  const box = ul.getBoundingClientRect();
  return {
    count: cells.length,
    cellWidth: cells[0].width,
    refWidth: four.children[0].getBoundingClientRect().width,
    leftGap: cells[0].left - box.left,
    rightGap: box.right - cells[cells.length - 1].right,
  };
}

// Runs in the page: what the Growth Forecast says, as text.
function forecastFacts() {
  const norm = (s) => s.replace(/\s+/g, " ").trim();
  const d = document.querySelector('section.panel[role="dialog"][aria-label="Growth Forecast"]');
  if (!d) throw new Error("the Forecast is not open");
  const rivalsBlock = [...d.querySelectorAll("section.fc-block")].find((s) => s.querySelector("h3")?.textContent.trim() === "What would change it");
  return {
    name: norm(d.querySelector(".fc-name")?.textContent ?? ""),
    sub: norm(d.querySelector(".fc-sub")?.textContent ?? ""),
    headings: [...d.querySelectorAll("h3")].map((h) => norm(h.textContent)),
    rows: [...d.querySelectorAll("li.fc-row")].map((li) => ({
      label: norm(li.querySelector(".fc-label").textContent),
      num: norm(li.querySelector(".fc-num").textContent),
      note: norm(li.querySelector(".fc-note").textContent),
      leads: li.getAttribute("data-leads"),
      steppers: li.querySelectorAll(".fc-step button").length,
    })),
    whatif: norm(d.querySelector(".fc-whatif")?.textContent ?? ""),
    rivals: rivalsBlock ? [...rivalsBlock.querySelectorAll("li")].map((li) => norm(li.textContent)) : [],
  };
}

// Runs in the page: what overflows a window of width W. `which` is "book" (the Secret page, and the open card) or "forecast" (the lead and the rows).
function fitProblems([W, which]) {
  const problems = [];
  const doc = document.documentElement;
  if (doc.scrollWidth > W) problems.push(`page scrollWidth ${doc.scrollWidth} > ${W}`);
  const dialog = document.querySelector('section.panel[role="dialog"]');
  if (!dialog) return ["no dialog"];
  for (const el of dialog.querySelectorAll("*")) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.right > W + 0.5) problems.push(`${el.tagName.toLowerCase()}.${el.getAttribute("class") ?? ""} ends at ${Math.round(r.right)}`);
  }
  const roots =
    which === "book"
      ? [...dialog.querySelectorAll("section.book-page")].filter((p) => p.querySelector("h3")?.textContent.trim() === "Secret").concat([...dialog.querySelectorAll(".book-card")])
      : [...dialog.querySelectorAll(".fc-lead, .fc-rows")];
  if (roots.length === 0) problems.push("nothing to measure");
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

// ---------- page helpers (run in Node, drive the page with real input) ----------

const READY = 'button[aria-label^="Creature Book"]'; // the game has loaded its save once this button is on screen (both modes have it)
async function waitReady(page) {
  await page.waitForSelector(READY, { timeout: 20000 });
  await page.waitForTimeout(400);
}

const dialog = (page) => page.locator('section.panel[role="dialog"][aria-label="Creature Book"]');
const secretPage = (page) => dialog(page).locator("section.book-page").filter({ has: page.locator("h3", { hasText: /^Secret$/ }) });
const secretButton = (page, i) => secretPage(page).locator("button.book-cell-btn").nth(i);

async function openBook(page) {
  await page.locator(READY).first().click();
  await dialog(page).waitFor({ state: "visible", timeout: 5000 });
  await page.waitForTimeout(250);
}

async function openForecast(page) {
  await page.locator('button[aria-label^="Growth Forecast"]').click();
  await page.locator('section.panel[role="dialog"][aria-label="Growth Forecast"]').waitFor({ state: "visible", timeout: 5000 });
  await page.waitForTimeout(250);
}

// Moves the frozen game clock `ms` after T and runs the page's timers once (the one-second tick catches the game up).
async function advance(page, ms) {
  await page.clock.setFixedTime(T + ms);
  await page.clock.runFor(1000);
  await page.waitForTimeout(100);
}

// Lets the page's save timer fire, then reads the saved game until two reads 250 ms apart agree.
async function savedGame(page) {
  await page.clock.runFor(1000);
  let before = JSON.stringify(await page.evaluate(readSave));
  for (let i = 0; i < 8; i++) {
    await page.waitForTimeout(250);
    const now = JSON.stringify(await page.evaluate(readSave));
    if (now === before) return JSON.parse(now);
    before = now;
  }
  throw new Error("the saved game kept changing for two seconds");
}

// A saved game the run cannot read is the script's problem (exit 2, not a FAIL line): gen-saves-secret.sh was not run, or wrote another name.
class ScriptError extends Error {}
function seedOf(scenario, mode) {
  const file = join(SAVES, `secret-${scenario}-${mode}.json`);
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    throw new ScriptError(`cannot read the saved game ${file}: ${err.message}`);
  }
}

// Starts a game in the page's own origin: the saved game is written to IndexedDB from a stub page, then the app loads and finds it.
async function openGame(env, scenario, mode, track) {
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
  await page.clock.install({ time: T });
  await page.clock.setFixedTime(T);
  const stub = `${env.base}/seed`;
  await page.route(stub, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>seed</title>" }));
  await page.goto(stub);
  await page.evaluate(seedSave, seedOf(scenario, mode));
  await page.goto(`${env.base}/`);
  await waitReady(page);
  return page;
}

// ---------- the checks: each returns a detail string, or throws ----------

const checks = {
  // Adult Mode's Book: the page, the count, the cards of a secret before and after the creature it grows from is raised.
  "book-adult": async (open) => {
    const four = ["Land", "Water", "Sky"];
    // nothing of a secret known (a Pebblin): the card is one line
    let page = await open("book-none");
    await openBook(page);
    let f = await page.evaluate(bookFacts);
    expectEq(f.titles.slice(-2), ["Special", "Secret"], "the last two pages");
    expectEq(f.secretPages, 1, "Secret pages");
    if (!f.count.startsWith("2 of 68 creatures raised")) throw new Error(`count line "${f.count}"`);
    expectEq(f.cells, Array(3).fill({ name: "???", found: "false", hint: null, label: "???, not raised yet" }), "the Secret cells");
    await secretButton(page, 0).click();
    f = await page.evaluate(bookFacts);
    expectEq(f.card.name, "Not raised yet", "card heading");
    expectEq(f.card.steps, [], "steps before the parent is raised");
    expectEq(f.card.text, `Not raised yet${HIDDEN_LINE}Close`, "the whole card text (no field, no food, no note)");
    // the Sporeling raised: the recipe in four steps, the last two not done
    page = await open("book-parent");
    await openBook(page);
    f = await page.evaluate(bookFacts);
    if (!f.count.startsWith("3 of 68 creatures raised")) throw new Error(`count line "${f.count}"`);
    await secretButton(page, 0).click();
    f = await page.evaluate(bookFacts);
    expectEq(f.card.name, "Not raised yet", "card heading, parent raised");
    expectEq(f.card.steps.length, 4, "steps after the parent is raised");
    expectEq(f.card.steps[3], SECRET_STEP("Water and the Sky"), "the last step");
    expectEq(f.card.done, ["true", "true", "true", "false"], "which steps are done");
    if (/Mossmantle|Pearlbell|Dawnquill/.test(f.card.text)) throw new Error(`a secret is named on a card that is not raised: ${f.card.text.slice(0, 80)}`);
    // all three parents raised: each card's last step names the other two fields
    page = await open("book-parents");
    await openBook(page);
    const others = ["Water and the Sky", "Land and the Sky", "Land and the Water"];
    for (let i = 0; i < 3; i++) {
      await secretButton(page, i).click();
      f = await page.evaluate(bookFacts);
      expectEq(f.card.steps.length, 4, `steps of the ${four[i]} secret`);
      expectEq(f.card.steps[3], SECRET_STEP(others[i]), `the last step of the ${four[i]} secret`);
    }
    // raised, with its star
    page = await open("book-raised");
    await openBook(page);
    f = await page.evaluate(bookFacts);
    if (!f.count.startsWith("4 of 68 creatures raised")) throw new Error(`count line "${f.count}"`);
    expectEq([f.cells[0].name, f.cells[0].found], ["Mossmantle", "true"], "the raised cell");
    if (!f.cells[0].label.startsWith("Mossmantle, raised")) throw new Error(`label "${f.cells[0].label}"`);
    await secretButton(page, 0).click();
    f = await page.evaluate(bookFacts);
    expectEq([f.card.name, f.card.star, f.card.done], ["Mossmantle", true, ["true", "true", "true", "true"]], "the raised card");
    return "none: one line; parent: four steps (3 done); parents: the three last steps; raised: name, star, 4 done";
  },

  // Kid Mode's Book (the Kid compare does not visit it): the page, the count, the one hint line, no button.
  "book-kid": async (open) => {
    const hints = (f) => f.cells.map((c) => c.hint);
    let page = await open("book-none");
    await openBook(page);
    let f = await page.evaluate(bookFacts);
    expectEq(f.titles.slice(-2), ["Special", "Secret"], "the last two pages");
    if (!f.count.startsWith("2 of 68 creatures raised")) throw new Error(`count line "${f.count}"`);
    expectEq(f.cells, Array(3).fill({ name: "???", found: "false", hint: null, label: null }), "the Secret cells with nothing known");
    page = await open("book-parent");
    await openBook(page);
    f = await page.evaluate(bookFacts);
    expectEq(hints(f), [HINT, null, null], "hints with the Sporeling raised");
    expectEq(f.cells.map((c) => c.name), ["???", "???", "???"], "names with the Sporeling raised");
    page = await open("book-parents");
    await openBook(page);
    f = await page.evaluate(bookFacts);
    expectEq(hints(f), [HINT, HINT, HINT], "hints with all three parents raised");
    page = await open("book-raised");
    await openBook(page);
    f = await page.evaluate(bookFacts);
    expectEq(f.cells.map((c) => [c.name, c.found, c.hint]), [["Mossmantle", "true", null], ["???", "false", null], ["???", "false", null]], "cells with Mossmantle raised");
    return "none: no hint; parent: one hint under the first; parents: three; raised: the name, no hint";
  },

  // 65 ordinary creatures raised: 65 of 68, 95 percent, and the next line points at the first secret.
  "book-all65": async (open) => {
    const page = await open("book-all65");
    const label = await page.locator(READY).first().getAttribute("aria-label");
    expectEq(label, "Creature Book, 95% found", "the Book button");
    await openBook(page);
    const f = await page.evaluate(bookFacts);
    if (!f.count.startsWith("65 of 68 creatures raised")) throw new Error(`count line "${f.count}"`);
    expectEq(f.next, `Next to find: a secret adult in the Land. ${SECRET_STEP("Water and the Sky")}`, "the next line");
    return `${label}; ${f.count}; next: ${f.next.slice(0, 40)}`;
  },

  // The Forecast of a Sporeling: the heading, the lead line, the shell rows and the what-if line.
  "forecast-rows": async (open) => {
    const labels = ["Hunger cells", "Happy cells", "Care mistakes", "Water shells", "Sky shells"];
    const shells = (f) => f.rows.slice(3).map((r) => [r.label, r.num, r.note, r.leads, r.steppers]);
    // nothing yet
    let page = await open("odd-none");
    await openForecast(page);
    let f = await page.evaluate(forecastFacts);
    expectEq(f.headings.includes("Care and shells"), true, `headings ${f.headings}`);
    expectEq([f.name, f.sub], ["Hollowbloom", "Adult · tier 1 of 4"], "lead line");
    expectEq(f.rows.map((r) => r.label), labels, "row labels");
    expectEq(shells(f), [["Water shells", "0 / 2", NOTE_NONE, "false", 2], ["Sky shells", "0 / 2", NOTE_NONE, "false", 2]], "shell rows");
    // what-if: 2 and 1 cells keep the ordinary adult, 2 and 2 give the secret (the line has no tier for it)
    const more = (field) => page.getByRole("button", { name: `Try more ${field} shells`, exact: true });
    await more("Water").click();
    await more("Water").click();
    await more("Sky").click();
    f = await page.evaluate(forecastFacts);
    expectEq(f.whatif.startsWith("With these changes: Hollowbloom (tier 1). That is the same as now."), true, `what-if 2 and 1: "${f.whatif}"`);
    await more("Sky").click();
    f = await page.evaluate(forecastFacts);
    expectEq(f.whatif.startsWith("With these changes: Mossmantle. That is different from now."), true, `what-if 2 and 2: "${f.whatif}"`);
    // one field done, the other 10 minutes in
    page = await open("odd-one");
    await openForecast(page);
    f = await page.evaluate(forecastFacts);
    expectEq(shells(f), [["Water shells", "2 / 2", NOTE_FULL, "false", 0], ["Sky shells", "0 / 2", NOTE_TEN, "false", 2]], "shell rows, one field done");
    expectEq(f.name, "Hollowbloom", "lead, one field done");
    // both fields: the secret leads
    page = await open("odd-both");
    await openForecast(page);
    f = await page.evaluate(forecastFacts);
    expectEq([f.name, f.sub], ["Mossmantle", "Adult · secret"], "lead line, both fields");
    expectEq(shells(f), [["Water shells", "2 / 2", NOTE_FULL, "true", 0], ["Sky shells", "2 / 2", NOTE_FULL, "true", 0]], "shell rows, both fields");
    // more than the cells it needs: the row stops at 2 / 2
    page = await open("odd-over");
    await openForecast(page);
    f = await page.evaluate(forecastFacts);
    expectEq(shells(f).map((r) => [r[1], r[4]]), [["2 / 2", 0], ["2 / 2", 0]], "rows with 45 and 90 minutes");
    // both fields but 4 hunger cells: tier 2, and the rival above it is the secret, labelled Secret
    page = await open("odd-tier2");
    await openForecast(page);
    f = await page.evaluate(forecastFacts);
    expectEq([f.name, f.sub], ["Potterling", "Adult · tier 2 of 4"], "lead line, tier 2");
    if (!f.rivals.some((r) => r.startsWith("Secret (Mossmantle): "))) throw new Error(`no rival naming the secret as the secret: ${JSON.stringify(f.rivals)}`);
    if (f.rivals.some((r) => r.startsWith("Tier 1 (Mossmantle)"))) throw new Error(`the secret is called tier 1: ${JSON.stringify(f.rivals)}`);
    // not the fourth young: "Care", no shell rows
    page = await open("plain-young");
    await openForecast(page);
    f = await page.evaluate(forecastFacts);
    expectEq([f.headings.includes("Care"), f.headings.includes("Care and shells")], [true, false], `headings ${f.headings}`);
    expectEq(f.rows.map((r) => r.label), labels.slice(0, 3), "rows of a young that is not the fourth");
    return "none, one, both, over, tier 2, plain young; the what-if for 2+1 and 2+2";
  },

  // Kid Mode has no Forecast: a Sporeling with both shells shows no button for it and no shell word on screen.
  "forecast-kid": async (open) => {
    const page = await open("odd-both");
    expectEq(await page.locator('button[aria-label^="Growth Forecast"]').count(), 0, "Forecast buttons in Kid Mode");
    expectEq(/shell/i.test(await page.locator("body").innerText()), false, "the word shell on the Kid screen");
    return "no button, no shell word";
  },

  // A Sporeling with 28 and 30 minutes, in the Water, 3 minutes from its 48th hour: it earns its second Water cell and grows into Mossmantle.
  "grows-secret": async (open) => {
    const page = await open("grow-secret");
    const before = await page.evaluate(countColours, [C.mossCap]);
    expectEq(before[C.mossCap], 0, "cap pixels before");
    await advance(page, 4 * MIN);
    await page.waitForTimeout(6000); // the scene
    const save = await savedGame(page);
    expectEq(save.creature.formId, "mossmantle", "the form");
    expectEq(save.book.includes("mossmantle"), true, "the Book");
    expectEq(save.perfect, ["mossmantle"], "the star (no mistake in its life)");
    const lines = save.log.map((e) => e.text);
    expectEq(lines.includes("Sporeling evolved into Mossmantle"), true, "the evolved line");
    expectEq(lines.includes("Mossmantle grew up in secret from Sporeling: tier 1 care and shells from the Water and the Sky"), true, `the secret line in ${JSON.stringify(lines.slice(-4))}`);
    const after = await page.evaluate(countColours, [C.mossCap]);
    if (after[C.mossCap] < MIN_COLOUR_PIXELS) throw new Error(`the room picture has ${after[C.mossCap]} cap pixels of ${C.mossCap}, want at least ${MIN_COLOUR_PIXELS}`);
    return `Mossmantle, star, log lines, ${after[C.mossCap]} cap pixels`;
  },

  // The same Sporeling with only 10 minutes in the Sky: it grows into the ordinary tier 1 adult and nothing says secret.
  "grows-ordinary": async (open) => {
    const page = await open("grow-ordinary");
    await advance(page, 4 * MIN);
    await page.waitForTimeout(6000);
    const save = await savedGame(page);
    expectEq(save.creature.formId, "hollowbloom", "the form");
    expectEq(save.book.includes("mossmantle"), false, "the Book");
    expectEq(save.perfect, ["hollowbloom"], "the star");
    expectEq(save.log.some((e) => /in secret/.test(e.text)), false, "a secret line");
    const px = await page.evaluate(countColours, [C.mossCap, C.hollowBody]);
    expectEq(px[C.mossCap], 0, "cap pixels of a secret");
    if (px[C.hollowBody] < MIN_COLOUR_PIXELS) throw new Error(`the room picture has ${px[C.hollowBody]} body pixels of ${C.hollowBody}, want at least ${MIN_COLOUR_PIXELS}`);
    return `Hollowbloom, ${px[C.hollowBody]} body pixels, no secret line`;
  },

  // The Book's Secret page in every window: nothing past the width, every line inside its box, the row centred with cells as wide as in a row of four. In Adult Mode each of the three
  // cards is opened in turn and measured (Dawnquill's step names the longest pair of fields, "Land and the Water").
  "fit-book": async (open, env) => {
    const page = await open("book-parents");
    await openBook(page);
    await secretPage(page).scrollIntoViewIfNeeded();
    const cards = env.mode === "adult" ? [0, 1, 2] : [null];
    for (const card of cards) {
      if (card !== null) await secretButton(page, card).click();
      await page.waitForTimeout(300);
      const problems = await page.evaluate(fitProblems, [env.w, "book"]);
      if (problems.length > 0) throw new Error(`${card === null ? "Kid page" : `card ${card}`}: ${problems.join("; ")}`);
    }
    const m = await page.evaluate(secretRowMetrics);
    expectEq(m.count, 3, "cells in the row");
    if (Math.abs(m.cellWidth - m.refWidth) > 1) throw new Error(`a secret cell is ${m.cellWidth.toFixed(1)} wide, a cell of a row of four ${m.refWidth.toFixed(1)}`);
    if (Math.abs(m.leftGap - m.rightGap) > 1.5) throw new Error(`the row is not centred: ${m.leftGap.toFixed(1)} left, ${m.rightGap.toFixed(1)} right`);
    return `cell ${m.cellWidth.toFixed(1)} px, gaps ${m.leftGap.toFixed(1)} and ${m.rightGap.toFixed(1)}`;
  },

  // The Forecast's rows in every window.
  "fit-forecast": async (open, env) => {
    const page = await open("odd-one");
    await openForecast(page);
    await page.locator("li.fc-row").last().scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const problems = await page.evaluate(fitProblems, [env.w, "forecast"]);
    if (problems.length > 0) throw new Error(problems.join("; "));
    return "no overflow";
  },
};

// ---------- the runner ----------

async function runCheck(id, env) {
  const track = [];
  const open = (scenario) => openGame(env, scenario, env.mode, track);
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
