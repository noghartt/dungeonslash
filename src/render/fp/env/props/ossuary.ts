// Ossuary props as billboards, drawn natively for any pixels-per-unit: coffins (closed / broken open with a corpse),
// a candle cluster on its wax, a bone pile, a skull pyramid on a plinth with a candle, a wall sconce with a pitch
// torch, a hanging gibbet cage, an iron-bound chest (closed / open with gold), a weeping-saint shrine, a chain.

import { PixelBuffer } from '../../../pixel/buffer';
import { PAL, ramp } from '../../../pixel/palette';
import { noise3, prng, valueNoise2 } from '../../../pixel/prng';
import { osc, stepTime } from '../../../pixel/rig';
import type { FpSprite } from '../../types';
import { drawFlame } from '../flame';
import { drawSkull } from '../skull';
import { candle, chain, grit, stud, waxPuddle, woodTone } from './common';
import { PropCanvas, cylinder, inPoly, tone } from './kit';

const S = PAL.stone;
const B = PAL.bone;
const R = PAL.rust;
const G = PAL.gold;
const ST = PAL.steel;
const BL = PAL.blood;
const F = PAL.flesh;

// ---- coffins ---------------------------------------------------------------------------------------------------

/** The coffin's box: plinth, planked side, the lid's lip. Returns the pixel rows of the side's top and the lip. */
function coffinBox(c: PropCanvas, seed: number): { top: number; lipTop: number } {
  const { k } = c;
  const xl = c.X(-0.5);
  const xr = c.X(0.5);
  const yBase = c.Y(0);
  const yPl = c.Y(0.025);
  const yTop = c.Y(0.215);
  const yLip = c.Y(0.245);
  // plinth: a dark skirting, a step wider than the box
  c.fill(xl - 1, yPl, xr + 1, yBase - 1, (x, y) => x >= xl - 1 && x < xr + 1 && y >= yPl && y < yBase, (x, y) => (y < yPl + 1 ? R[3]! : woodTone(x, y, 1.8, k, seed + 1)));
  // the side: two horizontal planks, the coffin's shoulder a hair taller at the head end
  const seam = c.Y(0.12);
  c.fill(xl, yTop, xr, yPl, (x, y) => x >= xl && x < xr && y >= yTop && y < yPl, (x, y) => {
    if (Math.abs(y - seam) < 0.5) return R[1]!;
    if (Math.abs(y - seam - 1) < 0.5 || Math.abs(y - yTop) < 0.5) return woodTone(x, y, 4.2, k, seed);
    const v = 3.1 + (x < xl + 1.5 ? 0.8 : x > xr - 2 ? -0.8 : 0);
    return woodTone(x, y, v, k, seed + (y < seam ? 7 : 3));
  });
  // the lid's lip: overhangs a texel, lit top edge, shadow under it
  c.fill(xl - 1, yLip, xr + 1, yTop + 1, (x, y) => x >= xl - 1 && x < xr + 1 && y >= yLip && y <= yTop, (x, y) => {
    if (y >= yTop) return R[1]!;
    if (y < yLip + 1) return R[5]!;
    return woodTone(x, y, 3.7, k, seed + 5);
  });
  // iron corner brackets with studs
  const bw = Math.max(2, Math.round(0.05 * k));
  for (const [x0, dir] of [[xl, 1], [xr - 1, -1]] as const) {
    for (let y = Math.round(yTop + 1); y < yPl; y++) for (let i = 0; i < bw; i++) {
      const legH = y > yPl - bw || y < yTop + bw + 1 || i < 1;
      if (!legH) continue;
      c.g.set(x0 + dir * i, y, i === 0 ? ST[5]! : y === Math.round(yPl) - 1 ? ST[2]! : ST[4]!);
    }
    stud(c, x0 + dir * Math.floor(bw / 2), yPl - Math.ceil(bw / 2), Math.max(0.6, bw / 4));
    stud(c, x0 + dir * Math.floor(bw / 2), yTop + 1 + Math.ceil(bw / 2), Math.max(0.6, bw / 4));
  }
  return { top: yTop, lipTop: yLip };
}

/** Drop-ring handles along the side. */
function coffinHandles(c: PropCanvas, xs: readonly number[]): void {
  const { k } = c;
  const pw = Math.max(2, Math.round(0.045 * k));
  const ph = Math.max(2, Math.round(0.025 * k));
  const rr = Math.max(1.5, 0.026 * k);
  for (const u of xs) {
    const x = Math.round(c.X(u));
    const y = Math.round(c.Y(0.165));
    c.fill(x - pw / 2, y, x + pw / 2, y + ph, (px, py) => px >= x - pw / 2 && px < x + pw / 2 && py >= y && py < y + ph, (px, py) => (py < y + 1 ? ST[6]! : px > x + pw / 2 - 1.5 ? ST[2]! : ST[4]!));
    // the ring hanging below the plate
    const cy = y + ph + rr * 0.6;
    for (let a = 0; a <= Math.PI; a += 0.05) {
      const px = x + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr;
      c.g.set(Math.round(px), Math.round(py), a > Math.PI * 0.6 ? ST[6]! : a < Math.PI * 0.3 ? ST[2]! : ST[4]!);
    }
  }
}

export function coffin(k: number, _t: number): FpSprite {
  const c = new PropCanvas(k, { left: 0.52, right: 0.52, down: 0.01, up: 0.37 });
  const seed = 41;
  coffinBox(c, seed);
  // the lid's top, seen from a little above: a squashed coffin hexagon (head, shoulders, foot)
  const lid: [number, number][] = [
    [c.X(-0.5), c.Y(0.245)],
    [c.X(-0.5), c.Y(0.3)],
    [c.X(-0.28), c.Y(0.345)],
    [c.X(0.5), c.Y(0.295)],
    [c.X(0.5), c.Y(0.245)],
  ];
  const panel: [number, number][] = [
    [c.X(-0.45), c.Y(0.258)],
    [c.X(-0.45), c.Y(0.297)],
    [c.X(-0.28), c.Y(0.328)],
    [c.X(0.44), c.Y(0.29)],
    [c.X(0.44), c.Y(0.258)],
  ];
  c.fill(c.X(-0.52), c.Y(0.36), c.X(0.52), c.Y(0.24), (x, y) => inPoly(lid, x, y), (x, y) => {
    const inPanel = inPoly(panel, x, y);
    const rim = inPoly(panel, x - 1, y - 1) !== inPanel;
    const v = inPanel ? 3.6 : 4.6;
    return rim ? (inPanel ? R[2]! : R[5]!) : woodTone(x, y, v, k, seed + 9);
  });
  // a tarnished brass cross inlaid along the lid, foreshortened
  const cy = (c.Y(0.27) + c.Y(0.31)) / 2;
  const bar = Math.max(1, Math.round(0.012 * k));
  for (let x = Math.round(c.X(-0.36)); x < c.X(0.3); x++) for (let j = 0; j < bar; j++) c.g.set(x, Math.round(cy) + j, j === 0 ? G[4]! : G[2]!);
  const crossX = Math.round(c.X(-0.2));
  for (let y = Math.round(c.Y(0.322)); y < c.Y(0.262); y++) for (let i = 0; i < Math.max(1, bar + 1); i++) c.g.set(crossX + i, y, i === 0 ? G[4]! : G[2]!);
  coffinHandles(c, [-0.36, 0.38]);
  // nails along the lid lip
  if (k > 80) for (let u = -0.44; u < 0.46; u += 0.075) stud(c, c.X(u), c.Y(0.232), k > 160 ? 1 : 0.5);
  // chained shut: two chains wrapped over the lid and down the side, a padlock hanging on the near one
  const lw = Math.max(3, Math.round(0.022 * k));
  for (const u of [-0.17, 0.2]) {
    const cx = Math.round(c.X(u));
    const lidTop = Math.round(c.Y(u < -0.2 ? 0.34 : 0.335 - (u + 0.28) * 0.06));
    // over the lid (foreshortened: a couple of links seen from above)
    for (let y = lidTop; y < c.Y(0.245); y++) c.g.set(cx + ((y - lidTop) % 3 === 1 ? 1 : 0), y, (y - lidTop) % 3 === 0 ? ST[6]! : ST[4]!);
    chain(c, cx, c.Y(0.245), Math.round(c.Y(0.02) - c.Y(0.245)), lw, 1);
  }
  // padlock on the right chain
  const lx = Math.round(c.X(0.2));
  const ly = Math.round(c.Y(0.13));
  const pw = Math.max(3, Math.round(0.04 * k));
  const ph = Math.max(3, Math.round(0.045 * k));
  const sr = Math.max(1, pw * 0.32);
  for (let a = Math.PI; a <= Math.PI * 2; a += 0.3 / sr) c.g.set(Math.round(lx + Math.cos(a) * sr), Math.round(ly + Math.sin(a) * sr), ST[5]!);
  c.fill(lx - pw / 2, ly, lx + pw / 2, ly + ph, (x, y) => Math.abs(x - lx) <= pw / 2 && y >= ly && y < ly + ph, (x, y) => (x < lx - pw / 2 + 1 ? ST[6]! : x > lx + pw / 2 - 1.5 ? ST[2]! : y < ly + 1 ? ST[5]! : ST[4]!));
  c.g.set(lx, Math.round(ly + ph * 0.55), S[0]!);
  // rust bleeding under the chains onto the wood
  for (const u of [-0.17, 0.2]) for (let q = 0; q < 3; q++) c.g.set(Math.round(c.X(u)) + 2, Math.round(c.Y(0.06)) + q, R[2]!);
  return c.finish();
}

export function coffinBroken(k: number, _t: number): FpSprite {
  const c = new PropCanvas(k, { left: 0.56, right: 0.56, down: 0.01, up: 0.42 });
  const seed = 43;
  const g = c.g;
  coffinBox(c, seed);
  // the open top: the far inner wall and the dark inside, seen over the near rim
  const open: [number, number][] = [
    [c.X(-0.47), c.Y(0.245)],
    [c.X(-0.47), c.Y(0.29)],
    [c.X(-0.28), c.Y(0.33)],
    [c.X(0.47), c.Y(0.285)],
    [c.X(0.47), c.Y(0.245)],
  ];
  const rimOuter: [number, number][] = [
    [c.X(-0.5), c.Y(0.245)],
    [c.X(-0.5), c.Y(0.3)],
    [c.X(-0.28), c.Y(0.345)],
    [c.X(0.5), c.Y(0.295)],
    [c.X(0.5), c.Y(0.245)],
  ];
  c.fill(c.X(-0.52), c.Y(0.36), c.X(0.52), c.Y(0.24), (x, y) => inPoly(rimOuter, x, y), (x, y) => {
    if (!inPoly(open, x, y)) return woodTone(x, y, 4.6, k, seed + 2);
    // inside: the far wall (upper part) in dark wood, the cavity below it near black
    const far = !inPoly(open, x, y - Math.max(2, 0.03 * k));
    return far ? woodTone(x, y, 2.2, k, seed + 4) : y < c.Y(0.27) ? R[0]! : S[1]!;
  });
  // the corpse: a skull lolling at the head end, a shroud over the chest, ribs showing through rags
  const sw = Math.max(8, Math.round(0.1 * k));
  drawSkull(g, Math.round(c.X(-0.42)), Math.round(c.Y(0.34)), sw, { jaw: true, seed: 5, turn: 0.6 });
  // the chest: rags of a shroud, ribs arching over the dark cavity, the spine under them
  const chestX0 = c.X(-0.3);
  const chestX1 = c.X(0.04);
  const rimY = c.Y(0.248);
  c.fill(chestX0, c.Y(0.3), chestX1, rimY, (x, y) => {
    const u = (x - chestX0) / (chestX1 - chestX0);
    return y >= c.Y(0.265 + Math.sin(u * Math.PI) * 0.012) && y < rimY && inPoly(open, x, y);
  }, (x, y) => tone('stone', 5.4 + (valueNoise2(x / 3, y / 2, 7) - 0.5) * 1.6, x, y));
  const ribs = Math.max(3, Math.round(0.3 * k / Math.max(3, 0.03 * k)));
  const rr = Math.max(1, Math.round(0.008 * k));
  for (let i = 0; i < ribs; i++) {
    const u = (i + 0.5) / ribs;
    const rx = chestX0 + u * (chestX1 - chestX0);
    const h = (0.035 + Math.sin(u * Math.PI) * 0.025) * k;
    const w = 0.022 * k;
    for (let a = 0; a <= Math.PI; a += 0.5 / Math.max(3, h)) {
      const px = rx - Math.cos(a) * w;
      const py = rimY - Math.sin(a) * h;
      for (let q = 0; q < rr; q++) g.set(Math.round(px) + q, Math.round(py), a < Math.PI * 0.45 ? B[5]! : B[3]!);
    }
  }
  // the near arm draped over the rim: upper arm, forearm down the side, a hand of thin fingers
  const ax = c.X(0.08);
  const ar = Math.max(0.8, 0.011 * k);
  g.capsule(ax - 0.03 * k, c.Y(0.27), ax, rimY, ar, ar, (s2) => (s2 > 0 ? B[5]! : B[3]!));
  g.capsule(ax, rimY, ax + 0.012 * k, c.Y(0.11), ar, ar * 0.85, (s2) => (s2 > 0 ? B[5]! : B[3]!));
  const hx = Math.round(ax + 0.012 * k);
  const hy = Math.round(c.Y(0.11));
  const fl = Math.max(2, Math.round(0.04 * k));
  const fs = Math.max(1, Math.round(0.009 * k));
  for (let f = -1; f <= 2; f++) {
    const len = fl - Math.abs(f - 0.5) * 0.3 * fl;
    for (let q = 0; q < len; q++) g.set(hx + f * fs + Math.round((q / len) * f * 0.6), hy + q, q > len - 2 ? B[3]! : B[5]!);
  }
  // a scrap of shroud hanging from the arm
  for (let q = 0; q < Math.round(0.08 * k); q++) for (let i = 0; i < Math.max(1, Math.round(0.02 * k)); i++) if (noise3(i, q, 3) < 0.8) g.set(Math.round(ax - 0.025 * k) + i, Math.round(rimY) + q, tone('stone', 6 - q / (0.05 * k), i, q));
  // the lid, slid diagonally over the foot half, its head end splintered off
  const lid: [number, number][] = [
    [c.X(-0.02), c.Y(0.31)],
    [c.X(0.06), c.Y(0.37)],
    [c.X(0.55), c.Y(0.33)],
    [c.X(0.55), c.Y(0.27)],
    [c.X(0.03), c.Y(0.255)],
  ];
  c.fill(c.X(-0.05), c.Y(0.4), c.X(0.56), c.Y(0.24), (x, y) => {
    if (!inPoly(lid, x, y)) return false;
    // ragged broken edge at the left: bite out a few splinters
    const u = (x - c.X(-0.02)) / k;
    return u > 0.05 * noise3(Math.round(y), 3, seed) + 0.01;
  }, (x, y) => {
    const edge = !inPoly(lid, x, y - 1);
    const front = !inPoly(lid, x, y + Math.max(2, 0.025 * k));
    if (edge) return R[5]!;
    if (front) return woodTone(x, y, 2.8, k, seed + 11);
    return woodTone(x, y, 4.2, k, seed + 12);
  });
  // splinters at the break
  for (let i = 0; i < Math.max(2, Math.round(k / 40)); i++) {
    const y = Math.round(c.Y(0.27 + noise3(i, seed, 2) * 0.08));
    const x = Math.round(c.X(0.0 + noise3(i, seed, 3) * 0.03));
    const len = Math.max(2, Math.round(0.03 * k * (0.5 + noise3(i, seed, 4))));
    for (let q = 0; q < len; q++) g.set(x - q, y + Math.round(q * 0.3), q === len - 1 ? R[6]! : R[5]!);
  }
  // a hole stove in the side planks at the foot end
  const hx0 = c.X(0.28);
  const hy0 = c.Y(0.17);
  const hr = 0.055 * k;
  c.fill(hx0 - hr, hy0 - hr, hx0 + hr * 1.4, hy0 + hr, (x, y) => {
    const d = Math.hypot((x - hx0) / 1.3, y - hy0) / hr;
    return d < 1 + (noise3(Math.round(x), Math.round(y), seed) - 0.5) * 0.5;
  }, (x, y) => (Math.hypot((x - hx0) / 1.3, y - hy0) / hr > 0.78 ? R[6]! : y < hy0 ? S[0]! : R[0]!));
  // a broken piece of the lid lying on the floor in front
  const piece: [number, number][] = [
    [c.X(-0.54), c.Y(0.0)],
    [c.X(-0.18), c.Y(0.0)],
    [c.X(-0.22), c.Y(0.05)],
    [c.X(-0.5), c.Y(0.065)],
  ];
  c.fill(c.X(-0.56), c.Y(0.08), c.X(-0.16), c.Y(0) + 1, (x, y) => inPoly(piece, x, y), (x, y) => (!inPoly(piece, x, y - 1) ? R[5]! : woodTone(x, y, 3.6, k, seed + 21)));
  grit(c, c.X(-0.5), c.X(0.5), c.Y(0) + 1, seed, Math.round(k / 8));
  return c.finish();
}

// ---- candles -----------------------------------------------------------------------------------------------------

export function candleCluster(k: number, t: number): FpSprite {
  const c = new PropCanvas(k, { left: 0.15, right: 0.15, down: 0.02, up: 0.26 });
  const base = c.Y(0);
  waxPuddle(c, c.X(0), base, 0.125 * k, 7);
  // back row first (bases a hair higher: we look down on the cluster), then the front row
  const candles: [number, number, number, number][] = [
    [-0.06, 0.016, 0.15, 0.03],
    [0.02, 0.018, 0.2, 0.034],
    [0.075, 0.014, 0.11, 0.028],
    [-0.095, 0.0, 0.08, 0.03],
    [-0.025, -0.006, 0.12, 0.036],
    [0.045, -0.004, 0.065, 0.032],
    [0.1, 0.002, 0.045, 0.026],
  ];
  candles.forEach(([u, dv, h, w], i) => candle(c, c.X(u), c.Y(dv) - 0, w * k, h * k, 11 + i, t, true));
  // hardened runs on the puddle's front
  for (let i = 0; i < 4; i++) {
    const x = Math.round(c.X(-0.08 + i * 0.05));
    c.g.set(x, base + 1, B[5]!);
  }
  return c.finish();
}

// ---- bones -------------------------------------------------------------------------------------------------------

/** A long bone in pixels from (x0, y0) to (x1, y1), radius r, knuckled ends; tone offset dv. */
function longBone(g: PixelBuffer, x0: number, y0: number, x1: number, y1: number, r: number, dv: number): void {
  g.capsule(x0, y0, x1, y1, r * 0.75, r * 0.75, (s) => ramp('bone', Math.round(3.6 + dv + (s > 0.45 ? 1.4 : s > -0.1 ? 0.4 : s > -0.6 ? -0.6 : -1.6))));
  for (const [ex, ey] of [[x0, y0], [x1, y1]] as const) {
    g.capsule(ex, ey, ex, ey, r * 1.25, r * 1.25, (s) => ramp('bone', Math.round(3.8 + dv + (s > 0.4 ? 1.4 : s > -0.2 ? 0.4 : -1.2))));
  }
}

export function bonePile(k: number, _t: number): FpSprite {
  const c = new PropCanvas(k, { left: 0.33, right: 0.33, down: 0.01, up: 0.34 });
  const g = c.g;
  const rng = prng(301);
  const cx = c.X(0);
  const base = c.Y(0);
  const hw = 0.3 * k;
  const hh = 0.23 * k;
  // the mound: the dark between the bones
  c.fill(cx - hw, base - hh, cx + hw, base, (x, y) => {
    const nx = (x - cx) / hw;
    const ny = (base - y) / hh;
    return nx * nx + ny * ny * 1.05 <= 1 + (noise3(Math.round(x / 2), Math.round(y / 2), 3) - 0.5) * 0.18;
  }, (x, y) => (noise3(x, y, 5) < 0.3 ? B[1]! : S[2]!));
  // bones from the top of the mound down to the front (front ones drawn last)
  const n = Math.round(26 + k / 12);
  const bones: { x0: number; y0: number; x1: number; y1: number; r: number; dv: number }[] = [];
  for (let i = 0; i < n; i++) {
    const u = rng.range(-0.88, 0.88);
    const top = base - hh * Math.sqrt(Math.max(0, 1 - u * u));
    const y = rng.range(top + 0.02 * k, base - 0.01 * k);
    const x = cx + u * hw;
    const a = rng.range(-0.9, 0.9) + (rng.chance(0.3) ? Math.PI / 2 : 0);
    const len = rng.range(0.1, 0.2) * k;
    const r = Math.max(1, 0.012 * k);
    bones.push({ x0: x - (Math.cos(a) * len) / 2, y0: y - (Math.sin(a) * len) / 4, x1: x + (Math.cos(a) * len) / 2, y1: y + (Math.sin(a) * len) / 4, r, dv: rng.chance(0.3) ? -1 : rng.chance(0.2) ? 1 : 0 });
  }
  bones.sort((a, b) => a.y0 + a.y1 - (b.y0 + b.y1));
  // ribs (curved) among them
  const ribs = Math.round(5 + k / 40);
  for (let i = 0; i < n; i++) {
    const b = bones[i]!;
    longBone(g, b.x0, b.y0, b.x1, b.y1, b.r, b.dv);
    if (i < ribs) {
      const rx = cx + rng.range(-0.7, 0.7) * hw;
      const ry = base - rng.range(0.15, 0.6) * hh;
      const rr = rng.range(0.05, 0.08) * k;
      for (let a = 0.3; a < 2.6; a += 0.6 / Math.max(4, rr)) g.set(Math.round(rx + Math.cos(a) * rr), Math.round(ry - Math.sin(a) * rr * 0.6), a < 1.2 ? B[5]! : B[3]!);
    }
  }
  // skulls: one crowning the pile, one tumbled at the front left, one half buried at the right
  const sw = Math.max(8, Math.round(0.11 * k));
  drawSkull(g, Math.round(cx - sw * 0.4), Math.round(base - hh - sw * 0.55), sw, { seed: 3, turn: -0.4 });
  drawSkull(g, Math.round(cx - hw * 0.72), Math.round(base - sw * 1.05), sw, { seed: 8, jaw: true, turn: 0.5 });
  drawSkull(g, Math.round(cx + hw * 0.38), Math.round(base - hh * 0.55 - sw * 0.5), Math.round(sw * 0.9), { seed: 12, shift: -1 });
  grit(c, cx - hw * 1.1, cx + hw * 1.1, base + 1, 9, Math.round(k / 6));
  return c.finish();
}

export function skullPyramid(k: number, t: number): FpSprite {
  const c = new PropCanvas(k, { left: 0.28, right: 0.28, down: 0.01, up: 0.66 });
  const g = c.g;
  // stone plinth with a lit top, a moulding and a darker foot
  const px0 = c.X(-0.26);
  const px1 = c.X(0.26);
  const pTop = c.Y(0.08);
  const base = c.Y(0);
  c.fill(px0, pTop, px1, base, (x, y) => x >= px0 && x < px1 && y >= pTop && y < base, (x, y) => {
    const j = (y - pTop) / (base - pTop);
    if (y < pTop + 1) return S[8]!;
    if (j < 0.25) return tone('stone', 7, x, y);
    if (Math.abs(j - 0.3) < 0.06) return S[3]!;
    return tone('stone', 5.8 - (x > px1 - 0.04 * k ? 1 : 0) + (x < px0 + 1.5 ? 1 : 0) + (valueNoise2(x / 3, y / 3, 4) - 0.5) * 0.8, x, y);
  });
  // skulls 4-3-2-1, each row a little lighter toward the top (dust settles on the lower ones)
  const sw = Math.max(9, Math.round(0.115 * k));
  const rowH = Math.round(sw * 0.78);
  const counts = [4, 3, 2, 1];
  let topY = pTop;
  counts.forEach((n, r) => {
    const y = pTop - sw - r * rowH + 1;
    for (let i = 0; i < n; i++) {
      const x = Math.round(c.X(0) - (n * sw) / 2 + i * sw);
      drawSkull(g, x, y, sw, { seed: r * 7 + i, shift: r === 0 ? -1 : 0, turn: (i - (n - 1) / 2) * 0.4 });
    }
    topY = y;
  });
  // a candle stub on the crowning skull, wax running down over it
  const cw = Math.max(2, Math.round(0.032 * k));
  const ch = Math.max(3, Math.round(0.07 * k));
  const ccx = c.X(0);
  candle(c, ccx, topY + 2, cw, ch, 77, t, true);
  for (let i = 0; i < Math.max(2, Math.round(k / 50)); i++) {
    const x = Math.round(ccx - cw / 2 - 1 + noise3(i, 3, 3) * (cw + 2));
    const len = Math.round(sw * (0.2 + noise3(i, 4, 3) * 0.4));
    for (let q = 0; q < len; q++) g.set(x, topY + 2 + q, q === len - 1 ? B[6]! : B[5]!);
  }
  return c.finish();
}

// ---- sconce ------------------------------------------------------------------------------------------------------

/** Wall sconce: an iron plate at the mount (the origin), a scrolled bracket, a cup holding a pitch torch, its flame. */
export function sconceTorch(k: number, t: number): FpSprite {
  const c = new PropCanvas(k, { left: 0.12, right: 0.12, down: 0.12, up: 0.56 });
  const g = c.g;
  const x = c.X(0);
  // wall plate with rivets
  const pw = Math.max(3, Math.round(0.05 * k));
  const ph = Math.max(4, Math.round(0.1 * k));
  const py = c.Y(0.05);
  c.fill(x - pw / 2, py, x + pw / 2, py + ph, (px, qy) => Math.abs(px - x) <= pw / 2 && qy >= py && qy < py + ph, (px, qy) => (px < x - pw / 2 + 1 ? ST[5]! : px > x + pw / 2 - 1 ? ST[2]! : qy < py + 1 ? ST[5]! : ST[3]!));
  stud(c, x, py + ph * 0.2, Math.max(0.6, k / 140));
  stud(c, x, py + ph * 0.8, Math.max(0.6, k / 140));
  // the bracket: a bar up to the cup, a scroll curling under it
  const bw = Math.max(1, Math.round(0.016 * k));
  for (let y = Math.round(c.Y(0.15)); y < py; y++) for (let i = 0; i < bw; i++) g.set(Math.round(x - bw / 2 + i), y, i === 0 ? ST[6]! : ST[3]!);
  const sr = 0.04 * k;
  for (let a = 0; a < Math.PI * 1.7; a += 0.5 / Math.max(3, sr)) {
    const r = sr * (1 - a / (Math.PI * 2.4));
    const sx = x + sr + Math.cos(a + Math.PI) * r;
    const sy = c.Y(0.11) - Math.sin(a + Math.PI) * r;
    for (let i = 0; i < bw; i++) g.set(Math.round(sx), Math.round(sy) + i, a < 1.5 ? ST[5]! : ST[3]!);
  }
  // the cup (a cone basket of iron bands)
  const cupB = c.Y(0.15);
  const cupT = c.Y(0.21);
  const cwB = 0.025 * k;
  const cwT = 0.05 * k;
  c.fill(x - cwT, cupT, x + cwT, cupB, (px, qy) => {
    const j = (qy - cupT) / (cupB - cupT);
    return Math.abs(px - x) <= cwT + (cwB - cwT) * j;
  }, (px, qy) => {
    const j = (qy - cupT) / (cupB - cupT);
    const u = (px - x) / (cwT + (cwB - cwT) * j);
    if (qy < cupT + 1) return ST[6]!;
    if (Math.abs(j - 0.55) < 0.12) return ST[5]!;
    return u < -0.4 ? ST[5]! : u > 0.5 ? ST[2]! : ST[3]!;
  });
  // the torch: wooden shaft, a head of pitch-soaked rags bound with cord
  const tw = Math.max(2, Math.round(0.026 * k));
  const shaftTop = c.Y(0.3);
  for (let y = Math.round(shaftTop); y < cupT; y++) for (let i = 0; i < tw; i++) g.set(Math.round(x - tw / 2 + i), y, ramp('rust', Math.round(cylinder((i + 0.5) / tw, 3.6))));
  const hw = Math.max(3, Math.round(0.046 * k));
  const headT = c.Y(0.34);
  const headB = c.Y(0.25);
  c.fill(x - hw / 2, headT, x + hw / 2, headB, (px, qy) => Math.abs(px + 0.5 - x) <= hw / 2 - (qy < headT + 1.5 || qy > headB - 1.5 ? 0.6 : 0), (px, qy) => {
    const u = (px - (x - hw / 2)) / hw;
    const band = Math.round((qy - headT) / Math.max(2, 0.02 * k)) % 2 === 0;
    return ramp('rust', Math.round(cylinder(u, band ? 1.6 : 1) + (noise3(px, qy, 5) < 0.2 ? 1 : 0)));
  });
  // embers glowing in the rags at the top (emissive)
  for (let i = 0; i < Math.max(2, Math.round(k / 40)); i++) {
    const ex = Math.round(x - hw / 2 + 1 + noise3(i, 1, 9) * (hw - 2));
    const ey = Math.round(headT + 1 + noise3(i, 2, 9) * (headB - headT) * 0.4);
    c.glow(ex, ey, noise3(i, 3, 9) < 0.5 ? G[3]! : G[4]!);
  }
  const fs = Math.max(5, Math.round(0.17 * k));
  c.late.push((cc) => {
    for (const i of drawFlame(cc.g, x, headT, fs, t, 31)) cc.emissive.add(i);
    // a second, smaller tongue beside the first
    if (fs >= 10) for (const i of drawFlame(cc.g, x + Math.round(hw * 0.3), headT + 1, Math.round(fs * 0.55), t + 130, 32)) cc.emissive.add(i);
  });
  return c.finish();
}

// ---- hanging -----------------------------------------------------------------------------------------------------

/** Shear a buffer horizontally: row y shifts by round(amount · (y - y0) / (h - y0)) (pendulum sway, no rotation). */
function sway(src: PixelBuffer, y0: number, amount: number): PixelBuffer {
  if (Math.round(amount) === 0) return src;
  const out = new PixelBuffer(src.w, src.h);
  for (let y = 0; y < src.h; y++) {
    const dx = y <= y0 ? 0 : Math.round((amount * (y - y0)) / (src.h - y0));
    for (let x = 0; x < src.w; x++) {
      const c = src.data[y * src.w + x]!;
      if (c >>> 24) out.set(x + dx, y, c);
    }
  }
  return out;
}

export function gibbetCage(k: number, t: number): FpSprite {
  const c = new PropCanvas(k, { left: 0.24, right: 0.24, down: 1.02, up: 0.02 });
  const g = c.g;
  const x = c.X(0);
  const lw = Math.max(3, Math.round(0.022 * k));
  chain(c, x, c.Y(0), Math.round(0.3 * k), lw);
  const top = c.Y(-0.32);
  const hoopT = c.Y(-0.4);
  const mid = c.Y(-0.66);
  const bot = c.Y(-0.9);
  const tip = c.Y(-0.99);
  const rx = 0.16 * k;
  const ry = Math.max(2, 0.035 * k);
  const bar = (px: number, y0: number, y1: number, front: boolean) => {
    for (let y = Math.round(y0); y <= y1; y++) {
      g.set(Math.round(px), y, front ? ST[5]! : ST[2]!);
      if (front && k > 120) g.set(Math.round(px) + 1, y, ST[3]!);
    }
  };
  // back bars and back halves of the hoops first
  const nb = 8;
  const ang = (i: number) => (i / nb) * Math.PI * 2 + 0.2;
  for (let i = 0; i < nb; i++) if (Math.sin(ang(i)) < 0) bar(x + Math.cos(ang(i)) * rx, hoopT, bot, false);
  const hoop = (yc: number, front: boolean) => {
    for (let a = front ? 0 : Math.PI; a < (front ? Math.PI : Math.PI * 2); a += 0.5 / rx) {
      const px = Math.round(x + Math.cos(a) * rx);
      const py = Math.round(yc + Math.sin(a) * ry);
      g.set(px, py, front ? (Math.cos(a) < -0.3 ? ST[6]! : ST[4]!) : ST[2]!);
      if (front && k > 140) g.set(px, py + 1, ST[2]!);
    }
  };
  hoop(hoopT, false);
  hoop(mid, false);
  hoop(bot, false);
  // the dome: four straps from the hook ring to the top hoop
  for (const s of [-1, -0.4, 0.4, 1]) {
    for (let j = 0; j <= 1; j += 0.5 / Math.max(6, hoopT - top)) {
      const px = x + s * rx * Math.sin(j * Math.PI * 0.5);
      const py = top + (hoopT - top) * j;
      g.set(Math.round(px), Math.round(py), Math.abs(s) < 1 ? ST[5]! : ST[3]!);
    }
  }
  // the dead inside: slumped skull, ribs, a leathery torso, pelvis, legs folded
  const sw = Math.max(7, Math.round(0.085 * k));
  const tx = x - 0.02 * k;
  // ribcage: leathery dried flesh behind, a spine, curved ribs tapering to the waist, collarbones
  const cTop = c.Y(-0.5);
  const cBot = c.Y(-0.7);
  c.fill(tx - 0.075 * k, cTop, tx + 0.075 * k, cBot, (px, py) => {
    const v = (py - cTop) / (cBot - cTop);
    return Math.abs(px - tx) < 0.07 * k * (1 - v * 0.45);
  }, (px, py) => (valueNoise2(px / 3, py / 3, 3) > 0.55 ? F[1]! : valueNoise2(px / 2, py / 4, 4) > 0.5 ? F[0]! : S[1]!));
  for (let py = Math.round(cTop); py < cBot + 0.04 * k; py++) g.set(Math.round(tx), py, (py & 1) ? B[3]! : B[4]!);
  const nr = Math.max(3, Math.round(0.16 * k / Math.max(2.5, 0.032 * k)));
  for (let i = 0; i < nr; i++) {
    const ry = cTop + (i + 0.5) * ((cBot - cTop) / nr);
    const hw = 0.068 * k * (1 - (i / nr) * 0.45);
    for (const side of [-1, 1]) {
      // a rib leaves the spine, arcs outward and sweeps down (seen from the front: a drooping curve)
      for (let q = 1; q <= hw; q += 0.5) {
        const j = q / hw;
        const px = tx + side * q;
        const py = ry - Math.sin(j * Math.PI * 0.5) * 0.01 * k + j * j * 0.04 * k;
        g.set(Math.round(px), Math.round(py), side < 0 ? (j < 0.7 ? B[5]! : B[4]!) : j < 0.5 ? B[4]! : B[3]!);
      }
    }
  }
  g.line(Math.round(tx - 0.07 * k), Math.round(cTop), Math.round(tx + 0.07 * k), Math.round(cTop), B[4]!);
  drawSkull(g, Math.round(tx - sw / 2 + 0.02 * k), Math.round(c.Y(-0.43)), sw, { jaw: true, seed: 21, turn: 0.5, shift: -1 });
  g.capsule(tx - 0.05 * k, c.Y(-0.75), tx + 0.05 * k, c.Y(-0.76), Math.max(1, 0.02 * k), Math.max(1, 0.02 * k), (s) => (s > 0 ? B[4]! : B[2]!));
  // legs: thighs folded forward, shins dangling out under the cage
  const legR = Math.max(0.8, 0.011 * k);
  for (const [dx, dy] of [[-0.04, 0], [0.035, 0.01]] as const) {
    const kx = tx + dx * k + 0.06 * k;
    const ky = c.Y(-0.82);
    g.capsule(tx + dx * k, c.Y(-0.76), kx, ky, legR, legR, (s) => (s > 0 ? B[4]! : B[2]!));
    g.capsule(kx, ky, kx - 0.01 * k, c.Y(-1.0 + dy), legR, legR * 0.8, (s) => (s > 0 ? B[5]! : B[3]!));
  }
  // an arm hanging out between the bars
  const ax0 = tx + 0.06 * k;
  g.capsule(ax0, c.Y(-0.54), x + rx + 0.03 * k, c.Y(-0.68), legR, legR, (s) => (s > 0 ? B[5]! : B[3]!));
  g.capsule(x + rx + 0.03 * k, c.Y(-0.68), x + rx + 0.035 * k, c.Y(-0.84), legR * 0.9, legR * 0.7, (s) => (s > 0 ? B[4]! : B[2]!));
  // the front bars and hoops over the body; the bottom bars converge to a point
  for (let i = 0; i < nb; i++) if (Math.sin(ang(i)) >= 0) bar(x + Math.cos(ang(i)) * rx, hoopT, bot, true);
  hoop(hoopT, true);
  hoop(mid, true);
  hoop(bot, true);
  for (const s of [-1, -0.5, 0, 0.5, 1]) {
    for (let j = 0; j <= 1; j += 0.5 / Math.max(6, tip - bot)) {
      const px = x + s * rx * (1 - j);
      const py = bot + (tip - bot) * j;
      g.set(Math.round(px), Math.round(py), s < 0 ? ST[5]! : ST[3]!);
    }
  }
  // sway at 8 fps: the cage swings a couple of pixels on its chain
  const amp = osc(stepTime(t, 8), 5200, Math.max(1, 0.012 * k), 0.6);
  const swung = sway(g, c.oy + 2, amp);
  g.data.set(swung.data);
  return c.finish();
}

export function hangingChain(k: number, t: number): FpSprite {
  const c = new PropCanvas(k, { left: 0.07, right: 0.07, down: 0.8, up: 0.02 });
  const g = c.g;
  const x = c.X(0);
  const lw = Math.max(3, Math.round(0.024 * k));
  const len = Math.round(0.62 * k);
  chain(c, x, c.Y(0), len, lw);
  // a meat hook at the end, rust and old blood on the point
  const y0 = c.Y(0) + len;
  const r = Math.max(2, 0.04 * k);
  const th = Math.max(1, Math.round(0.012 * k));
  g.capsule(x, y0, x, y0 + r, th, th, (s) => (s > 0 ? ST[5]! : ST[3]!));
  for (let a = 0; a <= Math.PI * 1.15; a += 0.4 / r) {
    const px = x + r - Math.cos(a) * r;
    const py = y0 + r + Math.sin(a) * r;
    for (let i = 0; i < th; i++) g.set(Math.round(px) + i, Math.round(py), a < 1.2 ? ST[5]! : a < 2.4 ? ST[3]! : ST[4]!);
  }
  const tipX = Math.round(x + r * 2 + Math.cos(Math.PI * 0.15) * 0.5);
  const tipY = Math.round(y0 + r - Math.sin(Math.PI * 0.15) * r);
  g.set(tipX, tipY - 1, ST[6]!);
  g.set(tipX, tipY, BL[3]!);
  g.set(tipX - 1, tipY + 1, BL[2]!);
  const amp = osc(stepTime(t, 8), 4300, Math.max(1, 0.01 * k), 1.3);
  g.data.set(sway(g, c.oy + 2, amp).data);
  return c.finish();
}

// ---- chests -------------------------------------------------------------------------------------------------------

function chestBody(c: PropCanvas, seed: number): void {
  const { k } = c;
  const xl = c.X(-0.25);
  const xr = c.X(0.25);
  const yb = c.Y(0);
  const yt = c.Y(0.21);
  c.fill(xl, yt, xr, yb, (x, y) => x >= xl && x < xr && y >= yt && y < yb, (x, y) => {
    const plank = Math.floor((y - yt) / Math.max(3, 0.07 * k));
    const seam = (y - yt) % Math.max(3, Math.round(0.07 * k)) === 0 && y > yt;
    if (seam) return R[1]!;
    return woodTone(x, y, 3.4 + (x < xl + 1.5 ? 0.8 : x > xr - 2 ? -0.8 : 0) + (plank === 0 ? 0.2 : 0), k, seed + plank);
  });
  // iron: bottom rim, vertical straps, corner brackets
  const sw = Math.max(2, Math.round(0.035 * k));
  for (const u of [-0.15, 0.15]) {
    const sx = Math.round(c.X(u) - sw / 2);
    for (let y = Math.round(yt); y < yb; y++) for (let i = 0; i < sw; i++) c.g.set(sx + i, y, i === 0 ? ST[6]! : i === sw - 1 ? ST[2]! : ST[4]!);
    for (let y = yt + sw; y < yb - 1; y += Math.max(3, 0.05 * k)) stud(c, sx + sw / 2, y, Math.max(0.5, sw / 4));
  }
  for (let x = Math.round(xl); x < xr; x++) {
    c.g.set(x, Math.round(yb) - 2, ST[5]!);
    c.g.set(x, Math.round(yb) - 1, ST[2]!);
  }
  for (const x0 of [xl, xr - sw]) for (let y = Math.round(yt); y < yb; y++) for (let i = 0; i < sw; i++) c.g.set(Math.round(x0) + i, y, i === 0 && x0 === xl ? ST[6]! : i === sw - 1 ? ST[2]! : ST[4]!);
  // Hammered palmettes around the lock: paired brass leaves with a punched eye at each tip.
  for (const side of [-1, 1]) {
    const x = (u: number) => Math.round(c.X(side * u));
    const z = (u: number) => Math.round(c.Y(u));
    for (const i of [0, 1, 2]) {
      const u = 0.047 + i * 0.026, h = 0.06 + i * 0.017;
      c.g.line(x(u - 0.012), z(h), x(u + 0.016), z(h + 0.016), G[2]!);
      c.g.line(x(u), z(h + 0.004), x(u + 0.009), z(h + 0.038), G[4]!);
      c.g.line(x(u + 0.009), z(h + 0.038), x(u + 0.022), z(h + 0.048), G[5]!);
    }
  }
  // side handles
  for (const [x0, dir] of [[xl, -1], [xr, 1]] as const) {
    const hy = c.Y(0.13);
    const r = Math.max(1.5, 0.022 * k);
    for (let a = -Math.PI / 2; a <= Math.PI / 2; a += 0.3 / r) c.g.set(Math.round(x0 + dir * (1 + Math.cos(a) * r)), Math.round(hy + Math.sin(a) * r), ST[a < 0 ? 5 : 3]!);
  }
}

function lockPlate(c: PropCanvas, y: number): void {
  const { k } = c;
  const w = Math.max(3, Math.round(0.07 * k));
  const h = Math.max(4, Math.round(0.08 * k));
  const x0 = Math.round(c.X(0) - w / 2);
  c.fill(x0, y, x0 + w, y + h, (x, yy) => x >= x0 && x < x0 + w && yy >= y && yy < y + h, (x, yy) => (yy === Math.round(y) || x === x0 ? G[4]! : x === x0 + w - 1 || yy === Math.round(y + h) - 1 ? G[1]! : G[3]!));
  const kx = Math.round(c.X(0));
  const ky = Math.round(y + h * 0.45);
  c.g.set(kx, ky, PAL.stone[0]!);
  c.g.set(kx, ky + 1, PAL.stone[0]!);
  if (k > 120) {
    c.g.set(kx - 1, ky, PAL.stone[1]!);
    c.g.set(kx, ky + 2, PAL.stone[1]!);
  }
}

export function treasureChest(k: number, _t: number): FpSprite {
  const c = new PropCanvas(k, { left: 0.28, right: 0.28, down: 0.01, up: 0.37 });
  const seed = 61;
  chestBody(c, seed);
  // the barrel lid: front band and the curved top, rounded ends
  const xl = c.X(-0.255);
  const xr = c.X(0.255);
  const y0 = c.Y(0.35);
  const y1 = c.Y(0.21);
  const rr = 0.07 * k;
  c.fill(xl, y0, xr, y1, (x, y) => {
    if (x < xl || x >= xr || y < y0 || y >= y1) return false;
    const dx = Math.max(xl + rr - x, x - (xr - rr), 0);
    const dy = Math.max(y0 + rr - y, 0);
    return dx * dx + dy * dy <= rr * rr;
  }, (x, y) => {
    const j = (y - y0) / (y1 - y0);
    const v = j < 0.12 ? 5 : j < 0.45 ? 4.2 : j < 0.78 ? 3.6 : 2.8;
    return woodTone(x, y, v + (x < xl + 1.5 ? 0.6 : x > xr - 2 ? -0.8 : 0), k, seed + 30);
  });
  // lid rim band, the straps continuing over the lid, studs
  const sw = Math.max(2, Math.round(0.035 * k));
  for (let x = Math.round(xl); x < xr; x++) for (let j = 0; j < Math.max(2, sw - 1); j++) c.g.set(x, Math.round(y1) - 1 - j, j === 0 ? ST[2]! : ST[j === Math.max(2, sw - 1) - 1 ? 6 : 4]!);
  for (const u of [-0.15, 0.15]) {
    const sx = Math.round(c.X(u) - sw / 2);
    for (let y = Math.round(y0); y < y1; y++) for (let i = 0; i < sw; i++) if (c.g.get(sx + i, y) >>> 24) c.g.set(sx + i, y, i === 0 ? ST[6]! : i === sw - 1 ? ST[2]! : ST[4]!);
  }
  lockPlate(c, c.Y(0.25));
  return c.finish();
}

export function treasureChestOpen(k: number, t: number): FpSprite {
  const c = new PropCanvas(k, { left: 0.28, right: 0.28, down: 0.01, up: 0.6 });
  const g = c.g;
  const seed = 63;
  // the open lid stands behind: we see its dark underside, planks and straps
  const xl = c.X(-0.245);
  const xr = c.X(0.245);
  const lt = c.Y(0.56);
  const lb = c.Y(0.24);
  c.fill(xl, lt, xr, lb, (x, y) => x >= xl + (lb - y) * 0.04 && x < xr - (lb - y) * 0.04 && y >= lt && y < lb, (x, y) => {
    if (y < lt + Math.max(1, 0.012 * k)) return R[4]!;
    return woodTone(x, y, 2.2 + (x < xl + 2 ? 0.6 : 0), k, seed + 3, false);
  });
  const sw = Math.max(2, Math.round(0.035 * k));
  for (const u of [-0.15, 0.15]) {
    for (let y = Math.round(lt); y < lb; y++) for (let i = 0; i < sw; i++) {
      const x = Math.round(c.X(u * (0.96 + ((lb - y) / k) * 0.0)) - sw / 2 + i);
      if (g.get(x, y) >>> 24) g.set(x, y, i === 0 ? ST[5]! : ST[2]!);
    }
  }
  // An ivory folding reliquary let into the underside, its two praying saints facing the latch.
  for (const side of [-1, 1]) {
    const x = (u: number) => Math.round(c.X(u * side)), z = (u: number) => Math.round(c.Y(u));
    const arch = [[0.017,0.33],[0.017,0.447],[0.04,0.491],[0.079,0.526],[0.118,0.488],[0.133,0.45],[0.133,0.33]] as const;
    g.fillPolygon(arch.map(([u,h])=>[x(u),z(h)] as const), BL[1]!);
    g.polyline(arch.map(([u,h])=>[x(u),z(h)] as const),G[3]!);
    g.fillPolygon([[x(.046),z(.343)],[x(.062),z(.426)],[x(.082),z(.44)],[x(.101),z(.403)],[x(.115),z(.343)]], B[3]!);
    g.line(x(.077),z(.418),x(.042),z(.435),B[5]!);g.line(x(.072),z(.402),x(.064),z(.348),B[2]!);
    g.fillEllipse(x(.077)-k*.015,z(.469),Math.max(2,k*.03),Math.max(2,k*.04),G[4]!);
    g.set(x(.069),z(.45),B[5]!);
  }
  chestBody(c, seed);
  // inside: the far wall's top edge and the heap of gold mounding over the rim
  const rimY = c.Y(0.21);
  for (let x = Math.round(xl); x < xr; x++) g.set(x, Math.round(rimY), R[5]!);
  const heapTop = (x: number) => rimY - (0.07 + 0.02 * Math.sin((x - xl) / (0.06 * k))) * k * Math.sqrt(Math.max(0, 1 - ((x - c.X(0)) / (0.24 * k)) ** 2));
  c.fill(xl + 1, c.Y(0.32), xr - 1, rimY + 2, (x, y) => y >= heapTop(x) && y < rimY + 1 && x >= xl + 1 && x < xr - 1, (x, y) => {
    // coins: little discs, lit rims; the mound shaded by its slope
    const cs = Math.max(2, Math.round(0.018 * k));
    const ci = Math.floor(x / cs);
    const cj = Math.floor(y / Math.max(1, Math.round(cs * 0.6)));
    const n = noise3(ci, cj, seed);
    const edge = (x % cs === 0) || (y % Math.max(1, Math.round(cs * 0.6)) === 0);
    const v = 4.4 + n * 1.6 - (y - heapTop(x)) / (0.05 * k) * 0.6;
    return ramp('gold', Math.round(edge ? v - 1.4 : v));
  });
  // a goblet and a ruby on the heap
  const gx = Math.round(c.X(0.09));
  const gy = Math.round(heapTop(gx));
  const gw = Math.max(2, Math.round(0.03 * k));
  const gh = Math.max(4, Math.round(0.06 * k));
  c.fill(gx - gw, gy - gh, gx + gw, gy, (x, y) => {
    const j = (y - (gy - gh)) / gh;
    const half = j < 0.45 ? gw * (1 - j * 0.6) : j < 0.85 ? Math.max(0.6, gw * 0.18) : gw * 0.7;
    return Math.abs(x - gx) <= half;
  }, (x, y) => (x < gx - 0.5 ? G[6]! : x > gx + gw * 0.4 ? G[2]! : G[4]!));
  const rx = Math.round(c.X(-0.1));
  const ry = Math.round(heapTop(rx) + 1);
  const rs = Math.max(1, Math.round(0.014 * k));
  c.fill(rx - rs, ry - rs, rx + rs, ry + rs, (x, y) => Math.abs(x - rx) + Math.abs(y - ry) <= rs, (x, y) => (x + y < rx + ry ? BL[7]! : BL[4]!));
  // necklace of pearls spilling over the rim
  for (let i = 0; i < Math.max(4, Math.round(0.12 * k / Math.max(1, rs))); i++) {
    const x = Math.round(c.X(-0.2) + i * Math.max(2, rs * 1.6));
    const y = Math.round(rimY + 1 + Math.sin(i * 0.7) * Math.max(1, 0.015 * k) + i * 0.5);
    g.set(x, y, B[7]!);
  }
  lockPlate(c, c.Y(0.165));
  // glints: little four-point stars on the gold, twinkling at 8 fps (emissive)
  const f = Math.floor(stepTime(t, 8) / 125);
  c.late.push((cc) => {
    const n = Math.max(3, Math.round(k / 30));
    for (let i = 0; i < n; i++) {
      const on = noise3(i, f >> 1, seed) < 0.55 || f === 0;
      if (!on) continue;
      const x = Math.round(c.X(-0.2 + (i / Math.max(1, n - 1)) * 0.4));
      const y = Math.round(heapTop(x) + 1 + noise3(i, 2, seed) * 0.04 * k);
      cc.glow(x, y, G[7]!);
      if (k > 100) {
        cc.glow(x - 1, y, G[6]!);
        cc.glow(x + 1, y, G[6]!);
        cc.glow(x, y - 1, G[6]!);
        cc.glow(x, y + 1, G[6]!);
      }
    }
  });
  return c.finish();
}

// ---- shrine ------------------------------------------------------------------------------------------------------

/** A weeping saint on a reliquary plinth: hooded stone figure, blood tears, a ring of iron thorns, offering candles. */
export function shrine(k: number, t: number): FpSprite {
  const c = new PropCanvas(k, { left: 0.29, right: 0.29, down: 0.01, up: 1.02 });
  const g = c.g;
  const x = c.X(0);
  // plinth: cornice, a body with a little arched reliquary window (a skull behind), base moulding
  const pl = c.X(-0.25);
  const pr = c.X(0.25);
  const pTop = c.Y(0.3);
  const pBot = c.Y(0);
  c.fill(pl, pTop, pr, pBot, (px, py) => {
    const j = (py - pTop) / (pBot - pTop);
    const inset = j > 0.14 && j < 0.86 ? 0.02 * k : 0;
    return px >= pl + inset && px < pr - inset && py >= pTop && py < pBot;
  }, (px, py) => {
    const j = (py - pTop) / (pBot - pTop);
    if (py < pTop + 1) return S[8]!;
    if (j < 0.1) return tone('stone', 7, px, py);
    if (j < 0.14) return S[3]!;
    if (j > 0.9) return tone('stone', 5.4, px, py);
    if (j > 0.86) return S[7]!;
    return tone('stone', 6 - (px > pr - 0.05 * k ? 1 : 0) + (px < pl + 0.035 * k ? 0.8 : 0) + (valueNoise2(px / 3, py / 4, 8) - 0.5) * 0.7, px, py);
  });
  // reliquary window
  const wy0 = c.Y(0.24);
  const wy1 = c.Y(0.06);
  const ww = 0.07 * k;
  c.fill(x - ww, wy0, x + ww, wy1, (px, py) => {
    if (py > wy0 + ww) return Math.abs(px - x) < ww;
    return Math.hypot((px - x) / ww, (py - (wy0 + ww)) / ww) < 1;
  }, (px, py) => (py < wy0 + ww * 0.6 ? S[1]! : S[2]!));
  const sk = Math.max(7, Math.round(0.085 * k));
  drawSkull(g, Math.round(x - sk / 2), Math.round(wy1 - sk * 1.05), sk, { seed: 33, shift: -1 });
  // iron grille over the window
  for (const dx of [-0.6, 0, 0.6]) for (let y = Math.round(wy0 + ww * 0.4); y < wy1; y++) g.set(Math.round(x + dx * ww), y, ST[3]!);
  // the saint: a hooded, robed figure in stone, hands joined in prayer, weeping blood
  const prof: [number, number][] = [[0.92, 0], [0.915, 0.022], [0.9, 0.04], [0.87, 0.054], [0.82, 0.06], [0.785, 0.064], [0.765, 0.09], [0.74, 0.114], [0.7, 0.118], [0.6, 0.11], [0.52, 0.1], [0.42, 0.115], [0.34, 0.14], [0.3, 0.15]];
  const halfAt = (v: number) => {
    for (let i = 1; i < prof.length; i++) {
      const [v1, w1] = prof[i]!;
      const [v0, w0] = prof[i - 1]!;
      if (v >= v1) return w0 + ((v - v0) / (v1 - v0)) * (w1 - w0);
    }
    return 0.15;
  };
  const st = c.Y(0.92);
  const sb = pTop;
  c.fill(x - 0.16 * k, st, x + 0.16 * k, sb, (px, py) => Math.abs(px + 0.5 - x) <= halfAt((c.oy - py) / k) * k, (px, py) => {
    const v = (c.oy - py) / k;
    const hw = halfAt(v) * k;
    const u = (px + 0.5 - x) / Math.max(1, hw);
    let t = 6.2 - u * 1.3;
    if (v > 0.765) t = 5.6 - u * 1.6; // the hood: a heavier fold
    else if (v > 0.58) {
      // sleeves falling from the shoulders to the joined hands: diagonal folds
      const d = Math.abs(u) - (0.74 - v) * 3;
      t += Math.sin(d * 11) > .22 ? 1.1 : -1.6;
    } else {
      // robe below the hands: long vertical folds
      const pleat = Math.sin((u * 3.35 + v * 1.6) * Math.PI);
      t += pleat > .75 ? 1.1 : pleat < -.3 ? -1.65 : -.2;
    }
    if (u > 0.84) t -= 1;
    if (u < -0.88) t += 0.6;
    return tone('stone', t, px, py, 0.35);
  });
  // the hood's opening: shadowed, the pale downcast face in it
  const fy = c.Y(0.835);
  const fw = Math.max(2, 0.034 * k);
  c.fill(x - fw * 1.3, fy - fw * 1.4, x + fw * 1.3, fy + fw * 1.4, (px, py) => Math.hypot((px - x) / (fw * 1.25), (py - fy) / (fw * 1.35)) < 1, () => S[1]!);
  c.fill(x - fw, fy - fw, x + fw, fy + fw * 1.25, (px, py) => Math.hypot((px - x) / fw, (py - fy - fw * 0.44) / (fw * .76)) < .85, (px, py) => tone('stone', px < x ? 7.6 : 6.6, px, py, 0.3));
  // closed eyes and the tears: blood running from them down the cheeks, the robe stained below
  const ey = Math.round(fy);
  for (const dx of [-0.42, 0.42]) {
    const ex = Math.round(x + dx * fw);
    g.set(ex, ey, S[3]!);
    if (fw > 3) g.set(ex + (dx < 0 ? -1 : 1), ey, S[4]!);
    const run = Math.round((dx < 0 ? 0.137 : 0.085) * k);
    for (let q = 1; q < run; q++) {
      const px = ex + Math.round(Math.sin(q / k * 20) * dx * .023*k);
      g.set(px, ey + q, q < fw * 2 ? BL[6]! : q < run - 3 ? BL[4]! : BL[3]!);
    }
  }
  // joined hands at the chest, pointing up
  const hy = c.Y(0.66);
  const hw = Math.max(1.5, 0.022 * k);
  c.fill(x - hw, hy - hw * 2.2, x + hw, hy + hw, (px, py) => Math.abs(px + 0.5 - x) < hw * Math.min(1, (py - (hy - hw * 2.2)) / (hw * 1.4)) + 0.3, (px) => (px < x ? S[8]! : S[6]!));
  // a ring of iron thorns behind the head
  const hr = 0.085 * k;
  const hcy = c.Y(0.86);
  for (let a = Math.PI * 1.05; a < Math.PI * 1.95; a += 0.35 / Math.max(3, hr)) {
    const px = Math.round(x + Math.cos(a) * hr);
    const py = Math.round(hcy + Math.sin(a) * hr * 0.95);
    g.set(px, py, ST[4]!);
    if (Math.round(a * 12) % 4 === 0) g.set(Math.round(x + Math.cos(a) * (hr + Math.max(1, 0.015 * k))), Math.round(hcy + Math.sin(a) * (hr + Math.max(1, 0.015 * k))), ST[5]!);
  }
  // offering candles on the cornice and wax running down the plinth
  const cands: [number, number, number][] = [
    [-0.2, 0.08, 0.028],
    [-0.13, 0.05, 0.024],
    [0.14, 0.07, 0.026],
    [0.2, 0.045, 0.024],
  ];
  cands.forEach(([u, h, w], i) => {
    candle(c, c.X(u), pTop + 1, w * k, h * k, 51 + i, t, true);
    const len = Math.round((0.05 + noise3(i, 1, 51) * 0.12) * k);
    for (let q = 0; q < len; q++) g.set(Math.round(c.X(u)) + (i % 2 ? 1 : -1), pTop + 1 + q, q === len - 1 ? B[6]! : B[5]!);
  });
  // a stain of blood where the tears dripped onto the cornice
  for (let i = -2; i <= 2; i++) g.set(Math.round(x + i), pTop, BL[3]!);
  return c.finish();
}

void F;
