// The G-buffer of one first-person frame: what every pixel shows (fully lit albedo), how far it is (depth
// perpendicular to the camera plane), which way it faces (a normal class) and the emissive / actor masks. The
// lighting, fog and the fx / HUD layers read it; the world position of a pixel is `unproject(x + .5, y + .5, depth)`.

import { PixelBuffer } from '../../pixel/buffer';
import { FP_H, FP_W } from '../types';

/** Normal classes (1–4 match the raycast SIDE_* codes). */
export const NC_VOID = 0;
export const NC_WALL_N = 1;
export const NC_WALL_S = 2;
export const NC_WALL_E = 3;
export const NC_WALL_W = 4;
export const NC_FLOOR = 5;
export const NC_CEILING = 6;
export const NC_BILLBOARD = 7;

/** Depth written where nothing was drawn (void). */
export const FAR_DEPTH = 1e9;

export interface FpGBuffer {
  w: number;
  h: number;
  /** fully lit palette colours; alpha 0 = void (nothing there) */
  albedo: PixelBuffer;
  /** per pixel: distance perpendicular to the camera plane (world units); FAR_DEPTH for void */
  depth: Float32Array;
  /** per pixel: NC_* */
  normal: Uint8Array;
  /** per pixel: 1 = left unlit (flames, eyes, glass) */
  emissive: Uint8Array;
  /** per pixel: 1 = actor (gets the actor light floor) */
  actor: Uint8Array;
  /** per column: depth of the opaque wall that ends the column's ray (FAR_DEPTH when the ray left the map) */
  columnDepth: Float32Array;
}

export function createGBuffer(w = FP_W, h = FP_H): FpGBuffer {
  return {
    w,
    h,
    albedo: new PixelBuffer(w, h),
    depth: new Float32Array(w * h),
    normal: new Uint8Array(w * h),
    emissive: new Uint8Array(w * h),
    actor: new Uint8Array(w * h),
    columnDepth: new Float32Array(w),
  };
}

export function clearGBuffer(g: FpGBuffer): void {
  g.albedo.data.fill(0);
  g.normal.fill(0);
  g.emissive.fill(0);
  g.actor.fill(0);
}
