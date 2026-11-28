// Tactics changed from the character screen DURING a fight must reach the fight (`setTactics` combat command),
// not only the hero. Needs sim/run + sim/combat: until a run with a fight can be started the scenario logs
// "skipped" and passes.
export const description = 'character: tactics saved during a fight replace the fight’s tactics too';
export const timeoutMs = 60000;

export async function run(t) {
  t.step('new game, reach a fight');
  await t.goto('/?fresh=1&seed=11&new=1&origin=templar&name=Aldric');
  await t.waitForPhase('village');
  if (!(await t.eval(() => window.__ds.simReady()))) return t.log('skipped: the sim is stubbed (no real run)');
  // seeded search for a first-row combat room; with the sim in place, anything but a running fight fails
  const entered = await t.eval(() => {
    const ds = window.__ds;
    for (let seed = 11; seed < 41; seed++) {
      ds.game.newGame({ seed, origin: 'templar', name: 'Aldric' });
      ds.game.enterDungeon('ossuary');
      if (!ds.simReady()) return 'not implemented';
      const s = ds.state();
      const node = s.run?.map.nodes.find((n) => n.row === 0 && (n.type === 'combat' || n.type === 'elite'));
      if (!node) continue;
      ds.game.moveTo(node.id);
      if (!ds.simReady()) return 'not implemented';
      const room = ds.state().run?.room;
      if (room?.phase === 'prompt' && room.prompt?.choices.some((c) => c.id === 'fight' && c.enabled)) ds.game.resolveRoom('fight');
      if (!ds.simReady()) return 'not implemented';
      const after = ds.state().run?.room;
      return after?.phase === 'combat' && after.combat ? `ok:${seed}` : `no fight started (seed ${seed}, phase ${after?.phase})`;
    }
    return 'no first-row combat room in seeds 11..40';
  });
  if (entered === 'not implemented') return t.log('skipped: a sim area is still a stub (simReady turned false)');
  t.assert(entered.startsWith('ok:'), `a fight is running: ${entered}`);
  t.log(`fight at seed ${entered.slice(3)}`);

  t.step('edit tactics in the fight');
  await t.navigate('character', { tab: 'tactics' });
  await t.waitForTestId('character-tactics');
  await t.click('tactics-add');
  const n = (await t.state()).hero.tactics.length;
  await t.eval((i) => {
    const el = document.querySelector(`[data-testid="tactics-rule-${i}-action-kind"]`);
    el.value = 'defend';
    el.dispatchEvent(new Event('input', { bubbles: true }));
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
