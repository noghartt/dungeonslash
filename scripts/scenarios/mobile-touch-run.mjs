// An expedition on a phone, fingers only: the Gate picked and entered from the village, into the Ossuary, a map room
// looked at (first tap) then entered (second tap), a fight: pause, a belt item's tip by a long press (no order), the
// item queued by a tap, a body part's tip by a tap, the Equipment tab from the hero's portrait (the E key) and back,
// then the fight runs to its end. The mouse and the keyboard are fenced off (touch-lib/touch.mjs).
import { advanceUntil, enterFirstFight } from './battle-lib/fixture.mjs';
import { covers, longPress, phone, tap, tooltipBox } from './touch-lib/touch.mjs';

export const description = 'touch: village → Gate → Ossuary → map room by two taps → battle: pause, belt tip / order, part tip, equipment, to the end';
export const timeoutMs = 90000;

const queueOf = (s) => s.run?.room?.combat?.queue ?? [];

export async function run(t) {
  t.step('find a game whose first row has a fight (setup through the page hook), then start it fresh on a phone');
  await phone(t);
  await t.goto('/?fresh=1&seed=11');
  const seed = await enterFirstFight(t);
  await t.goto(`/?fresh=1&seed=${seed}&new=1&origin=templar&name=Aldric`);
  await t.waitForPhase('village');

  t.step('the Gate: picked by a tap, entered by the nameplate button');
  const gate = await t.eval(() => {
    const r = document.querySelector('[data-testid="village-hotspot-gate"]').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height * 0.75 };
  });
  await tap(t, gate);
  await t.waitForTestId('village-plate-enter');
  await tap(t, 'village-plate-enter');
  await t.waitForScreen('dungeon_select');
  await tap(t, 'dungeon_select-enter-ossuary');
  if (!(await t.waitForPhase('map', 1500).then(() => true).catch(() => false))) {
    await tap(t, 'dungeon_select-confirm-enter');
    await t.waitForPhase('map');
  }
  await t.waitForTestId('map-chart');

  t.step('a room out of reach: a tap shows what is known of it, and nothing moves');
  const far = (await t.state()).run.map.nodes.find((n) => n.row === 1);
  await tap(t, `map-node-${far.id}`);
  const farTip = await tooltipBox(t);
  t.assert(farTip.shown && farTip.touch, 'a tap on a room out of reach shows its tooltip');
  t.assert((await t.phase()) === 'map', 'nothing moved');
  await tap(t, `map-node-${far.id}`);
  t.assert(!(await tooltipBox(t)).shown, 'a second tap on it takes the tooltip down');

  t.step('holding a path row (1.4 s) shows its tip and moves nowhere; the release never acts');
  const row = `map-move-${(await t.state()).run.map.nodes.find((n) => n.row === 0).id}`;
  const pos0 = (await t.state()).run.position;
  await longPress(t, row, { ms: 1400 });
  t.assert((await tooltipBox(t)).shown, 'the hold shows the room tooltip');
  await t.sleep(150);
  t.assert((await t.phase()) === 'map' && (await t.state()).run.position === pos0, 'the hold (and its release) did not move');
  await tap(t, 'map-legend');
  t.assert((await t.state()).run.position === pos0, 'still where we stood');

  t.step('a map room: the first tap shows what it is, the second enters it');
  const node = (await t.state()).run.map.nodes.find((n) => n.row === 0 && n.type === 'combat');
  t.assert(node, 'the first row has a fight');
  const at = await tap(t, `map-node-${node.id}`);
  const tip = await tooltipBox(t);
  t.assert(tip.shown && tip.touch, 'the first tap shows the room tooltip');
  t.assert(!covers(tip.rect, at, 6), 'the room tooltip is not under the finger');
  t.assert((await t.phase()) === 'map', 'the first tap does not move');
  await t.screenshot('map-room-looked-at');
  await tap(t, `map-node-${node.id}`);
  await t.waitFor((s) => s.run?.position === node.id, { label: 'the second tap entered the room' });
  if ((await t.screen()) === 'room' && (await t.exists('room-choice-fight'))) await tap(t, 'room-choice-fight');
  await t.waitForScreen('battle');
  await t.waitForTestId('battle-hud');

  t.step('pause by the button; a long press on a belt item shows its tip and orders nothing; a tap orders it');
  await tap(t, 'battle-pause');
  t.assert(await t.exists('battle-paused'), 'paused');
  // the templar's kit carries blood vials on the belt (asserted: this step is not optional)
  const slot = await t.eval(() => {
    const el = [...document.querySelectorAll('[data-testid^="battle-belt-"]')].find((e) => e.dataset.empty !== 'true' && e.getAttribute('aria-disabled') !== 'true' && !e.disabled);
    return el ? el.dataset.testid : null;
  });
  t.assert(slot, 'a usable belt item is on the belt');
  await longPress(t, slot, { ms: 1400 });
  const beltTip = await tooltipBox(t);
  t.assert(beltTip.shown && beltTip.touch, 'the long press shows the belt item tooltip');
  t.assert(queueOf(await t.state()).length === 0, 'a 1.4 s hold did not order the item, not even on release');
  await t.screenshot('belt-tip-by-long-press');
  await tap(t, slot);
  await t.waitFor((s) => queueOf(s).some((q) => q.kind === 'useBeltItem'), { label: 'the tap queued the belt item' });
  t.assert(!(await tooltipBox(t)).shown, 'the tap took the tip down');

  t.step('a tap on a body part shows its tip; a tap elsewhere hides it');
  await tap(t, 'battle-hero-part-torso');
  t.assert((await tooltipBox(t)).shown, 'the part tooltip shows');
  await t.screenshot('part-tip-by-tap');
  await tap(t, 'battle-log');
  t.assert(!(await tooltipBox(t)).shown, 'hidden by a tap elsewhere');

  t.step('the Equipment tab from the portrait (the E key), and back to the paused fight');
  await tap(t, 'battle-hero-portrait');
  await t.waitForScreen('character');
  await t.waitForTestId('eq-doll');
  await tap(t, 'character-back');
  await t.waitForScreen('battle');
  t.assert(await t.exists('battle-paused'), 'the fight still waits');

  t.step('resume by the button and let the fight end');
  await tap(t, 'battle-pause');
  await tap(t, 'battle-speed-4');
  await advanceUntil(t, (s, screen) => screen !== 'battle' || !s?.active, { step: 400, label: 'the battle screen is left' });
  t.assert((await t.screen()) !== 'battle', 'the fight is over');
  await t.screenshot('after-the-fight');
}
