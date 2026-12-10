// Puts the sound engine into the browser: makes it, installs it as the sink `cue()` talks to, and listens for the first touch (browsers keep sound off until
// the player has touched the page) and for the page being hidden or shown. Called once, from main.tsx. Everything the engine does is in audio/engine.ts.
import { setSink } from "./cue";
import { createEngine } from "./engine";
import type { ContextLike, Engine, StorageLike } from "./engine";

let engine: Engine | null = null;

// The browser's storage for this device, or null when it refuses (some private windows do).
function deviceStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function installSound(): Engine {
  if (engine) return engine;
  const made = createEngine({
    makeContext: () => {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      return Ctor ? (new Ctor() as unknown as ContextLike) : null;
    },
    nowMs: () => performance.now(),
    hidden: () => document.visibilityState === "hidden",
    storage: deviceStorage(),
  });
  setSink((id, voice) => {
    made.play(id, voice);
  });
  // Every touch and key press wakes the engine (the first makes it; a later one brings back a context the browser stopped). A finger counts as a touch on
  // `pointerup` in some browsers and on `pointerdown` in others, so both ask.
  const wake = (): void => made.unlock();
  for (const type of ["pointerdown", "pointerup", "keydown"]) window.addEventListener(type, wake, { capture: true });
  document.addEventListener("visibilitychange", () => made.onVisibility(document.visibilityState === "hidden"));
  engine = made;
  return made;
}

// The installed engine, or null before `installSound()` (and in the tests): the Settings switch reads it.
export function soundEngine(): Engine | null {
  return engine;
}
