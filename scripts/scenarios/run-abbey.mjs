// The Drowned Abbey (post-MVP, ADR 0029), end to end through the UI: locked at the Gate with its own rule in words, opened by the
// Cathedral's first boss, entered through the Gate, its map with flooded rooms, a first room fought on the battle screen, its rooms
// (curio, shrine, rest, trap, chest, event), and a fight against each of its creatures — the rank and file, the eel horror, the
// Tidebound Abbess — with the drowning status and the flood's curse on the HUD. Every state is built with the real sim.
import { advanceUntil, buildFight } from './battle-lib/fixture.mjs';
import { abbeyVillage, prepareForAbbey, roomFixture } from './run-lib/fixture.mjs';

export const description = 'run-abbey: the Gate (locked → open), enter the Drowned Abbey, flooded map, a fight through the UI, its rooms, every creature and the boss';
export const timeoutMs = 300000;

const ABBEY = 'drowned_abbey';

async function openGate(t) {
  await t.waitForScreen('village');
  await t.click('village-building-gate');
  await t.waitForScreen('dungeon_select');
  await t.waitForTestId('dungeon_select-cards');
}

const attr = (t, testid, name) => t.eval((id, a) => document.querySelector(`[data-testid="${id}"]`)?.getAttribute(a) ?? null, testid, name);

/** Load a fight fixture, wait for the battle screen (behind the abbey's loading screen the first time) and its HUD. */
async function showFight(t, fx, label) {
  await t.loadState(fx.state);
  await t.waitForScreen('battle');
  await t.waitForTestId('battle-hud');
  await t.assertCanvasPainted('[data-testid="stage-canvas"]');
  const foes = (await t.state()).run.room.combat.combatants.filter((c) => c.kind !== 'hero');
  for (const e of foes) t.assert(await t.exists(`battle-enemy-${e.id}`), `${label}: a plate for ${e.name}`);
  await t.eval(() => window.__ds.stage.advance(700));
  return foes;
}

export async function run(t) {
  await t.goto('/?fresh=1&seed=12');
  t.assert(await t.eval(() => window.__ds.simReady()), 'sim/run must be implemented for this scenario');

  t.step('the Gate, before the Cathedral is beaten: the abbey is locked and says why');
  await t.loadState(await abbeyVillage({ open: false }));
  await openGate(t);
  t.assert((await attr(t, 'dungeon_select-state-drowned_abbey', 'data-unlocked')) === 'false', 'the abbey is locked while the Cathedral stands');
  const note = await t.text('dungeon_select-locknote-drowned_abbey');
  t.assert(/Crimson Cathedral/.test(note), `the lock note names the rule (got "${note}")`);
  t.assert(await t.eval(() => document.querySelector('[data-testid="dungeon_select-enter-drowned_abbey"]')?.disabled === true), 'its Enter button is disabled');
  t.assert(/Tier III/.test(await t.text('dungeon_select-danger-drowned_abbey')) && /Tuned Lv 12\b/.test(await t.text('dungeon_select-danger-drowned_abbey')), 'tier III, tuned for level 12');
  t.assert(/Tidebound Abbess/.test(await t.text('dungeon_select-boss-drowned_abbey')), 'its boss is named');
  t.assert(/Aquatic/.test(await t.text('dungeon_select-enemies-drowned_abbey')), 'its families are listed');
  await t.screenshot('gate-locked');

  t.step('the first boss of the Cathedral is dead: the abbey opens');
  await t.loadState(await abbeyVillage());
  await openGate(t);
  t.assert((await attr(t, 'dungeon_select-state-drowned_abbey', 'data-unlocked')) === 'true', 'the abbey is open');
  t.assert(!(await t.exists('dungeon_select-locknote-drowned_abbey')), 'no lock note on an open dungeon');
  t.assert((await attr(t, 'dungeon_select-danger-drowned_abbey', 'data-under')) === 'no', 'a level-12 hero is at its tier');
  await t.screenshot('gate-open');

  t.step('enter through the Gate');
  await t.click('dungeon_select-enter-drowned_abbey');
  await t.clickIfPresent('dungeon_select-confirm-enter', { timeout: 800 });
  await t.waitForScreen('level_map');
  await t.waitForTestId('map-chart');
  await t.assertState('a run in the Drowned Abbey, depth 1, on the map', (s) => s.run?.dungeon === ABBEY && s.run.depth === 1 && s.run.status === 'map' && s.village.unlockedDungeons.includes(ABBEY));
  const s0 = await t.state();
  const flooded = s0.run.map.nodes.filter((n) => n.flooded);
  t.log(`level map: ${s0.run.map.nodes.length} rooms, ${flooded.length} flooded (${flooded.map((n) => `${n.id}:${n.type}`).join(' ')})`);
  t.assert(flooded.every((n) => n.row > 0 && !['rest', 'merchant', 'exit', 'boss'].includes(n.type)), 'only rooms that may flood are flooded');
  const shown = flooded.filter((n) => n.revealed);
  for (const n of shown) t.assert((await attr(t, `map-node-${n.id}`, 'data-flooded')) === 'true', `the chart marks ${n.id} as flooded`);
  for (const n of s0.run.map.nodes.filter((x) => x.revealed && !x.flooded)) t.assert((await attr(t, `map-node-${n.id}`, 'data-flooded')) === null, `${n.id} is dry on the chart`);
  if (shown.length > 0) {
    await t.hover(`map-node-${shown[0].id}`);
    await t.sleep(200);
  }
  await t.screenshot('map');

  t.step('the first room: a fight, played on the battle screen');
  const first = s0.run.map.nodes.find((n) => n.row === 0);
  await t.click(`map-node-${first.id}`);
  await t.waitForScreen('battle');
  await t.waitForTestId('battle-hud');
  await t.assertState('fighting the abbey\'s own', (s) => s.run.room.combat.combatants.filter((c) => c.kind !== 'hero').every((c) => ['drowned_monk', 'fishman', 'abyssal_priest'].includes(c.defId)));
  await t.eval(() => window.__ds.stage.advance(600));
  await t.screenshot('first-fight');
  await t.click('battle-speed-4');
  const done = await advanceUntil(t, (s, screen) => screen !== 'battle' || !s?.active, { step: 500, label: 'the first fight is over' });
  t.log(`first fight left: ${JSON.stringify(done)}`);
  const after = await t.state();
  t.assert((await t.screen()) !== 'battle', 'the battle screen was left');
  t.log(`after the first fight: run ${after.run?.status ?? 'none'}, room ${after.run?.room?.phase ?? '-'}`);
  await t.screenshot('after-first-fight');

  t.step('its rooms: a curio, a shrine, a rest, a trap, a chest, an event');
  for (const type of ['curio', 'shrine', 'rest', 'trap', 'treasure', 'event']) {
    const fx = await roomFixture({ type, dungeon: ABBEY, seed: 21, prepare: (ctx) => prepareForAbbey(ctx, 21) });
    await t.loadState(fx.state);
    await t.waitForScreen('room');
    await t.waitForTestId('room-feed');
    await t.sleep(1300); // the hero walks in
    const st = await t.state();
    t.assert(st.run.dungeon === ABBEY && st.run.room.type === type, `in a ${type} room of the abbey`);
    t.log(`${type}: ${st.run.room.detail.eventId ?? '-'}${st.run.map.nodes.find((n) => n.id === st.run.room.nodeId)?.flooded ? ' (flooded)' : ''}`);
    await t.screenshot(`room-${type}`);
  }

  t.step('a flooded room: the water takes light on the way in and lays its curse on the fight');
  const wet = await roomFixture({ type: 'combat', dungeon: ABBEY, seed: 5, minRow: 1, prepare: (ctx) => prepareForAbbey(ctx, 5), before: ({ state }) => {
    // the next combat room is made a flooded one (the sim decides the rest)
    for (const n of state.run.map.nodes) if (n.type === 'combat' && n.row >= 1) n.flooded = true;
  } });
  await t.loadState(wet.state);
  await t.waitForScreen('battle');
  await t.waitForTestId('battle-hud');
  await t.assertState('the fight carries the flood as a curse', (s) => s.run.room.combat.context.buffs?.some((b) => b.id === 'flood' && b.positive === false));
  t.assert(await t.exists('battle-hero-curse-flood'), 'the flood\'s curse is on the hero\'s plate');
  t.assert(/water/i.test((await attr(t, 'battle-hero-curse-flood', 'data-curse')) ?? ''), 'and it is named');
  await t.eval(() => window.__ds.stage.advance(600));
  await t.hover('battle-hero-curse-flood');
  await t.sleep(200);
  await t.screenshot('flooded-fight');

  t.step('the rank and file: a drowned monk, a fishman, an abyssal priest');
  const abbeyFight = (o) => buildFight({ seed: 12, dungeon: ABBEY, prepare: (ctx) => prepareForAbbey(ctx, 12), ...o, context: { dungeon: ABBEY, light: 90, ...(o.context ?? {}) } });
  // a seed in which the hero is dragged under: the drowning status must reach the HUD
  const rank = await abbeyFight({ enemies: ['drowned_monk', 'fishman', 'abyssal_priest'], pick: (events) => events.some((e) => e.type === 'statusApplied' && e.status === 'drowning' && e.target === 'hero') });
  await showFight(t, rank, 'rank and file');
  await t.screenshot('fight-monk-fishman-priest');
  await t.click('battle-speed-4');
  // the fixture's fight seed drowns the hero: play until the HUD shows it on his plate
  const shownDrowning = () => t.eval(() => !!document.querySelector('[data-testid="battle-hero"] [data-status="drowning"]'));
  await advanceUntil(t, async (s, screen) => screen !== 'battle' || !s?.active || (await shownDrowning()), { step: 150, max: 200000, label: 'the hero is held under' });
  t.assert(await shownDrowning(), 'the drowning status is on the hero\'s plate');
  await t.click('battle-pause');
  await t.hover('battle-hero');
  await t.screenshot('fight-drowning');
  await t.click('battle-pause');

  t.step('the elite: the eel horror');
  const eel = await abbeyFight({ enemies: ['eel_horror'], context: { roomType: 'elite' } });
  const eelFoes = await showFight(t, eel, 'elite');
  t.assert(eelFoes.length === 1 && eelFoes[0].tier === 'elite' && eelFoes[0].parts.some((p) => p.id === 'maw') && eelFoes[0].parts.some((p) => p.id === 'tail'), 'the eel stands on its own body: maw, tail coil, feelers');
  await t.screenshot('fight-eel-horror');
  await t.eval(() => window.__ds.stage.advance(4000));
  await t.screenshot('fight-eel-horror-action');

  t.step('the boss: the Tidebound Abbess, to her High Tide');
  const boss = await abbeyFight({ enemies: ['tidebound_abbess'], context: { roomType: 'boss', canFlee: false }, pick: (events) => events.some((e) => e.type === 'phaseChange') });
  const bossFoes = await showFight(t, boss, 'boss');
  t.assert(bossFoes[0].tier === 'boss' && bossFoes[0].size === 2, 'the Abbess fills two ranks');
  // on the first level she has one phase: her plate marks one threshold, not the three of her def
  t.assert((await t.eval(() => document.querySelector('[data-def="tidebound_abbess"]')?.getAttribute('data-marks'))) === '55', 'one phase mark on a level-1 Abbess (High Tide at 55%)');
  await t.screenshot('fight-abbess');
  await t.click('battle-speed-4');
  // the fixture's fight seed reaches her first phase: play until her plate says so
  const phase = () => t.eval(() => Number(document.querySelector('[data-def="tidebound_abbess"]')?.getAttribute('data-phase') ?? -1));
  await advanceUntil(t, async (s, screen) => screen !== 'battle' || !s?.active || (await phase()) >= 0, { step: 300, max: 240000, label: 'the Abbess changes' });
  t.assert((await phase()) === 0, 'the Abbess is at High Tide on her plate');
  t.assert((await t.eval(() => document.querySelector('[data-def="tidebound_abbess"]')?.getAttribute('data-marks'))) === '', 'no further phase waits on the first level');
  await t.assertState('her form in the sim is the high tide', (st) => st.run.room.combat.combatants.find((c) => c.tier === 'boss')?.form === 'high_tide' || st.run.room.combat.outcome !== null);
  await t.eval(() => window.__ds.stage.advance(1200));
  await t.screenshot('fight-abbess-high-tide');

  t.step('death in the abbey: the eel takes a hero who walked in half dead; You Died names it');
  const doomed = await abbeyFight({ enemies: ['eel_horror'], context: { roomType: 'elite' }, edit: ({ hero }) => {
    hero.body.parts.torso.hp = 2;
    hero.body.parts.head.hp = 1;
  }, pick: (events) => events.some((e) => e.type === 'death' && e.target === 'hero') });
  t.assert(doomed.final.outcome === 'defeat', `the fixture's fight is lost (${doomed.final.outcome})`);
  await t.loadState(doomed.state);
  await t.waitForScreen('battle');
  await t.eval(() => {
    for (let k = 0; k < 3000; k++) {
      const st = window.__ds.state();
      if (!st.run?.room || st.run.room.phase !== 'combat') break;
      window.__ds.game.advanceCombat();
    }
    window.__ds.game.finishBattle();
  });
  await t.waitForScreen('death');
  await t.waitForTestId('death-title');
  await t.assertState('dead in the Drowned Abbey', (st) => st.run?.status === 'dead' && st.lastRun?.dungeon === ABBEY && st.lastRun.outcome === 'dead');
  await t.sleep(1500);
  await t.screenshot('death');

  const errors = await t.eval(() => window.__ds.errors.slice());
  t.assert(errors.length === 0, `__ds.errors not empty: ${JSON.stringify(errors)}`);
}
