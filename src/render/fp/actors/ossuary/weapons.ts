// Weapons and shields of the Ossuary enemies, drawn between projected points so they foreshorten with the rig:
// straight blades (gladius, the knight's greatsword, the warden's glaive head), the smear crescent of a strike
// (STYLE RULES v2 §16: opaque, the two brightest steps, steel[8] leading edge, no blur), round shields seen at any
// angle, and the archer's bow.

import { fbm2, hash3 } from '../../../pixel/prng';
import { PAL } from '../../../pixel/palette';
import { tone, type Material } from '../../../pixel/materials';
import { lerp, type Painter, type Pt } from './paint';
import { add, mulv, norm, onFrame, type Rig, type V3 } from './rig';

const ST = PAL.steel;
const R = PAL.rust;
const BL = PAL.blood;
const INK = PAL.stone[0]!;

export const BRONZE: Material = { ramp: 'rust', base: 5, shadow: 2, light: 2, specular: true };
export const IRON: Material = { ramp: 'steel', base: 3, shadow: 2, light: 2, specular: true };

export interface BladeStyle {
  /** blade half width (design units at the sprite plane) */
  hw: number;
  /** where the point starts (0..1 of the length) */
  point: number;
  /** rust / blood amounts */
  rust?: number;
  blood?: number;
  notches?: readonly number[];
  /** central fuller */
  fuller?: boolean;
  seed?: number;
  /** waist (gladius leaf) */
  leaf?: number;
}

/**
 * A straight blade from `base` to `tip` (design points). The light side follows the upper-left key; a lit edge
 * streak, a fuller, rust bloom, old blood near the hilt and notches on the edge.
 */
export function blade(p: Painter, base: Pt, tip: Pt, st: BladeStyle, k = 1): void {
  const dx = tip[0] - base[0];
  const dy = tip[1] - base[1];
  const L = Math.hypot(dx, dy) || 1;
  const dir: Pt = [dx / L, dy / L];
  const nrm: Pt = [-dir[1], dir[0]];
  const hw = st.hw * k;
  const litSide = nrm[0] * -0.7 + nrm[1] * -0.7 > 0 ? 1 : -1;
  const pad = hw + 1;
  const xs = [base[0] + nrm[0] * pad, base[0] - nrm[0] * pad, tip[0] + nrm[0] * pad, tip[0] - nrm[0] * pad];
  const ys = [base[1] + nrm[1] * pad, base[1] - nrm[1] * pad, tip[1] + nrm[1] * pad, tip[1] - nrm[1] * pad];
  const seed = st.seed ?? 19;
  const width = (t: number) => {
    if (t > st.point) return hw * (1 - (t - st.point) / (1 - st.point)) + 0.12;
    return hw * (1 + (st.leaf ?? 0) * Math.sin((t / st.point) * Math.PI));
  };
  p.region(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (u, v) => {
    const d = (u - base[0]) * dir[0] + (v - base[1]) * dir[1];
    const s = (u - base[0]) * nrm[0] + (v - base[1]) * nrm[1];
    if (d < 0 || d > L) return false;
    const t = d / L;
    const w = width(t);
    if (Math.abs(s) > w) return false;
    for (const nt of st.notches ?? []) if (Math.abs(t - nt) < 0.022 && s * -litSide > w - 0.75 * k) return false;
    return true;
  }, (x, y, u, v) => {
    const d = (u - base[0]) * dir[0] + (v - base[1]) * dir[1];
    const s = ((u - base[0]) * nrm[0] + (v - base[1]) * nrm[1]) * litSide;
    const t = d / L;
    const w = width(t);
    const e = s / Math.max(w, 0.4);
    let col: number;
    if (e > 0.62) col = ST[7]!;
    else if (e > 0.12) col = ST[5]!;
    else if (e > -0.12 && st.fuller && p.detail >= 1 && t < st.point - 0.04) col = ST[2]!;
    else if (e > -0.6) col = ST[4]!;
    else col = ST[2]!;
    if (e > 0.12 && e < 0.4 && p.detail >= 2 && t < st.point && hash3(x, y, 5) % 6 === 0) col = ST[6]!;
    const rust = fbm2(u * 0.8, v * 0.8, seed);
    if (rust > 0.66 - (st.rust ?? 0) * 0.2) col = e > 0 ? R[4]! : R[3]!;
    if (t < 0.25 + (st.blood ?? 0) * 0.3 && rust < 0.3 + (st.blood ?? 0) * 0.15 && e < 0.3) col = e > 0 ? BL[3]! : BL[2]!;
    return col;
  });
  // the lit edge streak (1 px) along the light side, broken where rust ate it
  if (p.detail >= 1) {
    const n = Math.ceil(L * p.s);
    for (let i = 2; i < n - 1; i++) {
      const t = i / n;
      if (t > st.point + 0.1) break;
      const w = width(t) - 0.35 / p.s;
      const x = base[0] + dir[0] * L * t + nrm[0] * w * litSide;
      const y = base[1] + dir[1] * L * t + nrm[1] * w * litSide;
      if (fbm2(x * 0.8, y * 0.8, seed) > 0.62) continue;
      p.dot(x, y, ST[8]!);
    }
  }
}

/** Crossguard, wrapped grip and pommel behind a blade base, along `dir` (unit, 2D). */
export function hilt(p: Painter, base: Pt, dir: Pt, k = 1, guard = 2.8, grip = 3.4, mat: Material = BRONZE): void {
  const nrm: Pt = [-dir[1], dir[0]];
  const g0: Pt = [base[0] + nrm[0] * guard * k, base[1] + nrm[1] * guard * k];
  const g1: Pt = [base[0] - nrm[0] * guard * k, base[1] - nrm[1] * guard * k];
  p.capsule(g0[0], g0[1], g1[0], g1[1], 0.65 * k, 0.65 * k, mat);
  const ge: Pt = [base[0] - dir[0] * grip * k, base[1] - dir[1] * grip * k];
  p.capsule(base[0] - dir[0] * 0.6 * k, base[1] - dir[1] * 0.6 * k, ge[0], ge[1], 0.7 * k, 0.7 * k, (s, t, x, y) => (Math.floor(t * 6) % 2 ? R[2]! : s > 0.2 ? R[3]! : R[1]!));
  p.sphere(ge[0] - dir[0] * 0.9 * k, ge[1] - dir[1] * 0.9 * k, 1.15 * k, 1.0 * k, mat);
}

/**
 * The smear of a strike (STYLE RULES v2 §16): an opaque crescent swept by the blade between two angles round a
 * pivot, inner and outer radius; the leading edge in steel[8], the body in the two brightest steel steps, the
 * trailing end thinning out.
 */
export function smear(p: Painter, pivot: Pt, r0: number, r1: number, a0: number, a1: number, lead = ST[8]!, body = ST[7]!, tail = ST[6]!): void {
  const n = 14;
  const outer: Pt[] = [];
  const inner: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = lerp(a0, a1, t);
    // thin at the trailing end, full at the leading end
    const w = (r1 - r0) * (0.15 + 0.85 * t * t);
    outer.push([pivot[0] + Math.cos(a) * r1, pivot[1] + Math.sin(a) * r1]);
    inner.push([pivot[0] + Math.cos(a) * (r1 - w), pivot[1] + Math.sin(a) * (r1 - w)]);
  }
  p.poly([...outer, ...inner.reverse()], (x, y) => {
    const [u, v] = p.U(x + 0.5, y + 0.5);
    const a = Math.atan2(v - pivot[1], u - pivot[0]);
    let t = (a - a0) / (a1 - a0);
    if (t < 0 || t > 1) {
      // atan2 wrap
      const a2 = a + (a < a0 ? Math.PI * 2 : -Math.PI * 2);
      t = (a2 - a0) / (a1 - a0);
    }
    const rr = Math.hypot(u - pivot[0], v - pivot[1]);
    if (rr > r1 - (r1 - r0) * 0.12 && t > 0.35) return lead;
    if (t > 0.82) return lead;
    return t > 0.35 ? body : tail;
  });
}

/**
 * A round shield at a world centre with a face normal and radius (design units): planks under a rim of iron, a
 * domed boss, rot, cracks and a faded painted device. The disc is a card on the 3D frame of its face, so seen at an
 * angle it foreshortens into an ellipse and the side nearer the camera grows.
 */
export function roundShield(p: Painter, r: Rig, centre: V3, normal: V3, radius: number, o: { seed?: number; device?: 'cross' | 'none'; broken?: boolean } = {}): void {
  const n = norm(normal);
  let e1 = cross([0, 1, 0], n);
  if (Math.hypot(e1[0], e1[1], e1[2]) < 0.1) e1 = [1, 0, 0];
  e1 = norm(e1);
  const e2 = norm(cross(n, e1));
  const seed = o.seed ?? 3;
  const Rr = radius;
  // the rim's thickness: the disc again, a hair behind, in the darkest iron
  onFrame(p, r, add(centre, mulv(n, -1.4)), e1, e2, [0, 0], () => p.ellipse(0, 0, Rr, Rr, ST[1]!), 8);
  onFrame(p, r, centre, e1, e2, [0, 0], () => {
    p.region(-Rr - 1, -Rr - 1, Rr + 1, Rr + 1, (u, v) => u * u + v * v <= Rr * Rr && !(o.broken && u > Rr * 0.3 && v > -Rr * 0.25 + u * 0.5), (x, y, u, v) => {
      const du = u / Rr;
      const dv = v / Rr;
      const d = Math.hypot(du, dv);
      const lit = -du * 0.7 - dv * 0.7;
      if (d > 0.86) {
        if (p.detail >= 2 && Math.abs(d - 0.93) < 0.035 && hash3(Math.floor(Math.atan2(dv, du) * 5 + 20), 0, seed) % 2 === 0) return ST[6]!;
        return tone(IRON, lit * 1.3 + (d > 0.95 ? -0.45 : 0.25), x, y);
      }
      if (d < 0.25) {
        const s = lit * 2.6 + 0.3 - d * 2.4;
        if (d < 0.09 && lit > -0.1) return ST[7]!;
        return fbm2(u * 0.9, v * 0.9, seed + 5) > 0.62 ? (s > 0 ? R[4]! : R[2]!) : tone(IRON, s, x, y);
      }
      const plank = Math.floor(du / 0.3 + 10);
      const seam = Math.abs(((du / 0.3 + 10) % 1)) < 0.09;
      if (seam && p.detail >= 1) return R[1]!;
      const rot = fbm2(u * 0.45, v * 0.45, seed);
      let s = lit * 0.9 + (hash3(plank, 0, seed) % 3) * 0.12 - 0.15 + (hash3(plank, Math.floor(dv * 14), seed + 1) % 9 === 0 ? -0.4 : 0);
      if (d > 0.78) s -= 0.4;
      if (d < 0.33) s -= 0.3;
      if (o.device === 'cross' && p.detail >= 1 && ((Math.abs(du) < 0.1 && Math.abs(dv) < 0.72) || (Math.abs(dv + 0.08) < 0.1 && Math.abs(du) < 0.55)) && rot < 0.6) {
        return s > 0.3 ? BL[3]! : s > -0.3 ? BL[2]! : BL[1]!;
      }
      if (rot > 0.7) return s > 0.1 ? PAL.sick[2]! : PAL.sick[1]!;
      return s > 0.45 ? R[5]! : s > 0 ? R[4]! : s > -0.45 ? R[3]! : R[2]!;
    });
    if (p.detail >= 1) {
      const nr = p.detail >= 2 ? 12 : 7;
      for (let i = 0; i < nr; i++) {
        const a = (i / nr) * Math.PI * 2 + 0.2;
        p.dot(Math.cos(a) * Rr * 0.9, Math.sin(a) * Rr * 0.9, i % 3 ? ST[6]! : ST[7]!);
      }
      p.polyline([[-Rr * 0.2, -Rr * 0.82], [-Rr * 0.34, -Rr * 0.5], [-Rr * 0.24, -Rr * 0.34]], INK);
      if (p.detail >= 2) p.polyline([[Rr * 0.45, Rr * 0.4], [Rr * 0.55, Rr * 0.62], [Rr * 0.5, Rr * 0.78]], INK);
    }
  }, 8);
}

const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** A bow (self bow of black yew, bone nocks), its string and an optional nocked arrow, between projected points. */
export function bowShape(p: Painter, grip: Pt, top: Pt, bot: Pt, bend: number, k = 1): void {
  // the stave: a quadratic curve bulging away from the string by `bend`
  const mid: Pt = [(top[0] + bot[0]) / 2, (top[1] + bot[1]) / 2];
  const dx = grip[0] - mid[0];
  const dy = grip[1] - mid[1];
  const ctrlA: Pt = [top[0] + dx * bend * 2, top[1] + dy * bend * 2];
  const ctrlB: Pt = [bot[0] + dx * bend * 2, bot[1] + dy * bend * 2];
  const pts: Pt[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const a = quad(top, ctrlA, grip, t);
    pts.push(a);
  }
  for (let i = 1; i <= 10; i++) {
    const t = i / 10;
    pts.push(quad(grip, ctrlB, bot, t));
  }
  p.chain(pts, 0.55 * k, 0.55 * k, (s, t, x, y) => {
    const g = Math.abs(t - 0.5) < 0.08;
    if (g) return s > 0.2 ? R[3]! : R[1]!;
    return s > 0.45 ? R[3]! : s > -0.2 ? R[2]! : R[1]!;
  });
  p.sphere(top[0], top[1], 0.6 * k, 0.6 * k, { ramp: 'bone', base: 5, shadow: 2, light: 1 });
  p.sphere(bot[0], bot[1], 0.6 * k, 0.6 * k, { ramp: 'bone', base: 5, shadow: 2, light: 1 });
}

function quad(a: Pt, c: Pt, b: Pt, t: number): Pt {
  const u = 1 - t;
  return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]];
}

/** An arrow from nock to point (design points); the head is a bone barb. */
export function arrow(p: Painter, nock: Pt, point: Pt, k = 1): void {
  p.capsule(nock[0], nock[1], point[0], point[1], 0.3 * k, 0.3 * k, (s) => (s > 0.3 ? R[4]! : R[2]!));
  const dx = point[0] - nock[0];
  const dy = point[1] - nock[1];
  const L = Math.hypot(dx, dy) || 1;
  const ux = dx / L;
  const uy = dy / L;
  // fletching (grey goose, ragged)
  for (const s of [-1, 1]) p.line(nock[0] + ux * 0.6, nock[1] + uy * 0.6, nock[0] + ux * 3 * k - uy * s * 0.9 * k, nock[1] + uy * 3 * k + ux * s * 0.9 * k, PAL.stone[6]!);
  // bone head
  p.poly([[point[0] - uy * 0.9 * k, point[1] + ux * 0.9 * k], [point[0] + ux * 2.4 * k, point[1] + uy * 2.4 * k], [point[0] + uy * 0.9 * k, point[1] - ux * 0.9 * k]], PAL.bone[6]!);
}

/**
 * Claw smear: `n` parallel raking crescents from `from` to `to` (design points), bowed toward `bow` (design units,
 * + = to the left of the motion), thickest at the leading end; bone white leading edges (STYLE RULES v2 §16).
 */
export function clawSmear(p: Painter, from: Pt, to: Pt, bow: number, spread: number, n = 3, lead = PAL.bone[7]!, body = PAL.bone[6]!): void {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const L = Math.hypot(dx, dy) || 1;
  const nx = -dy / L;
  const ny = dx / L;
  for (let k = 0; k < n; k++) {
    const off = (k - (n - 1) / 2) * spread;
    const pts: Pt[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const b = Math.sin(t * Math.PI) * bow;
      pts.push([from[0] + dx * t + nx * (off + b), from[1] + dy * t + ny * (off + b)]);
    }
    p.chain(pts, 0.15, 0.75, (_s, t) => (t > 0.7 ? lead : body));
  }
}
