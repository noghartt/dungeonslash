// Paper doll and containers: equip by drag (swap back to where the new item came from), a two-hander blocks the
// off hand, refused equips (two_handed, requirements) change nothing, unequip from the context menu, a nested
// container opens in a window and is a drop target (filter refusal), drag out of it, prepare a scroll.
import { buildState, where } from './inventory-lib/fixture.mjs';
import { dragItem, rightClick } from './inventory-lib/mouse.mjs';

export const description = 'paper doll: equip / swap / two-hander block / refusals / unequip; container window; prepare a scroll';
export const timeoutMs = 60000;

export async function run(t) {
  t.step('templar in the Vault with a few heavy things');
  const { state, ids } = await buildState({
    items: [
      { key: 'bastard', baseId: 'bastard_sword', x: 0, y: 0 },
      { key: 'zwei', baseId: 'zweihander', x: 2, y: 0 },
      { key: 'case', baseId: 'scroll_case', x: 5, y: 0 },
      { key: 'scroll', baseId: 'scroll_ember_volley', x: 1, y: 7 },
      { key: 'box', baseId: 'apothecary_box', x: 5, y: 3 },
      { key: 'relic', baseId: 'stiletto', x: 9, y: 0, rarity: 'relic', ilvl: 3 },
      { key: 'cursed', baseId: 'silver_ring', x: 8, y: 3, rarity: 'cursed', ilvl: 3 },
    ],
  });
  const longsword = ids['equip:mainHand'];
  const shield = ids['equip:offHand'];
  const helmet = ids['equip:head'];

  await t.goto('/?fresh=1&seed=1');
  await t.loadState(state);
  await t.navigate('stash');
  await t.waitForScreen('stash');
  await t.waitForTestId(`inv-item-${ids.bastard}`);

  t.step('drag the bastard sword onto the main hand');
  await dragItem(t, `inv-item-${ids.bastard}`, 'equip-slot-mainHand', { holdShot: 'drag-to-main-hand' });
  await t.waitFor((s) => s.hero.inventory.equipment.mainHand?.id === ids.bastard, { label: 'bastard sword in the main hand' });
  await t.assertState('the two-hander pushed the shield off and the longsword went where the sword came from', (s) => {
    const eq = s.hero.inventory.equipment;
    const ls = where(s, longsword);
    return eq.offHand === null && where(s, shield) !== null && ls?.grid === 'stash' && ls.x === 0 && ls.y === 0;
  });
  const offState = await t.eval(() => document.querySelector('[data-testid="equip-slot-offHand"]')?.getAttribute('data-state'));
  t.assert(offState === 'blocked', `off hand should show blocked, got ${offState}`);
  await t.screenshot('two-hander-blocks-off-hand');

  t.step('the shield cannot go into the blocked off hand');
  const before = JSON.stringify(await t.state());
  await dragItem(t, `inv-item-${shield}`, 'equip-slot-offHand', { holdShot: 'off-hand-refused' });
  await t.waitForTestId('inv-note');
  t.assert(JSON.stringify(await t.state()) === before, 'state changed after a refused off-hand equip');

  t.step('the Zweihander needs STR 17');
  await dragItem(t, `inv-item-${ids.zwei}`, 'equip-slot-mainHand', { fromAt: [0.5, 0.1] });
  await t.waitForTestId('inv-note');
  t.assert(JSON.stringify(await t.state()) === before, 'state changed after a refused (requirements) equip');
  const note = await t.text('inv-note');
  t.assert(/Requirements/i.test(note), `refusal should name the requirements, got "${note}"`);

  t.step('unequip the helmet from the context menu');
  await rightClick(t, `inv-item-${helmet}`);
  await t.waitForTestId('inv-menu');
  await t.screenshot('context-menu');
  await t.click('inv-menu-unequip');
  await t.waitFor((s) => s.hero.inventory.equipment.head === null && where(s, helmet) !== null, { label: 'helmet off and kept' });

  t.step('equip the longsword again from its menu: the bastard sword goes back');
  await rightClick(t, `inv-item-${longsword}`);
  await t.click('inv-menu-equip');
  await t.waitFor((s) => s.hero.inventory.equipment.mainHand?.id === longsword && where(s, ids.bastard) !== null, { label: 'longsword back in hand' });

  t.step('open the scroll case and put a scroll in it');
  await rightClick(t, `inv-item-${ids.case}`);
  await t.click('inv-menu-open');
  await t.waitForTestId(`container-${ids.case}`);
  await dragItem(t, `inv-item-${ids.scroll}`, `container-${ids.case}-slot-0`, { fromAt: [0.5, 0.2] });
  await t.waitFor((s) => where(s, ids.scroll)?.grid === `item:${ids.case}`, { label: 'scroll inside the case' });
  await t.screenshot('container-window');

  t.step('the case refuses an apothecary box (filter): nothing changes');
  const before2 = JSON.stringify(await t.state());
  await dragItem(t, `inv-item-${ids.box}`, `container-${ids.case}-slot-1`, { fromAt: [0.2, 0.2] });
  await t.waitForTestId('inv-note');
  t.assert(JSON.stringify(await t.state()) === before2, 'state changed after a refused container drop');

  t.step('drag the scroll out of the window into the stash, then prepare it');
  await dragItem(t, `inv-item-${ids.scroll}`, 'stash-cell-0-8');
  await t.waitFor((s) => where(s, ids.scroll)?.grid === 'stash', { label: 'scroll back in the stash' });
  await dragItem(t, `inv-item-${ids.scroll}`, 'scroll-slot-0', { fromAt: [0.5, 0.2] });
  await t.waitFor((s) => s.hero.inventory.scrolls[0]?.id === ids.scroll, { label: 'scroll prepared in slot 0' });

  t.step('Esc closes the container window, not the screen');
  await t.press('Escape');
  await t.waitFor(async () => !(await t.exists(`container-${ids.case}`)), { label: 'container window closed' });
  t.assert((await t.screen()) === 'stash', 'Esc left the stash screen');

  t.step('a container window does not outlive the screen');
  await rightClick(t, `inv-item-${ids.case}`);
  await t.click('inv-menu-open');
  await t.waitForTestId(`container-${ids.case}`);
  await t.click('stash-back');
  await t.waitForScreen('village');
  await t.waitFor(async () => !(await t.exists(`container-${ids.case}`)) && !(await t.exists('inv-layer')), { label: 'no window, no layer on the village' });
  await t.navigate('stash');
  await t.waitForScreen('stash');
  await t.waitForTestId(`inv-item-${ids.case}`);
  // the layer mounts from an effect (after paint): wait for it, then make sure there is only one
  await t.waitFor(async () => (await t.eval(() => document.querySelectorAll('[data-testid="inv-layer"]').length)) >= 1, { label: 'layer back' });
  await t.sleep(100);
  const layers = await t.eval(() => document.querySelectorAll('[data-testid="inv-layer"]').length);
  t.assert(layers === 1, `exactly one inventory layer after reopening the stash, got ${layers}`);
  t.assert(!(await t.exists(`container-${ids.case}`)), 'a stale container window came back');

  t.step('relic and cursed tooltips, Shift compares');
  await t.hover(`inv-item-${ids.relic}`);
  await t.waitForTestId('item-tooltip');
  await t.page.keyboard.down('Shift');
  await t.sleep(80);
  await t.screenshot('tooltip-compare');
  await t.page.keyboard.up('Shift');
  await t.hover(`inv-item-${ids.cursed}`);
  await t.sleep(60);
  await t.screenshot('tooltip-cursed');
}
