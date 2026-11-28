// World-space lighting of the first-person G-buffer (STYLE.md §5, ART_DIRECTION §7 moved from screen space into the
// world): every light is a point (x, y, z) with a radius in cells. Per pixel
//
//   light = ambient + Σ_lights  colour · intensity · stepped( falloff(dist / radius) · facing · shadow ) 
//
// where `stepped` quantises into 6–7 bands whose edges are broken up with a screen-space 4×4 Bayer pattern (the same
// look as LightMap.stepped in src/render/pixel/light.ts) — but because `dist` is measured in the world, a torch pool
// lies flat on the floor, climbs the walls and wraps round corners. `facing` depends on the pixel's normal class:
// walls facing away from the light get nothing, grazing walls and floors get less, billboards are wrapped so actors
// stay readable. `shadow` is a cheap exact-on-the-grid visibility test against a 1-D shadow map of the walls around
// each light (pillars and corners cast hard shadows; gates and open doors do not).
//
// The result is written into a per-pixel RGB multiplier buffer (a LightMap's `rgb`), which the frame composer feeds
// to LightMap.apply (the master-palette material-preserving relight).

import { AMBIENT, LIGHT, flickerAt, type RGB } from '../../pixel/light';
import { BAYER4 } from '../../pixel/dither';
import type { FpLight } from '../types';
import { NEAR, type FpCamera, type FpView } from './camera';
import { NC_BILLBOARD, NC_CEILING, NC_FLOOR, NC_WALL_E, NC_WALL_N, NC_WALL_S, NC_WALL_W, type FpGBuffer } from './gbuffer';
import type { FpCompiledMap, FpMap } from './map';
import { castRay, type FpHitBuffer } from './raycast';

/** Optional per-light extras understood by the core (plain FpLights work as they are). */
export interface FpLightEx extends FpLight {
  /** falloff exponent of (1 − dist/radius)^p: higher = tighter hot core (default 1.4) */
  falloff?: number;
  /** false: this light is not blocked by walls (default: blocked when the scene has shadows on) */
  shadow?: boolean;
}

export interface FpLightingOptions {
  /** brightness bands per light (default 6) */
  steps?: number;
  /** width of the dithered zone at band edges, 0 = hard, 1 = dithered everywhere (default 0.25) */
  edge?: number;
  /** walls block light (default true) */
  shadows?: boolean;
}

/** Ambient light for a light-meter value 0..100: pitch black → crypt over 0..40, then steady (cold violet). */
export function ambientFor(light: number): RGB {
  const t = Math.max(0, Math.min(1, light / 40));
  const a = AMBIENT.pitch;
  const b = AMBIENT.crypt;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Radius (cells) of the hero's light for a light-meter value: 1.2 + 4.8·(light/100); 0 at light 0. */
export function heroLightRadius(light: number): number {
  return light <= 0 ? 0 : 1.2 + 4.8 * Math.min(1, light / 100);
}

/**
 * The hero's own light (held torch / lantern): at the camera, a little to the right of and below the eye, with a
 * slow hand sway. Returns null at light 0 (pitch black: no hero light). `color` defaults to LIGHT.torch (pass
 * LIGHT.lantern for the lantern).
 */
export function heroLight(light0to100: number, camera: FpCamera, tMs = 0, color: RGB = LIGHT.torch): FpLightEx | null {
  if (!(light0to100 > 0)) return null;
    const fx = Math.cos(camera.angle);
  const fy = Math.sin(camera.angle);
  const sway = Math.sin(tMs / 900) * 0.015;
  const right = 0.16 + sway;
  const fwd = 0.04;
  const eye = camera.eye ?? 0.5;
  return {
    x: camera.x + fx * fwd - fy * right,
    y: camera.y + fy * fwd + fx * right,
    z: Math.max(0.05, eye - 0.12 + Math.cos(tMs / 700) * 0.008),
    radius: heroLightRadius(light0to100),
    color,
    intensity: 0.75,
    flicker: 0.1,
    seed: 7,
    falloff: 0.8,
    // 0.16 cells from the eye: whatever the camera sees, this light reaches (skip the shadow test)
    shadow: false,
  };
}

// ---- the light pass ---------------------------------------------------------------------------------------------

const FALL_N = 1024;
/** Screen tile size of the light culling grid. */
const TILE = 16;
const SHADOW_BINS = 512;
/** Slack (world units) so a lit wall does not shadow itself. */
const SHADOW_BIAS = 0.04;

/** Facing response per normal class: lit side = A + B·(n·l); lights behind the surface give BACK. */
const FACE_A = new Float32Array(8);
const FACE_B = new Float32Array(8);
const FACE_BACK = new Float32Array(8);
for (const nc of [NC_WALL_N, NC_WALL_S, NC_WALL_E, NC_WALL_W]) {
  FACE_A[nc] = 0.6;
  FACE_B[nc] = 0.4;
}
FACE_A[NC_FLOOR] = 0.55;
FACE_B[NC_FLOOR] = 0.45;
FACE_A[NC_CEILING] = 0.4;
FACE_B[NC_CEILING] = 0.45;
FACE_A[NC_BILLBOARD] = 0.62;
FACE_B[NC_BILLBOARD] = 0.38;
FACE_BACK[NC_BILLBOARD] = 0.5;

/** Reusable state of the light pass (tables, shadow map). */
export interface FpLightScratch {
  fall: Float32Array;
  fallP: number;
  shadow: Float32Array;
  thresholds: Float32Array;
  nx: Float32Array;
  ny: Float32Array;
  nz: Float32Array;
  /** per screen row: (horizon − (y + 0.5)) / focal — world z of a pixel = eye + rowK[y] · depth */
  rowK: Float32Array;
  /** per TILE × TILE screen tile: nearest and farthest depth of its non-void pixels (min > max: all void) */
  tileMin: Float32Array;
  tileMax: Float32Array;
}

export function createLightScratch(w: number, h: number): FpLightScratch {
  const tiles = Math.ceil(w / TILE) * Math.ceil(h / TILE);
  return {
    tileMin: new Float32Array(tiles),
    tileMax: new Float32Array(tiles),
    fall: new Float32Array(FALL_N + 2),
    fallP: -1,
    shadow: new Float32Array(SHADOW_BINS + 2),
    thresholds: new Float32Array(16),
    nx: new Float32Array(8),
    ny: new Float32Array(8),
    nz: new Float32Array(8),
    rowK: new Float32Array(h),
  };
}

/** Squared distance from (lx, ly) to the nearest opaque wall, per pseudo-angle bin (diamond angle, see below). */
function buildShadowMap(map: FpMap, cm: FpCompiledMap, lx: number, ly: number, maxDist: number, hits: FpHitBuffer, out: Float32Array): void {
  for (let j = 0; j <= SHADOW_BINS; j++) {
    // diamond angle a in [0, 4): the direction on the unit L1 circle, monotonic in the true angle
    const a = ((j % SHADOW_BINS) * 4) / SHADOW_BINS;
    let dx: number;
    let dy: number;
    if (a < 1) {
      dx = 1 - a;
      dy = a;
    } else if (a < 2) {
      dx = 1 - a;
      dy = 2 - a;
    } else if (a < 3) {
      dx = a - 3;
      dy = 2 - a;
    } else {
      dx = a - 3;
      dy = a - 4;
    }
    const len = Math.sqrt(dx * dx + dy * dy);
    const n = castRay(map, cm, lx, ly, dx, dy, hits, maxDist / len + 1);
    let far = Infinity;
    if (n > 0) {
      const k = n - 1;
      const ti = hits.thin[k]!;
      const stack = cm.stacks[hits.mat[k]!];
      const ucol = Math.min(63, (hits.u[k]! * 64) | 0);
      const opaque = stack !== null && stack !== undefined && stack.see[ucol] === 0 && (ti < 0 || map.thinWalls[ti]!.open <= 0);
      if (opaque) {
        const e = hits.dist[k]! * len + SHADOW_BIAS;
        far = e * e;
      }
    }
    out[j] = far;
  }
  out[SHADOW_BINS + 1] = out[1]!;
}

/**
 * Fill `rgb` (w·h·3 multipliers) with ambient + the stepped world-space lights for the G-buffer `g`.
 * `rayDx / rayDy` are the per-column ray directions of the frame (unit forward component). Returns the number of
 * lights that touched the frame.
 */
export function lightWorld(
  g: FpGBuffer,
  view: FpView,
  map: FpMap,
  cm: FpCompiledMap,
  lights: readonly FpLight[],
  ambient: RGB,
  tMs: number,
  rgb: Float32Array,
  rayDx: Float64Array,
  rayDy: Float64Array,
  scratch: FpLightScratch,
  hits: FpHitBuffer,
  opts: FpLightingOptions = {},
): number {
  const W = g.w;
  const H = g.h;
  const depth = g.depth;
  const nrm = g.normal;
  const steps = Math.max(1, Math.min(32, Math.round(opts.steps ?? 6)));
  const edge = Math.max(0.0001, Math.min(1, opts.edge ?? 0.25));
  const shadows = opts.shadows !== false;
  const { thresholds, nx, ny, nz, rowK, fall, shadow } = scratch;
  for (let i = 0; i < 16; i++) thresholds[i] = ((BAYER4[i]! + 0.5) / 16 - 0.5) * edge + 0.5;
  for (let y = 0; y < H; y++) rowK[y] = (view.horizon - (y + 0.5)) / view.focal;
  nx.fill(0);
  ny.fill(0);
  nz.fill(0);
  ny[NC_WALL_N] = -1;
  ny[NC_WALL_S] = 1;
  nx[NC_WALL_E] = 1;
  nx[NC_WALL_W] = -1;
  nz[NC_FLOOR] = 1;
  nz[NC_CEILING] = -1;
  nx[NC_BILLBOARD] = -view.fx;
  ny[NC_BILLBOARD] = -view.fy;

  // ambient
  const ar = ambient[0];
  const ag = ambient[1];
  const ab = ambient[2];
  for (let k = 0, n = W * H * 3; k < n; k += 3) {
    rgb[k] = ar;
    rgb[k + 1] = ag;
    rgb[k + 2] = ab;
  }

  // depth bounds per screen tile: a light skips every tile whose view-space box lies outside its reach
  const T = TILE;
  const tilesX = Math.ceil(W / T);
  const tilesY = Math.ceil(H / T);
  const tileMin = scratch.tileMin;
  const tileMax = scratch.tileMax;
  if (lights.length > 0) {
    tileMin.fill(Infinity);
    tileMax.fill(-Infinity);
    for (let y = 0; y < H; y++) {
      const trow = ((y / T) | 0) * tilesX;
      let i = y * W;
      for (let tx = 0; tx < tilesX; tx++) {
        const xe = tx * T + T < W ? tx * T + T : W;
        let lo = tileMin[trow + tx]!;
        let hi = tileMax[trow + tx]!;
        for (let x = tx * T; x < xe; x++, i++) {
          if (nrm[i] === 0) continue;
          const dd = depth[i]!;
          if (dd < lo) lo = dd;
          if (dd > hi) hi = dd;
        }
        tileMin[trow + tx] = lo;
        tileMax[trow + tx] = hi;
      }
    }
  }

  const vx = view.x;
  const vy = view.y;
  const eye = view.eye;
  const focal = view.focal;
  const hor = view.horizon;
  const halfW = W / 2;
  const faceA = FACE_A;
  const faceB = FACE_B;
  const faceBack = FACE_BACK;
  const binK = SHADOW_BINS / 4;
  // smallest value that can still reach band 1 through the dither
  const minBand = (((0.5 / 16 - 0.5) * edge + 0.5) / steps) * 0.999;
  let used = 0;
  for (let li = 0; li < lights.length; li++) {
    const L = lights[li]! as FpLightEx;
    const flick = L.flicker ?? 0;
    const fl = flickerAt(tMs, L.seed ?? 0, flick);
    const radius = L.radius * (flick > 0 ? 1 + (fl - 1) * 0.5 : 1);
    const inten = (L.intensity ?? 1) * fl;
    if (!(radius > 0) || !(inten > 0)) continue;
    const lx = L.x;
    const ly = L.y;
    const lz = L.z;
    const p = L.falloff ?? 1.4;
    // beyond this distance even a surface facing the light stays below the first band: cull there
    const reach = radius * (1 - Math.pow(minBand, 1 / p));
    // screen bounds of the light's sphere (conservative)
    const ld = (lx - vx) * view.fx + (ly - vy) * view.fy;
    if (ld + reach <= NEAR) continue;
    let x0 = 0;
    let x1 = W - 1;
    let y0 = 0;
    let y1 = H - 1;
    const dn = ld - reach;
    if (dn > NEAR) {
      const df = ld + reach;
      const latC = (lx - vx) * view.rx + (ly - vy) * view.ry;
      const a = latC - reach;
      const b = latC + reach;
      const top = eye - (lz + reach);
      const bot = eye - (lz - reach);
      x0 = Math.max(0, Math.floor(W / 2 + focal * Math.min(a / dn, a / df)));
      x1 = Math.min(W - 1, Math.ceil(W / 2 + focal * Math.max(b / dn, b / df)));
      y0 = Math.max(0, Math.floor(hor + focal * Math.min(top / dn, top / df)));
      y1 = Math.min(H - 1, Math.ceil(hor + focal * Math.max(bot / dn, bot / df)));
      if (x0 > x1 || y0 > y1) continue;
    }
    used++;
    if (scratch.fallP !== p) {
      scratch.fallP = p;
      for (let i = 0; i <= FALL_N + 1; i++) fall[i] = Math.pow(Math.max(0, 1 - i / FALL_N), p);
    }
    const shadowed = shadows && L.shadow !== false;
    if (shadowed) buildShadowMap(map, cm, lx, ly, reach, hits, shadow);
    const r2 = reach * reach;
    const fallK = FALL_N / radius;
    const k0 = inten / steps;
    const lr = L.color[0] * k0;
    const lg = L.color[1] * k0;
    const lb = L.color[2] * k0;
    // light position relative to the camera, so a pixel's offset from the light is depth · ray − rel
    const relX = lx - vx;
    const relY = ly - vy;
    const relZ = lz - eye;
    const lat = relX * view.rx + relY * view.ry;
    for (let ty = (y0 / T) | 0; ty * T <= y1; ty++) {
      const ya = ty * T > y0 ? ty * T : y0;
      const yb = ty * T + T - 1 < y1 ? ty * T + T - 1 : y1;
      // view-space height factors of the tile's top and bottom rows (top is the larger one)
      const kTop = (hor - ty * T) / focal;
      const kBot = (hor - (ty * T + T)) / focal;
      for (let tx = (x0 / T) | 0; tx * T <= x1; tx++) {
        const lo = tileMin[ty * tilesX + tx]!;
        const hi = tileMax[ty * tilesX + tx]!;
        if (lo > hi) continue;
        // squared distance from the light to the tile's box in view space (depth, lateral, height)
        let gap = ld < lo ? lo - ld : ld > hi ? ld - hi : 0;
        let far2 = gap * gap;
        const kL = (tx * T - halfW) / focal;
        const kR = (tx * T + T - halfW) / focal;
        const latLo = kL < 0 ? kL * hi : kL * lo;
        const latHi = kR < 0 ? kR * lo : kR * hi;
        gap = lat < latLo ? latLo - lat : lat > latHi ? lat - latHi : 0;
        far2 += gap * gap;
        const zLo = kBot < 0 ? kBot * hi : kBot * lo;
        const zHi = kTop < 0 ? kTop * lo : kTop * hi;
        gap = relZ < zLo ? zLo - relZ : relZ > zHi ? relZ - zHi : 0;
        far2 += gap * gap;
        if (far2 >= r2) continue;
        const xa = tx * T > x0 ? tx * T : x0;
        const xb = tx * T + T - 1 < x1 ? tx * T + T - 1 : x1;
        for (let y = ya; y <= yb; y++) {
          const rk = rowK[y]!;
          const brow = (y & 3) << 2;
          let i = y * W + xa;
          for (let x = xa; x <= xb; x++, i++) {
            const nc = nrm[i]!;
            if (nc === 0) continue;
            const dd = depth[i]!;
            const ex = dd * rayDx[x]! - relX;
            const ey = dd * rayDy[x]! - relY;
            const ez = dd * rk - relZ;
            const h2 = ex * ex + ey * ey;
            const d2 = h2 + ez * ez;
            if (d2 >= r2) continue;
            const dist = Math.sqrt(d2);
            // n · l, l pointing from the surface to the light (= −e / dist)
            const dot = -(ex * nx[nc]! + ey * ny[nc]! + ez * nz[nc]!);
            let v: number;
            if (dot > 0) v = faceA[nc]! + (faceB[nc]! * dot) / (dist + 1e-6);
            else {
              v = faceBack[nc]!;
              if (v === 0) continue;
            }
            const s = v * fall[(dist * fallK) | 0]! * steps;
            let band = s | 0;
            if (s - band > thresholds[brow | (x & 3)]!) band++;
            if (band === 0) continue;
            if (shadowed) {
              // diamond angle of the direction light → pixel, then the shadow map's nearest-wall distance there
              const ax = ex < 0 ? -ex : ex;
              const ay = ey < 0 ? -ey : ey;
              const q = ey / (ax + ay + 1e-12);
              const j = ((ex >= 0 ? (q < 0 ? 4 + q : q) : 2 - q) * binK) | 0;
              const s0 = shadow[j]!;
              const s1 = shadow[j + 1]!;
              if (h2 > (s0 > s1 ? s0 : s1)) continue;
            }
            const k = i * 3;
            rgb[k] = rgb[k]! + lr * band;
            rgb[k + 1] = rgb[k + 1]! + lg * band;
            rgb[k + 2] = rgb[k + 2]! + lb * band;
          }
        }
      }
    }
  }
  return used;
}

/** Off-palette visualisation of an RGB light buffer (debug canvases; ids ending in `_lightmap`). */
export function lightDebugInto(rgb: Float32Array, out: Uint32Array, max = 1.6): void {
  for (let i = 0; i < out.length; i++) {
    const k = i * 3;
    const r = Math.min(255, (rgb[k]! / max) * 255) | 0;
    const gg = Math.min(255, (rgb[k + 1]! / max) * 255) | 0;
    const b = Math.min(255, (rgb[k + 2]! / max) * 255) | 0;
    out[i] = (0xff000000 | (b << 16) | (gg << 8) | r) >>> 0;
  }
}
