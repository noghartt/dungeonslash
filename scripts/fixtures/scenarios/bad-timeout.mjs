export const description = 'fixture: must FAIL waiting for a screen that never comes';
export async function run(t) {
  await t.goto('/app.html');
  await t.waitForScreen('dungeon', 600);
}
