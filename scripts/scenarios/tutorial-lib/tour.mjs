// Helpers for the tutorial scenarios (ADR 0035): read the tour on screen, check that its card never covers its
// anchor and stays inside the 640×360 view, and walk a tour step by step.

/** The tour on screen: tour, step id / index, mode (info | task | skip | offer), and the card and spotlight in view px. */
export async function tourInfo(t) {
  return t.eval(() => {
    const layer = document.querySelector('[data-testid="tutorial-layer"]');
    if (!layer) return null;
    const root = document.querySelector('.ds-stage__ui');
    const base = root.getBoundingClientRect();
    const k = base.width / 640;
    const view = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: (r.left - base.left) / k, y: (r.top - base.top) / k, w: r.width / k, h: r.height / k };
    };
    const card = layer.querySelector('[data-testid="tutorial-card"], [data-testid="tutorial-offer"], [data-testid="tutorial-skip-prompt"]');
    const spot = layer.querySelector('.ds-tour__spot');
    return {
      tour: layer.dataset.tour,
      step: layer.dataset.step ?? null,
      index: layer.dataset.index !== undefined ? Number(layer.dataset.index) : null,
      mode: layer.dataset.mode,
      title: layer.querySelector('[data-testid="tutorial-title"]')?.textContent ?? null,
      card: view(card),
      // the spotlight's hole (its own box is the padded anchor)
      spot: view(spot),
      visible: card ? getComputedStyle(card).visibility === 'visible' && getComputedStyle(layer).visibility !== 'hidden' : false,
    };
  });
}

const EPS = 0.5;

/** Fail unless the card is visible, inside the view and clear of the spotlight. */
export async function assertCardPlaced(t, label) {
  // the card is placed after it is measured: give it a frame
  let info = null;
  for (let i = 0; i < 20; i++) {
    info = await tourInfo(t);
    if (info?.visible) break;
    await t.sleep(30);
  }
  t.assert(info && info.card && info.visible, `${label}: no visible tour card (${JSON.stringify(info)})`);
  const c = info.card;
  t.assert(c.x >= -EPS && c.y >= -EPS && c.x + c.w <= 640 + EPS && c.y + c.h <= 360 + EPS, `${label}: card leaves the view ${JSON.stringify(c)}`);
  if (info.spot) {
    const s = info.spot;
    const w = Math.min(c.x + c.w, s.x + s.w) - Math.max(c.x, s.x);
    const h = Math.min(c.y + c.h, s.y + s.h) - Math.max(c.y, s.y);
    t.assert(!(w > EPS && h > EPS), `${label}: card ${JSON.stringify(c)} covers its anchor ${JSON.stringify(s)}`);
  }
  return info;
}

/** Wait until the tour shows `step` (an id) or until no tour is shown (`step` null). */
export async function waitForStep(t, step, timeout = 5000) {
  const end = Date.now() + timeout;
  let info;
  while (Date.now() < end) {
    info = await tourInfo(t);
    if (step === null ? !info : info && info.step === step && info.mode !== 'skip') return info;
    await t.sleep(40);
  }
  t.fail(`tour step ${JSON.stringify(step)} not reached (now ${JSON.stringify(info)})`);
}

/**
 * Walk the tour on screen to its end: every card checked and photographed, Next pressed (`press(testid)` clicks or
 * taps), and each task handed to `tasks[stepId](info)` (which does the thing as a player) or, without one, done by
 * the tour's own Show me. Stops when the tour ends or another one takes its place.
 */
export async function walkTour(t, { press, tasks = {}, shots = true, prefix = '' } = {}) {
  const seen = [];
  let tour = null;
  for (let n = 0; n < 40; n++) {
    const info = await tourInfo(t);
    if (!info) return seen;
    // the next tour may start right behind this one (the map's last task opens a fight): that one is not walked here
    tour ??= info.tour;
    if (info.tour !== tour) return seen;
    if (info.mode === 'offer') {
      await assertCardPlaced(t, 'offer');
      await press('tutorial-offer-yes');
      await t.sleep(60);
      continue;
    }
    if (seen.includes(`${info.tour}/${info.step}`)) {
      // still on a step already handled: the screen is catching up
      await t.sleep(60);
      continue;
    }
    seen.push(`${info.tour}/${info.step}`);
    const placed = await assertCardPlaced(t, `${info.tour}/${info.step}`);
    if (shots) await t.screenshot(`${prefix}${info.tour}-${String(placed.index).padStart(2, '0')}-${info.step}`);
    if (info.mode === 'task') {
      const task = tasks[info.step];
      if (task) await task(info);
      else await press('tutorial-show-me');
    } else {
      await press('tutorial-next');
    }
    await t.sleep(80);
  }
  t.fail('tour did not end within 40 steps');
}
