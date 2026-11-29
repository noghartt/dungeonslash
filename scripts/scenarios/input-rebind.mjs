// Settings → Controls (ADR 0033): rebind Rotate from R to G and see G rotate an item in the stash (R no longer
// does), the binding survives a reload, a clash (Rotate on Q) is swapped with Quick-move, Esc cancels a capture,
// and "Reset controls" puts R back.
import { buildState, where } from './inventory-lib/fixture.mjs';

export const description = 'controls: rebind rotate, use it in the stash, persist, swap a clash, cancel, reset';
export const timeoutMs = 60000;

const rotateKeys = (t) => t.eval(() => window.__ds.settings().controls?.keyboard?.rotate ?? null);

export async function run(t) {
  t.step('a village with a long item in the stash');
  const { state, ids } = await buildState({ items: [{ key: 'sword', baseId: 'longsword', x: 2, y: 1 }] });
  await t.goto('/?fresh=1&seed=1');
  await t.loadState(state);

  t.step('open Settings → Controls');
  await t.navigate('settings');
  await t.waitForScreen('settings');
  await t.click('settings-tab-controls');
  await t.waitForTestId('settings-controls');
  t.assert((await t.text('settings-bind-rotate-key-0')).trim() === 'R', 'rotate is on R by default');
  await t.screenshot('controls');

  t.step('rebind Rotate to G');
  await t.click('settings-bind-rotate-key-0');
  await t.waitForTestId('settings-capture');
  await t.screenshot('capture');
  await t.press('g');
  await t.waitFor(async () => !(await t.exists('settings-capture')), { label: 'capture closed' });
  t.assert((await t.text('settings-bind-rotate-key-0')).trim() === 'G', 'rotate shows G');
  t.assert(JSON.stringify(await rotateKeys(t)) === '["g"]', 'settings store rotate: g');

  t.step('Esc cancels a capture and changes nothing');
  await t.click('settings-bind-rotate-key-1');
  await t.waitForTestId('settings-capture');
  await t.press('Escape');
  await t.waitFor(async () => !(await t.exists('settings-capture')), { label: 'capture cancelled' });
  t.assert((await t.screen()) === 'settings', 'Esc in the capture did not close the settings');
  t.assert(JSON.stringify(await rotateKeys(t)) === '["g"]', 'still only g');

  t.step('G rotates in the stash, R does nothing');
  await t.click('settings-back');
  await t.navigate('stash');
  await t.waitForScreen('stash');
  await t.waitForTestId(`inv-item-${ids.sword}`);
  const before = where(await t.state(), ids.sword).item.rotated;
  await t.hover(`inv-item-${ids.sword}`);
  await t.press('r');
  await t.sleep(150);
  t.assert(where(await t.state(), ids.sword).item.rotated === before, 'R no longer rotates');
  await t.press('g');
  await t.waitFor((s) => where(s, ids.sword)?.item.rotated === !before, { label: 'G rotated the sword' });
  await t.screenshot('rotated-with-g');

  t.step('the binding survives a reload');
  await t.eval(() => window.__ds.save());
  await t.goto('/?seed=1');
  t.assert(JSON.stringify(await rotateKeys(t)) === '["g"]', 'rotate: g after reload');
  await t.click('title-continue');
  await t.waitForScreen('village');

  t.step('a clash is swapped: Rotate on Q takes Quick-move\'s key, Quick-move gets G');
  await t.navigate('settings', { tab: 'controls' });
  await t.waitForTestId('settings-controls');
  await t.click('settings-bind-rotate-key-0');
  await t.waitForTestId('settings-capture');
  await t.press('q');
  await t.waitFor(async () => !(await t.exists('settings-capture')), { label: 'capture closed' });
  const note = await t.text('settings-controls-note');
  t.assert(/swapped/i.test(note) && /Quick-move/.test(note), `the page says what was swapped: "${note}"`);
  const kb = await t.eval(() => window.__ds.settings().controls.keyboard);
  t.assert(JSON.stringify(kb.rotate) === '["q"]' && JSON.stringify(kb.quickMove) === '["g"]', `swapped: ${JSON.stringify(kb)}`);
  await t.screenshot('swapped');

  t.step('Reset controls: every action on its defaults, R rotates again');
  await t.click('settings-controls-reset');
  await t.waitFor(async () => (await t.eval(() => window.__ds.settings().controls ?? null)) === null, { label: 'no overrides left' });
  t.assert((await t.text('settings-bind-rotate-key-0')).trim() === 'R', 'rotate back on R');
  await t.click('settings-back');
  await t.navigate('stash');
  await t.waitForScreen('stash');
  const now = where(await t.state(), ids.sword).item.rotated;
  await t.hover(`inv-item-${ids.sword}`);
  await t.press('r');
  await t.waitFor((s) => where(s, ids.sword)?.item.rotated === !now, { label: 'R rotates again' });
}
