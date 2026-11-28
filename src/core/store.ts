/**
 * A tiny state container with a @preact/signals bridge.
 *
 * The game keeps ONE `GameState` (plain JSON). Sim actions mutate the state they are given, so the store works
 * copy-on-write at the root: `update(fn)` hands `fn` a deep clone (the DRAFT), and when `fn` returns the draft
 * becomes the new state. Consequences worth knowing:
 *
 *  - Every committed update yields a NEW object graph. Components and `select`ed signals always see a change;
 *    nothing has to be marked dirty by hand. Never keep references to objects of an older state across updates:
 *    keep ids and look things up again.
 *  - An update is atomic. If `fn` throws, or returns a failed `Result` (`{ ok: false }`), the draft is thrown away
 *    and the state does not change.
 *  - Nested `update` calls join the outer draft; subscribers are notified once, when the outermost one commits.
 *    A transaction is all-or-nothing: if ANY nested update throws or returns a failed Result, the whole outer
 *    transaction is discarded when it ends, even if the outer function caught the error and returned success.
 *    (To try an action and fall back to another, use two separate top-level updates.)
 *
 * Read with `store.signal.value` inside components (subscribes them), with `store.get()` elsewhere.
 */
import { batch, computed, signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';

export interface Store<T> {
  /** The current state as a signal. */
  readonly signal: ReadonlySignal<T>;
  /** Counts committed changes; handy as an effect dependency or a cheap "dirty" marker. */
  readonly revision: ReadonlySignal<number>;
  /** The current state, without subscribing. Treat it as read-only. */
  get(): T;
  /** Replace the whole state (loading a save). */
  set(next: T): void;
  /** Run `fn` on a draft copy and commit it. Returns what `fn` returns. See the file comment. */
  update<R>(fn: (draft: T) => R): R;
  /** A derived signal; recomputed when the state changes, notifies when the selected value changes. */
  select<R>(selector: (state: T) => R): ReadonlySignal<R>;
  /** Called after every committed change with the new and the previous state. Returns the unsubscribe function. */
  subscribe(listener: (state: T, previous: T) => void): () => void;
}

export interface StoreOptions<T> {
  /** How drafts are copied. Default `structuredClone`. */
  clone?: (state: T) => T;
}

function isFailedResult(value: unknown): boolean {
  return typeof value === 'object' && value !== null && (value as { ok?: unknown }).ok === false;
}

export function createStore<T>(initial: T, options: StoreOptions<T> = {}): Store<T> {
  const clone = options.clone ?? ((state: T): T => structuredClone(state));
  const current = signal<T>(initial);
  const revision = signal(0);
  let listeners: ((state: T, previous: T) => void)[] = [];
  let draft: T | null = null;
  let depth = 0;
  /** A nested update failed: the transaction in progress must not commit. */
  let poisoned = false;

  const commit = (next: T): void => {
    const previous = current.peek();
    batch(() => {
      current.value = next;
      revision.value = revision.peek() + 1;
    });
    for (const listener of listeners) listener(next, previous);
  };

  return {
    signal: current,
    revision,
    get: () => current.peek(),
    set(next) {
      if (depth > 0) throw new Error('store.set() inside store.update()');
      commit(next);
    },
    update<R>(fn: (draft: T) => R): R {
      if (depth > 0) {
        // join the transaction in progress; any failure in here poisons the whole of it
        depth++;
        try {
          const nested = fn(draft as T);
          if (isFailedResult(nested)) poisoned = true;
          return nested;
        } catch (error) {
          poisoned = true;
          throw error;
        } finally {
          depth--;
        }
      }
      const working = clone(current.peek());
      draft = working;
      depth = 1;
      poisoned = false;
      let result: R;
      let failed: boolean;
      try {
        result = fn(working);
      } finally {
        failed = poisoned;
        depth = 0;
        draft = null;
        poisoned = false;
      }
      if (!failed && !isFailedResult(result)) commit(working);
      return result;
    },
    select: (selector) => computed(() => selector(current.value)),
    subscribe(listener) {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((l) => l !== listener);
      };
    },
  };
}
