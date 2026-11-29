/**
 * Permadeath mode (post-MVP, ADR 0028): pure queries on the game mode and the Graveyard record of a fallen hero.
 * The death itself is resolved in `die` (./flow.ts); erasing the save and keeping the Graveyard is the app's job.
 */
import type { FallenHero, GameMode, GameState } from '../types';

/** The mode a state plays in (a save from before the mode existed is 'standard'). */
export function gameMode(state: Pick<GameState, 'mode'>): GameMode {
  return state.mode === 'permadeath' ? 'permadeath' : 'standard';
}

export function isPermadeath(state: Pick<GameState, 'mode'>): boolean {
  return gameMode(state) === 'permadeath';
}

/** The id a hunt is buried under: its `huntId`, or (a state made without one) seed + run id. */
export function huntKey(state: GameState): string {
  return state.huntId ?? `${state.seed}:${state.run?.id ?? 'village'}`;
}

/** A permadeath hunt whose hero died: it can never be continued, only recorded and buried. */
export function isFallen(state: GameState): boolean {
  return isPermadeath(state) && !!state.hero && state.run?.status === 'dead';
}

/** The Graveyard entry of a fallen hero (`date` is the app's), or null when the state is not fallen. */
export function fallenRecord(state: GameState): FallenHero | null {
  if (!isFallen(state)) return null;
  const hero = state.hero!;
  const run = state.run!;
  const last = state.lastRun;
  const cause = last?.cause ?? (run.ended?.outcome === 'dead' ? run.ended.cause : undefined);
  return {
    id: huntKey(state),
    name: hero.name,
    origin: hero.origin,
    level: hero.level,
    dungeon: run.dungeon,
    depth: run.depth,
    ...(cause ? { cause } : {}),
    ...(last?.killer ? { killer: last.killer } : {}),
    expeditions: state.meta.expeditions + 1,
    kills: state.meta.kills,
  };
}
