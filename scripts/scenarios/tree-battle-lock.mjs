// No build changes in a live fight: the tree screen opened from the battle is read-only (tactics stay editable).
// Needs the real run flow; skips only while the sim is stubbed.
export const description = 'tree: read-only during a fight (allocation refused, hero and combatant unchanged)';
export const timeoutMs = 60000;

export async function run(t) {
  t.step('reach a fight');
  await t.goto('/?fresh=1&seed=11&new=1&origin=templar&name=Aldric');
  await t.waitForPhase('village');
  if (!(await t.eval(() => window.__ds.simReady()))) return t.log('skipped: the sim is stubbed (no real run)');
  const entered = await t.eval(() => {
    const ds = window.__ds;
    for (let seed = 11; seed < 41; seed++) {
      ds.game.newGame({ seed, origin: 'templar', name: 'Aldric' });
      ds.game.enterDungeon('ossuary');
      const node = ds.state().run?.map.nodes.find((n) => n.row === 0 && (n.type === 'combat' || n.type === 'elite'));
      if (!node) continue;
      ds.game.moveTo(node.id);
      const room = ds.state().run?.room;
      if (room?.phase === 'prompt' && room.prompt?.choices.some((c) => c.id === 'fight' && c.enabled)) ds.game.resolveRoom('fight');
      return ds.state().run?.room?.phase === 'combat' ? 'ok' : `no fight (seed ${seed})`;
    }
    return 'no first-row combat room';
  });
  t.assert(entered === 'ok', `a fight is running: ${entered}`);

  t.step('give points, open the tree in the fight');
  const s = await t.state();
  s.hero.skillPoints = 3;
  await t.loadState(s);
  await t.waitForPhase('battle');
  await t.navigate('tree');
  await t.waitForScreen('tree');
  await t.waitForTestId('tree-locked');
  const before = await t.state();
  await t.click('tree-node-ring_0');
  await t.waitForTestId('tree-message');
  const msg = await t.text('tree-message');
  await t.assert(/locked while a fight/i.test(msg), `explains the lock (got "${msg}")`);
  await t.assertState('hero tree, points and the fight are unchanged', (st) => JSON.stringify(st.hero.tree) === JSON.stringify(before.hero.tree) && st.hero.skillPoints === 3 && JSON.stringify(st.run.room.combat) === JSON.stringify(before.run.room.combat));
  const refund = await t.eval(() => document.querySelector('[data-testid="tree-refund"]').disabled);
  await t.assert(refund === true, 'refund mode is disabled');
  await t.screenshot('tree-locked');
}
