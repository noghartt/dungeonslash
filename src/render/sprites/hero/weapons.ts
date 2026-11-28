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
  longsword: V_('blade', 1, 30, (g, b) => {
    grip(g, b, -5, 1);
    pommel(g, b, -6);
    guard(g, b, 2, 4, ST[6]!, true);
    drawBlade(g, b, { from: 4, to: b.len, width: (t) => (t > 0.8 ? 1.7 * (1 - t) / 0.2 + 0.2 : 1.7), edgeSide: -1, seed: 22 });
    for (let d = 6; d < b.len - 6; d++) g.plot(...P(b, d), ST[3]!); // fuller
  }),
  bastard_sword: V_('greatblade', 2, 37, (g, b) => {
    grip(g, b, -9, 1);
    pommel(g, b, -10);
    guard(g, b, 2, 4, ST[6]!);
    g.plot(...P(b, 4, 4), ST[5]!);
    g.plot(...P(b, 4, -4), ST[5]!);
    drawBlade(g, b, { from: 4, to: b.len, width: (t) => (t > 0.82 ? 1.9 * (1 - t) / 0.18 + 0.2 : 1.9), edgeSide: -1, seed: 23 });
    for (let d = 6; d < b.len - 7; d++) g.plot(...P(b, d), ST[3]!);
  }, -6),
  zweihander: V_('greatblade', 2, 48, (g, b) => {
    grip(g, b, -11, 1);
    pommel(g, b, -12, ST[7]!);
    guard(g, b, 2, 6, ST[6]!, true);
    // ricasso wrapped in leather and the parrying hooks
    drawBlade(g, b, { from: 3, to: 11, width: () => 1.2, edgeSide: -1, seed: 24 });
    for (let d = 4; d < 10; d++) g.plot(...P(b, d), d % 2 ? R[2]! : R[4]!);
    g.plot(...P(b, 11, 3), ST[6]!);
    g.plot(...P(b, 11, -3), ST[6]!);
    g.plot(...P(b, 10, 3.5), ST[4]!);
    g.plot(...P(b, 10, -3.5), ST[4]!);
    drawBlade(g, b, { from: 12, to: b.len, width: (t) => (t > 0.85 ? 2.4 * (1 - t) / 0.15 + 0.3 : 2.4 - t * 0.4), edgeSide: -1, seed: 25 });
    for (let d = 13; d < b.len - 8; d++) g.plot(...P(b, d), ST[3]!);
  }, -7),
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
  warhammer: V_('greatblunt', 2, 36, (g, b, c) => {
    shaft(g, b, -11, 34, 1.4, IRON, c.light);
    grip(g, b, -11, -2);
    // hammer face forward (edge side) and a back spike
    head(g, b, [[30, 0], [30, -6], [36, -6], [36, 0]], BRIGHT, c.light);
    head(g, b, [[31, 0], [31, 5], [33, 9], [35, 0]], IRON, c.light);
    g.line(...P(b, 33, -6), ...P(b, 33, 0), ST[2]!);
  }, -8),
  spear: V_('spear', 1, 46, (g, b, c) => {
    shaft(g, b, -10, 38, 1.1, WOOD, c.light);
    // leaf blade with a socket
    head(g, b, [[36, 0], [39, -2.3], [44, -2.2], [48, 0], [44, 2.2], [39, 2.3]], BRIGHT, c.light);
    g.line(...P(b, 37), ...P(b, 46), ST[3]!);
    g.plot(...P(b, 36, 1.5), ST[2]!);
    g.plot(...P(b, 35, 0), R[4]!);
  }, -6),
  halberd: V_('polearm', 2, 50, (g, b, c) => {
    shaft(g, b, -12, 44, 1.3, DARKWOOD, c.light);
    // axe blade on the edge side, a back hook, a spike
    head(g, b, [[38, 0], [37, -4], [36, -8], [41, -9], [45, -7], [45, 0]], BRIGHT, c.light, -1);
    head(g, b, [[40, 0], [39, 3], [42, 6], [42, 2]], IRON, c.light);
    head(g, b, [[44, -1], [52, 0], [44, 1]], BRIGHT, c.light);
    g.plot(...P(b, 41, -1), ST[2]!);
  }, -8),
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

const PISTOL_ROWS: [number, number, number][] = [];
void PISTOL_ROWS;

function firearm(g: PixelBuffer, b: BoneXf, long: boolean): void {
  // stock in the hand, barrel forward along the bone, brass fittings
  const len = long ? 18 : 13;
  for (let d = -2; d <= 3; d++) {
    g.plot(...P(b, d, -1), R[4]!);
    g.plot(...P(b, d, -2), d < 1 ? R[5]! : R[3]!);
  }
  g.plot(...P(b, -2, -3), R[4]!);
  for (let d = 2; d <= len; d++) {
    g.plot(...P(b, d, 0), ST[5]!);
    g.plot(...P(b, d, 1), ST[3]!);
  }
  g.plot(...P(b, 3, 1), G[4]!);
  g.plot(...P(b, 4, 2), ST[6]!); // hammer
  if (long) {
    // flared muzzle
    g.plot(...P(b, len, 2), G[5]!);
    g.plot(...P(b, len, -1), G[3]!);
    g.plot(...P(b, len + 1, 2), G[4]!);
    g.plot(...P(b, len + 1, -1), G[2]!);
    g.plot(...P(b, 9, 1), G[4]!);
  }
}

function grimoire(g: PixelBuffer, b: BoneXf, t: number): void {
  const [x, y] = P(b, 2);
  // an open book: two leaning pages, a chained cover, a sigil glowing on the page
  g.fillRect(x - 6, y - 4, 12, 7, (px) => (px < x ? B[5]! : B[4]!));
  g.hline(x - 6, x + 5, y + 3, R[1]!);
  g.vline(x, y - 4, y + 3, R[2]!);
  g.hline(x - 7, x + 6, y + 4, R[2]!);
  const pulse = Math.floor(stepTime(t, 8) / 125) % 4;
  g.plot(x - 3, y - 1, pulse > 1 ? V[6]! : V[4]!);
  g.plot(x + 3, y - 1, pulse > 1 ? V[6]! : V[4]!);
  g.plot(x - 3, y + 1, V[5]!);
  g.plot(x + 3, y + 1, V[5]!);
  g.line(x + 6, y + 4, x + 8, y + 8, ST[4]!);
}

function censer(g: PixelBuffer, b: BoneXf, t: number): void {
  const [hx, hy] = P(b, 1);
  const swing = Math.round(Math.sin(stepTime(t, 10) / 220) * 3);
  const cx = hx + swing;
  const cy = hy + 9;
  g.line(hx, hy, cx, cy - 3, ST[4]!);
  g.fillEllipse(cx - 3, cy - 3, 7, 6, (x, y) => tone({ ramp: 'gold', base: 3, shadow: 1, light: 2, specular: true }, (cx - x + cy - y) / 3, x, y));
  g.plot(cx - 1, cy, INK);
  g.plot(cx + 1, cy, G[7]!);
  g.plot(cx, cy - 4, G[5]!);
  // smoke curling up
  for (let i = 0; i < 5; i++) {
    const k = ((t / 600 + i * 0.2) % 1 + 1) % 1;
    g.plot(Math.round(cx + Math.sin(k * 6 + i) * 2), Math.round(cy - 5 - k * 14), k < 0.5 ? S[6]! : S[4]!);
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

function heldLantern(g: PixelBuffer, b: BoneXf): void {
  const [x, y] = P(b, 1);
  g.vline(x, y, y + 3, ST[4]!);
  const cy = y + 4;
  g.fillRect(x - 3, cy, 7, 1, G[2]!);
  g.fillRect(x - 3, cy + 1, 7, 6, G[6]!);
  g.fillRect(x - 1, cy + 2, 2, 3, G[7]!);
  g.vline(x - 3, cy + 1, cy + 6, G[3]!);
  g.vline(x + 3, cy + 1, cy + 6, G[2]!);
  g.fillRect(x - 3, cy + 7, 7, 1, G[2]!);
}

export const OFFHANDS: Partial<Record<ItemBaseId, OffVisual>> = {
  wooden_buckler: { cls: 'shield', front: true, draw: (g, b) => shieldFace(g, ...P(b, 1), false) },
  kite_shield: { cls: 'shield', front: true, draw: (g, b) => shieldFace(g, ...P(b, 1), true) },
  flintlock_pistol: { cls: 'firearm', front: false, draw: (g, b) => firearm(g, b, false) },
  blunderbuss: { cls: 'firearm', front: false, draw: (g, b) => firearm(g, b, true) },
  grimoire_catalyst: { cls: 'catalyst', front: true, draw: (g, b, c) => grimoire(g, b, c.t), emissive: [V[6]!] },
  holy_censer: { cls: 'censer', front: true, draw: (g, b, c) => censer(g, b, c.t), emissive: [G[7]!], light: (x, y) => ({ x, y: y + 9, radius: 40, color: LIGHT.candle, flicker: 0.2, seed: 41, intensity: 0.6 }) },
  torch: { cls: 'torch', front: false, draw: (g, b, c) => torch(g, b, c.t), emissive: [G[5]!, G[7]!], light: (x, y) => ({ x, y: y - 14, radius: 150, color: LIGHT.torch, flicker: 0.18, seed: 42, intensity: 1 }) },
  lantern: { cls: 'lantern', front: false, draw: (g, b) => heldLantern(g, b), emissive: [G[6]!, G[7]!], light: (x, y) => ({ x, y: y + 7, radius: 120, color: LIGHT.lantern, flicker: 0.08, seed: 43, intensity: 0.9 }) },
};

export const NO_OFFHAND: OffVisual = { cls: 'none', front: false, draw: () => {} };

export function offVisual(base?: ItemBaseId): OffVisual {
  return (base && OFFHANDS[base]) || NO_OFFHAND;
}
