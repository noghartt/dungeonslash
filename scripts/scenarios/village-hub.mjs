// Gravenhold village hub: canvas scene, hover nameplate, all 8 buildings (hotspots + dock buttons) opening the right
// screen and returning via Back, keyboard shortcuts (C, T, Esc), hero summary, unspent points badge, and notices.
export const description = 'village hub: skyline scene, hover plate, all 8 buildings, shortcuts (C/T/Esc), notices & quit';
export const timeoutMs = 60000;

export async function run(t) {
  t.step('boot into Gravenhold with a fresh hero');
  await t.goto('/?fresh=1&seed=3&new=1&origin=templar&name=Aldric');
  await t.waitForScreen('village');
  await t.waitForTestId('village-hero-panel');
  await t.sleep(250);
  await t.assertCanvasPainted('[data-testid="stage-canvas"]');

  await t.assertState('hero is Aldric in the village with 250g', (s) => s.hero?.name === 'Aldric' && s.village.gold === 250 && s.run === null);
  await t.assert((await t.text('village-hero-name')).includes('Aldric'), 'hero name shown');
  await t.assert((await t.text('village-gold')).includes('250'), 'banked gold shown');
  await t.assert(await t.exists('village-hero-hp'), 'HP bar shown');
  await t.assert(await t.exists('village-hero-stress'), 'stress bar shown');
  await t.assert(await t.exists('village-hero-xp'), 'XP bar shown');
  await t.screenshot('village-default');

  t.step('hover front-row and back-row building hotspots: nameplate, gold rim and street sign appear');
  await t.hover('village-hotspot-smithy');
  await t.waitForTestId('village-plate');
  const plate = await t.text('village-plate');
  await t.assert(/Iron & Ichor/.test(plate) && /runes/i.test(plate), `expected Smithy nameplate (got "${plate}")`);
  await t.screenshot('village-hover-smithy');

  await t.hover('village-hotspot-chapel');
  await t.waitForTestId('village-plate');
  const chapelPlate = await t.text('village-plate');
  await t.assert(/Chapel of Ash/.test(chapelPlate) && /stress/i.test(chapelPlate), `expected Chapel nameplate (got "${chapelPlate}")`);
  await t.screenshot('village-hover-chapel');

  t.step('each of the 8 buildings opens the right screen and Back returns to village');
  const shopBuildings = ['market', 'smithy', 'apothecary', 'scriptorium', 'chapel', 'surgeon'];
  // Vault via canvas hotspot
  await t.click('village-hotspot-vault');
  await t.waitForScreen('stash');
  await t.click('stash-back');
  await t.waitForScreen('village');

  // Shops / chapel / surgeon (alternate hotspot and dock button to verify both)
  for (let i = 0; i < shopBuildings.length; i++) {
    const b = shopBuildings[i];
    const target = i % 2 === 0 ? `village-hotspot-${b}` : `village-building-${b}`;
    await t.click(target);
    await t.waitForScreen('shop');
    const shown = await t.eval(() => document.querySelector('[data-building]')?.getAttribute('data-building'));
    await t.assert(shown === b, `expected shop building "${b}", got "${shown}"`);
    await t.click('shop-back');
    await t.waitForScreen('village');
  }

  // Gate via hotspot
  await t.click('village-hotspot-gate');
  await t.waitForScreen('dungeon_select');
  await t.click('dungeon_select-back');
  await t.waitForScreen('village');

  t.step('keyboard shortcuts: C (Character), T (Tree), Esc (Settings)');
  await t.press('c');
  await t.waitForScreen('character');
  await t.press('Escape');
  await t.waitForScreen('village');

  await t.press('t');
  await t.waitForScreen('tree');
  await t.press('Escape');
  await t.waitForScreen('village');

  await t.press('Escape');
  await t.waitForScreen('settings');
  await t.press('Escape');
  await t.waitForScreen('village');

  t.step('post-expedition state: notices, death debt, unspent points badge, wounds & affliction');
  const s = await t.state();
  s.meta.expeditions = 1;
  s.village.gold = 410;
  s.village.debt = 45;
  s.village.shops.market = { id: 'market', offers: [], buyback: [], restockedAt: 1 };
  s.lastRun = {
    outcome: 'extracted',
    method: 'boss',
    dungeon: 'ossuary',
    depth: 2,
    counters: { roomsEntered: 9, roomsCleared: 8, fights: 5, kills: 11, bossesKilled: 1, xpGained: 180, deepest: 2 },
    gold: 160,
    debtRepaid: 25,
    items: [{ baseId: 'silver_chalice', rarity: 'common', count: 1 }],
    itemsValue: 120,
    levelsGained: 1,
    traumasGained: ['nyctophobia'],
    wounds: ['fracture'],
  };
  s.hero.level = 2;
  s.hero.xp = 45;
  s.hero.skillPoints = 2;
  s.hero.body.wounds = [{ id: 'w1', type: 'fracture', part: 'armL', roomsUntreated: 1, treated: false }];
  s.hero.mind = { stress: 132, affliction: 'paranoid', virtue: null, traumas: ['nyctophobia'] };
  await t.loadState(s);
  await t.waitForScreen('village');

  await t.assert((await t.text('village-tree-badge')).includes('+2'), 'tree unspent points badge shown');
  await t.assert(await t.exists('village-notice-last-run'), 'last run notice shown');
  await t.assert(await t.exists('village-notice-debt'), 'death debt notice shown');
  await t.assert((await t.text('village-debt')).includes('45g'), 'death debt chip in hero summary');
  await t.assert(await t.exists('village-notice-restocked'), 'shops restocked notice shown');
  await t.assert(await t.exists('village-notice-wounds'), 'untreated wound notice shown');
  await t.assert(await t.exists('village-notice-affliction'), 'affliction notice shown');
  await t.assert((await t.text('village-hero-wounds')).includes('1'), 'wounds count in hero panel');
  await t.assert((await t.text('village-hero-traumas')).includes('1'), 'traumas count in hero panel');
  await t.hover('village-hotspot-surgeon');
  await t.waitForTestId('village-plate');
  await t.screenshot('village-notices');

  t.step('post-death state with lingering affliction explains the Gravedigger does not cure the mind (R3)');
  const deadState = await t.state();
  deadState.lastRun = {
    outcome: 'dead',
    dungeon: 'crimson_cathedral',
    depth: 1,
    killer: 'Blood Cultist',
    counters: { roomsEntered: 3, roomsCleared: 2, fights: 2, kills: 4, bossesKilled: 0, xpGained: 40, deepest: 1 },
    gold: 0,
    items: [],
    itemsValue: 0,
    levelsGained: 0,
    traumasGained: [],
    wounds: [],
  };
  deadState.hero.body.wounds = [{ id: 'w_rec', type: 'deathsDoorRecovery', roomsUntreated: 0, treated: false, roomsLeft: 3 }];
  deadState.hero.mind = { stress: 50, affliction: 'fearful', virtue: null, traumas: [] };
  await t.loadState(deadState);
  await t.waitForScreen('village');
  await t.assert((await t.text('village-hero-wounds')).includes('0'), 'timed condition is not miscounted as a lasting wound');
  const condChip = await t.text('village-condition-deathsDoorRecovery');
  await t.assert(/Death's Door Recovery/i.test(condChip) && /3 rooms/i.test(condChip), `expected timed condition chip (got "${condChip}")`);
  await t.hover('village-condition-deathsDoorRecovery');
  await t.waitForTestId('tooltip');
  const condTip = await t.text('tooltip');
  await t.assert(/Death's Door Recovery/i.test(condTip) && /3 rooms left/i.test(condTip) && /speed|accuracy/i.test(condTip), `expected condition tooltip details (got "${condTip}")`);
  await t.screenshot('village-post-death-condition');
  const afflictText = await t.text('village-notice-affliction');
  await t.assert(
    afflictText.includes('Still Fearful — the Chapel can lift it'),
    `expected post-death affliction notice, got "${afflictText}"`,
  );
  await t.click('village-notice-affliction');
  await t.waitForScreen('shop');
  const chapelBuilding = await t.eval(() => document.querySelector('[data-building]')?.getAttribute('data-building'));
  await t.assert(chapelBuilding === 'chapel', `expected affliction notice to open chapel, got "${chapelBuilding}"`);
  await t.click('shop-back');
  await t.waitForScreen('village');

  t.step('quit to title');
  await t.click('village-quit');
  await t.waitForScreen('title');

  const errors = await t.eval(() => window.__ds.errors.slice());
  t.assert(errors.length === 0, `__ds.errors not empty: ${JSON.stringify(errors)}`);
}
