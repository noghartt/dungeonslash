// Glossary terms (ADR 0034), desktop: a stat on the character sheet → its tooltip → the lock fills → the mouse moves
// into the tooltip → an inner term opens a second level → a third → the pointer leaves and the stack closes; Shift
// locks at once; a term in plain text; the Codex: search, follow a term, see-also; the Codex from Settings.
export const description = 'glossary: nested term tooltips on the sheet (lock by delay and by Shift), codex search + links, codex from settings';
export const timeoutMs = 60000;

/** Centre of the first element matching a CSS selector, in page px (null when absent). */
async function centre(t, selector) {
  return t.eval((q) => {
    const e = document.querySelector(q);
    if (!e) return null;
    const r = e.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, selector);
}

async function moveTo(t, selector, steps = 8) {
  const p = await centre(t, selector);
  t.assert(p, `${selector} is on the page`);
  t.log(`mouse → ${selector}`);
  await t.page.mouse.move(p.x, p.y, { steps });
}

const locked = (t, level) => t.eval((l) => document.querySelector(`[data-tip-level="${l}"]`)?.getAttribute('data-locked') === 'true', level);
const levels = (t) => t.eval(() => document.querySelectorAll('.ds-tooltip-layer [data-tip-level]').length);

export async function run(t) {
  t.step('a hunter on the character sheet');
  await t.goto('/?fresh=1&seed=7&new=1&origin=hunter&name=Vesna');
  await t.waitForPhase('village');
  await t.navigate('character', { tab: 'sheet' });
  await t.waitForTestId('character-sheet');

  t.step('hover Dodge: its tooltip explains it with terms, then locks');
  await moveTo(t, '[data-testid="sheet-stat-dodge"]');
  await t.waitForTestId('tooltip');
  await t.waitFor(async () => (await t.eval(() => !!document.querySelector('[data-testid="tooltip"] [data-testid="term-stat_accuracy"]'))), { label: 'accuracy term inside the dodge tooltip' });
  await t.assert(!(await locked(t, 0)), 'not locked at once');
  await t.screenshot('dodge-filling');
  await t.waitFor(() => locked(t, 0), { label: 'locked after the delay', timeout: 2000 });
  await t.screenshot('dodge-locked');

  t.step('move into the tooltip and hover an inner term: a second level');
  await moveTo(t, '[data-tip-level="0"] [data-testid="term-stat_accuracy"]', 12);
  await t.waitForTestId('tooltip-1');
  const second = await t.text('tooltip-1');
  await t.assert(/Accuracy/.test(second) && /Perception/.test(second), `second level explains accuracy (got "${second.slice(0, 80)}")`);
  await t.assert((await t.text('tooltip')).includes('Dodge'), 'the first level is still open');
  await t.waitFor(() => locked(t, 1), { label: 'second level locks', timeout: 2000 });
  await t.screenshot('second-level');

  t.step('a third level from inside the second');
  await moveTo(t, '[data-tip-level="1"] [data-testid="term-attr_per"]', 12);
  await t.waitForTestId('tooltip-2');
  await t.assert((await t.text('tooltip-2')).includes('Perception'), 'third level is Perception');
  await t.assert((await levels(t)) === 3, 'three levels open');
  await t.screenshot('third-level');

  t.step('back into the first level: the levels above it close');
  await t.waitFor(() => locked(t, 2), { label: 'third level locks', timeout: 2000 });
  const firstBox = await t.eval(() => {
    const r = document.querySelector('[data-tip-level="0"] .ds-tooltip__title').getBoundingClientRect();
    return { x: r.left + 4, y: r.top + r.height / 2 };
  });
  await t.page.mouse.move(firstBox.x, firstBox.y, { steps: 10 });
  await t.waitFor(async () => (await levels(t)) === 1, { label: 'only the first level stays', timeout: 2000 });

  t.step('leave everything: the stack closes');
  await t.page.mouse.move(5, 5, { steps: 6 });
  await t.waitFor(async () => (await levels(t)) === 0, { label: 'all closed', timeout: 2000 });

  t.step('Shift locks at once');
  await moveTo(t, '[data-testid="sheet-stat-critChance"]');
  await t.waitForTestId('tooltip');
  await t.waitFor(async () => t.eval(() => !!document.querySelector('[data-testid="tooltip"] .ds-term')), { label: 'terms in the crit tooltip' });
  await t.press('Shift');
  await t.assert(await locked(t, 0), 'locked by Shift');
  await t.page.mouse.move(5, 5, { steps: 4 });
  await t.waitFor(async () => (await levels(t)) === 0, { label: 'closed after leaving', timeout: 2000 });

  t.step('the attribute tooltip lists what it drives as terms');
  await moveTo(t, '[data-testid="sheet-stat-AGI"]');
  await t.waitFor(async () => t.eval(() => !!document.querySelector('[data-testid="tooltip"] [data-testid="term-stat_dodge"]')), { label: 'agility drives dodge' });
  await t.screenshot('agility');
  await t.page.mouse.move(5, 5, { steps: 4 });

  t.step('Codex: search, follow a term, see also');
  await t.click('character-tab-codex');
  await t.waitForTestId('codex');
  await t.type('codex-search', 'death door');
  await t.waitFor(async () => (await t.text('codex-title')).includes("Death's Door"), { label: "search finds Death's Door" });
  await t.screenshot('codex-search');
  await t.click('codex-body');
  // the body's terms lead to their entries
  await t.withHandle('codex-body', async (h) => {
    const term = await h.$('[data-testid="term-stat_deathblow_resist"]');
    t.assert(term, 'deathblow term in the body');
    await term.click();
    await term.dispose();
  });
  await t.waitFor(async () => (await t.text('codex-title')).includes('Deathblow'), { label: 'term click opens its entry' });
  await t.type('codex-search', '');
  await t.click('codex-entry-stress');
  await t.waitFor(async () => (await t.text('codex-title')) === 'Stress', { label: 'stress entry' });
  await t.click('codex-see-resolve');
  await t.waitFor(async () => (await t.text('codex-title')).includes('Resolve'), { label: 'see-also link' });
  await t.type('codex-search', 'zzzqx');
  await t.waitForTestId('codex-none');
  await t.screenshot('codex-none');

  t.step('the Codex from Settings');
  await t.navigate('settings');
  await t.waitForScreen('settings');
  await t.click('settings-codex');
  await t.waitForTestId('codex-window');
  await t.click('codex-entry-atb');
  await t.waitFor(async () => (await t.text('codex-title')).includes('Turn order'), { label: 'ATB entry in the window' });
  await t.screenshot('codex-window');
  await t.press('Escape');
  await t.waitFor(async () => !(await t.exists('codex-window')), { label: 'window closes on Back' });
}
