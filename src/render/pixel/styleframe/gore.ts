// Gore reference: blood decals (pools, splats, drag smears, wall drips) and a deterministic gore burst
// (droplets with motion streaks, mist, bone chips) whose droplets land and stay as decals. art-world turns this
// into the render/fx particle + decal systems; the look and colour rules are in ART_DIRECTION.md "Gore".

import { PixelBuffer } from '../buffer';
import { bayer4 } from '../dither';
import { PAL } from '../palette';
import { noise3, prng, valueNoise2 } from '../prng';

const BL = PAL.blood;
const B = PAL.bone;

export type BloodKind = 'fresh' | 'undead';

/** Colour ramp slice for a blood kind: [rim, dark, mid, light, wet highlight]. */
export function bloodTones(kind: BloodKind): [number, number, number, number, number] {
  return kind === 'fresh'
    ? [BL[2]!, BL[4]!, BL[5]!, BL[6]!, BL[7]!]
    : [BL[1]!, BL[2]!, BL[3]!, BL[4]!, BL[6]!];
}

/**
 * Floor splat decal (already squashed for the floor's perspective). Irregular blob + satellite drops thrown
 * along `dir` (radians, 0 = right). Dark rim, lighter body, a wet glint up-left.
 */
export function splatDecal(seed: number, radius: number, opts: { squash?: number; dir?: number; kind?: BloodKind; drops?: number } = {}): PixelBuffer {
  const squash = opts.squash ?? 0.45;
  const dir = opts.dir ?? 0;
  const [rim, dark, mid, light, wet] = bloodTones(opts.kind ?? 'fresh');
  const rng = prng(seed);
  const W = Math.ceil(radius * 4.5) + 4;
  const H = Math.ceil(radius * 4.5 * squash) + 4;
  const g = new PixelBuffer(W, H);
  const cx = W / 2;
  const cy = H / 2;
  const blob = (bx: number, by: number, r: number, s: number) => {
    for (let y = Math.floor(by - r * squash - 2); y <= by + r * squash + 2; y++) {
      for (let x = Math.floor(bx - r - 2); x <= bx + r + 2; x++) {
        const dx = (x + 0.5 - bx) / r;
        const dy = (y + 0.5 - by) / (r * squash);
        const n = valueNoise2(x / 2.2, y / 1.4, s) * 0.55;
        const d = Math.sqrt(dx * dx + dy * dy) - n;
        if (d > 0.62) continue;
        const c = d > 0.48 ? rim : d > 0.3 ? dark : d > 0.08 || rng.chance(0.3) ? mid : light;
        g.set(x, y, c);
      }
    }
  };
  blob(cx, cy, radius, seed);
  const n = opts.drops ?? Math.round(radius * 1.5);
  for (let i = 0; i < n; i++) {
    const a = dir + rng.jitter(0.9);
    const dist = radius * rng.range(0.9, 2.1);
    const r = Math.max(0.8, radius * rng.range(0.12, 0.35) * (1.6 - dist / (radius * 2.1)));
    blob(cx + Math.cos(a) * dist, cy + Math.sin(a) * dist * squash, r, seed + i + 1);
  }
  // wet glint on the main blob
  g.set(Math.round(cx - radius * 0.3), Math.round(cy - radius * squash * 0.3), wet);
  g.set(Math.round(cx - radius * 0.3) + 1, Math.round(cy - radius * squash * 0.3), light);
  return g;
}

/** Large pool with a glossy highlight line (under a corpse / where something bled out). */
export function poolDecal(seed: number, w: number, h: number, kind: BloodKind = 'fresh'): PixelBuffer {
  const [rim, dark, mid, light, wet] = bloodTones(kind);
  const g = new PixelBuffer(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w / 2) / (w / 2);
      const dy = (y + 0.5 - h / 2) / (h / 2);
      const n = valueNoise2(x / 6, y / 3, seed) * 0.5 + valueNoise2(x / 2, y / 1.5, seed + 9) * 0.15;
      const d = Math.sqrt(dx * dx + dy * dy) - n * 0.6;
      if (d > 0.72) continue;
      let c = d > 0.62 ? rim : d > 0.5 ? dark : mid;
      // glossy band
      if (d < 0.4 && Math.abs(dy + 0.2 + dx * 0.15) < 0.09 && bayer4(x, y) < 0.7) c = d < 0.2 ? wet : light;
      g.set(x, y, c);
    }
  }
  return g;
}

/**
 * Drag smear along a polyline (something pulled across the floor): streaky band whose width breathes, broken by
 * gaps, thinning and dithering out toward the end.
 */
export function drawSmear(g: PixelBuffer, pts: readonly [number, number][], width: number, seed: number, kind: BloodKind = 'fresh'): void {
  const [rim, dark, mid, light] = bloodTones(kind);
  let total = 0;
  for (let i = 0; i + 1 < pts.length; i++) total += Math.hypot(pts[i + 1]![0] - pts[i]![0], pts[i + 1]![1] - pts[i]![1]);
  let acc = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x0, y0] = pts[i]!;
    const [x1, y1] = pts[i + 1]!;
    const len = Math.hypot(x1 - x0, y1 - y0);
    for (let s = 0; s <= len; s += 0.5) {
      const d = acc + s;
      const t = d / total;
      // gaps where the dragged thing lifted off the floor
      if (valueNoise2(d / 9, 0.5, seed + 3) < 0.28) continue;
      const x = x0 + ((x1 - x0) * s) / len;
      const y = y0 + ((y1 - y0) * s) / len + (valueNoise2(d / 14, 1.5, seed + 4) - 0.5) * 2;
      const hw = width * (1 - t * 0.6) * (0.6 + valueNoise2(d / 6, 2.5, seed + 5) * 0.8);
      for (let k = -hw; k <= hw; k += 0.5) {
        const py = Math.round(y + k * 0.5);
        const px = Math.round(x);
        if (t > 0.55 && (t - 0.55) * 2.2 > bayer4(px, py)) continue;
        const streak = noise3(Math.round(k * 2), 0, seed) < 0.35;
        const edge = Math.abs(k) > hw - 0.6;
        g.set(px, py, edge ? rim : streak ? dark : t < 0.15 && noise3(px, py, seed) < 0.2 ? light : mid);
      }
    }
    acc += len;
  }
}

/** Blood running down a wall from a splash at (x, y). */
export function drawWallDrips(g: PixelBuffer, x: number, y: number, seed: number, kind: BloodKind = 'fresh'): void {
  const [rim, dark, mid, light] = bloodTones(kind);
  const rng = prng(seed);
  for (let i = 0; i < 9; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(0, 6);
    g.set(Math.round(x + Math.cos(a) * r), Math.round(y + Math.sin(a) * r * 0.7), rng.chance(0.5) ? dark : mid);
  }
  g.fillEllipse(x - 3, y - 2, 6, 4, mid);
  g.set(x - 1, y - 1, light);
  for (let i = 0; i < 4; i++) {
    const dx = Math.round(x - 3 + rng.int(0, 6));
    const len = rng.int(4, 16);
    for (let k = 0; k < len; k++) g.set(dx, y + 1 + k, k > len - 3 ? rim : dark);
    g.set(dx, y + len + 1, mid);
  }
}

// ---- gore burst -----------------------------------------------------------------------------------------------

export interface BurstOptions {
  x: number;
  y: number;
  /** floor line at the burst's depth (landing y = floorY +- depth jitter) */
  floorY: number;
  /** main direction (radians, 0 = right, -PI/2 = up) and spread */
  dir: number;
  spread: number;
  speed: number;
  count: number;
  kind: BloodKind;
  /** bone chips mixed in (skeletons, crushed skulls) */
  chips?: number;
  seed: number;
}

interface Particle {
  x0: number;
  y0: number;
  vx: number;
  vy: number;
  floor: number;
  size: number;
  chip: boolean;
  shade: number;
}

const GRAV = 0.00042; // px / ms^2

function makeParticles(o: BurstOptions): Particle[] {
  const rng = prng(o.seed);
  const out: Particle[] = [];
  const total = o.count + (o.chips ?? 0);
  for (let i = 0; i < total; i++) {
    const chip = i >= o.count;
    const a = o.dir + rng.jitter(o.spread);
    const sp = o.speed * rng.range(0.35, 1.05) * (chip ? 0.8 : 1);
    out.push({
      x0: o.x + rng.jitter(1.5),
      y0: o.y + rng.jitter(1.5),
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      floor: o.floorY + rng.range(-6, 10),
      size: chip ? rng.int(1, 2) : rng.chance(0.25) ? 2 : 1,
      chip,
      shade: rng.int(0, 3),
    });
  }
  return out;
}

function landTime(p: Particle): number {
  // y0 + vy t + g t^2 / 2 = floor
  const a = GRAV / 2;
  const b = p.vy;
  const c = p.y0 - p.floor;
  const disc = b * b - 4 * a * c;
  return disc < 0 ? Infinity : (-b + Math.sqrt(disc)) / (2 * a);
}

/**
 * Draw a burst `t` ms after it started: flying droplets (with streaks), mist puffs, bone chips; droplets that
 * reached the floor are drawn as tiny splats into `floor` (persistent) or into `g` if no floor buffer.
 */
export function drawBurst(g: PixelBuffer, o: BurstOptions, t: number, floor?: PixelBuffer): void {
  if (t < 0) return;
  const [rim, dark, mid, light, wet] = bloodTones(o.kind);
  const tones = [dark, mid, light, wet];
  // mist: expanding, thinning stipple
  if (t < 420) {
    const k = t / 420;
    const r = 2 + k * 9;
    for (let y = Math.floor(o.y - r); y <= o.y + r; y++) {
      for (let x = Math.floor(o.x - r); x <= o.x + r; x++) {
        const d = Math.hypot(x - o.x - Math.cos(o.dir) * k * 6, (y - o.y - Math.sin(o.dir) * k * 6) * 1.2) / r;
        if (d > 1) continue;
        const a = (1 - d) * (1 - k) * 0.9;
        if (a > bayer4(x, y) + 0.1) g.set(x, y, d < 0.4 && k < 0.4 ? mid : dark);
      }
    }
  }
  for (const p of makeParticles(o)) {
    const tl = landTime(p);
    if (t >= tl) {
      const lx = Math.round(p.x0 + p.vx * tl);
      const ly = Math.round(p.floor);
      const dst = floor ?? g;
      if (p.chip) {
        dst.set(lx, ly, B[4]!);
        if (p.size > 1) dst.set(lx + 1, ly, B[2]!);
      } else {
        dst.set(lx, ly, tones[Math.min(1, p.shade)]!);
        dst.set(lx + 1, ly, rim);
        if (p.size > 1) {
          dst.set(lx - 1, ly, tones[Math.min(1, p.shade)]!);
          dst.set(lx, ly - 1, rim);
        }
      }
      continue;
    }
    const x = p.x0 + p.vx * t;
    const y = p.y0 + p.vy * t + (GRAV / 2) * t * t;
    const vy = p.vy + GRAV * t;
    if (p.chip) {
      const spin = Math.floor(t / 60) % 2;
      g.set(Math.round(x), Math.round(y), B[5]!);
      if (p.size > 1) g.set(Math.round(x) + (spin ? 1 : 0), Math.round(y) + (spin ? 0 : 1), B[3]!);
      continue;
    }
    const c = tones[p.shade]!;
    // motion streak: one trailing pixel against the velocity
    const sx = Math.round(x - p.vx * 10);
    const sy = Math.round(y - vy * 10);
    g.set(sx, sy, dark);
    g.set(Math.round(x), Math.round(y), c);
    if (p.size > 1) g.set(Math.round(x) + 1, Math.round(y), c);
  }
}

// ---- gibs ---------------------------------------------------------------------------------------------------

export interface GibFlight {
  x: number;
  y: number;
  /** rotation in radians, snapped to 45 degree steps (pixel art rotation) */
  angle: number;
  /** 'air' while flying, 'roll' after touching the floor, 'rest' when still */
  phase: 'air' | 'roll' | 'rest';
}

/**
 * Deterministic gib trajectory: launched from (x0, y0) with velocity (vx, vy) px/ms and spin (rad/ms), lands on
 * `floorY` (the gib's resting centre line), bounces once (30 %), rolls with friction, then rests. Pure function of t.
 * Heavy gibs read better with ~2x droplet gravity (they must land within ~0.6 s).
 */
export function gibFlight(t: number, x0: number, y0: number, vx: number, vy: number, spin: number, floorY: number, gravity = GRAV): GibFlight {
  const g = gravity;
  const snap = (a: number) => Math.round(a / (Math.PI / 4)) * (Math.PI / 4);
  t = Math.max(0, t);
  // first contact: y0 + vy t + g t^2 / 2 = floorY
  const disc = vy * vy + 2 * g * (floorY - y0);
  const t1 = disc < 0 ? Infinity : (-vy + Math.sqrt(disc)) / g;
  if (t < t1) return { x: x0 + vx * t, y: y0 + vy * t + (g / 2) * t * t, angle: snap(spin * t), phase: 'air' };
  const xLand = x0 + vx * t1;
  const vyLand = vy + g * t1;
  // one small bounce
  const bvy = -0.3 * Math.abs(vyLand);
  const bvx = vx * 0.5;
  const tb = (-2 * bvy) / g; // time back to the floor
  const u = t - t1;
  if (u < tb) return { x: xLand + bvx * u, y: floorY + bvy * u + (g / 2) * u * u, angle: snap(spin * (t1 + u * 0.5)), phase: 'air' };
  // roll: decelerating, stop after `roll` ms
  const roll = 420;
  const v = bvx * 0.8;
  const r = Math.min(u - tb, roll);
  const dx = v * r - (v / (2 * roll)) * r * r;
  const xr = xLand + bvx * tb + dx;
  return { x: xr, y: floorY, angle: snap(spin * (t1 + tb * 0.5) + dx / 4), phase: u - tb >= roll ? 'rest' : 'roll' };
}
