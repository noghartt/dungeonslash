// Seeded fights for the battle scenarios, built in node with the REAL sim (src/sim through Vite's SSR loader) and
// handed to the page with `t.loadState(state)`. Not a scenario (lives in a sub-folder so the runner skips it).
//
// Two ways into a fight:
//  - `buildFight(opts)`: a real run (new game → Ossuary → first combat room, through sim/run) whose room is then
//    given a fight made by `sim/combat.createCombat` for the encounter and fight seed you choose, so a scenario
//    can pick a seed in which, say, a head comes off.
//  - `enterFirstFight(t, opts)`: the player's way, through the controller in the page: new game → enter the
//    Ossuary → move to a first-row combat room → fight.
import { createSimLoader } from '../../lib/sim-loader.mjs';

const CONTEXT = { light: 100, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true };

/**
 * Puts a stack into a belt quick slot, explicitly: the first free slot, or the belt's LAST slot after emptying it.
 * (Not `stow`: where auto-placement puts things is sim-items' business and changes with it.)
 * @returns {number} the slot (x) it went to
 */
export function putOnBelt({ hero, items, inventory, ctx }, baseId, count = 1) {
  const belt = hero.inventory.equipment.belt?.contents;
  if (!belt) throw new Error('fixture: the hero wears no belt');
  const taken = new Set(belt.items.map((p) => p.x));
  let x = Array.from({ length: belt.w }, (_, i) => i).find((i) => !taken.has(i));
  if (x === undefined) {
    x = belt.w - 1;
    belt.items = belt.items.filter((p) => p.x !== x);
  }
  const placed = inventory.placeInGrid(belt, items.createItem(baseId, ctx, { count }), x, 0);
  if (!placed.ok) throw new Error(`fixture: ${baseId} does not go on the belt: ${placed.reason}`);
  return x;
}

/**
 * @param {object} [opts]
 * @param {string} [opts.origin] hero origin (default templar)
 * @param {number} [opts.seed] game seed (default 7)
 * @param {number} [opts.fightSeed] seed of the fight (default: the game seed)
 * @param {string[]} [opts.enemies] creature ids, front to back (default two skeleton soldiers)
 * @param {number} [opts.level] level of the creatures (default 1)
 * @param {string} [opts.dungeon] the dungeon the run is in (default ossuary)
 * @param {(ctx: object) => void} [opts.prepare] edits in the VILLAGE, before the dungeon is entered ({ state, hero, sim modules }):
 *   open a dungeon at the Gate, level the hero
 * @param {object} [opts.context] CombatContext overrides (light, ambush, canFlee…)
 * @param {Record<string, number>} [opts.belt] extra belt items
 * @param {(ctx: object) => void} [opts.edit] edits before the fight is created, with { state, hero, sim modules (stats,
 *   items, inventory, combat, body), ctx }
 * @param {(events: object[], seed: number) => boolean} [opts.pick] search fight seeds from `fightSeed` upward for
 *   the first whose whole event stream (played headless on a copy) satisfies the predicate
 * @returns {Promise<{ state: object, fightSeed: number, events: object[], final: { outcome: string, turns: number, hp: number, stress: number } }>}
 *   `events` and `final` are the fight played headless to its end with no commands: what the page must arrive at
 */
export async function buildFight(opts = {}) {
  const sim = await createSimLoader();
  try {
    const stats = await sim.load('src/sim/stats/index');
    const items = await sim.load('src/sim/items/index');
    const inventory = await sim.load('src/sim/inventory/index');
    const combat = await sim.load('src/sim/combat/index');
    const rng = await sim.load('src/core/rng');
    const run = await sim.load('src/sim/run/index');
    const body = await sim.load('src/sim/body/index');
    const seed = opts.seed ?? 7;
    const origin = opts.origin ?? 'templar';
    const encounter = { enemies: (opts.enemies ?? ['skeleton_soldier', 'skeleton_soldier']).map((id, i) => ({ id, rank: Math.min(4, i + 1), level: opts.level ?? 1 })) };

    // the run around the fight: the real flow
    const state = run.newGame({ seed, origin, name: opts.name ?? 'Aldric' });
    opts.prepare?.({ state, hero: state.hero, stats, items, inventory, combat, body, run, sim: { exp: await sim.load('src/sim/run/expeditions') } });
    const entered = run.enterDungeon(state, opts.dungeon ?? 'ossuary');
    if (!entered.ok) throw new Error(`fixture: enterDungeon refused: ${entered.reason}`);
    const node = state.run.map.nodes.find((n) => n.row === 0 && n.type === 'combat') ?? state.run.map.nodes.find((n) => n.row === 0);
    const moved = run.moveTo(state, node.id);
    if (!moved.ok) throw new Error(`fixture: moveTo refused: ${moved.reason}`);
    if (state.run.room.phase === 'prompt' && state.run.room.prompt?.choices.some((c) => c.id === 'fight' && c.enabled)) run.resolveRoom(state, 'fight');
    const hero = state.hero;
    const ctx = { rng: rng.seedRng(seed + 1), ids: state.ids };
    for (const [baseId, count] of Object.entries(opts.belt ?? {})) putOnBelt({ hero, items, inventory, ctx }, baseId, count);
    opts.edit?.({ state, hero, stats, items, inventory, combat, body, ctx });

    // `owner`: the game state whose hero fights and whose id counter mints the combatants (a copy for rehearsals)
    const make = (fightSeed, owner) =>
      combat.createCombat(owner.hero, encounter, { ...CONTEXT, dungeon: state.run.dungeon, depth: state.run.depth, light: state.run.light, ...(opts.context ?? {}), seed: fightSeed }, { rng: rng.seedRng(fightSeed), ids: owner.ids });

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
    const room = state.run.room;
    room.type = opts.context?.roomType ?? 'combat';
    room.phase = 'combat';
    room.prompt = null;
    room.detail = { type: room.type === 'boss' || room.type === 'elite' ? room.type : 'combat', encounter, ambush: opts.context?.ambush ?? 'none' };
    room.combat = fight;
    state.run.status = 'room';
    if (opts.context?.dungeon) state.run.dungeon = opts.context.dungeon;
    return { state: JSON.parse(JSON.stringify(state)), fightSeed, events, final };
  } finally {
    await sim.close();
  }
}

/** The player's way into the first fight of a new game. Returns the game seed whose first row has a combat room. */
export async function enterFirstFight(t, { origin = 'templar', from = 11, to = 60 } = {}) {
  const result = await t.eval(
    (o, a, b) => {
      const ds = window.__ds;
      for (let seed = a; seed < b; seed++) {
        ds.game.newGame({ seed, origin: o, name: 'Aldric' });
        ds.game.enterDungeon('ossuary');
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
  t.assert(String(result).startsWith('ok:'), `a first-row fight was found: ${result}`);
  return Number(String(result).slice(3));
}

/** What the HUD must show at rest, read from a GameState: hero HP by part and in total, the two life bars (head, torso), stress, every living foe's HP. */
export function simNumbers(state) {
  const parts = state.hero.body.parts;
  const combat = state.run.room.combat;
  return {
    hp: Object.values(parts).reduce((sum, p) => sum + p.hp, 0),
    stress: state.hero.mind.stress,
    vitals: [Math.max(0, parts.head.hp), Math.max(0, parts.torso.hp)],
    parts: Object.fromEntries(Object.entries(parts).map(([id, p]) => [id, p.hp]).sort()),
    others: combat.combatants.filter((c) => c.alive && c.kind !== 'hero').map((c) => [c.id, Math.max(0, c.hp)]).sort(),
    // the light the fight is fought in: the torch plus the hero's own light source (sim/combat effectiveLight)
    light: Math.round(Math.max(0, Math.min(100, combat.light + (combat.combatants.find((c) => c.kind === 'hero')?.stats.lightBonus ?? 0)))),
    torch: Math.round(combat.light),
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
      vitals: [num('battle-hero-head'), num('battle-hero-torso')],
      parts: Object.fromEntries(parts),
      others: [...document.querySelectorAll('[data-testid^="battle-enemy-"]')].map((e) => [e.dataset.testid.slice('battle-enemy-'.length), Number(e.dataset.hp)]).sort(),
      light: num('battle-light'),
      torch: num('battle-light', 'torch'),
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

/** No log line may run under the unfold arrow: the text column ends where the button begins. */
export async function assertLogClear(t) {
  const gap = await t.eval(() => {
    const lines = document.querySelector('[data-testid="battle-log"] .bt-log__lines');
    const arrow = document.querySelector('[data-testid="battle-log-expand"]');
    if (!lines || !arrow) return null;
    // the overlay is scaled to the window: measure in view pixels
    const box = lines.getBoundingClientRect();
    const scale = box.width / lines.offsetWidth || 1;
    const text = box.right / scale - parseFloat(getComputedStyle(lines).paddingRight);
    return Math.round((arrow.getBoundingClientRect().left / scale - text) * 100) / 100;
  });
  t.assert(gap !== null && gap >= 0, `the log's text column ends before the unfold arrow (gap ${gap} view px)`);
}

/**
 * sim/combat's own word on the escalation of a GameState's fight (`escalation(state)`): what the HUD must show.
 * @returns {Promise<{ active: boolean, damageBonus: number, startsAtTurn: number, heroTurn: number, regenStopped: boolean }>}
 */
export async function simEscalation(state) {
  const sim = await createSimLoader();
  try {
    const combat = await sim.load('src/sim/combat/index');
    return combat.escalation(state.run.room.combat);
  } finally {
    await sim.close();
  }
}
