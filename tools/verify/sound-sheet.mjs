// The sound pass's contact sheet (docs/adult-sound-plan.md section 8): every cue played by clicking the built game's own dev list, with Web Audio replaced by one offline buffer (sound-probe.js,
// "render" mode: each cue gets its own 6 second slot), then measured and drawn: a waveform and a spectrogram per cue, with the length, the peak, the first and last sound and the largest
// step between two samples printed under it. This makes pictures and numbers and asserts nothing: it is the first look, before sound-browser.mjs. It cannot say how a cue sounds.
//
// Run: node sound-sheet.mjs --base http://127.0.0.1:4190 --out <dir>      Writes <dir>/sheet-cues.png (the 42 cues of a young creature: the first slice's 19 and the second's 23), <dir>/sheet-voices.png (the voiced cues at
// each stage), <dir>/sheet.json (every number) and prints one line per rendered cue. Exit 0 when everything rendered, 2 when the script broke.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cuesHeard, cueButton, loadChromium, openDev, openGame } from "./sound-lib.mjs";
import { CUE_IDS, MAX_SECONDS, SAMPLE_RATE, STAGES, VOICED, describe, stepBound } from "./sound-expect.mjs";

const SLOT = 6; // seconds each cue gets in the long render (the lullaby is 4.5)

// Plays `ids` one by one at `stage` (the dev list's own buttons, real clicks), renders, and measures. Returns one record per cue.
async function renderStage(browser, base, stage, ids) {
  const track = [];
  const g = await openGame({ browser, base, w: 390, h: 844, dpr: 1 }, `stage-${stage}`, "adult", track, { sound: "render", renderSeconds: ids.length * SLOT + SLOT }); // one slot a cue, and one over
  try {
    await openDev(g);
    for (let k = 0; k < ids.length; k++) {
      await g.page.evaluate((slot) => (window.__renderClock = slot), k * SLOT);
      await cueButton(g.page, ids[k]).click({ timeout: 5000 });
      await g.page.waitForTimeout(60);
    }
    const heard = await cuesHeard(g);
    if (heard.length !== ids.length) throw new Error(`${stage}: ${ids.length} cues were clicked and ${heard.length} played (a click that makes no sound is a cue the engine dropped)`);
    const measured = await g.page.evaluate(([slot, draws]) => window.__soundRender(slot, draws), [SLOT, ids.map((id) => MAX_SECONDS[id])]);
    if (g.errors.length > 0) throw new Error(`the page reported errors: ${g.errors.slice(0, 3).join(" | ")}`);
    return ids.map((id, k) => {
      const notes = heard[k].map((n) => ({ ...n, start: n.start - k * SLOT, end: n.end - k * SLOT, stop: n.stop - k * SLOT })); // seconds from the slot's own start
      return { id, stage, notes, bound: stepBound(notes, measured[k].peak, SAMPLE_RATE), maxSeconds: MAX_SECONDS[id], ...measured[k] };
    });
  } finally {
    for (const t of track) await t.context.close().catch(() => {});
  }
}

// Runs in the sheet page: one tile per cue, and the sheet is the whole page.
function drawSheet({ tiles, columns }) {
  document.body.style.cssText = "margin:0;background:#1d1d1d;color:#ddd;font:12px/1.35 monospace";
  const grid = document.createElement("div");
  grid.style.cssText = `display:grid;grid-template-columns:repeat(${columns},424px);gap:8px;padding:8px`;
  document.body.append(grid);
  const W = 408;
  const heat = (v) => [Math.min(255, v * 2), Math.max(0, v * 2 - 255), v < 128 ? v * 2 : Math.max(0, 255 - (v - 128) * 2)];
  for (const t of tiles) {
    const cell = document.createElement("div");
    cell.style.cssText = "background:#111;padding:8px;box-sizing:border-box;width:424px";
    const text = (s, color) => {
      const d = document.createElement("div");
      d.textContent = s;
      if (color) d.style.color = color;
      cell.append(d);
    };
    text(`${t.id} (${t.stage})`, "#fff");
    const cv = document.createElement("canvas");
    cv.width = W;
    cv.height = 150;
    cell.append(cv);
    const c = cv.getContext("2d");
    c.fillStyle = "#000";
    c.fillRect(0, 0, W, 150);
    // the waveform: full scale is plus and minus 0.5, so a loud cue fills it and a quiet one is visible
    c.fillStyle = "#4da3ff";
    t.env.forEach(([lo, hi], i) => {
      const x = (i / t.env.length) * W;
      const y0 = 30 - Math.min(0.5, hi) * 60;
      const y1 = 30 - Math.max(-0.5, lo) * 60;
      c.fillRect(x, y0, Math.max(1, W / t.env.length), Math.max(1, y1 - y0));
    });
    c.strokeStyle = "#333";
    c.beginPath();
    c.moveTo(0, 30);
    c.lineTo(W, 30);
    c.stroke();
    // the spectrogram: time to the right, pitch up (0 to about 5.5 kHz), brighter is louder (-90 to 0 dB)
    const off = document.createElement("canvas");
    off.width = Math.max(1, t.spec.length);
    off.height = 64;
    const oc = off.getContext("2d");
    const img = oc.createImageData(off.width, 64);
    t.spec.forEach((col, x) => col.forEach((v, r) => {
      const [R, G, B] = heat(v);
      const p = (r * off.width + x) * 4;
      img.data.set([R, G, B, 255], p);
    }));
    oc.putImageData(img, 0, 0);
    c.save();
    c.imageSmoothingEnabled = false;
    c.translate(0, 148);
    c.scale(1, -1);
    c.drawImage(off, 0, 0, (off.width / (t.draw * 100)) * W, 80);
    c.restore();
    // the measured end of the sound (red) and a mark each half second
    c.strokeStyle = "#f55";
    c.beginPath();
    c.moveTo((t.length / t.draw) * W, 0);
    c.lineTo((t.length / t.draw) * W, 150);
    c.stroke();
    c.fillStyle = "#777";
    for (let s = 0.5; s < t.draw; s += 0.5) c.fillRect((s / t.draw) * W, 62, 1, 4);
    text(`length ${t.length.toFixed(2)} s of at most ${t.maxSeconds}   peak ${t.peak.toFixed(3)}   clipped ${t.clipped}`);
    text(`first ${t.first ? t.first.v.toExponential(1) : "-"}   last ${t.last ? t.last.v.toExponential(1) : "-"}   step ${t.maxStep.toFixed(4)} of at most ${t.bound.toFixed(4)}`);
    text(t.words, "#9c9");
    grid.append(cell);
  }
}

async function sheet(browser, tiles, columns, file) {
  const page = await browser.newPage({ viewport: { width: columns * 432 + 16, height: 600 } });
  try {
    await page.setContent("<!doctype html><title>cues</title>");
    await page.evaluate(drawSheet, { tiles: tiles.map((t) => ({ ...t, draw: t.maxSeconds, words: describe(t.notes) })), columns });
    await page.screenshot({ path: file, fullPage: true });
  } finally {
    await page.close();
  }
}

async function main() {
  const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
  if (!args.base || !args.out) throw new Error("--base <url> and --out <dir> are required");
  const base = args.base.replace(/\/$/, "");
  mkdirSync(args.out, { recursive: true });
  const browser = await loadChromium().launch({ headless: true });
  try {
    const young = await renderStage(browser, base, "young", CUE_IDS);
    const voiced = Object.keys(VOICED);
    const others = [];
    for (const stage of STAGES.filter((s) => s !== "young")) others.push(...(await renderStage(browser, base, stage, voiced)));
    const all = [...young, ...others];
    for (const r of all) {
      console.log(
        `${r.stage.padEnd(5)} ${r.id.padEnd(12)} length ${r.length.toFixed(3)} (max ${r.maxSeconds})  peak ${r.peak.toFixed(3)}  first ${r.first ? r.first.v.toExponential(1) : "-"} at ${r.first ? r.first.t.toFixed(3) : "-"}  last ${r.last ? r.last.v.toExponential(1) : "-"} at ${r.last ? r.last.t.toFixed(3) : "-"}  step ${r.maxStep.toFixed(4)} (bound ${r.bound.toFixed(4)})  clipped ${r.clipped}  ${describe(r.notes)}`,
      );
    }
    writeFileSync(join(args.out, "sheet.json"), JSON.stringify(all.map(({ env, spec, ...rest }) => rest), null, 1));
    await sheet(browser, young, 4, join(args.out, "sheet-cues.png"));
    const byId = (id) => STAGES.map((stage) => (stage === "young" ? young : others).find((r) => r.id === id && r.stage === stage));
    await sheet(browser, voiced.flatMap(byId), 4, join(args.out, "sheet-voices.png"));
    console.log(`wrote ${join(args.out, "sheet-cues.png")}, sheet-voices.png and sheet.json`);
    return 0;
  } finally {
    await browser.close().catch(() => {});
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    console.error(`script error: ${err && err.stack ? err.stack : err}`);
    process.exitCode = 2;
  },
);
