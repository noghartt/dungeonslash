import { beforeEach, describe, expect, it } from 'vitest';
import { seedRng } from '../../core/rng';
import { createItem, generateItem, itemValue } from '../items';
import { maxDurability } from '../items/durability';
import { autoPlace, discard, findItem } from '../inventory';
import { newGame } from '../run';
import { checkInvariants } from '../run/invariants';
import type { GameState, ItemInstance } from '../types';
import type { ItemBaseId, Rarity } from '../../data/ids';
import { gridItems } from './util';
import { itemBaseList } from './registry';
import {
  buy,
  buyPrice,
  dismissMarketReport,
  fairValue,
  getShopState,
  isFixedPrice,
  listItem,
  listingFee,
  marketPressure,
  maxAsk,
  presetAsk,
  priceTrend,
  quoteListing,
  relistListing,
  restockShops,
  saleChance,
  sell,
  sellPrice,
  sellUnitPrice,
  withdrawListing,
  MAX_LISTINGS,
  PRESSURE_MAX,
  PRESSURE_MIN,
} from './index';
import { curveChance, escrowItemProblem, FLEA_FAIR_PCT, listings, marketProblems, SET_PREMIUM } from './market';

const baseOfSize = (item: ItemInstance): number => {
  const b = itemBaseList().find((x) => x.id === item.baseId)!;
  return b.size.w * b.size.h;
};

const ctxOf = (state: GameState, seed = 99) => ({ rng: seedRng(seed), ids: state.ids });

/** Put an item in the Vault and return it. */
function stash(state: GameState, baseId: ItemBaseId, opts: { count?: number; rarity?: Rarity; seed?: number } = {}): ItemInstance {
  const item =
    opts.rarity && opts.rarity !== 'common'
      ? generateItem(baseId, ctxOf(state, opts.seed), { ilvl: 3, rarity: opts.rarity })
      : createItem(baseId, ctxOf(state, opts.seed), { count: opts.count ?? 1 });
  const r = autoPlace(state.village.stash, item);
  if (!r.ok) throw new Error('no room');
  return item;
}

/** One night passes: the expedition counter moves and the shops restock (the flea board's hook). */
function night(state: GameState): void {
  state.meta.expeditions += 1;
  restockShops(state);
}

describe('flea market: pressure 0 is today', () => {
  it('a save that never traded prices everything as before (sell with or without the market, buy at list)', () => {
    const state = newGame({ seed: 3, origin: 'templar' });
    expect(state.village.market).toBeUndefined();
    for (const shop of Object.values(state.village.shops)) {
      for (const o of shop!.offers) {
        expect(sellUnitPrice(shop!.id, o.item, state)).toBe(sellUnitPrice(shop!.id, o.item));
        expect(buyPrice(state, shop!.id, o.item)).toBe(o.price);
      }
    }
  });

  it('restocking an untouched market creates nothing', () => {
    const state = newGame({ seed: 3, origin: 'templar' });
    night(state);
    night(state);
    expect(state.village.market).toBeUndefined();
  });
});

describe('flea market: pressure', () => {
  let state: GameState;
  beforeEach(() => {
    state = newGame({ seed: 7, origin: 'hunter' });
  });

  it('sales lower the base price at the next restock, not during the visit; buying staples does not count', () => {
    const a = stash(state, 'silver_ring');
    const b = stash(state, 'silver_ring', { seed: 5 });
    const before = sellPrice(state, 'market', b);
    expect(sell(state, 'market', a.id).ok).toBe(true);
    expect(sellPrice(state, 'market', b)).toBe(before); // no feedback inside a visit
    night(state);
    expect(marketPressure(state, 'silver_ring')).toBe(-8);
    expect(sellPrice(state, 'market', b)).toBeLessThan(before);
    // staples: fixed, not demand
    const ration = getShopState(state, 'market')!.offers.find((o) => o.item.baseId === 'ration')!;
    expect(isFixedPrice('market', ration.item)).toBe(true);
    for (let i = 0; i < 3; i++) expect(buy(state, 'market', ration.item.id, 1).ok).toBe(true);
    expect(state.village.market?.pending?.ration).toBeUndefined();
  });

  it('decays toward neutral by halves, clamps, and forgets a neutral base', () => {
    const m = (state.village.market = { pending: { silver_ring: -10 } as Partial<Record<ItemBaseId, number>> });
    void m;
    night(state);
    expect(marketPressure(state, 'silver_ring')).toBe(PRESSURE_MIN);
    const seq: number[] = [];
    for (let i = 0; i < 8; i++) {
      night(state);
      seq.push(marketPressure(state, 'silver_ring'));
    }
    expect(seq).toEqual([-25, -12, -6, -3, -1, 0, 0, 0]);
    expect(priceTrend(state, 'silver_ring').history.length).toBeLessThanOrEqual(8);
    // eight neutral points later the base is forgotten (pruned)
    for (let i = 0; i < 8; i++) night(state);
    expect(state.village.market?.history?.silver_ring).toBeUndefined();
    state.village.market = { pending: { silver_ring: 9 } };
    night(state);
    expect(marketPressure(state, 'silver_ring')).toBe(PRESSURE_MAX);
    expect(priceTrend(state, 'silver_ring').dir).toBe(1);
  });

  it('a glut makes merchants pay less but never sell below list; demand raises both', () => {
    const ring = stash(state, 'silver_ring');
    const listBuy = buyPrice(state, 'market', ring);
    const listSell = sellPrice(state, 'market', ring);
    state.village.market = { pressure: { silver_ring: -40 } };
    expect(buyPrice(state, 'market', ring)).toBe(listBuy);
    expect(sellPrice(state, 'market', ring)).toBeLessThan(listSell);
    state.village.market = { pressure: { silver_ring: 20 } };
    expect(buyPrice(state, 'market', ring)).toBeGreaterThan(listBuy);
    expect(sellPrice(state, 'market', ring)).toBeGreaterThanOrEqual(listSell);
  });

  it('buying a lot back cancels its sale: sell and buy back seven times leaves gold, ring and pressure alone', () => {
    const ring = stash(state, 'silver_ring');
    const gold = state.village.gold;
    let id = ring.id;
    for (let i = 0; i < 7; i++) {
      expect(sell(state, 'market', id).ok).toBe(true);
      const lot = getShopState(state, 'market')!.buyback.at(-1)!;
      const r = buy(state, 'market', lot.item.id, 1);
      expect(r.ok).toBe(true);
      if (r.ok) id = r.value.itemId;
    }
    expect(state.village.gold).toBe(gold);
    expect(findItem(state, id)?.item.baseId).toBe('silver_ring');
    expect(state.village.market?.pending?.silver_ring).toBeUndefined();
    night(state);
    expect(marketPressure(state, 'silver_ring')).toBe(0);
  });

  it('a buyback lot from before the market (never counted as supply) cancels nothing when bought back', () => {
    const ring = createItem('silver_ring', ctxOf(state), {});
    getShopState(state, 'market')!.buyback.push({ item: ring, price: 5, stock: 1 });
    expect(buy(state, 'market', ring.id, 1).ok).toBe(true);
    expect(state.village.market?.pending?.silver_ring).toBeUndefined();
    // a counted lot carries the mark
    const other = stash(state, 'silver_ring', { seed: 3 });
    expect(sell(state, 'market', other.id).ok).toBe(true);
    expect(getShopState(state, 'market')!.buyback.at(-1)!.supplyCounted).toBe(true);
  });

  it('a partly bought-back stack cancels its sale only when the lot is gone', () => {
    const vials = stash(state, 'bandage', { count: 3 });
    expect(sell(state, 'market', vials.id).ok).toBe(true);
    const lot = getShopState(state, 'market')!.buyback.at(-1)!;
    expect(buy(state, 'market', lot.item.id, 1).ok).toBe(true);
    expect(state.village.market?.pending?.bandage).toBe(-1);
    expect(buy(state, 'market', lot.item.id, 2).ok).toBe(true);
    expect(state.village.market?.pending?.bandage).toBeUndefined();
  });
});

describe('flea market: listings', () => {
  let state: GameState;
  beforeEach(() => {
    state = newGame({ seed: 11, origin: 'occultist' });
  });

  it('lists only stash items, charges the fee, escrows the item and withdraws it (fee kept)', () => {
    const ring = stash(state, 'silver_ring');
    const fair = fairValue(state, ring);
    expect(fair).toBe(Math.max(1, Math.round((itemValue(ring) * FLEA_FAIR_PCT) / 100)));
    const carried = gridItems(state.hero!.inventory.pockets)[0] ?? state.hero!.inventory.equipment.mainHand!;
    expect(listItem(state, carried.id, 5).ok).toBe(false);
    const gold = state.village.gold;
    const ask = presetAsk(fair, 120);
    const fee = listingFee(fair, ask);
    const r = listItem(state, ring.id, ask);
    expect(r.ok && r.value.fee).toBe(fee);
    expect(state.village.gold).toBe(gold - fee);
    expect(findItem(state, ring.id)).toBeNull();
    expect(checkInvariants(state)).toEqual([]);
    const w = withdrawListing(state, ring.id);
    expect(w.ok).toBe(true);
    expect(findItem(state, ring.id)?.location).toMatchObject({ gridId: 'stash' });
    expect(state.village.gold).toBe(gold - fee);
    expect(state.village.market?.listings).toBeUndefined();
  });

  it('a purse-sized stack comes back as Vault-sized stacks (fresh ids); a full merge returns the stack it joined', () => {
    state.village.gold = 10000;
    const purse = createItem('coin_purse', ctxOf(state), {});
    const coins = createItem('ancient_coin', ctxOf(state, 3), { count: 1 });
    coins.stack = 11;
    expect(autoPlace(purse.contents!, coins).ok).toBe(true);
    expect(autoPlace(state.village.stash, purse).ok).toBe(true);
    expect(listItem(state, coins.id, 5).ok).toBe(true);
    const w = withdrawListing(state, coins.id);
    expect(w.ok).toBe(true);
    const back = gridItems(state.village.stash).filter((i) => i.baseId === 'ancient_coin' && findItem(state, i.id)?.location.kind === 'grid' && (findItem(state, i.id)!.location as { gridId: string }).gridId === 'stash');
    expect(back.map((i) => i.stack).sort((a, b) => a - b)).toEqual([1, 10]);
    expect(new Set(back.map((i) => i.id)).size).toBe(2);
    expect(w.ok && findItem(state, w.value.itemId)?.item.baseId).toBe('ancient_coin');
    expect(checkInvariants(state)).toEqual([]);

    // full merge: two coins listed apart, the 1-stack in the Vault takes them back
    const two = createItem('ancient_coin', ctxOf(state, 4), { count: 2 });
    const free = state.village.stash;
    const spot = (() => {
      for (let y = 0; y < free.h; y++) for (let x = 0; x < free.w; x++) if (!free.items.some((p) => p.x === x && p.y === y)) return { x, y };
      throw new Error('full');
    })();
    free.items.push({ x: spot.x, y: spot.y, item: two });
    expect(listItem(state, two.id, 2).ok).toBe(true);
    const single = back.find((i) => i.stack === 1)!;
    const m = withdrawListing(state, two.id);
    expect(m.ok && m.value.itemId).toBe(single.id);
    expect(findItem(state, single.id)?.item.stack).toBe(3);
    expect(findItem(state, two.id)).toBeNull();
    expect(checkInvariants(state)).toEqual([]);
  });

  it('a withdrawal that does not wholly fit changes nothing', () => {
    state.village.gold = 10000;
    const purse = createItem('coin_purse', ctxOf(state), {});
    const coins = createItem('ancient_coin', ctxOf(state, 3), { count: 1 });
    coins.stack = 11;
    expect(autoPlace(purse.contents!, coins).ok).toBe(true);
    expect(autoPlace(state.village.stash, purse).ok).toBe(true);
    expect(listItem(state, coins.id, 5).ok).toBe(true);
    // fill the Vault but one cell: 10 coins fit, the 11th does not
    for (let i = 0; ; i++) {
      const free = state.village.stash.w * state.village.stash.h - state.village.stash.items.reduce((n, p) => n + baseOfSize(p.item), 0);
      if (free <= 1) break;
      expect(autoPlace(state.village.stash, createItem('silver_ring', ctxOf(state, 500 + i), {})).ok).toBe(true);
    }
    const snap = JSON.stringify(state);
    expect(withdrawListing(state, coins.id)).toMatchObject({ ok: false, reason: 'no_space' });
    expect(JSON.stringify(state)).toBe(snap);
  });

  it('a damaged piece is worth less on the board exactly as at the counter (durability, ADR 0031), and keeps its wear', () => {
    state.village.gold = 10000;
    const whole = stash(state, 'longsword');
    const worn = stash(state, 'longsword', { seed: 7 });
    const max = maxDurability(worn);
    expect(max).toBeGreaterThan(0);
    worn.wear = Math.floor(max / 2);
    // both read itemValue, which carries the condition: the ratio damaged / whole is the same at the flea and the smithy
    const ratio = (a: number, b: number): number => a / b;
    expect(ratio(fairValue(state, worn), fairValue(state, whole))).toBeCloseTo(ratio(itemValue(worn), itemValue(whole)), 1);
    expect(ratio(sellPrice(state, 'smithy', worn), sellPrice(state, 'smithy', whole))).toBeCloseTo(ratio(itemValue(worn), itemValue(whole)), 1);
    expect(fairValue(state, worn)).toBeLessThan(fairValue(state, whole));
    const quote = quoteListing(state, worn, fairValue(state, worn));
    expect(quote.fee).toBeLessThanOrEqual(quoteListing(state, whole, fairValue(state, whole)).fee);
    expect(listItem(state, worn.id, fairValue(state, worn)).ok).toBe(true);
    const w = withdrawListing(state, worn.id);
    expect(w.ok && findItem(state, w.value.itemId)?.item.wear).toBe(Math.floor(max / 2));
  });

  it('refuses bad asks, charity, coins, a full board and leaves the state untouched', () => {
    const ring = stash(state, 'silver_ring');
    const fair = fairValue(state, ring);
    const snap = JSON.stringify(state);
    expect(listItem(state, ring.id, 0).ok).toBe(false);
    expect(listItem(state, ring.id, maxAsk(fair) + 1).ok).toBe(false);
    expect(listItem(state, ring.id, 1.5).ok).toBe(false);
    state.village.gold = 0;
    expect(listItem(state, ring.id, fair)).toMatchObject({ ok: false, reason: 'not_enough_gold' });
    state.village.gold = JSON.parse(snap).village.gold;
    expect(JSON.stringify(state)).toBe(snap);
    const charity = stash(state, 'tattered_robe');
    charity.charity = true;
    expect(listItem(state, charity.id, 1).ok).toBe(false);
    const coins = stash(state, 'gold_coins', { count: 20 });
    expect(listItem(state, coins.id, 5).ok).toBe(false);
    state.village.gold = 100000;
    for (let i = 0; i < MAX_LISTINGS; i++) expect(listItem(state, stash(state, 'bandage', { seed: 100 + i }).id, 1).ok).toBe(true);
    expect(listItem(state, ring.id, fair)).toMatchObject({ ok: false, reason: 'unavailable' });
  });

  it('nobody lists from a dungeon', () => {
    const ring = stash(state, 'silver_ring');
    state.run = {} as GameState['run'];
    expect(listItem(state, ring.id, 5)).toMatchObject({ ok: false, reason: 'not_in_village' });
  });

  it('fee grows with the ask: cheap at fair, ruinous far above it', () => {
    expect(listingFee(100, 80)).toBe(2);
    expect(listingFee(100, 100)).toBe(4);
    expect(listingFee(100, 150)).toBe(21);
    expect(listingFee(100, 250)).toBe(157);
    expect(listingFee(1, 1)).toBe(1);
    let prev = 0;
    for (let ask = 1; ask <= 300; ask++) {
      const f = listingFee(100, ask);
      expect(f).toBeGreaterThanOrEqual(prev);
      prev = f;
    }
  });

  it('buyers come at the restock with chances that fall with the ask (many seeds)', () => {
    const rate = (pct: number): number => {
      let sold = 0;
      const n = 400;
      for (let seed = 1; seed <= n; seed++) {
        const s = newGame({ seed, origin: 'templar' });
        s.village.gold = 10000;
        const ring = stash(s, 'silver_ring');
        expect(listItem(s, ring.id, presetAsk(fairValue(s, ring), pct)).ok).toBe(true);
        night(s);
        if (s.village.market?.report?.sold.length) sold += 1;
      }
      return sold / n;
    };
    expect(rate(80)).toBeGreaterThan(0.84);
    expect(Math.abs(rate(100) - 0.55)).toBeLessThan(0.08);
    expect(Math.abs(rate(150) - 0.2)).toBeLessThan(0.07);
    expect(rate(250)).toBe(0);
    expect(curveChance(2.5)).toBe(0);
  });

  it('rare, relic and set pieces sell more readily; cursed ones less', () => {
    const s = newGame({ seed: 2, origin: 'templar' });
    const common = createItem('silver_ring', ctxOf(s), {});
    expect(saleChance({ ...common, rarity: 'relic' }, 150, 100)).toBeGreaterThan(saleChance(common, 150, 100));
    expect(saleChance({ ...common, rarity: 'rare' }, 150, 100)).toBeGreaterThan(saleChance(common, 150, 100));
    expect(saleChance({ ...common, rarity: 'cursed' }, 150, 100)).toBeLessThan(saleChance(common, 150, 100));
    const setBase = itemBaseList().find((b) => b.set)!;
    const piece = createItem(setBase.id, ctxOf(s), {});
    expect(saleChance(piece, 150, 100)).toBeCloseTo(curveChance(1.5 / SET_PREMIUM), 6);
  });

  it('a sale banks the ask, half of it to a death debt; notice, supply and determinism', () => {
    const run = (): GameState => {
      const s = newGame({ seed: 21, origin: 'gravedigger' });
      s.village.debt = 100;
      const ring = stash(s, 'silver_ring');
      const fair = fairValue(s, ring);
      // a cheap ask nearly always sells; try seeds until it does
      expect(listItem(s, ring.id, presetAsk(fair, 50)).ok).toBe(true);
      night(s);
      return s;
    };
    const a = run();
    const b = run();
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const report = a.village.market!.report!;
    expect(report.sold.length + report.unsold).toBe(1);
    if (report.sold.length) {
      const line = report.sold[0]!;
      expect(line.repaid).toBe(Math.ceil(line.price / 2));
      expect(line.repaid + line.banked).toBe(line.price);
      expect(a.village.debt).toBe(100 - line.repaid);
      expect(marketPressure(a, 'silver_ring')).toBe(-8);
    }
    expect(dismissMarketReport(a).ok).toBe(true);
    expect(a.village.market!.report!.seen).toBe(true);
    expect(checkInvariants(a)).toEqual([]);
  });

  it('an unsold listing stays on the board for relisting (a new fee) or withdrawal', () => {
    for (let seed = 1; seed < 60; seed++) {
      const s = newGame({ seed, origin: 'templar' });
      const ring = stash(s, 'silver_ring');
      const fair = fairValue(s, ring);
      expect(listItem(s, ring.id, presetAsk(fair, 200)).ok).toBe(true);
      night(s);
      const l = s.village.market?.listings?.[0];
      if (!l) continue;
      expect(l.status).toBe('unsold');
      night(s); // no buyers for an unsold listing
      expect(s.village.market?.listings?.[0]?.status).toBe('unsold');
      const gold = s.village.gold;
      const r = relistListing(s, ring.id, fair);
      expect(r.ok).toBe(true);
      expect(s.village.gold).toBe(gold - listingFee(fairValue(s, ring), fair));
      expect(s.village.market?.listings?.[0]?.status).toBe('listed');
      return;
    }
    throw new Error('no seed left the listing unsold');
  });
});

describe('flea market: save shapes', () => {
  it('accepts an absent or well-formed market and names every malformed part', () => {
    expect(marketProblems(undefined)).toEqual([]);
    expect(marketProblems({})).toEqual([]);
    expect(marketProblems(5)).toEqual(['village.market malformed']);
    expect(marketProblems({ report: {} })).toEqual(['village.market.report malformed']);
    expect(marketProblems({ report: { expedition: 1, sold: [{ name: 'x' }], unsold: 0 } })).toEqual(['village.market.report malformed']);
    expect(marketProblems({ history: { silver_ring: [1, 'x'] } })).toEqual(['village.market.history malformed']);
    expect(marketProblems({ pressure: { silver_ring: 'low' }, pending: [] })).toEqual(['village.market.pressure malformed', 'village.market.pending malformed']);
    expect(marketProblems({ listings: [{ id: 'a', item: { id: 'b', baseId: 'silver_ring', stack: 1, affixes: [] }, ask: 1, fee: 1, listedAt: 0, status: 'listed' }] })).toEqual(['village.market.listings malformed']);
    // a real market after trading is valid
    const s = newGame({ seed: 9, origin: 'templar' });
    const ring = stash(s, 'silver_ring');
    expect(listItem(s, ring.id, 3).ok).toBe(true);
    expect(sell(s, 'market', stash(s, 'silver_ring', { seed: 8 }).id).ok).toBe(true);
    night(s);
    expect(marketProblems(JSON.parse(JSON.stringify(s.village.market)))).toEqual([]);
  });
});

describe('flea market: corrupted listings', () => {
  const corruptions: [string, (item: Record<string, unknown>) => void][] = [
    ['a null affix', (i) => (i['affixes'] = [null])],
    ['an unknown affix', (i) => (i['affixes'] = [{ affixId: 'of_nothing', tier: 1, values: [1] }])],
    ['an affix tier out of range', (i) => (i['affixes'] = [{ affixId: 'of_greed', tier: 99, values: [1] }])],
    ['an unknown base', (i) => (i['baseId'] = 'unobtainium')],
    ['an unknown rarity', (i) => (i['rarity'] = 'legendary')],
    ['an unknown relic', (i) => (i['relicId'] = 'nope')],
    ['a bad socket', (i) => (i['sockets'] = ['not_a_rune'])],
    ['a bad wear', (i) => (i['wear'] = 'lots')],
    ['a non-empty container grid', (i) => (i['contents'] = { w: 1, h: 1, items: [{}] })],
  ];
  for (const [what, corrupt] of corruptions) {
    it(`a listing with ${what} is refused by the save check and dropped, not crashed on, at the restock`, () => {
      const s = newGame({ seed: 31, origin: 'templar' });
      s.village.gold = 1000;
      const good = stash(s, 'silver_ring');
      const bad = stash(s, 'silver_ring', { seed: 2 });
      expect(listItem(s, good.id, 3).ok).toBe(true);
      expect(listItem(s, bad.id, 3).ok).toBe(true);
      expect(marketProblems(JSON.parse(JSON.stringify(s.village.market)))).toEqual([]);
      corrupt(s.village.market!.listings![1]!.item as unknown as Record<string, unknown>);
      expect(escrowItemProblem(s.village.market!.listings![1]!.item)).not.toBeNull();
      expect(marketProblems(JSON.parse(JSON.stringify(s.village.market)))).toEqual(['village.market.listings malformed']);
      expect(listings(s).map((l) => l.id)).toEqual([good.id]);
      expect(withdrawListing(s, bad.id)).toMatchObject({ ok: false, reason: 'invalid' });
      expect(() => night(s)).not.toThrow();
      expect((s.village.market?.listings ?? []).some((l) => l.id === bad.id)).toBe(false);
      expect(s.village.market!.report!.sold.length + s.village.market!.report!.unsold).toBe(1);
    });
  }
});

describe('flea market: no arbitrage', () => {
  /** The cheapest any merchant could sell this item at: list (value × 100 %) under the best price modifier (−25 %). */
  const cheapestBuy = (value: number, p: number): number => 0.75 * value * (100 + Math.max(0, p)) / 100;

  it('no ask on any base, rarity and pressure has an expected flea income above what buying it costs', () => {
    const s = newGame({ seed: 1, origin: 'templar' });
    const rarities: Rarity[] = ['common', 'magic', 'rare', 'cursed', 'relic'];
    let checked = 0;
    const bad: string[] = [];
    let worst = 0;
    for (const base of itemBaseList()) {
      if (base.kind === 'currency' || base.value <= 0) continue;
      for (const rarity of rarities) {
        const item = { ...createItem(base.id, ctxOf(s), { count: 1 }), rarity };
        const value = itemValue(item);
        for (let p = PRESSURE_MIN; p <= PRESSURE_MAX; p += 5) {
          s.village.market = p ? { pressure: { [base.id]: p } } : {};
          const fair = fairValue(s, item);
          const cost = cheapestBuy(value, p);
          for (let ask = 1; ask <= maxAsk(fair); ask += Math.max(1, Math.floor(fair / 40))) {
            const q = quoteListing(s, item, ask);
            // the pressure at listing is the one the buyers see (prices fold only after they came)
            const expected = q.chance * ask - q.fee;
            worst = Math.max(worst, expected / cost);
            if (expected >= cost && bad.length < 5) bad.push(`${base.id} ${rarity} p=${p} ask=${ask}/${fair}`);
            checked += 1;
          }
        }
      }
    }
    expect(bad).toEqual([]);
    expect(worst).toBeLessThan(1);
    expect(checked).toBeGreaterThan(10000);
  }, 30000);

  it('relisting until it sells (ask − fee / chance expected) never beats the purchase price, even a staple bought before the price rose', () => {
    const s = newGame({ seed: 1, origin: 'templar' });
    const rarities: Rarity[] = ['common', 'magic', 'rare', 'cursed', 'relic'];
    const bad: string[] = [];
    let worst = 0;
    for (const base of itemBaseList()) {
      if (base.kind === 'currency' || base.value <= 0) continue;
      for (const rarity of rarities) {
        const item = { ...createItem(base.id, ctxOf(s), { count: 1 }), rarity };
        // the cheapest acquisition: any merchant's list (≥ value × 100 %) at a −25 % modifier, bought at any pressure
        // (a staple or a pre-glut buy at list) — pressure never takes a merchant below list
        const cost = 0.75 * itemValue(item);
        for (let p = PRESSURE_MIN; p <= PRESSURE_MAX; p += 5) {
          s.village.market = p ? { pressure: { [base.id]: p } } : {};
          const fair = fairValue(s, item);
          for (let ask = 1; ask <= maxAsk(fair); ask += Math.max(1, Math.floor(fair / 40))) {
            const q = quoteListing(s, item, ask);
            if (q.chance <= 0) continue;
            const expected = ask - q.fee / q.chance;
            worst = Math.max(worst, expected / cost);
            if (expected >= cost && bad.length < 5) bad.push(`${base.id} ${rarity} p=${p} ask=${ask}/${fair}: ${expected.toFixed(1)} ≥ ${cost.toFixed(1)}`);
          }
        }
      }
    }
    expect(bad).toEqual([]);
    expect(worst).toBeLessThan(1);
    // the staple case concretely: a ration bought at list, its flea fair value at the highest pressure
    const ration = getShopState(s, 'market')!.offers.find((o) => o.item.baseId === 'ration')!;
    s.village.market = {};
    const paid = buyPrice(s, 'market', ration.item);
    s.village.market = { pressure: { ration: PRESSURE_MAX } };
    expect(buyPrice(s, 'market', ration.item)).toBe(paid); // staples stay at list
    const fair = fairValue(s, ration.item);
    for (let ask = 1; ask <= maxAsk(fair); ask++) {
      const q = quoteListing(s, ration.item, ask);
      if (q.chance > 0) expect(ask - q.fee / q.chance).toBeLessThan(paid);
    }
  }, 30000);

  it('buying from merchants and listing it (any preset, withdraw-and-sell when unsold) never prints gold', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = newGame({ seed, origin: 'hunter' });
      s.village.gold = 50000;
      const worth0 = gridItems(s.village.stash).reduce((sum, it) => sum + sellPrice(s, 'market', it), 0);
      const start = s.village.gold + worth0;
      const presets = [80, 100, 120, 150, 200, 300];
      for (let round = 0; round < 12; round++) {
        // the priciest non-staple the market and the smithy have, bought into the Vault, listed
        const offers = (['smithy', 'market'] as const).flatMap((id) => getShopState(s, id)!.offers.filter((o) => !isFixedPrice(id, o.item) && o.stock !== 0).map((o) => ({ id, o })));
        if (!offers.length) {
          night(s);
          continue;
        }
        const { id, o } = offers[(seed + round) % offers.length]!;
        const bought = buy(s, id, o.item.id, 1);
        const got = bought.ok ? bought.value.itemId : null;
        if (!got) {
          night(s);
          continue;
        }
        const item = findItem(s, got)!.item;
        if (findItem(s, got)!.location.kind !== 'grid' || (findItem(s, got)!.location as { gridId: string }).gridId !== 'stash') {
          expect(discard(s, got).ok).toBe(true);
          expect(autoPlace(s.village.stash, item).ok).toBe(true);
        }
        const fair = fairValue(s, item);
        const pct = presets[(seed * 7 + round) % presets.length]!;
        const listed = listItem(s, got, presetAsk(fair, pct));
        night(s);
        if (listed.ok) {
          const left = s.village.market?.listings?.find((l) => l.id === got);
          if (left && withdrawListing(s, got).ok) sell(s, 'market', got);
        } else {
          sell(s, 'market', got);
        }
      }
      // whatever is left over is valued at what the market would pay
      const leftover = gridItems(s.village.stash).reduce((sum, it) => sum + sellPrice(s, 'market', it), 0);
      const listed = (s.village.market?.listings ?? []).reduce((sum, l) => sum + l.ask, 0);
      expect(s.village.gold + leftover + listed - start, `seed ${seed}`).toBeLessThan(0);
      expect(checkInvariants(s)).toEqual([]);
    }
  });
});
