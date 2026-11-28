// Style frame: an Ossuary hall at 640x360. Reference for art-world (render/env + render/fx).
//
// Layers, back to front (ADR 0009):
//   far vault (rose window, moon shaft)  ->  mid arcade  ->  main wall (pillars, great arch, bone stacks, ledge)
//   ->  perspective floor (flagstones, debris, blood)  ->  props  ->  actors + gore  ->  fog (lit)
//   x light map (torches, candles, lantern, moon)  ->  emissive (flames, eyes, embers, dust)  ->  foreground
//   silhouettes  ->  palette clamp.

import { PixelBuffer } from '../buffer';
import { bayer4, bayer8 } from '../dither';
import { LIGHT, LightMap, blitEmissive, type Light } from '../light';
import { INK, PAL, ramp } from '../palette';
import { quantize, outline } from '../post';
import { fbm2, hash3, noise3, prng, smoothNoise, valueNoise2 } from '../prng';
import { parseSprite } from '../sprite';
import { osc, solve, stepTime } from '../rig';
import { cachedBuffer } from '../cache';
import { drawBurst, drawSmear, drawWallDrips, poolDecal, splatDecal, type BurstOptions } from './gore';
import { HERO_ATTACK, HERO_RIG, HERO_SKELETON, HERO_SIZE, heroIdlePose, renderHero } from './hero';
import { SKELETON_RIG, SKELETON_SIZE, renderSkeleton, renderSkeletonGib, skeletonJoint } from './skeleton-soldier';
import { sampleClip } from '../rig';

export const ROOM_W = 640;
export const ROOM_H = 360;

const S = PAL.stone;
const B = PAL.bone;
const R = PAL.rust;
const G = PAL.gold;
const T = PAL.teal;
const V = PAL.violet;
const ST = PAL.steel;

/** Eye level and where the back wall meets the floor. Floor rows: y(z) = HORIZON + (WALL_Y - HORIZON) / z. */
export const HORIZON = 170;
export const WALL_Y = 258;
export const VP_X = 320;
/** Where actors stand (feet). */
export const STAGE_Y = 326;

const LEDGE_Y = 170;
const PILLARS = [150, 490];
const PILLAR_W = 44;
const ARCH = { xa: 150 + PILLAR_W / 2, xb: 490 - PILLAR_W / 2, spring: LEDGE_Y - 8 };
const ARCH_R = (ARCH.xb - ARCH.xa) * 0.56;

const floorY = (z: number) => HORIZON + (WALL_Y - HORIZON) / z;
const floorX = (X: number, z: number) => VP_X + X / z;

// ---- sprites ---------------------------------------------------------------------------------------------------

const SKULL_LEGEND = { w: B[7]!, B: B[6]!, b: B[5]!, m: B[4]!, d: B[3]!, x: S[0]!, n: S[1]! };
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

// ---- geometry helpers ------------------------------------------------------------------------------------------

/** Inside the great pointed arch opening? */
function inArch(x: number, y: number, grow = 0): boolean {
  const { xa, xb, spring } = ARCH;
  const r = ARCH_R + grow;
  if (y >= spring) return x >= xa - grow && x < xb + grow;
  const c1 = xa + ARCH_R;
  const c2 = xb - ARCH_R;
  const d1 = (x - c1) ** 2 + (y - spring) ** 2;
  const d2 = (x - c2) ** 2 + (y - spring) ** 2;
  return d1 < r * r && d2 < r * r;
}

// ---- far vault -------------------------------------------------------------------------------------------------

function drawFarVault(g: PixelBuffer): void {
  // deep wall, darker toward the top
  g.fillRect(0, 0, ROOM_W, WALL_Y, (x, y) => {
    const t = y / WALL_Y;
    const n = fbm2(x / 30, y / 18, 3) - 0.5;
    return ramp('stone', 2.4 + t * 2.2 + n * 1.4 + (bayer8(x, y) - 0.5) * 0.9);
  });
  // far arcade: small pointed arches, two tiers
  const tier = (base: number, h: number, w: number, col: number, voidCol: number, off: number) => {
    for (let ax = -w + off; ax < ROOM_W + w; ax += w) {
      const xa = ax + 5;
      const xb = ax + w - 5;
      const r = (xb - xa) * 0.62;
      const spring = base - h * 0.55;
      for (let y = base - h; y < base; y++) {
        for (let x = ax; x < ax + w; x++) {
          let inside: boolean;
          if (y >= spring) inside = x >= xa && x < xb;
          else {
            const d1 = (x - (xa + r)) ** 2 + (y - spring) ** 2;
            const d2 = (x - (xb - r)) ** 2 + (y - spring) ** 2;
            inside = d1 < r * r && d2 < r * r;
          }
          if (inside) g.set(x, y, voidCol);
          else if (y > base - h + 4 && x > ax && x < ax + w) g.set(x, y, bayer4(x, y) < 0.5 ? col : ramp('stone', 2));
        }
      }
    }
  };
  tier(WALL_Y - 6, 92, 46, S[5]!, S[2]!, 12);
  tier(WALL_Y - 50, 40, 24, S[4]!, S[1]!, 3);
  // rose window (the moon behind it)
  const cx = 320;
  const cy = 74;
  const R0 = 34;
  for (let y = cy - R0 - 4; y <= cy + R0 + 4; y++) {
    for (let x = cx - R0 - 4; x <= cx + R0 + 4; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = Math.hypot(dx, dy);
      if (d > R0 + 4) continue;
      if (d > R0) {
        g.set(x, y, d > R0 + 2.5 ? S[2]! : S[4]!);
        continue;
      }
      const a = Math.atan2(dy, dx);
      const spoke = Math.abs(((a / (Math.PI / 6)) % 1 + 1) % 1 - 0.5) < 0.09 * (R0 / Math.max(d, 1));
      const ring = Math.abs(d - 12) < 1 || Math.abs(d - R0 + 1) < 1;
      // trefoil lobes between spokes on the outer ring
      const la = ((a / (Math.PI / 6)) % 1 + 1) % 1;
      const lobe = d > 18 && Math.abs(Math.hypot((la - 0.5) * 9, d - 25) - 5) < 0.8;
      if (spoke && d > 12) g.set(x, y, S[1]!);
      else if (ring || lobe) g.set(x, y, S[2]!);
      else if (d < 4) g.set(x, y, S[1]!);
      else {
        // stained glass: teal and violet panes, brighter toward the centre (the moon)
        const pane = (Math.floor((a + Math.PI) / (Math.PI / 6)) + (d > 12 ? 1 : 0)) % 3;
        const lum = 1 - d / R0;
        const base = pane === 0 ? 'violet' : 'teal';
        const v = (pane === 2 ? 4 : 3) + lum * 2.5 + (bayer4(x, y) - 0.5);
        g.set(x, y, ramp(base, v));
      }
    }
  }
}

function drawMidArcade(g: PixelBuffer): void {
  // two closer arches inside the great arch, with a gallery balustrade of skulls
  const arches = [
    { xa: 196, xb: 300 },
    { xa: 340, xb: 444 },
  ];
  const base = WALL_Y - 2;
  const top = 92;
  for (let y = top; y < base; y++) {
    for (let x = 180; x < 460; x++) {
      let inside = false;
      for (const a of arches) {
        const r = (a.xb - a.xa) * 0.6;
        const spring = 150;
        if (y >= spring) inside ||= x >= a.xa && x < a.xb;
        else {
          const d1 = (x - (a.xa + r)) ** 2 + (y - spring) ** 2;
          const d2 = (x - (a.xb - r)) ** 2 + (y - spring) ** 2;
          inside ||= d1 < r * r && d2 < r * r;
        }
      }
      if (inside) continue;
      const pier = (x >= 300 && x < 340) || x < 196 || x >= 444;
      const n = valueNoise2(x / 9, y / 7, 21);
      const v = pier ? 3.2 + (x % 40 < 6 ? 1 : 0) : 2.6;
      g.set(x, y, ramp('stone', v + n * 1.2 + (bayer4(x, y) - 0.5) * 0.8 - (y < 120 ? 0.8 : 0)));
    }
  }
  // pier mouldings
  for (const px of [300, 339]) g.vline(px, top, base, S[1]!);
  g.hline(180, 460, 150, S[1]!);
  g.hline(180, 460, 151, S[4]!);
  // skull balustrade on the far gallery
  for (let x = 200; x < 440; x += 8) {
    if (x > 296 && x < 340) continue;
    g.blit(SKULLS[(x / 8) % 3 | 0]!, x, 206, { map: (c) => ramp('bone', (rampIndex(c) ?? 4) - 2) });
  }
  g.hline(196, 444, 213, S[2]!);
}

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

// ---- main wall -------------------------------------------------------------------------------------------------

function masonry(x: number, y: number, seed: number, base = 4): number {
  const row = Math.floor(y / 9);
  const off = (row * 13) % 24;
  const col = Math.floor((x + off) / 22);
  const bx = (x + off) % 22;
  const by = y % 9;
  if (by === 0 || bx === 0) return S[2]!;
  const tone = base + (noise3(col, row, seed) - 0.5) * 1.6 + (valueNoise2(x / 4, y / 3, seed) - 0.5) * 1.1;
  if (by === 1 && bx > 0) return ramp('stone', tone + 1);
  return ramp('stone', tone + (bayer4(x, y) - 0.5) * 0.8);
}

function drawWallMasonry(g: PixelBuffer): void {
  for (let y = 0; y < LEDGE_Y; y++) {
    for (let x = 0; x < ROOM_W; x++) {
      if (inArch(x, y)) continue;
      // darken toward the vaulted ceiling
      const ao = y < 60 ? (60 - y) / 60 : 0;
      g.set(x, y, masonry(x, y, 5, 4.2 - ao * 2.6));
    }
  }
  // archivolt: voussoirs following the arch, lit inner edge
  const c1 = ARCH.xa + ARCH_R;
  const c2 = ARCH.xb - ARCH_R;
  for (let y = 0; y < ARCH.spring + 1; y++) {
    for (let x = ARCH.xa - 14; x < ARCH.xb + 14; x++) {
      if (inArch(x, y) || !inArch(x, y, 12)) continue;
      const left = x < (ARCH.xa + ARCH.xb) / 2;
      const cx = left ? c1 : c2;
      const d = Math.hypot(x - cx, y - ARCH.spring) - ARCH_R;
      const a = Math.atan2(y - ARCH.spring, x - cx);
      const joint = Math.abs((((a * 15) % 1) + 1) % 1 - 0.5) > 0.46;
      let c: number;
      if (d < 1.5) c = S[7]!;
      else if (d < 3) c = S[6]!;
      else if (d > 10.5) c = S[2]!;
      else if (d > 8 && d < 9) c = S[3]!;
      else c = joint ? S[2]! : ramp('stone', 5 + (noise3(Math.floor(a * 15), 1, 3) - 0.5) * 1.5 + (bayer4(x, y) - 0.5) * 0.6);
      g.set(x, y, c);
    }
  }
  // side bays: shallow niches with skull pyramids
  for (const nx of [30, 570]) {
    const w = 64;
    const top = 70;
    for (let y = top; y < LEDGE_Y - 4; y++) {
      for (let x = nx; x < nx + w; x++) {
        const r = w * 0.6;
        const spring = top + 30;
        let inside: boolean;
        if (y >= spring) inside = true;
        else inside = (x - (nx + r)) ** 2 + (y - spring) ** 2 < r * r && (x - (nx + w - r)) ** 2 + (y - spring) ** 2 < r * r;
        if (inside) g.set(x, y, ramp('stone', 1.4 + (y - top) / 90 + (bayer4(x, y) - 0.5)));
      }
    }
    // pyramid of skulls in the niche
    for (let row = 0; row < 5; row++) {
      const n = 7 - row;
      for (let i = 0; i < n; i++) {
        const sx = nx + 4 + row * 4 + i * 8;
        const sy = LEDGE_Y - 12 - row * 7;
        g.blit(SKULLS[(i + row) % 4]!, sx, sy, { map: dimBone(1 + (row === 0 ? 1 : 0)) });
      }
    }
  }
}

function drawBoneWall(g: PixelBuffer, x0: number, x1: number, seed: number): void {
  const rng = prng(seed);
  const top = LEDGE_Y + 6;
  const bottom = WALL_Y - 10;
  // backing darkness
  g.fillRect(x0, top, x1 - x0, bottom - top, S[1]!);
  const bands: { y: number; h: number; kind: 'femur' | 'skull' }[] = [];
  let y = bottom;
  const pattern: ('femur' | 'skull')[] = ['femur', 'skull', 'femur', 'skull', 'femur'];
  const heights = { femur: 15, skull: 8 };
  for (const kind of pattern) {
    const h = heights[kind];
    y -= h;
    bands.push({ y, h, kind });
  }
  for (const band of bands) {
    if (band.kind === 'skull') {
      for (let x = x0 + (band.y % 3); x < x1 - 6; x += 8) {
        const v = rng.int(0, 3);
        g.blit(SKULLS[v]!, x, band.y + 1, { map: dimBone(rng.chance(0.3) ? 2 : 1) });
      }
    } else {
      // femur heads seen end-on: round knobs in staggered courses, dark gaps between
      for (let r = 0; r < band.h - 1; r += 3) {
        const stagger = (r / 3) % 2 ? 2 : 0;
        for (let x = x0 + stagger; x < x1 - 2; x += 4) {
          if (rng.chance(0.05)) continue; // a missing bone leaves a black hole
          const yy = band.y + r;
          const base = rng.chance(0.35) ? 2 : 3;
          const hi = rng.chance(0.3) ? 2 : 1;
          // + shaped knob: lit top-left, shadowed bottom-right
          g.set(x + 1, yy, ramp('bone', base + hi));
          g.set(x, yy + 1, ramp('bone', base + 1));
          g.set(x + 1, yy + 1, ramp('bone', base));
          g.set(x + 2, yy + 1, ramp('bone', base - 1));
          g.set(x + 1, yy + 2, ramp('bone', base - 2));
          // a condyle pair now and then (the knee end of the femur)
          if (rng.chance(0.2)) g.set(x + 2, yy, ramp('bone', base));
        }
      }
    }
  }
  // skull cross inlaid in the centre bay
  if (x1 - x0 > 200) {
    const cx = Math.round((x0 + x1) / 2);
    for (let yy = top + 2; yy < bottom - 6; yy += 8) g.blit(SKULLS[(yy / 8) % 4 | 0]!, cx - 3, yy);
    for (let xx = cx - 27; xx <= cx + 21; xx += 8) g.blit(SKULLS[(xx / 8) % 4 | 0]!, xx, top + 17);
    g.blit(SKULL_BIG, cx - 6, top + 14, { map: dimBone(-1) });
  }
  // plinth of rough blocks at the bottom
  g.fillRect(x0, bottom, x1 - x0, WALL_Y - bottom, (x, yy) => masonry(x, yy - bottom, 9, 3.5));
  g.hline(x0, x1 - 1, bottom, S[5]!);
}

function drawLedge(g: PixelBuffer): void {
  // a stone cornice running across the whole wall, carrying the candles
  for (let x = 0; x < ROOM_W; x++) {
    g.set(x, LEDGE_Y, S[7]!);
    g.set(x, LEDGE_Y + 1, S[6]!);
    g.set(x, LEDGE_Y + 2, S[5]!);
    g.set(x, LEDGE_Y + 3, S[4]!);
    g.set(x, LEDGE_Y + 4, x % 6 === 0 ? S[1]! : S[3]!);
    g.set(x, LEDGE_Y + 5, S[1]!);
  }
}

function drawPillar(g: PixelBuffer, cx: number): void {
  const w = PILLAR_W;
  const x0 = cx - w / 2;
  for (let y = 0; y < WALL_Y; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const u = x - x0;
      // clustered column: colonnette | shaft | colonnette, cylinder shading lit from the left
      let c: number;
      const colL = u < 8;
      const colR = u >= w - 8;
      if (u === 0 || u === w - 1 || u === 8 || u === w - 9) c = S[1]!;
      else if (colL || colR) {
        const k = colL ? u : u - (w - 8);
        c = ramp('stone', 6.4 - Math.abs(k - 2.5) * 0.55 + (bayer4(x, y) - 0.5) * 0.7 - (colR ? 1.2 : 0));
      } else {
        const k = (u - 9) / (w - 18);
        const v = 7 - k * 3.2 + (valueNoise2(x / 3, y / 5, 7) - 0.5) * 1.4;
        c = ramp('stone', v + (bayer4(x, y) - 0.5) * 0.9);
        if (y % 14 === 0) c = S[3]!;
      }
      // darker up into the vault
      if (y < 70) c = ramp('stone', Math.max(1, rampIndex(c)! - (70 - y) / 22));
      g.set(x, y, c);
    }
  }
  // capital with a carved skull
  const capY = LEDGE_Y - 12;
  g.fillRect(x0 - 3, capY, w + 6, 12, (x, y) => (y === capY ? S[7]! : y === capY + 11 ? S[2]! : ramp('stone', 5.5 - (x - x0) / 14 + (bayer4(x, y) - 0.5))));
  g.blit(SKULL_BIG, cx - 6, capY + 1);
  // base / plinth
  const baseY = WALL_Y - 22;
  g.fillRect(x0 - 5, baseY, w + 10, WALL_Y - baseY + 6, (x, y) => {
    if (y === baseY) return S[7]!;
    if (y === baseY + 1 || y === baseY + 8) return S[2]!;
    return ramp('stone', 5.5 - (x - x0 + 5) / 16 + (bayer4(x, y) - 0.5) * 0.9);
  });
}

// ---- floor -----------------------------------------------------------------------------------------------------

function drawFloor(g: PixelBuffer): void {
  const zNear = (WALL_Y - HORIZON) / (ROOM_H + 8 - HORIZON);
  const rows: number[] = [];
  for (let z = 1; z > zNear; z -= 0.085 * z) rows.push(z);
  rows.push(zNear - 0.05);
  for (let r = 0; r + 1 < rows.length; r++) {
    const zf = rows[r]!;
    const zn = rows[r + 1]!;
    const y0 = Math.round(floorY(zf));
    const y1 = Math.round(floorY(zn));
    const stoneW = 34;
    const off = (r % 2) * 17 + (r * 7) % 11;
    for (let X = -900 + off; X < 900; X += stoneW) {
      const w = stoneW;
      const seed = hash3(r, X, 3);
      const tone = 4.3 + ((seed % 100) / 100 - 0.5) * 1.8 + (r / rows.length) * 0.8;
      const a: [number, number] = [floorX(X, zf), y0];
      const b: [number, number] = [floorX(X + w, zf), y0];
      const c: [number, number] = [floorX(X + w, zn), y1];
      const d: [number, number] = [floorX(X, zn), y1];
      const pts = [a, b, c, d];
      g.fillPolygon(pts, (x, y) => {
        const wear = valueNoise2(x / 5, y / 2.5, seed % 97) - 0.5;
        return ramp('stone', tone + wear * 1.5 + (bayer4(x, y) - 0.5) * 0.8);
      });
      // mortar: far edge dark line, near edge lit lip
      g.line(Math.round(a[0]), y0, Math.round(b[0]), y0, S[2]!);
      g.line(Math.round(d[0]), y1 - 1, Math.round(c[0]), y1 - 1, ramp('stone', tone + 1));
      g.line(Math.round(a[0]), y0, Math.round(d[0]), y1, S[2]!);
      // cracks
      if (seed % 5 === 0) {
        const rng = prng(seed);
        let cx = (a[0] + b[0]) / 2 + rng.jitter(6);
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
  for (let y = WALL_Y; y < WALL_Y + 8; y++) {
    for (let x = 0; x < ROOM_W; x++) if ((y - WALL_Y) / 8 < bayer4(x, y) * 0.9) g.set(x, y, S[1]!);
  }
}

function drawDebris(g: PixelBuffer): void {
  const rng = prng(404);
  for (let i = 0; i < 60; i++) {
    const x = rng.int(20, 620);
    const y = rng.int(WALL_Y + 6, ROOM_H - 4);
    const k = rng.next();
    if (k < 0.35) {
      // pebble
      g.set(x, y, S[6]!);
      g.set(x + 1, y, S[3]!);
      g.set(x, y + 1, S[2]!);
    } else if (k < 0.75) {
      // a long bone lying on the floor
      const len = rng.int(4, 8);
      const dy = rng.int(-1, 1);
      g.line(x, y, x + len, y + dy, B[4]!);
      g.line(x, y + 1, x + len, y + dy + 1, B[2]!);
      g.set(x - 1, y, B[5]!);
      g.set(x + len + 1, y + dy, B[5]!);
    } else if (k > 0.93 && y > WALL_Y + 14) {
      g.blit(SKULLS[rng.int(0, 3)]!, x, y - 5, { map: dimBone(1) });
    }
  }
}

// ---- props -----------------------------------------------------------------------------------------------------

function drawBonePile(g: PixelBuffer, cx: number, baseY: number, w: number, h: number, seed: number): void {
  const rng = prng(seed);
  // mound
  for (let y = baseY - h; y <= baseY; y++) {
    for (let x = cx - w / 2; x <= cx + w / 2; x++) {
      const dx = (x - cx) / (w / 2);
      const dy = (baseY - y) / h;
      if (dx * dx + dy * dy * 1.1 > 1 + (noise3(x, y, seed) - 0.5) * 0.3) continue;
      g.set(x, y, ramp('bone', 1.5 + dy * 1.8 + (bayer4(x, y) - 0.5)));
    }
  }
  // long bones criss-crossing
  for (let i = 0; i < w * 0.7; i++) {
    const x = cx + rng.jitter(w / 2 - 3);
    const top = baseY - h * Math.sqrt(Math.max(0, 1 - ((x - cx) / (w / 2)) ** 2));
    const y = rng.range(top + 2, baseY - 1);
    const a = rng.jitter(0.8);
    const len = rng.int(5, 10);
    const x2 = x + Math.cos(a) * len;
    const y2 = y + Math.sin(a) * len * 0.5;
    g.line(Math.round(x), Math.round(y), Math.round(x2), Math.round(y2), rng.chance(0.5) ? B[5]! : B[4]!);
    g.set(Math.round(x2), Math.round(y2), B[6]!);
  }
  // skulls on top
  for (let i = 0; i < w / 6; i++) {
    const x = cx + rng.jitter(w / 2 - 6);
    const top = baseY - h * Math.sqrt(Math.max(0, 1 - ((x - cx) / (w / 2)) ** 2));
    g.blit(SKULLS[rng.int(0, 3)]!, Math.round(x) - 3, Math.round(rng.range(top - 3, baseY - 6)));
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

function candleShape(g: PixelBuffer, x: number, baseY: number, h: number, seed: number): void {
  const rng = prng(seed);
  g.fillRect(x, baseY - h, 2, h, (px, py) => (px === x ? B[6]! : py > baseY - 3 ? B[3]! : B[4]!));
  // drips
  if (rng.chance(0.7)) g.vline(x - 1, baseY - h + 2, baseY - h + 2 + rng.int(1, 4), B[5]!);
  if (rng.chance(0.5)) g.vline(x + 2, baseY - h + 1, baseY - h + 1 + rng.int(1, 3), B[4]!);
  g.set(x, baseY - h - 1, S[1]!); // wick
}

export interface CandleSpot {
  x: number;
  y: number; // flame position
}

function candleCluster(g: PixelBuffer, cx: number, baseY: number, n: number, seed: number, flames: CandleSpot[]): void {
  const rng = prng(seed);
  // melted wax puddle
  g.fillEllipse(cx - n * 2 - 2, baseY - 2, n * 4 + 5, 4, B[3]!);
  g.hline(cx - n * 2, cx + n * 2 + 1, baseY - 2, B[4]!);
  for (let i = 0; i < n; i++) {
    const x = cx - n * 2 + i * 4 + rng.int(0, 1);
    const h = rng.int(4, 11);
    candleShape(g, x, baseY - rng.int(0, 1), h, seed + i);
    flames.push({ x, y: baseY - h - 3 });
  }
}

function drawSconce(g: PixelBuffer, x: number, y: number): void {
  // wrought-iron bracket and a pitch torch
  g.line(x - 2, y + 12, x, y + 4, ST[3]!);
  g.line(x + 2, y + 12, x, y + 4, ST[2]!);
  g.fillRect(x - 3, y + 12, 7, 2, ST[3]!);
  g.set(x - 3, y + 12, ST[5]!);
  g.fillRect(x - 2, y - 1, 4, 6, (px, py) => (py < y + 2 ? R[1]! : px === x - 2 ? R[4]! : R[3]!));
  g.hline(x - 3, x + 2, y + 1, ST[2]!);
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

// ---- static background -----------------------------------------------------------------------------------------

export interface RoomStatic {
  albedo: PixelBuffer;
  /** static emissive mask (the rose window) */
  emissive: Uint8Array;
  floorDecals: PixelBuffer;
  candles: CandleSpot[];
  torches: CandleSpot[];
}

function buildStatic(): RoomStatic {
  const g = new PixelBuffer(ROOM_W, ROOM_H);
  drawFarVault(g);
  drawMidArcade(g);
  drawWallMasonry(g);
  drawBoneWall(g, 0, PILLARS[0]! - PILLAR_W / 2, 11);
  drawBoneWall(g, PILLARS[0]! + PILLAR_W / 2, PILLARS[1]! - PILLAR_W / 2, 12);
  drawBoneWall(g, PILLARS[1]! + PILLAR_W / 2, ROOM_W, 13);
  drawLedge(g);
  for (const px of PILLARS) drawPillar(g, px);
  drawFloor(g);
  drawDebris(g);

  const candles: CandleSpot[] = [];
  const torches: CandleSpot[] = PILLARS.map((px) => ({ x: px, y: LEDGE_Y + 22 }));
  for (const t of torches) drawSconce(g, t.x, t.y + 4);
  // candles on the ledge and at the pillar feet
  for (const [cx, n, s] of [
    [214, 3, 1],
    [262, 2, 2],
    [384, 2, 3],
    [430, 4, 4],
    [62, 3, 5],
    [590, 2, 6],
  ] as const) {
    candleCluster(g, cx, LEDGE_Y, n, s, candles);
  }
  candleCluster(g, PILLARS[0]! - 32, WALL_Y + 12, 5, 7, candles);
  candleCluster(g, PILLARS[1]! + 30, WALL_Y + 10, 4, 8, candles);

  drawBonePile(g, 96, WALL_Y + 14, 46, 18, 21);
  drawBonePile(g, 610, WALL_Y + 20, 40, 16, 22);
  drawCoffin(g, 538, WALL_Y + 4);

  // blood: old pools and a drag smear across the floor, splashes on the bone wall
  const decals = new PixelBuffer(ROOM_W, ROOM_H);
  decals.blit(poolDecal(5, 80, 14, 'fresh'), 352, STAGE_Y - 8);
  drawSmear(decals, [[352, STAGE_Y], [300, STAGE_Y + 6], [236, STAGE_Y + 5], [180, STAGE_Y + 12]], 3, 9, 'fresh');
  decals.blit(splatDecal(31, 6, { dir: Math.PI * 0.95 }), 214, STAGE_Y + 10);
  decals.blit(splatDecal(32, 4, { dir: 0.2 }), 470, STAGE_Y + 14);
  decals.blit(splatDecal(33, 5, { dir: Math.PI, kind: 'undead' }), 150, STAGE_Y - 14);
  decals.blit(splatDecal(34, 3, { dir: 0.4 }), 520, WALL_Y + 22);
  drawWallDrips(g, 360, 214, 41);
  drawWallDrips(g, 382, 236, 42);
  drawWallDrips(g, 58, 226, 43, 'undead');
  // the rose window is the moon's light source: leave it unlit
  const emissive = new Uint8Array(ROOM_W * ROOM_H);
  for (let y = 74 - 35; y <= 74 + 35; y++) {
    for (let x = 320 - 35; x <= 320 + 35; x++) if (Math.hypot(x + 0.5 - 320, y + 0.5 - 74) < 34) emissive[y * ROOM_W + x] = 1;
  }
  return { albedo: g, emissive, floorDecals: decals, candles, torches };
}

let staticRoom: RoomStatic | undefined;
export function roomStatic(): RoomStatic {
  return (staticRoom ??= buildStatic());
}

// ---- dynamic: flames, fog, dust, embers --------------------------------------------------------------------

function drawFlame(g: PixelBuffer, x: number, y: number, size: number, t: number, seed: number): void {
  // teardrop flame, 10 fps; size 1 = candle, 3 = torch
  const f = Math.floor(stepTime(t, 10) / 100);
  const h = Math.round(size * 3 + 2 + (noise3(f, seed, 1) < 0.5 ? 1 : 0));
  const lean = Math.round((noise3(f, seed, 2) - 0.5) * size);
  for (let i = 0; i < h; i++) {
    const k = i / h; // 0 bottom .. 1 tip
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
const FOG_TOP = WALL_Y - 34;
let fogFields: [Float32Array, Float32Array] | undefined;

/** Two tileable-in-x noise fields for the fog bands, built once and scrolled. */
function fog(): [Float32Array, Float32Array] {
  if (fogFields) return fogFields;
  const rows = ROOM_H - FOG_TOP;
  const a = new Float32Array(FOG_W * rows);
  const b = new Float32Array(FOG_W * rows);
  for (let r = 0; r < rows; r++) {
    for (let x = 0; x < FOG_W; x++) {
      // blend the wrap seam so the field tiles horizontally
      const k = x / FOG_W;
      const y = FOG_TOP + r;
      a[r * FOG_W + x] = fbm2(x / 46, y / 9, 71, 3) * (1 - k) + fbm2((x - FOG_W) / 46, y / 9, 71, 3) * k;
      b[r * FOG_W + x] = fbm2(x / 38, y / 7, 72, 2) * (1 - k) + fbm2((x - FOG_W) / 38, y / 7, 72, 2) * k;
    }
  }
  return (fogFields = [a, b]);
}

function drawFog(g: PixelBuffer, t: number): void {
  const [fa, fb] = fog();
  const d1 = Math.floor(t * 0.008);
  const d2 = Math.floor(t * 0.011);
  for (let y = FOG_TOP; y < ROOM_H; y++) {
    const band1 = Math.max(0, 1 - Math.abs(y - (WALL_Y + 2)) / 30);
    const band2 = Math.max(0, 1 - Math.abs(y - (STAGE_Y + 20)) / 22) * 0.7;
    if (band1 + band2 <= 0.01) continue;
    const row = (y - FOG_TOP) * FOG_W;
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

interface Mote {
  x: number;
  y: number;
}

function motes(t: number): Mote[] {
  const rng = prng(91);
  const out: Mote[] = [];
  for (let i = 0; i < 90; i++) {
    const x0 = rng.range(0, ROOM_W);
    const y0 = rng.range(60, ROOM_H - 20);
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

// ---- foreground ------------------------------------------------------------------------------------------------

function drawForeground(g: PixelBuffer, lm: LightMap, t: number): void {
  // near-black silhouettes with a warm rim where the scene behind them is lit
  const rim = (x: number, y: number) => {
    const [r] = lm.at(x, y);
    return r > 0.95 ? R[3]! : r > 0.55 ? R[2]! : r > 0.28 ? S[2]! : S[1]!;
  };
  // broken column, left
  for (let y = 0; y < ROOM_H; y++) {
    const edge = 30 + Math.round(Math.sin(y / 23) * 1.5) + (y > 290 ? Math.round((y - 290) * 0.35) : 0);
    for (let x = 0; x < edge; x++) {
      let c: number = INK;
      if (x === edge - 1) c = rim(x + 6, y);
      else if (x === edge - 2 && bayer4(x, y) < 0.5) c = rim(x + 6, y) === R[3]! ? R[1]! : S[1]!;
      else if (y % 18 === 0 && x < edge - 3) c = S[1]!;
      else if (x === 9 || x === 20) c = S[1]!;
      g.set(x, y, c);
    }
  }
  // rubble mounds along the bottom
  for (let x = 0; x < ROOM_W; x++) {
    const hL = Math.max(0, 24 - x * 0.12) + fbm2(x / 9, 0, 61) * 10 - 4;
    const hR = Math.max(0, (x - 530) * 0.2) + fbm2(x / 8, 3, 62) * 9 - 4;
    const h = Math.max(hL, hR, 0);
    for (let y = ROOM_H - Math.round(h); y < ROOM_H; y++) {
      g.set(x, y, y === ROOM_H - Math.round(h) ? rim(x, y - 8) : INK);
    }
  }
  const sil = (sx: number, sy: number) =>
    g.blit(SKULL_BIG, sx, sy, { map: (c, x, y) => (rampIndex(c)! > 5 ? rim(x, y - 10) : INK) });
  sil(44, ROOM_H - 17);
  sil(600, ROOM_H - 21);
  // hanging chains in front of the lit bone walls, one with a hook and a bundle of bones
  for (const [cx, len, ph, hook] of [
    [98, 232, 0, true],
    [113, 168, 1.1, false],
    [552, 214, 2.2, true],
    [568, 150, 0.6, false],
  ] as const) {
    const sway = osc(stepTime(t, 8), 4300, 2, ph);
    for (let y = 0; y < len; y++) {
      const x = Math.round(cx + (sway * y) / len);
      const link = Math.floor(y / 3) % 2;
      if (link) {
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
      // a bundle of bones tied to the chain's end
      for (let k = 0; k < 4; k++) g.line(hx - 4 + k * 2, len - 1 + (k % 2), hx - 2 + k * 2, len + 9 + (k % 2), INK);
      g.set(hx - 3, len + 1, rim(hx - 6, len));
      g.set(hx + 1, len + 2, rim(hx - 6, len));
    }
  }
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

// ---- the frame -----------------------------------------------------------------------------------------------

export interface RoomOptions {
  /** draw without the light map (albedo only) */
  unlit?: boolean;
  /** draw the light map instead of the scene (debug) */
  lightOnly?: boolean;
}

const CYCLE = 2400;
const CYCLE_OFFSET = 540;
const HERO_X = 262;
const SKEL_A_X = 352;
const SKEL_B_X = 446;

let lightMap: LightMap | undefined;

/** Lights that never change: baked once into the light map's base. */
const STATIC_LIGHTS: Light[] = [
  // moonlight through the rose window and its pool under the arch
  { x: 320, y: 70, radius: 250, color: LIGHT.moon, squash: 1.3, intensity: 0.6 },
  { x: 330, y: 240, radius: 120, color: LIGHT.moon, squash: 0.5, intensity: 0.3 },
  // stage fill: the fight must always read (ART_DIRECTION.md "Lighting")
  { x: 340, y: STAGE_Y - 26, radius: 230, color: [0.62, 0.52, 0.5], squash: 0.42, intensity: 0.75, falloff: 1.1 },
];

export function renderOssuary(tMs: number, opts: RoomOptions = {}): PixelBuffer {
  const room = roomStatic();
  const g = room.albedo.clone();
  const t = tMs;
  // t = 0 lands just after the blow (the most representative frame for stills and art:check)
  const ct = (((t + CYCLE_OFFSET) % CYCLE) + CYCLE) % CYCLE;

  // persistent decals (+ droplets that landed this cycle)
  const decals = room.floorDecals.clone();

  // ---- actors (back to front) ----
  // second skeleton, rank 2, idling with its eyes on the hunter
  const skelB = renderSkeleton('idle', t + 300);
  // the hunter's chop decapitates the first skeleton at the clip's impact mark
  const impactT = (HERO_ATTACK.marks?.impact ?? 0.42) * HERO_ATTACK.duration;
  const heroBuf = ct < 1000 ? renderHero('attack', ct) : renderHero('idle', t);
  const headless = ct >= impactT;
  const skelA = renderSkeleton(headless ? 'decapitated' : ct > impactT - 120 ? 'hit' : 'idle', headless ? ct - impactT : ct);

  // shadows under the actors (dithered ellipses)
  const shadow = (cx: number, w: number) => {
    for (let y = -3; y <= 3; y++) {
      for (let x = -w; x <= w; x++) {
        const d = (x / w) ** 2 + (y / 3) ** 2;
        if (d < 1 && 1 - d > bayer4(cx + x, STAGE_Y + y) * 0.8) g.set(cx + x, STAGE_Y + y, S[0]!);
      }
    }
  };

  // blood under the actors
  g.blit(decals, 0, 0);
  shadow(HERO_X + 2, 16);
  shadow(SKEL_A_X, 13);
  shadow(SKEL_B_X, 13);

  const emissive = room.emissive.slice();
  const EYES = [T[7]!];
  const GLOW = [G[6]!, G[7]!];
  blitEmissive(g, emissive, skelB, SKEL_B_X - SKELETON_SIZE.origin[0], STAGE_Y - 4 - SKELETON_SIZE.origin[1], EYES);

  // gore burst from the neck + the skull flying off
  // the neck at the moment of the blow: burst origin and the skull's launch point
  const neck = skeletonJoint('hit', 60, 'neck', SKEL_A_X, STAGE_Y);
  const headJ = skeletonJoint('hit', 60, 'head', SKEL_A_X, STAGE_Y);
  const burst: BurstOptions = {
    x: neck[0],
    y: neck[1],
    floorY: STAGE_Y + 2,
    dir: -Math.PI / 2 + 0.55,
    spread: 0.75,
    speed: 0.25,
    count: 72,
    chips: 14,
    kind: 'undead',
    seed: 7,
  };
  const gibT = ct - impactT;
  blitEmissive(g, emissive, skelA, SKEL_A_X - SKELETON_SIZE.origin[0], STAGE_Y - SKELETON_SIZE.origin[1], EYES);
  if (headless) {
    drawBurst(g, burst, gibT, g);
    // skull: ballistic arc, spin, bounce, roll to rest
    const head = skullGib();
    const fly = Math.min(gibT, 900);
    let sx = headJ[0] + fly * 0.05;
    let sy = headJ[1] - 4 - fly * 0.2 + 0.00042 * 0.5 * fly * fly * 1.1;
    const restY = STAGE_Y + 3;
    let spin = fly * 0.012;
    if (sy > restY - 4) {
      sy = restY - 4;
      const roll = Math.min(gibT - 900, 500);
      if (gibT > 900) {
        sx += Math.max(0, roll) * 0.02;
        spin = 900 * 0.012 + Math.max(0, roll) * 0.006;
      }
    }
    const stepped = Math.round(spin / (Math.PI / 4)) * (Math.PI / 4);
    g.blitRotated(head.buf, head.pivot[0], head.pivot[1], Math.round(sx), Math.round(sy), stepped);
  }

  blitEmissive(g, emissive, heroBuf, HERO_X - HERO_SIZE.origin[0], STAGE_Y - HERO_SIZE.origin[1], GLOW);

  // banners and the cage in the arch (midground, in front of the far vault)
  drawBanner(g, 194, 58, 70, 16, t, 0.3);
  drawBanner(g, 430, 58, 70, 16, t, 1.9);
  drawCage(g, 262, 40, t);

  // fog is lit like everything else
  drawFog(g, t);

  if (opts.unlit) return g;

  // ---- lights ----
  const lights: Light[] = [];
  for (const [i, tc] of room.torches.entries()) {
    lights.push({ x: tc.x, y: tc.y - 2, radius: 175, color: LIGHT.torch, flicker: 0.16, seed: 10 + i, intensity: 1.0, falloff: 1.8 });
    lights.push({ x: tc.x, y: STAGE_Y, radius: 140, color: LIGHT.torch, flicker: 0.16, seed: 10 + i, squash: 0.4, intensity: 0.5 });
  }
  room.candles.forEach((c, i) => lights.push({ x: c.x, y: c.y, radius: 30, color: LIGHT.candle, flicker: 0.25, seed: 30 + i, intensity: 0.5 }));
  const lantern = heroLanternPos(ct < 1000 ? 'attack' : 'idle', ct < 1000 ? ct : t);
  lights.push({ x: lantern[0], y: lantern[1], radius: 92, color: LIGHT.lantern, flicker: 0.08, seed: 3, intensity: 0.9 });

  // impact flash where the cleaver bites
  if (ct >= impactT && ct < impactT + 160) {
    lights.push({ x: SKEL_A_X - 6, y: STAGE_Y - 56, radius: 70, color: LIGHT.muzzle, intensity: 1 - (ct - impactT) / 160 });
  }


  const lm = (lightMap ??= new LightMap(ROOM_W, ROOM_H, { ambient: [0.11, 0.1, 0.17], steps: 7, edge: 0.3, vignette: 0.55 }).setStatic(STATIC_LIGHTS));
  lm.render(lights, t);
  if (opts.lightOnly) return lm.debugInto(new PixelBuffer(ROOM_W, ROOM_H));
  lm.apply(g, emissive);

  // ---- emissive ----
  // moon shaft through the rose window: dithered teal light falling to the floor
  drawShaft(g, t);
  for (const [i, tc] of room.torches.entries()) {
    halo(g, tc.x, tc.y - 4, 9);
    drawFlame(g, tc.x, tc.y - 1, 3, t, i);
    drawEmbers(g, tc.x, tc.y - 8, t, i);
  }
  room.candles.forEach((c, i) => drawFlame(g, c.x, c.y + 1, 1, t, 20 + i));
  halo(g, lantern[0], lantern[1], 5);
  // dust motes visible only inside light
  for (const m of motes(t)) {
    const [r, gg, b] = lm.at(m.x, m.y);
    const l = (r + gg + b) / 3;
    if (l < 0.45) continue;
    g.set(Math.round(m.x), Math.round(m.y), l > 0.8 ? B[6]! : r > b ? G[3]! : T[4]!);
  }

  drawForeground(g, lm, t);
  quantize(g);
  return g;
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

function drawShaft(g: PixelBuffer, t: number): void {
  // a slanted band from the rose window to the floor, stippled lighter (volumetric light)
  const x0 = 312;
  const y0 = 92;
  const slope = 0.42;
  for (let y = y0; y < STAGE_Y + 8; y++) {
    const cx = x0 + (y - y0) * slope;
    const half = 12 + (y - y0) * 0.16;
    for (let x = Math.floor(cx - half); x <= cx + half; x++) {
      const k = 1 - Math.abs(x - cx) / half;
      const fall = Math.min(1, (y - y0) / 30) * (1 - (y - y0) / (STAGE_Y + 8 - y0)) ;
      const flick = 0.85 + 0.15 * smoothNoise(t / 700 + x / 30, 4);
      const a = k * fall * 0.42 * flick;
      if (a <= bayer8(x, y)) continue;
      const c = g.get(x, y);
      const lum = (c & 255) + ((c >>> 8) & 255) + ((c >>> 16) & 255);
      g.set(x, y, lum < 120 ? T[2]! : lum < 260 ? T[3]! : T[5]!);
    }
  }
}

let skullGibCache: { buf: PixelBuffer; pivot: [number, number] } | undefined;
function skullGib(): { buf: PixelBuffer; pivot: [number, number] } {
  return (skullGibCache ??= (() => {
    const gib = renderSkeletonGib('neck');
    // flip to face left like the body
    const flipped = new PixelBuffer(gib.buf.w, gib.buf.h).blit(gib.buf, 0, 0, { flipX: true });
    const b = flipped.bounds();
    const piv: [number, number] = b ? [Math.round(b.x + b.w / 2), Math.round(b.y + b.h / 2)] : gib.pivot;
    return { buf: flipped, pivot: piv };
  })());
}

function heroLanternPos(anim: 'idle' | 'attack', t: number): [number, number] {
  const pose = anim === 'idle' ? heroIdlePose(t) : sampleClip(HERO_ATTACK, t);
  const xf = solve(HERO_SKELETON, pose, HERO_X, STAGE_Y);
  const b = xf.lantern!;
  return [Math.round(b.x0 + (b.x1 - b.x0) * 0.6), Math.round(b.y0 + (b.y1 - b.y0) * 0.6) + 2];
}

export { HERO_RIG, SKELETON_RIG };
