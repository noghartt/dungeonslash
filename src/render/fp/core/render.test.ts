import { describe, expect, it } from 'vitest';
import { PixelBuffer } from '../../pixel/buffer';
import { isOnPalette } from '../../pixel/palette';
import { FP_H, FP_W } from '../types';
import { renderFpFrame } from './index';
import { coreNaveScene, coreTestScene } from './test-scene';

const offPalette = (buf: PixelBuffer): number => {
  let n = 0;
  for (let i = 0; i < buf.data.length; i++) if (buf.data[i]! >>> 24 !== 255 || !isOnPalette(buf.data[i]!)) n++;
  return n;
};

describe('renderFpFrame', () => {
  it('renders the test hall fully on-palette and opaque at every light level', () => {
    const out = new PixelBuffer(FP_W, FP_H);
    for (const light of [100, 40, 0]) {
      const { frame, stats } = renderFpFrame(coreTestScene(light, 0), out);
      expect(frame).toBe(out);
      expect(offPalette(frame)).toBe(0);
      expect(stats.columns).toBe(FP_W);
      expect(stats.spritesDrawn).toBeGreaterThanOrEqual(4);
    }
    expect(offPalette(renderFpFrame(coreNaveScene(100, 0), out).frame)).toBe(0);
  });

  it('is deterministic: the same inputs give the same pixels', () => {
    const a = new PixelBuffer(FP_W, FP_H);
    const b = new PixelBuffer(FP_W, FP_H);
    renderFpFrame(coreTestScene(100, 1234), a);
    renderFpFrame(coreNaveScene(100, 99), b); // disturb the shared buffers in between
    renderFpFrame(coreTestScene(100, 1234), b);
    expect(Buffer.compare(Buffer.from(a.data.buffer), Buffer.from(b.data.buffer))).toBe(0);
    renderFpFrame(coreTestScene(100, 1300), b);
    expect(Buffer.compare(Buffer.from(a.data.buffer), Buffer.from(b.data.buffer))).not.toBe(0); // flicker moved
  });

  it('measures ms per 480x270 frame (target <= 8 ms)', () => {
    const out = new PixelBuffer(FP_W, FP_H);
    for (let i = 0; i < 10; i++) renderFpFrame(coreTestScene(100, i * 66), out); // warm up the JIT and the LUTs
    const N = 20;
    const sum = { ms: 0, msWorld: 0, msSprites: 0, msLight: 0, msCompose: 0 };
    let worst = 0;
    for (let i = 0; i < N; i++) {
      const { stats } = renderFpFrame(coreTestScene(100, 1000 + i * 66), out);
      sum.ms += stats.ms;
      sum.msWorld += stats.msWorld;
      sum.msSprites += stats.msSprites;
      sum.msLight += stats.msLight;
      sum.msCompose += stats.msCompose;
      worst = Math.max(worst, stats.ms);
    }
    const f = (v: number) => (v / N).toFixed(2);
    console.log(
      `fp core: ${f(sum.ms)} ms/frame (worst ${worst.toFixed(2)}) = world ${f(sum.msWorld)} + sprites ${f(sum.msSprites)} + light ${f(sum.msLight)} + compose ${f(sum.msCompose)}  [${FP_W}x${FP_H}, test hall, light 100, 5 lights]`,
    );
    expect(sum.ms / N).toBeLessThan(40); // generous CI bound; the budget is 8 ms
  });
});
