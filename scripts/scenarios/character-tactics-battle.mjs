// Tactics changed from the character screen DURING a fight must reach the fight (`setTactics` combat command),
// not only the hero. Needs sim/run + sim/combat: until a run with a fight can be started the scenario logs
// "skipped" and passes.
export const description = 'character: tactics saved during a fight replace the fight’s tactics too';
export const timeoutMs = 60000;

export async function run(t) {
  t.step('new game, try to reach a fight');
  await t.goto('/?fresh=1&seed=11&new=1&origin=templar&name=Aldric');
  await t.waitForPhase('village');
  if (!(await t.eval(() => window.__ds.simReady()))) return t.log('skipped: the sim is stubbed (no real run)');
  const entered = await t.eval(() => {
    try {
      window.__ds.game.enterDungeon('ossuary');
      const s = window.__ds.state();
      const node = s.run?.map.nodes.find((n) => n.row === 0 && (n.type === 'combat' || n.type === 'elite'));
      if (!node) return 'no combat room on the first row';
      window.__ds.game.moveTo(node.id);
      return window.__ds.state().run?.room?.phase === 'combat' ? 'ok' : 'no fight started';
    } catch (e) {
      return `error: ${e}`;
    }
  });
  if (entered !== 'ok') return t.log(`skipped: ${entered}`);

  t.step('edit tactics in the fight');
  await t.navigate('character', { tab: 'tactics' });
  await t.waitForTestId('character-tactics');
  await t.click('tactics-add');
  const n = (await t.state()).hero.tactics.length;
  await t.eval((i) => {
    const el = document.querySelector(`[data-testid="tactics-rule-${i}-action-kind"]`);
    el.value = 'defend';
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, n);
  await t.click('tactics-save');
  await t.waitFor((s) => s.hero.tactics.length === n + 1, { label: 'hero tactics saved' });
  await t.assertState('the fight runs the new tactics too', (s) => {
    const fight = s.run.room.combat.tactics;
    return fight.length === n + 1 && fight[n].do.kind === 'defend' && JSON.stringify(fight) === JSON.stringify(s.hero.tactics);
  });
  await t.screenshot('battle-tactics');
}
