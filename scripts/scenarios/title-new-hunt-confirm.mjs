// Title: with a saved hunter, "New Hunt" asks before it replaces the save (playtest 2, #709); without one it does not.
export const description = 'New Hunt over an existing save needs a confirmation; keeping changes nothing; abandoning leads to creation';
export const timeoutMs = 60000;

export async function run(t) {
  t.step('no save: New Hunt opens the creation modal directly');
  await t.goto('/?fresh=1&seed=3');
  await t.waitForScreen('title');
  await t.click('title-new-game');
  await t.waitForTestId('newgame');
  t.assert(!(await t.exists('newgame-confirm')), 'no confirmation without a save');
  // every origin button keeps its text inside its border (playtest 3: "Gravedigger PER / LCK" spilled out)
  const spills = await t.eval(() =>
    [...document.querySelectorAll('[data-testid^="newgame-origin-"]')]
      .filter((b) => {
        const box = b.getBoundingClientRect();
        return b.scrollWidth > b.clientWidth || [...b.children].some((c) => c.getBoundingClientRect().right > box.right - 1 || c.getBoundingClientRect().left < box.left + 1);
      })
      .map((b) => b.getAttribute('data-testid')),
  );
  t.assert(spills.length === 0, `origin buttons whose text spills: ${spills.join(', ')}`);
  await t.hover('newgame-origin-gravedigger');
  await t.screenshot('origins');
  await t.click('newgame-cancel');

  t.step('with a save: Continue is the primary action and New Hunt asks first');
  await t.newGame({ seed: 3, origin: 'hunter', name: 'Kept' });
  await t.waitForScreen('village');
  await t.eval(() => window.__ds.game.quitToTitle());
  await t.waitForScreen('title');
  t.assert((await t.eval(() => document.querySelector('[data-testid="title-continue"]')?.className ?? '')).includes('ds-btn--primary'), 'Continue is primary');
  t.assert(!(await t.eval(() => document.querySelector('[data-testid="title-new-game"]')?.className ?? '')).includes('ds-btn--primary'), 'New Hunt is not primary');
  await t.click('title-new-game');
  await t.waitForTestId('newgame-confirm');
  t.assert(!(await t.exists('newgame')), 'the creation modal waits for the answer');
  t.assert((await t.text('newgame-confirm-text')).includes('Kept'), 'the confirmation names the hunter');
  await t.screenshot('confirm');

  t.step('keeping the hunter changes nothing');
  await t.click('newgame-confirm-keep');
  t.assert(!(await t.exists('newgame-confirm')) && !(await t.exists('newgame')), 'both modals closed');
  await t.assertState('the saved hunter is untouched', (s) => s.hero?.name === 'Kept' && s.hero?.origin === 'hunter');
  await t.click('title-new-game');
  await t.waitForTestId('newgame-confirm');
  await t.press('Escape');
  t.assert(!(await t.exists('newgame-confirm')), 'Escape keeps the hunter too');
  await t.assertState('still untouched', (s) => s.hero?.name === 'Kept');

  t.step('abandoning leads to creation, and only Begin replaces the save');
  await t.click('title-new-game');
  await t.click('newgame-confirm-abandon');
  await t.waitForTestId('newgame');
  await t.assertState('nothing replaced before Begin', (s) => s.hero?.name === 'Kept');
  await t.type('newgame-name', 'Fresh');
  await t.click('newgame-origin-occultist');
  await t.click('newgame-begin');
  await t.waitForScreen('village');
  await t.assertState('a new hunter replaced the old one', (s) => s.hero?.name === 'Fresh' && s.hero?.origin === 'occultist' && s.village.gold === 250);
  t.assert((await t.eval(() => window.__ds.errors.length)) === 0, 'no page errors');
}
