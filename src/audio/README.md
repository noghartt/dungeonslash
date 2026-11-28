# Audio integration

Call `audio.init()` in a trusted gesture. Before that, music selection, intensity and mixer settings are remembered; effects (including old combat hits) are **not** queued.

`director.ts` is a presentation-side interpreter of the sim's event stream. It imports the sim contracts as types; it does not implement or advance combat. The host can use the pure mappings directly when synchronizing a sprite's strike frame, or subscribe once at app boot:

```ts
const detach = attachAudio(appEvents, () => ({
  dungeon: currentRun?.dungeon,
  boss: combat?.context.roomType === 'boss',
  combat,
}));
// When disposing the host (including HMR):
detach();
```

The bus carries `combat` and `run` **batches**, `navigate: { screen }` and action `rejected` notifications. `Cue.delayMs` is relative to the event's presentation time. `combatCue` optionally accepts readonly actor positions/sizes for spatialization; missing info uses the hero-left/enemy-front-right default. `musicFor` returns `null` on overlays to avoid restarting the previous track. For a UI gesture use `const c = ui('rotate'); audio.sfx(c.id, c)`.

## Cost model

- Oscillators, filters, chiff, formants and bow noise remain defined by `patchVoice`. At boot `rank-bank.ts` prints a mono multisample every six semitones at 32 kHz, shared by **all** scores and offline auditions. Held ranks have an 80 ms loop splice and live note-off envelopes. A sampled music note needs a source and one gain; the remaining ambience/sub/drip patches run directly.
- Per-patch dry/wet inputs sum into **one stereo nave per context**; each transport automates dry and wet together. At most two transports are fed at a time, each budgeted for 24 music voices including releases. A third rapid switch retires the oldest transport.
- The effect rack has 16 reusable stereo strips. At capacity, quieter incoming hits are dropped, higher-priority hits can take over a fading tail. A new play never re-synthesizes a sample.
- Performance comparison (local headless Chrome, stereo 32 kHz, 60 s, intensity 1, median of three sequential renders in the same page): `battle` **10.79 → 2.37 s**, `boss` **8.83 → 2.05 s**. The first new `battle` render, including building the shared bank, took 2.93 s. These are offline render costs, not live CPU percentages. Reproduce in `/jukebox.html` by timing `await __jukebox.renderTrack(id, 60, 1)` with `performance.now()`.

`pnpm audio:check --full --max-seconds 180` plots every track through its first loop boundary and every effect. The jukebox's **Director rehearsal** button plays typed fake fight events through the same adapter as the game.
