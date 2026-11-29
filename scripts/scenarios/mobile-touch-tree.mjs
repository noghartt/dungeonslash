// The passive tree on a phone, fingers only: open it by a tap, pinch to zoom out and back in, pan with one finger,
// a tap on a node PICKS it (never allocates), the pick bar's Allocate does, a path goes through the confirmation,
// a tap on the empty chart drops the pick. The mouse and the keyboard are fenced off (touch-lib/touch.mjs).
import { longPress, phone, pinch, tap, touchDrag } from './touch-lib/touch.mjs';

export const description = 'touch: tree — pinch zoom, one-finger pan, tap picks a node, explicit Allocate, path confirm';
export const timeoutMs = 60000;

const zoomOf = (t) => t.eval(() => Number(document.querySelector('[data-testid="tree-view"]')?.dataset.zoom));
const offsetOf = (t) => t.eval(() => document.querySelector('.ds-tree__hits')?.style.transform ?? '');

export async function run(t) {
  t.step('a templar with three points, the tree opened from the village by a tap');
  await phone(t);
  await t.goto('/?fresh=1&seed=1&new=1&origin=templar&name=Aldric');
  await t.waitForPhase('village');
  const s = await t.state();
  s.hero.skillPoints = 3;
  await t.loadState(s);
  await t.waitForScreen('village');
  await tap(t, 'nav-tree');
  await t.waitForScreen('tree');
  await t.waitForTestId('tree-canvas');
  await t.sleep(300);
  await t.assertCanvasPainted('[data-testid="tree-canvas"]');

  t.step('pinch in and out: the zoom steps follow the fingers');
  const z0 = await zoomOf(t);
  const view = await t.box('tree-view');
  const centre = { x: view.x + view.width / 2, y: view.y + view.height * 0.6 };
  await pinch(t, centre, 200, 60);
  const zOut = await zoomOf(t);
  t.assert(zOut < z0, `pinching the fingers together zooms out (${z0} → ${zOut})`);
  await t.screenshot('pinched-out');
  await pinch(t, centre, 60, 200);
  const zIn = await zoomOf(t);
  t.assert(zIn > zOut, `spreading them zooms back in (${zOut} → ${zIn})`);

  t.step('one finger pans the chart');
  const o0 = await offsetOf(t);
  await touchDrag(t, { x: centre.x, y: centre.y }, { x: centre.x - 60, y: centre.y + 30 }, { steps: 8 });
  const o1 = await offsetOf(t);
  t.assert(o1 !== o0, `the chart moved (${o0} → ${o1})`);
  t.assert(!(await t.exists('tree-confirm')), 'a pan allocates nothing');

  t.step('back to the start; a tap on a neighbour picks it and allocates nothing');
  await tap(t, 'tree-center');
  await t.sleep(100);
  const target = await t.eval(() => document.querySelector('[data-testid^="tree-node-"][data-state="available"]')?.dataset.testid ?? null);
  t.assert(target, 'an available node is on screen');
  const before = (await t.state()).hero.tree.allocated.length;
  await tap(t, target);
  await t.waitForTestId('tree-pick');
  t.assert((await t.state()).hero.tree.allocated.length === before, 'the tap did not allocate');
  t.assert(await t.exists('tooltip'), 'the picked node shows its tooltip');
  await t.screenshot('picked');

  t.step('a finger resting on an available node (1.4 s) never allocates it');
  await tap(t, 'tree-pick-close');
  await longPress(t, target, { ms: 1400 });
  t.assert((await t.state()).hero.tree.allocated.length === before, 'a long rest on the node allocated nothing');

  t.step('a tap on the empty chart drops the pick; pick again and Allocate');
  const empty = await t.eval(() => {
    const r = document.querySelector('[data-testid="tree-view"]').getBoundingClientRect();
    const hits = [...document.querySelectorAll('.ds-tree__hit, .ds-tree-bar, .ds-tree-pick')].map((e) => e.getBoundingClientRect());
    for (let y = r.top + r.height * 0.5; y < r.bottom - 30; y += 9)
      for (let x = r.left + 20; x < r.right - 20; x += 9) if (!hits.some((h) => x > h.left - 12 && x < h.right + 12 && y > h.top - 12 && y < h.bottom + 12)) return { x, y };
    return null;
  });
  t.assert(empty, 'an empty spot of the chart');
  await tap(t, empty);
  t.assert(!(await t.exists('tree-pick')), 'the pick is dropped');
  await tap(t, target);
  await t.waitForTestId('tree-pick-allocate');
  await tap(t, 'tree-pick-allocate');
  await t.waitFor((st) => st.hero.tree.allocated.length === before + 1 && st.hero.skillPoints === 2, { label: 'one node allocated by the button' });

  t.step('a node two steps away: the pick bar asks through the path confirmation');
  const candidates = await t.eval(() =>
    [...document.querySelectorAll('[data-testid^="tree-node-"][data-state="unallocated"]')]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.top > 40 && r.bottom < innerHeight - 40;
      })
      .map((e) => e.dataset.testid),
  );
  // the first unallocated node on screen whose pick bar offers a 2-point path
  let far = null;
  for (const id of candidates) {
    await tap(t, id);
    if (!(await t.exists('tree-pick-allocate'))) continue;
    const label = await t.text('tree-pick-allocate');
    if (/Allocate 2 pts/.test(label) && (await t.eval(() => !document.querySelector('[data-testid="tree-pick-allocate"]').disabled))) {
      far = id;
      break;
    }
  }
  t.assert(far, 'a node two steps away is on screen');
  const allocated1 = (await t.state()).hero.tree.allocated.length;
  await tap(t, 'tree-pick-allocate');
  await t.waitForTestId('tree-confirm');
  t.assert((await t.state()).hero.tree.allocated.length === allocated1, 'nothing is allocated before the confirmation');
  await t.screenshot('path-confirm');
  await tap(t, 'tree-confirm-yes');
  await t.waitFor((st) => st.hero.tree.allocated.length === allocated1 + 2, { label: 'the path (2 nodes) is allocated' });
  await t.screenshot('allocated');
  await tap(t, 'tree-back');
  await t.waitForScreen('village');

}
