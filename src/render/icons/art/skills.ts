// 24×24 skill icons (weapon, rune, basic, enemy and tree skills) and spell icons.
//
// Skill = square plate (iron rim, dark field with a dim underglow in the damage colour) + a pictogram of the
// action; enemy skills get a blood-iron plate. Spell = round seal in the school colour with the spell's sigil
// faint in the field and a pictogram in front. Square vs round tells skill from spell at a glance.

import type { HeroSkillId, SpellId } from '../../../data/ids';
import type { SkillAnim } from '../../../sim/types';
import {
  INK, M, PixelBuffer, type Pt, bayer4, bl, bn, finish, fl, go, hashId, line, mask, orb, polyD, polyX, pts, px, ramp, rect, rod, ru,
  sk, sl, st, te, tone, vi, type RampName,
} from './kit';
import { bladeV, flame, gem, grip, knob, skull5 } from './parts';
import { SCHOOL_LOOK, SIGILS, schoolOf } from './sigils';
import { findSkill } from '../../../data/skills';

export const SKILL_PX = 24;

type Accent = 'phys' | 'blood' | 'fire' | 'frost' | 'shock' | 'holy' | 'occult' | 'blight' | 'guard' | 'bone' | 'stress';

const ACCENT: Record<Accent, RampName> = {
  phys: 'steel',
  blood: 'blood',
  fire: 'gold',
  frost: 'teal',
  shock: 'steel',
  holy: 'gold',
  occult: 'violet',
  blight: 'sick',
  guard: 'steel',
  bone: 'bone',
  stress: 'violet',
};

// ---- plates -----------------------------------------------------------------------------------------------------

function plate(accent: Accent, enemy = false): PixelBuffer {
  const g = new PixelBuffer(SKILL_PX, SKILL_PX);
  const r = ACCENT[accent];
  // field: dark stone with a dithered underglow in the accent ramp
  g.fillRect(2, 2, 20, 20, (x, y) => {
    const d = Math.hypot(x + 0.5 - 12, y + 0.5 - 13) / 10;
    const glow = r === 'steel' || r === 'bone' ? 2 : 1;
    if (d < 0.52 || (d < 0.66 && bayer4(x, y) < (0.66 - d) / 0.14)) return ramp(r, glow);
    return enemy ? bl(0) : st(1);
  });
  // rim: lit top-left, dark bottom-right; enemy plates in blood iron
  for (let i = 1; i < 23; i++) {
    g.set(i, 1, enemy ? bl(4) : sl(5));
    g.set(1, i, enemy ? bl(4) : sl(5));
    g.set(i, 22, enemy ? bl(1) : sl(2));
    g.set(22, i, enemy ? bl(1) : sl(2));
  }
  g.set(1, 1, enemy ? bl(6) : sl(7));
  g.set(22, 22, enemy ? bl(0) : sl(1));
  // corner rivets
  for (const [x, y] of [[2, 2], [21, 2], [2, 21], [21, 21]] as const) g.set(x, y, enemy ? bl(3) : sl(3));
  for (let i = 0; i < 24; i++) {
    g.set(i, 0, INK);
    g.set(0, i, INK);
    g.set(i, 23, INK);
    g.set(23, i, INK);
  }
  return g;
}

/** Compose: plate + pictogram (outlined on its own, then laid on the plate). */
function onPlate(base: PixelBuffer, pic: PixelBuffer): PixelBuffer {
  finish(pic);
  base.blit(pic, 0, 0, { map: (c, x, y) => (x < 1 || y < 1 || x > 22 || y > 22 ? 0 : c) });
  return base;
}

const pic = (): PixelBuffer => new PixelBuffer(SKILL_PX, SKILL_PX);

// ---- pictogram parts --------------------------------------------------------------------------------------------

/** A blade along a line from hilt (x0,y0) to tip (x1,y1), with guard and grip behind the hilt. */
function sword(g: PixelBuffer, x0: number, y0: number, x1: number, y1: number, o: { width?: number; ramp?: RampName; guard?: number; grip?: number } = {}): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const w = o.width ?? 1.2;
  const r = o.ramp ?? 'steel';
  // grip
  const gl = o.grip ?? 4;
  rod(g, x0 - ux * gl, y0 - uy * gl, x0, y0, 0.9, 0.9, M.leather);
  // blade with a bright edge on the lit side
  g.capsule(x0, y0, x1, y1, w, 0.3, (s) => (s > 0.4 ? ramp(r, 7) : s > -0.3 ? ramp(r, 5) : ramp(r, 3)));
  // guard perpendicular
  const gw = o.guard ?? 3;
  rod(g, x0 - uy * gw, y0 + ux * gw, x0 + uy * gw, y0 - ux * gw, 0.8, 0.8, M.steel);
  // pommel
  px(g, x0 - ux * (gl + 1), y0 - uy * (gl + 1), sl(6));
}

/** Crescent smear (motion arc): centre, radius, angles (radians, screen), thickness. */
function arc(g: PixelBuffer, cx: number, cy: number, r: number, a0: number, a1: number, thick: number, colour: (t: number) => number): void {
  const steps = Math.ceil(Math.abs(a1 - a0) * r * 2);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = a0 + (a1 - a0) * t;
    const th = Math.max(0.5, thick * Math.sin(Math.PI * t));
    for (let d = 0; d <= th; d += 0.5) {
      const x = cx + Math.cos(a) * (r - d);
      const y = cy + Math.sin(a) * (r - d);
      g.plot(Math.round(x), Math.round(y), d < 0.6 ? colour(t) : bn(5));
    }
  }
}

/** Impact burst (spiky star). */
function burst(g: PixelBuffer, cx: number, cy: number, r: number, outer: number, inner: number, spikes = 8): void {
  const p: Pt[] = [];
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i / (spikes * 2)) * Math.PI * 2 + 0.2;
    const rr = i % 2 === 0 ? r : r * 0.45;
    p.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  g.fillPolygon(p, outer);
  g.fillEllipse(Math.round(cx - r * 0.35), Math.round(cy - r * 0.35), Math.round(r * 0.7) + 1, Math.round(r * 0.7) + 1, inner);
}

function drops(g: PixelBuffer, list: readonly Pt[], fresh = true): void {
  for (const [x, y] of list) {
    px(g, x, y, fresh ? bl(6) : bl(4));
    px(g, x, y + 1, bl(4));
  }
}

function axeHead(g: PixelBuffer, hx: number, hy: number, scale = 1): void {
  // a small bearded axe head pointing left at (hx, hy) = socket position
  const s = scale;
  polyX(g, [[hx, hy - 3 * s], [hx - 5 * s, hy - 5 * s], [hx - 7 * s, hy - 3 * s], [hx - 7 * s, hy + 3 * s], [hx - 5 * s, hy + 6 * s], [hx, hy + 2 * s]], M.steel, 0.3);
  for (let y = Math.round(hy - 4 * s); y <= Math.round(hy + 5 * s); y++) {
    for (let x = Math.round(hx - 8 * s); x < hx; x++) {
      if (g.get(x, y) >>> 24 !== 0) {
        g.set(x, y, sl(8));
        break;
      }
    }
  }
}

function skullIcon(g: PixelBuffer, x: number, y: number, cracked = false): void {
  orb(g, x + 4, y + 4, 4, 4, M.bone);
  rect(g, x + 2, y + 7, 5, 3, bn(5));
  pts(g, [[x + 2, y + 4], [x + 3, y + 4], [x + 5, y + 4], [x + 6, y + 4], [x + 2, y + 5], [x + 6, y + 5]], INK);
  pts(g, [[x + 4, y + 6]], INK);
  pts(g, [[x + 3, y + 9], [x + 5, y + 9]], INK);
  if (cracked) pts(g, [[x + 4, y], [x + 5, y + 1], [x + 4, y + 2], [x + 5, y + 3]], INK);
}

function eye(g: PixelBuffer, cx: number, cy: number, iris: number, rx = 5): void {
  g.fillEllipse(cx - rx, cy - 2, rx * 2 + 1, 5, bn(6));
  g.fillEllipse(cx - 2, cy - 2, 5, 5, iris);
  px(g, cx, cy, INK);
  px(g, cx - 1, cy - 1, bn(7));
}

function shieldShape(g: PixelBuffer, x: number, y: number, w: number, h: number, face: typeof M.steel = M.steel): void {
  polyD(g, [[x, y], [x + w, y], [x + w, y + h * 0.55], [x + w / 2, y + h], [x, y + h * 0.55]], face, 0.25);
}

function fist(g: PixelBuffer, x: number, y: number): void {
  orb(g, x + 5, y + 5, 5, 4, M.flesh);
  for (let i = 0; i < 4; i++) px(g, x + 2 + i * 2, y + 2, fl(5));
  for (let i = 0; i < 3; i++) px(g, x + 3 + i * 2, y + 4, fl(2));
  rod(g, x + 5, y + 9, x + 5, y + 13, 2, 2, M.leather);
}

function lightning(g: PixelBuffer, pts2: readonly Pt[], c = sl(8), c2 = te(6)): void {
  for (let i = 0; i + 1 < pts2.length; i++) {
    const [a, b] = [pts2[i]!, pts2[i + 1]!];
    line(g, a[0] + 1, a[1], b[0] + 1, b[1], c2);
    line(g, a[0], a[1], b[0], b[1], c);
  }
}

function crystals(g: PixelBuffer, list: readonly Pt[]): void {
  for (const [x, y] of list) {
    pts(g, [[x, y - 2], [x - 1, y - 1], [x, y - 1], [x + 1, y - 1], [x - 1, y], [x, y], [x + 1, y], [x, y + 1]], te(6));
    px(g, x, y - 1, te(7));
  }
}

function soundWaves(g: PixelBuffer, x: number, y: number, c: number): void {
  for (let i = 0; i < 3; i++) arc(g, x, y, 4 + i * 3, -0.7, 0.7, 0.5, () => c);
}

// ---- hero skills ------------------------------------------------------------------------------------------------

type SkillPic = { accent: Accent; draw: (g: PixelBuffer) => void };

const HERO_PICS: Record<HeroSkillId, SkillPic> = {
  slash: { accent: 'phys', draw: (g) => { arc(g, 7, 17, 13, -1.45, 0.1, 2.5, () => bn(7)); sword(g, 6, 18, 17, 6); } },
  lunge: { accent: 'phys', draw: (g) => { sword(g, 7, 12, 21, 12, { guard: 3 }); for (const y of [8, 16]) line(g, 2, y, 8, y, bn(4)); line(g, 3, 12, 4, 12, bn(4)); } },
  riposte_stance: { accent: 'guard', draw: (g) => { sword(g, 5, 18, 18, 5); sword(g, 19, 18, 6, 5, { ramp: 'steel' }); burst(g, 12, 11, 3, go(5), go(7), 5); } },
  cleave: { accent: 'phys', draw: (g) => { arc(g, 12, 18, 11, -2.9, -0.2, 3, () => bn(7)); sword(g, 12, 19, 21, 9, { width: 1.8, guard: 4, grip: 5 }); } },
  overhead_smash: { accent: 'phys', draw: (g) => { burst(g, 12, 19, 5, bn(5), bn(7), 6); sword(g, 12, 6, 12, 18, { width: 1.8, guard: 4 }); pts(g, [[5, 5], [19, 5], [4, 8], [20, 8]], go(6)); } },
  hack: { accent: 'blood', draw: (g) => { rod(g, 17, 20, 13, 6, 1, 1, M.wood); axeHead(g, 13, 7); drops(g, [[4, 14], [6, 17], [3, 18]]); } },
  rend_limb: { accent: 'blood', draw: (g) => { rod(g, 3, 18, 12, 14, 2.2, 2, M.flesh); orb(g, 13, 14, 2, 2, M.bone); px(g, 14, 14, bl(6)); drops(g, [[15, 16], [16, 19], [14, 20]]); rod(g, 20, 21, 17, 6, 1, 1, M.wood); axeHead(g, 17, 7, 0.9); } },
  crush: { accent: 'bone', draw: (g) => { rod(g, 4, 21, 12, 12, 1, 1, M.darkSteel); orb(g, 14, 9, 5, 5, M.steel); for (const [x, y] of [[14, 3], [20, 9], [9, 6], [18, 14]] as const) px(g, x, y, sl(8)); pts(g, [[5, 6], [6, 7], [5, 8], [20, 18], [19, 19], [21, 20]], bn(6)); } },
  skull_bash: { accent: 'bone', draw: (g) => { skullIcon(g, 9, 9, true); rod(g, 3, 6, 7, 2, 1, 1, M.darkSteel); orb(g, 5, 7, 3, 3, M.steel); burst(g, 9, 9, 3, go(5), go(7), 5); } },
  thrust: { accent: 'phys', draw: (g) => { rod(g, 2, 13, 14, 13, 1, 1, M.wood); polyX(g, [[14, 11], [21, 13], [14, 15]], M.steel, 0.4); line(g, 15, 12, 20, 13, sl(8)); for (const y of [9, 17]) line(g, 3, y, 9, y, bn(4)); } },
  impale: { accent: 'phys', draw: (g) => { shieldShape(g, 7, 6, 10, 13, M.darkSteel); rod(g, 2, 12, 20, 12, 1, 1, M.wood); polyX(g, [[19, 10], [23, 12], [19, 14]], M.steel, 0.4); drops(g, [[12, 15], [13, 18]]); } },
  stab: { accent: 'phys', draw: (g) => { sword(g, 12, 7, 12, 19, { width: 1, guard: 3, grip: 4 }); drops(g, [[12, 20]]); pts(g, [[9, 17], [15, 17], [8, 19], [16, 19]], bn(5)); } },
  gouge_eye: { accent: 'blood', draw: (g) => { eye(g, 10, 15, te(5)); sword(g, 20, 4, 12, 13, { width: 0.9, guard: 2, grip: 3 }); drops(g, [[9, 18], [11, 20]]); } },
  reap: { accent: 'phys', draw: (g) => { arc(g, 12, 13, 10, -3.0, 0.0, 2.2, () => bn(7)); rod(g, 18, 21, 15, 4, 1, 1, M.darkWood); arc(g, 10, 9, 6, -2.8, -1.2, 1.6, () => sl(7)); } },
  harvest: { accent: 'blood', draw: (g) => { skullIcon(g, 4, 11); rod(g, 19, 21, 17, 3, 1, 1, M.darkWood); for (let i = 0; i <= 10; i++) { const t = i / 10; px(g, Math.round(17 - t * 11), Math.round(4 + t * t * 6), sl(7)); px(g, Math.round(17 - t * 11), Math.round(5 + t * t * 6), sl(4)); } drops(g, [[6, 21]]); } },
  saw: { accent: 'blood', draw: (g) => { polyX(g, [[8, 4], [15, 4], [15, 18], [8, 18]], M.steel, 0.3); for (let y = 4; y < 18; y += 2) px(g, 16, y, sl(5)); rod(g, 11, 18, 11, 22, 1, 1, M.darkWood); drops(g, [[4, 6], [5, 10], [3, 12], [18, 8], [19, 13]]); for (let y = 6; y < 16; y += 3) px(g, 9, y, bl(5)); } },
  trick_shift: { accent: 'phys', draw: (g) => { polyX(g, [[9, 6], [14, 6], [14, 15], [9, 15]], M.steel, 0.3); rod(g, 11, 15, 11, 20, 1, 1, M.darkWood); arc(g, 11, 12, 9, -2.6, -0.6, 1, () => go(6)); arc(g, 11, 12, 9, 0.5, 2.5, 1, () => go(6)); pts(g, [[18, 7], [19, 6], [17, 6], [4, 17], [3, 18], [5, 18]], go(6)); } },
  dig_in: { accent: 'guard', draw: (g) => { rect(g, 2, 18, 20, 3, ru(2)); polyX(g, [[8, 10], [16, 10], [16, 17], [12, 20], [8, 17]], M.iron, 0.3); rod(g, 12, 3, 12, 10, 1, 1, M.wood); rect(g, 10, 2, 5, 2, ru(4)); } },
  bury: { accent: 'stress', draw: (g) => { polyX(g, [[4, 9], [8, 5], [12, 9], [12, 20], [4, 20]], M.stone, 0.2); rect(g, 7, 10, 2, 6, st(3)); rect(g, 6, 12, 4, 1, st(3)); rect(g, 2, 19, 20, 3, ru(2)); rod(g, 18, 3, 16, 14, 1, 1, M.wood); polyX(g, [[13, 14], [19, 14], [19, 19], [16, 21], [13, 19]], M.iron, 0.3); } },
  shoot: { accent: 'fire', draw: (g) => { rod(g, 4, 13, 14, 13, 1.5, 1.5, M.darkSteel); polyD(g, [[3, 13], [8, 13], [6, 19], [3, 19]], M.wood); burst(g, 18, 13, 4, go(5), go(7), 7); px(g, 22, 13, go(7)); } },
  point_blank: { accent: 'fire', draw: (g) => { rod(g, 2, 15, 10, 15, 1.5, 1.5, M.darkSteel); polyD(g, [[2, 15], [5, 15], [4, 20], [2, 20]], M.wood); burst(g, 15, 13, 7, go(5), go(7), 9); drops(g, [[20, 5], [21, 9], [19, 20]]); } },
  shield_bash: { accent: 'guard', draw: (g) => { shieldShape(g, 4, 5, 12, 15); px(g, 10, 10, sl(8)); burst(g, 18, 11, 4, bn(6), bn(7), 6); } },
  brace: { accent: 'guard', draw: (g) => { shieldShape(g, 6, 4, 12, 16); rect(g, 11, 6, 2, 10, bl(4)); rect(g, 8, 9, 8, 2, bl(4)); for (const x of [3, 21]) line(g, x, 7, x, 16, bn(4)); } },
  burn: { accent: 'fire', draw: (g) => { rod(g, 6, 21, 12, 11, 1.4, 1.2, M.wood); flame(g, 14, 11, 9, 3.4, 2); } },
  ember_strike: { accent: 'fire', draw: (g) => { flame(g, 15, 10, 8, 3, 1); flame(g, 9, 16, 6, 2.4, 2); sword(g, 6, 18, 18, 5, { ramp: 'gold' }); } },
  rime_cut: { accent: 'frost', draw: (g) => { sword(g, 6, 18, 18, 5, { ramp: 'teal' }); crystals(g, [[8, 8], [17, 15], [12, 6]]); } },
  arc_lash: { accent: 'shock', draw: (g) => { sword(g, 6, 18, 18, 5); lightning(g, [[19, 3], [15, 9], [19, 11], [13, 19], [16, 20]]); } },
  blood_spray: { accent: 'blood', draw: (g) => { sword(g, 6, 18, 18, 5); drops(g, [[15, 11], [18, 9], [20, 12], [17, 15], [21, 6], [13, 14]]); arc(g, 8, 16, 11, -1.4, -0.1, 1.5, () => bl(6)); } },
  smite: { accent: 'holy', draw: (g) => { for (const [x, y] of [[3, 3], [7, 2], [12, 1], [17, 2], [21, 3]] as const) line(g, x, y, 12, 13, go(5)); burst(g, 12, 18, 4, go(6), go(7), 6); sword(g, 12, 3, 12, 17, { ramp: 'steel', guard: 4, grip: 3 }); } },
  void_rend: { accent: 'occult', draw: (g) => { g.fillEllipse(9, 4, 6, 16, vi(1)); g.strokeEllipse(9, 4, 6, 16, vi(5)); px(g, 12, 11, vi(6)); sword(g, 5, 19, 19, 5, { ramp: 'violet' }); } },
  unarmed_strike: { accent: 'phys', draw: (g) => { fist(g, 7, 4); burst(g, 17, 7, 4, bn(6), bn(7), 5); } },
  defend: { accent: 'guard', draw: (g) => { shieldShape(g, 5, 4, 14, 17, M.iron); g.strokeEllipse(9, 8, 6, 6, sl(7)); px(g, 12, 11, sl(8)); } },
  flee: { accent: 'stress', draw: (g) => { orb(g, 9, 5, 2, 2, M.flesh); rod(g, 9, 8, 8, 14, 1.4, 1.4, M.darkCloth); rod(g, 8, 14, 4, 20, 1, 1, M.darkCloth); rod(g, 8, 14, 12, 19, 1, 1, M.darkCloth); rod(g, 9, 10, 4, 12, 0.9, 0.9, M.darkCloth); rod(g, 9, 10, 13, 9, 0.9, 0.9, M.darkCloth); polyX(g, [[14, 11], [21, 11], [21, 8], [23, 12], [21, 16], [21, 13], [14, 13]], M.parchment); } },
};

// ---- enemy / tree skills (keyword-driven pictograms) ------------------------------------------------------------

/** A keyword as whole `_`-separated words of the skill id (`rusty_slash` is not a `lash`). */
const tok = (alts: string): RegExp => new RegExp(`(^|_)(${alts})(_|$)`);

const KEYWORDS: [RegExp, Accent, (g: PixelBuffer, h: number) => void][] = [
  [tok('bite|gnaw|chomp|gnash|swallow|gorge|maw|feast'), 'blood', (g) => { jaws(g); }],
  [tok('claw|talon|rend|pounce|maul'), 'blood', (g) => { for (let i = 0; i < 3; i++) { line(g, 6 + i * 4, 4, 10 + i * 4, 19, bl(6)); line(g, 7 + i * 4, 4, 11 + i * 4, 19, bl(4)); } }],
  [tok('arrow|shot|bow'), 'phys', (g) => { rod(g, 3, 20, 18, 5, 0.6, 0.6, M.wood); polyX(g, [[17, 3], [21, 3], [21, 7]], M.steel, 0.5); pts(g, [[3, 17], [2, 18], [5, 20], [6, 21]], bn(6)); }],
  [tok('bolt|spit'), 'occult', (g, h) => { const r: RampName = h % 2 ? 'violet' : 'blood'; orb(g, 15, 9, 4, 4, { ramp: r, base: 4, shadow: 2, light: 2 }); for (let i = 0; i < 4; i++) line(g, 4 + i, 18 - i, 10 + i, 12 - i, ramp(r, 3 + (i % 2))); }],
  [tok('howl|shriek|wail|roar|squeal|scream|crescendo|dirge|choir|discord'), 'stress', (g) => { orb(g, 7, 12, 4, 5, M.oldBone); g.fillEllipse(5, 11, 4, 5, INK); soundWaves(g, 10, 12, vi(6)); }],
  [tok('sermon|chant|litany|condemn|blessing|miracle|whisper'), 'occult', (g) => { polyD(g, [[3, 7], [12, 9], [21, 7], [21, 19], [12, 21], [3, 19]], M.parchment); line(g, 12, 9, 12, 21, bn(3)); for (let y = 11; y < 19; y += 2) { line(g, 5, y, 10, y + 1, bn(3)); line(g, 14, y + 1, 19, y, bn(3)); } px(g, 12, 4, vi(6)); }],
  [tok('raise|call|birth|brood|interred|summon|groom|pilgrims'), 'bone', (g) => { rect(g, 2, 18, 20, 4, ru(2)); rod(g, 12, 18, 12, 10, 1.2, 1.2, M.bone); for (const dx of [-3, -1, 1, 3]) rod(g, 12 + dx * 0.5, 10, 12 + dx, 5, 0.6, 0.6, M.bone); skull5(g, 4, 13, 6); }],
  [tok('mend|transfusion|tears|sanguine_blessing|heal'), 'blood', (g) => { polyX(g, [[12, 3], [18, 12], [18, 16], [12, 21], [6, 16], [6, 12]], M.blood, 0.3); rect(g, 11, 9, 2, 8, bn(7)); rect(g, 8, 12, 8, 2, bn(7)); }],
  [tok('curse|hemorrhage|stigmata|mesmerize|presence|gaze|condemn'), 'occult', (g) => { eye(g, 12, 12, vi(5), 7); for (const [x, y] of [[4, 5], [20, 5], [4, 19], [20, 19]] as const) px(g, x, y, vi(6)); }],
  [tok('breath|plague|marrow_storm'), 'blight', (g) => { for (const [x, y, r] of [[8, 13, 4], [14, 10, 5], [16, 16, 4]] as const) orb(g, x, y, r, r, M.sick); pts(g, [[6, 6], [19, 5], [4, 20]], sk(6)); }],
  [tok('tentacle|tail|lash|chain|drag|cage'), 'occult', (g) => { for (let i = 0; i < 16; i++) { const t = i / 15; rod(g, 4 + t * 15, 20 - t * 14 + Math.sin(t * 7) * 3, 4 + t * 15, 20 - t * 14 + Math.sin(t * 7) * 3, 2 - t * 1.4, 2 - t * 1.4, M.violet); } }],
  [tok('kiss|embrace|veil|dance|waltz'), 'blood', (g) => { g.fillEllipse(5, 9, 14, 7, bl(5)); line(g, 6, 12, 17, 12, bl(2)); pts(g, [[8, 10], [15, 10]], bl(7)); }],
  [tok('knife|sacrificial'), 'blood', (g) => { sword(g, 7, 18, 17, 6, { width: 1, guard: 2, grip: 3 }); drops(g, [[17, 9], [19, 12]]); }],
  [tok('shield|wall|shove'), 'guard', (g) => { shieldShape(g, 5, 4, 14, 17, M.iron); }],
  [tok('flagellate|scourge|flail'), 'blood', (g) => { rod(g, 4, 20, 9, 13, 1.2, 1, M.wood); for (const [x, y] of [[18, 6], [20, 11], [16, 3]] as const) { line(g, 9, 13, x, y, bn(4)); orb(g, x, y, 1, 1, M.iron); } drops(g, [[14, 17], [17, 19]]); }],
  [tok('frenzy|bloodlust'), 'blood', (g) => { skullIcon(g, 8, 6); drops(g, [[5, 18], [19, 17], [12, 20]]); }],
  [/./, 'phys', (g) => { arc(g, 7, 17, 13, -1.45, 0.1, 2.5, () => bn(7)); sword(g, 6, 18, 17, 6, { ramp: 'steel' }); }],
];

function jaws(g: PixelBuffer): void {
  g.fillEllipse(3, 5, 18, 14, bl(2));
  g.fillEllipse(5, 9, 14, 6, INK);
  for (let x = 5; x < 19; x += 2) {
    pts(g, [[x, 8], [x, 9]], bn(7));
    pts(g, [[x + 1, 15], [x + 1, 14]], bn(6));
  }
}

const ANIM_PICS: Record<SkillAnim, (g: PixelBuffer, h: number) => void> = {
  swing_light: (g) => { arc(g, 7, 17, 13, -1.45, 0.1, 2.5, () => bn(7)); sword(g, 6, 18, 17, 6); },
  swing_heavy: (g) => { arc(g, 12, 18, 11, -2.9, -0.2, 3, () => bn(7)); sword(g, 12, 19, 21, 9, { width: 1.8, guard: 4, grip: 5 }); },
  thrust: (g) => { rod(g, 2, 13, 14, 13, 1, 1, M.wood); polyX(g, [[14, 11], [21, 13], [14, 15]], M.steel, 0.4); },
  stab: (g) => { sword(g, 7, 18, 17, 6, { width: 1, guard: 2, grip: 3 }); drops(g, [[17, 9], [19, 12]]); },
  shoot: (g) => { rod(g, 3, 20, 18, 5, 0.6, 0.6, M.wood); polyX(g, [[17, 3], [21, 3], [21, 7]], M.steel, 0.5); },
  throw: (g) => { rod(g, 4, 18, 15, 8, 1, 1, M.darkSteel); orb(g, 17, 6, 3, 3, M.iron); for (let i = 0; i < 3; i++) px(g, 4 + i * 3, 20 - i, bn(4)); },
  cast: (g, h) => { const r: RampName = h % 2 ? 'violet' : 'blood'; orb(g, 15, 9, 4, 4, { ramp: r, base: 4, shadow: 2, light: 2 }); for (let i = 0; i < 4; i++) line(g, 4 + i, 18 - i, 10 + i, 12 - i, ramp(r, 3 + (i % 2))); },
  guard: (g) => { shieldShape(g, 5, 4, 14, 17, M.iron); },
  bite: (g) => { jaws(g); },
  claw: (g) => { for (let i = 0; i < 3; i++) { line(g, 6 + i * 4, 4, 10 + i * 4, 19, bl(6)); line(g, 7 + i * 4, 4, 11 + i * 4, 19, bl(4)); } },
  slam: (g) => { burst(g, 12, 16, 7, bn(5), bn(7), 7); fist(g, 7, 2); },
  breath: (g) => { for (const [x, y, r] of [[8, 13, 4], [14, 10, 5], [16, 16, 4]] as const) orb(g, x, y, r, r, M.sick); },
  shriek: (g) => { orb(g, 7, 12, 4, 5, M.oldBone); g.fillEllipse(5, 11, 4, 5, INK); soundWaves(g, 10, 12, vi(6)); },
  buff: (g) => { for (const x of [6, 12, 18]) { polyX(g, [[x - 3, 12], [x, 6], [x + 3, 12]], M.gold, 0.3); rect(g, x - 1, 12, 3, 7, go(4)); } },
  use_item: (g) => { orb(g, 12, 15, 6, 6, M.blood); rect(g, 10, 4, 4, 5, sl(4)); },
  flee: (g) => { polyX(g, [[4, 11], [16, 11], [16, 7], [21, 12], [16, 17], [16, 13], [4, 13]], M.parchment); },
};

const DAMAGE_ACCENT: Record<string, Accent> = {
  slash: 'phys', pierce: 'phys', blunt: 'bone', fire: 'fire', frost: 'frost', shock: 'shock', blight: 'blight', holy: 'holy', occult: 'occult', stress: 'stress',
};

// ---- public -----------------------------------------------------------------------------------------------------

/** Family names of the keyword pictograms, in the order of `KEYWORDS` (the last, the generic strike, has none). */
const KEYWORD_FAMILY = ['bite', 'claw', 'arrow', 'bolt', 'shriek', 'sermon', 'raise', 'mend', 'curse', 'breath', 'lash', 'kiss', 'knife', 'shield', 'scourge', 'frenzy'] as const;

/** The family a skill animation's pictogram belongs to (several animations share one picture). */
const ANIM_FAMILY: Record<SkillAnim, string> = {
  swing_light: 'swing_light', swing_heavy: 'swing_heavy', thrust: 'thrust', stab: 'knife', shoot: 'arrow', throw: 'throw', cast: 'bolt',
  guard: 'shield', bite: 'bite', claw: 'claw', slam: 'slam', breath: 'breath', shriek: 'shriek', buff: 'buff', use_item: 'use_item', flee: 'flee',
};

/**
 * The pictogram family of an ENEMY skill, as `enemy_<family>` (`enemy_bite`, `enemy_shriek`, `enemy_swing_heavy`…):
 * the same choice `skillArt` makes — a named keyword of the id first, else the skill's animation, else the generic
 * light swing. The v2 icon pack draws one picture per family (src/render/icons `skillIcon`). Hero and tree skills
 * have no family (''): they are drawn one by one.
 */
export function skillFamily(id: string): string {
  if (!id.startsWith('enemy_')) return '';
  const key = id.replace(/^enemy_/, '');
  const at = KEYWORDS.slice(0, -1).findIndex(([re]) => re.test(key));
  if (at >= 0) return `enemy_${KEYWORD_FAMILY[at]!}`;
  const def = findSkill(id);
  return `enemy_${def ? ANIM_FAMILY[def.anim] : 'swing_light'}`;
}

export function skillArt(id: string): PixelBuffer {
  const hero = (HERO_PICS as Partial<Record<string, SkillPic>>)[id];
  if (hero) {
    const p = pic();
    hero.draw(p);
    return onPlate(plate(hero.accent), p);
  }
  const enemy = id.startsWith('enemy_');
  const key = id.replace(/^(enemy|tree)_/, '');
  const def = findSkill(id);
  // a named keyword first (bite, howl, sermon…), else the skill's animation, else a generic strike
  const named = KEYWORDS.slice(0, -1).find(([re]) => re.test(key));
  const p = pic();
  const h = hashId(id);
  let accent: Accent;
  if (named) {
    named[2](p, h);
    accent = named[1];
  } else if (def) {
    ANIM_PICS[def.anim](p, h);
    accent = 'phys';
  } else {
    KEYWORDS[KEYWORDS.length - 1]![2](p, h);
    accent = 'phys';
  }
  const dmg = def?.effects.find((e): e is Extract<typeof e, { kind: 'damage' }> => e.kind === 'damage');
  const dt = dmg && 'damageType' in dmg ? String(dmg.damageType) : '';
  if (/blood|crimson|sanguine|hemorrhage/.test(key)) accent = 'blood';
  else if (DAMAGE_ACCENT[dt] && DAMAGE_ACCENT[dt] !== 'phys') accent = DAMAGE_ACCENT[dt]!;
  else if (/dark|void|whisper/.test(key)) accent = 'occult';
  else if (/bone|marrow|warden/.test(key)) accent = 'bone';
  return onPlate(plate(accent, enemy), p);
}

// ---- spells -----------------------------------------------------------------------------------------------------

const SPELL_PICS: Record<SpellId, (g: PixelBuffer) => void> = {
  ember_volley: (g) => { for (const [x, y] of [[7, 15], [12, 10], [17, 14]] as const) { orb(g, x, y, 2, 2, M.gold); for (let i = 1; i < 4; i++) px(g, x - i, y + i, go(4 - (i > 2 ? 1 : 0))); px(g, x, y, go(7)); } },
  pyre: (g) => { flame(g, 12, 17, 15, 5.5, 1); flame(g, 7, 17, 8, 2.4, 3); flame(g, 17, 17, 9, 2.6, 5); rod(g, 4, 20, 20, 16, 1.2, 1.2, M.darkWood); rod(g, 4, 16, 20, 20, 1.2, 1.2, M.wood); },
  rime_shard: (g) => { polyX(g, [[12, 3], [16, 10], [13, 21], [9, 12]], M.teal, 0.3); line(g, 12, 4, 11, 19, te(7)); crystals(g, [[6, 16], [18, 15]]); },
  grave_chill: (g) => { skullIcon(g, 5, 7); for (let i = 0; i < 4; i++) line(g, 14, 12 + i, 21, 9 + i * 3, te(6 - (i % 2))); crystals(g, [[19, 6]]); },
  storm_litany: (g) => { for (const [x, y, r] of [[8, 6, 4], [14, 5, 5], [18, 7, 3]] as const) orb(g, x, y, r, 3, M.darkCloth); lightning(g, [[13, 9], [10, 14], [14, 15], [10, 21]]); },
  lux_benedicta: (g) => { for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; line(g, 12, 12, Math.round(12 + Math.cos(a) * 9), Math.round(12 + Math.sin(a) * 9), go(5)); } orb(g, 12, 12, 4, 4, M.gold); px(g, 11, 11, go(7)); },
  rite_of_mending: (g) => {
    // a heart sewn shut under a halo
    g.fillEllipse(6, 3, 12, 4, 0);
    g.strokeEllipse(7, 3, 10, 4, go(7));
    for (const cx of [9, 15]) orb(g, cx, 11, 4, 4, M.blood);
    g.fillPolygon([[5, 12], [19, 12], [12, 21]], (x, y) => (x < 11 ? bl(5) : x < 15 ? bl(4) : bl(3)));
    px(g, 8, 9, bl(7));
    for (let y = 9; y < 19; y += 2) { px(g, 11, y, bn(7)); px(g, 13, y + 1, bn(7)); px(g, 12, y, bn(5)); }
  },
  consecrate: (g) => { g.strokeEllipse(3, 14, 18, 7, go(6)); g.strokeEllipse(5, 15, 14, 5, go(4)); rect(g, 11, 4, 2, 13, go(6)); rect(g, 8, 7, 8, 2, go(6)); px(g, 11, 4, go(7)); },
  sanguine_lance: (g) => { rod(g, 4, 20, 17, 7, 1.4, 1.2, { ramp: 'blood', base: 6, shadow: 2, light: 1 }); polyX(g, [[15, 5], [21, 3], [19, 9]], { ramp: 'blood', base: 6, shadow: 2, light: 1 }, 0.6); line(g, 5, 19, 16, 8, bl(7)); drops(g, [[6, 14], [9, 20]]); },
  hemoplague: (g) => { for (const [x, y] of [[7, 7], [16, 8], [11, 15]] as const) { polyX(g, [[x, y - 4], [x + 3, y + 1], [x, y + 4], [x - 3, y + 1]], M.blood, 0.3); px(g, x - 1, y, bl(7)); } pts(g, [[4, 19], [19, 18], [20, 14]], sk(6)); },
  blood_pact: (g) => { polyX(g, [[5, 6], [12, 4], [19, 6], [19, 17], [5, 17]], M.parchment); for (let y = 8; y < 15; y += 2) line(g, 7, y, 16, y, bn(3)); drops(g, [[14, 14], [12, 18], [13, 20]]); orb(g, 15, 15, 2, 2, M.blood); },
  whispers_of_the_void: (g) => {
    // a pale ear and the voice curling into it
    mask(g, ['..####..', '.#....#.', '#..##..#', '#.#..#.#', '#.#...#.', '#..#....', '.#..#...', '..##....', '....#...', '...#....'], 11, 5, bn(6));
    mask(g, ['..####..', '.#....#.', '#..##..#', '#.#..#.#'], 12, 6, bn(4));
    for (let i = 0; i < 3; i++) arc(g, 12, 11, 4 + i * 3, 2.3, 3.9, 0.5, () => vi(6 - i));
    px(g, 3, 9, vi(6));
    px(g, 4, 15, vi(5));
  },
  eldritch_gaze: (g) => { eye(g, 12, 12, sk(6), 7); for (const [x, y, x2, y2] of [[4, 8, 1, 4], [20, 8, 23, 4], [4, 16, 1, 20], [20, 16, 23, 20]] as const) line(g, x, y, x2, y2, vi(5)); },
  corpse_explosion: (g) => { burst(g, 12, 12, 9, bl(5), go(6), 9); skullIcon(g, 8, 8); drops(g, [[3, 4], [21, 5], [2, 20]]); },
  bone_thrall: (g) => { skullIcon(g, 8, 3); rod(g, 12, 13, 12, 20, 1, 1, M.bone); for (const y of [15, 17, 19]) line(g, 9, y, 15, y, bn(5)); rod(g, 8, 14, 4, 19, 0.8, 0.8, M.bone); rod(g, 16, 14, 20, 19, 0.8, 0.8, M.bone); },
  sanctuary: (g) => { for (let x = 3; x <= 21; x++) { const y = Math.round(20 - Math.sqrt(Math.max(0, 81 - (x - 12) ** 2)) * 1.6); px(g, x, Math.max(3, y), go(6)); } line(g, 3, 20, 21, 20, go(5)); rect(g, 11, 9, 2, 8, go(7)); rect(g, 9, 11, 6, 2, go(7)); },
  sight_beyond: (g) => { polyX(g, [[12, 3], [21, 19], [3, 19]], M.violet, 0.2); eye(g, 12, 13, te(6), 4); },
  umbral_step: (g) => { for (const [x, y] of [[6, 17], [11, 12], [16, 7]] as const) { g.fillEllipse(x - 2, y - 3, 4, 6, vi(3)); px(g, x - 1, y - 3, vi(5)); } g.fillEllipse(14, 2, 8, 20, 0); arc(g, 19, 12, 8, 1.8, 4.4, 2, () => vi(5)); },
};

export function spellArt(id: SpellId): PixelBuffer {
  const look = SCHOOL_LOOK[schoolOf(id)];
  const r = look.ramp;
  const g = new PixelBuffer(SKILL_PX, SKILL_PX);
  // round seal: ink, rim in the school colour (lit top-left), dark field tinted by the school
  g.fillEllipse(0, 0, 24, 24, INK);
  g.fillEllipse(1, 1, 22, 22, (x, y) => (x + y < 22 ? ramp(r, look.seal) : ramp(r, look.seal - 2)));
  g.fillEllipse(3, 3, 18, 18, (x, y) => {
    const d = Math.hypot(x + 0.5 - 12, y + 0.5 - 12) / 9;
    return d < 0.55 + bayer4(x, y) * 0.3 ? ramp(r === 'bone' ? 'stone' : r, r === 'bone' ? 3 : 1) : st(1);
  });
  // the sigil, faint, behind the picture
  mask(g, SIGILS[id], 8, 8, ramp(r === 'bone' ? 'stone' : r, r === 'bone' ? 4 : 2));
  const p = new PixelBuffer(SKILL_PX, SKILL_PX);
  SPELL_PICS[id](p);
  finish(p);
  const inside = (x: number, y: number) => Math.hypot(x + 0.5 - 12, y + 0.5 - 12) <= 10;
  g.blit(p, 0, 0, { map: (c, x, y) => (inside(x, y) ? c : 0) });
  // a gold or steel stud at the top of the seal
  px(g, 12, 1, look.metal === 'gold' ? go(6) : sl(7));
  return g;
}

void [bladeV, gem, grip, knob, sk, te, tone, vi];
