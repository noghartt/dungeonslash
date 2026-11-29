// The shell at many window sizes (user report: the HUD ran off the right edge, "MENU" cut to "ME", and the game
// touched the window border). For each viewport: the game rect lies inside the window, the frame layer covers the
// window behind it, nothing of the UI leaves the 640×360 view (the run HUD with a crowded hero summary included);
// at an offset 2× layout and a fractional one, a drag-and-drop and a tooltip still land where the pointer is.
import { buildState, where } from './inventory-lib/fixture.mjs';
import { dragItem } from './inventory-lib/mouse.mjs';

export const description = 'shell: game + frame inside the window at every size; run HUD never clipped; drag and tooltip map the pointer at offset and fractional scales';
export const timeoutMs = 90000;

const SIZES = [
  [1280, 720],
  [1366, 768],
  [1440, 900],
  [1500, 860],
  [1920, 1080],
  [1024, 768],
  [800, 600],
  [390, 844],
];

async function layoutProblems(t, w, h) {
  return t.eval(() => {
    const out = [];
    const st = document.querySelector('[data-testid="stage"]').getBoundingClientRect();
    const ui = document.querySelector('[data-testid="ui-root"]').getBoundingClientRect();
    const fr = document.querySelector('[data-testid="stage-frame"]')?.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    const e = 0.5;
    if (st.left < -e || st.top < -e || st.right > vw + e || st.bottom > vh + e) out.push(`stage ${JSON.stringify(st)} leaves the ${vw}x${vh} window`);
    if (Math.abs(ui.width - st.width) > 1 || Math.abs(ui.height - st.height) > 1 || Math.abs(ui.left - st.left) > 1) out.push('the UI overlay is not scaled with the canvas');
    if (!fr) out.push('no frame layer');
    else if (fr.left > e || fr.top > e || fr.right < vw - e || fr.bottom < vh - e) out.push('the frame layer does not cover the window');
    for (const el of document.querySelectorAll('[data-testid="ui-root"] [data-testid]')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === 'hidden') continue;
      if (r.right > st.right + 1 || r.bottom > st.bottom + 1 || r.left < st.left - 1 || r.top < st.top - 1) out.push(`${el.dataset.testid} sticks out of the view`);
    }
    if (document.documentElement.scrollWidth > vw || document.documentElement.scrollHeight > vh) out.push('the page scrolls');
    return out;
  }).then((p) => p.map((s) => `${w}x${h}: ${s}`));
}

async function resize(t, w, h) {
  await t.page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
  await t.sleep(250);
}

export async function run(t) {
  t.step('every size: the run HUD (level map) with four wounds');
  await t.goto('/?fresh=1&seed=3&new=1&dungeon=ossuary');
  await t.waitForTestId('run-hud');
  await t.eval(() => {
    const s = structuredClone(window.__ds.state());
    ['fracture', 'infection', 'concussion', 'mangled'].forEach((type, i) => s.hero.body.wounds.push({ id: `w${i}`, type, part: 'left_arm', roomsUntreated: 0, treated: false }));
    window.__ds.loadState(s);
  });
  await t.waitForTestId('hud-settings');
  const problems = [];
  for (const [w, h] of SIZES) {
    await resize(t, w, h);
    problems.push(...(await layoutProblems(t, w, h)));
    const strip = await t.eval(() => {
      const s = document.querySelector('.run-hud__strip');
      return s ? { scroll: s.scrollWidth, client: s.clientWidth } : null;
    });
    if (!strip || strip.scroll > strip.client) problems.push(`${w}x${h}: the HUD strip overflows (${JSON.stringify(strip)})`);
  }
  await t.screenshot('hud-1500x860');
  t.assert(problems.length === 0, problems.join('; '));

  t.step('drag and tooltip at an offset 2× layout and at a fractional one');
  const { state, ids } = await buildState({ items: [{ key: 'scroll', baseId: 'scroll_ember_volley', x: 1, y: 7 }] });
  await t.loadState(state);
  await t.navigate('stash');
  await t.waitForScreen('stash');
  for (const [w, h, cell, x, y] of [
    [1500, 860, 'stash-cell-4-2', 4, 2],
    [1024, 768, 'stash-cell-7-5', 7, 5],
  ]) {
    await resize(t, w, h);
    const layout = await t.eval(() => ({ scale: window.__ds.stage.scale(), frame: document.querySelector('[data-testid="stage"]').dataset.frame }));
    t.log(`${w}x${h}: scale ${layout.scale}, frame band ${layout.frame}`);
    await t.waitForTestId(`inv-item-${ids.scroll}`);
    // grab the 1×2 scroll by its top cell: that cell lands on the target
    await dragItem(t, `inv-item-${ids.scroll}`, cell, { fromAt: [0.5, 0.25] });
    await t.waitFor((s) => {
      const at = where(s, ids.scroll);
      return at?.grid === 'stash' && at.x === x && at.y === y;
    }, { label: `the scroll dropped on ${cell} at ${w}x${h}` });
    await t.hover(`inv-item-${ids.scroll}`);
    await t.sleep(400);
    const tip = await t.eval((id) => {
      const tipEl = document.querySelector('.ds-tooltip');
      const item = document.querySelector(`[data-testid="inv-item-${id}"]`)?.getBoundingClientRect();
      const st = document.querySelector('[data-testid="stage"]').getBoundingClientRect();
      if (!tipEl || !item) return null;
      const r = tipEl.getBoundingClientRect();
      const gap = Math.max(0, r.left - item.right, item.left - r.right, r.top - item.bottom, item.top - r.bottom);
      return { inside: r.left >= st.left - 1 && r.right <= st.right + 1 && r.top >= st.top - 1 && r.bottom <= st.bottom + 1, gap, scale: st.width / 640 };
    }, ids.scroll);
    t.assert(tip !== null, `a tooltip shows on hover at ${w}x${h}`);
    t.assert(tip.inside, `the tooltip stays inside the view at ${w}x${h}`);
    t.assert(tip.gap <= 24 * tip.scale, `the tooltip sits next to the hovered item at ${w}x${h} (gap ${tip.gap.toFixed(1)} px)`);
    await t.screenshot(`stash-${w}x${h}`);
  }
}
