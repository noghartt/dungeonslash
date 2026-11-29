// The Pale Market on a phone, fingers only: holding an offer INSPECTS it (never buys), holding the Buy button shows
// its hint and buys nothing (a hold never acts, however long), a tap on Buy buys; a 3-row item grabbed by its top
// row and carried to the sell counter at the bottom edge sells (the lift shrinks toward the bottom, so the counter
// is reachable), a cancelled touch puts a carried item back. The mouse and the keyboard are fenced off.
import { unitTotals, where } from './inventory-lib/fixture.mjs';
import { longPress, phone, point, tap, tooltipBox, touch, touchDrag } from './touch-lib/touch.mjs';

export const description = 'touch: shop — hold inspects an offer, hold on Buy never buys, tap buys, bottom-edge sale, touchCancel puts back';
export const timeoutMs = 60000;

export async function run(t) {
  t.step('a hunter with a ration, bandages and a long tool in the pockets / bags, the Pale Market');
  await phone(t);
  await t.goto('/?fresh=1&seed=3');
  await t.newGame({ seed: 3, origin: 'hunter', name: 'Mara' });
  const setup = await t.state();
  setup.village.gold = 500;
  const pockets = setup.hero.inventory.pockets;
  pockets.items = pockets.items.filter((p) => p.x < 2);
  const plain = { ilvl: 1, rarity: 'common', affixes: [], rotated: false };
  pockets.items.push({ x: 2, y: 0, item: { ...plain, id: 'fxration', baseId: 'ration', stack: 1 } });
  pockets.items.push({ x: 3, y: 0, item: { ...plain, id: 'fxbandage', baseId: 'bandage', stack: 3 } });
  // a 2×3 candelabra alone in the backpack: three rows to lift
  const pack = setup.hero.inventory.equipment.backpack?.contents;
  t.assert(pack && pack.h >= 3 && pack.w >= 2, 'the hunter carries a backpack three rows deep');
  pack.items = [{ x: 0, y: 0, item: { ...plain, id: 'fxcandelabra', baseId: 'candelabra', stack: 1 } }];
  await t.loadState(setup);
  await t.navigate('shop', { building: 'market' });
  await t.waitForScreen('shop');
  await t.waitForTestId('inv-item-fxration');
  const s0 = await t.state();
  const offer = s0.village.shops.market.offers.find((o) => o.item.baseId === 'ration');
  t.assert(offer, 'the market stocks rations');
  const stockOf = (s) => s.village.shops.market.offers.find((o) => o.item.id === offer.item.id)?.stock;

  t.step('holding an affordable offer inspects it: gold and stock stay');
  await longPress(t, `shop-item-${offer.item.id}`, { ms: 900 });
  const tip = await tooltipBox(t);
  t.assert(tip.shown && tip.touch, 'the hold shows the offer tooltip');
  await t.screenshot('offer-held');
  let s1 = await t.state();
  t.assert(s1.village.gold === s0.village.gold && stockOf(s1) === stockOf(s0), 'holding an offer bought nothing');
  await tap(t, 'shop-list', { at: [0.5, 0.02] });

  t.step('holding the Buy button (1.4 s) shows its hint and buys nothing; a tap buys');
  await longPress(t, `shop-buy-${offer.item.id}`, { ms: 1400 });
  t.assert((await tooltipBox(t)).shown, 'the Buy button hint shows on a hold');
  s1 = await t.state();
  t.assert(s1.village.gold === s0.village.gold && stockOf(s1) === stockOf(s0), 'the release of a long hold did not buy');
  await tap(t, `shop-buy-${offer.item.id}`);
  await t.waitFor((s) => s.village.gold < s0.village.gold, { label: 'a tap on Buy buys' });
  t.assert(!(await tooltipBox(t)).shown, 'the tap took the hint down');

  t.step('a cancelled touch (the browser took the gesture) puts a carried item back');
  const before = JSON.stringify(where(await t.state(), 'fxbandage'));
  const a = await point(t, 'inv-item-fxbandage');
  await touch(t, 'touchStart', [a]);
  await t.sleep(40);
  for (let i = 1; i <= 6; i++) {
    await touch(t, 'touchMove', [{ x: a.x - i * 8, y: a.y - i * 6 }]);
    await t.sleep(16);
  }
  await t.waitForTestId('inv-ghost');
  await touch(t, 'touchCancel', []);
  await t.sleep(100);
  t.assert(!(await t.exists('inv-ghost')), 'the carry ended');
  t.assert(JSON.stringify(where(await t.state(), 'fxbandage')) === before, 'nothing moved');

  t.step('a tall item grabbed by its top row reaches the sell counter at the bottom edge');
  const s2 = await t.state();
  const tall = where(s2, 'fxcandelabra')?.item;
  t.assert(tall, 'the candelabra is in the backpack');
  const counter = await t.box('shop-sell', { block: 'nearest' });
  const scale = await t.eval(() => document.querySelector('.ds-stage__ui').getBoundingClientRect().width / 640);
  const stageBottom = await t.eval(() => document.querySelector('.ds-stage__ui').getBoundingClientRect().bottom);
  t.log(`counter ${Math.round(counter.y)}–${Math.round(counter.y + counter.height)} (stage bottom ${Math.round(stageBottom)}, scale ${scale.toFixed(2)})`);
  const gold0 = s2.village.gold;
  const totals0 = unitTotals(s2);
  // the finger goes as low as the counter reaches; the aim follows it down to the edge
  const finger = { x: counter.x + counter.width / 2, y: Math.min(stageBottom - 2, counter.y + counter.height - 2) };
  let aimed = null;
  await touchDrag(t, `inv-item-${tall.id}`, finger, {
    at: [0.5, 0.1], // its top row: the full lift would be 12 + 3 rows − ½ = 72 view px
    during: async () => {
      aimed = await t.eval(() => document.querySelector('[data-testid="shop-sell"]')?.className ?? '');
      await t.screenshot('sell-at-the-bottom-edge');
    },
  });
  t.assert(/shop-sell--ok|shop-sell--bad/.test(aimed ?? ''), `the item was aimed at the counter (${aimed})`);
  if (await t.exists('shop-confirm-sale')) await tap(t, 'shop-confirm-sale-yes');
  await t.waitFor((s) => where(s, tall.id) === null && s.village.gold > gold0, { label: 'sold at the counter' });
  const totals1 = unitTotals(await t.state());
  t.assert((totals1[tall.baseId] ?? 0) === (totals0[tall.baseId] ?? 0) - 1, 'exactly that item left the hunter');
}
