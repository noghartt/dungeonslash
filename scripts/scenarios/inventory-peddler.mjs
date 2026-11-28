// In a dungeon only the peddler trades: a shop URL naming a village building (market, chapel) inside a merchant
// room shows the PEDDLER's wares, no village services and no Vault side; buying spends carried coins.
import { buildState } from './inventory-lib/fixture.mjs';
import { createSimLoader } from '../lib/sim-loader.mjs';

export const description = 'peddler: in a merchant room the shop screen trades only with the peddler (no market, no chapel, no Vault)';
export const timeoutMs = 45000;

export async function run(t) {
  t.step('a hero with coins in a merchant room');
  const loader = await createSimLoader();
  const testkit = await loader.load('src/sim/inventory/testkit');
  const village = await loader.load('src/sim/village/index');
  const { state } = await buildState({
    items: [{ key: 'coins', baseId: 'gold_coins', grid: 'pouch', x: 0, y: 0, count: 90 }],
    edit: ({ state, ctx }) => {
      const run = testkit.enterRoom(state, { type: 'merchant', phase: 'prompt', loot: false });
      run.room.detail = { type: 'merchant', shop: village.stockShop('peddler', ctx, { depth: 1, expedition: 0 }) };
      state.village.shops = village.createVillage(ctx).shops;
    },
  });
  await loader.close();
  const peddlerIds = state.run.room.detail.shop.offers.map((o) => o.item.id);
  const marketIds = (state.village.shops.market?.offers ?? []).map((o) => o.item.id);
  t.assert(peddlerIds.length > 0 && marketIds.length > 0, 'fixture: both the peddler and the market have offers');

  await t.goto('/?fresh=1&seed=1');
  await t.loadState(state);
  await t.waitForPhase('room');

  for (const building of ['market', 'chapel']) {
    t.step(`#/shop?building=${building} inside the merchant room`);
    await t.navigate('shop', { building });
    await t.waitForScreen('shop');
    await t.waitForTestId('shop-panel');
    const ids = await t.testIds();
    t.assert(!ids.includes('shop-side-vault'), 'no Vault side during a run');
    t.assert(!ids.some((id) => id.startsWith('shop-service-')), 'no village services during a run');
    t.assert(!marketIds.some((id) => ids.includes(`shop-offer-${id}`)), 'no village market offers during a run');
    t.assert(peddlerIds.some((id) => ids.includes(`shop-offer-${id}`)), "the peddler's wares are shown");
    const shop = await t.eval(() => document.querySelector('[data-shop]')?.getAttribute('data-shop'));
    t.assert(shop === 'peddler', `the screen trades with the peddler, got ${shop}`);
    await t.screenshot(`peddler-${building}`);
    await t.click('shop-back');
    await t.waitForScreen('room');
  }

  t.step('buying from the peddler spends carried coins, not banked gold');
  await t.navigate('shop', { building: 'market' });
  await t.waitForTestId('shop-panel');
  const before = await t.state();
  const cheap = before.run.room.detail.shop.offers.filter((o) => o.price <= 90).sort((a, b) => a.price - b.price)[0];
  t.assert(cheap, 'something affordable with 90 coins');
  await t.click(`shop-buy-${cheap.item.id}`);
  await t.waitFor((s) => s.village.gold === before.village.gold && JSON.stringify(s.hero) !== JSON.stringify(before.hero), { label: 'bought with coins, banked gold untouched' });
}
