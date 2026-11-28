// Services name their target: two rune removals for two weapons read differently ("Longsword (main hand)",
// "Longsword (stash)") and hovering a row points at that item wherever it lies.
import { buildState } from './inventory-lib/fixture.mjs';

export const description = 'smithy services name and point at their target item (main hand vs stash)';
export const timeoutMs = 45000;

export async function run(t) {
  t.step('a templar with a storm rune in the held longsword and in a stashed one');
  const { state, ids } = await buildState({
    gold: 500,
    items: [{ key: 'spare', baseId: 'longsword', x: 0, y: 0 }],
    edit: ({ hero, made }) => {
      hero.inventory.equipment.mainHand.sockets = ['rune_storm'];
      made.spare.sockets = ['rune_storm'];
    },
  });
  await t.goto('/?fresh=1&seed=1');
  await t.loadState(state);
  if (!(await t.eval(() => window.__ds.simReady()))) {
    t.log('sim not ready: skipping');
    return;
  }
  await t.navigate('shop', { building: 'smithy' });
  await t.waitForTestId('shop-panel');
  if (await t.exists('shop-tab-services')) await t.click('shop-tab-services');
  await t.waitForTestId('shop-service-row-0');

  t.step('each removal names its own weapon and place');
  const rows = await t.eval(() =>
    [...document.querySelectorAll('[data-testid^="shop-service-row-"]')].map((r) => ({ service: r.getAttribute('data-service'), target: r.getAttribute('data-target'), text: r.querySelector('.shop-offer__target')?.textContent ?? '' })),
  );
  t.log(JSON.stringify(rows));
  const removals = rows.filter((r) => r.service === 'unsocket_rune');
  const held = removals.find((r) => r.target === ids['equip:mainHand']);
  const spare = removals.find((r) => r.target === ids.spare);
  t.assert(held && spare, 'one removal per weapon');
  t.assert(/\(main hand\)/.test(held.text) && /\(stash\)/.test(spare.text), `targets say where: "${held.text}" / "${spare.text}"`);

  t.step('hovering a row points at its item');
  const index = rows.indexOf(spare);
  await t.hover(`shop-service-row-${index}`);
  await t.sleep(60);
  await t.click('shop-side-vault');
  await t.waitForTestId(`inv-item-${ids.spare}`);
  await t.hover(`shop-service-row-${index}`);
  await t.sleep(60);
  const cls = await t.eval((id) => document.querySelector(`[data-testid="inv-item-${id}"]`)?.className ?? '', ids.spare);
  t.assert(cls.includes('inv-item--pointed'), 'the stashed longsword glows while its service row is hovered');
  await t.screenshot('service-target');
}
