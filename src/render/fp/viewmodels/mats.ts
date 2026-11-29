// Material ramps and the small paint vocabulary of the view models.
//
// A ramp is a list of master-palette colours, dark → light, that already carries the hue shift (STYLE RULES v2
// §10): darks cross into night / violet, lights lean to bone / gold. Near-white steps (steel 8, bone 7, gold 6–7)
// are reserved for 1 px glints and emissives (§4); leather and gloves stop at rust 3 / stone 5 (§18).
// Paint helpers work in object centimetres and never produce a line thinner than one pixel.

import { PAL, type RampName } from '../../pixel/palette';
import { fbm2, hash3, noise3, valueNoise2 } from '../../pixel/prng';
import type { Material, Paint } from './solid';

const P = PAL as unknown as Record<string, readonly number[]>;
const night = (i: number): number => (P.night ?? PAL.stone)[i]!;

/** Pick palette colours by `'ramp.index'` shorthand: `r('night.1', 'steel.2', …)`. */
export function r(...refs: string[]): readonly number[] {
  return refs.map((ref) => {
    const [name, idx] = ref.split('.');
    const ramp = P[name!];
    const c = ramp?.[Number(idx)];
    if (c === undefined) throw new Error(`viewmodels: bad colour ${ref}`);
    return c;
  });
}

export const RAMP = {
  steel: r('night.0', 'night.1', 'night.2', 'steel.2', 'steel.3', 'steel.4', 'steel.5', 'steel.6'),
  /** a blade: dark core, the bright steps only come from the edge streak */
  blade: r('night.0', 'night.1', 'night.2', 'steel.2', 'steel.3', 'steel.4', 'steel.5'),
  mail: r('night.0', 'night.1', 'night.2', 'night.3', 'night.4', 'steel.4'),
  blackened: r('night.0', 'night.0', 'night.1', 'stone.2', 'stone.3', 'night.4', 'night.6'),
  moonglass: r('night.1', 'teal.1', 'teal.2', 'teal.3', 'teal.4', 'teal.5', 'teal.6'),
  bloodSteel: r('night.0', 'blood.0', 'blood.1', 'steel.2', 'steel.3', 'steel.4', 'steel.5'),
  iron: r('night.0', 'night.1', 'stone.2', 'steel.1', 'steel.2', 'steel.3', 'steel.4'),
  rustIron: r('night.0', 'rust.0', 'rust.1', 'rust.2', 'rust.3', 'rust.4'),
  silver: r('night.1', 'night.2', 'night.4', 'steel.4', 'steel.5', 'steel.6', 'steel.7', 'steel.8'),
  brass: r('night.0', 'rust.0', 'rust.1', 'gold.1', 'rust.4', 'gold.2', 'gold.3'),
  gilt: r('night.0', 'rust.0', 'gold.0', 'gold.1', 'gold.2', 'gold.3', 'gold.4'),
  leather: r('night.0', 'night.1', 'stone.1', 'rust.0', 'rust.1', 'rust.2', 'rust.3'),
  darkLeather: r('night.0', 'night.1', 'stone.1', 'stone.2', 'stone.3', 'stone.4'),
  hunterLeather: r('night.0', 'night.1', 'stone.1', 'stone.2', 'stone.3', 'rust.1', 'rust.2'),
  redLeather: r('night.0', 'blood.0', 'blood.1', 'blood.2', 'blood.3'),
  wood: r('night.0', 'rust.0', 'rust.1', 'rust.2', 'rust.3', 'rust.4'),
  darkWood: r('night.0', 'stone.1', 'rust.0', 'rust.1', 'rust.2'),
  ash: r('rust.0', 'rust.1', 'bone.0', 'bone.1', 'bone.2', 'bone.3'),
  bone: r('stone.2', 'bone.0', 'bone.1', 'bone.2', 'bone.3', 'bone.4', 'bone.5', 'bone.6'),
  flesh: r('night.0', 'violet.0', 'flesh.0', 'flesh.1', 'flesh.2', 'flesh.3', 'flesh.4'),
  deadFlesh: r('night.1', 'stone.3', 'flesh.0', 'flesh.1', 'stone.7', 'flesh.3'),
  meat: r('blood.0', 'blood.1', 'blood.2', 'flesh.1', 'blood.4', 'flesh.2'),
  linen: r('stone.2', 'bone.0', 'bone.1', 'bone.2', 'bone.3', 'bone.4', 'bone.5'),
  dirtyLinen: r('night.1', 'stone.2', 'bone.0', 'bone.1', 'bone.2', 'bone.3'),
  canvas: r('night.0', 'rust.0', 'rust.1', 'bone.1', 'bone.2', 'bone.3'),
  wool: r('night.0', 'night.1', 'stone.1', 'stone.2', 'stone.3', 'stone.4', 'stone.5'),
  coat: r('night.0', 'night.1', 'night.2', 'stone.2', 'stone.3', 'stone.4'),
  violetSilk: r('night.0', 'violet.0', 'violet.1', 'violet.2', 'violet.3', 'violet.4'),
  crimson: r('night.0', 'blood.0', 'blood.1', 'blood.2', 'blood.3', 'blood.4'),
  rags: r('night.0', 'stone.1', 'rust.0', 'bone.0', 'bone.1', 'bone.2'),
  parchment: r('rust.1', 'bone.1', 'bone.2', 'bone.3', 'bone.4', 'bone.5'),
  obsidian: r('night.0', 'night.1', 'violet.0', 'night.2', 'violet.2', 'night.5', 'night.8'),
  glass: r('night.1', 'night.2', 'teal.1', 'teal.2', 'teal.3', 'teal.5'),
  blood: r('blood.0', 'blood.1', 'blood.2', 'blood.3', 'blood.4', 'blood.5'),
  driedBlood: r('blood.0', 'blood.0', 'blood.1', 'blood.2', 'blood.3'),
  pitch: r('night.0', 'stone.1', 'stone.2', 'rust.0', 'rust.1'),
  moss: r('night.0', 'sick.0', 'sick.1', 'sick.2', 'sick.3'),
  wax: r('rust.1', 'bone.1', 'bone.2', 'bone.3', 'bone.4', 'bone.5'),
} as const;

/** The glow ramp of a palette ramp name (dark → emissive core), for runes, gems and auras. */
export function glowRamp(name: RampName): readonly number[] {
  switch (name) {
    case 'gold':
      return r('gold.1', 'gold.2', 'gold.3', 'gold.4', 'gold.5', 'gold.6', 'gold.7');
    case 'teal':
      return r('teal.1', 'teal.2', 'teal.3', 'teal.4', 'teal.5', 'teal.6', 'teal.7');
    case 'blood':
      return r('blood.1', 'blood.2', 'blood.3', 'blood.4', 'blood.5', 'blood.6', 'blood.7');
    case 'sick':
      return r('sick.1', 'sick.2', 'sick.3', 'sick.4', 'sick.5', 'sick.6', 'sick.7');
    case 'violet':
      return r('violet.0', 'violet.1', 'violet.2', 'violet.3', 'violet.4', 'violet.5', 'violet.6');
    case 'steel':
      return r('night.3', 'night.5', 'steel.5', 'steel.6', 'steel.7', 'steel.8', 'steel.8');
    case 'bone':
      return r('bone.1', 'bone.2', 'bone.3', 'bone.4', 'bone.5', 'bone.6', 'bone.7');
    default:
      return (PAL[name] as readonly number[]).slice(-7);
  }
}

/** Gem ramp (faceted: dark body, one hot facet). */
export function gemRamp(name: RampName): readonly number[] {
  const g = glowRamp(name);
  return [night(0), g[0]!, g[1]!, g[2]!, g[3]!, g[4]!, g[5]!];
}

export const mat = (ramp: readonly number[], o: Omit<Material, 'ramp'> = {}): Material => ({ ramp, ...o });

// ---- paint helpers ------------------------------------------------------------------------------------------------

/** True inside a line of half-width `hw` cm around distance `d` = 0, never thinner than one pixel. */
export const line = (d: number, hw: number, px: number): boolean => Math.abs(d) < Math.max(hw, 0.55 / px);

/** Position within a repeat of `period`: 0..period. */
export const rep = (x: number, period: number): number => x - Math.floor(x / period) * period;

/** Detail weight: 1 while a `size` cm feature covers ≥ `min` px, fading to 0 below (detail falloff with distance). */
export const lod = (size: number, px: number, min = 1.2): number => Math.max(0, Math.min(1, (size * px - min * 0.6) / (min * 0.6)));

export { fbm2, hash3, noise3, valueNoise2 };

/** Wood grain along v: long streaks, the odd knot. */
export function woodGrain(p: Paint, seed = 0): void {
  const g = fbm2(p.u * 2.2 + seed, p.v * 0.22, seed + 3, 2);
  p.l += (g - 0.5) * 0.3 * lod(0.4, p.px);
  if (line(rep(p.u + Math.sin(p.v * 0.35 + seed) * 0.25, 0.75) - 0.37, 0.05, p.px) && noise3(Math.floor(p.u / 0.75), Math.floor(p.v / 3.1), seed) > 0.35) p.l -= 0.16;
}

/** Leather: soft mottling and creases. */
export function leatherGrain(p: Paint, seed = 0): void {
  const g = fbm2(p.u * 1.3 + seed, p.v * 1.3, seed + 5, 2);
  p.l += (g - 0.5) * 0.22 * lod(0.5, p.px);
}

/** Cloth folds running along v with a period in u (soft bands), plus weave. */
export function clothFolds(p: Paint, period: number, depth: number, seed = 0): void {
  const ph = p.u / period + 0.35 * Math.sin(p.v * 0.21 + seed) + 0.2 * valueNoise2(p.v * 0.15, seed, 7);
  const s = Math.sin(ph * Math.PI * 2);
  p.l += s * depth;
  if (s < -0.82) p.l -= depth * 0.8;
}

/** Riveted mail: staggered rings, 0.9 cm pitch. */
export function mail(p: Paint): void {
  const pitch = 0.95;
  const row = Math.floor(p.v / (pitch * 0.5));
  const fu = rep(p.u + (row & 1 ? pitch / 2 : 0), pitch) / pitch;
  const fv = rep(p.v, pitch * 0.5) / (pitch * 0.5);
  const k = lod(pitch, p.px, 2.2);
  if (k <= 0) {
    p.l -= 0.05;
    return;
  }
  const d = Math.hypot(fu - 0.5, (fv - 0.5) * 0.9);
  if (d < 0.2) p.l -= 0.34 * k;
  else if (fv < 0.35 && fu > 0.25 && fu < 0.75) p.l += 0.2 * k;
  else p.l -= 0.06 * k;
}

/** A rivet / stud centred at (u0, v0): dark seat, lit dome, glint. Returns true when it painted. */
export function rivet(p: Paint, u0: number, v0: number, rad: number, ramp?: readonly number[]): boolean {
  const du = (p.u - u0) * p.px;
  const dv = (p.v - v0) * p.px;
  const rr = Math.max(1.1, rad * p.px);
  const d = Math.hypot(du, dv);
  if (d > rr + 0.8) return false;
  if (ramp) p.ramp = ramp;
  if (d > rr) p.l -= 0.3;
  else if (du - dv > rr * 0.3) p.l += 0.38;
  else p.l += 0.12;
  return true;
}

/** Stitching: dashes of `ramp` along a line at distance `d` (cm) with `along` = distance along it. */
export function stitch(p: Paint, d: number, along: number, ramp: readonly number[], pitch = 0.55): boolean {
  if (!line(d, 0.07, p.px)) return false;
  if (p.px * pitch < 2.4) {
    p.l -= 0.1;
    return true;
  }
  if (rep(along, pitch) < pitch * 0.6) {
    p.ramp = ramp;
    p.l = Math.min(1, p.l + 0.35);
  } else p.l -= 0.12;
  return true;
}

/** Rust and pitting on metal: `amount` 0..1. Swaps to the rust ramp in blotches, pits elsewhere. */
export function rust(p: Paint, amount: number, seed: number): void {
  if (amount <= 0.02) return;
  // rust gathers in a few patches (a low-frequency mask) and eats outward from their middles
  const patch = fbm2(p.u * 0.35 + seed * 0.13, p.v * 0.16, seed, 2);
  // nowhere near a patch: skip the fine noise (most pixels)
  const n = patch * 0.65 + 0.35 < 0.96 - amount * 0.62 ? 0 : fbm2(p.u * 1.1 + seed * 0.7, p.v * 0.6, seed + 7, 3);
  const k = patch * 0.65 + n * 0.35;
  if (k > 1.02 - amount * 0.62) {
    p.ramp = RAMP.rustIron;
    p.l = p.l * 0.85 + (n - 0.5) * 0.3;
  } else if (k > 0.96 - amount * 0.62) p.l -= 0.16;
  // pitting: scattered dark pocks, each with a lit lip
  if (amount > 0.15) {
    const h = hash3(Math.floor(p.u * p.px * 0.5), Math.floor(p.v * p.px * 0.5), seed);
    if (h % 61 < amount * 8) p.l -= 0.22;
  }
}

/** Scratches on a blade: short diagonal nicks, deterministic per seed. */
export function scratches(p: Paint, seed: number, density = 1): void {
  const cell = 2.4;
  const cu = Math.floor(p.u / 0.9);
  const cv = Math.floor(p.v / cell);
  const h = hash3(cu, cv, seed);
  if (h % 100 > 26 * density) return;
  const fu = rep(p.u, 0.9);
  const fv = rep(p.v, cell);
  const slope = ((h >>> 8) % 5) / 4 - 0.5;
  const start = ((h >>> 12) % 10) / 10 * 0.8;
  const length = 0.5 + ((h >>> 16) % 10) / 10;
  if (fv > start && fv < start + length && line(fu - 0.2 - (fv - start) * slope * 0.5, 0.03, p.px)) p.l += (h >>> 20) & 1 ? 0.2 : -0.16;
}

/**
 * Old and fresh blood on a business end. `t` 0 at the clean end → 1 at the bloody end, `amount` 0..1.
 * Dried crust in blood 0–2, wetter toward the end, 1 px glints on the lit side only (§15).
 */
export function bloodStain(p: Paint, t: number, amount: number, seed: number): boolean {
  if (amount <= 0.02) return false;
  // far from the wet end no noise can reach it
  if (t < 1 - amount * 1.15 - 0.2) return false;
  const n = fbm2(p.u * 0.8 + seed * 0.31, p.v * 0.28 - seed, seed + 11, 3);
  // runs: thin streaks trailing back from the wet end
  const run = valueNoise2(p.u * 2.6, seed * 0.7, seed + 2);
  const reach = amount * (0.55 + 0.6 * run);
  const edge = 1 - reach;
  if (t + (n - 0.5) * 0.35 < edge) return false;
  const wet = t + (n - 0.5) * 0.3 - edge;
  p.ramp = wet > 0.22 && amount > 0.5 ? RAMP.blood : RAMP.driedBlood;
  p.l = Math.min(1, p.l * 0.9 + (wet > 0.3 ? 0.18 : 0));
  if (wet > 0.3 && amount > 0.6 && p.l > 0.62 && hash3(Math.floor(p.u * p.px), Math.floor(p.v * p.px * 0.5), seed) % 9 === 0) p.color = PAL.blood[7]!;
  return true;
}

/** Linen wrapping: bands of `pitch` cm spiralling (u around, v along), weave, frayed edges; returns band phase 0..1. */
export function wraps(p: Paint, pitch: number, slant = 0.35, seed = 0): number {
  const ph = rep(p.v + p.u * slant + 0.15 * Math.sin(p.u * 1.7 + seed), pitch) / pitch;
  if (ph < 0.12) p.l -= 0.3;
  else if (ph < 0.3) p.l += 0.12;
  else if (ph > 0.8) p.l -= 0.1;
  if (lod(0.3, p.px, 1.5) > 0.5 && (Math.floor(p.u * p.px) + Math.floor(p.v * p.px)) % 3 === 0) p.l -= 0.06;
  return ph;
}

// ---- engravings ---------------------------------------------------------------------------------------------------

import type { Engraving } from './appearance';

const GLYPHS: readonly number[] = [
  // 3 × 5 runes, 15 bits each (row-major, bit 14 = top-left)
  0b101_101_010_010_010,
  0b111_100_110_100_100,
  0b010_111_010_010_101,
  0b100_110_101_110_100,
  0b101_010_101_010_101,
  0b010_101_111_101_010,
  0b111_001_010_100_111,
  0b001_011_101_011_001,
  0b110_011_110_011_110,
  0b010_010_111_101_101,
];

/**
 * An engraving band centred on u = 0, running along v (cm). Returns 0 outside, 1 on an engraved line, 2 on the
 * accent of the motif (the rune stroke, the eye's pupil): the caller decides groove / inlay / glow.
 * `half` = half width of the band in cm.
 */
export function engraving(kind: Engraving, u: number, v: number, half: number, px: number, seed: number): 0 | 1 | 2 {
  if (kind === 'none' || Math.abs(u) > half) return 0;
  const one = 0.55 / px;
  switch (kind) {
    case 'fuller_lines':
      return line(Math.abs(u) - half * 0.7, 0.04, px) ? 1 : 0;
    case 'script': {
      // a line of blackletter: uprights with joining strokes, word gaps
      const cw = Math.max(0.5, 2.6 / px);
      const i = Math.floor(v / cw);
      const h = hash3(i, 7, seed);
      if (h % 6 === 0) return 0;
      const fv = rep(v, cw) / cw;
      const tall = half * (0.45 + ((h >>> 4) % 4) * 0.14);
      if (fv < 0.45 && Math.abs(u) < tall) return 1;
      if (line(u - (((h >>> 8) & 1) ? tall : -tall) * 0.8, 0.03, px) && fv < 0.95) return 1;
      return 0;
    }
    case 'runes': {
      const cell = Math.max(1.5, 7.5 / px);
      const i = Math.floor(v / cell);
      const g = GLYPHS[hash3(i, 3, seed) % GLYPHS.length]!;
      const gx = Math.floor(((u + half) / (2 * half)) * 5) - 1;
      const gy = Math.floor((rep(v, cell) / cell) * 7) - 1;
      if (gx < 0 || gx > 2 || gy < 0 || gy > 4) return 0;
      return (g >> (14 - (gy * 3 + gx))) & 1 ? 2 : 0;
    }
    case 'thorns': {
      const s = Math.sin(v * 1.3 + seed) * half * 0.55;
      if (line(u - s, 0.05, px)) return 1;
      const k = rep(v, 1.6);
      const side = Math.floor(v / 1.6) & 1 ? 1 : -1;
      if (k < 0.5 && line((u - s) * side - k * 1.1, 0.05, px) && (u - s) * side > 0) return 2;
      return 0;
    }
    case 'scales': {
      const ph = rep(v + (Math.floor((u + half) / (half * 0.66)) & 1 ? 0.6 : 0), 1.2);
      const fu = rep(u + half, half * 0.66) / (half * 0.66) - 0.5;
      return line(ph - 0.5 * (1 - fu * fu * 4), 0.05, px) ? 1 : 0;
    }
    case 'eyes': {
      const cell = 3.2;
      const fv = rep(v, cell) - cell / 2;
      const lid = half * 0.75 * (1 - (fv * fv) / 1.6);
      if (lid <= 0) return line(u, 0.04, px) && Math.abs(fv) < cell / 2 ? 1 : 0;
      if (Math.hypot(u, fv) < Math.max(half * 0.3, one * 1.2)) return 2;
      return line(Math.abs(u) - lid, 0.05, px) ? 1 : 0;
    }
    case 'filigree': {
      const a = Math.sin(v * 1.1 + seed) * half * 0.7;
      const b = Math.sin(v * 1.1 + seed + Math.PI) * half * 0.7;
      if (line(u - a, 0.045, px) || line(u - b, 0.045, px)) return 1;
      return rep(v * 1.1 + seed, Math.PI) < 0.22 && Math.abs(u) < Math.max(one, half * 0.2) ? 2 : 0;
    }
    case 'skulls': {
      const cell = 2.6;
      const fv = rep(v, cell) - cell * 0.45;
      const rr = half * 0.72;
      const d = Math.hypot(u, fv * 0.9);
      if (d < rr) {
        if (Math.abs(Math.abs(u) - rr * 0.42) < Math.max(one, rr * 0.2) && Math.abs(fv + rr * 0.1) < Math.max(one, rr * 0.22)) return 2;
        return d > rr - Math.max(one * 1.4, 0.07) ? 1 : 0;
      }
      return fv > rr && fv < rr + 0.45 && Math.abs(u) < rr * 0.5 && (Math.floor(u * px) & 1) === 0 ? 1 : 0;
    }
    case 'waves': {
      const s = Math.sin(v * 1.9 + seed) * half * 0.35;
      return line(u - s - half * 0.35, 0.045, px) || line(u - s + half * 0.35, 0.045, px) ? 1 : 0;
    }
    case 'tally': {
      const i = Math.floor(v / 0.55);
      const grp = i % 6;
      if (grp === 5) return 0;
      const fv = rep(v, 0.55);
      if (hash3(Math.floor(i / 6), 1, seed) % 4 === 0) return 0;
      return fv < Math.max(one * 1.1, 0.12) && Math.abs(u) < half * 0.8 ? 1 : 0;
    }
    case 'teeth': {
      // two rows of fangs meshing along the band
      const fv = rep(v, 1.1) / 1.1;
      const tri = half * (1 - Math.abs(fv - 0.5) * 2);
      if (Math.abs(u) < Math.max(one, 0.06)) return 1;
      return (Math.floor(v / 1.1) & 1 ? u > 0 && u < tri : u < 0 && -u < tri) ? 2 : 0;
    }
    case 'veins': {
      const s = Math.sin(v * 0.9 + seed) * half * 0.45 + Math.sin(v * 2.3 + seed * 1.7) * half * 0.2;
      if (line(u - s, 0.05, px)) return 2;
      const k = rep(v, 2.3);
      const side = hash3(Math.floor(v / 2.3), 4, seed) & 1 ? 1 : -1;
      return k < 1.3 && line((u - s) * side - k * 0.6, 0.04, px) && (u - s) * side > 0 ? 1 : 0;
    }
    case 'cracks': {
      const i = Math.floor(v / 1.4);
      const a = (noise3(i, 11, seed) - 0.5) * half * 1.5;
      const b = (noise3(i + 1, 11, seed) - 0.5) * half * 1.5;
      const f = rep(v, 1.4) / 1.4;
      if (line(u - (a + (b - a) * f), 0.05, px)) return 1;
      return hash3(i, 12, seed) % 3 === 0 && line(u - a - (f - 0.2) * half * (hash3(i, 13, seed) & 1 ? 1.6 : -1.6), 0.04, px) && f > 0.2 && f < 0.7 ? 1 : 0;
    }
    case 'stars': {
      const cell = 2.2;
      const i = Math.floor(v / cell);
      const h = hash3(i, 21, seed);
      const cu = ((h % 100) / 100 - 0.5) * half * 1.3;
      const cv = (i + 0.3 + ((h >>> 8) % 40) / 100) * cell;
      const du = Math.abs(u - cu);
      const dv = Math.abs(v - cv);
      const arm = (h >>> 16) % 3 === 0 ? 0.55 : 0.3;
      if (du < Math.max(one, 0.07) && dv < Math.max(one, 0.07)) return 2;
      if ((du < Math.max(one * 0.6, 0.04) && dv < arm) || (dv < Math.max(one * 0.6, 0.04) && du < arm)) return 2;
      return hash3(Math.floor(u * 3), Math.floor(v * 3), seed + 5) % 41 === 0 ? 1 : 0;
    }
    case 'chains': {
      const pitch = 1.5;
      const k = Math.floor(v / pitch);
      const fv = rep(v, pitch) / pitch - 0.5;
      if (k & 1) return Math.abs(u) < Math.max(one, half * 0.14) && Math.abs(fv) < 0.6 ? 1 : 0;
      const rr = Math.hypot(u / (half * 0.62), fv / 0.62);
      return rr < 1 && rr > 0.5 ? 2 : 0;
    }
    case 'coins': {
      const cell = 2.6;
      const fv = rep(v, cell) - cell / 2;
      const d = Math.hypot(u, fv);
      const R = Math.min(half * 0.85, 1.05);
      if (line(d - R, 0.06, px)) return 2;
      return d < R && Math.abs(u) < Math.max(one, R * 0.14) && Math.abs(fv) < R * 0.55 ? 1 : 0;
    }
  }
  return 0;
}
