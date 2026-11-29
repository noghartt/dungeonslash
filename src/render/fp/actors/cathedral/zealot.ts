// flagellant_zealot: a penitent of the procession. A tall sackcloth capirote wound with a crown of thorns, eye
// holes rimmed red; an emaciated bare torso flayed in crossing welts that never close; chains and a padlock round
// the waist over a ragged sackcloth kilt; bloodied knees and a barbed cilice; a scourge of knotted thongs tipped
// with hooks. Wails in ecstasy (cast) and lashes overhead (attack).

import { noise3 } from '../../../pixel/prng';
import type { Frame } from './def';
import { chain } from './executioner';
import * as gore from './gore';
import { anatomy, arm, headBox, leg, neck, onTrunk, robe, trunk, type HeadMarks, type Look } from './human';
import { grip, humanoid, smear } from './humanoid';
import { K, M } from './mats';
import { add, along, lerp, type Painter, type Pt } from './paint';
import { humanBuild, type Skel } from './rig';
import { spatter, stain, stitches, tear } from './detail';

const build = humanBuild(84, { bulk: 0.88, lank: 0.85 });

/** The scourge: a leather-wrapped grip and knotted thongs with hooks, trailing `trail` (unit vector). */
function scourge(p: Painter, g: Pt, trail: Pt, len: number, tMs: number, seed: number): void {
  const n = 6;
  const tl = Math.hypot(trail[0], trail[1]) || 1;
  const tx = trail[0] / tl;
  const ty = trail[1] / tl;
  p.limb(M.leather, add(g, -tx * len * 0.12, -ty * len * 0.12), add(g, tx * len * 0.16, ty * len * 0.16), 1.1, 1.0, { mid: 4 });
  const root = add(g, tx * len * 0.18, ty * len * 0.18);
  for (let i = 0; i < n; i++) {
    const spread = (i / (n - 1) - 0.5) * 0.7;
    const sw = Math.sin(tMs / 260 + i * 1.3 + seed) * 0.06;
    const cs = Math.cos(spread + sw);
    const sn = Math.sin(spread + sw);
    const dx = tx * cs - ty * sn;
    const dy = tx * sn + ty * cs;
    const l = len * (0.8 + noise3(i, seed, 2) * 0.35);
    const mid = add(root, dx * l * 0.5 + spread * 2, dy * l * 0.5 + 2);
    const end = add(root, dx * l, dy * l + 3);
    p.limb(M.leather, root, mid, 0.42, 0.36, { mid: 3 });
    p.limb(M.leather, mid, end, 0.36, 0.3, { mid: 3 });
    if (p.detail >= 2) p.dot(M.leather[5]!, mid[0], mid[1]);
    // hook
    p.limb(M.iron, end, add(end, dx * 1.6 + 0.8, dy * 1.6), 0.5, 0.2, { mid: 5, gloss: true });
    p.dot(K.fresh, end[0], end[1] + 0.6);
  }
}

/** Where the thongs trail: hanging (idle), streaming behind the stroke (attack). */
function trailOf(sk: Skel, f: Frame): Pt {
  if (f.pose === 'attack' && f.frame >= 1 && f.frame <= 8) {
    const w = sk.wr[0];
    const h = sk.hand[0];
    return [h[0] - w[0], h[1] - w[1] + (f.frame >= 5 ? 0.6 : -0.2)];
  }
  return [0.15 + sk.sway * 0.05, 1];
}

/** Welts: crossing lash wounds over a bare trunk, some fresh (wet), most clotted. */
function welts(p: Painter, sk: Skel, f: Frame): void {
  const n = f.detail >= 2 ? 9 : f.detail >= 1 ? 5 : 3;
  for (let k = 0; k < n; k++) {
    const t0 = 0.95 - noise3(k, 1, 7) * 0.7;
    const o0 = (noise3(k, 2, 7) - 0.5) * sk.b.chest * 2;
    const a = onTrunk(sk, t0, o0);
    const b = onTrunk(sk, t0 - 0.12 - noise3(k, 3, 7) * 0.1, o0 + (noise3(k, 4, 7) > 0.5 ? 1 : -1) * sk.b.chest * 0.8);
    const fresh = noise3(k, 5, 7) > 0.6;
    p.stroke(fresh ? K.fresh : K.dried, 0.55, a, b);
    p.line(fresh ? K.glint : K.pool, add(a, 0, -0.5), add(b, 0, -0.5));
    if (fresh && f.detail >= 1) gore.trickle(p, along(a, b, 0.6), 4 + noise3(k, 6, 7) * 5, { n: 1, seed: k, w: 0.32 });
  }
}

function capirote(p: Painter, sk: Skel, f: Frame): HeadMarks {
  const { x, y, hd, hw } = headBox(sk);
  const tall = 2.1;
  const tip: Pt = [x + sk.tilt * hd * 1.6 + sk.sway * 0.3, y - hd * (0.5 + tall)];
  // the cone
  p.cloth(M.sack, [tip, [x + hw * 1.08, y - hd * 0.3], [x + hw * 1.0, y + hd * 0.45], [x - hw * 1.0, y + hd * 0.45], [x - hw * 1.08, y - hd * 0.3]], { folds: 2, depth: 0.5, mid: 4, cyl: 1.1, drop: -0.3, seed: 3 });
  // the hood's skirt falls over the shoulders and chest
  const [s0, s1] = sk.sh;
  p.cloth(M.sack, [
    [x - hw * 1.0, y + hd * 0.3],
    [x + hw * 1.0, y + hd * 0.3],
    [s1[0] - 2, s1[1] - 1],
    [lerp(s1[0], x, 0.45), sk.chest[1] + hd * 0.35],
    [x + 1, sk.chest[1] + hd * 0.5],
    [lerp(s0[0], x, 0.45), sk.chest[1] + hd * 0.38],
    [s0[0] + 2, s0[1] - 1],
  ], { folds: 5, depth: 0.7, mid: 4, fan: 0.6, seed: 4 });
  // crown of thorns round the cone
  const cy = y - hd * 0.42;
  for (let k = 0; k < 3; k++) {
    const yy = cy + k * hd * 0.07;
    p.line(M.leather[2]!, [x - hw * 1.05, yy], [x - hw * 0.3, yy + hd * 0.05], [x + hw * 0.4, yy - hd * 0.03], [x + hw * 1.05, yy + hd * 0.02]);
  }
  if (f.detail >= 1) {
    for (let k = 0; k < 7; k++) {
      const tx = x - hw * 0.95 + k * hw * 0.32;
      const up = k % 2 ? -1 : 1;
      p.line(M.leather[4]!, [tx, cy + hd * 0.03], [tx + hw * 0.12, cy + hd * 0.03 + up * hd * 0.1]);
    }
    gore.trickle(p, [x - hw * 0.4, cy + hd * 0.1], hd * 0.3, { n: 1, seed: 9, w: 0.35 });
  }
  // eye holes, rimmed with old blood; the eyes inside wet and wide
  const eyes: [Pt, Pt] = [
    [x - hw * 0.42 + sk.face * hw * 0.3, y + hd * 0.02],
    [x + hw * 0.42 + sk.face * hw * 0.3, y + hd * 0.02],
  ];
  const er = hw * 0.24;
  for (const [i, e] of eyes.entries()) {
    // slits cut in the sackcloth, sunk in its shadow, a wet glint of an eye deep inside
    p.shadeDisc(e[0], e[1] - er * 0.2, er * 1.9, er * 1.3, -2);
    p.fill(K.ink, [add(e, -er * 1.3, -er * 0.15), add(e, er * 1.2, -er * 0.4), add(e, er * 1.1, er * 0.3), add(e, -er * 1.2, er * 0.35)]);
    p.line(K.dried, add(e, -er * 1.2, er * 0.5), add(e, er * 1.0, er * 0.45));
    if (f.gore.eye[i] === 'intact') p.dot(M.bone[3]!, e[0] - er * 0.2, e[1]);
  }
  // no mouth hole: the sackcloth is wet where he wails through it
  const my = y + hd * 0.32;
  const open = sk.jaw;
  p.shadeDisc(x, my + open * hd * 0.05, hw * 0.4, hd * 0.05 + open * hd * 0.06, -2);
  if (open > 0.3) p.disc(K.ink, x, my + hd * 0.05, hw * 0.18, hd * 0.03 + open * hd * 0.05);
  return { eyes, er, mouth: [x, my], mw: hw * 0.4, mh: hd };
}

const look = (f: Frame): Look => ({
  skin: M.ruddy,
  trouser: M.sack,
  robeMat: M.sack,
  leg(p, sk, _f, i) {
    leg(p, sk, i, { mat: M.ruddy, bare: true, skin: M.ruddy });
    // knees torn open from crawling the procession
    const k = sk.kn[i];
    p.ball(M.meat, k[0], k[1] + 0.5, 2.1, 1.8, { mid: 3 });
    gore.trickle(p, add(k, 0, 1.5), 7, { n: 2, spread: 1.2, seed: 20 + i, w: 0.35 });
    if (i === 1) {
      // barbed cilice round the left thigh
      const q = along(sk.hip[1], sk.kn[1], 0.45);
      p.limb(M.iron, add(q, -3.2, 0), add(q, 3.2, 0.5), 0.7, 0.7, { mid: 4 });
      if (f.detail >= 2) for (let t = 0; t < 4; t++) p.dot(M.steel[6]!, q[0] - 2.5 + t * 1.7, q[1] - 0.8 + (t % 2));
      p.dot(K.fresh, q[0], q[1] + 1.5);
    }
  },
  skirt(p, sk) {
    robe(p, sk, M.sack, { top: 0.22, flare: 2, lift: 0, folds: 4, rag: 4, seed: 6, mid: 4 });
    const hy = Math.max(sk.an[0][1], sk.an[1][1]) - 6;
    tear(p, [sk.kn[0][0] - 2, hy - 8], 2.2, M.ruddy[2]!, M.sack[5]!, 5);
    tear(p, [sk.kn[1][0] + 3, hy - 14], 1.6, K.void, M.sack[5]!, 6);
    stain(p, [lerp(sk.kn[0][0], sk.kn[1][0], 0.5), hy - 18], 2.6, 1, 7);
    stitches(p, [onTrunk(sk, 0.2, -sk.b.waist), [sk.kn[0][0] - 6, hy]], M.sack[1]!, 2.4);
  },
  torso(p, sk, fr) {
    neck(p, sk, M.ruddy, sk.b.headW * 0.4);
    p.cloth(M.ruddy, trunk(sk, { chest: sk.b.chest * 0.95, waist: sk.b.waist * 0.85 }), { mid: 4, cyl: 1 });
    anatomy(p, sk, M.ruddy, { lean: 0.9, bulk: 0.85 });
    welts(p, sk, fr);
  },
  front(p, sk) {
    // chains wound round the waist, a padlock at the front
    for (let k = 0; k < 2; k++) chain(p, onTrunk(sk, 0.24 - k * 0.06, -sk.b.waist * 1.15), onTrunk(sk, 0.24 - k * 0.06, sk.b.waist * 1.15), 1.2 + k * 0.6, 1.6);
    const lk = onTrunk(sk, 0.14, sk.b.waist * 0.3);
    p.ball(M.iron, lk[0], lk[1] + 2, 2, 2.2, { mid: 4, gloss: true });
    p.limb(M.iron, add(lk, -1.3, 0.5), add(lk, -1.3, -1), 0.4, 0.4, { mid: 3 });
    p.dot(K.void, lk[0], lk[1] + 2.4);
  },
  head(p, sk, fr) {
    return capirote(p, sk, fr);
  },
  arm(p, sk, fr, i) {
    arm(p, sk, i, { skin: M.ruddy, bare: true, hand: i === 0 ? 'fist' : 'claw', thick: 1.12 });
    if (fr.detail >= 1) {
      // welts on the arms too
      const q = along(sk.sh[i], sk.el[i], 0.5);
      p.stroke(K.dried, 0.45, add(q, -2, -1), add(q, 2, 1));
    }
    if (i === 0 && fr.pose !== 'dead' && fr.pose !== 'dying') scourge(p, grip(sk, 0), trailOf(sk, fr), 20, fr.tMs, 1);
    // a rosary of knucklebones in the other hand
    if (i === 1 && fr.pose === 'idle') {
      const g = grip(sk, 1);
      for (let k = 0; k < 6; k++) p.ball(M.bone, g[0] + Math.sin(k * 0.9) * 1.5, g[1] + 2 + k * 1.5, 0.7, 0.6, { mid: 4 });
    }
  },
});

export const FLAGELLANT_ZEALOT = humanoid({
  id: 'flagellant_zealot',
  height: 1.08,
  build,
  caster: false,
  box: [-62, -118, 62, 8],
  style: {
    w: 0,
    attack: 'lash',
    cast: 'scream',
    block: 'arms',
    base: { bow: 0.22, nod: 0.15, tilt: 0.12, hip: 1.8, turn: -0.1, arm: [{ a: 0.3, b: 0.5 }, { a: 0.25, b: 0.9 }], leg: [{ a: 0.08, b: 0.1 }, { a: 0.14, b: 0.15 }] },
    restless: 1.4,
  },
  look,
  over(p, sk, f, clip, at) {
    if (f.pose === 'attack' && clip.impact !== undefined && (f.frame === clip.impact - 1 || f.frame === clip.impact) && f.gore.arm[0] === 'ok') {
      smear(p, (fr) => {
        const s = at(fr);
        const g = grip(s, 0);
        const t = trailOf(s, { ...f, frame: Math.round(fr) });
        const l = Math.hypot(t[0], t[1]) || 1;
        return add(g, (t[0] / l) * 22, (t[1] / l) * 22);
      }, f.frame - 1, f.frame, 6, { body: M.leather[5]!, hot: M.bone[7]! });
      // blood flung off the hooks
      const tip = add(grip(sk, 0), 0, 0);
      spatter(p, tip, [0.8, 0.4], 10, 26, f.frame);
    }
    // the wail: spittle and blood from the slit
    if (f.pose === 'cast' && f.frame >= 3 && f.frame <= 7 && f.gore.head === 'ok') {
      const { x, y, hd } = headBox(sk);
      for (let k = 0; k < 4; k++) p.dot(K.fresh, x - 3 + k * 2, y + hd * 0.45 + ((f.tMs / 40 + k * 3) % 6));
    }
  },
});
