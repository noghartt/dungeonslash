// Mind & darkness effects (GDD §4.3 stress / afflictions / virtues / traumas, §4.1 Death's Door, §9.1 light bands):
// the public contract. Everything is a post-process on the finished 480 × 270 first-person frame, works on palette
// indices (so every output pixel is a master-palette colour) and is a pure function of (frame, state, light, tMs).

import type { AfflictionId, LightBand, TraumaId, VirtueId } from '../../../../data/ids';
import type { PixelBuffer, Rect } from '../../../pixel/buffer';
import type { RGB } from '../../../pixel/light';

/** One-shot madness spikes. `MIND_STINGER_MS` gives each one's length. */
export const MIND_STINGERS = ['resolve_test', 'affliction_onset', 'virtue_onset', 'heart_attack', 'deaths_door', 'horror', 'whisper', 'flashback'] as const;
export type MindStingerId = (typeof MIND_STINGERS)[number];

/** Length of every stinger (ms). A stinger whose `t0 + length` has passed draws nothing. */
export const MIND_STINGER_MS: Record<MindStingerId, number> = {
  resolve_test: 1100,
  affliction_onset: 1300,
  virtue_onset: 1400,
  heart_attack: 1800,
  deaths_door: 1200,
  horror: 600,
  whisper: 2400,
  flashback: 2200,
};

export interface MindStinger {
  id: MindStingerId;
  /** start, on the same clock as the `tMs` given to `applyMindFx` */
  t0: number;
  seed?: number;
}

/** What the scene knows that the frame cannot tell (blood, bone and gold are found in the frame itself). */
export interface MindCues {
  inCombat?: boolean;
  /** undead in the room (ossophobia grows) */
  undead?: boolean;
  /** the hero is bleeding (hemophobia grows) */
  bleeding?: boolean;
  /** the hero rests / sleeps (night terrors come every few seconds) */
  resting?: boolean;
  /** which arm is gone (phantom limb draws its ghost on that side; default left) */
  lostArm?: 'left' | 'right' | null;
  /** a sprite of what killed the hero last (any palette art); the flashback shows its ghost instead of the hooded executioner */
  killer?: PixelBuffer;
}

/** The hero's mind as the renderer needs it. `mindFxFromSim` builds it from the sim's `Mind`. */
export interface MindFxState {
  /** 0..200 (GDD §4.3) */
  stress: number;
  affliction?: AfflictionId | null;
  virtue?: VirtueId | null;
  traumas?: readonly TraumaId[];
  /** head or torso at 0 HP, or a heart attack */
  deathsDoor?: boolean;
  /** hit points left, 0..1 (default 1): quickens the heart */
  hpPct?: number;
  stingers?: readonly MindStinger[];
  cues?: MindCues;
  /** varies where apparitions appear (use the run seed) */
  seed?: number;
}

/** The run's light as the mind sees it. A bare number is the light meter. */
export interface MindFxLight {
  /** light meter 0..100 (GDD §9.1) */
  level: number;
  /** colour of the hero's light source (tints the edge of the cone) */
  color?: RGB;
  /** screen position of the middle of the hero's light pool (default: a little right of and below the horizon centre) */
  cx?: number;
  cy?: number;
}

export interface MindFxOptions {
  /** the frame's depth buffer (`fpGBuffer().depth`, world units per pixel): apparitions stand behind nearer walls */
  depth?: Float32Array;
  /** rectangles left exactly as they were (HUD plates, when the HUD is already in the frame) */
  protect?: readonly Rect[];
  /** 0..1 strength of everything (accessibility), default 1 */
  intensity?: number;
  /** no shake, warp, tearing or flashes */
  reducedMotion?: boolean;
  /** draw only these effects (catalog, debugging) */
  only?: readonly MindFxId[];
  /** screen row of the horizon when the scene pitches the camera (default HORIZON_Y): figures stand on that floor */
  horizonY?: number;
}

export const STRESS_FX = ['stress_vignette', 'stress_heartbeat', 'stress_desaturate', 'stress_jitter'] as const;
export type StressFxId = (typeof STRESS_FX)[number];
export type DarknessFxId = `dark_${LightBand}`;
export type StingerFxId = `stinger_${MindStingerId}`;

/** Every effect `applyMindFx` can draw. Afflictions, virtues and traumas use their sim ids. */
export type MindFxId = StressFxId | AfflictionId | VirtueId | TraumaId | 'deaths_door' | DarknessFxId | StingerFxId;

export type MindFxKind = 'stress' | 'affliction' | 'virtue' | 'trauma' | 'deaths_door' | 'darkness' | 'stinger';

export interface MindFxInfo {
  id: MindFxId;
  kind: MindFxKind;
  /** what the player sees */
  look: string;
}

/** What the hands should do with the hero's breath and nerves (`mindMotion`). */
export interface MindMotion {
  /** view-model offset in whole pixels: breath bob plus tremor (add to the view model's own idle sway) */
  swayX: number;
  swayY: number;
  /** breath phase −1 (out) .. 1 (in) */
  breath: number;
  /** breaths per second */
  breathHz: number;
  /** lub-dub envelope 0..1 */
  heartbeat: number;
  /** beats per minute */
  bpm: number;
  /** tremor amplitude in pixels (0 = steady) */
  tremor: number;
  /** whole-frame shake `applyMindFx` applies at this time (pixels) */
  shakeX: number;
  shakeY: number;
}
