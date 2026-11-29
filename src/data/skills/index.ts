/**
 * Skill and status registries (see the registry map at the bottom of src/sim/types.ts). Owner: sim-combat.
 *
 * `SKILLS` holds every hero skill (weapon, rune, basic, improvised — ADR 0024) and every enemy skill (`enemy_*`, defined next to the
 * creatures in src/data/enemies/skills.ts). Skills granted by tree notables (`tree_*`) are content of
 * src/data/tree: `registerSkills` lets that registry add them without this file importing it.
 */
import type { SkillId } from '../ids';
import type { SkillDef } from '../../sim/types';
import { ENEMY_SKILL_DEFS } from '../enemies/skills';
import { HERO_SKILL_DEFS } from './hero';
import { IMPROVISED_SKILL_DEFS } from './improvised';

export { BASIC_SKILL_DEFS, HERO_SKILL_DEFS, RUNE_SKILL_DEFS, WEAPON_SKILL_DEFS } from './hero';
export { IMPROVISED_RULES, IMPROVISED_SKILL_DEFS } from './improvised';
export type { ImprovisedNeed, ImprovisedRule } from './improvised';
export { BLEED_POTENCY, NEGATIVE_STATUSES, STATUS_DEFAULT_POTENCY, STATUS_DEFS, getStatusDef } from './statuses';
export { DEFAULT_TACTICS, MAX_DEFAULT_RULES, VITAL_PCT, defaultTactics } from './tactics';

export const SKILLS: SkillDef[] = [...HERO_SKILL_DEFS, ...IMPROVISED_SKILL_DEFS, ...ENEMY_SKILL_DEFS];

const SKILL_BY_ID = new Map<string, SkillDef>(SKILLS.map((d) => [d.id, d]));

export function getSkill(id: SkillId): SkillDef {
  const def = SKILL_BY_ID.get(id);
  if (!def) throw new Error(`unknown skill: ${String(id)}`);
  return def;
}

export function findSkill(id: string): SkillDef | undefined {
  return SKILL_BY_ID.get(id);
}

/** Add skills defined elsewhere (`tree_*` from src/data/tree). Idempotent per id; a different def for a known id throws. */
export function registerSkills(defs: readonly SkillDef[]): void {
  for (const def of defs) {
    const known = SKILL_BY_ID.get(def.id);
    if (known) {
      if (known !== def) throw new Error(`skill id already registered: ${def.id}`);
      continue;
    }
    SKILL_BY_ID.set(def.id, def);
    SKILLS.push(def);
  }
}
