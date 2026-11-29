/**
 * A tiny undo log so multi-step inventory actions are all-or-nothing ("an action that returns `{ ok: false }`
 * must leave the state untouched") and so `canPlace` can dry-run `moveItem` exactly. Never stored in state.
 * Rollback restores the same objects at the same array positions, so references held by callers stay valid.
 */
import type { Grid, Placement } from '../types';

export class Tx {
  private readonly undo: (() => void)[] = [];

  /** Set `obj[key]` (recording the old value, or its absence). */
  set<T extends object, K extends keyof T>(obj: T, key: K, value: T[K]): void {
    const had = Object.prototype.hasOwnProperty.call(obj, key);
    const old = obj[key];
    this.undo.push(() => {
      if (had) obj[key] = old;
      else delete obj[key];
    });
    obj[key] = value;
  }

  /**
   * Delete `obj[key]`; a no-op when it is absent. Rollback restores the key at its old position (the object's keys
   * are re-laid in their old order), so a rolled-back state serialises exactly as before.
   */
  unset<T extends object, K extends keyof T>(obj: T, key: K): void {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) return;
    const rec = obj as Record<PropertyKey, unknown>;
    const entries = Object.entries(rec);
    this.undo.push(() => {
      for (const k of Object.keys(rec)) delete rec[k];
      for (const [k, v] of entries) rec[k] = v;
    });
    delete obj[key];
  }

  /** Append a placement. */
  add(grid: Grid, placement: Placement): void {
    grid.items.push(placement);
    this.undo.push(() => {
      const i = grid.items.indexOf(placement);
      if (i >= 0) grid.items.splice(i, 1);
    });
  }

  /** Remove the placement of an item; null when absent. */
  remove(grid: Grid, itemId: string): Placement | null {
    const index = grid.items.findIndex((p) => p.item.id === itemId);
    if (index < 0) return null;
    const [placement] = grid.items.splice(index, 1);
    if (!placement) return null;
    this.undo.push(() => {
      grid.items.splice(index, 0, placement);
    });
    return placement;
  }

  rollback(): void {
    while (this.undo.length) this.undo.pop()?.();
  }
}
