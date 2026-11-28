// Shops (sim/village): buy by click and by dragging an offer into a bag, sell by dragging onto the counter (price
// preview), buy back, unaffordable offers in red, a chapel service. Gold and units are checked after each step.
import { unitTotals, where } from './inventory-lib/fixture.mjs';
import { dragItem } from './inventory-lib/mouse.mjs';

export const description = 'shop: buy (click, drag) / sell (drag to counter) / buy back / poor prices / chapel service';
export const timeoutMs = 60000;

export async function run(t) {
  t.step('new hunter, the Pale Market');
  await t.goto('/?fresh=1&seed=3');
  await t.newGame({ seed: 3, origin: 'hunter', name: 'Mara' });
  await t.navigate('shop', { building: 'market' });
  await t.waitForScreen('shop');
  if (!(await t.eval(() => window.__ds.simReady()))) {
    // sim/run.newGame is still the contract stub in this checkout (sim-world not merged): nothing to trade with
    t.assert(await t.exists('shop-closed'), 'with the village stubbed the counter must say it is closed');
    t.log('sim not ready (sim/run + sim/village are contract stubs here): skipping the trade steps');
    await t.screenshot('shop-closed');
    return;
  }
  t.assert(!(await t.exists('shop-closed')), 'the sim is ready but the shop says closed');

  // place what the trade steps need explicitly (stow order is sim-items' business, not this scenario's)
  const setup = await t.state();
  const pockets = setup.hero.inventory.pockets;
  pockets.items = pockets.items.filter((p) => p.x < 2);
  const plain = { ilvl: 1, rarity: 'common', affixes: [], rotated: false };
  pockets.items.push({ x: 2, y: 0, item: { ...plain, id: 'fxration', baseId: 'ration', stack: 1 } });
  pockets.items.push({ x: 3, y: 0, item: { ...plain, id: 'fxbandage', baseId: 'bandage', stack: 3 } });
  await t.loadState(setup);
  await t.navigate('shop', { building: 'market' });
  await t.waitForTestId('inv-item-fxration');
  await t.waitForTestId('shop-list');
  await t.screenshot('market');

  t.step('a long list says how many rows hide below and scrolls on a click');
  await t.waitForTestId('shop-more');
  const top0 = await t.eval(() => document.querySelector('[data-testid="shop-list"]').scrollTop);
  await t.click('shop-more');
  await t.sleep(80);
  const top1 = await t.eval(() => document.querySelector('[data-testid="shop-list"]').scrollTop);
  t.assert(top1 > top0, 'the "more below" cue scrolls the list');

  t.step('an owned item says what this shop pays for it');
  const s00 = await t.state();
  const own = s00.hero.inventory.pockets.items[0]?.item ?? s00.hero.inventory.equipment.belt.contents.items[0].item;
  await t.hover(`inv-item-${own.id}`);
  await t.waitForTestId('item-tooltip-sells');
  t.assert(/Sells here for \d+ gold|will not buy/.test(await t.text('item-tooltip-sells')), 'sell line in the tooltip');

  const s0 = await t.state();
  const offers = s0.village.shops.market.offers;
  const ration = offers.find((o) => o.item.baseId === 'ration');
  const torch = offers.find((o) => o.item.baseId === 'torch_bundle') ?? offers.find((o) => o.item.baseId === 'torch');
  t.assert(ration && torch, 'the market should stock rations and torches');

  t.step('buy a ration by click');
  const gold0 = s0.village.gold;
  const rations0 = unitTotals(s0).ration ?? 0;
  await t.click(`shop-buy-${ration.item.id}`);
  await t.waitFor((s) => (unitTotals(s).ration ?? 0) === rations0 + 1 && s.village.gold < gold0, { label: 'one more ration, less gold' });

  t.step('drag a torch offer into the satchel');
  const s1 = await t.state();
  const gold1 = s1.village.gold;
  await dragItem(t, `shop-item-${torch.item.id}`, 'backpack-cell-3-0', { holdShot: 'drag-buy' });
  await t.waitFor((s) => s.village.gold < gold1 && s.hero.inventory.equipment.backpack.contents.items.some((p) => p.item.baseId === torch.item.baseId && p.x === 3 && p.y === 0), { label: 'torch bought into the satchel at 3,0' });

  t.step('sell the pocket ration by dragging it onto the counter; the layout does not move');
  const sellBox = async () => t.eval(() => JSON.stringify(document.querySelector('[data-testid="shop-sell"]').getBoundingClientRect()));
  const boxBefore = await sellBox();
  const s2 = await t.state();
  const pocket = s2.hero.inventory.pockets.items.find((p) => p.item.id === 'fxration');
  t.assert(pocket, 'the placed ration is in a pocket');
  const gold2 = s2.village.gold;
  await dragItem(t, `inv-item-${pocket.item.id}`, 'shop-sell', { holdShot: 'sell-preview' });
  await t.waitFor((s) => s.village.gold > gold2 && where(s, pocket.item.id) === null && s.village.shops.market.buyback.length > 0, { label: 'sold, gold up, in buyback' });
  t.assert((await sellBox()) === boxBefore, 'the sell counter moved after the first sale (buyback tab)');

  t.step('shift-drag a stack onto the counter: choose how many to sell');
  const s2b = await t.state();
  const vials = s2b.hero.inventory.pockets.items.find((p) => p.item.id === 'fxbandage');
  t.assert(vials && vials.item.stack === 3, 'the placed bandage stack');
  const goldB = s2b.village.gold;
  await dragItem(t, `inv-item-${vials.item.id}`, 'shop-sell', { shift: true, fromAt: [0.5, 0.5] });
  await t.waitForTestId('inv-split');
  await t.type('inv-split-amount', '1');
  await t.click('inv-split-confirm');
  await t.waitFor((s) => where(s, vials.item.id)?.item.stack === vials.item.stack - 1 && s.village.gold > goldB, { label: 'one unit sold' });

  t.step('sell straight from the Vault side');
  const s2c = await t.state();
  s2c.village.stash.items.push({ x: 0, y: 0, item: { ...JSON.parse(JSON.stringify(pocket.item)), id: 'vaultgem', baseId: 'ruby', stack: 1 } });
  await t.loadState(s2c);
  await t.navigate('shop', { building: 'market' });
  await t.click('shop-side-vault');
  await t.waitForTestId('inv-item-vaultgem');
  const goldC = s2c.village.gold;
  await dragItem(t, 'inv-item-vaultgem', 'shop-sell');
  await t.waitFor((s) => where(s, 'vaultgem') === null && s.village.gold > goldC, { label: 'ruby sold from the stash' });
  await t.screenshot('vault-side');
  await t.click('shop-side-hero');

  t.step('buy it back');
  await t.click('shop-tab-buyback');
  const s3 = await t.state();
  const back = s3.village.shops.market.buyback.at(-1);
  await t.screenshot('buyback');
  await t.click(`shop-rebuy-${back.item.id}`);
  await t.waitFor((s) => s.village.shops.market.buyback.every((o) => o.item.id !== back.item.id || o.stock < back.stock), { label: 'bought back' });

  t.step('a poor hero sees red prices and disabled Buy buttons');
  const poor = await t.state();
  poor.village.gold = 2;
  poor.hero.mind.stress = 80;
  await t.loadState(poor);
  await t.navigate('shop', { building: 'market' });
  await t.waitForTestId('shop-list');
  const dear = poor.village.shops.market.offers.find((o) => o.price > 2);
  const disabled = await t.eval((id) => document.querySelector(`[data-testid="shop-buy-${id}"]`)?.disabled ?? null, dear.item.id);
  t.assert(disabled === true, 'an unaffordable offer must have a disabled Buy button');
  await t.screenshot('poor');

  t.step('chapel: pay for the vigil, stress goes to 0');
  const rich = await t.state();
  rich.village.gold = 500;
  await t.loadState(rich);
  await t.navigate('shop', { building: 'chapel' });
  await t.waitForTestId('shop-service-row-0');
  await t.screenshot('chapel');
  await t.click('shop-service-0');
  await t.waitFor((s) => s.hero.mind.stress === 0 && s.village.gold < 500, { label: 'stress relieved and paid' });

  t.step('a healthy hero at the Surgeon: nothing to treat reads as such');
  await t.navigate('shop', { building: 'surgeon' });
  await t.waitForTestId('shop-panel');
  if (await t.exists('shop-service-row-0')) {
    const off = await t.eval(() => document.querySelector('[data-testid="shop-service-0"]')?.disabled ?? false);
    if (off) t.assert(/Nothing to mend/.test(await t.text('shop-service-row-0')), 'a disabled service with nothing to treat says "Nothing to mend"');
  }
}
