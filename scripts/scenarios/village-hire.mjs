// Hiring a company (ADR 0030), by clicks: the village strip, the Company tab (roster, detail, hire, the line and its
// arrows, dismiss), the Gate's wage warning, the march (wages paid), the party summary of the exploration strip,
// field care at a rest, and what the death and extraction screens say of the company. (Phones: company-phone.)
import { buildCompany } from './company-lib/fixture.mjs';

export const description = 'village: hire two hirelings, order the line, dismiss one, pay wages at the Gate, tend one at a rest';
export const timeoutMs = 120000;

const party = (s) => s.party?.members ?? [];

export async function run(t) {
  t.step('a new hero marches alone; three wait at the Gate');
  await t.goto('/?fresh=1&seed=5');
  await t.newGame({ seed: 5, origin: 'templar', name: 'Aldric' });
  await t.waitForScreen('village');
  await t.waitForTestId('village-company');
  t.assert((await t.text('village-company')).includes('3 for hire'), 'the village strip says who is for hire');
  await t.assertState('no company fields in a fresh save', (s) => !('party' in s) && !('roster' in s.village));
  await t.screenshot('village-alone');

  t.step('the Company tab: the roster, somebody looked at, somebody hired');
  await t.click('village-company');
  await t.waitForScreen('character');
  await t.waitForTestId('company-tab');
  t.assert((await t.eval(() => document.querySelector('[data-testid="company-tab"]').dataset.members)) === '0', 'nobody yet');
  const offers = await t.eval(() => [...document.querySelectorAll('[data-testid^="company-offer-"]')].map((e) => ({ id: e.dataset.testid.slice('company-offer-'.length), fee: Number(e.dataset.fee), classId: e.dataset.class })));
  t.assert(offers.length === 3 && new Set(offers.map((o) => o.classId)).size === 3, `three offers of three classes (${JSON.stringify(offers)})`);
  const byFee = [...offers].sort((a, b) => a.fee - b.fee);
  const [first, second, dear] = byFee;
  await t.click(`company-pick-${second.id}`);
  t.assert((await t.eval(() => document.querySelector('[data-testid="company-detail"]').dataset.kind)) === 'offer', 'an offer is shown in the detail column');
  for (const part of ['head', 'torso', 'armL', 'armR', 'legL', 'legR']) t.assert(await t.exists(`company-part-${part}`), `its ${part} is listed`);
  t.assert((await t.testIds()).some((id) => id.startsWith('company-kit-')) && (await t.testIds()).some((id) => id.startsWith('company-skill-')), 'kit and skills are listed');
  // the price that is not gold is said before signing: what the dungeon answers this hireling with
  const answer = await t.eval(() => ({ ...document.querySelector('[data-testid="company-answer"]').dataset, text: document.querySelector('[data-testid="company-answer"]').textContent }));
  t.assert(Number(answer.rooms) >= 40 && Number(answer.elite) >= Number(answer.rooms) && Number(answer.boss) > 0 && answer.text.includes(`${answer.rooms}% more to bring down`), `the hire screen says how much tougher enemies get (${answer.text})`);
  await t.screenshot('roster');
  const gold0 = (await t.state()).village.gold;
  await t.click('company-hire');
  await t.assertState('the fee left the Vault and the hireling is in the company', (s) => s.village.gold === gold0 - second.fee && party(s).length === 1 && party(s)[0].id === second.id);
  t.assert((await t.eval(() => document.querySelector('[data-testid="company-detail"]').dataset.kind)) === 'member', 'the detail column now shows a member');
  await t.click(`company-hire-${first.id}`);
  await t.assertState('a second one signed from the roster list', (s) => party(s).length === 2 && s.village.gold === gold0 - second.fee - first.fee);
  // the third is beyond the purse: the button says why and does nothing
  const dearDisabled = await t.eval((id) => document.querySelector(`[data-testid="company-hire-${id}"]`).disabled, dear.id);
  const afford = (await t.state()).village.gold >= dear.fee;
  t.assert(dearDisabled === !afford, `the third offer's button is ${afford ? 'live' : 'disabled'} by the purse`);
  await t.screenshot('two-hired');

  t.step('the line: arrows re-order it, the hero is one of its rows');
  const before = (await t.state()).party.order;
  t.assert(before.includes('hero') && before.length === 3, `a formation of three: ${before.join(',')}`);
  const heroAt = before.indexOf('hero');
  if (heroAt > 0) await t.click('company-up-hero');
  else await t.click('company-down-hero');
  const after = (await t.state()).party.order;
  t.assert(after.indexOf('hero') === (heroAt > 0 ? heroAt - 1 : 1), `the hero moved one rank (${before.join(',')} -> ${after.join(',')})`);
  const rows = await t.eval(() => [...document.querySelectorAll('[data-testid^="company-row-"]')].map((e) => `${e.dataset.rank}:${e.dataset.testid.slice('company-row-'.length)}`));
  t.assert(JSON.stringify(rows) === JSON.stringify(after.map((id, i) => `${i + 1}:${id}`)), `the rows show the formation (${rows.join(' ')})`);
  // the front and the back of the line cannot move further
  const last = after[after.length - 1];
  t.assert(await t.eval((id) => document.querySelector(`[data-testid="company-down-${id}"]`).disabled, last), 'the last of the line cannot step further back');
  t.assert(await t.eval((id) => document.querySelector(`[data-testid="company-up-${id}"]`).disabled, after[0]), 'the first of the line cannot step further forward');

  t.step('dismiss needs a second click, and then they are gone');
  await t.click(`company-pick-${first.id}`);
  await t.click('company-dismiss');
  await t.assertState('one click dismisses nobody', (s) => party(s).length === 2);
  await t.click('company-dismiss-confirm');
  await t.assertState('dismissed for good, nothing refunded', (s) => party(s).length === 1 && s.village.gold === gold0 - second.fee - first.fee && !s.party.order.includes(first.id));

  t.step('the village shows the company; the Gate names the wages and warns when the purse is short');
  await t.click('character-back');
  await t.waitForScreen('village');
  t.assert(await t.exists(`village-company-${second.id}`), 'the village strip shows the hireling');
  await t.screenshot('village-company');
  await t.click('village-building-gate');
  await t.waitForScreen('dungeon_select');
  t.assert((await t.text('dungeon_select-open-company')).includes('1/3'), 'the Gate counts the company');
  t.assert(!(await t.exists('dungeon_select-warning-company_unpaid')), 'paid: no wage warning');
  const poor = await t.state();
  const rich = structuredClone(poor);
  poor.village.gold = 0;
  await t.loadState(poor);
  await t.navigate('dungeon_select');
  await t.waitForTestId('dungeon_select-warning-company_unpaid');
  t.assert((await t.eval(() => document.querySelector('[data-testid="dungeon_select-warning-company_unpaid"]').dataset.severe)) === 'true', 'an empty purse: the unpaid wage is a severe warning');
  await t.screenshot('gate-unpaid');

  t.step('marching: wages are paid, the strip of the dungeon shows the company');
  await t.loadState(rich);
  await t.navigate('dungeon_select');
  await t.waitForScreen('dungeon_select');
  const goldAtGate = (await t.state()).village.gold;
  const wage = await t.eval(() => Number(/wages (\d+)g/.exec(document.querySelector('[data-testid="dungeon_select-open-company"]').textContent)?.[1]));
  t.assert(wage > 0, `the Gate names the wages (${wage})`);
  await t.click('dungeon_select-enter-ossuary');
  await t.clickIfPresent('dungeon_select-confirm-enter', { timeout: 1500 });
  await t.waitForScreen('level_map');
  await t.assertState('the wage left the Vault', (s) => s.village.gold === goldAtGate - wage && party(s).length === 1);
  await t.waitForTestId('hud-company');
  t.assert(await t.exists(`hud-company-${second.id}`), 'the exploration strip shows the hireling');
  await t.screenshot('map-with-company');
  await t.click('hud-company');
  await t.waitForTestId('company-tab');
  t.assert((await t.eval(() => document.querySelector('[data-testid="company-tab"]').dataset.inRun)) === 'true', 'in a run the tab knows it');
  t.assert(await t.exists('company-care'), 'field care replaces the roster');
  t.assert(await t.eval(() => document.querySelector('[data-testid="company-dismiss"]').disabled), 'nobody is dismissed in the dark');
  t.assert((await t.eval(() => document.querySelector('[data-testid="company-tab"]').dataset.canReorder)) === 'true', 'at the mouth of a level the line can still be ordered');

  t.step('a rest with a wounded hireling: a vial given from the Company tab mends them; the line can be ordered there');
  const { state, members } = await buildCompany({
    at: 'rest',
    hire: 2,
    edit: ({ state: s }) => {
      const hurt = s.party.members[0];
      hurt.parts.torso.hp = 2;
      hurt.stress = 40;
    },
  });
  await t.loadState(state);
  await t.waitForScreen('room');
  await t.waitForTestId('hud-company');
  await t.screenshot('rest-room');
  await t.click('hud-company');
  await t.waitForTestId('company-tab');
  const hurt = members[0];
  await t.click(`company-pick-${hurt.id}`);
  const hpBefore = await t.eval(() => Number(document.querySelector('[data-testid="company-part-torso"]').dataset.hp));
  t.assert(hpBefore === 2, `the wounded hireling's torso reads ${hpBefore}`);
  t.assert((await t.eval(() => document.querySelector('[data-testid="company-tab"]').dataset.canReorder)) === 'true', 'at a rest the line can be ordered');
  await t.screenshot('field-care');
  await t.waitForTestId('company-treat-blood_vial');
  const vials = (s) => JSON.stringify(s.hero.inventory).split('"blood_vial"').length - 1;
  const stacks = (s) => [...JSON.stringify(s.hero.inventory).matchAll(/"baseId":"blood_vial"[^}]*?"stack":(\d+)/g)].reduce((n, m) => n + Number(m[1]), 0);
  const had = stacks(await t.state());
  await t.click('company-treat-blood_vial');
  await t.assertState('a vial was spent on the hireling', (s) => stacks(s) === had - 1 && s.party.members.find((m) => m.id === hurt.id).parts.torso.hp > 2);
  t.assert((await t.text('company-message')).includes(hurt.name), 'the tab says what was done');
  void vials;

  t.step('the end screens say what became of the company');
  const fallen = await buildCompany({ at: 'dead' });
  await t.loadState(fallen.state);
  await t.waitForScreen('death');
  await t.waitForTestId('death-company');
  const fates = await t.eval(() => [...document.querySelectorAll('[data-testid^="death-company-"]')].map((e) => e.dataset.fate));
  t.assert(fates.length === 3 && fates.every((f) => f === 'escaped' || f === 'lost'), `a dead hero: each hireling got out or was lost (${fates.join(',')})`);
  await t.assertState('the summary and the company agree', (st) => st.lastRun.company.filter((c) => c.fate === 'escaped').length === (st.party?.members.length ?? 0));
  await t.screenshot('death-company');
  const home = await buildCompany({ at: 'extracted' });
  await t.loadState(home.state);
  await t.waitForScreen('extraction');
  await t.waitForTestId('extraction-company');
  t.assert((await t.eval(() => [...document.querySelectorAll('[data-testid^="extraction-company-"]')].map((e) => e.dataset.fate))).every((f) => f === 'returned'), 'an extraction brings them home');
  await t.screenshot('extraction-company');
  await t.click('extraction-return');
  await t.waitForScreen('village');
  await t.assertState('home: a new roster waits, the company is whole and counted an expedition', (st) => st.village.roster.rolledAt === st.meta.expeditions && st.party.members.length === 3 && st.party.members.every((m) => m.expeditions === 1));
}
