// Style frame: the Ossuary hall at 640x360 (reference for art-world: render/env + render/fx, and for the Phase 3
// battle scene). One room, one framing: the same staging serves exploration and battle (coordinator ruling #122):
//
//   * HUD-safe stage y 16..290 (`HUD_SAFE`): top strip y 0..16 (turn order, light meter), bottom deck y 290..360
//     (hero panel, belt, scrolls, log, controls). The art runs under both; nothing that matters lives there.
//   * floor line y 270 (`OSSUARY_LAYOUT.stageY`): hero home x 140, enemy ranks 1..4 every 80 px (`SLOTS`), 90 px
//     humanoids, damage numbers and enemy plates floating above the heads.
//   * the light meter (0..100) drives the hero's light, the ambient, the torches and the vignette (`light` option).
//
// Generators are driven by an `OssuaryLayout` so other rooms/biomes reuse them. Layers, back to front (ADR 0009):
//   far vault (rose window, moon shaft)  ->  mid arcade  ->  main wall (pillars, great arch, bone stacks, ledge)
//   ->  perspective floor (flagstones, debris, blood)  ->  props  ->  back fog  ->  actors + gore  ->  front fog
//   x light map (torches + floor pools, candles, hero light, moon + cold pool, stage fill)  ->  emissive (flames,
//   eyes, embers, dust, shaft)  ->  foreground silhouettes  ->  palette clamp.

import { PixelBuffer } from '../buffer';
import { bayer4, bayer8 } from '../dither';
import { LIGHT, LightMap, blitEmissive, type Light } from '../light';
import { INK, PAL, ramp } from '../palette';
import { quantize, outline, shade } from '../post';
import { fbm2, hash3, noise3, prng, smoothNoise, valueNoise2 } from '../prng';
import { parseSprite } from '../sprite';
import { osc, sampleClip, solve, stepTime } from '../rig';
import { textBuffer } from '../font';
import { drawBurst, drawSmear, drawWallDrips, gibFlight, poolDecal, splatDecal, type BurstOptions } from './gore';
import { HERO_ATTACK, HERO_EMISSIVE, HERO_RIG, HERO_SKELETON, HERO_SIZE, heroIdlePose, renderHero } from './hero';
import {
  SKELETON_EMISSIVE,
  SKELETON_RIG,
  SKELETON_SIZE,
  renderSkeleton,
  renderSkeletonGib,
  skeletonJoint,
  type SkeletonState,
} from './skeleton-soldier';

export const ROOM_W = 640;
export const ROOM_H = 360;

const S = PAL.stone;
const B = PAL.bone;
const R = PAL.rust;
const G = PAL.gold;
const T = PAL.teal;
const ST = PAL.steel;

// ---- layouts ---------------------------------------------------------------------------------------------------

export interface OssuaryLayout {
  /** cache key */
  name: string;
  /** detail scale of the wall/floor/props (1 = room, 1.5 = battle close-up) */
  k: number;
  /** eye level; floor rows: y(z) = horizon + (wallY - horizon) / z */
  horizon: number;
  /** where the back wall meets the floor */
  wallY: number;
  /** top of the bone wall / the candle ledge */
  ledgeY: number;
  vpX: number;
  /** feet line of the actors */
  stageY: number;
  pillars: number[];
  pillarW: number;
  arch: { xa: number; xb: number; spring: number };
  archR: number;
  rose: { x: number; y: number; r: number };
  midArches: { xa: number; xb: number }[];
  midSpring: number;
  niches: { x: number; w: number; top: number }[];
  ledgeCandles: (readonly [number, number, number])[];
  floorCandles: (readonly [number, number, number, number])[];
  bonePiles: (readonly [number, number, number, number, number])[];
  coffin: readonly [number, number] | null;
  cage: readonly [number, number] | null;
  banners: (readonly [number, number, number, number, number])[];
  torchY: number;
  floorStone: number;
  fgColumn: number;
  chains: (readonly [number, number, number, boolean])[];
  shaft: { x0: number; y0: number; slope: number };
  lightScale: number;
  vignette: number;
}

const ARCH = { xa: 124, xb: 516, spring: 100 };

/** The Ossuary hall, staged for 90 px actors (wall details at detail scale 1.5). */
export const OSSUARY_LAYOUT: OssuaryLayout = {
  name: 'ossuary',
  k: 1.5,
  horizon: 135,
  wallY: 205,
  ledgeY: 112,
  vpX: 320,
  stageY: 270,
  pillars: [92, 548],
  pillarW: 64,
  arch: ARCH,
  archR: (ARCH.xb - ARCH.xa) * 0.56,
  rose: { x: 320, y: 40, r: 46 },
  midArches: [
    { xa: 168, xb: 292 },
    { xa: 348, xb: 472 },
  ],
  midSpring: 108,
  niches: [],
  ledgeCandles: [
    [168, 3, 1],
    [236, 2, 2],
    [404, 2, 3],
    [470, 4, 4],
  ],
  floorCandles: [
    [66, 220, 4, 7],
    [520, 216, 3, 8],
  ],
  bonePiles: [
    [26, 238, 54, 22, 21],
    [640, 232, 44, 20, 22],
  ],
  coffin: null,
  cage: [234, -4],
  banners: [
    [150, 2, 76, 22, 0.3],
    [468, 2, 76, 22, 1.9],
  ],
  torchY: 142,
  floorStone: 52,
  fgColumn: 46,
  chains: [
    [604, 196, 2.2, true],
    [618, 150, 0.6, false],
    [632, 214, 1.4, true],
    [56, 104, 0.9, false],
  ],
  shaft: { x0: 318, y0: 84, slope: 0.22 },
  lightScale: 1.25,
  vignette: 0.45,
};

/** HUD-safe stage (ART_DIRECTION.md "Screen layout"): top strip y 0..top, bottom deck y bottom..360. */
export const HUD_SAFE = { top: 16, bottom: 290 } as const;
/** Stage slots on the floor line: hero home x, where a melee attacker stands to strike, enemy ranks 1..4. */
export const SLOTS = { heroHome: 140, heroStrike: 236, ranks: [332, 412, 492, 572] } as const;

const floorY = (L: OssuaryLayout, z: number) => L.horizon + (L.wallY - L.horizon) / z;
const floorX = (L: OssuaryLayout, X: number, z: number) => L.vpX + X / z;

// ---- sprites ---------------------------------------------------------------------------------------------------

const SKULL_LEGEND = { w: B[7]!, B: B[6]!, b: B[5]!, m: B[4]!, d: B[3]!, x: S[0]!, n: S[1]!, c: B[3]! };
/** Small front-view skulls (7 px) for the room's bone courses. */
const SKULLS = [
  `
  .bBBBb.
  bBwBBBb
  bxxBxxm
  bxxbxxm
  mbbnbbd
  .dmmmd.
  ..d.d..
  `,
  `
  .bBBBb.
  bBwBxBb
  bxxBxxm
  mxxbxxm
  .mbnbd.
  ..ddd..
  `,
  `
  ..bBBb.
  .bBwBBb
  .xxbxxm
  .xxbxxd
  .mbnbd.
  ..mdm..
  `,
  `
  .mbbbm.
  mbBBbbd
  mxxbxxd
  mxxmxxd
  dmmnmmd
  .dmdmd.
  `,
].map((rows) => parseSprite(rows, SKULL_LEGEND));

/** Medium skulls (10 px) for the battle close-up courses. */
const SKULLS_M = [
  `
  ..bBBBBb..
  .bBwwBBBb.
  bBwBBBBBbm
  bBBBBBBbbm
  bxxxBBxxxm
  bxxxbbxxxd
  mbbbnnbbbd
  .mbbnnbbd.
  ..dmBmBd..
  ..d.d.d...
  `,
  `
  ..bBBBBb..
  .bBwBcBBb.
  bBwBBcBBbm
  bBBBBBcbbm
  bxxxBBxxxm
  bxxxbbxxxd
  mbbbnnbbbd
  .mbbnnbbd.
  ..dmmmmd..
  `,
  `
  ...bBBBb..
  ..bBwBBBb.
  .bBBBBBbbm
  .xxxBBxxxm
  .xxxbbxxxd
  .bbbnnbbbd
  ..mbnnbbd.
  ..dmBmBd..
  ...d.d.d..
  `,
].map((rows) => parseSprite(rows, SKULL_LEGEND));

const SKULL_BIG = parseSprite(
  `
  ...bBBBBb...
  .bBBwwBBBbb.
  bBBwBBBBBbbm
  bBBBBBBBbbbm
  bxxxBBBxxxbm
  bxxxbBbxxxmd
  bbxbbnbbxbmd
  .mbbbnnbbmd.
  ..dmBmBmBd..
  ..d.d.d.d...
  `,
  SKULL_LEGEND,
);

const skullSet = (L: OssuaryLayout) => (L.k > 1.2 ? SKULLS_M : SKULLS);
const skullPitch = (L: OssuaryLayout) => (L.k > 1.2 ? 11 : 8);

/** Blit map: push bone colours `n` steps darker (old, dusty bone deeper in the wall). */
function dimBone(n: number): (c: number) => number {
  return (c) => {
    const i = PAL.bone.indexOf(c);
    return i >= 0 ? ramp('bone', i - n) : c;
  };
}

function rampIndex(c: number): number | undefined {
  for (const name of ['bone', 'stone'] as const) {
    const i = PAL[name].indexOf(c);
    if (i >= 0) return i;
  }
  return undefined;
}

// ---- geometry --------------------------------------------------------------------------------------------------

/** Inside the great pointed arch opening (intersection of two discs above the springing line)? */
function inArch(L: OssuaryLayout, x: number, y: number, grow = 0): boolean {
  const { xa, xb, spring } = L.arch;
  const r = L.archR + grow;
  if (y >= spring) return x >= xa - grow && x < xb + grow;
  const c1 = xa + L.archR;
  const c2 = xb - L.archR;
  const d1 = (x - c1) ** 2 + (y - spring) ** 2;
  const d2 = (x - c2) ** 2 + (y - spring) ** 2;
  return d1 < r * r && d2 < r * r;
}

function pointedArch(x: number, y: number, xa: number, xb: number, spring: number, ratio: number): boolean {
  if (y >= spring) return x >= xa && x < xb;
  const r = (xb - xa) * ratio;
  return (x - (xa + r)) ** 2 + (y - spring) ** 2 < r * r && (x - (xb - r)) ** 2 + (y - spring) ** 2 < r * r;
}

// ---- far vault -------------------------------------------------------------------------------------------------

function drawFarVault(g: PixelBuffer, L: OssuaryLayout): void {
  const k = L.k;
  g.fillRect(0, 0, ROOM_W, L.wallY, (x, y) => {
    const t = y / L.wallY;
    const n = fbm2(x / (30 * k), y / (18 * k), 3) - 0.5;
    return ramp('stone', 2.4 + t * 2.2 + n * 1.4 + (bayer8(x, y) - 0.5) * 0.9);
  });
  // far arcade: small pointed arches, two tiers
  const tier = (base: number, h: number, w: number, col: number, voidCol: number, off: number) => {
    for (let ax = -w + off; ax < ROOM_W + w; ax += w) {
      const xa = ax + Math.round(5 * k);
      const xb = ax + w - Math.round(5 * k);
      for (let y = Math.round(base - h); y < base; y++) {
        for (let x = ax; x < ax + w; x++) {
          if (pointedArch(x, y, xa, xb, base - h * 0.55, 0.62)) g.set(x, y, voidCol);
          else if (y > base - h + 4 * k) g.set(x, y, bayer4(x, y) < 0.5 ? col : ramp('stone', 2));
        }
      }
    }
  };
  tier(L.wallY - 6 * k, 92 * k, Math.round(46 * k), S[5]!, S[2]!, 12);
  tier(L.wallY - 50 * k, 40 * k, Math.round(24 * k), S[4]!, S[1]!, 3);
  drawRose(g, L);
}

/** Gothic rose window, the moon behind it: spokes, rings, trefoil lobes, teal/violet stained glass. */
function drawRose(g: PixelBuffer, L: OssuaryLayout): void {
  const { x: cx, y: cy, r: R0 } = L.rose;
  const inner = R0 * 0.35;
  for (let y = Math.floor(cy - R0 - 4); y <= cy + R0 + 4; y++) {
    for (let x = Math.floor(cx - R0 - 4); x <= cx + R0 + 4; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = Math.hypot(dx, dy);
      if (d > R0 + 4) continue;
      if (d > R0) {
        g.set(x, y, d > R0 + 2.5 ? S[2]! : S[4]!);
        continue;
      }
      const a = Math.atan2(dy, dx);
      const spoke = Math.abs(((a / (Math.PI / 6)) % 1 + 1) % 1 - 0.5) < 0.09 * (R0 / Math.max(d, 1)) * (34 / R0);
      const ring = Math.abs(d - inner) < 1 || Math.abs(d - R0 + 1) < 1;
      const la = ((a / (Math.PI / 6)) % 1 + 1) % 1;
      const lobeR = R0 * 0.15;
      const lobe = d > R0 * 0.53 && Math.abs(Math.hypot((la - 0.5) * R0 * 0.27, d - R0 * 0.74) - lobeR) < 0.8;
      if (spoke && d > inner) g.set(x, y, S[1]!);
      else if (ring || lobe) g.set(x, y, S[2]!);
      else if (d < R0 * 0.12) g.set(x, y, S[1]!);
      else {
        const pane = (Math.floor((a + Math.PI) / (Math.PI / 6)) + (d > inner ? 1 : 0)) % 3;
        const lum = 1 - d / R0;
        const base = pane === 0 ? 'violet' : 'teal';
        g.set(x, y, ramp(base, (pane === 2 ? 4 : 3) + lum * 2.5 + (bayer4(x, y) - 0.5)));
      }
    }
  }
}

function drawMidArcade(g: PixelBuffer, L: OssuaryLayout): void {
  // two closer arches inside the great arch, with a gallery balustrade of skulls
  const k = L.k;
  const base = L.wallY - 2;
  const top = Math.round(L.midSpring - 58 * k);
  const x0 = L.arch.xa + 8;
  const x1 = L.arch.xb - 8;
  for (let y = Math.max(0, top); y < base; y++) {
    for (let x = x0; x < x1; x++) {
      if (L.midArches.some((a) => pointedArch(x, y, a.xa, a.xb, L.midSpring, 0.6))) continue;
      if (Math.hypot(x + 0.5 - L.rose.x, y + 0.5 - L.rose.y) < L.rose.r + 5) continue;
      const pier = x < L.midArches[0]!.xa || x >= L.midArches[1]!.xb || (x >= L.midArches[0]!.xb && x < L.midArches[1]!.xa);
      const n = valueNoise2(x / (9 * k), y / (7 * k), 21);
      const v = pier ? 3.2 + ((x - x0) % Math.round(40 * k) < 6 * k ? 1 : 0) : 2.6;
      g.set(x, y, ramp('stone', v + n * 1.2 + (bayer4(x, y) - 0.5) * 0.8 - (y < top + 28 * k ? 0.8 : 0)));
    }
  }
  for (const px of [L.midArches[0]!.xb, L.midArches[1]!.xa - 1]) g.vline(px, Math.max(0, top), base, S[1]!);
  g.hline(x0, x1, L.midSpring, S[1]!);
  g.hline(x0, x1, L.midSpring + 1, S[4]!);
  // skull balustrade on the far gallery
  const set = skullSet(L);
  const pitch = skullPitch(L);
  const by = Math.round(base - 50 * k);
  for (const a of L.midArches) {
    for (let x = a.xa + 4; x < a.xb - pitch; x += pitch) g.blit(set[(x / pitch) % set.length | 0]!, x, by, { map: dimBone(2) });
  }
  g.hline(L.midArches[0]!.xa, L.midArches[1]!.xb, by + Math.round(7 * k), S[2]!);
}

// ---- main wall -------------------------------------------------------------------------------------------------

function masonry(x: number, y: number, seed: number, base: number, k: number): number {
  const bh = Math.round(9 * k);
  const bw = Math.round(22 * k);
  const row = Math.floor(y / bh);
  const off = (row * Math.round(13 * k)) % Math.round(24 * k);
  const col = Math.floor((x + off) / bw);
  const bx = (x + off) % bw;
  const by = ((y % bh) + bh) % bh;
  if (by === 0 || bx === 0) return S[2]!;
  const tone = base + (noise3(col, row, seed) - 0.5) * 1.6 + (valueNoise2(x / (4 * k), y / (3 * k), seed) - 0.5) * 1.1;
  if (by === 1 && bx > 0) return ramp('stone', tone + 1);
  return ramp('stone', tone + (bayer4(x, y) - 0.5) * 0.8);
}

function drawWallMasonry(g: PixelBuffer, L: OssuaryLayout): void {
  const k = L.k;
  for (let y = 0; y < L.ledgeY; y++) {
    for (let x = 0; x < ROOM_W; x++) {
      if (inArch(L, x, y)) continue;
      const ao = y < 60 * k ? (60 * k - y) / (60 * k) : 0;
      g.set(x, y, masonry(x, y, 5, 4.2 - ao * 2.6, k));
    }
  }
  // archivolt: voussoirs following the arch, lit inner edge, moulded outer edge
  const band = Math.round(12 * k);
  const c1 = L.arch.xa + L.archR;
  const c2 = L.arch.xb - L.archR;
  for (let y = 0; y < L.arch.spring + 1; y++) {
    for (let x = L.arch.xa - band - 2; x < L.arch.xb + band + 2; x++) {
      if (inArch(L, x, y) || !inArch(L, x, y, band)) continue;
      const cx = x < (L.arch.xa + L.arch.xb) / 2 ? c1 : c2;
      const d = (Math.hypot(x - cx, y - L.arch.spring) - L.archR) / k;
      const a = Math.atan2(y - L.arch.spring, x - cx);
      const seg = (15 * 1) / k;
      const joint = Math.abs((((a * 15 * k) % 1) + 1) % 1 - 0.5) > 0.46;
      let c: number;
      if (d < 1.5) c = S[7]!;
      else if (d < 3) c = S[6]!;
      else if (d > 10.5) c = S[2]!;
      else if (d > 8 && d < 9) c = S[3]!;
      else c = joint ? S[2]! : ramp('stone', 5 + (noise3(Math.floor(a * 15 * k), 1, 3) - 0.5) * 1.5 + (bayer4(x, y) - 0.5) * 0.6);
      void seg;
      g.set(x, y, c);
    }
  }
  // side bays: shallow niches with skull pyramids
  for (const n of L.niches) {
    for (let y = n.top; y < L.ledgeY - 4; y++) {
      for (let x = n.x; x < n.x + n.w; x++) {
        if (pointedArch(x, y, n.x, n.x + n.w, n.top + 30 * k, 0.6)) g.set(x, y, ramp('stone', 1.4 + (y - n.top) / 90 + (bayer4(x, y) - 0.5)));
      }
    }
    const set = skullSet(L);
    const pitch = skullPitch(L);
    for (let row = 0; row < 5; row++) {
      const cnt = 7 - row;
      for (let i = 0; i < cnt; i++) {
        const sx = n.x + 4 + row * (pitch / 2) + i * pitch;
        const sy = L.ledgeY - Math.round(12 * k) - row * (pitch - 1);
        g.blit(set[(i + row) % set.length]!, sx, sy, { map: dimBone(1 + (row === 0 ? 1 : 0)) });
      }
    }
  }
}

function drawBoneWall(g: PixelBuffer, L: OssuaryLayout, x0: number, x1: number, seed: number): void {
  const rng = prng(seed);
  const k = L.k;
  const top = L.ledgeY + Math.round(6 * k);
  const bottom = L.wallY - Math.round(10 * k);
  g.fillRect(x0, top, x1 - x0, bottom - top, S[1]!);
  const set = skullSet(L);
  const pitch = skullPitch(L);
  const big = k > 1.2;
  const knobW = big ? 6 : 4;
  const knobH = big ? 4 : 3;
  // courses from the bottom up: femur heads, a skull course, femur heads, a skull course, femur heads
  let y = bottom;
  const pattern: ('femur' | 'skull')[] = ['femur', 'skull', 'femur', 'skull', 'femur'];
  const bands: { y: number; h: number; kind: 'femur' | 'skull' }[] = [];
  for (const kind of pattern) {
    const h = kind === 'skull' ? pitch + 1 : Math.round(15 * k);
    y -= h;
    bands.push({ y: Math.max(top, y), h: Math.min(h, y + h - top), kind });
    if (y <= top) break;
  }
  if (y > top) bands.push({ y: top, h: y - top, kind: 'femur' });
  for (const band of bands) {
    if (band.h <= 0) continue;
    if (band.kind === 'skull') {
      // a course of skulls: 3-4 variants, flipped, +-1 px jitter, the odd one missing
      for (let x = x0 + (band.y % 3); x < x1 - pitch + 1; x += pitch) {
        if (rng.chance(0.04)) continue;
        g.blit(set[rng.int(0, set.length - 1)]!, x, band.y + 1 + rng.int(-1, 1), { map: dimBone(rng.chance(0.3) ? 3 : 2), flipX: rng.chance(0.5) });
      }
      continue;
    }
    // femur ends seen end-on: paired round condyles ("oo"), staggered, jittered, a few shafts laid sideways
    for (let r = 0; r < band.h - 1; r += knobH) {
      const stagger = (r / knobH) % 2 ? Math.floor(knobW / 2) : 0;
      for (let x = x0 + stagger; x < x1 - knobW + 1; x += knobW) {
        const roll = rng.next();
        if (roll < 0.05) continue; // a missing bone leaves a black hole
        const yy = band.y + r + (big ? rng.int(-1, 0) : 0);
        const base = rng.chance(0.4) ? 1 : 2;
        const hi = rng.chance(0.25) ? 2 : 1;
        if (big && roll > 0.95 && x + knobW * 2 < x1) {
          // a femur shaft laid sideways across two slots, knuckled ends
          const len = knobW * 2 - 1;
          g.hline(x + 1, x + len - 1, yy + 1, ramp('bone', base + 1));
          g.hline(x + 1, x + len - 1, yy + 2, ramp('bone', base - 1));
          for (const ex of [x, x + len - 1]) {
            g.vline(ex, yy, yy + 3, ramp('bone', base));
            g.set(ex, yy, ramp('bone', base + hi));
          }
          x += knobW;
          continue;
        }
        if (big) {
          // two round condyles side by side, lit top-left
          for (const cx of [x, x + 3]) {
            g.set(cx, yy, ramp('bone', base + hi));
            g.set(cx + 1, yy, ramp('bone', base + 1));
            g.set(cx, yy + 1, ramp('bone', base + 1));
            g.set(cx + 1, yy + 1, ramp('bone', base));
            g.set(cx, yy + 2, ramp('bone', base - 1));
            g.set(cx + 1, yy + 2, ramp('bone', base - 2));
          }
          g.set(x + 2, yy + 1, ramp('bone', base - 1));
        } else {
          g.set(x + 1, yy, ramp('bone', base + hi));
          g.set(x, yy + 1, ramp('bone', base + 1));
          g.set(x + 1, yy + 1, ramp('bone', base));
          g.set(x + 2, yy + 1, ramp('bone', base - 1));
          g.set(x + 1, yy + 2, ramp('bone', base - 2));
        }
      }
    }
  }
  // skull cross inlaid in the centre bay
  if (x1 - x0 > 200) {
    const cx = Math.round((x0 + x1) / 2);
    const half = Math.floor(set[0]!.w / 2);
    for (let yy = top + 2; yy < bottom - pitch + 2; yy += pitch) g.blit(set[(yy / pitch) % set.length | 0]!, cx - half, yy, { map: dimBone(1) });
    const armY = top + Math.round(17 * k);
    for (let xx = cx - half - 3 * pitch; xx <= cx + half + 2 * pitch; xx += pitch) g.blit(set[(xx / pitch) % set.length | 0]!, xx, armY, { map: dimBone(1) });
    g.blit(SKULL_BIG, cx - 6, armY - 3);
  }
  // plinth of rough blocks at the bottom
  g.fillRect(x0, bottom, x1 - x0, L.wallY - bottom, (x, yy) => masonry(x, yy - bottom, 9, 3.5, k));
  g.hline(x0, x1 - 1, bottom, S[5]!);
}

function drawLedge(g: PixelBuffer, L: OssuaryLayout): void {
  // a stone cornice across the whole wall, carrying the candles
  const rows = Math.round(6 * L.k);
  const tones = [7, 6, 5, 4, 3, 1];
  for (let r = 0; r < rows; r++) {
    const tone = tones[Math.min(tones.length - 1, Math.floor((r / rows) * tones.length))]!;
    for (let x = 0; x < ROOM_W; x++) g.set(x, L.ledgeY + r, r === rows - 2 && x % Math.round(6 * L.k) === 0 ? S[1]! : S[tone]!);
  }
}

function drawPillar(g: PixelBuffer, L: OssuaryLayout, cx: number): void {
  const k = L.k;
  const w = L.pillarW;
  const x0 = Math.round(cx - w / 2);
  const cw = Math.round(8 * k);
  for (let y = 0; y < L.wallY; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const u = x - x0;
      // clustered column: colonnette | shaft | colonnette, cylinder shading lit from the left
      let c: number;
      const colL = u < cw;
      const colR = u >= w - cw;
      if (u === 0 || u === w - 1 || u === cw || u === w - cw - 1) c = S[1]!;
      else if (colL || colR) {
        const q = (colL ? u : u - (w - cw)) / k;
        c = ramp('stone', 6.4 - Math.abs(q - 2.5) * 0.55 + (bayer4(x, y) - 0.5) * 0.7 - (colR ? 1.2 : 0));
      } else {
        const q = (u - cw - 1) / (w - 2 * cw - 2);
        const v = 7 - q * 3.2 + (valueNoise2(x / (3 * k), y / (5 * k), 7) - 0.5) * 1.4;
        c = ramp('stone', v + (bayer4(x, y) - 0.5) * 0.9);
        if (y % Math.round(14 * k) === 0) c = S[3]!;
      }
      if (y < 70 * k) c = ramp('stone', Math.max(1, rampIndex(c)! - (70 * k - y) / (22 * k)));
      g.set(x, y, c);
    }
  }
  // capital with a carved skull
  const capH = Math.round(12 * k);
  const capY = L.ledgeY - capH;
  g.fillRect(x0 - 3, capY, w + 6, capH, (x, y) => (y === capY ? S[7]! : y === capY + capH - 1 ? S[2]! : ramp('stone', 5.5 - (x - x0) / (14 * k) + (bayer4(x, y) - 0.5))));
  g.blit(SKULL_BIG, Math.round(cx) - 6, capY + Math.round((capH - 10) / 2));
  // base / plinth
  const baseY = L.wallY - Math.round(22 * k);
  g.fillRect(x0 - 5, baseY, w + 10, L.wallY - baseY + Math.round(6 * k), (x, y) => {
    if (y === baseY) return S[7]!;
    if (y === baseY + 1 || y === baseY + Math.round(8 * k)) return S[2]!;
    return ramp('stone', 5.5 - (x - x0 + 5) / (16 * k) + (bayer4(x, y) - 0.5) * 0.9);
  });
}

// ---- floor -----------------------------------------------------------------------------------------------------

function drawFloor(g: PixelBuffer, L: OssuaryLayout): void {
  const zNear = (L.wallY - L.horizon) / (ROOM_H + 8 - L.horizon);
  const rows: number[] = [];
  for (let z = 1; z > zNear; z -= 0.085 * z) rows.push(z);
  rows.push(zNear - 0.05);
  const sw = L.floorStone;
  for (let r = 0; r + 1 < rows.length; r++) {
    const zf = rows[r]!;
    const zn = rows[r + 1]!;
    const y0 = Math.round(floorY(L, zf));
    const y1 = Math.round(floorY(L, zn));
    const off = (r % 2) * (sw / 2) + ((r * 7) % 11);
    for (let X = -900 + off; X < 900; X += sw) {
      const seed = hash3(r, X, 3);
      const tone = 4.3 + ((seed % 100) / 100 - 0.5) * 1.2 + (r / rows.length) * 0.8;
      const a: [number, number] = [floorX(L, X, zf), y0];
      const b: [number, number] = [floorX(L, X + sw, zf), y0];
      const c: [number, number] = [floorX(L, X + sw, zn), y1];
      const d: [number, number] = [floorX(L, X, zn), y1];
      g.fillPolygon([a, b, c, d], (x, y) => {
        // wear stays under half a band so lighting can never flip a stone between ramps
        const wear = valueNoise2(x / (5 * L.k), y / (2.5 * L.k), seed % 97) - 0.5;
        return ramp('stone', tone + wear * 0.8 + (bayer4(x, y) - 0.5) * 0.5);
      });
      // mortar: far edge dark line, near edge lit lip
      g.line(Math.round(a[0]), y0, Math.round(b[0]), y0, S[2]!);
      g.line(Math.round(d[0]), y1 - 1, Math.round(c[0]), y1 - 1, ramp('stone', tone + 1));
      g.line(Math.round(a[0]), y0, Math.round(d[0]), y1, S[2]!);
      if (seed % 5 === 0) {
        const rng = prng(seed);
        let cx = (a[0] + b[0]) / 2 + rng.jitter(6 * L.k);
        let cy = y0 + 1;
        while (cy < y1 - 1) {
          const nx = cx + rng.jitter(2.2);
          const ny = cy + 1 + rng.int(0, 1);
          g.line(Math.round(cx), Math.round(cy), Math.round(nx), Math.round(ny), S[2]!);
          cx = nx;
          cy = ny;
        }
      }
    }
  }
  // the wall's foot casts a soft shadow onto the floor
  const sh = Math.round(8 * L.k);
  for (let y = L.wallY; y < L.wallY + sh; y++) {
    for (let x = 0; x < ROOM_W; x++) if ((y - L.wallY) / sh < bayer4(x, y) * 0.9) g.set(x, y, S[1]!);
  }
}

function drawDebris(g: PixelBuffer, L: OssuaryLayout): void {
  const rng = prng(404);
  const k = L.k;
  for (let i = 0; i < 60; i++) {
    const x = rng.int(20, 620);
    const y = rng.int(L.wallY + 6, ROOM_H - 4);
    const r = rng.next();
    if (r < 0.35) {
      g.set(x, y, S[6]!);
      g.set(x + 1, y, S[3]!);
      g.set(x, y + 1, S[2]!);
      if (k > 1.2) g.set(x + 1, y + 1, S[2]!);
    } else if (r < 0.75) {
      const len = Math.round(rng.int(4, 8) * k);
      const dy = rng.int(-1, 1);
      g.line(x, y, x + len, y + dy, B[4]!);
      g.line(x, y + 1, x + len, y + dy + 1, B[2]!);
      g.set(x - 1, y, B[5]!);
      g.set(x + len + 1, y + dy, B[5]!);
    } else if (r > 0.93 && y > L.wallY + 14) {
      const set = skullSet(L);
      g.blit(set[rng.int(0, set.length - 1)]!, x, y - set[0]!.h + 2, { map: dimBone(1) });
    }
  }
}

// ---- props -----------------------------------------------------------------------------------------------------

function drawBonePile(g: PixelBuffer, L: OssuaryLayout, cx: number, baseY: number, w: number, h: number, seed: number): void {
  const rng = prng(seed);
  for (let y = baseY - h; y <= baseY; y++) {
    for (let x = cx - w / 2; x <= cx + w / 2; x++) {
      const dx = (x - cx) / (w / 2);
      const dy = (baseY - y) / h;
      if (dx * dx + dy * dy * 1.1 > 1 + (noise3(x, y, seed) - 0.5) * 0.3) continue;
      g.set(x, y, ramp('bone', 1.5 + dy * 1.8 + (bayer4(x, y) - 0.5)));
    }
  }
  for (let i = 0; i < w * 0.7; i++) {
    const x = cx + rng.jitter(w / 2 - 3);
    const top = baseY - h * Math.sqrt(Math.max(0, 1 - ((x - cx) / (w / 2)) ** 2));
    const y = rng.range(top + 2, baseY - 1);
    const a = rng.jitter(0.8);
    const len = rng.int(5, 10) * L.k;
    const x2 = x + Math.cos(a) * len;
    const y2 = y + Math.sin(a) * len * 0.5;
    g.line(Math.round(x), Math.round(y), Math.round(x2), Math.round(y2), rng.chance(0.5) ? B[5]! : B[4]!);
    g.set(Math.round(x2), Math.round(y2), B[6]!);
  }
  const set = skullSet(L);
  for (let i = 0; i < w / 6; i++) {
    const x = cx + rng.jitter(w / 2 - 6);
    const top = baseY - h * Math.sqrt(Math.max(0, 1 - ((x - cx) / (w / 2)) ** 2));
    g.blit(set[rng.int(0, set.length - 1)]!, Math.round(x) - 3, Math.round(rng.range(top - 3, baseY - set[0]!.h + 1)));
  }
}

function drawCoffin(g: PixelBuffer, x: number, baseY: number): void {
  // upright broken coffin leaning on the bone wall; lid slid half open, a hand hanging out
  const h = 56;
  const pts: [number, number][] = [
    [x + 4, baseY - h],
    [x + 18, baseY - h - 2],
    [x + 24, baseY - h + 14],
    [x + 20, baseY],
    [x + 6, baseY + 1],
    [x, baseY - h + 16],
  ];
  const sh = new PixelBuffer(ROOM_W, ROOM_H);
  sh.fillPolygon(pts, (px, py) => {
    const grain = valueNoise2(px / 1.5, py / 7, 13);
    return ramp('rust', 3 + (px - x) / -14 + grain * 1.6 + (bayer4(px, py) - 0.5) * 0.6);
  });
  // interior darkness where the lid slid away
  sh.fillPolygon(
    [
      [x + 6, baseY - h + 4],
      [x + 15, baseY - h + 3],
      [x + 18, baseY - h + 16],
      [x + 15, baseY - 8],
      [x + 8, baseY - 7],
      [x + 3, baseY - h + 18],
    ],
    (px, py) => (py < baseY - h + 10 ? R[0]! : S[0]!),
  );
  // slid lid
  sh.fillPolygon(
    [
      [x + 13, baseY - h + 8],
      [x + 26, baseY - h + 6],
      [x + 31, baseY - h + 22],
      [x + 26, baseY - 2],
      [x + 18, baseY - 2],
      [x + 12, baseY - h + 24],
    ],
    (px, py) => ramp('rust', 3.6 + valueNoise2(px / 1.5, py / 6, 19) * 1.6 - (px - x - 12) / 22 + (bayer4(px, py) - 0.5) * 0.5),
  );
  // iron bands
  sh.line(x + 12, baseY - h + 20, x + 30, baseY - h + 18, ST[2]!);
  sh.line(x + 14, baseY - 14, x + 27, baseY - 15, ST[2]!);
  sh.set(x + 22, baseY - h + 19, ST[5]!);
  // a skeletal hand hanging over the edge
  sh.line(x + 9, baseY - 30, x + 7, baseY - 22, B[5]!);
  sh.line(x + 7, baseY - 22, x + 6, baseY - 19, B[4]!);
  sh.line(x + 7, baseY - 22, x + 8, baseY - 19, B[4]!);
  sh.set(x + 9, baseY - 29, B[6]!);
  outline(sh);
  g.blit(sh, 0, 0);
}


function candleShape(g: PixelBuffer, x: number, baseY: number, h: number, wide: boolean, seed: number): void {
  const rng = prng(seed);
  const w = wide ? 3 : 2;
  g.fillRect(x, baseY - h, w, h, (px, py) => (px === x ? B[6]! : px === x + w - 1 && wide ? B[3]! : py > baseY - 3 ? B[3]! : B[4]!));
  if (rng.chance(0.7)) g.vline(x - 1, baseY - h + 2, baseY - h + 2 + rng.int(1, 4), B[5]!);
  if (rng.chance(0.5)) g.vline(x + w, baseY - h + 1, baseY - h + 1 + rng.int(1, 3), B[4]!);
  g.set(x + Math.floor(w / 2), baseY - h - 1, S[1]!); // wick
}

export interface CandleSpot {
  x: number;
  /** flame position */
  y: number;
}

function candleCluster(g: PixelBuffer, L: OssuaryLayout, cx: number, baseY: number, n: number, seed: number, flames: CandleSpot[]): void {
  const rng = prng(seed);
  const wide = L.k > 1.2;
  const pitch = wide ? 6 : 4;
  g.fillEllipse(cx - n * (pitch / 2) - 2, baseY - 2, n * pitch + 5, wide ? 5 : 4, B[3]!);
  g.hline(cx - n * (pitch / 2), cx + n * (pitch / 2) + 1, baseY - 2, B[4]!);
  for (let i = 0; i < n; i++) {
    const x = cx - n * (pitch / 2) + i * pitch + rng.int(0, 1);
    const h = Math.round(rng.int(4, 11) * L.k);
    candleShape(g, x, baseY - rng.int(0, 1), h, wide, seed + i);
    flames.push({ x: x + (wide ? 1 : 0), y: baseY - h - 3 });
  }
}

function drawSconce(g: PixelBuffer, L: OssuaryLayout, x: number, y: number): void {
  // wrought-iron bracket and a pitch torch; y = flame base
  const k = L.k;
  const arm = Math.round(12 * k);
  g.line(x - 2, y + arm + 4, x, y + 5, ST[3]!);
  g.line(x + 2, y + arm + 4, x, y + 5, ST[2]!);
  g.fillRect(x - 3, y + arm + 4, 7, 2, ST[3]!);
  g.set(x - 3, y + arm + 4, ST[5]!);
  const tw = k > 1.2 ? 6 : 4;
  const th = Math.round(7 * k);
  g.fillRect(x - tw / 2, y, tw, th, (px, py) => (py < y + 3 ? R[1]! : px === x - tw / 2 ? R[4]! : R[3]!));
  g.hline(x - tw / 2 - 1, x + tw / 2, y + 2, ST[2]!);
  g.hline(x - tw / 2 - 1, x + tw / 2, y + th - 2, ST[2]!);
}

// ---- static background -----------------------------------------------------------------------------------------

export interface RoomStatic {
  albedo: PixelBuffer;
  /** static emissive mask (the rose window) */
  emissive: Uint8Array;
  candles: CandleSpot[];
  torches: CandleSpot[];
}

function buildStatic(L: OssuaryLayout): RoomStatic {
  const g = new PixelBuffer(ROOM_W, ROOM_H);
  drawFarVault(g, L);
  drawMidArcade(g, L);
  drawWallMasonry(g, L);
  const half = L.pillarW / 2;
  drawBoneWall(g, L, 0, Math.round(L.pillars[0]! - half), 11);
  drawBoneWall(g, L, Math.round(L.pillars[0]! + half), Math.round(L.pillars[1]! - half), 12);
  drawBoneWall(g, L, Math.round(L.pillars[1]! + half), ROOM_W, 13);
  drawLedge(g, L);
  for (const px of L.pillars) drawPillar(g, L, px);
  drawFloor(g, L);
  drawDebris(g, L);

  const candles: CandleSpot[] = [];
  const torches: CandleSpot[] = L.pillars.map((px) => ({ x: px, y: L.torchY }));
  for (const t of torches) drawSconce(g, L, t.x, t.y + 2);
  for (const [cx, n, s] of L.ledgeCandles) candleCluster(g, L, cx, L.ledgeY, n, s, candles);
  for (const [cx, y, n, s] of L.floorCandles) candleCluster(g, L, cx, y, n, s, candles);
  for (const [cx, y, w, h, s] of L.bonePiles) drawBonePile(g, L, cx, y, w, h, s);
  if (L.coffin) drawCoffin(g, L.coffin[0], L.coffin[1]);

  // old blood splashed on the bone wall
  const k = L.k;
  drawWallDrips(g, 400, Math.round(L.ledgeY + 30 * k), 41, 'undead');
  drawWallDrips(g, 442, Math.round(L.ledgeY + 44 * k), 42, 'undead');
  drawWallDrips(g, 30, Math.round(L.ledgeY + 40 * k), 43, 'undead');

  // the rose window is the moon's light source: leave it unlit
  const emissive = new Uint8Array(ROOM_W * ROOM_H);
  const { x: rx, y: ry, r } = L.rose;
  for (let y = Math.max(0, Math.floor(ry - r)); y <= ry + r; y++) {
    for (let x = Math.floor(rx - r); x <= rx + r; x++) if (Math.hypot(x + 0.5 - rx, y + 0.5 - ry) < r) emissive[y * ROOM_W + x] = 1;
  }
  return { albedo: g, emissive, candles, torches };
}

const statics = new Map<string, RoomStatic>();
export function roomStatic(L: OssuaryLayout = OSSUARY_LAYOUT): RoomStatic {
  let s = statics.get(L.name);
  if (!s) statics.set(L.name, (s = buildStatic(L)));
  return s;
}

// ---- dynamic: flames, fog, dust, embers --------------------------------------------------------------------

function drawFlame(g: PixelBuffer, x: number, y: number, size: number, t: number, seed: number): void {
  // teardrop flame, 10 fps; size 1 = candle, 3-4 = torch
  const f = Math.floor(stepTime(t, 10) / 100);
  const h = Math.round(size * 3 + 2 + (noise3(f, seed, 1) < 0.5 ? 1 : 0));
  const lean = Math.round((noise3(f, seed, 2) - 0.5) * size);
  for (let i = 0; i < h; i++) {
    const k = i / h;
    const w = Math.max(0, Math.round(size * (1 - k) * 1.2 + (k < 0.3 ? 0.5 : 0)));
    const cx = x + Math.round(lean * k);
    for (let dx = -w; dx <= w; dx++) {
      const edge = Math.abs(dx) === w;
      const c = k > 0.75 || edge ? G[4]! : k > 0.45 ? G[5]! : Math.abs(dx) <= w / 2 ? G[7]! : G[6]!;
      g.set(cx + dx, y - i, c);
    }
  }
  if (size > 1) g.set(x, y + 1, G[3]!);
}

const FOG_W = 1024;
const FOG = PAL.stone[9]!;
const fogFields = new Map<string, { top: number; a: Float32Array; b: Float32Array }>();

/** Two tileable-in-x noise fields for the fog bands, built once per layout and scrolled. */
function fog(L: OssuaryLayout): { top: number; a: Float32Array; b: Float32Array } {
  let f = fogFields.get(L.name);
  if (f) return f;
  const top = Math.round(L.wallY - 34 * L.k);
  const rows = ROOM_H - top;
  const a = new Float32Array(FOG_W * rows);
  const b = new Float32Array(FOG_W * rows);
  const k = L.k;
  for (let r = 0; r < rows; r++) {
    for (let x = 0; x < FOG_W; x++) {
      const w = x / FOG_W;
      const y = top + r;
      a[r * FOG_W + x] = fbm2(x / (46 * k), y / (9 * k), 71, 3) * (1 - w) + fbm2((x - FOG_W) / (46 * k), y / (9 * k), 71, 3) * w;
      b[r * FOG_W + x] = fbm2(x / (38 * k), y / (7 * k), 72, 2) * (1 - w) + fbm2((x - FOG_W) / (38 * k), y / (7 * k), 72, 2) * w;
    }
  }
  fogFields.set(L.name, (f = { top, a, b }));
  return f;
}

/**
 * Lit fog: the `back` band hugs the foot of the wall (drawn before the actors), the `front` band rolls over the
 * floor at the actors' feet (drawn after them).
 */
function drawFog(g: PixelBuffer, L: OssuaryLayout, t: number, layer: 'back' | 'front'): void {
  const { top, a: fa, b: fb } = fog(L);
  const d1 = Math.floor(t * 0.008);
  const d2 = Math.floor(t * 0.011);
  const k = L.k;
  for (let y = top; y < ROOM_H; y++) {
    const band1 = layer === 'back' ? Math.max(0, 1 - Math.abs(y - (L.wallY + 2)) / (30 * k)) : 0;
    const band2 = layer === 'front' ? Math.max(0, 1 - Math.abs(y - (L.stageY + 16 * k)) / (22 * k)) * 0.7 : 0;
    if (band1 + band2 <= 0.01) continue;
    const row = (y - top) * FOG_W;
    for (let x = 0; x < ROOM_W; x++) {
      const n1 = fa[row + ((((x + d1) % FOG_W) + FOG_W) % FOG_W)]!;
      const n2 = fb[row + ((((x - d2) % FOG_W) + FOG_W) % FOG_W)]!;
      const d = band1 * (n1 - 0.35) * 1.8 + band2 * (n2 - 0.4) * 1.6;
      if (d <= 0) continue;
      // translucent, then lit and palette-clamped with the frame: soft banded wisps rather than stipple
      g.blend(x, y, FOG, Math.min(0.55, d * 0.9));
    }
  }
}

function motes(t: number): { x: number; y: number }[] {
  const rng = prng(91);
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < 90; i++) {
    const x0 = rng.range(0, ROOM_W);
    const y0 = rng.range(40, ROOM_H - 20);
    const sp = rng.range(0.002, 0.006);
    const ph = rng.range(0, 1000);
    out.push({
      x: (x0 + t * sp * 3 + Math.sin((t + ph) / 900) * 6 + ROOM_W) % ROOM_W,
      y: y0 - ((t * sp) % 40) + Math.cos((t + ph) / 1300) * 4,
    });
  }
  return out;
}

function drawEmbers(g: PixelBuffer, x: number, y: number, t: number, seed: number): void {
  for (let i = 0; i < 6; i++) {
    const life = 1600;
    const ph = noise3(i, seed, 5) * life;
    const k = ((t + ph) % life) / life;
    const ex = x + Math.sin(k * 7 + i) * 4 * k + (noise3(i, seed, 6) - 0.5) * 6;
    const ey = y - 4 - k * 46;
    if (k > 0.85 && bayer4(i, Math.floor(t / 80)) < 0.5) continue;
    g.set(Math.round(ex), Math.round(ey), k < 0.3 ? G[7]! : k < 0.6 ? G[5]! : G[3]!);
  }
}

function halo(g: PixelBuffer, x: number, y: number, r: number): void {
  for (let yy = y - r; yy <= y + r; yy++) {
    for (let xx = x - r; xx <= x + r; xx++) {
      const d = Math.hypot(xx - x, (yy - y) * 1.2) / r;
      if (d > 1) continue;
      if ((1 - d) * 0.55 > bayer4(xx, yy)) g.set(xx, yy, d < 0.45 ? G[4]! : G[2]!);
    }
  }
}

function drawShaft(g: PixelBuffer, L: OssuaryLayout, t: number, occluders?: Uint8Array): void {
  // a slanted band from the rose window to the floor, stippled lighter (volumetric light)
  const { x0, y0, slope } = L.shaft;
  const end = L.stageY + 8;
  for (let y = y0; y < end; y++) {
    const cx = x0 + (y - y0) * slope;
    const half = (12 + (y - y0) * 0.16) * L.k;
    for (let x = Math.floor(cx - half); x <= cx + half; x++) {
      const k = 1 - Math.abs(x - cx) / half;
      const fall = Math.min(1, (y - y0) / 30) * (1 - (y - y0) / (end - y0));
      const flick = 0.85 + 0.15 * smoothNoise(t / 700 + x / 30, 4);
      if (k * fall * 0.42 * flick <= bayer8(x, y)) continue;
      if (occluders && x >= 0 && x < ROOM_W && occluders[y * ROOM_W + x]) continue; // the shaft passes behind actors
      const c = g.get(x, y);
      const lum = (c & 255) + ((c >>> 8) & 255) + ((c >>> 16) & 255);
      g.set(x, y, lum < 120 ? T[2]! : lum < 260 ? T[3]! : T[5]!);
    }
  }
}

// ---- foreground ------------------------------------------------------------------------------------------------

function drawForeground(g: PixelBuffer, L: OssuaryLayout, lm: LightMap, t: number): void {
  // near-black silhouettes with a warm rim where the scene behind them is lit
  const rim = (x: number, y: number) => {
    const [r] = lm.at(x, y);
    return r > 0.95 ? R[3]! : r > 0.55 ? R[2]! : r > 0.28 ? S[2]! : S[1]!;
  };
  const k = L.k;
  // broken column, left: a chunky shaft with a jagged, snapped top and a warm rim on its lit edge
  const snapTop = (x: number) => 96 + Math.round(noise3(x >> 2, 0, 9) * 14) + (x > L.fgColumn - 12 ? Math.round((x - (L.fgColumn - 12)) * 1.6) : 0);
  for (let x = 0; x < L.fgColumn + 6; x++) {
    for (let y = snapTop(x); y < ROOM_H; y++) {
      const edge = L.fgColumn + Math.round(Math.sin(y / 23) * 1.5) + (y > ROOM_H - 70 ? Math.round((y - ROOM_H + 70) * 0.35) : 0);
      if (x >= edge) continue;
      let c: number = INK;
      if (x === edge - 1 || y === snapTop(x)) c = rim(x + 6, y - 2);
      else if (x === edge - 2 && bayer4(x, y) < 0.5) c = rim(x + 6, y) === R[3]! ? R[1]! : S[1]!;
      else if (y % Math.round(18 * k) === 0 && x < edge - 3) c = S[1]!;
      else if (x === Math.round(9 * k) || x === Math.round(20 * k)) c = S[1]!;
      g.set(x, y, c);
    }
  }
  // a cluster of hanging chains, right edge: 40-60 px of ink with rim-lit links (drawn below with the chains)
  // rubble mounds along the bottom
  for (let x = 0; x < ROOM_W; x++) {
    const hL = Math.max(0, 24 * k - x * 0.12) + fbm2(x / 9, 0, 61) * 10 - 4;
    const hR = Math.max(0, (x - 530) * 0.2) + fbm2(x / 8, 3, 62) * 9 - 4;
    const h = Math.max(hL, hR, 0);
    for (let y = ROOM_H - Math.round(h); y < ROOM_H; y++) g.set(x, y, y === ROOM_H - Math.round(h) ? rim(x, y - 8) : INK);
  }
  const sil = (sx: number, sy: number) => g.blit(SKULL_BIG, sx, sy, { map: (c, x, y) => (rampIndex(c)! > 5 ? rim(x, y - 10) : INK) });
  sil(L.fgColumn + 14, ROOM_H - 17);
  sil(600, ROOM_H - 21);
  // hanging chains in front of the lit walls, hooks or bundles of bones at the ends
  for (const [cx, len, ph, hook] of L.chains) {
    const sway = osc(stepTime(t, 8), 4300, 2, ph);
    for (let y = 0; y < len; y++) {
      const x = Math.round(cx + (sway * y) / len);
      if (Math.floor(y / 3) % 2) {
        g.set(x, y, INK);
      } else {
        g.set(x - 1, y, INK);
        g.set(x + 1, y, INK);
        g.set(x, y, y % 3 === 1 ? rim(x - 3, y) : INK);
      }
    }
    const hx = Math.round(cx + sway);
    if (hook) {
      g.line(hx, len, hx, len + 7, INK);
      g.line(hx, len + 7, hx - 4, len + 10, INK);
      g.line(hx - 4, len + 10, hx - 6, len + 6, INK);
      g.set(hx + 1, len + 3, rim(hx - 4, len + 3));
    } else {
      for (let q = 0; q < 4; q++) g.line(hx - 4 + q * 2, len - 1 + (q % 2), hx - 2 + q * 2, len + 9 + (q % 2), INK);
      g.set(hx - 3, len + 1, rim(hx - 6, len));
      g.set(hx + 1, len + 2, rim(hx - 6, len));
    }
  }
}

function drawCage(g: PixelBuffer, cx: number, top: number, t: number): void {
  // hanging gibbet cage with a slumped corpse, swaying slowly
  const sway = Math.round(osc(stepTime(t, 6), 5200, 2));
  const y0 = top + 46;
  const x = cx + sway;
  g.line(cx, 0, x, y0 - 6, ST[2]!);
  g.line(cx + 1, 0, x + 1, y0 - 6, ST[1]!);
  for (let k = 0; k < y0 - 6; k += 3) g.set(cx + Math.round((sway * k) / (y0 - 6)), k, ST[4]!);
  void top;
  const w = 22;
  const h = 34;
  // corpse inside: bone and dried flesh
  g.fillEllipse(x - 4, y0 + 4, 9, 9, B[4]!);
  g.set(x - 2, y0 + 7, S[0]!);
  g.set(x + 1, y0 + 7, S[0]!);
  g.fillRect(x - 5, y0 + 13, 10, 12, (px, py) => ((px + py) % 3 === 0 ? PAL.flesh[1]! : PAL.rust[2]!));
  g.line(x - 5, y0 + 14, x - 8, y0 + 26, B[4]!);
  g.line(x + 4, y0 + 14, x + 6, y0 + 30, B[3]!);
  g.line(x - 2, y0 + 25, x - 3, y0 + h + 6, B[4]!);
  g.line(x + 2, y0 + 25, x + 3, y0 + h + 9, B[3]!);
  // cage bars
  g.fillEllipse(x - w / 2, y0 - 8, w, 10, 0);
  g.strokeEllipse(x - w / 2, y0 - 8, w, 10, ST[3]!);
  for (let i = 0; i <= 5; i++) {
    const bx = x - w / 2 + Math.round((i * (w - 1)) / 5);
    g.vline(bx, y0 - 3, y0 + h, i === 0 ? ST[4]! : ST[2]!);
  }
  g.hline(x - w / 2, x + w / 2 - 1, y0 + h, ST[3]!);
  g.hline(x - w / 2, x + w / 2 - 1, y0 + 14, ST[2]!);
  g.set(x - 1, y0 - 9, ST[5]!);
}

/** Tattered cult banner hanging from an iron rod; sways; lit like the rest of the scene. */
function drawBanner(g: PixelBuffer, x: number, top: number, len: number, w: number, t: number, ph: number): void {
  g.hline(x - 3, x + w + 2, top, ST[2]!);
  g.set(x - 3, top, ST[4]!);
  g.set(x + w + 2, top, ST[4]!);
  const sway = osc(stepTime(t, 8), 3800, 2, ph);
  for (let y = 1; y < len + 8; y++) {
    const k = y / len;
    const off = Math.round(sway * k * k);
    for (let i = 0; i < w; i++) {
      // ragged tails: three points at the bottom
      const tail = len + 7 - Math.abs(((i + 2) % 6) - 3) * 3 - (noise3(i, 3, ph * 10) < 0.3 ? 2 : 0);
      if (y > tail) continue;
      if (y > len - 4 && noise3(i, y, 77) < 0.15) continue; // moth holes
      const fold = i % 4;
      let c = fold === 0 ? PAL.blood[1]! : fold === 1 ? PAL.blood[3]! : PAL.blood[2]!;
      if (i === 0 || i === w - 1) c = PAL.blood[1]!;
      if (y < 3) c = PAL.blood[4]!;
      g.set(x + i + off, top + y, c);
    }
  }
  // sigil: an open eye inside a ring, in tarnished gold thread
  const cx = x + Math.floor(w / 2);
  const cy = top + 16;
  const off = Math.round(sway * (16 / len) ** 2);
  g.strokeEllipse(cx - 5 + off, cy - 5, 11, 11, PAL.gold[2]!);
  g.hline(cx - 3 + off, cx + 3 + off, cy - 1, PAL.bone[4]!);
  g.hline(cx - 3 + off, cx + 3 + off, cy + 1, PAL.bone[4]!);
  g.set(cx - 4 + off, cy, PAL.bone[4]!);
  g.set(cx + 4 + off, cy, PAL.bone[4]!);
  g.fillRect(cx - 1 + off, cy - 1, 3, 3, PAL.bone[5]!);
  g.set(cx + off, cy, INK);
  g.vline(cx + off, cy + 6, cy + 12, PAL.gold[2]!);
}


// ---- the frames ----------------------------------------------------------------------------------------------

export interface RoomOptions {
  /** the run's light meter, 0..100 (default 100): hero light radius, ambient, torches, vignette */
  light?: number;
  /** 'battle' (hero + 4 ranks, the decapitation) or 'explore' (the hero alone among the remains). Default battle. */
  scene?: 'battle' | 'explore';
  /** draw without the light map (albedo only, palette-clamped) */
  unlit?: boolean;
  /** draw the light map instead of the scene (debug) */
  lightOnly?: boolean;
  /** overlay the HUD-safe areas and the stage slots */
  guides?: boolean;
}

const CYCLE = 2400;
/** t = 0 lands just after the blow (the most representative frame for stills and art:check). */
const CYCLE_OFFSET = 500;
const IMPACT = (HERO_ATTACK.marks?.impact ?? 0.42) * HERO_ATTACK.duration;
const EYES = SKELETON_EMISSIVE;
const AMBIENT_CRYPT: readonly [number, number, number] = [0.11, 0.1, 0.17];
const AMBIENT_PITCH: readonly [number, number, number] = [0.05, 0.045, 0.09];

/**
 * What the light meter (0..100) does to the scene (ART_DIRECTION.md "Lighting"). The meter drives the hero's light
 * AND the room's fixtures together: radiant/dim rooms burn every sconce and candle; shadowy rooms dim them and
 * lose half the candles; dark/pitch-black rooms have unlit sconces and one or two guttering candles. The window
 * (moonlight) stays. Actors keep a light floor regardless (AMBIENT_ACTOR_FLOOR).
 */
export function lightLevel(meter: number): {
  heroRadius: number;
  ambient: [number, number, number];
  torch: number;
  torchesLit: boolean;
  candle: number;
  candlesLit: (i: number, n: number) => boolean;
  candleRadius: number;
  fill: number;
  vignette: number;
} {
  const m = Math.max(0, Math.min(100, meter)) / 100;
  const a = Math.min(1, m / 0.4);
  const band = meter >= 51 ? 'bright' : meter >= 26 ? 'shadowy' : meter >= 1 ? 'dark' : 'pitch';
  return {
    heroRadius: m > 0 ? Math.round(50 + 140 * m) : 0,
    ambient: [0, 1, 2].map((i) => AMBIENT_PITCH[i]! + (AMBIENT_CRYPT[i]! - AMBIENT_PITCH[i]!) * a) as [number, number, number],
    torch: band === 'bright' ? 0.55 + 0.45 * m : 0.55,
    torchesLit: band === 'bright' || band === 'shadowy',
    candle: band === 'bright' ? 1 : band === 'shadowy' ? 0.8 : 0.55,
    candlesLit: (i, n) => (band === 'bright' ? true : band === 'shadowy' ? i % 2 === 0 : band === 'dark' ? i === 0 || i === n - 1 : i === n - 1),
    candleRadius: band === 'bright' || band === 'shadowy' ? 30 : 18,
    fill: 0.2 + 0.55 * m,
    vignette: 0.45 + 0.4 * (1 - m),
  };
}

const lightMaps = new Map<string, LightMap>();

function lightMapFor(L: OssuaryLayout, meter: number): LightMap {
  const key = `${L.name}|${meter}`;
  let lm = lightMaps.get(key);
  if (lm) return lm;
  const ls = L.lightScale;
  const lv = lightLevel(meter);
  const shaftEnd = L.shaft.x0 + (L.stageY - L.shaft.y0) * L.shaft.slope;
  lm = new LightMap(ROOM_W, ROOM_H, { ambient: lv.ambient, steps: 7, edge: 0.3, vignette: lv.vignette }).setStatic([
    // moonlight through the rose window, and the cold pool where the shaft lands on the floor
    { x: L.rose.x, y: L.rose.y - 4, radius: 210 * ls, color: LIGHT.moon, squash: 1.3, intensity: 0.35 + 0.15 * (meter / 100) },
    { x: shaftEnd, y: L.stageY + 2, radius: 110 * ls, color: LIGHT.moon, squash: 0.3, intensity: 0.75 },
    // stage fill, warm-neutral: the fight must always read (ART_DIRECTION.md "Lighting")
    { x: 360, y: L.stageY - 26 * L.k, radius: 230 * ls, color: [0.72, 0.6, 0.52], squash: 0.42, intensity: lv.fill, falloff: 1.1 },
  ]);
  lightMaps.set(key, lm);
  return lm;
}

function environmentLights(L: OssuaryLayout, room: RoomStatic, meter: number): Light[] {
  const lights: Light[] = [];
  const ls = L.lightScale;
  const lv = lightLevel(meter);
  room.torches.forEach((tc, i) => {
    if (!lv.torchesLit) return;
    lights.push({ x: tc.x, y: tc.y - 2, radius: 175 * ls, color: LIGHT.torch, flicker: 0.16, seed: 10 + i, intensity: lv.torch, falloff: 1.8 });
    // the warm pool each torch throws on the floor below it
    lights.push({ x: tc.x + 6, y: L.stageY - 6, radius: 120 * ls, color: LIGHT.torch, flicker: 0.16, seed: 10 + i, squash: 0.32, intensity: 0.8 * lv.torch });
  });
  room.candles.forEach((c, i) => {
    if (!lv.candlesLit(i, room.candles.length)) return;
    lights.push({ x: c.x, y: c.y, radius: lv.candleRadius * ls, color: LIGHT.candle, flicker: 0.25, seed: 30 + i, intensity: 0.5 * lv.candle });
  });
  return lights;
}

/** The hero's own light (lantern or torch), radius from the light meter; none at 0. */
function heroLight(meter: number, x: number, y: number): Light[] {
  const r = lightLevel(meter).heroRadius;
  if (r <= 0) return [];
  return [
    { x, y, radius: r, color: LIGHT.lantern, flicker: 0.08, seed: 3, intensity: 1.0 },
    { x, y: OSSUARY_LAYOUT.stageY, radius: r * 0.8, color: LIGHT.lantern, flicker: 0.08, seed: 3, squash: 0.35, intensity: 0.6 },
  ];
}

/** Mark the opaque pixels of an actor sprite blitted at (x, y) (volumetric overlays pass behind actors). */
function occlude(mask: Uint8Array, buf: PixelBuffer, x: number, y: number): void {
  x = Math.round(x);
  y = Math.round(y);
  for (let j = 0; j < buf.h; j++) {
    const ty = y + j;
    if (ty < 0 || ty >= ROOM_H) continue;
    for (let i = 0; i < buf.w; i++) {
      const tx = x + i;
      if (tx >= 0 && tx < ROOM_W && buf.data[j * buf.w + i]! >>> 24) mask[ty * ROOM_W + tx] = 1;
    }
  }
}

/** Dithered contact shadow under an actor. */
function shadow(g: PixelBuffer, cx: number, cy: number, w: number): void {
  for (let y = -3; y <= 3; y++) {
    for (let x = -w; x <= w; x++) {
      const d = (x / w) ** 2 + (y / 3) ** 2;
      if (d < 1 && 1 - d > bayer4(cx + x, cy + y) * 0.8) g.set(cx + x, cy + y, S[0]!);
    }
  }
}

function heroLanternPos(anim: 'idle' | 'attack', t: number, x: number, y: number): [number, number] {
  const pose = anim === 'idle' ? heroIdlePose(t) : sampleClip(HERO_ATTACK, t);
  const b = solve(HERO_SKELETON, pose, x, y).lantern!;
  return [Math.round(b.x0 + (b.x1 - b.x0) * 0.6), Math.round(b.y0 + (b.y1 - b.y0) * 0.6) + 3];
}

let skullGibCache: { buf: PixelBuffer; pivot: [number, number] } | undefined;
function skullGib(): { buf: PixelBuffer; pivot: [number, number] } {
  return (skullGibCache ??= (() => {
    const gib = renderSkeletonGib('head');
    const flipped = new PixelBuffer(gib.buf.w, gib.buf.h).blit(gib.buf, 0, 0, { flipX: true });
    const b = flipped.bounds();
    const piv: [number, number] = b ? [Math.round(b.x + b.w / 2), Math.round(b.y + b.h / 2)] : gib.pivot;
    return { buf: flipped, pivot: piv };
  })());
}

let armGibCache: PixelBuffer | undefined;
/** The severed sword arm lying flat (flipped to match left-facing enemies), cropped to its bounds. */
function armGib(): PixelBuffer {
  return (armGibCache ??= (() => {
    const gib = renderSkeletonGib('armF', { angles: { foreF: 0.15, handF: 0.1, weaponF: -1.25 } });
    const turned = new PixelBuffer(160, 160).blitRotated(gib.buf, gib.pivot[0], gib.pivot[1], 80, 80, Math.PI / 2, { flipX: true });
    const b = turned.bounds()!;
    return turned.crop(b.x, b.y, b.w, b.h);
  })());
}

interface Exchange {
  /** cycle time (ms) */
  ct: number;
  heroBuf: PixelBuffer;
  headless: boolean;
  victim: PixelBuffer;
}

/** The style frame's exchange: the hunter's chop takes the head of the skeleton in front of him. */
function exchange(t: number): Exchange {
  const ct = (((t + CYCLE_OFFSET) % CYCLE) + CYCLE) % CYCLE;
  const heroBuf = ct < HERO_ATTACK.duration ? renderHero('attack', ct) : renderHero('idle', t);
  const headless = ct >= IMPACT;
  const state: SkeletonState = headless ? 'decapitated' : ct > IMPACT - 120 ? 'hit' : 'idle';
  return { ct, heroBuf, headless, victim: renderSkeleton(state, headless ? ct - IMPACT : ct) };
}

/** Decapitation gore at the victim standing at (vx, floor): burst from the cut + the skull's flight. */
function decapitation(g: PixelBuffer, ex: Exchange, vx: number, floor: number): void {
  if (!ex.headless) return;
  // the cut is at the top of the neck (the head joint): burst from there, the skull launches from there
  const cut = skeletonJoint('hit', 60, 'head', vx, floor);
  const burst: BurstOptions = {
    x: cut[0],
    y: cut[1],
    floorY: floor + 2,
    dir: -Math.PI / 2 + 0.55,
    spread: 0.75,
    speed: 0.27,
    count: 90,
    chips: 16,
    kind: 'undead',
    seed: 7,
  };
  const gibT = ex.ct - IMPACT;
  drawBurst(g, burst, gibT, g);
  const skull = skullGib();
  const f = gibFlight(gibT, cut[0], cut[1] - 6, 0.035, -0.13, 0.012, floor - 6, 0.0009);
  g.blitRotated(skull.buf, skull.pivot[0], skull.pivot[1], Math.round(f.x), Math.round(f.y), f.angle);
}

/** Light, emissives, overlays, foreground and palette clamp. */
function finish(
  g: PixelBuffer,
  L: OssuaryLayout,
  room: RoomStatic,
  emissive: Uint8Array,
  lights: Light[],
  t: number,
  opts: RoomOptions,
  overlay?: (g: PixelBuffer, lm: LightMap) => void,
  after?: (g: PixelBuffer) => void,
  occluders?: Uint8Array,
): PixelBuffer {
  const meter = opts.light ?? 100;
  const lm = lightMapFor(L, meter);
  lm.render(lights, t);
  if (opts.lightOnly) return lm.debugInto(new PixelBuffer(ROOM_W, ROOM_H));
  lm.apply(g, emissive, { floorMask: occluders });
  drawShaft(g, L, t, occluders);
  const lv = lightLevel(meter);
  if (lv.torchesLit) {
    room.torches.forEach((tc, i) => {
      halo(g, tc.x, tc.y - 4, Math.round(9 * L.k * (0.5 + meter / 200)));
      drawFlame(g, tc.x, tc.y - 1, meter >= 51 ? 4 : 3, t, i);
      drawEmbers(g, tc.x, tc.y - 8, t, i);
    });
  }
  room.candles.forEach((c, i) => {
    if (lv.candlesLit(i, room.candles.length)) drawFlame(g, c.x, c.y + 1, 1, t, 20 + i);
  });
  for (const m of motes(t)) {
    const [r, gg, b] = lm.at(m.x, m.y);
    const l = (r + gg + b) / 3;
    if (l < 0.45) continue;
    g.set(Math.round(m.x), Math.round(m.y), l > 0.8 ? B[6]! : r > b ? G[3]! : T[4]!);
  }
  overlay?.(g, lm);
  drawForeground(g, L, lm, t);
  after?.(g);
  if (opts.guides) drawGuides(g, L);
  quantize(g);
  return g;
}

let decalBuf: PixelBuffer | undefined;
/** Persistent blood of the fight so far: grave-ichor pools under the skeletons, a broken drag smear. */
function ossuaryDecals(): PixelBuffer {
  return (decalBuf ??= (() => {
    const L = OSSUARY_LAYOUT;
    const y = L.stageY;
    const [r1, r2, r3] = SLOTS.ranks;
    const h = SLOTS.heroStrike;
    const d = new PixelBuffer(ROOM_W, ROOM_H);
    // the dismembered skeleton has been oozing grave-ichor for a while; rank 1's pool is just starting
    d.blit(poolDecal(5, 96, 16, 'undead'), r2 - 52, y - 9);
    d.blit(poolDecal(6, 60, 11, 'undead'), r1 - 26, y - 5);
    // the hero's own blood: a few fresh drops trailing back to where he stood
    drawSmear(d, [[h + 20, y + 6], [h - 6, y + 9], [h - 34, y + 7], [SLOTS.heroHome + 4, y + 12], [SLOTS.heroHome - 30, y + 10]], 2, 9, 'fresh');
    d.blit(splatDecal(31, 6, { dir: Math.PI * 0.95 }), h - 56, y + 4);
    d.blit(splatDecal(32, 5, { dir: 0.2, kind: 'undead' }), r3 - 10, y + 10);
    d.blit(splatDecal(35, 7, { dir: Math.PI, kind: 'undead' }), r2 + 10, y - 22);
    d.blit(splatDecal(34, 4, { dir: 0.4, kind: 'undead' }), 560, L.wallY + 24);
    return d;
  })());
}

/**
 * The Ossuary style frame (640x360). `scene: 'battle'` (default): the hunter steps in and takes rank 1's head;
 * rank 2 already lost its sword arm; ranks 3-4 wait. `scene: 'explore'`: the hunter alone among the remains.
 * `light`: the run's light meter.
 */
export function renderOssuary(tMs: number, opts: RoomOptions = {}): PixelBuffer {
  const L = OSSUARY_LAYOUT;
  const room = roomStatic(L);
  const t = tMs;
  const y = L.stageY;
  const meter = opts.light ?? 100;
  if (opts.lightOnly) return lightMapOnly(L, room, t, meter, opts);
  const g = room.albedo.clone();
  const emissive = room.emissive.slice();
  const occ = new Uint8Array(ROOM_W * ROOM_H);
  const put = (buf: PixelBuffer, x: number, yy: number, glow: readonly number[]) => {
    blitEmissive(g, emissive, buf, x, yy, glow);
    occlude(occ, buf, x, yy);
  };
  const [ox, oy] = SKELETON_SIZE.origin;
  const [r1, r2, r3, r4] = SLOTS.ranks;
  g.blit(ossuaryDecals(), 0, 0);
  drawFog(g, L, t, 'back');
  const lights = environmentLights(L, room, meter);
  let after: ((g: PixelBuffer) => void) | undefined;
  let lantern: [number, number];

  if (opts.scene === 'explore') {
    // the remains of the fight: an arm with its sword, a helmeted skull, the pools
    const arm = armGib();
    g.blit(arm, Math.round(r2 - 26 - arm.w / 2), y + 3 - arm.h);
    const skull = skullGib();
    g.blitRotated(skull.buf, skull.pivot[0], skull.pivot[1], r1 - 14, y - 4, -Math.PI / 4);
    const hx = 210;
    shadow(g, hx + 2, y, 22);
    put(renderHero('idle', t), hx - HERO_SIZE.origin[0], y - HERO_SIZE.origin[1], HERO_EMISSIVE);
    lantern = heroLanternPos('idle', t, hx, y);
  } else {
    const ex = exchange(t);
    const hx = SLOTS.heroStrike;
    for (const x of [r4, r3, r2, r1]) shadow(g, x, y, 17);
    shadow(g, hx + 2, y, 22);
    // rank 4: an older, darker skeleton; rank 3: idle; rank 2: already lost its sword arm (lying at its feet)
    put(shade(renderSkeleton('idle', t + 900), -1), r4 - ox, y - oy, EYES);
    put(renderSkeleton('idle', t + 300), r3 - ox, y - oy, EYES);
    const arm = armGib();
    g.blit(arm, Math.round(r2 - 26 - arm.w / 2), y + 3 - arm.h);
    put(renderSkeleton('dismembered', t + 600), r2 - ox, y - oy, EYES);
    // rank 1 takes the blow
    put(ex.victim, r1 - ox, y - oy, EYES);
    decapitation(g, ex, r1, y);
    put(ex.heroBuf, hx - HERO_SIZE.origin[0], y - HERO_SIZE.origin[1], HERO_EMISSIVE);
    const attacking = ex.ct < HERO_ATTACK.duration;
    lantern = heroLanternPos(attacking ? 'attack' : 'idle', attacking ? ex.ct : t, hx, y);
    if (ex.ct >= IMPACT && ex.ct < IMPACT + 160) {
      lights.push({ x: r1 - 8, y: y - 72, radius: 96, color: LIGHT.muzzle, intensity: 1 - (ex.ct - IMPACT) / 160 });
    }
    after = (gg) => damageNumbers(gg, ex, r1, y);
  }
  drawBanners(g, L, t);
  drawFog(g, L, t, 'front');
  if (opts.unlit) return quantize(g);
  lights.push(...heroLight(meter, lantern[0], lantern[1]));
  if (meter <= 0) {
    // the lantern has guttered: the glass goes dark
    for (let i = 0; i < emissive.length; i++) {
      if (!emissive[i]) continue;
      if (g.data[i] === G[6]) g.data[i] = G[2]!;
      else if (g.data[i] === G[7]) g.data[i] = G[3]!;
    }
  }
  return finish(g, L, room, emissive, lights, t, opts, (gg) => meter > 0 && halo(gg, lantern[0], lantern[1], 6), after, occ);
}

/** What a custom stage draws into: the room albedo, its emissive/occlusion masks, the light list, the floor line. */
export interface OssuaryStage {
  g: PixelBuffer;
  emissive: Uint8Array;
  occlusion: Uint8Array;
  lights: Light[];
  floorY: number;
  /** a soft contact shadow under an actor at x */
  shadow(x: number, r?: number): void;
}

/**
 * The lit Ossuary room with your own actors on the stage (galleries, other artists' previews): `stage` draws
 * albedo actors into `g` (flagging the masks, e.g. via ActorSprite.draw) and pushes the lights they carry.
 */
export function renderOssuaryStage(tMs: number, stage: (s: OssuaryStage) => void, opts: Omit<RoomOptions, 'scene' | 'lightOnly'> = {}): PixelBuffer {
  const L = OSSUARY_LAYOUT;
  const room = roomStatic(L);
  const meter = opts.light ?? 100;
  const g = room.albedo.clone();
  const emissive = room.emissive.slice();
  const occlusion = new Uint8Array(ROOM_W * ROOM_H);
  drawFog(g, L, tMs, 'back');
  const lights = environmentLights(L, room, meter);
  stage({ g, emissive, occlusion, lights, floorY: L.stageY, shadow: (x, r = 20) => shadow(g, x, L.stageY, r) });
  drawBanners(g, L, tMs);
  drawFog(g, L, tMs, 'front');
  if (opts.unlit) return quantize(g);
  return finish(g, L, room, emissive, lights, tMs, opts, undefined, undefined, occlusion);
}

/** Debug view of the light map: same lights as the frame, without drawing actors, decals or fog. */
function lightMapOnly(L: OssuaryLayout, room: RoomStatic, t: number, meter: number, opts: RoomOptions): PixelBuffer {
  const lights = environmentLights(L, room, meter);
  const y = L.stageY;
  let lantern: [number, number];
  if (opts.scene === 'explore') {
    lantern = heroLanternPos('idle', t, 210, y);
  } else {
    const ct = (((t + CYCLE_OFFSET) % CYCLE) + CYCLE) % CYCLE;
    const attacking = ct < HERO_ATTACK.duration;
    lantern = heroLanternPos(attacking ? 'attack' : 'idle', attacking ? ct : t, SLOTS.heroStrike, y);
    if (ct >= IMPACT && ct < IMPACT + 160) {
      lights.push({ x: SLOTS.ranks[0] - 8, y: y - 72, radius: 96, color: LIGHT.muzzle, intensity: 1 - (ct - IMPACT) / 160 });
    }
  }
  lights.push(...heroLight(meter, lantern[0], lantern[1]));
  return lightMapFor(L, meter).render(lights, t).debugInto(new PixelBuffer(ROOM_W, ROOM_H));
}

function drawBanners(g: PixelBuffer, L: OssuaryLayout, t: number): void {
  for (const [x, top, len, w, ph] of L.banners) drawBanner(g, x, top, len, w, t, ph);
  if (L.cage) drawCage(g, L.cage[0], L.cage[1], t);
}

/** Floating combat numbers: rise and fade above the victim's head (the space the staging reserves). */
function damageNumbers(g: PixelBuffer, ex: Exchange, x: number, floor: number): void {
  if (!ex.headless) return;
  const age = ex.ct - IMPACT;
  if (age > 1400) return;
  const rise = Math.min(22, age * 0.03);
  const big = textBuffer('-34', PAL.blood[6]!, { scale: 2 });
  const callout = textBuffer('DECAPITATED', PAL.gold[6]!);
  const top = floor - 146 - rise;
  const fade = age > 1000 ? (age - 1000) / 400 : 0;
  const blitFaded = (b: PixelBuffer, bx: number, by: number) => g.blitDithered(b, Math.round(bx), Math.round(by), 1 - fade);
  blitFaded(big, x - big.w / 2, top);
  if (age > 120) blitFaded(callout, x - callout.w / 2, top - 10);
}

/** Debug overlay: HUD-safe strips, floor line and stage slots. */
function drawGuides(g: PixelBuffer, L: OssuaryLayout): void {
  const { top, bottom } = HUD_SAFE;
  for (let y = 0; y < ROOM_H; y++) {
    if (y >= top && y < bottom) continue;
    for (let x = 0; x < ROOM_W; x++) if (bayer4(x, y) < 0.5) g.set(x, y, S[0]!);
  }
  g.hline(0, ROOM_W - 1, top, PAL.teal[6]!);
  g.hline(0, ROOM_W - 1, bottom, PAL.teal[6]!);
  g.blit(textBuffer('HUD: TURN ORDER / LIGHT METER  Y 0-16', PAL.teal[7]!), 60, 4);
  g.blit(textBuffer('HUD: HERO PANEL / BELT / SCROLLS / LOG  Y 290-360', PAL.teal[7]!), 60, bottom + 8);
  const y = L.stageY;
  const mark = (x: number, label: string, c: number) => {
    g.vline(x, y - 2, y + 4, c);
    g.hline(x - 3, x + 3, y + 4, c);
    const tb = textBuffer(label, c);
    g.blit(tb, x - Math.floor(tb.w / 2), y + 6);
  };
  mark(SLOTS.heroHome, 'HERO', PAL.gold[6]!);
  mark(SLOTS.heroStrike, 'STRIKE', PAL.gold[4]!);
  SLOTS.ranks.forEach((x, i) => mark(x, `R${i + 1}`, PAL.blood[6]!));
  g.hline(0, ROOM_W - 1, y, PAL.gold[3]!);
  g.blit(textBuffer('FLOOR LINE Y 270', PAL.gold[5]!), 540, y - 9);
  g.blit(textBuffer('ENEMY PLATES + DAMAGE NUMBERS', PAL.bone[6]!), 300, 118);
  for (const x of SLOTS.ranks) g.strokeRect(x - 22, 160, 44, 6, PAL.bone[4]!);
}

export { HERO_RIG, SKELETON_RIG };
