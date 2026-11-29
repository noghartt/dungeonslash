// vampire_thrall: one of the Bride's cast-off husbands. Still in his wedding clothes — a black tailcoat gone to
// rags, a ruffled shirt soaked red from the collar down, a loosened cravat — with bloodless lavender skin, wild
// black hair, a jaw lengthened round a mouth of needles, red eyes that glow, and fingers grown into talons.
// Hunched and twitching; claws in a flurry (attack), lunges for the bite, mesmerises with a gaze (cast).

import type { Frame } from './def';
import { arm, face, leg, neck, onTrunk, trunk, type Look } from './human';
import { humanoid, smear } from './humanoid';
import { K, M } from './mats';
import { add, along, lerp, type Pt } from './paint';

const lerp2 = (a: Pt, b: Pt, t: number, dy: number): Pt => [lerp(a[0], b[0], t), lerp(a[1], b[1], t) + dy];
import { humanBuild } from './rig';
import { buttons, spatter, tear } from './detail';

const build = humanBuild(86, { bulk: 0.92, lank: 0.85 });

const look = (f: Frame): Look => ({
  skin: M.pallid,
  sleeve: M.black,
  trouser: M.black,
  undead: true,
  fangs: true,
  teeth: M.bone,
  back(p, sk) {
    // coat tails behind the legs, torn
    const h = onTrunk(sk, 0.2, 0);
    for (const s of [-1, 1]) {
      const t0 = add(h, s * 3, 0);
      const t1 = add(h, s * sk.b.hipW * 1.2, 0);
      const b0: Pt = [h[0] + s * (sk.b.hipW * 1.35) + sk.sway * 2, -15];
      const b1: Pt = [h[0] + s * 5 + sk.sway * 2, -12];
      p.cloth(M.black, [t0, t1, b0, lerp2(b0, b1, 0.35, 3), lerp2(b0, b1, 0.65, -1), b1], { folds: 2, depth: 0.6, mid: 4, seed: 5 + s, pull: t0 });
    }
  },
  leg(p, sk, _f, i) {
    leg(p, sk, i, { mat: M.black, boot: M.black });
    // a bare, clawed foot burst through one shoe
    if (i === 1 && f.detail >= 1) {
      const t = sk.toe[1];
      for (let k = 0; k < 3; k++) p.limb(M.bone, [t[0] - 1 + k * 1.3, t[1] - 0.6], [t[0] - 0.5 + k * 1.6, t[1] + 1.2], 0.5, 0.15, { mid: 4 });
    }
  },
  torso(p, sk, fr) {
    neck(p, sk, M.pallid, sk.b.headW * 0.38);
    // the tailcoat body, then the shirt-front in its open V, soaked from the collar down
    p.cloth(M.black, trunk(sk, { chest: sk.b.chest * 0.95, waist: sk.b.waist * 0.95, hip: sk.b.hipW * 1.05 }), { folds: 3, depth: 0.5, mid: 4, seed: 6 });
    const v0 = add(sk.chest, -4.2, -0.5);
    const v1 = add(sk.chest, 4.2, -0.5);
    const vb = onTrunk(sk, 0.32, 0.5);
    p.cloth(M.linen, [v0, v1, vb], { folds: 2, depth: 0.5, mid: 3, seed: 7 });
    p.fill(M.blood[2]!, [add(v0, 1, 0.5), add(v1, -0.5, 0.5), along(v1, vb, 0.75), vb, along(v0, vb, 0.6)]);
    p.fill(M.blood[3]!, [add(v0, 2.2, 1), add(v1, -1.5, 1), along(v1, vb, 0.45), along(v0, vb, 0.5)]);
    p.dot(K.glint, v0[0] + 3, v0[1] + 3);
    if (fr.detail >= 1) for (let k = 0; k < 4; k++) {
      const q = along(add(sk.chest, 0, 1), vb, 0.15 + k * 0.2);
      p.ball(M.linen, q[0], q[1], 1.4, 1.0, { mid: 3 });
    }
    // satin lapels along the V
    for (const [a, s] of [[v0, -1], [v1, 1]] as const) {
      p.fill(M.black[5]!, [a, add(a, s * 2.4, 1.5), along(a, vb, 0.7), along(a, vb, 0.62)]);
      p.line(M.black[6]!, add(a, s * 0.5, 0.5), along(a, vb, 0.65));
    }
    // a loosened cravat, a wilted boutonniere
    p.limb(M.soaked, add(sk.chest, -1.5, 1), add(sk.chest, 1.5, 6), 1.3, 0.8, { mid: 3 });
    const bt = onTrunk(sk, 0.78, -sk.b.chest * 0.62);
    p.ball(M.bone, bt[0], bt[1], 1.4, 1.2, { mid: 3 });
    p.dot(M.bone[1]!, bt[0] + 0.5, bt[1] + 0.5);
    // tears in the coat, its buttons, a pocket-watch chain
    tear(p, onTrunk(sk, 0.4, sk.b.waist * 0.85), 2, M.pallid[2]!, M.black[5]!, 3);
    tear(p, onTrunk(sk, 0.62, -sk.b.chest * 0.75), 1.4, M.linen[2]!, M.black[5]!, 4);
    buttons(p, onTrunk(sk, 0.3, -sk.b.waist * 0.75), onTrunk(sk, 0.16, -sk.b.waist * 0.75), 2, M.iron, 0.6);
    const w0 = onTrunk(sk, 0.27, sk.b.waist * 0.55);
    const w1 = onTrunk(sk, 0.2, -sk.b.waist * 0.45);
    for (let k = 0; k < 6; k++) p.dot(M.gilt[4]!, lerp(w0[0], w1[0], k / 5), lerp(w0[1], w1[1], k / 5) + Math.sin((k / 5) * Math.PI) * 1.6);
    spatter(p, add(sk.chest, 0, 2), [0.1, 1], 8, 12, 5);
  },
  head(p, sk, fr) {
    const mouth = fr.pose === 'attack' || fr.pose === 'cast' || sk.jaw > 0.3 ? 'fangs' : 'snarl';
    return face(p, sk, fr, { skin: M.pallid, gaunt: 1, eyes: 'glow', glow: K.eyeRed, mouth, bloodMouth: true, hair: M.black, hairStyle: 'wild', ears: true });
  },
  arm(p, sk, _fr, i) {
    arm(p, sk, i, { skin: M.pallid, sleeve: M.black, bell: 1.25, hand: 'talon', nails: M.bone, handScale: 0.92 });
    // shredded shirt cuff
    const w = sk.wr[i];
    p.limb(M.linen, along(sk.el[i], w, 0.88), add(w, 0, 1), sk.b.rArm[2] * 1.7, sk.b.rArm[2] * 2.1, { mid: 3 });
  },
});

export const VAMPIRE_THRALL = humanoid({
  id: 'vampire_thrall',
  height: 0.88,
  build,
  caster: true,
  blood: 'undead',
  moonRim: true,
  box: [-62, -100, 62, 8],
  style: {
    w: 0,
    attack: 'claw',
    cast: 'raise',
    block: 'arms',
    base: { bow: 0.32, nod: -0.25, jaw: 0.25, tilt: 0.15, hip: 2, turn: -0.15, arm: [{ a: 0.45, b: 0.6, w: 0.25 }, { a: 0.5, b: 0.9, w: 0.2 }], leg: [{ a: 0.16, b: 0.25, fl: 0.92 }, { a: 0.2, b: 0.3, fl: 0.9 }] },
    restless: 1.8,
  },
  look,
  over(p, sk, f, clip, at) {
    if (f.pose === 'attack' && clip.impact !== undefined && f.frame >= clip.impact && f.frame <= clip.impact + 1) {
      for (const i of [0, 1] as const) if (f.gore.arm[i] === 'ok') smear(p, (fr) => at(fr).hand[i], f.frame - 1, f.frame, 4, { body: M.pallid[5]!, hot: K.glint });
    }
    // mesmerising gaze: the eyes flare and rings spread
    if (f.pose === 'cast' && f.frame >= 3 && f.frame <= 9 && f.gore.head === 'ok') {
      const k = (f.frame - 3) / 6;
      p.glow(() => {
        for (const s of [-1, 1]) {
          const e = add(sk.head, s * sk.b.headW * 0.43, 0.5);
          p.disc(M.blood[6]!, e[0], e[1], 1.2 + k, 0.8 + k * 0.5);
        }
        const c = sk.hand[0];
        for (let r = 0; r < 2; r++) {
          const rr = 3 + ((k * 10 + r * 4) % 8);
          for (let j = 0; j < 10; j++) {
            const a = (j / 10) * Math.PI * 2;
            p.dot(r ? M.blood[5]! : M.blood[6]!, c[0] + Math.cos(a) * rr, c[1] + Math.sin(a) * rr * 0.6);
          }
        }
      });
    }
  },
});
