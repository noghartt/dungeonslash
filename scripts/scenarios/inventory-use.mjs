// Using a consumable from the inventory moves the flow when the sim says so: a Return Bell rung from the Gear tab
// in the dungeon extracts the hero, and the screen follows the state (extraction), not the old map.
// Needs the real sim (sim/run) and the character screen's Gear tab host; without them it says so and stops.
export const description = 'context menu Use: Return Bell in the dungeon extracts and the screen follows (sim/run useItem)';
export const timeoutMs = 60000;

export async function run(t) {
  t.step('new gravedigger, into the Ossuary');
  await t.goto('/?fresh=1&seed=5');
  await t.newGame({ seed: 5, origin: 'gravedigger', name: 'Edda' });
  if (!(await t.eval(() => window.__ds.simReady()))) {
    t.log('sim not ready (sim/run is the contract stub here): skipping');
    return;
  }
  await t.eval(() => window.__ds.game.enterDungeon('ossuary'));
  await t.waitForPhase('map');

  t.step('a Return Bell in a pocket');
  const s = await t.state();
  const pockets = s.hero.inventory.pockets;
  const used = new Set(pockets.items.map((p) => p.x));
  const x = [0, 1, 2, 3].find((i) => !used.has(i));
  t.assert(x !== undefined, 'a free pocket');
  const bell = { id: 'bell1', baseId: 'return_bell', ilvl: 1, rarity: 'common', affixes: [], stack: 1, rotated: false };
  pockets.items.push({ x, y: 0, item: bell });
  await t.loadState(s);
  await t.waitForPhase('map');

  t.step('ring it from the Gear tab');
  await t.navigate('character', { tab: 'gear' });
  await t.waitForScreen('character');
  if (!(await t.exists('character-tab-gear'))) {
    t.log('the character screen has no Gear tab host in this checkout (ui-character not merged): skipping');
    return;
  }
  await t.click('character-tab-gear');
  await t.waitForTestId('inv-item-bell1');
  await t.screenshot('gear-tab-in-dungeon');
  const p = await t.page.$('[data-testid="inv-item-bell1"]');
  const b = await p.boundingBox();
  await t.page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { button: 'right' });
  await t.waitForTestId('inv-menu-use');
  await t.click('inv-menu-use');
  await t.waitFor((st) => st.run?.status === 'extracted' || st.run === null, { label: 'the bell extracted the hero' });
  const phase = await t.phase();
  const screen = await t.screen();
  t.log(`after the bell: phase ${phase}, screen ${screen}`);
  t.assert(phase !== 'map' && screen !== 'character', `the screen must follow the extraction, got phase ${phase} / screen ${screen}`);
  await t.screenshot('after-bell');
}
