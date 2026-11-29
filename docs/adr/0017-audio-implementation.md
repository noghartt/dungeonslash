# ADR 0017: Audio implementation — sampled rank bank, one reverb, bounded voices, a single director

* Status: accepted (implements ADR 0003)
* Date: 2026-11-28

## Context

ADR 0003 promised a synthesized score and effects behind a small API. The first synth-per-note design rendered a
60 s battle loop in ≈ 11 s offline and used a node tree per note; with long crossfades and bursts of combat effects
that is not viable live. Several owners also want to start sound (UI, scenes, the shell), which produced double hits
and music restarts. Integration notes: `src/audio/README.md`.

## Decision

* **Sampled rank bank** (`src/audio/rank-bank.ts`). At `init()` each expensive instrument (`organ`, `organ:T` for
  loud organ, `choir`, `viol`, `cello`, `quill`, `drum`, `bell`, `chain`) is printed once from its patch into a mono
  multisample (every 6 semitones, MIDI 24–84, 32 kHz) shared by all scores and offline renders; a note picks the
  nearest sample (≤ a minor third away) and resamples. Sustained ranks are **phase-locked loops** (`loop.ts`: a
  0.9–1.75 s region whose period is an integer number of cycles for each printed pitch, an 80 ms equal-power splice
  at the loop end), so a held note needs one source and one gain. Ambience, sub and drip patches stay live synth.
* **One shared reverb.** A single convolver per context with a generated 3.85 s cathedral impulse response
  (`synth.ts`); every voice sends to it through a per-patch dry/wet input of its transport, which fades dry and wet
  together.
* **Bounded voices.** At most two music transports at once (a third rapid switch retires the oldest), each capped
  at 24 voices including release tails; sound effects play through a rack of 16 reusable stereo strips that drops
  quieter incoming hits and lets louder ones steal fading tails; effects are rendered once into `AudioBuffer`s at
  `init()` and never re-synthesized.
* **Loudness tiers.** Each effect is normalized to a premaster peak by class (`foley.ts`): UI 0.31 (hover 0.2),
  material foley 0.65, combat/gore/`boss_roar` 0.95, before a master compressor (−10 dB threshold, ratio 12).
  `renderSfx` pre-rolls so the compressor has settled, as live playback does (ADR 0010's `audio:check` measures it).
* **Scores** are note data per track (`hymns.ts`, `crypts.ts`, `combat.ts`; four named sections, 32 bars, victory
  and death 16; `score.test.ts` asserts four sections): the sequencer filters notes by `layer ≤ intensity`, so `setIntensity` changes the arrangement of
  `battle` and `boss`, not just the volume. Loops run 28–133 s (the victory loop is the shortest, most others over 60 s).
* **Before a user gesture** nothing sounds: music choice, volumes and intensity are remembered (also in
  `src/app/audio-port.ts`) and applied by `init()`; effects are not queued.
* **The audio director is the single owner** of music, intensity, exploration cues and the error sound
  (`src/audio/director.ts`, attached by `src/app/sound.ts`): `musicFor(screen, where)`, `intensityFor(combat)`,
  `runCue`, and `ui(kind)` for UI gestures. **Combat effects belong to the battle scene**: the director is attached
  with `combatSfx: false` and the scene plays `playCues(combatCue(event, combatants))` *when it animates each
  event*, keeping the returned handle to cancel delayed layers on skip or unmount. Non-animated hosts (the
  jukebox rehearsal) leave `combatSfx` on. One owner per event kind avoids double hits and restarts.

## Consequences

* A 60 s `battle` render fell from 10.8 s to 2.5 s and `boss` from 8.8 s to 2.2 s (offline, headless Chrome; the
  README documents how to reproduce); `init()` pays for printing the bank and 58 effects before music starts.
* Everything is verified by measurement (peak, RMS, LUFS-ish, loop seams, spectrograms, ADR 0010) and by reviewers
  reading note data; **no human has listened to it**. Timbre, mix balance and the loudness tiers are unjudged
  until someone plays it, and the jukebox (`/jukebox.html`) is the place to do it.
* Printing at 32 kHz mono keeps the bank small but caps brightness; the nearest-sample pitch shift colours
  extreme registers.
* Combat sound timing depends on the battle scene doing its part; a scene that forgets `playCues` is silent in fights.

## Drowned Abbey

The map and rooms share a 32-bar, 56 bpm triple-time organ processional in E Dorian (`dungeon_abbey`). Two-bar
waves of staggered pipes rise out of the pedal and recede; a low choir answers the distant bell in the flooded
nave. Drips mark the offbeats rather than a drum. The last pedal overlaps the returning downbeat through the
existing transport. The Abbey uses the shared battle and boss music; the Abbess's phase changes ring a tide
bell over a drowned exhalation. Explicit combat SFX still win over creature cues; room entry uses a splash
instead of the stone footfall. All six new sounds use the existing desk, voice limits and jukebox registry.

Full-loop offline renders (`audio:check --full dungeon_abbey dungeon_ossuary dungeon_cathedral`) measured
−17.6 LUFS for the Abbey, against −21.0 and −17.9 for its neighbours. Its 102.86 s barline step is 0.69× the
local RMS step; sample peak is −5.5 dBFS, with no clipping or seam warning.
