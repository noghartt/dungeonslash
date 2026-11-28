// Shared prop parts: candles with wax and flames, wood planks, iron bands and studs, chains.

import { PAL, ramp } from '../../../pixel/palette';
import { noise3, valueNoise2 } from '../../../pixel/prng';
import { drawFlame } from '../flame';
import { cylinder, tone, type PropCanvas } from './kit';

const B = PAL.bone;
const S = PAL.stone;
const ST = PAL.steel;

/**
 * A candle standing at (x, base) in pixels, `w` px wide and `h` px tall: wax cylinder lit from the left, a melted
 * rim, drips down the side, a wick, and (deferred, emissive) a flickering flame. `lit` false = a dead candle.
 */
export function candle(c: PropCanvas, x: number, base: number, w: number, h: number, seed: number, tMs: number, lit = true): void {
  const g = c.g;
  w = Math.max(2, Math.round(w));
  h = Math.max(2, Math.round(h));
  const x0 = Math.round(x - w / 2);
  const top = Math.round(base - h);
  for (let yy = top; yy < base; yy++) {
    for (let i = 0; i < w; i++) {
      const u = (i + 0.5) / w;
      let v = cylinder(u, 4.6);
      if (yy === top) v = u < 0.6 ? 6.6 : 5.4; // melted, lit rim
      if (w <= 2) v = i === 0 ? 6 : 4;
      g.set(x0 + i, yy, ramp('bone', Math.round(v)));
    }
  }
  // drips: a few runs of wax over the rim, ending in a bead
  const drips = Math.max(1, Math.round(w / 3));
  for (let d = 0; d < drips; d++) {
    const r = noise3(seed, d, 1);
    const dx = x0 + Math.floor(r * w);
    const len = Math.round(2 + noise3(seed, d, 2) * h * 0.5);
    for (let q = 0; q < len; q++) g.set(dx, top + 1 + q, q === len - 1 ? B[6]! : B[5]!);
    // the side drip bulging out of the silhouette
    if (w >= 4 && noise3(seed, d, 3) < 0.5) {
      const sx = noise3(seed, d, 4) < 0.5 ? x0 - 1 : x0 + w;
      const sl = Math.round(1 + noise3(seed, d, 5) * h * 0.35);
      for (let q = 0; q < sl; q++) g.set(sx, top + 1 + q, sx < x0 ? B[6]! : B[4]!);
    }
  }
  // wick
  const wx = Math.round(x0 + (w - 1) / 2);
  g.set(wx, top - 1, S[1]!);
  if (!lit) return;
  const size = Math.max(3, Math.round(w * 1.5 + 1));
  c.late.push((cc) => {
    for (const i of drawFlame(cc.g, wx, top - 2, size, tMs, seed)) cc.emissive.add(i);
  });
}

/** A wax puddle (squashed ellipse) at floor line y, `rx` px wide each side, with lit rim and hardened runs. */
export function waxPuddle(c: PropCanvas, cx: number, y: number, rx: number, seed: number): void {
  const ry = Math.max(1.5, rx * 0.28);
  c.fill(cx - rx - 1, y - ry - 1, cx + rx + 1, y + ry + 1, (px, py) => {
    const nx = (px - cx) / rx;
    const ny = (py - y) / ry;
    return nx * nx + ny * ny <= 1 + (noise3(Math.floor(px), Math.floor(py), seed) - 0.5) * 0.25;
  }, (px, py) => {
    const ny = (py + 0.5 - y) / ry;
    const nx = (px + 0.5 - cx) / rx;
    return ramp('bone', Math.round(4.6 - ny * 1.2 - (nx > 0.5 ? 0.6 : 0) + (ny < -0.5 ? 1 : 0)));
  });
}

/** Wood fill tone: grain stretched along the plank direction (horizontal = true: planks run left-right). */
export function woodTone(x: number, y: number, base: number, k: number, seed: number, horizontal = true): number {
  const s = Math.max(1, k / 60);
  const n = horizontal ? valueNoise2(x / (14 * s), y / (1.6 * s), seed) : valueNoise2(x / (1.6 * s), y / (14 * s), seed);
  return tone('rust', base + (n - 0.5) * 1.1, x, y, 0.4);
}

/** A round iron stud (dome) of radius r px at (x, y). */
export function stud(c: PropCanvas, x: number, y: number, r: number): void {
  const g = c.g;
  if (r < 1.2) {
    g.set(Math.round(x), Math.round(y), ST[6]!);
    return;
  }
  for (let j = -Math.ceil(r); j <= Math.ceil(r); j++) {
    for (let i = -Math.ceil(r); i <= Math.ceil(r); i++) {
      const d = Math.hypot(i, j);
      if (d > r) continue;
      const s = -(i + j) / Math.max(1, r);
      g.set(Math.round(x + i), Math.round(y + j), ST[s > 0.6 ? 7 : s > 0 ? 5 : s > -0.6 ? 4 : 2]!);
    }
  }
}

/**
 * A vertical chain from (x, y0) down `len` px: open oval links alternating with links seen edge-on. `lw` = link
 * width in px (≥ 3 shows the hole). Returns nothing.
 */
export function chain(c: PropCanvas, x: number, y0: number, len: number, lw: number, phase = 0): void {
  const g = c.g;
  x = Math.round(x);
  const lh = Math.max(3, Math.round(lw * 1.5));
  const period = lh * 2 - 2;
  for (let q = 0; q < len; q++) {
    const y = Math.round(y0) + q;
    const k = (q + phase) % period;
    const half = Math.floor(lw / 2);
    if (k < lh) {
      // open link: two rails, lit left; ends closed
      const end = k === 0 || k === lh - 1;
      for (let i = -half; i <= half; i++) {
        const edge = i === -half || i === half;
        if (!edge && !end) continue;
        g.set(x + i, y, i < 0 ? ST[6]! : i === 0 ? ST[5]! : ST[3]!);
      }
    } else {
      g.set(x, y, k === lh ? ST[7]! : ST[4]!);
      if (lw >= 5) g.set(x + 1, y, ST[3]!);
    }
  }
}

/** A short wisp of dust / bone grit at the foot of a prop (a couple of pixels of tone), deterministic. */
export function grit(c: PropCanvas, x0: number, x1: number, y: number, seed: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const x = Math.round(x0 + noise3(i, seed, 1) * (x1 - x0));
    const col = noise3(i, seed, 2) < 0.5 ? B[3]! : B[4]!;
    c.g.set(x, Math.round(y - (noise3(i, seed, 3) < 0.3 ? 1 : 0)), col);
  }
}
