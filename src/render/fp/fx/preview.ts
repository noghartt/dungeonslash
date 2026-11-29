// A flat side-view projector for fx previews (catalog, tests): world x -> screen x, world z -> screen y, the
// world y axis points into the screen. The real renderer (fp/core) projects FpPoints and billboards in
// perspective; this draws them the same way (size / distance, 1 px streaks, 1:1 billboards) at one fixed scale.

import type { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { FP_FOCAL, type FpPoint, type FpSprite } from '../types';

export interface SideView {
  /** screen position of world (0, *, 0) */
  ox: number;
  oy: number;
  /** pixels per world unit (use the sprites' pxPerUnit so billboards draw 1:1) */
  ppu: number;
  /** oblique depth: screen rows per world unit of y beyond `y0` (0 = pure side view) */
  ky?: number;
  y0?: number;
}

/** Screen position of a world point in a side view. */
export function sideXY(v: SideView, x: number, y: number, z: number): [number, number] {
  return [Math.round(v.ox + x * v.ppu), Math.round(v.oy - z * v.ppu + (y - (v.y0 ?? 0)) * (v.ky ?? 0))];
}

/** Draw points as the renderer would at the distance where 1 unit = `ppu` px. */
export function drawPointsSide(buf: PixelBuffer, points: readonly FpPoint[], v: SideView, emissive?: Uint8Array): void {
  const dist = FP_FOCAL / v.ppu;
  for (const p of points) {
    const [sx, sy] = sideXY(v, p.x, p.y, p.z);
    const s = Math.max(1, Math.round((p.size ?? 3) / dist));
    const mark = (x: number, y: number) => {
      if (emissive && p.emissive && buf.inBounds(x, y)) emissive[y * buf.w + x] = 1;
    };
    if (p.streak) {
      const [tx, ty] = sideXY(v, p.x - p.streak[0], p.y - p.streak[1], p.z - p.streak[2]);
      buf.line(tx, ty, sx, sy, (x, y) => {
        mark(x, y);
        return p.color;
      });
    }
    const o = s >> 1;
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        buf.plot(sx - o + x, sy - o + y, p.color);
        mark(sx - o + x, sy - o + y);
      }
    }
  }
}

/** Draw a billboard 1:1 (its sprite must be authored at the view's ppu, else it is nearest-neighbour scaled). */
export function drawSpriteSide(buf: PixelBuffer, sprite: FpSprite, x: number, y: number, z: number, v: SideView, opacity = 1, emissive?: Uint8Array): void {
  const k = v.ppu / sprite.pxPerUnit;
  const [sx, sy] = sideXY(v, x, y, z);
  const src = sprite.buf;
  if (Math.abs(k - 1) < 0.02) {
    const dx = sx - sprite.ox;
    const dy = sy - sprite.oy;
    for (let y = 0; y < src.h; y++) {
      for (let x2 = 0; x2 < src.w; x2++) {
        const c = src.data[y * src.w + x2]!;
        if (c >>> 24 === 0) continue;
        const X = dx + x2;
        const Y = dy + y;
        if (!buf.inBounds(X, Y)) continue;
        if (opacity < 1 && opacity <= bayer4(X, Y)) continue;
        buf.data[Y * buf.w + X] = c;
        if (emissive) emissive[Y * buf.w + X] = sprite.emissive?.[y * src.w + x2] ? 1 : 0;
      }
    }
    return;
  }
  const w = Math.max(1, Math.round(src.w * k));
  const h = Math.max(1, Math.round(src.h * k));
  const dx = sx - Math.round(sprite.ox * k);
  const dy = sy - Math.round(sprite.oy * k);
  for (let y = 0; y < h; y++) {
    for (let x2 = 0; x2 < w; x2++) {
      const sxx = Math.min(src.w - 1, Math.floor((x2 + 0.5) / k));
      const syy = Math.min(src.h - 1, Math.floor((y + 0.5) / k));
      const c = src.data[syy * src.w + sxx]!;
      if (c >>> 24 === 0) continue;
      const X = dx + x2;
      const Y = dy + y;
      if (!buf.inBounds(X, Y)) continue;
      if (opacity < 1 && opacity <= bayer4(X, Y)) continue;
      buf.data[Y * buf.w + X] = c;
      if (emissive) emissive[Y * buf.w + X] = sprite.emissive?.[syy * src.w + sxx] ? 1 : 0;
    }
  }
}
