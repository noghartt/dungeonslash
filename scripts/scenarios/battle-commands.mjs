// The player's interventions (GDD §5): pause, speed, a belt item queued as the hero's next action, withdrawing an
// order, the tactics shortcut (the fight waits behind the character screen) and flight.
import { advanceUntil, assertUnscrolled, buildFight } from './battle-lib/fixture.mjs';

export const description = 'battle: pause, speed 1×/2×/4×, belt item as next action, cancel, tactics shortcut, flee';
export const timeoutMs = 120000;

const queueOf = (s) => s.run?.room?.combat?.queue ?? [];

export async function run(t) {
  t.step('a long fight (an elite) with fire bombs on the belt');
  await t.goto('/?fresh=1&seed=5');
  const fight = await buildFight({
    seed: 5,
    enemies: ['grave_knight', 'skeleton_archer'],
    context: { roomType: 'elite' },
    edit: ({ hero, items, inventory, ctx }) => {
      // make room on the belt: the ration is no use in a fight
      const belt = hero.inventory.equipment.belt.contents;
      belt.items = belt.items.filter((p) => p.item.baseId !== 'ration');
      inventory.stow(hero, items.createItem('fire_bomb', ctx, { count: 3 }));
    },
    // the fight must last long enough to try everything: no early end
    pick: (events) => events.filter((e) => e.type === 'turnStart').length >= 14,
  });
  await t.loadState(fight.state);
  await t.waitForScreen('battle');
  await t.waitForTestId('battle-hud');
  const bombSlot = await t.eval(() => {
    const el = document.querySelector('[data-testid^="battle-belt-"][data-base="fire_bomb"]');
    return el ? Number(el.dataset.testid.slice('battle-belt-'.length)) : -1;
  });
  t.assert(bombSlot >= 0, 'the fire bombs are in a belt quick slot');

  t.step('pause freezes the fight, speed buttons set the pace');
  await t.click('battle-pause');
  t.assert(await t.exists('battle-paused'), 'the PAUSED mark shows');
  const frozen = await t.eval(() => window.__dsBattle.state());
  await t.eval(() => window.__ds.stage.advance(3000));
  const after = await t.eval(() => window.__dsBattle.state());
  t.assert(after.paused && after.turn === frozen.turn && after.log === frozen.log, 'nothing happens while paused');
  for (const n of [2, 4, 1]) {
    await t.click(`battle-speed-${n}`);
    t.assert((await t.eval(() => window.__dsBattle.state().speed)) === n, `speed ${n}×`);
    t.assert((await t.eval(() => window.__ds.settings().combatSpeed)) === n, `speed ${n}× is remembered in the settings`);
  }
  await t.click('battle-speed-4');

  t.step('a belt item is queued, withdrawn, queued again and used on the hero’s next turn');
  await t.click(`battle-belt-${bombSlot}`);
  await t.assertState('the sim holds the order', (s) => queueOf(s).length === 1 && queueOf(s)[0].kind === 'useBeltItem' && queueOf(s)[0].slot === bombSlot);
  await t.waitFor(async () => (await t.eval(() => document.querySelector('[data-testid="battle-queue"]')?.dataset.count)) === '1', { label: 'the HUD shows the order' });
  t.assert((await t.eval((i) => document.querySelector(`[data-testid="battle-belt-${i}"]`)?.dataset.queued, bombSlot)) === 'true', 'the slot is marked as queued');
  await t.hover('battle-queue');
  await t.screenshot('paused-with-an-order');
  await t.click('battle-cancel');
  await t.assertState('the order is withdrawn', (s) => queueOf(s).length === 0);
  await t.click(`battle-belt-${bombSlot}`);
  await t.assertState('queued again', (s) => queueOf(s).length === 1);
  await t.click('battle-pause'); // resume
  const stackOf = (s) => s.hero.inventory.equipment.belt.contents.items.find((p) => p.x === bombSlot)?.item.stack ?? 0;
  await t.eval(() => window.__dsBattle.pauseAfter('itemUsed', 520));
  await advanceUntil(t, (s) => !s?.active || s.paused, { step: 100, label: 'the bomb is thrown' });
  await t.assertState('one bomb left the belt and the order is consumed', (s) => stackOf(s) === 2 && queueOf(s).length === 0);
  await t.eval(() => window.__ds.stage.advance(16));
  await t.screenshot('bomb-lands');
  await t.click('battle-skip').catch(() => undefined);
  t.assert((await t.eval((i) => document.querySelector(`[data-testid="battle-belt-${i}"]`)?.dataset.stack, bombSlot)) === '2', 'the HUD shows two bombs left');

  t.step('the tactics shortcut opens the editor; the fight waits behind it');
  await t.click('battle-pause'); // resume: it is the open screen, not the pause, that must hold the fight
  const before = await t.eval(() => window.__dsBattle.state());
  await t.click('battle-tactics');
  await t.waitForScreen('character');
  t.assert((await t.eval(() => window.__ds.params().tab)) === 'tactics', 'the tactics tab is open');
  const opened = await t.eval(() => window.__dsBattle.state());
  await t.eval(() => window.__ds.stage.advance(4000));
  const covered = await t.eval(() => window.__dsBattle.state());
  t.assert(covered.turn === opened.turn && covered.log === opened.log, `the fight waited behind the editor (turn ${before.turn} → ${opened.turn} → ${covered.turn})`);
  await t.eval(() => window.__ds.back());
  await t.waitForScreen('battle');
  await t.waitForTestId('battle-hud');
  await assertUnscrolled(t);

  t.step('flee: the chance is on the button; the attempt is the hero’s next action');
  const chance = await t.eval(() => /(\d+)%/.exec(document.querySelector('[data-testid="battle-flee"]')?.textContent ?? '')?.[1]);
  t.assert(Number(chance) > 0 && Number(chance) <= 95, `the flee button shows a chance (${chance}%)`);
  const attemptsOf = (s) => s.run?.room?.combat?.tally?.fleeAttempts ?? 0;
  let attempts = 0;
  for (let tries = 0; tries < 12; tries++) {
    // decide at rest: the button then says what the sim would answer
    await t.click('battle-pause');
    await t.click('battle-skip').catch(() => undefined);
    const s = await t.state();
    if (!s.run?.room?.combat || s.run.room.combat.outcome || (await t.screen()) !== 'battle') break;
    const had = attemptsOf(s);
    if (await t.eval(() => document.querySelector('[data-testid="battle-flee"]')?.disabled)) {
      // a ruined leg: the sim says the hero cannot run any more, and the button says so too
      t.log(`flight is no longer possible after ${attempts} attempt(s)`);
      break;
    }
    await t.click('battle-flee');
    await t.assertState('flight is ordered', (x) => queueOf(x).some((q) => q.kind === 'flee'));
    if (tries === 0) await t.screenshot('flee-ordered');
    await t.click('battle-pause');
    await advanceUntil(
      t,
      async (b, screen) => {
        const now = await t.state();
        return screen !== 'battle' || !b?.active || !now.run?.room?.combat || attemptsOf(now) > had || now.run.room.combat.outcome !== null;
      },
      { step: 200, label: 'the flee attempt' },
    );
    attempts += 1;
    if ((await t.screen()) !== 'battle') break;
  }
  if ((await t.screen()) === 'battle' && (await t.eval(() => window.__dsBattle.state().paused))) await t.click('battle-pause');
  t.assert(attempts >= 1, 'flight was attempted');
  await advanceUntil(t, (s, screen) => screen !== 'battle' || !s?.active, { step: 400, label: 'the battle screen is left' });
  const end = await t.state();
  t.log(`after ${attempts} attempt(s): run status ${end.run?.status}, room ${end.run?.room ? end.run.room.phase : 'none'}`);
  t.assert((await t.screen()) !== 'battle', 'the battle is over one way or another');
}
