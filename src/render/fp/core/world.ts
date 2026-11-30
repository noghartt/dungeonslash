// World rasteriser: textured walls (column by column, from the raycast hit lists) and floor / ceiling casting (row by
// row) into the G-buffer. Front to back: a pixel is written once, by the nearest opaque texel, so see-through
// texels of gates and tracery show the walls, floors and ceilings behind them.

import { TEX, wallKey, type FpDecals } from '../types';
import type { FpView } from './camera';
import { FAR_DEPTH, FP_GLOW, NC_CEILING, NC_FLOOR, type FpGBuffer } from './gbuffer';
import type { FpCompiledMap, FpMap } from './map';
import { SIDE_NAMES, castRay, type FpHitBuffer } from './raycast';

/**
 * Cast one ray per screen column and draw the wall slices. Vertical mapping: the wall spans z 0 … ceilingHeight on
 * screen and samples the material's tile stack (row 0 = z wallHeight), so any wall height and horizon row map
 * texel-exactly. A partly open door is shifted up by `open · ceilingHeight`. Wall decals (TEX wide, wallHeight·TEX
 * tall, texel (0,0) = top-left of the face seen from outside) replace the texture where they are opaque.
 */
export function rasterWalls(
  g: FpGBuffer,
  map: FpMap,
  cm: FpCompiledMap,
  view: FpView,
  decals: FpDecals | undefined,
  hits: FpHitBuffer,
  rayDx: Float64Array,
  rayDy: Float64Array,
): void {
  // imported constants are copied to locals: hot loops must not go through module bindings
  const T = TEX;
  const W = g.w;
  const H = g.h;
  const alb = g.albedo.data;
  const depth = g.depth;
  const nrm = g.normal;
  const emi = g.emissive;
  const colDepth = g.columnDepth;
  const act = g.actor;
  const GLOW = FP_GLOW;
  let gy0 = H;
  let gy1 = -1;
  const wallH = map.wallHeight;
  const top = Math.min(map.ceilingHeight, wallH);
  const eye = view.eye;
  const hor = view.horizon;
  const focal = view.focal;
  const wallDecals = decals?.wall && decals.wall.size > 0 ? decals.wall : undefined;
  const underWalls = decals?.under?.wall && decals.under.wall.size > 0 ? decals.under.wall : undefined;
  const soft = decals?.soft === true;
  let lastCx = -1;
  let lastCy = -1;
  let lastSide = -1;
  let dec: Uint32Array | null = null;
  let decH = 0;
  let und: Uint32Array | null = null;
  let undH = 0;
  const FAR = FAR_DEPTH;
  for (let x = 0; x < W; x++) {
    const n = castRay(map, cm, view.x, view.y, rayDx[x]!, rayDy[x]!, hits);
    let closed = FAR;
    for (let k = 0; k < n; k++) {
      const stack = cm.stacks[hits.mat[k]!];
      if (!stack) continue;
      let d = hits.dist[k]!;
      if (d < 1e-4) d = 1e-4;
      const ti = hits.thin[k]!;
      const open = ti >= 0 ? map.thinWalls[ti]!.open : 0;
      const zBot = open > 0 ? open * top : 0;
      const scale = focal / d;
      let ucol = (hits.u[k]! * T) | 0;
      if (ucol >= T) ucol = T - 1;
      if (open <= 0 && stack.see[ucol] === 0) closed = d;
      let y0 = Math.ceil(hor - (top - eye) * scale - 0.5);
      let y1 = Math.ceil(hor + (eye - zBot) * scale - 0.5) - 1;
      if (y0 < 0) y0 = 0;
      if (y1 > H - 1) y1 = H - 1;
      if (y1 < y0) continue;
      const side = hits.side[k]!;
      if (wallDecals || underWalls) {
        const cx = hits.cx[k]!;
        const cy = hits.cy[k]!;
        if (cx !== lastCx || cy !== lastCy || side !== lastSide) {
          lastCx = cx;
          lastCy = cy;
          lastSide = side;
          const key = wallKey(cx, cy, SIDE_NAMES[side]!);
          const buf = wallDecals?.get(key);
          dec = buf && buf.w === T ? buf.data : null;
          decH = buf ? buf.h : 0;
          const ub = underWalls?.get(key);
          und = ub && ub.w === T ? ub.data : null;
          undH = ub ? ub.h : 0;
        }
      }
      const data = stack.data;
      const em = stack.emissive;
      const glows = stack.glow;
      const maxV = stack.h - 1;
      const dv = T / scale;
      const near = soft && dec !== null && d < DECAL_NEAR;
      const fu = hits.u[k]! * T - ucol;
      // texel row (from the top of the stack) at the centre of screen row y0
      let v = (wallH + zBot - eye - (hor - (y0 + 0.5)) / scale) * T;
      let i = y0 * W + x;
      for (let y = y0; y <= y1; y++, i += W, v += dv) {
        if (alb[i] !== 0) continue;
        let vi = v | 0;
        if (vi > maxV) vi = maxV;
        else if (vi < 0) vi = 0;
        const t = vi * T + ucol;
        let c = data[t]!;
        if (c >>> 24 === 0) continue;
        let e = em !== null ? em[t]! : 0;
        if (und !== null && vi < undH) {
          const uc = und[t]!;
          if (uc >>> 24 !== 0) {
            c = uc;
            e = 0;
          }
        }
        if (dec !== null && vi < decH) {
          const dc = dec[t]!;
          if (dc >>> 24 !== 0 && !(near && decalEdge(dec, T, decH, ucol, vi, fu, v - vi))) {
            c = dc;
            e = 0;
          }
        }
        alb[i] = c | 0xff000000;
        depth[i] = d;
        nrm[i] = side;
        emi[i] = e;
        // assets v2: a painted tile's emissive texel throws the halo of fp/core glow
        if (e !== 0 && glows) {
          act[i] = GLOW;
          if (y < gy0) gy0 = y;
          if (y > gy1) gy1 = y;
        }
      }
    }
    colDepth[x] = closed;
  }
  noteGlow(g, gy0, gy1);
}

/** Distance (cells) under which a decal texel is big enough on screen to show its square: its edges are worked. */
const DECAL_NEAR = 2.8;

/**
 * Close to the eye a decal texel is several pixels wide, and a splash of blood shows as squares. So the EDGE of a
 * decal is worked where it is seen magnified: an exposed corner of a texel is rounded off and an exposed side gets
 * an uneven bite (by a hash of the texel, so it does not swim), which turns stair-steps into the irregular lip of
 * a stain. Only pixels of set texels are dropped, never added; the inside of a pool is untouched.
 * `fu`, `fv`: where the pixel falls inside the texel (0..1).
 */
function decalEdge(dec: Uint32Array, w: number, h: number, tx: number, ty: number, fu: number, fv: number): boolean {
  const left = fu < 0.5;
  const up = fv < 0.5;
  const nx = left ? tx - 1 : tx + 1;
  const ny = up ? ty - 1 : ty + 1;
  // beyond the buffer counts as stained: the seam between two faces must not grow a lip
  const openX = nx >= 0 && nx < w && dec[ty * w + nx]! >>> 24 === 0;
  const openY = ny >= 0 && ny < h && dec[ny * w + tx]! >>> 24 === 0;
  if (!openX && !openY) return false;
  const ax = left ? fu : 1 - fu;
  const ay = up ? fv : 1 - fv;
  const k = ((Math.imul(tx, 73856093) ^ Math.imul(ty, 19349663)) >>> 8) & 255;
  if (openX && openY) {
    const rx = 0.5 - ax;
    const ry = 0.5 - ay;
    const r = 0.36 + (k / 255) * 0.12;
    return rx * rx + ry * ry > r * r;
  }
  const bite = 0.06 + (k / 255) * 0.24;
  return openX ? ax < bite : ay < bite;
}

/**
 * Floor and ceiling casting: every pixel the walls left empty gets the floor (below the horizon) or the ceiling
 * (above it) of the cell it looks at, perspective-correct, one world-space span per screen row. The floor decal
 * buffer (map.w·TEX × map.h·TEX) replaces the floor texel where it is opaque. Pixels that look at nothing (outside
 * the map, cells without a floor / ceiling material) stay void.
 */
export function rasterFlats(g: FpGBuffer, map: FpMap, cm: FpCompiledMap, view: FpView, decals: FpDecals | undefined, rayDx: Float64Array, rayDy: Float64Array): void {
  const W = g.w;
  const H = g.h;
  const alb = g.albedo.data;
  const depth = g.depth;
  const nrm = g.normal;
  const emi = g.emissive;
  const mw = map.w;
  const mh = map.h;
  const eye = view.eye;
  const hor = view.horizon;
  const focal = view.focal;
  const ceilH = Math.min(map.ceilingHeight, map.wallHeight);
  const flats = cm.flats;
  const flatEm = cm.flatEmissive;
  const flatGlow = cm.flatGlow;
  const act = g.actor;
  const GLOW = FP_GLOW;
  let gy0 = H;
  let gy1 = -1;
  const T = TEX;
  const FAR = FAR_DEPTH;
  const floorDecal = decals?.floor && decals.floor.w === mw * T && decals.floor.h === mh * T ? decals.floor.data : null;
  const underFloor = decals?.under?.floor && decals.under.floor.w === mw * T && decals.under.floor.h === mh * T ? decals.under.floor.data : null;
  const soft = decals?.soft === true;
  const decW = mw * T;
  const decH = mh * T;
  const floorCells = map.floors;
  const ceilCells = map.ceilings;
  const dx0 = rayDx[0]!;
  const dy0 = rayDy[0]!;
  const ddx = W > 1 ? rayDx[1]! - dx0 : 0;
  const ddy = W > 1 ? rayDy[1]! - dy0 : 0;
  for (let y = 0; y < H; y++) {
    const row = y * W;
    const off = y + 0.5 - hor;
    const isFloor = off > 0;
    const height = isFloor ? eye : ceilH - eye;
    const a = isFloor ? off : -off;
    if (a < 1e-6 || height <= 0) {
      for (let x = 0; x < W; x++) if (alb[row + x] === 0) depth[row + x] = FAR;
      continue;
    }
    const d = (height * focal) / a;
    const wx0 = view.x + d * dx0;
    const wy0 = view.y + d * dy0;
    const sx = d * ddx;
    const sy = d * ddy;
    const cells = isFloor ? floorCells : ceilCells;
    const cls = isFloor ? NC_FLOOR : NC_CEILING;
    const decal = isFloor ? floorDecal : null;
    const under = isFloor ? underFloor : null;
    const near = soft && d < DECAL_NEAR;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      if (alb[i] !== 0) continue;
      const wx = wx0 + x * sx;
      const wy = wy0 + x * sy;
      const cx = Math.floor(wx);
      const cy = Math.floor(wy);
      if (cx < 0 || cy < 0 || cx >= mw || cy >= mh) {
        depth[i] = FAR;
        continue;
      }
      const m = cells[cy * mw + cx]!;
      const tex = flats[m];
      if (!tex) {
        depth[i] = FAR;
        continue;
      }
      const tx = ((wx - cx) * T) | 0;
      const ty = ((wy - cy) * T) | 0;
      const t = ty * T + tx;
      let c = tex[t]!;
      let e = 0;
      const fe = flatEm[m];
      if (fe) e = fe[t]!;
      if (under !== null) {
        const uc = under[(cy * T + ty) * decW + cx * T + tx]!;
        if (uc >>> 24 !== 0) {
          c = uc;
          e = 0;
        }
      }
      if (decal !== null) {
        const gx = cx * T + tx;
        const gy = cy * T + ty;
        const dc = decal[gy * decW + gx]!;
        if (dc >>> 24 !== 0 && !(near && decalEdge(decal, decW, decH, gx, gy, (wx - cx) * T - tx, (wy - cy) * T - ty))) {
          c = dc;
          e = 0;
        }
      }
      if (c >>> 24 === 0) {
        depth[i] = FAR;
        continue;
      }
      alb[i] = c | 0xff000000;
      depth[i] = d;
      nrm[i] = cls;
      emi[i] = e;
      if (e !== 0 && flatGlow[m] !== 0) {
        act[i] = GLOW;
        if (y < gy0) gy0 = y;
        if (y > gy1) gy1 = y;
      }
    }
  }
  noteGlow(g, gy0, gy1);
}

/** Widen the G-buffer's rows of glowing emissives by `y0..y1` (nothing when y1 < y0). */
function noteGlow(g: FpGBuffer, y0: number, y1: number): void {
  if (y1 < y0) return;
  if (g.glowY0 > g.glowY1) {
    g.glowY0 = y0;
    g.glowY1 = y1;
  } else {
    if (y0 < g.glowY0) g.glowY0 = y0;
    if (y1 > g.glowY1) g.glowY1 = y1;
  }
}
