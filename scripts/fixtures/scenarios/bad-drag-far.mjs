export const description = 'fixture: must FAIL clearly when both drag ends cannot be on screen';
export async function run(t) {
  await t.goto('/app.html?variant=scrollfar');
  await t.click('start-btn');
  await t.waitForScreen('village');
  await t.drag('item-sword', 'slot-weapon');
}
