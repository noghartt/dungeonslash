// The company with a gamepad (ADR 0030 on ADR 0033): the village strip, the Company tab's line, arrows, detail and
// roster are all plain focusable buttons — the pad reaches each, A presses it, B leaves. No key handler of its own.
import { buildCompany } from './company-lib/fixture.mjs';
import { connectPad, focused, padGoto, press } from './pad-lib/pad.mjs';

export const description = 'gamepad: village strip → Company tab → pick, re-order, hire, dismiss (with its second press) → back';
export const timeoutMs = 90000;

export async function run(t) {
  t.step('Gravenhold with two hirelings; the pad opens the Company tab from the village strip');
  const { state, members } = await buildCompany({ at: 'village', hire: 2, gold: 600 });
  await t.goto('/?fresh=1&seed=5');
  await t.loadState(state);
  await t.waitForScreen('village');
  await connectPad(t);
  await press(t, 'down');
  // the strip hangs under the portrait in the hero panel: up to the portrait, down to the company
  await padGoto(t, 'village-hero-portrait');
  await press(t, 'down');
  t.assert((await focused(t))?.testid === 'village-company', 'down from the portrait is the company strip');
  await press(t, 'up');
  t.assert((await focused(t))?.testid === 'village-hero-portrait', 'and up leads back');
  await press(t, 'down');
  await press(t, 'a');
  await t.waitForScreen('character');
  await t.waitForTestId('company-tab');

  t.step('pick the second member, move them in the line');
  const other = members[1];
  await padGoto(t, `company-pick-${other.id}`);
  await press(t, 'a');
  t.assert((await t.eval(() => document.querySelector('[data-testid="company-detail"]').dataset.id)) === other.id, 'A on a row picks that hireling');
  const before = (await t.state()).party.order;
  const at = before.indexOf(other.id);
  const arrow = at > 0 ? `company-up-${other.id}` : `company-down-${other.id}`;
  await padGoto(t, arrow);
  await press(t, 'a');
  const after = (await t.state()).party.order;
  t.assert(after.indexOf(other.id) === (at > 0 ? at - 1 : 1), `A on an arrow moves them (${before.join(',')} -> ${after.join(',')})`);
  t.assert((await focused(t))?.ring, 'the focus ring is still on screen after the line re-rendered');
  await t.screenshot('pad-line');

  t.step('hire the third from the roster, then dismiss with two presses');
  const offer = await t.eval(() => document.querySelector('[data-testid^="company-hire-"]')?.dataset.testid ?? null);
  t.assert(offer, 'an offer is left on the roster');
  await padGoto(t, offer);
  await press(t, 'a');
  await t.assertState('A hires', (s) => s.party.members.length === 3);
  await padGoto(t, 'company-dismiss');
  await press(t, 'a');
  await t.assertState('one press dismisses nobody', (s) => s.party.members.length === 3);
  await t.waitForTestId('company-dismiss-confirm');
  await padGoto(t, 'company-dismiss-confirm');
  await press(t, 'a');
  await t.assertState('the second press does', (s) => s.party.members.length === 2);
  await t.screenshot('pad-company');

  t.step('B leaves the screen');
  await press(t, 'b');
  await t.waitForScreen('village');
}
