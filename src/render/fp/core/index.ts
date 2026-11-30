// First-person 2.5D renderer core (docs/explore/first-person/STYLE.md §3–5): a deterministic, DOM-free software
// renderer at 480 × 270 into a PixelBuffer.
//
//   raycast walls (tile stacks, thin doors / gates, see-through texels)  ─┐
//   floor + ceiling casting (per-cell textures, floor / wall decals)      ├─▶ G-buffer: albedo, depth, normal class,
//   billboards (1:1 at their authored distance) + point particles        ─┘            emissive mask, actor mask
//   world-space stepped lights (+ wall shadows) ─▶ light buffer (a LightMap's rgb)
//   compose: material-preserving relight (= LightMap.apply, actor light floor) + stepped distance fog + palette
//   clamp in one pass                                                     ─▶ every pixel is a master-palette colour
//
// Usage
//
//   import { buildFpMap, renderFpFrame, heroLight, ambientFor, FOG, FACING, ahead } from '../core';
//   import { LIGHT } from '../../pixel/light';
//   import { RANK_DIST, RANK_LANE, RANK_PX_PER_UNIT } from '../types';
//
//   const map = buildFpMap({
//     rows: ['#######',
//            '#.....#',          // '.' = open cell with the default floor / ceiling
//            '#..G..#',
//            '#######'],
//     legend: { '#': { wall: [dadoTile, brickTile] },                    // tiles bottom → up, last one repeats
//               G: { thin: { axis: 'y', wall: gateTile, open: 0 } } },   // thin wall across the corridor
//     floor: flagstones, ceiling: vault, wallHeight: 1.25,
//   });
//   const camera = { x: 1.5, y: 1.5, angle: FACING.e };                  // eye EYE_HEIGHT, horizon HORIZON_Y
//   const foe = ahead(camera, RANK_DIST[0], RANK_LANE[0]);               // rank 1 spot in front of the camera
//   const hero = heroLight(run.light, camera, tMs);                      // null at light 0
//   const { frame, stats } = renderFpFrame({
//     map, camera,
//     sprites: [{ sprite: skeletonRank1 /* pxPerUnit = RANK_PX_PER_UNIT[0] */, x: foe.x, y: foe.y, actor: true }],
//     points: droplets,                                                   // FpPoint[] from the fx layer
//     lights: [...(hero ? [hero] : []), { x: 3.5, y: 1.12, z: 0.7, radius: 3.2, color: LIGHT.torch, intensity: 1.5, flicker: 0.12, seed: 3 }],
//     ambient: ambientFor(run.light), fog: FOG.ossuary, decals, tMs,
//   });
//   putBuffer(ctx, frame);        // or draw view models / HUD into `frame` first (palette colours only)
//
// Notes for callers
//   * `frame` is the renderer's own buffer unless you pass `out`; it is overwritten by the next call. Draw view
//     models / HUD into it afterwards with palette colours only (the frame is already palette-clamped).
//   * The G-buffer of the last frame stays available: `fpGBuffer()` (albedo, depth, normal class, emissive / actor
//     masks, per-column wall depth), `fpDepthAt(x, y)`, `fpLightAt(x, y)` (RGB multiplier, e.g. to light a view
//     model like the scene); `project()` / `unproject()` map between world and screen, so the HUD can pin plates
//     to enemies (`project(x, y, 0.95, camera)`) and the fx layer can test particles against the depth.
//   * World axes: +x east, +y south (ASCII rows), +z up, floor at z 0; camera angle 0 = east, π/2 = south
//     (`FACING`); `ahead(camera, forward, right)` gives the battle rank spots.
//   * Billboards: scale = (FP_FOCAL / depth) / sprite.pxPerUnit — a sprite authored for RANK_PX_PER_UNIT[r] at
//     RANK_DIST[r] is copied 1:1. Walls clip them (per pixel through gates); floors never do. Sprite alpha is 0 or
//     opaque; `dither` (Bayer stipple) and `alpha` (blended fog wisps) are the two ways to fade.
//   * Lights: plain `FpLight`s; `FpLightEx` adds `falloff` (default 1.4; ~1.8 = tight torch core, ~0.8 = broad hero
//     light) and `shadow: false`. Intensity ~1.3–1.5 with LIGHT.torch makes the warm tan pool (the relight's
//     fire-lit-stone hop needs light > 1.08); keep a light ≥ 0.05 cells off the wall it hangs on, in an open cell.
//     Walls and closed doors cast shadows; gates and raised doors do not; sprites neither cast nor block.
//   * Doors: mutate `thinWallAt(map, cx, cy)!.open` (0 closed … 1 slid up). After editing texture pixels call
//     `invalidateFpMap(map)`.
//   * Wall faces (textures AND decals, tested for all four sides): north = −y; `wallKey(cx, cy, side)`, side = the
//     direction of the face normal. Texel u, 0 = left as seen standing in front of the face:
//         'n' u = (cx + 1 − x)·TEX     's' u = (x − cx)·TEX     'e' u = (cy + 1 − y)·TEX     'w' u = (y − cy)·TEX
//     v = (wallHeight − z)·TEX, 0 = top of the wall. Thin walls use their own cell and the side they are seen from;
//     a raised door carries its texture and decal up with it (v = (wallHeight − z + open·ceilingHeight)·TEX).
//     Floor decal texel = (x·TEX, y·TEX) in one map.w·TEX × map.h·TEX buffer. Decal buffers are read live every frame.
//   * Everything is a function of the inputs: same scene + same tMs = same pixels (tested).
//   * Cost (480 × 270, test hall, 5 lights): ~5 ms in Node, ~6 ms per catalog draw in headless Chrome.

import { PixelBuffer } from '../../pixel/buffer';
import { AMBIENT_ACTOR_FLOOR, LightMap, type RGB } from '../../pixel/light';
import { FP_H, FP_W, type FpDecals, type FpLight, type FpPoint } from '../types';
import { viewOf, type FpCamera, type FpView } from './camera';
import { composeFrame, createComposeScratch, type FpComposeScratch } from './compose';
import type { FpFog } from './fog';
import { clearGBuffer, createGBuffer, type FpGBuffer } from './gbuffer';
import { createGlowScratch, glowPass, type FpGlowScratch } from './glow';
import { createLightScratch, lightWorld, type FpLightScratch, type FpLightingOptions } from './light';
import { compileFpMap, type FpMap } from './map';
import { createHitBuffer, type FpHitBuffer } from './raycast';
import { createSpriteScratch, drawBillboards, drawPoints, type FpBillboard, type FpSpriteScratch } from './sprites';
import { rasterFlats, rasterWalls } from './world';

export * from './camera';
export * from './compose';
export * from './fog';
export * from './gbuffer';
export * from './glow';
export * from './light';
export * from './map';
export * from './raycast';
export type { FpBillboard } from './sprites';

/** Everything one frame shows. */
export interface FpScene {
  map: FpMap;
  camera: FpCamera;
  /** billboards in any order (the renderer sorts them back to front) */
  sprites: readonly FpBillboard[];
  /** point particles (droplets, embers, chips) */
  points?: readonly FpPoint[];
  /** world-space lights (include `heroLight(...)` yourself) */
  lights: readonly FpLight[];
  /** ambient light multiplier (`ambientFor(light)`, or AMBIENT.* from src/render/pixel/light.ts) */
  ambient: RGB;
  /** distance fog (`FOG.ossuary`, `FOG.crimson_cathedral`, `FOG.none`) */
  fog: FpFog;
  /** persistent floor / wall decals written by the fx layer */
  decals?: FpDecals;
  /** animation time (light flicker) */
  tMs: number;
  /** actors (billboards with `actor: true`) never sink below AMBIENT_ACTOR_FLOOR (default true) */
  actorLightFloor?: boolean;
  /** light banding and wall shadows (defaults: 6 bands, edge 0.25, shadows on) */
  lighting?: FpLightingOptions;
  /** skip lighting and fog: the fully lit albedo, palette-clamped (debug / texture review) */
  unlit?: boolean;
  // --- assets v2 (ADR 0036) ---
  /**
   * Screen-space light passes, run in order after the world light and the emissive halos and before the compose
   * (relight + fog + palette clamp): each may read the G-buffer and add to the light buffer. THE HOOK for god
   * rays, auras, light shafts and border glows — what they add is relit on every material's own ramp and fogged
   * like any light, so it cannot leave the palette.
   */
  passes?: readonly FpPass[];
  /** a painted vista shown where the frame looks at nothing (fp/core compose `backdrop`) */
  backdrop?: PixelBuffer;
}

/** A screen-space light pass: `rgb` is the frame's light buffer (w·h·3 multipliers, row-major), free to add to. */
export type FpPass = (g: FpGBuffer, rgb: Float32Array, view: FpView, tMs: number) => void;


export interface FpFrameStats {
  /** total time of the call */
  ms: number;
  /** raycast + walls + floor / ceiling casting */
  msWorld: number;
  /** billboards + points */
  msSprites: number;
  /** world-space light pass (ambient + stepped lights + shadow maps) */
  msLight: number;
  /** relight + fog + palette clamp */
  msCompose: number;
  /** screen columns cast */
  columns: number;
  spritesDrawn: number;
  pointsDrawn: number;
  /** lights that reached the frame */
  lightsUsed: number;
}

export interface FpFrame {
  frame: PixelBuffer;
  stats: FpFrameStats;
}

const UNLIT_FOG: FpFog = { start: 1e8, end: 2e8, max: 0, floor: 0 };

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : 0);

/** A renderer instance owns every per-frame buffer (G-buffer, light buffer, scratch); `renderFpFrame` uses one shared instance. */
export class FpRenderer {
  readonly w: number;
  readonly h: number;
  readonly g: FpGBuffer;
  readonly lightMap: LightMap;
  readonly frame: PixelBuffer;
  /** the view of the last rendered frame */
  readonly view: FpView;
  private readonly rayDx: Float64Array;
  private readonly rayDy: Float64Array;
  private readonly hits: FpHitBuffer = createHitBuffer();
  private readonly sprites: FpSpriteScratch;
  private readonly light: FpLightScratch;
  private readonly compose: FpComposeScratch;
  private glow: FpGlowScratch | undefined;
  private readonly stats: FpFrameStats = { ms: 0, msWorld: 0, msSprites: 0, msLight: 0, msCompose: 0, columns: 0, spritesDrawn: 0, pointsDrawn: 0, lightsUsed: 0 };

  constructor(w = FP_W, h = FP_H) {
    this.w = w;
    this.h = h;
    this.g = createGBuffer(w, h);
    this.lightMap = new LightMap(w, h);
    this.frame = new PixelBuffer(w, h);
    this.view = viewOf({ x: 0, y: 0, angle: 0 }, w, h);
    this.rayDx = new Float64Array(w);
    this.rayDy = new Float64Array(w);
    this.sprites = createSpriteScratch(w);
    this.light = createLightScratch(w, h);
    this.compose = createComposeScratch(w);
  }

  /** Render `scene` into `out` (or the renderer's own frame buffer). The returned stats object is reused. */
  render(scene: FpScene, out?: PixelBuffer): FpFrame {
    const t0 = now();
    const { w, h, g, rayDx, rayDy } = this;
    const frame = out ?? this.frame;
    if (frame.w !== w || frame.h !== h) throw new Error(`fp frame buffer must be ${w}x${h}`);
    const map = scene.map;
    // (assets v2: animated tiles are set to the frame of the scene's time here, once per frame)
    const cm = compileFpMap(map, scene.tMs);
    const view = viewOf(scene.camera, w, h, this.view);
    for (let x = 0; x < w; x++) {
      const k = (x + 0.5 - w / 2) / view.focal;
      rayDx[x] = view.fx + view.rx * k;
      rayDy[x] = view.fy + view.ry * k;
    }
    clearGBuffer(g);
    rasterWalls(g, map, cm, view, scene.decals, this.hits, rayDx, rayDy);
    rasterFlats(g, map, cm, view, scene.decals, rayDx, rayDy);
    const t1 = now();
    const spritesDrawn = drawBillboards(g, view, scene.sprites, this.sprites);
    const pointsDrawn = scene.points && scene.points.length > 0 ? drawPoints(g, view, scene.points) : 0;
    const t2 = now();
    let lightsUsed = 0;
    const stats = this.stats;
    if (!scene.unlit) {
      lightsUsed = lightWorld(g, view, map, cm, scene.lights, scene.ambient, scene.tMs, this.lightMap.rgb, rayDx, rayDy, this.light, this.hits, scene.lighting);
      // v2: halos of glowing emissives, then the scene's own screen-space light passes (nothing to do, and no
      // cost, in a frame of procedural art)
      if (g.glowY0 <= g.glowY1) glowPass(g, this.lightMap.rgb, (this.glow ??= createGlowScratch(w, h)));
      if (scene.passes) for (const pass of scene.passes) pass(g, this.lightMap.rgb, view, scene.tMs);
    }
    const t3 = now();
    composeFrame(frame.data, g, view, this.lightMap.rgb, scene.unlit ? UNLIT_FOG : scene.fog, scene.ambient, rayDx, rayDy, this.compose, {
      actorFloor: scene.actorLightFloor === false ? null : AMBIENT_ACTOR_FLOOR,
      unlit: scene.unlit === true,
      ...(scene.backdrop ? { backdrop: scene.backdrop } : {}),
    });
    const t4 = now();
    stats.ms = t4 - t0;
    stats.msWorld = t1 - t0;
    stats.msSprites = t2 - t1;
    stats.msLight = t3 - t2;
    stats.msCompose = t4 - t3;
    stats.columns = w;
    stats.spritesDrawn = spritesDrawn;
    stats.pointsDrawn = pointsDrawn;
    stats.lightsUsed = lightsUsed;
    return { frame, stats };
  }

  /** Depth (perpendicular distance, world units) of the last frame at a pixel; FAR_DEPTH for void / off-screen. */
  depthAt(x: number, y: number): number {
    x = Math.floor(x);
    y = Math.floor(y);
    return x < 0 || y < 0 || x >= this.w || y >= this.h ? 1e9 : this.g.depth[y * this.w + x]!;
  }

  /** RGB light multiplier of the last frame at a pixel (for lighting view models / particles by hand). */
  lightAt(x: number, y: number): RGB {
    return this.lightMap.at(x, y);
  }
}

let shared: FpRenderer | undefined;

/** The shared FP_W × FP_H renderer used by `renderFpFrame` (created on first use). */
export function fpRenderer(): FpRenderer {
  return (shared ??= new FpRenderer());
}

/**
 * Render one first-person frame. Reuses every buffer between calls (no per-frame allocation beyond a few small
 * objects); without `out` the returned `frame` is the renderer's own buffer, valid until the next call.
 */
export function renderFpFrame(scene: FpScene, out?: PixelBuffer): FpFrame {
  return fpRenderer().render(scene, out);
}

/** G-buffer of the last `renderFpFrame` call (albedo, depth, normal class, emissive / actor masks, column depth). */
export function fpGBuffer(): FpGBuffer {
  return fpRenderer().g;
}

/** Depth of the last frame at a pixel (see FpRenderer.depthAt). */
export function fpDepthAt(x: number, y: number): number {
  return fpRenderer().depthAt(x, y);
}

/** Light multiplier of the last frame at a pixel. */
export function fpLightAt(x: number, y: number): RGB {
  return fpRenderer().lightAt(x, y);
}

/** The last frame's light buffer (w·h·3 RGB multipliers, row-major) for debug views. */
export function fpLightBuffer(): Float32Array {
  return fpRenderer().lightMap.rgb;
}
