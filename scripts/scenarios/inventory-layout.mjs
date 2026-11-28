// Layout at the extremes: the largest backpack (Pilgrim's Reliquary 6×7) with the grown 3×3 secure pouch, the
// bandolier's five belt slots and a full stash must all fit inside the 640×360 panels (no overflow, no overlap).
import { buildState } from './inventory-lib/fixture.mjs';

export const description = 'stash + inventory panel at max sizes (6×7 pack, 3×3 pouch, 5 belt slots): everything inside its panel';
export const timeoutMs = 45000;

export async function run(t) {
  t.step('hero with the biggest bags');
  const { state } = await buildState({
    edit: ({ state, hero, items, ctx }) => {
      const eq = hero.inventory.equipment;
      eq.backpack = items.createItem('pilgrim_reliquary', ctx);
      eq.belt = items.createItem('bandolier', ctx);
      eq.pouch.contents.w = 3;
      eq.pouch.contents.h = 3;
      state.village.pouchLevel = 1;
    },
  });
  await t.goto('/?fresh=1&seed=1');
  await t.loadState(state);
  await t.navigate('stash');
  await t.waitForTestId('backpack-cell-5-6');
  await t.waitForTestId('pouch-cell-2-2');
  await t.waitForTestId('belt-slot-4');
  await t.screenshot('max-bags');

  t.step('every grid lies inside its panel; panels do not overlap');
  const problems = await t.eval(() => {
    const out = [];
    const rect = (id) => document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect();
    const panel = rect('inventory-panel');
    const vault = rect('stash-panel');
    for (const id of ['backpack-grid', 'pouch-grid', 'belt-grid', 'pocket-grid', 'equipment-doll', 'scroll-slots', 'inv-supplies']) {
      const r = rect(id);
      if (!r) out.push(`${id} missing`);
      else if (r.right > panel.right + 0.5 || r.bottom > panel.bottom + 0.5 || r.left < panel.left - 0.5) out.push(`${id} sticks out of the inventory panel`);
    }
    const s = rect('stash-grid');
    if (s.right > vault.right + 0.5 || s.bottom > vault.bottom + 0.5) out.push('stash grid sticks out of the vault panel');
    if (vault.right > panel.left) out.push('panels overlap');
    const root = document.querySelector('.ds-stage__ui').getBoundingClientRect();
    if (panel.right > root.right + 0.5 || panel.bottom > root.bottom + 0.5) out.push('inventory panel leaves the 640×360 view');
    return out;
  });
  t.assert(problems.length === 0, problems.join('; '));
}
