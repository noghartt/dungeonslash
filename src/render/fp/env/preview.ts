// In-situ preview of the environment art for the catalog (NOT the renderer: core/ owns that). A straight corridor,
// ray-cast per column against its two side walls and its end wall, floor and ceiling sampled per row, a few props
// drawn 1:1 at the scale generated for their distance, a hero light with stepped dithered bands applied through
// the material-preserving relight, emissive texels left unlit, a little distance fog. It exists so the textures and
// props can be judged where they will live: magnified near the camera, at grazing angles, under the light bands.

import { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { AMBIENT, LIGHT, flickerAt, type RGB } from '../../pixel/light';
import { PAL } from '../../pixel/palette';
import { quantize } from '../../pixel/post';
import { relightColor } from '../../pixel/relight';
import { EYE_HEIGHT, FP_FOCAL, FP_H, FP_W, HORIZON_Y, TEX, type FpSprite, type FpTexture } from '../types';
import { cathedralTextures, ossuaryTextures, renderProp, type PropId } from './index';

interface Corridor {
  /** wall height (units) */
  h: number;
  /** half the corridor's width (units): side walls at x = ±halfW */
  halfW: number;
  /** distance of the end wall (units) */
  end: number;
  /** wall tiles per cell along each side (index = floor(y)), bottom-first stack per tile row */
  left: (cell: number, z: number) => [FpTexture, number];
  right: (cell: number, z: number) => [FpTexture, number];
  back: (cell: number, z: number) => [FpTexture, number];
  floor: (cx: number, cy: number) => FpTexture;
  ceil: (cx: number, cy: number) => FpTexture;
  props: { id: PropId; x: number; y: number; z?: number }[];
  /** fixed lights: x, y (forward), z, radius, colour */
  lights: { x: number; y: number; z: number; r: number; c: RGB; flicker?: number }[];
}

/** Sample a texture at (u, v) in [0, 1) × texel rows; returns colour and emissive flag. */
function sample(t: FpTexture, u: number, row: number): [number, boolean] {
  const x = Math.min(t.buf.w - 1, Math.max(0, Math.floor(u * t.buf.w)));
  const y = Math.min(t.buf.h - 1, Math.max(0, Math.floor(row)));
  const i = y * t.buf.w + x;
  return [t.buf.data[i]!, !!t.emissive?.[i]];
}

const frac = (v: number) => v - Math.floor(v);

function render(C: Corridor, tMs: number, heroRadius: number): PixelBuffer {
  const W = FP_W;
  const H = FP_H;
  const g = new PixelBuffer(W, H);
  const depth = new Float32Array(W * H).fill(1e9);
  const emis = new Uint8Array(W * H);
  const wx = new Float32Array(W * H);
  const wy = new Float32Array(W * H);
  const wz = new Float32Array(W * H);
  const put = (x: number, y: number, c: number, e: boolean, d: number, px: number, py: number, pz: number) => {
    const i = y * W + x;
    g.data[i] = c;
    emis[i] = e ? 1 : 0;
    depth[i] = d;
    wx[i] = px;
    wy[i] = py;
    wz[i] = pz;
  };
  for (let sx = 0; sx < W; sx++) {
    const dx = (sx + 0.5 - W / 2) / FP_FOCAL;
    // side wall hit (x = ±0.5) or the end wall
    let t = dx !== 0 ? C.halfW / Math.abs(dx) : 1e9;
    let side: 'l' | 'r' | 'b' = dx < 0 ? 'l' : 'r';
    if (t > C.end) {
      t = C.end;
      side = 'b';
    }
    const hitY = t;
    const hitX = dx * t;
    const top = HORIZON_Y - ((C.h - EYE_HEIGHT) * FP_FOCAL) / t;
    const bot = HORIZON_Y + (EYE_HEIGHT * FP_FOCAL) / t;
    for (let sy = 0; sy < H; sy++) {
      if (sy + 0.5 >= top && sy + 0.5 < bot) {
        const z = EYE_HEIGHT - ((sy + 0.5 - HORIZON_Y) * t) / FP_FOCAL;
        let tex: FpTexture;
        let row: number;
        let u: number;
        if (side === 'b') {
          [tex, row] = C.back(Math.floor(hitX + C.halfW), z);
          u = frac(hitX + C.halfW);
        } else {
          const cell = Math.floor(hitY);
          [tex, row] = side === 'l' ? C.left(cell, z) : C.right(cell, z);
          u = side === 'l' ? 1 - frac(hitY) : frac(hitY);
        }
        const [c, e] = sample(tex, u, row);
        if (c >>> 24) {
          put(sx, sy, c, e, t, hitX, hitY, z);
          continue;
        }
        // see-through texel: fall through to the end wall behind it (enough for the preview)
      }
      if (sy + 0.5 >= HORIZON_Y) {
        const d = (EYE_HEIGHT * FP_FOCAL) / (sy + 0.5 - HORIZON_Y);
        const fx = dx * d;
        const fy = d;
        if (Math.abs(fx) > C.halfW || fy > C.end) continue;
        const tex = C.floor(Math.floor(fx + C.halfW), Math.floor(fy));
        const [c, e] = sample(tex, frac(fx + C.halfW), (1 - frac(fy)) * TEX);
        put(sx, sy, c, e, d, fx, fy, 0);
      } else {
        const d = ((C.h - EYE_HEIGHT) * FP_FOCAL) / (HORIZON_Y - sy - 0.5);
        const fx = dx * d;
        const fy = d;
        if (Math.abs(fx) > C.halfW || fy > C.end) continue;
        const tex = C.ceil(Math.floor(fx + C.halfW), Math.floor(fy));
        const [c, e] = sample(tex, frac(fx + C.halfW), frac(fy) * TEX);
        put(sx, sy, c, e, d, fx, fy, C.h);
      }
    }
  }
  // props, back to front, at the scale generated for their distance (1:1)
  for (const p of [...C.props].sort((a, b) => b.y - a.y)) {
    const k = FP_FOCAL / p.y;
    const s: FpSprite = renderProp(p.id, k, tMs);
    const sx0 = Math.round(W / 2 + p.x * k - s.ox);
    const groundY = HORIZON_Y + ((EYE_HEIGHT - (p.z ?? 0)) * FP_FOCAL) / p.y;
    const sy0 = Math.round(groundY - s.oy);
    for (let y = 0; y < s.buf.h; y++) {
      const ty = sy0 + y;
      if (ty < 0 || ty >= H) continue;
      for (let x = 0; x < s.buf.w; x++) {
        const tx = sx0 + x;
        if (tx < 0 || tx >= W) continue;
        const c = s.buf.data[y * s.buf.w + x]!;
        if (!(c >>> 24)) continue;
        const i = ty * W + tx;
        if (depth[i]! < p.y - 0.05) continue;
        put(tx, ty, c, !!s.emissive?.[y * s.buf.w + x], p.y, p.x + (x - s.ox) / k, p.y, (p.z ?? 0) + (s.oy - y) / k);
      }
    }
  }
  // light: ambient + the hero's light at the camera + fixed lights, stepped into dithered bands, then relight
  const steps = 6;
  const amb = AMBIENT.crypt;
  const fl = flickerAt(tMs, 9, 0.08);
  const radii = C.lights.map((L) => L.r * flickerAt(tMs, L.x * 10 + L.y, L.flicker ?? 0.12));
  for (let i = 0; i < W * H; i++) {
    const c = g.data[i]!;
    if (!(c >>> 24)) {
      g.data[i] = PAL.stone[1]!;
      continue;
    }
    if (emis[i]) continue;
    const x = i % W;
    const y = (i / W) | 0;
    let lr = amb[0];
    let lg = amb[1];
    let lb = amb[2];
    const add = (lx: number, ly: number, lz: number, r: number, col: RGB, k: number) => {
      const d = Math.hypot(wx[i]! - lx, wy[i]! - ly, wz[i]! - lz);
      if (d >= r) return;
      const f = Math.pow(1 - d / r, 1.3);
      const band = Math.min(steps, Math.floor(f * steps + bayer4(x, y) * 0.9 + 0.05)) / steps;
      lr += col[0] * band * k;
      lg += col[1] * band * k;
      lb += col[2] * band * k;
    };
    if (heroRadius > 0) add(0.15, -0.1, 0.4, heroRadius * fl, LIGHT.torch, 1.1);
    C.lights.forEach((L, k) => add(L.x, L.y, L.z, radii[k]!, L.c, 1));
    // fog toward the far end: blend the light down (the palette clamp turns it into banded dark)
    const fogK = Math.max(0, Math.min(1, (depth[i]! - 2.5) / 3));
    const keep = 1 - fogK * 0.75;
    g.data[i] = relightColor(c, Math.min(1.6, lr) * keep, Math.min(1.6, lg) * keep, Math.min(1.6, lb) * keep);
  }
  return quantize(g);
}

/** Ossuary corridor, 1.25 high: bone walls and niches over the base course, flagstones, ribbed vault, an arch. */
export function ossuaryCorridorPreview(tMs: number, light = 100): PixelBuffer {
  const t = ossuaryTextures();
  const stack = (wall: FpTexture) => (_c: number, z: number): [FpTexture, number] => (z < 0.25 ? [t.catacomb_brick_base, 64 - z * 64] : [wall, (1.25 - z) * 64]);
  const leftWalls = [t.bone_wall, t.skull_niche, t.bone_wall, t.loculi, t.catacomb_brick, t.bone_wall];
  const rightWalls = [t.catacomb_brick, t.bone_wall, t.pillar, t.skull_niche, t.bone_wall, t.loculi];
  const C: Corridor = {
    h: 1.25,
    halfW: 0.5,
    end: 5,
    left: (cell, z) => stack(leftWalls[Math.max(0, cell) % leftWalls.length]!)(cell, z),
    right: (cell, z) => stack(rightWalls[Math.max(0, cell) % rightWalls.length]!)(cell, z),
    back: (_c, z) => (z < 0.25 ? [t.catacomb_brick_base, 64 - z * 64] : [t.crypt_door, (1.25 - z) * 64]),
    floor: (_x, y) => (y === 2 ? t.flagstone_drain : t.flagstone),
    ceil: (_x, y) => (y === 3 ? t.ceiling_bones : t.barrel_vault),
    props: [
      { id: 'candle_cluster', x: -0.34, y: 1.6 },
      { id: 'bone_pile', x: 0.3, y: 2.6 },
      { id: 'coffin_broken', x: -0.05, y: 3.9 },
      { id: 'sconce_torch', x: 0.47, y: 3.0, z: 0.55 },
      { id: 'hanging_chain', x: -0.2, y: 2.2, z: 1.24 },
    ],
    lights: [
      { x: 0.42, y: 3.0, z: 0.95, r: 2.4, c: LIGHT.torch, flicker: 0.15 },
      { x: -0.34, y: 1.6, z: 0.25, r: 0.8, c: LIGHT.candle },
      { x: 0, y: 1.5, z: 1.0, r: 0.6, c: LIGHT.candle },
    ],
  };
  return render(C, tMs, light <= 0 ? 0 : 1.2 + 4.8 * (light / 100));
}

/** Crimson Cathedral nave bay, 3 high: wainscot, ashlar, lancets, checker marble with a blood channel, rib vault. */
export function cathedralNavePreview(tMs: number, light = 100): PixelBuffer {
  const t = cathedralTextures();
  const wall = (cell: number, z: number, side: 'l' | 'r'): [FpTexture, number] => {
    if (z < 1) return [t.wainscot, (1 - z) * 64];
    const bay = Math.max(0, cell) % 3;
    if (bay === 1) return z >= 1 ? [t.lancet_window, (3 - z) * 64] : [t.red_marble_ashlar, (1 - frac(z)) * 64];
    if (bay === 2 && z < 2) return [side === 'l' ? t.banner_wall : t.flagellant_hooks, (2 - z) * 64];
    return [z >= 2 ? t.red_marble_ashlar : t.blood_stained_ashlar, (1 - frac(z)) * 64];
  };
  const C: Corridor = {
    h: 3,
    halfW: 1.5,
    end: 7,
    left: (cell, z) => wall(cell, z, 'l'),
    right: (cell, z) => wall(cell + 1, z, 'r'),
    back: (cell, z) => (z < 1 ? [t.wainscot, (1 - z) * 64] : z < 2 ? [cell === 1 ? t.column_cluster : t.red_marble_ashlar, (2 - z) * 64] : [cell === 1 ? t.rose_window : t.red_marble_ashlar, (3 - z) * 64]),
    floor: (x) => (x === 1 ? t.blood_channel : t.checker_marble),
    ceil: () => t.rib_vault,
    props: [
      { id: 'pew', x: -0.9, y: 2.0 },
      { id: 'pew', x: 0.9, y: 2.0 },
      { id: 'pew', x: -0.9, y: 3.2 },
      { id: 'pew', x: 0.9, y: 3.2 },
      { id: 'candelabra', x: 0.6, y: 5.2 },
      { id: 'candelabra', x: -0.6, y: 5.2 },
      { id: 'altar', x: 0, y: 6.2 },
      { id: 'censer', x: -0.3, y: 2.6, z: 1.45 },
      { id: 'banner', x: 1.15, y: 4.2, z: 2.0 },
    ],
    lights: [
      { x: 0.6, y: 5.2, z: 0.95, r: 1.8, c: LIGHT.candle },
      { x: -0.6, y: 5.2, z: 0.95, r: 1.8, c: LIGHT.candle },
      { x: 0, y: 6.2, z: 1.0, r: 1.4, c: LIGHT.candle },
    ],
  };
  return render(C, tMs, light <= 0 ? 0 : 1.2 + 4.8 * (light / 100));
}
