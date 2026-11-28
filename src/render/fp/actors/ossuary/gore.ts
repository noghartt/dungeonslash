// Front-view wounds for the Ossuary billboards (ART_DIRECTION §8): stumps, neck nubs, gouged sockets, drips and
// pools. Living things bleed fresh red, undead clotted ichor (`blood[1–4]`, glint `blood[6]`).

import { hash3 } from '../../../pixel/prng';
import { PAL } from '../../../pixel/palette';
import { clamp, type Painter, type Pt } from './paint';

const BL = PAL.blood;
const B = PAL.bone;

export type BloodKind = 'fresh' | 'undead';

export interface BloodTones {
  rim: number;
  dark: number;
  mid: number;
  light: number;
  wet: number;
}

export function bloodTones(kind: BloodKind): BloodTones {
  return kind === 'fresh'
    ? { rim: BL[2]!, dark: BL[4]!, mid: BL[5]!, light: BL[6]!, wet: BL[7]! }
    : { rim: BL[1]!, dark: BL[2]!, mid: BL[3]!, light: BL[4]!, wet: BL[6]! };
}

/**
 * A rivulet running down from (x, y) for `len` design units, 1 px wide (2 px at the source when big), with a bead
 * that swells at its tip and falls away on a loop of 8 frames. `wiggle` bends it with the surface it runs on.
 */
export function drip(p: Painter, x: number, y: number, len: number, frame: number, kind: BloodKind, seed = 0, wiggle = 0.6, animate = true, floorY = 0): void {
  const t = bloodTones(kind);
  const [sx, sy] = p.ip(x, y);
  const floorPx = p.ip(x, floorY)[1];
  const L = Math.max(2, Math.round(len * p.s));
  let px = sx;
  for (let i = 0; i < L; i++) {
    if (i > 0 && hash3(seed, i >> 2, 77) % 7 === 0 && wiggle > 0) px += hash3(seed, i, 3) % 2 ? 1 : -1;
    const col = i < L * 0.35 ? t.dark : i < L * 0.8 ? t.mid : t.dark;
    p.g.plot(px, sy + i, col);
    if (i < 2 && p.s > 1.6) p.g.plot(px + 1, sy + i, t.rim);
    if (i === 1 && p.s > 1.2) p.g.plot(px - 1, sy + i, t.light);
  }
  // the bead at the tip: swells for 5 frames, then drops away
  const ph = animate ? (frame + (seed % 8)) % 8 : 3;
  const tipY = sy + L;
  if (ph < 5) {
    const grow = ph >= 2 ? 1 : 0;
    p.g.plot(px, tipY, t.mid);
    if (grow) p.g.plot(px, tipY + 1, t.light);
    if (ph >= 4 && p.s > 1.2) p.g.plot(px, tipY + 2, t.dark);
  } else {
    const fall = (ph - 4) * Math.max(2, Math.round(p.s * 2));
    if (tipY + fall >= floorPx) return; // it reached the floor (the fx layer owns the splash)
    p.g.plot(px, tipY + fall, t.light);
    if (p.s > 1.2) p.g.plot(px, tipY + fall - 1, t.mid);
  }
}

/** A wet smear / stain over already drawn art (blood running over a face or ribs). */
export function stain(p: Painter, pts: readonly Pt[], width: number, kind: BloodKind, seed = 0): void {
  const t = bloodTones(kind);
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const w0 = width * (1 - (i / (pts.length - 1)) * 0.55);
    const w1 = width * (1 - ((i + 1) / (pts.length - 1)) * 0.55);
    p.capsule(a[0], a[1], b[0], b[1], w0, w1, (s, _tt, x, y) => {
      const n = hash3(x, y, seed) % 9;
      if (s > 0.55 && n < 3) return t.light;
      if (s < -0.5) return t.rim;
      return n === 0 ? t.light : t.mid;
    });
  }
}

/** Splintered bone end (pointing along dir) with a clotted ring: undead stumps ooze, they do not spurt. */
export function splinteredBone(p: Painter, x: number, y: number, dx: number, dy: number, r: number, kind: BloodKind, seed = 0): void {
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  // shaft
  p.capsule(x, y, x + ux * len * 0.7, y + uy * len * 0.7, r, r * 0.9, { ramp: 'bone', base: 5, shadow: 2, light: 2, specular: true });
  // jagged splinters at the end
  const tip = (k: number, l: number) => [x + ux * len * l + nx * r * k, y + uy * len * l + ny * r * k] as const;
  const spikes: [number, number][] = [[-0.8, 1.0], [-0.1, 0.78], [0.55, 1.12], [0.9, 0.82]];
  const base0 = tip(-1, 0.66);
  const base1 = tip(1, 0.66);
  const pts: Pt[] = [base0];
  for (const [k, l] of spikes) pts.push(tip(k, l + (hash3(seed, k * 10, 4) % 3) * 0.04));
  pts.push(base1);
  p.poly(pts, (px, py) => (hash3(px, py, seed) % 4 === 0 ? B[5]! : B[6]!));
  const tp = tip(0.55, 1.12);
  p.dot(tp[0], tp[1], B[7]!);
  // marrow / ichor at the break
  const m = tip(0, 0.72);
  p.dot(m[0], m[1], bloodTones(kind).dark);
}

/** Torn ring of flesh (or clotted ichor) around a joint: the cut face of a stump, ragged at the rim. */
export function woundRing(p: Painter, x: number, y: number, rx: number, ry: number, kind: BloodKind, seed = 0): void {
  const t = bloodTones(kind);
  const gx = rx * 1.3;
  const gy = ry * 1.3;
  p.region(x - gx, y - gy, x + gx, y + gy, (u, v) => {
    const nx = (u - x) / rx;
    const ny = (v - y) / ry;
    const a = Math.atan2(ny, nx);
    const rag = 1 + 0.18 * Math.sin(a * 5 + seed) + 0.1 * Math.sin(a * 11 + seed * 3);
    return nx * nx + ny * ny <= rag * rag;
  }, (px, py, u, v) => {
    const nx = (u - x) / rx;
    const ny = (v - y) / ry;
    const d = nx * nx + ny * ny;
    const n = hash3(px, py, seed) % 5;
    if (d > 0.7) return n < 3 ? t.rim : t.dark;
    if (d > 0.25) return ny < -0.1 && nx < 0.1 && n < 3 ? t.mid : t.dark;
    return n === 0 ? t.light : t.mid;
  });
  p.dot(x - rx * 0.3, y - ry * 0.35, t.wet);
}

/**
 * Decapitation: the neck vertebra stays as a nub with a white splintered tip and a ring of blood / ichor on top;
 * a pulse wells up and falls back (4-frame cycle). Nothing sits above it.
 */
export function neckNub(p: Painter, x: number, y: number, r: number, frame: number, kind: BloodKind): void {
  const t = bloodTones(kind);
  // vertebra nub
  p.capsule(x, y + r * 1.2, x, y - r * 0.6, r * 0.55, r * 0.5, { ramp: 'bone', base: 5, shadow: 2, light: 2, specular: true });
  woundRing(p, x, y, r * 1.25, r * 0.55, kind, 31);
  p.capsule(x + r * 0.1, y - r * 0.2, x + r * 0.15, y - r * 1.15, r * 0.28, r * 0.18, { ramp: 'bone', base: 6, shadow: 2, light: 1 });
  p.dot(x + r * 0.15, y - r * 1.2, B[7]!);
  // pulse
  const pulse = [0, 2, 3, 1, 0, 1, 2, 1][frame % 8]!;
  const [px, py] = p.ip(x - r * 0.45, y - r * 0.4);
  for (let i = 0; i < pulse; i++) {
    p.g.plot(px, py - 1 - i, i === pulse - 1 ? t.light : t.mid);
    if (p.s > 1.5) p.g.plot(px - 1, py - 1 - i, t.dark);
  }
}

/** A flat pool on the floor under a body (squashed ellipse with a ragged rim and a wet glint). */
export function pool(p: Painter, cx: number, cy: number, rx: number, ry: number, kind: BloodKind, seed = 0): void {
  const t = bloodTones(kind);
  p.region(cx - rx * 1.3, cy - ry * 1.4, cx + rx * 1.3, cy + ry * 1.4, (u, v) => {
    const nx = (u - cx) / rx;
    const ny = (v - cy) / ry;
    const a = Math.atan2(ny, nx);
    const wob = 1 + 0.16 * Math.sin(a * 3 + seed) + 0.1 * Math.sin(a * 7 + seed * 2);
    return nx * nx + ny * ny <= wob * wob;
  }, (x, y, u, v) => {
    const nx = (u - cx) / rx;
    const ny = (v - cy) / ry;
    const d = Math.sqrt(nx * nx + ny * ny);
    if (d > 0.85) return t.rim;
    if (d > 0.6) return t.dark;
    if (nx < -0.2 && ny < -0.1 && d < 0.5 && hash3(x, y, seed) % 5 === 0) return t.light;
    return t.mid;
  });
  p.dot(cx - rx * 0.35, cy - ry * 0.3, t.wet);
}

/** Small splatter dots around a point (blood flicked onto bones / skin). */
export function spatter(p: Painter, cx: number, cy: number, r: number, n: number, kind: BloodKind, seed = 0): void {
  const t = bloodTones(kind);
  for (let i = 0; i < n; i++) {
    const a = (hash3(seed, i, 1) / 4294967296) * Math.PI * 2;
    const d = r * (0.3 + (hash3(seed, i, 2) / 4294967296) * 0.7);
    p.dot(cx + Math.cos(a) * d, cy + Math.sin(a) * d, i % 3 === 0 ? t.light : t.mid);
  }
}

export { clamp };
