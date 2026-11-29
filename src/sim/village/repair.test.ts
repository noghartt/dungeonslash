import { describe, expect, it } from 'vitest';
import { seedRng } from '../../core/rng';
import { REPAIR_KIT_PCT } from '../../data/items';
import { addWear, createItem, durabilityOf, maxDurability, repairPrice, wearState } from '../items';
import { autoPlace, stow } from '../inventory';
import { enterRoom } from '../inventory/testkit';
import { newGame, useItem } from '../run';
import { createBot, botStep } from '../run/bot';
import { mostWornEquipped, wearHeroGear } from '../run/wear';
import type { GameState } from '../types';
import { listServices, treat } from './index';
import { damagedItems, repairAllPrice } from './repair';

const fresh = (): GameState => newGame({ seed: 3, origin: 'templar' });

describe('smithy repairs (ADR 0031)', () => {
  it('lists Repair everything first and one offer per damaged item, priced by the missing fraction', () => {
    const state = fresh();
    const hero = state.hero!;
    const sword = hero.inventory.equipment.mainHand!;
    const mail = hero.inventory.equipment.chest!;
    let offers = listServices(state, 'smithy').filter((o) => o.service.startsWith('repair'));
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({ service: 'repair_all', enabled: false, disabledReason: 'unavailable', price: 0 });
    addWear(sword, 20);
    addWear(mail, maxDurability(mail));
    offers = listServices(state, 'smithy').filter((o) => o.service.startsWith('repair'));
    expect(offers.map((o) => o.service)).toEqual(['repair_all', 'repair_item', 'repair_item']);
    expect(offers[0]!.price).toBe(repairPrice(sword) + repairPrice(mail));
    expect(offers[0]!.price).toBe(repairAllPrice(state));
    // equipped pieces in slot order (chest before main hand)
    expect(offers[1]!.description).toMatch(/^broken: durability 0\//);
    expect(offers[2]!.label).toContain('main hand');
  });

  it('repairs one item or everything, charges the price, and is refused on the road or without gold', () => {
    const state = fresh();
    const hero = state.hero!;
    const sword = hero.inventory.equipment.mainHand!;
    const mail = hero.inventory.equipment.chest!;
    addWear(sword, 20);
    addWear(mail, 30);
    const spare = createItem('mace', { rng: seedRng(1), ids: state.ids });
    addWear(spare, 10);
    expect(autoPlace(state.village.stash, spare).ok).toBe(true);
    expect(damagedItems(state).map((i) => i.id)).toEqual([mail.id, sword.id, spare.id]);
    const one = repairPrice(sword);
    const gold = state.village.gold;
    const r = treat(state, 'repair_item', { kind: 'item', itemId: sword.id });
    expect(r).toEqual({ ok: true, value: { paid: one } });
    expect(state.village.gold).toBe(gold - one);
    expect(sword.wear).toBeUndefined();
    expect(treat(state, 'repair_item', { kind: 'item', itemId: sword.id }).ok).toBe(false);
    const all = repairAllPrice(state);
    state.village.gold = all - 1;
    expect(treat(state, 'repair_all')).toMatchObject({ ok: false, reason: 'not_enough_gold' });
    expect(mail.wear).toBe(30); // atomic: nothing changed
    state.village.gold = all;
    expect(treat(state, 'repair_all')).toEqual({ ok: true, value: { paid: all } });
    expect(state.village.gold).toBe(0);
    expect(damagedItems(state)).toHaveLength(0);
    enterRoom(state);
    addWear(state.hero!.inventory.equipment.chest!, 5);
    expect(treat(state, 'repair_all')).toMatchObject({ ok: false, reason: 'not_in_village' });
  });
});

describe('the field repair kit and traps (ADR 0031)', () => {
  it('mends the most worn piece worn by a share of its maximum, and is refused when nothing is damaged', () => {
    const state = fresh();
    const hero = state.hero!;
    const kit = createItem('repair_kit', { rng: seedRng(1), ids: state.ids });
    expect(stow(hero, kit).ok).toBe(true);
    enterRoom(state);
    expect(useItem(state, kit.id)).toMatchObject({ ok: false, reason: 'unavailable' });
    const mail = hero.inventory.equipment.chest!;
    const sword = hero.inventory.equipment.mainHand!;
    addWear(sword, 10);
    addWear(mail, maxDurability(mail));
    expect(mostWornEquipped(hero)?.id).toBe(mail.id);
    const r = useItem(state, kit.id);
    expect(r.ok).toBe(true);
    expect(durabilityOf(mail)).toBe(Math.ceil((maxDurability(mail) * REPAIR_KIT_PCT) / 100));
    expect(wearState(mail)).toBe('whole');
    expect(sword.wear).toBe(10);
  });

  it('cannot reach into the stash from a dungeon: kit and stashed item stay as they are', () => {
    const state = fresh();
    const hero = state.hero!;
    const kit = createItem('repair_kit', { rng: seedRng(1), ids: state.ids });
    expect(stow(hero, kit).ok).toBe(true);
    const spare = createItem('mace', { rng: seedRng(2), ids: state.ids });
    addWear(spare, 20);
    expect(autoPlace(state.village.stash, spare).ok).toBe(true);
    addWear(hero.inventory.equipment.mainHand!, 5);
    enterRoom(state);
    expect(useItem(state, kit.id, { gearId: spare.id })).toMatchObject({ ok: false, reason: 'unavailable' });
    expect(spare.wear).toBe(20);
    expect(kit.stack).toBe(1);
    expect(hero.inventory.equipment.mainHand!.wear).toBe(5);
  });

  it('a sprung trap wears every armour piece by a fixed amount; jewellery and the off hand lantern never wear', () => {
    const state = fresh();
    const hero = state.hero!;
    const events: Parameters<typeof wearHeroGear>[2] = [];
    wearHeroGear(hero, 4, events);
    for (const slot of ['head', 'chest'] as const) expect(hero.inventory.equipment[slot]!.wear).toBe(4);
    expect(hero.inventory.equipment.mainHand!.wear).toBeUndefined();
    expect(hero.inventory.equipment.offHand!.wear).toBe(4); // the templar's kite shield
  });

  it('the bot has worn gear repaired in the village before it sets out', () => {
    const state = fresh();
    const hero = state.hero!;
    addWear(hero.inventory.equipment.mainHand!, 30);
    addWear(hero.inventory.equipment.chest!, 40);
    const bot = createBot(5);
    for (let i = 0; i < 200 && !state.run; i++) botStep(state, bot);
    expect(state.run).not.toBeNull();
    expect(hero.inventory.equipment.mainHand?.wear).toBeUndefined();
    expect(hero.inventory.equipment.chest?.wear).toBeUndefined();
  });
});
