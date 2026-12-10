Synthesized sound effects made with the Web Audio API. No sound files. The plan is docs/adult-sound-plan.md.

- `../data/sounds.ts`: every cue as data (notes, waves, the numbers). Change a sound there.
- `plan.ts`: turns a cue and the creature's stage into notes with real frequencies and times. Pure, so the tests read it exactly.
- `engine.ts`: plays a plan on a Web Audio context. It owns the first-touch unlock, the mute switch (saved on this device), the same-cue gap, the voice cap and every error: it never throws.
- `cue.ts`: `cue("eat")`, the one call the game makes. It does nothing unless a sink is installed, so game rules and tests never touch audio.
- `listen.ts`: turns two snapshots of a save into the one cue the clock deserves (a call began, it fell asleep, it woke, it died), and stays silent for time nobody watched.
- `index.ts`: installs the engine in the browser (main.tsx) and listens for touches and for the page being hidden.
- `arena.ts`: which cues belong to a stretch of an arena round, from the round's own laid-out times (`arenaCuesBetween`). Pure; the Stage frame plays what it returns.
- `sites.ts`: the tables and the one word test that turn a judged tap, a training result or the timing pad's word into a cue.
