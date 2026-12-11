// Soft Mode data (docs/soften-plan.md). A profile with Soft Mode on sees the friendlier faces, "fell asleep" in place of death and, last, nicknames.

// Every soft string the player reads (the plan's decision 11; the old strings stay where they are). tests/soft-words.test.ts scans this whole table for words that
// say a creature died.
export const softText = {
  settingsHint: "Friendlier faces. A creature that runs out of care is shown asleep in its bed, with no grave. It is saved for this player only.",
};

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
