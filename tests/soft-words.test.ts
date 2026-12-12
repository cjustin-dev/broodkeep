// What a Soft Mode player reads and hears when a creature runs out of care (docs/soften-plan.md, cases 19, 20 and 21; the sound is case 24, in
// sound-listen.test.ts and sound-game.test.ts) and the nicknames (cases 26 to 28).
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { forms } from "../src/data/forms";
import { nicknames, softLine, softText } from "../src/data/soft";
import { forecast } from "../src/game/forecast";
import { contextLine, deadLabel } from "../src/game/hud";
import { legacyText } from "../src/game/legacy";
import { formName, retireStatus } from "../src/game/retire";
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

describe("the nicknames (case 27)", () => {
  const entries = Object.entries(nicknames);
  const nameOf = (id: string): string => forms[id]!.name;

  it("are these twelve, each for a form that sounds scary (pinned, so a change is a decision)", () => {
    expect(nicknames).toEqual({
      murkfang: "Murky",
      gutterfang: "Gutty",
      rustgill: "Rusty",
      spinewad: "Spiny",
      sootsnarl: "Sooty",
      spitewing: "Buzzy",
      scrapjaw: "Scrappy",
      tuskmole: "Tuskie",
      bogviper: "Bogsy",
      rampclaw: "Rampy",
      chipclaw: "Chippy",
      tatterwing: "Tatty",
    });
  });

  it("have a real form id for every key", () => {
    expect(entries.length).toBeGreaterThan(0);
    for (const [id] of entries) expect(Object.prototype.hasOwnProperty.call(forms, id), id).toBe(true);
  });

  it("differ from every form name and from each other, ignoring case", () => {
    const names = new Set(Object.values(forms).map((f) => f.name.toLowerCase()));
    const nicks = entries.map(([, nick]) => nick.toLowerCase());
    for (const nick of nicks) expect(names.has(nick), nick).toBe(false);
    expect(new Set(nicks).size).toBe(nicks.length);
  });

  it("are never longer than the name they replace, and are plain letters", () => {
    for (const [id, nick] of entries) {
      expect(nick.length, id).toBeLessThanOrEqual(nameOf(id).length);
      expect(nick, id).toMatch(/^[A-Za-z]+$/);
    }
  });

  it("say nothing of a creature dying", () => {
    expect(entries.filter(([, nick]) => bannedIn(nick).length > 0)).toEqual([]);
  });
});

describe("the name a player reads (case 26)", () => {
  it("is the nickname only when Soft Mode is on and the form has one", () => {
    expect(formName("murkfang", true)).toBe("Murky");
    expect(formName("murkfang", false)).toBe("Murkfang");
    expect(formName("murkfang")).toBe("Murkfang"); // the flag is optional: off (the log lines)
    expect(formName("blip", true)).toBe(forms.blip!.name); // a form with no nickname keeps its name
    expect(formName("blip", false)).toBe(forms.blip!.name);
  });

  it("is the real name for every form when Soft Mode is off, and A creature for an id the game does not know", () => {
    for (const f of Object.values(forms)) expect(formName(f.id, false), f.id).toBe(f.name);
    for (const id of ["", "nope", "constructor", "toString", "__proto__", "hasOwnProperty"]) {
      expect(formName(id, true), id).toBe("A creature");
      expect(formName(id, false), id).toBe("A creature");
    }
  });

  it("reaches the retire card and the gift line", () => {
    const adults = Object.keys(nicknames).filter((id) => forms[id]!.stage === "adult");
    expect(adults.length).toBeGreaterThan(0);
    for (const id of adults) {
      for (const soft of [true, false]) {
        const save = aliveSave(id, at(12));
        save.settings.softMode = soft;
        expect(retireStatus(save, false), `${id} soft=${soft}`).toEqual({ kind: "ready", name: soft ? nicknames[id] : forms[id]!.name });
      }
      expect(legacyText.wears({ kind: "tint", from: id }, true)).toBe(`Gift from ${nicknames[id]}: its colour`);
      expect(legacyText.wears({ kind: "tint", from: id }, false)).toBe(`Gift from ${forms[id]!.name}: its colour`);
      expect(legacyText.wears({ kind: "tint", from: id })).toBe(`Gift from ${forms[id]!.name}: its colour`);
    }
  });

  it("reaches the Growth Forecast: its words with Soft Mode on are the words with it off, with each real name swapped for its nickname", () => {
    const swap = (text: string): string => Object.entries(nicknames).reduce((t, [id, nick]) => t.split(forms[id]!.name).join(nick), text);
    let changed = 0;
    for (const f of Object.values(forms)) {
      const c = aliveSave(f.id, at(12)).creature!;
      const off = JSON.stringify(forecast(c, at(12), at(12), [], false));
      const on = JSON.stringify(forecast(c, at(12), at(12), [], true));
      expect(on, f.id).toBe(swap(off));
      if (on !== off) changed++;
    }
    expect(changed).toBeGreaterThan(0); // some form's forecast names a nicknamed form, or this proves nothing
  });
});

describe("no screen prints a form's name around the helper (case 28)", () => {
  // The player's words come from formName(formId, soft). The scan lists every other place that reads a form's name, per file, so a new one fails here until
  // someone decides whether it is a log line (real name, fine) or a line the player reads (it must use formName with the flag).
  const files = (["src/ui", "src/game"] as const).flatMap((dir) =>
    readdirSync(dir, { recursive: true })
      .map(String)
      .filter((f) => /\.tsx?$/.test(f) && !/^Dev(Panel|Tree)\.tsx$/.test(f)) // the developer panel keeps real names
      .map((f) => `${dir}/${f}`),
  );
  const countIn = (re: RegExp): Record<string, number> =>
    Object.fromEntries(
      files.flatMap((f) => {
        const n = (readFileSync(f, "utf8").match(re) ?? []).length;
        return n > 0 ? [[f, n]] : [];
      }),
    );

  it("reads a name straight off a form only in the log lines and in formName itself", () => {
    expect(countIn(/\b(?:getForm|formOf)\([^()]*\)\??\.name\b|\bform\.name\b/g)).toEqual({
      "src/game/actions.ts": 1, // the log line "<name> retired"
      "src/game/book.ts": 1, // the log line "New in the Creature Book"
      "src/game/combat/fight.ts": 2, // the log lines of a lost and a won fight
      "src/game/perfect.ts": 1, // the log line "grew up as a perfect run"
      "src/game/retire.ts": 1, // formName's own body
      "src/game/sim.ts": 5, // the log lines of a hatch, a growing up in secret and an evolution
    });
  });

  it("calls formName without the flag only in the log lines", () => {
    expect(countIn(/\bformName\((?:[^(),]|\([^()]*\))*\)/g)).toEqual({
      "src/game/actions.ts": 3, // legacyText.logNotPassed, logPassed and logNone
      "src/game/befriend.ts": 1, // the log line "Made friends with <name>" (a log line keeps the real name)
    });
  });
});
