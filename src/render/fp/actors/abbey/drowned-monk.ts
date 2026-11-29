// drowned_monk — first-person front view: a brother of the drowned abbey who walked into the flood and came back.
// A bloated slate-blue corpse in a waterlogged, near-black habit with a pointed cowl (its silhouette), barnacles
// and mussels crusting the shoulders, kelp hanging from the hood and sleeves, a knotted rope cincture, an iron
// anchor pendant, bare swollen feet, a salt tide-line on the hem. Milky drowned eyes with a faint ghost-teal
// pinpoint glow in the shadow of the hood, mouth hanging open. It swings a cracked bronze bell on a chain, green
// with verdigris, as a flail: wound up behind the cowl, brought down at the camera. It bleeds brine (dark
// clotted blood thinned with black water). Design units: 1 u = 1/100 world unit; crown 0.86 (hood point 0.9).

import { fbm2, hash3 } from '../../../pixel/prng';
import { add3, B, deepen, G, lerp, lightOf, N, norm3, R, rot3, S, ST, sub3, T, toneOf, V, type Mat, type Painter, type Pt, type V3 } from './kit';
import { barnacles, chainLinks, DROWNED, drape, HABIT, kelp, mussel, saltLine, skinBlob, skinShade, sleeve, waterDrip } from './cloth';
import { SX, type Build, type Joints, type Side } from './rig';
import type { Ctx, HumanoidDef } from './humanoid';
import { mangle, stain } from './gore';

const BUILD: Build = { H: 86, head: 11.8, sw: 9.4, hw: 5.2, upper: 15, fore: 13.5, thigh: 21, shin: 20.5, stoop: 0.07, neckFwd: 2.2 };
const SCAPULAR: Mat = { ramp: 'night', base: 1, shadow: 1, light: 1, soft: true };
const ROPE: Mat = { ramp: 'rust', base: 2, shadow: 1, light: 2 };
const BRONZE: Mat = { ramp: 'rust', base: 3, shadow: 2, light: 2, spec: true };
const IRON: Mat = { ramp: 'steel', base: 2, shadow: 1, light: 2, spec: true };

/** Head-local point → figure space. */
function hpt(J: Joints, l: V3): V3 {
  const [hp, hr, hy] = J.headRot;
  return add3(J.head, rot3(l, hp, hr, hy));
}

function wear(u: number, v: number): number {
  // grime and algae collect low; salt patches
  const n = fbm2(u * 0.09, v * 0.07, 7);
  return (n - 0.5) * 0.35 + (v > -25 ? -0.08 : 0);
}

function leg(p: Painter, J: Joints, s: Side, c: Ctx, cut?: V3): void {
  const hip = c.P(J.hip[s]);
  const knee = c.P(J.knee[s]);
  const ankle = c.P(J.ankle[s]);
  const toe = c.P(J.toe[s]);
  const sh = skinShade(p, DROWNED, s * 7);
  if (cut) {
    const e = c.P(cut);
    p.limb(hip[0], hip[1], e[0], e[1], c.R(4.2, J.hip[s]), c.R(4, cut), sh);
    return;
  }
  // only the shin and the foot show below the habit; a mangled leg is twisted, blackened and torn
  p.limb(knee[0], knee[1], ankle[0], ankle[1], c.R(3.1, J.knee[s]), c.R(2.3, J.ankle[s]), sh);
  // bloated foot, toes splayed, black nails
  const fx = toe[0];
  const fy = Math.min(toe[1], -0.8);
  p.limb(ankle[0], ankle[1] + 0.5, fx, fy - 0.4, c.R(2.4, J.ankle[s]), c.R(2.1, J.toe[s]), sh);
  if (p.detail >= 1) {
    for (let i = -1; i <= 1; i++) {
      const tx = fx + i * c.R(1.3, J.toe[s]) + SX[s] * 0.6;
      p.limb(tx, fy - 0.3, tx + SX[s] * 0.3, fy + 0.6, c.R(0.75, J.toe[s]), c.R(0.6, J.toe[s]), sh);
      p.dot(tx + SX[s] * 0.3, fy + 0.6, S[1]!);
    }
  }
  if (c.legMangled(s)) mangle(p, knee, ankle, c.R(2.8, J.knee[s]), 'brine', c.frame, 3 + s);
}

/** The habit below the cincture: falls from the waist to a tattered, salt-crusted hem that follows the legs. */
function skirt(p: Painter, J: Joints, c: Ctx): void {
  const pel = c.P(J.pelvis);
  const crawl = J.posture === 'crawl';
  const kneel = J.posture === 'kneelL' || J.posture === 'kneelR';
  const wW = 10.5;
  const waistY = pel[1] - 3;
  const hemFor = (s: Side): Pt => {
    const an = c.P(J.ankle[s]);
    const kn = c.P(J.knee[s]);
    let y = Math.max(an[1], kn[1]) - 5;
    if (kneel) y = Math.max(kn[1] + 2, -1);
    if (crawl) y = Math.min(-0.5, pel[1] + 8);
    let x = an[0] + SX[s] * 7.5;
    if (!c.hasLeg(s)) y = lerp(pel[1], kn[1], 0.42) + 3; // torn short over the stump
    if (crawl) x = pel[0] + SX[s] * 14;
    return [x, Math.min(y, -0.5)];
  };
  const hl = hemFor(0);
  const hr = hemFor(1);
  const pts: Pt[] = [[pel[0] - wW, waistY], [pel[0] + wW, waistY], [hr[0], hr[1] - 2]];
  // ragged hem, right → left
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = lerp(hr[0], hl[0], t);
    const base = lerp(hr[1], hl[1], t);
    const rag = (hash3(i, 3, 11) % 4) * 0.7 + Math.sin(t * 17) * 0.6;
    const between = Math.sin(t * Math.PI) * (kneel || crawl ? 0 : 1.5);
    pts.push([x, base + rag - between]);
  }
  pts.push([hl[0], hl[1] - 2]);
  const bottom = Math.max(hl[1], hr[1]);
  drape(p, pts, pel[0], 13, HABIT, { folds: 6, pull: [pel[0] - 3.5, waistY + 1], seed: 3, top: waistY, bottom, sheen: true, wear });
  // the scapular continues down the front
  const sw = 3.6;
  const scap: Pt[] = [[pel[0] - sw, waistY], [pel[0] + sw, waistY], [lerp(hr[0], hl[0], 0.42) + sw * 1.15, bottom - 3], [lerp(hr[0], hl[0], 0.58) - sw * 1.15, bottom - 3]];
  drape(p, scap, pel[0], 6, SCAPULAR, { folds: 2, seed: 9, top: waistY, bottom, wear });
  if (p.detail >= 1) {
    saltLine(p, Math.min(hl[0], hr[0]), Math.max(hl[0], hr[0]), bottom - 4, 1.3, 5);
    // algae creeping up the hem
    p.tint(Math.min(hl[0], hr[0]) - 1, bottom - 9, Math.max(hl[0], hr[0]) + 1, bottom + 2, (u, v) => fbm2(u * 0.15, v * 0.3, 77) > 0.58 + (v - bottom) * -0.03, (_cc, x, y) => toneOf({ ramp: 'teal', base: 2, shadow: 1, light: 1 }, (hash3(x, y, 2) % 3) * 0.3 - 0.2, x, y));
  }
  // water dripping from the hem
  if (!crawl) for (let i = 0; i < 4; i++) waterDrip(p, lerp(hl[0], hr[0], 0.15 + i * 0.23), bottom + 1, c.frame + i * 3, i, Math.max(2, -bottom));
}

function torso(p: Painter, J: Joints, c: Ctx): void {
  const s0 = c.P(J.shoulder[0]);
  const s1 = c.P(J.shoulder[1]);
  const nk = c.P(J.neck);
  const pel = c.P(J.pelvis);
  const waistY = pel[1] - 3;
  const cx = (s0[0] + s1[0]) / 2;
  // sloped, drooping shoulders (the waterlogged wool drags them down)
  const pts: Pt[] = [
    [s0[0] - 1.6, s0[1] + 3.2],
    [lerp(s0[0], nk[0], 0.55), nk[1] + 0.8],
    [nk[0] - 3.5, nk[1] - 0.6],
    [nk[0] + 3.5, nk[1] - 0.6],
    [lerp(s1[0], nk[0], 0.55), nk[1] + 0.8],
    [s1[0] + 1.6, s1[1] + 3.2],
    [s1[0] + 1.2, lerp(s1[1], waistY, 0.5)],
    [pel[0] + 10.5, waistY + 1],
    [pel[0] - 10.5, waistY + 1],
    [s0[0] - 1.2, lerp(s0[1], waistY, 0.5)],
  ];
  drape(p, pts, cx, 13, HABIT, { folds: 4, seed: 1, top: nk[1], bottom: waistY, sheen: true, wear });
  // scapular down the chest
  const scap: Pt[] = [[nk[0] - 3.6, nk[1] + 1], [nk[0] + 3.6, nk[1] + 1], [pel[0] + 3.6, waistY + 1], [pel[0] - 3.6, waistY + 1]];
  drape(p, scap, (nk[0] + pel[0]) / 2, 6, SCAPULAR, { folds: 1, seed: 4, top: nk[1], bottom: waistY, wear });
  // the chest swells under the wet wool: a soft shadow under the pecs
  if (p.detail >= 1) {
    p.shadowBlob(cx, lerp(nk[1], waistY, 0.62), 9, 2.2, 1);
    // a tear in the habit showing bloated skin
    const tx = cx + 6;
    const ty = lerp(nk[1], waistY, 0.45);
    p.blob(tx, ty, 1.8, 2.8, (nx, ny, nz, x, y) => skinShade(p, DROWNED, 3)(nx, ny, nz, 0, x, y));
    p.line(tx - 1.8, ty - 2.8, tx + 1.4, ty + 3, N[1]!);
  }
  // rope cincture with a knot and two knotted ends
  const ropeY = waistY + 0.5;
  p.limb(pel[0] - 10.8, ropeY, pel[0] + 10.8, ropeY + 0.6, 1.15, 1.15, (nx, ny, nz, t, x, y) => {
    const twist = Math.sin(t * 60 + ny * 3) > 0.2 ? 0.25 : -0.25;
    return toneOf(ROPE, lightOf(nx, ny, nz) + twist, x, y);
  });
  const kx = pel[0] - 3.5;
  p.blob(kx, ropeY + 0.4, 1.8, 1.6, (nx, ny, nz) => toneOf(ROPE, lightOf(nx, ny, nz)));
  const sway = Math.sin(c.phase * Math.PI * 2) * 0.8;
  for (const [ox, len] of [[-0.6, 17], [1.4, 13]] as const) {
    const end: Pt = [kx + ox + sway * (len / 17), ropeY + len];
    p.limb(kx + ox * 0.5, ropeY + 1, end[0], end[1], 0.75, 0.7, (nx, ny, nz, t, x, y) => toneOf(ROPE, lightOf(nx, ny, nz) + (Math.sin(t * 40) > 0 ? 0.2 : -0.2), x, y));
    for (let k = 1; k <= 3; k++) {
      const t = k / 3.4;
      p.blob(lerp(kx + ox * 0.5, end[0], t), lerp(ropeY + 1, end[1], t), 1.1, 0.9, (nx, ny, nz) => toneOf(ROPE, lightOf(nx, ny, nz)));
    }
    waterDrip(p, end[0], end[1] + 1, c.frame + len, len, 8);
  }
  // iron anchor pendant on a cord
  const ax = nk[0] + 0.5;
  const ay = lerp(nk[1], waistY, 0.42);
  p.line(nk[0] - 2.5, nk[1] + 1, ax, ay - 3, R[2]!);
  p.line(nk[0] + 2.5, nk[1] + 1, ax, ay - 3, R[2]!);
  p.limb(ax, ay - 3, ax, ay + 2.5, 0.55, 0.55, (nx, ny, nz) => toneOf(IRON, lightOf(nx, ny, nz)));
  p.limb(ax - 1.6, ay - 1.6, ax + 1.6, ay - 1.6, 0.4, 0.4, (nx, ny, nz) => toneOf(IRON, lightOf(nx, ny, nz)));
  p.polyline([[ax - 2.4, ay + 0.8], [ax - 1.4, ay + 2.6], [ax, ay + 3], [ax + 1.4, ay + 2.6], [ax + 2.4, ay + 0.8]], ST[3]!);
  if (p.detail >= 2) p.dot(ax - 0.4, ay - 1.8, ST[6]!);
  // barnacles and mussels crusting the shoulders and chest
  barnacles(p, s1[0] - 1, s1[1] + 3.5, 3.2, p.detail >= 2 ? 7 : 4, 12);
  barnacles(p, s0[0] + 3, s0[1] + 5, 2.2, p.detail >= 2 ? 4 : 2, 13);
  if (p.detail >= 1) {
    mussel(p, s1[0] - 4.5, s1[1] + 7, 1.6, 0.4);
    mussel(p, s0[0] + 1.5, s0[1] + 8.5, 1.3, -0.5);
  }
}

function arm(p: Painter, J: Joints, s: Side, c: Ctx, cut?: V3): void {
  const sh = c.P(J.shoulder[s]);
  const el = c.P(J.elbow[s]);
  const wr = c.P(J.wrist[s]);
  const shoulderBlob = () => {
    // deltoid under the wet wool
    p.blob(sh[0] + SX[s] * 0.2, sh[1] + 2.6, c.R(3.5, J.shoulder[s]), c.R(3.4, J.shoulder[s]), (nx, ny, nz, x, y) => toneOf(HABIT, lightOf(nx, ny - 0.3, nz + 0.4) * 1.1, x, y));
  };
  if (cut) {
    const e = c.P(cut);
    shoulderBlob();
    sleeve(p, sh, e, c.R(3.5, J.shoulder[s]), c.R(3.3, cut), HABIT, s);
    // torn sleeve edge
    if (p.detail >= 1) for (let i = 0; i < 4; i++) p.line(e[0] - 3 + i * 2, e[1] - 0.5, e[0] - 3 + i * 2 + 0.5, e[1] + 1.5 + (i % 2), N[1]!);
    return;
  }
  shoulderBlob();
  sleeve(p, sh, el, c.R(3.5, J.shoulder[s]), c.R(3.1, J.elbow[s]), HABIT, s);
  // forearm sleeve flaring to a wide bell cuff
  const dir = norm3(sub3(J.wrist[s], J.elbow[s]));
  const cuffEnd = add3(J.wrist[s], [dir[0] * -1.5, dir[1] * -1.5, dir[2] * -1.5]);
  const ce = c.P(cuffEnd);
  sleeve(p, el, ce, c.R(3.1, J.elbow[s]), c.R(4.6, cuffEnd), HABIT, s + 3);
  // the cuff's dark inside
  p.blob(ce[0], ce[1] + 0.6, c.R(3.1, cuffEnd), c.R(1.3, cuffEnd), () => N[0]!);
  // hand: bloated, pale, wrinkled, black nails
  const hand = add3(J.wrist[s], [dir[0] * 2.4, dir[1] * 2.4, dir[2] * 2.4]);
  const hp = c.P(hand);
  const hr = c.R(2.5, hand);
  const fist = s === 0 && c.armOk(0);
  skinBlob(p, hp[0], hp[1], hr * 1.05, hr * 1.15, DROWNED, 0, s * 5);
  if (!fist && p.detail >= 1) {
    const sk = skinShade(p, DROWNED, 2);
    for (let i = 0; i < 4; i++) {
      const fx = hp[0] + (i - 1.5) * hr * 0.55;
      const fy = hp[1] + hr * 0.7;
      const ex = fx + (i - 1.5) * 0.4 + dir[0] * 1.5;
      const ey = fy + hr * 1.1;
      p.limb(fx, fy, ex, ey, hr * 0.3, hr * 0.24, sk);
      p.dot(ex, ey + 0.4, S[1]!);
    }
  } else {
    // a fist curled round the chain: four bloated finger rolls across the front, the thumb over them, black nails
    const sk = skinShade(p, DROWNED, 4);
    for (let i = 0; i < 4; i++) {
      const fy = hp[1] - hr * 0.55 + i * hr * 0.42;
      p.limb(hp[0] - hr * 0.75, fy, hp[0] + hr * 0.55, fy + 0.15, hr * 0.26, hr * 0.24, sk);
      if (p.detail >= 2) p.dot(hp[0] + hr * 0.62, fy + 0.15, S[1]!);
    }
    p.limb(hp[0] + SX[s] * hr * 0.9, hp[1] - hr * 0.8, hp[0] - SX[s] * hr * 0.1, hp[1] - hr * 0.15, hr * 0.3, hr * 0.24, sk);
  }
  // kelp trailing from the cuff
  if (s === 1) kelp(p, ce[0] + 1, ce[1] + 1, 9, 0.8, c.frame, 4);
  waterDrip(p, hp[0] + 0.5, hp[1] + hr + 1, c.frame + s * 4, 3 + s, 10);
  if (c.armMangled(s)) mangle(p, el, wr, c.R(2.6, J.elbow[s]), 'brine', c.frame, 7 + s);
}

function head(p: Painter, J: Joints, c: Ctx): void {
  const H = (l: V3) => c.P(hpt(J, l));
  const k = c.proj.k(J.head[2]);
  const hc = H([0, -0.6, -1.2]);
  // the cowl: an outer volume, its point flopping back over the crown
  const pt = H([-2.2, -15, -4.5]);
  const base0 = H([-6.5, -3, -2]);
  const base1 = H([6.8, -3, -2]);
  p.polyU([base0, [hc[0] - 5.5 * k, hc[1] - 6.5 * k], pt, [hc[0] + 3.5 * k, hc[1] - 7.5 * k], base1], (x, y, u, v) => toneOf(HABIT, lightOf((u - hc[0]) / (7 * k) + Math.sin(u * 0.8) * 0.25, (v - hc[1]) / (9 * k), 0.6) * 1.1, x, y));
  p.blob(hc[0], hc[1], 7.4 * k, 8.4 * k, (nx, ny, nz, x, y) => toneOf(HABIT, lightOf(nx, ny, nz) * 1.15 + (Math.sin(nx * 7 + ny * 3) * 0.2), x, y));
  // cowl drape onto the shoulders
  const sh0 = c.P(J.shoulder[0]);
  const sh1 = c.P(J.shoulder[1]);
  p.polyU([[hc[0] - 6.8 * k, hc[1] + 1], [hc[0] + 7 * k, hc[1] + 1], [sh1[0] - 1, sh1[1] + 2.5], [hc[0], hc[1] + 12 * k], [sh0[0] + 1, sh0[1] + 2.5]], (x, y, u, v) => {
    const nx = (u - hc[0]) / (10 * k);
    return toneOf(HABIT, lightOf(nx + Math.sin(u * 0.9) * 0.3, -0.3, 0.8) * 1.1, x, y);
  });
  // face opening: dark cavity, the bloated face inside it
  const fc = H([0, 0.6, 2.4]);
  p.blob(fc[0], fc[1], 5.0 * k, 6.1 * k, () => N[0]!);
  const sk = skinShade(p, DROWNED, 1);
  const face = H([0, 1.3, 3.2]);
  // a bloated egg narrowing to a slack chin
  p.region(face[0] - 5 * k, face[1] - 6 * k, face[0] + 5 * k, face[1] + 6 * k, (u, v) => {
    const ny = (v - face[1]) / (5.1 * k);
    const half = 4.2 * k * (ny > 0 ? 1 - ny * ny * 0.32 : 1 - ny * ny * 0.12);
    return Math.abs(u - face[0]) <= half && ny >= -1 && ny <= 1.08;
  }, (x, y, u, v) => {
    const nx = (u - face[0]) / (4.2 * k);
    const ny = (v - face[1]) / (5.1 * k);
    const nz = Math.sqrt(Math.max(0, 1 - nx * nx * 0.9 - ny * ny * 0.5));
    const lit = sk(nx, ny, nz, 0, x, y);
    // the cowl shades the upper face
    return ny < -0.2 ? deepen(lit, 2) : ny < 0.05 && nx > 0.1 ? deepen(lit, 1) : lit;
  });
  // swollen cheeks with a dark hollow beneath, veins
  for (const sx of [-1, 1]) {
    const q = H([sx * 2.6, 2.1, 4.1]);
    p.blob(q[0], q[1], 1.7 * k, 1.35 * k, (nx, ny, nz, x, y) => sk(nx, ny, nz + 0.4, 0, x, y));
    if (p.detail >= 1) p.line(q[0] - sx * 0.4 * k, q[1] + 1.5 * k, q[0] + sx * 0.9 * k, q[1] + 2.4 * k, N[3]!);
    if (p.detail >= 2) {
      p.polyline([[q[0] - 1.2 * k, q[1] - 0.6 * k], [q[0] - 0.3 * k, q[1] - 0.1 * k], [q[0] + 0.2 * k, q[1] + 0.8 * k]], V[2]!);
    }
  }
  // nose: a bloated stub
  const nose = H([0.2, 1.3, 5.3]);
  p.limb(nose[0], nose[1] - 1.8 * k, nose[0] + 0.2, nose[1] + 0.3 * k, 0.75 * k, 1.15 * k, sk);
  p.dot(nose[0] - 0.5 * k, nose[1] + 0.7 * k, N[1]!);
  p.dot(nose[0] + 0.8 * k, nose[1] + 0.7 * k, N[1]!);
  // eyes: sunken bruise-dark sockets under the brow, small milky orbs, a ghost-teal pinpoint (emissive), puffy lower lids
  for (const s of [0, 1] as const) {
    const e = H([SX[s] * 2.0, -0.2, 4.4]);
    p.blob(e[0], e[1] - 0.15 * k, 1.95 * k, 1.55 * k, (nx, ny) => (ny < -0.3 ? N[1]! : nx * SX[s] > 0.4 ? V[1]! : N[2]!));
    if (c.eye[s] !== 'ok') continue;
    p.blob(e[0], e[1] + 0.1 * k, 1.05 * k, 0.8 * k, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.45 ? N[8]! : lightOf(nx, ny, nz) > 0 ? N[7]! : N[5]!));
    p.line(e[0] - 1.2 * k, e[1] - 0.75 * k, e[0] + 1.2 * k, e[1] - 0.65 * k, N[1]!);
    p.limb(e[0] - 1.3 * k, e[1] + 1.2 * k, e[0] + 1.2 * k, e[1] + 1.25 * k, 0.5 * k, 0.45 * k, sk);
    p.glow(() => p.dot(e[0] + SX[s] * 0.1, e[1] + 0.15, T[7]!));
  }
  // a waterlogged jaw: shadow pooled under the cheeks and the chin
  p.shadowBlob(H([0, 4.9, 3.8])[0], H([0, 4.9, 3.8])[1], 3.6 * k, 1.3 * k, 1);
  // the mouth hangs open: black inside, a few teeth, swollen cracked violet lips, water dribbling, and a crab
  if (!c.jaw) {
    const m = H([0, 3.7, 4.4]);
    const open = 1 + J.jawOpen * 1.5;
    p.blob(m[0], m[1] + open * 0.35 * k, 1.7 * k, open * k, () => S[0]!);
    p.line(m[0] - 1.8 * k, m[1] - 0.2 * k, m[0] + 1.8 * k, m[1] - 0.1 * k, N[3]!);
    p.limb(m[0] - 1.7 * k, m[1] + open * 0.95 * k, m[0] + 1.7 * k, m[1] + open * 0.95 * k, 0.55 * k, 0.55 * k, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.35 ? N[5]! : V[1]!));
    if (p.detail >= 1) {
      for (const tx of [-0.9, -0.1, 0.8]) p.limb(m[0] + tx * k, m[1] + 0.05 * k, m[0] + tx * k, m[1] + 0.6 * k, 0.32 * k, 0.25 * k, () => B[3]!, 0.5);
    }
    if (p.detail >= 2) {
      // a small crab crawling out of the corner of the mouth
      const cx = m[0] + 1.7 * k;
      const cy = m[1] + open * 0.6 * k;
      p.blob(cx, cy, 0.9 * k, 0.65 * k, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.35 ? R[4]! : R[2]!));
      p.line(cx + 0.6 * k, cy - 0.2 * k, cx + 1.6 * k, cy - 0.9 * k, R[3]!);
      p.dot(cx + 1.7 * k, cy - 1.0 * k, R[5]!);
      p.line(cx + 0.4 * k, cy + 0.5 * k, cx + 1.1 * k, cy + 1.1 * k, R[2]!);
    }
    waterDrip(p, m[0] - 0.6 * k, m[1] + open * 1.5 * k, c.frame, 5, 12);
  }
  // kelp hanging from the cowl
  const kl = H([-5.6, -2, 1]);
  kelp(p, kl[0], kl[1], 14 * k, 0.9 * k, c.frame, 1);
  if (p.detail >= 1) {
    const kr = H([5.4, -4, 0.5]);
    kelp(p, kr[0], kr[1], 9 * k, 0.7 * k, c.frame + 5, 2);
    barnacles(p, H([-3.5, -7.5, 0])[0], H([-3.5, -7.5, 0])[1], 1.8 * k, 4, 14);
  }
}

/** The bell on its chain: hangs from the fist at rest, flies along the swing in an attack. */
function weapon(p: Painter, J: Joints, c: Ctx): void {
  const ws = 0 as Side;
  const wr = J.wrist[ws];
  const fist = c.P(add3(wr, scl(norm3(sub3(wr, J.elbow[ws])), 2.4)));
  const flung = c.pose === 'attack' && c.frame >= 4 && c.frame <= 6;
  let bellTop: V3 = J.weaponTip;
  if (bellTop[1] > -12) bellTop = [bellTop[0] + 3, -12, bellTop[2]]; // it rests on the floor, chain slack
  const top = c.P(bellTop);
  // axis: hangs down at rest, along the chain when flung
  const ax = flung ? norm3(sub3(J.weaponTip, wr)) : norm3(sub3(bellTop, add3(wr, [0, -4, 0])));
  chainLinks(p, fist, top, flung ? 0.2 : 0.8, 1.2 * c.proj.k(bellTop[2]));
  bell(p, top, [ax[0], ax[1]], c.R(1, bellTop), c);
}

const scl = (v: V3, k: number): V3 => [v[0] * k, v[1] * k, v[2] * k];

/** A cracked bronze bell, verdigris-green, barnacled, clapper hanging in its mouth. `k` = perspective scale. */
function bell(p: Painter, top: Pt, axis: Pt, k: number, c: Ctx): void {
  const al = Math.hypot(axis[0], axis[1]) || 1;
  const ux = axis[0] / al;
  const uy = axis[1] / al;
  const nx = -uy;
  const ny = ux;
  const H = 11 * k;
  const at = (a: number, b: number): Pt => [top[0] + ux * a + nx * b, top[1] + uy * a + ny * b];
  // profile: crown loop, shoulder, waist, flaring lip
  const prof: [number, number][] = [[0.5, 1.2], [1.5, 2.6], [3, 3.4], [6, 3.9], [8.6, 4.9], [10, 6.0], [11, 6.4]];
  const pts: Pt[] = [];
  for (const [a, b] of prof) pts.push(at(a * k, b * k));
  for (let i = prof.length - 1; i >= 0; i--) pts.push(at(prof[i]![0] * k, -prof[i]![1] * k));
  // crown loop
  p.limb(at(-0.6 * k, 0)[0], at(-0.6 * k, 0)[1], at(0.8 * k, 0)[0], at(0.8 * k, 0)[1], 1.2 * k, 1.2 * k, (a, b, cz) => toneOf(BRONZE, lightOf(a, b, cz)));
  p.polyU(pts, (x, y, u, v) => {
    const du = u - top[0];
    const dv = v - top[1];
    const along = du * ux + dv * uy;
    const across = du * nx + dv * ny;
    const halfW = 3 * k + (along / H) * 3.4 * k;
    const sx = Math.max(-1, Math.min(1, across / Math.max(0.5, halfW)));
    const sz = Math.sqrt(Math.max(0, 1 - sx * sx));
    const lv = lightOf(sx * nx, sx * ny - 0.25, sz);
    // verdigris patches and the engraved band
    const patina = fbm2(u * 0.35, v * 0.35, 61);
    const band = Math.abs(along - 3.6 * k) < 0.45 * k || Math.abs(along - 9.4 * k) < 0.35 * k;
    if (band) return lv > 0.3 ? R[5]! : R[1]!;
    if (patina > 0.5) return lv > 0.45 ? T[4]! : lv > 0 ? T[3]! : T[1]!;
    if (patina > 0.44) return lv > 0.2 ? T[2]! : R[1]!;
    return toneOf(BRONZE, lv * 1.15, x, y);
  });
  // the mouth: a dark ellipse at the lip with the clapper
  const lip = at(10.6 * k, 0);
  p.with({ pivot: lip, angle: Math.atan2(uy, ux) - Math.PI / 2 }, () => {
    p.blob(lip[0], lip[1], 5.8 * k, 1.5 * k, (_a, b) => (b < -0.2 ? R[4]! : S[0]!));
    p.blob(lip[0] + 0.6 * k, lip[1] + 0.4 * k, 1.3 * k, 1.1 * k, (a, b, cz) => toneOf(IRON, lightOf(a, b, cz)));
  });
  // a crack running up from the lip
  if (p.detail >= 1) {
    const c0 = at(11 * k, 2.6 * k);
    const c1 = at(8 * k, 1.6 * k);
    const c2 = at(6.2 * k, 2.4 * k);
    p.polyline([c0, c1, c2], S[0]!);
    barnacles(p, at(7 * k, -3.4 * k)[0], at(7 * k, -3.4 * k)[1], 1.8 * k, 4, 33);
    waterDrip(p, at(11 * k, -5 * k)[0], at(11 * k, -5 * k)[1] + 0.5, c.frame, 9, 12);
  }
}

/** Dead: the bell lies on its side on the floor where the hand let go, the chain trailing. */
function dropped(p: Painter, J: Joints, c: Ctx): void {
  const x = -BUILD.H * 0.42;
  bell(p, [x - 4, -5.5], [1, 0.12], c.proj.k(0), c);
  chainLinks(p, [x - 5, -5.6], [x + 9, -2.5], 0.5, 1.2);
}

function front(p: Painter, J: Joints, c: Ctx): void {
  // a sheen of water running off the shoulders
  if (p.detail >= 2) {
    const s1 = c.P(J.shoulder[1]);
    waterDrip(p, s1[0] + 2.5, s1[1] + 4, c.frame + 2, 6, 20);
  }
}

function anchors(J: Joints, c: Ctx) {
  const H = (l: V3) => c.P(hpt(J, l));
  const k = c.proj.k(J.head[2]);
  const nk = c.P(J.neck);
  const pel = c.P(J.pelvis);
  const s0 = c.P(J.shoulder[0]);
  const s1 = c.P(J.shoulder[1]);
  const waistY = pel[1] - 3;
  return {
    eyes: [H([-1.9, -0.2, 4.6]), H([1.9, -0.2, 4.6])] as [Pt, Pt],
    eyeR: 1.15 * k,
    jaw: H([0, 3.2, 4.4]),
    jawW: 3 * k,
    neck: [nk[0], nk[1] - 1] as Pt,
    neckR: 3.4,
    belly: [pel[0] + 1, lerp(nk[1], waistY, 0.8)] as Pt,
    bellyW: 6,
    cuts: [
      [lerp(s0[0], s1[0], 0.3), lerp(nk[1], waistY, 0.3), 7],
      [lerp(s0[0], s1[0], 0.7), lerp(nk[1], waistY, 0.6), 6],
      [s0[0], s0[1] + 9, 5],
      [pel[0] + 4, waistY + 9, 7],
      [lerp(s0[0], s1[0], 0.5), lerp(nk[1], waistY, 0.15), 5],
      [s1[0] - 1, s1[1] + 12, 5],
    ] as const,
    box: [-30, -100, 30, 2] as const,
  };
}

export const DROWNED_MONK: HumanoidDef & { height: number; box: readonly [number, number, number, number] } = {
  id: 'drowned_monk',
  height: 0.88,
  box: [-62, -112, 70, 8],
  build: BUILD,
  blood: 'brine',
  style: 'overhead',
  weaponSide: 0,
  weaponLen: 16,
  armR: 3.9,
  legR: 4,
  leg,
  skirt,
  torso,
  arm,
  head,
  flail: true,
  weapon,
  dropped,
  front,
  anchors,
};

