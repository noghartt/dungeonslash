/**
 * Builders for combat tests, the balance bench and tools: heroes with real kits (through sim/stats, sim/items and
 * sim/inventory), encounters, and summaries of event streams. Not used by the game itself.
 */
import { seedRng } from '../../core/rng';
import type { CreatureId, ItemBaseId, OriginId, StatKey } from '../../data/ids';
import { defaultTactics } from '../../data/skills';
import { clampBody, createBody } from '../body';
import { heroGrids, placeInGrid, removeFromGrid, stow, syncScrollSlots } from '../inventory';
import { createItem } from '../items';
import { allocatableNodes, allocateNode, computeStats, createHero, grantXp, totalXpForLevel } from '../stats';
import { ATB_GAUGE_MAX } from '../types';
import type { CombatContext, CombatEvent, CombatEventType, CombatState, Combatant, EncounterInstance, GenContext, Hero, ItemInstance, TacticRule } from '../types';
import { makeFight } from './fight';
import type { Fight } from './fight';
import { createCombat, heroCombatant, isOver, next } from './index';

export function genContext(seed = 1): GenContext {
  return { rng: seedRng(seed), ids: { next: 1 } };
}

export interface HeroOptions {
  seed?: number;
  /** Level to raise the hero to; each level's point goes into the first allocatable tree node. */
  level?: number;
  /** `combat` (default): the default tactics of src/data/skills; `origin`: what `createHero` gave; or a list. */
  tactics?: 'combat' | 'origin' | TacticRule[];
  /** Extra belt items (stowed; anything that does not fit the belt goes to pockets / backpack). */
  belt?: Partial<Record<ItemBaseId, number>>;
  /** Take these bases off the belt first (a hunter without bullets, a gravedigger without the lantern). */
  unbelt?: ItemBaseId[];
  /**
   * Items a test needs IN A BELT QUICK SLOT, whatever the kit's belt looks like (auto-placement and kits change):
   * each goes into the first free slot; with none free, the last slot is emptied for it.
   */
  quick?: Partial<Record<ItemBaseId, number>>;
  /** Scrolls / tomes to prepare (base ids), replacing the kit's when given. */
  scrolls?: ItemBaseId[];
  /** Replace an equipment slot with a fresh common item of this base. */
  equip?: Partial<Record<'mainHand' | 'offHand' | 'head' | 'chest' | 'hands' | 'legs' | 'feet', ItemBaseId | null>>;
}

/** A hero of an origin with its real starting kit, healed to full. */
export function makeHero(origin: OriginId, opts: HeroOptions = {}): Hero {
  const ctx = genContext(opts.seed ?? 1);
  const hero = createHero({ name: 'Test', origin }, ctx);
  if (opts.level && opts.level > 1) {
    grantXp(hero, totalXpForLevel(opts.level));
    while (hero.skillPoints > 0) {
      const node = allocatableNodes(hero)[0];
      if (!node || !allocateNode(hero, node).ok) break;
    }
  }
  if (opts.equip) {
    for (const [slot, baseId] of Object.entries(opts.equip)) {
      hero.inventory.equipment[slot as keyof typeof opts.equip] = baseId ? createItem(baseId, ctx) : null;
    }
  }
  if (opts.scrolls) {
    const slots = Math.max(opts.scrolls.length, computeStats(hero).stats.scrollSlots);
    hero.inventory.scrolls = Array.from({ length: slots }, (_, i) => {
      const baseId = opts.scrolls?.[i];
      return baseId ? createItem(baseId, ctx) : null;
    });
  } else syncScrollSlots(hero, computeStats(hero).stats.scrollSlots);
  const belt = hero.inventory.equipment.belt?.contents;
  if (belt && opts.unbelt) belt.items = belt.items.filter((p) => !opts.unbelt?.includes(p.item.baseId));
  for (const [baseId, count] of Object.entries(opts.belt ?? {})) give(hero, baseId as ItemBaseId, count ?? 1, ctx);
  const placed = new Set<string>();
  for (const [baseId, count] of Object.entries(opts.quick ?? {})) placed.add(putOnBelt(hero, baseId as ItemBaseId, count ?? 1, ctx, placed).id);
  if (opts.tactics === undefined || opts.tactics === 'combat') hero.tactics = defaultTactics(origin);
  else if (opts.tactics !== 'origin') hero.tactics = opts.tactics;
  restore(hero);
  return hero;
}

/** Full HP on a healthy body, full essence, no stress. Wounds and prosthetics are left alone. */
export function restore(hero: Hero): void {
  const stats = computeStats(hero).stats;
  const fresh = createBody(stats.maxHp);
  for (const [id, part] of Object.entries(hero.body.parts)) {
    if (part.condition === 'ok') part.hp = fresh.parts[id as keyof typeof fresh.parts].hp;
  }
  hero.body.deathsDoor = false;
  clampBody(hero.body, stats.maxHp);
  hero.essence = Math.round(stats.maxEssence);
  hero.mind.stress = 0;
}

/** Stow `count` units of a base on the hero (belt first for belt items). Returns the created stack. */
export function give(hero: Hero, baseId: ItemBaseId, count: number, ctx: GenContext): ItemInstance {
  const item = createItem(baseId, ctx, { count });
  stow(hero, item);
  return item;
}

/**
 * Put a fresh stack into a belt quick slot by position, never by what the kit happens to hold there: the first
 * free slot, else the belt's last slot is emptied for it (never one of `keep`).
 */
export function putOnBelt(hero: Hero, baseId: ItemBaseId, count: number, ctx: GenContext, keep: ReadonlySet<string> = new Set()): ItemInstance {
  const belt = heroGrids(hero).belt;
  if (!belt) throw new Error('putOnBelt: the hero wears no belt');
  const item = createItem(baseId, ctx, { count });
  const free = (): number => {
    for (let x = 0; x < belt.w; x++) if (!belt.items.some((p) => p.x === x)) return x;
    return -1;
  };
  let x = free();
  if (x < 0) {
    // The last slot that an earlier `quick` item does not hold.
    const evictable = belt.items.filter((p) => !keep.has(p.item.id));
    if (evictable.length === 0) throw new Error('putOnBelt: more quick items than the belt has slots');
    const last = evictable.reduce((a, p) => (p.x > a.x ? p : a));
    removeFromGrid(belt, last.item.id);
    x = free();
  }
  const res = placeInGrid(belt, item, x, 0);
  if (!res.ok) throw new Error(`putOnBelt: ${baseId} does not go into quick slot ${x} (${res.reason})`);
  return item;
}

/** Units of a base in the belt's quick slots. */
export function beltCount(hero: Hero, baseId: ItemBaseId): number {
  let n = 0;
  for (const p of heroGrids(hero).belt?.items ?? []) if (p.item.baseId === baseId) n += p.item.stack;
  return n;
}

/** Creatures in rank order at one level. */
export function encounterOf(creatures: readonly CreatureId[], level = 1): EncounterInstance {
  return { enemies: creatures.map((id, i) => ({ id, rank: Math.min(4, i + 1) as 1 | 2 | 3 | 4, level })) };
}

export function eventsOf<T extends CombatEventType>(events: readonly CombatEvent[], type: T): Extract<CombatEvent, { type: T }>[] {
  return events.filter((e): e is Extract<CombatEvent, { type: T }> => e.type === type);
}

export function logText(events: readonly CombatEvent[]): string[] {
  return eventsOf(events, 'log').map((e) => e.text);
}

// --- fights for tests -------------------------------------------------------------------------------------------

export interface TestFight {
  state: CombatState;
  hero: Hero;
  ctx: GenContext;
  /** A working context for calling rule functions directly; its `out` collects their events. */
  f: Fight;
  heroC: Combatant;
  enemies: Combatant[];
  /** One `next()`. */
  step(): CombatEvent[];
  /** `next()` until the fight is over (or `max` steps); returns every event. */
  run(max?: number): CombatEvent[];
}

/** A fight ready to step: a hero (or an origin's starter) against creatures in rank order. */
export function startFight(
  hero: Hero | OriginId,
  creatures: readonly CreatureId[] | EncounterInstance,
  opts: { seed?: number; level?: number; context?: Partial<CombatContext> } = {},
): TestFight {
  const h = typeof hero === 'string' ? makeHero(hero) : hero;
  const encounter = Array.isArray(creatures) ? encounterOf(creatures as readonly CreatureId[], opts.level ?? 1) : (creatures as EncounterInstance);
  const context: CombatContext = { seed: opts.seed ?? 1, light: 100, dungeon: 'ossuary', depth: opts.level ?? 1, roomType: 'combat', ambush: 'none', canFlee: true, ...(opts.context ?? {}) };
  const ctx: GenContext = { rng: seedRng(999), ids: { next: 5000 } };
  const state = createCombat(h, encounter, context, ctx);
  const f = makeFight(state, h, ctx.ids);
  const t: TestFight = {
    state,
    hero: h,
    ctx,
    f,
    heroC: heroCombatant(state),
    enemies: state.combatants.filter((c) => c.side === 'enemy'),
    step: () => next(state, h, ctx),
    run: (max = 1000) => {
      const out: CombatEvent[] = [];
      for (let i = 0; i < max && !isOver(state); i++) for (const e of next(state, h, ctx)) out.push(e);
      return out;
    },
  };
  return t;
}

/** Pin one of the hero's stats for a test (both the stored value and the layers the engine folds). */
export function setHeroStat(t: TestFight, key: StatKey, value: number): void {
  t.heroC.stats[key] = value;
  if (t.state.tally) (t.state.tally.heroLayers ??= {})[key] = [value, 0, 1];
}

/** Put a combatant next in line. */
export function actNext(t: TestFight, c: Combatant): void {
  for (const x of t.state.combatants) x.gauge = x === c ? ATB_GAUGE_MAX - 1 : Math.min(x.gauge, 1);
}

/**
 * Objects reachable twice inside `value` ("$.a.b: shared with $.c"). A save is a JSON round trip: it turns one
 * shared object into two copies, so a state that relied on the sharing would behave differently after a reload.
 * Nothing in a `CombatState`, or between it and the `Hero`, may be shared.
 */
export function sharedReferences(value: unknown, limit = 10): string[] {
  const seen = new Map<object, string>();
  const out: string[] = [];
  const walk = (v: unknown, path: string): void => {
    if (out.length >= limit || v === null || typeof v !== 'object') return;
    const first = seen.get(v);
    if (first !== undefined) {
      out.push(`${path}: shared with ${first}`);
      return;
    }
    seen.set(v, path);
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
  };
  walk(value, '$');
  return out;
}
