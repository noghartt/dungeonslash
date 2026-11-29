import { describe, expect, it } from 'vitest';
import { firstCandidate, navScore, nearestInDirection } from './spatial';
import type { Rect } from './spatial';

const cell = (x: number, y: number): Rect => ({ x: x * 24, y: y * 24, w: 24, h: 24 });

describe('spatial navigation', () => {
  const grid: Rect[] = [];
  for (let y = 0; y < 3; y++) for (let x = 0; x < 4; x++) grid.push(cell(x, y));
  const at = (x: number, y: number): number => y * 4 + x;

  it('walks a grid cell by cell', () => {
    const from = cell(1, 1);
    const others = grid.filter((_, i) => i !== at(1, 1));
    const pick = (dir: 'up' | 'down' | 'left' | 'right'): Rect => others[nearestInDirection(from, others, dir)] as Rect;
    expect(pick('right')).toEqual(cell(2, 1));
    expect(pick('left')).toEqual(cell(0, 1));
    expect(pick('up')).toEqual(cell(1, 0));
    expect(pick('down')).toEqual(cell(1, 2));
  });

  it('finds nothing past the edge', () => {
    const from = cell(3, 0);
    expect(nearestInDirection(from, grid.filter((_, i) => i !== at(3, 0)), 'right')).toBe(-1);
    expect(nearestInDirection(from, grid.filter((_, i) => i !== at(3, 0)), 'up')).toBe(-1);
  });

  it('prefers the same row over a nearer diagonal', () => {
    const from: Rect = { x: 0, y: 0, w: 20, h: 10 };
    const diagonal: Rect = { x: 24, y: 30, w: 20, h: 10 };
    const sameRow: Rect = { x: 60, y: 0, w: 20, h: 10 };
    expect(nearestInDirection(from, [diagonal, sameRow], 'right')).toBe(1);
  });

  it('ignores what lies behind or beside', () => {
    const from: Rect = { x: 100, y: 100, w: 20, h: 20 };
    expect(navScore(from, { x: 60, y: 100, w: 20, h: 20 }, 'right')).toBeNull();
    expect(navScore(from, { x: 100, y: 140, w: 20, h: 20 }, 'up')).toBeNull();
    // overlapping the focused rect's centre: not "to the right"
    expect(navScore(from, { x: 105, y: 100, w: 30, h: 20 }, 'right')).toBeNull();
  });

  it('breaks ties between sideways-overlapping candidates by the nearer centre', () => {
    // a wide button above two small ones: from the right one, up lands on the wide one; from the wide one, down
    // lands on the one under its centre
    const wide: Rect = { x: 0, y: 0, w: 100, h: 12 };
    const left: Rect = { x: 0, y: 20, w: 30, h: 12 };
    const mid: Rect = { x: 35, y: 20, w: 30, h: 12 };
    expect(nearestInDirection(wide, [left, mid], 'down')).toBe(1);
  });

  it('starts on the preferred candidate, else the top-left one', () => {
    expect(firstCandidate([cell(2, 2), cell(0, 1), cell(3, 0)])).toBe(2);
    expect(firstCandidate([cell(2, 2), cell(0, 1)], 0)).toBe(0);
    expect(firstCandidate([])).toBe(-1);
  });
});
