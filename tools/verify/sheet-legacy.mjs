// Contact sheet for the Legacy slice (A4.5, docs/adult-a4-plan.md section 18): one screenshot per state and window size, written to sheets-legacy/<WxH>-<state>.png, to be LOOKED at
// before any check is trusted. The gift card and the Book are fixed layers, so each shot is the window's own size (not the full page).
// Run: node sheet-legacy.mjs --base http://127.0.0.1:4178
// Pixel ratio 2, UTC, en-US, frozen clock 2026-11-22T15:00:00Z, saves from saves/legacy-<scenario>-<mode>.json (made by gen-saves-legacy).
// There are no assertions: a state that cannot be reached throws, prints "ERROR <name> <message>", and the exit code is 2.
import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const require = createRequire(process.env.PLAYWRIGHT_FROM ?? join(homedir(), "homelab-dashboard", "package.json"));
const { chromium } = require("playwright");

const OUT = process.env.VERIFY_OUT ?? join(tmpdir(), "broodkeep-verify");
const T = 1795359600000;
const PHONES = [
  [320, 568],
  [360, 640],
  [390, 844],
];
const SIDEWAYS = [
  [740, 360],
  [844, 390],
];

const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== "--base" || !/^http:\/\/127\.0\.0\.1:\d+$/.test(args[1])) {
  console.error("usage: node sheet-legacy.mjs --base http://127.0.0.1:<port>");
  process.exit(2);
}
const base = args[1];
const SHEETS = join(OUT, "sheets-legacy");
mkdirSync(SHEETS, { recursive: true });
for (const f of readdirSync(SHEETS)) if (f.endsWith(".png")) rmSync(join(SHEETS, f));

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

async function open(browser, scenario, mode, [w, h]) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, locale: "en-US", timezoneId: "UTC", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.clock.install({ time: T });
  await page.clock.setFixedTime(T);
  const stub = `${base}/seed`;
  await page.route(stub, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>seed</title>" }));
  await page.goto(stub);
  await page.evaluate(seedSave, JSON.parse(readFileSync(join(OUT, "saves", `legacy-${scenario}-${mode}.json`), "utf8")));
  await page.goto(`${base}/`);
  await page.waitForSelector("main.app", { timeout: 20000 });
  await page.waitForTimeout(600); // (the room's canvas draws a few frames)
  return { context, page };
}

const card = (page) => page.locator("section.gift");
const waitCard = async (page) => {
  await card(page).waitFor({ state: "visible", timeout: 5000 });
  await page.waitForTimeout(500); // (the card rises in)
};
const bookButton = (page) => page.locator('button[aria-label^="Creature Book"]').first();
const openBook = async (page) => {
  await bookButton(page).click({ timeout: 5000 });
  await page.locator('section[aria-label="Creature Book"]').waitFor({ state: "visible", timeout: 5000 });
  await page.waitForTimeout(300);
};
const later = async (page) => {
  await card(page).getByRole("button", { name: "Decide later" }).click({ timeout: 5000 });
  await card(page).waitFor({ state: "hidden", timeout: 5000 });
  await page.waitForTimeout(200);
};
const scrollToEnd = (page) => page.evaluate(() => (document.querySelector(".panel").scrollTop = document.querySelector(".panel").scrollHeight));
const scrollToRetire = (page) => page.evaluate(() => document.querySelector(".panel .retire")?.scrollIntoView({ block: "start" }));

// state: [scenario, mode, what to do, sizes]. The sideways windows are only for the card (it scrolls inside itself there).
const STATES = {
  "card-all": ["card-all", "adult", waitCard, "all"],
  "card-colour": ["card-colour", "adult", waitCard, "phones"],
  "card-gold": ["card-gold", "adult", waitCard, "all"],
  "card-old": ["card-old", "adult", waitCard, "phones"],
  "kid-no-card": ["card-all", "kid", async (p) => { await p.waitForTimeout(300); }, "phones"],
  "chose-colour": ["card-all", "adult", async (p) => { await waitCard(p); await card(p).locator("button.gift-pick").first().click({ timeout: 5000 }); await card(p).waitFor({ state: "hidden", timeout: 5000 }); await p.waitForTimeout(500); }, "phones"],
  "chose-strength": ["card-all", "adult", async (p) => { await waitCard(p); await card(p).locator("button.gift-pick").nth(1).click({ timeout: 5000 }); await card(p).waitFor({ state: "hidden", timeout: 5000 }); await p.waitForTimeout(500); }, "phones"],
  "chose-toy": ["card-all", "adult", async (p) => { await waitCard(p); await card(p).locator("button.gift-pick").nth(2).click({ timeout: 5000 }); await card(p).waitFor({ state: "hidden", timeout: 5000 }); await p.waitForTimeout(500); }, "phones"],
  "worn-baby": ["worn-baby", "adult", async (p) => { await p.waitForTimeout(300); }, "phones"],
  "worn-kid": ["worn-kid", "adult", async (p) => { await p.waitForTimeout(300); }, "phones"],
  "worn-young": ["worn-young", "adult", async (p) => { await p.waitForTimeout(300); }, "phones"],
  "worn-adult": ["worn-adult", "adult", async (p) => { await p.waitForTimeout(300); }, "phones"],
  "worn-gold": ["worn-gold", "adult", async (p) => { await p.waitForTimeout(300); }, "phones"],
  "worn-hat": ["worn-hat", "adult", async (p) => { await p.waitForTimeout(300); }, "phones"],
  "worn-sick": ["worn-sick", "adult", async (p) => { await p.waitForTimeout(300); }, "phones"],
  "worn-asleep": ["worn-asleep", "adult", async (p) => { await p.waitForTimeout(300); }, "phones"],
  "worn-kidmode": ["worn-adult", "kid", async (p) => { await p.waitForTimeout(300); }, "phones"],
  "book-worn-tint": ["worn-adult", "adult", openBook, "phones"],
  "book-worn-stat": ["worn-stat", "adult", openBook, "phones"],
  "book-worn-toy": ["worn-toy", "adult", openBook, "phones"],
  "book-kidmode": ["worn-adult", "kid", openBook, "phones"],
  "book-waiting": ["adult-waiting", "adult", async (p) => { await waitCard(p); await later(p); await openBook(p); }, "phones"],
  "retire-card-older": ["adult-waiting", "adult", async (p) => { await waitCard(p); await later(p); await openBook(p); await scrollToRetire(p); await p.locator(".panel button.retire-btn:not(.gift-pass)").first().click({ timeout: 5000 }); await p.waitForTimeout(300); await scrollToRetire(p); }, "phones"],
  "book-pass-on": ["adult-waiting", "adult", async (p) => { await waitCard(p); await later(p); await openBook(p); await p.locator(".panel .gift-pass").click({ timeout: 5000 }); await waitCard(p); }, "phones"],
  "book-lives": ["lives", "adult", async (p) => { await waitCard(p); await later(p); await openBook(p); await scrollToEnd(p); }, "phones"],
};

let browser;
let failed = 0;
try {
  browser = await chromium.launch();
  for (const [name, [scenario, mode, run, sizes]] of Object.entries(STATES)) {
    for (const size of sizes === "all" ? [...PHONES, ...SIDEWAYS] : PHONES) {
      let session;
      try {
        session = await open(browser, scenario, mode, size);
        await run(session.page);
        await session.page.screenshot({ path: join(SHEETS, `${size[0]}x${size[1]}-${name}.png`) });
      } catch (e) {
        failed++;
        console.log(`ERROR ${name} ${size.join("x")} ${String(e?.message ?? e).split("\n")[0]}`);
      } finally {
        await session?.context.close();
      }
    }
  }
} finally {
  await browser?.close();
}
console.log(failed === 0 ? `wrote ${readdirSync(SHEETS).length} screenshots to ${SHEETS}` : `${failed} state(s) could not be reached`);
process.exit(failed === 0 ? 0 : 2);
