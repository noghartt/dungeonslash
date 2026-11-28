/**
 * Body-plan builders for enemy part lists (ADR 0006). Non-boss plans use exactly BODY_PLAN_PARTS[plan] as ids.
 * hpShare sums to 100 per creature. Owner: sim-combat.
 *
 * What losing a part does when the def gives no `lostBonus` is decided by its ROLE in the engine
 * (src/sim/combat/tuning.ts `ROLE_LOST_MODIFIERS`): arms cost damage, legs cost speed and dodge, wings dodge.
 */
import type { CreaturePartId, PartRole, SkillId } from '../ids';
import type { Bonus, EnemyPartDef } from '../../sim/types';

export interface PartOverride {
  name?: string;
  armor?: number;
  hpShare?: number;
  hitWeight?: number;
  vital?: boolean;
  severable?: boolean;
  lostBonus?: Bonus;
  disablesSkills?: SkillId[];
}

type Overrides = Partial<Record<CreaturePartId, PartOverride>>;

function part(id: CreaturePartId, role: PartRole, base: Omit<EnemyPartDef, 'id' | 'role'>, o?: PartOverride): EnemyPartDef {
  const out: EnemyPartDef = { id, role, ...base };
  if (!o) return out;
  if (o.name !== undefined) out.name = o.name;
  if (o.armor !== undefined) out.armor = o.armor;
  if (o.hpShare !== undefined) out.hpShare = o.hpShare;
  if (o.hitWeight !== undefined) out.hitWeight = o.hitWeight;
  if (o.vital !== undefined) out.vital = o.vital;
  if (o.severable !== undefined) out.severable = o.severable;
  if (o.lostBonus !== undefined) out.lostBonus = o.lostBonus;
  if (o.disablesSkills !== undefined) out.disablesSkills = o.disablesSkills;
  return out;
}

/** head 14 · torso 38 · arms 12 · legs 12. Head and torso vital; head and limbs severable. */
export function humanoidParts(armor = 0, o: Overrides = {}): EnemyPartDef[] {
  return [
    part('head', 'head', { name: 'head', hpShare: 14, hitWeight: 8, armor, vital: true, severable: true }, o.head),
    part('torso', 'torso', { name: 'chest', hpShare: 38, hitWeight: 40, armor, vital: true, severable: false }, o.torso),
    part('armL', 'arm', { name: 'left arm', hpShare: 12, hitWeight: 14, armor, vital: false, severable: true }, o.armL),
    part('armR', 'arm', { name: 'right arm', hpShare: 12, hitWeight: 14, armor, vital: false, severable: true }, o.armR),
    part('legL', 'leg', { name: 'left leg', hpShare: 12, hitWeight: 12, armor, vital: false, severable: true }, o.legL),
    part('legR', 'leg', { name: 'right leg', hpShare: 12, hitWeight: 12, armor, vital: false, severable: true }, o.legR),
  ];
}

/** head 16 · torso 40 · four legs 11. Head and torso vital. */
export function beastParts(armor = 0, o: Overrides = {}): EnemyPartDef[] {
  return [
    part('head', 'head', { name: 'head', hpShare: 16, hitWeight: 12, armor, vital: true, severable: true }, o.head),
    part('torso', 'torso', { name: 'flank', hpShare: 40, hitWeight: 40, armor, vital: true, severable: false }, o.torso),
    part('foreL', 'leg', { name: 'left foreleg', hpShare: 11, hitWeight: 12, armor, vital: false, severable: true }, o.foreL),
    part('foreR', 'leg', { name: 'right foreleg', hpShare: 11, hitWeight: 12, armor, vital: false, severable: true }, o.foreR),
    part('hindL', 'leg', { name: 'left hind leg', hpShare: 11, hitWeight: 12, armor, vital: false, severable: true }, o.hindL),
    part('hindR', 'leg', { name: 'right hind leg', hpShare: 11, hitWeight: 12, armor, vital: false, severable: true }, o.hindR),
  ];
}

/** One mass: nothing to aim at, nothing to cut off. */
export function swarmParts(armor = 0, o: Overrides = {}): EnemyPartDef[] {
  return [part('mass', 'mass', { name: 'mass', hpShare: 100, hitWeight: 100, armor, vital: true, severable: false }, o.mass)];
}

/** A vital core (45) inside a mass (55). Once the mass is torn open the core takes more damage. */
export function amorphousParts(armor = 0, o: Overrides = {}): EnemyPartDef[] {
  return [
    part('core', 'special', { name: 'core', hpShare: 45, hitWeight: 30, armor: armor + 1, vital: true, severable: false }, o.core),
    part(
      'mass',
      'mass',
      {
        name: 'bulk',
        hpShare: 55,
        hitWeight: 70,
        armor,
        vital: false,
        severable: false,
        lostBonus: { modifiers: [{ target: 'damageTaken', kind: 'increased', value: 30 }] },
      },
      o.mass,
    ),
  ];
}

/** Free-form part for `boss` plans. */
export function bossPart(
  id: CreaturePartId,
  role: PartRole,
  name: string,
  hpShare: number,
  hitWeight: number,
  armor: number,
  flags: { vital?: boolean; severable?: boolean; lostBonus?: Bonus; disablesSkills?: SkillId[] } = {},
): EnemyPartDef {
  const out: EnemyPartDef = { id, role, name, hpShare, hitWeight, armor, vital: flags.vital ?? false, severable: flags.severable ?? false };
  if (flags.lostBonus) out.lostBonus = flags.lostBonus;
  if (flags.disablesSkills) out.disablesSkills = flags.disablesSkills;
  return out;
}
