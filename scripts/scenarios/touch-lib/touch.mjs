// Touch input for the mobile scenarios: a phone of its own (setViewport with touch) and real finger events through
// CDP `Input.dispatchTouchEvent` (pointerType 'touch' in the page, compat mouse events and clicks as a browser makes
// them). Not a scenario (lives in a sub-folder so the e2e runner skips it). Targets are data-testids or {x, y} page
// points; `at: [fx, fy]` picks a point inside an element (fractions of its box).
//
// `phone(t)` also fences the mouse and the keyboard off: any `t.page.mouse.*` / `t.page.keyboard.*` call fails the
// scenario, except inside `allowKeyboard(t, fn)` (typing the hero's name on the on-screen keyboard).

/** A landscape phone (iPhone 12/13/14 class: 844×390 CSS px at 3×). */
export const PHONE = { width: 844, height: 390, deviceScaleFactor: 3, isMobile: true, hasTouch: true, isLandscape: true };

export async function phone(t, viewport = PHONE) {
  await t.page.setViewport(viewport);
  fence(t);
  return viewport;
}

function fence(t) {
  if (t._touchFenced) return;
  t._touchFenced = true;
  t._keyboardOk = false;
  for (const name of ['move', 'down', 'up', 'click', 'wheel', 'drag', 'dragAndDrop']) {
    if (typeof t.page.mouse[name] !== 'function') continue;
    t.page.mouse[name] = async () => {
      throw new Error(`touch scenario used the mouse (mouse.${name}); use the touch-lib helpers`);
    };
  }
  for (const name of ['down', 'up', 'press', 'type', 'sendCharacter']) {
    const real = t.page.keyboard[name].bind(t.page.keyboard);
    t.page.keyboard[name] = async (...args) => {
      if (!t._keyboardOk) throw new Error(`touch scenario used the keyboard (keyboard.${name}) outside allowKeyboard()`);
      return real(...args);
    };
  }
}

/** Run `fn` with the keyboard allowed (the on-screen keyboard of a text field). */
export async function allowKeyboard(t, fn) {
  t._keyboardOk = true;
  try {
    return await fn();
  } finally {
    t._keyboardOk = false;
  }
}

async function cdp(t) {
  if (!t._touchCdp) t._touchCdp = await t.page.createCDPSession();
  return t._touchCdp;
}

/** Page point of a target: a test id (centre, or `at` fractions of its box) or {x, y}. */
export async function point(t, target, at = [0.5, 0.5]) {
  if (typeof target !== 'string') return { x: target.x, y: target.y };
  const b = await t.box(target, { block: 'nearest' });
  return { x: b.x + b.width * at[0], y: b.y + b.height * at[1] };
}

// radius: a fingertip's contact (Chrome's touch adjustment may snap a tap to a nearby control); `r` overrides it
const finger = (p, id = 0) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, id, radiusX: p.r ?? 4, radiusY: p.r ?? 4, force: 1 });

/** Raw touch events: `points` are the fingers on the glass after the event (CDP diffs them: missing ones lift). */
export async function touch(t, type, points) {
  const s = await cdp(t);
  await s.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p) => finger(p, p.id ?? 0)) });
}

export async function tap(t, target, { at, hold = 60, radius } = {}) {
  const p = await point(t, target, at);
  t.log(`tap ${typeof target === 'string' ? target : JSON.stringify(p)}`);
  await touch(t, 'touchStart', [radius !== undefined ? { ...p, r: radius } : p]);
  await t.sleep(hold);
  await touch(t, 'touchEnd', []);
  await t.sleep(80);
  await t.checkErrors();
  return p;
}

export async function longPress(t, target, { at, ms = 700 } = {}) {
  const p = await point(t, target, at);
  t.log(`long press ${typeof target === 'string' ? target : JSON.stringify(p)}`);
  await touch(t, 'touchStart', [p]);
  await t.sleep(ms);
  await touch(t, 'touchEnd', []);
  await t.sleep(80);
  await t.checkErrors();
  return p;
}

/**
 * One finger down on `from`, moved in `steps` to `to`, lifted. `during(fingerPoint)` runs while the finger is down
 * at the end point (a second finger, a screenshot); `holdAtEnd` waits before lifting.
 */
export async function touchDrag(t, from, to, { at, toAt, steps = 12, during, beforeMove } = {}) {
  const a = await point(t, from, at);
  t.log(`touch drag ${typeof from === 'string' ? from : JSON.stringify(a)} -> ${typeof to === 'string' ? to : JSON.stringify(to)}`);
  await touch(t, 'touchStart', [a]);
  await t.sleep(40);
  // past the slop first (so the drag starts before the long press could)
  await touch(t, 'touchMove', [{ x: a.x, y: a.y - 12 }]);
  await t.sleep(30);
  if (beforeMove) await beforeMove({ x: a.x, y: a.y - 12 });
  const b = await point(t, to, toAt);
  for (let i = 1; i <= steps; i++) {
    const p = { x: a.x + ((b.x - a.x) * i) / steps, y: a.y - 12 + ((b.y - (a.y - 12)) * i) / steps };
    await touch(t, 'touchMove', [p]);
    await t.sleep(16);
  }
  await t.sleep(60);
  if (during) await during(b);
  await touch(t, 'touchEnd', []);
  await t.sleep(80);
  await t.checkErrors();
  return b;
}

/** While finger 0 rests at `held`, a second finger taps `target` (finger 0 stays down). */
export async function secondFingerTap(t, held, target, { at } = {}) {
  const p = await point(t, target, at);
  t.log(`second finger tap ${typeof target === 'string' ? target : JSON.stringify(p)}`);
  await touch(t, 'touchStart', [{ ...held, id: 0 }, { ...p, id: 1 }]);
  await t.sleep(60);
  // lift finger 1 only: a move that lists finger 0 alone
  await touch(t, 'touchMove', [{ ...held, id: 0 }]);
  await t.sleep(60);
  await t.checkErrors();
}

/** Two fingers around `centre` (page px), spread from `d0` to `d1` px apart (horizontal), optionally panning by `pan`. */
export async function pinch(t, centre, d0, d1, { steps = 10, pan = { x: 0, y: 0 } } = {}) {
  t.log(`pinch ${d0} -> ${d1} px at ${Math.round(centre.x)},${Math.round(centre.y)}`);
  const at = (d, c) => [
    { x: c.x - d / 2, y: c.y, id: 0 },
    { x: c.x + d / 2, y: c.y, id: 1 },
  ];
  await touch(t, 'touchStart', [at(d0, centre)[0]]);
  await t.sleep(30);
  await touch(t, 'touchStart', at(d0, centre));
  await t.sleep(30);
  for (let i = 1; i <= steps; i++) {
    const d = d0 + ((d1 - d0) * i) / steps;
    const c = { x: centre.x + (pan.x * i) / steps, y: centre.y + (pan.y * i) / steps };
    await touch(t, 'touchMove', at(d, c));
    await t.sleep(20);
  }
  await t.sleep(40);
  await touch(t, 'touchEnd', []);
  await t.sleep(80);
  await t.checkErrors();
}

/** Type into a field the way a phone does: tap it, then the on-screen keyboard. */
export async function typeInto(t, testid, text) {
  await tap(t, testid);
  await allowKeyboard(t, async () => {
    await t.page.evaluate((q) => {
      const el = document.querySelector(q);
      if (el) el.select?.();
    }, `[data-testid="${testid}"]`);
    await t.page.keyboard.type(text, { delay: 5 });
  });
  await t.checkErrors();
}

/** The tooltip currently shown: { shown, touch, rect (page px) } — for the "not under the finger" check. */
export async function tooltipBox(t) {
  return t.eval(() => {
    const el = document.querySelector('[data-testid="tooltip"]');
    if (!el || getComputedStyle(el).visibility === 'hidden') return { shown: false };
    const r = el.getBoundingClientRect();
    return { shown: true, touch: el.dataset.touch === 'true', rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } };
  });
}

/** Is a page point inside a rect (with a margin)? */
export const covers = (rect, p, m = 0) => p.x >= rect.left - m && p.x <= rect.right + m && p.y >= rect.top - m && p.y <= rect.bottom + m;
