// A stand-in for Web Audio that records what the sound engine asks of it (audio/engine.ts). Tests read the calls; nothing is played.
import type { ContextLike, EngineEnv, GainLike, NodeLike, OscLike, ParamLike, StorageLike } from "../src/audio/engine";

export type ParamCall = [fn: "set" | "linear" | "exp" | "cancel", value: number, time: number];

export class FakeParam implements ParamLike {
  calls: ParamCall[] = [];
  setValueAtTime(value: number, time: number): void {
    this.calls.push(["set", value, time]);
  }
  linearRampToValueAtTime(value: number, time: number): void {
    this.calls.push(["linear", value, time]);
  }
  exponentialRampToValueAtTime(value: number, time: number): void {
    this.calls.push(["exp", value, time]);
  }
  cancelScheduledValues(time: number): void {
    this.calls.push(["cancel", 0, time]);
  }
}

export class FakeNode implements NodeLike {
  connectedTo: unknown[] = [];
  disconnects = 0;
  connect(to: unknown): void {
    this.connectedTo.push(to);
  }
  disconnect(): void {
    this.disconnects += 1;
  }
}

export class FakeGain extends FakeNode implements GainLike {
  gain = new FakeParam();
}

export class FakeOsc extends FakeNode implements OscLike {
  type = "";
  frequency = new FakeParam();
  onended: (() => void) | null = null;
  started: number[] = [];
  stopped: number[] = [];
  start(time: number): void {
    this.started.push(time);
  }
  stop(time?: number): void {
    this.stopped.push(time ?? 0);
  }
}

export class FakeContext implements ContextLike {
  currentTime = 0;
  destination = { name: "speakers" };
  state = "suspended";
  resumes = 0;
  suspends = 0;
  oscillators: FakeOsc[] = [];
  gains: FakeGain[] = [];
  compressors: FakeNode[] = [];
  resumeWith: () => Promise<void> = () => Promise.resolve();
  failOscillatorAt: number | null = null; // the nth createOscillator call (1 is the first) throws
  resume(): Promise<void> {
    this.resumes += 1;
    return this.resumeWith().then(() => {
      this.state = "running";
    });
  }
  suspend(): Promise<void> {
    this.suspends += 1;
    this.state = "suspended";
    return Promise.resolve();
  }
  createGain(): FakeGain {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }
  createOscillator(): FakeOsc {
    if (this.failOscillatorAt !== null && this.oscillators.length + 1 === this.failOscillatorAt) throw new Error("no oscillator");
    const osc = new FakeOsc();
    this.oscillators.push(osc);
    return osc;
  }
  createDynamicsCompressor(): FakeNode {
    const node = new FakeNode();
    this.compressors.push(node);
    return node;
  }
}

export function memoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

// A storage that refuses everything, as some private windows do.
export const brokenStorage: StorageLike = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
  removeItem: () => {
    throw new Error("blocked");
  },
};

export interface Setup {
  env: EngineEnv;
  contexts: FakeContext[];
  now: { ms: number };
  page: { hidden: boolean };
  made: { count: number };
}

// An environment whose clock, hidden flag and contexts the test holds. `makeContext` may be replaced.
export function setup(over: { storage?: StorageLike | null; makeContext?: () => ContextLike | null } = {}): Setup {
  const contexts: FakeContext[] = [];
  const now = { ms: 1000 };
  const page = { hidden: false };
  const made = { count: 0 };
  const env: EngineEnv = {
    makeContext:
      over.makeContext ??
      (() => {
        made.count += 1;
        const context = new FakeContext();
        contexts.push(context);
        return context;
      }),
    nowMs: () => now.ms,
    hidden: () => page.hidden,
    storage: over.storage === undefined ? memoryStorage() : over.storage,
  };
  return { env, contexts, now, page, made };
}
