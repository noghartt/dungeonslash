// Character screen: the tab frame, the sheet with stat breakdown tooltips, the body & mind tab with injected
// wounds (part HP, wound timers, treatments, Death's Door, stress, affliction, traumas).
export const description = 'character: tabs, sheet stats + breakdown tooltip, body tab with injected wounds and mind';
export const timeoutMs = 60000;

export async function run(t) {
  t.step('new hunter, open the character screen');
  await t.goto('/?fresh=1&seed=3&new=1&origin=hunter&name=Vesna');
  await t.waitForPhase('village');
  await t.navigate('character');
  await t.waitForScreen('character');
  await t.waitForTestId('character-tab-sheet');
  for (const id of ['sheet', 'body', 'tactics']) await t.assert(await t.exists(`character-tab-${id}`), `tab ${id} exists`);
  await t.waitForTestId('character-sheet');

  t.step('sheet: values and the breakdown tooltip');
  const hp = await t.eval(() => Number(document.querySelector('[data-testid="sheet-stat-maxHp"]').getAttribute('data-value')));
  await t.assert(hp > 0, `max HP shown (${hp})`);
  await t.hover('sheet-stat-maxHp');
  await t.waitForTestId('sheet-breakdown');
  const tip = await t.text('tooltip');
  await t.assert(/Base/.test(tip) && /Maximum HP/.test(tip), `breakdown tooltip lists base and total (got "${tip.slice(0, 120)}")`);
  await t.screenshot('sheet-breakdown');
  await t.hover('sheet-stat-AGI');
  await t.waitFor(async () => (await t.text('tooltip')).includes('Agility'), { label: 'attribute tooltip' });
  await t.screenshot('sheet-attribute');

  t.step('legacy tab ids map onto the new tabs');
  await t.navigate('character', { tab: 'traumas' });
  await t.waitForTestId('character-body');

  t.step('body tab with injected wounds');
  const s = await t.state();
  const h = s.hero;
  h.body.parts.armL = { hp: 0, condition: 'mangled' };
  h.body.parts.legR.hp = Math.max(1, Math.floor(h.body.parts.legR.hp / 2));
  h.body.parts.torso.hp = 0;
  h.body.deathsDoor = true;
  h.body.eyes.eyeR = 'injured';
  h.body.wounds = [
    { id: 'w1', type: 'mangled', part: 'armL', roomsUntreated: 1, treated: false },
    { id: 'w2', type: 'fracture', part: 'legR', roomsUntreated: 2, treated: false },
    { id: 'w3', type: 'eyeInjured', eye: 'eyeR', roomsUntreated: 0, treated: false },
    { id: 'w4', type: 'infection', roomsUntreated: 1, treated: false },
    { id: 'w5', type: 'deathsDoorRecovery', roomsUntreated: 0, treated: false, roomsLeft: 2 },
  ];
  h.statuses = [{ status: 'bleed', duration: -1, stacks: 2, potency: 2, severity: 'heavy', part: 'armL' }];
  h.mind = { stress: 135, affliction: 'paranoid', virtue: null, traumas: ['hemophobia', 'eagle_eye'] };
  await t.loadState(s);
  await t.navigate('character', { tab: 'body' });
  await t.waitForTestId('character-body');
  await t.assert(await t.exists('body-deaths-door'), "Death's Door is shown");
  await t.assert(await t.exists('body-wound-w1'), 'mangled arm listed');
  const timer = await t.text('body-wound-w2-timer');
  await t.assert(/Infection in 1 room/.test(timer), `fracture infection timer (got "${timer}")`);
  const sepsis = await t.text('body-wound-w4-timer');
  await t.assert(/Sepsis in 2 rooms/.test(sepsis), `infection → sepsis timer (got "${sepsis}")`);
  const tone = await t.eval(() => document.querySelector('[data-testid="body-part-armL"]').getAttribute('data-tone'));
  await t.assert(tone === 'mangled', `left arm drawn mangled (got ${tone})`);
  await t.assert(await t.exists('body-affliction'), 'affliction shown');
  await t.assert((await t.text('body-stress-value')).includes('135'), 'stress value');
  await t.assert(await t.exists('body-trauma-hemophobia') && await t.exists('body-trauma-eagle_eye'), 'traumas listed');
  const left = await t.eval(() => document.querySelector('[data-testid="body-condition-deathsDoorRecovery"]')?.getAttribute('data-rooms-left'));
  await t.assert(left === '2', `Death's Door Recovery shown as a timed condition with rooms left (got ${left})`);
  await t.assert(!(await t.exists('body-wound-w5')), 'a timed condition is not listed among the wounds');
  await t.hover('body-condition-deathsDoorRecovery');
  await t.waitFor(async () => /Passes in 2 rooms/.test(await t.text('tooltip')), { label: 'condition tooltip with its effect and rooms left' });
  await t.screenshot('body-condition');
  await t.screenshot('body');

  t.step('treat the injured eye with a carried bandage (real kit only)');
  if (await t.eval(() => window.__ds.simReady())) {
    await t.assert(await t.exists('body-treat-w3'), 'the starting bandages are offered for the injured eye');
    const bandages = (st) => {
      let n = 0;
      // item instances only (tactics rules name bandages too, without a stack)
      JSON.stringify(st.hero.inventory, (k, v) => (v && v.baseId === 'bandage' && typeof v.stack === 'number' ? ((n += v.stack), v) : v));
      return n;
    };
    const before = bandages(await t.state());
    await t.click('body-treat-w3');
    await t.waitForTestId('body-message');
    // went through sim/run useItem with the wound as target: one bandage spent
    await t.assertState('a bandage was used on the hero', (st) => bandages(st) === before - 1);
    await t.assertState('the eye wound is field-treated', (st) => {
      const eye = st.hero.body.wounds.find((x) => x.id === 'w3');
      return !eye || eye.treated;
    });
    await t.screenshot('body-treated');
  } else t.log('skipped treatment: the sim is stubbed (blank hero carries nothing)');

  t.step('select a part to filter the wounds');
  await t.click('body-part-legR');
  await t.assert(await t.exists('body-wound-w2'), 'leg fracture still listed');
  await t.assert(!(await t.exists('body-wound-w1')), 'arm wound filtered out');
  await t.assert(!(await t.exists('body-status-bleed')), 'the arm bleed is filtered out too');
  await t.click('body-part-armL');
  await t.assert(await t.exists('body-wound-w1'), 'mangled arm listed for the left arm');
  await t.assert(await t.exists('body-status-bleed'), 'the bleeding limb shows its bleed (and its treatment) when selected');
  await t.screenshot('body-leg');
}
