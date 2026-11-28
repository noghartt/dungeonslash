import { describe, expect, it } from 'vitest';
import { dropCell, fitScale, rotateGrab } from './geometry';
import { reasonText } from './labels';

describe('inventory geometry', () => {
  it('fits art into slot boxes at pixel-friendly scales', () => {
    expect(fitScale(24, 24, 24, 24)).toBe(1);
    expect(fitScale(24, 96, 36, 80)).toBe(0.75);
    expect(fitScale(48, 120, 36, 80)).toBe(0.5);
    expect(fitScale(96, 96, 10, 10)).toBe(0.25);
  });

  it('drops by the cell under the pointer minus the grab cell', () => {
    // a 2×3 item grabbed by its centre cell (1,1), pointer over cell (5,5)
    expect(dropCell(5 * 24 + 12, 5 * 24 + 12, 24, { x: 1, y: 1 }, false)).toEqual({ x: 4, y: 4 });
    // slot grids ignore the grab offset
    expect(dropCell(2 * 24 + 3, 3, 24, { x: 1, y: 2 }, true)).toEqual({ x: 2, y: 0 });
    // at a stage scale of 3 a cell is 72 client px
    expect(dropCell(150, 10, 72, { x: 0, y: 0 }, false)).toEqual({ x: 2, y: 0 });
  });

  it('follows the art when the carried item turns (clockwise to rotated, back is the inverse)', () => {
    // 2×3 item grabbed at its top-left: after a clockwise turn (3×2) that cell is the top-right
    expect(rotateGrab({ x: 0, y: 0 }, { w: 3, h: 2 }, true)).toEqual({ x: 2, y: 0 });
    // bottom-left (0,2) of the 2×3 → top-left of the 3×2
    expect(rotateGrab({ x: 0, y: 2 }, { w: 3, h: 2 }, true)).toEqual({ x: 0, y: 0 });
    // turning back undoes it
    for (const g of [{ x: 0, y: 0 }, { x: 1, y: 2 }, { x: 0, y: 1 }]) {
      const there = rotateGrab(g, { w: 3, h: 2 }, true);
      expect(rotateGrab(there, { w: 2, h: 3 }, false)).toEqual(g);
    }
  });

  it('turns sim reasons into words and keeps the sim message', () => {
    expect(reasonText('two_handed')).toMatch(/two-hander/);
    expect(reasonText('requirements', 'STR 17')).toBe('Requirements not met: STR 17');
    expect(reasonText('some_new_reason')).toBe('some new reason');
  });
});
