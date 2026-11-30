// Distance fog of the first-person frame: parameters, presets per biome and the fog lookup table (the per-pixel
// pass lives in compose.ts, merged with the relight and the palette clamp).
//
// Fog pulls far pixels toward a cold violet-black (stone[1–2]) in a few discrete LEVELS whose edges are broken up
// with the 4×4 Bayer pattern (stepped like the light bands; never a smooth blend), a little denser near the floor
// (ground mist). Each level maps a palette colour to the nearest colour OF ITS OWN RAMP OR THE STONE RAMP to the
// mix toward the fog colour, so materials fade into stone instead of hopping across hues. Emissive pixels keep
// most of their brightness. The fog colour is dimmed by the ambient below crypt level, so fog never glows in a
// pitch-black room.

import { AMBIENT, type RGB } from '../../pixel/light';
import { PAL, PALETTE_U32, RAMP_NAMES, blue, colorDistance, green, red, rgba } from '../../pixel/palette';
import { RELIGHT_CHAIN } from '../../pixel/relight';
import type { Biome } from '../types';

export interface FpFog {
  /** palette colour the fog tends to (default stone[2]) */
  color?: number;
  /** colour of the void: pixels that look at nothing (default stone[1]) */
  voidColor?: number;
  /** distance from the camera (cells) where the fog starts */
  start: number;
  /** distance where it reaches `max` */
  end: number;
  /** fog opacity at `end` and beyond, 0..1 (default 0.85) */
  max?: number;
  /** extra opacity near the floor, 0..1 (default 0.25), fading out at `floorHeight` (default 0.4 units) */
  floor?: number;
  floorHeight?: number;
  /** number of fog levels (default 5) */
  steps?: number;
  /** width of the dithered zone at level edges, 0 = hard … 1 = dithered everywhere (default 0.35) */
  edge?: number;
  /** how much of the fog emissive pixels ignore, 0..1 (default 0.6) */
  emissiveKeep?: number;
}

/** Fog presets per biome (STYLE.md §5) and `none` for debug views. */
export const FOG: { readonly ossuary: FpFog; readonly crimson_cathedral: FpFog; readonly none: FpFog } = {
  ossuary: { color: PAL.night[2]!, voidColor: PAL.night[1]!, start: 3.2, end: 10.5, max: 0.88, floor: 0.3, floorHeight: 0.4, steps: 5, edge: 0.35 },
  crimson_cathedral: { color: PAL.violet[0]!, voidColor: PAL.stone[1]!, start: 4, end: 13, max: 0.85, floor: 0.2, floorHeight: 0.5, steps: 5, edge: 0.35 },
  none: { start: 1e8, end: 2e8, max: 0, floor: 0 },
};

export function fogFor(biome: Biome): FpFog {
  return FOG[biome];
}

/** Number of master-palette colours. */
export const FP_PALETTE_SIZE = PALETTE_U32.length;
const NP = FP_PALETTE_SIZE;
const rampOfIndex: number[] = [];
const rampStart: number[] = [];
{
  let at = 0;
  RAMP_NAMES.forEach((name, r) => {
    rampStart.push(at);
    for (let i = 0; i < PAL[name].length; i++) rampOfIndex.push(r);
    at += PAL[name].length;
  });
  rampStart.push(at);
}

/**
 * Nearest colour to (r, g, b) among palette entry p's own ramp and the stone ramp; in thick fog (`stoneOnly`) the
 * stone ramp alone, so far things end cold violet-grey whatever they are made of.
 */
function nearestOwnOrStone(p: number, r: number, g: number, b: number, stoneOnly: boolean): number {
  const own = rampOfIndex[p]!;
  let best = PALETTE_U32[p]!;
  let bestD = Infinity;
  const scan = (from: number, to: number) => {
    for (let i = from; i < to; i++) {
      const c = PALETTE_U32[i]!;
      const d = colorDistance(r, g, b, red(c), green(c), blue(c));
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
  };
  if (!stoneOnly) scan(rampStart[own]!, rampStart[own + 1]!);
  // a v2 accent (ADR 0036) fades through the ramp it continues (frost through night…), like it darkens
  const chain = stoneOnly ? undefined : RELIGHT_CHAIN[RAMP_NAMES[own]!];
  if (chain) {
    for (const c of chain) {
      const d = colorDistance(r, g, b, red(c), green(c), blue(c));
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
  }
  if (own !== 0 || stoneOnly) scan(rampStart[0]!, rampStart[1]!);
  return best;
}

/** Fog lookup: [level 0..steps][palette index] → fogged palette colour (level 0 = the palette itself). */
export interface FpFogTable {
  key: string;
  steps: number;
  table: Uint32Array;
}

const CRYPT_LUMA = 0.3 * AMBIENT.crypt[0] + 0.59 * AMBIENT.crypt[1] + 0.11 * AMBIENT.crypt[2];

/** The fog colour under an ambient light: dimmed below crypt level (never brightened). */
export function fogColorUnder(fog: FpFog, ambient: RGB): number {
  const lit = Math.min(1, (0.3 * ambient[0] + 0.59 * ambient[1] + 0.11 * ambient[2]) / CRYPT_LUMA);
  const base = fog.color ?? PAL.stone[2]!;
  return lit >= 1 ? base : rgba(Math.round(red(base) * lit), Math.round(green(base) * lit), Math.round(blue(base) * lit));
}

/** Fog opacity from which every material resolves onto the stone ramp. */
const STONE_ONLY_FROM = 0.6;

export function buildFogTable(color: number, max: number, steps: number): FpFogTable {
  const table = new Uint32Array((steps + 1) * NP);
  const fr = red(color);
  const fg = green(color);
  const fb = blue(color);
  for (let level = 0; level <= steps; level++) {
    const t = (level / steps) * max;
    for (let p = 0; p < NP; p++) {
      const c = PALETTE_U32[p]!;
      table[level * NP + p] =
        level === 0 ? (c | 0xff000000) >>> 0 : (nearestOwnOrStone(p, red(c) + (fr - red(c)) * t, green(c) + (fg - green(c)) * t, blue(c) + (fb - blue(c)) * t, t >= STONE_ONLY_FROM) | 0xff000000) >>> 0;
    }
  }
  return { key: `${color}|${max}|${steps}`, steps, table };
}
