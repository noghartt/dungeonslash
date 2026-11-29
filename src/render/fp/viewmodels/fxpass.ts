// Screen-space passes over a resolved view model: flames, enchant auras and their particles, smears, muzzle
// flashes, cast orbs, sparks. Everything here is emissive, deterministic in time (10 fps cels) and on-palette.
// Dither is allowed here and only here (STYLE RULES v2 §13, §17: the outer ring of a glow).

import type { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { PAL } from '../../pixel/palette';
import { fbm2, hash3, noise3 } from '../../pixel/prng';
import { ELEMENT_STYLE, type FpElement } from './appearance';
import { glowRamp } from './mats';

export interface FxTarget {
  buf: PixelBuffer;
  emissive: Uint8Array;
}

function put(t: FxTarget, x: number, y: number, c: number, over = true): void {
  x = Math.round(x);
  y = Math.round(y);
  const { buf } = t;
  if (x < 0 || y < 0 || x >= buf.w || y >= buf.h) return;
  const k = y * buf.w + x;
  if (!over && buf.data[k]! >>> 24) return;
  buf.data[k] = c >>> 0;
  t.emissive[k] = 255;
}

/**
 * A flame rooted at (x, y), `size` px tall, on a 7-step glow ramp (gold for fire; teal, violet… for strange
 * fires). Teardrop body that leans and licks, a hot core, detached tongues and sparks. `cel` = 10 fps frame.
 */
export function flame(t: FxTarget, x: number, y: number, size: number, cel: number, seed: number, ramp: readonly number[], lean = 0): void {
  const h = Math.max(3, Math.round(size * (0.86 + 0.28 * noise3(cel, seed, 1))));
  const hw = Math.max(1.4, size * 0.3);
  const sway = (noise3(cel, seed, 2) - 0.5) * size * 0.3 + lean * size;
  for (let i = -1; i < h; i++) {
    const k = (i + 0.5) / h;
    const prof = k < 0 ? 0.7 : k < 0.28 ? 0.72 + 0.28 * Math.sqrt(k / 0.28) : Math.pow(1 - (k - 0.28) / 0.72, 0.9);
    const lick = Math.sin(k * 7 - cel * 1.3 + seed) * size * 0.05 * k;
    const cx = x + sway * k * k + lick;
    const half = hw * prof * (0.9 + 0.2 * noise3(cel, i >> 1, seed + 3));
    for (let px = Math.floor(cx - half); px <= Math.ceil(cx + half); px++) {
      const u = Math.abs(px + 0.5 - cx) / (half + 0.5);
      if (u > 1) continue;
      // heat: hot low in the middle, cooling outward and upward, torn by noise
      const heat = (1 - u * u) * (1.05 - k * 0.8) + (fbm2(px * 0.35, (y - i) * 0.3 + cel * 0.9, seed, 2) - 0.5) * 0.5;
      if (heat < 0.12) continue;
      const idx = heat > 0.92 ? 6 : heat > 0.74 ? 5 : heat > 0.54 ? 4 : heat > 0.36 ? 3 : heat > 0.22 ? 2 : 1;
      put(t, px, y - i, ramp[idx]!);
    }
  }
  // tongues torn off the tip, and sparks
  for (let j = 0; j < 3; j++) {
    const life = (cel + j * 3 + (seed % 5)) % 7;
    const r = noise3(Math.floor((cel + j * 3) / 7), j, seed + 9);
    const px = x + sway + (r - 0.5) * hw * 2.2 + Math.sin(life * 0.9 + j) * 1.5;
    const py = y - h - life * (1.6 + r * 1.6) + 2;
    if (life < 5) {
      put(t, px, py, ramp[life < 2 ? 4 : life < 4 ? 3 : 2]!);
      if (life < 3 && size > 9) put(t, px, py - 1, ramp[3]!);
    }
  }
}

/** Sparks / embers rising from (x, y): `n` motes with 1 px trails on a glow ramp. */
export function embers(t: FxTarget, x: number, y: number, spread: number, rise: number, cel: number, seed: number, ramp: readonly number[], n = 5): void {
  for (let j = 0; j < n; j++) {
    const period = 9 + (hash3(j, seed, 5) % 7);
    const life = (cel + (hash3(j, seed, 6) % period)) % period;
    const gen = Math.floor((cel + (hash3(j, seed, 6) % period)) / period);
    const r1 = noise3(gen, j, seed + 11);
    const r2 = noise3(gen, j, seed + 12);
    const k = life / period;
    if (k > 0.85) continue;
    const px = x + (r1 - 0.5) * spread * 2 + Math.sin(life * 0.7 + j * 2) * 2.2 * k * 3;
    const py = y - k * rise * (0.6 + r2 * 0.8);
    put(t, px, py, ramp[k < 0.3 ? 6 : k < 0.55 ? 4 : 3]!);
    if (k < 0.5) put(t, px, py + 1, ramp[3]!, false);
  }
}

/** Drops falling from points along a segment (blood, bile): a bead that swells, falls with a streak, repeats. */
export function drips(t: FxTarget, x0: number, y0: number, x1: number, y1: number, cel: number, seed: number, ramp: readonly number[], n = 3, floorY = 9999): void {
  for (let j = 0; j < n; j++) {
    const period = 14 + (hash3(j, seed, 1) % 9);
    const ph = (cel + (hash3(j, seed, 2) % period)) % period;
    const gen = Math.floor((cel + (hash3(j, seed, 2) % period)) / period);
    const u = 0.15 + 0.8 * noise3(gen, j, seed + 3);
    const px = x0 + (x1 - x0) * u;
    const py = y0 + (y1 - y0) * u;
    if (ph < 5) {
      // swelling bead
      put(t, px, py + 1, ramp[3]!);
      if (ph > 2) put(t, px, py + 2, ramp[ph > 3 ? 5 : 4]!);
      continue;
    }
    const fall = ph - 5;
    const yy = py + 2 + fall * fall * 1.1 + fall * 2;
    if (yy > floorY) continue;
    put(t, px, yy, ramp[5]!);
    put(t, px, yy - 1, ramp[4]!);
    if (fall > 1) put(t, px, yy - 2, ramp[3]!);
    if (fall > 2) put(t, px, yy - 3, ramp[2]!, false);
  }
}

/**
 * Glow around every pixel flagged in `tag` (value `which`): a core tint on the silhouette's rim, then up to three
 * rings, each one ramp step dimmer, the last one Bayer-dithered (§17). Written only into empty pixels.
 */
export function aura(t: FxTarget, tag: Uint8Array, which: number, ramp: readonly number[], strength: number, cel: number, seed: number): void {
  const { buf } = t;
  const { w, h } = buf;
  // one ring hugging the metal, a second sparse one for a strong charge: the steel must still read
  const rings = strength > 0.8 ? 2 : 1;
  // distance transform (chamfer, small radius) from tagged pixels through empty space
  const INF = 99;
  const d = new Uint8Array(w * h).fill(INF);
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (tag[y * w + x] === which) {
        d[y * w + x] = 0;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return;
  const R = rings + 2;
  x0 = Math.max(0, x0 - R);
  y0 = Math.max(0, y0 - R);
  x1 = Math.min(w - 1, x1 + R);
  y1 = Math.min(h - 1, y1 + R);
  for (let pass = 0; pass < 2; pass++) {
    const fwd = pass === 0;
    for (let yy = fwd ? y0 : y1; fwd ? yy <= y1 : yy >= y0; yy += fwd ? 1 : -1) {
      for (let xx = fwd ? x0 : x1; fwd ? xx <= x1 : xx >= x0; xx += fwd ? 1 : -1) {
        const k = yy * w + xx;
        let v = d[k]!;
        const nx = fwd ? xx - 1 : xx + 1;
        const ny = fwd ? yy - 1 : yy + 1;
        if (nx >= 0 && nx < w) v = Math.min(v, d[yy * w + nx]! + 1);
        if (ny >= 0 && ny < h) v = Math.min(v, d[ny * w + xx]! + 1);
        d[k] = v;
      }
    }
  }
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const k = y * w + x;
      const dist = d[k]!;
      if (dist === 0 || dist > rings + 1 || buf.data[k]! >>> 24) continue;
      // the glow breathes: a slow wave runs along the blade
      const wave = fbm2(x * 0.08 + cel * 0.11, y * 0.08 - cel * 0.07, seed, 2);
      const reach = rings * (0.55 + 0.75 * wave) * (0.6 + 0.4 * strength);
      if (dist > reach + 1) continue;
      const last = dist >= reach || dist >= rings;
      if (bayer4(x, y) > (last ? 0.34 : 0.72)) continue;
      put(t, x, y, ramp[dist <= 1 ? 4 : 3]!);
    }
  }
}

/** Particles of an enchant along a screen segment (the weapon's edge), per element. */
export function enchantParticles(t: FxTarget, el: FpElement, x0: number, y0: number, x1: number, y1: number, strength: number, cel: number, seed: number): void {
  const ramp = glowRamp(ELEMENT_STYLE[el].ramp);
  const n = Math.max(2, Math.round(2 + strength * 5));
  const at = (j: number, salt: number): [number, number, number] => {
    const period = 8 + (hash3(j, seed, salt) % 8);
    const ph = (cel + (hash3(j, seed, salt + 1) % period)) % period;
    const gen = Math.floor((cel + (hash3(j, seed, salt + 1) % period)) / period);
    const u = noise3(gen, j, seed + salt);
    return [u, ph / period, noise3(gen, j, seed + salt + 7)];
  };
  switch (ELEMENT_STYLE[el].particle) {
    case 'embers':
      for (let j = 0; j < n; j++) {
        const [u, k, r] = at(j, 21);
        const px = x0 + (x1 - x0) * u + Math.sin(k * 6 + j) * 2;
        const py = y0 + (y1 - y0) * u - k * (10 + r * 14);
        if (k < 0.8) put(t, px, py, ramp[k < 0.3 ? 6 : k < 0.55 ? 5 : 3]!);
        if (k < 0.4) put(t, px, py + 1, ramp[4]!, false);
      }
      // small flames licking along the edge
      for (let j = 0; j < Math.round(2 + strength * 3); j++) {
        const u = (j + 0.5) / Math.round(2 + strength * 3) + (noise3(cel >> 1, j, seed) - 0.5) * 0.12;
        flame(t, x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, 4 + strength * 5 * noise3(cel, j, seed + 2), cel, seed + j * 7, ramp);
      }
      break;
    case 'frost_motes':
      for (let j = 0; j < n; j++) {
        const [u, k, r] = at(j, 31);
        const px = x0 + (x1 - x0) * u + (r - 0.5) * 10;
        const py = y0 + (y1 - y0) * u + k * (6 + r * 8);
        if (k < 0.85) put(t, px, py, ramp[k < 0.4 ? 6 : 4]!);
        // a four-point glint now and then
        if (k < 0.2 && r > 0.6) {
          put(t, px - 1, py, ramp[5]!);
          put(t, px + 1, py, ramp[5]!);
          put(t, px, py - 1, ramp[5]!);
          put(t, px, py + 1, ramp[5]!);
        }
      }
      break;
    case 'sparks':
      for (let j = 0; j < n; j++) {
        const [u, k, r] = at(j, 41);
        if (k > 0.35) continue;
        // a jagged arc hopping off the edge
        let px = x0 + (x1 - x0) * u;
        let py = y0 + (y1 - y0) * u;
        for (let s = 0; s < 5 + r * 5; s++) {
          put(t, px, py, s < 2 ? PAL.steel[8]! : ramp[4]!);
          px += (noise3(cel, j * 9 + s, seed) - 0.5) * 3.2 + (r - 0.5) * 2;
          py += (noise3(cel, j * 9 + s, seed + 1) - 0.5) * 3.2 - 0.4;
        }
      }
      break;
    case 'blood_drips':
    case 'bile_drips':
      drips(t, x0, y0, x1, y1, cel, seed, ramp, n);
      break;
    case 'holy_motes':
      for (let j = 0; j < n; j++) {
        const [u, k, r] = at(j, 51);
        const px = x0 + (x1 - x0) * u + (r - 0.5) * 6;
        const py = y0 + (y1 - y0) * u - k * (8 + r * 10);
        if (k < 0.9) put(t, px, py, ramp[k < 0.5 ? 6 : 5]!);
        // thin vertical ray
        if (r > 0.55 && k < 0.5) for (let s = 1; s < 4 + r * 5; s++) put(t, px, py - s, ramp[s < 3 ? 5 : 4]!, false);
      }
      break;
    case 'void_wisps':
    case 'curse_smoke':
      for (let j = 0; j < n; j++) {
        const [u, k, r] = at(j, 61);
        const px = x0 + (x1 - x0) * u + Math.sin(k * 5 + j * 2) * (3 + k * 5);
        const py = y0 + (y1 - y0) * u - k * (12 + r * 12);
        const rr = k < 0.3 ? 1 : k < 0.7 ? 2 : 1;
        for (let dy = -rr; dy <= rr; dy++) {
          for (let dx = -rr; dx <= rr; dx++) {
            if (dx * dx + dy * dy > rr * rr + 0.5) continue;
            const core = dx === 0 && dy === 0;
            // occult: violet around an ink core (§17)
            const c = core && el === 'void' ? PAL.stone[0]! : ramp[k < 0.4 ? 4 : k < 0.7 ? 3 : 2]!;
            if (!core && bayer4(Math.round(px + dx), Math.round(py + dy)) > 0.6 - k * 0.3) continue;
            put(t, px + dx, py + dy, c, false);
          }
        }
      }
      break;
  }
}

/** A starburst flash: a near-white core, spikes and a ring on a glow ramp (muzzle, parry spark, spell release). */
export function burst(t: FxTarget, x: number, y: number, r: number, cel: number, seed: number, ramp: readonly number[], spikes = 7): void {
  const R = Math.max(2, Math.round(r));
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const d = Math.hypot(dx, dy);
      const a = Math.atan2(dy, dx);
      const spike = Math.pow(Math.abs(Math.cos((a * spikes) / 2 + seed + cel)), 6);
      const reach = R * (0.38 + 0.62 * spike);
      if (d > reach) continue;
      const k = d / reach;
      put(t, x + dx, y + dy, k < 0.3 ? ramp[6]! : k < 0.55 ? ramp[5]! : k < 0.8 ? ramp[4]! : ramp[3]!);
    }
  }
}

/** Short sparks thrown from an impact point in a cone. */
export function sparkSpray(t: FxTarget, x: number, y: number, dirX: number, dirY: number, age: number, seed: number, ramp: readonly number[], n = 10): void {
  for (let j = 0; j < n; j++) {
    const a = Math.atan2(dirY, dirX) + (noise3(j, seed, 1) - 0.5) * 2.2;
    const sp = 5 + noise3(j, seed, 2) * 9;
    const px = x + Math.cos(a) * sp * age;
    const py = y + Math.sin(a) * sp * age + age * age * 1.6;
    if (age > 2 + noise3(j, seed, 3) * 2) continue;
    put(t, px, py, age < 1.5 ? ramp[6]! : ramp[4]!);
    put(t, px - Math.cos(a) * 1.2, py - Math.sin(a) * 1.2, ramp[4]!, false);
  }
}

/** A puff of stippled smoke (powder smoke, censer fumes, a dying torch). */
export function smoke(t: FxTarget, x: number, y: number, r: number, density: number, seed: number, colors: readonly number[]): void {
  const R = Math.ceil(r);
  const { buf } = t;
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const px = Math.round(x + dx);
      const py = Math.round(y + dy);
      if (px < 0 || py < 0 || px >= buf.w || py >= buf.h) continue;
      const d = Math.hypot(dx, dy) / r;
      const n = fbm2(px * 0.16 + seed, py * 0.16, seed, 2);
      const v = (1 - d) * 0.9 + (n - 0.5) * 0.7;
      if (v <= 0 || bayer4(px, py) > v * density * 1.6) continue;
      const k = py * buf.w + px;
      if (buf.data[k]! >>> 24) continue;
      buf.data[k] = colors[v > 0.55 ? 1 : 0]! >>> 0;
    }
  }
}

/**
 * The smear of a swing: the area swept by the striking line between two poses, given as `n` sampled segments
 * (base → tip, oldest first). Opaque, the two brightest steps, a near-white leading edge, the tail tapering to
 * the tip's path (§16).
 */
export function smear(t: FxTarget, segs: readonly (readonly [number, number, number, number])[], lead: number, body: number, trail: number, fade = 1): void {
  const n = segs.length;
  if (n < 2) return;
  const { buf } = t;
  for (let i = 0; i + 1 < n; i++) {
    const a = segs[i]!;
    const b = segs[i + 1]!;
    // a crescent: nothing at the tail, full width at the head; the tip side (outer edge) stays put
    const ka = 1 - Math.pow(i / (n - 1), 0.8);
    const kb = 1 - Math.pow((i + 1) / (n - 1), 0.8);
    const quad: [number, number][] = [
      [a[0] + (a[2] - a[0]) * ka, a[1] + (a[3] - a[1]) * ka],
      [a[2], a[3]],
      [b[2], b[3]],
      [b[0] + (b[2] - b[0]) * kb, b[1] + (b[3] - b[1]) * kb],
    ];
    const age = (i + 1) / (n - 1);
    // the near-white lead is only the last fifth; the body of the arc is steel
    const c = age > 0.8 ? lead : age > 0.3 ? body : trail;
    // the oldest third of the arc breaks up (ordered dither), the rest is opaque
    // a remnant (fade < 1) is a thin solid band whose older half breaks up; never isolated dashes
    const thin = fade < 1 ? (age < 0.5 ? 0.45 + age * 0.9 : 2) : age < 0.34 ? 0.3 + age * 1.6 : 2;
    buf.fillPolygon(quad.map(([x, y]): [number, number] => [Math.round(x), Math.round(y)]), (x, y) => {
      if (thin < 1 && bayer4(x, y) > thin) return 0;
      if (x >= 0 && y >= 0 && x < buf.w && y < buf.h) t.emissive[y * buf.w + x] = 255;
      return c;
    });
    // the tip's path is always a stroke of its own, swelling from a point at the tail to a few px at the head,
    // so an arc seen edge-on (an overhead cut) still reads
    // 1 px at the very tail, 3–4 px through the middle, 6 px at the head
    const r0 = fade < 1 ? 0.9 + 0.5 * (i / (n - 1)) : 0.5 + 2.6 * Math.pow(i / (n - 1), 0.6);
    const r1 = fade < 1 ? 0.9 + 0.5 * ((i + 1) / (n - 1)) : 0.5 + 2.6 * Math.pow((i + 1) / (n - 1), 0.6);
    const steps = Math.max(1, Math.ceil(Math.hypot(b[2] - a[2], b[3] - a[3])));
    for (let k = 0; k <= steps; k++) {
      const u = k / steps;
      const cx = a[2] + (b[2] - a[2]) * u;
      const cy = a[3] + (b[3] - a[3]) * u;
      const rr = r0 + (r1 - r0) * u;
      const R = Math.ceil(rr);
      for (let dy = -R; dy <= R; dy++) {
        for (let dx = -R; dx <= R; dx++) {
          if (dx * dx + dy * dy > rr * rr + 0.3) continue;
          const x = Math.round(cx + dx);
          const y = Math.round(cy + dy);
          if (x < 0 || y < 0 || x >= buf.w || y >= buf.h) continue;
          if (thin < 1 && bayer4(x, y) > thin) continue;
          buf.data[y * buf.w + x] = c;
          t.emissive[y * buf.w + x] = 255;
        }
      }
    }
  }
}

/** An orb of gathering power: ink or white core, rings, orbiting motes. `k` 0..1 = charge. */
export function orb(t: FxTarget, x: number, y: number, k: number, cel: number, seed: number, el: FpElement): void {
  const ramp = glowRamp(ELEMENT_STYLE[el].ramp);
  const r = 3 + k * 11;
  const R = Math.ceil(r + 3);
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const d = Math.hypot(dx, dy);
      const wob = r + Math.sin(Math.atan2(dy, dx) * 3 + cel * 0.9 + seed) * 0.8 * k;
      if (d > wob + 2.5) continue;
      const px = Math.round(x + dx);
      const py = Math.round(y + dy);
      let c: number;
      if (d < wob * 0.38) c = el === 'void' || el === 'curse' ? PAL.stone[0]! : ramp[6]!;
      else if (d < wob * 0.7) c = ramp[5]!;
      else if (d < wob) c = ramp[4]!;
      else if (d < wob + 1.2) c = ramp[3]!;
      else {
        if (bayer4(px, py) > 0.5) continue;
        c = ramp[2]!;
      }
      put(t, px, py, c);
    }
  }
  for (let j = 0; j < 5 + Math.round(k * 8); j++) {
    const a = cel * (0.5 + (j % 3) * 0.17) + j * 1.7 + seed;
    const rr = r + 4 + (j % 4) * 3.4 * (1.3 - k * 0.5);
    put(t, x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.7, ramp[j % 2 ? 6 : 5]!);
    put(t, x + Math.cos(a - 0.25) * rr, y + Math.sin(a - 0.25) * rr * 0.7, ramp[3]!, false);
  }
}
