// Grid raycast (DDA) for the first-person view. Pure and DOM-free.
//
// `castRay` walks the cells along a ray and records every wall it meets, nearest first, until it meets one whose
// texel column is fully opaque: hits on columns with see-through texels (alpha 0: iron gates, arches, tracery) and
// on doors that are partly open do not stop the ray, so the renderer can show what lies behind. Thin walls (doors,
// gates) sit on the middle line of their cell and are intersected exactly.
//
// Distances are in units of the ray direction's length: pass a direction with a unit component along the camera's
// forward axis (`columnDir`) and `dist` is the distance PERPENDICULAR to the camera plane — the fisheye-free depth
// the projection needs (a flat wall ahead has the same depth in every column).

import { FP_FOCAL, FP_W, TEX, type WallSide } from '../types';
import { viewOf, type FpCamera, type FpView } from './camera';
import { compileFpMap, type FpCompiledMap, type FpMap, type FpThinWall } from './map';

/** Most hits kept per ray (a ray through more see-through layers than this stops at the last one). */
export const MAX_HITS = 8;

/** Numeric wall sides (also the G-buffer normal classes of walls). */
export const SIDE_N = 1;
export const SIDE_S = 2;
export const SIDE_E = 3;
export const SIDE_W = 4;
export const SIDE_NAMES: readonly WallSide[] = ['n', 'n', 's', 'e', 'w'];

/** Hit list of one ray as parallel arrays (reused by the renderer: no allocation per column). */
export interface FpHitBuffer {
  n: number;
  /** distance along the ray in units of its direction (perpendicular depth for `columnDir` rays) */
  dist: Float64Array;
  /** horizontal texture coordinate 0..1, left → right as seen from outside the face */
  u: Float64Array;
  /** SIDE_N / SIDE_S / SIDE_E / SIDE_W: where the hit face's normal points */
  side: Uint8Array;
  cx: Int32Array;
  cy: Int32Array;
  /** wall material id */
  mat: Uint16Array;
  /** index into map.thinWalls, or -1 for a solid cell face */
  thin: Int32Array;
}

export function createHitBuffer(): FpHitBuffer {
  return {
    n: 0,
    dist: new Float64Array(MAX_HITS),
    u: new Float64Array(MAX_HITS),
    side: new Uint8Array(MAX_HITS),
    cx: new Int32Array(MAX_HITS),
    cy: new Int32Array(MAX_HITS),
    mat: new Uint16Array(MAX_HITS),
    thin: new Int32Array(MAX_HITS),
  };
}

/** Texel column of a u coordinate. */
export function texelColumn(u: number): number {
  const c = (u * TEX) | 0;
  return c < 0 ? 0 : c >= TEX ? TEX - 1 : c;
}

/**
 * Cast a ray from (ox, oy) along (dx, dy) and fill `out` with its hits, nearest first. Returns the number of hits.
 * The last hit is opaque unless the ray left the map, exceeded `maxDist` or collected MAX_HITS see-through hits.
 * Safe for origins outside the map and inside solid cells (the origin's own cell never counts as a hit).
 */
export function castRay(map: FpMap, cm: FpCompiledMap, ox: number, oy: number, dx: number, dy: number, out: FpHitBuffer, maxDist = 256): number {
  out.n = 0;
  if ((dx === 0 && dy === 0) || !Number.isFinite(ox + oy + dx + dy)) return 0;
  const w = map.w;
  const h = map.h;
  const walls = map.walls;
  const thin = map.thin;
  const stacks = cm.stacks;
  let cx = Math.floor(ox);
  let cy = Math.floor(oy);
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const deltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const deltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let sideX = dx > 0 ? (cx + 1 - ox) * deltaX : dx < 0 ? (ox - cx) * deltaX : Infinity;
  let sideY = dy > 0 ? (cy + 1 - oy) * deltaY : dy < 0 ? (oy - cy) * deltaY : Infinity;
  let t = 0; // ray parameter where the ray entered the current cell
  const maxSteps = 2 * (w + h) + 64;
  for (let step = 0; step < maxSteps; step++) {
    const inside = cx >= 0 && cy >= 0 && cx < w && cy < h;
    if (inside) {
      const ti = thin[cy * w + cx]!;
      if (ti !== 0) {
        const tw = map.thinWalls[ti - 1]!;
        const tExit = sideX < sideY ? sideX : sideY;
        let tt = -1;
        let u = 0;
        let side = 0;
        if (tw.axis === 'x') {
          if (dy !== 0) {
            tt = (cy + 0.5 - oy) / dy;
            const f = ox + tt * dx - cx;
            side = dy > 0 ? SIDE_N : SIDE_S;
            u = dy > 0 ? 1 - f : f;
          }
        } else if (dx !== 0) {
          tt = (cx + 0.5 - ox) / dx;
          const f = oy + tt * dy - cy;
          side = dx > 0 ? SIDE_W : SIDE_E;
          u = dx > 0 ? f : 1 - f;
        }
        if (tt > 1e-9 && tt >= t && tt <= tExit && tt <= maxDist && tw.open < 1) {
          u = u < 0 ? 0 : u > 1 ? 1 : u;
          const k = out.n++;
          out.dist[k] = tt;
          out.u[k] = u;
          out.side[k] = side;
          out.cx[k] = cx;
          out.cy[k] = cy;
          out.mat[k] = tw.material;
          out.thin[k] = ti - 1;
          const stack = stacks[tw.material];
          const see = tw.open > 0 || !stack || stack.see[texelColumn(u)] === 1;
          if (!see || out.n >= MAX_HITS) return out.n;
        }
      }
    }
    // step to the next cell
    let xSide: boolean;
    if (sideX < sideY) {
      t = sideX;
      sideX += deltaX;
      cx += stepX;
      xSide = true;
    } else {
      t = sideY;
      sideY += deltaY;
      cy += stepY;
      xSide = false;
    }
    if (!(t <= maxDist)) break;
    if (cx < 0 || cy < 0 || cx >= w || cy >= h) {
      // outside: stop once the ray can no longer enter the map
      if ((cx < 0 && stepX <= 0) || (cx >= w && stepX >= 0) || (cy < 0 && stepY <= 0) || (cy >= h && stepY >= 0)) break;
      continue;
    }
    const m = walls[cy * w + cx]!;
    if (m === 0) continue;
    let u: number;
    let side: number;
    if (xSide) {
      const hy = oy + t * dy;
      const f = hy - Math.floor(hy);
      side = stepX > 0 ? SIDE_W : SIDE_E;
      u = stepX > 0 ? f : 1 - f;
    } else {
      const hx = ox + t * dx;
      const f = hx - Math.floor(hx);
      side = stepY > 0 ? SIDE_N : SIDE_S;
      u = stepY > 0 ? 1 - f : f;
    }
    const k = out.n++;
    out.dist[k] = t;
    out.u[k] = u;
    out.side[k] = side;
    out.cx[k] = cx;
    out.cy[k] = cy;
    out.mat[k] = m;
    out.thin[k] = -1;
    const stack = stacks[m];
    if (!stack || stack.see[texelColumn(u)] === 0 || out.n >= MAX_HITS) break;
  }
  return out.n;
}

/** Ray direction through the centre of screen column `sx` (unit component along the camera's forward axis). */
export function columnDir(view: FpView, sx: number): { dx: number; dy: number } {
  const k = (sx + 0.5 - view.w / 2) / view.focal;
  return { dx: view.fx + view.rx * k, dy: view.fy + view.ry * k };
}

// ---- convenience API (allocating; tests, picking, fx) ---------------------------------------------------------

export interface FpHit {
  /** distance along the ray (perpendicular depth for camera column rays) */
  dist: number;
  side: WallSide;
  /** the cell that owns the wall */
  cx: number;
  cy: number;
  /** 0..1 across the face, left → right as seen from outside */
  u: number;
  /** wall material id */
  material: number;
  /** set when the hit is a thin wall (door / gate) */
  thin?: FpThinWall;
  /** the ray continued past this hit (see-through texel column or a partly open door) */
  seeThrough: boolean;
}

const scratch = createHitBuffer();

/** All hits of a ray, nearest first (see `castRay`). */
export function castRayHits(map: FpMap, ox: number, oy: number, dx: number, dy: number, maxDist?: number): FpHit[] {
  const n = castRay(map, compileFpMap(map), ox, oy, dx, dy, scratch, maxDist);
  const cm = compileFpMap(map);
  const hits: FpHit[] = [];
  for (let k = 0; k < n; k++) {
    const ti = scratch.thin[k]!;
    const thin = ti >= 0 ? map.thinWalls[ti] : undefined;
    const stack = cm.stacks[scratch.mat[k]!];
    const hit: FpHit = {
      dist: scratch.dist[k]!,
      side: SIDE_NAMES[scratch.side[k]!]!,
      cx: scratch.cx[k]!,
      cy: scratch.cy[k]!,
      u: scratch.u[k]!,
      material: scratch.mat[k]!,
      seeThrough: (thin !== undefined && thin.open > 0) || !stack || stack.see[texelColumn(scratch.u[k]!)] === 1,
    };
    if (thin) hit.thin = thin;
    hits.push(hit);
  }
  return hits;
}

/** Hits of the camera ray through screen column `sx` (0 … FP_W − 1); `dist` is the perpendicular depth. */
export function castColumn(map: FpMap, camera: FpCamera, sx: number): FpHit[] {
  const view = viewOf(camera);
  const { dx, dy } = columnDir(view, sx);
  return castRayHits(map, camera.x, camera.y, dx, dy);
}

/** Screen column whose ray points along the camera axis (the view centre lies between FP_W/2 − 1 and FP_W/2). */
export const CENTER_COLUMN = FP_W / 2;
/** Lateral world offset per screen pixel at depth 1. */
export const PX_AT_1 = 1 / FP_FOCAL;
