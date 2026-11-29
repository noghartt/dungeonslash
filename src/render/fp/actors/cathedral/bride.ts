// red_bride: promised to the Cathedral's god, waiting at the altar three hundred years. A corpse-pale bride in a
// wedding gown gone the colour of rust from the hem up, a long train fanned on the floor behind her (the sim's
// `wingL`: torn, it hangs in strips), a thorned tiara and a veil (stippled, sheer) over a face that is beautiful
// until it isn't. Left hand: talons; right hand: the ring, and a bouquet of dead roses.
// Forms: '' veiled · 'unveiled' (veil thrown back, the eyes) · 'feast' (soaked hem to throat, mouth to the ears).

import { noise3 } from '../../../pixel/prng';
import type { ClipStyle } from './clips';
import type { Frame } from './def';
import * as gore from './gore';
import { arm, face, headBox, leg, neck, onTrunk, trunk, type Look } from './human';
import { grip, humanoid, smear } from './humanoid';
import { K, M } from './mats';
import { add, along, c, lerp, type Painter, type Pt } from './paint';
import { humanBuild, type Skel } from './rig';
import { scallops, spatter, tear } from './detail';

const build = { ...humanBuild(88, { bulk: 0.86, lank: 0.82 }), sh: 9.2, chest: 8.2, waist: 5.2, hipW: 8 };

/** Gown cloth per form: ivory gone to rust, or soaked through. */
const gown = (form: string) => (form === 'feast' ? M.soaked : M.linen);

/** Veil tulle: a pale single tone with soft folds (no dither over the face). */
const TULLE = [c('stone', 4), c('stone', 5), c('stone', 6), c('stone', 7), c('bone', 3), c('bone', 4)] as const;

/**
 * The veil from the tiara: over the face (veiled form) an opaque pale tulle with the eyes and mouth showing
 * through as shadows, lace only as sparse dots along its edge; thrown back (other forms) it hangs behind.
 */
function veil(p: Painter, sk: Skel, back: boolean): void {
  const { x, y, hd, hw } = headBox(sk);
  if (back) {
    p.cloth(TULLE, [[x - hw * 1.2, y - hd * 0.45], [x + hw * 1.2, y - hd * 0.45], [x + hw * 2.4 + sk.sway, y + hd * 2.4], [x - hw * 2.4 + sk.sway, y + hd * 2.4]], { folds: 5, depth: 0.6, mid: 2, seed: 4, pull: [x, y - hd * 0.45] });
    return;
  }
  // the tulle follows the skull (tight over the crown and cheeks), then falls wide over the shoulders
  const pts: Pt[] = [
    [x - hw * 0.9, y - hd * 0.42],
    [x + hw * 0.9, y - hd * 0.42],
    [x + hw * 1.1, y - hd * 0.1],
    [x + hw * 1.05, y + hd * 0.35],
    [x + hw * 1.5 + sk.sway, y + hd * 0.9],
    [x + hw * 2.3 + sk.sway, y + hd * 1.9],
    [x - hw * 2.3 + sk.sway, y + hd * 1.9],
    [x - hw * 1.5 + sk.sway, y + hd * 0.9],
    [x - hw * 1.05, y + hd * 0.35],
    [x - hw * 1.1, y - hd * 0.1],
  ];
  p.cloth(TULLE, pts, { folds: 5, depth: 0.55, mid: 2, seed: 5, pull: [x, y - hd * 0.42] });
  // over the face it lies on the skin: two tones lighter, the bones showing through
  p.ball(TULLE, x, y + hd * 0.02, hw * 0.95, hd * 0.47, { taper: 0.4, mid: 4, flat: 0.2 });
  // what shows through: the sockets, the dark lips, the line of the jaw
  const fx = x + sk.face * hw * 0.32;
  for (const s of [-1, 1]) p.shadeDisc(fx + s * hw * 0.43, y + hd * 0.05, hw * 0.3, hd * 0.08, -3);
  p.shadeDisc(fx, y + hd * 0.34, hw * 0.32, hd * 0.035, -3);
  p.shadeDisc(fx + hw * 0.1, y + hd * 0.2, hw * 0.12, hd * 0.06, -1);
  p.shade([[x - hw * 0.9, y + hd * 0.25], [x - hw * 0.5, y + hd * 0.48], [x + hw * 0.5, y + hd * 0.48], [x + hw * 0.9, y + hd * 0.25], [x + hw * 0.7, y + hd * 0.55], [x - hw * 0.7, y + hd * 0.55]], -1);
  // sparse lace at the edge
  if (p.detail >= 1) {
    const e0 = pts[4]!;
    const e1 = pts[3]!;
    const n = p.detail >= 2 ? 9 : 5;
    for (let k = 0; k < n; k++) {
      const q: Pt = [lerp(e0[0], e1[0], (k + 0.5) / n), lerp(e0[1], e1[1], (k + 0.5) / n) - 0.8];
      p.dot(TULLE[5]!, q[0], q[1]);
      if (p.detail >= 2 && k % 2) p.dot(TULLE[1]!, q[0], q[1] - 1.4);
    }
  }
}

function tiara(p: Painter, sk: Skel): void {
  const { x, y, hd, hw } = headBox(sk);
  const by = y - hd * 0.36;
  p.limb(M.gilt, [x - hw * 0.95, by + hd * 0.04], [x + hw * 0.95, by + hd * 0.04], hd * 0.05, hd * 0.05, { mid: 4, gloss: true });
  for (let k = 0; k < 7; k++) {
    const t = k / 6;
    const tx = lerp(x - hw * 0.85, x + hw * 0.85, t);
    const h = hd * (0.14 + Math.sin(t * Math.PI) * 0.2);
    p.limb(M.gilt, [tx, by], [tx + (t - 0.5) * hw * 0.2, by - h], hd * 0.035, hd * 0.01, { mid: 4 });
  }
  p.glow(() => p.disc(K.eyeRed, x, by - hd * 0.12, Math.max(p.px * 0.6, hd * 0.05), Math.max(p.px * 0.6, hd * 0.06)));
}

/** The feast: the mouth splits to the ears, rows of needles, blood down the throat (over the face). */
function feastMaw(p: Painter, sk: Skel): void {
  const { x, y, hd, hw } = headBox(sk);
  const my = y + hd * 0.26;
  // a grin split to the ears: a thin dark crescent, needles above and below
  p.fill(K.void, [[x - hw * 1.0, my - hd * 0.1], [x - hw * 0.4, my], [x + hw * 0.4, my], [x + hw * 1.0, my - hd * 0.1], [x + hw * 0.6, my + hd * 0.12], [x, my + hd * 0.18], [x - hw * 0.6, my + hd * 0.12]]);
  p.fill(K.clot, [[x - hw * 0.4, my + hd * 0.06], [x + hw * 0.4, my + hd * 0.06], [x, my + hd * 0.15]]);
  const n = 9;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const tx = lerp(x - hw * 0.85, x + hw * 0.85, t);
    const arc = (1 - Math.sin(t * Math.PI)) * hd * 0.08;
    p.limb(M.bone, [tx, my - arc + hd * 0.01], [tx, my - arc + hd * 0.07], hd * 0.022, hd * 0.004, { mid: 5 });
    p.limb(M.bone, [tx, my - arc * 0.4 + hd * 0.15], [tx, my - arc * 0.4 + hd * 0.09], hd * 0.02, hd * 0.004, { mid: 4 });
  }
  // the cheeks torn back to the ears
  for (const s of [-1, 1]) p.line(M.meat[3]!, [x + s * hw * 1.0, my - hd * 0.06], [x + s * hw * 1.05, y - hd * 0.02]);
  gore.trickle(p, [x, my + hd * 0.4], hd * 1.2, { n: 4, spread: hw * 0.35, seed: 5, w: hd * 0.04 });
}

const look = (f: Frame): Look => {
  const g = gown(f.form);
  const torn = f.gore.extra.wingL && f.gore.extra.wingL !== 'ok';
  return {
    skin: M.pallid,
    sleeve: M.linen,
    trouser: g,
    robeMat: g,
    undead: true,
    fangs: true,
    back(p, sk) {
      // the train fanned on the floor behind her (or in strips)
      const hip = onTrunk(sk, 0.2, 0);
      const spread = 42;
      if (!torn) {
        p.cloth(g, [add(hip, -8, 0), add(hip, 8, 0), [hip[0] + spread + sk.sway * 2, -1], [hip[0] + spread * 0.4, 2], [hip[0] - spread * 0.4, 2], [hip[0] - spread + sk.sway * 2, -1]], { folds: 7, depth: 0.8, fan: 1.2, mid: 3, seed: 3 });
        // the train's lace hem, tattered: scallops of uneven size with gaps
        for (let k = 0; k < 16; k++) {
          if (noise3(k, 5, 5) < 0.25) continue;
          const t = (k + 0.5) / 16;
          const x = lerp(hip[0] - spread + sk.sway * 2, hip[0] + spread + sk.sway * 2, t);
          const r = 0.7 + noise3(k, 6, 5) * 0.8;
          p.ball(g, x, 0.6 - Math.sin(t * Math.PI) * 2, r * 1.4, r, { mid: 4 });
        }
      } else {
        for (let k = 0; k < 7; k++) {
          const x = lerp(-spread, spread, k / 6) * 0.8;
          p.cloth(g, [add(hip, x * 0.2 - 2, 0), add(hip, x * 0.2 + 2, 0), [hip[0] + x + 3, -1 - noise3(k, 1, 1) * 8], [hip[0] + x, 1]], { folds: 1, mid: 3, seed: k });
        }
      }
      if (f.form !== 'unveiled' && f.form !== 'feast') return;
      veil(p, sk, true);
    },
    leg(p, sk, _f, i) {
      leg(p, sk, i, { mat: M.pallid, boot: M.black });
    },
    skirt(p, sk) {
      // a bell of silk over petticoats: swells from the waist, falls in weighted pleats, the hem torn in tatters
      const w0 = onTrunk(sk, 0.32, -sk.b.waist * 1.1);
      const w1 = onTrunk(sk, 0.32, sk.b.waist * 1.1);
      const cx = sk.pelvis[0] + sk.sway * 1.5;
      const hem = -0.5;
      const half = 34;
      const pts: Pt[] = [w0];
      for (let k = 1; k <= 6; k++) {
        const t = k / 6;
        const bell = Math.sin(t * Math.PI * 0.5) ** 0.7;
        pts.push([cx - lerp(sk.b.waist * 1.1, half, bell) - Math.sin(t * Math.PI) * 2, lerp(w0[1], hem, t)]);
      }
      const n = 18;
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const torn = noise3(k, 7, 3);
        const drop = torn > 0.78 ? 3 + torn * 4 : torn < 0.2 ? -4 : 0;
        pts.push([cx - half + t * half * 2, hem - 1 + drop - (k % 2) * 1.2]);
      }
      for (let k = 5; k >= 1; k--) {
        const t = k / 6;
        const bell = Math.sin(t * Math.PI * 0.5) ** 0.7;
        pts.push([cx + lerp(sk.b.waist * 1.1, half, bell) + Math.sin(t * Math.PI) * 2, lerp(w1[1], hem, t)]);
      }
      pts.push(w1);
      p.cloth(g, pts, { folds: 7, depth: 1.0, mid: 3, seed: 4, phase: 0.3 + sk.pelvis[0] * 0.08, pull: onTrunk(sk, 0.5, 0) });
      const kn = Math.max(sk.kn[0][1], sk.kn[1][1]);
      p.clipped((px, py) => p.c.data[py * p.c.w + px]! >>> 24 !== 0, () => {
        if (f.form !== 'feast') {
          // the blood wicks up the silk from the floor in capillary fingers that climb the pleat creases
          const tide = (off: number, reach: number): Pt[] => {
            const out: Pt[] = [];
            for (let k = 0; k <= 70; k++) {
              const x = cx - half - 4 + (k / 70) * (half * 2 + 8);
              // a few thin capillary runs climbing the creases, of very different heights
              // irregular wicking: broad stains of different heights, a few thin runs climbing the creases
              const stainH = (Math.sin(k * 0.17 + 1.3) * 0.5 + 0.5) * 7 + (Math.sin(k * 0.071 + 0.4) * 0.5 + 0.5) * 6;
              const finger = Math.max(0, Math.sin(k * 0.61 + 0.6)) ** 24 * reach * noise3(Math.round(k / 5), 11, 3) ** 2;
              out.push([x, kn + 8 + off - finger - stainH * (reach / 26) - noise3(k, 12, 3) * 1.2]);
            }
            return [...out, [cx + half + 6, 4], [cx - half - 6, 4]];
          };
          p.fill(M.blood[2]!, tide(0, 26));
          p.fill(M.blood[3]!, tide(5, 14));
          p.fill(M.blood[1]!, tide(13, 6));
          // wet glints along the soaked hem, on the lit side
          for (let k = 0; k < 6; k++) p.dot(K.glint, cx - half * 0.8 + k * 5 + noise3(k, 2, 2) * 3, -4 - noise3(k, 3, 2) * 4);
        }
        // tears with the petticoat showing
        tear(p, [cx + half * 0.45, kn - 2], 2.8, M.linen[2]!, g[5]!, 8);
        tear(p, [cx - half * 0.3, kn + 6], 2.0, K.void, g[5]!, 9);
      });
      // a waist sash of tarnished lace, the bow at the back dropping two tails
      const sash = onTrunk(sk, 0.32, 0);
      p.limb(g, add(sash, -sk.b.waist * 1.15, 0), add(sash, sk.b.waist * 1.15, 0), 1.4, 1.4, { mid: 4 });
      scallops(p, add(sash, -sk.b.waist * 1.1, 1.6), add(sash, sk.b.waist * 1.1, 1.6), 0.6, g);
    },
    torso(p, sk, fr) {
      neck(p, sk, M.pallid, sk.b.headW * 0.34);
      // bodice: laced corset, a sweetheart neckline baring the collarbones
      p.cloth(g, trunk(sk, { neck: sk.b.headW * 0.4, chest: sk.b.chest, waist: sk.b.waist }), { folds: 0, mid: 4, cyl: 1.1 });
      const nk = onTrunk(sk, 0.82, 0);
      p.fill(M.pallid[4]!, [add(sk.chest, -5, 0), add(sk.chest, 5, 0), add(nk, 4.5, 0), add(nk, 0, 1.6), add(nk, -4.5, 0)]);
      p.line(M.pallid[2]!, add(sk.chest, -3, 2), add(nk, 0, 1));
      for (let k = 0; k < 4; k++) {
        const q = onTrunk(sk, 0.7 - k * 0.12, 0);
        p.line(M.gilt[3]!, add(q, -1.6, 0), add(q, 1.6, 1.2));
        p.line(M.gilt[3]!, add(q, 1.6, 0), add(q, -1.6, 1.2));
      }
      for (const s of [-1, 1]) p.line(g[1]!, onTrunk(sk, 0.75, s * 5), onTrunk(sk, 0.32, s * 3.5));
      // seed pearls along the neckline
      if (fr.detail >= 2) for (let k = 0; k < 7; k++) {
        const q = along(add(sk.chest, -5, 0.5), add(sk.chest, 5, 0.5), k / 6);
        p.dot(M.linen[6]!, q[0], q[1] + Math.sin((k / 6) * Math.PI) * 2.6);
      }
      if (fr.form) spatter(p, add(sk.chin, 0, 3), [0, 1], 10, 14, 9);
      // a choker with a blood-red stone
      p.limb(M.black, add(sk.chin, -2.6, 2), add(sk.chin, 2.6, 2), 0.7, 0.7, { mid: 4 });
      p.disc(K.fresh, sk.chin[0], sk.chin[1] + 2.8, 0.8, 0.9);
      if (fr.form === 'feast') gore.trickle(p, add(sk.chin, 0, 3), 22, { n: 4, spread: 2, seed: 8, w: 0.6 });
    },
    head(p, sk, fr) {
      const feast = fr.form === 'feast';
      const m = face(p, sk, fr, { skin: M.pallid, gaunt: 0, eyes: fr.form ? 'glow' : 'dead', glow: K.eyeRed, mouth: 'grim', hair: M.black, hairStyle: 'long', noMouth: feast, tears: feast });
      if (feast && !fr.gore.jaw) feastMaw(p, sk);
      else if (!fr.gore.jaw) {
        // dark lips
        const [mx, my] = m.mouth;
        p.line(M.blood[2]!, [mx - m.mw * 0.8, my], [mx + m.mw * 0.8, my]);
        p.line(M.blood[3]!, [mx - m.mw * 0.5, my + 0.6], [mx + m.mw * 0.4, my + 0.6]);
      }
      return m;
    },
    crown(p, sk, fr) {
      tiara(p, sk);
      if (!fr.form) veil(p, sk, false);
    },
    arm(p, sk, fr, i) {
      // long lace gloves, the left grown into talons
      arm(p, sk, i, { skin: M.pallid, sleeve: g, bell: 1.1, hand: i === 1 ? 'talon' : fr.pose === 'cast' ? 'open' : 'grip', nails: i === 1 ? M.black : M.bone, rings: i === 0 });
      if (i === 0 && (fr.pose === 'idle' || fr.pose === 'hit') && fr.form !== 'feast') {
        // a bouquet of dead roses
        const b = grip(sk, 0);
        for (let k = 0; k < 4; k++) p.limb(M.fur, b, add(b, -1 + k * 0.7, 6 + k), 0.35, 0.3, { mid: 2 });
        for (let k = 0; k < 5; k++) {
          const q = add(b, -2.5 + k * 1.3 + Math.sin(k) * 0.5, -2 - (k % 2) * 1.5);
          p.ball(M.crimson, q[0], q[1], 1.3, 1.1, { mid: 3 });
          p.dot(M.blood[0]!, q[0] + 0.2, q[1]);
        }
      }
    },
  };
};

const base: ClipStyle = {
  w: 1,
  attack: 'claw',
  cast: 'raise',
  block: 'arms',
  base: { bow: 0.05, nod: 0.2, tilt: -0.12, hip: -1.5, turn: 0.2, arm: [{ a: 0.4, b: 1.4 }, { a: 0.18, b: 0.15, w: 0.1 }], leg: [{ a: 0.05 }, { a: 0.06 }] },
  restless: 0.5,
};

export const RED_BRIDE = humanoid({
  id: 'red_bride',
  height: 0.98,
  build,
  caster: true,
  blood: 'undead',
  forms: ['', 'unveiled', 'feast'],
  box: [-70, -108, 70, 8],
  style: base,
  styleFor: (form) =>
    form === 'feast'
      ? { ...base, base: { ...base.base, bow: 0.25, nod: -0.3, jaw: 0.6, tilt: 0.1, arm: [{ a: 0.45, b: 0.5, w: 0.2 }, { a: 0.5, b: 0.6, w: 0.2 }] }, restless: 1.3 }
      : { ...base, cast: form ? 'raise' : 'offer' },
  look,
  over(p, sk, f, clip, at) {
    if (f.pose === 'attack' && clip.impact !== undefined && f.frame >= clip.impact && f.frame <= clip.impact + 1 && f.gore.arm[1] === 'ok') {
      smear(p, (fr) => at(fr).hand[1], f.frame - 1, f.frame, 5, { body: M.blood[5]!, hot: K.glint });
    }
    // mesmerise: the ring burns, a violet-red halo spreads from the hand
    if (f.pose === 'cast' && f.frame >= 3 && f.frame <= 9 && f.gore.arm[0] === 'ok') {
      const k = (f.frame - 3) / 6;
      const h = grip(sk, 0);
      p.glow(() => {
        p.disc(c('violet', 4), h[0], h[1], 2 + k * 3, 2 + k * 3);
        p.disc(M.blood[6]!, h[0], h[1], 1 + k * 1.5, 1 + k * 1.5);
        for (let j = 0; j < 12; j++) {
          const a = (j / 12) * Math.PI * 2 + k;
          p.dot(j % 2 ? c('violet', 6) : M.blood[6]!, h[0] + Math.cos(a) * (6 + k * 8), h[1] + Math.sin(a) * (4 + k * 5));
        }
      });
    }
  },
});
