// Audio v2 (ADR 0037) with the SHIPPED pack (assets/v2/audio): the index has no problems, every effect take and
// every music track decodes in a real browser, and each track plays from its file.
export const description = 'audio v2: the shipped pack decodes in Chrome (every take, every track) with no problems';
export const timeoutMs = 180000;

async function until(t, fn, label, timeout = 60000, ...args) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    last = await t.eval(fn, ...args);
    if (last) return last;
    await t.sleep(200);
  }
  throw new Error(`timed out: ${label} (last: ${JSON.stringify(last)})`);
}

export async function run(t) {
  t.step('the jukebox with the shipped pack');
  await t.goto('/jukebox.html', { ready: '__jukebox' });
  const ids = await t.eval(() => window.__jukebox.v2Ids());
  t.assert(ids.music.length > 0 && ids.sfx.length > 0, `shipped pack listed: ${ids.music.length} tracks, ${ids.sfx.length} sfx`);

  t.step('init, every take decodes, the index has no problems');
  await t.click('sfx-coins');
  const s = await until(t, () => { const s = window.__jukebox.v2(); return s.sfxTakes > 0 && s.decodedSfx === s.sfxTakes && s; }, 'all takes decoded');
  t.assert(s.v2Supported === true, 'Ogg Opus probe passes');
  t.assert(s.pack.problems.length === 0, `pack problems: ${JSON.stringify(s.pack.problems)}`);
  t.log(`decoded ${s.decodedSfx} sfx takes for ${ids.sfx.length} ids`);

  t.step('every track decodes and plays from its file');
  for (const id of ids.music) {
    await t.click(`track-${id}`);
    await until(t, (id) => { const p = window.__jukebox.v2().playing; return p && p.id === id && p.source === 'v2'; }, `${id} plays from its file`, 30000, id);
  }
}
