// The machinery of the trailers (scripts/trailer.mjs: the short cut and `--cut full`): filmed pages on the virtual
// clock (scripts/lib/capture.mjs), the cards (title, Equipment, end), fights filmed from `loadState`, the offline mix
// in the jukebox page and the ffmpeg encode. Nothing here knows a cut: shots, frames and sound come in as arguments.
import { existsSync, linkSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { waitForReady, watchPage } from './browser.mjs';
import { installVirtualTime, renderAudio, shoot, startVirtualTime, stepFrames, waitAudioReady } from './capture.mjs';
import { createSimLoader } from './sim-loader.mjs';

/** Settings of every filmed page: full gore, shake on, 1× speed, the score muted (the trailer has its own). */
export const SETTINGS = { version: 1, volume: { master: 0.9, music: 0, sfx: 1 }, gore: 'full', screenShake: 1, combatSpeed: 1 };

export const pad = (n, w = 4) => String(n).padStart(w, '0');
export const ramp = (k, from, len) => Math.max(0, Math.min(1, (k - from) / len));

// ---- the game in a page -------------------------------------------------------------------------------------------

/**
 * Open the game at `path` on the virtual clock. `settings` replaces SETTINGS; `init(page)` runs before the page loads
 * (more `evaluateOnNewDocument` shims: a seeded `Math.random`).
 */
export async function openPage(browser, base, path, { audioSeconds = 0, settings = SETTINGS, init } = {}) {
  const page = await browser.newPage();
  const sink = watchPage(page, { ignore: [/AudioContext/] });
  await page.evaluateOnNewDocument((s) => {
    localStorage.setItem('ds.settings', JSON.stringify({ app: 'dungeonslash', version: 1, savedAt: 0, data: s }));
  }, settings);
  if (init) await init(page);
  await installVirtualTime(page, { audioSeconds });
  await page.goto(base.url + path, { waitUntil: 'networkidle0', timeout: 90000 });
  await waitForReady(page, '__ds', 30000);
  if (audioSeconds > 0) {
    // the first key press unlocks sound (app/bootstrap.ts); Shift does nothing else
    await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' })));
    await waitAudioReady(page);
  }
  await startVirtualTime(page);
  // a full-screen black layer for dips (above the stage and its UI)
  await page.evaluate(() => {
    const d = document.createElement('div');
    d.id = '__dip';
    Object.assign(d.style, { position: 'fixed', inset: '0', background: '#000', opacity: '0', zIndex: '2147483647', pointerEvents: 'none' });
    document.body.appendChild(d);
  });
  return { page, sink };
}

export const setDip = (page, opacity) => page.evaluate((o) => (document.getElementById('__dip').style.opacity = String(o)), opacity);

/** Black-dip opacity for frame k of a shot. */
export function dipOf(shot, k) {
  const n = shot.frames;
  let o = 0;
  if (shot.dipIn && k < shot.dipIn) o = Math.max(o, 1 - (k + 1) / (shot.dipIn + 1));
  if (shot.dipOut && k >= n - shot.dipOut) o = Math.max(o, (k - (n - shot.dipOut) + 1) / (shot.dipOut + 1));
  if (shot.fadeIn && k < shot.fadeIn) o = Math.max(o, 1 - k / shot.fadeIn);
  if (shot.fadeOut && k >= n - shot.fadeOut) o = Math.max(o, (k - (n - shot.fadeOut) + 1) / shot.fadeOut);
  return o;
}

export async function checkPage(page, sink, what) {
  const errors = [...sink.errors, ...(await page.evaluate(() => [...(window.__ds?.errors ?? []).map(String), ...(window.__vt?.errors ?? [])]))];
  if (errors.length) throw new Error(`${what}: page errors:\n  ${errors.slice(0, 6).join('\n  ')}`);
}

/**
 * Screenshot frame k of a shot into `dir`: the dip of the shot over it, and the cut's own layers (`decorate`:
 * captions, a cursor) drawn first. `decorate(page, null, -1)` must clear them (stills).
 */
export async function shootShotFrame(page, shot, k, dir, decorate) {
  if (decorate) await decorate(page, shot, k);
  await setDip(page, dipOf(shot, k));
  await shoot(page, join(dir, `${pad(k)}.png`));
  await setDip(page, 0);
}

/**
 * Film one fight: step it from `loadState`, screenshot the frames of its shots (and stills), render its sound.
 * `wanted`: [{ shot, at, frames } | { still, at, overlay }]. Returns the filmed sound by shot id:
 * { [shotId]: { sampleRate, channels, data } }.
 */
export async function filmFight(browser, base, { key, spec, fight, wanted, fps, frameDir, outDir, log = () => {}, decorate }) {
  const { seed, origin } = spec.fight;
  const last = Math.max(...wanted.map((w) => w.at + (w.frames ?? 1)));
  const audioSeconds = wanted.some((w) => w.shot) ? last / fps + 8 : 0;
  const { page, sink } = await openPage(browser, base, `/?fresh=1&seed=${seed}&new=1&origin=${origin}&${spec.boot}`, { audioSeconds });
  try {
    const shown = await page.evaluate((st) => window.__ds.loadState(st), fight.state);
    if (shown !== 'battle') throw new Error(`${key}: loadState showed "${shown}", not the battle`);
    const marks = {};
    for (let f = 0; f <= last; f++) {
      await stepFrames(page, 1, 1000 / fps);
      for (const w of wanted) {
        const k = f - w.at;
        if (k < 0 || k >= (w.frames ?? 1)) continue;
        if (w.shot && k === 0) marks[w.shot.id] = await page.evaluate(() => window.__vt.audioTime());
        if (w.shot) {
          await shootShotFrame(page, w.shot, k, frameDir(w.shot.id), decorate);
        } else {
          // a still is the game alone: the cut's layers (captions) are cleared first
          if (decorate) await decorate(page, null, -1);
          if (w.overlay) await page.evaluate(cardOverlay, w.overlay);
          await shoot(page, join(outDir, `${w.still}.png`));
          if (w.overlay) await clearOverlay(page);
          log(`  still ${w.still}.png (${key} frame ${f})`);
        }
      }
    }
    await checkPage(page, sink, key);
    const shotsHere = wanted.filter((w) => w.shot);
    if (!shotsHere.length || audioSeconds <= 0) return {};
    return await renderShotAudio(page, shotsHere.map((w) => ({ id: w.shot.id, at: marks[w.shot.id], len: w.shot.frames / fps })));
  } finally {
    await page.close();
  }
}

/** The filmed sound of shots: [{ id, at (audio seconds), len }] → { [id]: { sampleRate, channels, data } }, ringing 0.45 s on. */
export async function renderShotAudio(page, marks, tail = 0.45) {
  const rendered = await renderAudio(page, marks.map((m) => [m.at, m.at + m.len + tail]));
  const audio = {};
  marks.forEach((m, i) => (audio[m.id] = rendered[i]));
  return audio;
}

// ---- the cards: title, equipment, end --------------------------------------------------------------------------

/** The overlay of a card, laid out in the stage's 640×360 UI space (scaled with it, in the game's pixel fonts). */
export function cardOverlay(kind) {
  const ui = document.querySelector('[data-testid="ui-root"]');
  document.getElementById('__card')?.remove();
  document.getElementById('__card-style')?.remove();
  const style = document.createElement('style');
  style.id = '__card-style';
  const layer = document.createElement('div');
  layer.id = '__card';
  Object.assign(layer.style, { position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: '50' });
  const el = (tag, cls, text, css, part) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    Object.assign(e.style, { position: 'absolute', margin: '0', whiteSpace: 'nowrap' }, css);
    if (part) e.dataset.part = part;
    layer.appendChild(e);
    return e;
  };
  const centred = { left: '0', width: '640px', textAlign: 'center' };
  if (kind === 'title') {
    // the candle of the loading screen; its words are hidden and its blood bar is covered by the title
    style.textContent = '[data-testid="loading"] { display: none !important; }';
    el('div', '', '', { left: '140px', top: '256px', width: '360px', height: '26px', background: 'var(--ds-void)' });
    el('p', 'ds-logo', 'DungeonSlash', { ...centred, top: '212px' }, 'logo');
    el('p', 'ds-prose', 'a gothic autobattle dungeon crawler', { ...centred, top: '282px', color: 'var(--ds-bone-dim)' }, 'sub');
  } else if (kind === 'end') {
    // the title screen: the game's logo over the blood moon; the menu gives way to where to play
    style.textContent = '.ds-title-screen__menu, .ds-title-screen__save { visibility: hidden !important; } .ds-title-screen__foot { color: var(--ds-bone-dim) !important; }';
    const foot = document.querySelector('.ds-title-screen__foot');
    if (foot) foot.textContent = 'every pixel and every note is generated in code';
    const menu = document.querySelector('.ds-title-screen__menu');
    const button = document.querySelector('[data-testid="title-new-game"]');
    if (menu && button) {
      const box = ui.getBoundingClientRect();
      const s = box.width / 640;
      const r = menu.getBoundingClientRect();
      const top = Math.round((r.top - box.top) / s);
      const mid = Math.round((r.left - box.left + r.width / 2) / s);
      const b = button.cloneNode(true);
      b.removeAttribute('data-testid');
      b.textContent = 'dungeonslash.noghartt.dev';
      Object.assign(b.style, { position: 'absolute', top: `${top + 6}px`, left: `${mid - 110}px`, width: '220px', margin: '0', whiteSpace: 'nowrap' });
      b.dataset.part = 'url';
      layer.appendChild(b);
      el('p', 'ds-prose', 'Play free in your browser', { left: `${mid - 110}px`, width: '220px', textAlign: 'center', top: `${top + 40}px`, color: 'var(--ds-bone-dim)' }, 'play');
    }
  } else if (kind === 'poster') {
    // a clean frame of the game (no HUD), the logo and a play mark: the README's link to the trailer
    style.textContent = '[data-testid="ui-root"] > *:not(#__card) { visibility: hidden !important; }';
    el('div', '', '', { left: '0', top: '0', width: '640px', height: '76px', background: 'linear-gradient(var(--ds-void), transparent)' });
    el('p', 'ds-logo', 'DungeonSlash', { ...centred, top: '10px' });
    const badge = el('div', '', '', { left: '292px', top: '286px', width: '56px', height: '38px', background: 'var(--ds-blood)', border: '2px solid var(--ds-bone-bright)', boxShadow: '2px 2px 0 var(--ds-void)', boxSizing: 'border-box' });
    const tri = document.createElement('div');
    Object.assign(tri.style, { position: 'absolute', left: '21px', top: '8px', width: '0', height: '0', borderTop: '9px solid transparent', borderBottom: '9px solid transparent', borderLeft: '14px solid var(--ds-bone-bright)' });
    badge.appendChild(tri);
    el('p', 'ds-caps', 'WATCH THE TRAILER', { ...centred, top: '330px', color: 'var(--ds-bone-bright)', textShadow: '1px 1px 0 var(--ds-void)' });
  }
  document.head.appendChild(style);
  ui.appendChild(layer);
}

export const clearOverlay = (page) =>
  page.evaluate(() => {
    document.getElementById('__card')?.remove();
    document.getElementById('__card-style')?.remove();
  });

export const setParts = (page, opacities) =>
  page.evaluate((o) => {
    for (const [part, v] of Object.entries(o)) for (const el of document.querySelectorAll(`[data-part="${part}"]`)) el.style.opacity = String(v);
  }, opacities);

/** The hero of the Equipment shot: a templar in relics (named uniques of src/data/items/uniques.ts). */
export async function showcaseState() {
  const sim = await createSimLoader();
  try {
    const run = await sim.load('src/sim/run/index');
    const items = await sim.load('src/sim/items/index');
    const inv = await sim.load('src/sim/inventory/index');
    const rng = await sim.load('src/core/rng');
    const state = run.newGame({ seed: 7, origin: 'templar', name: 'Aldric' });
    const ctx = { rng: rng.seedRng(77), ids: state.ids };
    const kit = [
      ['templar_greathelm', 'the_hollow_helm', 'head'],
      ['chainmail', 'the_stitched_saint', 'chest'],
      ['plate_gauntlets', 'fist_of_the_penitent', 'hands'],
      ['plate_greaves', 'kneel_never', 'legs'],
      ['worn_boots', 'boots_of_the_long_walk', 'feet'],
      ['silver_chain', 'the_silver_tongue', 'neck'],
      ['medallion_of_saints', 'the_tear_of_saint_ines', 'medallion'],
      ['silver_ring', 'the_stolen_halo', 'ring1'],
      ['iron_band', 'the_oathbreakers_band', 'ring2'],
      ['longsword', 'requiem_of_ash', 'mainHand'],
      ['kite_shield', 'the_unbroken_vow', 'offHand'],
    ];
    for (const [baseId, relicId, slot] of kit) {
      const item = items.generateItem(baseId, ctx, { ilvl: 12, rarity: 'relic', relicId });
      const placed = inv.autoPlace(state.village.stash, item);
      if (!placed.ok) throw new Error(`showcase: no room for ${baseId} in the stash`);
      const r = inv.equip(state, item.id, slot);
      if (!r.ok) {
        // a requirement the level-1 hero misses: wear it anyway, the sheet only shows it
        inv.removeFromGrid(state.village.stash, item.id);
        state.hero.inventory.equipment[slot] = item;
      }
    }
    return JSON.parse(JSON.stringify(state));
  } finally {
    await sim.close();
  }
}

/** Film a card (`title`, `end`, `title-screen`, `equipment`): frames of its shots, or stills. */
export async function filmCard(browser, base, kind, wanted, { fps, frameDir, outDir, log = () => {}, decorate }) {
  const last = Math.max(...wanted.map((w) => (w.frames ?? 1) - 1 + (w.at ?? 0)));
  // the title scene keeps the time it has run: the page boots in the village and goes to the title on the virtual
  // clock (a state without a hero, as on a first visit), so its night starts at the same moment every time
  const path = kind === 'title' ? '/?fresh=1&loading=0' : '/?fresh=1&seed=7&new=1&origin=templar&name=Aldric';
  const { page, sink } = await openPage(browser, base, path);
  try {
    if (kind === 'end' || kind === 'title-screen') {
      const shown = await page.evaluate(() => window.__ds.loadState({ ...window.__ds.state(), hero: null, run: null }));
      if (shown !== 'title') throw new Error(`${kind}: loadState showed "${shown}", not the title`);
    }
    if (kind === 'equipment') {
      const state = await showcaseState();
      await page.evaluate((st) => window.__ds.loadState(st), state);
      const shown = await page.evaluate(() => window.__ds.navigate('character', { tab: 'equipment' }));
      if (shown !== 'character') throw new Error(`equipment: navigate showed "${shown}"`);
    }
    await stepFrames(page, 2, 1000 / fps);
    if (kind === 'title' || kind === 'end') await page.evaluate(cardOverlay, kind);
    for (let f = 0; f <= last; f++) {
      await stepFrames(page, 1, 1000 / fps);
      for (const w of wanted) {
        const k = f - (w.at ?? 0);
        if (k < 0 || k >= (w.frames ?? 1)) continue;
        // the first frame is the title itself (what a feed shows before it plays); the line under it comes in
        if (kind === 'title' && w.shot) await setParts(page, { sub: ramp(k, 6, 10) });
        if (kind === 'end' && w.shot) await setParts(page, { url: ramp(k, 8, 6), play: ramp(k, 14, 6) });
        if (w.shot) {
          await shootShotFrame(page, w.shot, k, frameDir(w.shot.id), decorate);
        } else {
          await shoot(page, join(outDir, `${w.still}.png`));
          log(`  still ${w.still}.png (${kind})`);
        }
      }
    }
    await checkPage(page, sink, kind);
  } finally {
    await page.close();
  }
}

/** Assets of /fp-catalog.html (time frozen with `?t=`), copied off their canvases and scaled up nearest-neighbour. */
export async function shootCatalog(browser, base, group, wanted, { outDir, log = () => {} }) {
  const page = await browser.newPage();
  const sink = watchPage(page);
  try {
    await page.goto(`${base.url}/fp-catalog.html?t=1200#${group}`, { waitUntil: 'networkidle0', timeout: 120000 });
    await waitForReady(page, '__gallery', 120000);
    for (const w of wanted) {
      const url = await page.evaluate(
        (asset, k) => {
          const src = document.querySelector(`canvas[data-asset="${asset}"]`);
          if (!src) return null;
          const c = document.createElement('canvas');
          c.width = src.width * k;
          c.height = src.height * k;
          const g = c.getContext('2d');
          g.imageSmoothingEnabled = false;
          g.drawImage(src, 0, 0, c.width, c.height);
          return c.toDataURL('image/png');
        },
        w.asset,
        w.scale ?? 1,
      );
      if (!url) throw new Error(`catalog: no asset ${w.asset}`);
      writeFileSync(join(outDir, `${w.still}.png`), Buffer.from(url.split(',')[1], 'base64'));
      log(`  still ${w.still}.png (${w.asset} ×${w.scale ?? 1})`);
    }
    const errors = [...sink.errors, ...(await page.evaluate(() => window.__gallery.errors ?? []))];
    if (errors.length) throw new Error(`catalog: ${errors.slice(0, 4).join('; ')}`);
  } finally {
    await page.close();
  }
}

// ---- sound --------------------------------------------------------------------------------------------------------

/**
 * Mix the score, the filmed sound of each shot and extra cues offline in the jukebox page (Web Audio), normalised to
 * −1 dBFS through a gentle compressor; writes `wav` (48 kHz stereo 16-bit).
 *
 *   music: [{ track, from (s into the track), at (s into the trailer), levels: [{ at, gain }], stop?: { at, tau } }]
 *          every entry is faded out under the last `fadeOut` s of the trailer; instead of `track` (the synth's
 *          `renderTrack`) an entry may bring its own `pcm: { sampleRate, data }` (interleaved stereo Float32: a
 *          decoded file of the v2 audio pack, whose tracks the jukebox does not render offline)
 *   clips: [{ at, len, gain, sampleRate, data }] the filmed sound (interleaved stereo Float32), ringing past `len`
 *   sfx:   [{ id, at, gain }] cues of the game's bank (renderSfx)
 *   normalize: false leaves the level as mixed (no −1 dBFS peak normalisation): stems compared with each other
 */
export async function mixAudio(browser, base, { duration, music, clips, sfx, fadeOut = 0.9, normalize = true, wav, log = () => {} }) {
  const page = await browser.newPage();
  const sink = watchPage(page);
  try {
    await page.goto(base.url + '/jukebox.html', { waitUntil: 'networkidle0' });
    await waitForReady(page, '__jukebox', 30000);
    const b64 = (data) => Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('base64');
    const spec = {
      duration,
      music: music.map(({ pcm, ...mu }) => (pcm ? { ...mu, sampleRate: pcm.sampleRate, b64: b64(pcm.data) } : mu)),
      clips: clips.map((c) => ({ at: c.at, len: c.len, gain: c.gain, sampleRate: c.sampleRate, b64: Buffer.from(c.data.buffer, c.data.byteOffset, c.data.byteLength).toString('base64') })),
      sfx,
      fadeOut,
      normalize,
    };
    const out = await page.evaluate(async (spec) => {
      const SR = 48000;
      const len = Math.ceil(spec.duration * SR);
      const ctx = new OfflineAudioContext(2, len, SR);
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -9;
      comp.knee.value = 6;
      comp.ratio.value = 5;
      comp.attack.value = 0.004;
      comp.release.value = 0.2;
      comp.connect(ctx.destination);
      const end = spec.duration;
      const interleaved = (b64, sampleRate) => {
        const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
        const inter = new Float32Array(bytes.buffer);
        const n = inter.length / 2;
        const b = ctx.createBuffer(2, n, sampleRate);
        const l = b.getChannelData(0);
        const r = b.getChannelData(1);
        for (let i = 0; i < n; i++) {
          l[i] = inter[2 * i];
          r[i] = inter[2 * i + 1];
        }
        return b;
      };
      // the score, faded out under the last of the end card
      for (const mu of spec.music) {
        const buf = mu.b64 ? interleaved(mu.b64, mu.sampleRate) : await window.__jukebox.renderTrack(mu.track, mu.from + (spec.duration - mu.at) + 1, 1);
        const m = ctx.createBufferSource();
        m.buffer = buf;
        const mg = ctx.createGain();
        mg.gain.setValueAtTime(mu.levels[0].gain, mu.at);
        for (const l of mu.levels.slice(1)) mg.gain.setTargetAtTime(l.gain, l.at, l.tau ?? 0.04);
        if (mu.stop) mg.gain.setTargetAtTime(0, mu.stop.at, mu.stop.tau);
        mg.gain.setTargetAtTime(0, end - spec.fadeOut, spec.fadeOut / 4);
        m.connect(mg).connect(comp);
        m.start(mu.at, mu.from);
        if (mu.stop) m.stop(mu.stop.at + mu.stop.tau * 8);
      }
      // the game's own sound of each shot, ringing a little past its cut
      for (const c of spec.clips) {
        const bytes = Uint8Array.from(atob(c.b64), (ch) => ch.charCodeAt(0));
        const inter = new Float32Array(bytes.buffer);
        const n = inter.length / 2;
        const b = ctx.createBuffer(2, n, c.sampleRate);
        const l = b.getChannelData(0);
        const r = b.getChannelData(1);
        for (let i = 0; i < n; i++) {
          l[i] = inter[2 * i];
          r[i] = inter[2 * i + 1];
        }
        const s = ctx.createBufferSource();
        s.buffer = b;
        const g = ctx.createGain();
        const t0 = c.at;
        const t1 = c.at + c.len;
        const tEnd = c.at + n / c.sampleRate;
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(c.gain, t0 + 0.006);
        g.gain.setValueAtTime(c.gain, t1);
        g.gain.linearRampToValueAtTime(0, Math.min(end, tEnd));
        s.connect(g).connect(comp);
        s.start(t0);
      }
      // extra cues from the game's bank
      for (const x of spec.sfx) {
        const b = await window.__jukebox.renderSfx(x.id);
        const s = ctx.createBufferSource();
        s.buffer = b;
        const g = ctx.createGain();
        g.gain.value = x.gain ?? 1;
        s.connect(g).connect(comp);
        s.start(x.at);
      }
      const rendered = await ctx.startRendering();
      const L = rendered.getChannelData(0);
      const R = rendered.getChannelData(1);
      let peak = 0;
      for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
      // -1 dBFS (`normalize: false` keeps the level as mixed: stems measured against each other)
      const k = spec.normalize && peak > 0 ? 0.89 / peak : 1;
      const i16 = new Int16Array(len * 2);
      for (let i = 0; i < len; i++) {
        i16[2 * i] = Math.round(Math.max(-1, Math.min(1, L[i] * k)) * 32767);
        i16[2 * i + 1] = Math.round(Math.max(-1, Math.min(1, R[i] * k)) * 32767);
      }
      const u8 = new Uint8Array(i16.buffer);
      let str = '';
      for (let i = 0; i < u8.length; i += 0x8000) str += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
      return { b64: btoa(str), sampleRate: SR, peak };
    }, spec);
    if (sink.errors.length) throw new Error(`mix: ${sink.errors.join('; ')}`);
    const pcm = Buffer.from(out.b64, 'base64');
    writeFileSync(wav, Buffer.concat([wavHeader(pcm.length, out.sampleRate), pcm]));
    log(`  mix: ${duration.toFixed(2)} s, ${clips.length} filmed shots, peak before normalising ${out.peak.toFixed(2)}`);
    return wav;
  } finally {
    await page.close();
  }
}

export function wavHeader(bytes, sampleRate, channels = 2) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + bytes, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * channels * 2, 28);
  h.writeUInt16LE(channels * 2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(bytes, 40);
  return h;
}

// ---- ffmpeg -------------------------------------------------------------------------------------------------------

export function findFfmpeg() {
  const tries = [];
  if (process.env.FFMPEG) tries.push([process.env.FFMPEG]);
  tries.push(['ffmpeg'], ['nix', 'shell', 'nixpkgs#ffmpeg', '-c', 'ffmpeg']);
  for (const cmd of tries) {
    const r = spawnSync(cmd[0], [...cmd.slice(1), '-hide_banner', '-version'], { encoding: 'utf8' });
    if (r.status === 0) return cmd;
  }
  throw new Error('ffmpeg not found: set FFMPEG, put ffmpeg on PATH, or install nix');
}

export function ffmpeg(cmd, args) {
  execFileSync(cmd[0], [...cmd.slice(1), '-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
}

/** The frames of every shot, in cut order, as one numbered sequence in `dir` (hard links, no copies). */
export function sequence(shots, frameDir, dir) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  let n = 0;
  for (const s of shots) {
    for (let k = 0; k < s.frames; k++) {
      const src = join(frameDir(s.id), `${pad(k)}.png`);
      if (!existsSync(src)) throw new Error(`missing frame ${src}: film shot "${s.id}" first`);
      linkSync(src, join(dir, `${pad(n++, 5)}.png`));
    }
  }
  return dir;
}

/** H.264 high (yuv420p, faststart) + AAC 192k, 48 kHz stereo: plays everywhere, GitHub included. */
export function encodeMp4(ff, { seq, wav, fps, mp4, crf = 17 }) {
  ffmpeg(ff, [
    '-framerate', String(fps), '-i', join(seq, '%05d.png'), '-i', wav,
    '-c:v', 'libx264', '-preset', 'slow', '-tune', 'animation', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-level:v', '4.0',
    '-x264-params', 'keyint=60:min-keyint=30',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
    '-movflags', '+faststart', '-shortest', mp4,
  ]);
}
