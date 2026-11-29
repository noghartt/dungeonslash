import { describe, expect, it } from 'vitest';
import { FINGER, placeTip } from './tip-place';

const VIEW = { w: 640, h: 360 };
const inside = (p: { left: number; top: number }, s: { w: number; h: number }) => p.left >= 2 && p.top >= 2 && p.left + s.w <= 638 && p.top + s.h <= 358;
const underFinger = (p: { left: number; top: number }, s: { w: number; h: number }, f: { x: number; y: number }) =>
  p.left < f.x + FINGER.right && p.left + s.w > f.x - FINGER.left && p.top < f.y + FINGER.down && p.top + s.h > f.y - FINGER.up;

describe('tooltip placement', () => {
  it('keeps the mouse placement: below the anchor, above when it does not fit', () => {
    expect(placeTip({ x: 100, y: 50, w: 20, h: 20 }, { w: 120, h: 60 }, VIEW)).toEqual({ left: 100, top: 73, side: 'below' });
    expect(placeTip({ x: 100, y: 300, w: 20, h: 20 }, { w: 120, h: 60 }, VIEW)).toEqual({ left: 100, top: 237, side: 'above' });
    expect(placeTip({ x: 600, y: 50, w: 20, h: 20 }, { w: 120, h: 60 }, VIEW).left).toBe(640 - 120 - 2);
  });

  it('puts a touch tip above the finger, else beside it, never under it, always in the view', () => {
    const size = { w: 140, h: 80 };
    for (const [ax, ay] of [[300, 250], [20, 200], [600, 300], [300, 10], [10, 10], [620, 10], [300, 340], [320, 170]] as const) {
      const anchor = { x: ax, y: ay, w: 16, h: 16 };
      const finger = { x: ax + 8, y: ay + 8 };
      const p = placeTip(anchor, size, VIEW, finger);
      expect(inside(p, size), `in view at ${ax},${ay}`).toBe(true);
      expect(underFinger(p, size, finger), `not under the finger at ${ax},${ay}: ${JSON.stringify(p)}`).toBe(false);
    }
    expect(placeTip({ x: 300, y: 250, w: 16, h: 16 }, size, VIEW, { x: 308, y: 258 }).side).toBe('above');
    // no room above (top of the view): beside the finger
    expect(placeTip({ x: 300, y: 10, w: 16, h: 16 }, size, VIEW, { x: 308, y: 18 }).side).toBe('right');
    expect(placeTip({ x: 600, y: 10, w: 16, h: 16 }, size, VIEW, { x: 608, y: 18 }).side).toBe('left');
  });

  it('a tip too big for any clean spot still stays in the view', () => {
    const size = { w: 400, h: 300 };
    const p = placeTip({ x: 300, y: 150, w: 16, h: 16 }, size, VIEW, { x: 308, y: 158 });
    expect(p.left >= 2 && p.top >= 2 && p.left + size.w <= 638 && p.top + size.h <= 358).toBe(true);
  });
});
