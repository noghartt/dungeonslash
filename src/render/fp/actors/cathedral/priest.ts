// crimson_priest: hears confession and prescribes bleeding. A gaunt old cleric in a black cassock under a crimson
// chasuble with a gilt orphrey cross of the eye, a short crimson mitre, a missal bound in red in his left hand and
// rings on the right that he raises to curse (cast: a blood bolt gathering above the ringed hand). His palms bleed.

import type { Frame } from './def';
import * as gore from './gore';
import { arm, face, leg, neck, onTrunk, robe, trunk, type Look } from './human';
import { grip, humanoid } from './humanoid';
import { K, M } from './mats';
import { add, lerp, type Pt } from './paint';
import { humanBuild } from './rig';
import { eyeSigil, lace, missal, mitre } from './vestments';
import { band, buttons, spatter } from './detail';

const build = humanBuild(84, { bulk: 0.92, lank: 0.88 });

const look = (f: Frame): Look => ({
  skin: M.skin,
  sleeve: M.black,
  trouser: M.black,
  robeMat: M.black,
  leg(p, sk, _f, i) {
    leg(p, sk, i, { mat: M.black, boot: M.darkLeather });
  },
  skirt(p, sk) {
    robe(p, sk, M.black, { top: 0.3, flare: 3, lift: 1, folds: 5, seed: 8, mid: 4 });
    // the chasuble: a crimson panel front, to the knees, its hem pointed
    const top = onTrunk(sk, 0.35, 0);
    const kneeY = Math.max(sk.kn[0][1], sk.kn[1][1]) + 1;
    const cx = lerp(sk.kn[0][0], sk.kn[1][0], 0.5) + sk.sway;
    const pts: Pt[] = [add(top, -sk.b.waist * 1.35, 0), add(top, sk.b.waist * 1.35, 0), [cx + 9, kneeY - 3], [cx, kneeY + 3], [cx - 9, kneeY - 3]];
    p.cloth(M.crimson, pts, { folds: 3, depth: 0.6, mid: 4, seed: 3 });
    lace(p, [[cx - 9, kneeY - 3], [cx, kneeY + 3], [cx + 9, kneeY - 3]], 0.7, M.gilt);
    band(p, [add(top, -sk.b.waist * 1.25, 1), [cx - 8.5, kneeY - 4]], 0.9);
    band(p, [add(top, sk.b.waist * 1.25, 1), [cx + 8.5, kneeY - 4]], 0.9);
    // the cassock buttoned to the hem below the chasuble, a rosary of garnets swinging from the girdle
    buttons(p, [cx, kneeY + 5], [cx + sk.sway * 0.5, Math.max(sk.an[0][1], sk.an[1][1]) - 2], 4, M.iron, 0.6);
    const rs = onTrunk(sk, 0.3, sk.b.waist * 0.9);
    for (let k = 0; k < 7; k++) p.ball(k === 6 ? M.gilt : M.blood, rs[0] + Math.sin(k * 0.6) * 1.2 + sk.sway * k * 0.15, rs[1] + 1.5 + k * 1.6, 0.6, 0.6, { mid: 4, gloss: true });
    spatter(p, add(top, 2, 6), [0.3, 1], 7, 12, 6, true);
    // gilt orphrey cross down the panel
    p.cloth(M.gilt, [add(top, -1.4, 0), add(top, 1.4, 0), [cx + 1.4, kneeY - 1], [cx - 1.4, kneeY - 1]], { mid: 3, cyl: 1 });
  },
  torso(p, sk) {
    neck(p, sk, M.skin, sk.b.headW * 0.36);
    p.cloth(M.black, trunk(sk, { chest: sk.b.chest * 1.0, waist: sk.b.waist * 1.1, hip: sk.b.hipW * 1.05 }), { folds: 3, depth: 0.5, mid: 4, seed: 2 });
    // chasuble yoke over the shoulders, the orphrey cross bar with the eye
    const [s0, s1] = sk.sh;
    p.cloth(M.crimson, [add(sk.chest, -4, -1.2), add(sk.chest, 4, -1.2), add(s1, 1.5, 0.5), add(s1, 1, 8), onTrunk(sk, 0.35, sk.b.waist * 1.35), onTrunk(sk, 0.35, -sk.b.waist * 1.35), add(s0, -1, 8), add(s0, -1.5, 0.5)], { folds: 3, depth: 0.5, mid: 4, seed: 4, pull: add(sk.chest, 0, -2) });
    const c = onTrunk(sk, 0.7, 0);
    p.cloth(M.gilt, [add(c, -9, -1.4), add(c, 9, -1.4), add(c, 9, 1.4), add(c, -9, 1.4)], { mid: 3, cyl: 1 });
    p.cloth(M.gilt, [add(sk.chest, -1.4, 0), add(sk.chest, 1.4, 0), onTrunk(sk, 0.35, 1.4), onTrunk(sk, 0.35, -1.4)], { mid: 3, cyl: 1 });
    eyeSigil(p, c, 3.2);
    // white collar band
    p.limb(M.linen, add(sk.chest, -2.4, -0.8), add(sk.chest, 2.4, -0.8), 0.7, 0.7, { mid: 4 });
    // a phial of the good blood at the girdle
    const ph = onTrunk(sk, 0.3, -sk.b.waist * 0.9);
    p.limb(M.linen, add(ph, 0, -2), add(ph, 0, 3), 1.1, 1.3, { mid: 5, gloss: true });
    p.limb(M.blood, add(ph, 0, 0), add(ph, 0, 3), 0.9, 1.1, { mid: 4 });
  },
  head(p, sk, fr) {
    return face(p, sk, fr, { skin: M.skin, gaunt: 0.8, age: 1, eyes: fr.pose === 'cast' ? 'glow' : 'sunken', glow: K.eyeRed, mouth: fr.pose === 'cast' ? 'scream' : 'grim', tears: true, hair: M.hair, hairStyle: 'crown' });
  },
  crown(p, sk) {
    mitre(p, sk, { cloth: M.crimson, tall: 0.75 });
  },
  arm(p, sk, fr, i) {
    arm(p, sk, i, { skin: M.skin, sleeve: M.black, bell: 1.6, hand: i === 0 ? (fr.pose === 'cast' ? 'open' : 'claw') : 'grip', rings: i === 0 });
    // stigmata: the palm bleeds
    if (i === 0) gore.trickle(p, add(grip(sk, 0), 0, 1.5), 6, { n: 1, seed: 7, w: 0.4 });
    if (i === 1 && fr.pose !== 'dead' && fr.pose !== 'dying') missal(p, add(grip(sk, 1), 0, 1), 4.2, -0.25);
  },
});

export const CRIMSON_PRIEST = humanoid({
  id: 'crimson_priest',
  height: 1.0,
  build,
  caster: true,
  box: [-60, -112, 60, 8],
  style: {
    w: 0,
    attack: 'stab',
    cast: 'raise',
    block: 'arms',
    base: { bow: 0.12, nod: 0.3, hip: -1, turn: 0.15, arm: [{ a: 0.12, b: 0.2 }, { a: 0.3, b: 1.6 }], leg: [{ a: 0.06 }, { a: 0.08 }] },
    restless: 0.5,
  },
  look,
  over(p, sk, f) {
    // blood bolt gathering above the ringed hand, thrown at the release
    if (f.pose === 'cast' && f.frame >= 2 && f.frame <= 9 && f.gore.arm[0] === 'ok') {
      const c = add(sk.hand[0], 0, -3);
      const k = f.frame <= 6 ? (f.frame - 1) / 5 : 1 - (f.frame - 6) / 4;
      p.glow(() => {
        p.disc(M.blood[3]!, c[0], c[1], 2.5 + 4 * k, 2.5 + 4 * k);
        p.disc(M.blood[5]!, c[0], c[1], 1.6 + 2.8 * k, 1.6 + 2.8 * k);
        p.disc(M.blood[6]!, c[0] - 0.6, c[1] - 0.6, 0.8 + 1.4 * k, 0.8 + 1.4 * k);
        // droplets orbiting
        for (let j = 0; j < 5; j++) {
          const a = (j / 5) * Math.PI * 2 + f.tMs * 0.008;
          p.dot(K.fresh, c[0] + Math.cos(a) * (5 + 4 * k), c[1] + Math.sin(a) * (3 + 3 * k));
        }
      });
    }
  },
});
