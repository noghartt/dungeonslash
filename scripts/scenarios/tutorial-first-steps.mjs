// The guided tour of Gravenhold (ADR 0035): offered after the first New Hunt, walked with the mouse and the keyboard,
// a task done by hand (open the sheet, drag an item into the secure pouch, open the tree), every card clear of its
// anchor and inside the view; Back and Esc (the skip prompt); remembered across a reload; replayed from Settings.
import { assertCardPlaced, tourInfo, waitForStep } from './tutorial-lib/tour.mjs';

export const description = 'tutorial: first steps offered after New Hunt, walked with a drag task, Esc skip prompt, replay from Settings';
export const timeoutMs = 60000;

export async function run(t) {
  t.step('automation browsers start with the tutorial off: no offer after a New Hunt');
  await t.goto('/?fresh=1&seed=1&new=1');
  await t.waitForScreen('village');
  await t.sleep(500);
  t.assert((await t.eval(() => window.__ds.tutorial.state().enabled)) === false, 'off by default under automation');
  t.assert(!(await tourInfo(t)), 'no tour under automation');

  t.step('new hunt with the tutorial on');
  await t.goto('/?fresh=1&seed=1&tutorial=on');
  await t.waitForScreen('title');
  t.assert(!(await t.exists('title-tutorial')), 'no Replay on the title before any tour was seen');
  await t.click('title-new-game');
  await t.click('newgame-begin');
  await t.waitForScreen('village');

  t.step('the offer blocks the village until answered; Esc does not dismiss it');
  const offer = await (async () => {
    for (let i = 0; i < 50; i++) {
      const info = await tourInfo(t);
      if (info?.mode === 'offer') return info;
      await t.sleep(50);
    }
    return null;
  })();
  t.assert(offer && offer.tour === 'first_steps', `the first tour is offered (${JSON.stringify(offer)})`);
  await assertCardPlaced(t, 'offer');
  await t.screenshot('offer');
  await t.press('Escape');
  t.assert((await tourInfo(t))?.mode === 'offer', 'Esc leaves the offer up (it must be answered)');
  t.assert((await t.screen()) === 'village', 'Esc did not open the settings behind the offer');
  await t.click('tutorial-offer-yes');

  t.step('info steps: Next with the mouse, Enter on the focused Next, Back');
  let info = await waitForStep(t, 'welcome');
  await assertCardPlaced(t, 'welcome');
  t.assert(!info.spot, 'the welcome is about the whole screen');
  await t.click('tutorial-next');
  info = await waitForStep(t, 'buildings');
  await assertCardPlaced(t, 'buildings');
  await t.screenshot('buildings');
  // keyboard: the Next button has the focus
  const focused = await t.eval(() => document.activeElement?.dataset?.testid ?? null);
  t.assert(focused === 'tutorial-next', `Next has the focus (${focused})`);
  await t.press('Enter');
  await waitForStep(t, 'hero');
  await t.click('tutorial-back');
  await waitForStep(t, 'buildings');
  await t.click('tutorial-next');
  await waitForStep(t, 'hero');

  t.step('Esc opens the skip prompt; Esc again keeps going');
  await t.press('Escape');
  info = await tourInfo(t);
  t.assert(info?.mode === 'skip', `Esc opens the skip prompt (${JSON.stringify(info)})`);
  t.assert((await t.screen()) === 'village', 'Esc did not reach the village (settings)');
  await t.screenshot('skip-prompt');
  await t.press('Escape');
  info = await waitForStep(t, 'hero');
  t.assert(info.mode === 'info', 'back on the step');
  await t.click('tutorial-next');

  t.step('the Gate, then a task: open the sheet by hand');
  await waitForStep(t, 'gate');
  await assertCardPlaced(t, 'gate');
  await t.click('tutorial-next');
  info = await waitForStep(t, 'open-sheet');
  t.assert(info.mode === 'task', 'opening the sheet is a task');
  await assertCardPlaced(t, 'open-sheet');
  await t.screenshot('task-open-sheet');
  await t.click('nav-character');
  await waitForStep(t, 'equipment');
  t.assert((await t.screen()) === 'character', 'the sheet is open');

  t.step('equipment, grid, belt, pouch');
  for (const id of ['equipment', 'grid', 'belt', 'pouch']) {
    await waitForStep(t, id);
    await assertCardPlaced(t, id);
    await t.screenshot(id);
    await t.click('tutorial-next');
  }

  t.step('the drag task: something from the satchel into the secure pouch, by hand');
  info = await waitForStep(t, 'drag-pouch');
  t.assert(info.mode === 'task', 'the drag is a task');
  await assertCardPlaced(t, 'drag-pouch');
  await t.screenshot('task-drag');
  const s = await t.state();
  const satchelItem = s.hero.inventory.equipment.backpack.contents.items[0].item;
  await t.drag(`inv-item-${satchelItem.id}`, 'pouch-cell-0-0');
  await waitForStep(t, 'attributes');
  await t.assertState('the item lies in the pouch', (st) => st.hero.inventory.equipment.pouch.contents.items.some((p) => p.item.id === satchelItem.id));

  t.step('attributes, stats, then a task: open the tree');
  for (const id of ['attributes', 'stats']) {
    await waitForStep(t, id);
    await assertCardPlaced(t, id);
    await t.screenshot(id);
    await t.click('tutorial-next');
  }
  await waitForStep(t, 'open-tree');
  await assertCardPlaced(t, 'open-tree');
  await t.click('character-open-tree');
  await waitForStep(t, 'tree');
  t.assert((await t.screen()) === 'tree', 'the tree is open');
  await assertCardPlaced(t, 'tree');
  await t.screenshot('tree');
  await t.click('tutorial-next');
  await waitForStep(t, 'tactics');
  t.assert((await t.screen()) === 'character', 'the tour brought the tactics tab');
  await assertCardPlaced(t, 'tactics');
  await t.screenshot('tactics');
  await t.click('tutorial-next');
  info = await waitForStep(t, 'done');
  t.assert((await t.screen()) === 'village', 'the last card is in the village');
  await t.click('tutorial-next');
  await waitForStep(t, null);
  await t.assertState('still a hero', (st) => !!st.hero);
  const progress = await t.eval(() => window.__ds.tutorial.state().progress);
  t.assert(progress?.seen?.includes('first_steps'), `first steps remembered (${JSON.stringify(progress)})`);

  t.step('remembered across a reload: no offer, no tour in the village');
  await t.eval(() => window.__ds.save());
  await t.reload('/?seed=1&tutorial=on');
  await t.click('title-continue');
  await t.waitForScreen('village');
  await t.sleep(700);
  t.assert(!(await tourInfo(t)), 'no tour after the reload');

  t.step('Settings → Tutorial: hints switch, replay starts the first tour at once (no offer)');
  await t.click('nav-settings');
  await t.waitForScreen('settings');
  await t.click('settings-tab-tutorial');
  await t.screenshot('settings-tutorial');
  const seenRow = await t.eval(() => document.querySelector('[data-testid="settings-tutorial-tour-first_steps"]')?.dataset.seen);
  t.assert(seenRow === 'true', 'first steps listed as seen');
  await t.click('settings-tutorial-hints-off');
  t.assert((await t.eval(() => window.__ds.settings().tutorial?.hintsOff)) === true, 'hints off stored');
  await t.click('settings-tutorial-hints-on');
  await t.click('settings-tutorial-replay');
  await t.waitForScreen('village');
  info = await waitForStep(t, 'welcome');
  t.assert(info.mode === 'info', 'the replay starts at the first step, without the offer');

  t.step('Skip → Leave all tours');
  await t.click('tutorial-skip');
  await t.click('tutorial-skip-all');
  await waitForStep(t, null);
  const after = await t.eval(() => window.__ds.tutorial.state().progress);
  t.assert(['first_steps', 'into_dark', 'first_blood'].every((id) => after?.seen?.includes(id)), `every tour seen (${JSON.stringify(after)})`);

  t.step('a one-shot hint: the first visit to the Pale Market');
  await t.click('village-building-market');
  await t.waitForScreen('shop');
  for (let i = 0; i < 60 && !(await t.exists('tutorial-hint')); i++) await t.sleep(50);
  const hint = await t.eval(() => document.querySelector('[data-testid="tutorial-hint"]')?.dataset.hint);
  t.assert(hint === 'flea_market', `the flea market hint (${hint})`);
  await t.screenshot('hint-flea');
  await t.click('tutorial-hint-ok');
  t.assert(!(await t.exists('tutorial-hint')), 'dismissed');
  const hints = await t.eval(() => window.__ds.tutorial.state().progress?.hints ?? []);
  t.assert(hints.includes('flea_market'), `remembered (${JSON.stringify(hints)})`);
  await t.click('shop-back');
  await t.waitForScreen('village');

  t.step('the title offers the replay now');
  await t.click('village-quit');
  await t.waitForScreen('title');
  t.assert(await t.exists('title-tutorial'), 'Replay the tutorial on the title');
  await t.screenshot('title');
}
