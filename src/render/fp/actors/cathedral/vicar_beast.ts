// vicar_sanguis_beast: the Vicar's second phase (size 2, 1.5 world units). "His jaw lengthens around the laugh;
// the vestments split along the spine; what stands up out of them is still wearing his rings." A hulking, hunched
// wolf-thing: pale matted mane, mangy hide split over the ribs, rags of crimson and lace hanging from the
// shoulders and hips, digitigrade legs, long arms ending in ringed talons, the eye pectoral still at its throat.

import { noise3 } from '../../../pixel/prng';
import type { Frame } from './def';
import { furLimb, mane, tufts, wolfHead } from './fur';
import { hand, headBox, onTrunk, trunk, type Look } from './human';
import { humanoid, smear } from './humanoid';
import { K, M } from './mats';
import { add, along, lerp, type Pt } from './paint';
import { humanBuild } from './rig';
import { eyeSigil } from './vestments';

const build = { ...humanBuild(142, { bulk: 1.55, heads: 6.6 }), head: 21, headW: 10 };

/** Rag of crimson cloth (and lace) hanging from `a`, swaying. */
function rag(p: import('./paint').Painter, a: Pt, len: number, w: number, sway: number, seed: number): void {
  const b: Pt = [a[0] + sway * 2 + (noise3(seed, 1, 1) - 0.5) * 4, a[1] + len];
  p.cloth(M.soaked, [add(a, -w, 0), add(a, w, 0), add(b, w * 0.4, -len * 0.1), b, add(b, -w * 0.6, -len * 0.2)], { folds: 1, depth: 0.5, mid: 3, seed });
}

const look = (f: Frame): Look => ({
  skin: M.hide,
  sleeve: M.fur,
  trouser: M.fur,
  teeth: M.bone,
  fangs: true,
  back(p, sk) {
    // the split vestments trailing from the back, and the mane behind the head
    const [s0, s1] = sk.sh;
    p.cloth(M.crimson, [add(s0, -4, -6), add(s1, 4, -6), [s1[0] + 18 + sk.sway * 3, -10], [lerp(s0[0], s1[0], 0.6), -2], [s0[0] - 16 + sk.sway * 3, -14]], { folds: 4, depth: 0.8, fan: 0.9, mid: 3, seed: 9 });
    if (f.gore.head !== 'severed') {
      const { x, y, hw } = headBox(sk);
      mane(p, [x, y + 6], hw * 2.6, hw * 2.4, M.hide, 5);
    }
  },
  leg(p, sk, _f, i) {
    // digitigrade: thigh, a backward-bent shin, a long hock to the paw
    const s = i === 0 ? -1 : 1;
    const h = sk.hip[i];
    const k = sk.kn[i];
    const a = sk.an[i];
    const hock: Pt = along(k, a, 0.55, -s * 4);
    furLimb(p, h, k, 10, 7, { mat: M.fur, seed: 11 + i });
    p.limb(M.fur, k, hock, 6, 4.2, { mid: 3 });
    p.limb(M.hide, hock, a, 4, 3.2, { mid: 3 });
    // paw with toes and claws
    p.ball(M.fur, a[0] + s * 1.5, a[1] + 2, 6, 3.4, { mid: 3 });
    for (let t = 0; t < 4; t++) {
      const tx = a[0] + s * 1.5 - 4 + t * 2.7;
      p.limb(M.bone, [tx, a[1] + 3.5], [tx + (t - 1.5) * 0.6, a[1] + 6], 0.9, 0.2, { mid: 4 });
    }
  },
  skirt(p, sk) {
    // rags of the cassock and a strip of lace at the hips
    const n = 6;
    for (let k = 0; k < n; k++) {
      const q = onTrunk(sk, 0.05, (k / (n - 1) - 0.5) * sk.b.hipW * 2.2);
      rag(p, q, 18 + noise3(k, 2, 2) * 16, 3.2, sk.sway, k);
    }
  },
  torso(p, sk) {
    const pts = trunk(sk, { neck: 9, chest: sk.b.chest * 1.15, waist: sk.b.waist * 0.95, hip: sk.b.hipW * 0.9, shoulderUp: 8 });
    p.cloth(M.fur, pts, { folds: 7, depth: 0.5, mid: 3, cyl: 1.1, seed: 8 });
    // shingled clumps of matted fur, rows overlapping downward, paler on the lit shoulder
    if (f.detail >= 1) {
      const rows = f.detail >= 2 ? 7 : 4;
      for (let r = 0; r < rows; r++) {
        const t = 0.96 - (r / rows) * 0.8;
        const half = lerp(sk.b.chest * 1.1, sk.b.waist * 0.9, r / rows);
        const n = f.detail >= 2 ? 7 : 4;
        for (let k = 0; k < n; k++) {
          const off = ((k + (r % 2) * 0.5) / n - 0.5) * 2 * half;
          const q = onTrunk(sk, t, off);
          const j = noise3(r, k, 13);
          const lit = off < 0 ? 1 : 0;
          const tip = add(q, (noise3(k, r, 14) - 0.5) * 2, 6 + j * 4);
          p.limb(M.fur, q, along(q, tip, 0.5), 2.2, 1.5, { mid: 2 + lit, bounce: false });
          p.limb(M.fur, along(q, tip, 0.5), tip, 1.5, 0.2, { mid: 3 + lit + (j > 0.6 ? 1 : 0) });
        }
      }
    }
    // mange: the hide split over the ribs, red meat and rib bones showing
    const r0 = onTrunk(sk, 0.62, sk.b.chest * 0.38);
    // the chest torn open where the vestments split: a dark cavity, meat lips, the ribs bridging it
    p.fill(K.void, [add(r0, -8, -12), add(r0, 1, -14), add(r0, 9, -9), add(r0, 10, 4), add(r0, 6, 13), add(r0, -3, 12), add(r0, -9, 5)]);
    p.ball(M.meat, r0[0] + 1, r0[1] + 1, 6, 9, { mid: 1, bounce: false });
    for (const [a, b] of [[[-8, -12], [1, -14]], [[1, -14], [9, -9]], [[9, -9], [10, 4]], [[10, 4], [6, 13]], [[6, 13], [-3, 12]], [[-3, 12], [-9, 5]], [[-9, 5], [-8, -12]]] as const)
      p.limb(M.meat, add(r0, a[0], a[1]), add(r0, b[0], b[1]), 1.6, 1.4, { mid: 3 });
    for (let k = 0; k < 4; k++) {
      // ribs arching round the flank under the split hide
      const q = onTrunk(sk, 0.74 - k * 0.085, sk.b.chest * 0.38);
      p.limb(M.bone, add(q, -6, 1.5), add(q, -1, -1), 0.9, 0.8, { mid: 4 });
      p.limb(M.bone, add(q, -1, -1), add(q, 5, 0.5), 0.8, 0.6, { mid: 3 });
    }
    p.limb(M.hide, add(r0, -9, -11), add(r0, -8, 11), 1.6, 1.2, { mid: 4 });
    p.limb(M.hide, add(r0, 8, -10), add(r0, 9, 10), 1.4, 1.0, { mid: 2 });
    const wound = onTrunk(sk, 0.4, -sk.b.chest * 0.32);
    p.ball(M.meat, wound[0], wound[1], 3.5, 6, { mid: 3, rot: 0.3 });
    p.line(M.blood[5]!, add(wound, -1, -5), add(wound, 1, 5));
    // chest fur tufts and the belly
    tufts(p, onTrunk(sk, 0.95, -6), onTrunk(sk, 0.3, -3), 4, 1, { mat: M.hide, seed: 4 });
    tufts(p, onTrunk(sk, 0.95, 6), onTrunk(sk, 0.3, 3), 4, -1, { mat: M.hide, seed: 5 });
    // the eye pectoral still at its throat, on a strained chain
    const pc = onTrunk(sk, 0.86, 0);
    p.line(M.gilt[4]!, add(sk.chest, -7, 2), add(pc, 0, -4), add(sk.chest, 7, 2));
    p.ball(M.gilt, pc[0], pc[1], 4.2, 4.8, { mid: 4, gloss: true });
    eyeSigil(p, pc, 3.2, { glow: true });
  },
  head(p, sk, fr) {
    const { x, y, hw } = headBox(sk);
    return wolfHead(p, x, y + 2, hw * 1.15, { fur: M.hide, eye: K.eyeGold, jaw: Math.max(sk.jaw, 0.25), snout: 0.6, torn: 1 }, fr.gore.eye);
  },
  arm(p, sk, fr, i) {
    const s = i === 0 ? -1 : 1;
    const sh = sk.sh[i];
    const e = sk.el[i];
    const w = sk.wr[i];
    p.limb(M.fur, add(sh, -s * 3, -2), e, 9.5, 7.5, { mid: 3 });
    tufts(p, add(sh, -s * 3, -2), e, 8.5, -s, { mat: M.fur, seed: 20 + i });
    p.limb(M.hide, e, w, 7.5, 5, { mid: 3 });
    tufts(p, e, w, 6, -s, { mat: M.hide, seed: 30 + i, n: 4 });
    // a lace cuff torn round the forearm
    if (fr.detail >= 1) p.limb(M.linen, along(e, w, 0.55), along(e, w, 0.7), 6, 5.5, { mid: 3 });
    hand(p, w, sk.hand[i], sk.b.hand * 1.25 * sk.handS[i], 'talon', M.hide, s, { nails: M.bone, rings: true });
    // shoulder mane
    tufts(p, add(sh, -s * 9, -4), add(sh, s * 6, 2), 5, -1, { mat: M.hide, seed: 40 + i, len: 7 });
  },
});

export const VICAR_BEAST = humanoid({
  id: 'vicar_sanguis_beast',
  height: 1.5,
  build,
  caster: true,
  box: [-110, -175, 110, 10],
  moonRim: true,
  style: {
    w: 0,
    attack: 'claw',
    cast: 'scream',
    block: 'arms',
    // the Cleric-Beast's hunch: one ringed claw dragging by the knee, the other raised before the chest
    base: { bow: 0.42, nod: -0.25, jaw: 0.3, hip: -2.5, turn: 0.18, lean: -0.06, arm: [{ a: 0.22, b: -0.25, w: 0.15, fu: 1.05 }, { a: 0.95, b: 2.05, fu: 0.8, fl: 0.9, s: 1.15, w: -0.3 }], leg: [{ a: 0.22, b: 0.25, fl: 0.85 }, { a: 0.3, b: 0.35, fl: 0.8 }] },
    restless: 1.3,
  },
  look,
  over(p, sk, f, clip, at) {
    if (f.pose === 'attack' && clip.impact !== undefined && (f.frame === clip.impact || f.frame === clip.impact + 1)) {
      for (const i of [0, 1] as const) {
        if (f.gore.arm[i] !== 'ok') continue;
        smear(p, (fr) => at(fr).hand[i], f.frame - 1, f.frame, 8, { body: M.blood[5]!, hot: K.glint });
      }
    }
    // breath steaming from the jaws
    if (f.gore.head === 'ok' && f.pose !== 'dead') {
      const { x, y } = headBox(sk);
      const t = (f.tMs % 1200) / 1200;
      p.disc(M.hair[1]!, x + 4 + t * 6, y + 14 - t * 8, 2 + t * 4, 1.5 + t * 2);
    }
  },
});
