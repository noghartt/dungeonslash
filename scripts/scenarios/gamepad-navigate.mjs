// A standard gamepad plays the UI (ADR 0033), with the mouse and keyboard untouched: from the title to a new hunt
// and the village, into the market, an item moved and rotated in the pack and an offer bought by carrying it into
// the pack, then a fight paused and sped up with Start and RT. The focus ring follows the pad; no ring for the mouse.
import { enterFirstFight } from './battle-lib/fixture.mjs';
import { connectPad, focused, hold, padGoto, press, release } from './pad-lib/pad.mjs';

export const description = 'gamepad: title → new hunt → village → market (move, rotate, buy by carrying) → battle pause / speed';
export const timeoutMs = 90000;

const where = (s, id) => {
  const grids = [s.village?.stash, s.hero?.inventory.pockets, ...['backpack', 'belt', 'pouch'].map((k) => s.hero?.inventory.equipment[k]?.contents)].filter(Boolean);
  for (const g of grids) {
    const p = g.items.find((q) => q.item.id === id);
    if (p) return { grid: g.id, x: p.x, y: p.y, item: p.item };
  }
  return null;
};

export async function run(t) {
  t.step('title: the pad wakes and focuses the main button');
  await t.goto('/?fresh=1&seed=3');
  await t.waitForScreen('title');
  await connectPad(t);
  t.assert(!(await t.exists('focus-ring')), 'no focus ring before the pad is used');
  await press(t, 'down');
  let f = await focused(t);
  t.assert(f?.testid === 'title-new-game', `the first press focuses New Hunt (got ${f?.testid})`);
  t.assert(f.ring, 'the focus ring shows in pad modality');
  t.assert((await t.eval(() => document.documentElement.dataset.modality)) === 'pad', 'modality is pad');
  await t.screenshot('title-focus');

  t.step('confirm checks its target again: a control that became unavailable is not pressed');
  await padGoto(t, 'title-settings');
  await t.eval(() => document.querySelector('[data-testid="title-settings"]').setAttribute('aria-disabled', 'true'));
  await press(t, 'a');
  t.assert((await t.screen()) === 'title', 'the unavailable Settings button was not pressed');
  t.assert((await focused(t))?.testid !== 'title-settings', 'the focus moved to a control that can be pressed');
  await t.eval(() => document.querySelector('[data-testid="title-settings"]').removeAttribute('aria-disabled'));

  t.step('the changelog window (title extras): A opens it, the pad stays inside, B closes it and the focus returns');
  await padGoto(t, 'title-changelog');
  await press(t, 'a');
  await t.waitForTestId('changelog');
  for (const dir of ['down', 'up', 'left', 'right']) {
    await press(t, dir);
    t.assert(await t.eval(() => !!document.activeElement?.closest('.ds-modal')), `${dir} stays in the changelog`);
  }
  // the list is a place of its own: down scrolls it to its last entry, then the focus may move on
  await padGoto(t, 'changelog-list', { max: 6 });
  for (let i = 0; i < 240; i++) {
    const end = await t.eval(() => {
      const l = document.querySelector('[data-testid="changelog-list"]');
      return Math.ceil(l.scrollTop) + l.clientHeight >= l.scrollHeight;
    });
    if (end) break;
    await press(t, 'down', { hold: 40, gap: 30 });
  }
  t.assert(
    await t.eval(() => {
      const box = document.querySelector('[data-testid="changelog-list"]').getBoundingClientRect();
      const all = document.querySelectorAll('[data-testid^="changelog-entry-"]');
      return all[all.length - 1].getBoundingClientRect().bottom <= box.bottom + 1;
    }),
    'the pad scrolled the changelog to its last entry',
  );
  await press(t, 'b');
  await t.waitFor(async () => !(await t.exists('changelog')), { label: 'changelog closed by B' });
  t.assert((await focused(t))?.testid === 'title-changelog', 'the focus is back on the version button');

  t.step('a direction held across a hidden page: no burst of repeats after it shows again');
  await padGoto(t, 'title-new-game');
  await hold(t, 'down');
  await t.eval(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  const hiddenAt = (await focused(t))?.testid;
  await t.sleep(900);
  t.assert((await focused(t))?.testid === hiddenAt, 'nothing moved while hidden');
  await t.eval(() => window.dispatchEvent(new PageTransitionEvent('pageshow')));
  await t.sleep(900);
  { const now = (await focused(t))?.testid; t.assert(now === hiddenAt, `the still-held direction is not a press after the page shows again (${hiddenAt} -> ${now})`); }
  await release(t, 'down');
  await padGoto(t, 'title-new-game');

  t.step('A opens the new hunt; B closes it; A again and Begin');
  await press(t, 'a');
  await t.waitForTestId('newgame');
  await press(t, 'b');
  await t.waitFor(async () => !(await t.exists('newgame')), { label: 'B closed the new-hunt window' });
  await press(t, 'a');
  await t.waitForTestId('newgame');
  // the window traps the focus: walk to Begin
  t.step('the die names the hunter (a pad cannot type)');
  await padGoto(t, 'newgame-random-name');
  await press(t, 'a');
  const rolled = await t.eval(() => document.querySelector('[data-testid="newgame-name"]').value);
  t.assert(rolled.length > 0, `the die gave a name: ${rolled}`);
  await padGoto(t, 'newgame-begin');
  await t.screenshot('newgame-begin');
  await press(t, 'a');
  await t.waitForScreen('village');
  t.assert((await t.state()).hero.name === rolled, `the hunter is called ${rolled}`);

  t.step('village: walk the dock to the market and open it');
  await padGoto(t, 'village-building-market');
  await t.screenshot('village-market');
  await press(t, 'a');
  await t.waitForScreen('shop');
  await t.waitForTestId('shop-screen').catch(() => undefined);

  t.step('shop: A picks the rations up, the D-pad carries them, A puts them down');
  const s0 = await t.state();
  const pack = s0.hero.inventory.equipment.backpack?.contents;
  t.assert(pack, 'the hunter has a satchel');
  const ration = pack.items.find((p) => p.item.baseId === 'ration');
  t.assert(ration, `rations in the satchel: ${pack.items.map((p) => p.item.baseId).join(', ')}`);
  const id = ration.item.id;
  await padGoto(t, `backpack-cell-${ration.x}-${ration.y}`, { max: 40 });
  await t.screenshot('pack-focus');
  await press(t, 'a');
  await t.waitForTestId('inv-ghost');
  await padGoto(t, 'backpack-cell-2-1', { max: 20 });
  await t.screenshot('pack-carry');
  await press(t, 'a');
  await t.waitFor((s) => {
    const w = where(s, id);
    return w?.x === 2 && w.y === 1;
  }, { label: 'rations at 2,1' });
  t.assert(!(await t.exists('inv-ghost')), 'nothing carried after the drop');

  t.step('B puts a carried item back where it was');
  await press(t, 'a');
  await t.waitForTestId('inv-ghost');
  await press(t, 'left');
  await press(t, 'b');
  await t.waitFor(async () => !(await t.exists('inv-ghost')), { label: 'put back' });
  t.assert(where(await t.state(), id)?.x === 2, 'still at 2,1');
  t.assert((await t.screen()) === 'shop', 'B with an item carried did not leave the shop');

  t.step('buy by carrying: a torch bundle from the wares, turned with X, into the satchel');
  const offer = await t.eval(() => document.querySelector('[data-testid^="shop-offer-"][data-base="torch_bundle"]')?.dataset.testid ?? null);
  t.assert(offer, 'a torch bundle on offer');
  const offerId = offer.slice('shop-offer-'.length);
  await padGoto(t, `shop-item-${offerId}`, { max: 40 });
  await press(t, 'a');
  await t.waitForTestId('inv-ghost');
  await press(t, 'x');
  await padGoto(t, 'backpack-cell-1-0', { max: 30 });
  await t.screenshot('buy-carry');
  const gold0 = (await t.state()).village.gold;
  await press(t, 'a');
  await t.waitFor((s) => s.village.gold < gold0, { label: 'bought' });
  const bought = (await t.state()).hero.inventory.equipment.backpack.contents.items.find((p) => p.item.baseId === 'torch_bundle');
  // the turn carries the grabbed end to the right, as with the mouse: the bundle covers 0..1,0
  t.assert(bought && bought.x === 0 && bought.y === 0 && bought.item.rotated === true, `the bundle lies turned across 0..1,0: ${JSON.stringify(bought && { x: bought.x, y: bought.y, r: bought.item.rotated })}`);

  t.step('X over a placed item rotates it in place (the rotate action through the hovered item)');
  await padGoto(t, 'backpack-cell-0-0', { max: 10 });
  await press(t, 'x');
  await t.waitFor((s) => s.hero.inventory.equipment.backpack.contents.items.find((p) => p.item.id === bought.item.id)?.item.rotated === false, { label: 'unturned in place' });
  await t.screenshot('pack-after');

  t.step('Y opens the item menu, B closes it');
  await press(t, 'y');
  await t.waitForTestId('inv-menu');
  await t.screenshot('item-menu');
  await press(t, 'b');
  await t.waitFor(async () => !(await t.exists('inv-menu')), { label: 'menu closed' });

  t.step('B goes back to the village; Start opens the settings; LB/RB switch tabs; B closes');
  await press(t, 'b');
  await t.waitForScreen('village');
  await press(t, 'start');
  await t.waitForScreen('settings');
  await press(t, 'rb');
  await t.waitForTestId('settings-controls');
  await t.screenshot('settings-controls-pad');

  t.step('a pad capture: the keyboard reaches only the capture window, the next pad press is the binding');
  await padGoto(t, 'settings-bind-compare-pad-0', { max: 60 });
  await press(t, 'a');
  await t.waitForTestId('settings-capture');
  for (let i = 0; i < 5; i++) {
    await t.press('Tab');
    t.assert(await t.eval(() => !!document.activeElement?.closest('.ds-modal__window')), 'Tab stays in the capture window');
  }
  await t.press('i');
  await t.press('c');
  t.assert((await t.screen()) === 'settings' && (await t.exists('settings-capture')), 'game keys do nothing during a pad capture');
  await press(t, 'ls');
  await t.waitFor(async () => !(await t.exists('settings-capture')), { label: 'captured' });
  t.assert(JSON.stringify(await t.eval(() => window.__ds.settings().controls?.gamepad?.compare)) === '["ls"]', 'compare is on L3');
  await padGoto(t, 'settings-tab-controls', { max: 60 });
  await press(t, 'lb');
  await t.waitFor(async () => !(await t.exists('settings-controls')), { label: 'back on General' });
  await press(t, 'b');
  await t.waitForScreen('village');

  t.step('compare held on a pad button: on while held, off on release and when the page hides');
  await padGoto(t, 'village-building-market');
  await press(t, 'a');
  await t.waitForScreen('shop');
  await t.waitForTestId('inv-layer');
  const compare = () => t.eval(() => document.querySelector('[data-testid="inv-layer"]')?.dataset.compare);
  t.assert((await compare()) === 'false', 'compare off');
  await hold(t, 'ls');
  await t.waitFor(async () => (await compare()) === 'true', { label: 'compare on while L3 is held' });
  await release(t, 'ls');
  await t.waitFor(async () => (await compare()) === 'false', { label: 'compare off on release' });
  await hold(t, 'ls');
  await t.waitFor(async () => (await compare()) === 'true', { label: 'compare on again' });
  await t.eval(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await t.waitFor(async () => (await compare()) === 'false', { label: 'compare off when the page hides' });
  await release(t, 'ls');
  await t.eval(() => window.dispatchEvent(new PageTransitionEvent('pageshow')));
  await t.sleep(100);
  await press(t, 'b');
  await t.waitForScreen('village');

  t.step('tree: the D-pad walks from node to node (panning the chart), B leaves');
  await padGoto(t, 'nav-tree');
  await press(t, 'a');
  await t.waitForScreen('tree');
  let node = null;
  for (let i = 0; i < 8 && !node; i++) {
    await press(t, 'down');
    const f = await focused(t);
    if (f?.testid.startsWith('tree-node-')) node = f.testid;
  }
  t.assert(node, 'the focus reached a tree node');
  const seen = new Set([node]);
  for (const dir of ['right', 'right', 'right', 'down', 'down', 'left']) {
    await press(t, dir);
    await t.sleep(60);
    const f = await focused(t);
    t.assert(f?.testid.startsWith('tree-node-'), `still on a node after ${dir} (${f?.testid})`);
    seen.add(f.testid);
  }
  t.assert(seen.size >= 4, `the pad walked several nodes: ${[...seen].join(', ')}`);
  await t.screenshot('tree-node');
  await press(t, 'b');
  await t.waitForScreen('village');

  t.step('smithy (durability, ADR 0031): the pad reaches a repair row and A mends the piece');
  await t.eval(() => {
    const s = JSON.parse(JSON.stringify(window.__ds.state()));
    s.hero.inventory.equipment.chest.wear = 45;
    s.village.gold = Math.max(s.village.gold, 300);
    window.__ds.loadState(s);
  });
  await t.waitFor((s) => s.hero.inventory.equipment.chest.wear === 45, { label: 'chest worn' });
  await padGoto(t, 'village-building-smithy');
  await press(t, 'a');
  await t.waitForScreen('shop');
  await t.waitForTestId('shop-panel');
  if (await t.exists('shop-tab-services')) {
    // RB steps the tab rows: walk until the services tab is the active one
    for (let i = 0; i < 4 && !(await t.exists('shop-service-row-0')); i++) {
      await padGoto(t, 'shop-tab-services');
      await press(t, 'a');
    }
  }
  await t.waitForTestId('shop-service-row-0');
  const repair = await t.eval(() => {
    const row = [...document.querySelectorAll('[data-testid^="shop-service-row-"]')].find((r) => r.getAttribute('data-service') === 'repair_item');
    return row ? row.getAttribute('data-testid').replace('shop-service-row-', '') : null;
  });
  t.assert(repair !== null, 'a repair row for the worn chest');
  await padGoto(t, `shop-service-${repair}`, { max: 40 });
  await t.screenshot('smithy-repair-focus');
  await press(t, 'a');
  await t.waitFor((s) => !s.hero.inventory.equipment.chest.wear, { label: 'the chest is mended by the pad' });
  await press(t, 'b');
  await t.waitForScreen('village');

  t.step('battle: Start pauses, RT speeds up, Start resumes');
  await enterFirstFight(t);
  await t.waitForScreen('battle');
  await t.waitForTestId('battle-hud');
  const paused0 = await t.eval(() => window.__dsBattle.state().paused);
  await press(t, 'start');
  await t.waitFor(async () => (await t.eval(() => window.__dsBattle.state().paused)) === !paused0, { label: 'Start toggled the pause' });
  const speed0 = await t.eval(() => window.__dsBattle.state().speed);
  await press(t, 'rt');
  await t.waitFor(async () => (await t.eval(() => window.__dsBattle.state().speed)) > speed0, { label: 'RT sped the fight up' });
  await press(t, 'lt');
  await t.waitFor(async () => (await t.eval(() => window.__dsBattle.state().speed)) === speed0, { label: 'LT slowed it again' });
  await t.screenshot('battle-paused');
  await press(t, 'start');
  await t.waitFor(async () => (await t.eval(() => window.__dsBattle.state().paused)) === paused0, { label: 'Start toggled it back' });

  t.step('Y orders the flight (the flee button pressed once, through the same guard)');
  await press(t, 'start');
  await t.waitFor(async () => (await t.eval(() => window.__dsBattle.state().paused)) === true, { label: 'paused for the order' });
  const canFlee = await t.eval(() => !document.querySelector('[data-testid="battle-flee"]')?.disabled);
  if (canFlee) {
    await press(t, 'y');
    await t.waitFor(async () => (await t.eval(() => document.querySelector('[data-testid="battle-flee"]')?.getAttribute('aria-pressed'))) === 'true', { label: 'flee queued' });
  } else t.log('flight not possible in this fight: Y only sounds the refusal');

  t.step('the mouse takes over: the ring goes');
  await t.hover('battle-pause');
  await t.eval(() => window.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse' })));
  await t.waitFor(async () => !(await t.exists('focus-ring')), { label: 'no ring for the mouse' });
}
