// A touch-first tablet with a mouse (iPad + trackpad, Surface): the page reports a coarse pointer, yet the mouse
// must keep every hover — here the tooltip of a map room you cannot enter (a disabled button under its hit wrapper),
// and a mouse click on a reachable room still enters it at once (the two-tap pick is the finger's alone).
export const description = 'hybrid: coarse-pointer tablet with a mouse — hover tips on unreachable map rooms, a click enters';
export const timeoutMs = 30000;

export async function run(t) {
  t.step('a tablet with touch, then a mouse');
  await t.page.setViewport({ width: 1180, height: 820, deviceScaleFactor: 2, isMobile: true, hasTouch: true, isLandscape: true });
  await t.goto('/?fresh=1&seed=11&new=1&origin=templar&name=Aldric');
  await t.waitForPhase('village');
  t.assert(await t.eval(() => matchMedia('(pointer: coarse)').matches), 'the page sees a coarse primary pointer');
  await t.eval(() => window.__ds.game.enterDungeon('ossuary'));
  await t.waitForPhase('map');
  await t.waitForTestId('map-chart');

  t.step('mouse hover on a room out of reach shows its tooltip');
  const s = await t.state();
  const far = s.run.map.nodes.find((n) => n.row === 1);
  t.assert(await t.eval((id) => document.querySelector(`[data-testid="map-node-${id}"]`)?.disabled === true, far.id), 'the room is a disabled button');
  await t.hover(`map-node-${far.id}`);
  await t.waitForTestId('tooltip');
  t.assert((await t.eval(() => document.querySelector('[data-testid="tooltip"]')?.dataset.touch)) === undefined, 'a mouse (not touch) tooltip');
  await t.screenshot('hover-unreachable');

  t.step('a mouse click on a reachable room enters it at once');
  const near = s.run.map.nodes.find((n) => n.row === 0);
  await t.click(`map-node-${near.id}`);
  await t.waitFor((st) => st.run?.position === near.id, { label: 'entered with one click' });
}
