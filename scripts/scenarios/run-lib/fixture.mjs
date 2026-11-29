// Seeded expedition states for the run-* scenarios, built in node with the REAL sim (src/sim through Vite's SSR
// loader) and handed to the page with `t.loadState(state)`: "the hero standing in a treasure room of the Ossuary",
// "… with a full pack", "… at a rest site, hurt and stressed". Not a scenario (sub-folder: the runner skips it).
import { createSimLoader } from '../../lib/sim-loader.mjs';

/**
 * Walk a fresh expedition up to a room of `type` and enter it through the sim (`moveTo` from one of its parents,
 * so light, hunger and the room roll are the sim's own). Seeds are tried from `seed` upwards until `accept(room)`.
 * @param {object} o
 * @param {string} o.type room type to enter
 * @param {number} [o.seed]
 * @param {string} [o.origin]
 * @param {(room: object, state: object, sim: object) => boolean} [o.accept] (gets a copy: try things on it)
 * @param {string} [o.dungeon] the dungeon to enter (default ossuary)
 * @param {(ctx: object) => void} [o.prepare] edits in the VILLAGE, before the dungeon is entered ({ state, hero, sim }): open a
 *   dungeon at the Gate (`state.village.progress`), level the hero
 * @param {(ctx: object) => void} [o.before] edits before entering ({ state, hero, sim }), e.g. weaken the hero
 * @param {(ctx: object) => void} [o.edit] edits on the state after entering ({ state, hero, sim })
 * @param {number} [o.minRow]
 */
export async function roomFixture(o) {
  const loader = await createSimLoader();
  try {
    const sim = {
      run: await loader.load('src/sim/run/index'),
      dungeon: await loader.load('src/sim/dungeon/index'),
      inv: await loader.load('src/sim/inventory/index'),
      items: await loader.load('src/sim/items/index'),
      body: await loader.load('src/sim/body/index'),
      stats: await loader.load('src/sim/stats/index'),
      rng: await loader.load('src/core/rng'),
      exp: await loader.load('src/sim/run/expeditions'),
    };
    for (let seed = o.seed ?? 1; seed < (o.seed ?? 1) + 200; seed++) {
      const probe = sim.run.newGame({ seed, origin: o.origin ?? 'templar', name: o.name ?? 'Wanderer' });
      o.prepare?.({ state: probe, hero: probe.hero, sim });
      const r0 = sim.run.enterDungeon(probe, o.dungeon ?? 'ossuary');
      if (!r0.ok) throw new Error(`enterDungeon: ${r0.reason}`);
      const map = probe.run.map;
      const candidates = map.nodes.filter((n) => n.type === o.type && n.row >= (o.minRow ?? 1));
      for (const node of candidates) {
        const state = structuredClone(probe);
        const run = state.run;
        const parent = run.map.nodes.find((p) => p.next.includes(node.id));
        if (!parent) continue;
        // the hero stands in the parent room, already walked (the map shows the trail)
        for (const n of run.map.nodes) if (n.row < node.row) n.revealed = true;
        parent.visited = true;
        run.position = parent.id;
        o.before?.({ state, hero: state.hero, sim });
        const moved = sim.run.moveTo(state, node.id);
        if (!moved.ok || state.run?.status !== 'room' || !state.run.room) continue;
        if (o.accept && !o.accept(state.run.room, structuredClone(state), sim)) continue;
        o.edit?.({ state, hero: state.hero, sim });
        return { state: JSON.parse(JSON.stringify(state)), seed, nodeId: node.id };
      }
    }
    throw new Error(`roomFixture: no ${o.type} room accepted in 200 seeds`);
  } finally {
    await loader.close();
  }
}

/** Fill every free cell of the hero's backpack, pockets and pouch with full stacks of ancient coins: nothing fits. */
export function fillPack({ state, sim }) {
  const hero = state.hero;
  const ctx = { rng: sim.rng.seedRng(99), ids: state.ids };
  const grids = [hero.inventory.equipment.backpack?.contents, hero.inventory.pockets, hero.inventory.equipment.pouch?.contents].filter(Boolean);
  for (const grid of grids) {
    for (let y = 0; y < grid.h; y++) {
      for (let x = 0; x < grid.w; x++) {
        const item = sim.items.createItem('ancient_coin', ctx, { count: 10 });
        const res = sim.inv.placeInGrid(grid, item, x, y, false);
        if (!res.ok) continue;
      }
    }
  }
}

/** Hurt the torso and stress the hero (for the rest site). */
export function wound({ state, sim }, hp = 20, stress = 60) {
  const hero = state.hero;
  hero.body.parts.torso.hp = Math.max(1, hero.body.parts.torso.hp - hp);
  hero.mind.stress = Math.min(99, hero.mind.stress + stress);
  void sim;
}

/** Play the room's fight to its end in node (no commands, like `__ds.game.advanceCombat()` in a loop). */
export function playFight(state, sim, maxSteps = 2000) {
  for (let i = 0; i < maxSteps; i++) {
    const room = state.run?.room;
    if (!room || room.phase !== 'combat') return state.run?.status ?? null;
    sim.run.advanceCombat(state);
  }
  throw new Error('playFight: the fight did not end');
}

/** Copy `state`, start the boss fight (or any prompt choice `fight`) and play it: 'won' | 'dead' | other status. */
export function fightOutcome(state, sim, choice = 'fight') {
  const copy = structuredClone(state);
  if (copy.run.room.phase === 'prompt') {
    const r = sim.run.resolveRoom(copy, choice);
    if (!r.ok) return 'refused';
  }
  const st = playFight(copy, sim);
  if (st === 'dead') return 'dead';
  return copy.run.room && copy.run.room.phase !== 'combat' ? 'won' : st;
}

/**
 * A hero ready for the Drowned Abbey (ADR 0029), in the village: sim-world's own abbey proxy (`makeAbbeyVeteran`: level 12, rare gear,
 * the first boss of the Crimson Cathedral dead, which is what opens the abbey at the Gate) with a full larder, so the Gate has no severe
 * warning to confirm. `open: false` keeps the Cathedral unbeaten: the abbey is locked.
 * @param {{ seed?: number, origin?: string, name?: string, open?: boolean }} [o]
 */
export async function abbeyVillage(o = {}) {
  const loader = await createSimLoader();
  try {
    const run = await loader.load('src/sim/run/index');
    const exp = await loader.load('src/sim/run/expeditions');
    const state = run.newGame({ seed: o.seed ?? 12, origin: o.origin ?? 'templar', name: o.name ?? 'Maren' });
    prepareForAbbey({ state, sim: { exp } }, o.seed ?? 12);
    if (o.open === false) {
      state.village.progress = { ossuary: 1 };
      state.village.unlockedDungeons = ['ossuary', 'crimson_cathedral'];
    }
    return JSON.parse(JSON.stringify(state));
  } finally {
    await loader.close();
  }
}

/** `prepare` hook of the fixtures: turn the fresh hero into the abbey proxy (needs `sim.exp` = src/sim/run/expeditions). */
export function prepareForAbbey({ state, sim }, seed = 12) {
  sim.exp.makeAbbeyVeteran(state, seed);
}
