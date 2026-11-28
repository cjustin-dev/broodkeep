// Browser checks for Legacy (A4.5, docs/adult-a4-plan.md section 18): the gift card, what choosing does to the creature and the save, the Book's lines and receipts, the retire card's extra
// lines, the colour in the room, habitat, arena and Book, Kid Mode, the layout and the touch behaviour of the card.
//
// Run: node legacy-browser.mjs --base http://127.0.0.1:4173 [--only id1,id2] [--sizes 320x568@1,360x640@2] [--modes kid,adult]
// Exit: 0 when no check failed and at least one ran; 1 when any FAIL; 2 when the script broke (a requested --only id ran zero times, an unknown id, a bad flag, or a crash outside a check).
// A check that throws or times out prints a FAIL line, never a crash. Each check says which windows it runs in (META): the layout checks in all of them, the others in one or two.
// The saves come from gen-saves-legacy (saves/legacy-<scenario>-<mode>.json, written beforehand). Expected values are literals here (the words from the plan, the colours worked out with
// Python's colorsys from the palettes and the plan's rule, the dates from the save's own timestamps); the page's own functions are never used to compute them.
// Real input throughout: mouse clicks, key presses and, in the touch windows, CDP touch events (a start, many small moves, an end).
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

// Game time 2026-11-22T15:00:00Z (frozen).
const T = 1795359600000;
const MIN = 60_000;
const CHECK_TIMEOUT_MS = 150_000;

// The colours the pictures are probed for, as hex: worked out with Python's colorsys from the palettes in src/data/forms and the plan's rule (the hue of the colour, the saturation
// 0.4 of its own plus 0.6 of the colour's, the brightness kept), and for a sick creature the blend of 0.4 toward #7bdc6a with the same rounding as the canvas (round half up).
const C = {
  blipBody: "#f4b6c8", // Blip's body, plain
  blipYellow: "#f4ca6b", // ... in Honeyfuzz's colour #f0b838
  blipEye: "#2b2255", // a face letter: it never swaps
  hollowBody: "#3d8058", // Hollowbloom's body, plain
  hollowYellow: "#80662a", // ... in Honeyfuzz's colour
  hollowTealSick: "#529677", // ... in Murkfang's colour #2f5f78, then sick
  hollowPlainSick: "#56a55f", // ... plain, sick
  murkBody: "#2f5f78", // Murkfang's body, plain
  murkYellow: "#785e24", // ... in Honeyfuzz's colour
  crownGem: "#4aa8e8", // the Stone Crown's gem
};
const RGB = { yellow: "rgb(240, 184, 56)", gold: "rgb(242, 193, 78)", panelHi: "rgb(77, 59, 125)" }; // swatches: Honeyfuzz's colour, the Perfect life's gold, --panel-hi (a form with no colour)

const ONE = [[360, 640, 2]];
const TWO = [[360, 640, 1], [360, 640, 2]];
const PHONES = [[320, 568, 1], [320, 568, 2], [360, 640, 1], [360, 640, 2], [390, 844, 1], [390, 844, 2]];
const SIDEWAYS = [[740, 360, 2], [844, 390, 2]];
const ALL = [...PHONES, ...SIDEWAYS];
const TOUCH = [[320, 568, 2], [360, 640, 2], [740, 360, 2], [844, 390, 2]];
const META = {
  "card-words": { sizes: ONE, modes: ["adult"] },
  "card-kid": { sizes: ONE, modes: ["kid"] },
  "card-focus": { sizes: ONE, modes: ["adult"] },
  "choose-colour": { sizes: TWO, modes: ["adult"] },
  "choose-others": { sizes: ONE, modes: ["adult"] },
  "later-none": { sizes: ONE, modes: ["adult"] },
  "book-pass-on": { sizes: ONE, modes: ["adult"] },
  "book-lines": { sizes: ONE, modes: ["adult"] },
  "book-face": { sizes: TWO, modes: ["adult"] },
  "retire-lines": { sizes: ONE, modes: ["adult"] },
  flow: { sizes: ONE, modes: ["adult"] },
  "haul-first": { sizes: ONE, modes: ["adult"] },
  "pre-a45": { sizes: ONE, modes: ["adult"] },
  screens: { sizes: TWO, modes: ["adult"] },
  "screens-sick-hat": { sizes: TWO, modes: ["adult"] },
  "fit-card": { sizes: ALL, modes: ["adult"] },
  "fit-book": { sizes: ALL, modes: ["adult"] },
  "gift-touch": { sizes: TOUCH, modes: ["adult"], touch: true },
};
const ALL_IDS = Object.keys(META);

// ---------- small helpers ----------

const trimAll = (list) => list.map((s) => s.trim());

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

// A date as the game writes it ("23 Oct"): from the save's own timestamps, in UTC.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayOf = (ms) => `${new Date(ms).getUTCDate()} ${MONTHS[new Date(ms).getUTCMonth()]}`;
const datesOf = (life) => `${dayOf(life.bornAt)} to ${dayOf(life.retiredAt)}`;

// A save with every field of this slice taken away (what a save from before it looks like): the Kid markup must not depend on any of them.
function stripLegacy(save) {
  for (const life of save.retired) {
    delete life.best;
    delete life.bond;
    delete life.waiting;
    delete life.passed;
  }
  if (save.creature) delete save.creature.legacy;
  return save;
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

// Runs in the page: the same count for a picture shown as an <img> (the Book's faces): drawn at its own size on a canvas, then counted.
async function countImgColours([selector, index, wanted]) {
  const img = document.querySelectorAll(selector)[index];
  if (!img) throw new Error(`no picture ${selector} #${index}`);
  if (!img.complete) await new Promise((resolve) => img.addEventListener("load", resolve, { once: true }));
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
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

// Runs in the page: the share (in percent, one decimal) of the room's picture that is almost white. The hatch scene's flash raises it from under 1 to about 10.
function whitePercent() {
  const canvas = document.querySelector("canvas.room");
  if (!canvas) throw new Error("no room canvas");
  const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
  let white = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i] > 235 && data[i + 1] > 235 && data[i + 2] > 235) white++;
  return Math.round((white / (data.length / 4)) * 1000) / 10;
}

// Runs in the page: everything the card says and shows, as text and flags.
function cardFacts() {
  const roots = document.querySelectorAll("section.gift");
  const root = roots[0];
  if (!root) return { count: 0 };
  return {
    count: roots.length,
    role: root.getAttribute("role"),
    modal: root.getAttribute("aria-modal"),
    label: root.getAttribute("aria-label"),
    title: root.querySelector(".gift-title")?.textContent.trim() ?? null,
    dates: root.querySelector(".gift-dates")?.textContent.trim() ?? null,
    star: !!root.querySelector(".gift-star"),
    intro: root.querySelector("p.hint")?.textContent.trim() ?? null,
    rows: [...root.querySelectorAll(".gift-list > li")].map((li) => ({
      name: li.querySelector(".gift-name")?.textContent.trim() ?? null,
      effect: li.querySelector(".gift-effect")?.textContent.trim() ?? null,
      button: !!li.querySelector("button.gift-pick"),
      off: !!li.querySelector(".gift-off"),
    })),
    actions: [...root.querySelectorAll(".gift-actions button")].map((b) => b.textContent.trim()),
  };
}

// Runs in the page: the card fits its window of width W and height H, and every gift can be reached.
function cardFitProblems([W, H]) {
  const problems = [];
  const doc = document.documentElement;
  if (doc.scrollWidth > W) problems.push(`page scrollWidth ${doc.scrollWidth} > ${W}`);
  const root = document.querySelector("section.gift");
  const card = document.querySelector(".gift-card");
  if (!root || !card) return ["no card"];
  const cr = card.getBoundingClientRect();
  if (cr.left < -0.5 || cr.right > W + 0.5) problems.push(`the card spans ${Math.round(cr.left)} to ${Math.round(cr.right)} in a window ${W} wide`);
  if (cr.top < -0.5 || cr.bottom > H + 0.5) problems.push(`the card spans ${Math.round(cr.top)} to ${Math.round(cr.bottom)} in a window ${H} high`);
  for (const el of root.querySelectorAll("*")) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.right > W + 0.5) problems.push(`${el.tagName.toLowerCase()}.${el.getAttribute("class") ?? ""} ends at ${Math.round(r.right)}`);
  }
  // every text line sits inside its own element's box (measured with a Range, not the rounded scrollWidth)
  for (const el of [root, ...root.querySelectorAll("*")]) {
    if (![...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim() !== "")) continue;
    const box = el.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(el);
    for (const r of range.getClientRects()) {
      if (r.width === 0) continue;
      if (r.left < box.left - 0.5 || r.right > box.right + 0.5) problems.push(`${el.tagName.toLowerCase()} "${el.textContent.trim().slice(0, 30)}" line ends at ${Math.round(r.right)} in a box ending at ${Math.round(box.right)}`);
    }
  }
  const buttons = [...root.querySelectorAll("button")];
  if (buttons.length < 3) problems.push(`only ${buttons.length} buttons on the card`);
  for (const b of buttons) {
    const h = b.getBoundingClientRect().height;
    if (h < 44) problems.push(`button "${b.textContent.trim().slice(0, 20)}" is ${h.toFixed(1)} px high (44 needed)`);
  }
  return problems.slice(0, 6);
}

// Runs in the page: the panel (the Book) does not scroll sideways and nothing inside it ends past the window's width W; every text line sits in its own box.
function bookFitProblems(W) {
  const problems = [];
  const doc = document.documentElement;
  if (doc.scrollWidth > W) problems.push(`page scrollWidth ${doc.scrollWidth} > ${W}`);
  const dialog = document.querySelector('section.panel[role="dialog"]');
  if (!dialog) return ["no dialog"];
  for (const el of dialog.querySelectorAll("*")) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.right > W + 0.5) problems.push(`${el.tagName.toLowerCase()}.${el.getAttribute("class") ?? ""} ends at ${Math.round(r.right)}`);
  }
  const roots = [...dialog.querySelectorAll("section.retire, .book-lives")];
  if (roots.length === 0) problems.push("no Retire section or list to measure");
  for (const root of roots) {
    for (const el of [root, ...root.querySelectorAll("*")]) {
      if (![...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim() !== "")) continue;
      const box = el.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      for (const r of range.getClientRects()) {
        if (r.width === 0) continue;
        if (r.left < box.left - 0.5 || r.right > box.right + 0.5 || r.right > W + 0.5) problems.push(`${el.tagName.toLowerCase()} "${el.textContent.trim().slice(0, 30)}" line ends at ${Math.round(r.right)} in a box ending at ${Math.round(box.right)}`);
      }
    }
  }
  return problems.slice(0, 6);
}

// Runs in the page: the completed lives as the player reads them.
function lifeRows() {
  return [...document.querySelectorAll('section[role="dialog"] .book-lives .book-life')].map((el) => {
    const swatch = el.querySelector(".gift-swatch");
    return {
      name: el.querySelector(".book-life-name")?.textContent.trim() ?? null,
      dates: el.querySelector(".book-life-dates")?.textContent.trim() ?? null,
      gave: el.querySelector(".book-life-gave")?.textContent.trim() ?? null,
      swatch: swatch ? getComputedStyle(swatch).backgroundColor : null,
      star: !!el.querySelector(".book-life-star"),
    };
  });
}

// ---------- page helpers (run in Node, drive the page with real input) ----------

const READY = 'button[aria-label^="Creature Book"]'; // the game has loaded its save once this button is on screen (both modes have it)
async function waitReady(page) {
  await page.waitForSelector(READY, { timeout: 20000 });
  await page.waitForTimeout(400);
}
async function reload(page) {
  await page.reload();
  await waitReady(page);
}

const gift = (page) => page.locator("section.gift");
const dialog = (page) => page.locator('section.panel[role="dialog"][aria-label="Creature Book"]');
const picks = (page) => gift(page).locator("button.gift-pick");
const waitGift = async (page) => {
  await gift(page).waitFor({ state: "visible", timeout: 6000 });
  await page.waitForTimeout(450); // (the card rises in)
};
const waitNoGift = (page) => gift(page).waitFor({ state: "detached", timeout: 6000 });
const colours = (page, hexes) => page.evaluate(countColours, hexes);

async function openBook(page, how = "click") {
  await page.locator(READY).first()[how]();
  await dialog(page).waitFor({ state: "visible", timeout: 5000 });
  await page.waitForTimeout(250);
}

async function later(page, how = "click") {
  await gift(page).getByRole("button", { name: "Decide later", exact: true })[how]();
  await waitNoGift(page);
  await page.waitForTimeout(250);
}

// A finger on the screen, as the browser's protocol sends one (real touch events, the same a phone makes): down at (x, y), moved in steps to (x, y + dy), a short pause with the finger
// still down (so nothing flings), up.
async function touchDrag(cdp, x, y, dy) {
  const steps = 12;
  const send = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
  await send("touchStart", [{ x, y }]);
  for (let i = 1; i <= steps; i++) {
    await send("touchMove", [{ x, y: y + (dy * i) / steps }]);
    await new Promise((r) => setTimeout(r, 16));
  }
  await new Promise((r) => setTimeout(r, 120));
  await send("touchEnd", []);
  await new Promise((r) => setTimeout(r, 400));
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

const seedOf = (scenario, mode) => JSON.parse(readFileSync(join(SAVES, `legacy-${scenario}-${mode}.json`), "utf8"));

// Starts a game in the page's own origin: the saved game is written to IndexedDB from a stub page, then the app loads and finds it.
async function openGame(env, scenario, mode, edit, track) {
  const context = await env.browser.newContext({
    viewport: { width: env.w, height: env.h },
    deviceScaleFactor: env.dpr,
    ...(env.touch ? { isMobile: true, hasTouch: true } : {}),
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
  const save = seedOf(scenario, mode);
  if (edit) edit(save);
  const stub = `${env.base}/seed`;
  await page.route(stub, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>seed</title>" }));
  await page.goto(stub);
  await page.evaluate(seedSave, save);
  await page.goto(`${env.base}/`);
  await waitReady(page);
  return { page, save };
}

// ---------- the checks: each returns a detail string, or throws ----------

const checks = {
  // 15, 16: the card shows once, with its words, numbers and dimmed rows; Adult Mode, a creature with a gift waiting.
  "card-words": async (open) => {
    const cases = [
      {
        scenario: "card-all",
        title: "A gift from Honeyfuzz",
        star: false,
        rows: [
          ["Its colour", "Your creature wears Honeyfuzz's colour for its whole life. Looks only.", true],
          ["Its strength", "+3 Strength for its whole life.", true],
          ["Its favourite toy", "Your creature's Bond starts at level 2.", true],
        ],
      },
      {
        scenario: "card-colour",
        title: "A gift from Murkfang",
        star: false,
        rows: [
          ["Its colour", "Your creature wears Murkfang's colour for its whole life. Looks only.", true],
          ["Its strength", "Needs 5 trained points in one stat; this life trained none", false],
          ["Its favourite toy", "Needs Bond level 3; this life reached 1", false],
        ],
      },
      {
        scenario: "card-gold",
        title: "A gift from Hollowbloom",
        star: true,
        rows: [
          ["Its colour", "Your creature wears Hollowbloom's colour for its whole life. Looks only. A perfect life: the colour is gold.", true],
          ["Its strength", "+3 Vitality for its whole life.", true],
          ["Its favourite toy", "Your creature's Bond starts at level 2.", true],
        ],
      },
      {
        scenario: "card-old",
        title: "A gift from Honeyfuzz",
        star: false,
        rows: [
          ["Its colour", "Your creature wears Honeyfuzz's colour for its whole life. Looks only.", true],
          ["Its strength", "Needs 5 trained points in one stat; this life trained none", false],
          ["Its favourite toy", "Needs Bond level 3", false],
        ],
      },
    ];
    for (const c of cases) {
      const { page, save } = await open(c.scenario);
      await waitGift(page);
      const facts = await page.evaluate(cardFacts);
      const life = save.retired[save.retired.length - 1];
      expectEq(facts.count, 1, `${c.scenario}: cards on the screen`);
      expectEq([facts.role, facts.modal, facts.label], ["dialog", "true", c.title], `${c.scenario}: role, aria-modal and name`);
      expectEq(facts.title, c.title, `${c.scenario}: heading`);
      expectEq(facts.dates, datesOf(life), `${c.scenario}: dates (from the save's own timestamps)`);
      expectEq(facts.star, c.star, `${c.scenario}: the Perfect star`);
      expectEq(facts.intro, `Pass one gift from ${c.title.slice("A gift from ".length)}'s life on to your new creature.`, `${c.scenario}: intro`);
      expectEq(facts.rows, c.rows.map(([name, effect, earned]) => ({ name, effect, button: earned, off: !earned })), `${c.scenario}: the three gifts`);
      expectEq(facts.actions, ["Decide later", "No gift"], `${c.scenario}: the two quiet buttons`);
    }
    return "four waiting gifts: heading, dates, intro, three gifts with their exact numbers, dimmed rows with what they needed and what the life had, one card, a named dialog";
  },

  // 15: Kid Mode shows no card, no word and no button, and its Book is the Book of a save with no gift anywhere.
  "card-kid": async (open) => {
    for (const scenario of ["card-all", "worn-adult", "lives"]) {
      const { page } = await open(scenario);
      await page.waitForTimeout(1500);
      expectEq(await gift(page).count(), 0, `${scenario}: gift cards in Kid Mode`);
      await openBook(page);
      expectEq(await page.evaluate(() => document.querySelectorAll(".gift-worn, .gift-pass, .book-life-gave, .retire-gift, .retire-older, .gift-swatch").length), 0, `${scenario}: gift elements in the Kid Book`);
      const text = await dialog(page).innerText();
      if (/gift|passed on/i.test(text)) throw new Error(`${scenario}: the Kid Book says "gift" or "passed on": ${oneLine(text.match(/.{0,30}(gift|passed on).{0,30}/is)?.[0] ?? "")}`);
    }
    const markup = async (scenario, strip) => {
      const { page } = await open(scenario, undefined, strip ? stripLegacy : undefined);
      await page.waitForTimeout(600);
      await openBook(page);
      return page.evaluate(() => {
        const book = document.querySelector('section.panel[role="dialog"]');
        return { text: book.innerText, tags: [...book.querySelectorAll("*")].map((e) => `${e.tagName}.${e.getAttribute("class") ?? ""}`).join("|") };
      });
    };
    for (const scenario of ["lives", "worn-adult"]) {
      const withGift = await markup(scenario, false);
      const without = await markup(scenario, true);
      expectEq(withGift.text, without.text, `${scenario}: the Kid Book's words with and without the gift fields`);
      expectEq(withGift.tags, without.tags, `${scenario}: the Kid Book's elements with and without the gift fields`);
    }
    return "no card, no gift element and no gift word in three Kid saves; the Book's words and elements equal those of the same saves with every gift field removed";
  },

  // 16: focus starts on the first gift, Tab stays on the card and goes round.
  "card-focus": async (open) => {
    const { page } = await open("card-all");
    await waitGift(page);
    const active = () =>
      page.evaluate(() => {
        const el = document.activeElement;
        return { inside: !!el?.closest("section.gift"), text: el?.querySelector(".gift-name")?.textContent.trim() ?? el?.textContent?.trim().slice(0, 40) ?? null };
      });
    const first = await active();
    expectEq(first.inside, true, "focus starts on the card");
    if (first.text !== "Its colour") throw new Error(`focus starts on "${first.text}", not on the first gift`);
    const order = [];
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press("Tab");
      const a = await active();
      if (!a.inside) throw new Error(`Tab ${i + 1} left the card (focus on "${a.text}")`);
      order.push(a.text);
    }
    expectEq(order, ["Its strength", "Its favourite toy", "Decide later", "No gift", "Its colour"], "Tab order, and round to the first");
    await page.keyboard.press("Shift+Tab");
    const back = await active();
    if (!back.inside || back.text !== "No gift") throw new Error(`Shift+Tab from the first gift went to "${back.text}" (inside ${back.inside}), not "No gift"`);
    // A click on the dim part leaves the focus on the page (the body): the next Tab or Shift+Tab must still land on the card, on its first and its last button.
    await page.mouse.click(2, 2);
    const onPage = await active();
    if (onPage.inside) throw new Error(`a click on the dim part did not leave the focus on the page (it is on "${onPage.text}"), so the check below proves nothing`);
    await page.keyboard.press("Tab");
    const afterTab = await active();
    if (!afterTab.inside || afterTab.text !== "Its colour") throw new Error(`Tab from the page went to "${afterTab.text}" (inside the card: ${afterTab.inside}), not to the first gift`);
    await page.mouse.click(2, 2);
    await page.keyboard.press("Shift+Tab");
    const afterShift = await active();
    if (!afterShift.inside || afterShift.text !== "No gift") throw new Error(`Shift+Tab from the page went to "${afterShift.text}" (inside the card: ${afterShift.inside}), not to the last button`);
    return "focus on Its colour; Tab: strength, toy, Decide later, No gift, colour again; Shift+Tab: No gift; after a click on the dim part Tab goes to the first gift and Shift+Tab to the last button; never off the card";
  },

  // 6, 17: the colour changes the creature in the room (body swapped, eyes kept, no plain picture left), is saved, and survives a reload.
  "choose-colour": async (open) => {
    const { page } = await open("card-all");
    await waitGift(page);
    const before = await colours(page, [C.blipBody, C.blipYellow, C.blipEye]);
    if (before[C.blipBody] === 0 || before[C.blipYellow] !== 0 || before[C.blipEye] === 0) throw new Error(`before: ${JSON.stringify(before)} (Blip's plain body and eyes expected, none yellow)`);
    await picks(page).first().click();
    await waitNoGift(page);
    await page.waitForTimeout(700);
    const after = await colours(page, [C.blipBody, C.blipYellow, C.blipEye]);
    if (after[C.blipBody] !== 0) throw new Error(`after choosing the colour ${after[C.blipBody]} pixels are still Blip's plain body colour (a plain picture served from the cache?)`);
    if (after[C.blipYellow] < before[C.blipBody] * 0.5) throw new Error(`after choosing the colour only ${after[C.blipYellow]} pixels are the swapped body colour (${before[C.blipBody]} plain ones before)`);
    if (after[C.blipEye] === 0) throw new Error("the eyes lost their colour: a face letter was swapped");
    // 700 ms after the card the creature is still in its happy hop (0.8 s, idle.ts), a picture that was never drawn plain; once the hop is over it draws its idle picture again, which a cache keyed without the colour serves plain.
    await page.waitForTimeout(1500);
    const late = await colours(page, [C.blipBody, C.blipYellow]);
    if (late[C.blipBody] !== 0 || late[C.blipYellow] < before[C.blipBody] * 0.5) throw new Error(`2.2 s after the card, after the hop: ${JSON.stringify(late)} (no plain body pixel and at least half of the ${before[C.blipBody]} plain ones swapped expected: a plain picture served from the cache?)`);
    const saved = await savedGame(page);
    expectEq(saved.creature.legacy, { kind: "tint", from: "honeyfuzz" }, "the creature's gift in the save");
    const life = saved.retired[saved.retired.length - 1];
    expectEq([life.passed, "waiting" in life], ["tint", false], "the life's receipt and waiting flag in the save");
    await reload(page);
    await page.waitForTimeout(500);
    expectEq(await gift(page).count(), 0, "cards after a reload");
    const again = await colours(page, [C.blipBody, C.blipYellow]);
    if (again[C.blipBody] !== 0 || again[C.blipYellow] === 0) throw new Error(`after a reload: ${JSON.stringify(again)} (the creature should still be swapped)`);
    return `body ${before[C.blipBody]} plain pixels before, ${after[C.blipYellow]} swapped after, none plain; eyes kept; saved as a tint gift from honeyfuzz; still swapped after a reload`;
  },

  // 17: the strength and the toy show in the note over the room, the save, and (the toy) the Bond level; the creature keeps its own colour.
  "choose-others": async (open) => {
    {
      const { page } = await open("card-all");
      await waitGift(page);
      await picks(page).nth(1).click();
      await waitNoGift(page);
      await page.locator(".reason-box .reason").waitFor({ timeout: 3000 });
      expectEq((await page.locator(".reason-box .reason").textContent()).trim(), "Honeyfuzz's gift: +3 Strength", "the note after the strength");
      const saved = await savedGame(page);
      expectEq(saved.creature.legacy, { kind: "stat", from: "honeyfuzz", stat: "str" }, "the strength gift in the save");
      expectEq(saved.retired[saved.retired.length - 1].passed, "stat", "the life's receipt");
      const px = await colours(page, [C.blipBody, C.blipYellow]);
      if (px[C.blipBody] === 0 || px[C.blipYellow] !== 0) throw new Error(`the strength changed the creature's colour: ${JSON.stringify(px)}`);
    }
    {
      const { page } = await open("card-all");
      await waitGift(page);
      await picks(page).nth(2).click();
      await waitNoGift(page);
      await page.locator(".reason-box .reason").waitFor({ timeout: 3000 });
      expectEq((await page.locator(".reason-box .reason").textContent()).trim(), "Honeyfuzz's gift: Bond level 2", "the note after the toy");
      expectEq((await page.locator(".bond-level").textContent()).trim(), "2", "the Bond level in the header");
      const saved = await savedGame(page);
      expectEq(saved.creature.legacy, { kind: "toy", from: "honeyfuzz" }, "the toy gift in the save");
      expectEq(saved.creature.bond.xp, 300, "the Bond XP in the save");
      expectEq(saved.retired[saved.retired.length - 1].passed, "toy", "the life's receipt");
    }
    return "strength: its note, saved as a stat gift (str), receipt, colour unchanged; toy: its note, Bond level 2 in the header, 300 XP saved, receipt";
  },

  // 18: "Decide later" is this visit only and saves nothing; "No gift" is for good.
  "later-none": async (open) => {
    const { page } = await open("card-all");
    await waitGift(page);
    const base = await savedGame(page);
    await later(page);
    await page.waitForTimeout(2000);
    expectEq(await gift(page).count(), 0, "cards two seconds after Decide later");
    const kept = await savedGame(page);
    expectEq(kept.retired, base.retired, "the lives after Decide later");
    expectEq(kept.creature.legacy, undefined, "the gift on the creature after Decide later");
    await reload(page);
    await waitGift(page);
    await gift(page).getByRole("button", { name: "No gift", exact: true }).click();
    await waitNoGift(page);
    const saved = await savedGame(page);
    const life = saved.retired[saved.retired.length - 1];
    expectEq([("waiting" in life), ("passed" in life), saved.creature.legacy], [false, false, undefined], "No gift: waiting, receipt and gift in the save");
    await reload(page);
    await page.waitForTimeout(1500);
    expectEq(await gift(page).count(), 0, "cards after a reload following No gift");
    const px = await colours(page, [C.blipBody, C.blipYellow]);
    if (px[C.blipBody] === 0 || px[C.blipYellow] !== 0) throw new Error(`after No gift the creature should be plain: ${JSON.stringify(px)}`);
    return "Decide later: hidden for two seconds, nothing saved, back after a reload; No gift: hidden, no waiting flag, no receipt, no gift, still gone after a reload, creature plain";
  },

  // 19, 21: the Book's "Pass on a gift" closes the Book and the card shows (also after Decide later), and the Book then says what it was given.
  "book-pass-on": async (open) => {
    const { page } = await open("adult-waiting");
    await waitGift(page);
    await later(page);
    await openBook(page);
    expectEq(trimAll(await dialog(page).locator(".gift-pass").allTextContents()), ["Pass on a gift"], "the button");
    expectEq(await dialog(page).locator("section.retire p.hint").first().textContent().then((t) => t.trim()), "Honeyfuzz left a gift for your new creature.", "the line above the button");
    await dialog(page).locator(".gift-pass").click();
    await dialog(page).waitFor({ state: "detached", timeout: 5000 });
    await waitGift(page);
    expectEq(await page.locator("section.panel").count(), 0, "open panels behind the card");
    await picks(page).first().click();
    await waitNoGift(page);
    const saved = await savedGame(page);
    expectEq(saved.creature.legacy, { kind: "tint", from: "honeyfuzz" }, "the gift in the save");
    await openBook(page);
    expectEq(trimAll(await dialog(page).locator(".gift-worn").allTextContents()), ["Gift from Honeyfuzz: its colour"], "the Book's line after the choice");
    expectEq(await dialog(page).locator(".gift-pass").count(), 0, "Pass on a gift buttons after the choice");
    return "the button closes the Book and the card shows over the room (no panel left); after the choice the Book says Gift from Honeyfuzz: its colour and the button is gone";
  },

  // 21: the Book's words on screen, and the lives list's receipts and swatches.
  "book-lines": async (open) => {
    for (const [scenario, line] of [
      ["worn-adult", "Gift from Honeyfuzz: its colour"],
      ["worn-stat", "Gift from Honeyfuzz: +3 Strength"],
      ["worn-toy", "Gift from Honeyfuzz: its favourite toy, Bond started at level 2"],
    ]) {
      const { page } = await open(scenario);
      await page.waitForTimeout(400);
      await openBook(page);
      expectEq(trimAll(await dialog(page).locator(".gift-worn").allTextContents()), [line], `${scenario}: the Book's line`);
      expectEq(await dialog(page).locator(".gift-pass").count(), 0, `${scenario}: Pass on a gift buttons`);
    }
    const { page, save } = await open("lives");
    await waitGift(page);
    await later(page);
    await openBook(page);
    const rows = await page.evaluate(lifeRows);
    const newestFirst = [...save.retired].reverse();
    const expected = [
      // name, receipt, swatch, star (the save's records from newest to oldest: waiting, unknown form, none passed, toy, strength, perfect colour, colour)
      ["Honeyfuzz", null, null, false],
      ["A creature", "Passed on its colour", RGB.panelHi, false],
      ["Murkfang", null, null, false],
      ["Honeyfuzz", "Passed on its favourite toy", null, false],
      ["Hollowbloom", "Passed on its strength", null, false],
      ["Murkfang", "Passed on its colour", RGB.gold, true],
      ["Honeyfuzz", "Passed on its colour", RGB.yellow, false],
    ].map(([name, gave, swatch, star], i) => ({ name, dates: datesOf(newestFirst[i]), gave, swatch, star }));
    expectEq(rows, expected, "the completed lives, newest first, with receipts, swatches and stars");
    return "three Book lines read as written; seven lives with their receipts: colour swatches yellow and gold (and the panel colour for a form this version does not know), none for strength and toy, the star on the Perfect life";
  },

  // 27: the Book's picture of the living creature wears the colour; the Completed lives row of the SAME form does not (one picture id must not serve both).
  "book-face": async (open) => {
    const wanted = [C.hollowBody, C.hollowYellow];
    const withRecord = (save) => {
      save.retired = [{ formId: "hollowbloom", bornAt: T - 20 * 24 * 60 * MIN, retiredAt: T - 15 * 24 * 60 * MIN, passed: "tint" }];
    };
    const { page } = await open("worn-adult", undefined, withRecord);
    await page.waitForTimeout(400);
    await openBook(page);
    expectEq(await dialog(page).locator(".book-lives .book-life-face img").count(), 1, "pictures in the lives list");
    const own = await page.evaluate(countImgColours, ["section.retire .retire-who .book-life-face img", 0, wanted]);
    if (own[C.hollowYellow] === 0 || own[C.hollowBody] !== 0) throw new Error(`the Book's picture of the creature: ${JSON.stringify(own)} (swapped body expected, no plain one)`);
    const row = await page.evaluate(countImgColours, [".book-lives .book-life-face img", 0, wanted]);
    if (row[C.hollowBody] === 0 || row[C.hollowYellow] !== 0) throw new Error(`the Hollowbloom row in the lives list, beside a Hollowbloom that wears a gift: ${JSON.stringify(row)} (plain expected)`);
    const { page: plainPage } = await open("worn-adult", undefined, (save) => { withRecord(save); delete save.creature.legacy; });
    await plainPage.waitForTimeout(400);
    await openBook(plainPage);
    const none = await plainPage.evaluate(countImgColours, ["section.retire .retire-who .book-life-face img", 0, wanted]);
    if (none[C.hollowBody] === 0 || none[C.hollowYellow] !== 0) throw new Error(`a creature with no gift: ${JSON.stringify(none)} (plain expected)`);
    return "the Book's picture of a creature that wears a gift has the swapped body and no plain pixel; the lives row of the same form beside it is plain; a creature with no gift is plain";
  },

  // 23: the retire card carries the extra lines in Adult Mode (and the second when an older gift waits), and none in Kid Mode; retiring leaves one gift waiting.
  "retire-lines": async (open) => {
    const retireButton = (page) => dialog(page).getByRole("button", { name: "Retire Hollowbloom", exact: true });
    {
      const { page } = await open("adult-waiting");
      await waitGift(page);
      await later(page);
      await openBook(page);
      await retireButton(page).click();
      expectEq(trimAll(await dialog(page).locator(".retire-gift").allTextContents()), ["When the new egg hatches, you can pass one gift from Hollowbloom's life on to it."], "the first extra line");
      expectEq(trimAll(await dialog(page).locator(".retire-older").allTextContents()), ["Honeyfuzz's gift has not been passed on yet; if Hollowbloom retires now it will not be."], "the second extra line");
      await dialog(page).getByRole("button", { name: "Retire, complete, pass on", exact: true }).click();
      await page.waitForTimeout(900);
      const saved = await savedGame(page);
      expectEq(saved.retired.map((l) => [l.formId, l.waiting === true]), [["honeyfuzz", false], ["hollowbloom", true]], "which life waits after the retire (one only, the newest)");
    }
    {
      const { page } = await open("worn-adult");
      await page.waitForTimeout(400);
      await openBook(page);
      await retireButton(page).click();
      expectEq(await dialog(page).locator(".retire-gift").count(), 1, "the first extra line with no older gift");
      expectEq(await dialog(page).locator(".retire-older").count(), 0, "the second extra line with no older gift");
    }
    {
      // Kid Mode, with an older gift on the books (kept from Adult Mode): the card says what it always said, and a retire here lets the older gift go and leaves none waiting.
      const { page } = await open("adult-waiting", "kid");
      await page.waitForTimeout(400);
      await openBook(page);
      await retireButton(page).click();
      expectEq([await dialog(page).locator(".retire-gift").count(), await dialog(page).locator(".retire-older").count()], [0, 0], "extra lines in Kid Mode");
      expectEq(await dialog(page).locator(".retire-card h4").count(), 1, "the retire card itself in Kid Mode");
      await dialog(page).getByRole("button", { name: "Retire, complete, pass on", exact: true }).click();
      await page.waitForTimeout(900);
      const saved = await savedGame(page);
      expectEq(saved.retired.map((l) => [l.formId, l.waiting === true]), [["honeyfuzz", false], ["hollowbloom", false]], "Kid retire: which life waits (the older one is let go, the new one never waits)");
    }
    return "adult with an older gift: both lines, and after the retire only the new life waits; adult without: the first line only; Kid Mode: the card as it was, and no gift left waiting by a Kid retire";
  },

  // 10, 19: retire, the egg hatches, then the card shows for the baby, with what the retired life earned.
  flow: async (open, env) => {
    const { page } = await open("worn-adult");
    await page.waitForTimeout(400);
    await openBook(page);
    await dialog(page).getByRole("button", { name: "Retire Hollowbloom", exact: true }).click();
    await dialog(page).getByRole("button", { name: "Retire, complete, pass on", exact: true }).click();
    await page.waitForTimeout(800);
    await dialog(page).getByRole("button", { name: "Close", exact: true }).click();
    await dialog(page).waitFor({ state: "detached", timeout: 5000 });
    await page.waitForTimeout(1500);
    expectEq(await gift(page).count(), 0, "cards while the egg has not hatched");
    await page.clock.setFixedTime(T + 31 * MIN); // the egg hatches after 30 game minutes
    // The hatch scene (about 2.6 s, a white flash at its peak) plays first and the card comes after it. The flash is read off the room's own picture (the share of white pixels: 0.7 percent
    // in the room, about 10 at the peak), sampled every 100 ms together with whether the card is up.
    const samples = [];
    const t0 = Date.now();
    // (it keeps sampling for at least 4 s whatever the card does, so a card that comes up early is seen while the flash plays)
    for (let i = 0; i < 100 && !(samples.length > 3 && samples[samples.length - 1].ms > 4000 && samples.slice(-3).every((x) => x.card)); i++) {
      samples.push({ ms: Date.now() - t0, card: (await gift(page).count()) > 0, white: await page.evaluate(whitePercent) });
      await page.waitForTimeout(100);
    }
    const flash = samples.filter((x) => x.white >= 5);
    if (flash.length === 0) throw new Error(`the hatch scene's flash was never seen (white shares ${samples.map((x) => x.white).join(" ")})`);
    const lastFlash = flash[flash.length - 1].ms;
    // The scene runs 2.6 s and its white flash ends at 1.75 s (HATCH in src/art/moment.ts), so at least 0.85 s of shells and a hop follow the last white sample (a sample's stamp is taken before its reads, so
    // that gap holds in the samples' own clock): the card must not be up for 700 ms after it either, which leaves 150 ms to that bound. Five clean runs and one hand run measured the card 1046 to 1056 ms
    // after the last white sample (about 350 ms of margin past the limit), and one hand run of the mutant that lets it back at 1.8 s measured 315 ms (scratch-only numbers).
    const early = samples.find((x) => x.card && x.ms <= lastFlash + 700);
    if (early) throw new Error(`the card was up at ${early.ms} ms, while the hatch scene played (its flash ran until ${lastFlash} ms and its tail goes on for at least 850 ms after that)`);
    const firstCard = samples.find((x) => x.card);
    if (!firstCard) throw new Error("the card never showed after the egg hatched");
    if (firstCard.ms - lastFlash > 2500) throw new Error(`the card came ${firstCard.ms - lastFlash} ms after the flash ended (2500 ms at most: the scene's tail is under a second)`);
    await page.waitForTimeout(450);
    const saved = await savedGame(page);
    expectEq(saved.phase, "alive", "the game's phase when the card shows");
    const facts = await page.evaluate(cardFacts);
    expectEq(facts.title, "A gift from Hollowbloom", "the card's heading");
    expectEq(facts.rows.map((r) => [r.name, r.button]), [["Its colour", true], ["Its strength", false], ["Its favourite toy", false]], "the gifts a life that trained nothing offers");
    await picks(page).first().click();
    await waitNoGift(page);
    const after = await savedGame(page);
    expectEq(after.creature.legacy, { kind: "tint", from: "hollowbloom" }, "the gift in the save");
    return `the card stays away through the egg and through the hatch scene (its flash is seen first), shows after the scene's tail as well (${firstCard.ms - lastFlash} ms after the last white sample, ${flash.length} white samples), offers the colour only for a life that trained nothing, and the choice is saved`;
  },

  // 19: a welcome-back card is shown first.
  "haul-first": async (open) => {
    const { page } = await open("card-haul");
    await page.locator(".haul").waitFor({ state: "visible", timeout: 6000 });
    await page.waitForTimeout(1500);
    expectEq(await gift(page).count(), 0, "gift cards while the welcome-back card is up");
    await page.locator(".haul-card").click();
    await page.locator(".haul").waitFor({ state: "detached", timeout: 5000 });
    await waitGift(page);
    return "the welcome-back card first, the gift card after it is collected";
  },

  // 24: a save from before this slice plays as before.
  "pre-a45": async (open) => {
    const { page, save } = await open("pre-a45");
    await page.waitForTimeout(1500);
    expectEq(await gift(page).count(), 0, "cards in a save from before this slice");
    await openBook(page);
    expectEq(await page.evaluate(() => document.querySelectorAll(".gift-worn, .gift-pass, .book-life-gave, .retire-gift, .retire-older, .gift-swatch").length), 0, "gift elements in the Book");
    expectEq(
      (await page.evaluate(lifeRows)).map((r) => [r.name, r.dates, r.star]),
      [["Murkfang", datesOf(save.retired[1]), true], ["Honeyfuzz", datesOf(save.retired[0]), false]],
      "the lives list",
    );
    return "no card, no gift element in the Book, the lives list as before (names, dates, the star)";
  },

  // 22: the colour in the room, the habitat and the arena (a control with no gift beside it).
  screens: async (open) => {
    const wanted = [C.hollowBody, C.hollowYellow];
    // The room, then the habitat, then the arena, and back to the room (the card shows over the room only).
    const visit = async (page) => {
      const out = {};
      out.room = await colours(page, wanted);
      for (const name of ["Habitat", "Arena"]) {
        await page.getByRole("button", { name, exact: true }).click();
        await page.waitForTimeout(700);
        out[name.toLowerCase()] = await colours(page, wanted);
      }
      await page.getByRole("button", { name: "Room", exact: true }).click();
      await page.waitForTimeout(500);
      out.roomAgain = await colours(page, wanted); // (read last: by now the happy hop after a gift (0.8 s, idle.ts) is over, so this is the idle picture a stale cache entry would serve)
      return out;
    };
    // One page for both halves: the plain pictures are drawn (and cached) on every screen while the gift waits, then the gift is passed on from the Book and every screen must show the colour.
    // A picture cached under a key that does not name the colour would be served plain here.
    const same = await open("adult-waiting");
    await waitGift(same.page);
    await later(same.page);
    const plain = await visit(same.page);
    for (const [screen, px] of Object.entries(plain)) {
      if (px[C.hollowYellow] !== 0 || px[C.hollowBody] === 0) throw new Error(`control (no gift), ${screen}: ${JSON.stringify(px)} (plain Hollowbloom expected)`);
    }
    await openBook(same.page);
    await dialog(same.page).locator(".gift-pass").click();
    await waitGift(same.page);
    await picks(same.page).first().click();
    await waitNoGift(same.page);
    await same.page.waitForTimeout(700);
    const passed = await visit(same.page);
    for (const [screen, px] of Object.entries(passed)) {
      if (px[C.hollowYellow] < 20 || px[C.hollowBody] !== 0) throw new Error(`after passing the colour on, ${screen}: ${JSON.stringify(px)} (swapped body and no plain pixel expected)`);
    }
    // The arena straight after the gift. For the 0.8 s of the happy hop the room draws only its "happy" pictures, so nobody has cached the coloured idle picture yet, and the arena has to draw it itself
    // (after the hop the room's own idle picture hides a plain one in the arena: every screen shares one cache and one key).
    const straight = await open("adult-waiting");
    await waitGift(straight.page);
    await later(straight.page);
    await openBook(straight.page);
    await dialog(straight.page).locator(".gift-pass").click();
    await waitGift(straight.page);
    await picks(straight.page).first().click();
    await waitNoGift(straight.page);
    await straight.page.getByRole("button", { name: "Arena", exact: true }).click();
    await straight.page.waitForTimeout(250);
    const arenaNow = await colours(straight.page, wanted);
    if (arenaNow[C.hollowYellow] < 20 || arenaNow[C.hollowBody] !== 0) throw new Error(`the arena straight after passing the colour on: ${JSON.stringify(arenaNow)} (swapped body and no plain pixel expected)`);
    // A creature that wears the gift when the game starts.
    const worn = await open("worn-adult");
    await worn.page.waitForTimeout(400);
    const dressed = await visit(worn.page);
    for (const [screen, px] of Object.entries(dressed)) {
      if (px[C.hollowYellow] < 20 || px[C.hollowBody] !== 0) throw new Error(`with the colour gift from the start, ${screen}: ${JSON.stringify(px)} (swapped body and no plain pixel expected)`);
    }
    return `room, habitat, arena and the room again: plain pictures while the gift waits (${Object.values(plain).map((px) => px[C.hollowBody]).join(", ")} plain pixels), the swapped body colour right after it is passed on (${Object.values(passed).map((px) => px[C.hollowYellow]).join(", ")} pixels, none plain) the arena straight after it (${arenaNow[C.hollowYellow]} swapped pixels) and from a game started with it (${Object.values(dressed).map((px) => px[C.hollowYellow]).join(", ")})`;
  },

  // 22: a sick creature draws the sick green over the colour; a hat keeps its own colours on a coloured body.
  "screens-sick-hat": async (open) => {
    {
      const { page } = await open("worn-sick");
      await page.waitForTimeout(500);
      const px = await colours(page, [C.hollowTealSick, C.hollowPlainSick, C.hollowBody]);
      if (px[C.hollowTealSick] < 20 || px[C.hollowPlainSick] !== 0 || px[C.hollowBody] !== 0) throw new Error(`sick, in Murkfang's colour: ${JSON.stringify(px)} (the sick blend of the swapped body expected, nothing plain)`);
    }
    {
      const { page } = await open("worn-hat");
      await page.waitForTimeout(500);
      const px = await colours(page, [C.murkYellow, C.murkBody, C.crownGem]);
      if (px[C.murkYellow] < 20 || px[C.murkBody] !== 0 || px[C.crownGem] === 0) throw new Error(`a crown on a coloured Murkfang: ${JSON.stringify(px)} (swapped body, no plain body, the gem in its own colour expected)`);
    }
    {
      // The plain picture with a crown is drawn while the gift waits; after the colour is passed on, the same picture must be the coloured one (a hat's picture is cached under its own key).
      const { page } = await open("card-hat");
      await waitGift(page);
      const before = await colours(page, [C.blipBody, C.blipYellow, C.crownGem]);
      if (before[C.blipBody] === 0 || before[C.blipYellow] !== 0 || before[C.crownGem] === 0) throw new Error(`a baby with a crown, before the gift: ${JSON.stringify(before)} (plain body, no swapped one, the gem expected)`);
      await picks(page).first().click();
      await waitNoGift(page);
      await page.waitForTimeout(700);
      const after = await colours(page, [C.blipBody, C.blipYellow, C.crownGem]);
      if (after[C.blipYellow] < 20 || after[C.blipBody] !== 0 || after[C.crownGem] === 0) throw new Error(`a baby with a crown, after the colour is passed on: ${JSON.stringify(after)} (swapped body, no plain one, the gem in its own blue expected)`);
      // (the same after the happy hop, 0.8 s: the idle picture with the crown is the one that was cached plain)
      await page.waitForTimeout(1500);
      const late = await colours(page, [C.blipBody, C.blipYellow, C.crownGem]);
      if (late[C.blipYellow] < 20 || late[C.blipBody] !== 0 || late[C.crownGem] === 0) throw new Error(`a baby with a crown, 2.2 s after the colour is passed on, after the hop: ${JSON.stringify(late)} (swapped body, no plain one, the gem in its own blue expected: the plain crowned picture served from the cache?)`);
    }
    return "sick over the colour: only the blended swapped body colour; a crown on a coloured body: the swapped body and the gem's own blue; a crown worn while the colour is passed on: the plain body before, the swapped body after, the gem kept";
  },

  // 20: the card's layout in every window: no sideways scroll, nothing past the window, text inside its boxes, buttons at least 44 px, every gift reachable by scrolling the card.
  "fit-card": async (open, env) => {
    let rows = 0;
    const overs = []; // how far each card is taller than its window (docs/known-issues.md quotes these)
    for (const scenario of ["card-all", "card-gold"]) {
      const { page } = await open(scenario);
      await waitGift(page);
      const problems = await page.evaluate(cardFitProblems, [env.w, env.h]);
      if (problems.length > 0) throw new Error(`${scenario}: ${problems.join("; ")}`);
      const card = await page.evaluate(() => {
        const el = document.querySelector(".gift-card");
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, over: el.scrollHeight - el.clientHeight, overflowY: getComputedStyle(el).overflowY };
      });
      overs.push(card.over > 1 ? `${scenario} ${Math.round(card.over)} px taller` : `${scenario} fits`);
      if (card.over > 1) {
        if (!["auto", "scroll"].includes(card.overflowY)) throw new Error(`${scenario}: the card is ${card.over} px taller than its window and overflow-y is ${card.overflowY}`);
        await page.mouse.move(card.x, card.y);
        await page.mouse.wheel(0, card.over + 200);
        await page.waitForTimeout(400);
        const end = await page.evaluate(() => {
          const el = document.querySelector(".gift-card");
          const last = [...el.querySelectorAll(".gift-actions button")].pop().getBoundingClientRect();
          const box = el.getBoundingClientRect();
          return { scrolled: el.scrollTop, lastBottom: last.bottom, boxBottom: box.bottom };
        });
        if (end.scrolled < card.over - 2 || end.lastBottom > end.boxBottom + 0.5) throw new Error(`${scenario}: after a real wheel scroll of the card the last button ends at ${Math.round(end.lastBottom)} in a card ending at ${Math.round(end.boxBottom)} (scrolled ${Math.round(end.scrolled)} of ${Math.round(card.over)})`);
      }
      rows += 3;
    }
    return `${rows} gifts in two cards fit a ${env.w}x${env.h} window at ratio ${env.dpr}: inside the window, text in its boxes, every button 44 px or more, the card scrolls to its end by the wheel when it is taller (the card against its window: ${overs.join(", ")})`;
  },

  // 20, 21: the Book's section (with the line, the button, the retire card's extra lines) and the lives list in every window.
  "fit-book": async (open, env) => {
    {
      const { page } = await open("adult-waiting");
      await waitGift(page);
      await later(page);
      await openBook(page);
      const a = await page.evaluate(bookFitProblems, env.w);
      if (a.length > 0) throw new Error(`the Book with a gift waiting: ${a.join("; ")}`);
      await dialog(page).getByRole("button", { name: "Retire Hollowbloom", exact: true }).click();
      await page.waitForTimeout(300);
      const b = await page.evaluate(bookFitProblems, env.w);
      if (b.length > 0) throw new Error(`the retire card with both extra lines: ${b.join("; ")}`);
    }
    {
      const { page } = await open("worn-toy");
      await page.waitForTimeout(400);
      await openBook(page);
      const p = await page.evaluate(bookFitProblems, env.w);
      if (p.length > 0) throw new Error(`the Book with the longest line: ${p.join("; ")}`);
    }
    {
      const { page } = await open("lives");
      await waitGift(page);
      await later(page);
      await openBook(page);
      await page.evaluate(() => document.querySelector(".panel").scrollTo(0, document.querySelector(".panel").scrollHeight));
      await page.waitForTimeout(300);
      const p = await page.evaluate(bookFitProblems, env.w);
      if (p.length > 0) throw new Error(`the lives list with receipts: ${p.join("; ")}`);
    }
    return `the Book with a gift waiting, the open retire card, the longest line and the lives list fit ${env.w}x${env.h} at ratio ${env.dpr}`;
  },

  // 20: with a finger, the card scrolls itself and the page behind never moves (the dim part, and the card at its end), after a control that proves the finger can move the page.
  "gift-touch": async (open, env) => {
    const { page } = await open("card-all");
    const touchWindow = async () => {
      if (!(await page.evaluate(() => matchMedia("(pointer: coarse)").matches))) throw new Error("the window is not a touch window (pointer: coarse is false)");
      await page.evaluate(() => {
        window.__touchStarts = 0;
        document.addEventListener("touchstart", () => (window.__touchStarts += 1), { capture: true, passive: true });
      });
    };
    await touchWindow();
    const cdp = await page.context().newCDPSession(page);
    const starts = () => page.evaluate(() => window.__touchStarts);
    const drag = async (what, x, y, dy) => {
      const before = await starts();
      await touchDrag(cdp, x, y, dy);
      const after = await starts();
      if (typeof before !== "number" || typeof after !== "number" || after - before !== 1) throw new Error(`${what}: ${typeof before === "number" && typeof after === "number" ? after - before : "no counter"} touchstart events reached the page (1 expected), so it was not one real touch`);
    };
    const pageTop = () => page.evaluate(() => document.scrollingElement.scrollTop);
    const cardTop = () => page.evaluate(() => document.querySelector(".gift-card")?.scrollTop ?? null);
    await waitGift(page);
    const geometry = await page.evaluate(() => {
      const el = document.querySelector(".gift-card");
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, over: el.scrollHeight - el.clientHeight };
    });
    // the control: with the card put away, a finger drag from a point P moves the page. P is outside the card, and a point where the page lets a finger scroll it (no touch-action: none on
    // it or on anything above it: the room's picture is one). The same finger path is then made with the card up: only the card can be why the page does not move.
    await later(page);
    const maxScroll = await page.evaluate(() => document.scrollingElement.scrollHeight - innerHeight);
    if (maxScroll < 60) throw new Error(`the page has only ${Math.round(maxScroll)} px to scroll at this size, so the control cannot move it`);
    const point = await page.evaluate(([g, W, H]) => {
      const panAllowed = (x, y) => {
        for (let el = document.elementFromPoint(x, y); el && el !== document.documentElement; el = el.parentElement) {
          const ta = getComputedStyle(el).touchAction;
          if (!(ta === "auto" || ta === "manipulation" || ta.includes("pan-y"))) return false;
        }
        return true;
      };
      for (let y = Math.round(H * 0.8); y >= 60; y -= 12) {
        for (let x = 6; x <= W - 6; x += 10) {
          if (x > g.left - 2 && x < g.right + 2 && y > g.top - 2 && y < g.bottom + 2) continue; // under the card
          if (panAllowed(x, y)) return [x, y];
        }
      }
      return null;
    }, [geometry, env.w, env.h]);
    if (!point) throw new Error(`no point outside the card where a finger can scroll the page, in a ${env.w}x${env.h} window (card ${JSON.stringify(geometry)})`);
    const dy = -Math.min(Math.round(env.h * 0.5), point[1] - 20);
    await drag("control drag", point[0], point[1], dy);
    const moved = await pageTop();
    if (moved < 30) throw new Error(`control: a finger drag of ${-dy} px from (${point[0]}, ${point[1]}) moved the page only ${Math.round(moved)} px`);
    await reload(page);
    await touchWindow(); // (a reload starts the counter again)
    await waitGift(page);
    await page.evaluate(() => window.scrollTo(0, 0)); // (a reload may bring back the scroll position the control left: the card half starts from the top, and the page is not asked what a reload does)
    expectEq(await pageTop(), 0, "setup: the page is at the top before the card half (put there by scrollTo)");
    // the same finger path with the card up: it moves neither the page nor the card
    await drag("drag on the dim part", point[0], point[1], dy);
    expectEq([await pageTop(), await cardTop()], [0, 0], "page and card scroll after a drag on the dim part");
    // the card: where it is taller than its window a finger scrolls it, and the page still does not move; where it fits nothing moves
    const mid = [(geometry.left + geometry.right) / 2, (geometry.top + geometry.bottom) / 2];
    await drag("drag on the card", mid[0], mid[1], -Math.round(env.h * 0.4));
    const after = [await pageTop(), await cardTop()];
    if (after[0] !== 0) throw new Error(`a finger drag on the card moved the page behind it to ${after[0]}`);
    if (geometry.over > 60 && after[1] < 30) throw new Error(`a finger drag on a card ${Math.round(geometry.over)} px taller than its window scrolled it only ${Math.round(after[1])} px`);
    if (geometry.over <= 1 && after[1] !== 0) throw new Error(`a card that fits scrolled by ${after[1]}`);
    // at its end, further drags still do not chain to the page
    await drag("drag at the card's end", mid[0], mid[1], -Math.round(env.h * 0.6));
    await drag("second drag at the card's end", mid[0], mid[1], -Math.round(env.h * 0.6));
    expectEq(await pageTop(), 0, "the page's scroll after drags at the card's end");
    return `control moved the page ${Math.round(moved)} px; with the card up the page stayed at 0 for the dim part, the card and its end; the card scrolled ${Math.round(after[1])} of ${Math.round(geometry.over)} px`;
  },
};

// ---------- the runner ----------

async function runCheck(id, env) {
  const track = [];
  const meta = META[id];
  const open = (scenario, mode = env.mode, edit) => openGame({ ...env, touch: meta.touch === true }, scenario, mode, edit, track);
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
