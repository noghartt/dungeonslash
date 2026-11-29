// vicar_sanguis (human form): shepherd of the Crimson Cathedral, thirty years on the good blood. Gaunt and stooped,
// long white hair under a tall mitre, a fur-collared crimson mantle sweeping the floor, a lace surplice over a
// soaked cassock, the stole of the eye. Right hand: a censer breathing embers; left hand: the chalice.

import type { Frame } from './def';
import { arm, face, leg, neck, onTrunk, robe, trunk, type Look } from './human';
import { grip, humanoid, smear } from './humanoid';
import { K, M } from './mats';
import { add, along, lerp, type Pt } from './paint';
import { humanBuild, type Skel } from './rig';
import { censer, chalice, eyeSigil, lace, mitre, smoke, stole } from './vestments';
import { band, spatter } from './detail';

const build = humanBuild(88, { bulk: 0.98, lank: 0.9 });

/** Where the censer bowl hangs (pendulum in idle, flung along the arm in the swing). */
function bowlOf(sk: Skel, f: Frame): Pt {
  const g = grip(sk, 0);
  const L = 17;
  let a: number;
  if (f.pose === 'attack' && f.frame >= 2 && f.frame <= 8) {
    // chain taut along the forearm's swing
    const w = sk.wr[0];
    const h = sk.hand[0];
    a = Math.atan2(h[0] - w[0], h[1] - w[1]);
  } else a = Math.sin((f.tMs / 1000) * Math.PI * 1.4) * 0.22 + sk.sway * 0.05;
  return [g[0] + Math.sin(a) * L, g[1] + Math.cos(a) * L];
}

const look = (f: Frame): Look => {
  const cloth = M.crimson;
  return {
    skin: M.skin,
    sleeve: M.linen,
    trouser: M.black,
    robeMat: M.soaked,
    back(p, sk) {
      // the mantle: falls from the shoulders to the floor behind, flaring
      const [s0, s1] = sk.sh;
      const r = sk.b.rArm[0];
      p.cloth(cloth, [
        add(s0, -r * 0.5, -r * 1.2),
        add(s1, r * 0.5, -r * 1.2),
        add(s1, r * 2.8, sk.b.H * 0.35),
        [s1[0] + r * 4.2 + sk.sway * 2, -0.5],
        [lerp(s0[0], s1[0], 0.5) + sk.sway, 0.5],
        [s0[0] - r * 4.2 + sk.sway * 2, -0.5],
        add(s0, -r * 2.8, sk.b.H * 0.35),
      ], { folds: 5, depth: 0.7, fan: 0.8, mid: 4, seed: 4 });
      band(p, [add(s0, -r * 2.8, sk.b.H * 0.35), [s0[0] - r * 4.2 + sk.sway * 2, -1.5]], 1.3);
      band(p, [add(s1, r * 2.8, sk.b.H * 0.35), [s1[0] + r * 4.2 + sk.sway * 2, -1.5]], 1.3);
      // its gilt-edged lining shows at the hem
      p.line(M.gilt[3]!, [s0[0] - r * 4.2 + sk.sway * 2, -1], [lerp(s0[0], s1[0], 0.5) + sk.sway, 0], [s1[0] + r * 4.2 + sk.sway * 2, -1]);
      // long white hair down the back
      const { head } = sk;
      p.cloth(M.hair, [
        add(head, -sk.b.headW * 1.15, -1),
        add(head, sk.b.headW * 1.15, -1),
        add(head, sk.b.headW * 1.5, sk.b.head * 1.3),
        add(head, -sk.b.headW * 1.5, sk.b.head * 1.3),
      ], { folds: 5, depth: 0.6, mid: 3, seed: 7 });
    },
    leg(p, sk, _f, i) {
      leg(p, sk, i, { mat: M.black, boot: M.darkLeather });
    },
    skirt(p, sk) {
      // soaked cassock to the floor, a lace surplice to the knees
      robe(p, sk, M.soaked, { top: 0.3, flare: 5, lift: 1, folds: 5, seed: 5, mid: 3 });
      const top = onTrunk(sk, 0.42, 0);
      const kneeY = Math.max(sk.kn[0][1], sk.kn[1][1]) + 3;
      const x0 = sk.kn[0][0] - 8 + sk.sway;
      const x1 = sk.kn[1][0] + 8 + sk.sway;
      p.cloth(M.linen, [add(top, -sk.b.waist * 1.2, 0), add(top, sk.b.waist * 1.2, 0), [x1, kneeY], [lerp(x0, x1, 0.5), kneeY + 1.5], [x0, kneeY]], { folds: 6, depth: 0.7, fan: 0.9, mid: 3, seed: 2 });
      lace(p, [[x0, kneeY], [lerp(x0, x1, 0.5), kneeY + 1.5], [x1, kneeY]], 1.1);
      spatter(p, add(top, 0, 4), [0.25, 1], 10, 16, 8);
      // the surplice drinks the blood from below
      p.fill(M.blood[2]!, [[x0 + 2, kneeY - 6], [lerp(x0, x1, 0.4), kneeY - 9], [lerp(x0, x1, 0.55), kneeY - 2], [x0 + 1, kneeY - 1]]);
    },
    torso(p, sk) {
      neck(p, sk, M.skin, sk.b.headW * 0.36);
      p.cloth(M.linen, trunk(sk, { chest: sk.b.chest * 1.05, waist: sk.b.waist * 1.15, hip: sk.b.hipW * 1.1 }), { folds: 4, depth: 0.5, mid: 3, seed: 3 });
      stole(p, sk, 2, onTrunk(sk, 0.0)[1] + 18, 2.6, cloth);
      // fur collar over the mantle's shoulders
      const [s0, s1] = sk.sh;
      for (let k = 0; k <= 8; k++) {
        const q = along(add(s0, -2, -2), add(s1, 2, -2), k / 8);
        const dy = -Math.sin((k / 8) * Math.PI) * 2.5;
        p.ball(M.hide, q[0], q[1] + dy + 2, 3.2, 2.6, { mid: 4 });
      }
      // pectoral: the eye on a chain
      const pc = onTrunk(sk, 0.62, 0);
      p.line(M.gilt[3]!, add(sk.chest, -4, 1), add(pc, 0, -2.5), add(sk.chest, 4, 1));
      p.ball(M.gilt, pc[0], pc[1], 3, 3.4, { mid: 4, gloss: true });
      eyeSigil(p, pc, 2.4, { glow: true });
    },
    head(p, sk, fr) {
      return face(p, sk, fr, { skin: M.skin, gaunt: 0.9, age: 1, eyes: 'glow', glow: K.eyeGold, mouth: fr.pose === 'cast' || fr.pose === 'attack' ? 'fangs' : 'grim', bloodMouth: true, hair: M.hair, hairStyle: 'long', tears: false });
    },
    crown(p, sk) {
      mitre(p, sk, { cloth: M.linen, tall: 1.35, lappets: true });
    },
    arm(p, sk, fr, i) {
      arm(p, sk, i, { skin: M.skin, sleeve: M.linen, bell: 1.8, hand: i === 0 ? 'fist' : 'claw', nails: M.bone, rings: true });
      // crimson cuffs
      const w = sk.wr[i];
      p.limb(cloth, add(along(sk.el[i], w, 0.8), 0, 1), add(w, 0, 2), sk.b.rArm[2] * 2.6, sk.b.rArm[2] * 3.0, { mid: 4 });
      if (fr.pose === 'dead' || fr.pose === 'dying') return;
      if (i === 0) censer(p, grip(sk, 0), bowlOf(sk, fr), 3.4, fr.tMs);
      else chalice(p, add(grip(sk, 1), 0, -1), 10, { hot: fr.pose === 'cast' });
    },
  };
};

export const VICAR_SANGUIS = humanoid({
  id: 'vicar_sanguis',
  height: 1.08,
  build,
  caster: true,
  box: [-62, -125, 62, 8],
  style: {
    w: 0,
    attack: 'swing',
    cast: 'offer',
    block: 'arms',
    base: { bow: 0.14, nod: 0.25, tilt: -0.05, hip: 1, turn: 0.08, arm: [{ a: 0.22, b: 0.35 }, { a: 0.35, b: 1.75 }], leg: [{ a: 0.05 }, { a: 0.1 }] },
    restless: 0.6,
  },
  look,
  over(p, sk, f, clip, at) {
    if (f.pose === 'dead' || f.pose === 'dying' || f.gore.arm[0] !== 'ok') return;
    smoke(p, bowlOf(sk, f), f.tMs, 3.4);
    if (f.pose === 'attack' && clip.impact !== undefined && (f.frame === clip.impact - 1 || f.frame === clip.impact)) {
      smear(p, (fr) => bowlOf(at(fr), { ...f, frame: Math.round(fr) }), f.frame - 1, f.frame, 7, { body: M.gilt[5]!, hot: K.ember });
    }
    if (f.pose === 'cast' && f.frame >= 4 && f.frame <= 9 && f.gore.arm[1] === 'ok') {
      const c = add(grip(sk, 1), 0, -12);
      const k = f.frame <= 7 ? (f.frame - 3) / 4 : 1 - (f.frame - 7) / 3;
      p.glow(() => {
        p.disc(M.blood[4]!, c[0], c[1], 3 + 4 * k, 3 + 4 * k);
        p.disc(M.blood[6]!, c[0], c[1], 1.5 + 2.5 * k, 1.5 + 2.5 * k);
        p.disc(K.glint, c[0], c[1], 0.8 + k, 0.8 + k);
      });
    }
  },
});
