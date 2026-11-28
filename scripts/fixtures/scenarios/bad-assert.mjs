export const description = 'fixture: must FAIL on a wrong assertState';
export async function run(t) {
  await t.goto('/app.html?seed=7');
  await t.waitForScreen('title');
  t.step('wrong assertion');
  await t.assertState('seed is 99', (s) => s.seed === 99);
}
