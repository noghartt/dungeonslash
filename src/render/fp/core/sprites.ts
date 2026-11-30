// Billboards and point particles: upright camera-facing sprites in world space, drawn back to front into the
// G-buffer and clipped by the walls' depth (per column for closed walls, per pixel for see-through ones). Floors and
// ceilings never clip a sprite (its feet sit ON the floor line), so a 1:1 sprite is blitted whole.

import type { FpPoint, FpSprite } from '../types';
import { NEAR, type FpView } from './camera';
import { NC_BILLBOARD, NC_FLOOR, type FpGBuffer } from './gbuffer';

/** A sprite placed in the world. */
export interface FpBillboard {
  sprite: FpSprite;
  /** world position of the sprite's origin (ox, oy): x, y on the grid, z above the floor (default 0) */
  x: number;
  y: number;
  z?: number;
  /** mirror horizontally around the origin column */
  flipX?: boolean;
  /** enemies and other actors: lit at least by the actor light floor (AMBIENT_ACTOR_FLOOR) */
  actor?: boolean;
  /** the whole sprite is emissive (flames, ghosts), on top of `sprite.emissive` */
  emissive?: boolean;
  /** extra size multiplier (default 1; keep 1 for the exact 1:1 blit) */
  scale?: number;
  /** ordered-dither opacity 0..1 (fades, ghosts): drops pixels in a Bayer pattern, stays on-palette */
  dither?: number;
  /**
   * blended opacity 0..1 (fog wisps only): mixes the sprite into the albedo without touching depth, normal or the
   * masks; the result is off-palette until the final palette clamp.
   */
  alpha?: number;
}

const BAYER = new Float32Array([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16));

/** Scratch state reused between frames. */
export interface FpSpriteScratch {
  order: number[];
  depth: Float64Array;
  colSrc: Int32Array;
}

export function createSpriteScratch(w: number): FpSpriteScratch {
  return { order: [], depth: new Float64Array(64), colSrc: new Int32Array(w) };
}

/**
 * Draw the billboards back to front. Scale on screen = (focal / depth) / pxPerUnit · scale, snapped to exactly 1
 * when within 0.1 % (a sprite authored for its distance is copied pixel for pixel). Returns how many were drawn.
 */
export function drawBillboards(g: FpGBuffer, view: FpView, sprites: readonly FpBillboard[], scratch: FpSpriteScratch): number {
  const n = sprites.length;
  if (n === 0) return 0;
  if (scratch.depth.length < n) scratch.depth = new Float64Array(n * 2);
  const depths = scratch.depth;
  const order = scratch.order;
  order.length = 0;
  for (let k = 0; k < n; k++) {
    const b = sprites[k]!;
    const d = (b.x - view.x) * view.fx + (b.y - view.y) * view.fy;
    depths[k] = d;
    if (d >= NEAR) order.push(k);
  }
  // far to near; ties keep the list order (Array.prototype.sort is stable)
  order.sort((a, b) => depths[b]! - depths[a]!);

  const W = g.w;
  const H = g.h;
  const alb = g.albedo.data;
  const depth = g.depth;
  const nrm = g.normal;
  const emi = g.emissive;
  const act = g.actor;
  const colDepth = g.columnDepth;
  const colSrc = scratch.colSrc;
  const FLOOR = NC_FLOOR;
  const BILL = NC_BILLBOARD;
  const bayer = BAYER;
  let drawn = 0;
  for (let oi = 0; oi < order.length; oi++) {
    const b = sprites[order[oi]!]!;
    const sp = b.sprite;
    const buf = sp.buf;
    const bw = buf.w;
    const bh = buf.h;
    const d = depths[order[oi]!]!;
    const lat = (b.x - view.x) * view.rx + (b.y - view.y) * view.ry;
    const k = view.focal / d;
    let s = (k / sp.pxPerUnit) * (b.scale ?? 1);
    if (!(s > 0)) continue;
    if (Math.abs(s - 1) < 1e-3) s = 1;
    const sxc = view.w / 2 + lat * k;
    const syc = view.horizon + (view.eye - (b.z ?? 0)) * k;
    const flip = b.flipX === true;
    // the origin column / row lands on the projected point
    const left = Math.round(sxc - (flip ? bw - sp.ox : sp.ox) * s);
    const top = Math.round(syc - sp.oy * s);
    const dw = Math.max(1, Math.round(bw * s));
    const dh = Math.max(1, Math.round(bh * s));
    const xa = left < 0 ? 0 : left;
    const xb = left + dw > W ? W : left + dw;
    const ya = top < 0 ? 0 : top;
    const yb = top + dh > H ? H : top + dh;
    if (xa >= xb || ya >= yb) continue;
    const inv = 1 / s;
    let any = false;
    for (let x = xa; x < xb; x++) {
      if (d >= colDepth[x]!) {
        colSrc[x] = -1;
        continue;
      }
      let sx = s === 1 ? x - left : ((x - left + 0.5) * inv) | 0;
      if (sx >= bw) sx = bw - 1;
      colSrc[x] = flip ? bw - 1 - sx : sx;
      any = true;
    }
    if (!any) continue;
    const src = buf.data;
    const sem = sp.emissive;
    const allEm = b.emissive === true ? 1 : 0;
    // actor floor + how much of a pre-lit sprite's own light survives (three grades) + halo of its emissives
    const baked = sp.baked !== undefined && sp.baked > 0 ? Math.max(1, Math.min(3, Math.round(sp.baked * 3))) : 0;
    const actor = (b.actor === true ? 1 : 0) | (baked << 1);
    const glow = sp.glow === true ? 8 : 0;
    const dither = b.dither !== undefined && b.dither < 1 ? b.dither : -1;
    const alpha = b.alpha !== undefined && b.alpha < 1 ? b.alpha : -1;
    let wrote = false;
    for (let y = ya; y < yb; y++) {
      let sy = s === 1 ? y - top : ((y - top + 0.5) * inv) | 0;
      if (sy >= bh) sy = bh - 1;
      const srow = sy * bw;
      const row = y * W;
      for (let x = xa; x < xb; x++) {
        const sx = colSrc[x]!;
        if (sx < 0) continue;
        const c = src[srow + sx]!;
        if (c >>> 24 === 0) continue;
        const i = row + x;
        const nc = nrm[i]!;
        // walls (and nothing else) occlude: floors / ceilings never clip, farther billboards are already drawn
        if (nc !== 0 && nc < FLOOR && depth[i]! <= d) continue;
        if (dither >= 0 && dither <= bayer[((y & 3) << 2) | (x & 3)]!) continue;
        wrote = true;
        if (alpha >= 0) {
          const o = alb[i]!;
          if (o >>> 24 === 0) continue;
          const u = 1 - alpha;
          const r = ((o & 255) * u + (c & 255) * alpha + 0.5) | 0;
          const gg = (((o >>> 8) & 255) * u + ((c >>> 8) & 255) * alpha + 0.5) | 0;
          const bb = (((o >>> 16) & 255) * u + ((c >>> 16) & 255) * alpha + 0.5) | 0;
          alb[i] = (0xff000000 | (bb << 16) | (gg << 8) | r) >>> 0;
          continue;
        }
        alb[i] = c | 0xff000000;
        depth[i] = d;
        nrm[i] = BILL;
        if (allEm !== 0 || (sem !== undefined && sem[srow + sx] !== 0)) {
          emi[i] = 1;
          act[i] = actor | glow;
        } else {
          emi[i] = 0;
          act[i] = actor;
        }
      }
    }
    if (wrote) {
      drawn++;
      if (glow !== 0) {
        if (g.glowY0 > g.glowY1) {
          g.glowY0 = ya;
          g.glowY1 = yb - 1;
        } else {
          if (ya < g.glowY0) g.glowY0 = ya;
          if (yb - 1 > g.glowY1) g.glowY1 = yb - 1;
        }
      }
    }
  }
  return drawn;
}

/**
 * Draw point particles: z-buffered squares of max(1, round(size / depth)) pixels, each with an optional 1 px
 * streak back along its velocity. Points are tested against walls, billboards and each other (not against floors).
 * They are drawn in array order and a tie goes to the later one: a point at exactly the depth of a billboard or of
 * an earlier point is drawn over it (a droplet's wet head over its own dark trail, blood on the enemy it left); a
 * wall at the same depth still hides it. Returns how many were at least partly inside the frame and in front of
 * the camera.
 */
export function drawPoints(g: FpGBuffer, view: FpView, points: readonly FpPoint[]): number {
  const W = g.w;
  const H = g.h;
  const alb = g.albedo.data;
  const depth = g.depth;
  const nrm = g.normal;
  const emi = g.emissive;
  const act = g.actor;
  const FLOOR = NC_FLOOR;
  const BILL = NC_BILLBOARD;
  const near = NEAR;
  let drawn = 0;
  for (let pi = 0; pi < points.length; pi++) {
    const p = points[pi]!;
    const dxw = p.x - view.x;
    const dyw = p.y - view.y;
    const d = dxw * view.fx + dyw * view.fy;
    if (d < near) continue;
    const k = view.focal / d;
    const sx = view.w / 2 + (dxw * view.rx + dyw * view.ry) * k;
    const sy = view.horizon + (view.eye - p.z) * k;
    const c = (p.color | 0xff000000) >>> 0;
    const e = p.emissive === true ? 1 : 0;
    let size = Math.round((p.size ?? 3) / d);
    if (size < 1) size = 1;
    if (sx < -64 || sy < -64 || sx > W + 64 || sy > H + 64) continue;
    drawn++;
    if (p.streak) {
      const tx = dxw - p.streak[0];
      const ty = dyw - p.streak[1];
      const td = tx * view.fx + ty * view.fy;
      if (td >= near) {
        const tk = view.focal / td;
        // Bresenham from the tail to the head, 1 px wide, at the head's depth
        let x0 = Math.floor(view.w / 2 + (tx * view.rx + ty * view.ry) * tk);
        let y0 = Math.floor(view.horizon + (view.eye - (p.z - p.streak[2])) * tk);
        const x1 = Math.floor(sx);
        const y1 = Math.floor(sy);
        // A drop in flight is stretched along its way (style rules v2 #15), never a square: its streak is at least
        // 3 px long on screen (4 for a near, 2 px wide drop); one coming straight at the eye hangs as it falls.
        // (matter only — blood, chips, dust: an emissive point's streak is a drawn line of light, a rune's segment
        // or a spark's trail, and keeps exactly the length and the 1 px width it was given)
        const drop = e === 0;
        const want = size >= 2 ? 3 : 2;
        const run = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
        if (drop && run < want) {
          if (run === 0) y0 = y1 - want;
          else {
            x0 = x1 - Math.round(((x1 - x0) * want) / run);
            y0 = y1 - Math.round(((y1 - y0) * want) / run);
          }
        }
        const adx = Math.abs(x1 - x0);
        const ady = -Math.abs(y1 - y0);
        // a near drop's streak is two pixels wide, across its run
        const wide = drop && size >= 2;
        const steep = -ady > adx;
        if (adx - ady <= 96) {
          const stx = x0 < x1 ? 1 : -1;
          const sty = y0 < y1 ? 1 : -1;
          let err = adx + ady;
          for (;;) {
            for (let k = wide ? 1 : 0; k >= 0; k--) {
              const px = steep ? x0 + k : x0;
              const py = steep ? y0 : y0 + k;
              if (px >= 0 && py >= 0 && px < W && py < H) {
                const i = py * W + px;
                const nc = nrm[i]!;
                if (!(nc !== 0 && (nc < FLOOR ? depth[i]! <= d : nc === BILL && depth[i]! < d))) {
                  alb[i] = c;
                  depth[i] = d;
                  nrm[i] = BILL;
                  emi[i] = e;
                  act[i] = 0;
                }
              }
            }
            if (x0 === x1 && y0 === y1) break;
            const e2 = 2 * err;
            if (e2 >= ady) {
              err += ady;
              x0 += stx;
            }
            if (e2 <= adx) {
              err += adx;
              y0 += sty;
            }
          }
        }
      }
    }
    const left = Math.floor(sx - (size - 1) / 2);
    const top = Math.floor(sy - (size - 1) / 2);
    const xa = left < 0 ? 0 : left;
    const xb = left + size > W ? W : left + size;
    const ya = top < 0 ? 0 : top;
    const yb = top + size > H ? H : top + size;
    for (let y = ya; y < yb; y++) {
      for (let x = xa; x < xb; x++) {
        const i = y * W + x;
        const nc = nrm[i]!;
        if (nc !== 0 && (nc < FLOOR ? depth[i]! <= d : nc === BILL && depth[i]! < d)) continue;
        alb[i] = c;
        depth[i] = d;
        nrm[i] = BILL;
        emi[i] = e;
        act[i] = 0;
      }
    }
  }
  return drawn;
}
