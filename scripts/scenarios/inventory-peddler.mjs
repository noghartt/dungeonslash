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
  const { state, ids } = await buildState({
    items: [
      { key: 'coins', baseId: 'gold_coins', grid: 'pouch', x: 0, y: 0, count: 90 },
      { key: 'painting', baseId: 'oil_painting', grid: 'backpack', x: 1, y: 0 },
      { key: 'rubies', baseId: 'ruby', grid: 'backpack', x: 1, y: 2, count: 5 },
    ],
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

  t.step('a big sale to the peddler asks first');
  await t.click('shop-tab-stock');
  const { dragItem } = await import('./inventory-lib/mouse.mjs');
  await dragItem(t, `inv-item-${ids.painting}`, 'shop-sell', { fromAt: [0.2, 0.3] });
  await t.waitForTestId('shop-confirm-sale');
  await t.screenshot('confirm-sale');
  await t.click('shop-confirm-sale-no');
  await t.assertState('kept after "Keep it"', (s) => JSON.stringify(s.hero).includes(ids.painting));
  await dragItem(t, `inv-item-${ids.painting}`, 'shop-sell', { fromAt: [0.2, 0.3] });
  await t.waitForTestId('shop-confirm-sale');
  await t.click('shop-confirm-sale-yes');
  await t.waitFor((s) => !JSON.stringify(s.hero).includes(`"id":"${ids.painting}"`), { label: 'painting sold after confirming' });

  t.step('a pending quote does not survive a load');
  const loaded = await t.state();
  await dragItem(t, `inv-item-${ids.rubies}`, 'shop-sell');
  await t.waitForTestId('shop-confirm-sale');
  await t.loadState(loaded);
  await t.navigate('shop', { building: 'peddler' });
  await t.waitForTestId('shop-panel');
  await t.sleep(100);
  t.assert(!(await t.exists('shop-confirm-sale')), 'a stale sale quote came back after a load');

  t.step('selling part of a valuable stack quotes the value of exactly those units');
  await dragItem(t, `inv-item-${ids.rubies}`, 'shop-sell', { shift: true });
  await t.waitForTestId('inv-split');
  await t.type('inv-split-amount', '3');
  await t.click('inv-split-confirm');
  await t.waitForTestId('shop-confirm-sale');
  const quote = await t.text('shop-confirm-sale');
  t.log(`quote: ${quote}`);
  t.assert(/×3/.test(quote) && /worth 240 gold/.test(quote), `the quote is for 3 rubies (240), got "${quote}"`);
  await t.click('shop-confirm-sale-yes');
  await t.waitFor((s) => JSON.stringify(s.hero).match(new RegExp(`"id":"${ids.rubies}"[^}]*"stack":2`)) !== null, { label: '2 rubies left' });
}
