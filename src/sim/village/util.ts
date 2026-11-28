/** Small helpers shared by sim/village and sim/run. */
import { hashSeed, seedRng } from '../../core/rng';
import type { GameState, GenContext, Grid, ItemInstance, Result } from '../types';

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const fail = <T = never>(reason: Extract<Result<T>, { ok: false }>['reason'], message?: string): Result<T> =>
  message === undefined ? { ok: false, reason } : { ok: false, reason, message };

/**
 * Run a multi-step action in place and roll the whole state back when it fails (or throws), so failing actions
 * leave the state untouched (types.ts rule 4). On success references into the state stay valid; on failure the
 * top-level fields are restored from a snapshot.
 */
export function transact<T>(state: GameState, fn: (draft: GameState) => Result<T>): Result<T> {
  const snapshot = structuredClone(state);
  const restore = (): void => {
    for (const key of Object.keys(state) as (keyof GameState)[]) delete state[key];
    Object.assign(state, snapshot);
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
