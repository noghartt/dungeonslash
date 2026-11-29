// abyssal_priest — first-person front view: the celebrant of the drowned rite. A gaunt, drowned-pale priest in
// sodden vestments: a violet-black chasuble with a tarnished silver orphrey embroidered with waves, over a long
// stained alb; a tall mitre grown out of coral and fish bones (its silhouette: a split spire bristling with
// spines), lappets hanging. The eyes burn violet (emissive) and dark veins crawl from them; thin cephalopod
// barbels hang from the jaw. He carries an anchor-crozier — a rusted anchor crook on an iron-shod staff — with a
// deep-sea lure hanging from it on a chain, a ghost-teal light (emissive) that flares when he casts: hands raised,
// the lure blazing, then thrust at the camera. In melee he brings the crook down overhead. Living: bleeds fresh.
// Design units: 1 u = 1/100 world unit; crown 0.86, mitre tip 0.98.

import { fbm2, hash3 } from '../../../pixel/prng';
import { add3, B, deepen, lerp, lightOf, N, norm3, R, rot3, S, ST, sub3, T, toneOf, V, type Mat, type Painter, type Pt, type V3 } from './kit';
import { barnacles, chainLinks, drape, kelp, skinShade, sleeve, waterDrip } from './cloth';
import { SX, type Build, type Joints, type Side } from './rig';
import type { Ctx, HumanoidDef } from './humanoid';
import { mangle, stain } from './gore';

const BUILD: Build = { H: 86, head: 11.4, sw: 9.0, hw: 5, upper: 15, fore: 13.5, thigh: 21, shin: 20.5, stoop: 0.03, neckFwd: 1 };
const CHASUBLE: Mat = { ramp: 'violet', base: 1, shadow: 1, light: 1, soft: true };
const ALB: Mat = { ramp: 'stone', base: 4, shadow: 2, light: 1, soft: true };
const SILVER: Mat = { ramp: 'steel', base: 4, shadow: 2, light: 2, spec: true };
const PALE: Mat = { ramp: 'night', base: 6, shadow: 2, light: 2, spec: true };
const CORAL: Mat = { ramp: 'flesh', base: 2, shadow: 1, light: 1 };
const IRON: Mat = { ramp: 'steel', base: 2, shadow: 1, light: 2, spec: true };

function hpt(J: Joints, l: V3): V3 {
  const [hp, hr, hy] = J.headRot;
  return add3(J.head, rot3(l, hp, hr, hy));
}

const wear = (u: number, v: number): number => (fbm2(u * 0.08, v * 0.06, 17) - 0.5) * 0.3;

function leg(p: Painter, J: Joints, s: Side, c: Ctx, cut?: V3): void {
  const knee = c.P(J.knee[s]);
  const ankle = c.P(J.ankle[s]);
  const toe = c.P(J.toe[s]);
  const sh = skinShade(p, PALE, 3 + s);
  if (cut) {
    const hip = c.P(J.hip[s]);
    const e = c.P(cut);
    p.limb(hip[0], hip[1], e[0], e[1], c.R(3.9, J.hip[s]), c.R(3.6, cut), sh);
    return;
  }
  p.limb(knee[0], knee[1], ankle[0], ankle[1], c.R(2.6, J.knee[s]), c.R(2, J.ankle[s]), sh);
  // black sandal straps over a pale foot
  const fy = Math.min(toe[1], -0.8);
  p.limb(ankle[0], ankle[1] + 0.5, toe[0], fy - 0.3, c.R(2.1, J.ankle[s]), c.R(1.8, J.toe[s]), sh);
  p.line(ankle[0] - 2, ankle[1] + 1.2, ankle[0] + 2, ankle[1] + 1.2, S[1]!);
  p.line(toe[0] - 1.8, fy - 1, toe[0] + 1.8, fy - 1.3, S[1]!);
  if (c.legMangled(s)) mangle(p, knee, ankle, c.R(2.4, J.knee[s]), 'fresh', c.frame, 3 + s);
}

/** The alb falls to the ankles; the chasuble's bell hangs over it to the knees, orphrey down its centre. */
function skirt(p: Painter, J: Joints, c: Ctx): void {
  const pel = c.P(J.pelvis);
  const crawl = J.posture === 'crawl';
  const kneel = J.posture === 'kneelL' || J.posture === 'kneelR';
  const waistY = pel[1] - 3;
  const hemFor = (s: Side): Pt => {
    const an = c.P(J.ankle[s]);
    const kn = c.P(J.knee[s]);
    let y = Math.max(an[1], kn[1]) - 4;
    if (kneel) y = Math.max(kn[1] + 2, -1);
    if (crawl) y = Math.min(-0.5, pel[1] + 8);
    if (!c.hasLeg(s)) y = lerp(pel[1], kn[1], 0.42) + 3;
    const x = crawl ? pel[0] + SX[s] * 13 : an[0] + SX[s] * 6;
    return [x, Math.min(y, -0.5)];
  };
  const hl = hemFor(0);
  const hr = hemFor(1);
  const alb: Pt[] = [[pel[0] - 9, waistY], [pel[0] + 9, waistY], [hr[0], hr[1] - 1.5]];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    alb.push([lerp(hr[0], hl[0], t), lerp(hr[1], hl[1], t) + (hash3(i, 7, 3) % 3) * 0.5 - Math.sin(t * Math.PI) * 1.2]);
  }
  alb.push([hl[0], hl[1] - 1.5]);
  const bottom = Math.max(hl[1], hr[1]);
  drape(p, alb, pel[0], 12, ALB, { folds: 6, pull: [pel[0], waistY - 4], seed: 5, top: waistY, bottom, wear });
  // mud and a brine tide-line on the alb hem
  p.tint(Math.min(hl[0], hr[0]) - 1, bottom - 7, Math.max(hl[0], hr[0]) + 1, bottom + 1, (u, v) => v > bottom - 5 + Math.sin(u * 0.7) * 1.2, (col) => deepen(col, 2));
  // the chasuble's lower bell
  const ch = lerp(waistY, bottom, crawl ? 0.6 : 0.55);
  const cw = 13;
  const bell: Pt[] = [[pel[0] - 10, waistY - 1], [pel[0] + 10, waistY - 1], [pel[0] + cw, ch - 2], [pel[0] + cw * 0.6, ch + 1.5], [pel[0], ch + 3], [pel[0] - cw * 0.6, ch + 1.5], [pel[0] - cw, ch - 2]];
  drape(p, bell, pel[0], 13, CHASUBLE, { folds: 4, pull: [pel[0], waistY - 6], seed: 8, top: waistY, bottom: ch, sheen: true, wear });
  // a darker, sodden hem band on the chasuble's bell
  p.tint(pel[0] - cw - 1, ch - 6, pel[0] + cw + 1, ch + 4, (u, v) => v > ch - 4 + Math.abs(u - pel[0]) * -0.25 + Math.sin(u * 0.9) * 0.6, (col) => deepen(col, 1));
  orphrey(p, pel[0], waistY - 1, ch + 2.6, 2.6, c);
  // tassels at the bell's points
  for (const sx of [-1, 1]) {
    const tx = pel[0] + sx * cw;
    p.line(tx, ch - 2, tx, ch + 2, ST[4]!);
    p.dot(tx, ch + 2.5, ST[6]!);
  }
  if (!crawl) for (let i = 0; i < 3; i++) waterDrip(p, lerp(hl[0], hr[0], 0.2 + i * 0.3), bottom + 0.5, c.frame + i * 3, i + 4, Math.max(2, -bottom));
}

/** The silver orphrey: a column of tarnished embroidery (wave chevrons, an eye of the deep) from y0 to y1. */
function orphrey(p: Painter, x: number, y0: number, y1: number, w: number, c: Ctx): void {
  p.polyU([[x - w, y0], [x + w, y0], [x + w * 0.9, y1], [x - w * 0.9, y1]], (px, py, u, v) => {
    const nx = (u - x) / w;
    const lv = lightOf(nx * 0.8, -0.2, Math.sqrt(Math.max(0, 1 - nx * nx * 0.6)));
    if (p.detail >= 1) {
      const ph = (v - y0) / 2.4;
      const chevron = Math.abs((ph % 1) - 0.5) * 2 - Math.abs(nx) * 0.55;
      if (Math.abs(nx) > 0.78) return toneOf(SILVER, lv - 0.6, px, py);
      if (chevron > 0.55 && chevron < 0.85) return toneOf(SILVER, lv + 0.3, px, py);
      return hash3(px, py, 6) % 7 === 0 ? T[2]! : toneOf({ ramp: 'violet', base: 2, shadow: 1, light: 1 }, lv, px, py);
    }
    return toneOf(SILVER, lv - 0.3, px, py);
  });
  void c;
}

function torso(p: Painter, J: Joints, c: Ctx): void {
  const s0 = c.P(J.shoulder[0]);
  const s1 = c.P(J.shoulder[1]);
  const nk = c.P(J.neck);
  const pel = c.P(J.pelvis);
  const waistY = pel[1] - 3;
  const cx = (s0[0] + s1[0]) / 2;
  const pts: Pt[] = [
    [s0[0] - 2, s0[1] + 2.8],
    [lerp(s0[0], nk[0], 0.55), nk[1] + 0.6],
    [nk[0] - 3.5, nk[1] - 0.8],
    [nk[0] + 3.5, nk[1] - 0.8],
    [lerp(s1[0], nk[0], 0.55), nk[1] + 0.6],
    [s1[0] + 2, s1[1] + 2.8],
    [s1[0] + 2.2, lerp(s1[1], waistY, 0.6)],
    [pel[0] + 10, waistY + 0.5],
    [pel[0] - 10, waistY + 0.5],
    [s0[0] - 2.2, lerp(s0[1], waistY, 0.6)],
  ];
  drape(p, pts, cx, 12, CHASUBLE, { folds: 3, pull: [cx, nk[1]], seed: 2, top: nk[1], bottom: waistY, sheen: true, wear });
  // the stole: two bands hanging from the neck either side of the orphrey, folded, fringed, darker crevices beside
  for (const sx of [-1, 1]) {
    const a: Pt = [nk[0] + sx * 3.2, nk[1] + 0.5];
    const b: Pt = [pel[0] + sx * 5.6, waistY + 14];
    const band: Pt[] = [[a[0] - 1.3, a[1]], [a[0] + 1.3, a[1]], [b[0] + 1.6, b[1]], [b[0] - 1.6, b[1]]];
    p.poly([[a[0] - 2, a[1]], [a[0] + 2, a[1]], [b[0] + 2.4, b[1]], [b[0] - 2.4, b[1]]], () => V[0]!);
    drape(p, band, (a[0] + b[0]) / 2, 2.2, { ramp: 'violet', base: 2, shadow: 1, light: 2, soft: true }, { folds: 1, seed: sx + 3, top: a[1], bottom: b[1], sheen: true });
    for (let i = 0; i < 4; i++) p.line(b[0] - 1.2 + i * 0.8, b[1], b[0] - 1.2 + i * 0.8, b[1] + 1.6, ST[4]!);
    p.poly([[b[0] - 1.5, b[1] - 4], [b[0] + 1.5, b[1] - 4], [b[0], b[1] - 1.5]], ST[5]!);
  }
  // high collar of the alb (amice) and the orphrey down the chest
  p.limb(nk[0] - 4, nk[1] + 0.5, nk[0] + 4, nk[1] + 0.5, 1.5, 1.5, (nx, ny, nz, _t, x, y) => toneOf(ALB, lightOf(nx, ny, nz), x, y));
  orphrey(p, (nk[0] + pel[0]) / 2, nk[1] + 1.5, waistY + 0.5, 2.6, c);
  // the yoke of the orphrey across the shoulders
  if (p.detail >= 1) {
    for (const s of [0, 1] as const) {
      const sh = s === 0 ? s0 : s1;
      p.limb(nk[0] + SX[s] * 2, nk[1] + 2.5, sh[0] - SX[s] * 2, sh[1] + 2, 1.1, 1, (nx, ny, nz, _t, x, y) => toneOf(SILVER, lightOf(nx, ny, nz) - 0.2, x, y));
    }
    // a reliquary of a drowned saint's finger on a chain
    const rx = cx + 5.5;
    const ry = lerp(nk[1], waistY, 0.5);
    chainLinks(p, [nk[0] + 3, nk[1] + 1.5], [rx, ry - 2], 0.4, 0.7, false);
    p.blob(rx, ry, 1.3, 2, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.4 ? T[5]! : lightOf(nx, ny, nz) > 0 ? T[3]! : T[1]!));
    p.line(rx, ry - 1, rx, ry + 1.2, B[4]!);
    barnacles(p, s1[0] - 2, s1[1] + 2.5, 1.8, p.detail >= 2 ? 4 : 2, 41);
  }
}

function arm(p: Painter, J: Joints, s: Side, c: Ctx, cut?: V3): void {
  const sh = c.P(J.shoulder[s]);
  const el = c.P(J.elbow[s]);
  const wr = c.P(J.wrist[s]);
  if (cut) {
    const e = c.P(cut);
    sleeve(p, sh, e, c.R(3.4, J.shoulder[s]), c.R(3.2, cut), CHASUBLE, s);
    return;
  }
  sleeve(p, sh, el, c.R(3.4, J.shoulder[s]), c.R(2.9, J.elbow[s]), CHASUBLE, s);
  const dir = norm3(sub3(J.wrist[s], J.elbow[s]));
  const cuffEnd = add3(J.wrist[s], [dir[0] * -1.2, dir[1] * -1.2, dir[2] * -1.2]);
  const ce = c.P(cuffEnd);
  sleeve(p, el, ce, c.R(2.9, J.elbow[s]), c.R(3.6, cuffEnd), CHASUBLE, s + 2);
  // the alb's tight white cuff
  p.limb(ce[0], ce[1], wr[0], wr[1], c.R(1.7, cuffEnd), c.R(1.5, J.wrist[s]), (nx, ny, nz, _t, x, y) => toneOf(ALB, lightOf(nx, ny, nz), x, y));
  // long pale hand, long dark nails, a heavy ring
  const hand = add3(J.wrist[s], [dir[0] * 2.4, dir[1] * 2.4, dir[2] * 2.4]);
  const hp = c.P(hand);
  const hr = c.R(1.9, hand);
  const sk = skinShade(p, PALE, 7 + s);
  p.blob(hp[0], hp[1], hr, hr * 1.15, (nx, ny, nz, x, y) => sk(nx, ny, nz, 0, x, y));
  const grip = s === 0 && c.armOk(0);
  const palmOut = s === 1 && c.pose === 'cast' && c.frame >= 7 && c.frame <= 8;
  if (palmOut) {
    // the release: the palm turned to the camera, five long fingers splayed (it grows with the perspective)
    const pr = hr * 1.35;
    p.blob(hp[0], hp[1], pr, pr * 1.1, (nx, ny, nz, x, y) => sk(nx, ny, nz, 0, x, y));
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i - 2) * 0.42 + (i === 0 ? -0.35 : 0);
      const L = pr * (i === 0 ? 1.4 : i === 2 ? 2.3 : 2);
      const fx = hp[0] + Math.cos(a) * L;
      const fy = hp[1] + Math.sin(a) * L;
      p.limb(hp[0] + Math.cos(a) * pr * 0.6, hp[1] + Math.sin(a) * pr * 0.6, fx, fy, pr * 0.24, pr * 0.16, sk);
      p.dot(fx, fy, S[1]!);
    }
    p.dot(hp[0], hp[1], N[3]!);
  } else if (!grip) {
    const d2 = c.P(add3(hand, [dir[0] * 5, dir[1] * 5, dir[2] * 5]));
    for (let i = 0; i < 4; i++) {
      const spread = (i - 1.5) * 0.24;
      const cs = Math.cos(spread);
      const sn = Math.sin(spread);
      const fx = hp[0] + ((d2[0] - hp[0]) * cs - (d2[1] - hp[1]) * sn);
      const fy = hp[1] + ((d2[0] - hp[0]) * sn + (d2[1] - hp[1]) * cs);
      p.limb(hp[0], hp[1], fx, fy, hr * 0.3, hr * 0.22, sk);
      p.dot(fx, fy, S[1]!);
    }
  }
  if (p.detail >= 2) p.dot(hp[0] + SX[s] * hr * 0.4, hp[1] - hr * 0.3, T[6]!);
  // casting: the empty hand smoulders with violet glow
  if (palmOut) {
    p.glow(() => {
      const R0 = hr * (c.frame === 7 ? 3.4 : 4.6);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        p.line(hp[0] + Math.cos(a) * R0 * 0.6, hp[1] + Math.sin(a) * R0 * 0.6, hp[0] + Math.cos(a) * R0, hp[1] + Math.sin(a) * R0, i % 2 ? V[5]! : V[6]!);
      }
    });
  }
  if (s === 1 && c.pose === 'cast' && c.frame >= 2 && c.frame <= 6) {
    p.glow(() => {
      const r = hr * (1.6 + (c.frame % 2) * 0.3);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + c.frame;
        p.dot(hp[0] + Math.cos(a) * r, hp[1] + Math.sin(a) * r, i % 3 === 0 ? V[6]! : V[5]!);
      }
    });
  }
  if (c.armMangled(s)) mangle(p, el, wr, c.R(2.6, J.elbow[s]), 'fresh', c.frame, 7 + s);
}

function head(p: Painter, J: Joints, c: Ctx): void {
  const H = (l: V3) => c.P(hpt(J, l));
  const k = c.proj.k(J.head[2]);
  const sk = skinShade(p, PALE, 11);
  const hc = H([0, 0, 0]);
  // lappets of the mitre hanging behind the ears
  for (const sx of [-1, 1]) {
    const a = H([sx * 4.2, -2, -2]);
    p.limb(a[0], a[1], a[0] + sx * 0.6, a[1] + 11 * k, 1.1 * k, 1.3 * k, (nx, ny, nz, _t, x, y) => toneOf(CHASUBLE, lightOf(nx, ny, nz), x, y));
    p.dot(a[0] + sx * 0.6, a[1] + 11.5 * k, ST[5]!);
  }
  // gaunt skull-like face: hollow temples and cheeks
  p.region(hc[0] - 6 * k, hc[1] - 7 * k, hc[0] + 6 * k, hc[1] + 7 * k, (u, v) => {
    const ny = (v - hc[1]) / (5.6 * k);
    const half = 3.9 * k * (ny > 0 ? 1 - ny * ny * 0.45 : Math.sqrt(Math.max(0, 1 - ny * ny * 0.85)));
    return ny >= -1 && ny <= 1.05 && Math.abs(u - hc[0]) <= half;
  }, (x, y, u, v) => {
    const nx = (u - hc[0]) / (3.9 * k);
    const ny = (v - hc[1]) / (5.6 * k);
    const hollow = ny > 0.05 && ny < 0.6 && Math.abs(nx) > 0.45 ? -0.55 : 0;
    const nz = Math.sqrt(Math.max(0, 1 - nx * nx * 0.9));
    const col = sk(nx, ny * 0.7, nz + hollow, 0, x, y);
    return ny < -0.25 && ny > -0.75 ? deepen(col, 1) : col; // the mitre's brim shadow
  });
  // brow ridge and nose
  const nose = H([0.2, 1, 4.6]);
  p.limb(nose[0], nose[1] - 2.2 * k, nose[0] + 0.3, nose[1] + 0.6 * k, 0.5 * k, 0.7 * k, sk);
  p.dot(nose[0] + 0.6 * k, nose[1] + 0.8 * k, N[2]!);
  // violet burning eyes in deep sockets, veins crawling out
  for (const s of [0, 1] as const) {
    const e = H([SX[s] * 1.75, -0.6, 3.9]);
    p.blob(e[0], e[1], 1.6 * k, 1.25 * k, (nx, ny) => (ny < -0.35 ? N[2]! : N[1]!));
    if (c.eye[s] !== 'ok') continue;
    if (p.detail >= 1) {
      p.polyline([[e[0] + SX[s] * 1.2 * k, e[1] + 0.3 * k], [e[0] + SX[s] * 2.1 * k, e[1] + 1.4 * k], [e[0] + SX[s] * 2.4 * k, e[1] + 2.8 * k]], V[2]!);
      p.polyline([[e[0], e[1] - 1 * k], [e[0] + SX[s] * 0.8 * k, e[1] - 2.2 * k]], V[2]!);
    }
    // hollow sockets with a pinpoint violet glint deep inside (brighter while he casts)
    p.blob(e[0], e[1] + 0.1 * k, 1.1 * k, 0.8 * k, () => S[0]!);
    p.glow(() => {
      p.dot(e[0] + SX[s] * 0.15, e[1] + 0.1, V[6]!);
      if (c.pose === 'cast' && c.frame >= 2 && c.frame <= 8) p.dot(e[0] + SX[s] * 0.15 + 1 / p.s, e[1] + 0.1, V[5]!);
    });
  }
  // thin lips pressed; barbels hang from the jaw and sway
  if (!c.jaw) {
    const m = H([0, 3.4, 3.8]);
    p.line(m[0] - 1.6 * k, m[1], m[0] + 1.6 * k, m[1] + 0.2 * k, V[1]!);
    if (J.jawOpen > 0.5) p.blob(m[0], m[1] + 0.6 * k, 1.2 * k, J.jawOpen * 0.9 * k, () => S[0]!);
    const sway = Math.sin(c.phase * Math.PI * 2) * 0.8;
    for (let i = 0; i < 5; i++) {
      const bx = m[0] + (i - 2) * 1 * k;
      const by = m[1] + 1.4 * k;
      const L = (3.5 + (i % 2) * 2 + (i === 2 ? 2 : 0)) * k;
      p.chain([[bx, by], [bx + sway * 0.5 + (i - 2) * 0.3, by + L * 0.5], [bx + sway + (i - 2) * 0.5, by + L]], 0.4 * k, 0.18 * k, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.35 ? N[5]! : N[3]!), 0.5);
    }
  }
  // the mitre: a split coral spire bristling with spines and fish bones
  const base0 = H([-4.4, -4.6, 0.5]);
  const base1 = H([4.4, -4.6, 0.5]);
  const tipL = H([-1.2, -16.5, -0.5]);
  const tipR = H([1.6, -15, -0.5]);
  const notch = H([0.2, -10.5, 0.5]);
  p.polyU([base0, H([-4.8, -9.5, 0]), tipL, notch, tipR, H([4.9, -9, 0]), base1], (x, y, u, v) => {
    const nx = (u - hc[0]) / (5 * k);
    const lv = lightOf(nx + Math.sin(v * 1.4) * 0.25, -0.2, 0.8);
    const n = fbm2(u * 0.5, v * 0.5, 23);
    if (n > 0.66) return lv > 0.2 ? T[3]! : T[1]!; // algae
    if (hash3(x, y, 2) % 9 === 0) return B[1]!; // pores
    return toneOf(CORAL, lv * 1.1, x, y);
  });
  // spines: coral branches and fish ribs radiating
  const spine = (a: V3, b: V3, r: number) => {
    const pa = H(a);
    const pb = H(b);
    p.limb(pa[0], pa[1], pb[0], pb[1], r * k, r * 0.4 * k, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.3 ? B[5]! : B[3]!), 0.5);
  };
  spine([-4.6, -7, 0], [-8, -10.5, -1], 0.7);
  spine([-4.4, -10, 0], [-7.2, -14, -1], 0.55);
  spine([4.7, -7.5, 0], [8.2, -11.5, -1], 0.7);
  spine([4.4, -11, 0], [6.4, -14.6, -1], 0.5);
  spine([-1.2, -16, 0], [-2.2, -19, -1], 0.45);
  spine([1.6, -14.5, 0], [3.2, -17.5, -1], 0.4);
  // brim band with a dull gem
  p.limb(base0[0], base0[1], base1[0], base1[1], 1.1 * k, 1.1 * k, (nx, ny, nz, _t, x, y) => toneOf(SILVER, lightOf(nx, ny, nz) - 0.2, x, y));
  const gem = H([0, -6.5, 1]);
  p.blob(gem[0], gem[1], 1.1 * k, 1.3 * k, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.5 ? V[5]! : V[3]!));
  if (p.detail >= 1) barnacles(p, H([-2.8, -8, 0.5])[0], H([-2.8, -8, 0.5])[1], 1.5 * k, 3, 8);
}

/** The anchor-crozier: iron-shod staff, a rusted anchor crook, the lure lantern on a chain (emissive). */
function weapon(p: Painter, J: Joints, c: Ctx): void {
  const w = J.wrist[0];
  const up = c.pose === 'attack' ? norm3(sub3(J.weaponTip, w)) : c.pose === 'cast' ? norm3([-0.42, -1, 0.2]) : norm3([0.06, -1, 0.08]);
  const top = add3(w, [up[0] * 40, up[1] * 40, up[2] * 40]);
  const foot = add3(w, [up[0] * -22, up[1] * -22, up[2] * -22]);
  const a = c.P(foot);
  const b = c.P(top);
  p.limb(a[0], a[1], b[0], b[1], c.R(0.85, foot), c.R(0.8, top), (nx, ny, nz, t, x, y) => {
    const ring = Math.abs(t - 0.55) < 0.015 || Math.abs(t - 0.75) < 0.012;
    return ring ? toneOf(SILVER, lightOf(nx, ny, nz), x, y) : toneOf({ ramp: 'rust', base: 1, shadow: 1, light: 2 }, lightOf(nx, ny, nz) * 1.1, x, y);
  });
  // anchor crook: shank, stock, curved arms with flukes
  const k = c.proj.k(top[2]);
  const side: V3 = norm3([-up[1], up[0], 0]);
  const at = (along: number, across: number): Pt => c.P(add3(top, [up[0] * along + side[0] * across, up[1] * along + side[1] * across, up[2] * along]));
  const iron = (nx: number, ny: number, nz: number, _t: number, x: number, y: number) => {
    const v = lightOf(nx, ny, nz);
    if (hash3(x, y, 5) % 4 === 0) return v > 0.2 ? R[4]! : R[2]!;
    return toneOf(IRON, v, x, y);
  };
  const s0 = at(0, 0);
  const s1 = at(9, 0);
  p.limb(s0[0], s0[1], s1[0], s1[1], 1 * k, 0.9 * k, iron);
  const st0 = at(7.5, -4);
  const st1 = at(7.5, 4);
  p.limb(st0[0], st0[1], st1[0], st1[1], 0.7 * k, 0.7 * k, iron);
  // the arms of the anchor curving down from the crown, flukes
  const arc: Pt[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = (i / 8) * Math.PI;
    arc.push(at(1.5 - Math.sin(t) * 4.5, Math.cos(t) * 6));
  }
  p.chain(arc, 0.9 * k, 0.9 * k, iron);
  for (const sgn of [-1, 1]) {
    const f = at(1.5, sgn * 6);
    p.poly([f, at(4.2, sgn * 7.6), at(3, sgn * 4.8)], ST[3]!);
  }
  // the lure: a chain from the crook's tip, a glowing bulb (emissive), brighter while casting
  const crook = at(1.5, 6);
  const sway = Math.sin(c.phase * Math.PI * 2 + 1) * 1.5;
  const lureY = c.pose === 'attack' ? 3 : 7.5;
  const lure: Pt = [crook[0] + sway, crook[1] + lureY * k];
  chainLinks(p, crook, lure, 0.2, 0.8 * k, false);
  const charge = c.pose === 'cast' ? J.charge : 0.35;
  p.glow(() => {
    const r = (1.6 + charge * 1.2) * k;
    p.blob(lure[0], lure[1] + r * 0.6, r, r * 1.1, (nx, ny) => (nx * nx + ny * ny < 0.25 ? B[7]! : nx * nx + ny * ny < 0.6 ? T[7]! : T[6]!));
    if (c.pose === 'cast' && (c.frame === 7 || c.frame === 8)) {
      const R0 = r * (c.frame === 7 ? 3.2 : 4.6);
      for (let i = 0; i < 20; i++) {
        const ang = (i / 20) * Math.PI * 2;
        const rr = R0 * (0.8 + (hash3(i, c.frame, 3) % 5) * 0.08);
        p.line(lure[0] + Math.cos(ang) * rr * 0.55, lure[1] + r * 0.6 + Math.sin(ang) * rr * 0.55, lure[0] + Math.cos(ang) * rr, lure[1] + r * 0.6 + Math.sin(ang) * rr, i % 2 ? T[6]! : T[7]!);
      }
    }
    if (charge > 0.6) {
      // a halo ring of motes
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2 + c.frame * 0.5;
        const rr = r * (2.1 + (i % 2) * 0.4);
        p.dot(lure[0] + Math.cos(ang) * rr, lure[1] + r * 0.6 + Math.sin(ang) * rr, i % 3 ? T[6]! : T[7]!);
      }
    }
  });
  if (p.detail >= 1) kelp(p, at(8.5, -1.2)[0], at(8.5, -1.2)[1], 7 * k, 0.6 * k, c.frame, 9);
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
    eyes: [H([-1.75, -0.6, 3.9]), H([1.75, -0.6, 3.9])] as [Pt, Pt],
    eyeR: 1.05 * k,
    jaw: H([0, 3.2, 3.8]),
    jawW: 2.8 * k,
    neck: [nk[0], nk[1] - 0.5] as Pt,
    neckR: 3,
    belly: [pel[0], lerp(nk[1], waistY, 0.78)] as Pt,
    bellyW: 5.5,
    cuts: [
      [lerp(s0[0], s1[0], 0.3), lerp(nk[1], waistY, 0.35), 6],
      [lerp(s0[0], s1[0], 0.72), lerp(nk[1], waistY, 0.6), 6],
      [s0[0] + 1, s0[1] + 9, 5],
      [pel[0] + 4, waistY + 8, 6],
      [lerp(s0[0], s1[0], 0.55), lerp(nk[1], waistY, 0.15), 4],
      [s1[0], s1[1] + 11, 5],
    ] as const,
    box: [-30, -105, 30, 2] as const,
  };
}

export const ABYSSAL_PRIEST: HumanoidDef & { height: number; box: readonly [number, number, number, number] } = {
  id: 'abyssal_priest',
  height: 0.98,
  box: [-64, -132, 70, 8],
  build: BUILD,
  blood: 'fresh',
  style: 'overhead',
  weaponSide: 0,
  caster: true,
  idleOut: true,
  weaponLen: 30,
  armR: 3.2,
  legR: 3.8,
  leg,
  skirt,
  torso,
  arm,
  head,
  weapon,
  anchors,
  dropped(p, _J, c) {
    const k = c.proj.k(0);
    p.limb(-52, -2.5, 20, -3, 0.85 * k, 0.8 * k, (nx, ny, nz, _t, x, y) => toneOf({ ramp: 'rust', base: 1, shadow: 1, light: 2 }, lightOf(nx, ny, nz), x, y));
    p.chain([[20, -3], [24, -8], [28, -6], [29, -2]], 0.9 * k, 0.9 * k, (nx, ny, nz, _t, x, y) => toneOf(IRON, lightOf(nx, ny, nz), x, y));
    p.glow(() => p.blob(31, -2, 1.6 * k, 1.4 * k, (nx, ny) => (nx * nx + ny * ny < 0.3 ? T[7]! : T[5]!)));
  },
};
