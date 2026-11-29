// The whole loop, as a player: a seeded templar shops at the Market, opens the Gate, walks the Ossuary room by room (every fight played
// through the real battle scene at 4×, the clock advanced with `stage.advance`) to the boss, the ladder, the bell or the grave, comes home,
// sells loot and pays the Chapel/Surgeon, then does it again. Whatever happens (a templar often dies) the scenario holds: the run HUD and
// the battle HUD agree with the state at checkpoints, the flow lands where the state says, no `__ds.errors`, the bank/debt add up.
// ≈ 15–25 s, so it is part of the default `pnpm verify` (a scenario that exports `slow = true` would be skipped there and run by
// `pnpm e2e --only-slow` / by name). Soak other games: `PLAYTHROUGH_SEED=5 PLAYTHROUGH_ORIGIN=hunter pnpm e2e playthrough`.
import { carried, playRun, sellValuables, shop, treat } from './playthrough-lib/ui-player.mjs';

export const description = 'playthrough: shop → gate → Ossuary (real battle scene at 4×) → boss/death/extraction → village → sell/treat → second expedition';
export const timeoutMs = 360000;

// PLAYTHROUGH_SEED / PLAYTHROUGH_ORIGIN pick another game for soak runs (default: seed 7, templar)
const SEED = Number(process.env.PLAYTHROUGH_SEED ?? 7);
const ORIGIN = process.env.PLAYTHROUGH_ORIGIN ?? 'templar';

export async function run(t) {
  t.step(`a new ${ORIGIN} in Gravenhold (seed ${SEED})`);
  await t.goto(`/?fresh=1&seed=${SEED}&new=1&origin=${ORIGIN}&name=Aldric`);
  await t.waitForPhase('village');
  t.assert(await t.eval(() => window.__ds.simReady()), 'the real sim must be active');
  await t.screenshot('village');
  const s0 = await t.state();
  t.assert(s0.hero.origin === ORIGIN && s0.hero.name === 'Aldric' && s0.village.gold === 250, `a ${ORIGIN} with 250 gold (got ${s0.hero.origin}, ${s0.village.gold})`);

  t.step('supplies from the Pale Market');
  const bought = await shop(t, 'market', { ration: 2, torch_bundle: 2, bandage: 2 });
  t.log(`bought ${JSON.stringify(bought)}`);
  t.assert(Object.values(bought).reduce((a, b) => a + b, 0) >= 3, 'the starting gold buys at least three supplies');
  const s1 = await t.state();
  t.assert(s1.village.gold < 250, 'gold was spent');

  t.step('the Gate: enter the Ossuary');
  await t.click('village-building-gate');
  await t.waitForPhase('gate');
  await t.click('dungeon_select-enter-ossuary');
  await t.clickIfPresent('dungeon_select-confirm-enter');
  await t.waitForPhase('map');
  await t.assertState('an Ossuary expedition at depth 1 with light', (s) => s.run?.dungeon === 'ossuary' && s.run.depth === 1 && s.run.light > 0 && s.meta.expeditions === 0);  // `meta.expeditions` counts FINISHED expeditions (returnToVillage)

  t.step('expedition 1');
  const r1 = await playRun(t, { label: 'run1', maxActions: 600, shots: 7, battleChecks: 2, descend: false });
  t.log(`expedition 1: ${JSON.stringify(r1)}`);
  t.assert(r1.rooms >= 1 && r1.fights >= 1, `the first expedition visited rooms and fought (rooms ${r1.rooms}, fights ${r1.fights})`);
  t.assert(r1.hudChecks >= 1 && r1.battleChecks >= 1, `the HUDs were compared with the state (run ${r1.hudChecks}×, battle ${r1.battleChecks}×)`);
  await t.waitForPhase('village');
  const s2 = await t.state();
  await t.assertState('home again: no run, the summary kept, the counters moved', (s) => s.run === null && s.lastRun && s.meta.expeditions === 1 && (s.meta.deaths + s.meta.extractions) === 1 && s.hero);
  t.assert(s2.lastRun.outcome === r1.outcome, `the summary says ${s2.lastRun.outcome}, the UI showed ${r1.outcome}`);
  t.assert(!(s2.village.debt < 0), 'debt is never negative');
  await t.screenshot('home-1');

  t.step('sell the loot, pay for treatment');
  const gained = await sellValuables(t);
  const paidChapel = await treat(t, 'chapel');
  const paidSurgeon = s2.hero.body.wounds.length ? await treat(t, 'surgeon') : 0;
  t.log(`sold for ${gained}, chapel ${paidChapel}, surgeon ${paidSurgeon}`);
  const s3 = await t.state();
  t.assert(s3.village.gold >= 0, 'gold stays non-negative');
  await t.screenshot('home-2');

  t.step('expedition 2');
  const wants = { ration: 1, torch_bundle: 1, bandage: 1 };
  if (s3.village.gold >= 40) await shop(t, 'market', wants);
  await t.click('village-building-gate');
  await t.waitForPhase('gate');
  await t.click('dungeon_select-enter-ossuary');
  await t.clickIfPresent('dungeon_select-confirm-enter');
  await t.waitForPhase('map');
  await t.assertState('a second expedition began', (s) => s.run?.status === 'map' && s.meta.expeditions === 1);
  const r2 = await playRun(t, { label: 'run2', maxActions: 600, shots: 4, battleChecks: 1, descend: true });
  t.log(`expedition 2: ${JSON.stringify(r2)}`);
  await t.waitForPhase('village');
  await t.assertState('two expeditions on the books', (s) => s.run === null && s.meta.expeditions === 2 && (s.meta.deaths + s.meta.extractions) === 2);
  await t.screenshot('home-3');

  t.step('nothing went wrong');
  const errors = await t.eval(() => window.__ds.errors.slice());
  t.assert(errors.length === 0, `__ds.errors is empty (${JSON.stringify(errors)})`);
  const end = await t.state();
  t.log(`final: level ${end.hero.level}, xp ${end.hero.xp}, gold ${end.village.gold}, debt ${end.village.debt ?? 0}, expeditions ${end.meta.expeditions} (${end.meta.extractions} extracted, ${end.meta.deaths} died), kills ${end.meta.kills}`);
}
