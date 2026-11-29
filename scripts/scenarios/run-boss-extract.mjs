// Boss → aftermath → Descend / Return → extraction summary → village. The hero stands before the level's master
// (a seeded state built with the real sim where the fight is won); the fight itself is driven through
// `__ds.game.advanceCombat()` (the battle screen is ui-battle's); every other step is a click.
import { fightOutcome, roomFixture } from './run-lib/fixture.mjs';

export const description = 'run-boss-extract: boss prompt, fight (driven), spoils, aftermath descend + return, extraction summary, back to the village';
export const timeoutMs = 120000;

async function fightToEnd(t) {
  await t.eval(() => {
    for (let k = 0; k < 3000; k++) {
      const r = window.__ds.state().run?.room;
      if (!r || r.phase !== 'combat') break;
      window.__ds.game.advanceCombat();
    }
    window.__ds.game.finishBattle();
  });
}

export async function run(t) {
  await t.goto('/?fresh=1&seed=11');
  t.assert(await t.eval(() => window.__ds.simReady()), 'sim/run must be implemented for this scenario');

  t.step('before the master of the level');
  const fx = await roomFixture({ type: 'boss', seed: 11, origin: 'templar', accept: (_room, st, sim) => fightOutcome(st, sim) === 'won' });
  t.log(`boss fixture: seed ${fx.seed}, node ${fx.nodeId}`);
  await t.loadState(fx.state);
  await t.waitForScreen('room');
  await t.waitForTestId('room-choice-fight');
  const leave = await t.eval(() => document.querySelector('[data-testid="room-leave"]')?.disabled);
  t.assert(leave === true, 'the boss bars the way: Move on is disabled before the fight');
  await t.sleep(1600); // the hero walks in
  await t.screenshot('boss-prompt');

  t.step('face it');
  await t.click('room-choice-fight');
  await t.waitForScreen('battle');
  await fightToEnd(t);
  await t.waitFor((s) => s.run?.room && s.run.room.phase !== 'combat', { label: 'boss fight over' });
  await t.assertState('the boss is dead and counted', (s) => s.run.counters.bossesKilled === 1 && s.run.status === 'room');
  await t.waitForScreen('room');
  await t.sleep(200);
  await t.screenshot('boss-spoils');
  const s1 = await t.state();
  if (s1.run.room.phase === 'loot') {
    const pile = s1.run.room.loot.items.length;
    await t.click('loot-take-all');
    await t.waitFor((st) => (st.run.room?.loot?.items.length ?? 0) < pile, { label: 'boss spoils taken (whatever fits)' });
  }
  await t.click('room-leave');
  await t.waitForScreen('aftermath');
  await t.waitForTestId('aftermath-panel');
  await t.sleep(300);
  await t.screenshot('aftermath');
  const aftermath = await t.state();
  t.assert(aftermath.run.status === 'aftermath', 'run status aftermath');
  const found = await t.eval(() => Number(document.querySelector('[data-testid="aftermath-found"]')?.getAttribute('data-count')));
  t.assert(found > 0, 'the aftermath lists the spoils carried');
  // #958: before Descend the player is told what the next level is tuned for, in the danger colour when far under
  const tuned = await t.eval(() => {
    const e = document.querySelector('[data-testid="aftermath-tuned"]');
    return e ? { tuned: Number(e.getAttribute('data-tuned')), level: Number(e.getAttribute('data-level')), under: e.getAttribute('data-under'), text: e.textContent } : null;
  });
  t.assert(tuned && tuned.level === aftermath.hero.level && tuned.tuned > 1 && tuned.text.includes(`tuned for level ${tuned.tuned}.`) && !/hunter/i.test(tuned.text), `the tuned level of level 2 is stated: ${JSON.stringify(tuned)}`);
  t.assert(tuned.under === (tuned.level < tuned.tuned - 2 ? 'far' : tuned.level < tuned.tuned ? 'yes' : 'no'), `under-levelled flag matches: ${JSON.stringify(tuned)}`);

  t.step('descend: a new, deeper map, everything kept');
  const carriedBefore = JSON.stringify(aftermath.hero.inventory);
  await t.click('aftermath-descend');
  await t.waitForScreen('level_map');
  await t.assertState('level 2, fresh map, same pack', (s) => s.run.depth === 2 && s.run.position === null && s.run.status === 'map' && JSON.stringify(s.hero.inventory) === carriedBefore);
  await t.screenshot('descended-map');

  t.step('back to the aftermath, return to Gravenhold instead');
  await t.loadState(aftermath);
  await t.waitForScreen('aftermath');
  const coins = await t.eval(() => Number(document.querySelector('[data-testid="aftermath-risk"]')?.getAttribute('data-coins')));
  const goldBefore = aftermath.village.gold;
  await t.click('aftermath-return');
  await t.waitForScreen('extraction');
  await t.assertState('extracted over the boss, coins banked', (s) => s.run.status === 'extracted' && s.lastRun?.outcome === 'extracted' && s.lastRun.method === 'boss' && s.village.gold === goldBefore + coins);
  const method = await t.eval(() => document.querySelector('[data-testid="extraction-method"]')?.getAttribute('data-method'));
  t.assert(method === 'boss', `extraction method shown: ${method}`);
  await t.sleep(200);
  await t.screenshot('extraction');

  t.step('home');
  await t.click('extraction-return');
  await t.waitForScreen('village');
  await t.assertState('the run is over, the haul is home', (s) => s.run === null && s.meta.extractions === 1);
}
