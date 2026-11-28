/**
 * Room backdrop ADAPTER. The room scene talks to this small interface only; today it is backed by the style-frame
 * Ossuary hall (`roomStatic` in src/render/pixel/styleframe) with its torches and candles driven by the light
 * meter. When art-env lands `createBackdrop` (src/render/env), `roomBackdrop` returns that instead — same calls:
 *
 *   const bd = roomBackdrop({ dungeon, roomType, variant, seed, depth });
 *   const f = bd.begin(tMs, light);  f.put(prop, x, y, glow, { actor: false });  f.put(hero, …);  f.addHeroLight(x, y);
 *   const frame = bd.finish(f);      // lit, flames, palette clamp
 */
import type { DungeonId, RoomType } from '../../../data/ids';
import { PixelBuffer } from '../../pixel/buffer';
import { LIGHT, LightMap, blitEmissive } from '../../pixel/light';
import type { Light } from '../../pixel/light';
import { PAL } from '../../pixel/palette';
import { quantize } from '../../pixel/post';
import { noise3 } from '../../pixel/prng';
import { OSSUARY_LAYOUT, lightLevel, roomStatic } from '../../pixel/styleframe/ossuary';

export interface StagePoint {
  x: number;
  y: number;
}

export interface BackdropSpec {
  dungeon: DungeonId;
  roomType: RoomType;
  variant?: number;
  seed?: number;
  depth?: number;
}

export interface RoomFrame {
  g: PixelBuffer;
  emissive: Uint8Array;
  occ: Uint8Array;
  lights: Light[];
  t: number;
  light: number;
  /** Draw a sprite into the albedo; emissive colours stay unlit; actors (default) also mark the occlusion mask. */
  put(buf: PixelBuffer, x: number, y: number, emissiveColors?: readonly number[], opts?: { actor?: boolean }): void;
  /** The hero's lantern for the current meter. */
  addHeroLight(x: number, y: number): void;
}

export interface RoomBackdrop {
  anchors: { hero: StagePoint; prop: StagePoint; exit: StagePoint };
  floorY: number;
  begin(t: number, light: number): RoomFrame;
  finish(f: RoomFrame, opts?: { after?: (g: PixelBuffer) => void }): PixelBuffer;
}

const W = 640;
const H = 360;
const G = PAL.gold;

/** The hero's light (lantern / torch), radius from the light meter; none at 0 (ART_DIRECTION §7). */
export function heroLights(meter: number, x: number, y: number, floorY: number): Light[] {
  const r = lightLevel(meter).heroRadius;
  if (r <= 0) return [];
  return [
    { x, y, radius: r, color: LIGHT.lantern, flicker: 0.08, seed: 3, intensity: 1.0 },
    { x, y: floorY, radius: r * 0.8, color: LIGHT.lantern, flicker: 0.08, seed: 3, squash: 0.35, intensity: 0.6 },
  ];
}

/** A small stepped flame (10 fps), size 1 candle … 4 torch. */
export function drawFlame(g: PixelBuffer, x: number, y: number, size: number, t: number, seed: number): void {
  const f = Math.floor(t / 100);
  const h = Math.round(size * 3 + 2 + (noise3(f, seed, 1) < 0.5 ? 1 : 0));
  const lean = Math.round((noise3(f, seed, 2) - 0.5) * size);
  for (let i = 0; i < h; i++) {
    const p = i / h;
    const w = Math.max(0, Math.round(size * (1 - p) * (p < 0.3 ? p / 0.3 : 1)));
    const cx = x + Math.round(lean * p);
    const yy = y - i;
    for (let dx = -w; dx <= w; dx++) {
      const edge = Math.abs(dx) === w && w > 0;
      g.set(cx + dx, yy, p > 0.75 ? G[4]! : edge ? G[4]! : p < 0.35 && Math.abs(dx) < Math.max(1, w - 1) ? G[7]! : G[6]!);
    }
  }
}

class StyleFrameBackdrop implements RoomBackdrop {
  readonly floorY = OSSUARY_LAYOUT.stageY;
  readonly anchors = {
    hero: { x: 150, y: OSSUARY_LAYOUT.stageY },
    prop: { x: 404, y: OSSUARY_LAYOUT.stageY - 6 },
    exit: { x: 600, y: OSSUARY_LAYOUT.wallY + 6 },
  };
  private readonly maps = new Map<number, LightMap>();

  private lightMap(meter: number): LightMap {
    const key = Math.round(meter);
    let lm = this.maps.get(key);
    if (lm) return lm;
    const L = OSSUARY_LAYOUT;
    const lv = lightLevel(meter);
    const shaftEnd = L.shaft.x0 + (L.stageY - L.shaft.y0) * L.shaft.slope;
    lm = new LightMap(W, H, { ambient: lv.ambient, steps: 7, edge: 0.3, vignette: lv.vignette }).setStatic([
      { x: L.rose.x, y: L.rose.y - 4, radius: 210 * L.lightScale, color: LIGHT.moon, squash: 1.3, intensity: 0.35 + 0.15 * (meter / 100) },
      { x: shaftEnd, y: L.stageY + 2, radius: 110 * L.lightScale, color: LIGHT.moon, squash: 0.3, intensity: 0.75 },
      { x: 360, y: L.stageY - 26 * L.k, radius: 230 * L.lightScale, color: [0.72, 0.6, 0.52], squash: 0.42, intensity: lv.fill, falloff: 1.1 },
    ]);
    if (this.maps.size > 8) this.maps.clear();
    this.maps.set(key, lm);
    return lm;
  }

  begin(t: number, light: number): RoomFrame {
    const room = roomStatic(OSSUARY_LAYOUT);
    const g = room.albedo.clone();
    const emissive = room.emissive.slice();
    const occ = new Uint8Array(W * H);
    const L = OSSUARY_LAYOUT;
    const lv = lightLevel(light);
    const lights: Light[] = [];
    room.torches.forEach((tc, i) => {
      if (!lv.torchesLit) return;
      lights.push({ x: tc.x, y: tc.y - 2, radius: 175 * L.lightScale, color: LIGHT.torch, flicker: 0.16, seed: 10 + i, intensity: lv.torch, falloff: 1.8 });
      lights.push({ x: tc.x + 6, y: L.stageY - 6, radius: 120 * L.lightScale, color: LIGHT.torch, flicker: 0.16, seed: 10 + i, squash: 0.32, intensity: 0.8 * lv.torch });
    });
    room.candles.forEach((c, i) => {
      if (!lv.candlesLit(i, room.candles.length)) return;
      lights.push({ x: c.x, y: c.y, radius: lv.candleRadius * L.lightScale, color: LIGHT.candle, flicker: 0.25, seed: 30 + i, intensity: 0.5 * lv.candle });
    });
    const floorY = this.floorY;
    return {
      g,
      emissive,
      occ,
      lights,
      t,
      light,
      put(buf, x, y, colors = [], o = {}) {
        blitEmissive(g, emissive, buf, x, y, colors);
        if (o.actor !== false) {
          for (let j = 0; j < buf.h; j++) {
            const ty = y + j;
            if (ty < 0 || ty >= H) continue;
            for (let i = 0; i < buf.w; i++) {
              const tx = x + i;
              if (tx >= 0 && tx < W && buf.data[j * buf.w + i]! >>> 24) occ[ty * W + tx] = 1;
            }
          }
        }
      },
      addHeroLight(x, y) {
        lights.push(...heroLights(light, x, y, floorY));
      },
    };
  }

  finish(f: RoomFrame, opts: { after?: (g: PixelBuffer) => void } = {}): PixelBuffer {
    const room = roomStatic(OSSUARY_LAYOUT);
    const lm = this.lightMap(f.light);
    lm.render(f.lights, f.t);
    lm.apply(f.g, f.emissive, { floorMask: f.occ });
    const lv = lightLevel(f.light);
    if (lv.torchesLit) room.torches.forEach((tc, i) => drawFlame(f.g, tc.x, tc.y - 1, f.light >= 51 ? 4 : 3, f.t, i));
    room.candles.forEach((c, i) => {
      if (lv.candlesLit(i, room.candles.length)) drawFlame(f.g, c.x, c.y + 1, 1, f.t, 20 + i);
    });
    opts.after?.(f.g);
    return quantize(f.g);
  }
}

let shared: StyleFrameBackdrop | null = null;

/** The backdrop for a room (style-frame Ossuary hall until art-env's `createBackdrop` lands). */
export function roomBackdrop(_spec: BackdropSpec): RoomBackdrop {
  return (shared ??= new StyleFrameBackdrop());
}
