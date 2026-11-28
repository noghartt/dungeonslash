// Seeded fights for the battle scenarios, built in node with the REAL sim (src/sim through Vite's SSR loader) and
// handed to the page with `t.loadState(state)`. Not a scenario (lives in a sub-folder so the runner skips it).
//
// Two ways into a fight:
//  - `buildFight(opts)`: a GameState whose room holds a fight made by `sim/combat.createCombat` for the encounter
//    and fight seed you choose (so a scenario can pick a seed in which, say, a head comes off). With sim/run in
//    place the run around it is a real one (new game → Ossuary → first combat room); while sim/run is a stub the
//    run is written by hand and the battle screen drives sim/combat directly (src/render/scenes/battle/driver.ts).
//  - `enterFirstFight(t, opts)`: the player's way, through the controller: new game → enter the Ossuary → move to
//    a first-row combat room → fight. Needs sim/run; returns null while it is a stub.
import { createSimLoader, isNotImplemented } from '../../lib/sim-loader.mjs';

const CONTEXT = { light: 100, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true };

function handMadeRun(seed, rng, combat, encounter) {
  return {
    id: 'run_fixture',
    seed,
    rng: rng.seedRng(seed),
    dungeon: 'ossuary',
    depth: 1,
    status: 'room',
    map: {
      dungeon: 'ossuary',
      depth: 1,
      seed,
      rows: 2,
      nodes: [
        { id: 'n0', row: 0, col: 0, type: 'combat', next: ['n1'], revealed: true, visited: true, jx: 0, jy: 0 },
        { id: 'n1', row: 1, col: 0, type: 'boss', next: [], revealed: true, visited: false, jx: 0, jy: 0 },
      ],
      bossId: 'n1',
    },
    position: 'n0',
    previous: null,
    attempts: { n0: 1 },
    room: { nodeId: 'n0', type: 'combat', seed, variant: 0, phase: 'combat', detail: { type: 'combat', encounter, ambush: 'none' }, prompt: null, combat, loot: null, log: [] },
    light: combat.light,
    hunger: { roomsSinceMeal: 0, nextMealAt: 6, starving: false },
    buffs: [],
    counters: { roomsEntered: 1, roomsCleared: 0, fights: 1, kills: 0, bossesKilled: 0, xpGained: 0, deepest: 1 },
    seenEvents: [],
  };
}

/**
 * @param {object} [opts]
 * @param {string} [opts.origin] hero origin (default templar)
 * @param {number} [opts.seed] game seed (default 7)
 * @param {number} [opts.fightSeed] seed of the fight (default: the game seed)
 * @param {string[]} [opts.enemies] creature ids, front to back (default two skeleton soldiers)
 * @param {object} [opts.context] CombatContext overrides (light, ambush, canFlee…)
 * @param {Record<string, number>} [opts.belt] extra belt items
 * @param {(ctx: object) => void} [opts.edit] edits before the fight is created, with { state, hero, sim modules }
 * @param {(events: object[], seed: number) => boolean} [opts.pick] search fight seeds from `fightSeed` upward for
 *   the first whose whole event stream (played headless on a copy) satisfies the predicate
 * @returns {Promise<{ state: object, fightSeed: number, real: boolean, events: object[], final: { outcome: string, turns: number, hp: number, stress: number } }>}
 *   `events` and `final` are the fight played headless to its end with no commands: what the page must arrive at
 */
export async function buildFight(opts = {}) {
  const sim = await createSimLoader();
  try {
    const defaults = await sim.load('src/sim/defaults');
    const stats = await sim.load('src/sim/stats/index');
    const items = await sim.load('src/sim/items/index');
    const inventory = await sim.load('src/sim/inventory/index');
    const combat = await sim.load('src/sim/combat/index');
    const rng = await sim.load('src/core/rng');
    const run = await sim.load('src/sim/run/index');
    const seed = opts.seed ?? 7;
    const origin = opts.origin ?? 'templar';
    const encounter = { enemies: (opts.enemies ?? ['skeleton_soldier', 'skeleton_soldier']).map((id, i) => ({ id, rank: Math.min(4, i + 1), level: 1 })) };

    // the run around the fight: the real flow when sim/run exists, else written by hand
    let state;
    let real = true;
    try {
      state = run.newGame({ seed, origin, name: opts.name ?? 'Aldric' });
      const entered = run.enterDungeon(state, 'ossuary');
      if (!entered.ok) throw new Error(`fixture: enterDungeon refused: ${entered.reason}`);
      const node = state.run.map.nodes.find((n) => n.row === 0 && n.type === 'combat') ?? state.run.map.nodes.find((n) => n.row === 0);
      const moved = run.moveTo(state, node.id);
      if (!moved.ok) throw new Error(`fixture: moveTo refused: ${moved.reason}`);
      const room = state.run.room;
      if (room.phase === 'prompt' && room.prompt?.choices.some((c) => c.id === 'fight' && c.enabled)) run.resolveRoom(state, 'fight');
    } catch (error) {
      if (!isNotImplemented(error)) throw error;
      real = false;
      state = defaults.emptyGameState(seed);
      state.hero = stats.createHero({ name: opts.name ?? 'Aldric', origin }, { rng: rng.seedRng(seed), ids: state.ids });
    }
    const hero = state.hero;
    const ctx = { rng: rng.seedRng(seed + 1), ids: state.ids };
    for (const [baseId, count] of Object.entries(opts.belt ?? {})) inventory.stow(hero, items.createItem(baseId, ctx, { count }));
    opts.edit?.({ state, hero, stats, items, inventory, combat, ctx });

    // `owner`: the game state whose hero fights and whose id counter mints the combatants (a copy for rehearsals)
    const make = (fightSeed, owner) =>
      combat.createCombat(owner.hero, encounter, { ...CONTEXT, ...(real ? { dungeon: state.run.dungeon, depth: state.run.depth, light: state.run.light } : {}), ...(opts.context ?? {}), seed: fightSeed }, { rng: rng.seedRng(fightSeed), ids: owner.ids });

    // pick the fight seed: play candidates headless on copies until one shows what the scenario wants
    let fightSeed = opts.fightSeed ?? seed;
    let events = [];
    let final = null;
    for (let tries = 0; ; tries++) {
      const copy = structuredClone(state);
      const fight = make(fightSeed, copy);
      events = [];
      for (let n = 0; n < 400 && !combat.isOver(fight); n++) events.push(...combat.next(fight, copy.hero, { rng: rng.seedRng(fightSeed), ids: copy.ids }));
      final = { outcome: fight.outcome, turns: fight.turn, hp: Object.values(copy.hero.body.parts).reduce((sum, p) => sum + p.hp, 0), stress: copy.hero.mind.stress };
      if (!opts.pick || opts.pick(events, fightSeed)) break;
      if (tries >= 400) throw new Error('fixture: no fight seed satisfies `pick` in 400 tries');
      fightSeed += 1;
    }

    const fight = make(fightSeed, state);
    if (real) {
      const room = state.run.room;
      room.type = 'combat';
      room.phase = 'combat';
      room.prompt = null;
      room.detail = { type: 'combat', encounter, ambush: opts.context?.ambush ?? 'none' };
      room.combat = fight;
      state.run.status = 'room';
    } else state.run = handMadeRun(seed, rng, fight, encounter);
    return { state: JSON.parse(JSON.stringify(state)), fightSeed, real, events, final };
  } finally {
    await sim.close();
  }
}

/**
 * The player's way into the first fight of a new game (needs sim/run). Returns the game seed used, or null while
 * sim/run is a stub.
 */
export async function enterFirstFight(t, { origin = 'templar', from = 11, to = 60 } = {}) {
  const result = await t.eval(
    (o, a, b) => {
      const ds = window.__ds;
      if (!ds.simReady()) return 'stub';
      for (let seed = a; seed < b; seed++) {
        ds.game.newGame({ seed, origin: o, name: 'Aldric' });
        ds.game.enterDungeon('ossuary');
        if (!ds.simReady()) return 'stub';
        const node = ds.state().run?.map.nodes.find((n) => n.row === 0 && n.type === 'combat');
        if (!node) continue;
        ds.game.moveTo(node.id);
        const room = ds.state().run?.room;
        if (room?.phase === 'prompt' && room.prompt?.choices.some((c) => c.id === 'fight' && c.enabled)) ds.game.resolveRoom('fight');
        const after = ds.state().run?.room;
        if (after?.phase === 'combat' && after.combat) return `ok:${seed}`;
      }
      return 'none';
    },
    origin,
    from,
    to,
  );
  if (result === 'stub') return null;
  t.assert(String(result).startsWith('ok:'), `a first-row fight was found: ${result}`);
  return Number(String(result).slice(3));
}

/** What the HUD must show at rest, read from a GameState: hero HP by part and in total, stress, every living foe's HP. */
export function simNumbers(state) {
  const parts = state.hero.body.parts;
  const combat = state.run.room.combat;
  return {
    hp: Object.values(parts).reduce((sum, p) => sum + p.hp, 0),
    stress: state.hero.mind.stress,
    parts: Object.fromEntries(Object.entries(parts).map(([id, p]) => [id, p.hp]).sort()),
    others: combat.combatants.filter((c) => c.alive && c.kind !== 'hero').map((c) => [c.id, Math.max(0, c.hp)]).sort(),
    light: Math.round(combat.light),
  };
}

/** The same numbers as the HUD shows them (data attributes of the test ids). */
export async function hudNumbers(t) {
  return t.eval(() => {
    const num = (id, key = 'value') => Number(document.querySelector(`[data-testid="${id}"]`)?.dataset[key]);
    const parts = [...document.querySelectorAll('[data-testid^="battle-hero-part-"]')].map((e) => [e.dataset.testid.slice('battle-hero-part-'.length), Number(e.dataset.hp)]).sort();
    return {
      hp: num('battle-hero-hp'),
      stress: num('battle-hero-stress'),
      parts: Object.fromEntries(parts),
      others: [...document.querySelectorAll('[data-testid^="battle-enemy-"]')].map((e) => [e.dataset.testid.slice('battle-enemy-'.length), Number(e.dataset.hp)]).sort(),
      light: num('battle-light'),
    };
  });
}

/** Advance the stage clock in slices until `done()` (evaluated in node on `window.__dsBattle.state()`) holds. */
export async function advanceUntil(t, done, { step = 250, max = 240000, label = 'condition' } = {}) {
  for (let spent = 0; spent <= max; spent += step) {
    const s = await t.eval(() => window.__dsBattle?.state() ?? null);
    const screen = await t.screen();
    if (await done(s, screen)) return s;
    await t.eval((ms) => window.__ds.stage.advance(ms), step);
  }
  throw new Error(`battle: ${label} not reached after ${max} ms of stage time`);
}

/** The overlay must never be scrolled (a HUD element hanging over the edge would let focus / clicks drag it). */
export async function assertUnscrolled(t) {
  const scroll = await t.eval(() => [...document.querySelectorAll('.ds-stage__ui, .ds-screen, .ds-screen-host, .bt-hud')].map((e) => `${e.className.split(' ')[0]}:${e.scrollLeft},${e.scrollTop}`).filter((s) => !s.endsWith(':0,0')));
  t.assert(scroll.length === 0, `nothing is scrolled (${scroll.join(' ')})`);
}
