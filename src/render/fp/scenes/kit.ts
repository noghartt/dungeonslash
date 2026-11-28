// Scene kit: what every composed frame shares. A `Stage` collects billboards / points / lights for one frame of a
// map seen from a camera at a light-meter value, sizing every prop for its distance (1:1 blits), dimming fixtures
// by light band (STYLE.md §5), converting the fx layer's output to the renderer's types; then view models and the
// HUD go over the rendered frame.

import type { PixelBuffer } from '../../pixel/buffer';
import { LIGHT, type RGB } from '../../pixel/light';
import { quantize } from '../../pixel/post';
import { relightColor } from '../../pixel/relight';
import { FP_FOCAL, RANK_DIST, RANK_LANE, TEX, lightBand, type FpDecals, type FpLight, type FpLightBand, type FpPoint, type FpSprite } from '../types';
import { ahead, ambientFor, heroLight, project, type FpBillboard, type FpCamera, type FpFog, type FpLightEx, type FpMap, type FpScene } from '../core';
import { fireEmbers, fireFlameOffset, fireLight, fireSprite, fogWisps, type FireKind, type GoreFrame } from '../fx';
import { renderViewModel, VIEWMODEL_LOADOUTS, type Origin, type ViewModelAnim, type ViewModelFrame, type ViewModelId } from '../viewmodels';
import type { FpEnemyState, FpRank } from '../actors';
import { deadTorch } from './dressing';
import { sceneCandles, sceneEnemy, sceneProp, type SceneEnemy, type SceneEnemyId, type ScenePropId } from './assets';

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

export interface StageEnemy extends SceneEnemy {
  x: number;
  y: number;
  /** screen anchor of the plate: just above the head */
  plate: { x: number; y: number };
  /** screen point at a height fraction of the body (0 = feet, 1 = top of the head) */
  at(frac: number, right?: number): { x: number; y: number };
  billboard: FpBillboard;
}

export class Stage {
  readonly sprites: FpBillboard[] = [];
  readonly points: FpPoint[] = [];
  readonly lights: FpLight[] = [];
  readonly band: FpLightBand;
  decals: FpDecals | undefined;
  private readonly fx: number;
  private readonly fy: number;

  constructor(
    readonly map: FpMap,
    readonly camera: FpCamera,
    /** light meter 0..100 */
    readonly light: number,
    readonly tMs: number,
  ) {
    this.band = lightBand(light);
    this.fx = Math.cos(camera.angle);
    this.fy = Math.sin(camera.angle);
  }

  /** Perpendicular distance of a world point from the camera plane. */
  depth(x: number, y: number): number {
    return (x - this.camera.x) * this.fx + (y - this.camera.y) * this.fy;
  }

  /** Sprite density that blits 1:1 at (x, y). */
  ppu(x: number, y: number): number {
    return FP_FOCAL / Math.max(0.3, this.depth(x, y));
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
    return this.put((ppu) => sceneProp(id, ppu, this.tMs, seed ?? 1), x, y, z, rest);
  }

  /** A fire of the fx layer with its light and embers; origin = the foot of the fixture (the flame base if bare). */
  flame(kind: FireKind, x: number, y: number, z = 0, o: FlameOptions = {}): void {
    const level = o.level ?? 1;
    const seed = o.seed ?? 1;
    const fixture = o.fixture !== false;
    if (level <= 0) {
      // out: only a torch leaves something to see (the charred head on its shaft)
      if (fixture && kind === 'torch') this.put((ppu) => deadTorch(ppu), x, y, z);
      return;
    }
    const ppu = this.ppu(x, y);
    this.sprites.push({ sprite: fireSprite(kind, this.tMs, ppu, { seed, fixture, level, pot: o.pot }), x, y, z });
    const [, up] = fixture ? fireFlameOffset(kind, ppu, { fixture: true, pot: o.pot }) : [0, 0];
    if (!o.noLight) {
      const l = fireLight(kind, x, y, z + up, { tMs: this.tMs, seed, level }) as FpLightEx;
      const lit: FpLightEx = { ...l, radius: l.radius * (o.reach ?? 1), intensity: (l.intensity ?? 1) * (o.power ?? 1), color: o.color ?? l.color, falloff: kind === 'candle' ? 1.5 : 1.7 };
      this.lights.push(lit);
    }
    if (kind !== 'candle') for (const p of fireEmbers(kind, x, y, z + up, this.tMs, seed)) this.points.push(p);
  }

  /** A wall sconce: bracket + pitch torch, burning by the stage's light band (`level` overrides). */
  sconce(x: number, y: number, z = 0.42, o: FlameOptions = {}): void {
    const level = o.level ?? sconceLevel(this.band);
    const back = this.shift(x, y, 0, -0.012);
    this.prop('sconce_bracket', back.x, back.y, z);
    this.flame('torch', x, y, z, { reach: 0.8, power: 1.35, ...o, level });
  }

  /**
   * Candles (a floor cluster or a candelabra) with bare fx flames on the wicks. `index` numbers the prop for the
   * light-band rule; `guttering` keeps one flame alive in the dark.
   */
  candles(kind: 'cluster' | 'candelabra', x: number, y: number, z = 0, o: { seed?: number; count?: number; index?: number; guttering?: boolean; power?: number; reach?: number } = {}): void {
    const seed = o.seed ?? 1;
    const ppu = this.ppu(x, y);
    const prop = sceneCandles(kind, ppu, seed, o.count ?? 5);
    this.sprites.push({ sprite: prop.sprite, x, y, z });
    let lit = 0;
    let top = 0;
    prop.wicks.forEach(([right, up], i) => {
      const level = candleLevel(this.band, (o.index ?? 0) + i, o.guttering === true && i === 0);
      if (level <= 0) return;
      const p = this.shift(x, y, right, 0.004);
      this.sprites.push({ sprite: fireSprite('candle', this.tMs + i * 173, ppu, { seed: seed * 7 + i, fixture: false, level }), x: p.x, y: p.y, z: z + up });
      lit += level;
      top = Math.max(top, up);
    });
    if (lit > 0) {
      // one light for the whole cluster (many tiny lights would cost a pass each)
      const k = Math.min(1.6, 0.55 + lit * 0.22);
      const l = fireLight('candle', x, y, z + top, { tMs: this.tMs, seed, level: 1 }) as FpLightEx;
      const glow: FpLightEx = { ...l, radius: l.radius * (0.9 + k * 0.55) * (o.reach ?? 1), intensity: (l.intensity ?? 1) * k * 1.5 * (o.power ?? 1), falloff: 1.5 };
      this.lights.push(glow);
    }
  }

  /** An enemy at battle rank `rank` (RANK_DIST / RANK_LANE in front of the camera, or the boss's own distance). */
  enemy(id: SceneEnemyId, rank: FpRank, state: FpEnemyState, o: { tMs?: number; seed?: number; lane?: number; flipX?: boolean } = {}): StageEnemy {
    const e = sceneEnemy(id, rank, state, o.tMs ?? this.tMs, o.seed ?? rank * 3);
    const p = ahead(this.camera, e.dist, o.lane ?? (e.dist === RANK_DIST[rank] ? RANK_LANE[rank] : 0));
    const billboard: FpBillboard = { sprite: e.sprite, x: p.x, y: p.y, actor: true, flipX: o.flipX };
    this.sprites.push(billboard);
    const cam = this.camera;
    const at = (frac: number, right = 0): { x: number; y: number } => {
      const q = this.shift(p.x, p.y, right);
      const s = project(q.x, q.y, e.height * frac, cam)!;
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

  /** The fx layer's gore frame: points, gib / mist billboards and the decals. */
  gore(g: GoreFrame, decals: FpDecals = g.decals): void {
    for (const p of g.points) this.points.push(p);
    for (const b of g.billboards) this.sprites.push({ sprite: b.sprite, x: b.x, y: b.y, z: b.z, dither: b.opacity });
    this.decals = decals;
  }

  /** The hero's own light for the stage's light value (none at 0). */
  hero(color: RGB = LIGHT.torch, o: { power?: number; falloff?: number } = {}): void {
    const l = heroLight(this.light, this.camera, this.tMs, color);
    if (l) this.lights.push({ ...l, intensity: (l.intensity ?? 1) * (o.power ?? 0.8), falloff: o.falloff ?? 1.15 } as FpLightEx);
  }

  scene(fog: FpFog, extra: Partial<FpScene> = {}): FpScene {
    return { map: this.map, camera: this.camera, sprites: this.sprites, points: this.points, lights: this.lights, ambient: ambientFor(this.light), fog, decals: this.decals, tMs: this.tMs, ...extra };
  }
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

/** An empty floor decal buffer for a map (TEX texels per cell). */
export function floorDecalSize(map: FpMap): { w: number; h: number } {
  return { w: map.w * TEX, h: map.h * TEX };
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
