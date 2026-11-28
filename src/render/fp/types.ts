// First-person 2.5D exploration (docs/explore/first-person/STYLE.md): the shared contract between the fp areas.
//
//   core/       raycaster, floor/ceiling casting, billboards, z-buffer, world-space light + fog, frame compose
//   env/        wall / floor / ceiling textures and prop billboards for both biomes
//   actors/     enemy billboards at the 4 rank distances (+ boss), gibs
//   viewmodels/ the hero's hands and equipped weapons (screen space)
//   fx/         particles, falling-sand fluids (blood drips and pools), gore bursts, fire, fog wisps
//   hud/        exploration / battle HUD and the inventory overlay drawn over the frame
//   scenes/     composed full frames for the catalog
//
// Everything here is DOM-free and deterministic (PixelBuffer + prng from src/render/pixel), so it runs under Vitest.
// Colours are master-palette colours (src/render/pixel/palette.ts); the frame is palette-clamped last.

import type { PixelBuffer } from '../pixel/buffer';
import type { RGB } from '../pixel/light';

/** Internal resolution of the first-person view (integer-scaled ×4 to 1920×1080, ×2 to 960×540). */
export const FP_W = 480;
export const FP_H = 270;
/** Horizontal field of view (radians). */
export const FP_FOV = (70 * Math.PI) / 180;
/** Focal length in screen pixels: a 1-unit-tall thing at distance d is FP_FOCAL / d px tall. */
export const FP_FOCAL = FP_W / 2 / Math.tan(FP_FOV / 2);
/** Texels per world unit (one grid cell = 1 × 1 world units; a cell is ~2 m). Wall / floor tiles are 64 × 64. */
export const TEX = 64;
/** Camera eye height above the floor (world units). */
export const EYE_HEIGHT = 0.5;
/** Default screen row of the horizon (camera pitch as a y-shear; FP_H/2 = 135 is a level gaze, 128 tilts up a
 * hair so vaults read and the bottom HUD deck covers floor, not faces). */
export const HORIZON_Y = 128;

/** Battle: enemy ranks 1..4 become distances in front of the camera (index 0 = rank 1). */
export const RANK_DIST = [1.5, 2.5, 3.5, 4.5] as const;
/** Lateral offset (world units, + = right) per rank so the ranks do not hide each other. */
export const RANK_LANE = [-0.28, 0.3, -0.26, 0.28] as const;
/** Sprite pixels per world unit when a billboard is authored for rank r (1:1 on screen at RANK_DIST[r]). */
export const RANK_PX_PER_UNIT = RANK_DIST.map((d) => FP_FOCAL / d) as unknown as readonly [number, number, number, number];
/** Reference heights (world units): a man is 0.85 (≈1.75 m), a size-2 boss ~1.3–1.6. */
export const HUMAN_HEIGHT = 0.85;

/**
 * A billboard image: props, enemies, gibs, flames. Drawn upright facing the camera, its origin (ox, oy) on the
 * world point (usually between the feet on the floor). `pxPerUnit` says how big it was authored: the renderer
 * scales it by (FP_FOCAL / distance) / pxPerUnit — exactly 1:1 when the sprite was made for that distance.
 */
export interface FpSprite {
  buf: PixelBuffer;
  ox: number;
  oy: number;
  pxPerUnit: number;
  /** 1 byte per pixel of `buf`: pixels left unlit (flames, ghost eyes, glass, embers). */
  emissive?: Uint8Array;
}

/** A wall / floor / ceiling texture (TEX × TEX, or TEX × n·TEX for a tall wall panel). Alpha 0 = see-through. */
export interface FpTexture {
  id: string;
  buf: PixelBuffer;
  emissive?: Uint8Array;
}

/** A light in world space (x, y on the grid, z height above the floor; units = cells). */
export interface FpLight {
  x: number;
  y: number;
  z: number;
  /** distance (world units) where it reaches zero */
  radius: number;
  color: RGB;
  intensity?: number;
  flicker?: number;
  seed?: number;
}

/** Light meter bands (GDD §9.1, src/data/ids.ts LIGHT_BAND_MIN). */
export type FpLightBand = 'radiant' | 'dim' | 'shadowy' | 'dark' | 'pitch_black';
export function lightBand(light: number): FpLightBand {
  if (light >= 76) return 'radiant';
  if (light >= 51) return 'dim';
  if (light >= 26) return 'shadowy';
  if (light >= 1) return 'dark';
  return 'pitch_black';
}

export type Biome = 'ossuary' | 'crimson_cathedral';
