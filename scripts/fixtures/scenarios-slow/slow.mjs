export const description = 'fixture: a slow scenario (skipped unless asked for)';
export const slow = true;
export async function run(t) { await t.goto('/app.html?fresh=1'); await t.waitForScreen('title'); }
