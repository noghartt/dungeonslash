import { describe, expect, it } from 'vitest';
import { NotImplementedError, errorMessage, isNotImplemented, notImplemented } from './errors';
import { createIdCounter, nextId, uiId } from './ids';
import {
  approach, average, clamp, clamp01, distance, ease, invLerp, lerp, percentOf, pointInRect, rectContains,
  rectsOverlap, remap, roundTo, scaleByPercent, sign, smoothstep, sum, toPercent, wrap,
} from './math';

describe('ids', () => {
  it('counts up deterministically in base 36', () => {
    const source = createIdCounter();
    expect([nextId(source, 'i'), nextId(source, 'i'), nextId(source, 'w')]).toEqual(['i1', 'i2', 'w3']);
    source.next = 36;
    expect(nextId(source)).toBe('10');
    expect(source.next).toBe(37);
    expect(JSON.parse(JSON.stringify(source))).toEqual({ next: 37 });
  });

  it('repairs a broken counter and gives unique ui ids', () => {
    const broken = { next: Number.NaN };
    expect(nextId(broken, 'x')).toBe('x1');
    expect(broken.next).toBe(2);
    expect(uiId()).not.toBe(uiId());
  });
});

describe('math', () => {
  it('clamps, lerps and remaps', () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-1, 0, 3)).toBe(0);
    expect(clamp01(1.5)).toBe(1);
    expect(lerp(10, 20, 0.25)).toBe(12.5);
    expect(invLerp(10, 20, 15)).toBe(0.5);
    expect(invLerp(3, 3, 3)).toBe(0);
    expect(remap(50, 0, 100, 0, 8)).toBe(4);
    expect(remap(500, 0, 100, 0, 8)).toBe(8);
    expect(approach(0, 10, 3)).toBe(3);
    expect(approach(9, 10, 3)).toBe(10);
    expect(approach(10, 0, 4)).toBe(6);
    expect(wrap(-1, 4)).toBe(3);
    expect(wrap(5, 4)).toBe(1);
  });

  it('rounds and does percent maths', () => {
    expect(roundTo(7, 5)).toBe(5);
    expect(roundTo(0.126, 0.01)).toBe(0.13);
    expect(roundTo(0.1 + 0.2, 0.1)).toBe(0.3);
    expect(sum([1, 2, 3])).toBe(6);
    expect(average([])).toBe(0);
    expect(average([2, 4])).toBe(3);
    expect(percentOf(25, 80)).toBe(20);
    expect(toPercent(1, 4)).toBe(25);
    expect(toPercent(1, 0)).toBe(0);
    expect(scaleByPercent(100, -30)).toBe(70);
    expect(distance(0, 0, 3, 4)).toBe(5);
    expect([sign(-2), sign(0), sign(9)]).toEqual([-1, 0, 1]);
  });

  it('easings map 0→0 and 1→1 and clamp', () => {
    const curves = [ease.linear, ease.inQuad, ease.outQuad, ease.inOutQuad, ease.outCubic, ease.inCubic, ease.outBack, ease.steps(4), smoothstep];
    for (const f of curves) {
      expect(f(0)).toBeCloseTo(0);
      expect(f(1)).toBeCloseTo(1);
      expect(f(-3)).toBeCloseTo(0);
      expect(f(3)).toBeCloseTo(1);
    }
    expect(ease.steps(4)(0.5)).toBe(0.5);
    expect(ease.outBack(0.7)).toBeGreaterThan(1);
  });

  it('rect helpers', () => {
    const a = { x: 0, y: 0, w: 2, h: 2 };
    expect(rectsOverlap(a, { x: 1, y: 1, w: 2, h: 2 })).toBe(true);
    expect(rectsOverlap(a, { x: 2, y: 0, w: 1, h: 1 })).toBe(false); // touching edges do not overlap
    expect(rectContains({ x: 0, y: 0, w: 4, h: 3 }, { x: 2, y: 1, w: 2, h: 2 })).toBe(true);
    expect(rectContains({ x: 0, y: 0, w: 4, h: 3 }, { x: 3, y: 1, w: 2, h: 2 })).toBe(false);
    expect(pointInRect(1, 1, a)).toBe(true);
    expect(pointInRect(2, 1, a)).toBe(false);
  });
});

describe('errors', () => {
  it('recognises not-implemented stubs', () => {
    expect(() => notImplemented('sim/x.y')).toThrow(NotImplementedError);
    try {
      notImplemented('sim/x.y');
    } catch (e) {
      expect(isNotImplemented(e)).toBe(true);
      expect((e as Error).message).toBe('not implemented: sim/x.y');
    }
    expect(isNotImplemented(new Error('other'))).toBe(false);
    expect(errorMessage('plain')).toBe('plain');
    expect(errorMessage({ a: 1 })).toBe('{"a":1}');
    expect(errorMessage(new Error('boom'))).toContain('boom');
  });
});
