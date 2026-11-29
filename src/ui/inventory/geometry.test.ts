import { describe, expect, it } from 'vitest';
import { TOUCH_LIFT_GAP, dropCell, fitScale, liftedPoint, rotateGrab } from './geometry';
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

  it('lifts an item carried by touch above the finger (ghost bottom = finger − gap)', () => {
    const cell = 16;
    for (const [foot, grab] of [[{ w: 1, h: 1 }, { x: 0, y: 0 }], [{ w: 2, h: 3 }, { x: 1, y: 0 }], [{ w: 2, h: 3 }, { x: 0, y: 2 }]] as const) {
      const finger = { x: 300, y: 200 }; // away from the bottom edge: the full lift
      const p = liftedPoint(finger, foot, grab, cell);
      expect(p.x).toBe(finger.x);
      // the ghost is drawn with the grab cell centred on p: its bottom edge
      const bottom = p.y - grab.y * cell - cell / 2 + foot.h * cell;
      expect(bottom).toBe(finger.y - TOUCH_LIFT_GAP);
    }
    // near the top of the view the ghost stops at the edge instead of leaving it
    const p = liftedPoint({ x: 50, y: 20 }, { w: 1, h: 3 }, { x: 0, y: 1 }, cell);
    expect(p.y - 1 * cell - cell / 2).toBe(0);
  });

  it('shrinks the lift toward the bottom edge so the lowest rows stay reachable, steadily', () => {
    const cell = 24;
    // a 3-row item grabbed by its top row: the full lift is 12 + 3·24 − 12 = 72 view px
    const foot = { w: 1, h: 3 };
    const grab = { x: 0, y: 0 };
    expect(liftedPoint({ x: 0, y: 200 }, foot, grab, cell).y).toBe(128);
    // at the bottom edge the item is aimed at the finger itself
    expect(liftedPoint({ x: 0, y: 360 }, foot, grab, cell).y).toBe(360);
    // the last rows (340–358: a counter at the bottom) are reached by some finger position
    const aims: number[] = [];
    for (let y = 200; y <= 360; y += 0.5) aims.push(liftedPoint({ x: 0, y }, foot, grab, cell).y);
    for (let i = 1; i < aims.length; i++) expect(aims[i]).toBeGreaterThan(aims[i - 1] as number);
    expect(aims.some((a) => a >= 345 && a <= 355)).toBe(true);
  });

  it('turns sim reasons into words and keeps the sim message', () => {
    expect(reasonText('two_handed')).toMatch(/two-hander/);
    expect(reasonText('requirements', 'STR 17')).toBe('Requirements not met: STR 17');
    expect(reasonText('some_new_reason')).toBe('some new reason');
  });
});
