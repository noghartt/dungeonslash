// Crimson Cathedral floor and ceiling textures (64 × 64, tileable both ways): red and black checker marble (cracked,
// chipped, veined), the same with a carved blood channel running through it, and a quadripartite rib vault with
// tarnished gilt bosses; shadows lean violet.

import type { PixelBuffer } from '../../../pixel/buffer';
import { bayer4 } from '../../../pixel/dither';
import { ramp } from '../../../pixel/palette';
import { hash3, noise3 } from '../../../pixel/prng';
import { TEX } from '../../types';
import { BL, G, S, V, crackIn, mod, rd, regionMap, renderRegions, texBuf, tfbm, tnoise, wset } from '../tex';

const SQ = 16;

/** Marble veining strength at a texel (0 = on a vein). */
function vein(x: number, y: number, seed: number): number {
  const n = tfbm(x + tnoise(x, y, 16, seed + 3) * 12, y + tnoise(x, y, 16, seed + 4) * 12, 16, seed, 2);
  return Math.abs(n - 0.5);
}

/** Red and black checker marble, 16-texel squares, tight joints, veins, chips, a crack running over two squares. */
function checker(g: PixelBuffer, seed: number): Int32Array {
  const m = regionMap(TEX, TEX, (x, y) => Math.floor(y / SQ) * 4 + Math.floor(x / SQ));
  const red = (id: number) => ((id >> 2) + (id & 3)) % 2 === 0;
  renderRegions(g, m, {
    tone: (id) => (red(id) ? { ramp: 'blood', base: 4 + (noise3(id, seed, 1) - 0.5) * 0.7 } : { ramp: 'stone', base: 3.4 + (noise3(id, seed, 1) - 0.5) * 0.6 }),
    joint: (x, y) => (noise3(x, y, seed) < 0.3 ? V[1]! : S[1]!),
    wear: 0.3,
    grain: 10,
    dither: 0.4,
    seed,
    extra: (id, x, y) => {
      const v = vein(x, y, seed + (red(id) ? 0 : 50));
      if (red(id)) return v < 0.016 ? 1.8 : v < 0.035 ? 0.8 : tfbm(x, y, 12, seed + 9, 2) < 0.36 ? -0.8 : 0;
      // black marble: pale grey veins
      return v < 0.01 ? 2.6 : v < 0.02 ? 1 : 0;
    },
  });
  // polish: a soft sheen across the floor, a step lighter in a diagonal band (dithered), only on the lit squares
  for (let y = 0; y < TEX; y++) for (let x = 0; x < TEX; x++) {
    const band = Math.abs(mod(x + y, TEX) - 40) / 10;
    if (band > 1) continue;
    const c = g.get(x, y);
    const i = PAL_BLOOD.indexOf(c);
    if (i >= 2 && i < 6 && (1 - band) * 0.35 > bayer4(x, y)) g.set(x, y, ramp('blood', i + 1));
  }
  // chipped corners: a few squares lost a corner (the bed shows: dark violet grit)
  for (const [cx, cy] of [[16, 16], [48, 32], [32, 48]] as const) {
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3 - j; i++) wset(g, cx + i, cy + j, j === 0 && i === 0 ? V[2]! : V[1]!);
    wset(g, cx + 3, cy, S[5]!);
  }
  // An ammonite inclusion, sliced through by the lapidary: a thin spiral of smoky calcite
  // in a single dark slab. Septa pick up the polish on the upper edge alone.
  for(let i=0;i<84;i++){
    const a=i*.12, r=.62+i*.046, px=Math.round(40+Math.cos(a)*r), py=Math.round(24+Math.sin(a)*r*.72);
    g.set(px,py,Math.sin(a)<-.25?S[5]!:V[2]!);
    if(i%9===0&&i>30)g.set(px+1,py+1,S[2]!);
  }
  // a crack running across two squares
  crackIn(g, 20, 3, 28, Math.PI * 0.4, hash3(seed, 1, 1), V[1]!, 0, (x, y) => y > 0 && y < 31 && x > 16 && x < 47 && x % SQ !== 0, 0, 0.45);
  return m;
}

const PAL_BLOOD = BL;

export function checkerMarble(seed = 3101): PixelBuffer {
  const g = texBuf();
  checker(g, seed);
  return g;
}

/**
 * Checker marble with a carved blood channel along v (x 27..36): a lit far lip, a shadowed near wall, the groove
 * floor caked with old blood, a wetter thread down the middle with a few glints; spills crusted over the lips.
 */
export function bloodChannel(seed = 3201): PixelBuffer {
  const g = texBuf();
  checker(g, seed);
  const x0 = 27;
  const x1 = 37;
  for (let y = 0; y < TEX; y++) {
    for (let x = x0; x < x1; x++) {
      let c: number;
      if (x === x0) c = S[8]!; // lit lip
      else if (x === x0 + 1) c = S[2]!; // groove wall in shadow
      else if (x === x1 - 1) c = S[6]!; // far wall catches light
      else if (x === x1 - 2) c = rd('stone', 4.6, x, y);
      else {
        // caked blood: dark, a wetter thread in the middle, glints
        const mid = Math.abs(x + 0.5 - (x0 + x1) / 2) < 1.2 + Math.sin(y / 5) * 0.5;
        const n = tnoise(x, y, 4, seed + 5);
        c = mid ? (n > 0.62 ? BL[5]! : BL[4]!) : n > 0.55 ? BL[3]! : BL[2]!;
        if (mid && noise3(x, y, seed + 6) < 0.05) c = BL[7]!;
        if (!mid && noise3(x, y, seed + 7) < 0.08) c = BL[1]!;
      }
      g.set(x, y, c);
    }
  }
  // spills crusted over the lips onto the marble
  for (let k = 0; k < 7; k++) {
    const y = (hash3(seed, k, 1) % TEX) | 0;
    const left = k % 2 === 0;
    const len = 2 + (hash3(seed, k, 2) % 5);
    for (let q = 0; q < len; q++) {
      const x = left ? x0 - 1 - q : x1 + q;
      wset(g, x, y + (q > 2 ? 1 : 0), q < 2 ? BL[3]! : BL[2]!);
      if (q < len - 2 && noise3(q, k, seed) < 0.5) wset(g, x, y + 1, BL[1]!);
    }
  }
  return g;
}

// ---- rib vault ---------------------------------------------------------------------------------------------------

/**
 * Quadripartite rib vault seen from below: diagonal ribs from the corners to a central gilt boss (an eye in a rose),
 * half ribs on the cell edges (tiled cells share full ribs and a quarter boss at the corners), webbing of small
 * coursed stone whose shadowed cells lean violet.
 */
export function ribVault(seed = 3301): PixelBuffer {
  const g = texBuf();
  // webbing: small courses running parallel to each cell edge in its quarter (the four severies)
  const sev = (x: number, y: number) => {
    const dx = x + 0.5 - 32;
    const dy = y + 0.5 - 32;
    return Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 0 : 1) : dy < 0 ? 2 : 3;
  };
  const m = regionMap(TEX, TEX, (x, y) => {
    const s = sev(x, y);
    const along = s < 2 ? y : x;
    const across = s < 2 ? x : y;
    const row = Math.floor(across / 5);
    const off = row % 2 ? 5 : 0;
    return s * 1000 + row * 20 + Math.floor((along + off) / 10);
  });
  renderRegions(g, m, {
    tone: (id) => ({ ramp: 'stone', base: 5.8 + (noise3(id, seed, 1) - 0.5) * 1 - (Math.floor(id / 1000) === 1 || Math.floor(id / 1000) === 3 ? 0.6 : 0) }),
    joint: (x, y) => (noise3(x, y, seed) < 0.4 ? V[2]! : S[3]!),
    wear: 0.3,
    grain: 6,
    dither: 0.4,
    seed,
  });
  // violet lean in the shadowed severies (right and bottom): deeper cells become violet stone
  for (let y = 0; y < TEX; y++) for (let x = 0; x < TEX; x++) {
    const s = sev(x, y);
    if (s !== 1 && s !== 3) continue;
    const c = g.get(x, y);
    const i = S.indexOf(c);
    if (i >= 4 && tfbm(x, y, 16, seed + 3, 2) > 0.48 && bayer4(x, y) < 0.6) g.set(x, y, ramp('violet', i - 3));
  }
  // ribs: 5 texels wide, a lit flank toward the upper left, a crest, a shadowed flank, a violet quirk beside
  const prof = [3, 6.6, 7.8, 6, 4.6, 3];
  const ribAt = (dist: number, side: number) => {
    const k = Math.round(dist + 2.5);
    if (k < 0 || k >= prof.length) return -1;
    return side > 0 ? prof[k]! : prof[prof.length - 1 - k]!;
  };
  for (let y = 0; y < TEX; y++) for (let x = 0; x < TEX; x++) {
    // diagonal ribs: distance to the two diagonals
    const d1 = (x + 0.5 - (y + 0.5)) / Math.SQRT2;
    const d2 = (x + 0.5 + (y + 0.5) - TEX) / Math.SQRT2;
    let v = -1;
    if (Math.abs(d1) < 3) v = ribAt(d1, 1);
    if (Math.abs(d2) < 3) {
      const w = ribAt(d2, 1);
      if (v < 0 || w > v) v = w;
    }
    // edge (wall / transverse) ribs: half on each side of the cell border
    const ex = x < 3 ? x + 3 : x >= TEX - 3 ? x - (TEX - 3) : -1;
    const ey = y < 3 ? y + 3 : y >= TEX - 3 ? y - (TEX - 3) : -1;
    if (ex >= 0) v = Math.max(v, [7.6, 7, 6, 4.8, 3.8, 3][ex]!);
    if (ey >= 0) v = Math.max(v, [7.6, 7, 6, 4.8, 3.8, 3][ey]!);
    if (v < 0) continue;
    g.set(x, y, v <= 3 ? V[1]! : rd('stone', v + (tnoise(x, y, 5, seed + 2) - 0.5) * 0.4, x, y, 0.3));
  }
  // bosses: a gilt rosette with an eye at the centre, a quarter boss at each corner (shared)
  const boss = (cx: number, cy: number, r: number) => {
    for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = Math.hypot(dx, dy);
      if (d > r + 0.5) continue;
      const a = Math.atan2(dy, dx);
      const petal = Math.cos(a * 8) * 0.9;
      const lit = -(dx + dy) / Math.max(1, d);
      let v = 2.1 + lit * 1.1 + (d < r - 1.5 ? 0.2 : -0.7) + (Math.cos(a * 8) > 0.3 && d > r * 0.45 ? 0.5 : 0);
      if (d > r - 1.2 + petal * 0.6) v = 1;
      // tarnish
      if (tnoise(x, y, 3, seed + 7) > 0.66) v -= 1;
      wset(g, x, y, v <= 1.2 ? V[1]! : rd('gold', v, x, y, 0.3));
    }
  };
  boss(32, 32, 7);
  boss(0, 0, 5);
  // the eye at the centre of the boss
  for (let x = 28; x <= 36; x++) {
    const dx = x + 0.5 - 32.5;
    const h = Math.round(2.4 * Math.sqrt(Math.max(0, 1 - (dx / 4.6) ** 2)));
    wset(g, x, 32 - h, G[2]!);
    wset(g, x, 32 + h, G[2]!);
  }
  wset(g, 31, 32, BL[4]!);
  wset(g, 32, 32, S[0]!);
  wset(g, 33, 32, BL[4]!);
  wset(g, 32, 31, BL[5]!);
  return g;
}
