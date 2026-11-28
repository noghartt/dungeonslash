export const description = 'fixture: clickIfPresent clicks what is there and shrugs at what is not';
export async function run(t) {
  await t.goto('/app.html?fresh=1&seed=3');
  t.assert((await t.clickIfPresent('no-such-modal', { timeout: 300 })) === false, 'absent element must return false');
  t.assert((await t.clickIfPresent('start-btn')) === true, 'present element must be clicked');
  await t.waitForScreen('village');
}
