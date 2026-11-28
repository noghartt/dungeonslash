/** Small helpers shared by sim/village and sim/run. */
import { hashSeed, seedRng } from '../../core/rng';
import type { GameState, GenContext, Grid, ItemInstance, Result } from '../types';

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const fail = <T = never>(reason: Extract<Result<T>, { ok: false }>['reason'], message?: string): Result<T> =>
  message === undefined ? { ok: false, reason } : { ok: false, reason, message };

/**
 * Run `fn` on a deep copy of the state and commit the copy only when it succeeds, so failing multi-step actions
 * leave the state untouched (types.ts rule 4). Top-level fields are reassigned on the original object.
 */
export function transact<T>(state: GameState, fn: (draft: GameState) => Result<T>): Result<T> {
  const draft = structuredClone(state);
  const result = fn(draft);
  if (result.ok) Object.assign(state, draft);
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
