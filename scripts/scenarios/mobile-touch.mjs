// A phone, fingers only (ADR 0027 "Touch input"): title → new hunter → Gravenhold by taps, a building picked then
// entered, an item's tooltip by a tap (placed off the finger, dismissed by a tap elsewhere / on it again), its menu by a
// long press, a touch-drag from the stash into the backpack turned with the on-screen Rotate (a second finger), the
// character sheet and the equipment through on-screen buttons. The mouse and the keyboard are fenced off
// (touch-lib/touch.mjs), except for typing the name. More: mobile-touch-tree, mobile-touch-run.
import { buildState, unitTotals, where } from './inventory-lib/fixture.mjs';
import { covers, longPress, phone, point, secondFingerTap, tap, tooltipBox, touchDrag, typeInto } from './touch-lib/touch.mjs';

export const description = 'touch: title → village by taps, building pick, item tip / long-press menu / touch-drag + rotate button, sheets by buttons';
export const timeoutMs = 60000;

export async function run(t) {
  t.step('a landscape phone');
  await phone(t);
  await t.goto('/?fresh=1&seed=1');
  await t.waitForScreen('title');
  t.assert(await t.eval(() => matchMedia('(pointer: coarse)').matches), 'the page sees a coarse pointer');

  t.step('title → new hunter → Gravenhold, by taps');
  await tap(t, 'title-new-game');
  await t.waitForTestId('newgame');
  await typeInto(t, 'newgame-name', 'Aldric');
  await tap(t, 'newgame-origin-gravedigger');
  await t.screenshot('new-hunter');
  await tap(t, 'newgame-begin');
  await t.waitForScreen('village');
  await t.assertState('the hunter is named and a gravedigger', (s) => s.hero?.name === 'Aldric' && s.hero.origin === 'gravedigger');
  t.assert((await t.eval(() => document.documentElement.dataset.input)) === 'touch', 'the page knows the last pointer was a finger');

  t.step('a stocked Vault (fixture), entered by picking the building and tapping again');
  const { state, ids } = await buildState({
    items: [
      { key: 'candelabra', baseId: 'candelabra', x: 0, y: 0 },
      { key: 'sword', baseId: 'longsword', x: 4, y: 0, rarity: 'rare' },
      { key: 'rations', baseId: 'ration', x: 0, y: 4, count: 3 },
    ],
  });
  await t.loadState(state);
  await t.waitForScreen('village');
  // the hotspot buttons are clipped to the building's silhouette: aim at the door
  const door = await t.eval(() => {
    const el = document.querySelector('[data-testid="village-hotspot-vault"]');
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height * 0.8 };
  });
  await tap(t, door);
  await t.waitForTestId('village-plate');
  t.assert((await t.eval(() => document.querySelector('[data-testid="village-plate"]')?.dataset.building)) === 'vault', 'the first tap picks the Vault');
  t.assert(await t.exists('village-plate-enter'), 'the nameplate offers the way in');
  t.assert((await t.screen()) === 'village', 'the first tap does not enter');
  await t.screenshot('village-picked');
  await tap(t, door);
  await t.waitForScreen('stash');
  await t.waitForTestId(`inv-item-${ids.sword}`);

  t.step('a tap shows the item tooltip, off the finger; a tap elsewhere hides it; a tap on it again hides it');
  const swordTile = `inv-item-${ids.sword}`;
  const fingerAt = await tap(t, swordTile);
  await t.waitForTestId('item-tooltip');
  let tip = await tooltipBox(t);
  t.assert(tip.shown && tip.touch, 'a touch tooltip shows');
  t.assert(!covers(tip.rect, fingerAt, 6), `the tooltip is not under the finger: ${JSON.stringify(tip.rect)} vs ${JSON.stringify(fingerAt)}`);
  const vp = t.page.viewport();
  t.assert(tip.rect.left >= 0 && tip.rect.top >= 0 && tip.rect.right <= vp.width && tip.rect.bottom <= vp.height, 'the tooltip stays on the screen');
  await t.screenshot('tooltip-by-tap');
  await tap(t, 'stash-cell-9-9');
  t.assert(!(await tooltipBox(t)).shown, 'a tap elsewhere hides it');
  await tap(t, swordTile);
  t.assert((await tooltipBox(t)).shown, 'shown again');
  await tap(t, swordTile);
  t.assert(!(await tooltipBox(t)).shown, 'a second tap on the same item hides it');

  t.step('a long press opens the item menu (finger-sized, beside the finger); a tap outside closes it');
  const pressAt = await longPress(t, `inv-item-${ids.rations}`);
  await t.waitForTestId('inv-menu');
  const menu = await t.eval(() => {
    const m = document.querySelector('[data-testid="inv-menu"]');
    const e = document.querySelector('[data-testid="inv-menu-split"]');
    const r = m.getBoundingClientRect();
    return { touch: m.dataset.touch, rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, entryH: e?.getBoundingClientRect().height ?? 0, scale: document.querySelector('.ds-stage__ui').getBoundingClientRect().width / 640 };
  });
  t.assert(menu.touch === 'true', 'the menu knows it was opened by a finger');
  t.assert(menu.entryH / menu.scale >= 20, `menu entries are finger-sized (${menu.entryH / menu.scale} view px)`);
  t.assert(!covers(menu.rect, pressAt, 4), 'the menu is not under the finger');
  t.assert(!(await t.exists('item-tooltip')), 'the long press did not leave a tooltip');
  await t.screenshot('long-press-menu');
  await tap(t, 'stash-cell-9-9');
  t.assert(!(await t.exists('inv-menu')), 'a tap outside closes the menu');

  t.step('Take from the menu is the double click: the rations go onto the hunter');
  const sBefore = await t.state();
  const rationsBefore = unitTotals(sBefore).ration ?? 0;
  await longPress(t, `inv-item-${ids.rations}`);
  await t.waitForTestId('inv-menu-quick');
  await tap(t, 'inv-menu-quick');
  // on the hunter: in no stash cell any more, and every unit still owned (they may merge with the kit's rations)
  await t.waitFor((s) => !s.village.stash.items.some((p) => p.item.baseId === 'ration'), { label: 'no ration left in the stash' });
  t.assert((unitTotals(await t.state()).ration ?? 0) === rationsBefore, 'all the rations are still owned: they moved onto the hunter');

  t.step('touch-drag the candelabra into the backpack, turned with the on-screen Rotate (a second finger)');
  const before = where(await t.state(), ids.candelabra);
  t.assert(before?.grid === 'stash' && before.item.rotated === false, 'the candelabra lies unturned in the stash');
  // the item is aimed, not the fingertip: grabbed by its top-left cell, turned (3×2, grab cell now its top-right),
  // it is drawn 12 view px above the finger: its grab cell's centre sits 12 + 2 rows − ½ cell = 48 view px higher.
  // Aim that cell at backpack (2,1) so the candelabra lands at (0,1)–(2,2).
  const scale = await t.eval(() => document.querySelector('.ds-stage__ui').getBoundingClientRect().width / 640);
  const aimCell = await point(t, 'backpack-cell-2-1');
  const fingerTarget = { x: aimCell.x, y: aimCell.y + 48 * scale };
  let ghostAbove = false;
  await touchDrag(t, `inv-item-${ids.candelabra}`, fingerTarget, {
    at: [0.2, 0.15],
    beforeMove: async () => {
      await t.waitForTestId('inv-touchbar');
    },
    during: async (fingerPoint) => {
      await secondFingerTap(t, fingerPoint, 'inv-touch-rotate');
      t.assert((await t.eval(() => document.querySelector('[data-testid="inv-touch-rotate"]')?.className ?? '')).includes('ds-btn--selected'), 'the Rotate button shows the turn');
      const g = await t.eval(() => {
        const r = document.querySelector('[data-testid="inv-ghost"]').getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      });
      ghostAbove = g.bottom < fingerPoint.y - 4;
      await t.screenshot('drag-ghost-above-finger');
    },
  });
  t.assert(ghostAbove, 'the carried item is drawn above the finger');
  await t.waitFor((s) => {
    const w = where(s, ids.candelabra);
    return w && w.grid !== 'stash' && w.grid !== 'pockets' && w.x === 0 && w.y === 1 && w.item.rotated === true;
  }, { label: 'candelabra turned and in the backpack at 0,1 (where the item was aimed, above the finger)' });
  t.assert(!(await t.exists('inv-touchbar')), 'the touch bar goes with the drag');

  t.step('a drag dropped on nothing puts the item back (Put back button too)');
  const swordBefore = JSON.stringify(where(await t.state(), ids.sword));
  await touchDrag(t, swordTile, 'stash-back', { toAt: [0.5, 0.5] });
  t.assert(JSON.stringify(where(await t.state(), ids.sword)) === swordBefore, 'dropped outside: nothing moved');
  await touchDrag(t, swordTile, 'stash-cell-9-6', {
    during: async (p) => secondFingerTap(t, p, 'inv-touch-cancel'),
  });
  t.assert(JSON.stringify(where(await t.state(), ids.sword)) === swordBefore, 'put back: nothing moved');

  t.step('back to the village and the character sheet by buttons; the Equipment tab by its tab');
  await tap(t, 'stash-back');
  await t.waitForScreen('village');
  await tap(t, 'nav-character');
  await t.waitForScreen('character');
  const tab = await t.eval(() => [...document.querySelectorAll('[data-testid^="character-tab-"]')].map((e) => e.dataset.testid));
  t.assert(tab.includes('character-tab-equipment'), `the sheet has an Equipment tab (${tab.join(', ')})`);
  await tap(t, 'character-tab-equipment');
  await t.waitForTestId('eq-doll');
  await tap(t, 'eq-slot-mainHand');
  tip = await tooltipBox(t);
  t.assert(tip.shown && tip.touch, 'a tap on a doll slot shows its tooltip');
  await t.screenshot('equipment-by-touch');
  await tap(t, 'character-back');
  await t.waitForScreen('village');

  t.step('a near miss on a small button still presses it (tap assist), a far one does not');
  const near = await t.eval(() => {
    const b = document.querySelector('[data-testid="nav-settings"]').getBoundingClientRect();
    const s = document.querySelector('.ds-stage__ui').getBoundingClientRect().width / 640;
    const x = b.left + b.width / 2;
    return { near: { x, y: b.bottom + 4 * s }, far: { x, y: b.bottom + 12 * s } };
  });
  // Chrome's own touch adjustment snaps a CDP finger this close onto the button, so the assist is proven with a
  // pin-point touch made in the page: its pointerdown lands on the village behind the button, never on it
  const pinTap = (p) =>
    t.eval(({ x, y }) => {
      const target = document.elementFromPoint(x, y);
      const init = { pointerId: 77, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true };
      target.dispatchEvent(new PointerEvent('pointerdown', init));
      target.dispatchEvent(new PointerEvent('pointerup', init));
      return target.dataset?.testid ?? target.className;
    }, p);
  const farTarget = await pinTap(near.far);
  await t.sleep(80);
  t.assert((await t.screen()) === 'village', `a touch 12 view px off (on ${farTarget}) is not the button`);
  const nearTarget = await pinTap(near.near);
  t.assert(nearTarget !== 'nav-settings', `the pin-point touch landed beside the button (on ${nearTarget})`);
  await t.waitForScreen('settings');
  await tap(t, 'settings-back');
  await t.waitForScreen('village');
  // and a real finger that near reaches it too (browser adjustment or the assist, whichever comes first)
  await tap(t, near.near);
  await t.waitForScreen('settings');
  await tap(t, 'settings-back');
  await t.waitForScreen('village');
}
