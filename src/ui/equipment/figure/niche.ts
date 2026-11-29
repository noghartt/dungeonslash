/**
 * The niche the doll stands in (DOM-free, master palette): a lancet arch cut into ashlar, a moulded frame with an
 * iron band and rivets at the springing, trefoil tracery at the apex, a stone plinth with two candles whose light
 * climbs the wall in stepped, Bayer-dithered bands (warm near, cold indigo far), and a contact shadow for the feet.
 */
import { PixelBuffer } from '../../../render/pixel/buffer';
import { bayer4 } from '../../../render/pixel/dither';
import { noise3 } from '../../../render/pixel/prng';
import { outline } from '../../../render/pixel/post';
import { BN, GO, NI, RU, S, ST, VI } from './paint';
import { FIG_H, FIG_W, FLOOR_Y } from './hero';

const W = FIG_W;
const H = FIG_H;
const SPRING = 78;
const R_OUT = 80;
const D_OUT = R_OUT - W / 2;
const FRAME = 5;
export const CANDLES: readonly (readonly [number, number])[] = [
  [8, FLOOR_Y + 2],
  [W - 9, FLOOR_Y + 2],
];

function insideArch(x: number, y: number, inset: number): boolean {
  if (x < inset || x >= W - inset) return false;
  if (y >= SPRING) return y >= inset;
  const r = R_OUT - inset;
  const px = x + 0.5;
  const py = y + 0.5;
  return Math.hypot(px - (W / 2 + D_OUT), py - SPRING) <= r && Math.hypot(px - (W / 2 - D_OUT), py - SPRING) <= r;
}

/** 0..1 candle light at a pixel (stepped into bands by the caller). */
function candleLight(x: number, y: number): number {
  let l = 0;
  for (const [cx, cy] of CANDLES) {
    const d = Math.hypot((x - cx) * 0.9, (y - (cy - 8)) * 1.1);
    l = Math.max(l, 1 - d / 90);
  }
  return Math.max(0, l);
}

/** Wall colour lists per light band, darkest first: cold indigo in the dark, rust-warm near the flames. */
const WALL_BANDS: readonly (readonly [number, number, number])[] = [
  // [mortar, block, lit edge]
  [S[0]!, S[1]!, S[2]!],
  [S[0]!, VI[0]!, S[3]!],
  [S[1]!, S[2]!, S[4]!],
  [S[1]!, RU[1]!, RU[3]!],
  [RU[0]!, RU[2]!, RU[4]!],
  [RU[1]!, RU[3]!, RU[5]!],
];

function band(x: number, y: number, boost = 0): number {
  const l = candleLight(x, y) * (WALL_BANDS.length - 1) + boost;
  const base = Math.floor(l);
  const frac = l - base;
  // dither only at the band edges, between adjacent bands
  const b = frac > 0.75 && bayer4(x, y) < (frac - 0.75) * 4 ? base + 1 : base;
  return Math.max(0, Math.min(WALL_BANDS.length - 1, b));
}

export function paintNiche(): PixelBuffer {
  const g = new PixelBuffer(W, H);
  // recessed back wall: small ashlar in running bond
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!insideArch(x, y, 0)) continue;
      const row = Math.floor(y / 9);
      const off = row % 2 ? 7 : 0;
      const bx = (x + off) % 14;
      const by = y % 9;
      const k = band(x, y, -0.6);
      const [mortar, block, edge] = WALL_BANDS[k]!;
      let c = block;
      if (by === 8 || bx === 13) c = mortar;
      else if (by === 0) c = edge;
      else if (noise3(x >> 1, y >> 1, row * 31 + Math.floor((x + off) / 14)) < 0.08) c = mortar; // chips
      g.set(x, y, c);
    }
  // the moulded frame of the arch (outer roll lit, inner hollow dark)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!insideArch(x, y, 0) || insideArch(x, y, FRAME)) continue;
      const depth = insideArch(x, y, 1) ? (insideArch(x, y, 2) ? (insideArch(x, y, 3) ? (insideArch(x, y, 4) ? 4 : 3) : 2) : 1) : 0;
      const k = band(x, y, 0.4);
      const roll = [S[2]!, S[4]!, S[5]!, S[3]!, S[1]!][depth]!;
      const warm = k >= 4 ? [RU[1]!, RU[4]!, RU[5]!, RU[2]!, S[1]!][depth]! : roll;
      g.set(x, y, warm);
    }
  // trefoil tracery under the apex
  const ax = W / 2;
  const ay = 22;
  for (const [cx, cy, r] of [
    [ax, ay - 5, 4.5],
    [ax - 5, ay + 2, 4.5],
    [ax + 5, ay + 2, 4.5],
  ] as const) {
    for (let a = 0; a < 64; a++) {
      const t = (a / 64) * Math.PI * 2;
      const x = Math.round(cx + Math.cos(t) * r);
      const y = Math.round(cy + Math.sin(t) * r);
      if (insideArch(x, y, FRAME)) g.set(x, y, Math.sin(t) < 0 ? S[5]! : S[3]!);
    }
  }
  for (let y = ay + 7; y < ay + 30; y++) g.set(ax, y, y % 2 ? S[3]! : S[4]!);
  // iron bands with rivets at the springing
  for (const x0 of [0, W - FRAME]) {
    for (let y = SPRING - 3; y <= SPRING + 3; y++)
      for (let x = x0; x < x0 + FRAME; x++) g.set(x, y, y === SPRING - 3 ? ST[5]! : y === SPRING + 3 ? ST[1]! : ST[3]!);
    for (const y of [SPRING - 1, SPRING + 1]) {
      g.set(x0 + 2, y, ST[7]!);
      g.set(x0 + 2, y + 1, ST[1]!);
    }
  }
  // plinth: a step with a lit top edge
  for (let y = FLOOR_Y; y < H; y++)
    for (let x = 0; x < W; x++) {
      const k = band(x, y, 0.8);
      const top = y === FLOOR_Y;
      g.set(x, y, top ? WALL_BANDS[k]![2] : y === FLOOR_Y + 1 ? WALL_BANDS[k]![1] : x % 17 === 0 ? WALL_BANDS[k]![0] : WALL_BANDS[Math.max(0, k - 1)]![1]);
    }
  // the contact shadow where the hero stands
  for (let y = FLOOR_Y - 3; y <= FLOOR_Y + 3; y++)
    for (let x = 26; x <= 82; x++) {
      const nx = (x - 55) / 28;
      const ny = (y - FLOOR_Y - 0.5) / 3.4;
      const d = nx * nx + ny * ny;
      if (d > 1) continue;
      // darkest at the contact, a dithered fade at the rim
      if (d > 0.7 && bayer4(x, y) < (d - 0.7) / 0.3) continue;
      g.set(x, y, d < 0.35 ? NI[0]! : NI[1]!);
    }
  // candles: wax stub, drips, wick, flame with a stepped glow
  for (const [cx, cy] of CANDLES) {
    for (let y = cy - 12; y < cy; y++)
      for (let x = cx - 2; x <= cx + 2; x++) g.set(x, y, x === cx - 2 ? BN[3]! : x === cx + 2 ? BN[4]! : y < cy - 10 ? BN[7]! : BN[5]!);
    g.set(cx - 3, cy - 1, BN[5]!);
    g.set(cx + 3, cy - 1, BN[4]!);
    g.set(cx + 3, cy - 2, BN[5]!);
    g.set(cx - 2, cy - 8, BN[6]!);
    g.set(cx, cy - 13, S[0]!);
    const flame: [number, number, number][] = [
      [0, -14, GO[7]!],
      [0, -15, GO[7]!],
      [0, -16, GO[6]!],
      [-1, -15, GO[5]!],
      [1, -15, GO[5]!],
      [0, -17, GO[5]!],
      [0, -18, GO[4]!],
      [-1, -14, GO[4]!],
      [1, -14, GO[4]!],
    ];
    for (const [dx, dy, c] of flame) g.set(cx + dx, cy + dy, c);
  }
  return outline(g, { color: S[0]!, where: () => true });
}
