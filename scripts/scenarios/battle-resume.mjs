// Reload in the middle of a fight: the scene is rebuilt from the saved state (corpses, lost limbs, statuses, the
// queue), the HUD shows the saved numbers, and the fight goes on to the same end as if nothing had happened.
import { advanceUntil, buildFight, hudNumbers, simNumbers } from './battle-lib/fixture.mjs';

export const description = 'battle: save + reload mid-fight rebuilds the scene from state and the fight ends as the headless one does';
export const timeoutMs = 120000;

export async function run(t) {
  t.step('a fight in which someone dies and someone loses a part before the end');
  await t.goto('/?fresh=1&seed=9');
  const fight = await buildFight({
    seed: 9,
    enemies: ['skeleton_soldier', 'ghoul', 'skeleton_archer'],
    pick: (events) => {
      const firstDeath = events.findIndex((e) => e.type === 'death' && e.target !== 'hero' && e.leavesCorpse);
      const end = events.findIndex((e) => e.type === 'combatEnd');
      const turnsAfter = events.slice(firstDeath, end).filter((e) => e.type === 'turnStart').length;
      return firstDeath > 0 && turnsAfter >= 6 && events.some((e) => e.type === 'combatEnd' && e.outcome === 'victory') && events.slice(0, firstDeath).some((e) => e.type === 'partDamaged' && e.target !== 'hero' && e.condition !== 'ok');
    },
  });
  t.log(`fight seed ${fight.fightSeed}; headless outcome ${JSON.stringify(fight.final)}`);
  await t.loadState(fight.state);
  await t.waitForScreen('battle');
  await t.waitForTestId('battle-hud');
  await t.click('battle-speed-4');

  t.step('play until the first corpse lies on the floor, then rest');
  await t.eval(() => window.__dsBattle.pauseAfter('death', 1500));
  await advanceUntil(t, (s) => s?.paused, { step: 100, label: 'the first death' });
  await t.click('battle-skip').catch(() => undefined);
  const saved = await t.state();
  const combat = saved.run.room.combat;
  t.assert(combat && combat.outcome === null, 'the fight is still on');
  const dead = combat.combatants.filter((c) => !c.alive);
  t.assert(dead.length >= 1, 'somebody is dead');
  t.assert(JSON.stringify(await hudNumbers(t)) === JSON.stringify(simNumbers(saved)), 'HUD = sim before the reload');
  await t.eval(() => window.__ds.stage.advance(16));
  await t.screenshot('before-reload');
  t.assert(await t.eval(() => window.__ds.save()), 'the game is saved');

  t.step('reload, Continue: the same fight, rebuilt');
  await t.reload('/?seed=9');
  await t.waitForScreen('title');
  await t.click('title-continue');
  await t.waitForScreen('battle');
  await t.waitForTestId('battle-hud');
  await t.assertState('the saved fight is the one in the state', (s) => JSON.stringify(s.run?.room?.combat) === JSON.stringify(combat));
  const resumed = await t.eval(() => window.__dsBattle.state());
  t.assert(resumed.active && !resumed.outcome && resumed.turn === combat.turn, `the session shows turn ${combat.turn} (${JSON.stringify(resumed)})`);
  t.assert(resumed.paused && (await t.exists('battle-paused')), 'a resumed fight waits, paused');
  t.assert(JSON.stringify(await hudNumbers(t)) === JSON.stringify(simNumbers(saved)), `HUD = saved state after the reload: ${JSON.stringify(await hudNumbers(t))}`);
  for (const c of combat.combatants.filter((x) => x.kind !== 'hero')) {
    t.assert((await t.exists(`battle-enemy-${c.id}`)) === c.alive, `${c.name}: ${c.alive ? 'a plate' : 'no plate for the dead'}`);
  }
  // part states on the plates come from the state: whatever was mangled or severed still is
  const pips = await t.eval(() => [...document.querySelectorAll('[data-testid^="battle-enemy-"] [data-part]')].map((e) => `${e.closest('[data-testid]').dataset.testid.slice(13)}:${e.dataset.part}:${e.dataset.state}`));
  for (const c of combat.combatants.filter((x) => x.alive && x.kind !== 'hero')) {
    for (const p of c.parts) {
      if (p.condition === 'ok') continue;
      t.assert(pips.includes(`${c.id}:${p.id}:${p.condition}`), `${c.name}'s ${p.name} is still ${p.condition} on its plate`);
    }
  }
  await t.eval(() => window.__ds.stage.advance(400));
  await t.screenshot('after-reload');
  await t.click('battle-pause');

  t.step('the fight goes on to the end the headless fight reached');
  await t.click('battle-speed-4');
  await advanceUntil(t, (s, screen) => screen !== 'battle' || !s?.active, { step: 400, label: 'the battle screen is left' });
  const end = await t.state();
  const hp = Object.values(end.hero.body.parts).reduce((sum, p) => sum + p.hp, 0);
  t.assert(hp === fight.final.hp && end.hero.mind.stress === fight.final.stress, `same end as the uninterrupted fight: HP ${hp} / stress ${end.hero.mind.stress} = ${fight.final.hp} / ${fight.final.stress}`);
}
