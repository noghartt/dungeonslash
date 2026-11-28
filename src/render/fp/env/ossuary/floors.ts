// Ossuary floor and ceiling textures (64 × 64, tileable both ways): worn cracked flagstones with bone grit, the same
// with an iron drain, a ribbed barrel vault with soot, and a coffered vault with skull rosettes set in it.

import type { PixelBuffer } from '../../../pixel/buffer';
import { bayer4 } from '../../../pixel/dither';
import { ramp } from '../../../pixel/palette';
import { hash3, noise3, prng } from '../../../pixel/prng';
import { TEX } from '../../types';
import { SKULLS_11, SKULLS_8 } from '../skull';
import { B, BL, R, S, ST, crackIn, mod, rd, regionMap, renderRegions, texBuf, tfbm, tnoise, wblit, wget, wset } from '../tex';

interface FlagRow {
  y: number;
  widths: number[];
  off: number;
}

const FLAGS: FlagRow[] = [
  { y: 0, off: 0, widths: [26, 38] },
  { y: 22, off: 13, widths: [34, 30] },
  { y: 42, off: 6, widths: [20, 24, 20] },
];

/** Region id of the flag under texel (x, y): rows and joints waver by a texel or two (hand-laid stone). */
function flagId(x: number, y: number, seed: number): number {
  const yy = mod(y + Math.round((tnoise(x, 0, 10, seed + 1) - 0.5) * 3), TEX);
  let r = 0;
  while (r + 1 < FLAGS.length && yy >= FLAGS[r + 1]!.y) r++;
  const row = FLAGS[r]!;
  const xx = mod(x - row.off + Math.round((tnoise(0, y, 8, seed + 2 + r) - 0.5) * 3), TEX);
  let c = 0;
  let acc = row.widths[0]!;
  while (xx >= acc && c + 1 < row.widths.length) acc += row.widths[++c]!;
  return r * 8 + c;
}

/** Lay the worn flagstones (wavering joints stone[2], flags stone[5..7]); returns the region map. */
function layFlags(g: PixelBuffer, seed: number): Int32Array {
  const m = regionMap(TEX, TEX, (x, y) => flagId(x, y, seed));
  // distance of each texel to its flag's edge (for the foot-worn hollow: the middle is smoother and a hair lighter)
  const edge = new Float32Array(TEX * TEX).fill(99);
  for (let y = 0; y < TEX; y++) for (let x = 0; x < TEX; x++) {
    const id = m[y * TEX + x]!;
    let d = 99;
    for (let r = 1; r < 9 && d === 99; r++) {
      for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, -r], [r, -r], [-r, r]] as const) {
        if (m[mod(y + dy, TEX) * TEX + mod(x + dx, TEX)] !== id) {
          d = r;
          break;
        }
      }
    }
    edge[y * TEX + x] = d;
  }
  renderRegions(g, m, {
    tone: (id) => ({ ramp: 'stone', base: 5.9 + (noise3(id, seed, 3) - 0.5) * 1.9 }),
    joint: (x, y) => (noise3(x, y, seed) < 0.18 ? S[3]! : S[2]!),
    wear: 0.4,
    grain: 7,
    seed,
    extra: (id, x, y) => {
      // pitting: little dark pocks with a lit lower lip
      const p = noise3(x, y, seed + id * 3);
      if (p < 0.02) return -1;
      if (noise3(x, y - 1, seed + id * 3) < 0.02) return 0.8;
      // broad worn patches (feet, dragged coffins): large-scale, a hair lighter, inside the flags only
      const e = edge[y * TEX + x]!;
      return e > 2 ? (tfbm(x, y, 22, seed + 7, 2) - 0.45) * 0.9 : 0;
    },
  });
  // cracks across some flags, staying inside their flag
  const seen = new Set<number>();
  for (let y = 4; y < TEX; y += 9) for (let x = 3; x < TEX; x += 11) {
    const id = m[y * TEX + x]!;
    if (seen.has(id) || edge[y * TEX + x]! < 5) continue;
    seen.add(id);
    if (noise3(id, seed, 8) > 0.5) continue;
    const inside = (px: number, py: number) => m[py * TEX + px] === id && edge[py * TEX + px]! > 1;
    const a = noise3(id, seed, 9) * Math.PI * 2;
    crackIn(g, x, y, 15, a, hash3(seed, id, 1), S[3]!, S[8]!, inside);
    crackIn(g, x, y, 9, a + Math.PI, hash3(seed, id, 2), S[3]!, S[8]!, inside);
  }
  return m;
}

/** Bone grit: chips, teeth and finger bones lodged in the joints (clustered) and a few shards on the stones. */
function boneGrit(g: PixelBuffer, seed: number, clusters: number): void {
  const rng = prng(seed);
  for (let i = 0; i < clusters; i++) {
    // find a joint texel, then sprinkle a little cluster along it
    let x = rng.int(0, TEX - 1);
    let y = rng.int(0, TEX - 1);
    for (let k = 0; k < 30; k++) {
      const c = wget(g, x, y);
      if (c === S[2]! || c === S[3]!) break;
      x = rng.int(0, TEX - 1);
      y = rng.int(0, TEX - 1);
    }
    const n = rng.int(2, 5);
    for (let k = 0; k < n; k++) {
      const px = x + rng.int(-2, 2);
      const py = y + rng.int(-1, 1);
      const c = wget(g, px, py);
      if (c !== S[2]! && c !== S[3]! && rng.chance(0.7)) continue;
      wset(g, px, py, rng.pick([B[3]!, B[4]!, B[4]!, B[5]!, B[2]!]));
    }
  }
  for (let i = 0; i < 4; i++) {
    // little bone shards lying across the stones: lit top, shadow under
    const x = rng.int(0, TEX - 1);
    const y = rng.int(0, TEX - 1);
    const len = rng.int(2, 4);
    for (let k = 0; k < len; k++) {
      wset(g, x + k, y, k === 0 ? B[6]! : B[4]!);
      wset(g, x + k, y + 1, S[3]!);
    }
  }
  // a tooth
  const tx = rng.int(0, TEX - 1);
  const ty = rng.int(0, TEX - 1);
  wset(g, tx, ty, B[6]!);
  wset(g, tx, ty + 1, B[4]!);
  wset(g, tx + 1, ty + 1, S[3]!);
}

export function flagstone(seed = 1101): PixelBuffer {
  const g = texBuf();
  layFlags(g, seed);
  boneGrit(g, seed + 1, 16);
  return g;
}

/** Flagstones with a round iron drain in a dished slab; old blood dried in a ring and in rivulets running into it. */
export function flagstoneDrain(seed = 1111): PixelBuffer {
  const g = texBuf();
  layFlags(g, seed);
  const cx = 32;
  const cy = 32;
  // the dished drain slab
  for (let y = 18; y < 47; y++) for (let x = 18; x < 47; x++) {
    if (x === 18 || y === 18) {
      g.set(x, y, S[2]!);
      continue;
    }
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / 14;
    // dish: the far (lower-right) slope faces the light, the near one is shadowed
    const slope = (x - cx + (y - cy)) / 28;
    let v = 6 + slope * Math.max(0, 1 - d) * 1.6 + (tnoise(x, y, 5, seed + 3) - 0.5) * 0.6;
    if (x === 19 || y === 19) v += 1.2;
    if (x === 46 || y === 46) v -= 1.2;
    g.set(x, y, rd('stone', v, x, y, 0.5));
  }
  // rivulets of old blood meandering down the dish into the grate
  for (let k = 0; k < 5; k++) {
    const a0 = (k / 5) * Math.PI * 2 + 0.4 + noise3(k, seed, 1);
    let r = 13 + noise3(k, seed, 2) * 3;
    let a = a0;
    let px = Math.round(cx + Math.cos(a) * r);
    let py = Math.round(cy + Math.sin(a) * r);
    while (r > 9) {
      r -= 0.5;
      a += (noise3(Math.floor(r * 2), k, seed) - 0.5) * 0.12;
      const nx = Math.round(cx + Math.cos(a) * r);
      const ny = Math.round(cy + Math.sin(a) * r);
      if (nx !== px && ny !== py) g.set(nx, py, BL[1]!);
      px = nx;
      py = ny;
      g.set(px, py, r < 11 ? BL[2]! : BL[1]!);
    }
  }
  // the crust ring around the grate, thinning out with an ordered dither
  for (let y = cy - 13; y <= cy + 13; y++) for (let x = cx - 13; x <= cx + 13; x++) {
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
    if (d < 9 || d > 13) continue;
    const k = (13 - d) / 4;
    if (k * 0.9 > bayer4(x, y) + (tnoise(x, y, 3, seed + 6) - 0.5) * 0.4) g.set(x, y, d < 10.5 ? BL[2]! : BL[1]!);
  }
  // the grate: iron ring, radial slots, a centre boss, rust
  for (let y = cy - 10; y <= cy + 10; y++) for (let x = cx - 10; x <= cx + 10; x++) {
    const dx = x + 0.5 - cx;
    const dy = y + 0.5 - cy;
    const d = Math.hypot(dx, dy);
    if (d > 9) continue;
    const a = Math.atan2(dy, dx);
    const lit = -(dx + dy) / Math.max(1, d);
    let c: number;
    if (d > 8) c = lit > 0.2 ? ST[6]! : lit < -0.4 ? ST[2]! : ST[4]!;
    else if (d > 7) c = lit > 0.2 ? ST[4]! : ST[3]!;
    else if (d < 2.2) c = d < 1.2 ? ST[6]! : ST[3]!;
    else {
      const slot = Math.abs(((a / (Math.PI / 6)) % 1 + 1) % 1 - 0.5) < 0.24;
      c = slot ? (d < 4.5 ? S[0]! : S[1]!) : lit > 0.2 ? ST[5]! : ST[3]!;
    }
    if (c !== S[0]! && c !== S[1]! && tnoise(x, y, 3, seed + 8) > 0.7) c = R[3]!;
    g.set(x, y, c);
  }
  boneGrit(g, seed + 1, 12);
  return g;
}

// ---- ceilings --------------------------------------------------------------------------------------------------

/**
 * Barrel vault seen from below: brick courses running along the vault (v axis), a projecting transverse rib of big
 * voussoirs across every cell (rows 0..7) casting a soft shadow, soot smeared along the vault, calcite drips, an old
 * cobweb in the rib's corner.
 */
export function barrelVault(seed = 1201): PixelBuffer {
  const g = texBuf();
  // courses: bricks 8 wide × 14 long, running bond along v, joints wavering a texel
  const m = regionMap(TEX, TEX, (x, y) => {
    const c = Math.floor(x / 8);
    const off = c % 2 ? 7 : 0;
    const yy = mod(y - 8 - off + (hash3(seed, c, Math.floor(mod(y - 8 - off, TEX) / 14)) % 2), TEX);
    return c * 16 + Math.floor(yy / 14);
  });
  renderRegions(g, m, {
    tone: (id) => ({ ramp: 'stone', base: 5.6 + (noise3(id, seed, 1) - 0.5) * 1.1 }),
    joint: (x, y) => (noise3(x, y, seed) < 0.15 ? S[3]! : S[2]!),
    wear: 0.4,
    grain: 5,
    seed,
  }, 0, 8, TEX, TEX - 8);
  // transverse rib (rows 0..7): big voussoirs, a lit leading edge, its shadow on the vault beside it
  for (let x = 0; x < TEX; x++) {
    const block = Math.floor(x / 11);
    for (let y = 0; y < 8; y++) {
      const joint = x % 11 === 0 && y > 0 && y < 7;
      let v = 6.6 + (noise3(block, seed, 3) - 0.5) * 0.8 + (tnoise(x, y, 4, seed + 1) - 0.5) * 0.5;
      if (y === 0) v = 8.2;
      else if (y === 1) v += 0.8;
      else if (y === 6) v -= 0.8;
      else if (y === 7) v = 3;
      g.set(x, y, joint ? S[3]! : rd('stone', v, x, y, 0.4));
    }
    // the rib's shadow on the courses next to it
    for (let y = 8; y < 11; y++) {
      const c = g.get(x, y);
      const i = S.indexOf(c);
      if (i > 3 && (y < 10 || bayer4(x, y) < 0.5)) g.set(x, y, ramp('stone', i - 1));
    }
  }
  // soot: torch smoke smeared along the vault (stretched along v), a material at most ~2 steps down, never black
  for (let y = 0; y < TEX; y++) for (let x = 0; x < TEX; x++) {
    const s = tnoise(x, y, 4, seed + 4) * 0.35 + tfbm(x, y, 32, seed + 5, 2) * 0.65 + (Math.abs(x - 32) < 14 ? 0.08 : 0);
    if (s < 0.58) continue;
    const c = g.get(x, y);
    const i = S.indexOf(c);
    if (i < 0) continue;
    const drop = s > 0.7 ? 2 : s > 0.64 ? 1.5 : 1;
    g.set(x, y, ramp('stone', Math.round(Math.max(3, i - drop + (bayer4(x, y) - 0.5) * 0.9))));
  }
  // calcite drips: little white nubs hanging from the joints
  const rng = prng(seed + 9);
  for (let i = 0; i < 9; i++) {
    const x = rng.int(0, TEX - 1);
    const y = rng.int(12, TEX - 2);
    if (g.get(x, y) !== S[2]! && g.get(x, y) !== S[3]!) continue;
    g.set(x, y, S[10]!);
    g.set(x, y + 1, S[8]!);
    if (rng.chance(0.5)) g.set(x + 1, y, S[9]!);
  }
  // an iron ring set in a boss in the crown of the vault (for a lamp chain), rust bleeding from it
  const rx = 32;
  const ry = 38;
  for (let y = ry - 4; y <= ry + 4; y++) for (let x = rx - 4; x <= rx + 4; x++) {
    const d = Math.hypot(x + 0.5 - rx - 0.5, y + 0.5 - ry - 0.5);
    if (d < 2) g.set(x, y, x + y < rx + ry ? ST[5]! : ST[2]!);
    else if (d < 2.8) g.set(x, y, S[2]!);
    else if (d < 4 && d >= 3) g.set(x, y, (x - rx) + (y - ry) < 0 ? ST[6]! : ST[3]!);
  }
  for (let q = 0; q < 6; q++) if (noise3(q, seed, 4) < 0.7) g.set(rx + 1, ry + 5 + q, q < 3 ? R[3]! : R[2]!);
  return g;
}

/**
 * Coffered vault with bones set in the plaster, seen from below: stone ribs frame every cell (half a rib on each
 * edge, so tiled cells share full ribs); in each coffer a rosette of long bones radiates from a skull, small skulls
 * in the corners, crossed finger bones between.
 */
export function ceilingBones(seed = 1301): PixelBuffer {
  const g = texBuf();
  // plaster with a few packed fragments
  g.fillRect(0, 0, TEX, TEX, (x, y) => {
    const n = noise3(x, y, seed);
    if (n < 0.03) return B[2]!;
    return rd('stone', 4.8 + (tnoise(x, y, 8, seed + 1) - 0.5) * 0.7, x, y, 0.5);
  });
  // ribs on the cell edges (3 texels on each side): lit on the side facing the upper left
  for (let y = 0; y < TEX; y++) for (let x = 0; x < TEX; x++) {
    const ex = Math.min(x, TEX - 1 - x);
    const ey = Math.min(y, TEX - 1 - y);
    if (ex >= 3 && ey >= 3) continue;
    // across the shared 6-texel rib (p 0..5 from the far cell's edge): lit flank, crest, shadowed flank
    const prof = [6.4, 7.6, 7, 5.6, 4.8, 3.6];
    const p = (q: number) => (q >= TEX - 3 ? q - (TEX - 3) : 3 + q);
    let v: number;
    if (ey < 3 && (ex >= 3 || ey <= ex)) v = prof[p(y)]!;
    else v = prof[p(x)]!;
    g.set(x, y, rd('stone', v + (tnoise(x, y, 4, seed + 2) - 0.5) * 0.4, x, y, 0.3));
  }
  // an iron boss at the rib crossing (the tile corner), shared by four cells
  for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) {
    const d = Math.hypot(x, y);
    if (d > 3.2) continue;
    wset(g, x, y, d < 1.3 ? ST[2]! : x + y < -1 ? ST[6]! : x + y > 1 ? ST[2]! : ST[4]!);
  }
  const cx = 32;
  const cy = 32;
  // radiating long bones: twelve spokes from radius 8 to 21, alternating femurs and slimmer bones
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2 + Math.PI / 12;
    const big = k % 2 === 0;
    const r0 = 8;
    const r1 = big ? 21 : 18;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // light: bones whose upper-left side faces the light get the lit edge on that side
    for (let r = r0; r <= r1; r += 0.5) {
      const x = cx + ca * r;
      const y = cy + sa * r;
      const t = big ? 4 : 3;
      wset(g, x, y, ramp('bone', t));
      if (big) {
        wset(g, x - sa, y + ca, ramp('bone', -sa + ca > 0 ? t - 1 : t + 1));
        wset(g, x + sa, y - ca, ramp('bone', -sa + ca > 0 ? t + 1 : t - 1));
      }
    }
    // knuckled outer end
    const ex = Math.round(cx + ca * r1);
    const ey = Math.round(cy + sa * r1);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      if (Math.abs(i) + Math.abs(j) > (big ? 2 : 1)) continue;
      wset(g, ex + i, ey + j, ramp('bone', 4 + (i + j < 0 ? 1 : i + j > 0 ? -1 : 0)));
    }
  }
  // the central skull on a ring of vertebrae
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const x = Math.round(cx + Math.cos(a) * 7.5);
    const y = Math.round(cy + Math.sin(a) * 7.5);
    wset(g, x, y, ramp('bone', Math.cos(a) + Math.sin(a) < 0 ? 5 : 3));
  }
  wblit(g, SKULLS_11[0]!, cx - 5, cy - 5);
  // small skulls in the coffer's corners and crossed finger bones between the spokes' ends
  for (const [sx, sy] of [[6, 6], [50, 6], [6, 50], [50, 50]] as const) wblit(g, SKULLS_8[(sx + sy) % 2]!, sx, sy, (c) => {
    const i = B.indexOf(c);
    return i >= 0 ? ramp('bone', i - 1) : c;
  });
  for (const [bx, by] of [[32, 6], [32, 56], [6, 32], [56, 32]] as const) {
    for (let k = -2; k <= 2; k++) {
      wset(g, bx + k, by + k, B[4]!);
      wset(g, bx + k, by - k, B[3]!);
    }
    wset(g, bx - 2, by - 2, B[5]!);
    wset(g, bx - 2, by + 2, B[5]!);
  }
  void R;
  return g;
}
