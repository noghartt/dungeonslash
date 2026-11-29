// fishman — first-person front view: a hunched deep-one of the abbey's flooded crypts. Wide flat fish skull with a
// spined dorsal crest (its silhouette), round bulging eyes set wide on the sides (sick-gold irises, wet black
// pupils), a lipless mouth across the whole face full of needle teeth, gill slits on the neck that flare as it
// breathes, scaled teal-black hide paling to a mottled bone belly, finned forearms, long webbed hands with hooked
// claws, digitigrade legs on webbed three-toed feet. A rotten fishing net hangs over one shoulder with cork
// floats and a dead fish caught in it; a rope belt with a rusted hook; sailcloth loin rag. It fights with a
// barbed iron trident on a wooden haft, two-handed, thrusting it at the camera (the tines grow and foreshorten).
// Living: bleeds fresh red. Design units: 1 u = 1/100 world unit; 0.9 tall to the crest.

import { fbm2, hash3 } from '../../../pixel/prng';
import { add3, B, BL, K, lerp, lightOf, N, norm3, R, rot3, S, ST, sub3, T, toneOf, type Mat, type Painter, type Pt, type V3 } from './kit';
import { barnacles, chainLinks, waterDrip } from './cloth';
import { SX, type Build, type Joints, type Side } from './rig';
import type { Ctx, HumanoidDef } from './humanoid';
import { stain } from './gore';

const BUILD: Build = { H: 88, head: 14, sw: 10.2, hw: 5.4, upper: 16, fore: 15, thigh: 19.5, shin: 20.5, stoop: 0.16, neckFwd: 4 };
const HIDE: Mat = { ramp: 'teal', base: 2, shadow: 1, light: 1, spec: true, coldRamp: 'night', coldIndex: 1 };
const BELLY: Mat = { ramp: 'bone', base: 1, shadow: 1, light: 2 };
const FIN: Mat = { ramp: 'teal', base: 2, shadow: 1, light: 1 };
const IRON: Mat = { ramp: 'steel', base: 2, shadow: 1, light: 2, spec: true };
const WOOD: Mat = { ramp: 'rust', base: 2, shadow: 1, light: 2 };
const SAIL: Mat = { ramp: 'bone', base: 1, shadow: 1, light: 2, soft: true };

function hpt(J: Joints, l: V3): V3 {
  const [hp, hr, hy] = J.headRot;
  return add3(J.head, rot3(l, hp, hr, hy));
}

/** Scaled hide: overlapping scale rows in design space, the lower rim of each scale a dark line, lit tops glint. */
function hideShade(p: Painter, mat: Mat = HIDE, seed = 0, bellyAxis?: number) {
  return (nx: number, ny: number, nz: number, _t: number, x: number, y: number): number => {
    const v = lightOf(nx, ny, nz);
    const [u, w] = p.U(x + 0.5, y + 0.5);
    let m = mat;
    if (bellyAxis !== undefined && Math.abs(nx) < 0.38 && ny > -0.6) m = BELLY;
    if (p.detail >= 1 && m === mat && v > 0.05) {
      // scales: a small arc grid, the lower rim of each one step darker, a lit sliver on the top (±1 step)
      const sz = 1.6;
      const row = Math.floor(w / sz);
      const col = Math.floor((u + (row % 2) * sz * 0.5) / sz);
      const fy = w / sz - row;
      const fx = (u + (row % 2) * sz * 0.5) / sz - col;
      const edge = fy > 0.86 - Math.abs(fx - 0.5) * 0.9 && fy < 0.99;
      if (edge && hash3(col, row, seed) % 3 !== 0) return toneOf(m, v * 1.12 - 0.5, x, y);
      if (fy < 0.3 && fx > 0.35 && fx < 0.6 && v > 0.62) return toneOf(m, 1, x, y);
    }
    if (p.detail >= 1 && m === mat) {
      const blot = fbm2(u * 0.22 + seed, w * 0.22, 44);
      if (blot > 0.68) return toneOf({ ramp: 'sick', base: 2, shadow: 1, light: 1 }, v * 1.1, x, y);
    }
    if (m === BELLY && p.detail >= 1) {
      const blot = fbm2(u * 0.3, w * 0.3, 45);
      if (blot > 0.62) return toneOf({ ramp: 'sick', base: 3, shadow: 1, light: 1 }, v * 1.1, x, y);
    }
    return toneOf(m, v * 1.12, x, y);
  };
}

function leg(p: Painter, J: Joints, s: Side, c: Ctx, cut?: V3): void {
  const hip = c.P(J.hip[s]);
  const knee = c.P(J.knee[s]);
  const ankle = c.P(J.ankle[s]);
  const toe = c.P(J.toe[s]);
  const sh = hideShade(p, HIDE, s);
  if (cut) {
    const e = c.P(cut);
    p.limb(hip[0], hip[1], e[0], e[1], c.R(4.6, J.hip[s]), c.R(4.1, cut), sh);
    return;
  }
  // heavy thigh, sinewy shin with a fin spur behind the calf
  p.limb(hip[0], hip[1], knee[0], knee[1], c.R(4.8, J.hip[s]), c.R(3.3, J.knee[s]), sh);
  p.limb(knee[0], knee[1], ankle[0], ankle[1], c.R(3.1, J.knee[s]), c.R(2.0, J.ankle[s]), sh);
  p.blob(knee[0] - SX[s] * 0.2, knee[1], c.R(3, J.knee[s]), c.R(2.6, J.knee[s]), (nx, ny, nz, x, y) => sh(nx, ny, nz, 0, x, y));
  if (p.detail >= 1) {
    const mid: Pt = [lerp(knee[0], ankle[0], 0.4) + SX[s] * c.R(2.4, J.knee[s]), lerp(knee[1], ankle[1], 0.4)];
    fin(p, mid, [SX[s] * 1, 0.6], c.R(4.5, J.knee[s]), 3, s + 11);
  }
  // webbed foot: three long toes splayed with claws, webbing between
  const fy = Math.min(toe[1], -0.6);
  const toes: Pt[] = [-1, 0, 1].map((i) => [toe[0] + i * c.R(2.4, J.toe[s]) + SX[s] * 1.4, fy + 0.4] as Pt);
  p.poly([[ankle[0], ankle[1]], toes[0]!, toes[1]!, toes[2]!], (x, y) => toneOf(FIN, -0.3 + (hash3(x, y, 3) % 3) * 0.2, x, y));
  for (const t of toes) {
    p.limb(ankle[0], ankle[1] + 0.5, t[0], t[1], c.R(1.15, J.ankle[s]), c.R(0.7, J.toe[s]), sh);
    p.line(t[0], t[1], t[0] + SX[s] * 0.6, t[1] + 1, B[3]!);
  }
  if (c.legMangled(s)) {
    stain(p, [[knee[0], knee[1] - 2], [lerp(knee[0], ankle[0], 0.6), lerp(knee[1], ankle[1], 0.6)]], 1.5, 'fresh', 5 + s);
    p.line(knee[0] - 1.5, knee[1] + 1, knee[0] + 1.6, knee[1] + 4, B[6]!);
  }
}

/** A spined fin: rays radiating from `at` along `dir`, webbed membrane between them. */
function fin(p: Painter, at: Pt, dir: Pt, len: number, rays: number, seed = 0): void {
  const dl = Math.hypot(dir[0], dir[1]) || 1;
  const ux = dir[0] / dl;
  const uy = dir[1] / dl;
  const nx = -uy;
  const ny = ux;
  const tips: Pt[] = [];
  for (let i = 0; i < rays; i++) {
    const t = rays === 1 ? 0 : i / (rays - 1) - 0.5;
    const L = len * (1 - Math.abs(t) * 0.5) * (0.85 + (hash3(seed, i, 2) % 3) * 0.08);
    tips.push([at[0] + ux * L + nx * t * len * 0.9, at[1] + uy * L + ny * t * len * 0.9]);
  }
  p.poly([[at[0] + nx * len * 0.4, at[1] + ny * len * 0.4], ...tips, [at[0] - nx * len * 0.4, at[1] - ny * len * 0.4]], (x, y) => {
    const n = hash3(x, y, seed) % 5;
    return n === 0 ? T[3]! : toneOf(FIN, -0.25, x, y);
  });
  for (const t of tips) p.line(at[0], at[1], t[0], t[1], T[4]!);
  for (const t of tips) p.dot(t[0], t[1], B[4]!);
}

function torso(p: Painter, J: Joints, c: Ctx): void {
  const s0 = c.P(J.shoulder[0]);
  const s1 = c.P(J.shoulder[1]);
  const nk = c.P(J.neck);
  const pel = c.P(J.pelvis);
  const cx = (s0[0] + s1[0]) / 2;
  const top = Math.min(s0[1], s1[1]);
  const hw = Math.abs(s1[0] - s0[0]) / 2 + 2.5;
  const sh = hideShade(p, HIDE, 3, cx);
  // barrel chest tapering to a narrow waist
  p.region(cx - hw - 2, top - 3, cx + hw + 2, pel[1] + 4, (u, v) => {
    const t = (v - top) / Math.max(1, pel[1] - top);
    if (t < -0.12 || t > 1.05) return false;
    const w = t < 0.35 ? hw * (0.92 + t * 0.3) : lerp(hw * 1.02, hw * 0.62, (t - 0.35) / 0.65);
    const xc = lerp(cx, pel[0], t);
    return Math.abs(u - xc) <= w * (t < 0 ? 1 + t * 3 : 1);
  }, (x, y, u, v) => {
    const t = (v - top) / Math.max(1, pel[1] - top);
    const xc = lerp(cx, pel[0], t);
    const w = t < 0.35 ? hw : lerp(hw, hw * 0.62, (t - 0.35) / 0.65);
    const nx = (u - xc) / w;
    const ny = t < 0.3 ? -0.5 + t : (t - 0.5) * 0.6;
    const nz = Math.sqrt(Math.max(0, 1 - nx * nx));
    return sh(nx, ny, nz, 0, x, y);
  });
  // belly plates and pectoral shelf
  if (p.detail >= 1) {
    for (let i = 0; i < 5; i++) {
      const y = lerp(top + 6, pel[1] - 2, i / 5);
      const w = lerp(hw * 0.5, hw * 0.34, i / 5);
      p.line(lerp(cx, pel[0], i / 5) - w, y, lerp(cx, pel[0], i / 5) + w, y + 0.4, B[1]!);
    }
    p.line(cx - hw * 0.8, top + 5.5, cx - 1, top + 7, N[1]!);
    p.line(cx + 1, top + 7, cx + hw * 0.8, top + 5.5, N[1]!);
  }
  // gills on the neck, flaring with the breath
  const flare = c.pose === 'attack' || c.pose === 'hit' ? 1 : Math.sin(c.phase * Math.PI * 2) > 0.3 ? 1 : 0;
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const gx = nk[0] + s * (3.2 + i * 1.1);
      const gy = nk[1] + 1.5 + i * 0.6;
      p.limb(gx, gy - 1.5, gx + s * 0.4, gy + 2, flare ? 0.6 : 0.35, flare ? 0.45 : 0.3, () => (flare ? BL[3]! : S[1]!), 0.5);
    }
  }
  // rotten fishing net over the left shoulder, cork floats, a dead fish caught
  if (p.detail >= 1) net(p, s1, [pel[0] - 6, pel[1] - 2], c);
  barnacles(p, s0[0] + 1.5, s0[1] + 1, 2.2, p.detail >= 2 ? 5 : 2, 21);
  // rope belt with a rusted hook and sailcloth rag
  const by = pel[1] - 1.5;
  p.limb(pel[0] - hw * 0.66, by, pel[0] + hw * 0.66, by + 0.5, 1, 1, (nx, ny, nz, t, x, y) => toneOf({ ramp: 'rust', base: 2, shadow: 1, light: 2 }, lightOf(nx, ny, nz) + (Math.sin(t * 50) > 0 ? 0.2 : -0.2), x, y));
  const rag: Pt[] = [[pel[0] - 5.5, by + 0.6], [pel[0] + 5.5, by + 0.6], [pel[0] + 4.5, by + 9], [pel[0] + 2, by + 7.5], [pel[0] + 0.5, by + 11], [pel[0] - 1.5, by + 8], [pel[0] - 4.5, by + 10]];
  p.polyU(rag, (x, y, u) => toneOf(SAIL, Math.sin(u * 1.3) * 0.5 - 0.1, x, y));
  const hx = pel[0] + hw * 0.5;
  p.polyline([[hx, by + 0.5], [hx, by + 5], [hx + 1.5, by + 6.2], [hx + 2.6, by + 4.6]], R[4]!);
  p.dot(hx + 2.6, by + 4.2, R[6]!);
}

function net(p: Painter, sh: Pt, hip: Pt, c: Ctx): void {
  const cells = 6;
  const a: Pt = [sh[0] + 2, sh[1] - 1];
  const b: Pt = [hip[0] - 2, hip[1]];
  const w = 6;
  const L = (t: number, o: number): Pt => [lerp(a[0], b[0], t) + o * w, lerp(a[1], b[1], t) + o * 1.5];
  for (let i = 0; i <= cells; i++) {
    const t = i / cells;
    p.line(L(t, -0.5)[0], L(t, -0.5)[1], L(t, 0.5)[0], L(t, 0.5)[1] + 0.8, B[2]!);
  }
  for (const o of [-0.5, -0.17, 0.17, 0.5]) p.polyline(Array.from({ length: cells + 1 }, (_, i) => { const q = L(i / cells, o); return [q[0], q[1] + Math.sin(i * 1.3 + o * 4) * 0.6] as Pt; }), R[2]!);
  // cork floats
  for (const t of [0.2, 0.55, 0.85]) {
    const q = L(t, 0.55);
    p.blob(q[0], q[1], 1.2, 0.9, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.3 ? R[4]! : R[2]!));
  }
  // dead fish tangled
  const f = L(0.68, -0.1);
  p.blob(f[0], f[1], 2.6, 1, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.5 ? ST[6]! : lightOf(nx, ny, nz) > 0 ? ST[4]! : ST[2]!));
  p.poly([[f[0] + 2.2, f[1]], [f[0] + 3.8, f[1] - 1.2], [f[0] + 3.6, f[1] + 1.2]], ST[3]!);
  p.dot(f[0] - 1.7, f[1] - 0.2, S[0]!);
  void c;
}

function arm(p: Painter, J: Joints, s: Side, c: Ctx, cut?: V3): void {
  const sh = c.P(J.shoulder[s]);
  const el = c.P(J.elbow[s]);
  const wr = c.P(J.wrist[s]);
  const skin = hideShade(p, HIDE, 5 + s);
  // knotted shoulder
  p.blob(sh[0] + SX[s] * 0.3, sh[1] + 0.8, c.R(3.9, J.shoulder[s]), c.R(3.6, J.shoulder[s]), (nx, ny, nz, x, y) => skin(nx, ny, nz, 0, x, y));
  if (cut) {
    const e = c.P(cut);
    p.limb(sh[0], sh[1], e[0], e[1], c.R(3.7, J.shoulder[s]), c.R(3.4, cut), skin);
    return;
  }
  p.limb(sh[0], sh[1], el[0], el[1], c.R(3.6, J.shoulder[s]), c.R(2.4, J.elbow[s]), skin);
  p.limb(el[0], el[1], lerp(el[0], wr[0], 0.35), lerp(el[1], wr[1], 0.35), c.R(2.5, J.elbow[s]), c.R(2.9, J.elbow[s]), skin);
  p.limb(lerp(el[0], wr[0], 0.35), lerp(el[1], wr[1], 0.35), wr[0], wr[1], c.R(2.9, J.elbow[s]), c.R(1.7, J.wrist[s]), skin);
  // forearm fin (on the outer edge)
  if (p.detail >= 1) {
    const m: Pt = [lerp(el[0], wr[0], 0.35) + SX[s] * c.R(2.2, J.elbow[s]), lerp(el[1], wr[1], 0.35)];
    fin(p, m, [SX[s] * 1, -0.4], c.R(4.5, J.elbow[s]), 4, s * 3);
  }
  // webbed hand: three long fingers and a thumb, hooked claws, membrane between
  const dir = norm3(sub3(J.wrist[s], J.elbow[s]));
  const hand = add3(J.wrist[s], [dir[0] * 2.5, dir[1] * 2.5, dir[2] * 2.5]);
  const hp = c.P(hand);
  const hr = c.R(1.9, hand);
  p.blob(hp[0], hp[1], hr * 1.1, hr, (nx, ny, nz, x, y) => skin(nx, ny, nz, 0, x, y));
  const grip = s === 0 ? c.armOk(0) : c.armOk(1) && c.pose !== 'cast';
  const d2 = c.P(add3(hand, [dir[0] * 6, dir[1] * 6, dir[2] * 6]));
  const fdx = d2[0] - hp[0];
  const fdy = d2[1] - hp[1];
  const tips: Pt[] = [];
  for (let i = 0; i < 3; i++) {
    const spread = (i - 1) * 0.42;
    const cs = Math.cos(spread);
    const sn = Math.sin(spread);
    const len = grip ? 0.45 : 1;
    tips.push([hp[0] + (fdx * cs - fdy * sn) * len, hp[1] + (fdx * sn + fdy * cs) * len]);
  }
  if (!grip && p.detail >= 1) p.poly([[hp[0], hp[1]], ...tips], (x, y) => toneOf(FIN, -0.4 + (hash3(x, y, 1) % 2) * 0.3, x, y));
  for (const t of tips) {
    p.limb(hp[0], hp[1], t[0], t[1], hr * 0.42, hr * 0.28, skin);
    p.line(t[0], t[1], t[0] + fdx * 0.18 - SX[s] * 0.4, t[1] + fdy * 0.18 + 0.4, B[4]!);
  }
  waterDrip(p, tips[1]![0], tips[1]![1] + 1, c.frame + s * 3, 7 + s, 10);
  if (c.armMangled(s)) {
    stain(p, [[el[0], el[1]], [wr[0], wr[1]], [hp[0], hp[1] + 1]], 1.4, 'fresh', 9 + s);
    p.line(el[0] - 1.2, el[1] + 0.5, el[0] + 1.4, el[1] - 2, B[6]!);
  }
}

function head(p: Painter, J: Joints, c: Ctx): void {
  const H = (l: V3) => c.P(hpt(J, l));
  const k = c.proj.k(J.head[2]);
  const sk = hideShade(p, HIDE, 9);
  const hc = H([0, 0, 0]);
  // dorsal crest from brow over the skull: tall spines and membrane (the silhouette)
  const crestBase: Pt[] = [H([-1.5, -5.5, 1]), H([0, -6.6, -1]), H([1.5, -5.8, -4])];
  const crestTips: Pt[] = [H([-3.5, -13, 0]), H([-1, -15.5, -2]), H([2, -14.5, -4]), H([4.6, -11, -5]), H([6, -7, -5])];
  p.poly([crestBase[0]!, ...crestTips, H([4.5, -4, -3])], (x, y) => {
    const n = hash3(x, y, 4) % 6;
    return n === 0 ? T[3]! : n === 1 ? N[2]! : toneOf(FIN, -0.35, x, y);
  });
  for (const t of crestTips) p.limb(crestBase[1]![0], crestBase[1]![1], t[0], t[1], 0.55 * k, 0.25 * k, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.3 ? T[4]! : T[2]!), 0.5);
  for (const t of crestTips) p.dot(t[0], t[1], B[4]!);
  // the wide flat skull: wider than tall, jaw jutting
  p.region(hc[0] - 9 * k, hc[1] - 8 * k, hc[0] + 9 * k, hc[1] + 9 * k, (u, v) => {
    const ny = (v - hc[1]) / (7 * k);
    const half = 7.6 * k * (ny < 0 ? Math.sqrt(Math.max(0, 1 - ny * ny * 0.97)) : 1 + ny * 0.06 - ny * ny * 0.35);
    return ny >= -1 && ny <= 1 && Math.abs(u - hc[0]) <= half;
  }, (x, y, u, v) => {
    const nx = (u - hc[0]) / (7.4 * k);
    const ny = (v - hc[1]) / (7 * k);
    const nz = Math.sqrt(Math.max(0, 1 - nx * nx * 0.85 - Math.max(0, -ny) * ny * -0.6));
    return sk(nx, ny * 0.8, nz, 0, x, y);
  });
  // the mouth: a lipless gash across the face, needle teeth, the lower jaw jutting forward
  const open = 0.6 + J.jawOpen * 2.6;
  if (!c.jaw) {
    const m0 = H([-6.4, 3.2, 3]);
    const m1 = H([6.4, 3.2, 3]);
    const mc = H([0, 3.6 + open * 0.45, 5]);
    p.poly([m0, [mc[0], mc[1] - open * 0.6 * k], m1, [mc[0], mc[1] + open * 0.75 * k]], () => S[0]!);
    // throat glow-less red inside
    p.blob(mc[0], mc[1] + open * 0.2 * k, 2.4 * k, Math.max(0.4, open * 0.35) * k, () => BL[2]!);
    // needle teeth, upper and lower rows
    const nT = Math.max(6, Math.round(9 * k * Math.min(1, p.s)));
    for (let i = 0; i < nT; i++) {
      const t = i / (nT - 1);
      const x = lerp(m0[0], m1[0], t);
      const yU = lerp(m0[1], m1[1], t) - Math.sin(t * Math.PI) * open * 0.6 * k;
      const yL = lerp(m0[1], m1[1], t) + Math.sin(t * Math.PI) * open * 0.75 * k;
      const L = (1.1 + (i % 2) * 0.6) * k;
      p.line(x, yU, x + (t - 0.5) * 0.4, yU + L, i % 2 ? B[5]! : B[4]!);
      p.line(x + 0.3, yL, x + 0.3 + (t - 0.5) * 0.4, yL - L, i % 2 ? B[4]! : B[3]!);
    }
    // lower jaw rim (lit)
    p.polyline([m0, [mc[0], mc[1] + open * 0.75 * k + 0.6 * k], m1], T[4]!);
  }
  // bulging eyes set wide on the sides: sick-gold iris, wet black pupil, glint
  for (const s of [0, 1] as const) {
    const e = H([SX[s] * 5.6, -1.6, 3.2]);
    const r = 2.1 * k;
    if (c.eye[s] === 'ok') {
      p.blob(e[0], e[1], r * 1.15, r * 1.15, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.2 ? T[3]! : N[1]!));
      p.blob(e[0], e[1], r, r, (nx, ny, nz) => {
        const v = lightOf(nx, ny, nz);
        const d = nx * nx + ny * ny;
        if (d < 0.22) return S[0]!;
        return v > 0.5 ? K[6]! : v > 0 ? K[5]! : K[3]!;
      });
      p.glow(() => p.dot(e[0] - r * 0.35, e[1] - r * 0.4, B[7]!));
    }
  }
  // nostril slits, a scar, barnacles on the skull
  const no = H([0, -0.2, 6.2]);
  p.line(no[0] - 1.2 * k, no[1], no[0] - 0.5 * k, no[1] + 0.8 * k, N[0]!);
  p.line(no[0] + 1.2 * k, no[1], no[0] + 0.5 * k, no[1] + 0.8 * k, N[0]!);
  if (p.detail >= 1) {
    const b = H([3.8, -5.2, 2]);
    barnacles(p, b[0], b[1], 1.8 * k, 4, 5);
    const sc = H([-3, -4, 4]);
    p.line(sc[0], sc[1], sc[0] + 2.2 * k, sc[1] + 3 * k, B[2]!);
  }
  // water running from the jaw
  waterDrip(p, H([-4, 4.5, 4])[0], H([-4, 4.5, 4])[1], c.frame, 2, 14);
}

/** The trident: upright at rest, levelled across the chest to block, driven at the camera in a thrust. */
function weapon(p: Painter, J: Joints, c: Ctx): void {
  const w = J.wrist[0];
  const o = J.wrist[1];
  const twoHands = c.armOk(1) && (c.pose === 'attack' || c.pose === 'block');
  let dir: V3;
  let grip: V3 = w;
  if (twoHands) {
    // the off hand leads: the tip lies beyond it
    dir = norm3(c.pose === 'block' ? sub3(w, o) : sub3(o, w));
    grip = c.pose === 'block' ? w : o;
  } else if (c.pose === 'attack') dir = norm3(sub3(w, J.shoulder[0]));
  else dir = norm3([0.12, -1, 0.15]);
  const fw = grip;
  const tip = add3(fw, [dir[0] * 34, dir[1] * 34, dir[2] * 34]);
  const butt = add3(w, [dir[0] * -24, dir[1] * -24, dir[2] * -24]);
  const a = c.P(butt);
  const b = c.P(add3(fw, [dir[0] * 27, dir[1] * 27, dir[2] * 27]));
  // haft: wood, split and bound with tarred cord
  p.limb(a[0], a[1], b[0], b[1], c.R(0.9, butt), c.R(0.8, tip), (nx, ny, nz, t, x, y) => {
    const band = (t > 0.62 && t < 0.68) || (t > 0.92 && t < 0.97);
    return band ? (lightOf(nx, ny, nz) > 0.2 ? S[4]! : S[1]!) : toneOf(WOOD, lightOf(nx, ny, nz) * 1.1 + (hash3(Math.floor(t * 60), 1, 2) % 4 === 0 ? -0.4 : 0), x, y);
  });
  // iron head: crossbar and three barbed tines
  const head = add3(fw, [dir[0] * 27, dir[1] * 27, dir[2] * 27]);
  const side = Math.hypot(dir[0], dir[1]) < 0.35 ? ([1, 0, 0] as V3) : norm3([dir[1], -dir[0], 0]);
  const hk = c.proj.k(head[2]);
  const P2 = (v: V3) => c.P(v);
  const bar0 = P2(add3(head, [side[0] * -5, side[1] * -5, 0]));
  const bar1 = P2(add3(head, [side[0] * 5, side[1] * 5, 0]));
  p.limb(bar0[0], bar0[1], bar1[0], bar1[1], 0.8 * hk, 0.8 * hk, (nx, ny, nz, _t, x, y) => toneOf(IRON, lightOf(nx, ny, nz), x, y));
  for (const off of [-4.6, 0, 4.6]) {
    const base = add3(head, [side[0] * off, side[1] * off, 0]);
    const end = add3(base, [dir[0] * (off === 0 ? 11 : 9), dir[1] * (off === 0 ? 11 : 9), dir[2] * (off === 0 ? 11 : 9)]);
    const pa = P2(base);
    const pb = P2(end);
    const kk = c.proj.k(end[2]);
    p.limb(pa[0], pa[1], pb[0], pb[1], 0.7 * hk, 0.25 * kk, (nx, ny, nz, _t, x, y) => {
      const v = lightOf(nx, ny, nz);
      if (hash3(x, y, 9) % 5 === 0) return v > 0 ? R[4]! : R[2]!; // rust
      return toneOf(IRON, v, x, y);
    });
    // barb
    const bb = P2(add3(base, [dir[0] * 6 + side[0] * Math.sign(off || 1) * -1.6, dir[1] * 6 + side[1] * Math.sign(off || 1) * -1.6, dir[2] * 6]));
    const ba = P2(add3(base, [dir[0] * 8, dir[1] * 8, dir[2] * 8]));
    p.line(ba[0], ba[1], bb[0], bb[1], ST[4]!);
    p.dot(pb[0], pb[1], ST[7]!);
  }
  // thrust smear: speed streaks trailing the tines on the strike frames
  if (c.pose === 'attack' && (c.frame === 4 || c.frame === 5)) {
    for (const off of [-4.6, 0, 4.6]) {
      const end = P2(add3(head, [side[0] * off + dir[0] * 10, side[1] * off + dir[1] * 10, dir[2] * 10]));
      const back = P2(add3(head, [side[0] * off - dir[0] * 16, side[1] * off - dir[1] * 16, -dir[2] * 16]));
      p.line(back[0], back[1], end[0], end[1], off === 0 ? B[7]! : ST[7]!);
    }
  }
  // a rag of something torn off its last victim hangs from the crossbar
  if (p.detail >= 2) chainLinks(p, bar0, [bar0[0] - 0.5, bar0[1] + 4], 0.2, 0.9);
}

function anchors(J: Joints, c: Ctx) {
  const H = (l: V3) => c.P(hpt(J, l));
  const k = c.proj.k(J.head[2]);
  const nk = c.P(J.neck);
  const pel = c.P(J.pelvis);
  const s0 = c.P(J.shoulder[0]);
  const s1 = c.P(J.shoulder[1]);
  return {
    eyes: [H([-5.6, -1.6, 3.2]), H([5.6, -1.6, 3.2])] as [Pt, Pt],
    eyeR: 1.9 * k,
    jaw: H([0, 3.2, 5]),
    jawW: 5.6 * k,
    neck: [nk[0], nk[1] - 0.5] as Pt,
    neckR: 4.2,
    belly: [pel[0], lerp(nk[1], pel[1], 0.72)] as Pt,
    bellyW: 6,
    cuts: [
      [lerp(s0[0], s1[0], 0.35), lerp(nk[1], pel[1], 0.3), 7],
      [lerp(s0[0], s1[0], 0.7), lerp(nk[1], pel[1], 0.55), 6],
      [s1[0] + 1, s1[1] + 8, 5],
      [pel[0] - 3, pel[1] + 10, 6],
      [lerp(s0[0], s1[0], 0.5), lerp(nk[1], pel[1], 0.12), 5],
      [s0[0] - 1, s0[1] + 12, 5],
    ] as const,
    box: [-34, -105, 34, 2] as const,
  };
}

export const FISHMAN: HumanoidDef & { height: number; box: readonly [number, number, number, number] } = {
  id: 'fishman',
  height: 0.9,
  box: [-70, -118, 78, 8],
  build: BUILD,
  blood: 'fresh',
  style: 'thrust',
  weaponSide: 0,
  twoHanded: true,
  idleOut: true,
  weaponLen: 34,
  armR: 3.4,
  legR: 4.2,
  leg,
  torso,
  arm,
  head,
  weapon,
  anchors,
  dropped(p, _J, c) {
    // the trident lies across the floor
    const k = c.proj.k(0);
    p.limb(-50, -2, 18, -3.5, 0.9 * k, 0.8 * k, (nx, ny, nz, _t, x, y) => toneOf(WOOD, lightOf(nx, ny, nz), x, y));
    for (const o of [-2.5, 0, 2.5]) p.limb(18, -3.5 + o, 28, -3.8 + o * 1.4, 0.6 * k, 0.25 * k, (nx, ny, nz, _t, x, y) => toneOf(IRON, lightOf(nx, ny, nz), x, y));
    p.limb(18, -6.5, 18, -0.5, 0.7 * k, 0.7 * k, (nx, ny, nz, _t, x, y) => toneOf(IRON, lightOf(nx, ny, nz), x, y));
  },
};

