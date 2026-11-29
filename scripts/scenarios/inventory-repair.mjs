// Item durability (post-MVP, ADR 0031): gear worn down through the debug hook shows a wear pip on the paper doll
// and a durability bar in its tooltip, a broken piece is crossed out, and the smithy mends everything for gold.

export const description = 'worn and broken gear: doll pips, tooltip durability, repair everything at Iron & Ichor';
export const timeoutMs = 60000;

export async function run(t) {
  t.step('a new templar, gear worn down through the debug hook');
  await t.goto('/?fresh=1&seed=1&new=1&origin=templar');
  if (!(await t.eval(() => window.__ds.simReady()))) {
    t.log('sim not ready: skipping');
    return;
  }
  const ids = await t.eval(() => {
    const s = JSON.parse(JSON.stringify(window.__ds.state()));
    const eq = s.hero.inventory.equipment;
    // longsword 45 → 6 left (worn), chainmail 45 → 0 (broken), kite shield 60 → 40 (scuffed)
    eq.mainHand.wear = 39;
    eq.chest.wear = 45;
    eq.offHand.wear = 20;
    s.village.gold = 300;
    window.__ds.loadState(s);
    return { main: eq.mainHand.id, chest: eq.chest.id, off: eq.offHand.id };
  });
  await t.waitFor((s) => s.hero.inventory.equipment.chest.wear === 45, { label: 'wear loaded' });

  t.step('the paper doll marks worn and broken pieces');
  await t.navigate('character', { tab: 'equipment' });
  await t.waitForTestId('eq-doll');
  await t.waitForTestId('eq-wear-mainHand');
  const doll = await t.eval(() => {
    const st = (slot) => document.querySelector(`[data-testid="eq-wear-${slot}"]`)?.getAttribute('data-state') ?? null;
    return { main: st('mainHand'), chest: st('chest'), off: st('offHand'), head: st('head'), slot: document.querySelector('[data-testid="eq-slot-chest"]')?.className ?? '' };
  });
  t.log(JSON.stringify(doll));
  t.assert(doll.main === 'worn', `the longsword shows a worn pip (${doll.main})`);
  t.assert(doll.chest === 'broken', `the chainmail is crossed out (${doll.chest})`);
  t.assert(doll.off === 'whole', `the scuffed shield shows a small bar (${doll.off})`);
  t.assert(doll.head === null, 'a sound helmet shows no pip');
  t.assert(doll.slot.includes('eq-slot--broken'), 'the broken slot is marked');
  await t.screenshot('doll-pips', { selector: '[data-testid="eq-doll"]' });

  t.step('the tooltip carries the durability bar');
  await t.hover('eq-slot-mainHand');
  await t.waitForTestId('item-tooltip-durability');
  const tip = await t.eval(() => {
    const el = document.querySelector('[data-testid="item-tooltip-durability"]');
    return { state: el?.getAttribute('data-state'), current: el?.getAttribute('data-durability'), max: el?.getAttribute('data-max'), text: el?.textContent ?? '' };
  });
  t.log(JSON.stringify(tip));
  t.assert(tip.state === 'worn' && tip.current === '6' && tip.max === '45', `longsword 6/45 worn (${JSON.stringify(tip)})`);
  t.assert(/Durability 6\/45/.test(tip.text), 'the tooltip reads the numbers');
  await t.screenshot('tooltip-worn');

  t.step('the Gear tab: grid tiles carry the same pips, the broken tile is greyed');
  await t.navigate('character', { tab: 'gear' });
  await t.waitForTestId(`inv-wear-${ids.main}`);
  const gear = await t.eval((ids) => {
    const st = (id) => document.querySelector(`[data-testid="inv-wear-${id}"]`)?.getAttribute('data-state') ?? null;
    return { main: st(ids.main), chest: st(ids.chest), tile: document.querySelector(`[data-testid="inv-item-${ids.chest}"]`)?.className ?? '' };
  }, ids);
  t.assert(gear.main === 'worn' && gear.chest === 'broken', `gear tab pips (${JSON.stringify(gear)})`);
  t.assert(gear.tile.includes('inv-item--broken'), 'the broken tile is greyed');
  await t.hover(`inv-item-${ids.chest}`);
  await t.waitForTestId('item-tooltip-durability');
  await t.sleep(100);
  const broken = await t.eval(() => document.querySelector('[data-testid="item-tooltip-durability"]')?.getAttribute('data-state'));
  t.assert(broken === 'broken', `the chainmail's tooltip says broken (${broken})`);
  await t.screenshot('tooltip-broken');

  t.step('Iron & Ichor mends everything');
  await t.navigate('shop', { building: 'smithy' });
  await t.waitForTestId('shop-panel');
  if (await t.exists('shop-tab-services')) await t.click('shop-tab-services');
  await t.waitForTestId('shop-service-row-0');
  const rows = await t.eval(() =>
    [...document.querySelectorAll('[data-testid^="shop-service-row-"]')].map((r) => ({ id: r.getAttribute('data-testid'), service: r.getAttribute('data-service'), target: r.getAttribute('data-target'), text: r.textContent ?? '' })),
  );
  t.log(JSON.stringify(rows.map((r) => `${r.service}: ${r.text}`)));
  const all = rows.find((r) => r.service === 'repair_all');
  t.assert(all, 'a Repair everything row');
  t.assert(rows.filter((r) => r.service === 'repair_item').length === 3, 'one repair row per damaged piece');
  t.assert(await t.exists(`shop-repair-bar-${ids.chest}`), 'repair rows show the durability left');
  await t.screenshot('smithy-repairs');
  const before = (await t.state()).village.gold;
  const index = all.id.replace('shop-service-row-', '');
  await t.click(`shop-service-${index}`);
  await t.waitFor((s) => !s.hero.inventory.equipment.chest.wear && !s.hero.inventory.equipment.mainHand.wear && !s.hero.inventory.equipment.offHand.wear, { label: 'everything mended' });
  const after = (await t.state()).village.gold;
  t.assert(after < before, `gold paid (${before} → ${after})`);
  t.log(`repair everything cost ${before - after} gold`);
  await t.sleep(100);
  t.assert(!(await t.exists(`shop-repair-bar-${ids.chest}`)), 'the repair rows are gone');
  await t.screenshot('smithy-mended');
}
