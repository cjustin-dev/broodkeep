// Which sounds belong to a round of the arena (audio/arena.ts), docs/adult-sound-plan.md section 16: every moment of the round once, in time order, from the frame's own clock.
// The moments are written out as literals from art/arena.ts `playback`: a guard or sulk at 0 s; the blows after it, the first at 0 s (or at FX.calm 0.4 s when there is a guard or a sulk),
// each 0.5 s after the last, landing 0.2 s into its strike; the end phrase 0.25 s after the knock-out blow lands.
// The pure functions read any list of events, so several lists below give one side more than the one action a real round allows (game/combat/battle.ts `playRound`: each side guards, sulks or strikes);
// `arenaMoments` lays them out the same way. The engine tests at the end use rounds the rules can give, plus one list of five events as a margin.
import { describe, expect, it } from "vitest";
import { playback } from "../src/art/arena";
import { arenaCuesBetween, arenaMoments, blowCue } from "../src/audio/arena";
import type { BattleEvent, Side } from "../src/game/combat/battle";
import { createEngine } from "../src/audio/engine";
import type { CueId } from "../src/data/sounds";
import type { FakeContext } from "./soundFake";
import { setup } from "./soundFake";

const ev = (actor: Side, kind: BattleEvent["kind"], extra: Partial<BattleEvent> = {}): BattleEvent => ({ actor, kind, damage: kind === "guard" || kind === "sulk" ? 0 : 3, crit: false, ko: false, ...extra });
const ids = (moments: Array<{ at: number; id: string }>): string[] => moments.map((m) => m.id);
const at = (moments: Array<{ at: number; id: string }>): number[] => moments.map((m) => Math.round(m.at * 1000) / 1000);

describe("the cue of one blow", () => {
  it("is hit for my blow, crit for my crit, ouch for every blow of the foe, parry for a parried blow", () => {
    expect(blowCue(ev("me", "attack"))).toBe("hit");
    expect(blowCue(ev("me", "special"))).toBe("hit");
    expect(blowCue(ev("me", "attack", { crit: true }))).toBe("crit");
    expect(blowCue(ev("foe", "attack"))).toBe("ouch");
    expect(blowCue(ev("foe", "special"))).toBe("ouch");
    expect(blowCue(ev("foe", "attack", { crit: true }))).toBe("ouch"); // a foe's crit shows a bigger burst and sounds as ouch
    expect(blowCue(ev("foe", "attack", { parried: true, damage: 0 }))).toBe("parry");
    expect(blowCue(ev("foe", "special", { parried: true, damage: 0, crit: true }))).toBe("parry");
  });
});

describe("the moments of a round", () => {
  it("puts two blows at 0.2 s and 0.7 s when nobody guards or sulks", () => {
    const moments = arenaMoments(playback([ev("me", "attack"), ev("foe", "attack")], false), null);
    expect([ids(moments), at(moments)]).toEqual([["hit", "ouch"], [0.2, 0.7]]);
  });

  it("starts the blows after the calm (0.4 s) when a guard or a sulk goes up, and sounds the guard and the sulk at 0 s", () => {
    const guarded = arenaMoments(playback([ev("me", "guard"), ev("me", "attack"), ev("foe", "attack")], false), null);
    expect([ids(guarded), at(guarded)]).toEqual([["guard", "hit", "ouch"], [0, 0.6, 1.1]]);
    const sulked = arenaMoments(playback([ev("me", "sulk"), ev("foe", "attack")], false), null);
    expect([ids(sulked), at(sulked)]).toEqual([["sulk", "ouch"], [0, 0.6]]);
  });

  it("sounds a special's launch at its start and its blow when it lands", () => {
    const moments = arenaMoments(playback([ev("me", "special")], false), null);
    expect([ids(moments), at(moments)]).toEqual([["special", "hit"], [0, 0.2]]);
    const foes = arenaMoments(playback([ev("me", "attack"), ev("foe", "special")], false), null);
    expect([ids(foes), at(foes)]).toEqual([["hit", "special", "ouch"], [0.2, 0.5, 0.7]]);
  });

  it("sounds a parried blow as parry, and a guard of either side", () => {
    const moments = arenaMoments(playback([ev("me", "guard"), ev("foe", "guard"), ev("me", "attack"), ev("foe", "attack", { parried: true, damage: 0 })], false), null);
    expect(ids(moments)).toEqual(["guard", "guard", "hit", "parry"]);
  });

  it("puts the end phrase 0.25 s after the knock-out blow, win when I won and lose when I lost, and none for a fight that goes on", () => {
    const won = arenaMoments(playback([ev("me", "attack", { ko: true })], true), "won");
    expect([ids(won), at(won)]).toEqual([["hit", "win"], [0.2, 0.45]]);
    const lost = arenaMoments(playback([ev("me", "attack"), ev("foe", "attack", { ko: true })], true), "lost");
    expect([ids(lost), at(lost)]).toEqual([["hit", "ouch", "lose"], [0.2, 0.7, 0.95]]);
    const goingOn = arenaMoments(playback([ev("me", "attack")], false), null);
    expect(ids(goingOn)).toEqual(["hit"]);
    const noOver = arenaMoments(playback([ev("me", "attack", { ko: true })], false), null);
    expect(ids(noOver)).toEqual(["hit"]);
  });
});

describe("the cues between two frames", () => {
  const play = playback([ev("me", "guard"), ev("me", "attack"), ev("foe", "attack")], false); // guard at 0, hit at 0.6, ouch at 1.1 (the boundaries below are the moments' own times)
  const [, hit] = arenaMoments(play, null);

  it("takes a moment after `from` and not after `to`: a moment at `to` sounds, a moment at `from` does not repeat", () => {
    expect(arenaCuesBetween(play, null, hit!.at - 0.01, hit!.at)).toEqual(["hit"]);
    expect(arenaCuesBetween(play, null, hit!.at, hit!.at + 0.01)).toEqual([]);
    expect(arenaCuesBetween(play, null, hit!.at - 0.1, hit!.at - 0.01)).toEqual([]);
  });

  it("sounds what lies at the very start in the first frame, which asks from before the round (-1)", () => {
    expect(arenaCuesBetween(play, null, -1, 0.016)).toEqual(["guard"]);
    expect(arenaCuesBetween(play, null, 0, 0.016)).toEqual([]); // a frame that starts at 0 has heard it already
  });

  it("drops a moment found more than 0.25 s after its time: 0.249 and 0.25 s old sound, 0.251 s old does not", () => {
    expect(arenaCuesBetween(play, null, hit!.at - 0.1, hit!.at + 0.249)).toEqual(["hit"]);
    expect(arenaCuesBetween(play, null, hit!.at - 0.1, hit!.at + 0.25)).toEqual(["hit"]);
    expect(arenaCuesBetween(play, null, hit!.at - 0.1, hit!.at + 0.251)).toEqual([]);
  });

  it("sounds each moment of a round exactly once across 60 frames a second, whole, in order", () => {
    const won = playback([ev("me", "guard"), ev("foe", "guard"), ev("me", "special"), ev("foe", "attack", { parried: true, damage: 0 }), ev("me", "attack", { crit: true, ko: true })], true);
    const all = arenaMoments(won, "won");
    const heard: string[] = [];
    let from = -1;
    for (let t = 0.016; t < won.length + 1; t += 1 / 60) {
      heard.push(...arenaCuesBetween(won, "won", from, t));
      from = t;
    }
    expect(ids(all)).toEqual(["guard", "guard", "special", "hit", "parry", "crit", "win"]); // the round's moments, written out (the frames below are checked against them)
    expect(heard).toEqual(ids(all));
    expect(heard.filter((id) => id === "win")).toHaveLength(1);
  });

  it("skips what a stall made stale: a frame that jumps ahead plays only the moments within 0.25 s of it", () => {
    const rounds = playback([ev("me", "attack"), ev("foe", "attack"), ev("me", "attack")], false); // hit 0.2, ouch 0.7, hit 1.2
    expect(arenaCuesBetween(rounds, null, -1, 1)).toEqual([]); // (0.7 is 0.3 old and 0.2 is 0.8 old: both stale; 1.2 has not come)
    expect(arenaCuesBetween(rounds, null, -1, 0.9)).toEqual(["ouch"]); // (0.7 is 0.2 old, 0.2 is 0.7 old)
    expect(arenaCuesBetween(rounds, null, 0.9, 1.3)).toEqual(["hit"]);
  });
});

// Edge 26 (docs/adult-sound-plan.md section 16.5): the real engine on the fake context, the clock moved from frame to frame (60 a second) and each note ended at its stop time as a browser does,
// the cues taken from `arenaCuesBetween` and the pad's word sounded first. A cue the 12-note cap drops whole shows as `false`.
interface Heard {
  id: CueId;
  played: boolean;
  at: number;
}
async function throughEngine(events: BattleEvent[], over: "won" | "lost" | null, pad: CueId | null): Promise<{ heard: Heard[]; peak: number }> {
  const s = setup();
  const engine = createEngine(s.env);
  engine.unlock();
  await Promise.resolve(); // the fake's resume() has finished: the context is running
  const ctx: FakeContext = s.contexts[0]!;
  const ended = new Set<object>();
  const endNotes = (): void => {
    for (const osc of ctx.oscillators) {
      if (ended.has(osc) || osc.stopped.length === 0 || osc.stopped[0]! > ctx.currentTime) continue;
      ended.add(osc);
      osc.onended?.();
    }
  };
  const heard: Heard[] = [];
  let peak = 0;
  const sound = (id: CueId, t: number): void => {
    ctx.currentTime = t;
    s.now.ms = 1000 + Math.round(t * 1000);
    endNotes();
    heard.push({ id, played: engine.play(id), at: t });
    peak = Math.max(peak, engine.voices());
  };
  if (pad !== null) sound(pad, 0); // the pad's word comes as the round starts
  const play = playback(events, over !== null);
  let from = -1;
  for (let frame = 1; frame <= Math.ceil((play.length + 1) * 60); frame++) {
    const t = frame / 60;
    ctx.currentTime = t;
    s.now.ms = 1000 + Math.round(t * 1000);
    endNotes();
    for (const id of arenaCuesBetween(play, over, from, t)) sound(id, t);
    from = t;
  }
  return { heard, peak };
}

describe("the densest rounds through the real engine", () => {
  it("drops no cue to the 12-note cap, apart from the second of two guards inside 70 ms (the same id)", async () => {
    const rounds: Array<[string, BattleEvent[], "won" | "lost" | null, CueId | null, string[]]> = [
      ["both guard, a Perfect pad", [ev("me", "guard"), ev("foe", "guard")], null, "perfect", ["perfect", "guard", "guard"]],
      ["a special that crits and knocks out, a Perfect pad", [ev("me", "special", { crit: true, ko: true })], "won", "perfect", ["perfect", "special", "crit", "win"]],
      ["a guard and a parried special of the foe (the fight goes on)", [ev("me", "guard"), ev("foe", "special", { parried: true, damage: 0 })], null, "perfect", ["perfect", "guard", "special", "parry"]],
      ["the foe's blow, then my crit knocks it out", [ev("foe", "attack"), ev("me", "attack", { crit: true, ko: true })], "won", "good", ["good", "ouch", "crit", "win"]],
    ];
    for (const [name, events, over, pad, ids] of rounds) {
      const { heard, peak } = await throughEngine(events, over, pad);
      expect(heard.map((h) => h.id), name).toEqual(ids);
      const dropped = heard.filter((h) => !h.played).map((h) => h.id);
      expect(dropped, name).toEqual(ids.filter((id, i) => id === "guard" && ids[i - 1] === "guard")); // only the duplicate guard
      expect(peak, name).toBeLessThanOrEqual(12);
    }
  });

  it("holds a round of five events (the rules give two at most, so this is a margin) under 12 notes, apart from the second of two guards inside 70 ms", async () => {
    const events = [ev("me", "guard"), ev("foe", "guard"), ev("me", "special"), ev("foe", "attack", { parried: true, damage: 0 }), ev("me", "attack", { crit: true, ko: true })];
    const { heard, peak } = await throughEngine(events, "won", "perfect");
    expect(heard.map((h) => h.id)).toEqual(["perfect", "guard", "guard", "special", "hit", "parry", "crit", "win"]);
    expect(heard.filter((h) => !h.played).map((h) => [h.id, h.at])).toEqual([["guard", expect.any(Number)]]); // the second guard, and nothing else
    expect(peak).toBeLessThanOrEqual(12); // this round peaks at 5 notes (read 2026-12-10 by setting the bound to -1 and reading the failure; the output was scratch-only), so a cue must grow past the cap by itself to be dropped
  });
});
