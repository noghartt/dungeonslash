// Passive tree: refused allocation without points, allocate one node, allocate a whole path through the
// confirmation, the hover tooltip with cost and stat delta, zoom, refund refused without Lethe Water.
export const description = 'tree: refuse without points, allocate a node and a path, tooltip + delta, zoom, refund refusal';
export const timeoutMs = 60000;

const START = 'start_templar';

async function withPoints(t, points) {
  const s = await t.state();
  s.hero.skillPoints = points;
  await t.loadState(s);
  await t.navigate('tree');
  await t.waitForScreen('tree');
  await t.waitForTestId('tree-canvas');
}

export async function run(t) {
  t.step('new templar, open the tree');
  await t.goto('/?fresh=1&seed=1&new=1&origin=templar&name=Aldric');
  await t.waitForPhase('village');
  await t.navigate('tree');
  await t.waitForScreen('tree');
  await t.waitForTestId('tree-canvas');
  await t.sleep(400);
  await t.assertCanvasPainted('[data-testid="tree-canvas"]');
  await t.assertState('only the start is allocated', (s) => s.hero.tree.allocated.length === 1 && s.hero.tree.allocated[0] === START);
  await t.screenshot('tree-start');

  t.step('no points: the click is refused and nothing changes');
  const before = await t.state();
  await t.assert(before.hero.skillPoints === 0, 'a new hero has no points');
  await t.click('tree-node-ring_0');
  await t.waitForTestId('tree-message');
  await t.assertState('refused: tree unchanged', (s) => JSON.stringify(s.hero.tree) === JSON.stringify(before.hero.tree) && s.hero.skillPoints === 0);
  await t.screenshot('refused');

  t.step('with points: allocate an adjacent node');
  await withPoints(t, 8);
  await t.click('tree-node-ring_0');
  await t.waitFor((s) => s.hero.tree.allocated.includes('ring_0'), { label: 'ring_0 allocated' });
  await t.assertState('one point spent', (s) => s.hero.skillPoints === 7);
  const state = await t.eval(() => document.querySelector('[data-testid="tree-node-ring_0"]')?.getAttribute('data-state'));
  await t.assert(state === 'allocated', `ring_0 shows allocated (got ${state})`);

  t.step('search highlights matches; Enter centres on one');
  await t.type('tree-search', 'bastion');
  const count = await t.eval(() => Number(document.querySelector('[data-testid="tree-search-count"]').getAttribute('data-count')));
  await t.assert(count === 1, `one node matches "bastion" (got ${count})`);
  await t.press('Enter');
  await t.waitForTestId('tree-node-bastion_of_iron');
  const match = await t.eval(() => document.querySelector('[data-testid="tree-node-bastion_of_iron"]').getAttribute('data-match'));
  await t.assert(match === 'true', 'the match is flagged on its node');
  await t.press('Escape'); // clears the search
  await t.type('tree-search', 'armour');
  const many = await t.eval(() => document.querySelectorAll('[data-match="true"]').length);
  await t.assert(many >= 2, `several visible nodes match "armour" (${many})`);
  await t.screenshot('search-armour');
  await t.press('Escape');
  await t.type('tree-search', 'bastion');
  await t.press('Enter');

  t.step('hover a far notable: path preview, cost and stat delta');
  await t.hover('tree-node-bastion_of_iron');
  await t.waitForTestId('tree-tooltip');
  const cost = await t.text('tree-tooltip-cost');
  await t.assert(/6 points/.test(cost), `tooltip shows the path cost (got "${cost}")`);
  const delta = await t.text('tree-tooltip-delta');
  await t.assert(/Armour|Maximum HP|Strength|Vitality/.test(delta), `tooltip shows a stat delta (got "${delta}")`);
  await t.screenshot('path-preview');

  t.step('click it: confirm the path');
  await t.click('tree-node-bastion_of_iron');
  await t.waitForTestId('tree-confirm');
  await t.screenshot('confirm-path');
  await t.click('tree-confirm-yes');
  await t.waitFor((s) => s.hero.tree.allocated.includes('bastion_of_iron'), { label: 'path allocated' });
  await t.assertState('6 points spent on the path', (s) => s.hero.skillPoints === 1 && s.hero.tree.allocated.length === 8);

  t.step('too far for the remaining point: refused');
  const mid = await t.state();
  await t.click('tree-node-n_spoke_2');
  await t.waitFor((st) => st.hero.skillPoints === 0, { label: 'one more adjacent node with the last point' });
  await t.click('tree-node-n_crusade_0');
  await t.waitForTestId('tree-message');
  await t.assertState('unchanged', (s) => s.hero.tree.allocated.length === mid.hero.tree.allocated.length + 1 && s.hero.skillPoints === 0);

  t.step('zoom');
  const zoom0 = await t.eval(() => document.querySelector('[data-testid="tree-view"]').getAttribute('data-zoom'));
  await t.click('tree-zoom-in');
  const zoom1 = await t.eval(() => document.querySelector('[data-testid="tree-view"]').getAttribute('data-zoom'));
  await t.assert(Number(zoom1) === Number(zoom0) + 1, `zoom in (${zoom0} -> ${zoom1})`);
  await t.screenshot('zoomed-in');
  for (let i = 0; i < 4; i++) await t.click('tree-zoom-out');
  await t.screenshot('zoomed-out');

  t.step('refund without Lethe Water is refused');
  await t.click('tree-center');
  for (let i = 0; i < 3; i++) await t.click('tree-zoom-in');
  await t.click('tree-refund');
  await t.click('tree-node-ring_0');
  await t.waitForTestId('tree-message');
  await t.assertState('nothing forgotten', (s) => s.hero.tree.allocated.includes('ring_0') && s.hero.skillPoints === 0);
  await t.screenshot('refund-refused');

  t.step('forget a node with Lethe Water');
  await refundWithLethe(t);
}

// real sim only: forget a leaf node with Lethe Water through sim/run useItem
async function refundWithLethe(t) {
  if (!(await t.eval(() => window.__ds.simReady()))) return t.log('skipped Lethe refund: the sim is stubbed');
  const s = await t.state();
  const pockets = s.hero.inventory.pockets;
  const free = [0, 1, 2, 3].find((x) => !pockets.items.some((p) => p.x === x));
  t.assert(free !== undefined, 'a free pocket for the Lethe Water');
  pockets.items.push({ x: free, y: 0, item: { id: 'lethe1', baseId: 'lethe_water', ilvl: 1, rarity: 'common', affixes: [], stack: 1, rotated: false } });
  await t.loadState(s);
  await t.navigate('tree', { focus: 'n_spoke_2' });
  await t.waitForTestId('tree-node-n_spoke_2');
  await t.click('tree-refund');
  await t.click('tree-node-n_spoke_2');
  await t.waitForTestId('tree-confirm');
  await t.click('tree-confirm-yes');
  await t.waitFor((st) => !st.hero.tree.allocated.includes('n_spoke_2'), { label: 'n_spoke_2 forgotten' });
  await t.assertState('a point back and the flask spent', (st) => st.hero.skillPoints === s.hero.skillPoints + 1 && !JSON.stringify(st.hero).includes('"lethe1"'));
  await t.screenshot('refund-lethe');
}
