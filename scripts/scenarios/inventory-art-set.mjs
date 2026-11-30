// Assets v2 (ADR 0036), the inventory's half: item icons (the grid, the equipment tab), the small status art and
// the UI skin (`--ds-skin-*`) come from the pack under `assets/v2/icons` and `assets/v2/ui` while the art set is
// `v2`, and from the procedural art under `legacy` — switched in Settings, with no reload. Measured, not assumed:
// the pixels of one item tile and the skin's variables are read under each set. When the checkout holds no icon
// pack both sets are the same picture, and the scenario says so instead of failing.
import { buildState } from './inventory-lib/fixture.mjs';

export const description = 'art set: item icons and the UI skin follow v2 / legacy without a reload';
export const timeoutMs = 90000;

/** What an item tile shows: its canvas as a string of packed colours (a tile's own canvas is a copy of the icon). */
const tilePixels = (testid) => {
  const c = document.querySelector(`[data-testid="${testid}"] canvas`);
  if (!c) return null;
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let out = `${c.width}x${c.height}:`;
  for (let i = 0; i < d.length; i += 4) out += d[i + 3] ? ((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]).toString(36) + ',' : '.,';
  return out;
};
const skinVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

async function choose(t, set, back, params) {
  await t.navigate('settings');
  await t.waitForScreen('settings');
  await t.click(`settings-art-${set}`);
  await t.waitFor(async () => (await t.eval(() => window.__ds.art().set)) === set, { label: `the renderer draws ${set}` });
  await t.navigate(back, params);
  await t.waitForScreen(back);
}

export async function run(t) {
  const { state, ids } = await buildState({
    items: [
      { key: 'ruby', baseId: 'ruby', x: 0, y: 0 },
      { key: 'sword', baseId: 'longsword', x: 2, y: 0, rarity: 'rare' },
      { key: 'painting', baseId: 'oil_painting', x: 4, y: 0 },
      { key: 'tome', baseId: 'tome_pyre', x: 8, y: 0 },
      { key: 'scroll', baseId: 'scroll_rime_shard', x: 0, y: 3 },
      { key: 'helm', baseId: 'templar_greathelm', x: 2, y: 5, rarity: 'magic' },
      { key: 'cuirass', baseId: 'plate_cuirass', x: 5, y: 3 },
    ],
  });
  await t.goto('/?fresh=1&seed=1');
  await t.eval(() => localStorage.removeItem('ds.settings'));
  await t.goto('/?fresh=1&seed=1');
  await t.loadState(state);

  t.step('the vault under the default set (v2)');
  await t.navigate('stash');
  await t.waitForScreen('stash');
  await t.waitForTestId(`inv-item-${ids.ruby}`);
  const art = await t.eval(() => window.__ds.art());
  t.assert(art.set === 'v2', `a player who never chose gets v2: ${art.set}`);
  // the atlases are fetched at boot and arrive on their own: the mounted tiles repaint when they do
  await t.waitFor(async () => {
    const a = await t.eval(() => window.__ds.art());
    return a.failed.length > 0 || !Object.keys(a.pack).length || (await t.eval(() => /url\(/.test(getComputedStyle(document.documentElement).getPropertyValue('--ds-skin-panel'))));
  }, { label: 'the skin is installed' });
  await t.sleep(600);
  const failed = await t.eval(() => window.__ds.art().failed);
  t.assert(failed.length === 0, `every image of the pack decodes: ${failed.join('; ')}`);
  const v2 = { ruby: await t.eval(tilePixels, `inv-item-${ids.ruby}`), sword: await t.eval(tilePixels, `inv-item-${ids.sword}`), panel: await t.eval(skinVar, '--ds-skin-panel'), cell: await t.eval(skinVar, '--ds-skin-cell'), slotW: await t.eval(skinVar, '--ds-skin-slot-w') };
  t.assert(v2.ruby && v2.sword, 'the item tiles are painted');
  await t.screenshot('stash-v2');

  t.step('Settings → Art → Classic: the vault is the procedural art again, no reload');
  await choose(t, 'legacy', 'stash');
  await t.waitForTestId(`inv-item-${ids.ruby}`);
  const legacy = { ruby: await t.eval(tilePixels, `inv-item-${ids.ruby}`), sword: await t.eval(tilePixels, `inv-item-${ids.sword}`), panel: await t.eval(skinVar, '--ds-skin-panel'), cell: await t.eval(skinVar, '--ds-skin-cell'), slotW: await t.eval(skinVar, '--ds-skin-slot-w') };
  await t.screenshot('stash-legacy');
  const hasPack = v2.ruby !== legacy.ruby;
  if (!hasPack) {
    t.log('no icon pack in this checkout: both sets draw the procedural icons');
    t.assert(v2.panel === legacy.panel, 'without a pack the skin is the procedural skin under both sets');
    return;
  }
  t.assert(v2.sword !== legacy.sword, 'a rare longsword is another picture under each set');
  t.assert(v2.ruby.split(':')[0] === legacy.ruby.split(':')[0] && v2.sword.split(':')[0] === legacy.sword.split(':')[0], 'icons keep their size across the sets');
  t.assert(v2.panel !== legacy.panel && v2.cell !== legacy.cell, 'the skin\'s frames and tiles are other pictures under each set');
  t.assert(v2.slotW === legacy.slotW, `the skin never changes the box model (slot border ${v2.slotW} vs ${legacy.slotW})`);

  t.step('the equipment tab and the body tab under the classic set');
  await t.navigate('character', { tab: 'equipment' });
  await t.waitForScreen('character');
  await t.screenshot('equipment-legacy');

  t.step('Settings → Art → Painted: back to the pack, the same pixels as before');
  await choose(t, 'v2', 'character', { tab: 'equipment' });
  await t.screenshot('equipment-v2');
  await t.navigate('stash');
  await t.waitForScreen('stash');
  await t.waitForTestId(`inv-item-${ids.ruby}`);
  await t.waitFor(async () => (await t.eval(tilePixels, `inv-item-${ids.ruby}`)) === v2.ruby, { label: 'the ruby is the pack\'s again' });
  t.assert((await t.eval(skinVar, '--ds-skin-panel')) === v2.panel, 'the skin is the pack\'s again');
  await t.screenshot('stash-v2-again');
  const errors = await t.eval(() => window.__ds.errors);
  t.assert(errors.length === 0, `no errors: ${errors.join('; ')}`);
}
