/**
 * The room behind the fight, behind a small port so the scene does not care who paints it.
 *
 * The real thing is `createBackdrop` of src/render/env (art-env: biomes, room variants, boss arenas, fixtures that
 * gutter with the light meter, foreground silhouettes). Until that module is in main this file backs the port with
 * the style-frame Ossuary hall (`roomStatic`, src/render/pixel/styleframe): the same staging, one room, lit by
 * the same rules. Switching is replacing `createBattleBackdrop` below; the port is shaped after the env API
 * (`begin` → draw decals and actors into the albedo → `finish` lights it, adds glow and foreground, clamps).
 */
import type { DungeonId, RoomType } from '../../../data/ids';
import { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { LIGHT, LightMap, flickerAt, type Light } from '../../pixel/light';
import { PAL } from '../../pixel/palette';
import { noise3 } from '../../pixel/prng';
import { quantize } from '../../pixel/post';
import { OSSUARY_LAYOUT, lightLevel, roomStatic } from '../../pixel/styleframe/ossuary';
import { STAGE } from './layout';

export interface BackdropSpec {
  dungeon: DungeonId;
  roomType: RoomType;
  variant: number;
  seed: number;
  depth: number;
}

/** A light-giving fixture of the room (flame base), as the FX system's atmosphere wants it. */
export interface PortFixture {
  kind: 'torch' | 'candle';
  x: number;
  y: number;
  seed: number;
}

/** A frame being composed: draw fully lit art into `g`, flag unlit pixels in `emissive` and actor pixels in `occ`. */
export interface PortFrame {
  g: PixelBuffer;
  emissive: Uint8Array;
  occ: Uint8Array;
  /** dynamic lights of this frame; the room's own are already in */
  lights: Light[];
  t: number;
  light: number;
}

export interface BattleBackdrop {
  /** true: the room paints and lights its own flames (the FX system then only adds smoke and sparks) */
  readonly lightsFixtures: boolean;
  /** true: the room draws its own fog (the FX system's fog stays off) */
  readonly drawsFog: boolean;
  /** where floor decals / wall splats may land (640×360 bytes), when the room knows */
  readonly masks?: { floorMask: Uint8Array; wallMask: Uint8Array };
  /** fixtures burning at this light meter */
  fixtures(meter: number): PortFixture[];
  /** Start a frame at scene time `t` (ms) and light meter 0..100. The returned frame is reused: do not keep it. */
  begin(t: number, meter: number): PortFrame;
  /** Add the hero's own light (lantern / torch) held at (x, y). */
  addHeroLight(frame: PortFrame, x: number, y: number): void;
  /** Light the frame, run `overlay` on the lit picture (FX glow, numbers), add the foreground, clamp to the palette. */
  finish(frame: PortFrame, overlay: (g: PixelBuffer, lm: LightMap) => void): PixelBuffer;
}

// ---- the style-frame hall ----------------------------------------------------------------------------------------

const W = STAGE.w;
const H = STAGE.h;

/** Teardrop flame, stepped at 10 fps: size 1 = candle, 3–4 = torch. Drawn after lighting (emissive). */
function flame(g: PixelBuffer, x: number, y: number, size: number, t: number, seed: number): void {
  const G = PAL.gold;
  const f = Math.floor(t / 100);
  const h = Math.round(size * 3 + 2 + (noise3(f, seed, 1) < 0.5 ? 1 : 0));
  for (let i = 0; i < h; i++) {
    const k = i / h;
    const w = Math.round(size * 0.9 * (k < 0.2 ? 0.55 + k * 2.2 : 1 - (k - 0.2) / 0.8));
    const sway = Math.round((noise3(f, seed, i + 7) - 0.5) * 2.4 * k);
    for (let dx = -w; dx <= w; dx++) {
      const core = Math.abs(dx) <= w * 0.45;
      g.set(x + dx + sway, y - i, core ? (k < 0.55 ? G[7]! : G[6]!) : k < 0.6 ? G[5]! : G[4]!);
    }
  }
}

/** Dithered warm glow around a torch flame. */
function halo(g: PixelBuffer, x: number, y: number, r: number): void {
  const G = PAL.gold;
  for (let yy = y - r; yy <= y + r; yy++) {
    for (let xx = x - r; xx <= x + r; xx++) {
      const d = Math.hypot(xx - x, yy - y) / r;
      if (d > 1) continue;
      if ((1 - d) * 0.55 > bayer4(xx, yy)) g.set(xx, yy, d < 0.45 ? G[4]! : G[2]!);
    }
  }
}

class StyleFrameBackdrop implements BattleBackdrop {
  // this room adds its fixtures' light and paints their flames itself (the FX system adds smoke and sparks)
  readonly lightsFixtures = true;
  readonly drawsFog = false;
  private readonly room = roomStatic(OSSUARY_LAYOUT);
  private readonly g = new PixelBuffer(W, H);
  private readonly emissive = new Uint8Array(W * H);
  private readonly occ = new Uint8Array(W * H);
  private readonly frame: PortFrame = { g: this.g, emissive: this.emissive, occ: this.occ, lights: [], t: 0, light: 100 };
  private lm: LightMap | null = null;
  private lmMeter = -1;

  fixtures(meter: number): PortFixture[] {
    const lv = lightLevel(meter);
    const out: PortFixture[] = [];
    if (lv.torchesLit) this.room.torches.forEach((t, i) => out.push({ kind: 'torch', x: t.x, y: t.y, seed: 11 + i }));
    const n = this.room.candles.length;
    this.room.candles.forEach((c, i) => {
      if (lv.candlesLit(i, n)) out.push({ kind: 'candle', x: c.x, y: c.y + 1, seed: 46 + i });
    });
    return out;
  }

  /** Ambient, vignette, the moon through the rose window and the stage fill: baked once per meter value. */
  private lightMap(meter: number): LightMap {
    const m = Math.round(meter);
    if (this.lm && this.lmMeter === m) return this.lm;
    const L = OSSUARY_LAYOUT;
    const lv = lightLevel(m);
    const ls = L.lightScale;
    const lm = this.lm ?? new LightMap(W, H, { steps: 7, edge: 0.3 });
    lm.ambient = lv.ambient;
    lm.vignette = lv.vignette;
    const shaftEnd = L.shaft.x0 + (L.stageY - L.shaft.y0) * L.shaft.slope;
    lm.setStatic([
      { x: L.rose.x, y: L.rose.y - 4, radius: 210 * ls, color: LIGHT.moon, squash: 1.3, intensity: 0.35 + 0.15 * (m / 100) },
      { x: shaftEnd, y: L.stageY + 2, radius: 110 * ls, color: LIGHT.moon, squash: 0.3, intensity: 0.75 },
      { x: 360, y: L.stageY - 26 * L.k, radius: 230 * ls, color: [0.72, 0.6, 0.52], squash: 0.42, intensity: lv.fill, falloff: 1.1 },
    ]);
    this.lm = lm;
    this.lmMeter = m;
    return lm;
  }

  begin(t: number, meter: number): PortFrame {
    const f = this.frame;
    f.g.copyFrom(this.room.albedo);
    f.emissive.set(this.room.emissive);
    f.occ.fill(0);
    f.lights.length = 0;
    f.t = t;
    f.light = meter;
    // the fixtures' light: torches with the pool they throw on the floor, candles
    const lv = lightLevel(meter);
    const ls = OSSUARY_LAYOUT.lightScale;
    for (const fx of this.fixtures(meter)) {
      if (fx.kind === 'torch') {
        f.lights.push({ x: fx.x, y: fx.y - 2, radius: 175 * ls, color: LIGHT.torch, flicker: 0.16, seed: fx.seed, intensity: lv.torch, falloff: 1.8 });
        f.lights.push({ x: fx.x + 6, y: STAGE.floorY - 6, radius: 120 * ls, color: LIGHT.torch, flicker: 0.16, seed: fx.seed, squash: 0.32, intensity: 0.8 * lv.torch });
      } else {
        f.lights.push({ x: fx.x, y: fx.y, radius: lv.candleRadius * ls, color: LIGHT.candle, flicker: 0.25, seed: fx.seed, intensity: 0.5 * lv.candle });
      }
    }
    return f;
  }

  addHeroLight(frame: PortFrame, x: number, y: number): void {
    const r = lightLevel(frame.light).heroRadius;
    if (r <= 0) return;
    // The lantern is the biggest moving light on the stage, and a light's footprint is computed per pixel the first
    // time it is seen at a position and radius. So: positions on a 4 px grid and a steady radius (the flame's
    // flicker goes into the intensity alone) — a lunge then walks through footprints that are already cached.
    const qx = Math.round(x / 4) * 4;
    const qy = Math.round(y / 4) * 4;
    const k = flickerAt(frame.t, 3, 0.08);
    frame.lights.push({ x: qx, y: qy, radius: r, color: LIGHT.lantern, intensity: k });
    frame.lights.push({ x: qx, y: STAGE.floorY, radius: Math.round(r * 0.8), color: LIGHT.lantern, squash: 0.35, intensity: 0.6 * k });
  }

  finish(frame: PortFrame, overlay: (g: PixelBuffer, lm: LightMap) => void): PixelBuffer {
    const lm = this.lightMap(frame.light);
    lm.render(frame.lights, frame.t);
    lm.apply(frame.g, frame.emissive, { floorMask: frame.occ });
    for (const fx of this.fixtures(frame.light)) {
      if (fx.kind === 'torch') {
        halo(frame.g, fx.x, fx.y - 4, Math.round(9 * OSSUARY_LAYOUT.k * (0.5 + frame.light / 200)));
        flame(frame.g, fx.x, fx.y - 1, frame.light >= 51 ? 4 : 3, frame.t, fx.seed);
      } else flame(frame.g, fx.x, fx.y, 1, frame.t, fx.seed);
    }
    overlay(frame.g, lm);
    this.foreground(frame.g, lm);
    return quantize(frame.g);
  }

  /** Ink rubble along the bottom edge with a rim where the room behind it is lit (the deck covers most of it). */
  private foreground(g: PixelBuffer, lm: LightMap): void {
    const S = PAL.stone;
    const R = PAL.rust;
    for (let x = 0; x < W; x++) {
      const h = Math.round(4 + 3 * Math.sin(x * 0.07) + 2 * Math.sin(x * 0.31 + 1));
      const top = H - Math.max(0, h);
      for (let y = top; y < H; y++) {
        if (y === top) {
          const [r] = lm.at(x, y - 8);
          g.set(x, y, r > 0.95 ? R[3]! : r > 0.5 ? R[2]! : S[2]!);
        } else g.set(x, y, bayer4(x, y) < 0.08 ? S[1]! : S[0]!);
      }
    }
  }
}

let hall: StyleFrameBackdrop | null = null;

/** The backdrop for a room. Until src/render/env lands every room is the style-frame hall. */
export function createBattleBackdrop(_spec: BackdropSpec): BattleBackdrop {
  return (hall ??= new StyleFrameBackdrop());
}
