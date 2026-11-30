# ADR 0003: Procedural audio with WebAudio (music sequencer + synthesized SFX)

* Status: accepted (amended by ADR 0037: music and effects may also come from the generated v2 audio pack; this
  synth stays as the legacy set and as the fallback of every id)
* Date: 2026-11-28

## Context

Same constraint as art: no external audio files. The mood needs gothic organ, choir, harpsichord, bells, strings,
drums and visceral gore SFX.

## Decision

* `src/audio/` contains a small **synth engine** on WebAudio: oscillators, noise, filters, envelopes, convolution
  reverb with a generated impulse response (cathedral), waveshaper distortion, simple formant filters (choir).
* **Instruments** are patches built from those primitives; **music** is note data (patterns + arrangement) played by
  a look-ahead **sequencer**; tracks crossfade. Ambient layers (drips, wind, distant whispers) are generative.
* **SFX** are synthesized once into `AudioBuffer`s (OfflineAudioContext) at boot and played with small random
  pitch/gain variation.
* Public API (stable): `audio.init()` (after a user gesture), `audio.playMusic(trackId, {fadeMs})`,
  `audio.stopMusic()`, `audio.sfx(sfxId, {volume, pitch, pan})`, `audio.setVolume('master'|'music'|'sfx', v)`,
  `audio.setIntensity(0..1)` (battle layering).
* Track IDs: `title, village, dungeon_ossuary, dungeon_cathedral, battle, boss, victory, death, dungeon_abbey`.
* SFX IDs: `ui_click, ui_hover, ui_open, ui_close, ui_error, item_pickup, item_drop, item_rotate, item_equip,
  coins, purchase, sell, door_creak, footsteps_stone, torch_ignite, torch_crackle, chest_open, trap_spring,
  curio_search, swing_light, swing_heavy, hit_flesh, hit_armor, hit_bone, block_shield, parry, crit_hit, gunshot,
  reload, blood_splatter, gore_squelch, dismember, bone_crunch, decapitate, hero_pain, hero_death, monster_growl,
  monster_screech, skeleton_rattle, rat_squeal, spell_fire, spell_frost, spell_shock, spell_holy, spell_blood,
  spell_occult, heal, buff, debuff, stress_heartbeat, affliction_sting, virtue_chime, deaths_door, death_bell,
  level_up, boss_roar, victory_sting, descend, sfx_water_drip, sfx_splash_step, sfx_eel_lash, sfx_drown_gurgle,
  sfx_tide_bell`.
* `/jukebox.html` plays every track and SFX for review.

## Consequences

* No asset pipeline, tiny bundle, everything tweakable in code.
* Audio quality relies on careful synthesis; the audio owner reviews by listening via the jukebox (and by
  rendering waveforms/spectrograms to PNG when a human is not available).
