// beast_hound: bred in the crypt kennels on communion leavings; it hunts by the smell of open wounds. A lean,
// mangy hound seen head-on as it comes at the viewer: wolf head low and forward, a spiked iron collar with a
// snapped chain, ribs through split hide, forelegs planted wide, hind legs and the hackled back behind.
// Its own quadruped rig: crouch, lunge (toward the camera: it grows), head drop, jaw, leg lifts, fall.

import type { CreatureDef, Frame, GibPart } from './def';
import { furLimb, mane, tufts, wolfHead } from './fur';
import * as gore from './gore';
import { headGore } from './human';
import { K, M } from './mats';
import { add, lerp, type Painter, type Pt } from './paint';
import type { Clip, Key } from './rig';
import type { ActorPose } from './state';

const H = 58;

type HP = Record<'x' | 'y' | 'crouch' | 'lunge' | 'lean' | 'hx' | 'hy' | 'jaw' | 'fl' | 'fr' | 'hl' | 'hr' | 'tail' | 'fall' | 'ears', number>;
const Z: HP = { x: 0, y: 0, crouch: 0, lunge: 0, lean: 0, hx: 0, hy: 0, jaw: 0.25, fl: 0, fr: 0, hl: 0, hr: 0, tail: 0, fall: 0, ears: 0 };
const P = (o: Partial<HP>): HP => ({ ...Z, ...o });

interface HClip extends Clip {
  hk: readonly (readonly [number, HP])[];
}
function clip(n: number, keys: readonly (readonly [number, HP])[], o: { loop?: boolean; impact?: number } = {}): HClip {
  return { n, keys: keys.map(([f]) => [f, {}] as Key), hk: keys, ...(o.loop ? { loop: true } : {}), ...(o.impact !== undefined ? { impact: o.impact } : {}) };
}
function sampleH(c: HClip, fr: number): HP {
  const k = c.hk;
  if (fr <= k[0]![0]) return k[0]![1];
  for (let i = 0; i + 1 < k.length; i++) {
    const [f0, a] = k[i]!;
    const [f1, b] = k[i + 1]!;
    if (fr >= f0 && fr <= f1) {
      const t = f1 === f0 ? 1 : (fr - f0) / (f1 - f0);
      const e = t * t * (3 - 2 * t);
      const o = {} as HP;
      for (const key of Object.keys(Z) as (keyof HP)[]) o[key] = lerp(a[key], b[key], e);
      return o;
    }
  }
  return k[k.length - 1]![1];
}

const idleKeys: [number, HP][] = [];
for (let f = 0; f <= 12; f++) {
  const ph = (f / 12) * Math.PI * 2;
  idleKeys.push([f, P({ crouch: 0.38 + Math.sin(ph) * 0.04, hy: Math.sin(ph) * 0.6, jaw: 0.3 + Math.max(0, Math.sin(ph * 2)) * 0.15, tail: Math.sin(ph * 2) * 0.6, hx: Math.sin(ph * 0.5) * 0.8 })]);
}
const DEAD = P({ fall: Math.PI / 2, jaw: 0.6, crouch: 0.2, fl: 0.4, fr: -0.2, hl: 0.3, hr: -0.3, ears: 1 });
const CLIPS: Record<ActorPose, HClip> = {
  idle: clip(12, idleKeys, { loop: true }),
  attack: clip(11, [
    [0, P({ crouch: 0.15 })],
    [1, P({ crouch: 0.55, hy: 4, jaw: 0.5, ears: 1, tail: -0.5 })],
    [3, P({ crouch: 0.7, hy: 5, jaw: 0.6, ears: 1, y: 1 })],
    [4, P({ crouch: 0.1, lunge: 0.6, y: -6, hy: -3, jaw: 1, fl: 0.8, fr: 0.8 })],
    [5, P({ crouch: 0.2, lunge: 1, y: -2, hy: 0, jaw: 0.15, fl: 0.6, fr: 0.6 })],
    [6, P({ crouch: 0.25, lunge: 1, y: -1, hy: 1, jaw: 0.1, fl: 0.3, fr: 0.3 })],
    [8, P({ crouch: 0.35, lunge: 0.4, jaw: 0.6, hx: 3 })],
    [10, P({ crouch: 0.15 })],
  ], { impact: 5 }),
  cast: clip(11, [
    [0, P({ crouch: 0.15 })],
    [2, P({ crouch: 0.3, hy: 3, jaw: 0.2 })],
    [4, P({ crouch: -0.1, hy: -9, jaw: 1, ears: -0.5, tail: 0.4 })],
    [7, P({ crouch: -0.12, hy: -10, jaw: 1, ears: -0.5, tail: 0.5, hx: 1 })],
    [10, P({ crouch: 0.15 })],
  ], { impact: 4 }),
  hit: clip(7, [
    [0, P({ x: 4, y: -2, lean: 0.15, hx: 4, hy: -3, jaw: 0.8, ears: 1, crouch: 0.3 })],
    [1, P({ x: 3, lean: 0.1, hx: 3, hy: -1, jaw: 0.6, ears: 1, crouch: 0.3 })],
    [3, P({ x: 1, lean: 0.03, crouch: 0.25, jaw: 0.4 })],
    [6, P({ crouch: 0.15 })],
  ]),
  block: clip(8, [
    [0, P({ crouch: 0.8, hy: 4, jaw: 0.7, ears: 1, tail: -1 })],
    [4, P({ crouch: 0.86, hy: 4.5, jaw: 0.8, ears: 1, tail: -1 })],
    [8, P({ crouch: 0.8, hy: 4, jaw: 0.7, ears: 1, tail: -1 })],
  ], { loop: true }),
  dodge: clip(8, [
    [0, P({ crouch: 0.4 })],
    [1, P({ x: -14, y: -6, lean: -0.3, fl: 0.6, fr: 0.6, hl: 0.4, hr: 0.4 })],
    [2, P({ x: -26, y: -2, lean: -0.2, fl: 0.3, fr: 0.3 })],
    [4, P({ x: -26, crouch: 0.4, lean: -0.05 })],
    [6, P({ x: -8, crouch: 0.2 })],
    [7, P({ crouch: 0.15 })],
  ]),
  dying: clip(12, [
    [0, P({ x: 3, lean: 0.2, hy: -3, jaw: 1, ears: 1 })],
    [2, P({ crouch: 0.6, lean: 0.1, hy: 4, jaw: 0.8, ears: 1, fl: 0.2 })],
    [4, P({ crouch: 0.9, lean: 0.3, hy: 6, jaw: 0.7, ears: 1, fall: 0.5 })],
    [6, P({ crouch: 0.6, fall: 1.3, jaw: 0.6, ears: 1, fl: 0.4 })],
    [7, P({ crouch: 0.4, fall: 1.45, jaw: 0.6, ears: 1, fl: 0.5 })],
    [9, DEAD],
    [11, DEAD],
  ]),
  dead: clip(1, [[0, DEAD]]),
};

/** Adjust for lost legs: three legs (that corner sags), no hind legs (drags itself on the forelegs). */
function goreH(p: HP, f: Frame): HP {
  const g = f.gore;
  const o = { ...p };
  if (g.arm[0] === 'severed') o.lean -= 0.12;
  if (g.arm[1] === 'severed') o.lean += 0.12;
  if (g.leg[0] === 'severed' || g.leg[1] === 'severed') o.crouch += 0.25;
  if (g.leg[0] === 'severed' && g.leg[1] === 'severed') o.crouch += 0.35;
  if (g.arm[0] === 'mangled') o.fl = Math.max(o.fl, 0.5);
  if (g.arm[1] === 'mangled') o.fr = Math.max(o.fr, 0.5);
  return o;
}

function poseOf(f: Frame): HP {
  return goreH(sampleH(CLIPS[f.pose], f.frame), f);
}

function paintHound(p: Painter, f: Frame, hp: HP): void {
  const g = f.gore;
  const c = hp.crouch;
  const sc = 1 + hp.lunge * 0.25;
  const chestY = -30 + c * 9;
  const backY = -40 + c * 7;
  const furM = M.fur;
  const hide = M.hide;
  p.with({ pivot: [0, 0], angle: hp.fall, dx: hp.x - Math.sin(hp.fall) * 20, dy: hp.y - Math.sin(hp.fall) * 10 }, () => {
    p.with({ pivot: [0, chestY], sx: sc, sy: sc, angle: hp.lean }, () => {
      // tail behind, raised over the back
      const tb: Pt = [3, backY - 2];
      const tm: Pt = [8 + hp.tail * 3, backY - 7];
      p.limb(furM, tb, tm, 2.2, 1.6, { mid: 3, shift: -1 });
      p.limb(furM, tm, [13 + hp.tail * 6, backY - 6 + Math.abs(hp.tail) * 2], 1.6, 0.6, { mid: 3, shift: -1 });
      // hind legs (further back: smaller, darker, outward)
      for (const [i, lift] of [[0, hp.hl], [1, hp.hr]] as const) {
        const s = i === 0 ? -1 : 1;
        const hip: Pt = [s * 9, backY + 3];
        const paw: Pt = [s * 12, -3 - lift * 8 + c * 2];
        const hock: Pt = [s * 13.5, lerp(hip[1], paw[1], 0.6)];
        if (g.leg[i] === 'severed') {
          gore.stump(p, hip, [s * 12, hip[1] + 7], 3.2, { skin: hide, seed: 20 + i });
          continue;
        }
        // the haunch: a heavy rounded thigh bunched behind the shoulders
        p.ball(furM, hip[0] + s * 2, hip[1] + 3, 6.5, 7.5, { mid: 2 });
        tufts(p, [hip[0] + s * 7, hip[1] - 2], [hip[0] + s * 8, hip[1] + 8], 2.5, -s, { mat: furM, seed: 33 + i, mid: 2 });
        furLimb(p, hip, hock, 5, 2.6, { mat: furM, mid: 2, seed: 30 + i });
        p.limb(hide, hock, paw, 2.2, 1.6, { mid: 2 });
        p.ball(furM, paw[0], paw[1] + 1, 2.6, 1.5, { mid: 2 });
      }
      // the back seen over the shoulders: hackles raised
      p.cloth(hide, [[-11, chestY - 4], [-8, backY - 3], [0, backY - 5], [8, backY - 3], [11, chestY - 4], [0, chestY + 2]], { folds: 4, depth: 0.6, mid: 3, seed: 2 });
      tufts(p, [-10, backY - 2], [10, backY - 2], 2.2, 1, { mat: hide, len: 4.5, seed: 4, mid: 3 });
      // chest and belly
      p.ball(furM, 0, chestY + 2, 11.5, 13, { mid: 3 });
      // ribs through the split hide on one flank
      for (let k = 0; k < 4; k++) {
        const y = chestY - 1 + k * 3;
        p.line(hide[1]!, [5, y], [9, y + 1.2], [10.5, y + 2.5]);
        if (f.detail >= 2) p.line(hide[5]!, [5, y - 0.6], [8.5, y + 0.6]);
      }
      p.ball(M.meat, -6.5, chestY + 6, 2.5, 3.5, { mid: 2 });
      // belly line with guts if opened
      if (g.torso === 'mangled') gore.disembowel(p, 0, chestY + 6, chestY + 13, 7, -1);
      // gashes as its hit points drop
      const spots: [number, number, number][] = [[-5, -2, 0.6], [6, 4, -0.5], [-2, 8, 0.4], [7, -4, 0.7], [-8, 5, -0.3], [2, 0, -0.8]];
      for (let k = 0; k < g.cuts; k++) {
        const [cx, cy, sl] = spots[k]!;
        gore.cut(p, [cx - 2, chestY + cy - sl * 2], [cx + 2, chestY + cy + sl * 2], 0.6, k);
      }
      // forelegs: planted wide (or a stump, or broken)
      for (const [i, lift] of [[0, hp.fl], [1, hp.fr]] as const) {
        const s = i === 0 ? -1 : 1;
        const sh: Pt = [s * 8, chestY - 1];
        // elbows out, forearms raked back under the chest: a crouch ready to spring
        const el: Pt = [s * (11.5 + c * 3), chestY + 10 - lift * 6];
        const paw: Pt = [s * 9.5 + lift * s * 2, -2 - lift * 12 + c * 1];
        if (g.arm[i] === 'severed') {
          gore.stump(p, sh, [s * 10, chestY + 8], 3.6, { skin: hide, seed: 40 + i });
          continue;
        }
        furLimb(p, sh, el, 4.6, 3.2, { mat: furM, mid: 3, seed: 50 + i });
        if (g.arm[i] === 'mangled') {
          const kink: Pt = [el[0] + s * 4, el[1] + 4];
          p.limb(M.meat, el, kink, 2.6, 2.2, { mid: 3 });
          p.limb(M.bone, kink, add(kink, s * 3, -2), 0.8, 0.3, { mid: 5 });
          p.limb(hide, kink, [kink[0] - s * 1, -1.5], 2.1, 1.6, { mid: 3 });
          continue;
        }
        p.limb(hide, el, paw, 2.6, 1.9, { mid: 3 });
        // paw: toes and claws gripping the floor
        p.ball(furM, paw[0], paw[1] + 0.8, 3.4, 2, { mid: 3 });
        for (let t = 0; t < 4; t++) {
          const tx = paw[0] - 2.4 + t * 1.6;
          p.limb(M.bone, [tx, paw[1] + 1.6], [tx + (t - 1.5) * 0.4, paw[1] + 3.2], 0.55, 0.12, { mid: 4 });
        }
      }
      // collar: spiked iron, a snapped chain
      const cy = chestY - 6;
      p.limb(M.iron, [-8, cy], [8, cy + 0.5], 2, 2, { mid: 3, gloss: true });
      for (let k = 0; k < 5; k++) {
        const x = -6.5 + k * 3.2;
        p.limb(M.steel, [x, cy - 1.2], [x + (k - 2) * 0.4, cy - 4], 0.7, 0.1, { mid: 5 });
      }
      for (let k = 0; k < 4; k++) p.ball(M.iron, 2 + k * 0.6, cy + 2.5 + k * 2.3, 0.7, 1.1, { mid: 4 });
      // the head, low and forward
      const hx = hp.hx;
      const hy = chestY - 7 + hp.hy;
      if (g.head === 'severed') {
        gore.stump(p, [0, chestY], [0, cy - 2], 5, { skin: hide, seed: 60 });
        return;
      }
      mane(p, [hx, hy + 3], 6.5, 5, furM, 7);
      const m = wolfHead(p, hx, hy, 7.2, { fur: hide, eye: K.eyeRed, jaw: hp.jaw, snout: 0.7, ...(hp.ears > 0.5 ? { torn: 0 } : {}) }, g.eye);
      headGore(p, f, m, { fangs: true });
      if (f.detail >= 2) {
        // slaver
        p.line(M.linen[4]!, [hx - 2, hy + 7 + hp.jaw * 3], [hx - 2.3, hy + 10 + hp.jaw * 4]);
      }
    });
  });
}

function overHound(p: Painter, f: Frame, hp: HP): void {
  const g = f.gore;
  const c = hp.crouch;
  const chestY = -30 + c * 9;
  if (f.pose === 'dead') return;
  p.with({ pivot: [0, 0], angle: hp.fall, dx: hp.x, dy: hp.y }, () => {
    const pump = g.bleed && f.pose !== 'dying';
    for (const i of [0, 1] as const) {
      const s = i === 0 ? -1 : 1;
      if (g.arm[i] === 'severed') {
        if (pump) gore.spurt(p, [s * 10, chestY + 8], [s * 0.7, -0.3], f.tMs + i * 200, { seed: i, power: 0.7 });
        gore.drips(p, [s * 10, chestY + 10], f.tMs, { seed: i });
      }
    }
    if (g.head === 'severed' && pump) gore.spurt(p, [0, chestY - 8], [0.2, -1], f.tMs, { seed: 9, power: 0.9 });
  });
}

export const BEAST_HOUND: CreatureDef = {
  id: 'beast_hound',
  height: H / 100,
  box: [-48, -70, 48, 8],
  caster: true,
  plan: 'beast',
  blood: 'fresh',
  moonRim: true,
  forms: [''],
  clip: (pose) => CLIPS[pose],
  paint(p, f) {
    paintHound(p, f, poseOf(f));
  },
  over(p, f) {
    overHound(p, f, poseOf(f));
  },
  under(p, f) {
    const hp = poseOf(f);
    if (f.pose === 'dead') {
      gore.pool(p, 0, 30, 4, { seed: 2 });
      return;
    }
    const g = f.gore;
    if (g.arm.includes('severed') || g.leg.includes('severed') || g.head === 'severed' || g.torso === 'mangled') gore.pool(p, hp.x, 16, 3, { seed: 3 });
    gore.contact(p, hp.x, 18, 2.2);
  },
  gibBox: 16,
  gib(p: Painter, part: GibPart) {
    if (part === 'head') {
      gore.stump(p, [0, 10], [0, 5], 4, { skin: M.hide, seed: 2 });
      mane(p, [0, 1], 8, 6, M.hide, 7);
      wolfHead(p, 0, -1, 7, { fur: M.hide, eye: M.blood[2]!, jaw: 0.8, snout: 0.7 }, ['lost', 'intact']);
    } else {
      furLimb(p, [0, -10], [0, 2], 4.4, 3, { mat: M.fur, seed: 5 });
      p.limb(M.hide, [0, 2], [0.5, 11], 2.5, 1.8, { mid: 3 });
      p.ball(M.fur, 0.5, 12, 3.2, 2, { mid: 3 });
      gore.stump(p, [0, -4], [0, -11], 4.4, { skin: M.hide, seed: 3 });
    }
  },
};
