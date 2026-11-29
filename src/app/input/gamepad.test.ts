import { describe, expect, it } from 'vitest';
import { REPEAT_DELAY_MS, REPEAT_MS, newPadMemory, padPresses, readPad, releaseAll } from './gamepad';
import type { PadInput } from './actions';

const pad = (pressed: number[], axes: number[] = [0, 0, 0, 0]) => ({
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })),
  axes,
});

describe('gamepad readings', () => {
  it('reads standard-mapping buttons and stick directions', () => {
    expect([...readPad(pad([0, 9, 12]))].sort()).toEqual(['a', 'start', 'up']);
    expect([...readPad(pad([], [-0.9, 0.2, 0, 0.7]))].sort()).toEqual(['lsLeft', 'rsDown']);
    // under the threshold: nothing
    expect([...readPad(pad([], [0.3, -0.4, 0, 0]))]).toEqual([]);
    // an analogue trigger counts past half way
    const p = pad([]);
    p.buttons[7] = { pressed: false, value: 0.8 };
    expect([...readPad(p)]).toEqual(['rt']);
  });

  it('reports a press once, and repeats held directions after a delay', () => {
    const m = newPadMemory();
    const r = (inputs: PadInput[]) => new Set<PadInput>(inputs);
    expect(padPresses(m, r(['a', 'down']), 0)).toEqual([
      { input: 'a', repeat: false },
      { input: 'down', repeat: false },
    ]);
    expect(padPresses(m, r(['a', 'down']), 100)).toEqual([]);
    expect(padPresses(m, r(['a', 'down']), REPEAT_DELAY_MS)).toEqual([{ input: 'down', repeat: true }]);
    expect(padPresses(m, r(['a', 'down']), REPEAT_DELAY_MS + 10)).toEqual([]);
    expect(padPresses(m, r(['a', 'down']), REPEAT_DELAY_MS + REPEAT_MS)).toEqual([{ input: 'down', repeat: true }]);
    // released (both reported, so hold actions end) and pressed again: a new press
    expect(padPresses(m, r([]), 1000)).toEqual([
      { input: 'a', repeat: false, release: true },
      { input: 'down', repeat: false, release: true },
    ]);
    expect(padPresses(m, r(['a']), 1010)).toEqual([{ input: 'a', repeat: false }]);
  });

  it('lets go of everything on hide / disconnect: no repeat deadline survives, the next reading is a fresh press', () => {
    const m = newPadMemory();
    const r = (inputs: PadInput[]) => new Set<PadInput>(inputs);
    padPresses(m, r(['down', 'x']), 0);
    expect(releaseAll(m)).toEqual([
      { input: 'down', repeat: false, release: true },
      { input: 'x', repeat: false, release: true },
    ]);
    expect(m.held.size).toBe(0);
    // long after (the page was hidden), still held: one press, no burst of overdue repeats
    expect(padPresses(m, r(['down']), 60000)).toEqual([{ input: 'down', repeat: false }]);
    expect(padPresses(m, r(['down']), 60016)).toEqual([]);
  });

  it('an input held when the pad is first read (or read afresh after a hidden page) neither presses nor repeats', () => {
    const m = newPadMemory();
    m.held.set('down', { since: 0, repeats: Number.POSITIVE_INFINITY });
    const r = (inputs: PadInput[]) => new Set<PadInput>(inputs);
    expect(padPresses(m, r(['down']), REPEAT_DELAY_MS * 10)).toEqual([]);
    expect(padPresses(m, r([]), REPEAT_DELAY_MS * 11)).toEqual([{ input: 'down', repeat: false, release: true }]);
    expect(padPresses(m, r(['down']), REPEAT_DELAY_MS * 12)).toEqual([{ input: 'down', repeat: false }]);
  });
});
