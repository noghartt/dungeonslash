/**
 * Item durability outside combat (post-MVP, ADR 0031): traps and `wearGear` room effects wear the hero's gear,
 * the repair kit mends it. Fixed amounts, no random numbers. Rules: docs/systems/items.md "Durability".
 */
import { EQUIP_SLOTS } from '../../data/ids';
import type { EquipSlot } from '../../data/ids';
import { addWear, baseOf, durabilityFraction, itemName, maxDurability, missingDurability, restoreDurability, wearState } from '../items';
import { canAccess, findItem } from '../inventory';
import type { GameState, Hero, ItemInstance, RunEvent } from '../types';

const ARMOUR_SLOTS: readonly EquipSlot[] = ['head', 'chest', 'hands', 'legs', 'feet'];

function report(item: ItemInstance, previous: string, state: string, events: RunEvent[]): void {
  if (state === previous || state === 'whole') return;
  const name = itemName(item);
  events.push({ type: 'log', text: state === 'broken' ? `Your ${name} gives way. It is useless until a smith mends it.` : `Your ${name} is badly worn.`, tone: state === 'broken' ? 'wound' : 'info' });
}

/** Wear the hero's equipped gear by fixed points: armour (and a held shield), weapons, or both. */
export function wearHeroGear(hero: Hero, points: number, events: RunEvent[], what: 'armor' | 'weapon' | 'all' = 'armor'): void {
  if (points <= 0) return;
  const eq = hero.inventory.equipment;
  const slots: EquipSlot[] = [];
  if (what !== 'weapon') slots.push(...ARMOUR_SLOTS);
  if (what !== 'armor') slots.push('mainHand');
  slots.push('offHand');
  for (const slot of slots) {
    const item = eq[slot];
    if (!item) continue;
    if (slot === 'offHand') {
      const shield = baseOf(item).weapon?.type === 'shield';
      if (what === 'armor' ? !shield : what === 'weapon' ? shield : false) continue;
    }
    const change = addWear(item, points);
    if (change) report(item, change.previous, change.state, events);
  }
}

/** The equipped piece a repair kit mends by default: the lowest durability fraction among the damaged ones. */
export function mostWornEquipped(hero: Hero): ItemInstance | null {
  let best: ItemInstance | null = null;
  let bestFraction = 2;
  for (const slot of EQUIP_SLOTS) {
    const item = hero.inventory.equipment[slot];
    if (!item || missingDurability(item) <= 0) continue;
    const f = durabilityFraction(item);
    if (f < bestFraction) {
      best = item;
      bestFraction = f;
    }
  }
  return best;
}

/** The item a repair kit would mend (`gearId` when given and damaged, else the most worn piece worn). */
export function repairTarget(state: GameState, gearId?: string): ItemInstance | null {
  if (!state.hero) return null;
  if (gearId) {
    // only what the hero can reach here: never the stash from a dungeon (the access table, ADR 0014)
    const found = findItem(state, gearId);
    if (!found || !canAccess(state, found.location).ok) return null;
    return missingDurability(found.item) > 0 ? found.item : null;
  }
  return mostWornEquipped(state.hero);
}

/** Restore `pct` % of the target's maximum durability; returns the points restored. */
export function repairWithKit(state: GameState, pct: number, gearId: string | undefined, events: RunEvent[]): number {
  const item = repairTarget(state, gearId);
  if (!item) return 0;
  const before = wearState(item);
  const back = restoreDurability(item, Math.ceil((maxDurability(item) * pct) / 100));
  if (back > 0) {
    const now = wearState(item);
    events.push({ type: 'log', text: before === 'broken' && now !== 'broken' ? `You hammer your ${itemName(item)} back into something that will hold.` : `You hone and rivet your ${itemName(item)}.`, tone: 'info' });
  }
  return back;
}
