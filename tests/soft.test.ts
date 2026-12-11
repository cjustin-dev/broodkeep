// Soft Mode, the switch and the faces (docs/soften-plan.md section 4, cases 1, 2 and 7 to 13; case 6, the Python hashes, is in face.test.ts). The expected values here are
// literals, or worked out from the pattern file and the palettes by code that does not call stampFace or faceSprite.
import { describe, expect, it } from "vitest";
import { faceSprite, stampFace } from "../src/art/face";
import type { Look } from "../src/art/face";
import patterns from "../src/data/face-patterns.json";
import { forms } from "../src/data/forms";
import { softLooks } from "../src/data/soft";
import { isSoft } from "../src/game/soft";
import { migrateSave, newSave } from "../src/game/state";
import type { Form } from "../src/game/types";

const all = Object.values(forms);
const LOOKS: Look[] = ["open", "half", "closed", "up", "happy", "yawn", "sad"];
const OTHER_LOOKS: Look[] = ["half", "closed", "happy", "yawn", "sad"]; // the looks soft mode leaves on the style's own pattern
const styleOf = (stage: string): "kid" | "young" | "adult" => (stage === "baby" ? "kid" : (stage as "kid" | "young" | "adult"));
const styles = patterns.styles as unknown as Record<string, { eye: { w: number; h: number }; mouths: Record<string, { dy?: number; rows: string[] }>; looks: Record<string, { mouth: string }> }>;
const grown = all.filter((form) => form.stage === "young" || form.stage === "adult");
const hasOwnMouths = (form: Form): boolean => Object.keys(form.face.mouths ?? {}).length > 0;
const bodies = (form: Form): string[][] => [form.idle, form.idle2];

// The rows two stamped pictures of one body differ in.
const diffRows = (a: string[], b: string[]): number[] => a.flatMap((row, y) => (row === b[y] ? [] : [y]));
// The rows a mouth pattern covers on a form (its own, or the style's).
const mouthBand = (top: number, piece: { dy?: number; rows: string[] }): number[] => piece.rows.map((_, i) => top + (piece.dy ?? 0) + i);

// A colour's hue, saturation and brightness, worked out here (not by the game's recolour code).
function hsv(hex: string): { h: number; s: number; v: number } {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d > 0) h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h / 6, s: max === 0 ? 0 : d / max, v: max };
}
const redOrBright = (hex: string): boolean => {
  const { h, s, v } = hsv(hex);
  return (h < 0.08 || h > 0.93) && s > 0.45 && v >= 0.6;
};

describe("the switch (cases 1 and 2)", () => {
  it.each([false, undefined, "true", 1, "yes", {}, null, 0, "", "1"])("%j is off, like Adult Mode's setting", (value) => {
    const save = newSave(0, 1);
    (save.settings as { softMode?: unknown }).softMode = value;
    expect(isSoft(save)).toBe(false);
  });

  it("only true turns it on, and a new save has it off", () => {
    const save = newSave(0, 1);
    expect(isSoft(save)).toBe(false);
    expect("softMode" in save.settings).toBe(false);
    save.settings.softMode = true;
    expect(isSoft(save)).toBe(true);
  });

  it("a save round trip keeps softMode: true and does not add one to a save without it", () => {
    const on = newSave(0, 1);
    on.settings.softMode = true;
    expect(migrateSave(JSON.parse(JSON.stringify(on)))?.settings.softMode).toBe(true);
    const off = newSave(0, 1);
    const back = migrateSave(JSON.parse(JSON.stringify(off)));
    expect(back).not.toBeNull();
    expect("softMode" in back!.settings).toBe(false);
  });
});

describe("the soft face (cases 7 to 10)", () => {
  it("a baby or kid is the same soft and normal, in every look and both drawings (none has its own mouths)", () => {
    const small = all.filter((form) => form.stage === "baby" || form.stage === "kid");
    expect(small.length).toBeGreaterThan(0);
    for (const form of small) {
      expect(hasOwnMouths(form), `${form.id} has own mouths`).toBe(false);
      for (const body of bodies(form)) {
        for (const look of LOOKS) {
          expect(stampFace(body, form.stage, form.face, look, true).rows, `${form.id} ${look}`).toEqual(stampFace(body, form.stage, form.face, look, false).rows);
        }
      }
    }
  });

  it("a young or adult without its own mouths changes only in open and up, in the brow rows and the mouth rows", () => {
    const plain = grown.filter((form) => !hasOwnMouths(form));
    expect(plain.length).toBeGreaterThan(30);
    for (const form of plain) {
      const style = styles[styleOf(form.stage)]!;
      for (const body of bodies(form)) {
        for (const look of OTHER_LOOKS) {
          expect(stampFace(body, form.stage, form.face, look, true).rows, `${form.id} ${look}`).toEqual(stampFace(body, form.stage, form.face, look, false).rows);
        }
        for (const look of ["open", "up"] as const) {
          const soft = stampFace(body, form.stage, form.face, look, true).rows;
          const normal = stampFace(body, form.stage, form.face, look, false).rows;
          const y = form.face.y;
          const allowed = new Set([y - 2, y - 1, y, ...mouthBand(form.face.mouth!, style.mouths.neutral!)]);
          const changed = diffRows(soft, normal);
          expect(changed.length, `${form.id} ${look} changes`).toBeGreaterThan(0);
          expect(changed.filter((row) => !allowed.has(row)), `${form.id} ${look} rows changed outside the brows and mouth`).toEqual([]);
          expect(soft.slice(y - 2, y), `${form.id} ${look}: no brow pixels (the two rows above the eyes are the body's own)`).toEqual(body.slice(y - 2, y));
        }
      }
    }
  });

  it("a form with its own mouths: the looks that did not use one are unchanged; the ones that did differ only in the mouth rows", () => {
    const own = grown.filter(hasOwnMouths);
    expect(own.map((form) => form.id).sort()).toEqual(["ashwing", "chirplet", "dimwick", "downwren", "gildcrest", "hearthwing", "hollowbloom", "murkfang", "peckjack", "slumpfinch", "sootsnarl"]);
    for (const form of own) {
      const style = styles[styleOf(form.stage)]!;
      for (const body of bodies(form)) {
        for (const look of OTHER_LOOKS) {
          const name = style.looks[look]!.mouth;
          const custom = form.face.mouths![name];
          const soft = stampFace(body, form.stage, form.face, look, true).rows;
          const normal = stampFace(body, form.stage, form.face, look, false).rows;
          if (!custom) {
            expect(soft, `${form.id} ${look} has no own mouth`).toEqual(normal);
            continue;
          }
          const band = new Set([...mouthBand(form.face.mouth!, custom), ...mouthBand(form.face.mouth!, style.mouths[name]!)]);
          const changed = diffRows(soft, normal);
          expect(changed.length, `${form.id} ${look} uses its own mouth, so soft differs`).toBeGreaterThan(0);
          expect(changed.filter((row) => !band.has(row)), `${form.id} ${look} changed outside the mouth rows`).toEqual([]);
        }
      }
    }
  });

  it("the two mouthless forms stay mouthless soft (no M pixel in any look)", () => {
    const mouthless = all.filter((form) => form.face.mouth === null);
    expect(mouthless.map((form) => form.id).sort()).toHaveLength(2);
    for (const form of mouthless) {
      for (const body of bodies(form)) {
        for (const look of LOOKS) {
          expect(stampFace(body, form.stage, form.face, look, true).rows.join("").includes("M"), `${form.id} ${look}`).toBe(false);
        }
      }
    }
  });

  it("the soft mouth is the 6 wide kid smile, in the middle of a 36 or 48 wide picture, for every young and adult form", () => {
    expect([...new Set(all.map((form) => form.idle[0]!.length))].sort((a, b) => a - b)).toEqual([20, 24, 36, 48]);
    for (const form of grown) {
      if (form.face.mouth === null) continue;
      for (const body of bodies(form)) {
        for (const look of ["open", "up"] as const) {
          const rows = stampFace(body, form.stage, form.face, look, true).rows;
          const w = body[0]!.length;
          const left = (w - 6) / 2; // 15 on 36, 21 on 48
          const top = rows[form.face.mouth]!;
          const below = rows[form.face.mouth + 1]!;
          expect([top[left], top[left + 5]], `${form.id} ${look} top row of the mouth`).toEqual(["M", "M"]);
          expect([below[left + 1], below[left + 2], below[left + 3], below[left + 4]], `${form.id} ${look} bottom row of the mouth`).toEqual(["M", "M", "M", "M"]);
        }
      }
    }
  });

  it("every look of every form stamps soft without throwing, on both drawings", () => {
    for (const form of all) for (const body of bodies(form)) for (const look of LOOKS) expect(() => stampFace(body, form.stage, form.face, look, true)).not.toThrow();
  });
});

describe("the soft eye (case 11)", () => {
  const SIX = ["ashwing", "scorchlet", "smogrump", "sootsnarl", "spinewad", "spitewing"];

  it("the red or orange irises, found here by hue, are the six the plan lists", () => {
    const found = all.filter((form) => redOrBright(form.palette.I!)).map((form) => form.id);
    expect(found.sort()).toEqual(SIX);
  });

  it("each of the six has a soft iris that is not red or orange; nobody else has a soft look", () => {
    expect(Object.keys(softLooks).sort()).toEqual(SIX);
    for (const form of all) {
      if (!SIX.includes(form.id)) {
        expect(form.softLook, form.id).toBeNull();
        continue;
      }
      const soft = form.softLook!;
      expect(Object.keys(soft.palette), `${form.id} changes only the iris`).toEqual(["I"]);
      expect(soft.palette.I).toMatch(/^#[0-9a-f]{6}$/);
      expect(redOrBright(soft.palette.I!), `${form.id} soft iris`).toBe(false);
      expect(soft.palette.I, `${form.id} soft iris differs from the pupil`).not.toBe(form.palette.K);
      expect(soft.palette.I, `${form.id} soft iris differs from the gloss`).not.toBe(form.palette.W);
      expect(soft.palette.I, `${form.id} soft iris differs from the old one`).not.toBe(form.palette.I);
    }
  });

  it("the soft picture's palette differs from the normal one only at the iris letter, and only for those six", () => {
    for (const form of all) {
      const normal = faceSprite(form, "open", 0, null, null, false).palette;
      const soft = faceSprite(form, "open", 0, null, null, true).palette;
      const changed = Object.keys({ ...normal, ...soft }).filter((letter) => normal[letter] !== soft[letter]);
      expect(changed, form.id).toEqual(SIX.includes(form.id) ? ["I"] : []);
    }
  });
});

describe("soft with a colour and with a hat (case 12)", () => {
  const COLOUR = "#3a8fd8";
  const adultSix = forms.ashwing!;

  it("a recoloured soft picture has the normal recolour's body colours and the soft iris", () => {
    const normal = faceSprite(adultSix, "open", 0, null, COLOUR, false).palette;
    const soft = faceSprite(adultSix, "open", 0, null, COLOUR, true).palette;
    expect(Object.keys(soft).filter((letter) => soft[letter] !== normal[letter])).toEqual(["I"]);
    expect(soft.I).toBe(softLooks.ashwing!.palette.I);
    expect(normal.I).toBe(adultSix.palette.I); // the colour swap leaves the iris alone
  });

  it.each([0, 1] as const)("a hatted soft picture, frame %i, is the hatless soft picture with the hat on it (the soft face, no brows)", (frame) => {
    for (const form of [forms.ashwing!, forms.murkfang!, forms.spinewad!]) {
      const hatless = faceSprite(form, "open", frame, null, null, true).rows;
      const hatted = faceSprite(form, "open", frame, "hat-crown", null, true).rows;
      const hatlessNormal = faceSprite(form, "open", frame, null, null, false).rows;
      const hattedNormal = faceSprite(form, "open", frame, "hat-crown", null, false).rows;
      // the hat covers the same cells with and without soft...
      const hatCells = (a: string[], b: string[]): string[] => a.flatMap((row, y) => [...row].flatMap((c, x) => (c === b[y]![x] ? [] : [`${x},${y}`])));
      expect(hatCells(hatted, hatless), form.id).toEqual(hatCells(hattedNormal, hatlessNormal));
      expect(hatCells(hatted, hatless).length, form.id).toBeGreaterThan(0);
      // ...and everywhere else the hatted picture is the soft face, not the normal one
      const outside = (a: string[], b: string[], cover: string[]): string[] => a.flatMap((row, y) => [...row].flatMap((c, x) => (cover.includes(`${x},${y}`) || c === b[y]![x] ? [] : [`${x},${y}`])));
      const cover = hatCells(hatted, hatless);
      expect(outside(hatted, hatless, cover), `${form.id} hatted soft differs from the hatless soft face`).toEqual([]);
      expect(hatted, `${form.id} soft is not the normal face`).not.toEqual(hattedNormal);
    }
  });
});

describe("the soft cache (case 13)", () => {
  it("soft and normal are separate entries, the same call gives the same picture, and flipping back gives each again", () => {
    const form = forms.murkfang!;
    const a = faceSprite(form, "open", 0, null, null, false);
    const b = faceSprite(form, "open", 0, null, null, true);
    expect(b).not.toBe(a);
    expect(b.rows).not.toEqual(a.rows);
    expect(faceSprite(form, "open", 0, null, null, true)).toBe(b);
    expect(faceSprite(form, "open", 0, null, null, false)).toBe(a);
    expect(faceSprite(form, "open", 0, null, null)).toBe(a); // the default is not soft
    const hatA = faceSprite(form, "open", 0, "hat-knit", null, false);
    const hatB = faceSprite(form, "open", 0, "hat-knit", null, true);
    expect(hatB).not.toBe(hatA);
    expect(faceSprite(form, "open", 0, "hat-knit", null, true)).toBe(hatB);
  });
});
