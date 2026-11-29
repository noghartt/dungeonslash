// Front-view wounds for the abbey / extra billboards (v2 #15, ART_DIRECTION §8): limb stumps with a bone tip, a
// blood ring and flesh fibres that pump arterial pulses; decapitation and pulped-skull neck stumps; gouged
// sockets weeping down the cheek; torn jaws; disembowelled bellies with hanging entrails; slashes that accumulate
// as hp drops; scorched / charred skin with ember cracks; drips, pools and spatter. Three bloods: `fresh` (the
// living), `undead` (clotted ichor), `brine` (the drowned: dark clotted blood thinned with black sea water and a
// cold wet glint).

import { hash3, fbm2 } from '../../../pixel/prng';
import { bayer4 } from '../../../pixel/dither';
import { rampOf } from '../../../pixel/palette';
import { B, BL, clamp, deepen, F, G, lerp, lightOf, N, S, T, type Painter, type Pt } from './kit';

export type BloodKind = 'fresh' | 'undead' | 'brine';

export interface BloodTones {
  rim: number;
  dark: number;
  mid: number;
  light: number;
  wet: number;
}

export function bloodTones(kind: BloodKind): BloodTones {
  if (kind === 'fresh') return { rim: BL[1]!, dark: BL[2]!, mid: BL[4]!, light: BL[5]!, wet: BL[7]! };
  if (kind === 'undead') return { rim: BL[0]!, dark: BL[1]!, mid: BL[2]!, light: BL[3]!, wet: BL[5]! };
  return { rim: BL[1]!, dark: BL[2]!, mid: BL[3]!, light: BL[4]!, wet: T[5]! };
}

const u01 = (a: number, b: number, c: number): number => hash3(a, b, c) / 4294967296;

/** A rivulet running down from (x, y), 1 px wide, with a bead swelling at its tip and falling (8-frame loop). */
export function drip(p: Painter, x: number, y: number, len: number, frame: number, kind: BloodKind, seed = 0, floorY = 0, animate = true): void {
  const t = bloodTones(kind);
  const [sx, sy] = p.ip(x, y);
  const floorPx = p.ip(x, floorY)[1];
  const L = Math.max(2, Math.round(len * p.s));
  let px = sx;
  for (let i = 0; i < L && sy + i < floorPx; i++) {
    if (i > 0 && hash3(seed, i >> 2, 77) % 7 === 0) px += hash3(seed, i, 3) % 2 ? 1 : -1;
    p.g.plot(px, sy + i, i < L * 0.3 ? t.dark : i < L * 0.85 ? t.mid : t.dark);
    if (i < 2 && p.s > 1.6) p.g.plot(px + 1, sy + i, t.rim);
    if (i === 1 && p.s > 1.2) p.g.plot(px - 1, sy + i, t.light);
  }
  const ph = animate ? (frame + (seed % 8)) % 8 : 3;
  const tipY = sy + L;
  if (tipY >= floorPx) return;
  if (ph < 5) {
    p.g.plot(px, tipY, t.mid);
    if (ph >= 2) p.g.plot(px, tipY + 1, t.light);
  } else {
    const fall = (ph - 4) * Math.max(2, Math.round(p.s * 2.4));
    if (tipY + fall >= floorPx) return;
    p.g.plot(px, tipY + fall, t.light);
    if (p.s > 1.2) p.g.plot(px, tipY + fall - 1, t.mid);
  }
}

/** A wet smear over drawn art (blood running over skin or cloth): a tapering stroke through points. */
export function stain(p: Painter, pts: readonly Pt[], width: number, kind: BloodKind, seed = 0): void {
  const t = bloodTones(kind);
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const w0 = width * (1 - (i / (pts.length - 1)) * 0.6);
    const w1 = width * (1 - ((i + 1) / (pts.length - 1)) * 0.6);
    p.limb(a[0], a[1], b[0], b[1], w0, w1, (nx, ny, nz, _t, x, y) => {
      const v = lightOf(nx, ny, nz);
      const n = hash3(x, y, seed) % 11;
      if (v > 0.78 && n < 2) return t.wet;
      if (v > 0.45) return n < 3 ? t.light : t.mid;
      if (v < -0.3) return t.dark;
      return t.mid;
    });
  }
}

/** Soak drawn pixels inside an ellipse in blood (a stain spreading through cloth: keeps the folds' values). */
export function soak(p: Painter, cx: number, cy: number, rx: number, ry: number, kind: BloodKind, seed = 0): void {
  const t = bloodTones(kind);
  p.tint(cx - rx * 1.3, cy - ry * 1.3, cx + rx * 1.3, cy + ry * 1.3, (u, v) => {
    const a = Math.atan2(v - cy, u - cx);
    const wob = 1 + 0.25 * Math.sin(a * 3 + seed) + 0.15 * Math.sin(a * 7 + seed * 2);
    return ((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2 <= wob * wob;
  }, (c, x, y) => {
    const ref = rampOf(c);
    if (!ref) return c;
    const lum = ref.index / 9;
    if (ref.ramp === 'blood') return c;
    const n = hash3(x, y, seed + 5) % 13;
    if (lum > 0.55) return n === 0 ? t.wet : t.light;
    if (lum > 0.3) return t.mid;
    if (lum > 0.15) return t.dark;
    return t.rim;
  });
}

/** Flecks of blood around a point. */
export function spatter(p: Painter, cx: number, cy: number, r: number, n: number, kind: BloodKind, seed = 0): void {
  const t = bloodTones(kind);
  for (let i = 0; i < n; i++) {
    const a = u01(seed, i, 1) * Math.PI * 2;
    const d = r * (0.25 + u01(seed, i, 2) * 0.75);
    const x = cx + Math.cos(a) * d;
    const y = cy + Math.sin(a) * d;
    p.dot(x, y, i % 3 === 0 ? t.light : t.mid);
    if (p.s > 1.6 && i % 2 === 0) p.dot(x + Math.cos(a) / p.s, y + Math.sin(a) / p.s, t.dark);
  }
}

/** A flat pool on the floor (squashed, ragged rim, wet glint on the lit side). */
export function pool(p: Painter, cx: number, cy: number, rx: number, ry: number, kind: BloodKind, seed = 0): void {
  const t = bloodTones(kind);
  p.region(cx - rx * 1.4, cy - ry * 1.5, cx + rx * 1.4, cy + ry * 1.5, (u, v) => {
    const nx = (u - cx) / rx;
    const ny = (v - cy) / ry;
    const a = Math.atan2(ny, nx);
    const wob = 1 + 0.17 * Math.sin(a * 3 + seed) + 0.11 * Math.sin(a * 7 + seed * 2) + 0.06 * Math.sin(a * 13 + seed);
    return nx * nx + ny * ny <= wob * wob;
  }, (x, y, u, v) => {
    const nx = (u - cx) / rx;
    const ny = (v - cy) / ry;
    const d = Math.sqrt(nx * nx + ny * ny);
    if (d > 0.88) return t.rim;
    if (d > 0.62) return t.dark;
    if (nx < -0.15 && ny < -0.05 && d < 0.55 && hash3(x, y, seed) % 6 === 0) return t.light;
    return t.mid;
  });
  p.dot(cx - rx * 0.35, cy - ry * 0.35, t.wet);
  p.dot(cx - rx * 0.3, cy - ry * 0.35, t.light);
}

/**
 * Arterial spurt: three pulses ~one frame apart then a pause (12-frame cycle at 10 fps), droplets stretched along
 * their velocity on a gravity arc from (x, y) along `dir` (design units). Only while `bleeding`.
 */
export function spurt(p: Painter, x: number, y: number, dir: Pt, frame: number, kind: BloodKind, seed = 0, power = 1): void {
  const t = bloodTones(kind);
  const ph = (frame + (seed % 5)) % 12;
  if (ph > 5) return;
  const strength = [1, 0.75, 0.95, 0.55, 0.3, 0.12][ph]! * power;
  const dl = Math.hypot(dir[0], dir[1]) || 1;
  // a short jet that bends under gravity and breaks into droplets stretched along their velocity
  const v0 = 7 * strength;
  const vx = (dir[0] / dl) * v0;
  const vy = (dir[1] / dl) * v0 - 2.5 * strength;
  const g = 26;
  const pos = (tt: number): Pt => [x + vx * tt, y + vy * tt + 0.5 * g * tt * tt];
  // the wet root of the jet: a thick, short tongue
  const a0 = pos(0);
  const a1 = pos(0.12);
  p.limb(a0[0], a0[1], a1[0], a1[1], 0.75 * strength + 0.3, 0.5 * strength + 0.25, (nx, ny) => (nx * -0.6 + ny * -0.8 > 0.35 ? t.light : t.mid), 0.5);
  const n = 8;
  for (let i = 0; i < n; i++) {
    const tt = 0.16 + (i / n) * (0.75 + ph * 0.06) + (u01(seed, i, ph) - 0.5) * 0.05;
    const [px, py] = pos(tt);
    const jx = (u01(seed, i, ph + 7) - 0.5) * 1.6 * tt;
    const dvx = vx;
    const dvy = vy + g * tt;
    const dlen = Math.hypot(dvx, dvy) || 1;
    const r = Math.max(0.28, (0.6 - i * 0.05) * strength + 0.2);
    const sl = 0.5 + Math.min(1.6, dlen * 0.06);
    p.limb(px + jx - (dvx / dlen) * sl, py - (dvy / dlen) * sl, px + jx, py, r * 0.55, r, (nx, ny) => (nx * -0.6 + ny * -0.8 > 0.3 ? t.light : i % 3 === 0 ? t.dark : t.mid), 0.5);
    if (i === 1 && p.s > 1.3) p.dot(px + jx, py - 0.2, t.wet);
  }
}

/**
 * A limb stump: the cut face (torn flesh ring, blood[2] rim, flesh fibres) at `at`, the bone end poking out
 * along `dir`, and — while bleeding — the arterial spurt and a drip.
 */
export function stump(p: Painter, at: Pt, dir: Pt, r: number, kind: BloodKind, frame: number, bleeding: boolean, seed = 0, boneOnly = false): void {
  const t = bloodTones(kind);
  const dl = Math.hypot(dir[0], dir[1]) || 1;
  const ux = dir[0] / dl;
  const uy = dir[1] / dl;
  const nx = -uy;
  const ny = ux;
  const [cx, cy] = at;
  // ragged flesh ring (an ellipse across the limb, squashed along it)
  const rx = r * 1.05;
  const ry = r * 0.55;
  p.region(cx - r * 1.6, cy - r * 1.6, cx + r * 1.6, cy + r * 1.6, (u, v) => {
    const a = (u - cx) * nx + (v - cy) * ny;
    const b = (u - cx) * ux + (v - cy) * uy;
    const ang = Math.atan2(b / ry, a / rx);
    const rag = 1 + 0.2 * Math.sin(ang * 5 + seed) + 0.12 * Math.sin(ang * 9 + seed * 3);
    return (a / rx) ** 2 + (b / ry) ** 2 <= rag * rag;
  }, (x, y, u, v) => {
    const a = ((u - cx) * nx + (v - cy) * ny) / rx;
    const b = ((u - cx) * ux + (v - cy) * uy) / ry;
    const d = a * a + b * b;
    const n = hash3(x, y, seed) % 7;
    if (boneOnly) return d > 0.55 ? t.rim : n < 2 ? t.light : t.mid;
    if (d > 0.72) return n < 4 ? t.rim : F[1]!;
    if (d > 0.4) return n < 2 ? F[3]! : n < 4 ? F[2]! : t.dark;
    return n === 0 ? t.light : n < 3 ? t.mid : t.dark;
  });
  // fibres hanging from the rim
  if (p.detail >= 1 && !boneOnly) {
    for (let i = 0; i < 4 + p.detail; i++) {
      const k = (u01(seed, i, 9) - 0.5) * 1.7;
      const sx = cx + nx * rx * k;
      const sy = cy + ny * rx * k;
      const L = r * (0.35 + u01(seed, i, 10) * 0.6);
      p.line(sx, sy, sx + ux * L + (u01(seed, i, 11) - 0.5), sy + uy * L + 0.8, i % 2 ? F[2]! : t.mid);
    }
  }
  // bone end
  const br = r * 0.36;
  const bx = cx + ux * r * 0.15 - nx * r * 0.15;
  const by = cy + uy * r * 0.15 - ny * r * 0.15;
  const tipX = bx + ux * r * 0.85;
  const tipY = by + uy * r * 0.85;
  p.limb(bx, by, tipX, tipY, br, br * 0.8, (nx2, ny2, nz2) => {
    const v = lightOf(nx2, ny2, nz2);
    return v > 0.55 ? B[6]! : v > 0 ? B[5]! : B[3]!;
  });
  // splinters
  p.poly([[tipX - nx * br, tipY - ny * br], [tipX + ux * br * 1.3, tipY + uy * br * 1.3], [tipX + nx * br * 0.3, tipY + ny * br * 0.3], [tipX + nx * br + ux * br * 0.9, tipY + ny * br + uy * br * 0.9], [tipX + nx * br, tipY + ny * br]], B[6]!);
  p.dot(tipX + ux * br * 1.1, tipY + uy * br * 1.1, B[7]!);
  p.dot(bx + ux * r * 0.1, by + uy * r * 0.1, t.dark); // marrow
  p.dot(cx - nx * rx * 0.4 - ux * 0.3, cy - ny * rx * 0.4 - uy * 0.3, t.wet);
  if (bleeding && !boneOnly) {
    spurt(p, cx + ux * r * 0.3, cy + uy * r * 0.3, [ux + nx * 0.35, uy + ny * 0.35 - 0.4], frame, kind, seed, Math.min(1.4, r / 3));
  }
  if (!boneOnly) drip(p, cx + nx * rx * 0.5, cy + ny * rx * 0.5 + r * 0.3, r * 1.6, frame, kind, seed + 3);
}

/**
 * Decapitation: the neck column with a bone nub, a ring of torn flesh on top and (when `bleeding`) a pulse of
 * blood welling up. `pulped`: skull shards and brain matter instead of a clean cut.
 */
export function neckStump(p: Painter, x: number, y: number, r: number, frame: number, kind: BloodKind, bleeding: boolean, pulped = false): void {
  const t = bloodTones(kind);
  // vertebra
  p.limb(x, y + r * 0.6, x + r * 0.05, y - r * 0.75, r * 0.32, r * 0.26, (nx, ny, nz) => {
    const v = lightOf(nx, ny, nz);
    return v > 0.5 ? B[6]! : v > 0 ? B[5]! : B[3]!;
  });
  p.dot(x + r * 0.05, y - r * 0.8, B[7]!);
  stump(p, [x, y], [0, -1], r, kind, frame, false, 41, false);
  if (pulped) {
    // shards of skull stuck in the mess, grey-pink brain
    // the skull burst: curved shards of cranium and a broken jaw hanging off the collar, brain on the shoulders
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI * (0.05 + 0.9 * u01(77, i, 1));
      const d = r * (0.9 + 0.9 * u01(77, i, 2));
      const sx = x + Math.cos(a) * d;
      const sy = y + Math.sin(a) * d * 0.6 + r * 0.3;
      const sz = r * (0.35 + 0.3 * u01(77, i, 3));
      p.poly([[sx - sz, sy], [sx - sz * 0.2, sy - sz * 0.9], [sx + sz, sy - sz * 0.5], [sx + sz * 0.6, sy + sz * 0.3]], (px, py) => (hash3(px, py, i) % 4 === 0 ? B[3]! : i % 2 ? B[5]! : B[4]!));
      p.dot(sx - sz * 0.2, sy - sz * 0.6, B[6]!);
    }
    // a half jaw with teeth dangling at the side
    const jx = x + r * 1.1;
    const jy = y + r * 0.6;
    p.limb(jx, jy, jx + r * 0.5, jy + r * 1.3, r * 0.3, r * 0.22, (nx2, ny2, nz2) => (lightOf(nx2, ny2, nz2) > 0.3 ? B[5]! : B[3]!));
    for (let i = 0; i < 3; i++) p.dot(jx - r * 0.2 + i * r * 0.15, jy + r * 0.3 + i * r * 0.35, B[6]!);
    p.blob(x - r * 0.25, y - r * 0.35, r * 0.45, r * 0.3, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.3 ? F[4]! : F[3]!));
    spatter(p, x, y - r * 0.4, r * 1.8, 8, kind, 5);
  }
  if (bleeding) {
    const pulse = [3, 2, 3, 1, 0, 0, 1, 2][frame % 8]!;
    const [px, py] = p.ip(x - r * 0.3, y - r * 0.35);
    const h = Math.round(pulse * Math.max(1, p.s * 0.8));
    for (let i = 0; i < h; i++) {
      p.g.plot(px, py - 1 - i, i === h - 1 ? t.light : t.mid);
      if (p.s > 1.4) p.g.plot(px + 1, py - 1 - i, i === h - 1 ? t.wet : t.dark);
    }
    spurt(p, x + r * 0.2, y - r * 0.5, [0.45, -1], frame + 3, kind, 7, 0.8);
  }
  // blood sheeting down the chest from the neck
  stain(p, [[x - r * 0.4, y + r * 0.5], [x - r * 0.5, y + r * 1.6], [x - r * 0.25, y + r * 2.6]], r * 0.3, kind, 3);
  stain(p, [[x + r * 0.5, y + r * 0.4], [x + r * 0.65, y + r * 1.3]], r * 0.22, kind, 4);
}

/** A gouged / injured eye: a dark wet socket with a ragged rim and a blood tear running down the cheek. */
export function socket(p: Painter, x: number, y: number, r: number, kind: BloodKind, lost: boolean, frame: number, tearLen = 10, seed = 0): void {
  const t = bloodTones(kind);
  if (lost) {
    p.blob(x, y, r * 1.25, r * 1.05, (nx, ny, _nz, px, py) => {
      const d = nx * nx + ny * ny;
      if (d > 0.7) return hash3(px, py, seed) % 3 ? t.rim : t.dark;
      if (d > 0.35) return ny < 0 ? S[0]! : t.rim;
      return S[0]!;
    });
    p.dot(x - r * 0.4, y - r * 0.2, t.wet);
    // torn optic tissue hanging out of the lower lid
    p.line(x + r * 0.2, y + r * 0.5, x + r * 0.35, y + r * 1.4, t.mid);
  } else {
    // swollen, bloodshot, half shut, a slash across the lid
    p.blob(x, y, r * 1.15, r * 0.9, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.2 ? t.light : t.mid));
    p.line(x - r * 1.2, y - r * 0.9, x + r * 1.1, y + r * 0.8, t.dark);
    p.dot(x - r * 0.2, y - r * 0.1, B[5]!);
  }
  drip(p, x + r * 0.1, y + r * 0.8, tearLen, frame, kind, seed + 11, 1e9);
  stain(p, [[x, y + r * 0.6], [x + r * 0.15, y + r * 0.6 + tearLen * 0.6]], r * 0.3, kind, seed);
}

/**
 * Disembowelled: a torn opening in the belly (dark cavity, ragged flesh lips) with loops of entrails spilling and
 * hanging down `hang` design units, swaying with the frame.
 */
export function gut(p: Painter, x: number, y: number, w: number, hang: number, frame: number, kind: BloodKind, seed = 0): void {
  const t = bloodTones(kind);
  const h = w * 0.62;
  // cavity
  p.region(x - w, y - h, x + w, y + h, (u, v) => {
    const a = Math.atan2(v - y, u - x);
    const rag = 1 + 0.16 * Math.sin(a * 6 + seed) + 0.1 * Math.sin(a * 11);
    return ((u - x) / w) ** 2 + ((v - y) / h) ** 2 <= rag * rag;
  }, (px, py, u, v) => {
    const d = ((u - x) / w) ** 2 + ((v - y) / h) ** 2;
    const n = hash3(px, py, seed) % 6;
    if (d > 0.7) return n < 3 ? F[2]! : t.rim;
    if (d > 0.5) return n < 2 ? F[3]! : t.dark;
    return n === 0 ? t.mid : t.rim;
  });
  // coils inside the cavity
  const gutShade = (nx: number, ny: number, nz: number, _t: number, px: number, py: number) => {
    const v = lightOf(nx, ny, nz);
    if (v > 0.82) return t.wet;
    if (v > 0.5) return hash3(px, py, 3) % 3 ? F[2]! : t.light;
    if (v > 0.1) return hash3(px, py, 5) % 4 ? t.mid : F[2]!;
    if (v > -0.35) return t.dark;
    return t.rim;
  };
  const coil = (cx: number, cy: number, rr: number, k: number) => {
    const pts: Pt[] = [];
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * Math.PI * 1.6 + k;
      pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.6]);
    }
    p.chain(pts, w * 0.17, w * 0.15, gutShade);
  };
  coil(x - w * 0.3, y - h * 0.1, w * 0.32, 0.4);
  coil(x + w * 0.25, y + h * 0.05, w * 0.3, 2.2);
  // hanging loops, swaying
  const sway = Math.sin((frame / 8) * Math.PI * 2) * w * 0.12;
  const loops: Pt[][] = [
    [[x - w * 0.2, y + h * 0.3], [x - w * 0.45, y + hang * 0.45], [x - w * 0.1 + sway, y + hang * 0.85], [x + w * 0.2 + sway, y + hang * 0.55], [x + w * 0.15, y + h * 0.4]],
    [[x + w * 0.3, y + h * 0.2], [x + w * 0.55 + sway * 0.6, y + hang * 0.62], [x + w * 0.35 + sway, y + hang]],
  ];
  for (const l of loops) p.chain(l, w * 0.2, w * 0.17, gutShade);
  drip(p, x + w * 0.35 + sway, y + hang + w * 0.15, hang * 0.4, frame, kind, seed + 8, 1e9);
  stain(p, [[x - w * 0.7, y + h * 0.6], [x - w * 0.8, y + hang * 0.7]], w * 0.18, kind, seed + 1);
}

/** Slashes that open as hp drops (hpFrac < 0.75 / 0.5 / 0.25): diagonal cuts with dark centres and lit lips. */
export function cuts(p: Painter, spots: readonly (readonly [number, number, number])[], hpFrac: number | undefined, kind: BloodKind, seed = 0): void {
  if (hpFrac === undefined || hpFrac >= 0.75) return;
  const t = bloodTones(kind);
  const n = hpFrac < 0.25 ? spots.length : hpFrac < 0.5 ? Math.ceil(spots.length * 0.66) : Math.ceil(spots.length * 0.34);
  for (let i = 0; i < n; i++) {
    const [x, y, L] = spots[i]!;
    const a = -0.6 + (u01(seed, i, 4) - 0.5) * 0.8;
    const dx = Math.cos(a) * L * 0.5;
    const dy = Math.sin(a) * L * 0.5;
    p.limb(x - dx, y - dy, x + dx, y + dy, 0.3, 0.55, (nx, ny) => (ny < -0.3 ? F[3]! : nx > 0.4 ? t.mid : t.dark), 0.5);
    p.line(x - dx * 0.7, y - dy * 0.7, x + dx * 0.7, y + dy * 0.7, t.rim);
    if (p.detail >= 1) drip(p, x + dx * 0.2, y + dy * 0.2 + 0.5, L * 0.5, 0, kind, seed + i, 1e9, false);
  }
}

/**
 * Burns over everything drawn inside the box: scorched patches deepen two steps toward the cold dark, charred
 * ones go to soot with glowing ember cracks (emissive) when `burn` ≥ 0.6.
 */
export function char(p: Painter, x0: number, y0: number, x1: number, y1: number, burn: number, seed = 0): void {
  if (burn <= 0) return;
  const cells: [number, number][] = [];
  p.tint(x0, y0, x1, y1, () => true, (c, x, y) => {
    const [u, v] = p.U(x + 0.5, y + 0.5);
    const n = fbm2(u * 0.16, v * 0.16, 91 + seed);
    const lim = 1 - burn * 0.85;
    if (n < lim) return c;
    const deep = (n - lim) / Math.max(0.05, 1 - lim);
    if (deep > 0.7 && burn >= 0.6) {
      const crack = fbm2(u * 0.5, v * 0.5, 93 + seed);
      if (crack > 0.63 && crack < 0.66) {
        cells.push([x, y]);
        return G[crack > 0.65 ? 4 : 3]!;
      }
      return bayer4(x, y) < 0.5 ? S[1]! : N[1]!;
    }
    return deepen(c, deep > 0.3 ? 2 : 1);
  });
  // ember cracks glow (left unlit by the renderer)
  for (const [x, y] of cells) p.g.glow[y * p.g.w + x] = 1;
}

/** Torn jaw: the lower face gone, a ragged flesh edge, the tongue hanging, blood sheeting down. */
export function tornJaw(p: Painter, x: number, y: number, w: number, frame: number, kind: BloodKind, teeth = B[5]!, seed = 0): void {
  const t = bloodTones(kind);
  // the raw underside where the jaw was
  p.region(x - w, y - w * 0.2, x + w, y + w * 0.75, (u, v) => {
    const k = (u - x) / w;
    const edge = y + w * (0.35 + 0.12 * Math.sin(k * 9 + seed) + 0.08 * Math.sin(k * 17));
    return Math.abs(k) <= 1 - (v - y) / (w * 2.2) && v >= y - w * 0.05 && v <= edge;
  }, (px, py) => {
    const n = hash3(px, py, seed) % 7;
    return n < 2 ? F[2]! : n < 4 ? t.mid : n < 6 ? t.dark : t.light;
  });
  // upper teeth row
  const n = Math.max(3, Math.round(w * 1.1));
  for (let i = 0; i < n; i++) {
    const tx = x - w * 0.7 + (i / (n - 1)) * w * 1.4;
    p.limb(tx, y - w * 0.1, tx, y + w * 0.12, 0.45, 0.32, (_nx, ny) => (ny < 0 ? teeth : B[3]!), 0.5);
  }
  // tongue hanging
  const sway = Math.sin((frame / 8) * Math.PI * 2) * w * 0.08;
  p.chain([[x + w * 0.05, y + w * 0.1], [x + w * 0.1 + sway, y + w * 0.6], [x + sway * 1.5, y + w * 1.05]], w * 0.24, w * 0.18, (nx, ny, nz) => {
    const v = lightOf(nx, ny, nz);
    return v > 0.6 ? F[3]! : v > 0 ? F[2]! : t.dark;
  });
  drip(p, x - w * 0.4, y + w * 0.5, w * 1.6, frame, kind, seed + 2);
  drip(p, x + w * 0.5, y + w * 0.4, w * 1.2, frame + 3, kind, seed + 6);
}

/**
 * A mangled limb segment a → b: the skin torn open in ragged flaps over raw flesh, a splinter of bone breaking
 * through, wet glints on the lit side, a run of blood down to the low end.
 */
export function mangle(p: Painter, a: Pt, b: Pt, r: number, kind: BloodKind, frame: number, seed = 0): void {
  const t = bloodTones(kind);
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = Math.hypot(dx, dy) || 1;
  const ux = dx / L;
  const uy = dy / L;
  const nx = -uy;
  const ny = ux;
  // the raw wound: a ragged lens along the limb
  const c0: Pt = [a[0] + dx * 0.25, a[1] + dy * 0.25];
  const c1: Pt = [a[0] + dx * 0.8, a[1] + dy * 0.8];
  const pts: Pt[] = [];
  for (let i = 0; i <= 8; i++) {
    const s2 = i / 8;
    const w = Math.sin(s2 * Math.PI) * r * (0.75 + 0.25 * Math.sin(i * 2.7 + seed));
    pts.push([lerp(c0[0], c1[0], s2) + nx * w, lerp(c0[1], c1[1], s2) + ny * w]);
  }
  for (let i = 8; i >= 0; i--) {
    const s2 = i / 8;
    const w = Math.sin(s2 * Math.PI) * r * (0.7 + 0.3 * Math.cos(i * 3.1 + seed));
    pts.push([lerp(c0[0], c1[0], s2) - nx * w, lerp(c0[1], c1[1], s2) - ny * w]);
  }
  p.poly(pts, (px, py) => {
    const n = hash3(px, py, seed) % 9;
    return n < 2 ? F[2]! : n < 4 ? t.mid : n < 6 ? t.dark : n < 7 ? F[1]! : t.rim;
  });
  // a bone splinter breaking through, pointing out of the wound
  const m: Pt = [lerp(c0[0], c1[0], 0.45), lerp(c0[1], c1[1], 0.45)];
  const tip: Pt = [m[0] + nx * r * 1.6 + ux * r * 0.6, m[1] + ny * r * 1.6 + uy * r * 0.6];
  p.limb(m[0], m[1], tip[0], tip[1], r * 0.32, r * 0.12, (sx, sy, sz) => (lightOf(sx, sy, sz) > 0.3 ? B[6]! : B[4]!), 0.5);
  p.dot(tip[0], tip[1], B[7]!);
  // flaps of torn skin at the rims, glints, a run of blood down to the low end
  for (let i = 0; i < 3; i++) {
    const s2 = 0.2 + i * 0.3;
    const q: Pt = [lerp(c0[0], c1[0], s2) - nx * r * 0.9, lerp(c0[1], c1[1], s2) - ny * r * 0.9];
    p.line(q[0], q[1], q[0] - nx * r * 0.6 + ux * r * 0.4, q[1] - ny * r * 0.6 + uy * r * 0.4, F[3]!);
  }
  p.dot(m[0] - nx * r * 0.3, m[1] - ny * r * 0.3, t.wet);
  drip(p, c1[0], c1[1], r * 3, frame, kind, seed + 5);
}

/** Clamp helper re-export for the figure files. */
export { clamp };
