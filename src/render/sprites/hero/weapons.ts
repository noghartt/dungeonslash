// Hero weapon visuals: every main-hand base (drawn along the `weaponF` bone, pointing from the near hand) and every
// off-hand base (on the far hand, `weaponB`). Distinct silhouettes and materials per base; all procedural on the
// toolkit's blade/capsule/polygon primitives.

import type { PixelBuffer } from '../../pixel/buffer';
import { tone, type Material } from '../../pixel/materials';
import { INK, PAL } from '../../pixel/palette';
import { hash3 } from '../../pixel/prng';
import { stepTime, type BoneXf, type RigContext } from '../../pixel/rig';
import type { Light } from '../../pixel/light';
import { LIGHT } from '../../pixel/light';
import type { ItemBaseId } from '../../../data/ids';
import { along, drawBlade } from '../humanoid';

const S = PAL.stone;
const R = PAL.rust;
const B = PAL.bone;
const BL = PAL.blood;
const ST = PAL.steel;
const G = PAL.gold;
const V = PAL.violet;

export type WeaponClass = 'unarmed' | 'blade' | 'greatblade' | 'axe' | 'greataxe' | 'blunt' | 'greatblunt' | 'spear' | 'polearm' | 'dagger' | 'scythe' | 'cleaver' | 'shovel';

export interface WeaponVisual {
  cls: WeaponClass;
  hands: 1 | 2;
  /** length of the weapon from the near hand to its tip (the weaponF bone is stretched to it) */
  len: number;
  /** where the far hand grips on two-handed weapons (px along the bone, negative = behind the near hand) */
  grip2?: number;
  draw(g: PixelBuffer, b: BoneXf, ctx: RigContext): void;
}

const P = (b: BoneXf, d: number, side = 0): [number, number] => {
  const [x, y] = along(b, d, side);
  return [Math.round(x), Math.round(y)];
};

/** A shaft (wood/iron) from d0 to d1 along the bone. */
function shaft(g: PixelBuffer, b: BoneXf, d0: number, d1: number, r: number, m: Material, light: readonly [number, number]): void {
  const [x0, y0] = along(b, d0);
  const [x1, y1] = along(b, d1);
  g.capsule(x0, y0, x1, y1, r, r, (s, _t, x, y) => tone(m, s, x, y), light);
}

/** Leather grip wrap with alternating bands. */
function grip(g: PixelBuffer, b: BoneXf, d0: number, d1: number, dark = R[2]!, lit = R[4]!): void {
  for (let d = d0; d <= d1; d++) {
    g.plot(...P(b, d), d % 2 === 0 ? lit : dark);
    g.plot(...P(b, d, 1), R[1]!);
  }
}

/** A crossguard across the bone at d, half-width w. */
function guard(g: PixelBuffer, b: BoneXf, d: number, w: number, c = ST[5]!, tips = false): void {
  const a = P(b, d, w);
  const z = P(b, d, -w);
  g.line(a[0], a[1], z[0], z[1], c);
  const a2 = P(b, d + 1, w);
  const z2 = P(b, d + 1, -w);
  g.line(a2[0], a2[1], z2[0], z2[1], ST[2]!);
  if (tips) {
    g.plot(...P(b, d + 2, w), c);
    g.plot(...P(b, d + 2, -w), c);
  }
}

function pommel(g: PixelBuffer, b: BoneXf, d: number, c = ST[6]!): void {
  const [x, y] = P(b, d);
  g.fillRect(x - 1, y - 1, 3, 3, ST[3]!);
  g.plot(x - 1, y - 1, c);
}

const WOOD: Material = { ramp: 'rust', base: 3, shadow: 1, light: 1 };
const DARKWOOD: Material = { ramp: 'rust', base: 2, shadow: 1, light: 1 };
const IRON: Material = { ramp: 'steel', base: 3, shadow: 1, light: 2, specular: true };
const BRIGHT: Material = { ramp: 'steel', base: 5, shadow: 2, light: 2, specular: true };

/** Polygon in bone space: points as [along, side]. */
function head(g: PixelBuffer, b: BoneXf, pts: [number, number][], m: Material, light: readonly [number, number], edgeSide = 0): void {
  const world = pts.map(([d, s]) => along(b, d, s));
  const cx = world.reduce((n, p) => n + p[0], 0) / world.length;
  const cy = world.reduce((n, p) => n + p[1], 0) / world.length;
  g.fillPolygon(world, (x, y) => {
    const s = ((x - cx) * light[0] + (y - cy) * light[1]) / 4;
    return tone(m, Math.max(-1, Math.min(1, s)), x, y);
  });
  if (edgeSide) {
    // a bright cutting edge along the outermost points on the edge side
    const edge = pts.filter(([, s]) => Math.sign(s) === Math.sign(edgeSide) && Math.abs(s) >= Math.max(...pts.map(([, q]) => Math.abs(q) * (Math.sign(q) === Math.sign(edgeSide) ? 1 : 0))) - 1.5);
    for (let i = 0; i + 1 < edge.length; i++) {
      const a = along(b, edge[i]![0], edge[i]![1]);
      const z = along(b, edge[i + 1]![0], edge[i + 1]![1]);
      g.line(Math.round(a[0]), Math.round(a[1]), Math.round(z[0]), Math.round(z[1]), ST[7]!);
    }
  }
}

const V_ = (cls: WeaponClass, hands: 1 | 2, len: number, draw: WeaponVisual['draw'], grip2?: number): WeaponVisual => ({ cls, hands, len, draw, grip2 });

export const WEAPONS: Partial<Record<ItemBaseId, WeaponVisual>> = {
  rusted_shortsword: V_('blade', 1, 22, (g, b) => {
    grip(g, b, -4, 1, R[1]!, R[3]!);
    pommel(g, b, -5, R[4]!);
    guard(g, b, 2, 2, R[4]!);
    drawBlade(g, b, { from: 4, to: b.len, width: (t) => (t > 0.85 ? 1.4 * (1 - t) / 0.15 + 0.2 : 1.4), edgeSide: -1, rust: 0.4, seed: 21 });
    g.set(...P(b, 12, -1.6), 0);
  }),
  longsword: V_('blade', 1, 34, (g, b) => {
    grip(g, b, -5, 1);
    pommel(g, b, -6);
    guard(g, b, 2, 4, ST[6]!, true);
    drawBlade(g, b, { from: 4, to: b.len, width: (t) => (t > 0.8 ? 1.7 * (1 - t) / 0.2 + 0.2 : 1.7), edgeSide: -1, seed: 22 });
    for (let d = 6; d < b.len - 6; d++) g.plot(...P(b, d), ST[3]!); // fuller
  }),
  // hand-and-a-half: a 44 px blade, wider than the longsword, a grip long enough for both hands
  bastard_sword: V_('greatblade', 2, 48, (g, b) => {
    grip(g, b, -11, 1);
    pommel(g, b, -12);
    guard(g, b, 2, 5, ST[6]!);
    g.plot(...P(b, 4, 5), ST[5]!);
    g.plot(...P(b, 4, -5), ST[5]!);
    drawBlade(g, b, { from: 4, to: b.len, width: (t) => (t > 0.84 ? 2.3 * (1 - t) / 0.16 + 0.3 : 2.3), edgeSide: -1, seed: 23 });
    for (let d = 6; d < b.len - 8; d++) g.plot(...P(b, d), ST[3]!);
  }, -8),
  // the greatsword: a 60 px blade over 3 px wide, leather-wrapped ricasso with parrying hooks, a long two-hand grip
  zweihander: V_('greatblade', 2, 74, (g, b) => {
    grip(g, b, -15, 1);
    pommel(g, b, -16, ST[7]!);
    guard(g, b, 2, 7, ST[6]!, true);
    drawBlade(g, b, { from: 3, to: 13, width: () => 1.5, edgeSide: -1, seed: 24 });
    for (let d = 4; d < 12; d++) g.plot(...P(b, d), d % 2 ? R[2]! : R[4]!);
    for (const sd of [3.5, -3.5]) {
      g.plot(...P(b, 13, sd), ST[6]!);
      g.plot(...P(b, 12, sd * 1.15), ST[4]!);
    }
    drawBlade(g, b, { from: 14, to: b.len, width: (t) => (t > 0.86 ? 3.1 * (1 - t) / 0.14 + 0.3 : 3.1 - t * 0.5), edgeSide: -1, seed: 25 });
    for (let d = 15; d < b.len - 9; d++) {
      g.plot(...P(b, d, 0.4), ST[3]!);
      g.plot(...P(b, d, -0.6), ST[4]!);
    }
  }, -11),
  hatchet: V_('axe', 1, 21, (g, b, c) => {
    shaft(g, b, -3, 19, 1.3, WOOD, c.light);
    head(g, b, [[13, 1], [13, -6], [15, -8], [20, -8], [21, -5], [19, 2], [14, 2]], IRON, c.light, -1);
    g.plot(...P(b, 16, 1.5), ST[2]!);
  }),
  bearded_axe: V_('axe', 1, 25, (g, b, c) => {
    shaft(g, b, -3, 25, 1.4, WOOD, c.light);
    // the beard hangs down along the haft
    head(g, b, [[19, 1], [19, -4], [20, -8], [27, -9], [27, -4], [24, -2], [21, 0], [21, 1]], IRON, c.light, -1);
    head(g, b, [[21, 0], [18, 1], [15, -1], [14, -5], [17, -7]], IRON, c.light);
    g.plot(...P(b, 21, 1.5), ST[5]!);
  }),
  executioner_axe: V_('greataxe', 2, 38, (g, b, c) => {
    shaft(g, b, -11, 38, 1.5, DARKWOOD, c.light);
    // a huge crescent blade and a back spike
    head(g, b, [[26, 1], [25, -3], [24, -8], [27, -11], [33, -12], [38, -10], [39, -6], [37, -2], [35, 1]], { ramp: 'steel', base: 4, shadow: 2, light: 2, specular: true }, c.light, -1);
    head(g, b, [[29, 1], [29, 5], [31, 6], [32, 2]], IRON, c.light);
    g.line(...P(b, 27, -9), ...P(b, 36, -9), BL[3]!);
    for (const d of [-8, -2]) g.plot(...P(b, d), ST[5]!);
  }, -8),
  mace: V_('blunt', 1, 21, (g, b, c) => {
    shaft(g, b, -3, 15, 1.3, IRON, c.light);
    grip(g, b, -3, 2);
    // flanged head
    const [x, y] = P(b, 17);
    g.fillEllipse(x - 4, y - 4, 9, 9, (px, py) => tone(BRIGHT, ((x - px) + (y - py)) / 3, px, py));
    for (const [d, s] of [[17, 5], [17, -5], [13, 0], [21, 0], [14, 3.5], [14, -3.5], [20, 3.5], [20, -3.5]] as const) g.plot(...P(b, d, s), ST[6]!);
  }),
  morning_star: V_('blunt', 1, 24, (g, b, c) => {
    shaft(g, b, -3, 17, 1.4, WOOD, c.light);
    grip(g, b, -3, 2);
    const [x, y] = P(b, 20);
    g.fillEllipse(x - 4, y - 4, 9, 9, (px, py) => tone(IRON, ((x - px) + (y - py)) / 3, px, py));
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      g.plot(Math.round(x + Math.cos(a) * 5.6), Math.round(y + Math.sin(a) * 5.6), i % 2 ? ST[7]! : ST[5]!);
      g.plot(Math.round(x + Math.cos(a) * 4.6), Math.round(y + Math.sin(a) * 4.6), ST[4]!);
    }
  }),
  // a 9x7 hammer face forward (edge side) and a hooked back spike on an iron-strapped haft
  warhammer: V_('greatblunt', 2, 44, (g, b, c) => {
    shaft(g, b, -12, 42, 1.4, DARKWOOD, c.light);
    for (const d of [20, 28]) g.line(...P(b, d, -1.5), ...P(b, d, 1.5), ST[4]!);
    grip(g, b, -12, -2);
    head(g, b, [[34, 1], [34, -7], [43, -7], [43, 1]], BRIGHT, c.light);
    g.line(...P(b, 34, -7), ...P(b, 43, -7), ST[7]!);
    g.line(...P(b, 38.5, -7), ...P(b, 38.5, 1), ST[2]!);
    head(g, b, [[35, 1], [35, 4], [38, 10], [42, 1]], IRON, c.light);
    g.plot(...P(b, 44, -3), ST[6]!);
  }, -10),
  // a long ash spear (over 100 px, taller than its bearer) with a leaf blade, socket and binding
  spear: V_('spear', 1, 92, (g, b, c) => {
    const L = b.len;
    shaft(g, b, -14, L - 11, 1.1, WOOD, c.light);
    // a broad 15 px leaf blade with a midrib, on a socket bound in leather
    head(g, b, [[L - 13, 0], [L - 9, -3.6], [L - 3, -3.4], [L + 3, 0], [L - 3, 3.4], [L - 9, 3.6]], BRIGHT, c.light);
    g.line(...P(b, L - 12), ...P(b, L + 1), ST[3]!);
    g.line(...P(b, L - 8, -3), ...P(b, L, -1), ST[7]!);
    g.fillRect(...P(b, L - 15).map((v) => v - 1) as [number, number], 3, 3, ST[3]!);
    g.line(...P(b, L - 17, -1.4), ...P(b, L - 17, 1.4), R[4]!);
    g.line(...P(b, L - 19, -1.4), ...P(b, L - 19, 1.4), R[2]!);
    grip(g, b, -3, 3);
  }, -6),
  // a 100+ px pole: broad axe blade on the edge side, a back hook, a long top spike, iron langets down the shaft
  halberd: V_('polearm', 2, 92, (g, b, c) => {
    const L = b.len;
    shaft(g, b, -16, L - 4, 1.3, DARKWOOD, c.light);
    g.line(...P(b, L - 22, 1.3), ...P(b, L - 10, 1.3), ST[4]!);
    head(g, b, [[L - 12, 0], [L - 13, -5], [L - 15, -10], [L - 9, -11], [L - 3, -9], [L - 3, 0]], BRIGHT, c.light, -1);
    head(g, b, [[L - 9, 0], [L - 10, 3], [L - 7, 8], [L - 6, 2]], IRON, c.light);
    head(g, b, [[L - 4, -1.5], [L + 8, 0], [L - 4, 1.5]], BRIGHT, c.light);
    g.plot(...P(b, L - 7, -1), ST[2]!);
  }, -14),
  stiletto: V_('dagger', 1, 16, (g, b) => {
    grip(g, b, -3, 1, S[1]!, S[3]!);
    pommel(g, b, -4, ST[7]!);
    guard(g, b, 2, 2, ST[6]!);
    drawBlade(g, b, { from: 3, to: b.len, width: (t) => 0.7 * (1 - t) + 0.25, edgeSide: -1, seed: 26 });
  }),
  ritual_dagger: V_('dagger', 1, 17, (g, b) => {
    // bone grip, gold guard, a wavy (kris) blade stained dark
    for (let d = -4; d <= 1; d++) g.plot(...P(b, d), d % 2 ? B[4]! : B[6]!);
    pommel(g, b, -5, G[6]!);
    guard(g, b, 2, 2, G[4]!);
    for (let d = 3; d <= b.len; d++) {
      const t = (d - 3) / (b.len - 3);
      const wave = Math.sin(d * 0.9) * 0.9;
      const w = 1.3 * (1 - t) + 0.2;
      for (let s = -w; s <= w; s += 0.5) {
        const c = s > w - 0.6 ? ST[7]! : s < -w + 0.6 ? ST[3]! : t > 0.5 && hash3(d, Math.round(s * 2), 31) % 3 === 0 ? BL[3]! : ST[5]!;
        g.plot(...P(b, d, s + wave), c);
      }
    }
  }),
  war_scythe: V_('scythe', 2, 40, (g, b, c) => {
    shaft(g, b, -12, 40, 1.2, DARKWOOD, c.light);
    // the nib (second handle) and the long curved blade sweeping back from the top
    g.line(...P(b, 8, 0), ...P(b, 8, 4), R[4]!);
    for (let i = 0; i <= 26; i++) {
      const k = i / 26;
      const d = 40 - k * 16 - k * k * 6;
      const sd = -2 - k * 10 + k * k * 4;
      const w = 2.2 * (1 - k) + 0.4;
      for (let s = 0; s <= w; s += 0.5) g.plot(...P(b, d - s * 0.3, sd - s), s < 0.6 ? ST[7]! : s > w - 0.6 ? ST[2]! : ST[5]!);
    }
    g.plot(...P(b, 40, -1), ST[4]!);
  }, -8),
  serrated_cleaver: V_('cleaver', 1, 34, (g, b) => {
    for (let d = -4; d <= 5; d++) {
      g.plot(...P(b, d), d % 2 === 0 ? R[4]! : R[2]!);
      g.plot(...P(b, d, 1), R[1]!);
    }
    const [px, py] = P(b, -5);
    g.fillRect(px - 1, py - 1, 2, 2, ST[5]!);
    const [gx, gy] = P(b, 6.5);
    g.fillRect(gx - 2, gy - 2, 4, 4, ST[3]!);
    g.plot(gx - 1, gy - 1, ST[6]!);
    drawBlade(g, b, { from: 7, to: b.len, width: (t) => 2.2 + t * 1.3, edgeSide: -1, teeth: 1, blood: 0.32, seed: 3 });
  }),
  gravedigger_shovel: V_('shovel', 2, 44, (g, b, c) => {
    // D-handle, ash shaft, iron collar and a broad dirty spade
    shaft(g, b, -10, 32, 1.5, WOOD, c.light);
    const [hx, hy] = P(b, -12);
    g.strokeRect(hx - 3, hy - 2, 6, 5, R[2]!);
    g.line(...P(b, 30, -2), ...P(b, 32, 2), ST[2]!);
    head(g, b, [[32, -4.5], [32, 4.5], [40, 5.5], [45, 3], [46, 0], [45, -3], [40, -5.5]], IRON, c.light);
    for (let i = 0; i < 9; i++) g.plot(...P(b, 37 + (i % 3) * 2.5, -3 + Math.floor(i / 3) * 3), i % 2 ? R[2]! : R[1]!);
  }, -8),
};

export const UNARMED: WeaponVisual = { cls: 'unarmed', hands: 1, len: 8, draw: () => {} };

export function weaponVisual(base?: ItemBaseId): WeaponVisual {
  return (base && WEAPONS[base]) || UNARMED;
}

// ---- off hand -----------------------------------------------------------------------------------------------------

export type OffClass = 'none' | 'shield' | 'firearm' | 'catalyst' | 'censer' | 'torch' | 'lantern';

export interface OffVisual {
  cls: OffClass;
  /** draw order: shields sit in front of the torso, the rest behind */
  front: boolean;
  draw(g: PixelBuffer, b: BoneXf, ctx: RigContext): void;
  /** palette colours that glow */
  emissive?: readonly number[];
  /** light it carries (at the hand) */
  light?: (x: number, y: number) => Light;
}

function shieldFace(g: PixelBuffer, cx: number, cy: number, kite: boolean): void {
  if (kite) {
    const pts: [number, number][] = [[cx - 7, cy - 11], [cx + 7, cy - 11], [cx + 7, cy + 2], [cx, cy + 13], [cx - 7, cy + 2]];
    g.fillPolygon(pts, (x, y) => (x < cx - 5 || y < cy - 9 ? B[6]! : x > cx + 4 ? B[4]! : B[5]!));
    // the red cross of the order
    g.fillRect(cx - 1, cy - 9, 3, 18, (x) => (x === cx - 1 ? BL[5]! : BL[4]!));
    g.fillRect(cx - 5, cy - 4, 11, 3, (_x, y) => (y === cy - 4 ? BL[5]! : BL[4]!));
    // steel rim
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const z = pts[(i + 1) % pts.length]!;
      g.line(a[0], a[1], z[0], z[1], i === 0 ? ST[7]! : ST[4]!);
    }
    g.plot(cx + 4, cy - 7, BL[2]!);
    g.plot(cx - 4, cy + 5, BL[3]!);
  } else {
    g.fillEllipse(cx - 7, cy - 7, 15, 15, (x, y) => ((x + (cy - y)) % 4 === 0 ? R[2]! : x < cx - 2 && y < cy - 2 ? R[5]! : R[4]!));
    g.strokeEllipse(cx - 7, cy - 7, 15, 15, ST[3]!);
    g.fillEllipse(cx - 2, cy - 2, 5, 5, ST[5]!);
    g.plot(cx - 1, cy - 1, ST[8]!);
  }
}

/**
 * Flintlock pistol (about 19 px from butt to muzzle, 3-4 px thick) or blunderbuss (24 px, flared brass bell):
 * a curved rust-wood grip down-back from the hand, a lit steel barrel over a wooden forestock, a brass lock
 * plate with the hammer cocked above it. Bone space: d forward along the barrel, s up.
 */
function firearm(g: PixelBuffer, b: BoneXf, long: boolean): void {
  const len = long ? 20 : 17;
  const at = (d: number, sd: number, c: number) => g.plot(...P(b, d, sd), c);
  // grip curving down and back from the hand to a brass butt cap
  for (let k = 0; k <= 4; k++) {
    for (let w = 0; w < 3; w++) at(-k * 0.7 + w, -1 - k, w === 0 ? R[2]! : w === 1 ? R[4]! : R[3]!);
  }
  at(-3, -6, G[4]!);
  at(-2, -6, G[3]!);
  // forestock under the barrel, two rows deep where the hand holds it
  for (let d = 0; d <= len - (long ? 6 : 4); d++) {
    at(d, -1, d < 3 ? R[4]! : R[3]!);
    if (d < len - 8) at(d, -2, R[2]!);
  }
  // barrel: lit top row, shadowed bottom row
  for (let d = 0; d <= len; d++) {
    at(d, 1, ST[6]!);
    at(d, 0, ST[3]!);
  }
  // lock plate, hammer and frizzen
  at(1, 0, G[5]!);
  at(2, 0, G[3]!);
  at(1, -1, G[3]!);
  at(0, 2, ST[5]!);
  at(-1, 3, ST[4]!);
  at(3, 2, ST[4]!);
  if (long) {
    for (const d of [8, 13]) {
      at(d, 0, G[4]!);
      at(d, 1, G[5]!);
    }
    // the flared bell
    for (let d = len - 2; d <= len + 2; d++) {
      const flare = Math.max(0, d - (len - 2)) * 0.5;
      for (let sd = -flare; sd <= 1 + flare; sd += 0.5) at(d, sd, sd > 0.5 + flare - 0.6 ? G[5]! : sd < -flare + 0.6 ? G[2]! : G[4]!);
    }
    at(len + 2, 0.5, INK);
  } else {
    at(len, 0, G[3]!);
    at(len, 1, G[5]!);
  }
}

/** The occultist's grimoire: a closed violet tome (11x9) with a gold clasp, page edges and a staring eye sigil. */
function grimoire(g: PixelBuffer, b: BoneXf, t: number): void {
  const [hx, hy] = P(b, 2);
  const x = hx - 5;
  const y = hy - 3;
  // cover (lit upper-left edge, dark spine on the near side), page block on the fore edge
  g.fillRect(x, y, 11, 9, V[2]!);
  g.hline(x, x + 10, y, V[4]!);
  g.vline(x, y, y + 8, V[3]!);
  g.vline(x + 1, y + 1, y + 7, V[1]!);
  g.hline(x, x + 10, y + 8, V[1]!);
  for (let yy = y + 1; yy <= y + 7; yy++) g.plot(x + 10, yy, yy % 2 ? B[5]! : B[3]!);
  // gold corners and the clasp across the fore edge
  for (const [cx, cy] of [[x + 2, y + 1], [x + 9, y + 1], [x + 2, y + 7], [x + 9, y + 7]] as const) g.plot(cx, cy, G[4]!);
  g.fillRect(x + 9, y + 3, 3, 3, G[3]!);
  g.plot(x + 10, y + 4, G[6]!);
  // the eye: bone almond, violet pupil that pulses (emissive)
  const ex = x + 5;
  const ey = y + 4;
  g.hline(ex - 2, ex + 2, ey, B[6]!);
  g.plot(ex - 1, ey - 1, B[5]!);
  g.plot(ex + 1, ey - 1, B[5]!);
  g.plot(ex - 1, ey + 1, B[4]!);
  g.plot(ex + 1, ey + 1, B[4]!);
  const pulse = Math.floor(stepTime(t, 8) / 125) % 4;
  g.plot(ex, ey, pulse > 1 ? V[6]! : V[4]!);
}

/** Holy censer: a 5x6 pierced brass bowl swinging on a three-link chain, an ember glowing through it, smoke. */
function censer(g: PixelBuffer, b: BoneXf, t: number): void {
  const [hx, hy] = P(b, 1);
  const swing = Math.sin(stepTime(t, 10) / 220) * 3;
  const cx = Math.round(hx + swing);
  const cy = hy + 11;
  // chain: three links from the hand to the lid
  for (let i = 0; i < 3; i++) {
    const k0 = i / 3;
    const k1 = (i + 0.7) / 3;
    const ax = Math.round(hx + (cx - hx) * k0);
    const ay = Math.round(hy + (cy - 4 - hy) * k0);
    const zx = Math.round(hx + (cx - hx) * k1);
    const zy = Math.round(hy + (cy - 4 - hy) * k1);
    g.line(ax, ay, zx, zy, i % 2 ? ST[3]! : ST[5]!);
  }
  // lid knob and rim, the bowl with a lit left side and pierced holes, an ember behind them
  g.plot(cx, cy - 4, G[6]!);
  g.hline(cx - 1, cx + 1, cy - 3, G[4]!);
  g.hline(cx - 2, cx + 2, cy - 2, G[5]!);
  for (let yy = cy - 1; yy <= cy + 2; yy++) {
    for (let xx = cx - 2; xx <= cx + 2; xx++) g.plot(xx, yy, xx === cx - 2 ? G[5]! : xx === cx + 2 ? G[2]! : G[3]!);
  }
  g.hline(cx - 1, cx + 1, cy + 3, G[2]!);
  g.plot(cx - 1, cy, INK);
  g.plot(cx + 1, cy + 1, INK);
  g.plot(cx, cy, G[7]!);
  // smoke curling up from the lid
  for (let i = 0; i < 5; i++) {
    const k = ((t / 600 + i * 0.2) % 1 + 1) % 1;
    g.plot(Math.round(cx + Math.sin(k * 6 + i) * 2), Math.round(cy - 6 - k * 14), k < 0.5 ? S[6]! : S[4]!);
  }
}

function torch(g: PixelBuffer, b: BoneXf, t: number): void {
  // a pitch torch held up: stick along the bone (pointing up-forward), flame at the top
  for (let d = -3; d <= 10; d++) g.plot(...P(b, d), d > 7 ? R[1]! : d % 3 === 0 ? R[2]! : R[3]!);
  const [x, y] = P(b, 12);
  const f = Math.floor(stepTime(t, 10) / 100);
  const h = 6 + (f % 2);
  for (let i = 0; i < h; i++) {
    const k = i / h;
    const w = Math.round(2.5 * (1 - k) + 0.3);
    const lean = Math.round(Math.sin(f + i) * k);
    for (let dx = -w; dx <= w; dx++) g.set(x + dx + lean, y - i, k > 0.7 || Math.abs(dx) === w ? G[4]! : k > 0.4 ? G[5]! : G[7]!);
  }
}

/** A hand lantern (5x7 cage) hanging from its ring below the hand: brass cap and base, bars over glowing glass. */
function heldLantern(g: PixelBuffer, b: BoneXf): void {
  const [x, y] = P(b, 1);
  g.vline(x, y, y + 2, ST[4]!);
  g.plot(x - 1, y + 2, ST[3]!);
  g.plot(x + 1, y + 2, ST[3]!);
  const cy = y + 3;
  g.hline(x - 1, x + 1, cy, G[4]!);
  g.hline(x - 2, x + 2, cy + 1, G[3]!);
  g.fillRect(x - 2, cy + 2, 5, 4, G[6]!);
  g.fillRect(x - 1, cy + 3, 2, 2, G[7]!);
  g.vline(x - 2, cy + 2, cy + 5, G[3]!);
  g.vline(x + 2, cy + 2, cy + 5, G[2]!);
  g.vline(x, cy + 2, cy + 5, G[4]!);
  g.hline(x - 2, x + 2, cy + 6, G[2]!);
  g.hline(x - 1, x + 1, cy + 7, G[1]!);
}

export const OFFHANDS: Partial<Record<ItemBaseId, OffVisual>> = {
  wooden_buckler: { cls: 'shield', front: true, draw: (g, b) => shieldFace(g, ...P(b, 1), false) },
  kite_shield: { cls: 'shield', front: true, draw: (g, b) => shieldFace(g, ...P(b, 1), true) },
  flintlock_pistol: { cls: 'firearm', front: true, draw: (g, b) => firearm(g, b, false) },
  blunderbuss: { cls: 'firearm', front: true, draw: (g, b) => firearm(g, b, true) },
  grimoire_catalyst: { cls: 'catalyst', front: true, draw: (g, b, c) => grimoire(g, b, c.t), emissive: [V[6]!] },
  holy_censer: { cls: 'censer', front: true, draw: (g, b, c) => censer(g, b, c.t), emissive: [G[7]!], light: (x, y) => ({ x, y: y + 11, radius: 40, color: LIGHT.candle, flicker: 0.2, seed: 41, intensity: 0.6 }) },
  torch: { cls: 'torch', front: false, draw: (g, b, c) => torch(g, b, c.t), emissive: [G[5]!, G[7]!], light: (x, y) => ({ x, y: y - 14, radius: 150, color: LIGHT.torch, flicker: 0.18, seed: 42, intensity: 1 }) },
  lantern: { cls: 'lantern', front: true, draw: (g, b) => heldLantern(g, b), emissive: [G[6]!, G[7]!], light: (x, y) => ({ x, y: y + 7, radius: 120, color: LIGHT.lantern, flicker: 0.08, seed: 43, intensity: 0.9 }) },
};

export const NO_OFFHAND: OffVisual = { cls: 'none', front: false, draw: () => {} };

export function offVisual(base?: ItemBaseId): OffVisual {
  return (base && OFFHANDS[base]) || NO_OFFHAND;
}
