/**
 * The smithy's repairs (post-MVP item durability, ADR 0031): Iron & Ichor mends one owned item or everything the
 * hero wears and carries. Price per item: `repairPrice` (sim/items: ⌈ value of the whole item × missing fraction ×
 * REPAIR_PRICE_FACTOR ⌉). Kept apart from services.ts so other village services merge cleanly.
 */
import { EQUIP_SLOTS } from '../../data/ids';
import { itemName, maxDurability, missingDurability, repairPrice, restoreDurability, wearState } from '../items';
import { carriedItems } from '../inventory';
import type { GameState, ItemInstance, Result, ServiceOffer, ServiceTarget } from '../types';
import { fail, gridItems, ok, transact } from './util';

/** Owned items with durability missing: the equipped ones first (slot order), then the rest as they are found. */
export function damagedItems(state: GameState): ItemInstance[] {
  const hero = state.hero;
  if (!hero) return [];
  const equipped = EQUIP_SLOTS.map((slot) => hero.inventory.equipment[slot]).filter((i): i is ItemInstance => !!i);
  const ids = new Set(equipped.map((i) => i.id));
  const rest = [...carriedItems(hero), ...gridItems(state.village.stash)].filter((i) => !ids.has(i.id));
  return [...equipped, ...rest].filter((i) => missingDurability(i) > 0);
}

/** Gold to mend every damaged owned item. */
export function repairAllPrice(state: GameState): number {
  let price = 0;
  for (const item of damagedItems(state)) price += repairPrice(item);
  return price;
}

function stateWord(item: ItemInstance): string {
  const s = wearState(item);
  return s === 'broken' ? 'broken' : s === 'worn' ? 'worn' : 'scuffed';
}

/** The smithy's repair offers: "Repair everything", then one per damaged item. */
export function repairOffers(state: GameState, where: (itemId: string) => string): ServiceOffer[] {
  const gold = state.village.gold;
  const away = state.run ? 'not_in_village' : undefined;
  const items = damagedItems(state);
  const mk = (service: ServiceOffer['service'], target: ServiceTarget, label: string, description: string, price: number, blocked?: ServiceOffer['disabledReason']): ServiceOffer => {
    const reason = blocked ?? (gold < price ? 'not_enough_gold' : undefined);
    const out: ServiceOffer = { service, target, label, description, price, enabled: reason === undefined };
    if (reason) out.disabledReason = reason;
    return out;
  };
  const out: ServiceOffer[] = [];
  out.push(mk('repair_all', { kind: 'none' }, 'Repair everything', items.length ? `Hammer, rivet and hone all ${items.length} damaged piece${items.length === 1 ? '' : 's'} back to whole.` : 'Nothing you own needs the hammer.', repairAllPrice(state), away ?? (items.length === 0 ? 'unavailable' : undefined)));
  for (const item of items) {
    const max = maxDurability(item);
    const left = max - missingDurability(item);
    out.push(mk('repair_item', { kind: 'item', itemId: item.id }, `Repair ${itemName(item)} (${where(item.id)})`, `${stateWord(item)}: durability ${left}/${max} → ${max}/${max}.`, repairPrice(item), away));
  }
  return out;
}

/** Perform `repair_item` / `repair_all` (village only, atomic). */
export function performRepair(state: GameState, service: 'repair_item' | 'repair_all', target: ServiceTarget): Result<{ paid: number }> {
  if (state.run) return fail('not_in_village');
  if (!state.hero) return fail('invalid', 'no hero');
  return transact(state, (draft) => {
    const items = service === 'repair_all' ? damagedItems(draft) : damagedItems(draft).filter((i) => target.kind === 'item' && i.id === target.itemId);
    if (items.length === 0) return service === 'repair_all' ? fail('unavailable', 'nothing to repair') : fail('not_found', 'nothing to repair there');
    let price = 0;
    for (const item of items) price += repairPrice(item);
    if (draft.village.gold < price) return fail('not_enough_gold');
    draft.village.gold -= price;
    for (const item of items) restoreDurability(item);
    return ok({ paid: price });
  });
}
