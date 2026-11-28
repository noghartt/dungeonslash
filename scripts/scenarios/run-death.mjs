// Death (ADR 0007): a broken hero walks into a fight it cannot survive, with a chalice in the pack and a ruby and
// coins in the secure pouch. The fight is driven through `__ds.game.advanceCombat()`; then the death screen must
// tell what killed, what stays below, what the pouch saved, and the death rule must hold: only the pouch and its
// contents survive, a negative trauma is gained, level and tree are kept. "Wake in Gravenhold" banks the pouch coins.
import { fightOutcome, roomFixture } from './run-lib/fixture.mjs';

export const description = 'run-death: a doomed fight, YOU DIED with cause/lost/pouch/trauma, only the pouch survives, back to the village';
export const timeoutMs = 120000;

function setup({ state, sim }) {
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
}

export async function run(t) {
  await t.goto('/?fresh=1&seed=21');
  t.assert(await t.eval(() => window.__ds.simReady()), 'sim/run must be implemented for this scenario');

  t.step('walk into a fight that cannot be won');
  const fx = await roomFixture({ type: 'elite', seed: 21, origin: 'hunter', minRow: 2, before: setup, accept: (room, st, sim) => room.phase === 'combat' && fightOutcome(st, sim) === 'dead' });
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
  if (dead.lastRun.deathFee) t.assert(await t.exists('death-fee'), 'the Gravedigger\'s fee is shown');
  await t.sleep(4500); // the slow reveal
  await t.screenshot('you-died');

  t.step('wake in Gravenhold');
  await t.click('death-return');
  await t.waitForScreen('village');
  // the Gravedigger's fee (contract-4) comes out of the bank, the rest is debt that the pouch coins repay first:
  // bank − debt moves by exactly +40 coins − fee
  const fee = dead.lastRun.deathFee ?? 0;
  await t.assertState('home: run gone, pouch coins banked (minus the fee), the ruby still in the pouch', (s) => {
    const pouch = s.hero.inventory.equipment.pouch.contents.items;
    return s.run === null && s.village.gold - (s.village.debt ?? 0) === goldBefore - fee + 40 && pouch.some((p) => p.item.baseId === 'ruby') && s.meta.deaths === 1;
  });
}
