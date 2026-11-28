export const description = 'fixture: must FAIL because __ds never becomes ready';
export async function run(t) {
  await t.goto('/app.html?variant=hang', { timeout: 800 });
}
