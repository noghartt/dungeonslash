// Settings → Sound (ADR 0037): the player picks the remastered files (`v2`, the default) or the classic synth
// (`legacy`). The choice reaches the engine at once, is saved, survives a reload; a `?sound=` link sets it for the
// session and the player's own click ends that. (What the v2 path plays is checked in audio-v2.mjs.)
export const description = 'settings: the sound set (v2 / legacy) reaches the engine, persists, ?sound= override';
export const timeoutMs = 60000;

const engineSet = (t) => t.eval(() => ({ port: window.__ds.audio().soundSet, engine: window.__ds.audio().engine?.set, setting: window.__ds.settings().soundSet }));

export async function run(t) {
  await t.goto('/?fresh=1&seed=5');
  await t.eval(() => localStorage.removeItem('ds.settings'));
  await t.goto('/?fresh=1&seed=5');

  t.step('the default: remastered');
  await t.navigate('settings');
  await t.waitForScreen('settings');
  let now = await engineSet(t);
  t.assert(now.setting === undefined && now.port === 'v2' && now.engine === 'v2', `a player who never chose gets v2: ${JSON.stringify(now)}`);
  t.assert((await t.eval(() => document.querySelector('[data-testid="settings-sound"]')?.dataset.sound)) === 'v2', 'the Sound control shows v2');
  t.assert(!(await t.exists('settings-sound-unsupported')), 'Chrome decodes Ogg Opus: no "not supported" hint');
  await t.screenshot('settings-sound-v2');

  t.step('Classic: applies at once and is saved');
  await t.click('settings-sound-legacy');
  now = await engineSet(t);
  t.assert(now.setting === 'legacy' && now.port === 'legacy' && now.engine === 'legacy', `legacy everywhere: ${JSON.stringify(now)}`);
  t.assert(/"soundSet":"legacy"/.test(await t.eval(() => localStorage.getItem('ds.settings') ?? '')), 'the choice is in storage');

  t.step('survives a reload');
  await t.goto('/?seed=5');
  now = await engineSet(t);
  t.assert(now.setting === 'legacy' && now.engine === 'legacy', `still legacy: ${JSON.stringify(now)}`);

  t.step('a ?sound= link: for this session; the player\'s click ends it');
  await t.goto('/?seed=5&sound=v2');
  now = await engineSet(t);
  t.assert(now.setting === 'legacy' && now.engine === 'v2', `the link plays v2 over a legacy setting: ${JSON.stringify(now)}`);
  await t.navigate('settings');
  await t.waitForScreen('settings');
  t.assert(await t.exists('settings-sound-override'), 'the control says the set comes from the link');
  await t.screenshot('settings-sound-link');
  await t.click('settings-sound-v2');
  now = await engineSet(t);
  t.assert(now.setting === undefined && now.engine === 'v2' && !(await t.exists('settings-sound-override')), `picked: saved as the default, override over: ${JSON.stringify(now)}`);
}
