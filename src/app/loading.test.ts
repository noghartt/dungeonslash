import { describe, expect, it } from 'vitest';
import { LOADING_FLAVOUR, loading, loadingActive, loadingProgress, onLoadingError, runLoading } from './loading';
import type { LoadingClock, LoadingState } from './loading';

/** A clock where every step costs `cost` ms and pauses are free. */
function fakeClock(cost: number, budgetMs = 10): LoadingClock & { t: number; pauses: number; seen: LoadingState[] } {
  const clock = {
    t: 0,
    pauses: 0,
    seen: [] as LoadingState[],
    budgetMs,
    now: () => clock.t,
    pause: async () => {
      clock.pauses += 1;
      if (loading.peek()) clock.seen.push(loading.peek()!);
      clock.t += 1;
    },
  };
  return Object.assign(clock, { cost });
}

const steps = (n: number, clock: { t: number }, cost: number, log: number[] = []) =>
  Array.from({ length: n }, (_, i) => ({
    label: `step ${i}`,
    run: () => {
      log.push(i);
      clock.t += cost;
    },
  }));

describe('runLoading', () => {
  it('runs every step once, in order, and clears the signal when done', async () => {
    const clock = fakeClock(4);
    const log: number[] = [];
    expect(loading.peek()).toBeNull();
    const job = runLoading({ title: 'Descending', steps: steps(25, clock, 4, log), minMs: 0 }, clock);
    await job;
    expect(log).toEqual(Array.from({ length: 25 }, (_, i) => i));
    expect(loading.peek()).toBeNull();
    expect(loadingActive.peek()).toBe(false);
  });

  it('slices the work by the time budget so the page can paint between slices', async () => {
    const clock = fakeClock(4, 10);
    await runLoading({ title: 't', steps: steps(30, clock, 4), minMs: 0 }, clock);
    // 3 steps of 4 ms fill a 10 ms budget: about ten slices, never one long block
    expect(clock.pauses).toBeGreaterThanOrEqual(10);
    expect(clock.pauses).toBeLessThanOrEqual(13);
    const done = clock.seen.map((s) => s.done);
    expect([...done].sort((a, b) => a - b)).toEqual(done);
    expect(clock.seen.every((s) => s.total === 30 && s.title === 't' && LOADING_FLAVOUR.includes(s.flavour))).toBe(true);
    expect(loadingProgress(clock.seen[clock.seen.length - 1])).toBe(1);
    expect(loadingProgress(clock.seen[0])).toBe(0);
  });

  it('a step slower than the budget still makes progress (one step per slice)', async () => {
    const clock = fakeClock(50, 10);
    const log: number[] = [];
    await runLoading({ title: 't', steps: steps(4, clock, 50, log), minMs: 0 }, clock);
    expect(log).toEqual([0, 1, 2, 3]);
    expect(clock.pauses).toBeGreaterThanOrEqual(5);
  });

  it('a step that throws is reported and skipped', async () => {
    const clock = fakeClock(1);
    const errors: unknown[] = [];
    onLoadingError((e) => errors.push(e));
    const ran: string[] = [];
    await runLoading(
      {
        title: 't',
        minMs: 0,
        steps: [
          { label: 'a', run: () => ran.push('a') },
          {
            label: 'b',
            run: () => {
              throw new Error('boom');
            },
          },
          { label: 'c', run: () => ran.push('c') },
        ],
      },
      clock,
    );
    onLoadingError(() => undefined);
    expect(ran).toEqual(['a', 'c']);
    expect(errors).toHaveLength(1);
    expect(loading.peek()).toBeNull();
  });

  it('stays up for the minimum time, and jobs queue behind each other', async () => {
    const clock = fakeClock(1);
    const order: string[] = [];
    const a = runLoading({ title: 'a', minMs: 40, steps: [{ label: 'a1', run: () => order.push('a1') }] }, clock);
    const b = runLoading({ title: 'b', minMs: 0, steps: [{ label: 'b1', run: () => order.push('b1') }] }, clock);
    await a;
    expect(clock.t).toBeGreaterThanOrEqual(40);
    await b;
    expect(order).toEqual(['a1', 'b1']);
    expect(clock.seen.some((s) => s.title === 'a')).toBe(true);
    expect(clock.seen.some((s) => s.title === 'b')).toBe(true);
    expect(loading.peek()).toBeNull();
  });

  it('an empty job resolves at once', async () => {
    const clock = fakeClock(1);
    await runLoading({ title: 'nothing', steps: [], minMs: 0 }, clock);
    expect(loading.peek()).toBeNull();
  });
});
