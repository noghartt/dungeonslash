// Stash grid: move, rotate (R while dragging and R over an item), stack merge, shift-drag split with the amount
// picker, a refused drop leaves the state byte-identical, quick-move to the hero, search highlight.
import { buildState, unitTotals, where } from './inventory-lib/fixture.mjs';
import { doubleClick, dragItem, pointIn, rightClick } from './inventory-lib/mouse.mjs';

export const description = 'stash: move / rotate / stack / split / refused drop / quick-move / search (real sim/inventory)';
export const timeoutMs = 60000;

export async function run(t) {
  t.step('build a seeded village with a stocked stash');
  const { state, ids } = await buildState({
    items: [
      { key: 'ruby', baseId: 'ruby', x: 0, y: 0 },
      { key: 'candelabra', baseId: 'candelabra', x: 2, y: 0 },
      { key: 'bandA', baseId: 'bandage', x: 0, y: 3, count: 2 },
      { key: 'bandB', baseId: 'bandage', x: 1, y: 3, count: 2 },
      { key: 'rations', baseId: 'ration', x: 0, y: 5, count: 3 },
      { key: 'painting', baseId: 'oil_painting', x: 5, y: 0 },
      { key: 'chalice', baseId: 'silver_chalice', x: 9, y: 0 },
      { key: 'sword', baseId: 'longsword', x: 8, y: 4, rarity: 'rare' },
      { key: 'ring', baseId: 'silver_ring', x: 4, y: 6, rarity: 'magic' },
      { key: 'idol', baseId: 'cursed_idol', x: 6, y: 6, rarity: 'common' },
    ],
  });

  await t.goto('/?fresh=1&seed=1');
  await t.loadState(state);
  await t.navigate('stash');
  await t.waitForScreen('stash');
  await t.waitForTestId(`inv-item-${ids.ruby}`);
  await t.screenshot('stash');

  t.step('move the ruby to another cell');
  await dragItem(t, `inv-item-${ids.ruby}`, 'stash-cell-6-3');
  await t.waitFor((s) => where(s, ids.ruby)?.x === 6 && where(s, ids.ruby)?.y === 3, { label: 'ruby at 6,3' });

  t.step('rotate the candelabra while dragging it (R)');
  // grabbed by its top-left cell, which the clockwise turn carries to the top-RIGHT of the 3×2 footprint
  await dragItem(t, `inv-item-${ids.candelabra}`, 'stash-cell-2-8', { fromAt: [0.2, 0.1], rotate: true, holdShot: 'drag-rotated' });
  await t.waitFor((s) => {
    const w = where(s, ids.candelabra);
    return w?.grid === 'stash' && w.x === 0 && w.y === 8 && w.item.rotated === true;
  }, { label: 'candelabra rotated at 0,8' });

  t.step('rotate in place with R over the item');
  await t.hover(`inv-item-${ids.candelabra}`);
  await t.press('r');
  await t.waitFor((s) => where(s, ids.candelabra)?.item.rotated === false, { label: 'candelabra unrotated' });

  t.step('drop a bandage stack on another: they merge');
  await dragItem(t, `inv-item-${ids.bandA}`, `inv-item-${ids.bandB}`);
  await t.waitFor((s) => where(s, ids.bandA) === null && where(s, ids.bandB)?.item.stack === 4, { label: 'bandages merged into 4' });

  t.step('shift-drag the rations: the amount picker splits 1 off');
  await dragItem(t, `inv-item-${ids.rations}`, 'stash-cell-3-9', { shift: true });
  await t.waitForTestId('inv-split');
  await t.type('inv-split-amount', '1');
  await t.screenshot('split-picker');
  await t.click('inv-split-confirm');
  await t.waitFor((s) => where(s, ids.rations)?.item.stack === 2 && s.village.stash.items.some((p) => p.item.baseId === 'ration' && p.item.stack === 1 && p.x === 3 && p.y === 9), { label: 'ration 2 + 1' });

  t.step('Split… from the menu carries the chosen units; a non-grid target refuses them and changes nothing');
  await rightClick(t, `inv-item-${ids.bandB}`);
  await t.click('inv-menu-split');
  await t.waitForTestId('inv-split');
  await t.type('inv-split-amount', '1');
  await t.click('inv-split-confirm');
  await t.waitForTestId('inv-ghost');
  const beforeSplit = JSON.stringify(await t.state());
  const slot = await pointIn(t, 'scroll-slot-0');
  await t.page.mouse.move(slot.x, slot.y, { steps: 6 });
  await t.sleep(60);
  await t.page.mouse.click(slot.x, slot.y);
  await t.waitForTestId('inv-note');
  t.assert(JSON.stringify(await t.state()) === beforeSplit, 'a split dropped on a scroll slot changed the state');
  // carry again and drop into the stash: exactly one unit moves
  await rightClick(t, `inv-item-${ids.bandB}`);
  await t.click('inv-menu-split');
  await t.type('inv-split-amount', '1');
  await t.click('inv-split-confirm');
  const cell = await pointIn(t, 'stash-cell-8-8');
  await t.page.mouse.move(cell.x, cell.y, { steps: 6 });
  await t.sleep(60);
  await t.page.mouse.click(cell.x, cell.y);
  await t.waitFor((s) => where(s, ids.bandB)?.item.stack === 3 && s.village.stash.items.some((p) => p.item.baseId === 'bandage' && p.item.stack === 1 && p.x === 8 && p.y === 8), { label: 'bandage 3 + 1 at 8,8' });

  t.step('a refused drop changes nothing');
  const before = JSON.stringify((await t.state()).village);
  // the painting (3×2) onto the chalice column: overlaps / out of bounds
  await dragItem(t, `inv-item-${ids.painting}`, 'stash-cell-9-1', { fromAt: [0.15, 0.2], holdShot: 'refused-hint' });
  await t.waitForTestId('inv-note');
  const after = JSON.stringify((await t.state()).village);
  t.assert(before === after, 'the stash changed after a refused drop');
  await t.screenshot('refused-note');

  t.step('double click quick-moves a stash item onto the hero');
  const totals = unitTotals(await t.state());
  await doubleClick(t, `inv-item-${ids.ring}`);
  await t.waitFor((s) => {
    const w = where(s, ids.ring);
    return w && w.grid !== 'stash';
  }, { label: 'ring left the stash' });
  await t.assertState('no item was created or lost', (s) => JSON.stringify(unitTotals(s)) === JSON.stringify(totals));

  t.step('search highlights matches and dims the rest');
  await t.type('stash-search', 'sword');
  await t.waitFor(async () => (await t.eval((id) => document.querySelector(`[data-testid="inv-item-${id}"]`)?.className ?? '', ids.sword)).includes('inv-item--mark'), { label: 'sword highlighted' });
  const chaliceClass = await t.eval((id) => document.querySelector(`[data-testid="inv-item-${id}"]`)?.className ?? '', ids.chalice);
  t.assert(chaliceClass.includes('inv-item--dim'), 'non-matching chalice is not dimmed');
  await t.screenshot('search');

  t.step('tooltip of a rare item');
  await t.type('stash-search', '');
  await t.hover(`inv-item-${ids.sword}`);
  await t.waitForTestId('item-tooltip');
  await t.screenshot('tooltip-rare');
}
