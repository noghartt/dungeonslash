// Small texture-like backdrops for the fx catalog demos (the real wall / floor textures live in fp/env): a
// catacomb brick wall face and a flagstone floor patch, each with its mortar mask (what the sand grid follows).

import { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { PAL } from '../../pixel/palette';
import { fbm2, hash3, noise3 } from '../../pixel/prng';

export interface Backdrop {
  buf: PixelBuffer;
  /** 1 byte per pixel: mortar joint */
  mortar: Uint8Array;
}

const S = PAL.stone;

/** Running-bond brick, 16 × 8 courses, mortar `stone[2]`, bevel lit from the upper left, worn and chipped. */
export function brickWall(w: number, h: number, seed: number, base = 4): Backdrop {
  const buf = new PixelBuffer(w, h);
  const mortar = new Uint8Array(w * h);
  const BW = 16;
  const BH = 8;
  for (let y = 0; y < h; y++) {
    const course = Math.floor(y / BH);
    const off = (course & 1) * (BW / 2) + ((hash3(course, 3, seed) % 3) - 1);
    for (let x = 0; x < w; x++) {
      const bx = Math.floor((x + off) / BW);
      const lx = (((x + off) % BW) + BW) % BW;
      const ly = y % BH;
      const id = hash3(bx, course, seed);
      const i = y * w + x;
      // joints: 1 px, a little eaten at the corners
      const chipped = (id & 7) === 0 && ((lx === 0 && ly === 0) || (lx === BW - 2 && ly === BH - 2));
      if (ly === BH - 1 || lx === BW - 1 || chipped) {
        mortar[i] = 1;
        buf.data[i] = noise3(x, y, seed + 1) < 0.18 ? S[base - 3]! : S[base - 2]!;
        continue;
      }
      // brick tone: most mid, some darker, a few pale
      let t = base + ((id >>> 3) % 5 === 0 ? -1 : (id >>> 6) % 7 === 0 ? 1 : 0);
      const wear = fbm2(x / 6, y / 6, seed + 5, 2);
      if (ly === 0 || lx === 0) t += 1; // lit arris
      else if (ly === BH - 2 || lx === BW - 2) t -= 1; // shadowed arris
      else if (wear > 0.62 + bayer4(x, y) * 0.12) t -= 1;
      else if (wear < 0.3 + bayer4(x, y) * 0.1) t += 1;
      // pits
      if (noise3(x, y, seed + 9) < 0.02) t -= 2;
      buf.data[i] = S[Math.max(base - 1, Math.min(base + 3, t))]!;
    }
  }
  return { buf, mortar };
}

/** Worn flagstones seen from above: uneven slabs in rows, mortar `stone[2]`, lit near lip, cracks and bone grit. */
export function flagstones(w: number, h: number, seed: number): Backdrop {
  const buf = new PixelBuffer(w, h);
  const mortar = new Uint8Array(w * h);
  // rows of varying height, slabs of varying width
  let y0 = -((hash3(1, 1, seed) % 9) | 0);
  let row = 0;
  while (y0 < h) {
    const rh = 22 + (hash3(row, 7, seed) % 13);
    let x0 = -(hash3(row, 9, seed) % 24);
    let col = 0;
    while (x0 < w) {
      const sw = 26 + (hash3(row, col + 20, seed) % 22);
      const id = hash3(col, row, seed + 3);
      const base = 4 + ((id & 7) === 0 ? 1 : (id >>> 3) % 4 === 0 ? -1 : 0);
      for (let y = Math.max(0, y0); y < Math.min(h, y0 + rh); y++) {
        for (let x = Math.max(0, x0); x < Math.min(w, x0 + sw); x++) {
          const lx = x - x0;
          const ly = y - y0;
          const i = y * w + x;
          // worn, slightly rounded corners widen the joint
          const cornerCut = (lx < 2 && ly < 2 && lx + ly < 1 + (id & 1)) || (lx > sw - 4 && ly > rh - 4 && sw - 2 - lx + (rh - 2 - ly) < 1 + ((id >>> 1) & 1));
          if (lx >= sw - 2 + (noise3(x0, y, seed) < 0.3 ? 1 : 0) || ly >= rh - 2 + (noise3(x, y0, seed) < 0.3 ? 1 : 0) || cornerCut) {
            mortar[i] = 1;
            buf.data[i] = noise3(x, y, seed + 1) < 0.2 ? S[1]! : S[2]!;
            continue;
          }
          let t = base;
          const wear = fbm2(x / 9, y / 9, seed + 5, 3);
          if (ly === 0 || lx === 0) t += 1;
          else if (ly >= rh - 3 || lx >= sw - 3) t -= 1;
          else if (wear > 0.6 + bayer4(x, y) * 0.14) t -= 1;
          else if (wear < 0.34 + bayer4(x, y) * 0.1) t += 1;
          if (noise3(x, y, seed + 9) < 0.012) t -= 2;
          buf.data[i] = S[Math.max(3, Math.min(7, t))]!;
        }
      }
      // a crack across some slabs
      if ((id >>> 8) % 3 === 0) {
        let cx = x0 + 4 + ((id >>> 12) % Math.max(1, sw - 10));
        for (let y = y0 + 1; y < y0 + rh - 2; y++) {
          if (cx > x0 && cx < x0 + sw - 2 && cx >= 0 && cx < w && y >= 0 && y < h) buf.data[y * w + cx] = S[2]!;
          cx += (hash3(cx, y, seed + 13) % 3) - 1;
        }
      }
      // bone grit
      for (let k = 0; k < 2; k++) {
        const gx = x0 + 3 + (hash3(id, k, 5) % Math.max(1, sw - 8));
        const gy = y0 + 3 + (hash3(id, k, 6) % Math.max(1, rh - 8));
        if (gx >= 0 && gx < w && gy >= 0 && gy < h && (hash3(id, k, 7) & 3) === 0) buf.data[gy * w + gx] = PAL.bone[2]!;
      }
      x0 += sw;
      col++;
    }
    y0 += rh;
    row++;
  }
  return { buf, mortar };
}
