// Boot: the game loads without errors, becomes ready and shows the title screen with something painted.
export const description = 'loads /?fresh=1&seed=1, waits for __ds.ready, title screen visible, screenshot';

export async function run(t) {
  t.step('load the game');
  await t.goto('/?fresh=1&seed=1');

  t.step('title screen is up');
  await t.waitForScreen('title');
  await t.assertState('state() returns the game state object', (s) => s !== null && typeof s === 'object');
  const ids = await t.testIds();
  t.log(`test ids on screen: ${ids.join(', ')}`);
  t.assert(ids.length > 0, 'title screen exposes at least one data-testid element');

  t.step('something is painted');
  await t.screenshot('title');
}
