# ADR 0037: Audio v2 — generated music and effects as files, behind a setting, the synth as their fallback

* Status: accepted (amends ADR 0003 and 0017 the way ADR 0036 amends ADR 0002; the public audio API, the director,
  the effect rack, the voice limits, sleep / unlock handling and the offline renders are unchanged)
* Date: 2026-11-30

## Context

ADR 0003 decided that all sound is synthesized in code: no tool to make audio files, and none to review them. The
synth (ADR 0017) is measured but has never been judged by ear, and its timbre is capped by 32 kHz mono printing.
The user approved generated audio files for this work, made with the ElevenLabs API like the fal.ai art of assets
v2 (ADR 0036): an OST in an "8-bit / 16-bit synth gothic" style and "16-bit, PS1-style" effects, with the synth kept
as the per-id fallback and as a "classic" choice in Settings. The shared brief and the contract between the
generation and the runtime workers is `docs/ASSETS_V2.md` § 6 (Audio).

What must not be lost: the stable API (`init`, `playMusic`, `stopMusic`, `sfx`, `setVolume`, `setIntensity`), one
owner per event (the director), bounded voices, the mobile unlock and page sleep (ADR 0027), the jukebox and
`audio:check`, and a game that runs — and whose tests pass — with no audio file present at all.

## Decision

### Audio may come from files

* ADR 0003's "no external audio files" becomes: **audio is synthesized in code or comes from the v2 audio pack**
  under `assets/v2/audio` (Ogg Opus, an `audio.json` index; layout, encoding, loudness and loop rules in
  `docs/ASSETS_V2.md` § 6). Generation goes through `scripts/assets/eleven.py` (budget guard + spend ledger) and the
  pipeline in `scripts/assets/audio/`; provenance per id in `scripts/assets/manifests/audio/`. Raw downloads and
  rejected takes are not committed (`local/assets-v2/audio`). Prompts never name artists, bands, songs or games.
* **The synth stays**, complete, as (a) the other value of a player setting and (b) the fallback of every id the
  pack does not have, of every file that fails to decode (given up for the session) or to fetch (that play only:
  the next request fetches again), and of everything when the browser cannot decode the format (below).
* **Discovered, never named.** `src/audio/pack.ts` globs `/assets/v2/audio/audio.json` (bundled as text) and
  `/assets/v2/audio/**/*.ogg` (URLs: Vite emits them, hashed, into `dist/assets`, so `pnpm build`, preview and the
  Cloudflare deploy ship them like the art's PNGs). The index is trusted for nothing: unknown ids, files it names
  that are not in the pack, bad numbers are dropped or clamped and listed (`__ds.audio().engine.pack.problems`).
  A missing folder or `audio.json` is simply an empty pack. An `.ogg` is never inlined into the JS as a data URL
  (`build.assetsInlineLimit` returns false for them), however short the take.

### Playing the files (`src/audio/index.ts`, `bank.ts`)

* **Nothing is fetched under the legacy set, nor before `init()`** — except the bytes (not the decode) of a track
  asked for before the first gesture. After `init()` under v2 every effect take is fetched and decoded in the
  background, four at a time, and kept: decoded memory is about takes × seconds × 48000 × 4 bytes per channel
  (192 KB per mono second; 100 one-second takes ≈ 19 MB, so it depends on the take lengths the pack ships).
  Until a take is decoded, that play is the synth.
* **Effects**: a random decoded take, never the same take twice in a row when another is decoded, through the same
  16-strip effect rack with the same pitch / gain variation and priority (the index's `gain` multiplies the
  volume). `loop: true` in the index is informational: `audio.sfx` plays one pass, as the synth does today (no
  effect loops in the current API).
* **Music**: one `AudioBufferSourceNode` per transport with `loop`, `loopStart` from the index and
  `loopEnd = duration`, through the music bus, as a transport of the same crossfade machinery as the synth (at
  most two fed at a time; a synth track and a v2 track crossfade into each other). A track is decoded on its first
  `playMusic`; **the previous track plays on while it decodes; if the file is not decoded within 1.5 s
  (`DECODE_GRACE_MS`) that play is the synth** (the decode goes on, so the next play is the file). A file that
  fails to decode is the synth at once. At most three decoded tracks stay resident (`MUSIC_RESIDENT`; ~45 MB per
  2-minute stereo track), one on a coarse-pointer device (`matchMedia('(pointer: coarse)')`: phones and tablets);
  compressed bytes are kept, so a re-decode costs no fetch. The likely next track's bytes are prefetched
  (`NEXT_TRACK`: title → village → ossuary → battle → victory…).
* **Intensity** on a v2 file: `battle` and `boss` (the synth's layered scores) get a lowpass that sweeps from
  ≈6 kHz at intensity 0 to fully open (20 kHz) at 0.5 and above — the default intensity is the file as mixed —
  and a lift of ≈1 dB; other tracks are untouched (as in the synth, where only those two scores have layers). The
  filter's Q is −3.01: WebAudio reads a lowpass Q in dB, and −3.01 dB is the flat (Butterworth) response.
* Sleep, unlock and `init()` idempotence are those of ADR 0027: buffer sources freeze with the suspended clock.

### Browsers that cannot decode Ogg Opus

* Some Safari / iOS versions do not decode Ogg Opus. Before anything of the pack is fetched, the engine decodes
  once an embedded 170-byte Ogg Opus clip of silence (an `OfflineAudioContext` needs no gesture, so this happens
  at load; else with the live context in `init()`, which waits for it before the first track). A rejection (or no
  answer within 3 s) sets `v2Unsupported`: under the v2 set every effect and track is the synth, nothing is
  fetched or decoded, and `audioV2Status()` says `v2Unsupported: true`. Settings → Sound keeps the player's
  choice and says *"Remastered is not supported by this browser — playing Classic"*
  (`settings-sound-unsupported`), through the port's `v2Supported()` (optional) and `soundV2Unsupported`.
  Transcoding a second format (AAC/MP4) for those browsers is left for when they matter.

### The setting

* `Settings.soundSet?: 'legacy' | 'v2'` (additive, optional; absent = **`v2`**, stored only when it is `legacy`;
  `soundSetOf` in `src/app/settings.ts`). Settings → General → **Sound**: *Remastered* / *Classic*
  (`settings-sound-v2`, `settings-sound-legacy`). `?sound=legacy|v2` picks a set for one session (shown as such,
  ended by the player's click), like `?art=`. The audio port carries it (`setSoundSet`, optional) and replays it
  to an engine connected later.
* **Switching needs no reload**: effects switch on their next play; the track playing crossfades (1.2 s) to the
  other set's version when that differs (a track without a file is the synth in both sets).

### Review

* `/jukebox.html` gains a Synth / v2 switch, a ◆ on every id with files, and a listening desk: every take on its
  own button, a loop-seam audition per track (the last 4 s of the file into the first 4 s after `loopStart`), and
  keep / reject verdicts with notes collected as JSON to copy (kept in `localStorage`). `?pack=fixture` loads a
  tiny fixture pack of test tones (`src/dev/jukebox/fixture`) so the v2 path is testable whatever the pack holds
  (`scripts/scenarios/audio-v2.mjs`). The fixture is a local tool: the deploy build (`DS_DEPLOY=1`) aliases
  `src/dev/jukebox/fixture-pack.ts` to a stub, so its files do not ship.
* The offline renders (`renderTrack`, `renderSfx`, `audio:check`) stay synth-only; the files are measured by the
  generation pipeline (loudness, true peak, seams on the decoded Ogg).

## Consequences

* A human can finally judge the sound, take by take; the synth stays the reference and the safety net.
* The build carries the files (Opus: roughly 1–2 MB per track, tens of KB per effect); the game's bundle does not
  grow beyond the index text.
* Timing and tone of a fight's sounds now depend on files the engine cannot tweak; a bad take is fixed by
  regenerating or rejecting it, not by editing a patch.
* The first play of a track on a slow connection may be the synth (1.5 s grace), and the next play the file.
* Players on a browser without Ogg Opus hear the synth whatever they pick, until a second format is shipped.
* AI-generated audio must be disclosed with the art (ADR 0036's provenance; `scripts/assets/manifests/audio/`).
