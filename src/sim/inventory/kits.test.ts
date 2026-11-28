/**
 * Integration with sim/stats (real code): every origin's starting kit is created, equipped and stowed with
 * nothing lost and every inventory invariant holding; armour from equipped pieces reaches `armorByPart`.
 */
import { describe, expect, it } from 'vitest';
import { seedRng } from '../../core/rng';
import { ORIGINS } from '../../data/ids';
import { getOrigin } from '../../data/origins';
import { emptyGameState } from '../defaults';
import { computeStats, createHero } from '../stats';
import { carriedItems, countItems, equip, findItem, findSpace, moveItem } from '.';
import { inventoryProblems, villageKit } from './testkit';

describe('origin kits', () => {
  for (const origin of ORIGINS) {
    it(`${origin}: every kit item is carried, invariants hold`, () => {
      const state = emptyGameState(3);
      const hero = createHero({ name: 'Test', origin }, { rng: seedRng(3), ids: state.ids });
      state.hero = hero;
      expect(inventoryProblems(state)).toEqual([]);
      for (const k of getOrigin(origin).kit) expect(countItems(hero, k.baseId), k.baseId).toBeGreaterThanOrEqual(Math.min(k.count ?? 1, 1));
      const kitUnits = getOrigin(origin).kit.reduce((n, k) => n + (k.count ?? 1), 0);
      const carriedUnits = carriedItems(hero).reduce((n, i) => n + i.stack, 0);
      expect(carriedUnits).toBe(kitUnits);
      expect(hero.inventory.equipment.pouch?.baseId).toBe('reliquary_pouch');
      expect(hero.inventory.equipment.mainHand).not.toBeNull();
    });
  }
});

describe('gravedigger lantern', () => {
  it('the 2H shovel is held and the lantern hangs on the belt, still giving light', () => {
    const state = emptyGameState(5);
    const hero = createHero({ name: 'Digger', origin: 'gravedigger' }, { rng: seedRng(5), ids: state.ids });
    state.hero = hero;
    expect(hero.inventory.equipment.mainHand?.baseId).toBe('gravedigger_shovel');
    expect(hero.inventory.equipment.offHand).toBeNull();
    const belt = hero.inventory.equipment.belt?.contents;
    expect(belt?.items.some((p) => p.item.baseId === 'lantern')).toBe(true);
    const withBelt = computeStats(hero).stats;
    expect(withBelt.lightBonus).toBeGreaterThanOrEqual(25);
    // moved into the backpack it gives nothing
    const lantern = belt?.items.find((p) => p.item.baseId === 'lantern')?.item;
    const pack = hero.inventory.equipment.backpack?.contents;
    expect(lantern && pack).toBeTruthy();
    if (!lantern || !pack) return;
    const spot = findSpace(pack, lantern);
    expect(spot).not.toBeNull();
    if (!spot) return;
    expect(moveItem(state, lantern.id, { kind: 'grid', gridId: pack.id, ...spot })).toMatchObject({ ok: true });
    expect(computeStats(hero).stats.lightBonus).toBe(withBelt.lightBonus - 25);
    expect(computeStats(hero).stats.searchPower).toBe(withBelt.searchPower - 10);
    expect(inventoryProblems(state)).toEqual([]);
  });
});

describe('stats integration', () => {
  it('equipping armour raises armour on the covered parts', () => {
    const k = villageKit(1, { attributes: 14 });
    const before = computeStats(k.hero).armorByPart;
    const mail = k.make('chainmail');
    k.state.village.stash.items.push({ x: 0, y: 0, item: mail });
    expect(equip(k.state, mail.id)).toMatchObject({ ok: true, value: { slot: 'chest' } });
    const after = computeStats(k.hero).armorByPart;
    expect(after.torso - before.torso).toBe(8);
    expect(after.armL - before.armL).toBe(4);
    expect(after.head).toBe(before.head);
    expect(findItem(k.state, mail.id)?.location).toEqual({ kind: 'equip', slot: 'chest' });
  });
});
