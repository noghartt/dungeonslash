import { describe, expect, it } from 'vitest';
import { PixelBuffer } from '../../pixel/buffer';
import { AMBIENT, LIGHT, type RGB } from '../../pixel/light';
import { PAL } from '../../pixel/palette';
import { EYE_HEIGHT, FP_H, FP_W, TEX, type FpLight, type FpTexture } from '../types';
import { FACING, unproject } from './camera';
import { FOG } from './fog';
import { NC_FLOOR, NC_WALL_W } from './gbuffer';
import { FpRenderer, ambientFor, heroLight, heroLightRadius, type FpLightEx, type FpScene } from './index';
import { buildFpMap } from './map';

const flat = (id: string, c: number): FpTexture => ({ id, buf: new PixelBuffer(TEX, TEX).clear(c) });
const map = buildFpMap({
  rows: ['#########', '#.......#', '#.......#', '#...P...#', '#.......#', '#.......#', '#########'],
  legend: { '#': { wall: flat('w', PAL.stone[6]!) }, P: { wall: flat('p', PAL.stone[7]!) } },
  floor: flat('f', PAL.stone[5]!),
  ceiling: flat('c', PAL.stone[4]!),
});
const camera = { x: 1.5, y: 2.5, angle: FACING.e + 0.25 };
const AMB: RGB = [0.1, 0.1, 0.1];
const R = new FpRenderer();
const light = (lights: FpLight[], opts: Partial<FpScene> = {}) => {
  const { stats } = R.render({ map, camera, sprites: [], lights, ambient: AMB, fog: FOG.none, tMs: 0, ...opts });
  return { g: R.g, rgb: R.lightMap.rgb, used: stats.lightsUsed };
};

describe('ambientFor / heroLight', () => {
  it('ambient goes from pitch to crypt over 0..40 and stays there', () => {
    expect(ambientFor(0)).toEqual([...AMBIENT.pitch]);
    expect(ambientFor(40)).toEqual([...AMBIENT.crypt]);
    expect(ambientFor(100)).toEqual([...AMBIENT.crypt]);
    const mid = ambientFor(20);
    for (let k = 0; k < 3; k++) expect(mid[k]).toBeCloseTo((AMBIENT.pitch[k]! + AMBIENT.crypt[k]!) / 2, 10);
    expect(mid[2]).toBeGreaterThan(mid[0]!); // cold violet
  });

  it('hero light: radius 1.2 + 4.8 m, none at 0, slightly right of and below the eye', () => {
    expect(heroLight(0, camera)).toBeNull();
    expect(heroLightRadius(0)).toBe(0);
    expect(heroLight(100, camera)!.radius).toBeCloseTo(6, 10);
    expect(heroLight(50, camera)!.radius).toBeCloseTo(3.6, 10);
    expect(heroLight(1, camera)!.radius).toBeCloseTo(1.248, 10);
    const cam = { x: 3, y: 3, angle: FACING.e };
    const h = heroLight(80, cam, 0)!;
    expect(h.y).toBeGreaterThan(3.05); // facing east, right = south (+y)
    expect(h.y).toBeLessThan(3.4);
    expect(h.z).toBeLessThan(EYE_HEIGHT);
    expect(h.z).toBeGreaterThan(0.2);
    expect(Math.abs(h.x - 3)).toBeLessThan(0.2);
    expect(heroLight(80, cam, 5000)).toEqual(heroLight(80, cam, 5000)); // deterministic in tMs
    const north = heroLight(80, { x: 3, y: 3, angle: FACING.n }, 0)!;
    expect(north.x).toBeGreaterThan(3.05); // facing north, right = east
  });
});

describe('lightWorld', () => {
  const L: FpLightEx = { x: 5.5, y: 4.5, z: 0.6, radius: 3, color: [1, 0.9, 0.8], intensity: 1.2, falloff: 1.4 };

  it('adds whole bands of the light colour on top of the ambient', () => {
    const { rgb, used } = light([L]);
    expect(used).toBe(1);
    const seen = new Set<number>();
    let bad = 0; // counted with plain arithmetic: 130 k pixels of expect() calls are slow under a loaded runner
    for (let i = 0; i < FP_W * FP_H; i++) {
      const band = ((rgb[i * 3]! - AMB[0]) / (1 * 1.2)) * 6;
      const k = Math.round(band);
      seen.add(k);
      if (Math.abs(band - k) > 1e-4 || k < 0 || k > 6) bad++;
      // the three channels carry the same band
      if (Math.abs(rgb[i * 3 + 1]! - AMB[1] - (k * 0.9 * 1.2) / 6) > 1e-4) bad++;
      if (Math.abs(rgb[i * 3 + 2]! - AMB[2] - (k * 0.8 * 1.2) / 6) > 1e-4) bad++;
    }
    expect(bad).toBe(0);
    expect(seen.size).toBeGreaterThanOrEqual(5); // 0 and at least four lit bands on screen
  });

  it('measures the falloff in world space on every surface: bands follow falloff(dist / radius) x facing, within one dither step', () => {
    const { g, rgb } = light([L], { lighting: { shadows: false } });
    // [nx, ny, nz, A, B] per normal class (n, s, e, w, floor, ceiling)
    const N: Record<number, readonly [number, number, number, number, number]> = {
      1: [0, -1, 0, 0.6, 0.4],
      2: [0, 1, 0, 0.6, 0.4],
      3: [1, 0, 0, 0.6, 0.4],
      4: [-1, 0, 0, 0.6, 0.4],
      [NC_FLOOR]: [0, 0, 1, 0.55, 0.45],
      6: [0, 0, -1, 0.4, 0.45],
    };
    const perClass = new Map<number, number>();
    let lit = 0;
    for (let y = 0; y < FP_H; y += 2) {
      for (let x = 0; x < FP_W; x += 3) {
        const i = y * FP_W + x;
        const n = N[g.normal[i]!];
        if (!n) continue;
        const w = unproject(x + 0.5, y + 0.5, g.depth[i]!, camera);
        const dx = L.x - w.x;
        const dy = L.y - w.y;
        const dz = L.z - w.z;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const ndl = (dx * n[0] + dy * n[1] + dz * n[2]) / dist;
        const v = dist >= L.radius || ndl <= 0 ? 0 : Math.pow(1 - dist / L.radius, 1.4) * (n[3] + n[4] * ndl);
        const band = Math.round(((rgb[i * 3]! - AMB[0]) / 1.2) * 6);
        expect(band).toBeGreaterThanOrEqual(Math.max(0, Math.floor(v * 6 - 0.03)));
        expect(band).toBeLessThanOrEqual(Math.floor(v * 6 + 0.03) + 1);
        perClass.set(g.normal[i]!, (perClass.get(g.normal[i]!) ?? 0) + 1);
        if (band > 0) lit++;
      }
    }
    expect(perClass.get(NC_FLOOR)).toBeGreaterThan(1500);
    expect(perClass.get(6)).toBeGreaterThan(1500);
    expect((perClass.get(1) ?? 0) + (perClass.get(2) ?? 0) + (perClass.get(3) ?? 0) + (perClass.get(4) ?? 0)).toBeGreaterThan(1500);
    expect(lit).toBeGreaterThan(600);
  });

  it('dithers only in a narrow zone at band edges (edge 0 = hard steps)', () => {
    const hard = light([L], { lighting: { edge: 0, shadows: false } });
    const bandsHard = Float32Array.from(hard.rgb);
    const soft = light([L], { lighting: { edge: 0.25, shadows: false } });
    let diff = 0;
    for (let i = 0; i < FP_W * FP_H; i++) if (Math.abs(bandsHard[i * 3]! - soft.rgb[i * 3]!) > 1e-5) diff++;
    expect(diff).toBeGreaterThan(200); // the edges are broken up ...
    expect(diff).toBeLessThan(FP_W * FP_H * 0.12); // ... but most of every band is flat
  });

  it('does not light faces that look away from the light', () => {
    // the light is east of the pillar: its west face (towards the camera) stays at the ambient
    const { g, rgb } = light([{ x: 6.5, y: 3.5, z: 0.5, radius: 4, color: [1, 1, 1] }], { lighting: { shadows: false } });
    let west = 0;
    for (let i = 0; i < FP_W * FP_H; i++) {
      if (g.normal[i] !== NC_WALL_W || Math.abs(g.depth[i]! - 3.3) > 0.9) continue;
      const w = unproject((i % FP_W) + 0.5, Math.floor(i / FP_W) + 0.5, g.depth[i]!, camera);
      if (Math.abs(w.x - 4) > 1e-3) continue; // the pillar's west face (x = 4)
      west++;
      expect(rgb[i * 3]).toBeCloseTo(AMB[0], 6);
    }
    expect(west).toBeGreaterThan(500);
  });

  it('walls cast shadows (and not with shadows off)', () => {
    // light north of the pillar; the floor south of it lies in its shadow
    const S: FpLightEx = { x: 4.5, y: 1.5, z: 0.5, radius: 5, color: [1, 1, 1] };
    const probe = (rgb: Float32Array, g: typeof R.g, wx: number, wy: number) => {
      let best = -1;
      let bestD = 1e9;
      for (let i = 0; i < FP_W * FP_H; i++) {
        if (g.normal[i] !== NC_FLOOR) continue;
        const w = unproject((i % FP_W) + 0.5, Math.floor(i / FP_W) + 0.5, g.depth[i]!, camera);
        const d = (w.x - wx) ** 2 + (w.y - wy) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      expect(bestD).toBeLessThan(0.01);
      return rgb[best * 3]!;
    };
    const on = light([S]);
    expect(probe(on.rgb, on.g, 4.5, 4.6)).toBeCloseTo(AMB[0], 6); // behind the pillar: dark
    expect(probe(on.rgb, on.g, 6.5, 2.5)).toBeGreaterThan(AMB[0] + 0.1); // open line of sight: lit
    const off = light([S], { lighting: { shadows: false } });
    expect(probe(off.rgb, off.g, 4.5, 4.6)).toBeGreaterThan(AMB[0] + 0.05);
    const unblocked: FpLightEx = { ...S, shadow: false };
    const own = light([unblocked]);
    expect(probe(own.rgb, own.g, 4.5, 4.6)).toBeGreaterThan(AMB[0] + 0.05);
  });

  it('closed doors block light, raised doors and gates let it through', () => {
    const door: FpTexture = flat('door', PAL.rust[3]!);
    const bars: FpTexture = (() => {
      const buf = new PixelBuffer(TEX, TEX);
      for (let x = 0; x < TEX; x += 8) buf.vline(x, 0, TEX - 1, PAL.steel[4]!);
      return { id: 'bars', buf };
    })();
    const mk = (thin: FpTexture, open: number) =>
      buildFpMap({
        rows: ['#########', '#.......#', '####D####', '#.......#', '#########'],
        legend: { '#': { wall: flat('w', PAL.stone[6]!) }, D: { thin: { axis: 'x', wall: thin, open } } },
        floor: flat('f', PAL.stone[5]!),
        ceiling: flat('c', PAL.stone[4]!),
      });
    // camera in the south room looking north-east at its floor; the light is in the north room, right behind the door
    const cam = { x: 2.5, y: 3.8, angle: FACING.e - 0.35 };
    const S: FpLight = { x: 4.5, y: 1.6, z: 0.5, radius: 4, color: [1, 1, 1] };
    const floorLit = (m: ReturnType<typeof mk>) => {
      R.render({ map: m, camera: cam, sprites: [], lights: [S], ambient: AMB, fog: FOG.none, tMs: 0 });
      let n = 0;
      for (let i = 0; i < FP_W * FP_H; i++) {
        if (R.g.normal[i] !== NC_FLOOR || R.lightMap.rgb[i * 3]! <= AMB[0] + 0.05) continue;
        // south of the door line, past the few centimetres of shadow bias at its foot
        if (unproject((i % FP_W) + 0.5, Math.floor(i / FP_W) + 0.5, R.g.depth[i]!, cam).y > 2.56) n++;
      }
      return n;
    };
    expect(floorLit(mk(door, 0))).toBe(0);
    expect(floorLit(mk(door, 0.5))).toBeGreaterThan(300);
    expect(floorLit(mk(bars, 0))).toBeGreaterThan(300);
  });

  it('flickers deterministically with tMs and skips lights that cannot reach the frame', () => {
    const F: FpLight = { ...L, flicker: 0.2, seed: 4 };
    const a = Float32Array.from(light([F], { tMs: 500 }).rgb);
    const b = Float32Array.from(light([F], { tMs: 500 }).rgb);
    const c = Float32Array.from(light([F], { tMs: 900 }).rgb);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    expect(light([{ x: -4, y: 2.5, z: 0.5, radius: 2, color: LIGHT.torch }]).used).toBe(0); // behind the camera
    expect(light([{ ...L, radius: 0 }, { ...L, intensity: 0 }]).used).toBe(0);
  });
});
