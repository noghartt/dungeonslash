// The painted-art trailer (`pnpm trailer --cut v2` → artifacts/trailer-v2/, or --out): ~30 s for the feeds that shows
// the assets-v2 set (ADR 0036) and the generated score (ADR 0037), filmed from the built game.
//
// The animated title, Gravenhold, a step into the Ossuary's shrine with the lantern raised, the Ossuary's skeletons
// (the longsword's frost trail, a sword arm cut out of a painted soldier, one dropped in a heap of bones), the Crimson
// Cathedral (a flagellant zealot under his bell, Vicar Sanguis's crimson bolt under the rose window), the Drowned Abbey
// (Ember Volley across the flooded nave, the abyssal priest burning, the fishman's charge), the Tidebound Abbess, and
// an end card on the title painting.
//
// Method: the trailer kit's (scripts/lib/trailer-kit.mjs). Every page is pinned to the painted set and the v2 sound
// (`?art=v2&sound=v2`) and filmed on the virtual clock at 1280×720, the stage at exactly 2× with no frame around it
// (at 1920×1080 the shell gives up a scale step for its ornamental frame, src/render/frame/layout.ts); the encode
// scales that ×1.5 nearest-neighbour to 1920×1080, which is exact on the 2×2 blocks: every game pixel of the native
// 640×360 frame becomes a crisp 3×3 block. Fights are the real sim's
// (scripts/lib/trailer-v2-states.mjs); before a fight is filmed the pack files it will draw (every effect sheet, the
// creatures at all ranks, the hero's hands) are decoded, so nothing of the legacy set stands in on screen — each
// filmed frame's effects are counted (`__dsBattle.fxDrawn`) and a frame drawn by the procedural layer, or a pack
// file let go mid-shot, is reported. The game's own sound is filmed with it (the v2 effect takes, decoded before the
// shot), and the score is the pack's own files (assets/v2/audio/music, decoded by ffmpeg), cut on their beats: the
// title theme (72 bpm) from its first downbeat under the title, the village and the step into the Ossuary; a smash
// cut into the boss track (156 bpm) on the downbeat where its drums come in, under the fights; the title's bells
// again under the end card. Mixed in the jukebox page (trailer-kit `mixAudio`), normalised to −14 LUFS integrated
// with the true peak at most −1 dBTP (two-pass loudnorm and an oversampled limiter, checked on the decoded AAC).
//
// Outputs (media is not committed): dungeonslash-v2-30s.mp4 (1920×1080 30 fps, H.264 high yuv420p faststart, AAC
// 48 kHz), dungeonslash-v2-30s-square.mp4 (1080×1080: the frame at an exact 2× with bands above and below),
// dungeonslash-v2-poster.png, dungeonslash-v2-contact.png (a frame every 2 s), dungeonslash-v2-shotlist.txt.
//
//   pnpm build && pnpm trailer --cut v2 --out <dir>
//   pnpm trailer --cut v2 --shots sever,kill --out <dir>     # re-film some shots (frames and sound in <dir>/work)
//   pnpm trailer --cut v2 --only mux --out <dir>             # mix and encode what is filmed
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchBrowser } from './browser.mjs';
import { shoot, stepFrames } from './capture.mjs';
import { resolveBase } from './server.mjs';
import { checkPage, ffmpeg, findFfmpeg, mixAudio, openPage, ramp, renderShotAudio, SETTINGS, sequence, shootShotFrame } from './trailer-kit.mjs';
import { HERO, V2_FIGHTS, V2_ROOMS, v2Fight, v2Room } from './trailer-v2-states.mjs';

const FPS = 30;
/** The filmed page: the stage at exactly 2× its native 640×360, no frame; the film is 3× (OUT). */
const VIEW = { width: 1280, height: 720 };
const OUT = { width: 1920, height: 1080 };
const PIN = 'art=v2&sound=v2';

// ---- the score ------------------------------------------------------------------------------------------------------

/**
 * Runs of the cut, each one track of the v2 pack from a beat of it. Beat grids measured on the decoded files (onset
 * autocorrelation and phase, scripts/assets/audio/analyze.py's tempo): `title` 71.91 bpm 4/4, its intro bells strike
 * every two beats (10.05 s, 11.72 s) and the main theme opens on the downbeat at 13.39 s; `boss` 156 bpm 4/4, four
 * bars of organ stabs, a fill, and the drums come in on the downbeat at 6.15 s. `from` puts the beats' attacks 10–30 ms
 * after the picture's cuts (measured on the mixed score: the title's soft attacks peak late).
 */
const SEGMENTS = {
  t: { track: 'title', bpm: 71.912, from: 13.4 },
  b: { track: 'boss', bpm: 156, from: 6.14 },
  e: { track: 'title', bpm: 71.912, from: 10.02 },
};
/**
 * Levels: the score under the cards and the walk, under fights; the filmed sound of fights and rooms. The title's
 * theme measures −14.5 LUFS where it is cut, the boss track −16.4: the fights' score is lifted so the smash cut
 * into the drums is a step UP (≈ +2 dB), and the game's sound sits ≈ 4 LU under the score (stems are measured).
 */
const MUSIC = { card: 0.75, room: 0.7, fight: 1.2 };
const SFX = { fight: 0.95, room: 1.3 };

// ---- the cut --------------------------------------------------------------------------------------------------------

/**
 * In beats of its run's track. Sources: `card` (title, end), `scene` (village), `room` (V2_ROOMS: the step in starts
 * when the shot starts), `fight` (V2_FIGHTS) from fight frame `at`. `plate`: the boss's name plate stays on screen
 * (the rest of the HUD is hidden in every shot). `music` / `sfx` override the levels; `dipIn` / `dipOut` dip that many
 * frames to black.
 */
const CUT = [
  { id: 'title', seg: 't', beats: 4, card: 'title', label: 'Title screen: the animated v2 title, logo and tagline' },
  { id: 'village', seg: 't', beats: 3, scene: 'village', label: 'Gravenhold, the painted village' },
  { id: 'walk', seg: 't', beats: 4, room: 'shrine', label: 'Ossuary shrine: the step in, the lantern raised; light shafts, embers, niche flames' },
  { id: 'sever', seg: 'b', beats: 6, fight: 'ossuary', at: 240, label: 'Ossuary: skeleton soldiers and an archer; the longsword\'s frost trail takes a soldier\'s sword arm (gore full)' },
  { id: 'kill', seg: 'b', beats: 6, fight: 'ossuary', at: 495, label: 'Ossuary: a slash, the soldier falls apart into bones (death effect), the next steps up' },
  { id: 'zealot', seg: 'b', beats: 6, fight: 'cathedral', at: 24, label: 'Crimson Cathedral: a flagellant zealot under his bell lashes out; blood cultists, a crimson priest' },
  { id: 'vicar', seg: 'b', beats: 6, fight: 'vicar', at: 58, label: 'Crimson Cathedral: Vicar Sanguis under the rose window, a crimson bolt, blocked' },
  { id: 'abbey', seg: 'b', beats: 6, fight: 'abbey', at: 24, label: 'Drowned Abbey: the lantern raised, Ember Volley across the flooded nave, the abyssal priest burns' },
  { id: 'fishman', seg: 'b', beats: 4, fight: 'abbey', at: 100, dipOut: 3, label: 'Drowned Abbey: the fishman charges with his trident' },
  { id: 'abbess', seg: 'b', beats: 10, fight: 'abbess', at: 34, dipIn: 6, plate: true, label: 'Boss: the Tidebound Abbess, her name plate, the tide raised' },
  { id: 'end', seg: 'e', beats: 4, card: 'end', label: 'End card: logo, "New painted art — out now", the address' },
];

/** The poster: a clean frame of a fight (no HUD) under the logo and the hook. */
const POSTER = { fight: 'ossuary', at: 262 };
const HOOK = 'New painted art — out now';
const URL_TEXT = 'dungeonslash.noghartt.dev';

// ---- plan -----------------------------------------------------------------------------------------------------------

function plan() {
  const runs = [];
  let frame = 0;
  let run = null;
  const shots = CUT.map((s) => {
    const seg = SEGMENTS[s.seg];
    const beat = 60 / seg.bpm;
    if (!run || run.seg !== s.seg) {
      run = { seg: s.seg, start: frame, beats: 0 };
      runs.push(run);
    }
    const b0 = run.beats;
    run.beats += s.beats;
    const start = run.start + Math.round(b0 * beat * FPS);
    const end = run.start + Math.round(run.beats * beat * FPS);
    frame = end;
    return { ...s, start, frames: end - start };
  });
  return { shots, runs, totalFrames: frame };
}

// ---- in the page ----------------------------------------------------------------------------------------------------

/** A seeded Math.random (mulberry32): the effect takes the bank picks and every particle are the same each run. */
function seededRandom(seed) {
  let a = seed >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hide the HUD (or all of it but the boss's plate): the painted frame alone. */
const HIDE_HUD = '[data-testid="ui-root"] > *:not(#__v2card) { visibility: hidden !important; }';
const KEEP_PLATE = '[data-testid="ui-root"] .bt-boss { visibility: visible !important; }';

/**
 * The cards' layers, in the stage's 640×360 UI space (scaled with it, in the game's fonts):
 *  - title: the title screen without its menu, footer and corner: the logo and the line under it over the moving
 *    painting (the line comes in, `sub`)
 *  - end: the same painting; under the logo the hook, then the address on the game's own button
 *  - poster: a clean frame with the logo above and the hook below
 * Parts that fade carry `data-part` (setParts).
 */
function v2Card(kind, hook, url) {
  const ui = document.querySelector('[data-testid="ui-root"]');
  document.getElementById('__v2card')?.remove();
  document.getElementById('__v2card-style')?.remove();
  const style = document.createElement('style');
  style.id = '__v2card-style';
  const layer = document.createElement('div');
  layer.id = '__v2card';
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
  const ink = 'var(--ds-void)';
  const outline = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]].map(([x, y]) => `${x}px ${y}px 0 ${ink}`).join(', ');
  const hide = '.ds-title-screen__menu, .ds-title-screen__save, .ds-title-screen__foot, .ds-title-screen__corner { visibility: hidden !important; }';
  if (kind === 'title') {
    style.textContent = hide;
    const sub = document.querySelector('.ds-title-screen__sub');
    if (sub) sub.dataset.part = 'sub';
  } else if (kind === 'end') {
    // the logo where the title keeps it; the line under it and the menu give way to the hook and the address
    style.textContent = `${hide} .ds-title-screen__sub { visibility: hidden !important; }`;
    const logo = document.querySelector('[data-testid="title-logo"]');
    const box = ui.getBoundingClientRect();
    const s = box.width / 640;
    const r = logo.getBoundingClientRect();
    const mid = Math.round((r.left - box.left + r.width / 2) / s);
    const below = Math.round((r.bottom - box.top) / s);
    // the hook in the headings' face: the logo's blackletter N reads as "Il" at a glance
    el('p', '', hook, { left: `${mid - 160}px`, width: '320px', top: `${below + 6}px`, textAlign: 'center', fontFamily: 'var(--ds-font-heading)', fontSize: '24px', lineHeight: '24px', color: 'var(--ds-bone-bright)', textShadow: `${outline}, 1px 2px 0 var(--ds-blood-800), 1px 3px 0 ${ink}` }, 'hook');
    const button = document.querySelector('[data-testid="title-new-game"]');
    const b = button.cloneNode(true);
    b.removeAttribute('data-testid');
    b.textContent = url;
    Object.assign(b.style, { position: 'absolute', top: `${below + 44}px`, left: `${mid - 100}px`, width: '200px', margin: '0', whiteSpace: 'nowrap', visibility: 'visible' });
    b.dataset.part = 'url';
    layer.appendChild(b);
    el('p', '', 'Play free in your browser', { left: `${mid - 110}px`, width: '220px', textAlign: 'center', top: `${below + 74}px`, fontFamily: 'var(--ds-font-heading)', fontSize: '16px', lineHeight: '16px', color: 'var(--ds-bone)', textShadow: outline }, 'play');
  } else if (kind === 'poster') {
    style.textContent = '[data-testid="ui-root"] > *:not(#__v2card) { visibility: hidden !important; }';
    el('div', '', '', { left: '0', top: '0', width: '640px', height: '84px', background: 'linear-gradient(rgba(5,4,8,0.92), rgba(5,4,8,0.55) 60%, transparent)' });
    el('p', 'ds-logo', 'DungeonSlash', { left: '0', width: '640px', textAlign: 'center', top: '12px' });
    el('div', '', '', { left: '0', top: '300px', width: '640px', height: '60px', background: 'linear-gradient(transparent, rgba(5,4,8,0.6) 35%, rgba(5,4,8,0.92))' });
    el('p', '', hook, { left: '0', width: '640px', textAlign: 'center', top: '324px', fontFamily: 'var(--ds-font-heading)', fontSize: '24px', lineHeight: '24px', color: 'var(--ds-bone-bright)', textShadow: `${outline}, 1px 2px 0 var(--ds-blood-800), 1px 3px 0 ${ink}` });
  }
  document.head.appendChild(style);
  ui.appendChild(layer);
}

const setParts = (page, opacities) =>
  page.evaluate((o) => {
    for (const [part, v] of Object.entries(o)) for (const e of document.querySelectorAll(`[data-part="${part}"]`)) e.style.opacity = String(v);
  }, opacities);

// ---- filming --------------------------------------------------------------------------------------------------------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bootPath = (boot) => `/?fresh=1&seed=7&new=1&origin=${HERO.origin}&name=${HERO.name}${boot ? `&${boot}` : ''}&${PIN}`;

async function v2Page(browser, base, path, { audioSeconds = 0, seed = 1 } = {}) {
  const opened = await openPage(browser, base, path, { audioSeconds, settings: { ...SETTINGS, artSet: 'v2', soundSet: 'v2' }, init: (page) => page.evaluateOnNewDocument(seededRandom, seed) });
  const set = await opened.page.evaluate(() => window.__ds.art().set);
  if (set !== 'v2') throw new Error(`${path}: the art set in use is ${set}, not v2`);
  return opened;
}

/** Step the clock (unfilmed) until the loading screen is gone; the pack decodes on the real clock meanwhile. */
async function settleLoading(page, what) {
  for (let i = 0; i < 1200; i++) {
    if ((await page.evaluate(() => window.__ds.loading())) === null) return i;
    await stepFrames(page, 1, 1000 / FPS);
    await sleep(15);
  }
  throw new Error(`${what}: the loading screen never went away`);
}

/** Wait (real time, the virtual clock still) until every take of the v2 effect bank is decoded. */
async function settleSound(page, what) {
  for (let i = 0; i < 300; i++) {
    const e = await page.evaluate(() => window.__ds.audio().engine ?? null);
    if (e && e.v2Supported === false) throw new Error(`${what}: this Chrome cannot decode the v2 sound (Ogg Opus)`);
    if (e && e.set === 'v2' && e.sfxTakes > 0 && e.decodedSfx >= e.sfxTakes) return e;
    await sleep(100);
  }
  throw new Error(`${what}: the v2 effect bank did not decode`);
}

/** Decode the pack files a fight will draw: every effect sheet, its creatures at every rank, the hero's hands. */
async function preloadFight(page, state) {
  const defs = [...new Set(state.run.room.combat.combatants.filter((c) => c.kind !== 'hero').map((c) => c.defId).filter(Boolean))];
  const prefixes = ['fx/', ...defs.map((d) => `actors/${d}/`), 'viewmodels/longsword/', 'viewmodels/lantern/', 'viewmodels/hand_main/', 'viewmodels/hand_off/'];
  const r = await page.evaluate(async (ps) => {
    for (const p of ps) await window.__ds.loadV2(p);
    const a = window.__ds.art();
    return { decoded: a.decoded, failed: a.failed, problems: a.problems, mb: Math.round(a.resident.bytes / 1048576) };
  }, prefixes);
  if (r.failed.length || r.problems.length) throw new Error(`pack: ${[...r.failed, ...r.problems].slice(0, 4).join('; ')}`);
  return r;
}

/** What the frame drew: effects by pack sheets / by the procedural layer, and how many pack files are decoded. */
const frameArt = (page) =>
  page.evaluate(() => {
    const d = window.__dsBattle?.fxDrawn();
    return { legacy: (d?.legacy ?? 0) + (d?.screenLegacy ?? 0), v2: (d?.v2 ?? 0) + (d?.screenV2 ?? 0) + (d?.carriers ?? 0), decoded: window.__ds.art().decoded };
  });

/**
 * Film one fight: its shots (and the poster) from the first frame the battle is on screen; returns their sound.
 * `audit`: per shot { frames, legacyFx, v2Fx, dropped } (what stood in for the pack, files let go).
 */
async function filmFight(browser, base, { key, wanted, frameDir, stillDir, log, audit }) {
  const spec = V2_FIGHTS[key];
  const fight = await v2Fight(key);
  const last = Math.max(...wanted.map((w) => w.at + (w.frames ?? 1)));
  const { page, sink } = await v2Page(browser, base, bootPath(spec.boot), { audioSeconds: last / FPS + 60, seed: 11 });
  try {
    const shown = await page.evaluate((st) => window.__ds.loadState(st), fight.state);
    if (shown !== 'battle') throw new Error(`${key}: loadState showed "${shown}", not the battle`);
    const waited = await settleLoading(page, key);
    const pre = await preloadFight(page, fight.state);
    await settleSound(page, key);
    log(`  ${key}: fight seed ${fight.fightSeed} (${fight.final.outcome} in ${fight.final.turns} turns), loading ${waited} frames, ${pre.decoded} pack files decoded (${pre.mb} MiB)`);
    await page.addStyleTag({ content: HIDE_HUD });
    const marks = {};
    const plates = {};
    for (let f = 0; f <= last; f++) {
      await stepFrames(page, 1, 1000 / FPS);
      for (const w of wanted) {
        const k = f - w.at;
        if (k < 0 || k >= (w.frames ?? 1)) continue;
        if (w.shot) {
          if (k === 0) {
            marks[w.shot.id] = await page.evaluate(() => window.__vt.audioTime());
            if (w.shot.plate) plates[w.shot.id] = await page.addStyleTag({ content: KEEP_PLATE });
          }
          const art = await frameArt(page);
          const a = (audit[w.shot.id] ??= { frames: 0, legacyFx: 0, v2Fx: 0, dropped: 0, decoded: art.decoded });
          a.frames++;
          a.legacyFx += art.legacy > 0 ? 1 : 0;
          a.v2Fx += art.v2 > 0 ? 1 : 0;
          if (art.decoded < a.decoded) a.dropped++;
          a.decoded = art.decoded;
          await shootShotFrame(page, w.shot, k, frameDir(w.shot.id));
          if (plates[w.shot.id] && k === w.shot.frames - 1) await plates[w.shot.id].evaluate((e) => e.remove());
        } else {
          await page.evaluate(v2Card, 'poster', HOOK, URL_TEXT);
          await shoot(page, join(stillDir, `${w.still}.png`));
          await page.evaluate(() => document.getElementById('__v2card')?.remove());
          log(`  still ${w.still}.png (${key} frame ${f})`);
        }
      }
    }
    await checkPage(page, sink, key);
    const shots = wanted.filter((w) => w.shot);
    return shots.length ? await renderShotAudio(page, shots.map((w) => ({ id: w.shot.id, at: marks[w.shot.id], len: w.shot.frames / FPS }))) : {};
  } finally {
    await page.close();
  }
}

/** Film a room walked into: the hero steps in from the map on the shot's first frame (the room scene's step in). */
async function filmRoom(browser, base, { key, wanted, frameDir, log }) {
  const spec = V2_ROOMS[key];
  const { state, nodeId } = await v2Room(key);
  if (wanted.length !== 1 || wanted[0].at !== 0) throw new Error(`room ${key}: one shot from its first frame`);
  const w = wanted[0];
  const { page, sink } = await v2Page(browser, base, bootPath(spec.boot), { audioSeconds: w.frames / FPS + 60, seed: 13 });
  try {
    const shown = await page.evaluate((st) => window.__ds.loadState(st), state);
    const waited = await settleLoading(page, key);
    await settleSound(page, key);
    await page.addStyleTag({ content: HIDE_HUD });
    const moved = await page.evaluate((id) => {
      const r = window.__ds.game.moveTo(id);
      return { ok: r?.ok ?? true, screen: window.__ds.screen() };
    }, nodeId);
    if (!moved.ok || moved.screen !== 'room') throw new Error(`room ${key}: moveTo ${nodeId} from ${shown} showed ${moved.screen}`);
    log(`  room ${key}: from ${shown} into ${nodeId}, light ${state.run.light}, loading ${waited} frames`);
    let mark = 0;
    for (let k = 0; k < w.frames; k++) {
      await stepFrames(page, 1, 1000 / FPS);
      if (k === 0) mark = await page.evaluate(() => window.__vt.audioTime());
      await shootShotFrame(page, w.shot, k, frameDir(w.shot.id));
    }
    const air = await page.evaluate(() => window.__dsRoom?.ambient() ?? null);
    log(`  room ${key}: ambience ${JSON.stringify(air)}, hands ${await page.evaluate(() => window.__dsRoom?.hands() ?? null)}`);
    await checkPage(page, sink, key);
    return await renderShotAudio(page, [{ id: w.shot.id, at: mark, len: w.shot.frames / FPS }]);
  } finally {
    await page.close();
  }
}

/** Film a card (title, end) or the village: the painted screens, their own stills and loops decoded first. */
async function filmScreen(browser, base, { key, wanted, frameDir, log }) {
  const last = Math.max(...wanted.map((w) => w.at + w.frames));
  const { page, sink } = await v2Page(browser, base, bootPath(''), { seed: 17 });
  try {
    if (key === 'village') {
      const shown = await page.evaluate(() => window.__ds.navigate('village'));
      if (shown !== 'village') throw new Error(`village: navigate showed ${shown}`);
    } else {
      // a state without a hero is a first visit: the title
      const shown = await page.evaluate(() => window.__ds.loadState({ ...window.__ds.state(), hero: null, run: null }));
      if (shown !== 'title') throw new Error(`${key}: loadState showed "${shown}", not the title`);
    }
    // the screen asks for its painting (and the title for its loop) when it draws; they decode on the real clock
    for (let i = 0; i < 4; i++) {
      await stepFrames(page, 1, 1000 / FPS);
      await sleep(900);
    }
    if (key === 'village') await page.addStyleTag({ content: HIDE_HUD });
    else await page.evaluate(v2Card, key, HOOK, URL_TEXT);
    for (let f = 0; f <= last; f++) {
      await stepFrames(page, 1, 1000 / FPS);
      for (const w of wanted) {
        const k = f - w.at;
        if (k < 0 || k >= w.frames) continue;
        // the first frame is the title itself (what a feed shows before it plays); the line under it comes in
        if (key === 'title') await setParts(page, { sub: ramp(k, 10, 12) });
        if (key === 'end') await setParts(page, { hook: ramp(k, 2, 8), url: ramp(k, 14, 8), play: ramp(k, 20, 8) });
        await shootShotFrame(page, w.shot, k, frameDir(w.shot.id));
      }
    }
    await checkPage(page, sink, key);
    log(`  ${key}: filmed`);
  } finally {
    await page.close();
  }
}

// ---- sound ----------------------------------------------------------------------------------------------------------

/** A file of the pack decoded by ffmpeg: interleaved stereo Float32 at 48 kHz. */
function decodeFile(ff, file) {
  const out = execFileSync(ff[0], [...ff.slice(1), '-hide_banner', '-loglevel', 'error', '-i', file, '-f', 'f32le', '-ac', '2', '-ar', '48000', '-'], { maxBuffer: 1 << 30 });
  return { sampleRate: 48000, channels: 2, data: new Float32Array(out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength)) };
}

function loudness(ff, file) {
  const r = spawnSync(ff[0], [...ff.slice(1), '-hide_banner', '-nostats', '-i', file, '-vn', '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = r.stderr.match(/\{\s*"input_i"[^}]+\}/);
  if (!m) throw new Error(`loudness of ${file}: no measurement\n${r.stderr.slice(-400)}`);
  return JSON.parse(m[0]);
}

// ---- outputs --------------------------------------------------------------------------------------------------------

/**
 * The square cut's layers (1080×1080, the 1080×720 picture between two bands), laid out in the game's fonts:
 * `bands` (the bands and their rules, always) and `words` (the logo above, the hook below: until the end card, which
 * says it itself).
 */
async function squareLayers(browser, base, { bands, words }) {
  const { page, sink } = await v2Page(browser, base, '/?fresh=1&loading=0');
  try {
    await page.setViewport({ width: 1080, height: 1080, deviceScaleFactor: 1 });
    await page.evaluate(async (hook) => {
      await Promise.all(['96px "Jacquard 24"', '32px "VT323"'].map((f) => document.fonts.load(f)));
      document.documentElement.style.background = 'transparent';
      document.body.style.background = 'transparent';
      for (const e of document.body.children) e.style.visibility = 'hidden';
      const layer = (id) => {
        const l = document.createElement('div');
        l.id = id;
        Object.assign(l.style, { position: 'fixed', left: '0', top: '0', width: '1080px', height: '1080px', zIndex: '2147483647', visibility: 'hidden' });
        document.body.appendChild(l);
        return l;
      };
      const bands = layer('__bands');
      for (const top of [0, 900]) {
        const b = document.createElement('div');
        Object.assign(b.style, { position: 'absolute', left: '0', top: `${top}px`, width: '1080px', height: '180px', background: '#050408' });
        const rule = document.createElement('div');
        Object.assign(rule.style, { position: 'absolute', left: '0', top: `${top === 0 ? 174 : 900}px`, width: '1080px', height: '6px', background: '#3e080f' });
        bands.append(b, rule);
      }
      const words = layer('__words');
      const ink = '#050408';
      const outline = [[-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [2, 2], [-2, 2], [2, -2]].map(([x, y]) => `${x}px ${y}px 0 ${ink}`).join(', ');
      const text = (t, css) => {
        const p = document.createElement('p');
        p.textContent = t;
        Object.assign(p.style, { position: 'absolute', left: '0', width: '1080px', margin: '0', textAlign: 'center', whiteSpace: 'nowrap', color: '#f5efda' }, css);
        words.appendChild(p);
      };
      text('DungeonSlash', { top: '34px', fontFamily: '"Jacquard 24"', fontSize: '112px', lineHeight: '112px', textShadow: `${outline}, 6px 6px 0 #3e080f, 6px 10px 0 ${ink}` });
      text(hook, { top: '948px', fontFamily: 'VT323', fontSize: '72px', lineHeight: '72px', textShadow: `${outline}, 4px 4px 0 #3e080f` });
    }, HOOK);
    for (const [id, out] of [['__bands', bands], ['__words', words]]) {
      await page.evaluate((show) => ['__bands', '__words'].forEach((l) => (document.getElementById(l).style.visibility = l === show ? 'visible' : 'hidden')), id);
      await stepFrames(page, 2, 1000 / FPS);
      await page.evaluate(() => window.__vt.presented());
      await page.screenshot({ path: out, omitBackground: true, captureBeyondViewport: false });
    }
    await checkPage(page, sink, 'square layers');
  } finally {
    await page.close();
  }
}

// ---- main -----------------------------------------------------------------------------------------------------------

export async function runV2Cut(values) {
  const log = (...a) => console.log(...a);
  const root = process.cwd();
  const outDir = resolve(values.out === 'docs/media' ? 'artifacts/trailer-v2' : values.out);
  const work = resolve(values.work ?? join(outDir, 'work'));
  const frameDir = (id) => join(work, 'frames', id);
  const audioFile = (id) => join(work, 'audio', `${id}.f32`);
  const { shots, runs, totalFrames } = plan();
  const duration = totalFrames / FPS;
  const onlyShots = values.shots ? new Set(values.shots.split(',').map((s) => s.trim())) : null;
  if (onlyShots) for (const id of onlyShots) if (!shots.some((s) => s.id === id)) throw new Error(`--shots: no shot "${id}" in the v2 cut`);
  const doFilm = values.only !== 'mux';
  const film = (s) => doFilm && (!onlyShots || onlyShots.has(s.id));
  const doPoster = doFilm && !onlyShots;
  const sec = (f) => (f / FPS).toFixed(2);
  const kb = (p) => `${(statSync(p).size / 1024).toFixed(0)} KB`;

  mkdirSync(outDir, { recursive: true });
  mkdirSync(join(work, 'audio'), { recursive: true });
  log(`v2 cut: ${shots.length} shots, ${totalFrames} frames, ${duration.toFixed(2)} s at ${FPS} fps, filmed ${VIEW.width}×${VIEW.height}, out ${OUT.width}×${OUT.height}`);
  for (const s of shots) log(`  ${s.id.padEnd(8)} ${sec(s.start).padStart(6)} s  ${String(s.frames).padStart(3)} frames  ${SEGMENTS[s.seg].track} ×${s.beats}  ${s.fight ? `fight ${s.fight} from ${s.at}` : s.room ? `room ${s.room}` : s.scene ? `scene ${s.scene}` : `card ${s.card}`}`);
  if (duration > 30) throw new Error(`the cut runs ${duration.toFixed(2)} s, over 30 s`);

  // what each source films
  const jobs = new Map();
  const want = (key, w) => (jobs.get(key) ?? jobs.set(key, []).get(key)).push(w);
  for (const s of shots) {
    if (!film(s)) continue;
    rmSync(frameDir(s.id), { recursive: true, force: true });
    mkdirSync(frameDir(s.id), { recursive: true });
    want(s.fight ? `fight:${s.fight}` : s.room ? `room:${s.room}` : `screen:${s.card ?? s.scene}`, { shot: s, at: s.at ?? 0, frames: s.frames });
  }
  if (doPoster) want(`fight:${POSTER.fight}`, { still: 'dungeonslash-v2-poster', at: POSTER.at });

  const base = await resolveBase(values.url, root);
  let browser;
  try {
    browser = await launchBrowser(VIEW);
    const audit = {};
    for (const [key, wanted] of jobs) {
      const [kind, id] = key.split(':');
      const t0 = Date.now();
      let clips = {};
      if (kind === 'fight') clips = await filmFight(browser, base, { key: id, wanted, frameDir, stillDir: work, log, audit });
      else if (kind === 'room') clips = await filmRoom(browser, base, { key: id, wanted, frameDir, log });
      else await filmScreen(browser, base, { key: id, wanted, frameDir, log });
      for (const [sid, a] of Object.entries(clips)) writeFileSync(audioFile(sid), Buffer.concat([Buffer.from(Uint32Array.of(a.sampleRate).buffer), Buffer.from(a.data.buffer)]));
      log(`filmed ${key} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    }
    if (Object.keys(audit).length) {
      writeFileSync(join(work, 'audit.json'), JSON.stringify(audit, null, 1));
      for (const [id, a] of Object.entries(audit)) log(`  audit ${id}: ${a.frames} frames, effects by the pack on ${a.v2Fx}, by the procedural layer on ${a.legacyFx}, pack files let go on ${a.dropped}`);
      const bad = Object.entries(audit).filter(([, a]) => a.legacyFx || a.dropped);
      if (bad.length) log(`WARNING: legacy stand-ins in ${bad.map(([id]) => id).join(', ')}`);
    }
    const ff = findFfmpeg();
    if (doPoster) {
      const poster = join(outDir, 'dungeonslash-v2-poster.png');
      ffmpeg(ff, ['-i', join(work, 'dungeonslash-v2-poster.png'), '-vf', `scale=${OUT.width}:${OUT.height}:flags=neighbor`, poster]);
      log(`poster: ${poster} (${kb(poster)})`);
    }
    if (values['no-mux']) return 0;

    // ---- the mix ----
    const clipOf = (s) => {
      const p = audioFile(s.id);
      if (!existsSync(p)) return null;
      const buf = readFileSync(p);
      return { sampleRate: buf.readUInt32LE(0), channels: 2, data: new Float32Array(buf.buffer.slice(buf.byteOffset + 4, buf.byteOffset + buf.length)) };
    };
    const tracks = {};
    for (const seg of Object.values(SEGMENTS)) tracks[seg.track] ??= decodeFile(ff, join(root, 'assets/v2/audio/music', `${seg.track}.ogg`));
    // each run's window of its track (the page gets only what it plays: whole tracks as base64 sink the page)
    const excerpt = (pcm, from, seconds) => {
      const a = Math.round(from * pcm.sampleRate) * 2;
      const z = Math.min(pcm.data.length, a + Math.round(seconds * pcm.sampleRate) * 2);
      return { sampleRate: pcm.sampleRate, channels: 2, data: pcm.data.slice(a, z) };
    };
    const music = runs.map((r, i) => {
      const seg = SEGMENTS[r.seg];
      const next = runs[i + 1];
      const until = (next ? next.start : totalFrames) / FPS;
      return {
        pcm: excerpt(tracks[seg.track], seg.from, until - r.start / FPS + 1),
        from: 0,
        at: r.start / FPS,
        levels: shots.filter((s) => s.start >= r.start && (!next || s.start < next.start)).map((s) => ({ at: s.start / FPS, gain: s.music ?? (s.fight ? MUSIC.fight : s.room ? MUSIC.room : MUSIC.card) })),
        ...(next ? { stop: { at: next.start / FPS - 0.03, tau: 0.012 } } : {}),
      };
    });
    const clips = shots
      .filter((s) => s.fight || s.room)
      .map((s) => ({ s, c: clipOf(s) }))
      .filter(({ c }) => c)
      .map(({ s, c }) => ({ at: s.start / FPS, len: s.frames / FPS, gain: s.sfx ?? (s.fight ? SFX.fight : SFX.room), ...c }));
    const mixed = join(work, 'mix.wav');
    await mixAudio(browser, base, { duration, music, clips, sfx: [], fadeOut: 0.6, wav: mixed, log });
    // stems, as mixed (no normalisation): is the score on top?
    const stems = {};
    for (const [name, m, c] of [['music', music, []], ['sfx', [], clips]]) {
      const p = join(work, `stem-${name}.wav`);
      await mixAudio(browser, base, { duration, music: m, clips: c, sfx: [], fadeOut: 0.6, normalize: false, wav: p });
      stems[name] = loudness(ff, p);
    }
    log(`  stems: score ${stems.music.input_i} LUFS, game sound ${stems.sfx.input_i} LUFS`);

    // ---- encode ----
    const seq = sequence(shots, frameDir, join(work, 'seq'));
    // aimed a little high: the limiter after it (for the AAC round trip's overshoot) takes ~0.3 LU back
    const norm = 'loudnorm=I=-13.7:TP=-1.5:LRA=11';
    const n = loudness(ff, mixed);
    const af = `${norm}:measured_I=${n.input_i}:measured_TP=${n.input_tp}:measured_LRA=${n.input_lra}:measured_thresh=${n.input_thresh}:offset=${n.target_offset}:linear=true,aresample=192000,alimiter=limit=0.75:level=0:latency=1,aresample=48000`;
    const vid = ['-c:v', 'libx264', '-preset', 'slow', '-tune', 'animation', '-crf', '16', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-level:v', '4.2', '-x264-params', 'keyint=60:min-keyint=30', '-r', String(FPS)];
    const aud = ['-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'];
    const mp4 = join(outDir, 'dungeonslash-v2-30s.mp4');
    ffmpeg(ff, ['-framerate', String(FPS), '-i', join(seq, '%05d.png'), '-i', mixed, '-vf', `scale=${OUT.width}:${OUT.height}:flags=neighbor`, ...vid, '-af', af, ...aud, '-t', duration.toFixed(6), '-movflags', '+faststart', mp4]);
    const m = loudness(ff, mp4);
    log(`trailer: ${mp4} (${kb(mp4)}), decoded AAC ${m.input_i} LUFS, true peak ${m.input_tp} dBTP, LRA ${m.input_lra}`);
    if (+m.input_tp > -1 || Math.abs(+m.input_i + 14) > 0.7) throw new Error(`the master is off target: ${m.input_i} LUFS, ${m.input_tp} dBTP`);

    // the square: the filmed frame (2×) with 50 game pixels off each side, between two bands; the master's sound
    const bands = join(work, 'square-bands.png');
    const words = join(work, 'square-words.png');
    await squareLayers(browser, base, { bands, words });
    const endAt = (shots.find((s) => s.card === 'end')?.start ?? totalFrames) / FPS;
    const square = join(outDir, 'dungeonslash-v2-30s-square.mp4');
    ffmpeg(ff, ['-framerate', String(FPS), '-i', join(seq, '%05d.png'), '-loop', '1', '-i', bands, '-loop', '1', '-i', words, '-i', mp4, '-filter_complex', `[0:v]crop=1080:720:100:0,pad=1080:1080:0:180:color=0x050408[v];[v][1:v]overlay=0:0:shortest=1[b];[b][2:v]overlay=0:0:shortest=1:enable='lt(t,${endAt.toFixed(3)})'[o]`, '-map', '[o]', '-map', '3:a', ...vid, '-c:a', 'copy', '-t', duration.toFixed(6), '-movflags', '+faststart', square]);
    log(`square: ${square} (${kb(square)})`);

    // a frame every 2 s
    const contact = join(outDir, 'dungeonslash-v2-contact.png');
    const every = Array.from({ length: Math.ceil(duration / 2) }, (_, i) => i * 2 * FPS).filter((f) => f < totalFrames);
    const pick = `select='${every.map((f) => `eq(n,${f})`).join('+')}'`;
    const tile = `scale=384:216:flags=area,tile=5x${Math.ceil(every.length / 5)}:padding=4:color=0x050408`;
    try {
      // each frame stamped with its second (drawtext: needs a font ffmpeg can find)
      ffmpeg(ff, ['-i', mp4, '-vf', `${pick},drawtext=text='%{eif\\:t\\:d} s':fontcolor=white:fontsize=72:box=1:boxcolor=black@0.6:boxborderw=10:x=24:y=24,${tile}`, '-frames:v', '1', '-update', '1', contact]);
    } catch {
      ffmpeg(ff, ['-i', mp4, '-vf', `${pick},${tile}`, '-frames:v', '1', '-update', '1', contact]);
    }
    log(`contact sheet: ${contact} (${every.length} frames: ${every.map((f) => `${sec(f)} s`).join(', ')})`);

    writeFileSync(
      join(outDir, 'dungeonslash-v2-shotlist.txt'),
      [
        `DungeonSlash — painted art (assets v2) trailer: ${duration.toFixed(2)} s, ${totalFrames} frames at ${FPS} fps, ${OUT.width}×${OUT.height} (the 640×360 frame ×3, nearest-neighbour)`,
        `Score: ${runs.map((r) => `${SEGMENTS[r.seg].track}.ogg from ${SEGMENTS[r.seg].from} s at ${sec(r.start)} s`).join('; ')}`,
        `Loudness (decoded AAC): ${m.input_i} LUFS integrated, ${m.input_tp} dBTP true peak; stems as mixed: score ${stems.music.input_i} LUFS, game sound ${stems.sfx.input_i} LUFS`,
        '',
        ...shots.map((s) => `${sec(s.start).padStart(6)}–${sec(s.start + s.frames).padEnd(6)} ${s.id.padEnd(8)} ${s.label}${s.fight ? ` (fight ${s.fight}, frames ${s.at}–${s.at + s.frames - 1})` : ''}`),
        '',
      ].join('\n'),
    );
    return 0;
  } finally {
    await browser?.close();
    await base?.close();
  }
}
