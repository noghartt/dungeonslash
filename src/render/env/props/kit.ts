// Prop sprite kit: a padded canvas with the anchor (feet / base centre) at a known pixel, material tone helpers,
// and the finishing pass (1 px ink outline around the whole silhouette, ART_DIRECTION.md §5).

import { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import type { Light } from '../../pixel/light';
import { PAL, ramp, type RampName } from '../../pixel/palette';
import { outline } from '../../pixel/post';
import { valueNoise2 } from '../../pixel/prng';

/** A prop rendered for the room: fully lit albedo with an ink outline. */
export interface PropSprite {
  buf: PixelBuffer;
  /** anchor (base centre, where it stands on the floor) inside `buf` */
  ox: number;
  oy: number;
  /** colours that stay unlit (flames, glass, glints) — pass to `BackdropFrame.put` */
  emissive: readonly number[];
  /** lights relative to the anchor (x, y are offsets) */
  lights: Light[];
  /** points (relative to the anchor) where FX may emit: smoke, embers, drips, sparkle */
  emitters: { kind: 'smoke' | 'embers' | 'drip' | 'sparkle' | 'flies'; dx: number; dy: number }[];
  /** clickable box relative to the anchor */
  hit: { x: number; y: number; w: number; h: number };
}

/** Flame colours (emissive: never relit). */
export const FLAME_EMISSIVE: readonly number[] = [PAL.gold[5]!, PAL.gold[6]!, PAL.gold[7]!];

export class PropCanvas {
  readonly g: PixelBuffer;
  readonly lights: Light[] = [];
  readonly emitters: PropSprite['emitters'] = [];
  emissive: number[] = [];
  /** anchor inside the buffer */
  constructor(
    readonly w: number,
    readonly h: number,
    readonly ox: number,
    readonly oy: number,
  ) {
    this.g = new PixelBuffer(w, h);
  }

  /** Absolute x of an anchor-relative x. */
  X(dx: number): number {
    return this.ox + dx;
  }

  Y(dy: number): number {
    return this.oy + dy;
  }

  light(dx: number, dy: number, l: Omit<Light, 'x' | 'y'>): void {
    this.lights.push({ ...l, x: dx, y: dy });
  }

  emit(kind: PropSprite['emitters'][number]['kind'], dx: number, dy: number): void {
    this.emitters.push({ kind, dx, dy });
  }

  /** Outline the silhouette (ink, 4-connected) and package. `hit` defaults to the opaque bounds. */
  done(opts: { outline?: boolean } = {}): PropSprite {
    if (opts.outline !== false) outline(this.g);
    const b = this.g.bounds() ?? { x: 0, y: 0, w: 1, h: 1 };
    return {
      buf: this.g,
      ox: this.ox,
      oy: this.oy,
      emissive: this.emissive,
      lights: this.lights,
      emitters: this.emitters,
      hit: { x: b.x - this.ox, y: b.y - this.oy, w: b.w, h: b.h },
    };
  }
}

/** Wood with vertical (planks) or horizontal grain, lit by `v` (ramp index). */
export function wood(x: number, y: number, v: number, vertical = true, rampName: RampName = 'rust'): number {
  const n = vertical ? valueNoise2(x / 1.3, y / 7, 11) : valueNoise2(x / 7, y / 1.3, 12);
  return ramp(rampName, v + (n - 0.5) * 0.9 + (bayer4(x, y) - 0.5) * 0.4);
}

/** Stone with soft mottling. */
export function stone(x: number, y: number, v: number, rampName: RampName = 'stone'): number {
  return ramp(rampName, v + (valueNoise2(x / 3, y / 3, 21) - 0.5) * 0.7 + (bayer4(x, y) - 0.5) * 0.5);
}

/** Tone of a flat face lit from the upper left: `u` 0 (left/lit) .. 1 (right/shadow). */
export function face(base: number, u: number, span = 1.6): number {
  return base + (0.5 - u) * span;
}

export const S = PAL.stone;
export const B = PAL.bone;
export const R = PAL.rust;
export const G = PAL.gold;
export const T = PAL.teal;
export const ST = PAL.steel;
export const BL = PAL.blood;
export const V = PAL.violet;
export const SK = PAL.sick;
export const FL = PAL.flesh;
