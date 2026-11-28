// Seeded game states for the inventory scenarios, built in node with the REAL sim (src/sim through Vite's SSR
// loader, scripts/lib/sim-loader.mjs) and handed to the page with `t.loadState(state)`. Not a scenario (lives in a
// sub-folder so the e2e runner does not pick it up).
import { createSimLoader } from '../../lib/sim-loader.mjs';

/**
 * @param {object} opts
 * @param {string} [opts.origin] hero origin (default templar)
 * @param {{ key: string, baseId: string, grid?: 'stash'|'backpack'|'pouch'|'pockets'|'belt', x: number, y: number, count?: number, rotated?: boolean, rarity?: string, ilvl?: number, into?: string }[]} [opts.items]
 *   items to create; `into` = the key of a container item whose inner grid receives it
 * @param {(ctx: object) => void} [opts.edit] last-minute edits with { state, hero, sim modules }
 * @returns {Promise<{ state: object, ids: Record<string, string> }>}
 */
export async function buildState(opts = {}) {
  const sim = await createSimLoader();
  try {
    const defaults = await sim.load('src/sim/defaults');
    const stats = await sim.load('src/sim/stats/index');
    const items = await sim.load('src/sim/items/index');
    const inv = await sim.load('src/sim/inventory/index');
    const rng = await sim.load('src/core/rng');
    const body = await sim.load('src/sim/body/index');
    const state = defaults.emptyGameState(opts.seed ?? 7);
    const ctx = { rng: rng.seedRng(opts.seed ?? 7), ids: state.ids };
    const hero = stats.createHero({ name: opts.name ?? 'Aldric', origin: opts.origin ?? 'templar' }, ctx);
    state.hero = hero;
    if (opts.gold !== undefined) state.village.gold = opts.gold;
    const ids = {};
    const made = {};
    const gridOf = (spec) => {
      if (spec.into) return made[spec.into].contents;
      const eq = hero.inventory.equipment;
      switch (spec.grid ?? 'stash') {
        case 'stash': return state.village.stash;
        case 'pockets': return hero.inventory.pockets;
        case 'backpack': return eq.backpack.contents;
        case 'pouch': return eq.pouch.contents;
        case 'belt': return eq.belt.contents;
        default: throw new Error(`fixture: unknown grid ${spec.grid}`);
      }
    };
    for (const spec of opts.items ?? []) {
      const item = spec.rarity
        ? items.generateItem(spec.baseId, ctx, { ilvl: spec.ilvl ?? 3, rarity: spec.rarity, ...(spec.count ? { count: spec.count } : {}) })
        : items.createItem(spec.baseId, ctx, spec.count ? { count: spec.count } : {});
      const grid = gridOf(spec);
      const res = inv.placeInGrid(grid, item, spec.x, spec.y, !!spec.rotated);
      if (!res.ok || res.value.merged) throw new Error(`fixture: cannot place ${spec.baseId} at ${spec.x},${spec.y} in ${grid.id}: ${res.ok ? 'merged' : res.reason}`);
      made[spec.key] = item;
      ids[spec.key] = item.id;
    }
    for (const [slot, item] of Object.entries(hero.inventory.equipment)) if (item) ids[`equip:${slot}`] = item.id;
    opts.edit?.({ state, hero, ids, made, items, inv, stats, defaults, body, ctx });
    return { state: JSON.parse(JSON.stringify(state)), ids };
  } finally {
    await sim.close();
  }
}

/** Find an item anywhere in a GameState JSON (stash, hero grids, equipment, scrolls, nested). */
export function where(state, itemId) {
  const inGrid = (grid, path) => {
    for (const p of grid.items) {
      if (p.item.id === itemId) return { grid: grid.id, x: p.x, y: p.y, item: p.item, path };
      if (p.item.contents) {
        const r = inGrid(p.item.contents, `${path}>${p.item.id}`);
        if (r) return r;
      }
    }
    return null;
  };
  const h = state.hero;
  for (const [slot, it] of Object.entries(h.inventory.equipment)) {
    if (!it) continue;
    if (it.id === itemId) return { equip: slot, item: it };
    if (it.contents) {
      const r = inGrid(it.contents, slot);
      if (r) return r;
    }
  }
  const si = h.inventory.scrolls.findIndex((s) => s?.id === itemId);
  if (si >= 0) return { scroll: si, item: h.inventory.scrolls[si] };
  return inGrid(h.inventory.pockets, 'pockets') ?? inGrid(state.village.stash, 'stash') ?? (state.run?.room?.loot ? inGrid(state.run.room.loot, 'loot') : null);
}

/** Units per base id over everything the player owns (conservation checks). */
export function unitTotals(state) {
  const out = {};
  const add = (it) => { out[it.baseId] = (out[it.baseId] ?? 0) + it.stack; if (it.contents) for (const p of it.contents.items) add(p.item); };
  const h = state.hero;
  for (const it of Object.values(h.inventory.equipment)) if (it) add(it);
  for (const s of h.inventory.scrolls) if (s) add(s);
  for (const p of h.inventory.pockets.items) add(p.item);
  for (const p of state.village.stash.items) add(p.item);
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}
