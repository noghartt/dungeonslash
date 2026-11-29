// The driver handed to e2e scenarios (`run(t)`): thin, opinionated helpers over a puppeteer page.
// Every action re-checks page errors, so a scenario fails at the step that caused an exception.
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodePng } from './png.mjs';
import { imageStats } from './image.mjs';
import { sleep, waitForReady } from './browser.mjs';
import { applyDevice, readableClip } from './devices.mjs';
import { slug } from './report.mjs';

export class ScenarioError extends Error {}

const sel = (testid) => `[data-testid="${String(testid).replace(/"/g, '\\"')}"]`;
const short = (v, n = 600) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s && s.length > n ? s.slice(0, n) + '…' : s; };

export class Driver {
  /**
   * @param {{page: import('puppeteer-core').Page, sink: {errors: string[], console: string[]}, outDir: string, baseUrl: string, actionTimeout?: number}} o
   */
  constructor({ page, sink, outDir, baseUrl, actionTimeout = 5000, device = null }) {
    this.page = page; this.sink = sink; this.outDir = outDir; this.baseUrl = baseUrl; this.actionTimeout = actionTimeout;
    /** The emulated phone / tablet of the scenario (`export const device`), or null on the desktop. */
    this.device = device;
    this.shots = []; this.stepName = '(start)'; this.t0 = Date.now(); this.shotIndex = 0;
    mkdirSync(outDir, { recursive: true });
    this.logFile = join(outDir, 'log.txt');
    writeFileSync(this.logFile, '');
  }

  log(msg) {
    const line = `[${String(Date.now() - this.t0).padStart(6)} ms] ${msg}`;
    appendFileSync(this.logFile, line + '\n');
    if (process.env.E2E_VERBOSE) console.log('    ' + line);
  }

  /** Name the phase of the scenario; shown in the log and in failure messages. */
  step(label) { this.stepName = label; this.log(`STEP ${label}`); }

  fail(msg) { throw new ScenarioError(`[${this.stepName}] ${msg}`); }
  assert(cond, msg = 'assertion failed') { if (!cond) this.fail(msg); }

  /** Throws if the page logged an exception, console.error, failed request or pushed to __ds.errors. */
  async checkErrors() {
    const ds = await this.page.evaluate(() => (Array.isArray(window.__ds?.errors) ? window.__ds.errors.map(String) : [])).catch(() => []);
    const all = [...this.sink.errors, ...ds.map((e) => `__ds.errors: ${e}`)];
    if (all.length) this.fail(`page errors:\n    ${all.join('\n    ')}`);
  }

  // ---- navigation -------------------------------------------------------------------------------------------------

  /** Open a path (relative to the server root). By default waits for `window.__ds.ready`. */
  async goto(path = '/?fresh=1&seed=1', { ready = '__ds', timeout = 15000 } = {}) {
    const url = /^https?:/.test(path) ? path : this.baseUrl + (path.startsWith('/') ? path : '/' + path);
    this.log(`goto ${url}`);
    await this.page.goto(url, { waitUntil: 'load' });
    if (ready) await waitForReady(this.page, ready, timeout).catch((e) => this.fail(e.message));
    await this.checkErrors();
  }

  async screen() { return this.page.evaluate(() => window.__ds.screen()); }
  /** Flow phase from `__ds.phase()` (title, village, gate, map, room, battle, aftermath, death, extraction). */
  async phase() { return this.page.evaluate(() => window.__ds.phase()); }

  async waitForPhase(name, timeout = this.actionTimeout) {
    this.log(`waitForPhase ${name}`);
    const end = Date.now() + timeout;
    let last;
    while (Date.now() < end) {
      await this.checkErrors();
      last = await this.phase().catch(() => undefined);
      if (last === name) return;
      await sleep(50);
    }
    this.fail(`phase "${name}" not reached within ${timeout} ms (current: ${JSON.stringify(last)})`);
  }

  /** Reload the page (same URL unless `path` is given) and wait for `__ds.ready`. Storage (the save) is kept. */
  async reload(path) {
    this.log(`reload ${path ?? ''}`);
    if (path) return this.goto(path);
    await this.page.reload({ waitUntil: 'load' });
    await waitForReady(this.page, '__ds', 15000).catch((e) => this.fail(e.message));
    await this.checkErrors();
  }

  async state() { return this.page.evaluate(() => JSON.parse(JSON.stringify(window.__ds.state()))); }

  async waitForScreen(name, timeout = this.actionTimeout) {
    this.log(`waitForScreen ${name}`);
    const end = Date.now() + timeout;
    let last;
    while (Date.now() < end) {
      await this.checkErrors();
      last = await this.screen().catch(() => undefined);
      if (last === name) return;
      await sleep(50);
    }
    this.fail(`screen "${name}" not reached within ${timeout} ms (current: ${JSON.stringify(last)})`);
  }

  /** Poll `fn(state, screen)` (runs in node on the serialized state) until truthy. Returns the state. */
  async waitFor(fn, { timeout = this.actionTimeout, label = fn.toString().slice(0, 80), interval = 100 } = {}) {
    this.log(`waitFor ${label}`);
    const end = Date.now() + timeout;
    let state;
    while (Date.now() < end) {
      await this.checkErrors();
      state = await this.state();
      if (await fn(state, await this.screen())) return state;
      await sleep(interval);
    }
    this.fail(`waitFor timed out after ${timeout} ms: ${label}\n    state: ${short(state)}`);
  }

  /** Assert on the current state: assertState('has a hero', (s) => s.hero !== null). Fails immediately. */
  async assertState(labelOrFn, maybeFn) {
    const [label, fn] = typeof labelOrFn === 'function' ? [labelOrFn.toString().slice(0, 80), labelOrFn] : [labelOrFn, maybeFn];
    const state = await this.state();
    let ok = false;
    try { ok = await fn(state, await this.screen()); } catch (e) { this.fail(`assertState "${label}" threw: ${e.message}`); }
    this.log(`assertState ${label}: ${ok ? 'ok' : 'FAILED'}`);
    if (!ok) this.fail(`assertState failed: ${label}\n    state: ${short(state)}`);
    return state;
  }

  // ---- interaction ------------------------------------------------------------------------------------------------

  /** INTERNAL: wait for the element and return its ElementHandle. Whoever calls this must dispose the handle: use `withHandle`. */
  async _wait(testid, { visible = true, timeout = this.actionTimeout } = {}) {
    try {
      return await this.page.waitForSelector(sel(testid), { visible, timeout });
    } catch {
      const ids = await this.testIds();
      this.fail(`data-testid="${testid}" ${visible ? 'not visible' : 'not found'} within ${timeout} ms. Present: ${ids.join(', ') || '(none)'}`);
    }
  }

  /** Wait until `[data-testid]` is visible (or just present with `visible:false`). Returns true; no handle is kept alive. */
  async waitForTestId(testid, opts = {}) {
    const h = await this._wait(testid, opts);
    await h.dispose();
    return true;
  }

  /** Run `fn(elementHandle)` on the element once it is visible, and ALWAYS dispose the handle afterwards (no leaks over long scenarios). */
  async withHandle(testid, fn, opts = {}) {
    const h = await this._wait(testid, opts);
    try { return await fn(h); } finally { await h.dispose().catch(() => {}); }
  }

  /** Bounding box of an element after scrolling it into view (`{x, y, width, height}`, centre = x + width / 2). */
  async box(testid, { block = 'center' } = {}) {
    return this.withHandle(testid, async (h) => {
      await h.evaluate((e, b) => e.scrollIntoView({ block: b, inline: b }), block);
      const b = await h.boundingBox();
      if (!b) this.fail(`${testid} has no bounding box`);
      return b;
    });
  }

  async testIds() {
    return this.page.evaluate(() => [...document.querySelectorAll('[data-testid]')].map((e) => e.getAttribute('data-testid')));
  }
  async exists(testid) { return this.page.evaluate((q) => document.querySelector(q) !== null, sel(testid)); }
  async text(testid) { return this.withHandle(testid, (h) => h.evaluate((e) => e.textContent ?? '')); }

  async click(testid, opts = {}) {
    this.log(`click ${testid}`);
    await this.withHandle(testid, async (h) => {
      await h.evaluate((e) => e.scrollIntoView({ block: 'center', inline: 'center' }));
      await h.click();
    }, opts);
    await sleep(30);
    await this.checkErrors();
  }

  /**
   * Click `testid` if it shows up within `timeout` ms (default 1500) and return true; return false when it does not. For optional
   * steps such as a confirm modal that some builds show and others do not. Page errors still fail the scenario.
   */
  async clickIfPresent(testid, { timeout = 1500 } = {}) {
    this.log(`clickIfPresent ${testid}`);
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      await this.checkErrors();
      const shown = await this.page.evaluate((q) => { const e = document.querySelector(q); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }, sel(testid));
      if (shown) { await this.click(testid); return true; }
      await sleep(50);
    }
    this.log(`clickIfPresent ${testid}: not shown`);
    return false;
  }

  async hover(testid) {
    this.log(`hover ${testid}`);
    await this.withHandle(testid, (h) => h.hover());
    await this.checkErrors();
  }

  async type(testid, text, { clear = true, delay = 5 } = {}) {
    this.log(`type ${testid} ${JSON.stringify(text)}`);
    await this.withHandle(testid, async (h) => {
      await h.click({ clickCount: clear ? 3 : 1 });
      if (clear) await this.page.keyboard.press('Backspace');
      await h.type(text, { delay });
    });
    await this.checkErrors();
  }

  async press(key, { times = 1 } = {}) {
    this.log(`press ${key}${times > 1 ? ' x' + times : ''}`);
    for (let i = 0; i < times; i++) await this.page.keyboard.press(key);
    await sleep(30);
    await this.checkErrors();
  }

  /** Pointer drag from the centre of one test-id element to the centre of another (or to {x, y} page coordinates). */
  async drag(from, to, { steps = 12, hold = 40 } = {}) {
    this.log(`drag ${from} -> ${typeof to === 'string' ? to : JSON.stringify(to)}`);
    const boxOf = async (target) => {
      if (typeof target !== 'string') return { x: target.x, y: target.y, fixed: true };
      return this.withHandle(target, async (h) => {
        const box = await h.boundingBox();
        if (!box) this.fail(`drag: "${target}" has no bounding box`);
        return { x: box.x + box.width / 2, y: box.y + box.height / 2, id: target };
      });
    };
    const vp = this.page.viewport() ?? { width: 1280, height: 720 };
    const inView = (p) => p.x >= 0 && p.y >= 0 && p.x <= vp.width && p.y <= vp.height;
    const centreIn = async (p) => { if (p.id) await this.withHandle(p.id, (h) => h.evaluate((e) => e.scrollIntoView({ block: 'center', inline: 'center' }))); };
    // scroll so BOTH ends are on screen at the moment the mouse goes down (coordinates are read after the last scroll)
    let a = await boxOf(from);
    let b = await boxOf(to);
    const attempts = [
      async () => {}, // already on screen?
      async () => centreIn(a),
      async () => centreIn(b),
      async () => this.page.evaluate((dy, dx) => window.scrollBy(dx, dy), (a.y + b.y) / 2 - vp.height / 2, (a.x + b.x) / 2 - vp.width / 2), // window scroll to the midpoint
    ];
    for (const attempt of attempts) {
      await attempt();
      await sleep(30);
      a = await boxOf(from); b = await boxOf(to);
      if (inView(a) && inView(b)) break;
    }
    if (!inView(a) || !inView(b)) this.fail(`drag: "${from}" and ${typeof to === 'string' ? `"${to}"` : 'the target'} cannot both be on screen in a ${vp.width}x${vp.height} viewport (a scrolled container needs a taller viewport; set \`viewport\` in the scenario)`);
    const m = this.page.mouse;
    await m.move(a.x, a.y);
    await m.down();
    await sleep(hold);
    await m.move(b.x, b.y, { steps });
    await sleep(hold);
    await m.up();
    await sleep(30);
    await this.checkErrors();
  }

  // ---- touch (scenarios with `export const device = …`) ------------------------------------------------------------
  // Real touches through CDP (`page.touchscreen` → Input.dispatchTouchEvent): the page gets touchstart / touchmove /
  // touchend AND pointer events with `pointerType: 'touch'`; after a tap Chrome synthesizes the compatibility mouse
  // events and `click`, after a long press `contextmenu` — as a phone does.

  /**
   * Swap or turn the emulated device in place (no reload): a preset name of scripts/lib/devices.mjs or a device
   * object. The page gets the resize / orientation change a real device would give it. Returns the device.
   */
  async setDevice(device) {
    this.device = await applyDevice(this.page, device);
    this.log(`setDevice ${this.device.name ?? ''} ${this.device.width}x${this.device.height} @${this.device.deviceScaleFactor}`);
    await sleep(120);
    await this.checkErrors();
    return this.device;
  }

  /** INTERNAL: fail unless the page has a touch screen (the scenario must export a `device`). */
  async _needTouch(what) {
    const touch = this.device?.hasTouch !== false && (this.device != null || (await this.page.evaluate(() => navigator.maxTouchPoints > 0)));
    if (!touch) this.fail(`${what}: the page has no touch screen; add \`export const device = 'iphone-landscape'\` (scripts/lib/devices.mjs) to the scenario`);
  }

  /** INTERNAL: page coordinates of a touch target: the centre of a test-id element (scrolled into view) or `{x, y}`. */
  async _touchPoint(target, { scroll = true } = {}) {
    if (typeof target !== 'string') return { x: target.x, y: target.y };
    return this.withHandle(target, async (h) => {
      if (scroll) await h.evaluate((e) => e.scrollIntoView({ block: 'center', inline: 'center' }));
      const box = await h.boundingBox();
      if (!box) this.fail(`"${target}" has no bounding box`);
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    });
  }

  /**
   * Tap: a finger down and up on the centre of `testid` (or on `{x, y}` page coordinates). The page sees a touch
   * pointer (`pointerdown` / `pointerup` with pointerType 'touch', `touchstart` / `touchend`) and then the `click`.
   */
  async tap(target, opts = {}) {
    this.log(`tap ${typeof target === 'string' ? target : JSON.stringify(target)}`);
    await this._needTouch('tap');
    const p = await this._touchPoint(target);
    const touch = await this.page.touchscreen.touchStart(p.x, p.y);
    await sleep(opts.hold ?? 40);
    await touch.end();
    await sleep(60);
    await this.checkErrors();
  }

  /** Long press: a finger down on the centre of `testid` (or `{x, y}`), held still for `ms` (default 550), then lifted. */
  async longPress(target, ms = 550) {
    this.log(`longPress ${typeof target === 'string' ? target : JSON.stringify(target)} ${ms} ms`);
    await this._needTouch('longPress');
    const p = await this._touchPoint(target);
    const touch = await this.page.touchscreen.touchStart(p.x, p.y);
    await sleep(ms);
    await touch.end();
    await sleep(60);
    await this.checkErrors();
  }

  /**
   * Touch drag: a finger down on the centre of `from`, held `hold` ms (default 80), moved in `steps` (default 12)
   * touchmoves to the centre of `to` (a test id, or `{x, y}` page coordinates), held again and lifted.
   * `press` (ms, default 0) holds the finger still first — for UIs that pick an item up on a long press.
   */
  async touchDrag(from, to, { steps = 12, hold = 80, press = 0 } = {}) {
    this.log(`touchDrag ${typeof from === 'string' ? from : JSON.stringify(from)} -> ${typeof to === 'string' ? to : JSON.stringify(to)}`);
    await this._needTouch('touchDrag');
    // the start is scrolled into view; the end is read after that, without scrolling again
    const a = await this._touchPoint(from);
    const b = await this._touchPoint(to, { scroll: false });
    const vp = this.page.viewport() ?? { width: 1280, height: 720 };
    const inView = (p) => p.x >= 0 && p.y >= 0 && p.x <= vp.width && p.y <= vp.height;
    if (!inView(a) || !inView(b)) this.fail(`touchDrag: both ends must be on screen in the ${vp.width}x${vp.height} viewport (from ${JSON.stringify(a)}, to ${JSON.stringify(b)})`);
    const touch = await this.page.touchscreen.touchStart(a.x, a.y);
    await sleep(Math.max(hold, press));
    for (let i = 1; i <= steps; i++) {
      await touch.move(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps);
      await sleep(12);
    }
    await sleep(hold);
    await touch.end();
    await sleep(60);
    await this.checkErrors();
  }

  /** Run code in the page: `await t.eval(() => document.title)`. */
  async eval(fn, ...args) { return this.page.evaluate(fn, ...args); }

  // ---- window.__ds shortcuts --------------------------------------------------------------------------------------

  async newGame(opts = {}) { this.log(`newGame ${short(opts)}`); await this.page.evaluate((o) => window.__ds.newGame(o), opts); await this.checkErrors(); }
  async navigate(screen, params) { this.log(`navigate ${screen}`); await this.page.evaluate((s, p) => window.__ds.navigate(s, p), screen, params); await this.checkErrors(); }
  async loadState(state) { this.log('loadState'); await this.page.evaluate((s) => window.__ds.loadState(s), state); await this.checkErrors(); }

  // ---- evidence ---------------------------------------------------------------------------------------------------

  /**
   * Save `NN-name.png` into the scenario folder and fail if the image is a single flat colour (black screen!)
   * unless `allowBlank`. `selector` crops to an element (e.g. 'canvas'). On an emulated device the image is scaled
   * to stay within 2000 px (`fullRes: true` keeps device pixels). Returns image stats.
   */
  async screenshot(name, { selector, allowBlank = false, fullRes = false } = {}) {
    await this.checkErrors();
    const file = `${String(++this.shotIndex).padStart(2, '0')}-${slug(name)}.png`;
    const path = join(this.outDir, file);
    let buf;
    if (selector) {
      const el = await this.page.$(selector);
      if (!el) this.fail(`screenshot: selector ${selector} not found`);
      try { buf = await el.screenshot({ path }); } finally { await el.dispose().catch(() => {}); }
    } else {
      // an emulated phone at @3 is 2532 px wide: scaled to stay readable (≤ 2000 px) unless `fullRes`
      const clip = fullRes ? null : readableClip(this.device);
      buf = await this.page.screenshot({ path, ...(clip ? { clip } : {}) });
    }
    const img = decodePng(Buffer.from(buf));
    const st = imageStats(img.data, { width: img.width, height: img.height });
    this.shots.push(file);
    this.log(`screenshot ${file} ${img.width}x${img.height} colors=${st.colors} meanLuma=${st.meanLuma.toFixed(3)}`);
    if (!allowBlank && st.colors <= 1) this.fail(`screenshot "${name}" is a single flat colour (${st.top[0]?.color}); rendering is probably broken (pass {allowBlank:true} if intended)`);
    return { file, width: img.width, height: img.height, colors: st.colors, meanLuma: st.meanLuma, contrast: st.contrast };
  }

  /** Fail if the first `canvas` (or `selector`) is blank or all one colour. */
  async assertCanvasPainted(selector = 'canvas') {
    const r = await this.page.evaluate((s) => {
      const c = document.querySelector(s);
      if (!c) return { missing: true };
      const w = c.width, h = c.height;
      const d = c.getContext('2d')?.getImageData(0, 0, w, h)?.data;
      if (!d) return { unreadable: true };
      const seen = new Set();
      for (let i = 0; i < d.length && seen.size < 3; i += 4) seen.add((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]);
      return { colors: seen.size };
    }, selector);
    if (r.missing) this.fail(`assertCanvasPainted: no element matches ${selector}`);
    if (r.unreadable) this.fail(`assertCanvasPainted: ${selector} has no 2d context to read`);
    if (r.colors <= 1) this.fail(`assertCanvasPainted: ${selector} is blank / a single colour`);
  }

  sleep(ms) { return sleep(ms); }

  /** Dump DOM, state, console and a screenshot into the scenario folder (called by the runner on failure). */
  async dumpFailure() {
    const w = (f, c) => { try { writeFileSync(join(this.outDir, f), c); } catch { /* best effort */ } };
    w('console.txt', this.sink.console.join('\n') + '\n');
    try { w('dom.html', await this.page.content()); } catch { /* page may be gone */ }
    try { w('state.json', JSON.stringify(await this.state(), null, 2)); } catch { /* no __ds */ }
    try { await this.page.screenshot({ path: join(this.outDir, 'failure.png') }); } catch { /* page may be gone */ }
  }

  async dumpFinal() {
    try { writeFileSync(join(this.outDir, 'state.json'), JSON.stringify(await this.state(), null, 2)); } catch { /* no __ds */ }
    writeFileSync(join(this.outDir, 'console.txt'), this.sink.console.join('\n') + '\n');
  }
}
