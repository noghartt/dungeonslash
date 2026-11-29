// Camera of the first-person view: a position on the grid, a yaw angle, an eye height and a horizon row (pitch as a
// y-shear, so walls stay vertical). Angle 0 looks east (+x); angles grow clockwise on the map as drawn (π/2 looks
// south, +y). The projection is the classic raycaster one: depth = distance perpendicular to the camera plane.
//
//   screen x = W/2 + FP_FOCAL · lateral / depth          (lateral: + = right of the view axis)
//   screen y = horizon + FP_FOCAL · (eye − z) / depth     (z: height above the floor)
//
// Pixel (px, py) covers screen [px, px+1) × [py, py+1); rays go through pixel centres.

import { EYE_HEIGHT, FP_FOCAL, FP_H, FP_W, HORIZON_Y } from '../types';

export interface FpCamera {
  x: number;
  y: number;
  /** yaw in radians: 0 = east (+x), π/2 = south (+y) */
  angle: number;
  /** eye height above the floor (default EYE_HEIGHT) */
  eye?: number;
  /** screen row of the horizon (default HORIZON_Y) */
  horizon?: number;
  /**
   * screen column of the view axis for `project` / `unproject` (default FP_W / 2). The renderer itself always
   * centres on its own buffer; a frame of another width (the game's 640 × 360) says so here so plates and effects
   * pinned with `project` land where the renderer draws.
   */
  cx?: number;
}

/** Compass angles for grid crawling. */
export const FACING = { e: 0, s: Math.PI / 2, w: Math.PI, n: -Math.PI / 2 } as const;

/** Nothing nearer than this (world units) is drawn. */
export const NEAR = 0.05;

/** The camera with its basis vectors resolved (what the render passes use). */
export interface FpView {
  x: number;
  y: number;
  eye: number;
  horizon: number;
  /** forward unit vector */
  fx: number;
  fy: number;
  /** right unit vector */
  rx: number;
  ry: number;
  w: number;
  h: number;
  focal: number;
}

export function viewOf(camera: FpCamera, w = FP_W, h = FP_H, into?: FpView): FpView {
  const fx = Math.cos(camera.angle);
  const fy = Math.sin(camera.angle);
  const v = into ?? ({} as FpView);
  v.x = camera.x;
  v.y = camera.y;
  v.eye = camera.eye ?? EYE_HEIGHT;
  v.horizon = camera.horizon ?? HORIZON_Y;
  // snap the axis-aligned cases so grid-crawler views are exactly symmetric
  v.fx = Math.abs(fx) < 1e-12 ? 0 : fx;
  v.fy = Math.abs(fy) < 1e-12 ? 0 : fy;
  v.rx = -v.fy;
  v.ry = v.fx;
  v.w = w;
  v.h = h;
  v.focal = FP_FOCAL;
  return v;
}

export interface FpScreenPoint {
  /** continuous screen coordinates (pixel = floor) */
  sx: number;
  sy: number;
  /** depth: distance perpendicular to the camera plane (compare with the G-buffer depth) */
  d: number;
}

/** Project a world point to the screen; null when it is behind the camera (depth < NEAR). May lie off-screen. */
export function project(worldX: number, worldY: number, worldZ: number, camera: FpCamera): FpScreenPoint | null {
  const fx = Math.cos(camera.angle);
  const fy = Math.sin(camera.angle);
  const dx = worldX - camera.x;
  const dy = worldY - camera.y;
  const d = dx * fx + dy * fy;
  if (d < NEAR) return null;
  const lat = -dx * fy + dy * fx;
  const k = FP_FOCAL / d;
  return { sx: (camera.cx ?? FP_W / 2) + lat * k, sy: (camera.horizon ?? HORIZON_Y) + ((camera.eye ?? EYE_HEIGHT) - worldZ) * k, d };
}

/** World point seen at screen (sx, sy) at depth d (the inverse of `project`). */
export function unproject(sx: number, sy: number, d: number, camera: FpCamera): { x: number; y: number; z: number } {
  const fx = Math.cos(camera.angle);
  const fy = Math.sin(camera.angle);
  const lat = ((sx - (camera.cx ?? FP_W / 2)) * d) / FP_FOCAL;
  return {
    x: camera.x + fx * d - fy * lat,
    y: camera.y + fy * d + fx * lat,
    z: (camera.eye ?? EYE_HEIGHT) - ((sy - (camera.horizon ?? HORIZON_Y)) * d) / FP_FOCAL,
  };
}

/** A point `forward` cells ahead of the camera and `right` cells to its right (battle ranks: RANK_DIST / RANK_LANE). */
export function ahead(camera: FpCamera, forward: number, right = 0): { x: number; y: number } {
  const fx = Math.cos(camera.angle);
  const fy = Math.sin(camera.angle);
  return { x: camera.x + fx * forward - fy * right, y: camera.y + fy * forward + fx * right };
}
