// The Ossuary's fighters, registered for `createEnemyActor` (src/render/sprites/index.ts).
//
//   createEnemyActor('skeleton_soldier', { seed })            // seed % 3 picks helm | rags | veteran
//   createEnemyActor('skeleton_soldier', { variant: 'rags' })
//   createEnemyActor('summoned_bone_thrall')                  // faces right (hero side) unless told otherwise
//   createEnemyActor('bone_warden', { phase: 1 })             // boss forms; play('transform') steps the phase

import type { CreatureId } from '../../../data/ids';
import type { ActorFactory } from '../types';
import { FRAMES, OssuaryActor } from './actor';
import { MODELS } from './models';

/** Creatures that stand on the hero's side: authored facing right like everything else, and shown that way. */
const HERO_SIDE = new Set<string>(['summoned_bone_thrall']);

export const actors: Partial<Record<CreatureId, ActorFactory>> = Object.fromEntries(
  MODELS.map((m) => [m.id, ((opts) => new OssuaryActor(m, opts, HERO_SIDE.has(m.id) ? 'right' : 'left')) satisfies ActorFactory]),
);

/**
 * Drop the shared frame cache (up to 32 MB of rendered, trimmed frames; see actor.ts `FRAMES`). Call it when a fight or a
 * biome is left; actors still alive simply render again.
 */
export function clearOssuaryFrames(): void {
  FRAMES.clear();
}

export { OssuaryActor };
