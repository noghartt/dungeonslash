// Palette-index tables for the mind passes. A frame is loaded as one palette index per pixel; every pass is a
// table lookup (darker, lighter, grey, onto another ramp), so nothing can leave the master palette.

import { PAL, PALETTE_U32, RAMP_NAMES, quantizeKey, quantizeLut, type RampName } from '../../../pixel/palette';
import { LightClass, paletteIndexLut, relightEntry } from '../../../pixel/relight';

export const PAL_N = PALETTE_U32.length;

const lumOf = (c: number): number => (c & 255) * 0.3 + ((c >>> 8) & 255) * 0.59 + ((c >>> 16) & 255) * 0.11;

/** First palette index of each ramp. */
export const RAMP_START = {} as Record<RampName, number>;
/** Ramp number (index into RAMP_NAMES) and step of each palette index. */
export const RAMP_OF = new Uint8Array(PAL_N);
export const STEP_OF = new Uint8Array(PAL_N);
/** Luminance 0..255 of each palette index. */
export const LUM = new Uint8Array(PAL_N);
{
  let i = 0;
  RAMP_NAMES.forEach((name, r) => {
    RAMP_START[name] = i;
    PAL[name].forEach((c, step) => {
      RAMP_OF[i] = r;
      STEP_OF[i] = step;
      LUM[i] = Math.round(lumOf(c));
      i++;
    });
  });
}

export const RAMP_ID = Object.fromEntries(RAMP_NAMES.map((n, i) => [n, i])) as Record<RampName, number>;

/** Palette index of a ramp step (clamped): `pi('blood', 6)`. */
export function pi(ramp: RampName, step: number): number {
  const n = PAL[ramp].length;
  return RAMP_START[ramp] + (step < 0 ? 0 : step >= n ? n - 1 : step);
}

export const INK_I = pi('stone', 0);

const indexOfColor = (c: number): number => paletteIndexLut()[quantizeKey(c)]!;

function nearestOn(ramp: RampName, lum: number, from = 0, to = PAL[ramp].length - 1): number {
  let best = from;
  let bestD = Infinity;
  for (let s = from; s <= to; s++) {
    const d = Math.abs(LUM[RAMP_START[ramp] + s]! - lum);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return RAMP_START[ramp] + best;
}

function table(fn: (i: number) => number): Uint8Array {
  const t = new Uint8Array(PAL_N);
  for (let i = 0; i < PAL_N; i++) t[i] = fn(i);
  return t;
}

/** Identity. */
export const SAME = table((i) => i);

/**
 * Light levels of SHADE: level 0 leaves the frame alone, 9 is the dark of an unlit crypt. They go through the
 * game's material-preserving relight, so a darkened colour stays on its ramp and then sinks into cold stone.
 */
export const SHADE_LEVELS = [1, 0.84, 0.7, 0.57, 0.45, 0.34, 0.25, 0.17, 0.1, 0.04] as const;
export const SHADE_MAX = SHADE_LEVELS.length - 1;
/** SHADE[n][i]: palette index i, n levels darker. */
export const SHADE: readonly Uint8Array[] = SHADE_LEVELS.map((l) => (l >= 1 ? SAME : table((i) => indexOfColor(relightEntry(i, l, LightClass.Neutral)))));
/** The same, but flames and ghost-light survive: gold 5–7 and teal 6–7 lose two levels at most (darkness, not blindness). */
export const SHADE_KEEP: readonly Uint8Array[] = SHADE.map((t, n) =>
  table((i) => {
    const r = RAMP_NAMES[RAMP_OF[i]!]!;
    const s = STEP_OF[i]!;
    const glow = (r === 'gold' && s >= 5) || (r === 'teal' && s >= 6) || (r === 'bone' && s >= 7);
    return glow ? SHADE[Math.min(n, 2)]![i]! : t[i]!;
  }),
);

/** One and two steps along the colour's own ramp. */
export const UP1 = table((i) => pi(RAMP_NAMES[RAMP_OF[i]!]!, STEP_OF[i]! + 1));
export const UP2 = table((i) => UP1[UP1[i]!]!);
export const UP3 = table((i) => UP1[UP2[i]!]!);
/** One step down the ramp; a ramp's darkest step falls into the stone below it. */
export const DOWN1 = table((i) => {
  const r = RAMP_NAMES[RAMP_OF[i]!]!;
  const s = STEP_OF[i]!;
  if (s > 0) return i - 1;
  if (r === 'stone') return i;
  let best = INK_I;
  for (let k = 0; k <= 3; k++) if (LUM[pi('stone', k)]! < LUM[i]!) best = pi('stone', k);
  return best;
});
export const DOWN2 = table((i) => DOWN1[DOWN1[i]!]!);
export const DOWN3 = table((i) => DOWN1[DOWN2[i]!]!);

/** Colour drained: the stone step of the same brightness (cold violet-grey, the dungeon's own dark). */
export const GREY = table((i) => nearestOn('stone', LUM[i]!));
/** Colder still: steel for the lights, stone for the darks. */
export const COLD = table((i) => (LUM[i]! > 70 ? nearestOn('steel', LUM[i]!) : nearestOn('stone', LUM[i]!)));

/**
 * Colour draining in three steps, weakest hues first: 1 = earth, flesh, moss and bruise go grey (bone, blood, fire
 * and ghost-light stay); 2 = only blood and the cores of flames are left; 3 = `GREY`.
 */
export const DRAIN: readonly Uint8Array[] = [
  SAME,
  table((i) => {
    const r = RAMP_NAMES[RAMP_OF[i]!]!;
    return r === 'rust' || r === 'flesh' || r === 'sick' || r === 'violet' ? GREY[i]! : r === 'teal' ? COLD[i]! : i;
  }),
  table((i) => {
    const r = RAMP_NAMES[RAMP_OF[i]!]!;
    const s = STEP_OF[i]!;
    return r === 'blood' ? (s > 0 ? i - 1 : i) : r === 'gold' && s >= 5 ? pi('bone', s) : GREY[i]!;
  }),
  GREY,
];

const tints = new Map<string, Uint8Array>();
/**
 * Onto another ramp at the same brightness (red bloom → blood, golden calm → gold, ghosts → teal). `lift` adds
 * to the brightness first; `max` caps the step (lit blood never passes blood[6] unless asked).
 */
export function tint(ramp: RampName, lift = 0, max = PAL[ramp].length - 1): Uint8Array {
  const key = `${ramp}:${lift}:${max}`;
  let t = tints.get(key);
  if (!t) tints.set(key, (t = table((i) => nearestOn(ramp, Math.min(255, LUM[i]! + lift), 0, max))));
  return t;
}

/** More contrast: darks one step down, lights one step up. */
export const CONTRAST = table((i) => (LUM[i]! < 46 ? DOWN1[i]! : LUM[i]! > 120 ? UP1[i]! : i));

let keyToIndex: Uint8Array | undefined;
/** Quantize-key → palette index for any colour (nearest palette colour for off-palette input). */
export function indexLut(): Uint8Array {
  if (keyToIndex) return keyToIndex;
  const q = quantizeLut();
  const exact = paletteIndexLut();
  const t = new Uint8Array(1 << 18);
  // The mind passes read a FINISHED frame: every pixel is already an exact palette colour, and a palette colour
  // owns its cell here — the v2 accents too (ADR 0036), which the master-only quantize table would otherwise turn
  // into their nearest master colour on every frame the mind touches. Any other cell: the nearest master colour.
  for (let k = 0; k < t.length; k++) t[k] = exact[k]! >= 0 ? exact[k]! : exact[quantizeKey(q[k]!)]!;
  return (keyToIndex = t);
}

/** Compose two remaps: first `a`, then `b`. */
export function chain(a: Uint8Array, b: Uint8Array): Uint8Array {
  return table((i) => b[a[i]!]!);
}

export const isRamp = (i: number, ramp: RampName): boolean => RAMP_OF[i] === RAMP_ID[ramp];
