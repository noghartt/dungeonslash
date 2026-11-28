// Skulls for the environment: hand-drawn small front-view skulls (texture courses, niches, ceilings) and a
// procedural front-view skull for props at any scale (generated natively for the requested size, never resampled).

import { PixelBuffer } from '../../pixel/buffer';
import { parseSprite } from '../../pixel/sprite';
import { PAL, ramp } from '../../pixel/palette';
import { noise3 } from '../../pixel/prng';

const B = PAL.bone;
const S = PAL.stone;

const LEGEND = { w: B[7]!, B: B[6]!, b: B[5]!, m: B[4]!, d: B[3]!, e: B[2]!, o: B[1]!, x: S[1]!, n: S[2]! };

/** 11 px front-view skulls (no mandible: ossuary skulls are stacked without jaws), lit from the upper left. */
export const SKULLS_11: readonly PixelBuffer[] = [
  `
  ...dbBbbd..
  .dbBBwBBbd.
  dbBwBBBBbbm
  bBBBBBBBbbm
  bBxxxBbxxxm
  bxxxxbbxxxd
  mbxxmbmxxmd
  .mbdbnbmmd.
  ..dmnnnmd..
  ..mBmBmBd..
  ..eoeoeoe..
  `,
  `
  ...dbbbd...
  .dbBwBBbbd.
  dbBwBBBBbmd
  bBBBBBBbbmd
  bBxxxbBxxxd
  bxxxxbmxxxd
  mbxxbbbmxmd
  .mbmbnbmmd.
  ..dmnnnmd..
  ..dBmBmBe..
  ...oeoeo...
  `,
  // turned a little to its left: features shifted, far cheek darker
  `
  ..dbBBbd...
  .dBBwBBbdd.
  dbwBBBBbbmd
  bBBBBBBbmmd
  bxxxbBxxxmd
  xxxxmbxxxmd
  bxxmbbmxxde
  .bmbnbbmde.
  ..mnnnmdd..
  ..BmBmBde..
  ..oeoeoe...
  `,
  // cracked cranium, a chip missing
  `
  ...db.ebd..
  .dbBo.oBbd.
  dbBwBeBBbbm
  bBBBdBBBbbm
  bBxxxBbxxxm
  bxxxxbbxxxd
  mbxxmbmxxmd
  .mbdbnbmmd.
  ..dmnnnmd..
  ..mBmBdBd..
  ..eoeo.oe..
  `,
].map((rows) => parseSprite(rows, LEGEND));

/** 8 px skulls for tight courses (ceiling lattices, far niches). */
export const SKULLS_8: readonly PixelBuffer[] = [
  `
  .dbBBbd.
  dBwBBbbm
  bBBBBbbm
  bxxbBxxm
  bxxmbxxd
  .mbnnbd.
  .dBmBmd.
  ..oeoe..
  `,
  `
  .dbBbbd.
  dbwBBbmd
  bBBBBbmd
  bxxbbxxd
  mxxmbxxd
  .mbnnmd.
  .dBmBde.
  ..oeoe..
  `,
].map((rows) => parseSprite(rows, LEGEND));

export interface SkullOptions {
  /** add the mandible (lower jaw), +30 % height */
  jaw?: boolean;
  /** bone step offset (negative = older, darker bone) */
  shift?: number;
  /** look slightly to the side (-1 left .. 1 right) */
  turn?: number;
  /** variation seed (cracks, chips, missing teeth) */
  seed?: number;
}

/**
 * Draw a front-view skull of width `w` px with its top-left at (x, y); returns its height. Small sizes use the
 * hand-drawn sprites; from 12 px up it is generated natively (cranium, brow, sockets, nasal cavity, cheekbones,
 * teeth, optional jaw), lit from the upper left. No outline (the caller's outline pass inks the silhouette).
 */
export function drawSkull(g: PixelBuffer, x: number, y: number, w: number, opts: SkullOptions = {}): number {
  const shift = opts.shift ?? 0;
  const seed = opts.seed ?? 0;
  const map = shift ? (c: number) => {
    const i = B.indexOf(c);
    return i >= 0 ? ramp('bone', i + shift) : c;
  } : undefined;
  if (w < 10) {
    const s = SKULLS_8[Math.abs(seed) % SKULLS_8.length]!;
    g.blit(s, x, y, map ? { map } : {});
    return s.h;
  }
  if (w < 13 && !opts.jaw) {
    const s = SKULLS_11[Math.abs(seed) % SKULLS_11.length]!;
    g.blit(s, x, y, { ...(map ? { map } : {}), flipX: (opts.turn ?? 0) > 0 });
    return s.h;
  }
  const turn = opts.turn ?? 0;
  const W = w;
  const H = Math.round(w * 1.02);
  const jawH = opts.jaw ? Math.round(w * 0.32) : 0;
  const cx = W / 2 + turn * W * 0.06;
  const b = (i: number) => ramp('bone', i + shift);
  for (let py = 0; py < H + jawH; py++) {
    for (let px = 0; px < W; px++) {
      const fx = px + 0.5;
      const fy = py + 0.5;
      // cranium dome
      const nx = (fx - W / 2) / (W / 2);
      const ny = (fy - H * 0.46) / (H * 0.47);
      const dome = nx * nx + ny * ny <= 1;
      // face block (maxilla) narrower below the sockets
      const faceHalf = W * (fy < H * 0.78 ? 0.47 - (fy - H * 0.55) / H * 0.35 : 0.3);
      const face = fy >= H * 0.5 && fy < H && Math.abs(fx - cx) <= faceHalf;
      // mandible
      const jy = fy - H;
      const jawHalf = W * (0.36 - (jy / Math.max(1, jawH)) * 0.12);
      const jaw = jawH > 0 && jy >= 0 && jy < jawH && Math.abs(fx - cx) <= jawHalf;
      if (!dome && !face && !jaw) continue;
      // light: dome normal from the upper left
      const lnx = (fx - cx) / (W / 2);
      const lny = (fy - H * 0.42) / (H * 0.55);
      const s = -(lnx * 0.7 + lny * 0.7);
      let v = 4 + (s > 0.55 ? 2 : s > 0.15 ? 1 : s > -0.35 ? 0 : -1);
      if (lnx > 0.72) v -= 1; // far side
      if (turn !== 0 && Math.sign(lnx) === Math.sign(turn) && Math.abs(lnx) > 0.5) v -= 1;
      // specular sliver on the brow
      if (s > 0.8 && fy < H * 0.4) v = 7;
      let c = b(v);
      // eye sockets
      const sy = H * 0.56;
      const srx = W * 0.17;
      const sry = H * 0.15;
      for (const side of [-1, 1]) {
        const ex = cx + side * W * 0.215;
        const ddx = (fx - ex) / srx;
        const ddy = (fy - sy) / sry;
        const d = ddx * ddx + ddy * ddy;
        if (d <= 1) c = ddy < -0.35 && d > 0.45 ? S[2]! : S[1]!;
        else if (d <= 1.55 && ddy > 0.2) c = b(v + 1); // lit lower rim (cheekbone)
        else if (d <= 1.6 && ddy < -0.3) c = b(v - 1); // brow shadow
      }
      // nasal cavity: inverted heart
      const ny0 = H * 0.7;
      const nh = H * 0.14;
      if (fy >= ny0 && fy < ny0 + nh) {
        const half = W * 0.075 * (1 - (fy - ny0) / nh * 0.6) + 0.3;
        if (Math.abs(fx - cx) <= half && !(Math.abs(fx - cx) < 0.6 && fy < ny0 + nh * 0.35)) c = S[1]!;
      }
      // teeth row
      const ty0 = H * 0.86;
      if (fy >= ty0 && fy < H) {
        const tw = Math.max(2, Math.round(W / 9));
        const col = Math.floor((fx - cx + 100 * tw) / tw);
        const gap = (fx - cx + 100 * tw) % tw < 1;
        const missing = noise3(col, seed, 3) < 0.18;
        c = gap || missing ? (fy < ty0 + 1 ? b(2) : S[2]!) : b(col % 2 ? 6 : 5);
        if (fy >= H - 1) c = b(2);
      }
      // jaw: lower teeth then bone
      if (jaw) {
        if (jy < Math.max(1, jawH * 0.25)) {
          const tw = Math.max(2, Math.round(W / 9));
          const gap = (fx - cx + 100 * tw) % tw < 1;
          c = gap ? S[2]! : b(5);
        } else {
          c = b(jy > jawH * 0.7 ? 3 : 4 - (lnx > 0.3 ? 1 : 0));
          if (Math.abs(fx - cx) < 0.6 && jy > jawH * 0.4) c = b(3);
        }
      }
      g.set(x + px, y + py, c);
    }
  }
  // a crack running down from the crown on some skulls
  if (noise3(seed, 7, 1) < 0.35 && W >= 14) {
    let cxx = Math.round(cx + (noise3(seed, 8, 1) - 0.5) * W * 0.4);
    for (let j = 1; j < Math.round(H * 0.36); j++) {
      cxx += noise3(seed, j, 2) < 0.33 ? -1 : noise3(seed, j, 2) > 0.66 ? 1 : 0;
      if (g.get(x + cxx, y + j) >>> 24) g.set(x + cxx, y + j, b(2));
    }
  }
  return H + jawH;
}
