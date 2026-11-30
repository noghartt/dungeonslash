// Settings → Art (assets v2, ADR 0036): the player picks the painted set (`v2`, the default) or the classic
// procedural art (`legacy`). The choice is saved with the settings, survives a reload, and takes effect at once —
// no reload: inside a dungeon the level is warmed again behind the loading screen and the very next frame is drawn
// with the other set.
//
// "The frame changes" is measured, not assumed: the room is read off the stage canvas twice under one set (what
// flicker and the idle sway alone change) and once under the other. When the pack under `assets/v2` holds nothing
// (a checkout without the generated art) both sets are the same picture, and the scenario says so instead of
// failing.
import { roomFixture } from './run-lib/fixture.mjs';

export const description = 'settings: the art set (v2 / legacy) persists, applies without a reload and changes the game frame';
export const timeoutMs = 120000;

/** Every 4th pixel of every 4th row of the stage canvas, as packed colours. */
const sample = () => {
  const c = document.querySelector('[data-testid="stage-canvas"]');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  const out = [];
  for (let y = 0; y < c.height; y += 4) for (let x = 0; x < c.width; x += 4) out.push((d[(y * c.width + x) * 4] << 16) | (d[(y * c.width + x) * 4 + 1] << 8) | d[(y * c.width + x) * 4 + 2]);
  return out;
};
const differ = (a, b) => (a.length === b.length ? a.reduce((n, v, i) => n + (v !== b[i] ? 1 : 0), 0) / a.length : 1);

async function idle(t) {
  await t.waitFor(async () => (await t.eval(() => window.__ds.loading())) === null, { timeout: 30000, label: 'the loading screen is gone' });
}

/** The room as the stage shows it now (settled: the hero has walked in). */
async function frame(t) {
  await t.eval(() => window.__ds.stage.advance(1600));
  return t.eval(sample);
}

async function choose(t, set) {
  await t.navigate('settings');
  await t.waitForScreen('settings');
  await t.click(`settings-art-${set}`);
  // inside a dungeon the level is warmed again for the other set: the screen is hidden until that is done
  await idle(t);
  const shown = await t.eval(() => document.querySelector('[data-testid="settings-art"]')?.dataset.art);
  t.assert(shown === set, `the Art control shows ${set}: ${shown}`);
  const art = await t.eval(() => window.__ds.art());
  t.assert(art.set === set, `the renderer draws the ${set} set: ${art.set}`);
  await t.screenshot(`settings-${set}`);
  await t.eval(() => window.__ds.back());
  await t.waitForScreen('room');
}

export async function run(t) {
  await t.goto('/?fresh=1&seed=5');
  t.assert(await t.eval(() => window.__ds.simReady()), 'sim/run must be implemented for this scenario');
  // a clean slate: the settings live in their own storage key, apart from the save
  await t.eval(() => localStorage.removeItem('ds.settings'));
  await t.goto('/?fresh=1&seed=5');

  t.step('a treasure room of the Ossuary, in the default set');
  const room = await roomFixture({ type: 'treasure', seed: 5, accept: (r) => r.detail.type === 'treasure' && !r.detail.mimic });
  await t.loadState(room.state);
  await t.waitForScreen('room');
  await idle(t);
  const first = await t.eval(() => ({ setting: window.__ds.settings().artSet, art: window.__ds.art() }));
  t.assert(first.setting === undefined && first.art.set === 'v2', `a player who never chose gets v2: ${JSON.stringify({ setting: first.setting, set: first.art.set })}`);
  t.log(`pack: ${JSON.stringify(first.art.pack)}, decoded ${first.art.decoded}/${first.art.images}, failed ${first.art.failed.length}, problems ${first.art.problems.length}`);
  t.assert(first.art.failed.length === 0, `every image of the pack decodes: ${first.art.failed.join('; ')}`);
  const hasPack = first.art.pack.textures + first.art.pack.props > 0;
  if (hasPack) t.assert(first.art.decoded > 0, 'the loading screen waited for the pack images of the level');
  const v2a = await frame(t);
  const v2b = await frame(t);
  const noise = differ(v2a, v2b);
  await t.screenshot('room-v2');

  t.step('Settings → Art → Classic: applies without a reload');
  await choose(t, 'legacy');
  t.assert((await t.eval(() => window.__ds.settings().artSet)) === 'legacy', 'the setting says legacy');
  t.assert(/"artSet":"legacy"/.test(await t.eval(() => localStorage.getItem('ds.settings') ?? '')), 'the choice is in storage (key ds.settings)');
  const legacy = await frame(t);
  await t.screenshot('room-legacy');
  const changed = differ(v2a, legacy);
  t.log(`frame: ${(noise * 100).toFixed(1)} % of the samples move by themselves, ${(changed * 100).toFixed(1)} % differ between the sets`);
  if (hasPack) t.assert(changed > 0.2 && changed > noise * 2, `the classic art is another picture: ${(changed * 100).toFixed(1)} % differ (noise ${(noise * 100).toFixed(1)} %)`);
  else t.log('the pack holds no environment art: both sets draw the procedural art (nothing to compare)');

  t.step('the choice survives a reload');
  await t.eval(() => window.__ds.save());
  await t.goto('/?seed=5');
  await idle(t);
  const after = await t.eval(() => ({ setting: window.__ds.settings().artSet, set: window.__ds.art().set, decoded: window.__ds.art().decoded }));
  t.assert(after.setting === 'legacy' && after.set === 'legacy', `still legacy after the reload: ${JSON.stringify(after)}`);
  t.assert(after.decoded === 0, `the classic set fetches nothing of the pack: ${after.decoded} images decoded`);

  t.step('back to the painted set: the frame is the first one again');
  if ((await t.screen()) !== 'room') {
    await t.loadState(room.state);
    await t.waitForScreen('room');
    await idle(t);
  }
  await choose(t, 'v2');
  t.assert((await t.eval(() => window.__ds.settings().artSet)) === undefined, 'the default set is stored as "no choice"');
  const again = await frame(t);
  const back = differ(v2a, again);
  t.log(`frame: ${(back * 100).toFixed(1)} % differ from the first v2 frame`);
  if (hasPack) t.assert(back < changed / 2, `the painted set is back: ${(back * 100).toFixed(1)} % differ from the first frame, ${(changed * 100).toFixed(1)} % did under the classic set`);
  await t.screenshot('room-v2-again');

  t.step('a ?art= link: the control shows the set in use, and the player\'s click ends the override');
  await t.eval(() => window.__ds.save());
  await t.goto('/?seed=5&art=legacy');
  await idle(t);
  const linked = await t.eval(() => ({ setting: window.__ds.settings().artSet, art: window.__ds.art() }));
  t.assert(linked.setting === undefined && linked.art.set === 'legacy' && linked.art.override === 'legacy', `the link draws legacy over a v2 setting: ${JSON.stringify({ setting: linked.setting, set: linked.art.set, override: linked.art.override })}`);
  await t.navigate('settings');
  await t.waitForScreen('settings');
  const shown = await t.eval(() => ({ ...document.querySelector('[data-testid="settings-art"]').dataset, note: !!document.querySelector('[data-testid="settings-art-override"]'), legacySelected: document.querySelector('[data-testid="settings-art-legacy"]').className.includes('selected') }));
  t.assert(shown.art === 'legacy' && shown.override === 'legacy' && shown.note && shown.legacySelected, `the control shows what is drawn, and says it comes from the link: ${JSON.stringify(shown)}`);
  await t.screenshot('settings-link-override');
  await t.click('settings-art-v2');
  await idle(t);
  const picked = await t.eval(() => ({ setting: window.__ds.settings().artSet, set: window.__ds.art().set, override: window.__ds.art().override, note: !!document.querySelector('[data-testid="settings-art-override"]'), art: document.querySelector('[data-testid="settings-art"]')?.dataset.art }));
  t.assert(picked.set === 'v2' && picked.override === null && !picked.note && picked.art === 'v2' && picked.setting === undefined, `the player's pick is drawn and the override is over: ${JSON.stringify(picked)}`);
  // picking the set the link asked for makes it the player's own
  await t.goto('/?seed=5&art=legacy');
  await idle(t);
  await t.navigate('settings');
  await t.waitForScreen('settings');
  await t.click('settings-art-legacy');
  await idle(t);
  const kept = await t.eval(() => ({ setting: window.__ds.settings().artSet, set: window.__ds.art().set, override: window.__ds.art().override }));
  t.assert(kept.setting === 'legacy' && kept.set === 'legacy' && kept.override === null, `the link's set, picked, is saved as the player's: ${JSON.stringify(kept)}`);
  await t.click('settings-art-v2');
  await idle(t);
}
