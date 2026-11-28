// Level map: enter the Ossuary with a seed, read the chart (node states from availableMoves), walk a path room by
// room through the UI, the HUD light drops by the decay per room, refused clicks on unreachable rooms change
// nothing, and the whole level (left to right) is on screen.
export const description = 'run-map: enter the Ossuary, walk the level DAG through map-node clicks, HUD light drops per room';
export const timeoutMs = 90000;

const SEED = 8;

/** Leave whatever room we are in, fighting / looting through the sim where the UI flow is not under test. */
async function backToMap(t) {
  for (let i = 0; i < 400; i++) {
    const s = await t.state();
    const run = s.run;
    if (!run || run.status === 'map' || run.status === 'dead' || run.status === 'aftermath') return run?.status ?? null;
    const room = run.room;
    if (room.phase === 'combat') {
      await t.eval(() => {
        for (let k = 0; k < 60; k++) {
          const r = window.__ds.state().run?.room;
          if (!r || r.phase !== 'combat') break;
          window.__ds.game.advanceCombat();
        }
        window.__ds.game.finishBattle();
      });
      continue;
    }
    if (room.phase === 'prompt' && room.prompt) {
      const choice = room.prompt.choices.find((c) => c.enabled && /leave|move|back/i.test(c.id)) ?? room.prompt.choices.find((c) => c.enabled);
      if (choice && !/leave/.test(choice.id)) {
        await t.eval((id) => window.__ds.game.resolveRoom(id), choice.id);
        continue;
      }
    }
    await t.eval(() => window.__ds.game.leaveRoom());
  }
  throw new Error('could not get back to the map');
}

export async function run(t) {
  t.step('new game and enter the Ossuary');
  await t.goto(`/?fresh=1&seed=${SEED}`);
  await t.newGame({ name: 'Cartographer', origin: 'templar', seed: SEED });
  await t.waitForScreen('village');
  const ready = await t.eval(() => window.__ds.simReady());
  t.assert(ready, 'sim/run must be implemented for this scenario');
  await t.eval(() => window.__ds.game.enterDungeon('ossuary'));
  await t.waitForScreen('level_map');
  await t.waitForTestId('map-chart');
  await t.assertState('a fresh run on the map at full light', (s) => s.run?.status === 'map' && s.run.light === 100 && s.run.position === null);
  await t.screenshot('map-start');

  t.step('node states follow availableMoves: row 0 reachable, the boss known');
  const s0 = await t.state();
  const row0 = s0.run.map.nodes.filter((n) => n.row === 0);
  for (const n of row0) {
    const state = await t.eval((id) => document.querySelector(`[data-testid="map-node-${id}"]`)?.getAttribute('data-state'), n.id);
    t.assert(state === 'reachable', `row-0 node ${n.id} should be reachable, is ${state}`);
  }
  const bossState = await t.eval((id) => document.querySelector(`[data-testid="map-node-${id}"]`)?.getAttribute('data-type'), s0.run.map.bossId);
  t.assert(bossState === 'boss', `boss node shows type ${bossState}`);
  const far = s0.run.map.nodes.find((n) => n.row === 2);
  const farDisabled = await t.eval((id) => document.querySelector(`[data-testid="map-node-${id}"]`)?.disabled, far.id);
  t.assert(farDisabled === true, 'a row-2 node is not enterable from the entrance');

  t.step('hover a reachable room: tooltip with the cost preview');
  await t.hover(`map-node-${row0[0].id}`);
  await t.sleep(150);
  await t.screenshot('map-hover');

  t.step('walk three rooms through the chart; light drops 6 per room');
  let expectedLight = 100;
  for (let step = 0; step < 3; step++) {
    const s = await t.state();
    const moves = s.run.map.nodes.filter((n) => (s.run.position === null ? n.row === 0 : s.run.map.nodes.find((m) => m.id === s.run.position).next.includes(n.id)));
    // prefer a quiet room so the walk is about the map, not the fights
    const pick = moves.find((n) => n.revealed && !['combat', 'elite', 'trap'].includes(n.type)) ?? moves[0];
    const lightBefore = s.run.light;
    await t.click(`map-node-${pick.id}`);
    await t.waitFor((st) => st.run && st.run.position === pick.id, { label: `entered ${pick.id}` });
    const after = await t.state();
    expectedLight = Math.max(0, lightBefore - 6);
    t.assert(after.run.light <= expectedLight, `light ${after.run.light} should be at most ${expectedLight} after entering a room`);
    if (step === 0) await t.screenshot('first-room');
    const status = await backToMap(t);
    if (status !== 'map') {
      t.log(`walk ended early: ${status}`);
      break;
    }
    await t.waitForScreen('level_map');
    const s2 = await t.state();
    const hudLight = await t.eval(() => Number(document.querySelector('[data-testid="hud-light"]')?.getAttribute('data-light')));
    t.assert(hudLight === s2.run.light, `HUD light ${hudLight} = run light ${s2.run.light}`);
  }
  await t.screenshot('map-walked');

  t.step('the walked path: visited nodes, the current one, new reachable rooms');
  const s1 = await t.state();
  const current = await t.eval((id) => document.querySelector(`[data-testid="map-node-${id}"]`)?.getAttribute('data-state'), s1.run.position);
  t.assert(current === 'current', `current node state ${current}`);
  const visited = s1.run.map.nodes.filter((n) => n.visited && n.id !== s1.run.position);
  for (const n of visited) {
    const st = await t.eval((id) => document.querySelector(`[data-testid="map-node-${id}"]`)?.getAttribute('data-state'), n.id);
    t.assert(st === 'visited', `walked node ${n.id} shows ${st}`);
  }

  t.step('a refused click changes nothing');
  const before = JSON.stringify((await t.state()).run);
  const unreachable = s1.run.map.nodes.find((n) => n.row > (s1.run.map.nodes.find((m) => m.id === s1.run.position)?.row ?? 0) + 1);
  if (unreachable) {
    await t.eval((id) => document.querySelector(`[data-testid="map-node-${id}"]`)?.click(), unreachable.id);
    await t.sleep(100);
    t.assert(JSON.stringify((await t.state()).run) === before, 'clicking an unreachable room changed the run');
  }

  t.step('the whole level is on screen, the boss at the right edge');
  const boxes = await t.eval(() =>
    [...document.querySelectorAll('[data-testid^="map-node-"]')].map((e) => {
      const r = e.getBoundingClientRect();
      const st = document.querySelector('[data-testid="stage"]').getBoundingClientRect();
      return { id: e.getAttribute('data-testid').slice(9), type: e.getAttribute('data-type'), inside: r.left >= st.left && r.right <= st.right && r.top >= st.top && r.bottom <= st.bottom, x: r.left };
    }),
  );
  t.assert(boxes.length === s1.run.map.nodes.length && boxes.every((b) => b.inside), 'every room of the level is on screen');
  const boss = boxes.find((b) => b.id === s1.run.map.bossId);
  t.assert(boxes.every((b) => b.x <= boss.x), 'the boss is the right-most room');
}
