// The shell on phones and tablets (ADR 0027). For every device preset, in landscape and upright:
//  - the game rect lies inside the window AND inside the safe area (notch, home indicator), on whole device pixels;
//  - the frame layer covers the window, the UI overlay is scaled with the canvas, no UI element leaves the view;
//  - the page does not scroll (and cannot be scrolled);
//  - the rotate-your-device layer is up exactly on a phone held upright (and the stage is held meanwhile); "Play
//    upright" dismisses it; turning the device back brings the game back by itself;
//  - the fullscreen toggle, when offered, sits with its whole touch target outside the game rect, inside the
//    window; it enters and leaves fullscreen and tries the landscape lock; it is offered only where the device has
//    the Fullscreen API (not on iPhones, which get the Add-to-Home-Screen hint on the rotate layer instead) and
//    the page is not already a home-screen app;
//  - the rotate layer is a modal dialog: the game under it is inert, the focus is on a dialog action, the game's
//    shortcuts are deaf, and the focus returns when it leaves;
//  - the audio unlock under the browser's REAL autoplay policy (a second, gated browser): a finger down does not
//    start the context, lifting it does;
//  - visual-viewport events that change nothing (a toolbar sliding) neither repaint the frame nor lay out again;
//  - a hidden page is saved, its stage held and its audio suspended; a visible one runs and sounds again;
//  - the web app manifest, its icons and the home-screen metas are served.
// And as a player with a thumb: a new hunt is started by TAPPING through the title screen into the village; with the
// name field focused a shrinking window (an on-screen keyboard) does not squeeze the game, and the layout recovers.
import { launchBrowser, watchPage } from '../lib/browser.mjs';
import { DEVICES, applyDevice } from '../lib/devices.mjs';

export const description = 'mobile shell: every phone / tablet preset both ways up — game inside window + safe area, no scroll, rotate layer exactly when upright and small, a new hunt by taps';
export const timeoutMs = 150000;
export const device = 'iphone-landscape';

/** Landscape presets; `x-landscape` has an `x-portrait` twin. */
const LANDSCAPE = Object.keys(DEVICES).filter((n) => n.endsWith('-landscape'));
const PHONES = new Set(['iphone', 'iphone-max', 'iphone-se', 'android', 'android-dense']);

/** What the layout policy must give, computed here from the numbers alone (not from the page). */
function expected(d) {
  const s = { top: 0, right: 0, bottom: 0, left: 0, ...(d.safeArea ?? {}) };
  const fit = Math.min((d.width - s.left - s.right) / 640, (d.height - s.top - s.bottom) / 360);
  return { safe: s, fit, rotate: d.height > d.width && fit < 0.9 };
}

async function shellFacts(t) {
  return t.eval(() => {
    const rect = (q) => {
      const e = document.querySelector(`[data-testid="${q}"]`);
      if (!e) return null;
      const r = e.getBoundingClientRect();
      const cs = getComputedStyle(e);
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, shown: cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0 };
    };
    const st = rect('stage');
    const out = [];
    for (const el of document.querySelectorAll('[data-testid="ui-root"] [data-testid]')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === 'hidden') continue;
      if (r.right > st.right + 1 || r.bottom > st.bottom + 1 || r.left < st.left - 1 || r.top < st.top - 1) out.push(el.dataset.testid);
    }
    window.scrollTo(0, 80);
    const scrolled = { x: window.scrollX, y: window.scrollY, vvTop: window.visualViewport?.offsetTop ?? 0 };
    window.scrollTo(0, 0);
    const glyph = document.querySelector('[data-testid="shell-fullscreen"] canvas')?.getBoundingClientRect();
    return {
      vw: document.documentElement.clientWidth,
      vh: document.documentElement.clientHeight,
      scrollW: document.documentElement.scrollWidth,
      scrollH: document.documentElement.scrollHeight,
      scrolled,
      dpr: window.devicePixelRatio,
      coarse: matchMedia('(pointer: coarse)').matches,
      stage: st,
      ui: rect('ui-root'),
      frame: rect('stage-frame'),
      rotate: rect('shell-rotate'),
      fullscreen: rect('shell-fullscreen'),
      glyph: glyph ? { left: glyph.left, top: glyph.top, right: glyph.right, bottom: glyph.bottom } : null,
      sticking: out,
      layout: window.__ds.stage.layout(),
      paused: window.__ds.stage.paused(),
      shell: window.__ds.shell(),
      screen: window.__ds.screen(),
      inert: document.querySelector('[data-testid="stage"]').inert === true,
      focus: document.activeElement?.dataset?.testid ?? document.activeElement?.tagName ?? null,
      rotateFullscreen: rect('shell-rotate-fullscreen'),
      rotateHint: rect('shell-rotate-hint'),
    };
  });
}

/** Every shell invariant at the current device; returns the facts. */
async function checkShell(t, d, label) {
  const f = await shellFacts(t);
  const want = expected(d);
  const e = 0.51;
  const problems = [];
  const bad = (m) => problems.push(`${label}: ${m}`);
  if (Math.abs(f.vw - d.width) > 1 || Math.abs(f.vh - d.height) > 1) bad(`the window is ${f.vw}x${f.vh}, not ${d.width}x${d.height}`);
  if (!f.coarse) bad('the device has no coarse pointer (touch emulation is off)');
  const st = f.stage;
  // inside the window and the safe area
  if (st.left < want.safe.left - e || st.top < want.safe.top - e || st.right > d.width - want.safe.right + e || st.bottom > d.height - want.safe.bottom + e) {
    bad(`the game rect ${JSON.stringify([st.left, st.top, st.right, st.bottom])} leaves the safe area ${JSON.stringify(want.safe)} of ${d.width}x${d.height}`);
  }
  // as large as the policy says: never above the fit, and on a phone (compact) within 5 % of it
  const scale = st.width / 640;
  if (scale > want.fit + 1e-3) bad(`scale ${scale} is larger than the window holds (${want.fit})`);
  if (f.layout.compact && scale < want.fit / 1.05 - 0.026) bad(`compact scale ${scale} wastes the window (fit ${want.fit})`);
  if (Math.abs(f.layout.scale - scale) > 1e-3) bad(`stage.layout().scale ${f.layout.scale} is not the DOM scale ${scale}`);
  // (the browser reports layout in 1/64 CSS px: that much slack, in device px)
  for (const v of [st.left, st.top, st.width, st.height]) if (Math.abs(v * f.dpr - Math.round(v * f.dpr)) > f.dpr / 64 + 0.01) bad(`the game rect is off the device pixel grid (${v} css px @${f.dpr})`);
  // overlay scaled with the canvas, frame layer behind everything
  if (Math.abs(f.ui.width - st.width) > 1 || Math.abs(f.ui.height - st.height) > 1 || Math.abs(f.ui.left - st.left) > 1 || Math.abs(f.ui.top - st.top) > 1) bad('the UI overlay is not scaled with the canvas');
  if (!f.frame) bad('no frame layer');
  else if (f.frame.left > e || f.frame.top > e || f.frame.right < d.width - e || f.frame.bottom < d.height - e) bad('the frame layer does not cover the window');
  if (f.sticking.length) bad(`UI sticks out of the view: ${f.sticking.join(', ')}`);
  // the page does not scroll
  if (f.scrollW > f.vw || f.scrollH > f.vh) bad(`the page is scrollable (${f.scrollW}x${f.scrollH} in ${f.vw}x${f.vh})`);
  if (f.scrolled.x !== 0 || f.scrolled.y !== 0 || f.scrolled.vvTop !== 0) bad(`the page scrolled when asked to (${JSON.stringify(f.scrolled)})`);
  // the fullscreen toggle: its whole touch target outside the game, inside the window; the picture clear of the notch
  if (f.fullscreen?.shown) {
    const b = f.fullscreen;
    const g = f.glyph;
    if (b.left < -e || b.top < -e || b.right > d.width + e || b.bottom > d.height + e) bad(`the fullscreen toggle ${JSON.stringify([b.left, b.top, b.right, b.bottom])} leaves the window`);
    if (b.left < st.right - e && b.right > st.left + e && b.top < st.bottom - e && b.bottom > st.top + e) bad(`the fullscreen toggle's touch target ${JSON.stringify([b.left, b.top, b.right, b.bottom])} covers the game ${JSON.stringify([st.left, st.top, st.right, st.bottom])}`);
    if (!g) bad('the fullscreen toggle has no glyph');
    else if (g.left < want.safe.left - e || g.right > d.width - want.safe.right + e || g.top < want.safe.top - e) bad('the fullscreen glyph lies under the notch');
    if (b.width < 44 - e || b.height < 44 - e) bad(`the fullscreen toggle is a ${b.width}x${b.height} touch target`);
    if (d.fullscreen === false) bad('a device without the Fullscreen API is offered the fullscreen toggle');
    if (d.standalone) bad('a home-screen app is offered the fullscreen toggle');
  }
  // the rotate layer is modal: exactly then the game is inert and the focus is in the dialog
  if (f.inert !== f.shell.rotating) bad(`the stage is ${f.inert ? 'inert' : 'not inert'} with the rotate layer ${f.shell.rotating ? 'up' : 'down'}`);
  if (f.shell.rotating && !/^shell-rotate-/.test(String(f.focus))) bad(`the focus is on ${f.focus}, not on a dialog action`);
  if (f.shell.fullscreenOffered !== !!f.fullscreen?.shown) bad('__ds.shell().fullscreenOffered disagrees with the DOM');
  t.assert(problems.length === 0, problems.join('\n    '));
  t.log(`${label}: scale ${scale.toFixed(4)} (fit ${want.fit.toFixed(4)}), device px ${f.layout.device}, band ${f.layout.frame.band}, compact ${f.layout.compact}, rotate ${f.shell.rotating}, fullscreen toggle ${!!f.fullscreen?.shown}`);
  return { ...f, want, scale };
}

/**
 * The audio unlock where it can fail: a second browser WITH the autoplay gate (an AudioContext starts only inside a
 * user activation), a fresh page, and not one gesture before the one under test. Nothing here may run through
 * `page.evaluate` before the finger is lifted — puppeteer evaluates "as a user gesture", which would itself unlock
 * the page — so the page is read through CDP with `userGesture: false`.
 * A touch's `pointerdown` is no activation: the context exists but stands still while the finger is down. Lifting it
 * (`pointerup` / `touchend`) is one: the context must run without any further input.
 */
async function gatedUnlock(t) {
  const browser = await launchBrowser({ gatedAudio: true });
  try {
    const page = await browser.newPage();
    const sink = watchPage(page);
    await applyDevice(page, 'android-landscape');
    const cdp = await page.createCDPSession();
    const read = async (expression) => (await cdp.send('Runtime.evaluate', { expression, returnByValue: true, userGesture: false })).result.value;
    const until = async (expression, ms) => {
      for (const end = Date.now() + ms; Date.now() < end; await t.sleep(50)) if (await read(expression)) return true;
      return false;
    };
    await page.goto(`${t.baseUrl}/?fresh=1&seed=1`, { waitUntil: 'load' });
    t.assert(await until('!!(window.__ds && window.__ds.ready)', 15000), 'gated browser: the game is ready');
    // the gate is real: a context made now does not run, and the page has never been activated
    t.assert((await read('new AudioContext().state')) === 'suspended', 'gated browser: an AudioContext outside a gesture stays suspended');
    t.assert((await read('navigator.userActivation.hasBeenActive')) === false, 'gated browser: no user activation yet');
    t.assert((await read('window.__ds.audio().context')) === 'none', 'gated browser: the game has made no context before a gesture');
    // finger down on the wall beside the game, and held
    const touch = await page.touchscreen.touchStart(880, 380);
    await t.sleep(500);
    const held = await read('window.__ds.audio().context');
    t.assert(held !== 'running', `gated browser: the context runs (${held}) with the finger still down — the gate is not gating`);
    t.log(`gated unlock: finger down → context ${held}`);
    // finger up: the unlock must happen now, with no further input
    await touch.end();
    const ok = await until('window.__ds.audio().context === "running"', 8000);
    t.assert(ok, `gated browser: lifting the finger did not start the audio (context ${await read('window.__ds.audio().context')}) — the unlock must listen to touchend / pointerup / click, and keep listening`);
    t.log('gated unlock: finger up → context running');
    t.assert(sink.errors.length === 0, `gated browser: page errors: ${sink.errors.join('; ')}`);
  } finally {
    await browser.close();
  }
}

export async function run(t) {
  for (const name of LANDSCAPE) {
    const family = name.replace(/-landscape$/, '');
    const upright = `${family}-portrait`;
    const isPhone = PHONES.has(family);

    // ---- landscape: boot, look, start a hunt with a thumb ------------------------------------------------------
    t.step(`${name}: boot`);
    const d = await t.setDevice(name);
    await t.goto('/?fresh=1&seed=1');
    await t.waitForScreen('title');
    let f = await checkShell(t, d, `${name} title`);
    t.assert(!f.shell.rotating && !f.rotate?.shown, `${name}: no rotate layer in landscape`);
    t.assert(!f.paused, `${name}: the stage runs`);
    if (isPhone) t.assert(f.layout.compact, `${name}: a phone is a compact window`);
    if (d.fullscreen === false) t.assert(!f.shell.fullscreenOffered, `${name}: no fullscreen toggle without the Fullscreen API`);
    await t.screenshot(`${name}-title`);

    t.step(`${name}: a new hunt by taps`);
    await t.tap('title-new-game');
    await t.waitForTestId('newgame-name');
    await t.type('newgame-name', 'Thumb');
    if (name === 'iphone-landscape') {
      // an on-screen keyboard that shrinks the window (as on an older Android): the game is not squeezed while the
      // field has the focus…
      const before = (await shellFacts(t)).stage;
      await t.setDevice({ ...d, name: `${name}+keyboard`, height: 180 });
      await t.sleep(200);
      const typing = (await shellFacts(t)).stage;
      t.assert(Math.abs(typing.width - before.width) < 0.5 && Math.abs(typing.height - before.height) < 0.5, `the game keeps its size under the keyboard (${typing.width}x${typing.height} vs ${before.width}x${before.height})`);
      await t.screenshot(`${name}-keyboard`);
      // …when the field is left with the keyboard still up the layout follows the window, and when the keyboard is
      // gone it is what it was
      await t.eval(() => document.activeElement?.blur());
      await t.sleep(500);
      const squeezed = (await shellFacts(t)).stage;
      t.assert(squeezed.height <= 180.5, `after the field is left the layout is measured again (${squeezed.height} px tall in a 180 px window)`);
      await t.setDevice(name);
      await t.sleep(300);
      const after = (await shellFacts(t)).stage;
      t.assert(Math.abs(after.width - before.width) < 0.5 && Math.abs(after.left - before.left) < 0.5 && Math.abs(after.top - before.top) < 0.5, 'the layout is back when the keyboard is gone');
    }
    await t.tap('newgame-origin-hunter');
    await t.tap('newgame-begin');
    await t.waitForScreen('village', 20000);
    await t.assertState('the hunt was started by taps', (s) => s.hero?.name === 'Thumb' && s.hero.origin === 'hunter');
    await t.waitFor(async () => (await t.eval(() => window.__ds.loading())) === null, { label: 'the village is loaded', timeout: 20000 });
    f = await checkShell(t, d, `${name} village`);
    await t.screenshot(`${name}-village`);

    // ---- upright: the rotate layer on phones, the game on tablets ----------------------------------------------
    t.step(`${upright}: turned upright`);
    // something of the game has the focus: it must have it back when the rotate layer has come and gone
    const focused = await t.eval(() => {
      const b = document.querySelector('[data-testid="ui-root"] button:not(:disabled)');
      b?.focus();
      return document.activeElement?.dataset?.testid ?? null;
    });
    t.assert(focused, `${name}: a game button took the focus`);
    const u = await t.setDevice(upright);
    await t.sleep(250);
    f = await checkShell(t, u, `${upright} village`);
    t.assert(f.want.rotate === isPhone, `${upright}: the scenario expects the rotate layer on phones only`);
    t.assert(f.shell.rotating === f.want.rotate, `${upright}: rotate layer ${f.shell.rotating ? 'up' : 'not up'}, expected ${f.want.rotate} (fit ${f.want.fit.toFixed(3)})`);
    t.assert(!!f.rotate?.shown === f.want.rotate, `${upright}: the rotate layer's DOM is ${f.rotate?.shown ? 'shown' : 'hidden'}`);
    t.assert(f.paused === f.want.rotate, `${upright}: the stage is ${f.paused ? 'held' : 'running'}`);
    if (f.want.rotate) {
      t.assert(f.rotate.left <= 0.5 && f.rotate.top <= 0.5 && f.rotate.right >= u.width - 0.5 && f.rotate.bottom >= u.height - 0.5, `${upright}: the rotate layer covers the window`);
      t.assert(!f.fullscreen?.shown, `${upright}: the corner toggle hides under the rotate layer (the layer has its own button)`);
      const words = await t.eval(() => {
        const box = (q) => document.querySelector(`[data-testid="${q}"]`)?.getBoundingClientRect();
        const title = box('shell-rotate-title');
        const dismiss = box('shell-rotate-dismiss');
        return { title: title && { left: title.left, right: title.right, top: title.top }, dismiss: dismiss && { left: dismiss.left, right: dismiss.right, bottom: dismiss.bottom, height: dismiss.height }, text: document.querySelector('[data-testid="shell-rotate"]').textContent };
      });
      t.assert(/turn your device/i.test(words.text), `${upright}: the layer says what to do`);
      // what it offers depends on what the device can do: Fullscreen where the API exists (Android), the
      // Add-to-Home-Screen hint where it does not (an iPhone in Safari)
      const iphone = u.fullscreen === false;
      t.assert(!!f.rotateFullscreen?.shown === !iphone, `${upright}: the layer's Fullscreen button is ${f.rotateFullscreen?.shown ? 'shown' : 'hidden'} (Fullscreen API: ${!iphone})`);
      t.assert(!!f.rotateHint?.shown === iphone, `${upright}: the home-screen hint is ${f.rotateHint?.shown ? 'shown' : 'hidden'} (iPhone: ${iphone})`);
      t.assert(f.focus === (iphone ? 'shell-rotate-dismiss' : 'shell-rotate-fullscreen'), `${upright}: the focus is on the first dialog action (${f.focus})`);
      // the game's shortcuts are deaf under the dialog (I = equipment, C = hero sheet, T = tree, Escape = back)
      for (const key of ['i', 'c', 't', 'Escape']) await t.press(key);
      t.assert((await t.screen()) === 'village', `${upright}: a key reached the game under the rotate layer (screen ${await t.screen()})`);
      t.assert(/^shell-rotate-/.test(String(await t.eval(() => document.activeElement?.dataset?.testid))), `${upright}: the focus stays in the dialog`);
      t.assert(words.title.left >= 0 && words.title.right <= u.width && words.dismiss.left >= 0 && words.dismiss.right <= u.width && words.dismiss.bottom <= u.height, `${upright}: the words fit the window`);
      t.assert(words.dismiss.height >= 30, `${upright}: "Play upright" is a ${words.dismiss.height.toFixed(0)} px touch target`);
      // nothing moves while it is up
      const time = await t.eval(() => window.__ds.stage.timeMs());
      await t.sleep(150);
      t.assert((await t.eval(() => window.__ds.stage.timeMs())) === time, `${upright}: the stage stands still under the rotate layer`);
      await t.screenshot(`${upright}-rotate`);
      t.step(`${upright}: play upright anyway`);
      await t.tap('shell-rotate-dismiss');
      f = await checkShell(t, u, `${upright} dismissed`);
      t.assert(!f.shell.rotating && !f.rotate?.shown && !f.paused, `${upright}: "Play upright" takes the layer away and lets the stage run`);
      t.assert(f.focus === focused, `${upright}: the focus is back on ${focused} (it is on ${f.focus})`);
      // …and the keys work again
      await t.press('i');
      await t.waitForScreen('character');
      await t.press('i');
      await t.waitForScreen('village');
    }
    await t.screenshot(`${upright}-village`);

    t.step(`${name}: turned back`);
    await t.setDevice(name);
    await t.sleep(250);
    f = await checkShell(t, d, `${name} again`);
    t.assert(!f.shell.rotating && !f.paused, `${name}: back in landscape the game runs`);
    if (isPhone) {
      // …and turning it upright once more asks again (the dismissal lasted only while it stayed upright)
      await t.setDevice(upright);
      await t.sleep(250);
      t.assert((await shellFacts(t)).shell.rotating, `${upright}: upright again, asked again`);
      await t.setDevice(name);
      await t.sleep(250);
      t.assert(!(await shellFacts(t)).shell.rotating, `${name}: and gone again in landscape`);
    }
  }

  t.step('fullscreen: the corner toggle goes in and out (and asks for landscape)');
  await t.setDevice('android-landscape');
  await t.sleep(250);
  await t.eval(() => {
    // the lock only exists on Android: note that it was asked for, landscape, after fullscreen was entered
    window.__lock = [];
    const o = screen.orientation;
    if (o) o.lock = (kind) => { window.__lock.push(`${kind}:${document.fullscreenElement ? 'fullscreen' : 'windowed'}`); return Promise.reject(new DOMException('not on this device', 'NotSupportedError')); };
  });
  await t.tap('shell-fullscreen');
  await t.waitFor(() => t.eval(() => !!document.fullscreenElement), { label: 'the page is fullscreen' });
  await t.sleep(200);
  let fs = await t.eval(() => ({ pressed: document.querySelector('[data-testid="shell-fullscreen"]').getAttribute('aria-pressed'), lock: window.__lock }));
  t.assert(fs.pressed === 'true', 'the toggle shows "leave fullscreen"');
  t.assert(fs.lock.length === 1 && fs.lock[0] === 'landscape:fullscreen', `screen.orientation.lock('landscape') is tried once in fullscreen, a refusal is ignored (${JSON.stringify(fs.lock)})`);
  await checkShell(t, t.device, 'android-landscape fullscreen');
  await t.tap('shell-fullscreen');
  await t.waitFor(() => t.eval(() => !document.fullscreenElement), { label: 'the page left fullscreen' });
  await t.sleep(200);
  fs = await t.eval(() => ({ pressed: document.querySelector('[data-testid="shell-fullscreen"]').getAttribute('aria-pressed') }));
  t.assert(fs.pressed === 'false', 'the toggle shows "fullscreen" again');
  await checkShell(t, t.device, 'android-landscape windowed');

  t.step('the fullscreen toggle needs room for its whole touch target');
  // 640×440 @2: the game starts 40 px down. The 30 px picture would fit above it, the 44 px target would not.
  const tight = await t.setDevice({ name: 'tight', width: 640, height: 440, deviceScaleFactor: 2, userAgent: DEVICES['android-landscape'].userAgent });
  await t.sleep(250);
  let corner = await checkShell(t, tight, 'tight 640x440');
  t.assert(Math.abs(corner.stage.top - 40) < 0.5, `the game starts at y = 40 (${corner.stage.top})`);
  t.assert(!corner.shell.fullscreenOffered, 'no fullscreen toggle where its touch target would reach into the game');
  const roomy = await t.setDevice({ ...tight, name: 'roomy', height: 452 });
  await t.sleep(250);
  corner = await checkShell(t, roomy, 'roomy 640x452');
  t.assert(corner.shell.fullscreenOffered && corner.fullscreen.bottom <= corner.stage.top + 0.5, `with 46 px above the game the toggle is offered and ends above it (${corner.fullscreen?.bottom} vs ${corner.stage.top})`);

  t.step('installed to the home screen: nothing to offer');
  // an Android phone as a standalone app: no browser bars to get rid of, so no toggle; upright, no Fullscreen button
  const app = await t.setDevice({ ...DEVICES['android-landscape'], name: 'android-app-landscape', standalone: true });
  await t.goto('/?seed=1');
  corner = await checkShell(t, app, 'android app landscape');
  t.assert(await t.eval(() => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true), 'the page is a home-screen app');
  t.assert(!corner.shell.fullscreenOffered, 'a home-screen app is not offered fullscreen');
  const appUp = await t.setDevice({ ...DEVICES['android-portrait'], name: 'android-app-portrait', standalone: true });
  await t.sleep(250);
  corner = await checkShell(t, appUp, 'android app upright');
  t.assert(corner.shell.rotating && !corner.rotateFullscreen?.shown && !corner.rotateHint?.shown, 'upright as an app: the rotate layer with neither the Fullscreen button nor the home-screen hint');
  t.assert(corner.focus === 'shell-rotate-dismiss', 'the focus is on the one action left');
  // an iPhone from the home screen: no hint either (it already is where the hint points)
  const iosApp = await t.setDevice({ ...DEVICES['iphone-portrait'], name: 'iphone-app-portrait', standalone: true });
  await t.goto('/?seed=1');
  corner = await checkShell(t, iosApp, 'iphone app upright');
  t.assert(corner.shell.rotating && !corner.rotateFullscreen?.shown && !corner.rotateHint?.shown, 'an iPhone home-screen app upright: no Fullscreen button, no hint');
  await t.screenshot('iphone-app-portrait-rotate');
  // back to a browser tab on Android for the rest
  await t.setDevice('android-landscape');
  await t.goto('/?seed=1');
  await t.waitForScreen('title');
  await t.tap('title-continue');
  await t.waitForScreen('village', 20000);
  await t.waitFor(async () => (await t.eval(() => window.__ds.loading())) === null, { label: 'the village is loaded', timeout: 20000 });

  t.step('a sliding toolbar: visual-viewport scroll / resize events that change nothing cost nothing');
  const idle = await t.eval(async () => {
    let paints = 0;
    let layouts = 0;
    const put = CanvasRenderingContext2D.prototype.putImageData;
    CanvasRenderingContext2D.prototype.putImageData = function (...args) {
      if (this.canvas.dataset.testid === 'stage-frame') paints++;
      return put.apply(this, args);
    };
    const seen = new MutationObserver((records) => (layouts += records.length));
    for (const q of ['stage', 'stage-frame', 'ui-root']) seen.observe(document.querySelector(`[data-testid="${q}"]`), { attributes: true });
    for (let i = 0; i < 40; i++) {
      window.visualViewport.dispatchEvent(new Event('scroll'));
      window.visualViewport.dispatchEvent(new Event('resize'));
      await new Promise((r) => requestAnimationFrame(r));
    }
    await new Promise((r) => setTimeout(r, 200));
    seen.disconnect();
    CanvasRenderingContext2D.prototype.putImageData = put;
    return { paints, layouts };
  });
  t.assert(idle.paints === 0 && idle.layouts === 0, `80 visual-viewport events repainted the frame ${idle.paints}× and re-laid the stage out ${idle.layouts}×`);

  t.step('lifecycle: hidden = saved, held and silent; visible = running and sounding');
  // (this browser has no autoplay gate, so a running context proves nothing about the unlock: that is the next step)
  await t.tap('nav-settings');
  await t.waitFor(() => t.eval(() => window.__ds.audio().context === 'running'), { label: 'the audio context runs', timeout: 15000 });
  await t.eval(() => window.__ds.back());
  const visible = async (state) => t.eval((v) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => v === 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
  await t.eval(() => localStorage.removeItem('ds.save'));
  await visible('hidden');
  await t.waitFor(() => t.eval(() => window.__ds.audio().context === 'suspended'), { label: 'audio suspended while hidden' });
  let life = await t.eval(() => ({ paused: window.__ds.stage.paused(), saved: JSON.parse(localStorage.getItem('ds.save') ?? 'null')?.data?.hero?.name ?? null, time: window.__ds.stage.timeMs() }));
  t.assert(life.paused, 'the stage loop is held while the page is hidden');
  t.assert(life.saved === 'Thumb', `the game is saved when the page is hidden (saved hero: ${life.saved})`);
  await t.sleep(200);
  t.assert((await t.eval(() => window.__ds.stage.timeMs())) === life.time, 'nothing runs unseen');
  await visible('visible');
  await t.waitFor(() => t.eval(() => window.__ds.audio().context === 'running'), { label: 'audio resumed when visible' });
  await t.sleep(200);
  life = await t.eval(() => ({ paused: window.__ds.stage.paused(), time: window.__ds.stage.timeMs() }));
  t.assert(!life.paused && life.time > 0, 'the stage runs again');
  // hidden again before the resume above has settled, and the other way round: the last word counts
  await t.eval(() => {
    const set = (v) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => v === 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    set('hidden');
    set('visible');
    set('hidden');
  });
  await t.sleep(600);
  t.assert((await t.eval(() => window.__ds.audio().context)) === 'suspended', 'hidden → visible → hidden in one breath: the audio ends up suspended');
  await t.eval(() => {
    const set = (v) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => v === 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    set('visible');
    set('hidden');
    set('visible');
  });
  await t.sleep(600);
  t.assert((await t.eval(() => window.__ds.audio().context)) === 'running', 'visible → hidden → visible in one breath: the audio ends up running');

  t.step('audio unlock under the real autoplay policy: finger down is not enough, finger up is');
  await gatedUnlock(t);

  t.step('the page as a home-screen app: manifest and icons');
  const pwa = await t.eval(async () => {
    const href = document.querySelector('link[rel="manifest"]')?.getAttribute('href');
    const manifest = href ? await (await fetch(href)).json() : null;
    const icons = [];
    for (const icon of [...(manifest?.icons ?? []), { src: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href'), sizes: '180x180' }]) {
      const res = icon.src ? await fetch(icon.src) : null;
      const size = res?.ok ? await createImageBitmap(await res.blob()).then((b) => `${b.width}x${b.height}`) : 'missing';
      icons.push({ src: icon.src, sizes: icon.sizes, size });
    }
    const meta = (n) => document.querySelector(`meta[name="${n}"]`)?.getAttribute('content') ?? null;
    return { manifest, icons, viewport: meta('viewport'), capable: meta('apple-mobile-web-app-capable'), bar: meta('apple-mobile-web-app-status-bar-style'), theme: meta('theme-color') };
  });
  t.assert(pwa.manifest?.name === 'DungeonSlash' && pwa.manifest.display === 'fullscreen' && pwa.manifest.orientation === 'landscape', `the manifest: ${JSON.stringify(pwa.manifest)}`);
  t.assert(pwa.manifest.display_override?.includes('standalone'), 'the manifest falls back to standalone');
  for (const icon of pwa.icons) t.assert(icon.size === icon.sizes, `icon ${icon.src} is ${icon.size}, declared ${icon.sizes}`);
  t.assert(pwa.icons.length >= 4, 'icons at 192, 512 (any + maskable) and 180 (apple-touch-icon)');
  t.assert(/viewport-fit=cover/.test(pwa.viewport) && /user-scalable=no/.test(pwa.viewport), `the viewport meta: ${pwa.viewport}`);
  t.assert(pwa.capable === 'yes' && pwa.bar === 'black-translucent' && pwa.theme === pwa.manifest.theme_color, 'the home-screen metas');
}
