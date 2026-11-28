import { PixelBuffer } from '../pixel/buffer';
import { ramp } from '../pixel/palette';
import { noise3 } from '../pixel/prng';
import { LIGHT, flickerAt, type Light } from '../pixel/light';
import { lightLevel } from '../pixel/styleframe/ossuary';
import { LIGHT_BAND_MIN, type LightBand } from '../../data/ids';
export { flickerAt };
/** Pass ambient/vignette to LightMap; remaining values drive the fixtures. Use the numeric
 * overload for smooth torch burn; a named band samples the midpoint of that band. */
export function lightingPreset(b: LightBand | number) {
  return lightLevel(typeof b === 'number' ? b : b === 'pitch_black' ? 0 : Math.min(100, LIGHT_BAND_MIN[b] + 12));
}
export interface Fixture {
  x: number;
  y: number;
  kind: 'torch' | 'candle' | 'drip' | 'shaft';
  seed: number;
}
export interface Atmosphere {
  fixtures: readonly Fixture[];
  actorXs?: readonly number[];
  floorY: number;
  seed: number;
  /** Backdrop already paints and lights the wick; still cast sparks and smoke. */ fixturesLitByRoom?: boolean;
  wallFootY?: number;
  fogDensity?: number;
}
export function airLights(a: Atmosphere, lights: Light[]) {
  if (a.fixturesLitByRoom) return;
  for (const f of a.fixtures) {
    if (f.kind !== 'torch' && f.kind !== 'candle') continue;
    lights.push(
      {
        x: f.x,
        y: f.y - 5,
        color: LIGHT[f.kind],
        radius: f.kind === 'torch' ? 155 : 38,
        flicker: 0.14,
        seed: f.seed,
      },
      {
        x: f.x,
        y: a.floorY,
        color: LIGHT[f.kind],
        radius: f.kind === 'torch' ? 106 : 24,
        squash: 0.28,
        intensity: 0.35,
      },
    );
  }
}
export function fog(g: PixelBuffer, a: Atmosphere, t: number) {
  const roots = a.actorXs ?? [];
  for (let j = 0; j < 10; j++) {
    const cx = ((noise3(j, 0, a.seed) * 760 + t * (j % 2 ? 0.009 : 0.016)) % 760) - 60;
    const y = (j % 2 ? a.floorY - 8 : (a.wallFootY ?? a.floorY - 60)) + 5 * Math.sin(j + t * 0.001);
    const w = 25 + j * 2;
    for (let dx = -w; dx < w; dx++) {
      let sep = 1;
      for (const root of roots) sep = Math.min(sep, Math.min(1, Math.abs(cx + dx - root) / 25));
      let h = (1 - (dx / w) ** 2) * (3 + 2 * Math.sin(dx * 0.06 + j));
      let yy = y + Math.sin(dx * 0.045 + j) * 2;
      for (let dy = -Math.ceil(h); dy < h; dy++)
        g.blend(
          Math.round(cx + dx),
          Math.round(yy + dy),
          ramp('stone', 9),
          Math.max(0, h - Math.abs(dy)) * 0.035 * sep * (a.fogDensity ?? 1),
        );
    }
  }
}
export function fixtures(g: PixelBuffer, a: Atmosphere, t: number) {
  const frame = Math.floor(t / 90);
  for (const f of a.fixtures) {
    const { x, y, seed } = f;
    if (f.kind === 'shaft') {
      for (let i = 0; i < 16; i++) {
        let u = (noise3(i, 1, seed) * 100 + t * 0.013) % 100;
        g.set(x + u * 0.25 + Math.sin(i * 9 + u * 0.08) * 11, y + u, ramp('bone', 3 + (i % 3)));
      }
      continue;
    }
    if (f.kind === 'drip') {
      const u = ((t + seed * 23) % 1700) / 1700;
      g.vline(x, Math.round(y + u * u * 60), Math.round(y + u * u * 60 + 1 + u * 3), ramp('teal', 4));
      continue;
    }
    let candle = f.kind === 'candle',
      h = (candle ? 5 : 14) * flickerAt(t, seed, 0.23);
    for (let j = 0; !a.fixturesLitByRoom && j < h; j++) {
      let u = j / h,
        dx = Math.sin(u * 5 + frame) * u * (candle ? 0.8 : 2),
        w = (candle ? 1.6 : 4.2) * Math.sin(Math.PI * (u * 0.8 + 0.18)) * (1 - u * 0.6);
      let yy = Math.round(y - j);
      g.hline(Math.round(x + dx - w), Math.round(x + dx + w), yy, ramp('gold', 3 + u * 2));
      if (u < 0.72)
        g.hline(Math.round(x + dx - w * 0.5), Math.round(x + dx + w * 0.4), yy, ramp('gold', u < 0.42 ? 7 : 6));
    }
    for (let i = 0; i < (candle ? 1 : 6); i++) {
      let u = (t * 0.018 + i * 9 + seed) % 45;
      let sx = x + Math.sin(i + t * 0.003 - u * 0.1) * u * 0.12;
      g.set(sx, y - h - u, ramp('gold', 6 - u / 12));
    }
  }
}
export function smoke(g: PixelBuffer, a: Atmosphere, t: number) {
  for (const f of a.fixtures)
    if (f.kind === 'torch') {
      for (let j = 0; j < 18; j++) {
        let y = (j * 2 + t * 0.01) % 36,
          x = f.x + Math.sin(y * 0.16 + t * 0.001) * y * 0.095;
        for (let k = -1; k <= 1; k++)
          g.blend(
            Math.round(x + k),
            Math.round(f.y - 14 - y),
            ramp('stone', 8),
            (0.12 - 0.003 * y) * (1 - Math.abs(k) / 2),
          );
      }
    }
}
