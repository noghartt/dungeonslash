// The walkthrough trailer (`pnpm trailer --cut walkthrough` → artifacts/social/walkthrough/): how DungeonSlash plays,
// start to finish, as of 0.5.0, in about 75 s. A cold open (a head comes off, the Tidebound Abbess), the title and the
// New Hunt window (the name die, the origin, permadeath), Gravenhold (Iron & Ichor mends worn gear, a company is
// hired and its line ordered), the build (the grid pack, the passive tree, a tactics rule written, glossary tooltips
// three deep), the Gravedigger's Gate and its three dungeons, the Drowned Abbey (its flooded map, a shrine, the rule
// firing, the company, drowning), gore and spells across the Ossuary and the Crimson Cathedral, the body and the
// mind, the Abbess at High Tide, the choice after the boss, and an end card.
//
// Built on the full cut's method (scripts/lib/trailer-full.mjs; its Director, captions and cursor are copied here,
// since that file exports only its entry point): the UI is driven for real by the CDP mouse on the virtual clock,
// the game's own sound of every shot is filmed with it, and the score is the game's tracks cut on their beats: the
// boss track under the cold open, the village's courante under Gravenhold, the abbey's drowned organ where the
// abbey is on screen, the boss track again from the gore to the end card. States and the abbey's fights come from
// scripts/lib/trailer-walkthrough-states.mjs (the real sim), the other fights from scripts/lib/trailer-fights.mjs.
//
// Outputs (media is not committed): walkthrough.mp4 (1280×720, the game's exact 2×, H.264 high + AAC, two-pass
// loudnorm to −14 LUFS), walkthrough-1080p.mp4 (×3 nearest then area down to 1920×1080), walkthrough-poster.png,
// walkthrough-chapters.txt, walkthrough-shotlist.txt, contact-sheet.png. Use --only mux to print a reviewed cache.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchBrowser } from './browser.mjs';
import { shoot, stepFrames } from './capture.mjs';
import { resolveBase } from './server.mjs';
import { buildFight } from '../scenarios/battle-lib/fixture.mjs';
import { FIGHTS } from './trailer-fights.mjs';
import { checkPage, ffmpeg, filmCard, filmFight, findFfmpeg, mixAudio, openPage, renderShotAudio, sequence, shootShotFrame } from './trailer-kit.mjs';
import { abbeyAftermath, abbeyFight, abbeyMapState, HERO, homeState, maimedState, PACK_HOLE } from './trailer-walkthrough-states.mjs';

const FPS = 30;

// ---- the score ----------------------------------------------------------------------------------------------------

/**
 * The segments of the cut, each one track of the game from a beat of it (src/audio: `boss` 114 bpm 4/4, bar 24 opens
 * "Dies sanguinis" on a bell and bar 23 closes "Kneel" with a drum fill; `village` 92 bpm 3/4, bar 8 is "Market
 * dance"; `dungeon_abbey` 56 bpm 3/4, bar 16 is "The nave at high water").
 */
const SEGMENTS = {
  h: { track: 'boss', bpm: 114, fromBeat: 24 * 4 },
  v: { track: 'village', bpm: 92, fromBeat: 8 * 3 },
  a: { track: 'dungeon_abbey', bpm: 56, fromBeat: 16 * 3 },
  b: { track: 'boss', bpm: 114, fromBeat: 23 * 4 },
};
/** Level of the score under fights (their own sound carries them) and of the fights' sound. */
const FIGHT_MUSIC = 0.5;
const FIGHT_SFX = 1.35;
/** The game's sound of a UI shot (clicks, the item picked up and dropped) over the score. */
const UI_SFX = 1.6;

// ---- the fights -----------------------------------------------------------------------------------------------------

/**
 * The abbey's fights (the real rooms of a seeded level, `abbeyFight`), besides those of trailer-fights.mjs:
 *  - `company`: the hunter behind two hirelings and a marksman behind her; rule 6 (the one written on screen) fires
 *    the first shot, the marksman's ball ruins a bell arm on turn 10
 *  - `drown`: alone in a flooded room: dragged under on turn 11, drowning, and the shot that leaves a monk in pieces
 *  - `abbess`: the Tidebound Abbess with the company, to her High Tide
 */
const has = (events, f) => events.some(f);
const WALK_FIGHTS = {
  company: { seed: 1, pick: (ev, out) => out === 'won' && has(ev, (e) => e.type === 'dismember' && e.target !== 'hero') },
  drown: { seed: 1, company: false, flooded: true, pick: (ev) => has(ev, (e) => e.type === 'statusApplied' && e.status === 'drowning' && e.target === 'hero') },
  abbess: { type: 'boss', seed: 1, pick: (ev, out) => out === 'won' && has(ev, (e) => e.type === 'phaseChange') },
};
/** The page a walkthrough fight is filmed in starts as the hunter's (the abbey's art is made behind its own loading screen). */
const WALK_SPEC = { boot: 'dungeon=ossuary', fight: { seed: 12, origin: HERO.origin } };

// ---- the cut --------------------------------------------------------------------------------------------------------

/**
 * In beats of its segment's score (`seg`). Sources: `fight` (trailer-fights.mjs) or `walk` (WALK_FIGHTS) from fight
 * frame `at`, `scene` (a UI session of SCENES; its script films the shot), `card` (the end card). `dipIn` / `dipOut`
 * dip that many frames to black; `music` is the level of the score under the shot; `sfx` extra cues of the game's
 * bank at seconds into the shot; `chapter` names the chapter the shot opens (walkthrough-chapters.txt).
 */
const CUT = [
  // the cold open
  { id: 'head', seg: 'h', beats: 2, fight: 'ossuary', at: 776, chapter: 'Cold open', music: 0.6 },
  { id: 'tide', seg: 'h', beats: 2, walk: 'abbess', at: 660, music: 0.6, dipOut: 2 },
  // a new hunt
  { id: 'title', seg: 'v', beats: 3, scene: 'hunt', chapter: 'A new hunt', music: 1, dipIn: 2 },
  { id: 'newhunt', seg: 'v', beats: 8, scene: 'hunt', music: 1 },
  // Gravenhold
  { id: 'hub', seg: 'v', beats: 4, scene: 'gravenhold', chapter: 'Gravenhold: mend, hire', music: 1.05 },
  { id: 'smithy', seg: 'v', beats: 5, scene: 'gravenhold', music: 1.05 },
  { id: 'hire', seg: 'v', beats: 7, scene: 'gravenhold', music: 1 },
  // the build
  { id: 'pack', seg: 'v', beats: 7, scene: 'build', chapter: 'The build: pack, tree, tactics', music: 1 },
  { id: 'tree', seg: 'v', beats: 5, scene: 'build', music: 1 },
  { id: 'tactics', seg: 'v', beats: 6, scene: 'build', music: 1 },
  { id: 'glossary', seg: 'v', beats: 7, scene: 'build', music: 1 },
  // the Gate
  { id: 'gate', seg: 'v', beats: 6, scene: 'gate', chapter: 'The Gate: three dungeons', music: 1, dipOut: 3 },
  // the Drowned Abbey
  { id: 'map', seg: 'a', beats: 3, scene: 'abbey', chapter: 'The Drowned Abbey', music: 1.1, dipIn: 2 },
  { id: 'shrine', seg: 'a', beats: 2, scene: 'abbey', music: 1.1 },
  { id: 'rule', seg: 'a', beats: 2, walk: 'company', at: 46, music: 0.8 },
  { id: 'ally', seg: 'a', beats: 2, walk: 'company', at: 336, music: 0.8 },
  { id: 'drown', seg: 'a', beats: 3, walk: 'drown', at: 482, music: 0.8, dipOut: 3 },
  // flesh and mind
  { id: 'cleaver', seg: 'b', beats: 2, fight: 'cathedral', at: 203, chapter: 'Flesh and mind', dipIn: 2 },
  { id: 'ember', seg: 'b', beats: 2, fight: 'ember', at: 43 },
  { id: 'dark', seg: 'b', beats: 2, fight: 'dark', at: 524 },
  { id: 'body', seg: 'b', beats: 4, scene: 'maimed', music: 0.7, sfx: [{ id: 'dismember', at: 0.02, gain: 0.5 }] },
  { id: 'kick', seg: 'b', beats: 2, fight: 'kick', at: 532 },
  { id: 'bite', seg: 'b', beats: 2, fight: 'bite', at: 760, dipOut: 3 },
  // the boss, and after
  { id: 'abbess', seg: 'b', beats: 8, walk: 'abbess', at: 700, chapter: 'The Tidebound Abbess', dipIn: 2 },
  { id: 'aftermath', seg: 'b', beats: 5, scene: 'aftermath', chapter: 'Extract, or descend', music: 0.75, dipIn: 2 },
  { id: 'end', seg: 'b', beats: 8, card: 'end', chapter: 'Play free in your browser', tail: 1.2, fadeOut: 14, music: 0.85, sfx: [{ id: 'death_bell', at: 0, gain: 0.55 }] },
];

/**
 * Captions: `rows` of words, each part entering at a beat of a shot (`at: [shotId, beat]`), held to the end of shot
 * `to`. `y` (and `x`, `w` for a block narrower than the frame) place the band in the stage's 640×360 pixels; drawn
 * in the game's logo font (Jacquard 24), 48 px of the stage = 96 px of the film (48 px when a phone shows the film
 * 360 px tall), with an ink outline and a blood drop. `label`: the chapter, in small caps on the band's upper edge.
 */
const CAPTIONS = [
  { to: 'tide', y: 262, rows: [[{ text: 'DungeonSlash', at: ['head', -1] }]] },
  { to: 'title', y: 300, rows: [[{ text: 'A gothic autobattle roguelike', at: ['title', 0] }]] },
  { to: 'newhunt', label: 'A new hunt', y: 318, rows: [[{ text: 'Roll a name.', at: ['newhunt', 0] }, { text: 'Pick an origin.', at: ['newhunt', 2.5] }, { text: 'Permadeath?', at: ['newhunt', 4.5], tone: 'blood' }]] },
  { to: 'hub', label: 'Gravenhold', y: 300, rows: [[{ text: 'Gear up in Gravenhold', at: ['hub', 0] }]] },
  { to: 'smithy', label: 'Iron & Ichor', y: 318, rows: [[{ text: 'Gear wears down.', at: ['smithy', 0] }, { text: 'Mend it.', at: ['smithy', 3], tone: 'blood' }]] },
  { to: 'hire', label: 'The company', y: 326, rows: [[{ text: 'Hire a company.', at: ['hire', 0] }, { text: 'Order the line.', at: ['hire', 4.5], tone: 'blood' }]] },
  { to: 'pack', label: 'The pack', y: 326, rows: [[{ text: 'Every slot counts.', at: ['pack', 0] }, { text: 'The pouch is safe.', at: ['pack', 4.5], tone: 'blood' }]] },
  { to: 'tree', label: 'The passive tree', y: 318, rows: [[{ text: '204 nodes. Spend with care.', at: ['tree', 0] }]] },
  { to: 'tactics', label: 'Tactics', y: 300, rows: [[{ text: 'Write your tactics…', at: ['tactics', 0] }]] },
  { to: 'glossary', label: 'Glossary', x: 148, w: 288, y: 322, rows: [[{ text: 'Dig three deep', at: ['glossary', 0] }]] },
  { to: 'gate', label: "The Gravedigger's Gate", y: 268, rows: [[{ text: 'Three dungeons.', at: ['gate', 0] }, { text: 'One is drowned.', at: ['gate', 3], tone: 'frost' }]] },
  { to: 'shrine', label: 'The Drowned Abbey', y: 300, rows: [[{ text: 'Choose your path', at: ['map', 0] }]] },
  { to: 'rule', y: 262, rows: [[{ text: '…then watch them fight', at: ['rule', 0], tone: 'blood' }]] },
  { to: 'ally', y: 262, rows: [[{ text: 'Your company fights beside you', at: ['ally', 0] }]] },
  { to: 'drown', y: 262, rows: [[{ text: 'The tide drags you under', at: ['drown', 0], tone: 'frost' }]] },
  { to: 'dark', y: 262, rows: [[{ text: 'Limbs fall.', at: ['cleaver', 0] }, { text: 'Spells burn.', at: ['ember', 0], tone: 'blood' }, { text: 'Minds break.', at: ['dark', 0], tone: 'stress' }]] },
  { to: 'bite', y: 322, rows: [[{ text: 'Lose your arms?', at: ['body', 0] }, { text: 'Kick. Bite.', at: ['kick', 0], tone: 'blood' }]] },
  { to: 'abbess', y: 262, rows: [[{ text: 'The Tidebound Abbess', at: ['abbess', 0] }, { text: 'rises', at: ['abbess', 4], tone: 'frost' }]] },
  { to: 'aftermath', x: 134, w: 268, y: 196, rows: [[{ text: 'Return with', at: ['aftermath', 0] }], [{ text: 'the loot…', at: ['aftermath', 0] }], [{ text: '…or descend.', at: ['aftermath', 2.5], tone: 'blood' }]] },
];

/** The poster: a clean frame of this shot (frame `k`), under the logo and the pitch. */
const POSTER = { id: 'abbess', k: 56 };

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
    const endF = run.start + Math.round(run.beats * beat * FPS);
    const frames = endF - start + Math.round((s.tail ?? 0) * FPS);
    frame = start + frames;
    return { ...s, start, frames, beatFrames: beat * FPS };
  });
  return { shots, runs, totalFrames: frame };
}

/** Caption parts in global frames: [{ from, to, y, label, rows: [[{ text, tone, from }]] }]. */
function captionTimeline(shots) {
  const byId = Object.fromEntries(shots.map((s) => [s.id, s]));
  return CAPTIONS.map((c) => {
    const rows = c.rows.map((row) => row.map((p) => {
      const s = byId[p.at[0]];
      if (!s) throw new Error(`caption "${p.text}": no shot ${p.at[0]}`);
      return { ...p, from: s.start + Math.round(p.at[1] * s.beatFrames) };
    }));
    const end = byId[c.to];
    if (!end) throw new Error(`caption "${c.rows[0][0].text}": no shot ${c.to}`);
    const from = Math.max(0, Math.min(...rows.flat().map((p) => p.from)));
    return { x: c.x ?? 320, w: c.w ?? 640, y: c.y, label: c.label ?? null, rows, from, to: end.start + end.frames };
  });
}

const stamp = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

// ---- in the page: captions and the cursor ---------------------------------------------------------------------------

/**
 * Draw the caption layer (1280×720 film pixels, 2 per stage pixel).
 * `c`: null or { x, w, y, label, rows: [[{ text, tone, o, dy }]] }.
 */
function drawCaption(c) {
  let layer = document.getElementById('__caption');
  if (!c) return void layer?.remove();
  const key = JSON.stringify(c);
  if (layer && layer.dataset.key === key) return;
  if (!layer) {
    layer = document.createElement('div');
    layer.id = '__caption';
    Object.assign(layer.style, { position: 'fixed', left: '0', top: '0', width: '1280px', height: '720px', zIndex: '2147483645', pointerEvents: 'none', overflow: 'hidden' });
    document.body.appendChild(layer);
  }
  layer.dataset.key = key;
  layer.innerHTML = '';
  const S = 2;
  const px = (k) => `${k * S}px`;
  const size = 36;
  const lineH = 50;
  const n = c.rows.length;
  const h = n * lineH + 22;
  const top = c.y - h / 2;
  // the band: nested flat layers (no CSS gradient: Chrome dithers those per raster tile, differently per run), so
  // its edges fall off in two stage-pixel steps
  const o = Math.max(...c.rows.flat().map((p) => p.o));
  const narrow = c.w < 640;
  [0.3, 0.35, 0.55].forEach((alpha, i) => {
    const dy = i * 3;
    const dx = narrow ? i * 6 : 0;
    const band = document.createElement('div');
    Object.assign(band.style, { position: 'absolute', left: px(c.x - c.w / 2 + dx), width: px(c.w - 2 * dx), top: px(top + dy), height: px(h - 2 * dy), background: `rgba(5,4,8,${(alpha * o).toFixed(3)})` });
    layer.appendChild(band);
  });
  const outline = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]].map(([x, y]) => `${px(x)} ${px(y)} 0 var(--ds-void)`);
  const colours = { bone: 'var(--ds-bone-bright)', blood: 'var(--ds-blood-bright)', stress: 'var(--ds-stress)', frost: 'var(--ds-frost)', gold: 'var(--ds-gold)' };
  c.rows.forEach((row, r) => {
    const line = document.createElement('div');
    Object.assign(line.style, { position: 'absolute', left: px(c.x - c.w / 2), width: px(c.w), top: px(top + 11 + r * lineH), height: px(lineH), textAlign: 'center', whiteSpace: 'nowrap' });
    row.forEach((p, i) => {
      const sp = document.createElement('span');
      sp.textContent = p.text;
      Object.assign(sp.style, {
        display: 'inline-block', fontFamily: 'var(--ds-font-logo)', fontSize: px(size), lineHeight: px(lineH), color: colours[p.tone ?? 'bone'],
        textShadow: [...outline, `${px(2)} ${px(2)} 0 var(--ds-blood-800)`, `${px(2)} ${px(3)} 0 var(--ds-void)`].join(', '),
        opacity: String(p.o), transform: `translateY(${px(p.dy)})`, marginLeft: i ? px(14) : '0',
      });
      line.appendChild(sp);
    });
    layer.appendChild(line);
  });
  if (c.label) {
    // the chapter: a plaque of small caps riding the band's upper edge
    const tag = document.createElement('div');
    tag.textContent = c.label;
    Object.assign(tag.style, {
      position: 'absolute', left: px(c.x), top: px(top - 9), transform: 'translateX(-50%)', padding: `${px(1)} ${px(8)} ${px(2)}`, whiteSpace: 'nowrap',
      fontFamily: 'var(--ds-font-caps)', fontSize: px(12), lineHeight: px(14), letterSpacing: px(1), textTransform: 'uppercase', color: 'var(--ds-gold)',
      background: 'var(--ds-void)', border: `${px(1)} solid var(--ds-blood-700)`, boxShadow: `${px(1)} ${px(1)} 0 var(--ds-void)`, opacity: String(o),
    });
    layer.appendChild(tag);
  }
}

/** Draw the game's own cursor (the skin's `--ds-cursor-*` images) where the mouse is. `p`: null or { x, y, kind }. */
function drawCursor(p) {
  let el = document.getElementById('__cursor');
  if (!p) return void (el && (el.style.display = 'none'));
  if (!el) {
    el = document.createElement('img');
    el.id = '__cursor';
    Object.assign(el.style, { position: 'fixed', zIndex: '2147483646', pointerEvents: 'none', imageRendering: 'pixelated' });
    document.body.appendChild(el);
  }
  const root = getComputedStyle(document.documentElement);
  let css = '';
  if (p.kind && p.kind !== 'auto') css = root.getPropertyValue(`--ds-cursor-${p.kind}`);
  else {
    const under = document.elementFromPoint(p.x, p.y);
    css = under ? getComputedStyle(under).cursor : '';
    if (!/url\(/.test(css)) css = root.getPropertyValue(/pointer/.test(css) ? '--ds-cursor-pointer' : /grab/.test(css) ? '--ds-cursor-grab' : '--ds-cursor-default');
  }
  const m = /url\("?([^")]+)"?\)\s*(\d+)?\s*(\d+)?/.exec(css);
  if (!m) return void (el.style.display = 'none');
  if (el.getAttribute('src') !== m[1]) el.setAttribute('src', m[1]);
  Object.assign(el.style, { display: 'block', left: `${Math.round(p.x) - Number(m[2] ?? 0)}px`, top: `${Math.round(p.y) - Number(m[3] ?? 0)}px` });
}

/** Caption state at global frame g: the parts entered by then (a two-frame drop on entry). */
function captionAt(timeline, g) {
  const c = timeline.find((t) => g >= t.from && g < t.to);
  if (!c) return null;
  const rows = c.rows
    .map((row) => row.filter((p) => g >= p.from).map((p) => {
      const k = g - p.from;
      return { text: p.text, tone: p.tone ?? 'bone', o: k >= 2 ? 1 : (k + 1) / 3, dy: k >= 2 ? 0 : -(2 - k) };
    }))
    .filter((row) => row.length);
  return rows.length ? { x: c.x, w: c.w, y: c.y, label: c.label, rows: c.rows.map((row, i) => rows[i] ?? row.map((p) => ({ text: p.text, tone: p.tone ?? 'bone', o: 0, dy: 0 }))) } : null;
}

// ---- scenes: the UI, driven -----------------------------------------------------------------------------------------

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * A filmed UI session: the page, its mouse, and the shots it films. `frame()` steps the game 1/30 s and, inside a
 * shot being filmed, draws the caption and the cursor and screenshots it.
 */
// Under compositor load the capture kit can exhaust its six samples. Retry on the *same*
// virtual frame (or replay a seeded fight from its mark), never keep a mismatched PNG.
async function stableTake(capture) {
  for (let attempt = 1; ; attempt++) {
    try { return await capture(); } catch (error) {
      if (!error.message.includes('no two captures') || attempt === 3) throw error;
      console.warn(`Retrying unstable capture (take ${attempt + 1})`);
    }
  }
}

class Director {
  constructor(page, { film, frameDir, timeline, stills = [] }) {
    this.page = page;
    this.film = film;
    this.frameDir = frameDir;
    this.timeline = timeline;
    /** Clean stills (no caption, no cursor) of some frames: [{ id, k, path }] (the poster). */
    this.stills = stills;
    this.mouse = { x: 640, y: 360 };
    this.cursorKind = 'auto';
    this.cursorOn = true;
    this.shot = null;
    this.k = 0;
    this.marks = [];
    /** Extra cues of the game's bank for the mix, by shot: [{ id, at (s into the shot), gain }]. */
    this.cues = {};
  }
  /** A cue of the game's bank on this frame of the shot (for gestures the game itself does not voice). */
  cue(id, gain = 1) {
    if (this.shot) (this.cues[this.shot.id] ??= []).push({ id, at: this.k / FPS, gain });
  }
  async frame() {
    await stepFrames(this.page, 1, 1000 / FPS);
    if (!this.shot) return;
    if (this.k >= this.shot.frames) throw new Error(`shot ${this.shot.id}: its script runs past its ${this.shot.frames} frames`);
    if (this.film(this.shot)) {
      await stableTake(() => shootShotFrame(this.page, this.shot, this.k, this.frameDir(this.shot.id), (page, shot, k) => this.decorate(page, shot, k)));
      for (const st of this.stills) {
        if (st.id !== this.shot.id || st.k !== this.k) continue;
        await this.page.evaluate(drawCaption, null);
        await this.page.evaluate(drawCursor, null);
        await shoot(this.page, st.path);
      }
    }
    this.k++;
  }
  async decorate(page, shot, k) {
    await page.evaluate(drawCursor, this.cursorOn ? { ...this.mouse, kind: this.cursorKind } : null);
    await page.evaluate(drawCaption, captionAt(this.timeline, shot.start + k));
  }
  async wait(n) {
    for (let i = 0; i < n; i++) await this.frame();
  }
  /** Frames left in the shot being filmed. */
  get left() {
    return this.shot ? this.shot.frames - this.k : 0;
  }
  /** Wait until `n` frames of the shot are left (a click that must land on the cut). */
  async until(n) {
    if (this.left < n) throw new Error(`shot ${this.shot?.id}: ${this.left} frames left, its script wants ${n}`);
    await this.wait(this.left - n);
  }
  /** Film shot `shot`: run `script`, then hold to its last frame. */
  async take(shot, script) {
    this.shot = shot;
    this.k = 0;
    this.marks.push({ id: shot.id, at: await this.page.evaluate(() => window.__vt.audioTime()), len: shot.frames / FPS });
    await script();
    while (this.k < shot.frames) await this.frame();
    this.shot = null;
    await this.page.evaluate(drawCaption, null);
  }
  /** A point of the page: { x, y }, a test id, { testid, fx, fy } or { sel, fx, fy } (a CSS selector). */
  async point(target) {
    if (typeof target !== 'string' && !target.testid && !target.sel) return target;
    const { testid, sel, fx = 0.5, fy = 0.5 } = typeof target === 'string' ? { testid: target } : target;
    const q = sel ?? `[data-testid="${testid}"]`;
    const b = await this.page.evaluate((s) => {
      const r = document.querySelector(s)?.getBoundingClientRect();
      return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null;
    }, q);
    if (!b) throw new Error(`no ${q} on the page`);
    return { x: b.x + b.w * fx, y: b.y + b.h * fy };
  }
  /** Put the mouse somewhere without filming the way there. */
  async place(target) {
    const p = await this.point(target);
    this.mouse = p;
    await this.page.mouse.move(p.x, p.y);
    await this.landed();
  }
  /**
   * Let an input event land before the clock moves on: Chrome dispatches mouse events on its own (real) frames, so
   * two real frames pass after each one (otherwise a hover or a drop would fall on a different filmed frame per run).
   */
  landed() {
    return this.page.evaluate(() => window.__vt.presented());
  }
  /** Move the mouse to `target` over `n` frames (eased), filming each. */
  async glide(target, n) {
    const to = await this.point(target);
    const from = { ...this.mouse };
    for (let i = 1; i <= n; i++) {
      const t = ease(i / n);
      this.mouse = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
      await this.page.mouse.move(this.mouse.x, this.mouse.y);
      await this.landed();
      await this.frame();
    }
  }
  async down() {
    await this.page.mouse.down();
    await this.landed();
  }
  async up() {
    await this.page.mouse.up();
    await this.landed();
  }
  async click() {
    await this.page.mouse.down();
    await this.page.mouse.up();
    await this.landed();
  }
  /** One notch of the wheel where the mouse is (`dy` > 0 scrolls down: the tree zooms out). */
  async wheel(dy) {
    await this.page.mouse.wheel({ deltaY: dy });
    await this.landed();
  }
  async key(name) {
    await this.page.keyboard.press(name);
    await this.landed();
  }
  /** Set a <select> the way a player's pick does (input + change events), with its focus ring. */
  async select(testid, value) {
    const ok = await this.page.evaluate(
      (t, v) => {
        const el = document.querySelector(`[data-testid="${t}"]`);
        if (!el || ![...el.options].some((o) => o.value === v)) return false;
        el.focus();
        el.value = v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      },
      testid,
      value,
    );
    if (!ok) throw new Error(`select ${testid}: no option ${value}`);
    // a native select is silent; the pick gets the game's click
    this.cue('ui_click', 0.8);
  }
  eval(fn, ...args) {
    return this.page.evaluate(fn, ...args);
  }
  /** Step unfilmed frames until `fn` (in the page) holds. */
  async settle(fn, { max = 600, what = 'condition' } = {}, ...args) {
    for (let i = 0; i < max; i++) {
      if (await this.page.evaluate(fn, ...args)) return i;
      await this.frame();
    }
    throw new Error(`settle: ${what} not reached in ${max} frames`);
  }
  async navigate(screen, params) {
    const shown = await this.page.evaluate((s, p) => window.__ds.navigate(s, p), screen, params);
    if (shown !== screen) throw new Error(`navigate ${screen}: showed ${shown}`);
  }
}



/**
 * The UI sessions. `boot` the URL the page starts from, `state()` the game handed to it (or `enter(page)` for a scene
 * that makes its own), `run(d, shot, state)` the script: `d.take(shot('hub'), async () => …)` films a shot; between
 * takes, frames pass unfilmed. The boot screen is never the one filmed first: a scene entered before the virtual
 * clock starts would carry real time into the film, so `loadState` always moves to another screen.
 */
const SCENES = {
  // the title, the New Hunt window: the die names her, the origin, permadeath
  hunt: {
    boot: '/?fresh=1&seed=7&new=1&origin=templar&name=Aldric',
    // a save without a hero is a first visit: the title, with Continue greyed
    enter: (page) => page.evaluate(() => window.__ds.loadState({ ...window.__ds.state(), hero: null, run: null })),
    async run(d, shot) {
      await d.place({ x: 700, y: 520 });
      await d.wait(24);
      await d.take(shot('title'), async () => {
        await d.wait(22);
        await d.glide({ testid: 'title-new-game', fx: 0.6, fy: 0.5 }, 26);
        await d.until(1);
        await d.click();
      });
      await d.take(shot('newhunt'), async () => {
        // the die is cosmetic and unseeded (Math.random): for the film it lands on Sigrun, then on the hunter's name
        const roll = async (name) => {
          await d.eval((v) => { window.__realRandom = Math.random; Math.random = () => v; }, name === 'Sigrun' ? 0.76 : 0.89);
          await d.click();
          await d.eval(() => { Math.random = window.__realRandom; });
        };
        await d.wait(8);
        await d.glide('newgame-random-name', 14);
        await d.wait(4);
        await roll('Sigrun');
        await d.wait(13);
        await roll(HERO.name);
        await d.wait(16);
        await d.glide({ testid: `newgame-origin-${HERO.origin}`, fx: 0.5, fy: 0.55 }, 14);
        await d.wait(5);
        await d.click();
        await d.wait(24);
        await d.glide({ testid: 'newgame-mode-permadeath', fx: 0.5, fy: 0.5 }, 14);
        await d.wait(5);
        await d.click();
        await d.wait(12);
        await d.glide('newgame-begin', 12);
        await d.until(1);
        await d.click();
      });
    },
  },
  // the village: Iron & Ichor mends the worn gear, three hirelings are signed and the line is ordered
  gravenhold: {
    boot: '/?fresh=1',
    state: () => homeState(),
    async run(d, shot) {
      await d.navigate('village');
      await d.place({ x: 700, y: 430 });
      await d.wait(20);
      await d.take(shot('hub'), async () => {
        await d.wait(24);
        await d.glide({ testid: 'village-building-smithy', fx: 0.42, fy: 0.55 }, 34);
        await d.until(1);
        await d.click();
      });
      await d.take(shot('smithy'), async () => {
        await d.wait(6);
        await d.glide('shop-tab-services', 16);
        await d.wait(3);
        await d.click();
        await d.wait(16);
        const rows = await d.eval(() => [...document.querySelectorAll('[data-testid^="shop-service-row-"]')].map((r) => ({ id: r.dataset.testid, service: r.dataset.service })));
        const all = rows.find((r) => r.service === 'repair_all');
        if (!all) throw new Error('smithy: no Repair everything row');
        await d.glide(all.id.replace('shop-service-row-', 'shop-service-'), 16);
        await d.until(40);
        await d.click();
      });
      // the company, from the village's own strip
      await d.navigate('village');
      await d.wait(10);
      await d.navigate('character', { tab: 'company' });
      const offers = await d.eval(() => [...document.querySelectorAll('[data-testid^="company-offer-"]')].map((e) => ({ id: e.dataset.testid.slice('company-offer-'.length), classId: e.dataset.class })));
      if (offers.length !== 3) throw new Error(`company: ${offers.length} offers at the Gate`);
      const idOf = (classId) => offers.find((o) => o.classId === classId)?.id;
      await d.place({ x: 760, y: 520 });
      await d.wait(12);
      await d.take(shot('hire'), async () => {
        await d.wait(8);
        // each signs where the list's first card is: the roster closes up behind them
        for (const o of offers) {
          await d.glide(`company-hire-${o.id}`, o === offers[0] ? 16 : 6);
          await d.wait(5);
          await d.click();
          await d.wait(12);
        }
        // the flagellant steps in front of the hunter: two bodies before her, the marksman behind
        await d.until(36);
        await d.glide(`company-up-${idOf('flagellant')}`, 16);
        await d.wait(5);
        await d.click();
      });
    },
  },
  // the build: the grid pack, the passive tree, a rule written, the glossary three tooltips deep
  build: {
    boot: '/?fresh=1',
    state: () => homeState({ settled: true }),
    async run(d, shot, state) {
      await d.navigate('stash');
      const painting = `inv-item-${state.village.stash.items.find((p) => p.item.baseId === 'oil_painting')?.item.id}`;
      await d.place({ testid: painting, fx: 0.5, fy: 0.55 });
      await d.wait(8);
      await d.take(shot('pack'), async () => {
        await d.wait(8);
        await d.down();
        d.cursorKind = 'grabbing';
        await d.wait(2);
        // it lies 3×2; the hole of the pack is 2×3: R turns it in the hand
        await d.glide({ testid: `backpack-cell-${PACK_HOLE.x}-${PACK_HOLE.y + 1}`, fx: 1, fy: 0.5 }, 26);
        await d.wait(6);
        await d.key('r');
        await d.wait(14);
        await d.up();
        d.cursorKind = 'auto';
        await d.until(Math.round(shot('pack').beatFrames * 2.5) + 14);
        // the secure pouch: what is in it comes home whatever happens
        await d.glide({ testid: 'pouch-grid', fx: 0.3, fy: 0.3 }, 14);
      });
      // the tree: out to the whole constellation, back in, a node bought
      await d.navigate('tree');
      await d.place({ x: 700, y: 400 });
      await d.wait(14);
      const node = await d.eval(() => {
        const open = [...document.querySelectorAll('[data-testid^="tree-node-"][data-state="available"], [data-testid^="tree-node-"][data-state="allocatable"]')];
        return open.map((e) => ({ id: e.dataset.testid, state: e.dataset.state, kind: e.dataset.kind, x: e.getBoundingClientRect().x, y: e.getBoundingClientRect().y }));
      });
      d.log?.(`  tree: open nodes ${JSON.stringify(node)}`);
      await d.take(shot('tree'), async () => {
        await d.wait(6);
        await d.wheel(120);
        await d.wait(14);
        await d.wheel(120);
        await d.wait(18);
        await d.wheel(-120);
        await d.wait(10);
        await d.wheel(-120);
        await d.wait(10);
        const pick = await d.eval(() => {
          const states = new Set(['available', 'allocatable', 'reachable']);
          const open = [...document.querySelectorAll('[data-testid^="tree-node-"]')].filter((e) => states.has(e.dataset.state));
          const mid = (e) => Math.hypot(e.getBoundingClientRect().x - 640, e.getBoundingClientRect().y - 360);
          return open.sort((a, b) => mid(a) - mid(b))[0]?.dataset.testid ?? null;
        });
        if (!pick) throw new Error('tree: no node to allocate on screen');
        await d.glide(pick, 16);
        await d.until(14);
        await d.click();
      });
      // the tactics: rule 6 is written
      await d.navigate('character', { tab: 'tactics' });
      await d.place('tactics-add');
      await d.wait(10);
      const n = await d.eval(() => document.querySelectorAll('[data-rule-index]').length);
      await d.take(shot('tactics'), async () => {
        await d.wait(8);
        await d.click();
        await d.wait(8);
        await d.glide(`tactics-rule-${n}-cond-0-kind`, 12);
        await d.select(`tactics-rule-${n}-cond-0-kind`, 'enemyAtRank');
        await d.wait(8);
        await d.glide(`tactics-rule-${n}-cond-0-rank`, 9);
        await d.select(`tactics-rule-${n}-cond-0-rank`, '2');
        await d.wait(8);
        await d.glide(`tactics-rule-${n}-action-value`, 12);
        await d.select(`tactics-rule-${n}-action-value`, 'shoot');
        await d.wait(8);
        await d.glide(`tactics-rule-${n}-action-prefer`, 9);
        await d.select(`tactics-rule-${n}-action-prefer`, 'caster');
        await d.wait(8);
        await d.glide({ testid: 'tactics-save', fx: 0.4, fy: 0.5 }, 12);
        await d.wait(4);
        await d.click();
      });
      // the glossary: Dodge explains itself, Accuracy inside it, Perception inside that
      await d.navigate('character', { tab: 'sheet' });
      await d.place({ x: 560, y: 470 });
      await d.wait(12);
      await d.take(shot('glossary'), async () => {
        await d.wait(6);
        await d.glide({ testid: 'sheet-stat-dodge', fx: 0.18, fy: 0.5 }, 16);
        // a tip with terms locks by itself after 0.6 s; then the mouse may walk into it
        await d.wait(26);
        await d.glide({ sel: '[data-tip-level="0"] [data-testid="term-stat_accuracy"]' }, 14);
        await d.wait(26);
        await d.glide({ sel: '[data-tip-level="1"] [data-testid="term-attr_per"]' }, 14);
      });
    },
  },
  // the Gravedigger's Gate: three dungeons, the drowned one entered
  gate: {
    boot: '/?fresh=1',
    state: () => homeState({ settled: true, ready: true }),
    async run(d, shot) {
      await d.navigate('village');
      await d.wait(6);
      await d.navigate('dungeon_select');
      await d.place({ testid: 'dungeon_select-card-ossuary', fx: 0.5, fy: 0.62 });
      await d.wait(14);
      await d.take(shot('gate'), async () => {
        await d.wait(14);
        await d.glide({ testid: 'dungeon_select-card-crimson_cathedral', fx: 0.5, fy: 0.66 }, 24);
        await d.wait(8);
        await d.glide({ testid: 'dungeon_select-card-drowned_abbey', fx: 0.5, fy: 0.62 }, 24);
        await d.wait(12);
        await d.glide('dungeon_select-enter-drowned_abbey', 16);
        await d.until(0);
        await d.click();
      });
    },
  },
  // the abbey's first level: the flooded map, a shrine
  abbey: {
    boot: '/?fresh=1',
    state: async () => {
      const m = await abbeyMapState({ type: 'shrine', seed: 1 });
      SCENES.abbey.map = m;
      return m.state;
    },
    async run(d, shot) {
      const { targetId, floodedId } = SCENES.abbey.map;
      // the level's art is made behind the loading screen; the map is filmed once it is up
      await d.settle(() => window.__ds.screen() === 'level_map' && !!document.querySelector('[data-testid="map-chart"]'), { what: 'the level map' });
      await d.place({ x: 560, y: 590 });
      await d.wait(20);
      await d.take(shot('map'), async () => {
        await d.wait(10);
        await d.glide(`map-node-${floodedId}`, 20);
        await d.wait(38);
        await d.glide(`map-node-${targetId}`, 14);
        await d.until(1);
        await d.click();
      });
      await d.settle(() => window.__ds.screen() === 'room' && !!document.querySelector('[data-testid^="room-choice-"]'), { what: 'the shrine' });
      await d.wait(30);
      await d.place({ x: 980, y: 300 });
      const choice = await d.eval(() => ['room-choice-offer_blood', 'room-choice-pray'].find((t) => document.querySelector(`[data-testid="${t}"]`) && !document.querySelector(`[data-testid="${t}"]`).disabled) ?? null);
      if (!choice) throw new Error('shrine: no choice to take');
      await d.take(shot('shrine'), async () => {
        await d.wait(8);
        await d.glide({ testid: choice, fx: 0.4, fy: 0.5 }, 18);
        await d.wait(14);
        await d.click();
      });
    },
  },
  // the hunter without arms: Body & Mind
  maimed: {
    boot: '/?fresh=1',
    state: () => maimedState(),
    async run(d, shot) {
      await d.navigate('character', { tab: 'body' });
      d.cursorOn = false;
      await d.wait(12);
      await d.take(shot('body'), async () => {});
    },
  },
  // the Abbess dead: Return to Gravenhold, or Descend
  aftermath: {
    boot: '/?fresh=1',
    state: async () => abbeyAftermath(await abbeyFight(WALK_FIGHTS.abbess)),
    async run(d, shot) {
      await d.settle(() => window.__ds.screen() === 'aftermath' && !!document.querySelector('[data-testid="aftermath-descend"]'), { what: 'the aftermath' });
      await d.place({ testid: 'aftermath-return', fx: 0.6, fy: 0.5 });
      await d.wait(14);
      await d.take(shot('aftermath'), async () => {
        await d.wait(Math.round(shot('aftermath').beatFrames * 2.5) - 12);
        await d.glide({ testid: 'aftermath-descend', fx: 0.45, fy: 0.5 }, 12);
      });
    },
  },
};
export async function runWalkthrough(values) {
  const { shots, runs, totalFrames } = plan();
  const timeline = captionTimeline(shots);
  const outDir = resolve(values.out === 'docs/media' ? 'artifacts/social/walkthrough' : values.out);
  const work = resolve(values.work ?? join(outDir, 'work'));
  const frameDir = id => join(work, 'frames', id);
  const audio = id => join(work, `${id}.pcm`);
  const selected = values.shots?.split(',');
  if (selected?.some(id => !shots.some(s => s.id === id))) throw Error('Unknown walkthrough shot');
  const film = s => values.only !== 'mux' && (!selected || selected.includes(s.id));
  const jobs = new Map();
  for (const s of shots.filter(film)) {
    mkdirSync(frameDir(s.id), { recursive: true });
    const key = s.scene || s.walk || s.fight || s.card;
    if (!jobs.has(key)) jobs.set(key, []);
    jobs.get(key).push({ shot:s, at:s.at ?? 0, frames:s.frames });
  }
  const base = await resolveBase(values.url, process.cwd());
  let browser;
  try {
    browser = await launchBrowser({width:1280,height:720});
    const log = console.log;
    const decorate = async (page, s, k) => {
      if (s?.id === POSTER.id && k === POSTER.k) {
        const plate = await page.addStyleTag({content: `
          #__caption, [data-testid="ui-root"] {visibility:hidden!important}
          #walk-cover {position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;justify-content:space-between;align-items:center;padding:32px 0 48px;background:linear-gradient(#08070bef,transparent 33%,transparent 53%,#08070bf8);text-align:center;color:var(--ds-bone-bright);text-shadow:3px 4px #0b080c}
          #walk-cover header {font:24px var(--ds-font-caps);letter-spacing:4px;color:var(--ds-gold)}
          #walk-cover strong {display:block;font:126px/1 var(--ds-font-logo);text-shadow:4px 5px #630f20,6px 7px #0b080c}
          #walk-cover small {font:24px var(--ds-font-caps);color:var(--ds-gold)}
        `});
        await page.evaluate(()=>{const cover=document.createElement('aside');cover.id='walk-cover';cover.innerHTML='<header>FIELD GUIDE &nbsp; / &nbsp; THE DROWNED ABBEY</header><div><strong>DungeonSlash</strong><small>BUILD A HUNTER &nbsp; · &nbsp; LEAD A COMPANY</small></div>';document.body.append(cover);});
        await shoot(page,join(outDir,'walkthrough-poster.png'));
        await page.evaluate(()=>document.querySelector('#walk-cover').remove());
        await plate.evaluate(e=>e.remove());
      }
      await page.evaluate(drawCaption, s && captionAt(timeline, s.start+k));
      if (s?.card && k === 0) await page.evaluate(() => {
        const url=document.querySelector('[data-part="url"]');
        const play=document.querySelector('[data-part="play"]');
        if (!url || !play) throw Error('End card missing its CTA');
        Object.assign(url.style,{width:'342px',marginLeft:'-61px',height:'32px',font:'17px var(--ds-font-caps)',color:'var(--ds-bone-bright)'});
        Object.assign(play.style,{width:'360px',marginLeft:'-70px',font:'28px var(--ds-font-logo)',color:'var(--ds-bone-bright)'});
        play.textContent='Play free in your browser';
        const foot=document.querySelector('.ds-title-screen__foot');
        foot.textContent='Every pixel and every note generated in code · Runs on phones too';
        Object.assign(foot.style,{font:'20px var(--ds-font-prose)',color:'var(--ds-bone-bright)',background:'var(--ds-void)'});
      });
    };
    for (const [key,wanted] of jobs) {
      const s = wanted[0].shot;
      log(`Filming ${key}`);
      let clips = {};
      if (s.scene) clips = await filmScene(browser,base,key,{shots,film,frameDir,timeline,stills:[],log});
      else if (s.card) await stableTake(() => filmCard(browser,base,key,wanted,{fps:FPS,frameDir,outDir,log,decorate}));
      else {
        const spec = s.walk ? WALK_SPEC : FIGHTS[key];
        const fight = s.walk ? await abbeyFight(WALK_FIGHTS[key]) : await buildFight({...spec.fight,name:HERO.name});
        clips = await stableTake(() => filmFight(browser,base,{key,spec,fight,wanted,fps:FPS,frameDir,outDir,log,decorate}));
      }
      for (const [id,a] of Object.entries(clips)) {
        writeFileSync(audio(id),Buffer.from(a.data.buffer));
        writeFileSync(audio(id)+'.json',JSON.stringify({sampleRate:a.sampleRate,cues:a.cues ?? []}));
      }
    }
    if (values['no-mux']) return 0;
    const seq = sequence(shots,frameDir,join(work,'seq'));
    const clips = shots.filter(s=>!s.card).map(s=>{
      const b = readFileSync(audio(s.id));
      return {...JSON.parse(readFileSync(audio(s.id)+'.json')),channels:2,data:new Float32Array(b.buffer.slice(b.byteOffset,b.byteOffset+b.length)),at:s.start/FPS,len:s.frames/FPS,gain:s.scene ? UI_SFX:FIGHT_SFX};
    });
    const wav = await mixAudio(browser,base,{duration:totalFrames/FPS,music:runs.map((r,i)=>{
      const m = SEGMENTS[r.seg];
      return {track:m.track,from:m.fromBeat*60/m.bpm,at:r.start/FPS,levels:shots.filter(s=>s.seg===r.seg).map(s=>({at:s.start/FPS,gain:s.music ?? FIGHT_MUSIC})),...(runs[i+1]?{stop:{at:runs[i+1].start/FPS-0.05,tau:0.02}}:{})};
    }),clips,sfx:[...shots.flatMap(s=>(s.sfx??[]).map(c=>({...c,at:s.start/FPS+c.at}))),...clips.flatMap(s=>s.cues.map(c=>({...c,at:s.at+c.at})))],wav:join(work,'mix.wav'),log});
    const ff=findFfmpeg();
    const norm='loudnorm=I=-14:TP=-1.6:LRA=11';
    const measurement=spawnSync(ff[0],[...ff.slice(1),'-i',wav,'-af',norm+':print_format=json','-f','null','-'],{encoding:'utf8'});
    const n=JSON.parse(measurement.stderr.match(/\{\s*"input_i"[^}]+\}/)[0]);
    // An AAC round trip raises the sampled transients of the pistol and bell. Keep
    // headroom with an oversampled, latency-compensated limiter; check the decoded master below.
    const filter=`${norm}:measured_I=${n.input_i}:measured_TP=${n.input_tp}:measured_LRA=${n.input_lra}:measured_thresh=${n.input_thresh}:offset=${n.target_offset}:linear=true,aresample=192000,alimiter=limit=0.70:level=0:latency=1,aresample=48000`;
    const vid=['-c:v','libx264','-profile:v','high','-pix_fmt','yuv420p','-crf','18','-movflags','+faststart'];
    const master=join(outDir,'walkthrough.mp4');
    ffmpeg(ff,['-framerate','30','-i',join(seq,'%05d.png'),'-i',wav,...vid,'-af',filter,'-ar','48000','-c:a','aac','-b:a','192k','-t',(totalFrames/FPS).toFixed(6),master]);
    const decoded = spawnSync(ff[0], [...ff.slice(1), '-i', master, '-vn', '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], {encoding:'utf8'});
    const measured = JSON.parse(decoded.stderr.match(/\{\s*"input_i"[^}]+\}/)[0]);
    log(`Decoded AAC: ${measured.input_i} LUFS, ${measured.input_tp} dBTP`);
    if (+measured.input_tp > -1 || Math.abs(+measured.input_i + 14) > 0.6) throw Error('Master audio outside target');
    ffmpeg(ff,['-i',master,'-vf','scale=3840:2160:flags=neighbor,scale=1920:1080:flags=area',...vid,'-c:a','copy',join(outDir,'walkthrough-1080p.mp4')]);
    // The cover was printed on the Abbess shot, from the clean stage rather than a compressed frame.
    const pick=shots.map(s=>`eq(n,${s.start+Math.floor(s.frames*0.78)})`).join('+');
    ffmpeg(ff,['-i',master,'-vf',`select='${pick}',scale=320:180:flags=area,tile=4x7`,'-frames:v','1',join(outDir,'contact-sheet.png')]);
    writeFileSync(join(outDir,'walkthrough-chapters.txt'),shots.filter(s=>s.chapter).map(s=>`${stamp(s.start/FPS)} ${s.chapter}`).join('\n')+'\n');
    const sec = f => (f / FPS).toFixed(2);
    writeFileSync(join(outDir, 'walkthrough-shotlist.txt'), shots.map(s => {
      const c = captionAt(timeline, s.start + s.frames - 1);
      const text = c ? [...(c.label ? [c.label] : []), ...c.rows.map(row => row.map(p=>p.text).join(' '))].join(' / ') : 'DungeonSlash / dungeonslash.noghartt.dev / Play free in your browser / Every pixel and every note generated in code · Runs on phones too';
      return `${sec(s.start)}–${sec(s.start+s.frames)}  ${s.id}  ${text}`;
    }).join('\n')+'\n');
    return 0;
  } finally { await browser?.close(); await base.close(); }
}

async function filmScene(browser, base, key, { shots, film, frameDir, timeline, stills, log }) {
  const scene = SCENES[key];
  const mine = shots.filter((s) => s.scene === key);
  const state = scene.state ? await scene.state() : null;
  const audioSeconds = 150;
  const { page, sink } = await openPage(browser, base, scene.boot, { audioSeconds });
  try {
    const shown = scene.enter ? await scene.enter(page) : await page.evaluate((st) => window.__ds.loadState(st), state);
    log(`  ${key}: loadState showed ${shown}`);
    await stepFrames(page, 4, 1000 / FPS);
    const d = new Director(page, { film, frameDir, timeline, stills });
    d.log = log;
    const shot = (id) => {
      const s = mine.find((m) => m.id === id);
      if (!s) throw new Error(`scene ${key}: no shot ${id} in the cut`);
      return s;
    };
    await scene.run(d, shot, state);
    await page.evaluate(drawCursor, null);
    await checkPage(page, sink, key);
    const audio = await renderShotAudio(page, d.marks.filter((m) => mine.some((s) => s.id === m.id && film(s))));
    for (const s of mine) if (film(s)) audio[s.id].cues = d.cues[s.id] ?? [];
    return audio;
  } finally {
    await page.close();
  }
}
