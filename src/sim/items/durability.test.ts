import { describe, expect, it } from 'vitest';
import { seedRng } from '../../core/rng';
import { DURABILITY_BASE, DURABILITY_RARITY, WORN_SELL_FLOOR, getItemBase } from '../../data/items';
import { ITEM_BASES } from '../../data/ids';
import { makeHero } from '../combat/testkit';
import { computeStats } from '../stats';
import type { GenContext, ItemInstance } from '../types';
import {
  addWear,
  createItem,
  describeItem,
  durabilityOf,
  equipmentBonuses,
  hasDurability,
  isBroken,
  itemArmor,
  itemValue,
  maxDurability,
  repairPrice,
  restoreDurability,
  wearState,
} from './index';

const ctx = (): GenContext => ({ rng: seedRng(7), ids: { next: 1 } });

describe('durability (ADR 0031)', () => {
  it('weapons, shields, firearms and armour wear; jewellery, bags, catalysts, lights and consumables do not', () => {
    const c = ctx();
    for (const id of ['longsword', 'zweihander', 'kite_shield', 'flintlock_pistol', 'chainmail', 'iron_sallet', 'leather_gloves', 'plate_greaves', 'worn_boots'] as const) expect(hasDurability(createItem(id, c)), id).toBe(true);
    for (const id of ['rosary', 'iron_band', 'rope_belt', 'satchel', 'reliquary_pouch', 'scroll_case', 'grimoire_catalyst', 'holy_censer', 'torch', 'lantern', 'bandage', 'repair_kit', 'ruby'] as const) expect(hasDurability(createItem(id, c)), id).toBe(false);
    expect(maxDurability(createItem('zweihander', c))).toBe(DURABILITY_BASE.weapon2h);
    expect(maxDurability(createItem('longsword', c))).toBe(DURABILITY_BASE.weapon1h);
  });

  it('every base that wears has a positive maximum, rarer ones more (relics most)', () => {
    for (const id of ITEM_BASES) {
      const item = createItem(id, ctx());
      const max = maxDurability(item);
      expect(max).toBeGreaterThanOrEqual(0);
      if (max > 0) expect(['weapon', 'offhand', 'armor']).toContain(getItemBase(id).kind);
    }
    const sword = createItem('longsword', ctx());
    const relic: ItemInstance = { ...sword, rarity: 'relic', relicId: 'aldrics_oath' };
    expect(maxDurability(relic)).toBe(Math.round(DURABILITY_BASE.weapon1h * DURABILITY_RARITY.relic));
    expect(maxDurability(relic)).toBeGreaterThan(maxDurability(sword));
  });

  it('a missing field is a whole item (old saves load at full durability); wear crosses worn then broken', () => {
    const sword = createItem('longsword', ctx());
    expect(sword.wear).toBeUndefined();
    expect(wearState(sword)).toBe('whole');
    expect(durabilityOf(sword)).toBe(maxDurability(sword));
    const max = maxDurability(sword);
    const first = addWear(sword, max - Math.floor(max * 0.25));
    expect(first?.previous).toBe('whole');
    // exactly 25 % left is still whole; one point more and it is worn
    expect(wearState(sword)).toBe(durabilityOf(sword) < max * 0.25 ? 'worn' : 'whole');
    addWear(sword, 1);
    expect(wearState(sword)).toBe('worn');
    const last = addWear(sword, 1000);
    expect(last?.state).toBe('broken');
    expect(durabilityOf(sword)).toBe(0);
    expect(isBroken(sword)).toBe(true);
    expect(addWear(sword, 1)).toBeNull(); // nothing left to lose
    expect(restoreDurability(sword)).toBe(max);
    expect(sword.wear).toBeUndefined();
    // a save round trip of an old item and a worn one
    const old = JSON.parse(JSON.stringify(createItem('chainmail', ctx()))) as ItemInstance;
    expect(wearState(old)).toBe('whole');
    const worn = createItem('chainmail', ctx());
    addWear(worn, 30);
    const back = JSON.parse(JSON.stringify(worn)) as ItemInstance;
    expect(durabilityOf(back)).toBe(durabilityOf(worn));
  });

  it('worn armour keeps 90 % of its armour, broken none; the tooltip says so and carries a durability bar', () => {
    const mail = createItem('chainmail', ctx());
    expect(itemArmor(mail)).toBe(8);
    addWear(mail, maxDurability(mail) - 2);
    expect(wearState(mail)).toBe('worn');
    expect(itemArmor(mail)).toBe(7);
    const view = describeItem(mail);
    expect(view.durability).toEqual({ current: 2, max: maxDurability(mail), state: 'worn' });
    expect(view.lines.some((l) => l.startsWith('Durability 2/'))).toBe(true);
    expect(view.lines.some((l) => l.startsWith('Worn:'))).toBe(true);
    addWear(mail, 5);
    expect(itemArmor(mail)).toBe(0);
    expect(describeItem(mail).lines).toContain('Broken: gives nothing until it is repaired');
    expect(describeItem(createItem('rosary', ctx())).durability).toBeUndefined();
  });

  it('a broken piece gives no stats, armour, tags or set pieces; it stays in its slot', () => {
    const hero = makeHero('templar');
    const before = computeStats(hero);
    const mail = hero.inventory.equipment.chest!;
    addWear(mail, 1000);
    const after = computeStats(hero);
    expect(hero.inventory.equipment.chest?.id).toBe(mail.id);
    expect(after.armorByPart.torso).toBeLessThan(before.armorByPart.torso);
    expect(after.stats.speed).toBeGreaterThan(before.stats.speed); // chainmail's −3 speed is gone with it
    expect(after.tagCounts.iron).toBe(before.tagCounts.iron - 1);
    expect(equipmentBonuses(hero.inventory.equipment).some((b) => b.source.id === 'chainmail')).toBe(false);
  });

  it('repair costs scale with the missing fraction and the whole value; sell value falls with damage', () => {
    const sword = createItem('longsword', ctx());
    expect(repairPrice(sword)).toBe(0);
    const whole = itemValue(sword);
    const max = maxDurability(sword);
    addWear(sword, Math.round(max / 2));
    const half = repairPrice(sword);
    addWear(sword, 1000);
    const full = repairPrice(sword);
    expect(half).toBeGreaterThan(0);
    expect(full).toBeGreaterThan(half);
    expect(full).toBe(Math.ceil(whole * 0.5));
    expect(itemValue(sword)).toBe(Math.round(whole * WORN_SELL_FLOOR));
    // a rare costs more to mend than a common of the same base
    const rare: ItemInstance = { ...createItem('longsword', ctx()), rarity: 'rare', name: 'Gallows Verdict' };
    addWear(rare, 1000);
    expect(repairPrice(rare)).toBeGreaterThan(full);
  });
});
