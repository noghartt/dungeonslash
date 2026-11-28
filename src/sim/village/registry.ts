/**
 * Bridge to registries of other areas that sim/village reads (item bases from sim-items, wound / trauma defs from
 * sim-character). One file, so the rest of the module does not care whether they have landed.
 */
import type { ItemBaseId, TraumaId, WoundId } from '../../data/ids';
import { DEFAULT_TRAUMA_CURE_COST } from '../../data/shops';
import { TRAUMA_DEFS, WOUND_DEFS } from '../../data/body';
import { ITEM_BASE_DEFS, findItemBase as findBase } from '../../data/items';
import type { ItemBaseDef } from '../types';

export function itemBaseList(): readonly ItemBaseDef[] {
  return ITEM_BASE_DEFS;
}

export function findItemBase(id: ItemBaseId): ItemBaseDef | undefined {
  return findBase(id);
}

export function traumaCureCost(id: TraumaId): number {
  return TRAUMA_DEFS[id]?.cureCost ?? DEFAULT_TRAUMA_CURE_COST;
}

export function traumaIsPositive(id: TraumaId): boolean {
  return TRAUMA_DEFS[id]?.positive ?? false;
}

/** Surgeon price of a wound type; undefined = the Surgeon cannot heal it (severed → prosthetic, lost eye → transplant). */
export function woundSurgeonCost(type: WoundId): number | undefined {
  return WOUND_DEFS[type]?.surgeonCost;
}
