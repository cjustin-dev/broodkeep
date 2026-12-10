// Runs in the page before the game's own scripts (sound-lib.mjs adds it with addInitScript, after setting window.__SOUND_MODE__). It stands between the game and Web Audio and
// writes down every note the game's own engine schedules, so the checks read what the built app really asked the browser to play. Nothing here is part of the game.
//   "real"   AudioContext is the browser's own (a subclass that records): real state changes, a real resume and suspend, real playing through headless Chromium's null output.
//   "render" a context that only schedules into one OfflineAudioContext, with a clock the script sets (window.__renderClock), so each cue lands in its own slot of one long buffer.
//            window.__soundRender(slots) then renders it and measures every slot (peak, clicks, length, an envelope and a spectrogram for the contact sheet).
//   "throws" new AudioContext() throws. "none" the browser has no AudioContext. (the game must go on in both)
// window.__sound = { mode, contexts, notes, gains }. A note is { ctx, group, type, freq: [[call, ...args]], starts, stops, gain: [[call, ...args]] | null, at }.
(() => {
  const mode = ["render", "throws", "none"].includes(window.__SOUND_MODE__) ? window.__SOUND_MODE__ : "real";
  const RealCtx = window.AudioContext;
  const log = { mode, contexts: [], notes: [], gains: [], group: 0, open: false };
  window.__sound = log;

  // Writes down every AudioParam call the engine makes on `param`, then makes it.
  const spy = (param, calls) => {
    for (const name of ["setValueAtTime", "linearRampToValueAtTime", "exponentialRampToValueAtTime", "cancelScheduledValues"]) {
      const real = param[name].bind(param);
      param[name] = (...args) => {
        calls.push([name, ...args]);
        return real(...args);
      };
    }
  };
  // In render mode nothing plays until the one render at the end, so a note must not be disconnected when the engine thinks it ended: disconnect does nothing there.
  const noDisconnect = (node) => {
    if (mode === "render") node.disconnect = () => undefined;
  };
  const wrapGain = (gain) => {
    noDisconnect(gain);
    const calls = [];
    spy(gain.gain, calls);
    gain.__calls = calls;
    log.gains.push(calls);
    return gain;
  };
  const wrapOsc = (osc, ctxIndex) => {
    // Notes made in one synchronous run (one engine.play) share a group; the next click or tick is another.
    if (!log.open) {
      log.open = true;
      log.group++;
      queueMicrotask(() => {
        log.open = false;
      });
    }
    noDisconnect(osc);
    const rec = { osc, ctx: ctxIndex, group: log.group, type: null, freq: [], starts: [], stops: [], gain: null, at: performance.now() };
    spy(osc.frequency, rec.freq);
    const start = osc.start.bind(osc);
    osc.start = (t) => {
      rec.starts.push(t);
      rec.type = osc.type;
      return start(t);
    };
    const stop = osc.stop.bind(osc);
    osc.stop = (t) => {
      rec.stops.push(t);
      return stop(t);
    };
    const connect = osc.connect.bind(osc);
    osc.connect = (node) => {
      if (node && node.__calls) rec.gain = node.__calls;
      return connect(node);
    };
    log.notes.push(rec);
    return osc;
  };

  if (mode === "none") {
    window.AudioContext = undefined;
    window.webkitAudioContext = undefined;
  } else if (mode === "throws") {
    window.AudioContext = class {
      constructor() {
        throw new Error("no audio here");
      }
    };
  } else if (mode === "real" && RealCtx) {
    class RecCtx extends RealCtx {
      constructor(...args) {
        super(...args);
        this.__i = log.contexts.length;
        log.contexts.push(this);
      }
      createOscillator() {
        return wrapOsc(super.createOscillator(), this.__i);
      }
      createGain() {
        return wrapGain(super.createGain());
      }
    }
    window.AudioContext = RecCtx;
  } else if (mode === "render") {
    const SLOT_RATE = 44100;
    class RenderCtx {
      constructor() {
        this.off = new OfflineAudioContext(1, Math.round(SLOT_RATE * (window.__RENDER_SECONDS__ ?? 150)), SLOT_RATE);
        this.__i = log.contexts.length;
        log.contexts.push(this);
        this.destination = this.off.destination;
        this.state = "running";
      }
      get currentTime() {
        return clockValue;
      }
      resume() {
        return Promise.resolve();
      }
      suspend() {
        return Promise.resolve();
      }
      createOscillator() {
        return wrapOsc(this.off.createOscillator(), this.__i);
      }
      createGain() {
        return wrapGain(this.off.createGain());
      }
      createDynamicsCompressor() {
        return this.off.createDynamicsCompressor();
      }
    }
    window.AudioContext = RenderCtx;

    // The clock the script sets before each cue. Moving it past a note's end tells the engine that note ended (as a real context would), so the voice cap counts what is still sounding.
    let clockValue = 0;
    Object.defineProperty(window, "__renderClock", {
      configurable: true,
      get: () => clockValue,
      set: (value) => {
        clockValue = value;
        for (const rec of log.notes) {
          if (!rec.released && rec.stops.length > 0 && rec.stops[rec.stops.length - 1] <= value) {
            rec.released = true;
            if (typeof rec.osc.onended === "function") rec.osc.onended();
          }
        }
      },
    });

    // In-place radix-2 FFT.
    const fft = (re, im) => {
      const n = re.length;
      for (let i = 1, j = 0; i < n; i++) {
        let bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) {
          [re[i], re[j]] = [re[j], re[i]];
          [im[i], im[j]] = [im[j], im[i]];
        }
      }
      for (let len = 2; len <= n; len <<= 1) {
        const ang = (-2 * Math.PI) / len;
        const wr = Math.cos(ang);
        const wi = Math.sin(ang);
        for (let i = 0; i < n; i += len) {
          let cr = 1;
          let ci = 0;
          for (let j = 0; j < len / 2; j++) {
            const a = i + j;
            const b = a + len / 2;
            const vr = re[b] * cr - im[b] * ci;
            const vi = re[b] * ci + im[b] * cr;
            re[b] = re[a] - vr;
            im[b] = im[a] - vi;
            re[a] += vr;
            im[a] += vi;
            const next = cr * wr - ci * wi;
            ci = cr * wi + ci * wr;
            cr = next;
          }
        }
      }
    };

    // Measures x[a..b) (one slot): the numbers the checks read, and the envelope and spectrogram the contact sheet draws over `drawSec` seconds.
    const analyse = (x, a, b, sr, drawSec) => {
      let peak = 0;
      let maxStep = 0;
      let clipped = 0;
      let firstLive = -1;
      let lastLive = -1;
      let lastAudible = -1;
      for (let i = a; i < b; i++) {
        const v = Math.abs(x[i]);
        if (v > peak) peak = v;
        if (v >= 0.999) clipped++;
        if (v > 1e-6) {
          if (firstLive < 0) firstLive = i;
          lastLive = i;
        }
        if (v > 1e-3) lastAudible = i;
        if (i > a) {
          const step = Math.abs(x[i] - x[i - 1]);
          if (step > maxStep) maxStep = step;
        }
      }
      const env = [];
      const bucket = Math.round(sr * 0.004);
      for (let i = a; i < Math.min(b, a + Math.round(sr * drawSec)); i += bucket) {
        let lo = 0;
        let hi = 0;
        for (let k = i; k < Math.min(i + bucket, b); k++) {
          if (x[k] < lo) lo = x[k];
          if (x[k] > hi) hi = x[k];
        }
        env.push([Math.round(lo * 1e4) / 1e4, Math.round(hi * 1e4) / 1e4]);
      }
      const N = 1024;
      const hop = Math.round(sr * 0.01);
      const spec = [];
      const re = new Float64Array(N);
      const im = new Float64Array(N);
      for (let s = a; s + N <= Math.min(b, a + Math.round(sr * drawSec)); s += hop) {
        for (let k = 0; k < N; k++) {
          re[k] = x[s + k] * (0.5 - 0.5 * Math.cos((2 * Math.PI * k) / (N - 1)));
          im[k] = 0;
        }
        fft(re, im);
        const col = [];
        for (let r = 0; r < 64; r++) {
          let m = 0;
          for (const bin of [2 * r, 2 * r + 1]) m = Math.max(m, Math.hypot(re[bin], im[bin]) / (N / 4));
          const db = 20 * Math.log10(m + 1e-9);
          col.push(Math.max(0, Math.min(255, Math.round(((db + 90) / 90) * 255))));
        }
        spec.push(col);
      }
      return {
        peak,
        maxStep,
        clipped,
        first: firstLive < 0 ? null : { t: (firstLive - a) / sr, v: Math.abs(x[firstLive]) },
        last: lastLive < 0 ? null : { t: (lastLive - a) / sr, v: Math.abs(x[lastLive]) },
        length: lastAudible < 0 ? 0 : (lastAudible - a) / sr,
        env,
        spec,
      };
    };

    // Renders everything scheduled so far, once, and measures each slot [k * slotSec, (k + 1) * slotSec). `drawSecs[k]` is how long slot k is drawn for.
    window.__soundRender = async (slotSec, drawSecs) => {
      const ctx = log.contexts[0];
      if (!ctx) throw new Error("no context was made");
      const buffer = await ctx.off.startRendering();
      const x = buffer.getChannelData(0);
      return drawSecs.map((draw, k) => analyse(x, Math.round(k * slotSec * buffer.sampleRate), Math.round((k + 1) * slotSec * buffer.sampleRate), buffer.sampleRate, draw));
    };
  }
})();
