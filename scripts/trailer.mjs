#!/usr/bin/env node
// The trailer (docs/media/trailer.mp4) and the README screenshots (docs/media/*.png), filmed from the built game.
//
// Deterministic and reproducible: the fights are made in node by the real sim with fixed seeds (the battle
// fixtures of the e2e scenarios), handed to the game with `__ds.loadState`, and filmed frame by frame on a virtual
// clock (scripts/lib/capture.mjs): every frame is the game stepped exactly 1/30 s. The game's own sound is filmed
// with it (its AudioContext is an offline one on the same clock); the score is the game's boss track
// (`renderTrack`), cut on its beats. ffmpeg muxes H.264 (yuv420p, high, faststart) + AAC.
//
//   pnpm build && pnpm trailer                      # trailer.mp4, trailer-poster.png, trailer.gif, README stills
//   pnpm trailer --shots decap,boss --no-mux        # re-film some shots only (frames in artifacts/trailer)
//   pnpm trailer --only stills                      # README screenshots only
//
// Env: CHROME_PATH (Chrome), FFMPEG (ffmpeg binary; else `ffmpeg` on PATH, else `nix shell nixpkgs#ffmpeg`).
import { copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { parseCli } from './lib/args.mjs';
import { launchBrowser, waitForReady, watchPage } from './lib/browser.mjs';
import { installVirtualTime, renderAudio, shoot, startVirtualTime, stepFrames, waitAudioReady } from './lib/capture.mjs';
import { resolveBase } from './lib/server.mjs';
import { createSimLoader } from './lib/sim-loader.mjs';
import { buildFight } from './scenarios/battle-lib/fixture.mjs';

const { values } = parseCli(
  {
    url: { type: 'string', description: 'base URL of a running server (default: vite preview of dist/)' },
    out: { type: 'string', default: 'docs/media', description: 'where the trailer, poster, GIF and stills go' },
    work: { type: 'string', default: 'artifacts/trailer', description: 'frames and intermediate audio' },
    only: { type: 'string', description: '"video" or "stills"' },
    shots: { type: 'string', description: 'comma-separated shot ids to (re)film (no stills); the others reuse their frames and sound' },
    'no-mux': { type: 'boolean', description: 'film only, do not mix or encode' },
    'no-gif': { type: 'boolean', description: 'skip the README GIF preview' },
    copy: { type: 'string', description: 'also copy the trailer here' },
  },
  process.argv.slice(2),
  'Usage: trailer.mjs [--shots id,…] [--only video|stills] [--no-mux]',
);

// ---- the score and the cut ---------------------------------------------------------------------------------------

const FPS = 30;
/** The boss track (src/audio/combat.ts `boss`): 114 bpm, 4/4. The trailer starts on the second beat of bar 23, which
 * closes "Kneel" with a drum fill; bar 24 opens "Dies sanguinis" on a bell — the first fight lands there. */
const MUSIC = { track: 'boss', bpm: 114, fromBeat: 23 * 4 + 1, gain: 0.8 };
const BEAT = 60 / MUSIC.bpm;
const beatFrame = (b) => Math.round(b * BEAT * FPS);

/** Settings of every filmed page: full gore, shake on, 1× speed, the score muted (the trailer has its own). */
const SETTINGS = { version: 1, volume: { master: 0.9, music: 0, sfx: 1 }, gore: 'full', screenShake: 1, combatSpeed: 1 };

const dismemberBy = (turns) => (events) => {
  let t = 0;
  for (const e of events) {
    if (e.type === 'turnStart') t++;
    if (e.type === 'dismember' && e.target !== 'hero' && t <= turns) return true;
  }
  return false;
};

/**
 * Fights, made by the real sim (scripts/scenarios/battle-lib/fixture.mjs `buildFight`); `boot` is the URL the page
 * starts from (it warms that dungeon's art). Frame numbers below count fixed 1/30 s steps after `loadState`.
 */
const FIGHTS = {
  ossuary: {
    boot: 'dungeon=ossuary',
    fight: { seed: 3, origin: 'templar', enemies: ['skeleton_soldier', 'ghoul', 'skeleton_archer', 'bone_rat_swarm'], context: { dungeon: 'ossuary' }, pick: (ev) => ev.some((e) => e.type === 'dismember' && e.kind === 'decapitate' && e.target !== 'hero') },
  },
  ember: {
    boot: 'dungeon=ossuary',
    fight: { seed: 6, origin: 'occultist', enemies: ['skeleton_soldier', 'ghoul', 'crypt_acolyte', 'skeleton_archer'], context: { dungeon: 'ossuary', light: 80 } },
  },
  cathedral: {
    boot: 'dungeon=crimson_cathedral',
    fight: { seed: 5, origin: 'hunter', enemies: ['blood_cultist', 'flagellant_zealot', 'crimson_priest'], context: { dungeon: 'crimson_cathedral', light: 96 }, pick: dismemberBy(4) },
  },
  elite: {
    boot: 'dungeon=ossuary',
    fight: { seed: 5, origin: 'gravedigger', enemies: ['grave_knight', 'crypt_acolyte'], context: { dungeon: 'ossuary', light: 90, roomType: 'elite' }, pick: dismemberBy(4) },
  },
  boss: {
    boot: 'dungeon=ossuary',
    fight: { seed: 3, origin: 'templar', enemies: ['bone_warden'], context: { dungeon: 'ossuary', roomType: 'boss', light: 85 } },
  },
  dark: {
    boot: 'dungeon=ossuary',
    fight: {
      seed: 4,
      origin: 'hunter',
      enemies: ['ghoul', 'skeleton_soldier', 'skeleton_archer'],
      context: { dungeon: 'ossuary', light: 12 },
      edit: ({ hero }) => {
        hero.mind.stress = 150;
        hero.mind.affliction = 'paranoid';
      },
    },
  },
};

/**
 * The cut, in beats of the score. Fight shots start on fight frame `at`; `dipIn` / `dipOut` dip that many frames
 * to black; `sfx` are extra cues of the game's own bank at seconds into the shot.
 */
const CUT = [
  { id: 'title', beats: 3, card: 'title', music: 0.85, sfx: [{ id: 'torch_ignite', at: 0.25, gain: 0.7 }] },
  { id: 'decap', beats: 2, fight: 'ossuary', at: 765 },
  { id: 'ember', beats: 2, fight: 'ember', at: 43 },
  { id: 'cleaver', beats: 2, fight: 'cathedral', at: 203 },
  { id: 'shovel', beats: 2, fight: 'elite', at: 186, dipOut: 3 },
  { id: 'boss', beats: 4, fight: 'boss', at: 650, dipIn: 2 },
  { id: 'dark', beats: 2, fight: 'dark', at: 524 },
  { id: 'doll', beats: 2, card: 'equipment', music: 0.7, sfx: [{ id: 'item_equip', at: 0.02, gain: 0.9 }] },
  { id: 'end', beats: 4, card: 'end', tail: 0.75, fadeOut: 14, music: 0.85, sfx: [{ id: 'death_bell', at: 0, gain: 0.55 }] },
];
/** Level of the score under a fight shot (the fight's own sound carries it) and of the fight's sound. */
const FIGHT_MUSIC = 0.5;
const FIGHT_SFX = 1.35;

/** README screenshots: a fight frame, a card or a /fp-catalog.html asset (at `scale`), saved as docs/media/<name>.png. */
const STILLS = [
  { name: 'bestiary', catalog: 'actors/bestiary_rank4', scale: 2 },
  { name: 'shot-ossuary-decapitation', fight: 'ossuary', at: 777 },
  { name: 'shot-ember-volley', fight: 'ember', at: 52 },
  { name: 'shot-cathedral-cleaver', fight: 'cathedral', at: 218 },
  { name: 'shot-bone-warden', fight: 'boss', at: 732 },
  { name: 'shot-deaths-door', fight: 'dark', at: 536 },
  { name: 'shot-equipment', card: 'equipment', at: 0 },
  { name: 'shot-title', card: 'title-screen', at: 0 },
  { name: 'trailer-poster', fight: 'boss', at: 761, overlay: 'poster' },
];

// ---- plan ---------------------------------------------------------------------------------------------------------

const root = process.cwd();
const outDir = resolve(values.out);
const workDir = resolve(values.work);
const doVideo = values.only !== 'stills';
// `--shots` re-films those shots only (no stills) unless `--only stills` asks for the stills
const doStills = values.only === 'stills' || (!values.only && !values.shots);
const onlyShots = values.shots ? new Set(values.shots.split(',').map((s) => s.trim())) : null;

let beat = 0;
const shots = CUT.map((s) => {
  const start = beatFrame(beat);
  beat += s.beats;
  const frames = beatFrame(beat) - start + Math.round((s.tail ?? 0) * FPS);
  return { ...s, start, frames };
});
const totalFrames = shots.reduce((n, s) => n + s.frames, 0);
const durationS = totalFrames / FPS;
const film = (s) => doVideo && (!onlyShots || onlyShots.has(s.id));

const log = (...a) => console.log(...a);
const frameDir = (id) => join(workDir, 'frames', id);
const pad = (n, w = 4) => String(n).padStart(w, '0');

// ---- the game in a page -------------------------------------------------------------------------------------------

async function openPage(browser, base, path, { audioSeconds = 0 } = {}) {
  const page = await browser.newPage();
  const sink = watchPage(page, { ignore: [/AudioContext/] });
  await page.evaluateOnNewDocument((s) => {
    localStorage.setItem('ds.settings', JSON.stringify({ app: 'dungeonslash', version: 1, savedAt: 0, data: s }));
  }, SETTINGS);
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

const setDip = (page, opacity) => page.evaluate((o) => (document.getElementById('__dip').style.opacity = String(o)), opacity);

/** Black-dip opacity for frame k of a shot. */
function dipOf(shot, k) {
  const n = shot.frames;
  let o = 0;
  if (shot.dipIn && k < shot.dipIn) o = Math.max(o, 1 - (k + 1) / (shot.dipIn + 1));
  if (shot.dipOut && k >= n - shot.dipOut) o = Math.max(o, (k - (n - shot.dipOut) + 1) / (shot.dipOut + 1));
  if (shot.fadeIn && k < shot.fadeIn) o = Math.max(o, 1 - k / shot.fadeIn);
  if (shot.fadeOut && k >= n - shot.fadeOut) o = Math.max(o, (k - (n - shot.fadeOut) + 1) / shot.fadeOut);
  return o;
}

async function checkPage(page, sink, what) {
  const errors = [...sink.errors, ...(await page.evaluate(() => [...(window.__ds?.errors ?? []).map(String), ...(window.__vt?.errors ?? [])]))];
  if (errors.length) throw new Error(`${what}: page errors:\n  ${errors.slice(0, 6).join('\n  ')}`);
}

/**
 * Film one fight: step it from `loadState`, screenshot the frames of its shots (and stills), render its sound.
 * Returns the filmed sound by shot id: { [shotId]: { sampleRate, channels, data } }.
 */
async function filmFight(browser, base, key, fight, wanted) {
  const spec = FIGHTS[key];
  const { seed, origin } = spec.fight;
  const last = Math.max(...wanted.map((w) => w.at + (w.frames ?? 1)));
  const audioSeconds = wanted.some((w) => w.shot) ? last / FPS + 8 : 0;
  const { page, sink } = await openPage(browser, base, `/?fresh=1&seed=${seed}&new=1&origin=${origin}&${spec.boot}`, { audioSeconds });
  try {
    const shown = await page.evaluate((st) => window.__ds.loadState(st), fight.state);
    if (shown !== 'battle') throw new Error(`${key}: loadState showed "${shown}", not the battle`);
    const marks = {};
    for (let f = 0; f <= last; f++) {
      await stepFrames(page, 1, 1000 / FPS);
      for (const w of wanted) {
        const k = f - w.at;
        if (k < 0 || k >= (w.frames ?? 1)) continue;
        if (w.shot && k === 0) marks[w.shot.id] = await page.evaluate(() => window.__vt.audioTime());
        if (w.shot) {
          await setDip(page, dipOf(w.shot, k));
          await shoot(page, join(frameDir(w.shot.id), `${pad(k)}.png`));
          await setDip(page, 0);
        } else {
          if (w.overlay) await page.evaluate(cardOverlay, w.overlay);
          await shoot(page, join(outDir, `${w.still}.png`));
          if (w.overlay) await clearOverlay(page);
          log(`  still ${w.still}.png (${key} frame ${f})`);
        }
      }
    }
    await checkPage(page, sink, key);
    const audio = {};
    const shotsHere = wanted.filter((w) => w.shot);
    if (shotsHere.length && audioSeconds > 0) {
      const tail = 0.45;
      const wins = shotsHere.map((w) => [marks[w.shot.id], marks[w.shot.id] + w.shot.frames / FPS + tail]);
      const rendered = await renderAudio(page, wins);
      shotsHere.forEach((w, i) => (audio[w.shot.id] = rendered[i]));
    }
    return audio;
  } finally {
    await page.close();
  }
}

// ---- the cards: title, equipment, end --------------------------------------------------------------------------

/** The overlay of a card, laid out in the stage's 640×360 UI space (scaled with it, in the game's pixel fonts). */
function cardOverlay(kind) {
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

const clearOverlay = (page) =>
  page.evaluate(() => {
    document.getElementById('__card')?.remove();
    document.getElementById('__card-style')?.remove();
  });

const setParts = (page, opacities) =>
  page.evaluate((o) => {
    for (const [part, v] of Object.entries(o)) for (const el of document.querySelectorAll(`[data-part="${part}"]`)) el.style.opacity = String(v);
  }, opacities);

const ramp = (k, from, len) => Math.max(0, Math.min(1, (k - from) / len));

/** The hero of the Equipment shot: a templar in relics (named uniques of src/data/items/uniques.ts). */
async function showcaseState() {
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

async function filmCard(browser, base, kind, wanted) {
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
    await stepFrames(page, 2, 1000 / FPS);
    if (kind === 'title' || kind === 'end') await page.evaluate(cardOverlay, kind);
    for (let f = 0; f <= last; f++) {
      await stepFrames(page, 1, 1000 / FPS);
      for (const w of wanted) {
        const k = f - (w.at ?? 0);
        if (k < 0 || k >= (w.frames ?? 1)) continue;
        // the first frame is the title itself (what a feed shows before it plays); the line under it comes in
        if (kind === 'title' && w.shot) await setParts(page, { sub: ramp(k, 6, 10) });
        if (kind === 'end' && w.shot) await setParts(page, { url: ramp(k, 8, 6), play: ramp(k, 14, 6) });
        if (w.shot) {
          await setDip(page, dipOf(w.shot, k));
          await shoot(page, join(frameDir(w.shot.id), `${pad(k)}.png`));
          await setDip(page, 0);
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
async function shootCatalog(browser, base, group, wanted) {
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

/** Mix the score, the filmed sound of each shot and the extra cues offline in the jukebox page (Web Audio). */
async function mixAudio(browser, base, clipAudio) {
  const page = await browser.newPage();
  const sink = watchPage(page);
  try {
    await page.goto(base.url + '/jukebox.html', { waitUntil: 'networkidle0' });
    await waitForReady(page, '__jukebox', 30000);
    const startOf = (s) => s.start / FPS;
    const clips = shots
      .filter((s) => clipAudio[s.id])
      .map((s) => ({ at: startOf(s), len: s.frames / FPS, gain: s.sfxGain ?? FIGHT_SFX, sampleRate: clipAudio[s.id].sampleRate, b64: Buffer.from(clipAudio[s.id].data.buffer, clipAudio[s.id].data.byteOffset, clipAudio[s.id].data.byteLength).toString('base64') }));
    const sfx = shots.flatMap((s) => (s.sfx ?? []).map((x) => ({ ...x, at: startOf(s) + x.at })));
    const levels = shots.map((s) => ({ at: startOf(s), gain: s.music ?? (s.fight ? FIGHT_MUSIC : MUSIC.gain) }));
    const spec = { duration: durationS, music: { ...MUSIC, from: MUSIC.fromBeat * BEAT }, levels, clips, sfx, fadeOut: 0.9 };
    const out = await page.evaluate(async (spec) => {
      const SR = 48000;
      const len = Math.ceil(spec.duration * SR);
      const music = await window.__jukebox.renderTrack(spec.music.track, spec.music.from + spec.duration + 1, 1);
      const ctx = new OfflineAudioContext(2, len, SR);
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -9;
      comp.knee.value = 6;
      comp.ratio.value = 5;
      comp.attack.value = 0.004;
      comp.release.value = 0.2;
      comp.connect(ctx.destination);
      const end = spec.duration;
      // the score, faded out under the last of the end card
      const m = ctx.createBufferSource();
      m.buffer = music;
      const mg = ctx.createGain();
      mg.gain.setValueAtTime(spec.levels[0].gain, 0);
      for (const l of spec.levels.slice(1)) mg.gain.setTargetAtTime(l.gain, l.at, 0.04);
      mg.gain.setTargetAtTime(0, end - spec.fadeOut, spec.fadeOut / 4);
      m.connect(mg).connect(comp);
      m.start(0, spec.music.from);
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
      const k = peak > 0 ? 0.89 / peak : 1; // -1 dBFS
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
    const wav = join(workDir, 'mix.wav');
    writeFileSync(wav, Buffer.concat([wavHeader(pcm.length, out.sampleRate), pcm]));
    log(`  mix: ${durationS.toFixed(2)} s, ${clips.length} filmed shots, peak before normalising ${out.peak.toFixed(2)}`);
    return wav;
  } finally {
    await page.close();
  }
}

function wavHeader(bytes, sampleRate, channels = 2) {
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

function findFfmpeg() {
  const tries = [];
  if (process.env.FFMPEG) tries.push([process.env.FFMPEG]);
  tries.push(['ffmpeg'], ['nix', 'shell', 'nixpkgs#ffmpeg', '-c', 'ffmpeg']);
  for (const cmd of tries) {
    const r = spawnSync(cmd[0], [...cmd.slice(1), '-hide_banner', '-version'], { encoding: 'utf8' });
    if (r.status === 0) return cmd;
  }
  throw new Error('ffmpeg not found: set FFMPEG, put ffmpeg on PATH, or install nix');
}

function ffmpeg(cmd, args) {
  execFileSync(cmd[0], [...cmd.slice(1), '-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
}

/** The frames of every shot, in cut order, as one numbered sequence (hard links, no copies). */
function sequence() {
  const dir = join(workDir, 'seq');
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

// ---- main ---------------------------------------------------------------------------------------------------------

const kb = (p) => `${(statSync(p).size / 1024).toFixed(0)} KB`;

let base;
let browser;
try {
  mkdirSync(outDir, { recursive: true });
  mkdirSync(workDir, { recursive: true });
  log(`cut: ${shots.length} shots, ${totalFrames} frames, ${durationS.toFixed(2)} s at ${FPS} fps (${MUSIC.track} ${MUSIC.bpm} bpm from beat ${MUSIC.fromBeat})`);
  for (const s of shots) log(`  ${s.id.padEnd(8)} ${(s.start / FPS).toFixed(2).padStart(5)} s  ${String(s.frames).padStart(3)} frames  ${s.fight ? `${s.fight} from frame ${s.at}` : `card ${s.card}`}`);

  // what each source must give: frames of shots being filmed, stills
  const jobs = new Map();
  const want = (key, w) => (jobs.get(key) ?? jobs.set(key, []).get(key)).push(w);
  for (const s of shots) {
    if (!film(s)) continue;
    rmSync(frameDir(s.id), { recursive: true, force: true });
    mkdirSync(frameDir(s.id), { recursive: true });
    want(s.fight ? `fight:${s.fight}` : `card:${s.card}`, { shot: s, at: s.at ?? 0, frames: s.frames });
  }
  if (doStills) for (const st of STILLS) want(st.fight ? `fight:${st.fight}` : st.catalog ? `catalog:${st.catalog.split('/')[0]}` : `card:${st.card}`, { still: st.name, at: st.at, overlay: st.overlay, asset: st.catalog, scale: st.scale });

  base = await resolveBase(values.url, root);
  browser = await launchBrowser({ width: 1280, height: 720 });
  const clipAudio = {};
  for (const [key, wanted] of jobs) {
    const [kind, id] = key.split(':');
    const t0 = Date.now();
    if (kind === 'fight') {
      const spec = FIGHTS[id];
      const fight = await buildFight({ ...spec.fight, name: 'Aldric' });
      const audio = await filmFight(browser, base, id, fight, wanted);
      Object.assign(clipAudio, audio);
      log(`filmed ${id} (fight seed ${fight.fightSeed}, ${fight.final.outcome} in ${fight.final.turns} turns) in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    } else if (kind === 'catalog') {
      await shootCatalog(browser, base, id, wanted);
    } else {
      await filmCard(browser, base, id, wanted);
      log(`filmed card ${id} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    }
  }

  if (doVideo && !values['no-mux']) {
    // the filmed sound of shots not re-filmed this time is kept from the last full run
    const audioDir = join(workDir, 'audio');
    mkdirSync(audioDir, { recursive: true });
    for (const [id, a] of Object.entries(clipAudio)) writeFileSync(join(audioDir, `${id}.f32`), Buffer.concat([Buffer.from(Uint32Array.of(a.sampleRate).buffer), Buffer.from(a.data.buffer)]));
    for (const s of shots) {
      if (!s.fight || clipAudio[s.id]) continue;
      const p = join(audioDir, `${s.id}.f32`);
      if (!existsSync(p)) continue;
      const buf = readFileSync(p);
      clipAudio[s.id] = { sampleRate: buf.readUInt32LE(0), channels: 2, data: new Float32Array(buf.buffer.slice(buf.byteOffset + 4, buf.byteOffset + buf.length)) };
    }
    const wav = await mixAudio(browser, base, clipAudio);
    const ff = findFfmpeg();
    const seq = sequence();
    const mp4 = join(outDir, 'trailer.mp4');
    ffmpeg(ff, [
      '-framerate', String(FPS), '-i', join(seq, '%05d.png'), '-i', wav,
      '-c:v', 'libx264', '-preset', 'slow', '-tune', 'animation', '-crf', '17', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-level:v', '4.0',
      '-x264-params', 'keyint=60:min-keyint=30',
      '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
      '-movflags', '+faststart', '-shortest', mp4,
    ]);
    log(`trailer: ${mp4} (${kb(mp4)})`);
    if (!values['no-gif']) {
      // README preview: native 640×360 (every game pixel once), 15 fps, one palette
      const gif = join(outDir, 'trailer.gif');
      ffmpeg(ff, ['-framerate', String(FPS), '-i', join(seq, '%05d.png'), '-vf', 'fps=12,scale=640:360:flags=neighbor,split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', '-loop', '0', gif]);
      log(`gif: ${gif} (${kb(gif)})`);
    }
    if (values.copy) {
      mkdirSync(resolve(values.copy, '..'), { recursive: true });
      copyFileSync(mp4, resolve(values.copy));
      log(`copied to ${resolve(values.copy)}`);
    }
  }
  if (doStills) for (const st of STILLS) log(`  ${join(outDir, st.name + '.png')} (${kb(join(outDir, st.name + '.png'))})`);
} catch (e) {
  console.error(`trailer: ${e.stack ?? e.message}`);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await base?.close();
}
