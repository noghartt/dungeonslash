// Shared body of run-death / run-death-capped. Death (ADR 0007): a broken hero walks into a fight it cannot survive, with a chalice in the pack and a ruby and
// coins in the secure pouch. The fight is driven through `__ds.game.advanceCombat()`; then the death screen must
// tell what killed, what stays below, what the pouch saved, and the death rule must hold: only the pouch and its
// contents survive, a negative trauma is gained, level and tree are kept. "Wake in Gravenhold" banks the pouch coins.
import { fightOutcome, roomFixture } from './fixture.mjs';

function setup({ state, sim }, home) {
  const hero = state.hero;
  const ctx = { rng: sim.rng.seedRng(5), ids: state.ids };
  const put = (grid, baseId, count) => {
    const item = sim.items.createItem(baseId, ctx, count ? { count } : {});
    for (let y = 0; y < grid.h; y++) for (let x = 0; x < grid.w; x++) if (sim.inv.placeInGrid(grid, item, x, y, false).ok) return item;
    throw new Error(`no room for ${baseId}`);
  };
  put(hero.inventory.equipment.pouch.contents, 'ruby', 2);
  put(hero.inventory.equipment.pouch.contents, 'gold_coins', 40);
  put(hero.inventory.equipment.backpack.contents, 'silver_chalice');
  put(hero.inventory.pockets, 'gold_coins', 25);
  // half dead already: the torso and the head hang by a thread
  hero.body.parts.torso.hp = 2;
  hero.body.parts.head.hp = 1;
  // nearly broke at home: the Gravedigger's fee cannot be paid in full, the rest becomes debt (contract-4/R7)
  state.village.gold = home.gold;
  state.village.debt = home.debt;
}

export async function deathScenario(t, home) {
  await t.goto('/?fresh=1&seed=21');
  t.assert(await t.eval(() => window.__ds.simReady()), 'sim/run must be implemented for this scenario');

  t.step('walk into a fight that cannot be won');
  const fx = await roomFixture({ type: 'elite', seed: 21, origin: 'hunter', minRow: 2, before: (c) => setup(c, home), accept: (room, st, sim) => room.phase === 'combat' && fightOutcome(st, sim) === 'dead' });
  t.log(`death fixture: seed ${fx.seed}, node ${fx.nodeId}`);
  await t.loadState(fx.state);
  await t.waitForScreen('battle');
  const before = await t.state();
  const pouchBefore = before.hero.inventory.equipment.pouch.contents.items.map((p) => `${p.item.baseId}×${p.item.stack}`).sort();
  const level = before.hero.level;
  const goldBefore = before.village.gold;

  t.step('the fight (driven) ends in death');
  await t.eval(() => {
    for (let k = 0; k < 3000; k++) {
      const s = window.__ds.state();
      if (!s.run?.room || s.run.room.phase !== 'combat') break;
      window.__ds.game.advanceCombat();
    }
    window.__ds.game.finishBattle();
  });
  await t.waitForScreen('death');
  await t.waitForTestId('death-title');

  t.step('the death rule: only the pouch survives');
  const dead = await t.state();
  const eq = dead.hero.inventory.equipment;
  t.assert(dead.run.status === 'dead' && dead.lastRun?.outcome === 'dead', 'run dead, lastRun filled');
  t.assert(Object.entries(eq).every(([slot, item]) => (slot === 'pouch' ? item !== null : item === null)), `only the pouch is still equipped: ${JSON.stringify(Object.fromEntries(Object.entries(eq).map(([k, v]) => [k, v?.baseId ?? null])))}`);
  t.assert(dead.hero.inventory.pockets.items.length === 0, 'pockets emptied');
  t.assert(dead.hero.inventory.scrolls.every((x) => x === null), 'prepared scrolls lost');
  const pouchAfter = eq.pouch.contents.items.map((p) => `${p.item.baseId}×${p.item.stack}`).sort();
  t.assert(JSON.stringify(pouchAfter) === JSON.stringify(pouchBefore), `the pouch kept its contents: ${pouchAfter} vs ${pouchBefore}`);
  t.assert(dead.lastRun.items.some((r) => r.baseId === 'silver_chalice'), 'the chalice is listed as lost');
  t.assert(dead.lastRun.traumasGained.length >= 1, 'a trauma from the ordeal');
  t.assert(dead.hero.level === level, 'the level is kept');

  t.step('the screen tells it');
  const cause = await t.eval(() => document.querySelector('[data-testid="death-cause"]')?.getAttribute('data-cause'));
  t.assert(cause === dead.lastRun.cause, `cause shown: ${cause}`);
  const lostUnits = await t.eval(() => Number(document.querySelector('[data-testid="death-lost"]')?.getAttribute('data-count')));
  t.assert(lostUnits === dead.lastRun.items.length, `lost rows shown ${lostUnits} / ${dead.lastRun.items.length}`);
  t.assert(await t.exists('death-pouch-item-ruby'), 'the ruby is shown as kept');
  t.assert(await t.exists(`death-trauma-${dead.lastRun.traumasGained[0]}`), 'the trauma is shown');
  if (dead.lastRun.wounds.includes('deathsDoorRecovery') || (dead.lastRun.conditions ?? []).length) {
    const cond = await t.text('death-conditions');
    t.assert(/Death's Door Recovery/i.test(cond) || (dead.lastRun.conditions ?? []).length > 0, `Death's Door Recovery is a passing condition, not a wound: "${cond}"`);
    const wounds = (await t.exists('death-wounds')) ? await t.text('death-wounds') : '';
    t.assert(!/Death's Door Recovery/i.test(wounds), 'it is not listed among the wounds');
  }
  if (dead.hero.mind.affliction) t.assert(await t.exists('death-affliction'), 'a lasting affliction is called out (the Gravedigger does not cure the mind)');
  t.step('the Gravedigger bills the patching (death debt, contract-4 / R7)');
  const L = dead.lastRun;
  const debtBefore = before.village.debt ?? 0;
  t.assert((L.feePaid ?? 0) + (L.debtAdded ?? 0) === (L.deathFee ?? 0), `fee = paid + debt (${L.feePaid} + ${L.debtAdded} vs ${L.deathFee})`);
  t.assert((L.feePaid ?? 0) <= Math.floor((goldBefore * 50) / 100), `the Vault pays at most half of what it holds (${goldBefore} banked → paid ${L.feePaid})`);
  t.assert(dead.village.debt === L.debt && L.debt === Math.min(300, debtBefore + (L.debtAdded ?? 0)) && L.debt <= 300, `debt ${debtBefore} + ${L.debtAdded} → ${L.debt}, never above DEBT_CAP`);
  if (debtBefore < 300) t.assert((L.deathFee ?? 0) >= 25 && (L.debtAdded ?? 0) > 0, `a fee of at least 25, partly owed (${L.deathFee})`);
  const fee = await t.eval(() => {
    const e = document.querySelector('[data-testid="death-fee"]');
    return e ? { fee: Number(e.getAttribute('data-fee')), paid: Number(e.getAttribute('data-paid')), debt: Number(e.getAttribute('data-debt')), text: e.textContent } : null;
  });
  t.assert(fee && fee.fee === (L.deathFee ?? 0) && fee.paid === (L.feePaid ?? 0) && fee.debt === L.debt, `the death screen shows fee, paid and debt: ${JSON.stringify(fee)}`);
  t.assert(/owed/i.test(fee.text) && /\+10%/.test(fee.text) && /half/i.test(fee.text) && fee.text.includes(`${L.debt} / 300`), `the receipt says what is owed, the debt against its cap, how it is repaid and what it costs: "${fee.text}"`);
  if (!L.deathFee) t.assert(/written off/i.test(fee.text), `a patching the cap wrote off says so: "${fee.text}"`);
  await t.sleep(4500); // the slow reveal
  await t.screenshot('you-died');
  const box = await t.eval(() => {
    const r = document.querySelector('[data-testid="death-return"]').getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: window.innerWidth, h: window.innerHeight };
  });
  t.assert(box.l >= 0 && box.t >= 0 && box.r <= box.w && box.b <= box.h, `Wake in Gravenhold lies inside the ${box.w}×${box.h} viewport: ${JSON.stringify(box)}`);

  t.step('wake in Gravenhold');
  await t.click('death-return');
  await t.waitForScreen('village');
  // the Gravedigger's fee (contract-4) comes out of the bank, the rest is debt that the pouch coins repay first:
  // bank − debt moves by exactly +40 coins − fee
  const owed = L.debt ?? 0;
  const repay = Math.min(owed, Math.ceil((40 * 50) / 100));
  await t.assertState('home: half of the pouch coins repay the debt, half is banked; the ruby still in the pouch', (s) => {
    const pouch = s.hero.inventory.equipment.pouch.contents.items;
    return s.run === null && (s.village.debt ?? 0) === owed - repay && s.village.gold === goldBefore - (L.feePaid ?? 0) + 40 - repay && pouch.some((p) => p.item.baseId === 'ruby') && s.meta.deaths === 1;
  });
}
