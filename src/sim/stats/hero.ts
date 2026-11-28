/**
 * Hero creation and leveling (GDD §3.2, §3.4).
 */
import { nextId } from '../../core/ids';
import { ATTRIBUTES, MAX_LEVEL } from '../../data/ids';
import type { OriginId } from '../../data/ids';
import { getOrigin } from '../../data/origins';
import { baseAttributes, emptyInventory, healthyBody, calmMind } from '../defaults';
import { canEquip, stow } from '../inventory';
import { baseOf, createItem } from '../items';
import type { Attributes, GenContext, Hero, ItemInstance } from '../types';
import { computeStats } from './compute';

/** XP needed to go from `level` to `level + 1`: round(80 × level^1.6) (GDD §3.4). */
export function xpToNext(level: number): number {
  return Math.round(80 * Math.max(1, level) ** 1.6);
}

/** Total XP from level 1 to reach `level` (for progress displays). */
export function totalXpForLevel(level: number): number {
  let sum = 0;
  for (let l = 1; l < Math.min(level, MAX_LEVEL); l++) sum += xpToNext(l);
  return sum;
}

export function originAttributes(origin: OriginId): Attributes {
  const attrs = baseAttributes(10);
  const spread = getOrigin(origin).attributes;
  for (const a of ATTRIBUTES) attrs[a] += spread[a] ?? 0;
  return attrs;
}

/**
 * A level-1 hero of the origin: attributes, start node allocated, starting kit, full body, full essence, origin
 * tactics (fresh rule ids). Kit placement: (1) items with equipment slots go into the first free slot that
 * `canEquip` accepts (in kit order: weapons, armour, belt, backpack, pouch); (2) scrolls / tomes into prepared
 * scroll slots while there are free ones; (3) everything else is stowed (belt first for belt items, then pockets,
 * backpack, containers). An item that fits nowhere is dropped (the kit tests make sure none is).
 */
export function createHero(opts: { name: string; origin: OriginId }, ctx: GenContext): Hero {
  const origin = getOrigin(opts.origin);
  const hero: Hero = {
    id: nextId(ctx.ids, 'h'),
    name: opts.name.trim() || 'Nameless',
    origin: origin.id,
    level: 1,
    xp: 0,
    skillPoints: 0,
    baseAttributes: originAttributes(origin.id),
    tree: { allocated: [origin.treeStart] },
    body: healthyBody(100),
    mind: calmMind(),
    essence: 0,
    statuses: [],
    inventory: emptyInventory(1),
    tactics: origin.tactics.map((r) => ({ ...structuredClone(r), id: nextId(ctx.ids, 't') })),
  };

  const items: ItemInstance[] = origin.kit.map((k) => createItem(k.baseId, ctx, k.count !== undefined ? { count: k.count } : undefined));
  const rest: ItemInstance[] = [];
  for (const item of items) {
    const slots = baseOf(item).slots ?? [];
    const slot = slots.find((s) => hero.inventory.equipment[s] === null && canEquip(hero, item, s).ok);
    if (slot) hero.inventory.equipment[slot] = item;
    else rest.push(item);
  }

  let stats = computeStats(hero);
  hero.inventory.scrolls = Array.from({ length: stats.stats.scrollSlots }, () => null);
  for (const item of rest) {
    const kind = baseOf(item).kind;
    if (kind === 'scroll' || kind === 'tome') {
      const free = hero.inventory.scrolls.indexOf(null);
      if (free >= 0) {
        hero.inventory.scrolls[free] = item;
        continue;
      }
    }
    stow(hero, item);
  }

  stats = computeStats(hero);
  hero.body = healthyBody(stats.stats.maxHp);
  hero.essence = stats.stats.maxEssence;
  return hero;
}

/**
 * Add XP (already scaled by `xpGain`), level up as often as it reaches, 1 skill point per level. At MAX_LEVEL
 * XP stops accumulating (stays 0).
 */
export function grantXp(hero: Hero, amount: number): { levelsGained: number; level: number } {
  const gain = Number.isFinite(amount) ? Math.max(0, Math.floor(amount)) : 0;
  let levelsGained = 0;
  if (hero.level >= MAX_LEVEL) {
    hero.xp = 0;
    return { levelsGained, level: hero.level };
  }
  hero.xp += gain;
  while (hero.level < MAX_LEVEL && hero.xp >= xpToNext(hero.level)) {
    hero.xp -= xpToNext(hero.level);
    hero.level += 1;
    hero.skillPoints += 1;
    levelsGained += 1;
  }
  if (hero.level >= MAX_LEVEL) hero.xp = 0;
  return { levelsGained, level: hero.level };
}
