// Drawing helpers for rig parts (reference implementations for art-actors).

import type { PixelBuffer } from '../buffer';
import { tone, type Material } from '../materials';
import { ramp, type RampName } from '../palette';
import { rotate, type BoneXf } from '../rig';

/** World position of a point given in the bone's REST space relative to its joint (dx forward, dy down). */
export function pt(b: BoneXf, dx: number, dy: number): [number, number] {
  const [x, y] = rotate([dx, dy], b.delta);
  return [b.x0 + x, b.y0 + y];
}

/** World position `along` px down the bone, `side` px to its (rest-space) forward side. */
export function along(b: BoneXf, dist: number, side = 0): [number, number] {
  const ux = (b.x1 - b.x0) / (b.len || 1);
  const uy = (b.y1 - b.y0) / (b.len || 1);
  // perpendicular that points "forward" (+x) for a bone pointing down
  const px = uy;
  const py = -ux;
  return [b.x0 + ux * dist + px * side, b.y0 + uy * dist + py * side];
}

/** A limb segment along a bone: tapered capsule shaded with a material (shift < 0 = far side, darker), optionally offset `side` px across the bone (twin bones). */
export function limb(
  g: PixelBuffer,
  b: BoneXf,
  r0: number,
  r1: number,
  m: Material,
  light: readonly [number, number],
  shift = 0,
  from = 0,
  to = b.len,
  side = 0,
): void {
  const [x0, y0] = along(b, from, side);
  const [x1, y1] = along(b, to, side);
  const mm = shift ? { ...m, base: m.base + shift } : m;
  g.capsule(x0, y0, x1, y1, r0, r1, (s, _t, x, y) => tone(mm, s, x, y), light);
}

export interface BladeOptions {
  /** distance along the bone where the blade starts / ends */
  from: number;
  to: number;
  /** half-width at t (0 base .. 1 tip) */
  width: (t: number) => number;
  /** edge side: +1 = the bone's forward side, -1 = back side */
  edgeSide?: 1 | -1;
  ramp?: RampName;
  /** saw teeth on the spine every n px */
  teeth?: number;
  /** 0..1 how far blood climbs from the tip along the edge */
  blood?: number;
  /** pixel-noise seed for nicks and rust */
  rust?: number;
  seed?: number;
}

/** Procedural blade along a bone: bright cutting edge, mid flat, dark spine, optional saw teeth and gore. */
export function drawBlade(g: PixelBuffer, b: BoneXf, o: BladeOptions): void {
  const r = o.ramp ?? 'steel';
  const edge = o.edgeSide ?? 1;
  const len = o.to - o.from;
  const steps = Math.ceil(len * 2);
  const seen = new Set<number>();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const d = o.from + len * t;
    const hw = o.width(t);
    for (let s = -hw - 0.5; s <= hw + 0.5; s += 0.5) {
      if (Math.abs(s) > hw + 0.01) continue;
      const [x, y] = along(b, d, s);
      const px = Math.floor(x);
      const py = Math.floor(y);
      const key = py * 4096 + px;
      if (seen.has(key)) continue;
      seen.add(key);
      const side = (s * edge) / Math.max(hw, 0.5); // +1 at the cutting edge
      let c: number;
      if (side > 0.55) c = ramp(r, 7);
      else if (side > 0.1) c = ramp(r, 5);
      else if (side > -0.5) c = ramp(r, 4);
      else c = ramp(r, 2);
      if (o.rust && hashPix(px, py, o.seed ?? 0) < o.rust) c = side > 0 ? ramp('rust', 4) : ramp('rust', 3);
      if (o.blood && t > 1 - o.blood && side > -0.2 && hashPix(px, py, (o.seed ?? 0) + 9) < 0.75) {
        c = side > 0.55 ? ramp('blood', 5) : ramp('blood', 3);
      }
      g.plot(px, py, c);
    }
    if (o.teeth && i % (o.teeth * 2) === 0 && t > 0.05 && t < 0.97) {
      const [x, y] = along(b, d, -(hw + 1) * edge);
      g.plot(Math.floor(x), Math.floor(y), ramp(r, 3));
    }
  }
}

function hashPix(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Fill a polygon given in a bone's rest space. */
export function bonePolygon(g: PixelBuffer, b: BoneXf, pts: readonly (readonly [number, number])[], fill: number | ((x: number, y: number) => number)): void {
  g.fillPolygon(
    pts.map(([dx, dy]) => pt(b, dx, dy)),
    fill,
  );
}
