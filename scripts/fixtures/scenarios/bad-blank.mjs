export const description = 'fixture: must FAIL on a flat-colour screenshot';
export async function run(t) {
  await t.goto('/app.html');
  await t.eval(() => { document.body.innerHTML = ''; document.body.style.background = '#000'; });
  await t.screenshot('black');
}
