// The Care Log component (ui/CareLog.tsx), shared by the Growth Forecast panel and the wide window's side panel (docs/desktop-plan.md,
// sections 3.3 and 5). The tests call the component as a function and read the elements it returns: no browser. Which of the two places
// shows it, and that they match on screen, are browser checks (tools/verify/desktop-browser.mjs).
import { describe, expect, it } from "vitest";
import { tuning } from "../src/data/tuning";
import { logOf } from "../src/game/forecast";
import type { CallKind, Creature } from "../src/game/state";
import { MINUTE } from "../src/game/time";
import { CareLog } from "../src/ui/CareLog";
import { aliveSave, at } from "./helpers";

interface El {
  type?: unknown;
  props?: { children?: unknown };
}

// The text of an element: its strings, joined.
function textOf(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  const el = node as El | null | false | undefined;
  return el && typeof el === "object" ? textOf(el.props?.children) : "";
}

// Every element of the given tag (an "li", a "p", an "h3"), in order.
function all(node: unknown, tag: string, found: El[] = []): El[] {
  if (Array.isArray(node)) {
    for (const n of node) all(n, tag, found);
  } else if (node && typeof node === "object") {
    const el = node as El;
    if (el.type === tag) found.push(el);
    all(el.props?.children, tag, found);
  }
  return found;
}

const kinds: CallKind[] = ["hungry", "sad", "dirty", "sick", "sleepy", "hungry", "dirty", "sad", "sick", "hungry", "sad"];

// A living creature with `kept` entries in its log (newest last, three hours apart, the last at 12:00) and `total` care mistakes counted.
function creatureWith(kept: number, total: number): Creature {
  const c = aliveSave().creature!;
  c.counters.careMistakes = total;
  c.counters.mistakeLog = Array.from({ length: kept }, (_, i) => ({ at: at(12) - (kept - 1 - i) * 180 * MINUTE, call: kinds[i]! }));
  return c;
}

const NOW = at(13);
const render = (kept: number, total: number) => CareLog({ log: logOf(creatureWith(kept, total), NOW) });

describe("CareLog", () => {
  it("has the heading Care log", () => {
    expect(all(render(0, 0), "h3").map(textOf)).toEqual(["Care log"]);
  });

  it("says so with no mistakes, and draws no list", () => {
    const out = render(0, 0);
    expect(all(out, "p").map(textOf)).toEqual(["No care mistakes in this stage."]);
    expect(all(out, "li")).toEqual([]);
  });

  it("lists one mistake with its own words and no 'not listed' line", () => {
    const out = render(1, 1);
    expect(all(out, "li").map(textOf)).toEqual(["today 12:00 pm · Hungry, not answered for 60 awake minutes"]);
    expect(all(out, "p")).toEqual([]);
  });

  it("lists eight mistakes newest first, and no 'not listed' line at the limit", () => {
    expect(tuning.calls.mistakeLogMax).toBe(8);
    const lines = all(render(8, 8), "li").map(textOf);
    expect(lines.length).toBe(8);
    // the entries are 12:00 pm, 9:00 am, 6:00 am, 3:00 am and 12:00 am today, then 9:00 pm, 6:00 pm and 3:00 pm yesterday
    expect(lines[0]).toBe("today 12:00 pm · Sad, not answered for 60 awake minutes");
    expect(lines[4]).toBe("today 12:00 am · Sick, not answered for 60 awake minutes");
    expect(lines[7]).toBe("yesterday 3:00 pm · Hungry, not answered for 60 awake minutes");
  });

  it("says one earlier mistake is not listed (nine counted, eight kept)", () => {
    const lines = all(render(8, 9), "li").map(textOf);
    expect(lines.length).toBe(9);
    expect(lines[8]).toBe("1 earlier one is not listed.");
  });

  it("says how many earlier mistakes are not listed when there are more (eleven counted, eight kept)", () => {
    const lines = all(render(8, 11), "li").map(textOf);
    expect(lines.length).toBe(9);
    expect(lines[8]).toBe("3 earlier ones are not listed.");
  });

  it("shows the 'not listed' line even when the log itself is empty but the count is not", () => {
    const out = render(0, 2);
    expect(all(out, "li").map(textOf)).toEqual(["2 earlier ones are not listed."]);
    expect(all(out, "p")).toEqual([]);
  });
});
