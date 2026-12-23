// Browser checks for Adult Mode on a wide window (docs/desktop-plan.md, section 5): the header as the left panel, the room column, the Care Log as
// the right panel; the breakpoint at 900 x 600; Kid Mode and every phone window unchanged. Real clicks and keys throughout, a frozen game clock.
//
// Run: node desktop-browser.mjs --base http://127.0.0.1:4173 [--only id1,id2]   (run-desktop.sh starts the server and makes the saves)
// Exit codes: the returns at the end of main() and the handlers after it. Each check names its own windows: there is no --sizes.
// The saves come from gen-saves-desktop (saves/desk-<scenario>.json, written beforehand). Expected values are literals, or worked out below from the
// saved game's own numbers by code that does not call the game's functions (the log lines are formatted here, not by the page's code).
// Nobody types a PIN here: the PIN pad's own fixed layer is stood in by an element with the pad's class (see layers-over), because a real pad needs
// the cloud server and an account (pins-browser.mjs); the real pad's resize case and a real fight are not checked (docs/desktop-plan.md, "As built").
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
  console.error(`script error: playwright not found (set PLAYWRIGHT_FROM to a package.json next to a node_modules that has it): ${err.message}`);
  process.exit(2);
}

// Everything these scripts make (saves, screenshots, builds, copies) goes to VERIFY_OUT, never into the repo.
const OUT = process.env.VERIFY_OUT ?? join(tmpdir(), "broodkeep-verify");
const SAVES = join(OUT, "saves");

// Game time 2026-11-22T15:00:00Z (frozen), in ms; the pages run in UTC.
const T = 1795359600000;
const MIN = 60_000;
const DAY = 86_400_000;
const CHECK_TIMEOUT_MS = 120_000;

const ALL_IDS = [
  "wide-columns",
  "wide-stats",
  "wide-log",
  "log-same-as-forecast",
  "break-width",
  "break-height",
  "kid-wide",
  "fit-wide",
  "no-page-scroll",
  "resize-keeps",
  "profile-switch",
  "tab-order",
  "layers-over",
  "dock-bottom",
  "states",
  "log-heading-once",
];

const PHONE = [390, 844, 1];
const WIDE = [1280, 800, 1];
const BIG = [1920, 1080, 1];

// ---------- helpers that run in Node ----------

const oneLine = (x) => String(x).replace(/\s+/g, " ").trim().slice(0, 300);
const fail = (message) => {
  throw new Error(message);
};
const expectEq = (got, want, what) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) fail(`${what}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
};
const near = (got, want, tol, what) => {
  if (!(Math.abs(got - want) <= tol)) fail(`${what}: expected ${want} (within ${tol}), got ${got}`);
};

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const savedGame = (scenario) => JSON.parse(readFileSync(join(SAVES, `desk-${scenario}.json`), "utf8"));

// The care log's lines worked out from the save's own entries (newest first), with the words the player reads. Not the page's code.
const CALL_WORDS = { hungry: "Hungry", sad: "Sad", dirty: "Needs cleaning", sick: "Sick", sleepy: "Sleepy" };
function clockWords(ms) {
  const d = new Date(ms);
  const h = d.getUTCHours();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}
function dayWords(ms) {
  const back = Math.floor(T / DAY) - Math.floor(ms / DAY);
  if (back === 0) return "today";
  if (back === 1) return "yesterday";
  fail(`a log entry ${back} days back: the saves keep them within a day`);
}
function expectedLog(scenario) {
  const c = savedGame(scenario).creature;
  const entries = c.counters.mistakeLog ?? [];
  const lines = entries
    .slice()
    .reverse()
    .map((e) => `${dayWords(e.at)} ${clockWords(e.at)} · ${CALL_WORDS[e.call]}, not answered for 60 awake minutes`);
  const unlisted = Math.max(0, c.counters.careMistakes - entries.length);
  if (unlisted > 0) lines.push(unlisted === 1 ? "1 earlier one is not listed." : `${unlisted} earlier ones are not listed.`);
  return lines;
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

// Opens the game in a window of the given size with the named save. The save is written to IndexedDB from a stub page of the same origin first.
async function openGame(env, scenario, [w, h, dpr], track) {
  const context = await env.browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, locale: "en-US", timezoneId: "UTC", serviceWorkers: "block" });
  track.push(context);
  const page = await context.newPage();
  const errors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console: ${msg.text()}`);
  });
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  await page.clock.install({ time: T });
  await page.clock.setFixedTime(T);
  const stub = `${env.base}/seed`;
  await page.route(stub, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>seed</title>" }));
  await page.goto(stub);
  await page.evaluate(seedSave, savedGame(scenario));
  await page.goto(`${env.base}/`);
  await page.waitForSelector("main.app", { timeout: 20000 });
  await page.waitForSelector(".adult-top, header.top", { timeout: 20000 });
  await page.waitForTimeout(400);
  return { page, errors };
}

// A window's size changed in place (the game stays mounted).
async function resize(page, [w, h]) {
  await page.setViewportSize({ width: w, height: h });
  await page.waitForTimeout(200);
}

// The boxes of some elements, as plain numbers (or null when the element is not in the page or takes no room).
const boxes = (page, selectors) =>
  page.evaluate((list) => {
    const out = {};
    for (const s of list) {
      const el = document.querySelector(s);
      if (!el) {
        out[s] = null;
        continue;
      }
      const r = el.getBoundingClientRect();
      out[s] = r.width === 0 && r.height === 0 ? null : { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    }
    return out;
  }, selectors);

const rounded = (b) => (b ? [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)] : null);
const texts = (page, selector) => page.locator(selector).evaluateAll((els) => els.map((e) => e.textContent.replace(/\s+/g, " ").trim()));

// The side panel's heading and the lines under it: [heading, ...li or p texts], from the panel the selector names.
const careLines = (page, scope) => texts(page, `${scope} .fc-block li, ${scope} .fc-block p`);

const bondChip = (page) => page.locator("button.bond-chip");
const forecastButton = (page) => page.locator("button.strip-open");

// Opens the Growth Forecast panel and waits for it.
async function openForecast(page) {
  await forecastButton(page).click({ timeout: 5000 });
  await page.locator('section.panel[aria-label="Growth Forecast"]').waitFor({ state: "visible", timeout: 5000 });
  await page.waitForTimeout(100);
}
async function closePanel(page) {
  await page.locator("section.panel button", { hasText: "Close" }).click({ timeout: 5000 });
  await page.locator("section.panel").waitFor({ state: "detached", timeout: 5000 });
}

// Habitat flow for the creature that is away: the nav's Habitat button, then the job card.
async function openJobCard(page) {
  await page.getByRole("button", { name: "Habitat", exact: true }).click({ timeout: 5000 });
  await page.locator(".job-card").waitFor({ state: "visible", timeout: 5000 });
}

// Runs in the page: the page does not scroll sideways, nothing inside the app ends past W (the width this run set), and every line of text of the
// two panels sits inside its own element's box and its panel. An element that ends in an ellipsis is checked for not being cut instead (the name).
function fitProblems(W) {
  const problems = [];
  const doc = document.documentElement;
  if (doc.scrollWidth > W) problems.push(`page scrollWidth ${doc.scrollWidth} > ${W}`);
  for (const el of document.querySelectorAll("main.app *")) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.right > W + 0.5) problems.push(`${el.tagName.toLowerCase()}.${el.getAttribute("class") ?? ""} ends at ${Math.round(r.right)}`);
  }
  let lines = 0;
  for (const panel of document.querySelectorAll(".adult-top, .care-side")) {
    const panelBox = panel.getBoundingClientRect();
    for (const el of [panel, ...panel.querySelectorAll("*")]) {
      const hasText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim() !== "");
      if (!hasText) continue;
      const box = el.getBoundingClientRect();
      if (getComputedStyle(el).textOverflow === "ellipsis") {
        lines += 1;
        if (el.scrollWidth > el.clientWidth) problems.push(`${el.tagName.toLowerCase()} "${el.textContent.trim().slice(0, 30)}" is cut (scrollWidth ${el.scrollWidth} > ${el.clientWidth})`);
        continue;
      }
      const range = document.createRange();
      range.selectNodeContents(el);
      for (const r of range.getClientRects()) {
        if (r.width === 0) continue;
        lines += 1;
        if (r.left < box.left - 0.5 || r.right > box.right + 0.5 || r.left < panelBox.left - 0.5 || r.right > panelBox.right + 0.5) {
          problems.push(`${el.tagName.toLowerCase()} "${el.textContent.trim().slice(0, 30)}" line ends at ${Math.round(r.right)} in a box ending at ${Math.round(box.right)}`);
        }
      }
    }
  }
  return { problems: problems.slice(0, 5), lines };
}

// Real Tab presses from the start of the page until focus leaves the page (or 60 presses): what each stop is called.
async function tabStops(page) {
  const stops = [];
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press("Tab");
    const stop = await page.evaluate(() => {
      const a = document.activeElement;
      if (a === document.body || a === null) return null;
      const label = (a.getAttribute("aria-label") ?? a.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 30);
      return `${a.tagName.toLowerCase()}|${label}`;
    });
    if (stop === null) break;
    stops.push(stop);
  }
  return stops;
}

// ---------- the checks ----------

const checks = {
  "wide-columns": async (open) => {
    const seen = [];
    for (const size of [WIDE, BIG]) {
      const { page } = await open("log8", size);
      const [w] = size;
      const b = await boxes(page, [".adult-top", ".stage", ".dock", ".care-side"]);
      for (const [name, box] of Object.entries(b)) if (box === null) fail(`${name} takes no room at ${size[0]}x${size[1]}`);
      const top = b[".adult-top"];
      const stage = b[".stage"];
      const dock = b[".dock"];
      const care = b[".care-side"];
      if (!(top.right <= stage.left - 1)) fail(`the left panel ends at ${top.right}, the room column starts at ${stage.left}`);
      if (!(stage.right <= care.left - 1)) fail(`the room column ends at ${stage.right}, the right panel starts at ${care.left}`);
      near(stage.width, 448, 0.5, "room column width");
      near(dock.width, 448, 0.5, "buttons width");
      near(dock.left, stage.left, 0.5, "buttons left edge against the room's");
      near((stage.left + stage.right) / 2, w / 2, 1, "the room column's middle against the window's");
      seen.push(`${size[0]}x${size[1]}: left ${Math.round(top.left)}-${Math.round(top.right)}, room ${Math.round(stage.left)}-${Math.round(stage.right)}, right ${Math.round(care.left)}-${Math.round(care.right)}`);
    }
    return `side by side in order, the room 448 wide and centred (${seen.join("; ")})`;
  },

  "wide-stats": async (open) => {
    const { page } = await open("log0", WIDE);
    const stats = savedGame("log0").creature.stats;
    const want = [
      ["FOOD", stats.hunger],
      ["MOOD", stats.happiness],
      ["ENRG", stats.energy],
      ["CLEAN", stats.hygiene],
      ["WELL", stats.wellness],
    ];
    const tiles = await page.locator(".adult-top .astat").evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        return { label: e.querySelector(".astat-label").textContent.trim(), num: e.querySelector(".astat-num").textContent.trim(), left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      }),
    );
    expectEq(tiles.map((t) => [t.label, t.num]), want.map(([l, v]) => [l, String(v)]), "the five tiles' labels and numbers");
    const b = await boxes(page, [".adult-top", ".stage"]);
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      if (t.left < b[".adult-top"].left - 0.5 || t.right > b[".adult-top"].right + 0.5) fail(`tile ${t.label} is outside the left panel`);
      if (t.right > b[".stage"].left) fail(`tile ${t.label} ends at ${t.right}, the room column starts at ${b[".stage"].left}`);
      if (i > 0 && t.top < tiles[i - 1].bottom - 0.5) fail(`tile ${t.label} starts at ${t.top}, above the end of the one before (${tiles[i - 1].bottom}): the tiles are not stacked as rows`);
    }
    return "the five tiles are in the left panel, stacked as rows, with the save's own numbers";
  },

  "wide-log": async (open) => {
    const seen = [];
    for (const scenario of ["log0", "log3", "log8", "log11"]) {
      const { page } = await open(scenario, WIDE);
      const heading = await texts(page, ".care-side h3");
      expectEq(heading, ["Care log"], `${scenario}: the right panel's heading`);
      const want = expectedLog(scenario);
      const got = await careLines(page, ".care-side");
      expectEq(got, want.length === 0 ? ["No care mistakes in this stage."] : want, `${scenario}: the right panel's lines`);
      seen.push(`${scenario}: ${want.length === 0 ? "none" : want.length + " lines"}`);
    }
    return `the right panel says what the save's log says (${seen.join(", ")})`;
  },

  "log-same-as-forecast": async (open) => {
    const seen = [];
    for (const scenario of ["log8", "log11"]) {
      const { page } = await open(scenario, WIDE);
      const side = await careLines(page, ".care-side");
      await openForecast(page);
      const block = page.locator("section.panel .fc-block").filter({ has: page.locator("h3", { hasText: "Care log" }) });
      const panelLines = await block.locator("li, p").evaluateAll((els) => els.map((e) => e.textContent.replace(/\s+/g, " ").trim()));
      expectEq(panelLines, side, `${scenario}: the Growth Forecast's Care log against the side panel's`);
      expectEq(panelLines, expectedLog(scenario), `${scenario}: the Growth Forecast's Care log against the save`);
      seen.push(`${scenario}: ${panelLines.length} lines`);
    }
    return `the Growth Forecast panel and the side panel list the same lines (${seen.join(", ")})`;
  },

  "break-width": async (open) => {
    const { page } = await open("log8", [899, 800, 1]);
    let b = await boxes(page, [".app", ".adult-top", ".care-side"]);
    near(b[".app"].width, 480, 0.5, "the column at 899 wide: .app width");
    if (b[".care-side"] !== null) fail("the right panel takes room at 899 wide");
    await resize(page, [900, 800]);
    b = await boxes(page, [".app", ".adult-top", ".stage", ".care-side"]);
    near(b[".app"].width, 900, 0.5, "900 wide: .app width");
    if (b[".care-side"] === null) fail("no right panel at 900 wide");
    if (!(b[".adult-top"].right <= b[".stage"].left - 1)) fail("the left panel is not beside the room at 900 wide");
    return "899 wide is the 480 px column with no right panel, 900 wide has both panels (same page, resized)";
  },

  "break-height": async (open) => {
    const { page } = await open("log8", [1100, 599, 1]);
    let b = await boxes(page, [".app", ".care-side"]);
    near(b[".app"].width, 480, 0.5, "1100 x 599: .app width");
    if (b[".care-side"] !== null) fail("the right panel takes room at 599 tall");
    await resize(page, [1100, 600]);
    b = await boxes(page, [".app", ".care-side"]);
    near(b[".app"].width, 1100, 0.5, "1100 x 600: .app width");
    if (b[".care-side"] === null) fail("no right panel at 600 tall");
    await resize(page, [932, 430]);
    b = await boxes(page, [".app", ".care-side"]);
    near(b[".app"].width, 480, 0.5, "a phone on its side, 932 x 430: .app width");
    if (b[".care-side"] !== null) fail("the right panel takes room on a phone on its side");
    return "599 tall is the column, 600 tall has the panels, and a phone on its side (932 x 430) keeps the column";
  },

  "kid-wide": async (open) => {
    // The rectangles are those of the Kid Mode page in the build of origin/main e55d86d, measured there (a stage 448 wide in a 480 column).
    const want = {
      "1280x800": { ".app": [400, 0, 480, 800], "header.top": [416, 14, 448, 60], ".stage": [416, 88, 448, 530], ".dock": [416, 632, 448, 150] },
      "1920x1080": { ".app": [720, 0, 480, 1080], "header.top": [736, 14, 448, 60], ".stage": [736, 88, 448, 810], ".dock": [736, 912, 448, 150] },
    };
    for (const size of [WIDE, BIG]) {
      const { page } = await open("kid-home", size);
      const key = `${size[0]}x${size[1]}`;
      const b = await boxes(page, Object.keys(want[key]));
      for (const [sel, rect] of Object.entries(want[key])) expectEq(rounded(b[sel]), rect, `Kid Mode at ${key}: ${sel}`);
      expectEq(await page.locator(".care-side, .adult-top").count(), 0, `Kid Mode at ${key}: side panels in the page`);
    }
    return "Kid Mode at 1280 x 800 and 1920 x 1080 is the old centred column, no panel";
  },

  "fit-wide": async (open) => {
    const sizes = [];
    for (const [w, h] of [[900, 600], [1024, 768], [1280, 800], [1920, 1080]]) for (const dpr of [1, 2]) sizes.push([w, h, dpr]);
    let lines = 0;
    for (const size of sizes) {
      const { page } = await open("longname", size);
      await bondChip(page).click({ timeout: 5000 });
      await page.locator("section.bond-card").waitFor({ state: "visible", timeout: 5000 });
      await page.waitForTimeout(150);
      const inside = await page.locator(".adult-top section.bond-card").count();
      expectEq(inside, 1, `${size.join("x")}: the bond card is inside the left panel`);
      const r = await page.evaluate(fitProblems, size[0]);
      if (r.lines === 0) fail(`${size.join("x")}: no line of text was measured`);
      if (r.problems.length > 0) fail(`${size[0]}x${size[1]}@${size[2]}: ${r.problems.join(" | ")}`);
      lines += r.lines;
    }
    return `${sizes.length} windows (900 x 600 to 1920 x 1080, ratios 1 and 2), the longest form name and the bond card open: ${lines} lines of text fit, nothing past the window`;
  },

  "no-page-scroll": async (open) => {
    const seen = [];
    for (const size of [[1024, 768, 1], [900, 600, 1]]) {
      for (const scenario of ["log0", "log8"]) {
        const { page } = await open(scenario, size);
        const tall = await page.evaluate(() => document.documentElement.scrollHeight);
        if (tall > size[1]) fail(`${scenario} at ${size[0]}x${size[1]}: the page is ${tall} px tall, it scrolls ${tall - size[1]} px`);
        seen.push(`${scenario} ${size[0]}x${size[1]}: ${tall}`);
      }
    }
    return `the page is no taller than the window (${seen.join(", ")})`;
  },

  "resize-keeps": async (open) => {
    const { page } = await open("log8", WIDE);
    await bondChip(page).click({ timeout: 5000 });
    const bond = page.locator("section.bond-card");
    await bond.waitFor({ state: "visible", timeout: 5000 });
    for (const to of [PHONE, WIDE]) {
      await resize(page, to);
      if (!(await bond.isVisible())) fail(`the bond card closed when the window became ${to[0]}x${to[1]}`);
    }
    const away = await open("away", WIDE);
    await openJobCard(away.page);
    const job = away.page.locator(".job-card");
    for (const to of [PHONE, WIDE]) {
      await resize(away.page, to);
      if (!(await job.isVisible())) fail(`the habitat job card closed when the window became ${to[0]}x${to[1]}`);
    }
    await away.page.locator(".job-card button").click({ timeout: 5000 });
    const haul = away.page.locator(".haul");
    await haul.waitFor({ state: "visible", timeout: 5000 });
    for (const to of [PHONE, WIDE]) {
      await resize(away.page, to);
      if (!(await haul.isVisible())) fail(`the Welcome back card closed when the window became ${to[0]}x${to[1]}`);
    }
    return "the bond card, the habitat job card and the Welcome back card stay open when the window goes from wide to phone size and back";
  },

  "profile-switch": async (open) => {
    const { page } = await open("log8", WIDE);
    const adultBox = page.getByLabel("Adult Mode");
    const setAdult = async (on) => {
      await page.getByRole("button", { name: "Settings", exact: true }).click({ timeout: 5000 });
      await page.locator('section.panel[aria-label="Settings"]').waitFor({ state: "visible", timeout: 5000 });
      await adultBox.setChecked(on, { timeout: 5000 });
      await closePanel(page);
      await page.waitForTimeout(300);
    };
    await setAdult(false);
    expectEq(await page.locator(".adult-top, .care-side").count(), 0, "panels in the page after Adult Mode is turned off");
    expectEq(await page.locator("header.top").count(), 1, "Kid Mode's header after Adult Mode is turned off");
    near((await boxes(page, [".app"]))[".app"].width, 480, 0.5, "the Kid column's width");
    await setAdult(true);
    const b = await boxes(page, [".app", ".adult-top", ".care-side"]);
    near(b[".app"].width, 1280, 0.5, "the wide layout's width after Adult Mode is turned on again");
    if (b[".care-side"] === null || b[".adult-top"] === null) fail("a panel is missing after Adult Mode is turned on again");
    return "turning Adult Mode off at 1280 x 800 leaves the Kid column with no panel, turning it on brings both panels back";
  },

  "tab-order": async (open) => {
    // The first ten stops are literals, checked against the phone page and against 900 x 600; after them the page's order is the same wide and narrow, except that a Care log
    // panel that scrolls is a stop of its own after the last button (Chromium makes a scrolling box focusable: observed in Chromium 153).
    const first = ["button|Growth Forecast, Gravelhorn", "button|Creature Book", "button|Settings", "button|Bond level", "button|FOOD:", "button|MOOD:", "button|ENRG:", "button|CLEAN:", "button|WELL:", "canvas|Gravelhorn is doing fine"];
    const narrow = await tabStops((await open("log8", PHONE)).page);
    const wide = await tabStops((await open("log8", [900, 600, 1])).page);
    for (const [name, stops] of [["phone", narrow], ["900 x 600", wide]]) {
      first.forEach((want, i) => {
        if (!(stops[i] ?? "").startsWith(want)) fail(`${name}: stop ${i + 1} is ${JSON.stringify(stops[i])}, expected one starting ${JSON.stringify(want)}`);
      });
    }
    if (narrow.some((s) => s.startsWith("aside|"))) fail("the phone page has the Care log panel as a Tab stop");
    const asides = wide.filter((s) => s.startsWith("aside|"));
    if (asides.length > 1) fail(`the Care log panel is ${asides.length} Tab stops`);
    if (asides.length === 1 && !wide[wide.length - 1].startsWith("aside|")) fail("the Care log panel is a Tab stop before the last button");
    expectEq(wide.filter((s) => !s.startsWith("aside|")), narrow, "the stops that are not the Care log panel, wide against phone");
    return `${narrow.length} stops on the phone page, the same ${narrow.length} in the same order at 900 x 600${asides.length === 1 ? ", then the scrolling Care log panel" : ""}`;
  },

  "layers-over": async (open) => {
    const covered = [];
    // "At the point in the middle of the right panel, the thing on top belongs to the layer", and where the phone locks the page, the page is locked.
    const coverAndLock = async (page, selector, locks, what) => {
      const r = await page.evaluate(
        ({ selector }) => {
          const side = document.querySelector(".care-side");
          const b = side.getBoundingClientRect();
          const top = document.elementFromPoint(b.left + b.width / 2, b.top + Math.min(b.height / 2, 40));
          return { on: top ? top.closest(selector) !== null : false, overflow: getComputedStyle(document.body).overflow, topClass: top ? top.className : null };
        },
        { selector },
      );
      if (!r.on) fail(`${what}: the point in the middle of the right panel is not on the layer (it is on ${JSON.stringify(r.topClass)})`);
      if (locks && r.overflow !== "hidden") fail(`${what}: the page behind is not locked (body overflow is ${r.overflow})`);
      covered.push(what);
    };
    const { page } = await open("log8", WIDE);
    await page.getByRole("button", { name: "Settings", exact: true }).click({ timeout: 5000 });
    await page.locator('section.panel[aria-label="Settings"]').waitFor({ state: "visible", timeout: 5000 });
    await coverAndLock(page, ".panel", true, "a panel (Settings)");
    await closePanel(page);
    // The pad's and the Gift card's own fixed layers: stood in by elements with their classes, because the real ones need a PIN on a profile (the
    // cloud server) and a gift from a legacy, which the saves here do not make. The rules under test are the layers' CSS.
    for (const [cls, label, locks] of [["gift", "the Gift card layer (a stand-in)", true], ["pad", "the PIN pad layer (a stand-in)", true]]) {
      await page.evaluate((c) => {
        const el = document.createElement("section");
        el.className = c;
        el.id = `stand-in-${c}`;
        document.querySelector("main.app").appendChild(el);
      }, cls);
      await coverAndLock(page, `.${cls}`, locks, label);
      await page.evaluate((c) => document.getElementById(`stand-in-${c}`).remove(), cls);
    }
    const away = await open("away", WIDE);
    await openJobCard(away.page);
    await away.page.locator(".job-card button").click({ timeout: 5000 });
    await away.page.locator(".haul").waitFor({ state: "visible", timeout: 5000 });
    await coverAndLock(away.page, ".haul", false, "the Welcome back card");
    return `each of these covers the right panel, and locks the page where the phone does: ${covered.join("; ")}`;
  },

  "dock-bottom": async (open) => {
    const seen = [];
    for (const size of [WIDE, BIG]) {
      const { page } = await open("log0", size);
      const b = await boxes(page, [".stage", ".dock"]);
      near(b[".dock"].bottom, size[1] - 18, 1, `${size[0]}x${size[1]}: the buttons' bottom edge against the window's bottom less the 18 px padding`);
      near(b[".stage"].bottom + 14, b[".dock"].top, 1, `${size[0]}x${size[1]}: the room fills the height down to the buttons (a 14 px gap)`);
      near(b[".stage"].top, 14, 1, `${size[0]}x${size[1]}: the room starts at the top padding`);
      seen.push(`${size[0]}x${size[1]}: room ${Math.round(b[".stage"].height)} tall`);
    }
    return `the buttons sit 18 px above the window's bottom and the room fills the rest (${seen.join(", ")})`;
  },

  states: async (open) => {
    const needs = { log0: "Gravelhorn", away: "Gravelhorn", young: "Cragpup", egg: "Egg", dead: "Gravelhorn" };
    const alive = new Set(["log0", "away", "young"]);
    const seen = [];
    for (const scenario of Object.keys(needs)) {
      const wide = (await open(scenario, WIDE)).page;
      const phone = (await open(scenario, PHONE)).page;
      const [wideText] = await texts(wide, ".adult-top");
      const [phoneText] = await texts(phone, ".adult-top");
      expectEq(wideText, phoneText, `${scenario}: the left panel's words against the phone header's`);
      if (!wideText.includes(needs[scenario])) fail(`${scenario}: the header does not say ${needs[scenario]}: ${JSON.stringify(wideText.slice(0, 80))}`);
      const panel = await boxes(wide, [".care-side"]);
      if (alive.has(scenario)) {
        if (panel[".care-side"] === null) fail(`${scenario}: no right panel for a living creature`);
      } else if ((await wide.locator(".care-side").count()) !== 0) {
        fail(`${scenario}: a right panel for a creature that is not alive`);
      }
      seen.push(`${scenario}: ${alive.has(scenario) ? "both panels" : "left panel only"}`);
    }
    return `the left panel says what the phone header says in every state, the right panel only while alive (${seen.join(", ")})`;
  },

  "log-heading-once": async (open) => {
    const heading = (page) => page.getByRole("heading", { name: "Care log" });
    const where = (page) => heading(page).evaluateAll((els) => els.map((e) => (e.closest(".panel") ? "panel" : e.closest(".care-side") ? "side" : "elsewhere")));
    const wide = (await open("log8", WIDE)).page;
    expectEq(await where(wide), ["side"], "wide, no panel open: the Care log headings");
    await openForecast(wide);
    expectEq(await where(wide), ["panel"], "wide, the Growth Forecast open: the Care log headings");
    const phone = (await open("log8", PHONE)).page;
    expectEq(await where(phone), [], "phone, no panel open: the Care log headings");
    await openForecast(phone);
    expectEq(await where(phone), ["panel"], "phone, the Growth Forecast open: the Care log headings");
    return "one Care log heading at a time: the side panel's when no panel is open, the Forecast's when it is, none on a phone until the Forecast is open";
  },
};

// ---------- the runner ----------

async function runCheck(id, env) {
  const track = [];
  const pages = [];
  const open = async (scenario, size) => {
    const opened = await openGame(env, scenario, size, track);
    pages.push(opened);
    return opened;
  };
  try {
    const detail = await withTimeout(checks[id](open, env), CHECK_TIMEOUT_MS);
    const errors = pages.flatMap((p) => p.errors);
    if (errors.length > 0) fail(`the page reported ${errors.length} error(s): ${errors.slice(0, 2).join(" | ")}`);
    return detail;
  } finally {
    for (const context of track) await context.close().catch(() => {});
  }
}

const FLAGS = ["base", "only"];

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

  const browser = await chromium.launch({ headless: true });
  let n = 0;
  let f = 0;
  const ran = Object.fromEntries(ALL_IDS.map((id) => [id, 0]));
  try {
    for (const id of ALL_IDS) {
      if (!ids.includes(id)) continue;
      let line;
      try {
        const detail = await runCheck(id, { browser, base });
        line = `PASS ${id} ${oneLine(detail)}`;
      } catch (err) {
        f++;
        line = `FAIL ${id} ${oneLine(err && err.message ? err.message : err)}`;
      }
      n++;
      ran[id]++;
      console.log(line);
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
