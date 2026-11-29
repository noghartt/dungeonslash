// Rooms: a treasure chest opened and looted into the pack (Take all), the same chest with a full pack (the pile
// keeps what does not fit), a curio searched, a text event with a stat check, a rest site (a ration buys rest),
// the peddler's counter. Every room is a seeded state built with the real sim (run-lib/fixture.mjs) and loaded
// into the page; every decision is a click on the room's own buttons.
import { fillPack, roomFixture, wound } from './run-lib/fixture.mjs';

export const description = 'run-rooms: treasure loot (take all / full pack), curio search, event stat check, rest site, peddler';
export const timeoutMs = 120000;

/** Count of every item (stack-aware) the hero carries, by base id. */
function carried(s) {
  const out = {};
  const walk = (grid) => {
    for (const p of grid?.items ?? []) {
      out[p.item.baseId] = (out[p.item.baseId] ?? 0) + p.item.stack;
      if (p.item.contents) walk(p.item.contents);
    }
  };
  const inv = s.hero.inventory;
  walk(inv.pockets);
  for (const it of Object.values(inv.equipment)) if (it?.contents) walk(it.contents);
  return out;
}
const total = (m) => Object.values(m).reduce((a, b) => a + b, 0);

async function enter(t, fixture, label) {
  t.log(`${label}: seed ${fixture.seed}, node ${fixture.nodeId}`);
  await t.loadState(fixture.state);
  await t.waitForScreen('room');
  await t.waitForTestId('room-feed');
  await t.sleep(1200); // the hero walks in
}

export async function run(t) {
  await t.goto('/?fresh=1&seed=3');
  const ready = await t.eval(() => window.__ds.simReady());
  t.assert(ready, 'sim/run must be implemented for this scenario');

  t.step('treasure: open the chest, take all');
  const chest = await roomFixture({ type: 'treasure', seed: 3, accept: (r) => r.detail.type === 'treasure' && !r.detail.locked && !r.detail.mimic });
  await enter(t, chest, 'treasure');
  await t.screenshot('treasure-prompt');
  await t.assertState('chest closed, prompt open', (s) => s.run.room.phase === 'prompt' && !s.run.room.detail.opened);
  await t.click('room-choice-open');
  await t.waitFor((s) => s.run.room?.phase === 'loot' || s.run.room?.phase === 'done', { label: 'chest opened' });
  let s = await t.state();
  t.assert(s.run.room.detail.opened, 'the chest is open');
  if (s.run.room.phase === 'loot') {
    await t.waitForTestId('loot-panel');
    await t.screenshot('treasure-loot');
    const before = carried(s);
    const pile = s.run.room.loot.items.length;
    await t.click('loot-take-all');
    await t.waitFor((st) => (st.run.room.loot?.items.length ?? 0) < pile, { label: 'loot taken' });
    s = await t.state();
    t.assert(total(carried(s)) > total(before), 'the pack holds more after Take all');
    await t.screenshot('treasure-taken');
  }
  await t.click('room-leave');
  await t.waitForScreen('level_map');
  await t.assertState('back on the map, the chest room walked', (st) => st.run.status === 'map' && st.run.map.nodes.find((n) => n.id === chest.nodeId).visited);

  t.step('treasure with a full pack: the pile keeps what does not fit');
  const full = await roomFixture({ type: 'treasure', seed: chest.seed, accept: (r) => r.detail.type === 'treasure' && !r.detail.locked && !r.detail.mimic, edit: fillPack });
  await enter(t, full, 'full pack');
  await t.click('room-choice-open');
  await t.waitFor((st) => st.run.room?.phase !== 'prompt', { label: 'chest opened' });
  s = await t.state();
  if (s.run.room.phase === 'loot') {
    const pileBefore = s.run.room.loot.items.length;
    await t.click('loot-take-all');
    await t.sleep(200);
    const after = await t.state();
    const left = after.run.room.loot?.items.length ?? 0;
    t.assert(left > 0, `a full pack leaves loot on the floor (pile ${pileBefore} → ${left})`);
    await t.screenshot('treasure-full-pack');
    const leaveText = await t.text('room-leave');
    t.assert(/behind/i.test(leaveText), `the leave button warns about what stays behind: "${leaveText}"`);
  } else t.log('the full-pack chest rolled no loot; nothing to refuse');

  t.step('curio: search it');
  const curio = await roomFixture({ type: 'curio', seed: 5, accept: (r) => r.phase === 'prompt' && !!r.prompt?.choices.some((c) => c.enabled && c.chance !== undefined) });
  await enter(t, curio, 'curio');
  await t.screenshot('curio-prompt');
  const cs = await t.state();
  const search = cs.run.room.prompt.choices.find((c) => c.enabled && c.chance !== undefined);
  const shownChance = await t.eval((id) => document.querySelector(`[data-testid="room-choice-${id}"]`)?.getAttribute('data-chance'), search.id);
  t.assert(Number(shownChance) === search.chance, `the choice shows the sim's odds (${shownChance} vs ${search.chance})`);
  const logBefore = cs.run.room.log.length;
  await t.click(`room-choice-${search.id}`);
  await t.waitFor((st) => st.run?.room && (st.run.room.log.length > logBefore || st.run.room.phase !== 'prompt'), { label: 'curio resolved' });
  await t.sleep(250);
  await t.screenshot('curio-outcome');
  if (await t.exists('room-outcome')) {
    const outcome = await t.text('room-outcome');
    const last = (await t.state()).run.room.log.at(-1)?.text ?? '';
    t.assert(!last || !outcome.includes(last), 'the outcome panel does not echo the feed');
  }

  t.step('event with a stat check');
  const ev = await roomFixture({ type: 'event', seed: 2, accept: (r) => r.phase === 'prompt' && !!r.prompt?.choices.some((c) => c.enabled && c.chance !== undefined) });
  await enter(t, ev, 'event');
  await t.screenshot('event-prompt');
  const es = await t.state();
  const disabled = es.run.room.prompt.choices.filter((c) => !c.enabled);
  for (const c of disabled) {
    const isDisabled = await t.eval((id) => document.querySelector(`[data-testid="room-choice-${id}"]`)?.disabled, c.id);
    t.assert(isDisabled === true, `disabled choice ${c.id} is not clickable`);
  }
  // R8 (contract-10): what a choice can end in is printed on it, and a disabled one names what is missing
  for (const c of es.run.room.prompt.choices) {
    if (c.risks?.length) {
      const shown = await t.eval((id) => document.querySelector(`[data-testid="room-choice-${id}-risks"]`)?.getAttribute('data-risks'), c.id);
      t.assert(shown === c.risks.join(' '), `choice ${c.id} shows its risks ${c.risks} (got ${shown})`);
    }
    if (!c.enabled && c.disabledText) {
      const txt = await t.text(`room-choice-${c.id}`);
      t.assert(txt.includes(c.disabledText) && !/Not here/.test(txt), `disabled ${c.id} says "${c.disabledText}"`);
    }
  }
  const checked = es.run.room.prompt.choices.find((c) => c.enabled && c.chance !== undefined);
  await t.click(`room-choice-${checked.id}`);
  await t.waitFor((st) => !st.run?.room || st.run.room.log.length > es.run.room.log.length || st.run.status !== 'room', { label: 'event resolved' });
  await t.sleep(250);
  await t.screenshot('event-outcome');
  const lines = await t.eval(() => [...document.querySelectorAll('[data-testid="room-feed-line"]')].map((e) => e.textContent));
  t.assert(lines.some((l) => /check/i.test(l)), `the feed reports the stat check: ${JSON.stringify(lines)}`);

  t.step('rest site: a ration buys rest');
  const rest = await roomFixture({ type: 'rest', seed: 1, minRow: 2, edit: (c) => wound(c, 24, 60) });
  await enter(t, rest, 'rest');
  await t.screenshot('rest-prompt');
  const rs = await t.state();
  const vital = await t.eval(() => document.querySelector('[data-testid="hud-vital"]')?.getAttribute('data-part'));
  t.assert(vital === 'torso', `the HUD names the weakest vital part (the wounded torso), got ${vital}`);
  const rations = carried(rs).ration ?? 0;
  const stress = rs.hero.mind.stress;
  const restChoice = rs.run.room.prompt.choices.find((c) => c.id === 'rest');
  t.assert(restChoice, 'the rest site offers to rest');
  if (rations > 0) {
    await t.click('room-choice-rest');
    await t.waitFor((st) => st.run.room?.detail.rested, { label: 'rested' });
    const after = await t.state();
    t.assert((carried(after).ration ?? 0) === rations - 1, 'resting ate one ration');
    t.assert(after.hero.mind.stress < stress, `stress fell (${stress} → ${after.hero.mind.stress})`);
    await t.waitForTestId('inventory-panel');
    await t.screenshot('rest-prepare-scrolls');
    await t.click('room-pack');
    await t.sleep(100);
    t.assert(!(await t.exists('inventory-panel')), 'the pack closes after resting too');
  } else {
    const off = await t.eval(() => document.querySelector('[data-testid="room-choice-rest"]')?.disabled);
    t.assert(off === true, 'without a ration the rest choice is disabled');
  }

  t.step('rest site with a mangled leg and no surgery kit: the panel says the rest will not mend it (#1059)');
  const crippled = await roomFixture({
    type: 'rest',
    seed: 1,
    minRow: 2,
    edit: ({ state, sim }) => {
      const hero = state.hero;
      const kits = sim.inv.countItems(hero, 'field_surgery_kit');
      if (kits) sim.inv.consumeItems(hero, 'field_surgery_kit', kits);
      hero.body.parts.legR.hp = 0;
      hero.body.parts.legR.condition = 'mangled';
      hero.body.wounds.push({ id: 'w-test-legR', type: 'mangled', part: 'legR', roomsUntreated: 0, treated: false });
    },
  });
  await enter(t, crippled, 'rest, mangled leg');
  const notes = await t.eval(() => [...document.querySelectorAll('[data-testid="room-prompt-note"]')].map((e) => e.textContent));
  t.assert(notes.some((n) => /leg mangled/i.test(n) && /Field Surgery Kit/i.test(n)), `the rest prompt names the mangled leg and what would set it: ${JSON.stringify(notes)}`);
  await t.screenshot('rest-wound-notes');

  t.step('rest site without a ration: the sim decides now, not when the room was entered');
  const hungry = await roomFixture({
    type: 'rest',
    seed: 1,
    minRow: 2,
    // rations gone AFTER entering: the stored room.prompt still says "rest" is possible
    edit: ({ state, sim }) => {
      const n = sim.inv.countItems(state.hero, 'ration');
      if (n) sim.inv.consumeItems(state.hero, 'ration', n);
    },
  });
  t.assert(hungry.state.run.room.prompt.choices.find((c) => c.id === 'rest')?.enabled === true, 'fixture: the stored prompt is stale');
  await enter(t, hungry, 'rest, no ration');
  const off = await t.eval(() => document.querySelector('[data-testid="room-choice-rest"]')?.disabled);
  t.assert(off === true, 'Rest is disabled once the last ration is gone');
  const reason = await t.eval(() => document.querySelector('[data-testid="room-choice-rest"]')?.getAttribute('data-reason'));
  t.assert(reason === 'no_ration', `reason no_ration, got ${reason}`);

  t.step('peddler');
  const shop = await roomFixture({ type: 'merchant', seed: 1, minRow: 2 });
  await enter(t, shop, 'peddler');
  await t.waitForTestId('shop-panel');
  await t.screenshot('peddler');

  t.step('the return bell: always in sight, asks before it rings');
  const noBell = await roomFixture({ type: 'curio', seed: 5 });
  await enter(t, noBell, 'no bell');
  const bellOff = await t.eval(() => document.querySelector('[data-testid="room-return-bell"]')?.disabled);
  t.assert(bellOff === true, 'without a bell the button is there but disabled');
  const belled = await roomFixture({
    type: 'curio',
    seed: 5,
    edit: ({ state, sim }) => {
      const bell = sim.items.createItem('return_bell', { rng: sim.rng.seedRng(3), ids: state.ids }, {});
      const pack = state.hero.inventory.equipment.backpack.contents;
      for (let y = 0; y < pack.h; y++) for (let x = 0; x < pack.w; x++) if (sim.inv.placeInGrid(pack, bell, x, y, false).ok) return;
      throw new Error('no room for the bell');
    },
  });
  await enter(t, belled, 'bell');
  await t.click('room-return-bell');
  await t.waitForTestId('return-bell-confirm');
  await t.screenshot('bell-confirm');
  await t.click('return-bell-cancel');
  await t.sleep(100);
  await t.assertState('cancel changes nothing', (st) => st.run.status === 'room');
  await t.click('room-return-bell');
  await t.click('return-bell-ring');
  await t.waitForScreen('extraction');
  await t.assertState('extracted by the bell, the bell spent', (st) => st.run.status === 'extracted' && st.lastRun.method === 'return_bell');
}
