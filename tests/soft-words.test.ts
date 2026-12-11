// What a Soft Mode player reads and hears when a creature runs out of care (docs/soften-plan.md, cases 19, 20 and 21; the sound is case 24, in
// sound-listen.test.ts and sound-game.test.ts). The nickname checks (cases 26 to 28) join this file with step 5.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { softLine, softText } from "../src/data/soft";
import { contextLine, deadLabel } from "../src/game/hud";
import { newSave } from "../src/game/state";
import type { Save } from "../src/game/state";
import { aliveSave, at } from "./helpers";

// The words a soft player must never read about a creature (case 27's list; step 5 scans the nickname table for the same words).
const BANNED = ["die", "died", "dies", "dying", "dead", "death", "passed away", "gone", "kill"];
const bannedIn = (text: string): string[] => BANNED.filter((w) => new RegExp(`\\b${w}\\b`, "i").test(text));

// Every string in a table, however deeply it is nested.
const stringsIn = (value: unknown): string[] =>
  typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(stringsIn) : [];

describe("the banned words", () => {
  it("finds each one, in any case, and not a word that only contains one", () => {
    for (const w of BANNED) {
      expect(bannedIn(`It ${w}.`)).toEqual([w]);
      expect(bannedIn(`IT ${w.toUpperCase()}!`)).toEqual([w]);
    }
    expect(bannedIn("It studied the skills of a fell asleep friend.")).toEqual([]); // "studied" holds "die", "skills" holds "kill"
  });
});

describe("the soft words (cases 19 and 20)", () => {
  it("say fell asleep, in the card, for a screen reader and in the HUD", () => {
    expect(softLine(softText.title, "Blip")).toBe("Blip fell asleep.");
    expect(softLine(softText.aria, "Blip")).toBe("Blip fell asleep.");
    expect(softText.hud).toBe("Fell asleep");
  });

  it("say nothing of a creature dying (every string of the table, the name filled in)", () => {
    const all = [...stringsIn(softText), softLine(softText.title, "Blip"), softLine(softText.aria, "Blip")];
    expect(all.length).toBeGreaterThanOrEqual(7); // a scan of nothing proves nothing
    expect(all.filter((s) => bannedIn(s).length > 0)).toEqual([]);
  });

  it("has a soft hint for each cause the normal card has a hint for, and a different one", () => {
    const source = readFileSync("src/ui/App.tsx", "utf8");
    const block = /const deathText = \{([^}]*)\}/.exec(source)![1]!;
    const normal = [...block.matchAll(/(\w+): "([^"]*)"/g)].map((m) => [m[1]!, m[2]!] as const);
    expect(normal.map(([cause]) => cause)).toEqual(["hunger", "sickness", "neglect"]);
    expect(Object.keys(softText.hint).sort()).toEqual(["hunger", "neglect", "sickness"]);
    for (const [cause, text] of normal) {
      const soft = softText.hint[cause as keyof typeof softText.hint];
      expect(soft.length).toBeGreaterThan(0);
      expect(soft).not.toBe(text);
    }
  });
});

describe("the HUD (case 21)", () => {
  const withSoft = (save: Save, soft: boolean): Save => {
    save.settings.softMode = soft;
    return save;
  };
  // A fresh save per call: the egg, an awake creature, one away on a job, one asleep at night, one napping, one calling.
  const states: Array<[string, () => Save]> = [
    ["egg", () => newSave(at(12), 1)],
    ["awake", () => aliveSave("blip", at(12))],
    [
      "away",
      () => {
        const save = aliveSave("blip", at(12));
        save.creature!.job = { spot: "pond", startedAt: at(12), endsAt: at(12) + 151_000 };
        return save;
      },
    ],
    [
      "asleep",
      () => {
        const save = aliveSave("blip", at(12));
        save.creature!.sleep = "night";
        return save;
      },
    ],
    [
      "napping",
      () => {
        const save = aliveSave("blip", at(12));
        save.creature!.sleep = "nap";
        return save;
      },
    ],
    [
      "calling",
      () => {
        const save = aliveSave("blip", at(12));
        save.creature!.call = "hungry";
        return save;
      },
    ],
  ];

  it("says Fell asleep for a creature that ran out of care, even with a job still set, and Passed away with Soft Mode off", () => {
    for (const screen of ["room", "habitat", "arena"] as const) {
      const soft = withSoft(aliveSave("blip", at(12)), true);
      soft.creature!.job = { spot: "pond", startedAt: at(12), endsAt: at(12) + 5 * 60_000 };
      soft.phase = "dead";
      expect(contextLine(soft, at(12), screen, null)).toBe("Fell asleep");
      expect(deadLabel(soft)).toBe("Fell asleep");
      const off = withSoft(aliveSave("blip", at(12)), false);
      off.phase = "dead";
      expect(contextLine(off, at(12), screen, null)).toBe("Passed away");
      expect(deadLabel(off)).toBe("Passed away");
    }
  });

  it("leaves the line of a living creature or an egg as it is in Soft Mode (every state, every screen)", () => {
    for (const [name, make] of states) {
      for (const screen of ["room", "habitat", "arena"] as const) {
        const line = contextLine(withSoft(make(), true), at(12), screen, null);
        expect(line, `${name} on ${screen}`).toBe(contextLine(withSoft(make(), false), at(12), screen, null));
        expect(line, `${name} on ${screen}`).not.toMatch(/fell asleep|passed away/i);
      }
    }
    expect(contextLine(withSoft(newSave(at(12), 1), true), at(12), "room", null)).toBe("Egg · hatches in 30m");
    expect(contextLine(withSoft(states[2]![1](), true), at(12), "room", null)).toBe("Away at Pond · back in 2:31");
  });

  it("has the Adult HUD take its stage label from deadLabel, not a literal of its own", () => {
    const source = readFileSync("src/ui/AdultHud.tsx", "utf8");
    expect(source).toContain("deadLabel(save)");
    expect(source).not.toContain("Passed away");
  });
});
