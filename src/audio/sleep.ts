// Keeps an AudioContext in step with what the host wants while the page comes and goes (ADR 0027):
// ASLEEP while the page is hidden (nothing sounds, nothing is scheduled into the dark), AWAKE while it is visible.
//
// `context.resume()` and `suspend()` are asynchronous — the state changes some time after the call, and a resume that
// wants a user gesture (iOS) may settle only at the next tap. So the wish is kept here, apart from the context's
// state, and the two are reconciled whenever either may have moved: on every `statechange`, and when a `resume()` or
// `suspend()` this control asked for settles (a browser that resolves the promise without, or before, the event is
// covered too). Both orders:
//  - visible → hidden before a pending RESUME lands (also a gesture's resume landing just as the phone is locked):
//    the context is suspended the moment that resume arrives, instead of playing on unseen;
//  - hidden → visible before a pending SUSPEND lands: the context still reads 'running', so there is nothing to
//    resume yet — it is resumed the moment that suspend arrives, instead of staying silent until the next tap.
// Nothing here delays a gesture: the engine calls `context.resume()` itself, synchronously in the gesture's handler
// (`init()`), and tells this control afterwards (`check()`).

/** The part of an AudioContext this needs (so it can be tested without one). */
export interface SleepyContext {
  readonly state: string;
  suspend(): Promise<void>;
  resume(): Promise<void>;
  addEventListener(type: 'statechange', listener: () => void): void;
  removeEventListener(type: 'statechange', listener: () => void): void;
}

export class SleepControl {
  private context: SleepyContext | null = null;
  /** what the host wants: silence */
  private asleep = false;
  /**
   * the context has been seen running: from then on, whenever it is not running on a visible page (this control
   * suspended it, a suspend of ours landed late, iOS interrupted it) it is ours to bring back. A context that never
   * ran is still waiting for its first gesture and is left alone.
   */
  private ran = false;

  /** The host's wish, whatever the context is doing right now. */
  get sleeping(): boolean {
    return this.asleep;
  }

  /** Watch a context (the engine's live one). A context attached while asleep is suspended as soon as it runs. */
  attach(context: SleepyContext): void {
    this.detach();
    this.context = context;
    this.ran = false;
    context.addEventListener('statechange', this.onStateChange);
    void this.settle();
  }

  detach(): void {
    this.context?.removeEventListener('statechange', this.onStateChange);
    this.context = null;
    this.ran = false;
  }

  /** The page is hidden: be silent until `wake()`. */
  sleep(): Promise<void> {
    this.asleep = true;
    return this.settle();
  }

  /**
   * The page is visible again: sound again if this had stopped the context. A context that never ran (still waiting
   * for its first gesture) is left alone; where the browser wants a gesture for the resume, the next one does it.
   */
  wake(): Promise<void> {
    this.asleep = false;
    return this.settle();
  }

  /** The engine resumed the context itself (a gesture) and that has settled: make sure it is still wanted. */
  check(): void {
    void this.settle();
  }

  private readonly onStateChange = (): void => {
    void this.settle();
  };

  /**
   * After a resume / suspend of ours has settled: reconcile again if the wish changed while it was in flight or
   * the context moved (with or without a `statechange`). A request that changed nothing — refused until a gesture —
   * is not repeated here, so this cannot spin.
   */
  private after(request: Promise<void>, context: SleepyContext, stateBefore: string, wishBefore: boolean): Promise<void> {
    const again = (): Promise<void> | undefined => {
      if (this.context !== context) return undefined;
      if (this.asleep !== wishBefore || context.state !== stateBefore) return this.settle();
      return undefined;
    };
    return request.then(again, again);
  }

  /** Bring the context towards the wish. Called on every wish and on every change of the context's state. */
  private settle(): Promise<void> {
    const c = this.context;
    if (!c || c.state === 'closed') return Promise.resolve();
    if (this.asleep) {
      // not running (yet): nothing to stop now — if a pending resume lands, its statechange brings us back here
      if (c.state !== 'running') return Promise.resolve();
      this.ran = true;
      return this.after(c.suspend(), c, c.state, true);
    }
    if (c.state === 'running') {
      this.ran = true;
      return Promise.resolve();
    }
    // 'interrupted': iOS took a playing context away (a call, Siri, the app switcher)
    if (!this.ran && c.state !== 'interrupted') return Promise.resolve();
    return this.after(c.resume(), c, c.state, false);
  }
}
