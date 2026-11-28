// Tactics editor: rules with plain-language summaries, add a rule, edit its condition and action, reorder with
// the arrows and by dragging the handle, remove, reset to the origin default, save through sim/combat setTactics
// (asserted on the state once sim/combat is implemented; before that the save reports it is unavailable).
export const description = 'character: tactics editor add / edit / reorder / remove / reset / save';
export const timeoutMs = 60000;

const RULES = [
  { id: 't1', enabled: true, when: [{ kind: 'selfHpPct', op: 'lt', value: 35 }], do: { kind: 'item', baseId: 'blood_vial' } },
  { id: 't2', enabled: true, when: [{ kind: 'enemyTier', tier: 'elite', present: true }], do: { kind: 'skill', skillId: 'shoot', prefer: 'elite' } },
  { id: 't3', enabled: true, when: [{ kind: 'always' }], do: { kind: 'skill', skillId: 'saw', prefer: 'front' } },
  { id: 't4', enabled: true, when: [{ kind: 'selfDeathsDoor', present: true }], do: { kind: 'item', baseId: 'greater_blood_vial' } },
];

const ids = (t) => t.eval(() => [...document.querySelectorAll('[data-rule-id]')].map((e) => e.getAttribute('data-rule-id')));

async function select(t, testid, value) {
  await t.eval(
    (id, v) => {
      const el = document.querySelector(`[data-testid="${id}"]`);
      el.value = v;
      el.dispatchEvent(new Event('input', { bubbles: true }));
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
  // a known list, whatever the origin defaults are
  const s = await t.state();
  s.hero.tactics = RULES;
  await t.loadState(s);
  await t.navigate('character', { tab: 'tactics' });
  await t.waitForTestId('character-tactics');
  const start = await ids(t);
  await t.assert(start.length >= 3, `rules listed (${start.length})`);
  const summary = await t.text('tactics-rule-0-summary');
  await t.assert(/^When my HP is below 35%: use Blood Vial/.test(summary), `plain-language summary (got "${summary}")`);
  await t.screenshot('tactics');
  if ((await t.eval(() => document.querySelector('[data-testid="character-tactics"]').getAttribute('data-validation'))) === 'available') {
    const sev = await t.eval(() => document.querySelector('[data-testid="tactics-rule-3-problem"]')?.getAttribute('data-severity'));
    const text = await t.text('tactics-rule-3-problem');
    await t.assert(sev === 'info' && /Waits until you carry Greater Blood Vial/.test(text), `an uncarried belt item is information, muted (got ${sev}: "${text}")`);
  }

  t.step('typing a number clamps only on commit (45 over 35 stays 45)');
  await t.eval(() => {
    const el = document.querySelector('[data-testid="tactics-rule-0-cond-0-value"]');
    el.focus();
    el.select();
  });
  await t.press('4');
  await t.press('5');
  const mid = await t.text('tactics-rule-0-summary');
  await t.assert(/below 35%/.test(mid), `not committed while typing (got "${mid}")`);
  await t.press('Tab');
  const typed = await t.text('tactics-rule-0-summary');
  await t.assert(/below 45%/.test(typed), `committed on blur as typed (got "${typed}")`);

  t.step('Escape in a number field reverts that field only (the screen and the other unsaved edits stay)');
  await t.eval(() => {
    const el = document.querySelector('[data-testid="tactics-rule-0-cond-0-value"]');
    el.focus();
    el.select();
  });
  await t.press('7');
  await t.press('Escape');
  await t.assert((await t.screen()) === 'character' && (await t.exists('character-tactics')), 'still on the tactics tab');
  const kept = await t.eval(() => document.querySelector('[data-testid="tactics-rule-0-cond-0-value"]').value);
  await t.assert(kept === '45', `field back to its committed value (got ${kept})`);
  await t.assert(/below 45%/.test(await t.text('tactics-rule-0-summary')), 'the earlier unsaved edit (45) is intact');
  await t.assert((await t.eval(() => document.querySelector('[data-testid="tactics-dirty"]').getAttribute('data-dirty'))) === 'true', 'draft still unsaved');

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
  const resetCount = (await ids(t)).length;
  await t.assert(resetCount >= 3 && (await t.text('tactics-rule-0-summary')).length > 10, `origin default restored (${resetCount} rules)`);

  t.step('save');
  await t.click('tactics-add');
  await select(t, `tactics-rule-${resetCount}-action-kind`, 'flee');
  // probe sim/combat independently of the save: the editor says so when validateTactics is still a stub
  const stubbed = (await t.eval(() => document.querySelector('[data-testid="character-tactics"]').getAttribute('data-validation'))) === 'unavailable';
  t.log(`sim/combat validateTactics ${stubbed ? 'stubbed' : 'implemented'}`);
  const draft = await t.eval(() => [...document.querySelectorAll('[data-rule-index]')].map((e) => e.getAttribute('data-rule-index')).length);
  const prev = await t.state();
  await t.click('tactics-save');
  if (stubbed) {
    const status = await t.text('tactics-status');
    await t.assert(status.trim() === 'Saving needs the combat rules (sim/combat), which are not in place yet.', `stub save explains itself (got "${status}")`);
    await t.assertState('stub: tactics unchanged', (st) => JSON.stringify(st.hero.tactics) === JSON.stringify(prev.hero.tactics));
  } else {
    await t.waitFor((st) => st.hero.tactics.length === draft, { label: 'tactics saved' });
    await t.assertState('saved exactly the draft: origin defaults then flee, fresh unique ids', (st) => {
      const r = st.hero.tactics;
      const last = r[r.length - 1];
      return (
        r.length === resetCount + 1 &&
        last.do.kind === 'flee' &&
        last.when.length === 1 &&
        last.when[0].kind === 'always' &&
        r.every((x) => typeof x.id === 'string' && !x.id.startsWith('draft-')) &&
        new Set(r.map((x) => x.id)).size === r.length
      );
    });
    await t.assert((await t.eval(() => document.querySelector('[data-testid="tactics-dirty"]').getAttribute('data-dirty'))) === 'false', 'saved state shown');
  }
  await t.screenshot('saved');
}
