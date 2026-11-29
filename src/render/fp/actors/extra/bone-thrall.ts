// summoned_bone_thrall — the skeleton the bone_thrall spell raises to fight at the hero's side (GDD §6). It
// stands IN FRONT of the hero (it takes rank 1 of the hero's side), so the first-person view sees it from
// BEHIND: the back of the skull branded with a violet binding sigil (emissive), the spine's knobbed column, the
// shoulder blades, the ribs curving round from the back, the sacrum and the hip wings, the backs of the knees
// and the heels; a strip of grave-shroud knotted at the waist; violet spell-light binding its wrists and
// leaking from its eye sockets at the sides of the skull. It swings a notched, rusted sword AWAY from the camera
// at the enemies (the blade shrinks into the room). `form: 'front'` draws it facing the camera (catalog).
// Undead: dry bone, clotted ichor. 1 u = 1/100 world unit; 0.85 tall.

import { hash3 } from '../../../pixel/prng';
import { add3, B, lerp, lightOf, norm3, R, rot3, S, ST, sub3, toneOf, V, type Mat, type Painter, type Pt, type V3 } from '../abbey/kit';
import { SX, type Build, type Joints, type Side } from '../abbey/rig';
import type { Ctx, HumanoidDef } from '../abbey/humanoid';
import { stain } from '../abbey/gore';

const BUILD: Build = { H: 85, head: 11.5, sw: 9.6, hw: 5.2, upper: 15, fore: 13.5, thigh: 21, shin: 20.5, stoop: 0.13, neckFwd: 2.5, crouch: 2.5 };
const BONE: Mat = { ramp: 'bone', base: 3, shadow: 2, light: 2, spec: true };
const SHROUD: Mat = { ramp: 'stone', base: 4, shadow: 2, light: 2, soft: true };
const IRON: Mat = { ramp: 'steel', base: 3, shadow: 2, light: 2, spec: true };

function hpt(J: Joints, l: V3): V3 {
  const [hp, hr, hy] = J.headRot;
  return add3(J.head, rot3(l, hp, hr, hy));
}

const boneShade = (dark = 0) => (nx: number, ny: number, nz: number, _t: number, x: number, y: number): number => {
  const v = lightOf(nx, ny, nz) - dark;
  if (hash3(x, y, 3) % 17 === 0 && v < 0.5) return B[1]!; // pits and grave dirt
  return toneOf(BONE, v * 1.1, x, y);
};

/** Violet spell-light binding (emissive): a few bright motes wound round a point. */
function binding(p: Painter, x: number, y: number, r: number, frame: number, seed = 0): void {
  p.glow(() => {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + frame * 0.7 + seed;
      p.dot(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.45, i % 3 === 0 ? V[6]! : V[5]!);
    }
  });
}

function leg(p: Painter, J: Joints, s: Side, c: Ctx, cut?: V3): void {
  const hip = c.P(J.hip[s]);
  const knee = c.P(J.knee[s]);
  const ankle = c.P(J.ankle[s]);
  const toe = c.P(J.toe[s]);
  const sh = boneShade();
  if (cut) {
    const e = c.P(cut);
    p.limb(hip[0], hip[1], e[0], e[1], c.R(1.6, J.hip[s]), c.R(1.4, cut), sh);
    return;
  }
  p.limb(hip[0], hip[1], knee[0], knee[1], c.R(1.7, J.hip[s]), c.R(1.4, J.knee[s]), sh);
  // condyles at the knee, then tibia and fibula side by side
  p.blob(knee[0], knee[1], c.R(2.2, J.knee[s]), c.R(1.7, J.knee[s]), (nx, ny, nz, x, y) => sh(nx, ny, nz, 0, x, y));
  const off = c.R(1.1, J.knee[s]);
  p.limb(knee[0] - off, knee[1] + 1, ankle[0] - off * 0.6, ankle[1], c.R(1.2, J.knee[s]), c.R(0.9, J.ankle[s]), sh);
  p.limb(knee[0] + off, knee[1] + 1.5, ankle[0] + off * 0.6, ankle[1], c.R(0.7, J.knee[s]), c.R(0.6, J.ankle[s]), boneShade(0.3));
  // heel and the toe bones fanning away
  const fy = Math.min(toe[1], -0.8);
  p.blob(ankle[0], ankle[1] + 1.2, c.R(1.6, J.ankle[s]), c.R(1.3, J.ankle[s]), (nx, ny, nz, x, y) => sh(nx, ny, nz, 0, x, y));
  if (p.detail >= 1) for (let i = -1; i <= 1; i++) p.limb(ankle[0], ankle[1] + 1.5, toe[0] + i * c.R(1.2, J.toe[s]), fy, c.R(0.5, J.toe[s]), c.R(0.35, J.toe[s]), boneShade(0.4));
}

function torso(p: Painter, J: Joints, c: Ctx): void {
  const s0 = c.P(J.shoulder[0]);
  const s1 = c.P(J.shoulder[1]);
  const nk = c.P(J.neck);
  const pel = c.P(J.pelvis);
  const sh = boneShade();
  const front = !c.rear;
  // pelvis: hip wings and the sacrum
  for (const sx of [-1, 1]) {
    p.blob(pel[0] + sx * 5, pel[1] - 2, 4.4, 3.6, (nx, ny, nz, x, y) => sh(nx, ny, nz, 0, x, y));
    p.blob(pel[0] + sx * 5.5, pel[1] - 1.5, 1.6, 1.2, () => (front ? S[1]! : B[1]!));
  }
  p.poly([[pel[0] - 2.6, pel[1] - 5], [pel[0] + 2.6, pel[1] - 5], [pel[0] + 1.2, pel[1] + 3], [pel[0] - 1.2, pel[1] + 3]], (x, y) => toneOf(BONE, (hash3(x, y, 1) % 3) * 0.25 - 0.1, x, y));
  // ribs curving round from the spine
  const top = lerp(nk[1], pel[1], 0.12);
  const bot = lerp(nk[1], pel[1], 0.62);
  const cx = (s0[0] + s1[0]) / 2;
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const y = lerp(top, bot, t);
    const w = lerp(7.5, 8.6, Math.sin(t * Math.PI * 0.8));
    for (const sx of [-1, 1]) {
      const pts: Pt[] = [[cx + sx * 0.8, y], [cx + sx * w * 0.6, y - (front ? 0.8 : -0.5)], [cx + sx * w, y + 2.2], [cx + sx * w * 0.85, y + 4]];
      p.chain(pts, 0.75, 0.55, boneShade(i % 2 ? 0.1 : 0));
    }
  }
  if (front) {
    p.limb(cx, top - 1, cx, lerp(top, bot, 0.7), 1.2, 0.9, sh); // sternum
  } else {
    // shoulder blades over the ribs
    for (const s of [0, 1] as const) {
      const shp = s === 0 ? s0 : s1;
      const ix = lerp(shp[0], cx, 0.45);
      p.poly([[shp[0] - (ix - shp[0]) * 0.1, shp[1] + 1.5], [ix, shp[1] + 2.5], [lerp(ix, shp[0], 0.3), shp[1] + 11]], (x, y) => toneOf(BONE, (shp[0] < cx ? 0.4 : -0.2) + (hash3(x, y, 9) % 4 === 0 ? -0.5 : 0), x, y));
      p.line(shp[0], shp[1] + 2, ix, shp[1] + 3, B[5]!);
    }
  }
  // the spine: knobbed vertebrae from the sacrum to the skull, the spell's light running down it
  const n = 11;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = lerp(pel[0], nk[0], t);
    const y = lerp(pel[1] - 4, nk[1], t);
    p.blob(x, y, 1.6 - t * 0.4, 1.05, (nx, ny, nz, px, py) => sh(nx, ny, nz, 0, px, py));
    if (!front && p.detail >= 1) p.dot(x, y - 0.3, B[6]!);
  }
  if (!front) binding(p, nk[0], lerp(nk[1], pel[1], 0.45), 2.2, c.frame, 2);
  // a tattered grave-shroud belt sagging over the hip wings, knotted at the side, a strip hanging; a scabbard
  const wy = pel[1] - 4.2;
  const sway = Math.sin(c.phase * Math.PI * 2) * 1.2;
  const belt: Pt[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    belt.push([pel[0] - 9 + t * 18, wy + Math.sin(t * Math.PI) * 2.2 - Math.abs(t - 0.5) * 1.5]);
  }
  p.chain(belt, 1.05, 1.05, (nx, ny, nz, t, x, y) => (Math.sin(t * 40) > 0.75 ? S[2]! : toneOf(SHROUD, lightOf(nx, ny, nz), x, y)));
  const kx = pel[0] + 6.5;
  p.blob(kx, wy + 1.4, 1.5, 1.2, (nx, ny, nz, x, y) => toneOf(SHROUD, lightOf(nx, ny, nz), x, y));
  p.polyU([[kx - 1, wy + 2], [kx + 1.5, wy + 2], [kx + 1.2 + sway, wy + 13], [kx + 0.2 + sway, wy + 10.5], [kx - 0.8 + sway, wy + 14]], (x, y, u) => toneOf(SHROUD, Math.sin(u * 1.6) * 0.5 - 0.2, x, y));
  if (p.detail >= 1) p.dot(kx + 0.5 + sway, wy + 8, S[1]!); // a moth-hole
  stain(p, [[kx, wy + 3], [kx + 0.4 + sway, wy + 9]], 0.5, 'undead', 4);
  // an empty scabbard hanging off the hip on the weapon side, slanted
  const sx0 = pel[0] - 8;
  p.limb(sx0, wy + 1, sx0 - 4, wy + 19, 1.1, 0.8, (nx, ny, nz, t, x, y) => (t > 0.93 ? toneOf(IRON, lightOf(nx, ny, nz), x, y) : toneOf({ ramp: 'rust', base: 1, shadow: 1, light: 1 }, lightOf(nx, ny, nz), x, y)));
}

function arm(p: Painter, J: Joints, s: Side, c: Ctx, cut?: V3): void {
  const sh = c.P(J.shoulder[s]);
  const el = c.P(J.elbow[s]);
  const wr = c.P(J.wrist[s]);
  const bs = boneShade();
  p.blob(sh[0], sh[1] + 0.6, c.R(2.3, J.shoulder[s]), c.R(2, J.shoulder[s]), (nx, ny, nz, x, y) => bs(nx, ny, nz, 0, x, y));
  if (cut) {
    const e = c.P(cut);
    p.limb(sh[0], sh[1], e[0], e[1], c.R(1.4, J.shoulder[s]), c.R(1.2, cut), bs);
    return;
  }
  p.limb(sh[0], sh[1], el[0], el[1], c.R(1.4, J.shoulder[s]), c.R(1.15, J.elbow[s]), bs);
  p.blob(el[0], el[1], c.R(1.5, J.elbow[s]), c.R(1.3, J.elbow[s]), (nx, ny, nz, x, y) => bs(nx, ny, nz, 0, x, y));
  const o = c.R(0.7, J.elbow[s]);
  p.limb(el[0] - o, el[1], wr[0] - o * 0.5, wr[1], c.R(0.8, J.elbow[s]), c.R(0.7, J.wrist[s]), bs);
  p.limb(el[0] + o, el[1], wr[0] + o * 0.5, wr[1], c.R(0.6, J.elbow[s]), c.R(0.6, J.wrist[s]), boneShade(0.3));
  // hand bones
  const dir = norm3(sub3(J.wrist[s], J.elbow[s]));
  const hand = add3(J.wrist[s], [dir[0] * 2, dir[1] * 2, dir[2] * 2]);
  const hp = c.P(hand);
  p.blob(hp[0], hp[1], c.R(1.4, hand), c.R(1.6, hand), (nx, ny, nz, x, y) => bs(nx, ny, nz, 0, x, y));
  const grip = s === 0 && c.armOk(0);
  if (!grip && p.detail >= 1) {
    const d2 = c.P(add3(hand, [dir[0] * 4, dir[1] * 4, dir[2] * 4]));
    for (let i = 0; i < 4; i++) p.line(hp[0] + (i - 1.5) * 0.7, hp[1] + 0.8, d2[0] + (i - 1.5) * 1.1, d2[1], i % 2 ? B[4]! : B[5]!);
  }
  binding(p, wr[0], wr[1], c.R(2.2, J.wrist[s]), c.frame, s * 3);
  if (c.armMangled(s)) stain(p, [[el[0], el[1]], [wr[0], wr[1]]], 0.8, 'undead', 5 + s);
}

function head(p: Painter, J: Joints, c: Ctx): void {
  const H = (l: V3) => c.P(hpt(J, l));
  const k = c.proj.k(J.head[2]);
  const hc = H([0, -1, 0]);
  const bs = boneShade();
  // cranium
  p.blob(hc[0], hc[1], 4.6 * k, 5.2 * k, (nx, ny, nz, x, y) => bs(nx, ny, nz, 0, x, y));
  if (c.rear) {
    // occipital ridge, the jaw angles at the sides, a crack, the binding sigil branded into the bone (emissive)
    p.polyline([[hc[0] - 3.4 * k, hc[1] + 2.4 * k], [hc[0], hc[1] + 3.4 * k], [hc[0] + 3.4 * k, hc[1] + 2.4 * k]], B[2]!);
    for (const sx of [-1, 1]) {
      const j = H([sx * 3.6, 3.6, 1.5]);
      p.limb(j[0], j[1] - 1.5 * k, j[0] - sx * 0.6 * k, j[1] + 1.4 * k, 0.8 * k, 0.6 * k, bs);
      // violet light leaking round the sockets at the sides
      p.glow(() => p.dot(hc[0] + sx * 4.6 * k, hc[1] + 0.6 * k, V[5]!));
    }
    if (p.detail >= 1) p.polyline([[hc[0] + 1.5 * k, hc[1] - 4.8 * k], [hc[0] + 0.6 * k, hc[1] - 2.5 * k], [hc[0] + 1.6 * k, hc[1] - 1]], B[1]!);
    p.glow(() => {
      const g = H([0, -0.5, -4.6]);
      const r = 1.6 * k;
      p.line(g[0] - r, g[1], g[0] + r, g[1], V[5]!);
      p.line(g[0], g[1] - r, g[0], g[1] + r * 1.4, V[5]!);
      p.dot(g[0], g[1], V[6]!);
      p.dot(g[0] - r, g[1] - r * 0.6, V[4]!);
      p.dot(g[0] + r, g[1] - r * 0.6, V[4]!);
    });
  } else {
    for (const s of [0, 1] as const) {
      const e = H([SX[s] * 1.8, -0.4, 4]);
      p.blob(e[0], e[1], 1.3 * k, 1.4 * k, () => S[0]!);
      if (c.eye[s] === 'ok') p.glow(() => p.dot(e[0], e[1], V[6]!));
    }
    const nose = H([0, 1.4, 4.4]);
    p.poly([[nose[0] - 0.7 * k, nose[1] + 0.9 * k], [nose[0], nose[1] - 0.8 * k], [nose[0] + 0.7 * k, nose[1] + 0.9 * k]], S[0]!);
    if (!c.jaw) {
      const m = H([0, 3.6, 3.6]);
      for (let i = -2; i <= 2; i++) p.limb(m[0] + i * 0.75 * k, m[1] - 0.6 * k, m[0] + i * 0.75 * k, m[1] + 0.7 * k, 0.32 * k, 0.3 * k, () => B[5]!, 0.5);
      p.line(m[0] - 2 * k, m[1], m[0] + 2 * k, m[1], S[0]!);
    }
  }
}

function weapon(p: Painter, J: Joints, c: Ctx): void {
  const w = J.wrist[0];
  const dir = c.pose === 'attack' ? norm3(sub3(J.weaponTip, w)) : norm3([0.25, 1, 0.15]);
  const tip = add3(w, [dir[0] * 26, dir[1] * 26, dir[2] * 26]);
  const a = c.P(add3(w, [dir[0] * -3, dir[1] * -3, dir[2] * -3]));
  const g = c.P(add3(w, [dir[0] * 2, dir[1] * 2, dir[2] * 2]));
  const b = c.P(tip);
  const k = c.proj.k(c.rear ? -w[2] : w[2]);
  // grip, crossguard, a notched rusted blade
  p.limb(a[0], a[1], g[0], g[1], 0.7 * k, 0.7 * k, (nx, ny, nz, _t, x, y) => toneOf({ ramp: 'rust', base: 1, shadow: 1, light: 1 }, lightOf(nx, ny, nz), x, y));
  const side: Pt = [-(b[1] - g[1]), b[0] - g[0]];
  const sl = Math.hypot(side[0], side[1]) || 1;
  const sx = (side[0] / sl) * 3 * k;
  const sy = (side[1] / sl) * 3 * k;
  p.limb(g[0] - sx, g[1] - sy, g[0] + sx, g[1] + sy, 0.6 * k, 0.6 * k, (nx, ny, nz, _t, x, y) => toneOf(IRON, lightOf(nx, ny, nz) - 0.2, x, y));
  p.limb(g[0], g[1], b[0], b[1], 1 * k, 0.3 * k, (nx, ny, nz, t, x, y) => {
    if (hash3(x, y, 4) % 5 === 0) return R[3]!;
    if (Math.abs(t - 0.4) < 0.03 || Math.abs(t - 0.7) < 0.02) return S[1]!; // notches
    return nx < -0.3 ? ST[6]! : toneOf(IRON, lightOf(nx, ny, nz), x, y);
  });
}

function anchors(J: Joints, c: Ctx) {
  const H = (l: V3) => c.P(hpt(J, l));
  const k = c.proj.k(J.head[2]);
  const nk = c.P(J.neck);
  const pel = c.P(J.pelvis);
  const s0 = c.P(J.shoulder[0]);
  const s1 = c.P(J.shoulder[1]);
  return {
    eyes: [H([-1.8, -0.4, 4]), H([1.8, -0.4, 4])] as [Pt, Pt],
    eyeR: 1.2 * k,
    jaw: H([0, 3.4, 3.6]),
    jawW: 2.6 * k,
    neck: [nk[0], nk[1]] as Pt,
    neckR: 2.2,
    belly: [pel[0], lerp(nk[1], pel[1], 0.8)] as Pt,
    bellyW: 4,
    cuts: [
      [lerp(s0[0], s1[0], 0.3), lerp(nk[1], pel[1], 0.3), 4],
      [lerp(s0[0], s1[0], 0.7), lerp(nk[1], pel[1], 0.5), 4],
      [s0[0], s0[1] + 8, 3],
      [pel[0] + 3, pel[1] + 6, 4],
    ] as const,
    box: [-25, -95, 25, 2] as const,
  };
}

export const BONE_THRALL: HumanoidDef & { height: number; box: readonly [number, number, number, number] } = {
  id: 'summoned_bone_thrall',
  height: 0.85,
  box: [-62, -112, 66, 8],
  build: BUILD,
  blood: 'undead',
  style: 'overhead',
  weaponSide: 0,
  weaponLen: 26,
  rear: true,
  armR: 1.4,
  legR: 1.6,
  leg,
  torso,
  arm,
  head,
  weapon,
  anchors,
  dropped(p, _J, c) {
    const k = c.proj.k(0);
    p.limb(-40, -2, -14, -3, 1 * k, 0.3 * k, (nx, ny, nz, _t, x, y) => toneOf(IRON, lightOf(nx, ny, nz), x, y));
  },
};


