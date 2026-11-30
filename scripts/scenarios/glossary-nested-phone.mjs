// Glossary terms (ADR 0034) by touch on a phone: a tap on a stat shows its tooltip already locked; a tap on a term
// inside it opens the next level, and inside that the next; a tap on an open term closes its levels; any other tap
// goes through the boxes (as touch tooltips always did) and closes the stack. In the Codex a tapped term opens its entry.
export const description = 'glossary (phone): tap a stat, tap terms in the tooltip for nested levels, tap outside closes, codex term taps';
export const device = 'iphone-landscape';
export const timeoutMs = 60000;

async function centre(t, selector) {
  const p = await t.eval((q) => {
    const e = document.querySelector(q);
    if (!e) return null;
    const r = e.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, selector);
  t.assert(p, `${selector} is on the page`);
  return p;
}

const levels = (t) => t.eval(() => document.querySelectorAll('.ds-tooltip-layer [data-tip-level]').length);
const locked = (t, level) => t.eval((l) => document.querySelector(`[data-tip-level="${l}"]`)?.getAttribute('data-locked') === 'true', level);

export async function run(t) {
  t.step('a hunter on the character sheet');
  await t.goto('/?fresh=1&seed=7&new=1&origin=hunter&name=Vesna');
  await t.waitForPhase('village');
  await t.navigate('character', { tab: 'sheet' });
  await t.waitForTestId('character-sheet');

  t.step('tap Dodge: its tooltip opens locked');
  await t.tap('sheet-stat-dodge');
  await t.waitForTestId('tooltip');
  await t.waitFor(() => locked(t, 0), { label: 'a finger’s tip is locked at once', timeout: 1500 });
  await t.screenshot('dodge-tapped');

  t.step('tap a term inside: the second level');
  await t.tap(await centre(t, '[data-tip-level="0"] [data-testid="term-stat_accuracy"]'));
  await t.waitForTestId('tooltip-1');
  await t.assert((await t.text('tooltip-1')).includes('Accuracy'), 'second level is Accuracy');
  await t.assert((await t.text('tooltip')).includes('Dodge'), 'the first level stays');

  t.step('tap a term in the second level: the third');
  await t.tap(await centre(t, '[data-tip-level="1"] [data-testid="term-attr_per"]'));
  await t.waitForTestId('tooltip-2');
  await t.assert((await levels(t)) === 3, 'three levels');
  await t.screenshot('third-level');

  t.step('a tap on a term that is open closes its level and those above it');
  await t.tap(await centre(t, '[data-tip-level="0"] [data-testid="term-stat_accuracy"]'));
  await t.waitFor(async () => (await levels(t)) === 1, { label: 'only the first level', timeout: 1500 });

  t.step('a tap on the box but not on a term goes through: the Dodge stack is gone');
  const title = await centre(t, '[data-tip-level="0"] .ds-tooltip__title');
  await t.tap({ x: title.x, y: title.y });
  await t.waitFor(async () => (await levels(t)) <= 1 && !(await t.eval(() => document.querySelector('[data-tip-level="0"]')?.textContent?.startsWith('Dodge'))), { label: 'dodge stack closed', timeout: 1500 });

  t.step('a tap outside closes everything');
  await t.tap('character-name');
  await t.waitFor(async () => (await levels(t)) === 0, { label: 'closed', timeout: 1500 });

  t.step('the Codex: a tapped term opens its entry');
  await t.tap('character-tab-codex');
  await t.waitForTestId('codex');
  await t.tap('codex-entry-atb');
  await t.waitFor(async () => (await t.text('codex-title')).includes('Turn order'), { label: 'ATB entry' });
  await t.tap(await centre(t, '[data-testid="codex-body"] [data-testid="term-stat_speed"]'));
  await t.waitFor(async () => (await t.text('codex-title')) === 'Speed', { label: 'speed entry by a tap' });
  await t.assert((await levels(t)) === 0, 'no tooltip left behind');
  await t.screenshot('codex-phone');
}
