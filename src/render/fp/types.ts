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
/**
 * Lateral offset (world units, + = right) per rank: a fan, so all four ranks read at once. On screen (lane ·
 * FP_FOCAL / RANK_DIST) the ranks stand at about −142, +90, −49 and +14 px from the centre: rank 1 left, rank 3 beside
 * it, rank 4 in the middle, rank 2 right, which leaves the right fifth of the frame to the main-hand view model.
 */
export const RANK_LANE = [-0.62, 0.66, -0.5, 0.18] as const;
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
  // --- assets v2 (ADR 0036): pre-lit generated art in the engine's light; absent on every procedural sprite ---
  /**
   * The sprite is PRE-LIT art (form light and a rim painted in), not flat albedo: this much of its own light
   * survives the relight, 0 (default: none) … 1. The renderer softens the relight for its pixels (fp/core
   * compose `bakedBins`) so a dark room dims it without crushing its painted values into two steps, and a
   * torch pool lifts it without bleaching them into one.
   */
  baked?: number;
  /** its emissive pixels throw a small halo of their own colour on what is around them (fp/core glow) */
  glow?: boolean;
  /** lights the sprite carries (eye glow, a lantern in a fist): the staging adds them to the scene's lights */
  lights?: readonly FpSpriteLight[];
}

/** A light carried by a sprite: unit offsets from its origin (+ right on screen, + up). */
export interface FpSpriteLight {
  right: number;
  up: number;
  color: RGB;
  /** cells */
  radius: number;
  intensity?: number;
  flicker?: number;
}

/** A wall / floor / ceiling texture (TEX × TEX, or TEX × n·TEX for a tall wall panel). Alpha 0 = see-through. */
export interface FpTexture {
  id: string;
  buf: PixelBuffer;
  emissive?: Uint8Array;
  /**
   * assets v2 (ADR 0036): painted art from the pack, not a procedural tile. The procedural weathering passes
   * (fp/env `aged`: darkening, tool marks, bay seams) leave it as it was painted.
   */
  authored?: boolean;
  /**
   * assets v2 (ADR 0036): an animated tile (water, a flame in a niche). Every frame of it — frame 0 is `buf` /
   * `emissive` again — all of the tile's own size; the renderer shows the frame of the scene's time at `fps`
   * (fp/core `compileFpMap(map, tMs)`). Absent: a still.
   */
  frames?: readonly { buf: PixelBuffer; emissive?: Uint8Array }[];
  /** frames per second of `frames` (default 8) */
  fps?: number;
  /** assets v2: its emissive texels throw the halo of fp/core glow on what is around them (like `FpSprite.glow`) */
  glow?: boolean;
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

/**
 * A particle in world space (droplet, ember, spark, bone chip, dust). Drawn z-buffered as a square of
 * `size` pixels at distance 1 (scaled by 1/d, at least 1 px). `streak` draws a 1 px trail back along the velocity.
 */
export interface FpPoint {
  x: number;
  y: number;
  z: number;
  color: number;
  /** pixel size at distance 1 (default 3); the renderer draws max(1, round(size / d)) px */
  size?: number;
  emissive?: boolean;
  /** world-space velocity × trail time, for a streak of `color` toward (x - sx, y - sy, z - sz) */
  streak?: readonly [number, number, number];
}

/** Side of a wall face, by the direction its normal points (a face of cell (cx, cy) seen from the north is 'n'). */
export type WallSide = 'n' | 's' | 'e' | 'w';

/**
 * Persistent decals (blood, wax, soot), sampled over the textures by the renderer and written by the fx layer.
 * floor / ceiling: one buffer covering the whole map at TEX texels per cell (w = map.w·TEX, h = map.h·TEX).
 * walls: per face, TEX wide × (wallHeight·TEX) tall, texel (0,0) at the face's left top as seen from outside.
 */
export interface FpDecals {
  floor?: import('../pixel/buffer').PixelBuffer;
  wall?: Map<string, import('../pixel/buffer').PixelBuffer>;
  /**
   * These are stains (blood, ichor: the gore world's grids), not drawn marks: where a texel is seen magnified
   * (close to the eye) the renderer works its exposed edges — corners rounded, sides bitten unevenly — so a splash
   * has the irregular lip of a liquid instead of showing its texels as squares. Off for painted decals (a contact
   * shadow, a rune), which are drawn texel-exactly.
   */
  soft?: boolean;
  /**
   * A second set under this one (same layout): where this set has nothing, the one under shows. The live gore of
   * a fight lies over the room's own painted floor (seam shadows, old stains) without either being copied.
   */
  under?: FpDecals;
}
/** Key of a wall face decal: `${cx},${cy},${side}` (cx, cy = the solid cell). */
export const wallKey = (cx: number, cy: number, side: WallSide): string => `${cx},${cy},${side}`;
