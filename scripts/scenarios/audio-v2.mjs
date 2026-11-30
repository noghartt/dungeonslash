// Audio v2 (ADR 0037) in a real browser: with the jukebox's fixture pack (`?pack=fixture`, test tones under
// src/dev/jukebox/fixture) a v2 effect and a v2 track are fetched, DECODED and played (the engine says which path it
// took, the master bus is not silent), takes do not repeat, the Synth / v2 switch crossfades the track to the
// other set, ids without files play the synth, the loop-seam audition and the verdict desk work. Then the page
// without the fixture: whatever `assets/v2/audio` holds, an id without a file plays the synth, with no page error.
export const description = 'audio v2: fixture pack decoded and played in the jukebox, synth fallback per id, set switch';
export const timeoutMs = 90000;

async function until(t, fn, label, timeout = 15000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    last = await t.eval(fn);
    if (last) return last;
    await t.sleep(100);
  }
  throw new Error(`timed out: ${label} (last: ${JSON.stringify(last)})`);
}
const v2 = (t) => t.eval(() => window.__jukebox.v2());

export async function run(t) {
  t.step('the jukebox with the fixture pack');
  await t.goto('/jukebox.html?pack=fixture', { ready: '__jukebox' });
  const ids = await t.eval(() => window.__jukebox.v2Ids());
  t.assert(ids.music.includes('battle') && ids.sfx.includes('hit_flesh'), `fixture pack listed: ${JSON.stringify(ids)}`);
  t.assert((await t.eval(() => document.querySelectorAll('.has-v2').length)) === ids.music.length + ids.sfx.length, 'every id with files is marked');

  t.step('init (a click), every take of every effect is decoded');
  await t.click('sfx-coins');
  await until(t, () => { const s = window.__jukebox.v2(); return s.decodedSfx === s.sfxTakes && s.sfxTakes > 0; }, 'all fixture takes decoded');
  await until(t, () => window.__jukebox.v2().last.sfx, 'the first click played (after init)');
  let s = await v2(t);
  t.assert(s.v2Supported === true && s.v2Unsupported === false, `the Ogg Opus probe passes in Chrome: ${s.v2Supported}`);
  t.assert(s.set === 'v2' && s.last.sfx?.id === 'coins' && s.last.sfx.source === 'synth', `coins has no file: the synth plays it: ${JSON.stringify(s.last.sfx)}`);

  t.step('a v2 effect: a decoded take plays, never the same take twice in a row');
  const takes = [];
  for (let i = 0; i < 6; i++) {
    await t.click('sfx-hit_flesh');
    s = await v2(t);
    t.assert(s.last.sfx?.id === 'hit_flesh' && s.last.sfx.source === 'v2', `hit_flesh played from its file: ${JSON.stringify(s.last.sfx)}`);
    takes.push(s.last.sfx.take);
  }
  t.log(`takes: ${takes.join(' ')}`);
  t.assert(takes.every((n, i) => i === 0 || n !== takes[i - 1]), `no take twice in a row: ${takes.join(' ')}`);
  // one more hit, the master bus sampled every 10 ms through it: the decoded take must SOUND, not only be picked
  const heard = await t.eval(async () => {
    document.querySelector('[data-testid="sfx-hit_flesh"]').click();
    let peak = 0;
    for (const end = performance.now() + 700; performance.now() < end; await new Promise((r) => setTimeout(r, 10)))
      peak = Math.max(peak, window.__jukebox.level());
    return { peak, last: window.__jukebox.v2().last.sfx };
  });
  t.log(`master RMS peak through a v2 hit: ${heard.peak.toFixed(4)}`);
  t.assert(heard.last?.source === 'v2', `the measured hit came from its file: ${JSON.stringify(heard.last)}`);
  t.assert(heard.peak > 0.002, `the v2 effect is heard on the master bus: RMS peak ${heard.peak}`);

  t.step('a v2 track: decoded on its first play, loops through the music bus');
  await t.click('track-battle');
  await until(t, () => window.__jukebox.v2().playing?.source === 'v2' && window.__jukebox.v2().playing.id === 'battle', 'battle plays from its file');
  s = await v2(t);
  t.assert(s.decodedMusic.includes('battle') && s.played.v2Music >= 1, `battle decoded: ${JSON.stringify(s.decodedMusic)}`);
  await t.sleep(700);
  const rms = await t.eval(() => window.__jukebox.level());
  t.log(`master RMS during the v2 battle track: ${rms.toFixed(4)}`);
  t.assert(rms > 0.005, `the v2 track sounds: RMS ${rms}`);
  // outlives the file's 6 s: it loops
  await t.sleep(6500);
  const looped = await t.eval(() => window.__jukebox.level());
  t.assert(looped > 0.005 && (await v2(t)).playing?.source === 'v2', `still sounding after the file's end (the loop): RMS ${looped}`);
  await t.screenshot('jukebox-v2-fixture');

  t.step('Synth / v2: the track crossfades to the other set and back');
  await t.click('set-legacy');
  s = await v2(t);
  t.assert(s.set === 'legacy' && s.playing?.id === 'battle' && s.playing.source === 'synth', `legacy: battle on the synth: ${JSON.stringify(s.playing)}`);
  await t.click('sfx-hit_flesh');
  t.assert((await v2(t)).last.sfx.source === 'synth', 'legacy: effects on the synth');
  await t.click('set-v2');
  await until(t, () => window.__jukebox.v2().playing?.source === 'v2', 'back to the file');

  t.step('a track without a file plays the synth');
  await t.click('track-dungeon_ossuary');
  s = await v2(t);
  t.assert(s.playing?.id === 'dungeon_ossuary' && s.playing.source === 'synth', `no file: synth: ${JSON.stringify(s.playing)}`);

  t.step('the listening desk: a take, the loop seam, a verdict');
  await t.click('v2-take-hit_flesh-2');
  await until(t, () => window.__jukebox.v2().last.sfx?.take === 2, 'take 2 played');
  await t.click('v2-seam-battle');
  await until(t, () => window.__jukebox.v2().playing?.id === 'battle', 'the seam audition plays battle');
  await t.click('v2-verdict-hit_flesh-2-keep');
  await t.click('v2-verdict-battle-reject');
  const verdicts = JSON.parse(await t.eval(() => document.querySelector('#verdicts').value));
  t.assert(verdicts.sfx.hit_flesh.takes['2'] === 'keep' && verdicts.music.battle.verdict === 'reject', `verdicts collected: ${JSON.stringify(verdicts)}`);
  await t.eval(() => document.querySelector('[data-testid="takes"]').scrollIntoView());
  await t.screenshot('jukebox-v2-desk');
  await t.click('stop');

  t.step('the shipped pack: ids without files fall back to the synth, no page error');
  await t.goto('/jukebox.html', { ready: '__jukebox' });
  const shipped = await t.eval(() => window.__jukebox.v2Ids());
  t.log(`shipped pack: ${shipped.music.length} tracks, ${shipped.sfx.length} effects`);
  const track = (await t.eval(() => window.__jukebox.tracks)).find((id) => !shipped.music.includes(id));
  const effect = (await t.eval(() => window.__jukebox.sfx)).find((id) => !shipped.sfx.includes(id));
  if (effect) {
    await t.click(`sfx-${effect}`);
    s = await until(t, () => window.__jukebox.v2().last.sfx && window.__jukebox.v2(), 'the first click played (after init)');
    t.assert(s.last.sfx?.source === 'synth', `${effect} (no file) on the synth: ${JSON.stringify(s.last.sfx)}`);
  }
  if (track) {
    await t.click(`track-${track}`);
    s = await until(t, () => window.__jukebox.v2().playing, 'a track plays');
    t.assert(s.source === 'synth', `${track} (no file) on the synth: ${JSON.stringify(s)}`);
    await t.sleep(500);
    t.assert((await t.eval(() => window.__jukebox.level())) > 0.001, 'the synth track sounds');
  }
  await t.click('stop');
}
