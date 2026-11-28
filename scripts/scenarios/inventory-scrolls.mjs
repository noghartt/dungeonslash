// Prepared scroll slots beyond the hero's `scrollSlots` stat are SEALED (coordinator #476): the scroll stays, the
// slot shows the seal and says why; the hero can still unprepare it by hand.
import { buildState, where } from './inventory-lib/fixture.mjs';
import { rightClick } from './inventory-lib/mouse.mjs';

export const description = 'scroll slots: a slot past the scrollSlots stat is sealed with its reason, and can be unprepared';
export const timeoutMs = 45000;

export async function run(t) {
  t.step('occultist (2 slots) with a third scroll still prepared in slot 3');
  const { state, ids } = await buildState({
    origin: 'occultist',
    edit: ({ hero, items, ctx, ids }) => {
      const extra = items.createItem('scroll_rime_shard', ctx);
      hero.inventory.scrolls.push(extra);
      ids.extra = extra.id;
    },
  });
  await t.goto('/?fresh=1&seed=1');
  await t.loadState(state);
  await t.navigate('stash');
  await t.waitForTestId('scroll-slot-2');
  const states = await t.eval(() => [0, 1, 2].map((i) => document.querySelector(`[data-testid="scroll-slot-${i}"]`)?.getAttribute('data-state')));
  t.assert(states[0] !== 'sealed' && states[1] !== 'sealed' && states[2] === 'sealed', `slots 0,1 open and 2 sealed, got ${states.join(',')}`);

  t.step('the tooltip names the seal');
  await t.hover(`inv-item-${ids.extra}`);
  await t.waitForTestId('item-tooltip-warning');
  const text = await t.text('item-tooltip-warning');
  t.assert(/Sealed/.test(text) && /2 scroll slots/.test(text), `seal reason, got "${text}"`);
  // what the spell does (sim/combat describeSpell), with this sealed slot's unmet requirement
  await t.waitForTestId('item-tooltip-spell');
  const spell = await t.eval(() => {
    const box = document.querySelector('[data-testid="item-tooltip-spell"]');
    return { effects: box.querySelectorAll('.inv-tip__spell-effect').length, unmet: [...box.querySelectorAll('[data-met="false"]')].map((e) => e.textContent) };
  });
  t.log(`spell tooltip: ${JSON.stringify(spell)}`);
  t.assert(spell.effects > 0, 'the scroll tooltip says what the spell does');
  t.assert(spell.unmet.some((x) => /slot/i.test(x)), 'the sealed copy shows its unmet slot requirement');
  await t.screenshot('sealed-slot');

  t.step('unprepare it by hand: the scroll goes back to the bags, nothing is lost');
  await rightClick(t, `inv-item-${ids.extra}`);
  await t.click('inv-menu-unprepare');
  await t.waitFor((s) => where(s, ids.extra)?.grid !== undefined && !s.hero.inventory.scrolls.some((x) => x?.id === ids.extra), { label: 'scroll unprepared into a grid' });

  t.step('a concussed hunter: the seal names the wound behind the lost Intellect, and lifts when it heals');
  const hunter = await buildState({
    origin: 'hunter',
    edit: ({ hero, items, body, ctx, ids }) => {
      const scroll = items.createItem('scroll_ember_volley', ctx);
      hero.inventory.scrolls[0] = scroll;
      ids.scroll = scroll.id;
      body.addWound(hero.body, 'concussion', ctx, { part: 'head' });
    },
  });
  await t.loadState(hunter.state);
  await t.navigate('stash');
  await t.waitForTestId(`inv-item-${hunter.ids.scroll}`);
  t.assert((await t.eval(() => document.querySelector('[data-testid="scroll-slot-0"]')?.getAttribute('data-state'))) === 'sealed', 'concussion seals the only slot');
  await t.hover(`inv-item-${hunter.ids.scroll}`);
  await t.waitForTestId('item-tooltip-warning');
  const why = await t.text('item-tooltip-warning');
  t.assert(/Concussion/.test(why), `the seal must name the concussion, got "${why}"`);
  await t.screenshot('sealed-by-concussion');
  const healed = await t.state();
  healed.hero.body.wounds = healed.hero.body.wounds.filter((w) => w.type !== 'concussion');
  await t.loadState(healed);
  await t.navigate('stash');
  await t.waitForTestId(`inv-item-${hunter.ids.scroll}`);
  await t.waitFor(async () => (await t.eval(() => document.querySelector('[data-testid="scroll-slot-0"]')?.getAttribute('data-state'))) === 'full', { label: 'slot unsealed after recovery' });

  t.step('a concussed occultist (INT 14 → 12, 2 → 1 slots): the seal on slot 2 still names the concussion');
  const occ = await buildState({
    origin: 'occultist',
    edit: ({ hero, body, ctx, ids }) => {
      body.addWound(hero.body, 'concussion', ctx, { part: 'head' });
      ids.second = hero.inventory.scrolls[1].id;
    },
  });
  await t.loadState(occ.state);
  await t.navigate('stash');
  await t.waitForTestId(`inv-item-${occ.ids.second}`);
  const occStates = await t.eval(() => [0, 1].map((i) => document.querySelector(`[data-testid="scroll-slot-${i}"]`)?.getAttribute('data-state')));
  t.assert(occStates[0] === 'full' && occStates[1] === 'sealed', `slot 1 open, slot 2 sealed, got ${occStates.join(',')}`);
  await t.hover(`inv-item-${occ.ids.second}`);
  await t.waitForTestId('item-tooltip-warning');
  const occWhy = await t.text('item-tooltip-warning');
  t.assert(/Concussion/.test(occWhy), `the seal must name the concussion at a higher INT threshold, got "${occWhy}"`);
}
