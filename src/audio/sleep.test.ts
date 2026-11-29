import { describe, expect, it } from 'vitest';
import { SleepControl, type SleepyContext } from './sleep';

/** An AudioContext as far as SleepControl cares: resume / suspend settle only when the test says so. */
class FakeContext implements SleepyContext {
  state = 'suspended';
  calls: string[] = [];
  private listeners = new Set<() => void>();
  private waiting: { to: string; done: () => void }[] = [];
  /** settle at once (a desktop browser) instead of waiting for `flush()` */
  immediate = false;
  /** change state without firing `statechange` (a browser that resolves the promise first, or forgets the event) */
  mute = false;
  /** the next request is refused: its promise rejects and the state stays */
  refuse = false;
  /**
   * as measured in Chrome with a real AudioContext: `suspend()` flips `state` to 'suspended' synchronously (the
   * promise and the event follow), and after `resume()` the state stays 'suspended' until that resume settles
   */
  chrome = false;

  addEventListener(_type: 'statechange', listener: () => void): void {
    this.listeners.add(listener);
  }
  removeEventListener(_type: 'statechange', listener: () => void): void {
    this.listeners.delete(listener);
  }
  private ask(to: string): Promise<void> {
    if (this.refuse) return Promise.reject(new Error('not allowed'));
    return new Promise<void>((resolve) => {
      this.waiting.push({ to, done: resolve });
      if (this.immediate) this.flush();
    });
  }
  resume(): Promise<void> {
    this.calls.push('resume');
    return this.ask('running');
  }
  suspend(): Promise<void> {
    this.calls.push('suspend');
    if (this.chrome && !this.refuse) this.state = 'suspended';
    return this.ask('suspended');
  }
  /** The browser gets round to the oldest pending request. */
  flush(count = 1): void {
    for (let i = 0; i < count; i++) {
      const next = this.waiting.shift();
      if (!next) return;
      this.set(next.to);
      next.done();
    }
  }
  set(state: string): void {
    if (this.state === state) return;
    this.state = state;
    if (!this.mute) for (const l of [...this.listeners]) l();
  }
  take(): string[] {
    return this.calls.splice(0);
  }
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('SleepControl', () => {
  it('suspends a running context while the page is hidden and resumes it afterwards', async () => {
    const c = new FakeContext();
    c.immediate = true;
    c.state = 'running';
    const sleep = new SleepControl();
    sleep.attach(c);
    await sleep.sleep();
    expect(c.take()).toEqual(['suspend']);
    expect(c.state).toBe('suspended');
    expect(sleep.sleeping).toBe(true);
    await sleep.wake();
    expect(c.take()).toEqual(['resume']);
    expect(c.state).toBe('running');
    // again: each wish costs one call, a repeated wish none
    await sleep.wake();
    await sleep.sleep();
    await sleep.sleep();
    expect(c.take()).toEqual(['suspend']);
  });

  it('leaves a context alone that still waits for its first gesture', async () => {
    const c = new FakeContext(); // created outside a gesture: suspended, never ran
    const sleep = new SleepControl();
    sleep.attach(c);
    await sleep.sleep();
    await sleep.wake();
    expect(c.take()).toEqual([]);
  });

  it('hidden again BEFORE a deferred resume settles: the context is suspended when that resume lands', async () => {
    const c = new FakeContext();
    c.state = 'running';
    const sleep = new SleepControl();
    sleep.attach(c);
    void sleep.sleep();
    c.flush(); // suspended
    expect(c.state).toBe('suspended');
    // visible: the resume is asked for but the browser has not done it yet…
    void sleep.wake();
    expect(c.take()).toEqual(['suspend', 'resume']);
    expect(c.state).toBe('suspended');
    // …and the page is hidden again. Nothing to suspend right now:
    void sleep.sleep();
    expect(c.take()).toEqual([]);
    // the old resume lands: without the reconciliation the music would now play on in the dark
    c.flush();
    expect(c.take()).toEqual(['suspend']);
    c.flush();
    await tick();
    expect(c.state).toBe('suspended');
    expect(sleep.sleeping).toBe(true);
    // and the next time the page is seen it sounds again
    void sleep.wake();
    c.flush();
    expect(c.state).toBe('running');
    expect(c.take()).toEqual(['resume']);
  });

  it("a gesture's resume that lands while the page is hidden is suspended too", async () => {
    const c = new FakeContext(); // waiting for its first gesture
    const sleep = new SleepControl();
    sleep.attach(c);
    // the tap: the engine calls context.resume() itself (init), the browser is slow about it
    const tapped = c.resume();
    c.take();
    // the phone is locked meanwhile
    void sleep.sleep();
    expect(c.take()).toEqual([]);
    c.flush();
    await tapped;
    expect(c.take()).toEqual(['suspend']);
    c.flush();
    expect(c.state).toBe('suspended');
    // unlocked: it had been running, so it is brought back without another tap
    void sleep.wake();
    c.flush();
    expect(c.state).toBe('running');
  });

  it('visible again before a deferred suspend settles: resumed when it lands', async () => {
    const c = new FakeContext();
    c.state = 'running';
    const sleep = new SleepControl();
    sleep.attach(c);
    void sleep.sleep();
    void sleep.wake(); // still 'running': nothing to do yet
    expect(c.take()).toEqual(['suspend']);
    c.flush(); // the suspend lands on a visible page
    expect(c.take()).toEqual(['resume']);
    c.flush();
    expect(c.state).toBe('running');
  });

  // THE race, as Chrome behaves (suspend() reads 'suspended' at once; a resume stays 'suspended' until it settles):
  // show → resume() pending → hide sees 'suspended' and has nothing to suspend → the resume lands → it would play
  // on in the background.
  it('Chrome: hidden during a pending resume ends suspended (with the event, and with the promise alone)', async () => {
    for (const mute of [false, true]) {
      const c = new FakeContext();
      c.chrome = true;
      c.mute = mute;
      c.state = 'running';
      const sleep = new SleepControl();
      sleep.attach(c);
      void sleep.sleep();
      expect(c.state).toBe('suspended'); // synchronously
      c.flush();
      await tick();
      expect(c.take()).toEqual(['suspend']);
      // shown: the resume is in flight, the state still reads 'suspended'
      void sleep.wake();
      expect(c.take()).toEqual(['resume']);
      expect(c.state).toBe('suspended');
      // hidden again: nothing to suspend by the look of it
      void sleep.sleep();
      expect(c.take()).toEqual([]);
      // the resume lands on the hidden page
      c.flush();
      await tick();
      expect(c.take(), `mute ${mute}`).toEqual(['suspend']);
      expect(c.state, `mute ${mute}`).toBe('suspended');
      c.flush();
      await tick();
      expect(c.take()).toEqual([]);
      expect(sleep.sleeping).toBe(true);
      // and shown for good: it sounds again
      void sleep.wake();
      c.flush();
      await tick();
      expect(c.state).toBe('running');
    }
  });

  it('Chrome: shown during a pending suspend ends running', async () => {
    const c = new FakeContext();
    c.chrome = true;
    c.state = 'running';
    const sleep = new SleepControl();
    sleep.attach(c);
    void sleep.sleep();
    void sleep.wake(); // the state already reads 'suspended': resumed at once
    expect(c.take()).toEqual(['suspend', 'resume']);
    c.flush(2);
    await tick();
    c.flush(2); // (a second resume asked when the suspend settled, if any: harmless)
    await tick();
    expect(c.state).toBe('running');
    expect(c.take().every((call) => call === 'resume')).toBe(true);
  });

  // The same two races where the promise is the only news (no `statechange`), resolved by hand:
  it('hide → suspend in flight → show → the suspend resolves: resumed then, not at the next tap', async () => {
    const c = new FakeContext();
    c.state = 'running';
    c.mute = true;
    const sleep = new SleepControl();
    sleep.attach(c);
    const hidden = sleep.sleep();
    expect(c.take()).toEqual(['suspend']);
    // shown again while the context still reads 'running': there is nothing to resume yet
    const shown = sleep.wake();
    expect(c.take()).toEqual([]);
    expect(c.state).toBe('running');
    // the suspend lands on the visible page
    c.flush();
    await tick();
    expect(c.state).toBe('suspended');
    expect(c.take()).toEqual(['resume']);
    c.flush();
    await hidden;
    await shown;
    expect(c.state).toBe('running');
    expect(c.take()).toEqual([]);
  });

  it('show → resume in flight → hide → the resume resolves: suspended then', async () => {
    const c = new FakeContext();
    c.state = 'running';
    c.mute = true;
    const sleep = new SleepControl();
    sleep.attach(c);
    void sleep.sleep();
    c.flush();
    await tick();
    c.take();
    const shown = sleep.wake();
    expect(c.take()).toEqual(['resume']);
    const hidden = sleep.sleep(); // the context still reads 'suspended': nothing to suspend yet
    expect(c.take()).toEqual([]);
    c.flush(); // the resume lands on the hidden page
    await tick();
    expect(c.state).toBe('running');
    expect(c.take()).toEqual(['suspend']);
    c.flush();
    await shown;
    await hidden;
    expect(c.state).toBe('suspended');
    expect(c.take()).toEqual([]);
  });

  it("a gesture's own resume (the engine's, synchronous in the handler) is checked when it settles", async () => {
    const c = new FakeContext(); // waiting for its first gesture
    c.mute = true;
    const sleep = new SleepControl();
    sleep.attach(c);
    const tapped = c.resume().then(() => sleep.check()); // what the engine's init() does
    c.take();
    void sleep.sleep(); // locked before the browser got to it
    c.flush();
    await tapped;
    expect(c.take()).toEqual(['suspend']);
    c.flush();
    await tick();
    expect(c.state).toBe('suspended');
    void sleep.wake();
    expect(c.take()).toEqual(['resume']);
  });

  it('a resume the browser refuses is asked once per wish, never in a loop', async () => {
    const c = new FakeContext();
    c.state = 'running';
    const sleep = new SleepControl();
    sleep.attach(c);
    void sleep.sleep();
    c.flush();
    await tick();
    c.take();
    c.refuse = true; // iOS wants a gesture for this one
    await sleep.wake();
    await tick();
    expect(c.take()).toEqual(['resume']);
    expect(c.state).toBe('suspended');
    // the next wish (or the next gesture's init) tries again
    await sleep.wake();
    expect(c.take()).toEqual(['resume']);
  });

  it('brings back a context iOS interrupted, also when a resume is refused until the next change', async () => {
    const c = new FakeContext();
    c.state = 'running';
    const sleep = new SleepControl();
    sleep.attach(c);
    c.set('interrupted'); // a phone call
    expect(c.take()).toEqual(['resume']);
    // the system ends the interruption by leaving the context suspended: asked again
    c.set('suspended');
    expect(c.take()).toEqual(['resume']);
    c.flush(2);
    expect(c.state).toBe('running');
    // while hidden an interrupted context is not woken
    void sleep.sleep();
    c.flush();
    c.take();
    c.set('interrupted');
    expect(c.take()).toEqual([]);
    void sleep.wake();
    expect(c.take()).toEqual(['resume']);
  });

  it('a rejected resume / suspend is swallowed, a closed or detached context ignored', async () => {
    const c = new FakeContext();
    c.state = 'running';
    c.suspend = () => Promise.reject(new Error('no'));
    const sleep = new SleepControl();
    sleep.attach(c);
    await expect(sleep.sleep()).resolves.toBeUndefined();
    c.state = 'closed';
    await expect(sleep.wake()).resolves.toBeUndefined();
    sleep.detach();
    await expect(sleep.sleep()).resolves.toBeUndefined();
    // a context attached while asleep is suspended as soon as it runs
    const next = new FakeContext();
    sleep.attach(next);
    expect(next.take()).toEqual([]);
    next.set('running');
    expect(next.take()).toEqual(['suspend']);
  });
});
