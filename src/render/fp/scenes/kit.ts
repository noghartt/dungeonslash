// Scene kit: what every composed frame shares. A `Stage` collects billboards / points / lights for one frame of a
// map seen from a camera at a light-meter value, sizing every prop for its distance (1:1 blits), dimming fixtures
// by light band (STYLE.md §5), converting the fx layer's output to the renderer's types; then view models and the
// HUD go over the rendered frame.

import type { PixelBuffer } from '../../pixel/buffer';
import { LIGHT, type RGB } from '../../pixel/light';
import { quantize } from '../../pixel/post';
import { relightColor } from '../../pixel/relight';
import { FP_FOCAL, FP_H, HORIZON_Y, RANK_DIST, RANK_LANE, TEX, lightBand, type FpDecals, type FpLight, type FpLightBand, type FpPoint, type FpSprite, type WallSide } from '../types';
import { ahead, ambientFor, heroLight, project, type FpBillboard, type FpCamera, type FpFog, type FpLightEx, type FpMap, type FpPass, type FpScene } from '../core';
import { fireEmbers, fireFlameOffset, fireLight, fireSprite, fogWisps, mistAt, wallFacePoint, type FireKind, type GoreFrame } from '../fx';
import { renderViewModel, VIEWMODEL_LOADOUTS, type Origin, type ViewModelAnim, type ViewModelFrame, type ViewModelId } from '../viewmodels';
import type { FpEnemyState, FpRank } from '../actors';
import { flameProp, hasFlames, sceneEnemy, sceneProp, v2Fixture, type SceneEnemy, type SceneEnemyId, type ScenePropId, type V2Fixture, type Wick } from './assets';

// ---- light bands -----------------------------------------------------------------------------------------------

/** How strongly wall sconces burn per light band (0 = out). */
export function sconceLevel(band: FpLightBand): number {
  return band === 'radiant' ? 1 : band === 'dim' ? 0.85 : band === 'shadowy' ? 0.55 : 0;
}

/**
 * Does candle number `index` burn, and how well? radiant / dim: all; shadowy: every other one, lower; dark and
 * pitch black: only a `guttering` one, barely.
 */
export function candleLevel(band: FpLightBand, index: number, guttering = false): number {
  if (band === 'radiant') return 1;
  if (band === 'dim') return 0.9;
  if (band === 'shadowy') return index % 2 === 0 ? 0.7 : 0;
  return guttering ? 0.35 : 0;
}

// ---- fog wisps: per-pixel alpha → three flat-alpha layers the renderer can blend ------------------------------

interface WispLayer {
  sprite: FpSprite;
  alpha: number;
}
const wispLayers = new WeakMap<FpSprite, WispLayer[]>();
const WISP_STEPS: readonly (readonly [number, number])[] = [
  [18, 0.14],
  [70, 0.16],
  [125, 0.18],
];

/** Split an fx 'alpha' wisp (per-pixel alpha) into nested layers of constant alpha (stepped, like every blend here). */
export function wispToLayers(sprite: FpSprite): readonly WispLayer[] {
  let layers = wispLayers.get(sprite);
  if (layers) return layers;
  layers = [];
  const src = sprite.buf;
  for (const [min, alpha] of WISP_STEPS) {
    const buf = src.clone();
    let any = false;
    for (let i = 0; i < buf.data.length; i++) {
      const c = buf.data[i]!;
      if (c >>> 24 >= min) {
        buf.data[i] = (c | 0xff000000) >>> 0;
        any = true;
      } else buf.data[i] = 0;
    }
    if (any) layers.push({ sprite: { buf, ox: sprite.ox, oy: sprite.oy, pxPerUnit: sprite.pxPerUnit }, alpha });
  }
  wispLayers.set(sprite, layers);
  return layers;
}

// ---- the stage ---------------------------------------------------------------------------------------------------

export interface FlameOptions {
  seed?: number;
  /** 0..1 flame strength (default 1); 0 draws the dead fixture only */
  level?: number;
  /** draw the holder (default true) */
  fixture?: boolean;
  /** light radius / intensity multipliers */
  reach?: number;
  power?: number;
  /** no FpLight (decorative flame inside another light's pool) */
  noLight?: boolean;
  color?: RGB;
  pot?: boolean;
}

export interface FixtureOptions {
  seed?: number;
  /** numbers the prop's candles for the "every other one is out" rule of the shadowy band */
  index?: number;
  /** its first candle keeps guttering in the dark bands */
  guttering?: boolean;
  /** force every flame to this strength (0 = out) instead of the light-band rule */
  level?: number;
  /** light radius / intensity multipliers */
  reach?: number;
  power?: number;
  noLight?: boolean;
  /** move the light this far toward the camera (off the wall the prop hangs on) */
  lightOut?: number;
  flipX?: boolean;
}

/**
 * assets v2 (ADR 0036): a fire burning on the stage this frame — where its flame is, what kind it is and how well it
 * burns. The v2 ambience (scenes/fp/v2-ambient.ts: embers, smoke, the glare round a flame) is placed from these.
 */
export interface StageFire {
  x: number;
  y: number;
  /** height of the flame's base */
  z: number;
  kind: FireKind;
  /** 0..1 */
  level: number;
  seed: number;
  /** the fx layer's own flame billboard on this wick (absent: the flame is painted in a v2 prop's sheet) */
  flame?: FpBillboard;
}

export interface StageEnemy extends SceneEnemy {
  x: number;
  y: number;
  /** screen anchor of the plate: just above the head */
  plate: { x: number; y: number };
  /** screen point at a height fraction of the body (0 = feet, 1 = top of the head) */
  at(frac: number, right?: number): { x: number; y: number };
  billboard: FpBillboard;
}

/**
 * A geometric ladder of sprite scales (six rungs per octave, so a snapped sprite is drawn within ±6 % of its
 * size). A camera that MOVES asks for props on the ladder: a few scales per prop instead of a new sprite at every
 * step (fp/env re-renders a prop for every new scale). A camera standing in a cell keeps the exact scale: 1:1 blits.
 */
export function ladderScale(pxPerUnit: number): number {
  return 2 ** (Math.round(Math.log2(pxPerUnit) * 6) / 6);
}

export interface StageOptions {
  /** generate props and flames on the `ladderScale` rungs instead of exactly for their distance (moving camera) */
  snapScales?: boolean;
  /**
   * assets v2 (ADR 0036): the dungeon this stage shows. Its pack is asked first for every prop placed here (then
   * the pack of the prop's own biome), so a prop two dungeons share is painted for the one it stands in.
   */
  dungeon?: string;
}

export class Stage {
  readonly sprites: FpBillboard[] = [];
  readonly points: FpPoint[] = [];
  readonly lights: FpLight[] = [];
  /**
   * assets v2 (ADR 0036): screen-space light passes of this frame (fp/core `FpScene.passes`), run after the world
   * light and the emissive halos, before the relight. The hook for god rays, auras and light shafts: push here.
   */
  readonly passes: FpPass[] = [];
  /** assets v2: every fire that burns on the stage this frame (see `StageFire`) */
  readonly fires: StageFire[] = [];
  /**
   * assets v2: billboards that stand for a SHAFT OF LIGHT in the procedural art (a dithered sprite under a grate).
   * A place that puts one says so here; the v2 ambience replaces them with real light (a light pass).
   */
  readonly shafts: { billboard: FpBillboard; x: number; y: number; top: number; lean: number; tint: string }[] = [];
  /** assets v2: the painted vista behind the place's openings (fp/core `FpScene.backdrop`); none by default */
  backdrop: PixelBuffer | undefined;
  readonly band: FpLightBand;
  decals: FpDecals | undefined;
  private readonly fx: number;
  private readonly fy: number;

  /** the camera the stage was built for; `reframe` replaces it (same place and gaze, another frame size) */
  camera: FpCamera;

  constructor(
    readonly map: FpMap,
    camera: FpCamera,
    /** light meter 0..100 */
    readonly light: number,
    readonly tMs: number,
    readonly options: StageOptions = {},
  ) {
    this.camera = camera;
    this.band = lightBand(light);
    this.fx = Math.cos(camera.angle);
    this.fy = Math.sin(camera.angle);
  }

  /**
   * Show the same staging in a frame of another size (the game renders 640 × 360 with the catalog's focal length:
   * a wider field of view, every sprite still 1:1). Only the screen centre and the horizon row move; nothing that
   * was placed depends on either, so this may be called at any time before `enemy()` / `scene()`.
   */
  reframe(w: number, h: number, horizon?: number): this {
    const base = this.camera.horizon ?? HORIZON_Y;
    this.camera = { ...this.camera, cx: w / 2, horizon: horizon ?? Math.round(base + (h - FP_H) / 2) };
    return this;
  }

  /** Perpendicular distance of a world point from the camera plane. */
  depth(x: number, y: number): number {
    return (x - this.camera.x) * this.fx + (y - this.camera.y) * this.fy;
  }

  /** Sprite density that blits 1:1 at (x, y) (the nearest `ladderScale` rung when the stage snaps scales). */
  ppu(x: number, y: number): number {
    const exact = FP_FOCAL / Math.max(0.3, this.depth(x, y));
    return this.options.snapScales ? ladderScale(exact) : exact;
  }

  /** (x, y) moved `right` along the camera's right axis and `toward` the camera (world units). */
  shift(x: number, y: number, right: number, toward = 0): { x: number; y: number } {
    return { x: x - this.fy * right - this.fx * toward, y: y + this.fx * right - this.fy * toward };
  }

  /** Place a sprite generated for its own distance. */
  put(make: (ppu: number) => FpSprite, x: number, y: number, z = 0, o: Partial<FpBillboard> = {}): FpBillboard {
    const b: FpBillboard = { ...o, sprite: make(this.ppu(x, y)), x, y, z };
    this.sprites.push(b);
    return b;
  }

  /** A prop from scenes/assets.ts by role id. */
  prop(id: ScenePropId, x: number, y: number, z = 0, o: Partial<FpBillboard> & { seed?: number } = {}): FpBillboard {
    const { seed, ...rest } = o;
    if (hasFlames(id)) {
      // a burning prop: its flames follow the light band like every other fixture
      const at = this.sprites.length;
      this.fixture(id, x, y, z, { seed, flipX: rest.flipX });
      return this.sprites[at]!;
    }
    return this.put((ppu) => sceneProp(id, ppu, this.tMs, seed ?? 1, this.options.dungeon), x, y, z, rest);
  }

  /** A fire of the fx layer with its light and embers; origin = the foot of the fixture (the flame base if bare). */
  flame(kind: FireKind, x: number, y: number, z = 0, o: FlameOptions = {}): void {
    const level = o.level ?? 1;
    const seed = o.seed ?? 1;
    const fixture = o.fixture !== false;
    if (level <= 0) return;
    const ppu = this.ppu(x, y);
    const flame: FpBillboard = { sprite: fireSprite(kind, this.tMs, ppu, { seed, fixture, level, pot: o.pot }), x, y, z };
    this.sprites.push(flame);
    const [, up] = fixture ? fireFlameOffset(kind, ppu, { fixture: true, pot: o.pot }) : [0, 0];
    // (a fire with its fixture painted in one sprite keeps that sprite: only a bare flame can be swapped)
    this.fires.push({ x, y, z: z + up, kind, level, seed, ...(fixture ? {} : { flame }) });
    if (!o.noLight) {
      const l = fireLight(kind, x, y, z + up, { tMs: this.tMs, seed, level }) as FpLightEx;
      const lit: FpLightEx = { ...l, radius: l.radius * (o.reach ?? 1), intensity: (l.intensity ?? 1) * (o.power ?? 1), color: o.color ?? l.color, falloff: kind === 'candle' ? 1.5 : 1.7 };
      this.lights.push(lit);
    }
    if (kind !== 'candle') for (const p of fireEmbers(kind, x, y, z + up, this.tMs, seed)) this.points.push(p);
  }

  /**
   * A prop that burns (sconce, candle cluster, candelabra, skull pyramid, shrine, altar): its cold body plus an fx
   * flame on every wick, lit by the stage's light band — torches by `sconceLevel`, candles by `candleLevel`
   * (`index` numbers the prop for the every-other-one rule, `guttering` keeps one flame alive in the dark) — and
   * ONE light for the whole prop (a pass per candle would not fit the frame budget).
   */
  fixture(id: ScenePropId, x: number, y: number, z = 0, o: FixtureOptions = {}): void {
    const seed = o.seed ?? 1;
    const ppu = this.ppu(x, y);
    // assets v2: the pack's own sheet of this prop, flame painted in (each prop burns in its own time)
    const v2 = v2Fixture(id, ppu, this.tMs + seed * 137, this.options.dungeon);
    if (v2) {
      this.v2Fixture(v2, x, y, z, o);
      return;
    }
    const prop = flameProp(id, ppu, seed, this.options.dungeon);
    this.sprites.push({ sprite: prop.sprite, x, y, z, flipX: o.flipX });
    let lit = 0;
    let torch: Wick | undefined;
    let sumR = 0;
    let top = 0;
    let torchLevel = 0;
    prop.wicks.forEach((wk, i) => {
      const isTorch = wk.h >= 0.11;
      const level = o.level ?? (isTorch ? sconceLevel(this.band) : candleLevel(this.band, (o.index ?? 0) + i, o.guttering === true && i === 0));
      if (level <= 0) return;
      const right = o.flipX ? -wk.right : wk.right;
      const p = this.shift(x, y, right, 0.004);
      const kind: FireKind = isTorch ? 'torch' : 'candle';
      // a candle flame no taller than the painter made it (the fx candle is a fat 0.08-unit flame)
      const scale = isTorch ? 1 : Math.max(0.5, Math.min(1, wk.h / 0.075));
      const flame: FpBillboard = { sprite: fireSprite(kind, this.tMs + i * 173, ppu, { seed: seed * 7 + i, fixture: false, level }), x: p.x, y: p.y, z: z + wk.up, scale };
      this.sprites.push(flame);
      this.fires.push({ x: p.x, y: p.y, z: z + wk.up, kind, level, seed: seed * 7 + i, flame });
      if (isTorch) {
        torch = wk;
        torchLevel = level;
        for (const e of fireEmbers('torch', p.x, p.y, z + wk.up, this.tMs, seed)) this.points.push(e);
      }
      lit += level;
      sumR += right;
      top = Math.max(top, wk.up);
    });
    if (lit <= 0 || o.noLight) return;
    if (torch) {
      const p = this.shift(x, y, o.flipX ? -torch.right : torch.right, o.lightOut ?? 0);
      const l = fireLight('torch', p.x, p.y, z + torch.up, { tMs: this.tMs, seed, level: torchLevel }) as FpLightEx;
      const out: FpLightEx = { ...l, radius: l.radius * 0.8 * (o.reach ?? 1), intensity: (l.intensity ?? 1) * 1.6 * (o.power ?? 1), falloff: 1.8 };
      this.lights.push(out);
    } else {
      const k = Math.min(1.5, 0.5 + lit * 0.17);
      const p = this.shift(x, y, sumR / Math.max(1, prop.wicks.length), o.lightOut ?? 0.03);
      const l = fireLight('candle', p.x, p.y, z + top, { tMs: this.tMs, seed, level: 1 }) as FpLightEx;
      const out: FpLightEx = { ...l, radius: l.radius * (0.8 + k * 0.45) * (o.reach ?? 1), intensity: (l.intensity ?? 1) * k * 1.25 * (o.power ?? 1), falloff: 1.6 };
      this.lights.push(out);
    }
  }

  /**
   * assets v2 (ADR 0036): a burning prop from the pack. Its flame is IN the sheet (animated, emissive, with a
   * halo), so no fx flame is put on wicks; the light-band rules still decide whether it burns (`sconceLevel` for
   * torches, `candleLevel` for candles and embers: out → the sheet's first frame with its emissive pixels
   * removed), and it gives ONE light, the legacy fire of its kind at the place the pack's `lights` say — same
   * colour, flicker, reach and embers as the procedural fixture, so the room's light and the light meter read
   * the same under either art set.
   */
  v2Fixture(v2: V2Fixture, x: number, y: number, z = 0, o: FixtureOptions = {}): void {
    const seed = o.seed ?? 1;
    let lit = 0;
    let best = -1;
    let bestLevel = 0;
    let sumR = 0;
    let top = 0;
    v2.lights.forEach((l, i) => {
      const level = o.level ?? (l.kind === 'torch' ? sconceLevel(this.band) : candleLevel(this.band, (o.index ?? 0) + i, o.guttering === true && i === 0));
      if (level <= 0) return;
      const at = this.shift(x, y, o.flipX ? -l.x : l.x, 0.004);
      this.fires.push({ x: at.x, y: at.y, z: z + l.y, kind: l.kind === 'ember' ? 'brazier' : l.kind, level, seed: seed * 7 + i });
      lit += level;
      sumR += o.flipX ? -l.x : l.x;
      top = Math.max(top, l.y);
      if (best < 0 || (l.kind === 'torch' && v2.lights[best]!.kind !== 'torch')) {
        best = i;
        bestLevel = level;
      }
    });
    // a prop the pack gives no lights still shows its painted flame while the room has any light to speak of
    const burns = v2.lights.length === 0 ? (o.level ?? sconceLevel(this.band)) > 0 : lit > 0;
    this.sprites.push({ sprite: burns ? v2.lit : v2.cold, x, y, z, flipX: o.flipX });
    if (lit <= 0 || o.noLight || best < 0) return;
    const main = v2.lights[best]!;
    if (main.kind === 'torch') {
      const p = this.shift(x, y, o.flipX ? -main.x : main.x, o.lightOut ?? 0);
      const l = fireLight('torch', p.x, p.y, z + main.y, { tMs: this.tMs, seed, level: bestLevel }) as FpLightEx;
      const out: FpLightEx = { ...l, radius: l.radius * 0.8 * (o.reach ?? 1), intensity: (l.intensity ?? 1) * 1.6 * (o.power ?? 1), falloff: 1.8 };
      this.lights.push(out);
      for (const e of fireEmbers('torch', p.x, p.y, z + main.y, this.tMs, seed)) this.points.push(e);
    } else {
      const k = Math.min(1.5, 0.5 + lit * 0.17);
      const p = this.shift(x, y, sumR / Math.max(1, v2.lights.length), o.lightOut ?? 0.03);
      const l = fireLight('candle', p.x, p.y, z + top, { tMs: this.tMs, seed, level: 1 }) as FpLightEx;
      const out: FpLightEx = { ...l, radius: l.radius * (0.8 + k * 0.45) * (o.reach ?? 1), intensity: (l.intensity ?? 1) * k * 1.25 * (o.power ?? 1), falloff: 1.6 };
      this.lights.push(out);
    }
  }

  /** A wall sconce (origin = its wall mount; keep it ~0.09 off the wall so its light stands in the open cell). */
  sconce(x: number, y: number, z = 0.5, o: FixtureOptions = {}): void {
    this.fixture('sconce', x, y, z, o);
  }

  /** The candle stub of a skull-niche wall face: a small warm light in front of it (the flame is in the texture). */
  nicheGlow(cx: number, cy: number, side: WallSide, flame: { u: number; z: number }, o: { power?: number; seed?: number } = {}): void {
    const [x, y, z] = wallFacePoint(side, cx, cy, flame.u * TEX, (this.map.wallHeight - flame.z) * TEX, this.map.wallHeight, 0.09);
    const l: FpLightEx = { x, y, z: z + 0.04, radius: 1.1, color: LIGHT.candle, intensity: 0.7 * (o.power ?? 1), flicker: 0.14, seed: o.seed ?? cx * 7 + cy, falloff: 1.6 };
    this.lights.push(l);
  }

  /** An enemy at battle rank `rank` (RANK_DIST / RANK_LANE in front of the camera, or the boss's own distance). */
  enemy(id: SceneEnemyId, rank: FpRank, state: FpEnemyState, o: { tMs?: number; seed?: number; lane?: number; flipX?: boolean } = {}): StageEnemy {
    const e = sceneEnemy(id, rank, state, o.tMs ?? this.tMs, o.seed ?? rank * 3);
    const p = ahead(this.camera, e.dist, o.lane ?? (e.dist === RANK_DIST[rank] ? RANK_LANE[rank] : 0));
    const billboard: FpBillboard = { sprite: e.sprite, x: p.x, y: p.y, actor: true, flipX: o.flipX };
    this.sprites.push(billboard);
    const at = (frac: number, right = 0): { x: number; y: number } => {
      const q = this.shift(p.x, p.y, right);
      const s = project(q.x, q.y, e.height * frac, this.camera)!;
      return { x: Math.round(s.sx), y: Math.round(s.sy) };
    };
    const head = at(1);
    return { ...e, x: p.x, y: p.y, plate: { x: head.x, y: head.y - 5 }, at, billboard };
  }

  /** Drifting fog wisps over an area (blended into the albedo in three stepped layers). */
  fog(area: { x0: number; y0: number; x1: number; y1: number }, count: number, seed: number, o: { z?: number; density?: number; strength?: number } = {}): void {
    // one sprite scale for the field (generating a 300 px wisp per frame for the nearest ones is not worth it)
    const wisps = fogWisps({ seed, tMs: this.tMs, area, count, pxPerUnit: 64, mode: 'alpha', z: o.z ?? 0.2, density: o.density ?? 0.7 });
    const k = o.strength ?? 1;
    for (const w of wisps) {
      if (this.depth(w.x, w.y) < 0.7) continue;
      for (const layer of wispToLayers(w.sprite)) this.sprites.push({ sprite: layer.sprite, x: w.x, y: w.y, z: w.z, alpha: Math.min(0.9, layer.alpha * k) });
    }
  }

  /**
   * The fx layer's gore frame: points, gib / mist billboards and the decals. The gore's stains lie OVER what the
   * place painted on its floor and walls (seam shadows, footprints, old blood stay under them), and their edges
   * are worked where they are seen close (`FpDecals.soft`).
   */
  gore(g: GoreFrame, decals: FpDecals = g.decals): void {
    for (const p of g.points) this.points.push(p);
    // severed parts are game information: they keep the actor light floor (mist does not)
    for (const b of g.billboards) {
      // a mist puff is painted for where it hangs (on the scale ladder): blown up, its stipple would show as squares
      const sprite = b.kind === 'mist' ? mistAt(b.sprite, ladderScale(Math.min(420, this.ppu(b.x, b.y)))) : b.sprite;
      this.sprites.push({ sprite, x: b.x, y: b.y, z: b.z, dither: b.opacity, actor: b.kind === 'gib' });
    }
    const under = this.decals && this.decals !== decals ? this.decals : undefined;
    this.decals = { ...decals, soft: true, ...(under ? { under } : {}) };
  }

  /** The hero's own light for the stage's light value (none at 0). */
  hero(color: RGB = LIGHT.torch, o: { power?: number; falloff?: number } = {}): void {
    const l = heroLight(this.light, this.camera, this.tMs, color);
    if (l) this.lights.push({ ...l, intensity: (l.intensity ?? 1) * (o.power ?? 0.7), falloff: o.falloff ?? 1.25 } as FpLightEx);
  }

  scene(fog: FpFog, extra: Partial<FpScene> = {}): FpScene {
    return { map: this.map, camera: this.camera, sprites: this.sprites, points: this.points, lights: this.lights, ambient: ambientFor(this.light), fog, decals: this.decals, tMs: this.tMs, ...(this.passes.length > 0 ? { passes: this.passes } : {}), ...(this.backdrop ? { backdrop: this.backdrop } : {}), ...extra };
  }
}

// ---- HUD helpers -----------------------------------------------------------------------------------------------

/** Plate sizes of fp/hud's `drawEnemyPlate` per rank (width, height): what `stackPlates` keeps apart. */
const PLATE_BOX: readonly (readonly [number, number])[] = [
  [74, 23],
  [60, 23],
  [46, 13],
  [38, 13],
];

/**
 * Enemy plates anchored on projected heads overlap when the ranks stand behind each other. Nudge the plates of
 * the farther ranks upward (never above `top`, the turn-order strip) until none covers a nearer one. Mutates `y`.
 */
export function stackPlates<T extends { x: number; y: number; rank: number }>(plates: T[], top = 21): T[] {
  const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
  for (const p of [...plates].sort((a, b) => a.rank - b.rank)) {
    const [w, h] = PLATE_BOX[Math.max(0, Math.min(3, p.rank))]!;
    const hit = (y: number): boolean => placed.some((r) => p.x - w / 2 < r.x1 + 2 && p.x + w / 2 > r.x0 - 2 && y - h - 6 < r.y1 && y + 3 > r.y0);
    let y = Math.max(top + h + 6, Math.round(p.y));
    // first try upward, then (boxed in under the strip) downward
    let up = y;
    while (hit(up) && up - h - 6 > top) up--;
    if (hit(up)) {
      let down = y;
      while (hit(down) && down < y + 60) down++;
      y = down;
    } else y = up;
    p.y = y;
    placed.push({ x0: p.x - w / 2, y0: y - h - 6, x1: p.x + w / 2, y1: y + 3 });
  }
  return plates;
}

// ---- decals ------------------------------------------------------------------------------------------------------

/**
 * Lay `over` on `base` (both the same decal set layout) into buffers owned by `into`: static dressing decals (old
 * stains, a blood channel) under the live gore of a fight. Returns `into`.
 */
export function mergeDecals(base: FpDecals, over: FpDecals, into: FpDecals): FpDecals {
  if (base.floor || over.floor) {
    const src = (base.floor ?? over.floor)!;
    if (!into.floor || into.floor.w !== src.w || into.floor.h !== src.h) into.floor = src.clone();
    else into.floor.data.set(src.data);
    if (base.floor && over.floor) {
      const o = over.floor.data;
      const d = into.floor.data;
      for (let i = 0; i < o.length; i++) if (o[i]! >>> 24) d[i] = o[i]!;
    }
  }
  into.wall ??= new Map();
  const keys = new Set<string>([...(base.wall?.keys() ?? []), ...(over.wall?.keys() ?? [])]);
  for (const k of keys) {
    const b = base.wall?.get(k);
    const o = over.wall?.get(k);
    if (b && o) {
      let m = into.wall.get(k);
      if (!m || m === b || m === o || m.w !== b.w || m.h !== b.h) m = b.clone();
      else m.data.set(b.data);
      for (let i = 0; i < o.data.length && i < m.data.length; i++) if (o.data[i]! >>> 24) m.data[i] = o.data[i]!;
      into.wall.set(k, m);
    } else into.wall.set(k, (b ?? o)!);
  }
  return into;
}

// ---- view models -------------------------------------------------------------------------------------------------

const vmCache = new Map<string, ViewModelFrame>();

/** `renderViewModel`, memoised per stepped cel (it allocates and outlines a full frame per call). */
export function viewModel(id: ViewModelId, hand: 'main' | 'off', origin: Origin, anim: ViewModelAnim, tMs: number, light: number): ViewModelFrame {
  const t = Math.max(0, tMs);
  const key = `${id}:${hand}:${origin}:${anim}:${Math.floor(t / 100)}:${Math.round(light)}:${t < 160 ? Math.floor(t / 80) : 9}`;
  let f = vmCache.get(key);
  if (!f) {
    f = renderViewModel(id, { hand, origin, anim, tMs: t, light });
    if (vmCache.size > 96) vmCache.delete(vmCache.keys().next().value!);
    vmCache.set(key, f);
  }
  return f;
}

export interface HandsOptions {
  origin: Origin;
  /** per hand: the clip and the time since it started (default idle at the scene time) */
  main?: { anim: ViewModelAnim; tMs: number };
  off?: { anim: ViewModelAnim; tMs: number };
  /** override the loadout */
  mainId?: ViewModelId | null;
  offId?: ViewModelId | null;
  light: number;
  tMs: number;
}

/** The view-model frames of a loadout (off hand first). */
export function handsOf(o: HandsOptions): ViewModelFrame[] {
  const load = VIEWMODEL_LOADOUTS[o.origin];
  const out: ViewModelFrame[] = [];
  const offId = o.offId === undefined ? load.off : o.offId;
  const mainId = o.mainId === undefined ? load.main : o.mainId;
  if (offId) out.push(viewModel(offId, 'off', o.origin, o.off?.anim ?? 'idle', o.off?.tMs ?? o.tMs, o.light));
  if (mainId) out.push(viewModel(mainId, 'main', o.origin, o.main?.anim ?? 'idle', o.main?.tMs ?? o.tMs, o.light));
  return out;
}

/**
 * How the hands are lit at a light-meter value (on top of the view model's own 70–100 %): they sink toward a cold
 * half-light in the dark instead of floating fully lit over a black room.
 */
export function handsTint(light: number): RGB {
  const t = Math.max(0, Math.min(1, light / 60));
  return [0.42 + 0.58 * t, 0.42 + 0.58 * t, 0.52 + 0.48 * t];
}

/** Blit view models over a rendered frame (`tint` relights the non-emissive pixels; `dx, dy` nudge them). */
export function drawHands(frame: PixelBuffer, hands: readonly ViewModelFrame[], tint?: RGB, nudge: readonly (readonly [number, number])[] = []): void {
  hands.forEach((h, k) => {
    const [dx, dy] = nudge[k] ?? [0, 0];
    const lit = tint && (tint[0] < 0.99 || tint[1] < 0.99 || tint[2] < 0.99) ? tint : undefined;
    const em = h.emissive;
    const { w, h: hh, data } = h.buf;
    const X0 = h.x + dx;
    const Y0 = h.y + dy;
    for (let y = 0; y < hh; y++) {
      const Y = Y0 + y;
      if (Y < 0 || Y >= frame.h) continue;
      for (let x = 0; x < w; x++) {
        const X = X0 + x;
        const c = data[y * w + x]!;
        if (c >>> 24 === 0 || X < 0 || X >= frame.w) continue;
        frame.data[Y * frame.w + X] = lit && !(em && em[y * w + x]) ? relightColor(c, lit[0], lit[1], lit[2]) : c;
      }
    }
  });
}

/** The muzzle flash of a firing view model as a world light at the camera (null when nothing fires). */
export function muzzleLight(hands: readonly ViewModelFrame[], camera: FpCamera): FpLightEx | null {
  const f = hands.find((h) => h.flash)?.flash;
  if (!f) return null;
  const p = ahead(camera, 0.35, -0.12);
  return { x: p.x, y: p.y, z: 0.42, radius: 6, color: f.color, intensity: 1.15 * f.intensity, falloff: 1.25, shadow: false };
}

/** Clamp a finished frame to the palette (HUD veils and blends may leave it). */
export function finishFrame(frame: PixelBuffer): PixelBuffer {
  return quantize(frame);
}
