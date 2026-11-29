// Input-action guards (ADR 0033) with real (trusted) key presses:
//  * item actions take a shared key first: Equipment rebound to R in a room with the pack open — one R over an item
//    rotates it and does NOT open the equipment; the same R away from items opens it;
//  * a window's Back uses the press up: Back rebound to Enter with the focus on New Hunt's Begin closes the window and
//    does not also press Begin;
//  * the Changelog and Graveyard lists are reachable inside the Tab trap and scroll to their last entry by keyboard;
//    Back puts the focus back on the title button that opened them.
import { buildState, where } from './inventory-lib/fixture.mjs';
import { createSimLoader } from '../lib/sim-loader.mjs';

export const description = 'input guards: item actions win a shared key in a room, Back on Enter swallows activation, changelog/graveyard lists by keyboard';
export const timeoutMs = 60000;

async function rebindKey(t, slot, key) {
  await t.click(slot);
  await t.waitForTestId('settings-capture');
  await t.press(key);
  await t.waitFor(async () => !(await t.exists('settings-capture')), { label: `bound ${key}` });
}

/** Is the last element matching `sel` fully visible inside the scroll list `list`? */
const lastVisible = (t, list, sel) =>
  t.eval(
    (l, s) => {
      const box = document.querySelector(`[data-testid="${l}"]`).getBoundingClientRect();
      const all = document.querySelectorAll(s);
      const last = all[all.length - 1].getBoundingClientRect();
      return last.bottom <= box.bottom + 1 && last.top >= box.top - 1;
    },
    list,
    sel,
  );

export async function run(t) {
  t.step('a merchant room with the pack open, a torch bundle in it');
  const loader = await createSimLoader();
  const testkit = await loader.load('src/sim/inventory/testkit');
  const village = await loader.load('src/sim/village/index');
  const { state, ids } = await buildState({
    items: [{ key: 'torches', baseId: 'torch_bundle', grid: 'backpack', x: 2, y: 0 }],
    edit: ({ state, ctx }) => {
      const run = testkit.enterRoom(state, { type: 'merchant', phase: 'prompt', loot: false });
      run.room.detail = { type: 'merchant', shop: village.stockShop('peddler', ctx, { depth: 1, expedition: 0 }) };
      state.village.shops = village.createVillage(ctx).shops;
    },
  });
  await loader.close();
  await t.goto('/?fresh=1&seed=1');
  await t.loadState(state);
  await t.waitForPhase('room');

  t.step('Equipment rebound to R (Controls lists it as shared with Rotate, item first)');
  await t.navigate('settings', { tab: 'controls' });
  await t.waitForTestId('settings-controls');
  await rebindKey(t, 'settings-bind-equipment-key-0', 'r');
  const kb = await t.eval(() => window.__ds.settings().controls.keyboard);
  t.assert(JSON.stringify(kb.equipment) === '["r"]' && JSON.stringify(kb.rotate ?? ['r']) === '["r"]', `both on R: ${JSON.stringify(kb)}`);
  // the swap note is cleared by leaving and coming back: the shared line shows
  await t.click('settings-tab-general');
  await t.click('settings-tab-controls');
  const shared = await t.text('settings-controls-shared');
  t.assert(/R Rotate item, else Equipment/.test(shared), `the page says R rotates over an item, else opens Equipment: "${shared}"`);
  await t.click('settings-back');
  await t.waitForScreen('room');

  t.step('one R over the item: it turns, the equipment stays shut');
  await t.waitForTestId(`inv-item-${ids.torches}`);
  const before = where(await t.state(), ids.torches).item.rotated;
  await t.hover(`inv-item-${ids.torches}`);
  await t.press('r');
  await t.waitFor((s) => where(s, ids.torches)?.item.rotated === !before, { label: 'rotated' });
  await t.sleep(150);
  t.assert((await t.screen()) === 'room', `R over an item did not open the equipment (screen ${await t.screen()})`);

  t.step('R away from any item opens the equipment');
  await t.page.mouse.move(5, 5);
  await t.sleep(100);
  await t.press('r');
  await t.waitForScreen('character');
  t.assert(where(await t.state(), ids.torches).item.rotated === !before, 'and rotated nothing');
  await t.press('Escape');
  await t.waitForScreen('room');

  t.step('Back on Enter: with Begin focused, Enter closes New Hunt and does not begin a hunt');
  await t.navigate('settings', { tab: 'controls' });
  await t.waitForTestId('settings-controls');
  await t.click('settings-controls-reset');
  await rebindKey(t, 'settings-bind-back-key-0', 'Enter');
  await t.goto('/?fresh=1&seed=1');
  await t.waitForScreen('title');
  await t.eval(() => window.__ds.clearSave());
  await t.goto('/?fresh=1&seed=1');
  await t.waitForScreen('title');
  await t.click('title-new-game');
  await t.waitForTestId('newgame');
  await t.eval(() => document.querySelector('[data-testid="newgame-begin"]').focus());
  await t.press('Enter');
  await t.waitFor(async () => !(await t.exists('newgame')), { label: 'Enter (Back) closed the window' });
  await t.sleep(200);
  t.assert((await t.screen()) === 'title', 'no hunt began: still on the title');
  t.assert((await t.state()).hero === null, 'no hero was made');

  t.step('Changelog by keyboard only: opened with Enter... (Back is on Enter here: use Space), list reachable by Tab, End scrolls to the last entry, Back returns the focus');
  await t.eval(() => document.querySelector('[data-testid="title-changelog"]').focus());
  await t.press(' ');
  await t.waitForTestId('changelog');
  let onList = false;
  for (let i = 0; i < 6 && !onList; i++) {
    await t.press('Tab');
    onList = (await t.eval(() => document.activeElement?.getAttribute('data-testid'))) === 'changelog-list';
  }
  t.assert(onList, 'Tab reaches the changelog list inside the window');
  t.assert(!(await lastVisible(t, 'changelog-list', '[data-testid^="changelog-entry-"]')), 'the last entry starts out of sight');
  await t.press('End');
  await t.sleep(200);
  t.assert(await lastVisible(t, 'changelog-list', '[data-testid^="changelog-entry-"]'), 'End brought the last entry into view');
  await t.press('Home');
  await t.press('ArrowDown', { times: 3 });
  t.assert((await t.eval(() => document.querySelector('[data-testid="changelog-list"]').scrollTop)) > 0, 'the arrows scroll it');
  await t.press('Enter');
  await t.waitFor(async () => !(await t.exists('changelog')), { label: 'Back closed it' });
  t.assert((await t.eval(() => document.activeElement?.getAttribute('data-testid'))) === 'title-changelog', 'the focus is back on the version button');

  t.step('Graveyard: twelve fallen, the last reachable by keyboard, Back returns the focus');
  await t.eval(() => {
    const fallen = Array.from({ length: 12 }, (_, i) => ({ id: `h${i}`, name: `Fallen ${i + 1}`, origin: 'templar', level: 3 + i, dungeon: 'ossuary', depth: 1 + (i % 3), cause: 'damage', expeditions: 2, kills: 5 + i, date: '2026-12-01' }));
    localStorage.setItem('ds.graveyard', JSON.stringify({ version: 1, fallen, buried: fallen.map((f) => f.id) }));
  });
  await t.goto('/?fresh=1&seed=1');
  await t.waitForScreen('title');
  await t.waitForTestId('title-graveyard');
  await t.eval(() => document.querySelector('[data-testid="title-graveyard"]').focus());
  await t.press(' ');
  await t.waitForTestId('graveyard');
  onList = false;
  for (let i = 0; i < 6 && !onList; i++) {
    await t.press('Tab');
    onList = (await t.eval(() => document.activeElement?.getAttribute('data-testid'))) === 'graveyard-list';
  }
  t.assert(onList, 'Tab reaches the graveyard list');
  await t.press('End');
  await t.sleep(200);
  t.assert(await lastVisible(t, 'graveyard-list', '[data-testid^="graveyard-entry-"]'), 'End shows the last of the fallen');
  await t.screenshot('graveyard-end');
  await t.press('Enter');
  await t.waitFor(async () => !(await t.exists('graveyard')), { label: 'Back closed the graveyard' });
  t.assert((await t.eval(() => document.activeElement?.getAttribute('data-testid'))) === 'title-graveyard', 'the focus is back on the Graveyard button');

  t.step('reset');
  await t.navigate('settings', { tab: 'controls' });
  await t.waitForTestId('settings-controls');
  await t.click('settings-controls-reset');
  await t.eval(() => localStorage.removeItem('ds.graveyard'));
}
