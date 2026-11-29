// The fight runs to its end on its own. At every pause (the action on screen finished, nothing asked of the sim)
// the HUD shows exactly what the sim state says. The screen after the fight is the one the state resumes in.
import { advanceUntil, assertLogClear, enterFirstFight, hudNumbers, simNumbers } from './battle-lib/fixture.mjs';

export const description = 'battle: a seeded first fight plays to its end; HUD HP / stress / plates equal the sim state at every pause';
export const timeoutMs = 120000;

export async function run(t) {
  t.step('into the first fight of a new game');
  await t.goto('/?fresh=1&seed=11');
  const seed = await enterFirstFight(t);
  t.log(`first fight of game seed ${seed}`);
  await t.waitForScreen('battle');
  await t.waitForTestId('battle-hud');
  await t.assertCanvasPainted('[data-testid="stage-canvas"]');
  for (const id of ['battle-flee', 'battle-pause', 'battle-skip', 'battle-tactics', 'battle-speed-1', 'battle-speed-2', 'battle-speed-4', 'battle-log', 'battle-turn-0', 'battle-hero-part-head', 'battle-hero-part-torso', 'battle-light', 'battle-rule']) {
    t.assert(await t.exists(id), `test id ${id} is on the screen`);
  }
  const enemies = (await t.state()).run.room.combat.combatants.filter((c) => c.kind !== 'hero');
  for (const e of enemies) t.assert(await t.exists(`battle-enemy-${e.id}`), `a plate for ${e.name}`);
  await t.eval(() => window.__ds.stage.advance(500));
  await assertLogClear(t);
  await t.screenshot('opening');

  t.step('speed 4×: play, pausing every few actions to compare the HUD with the sim');
  await t.click('battle-speed-4');
  t.assert((await t.eval(() => window.__dsBattle.state().speed)) === 4, 'speed is 4×');
  let pauses = 0;
  let shots = 0;
  for (let guard = 0; guard < 200; guard++) {
    // let a few actions play
    await t.eval(() => window.__ds.stage.advance(450));
    const s = await t.eval(() => window.__dsBattle.state());
    if ((await t.screen()) !== 'battle' || !s.active || s.outcome) break;
    if (s.busy && shots < 3) {
      shots += 1;
      await t.screenshot(`action-${shots}`);
    }
    await t.click('battle-pause');
    await t.click('battle-skip').catch(() => undefined); // nothing to skip when the pause fell between two actions
    const paused = await t.eval(() => window.__dsBattle.state());
    if ((await t.screen()) !== 'battle' || paused.outcome) break;
    t.assert(paused.paused && !paused.busy, 'paused with nothing playing');
    const state = await t.state();
    if (!state.run?.room?.combat) break;
    const want = simNumbers(state);
    const hud = await hudNumbers(t);
    t.assert(JSON.stringify(hud) === JSON.stringify(want), `pause ${pauses + 1} (turn ${paused.turn}): HUD ${JSON.stringify(hud)} = sim ${JSON.stringify(want)}`);
    // the life bars: head and torso, each warning under 35% of its own maximum
    const bars = await t.eval(() => ['head', 'torso'].map((part) => ({ ...document.querySelector(`[data-testid="battle-hero-${part}"]`)?.dataset })));
    for (const [i, part] of ['head', 'torso'].entries()) {
      const max = Number(bars[i].max);
      t.assert(max > 0 && bars[i].low === String(Number(bars[i].value) / max < 0.35), `${part} bar ${bars[i].value}/${bars[i].max}, low=${bars[i].low}`);
    }
    // paused means paused: time passes, nothing happens
    await t.eval(() => window.__ds.stage.advance(1500));
    const still = await t.eval(() => window.__dsBattle.state());
    t.assert(still.turn === paused.turn && !still.busy, 'no action is asked for while paused');
    pauses += 1;
    await t.click('battle-pause');
  }
  t.log(`pauses checked: ${pauses}`);
  t.assert(pauses >= 2, `the HUD was compared with the sim at ${pauses} pauses`);

  t.step('the fight ends and the outcome screen follows');
  if (await t.eval(() => window.__dsBattle.state().paused)) await t.click('battle-pause');
  const final = await advanceUntil(t, (s, screen) => screen !== 'battle' || !s?.active, { step: 400, label: 'the battle screen is left' });
  t.log(`left the battle: ${JSON.stringify(final)}`);
  const screen = await t.screen();
  t.assert(screen !== 'battle', `the battle screen was left (now ${screen})`);
  await t.assertState('the fight is over in the state', (s) => !s.run?.room?.combat || s.run.status !== 'room' || s.run.room.combat.outcome !== null);
  t.assert(!(await t.exists('battle-hud')), 'the HUD is gone');
  await t.screenshot('after');
}
