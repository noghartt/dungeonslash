// Placeholder first-person backdrop for the HUD catalog: a dark stone corridor in one-point perspective made of
// palette colours with Bayer dithering (walls, flagstones, a vault, a warm torch pool), optionally with dim enemy
// silhouettes at the four rank distances. Not the real renderer: it only gives the overlays something to sit on.

import { PixelBuffer } from '../../pixel/buffer';
import { bayer4, bayer8 } from '../../pixel/dither';
import { PAL } from '../../pixel/palette';
import { noise3 } from '../../pixel/prng';
import { EYE_HEIGHT, FP_FOCAL, FP_H, FP_W, HORIZON_Y, HUMAN_HEIGHT, RANK_DIST, RANK_LANE } from '../types';
import { clamp } from './paint';

const S = PAL.stone;
const B = PAL.bone;
const R = PAL.rust;

/** Light at a world depth z and lateral u (0..1), from a torch near the left and the hero's light. */
function light(z: number, u: number, level: number): number {
  const hero = level * clamp(1.4 / (0.6 + z), 0, 1.2);
  const torch = level > 0.3 ? 0.9 * Math.exp(-((z - 2.2) ** 2) / 1.2 - (u * 2.2) ** 2) : 0;
  return clamp(hero * 0.5 + torch * 0.75 + 0.06, 0, 1.2);
}

/** Ramp step for a stone surface of brightness v (0..1.3) with a dithered edge, warm hop in hot light. */
function stoneAt(v: number, x: number, y: number, hot: boolean): number {
  const steps = [S[1]!, S[2]!, S[3]!, S[4]!, S[5]!, S[6]!, S[7]!];
  const i = clamp(Math.floor(v * 4.6 + bayer4(x, y)), 0, 6);
  if (hot && i >= 4) return [B[1]!, B[2]!, B[3]!][i - 4]!;
  return steps[i]!;
}

export interface BackdropOptions {
  /** 0..1 light level (the hero light and the torch) */
  light?: number;
  /** dim enemy silhouettes at the rank distances (battle) */
  enemies?: number;
}

export function corridorBackdrop(opts: BackdropOptions = {}): PixelBuffer {
  const level = opts.light ?? 0.8;
  const g = new PixelBuffer(FP_W, FP_H);
  const cx = FP_W / 2;
  const wallHalf = 0.5; // corridor half width (world units)
  const ceil = 0.75; // ceiling height above the eye
  for (let y = 0; y < FP_H; y++) {
    for (let x = 0; x < FP_W; x++) {
      const dx = (x + 0.5 - cx) / FP_FOCAL;
      const dy = (y + 0.5 - HORIZON_Y) / FP_FOCAL;
      // depth where the ray hits each surface
      const zWall = Math.abs(dx) > 1e-4 ? wallHalf / Math.abs(dx) : 1e9;
      const zFloor = dy > 1e-4 ? EYE_HEIGHT / dy : 1e9;
      const zCeil = dy < -1e-4 ? ceil / -dy : 1e9;
      const z = Math.min(zWall, zFloor, zCeil, 9);
      const u = (dx * z) / 1;
      let c: number;
      if (z >= 9) {
        c = bayer8(x, y) < 0.3 ? S[0]! : S[1]!;
      } else if (z === zWall) {
        // ashlar wall: courses 0.25 high, blocks 0.4 long
        const h = EYE_HEIGHT - dy * z;
        const course = Math.floor(h / 0.18);
        const along = z + (course % 2) * 0.2;
        const joint = Math.abs(h / 0.18 - Math.round(h / 0.18)) < 0.03 * (3 / z) + 0.02 || Math.abs(along / 0.4 - Math.round(along / 0.4)) < 0.025 * (3 / z) + 0.01;
        const v = light(z, dx > 0 ? 0.3 : -0.25, level) * (dx > 0 ? 0.85 : 1) - (joint ? 0.25 : 0) + (noise3(course, Math.floor(along / 0.4), 3) - 0.5) * 0.12;
        c = stoneAt(v, x, y, dx < 0 && z > 1.4 && z < 3.2 && level > 0.3 && !joint);
      } else if (z === zFloor) {
        const fx = u + 10;
        const fz = z;
        const joint = Math.abs(fx / 0.33 - Math.round(fx / 0.33)) < 0.04 || Math.abs(fz / 0.33 - Math.round(fz / 0.33)) < 0.04 * (1 + 2 / fz);
        const v = light(z, u, level) * 0.8 - (joint ? 0.22 : 0) + (noise3(Math.floor(fx / 0.33), Math.floor(fz / 0.33), 5) - 0.5) * 0.1;
        c = stoneAt(v, x, y, false);
        // old blood seeping between the stones
        if (joint && noise3(Math.floor(fx / 0.33), Math.floor(fz / 0.33), 9) < 0.18) c = PAL.blood[1]!;
      } else {
        const rib = Math.abs(z / 0.5 - Math.round(z / 0.5)) < 0.05;
        const v = light(z, u, level) * 0.55 + (rib ? 0.12 : 0);
        c = stoneAt(v, x, y, false);
      }
      // fog toward the far dark
      const fog = clamp((z - 3.5) / 5, 0, 1);
      if (fog > bayer4(x, y)) c = fog > 0.6 ? S[1]! : S[2]!;
      g.set(x, y, c);
    }
  }
  // the torch on the left wall (sconce + flame)
  if (level > 0.3) {
    const z = 2.2;
    const sx = Math.round(cx - (wallHalf / z) * FP_FOCAL) + 3;
    const sy = Math.round(HORIZON_Y - (0.15 / z) * FP_FOCAL);
    g.fillRect(sx - 1, sy, 3, 8, R[2]!);
    g.fillRect(sx - 3, sy + 7, 7, 2, PAL.steel[3]!);
    g.fillPolygon([[sx - 3, sy], [sx, sy - 11], [sx + 3, sy]], (px, py) => (py > sy - 3 ? PAL.gold[5]! : py > sy - 7 ? PAL.gold[6]! : PAL.gold[7]!));
  }
  // dim enemy silhouettes at their rank positions (the plates float above them)
  const n = opts.enemies ?? 0;
  for (let r = n - 1; r >= 0; r--) {
    const d = RANK_DIST[r]!;
    const sc = FP_FOCAL / d;
    const ex = Math.round(cx + RANK_LANE[r]! * sc);
    const feet = Math.round(HORIZON_Y + EYE_HEIGHT * sc);
    const hgt = Math.round(HUMAN_HEIGHT * sc);
    silhouette(g, ex, feet, hgt, r);
  }
  return g;
}

/** A dim humanoid silhouette: hunched, ink body with a cold bone rim and two teal eyes. */
function silhouette(g: PixelBuffer, cx: number, feet: number, h: number, r: number): void {
  const head = h * 0.065;
  const hy = feet - h + head;
  const body = (x: number, y: number): boolean => {
    const t = (feet - y) / h; // 0 feet .. 1 crown
    if (t < 0 || t > 1) return false;
    const u = (x - cx) / h;
    const au = Math.abs(u);
    if (Math.hypot(u / 0.05, (y - hy) / h / 0.068) < 1) return true; // head
    if (t > 0.84 && t <= 0.87) return au < 0.025; // neck
    if (t > 0.5 && t <= 0.84) {
      const half = 0.1 + (t - 0.5) * 0.12 - (t > 0.8 ? (t - 0.8) * 1.5 : 0); // torso widens to the shoulders
      if (au < half) return true;
      // arms hanging a little apart from the body
      return t > 0.42 && au > half + 0.012 && au < half + 0.045 && t < 0.82;
    }
    if (t > 0.42 && t <= 0.5) return au < 0.1 || (au > 0.112 && au < 0.145); // hips + hands
    return au > 0.012 && au < 0.075 && !(au > 0.012 && au < 0.02 && t < 0.05); // legs
  };
  const col = [S[2]!, S[1]!, S[1]!, S[0]!][r]!;
  const rim = [S[5]!, S[4]!, S[4]!, S[3]!][r]!;
  for (let y = Math.round(feet - h - 2); y <= feet; y++) {
    for (let x = Math.round(cx - h * 0.35); x <= Math.round(cx + h * 0.35); x++) {
      if (!body(x, y)) continue;
      g.set(x, y, !body(x - 1, y) || !body(x, y - 1) ? rim : col);
    }
  }
  const ey = Math.round(hy);
  const ew = Math.max(1, Math.round(h * 0.014));
  g.fillRect(Math.round(cx - h * 0.025) - ew + 1, ey, ew, ew, PAL.teal[7]!);
  g.fillRect(Math.round(cx + h * 0.02), ey, ew, ew, PAL.teal[6]!);
}
