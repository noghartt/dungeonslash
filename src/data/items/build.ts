/**
 * Small builders for item base definitions (sim-items). Pure data helpers, no logic beyond defaults.
 */
import type { AttributeId, BodyPartId, StatKey } from '../ids';
import type { ArmorProps, Bonus, ItemBaseDef, ItemFilter, Modifier, ModCondition } from '../../sim/types';

/** Required fields plus optional ones; the rest gets defaults (maxStack 1, no tags, drop weight 10). */
export type BaseInput = Omit<ItemBaseDef, 'maxStack' | 'tags' | 'dropWeight' | 'canHaveAffixes'> &
  Partial<Pick<ItemBaseDef, 'maxStack' | 'tags' | 'dropWeight' | 'canHaveAffixes'>>;

export function base(input: BaseInput): ItemBaseDef {
  return { maxStack: 1, tags: [], dropWeight: 10, canHaveAffixes: false, ...input };
}

/** Flat modifier. */
export function flat(target: StatKey | AttributeId, value: number, when?: ModCondition): Modifier {
  return when ? { target, kind: 'flat', value, when } : { target, kind: 'flat', value };
}

/** Increased (additive %) modifier. */
export function inc(target: StatKey | AttributeId, value: number, when?: ModCondition): Modifier {
  return when ? { target, kind: 'increased', value, when } : { target, kind: 'increased', value };
}

export function mods(...modifiers: Modifier[]): Bonus {
  return { modifiers };
}

// GDD §4.1 coverage: helmet → head; chest → torso + arms at half; gloves → arms; legs → legs; boots → legs at half.
const COVER = {
  head: { head: 1 },
  chest: { torso: 1, armL: 0.5, armR: 0.5 },
  hands: { armL: 1, armR: 1 },
  legs: { legL: 1, legR: 1 },
  feet: { legL: 0.5, legR: 0.5 },
} as const satisfies Record<string, Partial<Record<BodyPartId, number>>>;

export function armorFor(slot: keyof typeof COVER, armor: number): ArmorProps {
  return { armor, covers: { ...COVER[slot] } };
}

/**
 * Kinds a belt quick slot accepts (ADR 0005), plus the `torch` base and the `lantern` (GDD §5.1: a lantern may hang
 * on the belt and still give its light; see `beltLantern` in sim/items).
 */
export const BELT_FILTER: ItemFilter = { kinds: ['consumable', 'ammo', 'oil'], baseIds: ['torch', 'lantern'] };
