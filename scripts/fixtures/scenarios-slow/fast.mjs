export const description = 'fixture: a normal scenario';
export async function run(t) { await t.goto('/app.html?fresh=1'); await t.waitForScreen('title'); }
