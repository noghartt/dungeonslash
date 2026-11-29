import { describe, expect, it, vi } from 'vitest';
import { LONG_PRESS_MS, LongPress, TOUCH_SLOP, claimTip, clickFromTouch, focusFromTouch, isTouch, nearestWithin, noteKey, notePress, recentTouch, rectDistance, suppressReleaseClick } from './touch';

describe('long press recogniser', () => {
  it('fires after the delay when the finger stays put, and the press is then a hold', () => {
    vi.useFakeTimers();
    const hold = vi.fn();
    const lp = new LongPress(hold);
    lp.start(100, 100);
    vi.advanceTimersByTime(LONG_PRESS_MS - 1);
    expect(hold).not.toHaveBeenCalled();
    expect(lp.move(103, 104)).toBe(true); // a fingertip wobbles
    vi.advanceTimersByTime(1);
    expect(hold).toHaveBeenCalledWith(100, 100);
    expect(lp.fired).toBe(true);
    // moving after it fired does not undo it
    expect(lp.move(160, 160)).toBe(true);
    expect(lp.end()).toBe('hold');
    vi.useRealTimers();
  });

  it('a lift before the delay is a tap and never fires', () => {
    vi.useFakeTimers();
    const hold = vi.fn();
    const lp = new LongPress(hold);
    lp.start(10, 10);
    vi.advanceTimersByTime(200);
    expect(lp.end()).toBe('tap');
    vi.advanceTimersByTime(LONG_PRESS_MS * 2);
    expect(hold).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('moving more than the slop cancels it (a drag or a pan took over)', () => {
    vi.useFakeTimers();
    const hold = vi.fn();
    const lp = new LongPress(hold);
    lp.start(0, 0);
    expect(lp.move(TOUCH_SLOP, 0)).toBe(true); // exactly the slop is still a press
    expect(lp.move(TOUCH_SLOP + 1, 0)).toBe(false);
    expect(lp.move(0, 0)).toBe(false); // coming back does not re-arm
    vi.advanceTimersByTime(LONG_PRESS_MS * 2);
    expect(hold).not.toHaveBeenCalled();
    expect(lp.end()).toBe('moved');
    vi.useRealTimers();
  });

  it('measures the slop as a distance, honours its config and can be cancelled', () => {
    const timers: (() => void)[] = [];
    const hold = vi.fn();
    const lp = new LongPress(hold, { delay: 300, slop: 5, setTimer: (fn) => timers.push(fn), clearTimer: () => timers.splice(0) });
    lp.start(0, 0);
    expect(lp.move(4, 3)).toBe(true); // 5 px diagonal
    expect(lp.move(4, 4)).toBe(false); // 5.66 px
    lp.start(0, 0);
    lp.cancel();
    timers.forEach((t) => t());
    expect(hold).not.toHaveBeenCalled();
    expect(lp.end()).toBe('cancelled');
  });
});

describe('pointer type', () => {
  it('uses the event type, else the last press', () => {
    notePress('mouse', 0);
    expect(isTouch({ pointerType: 'touch' })).toBe(true);
    expect(isTouch({ pointerType: 'mouse' })).toBe(false);
    expect(isTouch({})).toBe(false);
    notePress('touch', 0);
    expect(isTouch({})).toBe(true);
    expect(isTouch({ pointerType: 'pen' })).toBe(false);
    expect(isTouch()).toBe(true);
    notePress('touch', performance.now());
    expect(recentTouch()).toBe(true);
    notePress('mouse', performance.now());
    expect(recentTouch()).toBe(false);
  });
});

describe('tap assist', () => {
  const r = (left: number, top: number, w: number, h: number) => ({ left, top, right: left + w, bottom: top + h });
  it('measures the distance to a rectangle (0 inside)', () => {
    expect(rectDistance(5, 5, r(0, 0, 10, 10))).toBe(0);
    expect(rectDistance(13, 5, r(0, 0, 10, 10))).toBe(3);
    expect(rectDistance(13, 14, r(0, 0, 10, 10))).toBe(5);
  });
  it('picks the nearest control within the radius, never a farther one', () => {
    // two small buttons 2 px apart in a row
    const rects = [r(0, 0, 20, 13), r(22, 0, 20, 13)];
    expect(nearestWithin(10, 18, rects, 6)).toBe(0); // 5 px below the first
    expect(nearestWithin(21.5, 5, rects, 6)).toBe(1); // in the gap, nearer the second
    expect(nearestWithin(20.5, 5, rects, 6)).toBe(0);
    expect(nearestWithin(10, 20, rects, 6)).toBe(-1); // 7 px away: too far
  });
});

describe('clicks and focus by origin, not by time', () => {
  it('a click made by a finger is a touch click however long the finger rested; keyboard clicks never are', () => {
    notePress('touch', 0); // long ago: no time window
    expect(clickFromTouch({ detail: 1 })).toBe(true);
    expect(clickFromTouch({ detail: 1, pointerType: 'touch' })).toBe(true);
    expect(clickFromTouch({ detail: 1, pointerType: 'mouse' })).toBe(false);
    expect(clickFromTouch({ detail: 0 })).toBe(false); // Enter / Space / element.click()
    expect(focusFromTouch()).toBe(true);
    noteKey(); // a key after the tap: focus and clicks are the keyboard's now
    expect(focusFromTouch()).toBe(false);
    expect(clickFromTouch({ detail: 1 })).toBe(false);
    notePress('mouse', 0);
    expect(clickFromTouch({ detail: 1 })).toBe(false);
  });

  it('the innermost tooltip anchor claims a press, once', () => {
    const e = new Event('pointerdown');
    expect(claimTip(e)).toBe(true);
    expect(claimTip(e)).toBe(false);
    expect(claimTip(new Event('pointerdown'))).toBe(true);
  });
});

describe('a held press swallows the click of its own release, nothing else', () => {
  /** A minimal event target (Node's EventTarget does not drop a capture listener removed during its dispatch). */
  class FakeWin {
    private readonly map = new Map<string, Set<(e: Event) => void>>();
    addEventListener(type: string, fn: (e: Event) => void): void {
      if (!this.map.has(type)) this.map.set(type, new Set());
      this.map.get(type)?.add(fn);
    }
    removeEventListener(type: string, fn: (e: Event) => void): void {
      this.map.get(type)?.delete(fn);
    }
    /** true when the page's own listener would have heard it */
    fire(type: string): boolean {
      let stopped = false;
      const e = { type, preventDefault() {}, stopPropagation() { stopped = true; }, stopImmediatePropagation() { stopped = true; } } as unknown as Event;
      for (const fn of [...(this.map.get(type) ?? [])]) fn(e);
      return !stopped;
    }
  }
  const make = (): { fake: FakeWin; win: Window } => {
    const fake = new FakeWin();
    return { fake, win: fake as unknown as Window };
  };

  it('swallows the release click, then lets the next one through', () => {
    const { fake, win } = make();
    suppressReleaseClick(500, win);
    expect(fake.fire('click')).toBe(false);
    expect(fake.fire('click')).toBe(true);
  });

  it('a release without a click does not eat the next real action (cleared by the next press or key)', () => {
    const { fake, win } = make();
    suppressReleaseClick(500, win);
    fake.fire('pointerdown');
    expect(fake.fire('click')).toBe(true);
    suppressReleaseClick(500, win);
    fake.fire('keydown');
    expect(fake.fire('click')).toBe(true);
  });

  it('expires on its own', () => {
    vi.useFakeTimers();
    const { fake, win } = make();
    suppressReleaseClick(500, win);
    vi.advanceTimersByTime(501);
    expect(fake.fire('click')).toBe(true);
    vi.useRealTimers();
  });
});
