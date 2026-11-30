# Audio integration

Call `audio.init()` in a trusted gesture. Before that, music selection, intensity and mixer settings are remembered; effects (including old combat hits) are **not** queued.

On phones (ADR 0027) the host keeps offering gestures: `audio.init()` is idempotent and resumes a context that is not `running` — one created outside an event the browser counts as a user activation (a touch's `pointerdown` does not; `touchend` / `click` do), or one iOS left `interrupted`. `audio.state()` is `'none'` before `init()`, then the AudioContext's state. `audio.suspend()` / `audio.resume()` say what the host WANTS — silence while the page is hidden, sound while it is visible — and `sleep.ts` (`SleepControl`) reconciles the context with that wish on every `statechange`: `resume()` and `suspend()` of an AudioContext settle later, so a page hidden again before a pending resume lands (or a gesture's resume landing on a locked phone) is suspended the moment it does (nothing sounds, the transports' clocks stand still). A context that never ran is left to its first gesture. `src/app/lifecycle.ts` calls all three.

`director.ts` is a presentation-side interpreter of the sim's event stream. It imports the sim contracts as types; it does not implement or advance combat. The host can use the pure mappings directly when synchronizing a sprite's strike frame, or subscribe once at app boot:

```ts
const detach = attachAudio(appEvents, () => ({
  dungeon: currentRun?.dungeon,
  boss: combat?.context.roomType === 'boss',
  combat,
}), audio, { combatSfx: false });
// When disposing the host (including HMR):
detach();
```

**One owner per combat event.** With the option above the app bus sets music and intensity but does not fire combat SFX at resolve time. The battle scene calls `playCues(combatCue(event, combat.combatants))` **when it animates that event**; keep the returned cancellation callback to cancel delayed layers on skip/unmount. For non-animated hosts (such as the jukebox rehearsal), leave `combatSfx` enabled and never replay those events in a second handler.

The bus carries `combat` and `run` **batches**, `navigate: { screen }` and action `rejected` notifications. `Cue.delayMs` is relative to the event's presentation time. `combatCue` optionally accepts readonly actor positions/sizes for spatialization; missing info uses the hero-left/enemy-front-right default. `musicFor` returns `null` on overlays to avoid restarting the previous track. For a UI gesture use `const c = ui('rotate'); audio.sfx(c.id, c)`.

## Cost model

- Oscillators, filters, chiff, formants and bow noise remain defined by `patchVoice`. At boot `rank-bank.ts` prints a mono multisample every six semitones at 32 kHz, shared by **all** scores and offline auditions. Held ranks have an 80 ms loop splice and live note-off envelopes. A sampled music note needs a source and one gain; the remaining ambience/sub/drip patches run directly.
- Per-patch dry/wet inputs sum into **one stereo nave per context**; each transport automates dry and wet together. At most two transports are fed at a time, each budgeted for 24 music voices including releases. A third rapid switch retires the oldest transport.
- The effect rack has 16 reusable stereo strips. At capacity, quieter incoming hits are dropped, higher-priority hits can take over a fading tail. A new play never re-synthesizes a sample.
- Performance comparison (local headless Chrome, stereo 32 kHz, 60 s, intensity 1, median of three sequential renders in the same page): `battle` **10.79 → 2.46 s**, `boss` **8.83 → 2.22 s**. The first new `battle` render, including building the shared bank, took 3.09 s. These are offline render costs, not live CPU percentages. Reproduce in `/jukebox.html` by timing `await __jukebox.renderTrack(id, 60, 1)` with `performance.now()`.

`pnpm audio:check --full --max-seconds 180` plots every track through its first loop boundary and every effect. The jukebox's **Director rehearsal** button plays typed fake fight events through the same adapter as the game.

## Audio v2: the generated files (ADR 0037)

The contract (layout, `audio.json`, encoding, loudness, loops) is `docs/ASSETS_V2.md` § 6. The runtime:

- `pack.ts` discovers the pack with Vite globs (`/assets/v2/audio/audio.json` as text, `/assets/v2/audio/**/*.ogg` as URLs) and sanitizes the index; nothing in code names a file. No `audio.json` = an empty pack = the synth everywhere.
- `bank.ts` (`SampleBank`) fetches once (bytes kept), decodes once, keeps every effect take and the last three decoded tracks (one on a coarse-pointer device); a file that fails to decode is given up for the session, a failed fetch is tried again on the next request.
- `index.ts`: `audio.setSoundSet('legacy' | 'v2')` (the app calls it from `Settings.soundSet` through the port, `?sound=` overrides it for a session). Under `v2`, `audio.sfx(id)` plays a random decoded take (no repeat) through the same effect rack, and `playMusic(id)` plays the file as a looping `AudioBufferSourceNode` (`loopStart` from the index, `loopEnd` = duration) in a transport of the same crossfade machinery. A track not decoded within `DECODE_GRACE_MS` (1.5 s) plays the synth for that play; the previous track plays on while waiting. `setIntensity` opens a lowpass (≈6 kHz → open from 0.5, flat Q) and lifts ≈1 dB on `battle` / `boss` files. Switching the set crossfades the current track (1.2 s) and switches effects on their next play. A browser that cannot decode Ogg Opus (probed once with an embedded silent clip, `audio.v2Supported()`) plays the synth under either set and fetches nothing (`v2Unsupported` in the status; Settings → Sound says so).
- Debug: `audio.status()` / `audioV2Status()` (`__ds.audio().engine` in the game, `__jukebox.v2()` in the jukebox): the pack and its problems, what is decoded, what is playing and where the last effect and track came from.
- Jukebox: the Synth / v2 switch, ◆ on ids with files, section 04 plays each take (`playTake`), each loop seam (`auditionSeam`: the last 4 s of the file into the first 4 s after `loopStart`) and collects keep / reject verdicts. `/jukebox.html?pack=fixture` swaps in the fixture of `src/dev/jukebox/fixture` (test tones; local builds only — `DS_DEPLOY=1` aliases `fixture-pack.ts` to a stub), which `scripts/scenarios/audio-v2.mjs` uses to prove the decode-and-play path in headless Chrome.
- The offline renders (`renderTrack`, `renderSfx`, `pnpm audio:check`) stay synth-only.
