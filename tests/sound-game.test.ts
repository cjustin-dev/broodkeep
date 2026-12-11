// The Game tells the sound what the clock did (ui/game.ts listen, audio/listen.ts): a call that starts in a minute the player watched, a falling asleep, a
// death. It must stay quiet for time the player did not watch: the catch-up of a game that was closed, a saved game from another device, a skip, a sped-up clock.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setSink } from "../src/audio/cue";
import * as listen from "../src/audio/listen";
import { feed, touch } from "../src/game/actions";
import { skipAhead } from "../src/game/dev";
import { MINUTE } from "../src/game/time";
import { Game } from "../src/ui/game";
import { writeSave } from "../src/sync/local";
import { aliveSave, at } from "./helpers";

// The write to the device is replaced (the real one needs a browser).
vi.mock("../src/sync/local", () => ({ writeSave: vi.fn(() => Promise.resolve()) }));

let heard: Array<[string, string | null]>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(at(10));
  vi.stubGlobal("window", globalThis); // the game saves with window.setTimeout
  heard = [];
  setSink((id, voice) => heard.push([id, voice]));
});
afterEach(() => {
  setSink(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// The app ticks once a second while the page is on screen: this is time the player watched.
const watch = (game: Game, seconds: number): void => {
  for (let i = 0; i < seconds; i++) {
    vi.setSystemTime(Date.now() + 1000);
    game.tick();
  }
};

// One tick after a gap: the page was away (a phone in a pocket), so the player did not watch what the clock did.
const awayFor = (game: Game, ms: number): void => {
  vi.setSystemTime(Date.now() + ms);
  game.tick();
};

// A creature one minute from calling for food (its hunger is at the threshold; a minute of decay takes it under).
function hungrySoon(t = at(10)) {
  const save = aliveSave("blip", t);
  save.creature!.stats.hunger = 25;
  return save;
}

describe("a change the player watched", () => {
  it("plays a call that starts in the next minute, once, with the creature's stage", () => {
    const game = new Game(hungrySoon());
    expect(game.save.creature!.call).toBeNull();
    watch(game, 60);
    expect(game.save.creature!.call).toBe("hungry");
    expect(heard).toEqual([["call-hungry", "baby"]]);
    watch(game, 60); // the call goes on: no second cue
    expect(game.save.creature!.call).toBe("hungry");
    expect(heard).toHaveLength(1);
  });

  it("plays the lullaby when it falls asleep and the chime when it wakes", () => {
    const game = new Game(aliveSave("blip", at(10)));
    game.act((s) => {
      s.creature!.sleep = "nap";
    });
    game.act((s) => {
      s.creature!.sleep = null;
    });
    expect(heard.map(([id]) => id)).toEqual(["lights-out", "wake"]);
  });

  it("plays the goodbye when it dies, and nothing for the egg that follows", () => {
    const game = new Game(aliveSave("blip", at(10)));
    game.act((s) => {
      s.phase = "dead";
      s.death = { at: Date.now(), cause: "neglect" };
    });
    expect(heard.map(([id]) => id)).toEqual(["died"]);
    game.act((s) => {
      s.phase = "egg";
      s.creature = null;
    });
    expect(heard).toHaveLength(1);
  });

  it("plays the lullaby, not the goodbye, when a soft player's creature dies, and nothing for the egg that follows", () => {
    const save = aliveSave("blip", at(10));
    save.settings.softMode = true;
    const game = new Game(save);
    game.act((s) => {
      s.phase = "dead";
      s.death = { at: Date.now(), cause: "neglect" };
    });
    expect(heard.map(([id]) => id)).toEqual(["lights-out"]);
    game.act((s) => {
      s.phase = "egg";
      s.creature = null;
    });
    expect(heard).toHaveLength(1);
  });

  it("is told the same thing by a device that only has its clock moving (nobody touches it)", () => {
    const game = new Game(hungrySoon());
    watch(game, 60); // only ticks
    expect(heard).toEqual([["call-hungry", "baby"]]);
  });
});

describe("time the player did not watch", () => {
  it("plays nothing for a call raised while a closed game caught up, and does not replay it afterwards", () => {
    const save = hungrySoon(at(7)); // saved at 7, opened at 10: three hours to catch up
    const game = new Game(save);
    expect(game.save.creature!.call).not.toBeNull(); // the catch-up raised a call
    expect(heard).toEqual([]);
    watch(game, 60);
    expect(heard).toEqual([]);
  });

  it("plays nothing for a call raised in the minute or two a closed game had to catch up (the game-time gate does not cover it: the first look must come after the catch-up)", () => {
    const game = new Game(hungrySoon(at(10) - 90_000)); // saved 90 s ago: one game minute to catch up, and the call rises in it
    expect(game.save.creature!.call).toBe("hungry");
    expect(heard).toEqual([]);
    watch(game, 60);
    expect(heard).toEqual([]);
  });

  it("plays nothing for the tick after the page was away for hours", () => {
    const game = new Game(hungrySoon());
    awayFor(game, 180 * MINUTE);
    expect(game.save.creature!.call).not.toBeNull();
    expect(heard).toEqual([]);
  });

  it("plays nothing for a saved game put in from another device, or for the first tick that catches it up", () => {
    const game = new Game(aliveSave("blip", at(10)));
    game.replaceSave(hungrySoon(at(6))); // four hours behind the clock
    expect(heard).toEqual([]);
    game.tick();
    expect(game.save.creature!.call).not.toBeNull(); // four hours of catching up raised a call
    expect(heard).toEqual([]);
  });

  it("plays nothing when the same creature is put in with a call it did not have, in the same minute", () => {
    const game = new Game(aliveSave("blip", at(10)));
    const other = aliveSave("blip", at(10)); // the same creature (same birth), and a hungry call that began on the other device
    other.creature!.call = "hungry";
    game.replaceSave(other);
    expect(heard).toEqual([]);
    watch(game, 5);
    expect(heard).toEqual([]);
  });

  it("plays nothing for a dev skip, even one that ends in a call", () => {
    const game = new Game(hungrySoon());
    const before = game.save.lastSimulatedAt;
    game.act((s) => skipAhead(s, 5, Date.now()));
    expect(game.save.lastSimulatedAt - before).toBeGreaterThan(3 * MINUTE);
    expect(game.save.creature!.call).not.toBeNull();
    expect(heard).toEqual([]);
  });

  it("plays nothing for a sped-up clock, which covers many game minutes in a second", () => {
    const game = new Game(hungrySoon());
    game.devSpeed = 1000;
    const before = game.save.lastSimulatedAt;
    vi.setSystemTime(Date.now() + 1000);
    game.tick();
    expect(game.save.lastSimulatedAt - before).toBeGreaterThan(3 * MINUTE);
    expect(heard).toEqual([]);
  });
});

describe("a call asked again", () => {
  it("plays again for a call that was answered and then comes back, since each look is stored", () => {
    const game = new Game(aliveSave("blip", at(10)));
    const call = (kind: "hungry" | null): void => void game.act((s) => void (s.creature!.call = kind));
    call("hungry");
    call(null);
    call("hungry");
    expect(heard.map(([id]) => id)).toEqual(["call-hungry", "call-hungry"]);
  });
});

describe("a page that was away, and a racing dev clock, at the second", () => {
  // The game starts 58 s past the minute, so the next 5 s tick crosses into a new minute and raises the hungry call.
  const startedLate = (): Game => {
    vi.setSystemTime(at(10) + 58_000);
    return new Game(hungrySoon());
  };

  it("plays a call raised by a tick 5000 ms after the last one, and nothing for one 5001 ms after it", () => {
    const watched = startedLate();
    vi.setSystemTime(Date.now() + 5000);
    watched.tick();
    expect(watched.save.creature!.call).toBe("hungry");
    expect(heard.map(([id]) => id)).toEqual(["call-hungry"]);

    heard.length = 0;
    const away = startedLate();
    vi.setSystemTime(Date.now() + 5001);
    away.tick();
    expect(away.save.creature!.call).toBe("hungry");
    expect(heard).toEqual([]);
  });

  it("plays nothing for a call raised while the page was away for 90 seconds, though the clock moved only a minute", () => {
    const game = new Game(hungrySoon());
    const before = game.save.lastSimulatedAt;
    vi.setSystemTime(Date.now() + 90_000);
    game.tick();
    expect(game.save.lastSimulatedAt - before).toBe(MINUTE); // one minute of game time: the game-time rule alone would have played it
    expect(game.save.creature!.call).toBe("hungry");
    expect(heard).toEqual([]);
    game.act(() => undefined); // the player's next touch: the call is old news, and the away tick stored it
    expect(heard).toEqual([]);
  });

  it("plays nothing at 10x and 100x, where a tick moves the clock by two minutes at most", () => {
    for (const speed of [10, 100]) {
      heard.length = 0;
      vi.setSystemTime(at(10) + 55_000);
      const game = new Game(hungrySoon());
      const before = game.save.lastSimulatedAt;
      game.devSpeed = speed;
      vi.setSystemTime(Date.now() + 1000);
      game.tick();
      const moved = game.save.lastSimulatedAt - before;
      expect(moved, `${speed}x`).toBeGreaterThanOrEqual(MINUTE);
      expect(moved, `${speed}x`).toBeLessThanOrEqual(2 * MINUTE);
      expect(game.save.creature!.call, `${speed}x`).toBe("hungry");
      expect(heard, `${speed}x`).toEqual([]);
    }
  });
});

describe("a sound that fails", () => {
  it("cannot skip the save when the diff itself throws", () => {
    const game = new Game(aliveSave("blip", at(10)));
    vi.mocked(writeSave).mockClear();
    const spy = vi.spyOn(listen, "cueBetween").mockImplementation(() => {
      throw new Error("diff failed");
    });
    expect(() =>
      game.act((s) => {
        s.creature!.sleep = "nap";
      }),
    ).not.toThrow();
    vi.advanceTimersByTime(700); // the save waits 600 ms after a change
    expect(writeSave).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});

describe("sound changes nothing in the game", () => {
  // The same actions on the same game, with the sound off, listening, and listening but failing, leave the same save.
  const play = (): string => {
    vi.setSystemTime(at(10)); // every run starts at the same moment
    const game = new Game(hungrySoon());
    game.act((s, now) => feed(s, "meat", now));
    game.act((s, now) => touch(s, "pet", now));
    watch(game, 120);
    game.act((s) => {
      s.creature!.sleep = "nap";
    });
    return JSON.stringify(game.save);
  };

  it("saves the same bytes with no sink, a recording sink and a sink that throws", () => {
    setSink(null);
    const silent = play();
    setSink((id, voice) => heard.push([id, voice]));
    const listening = play();
    expect(heard.length).toBeGreaterThan(0); // it did hear something
    setSink(() => {
      throw new Error("audio failed");
    });
    const failing = play();
    expect(listening).toBe(silent);
    expect(failing).toBe(silent);
  });
});
