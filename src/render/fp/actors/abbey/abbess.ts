// tidebound_abbess — boss (size 2) of the Drowned Abbey, first-person front view at distance 2.0. A colossal
// drowned abbess: a black habit and long veil streaming with water, a rotted sea-green wimple framing a serene
// corpse face whose empty eyes weep ghost-teal light (emissive), a circlet hung with small drowned bells. Her
// habit is torn open over the sternum: ribs part around the Pearl of the Tide (her `core`, emissive). Below the
// waist the skirt splits into a mass of tentacles (her silhouette: a bell of black cloth unravelling into
// curling arms with pale sucker rows) that coil on the flooded floor. She swings a rusted ship's anchor on a
// chain as a flail (wound up behind the veil, brought down at the camera) and casts with her other hand raised
// while the bells ring. Bleeds brine.
//
// Body plan (boss, no sim def yet): head, torso, armL, armR, tentacle, core. 1 u = 1/100 world unit; 1.56 tall.

import { bayer4 } from '../../../pixel/dither';
import { rampOf } from '../../../pixel/palette';
import { fbm2, hash3 } from '../../../pixel/prng';
import { partOf } from '../look';
import { add3, B, BL, deepen, PAL, lerp, lightOf, N, norm3, R, rot3, S, ST, sub3, T, toneOf, V, type Mat, type Painter, type Pt, type V3 } from './kit';
import { barnacles, chainLinks, drape, kelp, skinShade, sleeve, waterDrip } from './cloth';
import { SX, type Build, type Joints, type Side } from './rig';
import type { Ctx, HumanoidDef } from './humanoid';
import { mangle, stain, stump } from './gore';

const BUILD: Build = { H: 156, head: 19, sw: 15.5, hw: 9, upper: 27, fore: 24, thigh: 37, shin: 36, stoop: 0.05, neckFwd: 2 };
const HABIT: Mat = { ramp: 'night', base: 1, shadow: 1, light: 2, soft: true };
const WIMPLE: Mat = { ramp: 'stone', base: 5, shadow: 2, light: 2, soft: true };
const CORPSE: Mat = { ramp: 'night', base: 7, shadow: 2, light: 1, spec: true };
const TENT: Mat = { ramp: 'violet', base: 1, shadow: 1, light: 2, spec: true, coldRamp: 'night', coldIndex: 1 };
const IRON: Mat = { ramp: 'steel', base: 2, shadow: 1, light: 2, spec: true };

function hpt(J: Joints, l: V3): V3 {
  const [hp, hr, hy] = J.headRot;
  return add3(J.head, rot3(l, hp, hr, hy));
}

const wear = (u: number, v: number): number => (fbm2(u * 0.05, v * 0.04, 29) - 0.5) * 0.35;

/** No legs: the tentacle skirt stands for them. */
function leg(): void {}

/** Tentacle shader: violet-black, pale sucker rows on the inner face, slime glints. */
function tentShade(p: Painter, seed: number) {
  return (nx: number, ny: number, nz: number, t: number, x: number, y: number): number => {
    const v = lightOf(nx, ny, nz);
    if (p.detail >= 1 && nx < -0.15 && nx > -0.75) {
      const ph = ((t * 22 + seed) % 1 + 1) % 1;
      if (ph < 0.3 && Math.abs(nx + 0.45) < 0.22) return ph < 0.12 ? V[1]! : B[2]!;
    }
    if (v > 0.8 && hash3(x, y, seed) % 6 === 0) return T[4]!;
    const [u, w] = p.U(x + 0.5, y + 0.5);
    if (p.detail >= 1 && fbm2(u * 0.2, w * 0.2, seed + 3) > 0.7) return toneOf({ ramp: 'night', base: 2, shadow: 1, light: 1 }, v, x, y);
    return toneOf(TENT, v * 1.12, x, y);
  };
}

interface Tent {
  root: Pt;
  ctrl: (ph: number, lash: number) => Pt[];
  r0: number;
}

/** The skirt of black cloth unravelling into tentacles that coil on the floor. */
function skirt(p: Painter, J: Joints, c: Ctx): void {
  const pel = c.P(J.pelvis);
  const waistY = pel[1] - 4;
  const ph = c.phase * Math.PI * 2;
  const lash = c.pose === 'attack' && c.frame >= 4 && c.frame <= 6 ? 1 : c.pose === 'hit' ? 0.6 : 0;
  const cut = partOf(c.body, 'tentacle') === 'severed';
  const dead = c.pose === 'dead' || (c.pose === 'dying' && c.frame >= 6);
  const hemY = waistY + 58;
  const tents: Tent[] = [-1, -0.62, -0.25, 0.2, 0.58, 1].map((k, i) => {
    const rx = pel[0] + k * 22;
    const dir = k === 0 ? 1 : Math.sign(k);
    return {
      root: [rx, hemY - 4 + Math.abs(k) * 2] as Pt,
      r0: 5.4 - Math.abs(k) * 1.2,
      ctrl: (pp: number, l: number) => {
        const sw = Math.sin(pp + i * 1.7) * 4;
        const out = 16 + Math.abs(k) * 22 + l * 10;
        return [
          [rx, hemY - 4],
          [rx + dir * out * 0.3 + sw * 0.4, hemY + 14],
          [rx + dir * out * 0.75 + sw, -4],
          [rx + dir * out + sw * 0.6, -6 - l * 10],
          [rx + dir * (out + 6) + sw * 0.3, -12 - Math.abs(Math.sin(pp * 0.5 + i)) * 6 - l * 14],
          [rx + dir * (out + 2), -18 - l * 18],
        ] as Pt[];
      },
    };
  });
  // far tentacles (behind the skirt) first, then the cloth, then the near ones
  const drawTent = (t: Tent, i: number) => {
    let ctrl = t.ctrl(ph, lash);
    if (dead) ctrl = ctrl.map(([x, y]) => [x * 1.2, Math.max(y * 0.25, -8)] as Pt);
    let pts = sampleP(ctrl, 18);
    const severed = cut && i % 2 === 0;
    if (severed) pts = pts.slice(0, 8);
    const radii = pts.map((_q, j) => Math.max(0.6, t.r0 * (1 - j / 19)));
    p.tube(pts, radii, pts.map((_q, j) => -j * 0.01), tentShade(p, i * 5));
    if (severed) {
      const a = pts[pts.length - 1]!;
      const b = pts[pts.length - 2]!;
      stump(p, a, [a[0] - b[0], a[1] - b[1]], radii[radii.length - 1]!, 'brine', c.frame, c.bleeding, 50 + i);
    } else if (p.detail >= 2) {
      const tip = pts[pts.length - 1]!;
      waterDrip(p, tip[0], tip[1] + 1, c.frame + i * 2, i, 10);
    }
  };
  tents.forEach((t, i) => i % 2 === 1 && drawTent(t, i));
  const bell: Pt[] = [[pel[0] - 15, waistY], [pel[0] + 15, waistY], [pel[0] + 30, hemY - 8]];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const x = lerp(pel[0] + 30, pel[0] - 30, t);
    const rag = (hash3(i, 5, 2) % 5) * 1.6 + Math.sin(t * 23 + ph) * 1.2;
    bell.push([x, hemY - 6 + rag + Math.sin(t * Math.PI) * 4]);
  }
  bell.push([pel[0] - 30, hemY - 8]);
  if (!dead) drape(p, bell, pel[0], 30, HABIT, { folds: 7, pull: [pel[0], waistY - 8], seed: 6, top: waistY, bottom: hemY, sheen: true, wear });
  tents.forEach((t, i) => i % 2 === 0 && drawTent(t, i));
  if (!dead) {
    // the tide-line of salt and the kelp caught in the hem
    p.tint(pel[0] - 31, hemY - 16, pel[0] + 31, hemY, (u, v) => Math.abs(v - (hemY - 12) - Math.sin(u * 0.3) * 1.5) < 0.9, (col, x, y) => (hash3(x, y, 4) % 3 ? B[3]! : col));
    for (let i = 0; i < 4; i++) kelp(p, pel[0] - 22 + i * 14, hemY - 6, 12, 1.2, c.frame + i * 3, i + 20);
  }
}

function sampleP(ctrl: readonly Pt[], n: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * (ctrl.length - 1);
    const k = Math.min(ctrl.length - 2, Math.floor(t));
    const u = t - k;
    const p0 = ctrl[Math.max(0, k - 1)]!;
    const p1 = ctrl[k]!;
    const p2 = ctrl[k + 1]!;
    const p3 = ctrl[Math.min(ctrl.length - 1, k + 2)]!;
    const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);
    out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
  }
  return out;
}

function back(p: Painter, J: Joints, c: Ctx): void {
  if (c.headGone) return;
  // the long veil behind the shoulders, streaming and dripping
  const hd = c.P(J.head);
  const pel = c.P(J.pelvis);
  const sway = Math.sin(c.phase * Math.PI * 2) * 2;
  const veil: Pt[] = [[hd[0] - 13, hd[1] - 6], [hd[0] + 13, hd[1] - 6], [hd[0] + 26 + sway, pel[1] + 6], [hd[0] + 20 + sway, pel[1] + 16], [hd[0] + 8, pel[1] + 10], [hd[0] - 4 + sway, pel[1] + 18], [hd[0] - 16, pel[1] + 9], [hd[0] - 27 + sway, pel[1] + 14]];
  drape(p, veil, hd[0], 26, HABIT, { folds: 5, pull: [hd[0], hd[1] - 6], seed: 12, top: hd[1] - 6, bottom: pel[1] + 16, sheen: true, wear });
  for (let i = 0; i < 4; i++) waterDrip(p, hd[0] - 22 + i * 14 + sway, pel[1] + 14, c.frame + i * 2, i + 9, 30);
}

function torso(p: Painter, J: Joints, c: Ctx): void {
  const s0 = c.P(J.shoulder[0]);
  const s1 = c.P(J.shoulder[1]);
  const nk = c.P(J.neck);
  const pel = c.P(J.pelvis);
  const waistY = pel[1] - 4;
  const cx = (s0[0] + s1[0]) / 2;
  const pts: Pt[] = [[s0[0] - 3.5, s0[1] + 2], [nk[0] - 6, nk[1]], [nk[0] + 6, nk[1]], [s1[0] + 3.5, s1[1] + 2], [s1[0] + 1.5, lerp(s1[1], waistY, 0.55)], [pel[0] + 15, waistY + 1], [pel[0] - 15, waistY + 1], [s0[0] - 1.5, lerp(s0[1], waistY, 0.55)]];
  drape(p, pts, cx, 20, HABIT, { folds: 3, pull: [cx, nk[1]], seed: 3, top: nk[1], bottom: waistY, wear });
  // the torn breast: ribs parting around the Pearl of the Tide
  const ox = lerp(nk[0], pel[0], 0.4);
  const oy = lerp(nk[1], waistY, 0.42);
  const ow = 6.5;
  const oh = 11;
  const ripped = partOf(c.body, 'torso') === 'mangled';
  const coreHurt = partOf(c.body, 'core') !== 'ok';
  p.region(ox - ow - 2, oy - oh - 2, ox + ow + 2, oy + oh + 2, (u, v) => ((u - ox) / (ow * (ripped ? 1.4 : 1))) ** 2 + ((v - oy) / oh) ** 2 <= 1, (x, y, u, v) => {
    const d = ((u - ox) / ow) ** 2 + ((v - oy) / oh) ** 2;
    if (d > 0.75) return hash3(x, y, 3) % 3 ? BL[1]! : N[1]!;
    return S[0]!;
  });
  // ribs
  for (let i = 0; i < 4; i++) {
    const ry = oy - oh * 0.55 + i * oh * 0.32;
    for (const sx of [-1, 1]) {
      const a: Pt = [ox + sx * ow * 1.05, ry - 1];
      const b: Pt = [ox + sx * ow * 0.25, ry + 1.6];
      if (ripped && sx === 1 && i % 2) continue;
      p.limb(a[0], a[1], b[0], b[1], 0.9, 0.6, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.4 ? B[5]! : lightOf(nx, ny, nz) > 0 ? B[3]! : B[1]!));
    }
  }
  // the pearl's cold light spills onto the ribs and the habit round the wound (stepped teal tint, not emissive)
  const pr = 3.6;
  if (!coreHurt) {
    p.tint(ox - 14, oy - 16, ox + 14, oy + 18, (u, v) => (u - ox) ** 2 + ((v - oy - 1) * 0.8) ** 2 < 12.5 * 12.5, (col, x, y) => {
      const [u, v] = p.U(x + 0.5, y + 0.5);
      const d = Math.sqrt((u - ox) ** 2 + ((v - oy - 1) * 0.8) ** 2) / 12.5;
      const ref = rampOf(col);
      if (!ref || ref.ramp === 'stone' && ref.index === 0) return col;
      const lum = ref.index / (PAL[ref.ramp].length - 1);
      const step = d < 0.35 ? 2 : d < 0.7 ? 1 : (bayer4(x, y) > (d - 0.7) / 0.3 ? 1 : 0);
      if (!step) return col;
      return T[Math.max(1, Math.min(6, Math.round(lum * 6) + step))]!;
    });
  }
  p.glow(() => {
    p.blob(ox, oy + 1, pr, pr, (nx, ny, nz) => {
      const v = lightOf(nx, ny, nz);
      if (coreHurt && Math.abs(nx * 0.8 - ny) < 0.12) return S[0]!;
      if (coreHurt) return v > 0.5 ? T[5]! : T[3]!;
      return v > 0.7 ? B[7]! : v > 0.3 ? T[7]! : T[6]!;
    });
  });
  if (!coreHurt) p.glow(() => {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + c.phase * 6;
      p.dot(ox + Math.cos(a) * pr * 1.7, oy + 1 + Math.sin(a) * pr * 1.7, T[5]!);
    }
  });
  else stain(p, [[ox, oy + 4], [ox - 1, oy + 12], [ox + 1, oy + 20]], 1.6, 'brine', 7);
  if (ripped) {
    // the habit hangs open in flaps, the cavity torn down to the waist
    for (const sx of [-1, 1]) p.poly([[ox + sx * ow * 1.2, oy - oh], [ox + sx * ow * 2.2, oy - 2], [ox + sx * ow * 1.6, oy + oh * 1.2]], (x, y) => toneOf(HABIT, -0.6 + (hash3(x, y, 2) % 3) * 0.2, x, y));
  }
  // a rosary of pearls and fish vertebrae across the chest
  const ra: Pt = [s0[0] + 3, s0[1] + 4];
  const rb: Pt = [s1[0] - 4, lerp(s1[1], waistY, 0.75)];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const x = lerp(ra[0], rb[0], t);
    const y = lerp(ra[1], rb[1], t) + Math.sin(t * Math.PI) * 6;
    if (i % 3 === 0) p.blob(x, y, 1.1, 1.1, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.5 ? B[6]! : B[4]!));
    else p.blob(x, y, 0.7, 0.9, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.3 ? B[4]! : B[2]!));
  }
  barnacles(p, s1[0] - 2, s1[1] + 4, 3.5, p.detail >= 2 ? 8 : 4, 61);
  barnacles(p, s0[0] + 4, lerp(s0[1], waistY, 0.7), 2.4, p.detail >= 2 ? 5 : 3, 62);
}

function arm(p: Painter, J: Joints, s: Side, c: Ctx, cut?: V3): void {
  const sh = c.P(J.shoulder[s]);
  const el = c.P(J.elbow[s]);
  const wr = c.P(J.wrist[s]);
  if (cut) {
    const e = c.P(cut);
    sleeve(p, sh, e, c.R(5.6, J.shoulder[s]), c.R(5.2, cut), HABIT, s);
    return;
  }
  sleeve(p, sh, el, c.R(5.6, J.shoulder[s]), c.R(5, J.elbow[s]), HABIT, s);
  const dir = norm3(sub3(J.wrist[s], J.elbow[s]));
  const cuffEnd = add3(J.wrist[s], [dir[0] * -2, dir[1] * -2, dir[2] * -2]);
  const ce = c.P(cuffEnd);
  sleeve(p, el, ce, c.R(5, J.elbow[s]), c.R(7.4, cuffEnd), HABIT, s + 4);
  p.blob(ce[0], ce[1] + 1, c.R(5, cuffEnd), c.R(2, cuffEnd), () => N[0]!);
  // long grey fingers, nails black
  const hand = add3(J.wrist[s], [dir[0] * 3.5, dir[1] * 3.5, dir[2] * 3.5]);
  const hp = c.P(hand);
  const hr = c.R(3, hand);
  const sk = skinShade(p, CORPSE, 5 + s);
  p.blob(hp[0], hp[1], hr, hr * 1.2, (nx, ny, nz, x, y) => sk(nx, ny, nz, 0, x, y));
  const grip = s === 0 && c.armOk(0);
  if (!grip) {
    const d2 = c.P(add3(hand, [dir[0] * 9, dir[1] * 9, dir[2] * 9]));
    for (let i = 0; i < 4; i++) {
      const spread = (i - 1.5) * 0.22;
      const cs = Math.cos(spread);
      const sn = Math.sin(spread);
      const fx = hp[0] + ((d2[0] - hp[0]) * cs - (d2[1] - hp[1]) * sn);
      const fy = hp[1] + ((d2[0] - hp[0]) * sn + (d2[1] - hp[1]) * cs);
      p.limb(hp[0], hp[1], fx, fy, hr * 0.28, hr * 0.18, sk);
      p.dot(fx, fy, S[0]!);
    }
  }
  if (s === 1 && c.pose === 'cast' && c.frame >= 2 && c.frame <= 8) {
    p.glow(() => {
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2 + c.frame * 0.6;
        const r = hr * (2.6 + (i % 2) * 0.7);
        p.dot(hp[0] + Math.cos(a) * r, hp[1] + Math.sin(a) * r, i % 3 ? T[6]! : T[7]!);
      }
    });
  }
  if (c.armMangled(s)) mangle(p, el, wr, c.R(3, J.elbow[s]), 'brine', c.frame, 7 + s);
  kelp(p, ce[0] - SX[s] * 2, ce[1] + 1, 14, 1.1, c.frame + s * 4, 30 + s);
}

function head(p: Painter, J: Joints, c: Ctx): void {
  const H = (l: V3) => c.P(hpt(J, l));
  const k = c.proj.k(J.head[2]);
  const hc = H([0, 0, 0]);
  const sk = skinShade(p, CORPSE, 13);
  // veil hood around the head
  p.blob(hc[0], hc[1] - 1.5 * k, 11.5 * k, 12.5 * k, (nx, ny, nz, x, y) => toneOf(HABIT, lightOf(nx, ny, nz) * 1.1 + Math.sin(nx * 6) * 0.2, x, y));
  // the wimple: rotted sea-green linen tight around the face, over the chin and throat
  p.blob(hc[0], hc[1] + 2 * k, 8.4 * k, 10.5 * k, (nx, ny, nz, x, y) => {
    const fold = Math.sin(nx * 9 + ny * 2) * 0.22;
    const [u, v] = p.U(x + 0.5, y + 0.5);
    if (fbm2(u * 0.3, v * 0.3, 5) > 0.62) return toneOf({ ramp: 'teal', base: 2, shadow: 1, light: 1 }, lightOf(nx + fold, ny, nz), x, y);
    return toneOf(WIMPLE, lightOf(nx + fold, ny, nz) * 1.1, x, y);
  });
  // the face: serene, oval, corpse-pale
  const fc = H([0, 0.5, 4]);
  p.region(fc[0] - 6 * k, fc[1] - 8 * k, fc[0] + 6 * k, fc[1] + 8 * k, (u, v) => {
    const ny = (v - fc[1]) / (7 * k);
    const half = 5.2 * k * (ny > 0 ? 1 - ny * ny * 0.5 : Math.sqrt(Math.max(0, 1 - ny * ny * 0.8)));
    return ny >= -1 && ny <= 1 && Math.abs(u - fc[0]) <= half;
  }, (x, y, u, v) => {
    const nx = (u - fc[0]) / (5.2 * k);
    const ny = (v - fc[1]) / (7 * k);
    // gaunt: hollow cheeks under high cheekbones, sunken temples
    const hollow = ny > 0.1 && ny < 0.55 && Math.abs(nx) > 0.38 ? -0.6 : 0;
    const bone = ny > -0.05 && ny < 0.12 && Math.abs(nx) > 0.35 && Math.abs(nx) < 0.75 ? 0.35 : 0;
    const col = sk(nx, ny * 0.8, Math.sqrt(Math.max(0, 1 - nx * nx * 0.9)) + hollow + bone, 0, x, y);
    return ny < -0.55 ? deepen(col, 1) : col;
  });
  const nose = H([0.3, 1.2, 8]);
  p.limb(nose[0], nose[1] - 2.6 * k, nose[0] + 0.3, nose[1] + 0.6 * k, 0.6 * k, 0.9 * k, sk);
  // empty eyes weeping ghost light
  for (const s of [0, 1] as const) {
    const e = H([SX[s] * 2.3, -1, 7.4]);
    p.blob(e[0], e[1], 1.8 * k, 1.2 * k, () => S[0]!);
    if (c.eye[s] !== 'ok') continue;
    p.glow(() => {
      p.dot(e[0], e[1], T[7]!);
      if (p.s * k > 1.4) p.dot(e[0] + 1 / p.s, e[1], T[6]!);
      // tears of light running down the cheek
      const tear = 5 + ((c.frame + s * 3) % 8);
      for (let i = 1; i < tear; i++) p.dot(e[0] + SX[s] * 0.2 + (i > 4 ? 0.3 : 0), e[1] + i * 0.8 * k, i % 3 === 0 ? T[5]! : T[6]!);
    });
  }
  // mouth: closed in prayer, or open in the chant when casting
  if (!c.jaw) {
    // a grieving mouth: thin lips turned down at the corners, a shadow pooled beneath
    const m = H([0, 4.6, 7.4]);
    const open = c.pose === 'cast' || c.pose === 'attack' ? J.jawOpen : 0.1;
    p.shadowBlob(m[0], m[1] + 1.3 * k, 2.2 * k, 0.9 * k, 1);
    if (open > 0.3) p.blob(m[0], m[1] + 0.5 * k, 1.3 * k, open * 1.5 * k, () => S[0]!);
    p.polyline([[m[0] - 2 * k, m[1] + 0.7 * k], [m[0] - 0.9 * k, m[1]], [m[0] + 0.9 * k, m[1]], [m[0] + 2 * k, m[1] + 0.7 * k]], N[3]!);
  }
  // circlet of drowned bells
  const ringY = -8.5;
  for (let i = 0; i < 7; i++) {
    const a = (i / 6 - 0.5) * 2.2;
    const b = H([Math.sin(a) * 10.5, ringY + Math.cos(a) * -1.2 + 2, Math.cos(a) * 4]);
    const ring = c.pose === 'cast' ? Math.sin(c.frame * 2 + i) * 0.8 * k : 0;
    const bk = 1.5 * k;
    p.poly([[b[0] - bk * 0.5 + ring, b[1]], [b[0] + bk * 0.5 + ring, b[1]], [b[0] + bk + ring, b[1] + bk * 2], [b[0] - bk + ring, b[1] + bk * 2]], (x, y, ) => (hash3(x, y, i) % 3 === 0 ? T[3]! : R[3]!));
    p.dot(b[0] + ring, b[1] + bk * 2.2, R[5]!);
  }
  const c0 = H([-10.5, ringY + 1.5, 0]);
  const c1 = H([10.5, ringY + 1.5, 0]);
  p.limb(c0[0], c0[1], c1[0], c1[1], 0.7 * k, 0.7 * k, (nx, ny, nz, _t, x, y) => toneOf(IRON, lightOf(nx, ny, nz), x, y));
}

/** A rusted ship's anchor on a chain: hangs at rest, flung out along the swing. */
function anchorAt(p: Painter, top: Pt, axis: Pt, k: number): void {
  const al = Math.hypot(axis[0], axis[1]) || 1;
  const ux = axis[0] / al;
  const uy = axis[1] / al;
  const nx = -uy;
  const ny = ux;
  const at = (a: number, b: number): Pt => [top[0] + ux * a * k + nx * b * k, top[1] + uy * a * k + ny * b * k];
  const iron = (sx: number, sy: number, sz: number, _t: number, x: number, y: number) => {
    const v = lightOf(sx, sy, sz);
    if (hash3(x, y, 8) % 3 === 0) return v > 0.2 ? R[4]! : R[2]!;
    if (hash3(x, y, 9) % 11 === 0) return T[3]!;
    return toneOf(IRON, v, x, y);
  };
  // ring, stock, shank, crown, arms, flukes
  p.blob(at(-1.5, 0)[0], at(-1.5, 0)[1], 2.2 * k, 2.2 * k, (a, b, cz) => (a * a + b * b < 0.35 ? 0 : iron(a, b, cz, 0, 0, 0)));
  const st0 = at(2.5, -9);
  const st1 = at(2.5, 9);
  p.limb(st0[0], st0[1], st1[0], st1[1], 1.3 * k, 1.3 * k, (a, b, cz, t, x, y) => (Math.abs(t - 0.5) < 0.12 ? toneOf({ ramp: 'rust', base: 2, shadow: 1, light: 1 }, lightOf(a, b, cz), x, y) : iron(a, b, cz, t, x, y)));
  const s0 = at(0.5, 0);
  const s1 = at(23, 0);
  p.limb(s0[0], s0[1], s1[0], s1[1], 1.6 * k, 1.9 * k, iron);
  const arc: Pt[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = (i / 10) * Math.PI;
    arc.push(at(15 + Math.sin(t) * 8, Math.cos(t) * 11));
  }
  p.chain(arc, 1.6 * k, 1.6 * k, iron);
  for (const sgn of [-1, 1]) {
    const f = at(15, sgn * 11);
    p.poly([at(17.5, sgn * 10), at(10, sgn * 14.5), at(12.5, sgn * 8.5)], (x, y) => iron(-0.4, -0.4, 0.8, 0, x, y));
    p.dot(at(10, sgn * 14.5)[0], at(10, sgn * 14.5)[1], ST[6]!);
    void f;
  }
  barnacles(p, at(12, 1.5)[0], at(12, 1.5)[1], 2.6 * k, 5, 77);
}

function weapon(p: Painter, J: Joints, c: Ctx): void {
  const wr = J.wrist[0];
  const fist = c.P(add3(wr, scl(norm3(sub3(wr, J.elbow[0])), 3.6)));
  const flung = c.pose === 'attack' && c.frame >= 4 && c.frame <= 6;
  let top3: V3 = J.weaponTip;
  if (top3[1] > -30) top3 = [top3[0] + 6, -30, top3[2]];
  const top = c.P(top3);
  const ax = flung ? norm3(sub3(J.weaponTip, wr)) : norm3(sub3(top3, add3(wr, [0, -6, 0])));
  chainLinks(p, fist, top, flung ? 0.3 : 1.4, 2.2 * c.proj.k(top3[2]));
  anchorAt(p, top, [ax[0], ax[1]], c.proj.k(top3[2]));
}

const scl = (v: V3, k: number): V3 => [v[0] * k, v[1] * k, v[2] * k];

function anchors(J: Joints, c: Ctx) {
  const H = (l: V3) => c.P(hpt(J, l));
  const k = c.proj.k(J.head[2]);
  const nk = c.P(J.neck);
  const pel = c.P(J.pelvis);
  const s0 = c.P(J.shoulder[0]);
  const s1 = c.P(J.shoulder[1]);
  const waistY = pel[1] - 4;
  return {
    eyes: [H([-2.3, -1, 7.4]), H([2.3, -1, 7.4])] as [Pt, Pt],
    eyeR: 1.5 * k,
    jaw: H([0, 4.2, 7.4]),
    jawW: 3.6 * k,
    neck: [nk[0], nk[1] - 1] as Pt,
    neckR: 5.5,
    belly: [pel[0], lerp(nk[1], waistY, 0.82)] as Pt,
    bellyW: 9,
    cuts: [
      [lerp(s0[0], s1[0], 0.25), lerp(nk[1], waistY, 0.3), 10],
      [lerp(s0[0], s1[0], 0.75), lerp(nk[1], waistY, 0.65), 9],
      [s0[0] + 1, s0[1] + 14, 8],
      [pel[0] + 10, waistY + 14, 10],
      [lerp(s0[0], s1[0], 0.6), lerp(nk[1], waistY, 0.1), 7],
      [s1[0] - 2, s1[1] + 18, 8],
    ] as const,
    box: [-60, -170, 60, 4] as const,
  };
}

export const TIDEBOUND_ABBESS: HumanoidDef & { height: number; box: readonly [number, number, number, number] } = {
  id: 'tidebound_abbess',
  height: 1.56,
  box: [-112, -200, 120, 12],
  build: BUILD,
  blood: 'brine',
  style: 'overhead',
  weaponSide: 0,
  caster: true,
  flail: true,
  sink: true,
  weaponLen: 26,
  armR: 5.2,
  legR: 6,
  back,
  leg,
  skirt,
  torso,
  arm,
  head,
  weapon,
  anchors,
  dropped(p, _J, c) {
    anchorAt(p, [-90, -10], [1, 0.05], c.proj.k(0));
  },
};

