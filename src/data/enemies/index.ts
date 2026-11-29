/**
 * Enemy registry (see the registry map at the bottom of src/sim/types.ts). Owner: sim-combat.
 * Every creature id of src/data/ids.ts has a def (the Drowned Abbey's since ADR 0029).
 */
import type { CreatureId } from '../ids';
import type { EnemyDef } from '../../sim/types';
import { BOSS_DEFS } from './bosses';
import { ABBEY_ENEMY_DEFS, CATHEDRAL_ENEMY_DEFS, OSSUARY_ENEMY_DEFS, SPECIAL_CREATURE_DEFS } from './creatures';

export { ENEMY_SKILL_DEFS } from './skills';
export { BOSS_DEFS } from './bosses';
export { ABBEY_ENEMY_DEFS, CATHEDRAL_ENEMY_DEFS, OSSUARY_ENEMY_DEFS, SPECIAL_CREATURE_DEFS } from './creatures';
export { ENCOUNTERS, bossEncounterId, bossOfDepth, encountersFor, findEncounter, getEncounter, instantiateEncounter, tunedLevel } from './encounters';

export const ENEMY_DEFS: readonly EnemyDef[] = [...OSSUARY_ENEMY_DEFS, ...CATHEDRAL_ENEMY_DEFS, ...BOSS_DEFS, ...SPECIAL_CREATURE_DEFS, ...ABBEY_ENEMY_DEFS];

const ENEMY_BY_ID = new Map<string, EnemyDef>(ENEMY_DEFS.map((d) => [d.id, d]));

export function getEnemy(id: CreatureId): EnemyDef {
  const def = ENEMY_BY_ID.get(id);
  if (!def) throw new Error(`unknown creature (or post-MVP, no def yet): ${String(id)}`);
  return def;
}

export function findEnemy(id: string): EnemyDef | undefined {
  return ENEMY_BY_ID.get(id);
}
