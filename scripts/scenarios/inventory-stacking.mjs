// Stacking (user report: the spoils showed torch bundles ×2 next to a carried torch bundle ×2 that never merged):
// identical stackables merge into a carried partial stack whatever their provenance, the overflow stays where it
// came from (drag) or lands in a free cell (Take all), the count badges show the new stacks, and the found units are
// remembered for the extraction summary. The room is a real treasure room (run-lib/fixture.mjs) whose spoils are
// replaced by a seeded pile.
import { roomFixture } from './run-lib/fixture.mjs';
import { dragItem } from './inventory-lib/mouse.mjs';

export const description = 'inventory-stacking: drag spoils onto a carried partial stack (overflow stays), Take all tops up partial stacks';
export const timeoutMs = 60000;

/** Every stack of a base the hero carries: [{ id, stack, foundUnits, foundThisRun }]. */
function stacks(s, baseId) {
  const out = [];
  const walk = (grid) => {
    for (const p of grid?.items ?? []) {
      if (p.item.baseId === baseId) out.push({ id: p.item.id, stack: p.item.stack, foundThisRun: !!p.item.foundThisRun, foundUnits: p.item.foundUnits });
      if (p.item.contents) walk(p.item.contents);
    }
  };
  const inv = s.hero.inventory;
  walk(inv.pockets);
  for (const it of Object.values(inv.equipment)) if (it?.contents) walk(it.contents);
  return out;
}
const units = (list) => list.reduce((n, i) => n + i.stack, 0);
const found = (list) => list.reduce((n, i) => n + (i.foundThisRun ? (i.foundUnits ?? i.stack) : 0), 0);

export async function run(t) {
  const ids = {};
  const fx = await roomFixture({
    type: 'treasure',
    seed: 3,
    accept: (r) => r.detail.type === 'treasure' && !r.detail.mimic,
    edit: ({ state, hero, sim }) => {
      const ctx = { rng: sim.rng.seedRng(17), ids: state.ids };
      const bag = hero.inventory.equipment.backpack.contents;
      const grids = [bag, hero.inventory.pockets, hero.inventory.equipment.belt?.contents].filter(Boolean);
      // the carried kit: exactly one torch-bundle stack ×2 in the satchel and one bandage stack ×3
      for (const g of grids) g.items = g.items.filter((p) => p.item.baseId !== 'torch_bundle' && p.item.baseId !== 'bandage');
      const bundles = sim.items.createItem('torch_bundle', ctx, { count: 2 });
      const spot = sim.inv.findSpace(bag, bundles);
      if (!spot || !sim.inv.placeInGrid(bag, bundles, spot.x, spot.y, spot.rotated).ok) throw new Error('fixture: no room for the torch bundles');
      const bandages = sim.items.createItem('bandage', ctx, { count: 3 });
      if (!sim.inv.autoPlace(bag, bandages).ok) throw new Error('fixture: no room for the bandages');
      ids.bundles = bundles.id;
      ids.bandages = bandages.id;
      // the spoils: found torch bundles ×2 and found bandages ×4
      const pile = sim.inv.createGrid('loot', 8, 4, 'cells');
      const lootBundles = sim.items.createItem('torch_bundle', ctx, { count: 2 });
      const lootBandages = sim.items.createItem('bandage', ctx, { count: 4 });
      for (const it of [lootBundles, lootBandages]) it.foundThisRun = true;
      sim.inv.placeInGrid(pile, lootBundles, 3, 0, false);
      sim.inv.placeInGrid(pile, lootBandages, 5, 1, false);
      ids.lootBundles = lootBundles.id;
      ids.lootBandages = lootBandages.id;
      state.run.room.loot = pile;
      state.run.room.phase = 'loot';
      state.run.room.detail.opened = true;
    },
  });

  await t.goto('/?fresh=1&seed=3');
  t.assert(await t.eval(() => window.__ds.simReady()), 'sim/run must be implemented for this scenario');
  await t.loadState(fx.state);
  await t.waitForScreen('room');
  await t.waitForTestId('loot-panel');
  await t.sleep(1200); // the hero walks in
  await t.screenshot('spoils-before');

  t.step('drag the spoils torch bundles ×2 onto the carried ×2: it tops up to 3, one stays on the floor');
  await dragItem(t, `inv-item-${ids.lootBundles}`, `inv-item-${ids.bundles}`, { toAt: [0.5, 0.25] });
  await t.waitFor((s) => stacks(s, 'torch_bundle').some((i) => i.id === ids.bundles && i.stack === 3), { label: 'carried bundle stack topped up to 3' });
  let s = await t.state();
  const left = s.run.room.loot.items.find((p) => p.item.id === ids.lootBundles);
  t.assert(left?.item.stack === 1, `the overflow stays on the pile (got ${left?.item.stack})`);
  const badge = await t.eval((id) => document.querySelector(`[data-testid="inv-item-${id}"] .inv-item__stack`)?.textContent, ids.bundles);
  t.assert(badge === '3', `the carried stack's badge reads 3 (got ${badge})`);
  await t.screenshot('dragged-onto-stack');

  t.step('Take all: the bandages top up the carried stack to 5, the overflow takes a free cell');
  await t.click('loot-take-all');
  await t.waitFor((st) => (st.run.room.loot?.items.length ?? 0) === 0, { label: 'pile emptied' });
  s = await t.state();
  const bundles = stacks(s, 'torch_bundle');
  const bandages = stacks(s, 'bandage');
  t.log(`torch bundles ${JSON.stringify(bundles)} · bandages ${JSON.stringify(bandages)}`);
  t.assert(units(bundles) === 4 && bundles.length === 2, `torch bundles: 4 units in 2 stacks (3 + 1), got ${JSON.stringify(bundles)}`);
  t.assert(units(bandages) === 7 && bandages.length === 2, `bandages: 7 units in 2 stacks (5 + 2), got ${JSON.stringify(bandages)}`);
  t.assert(bandages.find((i) => i.id === ids.bandages)?.stack === 5, 'the carried bandage stack was topped up first');
  t.assert(found(bundles) === 2 && found(bandages) === 4, `found units are remembered (bundles ${found(bundles)}, bandages ${found(bandages)})`);
  const badges = await t.eval((list) => list.map((id) => document.querySelector(`[data-testid="inv-item-${id}"] .inv-item__stack`)?.textContent ?? null), bandages.map((i) => i.id));
  t.assert(JSON.stringify(badges) === JSON.stringify(bandages.map((i) => String(i.stack))), `bandage badges match the stacks (got ${JSON.stringify(badges)})`);
  await t.screenshot('take-all-merged');
}
