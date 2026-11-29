import { describe, expect, it } from 'vitest';
import { ModalStack, backOutcome, cycleIndex } from './modal-stack';

describe('modal stack', () => {
  it('only the top window owns Back; a mandatory top swallows it', () => {
    const s = new ModalStack<{ name: string; closable: boolean }>();
    expect(backOutcome(s.top())).toBe('pass');
    const parent = s.push({ name: 'parent', closable: true });
    const child = s.push({ name: 'child', closable: false });
    expect(s.top()?.name).toBe('child');
    // one press: the mandatory child swallows it, the parent behind it stays
    expect(backOutcome(s.top())).toBe('swallow');
    expect(s.remove(child)).toEqual({ removed: true, wasTop: true });
    expect(backOutcome(s.top())).toBe('close');
    expect(s.top()?.name).toBe('parent');
    expect(s.remove(parent).wasTop).toBe(true);
    expect(s.size).toBe(0);
  });

  it('a window closing under another one is not the top (the focus stays in the top one)', () => {
    const s = new ModalStack<string>();
    const a = s.push('a');
    s.push('b');
    expect(s.remove(a)).toEqual({ removed: true, wasTop: false });
    expect(s.top()).toBe('b');
    expect(s.remove(a).removed).toBe(false);
  });

  it('Tab cycles inside the window', () => {
    expect(cycleIndex(0, 3, false)).toBe(1);
    expect(cycleIndex(2, 3, false)).toBe(0);
    expect(cycleIndex(-1, 3, false)).toBe(0);
    expect(cycleIndex(0, 3, true)).toBe(2);
    expect(cycleIndex(-1, 3, true)).toBe(2);
    expect(cycleIndex(2, 3, true)).toBe(1);
    expect(cycleIndex(0, 0, false)).toBe(-1);
  });
});
