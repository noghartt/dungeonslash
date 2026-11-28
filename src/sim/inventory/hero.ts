/**
 * Hero level: helpers over everything a hero carries. Used by other sim areas (combat consumes belt items, the
 * run eats rations). No access checks here.
 */
import { isNotImplemented } from '../../core/errors';
import { ATTRIBUTES, EQUIP_SLOTS } from '../../data/ids';
import type { EquipSlot, ItemBaseId } from '../../data/ids';
import { usableHands } from '../body';
import { baseOf } from '../items/query';
import { computeStats } from '../stats';
import type { Attributes, Grid, Hero, ItemInstance, ItemLocation, Result } from '../types';
import { acceptsItem, filterTargets, findSpace, mergeIntoGridTx, mergeTargets, placeTx, stackRoom } from './grid';
import { Tx } from './tx';

const ok = <T>(value: T): Result<T> => ({ ok: true, value });

/** The hero's grids: pockets always; belt / backpack / pouch are the contents of the equipped items (or null). */
export function heroGrids(hero: Hero): { pockets: Grid; belt: Grid | null; backpack: Grid | null; pouch: Grid | null } {
  const eq = hero.inventory.equipment;
  return {
    pockets: hero.inventory.pockets,
    belt: eq.belt?.contents ?? null,
    backpack: eq.backpack?.contents ?? null,
    pouch: eq.pouch?.contents ?? null,
  };
}

/** Container grids nested anywhere inside a grid (depth first, in placement order). */
export function nestedGrids(grid: Grid): Grid[] {
  const out: Grid[] = [];
  for (const p of grid.items) {
    if (p.item.contents) {
      out.push(p.item.contents);
      out.push(...nestedGrids(p.item.contents));
    }
  }
  return out;
}

/** Every item inside a grid, at any depth (containers before their contents). */
export function itemsInGrid(grid: Grid): ItemInstance[] {
  const out: ItemInstance[] = [];
  for (const p of grid.items) {
    out.push(p.item);
    if (p.item.contents) out.push(...itemsInGrid(p.item.contents));
  }
  return out;
}

/** Every item the hero has, at any depth (equipment, prepared scrolls, grids, nested containers). */
export function carriedItems(hero: Hero): ItemInstance[] {
  const out: ItemInstance[] = [];
  for (const slot of EQUIP_SLOTS) {
    const item = hero.inventory.equipment[slot];
    if (!item) continue;
    out.push(item);
    if (item.contents) out.push(...itemsInGrid(item.contents));
  }
  for (const s of hero.inventory.scrolls) if (s) out.push(s);
  out.push(...itemsInGrid(hero.inventory.pockets));
  return out;
}

/** Units of a base the hero carries anywhere (rations, torches, keys for the HUD), equipment included. */
export function countItems(hero: Hero, baseId: ItemBaseId): number {
  let n = 0;
  for (const item of carriedItems(hero)) if (item.baseId === baseId) n += item.stack;
  return n;
}

/** Grids in consume order: belt, pockets, backpack, containers inside them, then the pouch and its containers. */
function consumeOrder(hero: Hero): Grid[] {
  const g = heroGrids(hero);
  const main = [g.belt, g.pockets, g.backpack].filter((x): x is Grid => x !== null);
  const out = [...main, ...main.flatMap(nestedGrids)];
  if (g.pouch) out.push(g.pouch, ...nestedGrids(g.pouch));
  return out;
}

/**
 * Remove `count` units of a base from the hero (belt first, then pockets, backpack, containers, pouch). Never
 * takes equipped items or prepared scrolls. `not_found` (nothing changed) when there are not enough.
 */
export function consumeItems(hero: Hero, baseId: ItemBaseId, count: number): Result {
  if (!Number.isInteger(count) || count < 0) return { ok: false, reason: 'invalid' };
  const grids = consumeOrder(hero);
  let available = 0;
  for (const grid of grids) for (const p of grid.items) if (p.item.baseId === baseId) available += p.item.stack;
  if (available < count) return { ok: false, reason: 'not_found' };
  let left = count;
  for (const grid of grids) {
    for (const p of [...grid.items]) {
      if (left <= 0) break;
      if (p.item.baseId !== baseId) continue;
      const take = Math.min(left, p.item.stack);
      p.item.stack -= take;
      left -= take;
      if (p.item.stack <= 0) grid.items.splice(grid.items.indexOf(p), 1);
    }
  }
  return ok(undefined);
}

// --- equipment rules -------------------------------------------------------------------------------------------

/** Final attributes of the hero (sim/stats), or the base attributes until sim/stats is implemented. */
export function heroAttributes(hero: Hero): Attributes {
  try {
    return computeStats(hero).attributes;
  } catch (error) {
    if (!isNotImplemented(error)) throw error;
    return hero.baseAttributes;
  }
}

/** Usable hands (sim/body), or all usable until sim/body is implemented. */
export function heroHands(hero: Hero): { mainHand: boolean; offHand: boolean; twoHanded: boolean } {
  try {
    return usableHands(hero.body);
  } catch (error) {
    if (!isNotImplemented(error)) throw error;
    return { mainHand: true, offHand: true, twoHanded: true };
  }
}

export function isTwoHanded(item: ItemInstance | null | undefined): boolean {
  return !!item && baseOf(item).weapon?.hands === 2;
}

/**
 * Can the item go into this equipment slot? Slot type (`wrong_slot`), usable hands (`hand_unusable`: mainHand
 * needs the right arm, offHand the left, two-handers both), the off hand blocked by a two-hander in the main hand
 * (`two_handed`), attribute requirements (`requirements`). The current occupant of `slot` is ignored (equipping
 * swaps it out), and a two-hander may go into the main hand while the off hand is occupied (`equip` / `moveItem`
 * stow the off-hand item).
 */
export function canEquip(hero: Hero, item: ItemInstance, slot: EquipSlot): Result {
  const base = baseOf(item);
  if (!base.slots?.includes(slot)) return { ok: false, reason: 'wrong_slot' };
  if (slot === 'mainHand' || slot === 'offHand') {
    const hands = heroHands(hero);
    if (slot === 'mainHand' && (!hands.mainHand || (isTwoHanded(item) && !hands.twoHanded))) return { ok: false, reason: 'hand_unusable' };
    if (slot === 'offHand') {
      if (!hands.offHand) return { ok: false, reason: 'hand_unusable' };
      const main = hero.inventory.equipment.mainHand;
      if (main && main.id !== item.id && isTwoHanded(main)) return { ok: false, reason: 'two_handed' };
    }
  }
  if (base.requirements) {
    const attrs = heroAttributes(hero);
    for (const a of ATTRIBUTES) {
      const need = base.requirements[a];
      if (need !== undefined && attrs[a] < need) return { ok: false, reason: 'requirements', message: `${a} ${need}` };
    }
  }
  return ok(undefined);
}

// --- stow --------------------------------------------------------------------------------------------------------

function isBeltItem(belt: Grid | null, item: ItemInstance): boolean {
  return !!belt && acceptsItem(belt.filter, item);
}

/**
 * Where `stow` tries, in order: the belt (belt items), dedicated containers whose filter names the item (scroll
 * case for scrolls, coin purse for coins…), pockets, backpack, other nested containers, the pouch and its
 * containers. Grids owned by the item itself are skipped.
 */
export function stowTargets(hero: Hero, item: ItemInstance): Grid[] {
  const g = heroGrids(hero);
  const nested = [g.pockets, g.backpack, g.belt].filter((x): x is Grid => x !== null).flatMap(nestedGrids);
  const pouchNested = g.pouch ? nestedGrids(g.pouch) : [];
  const dedicated = [...nested, ...pouchNested].filter((grid) => filterTargets(grid.filter, item));
  const list: (Grid | null)[] = [
    isBeltItem(g.belt, item) ? g.belt : null,
    ...dedicated.filter((grid) => !pouchNested.includes(grid)),
    g.pockets,
    g.backpack,
    ...nested.filter((grid) => !dedicated.includes(grid)),
    g.pouch,
    ...pouchNested,
  ];
  const out: Grid[] = [];
  for (const grid of list) if (grid && !out.includes(grid) && grid.owner?.itemId !== item.id) out.push(grid);
  return out;
}

/** stow within a transaction (may leave partial merges on failure: the caller rolls back). */
export function stowTx(hero: Hero, item: ItemInstance, tx: Tx): Result<ItemLocation> {
  const targets = stowTargets(hero, item);
  let last: ItemLocation | null = null;
  // 1. top up existing stacks everywhere, in order
  for (const grid of targets) {
    if (item.stack <= 0) break;
    if (!mergeTargets(grid, item).length) continue;
    const at = mergeIntoGridTx(grid, item, tx);
    if (at) last = { kind: 'grid', gridId: grid.id, ...at };
  }
  if (item.stack <= 0 && last) return ok(last);
  // 2. the rest goes to the first grid with space
  for (const grid of targets) {
    const spot = findSpace(grid, item);
    if (!spot) continue;
    const placed = placeTx(grid, item, spot.x, spot.y, spot.rotated, tx);
    if (placed.ok) return ok({ kind: 'grid', gridId: grid.id, x: spot.x, y: spot.y });
  }
  return { ok: false, reason: 'no_space' };
}

/**
 * Auto-stow into the hero's grids (order: `stowTargets`). Existing stacks are topped up first. On failure
 * (`no_space`) nothing changes. A full merge leaves `item.stack` at 0 (the instance is used up) and returns the
 * location of the last stack it went into.
 */
export function stow(hero: Hero, item: ItemInstance): Result<ItemLocation> {
  const tx = new Tx();
  const res = stowTx(hero, item, tx);
  if (!res.ok) tx.rollback();
  return res;
}

/** Room for more units of a base in existing stacks of the hero's grids (for UI hints). */
export function stackRoomFor(hero: Hero, item: ItemInstance): number {
  let room = 0;
  for (const grid of stowTargets(hero, item)) for (const t of mergeTargets(grid, item)) room += stackRoom(t);
  return room;
}

/**
 * Resize prepared scroll slots to `slots`. Prepared scrolls keep their slot when it still exists; scrolls from
 * removed slots move into free remaining slots, then are stowed; those that fit nowhere are returned (the caller
 * drops them into the stash / loot).
 */
export function syncScrollSlots(hero: Hero, slots: number): ItemInstance[] {
  const n = Math.max(0, Math.floor(slots));
  const scrolls = hero.inventory.scrolls;
  const overflow = scrolls.slice(n).filter((s): s is ItemInstance => s !== null);
  const kept = scrolls.slice(0, n);
  while (kept.length < n) kept.push(null);
  const toStow: ItemInstance[] = [];
  for (const s of overflow) {
    const free = kept.indexOf(null);
    if (free >= 0) kept[free] = s;
    else toStow.push(s);
  }
  scrolls.length = 0;
  scrolls.push(...kept);
  const returned: ItemInstance[] = [];
  for (const s of toStow) if (!stow(hero, s).ok) returned.push(s);
  return returned;
}

/**
 * Death (GDD §9.1, ADR 0007): remove everything equipped and carried except the pouch and its contents. The
 * scroll slots stay (emptied). Returns the lost top-level items (containers still hold their contents).
 */
export function loseCarried(hero: Hero): ItemInstance[] {
  const lost: ItemInstance[] = [];
  const eq = hero.inventory.equipment;
  for (const slot of EQUIP_SLOTS) {
    if (slot === 'pouch') continue;
    const item = eq[slot];
    if (item) lost.push(item);
    eq[slot] = null;
  }
  const scrolls = hero.inventory.scrolls;
  for (let i = 0; i < scrolls.length; i++) {
    const s = scrolls[i];
    if (s) lost.push(s);
    scrolls[i] = null;
  }
  for (const p of hero.inventory.pockets.items) lost.push(p.item);
  hero.inventory.pockets.items = [];
  return lost;
}

