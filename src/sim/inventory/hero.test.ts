import { describe, expect, it } from 'vitest';
import type { Grid } from '../types';
import { canEquip, carriedItems, consumeItems, countItems, heroGrids, isScrollSlotSealed, loseCarried, scrollSlotsFor, stow, stowTargets, syncScrollSlots } from '.';
import { villageKit } from './testkit';

describe('hero grids and carried items', () => {
  it('lists pockets and the contents of the equipped belt, backpack and pouch', () => {
    const k = villageKit();
    const g = heroGrids(k.hero);
    expect(g.pockets).toBe(k.hero.inventory.pockets);
    expect(g.belt?.id).toBe(`item:${k.hero.inventory.equipment.belt?.id}`);
    expect(g.backpack?.w).toBe(4);
    expect(g.pouch?.w).toBe(2);
    k.hero.inventory.equipment.backpack = null;
    expect(heroGrids(k.hero).backpack).toBeNull();
  });

  it('carriedItems / countItems reach every depth', () => {
    const k = villageKit();
    const g = heroGrids(k.hero);
    const box = k.put(g.backpack as Grid, k.make('apothecary_box'), 0, 0);
    k.put(box.contents as Grid, k.make('bandage', 3), 0, 0);
    k.put(g.belt as Grid, k.make('bandage', 2), 0, 0);
    k.put(g.pockets, k.make('bandage', 1), 3, 0);
    k.hero.inventory.scrolls[0] = k.make('scroll_pyre');
    k.wear('mainHand', 'longsword');
    expect(countItems(k.hero, 'bandage')).toBe(6);
    expect(countItems(k.hero, 'scroll_pyre')).toBe(1);
    const ids = carriedItems(k.hero).map((i) => i.baseId);
    expect(ids).toEqual(expect.arrayContaining(['longsword', 'leather_belt', 'satchel', 'reliquary_pouch', 'apothecary_box', 'scroll_pyre']));
    expect(new Set(carriedItems(k.hero).map((i) => i.id)).size).toBe(carriedItems(k.hero).length);
  });
});

describe('consumeItems', () => {
  it('takes from the belt first, then pockets, backpack, containers, pouch; never equipment', () => {
    const k = villageKit();
    const g = heroGrids(k.hero);
    const belt = k.put(g.belt as Grid, k.make('ration', 1), 1, 0);
    const pocket = k.put(g.pockets, k.make('ration', 2), 0, 0);
    const box = k.put(g.backpack as Grid, k.make('apothecary_box'), 0, 0);
    const inBox = k.put(box.contents as Grid, k.make('ration', 3), 0, 0);
    const pouch = k.put(g.pouch as Grid, k.make('ration', 3), 0, 0);
    expect(consumeItems(k.hero, 'ration', 2)).toEqual({ ok: true, value: undefined });
    expect(g.belt?.items.some((p) => p.item === belt)).toBe(false);
    expect(pocket.stack).toBe(1);
    expect(consumeItems(k.hero, 'ration', 3)).toMatchObject({ ok: true });
    expect(inBox.stack).toBe(1);
    const before = JSON.stringify(k.hero);
    expect(consumeItems(k.hero, 'ration', 5)).toMatchObject({ ok: false, reason: 'not_found' });
    expect(JSON.stringify(k.hero)).toBe(before);
    expect(consumeItems(k.hero, 'ration', 4)).toMatchObject({ ok: true });
    expect(pouch.stack).toBe(0);
    expect(countItems(k.hero, 'ration')).toBe(0);
    k.wear('offHand', 'torch');
    expect(consumeItems(k.hero, 'torch', 1)).toMatchObject({ ok: false });
  });
});

describe('stow', () => {
  it('combat items go to the belt, scrolls to a scroll case, coins to the purse, the rest to the pack', () => {
    const k = villageKit();
    const g = heroGrids(k.hero);
    const scase = k.put(g.backpack as Grid, k.make('scroll_case'), 0, 0);
    const purse = k.put(g.pockets, k.make('coin_purse'), 3, 0);
    expect(stow(k.hero, k.make('bandage', 2))).toMatchObject({ ok: true, value: { gridId: g.belt?.id } });
    expect(stow(k.hero, k.make('scroll_pyre'))).toMatchObject({ ok: true, value: { gridId: scase.contents?.id } });
    expect(stow(k.hero, k.make('gold_coins', 80))).toMatchObject({ ok: true, value: { gridId: purse.contents?.id } });
    expect(stow(k.hero, k.make('ruby'))).toMatchObject({ ok: true, value: { gridId: g.backpack?.id } });
    expect(stow(k.hero, k.make('longsword'))).toMatchObject({ ok: true, value: { gridId: g.backpack?.id } });
  });

  it('the belt only takes combat-usable items (and the lantern); the pouch is filled only by hand (#661)', () => {
    const k = villageKit();
    const g = heroGrids(k.hero);
    expect(stow(k.hero, k.make('ration'))).toMatchObject({ ok: true, value: { gridId: g.backpack?.id } });
    expect(stow(k.hero, k.make('crypt_key'))).toMatchObject({ ok: true, value: { gridId: g.backpack?.id } });
    expect(stow(k.hero, k.make('quicksilver_bullets', 6))).toMatchObject({ ok: true, value: { gridId: g.belt?.id } });
    expect(stow(k.hero, k.make('lantern'))).toMatchObject({ ok: true, value: { gridId: g.belt?.id } });
    expect(stow(k.hero, k.make('torch'))).toMatchObject({ ok: true, value: { gridId: g.backpack?.id } });
    // fill pack, then pockets: the pouch stays empty and stow fails rather than use it
    for (let i = 0; i < 40; i++) if (!stow(k.hero, k.make('saint_finger_bone')).ok) break;
    expect(g.pouch?.items).toHaveLength(0);
    expect(g.pockets.items.length).toBe(4);
    // a stack in the pouch is not topped up automatically either
    const kept = k.put(g.pouch as Grid, k.make('blood_vial', 1), 0, 0);
    stow(k.hero, k.make('blood_vial', 1));
    expect(kept.stack).toBe(1);
  });

  it('tops up existing stacks first, spreading over grids', () => {
    const k = villageKit();
    const g = heroGrids(k.hero);
    const a = k.put(g.belt as Grid, k.make('bandage', 4), 0, 0);
    const b = k.put(g.backpack as Grid, k.make('bandage', 3), 3, 2);
    const fresh = k.make('bandage', 3);
    const res = stow(k.hero, fresh);
    expect(res).toMatchObject({ ok: true, value: { gridId: g.backpack?.id, x: 3, y: 2 } });
    expect(a.stack).toBe(5);
    expect(b.stack).toBe(5);
    expect(fresh.stack).toBe(0);
  });

  it('fails without changing anything when nothing fits', () => {
    const k = villageKit();
    const before = JSON.stringify(k.hero);
    const painting = k.make('oil_painting');
    expect(stow(k.hero, k.make('zweihander'))).toMatchObject({ ok: false, reason: 'no_space' });
    expect(stow(k.hero, k.make('relic_case'))).toMatchObject({ ok: false, reason: 'no_space' });
    expect(JSON.stringify(k.hero)).toBe(before);
    expect(stow(k.hero, painting)).toMatchObject({ ok: true }); // 3×2 rotated into the 4×3 satchel
  });

  it('refuses equipped items and prepared scrolls; re-places an item already in the bags (rev-sim #136)', () => {
    const k = villageKit();
    const pouchItem = k.hero.inventory.equipment.pouch as NonNullable<typeof k.hero.inventory.equipment.pouch>;
    const scroll = k.make('scroll_pyre');
    k.hero.inventory.scrolls[0] = scroll;
    const before = JSON.stringify(k.hero);
    expect(stow(k.hero, pouchItem)).toMatchObject({ ok: false, reason: 'invalid' });
    expect(stow(k.hero, scroll)).toMatchObject({ ok: false, reason: 'invalid' });
    expect(JSON.stringify(k.hero)).toBe(before);
    const gem = k.put(heroGrids(k.hero).backpack as Grid, k.make('ruby'), 3, 2);
    expect(stow(k.hero, gem)).toMatchObject({ ok: true, value: { gridId: heroGrids(k.hero).backpack?.id, x: 0, y: 0 } });
    expect(carriedItems(k.hero).filter((i) => i.id === gem.id)).toHaveLength(1);
  });

  it('re-places an item resident in the pouch (or a container in it) instead of duplicating it (rev-sim #676)', () => {
    const k = villageKit();
    const g = heroGrids(k.hero);
    const gem = k.put(g.pouch as Grid, k.make('ruby'), 0, 0);
    expect(stow(k.hero, gem)).toMatchObject({ ok: true, value: { gridId: g.backpack?.id } });
    expect(g.pouch?.items).toHaveLength(0);
    expect(carriedItems(k.hero).filter((i) => i.id === gem.id)).toHaveLength(1);
    const purse = k.put(g.pouch as Grid, k.make('coin_purse'), 0, 0);
    const coins = k.put(purse.contents as Grid, k.make('gold_coins', 30), 0, 0);
    expect(stow(k.hero, coins).ok).toBe(true);
    expect(purse.contents?.items).toHaveLength(0);
    expect(carriedItems(k.hero).filter((i) => i.id === coins.id)).toHaveLength(1);
  });

  it('never targets the grid of the item being stowed', () => {
    const k = villageKit();
    const satchel = k.hero.inventory.equipment.backpack;
    expect(satchel).toBeTruthy();
    if (satchel) expect(stowTargets(k.hero, satchel).some((grid) => grid.owner?.itemId === satchel.id)).toBe(false);
  });
});

describe('canEquip', () => {
  it('slot type, requirements, two-handers, the locked pouch', () => {
    const k = villageKit(1, { attributes: 10 });
    expect(canEquip(k.hero, k.make('longsword'), 'offHand')).toMatchObject({ ok: false, reason: 'wrong_slot' });
    expect(canEquip(k.hero, k.make('longsword'), 'mainHand')).toMatchObject({ ok: false, reason: 'requirements' });
    expect(canEquip(k.hero, k.make('rusted_shortsword'), 'mainHand')).toMatchObject({ ok: true });
    expect(canEquip(k.hero, k.make('iron_band'), 'ring2')).toMatchObject({ ok: true });
    k.wear('mainHand', 'gravedigger_shovel');
    expect(canEquip(k.hero, k.make('lantern'), 'offHand')).toMatchObject({ ok: false, reason: 'two_handed' });
    expect(canEquip(k.hero, k.make('reliquary_pouch'), 'pouch')).toMatchObject({ ok: false, reason: 'slot_blocked' });
    const strong = villageKit(2, { attributes: 18 });
    strong.wear('offHand', 'kite_shield');
    expect(canEquip(strong.hero, strong.make('zweihander'), 'mainHand')).toMatchObject({ ok: true });
    const bare = villageKit(3, { bare: true });
    expect(canEquip(bare.hero, bare.make('reliquary_pouch'), 'pouch')).toMatchObject({ ok: true });
  });
});

describe('syncScrollSlots (sealed slots, coordinator #476)', () => {
  it('grows with empty slots, trims only trailing empty excess, never displaces a prepared scroll (#476/#483)', () => {
    const k = villageKit();
    const [a, b, c] = [k.make('scroll_pyre'), k.make('scroll_rime_shard'), k.make('tome_pyre')];
    k.hero.inventory.scrolls = [null, a, null, b, c];
    expect(syncScrollSlots(k.hero, 6)).toEqual([]);
    expect(k.hero.inventory.scrolls).toEqual([null, a, null, b, c, null]);
    expect(syncScrollSlots(k.hero, 2)).toEqual([]);
    // the hole at index 2 sits before the sealed scrolls and stays; nothing moves into the free slot 0
    expect(k.hero.inventory.scrolls).toEqual([null, a, null, b, c]);
    expect(isScrollSlotSealed(2, 2)).toBe(true);
    expect(isScrollSlotSealed(1, 2)).toBe(false);
    k.hero.inventory.scrolls = [a, null, b, null, null];
    syncScrollSlots(k.hero, 1);
    expect(k.hero.inventory.scrolls).toEqual([a, null, b]);
    k.hero.inventory.scrolls = [a, null, null];
    syncScrollSlots(k.hero, 1);
    expect(k.hero.inventory.scrolls).toEqual([a]);
    expect(scrollSlotsFor([null, a, null], 0)).toEqual([null, a]);
    expect(scrollSlotsFor([], 3)).toEqual([null, null, null]);
  });
});

describe('loseCarried', () => {
  it('strips everything but the pouch and its contents', () => {
    const k = villageKit();
    const g = heroGrids(k.hero);
    const kept = k.put(g.pouch as Grid, k.make('ruby'), 0, 0);
    k.put(g.backpack as Grid, k.make('ration', 2), 0, 0);
    k.put(g.pockets, k.make('bandage'), 0, 0);
    k.wear('mainHand', 'longsword');
    k.hero.inventory.scrolls = [k.make('scroll_pyre'), null];
    const lost = loseCarried(k.hero);
    expect(lost.map((i) => i.baseId).sort()).toEqual(['bandage', 'leather_belt', 'longsword', 'satchel', 'scroll_pyre'].sort());
    expect(carriedItems(k.hero).map((i) => i.id)).toEqual([k.hero.inventory.equipment.pouch?.id, kept.id]);
    expect(k.hero.inventory.scrolls).toEqual([null, null]);
  });
});
