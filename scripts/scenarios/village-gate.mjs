// Gravedigger's Gate (dungeon select) against the real sim: dungeon cards (locked/unlocked/sealed, enemy families,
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

  t.step('verify dungeon cards: Ossuary unlocked, Crimson Cathedral locked, Drowned Abbey sealed');
  const ossuaryOpen = await t.eval(() => document.querySelector('[data-testid="dungeon_select-state-ossuary"]')?.getAttribute('data-unlocked'));
  const cathedralOpen = await t.eval(() => document.querySelector('[data-testid="dungeon_select-state-crimson_cathedral"]')?.getAttribute('data-unlocked'));
  const abbeyOpen = await t.eval(() => document.querySelector('[data-testid="dungeon_select-state-drowned_abbey"]')?.getAttribute('data-unlocked'));
  await t.assert(ossuaryOpen === 'true', `ossuary should be unlocked (got ${ossuaryOpen})`);
  await t.assert(cathedralOpen === 'false', `crimson_cathedral should start locked (got ${cathedralOpen})`);
  await t.assert(abbeyOpen === 'false', `drowned_abbey should be sealed (got ${abbeyOpen})`);
  const enemiesText = await t.text('dungeon_select-enemies-ossuary');
  await t.assert(/Undead/i.test(enemiesText), `ossuary enemies should list Undead (got "${enemiesText}")`);
  const vitalDefault = await t.text('dungeon_select-vital');
  await t.assert(/Torso/i.test(vitalDefault), `vital part should show Torso on full HP (got "${vitalDefault}")`);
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
