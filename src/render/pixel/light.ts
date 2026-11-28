// Light map (ADR 0009): the scene is drawn fully lit; this map = ambient darkness + stepped, dithered radial
// lights, multiplied over it. Then emissive art (flames, eyes, sparks) is drawn on top unlit, and the frame is
// clamped to the master palette.
//
//   const lm = new LightMap(640, 360, { ambient: [0.10, 0.09, 0.16] });
//   lm.render([{ x: 100, y: 120, radius: 140, color: TORCH, flicker: 0.12, seed: 1 }], tMs);
//   lm.apply(scene);           // multiply
//   quantize(scene);           // palette clamp (post.ts)

import type { PixelBuffer } from './buffer';
import { bayer4 } from './dither';
import { smoothNoise } from './prng';
import { PALETTE_U32, quantizeKey } from './palette';
import { RELIGHT_BINS, RELIGHT_CLASSES, RELIGHT_MAX, lightClass, paletteIndexLut, relightTable } from './relight';

export type RGB = readonly [number, number, number];

/** Light colour presets (multipliers; >1 overbrightens near the source). */
export const LIGHT = {
  torch: [1.15, 0.98, 0.8] as RGB,
  candle: [1.1, 0.94, 0.74] as RGB,
  lantern: [1.12, 1.0, 0.84] as RGB,
  moon: [0.55, 0.68, 0.9] as RGB,
  ghost: [0.45, 0.95, 0.8] as RGB,
  eldritch: [0.8, 0.45, 1.0] as RGB,
  blight: [0.65, 0.9, 0.35] as RGB,
  blood: [1.1, 0.3, 0.25] as RGB,
  muzzle: [1.6, 1.4, 1.0] as RGB,
} as const;

/**
 * The light floor for actors (ART_DIRECTION.md "Lighting"): the fight must read at every light level, so pixels
 * flagged in `ApplyOptions.floorMask` are lit at least this much (cold-neutral, ~50 %).
 */
export const AMBIENT_ACTOR_FLOOR: RGB = [0.5, 0.49, 0.56];

export interface ApplyOptions {
  /** 'ramp' (default): material-preserving relight; 'multiply': raw RGB multiply */
  mode?: 'ramp' | 'multiply';
  /** 1 byte per pixel: pixels that get the actor light floor */
  floorMask?: Uint8Array;
  /** the floor itself (default AMBIENT_ACTOR_FLOOR) */
  floor?: RGB;
}

/** Ambient presets: how dark the unlit dungeon is. */
export const AMBIENT = {
  crypt: [0.13, 0.12, 0.2] as RGB,
  pitch: [0.06, 0.055, 0.1] as RGB,
  dusk: [0.3, 0.26, 0.36] as RGB,
  lit: [1, 1, 1] as RGB,
} as const;

export interface Light {
  x: number;
  y: number;
  /** Distance (px) where the light reaches zero. */
  radius: number;
  color: RGB;
  /** Intensity multiplier (default 1). */
  intensity?: number;
  /** Flicker amplitude 0..1 (radius and intensity wobble), deterministic in time via `seed`. */
  flicker?: number;
  seed?: number;
  /** Vertical squash: < 1 flattens the light into a floor pool, > 1 stretches it (shafts). Default 1. */
  squash?: number;
  /** Falloff exponent: higher = tighter hot core. Default 1.4. */
  falloff?: number;
}

export interface LightMapOptions {
  ambient?: RGB;
  /** Number of brightness bands per light (default 6). */
  steps?: number;
  /** Width of the dithered transition at band edges, 0 = hard steps, 1 = dithered everywhere. Default 0.45. */
  edge?: number;
  /** Light computed per `cell` x `cell` pixels (2 = chunkier bands). Default 1. */
  cell?: number;
  /** Max multiplier after summing (prevents blowing out to white). Default 1.6. */
  maxLight?: number;
  /** 0..1: darken the ambient toward the frame edges (cheap vignette). Default 0. */
  vignette?: number;
}

/** Deterministic flicker factor around 1 for time t (ms). */
export function flickerAt(tMs: number, seed: number, amount: number): number {
  if (!amount) return 1;
  const a = smoothNoise(tMs * 0.011, seed) - 0.5;
  const b = smoothNoise(tMs * 0.037, seed + 17) - 0.5;
  return 1 + amount * (a * 1.4 + b * 0.6);
}

export class LightMap {
  readonly w: number;
  readonly h: number;
  /** Per-pixel RGB multipliers after render(). */
  readonly rgb: Float32Array;
  ambient: RGB;
  /** Band structure is fixed per map (light footprints are cached against it): set it in the constructor. */
  readonly steps: number;
  readonly edge: number;
  readonly cell: number;
  maxLight: number;
  vignette: number;

  constructor(w: number, h: number, opts: LightMapOptions = {}) {
    if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0) throw new Error(`bad light map size ${w}x${h}`);
    const steps = opts.steps ?? 6;
    const edge = opts.edge ?? 0.45;
    const cell = opts.cell ?? 1;
    if (!Number.isInteger(steps) || steps < 1 || steps > 255) throw new Error(`light map steps must be an integer 1..255: ${steps}`);
    if (!Number.isInteger(cell) || cell < 1) throw new Error(`light map cell must be an integer >= 1: ${cell}`);
    if (!(edge >= 0 && edge <= 1)) throw new Error(`light map edge must be 0..1: ${edge}`);
    this.w = w;
    this.h = h;
    this.rgb = new Float32Array(w * h * 3);
    this.ambient = opts.ambient ?? AMBIENT.crypt;
    this.steps = steps;
    this.edge = edge;
    this.cell = cell;
    this.maxLight = opts.maxLight ?? 1.6;
    this.vignette = opts.vignette ?? 0;
  }

  /** Stepped, dithered falloff for a normalized distance d (0 centre .. 1 edge). */
  private stepped(f: number, x: number, y: number): number {
    const steps = this.steps;
    const v = f * steps;
    const band = Math.floor(v);
    let frac = v - band;
    // squeeze the dither into a narrow zone around each band edge
    const e = Math.max(0.0001, this.edge);
    frac = Math.min(1, Math.max(0, (frac - 0.5) / e + 0.5));
    const up = frac > bayer4(x, y) ? 1 : 0;
    return Math.min(steps, band + up) / steps;
  }

  private base: Float32Array | undefined;

  /**
   * Bake ambient + vignette + lights that never change (no flicker, no motion) once; render() then starts from
   * this base and only adds the dynamic lights. Call again whenever the static set or the ambient changes.
   */
  setStatic(lights: readonly Light[]): this {
    this.fillAmbient(this.rgb);
    for (const L of lights) this.addLight(this.rgb, L, 0);
    this.base = this.rgb.slice();
    return this;
  }

  clearStatic(): this {
    this.base = undefined;
    return this;
  }

  /** Compute the map for these (dynamic) lights at time tMs, on top of the static base if one is set. */
  render(lights: readonly Light[], tMs = 0): this {
    const rgb = this.rgb;
    if (this.base) rgb.set(this.base);
    else this.fillAmbient(rgb);
    for (const L of lights) this.addLight(rgb, L, tMs);
    const m = this.maxLight;
    for (let i = 0; i < rgb.length; i++) if (rgb[i]! > m) rgb[i] = m;
    return this;
  }

  private fillAmbient(rgb: Float32Array): void {
    const { w, h } = this;
    const [ar, ag, ab] = this.ambient;
    const vig = this.vignette;
    for (let y = 0; y < h; y++) {
      const ny = (y + 0.5) / h - 0.5;
      for (let x = 0; x < w; x++) {
        let k = 1;
        if (vig > 0) {
          const nx = (x + 0.5) / w - 0.5;
          k = Math.max(0, 1 - vig * (nx * nx * 2.2 + ny * ny * 2.8));
        }
        const i = (y * w + x) * 3;
        rgb[i] = ar * k;
        rgb[i + 1] = ag * k;
        rgb[i + 2] = ab * k;
      }
    }
  }

  /**
   * Band pattern of one light footprint: per pixel of the bounding box, its stepped band (0..steps). Cached by
   * position/size/shape, so a flickering torch costs one table walk per frame instead of sqrt/pow/dither per pixel.
   */
  private pattern(x: number, y: number, radius: number, squash: number, p: number): { x0: number; y0: number; bw: number; bands: Uint8Array } {
    const key = `${x}|${y}|${radius}|${squash}|${p}|${this.steps}|${this.edge}|${this.cell}`;
    const hit = this.patterns.get(key);
    if (hit) {
      // refresh LRU position
      this.patterns.delete(key);
      this.patterns.set(key, hit);
      return hit;
    }
    const { w, h, cell, steps } = this;
    const x0 = Math.max(0, Math.floor(x - radius));
    const x1 = Math.min(w - 1, Math.ceil(x + radius));
    const y0 = Math.max(0, Math.floor(y - radius * squash));
    const y1 = Math.min(h - 1, Math.ceil(y + radius * squash));
    const bw = Math.max(0, x1 - x0 + 1);
    const bh = Math.max(0, y1 - y0 + 1);
    const bands = new Uint8Array(bw * bh);
    const inv = 1 / radius;
    // evaluate once per light cell (cell x cell pixels), then fill the cell's pixels
    for (let sy = Math.floor(y0 / cell); sy <= Math.floor(y1 / cell); sy++) {
      const dy = (sy * cell + cell / 2 - y) / squash;
      const dy2 = dy * dy;
      for (let sx = Math.floor(x0 / cell); sx <= Math.floor(x1 / cell); sx++) {
        const dx = sx * cell + cell / 2 - x;
        const d2 = (dx * dx + dy2) * inv * inv;
        if (d2 >= 1) continue;
        const band = Math.round(this.stepped(Math.pow(1 - Math.sqrt(d2), p), sx, sy) * steps);
        if (band === 0) continue;
        for (let yy = Math.max(y0, sy * cell); yy <= Math.min(y1, sy * cell + cell - 1); yy++) {
          for (let xx = Math.max(x0, sx * cell); xx <= Math.min(x1, sx * cell + cell - 1); xx++) {
            bands[(yy - y0) * bw + (xx - x0)] = band;
          }
        }
      }
    }
    const made = { x0, y0, bw, bands };
    this.patterns.set(key, made);
    this.patternBytes += bands.byteLength;
    // bounded by count and by bytes (big torches are ~150 KB each), oldest first
    while (this.patterns.size > 512 || this.patternBytes > LightMap.PATTERN_BUDGET) {
      const oldest = this.patterns.keys().next().value!;
      this.patternBytes -= this.patterns.get(oldest)!.bands.byteLength;
      this.patterns.delete(oldest);
    }
    return made;
  }

  /** Byte budget of the light footprint cache per map. */
  static PATTERN_BUDGET = 16 * 1024 * 1024;
  private patterns = new Map<string, { x0: number; y0: number; bw: number; bands: Uint8Array }>();
  private patternBytes = 0;

  private addLight(rgb: Float32Array, L: Light, tMs: number): void {
    const w = this.w;
    const fl = flickerAt(tMs, L.seed ?? 0, L.flicker ?? 0);
    // radius breathes with the flicker, snapped to whole pixels so footprints can be cached
    const radius = Math.round(L.radius * (1 + ((L.flicker ?? 0) > 0 ? (fl - 1) * 0.5 : 0)));
    const inten = (L.intensity ?? 1) * fl;
    if (inten <= 0 || radius <= 0) return;
    const { x0, y0, bw, bands } = this.pattern(Math.round(L.x), Math.round(L.y), radius, L.squash ?? 1, L.falloff ?? 1.4);
    const k0 = inten / this.steps;
    const lr = L.color[0] * k0;
    const lg = L.color[1] * k0;
    const lb = L.color[2] * k0;
    const bh = bw > 0 ? bands.length / bw : 0;
    for (let j = 0; j < bh; j++) {
      const row = j * bw;
      let k = ((y0 + j) * w + x0) * 3;
      for (let i = 0; i < bw; i++, k += 3) {
        const b = bands[row + i]!;
        if (b === 0) continue;
        rgb[k] = rgb[k]! + lr * b;
        rgb[k + 1] = rgb[k + 1]! + lg * b;
        rgb[k + 2] = rgb[k + 2]! + lb * b;
      }
    }
  }

  /** Light value (average of channels) at a pixel; useful to light particles or fog by hand. */
  at(x: number, y: number): RGB {
    x = Math.max(0, Math.min(this.w - 1, Math.floor(x)));
    y = Math.max(0, Math.min(this.h - 1, Math.floor(y)));
    const k = (y * this.w + x) * 3;
    return [this.rgb[k]!, this.rgb[k + 1]!, this.rgb[k + 2]!];
  }

  /**
   * Light the scene in place (the ADR 0009 composite). Default `opts.mode: 'ramp'`: material-preserving relight
   * (relight.ts) — every palette colour stays on its own ramp and only picks the step the light reaches, with the
   * named hops (sink into stone dark, hot stone -> rust, coloured-light tints). `mode: 'multiply'` is the raw RGB
   * multiply. Pixels set in `emissive` (1 byte per pixel) are left unlit: flames, eyes, lantern glass, magic.
   * Pixels set in `opts.floorMask` (actors) get at least `opts.floor` light.
   */
  apply(scene: PixelBuffer, emissive?: Uint8Array, opts: ApplyOptions = {}): PixelBuffer {
    if (scene.w !== this.w || scene.h !== this.h) throw new Error('light map size mismatch');
    const mode = opts.mode ?? 'ramp';
    const floorMask = opts.floorMask;
    const floor = opts.floor ?? AMBIENT_ACTOR_FLOOR;
    const d = scene.data;
    const rgb = this.rgb;
    const table = relightTable();
    const idx = paletteIndexLut();
    const bins = RELIGHT_BINS;
    const classes = RELIGHT_CLASSES;
    const binScale = bins / RELIGHT_MAX;
    for (let i = 0; i < d.length; i++) {
      const c = d[i]!;
      if (c >>> 24 === 0 || (emissive && emissive[i])) continue;
      const k = i * 3;
      let lr = rgb[k]!;
      let lg = rgb[k + 1]!;
      let lb = rgb[k + 2]!;
      if (floorMask && floorMask[i]) {
        // actors never sink below a readable floor, whatever the light meter says
        if (lr < floor[0]) lr = floor[0];
        if (lg < floor[1]) lg = floor[1];
        if (lb < floor[2]) lb = floor[2];
      }
      if (mode === 'ramp') {
        const p = idx[quantizeKey(c)]!;
        if (p >= 0 && PALETTE_U32[p] === ((c | 0xff000000) >>> 0)) {
          let bin = Math.floor((0.3 * lr + 0.59 * lg + 0.11 * lb) * binScale);
          bin = bin < 0 ? 0 : bin >= bins ? bins - 1 : bin;
          d[i] = ((table[(p * bins + bin) * classes + lightClass(lr, lg, lb)]! & 0x00ffffff) | (c & 0xff000000)) >>> 0;
          continue;
        }
      }
      let r = (c & 255) * lr;
      let g = ((c >>> 8) & 255) * lg;
      let b = ((c >>> 16) & 255) * lb;
      r = r > 255 ? 255 : r;
      g = g > 255 ? 255 : g;
      b = b > 255 ? 255 : b;
      d[i] = ((c & 0xff000000) | (b << 16) | (g << 8) | r) >>> 0;
    }
    return scene;
  }

  /** Greyscale-ish visualisation of the map (for the gallery / debugging). */
  debugInto(out: PixelBuffer): PixelBuffer {
    const rgb = this.rgb;
    for (let i = 0; i < out.data.length; i++) {
      const k = i * 3;
      const r = Math.min(255, (rgb[k]! / this.maxLight) * 255) | 0;
      const g = Math.min(255, (rgb[k + 1]! / this.maxLight) * 255) | 0;
      const b = Math.min(255, (rgb[k + 2]! / this.maxLight) * 255) | 0;
      out.data[i] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
    }
    return out;
  }
}

/**
 * Blit `src` into `dst` at (dx, dy) and flag the pixels whose colour is in `emissiveColors` in `mask`
 * (dst.w x dst.h bytes) so LightMap.apply leaves them unlit.
 */
export function blitEmissive(dst: PixelBuffer, mask: Uint8Array, src: PixelBuffer, dx: number, dy: number, emissiveColors: readonly number[]): void {
  dx = Math.round(dx);
  dy = Math.round(dy);
  const set = new Set(emissiveColors.map((c) => c >>> 0));
  for (let y = 0; y < src.h; y++) {
    const ty = dy + y;
    if (ty < 0 || ty >= dst.h) continue;
    for (let x = 0; x < src.w; x++) {
      const tx = dx + x;
      if (tx < 0 || tx >= dst.w) continue;
      const c = src.data[y * src.w + x]!;
      if (c >>> 24 === 0) continue;
      const i = ty * dst.w + tx;
      dst.data[i] = c;
      mask[i] = set.has(c) ? 1 : 0;
    }
  }
}
