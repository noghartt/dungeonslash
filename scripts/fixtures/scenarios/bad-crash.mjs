export const description = 'fixture: must FAIL on an uncaught page exception';
export async function run(t) {
  await t.goto('/app.html?variant=crash');
  await t.sleep(400);
  await t.click('start-btn');
}
