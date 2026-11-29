// The company on a phone (ADR 0030 on ADR 0027): the Company tab by taps (pick, re-order, hire), and a fight with
// three hirelings — everything inside the game, nothing cut, the plates clear of the deck.
import { buildCompany } from './company-lib/fixture.mjs';

export const description = 'phone: the Company tab and a fight with hirelings by touch, inside the screen';
export const device = 'iphone-landscape';
export const timeoutMs = 120000;

/** Every listed element lies inside the game rectangle (the stage's UI layer). */
async function assertInside(t, selector, label) {
  const out = await t.eval((sel) => {
    const host = document.querySelector('[data-testid="ui-root"]').getBoundingClientRect();
    return [...document.querySelectorAll(sel)]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && (r.left < host.left - 1 || r.top < host.top - 1 || r.right > host.right + 1 || r.bottom > host.bottom + 1);
      })
      .map((e) => e.dataset.testid ?? e.className);
  }, selector);
  t.assert(out.length === 0, `${label}: nothing hangs out of the game (${out.join(', ')})`);
}

export async function run(t) {
  t.step('Gravenhold with two hirelings: the tab by taps');
  const { state, members } = await buildCompany({ at: 'village', hire: 2, gold: 600 });
  await t.goto('/?fresh=1&seed=5');
  await t.loadState(state);
  await t.waitForScreen('village');
  await t.tap('village-company');
  await t.waitForScreen('character');
  await t.waitForTestId('company-tab');
  await assertInside(t, '[data-testid="company-tab"] button, [data-testid="company-tab"] [data-testid]', 'the Company tab');
  await t.screenshot('company-tab');
  // pick the other member, then move them in the line
  const other = members[1];
  await t.tap(`company-pick-${other.id}`);
  t.assert((await t.eval(() => document.querySelector('[data-testid="company-detail"]').dataset.id)) === other.id, 'a tap picks a hireling');
  const before = (await t.state()).party.order;
  const at = before.indexOf(other.id);
  await t.tap(at > 0 ? `company-up-${other.id}` : `company-down-${other.id}`);
  const after = (await t.state()).party.order;
  t.assert(after.indexOf(other.id) === (at > 0 ? at - 1 : 1), `a tap on an arrow moves them (${before.join(',')} -> ${after.join(',')})`);
  // the third is hired by a tap
  const offer = await t.eval(() => document.querySelector('[data-testid^="company-hire-"]')?.dataset.testid ?? null);
  t.assert(offer, 'an offer is left on the roster');
  await t.tap(offer);
  await t.assertState('a tap hires', (s) => s.party.members.length === 3);
  await assertInside(t, '[data-testid="company-tab"] button, [data-testid="company-tab"] [data-testid]', 'the full company');
  await t.screenshot('company-full');

  t.step('a fight with three hirelings on the phone');
  const fight = await buildCompany({ at: 'fight' });
  await t.loadState(fight.state);
  await t.waitForScreen('battle');
  await t.waitForTestId('battle-company');
  await t.eval(() => window.__ds.stage.advance(600));
  await assertInside(t, '[data-testid^="battle-ally-"]', 'the company plates');
  // the column ends above the deck and below the top strip
  const clear = await t.eval(() => {
    const deck = document.querySelector('[data-testid="battle-deck"]').getBoundingClientRect();
    const top = document.querySelector('[data-testid="battle-top"]').getBoundingClientRect();
    return [...document.querySelectorAll('[data-testid^="battle-ally-"]')].every((e) => {
      const r = e.getBoundingClientRect();
      return r.bottom <= deck.top + 1 && r.top >= top.bottom - 1;
    });
  });
  t.assert(clear, 'the column sits between the top strip and the deck');
  // a tap on a plate tells who it is (no hover on a phone)
  await t.tap(`battle-ally-${fight.members[0].id}`);
  await t.sleep(150);
  t.assert(await t.eval((name) => [...document.querySelectorAll('.ds-tooltip')].some((e) => e.textContent.includes(name)), fight.members[0].name), 'a tap on a plate shows its tooltip');
  await t.screenshot('battle');
}
