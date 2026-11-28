// A seeded fight in which a head or a limb comes off: the picture is frozen on the blow (fight time stops 80 ms
// after the dismember event is presented) for a look at the impact frame, then again once the gibs have landed.
import { advanceUntil, buildFight } from './battle-lib/fixture.mjs';

export const description = 'battle: a seeded dismemberment — screenshots at the impact frame and after; the outcome equals the headless fight';
export const timeoutMs = 120000;

export async function run(t) {
  t.step('find a fight seed with an early decapitation');
  await t.goto('/?fresh=1&seed=3');
  const cut = (events) => {
    const first = events.findIndex((e) => e.type === 'dismember' && e.target !== 'hero' && e.kind !== 'gib');
    const turns = events.slice(0, Math.max(0, first)).filter((e) => e.type === 'turnStart').length;
    return first >= 0 && turns >= 2 && turns <= 9 && events.some((e) => e.type === 'combatEnd' && e.outcome === 'victory');
  };
  const fight = await buildFight({ seed: 3, enemies: ['skeleton_soldier', 'skeleton_soldier', 'skeleton_archer'], pick: (events) => cut(events) && events.some((e) => e.type === 'dismember' && e.kind === 'decapitate') });
  const dismembers = fight.events.filter((e) => e.type === 'dismember');
  t.log(`fight seed ${fight.fightSeed}: ${dismembers.map((e) => `${e.kind} ${e.part} of ${e.target}`).join(', ')}; headless outcome ${JSON.stringify(fight.final)}`);
  await t.loadState(fight.state);
  await t.waitForScreen('battle');
  await t.waitForTestId('battle-hud');

  t.step('play to the first cut and freeze on it');
  await t.click('battle-speed-2');
  await t.eval(() => window.__dsBattle.pauseAfter('dismember', 80));
  const frozen = await advanceUntil(t, (s) => s?.paused, { step: 50, label: 'the dismemberment' });
  t.assert(frozen.lastGore !== '', `a dismemberment was presented (${frozen.lastGore})`);
  await t.eval(() => window.__ds.stage.advance(16));
  await t.screenshot('impact');
  const [, kind, target] = frozen.lastGore.split(':');
  t.assert(kind === dismembers[0].kind && target === dismembers[0].target, `it is the one the sim resolved: ${dismembers[0].kind} of ${dismembers[0].target}`);

  t.step('the part flies, lands and stays');
  await t.click('battle-pause');
  await t.eval(() => window.__dsBattle.pauseAfter('turnStart', 300));
  await advanceUntil(t, (s) => s?.paused, { step: 50, label: 'the next turn' });
  await t.eval(() => window.__ds.stage.advance(16));
  await t.screenshot('aftermath');
  await t.click('battle-pause');

  t.step('the rest of the fight; the outcome is the headless one');
  await t.click('battle-speed-4');
  let shot = false;
  await advanceUntil(
    t,
    async (s, screen) => {
      if (screen === 'battle' && s?.outcome && !shot) {
        shot = true;
        await t.screenshot('victory');
      }
      return screen !== 'battle' || !s?.active;
    },
    { step: 300, label: 'the battle screen is left' },
  );
  const end = await t.state();
  const hp = Object.values(end.hero.body.parts).reduce((sum, p) => sum + p.hp, 0);
  t.assert(hp === fight.final.hp && end.hero.mind.stress === fight.final.stress, `the presentation changed nothing: HP ${hp} / stress ${end.hero.mind.stress} = headless ${fight.final.hp} / ${fight.final.stress}`);
  const perf = await t.eval(() => window.__dsBattle.perf());
  const ph = Object.entries(perf.phases).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ');
  t.log(`lit frames: ${perf.frames} measured, mean ${perf.meanMs.toFixed(2)} ms, p95 ${perf.p95Ms.toFixed(2)} ms, max ${perf.maxMs.toFixed(2)} ms (by stage: ${ph}); other frames ${perf.blitMs.toFixed(3)} ms`);
}
