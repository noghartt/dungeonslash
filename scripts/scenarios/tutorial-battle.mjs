// The map and first-fight tours (ADR 0035): after the first tour, "Into the dark" starts by itself at the first level
// map (its last step is a task: choose a room, done by clicking one), and "First blood" starts in the first fight —
// which waits, paused, while the tour talks and goes on when it ends. Every card clear of its anchor, inside the view.
import { connectPad, press as padPress } from './pad-lib/pad.mjs';
import { tourInfo, waitForStep, walkTour } from './tutorial-lib/tour.mjs';

export const description = 'tutorial: into the dark at the first map (room chosen by hand), first blood pauses the first fight';
export const timeoutMs = 60000;

export async function run(t) {
  t.step('a hunter who took the first tour (skipped at its first card)');
  await t.goto('/?fresh=1&seed=1&new=1&tutorial=on');
  await t.waitForScreen('village');
  await t.click('tutorial-offer-yes');
  await waitForStep(t, 'welcome');
  await t.click('tutorial-skip');
  await t.click('tutorial-skip-tour');
  await waitForStep(t, null);

  t.step('into the dark starts at the first map, without an offer');
  await t.eval(() => window.__ds.game.enterDungeon('ossuary'));
  await t.waitForScreen('level_map');
  const first = await waitForStep(t, 'map', 15000);
  t.assert(first.tour === 'into_dark' && first.mode === 'info', 'the map tour runs');
  const seen = await walkTour(t, {
    press: (id) => t.click(id),
    tasks: {
      go: async () => {
        // the player picks a room from the list below the map
        await t.click('map-move-r0c0');
      },
    },
  });
  t.assert(seen.includes('into_dark/go'), `the choose-a-room task was shown (${seen.join(', ')})`);

  t.step('first blood: the fight waits while the tour talks');
  await t.waitForScreen('battle');
  const blood = await waitForStep(t, 'auto', 10000);
  t.assert(blood.tour === 'first_blood', 'the battle tour runs');
  const hud = async () => t.eval(() => {
    const el = document.querySelector('[data-testid="battle-hud"]');
    return { paused: el?.dataset.paused, turn: Number(el?.dataset.turn ?? -1) };
  });
  const before = await hud();
  t.assert(before.paused === 'true', `the fight is paused (${JSON.stringify(before)})`);
  await t.sleep(800);
  t.assert((await hud()).turn === before.turn, 'no turn passes while the tour talks');
  // the fight's keys do not reach it behind the tour's window (Space = pause, 1 = the first belt item), wherever the
  // focus is; Esc opens the skip prompt
  await t.eval(() => document.activeElement?.blur());
  await t.press(' ');
  await t.press('1');
  t.assert((await hud()).paused === 'true', 'Space behind the tour did not resume the fight');
  t.assert((await t.eval(() => window.__ds.state().run.room.combat.queue?.length ?? 0)) === 0, 'no belt item queued behind the tour');
  await t.press('Escape');
  t.assert((await tourInfo(t))?.mode === 'skip', 'Esc opens the skip prompt in battle');
  await t.click('tutorial-skip-keep');
  await waitForStep(t, 'auto');

  t.step('a gamepad: A presses Next, B opens the skip prompt, Start does not resume the fight');
  await connectPad(t);
  await padPress(t, 'start');
  t.assert((await hud()).paused === 'true', 'Start behind the tour did not resume the fight');
  await t.eval(() => document.querySelector('[data-testid="tutorial-next"]')?.focus());
  await padPress(t, 'a');
  await waitForStep(t, 'order');
  await padPress(t, 'b');
  t.assert((await tourInfo(t))?.mode === 'skip', 'B opens the skip prompt');
  await padPress(t, 'b');
  await waitForStep(t, 'order');
  await t.click('tutorial-back');
  await waitForStep(t, 'auto');
  const walked = await walkTour(t, { press: (id) => t.click(id), prefix: 'battle-' });
  t.assert(walked.length === 8, `eight battle cards (${walked.join(', ')})`);

  t.step('the fight goes on when the tour ends');
  const after = await hud();
  t.assert(after.paused === 'false', `the fight resumes (${JSON.stringify(after)})`);
  let moved = false;
  for (let i = 0; i < 150 && !moved; i++) {
    const now = await hud();
    moved = now.turn > before.turn || (await t.screen()) !== 'battle';
    if (!moved) await t.sleep(100);
  }
  t.assert(moved, 'the fight moves on after the tour');
  const progress = await t.eval(() => window.__ds.tutorial.state().progress);
  t.assert(['first_steps', 'into_dark', 'first_blood'].every((id) => progress?.seen?.includes(id)), `all tours seen (${JSON.stringify(progress)})`);
  await t.screenshot('fight-goes-on');
}
