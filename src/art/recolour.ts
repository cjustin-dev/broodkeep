// The colour gift (docs/adult-a4-plan.md section 18): a creature wears the colour of the life that gave it. The body colours of its drawing swap their hue for the gift's and keep
// their brightness, so it stays shaded and readable; the face's own letters keep their colours. The swap is made on the palette, where the picture is made, so a hat (merged after)
// keeps its own colours and the canvas tints (sick, dead, the flashes) go on top of it.

import { forms } from "../data/forms";
import { tuning } from "../data/tuning";
import type { Creature } from "../game/state";

// The eight letters every form's palette starts with: the face engine's own (eyes, lids, brows, mouth, tooth, blush, tear) and the adult outline. They never swap.
export const FACE_LETTERS = "IWKAMTPU";

type Rgb = [number, number, number];
type Hsv = [number, number, number]; // hue 0 to 1, saturation 0 to 1, value 0 to 1

const toRgb = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const toHex = (c: Rgb): string => `#${c.map((x) => x.toString(16).padStart(2, "0")).join("")}`;

function rgbToHsv([r, g, b]: Rgb): Hsv {
  const rr = r / 255;
  const gg = g / 255;
  const bb = b / 255;
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === rr) h = (((gg - bb) / d) % 6) / 6;
    else if (max === gg) h = ((bb - rr) / d + 2) / 6;
    else h = ((rr - gg) / d + 4) / 6;
    if (h < 0) h += 1;
  }
  return [h, max === 0 ? 0 : d / max, max];
}

function hsvToRgb([h, s, v]: Hsv): Rgb {
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  const [r, g, b] = ([[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]] as Rgb[])[i % 6] as Rgb;
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

// A palette with every body letter swapped to the hue of `colour`. Its saturation moves `tuning.legacy.recolour` of the way from its own to the colour's, its brightness stays.
export function recolourPalette(palette: Record<string, string>, colour: string): Record<string, string> {
  const [hue, sat] = rgbToHsv(toRgb(colour));
  const k = tuning.legacy.recolour;
  const out: Record<string, string> = {};
  for (const [letter, hex] of Object.entries(palette)) {
    if (FACE_LETTERS.includes(letter)) {
      out[letter] = hex;
      continue;
    }
    const [, s, v] = rgbToHsv(toRgb(hex));
    out[letter] = toHex(hsvToRgb([hue, s * (1 - k) + sat * k, v]));
  }
  return out;
}

const colours = new Map<string, string | null>();

// The colour with the most pixels; a tie goes to the smaller hex string; null when there are none.
export function mostCommon(count: ReadonlyMap<string, number>): string | null {
  let found: string | null = null;
  for (const [hex, n] of count) {
    const best = found === null ? -1 : (count.get(found) as number);
    if (n > best || (n === best && hex < (found as string))) found = hex;
  }
  return found;
}

// "Its colour": the most common colour INSIDE the first drawing (a pixel with no see-through neighbour, so the outline does not count), face letters left out; a tie goes to the
// smaller hex string. Null for a form this version does not know.
export function formColour(formId: string): string | null {
  if (colours.has(formId)) return colours.get(formId) as string | null;
  const form = Object.prototype.hasOwnProperty.call(forms, formId) ? forms[formId] : undefined;
  let found: string | null = null;
  if (form) {
    const count = new Map<string, number>();
    form.idle.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const letter = row[x] as string;
        const hex = form.palette[letter];
        if (letter === "." || FACE_LETTERS.includes(letter) || !hex) continue;
        const open = [form.idle[y - 1]?.[x], form.idle[y + 1]?.[x], row[x - 1], row[x + 1]].some((n) => n === undefined || n === ".");
        if (!open) count.set(hex, (count.get(hex) ?? 0) + 1);
      }
    });
    found = mostCommon(count);
  }
  colours.set(formId, found);
  return found;
}

// The colour a creature wears, or null: its gift is the colour (gold for a perfect life), and the form it came from is one this version knows.
export function legacyColour(c: Pick<Creature, "legacy"> | null | undefined): string | null {
  const legacy = c?.legacy;
  if (legacy?.kind !== "tint") return null;
  return legacy.perfect === true ? tuning.legacy.gold : formColour(legacy.from);
}

// The part of a cache key that tells a recoloured picture from a plain one (empty for none). Every cache of a creature's picture appends it.
export const colourKey = (colour: string | null): string => (colour ? `:rc${colour}` : "");
