// Tactics editor: rules with plain-language summaries, add a rule, edit its condition and action, reorder with
// the arrows and by dragging the handle, remove, reset to the origin default, save through sim/combat setTactics
// (asserted on the state once sim/combat is implemented; before that the save reports it is unavailable).
export const description = 'character: tactics editor add / edit / reorder / remove / reset / save';
export const timeoutMs = 60000;

const RULES = [
  { id: 't1', enabled: true, when: [{ kind: 'selfHpPct', op: 'lt', value: 35 }], do: { kind: 'item', baseId: 'blood_vial' } },
  { id: 't2', enabled: true, when: [{ kind: 'enemyTier', tier: 'elite', present: true }], do: { kind: 'skill', skillId: 'shoot', prefer: 'elite' } },
  { id: 't3', enabled: true, when: [{ kind: 'always' }], do: { kind: 'skill', skillId: 'saw', prefer: 'front' } },
];

const ids = (t) => t.eval(() => [...document.querySelectorAll('[data-rule-id]')].map((e) => e.getAttribute('data-rule-id')));

async function select(t, testid, value) {
  await t.eval(
    (id, v) => {
      const el = document.querySelector(`[data-testid="${id}"]`);
      el.value = v;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    },
    testid,
    value,
  );
  await t.sleep(30);
}

export async function run(t) {
  t.step('hunter with tactics');
  await t.goto('/?fresh=1&seed=5&new=1&origin=hunter&name=Vesna');
  await t.waitForPhase('village');
  const s = await t.state();
  if (!s.hero.tactics.length) {
    s.hero.tactics = RULES;
    await t.loadState(s);
  }
  await t.navigate('character', { tab: 'tactics' });
  await t.waitForTestId('character-tactics');
  const start = await ids(t);
  await t.assert(start.length >= 3, `rules listed (${start.length})`);
  const summary = await t.text('tactics-rule-0-summary');
  await t.assert(/^When my HP is below 35%: use Blood Vial/.test(summary), `plain-language summary (got "${summary}")`);
  await t.screenshot('tactics');

  t.step('add a rule and edit it');
  await t.click('tactics-add');
  const n = start.length;
  await t.waitForTestId(`tactics-rule-${n}`);
  await select(t, `tactics-rule-${n}-cond-0-kind`, 'enemyHpPct');
  await select(t, `tactics-rule-${n}-cond-0-op`, 'lte');
  await select(t, `tactics-rule-${n}-cond-0-value`, '20');
  await select(t, `tactics-rule-${n}-action-kind`, 'defend');
  const added = await t.text(`tactics-rule-${n}-summary`);
  await t.assert(/any foe is at most 20% HP: defend/.test(added), `edited rule summary (got "${added}")`);
  await t.assert((await t.eval(() => document.querySelector('[data-testid="tactics-dirty"]').getAttribute('data-dirty'))) === 'true', 'marked unsaved');

  t.step('reorder: arrows');
  await t.click(`tactics-rule-${n}-up`);
  let order = await ids(t);
  await t.assert(order[n - 1] !== start[n - 1] && order[n] === start[n - 1], 'moved up one');
  await t.click('tactics-rule-0-down');
  order = await ids(t);
  await t.assert(order[0] === start[1] && order[1] === start[0], 'first two swapped');

  t.step('reorder: drag the handle');
  await t.drag('tactics-rule-1-handle', 'tactics-rule-0');
  order = await ids(t);
  await t.assert(order[0] === start[0], `drag put the heal rule back on top (${order.join(',')})`);
  await t.screenshot('edited');

  t.step('remove and reset');
  await t.click(`tactics-rule-0-remove`);
  await t.assert((await ids(t)).length === n, 'one rule removed');
  await t.click('tactics-reset');
  await t.assert((await ids(t)).length === 3, 'origin default restored (3 rules)');

  t.step('save');
  await t.click('tactics-add');
  await select(t, 'tactics-rule-3-action-kind', 'flee');
  await t.click('tactics-save');
  const combatReady = await t.eval(async () => {
    const st = window.__ds.state();
    return st.hero.tactics.length === 4;
  });
  if (combatReady) {
    await t.assertState('saved 4 rules, the last one flees', (st) => st.hero.tactics.length === 4 && st.hero.tactics[3].do.kind === 'flee' && st.hero.tactics.every((r) => !r.id.startsWith('draft-')));
    await t.assert((await t.eval(() => document.querySelector('[data-testid="tactics-dirty"]').getAttribute('data-dirty'))) === 'false', 'saved state shown');
  } else {
    const status = await t.text('tactics-status');
    t.log(`save not available yet: ${status}`);
    await t.assert(/combat rules|cannot work|errors/.test(status), `save explains why (got "${status}")`);
  }
  await t.screenshot('saved');
}
