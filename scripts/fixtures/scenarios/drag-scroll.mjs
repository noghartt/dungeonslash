export const description = 'fixture: drag between two elements that need page scrolling to both be on screen';
export async function run(t) {
  await t.goto('/app.html?variant=scroll');
  await t.click('start-btn');
  await t.waitForScreen('village');
  await t.drag('item-sword', 'slot-weapon');
  await t.waitFor((s) => s.equipped.weapon === 'sword', { label: 'sword equipped after scrolled drag' });
}
