// Gravedigger's Gate (dungeon select): dungeon cards (locked/unlocked/sealed, enemy families, deepest depth),
// loadout check warnings with fix shortcuts (Vault, Market, Character), severe warning confirm modal, and entering.
export const description = 'dungeon select gate: cards, depth/lock state, loadout warnings + fix shortcuts, severe confirm modal';
export const timeoutMs = 60000;

export async function run(t) {
  t.step('open Gravedigger’s Gate from Gravenhold');
  await t.goto('/?fresh=1&seed=3&new=1&origin=hunter&name=Vesna');
  await t.waitForScreen('village');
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

  t.step('inject progressed state with severe warnings (untreated wound + affliction) & unlocked Cathedral');
  const s = await t.state();
  s.village.unlockedDungeons = ['ossuary', 'crimson_cathedral'];
  s.village.progress = { ossuary: 2 };
  s.hero.skillPoints = 1;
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

  const severeCount = await t.eval(() => document.querySelectorAll('[data-severe="true"]').length);
  await t.assert(severeCount >= 2, `expected severe warnings in loadout check (got ${severeCount})`);
  await t.screenshot('gate-severe-warnings');

  t.step('entering with severe warnings requires confirmation');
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

  const errors = await t.eval(() => window.__ds.errors.slice());
  t.assert(errors.length === 0, `__ds.errors not empty: ${JSON.stringify(errors)}`);
}
