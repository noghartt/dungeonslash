/**
 * Deterministic instance ids. The counter lives in the save (`GameState.ids`), so the same seed and the same
 * actions give the same ids — required by replayable sims and by e2e tests that address items by id.
 */

/** Structurally the same as `IdSource` in src/sim/types.ts. */
export interface IdCounter {
  next: number;
}

/** `nextId(state.ids, 'i')` → 'i1', 'i2', … 'ia' (base 36). Advances the counter. */
export function nextId(source: IdCounter, prefix = ''): string {
  const n = Math.max(1, Math.floor(source.next) || 1);
  source.next = n + 1;
  return prefix + n.toString(36);
}

/** A counter for throwaway ids that never enter a save (DOM keys, particles). */
export function createIdCounter(start = 1): IdCounter {
  return { next: start };
}

const uiCounter = createIdCounter();

/** Process-unique id for UI needs only (never store it in game state: it is not deterministic across loads). */
export function uiId(prefix = 'u'): string {
  return nextId(uiCounter, prefix);
}
