// The full trailer (`pnpm trailer --cut full` → docs/media/trailer-full.mp4, trailer-full-poster.png): how the game
// plays, in ~26 s. Gravenhold (the village, the smithy), the vault and the grid inventory (an item dragged into the
// one hole of the pack, a relic's tooltip), the tactics editor (rule 6 written), the level map and a shrine, then
// the fights (the rule 6 lunge, a head, an arm, the Ember Volley, the Bone Warden), the dark and the mind, a hero
// without arms (the doll, a kick, a bite), and the choice after the boss. Short captions in the game's logo font.
//
// The UI is driven for real: the cursor is the mouse of CDP input events on the virtual clock (the game's own
// pixel cursor is drawn where it is), clicks and drags go through the game's handlers, selects through their
// change events, and the game's sound of each shot is filmed with it (UI clicks, the item picked up and dropped).
// States come from scripts/lib/trailer-states.mjs (the real sim), fights from the battle fixture.
//
// The score: the village's courante (92 bpm, 3/4) under the loop, cut on its beats; a dip to black, and the boss
// track (114 bpm) from the drum fill that closes "Kneel" under the map and the shrine; its bell opens "Dies
// sanguinis" on the first fight; the death bell under the end card.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchBrowser } from './browser.mjs';
import { shoot, stepFrames } from './capture.mjs';
import { resolveBase } from './server.mjs';
import { buildFight } from '../scenarios/battle-lib/fixture.mjs';
import { FIGHTS } from './trailer-fights.mjs';
import { aftermathState, dragItemId, mapState, maimedState, PACK_HOLE, relicId, richState } from './trailer-states.mjs';
import { checkPage, encodeMp4, filmCard, filmFight, findFfmpeg, mixAudio, openPage, pad, renderShotAudio, sequence, shootShotFrame } from './trailer-kit.mjs';

const FPS = 30;

// ---- the score ----------------------------------------------------------------------------------------------------

/** The village (src/audio/hymns.ts `village`): 92 bpm, 3/4; from bar 8, "Market dance". */
const VILLAGE = { track: 'village', bpm: 92, fromBeat: 8 * 3 };
/** The boss track (src/audio/combat.ts `boss`): 114 bpm, 4/4; from bar 23, the end of "Kneel" and its drum fill. */
const BOSS = { track: 'boss', bpm: 114, fromBeat: 23 * 4 };
const SEGMENTS = { v: VILLAGE, b: BOSS };
/** Level of the score under fights (their own sound carries them) and of the fights' sound. */
const FIGHT_MUSIC = 0.5;
const FIGHT_SFX = 1.35;
/** The game's sound of a UI shot (clicks, the item picked up and dropped) over the score. */
const UI_SFX = 1.6;

// ---- the cut --------------------------------------------------------------------------------------------------------

/**
 * In beats of its segment's score (`seg`: v village, b boss). Sources: `card` (title, end), `fight` from fight frame
 * `at`, `scene` (a UI session of SCENES; its script films the shot). `dipIn` / `dipOut` dip that many frames to black;
 * `music` is the level of the score under the shot; `sfx` extra cues of the game's bank at seconds into the shot.
 */
const CUT = [
  { id: 'title', seg: 'v', beats: 2, card: 'title', music: 1, sfx: [{ id: 'torch_ignite', at: 0.12, gain: 0.6 }] },
  { id: 'hub', seg: 'v', beats: 3, scene: 'gravenhold', music: 1.05 },
  { id: 'smithy', seg: 'v', beats: 2, scene: 'gravenhold', music: 1.05 },
  { id: 'vault', seg: 'v', beats: 4, scene: 'gravenhold', music: 1 },
  { id: 'tactics', seg: 'v', beats: 4, scene: 'gravenhold', music: 1, dipOut: 3 },
  { id: 'map', seg: 'b', beats: 2, scene: 'descent', music: 0.85, dipIn: 2 },
  { id: 'shrine', seg: 'b', beats: 2, scene: 'descent', music: 0.85 },
  { id: 'lunge', seg: 'b', beats: 2, fight: 'ossuary', at: 210 },
  { id: 'decap', seg: 'b', beats: 2, fight: 'ossuary', at: 765 },
  { id: 'cleaver', seg: 'b', beats: 2, fight: 'cathedral', at: 203 },
  { id: 'ember', seg: 'b', beats: 2, fight: 'ember', at: 43 },
  { id: 'dark', seg: 'b', beats: 2, fight: 'dark', at: 524, dipOut: 3 },
  { id: 'boss', seg: 'b', beats: 4, fight: 'boss', at: 650, dipIn: 2 },
  { id: 'doll', seg: 'b', beats: 2, scene: 'maimed', music: 0.7, sfx: [{ id: 'dismember', at: 0.02, gain: 0.5 }] },
  { id: 'kick', seg: 'b', beats: 2, fight: 'kick', at: 532 },
  { id: 'bite', seg: 'b', beats: 2, fight: 'bite', at: 760 },
  { id: 'aftermath', seg: 'b', beats: 3, scene: 'aftermath', music: 0.75, dipIn: 2 },
  { id: 'end', seg: 'b', beats: 4, card: 'end', tail: 0.75, fadeOut: 14, music: 0.85, sfx: [{ id: 'death_bell', at: 0, gain: 0.55 }] },
];

/**
 * Captions: `rows` of words, each part entering at a beat of a shot (`at: [shotId, beat]`), held to the end of shot
 * `to`. `y` (and `x`, `w` for a block narrower than the frame) place the band in the stage's 640×360 pixels; drawn
 * in the game's logo font (Jacquard 24), 48 px of the stage = 96 px of the film, with an ink outline and a blood drop.
 */
const CAPTIONS = [
  { to: 'smithy', y: 296, rows: [[{ text: 'Gear up in Gravenhold', at: ['hub', 0] }]] },
  { to: 'vault', y: 326, rows: [[{ text: 'Every slot counts', at: ['vault', 0] }]] },
  { to: 'tactics', y: 66, rows: [[{ text: 'Write your tactics…', at: ['tactics', 0] }], [{ text: '…then watch them fight', at: ['tactics', 2], tone: 'blood' }]] },
  { to: 'shrine', y: 300, rows: [[{ text: 'Choose your path', at: ['map', 0] }]] },
  { to: 'dark', y: 262, rows: [[{ text: 'Limbs fall.', at: ['lunge', 0] }, { text: 'Minds break.', at: ['ember', 0], tone: 'stress' }]] },
  { to: 'bite', y: 322, rows: [[{ text: 'Lose an arm?', at: ['doll', 0] }, { text: 'Kick. Bite.', at: ['kick', 0], tone: 'blood' }]] },
  { to: 'aftermath', x: 134, w: 268, y: 196, rows: [[{ text: 'Return with', at: ['aftermath', 0] }], [{ text: 'the loot…', at: ['aftermath', 0] }], [{ text: '…or descend.', at: ['aftermath', 1.5], tone: 'blood' }]] },
];

/**
 * The poster (docs/media/trailer-full-poster.png): four frames of the cut, [shot, frame, label], filmed clean (no
 * caption) and shown at the game's own 640×360 (every pixel once), around the logo and a play mark: the loop at a
 * glance.
 */
const POSTER = [
  ['hub', 40, 'Gear up'],
  ['vault', 33, 'Pack every slot'],
  ['tactics', 70, 'Write your tactics'],
  ['lunge', 14, 'Watch them fight'],
];

// ---- plan -----------------------------------------------------------------------------------------------------------

function plan() {
  const segStart = {};
  const segBeats = {};
  let frame = 0;
  let lastSeg = null;
  const shots = CUT.map((s) => {
    const seg = SEGMENTS[s.seg];
    const beat = 60 / seg.bpm;
    if (s.seg !== lastSeg) {
      segStart[s.seg] = frame;
      segBeats[s.seg] = 0;
      lastSeg = s.seg;
    }
    const b0 = segBeats[s.seg];
    segBeats[s.seg] += s.beats;
    const start = segStart[s.seg] + Math.round(b0 * beat * FPS);
    const endF = segStart[s.seg] + Math.round(segBeats[s.seg] * beat * FPS);
    const frames = endF - start + Math.round((s.tail ?? 0) * FPS);
    frame = start + frames;
    return { ...s, start, frames, beatFrames: beat * FPS };
  });
  return { shots, segStart, totalFrames: frame };
}

/** Caption parts in global frames: [{ from, to, y, rows: [[{ text, tone, from }]] }]. */
function captionTimeline(shots) {
  const byId = Object.fromEntries(shots.map((s) => [s.id, s]));
  return CAPTIONS.map((c) => {
    const rows = c.rows.map((row) => row.map((p) => {
      const s = byId[p.at[0]];
      if (!s) throw new Error(`caption "${p.text}": no shot ${p.at[0]}`);
      return { ...p, from: s.start + Math.round(p.at[1] * s.beatFrames) };
    }));
    const end = byId[c.to];
    const from = Math.min(...rows.flat().map((p) => p.from));
    return { x: c.x ?? 320, w: c.w ?? 640, y: c.y, rows, from, to: end.start + end.frames };
  });
}

// ---- in the page: captions and the cursor ---------------------------------------------------------------------------

/** Draw the caption layer (1280×720 film pixels, 2 per stage pixel). `c`: null or { x, w, y, rows: [[{ text, tone, o, dy }]] }. */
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
  const size = 48;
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
  const colours = { bone: 'var(--ds-bone-bright)', blood: 'var(--ds-blood-bright)', stress: 'var(--ds-stress)' };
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
  return rows.length ? { x: c.x, w: c.w, y: c.y, rows: c.rows.map((row, i) => rows[i] ?? row.map((p) => ({ text: p.text, tone: p.tone ?? 'bone', o: 0, dy: 0 }))) } : null;
}

// ---- scenes: the UI, driven -----------------------------------------------------------------------------------------

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * A filmed UI session: the page, its mouse, and the shots it films. `frame()` steps the game 1/30 s and, inside a
 * shot being filmed, draws the caption and the cursor and screenshots it.
 */
class Director {
  constructor(page, { film, frameDir, timeline, stills = [] }) {
    this.page = page;
    this.film = film;
    this.frameDir = frameDir;
    this.timeline = timeline;
    /** Clean stills (no caption) of some frames: [{ id, k, path }] (the poster's tiles). */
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
      await shootShotFrame(this.page, this.shot, this.k, this.frameDir(this.shot.id), (page, shot, k) => this.decorate(page, shot, k));
      for (const st of this.stills) {
        if (st.id !== this.shot.id || st.k !== this.k) continue;
        await this.page.evaluate(drawCaption, null);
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
  async point(target) {
    if (typeof target !== 'string' && !target.testid) return target;
    const { testid, fx = 0.5, fy = 0.5 } = typeof target === 'string' ? { testid: target } : target;
    const b = await this.page.evaluate((t) => {
      const r = document.querySelector(`[data-testid="${t}"]`)?.getBoundingClientRect();
      return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null;
    }, testid);
    if (!b) throw new Error(`no [data-testid="${testid}"] on the page`);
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
  async navigate(screen, params) {
    const shown = await this.page.evaluate((s, p) => window.__ds.navigate(s, p), screen, params);
    if (shown !== screen) throw new Error(`navigate ${screen}: showed ${shown}`);
  }
}

/**
 * The UI sessions. `boot` the URL the page starts from, `state()` the game handed to it, `run(d, shot)` the script:
 * `d.take(shot('hub'), async () => …)` films a shot; between takes, frames pass unfilmed. The boot screen is never
 * the one filmed first: a scene entered before the virtual clock starts would carry real time into the film, so
 * `loadState` always moves to another screen (the title → the village, a room → the map).
 */
const SCENES = {
  gravenhold: {
    boot: '/?fresh=1',
    state: async () => {
      const s = await richState();
      // rule 6 (the lunge) is the one written on screen
      s.hero.tactics = s.hero.tactics.filter((r) => !(r.do.kind === 'skill' && r.do.skillId === 'lunge'));
      return s;
    },
    async run(d, shot, state) {
      await d.navigate('village');
      await d.place({ x: 760, y: 470 });
      await d.wait(20);
      // the village: to the smithy
      await d.take(shot('hub'), async () => {
        await d.wait(6);
        await d.glide({ testid: 'village-building-smithy', fx: 0.42, fy: 0.55 }, 34);
        await d.wait(shot('hub').frames - 6 - 34 - 2);
        await d.click();
      });
      // Iron & Ichor: a spear bought (it goes to the vault: the pack has no room for it)
      await d.take(shot('smithy'), async () => {
        const offer = await d.eval(() => document.querySelector('[data-testid^="shop-offer-"][data-base="spear"]')?.dataset.testid ?? null);
        if (!offer) throw new Error('smithy: no spear on offer');
        await d.wait(2);
        await d.glide(offer.replace('shop-offer-', 'shop-buy-'), 16);
        await d.wait(5);
        await d.click();
      });
      // the vault: the candelabra into the one hole of the pack
      await d.navigate('stash');
      const cand = `inv-item-${dragItemId(state)}`;
      await d.place({ testid: cand, fx: 0.62, fy: 0.62 });
      await d.wait(8);
      await d.take(shot('vault'), async () => {
        await d.wait(3);
        await d.down();
        d.cursorKind = 'grabbing';
        await d.wait(2);
        await d.glide({ testid: `backpack-cell-${PACK_HOLE.x + 1}-${PACK_HOLE.y + 1}`, fx: 0.1, fy: 0.7 }, 26);
        await d.wait(4);
        await d.up();
        d.cursorKind = 'auto';
        // it fits; then a relic of the vault, read
        await d.wait(12);
        await d.glide({ testid: `inv-item-${relicId(state, 'final_verdict')}`, fx: 0.45, fy: 0.4 }, 12);
      });
      // the tactics: rule 6 is written
      await d.navigate('character', { tab: 'tactics' });
      await d.place('tactics-add');
      await d.wait(10);
      const n = await d.eval(() => document.querySelectorAll('[data-rule-index]').length);
      await d.take(shot('tactics'), async () => {
        await d.wait(5);
        await d.click();
        await d.wait(5);
        await d.glide(`tactics-rule-${n}-cond-0-kind`, 9);
        await d.select(`tactics-rule-${n}-cond-0-kind`, 'enemyAtRank');
        await d.wait(5);
        await d.glide(`tactics-rule-${n}-cond-0-rank`, 7);
        await d.select(`tactics-rule-${n}-cond-0-rank`, '2');
        await d.wait(5);
        await d.glide(`tactics-rule-${n}-action-value`, 9);
        await d.select(`tactics-rule-${n}-action-value`, 'lunge');
        await d.wait(5);
        await d.glide(`tactics-rule-${n}-action-prefer`, 7);
        await d.select(`tactics-rule-${n}-action-prefer`, 'lowestHp');
        await d.wait(4);
        await d.glide({ testid: 'tactics-save', fx: 0.4, fy: 0.5 }, 9);
        await d.wait(2);
        await d.click();
      });
    },
  },
  descent: {
    boot: '/?fresh=1&seed=3&new=1&origin=templar&name=Aldric&dungeon=ossuary&room=any',
    state: async () => (await mapState()).state,
    async run(d, shot) {
      const shrine = await d.eval(() => document.querySelector('[data-testid^="map-node-"][data-type="shrine"][data-state="reachable"]')?.dataset.testid ?? null);
      await d.place({ x: 330, y: 430 });
      await d.wait(12);
      await d.take(shot('map'), async () => {
        await d.wait(2);
        if (!shrine) throw new Error('map: no reachable shrine');
        await d.glide(shrine, 16);
      });
      await d.click();
      await d.wait(48);
      await d.place({ x: 760, y: 470 });
      await d.take(shot('shrine'), async () => {
        await d.glide({ testid: 'room-choice-offer_blood', fx: 0.3, fy: 0.5 }, 16);
        await d.wait(8);
        await d.click();
      });
    },
  },
  maimed: {
    boot: '/?fresh=1',
    state: maimedState,
    async run(d, shot) {
      await d.navigate('character', { tab: 'equipment' });
      d.cursorOn = false;
      await d.wait(12);
      await d.take(shot('doll'), async () => {});
    },
  },
  aftermath: {
    boot: '/?fresh=1&seed=11&new=1&origin=templar&name=Aldric&dungeon=ossuary',
    state: aftermathState,
    async run(d, shot) {
      await d.place({ testid: 'aftermath-return', fx: 0.6, fy: 0.5 });
      await d.wait(14);
      await d.take(shot('aftermath'), async () => {
        await d.wait(Math.round(shot('aftermath').beatFrames * 1.5) - 12);
        await d.glide({ testid: 'aftermath-descend', fx: 0.45, fy: 0.5 }, 12);
      });
    },
  },
};

async function filmScene(browser, base, key, { shots, film, frameDir, timeline, stills, log }) {
  const scene = SCENES[key];
  const mine = shots.filter((s) => s.scene === key);
  const state = await scene.state();
  const audioSeconds = 90;
  const { page, sink } = await openPage(browser, base, scene.boot, { audioSeconds });
  try {
    const shown = await page.evaluate((st) => window.__ds.loadState(st), state);
    log(`  ${key}: loadState showed ${shown}`);
    await stepFrames(page, 4, 1000 / FPS);
    const d = new Director(page, { film, frameDir, timeline, stills });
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

// ---- the poster -----------------------------------------------------------------------------------------------------

/** Lay out the poster in a page of the game (its fonts and colours) and screenshot it. */
async function posterCollage(browser, base, { posterDir, out, seconds }) {
  const tiles = POSTER.map(([id, , label]) => {
    const f = join(posterDir, `${id}.png`);
    if (!existsSync(f)) throw new Error(`poster: no tile ${f} (film shot ${id} first)`);
    return { src: `data:image/png;base64,${readFileSync(f).toString('base64')}`, label };
  });
  const { page, sink } = await openPage(browser, base, '/?fresh=1&loading=0');
  try {
    await page.evaluate(async (tiles, seconds) => {
      await Promise.all(['96px "Jacquard 24"', '16px "Silkscreen"', '32px "VT323"'].map((f) => document.fonts.load(f)));
      const layer = document.createElement('div');
      Object.assign(layer.style, { position: 'fixed', left: '0', top: '0', width: '1280px', height: '720px', zIndex: '2147483647', background: '#050408', overflow: 'hidden' });
      const add = (tag, css, text) => {
        const e = document.createElement(tag);
        Object.assign(e.style, { position: 'absolute', margin: '0', whiteSpace: 'nowrap' }, css);
        if (text) e.textContent = text;
        layer.appendChild(e);
        return e;
      };
      const ink = '#050408';
      const outline = [[-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [2, 2], [-2, 2], [2, -2]].map(([x, y]) => `${x}px ${y}px 0 ${ink}`).join(', ');
      tiles.forEach(({ src }, i) => {
        // a 2× frame shown at 640×360, nearest-neighbour: the game's own pixels, once each
        const img = add('img', { left: `${(i % 2) * 640}px`, top: `${Math.floor(i / 2) * 360}px`, width: '640px', height: '360px', imageRendering: 'pixelated' });
        img.src = src;
      });
      add('div', { left: '638px', top: '0', width: '4px', height: '720px', background: ink });
      add('div', { left: '0', top: '358px', width: '1280px', height: '4px', background: ink });
      // each tile's step at its outer corner, in the captions' hand: 1 2 / 3 4
      tiles.forEach(({ label }, i) => {
        const right = i % 2 === 1;
        const bottom = i >= 2;
        const box = add('div', {
          [right ? 'right' : 'left']: '0', [bottom ? 'bottom' : 'top']: '0', padding: bottom ? '12px 22px 6px' : '6px 22px 12px',
          background: 'rgba(5,4,8,0.86)', [bottom ? 'borderTop' : 'borderBottom']: '4px solid #5c0c14', [right ? 'borderLeft' : 'borderRight']: '4px solid #5c0c14',
        });
        const n = document.createElement('span');
        n.textContent = `${i + 1}`;
        Object.assign(n.style, { fontFamily: '"Jacquard 24"', fontSize: '48px', lineHeight: '52px', color: '#c42f27', textShadow: `${outline}, 4px 4px 0 #5c0c14`, marginRight: '14px' });
        const t = document.createElement('span');
        t.textContent = label;
        Object.assign(t.style, { fontFamily: '"Jacquard 24"', fontSize: '48px', lineHeight: '52px', color: '#f5efda', textShadow: `${outline}, 4px 4px 0 #5c0c14` });
        box.append(n, t);
      });
      const plaque = add('div', { left: '370px', top: '250px', width: '540px', height: '220px', background: 'rgba(5,4,8,0.94)', border: '4px solid #5c0c14', boxShadow: `0 0 0 4px ${ink}, 8px 8px 0 4px rgba(5,4,8,0.6)`, boxSizing: 'border-box' });
      void plaque;
      add('p', { left: '370px', top: '262px', width: '540px', textAlign: 'center', fontFamily: '"Jacquard 24"', fontSize: '96px', lineHeight: '100px', color: '#f5efda', textShadow: `${outline}, 4px 4px 0 #5c0c14, 4px 6px 0 ${ink}` }, 'DungeonSlash');
      const badge = add('div', { left: '412px', top: '384px', width: '64px', height: '48px', background: '#a11b1f', border: '4px solid #f5efda', boxShadow: `4px 4px 0 ${ink}`, boxSizing: 'border-box' });
      const tri = document.createElement('div');
      Object.assign(tri.style, { position: 'absolute', left: '22px', top: '8px', width: '0', height: '0', borderTop: '12px solid transparent', borderBottom: '12px solid transparent', borderLeft: '18px solid #f5efda' });
      badge.appendChild(tri);
      add('p', { left: '496px', top: '386px', fontFamily: 'Silkscreen', fontSize: '16px', lineHeight: '20px', color: '#f5efda', letterSpacing: '2px', textShadow: `2px 2px 0 ${ink}` }, 'WATCH THE TRAILER');
      add('p', { left: '496px', top: '408px', fontFamily: 'VT323', fontSize: '32px', lineHeight: '32px', color: '#ae9e7c', textShadow: `2px 2px 0 ${ink}` }, `how it plays, in ${seconds} seconds`);
      document.body.appendChild(layer);
      await Promise.all([...layer.querySelectorAll('img')].map((i) => i.decode()));
    }, tiles, seconds);
    await stepFrames(page, 2, 1000 / FPS);
    await shoot(page, out);
    await checkPage(page, sink, 'poster');
  } finally {
    await page.close();
  }
}

// ---- main -----------------------------------------------------------------------------------------------------------

export async function runFullCut(values) {
  const log = (...a) => console.log(...a);
  const root = process.cwd();
  const outDir = resolve(values.out);
  const workDir = resolve(values.work ?? 'artifacts/trailer-full');
  const onlyShots = values.shots ? new Set(values.shots.split(',').map((s) => s.trim())) : null;
  const doVideo = values.only !== 'stills';
  const doPoster = values.only !== 'video';
  const { shots, segStart, totalFrames } = plan();
  const durationS = totalFrames / FPS;
  const timeline = captionTimeline(shots);
  const film = (s) => doVideo && (!onlyShots || onlyShots.has(s.id));
  const frameDir = (id) => join(workDir, 'frames', id);
  const posterDir = join(workDir, 'poster');
  const posterStills = POSTER.map(([id, k]) => ({ id, k, path: join(posterDir, `${id}.png`) }));
  const kb = (p) => `${(statSync(p).size / 1024).toFixed(0)} KB`;
  if (onlyShots) for (const id of onlyShots) if (!shots.some((s) => s.id === id)) throw new Error(`--shots: no shot "${id}" in the full cut`);

  let base;
  let browser;
  try {
    mkdirSync(outDir, { recursive: true });
    mkdirSync(workDir, { recursive: true });
    mkdirSync(posterDir, { recursive: true });
    log(`full cut: ${shots.length} shots, ${totalFrames} frames, ${durationS.toFixed(2)} s at ${FPS} fps`);
    for (const s of shots) log(`  ${s.id.padEnd(9)} ${(s.start / FPS).toFixed(2).padStart(5)} s  ${String(s.frames).padStart(3)} frames  ${s.fight ? `fight ${s.fight} from frame ${s.at}` : s.scene ? `scene ${s.scene}` : `card ${s.card}`}`);
    for (const c of timeline) log(`  caption ${(c.from / FPS).toFixed(2)}–${(c.to / FPS).toFixed(2)} s  ${c.rows.map((r) => r.map((p) => p.text).join(' ')).join(' / ')}`);

    const jobs = new Map();
    const want = (k, w) => (jobs.get(k) ?? jobs.set(k, []).get(k)).push(w);
    for (const s of shots) {
      if (!film(s)) continue;
      rmSync(frameDir(s.id), { recursive: true, force: true });
      mkdirSync(frameDir(s.id), { recursive: true });
      want(s.fight ? `fight:${s.fight}` : s.scene ? `scene:${s.scene}` : `card:${s.card}`, { shot: s, at: s.at ?? 0, frames: s.frames });
      // the poster's tiles of fights are stills of their fight (scenes film theirs in the Director)
      for (const st of posterStills) if (st.id === s.id && s.fight) want(`fight:${s.fight}`, { still: s.id, at: s.at + st.k });
    }

    base = await resolveBase(values.url, root);
    browser = await launchBrowser({ width: 1280, height: 720 });
    const decorate = (page, shot, k) => page.evaluate(drawCaption, shot ? captionAt(timeline, shot.start + k) : null);
    const clipAudio = {};
    for (const [key, wanted] of jobs) {
      const [kind, id] = key.split(':');
      const t0 = Date.now();
      if (kind === 'fight') {
        const spec = FIGHTS[id];
        const fight = await buildFight({ ...spec.fight, name: 'Aldric' });
        Object.assign(clipAudio, await filmFight(browser, base, { key: id, spec, fight, wanted, fps: FPS, frameDir, outDir: posterDir, log, decorate }));
        log(`filmed ${id} (fight seed ${fight.fightSeed}, ${fight.final.outcome} in ${fight.final.turns} turns) in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      } else if (kind === 'scene') {
        Object.assign(clipAudio, await filmScene(browser, base, id, { shots, film, frameDir, timeline, stills: posterStills, log }));
        log(`filmed scene ${id} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      } else {
        await filmCard(browser, base, id, wanted, { fps: FPS, frameDir, outDir, log, decorate });
        log(`filmed card ${id} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      }
    }

    if (doVideo && !values['no-mux']) {
      // the filmed sound of shots not re-filmed this time is kept from the last run
      const audioDir = join(workDir, 'audio');
      mkdirSync(audioDir, { recursive: true });
      for (const [sid, a] of Object.entries(clipAudio)) {
        writeFileSync(join(audioDir, `${sid}.f32`), Buffer.concat([Buffer.from(Uint32Array.of(a.sampleRate).buffer), Buffer.from(a.data.buffer)]));
        writeFileSync(join(audioDir, `${sid}.cues.json`), JSON.stringify(a.cues ?? []));
      }
      for (const s of shots) {
        if (s.card || clipAudio[s.id]) continue;
        const p = join(audioDir, `${s.id}.f32`);
        if (!existsSync(p)) continue;
        const buf = readFileSync(p);
        const cues = join(audioDir, `${s.id}.cues.json`);
        clipAudio[s.id] = { sampleRate: buf.readUInt32LE(0), channels: 2, data: new Float32Array(buf.buffer.slice(buf.byteOffset + 4, buf.byteOffset + buf.length)), cues: existsSync(cues) ? JSON.parse(readFileSync(cues, 'utf8')) : [] };
      }
      const t = (f) => f / FPS;
      const switchAt = t(segStart.b);
      const levels = (seg) => shots.filter((s) => s.seg === seg).map((s) => ({ at: t(s.start), gain: s.music ?? (s.fight ? FIGHT_MUSIC : 0.8) }));
      const wav = await mixAudio(browser, base, {
        duration: durationS,
        music: [
          { track: VILLAGE.track, from: (VILLAGE.fromBeat * 60) / VILLAGE.bpm, at: 0, levels: levels('v'), stop: { at: switchAt - 0.06, tau: 0.03 } },
          { track: BOSS.track, from: (BOSS.fromBeat * 60) / BOSS.bpm, at: switchAt, levels: levels('b') },
        ],
        clips: shots.filter((s) => clipAudio[s.id]).map((s) => ({ at: t(s.start), len: s.frames / FPS, gain: s.sfxGain ?? (s.fight ? FIGHT_SFX : UI_SFX), ...clipAudio[s.id] })),
        sfx: shots.flatMap((s) => [...(s.sfx ?? []), ...(clipAudio[s.id]?.cues ?? [])].map((x) => ({ ...x, at: t(s.start) + x.at }))),
        fadeOut: 0.9,
        wav: join(workDir, 'mix.wav'),
        log,
      });
      const ff = findFfmpeg();
      const seq = sequence(shots, frameDir, join(workDir, 'seq'));
      const mp4 = join(outDir, 'trailer-full.mp4');
      encodeMp4(ff, { seq, wav, fps: FPS, mp4 });
      log(`trailer: ${mp4} (${kb(mp4)})`);
      if (values.copy) {
        mkdirSync(resolve(values.copy, '..'), { recursive: true });
        copyFileSync(mp4, resolve(values.copy));
        log(`copied to ${resolve(values.copy)}`);
      }
    }
    if (doPoster) {
      const poster = join(outDir, 'trailer-full-poster.png');
      await posterCollage(browser, base, { posterDir, out: poster, seconds: Math.round(durationS) });
      log(`poster: ${poster} (${kb(poster)})`);
    }
    return 0;
  } catch (e) {
    console.error(`trailer: ${e.stack ?? e.message}`);
    return 1;
  } finally {
    await browser?.close();
    await base?.close();
  }
}

