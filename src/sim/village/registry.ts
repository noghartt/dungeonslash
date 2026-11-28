/**
 * Bridge to registries of other areas that sim/village reads (item bases from sim-items, wound / trauma defs from
 * sim-character). One file, so the rest of the module does not care whether they have landed.
 */
import type { ItemBaseId, TraumaId, WoundId } from '../../data/ids';
import { DEFAULT_TRAUMA_CURE_COST, DEFAULT_WOUND_COST } from '../../data/shops';
import type { ItemBaseDef } from '../types';

const BASES: readonly ItemBaseDef[] = [];

export function itemBaseList(): readonly ItemBaseDef[] {
  return BASES;
}

export function findItemBase(id: ItemBaseId): ItemBaseDef | undefined {
  return BASES.find((b) => b.id === id);
}

export function traumaCureCost(id: TraumaId): number {
  void id;
  return DEFAULT_TRAUMA_CURE_COST;
}

export function traumaIsPositive(id: TraumaId): boolean {
  return ['hardened', 'eagle_eye', 'iron_gut', 'night_owl', 'bloodlust', 'lucky', 'quick_reflexes', 'steady_hands'].includes(id);
}

/** Surgeon price of a wound type; undefined = the Surgeon cannot heal it (severed → prosthetic). */
export function woundSurgeonCost(type: WoundId): number | undefined {
  return type === 'severed' ? undefined : DEFAULT_WOUND_COST;
}
