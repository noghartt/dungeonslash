/** DOM-free repeatable stress sample. Measures FX only: drawing over a 640×360 buffer,
 * a saturated particle pool and a persistent decal plane, capped replenishment and both albedo passes + glow.
 * Excludes the scene's LightMap and final presentation. Invoke manually, never at game boot. */
import { PixelBuffer } from '../pixel/buffer';
import { FxSystem } from './system';
import { bloodbathPlate } from './bloodbath';
import { signatureDuration, type SignatureId } from './sequence-types';
export function benchmarkBattle(frames = 240, signature?: SignatureId) {
  const { fx, render } = bloodbathPlate(),
    samples: number[] = [];
  for (let i = 0; i < frames + 30; i++) {
    const start = performance.now();
    if (signature && i % Math.ceil(signatureDuration(signature) / (1000 / 60)) === 0) {
      const targets = [332, 412, 492, 572].map((x) => ({ x, y: 215, feet: 270 }));
      fx.signature(signature, { ...targets[0]!, sx: 225, sy: 217, dir: 1, targets });
    }
    fx.spray(229 + (i % 4) * 80, 205, -1.2, 'undead', 2);
    fx.update(1000 / 60);
    render((i * 1000) / 60);
    if (i >= 30) samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  return {
    frames,
    particles: fx.particleCount,
    bakedMarks: fx.decals.count,
    medianMs: samples[Math.floor(frames / 2)],
    p95Ms: samples[Math.floor(frames * 0.95)],
  };
}
export function benchmarkFx(frames = 360) {
  const f = new FxSystem(),
    g = new PixelBuffer(640, 360);
  for (let i = 0; i < 30; i++) f.spray(140 + (i % 4) * 80, 230, -0.8);
  f.update(2200);
  for (let i = 0; i < 26; i++) f.spray(140 + (i % 4) * 80, 205, -0.8);
  const samples: number[] = [];
  for (let i = 0; i < frames + 60; i++) {
    const begin = performance.now();
    f.spray(140 + (i % 4) * 80, 205, -0.8);
    f.update(1000 / 60);
    f.drawBack(g);
    f.drawFront(g);
    f.drawGlow(g);
    if (i >= 60) samples.push(performance.now() - begin);
  }
  samples.sort((a, b) => a - b);
  return {
    frames,
    particles: f.particleCount,
    decals: f.decals.count,
    medianMs: samples[Math.floor(frames / 2)],
    p95Ms: samples[Math.floor(frames * 0.95)],
  };
}
