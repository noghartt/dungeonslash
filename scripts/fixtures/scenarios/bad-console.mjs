export const description = 'fixture: must FAIL on console.error';
export async function run(t) {
  await t.goto('/app.html?variant=consoleerror');
  await t.sleep(400);
  await t.screenshot('x');
}
