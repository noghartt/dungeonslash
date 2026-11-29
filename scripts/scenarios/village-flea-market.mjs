// The Pale Market's flea board (ADR 0032): list a Vault item (picker → price presets → fee → confirm), take a
// listing back, let an expedition pass (buyers come at the restock), read the "sold while you were away" notice in
// the village and on the board, and look at it on a phone. Gold, escrow and the report are checked in the state.

import { dragItem } from './inventory-lib/mouse.mjs';

export const description = 'village-flea-market: list from the Vault, withdraw, buyers while away, sold notice, phone layout';
export const timeoutMs = 90000;

const plain = { ilvl: 1, rarity: 'common', affixes: [], rotated: false };
const stashIds = (s) => s.village.stash.items.map((p) => p.item.id);

export async function run(t) {
  t.step('new hunter with a ring, a second ring and bandages in the Vault');
  await t.goto('/?fresh=1&seed=4');
  await t.newGame({ seed: 4, origin: 'hunter', name: 'Mara' });
  if (!(await t.eval(() => window.__ds.simReady()))) {
    t.log('sim not ready: skipping');
    return;
  }
  const setup = await t.state();
  setup.village.stash.items = setup.village.stash.items.filter((p) => p.y > 2);
  setup.village.stash.items.push({ x: 0, y: 0, item: { ...plain, id: 'fxring', baseId: 'silver_ring', stack: 1 } });
  setup.village.stash.items.push({ x: 1, y: 0, item: { ...plain, id: 'fxring2', baseId: 'silver_ring', stack: 1 } });
  setup.village.stash.items.push({ x: 2, y: 0, item: { ...plain, id: 'fxband', baseId: 'bandage', stack: 3 } });
  setup.village.stash.items.push({ x: 3, y: 0, item: { ...plain, id: 'fxring3', baseId: 'silver_ring', stack: 1 } });
  await t.loadState(setup);
  await t.navigate('shop', { building: 'market' });
  await t.waitForScreen('shop');

  t.step('the Flea tab replaces the sell counter with the listing foot');
  await t.click('shop-tab-flea');
  await t.waitForTestId('shop-flea');
  t.assert(await t.exists('shop-flea-zone'), 'listing drop zone');
  t.assert(!(await t.exists('shop-sell')), 'no sell counter on the flea tab');
  t.assert(/0\/12/.test(await t.text('shop-flea-count')), 'empty board says 0/12');
  await t.screenshot('flea-empty');

  t.step('list the ring at +20 %: the fee is paid, the ring leaves the Vault');
  await t.click('shop-flea-list');
  await t.waitForTestId('shop-flea-pick');
  await t.screenshot('flea-pick');
  await t.click('shop-flea-pick-fxring');
  await t.waitForTestId('shop-flea-modal');
  const fair = Number((await t.text('shop-flea-fair')).replace(/\D/g, ''));
  t.assert(fair > 0, `fair value shown (${fair})`);
  await t.click('shop-flea-preset-120');
  const askText = await t.text('shop-flea-ask');
  const ask = Number(askText.replace(/\D/g, ''));
  t.assert(ask === Math.round(fair * 1.2), `+20 % preset: ${ask} for fair ${fair}`);
  await t.click('shop-flea-ask-up');
  const ask2 = Number((await t.text('shop-flea-ask')).replace(/\D/g, ''));
  t.assert(ask2 > ask, 'the + step raises the ask');
  await t.click('shop-flea-ask-down');
  const fee = Number((await t.text('shop-flea-fee')).replace(/\D/g, ''));
  t.assert(/\d+%/.test(await t.text('shop-flea-chance')), 'the buyers\' chance is shown');
  await t.screenshot('flea-modal');
  const gold0 = (await t.state()).village.gold;
  await t.click('shop-flea-confirm');
  await t.waitFor((s) => s.village.market?.listings?.length === 1 && !stashIds(s).includes('fxring'), { label: 'ring listed, out of the Vault' });
  await t.assertState('the fee was paid', (s) => s.village.gold === gold0 - fee && s.village.market.listings[0].ask === ask);
  await t.waitForTestId('shop-flea-listing-fxring');

  t.step('list the bandages at fair and take them back (the fee stays paid)');
  await t.click('shop-flea-list');
  await t.click('shop-flea-pick-fxband');
  await t.click('shop-flea-preset-100');
  await t.click('shop-flea-confirm');
  await t.waitForTestId('shop-flea-listing-fxband');
  const gold1 = (await t.state()).village.gold;
  await t.click('shop-flea-withdraw-fxband');
  await t.waitFor((s) => stashIds(s).includes('fxband') && s.village.market.listings.length === 1, { label: 'bandages back in the Vault' });
  await t.assertState('withdrawing refunds nothing', (s) => s.village.gold === gold1);

  t.step('list the second ring cheap (−20 %)');
  await t.click('shop-flea-list');
  await t.click('shop-flea-pick-fxring2');
  await t.click('shop-flea-preset-80');
  await t.click('shop-flea-confirm');
  await t.waitFor((s) => s.village.market?.listings?.length === 2, { label: 'two listings' });
  await t.screenshot('flea-listings');

  t.step('an expedition passes: buyers come at the restock');
  await t.click('shop-back');
  await t.waitForScreen('village');
  await t.eval(() => window.__ds.game.enterDungeon('ossuary'));
  await t.waitFor((s) => s.run !== null, { label: 'in the dungeon' });
  await t.eval(() => window.__ds.game.act((s) => { s.run.status = 'extracted'; return { ok: true, value: undefined }; }));
  await t.eval(() => window.__ds.game.returnToVillage());
  await t.waitFor((s) => s.run === null && s.village.market?.report, { label: 'back home with a flea report' });
  const s2 = await t.state();
  const report = s2.village.market.report;
  t.assert(report.sold.length + report.unsold === 2, `both listings were rolled (${report.sold.length} sold, ${report.unsold} unsold)`);
  t.log(`sold ${report.sold.map((x) => `${x.name} ${x.price}g`).join(', ') || 'nothing'}; ${report.unsold} unsold`);
  await t.waitForScreen('village');
  await t.waitForTestId('village-notice-flea');
  await t.screenshot('village-flea-notice');

  t.step('the notice opens the market on the board with the report');
  await t.click('village-notice-flea');
  await t.waitForScreen('shop');
  await t.waitForTestId('shop-flea-report');
  if (report.unsold > 0) {
    const unsold = s2.village.market.listings.find((l) => l.status === 'unsold');
    await t.waitForTestId(`shop-flea-relist-${unsold.id}`);
  }
  await t.screenshot('flea-report');
  await t.click('shop-flea-report-dismiss');
  await t.waitFor((s) => s.village.market.report.seen === true, { label: 'report read' });
  t.assert(!(await t.exists('shop-flea-report')), 'report gone once read');

  t.step('the market tooltip shows the fair value and trend (rings sold: their price fell)');
  await t.click('shop-side-vault');
  await t.hover('inv-item-fxring3');
  await t.waitForTestId('item-tooltip-flea');
  t.assert(/Flea fair \d+ gold/.test(await t.text('item-tooltip-flea')), 'flea line in the tooltip');
  const pressure = (await t.state()).village.market.pressure?.silver_ring ?? 0;
  t.assert(pressure === -8 * report.sold.length, `ring pressure ${pressure} after ${report.sold.length} sales`);
  await t.screenshot('flea-tooltip-trend');

  t.step('dragging a Vault item onto the foot opens the listing flow (it never sells)');
  const gold3 = (await t.state()).village.gold;
  await dragItem(t, 'inv-item-fxring3', 'shop-flea-zone', { holdShot: 'flea-drag' });
  await t.waitForTestId('shop-flea-modal');
  await t.click('shop-flea-cancel');
  await t.assertState('nothing sold or listed by the drop', (s) => s.village.gold === gold3 && stashIds(s).includes('fxring3'));

  t.step('the board and the listing flow on a phone');
  const keep = await t.state();
  await t.setDevice('iphone-landscape');
  // turning on touch emulation may reload the page: bring the same game back
  if (!(await t.exists('shop-panel'))) {
    await t.goto('/?fresh=1&seed=4');
    await t.loadState(keep);
    await t.navigate('shop', { building: 'market' });
    await t.waitForScreen('shop');
    await t.tap('shop-tab-flea');
  }
  await t.waitForTestId('shop-flea');
  await t.screenshot('phone-flea-board');
  await t.tap('shop-flea-list');
  await t.waitForTestId('shop-flea-pick');
  await t.tap('shop-flea-pick-fxband');
  await t.waitForTestId('shop-flea-modal');
  await t.tap('shop-flea-preset-150');
  await t.screenshot('phone-flea-modal');
  await t.tap('shop-flea-cancel');
}
