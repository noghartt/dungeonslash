export const description = 'fixture: must FAIL clicking a testid that does not exist';
export async function run(t) {
  await t.goto('/app.html');
  await t.click('nope', { timeout: 500 });
}
