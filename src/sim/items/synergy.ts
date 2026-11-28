/**
 * Tags, sets and synergies over equipped items (GDD §7.4), and the equipment input of sim/stats.
 */
import { EQUIP_SLOTS, SETS, TAGS } from '../../data/ids';
import type { ItemBaseId, SetId, TagId } from '../../data/ids';
import { SET_DEFS, SYNERGIES } from '../../data/sets';
import type { Bonus, Equipment, ItemInstance, ModSource } from '../types';
import { baseOf, itemBonusParts, itemTags } from './query';

function equippedItems(equipment: Equipment): ItemInstance[] {
  const out: ItemInstance[] = [];
  for (const slot of EQUIP_SLOTS) {
    const item = equipment[slot];
    if (item) out.push(item);
  }
  return out;
}

/**
 * Tag counts (each equipped item counts each of its tags once), set piece counts (distinct equipped bases of the
 * set) and the bonuses they unlock (cumulative thresholds), for sim/stats and the character sheet.
 * Sources: `{ kind: 'synergy', id: '<tag>_<count>' }`, `{ kind: 'set', id: '<setId>_<pieces>' }`.
 */
export function equipmentSynergies(equipment: Equipment): {
  tagCounts: Record<TagId, number>;
  setCounts: Record<SetId, number>;
  active: { source: ModSource; description: string; bonus: Bonus }[];
} {
  const tagCounts = {} as Record<TagId, number>;
  for (const t of TAGS) tagCounts[t] = 0;
  const setCounts = {} as Record<SetId, number>;
  for (const s of SETS) setCounts[s] = 0;
  const setBases = new Map<SetId, Set<ItemBaseId>>();
  for (const item of equippedItems(equipment)) {
    for (const tag of itemTags(item)) tagCounts[tag] += 1;
    const set = baseOf(item).set;
    if (set) {
      const seen = setBases.get(set) ?? new Set<ItemBaseId>();
      seen.add(item.baseId);
      setBases.set(set, seen);
    }
  }
  for (const [set, bases] of setBases) setCounts[set] = bases.size;

  const active: { source: ModSource; description: string; bonus: Bonus }[] = [];
  for (const syn of SYNERGIES) {
    for (const th of syn.thresholds) {
      if (tagCounts[syn.tag] >= th.count) {
        active.push({ source: { kind: 'synergy', id: `${syn.tag}_${th.count}`, label: `${syn.name} (${syn.tag} ×${th.count})` }, description: th.description, bonus: th.bonus });
      }
    }
  }
  for (const set of SET_DEFS) {
    for (const b of set.bonuses) {
      if (setCounts[set.id] >= b.pieces) {
        active.push({ source: { kind: 'set', id: `${set.id}_${b.pieces}`, label: `${set.name} (${b.pieces})` }, description: b.description, bonus: b.bonus });
      }
    }
  }
  return { tagCounts, setCounts, active };
}

/**
 * All bonuses of equipped items, per item and split by source (implicit / affix / rune / relic, see
 * `itemBonusParts`) — the equipment input of `collectModifiers`. Hands made unusable by the body are sim/stats'
 * concern (it knows `usableHands`); armour per part comes from `itemArmor`; sets and synergies from
 * `equipmentSynergies`.
 */
export function equipmentBonuses(equipment: Equipment): { source: ModSource; bonus: Bonus }[] {
  const out: { source: ModSource; bonus: Bonus }[] = [];
  for (const item of equippedItems(equipment)) out.push(...itemBonusParts(item));
  return out;
}
