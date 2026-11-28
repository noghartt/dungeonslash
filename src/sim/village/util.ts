/** Small helpers shared by sim/village and sim/run. */
import { hashSeed, seedRng } from '../../core/rng';
import type { GameState, GenContext, Grid, ItemInstance, Result } from '../types';

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const fail = <T = never>(reason: Extract<Result<T>, { ok: false }>['reason'], message?: string): Result<T> =>
  message === undefined ? { ok: false, reason } : { ok: false, reason, message };

/**
 * Run a multi-step action in place and roll the whole state back when it fails (or throws), so failing actions
 * leave the state untouched (types.ts rule 4). The rollback is a journal of every object and array reachable from
 * the state before the action (identity → its own fields): on failure each one gets its fields back, so the graph is
 * restored with the ORIGINAL objects in their original places (references callers hold stay valid and keep their
 * meaning, even after splices); objects the action created simply become unreachable.
 */
export function transact<T>(state: GameState, fn: (draft: GameState) => Result<T>): Result<T> {
  const journal = new Map<object, unknown[] | Record<string, unknown>>();
  const record = (value: unknown): void => {
    if (typeof value !== 'object' || value === null || journal.has(value)) return;
    if (Array.isArray(value)) {
      journal.set(value, value.slice());
      for (const v of value) record(v);
    } else {
      const own = { ...(value as Record<string, unknown>) };
      journal.set(value, own);
      for (const v of Object.values(own)) record(v);
    }
  };
  record(state);
  const restore = (): void => {
    for (const [obj, fields] of journal) {
      if (Array.isArray(obj)) {
        const saved = fields as unknown[];
        obj.length = saved.length;
        for (let i = 0; i < saved.length; i++) obj[i] = saved[i];
      } else {
        const o = obj as Record<string, unknown>;
        for (const key of Object.keys(o)) if (!(key in (fields as Record<string, unknown>))) delete o[key];
        Object.assign(o, fields);
      }
    }
  };
  let result: Result<T>;
  try {
    result = fn(state);
  } catch (e) {
    restore();
    throw e;
  }
  if (!result.ok) restore();
  return result;
}

/** A GenContext for village-side rolls that do not live on a run: derived from the save seed and labels. */
export function villageCtx(state: GameState, ...labels: (string | number)[]): GenContext {
  return { rng: seedRng(hashSeed(state.seed, 'village', ...labels)), ids: state.ids };
}

/** Every item in a grid, nested containers included (depth first). */
export function gridItems(grid: Grid, out: ItemInstance[] = []): ItemInstance[] {
  for (const p of grid.items) {
    out.push(p.item);
    if (p.item.contents) gridItems(p.item.contents, out);
  }
  return out;
}

/** Highest tier of village stock: 1 + deepest boss killed in any dungeon (capped at 10). */
export function villageTier(state: GameState): number {
  const deepest = Math.max(0, ...Object.values(state.village.progress).map((v) => v ?? 0));
  return Math.min(10, 1 + deepest);
}
