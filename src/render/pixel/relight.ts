// Material-preserving relight (ART_DIRECTION.md "Lighting"): a lit palette colour stays on its OWN ramp; the light
// only picks the step whose luminance matches. Named hops are the exceptions:
//
//   * sink  - below a ramp's darkest step, every material falls into the cold dark of the stone ramp;
//   * hot   - in the hottest band of warm light, stone (only stone) hops onto tan bone[2..4] (fire-lit limestone),
//             never darker than the stone step it replaces;
//   * tint  - strongly coloured light (ghost teal, eldritch violet, blight green, blood red, cold moon on bright
//             surfaces) recolours what it lights strongly onto its own ramp.
//
// Bone stays bone up to bone[7] under any torch; gold appears only on emissives. Lit blood never goes past blood[6]
// (BLOOD_LIT_MAX): a fresh pool under a lantern stays red, never glowing orange; blood[7] exists on screen only
// where it is emissive (unlit). Non-palette pixels (translucent fog) fall back to an RGB multiply and are
// palette-clamped afterwards.

import { PAL, PALETTE_U32, RAMP_NAMES, quantizeKey, type RampName } from './palette';

/** Light classes, from the light multiplier's hue. */
export const LightClass = { Neutral: 0, Warm: 1, Cold: 2, Teal: 3, Violet: 4, Sick: 5, Blood: 6 } as const;
export type LightClass = (typeof LightClass)[keyof typeof LightClass];
const CLASSES = 7;
/** Light level bins over 0..MAX_L. */
const BINS = 64;
const MAX_L = 1.6;

const lum = (c: number) => (c & 255) * 0.3 + ((c >>> 8) & 255) * 0.59 + ((c >>> 16) & 255) * 0.11;

const paletteRamp: RampName[] = [];
const paletteStep: number[] = [];
for (const name of RAMP_NAMES) PAL[name].forEach((_, i) => (paletteRamp.push(name), paletteStep.push(i)));

/** Classify a light multiplier by hue. */
export function lightClass(r: number, g: number, b: number): LightClass {
  const max = Math.max(r, g, b);
  if (max <= 0.0001) return LightClass.Neutral;
  if (r > g * 2 && r > b * 2) return LightClass.Blood;
  if (g > r * 1.35 && b > r * 1.2) return LightClass.Teal;
  if (g > r * 1.3 && g > b * 1.15 && b < r) return LightClass.Sick;
  if (b > g * 1.2 && r > g * 1.05) return LightClass.Violet;
  if (r - b > 0.2 * max) return LightClass.Warm;
  if (b - r > 0.15 * max) return LightClass.Cold;
  return LightClass.Neutral;
}

function nearestOnRamp(ramp: readonly number[], target: number, from = 0, to = ramp.length - 1): number {
  let best = from;
  let bestD = Infinity;
  for (let i = from; i <= to; i++) {
    const d = Math.abs(lum(ramp[i]!) - target);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return ramp[best]!;
}

/** The brightest blood step a lit (non-emissive) pixel can show. */
export const BLOOD_LIT_MAX = 6;

const TINT: Partial<Record<number, RampName>> = {
  [LightClass.Teal]: 'teal',
  [LightClass.Violet]: 'violet',
  [LightClass.Sick]: 'sick',
  [LightClass.Blood]: 'blood',
};

/**
 * The v2 palette extension under light (ADR 0036). Its three ramps are short runs of highlight steps, so "stays
 * on its own ramp" means the ramp it continues: frost falls through `night`, ember through the dark of `gold`,
 * crimson through `blood`, value for value, and below that into the cold dark like everything else. The other
 * way they stop at their own top step. Nothing of the master ramps ever climbs ONTO them: lit blood still ends at
 * blood[6], lit night at night[9]; a v2 accent is on screen only where v2 art painted it. Coloured light does not
 * recolour them either (they are the colour of a light already).
 */
export const RELIGHT_CHAIN: Partial<Record<RampName, readonly number[]>> = {
  frost: [...PAL.night.slice(0, 7), ...PAL.frost],
  ember: [...PAL.gold.slice(0, 4), ...PAL.ember],
  crimson: [...PAL.blood.slice(0, 5), ...PAL.crimson],
};

/** Relit colour of palette entry `p` under light level `l` (luminance of the multiplier) of class `cls`. */
export function relightEntry(p: number, l: number, cls: LightClass): number {
  const rampName = paletteRamp[p]!;
  const c = PALETTE_U32[p]!;
  const target = lum(c) * l;
  const chain = RELIGHT_CHAIN[rampName];
  if (chain) return target < lum(chain[0]!) * 0.85 ? nearestOnRamp(PAL.stone, target, 0, 5) : nearestOnRamp(chain, target);
  const own = PAL[rampName];
  // sink into the cold dark below the ramp's floor
  if (rampName !== 'stone' && target < lum(own[0]!) * 0.85) return nearestOnRamp(PAL.stone, target, 0, 5);
  // strongly coloured light recolours what it lights well
  const tint = TINT[cls];
  if (tint && l > 0.45 && rampName !== tint) return nearestOnRamp(PAL[tint], target, 0, tint === 'blood' ? BLOOD_LIT_MAX : PAL[tint].length - 1);
  // moonlight cools pale surfaces a touch
  if (cls === LightClass.Cold && l > 0.5 && (rampName === 'bone' || rampName === 'flesh') && target < lum(own[3]!)) {
    return nearestOnRamp(PAL.stone, target, 2, 9);
  }
  // fire-lit limestone: in the hottest band of warm light, stone hops onto tan (bone[2..4]) - never darker than the
  // stone step it replaces. The hop follows the light band (not the pixel's step), so it reads as a pool of
  // firelight; the band's Bayer edge returns to grey. (Rust is for flame halos and sconce niches, drawn as emissive.)
  if (rampName === 'stone' && cls === LightClass.Warm && l > 1.08 && paletteStep[p]! >= 3) {
    const lit = nearestOnRamp(own, target);
    const tan = nearestOnRamp(PAL.bone, target, 2, 4);
    return lum(tan) >= lum(lit) ? tan : lit;
  }
  if (rampName === 'blood') return nearestOnRamp(own, target, 0, BLOOD_LIT_MAX);
  return nearestOnRamp(own, target);
}

let table: Uint32Array | undefined;
let index: Int16Array | undefined;

/** [palette entry][bin][class] -> relit colour, built once (~0.1 ms). */
export function relightTable(): Uint32Array {
  if (table) return table;
  const t = new Uint32Array(PALETTE_U32.length * BINS * CLASSES);
  for (let p = 0; p < PALETTE_U32.length; p++) {
    for (let bin = 0; bin < BINS; bin++) {
      const l = ((bin + 0.5) / BINS) * MAX_L;
      for (let cls = 0; cls < CLASSES; cls++) t[(p * BINS + bin) * CLASSES + cls] = relightEntry(p, l, cls as LightClass);
    }
  }
  return (table = t);
}

/** Palette index by quantize key for exact palette colours (-1 elsewhere). */
export function paletteIndexLut(): Int16Array {
  if (index) return index;
  const idx = new Int16Array(1 << 18).fill(-1);
  PALETTE_U32.forEach((c, i) => (idx[quantizeKey(c)] = i));
  return (index = idx);
}

/** Relight one colour under light (r, g, b); off-palette colours are multiplied (clamp them afterwards). */
export function relightColor(c: number, r: number, g: number, b: number): number {
  if (c >>> 24 === 0) return c;
  const p = paletteIndexLut()[quantizeKey(c)]!;
  if (p >= 0 && PALETTE_U32[p] === ((c | 0xff000000) >>> 0)) {
    const l = 0.3 * r + 0.59 * g + 0.11 * b;
    const bin = Math.max(0, Math.min(BINS - 1, Math.floor((l / MAX_L) * BINS)));
    return ((relightTable()[(p * BINS + bin) * CLASSES + lightClass(r, g, b)]! & 0x00ffffff) | (c & 0xff000000)) >>> 0;
  }
  const rr = Math.min(255, (c & 255) * r);
  const gg = Math.min(255, ((c >>> 8) & 255) * g);
  const bb = Math.min(255, ((c >>> 16) & 255) * b);
  return ((c & 0xff000000) | (bb << 16) | (gg << 8) | rr) >>> 0;
}

export const RELIGHT_BINS = BINS;
export const RELIGHT_MAX = MAX_L;
export const RELIGHT_CLASSES = CLASSES;
