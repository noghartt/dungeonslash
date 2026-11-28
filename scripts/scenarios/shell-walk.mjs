// Shell walk: new game through the real modal → village → a side screen and back → the Gate → enter the Ossuary →
// (skeleton mode only: the placeholder flow map → room → battle → boss → descend → ambush → death → village) → save,
// reload without ?fresh and Continue restores the hero. Asserts `__ds.phase()` at every step and no page errors.
export const description = 'title → new game modal → village → settings and back → gate → dungeon → (skeleton flow) → reload + Continue';
export const timeoutMs = 90000;

export async function run(t) {
  t.step('title');
  await t.goto('/?fresh=1&seed=1');
  await t.waitForPhase('title');
  await t.screenshot('title');

  t.step('new game through the modal');
  await t.click('title-new-game');
  await t.waitForTestId('newgame');
  await t.type('newgame-name', 'Aldric');
  await t.click('newgame-origin-hunter');
  await t.screenshot('new-game-modal');
  await t.click('newgame-begin');
  await t.waitForPhase('village');
  const simReady = () => t.eval(() => window.__ds.simReady());
  await t.assertState('hero created with the chosen name and origin', (s) => s.hero?.name === 'Aldric' && s.hero?.origin === 'hunter' && s.run === null);
  await t.screenshot('village');

  t.step('settings and back');
  await t.click('nav-settings');
  await t.waitForScreen('settings');
  await t.click('settings-gore-reduced');
  await t.assertState('gore setting applied', async () => (await t.eval(() => window.__ds.settings().gore)) === 'reduced');
  await t.screenshot('settings');
  await t.click('settings-back');
  await t.waitForPhase('village');
  await t.waitForScreen('village');

  t.step('the Gate');
  await t.click('village-building-gate');
  await t.waitForPhase('gate');
  await t.screenshot('gate');
  await t.click('dungeon_select-enter-ossuary');
  // the real Gate asks for a confirmation (loadout warnings); earlier builds entered at once: handle both
  await t.clickIfPresent('dungeon_select-confirm-enter');
  await t.waitForPhase('map');
  // re-check AFTER entering: with partially implemented sim areas the flow may still be the placeholder one
  const skeleton = !(await simReady());
  t.log(`simReady=${!skeleton}`);
  if (!skeleton) await t.assertState('a run exists in the ossuary', (s) => s.run?.dungeon === 'ossuary' && s.run?.depth === 1);
  await t.screenshot('map');

  if (skeleton) {
    t.step('skeleton flow (sim stubbed): map → room → battle → boss → descend → ambush → death');
    await t.click('level_map-enter-room');
    await t.waitForPhase('room');
    await t.click('room-fight');
    await t.waitForPhase('battle');
    await t.click('battle-win');
    await t.waitForPhase('room');
    await t.click('room-boss');
    await t.waitForPhase('aftermath');
    await t.click('aftermath-descend');
    await t.waitForPhase('map');
    await t.click('level_map-ambush');
    await t.waitForPhase('battle');
    await t.click('battle-die');
    await t.waitForPhase('death');
    await t.screenshot('death');
    await t.click('death-return');
    await t.waitForPhase('village');
  } else {
    t.log('sim is implemented: the in-dungeon flow is covered by the Phase 3 scenarios (map, room, battle); the save now holds a run on the map');
  }
  await finish(t);
}

async function finish(t) {
  t.step('reload without ?fresh: Continue resumes exactly where the save was');
  // the phase to resume in depends on the save: village after the placeholder flow, the map when a real run is active
  const expectedPhase = await t.phase();
  const before = await t.state();
  await t.eval(() => window.__ds.save());
  await t.reload('/?seed=1');
  await t.waitForPhase('title');
  await t.click('title-continue');
  await t.waitForPhase(expectedPhase);
  await t.assertState('the hero (and the run, if any) survived the reload', (s) => s.hero?.name === 'Aldric' && (s.run?.id ?? null) === (before.run?.id ?? null));
  const errors = await t.eval(() => window.__ds.errors.slice());
  t.assert(errors.length === 0, `__ds.errors is not empty: ${JSON.stringify(errors)}`);
}
