// The contact sheet of the secret adults in the game itself (A5, docs/adult-a5-plan.md section 8). It has NO assertions: it takes pictures, and I look at them before any check is written.
//   - the room picture of each secret plain, in two gift colours, in gold and under the Stone Crown (look-<secret>-<variant>.png);
//   - the Book's Secret page in Adult Mode (nothing known, the parent raised, raised) and in Kid Mode (book-<scenario>-<mode>.png);
//   - the Growth Forecast of a Sporeling with no shell, one field, both fields and more than the cells it needs, and of a young that is not the fourth one (forecast-<scenario>.png);
//   - a Sporeling growing up into Mossmantle: 7 frames (grow-0.png to grow-6.png), at the fake clock's T, T + 2 and T + 4 minutes, then 0.4, 0.8, 1.2 and 2.4 seconds later in real time.
// Run: node secret-sheet.mjs --base http://127.0.0.1:4179 [--out DIR]   (the saves come from gen-saves-secret.sh; run-secret.sh --sheet does both and the montage)
import { readFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const require = createRequire(process.env.PLAYWRIGHT_FROM ?? join(homedir(), "homelab-dashboard", "package.json"));
const { chromium } = require("playwright");

const OUT = process.env.VERIFY_OUT ?? join(tmpdir(), "broodkeep-verify");
const SAVES = join(OUT, "saves");
const T = 1795359600000; // game time 2026-11-22T15:00:00Z (frozen)
const SECRETS = ["mossmantle", "pearlbell", "dawnquill"];
const VARIANTS = ["plain", "yellow", "teal", "gold", "hat"];
const READY = 'button[aria-label^="Creature Book"]';

function arg(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : fallback;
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

async function openGame(browser, base, scenario, mode, size) {
  const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: size[2], locale: "en-US", timezoneId: "UTC", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.clock.install({ time: T });
  await page.clock.setFixedTime(T);
  const stub = `${base}/seed`;
  await page.route(stub, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>seed</title>" }));
  await page.goto(stub);
  await page.evaluate(seedSave, JSON.parse(readFileSync(join(SAVES, `secret-${scenario}-${mode}.json`), "utf8")));
  await page.goto(`${base}/`);
  await page.waitForSelector(READY, { timeout: 20000 });
  await page.waitForTimeout(700);
  return { page, context };
}

async function main() {
  const base = arg("base", "").replace(/\/$/, "");
  if (!base) throw new Error("--base <url> is required");
  const out = arg("out", join(OUT, "sheet"));
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const phone = [360, 640, 2];
  try {
    for (const id of SECRETS) {
      for (const variant of VARIANTS) {
        const { page, context } = await openGame(browser, base, `look-${id}-${variant}`, "adult", phone);
        await page.locator("canvas.room").screenshot({ path: join(out, `look-${id}-${variant}.png`) });
        await context.close();
      }
    }
    for (const mode of ["adult", "kid"]) {
      for (const scenario of ["book-none", "book-parent", "book-raised"]) {
        const { page, context } = await openGame(browser, base, scenario, mode, phone);
        await page.locator(READY).first().click();
        const dialog = page.locator('section.panel[role="dialog"][aria-label="Creature Book"]');
        await dialog.waitFor({ state: "visible" });
        const secretPage = dialog.locator("section.book-page", { has: page.locator("h3", { hasText: /^Secret$/ }) });
        await secretPage.scrollIntoViewIfNeeded();
        if (mode === "adult") await secretPage.locator("button.book-cell-btn").first().click(); // opens the first secret's card (Mossmantle's)
        await page.waitForTimeout(400);
        await page.screenshot({ path: join(out, `${scenario}-${mode}.png`) }); // (the scenario names start with "book-")
        await context.close();
      }
    }
    for (const scenario of ["odd-none", "odd-one", "odd-both", "odd-over", "plain-young"]) {
      const { page, context } = await openGame(browser, base, scenario, "adult", phone);
      await page.locator('button[aria-label^="Growth Forecast"]').click();
      const dialog = page.locator('section.panel[role="dialog"][aria-label="Growth Forecast"]');
      await dialog.waitFor({ state: "visible" });
      await dialog.locator("li.fc-row").last().scrollIntoViewIfNeeded(); // the shell rows are the last ones of the list
      await page.waitForTimeout(400);
      await page.screenshot({ path: join(out, `forecast-${scenario}.png`) });
      await context.close();
    }
    const { page, context } = await openGame(browser, base, "grow-secret", "adult", phone);
    // The game clock is fixed at T; it moves only when set (the one-second tick then catches the game up). The stage ends 3 minutes after T. Frames: T, T + 2 minutes, then T + 4 minutes
    // (the stage is over, the creature has grown up and the scene plays) at 0, 0.4, 0.8, 1.2 and 2.4 seconds.
    const frame = (n) => page.screenshot({ path: join(out, `grow-${n}.png`) });
    await frame(0);
    await page.clock.setFixedTime(T + 2 * 60_000);
    await page.clock.runFor(1000);
    await page.waitForTimeout(150);
    await frame(1);
    await page.clock.setFixedTime(T + 4 * 60_000);
    await page.clock.runFor(1000);
    let n = 2;
    for (const wait of [0, 400, 400, 400, 1200]) {
      await page.waitForTimeout(wait);
      await frame(n++);
    }
    await context.close();
  } finally {
    await browser.close().catch(() => {});
  }
  console.log(`pictures in ${out}`);
}

main().then(
  () => {
    process.exitCode = 0;
  },
  (err) => {
    console.error(`script error: ${err && err.stack ? err.stack : err}`);
    process.exitCode = 2;
  },
);
