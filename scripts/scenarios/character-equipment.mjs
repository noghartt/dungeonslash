// Equipment tab of the character screen: the gothic doll (every slot, the two-hander blocking the off hand), keyboard
// navigation with the slot tooltip, a relic in its gilded frame, a body with a severed and a mangled arm (the doll
// greys the hands and says why), a run boon, and the `E` hotkey / HUD button from the dungeon.
export const description = 'character-equipment: doll slots, keyboard + tooltip, relic frame, lost limbs, boons, E from the dungeon';
export const timeoutMs = 90000;

const SLOTS = ['head', 'chest', 'hands', 'legs', 'feet', 'neck', 'medallion', 'ring1', 'ring2', 'mainHand', 'offHand', 'belt', 'backpack', 'pouch'];
const attr = (id, name) => document.querySelector(`[data-testid="${id}"]`)?.getAttribute(name) ?? null;

export async function run(t) {
  t.step('a gravedigger opens the Equipment tab');
  await t.goto('/?fresh=1&seed=3&new=1&origin=gravedigger&name=Mortimer');
  await t.waitForPhase('village');
  await t.navigate('character', { tab: 'equipment' });
  await t.waitForTestId('character-equipment');
  for (const s of SLOTS) await t.assert(await t.exists(`eq-slot-${s}`), `slot ${s} on the doll`);
  await t.assert((await t.eval(attr, 'eq-slot-mainHand', 'data-state')) === 'full', 'the shovel is held');
  await t.assert((await t.eval(attr, 'eq-slot-offHand', 'data-state')) === 'blocked', 'the two-hander blocks the off hand');
  await t.assert((await t.text('eq-light')).includes('belt'), 'the lantern hangs on the belt');
  await t.screenshot('equipment');

  t.step('keyboard: focus the doll, arrows move, the focused slot shows its tooltip');
  await t.eval(() => document.querySelector('[data-testid="eq-slot-mainHand"]').focus());
  await t.waitForTestId('item-tooltip');
  await t.press('ArrowUp');
  const focused = await t.eval(() => document.activeElement?.getAttribute('data-slot'));
  await t.assert(focused === 'chest', `ArrowUp from the main hand reaches the chest (got ${focused})`);
  await t.waitFor(async () => (await t.text('tooltip')).length > 0, { label: 'chest tooltip' });
  await t.press('ArrowRight');
  await t.press('ArrowRight');
  const right = await t.eval(() => document.activeElement?.getAttribute('data-slot'));
  await t.assert(right && right !== 'chest', `ArrowRight moves on (got ${right})`);
  await t.screenshot('equipment-keyboard');

  t.step('a relic, a severed left arm, a mangled right arm, an oiled blade');
  const s = await t.state();
  const h = s.hero;
  h.inventory.equipment.head = { id: 'relic-crown', baseId: 'bone_crown', ilvl: 3, rarity: 'relic', relicId: 'crown_of_ten_thousand_eyes', affixes: [], stack: 1, rotated: false };
  h.body.parts.armL = { hp: 0, condition: 'severed' };
  h.body.parts.armR = { hp: 0, condition: 'mangled' };
  h.inventory.equipment.mainHand.coating = { oil: 'fire_oil', fightsLeft: 2 };
  await t.loadState(s);
  await t.navigate('character', { tab: 'equipment' });
  await t.waitForTestId('character-equipment');
  await t.assert((await t.eval(attr, 'eq-slot-head', 'data-frame')) === 'unique', 'the relic wears the unique frame');
  await t.assert((await t.eval(attr, 'eq-slot-mainHand', 'data-state')) === 'unusable', 'the shovel cannot be swung');
  await t.assert((await t.eval(attr, 'eq-hand-mainHand', 'data-usable')) === 'false', 'the hand panel marks it');
  const why = await t.text('eq-hand-mainHand');
  await t.assert(/mangled/.test(why), `the reason names the mangled arm (got "${why}")`);
  await t.assert((await t.text('eq-hand-mainHand')).includes('Fire Oil') || /oil/i.test(await t.text('eq-hand-mainHand')), 'the oil coating is listed');
  await t.assert(await t.exists('eq-body-armL'), 'the severed arm is listed under the flesh');
  await t.screenshot('equipment-wounds');
  await t.hover('eq-slot-head');
  await t.waitFor(async () => /Ten Thousand Eyes/.test(await t.text('tooltip')), { label: 'relic tooltip' });
  await t.screenshot('equipment-relic-wounds');

  t.step('in the dungeon: the HUD button and the E key open the tab');
  await t.navigate('village');
  await t.eval(() => window.__ds.game.enterDungeon('ossuary'));
  await t.waitForScreen('level_map');
  await t.click('hud-equipment');
  await t.waitForTestId('character-equipment');
  await t.press('Escape');
  await t.waitForScreen('level_map');
  await t.press('e');
  await t.waitForTestId('character-equipment');
  await t.screenshot('equipment-dungeon');
}
