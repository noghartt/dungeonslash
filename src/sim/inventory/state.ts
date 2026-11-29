/**
 * State level: find player-owned items and grids in a `GameState` and move them between places, enforcing the
 * access table on `InventoryAccess` (types.ts) for source and target. Every action runs inside a `Tx` and rolls
 * back on failure, so `{ ok: false }` leaves the state untouched; `canPlace` is a dry run of `moveItem`.
 */
import { nextId } from '../../core/ids';
import { BODY_PARTS, EQUIP_SLOTS, ITEM_KINDS, RARITIES } from '../../data/ids';
import type { EquipSlot } from '../../data/ids';
import { partMaxHp } from '../body';
import { baseOf, itemName, itemValue } from '../items/query';
import { computeStats } from '../stats';
import type {
  FailReason,
  GameState,
  Grid,
  GridId,
  Hero,
  InstanceId,
  InventoryAccess,
  ItemInstance,
  ItemLocation,
  ItemTarget,
  PlacementCheck,
  Result,
} from '../types';
import { autoPlaceTx, checkGrid, findSpace, mergeIntoGridTx, placeTx, placementOf, spreadTx, rotateInGrid, splitOffTx, stackCap, stackRoom, transferUnitsTx } from './grid';
import type { MintId } from './grid';
import { canEquip, isScrollSlotSealed, isTwoHanded, mergeOnlyTargets, scrollSlotsFor, stowTargets, stowTx } from './hero';
import { Tx } from './tx';

type Root = 'hero' | 'scrolls' | 'stash' | 'loot';

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const no = <T = never>(reason: FailReason, message?: string): Result<T> => (message ? { ok: false, reason, message } : { ok: false, reason });

interface Located {
  item: ItemInstance;
  location: ItemLocation;
  /** The grid holding it (grid locations). */
  grid: Grid | null;
}

function searchGrid(grid: Grid, itemId: InstanceId): Located | null {
  for (const p of grid.items) {
    if (p.item.id === itemId) return { item: p.item, location: { kind: 'grid', gridId: grid.id, x: p.x, y: p.y }, grid };
    if (p.item.contents) {
      const inner = searchGrid(p.item.contents, itemId);
      if (inner) return inner;
    }
  }
  return null;
}

/** Find a player-owned item and its immediate location (equipment, scroll slots, hero grids, stash, loot). */
export function locate(state: GameState, itemId: InstanceId): Located | null {
  const hero = state.hero;
  if (hero) {
    for (const slot of EQUIP_SLOTS) {
      const item = hero.inventory.equipment[slot];
      if (!item) continue;
      if (item.id === itemId) return { item, location: { kind: 'equip', slot }, grid: null };
      if (item.contents) {
        const inner = searchGrid(item.contents, itemId);
        if (inner) return inner;
      }
    }
    const scrolls = hero.inventory.scrolls;
    for (let index = 0; index < scrolls.length; index++) {
      const s = scrolls[index];
      if (s && s.id === itemId) return { item: s, location: { kind: 'scroll', index }, grid: null };
    }
    const inPockets = searchGrid(hero.inventory.pockets, itemId);
    if (inPockets) return inPockets;
  }
  const inStash = searchGrid(state.village.stash, itemId);
  if (inStash) return inStash;
  const loot = state.run?.room?.loot;
  if (loot) return searchGrid(loot, itemId);
  return null;
}

/**
 * Find a grid by id among the player's places: hero grids, stash, room loot and any container item inside them.
 * Shop stock is not searched (see `ItemLocation`).
 */
export function findGrid(state: GameState, gridId: GridId): Grid | null {
  if (gridId === 'pockets') return state.hero?.inventory.pockets ?? null;
  if (gridId === 'stash') return state.village.stash;
  if (gridId === 'loot') return state.run?.room?.loot ?? null;
  const m = /^item:(.+)$/.exec(gridId);
  if (!m || m[1] === undefined) return null;
  return locate(state, m[1])?.item.contents ?? null;
}

/**
 * Find a player-owned item by id and say where it is: equipment, prepared scrolls, hero grids, stash, room loot,
 * nested containers. Items in shop stock / buyback are NOT found: use `getShopState` (sim/village).
 */
export function findItem(state: GameState, itemId: InstanceId): { item: ItemInstance; location: ItemLocation } | null {
  const found = locate(state, itemId);
  return found ? { item: found.item, location: found.location } : null;
}

function rootOfGrid(state: GameState, gridId: GridId): Root | null {
  if (gridId === 'pockets') return state.hero ? 'hero' : null;
  if (gridId === 'stash') return 'stash';
  if (gridId === 'loot') return state.run?.room?.loot ? 'loot' : null;
  const m = /^item:(.+)$/.exec(gridId);
  if (!m || m[1] === undefined) return null;
  const holder = locate(state, m[1]);
  if (!holder || !holder.item.contents) return null;
  return rootOfLocation(state, holder.location);
}

function rootOfLocation(state: GameState, loc: ItemLocation): Root | null {
  if (loc.kind === 'grid') return rootOfGrid(state, loc.gridId);
  if (!state.hero) return null;
  return loc.kind === 'equip' ? 'hero' : 'scrolls';
}

function refersToLoot(place: ItemLocation | GridId): boolean {
  return place === 'loot' || (typeof place === 'object' && place.kind === 'grid' && place.gridId === 'loot');
}

/**
 * May inventory actions touch this place right now? Implements the table on `InventoryAccess` (types.ts):
 * stash only in the village, room loot only while the room has a loot pile, scroll slots only in the village or
 * a Rest room, nothing during a fight or after the run ended. A nested container inherits the rule of the place
 * its outermost holder is in.
 */
export function canAccess(state: GameState, place: ItemLocation | GridId): InventoryAccess {
  if (!state.hero) return no('invalid');
  const run = state.run;
  if (run) {
    if (run.status === 'dead' || run.status === 'extracted') return no('not_in_run');
    if (run.room?.phase === 'combat') return no('in_combat');
  }
  const root = typeof place === 'string' ? rootOfGrid(state, place) : rootOfLocation(state, place);
  if (!root) {
    if (refersToLoot(place)) return no(run ? 'unavailable' : 'not_in_run');
    return no('not_found');
  }
  switch (root) {
    case 'hero':
    case 'loot':
      return ok(undefined);
    case 'scrolls':
      return !run || run.room?.type === 'rest' ? ok(undefined) : no('unavailable');
    case 'stash':
      return run ? no('not_in_village') : ok(undefined);
  }
}

// --- move engine -------------------------------------------------------------------------------------------------

function stripTarget(target: ItemTarget): ItemLocation {
  if (target.kind === 'grid') return { kind: 'grid', gridId: target.gridId, x: target.x, y: target.y };
  if (target.kind === 'equip') return { kind: 'equip', slot: target.slot };
  return { kind: 'scroll', index: target.index };
}

const isPouch = (loc: ItemLocation): boolean => loc.kind === 'equip' && loc.slot === 'pouch';
const isSpellItem = (item: ItemInstance): boolean => {
  const kind = baseOf(item).kind;
  return kind === 'scroll' || kind === 'tome';
};

/** New instance ids from `GameState.ids`, undone with the transaction. */
function minter(state: GameState, tx: Tx): MintId {
  return () => {
    const before = state.ids.next;
    const id = nextId(state.ids, 'i');
    const after = state.ids.next;
    state.ids.next = before;
    tx.set(state.ids, 'next', after);
    return id;
  };
}

const POUCH_LOCKED = 'the secure pouch stays in its slot';

/** Remove an item from where it is. */
function detach(state: GameState, hero: Hero, found: Located, tx: Tx): void {
  const loc = found.location;
  if (loc.kind === 'grid' && found.grid) tx.remove(found.grid, found.item.id);
  else if (loc.kind === 'equip') tx.set(hero.inventory.equipment, loc.slot, null);
  else if (loc.kind === 'scroll') tx.set(hero.inventory.scrolls, loc.index, null);
}

/**
 * Put an item that was displaced (swap occupant, off hand pushed out by a two-hander) somewhere: its preferred
 * location (where the incoming item came from), else stowed on the hero, else the stash (village) or the room's
 * loot pile (run).
 */
function relocate(state: GameState, hero: Hero, item: ItemInstance, preferred: ItemLocation | null, tx: Tx): Result {
  if (preferred?.kind === 'grid') {
    const grid = findGrid(state, preferred.gridId);
    if (grid) {
      const check = checkGrid(grid, item, preferred.x, preferred.y, item.rotated, new Set([item.id]));
      if (check.ok && !check.mergeInto) {
        tx.add(grid, { x: preferred.x, y: preferred.y, item });
        if (grid.mode === 'slots' && item.rotated) tx.set(item, 'rotated', false);
        return ok(undefined);
      }
    }
  } else if (preferred?.kind === 'equip') {
    if (!hero.inventory.equipment[preferred.slot] && canEquip(hero, item, preferred.slot).ok) {
      tx.set(hero.inventory.equipment, preferred.slot, item);
      return ok(undefined);
    }
  } else if (preferred?.kind === 'scroll') {
    const stat = computeStats(hero, state.run ? { light: state.run.light, buffs: state.run.buffs } : {}).stats.scrollSlots;
    if (isSpellItem(item) && preferred.index < hero.inventory.scrolls.length && !hero.inventory.scrolls[preferred.index] && !isScrollSlotSealed(preferred.index, stat)) {
      tx.set(hero.inventory.scrolls, preferred.index, item);
      return ok(undefined);
    }
  }
  if (stowTx(hero, item, tx, minter(state, tx)).ok) return ok(undefined);
  if (!state.run) {
    if (autoPlaceTx(state.village.stash, item, tx, minter(state, tx)).ok) return ok(undefined);
  } else if (state.run.room?.loot) {
    if (autoPlaceTx(state.run.room.loot, item, tx, minter(state, tx)).ok) return ok(undefined);
  }
  return no('no_space');
}

interface MoveOutcome {
  swapped?: InstanceId;
  merged: boolean;
  newItemId?: InstanceId;
  check: PlacementCheck;
}

type MoveResult = { ok: true; value: MoveOutcome } | { ok: false; reason: FailReason; message?: string; check?: PlacementCheck };

function doMove(state: GameState, itemId: InstanceId, target: ItemTarget, count: number | undefined, tx: Tx): MoveResult {
  const hero = state.hero;
  if (!hero) return no('invalid');
  const src = locate(state, itemId);
  if (!src) return no('not_found');
  const dest = stripTarget(target);
  const accSrc = canAccess(state, src.location);
  if (!accSrc.ok) return accSrc;
  const accDst = canAccess(state, dest);
  if (!accDst.ok) return accDst;
  if (isPouch(src.location) || isPouch(dest)) return no('slot_blocked', POUCH_LOCKED);

  const item = src.item;
  let units = count ?? item.stack;
  if (!Number.isInteger(units) || units < 1 || units > item.stack) return no('invalid');
  let partial = units < item.stack;

  if (target.kind === 'grid') {
    const grid = findGrid(state, target.gridId);
    if (!grid) return no('not_found');
    const rotated = grid.mode === 'slots' ? false : (target.rotated ?? item.rotated);
    // A stack larger than this grid allows (out of a coin purse) moves at most what fits.
    const cap = stackCap(grid, item);
    if (units > cap) {
      units = cap;
      partial = true;
    }

    if (partial) {
      const phantom: ItemInstance = { ...item, id: '\u0000split', stack: units };
      const check = checkGrid(grid, phantom, target.x, target.y, rotated, new Set());
      if (check.ok && check.mergeInto) {
        if (check.mergeInto === item.id) return { ok: false, reason: 'invalid', check };
        const into = placementOf(grid, check.mergeInto)?.item;
        if (!into) return no('not_found');
        const moved = Math.min(units, stackRoom(into, grid));
        transferUnitsTx(item, into, moved, tx);
        if (item.stack <= 0) detach(state, hero, src, tx);
        return ok({ merged: true, newItemId: into.id, check });
      }
      if (!check.ok) return { ok: false, reason: check.reason ?? 'invalid', check };
      const id = minter(state, tx)();
      const piece = splitOffTx(item, id, units, tx);
      piece.rotated = rotated;
      tx.add(grid, { x: target.x, y: target.y, item: piece });
      return ok({ merged: false, newItemId: id, check });
    }

    const check = checkGrid(grid, item, target.x, target.y, rotated, new Set([item.id]));
    if (check.ok && check.mergeInto) {
      const into = placementOf(grid, check.mergeInto)?.item;
      if (!into) return no('not_found');
      const moved = Math.min(item.stack, stackRoom(into, grid));
      transferUnitsTx(item, into, moved, tx);
      if (item.stack <= 0) detach(state, hero, src, tx);
      return ok({ merged: true, check });
    }
    if (check.ok) {
      const own = src.grid === grid ? placementOf(grid, item.id) : undefined;
      if (own) {
        if (own.x !== target.x) tx.set(own, 'x', target.x);
        if (own.y !== target.y) tx.set(own, 'y', target.y);
      } else {
        detach(state, hero, src, tx);
        tx.add(grid, { x: target.x, y: target.y, item });
      }
      if (item.rotated !== rotated) tx.set(item, 'rotated', rotated);
      return ok({ merged: false, check });
    }
    if (check.swapWith) {
      const occupant = placementOf(grid, check.swapWith)?.item;
      if (!occupant) return { ok: false, reason: check.reason ?? 'overlap', check };
      detach(state, hero, src, tx);
      tx.remove(grid, occupant.id);
      tx.add(grid, { x: target.x, y: target.y, item });
      if (item.rotated) tx.set(item, 'rotated', false);
      const back = relocate(state, hero, occupant, src.location, tx);
      if (!back.ok) return { ok: false, reason: check.reason ?? 'overlap', check };
      return ok({ swapped: occupant.id, merged: false, check: { ...check, ok: true, reason: undefined } as PlacementCheck });
    }
    return { ok: false, reason: check.reason ?? 'invalid', check };
  }

  if (partial) return no('invalid');
  const empty: PlacementCheck = { ok: true, cells: [] };

  if (target.kind === 'equip') {
    const slot = target.slot;
    if (src.location.kind === 'equip' && src.location.slot === slot) return ok({ merged: false, check: empty });
    const can = canEquip(hero, item, slot);
    if (!can.ok) return { ok: false, reason: can.reason, ...(can.message ? { message: can.message } : {}), check: { ok: false, reason: can.reason, cells: [] } };
    detach(state, hero, src, tx);
    const occupant = hero.inventory.equipment[slot];
    tx.set(hero.inventory.equipment, slot, item);
    if (item.rotated) tx.set(item, 'rotated', false);
    if (occupant) {
      const back = relocate(state, hero, occupant, src.location, tx);
      if (!back.ok) return no('no_space');
    }
    if (slot === 'mainHand' && isTwoHanded(item)) {
      const off = hero.inventory.equipment.offHand;
      if (off) {
        tx.set(hero.inventory.equipment, 'offHand', null);
        const moved = relocate(state, hero, off, null, tx);
        if (!moved.ok) return no('two_handed', 'no room for the off-hand item');
      }
    }
    const check: PlacementCheck = occupant ? { ok: true, cells: [], swapWith: occupant.id } : empty;
    return ok({ merged: false, check, ...(occupant ? { swapped: occupant.id } : {}) });
  }

  // prepared scroll slot
  const index = target.index;
  if (!isSpellItem(item)) return { ok: false, reason: 'wrong_slot', check: { ok: false, reason: 'wrong_slot', cells: [] } };
  if (!Number.isInteger(index) || index < 0 || index >= hero.inventory.scrolls.length) {
    return { ok: false, reason: 'out_of_bounds', check: { ok: false, reason: 'out_of_bounds', cells: [] } };
  }
  const stat = computeStats(hero, state.run ? { light: state.run.light, buffs: state.run.buffs } : {}).stats.scrollSlots;
  if (isScrollSlotSealed(index, stat)) {
    return { ok: false, reason: 'unavailable', message: 'that scroll slot is sealed', check: { ok: false, reason: 'unavailable', cells: [] } };
  }
  if (src.location.kind === 'scroll' && src.location.index === index) return ok({ merged: false, check: empty });
  detach(state, hero, src, tx);
  const occupant = hero.inventory.scrolls[index] ?? null;
  tx.set(hero.inventory.scrolls, index, item);
  if (item.rotated) tx.set(item, 'rotated', false);
  if (occupant) {
    const back = relocate(state, hero, occupant, src.location, tx);
    if (!back.ok) return no('no_space');
  }
  const check: PlacementCheck = occupant ? { ok: true, cells: [], swapWith: occupant.id } : empty;
  return ok({ merged: false, check, ...(occupant ? { swapped: occupant.id } : {}) });
}

/** Equipped items and prepared scrolls, by reference: when any of them changes, the hero is reconciled. */
const equipSnapshot = (hero: Hero | null): (ItemInstance | null)[] =>
  hero ? [...EQUIP_SLOTS.map((slot) => hero.inventory.equipment[slot]), ...hero.inventory.scrolls] : [];
const changed = (a: readonly (ItemInstance | null)[], b: readonly (ItemInstance | null)[]): boolean => a.length !== b.length || a.some((x, i) => x !== b[i]);

/**
 * After the equipment or the prepared scrolls changed: fold the new maxima into the hero with the run's stat
 * context. Current HP per part and essence are CAPPED at the new maxima but never raised (swapping gear never
 * heals); prepared scroll slots follow `scrollSlotsFor` (grow, trim empty excess, seal occupied excess — never
 * displaced, coordinator #476).
 */
function reconcileTx(state: GameState, hero: Hero, tx: Tx): Result {
  const run = state.run;
  const stats = computeStats(hero, run ? { light: run.light, buffs: run.buffs } : {}).stats;
  const scrolls = hero.inventory.scrolls;
  const next = scrollSlotsFor(scrolls, stats.scrollSlots);
  if (next.length !== scrolls.length || next.some((x, i) => x !== scrolls[i])) tx.set(hero.inventory, 'scrolls', next);
  for (const part of BODY_PARTS) {
    const max = partMaxHp(stats.maxHp, part);
    const p = hero.body.parts[part];
    if (p.hp > max) tx.set(p, 'hp', Math.max(0, max));
  }
  const maxEssence = Math.max(0, Math.floor(stats.maxEssence));
  if (hero.essence > maxEssence) tx.set(hero, 'essence', maxEssence);
  return ok(undefined);
}

/** Run an action in a transaction: roll back on failure; reconcile stats when the equipment changed. */
function run<T>(state: GameState, fn: (tx: Tx) => Result<T>): Result<T> {
  const tx = new Tx();
  const before = equipSnapshot(state.hero);
  let res: Result<T>;
  try {
    res = fn(tx);
    if (res.ok && state.hero && changed(equipSnapshot(state.hero), before)) {
      const fixed = reconcileTx(state, state.hero, tx);
      if (!fixed.ok) res = fixed;
    }
  } catch (error) {
    tx.rollback();
    throw error;
  }
  if (!res.ok) tx.rollback();
  return res;
}

/**
 * Drag-and-drop validity of moving an existing item to a target (grid cell, equipment slot, scroll slot):
 * `canAccess` for source and target, then the placement rules. A dry run of `moveItem`: ok here ⇔ `moveItem`
 * succeeds. `mergeInto` / `swapWith` say what the drop would do.
 */
export function canPlace(state: GameState, itemId: InstanceId, target: ItemTarget): PlacementCheck {
  const tx = new Tx();
  const before = equipSnapshot(state.hero);
  let res: MoveResult;
  try {
    res = doMove(state, itemId, target, undefined, tx);
    if (res.ok && state.hero && changed(equipSnapshot(state.hero), before)) {
      const fixed = reconcileTx(state, state.hero, tx);
      if (!fixed.ok) res = { ok: false, reason: fixed.reason, check: { ...res.value.check, ok: false, reason: fixed.reason } };
    }
  } finally {
    tx.rollback();
  }
  if (res.ok) {
    const c = res.value.check;
    const out: PlacementCheck = { ok: true, cells: c.cells };
    if (c.mergeInto) out.mergeInto = c.mergeInto;
    if (res.value.swapped) out.swapWith = res.value.swapped;
    return out;
  }
  const out: PlacementCheck = { ok: false, reason: res.reason, cells: res.check?.cells ?? [] };
  if (res.check?.swapWith) out.swapWith = res.check.swapWith;
  return out;
}

/**
 * Move an item (or `count` units of a stack) to a target: grid cell (with rotation; dropping onto a stack of the
 * same base merges, onto an occupied slot swaps), equipment slot (the occupant goes where the item came from,
 * else is stowed; a two-hander pushes the off-hand item out) or prepared scroll slot (village / Rest room only).
 * The secure pouch never moves (`slot_blocked`). A stack larger than the target grid allows (coin purse →
 * elsewhere) moves only what fits. Moves never create provenance: `foundThisRun` is set where loot is created
 * (sim/run); identical stackables merge whatever their provenance and the found units travel with the units
 * (`foundUnits`, `transferUnitsTx`).
 */
export function moveItem(state: GameState, itemId: InstanceId, target: ItemTarget, count?: number): Result<{ swapped?: InstanceId; merged: boolean }> {
  return run(state, (tx) => {
    const res = doMove(state, itemId, target, count, tx);
    if (!res.ok) return res.message ? no(res.reason, res.message) : no(res.reason);
    return ok({ merged: res.value.merged, ...(res.value.swapped ? { swapped: res.value.swapped } : {}) });
  });
}

/** Equip from anywhere into `slot` (default: the first fitting empty slot, else the first fitting slot). */
export function equip(state: GameState, itemId: InstanceId, slot?: EquipSlot): Result<{ slot: EquipSlot; swapped?: InstanceId }> {
  const hero = state.hero;
  if (!hero) return no('invalid');
  const found = locate(state, itemId);
  if (!found) return no('not_found');
  let chosen = slot;
  if (!chosen) {
    const slots = baseOf(found.item).slots ?? [];
    if (!slots.length) return no('wrong_slot');
    if (found.location.kind === 'equip' && slots.includes(found.location.slot)) {
      const acc = canAccess(state, found.location);
      return acc.ok ? ok({ slot: found.location.slot }) : acc;
    }
    const fitting = slots.filter((s) => canEquip(hero, found.item, s).ok);
    chosen = fitting.find((s) => !hero.inventory.equipment[s]) ?? fitting[0] ?? slots[0];
  }
  if (!chosen) return no('wrong_slot');
  const slotFinal = chosen;
  const res = moveItem(state, itemId, { kind: 'equip', slot: slotFinal });
  if (!res.ok) return res;
  return ok({ slot: slotFinal, ...(res.value.swapped ? { swapped: res.value.swapped } : {}) });
}

/** Take off the item in `slot` and stow it (or put it at `target`); in the village it falls back to the stash. */
export function unequip(state: GameState, slot: EquipSlot, target?: ItemTarget): Result {
  const hero = state.hero;
  if (!hero) return no('invalid');
  const item = hero.inventory.equipment[slot];
  if (!item) return no('not_found');
  if (target) {
    const res = moveItem(state, item.id, target);
    return res.ok ? ok(undefined) : res;
  }
  const acc = canAccess(state, { kind: 'equip', slot });
  if (!acc.ok) return acc;
  if (slot === 'pouch') return no('slot_blocked', POUCH_LOCKED);
  return run(state, (tx) => {
    tx.set(hero.inventory.equipment, slot, null);
    if (stowTx(hero, item, tx, minter(state, tx)).ok) return ok(undefined);
    if (!state.run && autoPlaceTx(state.village.stash, item, tx, minter(state, tx)).ok) return ok(undefined);
    return no('no_space');
  });
}

/** Rotate an item wherever it is (only items in `cells` grids can rotate). */
export function rotate(state: GameState, itemId: InstanceId): Result {
  const found = locate(state, itemId);
  if (!found) return no('not_found');
  const acc = canAccess(state, found.location);
  if (!acc.ok) return acc;
  if (!found.grid) return no('invalid');
  return rotateInGrid(found.grid, itemId);
}

/** Split `count` units off a stack into a target cell (merging when the cell holds a stack of the same base). */
export function splitStack(state: GameState, itemId: InstanceId, count: number, target: ItemTarget): Result<{ newItemId: InstanceId }> {
  const found = locate(state, itemId);
  if (!found) return no('not_found');
  if (target.kind !== 'grid' || !Number.isInteger(count) || count < 1 || count >= found.item.stack) return no('invalid');
  return run(state, (tx) => {
    const res = doMove(state, itemId, target, count, tx);
    if (!res.ok) return no(res.reason);
    return res.value.newItemId ? ok({ newItemId: res.value.newItemId }) : no('invalid');
  });
}

/**
 * Quick-move (shift-click / double-click): loot / stash → hero, hero → stash (village) or loot pile (run). When the
 * whole stack does not fit, as many units as fit top up existing stacks and the rest stays (`topUpTx`).
 */
export function quickMove(state: GameState, itemId: InstanceId): Result<ItemLocation> {
  const hero = state.hero;
  if (!hero) return no('invalid');
  const found = locate(state, itemId);
  if (!found) return no('not_found');
  const acc = canAccess(state, found.location);
  if (!acc.ok) return acc;
  const root = rootOfLocation(state, found.location);
  if (isPouch(found.location)) return no('slot_blocked', POUCH_LOCKED);
  if (root === 'loot' || root === 'stash') {
    const accHero = canAccess(state, 'pockets');
    if (!accHero.ok) return accHero;
    const whole = run(state, (tx) => {
      detach(state, hero, found, tx);
      return stowTx(hero, found.item, tx, minter(state, tx));
    });
    if (whole.ok || whole.reason !== 'no_space') return whole;
    const targets = stowTargets(hero, found.item);
    return run(state, (tx) => topUpTx(state, hero, found, targets, tx, mergeOnlyTargets(hero, found.item, targets)));
  }
  const dest: GridId | null = state.run ? (state.run.room?.loot ? 'loot' : null) : 'stash';
  if (!dest) return no('unavailable');
  const accDest = canAccess(state, dest);
  if (!accDest.ok) return accDest;
  const grid = findGrid(state, dest);
  if (!grid) return no('not_found');
  const whole = run(state, (tx) => {
    detach(state, hero, found, tx);
    const placed = autoPlaceTx(grid, found.item, tx, minter(state, tx));
    if (!placed.ok) return placed;
    return ok<ItemLocation>({ kind: 'grid', gridId: dest, x: placed.value.x, y: placed.value.y });
  });
  if (whole.ok || whole.reason !== 'no_space') return whole;
  return run(state, (tx) => topUpTx(state, hero, found, [grid], tx));
}

/**
 * Partial quick-move (play-opus #661: 43 coins, room for 41; rev-sim #676): when the whole stack has no place, move
 * as many units as fit — top up existing stacks, then fill free cells with new stacks of at most the grid's cap
 * (fresh ids, same provenance); the rest stays where it was. `no_space` when not a single unit fits. Returns where
 * the last units went.
 */
function topUpTx(state: GameState, hero: Hero, found: Located, grids: readonly Grid[], tx: Tx, mergeOnly: readonly Grid[] = []): Result<ItemLocation> {
  const item = found.item;
  const before = item.stack;
  const mint = minter(state, tx);
  let last: ItemLocation | null = null;
  for (const grid of [...mergeOnly, ...grids]) {
    if (item.stack <= 0) break;
    const at = mergeIntoGridTx(grid, item, tx);
    if (at) last = { kind: 'grid', gridId: grid.id, ...at };
  }
  let placing = item.stack > 0 && baseOf(item).maxStack > 1;
  while (placing && item.stack > 0) {
    placing = false;
    for (const grid of grids) {
      const units = Math.min(item.stack, stackCap(grid, item));
      if (units >= item.stack) continue; // the whole rest would have fitted: the whole move did not
      const spot = findSpace(grid, { ...item, stack: units });
      if (!spot) continue;
      const piece = splitOffTx(item, mint(), units, tx);
      const placed = placeTx(grid, piece, spot.x, spot.y, spot.rotated, tx);
      if (!placed.ok) return placed;
      last = { kind: 'grid', gridId: grid.id, x: spot.x, y: spot.y };
      placing = true;
      break;
    }
  }
  if (!last || item.stack === before) return no('no_space');
  if (item.stack <= 0) detach(state, hero, found, tx);
  return ok(last);
}

/** Destroy an item for good (drag out of the window + confirm). Containers go with their contents. */
export function discard(state: GameState, itemId: InstanceId): Result {
  const hero = state.hero;
  if (!hero) return no('invalid');
  const found = locate(state, itemId);
  if (!found) return no('not_found');
  const acc = canAccess(state, found.location);
  if (!acc.ok) return acc;
  if (isPouch(found.location)) return no('slot_blocked', POUCH_LOCKED);
  return run(state, (tx) => {
    detach(state, hero, found, tx);
    return ok(undefined);
  });
}

/** Prepare a scroll / tome into a scroll slot. `unavailable` outside the village and Rest rooms (GDD §6). */
export function prepareScroll(state: GameState, itemId: InstanceId, index: number): Result {
  const res = moveItem(state, itemId, { kind: 'scroll', index });
  return res.ok ? ok(undefined) : res;
}

/** Take a prepared scroll back into the inventory (stowed; in the village the stash is the fallback). */
export function unprepareScroll(state: GameState, index: number): Result {
  const hero = state.hero;
  if (!hero) return no('invalid');
  const item = hero.inventory.scrolls[index];
  if (!item) return no('not_found');
  const acc = canAccess(state, { kind: 'scroll', index });
  if (!acc.ok) return acc;
  return run(state, (tx) => {
    tx.set(hero.inventory.scrolls, index, null);
    if (stowTx(hero, item, tx, minter(state, tx)).ok) return ok(undefined);
    if (!state.run && autoPlaceTx(state.village.stash, item, tx, minter(state, tx)).ok) return ok(undefined);
    return no('no_space');
  });
}

// --- sorting ------------------------------------------------------------------------------------------------------

export type SortKey = 'kind' | 'size' | 'name' | 'value';

const area = (item: ItemInstance): number => baseOf(item).size.w * baseOf(item).size.h;
/** Locale-independent string order (code units), so sorting is the same on every machine. */
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function sortOrder(by: SortKey): (a: ItemInstance, b: ItemInstance) => number {
  const kind = (i: ItemInstance): number => ITEM_KINDS.indexOf(baseOf(i).kind);
  const rarity = (i: ItemInstance): number => RARITIES.indexOf(i.rarity);
  const tie = (a: ItemInstance, b: ItemInstance): number =>
    area(b) - area(a) || baseOf(b).size.h - baseOf(a).size.h || cmp(itemName(a), itemName(b)) || cmp(a.baseId, b.baseId) || rarity(b) - rarity(a) || b.stack - a.stack || cmp(a.id, b.id);
  switch (by) {
    case 'kind':
      return (a, b) => kind(a) - kind(b) || tie(a, b);
    case 'size':
      return tie;
    case 'name':
      return (a, b) => cmp(itemName(a), itemName(b)) || tie(a, b);
    case 'value':
      return (a, b) => itemValue(b) - itemValue(a) || tie(a, b);
  }
}

/**
 * Re-pack every item of a `cells` grid (stash, backpack, any container) in a deterministic order: by `kind`
 * (default: kind, then larger footprint first, then name, then rarity), `size`, `name` or `value` (highest first).
 * Same-base stacks merge up to their cap; items may rotate to pack (first fit, rows top to bottom). When the
 * requested order does not fit, a largest-first order is tried; `no_space` (nothing changed) when neither fits.
 * Access-checked like `moveItem`. A no-op on `slots` grids (pockets, belt, scroll case, coin purse).
 */
export function sortGrid(state: GameState, gridId: GridId, by: SortKey = 'kind'): Result {
  if (!state.hero) return no('invalid');
  const acc = canAccess(state, gridId);
  if (!acc.ok) return acc;
  const grid = findGrid(state, gridId);
  if (!grid) return no('not_found');
  if (grid.mode === 'slots') return ok(undefined);
  const orders: SortKey[] = by === 'size' ? ['size'] : [by, 'size'];
  for (const key of orders) {
    const res = run(state, (tx) => {
      const items = grid.items.map((p) => p.item).sort(sortOrder(key));
      for (const item of items) tx.remove(grid, item.id);
      for (const item of items) {
        if (item.rotated) tx.set(item, 'rotated', false);
        const placed = spreadTx([grid], item, tx);
        if (!placed.ok) return no('no_space');
      }
      return ok(undefined);
    });
    if (res.ok) return res;
  }
  return no('no_space');
}

// --- post-MVP flea market (ADR 0032) ---
/**
 * Put an item that is in no grid (an escrowed flea listing) into the Vault: merges into matching stacks first, then
 * splits into stacks the stash may hold with fresh ids, all inside one transaction (`no_space` changes nothing).
 * Returns the id of the stack at the last placement (the item itself, or the stack it fully merged into).
 */
export function placeInStash(state: GameState, item: ItemInstance): Result<{ itemId: InstanceId }> {
  const grid = state.village.stash;
  return run(state, (tx) => {
    const res = spreadTx([grid], item, tx, minter(state, tx));
    if (!res.ok) return res;
    if (placementOf(grid, item.id)) return ok({ itemId: item.id });
    const at = grid.items.find((p) => p.x === res.value.x && p.y === res.value.y);
    return at ? ok({ itemId: at.item.id }) : no('no_space');
  });
}
