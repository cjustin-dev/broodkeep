// The colour gift's picture side (art/recolour.ts, faceSprite's recolour argument in art/face.ts): the palette swap, "its colour", and the picture caches. Expected colours are literals
// worked out with Python's colorsys, not by this code. The screen side (the room, the card) is checked in a browser.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { forms } from "../src/data/forms";
import { tuning } from "../src/data/tuning";
import { faceSprite } from "../src/art/face";
import { FACE_LETTERS, colourKey, formColour, legacyColour, mostCommon, recolourPalette } from "../src/art/recolour";

const palette = {
  I: "#2b2255",
  W: "#ffffff",
  K: "#1a1020",
  A: "#2b2255",
  M: "#a83a58",
  T: "#fff4e8",
  P: "#e8607a",
  U: "#8fd8ff",
  B: "#f4b6c8",
  D: "#d98aa5",
  O: "#8a3a5c",
  g: "#808080",
  x: "#000000",
  w: "#ffffff",
  c: "#c8d0e0",
};
const body = ["B", "D", "O", "g", "x", "w", "c"];

describe("recolourPalette", () => {
  it("the swap strength is 0.6", () => {
    expect(tuning.legacy.recolour).toBe(0.6);
    expect(tuning.legacy.gold).toBe("#f2c14e");
  });

  it("gives every body letter the hue of a blue colour and moves its saturation 0.6 of the way, keeping its brightness", () => {
    const out = recolourPalette(palette, "#2f5f78");
    expect(out.B).toBe("#82cdf4");
    expect(out.D).toBe("#6ab3d9");
    expect(out.O).toBe("#386e8a");
    expect(out.g).toBe("#517080"); // a grey takes on the colour
    expect(out.x).toBe("#000000"); // black has no brightness to colour
    expect(out.w).toBe("#a2dfff");
    expect(out.c).toBe("#85c1e0");
  });

  it("the same palette in gold", () => {
    const out = recolourPalette(palette, tuning.legacy.gold);
    expect(out.B).toBe("#f4cf78");
    expect(out.D).toBe("#d9b561");
    expect(out.O).toBe("#8a7032");
    expect(out.g).toBe("#80704c");
    expect(out.w).toBe("#ffe097");
  });

  it("the eight face letters keep their colours, the others all change (but black)", () => {
    expect(FACE_LETTERS).toBe("IWKAMTPU");
    const out = recolourPalette(palette, "#2f5f78");
    for (const letter of FACE_LETTERS) expect(out[letter], letter).toBe(palette[letter as keyof typeof palette]);
    for (const letter of body.filter((l) => l !== "x")) expect(out[letter], letter).not.toBe(palette[letter as keyof typeof palette]);
  });

  it("every body colour keeps its brightness (the largest channel) and gains the hue (the swap is on the palette, so nothing is added or removed)", () => {
    const out = recolourPalette(palette, "#2f5f78");
    expect(Object.keys(out)).toEqual(Object.keys(palette));
    for (const letter of body) {
      const before = Math.max(...[1, 3, 5].map((i) => parseInt(palette[letter as keyof typeof palette].slice(i, i + 2), 16)));
      const after = Math.max(...[1, 3, 5].map((i) => parseInt((out[letter] as string).slice(i, i + 2), 16)));
      expect(after, letter).toBe(before);
    }
  });

  it("does not change the palette it is given", () => {
    const copy = { ...palette };
    recolourPalette(palette, "#2f5f78");
    expect(palette).toEqual(copy);
  });
});

describe("formColour: its colour", () => {
  it("is the most common colour inside the first drawing, the outline and the face letters left out (three forms, worked out from the drawings on 2026-11-28)", () => {
    expect(formColour("pebblin")).toBe("#d9bb92");
    expect(formColour("honeyfuzz")).toBe("#f0b838");
    expect(formColour("murkfang")).toBe("#2f5f78");
  });

  // Counted from `form.idle` on 2026-11-28 with the rule, and again with each wrong rule: only these forms come out different (the three above come out the same under every wrong rule, so they pin nothing about them).
  it("each of the three rules is pinned by a form that a wrong rule would colour differently (outline, face letters, second drawing)", () => {
    expect(formColour("drizzle")).toBe("#8fd6dc"); // counting the outline gives #2f6a7c
    expect(formColour("cinderling")).toBe("#a99bd0"); // counting the outline gives #3a2c58
    expect(formColour("gravelhorn")).toBe("#7d6652"); // counting the face letters gives #1a1018 (the outline K)
    expect(formColour("scorchlet")).toBe("#7a6e98"); // counting the face letters gives #140f1c
    expect(formColour("sootsnarl")).toBe("#7a3434"); // reading the second drawing gives #5a4c58
  });

  it("every form has one, and it is a hex colour of its own palette", () => {
    for (const form of Object.values(forms)) {
      const colour = formColour(form.id);
      expect(colour, form.id).not.toBeNull();
      expect(Object.values(form.palette), form.id).toContain(colour);
    }
  });

  it("a form this version does not know (or an inherited name) has none", () => {
    expect(formColour("nothing-like-it")).toBeNull();
    expect(formColour("constructor")).toBeNull();
    expect(formColour("toString")).toBeNull();
  });

  it("a tie goes to the smaller hex string, whatever the order they were counted in; nothing counted gives none", () => {
    expect(mostCommon(new Map([["#bbbbbb", 4], ["#aaaaaa", 4], ["#cccccc", 3]]))).toBe("#aaaaaa");
    expect(mostCommon(new Map([["#aaaaaa", 4], ["#bbbbbb", 4]]))).toBe("#aaaaaa");
    expect(mostCommon(new Map([["#aaaaaa", 4], ["#bbbbbb", 5]]))).toBe("#bbbbbb");
    expect(mostCommon(new Map())).toBeNull();
  });
});

describe("legacyColour: the colour a creature wears", () => {
  it("its form's colour for the colour gift, gold for a perfect life's, none for the other gifts and for no gift", () => {
    expect(legacyColour({ legacy: { kind: "tint", from: "murkfang" } })).toBe("#2f5f78");
    expect(legacyColour({ legacy: { kind: "tint", from: "murkfang", perfect: true } })).toBe("#f2c14e");
    expect(legacyColour({ legacy: { kind: "stat", from: "murkfang", stat: "str" } })).toBeNull();
    expect(legacyColour({ legacy: { kind: "toy", from: "murkfang" } })).toBeNull();
    expect(legacyColour({})).toBeNull();
    expect(legacyColour(null)).toBeNull();
  });

  it("a gift from a form this version does not know draws nothing different", () => {
    expect(legacyColour({ legacy: { kind: "tint", from: "a-form-from-the-future" } })).toBeNull();
  });

  it("the cache key part is empty for no colour and carries the colour otherwise", () => {
    expect(colourKey(null)).toBe("");
    expect(colourKey("#2f5f78")).toBe(":rc#2f5f78");
    expect(colourKey("#2f5f78")).not.toBe(colourKey("#f2c14e"));
  });
});

describe("faceSprite with a recolour", () => {
  const form = forms["murkfang"]!;
  const colour = "#f2c14e";

  it("keeps the rows and the face letters, and changes the body colours", () => {
    const plain = faceSprite(form, "open");
    const dyed = faceSprite(form, "open", 0, null, colour);
    expect(dyed.rows).toEqual(plain.rows);
    for (const letter of FACE_LETTERS) expect(dyed.palette[letter], letter).toBe(plain.palette[letter]);
    expect(dyed.palette.B).not.toBe(plain.palette.B);
    expect(dyed.palette.B).toBe(recolourPalette(form.palette, colour).B);
  });

  it("a plain picture is not changed by a recoloured one, in either order", () => {
    const dyedFirst = faceSprite(forms["honeyfuzz"]!, "closed", 0, null, colour);
    const plain = faceSprite(forms["honeyfuzz"]!, "closed");
    expect(plain.palette).toBe(forms["honeyfuzz"]!.palette);
    expect(dyedFirst.palette).not.toBe(plain.palette);
    expect(faceSprite(forms["honeyfuzz"]!, "closed", 0, null, colour)).toBe(dyedFirst); // (made once)
  });

  it("the other looks and the second drawing are recoloured too", () => {
    for (const kind of ["open", "closed", "happy", "lie0", "droop", "yawn"] as const) {
      for (const frame of [0, 1] as const) {
        const dyed = faceSprite(form, kind, frame, null, colour);
        expect(dyed.palette.B, `${kind} ${frame}`).toBe(recolourPalette(form.palette, colour).B);
      }
    }
  });

  it("a hat on the first and on the second drawing sits on a recoloured body and keeps its own colours", () => {
    const hatless = faceSprite(form, "open", 0, null, colour);
    for (const frame of [0, 1] as const) {
      const worn = faceSprite(form, "open", frame, "hat-crown", colour);
      expect(worn.palette.B, `frame ${frame}`).toBe(hatless.palette.B); // the body
      const plainWorn = faceSprite(form, "open", frame, "hat-crown");
      const hatLetters = Object.keys(plainWorn.palette).filter((l) => plainWorn.palette[l] !== form.palette[l]);
      expect(hatLetters.length, `frame ${frame}`).toBeGreaterThan(0);
      for (const letter of hatLetters) expect(worn.palette[letter], `${frame} ${letter}`).toBe(plainWorn.palette[letter]);
    }
  });
});

// Every picture of the living creature must carry its gift's colour. A call that forgets it draws a plain creature in one place and a coloured one in another, and nothing else fails.
describe("every drawing of the creature passes the colour (a grep over src)", () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
    });

  // The arguments of each `faceSprite(` call in a file (the text between its parentheses, split at the commas outside any bracket).
  const callsIn = (text: string): string[][] => {
    const calls: string[][] = [];
    for (let at = text.indexOf("faceSprite("); at !== -1; at = text.indexOf("faceSprite(", at + 1)) {
      if (/function\s+$/.test(text.slice(0, at)) || /export\s+const\s+$/.test(text.slice(0, at))) continue; // the definition
      const args: string[] = [];
      let depth = 0;
      let current = "";
      for (let i = at + "faceSprite(".length; i < text.length; i++) {
        const ch = text.charAt(i);
        if (ch === ")" && depth === 0) break;
        if ("([{".includes(ch)) depth++;
        if (")]}".includes(ch)) depth--;
        if (ch === "," && depth === 0) {
          args.push(current.trim());
          current = "";
        } else current += ch;
      }
      args.push(current.trim());
      calls.push(args);
    }
    return calls;
  };

  const all = files("src")
    .filter((path) => !path.endsWith(join("art", "face.ts"))) // (face.ts calls itself: its two recursive calls are held by the hat test above)
    .map((path) => ({ path, calls: callsIn(readFileSync(path, "utf8")) }))
    .filter((file) => file.calls.length > 0);

  it("finds the calls it is meant to read (a grep that finds nothing proves nothing)", () => {
    const count = all.reduce((n, file) => n + file.calls.length, 0);
    expect(count).toBe(17); // (counted with `grep -rn "faceSprite(" src`, face.ts left out: arena 3, ArenaBar 1, habitat 1, moment 2, scene 2, BookPanel 4, Forecast 1, Picker 1, Shop 1, TrainGame 1)
    expect(all.map((file) => file.path).sort()).toEqual(
      ["src/art/arena.ts", "src/art/habitat.ts", "src/art/moment.ts", "src/art/scene.ts", "src/ui/ArenaBar.tsx", "src/ui/BookPanel.tsx", "src/ui/ForecastPanel.tsx", "src/ui/Picker.tsx", "src/ui/ShopPanel.tsx", "src/ui/TrainGame.tsx"].sort(),
    );
  });

  it("each call passes something as its fifth argument (never a literal null), except the six that draw something other than the living creature", () => {
    const plain: string[] = [];
    for (const file of all) for (const args of file.calls) if (args.length < 5 || args[4]?.trim() === "null") plain.push(`${file.path}: faceSprite(${args.join(", ")})`);
    expect(plain.sort()).toEqual(
      [
        'src/art/arena.ts: faceSprite(form, "open", frame, null, null, soft)', // the visitor of a visit (game/befriend.ts): a wild creature wears no gift's colour
        "src/art/scene.ts: faceSprite(form, kind, frame, null, null, soft)", // the blanket is fitted to the rows only
        'src/ui/ArenaBar.tsx: faceSprite(getForm(meeting.visitor), "open", 0, null, null, soft)', // the visitor on the friend card
        'src/ui/BookPanel.tsx: faceSprite(form, "open", 0, null, null, soft)', // the Book's pictures of forms (three)
        'src/ui/BookPanel.tsx: faceSprite(form, "open", 0, null, null, soft)',
        'src/ui/BookPanel.tsx: faceSprite(form, "open", 0, null, null, soft)',
      ].sort(),
    );
  });

  it("a file that passes a colour mentions colourKey( (that each key carries it is the browser's cross-screen check and its mutants)", () => {
    for (const file of all) {
      const text = readFileSync(file.path, "utf8");
      const passes = file.calls.some((args) => args.length >= 5);
      if (passes) expect(text, file.path).toContain("colourKey(");
    }
  });

  // Soft Mode (docs/soften-plan.md decision 9, case 14): the same kind of scan for the sixth argument. A call that passes nothing compiles (the argument is optional),
  // so this is what catches a missed site; that each picture id carries the flag is the browser's cross-screen check and its mutants (case 15).
  it("each call passes a sixth argument that is not a literal (true, false, null, undefined): Soft Mode, from the save", () => {
    const wrong: string[] = [];
    for (const file of all) for (const args of file.calls) if (args.length < 6 || ["true", "false", "null", "undefined"].includes(args[5]!.trim())) wrong.push(`${file.path}: faceSprite(${args.join(", ")})`);
    expect(wrong).toEqual([]);
  });

  it("a file that passes it mentions softKey( (that each id carries the flag is the browser's cross-screen check and its mutants)", () => {
    for (const file of all) {
      const text = readFileSync(file.path, "utf8");
      const passes = file.calls.some((args) => args.length >= 6);
      expect(passes, `${file.path} passes the sixth argument`).toBe(true);
      expect(text, file.path).toContain("softKey(");
    }
  });
});
