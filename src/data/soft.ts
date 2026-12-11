// Soft Mode data (docs/soften-plan.md). A profile with Soft Mode on sees the friendlier faces, "fell asleep" in place of death and, last, nicknames.
import type { Save } from "../game/state";

type DeathCause = NonNullable<Save["death"]>["cause"];

// Every soft string the player reads (the plan's decision 11; the old strings stay where they are). tests/soft-words.test.ts scans this whole table for words that
// say a creature died.
// `{name}` in a string is replaced by the creature's name (softLine below).
export const softText = {
  settingsHint: "Friendlier faces. A creature that runs out of care is shown asleep in its bed, with no grave. It is saved for this player only.",
  title: "{name} fell asleep.", // the card's heading (the normal one is "{name} has passed away.")
  hint: {
    hunger: "It got very hungry and needed a long rest.",
    sickness: "It was not feeling well and needed a long rest.",
    neglect: "It was alone for a long time and needed a long rest.",
  } satisfies Record<DeathCause, string>, // a new cause of death without a soft line fails the typecheck (and tests/soft-words.test.ts)
  aria: "{name} fell asleep.", // what a screen reader says for the picture
  hud: "Fell asleep", // the Adult HUD's stage label and context line (the normal one is "Passed away")
};

export const softLine = (template: string, name: string): string => template.replace("{name}", name);

// The soft eye: the six forms whose iris is red or orange get an amber one (the plan's decision 8). Only the iris letter `I` changes. Keep
// one `id: { palette: { I: "#rrggbb" } },` per line: tools/art/paradise/lib.py (soft_irises) reads these lines for the contact sheet.
export const softLooks: Record<string, { palette: { I: string } }> = {
  scorchlet: { palette: { I: "#f2b030" } },
  ashwing: { palette: { I: "#f2b030" } },
  sootsnarl: { palette: { I: "#f2b030" } },
  spitewing: { palette: { I: "#f2b030" } },
  smogrump: { palette: { I: "#f2b030" } },
  spinewad: { palette: { I: "#f2b030" } },
};

// Gentler names (the plan's decision 13): a form listed here shows its nickname to a Soft Mode player, wherever the player reads its name (the log lines keep the
// real name). The key is a form id. A nickname is never longer than the name it replaces and is unique among all names and nicknames (tests/soft-words.test.ts).
export const nicknames: Record<string, string> = {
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
};
