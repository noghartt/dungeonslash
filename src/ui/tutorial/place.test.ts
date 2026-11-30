import { describe, expect, it } from 'vitest';
import { VIEW, overlapArea, padRect, placeCard, unionRect } from './place';
import type { Rect } from './place';

const card = { w: 236, h: 90 };
const inside = (p: { left: number; top: number }, size = card): boolean => p.left >= 0 && p.top >= 0 && p.left + size.w <= VIEW.w && p.top + size.h <= VIEW.h;
const clear = (p: { left: number; top: number }, a: Rect, size = card): boolean => overlapArea({ x: p.left, y: p.top, w: size.w, h: size.h }, a) === 0;

describe('placeCard', () => {
  it('centres a card about the whole screen', () => {
    expect(placeCard(null, card)).toEqual({ side: 'center', left: 202, top: 135 });
  });

  it('goes below, else above, else beside, never over the anchor and never off the view', () => {
    const top: Rect = { x: 3, y: 0, w: 157, h: 16 };
    const below = placeCard(top, card);
    expect(below.side).toBe('below');
    expect(inside(below) && clear(below, top)).toBe(true);
    const dock: Rect = { x: 6, y: 329, w: 628, h: 25 };
    const above = placeCard(dock, card);
    expect(above.side).toBe('above');
    expect(inside(above) && clear(above, dock)).toBe(true);
    const tall: Rect = { x: 6, y: 55, w: 101, h: 294 };
    const right = placeCard(tall, card);
    expect(right.side).toBe('right');
    expect(inside(right) && clear(right, tall)).toBe(true);
    const tallRight: Rect = { x: 520, y: 40, w: 110, h: 300 };
    const left = placeCard(tallRight, card);
    expect(left.side).toBe('left');
    expect(inside(left) && clear(left, tallRight)).toBe(true);
  });

  it('slides along its side to stay inside the view at the corners', () => {
    for (const a of [
      { x: 0, y: 0, w: 20, h: 20 },
      { x: 620, y: 0, w: 20, h: 20 },
      { x: 0, y: 340, w: 20, h: 20 },
      { x: 620, y: 340, w: 20, h: 20 },
    ]) {
      const p = placeCard(a, card);
      expect(inside(p)).toBe(true);
      expect(clear(p, a)).toBe(true);
    }
  });

  it('sweeps the view: every anchor that leaves room somewhere gets a clear spot', () => {
    for (let x = 0; x <= 600; x += 40) {
      for (let y = 0; y <= 330; y += 30) {
        for (const [w, h] of [
          [20, 20],
          [160, 60],
          [300, 200],
        ] as const) {
          const a = { x, y, w: Math.min(w, 640 - x), h: Math.min(h, 360 - y) };
          const p = placeCard(a, card);
          expect(inside(p)).toBe(true);
          const room = a.y >= card.h + 8 || 360 - (a.y + a.h) >= card.h + 8 || a.x >= card.w + 8 || 640 - (a.x + a.w) >= card.w + 8;
          if (room) expect(clear(p, a)).toBe(true);
        }
      }
    }
  });

  it('with no room anywhere, hides as little of the anchor as it can', () => {
    const huge: Rect = { x: 10, y: 10, w: 620, h: 300 };
    const p = placeCard(huge, card);
    expect(p.side).toBe('corner');
    expect(inside(p)).toBe(true);
    expect(overlapArea({ x: p.left, y: p.top, w: card.w, h: card.h }, huge)).toBeLessThan(card.w * card.h);
  });
});

describe('rect helpers', () => {
  it('unions and pads inside the view', () => {
    expect(unionRect([])).toBeNull();
    expect(unionRect([{ x: 10, y: 10, w: 5, h: 5 }, { x: 30, y: 2, w: 10, h: 4 }])).toEqual({ x: 10, y: 2, w: 30, h: 13 });
    expect(padRect({ x: 1, y: 1, w: 10, h: 10 }, 3)).toEqual({ x: 0, y: 0, w: 14, h: 14 });
    expect(padRect({ x: 630, y: 350, w: 10, h: 10 }, 3)).toEqual({ x: 627, y: 347, w: 13, h: 13 });
  });
});
