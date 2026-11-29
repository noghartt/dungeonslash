// executioner: the Cathedral's headsman, an elite of eight heads with shoulders two heads wide. Black leather hood
// with a mantle and eye holes, a bare ruddy chest crossed by a bandolier, a blood-black butcher's apron, heavy
// boots; a headsman's axe in the right hand and a chain with a hook dragging from the left. Chops two-handed.

import { noise3 } from '../../../pixel/prng';
import type { Frame } from './def';
import { anatomy, arm, headBox, leg, neck, onTrunk, trunk, type HeadMarks, type Look } from './human';
import { grip, handAngle, humanoid, smear } from './humanoid';
import { K, M } from './mats';
import { add, along, c, lerp, type Painter, type Pt } from './paint';
import { humanBuild, type Pose, type Skel } from './rig';
import { rivets, spatter, stain, stitches } from './detail';

const build = humanBuild(93, { bulk: 1.32, heads: 8 });

/** A chain of alternating links from `a` to `b` sagging by `sag`, with an optional hook at the end. */
export function chain(p: Painter, a: Pt, b: Pt, sag: number, link: number, o: { hook?: boolean; mat?: typeof M.iron } = {}): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(2, Math.ceil(len / (link * 1.6)));
  const m = o.mat ?? M.iron;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const x = lerp(a[0], b[0], t);
    const y = lerp(a[1], b[1], t) + 4 * sag * t * (1 - t);
    if (i % 2 === 0) p.ball(m, x, y, link * 0.5, link * 0.8, { mid: 4, gloss: true });
    else p.ball(m, x, y, link * 0.25, link * 0.75, { mid: 3 });
    if (p.detail >= 2 && i % 2 === 0) p.disc(K.void, x, y, link * 0.18, link * 0.4);
  }
  if (o.hook) {
    const [x, y] = b;
    p.limb(m, [x, y], [x, y + link * 2.2], link * 0.32, link * 0.3, { mid: 4, gloss: true });
    p.limb(m, [x, y + link * 2.2], [x + link * 1.6, y + link * 2.8], link * 0.3, link * 0.26, { mid: 4, gloss: true });
    p.limb(m, [x + link * 1.6, y + link * 2.8], [x + link * 2.1, y + link * 1.6], link * 0.26, link * 0.08, { mid: 5, gloss: true });
    p.dot(K.dried, x + link * 1.4, y + link * 2.9);
  }
}

/** Headsman's axe: ash haft wrapped in leather, iron langets, a broad bearded blade crusted with blood. */
export function axe(p: Painter, g: Pt, ang: number, len0: number, o: { side: number; fore?: number }): void {
  const fore = o.fore ?? 1;
  const len = len0 * fore;
  const dx = Math.cos(ang);
  const dy = Math.sin(ang);
  const wide = len0 * (1 + (1 - fore) * 0.4);
  const butt: Pt = [g[0] - dx * len * 0.22, g[1] - dy * len * 0.22];
  const top: Pt = [g[0] + dx * len * 0.78, g[1] + dy * len * 0.78];
  p.limb(M.leather, butt, top, len * 0.028, len * 0.024, { mid: 4 });
  // grip wrap
  for (let i = 0; i < 4; i++) {
    const a = along(butt, top, 0.02 + i * 0.045);
    p.limb(M.darkLeather, a, along(butt, top, 0.045 + i * 0.045), len * 0.034, len * 0.034, { mid: 3 });
  }
  p.ball(M.iron, butt[0], butt[1], len * 0.04, len * 0.04, { mid: 4 });
  // langets
  p.limb(M.iron, along(butt, top, 0.72), along(butt, top, 0.98), len * 0.034, len * 0.03, { mid: 4, gloss: true });
  // the blade: hung off the side away from the body (o.side), bearded down toward the hand
  const nx = -dy * o.side;
  const ny = dx * o.side;
  const at = (t: number, off: number): Pt => [butt[0] + dx * len * t + nx * wide * off, butt[1] + dy * len * t + ny * wide * off];
  const blade: Pt[] = [at(0.97, 0.02), at(1.0, 0.16), at(0.99, 0.3), at(0.93, 0.38), at(0.82, 0.4), at(0.68, 0.36), at(0.62, 0.28), at(0.7, 0.18), at(0.76, 0.03)];
  // dark forged cheek (steel 2–3), a lighter flat toward the light, the honed bevel only along the edge
  p.fill(M.steel[2]!, blade);
  p.fill(M.steel[3]!, [at(0.97, 0.03), at(1.0, 0.16), at(0.98, 0.26), at(0.86, 0.3), at(0.76, 0.2), at(0.77, 0.05)]);
  p.fill(M.steel[5]!, [at(0.99, 0.3), at(0.93, 0.38), at(0.82, 0.4), at(0.68, 0.36), at(0.67, 0.33), at(0.8, 0.36), at(0.92, 0.345)]);
  p.line(c('steel', 8), at(0.98, 0.33), at(0.9, 0.39), at(0.78, 0.4));
  // rust blooms on the cheek
  if (p.detail >= 1) {
    for (let k = 0; k < 4; k++) {
      const q = at(0.72 + noise3(k, 1, 4) * 0.22, 0.08 + noise3(k, 2, 4) * 0.2);
      p.disc(k % 2 ? M.leather[3]! : M.leather[2]!, q[0], q[1], len * 0.012, len * 0.01);
    }
  }
  // the lug: an iron socket where the head is wedged on, two rivets
  p.fill(M.iron[3]!, [at(0.74, -0.04), at(0.98, -0.04), at(0.98, 0.06), at(0.74, 0.06)]);
  p.line(M.iron[5]!, at(0.74, -0.04), at(0.98, -0.04));
  p.dot(M.steel[6]!, ...at(0.8, 0.01));
  p.dot(M.steel[6]!, ...at(0.92, 0.01));
  // blood caked on the edge and dripping down the cheek of the blade
  // a band of old blood along the bit, thinning into runs down the cheek, one wet glint
  const edge: Pt[] = [at(0.96, 0.33), at(0.9, 0.37), at(0.82, 0.385), at(0.74, 0.37), at(0.68, 0.345)];
  for (let k = 0; k + 1 < edge.length; k++) {
    p.stroke(M.blood[1]!, len * 0.016, edge[k]!, edge[k + 1]!);
    p.stroke(M.blood[2]!, len * 0.008, edge[k]!, edge[k + 1]!);
  }
  for (let k = 0; k < 4; k++) {
    const a = edge[k]!;
    const run = len * (0.04 + noise3(k, 7, 4) * 0.07);
    p.stroke(k % 2 ? M.blood[2]! : M.blood[3]!, len * 0.006, a, [a[0] + 0.3, a[1] + run]);
    p.disc(M.blood[2]!, a[0] + 0.3, a[1] + run, len * 0.008, len * 0.01);
  }
  p.dot(c('blood', 6), ...edge[2]!);
  if (p.detail >= 2) {
    // forge marks and a nick in the edge
    p.line(M.steel[1]!, at(0.92, 0.12), at(0.84, 0.22));
    p.line(M.steel[4]!, at(0.9, 0.12), at(0.83, 0.2));
    p.fill(M.steel[1]!, [at(0.88, 0.395), at(0.86, 0.36), at(0.84, 0.398)]);
  }
}

function hood(p: Painter, sk: Skel, f: Frame): HeadMarks {
  const { x, y, hd, hw } = headBox(sk);
  const m = M.black;
  // mantle over the shoulders, cut in tongues
  const [s0, s1] = sk.sh;
  const r = sk.b.rArm[0];
  const mantle: Pt[] = [
    [x - hw * 1.1, y + hd * 0.1],
    [x + hw * 1.1, y + hd * 0.1],
    [s1[0] + r * 1.5, s1[1] + r * 0.4],
    [s1[0] + r * 1.1, s1[1] + r * 2.2],
    [s1[0] - r * 0.3, s1[1] + r * 1.6],
    [lerp(s1[0], x, 0.5), s1[1] + r * 2.6],
    [x, sk.chest[1] + r * 2.4],
    [lerp(s0[0], x, 0.5), s0[1] + r * 2.6],
    [s0[0] + r * 0.3, s0[1] + r * 1.6],
    [s0[0] - r * 1.1, s0[1] + r * 2.2],
    [s0[0] - r * 1.5, s0[1] + r * 0.4],
  ];
  p.cloth(m, mantle, { folds: 4, depth: 0.5, mid: 4, cyl: 1.1 });
  if (f.detail >= 2) {
    // stitched seam round the mantle
    for (let i = 3; i < 8; i++) {
      const a = mantle[i]!;
      const b = mantle[i + 1]!;
      for (let k = 1; k < 4; k++) p.dot(M.leather[4]!, lerp(a[0], b[0], k / 4), lerp(a[1], b[1], k / 4) - 1);
    }
  }
  // the hood: a leather sack over a blunt cone
  const tip: Pt = [x + hw * 0.15, y - hd * 0.82];
  p.cloth(m, [
    tip,
    [x + hw * 0.8, y - hd * 0.55],
    [x + hw * 1.12, y + hd * 0.05],
    [x + hw * 1.05, y + hd * 0.55],
    [x + hw * 0.5, y + hd * 0.72],
    [x - hw * 0.5, y + hd * 0.72],
    [x - hw * 1.05, y + hd * 0.55],
    [x - hw * 1.12, y + hd * 0.05],
    [x - hw * 0.75, y - hd * 0.6],
  ], { folds: 2, depth: 0.4, mid: 4, cyl: 1.2 });
  // centre seam, stitched
  p.line(M.black[2]!, tip, [x + hw * 0.08, y - hd * 0.1], [x, y + hd * 0.7]);
  stitches(p, [tip, [x + hw * 0.08, y - hd * 0.1], [x, y + hd * 0.7]], M.leather[3]!, 1.6);
  if (f.detail >= 2) for (let k = 0; k < 5; k++) p.dot(M.leather[3]!, x + hw * 0.12 - k * hw * 0.02, y - hd * 0.7 + k * hd * 0.25);
  // eye holes, ragged, and the eyes inside glinting
  const ey = y + hd * 0.02;
  const eyes: [Pt, Pt] = [
    [x - hw * 0.45 + sk.face * hw * 0.3, ey],
    [x + hw * 0.45 + sk.face * hw * 0.3, ey],
  ];
  const er = hw * 0.22;
  for (const [i, e] of eyes.entries()) {
    p.disc(K.ink, e[0], e[1], er * 1.5, er * 0.85);
    p.line(M.black[5]!, [e[0] - er * 1.4, e[1] - er * 0.9], [e[0] + er * 1.4, e[1] - er * 0.95]);
    if (f.gore.eye[i] === 'intact') {
      p.disc(M.ruddy[3]!, e[0], e[1] + er * 0.1, er * 0.9, er * 0.45);
      p.dot(M.bone[5]!, e[0] - er * 0.3, e[1]);
      p.dot(K.void, e[0] + er * 0.1, e[1]);
    }
  }
  // breathing creases at the mouth
  const my = y + hd * 0.38;
  p.line(M.black[2]!, [x - hw * 0.35, my], [x + hw * 0.35, my + hd * 0.01]);
  if (f.detail >= 1) p.line(M.black[5]!, [x - hw * 0.3, my + hd * 0.05], [x + hw * 0.2, my + hd * 0.05]);
  return { eyes, er, mouth: [x, my], mw: hw * 0.42, mh: hd };
}

const look = (f: Frame): Look => ({
  skin: M.ruddy,
  trouser: M.darkLeather,
  leg(p, sk, _f, i) {
    leg(p, sk, i, { mat: M.darkLeather, boot: M.black, thick: 1.05 });
    // boot cuffs and iron toe caps
    const a = sk.an[i];
    p.limb(M.black, add(a, 0, -sk.b.shin * 0.38), add(a, 0, -sk.b.shin * 0.3), sk.b.rLeg[1] * 1.25, sk.b.rLeg[1] * 1.25, { mid: 4 });
    p.ball(M.iron, sk.toe[i][0], sk.toe[i][1] - 0.4, 2, 1.3, { mid: 4, gloss: true });
  },
  torso(p, sk) {
    neck(p, sk, M.ruddy, sk.b.headW * 0.62);
    p.cloth(M.ruddy, trunk(sk, { neck: sk.b.headW * 0.75, chest: sk.b.chest * 1.05 }), { mid: 4, cyl: 1 });
    anatomy(p, sk, M.ruddy, { lean: 0.1, bulk: 1.1, gut: true, hair: M.black });
    // the belly roll's crease and the navel's shadow, the traps rising to the hood
    const bc = onTrunk(sk, 0.12, 0);
    p.line(M.ruddy[2]!, add(bc, -sk.b.waist * 0.9, -1), add(bc, 0, 0.6), add(bc, sk.b.waist * 0.9, -1));
    for (const s of [-1, 1]) p.limb(M.ruddy, add(sk.chest, s * 3, -1), add(sk.sh[s < 0 ? 0 : 1], -s * 2, -1), 2.6, 2.2, { mid: 4 });
    // old floggings stapled shut with iron
    if (f.detail >= 1) {
      for (const [t, off, len] of [[0.82, 0.45, 9], [0.7, 0.6, 7], [0.5, -0.5, 6]] as const) {
        const a = onTrunk(sk, t, off * sk.b.chest);
        const b = add(a, -len * 0.35, len);
        p.line(M.ruddy[1]!, a, b);
        p.line(M.ruddy[5]!, add(a, 0.5, 0.3), add(b, 0.5, 0.3));
        if (f.detail >= 2) for (let k = 1; k < 3; k++) p.line(M.iron[4]!, add(along(a, b, k / 3), -1, 0), add(along(a, b, k / 3), 1, 0));
      }
    }
    spatter(p, onTrunk(sk, 0.75, sk.b.chest * 0.2), [0.4, 0.9], 14, 20, 9);
    spatter(p, onTrunk(sk, 0.85, -sk.b.chest * 0.6), [-0.3, 1], 8, 14, 10, true);
    // bandolier across the chest with iron rings
    const a = add(sk.sh[0], 2, -1);
    const b = onTrunk(sk, 0.3, sk.b.waist * 1.1);
    p.limb(M.darkLeather, a, b, 2.3, 2.3, { mid: 4 });
    for (let k = 1; k < 4; k++) {
      const q = along(a, b, k / 4);
      p.ball(M.iron, q[0], q[1], 1.5, 1.5, { mid: 4, gloss: true });
      p.disc(M.darkLeather[2]!, q[0], q[1], 0.6, 0.6);
    }
  },
  skirt(p, sk) {
    // butcher's apron from the waist to below the knees, blood-black, belted
    const top = onTrunk(sk, 0.32);
    const kn = Math.max(sk.kn[0][1], sk.kn[1][1]);
    const w0 = sk.b.waist * 1.25;
    const hem = kn + sk.b.shin * 0.35;
    const pts: Pt[] = [
      add(top, -w0, 0),
      add(top, w0, 0),
      [sk.kn[1][0] + 3, hem],
      [lerp(sk.kn[0][0], sk.kn[1][0], 0.5), hem + 1.5],
      [sk.kn[0][0] - 3, hem],
    ];
    p.cloth(M.darkLeather, pts, { folds: 2, depth: 0.5, mid: 4, fan: 0.4 });
    stitches(p, [add(pts[0]!, 1, 1), add(pts[4]!, 1, -1)], M.leather[4]!, 2);
    stitches(p, [add(pts[1]!, -1, 1), add(pts[2]!, -1, -1)], M.leather[3]!, 2);
    stain(p, [lerp(sk.kn[0][0], sk.kn[1][0], 0.3), hem - 6], 4, 1, 5);
    // dried and fresh blood down the apron
    p.fill(K.clot, [add(top, -w0 * 0.6, 4), add(top, w0 * 0.4, 3), [sk.kn[1][0] - 1, hem - 2], [sk.kn[0][0] + 2, hem - 4]]);
    p.fill(K.dried, [add(top, -w0 * 0.2, 6), add(top, w0 * 0.25, 5), [lerp(sk.kn[0][0], sk.kn[1][0], 0.6), hem - 8], [lerp(sk.kn[0][0], sk.kn[1][0], 0.35), hem - 12]]);
    rivets(p, add(top, -w0 * 0.9, 3), [sk.kn[0][0] - 2, hem - 2], 5);
    rivets(p, add(top, w0 * 0.9, 3), [sk.kn[1][0] + 2, hem - 2], 5);
    // belt with a ring of keys and a hook
    p.limb(M.black, add(top, -w0 * 1.05, -1), add(top, w0 * 1.05, -1), 2.2, 2.2, { mid: 4 });
    p.ball(M.iron, top[0] + 2, top[1] - 1, 2.2, 2.0, { mid: 4, gloss: true });
    p.disc(M.black[1]!, top[0] + 2, top[1] - 1, 1, 0.9);
    const ring = add(top, w0 * 0.75, 3 + sk.sway * 0.5);
    p.ball(M.iron, ring[0], ring[1], 2, 2, { mid: 4 });
    p.disc(M.darkLeather[3]!, ring[0], ring[1], 1.1, 1.1);
    if (f.detail >= 1) for (let k = 0; k < 3; k++) p.limb(M.iron, add(ring, -1 + k, 1.5), add(ring, -1.5 + k * 1.2, 5), 0.5, 0.4, { mid: 5 });
  },
  head(p, sk, fr) {
    return hood(p, sk, fr);
  },
  arm(p, sk, fr, i) {
    arm(p, sk, i, { skin: M.ruddy, bare: true, hand: 'fist', bracer: M.darkLeather, thick: 1.15 });
    if (fr.pose === 'dead' || fr.pose === 'dying') return;
    const twoHanded = (fr.pose === 'attack' && fr.frame >= 1 && fr.frame <= 9) || fr.pose === 'block';
    if (i === 0) axe(p, grip(sk, 0), handAngle(sk, 0), 74, { side: -1 });
    else if (!twoHanded || fr.gore.arm[0] !== 'ok') {
      const g = grip(sk, 1);
      chain(p, g, [g[0] + 3 + sk.sway, -2], 2 + sk.sway * 0.5, 2.4, { hook: true });
    }
  },
});

export const EXECUTIONER = humanoid({
  id: 'executioner',
  height: 1.0,
  build,
  caster: false,
  box: [-70, -165, 75, 8],
  moonRim: true,
  style: {
    w: 0,
    attack: 'chop',
    cast: 'raise',
    block: 'haft',
    base: { hip: -1.2, turn: 0.1, nod: 0.1, arm: [{ a: 0.2, b: 0.25, w: Math.PI + 0.25 }, { a: 0.22, b: 0.05 }], leg: [{ a: 0.12 }, { a: 0.1 }] },
    restless: 0.7,
  },
  adjust(pose, frame, p) {
    // the axe follows the forearm in the swing and lies across the body in the guard
    if ((pose === 'attack' && frame >= 1 && frame <= 11) || pose === 'block' || pose === 'cast') {
      // the recovery brings the haft back upright over two frames
      const w = pose === 'block' ? 0.1 : pose === 'cast' ? Math.PI : frame === 10 ? 1.4 : frame === 11 ? 2.5 : 0;
      const arm = [{ ...(p.arm?.[0] ?? {}), w }, { ...(p.arm?.[1] ?? {}) }] as const;
      return { ...p, arm } as Pose;
    }
    return p;
  },
  look,
  over(p, sk, f, clip, at) {
    if (f.pose === 'attack' && clip.impact !== undefined && f.frame === clip.impact - 1 && f.gore.arm[0] === 'ok') {
      // the blade sweeps in front of the body toward the viewer: its arc is foreshortened in depth, an ellipse
      // squashed below the hands, from over the right shoulder round to the follow-through
      const g = grip(sk, 0);
      const a0 = handAngle(at(f.frame - 1), 0);
      let a1 = handAngle(at(f.frame), 0);
      while (a1 > a0 - 0.2) a1 -= Math.PI * 2;
      const tip = (fr: number) => {
        const t = fr - (f.frame - 1);
        const a = a0 + (a1 - a0) * t;
        const r = 64;
        const dy = Math.sin(a) * r;
        return [g[0] + Math.cos(a) * r, g[1] + (dy > 0 ? dy * 0.4 : dy)] as Pt;
      };
      smear(p, tip, f.frame - 1, f.frame, 10);
    }
  },
});
