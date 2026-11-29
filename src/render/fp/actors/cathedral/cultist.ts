// blood_cultist: a parishioner of the Crimson Cathedral in a pointed crimson cowl and a ragged robe soaked dark at
// the hem, rope girdle with a votive of the weeping eye, bare bled-white forearms crossed with self-inflicted cuts,
// and the Vicar's curved sacrificial knife. Casts the dark chant: both hands raised round a clot of blood light.

import type { Frame } from './def';
import { arm, face, headBox, leg, neck, onTrunk, robe, trunk, type Look } from './human';
import { grip, handAngle, humanoid, smear } from './humanoid';
import { K, M } from './mats';
import { add, along, lerp, type Painter, type Pt } from './paint';
import { humanBuild, type Skel } from './rig';
import { band, spatter, stain, stitches, tear, wax } from './detail';

const build = humanBuild(85, { bulk: 0.94, lank: 0.95 });

/** Curved sacrificial knife: bone grip, brass guard, a crescent blade with a blood gutter. */
export function knife(p: Painter, at: Pt, ang: number, len: number, o: { bloody?: boolean } = {}): void {
  p.with({ pivot: at, angle: ang - Math.PI / 2, dx: 0, dy: 0 }, () => {
    const [x, y] = at;
    // grip runs back through the fist, blade forward (local +y)
    p.limb(M.bone, [x, y - len * 0.28], [x, y + len * 0.08], len * 0.07, len * 0.065, { mid: 4 });
    p.limb(M.gilt, [x - len * 0.13, y + len * 0.1], [x + len * 0.13, y + len * 0.1], len * 0.04, len * 0.04, { mid: 4, gloss: true });
    const blade: Pt[] = [
      [x - len * 0.06, y + len * 0.12],
      [x + len * 0.07, y + len * 0.12],
      [x + len * 0.12, y + len * 0.42],
      [x + len * 0.05, y + len * 0.68],
      [x - len * 0.12, y + len * 0.86],
      [x - len * 0.02, y + len * 0.6],
      [x + len * 0.0, y + len * 0.38],
    ];
    p.facet(M.steel, blade, 0.1);
    p.facet(M.steel, [blade[0]!, blade[6]!, blade[5]!, blade[4]!, [x - len * 0.04, y + len * 0.4]], 0.85);
    p.line(M.steel[7]!, [x + len * 0.06, y + len * 0.2], [x + len * 0.09, y + len * 0.42], [x + len * 0.03, y + len * 0.62]);
    if (o.bloody) {
      p.fill(K.fresh, [
        [x + len * 0.07, y + len * 0.48],
        [x + len * 0.05, y + len * 0.68],
        [x - len * 0.12, y + len * 0.86],
        [x - len * 0.02, y + len * 0.66],
      ]);
      p.dot(K.glint, x + len * 0.03, y + len * 0.62);
    }
  });
}

/** Pointed cowl behind the head (its back mass) and its rims framing the face. */
export function cowlBack(p: Painter, sk: Skel, m: typeof M.crimson, o: { peak?: number; slope?: number } = {}): void {
  const { x, y, hd, hw } = headBox(sk);
  const peak = o.peak ?? 1.0;
  const tip: Pt = [x + hw * 0.35 - sk.tilt * hd, y - hd * (0.55 + peak * 0.45)];
  const pts: Pt[] = [
    tip,
    [x + hw * 1.45, y - hd * 0.2],
    [x + hw * 1.6, y + hd * 0.55],
    [sk.sh[1][0] + sk.b.rArm[0] * 0.8, sk.sh[1][1] + sk.b.rArm[0] * 0.5],
    [sk.sh[0][0] - sk.b.rArm[0] * 0.8, sk.sh[0][1] + sk.b.rArm[0] * 0.5],
    [x - hw * 1.6, y + hd * 0.55],
    [x - hw * 1.4, y - hd * 0.25],
    [x - hw * 0.6, y - hd * 0.75],
  ];
  p.cloth(m, pts, { folds: 3, depth: 0.6, fan: 0.6, mid: 4 });
  // the dark inside of the cowl around the face
  p.disc(M.black[1]!, x + hw * 0.05, y + hd * 0.02, hw * 1.32, hd * 0.66);
  p.disc(M.black[2]!, x - hw * 0.2, y + hd * 0.08, hw * 1.0, hd * 0.55);
}

export function cowlFront(p: Painter, sk: Skel, m: typeof M.crimson, o: { peak?: number } = {}): void {
  const { x, y, hd, hw } = headBox(sk);
  const peak = o.peak ?? 1.0;
  const tip: Pt = [x + hw * 0.35 - sk.tilt * hd, y - hd * (0.55 + peak * 0.45)];
  // left and right rims of the opening, thick wool rolled over
  const left: Pt[] = [
    tip,
    [x - hw * 0.6, y - hd * 0.72],
    [x - hw * 1.42, y - hd * 0.22],
    [x - hw * 1.55, y + hd * 0.55],
    [x - hw * 1.2, y + hd * 0.72],
    [x - hw * 0.95, y + hd * 0.3],
    [x - hw * 0.98, y - hd * 0.15],
    [x - hw * 0.55, y - hd * 0.48],
    [x + hw * 0.1, y - hd * 0.6],
  ];
  const right: Pt[] = [
    tip,
    [x + hw * 1.0, y - hd * 0.45],
    [x + hw * 1.45, y - hd * 0.18],
    [x + hw * 1.6, y + hd * 0.55],
    [x + hw * 1.25, y + hd * 0.75],
    [x + hw * 0.98, y + hd * 0.3],
    [x + hw * 1.0, y - hd * 0.15],
    [x + hw * 0.55, y - hd * 0.5],
    [x + hw * 0.1, y - hd * 0.6],
  ];
  p.cloth(m, left, { folds: 2, depth: 0.5, mid: 5 });
  p.cloth(m, right, { folds: 2, depth: 0.5, mid: 3 });
  // collar drape under the chin, gathered
  const c = sk.chin;
  p.cloth(m, [
    [x - hw * 1.25, y + hd * 0.6],
    [c[0] - hw * 0.4, c[1] + hd * 0.1],
    [c[0] + hw * 0.4, c[1] + hd * 0.1],
    [x + hw * 1.3, y + hd * 0.6],
    [sk.sh[1][0] - sk.b.rArm[0] * 0.2, sk.sh[1][1] + sk.b.rArm[0] * 1.2],
    [c[0], c[1] + hd * 0.55],
    [sk.sh[0][0] + sk.b.rArm[0] * 0.2, sk.sh[0][1] + sk.b.rArm[0] * 1.2],
  ], { folds: 4, depth: 0.8, mid: 4 });
}

const look = (f: Frame): Look => {
  const crimson = M.crimson;
  return {
    skin: M.skin,
    sleeve: crimson,
    trouser: M.black,
    robeMat: crimson,
    back(p, sk) {
      if (f.gore.head !== 'severed') cowlBack(p, sk, crimson);
    },
    leg(p, sk, _f, i) {
      leg(p, sk, i, { mat: M.black, bare: true, skin: M.skin });
    },
    skirt(p, sk) {
      robe(p, sk, crimson, { top: 0.32, flare: 4, lift: 3.5, folds: 4, rag: 3, seed: 2, mid: 4, phase: 0.55 });
      // cloth bloused over the girdle: a lit roll above, a shadow band below
      const g0 = onTrunk(sk, 0.3, -sk.b.waist * 1.05);
      const g1 = onTrunk(sk, 0.3, sk.b.waist * 1.05);
      p.shade([g0, g1, add(g1, 0.5, 3.5), add(g0, -0.5, 3.5)], -1);
      // tarnished embroidered border above the soaked hem, tears and old stains in the wool
      const hy = Math.max(sk.an[0][1], sk.an[1][1]) + sk.b.rLeg[2] - 3.5 - 4;
      band(p, [[sk.kn[0][0] - 12, hy], [lerp(sk.kn[0][0], sk.kn[1][0], 0.5), hy + 1], [sk.kn[1][0] + 12, hy]], 1.1, { thread: M.gilt });
      tear(p, [sk.kn[1][0] + 2, hy - 9], 2.4, M.skin[2]!, M.crimson[4]!, 1);
      tear(p, [sk.kn[0][0] - 4, hy - 16], 1.8, K.void, M.crimson[4]!, 2);
      stain(p, [sk.kn[0][0] + 3, hy - 22], 4, 1, 3);
      // hem soaked dark: blood wicked up the wool
      const y0 = Math.max(sk.an[0][1], sk.an[1][1]) - 3.5;
      p.shade([
        [sk.kn[0][0] - 12, y0 - 7],
        [sk.kn[1][0] + 12, y0 - 9],
        [sk.kn[1][0] + 14, y0 + 6],
        [sk.kn[0][0] - 14, y0 + 6],
      ], -1);
    },
    torso(p, sk) {
      neck(p, sk, M.skin);
      p.cloth(crimson, trunk(sk, { chest: sk.b.chest * 1.18, waist: sk.b.waist * 1.12, hip: sk.b.hipW * 1.05 }), { folds: 3, depth: 0.6, fan: 0.3, mid: 4 });
      // the robe is open at the throat: a wedge of pale bled-white chest with cuts
      const t0 = onTrunk(sk, 0.98, 0);
      const t1 = onTrunk(sk, 0.66, 0);
      p.fill(M.skin[3]!, [add(t0, -2.4, -1), add(t0, 2.4, -1), add(t1, 0.6, 0), add(t1, -0.6, 0)]);
      p.shade([add(t0, 0.3, -1), add(t0, 2.4, -1), add(t1, 0.6, 0)], -1);
      if (f.detail >= 2) for (let k = 0; k < 3; k++) p.line(K.dried, add(t0, -1.6, 2 + k * 2.2), add(t0, 0.8, 2.6 + k * 2.2));
      spatter(p, add(t0, 0, -2), [0.2, 1], 9, 14, 4);
      // stole over the shoulders, tarnished gilt eye sigil
      for (const s of [-1, 1]) {
        const a = onTrunk(sk, 0.95, s * 3.2);
        const b = onTrunk(sk, 0.2, s * 3.8);
        p.limb(M.soaked, a, b, 1.8, 1.6, { mid: 3 });
        stitches(p, [add(a, 1.2, 0), add(b, 1.2, 0)], M.soaked[1]!, 2.2);
      }
      // candle wax hardened on the left shoulder of the stole
      wax(p, onTrunk(sk, 0.93, -4.2), 6, 3);
      if (f.detail >= 1) {
        const e = onTrunk(sk, 0.52, -3.6);
        p.ball(M.gilt, e[0], e[1], 1.5, 0.9, { mid: 4 });
        p.disc(K.void, e[0], e[1], 0.5, 0.5);
        p.dot(K.glint, e[0], e[1] + 0.9);
      }
    },
    front(p, sk) {
      // rope girdle with a hanging votive
      const l = onTrunk(sk, 0.33, -sk.b.waist * 1.1);
      const r = onTrunk(sk, 0.33, sk.b.waist * 1.1);
      p.limb(M.leather, l, r, 1.1, 1.1, { mid: 4 });
      if (f.detail >= 2) for (let k = 0; k < 6; k++) p.dot(M.leather[2]!, l[0] + ((r[0] - l[0]) * (k + 0.5)) / 6, l[1] + ((r[1] - l[1]) * (k + 0.5)) / 6);
      const knot = onTrunk(sk, 0.33, sk.b.waist * 0.4);
      p.limb(M.leather, knot, add(knot, 1 + sk.sway, 10), 0.8, 0.6, { mid: 3 });
      p.limb(M.leather, knot, add(knot, -1.5 + sk.sway, 8), 0.7, 0.6, { mid: 3 });
      const v = add(knot, 1 + sk.sway, 11.5);
      p.ball(M.gilt, v[0], v[1], 1.6, 2.0, { mid: 3 });
      p.disc(K.dried, v[0], v[1], 0.6, 0.45);
      // blood soaked down the front
      const s0 = onTrunk(sk, 0.6, -1);
      p.shade([s0, add(s0, 5, 2), add(s0, 4, 18), add(s0, -2, 22), add(s0, -3, 6)], -1);
    },
    head(p, sk, fr) {
      return face(p, sk, fr, { skin: M.skin, gaunt: 0.7, eyes: 'wild', mouth: fr.pose === 'cast' ? 'scream' : 'grim', bloodMouth: true, hoodShade: 2, ears: false });
    },
    crown(p, sk) {
      cowlFront(p, sk, crimson);
    },
    arm(p, sk, fr, i) {
      arm(p, sk, i, { skin: M.skin, sleeve: crimson, bell: 1.9, hand: i === 0 ? 'fist' : fr.pose === 'cast' ? 'open' : 'claw', handScale: i === 1 ? 0.82 : 1 });
      // self-inflicted cuts on the bared forearm
      if (fr.detail >= 2) {
        const e = sk.el[i];
        const w = sk.wr[i];
        for (let k = 0; k < 3; k++) {
          const q = along(e, w, 0.55 + k * 0.12);
          p.line(K.dried, add(q, -0.9, 0), add(q, 0.9, -0.4));
        }
      }
      if (i === 0 && fr.pose !== 'dead' && fr.pose !== 'dying') {
        // at the stab the blade points at the viewer: foreshortened to a short wedge under the fist
        const lunge = fr.pose === 'attack' && (fr.frame === 4 || fr.frame === 5);
        knife(p, grip(sk, 0), lunge ? Math.PI / 2 + 0.25 : handAngle(sk, 0), lunge ? 8 : 17, { bloody: true });
      }
    },
  };
};

export const BLOOD_CULTIST = humanoid({
  id: 'blood_cultist',
  height: 0.9,
  build,
  caster: true,
  style: {
    w: 0,
    attack: 'stab',
    cast: 'chant',
    block: 'weapon',
    base: { bow: 0.08, nod: 0.2, tilt: 0.07, hip: 1.6, turn: -0.12, arm: [{ a: 0.16, b: 0.6 }, { a: 0.1, b: 0.25 }], leg: [{ a: 0.02 }, { a: 0.14 }] },
    restless: 1.2,
  },
  look,
  over(p, sk, f, clip, at) {
    // dark chant: a clot of blood light between the raised hands
    if (f.pose === 'cast' && f.frame >= 3 && f.frame <= 9) {
      const c = along(sk.hand[0], sk.hand[1], 0.5);
      const k = f.frame <= 6 ? (f.frame - 2) / 4 : 1 - (f.frame - 6) / 4;
      p.glow(() => {
        p.disc(M.blood[3]!, c[0], c[1] - 2, 3.5 + 3 * k, 3.5 + 3 * k);
        p.disc(M.blood[5]!, c[0], c[1] - 2, 2.2 + 2 * k, 2.2 + 2 * k);
        p.disc(M.blood[6]!, c[0], c[1] - 2, 1 + k, 1 + k);
      });
    }
    if (f.pose === 'attack' && clip.impact !== undefined && (f.frame === clip.impact - 1 || f.frame === clip.impact) && f.gore.arm[0] === 'ok') {
      const tip = (fr: number) => {
        const s = at(fr);
        const a = handAngle(s, 0);
        const g = grip(s, 0);
        return [g[0] + Math.cos(a) * 15, g[1] + Math.sin(a) * 15] as Pt;
      };
      smear(p, tip, f.frame - 1, f.frame, 4);
    }
  },
});
