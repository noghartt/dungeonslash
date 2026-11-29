import { describe, expect, it } from 'vitest';
import { distance, midpoint, pinchZoom } from './gesture';
import { ZOOMS } from './model';

describe('tree pinch', () => {
  it('measures fingers', () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
    expect(midpoint({ x: 0, y: 10 }, { x: 20, y: 30 })).toEqual({ x: 10, y: 20 });
  });

  it('asks for the zoom level nearest to start scale × spread (log space)', () => {
    // ZOOMS = 1/6, 1/4, 1/3, 1/2, 3/4 — from 1/2 (level 3)
    expect(pinchZoom(3, 100, 100, ZOOMS)).toBe(3);
    expect(pinchZoom(3, 100, 120, ZOOMS)).toBe(3); // ×1.2 < √1.5: not yet
    expect(pinchZoom(3, 100, 125, ZOOMS)).toBe(4); // past the geometric midpoint toward 3/4
    expect(pinchZoom(3, 100, 400, ZOOMS)).toBe(4); // clamped at the last level
    expect(pinchZoom(3, 100, 70, ZOOMS)).toBe(2); // 0.35 → 1/3
    expect(pinchZoom(3, 100, 20, ZOOMS)).toBe(0); // 0.1 → the overview
  });

  it('is measured from the start of the pinch: wobbling back returns to the start level', () => {
    expect(pinchZoom(3, 100, 130, ZOOMS)).toBe(4);
    expect(pinchZoom(3, 100, 101, ZOOMS)).toBe(3);
  });

  it('ignores degenerate input', () => {
    expect(pinchZoom(2, 0, 50, ZOOMS)).toBe(2);
    expect(pinchZoom(2, 50, 0, ZOOMS)).toBe(2);
    expect(pinchZoom(9, 50, 60, ZOOMS)).toBe(9);
  });
});
