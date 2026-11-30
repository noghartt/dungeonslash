// The three tours on a phone (ADR 0027, 0035): offered after a New Hunt started by taps, walked by taps (the tasks by
// the tour's Show me, the map's by tapping a room), every card inside the view and clear of its anchor; screenshots of
// every card at phone size.
import { assertCardPlaced, waitForStep, walkTour } from './tutorial-lib/tour.mjs';

export const description = 'tutorial on a phone: first steps, into the dark and first blood walked by taps';
export const device = 'iphone-landscape';
export const timeoutMs = 90000;

export async function run(t) {
  const tap = (id) => t.tap(id);

  t.step('a new hunt by taps, the offer');
  await t.goto('/?fresh=1&seed=1&tutorial=on');
  await t.waitForScreen('title');
  await t.tap('title-new-game');
  await t.tap('newgame-begin');
  await t.waitForScreen('village');
  for (let i = 0; i < 50 && !(await t.exists('tutorial-offer')); i++) await t.sleep(50);
  await assertCardPlaced(t, 'offer');
  await t.screenshot('offer');

  t.step('first steps by taps');
  const first = await walkTour(t, { press: tap, prefix: 'phone-' });
  t.assert(first.length === 16, `sixteen cards (${first.join(', ')})`);
  await t.assertState('Show me moved an item into the pouch', (s) => s.hero.inventory.equipment.pouch.contents.items.length > 0);

  t.step('into the dark by taps; a room tapped');
  await t.eval(() => window.__ds.game.enterDungeon('ossuary'));
  await t.waitForScreen('level_map');
  await waitForStep(t, 'map', 15000);
  await walkTour(t, { press: tap, prefix: 'phone-', tasks: { go: () => t.tap('map-move-r0c0') } });

  t.step('first blood by taps');
  await t.waitForScreen('battle');
  await waitForStep(t, 'auto', 10000);
  const blood = await walkTour(t, { press: tap, prefix: 'phone-' });
  t.assert(blood.length === 8, `eight battle cards (${blood.join(', ')})`);
}
