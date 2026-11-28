import { describe, expect, it } from 'vitest';
import { PixelBuffer, linePoints } from './buffer';
import { BAYER4, BAYER8, ditherStep } from './dither';
import { outline, quantize, shade, swapRamp } from './post';
import { INK, PAL, rgba, isOnPalette } from './palette';
import { nineSliceBuffer, buildNineSlice } from './nine-slice';
import { prng } from './prng';
import { textWidth } from './font';

const C = PAL.bone[5]!;
const count = (b: PixelBuffer) => b.data.reduce((n, c) => n + (c >>> 24 ? 1 : 0), 0);

describe('PixelBuffer primitives', () => {
  it('draws Bresenham lines including both endpoints', () => {
    const pts: [number, number][] = [];
    linePoints(0, 0, 5, 2, (x, y) => pts.push([x, y]));
    expect(pts[0]).toEqual([0, 0]);
    expect(pts[pts.length - 1]).toEqual([5, 2]);
    expect(pts.length).toBe(6);
  });

  it('fills rectangles and polygons by pixel centres', () => {
    const b = new PixelBuffer(10, 10);
    b.fillPolygon(
      [
        [2, 2],
        [6, 2],
        [6, 5],
        [2, 5],
      ],
      C,
    );
    expect(count(b)).toBe(12);
    b.clear().fillRect(-2, -2, 4, 4, C);
    expect(count(b)).toBe(4);
  });

  it('fills symmetric ellipses inside their box', () => {
    const b = new PixelBuffer(16, 16);
    b.fillEllipse(2, 3, 9, 7, C);
    const box = b.bounds()!;
    expect(box).toEqual({ x: 2, y: 3, w: 9, h: 7 });
    // horizontal mirror symmetry around the box centre
    for (let y = 3; y < 10; y++) for (let x = 2; x < 11; x++) expect(b.get(x, y)).toBe(b.get(12 - x, y));
  });

  it('blend() is source-over and ignores transparent colours', () => {
    const b = new PixelBuffer(1, 1).clear(PAL.bone[6]!);
    b.blend(0, 0, 0, 1);
    expect(b.get(0, 0)).toBe(PAL.bone[6]);
    b.blend(0, 0, PAL.stone[0]!, 0.5);
    expect(b.get(0, 0)).not.toBe(PAL.bone[6]);
    expect(b.get(0, 0) >>> 24).toBe(255);
    // two 50 % layers over nothing give ~75 % coverage (source-over)
    const c = new PixelBuffer(1, 1);
    c.blend(0, 0, PAL.stone[5]!, 0.5);
    c.blend(0, 0, PAL.stone[5]!, 0.5);
    expect(Math.abs((c.get(0, 0) >>> 24) - 191)).toBeLessThanOrEqual(1);
  });

  it('plot() ignores transparent colours, set() writes them', () => {
    const b = new PixelBuffer(2, 1).clear(C);
    b.plot(0, 0, 0);
    expect(b.get(0, 0)).toBe(C);
    b.set(0, 0, 0);
    expect(b.get(0, 0)).toBe(0);
  });

  it('blits with flips and clipping', () => {
    const src = new PixelBuffer(2, 1);
    src.set(0, 0, C);
    const dst = new PixelBuffer(4, 4);
    dst.blit(src, 1, 1, { flipX: true });
    expect(dst.get(2, 1)).toBe(C);
    expect(dst.get(1, 1)).toBe(0);
    dst.blit(src, -1, 0); // clipped away
    expect(dst.get(0, 0)).toBe(0);
  });

  it('rotated blit by ~0 equals a plain blit and stays on-palette at any angle', () => {
    const src = new PixelBuffer(5, 3).fillRect(0, 0, 5, 3, C);
    const a = new PixelBuffer(12, 12).blitRotated(src, 0, 0, 4, 4, 0);
    const b = new PixelBuffer(12, 12).blit(src, 4, 4);
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
    const r = new PixelBuffer(12, 12).blitRotated(src, 2, 1, 6, 6, 1.1);
    expect(count(r)).toBeGreaterThan(10);
    r.data.forEach((c) => expect(c === 0 || c === C).toBe(true));
  });

  it('capsule shading puts the lit side toward the light', () => {
    const b = new PixelBuffer(20, 20);
    b.capsule(10, 3, 10, 16, 3, 3, (s) => (s > 0 ? PAL.bone[6]! : PAL.bone[2]!), [-1, 0]);
    expect(b.get(8, 10)).toBe(PAL.bone[6]);
    expect(b.get(12, 10)).toBe(PAL.bone[2]);
  });
});

describe('post passes', () => {
  it('outlines a single pixel with 4 ink neighbours (8 with diagonals)', () => {
    const b = new PixelBuffer(5, 5);
    b.set(2, 2, C);
    expect(count(outline(b.clone()))).toBe(5);
    expect(count(outline(b.clone(), { diagonal: true }))).toBe(9);
    expect(outline(b.clone()).get(1, 2)).toBe(INK);
  });

  it('shades and swaps along ramps', () => {
    const b = new PixelBuffer(1, 1).fillRect(0, 0, 1, 1, PAL.bone[4]!);
    expect(shade(b.clone(), -1).get(0, 0)).toBe(PAL.bone[3]);
    expect(swapRamp(b.clone(), 'bone', 'teal').get(0, 0)).toBe(PAL.teal[4]);
  });

  it('quantize clamps every pixel onto the palette', () => {
    const b = new PixelBuffer(16, 1).fillRect(0, 0, 16, 1, (x) => rgba(x * 16, 255 - x * 12, 90));
    quantize(b);
    b.data.forEach((c) => expect(isOnPalette(c)).toBe(true));
  });
});

describe('dither', () => {
  it('Bayer matrices are permutations', () => {
    expect([...BAYER4].sort((a, b) => a - b)).toEqual([...Array(16).keys()]);
    expect([...BAYER8].sort((a, b) => a - b)).toEqual([...Array(64).keys()]);
  });

  it('ditherStep stays in range and averages to the input', () => {
    let sum = 0;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) sum += ditherStep(0.5, 3, x, y, 8);
    expect(sum / 64).toBeCloseTo(1, 1);
    expect(ditherStep(-1, 4, 0, 0)).toBe(0);
    expect(ditherStep(2, 4, 3, 3)).toBe(3);
  });
});

describe('nine-slice', () => {
  it('keeps corners and grows to the requested size', () => {
    const corner = new PixelBuffer(3, 3).fillRect(0, 0, 3, 3, PAL.steel[5]!);
    corner.set(0, 0, INK);
    const ns = buildNineSlice({
      corner,
      edgeH: new PixelBuffer(2, 2).fillRect(0, 0, 2, 2, PAL.steel[3]!),
      edgeV: new PixelBuffer(2, 2).fillRect(0, 0, 2, 2, PAL.steel[2]!),
      fill: new PixelBuffer(2, 2).fillRect(0, 0, 2, 2, PAL.stone[2]!),
    });
    const out = nineSliceBuffer(ns, 20, 11);
    expect([out.w, out.h]).toEqual([20, 11]);
    expect(out.get(0, 0)).toBe(INK);
    expect(out.get(19, 0)).toBe(INK);
    expect(out.get(0, 10)).toBe(INK);
    expect(out.get(19, 10)).toBe(INK);
    expect(out.get(10, 0)).toBe(PAL.steel[3]);
    expect(out.get(10, 5)).toBe(PAL.stone[2]);
  });
});

describe('prng and font', () => {
  it('is deterministic per seed and forks stably', () => {
    const a = prng(42);
    const b = prng(42);
    const xs = Array.from({ length: 5 }, () => a.next());
    expect(Array.from({ length: 5 }, () => b.next())).toEqual(xs);
    expect(prng('x').fork('arm').next()).toBe(prng('x').fork('arm').next());
    for (let i = 0; i < 100; i++) {
      const v = a.int(2, 4);
      expect(v >= 2 && v <= 4).toBe(true);
    }
  });

  it('measures text', () => {
    expect(textWidth('A')).toBe(3);
    expect(textWidth('AB')).toBe(7);
    expect(textWidth('M')).toBe(5);
    expect(textWidth('')).toBe(0);
  });
});
