/**
 * The game store: the single `GameState` of the session (ARCHITECTURE "Rules between layers") plus its save.
 *
 * UI reads: `state.value` (or the narrower `hero`, `run`, `village` signals) inside components.
 * UI writes: never directly — call a sim action through `game.act(...)` / the flow actions in src/app/game.ts.
 * Every commit produces a new object graph (see src/core/store.ts): keep ids, not object references.
 */
import { createSaveManager } from '../core/save';
import type { KeyValueStorage, SaveManager } from '../core/save';
import { createStore } from '../core/store';
import { emptyGameState } from '../sim/defaults';
import { GAME_STATE_VERSION } from '../sim/types';
import type { GameState } from '../sim/types';

export const gameStore = createStore<GameState>(emptyGameState());

/** The whole state. */
export const state = gameStore.signal;
/** Null until a game exists. */
export const hero = gameStore.select((s) => s.hero);
/** Null in the village. */
export const run = gameStore.select((s) => s.run);
export const village = gameStore.select((s) => s.village);
/** The fight in progress, if any. */
export const combat = gameStore.select((s) => s.run?.room?.combat ?? null);

export const GAME_SAVE_KEY = 'ds.save';

/** Cheap structural check of a loaded save; deep validation is the sim's business. */
export function validateGameState(data: unknown): string[] {
  const problems: string[] = [];
  if (typeof data !== 'object' || data === null) return ['save is not an object'];
  const s = data as Partial<GameState>;
  if (s.version !== GAME_STATE_VERSION) problems.push(`version is ${String(s.version)}, expected ${GAME_STATE_VERSION}`);
  if (typeof s.seed !== 'number') problems.push('seed missing');
  if (typeof s.ids !== 'object' || s.ids === null || typeof s.ids.next !== 'number') problems.push('ids missing');
  if (typeof s.village !== 'object' || s.village === null) problems.push('village missing');
  else {
    if (typeof s.village.gold !== 'number') problems.push('village.gold missing');
    if (typeof s.village.stash !== 'object' || s.village.stash === null || !Array.isArray(s.village.stash.items)) problems.push('village.stash missing');
  }
  if (s.hero !== null && (typeof s.hero !== 'object' || typeof s.hero.name !== 'string' || typeof s.hero.body !== 'object')) problems.push('hero malformed');
  if (s.run !== null && (typeof s.run !== 'object' || typeof s.run.status !== 'string')) problems.push('run malformed');
  if (typeof s.meta !== 'object' || s.meta === null) problems.push('meta missing');
  if (typeof s.flags !== 'object' || s.flags === null) problems.push('flags missing');
  return problems;
}

/**
 * Save migrations: entry N upgrades a save of version N to N + 1. Add one whenever GAME_STATE_VERSION is bumped.
 * The envelope carries the version; migrations set `data.version` themselves.
 */
export const GAME_MIGRATIONS: Record<number, (data: unknown) => unknown> = {};

export function createGameSave(storage?: KeyValueStorage): SaveManager<GameState> {
  return createSaveManager<GameState>({
    key: GAME_SAVE_KEY,
    version: GAME_STATE_VERSION,
    migrations: GAME_MIGRATIONS,
    validate: validateGameState,
    ...(storage ? { storage } : {}),
  });
}
