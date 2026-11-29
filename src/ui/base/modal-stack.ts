/**
 * The modal stack's rules, DOM-free (ADR 0033): windows open on top of each other; only the top one answers Back
 * (closing it, or swallowing the press when it must be answered); Tab cycles inside it; when the top one closes the
 * focus goes back to what opened it, while a window closing under another one leaves the focus alone.
 */
export class ModalStack<T> {
  private items: { seq: number; value: T }[] = [];
  private next = 1;

  /** Open a window on top; returns its number (higher = opened later). */
  push(value: T): number {
    const seq = this.next++;
    this.items.push({ seq, value });
    return seq;
  }

  /** Close a window (by number); says whether it was the top one (then the focus goes back to its opener). */
  remove(seq: number): { removed: boolean; wasTop: boolean } {
    const at = this.items.findIndex((i) => i.seq === seq);
    if (at < 0) return { removed: false, wasTop: false };
    const wasTop = at === this.items.length - 1;
    this.items.splice(at, 1);
    return { removed: true, wasTop };
  }

  top(): T | undefined {
    return this.items[this.items.length - 1]?.value;
  }

  get size(): number {
    return this.items.length;
  }
}

/** What Back does with a stack whose top window is `top`. */
export function backOutcome(top: { closable: boolean } | undefined): 'pass' | 'close' | 'swallow' {
  if (!top) return 'pass';
  return top.closable ? 'close' : 'swallow';
}

/** Tab inside a window: the next index (Shift+Tab: the previous), wrapping; from outside the list, the first / last. */
export function cycleIndex(at: number, length: number, backwards: boolean): number {
  if (length <= 0) return -1;
  if (backwards) return at <= 0 || at >= length ? length - 1 : at - 1;
  return at < 0 || at >= length - 1 ? 0 : at + 1;
}
