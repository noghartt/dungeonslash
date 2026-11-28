// Materials: how a surface sits on its ramp under the house light (upper-left key). Used as shaders for
// PixelBuffer.capsule and as tone pickers for polygons. See docs/ART_DIRECTION.md "Shading".

import { bayer4 } from './dither';
import { ramp, type RampName } from './palette';

export interface Material {
  ramp: RampName;
  /** mid tone index */
  base: number;
  /** steps into shadow on the dark side (default 1) */
  shadow?: number;
  /** steps up on the lit side (default 1) */
  light?: number;
  /** add a 1-step specular highlight on the most lit sliver (metal, wet blood, bone) */
  specular?: boolean;
  /** dither the band edges (cloth, stone) instead of hard bands (metal, bone) */
  soft?: boolean;
}

export const MAT = {
  bone: { ramp: 'bone', base: 4, shadow: 2, light: 1, specular: true },
  oldBone: { ramp: 'bone', base: 3, shadow: 2, light: 1 },
  steel: { ramp: 'steel', base: 4, shadow: 2, light: 2, specular: true },
  darkSteel: { ramp: 'steel', base: 2, shadow: 1, light: 2, specular: true },
  rustyIron: { ramp: 'rust', base: 3, shadow: 2, light: 1 },
  leather: { ramp: 'rust', base: 2, shadow: 1, light: 1 },
  darkLeather: { ramp: 'rust', base: 1, shadow: 1, light: 1 },
  wood: { ramp: 'rust', base: 3, shadow: 1, light: 1, soft: true },
  cloth: { ramp: 'stone', base: 3, shadow: 2, light: 1, soft: true },
  bloodCloth: { ramp: 'blood', base: 2, shadow: 2, light: 1, soft: true },
  flesh: { ramp: 'flesh', base: 3, shadow: 2, light: 1 },
  stone: { ramp: 'stone', base: 6, shadow: 2, light: 1, soft: true },
  gold: { ramp: 'gold', base: 3, shadow: 2, light: 2, specular: true },
  blood: { ramp: 'blood', base: 4, shadow: 2, light: 1, specular: true },
} as const satisfies Record<string, Material>;

/**
 * Tone for a light-facing value s in [-1, 1] (+1 faces the light). Bands: deep shadow < -0.55 < shadow < 0 <
 * mid < 0.45 < lit < 0.8 < specular.
 */
export function tone(m: Material, s: number, x = 0, y = 0): number {
  const sh = m.shadow ?? 1;
  const li = m.light ?? 1;
  let v: number;
  if (m.soft) s += (bayer4(x, y) - 0.5) * 0.5;
  if (s < -0.55) v = m.base - sh;
  else if (s < -0.1) v = m.base - Math.min(1, sh);
  else if (s < 0.45) v = m.base;
  else if (s < 0.8 || !m.specular) v = m.base + Math.min(1, li);
  else v = m.base + li;
  return ramp(m.ramp, v);
}

/** Capsule shader for a material: `g.capsule(x0, y0, x1, y1, 2, 1.5, shader(MAT.bone))`. */
export function shader(m: Material): (s: number, t: number, x: number, y: number) => number {
  return (s, _t, x, y) => tone(m, s, x, y);
}

/** Flat colour of a material at an offset from its base (e.g. -1 for a seam line). */
export function matColor(m: Material, offset = 0): number {
  return ramp(m.ramp, m.base + offset);
}

/** Vertical tone ramp for fills: lighter at the top (`t` = 0) to darker at the bottom, dithered. */
export function verticalTone(name: RampName, top: number, bottom: number): (x: number, y: number, t: number) => number {
  return (x, y, t) => {
    const v = top + (bottom - top) * t + (bayer4(x, y) - 0.5);
    return ramp(name, Math.round(v));
  };
}

