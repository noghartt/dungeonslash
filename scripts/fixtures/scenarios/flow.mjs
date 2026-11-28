export const description = 'fixture: title -> name -> village -> drag sword to slot -> dungeon -> Escape back';

export async function run(t) {
  t.step('title');
  await t.goto('/app.html?fresh=1&seed=7');
  await t.waitForScreen('title');
  await t.assertCanvasPainted();
  await t.screenshot('title');
  t.step('name the hero');
  await t.type('name-input', 'Aldric');
  await t.click('start-btn');
  await t.waitForScreen('village');
  await t.assertState('hero named, seed 7', (s) => s.hero.name === 'Aldric' && s.seed === 7);
  t.step('drag');
  await t.drag('item-sword', 'slot-weapon');
  await t.waitFor((s) => s.equipped.weapon === 'sword', { label: 'sword equipped' });
  await t.screenshot('equipped');
  t.step('navigate');
  await t.click('gate-btn');
  await t.waitForScreen('dungeon');
  await t.press('Escape');
  await t.waitForScreen('village');
  await t.loadState({ screen: 'dungeon', seed: 1, hero: { name: 'X' }, gold: 5, equipped: {} });
  await t.waitForScreen('dungeon');
}
