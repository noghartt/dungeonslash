/**
 * Builders for combat tests, the balance bench and tools: heroes with real kits (through sim/stats, sim/items and
 * sim/inventory), encounters, and summaries of event streams. Not used by the game itself.
 */
import { seedRng } from '../../core/rng';
import type { CreatureId, ItemBaseId, OriginId } from '../../data/ids';
import { defaultTactics } from '../../data/skills';
import { clampBody, createBody } from '../body';
import { heroGrids, stow, syncScrollSlots } from '../inventory';
import { createItem } from '../items';
import { allocatableNodes, allocateNode, computeStats, createHero, grantXp, totalXpForLevel } from '../stats';
import type { CombatEvent, CombatEventType, EncounterInstance, GenContext, Hero, ItemInstance, TacticRule } from '../types';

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
  for (const [baseId, count] of Object.entries(opts.belt ?? {})) give(hero, baseId as ItemBaseId, count ?? 1, ctx);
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
