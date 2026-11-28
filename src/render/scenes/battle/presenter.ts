/**
 * Plays a `Timeline` on a clock the scene advances: runs every cue whose time has come, in order, exactly once.
 * Speed is the caller's business (it scales the dt it passes), pausing is not calling `advance`, and `skip()`
 * runs what is left at once with `instant = true` (the sink then applies state and drops the show).
 */
import type { Op, Timeline } from './timeline';

export interface PresenterSink {
  /** Carry out a cue. `instant`: the timeline is being skipped: apply the state change, no sound, no flourish. */
  run(op: Op, instant: boolean): void;
}

export class Presenter {
  private timeline: Timeline | null = null;
  private next = 0;
  private clock = 0;

  constructor(private readonly sink: PresenterSink) {}

  /** A timeline is loaded and not finished. */
  get busy(): boolean {
    return this.timeline !== null;
  }

  /** ms into the current timeline. */
  get time(): number {
    return this.clock;
  }

  /** 0..1 of the current timeline (1 when idle). */
  get progress(): number {
    const tl = this.timeline;
    return tl && tl.duration > 0 ? Math.min(1, this.clock / tl.duration) : 1;
  }

  load(timeline: Timeline): void {
    if (this.timeline) this.skip();
    this.timeline = timeline;
    this.next = 0;
    this.clock = 0;
    // cues at 0 start with the timeline, and an empty timeline is over at once
    this.advance(0);
  }

  /** Move the clock and run the cues that are due. Returns true when the timeline finished in this call. */
  advance(dtMs: number): boolean {
    const tl = this.timeline;
    if (!tl) return false;
    this.clock += Math.max(0, dtMs);
    // a cue may load nothing new (the sink never calls load), but guard against re-entrancy all the same
    while (this.timeline === tl && this.next < tl.cues.length) {
      const cue = tl.cues[this.next];
      if (!cue || cue.t > this.clock) break;
      this.next += 1;
      this.sink.run(cue.op, false);
    }
    if (this.timeline === tl && this.next >= tl.cues.length && this.clock >= tl.duration) {
      this.timeline = null;
      return true;
    }
    return false;
  }

  /** Run everything that is left right now. Returns true when there was something to skip. */
  skip(): boolean {
    const tl = this.timeline;
    if (!tl) return false;
    this.timeline = null;
    for (let i = this.next; i < tl.cues.length; i++) {
      const cue = tl.cues[i];
      if (cue) this.sink.run(cue.op, true);
    }
    this.next = tl.cues.length;
    this.clock = tl.duration;
    return true;
  }

  /** Drop the timeline without running the rest (the scene is being torn down). */
  clear(): void {
    this.timeline = null;
    this.next = 0;
    this.clock = 0;
  }
}
