// The sound engine (audio/engine.ts) and the cue door (audio/cue.ts), against a fake Web Audio that records what it is asked (tests/soundFake.ts).
// Expected pitches are the standard equal-temperament table, and times and levels are written out, not read back from the data.
import { afterEach, describe, expect, it } from "vitest";
import { createEngine, readMuted } from "../src/audio/engine";
import { cue, setSink } from "../src/audio/cue";
import { FakeContext, brokenStorage, memoryStorage, setup } from "./soundFake";

const G5 = 783.9909;
const A5 = 880;
const C6 = 1046.502;
const E6 = 1318.51;
const C4 = 261.6256;

// An engine that has had its first touch and has a running fake context.
function ready(over: Parameters<typeof setup>[0] = {}) {
  const s = setup(over);
  const engine = createEngine(s.env);
  engine.unlock();
  return { ...s, engine, ctx: s.contexts[0]! };
}

afterEach(() => setSink(null));

describe("before the first touch", () => {
  it("plays nothing and makes no context", () => {
    const s = setup();
    const engine = createEngine(s.env);
    expect(engine.play("poke")).toBe(false);
    expect(s.made.count).toBe(0);
  });

  it("makes the context on the first touch, builds master volume into a compressor into the speakers, and wakes it", () => {
    const { ctx, made } = ready();
    expect(made.count).toBe(1);
    expect(ctx.resumes).toBe(1);
    const master = ctx.gains[0]!;
    expect(master.gain.calls).toEqual([["set", 0.6, 0]]);
    expect(master.connectedTo).toEqual([ctx.compressors[0]]);
    expect(ctx.compressors[0]!.connectedTo).toEqual([ctx.destination]);
  });

  it("wakes a stopped context on a later touch, and does not make a second one or resume a running one", async () => {
    const { engine, ctx, made } = ready();
    await Promise.resolve();
    expect(ctx.state).toBe("running");
    engine.unlock();
    expect(ctx.resumes).toBe(1); // already running
    ctx.state = "suspended"; // a phone call, or a hidden page
    engine.unlock();
    expect(ctx.resumes).toBe(2);
    expect(made.count).toBe(1);
  });
});

describe("a cue on a running context", () => {
  it("makes one oscillator per note, with the planned wave, pitches and times, and a fade in and out", async () => {
    const { engine, ctx } = ready();
    await Promise.resolve(); // the fake's resume() has finished: the context is running
    ctx.currentTime = 5;
    expect(engine.play("clean")).toBe(true);
    expect(ctx.oscillators).toHaveLength(4);
    const first = ctx.oscillators[0]!;
    expect(first.type).toBe("sine");
    expect(first.frequency.calls).toEqual([["set", expect.closeTo(G5, 2), expect.closeTo(5.01, 9)]]);
    [G5, A5, C6, E6].forEach((hz, i) => expect(ctx.oscillators[i]!.frequency.calls[0]![1], `note ${i}`).toBeCloseTo(hz, 2)); // G, A, C, E of the sparkle
    expect(first.started[0]).toBeCloseTo(5.01, 9);
    expect(first.stopped[0]).toBeCloseTo(5.01 + 0.1 + 0.02, 9); // the note ends 0.1 s in; the oscillator runs 0.02 s longer
    const gain = ctx.gains[1]!; // gains[0] is the master volume
    expect(gain.gain.calls.map((c) => c[0])).toEqual(["set", "linear", "exp"]);
    expect(gain.gain.calls[0]![1]).toBe(0.0001); // starts from silence
    expect(gain.gain.calls[1]![1]).toBe(0.25); // rises to the cue's peak
    expect(gain.gain.calls[1]![2]).toBeCloseTo(5.015, 9); // in 5 ms
    expect(gain.gain.calls[2]![1]).toBe(0.0001); // and falls back to silence
    expect(gain.gain.calls[2]![2]).toBeCloseTo(5.11, 9);
    expect(first.connectedTo).toEqual([gain]);
    expect(gain.connectedTo).toEqual([ctx.gains[0]]);
    const times = ctx.oscillators.map((o) => o.started[0]!);
    [5.01, 5.07, 5.13, 5.19].forEach((want, i) => expect(times[i]!, `note ${i}`).toBeCloseTo(want, 9));
  });

  it("slides a sliding note to its end pitch by the end of the note", async () => {
    const { engine, ctx } = ready();
    await Promise.resolve();
    engine.play("egg-tap");
    const calls = ctx.oscillators[0]!.frequency.calls;
    expect(calls[1]![0]).toBe("exp");
    expect(calls[1]![1]).toBeCloseTo(C4, 2);
    expect(calls[1]![2]).toBeCloseTo(0.01 + 0.07, 9);
  });

  it("passes the creature's stage to a voiced cue", async () => {
    const { engine, ctx } = ready();
    await Promise.resolve();
    engine.play("poke", "kid");
    expect(ctx.oscillators[0]!.frequency.calls[0]![1]).toBeCloseTo(C6, 2);
  });

  it("releases a note's nodes when it ends, so the count of live notes falls", async () => {
    const { engine, ctx } = ready();
    await Promise.resolve();
    engine.play("tickle");
    expect(engine.voices()).toBe(4);
    for (const osc of ctx.oscillators) osc.onended?.();
    expect(engine.voices()).toBe(0);
    expect(ctx.oscillators.every((o) => o.disconnects === 1)).toBe(true);
    expect(ctx.gains.slice(1).every((g) => g.disconnects === 1)).toBe(true);
  });

  it("plays nothing while the context is not running (a cue scheduled then would burst out at the next resume)", async () => {
    const { engine, ctx } = ready();
    await Promise.resolve();
    ctx.state = "suspended";
    expect(engine.play("poke")).toBe(false);
    expect(ctx.oscillators).toHaveLength(0);
  });
});

describe("the mute switch", () => {
  it("plays nothing when muted, keeps the switch on this device, and a new engine reads it", async () => {
    const storage = memoryStorage();
    const { engine, ctx } = ready({ storage });
    await Promise.resolve();
    engine.setMuted(true);
    expect(storage.data.get("broodkeep-sound")).toBe("off");
    expect(engine.play("poke")).toBe(false);
    expect(ctx.oscillators).toHaveLength(0);
    const again = createEngine(setup({ storage }).env);
    expect(again.muted()).toBe(true);
    engine.setMuted(false);
    expect(storage.data.has("broodkeep-sound")).toBe(false);
    expect(engine.play("poke")).toBe(true);
  });

  it("fades out and stops a long cue that is playing, and puts the volume back when unmuted", async () => {
    const { engine, ctx } = ready();
    await Promise.resolve();
    ctx.currentTime = 2;
    engine.play("lights-out");
    expect(engine.voices()).toBe(4);
    engine.setMuted(true);
    const master = ctx.gains[0]!;
    expect(master.gain.calls.slice(1)).toEqual([["cancel", 0, 2], ["set", 0.6, 2], ["linear", 0, expect.closeTo(2.03, 9)]]);
    for (const osc of ctx.oscillators) expect(osc.stopped.at(-1)).toBeCloseTo(2.03, 9);
    expect(engine.voices()).toBe(0);
    ctx.currentTime = 2.01; // unmuted a moment later: the fade that is still pending must be cancelled
    engine.setMuted(false);
    expect(master.gain.calls.slice(-2)).toEqual([["cancel", 0, 2.01], ["set", 0.6, 2.01]]);
  });

  it("starts muted, at master volume 0, when the switch was saved off, and sets the volume when unmuted", () => {
    const storage = memoryStorage();
    storage.setItem("broodkeep-sound", "off");
    const { engine, ctx } = ready({ storage });
    expect(ctx.gains[0]!.gain.calls).toEqual([["set", 0, 0]]);
    engine.setMuted(false);
    expect(ctx.gains[0]!.gain.calls.at(-1)).toEqual(["set", 0.6, 0]);
  });

  it("works when the browser refuses storage: sound is on, and the switch still works for the visit", async () => {
    for (const storage of [brokenStorage, null]) {
      const { engine } = ready({ storage });
      await Promise.resolve();
      expect(engine.muted()).toBe(false);
      expect(() => engine.setMuted(true)).not.toThrow();
      expect(engine.muted()).toBe(true);
      expect(engine.play("poke")).toBe(false);
    }
    expect(readMuted(brokenStorage)).toBe(false);
  });
});

describe("a page that is hidden", () => {
  it("plays nothing, suspends the context while hidden, and wakes it when shown", async () => {
    const { engine, ctx, page } = ready();
    await Promise.resolve();
    page.hidden = true;
    expect(engine.play("poke")).toBe(false);
    engine.onVisibility(true);
    expect(ctx.suspends).toBe(1);
    page.hidden = false;
    engine.onVisibility(false);
    expect(ctx.resumes).toBe(2);
  });

  it("cuts the notes still to come when it is hidden, so a lullaby does not finish when the page comes back", async () => {
    const { engine, ctx } = ready();
    await Promise.resolve();
    ctx.currentTime = 2;
    expect(engine.play("lights-out")).toBe(true);
    expect(engine.voices()).toBe(4);
    ctx.currentTime = 3; // one second in, the page is hidden
    engine.onVisibility(true);
    expect(ctx.oscillators.map((o) => o.stopped[o.stopped.length - 1])).toEqual([3, 3, 3, 3]); // every note's last stop is now, not its own end
    expect(engine.voices()).toBe(0);
    expect(ctx.suspends).toBe(1);
  });
});

describe("the same cue twice, and too many notes at once", () => {
  it("drops a repeat under 70 ms after the last play and plays one at exactly 70 ms", async () => {
    const { engine, now } = ready();
    await Promise.resolve();
    const plays: Array<[number, boolean]> = [];
    for (const ms of [1000, 1069, 1070, 1139, 1140, 1141, 1211]) {
      now.ms = ms;
      plays.push([ms, engine.play("poke")]);
    }
    // 1069 is 69 after the play at 1000; 1139 is 69 after the play at 1070 (a dropped repeat does not restart the gap); 1211 is 71 after the play at 1140
    expect(plays).toEqual([[1000, true], [1069, false], [1070, true], [1139, false], [1140, true], [1141, false], [1211, true]]);
  });

  it("does not make one cue's gap hold up another cue", async () => {
    const { engine, now } = ready();
    await Promise.resolve();
    now.ms = 1000;
    expect(engine.play("poke")).toBe(true);
    now.ms = 1001;
    expect(engine.play("pet")).toBe(true);
  });

  it("drops a cue whole when its notes would take the live notes past 12, and plays one that makes exactly 12", async () => {
    const { engine, ctx, now } = ready();
    await Promise.resolve();
    expect(engine.play("hatch")).toBe(true); // 7 notes
    now.ms += 100;
    expect(engine.play("lights-out")).toBe(true); // 4 more: 11
    expect(engine.voices()).toBe(11);
    now.ms += 100;
    expect(engine.play("poke")).toBe(true); // 12 exactly
    expect(engine.voices()).toBe(12);
    now.ms += 100;
    const made = ctx.oscillators.length;
    expect(engine.play("egg-tap")).toBe(false); // 13
    expect(ctx.oscillators).toHaveLength(made); // dropped whole: no oscillator was made
    for (const osc of ctx.oscillators) osc.onended?.();
    now.ms += 100;
    expect(engine.play("egg-tap")).toBe(true); // finished notes give their places back
  });
});

describe("a browser that fails", () => {
  it("is silent, without throwing, when there is no Web Audio, and tries again on the next touch", () => {
    let calls = 0;
    const s = setup({ makeContext: () => (calls++, null) });
    const engine = createEngine(s.env);
    expect(() => engine.unlock()).not.toThrow();
    expect(engine.play("poke")).toBe(false);
    engine.unlock();
    expect(calls).toBe(2);
  });

  it("is silent when making the context throws, then works once it can", () => {
    let fail = true;
    const contexts: FakeContext[] = [];
    const s = setup({
      makeContext: () => {
        if (fail) throw new Error("no audio");
        const context = new FakeContext();
        contexts.push(context);
        return context;
      },
    });
    const engine = createEngine(s.env);
    expect(() => engine.unlock()).not.toThrow();
    expect(engine.play("poke")).toBe(false);
    fail = false;
    engine.unlock();
    expect(contexts).toHaveLength(1);
  });

  it("survives a resume that is refused, and stays silent until a later touch gets it running", async () => {
    const s = setup();
    const engine = createEngine(s.env);
    engine.unlock();
    const ctx = s.contexts[0]!;
    await Promise.resolve(); // the first resume has finished, so it cannot set the state after the lines below
    ctx.resumeWith = () => Promise.reject(new Error("blocked by autoplay"));
    ctx.state = "suspended";
    const unhandled: unknown[] = [];
    const record = (reason: unknown): void => void unhandled.push(reason);
    process.on("unhandledRejection", record);
    try {
      expect(() => engine.unlock()).not.toThrow();
      await new Promise((resolve) => setTimeout(resolve, 0)); // Node reports an unhandled rejection once the microtasks are done
    } finally {
      process.off("unhandledRejection", record);
    }
    expect(unhandled).toEqual([]);
    expect(ctx.state).toBe("suspended");
    expect(engine.play("poke")).toBe(false);
    ctx.resumeWith = () => Promise.resolve();
    engine.unlock();
    await Promise.resolve();
    await Promise.resolve();
    expect(engine.play("poke")).toBe(true);
  });

  it("survives a resume that throws at once", () => {
    const s = setup();
    const engine = createEngine(s.env);
    engine.unlock();
    const ctx = s.contexts[0]!;
    ctx.state = "suspended";
    ctx.resume = () => {
      throw new Error("InvalidStateError");
    };
    expect(() => engine.unlock()).not.toThrow();
  });

  it("returns false, throws nothing and leaks no voice when a node fails part way through a cue", async () => {
    const { engine, ctx } = ready();
    await Promise.resolve();
    ctx.failOscillatorAt = 3;
    expect(engine.play("tickle")).toBe(false);
    expect(engine.voices()).toBe(2); // the two notes that were scheduled stay, and end like any note
    for (const osc of ctx.oscillators) osc.onended?.();
    expect(engine.voices()).toBe(0);
  });
});

describe("cue(), the door the game uses", () => {
  it("does nothing when no sink is installed", () => {
    expect(() => cue("poke")).not.toThrow();
  });

  it("hands the id and the creature's stage to the installed sink, and the stage is null when none is given", () => {
    const heard: Array<[string, string | null]> = [];
    setSink((id, voice) => heard.push([id, voice]));
    cue("poke", "baby");
    cue("clean");
    expect(heard).toEqual([["poke", "baby"], ["clean", null]]);
  });

  it("swallows an error thrown by the sink, so a sound can never break an action", () => {
    setSink(() => {
      throw new Error("audio failed");
    });
    expect(() => cue("poke")).not.toThrow();
  });

  it("stops calling a sink that was taken away", () => {
    let n = 0;
    setSink(() => n++);
    cue("poke");
    setSink(null);
    cue("poke");
    expect(n).toBe(1);
  });
});
