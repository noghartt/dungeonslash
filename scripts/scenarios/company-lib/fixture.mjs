// Games with a company for the hireling scenarios (ADR 0030), built in node with the REAL sim (src/sim through Vite's
// SSR loader) and handed to the page with `t.loadState(state)`. Not a scenario (the runner skips sub-folders).
import { createSimLoader } from '../../lib/sim-loader.mjs';

/**
 * @param {object} [opts]
 * @param {number} [opts.seed] game seed (default 5)
 * @param {string} [opts.origin] hero origin (default templar)
 * @param {number} [opts.gold] banked gold before hiring (default 2000)
 * @param {number} [opts.hire] how many of the roster's offers to sign, in roster order (default 3)
 * @param {string[]} [opts.order] formation by class id and 'hero', front first (default: the sim's own)
 * @param {'village' | 'map' | 'fight' | 'rest' | 'dead' | 'extracted'} [opts.at] where to stop: in Gravenhold, at the
 *   mouth of the Ossuary, in its first fight, in a rest room, or on the death / extraction screen of an expedition
 *   that ended at the mouth (default 'village')
 * @param {(ctx: { state: object, party: object, run: object }) => void} [opts.edit] edits before the stop is reached
 * @returns {Promise<{ state: object, members: { id: string, classId: string, name: string }[] }>}
 */
export async function buildCompany(opts = {}) {
  const sim = await createSimLoader();
  try {
    const run = await sim.load('src/sim/run/index');
    const party = await sim.load('src/sim/party/index');
    const level = await sim.load('src/sim/dungeon/level');
    const state = run.newGame({ seed: opts.seed ?? 5, origin: opts.origin ?? 'templar', name: opts.name ?? 'Aldric' });
    state.village.gold = opts.gold ?? 2000;
    const want = opts.hire ?? 3;
    for (const offer of [...party.companyRoster(state)].slice(0, want)) {
      const r = party.hire(state, offer.id);
      if (!r.ok) throw new Error(`fixture: hire refused: ${r.reason}`);
    }
    if (opts.order) {
      const ids = opts.order.map((key) => (key === 'hero' ? 'hero' : party.partyMembers(state).find((m) => m.classId === key)?.id));
      if (ids.some((id) => !id)) throw new Error(`fixture: formation ${opts.order.join(',')} names a class that is not in the company`);
      const r = party.setFormation(state, ids);
      if (!r.ok) throw new Error(`fixture: formation refused: ${r.reason}`);
    }
    opts.edit?.({ state, party, run });
    const at = opts.at ?? 'village';
    if (at !== 'village') {
      const entered = run.enterDungeon(state, 'ossuary');
      if (!entered.ok) throw new Error(`fixture: enterDungeon refused: ${entered.reason}`);
    }
    if (at === 'fight' || at === 'rest') {
      const first = level.availableMoves(state.run.map, state.run.position)[0];
      level.getNode(state.run.map, first).type = at === 'rest' ? 'rest' : 'combat';
      const moved = run.moveTo(state, first);
      if (!moved.ok) throw new Error(`fixture: moveTo refused: ${moved.reason}`);
    }
    const marched = party.partyMembers(state).map((m) => ({ id: m.id, classId: m.classId, name: m.name }));
    if (at === 'dead') run.die(state, 'trap');
    if (at === 'extracted') {
      const items = await sim.load('src/sim/items/index');
      const inventory = await sim.load('src/sim/inventory/index');
      const rng = await sim.load('src/core/rng');
      const bell = items.createItem('return_bell', { rng: rng.seedRng(9), ids: state.ids });
      if (!inventory.stow(state.hero, bell).ok) throw new Error('fixture: no room for a return bell');
      const out = run.extract(state, 'return_bell');
      if (!out.ok) throw new Error(`fixture: extract refused: ${out.reason}`);
    }
    const members = at === 'dead' || at === 'extracted' ? marched : party.partyMembers(state).map((m) => ({ id: m.id, classId: m.classId, name: m.name }));
    return { state: JSON.parse(JSON.stringify(state)), members };
  } finally {
    await sim.close();
  }
}
