/**
 * Hero level: helpers over everything a hero carries. Used by other sim areas (combat consumes belt items, the
 * run eats rations). No access checks here.
 */
import { ATTRIBUTES, EQUIP_SLOTS } from '../../data/ids';
import type { EquipSlot, ItemBaseId } from '../../data/ids';
import { usableHands } from '../body';
import { baseOf } from '../items/query';
import { computeStats } from '../stats';
import type { Attributes, Grid, Hero, ItemInstance, ItemLocation, Result } from '../types';
import { acceptsItem, filterTargets, mergeTargets, spreadTx, stackRoom } from './grid';
import type { MintId } from './grid';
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

/** Every grid the hero carries: pockets, belt, backpack, pouch and all containers nested in them. */
export function allHeroGrids(hero: Hero): Grid[] {
  const g = heroGrids(hero);
  const top = [g.pockets, g.belt, g.backpack, g.pouch].filter((x): x is Grid => x !== null);
  return [...top, ...top.flatMap(nestedGrids)];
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

/** Final attributes of the hero (sim/stats `computeStats`), for equipment requirements. */
export function heroAttributes(hero: Hero): Attributes {
  return computeStats(hero).attributes;
}

/** Usable hands (sim/body). */
export function heroHands(hero: Hero): { mainHand: boolean; offHand: boolean; twoHanded: boolean } {
  return usableHands(hero.body);
}

export function isTwoHanded(item: ItemInstance | null | undefined): boolean {
  return !!item && baseOf(item).weapon?.hands === 2;
}

/**
 * Can the item go into this equipment slot? Slot type (`wrong_slot`), usable hands (`hand_unusable`: mainHand
 * needs the right arm, offHand the left, two-handers both), the off hand blocked by a two-hander in the main hand
 * (`two_handed`), attribute requirements (`requirements`), the secure pouch (`slot_blocked` once a pouch is in the
 * slot: contract-2, the pouch is equipped for good). The current occupant of any other slot is ignored (equipping
 * swaps it out), and a two-hander may go into the main hand while the off hand is occupied (`equip` / `moveItem`
 * stow the off-hand item).
 */
export function canEquip(hero: Hero, item: ItemInstance, slot: EquipSlot): Result {
  const base = baseOf(item);
  if (!base.slots?.includes(slot)) return { ok: false, reason: 'wrong_slot' };
  const pouch = hero.inventory.equipment.pouch;
  if (slot === 'pouch' && pouch && pouch.id !== item.id) return { ok: false, reason: 'slot_blocked' };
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

/**
 * Items `stow` puts on the belt by itself: what the belt is FOR in a fight — consumables / oils usable in combat,
 * ammo (firearms draw it from the belt) — plus the lantern, which works from the belt (GDD §5.1). Rations,
 * torch bundles used between rooms, keys… go to the pack; the player can still hang anything the belt accepts by
 * hand.
 */
export function isBeltWorthy(item: ItemInstance): boolean {
  const base = baseOf(item);
  if (base.id === 'lantern' || base.kind === 'ammo') return true;
  return base.consumable?.usableIn.includes('combat') ?? false;
}

function isBeltItem(belt: Grid | null, item: ItemInstance): boolean {
  return !!belt && acceptsItem(belt.filter, item) && isBeltWorthy(item);
}

/**
 * Where `stow` tries, in order (play-opus #661): the belt for combat-usable items (`isBeltWorthy`), containers in
 * the pack / pockets / belt whose filter names the item (scroll case, apothecary box, coin purse), the backpack,
 * the pockets, other nested containers. The secure pouch is filled only by hand. Grids owned by the item itself
 * are skipped.
 */
export function stowTargets(hero: Hero, item: ItemInstance): Grid[] {
  const g = heroGrids(hero);
  const nested = [g.backpack, g.pockets, g.belt].filter((x): x is Grid => x !== null).flatMap(nestedGrids);
  const dedicated = nested.filter((grid) => filterTargets(grid.filter, item));
  const list: (Grid | null)[] = [
    isBeltItem(g.belt, item) ? g.belt : null,
    ...dedicated,
    g.backpack,
    g.pockets,
    ...nested.filter((grid) => !dedicated.includes(grid)),
  ];
  const out: Grid[] = [];
  for (const grid of list) if (grid && !out.includes(grid) && grid.owner?.itemId !== item.id) out.push(grid);
  return out;
}

/**
 * Grids that `stow` tops up but does not otherwise fill: the belt, when it accepts the item and `stowTargets` left it
 * out (a ration the player hung there by hand still gets the found rations). Never the secure pouch.
 */
export function mergeOnlyTargets(hero: Hero, item: ItemInstance, targets: readonly Grid[]): Grid[] {
  const belt = heroGrids(hero).belt;
  if (!belt || targets.includes(belt) || !acceptsItem(belt.filter, item) || belt.owner?.itemId === item.id) return [];
  return mergeTargets(belt, item).length ? [belt] : [];
}

/** stow within a transaction (may leave partial merges on failure: the caller rolls back). */
export function stowTx(hero: Hero, item: ItemInstance, tx: Tx, mint?: MintId): Result<ItemLocation> {
  // An item already in ANY of the hero's grids (the pouch too, which is not a target) is taken out first, so it
  // is re-placed and never left in two places (rev-sim #676).
  for (const grid of allHeroGrids(hero)) if (grid.items.some((p) => p.item.id === item.id)) tx.remove(grid, item.id);
  const targets = stowTargets(hero, item);
  const res = spreadTx(targets, item, tx, mint, mergeOnlyTargets(hero, item, targets));
  if (!res.ok) return res;
  return ok({ kind: 'grid', gridId: res.value.grid.id, x: res.value.x, y: res.value.y });
}

/**
 * Auto-stow into the hero's grids (order: `stowTargets`; never the secure pouch). The item must be loose (just created / taken out) or
 * already in one of the hero's grids (it is then re-placed); equipped items and prepared scrolls are refused
 * (`invalid`). Existing stacks are topped up first. On failure
 * (`no_space`) nothing changes. A full merge leaves `item.stack` at 0 (the instance is used up) and returns the
 * location of the last stack it went into.
 */
export function stow(hero: Hero, item: ItemInstance): Result<ItemLocation> {
  // Equipped items and prepared scrolls must be taken off first (state level: `unequip` / `unprepareScroll`).
  const eq = hero.inventory.equipment;
  if (EQUIP_SLOTS.some((slot) => eq[slot]?.id === item.id) || hero.inventory.scrolls.some((s) => s?.id === item.id)) {
    return { ok: false, reason: 'invalid', message: 'take the item off first' };
  }
  const tx = new Tx();
  const res = stowTx(hero, item, tx);
  if (!res.ok) tx.rollback();
  return res;
}

/** Room for more units of a base in existing stacks of the hero's grids (for UI hints). */
export function stackRoomFor(hero: Hero, item: ItemInstance): number {
  let room = 0;
  const targets = stowTargets(hero, item);
  for (const grid of [...mergeOnlyTargets(hero, item, targets), ...targets]) for (const t of mergeTargets(grid, item)) room += stackRoom(t, grid);
  return room;
}

/**
 * The prepared scroll slots for a `scrollSlots` stat of `slots` (coordinator rulings #476 / #483): GROW to the
 * stat with empty slots at the end; TRIM only TRAILING empty slots beyond the stat; never displace a prepared
 * scroll. Slots at index ≥ the stat are SEALED (a scroll there is kept but not castable — sim/combat — until the
 * stat recovers or the player unprepares it; holes before a sealed scroll are allowed). Result:
 * `length === slots || (length > slots && last slot occupied)`.
 */
export function scrollSlotsFor(scrolls: readonly (ItemInstance | null)[], slots: number): (ItemInstance | null)[] {
  const n = Math.max(0, Math.floor(slots));
  const next = scrolls.slice();
  while (next.length < n) next.push(null);
  while (next.length > n && next[next.length - 1] === null) next.pop();
  return next;
}

/** Is prepared scroll slot `index` sealed for a `scrollSlots` stat of `slots`? */
export function isScrollSlotSealed(index: number, slots: number): boolean {
  return index >= Math.max(0, Math.floor(slots));
}

/**
 * Resize prepared scroll slots to the `scrollSlots` stat (`scrollSlotsFor`: grow, trim trailing empty excess,
 * seal the rest). Mutates `hero.inventory.scrolls` in place. Nothing is ever displaced, so it returns `[]`
 * (the return value is kept for the contract signature).
 */
export function syncScrollSlots(hero: Hero, slots: number): ItemInstance[] {
  const scrolls = hero.inventory.scrolls;
  const next = scrollSlotsFor(scrolls, slots);
  scrolls.length = 0;
  scrolls.push(...next);
  return [];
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

