// Gravedigger's Gate (dungeon select) against the real sim: dungeon cards (locked/unlocked, enemy families,
// deepest depth), real `loadoutWarnings(state)` with fix shortcuts (Vault, Market, Character), severe warning
// confirmation modal, and real `enterDungeon` creating an Ossuary Depth 1 run.
export const description = 'dungeon select gate: cards, depth/lock state, real loadoutWarnings + fix shortcuts, severe confirm modal & enter';
export const timeoutMs = 60000;

export async function run(t) {
  t.step('open Gravedigger’s Gate with a fresh Templar (equipped with rations & torch)');
  await t.goto('/?fresh=1&seed=3&new=1&origin=templar&name=Aldric');
  await t.waitForScreen('village');
  await t.assert(await t.eval(() => window.__ds.simReady()), 'real sim should be active');
  await t.click('village-building-gate');
  await t.waitForScreen('dungeon_select');
  await t.waitForTestId('dungeon_select-cards');
  await t.waitForTestId('dungeon_select-loadout');

  t.step('verify dungeon cards: Ossuary unlocked, Crimson Cathedral locked, Drowned Abbey locked behind the Cathedral (ADR 0029)');
  const ossuaryOpen = await t.eval(() => document.querySelector('[data-testid="dungeon_select-state-ossuary"]')?.getAttribute('data-unlocked'));
  const cathedralOpen = await t.eval(() => document.querySelector('[data-testid="dungeon_select-state-crimson_cathedral"]')?.getAttribute('data-unlocked'));
  const abbeyOpen = await t.eval(() => document.querySelector('[data-testid="dungeon_select-state-drowned_abbey"]')?.getAttribute('data-unlocked'));
  await t.assert(ossuaryOpen === 'true', `ossuary should be unlocked (got ${ossuaryOpen})`);
  await t.assert(cathedralOpen === 'false', `crimson_cathedral should start locked (got ${cathedralOpen})`);
  await t.assert(abbeyOpen === 'false', `drowned_abbey should be locked (got ${abbeyOpen})`);
  const abbeyNote = await t.text('dungeon_select-locknote-drowned_abbey');
  await t.assert(/Crimson Cathedral/.test(abbeyNote), `the abbey's lock note names its own rule (got "${abbeyNote}")`);
  const cathedralNote = await t.text('dungeon_select-locknote-crimson_cathedral');
  await t.assert(/Clear an open dungeon/i.test(cathedralNote), `the Cathedral keeps the common lock note (got "${cathedralNote}")`);
  const enemiesText = await t.text('dungeon_select-enemies-ossuary');
  await t.assert(/Undead/i.test(enemiesText), `ossuary enemies should list Undead (got "${enemiesText}")`);
  const vitalDefault = await t.text('dungeon_select-vital');
  await t.assert(/Torso/i.test(vitalDefault), `vital part should show Torso on full HP (got "${vitalDefault}")`);

  // Assert no text overflow on any dungeon card or loadout panel (#907)
  const cardOverflows = await t.eval(() => {
    const problems = [];
    for (const card of document.querySelectorAll('[data-testid^="dungeon_select-card-"]')) {
      const id = card.getAttribute('data-testid');
      const cardRect = card.getBoundingClientRect();
      for (const el of card.querySelectorAll('*')) {
        if (el.scrollWidth > el.clientWidth + 1) {
          problems.push(`${id} <${el.tagName.toLowerCase()} class="${el.className}"> scrollWidth ${el.scrollWidth} > clientWidth ${el.clientWidth}`);
        }
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.right > cardRect.right + 1) {
          problems.push(`${id} <${el.tagName.toLowerCase()} class="${el.className}"> right ${r.right.toFixed(1)} > card ${cardRect.right.toFixed(1)}`);
        }
      }
      const title = card.querySelector('.ds-panel__title');
      if (title && title.offsetHeight > 20) {
        problems.push(`${id} title wrapped (offsetHeight=${title.offsetHeight})`);
      }
    }
    const loadout = document.querySelector('[data-testid="dungeon_select-loadout"]');
    if (loadout) {
      for (const el of loadout.querySelectorAll('.ds-gate__snap-item, .ds-gate__prep-btns button')) {
        if (el.scrollWidth > el.clientWidth + 1) {
          problems.push(`loadout <${el.tagName.toLowerCase()} class="${el.className}"> scrollWidth ${el.scrollWidth} > clientWidth ${el.clientWidth}`);
        }
      }
    }
    return problems;
  });
  await t.assert(cardOverflows.length === 0, `Gate card/loadout text overflow: ${cardOverflows.join('; ')}`);
  await t.assert(/Tier I/i.test(await t.text('dungeon_select-danger-ossuary')) && /Tuned Lv 1\b/i.test(await t.text('dungeon_select-danger-ossuary')), 'ossuary danger tier & tuned level 1 shown');
  await t.assert(/Tier II/i.test(await t.text('dungeon_select-danger-crimson_cathedral')) && /Tuned Lv 8\b/i.test(await t.text('dungeon_select-danger-crimson_cathedral')), 'cathedral danger tier & tuned level 8 shown');
  await t.assert(/Tier III/i.test(await t.text('dungeon_select-danger-drowned_abbey')) && /Tuned Lv 12\b/i.test(await t.text('dungeon_select-danger-drowned_abbey')), 'abbey danger tier & tuned level 12 shown');
  await t.assert(/Lv 4\b/.test(await t.text('dungeon_select-boss-ossuary')), 'ossuary boss line names boss tuned level 4');
  await t.assert(/Lv 8\b/.test(await t.text('dungeon_select-boss-crimson_cathedral')), 'cathedral boss line names boss tuned level 8');
  const ossuaryUnder = await t.eval(() => document.querySelector('[data-testid="dungeon_select-danger-ossuary"]')?.getAttribute('data-under'));
  const cathedralUnder = await t.eval(() => document.querySelector('[data-testid="dungeon_select-danger-crimson_cathedral"]')?.getAttribute('data-under'));
  await t.assert(ossuaryUnder === 'no', `fresh lv 1 hero should not be flagged under-levelled for ossuary (got ${ossuaryUnder})`);
  await t.assert(cathedralUnder === 'far', `fresh lv 1 hero should be flagged far under-levelled for cathedral (got ${cathedralUnder})`);
  await t.assert(await t.exists('dungeon_select-warning-no_surgery_kit'), 'plain no_surgery_kit warning shown on fresh hero');
  const kitFixLabel = await t.text('dungeon_select-fix-no_surgery_kit');
  await t.assert(/Surgeon/i.test(kitFixLabel), `no_surgery_kit fix should point to Surgeon (staple, got "${kitFixLabel}")`);
  await t.screenshot('gate-default');

  t.step('fix shortcuts open Vault, Hero and Market cleanly');
  await t.click('dungeon_select-open-stash');
  await t.waitForScreen('stash');
  await t.click('stash-back');
  await t.waitForScreen('dungeon_select');

  await t.click('dungeon_select-open-character');
  await t.waitForScreen('character');
  await t.click('character-back');
  await t.waitForScreen('dungeon_select');

  await t.click('dungeon_select-open-market');
  await t.waitForScreen('shop');
  const shopBuilding = await t.eval(() => document.querySelector('[data-building]')?.getAttribute('data-building'));
  await t.assert(shopBuilding === 'market', `expected market shop, got ${shopBuilding}`);
  await t.click('shop-back');
  await t.waitForScreen('village');

  t.step('inject progressed state with severe warnings (mangled wound + affliction + no backpack) & unlocked Cathedral');
  const s = await t.state();
  s.village.unlockedDungeons = ['ossuary', 'crimson_cathedral'];
  s.village.progress = { ossuary: 2 };
  s.hero.skillPoints = 1;
  delete s.hero.inventory.equipment.backpack;
  s.hero.body.parts.torso.hp = 10;
  s.hero.body.parts.armL = { hp: 0, condition: 'mangled' };
  s.hero.body.wounds = [{ id: 'w1', type: 'mangled', part: 'armL', roomsUntreated: 2, treated: false }];
  s.hero.mind = { stress: 140, affliction: 'hopeless', virtue: null, traumas: ['hemophobia'] };
  await t.loadState(s);
  await t.waitForScreen('village');
  await t.click('village-building-gate');
  await t.waitForScreen('dungeon_select');

  const depthText = await t.text('dungeon_select-depth-ossuary');
  await t.assert(/Depth 2/.test(depthText), `ossuary should show Depth 2 (got "${depthText}")`);
  const catUnlocked = await t.eval(() => document.querySelector('[data-testid="dungeon_select-state-crimson_cathedral"]')?.getAttribute('data-unlocked'));
  await t.assert(catUnlocked === 'true', 'crimson_cathedral should now be unlocked');
  // an open Cathedral is not a beaten one: the abbey waits for its first boss
  const abbeyStill = await t.eval(() => document.querySelector('[data-testid="dungeon_select-state-drowned_abbey"]')?.getAttribute('data-unlocked'));
  await t.assert(abbeyStill === 'false', 'drowned_abbey stays locked until the Cathedral\'s first boss is dead');
  const catWarn = await t.text('dungeon_select-tuned-warn-crimson_cathedral');
  await t.assert(/Tuned for level 8\..*You are level 1\./.test(catWarn), `expected explicit tuned-level warning on unlocked Cathedral (got "${catWarn}")`);

  await t.assert(await t.exists('dungeon_select-warning-no_backpack'), 'real `no_backpack` warning shown');
  const packFixLabel = await t.text('dungeon_select-fix-no_backpack');
  await t.assert(/Market/i.test(packFixLabel), `no_backpack fix should point to Market (got "${packFixLabel}")`);
  const vitalCritical = await t.eval(() => document.querySelector('[data-testid="dungeon_select-vital"]')?.getAttribute('data-critical'));
  const vitalText = await t.text('dungeon_select-vital');
  await t.assert(vitalCritical === 'true' && /Torso/i.test(vitalText) && /10\//.test(vitalText), `expected critical Torso vital readout (got "${vitalText}", critical=${vitalCritical})`);
  await t.assert(await t.exists('dungeon_select-warning-wounded'), 'real `wounded` warning shown');
  await t.assert(await t.exists('dungeon_select-warning-afflicted'), 'real `afflicted` warning shown');
  const severeCount = await t.eval(() => document.querySelectorAll('[data-severe="true"]').length);
  await t.assert(severeCount >= 2, `expected severe warnings in loadout check (got ${severeCount})`);
  await t.screenshot('gate-severe-warnings');

  await t.click('dungeon_select-fix-no_backpack');
  await t.waitForScreen('shop');
  const packShop = await t.eval(() => document.querySelector('[data-building]')?.getAttribute('data-building'));
  await t.assert(packShop === 'market', `no_backpack fix should open market, got ${packShop}`);
  await t.click('shop-back');
  await t.waitForScreen('village');
  await t.click('village-building-gate');
  await t.waitForScreen('dungeon_select');

  t.step('entering with severe warnings requires confirmation, then creates real Ossuary run');
  await t.click('dungeon_select-enter-ossuary');
  await t.waitForTestId('dungeon_select-confirm');
  await t.screenshot('gate-confirm');

  // Cancel keeps us at the Gate
  await t.click('dungeon_select-confirm-cancel');
  await t.waitForScreen('dungeon_select');
  await t.assert(!(await t.exists('dungeon_select-confirm')), 'confirm modal closed on cancel');

  // Confirm enters the dungeon
  await t.click('dungeon_select-enter-ossuary');
  await t.waitForTestId('dungeon_select-confirm');
  await t.click('dungeon_select-confirm-enter');
  await t.waitForPhase('map');
  await t.assertState('real ossuary depth 1 run started', (st) => st.run?.dungeon === 'ossuary' && st.run?.depth === 1 && st.run?.status === 'map');

  const errors = await t.eval(() => window.__ds.errors.slice());
  t.assert(errors.length === 0, `__ds.errors not empty: ${JSON.stringify(errors)}`);
}
