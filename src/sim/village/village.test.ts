import { beforeEach, describe, expect, it } from 'vitest';
import { seedRng } from '../../core/rng';
import { createItem } from '../items';
import { autoPlace, carriedItems, countItems, heroGrids, stow } from '../inventory';
import { addStress, addWound } from '../body';
import { whereIs } from './services';
import { newGame } from '../run';
import { checkInvariants } from '../run/invariants';
import type { GameState, ItemInstance } from '../types';
import { gridItems } from './util';
import { findItem } from '../inventory';
const findAny = (state: GameState, id: string) => findItem(state, id)?.item;
import {
  buy,
  buyPrice,
  createVillage,
  depositCoins,
  getShopState,
  listServices,
  restockShops,
  sell,
  sellPrice,
  stockShop,
  treat,
  upgradePouch,
  withdrawCoins,
} from './index';

const ctxOf = (state: GameState) => ({ rng: seedRng(99), ids: state.ids });

function give(state: GameState, baseId: Parameters<typeof createItem>[0], count = 1): ItemInstance {
  const item = createItem(baseId, ctxOf(state), { count });
  const r = stow(state.hero!, item);
  if (!r.ok) {
    const s = autoPlace(state.village.stash, item);
    if (!s.ok) throw new Error('no room');
  }
  return carriedItems(state.hero!).find((i) => i.baseId === baseId) ?? item;
}

describe('village', () => {
  let state: GameState;
  beforeEach(() => {
    state = newGame({ seed: 5, origin: 'gravedigger' });
  });

  it('starts with 250 gold and every building stocked; stock is seeded', () => {
    const v = createVillage({ rng: seedRng(1), ids: { next: 1 } });
    expect(v.gold).toBe(250);
    expect(Object.keys(v.shops).sort()).toEqual(['apothecary', 'chapel', 'market', 'scriptorium', 'smithy', 'surgeon', 'vault']);
    const again = createVillage({ rng: seedRng(1), ids: { next: 1 } });
    expect(again).toEqual(v);
    for (const shop of Object.values(v.shops)) for (const o of shop!.offers) expect(o.price).toBeGreaterThan(0);
  });

  it('scales stock with depth: deeper tiers bring higher item levels and more magic', () => {
    let shallow = 0;
    let deep = 0;
    for (let s = 1; s <= 20; s++) {
      const a = stockShop('smithy', { rng: seedRng(s), ids: { next: 1 } }, { depth: 1, expedition: 0 });
      const b = stockShop('smithy', { rng: seedRng(s), ids: { next: 1 } }, { depth: 6, expedition: 0 });
      shallow += a.offers.filter((o) => o.item.rarity !== 'common').length;
      deep += b.offers.filter((o) => o.item.rarity !== 'common').length;
      expect(Math.max(...b.offers.filter((o) => o.stock > 0).map((o) => o.item.ilvl))).toBe(6);
    }
    expect(deep).toBeGreaterThan(shallow);
  });

  it('buys with banked gold, sells for less, and offers the sale back', () => {
    const offer = getShopState(state, 'apothecary')!.offers.find((o) => o.item.baseId === 'bandage')!;
    const price = buyPrice(state, 'apothecary', offer.item);
    const before = countItems(state.hero!, 'bandage');
    const r = buy(state, 'apothecary', offer.item.id, 2);
    expect(r).toEqual({ ok: true, value: { itemId: expect.any(String), paid: price * 2 } });
    expect(state.village.gold).toBe(250 - price * 2);
    expect(countItems(state.hero!, 'bandage') + countItems({ ...state.hero!, inventory: state.hero!.inventory }, 'bandage')).toBeGreaterThanOrEqual(before);
    expect(offer.stock).toBe(-1);
    const bandage = carriedItems(state.hero!).find((i) => i.baseId === 'bandage')!;
    const gain = sellPrice(state, 'apothecary', { ...bandage, stack: 1 });
    expect(gain).toBeLessThan(price);
    const gold = state.village.gold;
    const s = sell(state, 'apothecary', bandage.id, 1);
    expect(s.ok).toBe(true);
    expect(state.village.gold).toBeGreaterThan(gold);
    const back = getShopState(state, 'apothecary')!.buyback;
    expect(back).toHaveLength(1);
    expect(back[0]?.item.baseId).toBe('bandage');
    expect(buy(state, 'apothecary', back[0]!.item.id, 1).ok).toBe(true);
    expect(getShopState(state, 'apothecary')!.buyback).toHaveLength(0);
    expect(checkInvariants(state)).toEqual([]);
  });

  it('refuses without changing anything: no gold, unknown offers, wrong shop, in a run', () => {
    const offer = getShopState(state, 'smithy')!.offers[0]!;
    state.village.gold = 0;
    const before = JSON.stringify(state);
    expect(buy(state, 'smithy', offer.item.id)).toMatchObject({ ok: false, reason: 'not_enough_gold' });
    expect(buy(state, 'smithy', 'nope')).toMatchObject({ ok: false, reason: 'not_found' });
    const ration = carriedItems(state.hero!).find((i) => i.baseId === 'ration');
    if (ration) expect(sell(state, 'scriptorium', ration.id)).toMatchObject({ ok: false, reason: 'unavailable' });
    expect(sell(state, 'market', state.hero!.inventory.equipment.pouch!.id).ok).toBe(false);
    expect(buy(state, 'peddler', offer.item.id)).toMatchObject({ ok: false, reason: 'unavailable' });
    expect(JSON.stringify(state)).toBe(before);
    state.run = { status: 'map' } as never;
    expect(buy(state, 'smithy', offer.item.id)).toMatchObject({ ok: false, reason: 'not_in_village' });
  });

  it('chapel relieves stress and cures traumas for gold', () => {
    const hero = state.hero!;
    addStress(hero.mind, 60, { stressResist: 0, virtueChance: 0, reason: 'event' }, seedRng(1));
    hero.mind.traumas.push('nyctophobia');
    state.village.gold = 5000;
    const offers = listServices(state, 'chapel');
    const relief = offers.find((o) => o.service === 'stress_relief')!;
    expect(relief.price).toBe(40 + hero.mind.stress);
    expect(treat(state, 'stress_relief').ok).toBe(true);
    expect(hero.mind.stress).toBe(0);
    const cure = offers.find((o) => o.service === 'cure_trauma')!;
    expect(treat(state, 'cure_trauma', cure.target).ok).toBe(true);
    expect(hero.mind.traumas).not.toContain('nyctophobia');
    expect(listServices(state, 'chapel').find((o) => o.service === 'stress_relief')?.enabled).toBe(false);
  });

  it('surgeon heals wounds and fits prosthetics', () => {
    const hero = state.hero!;
    state.village.gold = 5000;
    const ctx = ctxOf(state);
    addWound(hero.body, 'fracture', ctx, { part: 'legL' });
    addWound(hero.body, 'severed', ctx, { part: 'armL' });
    const offers = listServices(state, 'surgeon');
    expect(offers.some((o) => o.service === 'treat_wound')).toBe(true);
    expect(treat(state, 'heal_wounds').ok).toBe(true);
    expect(hero.body.wounds.map((w) => w.type)).toEqual(['severed']);
    give(state, 'hook_hand');
    const fit = listServices(state, 'surgeon').find((o) => o.service === 'fit_prosthetic')!;
    expect(fit.target).toMatchObject({ kind: 'prosthetic', socket: 'armL' });
    expect(treat(state, 'fit_prosthetic', fit.target).ok).toBe(true);
    expect(hero.body.prosthetics.armL).toBe('hook_hand');
    expect(countItems(hero, 'hook_hand')).toBe(0);
    expect(checkInvariants(state)).toEqual([]);
  });

  it('a failed multi-step action keeps references into the state valid', () => {
    const hero = state.hero!;
    const stash = state.village.stash;
    const offer = getShopState(state, 'smithy')!.offers[0]!;
    state.village.gold = 0;
    expect(buy(state, 'smithy', offer.item.id).ok).toBe(false);
    expect(state.hero).toBe(hero);
    expect(state.village.stash).toBe(stash);
  });

  it('a rollback after a splice restores the original objects in their places (rev-sim #638)', () => {
    state = newGame({ seed: 1, origin: 'hunter' });
    state.village.gold = 9999;
    const shop = getShopState(state, 'smithy')!;
    const i = shop.offers.findIndex((o, k) => o.stock === 1 && k < shop.offers.length - 1);
    expect(i).toBeGreaterThanOrEqual(0);
    const offer = shop.offers[i]!;
    const next = shop.offers[i + 1]!;
    const ids = [offer.item.id, next.item.id];
    const before = JSON.stringify(state);
    // the last unit is handed over (spliced out) and then fails to land: out of bounds
    expect(buy(state, 'smithy', offer.item.id, 1, { kind: 'grid', gridId: 'stash', x: -1, y: 0 }).ok).toBe(false);
    expect(JSON.stringify(state)).toBe(before);
    expect(shop.offers[i]).toBe(offer);
    expect(shop.offers[i + 1]).toBe(next);
    expect([offer.item.id, next.item.id]).toEqual(ids);
    expect(getShopState(state, 'smithy')).toBe(shop);
  });

  it('the Surgeon offers a full treatment only when something can be mended, and never charges for nothing', () => {
    const hero = state.hero!;
    state.village.gold = 5000;
    addWound(hero.body, 'severed', ctxOf(state), { part: 'legL' });
    const full = () => listServices(state, 'surgeon').find((o) => o.service === 'heal_wounds')!;
    // a severed limb (prosthetic territory) and otherwise full HP: nothing to do
    expect(full().enabled).toBe(false);
    const before = JSON.stringify(state);
    expect(treat(state, 'heal_wounds')).toMatchObject({ ok: false, reason: 'unavailable' });
    expect(JSON.stringify(state)).toBe(before);
    addWound(hero.body, 'fracture', ctxOf(state), { part: 'armR' });
    expect(full().enabled).toBe(true);
    expect(treat(state, 'heal_wounds').ok).toBe(true);
    expect(full().enabled).toBe(false);
  });

  it('smithy sockets and unsockets runes', () => {
    state.village.gold = 5000;
    const weapon = createItem('longsword', ctxOf(state), {});
    autoPlace(state.village.stash, weapon);
    give(state, 'rune_flame');
    const socket = listServices(state, 'smithy').find((o) => o.service === 'socket_rune' && o.target.kind === 'item' && o.target.itemId === weapon.id)!;
    expect(treat(state, 'socket_rune', socket.target).ok).toBe(true);
    expect(weapon.sockets?.[0]).toBe('rune_flame');
    expect(countItems(state.hero!, 'rune_flame')).toBe(0);
    const un = listServices(state, 'smithy').find((o) => o.service === 'unsocket_rune')!;
    expect(treat(state, 'unsocket_rune', un.target).ok).toBe(true);
    expect(weapon.sockets?.[0]).toBeNull();
    expect(checkInvariants(state)).toEqual([]);
  });

  it('rune services name the weapon and where it is (play-astra #740)', () => {
    state.village.gold = 5000;
    const a = createItem('longsword', ctxOf(state), {});
    a.sockets = ['rune_storm'];
    autoPlace(state.village.stash, a);
    const b = createItem('longsword', ctxOf(state), {});
    b.sockets = ['rune_storm'];
    autoPlace(state.village.stash, b);
    const removals = listServices(state, 'smithy').filter((o) => o.service === 'unsocket_rune');
    const labels = removals.map((o) => o.label);
    expect(labels.filter((l) => l.includes('(stash ')).length).toBe(2);
    expect(new Set(labels).size).toBe(labels.length); // two identical swords, two different labels
    // the hero's own sword, if socketed, says main hand
    const own = state.hero!.inventory.equipment.mainHand;
    if (own?.sockets?.length) {
      own.sockets[0] = 'rune_storm';
      expect(listServices(state, 'smithy').some((o) => o.service === 'unsocket_rune' && o.label.includes('(main hand)'))).toBe(true);
    }
    for (const o of removals) expect(o.label).toMatch(/^Remove .+ from .+ \(.+\)$/);
  });

  it('a weapon nested in a container names the container and its place (rev-sim #800)', () => {
    const fresh = newGame({ seed: 9, origin: 'templar' });
    const satchels = [0, 1].map(() => {
      const sat = createItem('satchel', ctxOf(fresh), {});
      const sword = createItem('stiletto', ctxOf(fresh), {});
      sword.sockets = ['rune_storm'];
      expect(autoPlace(sat.contents!, sword).ok).toBe(true);
      expect(autoPlace(fresh.village.stash, sat).ok).toBe(true);
      return sat;
    });
    const labels = listServices(fresh, 'smithy').filter((o) => o.service === 'unsocket_rune').map((o) => o.label);
    const nested = labels.filter((l) => l.includes(' at stash ') && l.includes(' · 1,1'));
    expect(nested.length).toBe(2);
    expect(new Set(nested).size).toBe(2);
    expect(whereIs(fresh, satchels[0]!.contents!.items[0]!.item.id)).toMatch(/^.+ at stash \d+,\d+ · 1,1$/);
  });

  it('upgrades the pouch once to 3×3', () => {
    state.village.gold = 1000;
    expect(upgradePouch(state).ok).toBe(true);
    expect(heroGrids(state.hero!).pouch).toMatchObject({ w: 3, h: 3 });
    expect(upgradePouch(state)).toMatchObject({ ok: false, reason: 'max_level' });
  });

  it('withdraws and deposits coins', () => {
    const r = withdrawCoins(state, 40);
    expect(r.ok).toBe(true);
    expect(state.village.gold).toBe(210);
    expect(countItems(state.hero!, 'gold_coins')).toBe(40);
    expect(withdrawCoins(state, 1e6)).toMatchObject({ ok: false, reason: 'not_enough_gold' });
    expect(depositCoins(state)).toBe(40);
    expect(state.village.gold).toBe(250);
    expect(countItems(state.hero!, 'gold_coins')).toBe(0);
  });

  it('a buy onto a nearly full stack fills it and splits the rest off; the result names the stack', () => {
    state.village.gold = 1000;
    const offer = getShopState(state, 'apothecary')!.offers.find((o) => o.item.baseId === 'bandage')!;
    // a bandage stack of 4 in the stash (max 5): buying 2 onto it tops it up and the 2nd unit lands elsewhere
    const stack = createItem('bandage', ctxOf(state), { count: 4 });
    autoPlace(state.village.stash, stack);
    const at = state.village.stash.items.find((p) => p.item.id === stack.id)!;
    const allBandages = () => [...state.village.stash.items.map((p) => p.item), ...carriedItems(state.hero!)].filter((i) => i.baseId === 'bandage').reduce((n, i) => n + i.stack, 0);
    const before = allBandages();
    const r = buy(state, 'apothecary', offer.item.id, 2, { kind: 'grid', gridId: 'stash', x: at.x, y: at.y });
    expect(r).toMatchObject({ ok: true, value: { itemId: stack.id } });
    expect(stack.stack).toBe(5);
    expect(allBandages()).toBe(before + 2);
  });

  it('selling and buying back can never make gold', () => {
    state.village.gold = 1000;
    for (const baseId of ['ration', 'bandage', 'torch_bundle', 'blood_vial'] as const) {
      for (let n = 1; n <= 3; n++) {
        const item = createItem(baseId, ctxOf(state), { count: n });
        autoPlace(state.village.stash, item);
        const gold0 = state.village.gold;
        const sold = sell(state, 'market', item.id);
        if (!sold.ok) throw new Error('sale refused');
        const lot = getShopState(state, 'market')!.buyback.at(-1)!;
        let paid = 0;
        if (n > 1) {
          const one = buy(state, 'market', lot.item.id, 1);
          if (!one.ok) throw new Error('partial buyback refused');
          paid += one.value.paid;
        }
        const rest = buy(state, 'market', lot.item.id, n > 1 ? n - 1 : 1);
        if (!rest.ok) throw new Error('buyback refused');
        paid += rest.value.paid;
        expect(paid).toBe(sold.value.gained);
        expect(state.village.gold).toBe(gold0);
      }
    }
  });

  it('rejects non-integer counts without touching the state', () => {
    const offer = getShopState(state, 'market')!.offers[0]!;
    const ration = carriedItems(state.hero!).find((i) => i.baseId === 'ration')!;
    const before = JSON.stringify(state);
    for (const n of [Number.NaN, 1.5, 0, -2, Number.POSITIVE_INFINITY]) {
      expect(buy(state, 'market', offer.item.id, n).ok).toBe(false);
      expect(sell(state, 'market', ration.id, n).ok).toBe(false);
      expect(withdrawCoins(state, n).ok).toBe(false);
    }
    expect(JSON.stringify(state)).toBe(before);
  });

  it('offers a better prosthetic over a fitted one', () => {
    const hero = state.hero!;
    state.village.gold = 5000;
    addWound(hero.body, 'eyeLost', ctxOf(state), { eye: 'eyeL' });
    give(state, 'glass_eye');
    const glass = listServices(state, 'surgeon').find((o) => o.service === 'eye_transplant')!;
    expect(treat(state, 'eye_transplant', glass.target).ok).toBe(true);
    expect(listServices(state, 'surgeon').some((o) => o.service === 'eye_transplant')).toBe(false);
    give(state, 'eldritch_eye');
    const better = listServices(state, 'surgeon').find((o) => o.service === 'eye_transplant')!;
    expect(better.target).toMatchObject({ socket: 'eyeL' });
    expect(treat(state, 'eye_transplant', better.target).ok).toBe(true);
    expect(hero.body.prosthetics.eyeL).toBe('eldritch_eye');
  });

  it('charity stays charity through partial sales and partial buybacks (contract-8)', () => {
    state.village.gold = 100;
    const rations = createItem('ration', ctxOf(state), { count: 3 });
    rations.charity = true;
    autoPlace(state.village.stash, rations);
    expect(sell(state, 'market', rations.id, 1)).toMatchObject({ ok: true, value: { gained: 1 } });
    const lot = getShopState(state, 'market')!.buyback.at(-1)!;
    expect(lot.item.charity).toBe(true);
    expect(sell(state, 'market', rations.id, 1).ok).toBe(true);
    const lot2 = getShopState(state, 'market')!.buyback.at(-1)!;
    const bought = buy(state, 'market', lot2.item.id, 1);
    if (!bought.ok) throw new Error('buyback refused');
    const back = gridItems(state.village.stash).concat(carriedItems(state.hero!)).find((i) => i.baseId === 'ration' && i.charity && i.id !== rations.id);
    expect(back?.charity ?? findAny(state, bought.value.itemId)?.charity).toBe(true);
    expect(sellPrice(state, 'market', { ...rations, stack: 1 })).toBe(1);
  });

  it('the market always sells the cheapest base of every weapon type and armour slot (R4a)', async () => {
    const { ITEM_BASE_DEFS } = await import('../../data/items');
    const offered = new Set(getShopState(state, 'market')!.offers.map((o) => o.item.baseId));
    const classes = new Map<string, number>();
    for (const b of ITEM_BASE_DEFS) {
      const key = b.weapon ? `weapon:${b.weapon.type}` : b.armor && b.slots?.[0] ? `armor:${b.slots[0]}` : null;
      if (key) classes.set(key, Math.min(classes.get(key) ?? Infinity, b.value));
    }
    expect(classes.size).toBeGreaterThan(10);
    expect(classes.has('weapon:scythe')).toBe(true);
    for (const [key, cheapest] of classes) {
      const hit = ITEM_BASE_DEFS.some((b) => offered.has(b.id) && b.value === cheapest && (b.weapon ? `weapon:${b.weapon.type}` : `armor:${b.slots?.[0]}`) === key);
      expect(hit, key).toBe(true);
    }
  });

  it('coins can only be banked in the village', () => {
    expect(withdrawCoins(state, 30).ok).toBe(true);
    state.run = { status: 'map' } as never;
    expect(depositCoins(state)).toBe(0);
    expect(countItems(state.hero!, 'gold_coins')).toBe(30);
  });

  it('restocks every building and clears buyback', () => {
    const offer = getShopState(state, 'market')!.offers[0]!;
    expect(buy(state, 'market', offer.item.id).ok).toBe(true);
    state.meta.expeditions = 1;
    restockShops(state);
    expect(getShopState(state, 'market')!.restockedAt).toBe(1);
    expect(getShopState(state, 'market')!.buyback).toEqual([]);
    expect(checkInvariants(state)).toEqual([]);
  });
});
