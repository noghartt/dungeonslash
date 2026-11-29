// bleeding_saint (size 2): they nailed a living woman into the reliquary and prayed until she became what they
// prayed to. A gilded gothic reliquary (the sim's `mass`: broken, its arch cracks and a pillar falls), crimson
// velvet behind her; the saint nailed by both hands, arms spread, a halo of fire behind a crown of thorns, blood
// tears, three blades through a burning heart (`torso`), and a third arm of thorn and bone grown from her side —
// the thorned embrace (`extraArmL`). Form 'unbound': the nails work loose, she steps down and floats before the
// empty reliquary, the vault weeping.

import { noise3 } from '../../../pixel/prng';
import type { ClipStyle } from './clips';
import type { Frame } from './def';
import * as gore from './gore';
import { arm, face, headBox, neck, onTrunk, robe, trunk, type Look } from './human';
import { humanoid, smear } from './humanoid';
import { K, M } from './mats';
import { add, along, lerp, type Painter, type Pt } from './paint';
import { humanBuild, type Pose, type Skel } from './rig';
import { eyeSigil } from './vestments';
import { rivets, spatter, tear, wax } from './detail';

const build = humanBuild(96, { bulk: 0.88, lank: 0.85 });
const LIFT = 30; // the plinth she is nailed above

/** The reliquary: plinth, two clustered pillars, a pointed arch with crockets, velvet back, the eye finial. */
function reliquary(p: Painter, f: Frame, broken: boolean): void {
  const w = 50;
  const top = -178;
  const spring = -120;
  // velvet back panel, gathered at the apex so its folds fan down, a gilt fringe at the bottom
  p.cloth(M.crimson, [[-w + 6, -LIFT], [w - 6, -LIFT], [w - 6, spring], [0, top + 14], [-w + 6, spring]], { folds: 9, depth: 0.8, mid: 3, seed: 2, pull: [0, top + 10] });
  for (let k = 0; k < 22; k++) {
    const x = -w + 8 + k * ((2 * w - 16) / 21);
    p.line(M.gilt[k % 2 ? 2 : 3]!, [x, -LIFT - 6], [x + 0.3, -LIFT - 2.5 - (k % 3) * 0.6]);
  }
  // the shadow of the niche
  p.shade([[-w + 6, spring], [0, top + 14], [w - 6, spring], [w - 6, spring + 20], [-w + 6, spring + 20]], -1);
  // plinth of carved, gilded wood: a moulded cornice with rivets, five recessed panels each with the eye,
  // the grain showing where the gilt has worn, wax run down from the candles on its ledge
  p.cloth(M.leather, [[-w - 4, -LIFT], [w + 4, -LIFT], [w + 6, 0], [-w - 6, 0]], { mid: 4, cyl: 1.1 });
  p.cloth(M.gilt, [[-w - 6, -LIFT - 4], [w + 6, -LIFT - 4], [w + 4, -LIFT], [-w - 4, -LIFT]], { mid: 4, cyl: 1 });
  p.line(M.gilt[5]!, [-w - 6, -LIFT - 4], [w + 6, -LIFT - 4]);
  rivets(p, [-w - 4, -LIFT - 2], [w + 4, -LIFT - 2], 14, M.gilt);
  for (let k = 0; k < 5; k++) {
    const cx = -w + 10 + k * ((2 * w - 20) / 4);
    const pw = (2 * w - 20) / 10 - 1;
    p.fill(M.leather[2]!, [[cx - pw, -LIFT + 4], [cx + pw, -LIFT + 4], [cx + pw, -4], [cx - pw, -4]]);
    p.line(M.leather[1]!, [cx - pw, -LIFT + 4], [cx + pw, -LIFT + 4]);
    p.line(M.gilt[3]!, [cx - pw, -4], [cx + pw, -4]);
    p.line(M.gilt[4]!, [cx + pw, -LIFT + 4], [cx + pw, -4]);
    eyeSigil(p, [cx, -LIFT / 2], 3.2);
    if (f.detail >= 2) for (let g = 0; g < 3; g++) p.line(M.leather[3]!, [cx - pw + 1 + g * 2.6, -LIFT + 6], [cx - pw + 1.5 + g * 2.6, -6]);
  }
  for (const s of [-1, 1]) {
    // votive candles on the ledge, their wax run down the plinth
    const cxs = s * (w - 4);
    p.limb(M.bone, [cxs, -LIFT - 4], [cxs, -LIFT - 11], 1.4, 1.3, { mid: 4 });
    wax(p, [cxs + 0.5, -LIFT - 4], 7, 3 + s);
    p.glow(() => {
      p.disc(K.ember, cxs, -LIFT - 13, 0.9, 1.8);
      p.disc(K.emberHot, cxs, -LIFT - 12.5, 0.5, 0.9);
    });
  }
  // twisted gilt pillars
  for (const s of [-1, 1]) {
    if (broken && s > 0) continue;
    const x = s * w;
    p.limb(M.gilt, [x, -LIFT - 4], [x, spring], 4.5, 4.2, { mid: 3, gloss: true });
    p.limb(M.gilt, [x - s * 4, -LIFT - 4], [x - s * 4, spring], 2, 1.8, { mid: 2 });
    if (f.detail >= 1) {
      for (let y = -LIFT - 8; y > spring + 4; y -= 5) {
        p.line(M.gilt[1]!, [x - 4, y], [x + 4, y - 4]);
        if (f.detail >= 2) p.line(M.gilt[5]!, [x - 4, y - 1], [x + 1, y - 3.5]);
      }
    }
    p.ball(M.gilt, x, spring - 2, 6, 3.5, { mid: 4 });
    p.ball(M.gilt, x, -LIFT - 6, 6, 3, { mid: 3 });
  }
  // pointed arch with crockets and the finial
  const arch = (s: number) => {
    const pts: Pt[] = [];
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      pts.push([s * w * (1 - t) ** 0.9, lerp(spring - 2, top, Math.sin((t * Math.PI) / 2))]);
    }
    return pts;
  };
  for (const s of [-1, 1]) {
    const pts = arch(s);
    const n = broken && s > 0 ? 5 : pts.length - 1;
    for (let k = 0; k < n; k++) {
      p.limb(M.gilt, pts[k]!, pts[k + 1]!, 3.2, 3.2, { mid: 3, gloss: true });
      if (k % 2 === 1 && f.detail >= 1) p.limb(M.gilt, pts[k]!, add(pts[k]!, s * 3, -4), 1.4, 0.4, { mid: 4 });
    }
  }
  // cusped tracery under the arch: trefoil lobes
  if (f.detail >= 1) {
    for (const s of [-1, 1]) {
      const pts = arch(s);
      for (let k = 1; k < pts.length - 2; k += 2) {
        const q = pts[k]!;
        const c: Pt = [q[0] * 0.86, q[1] + 6];
        p.ball(M.gilt, c[0], c[1], 3.2, 3.2, { mid: 2 });
        p.disc(M.crimson[1]!, c[0], c[1], 2.1, 2.1);
      }
    }
  }
  if (!broken) {
    p.limb(M.gilt, [0, top], [0, top - 12], 1.6, 1.2, { mid: 4 });
    p.ball(M.gilt, 0, top - 15, 4.5, 4.5, { mid: 4, gloss: true });
    eyeSigil(p, [0, top - 15], 3.4, { glow: true });
  } else {
    // the fallen pillar and rubble of gilt at its foot
    p.with({ pivot: [w, -LIFT], angle: 1.2 }, () => p.limb(M.gilt, [w, -LIFT - 4], [w, spring + 20], 4.5, 4.2, { mid: 3 }));
    for (let k = 0; k < 6; k++) p.ball(M.gilt, w - 8 + noise3(k, 1, 1) * 30, -2 - noise3(k, 2, 1) * 5, 2.5, 1.8, { mid: 2 + (k % 3) });
    p.fill(K.void, [[w - 18, spring + 4], [w - 8, spring - 10], [w - 4, spring + 8], [w - 12, spring + 30]]);
  }
}

/** The thorned embrace: a third arm of twisted thorn-vine and bone from her left side, ending in a bony hand. */
function thornArm(p: Painter, from: Pt, reach: number, sway: number, tMs: number): void {
  const pts: Pt[] = [from];
  const n = 7;
  for (let k = 1; k <= n; k++) {
    const t = k / n;
    const curl = (1 - reach) * Math.sin(t * Math.PI * 1.1);
    pts.push([from[0] + lerp(26, 4, reach) * t + curl * 8 + Math.sin(tMs / 400 + k) * sway, from[1] - lerp(30, 6, reach) * t + curl * 6 - reach * t * t * 10]);
  }
  for (let k = 0; k < n; k++) {
    const r = lerp(3.2, 1.6, k / n) * (1 + reach * 0.3);
    p.limb(M.fur, pts[k]!, pts[k + 1]!, r, r * 0.9, { mid: 3 });
    p.limb(M.leather, along(pts[k]!, pts[k + 1]!, 0.1, r * 0.4), along(pts[k]!, pts[k + 1]!, 0.9, -r * 0.4), r * 0.4, r * 0.4, { mid: 2 });
    // thorns
    for (const s of [-1, 1]) {
      const q = along(pts[k]!, pts[k + 1]!, 0.5, s * r);
      p.limb(M.bone, q, add(q, s * r * 0.8, -r * 1.2), r * 0.3, 0.1, { mid: 4 });
    }
  }
  // the hand: bone fingers
  const end = pts[n]!;
  const size = 3 + reach * 3;
  for (let k = 0; k < 4; k++) {
    const a = -Math.PI / 2 + (k - 1.5) * 0.45 + reach * 0.9;
    p.limb(M.bone, end, [end[0] + Math.cos(a) * size * 1.6, end[1] + Math.sin(a) * size * 1.6], size * 0.22, size * 0.08, { mid: 4 });
  }
  p.ball(M.bone, end[0], end[1], size * 0.45, size * 0.4, { mid: 4 });
}

/** Nail through a hand (or what is left of it on the frame). */
function nail(p: Painter, at: Pt): void {
  p.ball(M.iron, at[0], at[1], 1.6, 1.6, { mid: 4, gloss: true });
  p.dot(M.steel[7]!, at[0] - 0.4, at[1] - 0.4);
  gore.trickle(p, add(at, 0, 1.2), 9, { n: 2, spread: 1.4, seed: Math.round(at[0]), w: 0.45 });
}

const look = (f: Frame): Look => {
  const unbound = f.form === 'unbound';
  return {
    skin: M.pallid,
    sleeve: M.linen,
    trouser: M.linen,
    robeMat: M.soaked,
    back(p, sk) {
      // halo of fire behind the head
      if (f.gore.head === 'severed') return;
      const { x, y, hd } = headBox(sk);
      const r = hd * (unbound ? 1.25 : 1.0);
      p.glow(() => {
        const n = 28;
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2;
          const flick = noise3(k, Math.floor(f.tMs / 120), 4);
          const q: Pt = [x + Math.cos(a) * r, y - hd * 0.1 + Math.sin(a) * r];
          p.disc(flick > 0.5 ? K.halo : K.ember, q[0], q[1], hd * 0.09, hd * 0.09);
          if (k % 2 === 0) p.limb([K.emberDim, K.ember, K.halo], q, [q[0] + Math.cos(a) * hd * (0.25 + flick * 0.25), q[1] + Math.sin(a) * hd * (0.25 + flick * 0.25)], hd * 0.06, hd * 0.01, { mid: 1 });
        }
      });
      // long hair behind
      p.cloth(M.hair, [add(sk.head, -sk.b.headW * 1.1, -2), add(sk.head, sk.b.headW * 1.1, -2), add(sk.head, sk.b.headW * 1.5, sk.b.head * 1.6), add(sk.head, -sk.b.headW * 1.5, sk.b.head * 1.6)], { folds: 4, depth: 0.5, mid: 2, seed: 5 });
    },
    leg(p, sk, _f, i) {
      // bare feet below the shift, nailed one over the other in the reliquary
      const a = sk.an[i];
      p.limb(M.pallid, sk.kn[i], a, 2.2, 1.6, { mid: 4 });
      p.ball(M.pallid, sk.toe[i][0], sk.toe[i][1] - 0.5, 2.6, 1.4, { mid: 4 });
      if (!unbound && i === 1) nail(p, [lerp(sk.an[0][0], sk.an[1][0], 0.5), a[1] + 1]);
    },
    skirt(p, sk) {
      robe(p, sk, M.linen, { top: 0.32, flare: 5, lift: 9, folds: 6, rag: 3, seed: 3, mid: 3 });
      // soaked through from the heart down
      const top = onTrunk(sk, 0.3, 0);
      p.clipped((px, py) => p.c.data[py * p.c.w + px]! >>> 24 !== 0, () => {
        const stain = (k: number, w0: number, len: number): Pt[] => {
          const pts: Pt[] = [add(top, -w0, 0), add(top, w0, 0)];
          for (let j = 0; j <= 6; j++) {
            const t = j / 6;
            pts.push(add(top, lerp(w0 * 1.6, -w0 * 1.6, t) + Math.sin(t * 9 + k) * 2, len * (0.75 + noise3(j, k, 5) * 0.35)));
          }
          return pts;
        };
        p.fill(M.blood[2]!, stain(1, 6, 44));
        p.fill(M.blood[3]!, stain(2, 3.5, 30));
        p.dot(K.glint, top[0] - 1, top[1] + 8);
      });
    },
    torso(p, sk, fr) {
      neck(p, sk, M.pallid, sk.b.headW * 0.34);
      p.cloth(M.linen, trunk(sk, { chest: sk.b.chest * 0.9, waist: sk.b.waist * 0.85 }), { folds: 3, depth: 0.5, mid: 3, seed: 4 });
      tear(p, onTrunk(sk, 0.45, sk.b.waist * 0.6), 2.2, M.pallid[3]!, M.linen[5]!, 4);
      spatter(p, onTrunk(sk, 0.66, -sk.b.chest * 0.2), [0.5, 0.6], 10, 14, 4);
      // the heart: burning through the shift, three blades through it
      const h = onTrunk(sk, 0.66, -sk.b.chest * 0.2);
      p.fill(M.blood[3]!, [add(h, -5, -4), add(h, 5, -3), add(h, 6, 14), add(h, -4, 18)]);
      if (fr.gore.torso === 'ok') {
        p.glow(() => {
          p.ball([K.pool, K.blood, K.fresh, K.arterial, K.glint], h[0], h[1], 3.4, 3.8, { mid: 2 });
          p.dot(K.emberHot, h[0] - 1, h[1] - 1.2);
        });
      }
      for (const [dx, dy, a] of [[-11, -10, 0.75], [12, -8, 2.4], [-12, 6, -0.6]] as const) {
        const hilt = add(h, dx, dy);
        const tip = add(h, -dx * 0.35, -dy * 0.35);
        p.limb(M.steel, hilt, tip, 0.9, 0.35, { mid: 4, gloss: true });
        p.limb(M.gilt, add(hilt, Math.cos(a) * 2.4, Math.sin(a) * 2.4), add(hilt, -Math.cos(a) * 2.4, -Math.sin(a) * 2.4), 0.7, 0.7, { mid: 4 });
        p.ball(M.gilt, hilt[0] + (hilt[0] - h[0]) * 0.12, hilt[1] + (hilt[1] - h[1]) * 0.12, 1.1, 1.1, { mid: 4, gloss: true });
      }
    },
    head(p, sk, fr) {
      const m = face(p, sk, fr, { skin: M.pallid, gaunt: 0.3, eyes: 'dead', mouth: fr.pose === 'cast' || fr.pose === 'attack' ? 'scream' : 'slack', tears: true, hair: M.hair, hairStyle: 'long' });
      // crown of thorns
      const { x, y, hd, hw } = headBox(sk);
      for (let k = 0; k < 3; k++) {
        const yy = y - hd * 0.3 + k * hd * 0.05;
        p.line(M.leather[2 + k]!, [x - hw * 1.05, yy + hd * 0.04], [x - hw * 0.3, yy - hd * 0.04], [x + hw * 0.4, yy + hd * 0.02], [x + hw * 1.05, yy - hd * 0.03]);
      }
      if (fr.detail >= 1) for (let k = 0; k < 3; k++) gore.trickle(p, [x - hw * 0.7 + k * hw * 0.65, y - hd * 0.24], hd * (0.1 + noise3(k, 1, 6) * 0.15), { n: 1, seed: k, w: 0.3 });
      return m;
    },
    arm(p, sk, fr, i) {
      arm(p, sk, i, { skin: M.pallid, sleeve: M.linen, bell: 1.4, hand: unbound ? 'open' : 'claw' });
      if (!unbound && fr.pose !== 'dying' && fr.pose !== 'dead') nail(p, along(sk.wr[i], sk.hand[i], 0.35));
    },
  };
};

const nailed = (p: Pose, frame: number, pose: string): Pose => {
  // the base form cannot move her arms: they stay spread on the nails (she strains, the head and body move)
  if (pose === 'dying' || pose === 'dead') return p;
  const strain = pose === 'attack' ? Math.sin(Math.min(1, frame / 5) * Math.PI) * 0.12 : pose === 'hit' ? 0.08 : 0;
  return {
    ...p,
    x: 0,
    y: -LIFT,
    air: true,
    lean: (p.lean ?? 0) * 0.3,
    // hung from the nails: the upper arms rise to the pillars, elbows sag, wrists bend back on the nails
    arm: [{ a: 1.95 - strain, b: 0.42, w: -0.55 }, { a: 1.92 - strain, b: 0.4, w: -0.5 }],
    leg: [{ a: 0.04, b: 0.12 }, { a: -0.04, b: -0.12 }],
  };
};

const base: ClipStyle = {
  w: 1,
  attack: 'grab',
  cast: 'scream',
  block: 'arms',
  base: { bow: 0.2, nod: 0.55, tilt: -0.25, hip: 1.2, arm: [{ a: 1.95, b: 0.42 }, { a: 1.92, b: 0.4 }], leg: [{ a: 0.04 }, { a: -0.04 }] },
  restless: 0.5,
};

export const BLEEDING_SAINT = humanoid({
  id: 'bleeding_saint',
  height: 1.85,
  build,
  caster: true,
  forms: ['', 'unbound'],
  upright: true,
  box: [-82, -195, 82, 8],
  style: base,
  styleFor: (form) => (form === 'unbound' ? { ...base, base: { bow: 0.05, nod: 0.2, tilt: -0.1, y: -12, air: true, arm: [{ a: 0.7, b: 0.4 }, { a: 0.75, b: 0.35 }], leg: [{ a: 0.03, b: 0.1, fl: 0.95 }, { a: -0.02, b: -0.05 }] }, restless: 1 } : base),
  adjust(pose, frame, p, form) {
    if (form === 'unbound') return { ...p, air: true, y: (p.y ?? 0) - 12 };
    return nailed(p, frame, pose);
  },
  stage(p, f) {
    reliquary(p, f, f.gore.extra.mass === 'mangled' || f.gore.extra.mass === 'severed');
  },
  look,
  over(p, sk, f, clip, at) {
    const g = f.gore;
    // the thorned embrace reaches out on the attack
    if (g.extra.extraArmL !== 'severed' && f.pose !== 'dead' && f.pose !== 'dying') {
      const reach = f.pose === 'attack' && clip.impact !== undefined ? Math.max(0, 1 - Math.abs(f.frame - clip.impact) / 3) : 0;
      thornArm(p, onTrunk(sk, 0.3, sk.b.waist * 1.1), reach, 0.6, f.tMs);
      if (f.pose === 'attack' && clip.impact !== undefined && f.frame === clip.impact) smear(p, (fr) => add(onTrunk(at(fr), 0.42, 30), 0, -10 + (fr - f.frame) * 10), f.frame - 1, f.frame, 6, { body: M.blood[5]!, hot: K.glint });
    } else if (g.extra.extraArmL === 'severed') {
      const s = onTrunk(sk, 0.3, sk.b.waist * 1.1);
      gore.stump(p, s, add(s, 5, -5), 2.6, { skin: M.fur, seed: 4 });
      if (g.bleed) gore.spurt(p, add(s, 5, -5), [0.8, -0.4], f.tMs, { seed: 3, power: 0.7 });
    }
    // severed hands stay nailed to the reliquary
    if (f.form !== 'unbound') {
      for (const i of [0, 1] as const) {
        if (g.arm[i] !== 'severed') continue;
        const s = i === 0 ? -1 : 1;
        const hx = s * 33;
        const hy = -LIFT - 67;
        p.ball(M.pallid, hx, hy, 2.4, 3, { mid: 4 });
        for (let k = 0; k < 4; k++) p.limb(M.pallid, [hx, hy], [hx + s * 3 + (k - 1.5) * 1.3, hy + 3.5], 0.6, 0.45, { mid: 4 });
        nail(p, [hx, hy]);
        gore.trickle(p, [hx - s, hy + 2], 14, { n: 2, seed: i, w: 0.6 });
      }
    }
    // tears of blood (cast): the vault weeps
    if (f.pose === 'cast' && f.frame >= 3 && f.frame <= 8) {
      for (let k = 0; k < 10; k++) {
        const x = -40 + noise3(k, 1, 9) * 80;
        const t = ((f.tMs / 500 + noise3(k, 2, 9)) % 1) * 170;
        p.stroke(K.fresh, 0.4, [x, -175 + t], [x, -171 + t]);
      }
    }
  },
});
