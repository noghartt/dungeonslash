import { rngFrom } from '../../core/rng';
import type { Rng, RngState } from '../../core/rng';

const cache = new WeakMap<RngState, Rng>();

/** A generator bound to `state` (advances it in place). Cached per state object: no allocation per call. */
export function roller(state: RngState): Rng {
  let rng = cache.get(state);
  if (!rng) {
    rng = rngFrom(state);
    cache.set(state, rng);
  }
  return rng;
}

/** Roll only when the chance can succeed, so impossible / certain outcomes do not consume numbers. */
export function rollChance(state: RngState, p: number): boolean {
  if (!(p > 0)) return false;
  if (p >= 1) return true;
  return roller(state).next() < p;
}
