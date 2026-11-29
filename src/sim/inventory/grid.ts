/**
 * Grid level (ADR 0005): placement rules on one grid — bounds, overlap, filter, container nesting, stash-only,
 * stack merges and slot swaps. Queries are pure; actions mutate the grid and leave it untouched on failure.
 */
import { getItemBase } from '../../data/items';
import { emptyGrid } from '../defaults';
import { baseOf, foundUnitsOf, isContainer, itemSize, outerArea, sameStackKind } from '../items/query';
import type { FailReason, Grid, GridId, GridMode, InstanceId, ItemFilter, ItemInstance, Placement, PlacementCheck, Result } from '../types';
import { Tx } from './tx';

export function createGrid(id: GridId, w: number, h: number, mode: GridMode = 'cells', filter?: ItemFilter): Grid {
  return emptyGrid(id, w, h, mode, filter ? (JSON.parse(JSON.stringify(filter)) as ItemFilter) : undefined);
}

/** Does the filter accept the item (see `ItemFilter`)? */
export function acceptsItem(filter: ItemFilter | undefined, item: ItemInstance): boolean {
  if (!filter) return true;
  const base = baseOf(item);
  const listed = filter.kinds !== undefined || filter.baseIds !== undefined;
  const pass = !listed || (filter.kinds?.includes(base.kind) ?? false) || (filter.baseIds?.includes(base.id) ?? false);
  if (!pass) return false;
  if (filter.excludeKinds?.includes(base.kind)) return false;
  if (filter.maxW !== undefined && base.size.w > filter.maxW) return false;
  if (filter.maxH !== undefined && base.size.h > filter.maxH) return false;
  return true;
}

/** True when the filter names the item's kind or base explicitly (a dedicated container for it). */
export function filterTargets(filter: ItemFilter | undefined, item: ItemInstance): boolean {
  if (!filter) return false;
  const base = baseOf(item);
  return ((filter.kinds?.includes(base.kind) ?? false) || (filter.baseIds?.includes(base.id) ?? false)) && acceptsItem(filter, item);
}

/** Cells covered by a placement (one cell in `slots` grids). */
export function placementCells(grid: Grid, p: Placement): { x: number; y: number }[] {
  if (grid.mode === 'slots') return [{ x: p.x, y: p.y }];
  const s = itemSize(p.item);
  const out: { x: number; y: number }[] = [];
  for (let dy = 0; dy < s.h; dy++) for (let dx = 0; dx < s.w; dx++) out.push({ x: p.x + dx, y: p.y + dy });
  return out;
}

/** `h` rows × `w` columns of item ids (null = free), for rendering and tests. */
export function occupancy(grid: Grid): (InstanceId | null)[][] {
  const rows: (InstanceId | null)[][] = Array.from({ length: grid.h }, () => Array.from({ length: grid.w }, () => null));
  for (const p of grid.items) {
    for (const c of placementCells(grid, p)) {
      const row = rows[c.y];
      if (row && c.x >= 0 && c.x < grid.w) row[c.x] = p.item.id;
    }
  }
  return rows;
}

/**
 * Largest stack of this item allowed in this grid: the base's `maxStack`, or the owning container's
 * `stackLimit` when that is larger (contract-2: `coin_purse`, "coins only, huge stack").
 */
export function stackCap(grid: Grid | null, item: ItemInstance): number {
  const max = baseOf(item).maxStack;
  if (max <= 1 || !grid?.owner) return max;
  const limit = getItemBase(grid.owner.baseId).container?.stackLimit;
  return limit !== undefined && limit > max ? limit : max;
}

/** Free units a stack can still take (in `grid`, which may raise the cap; null = the base's `maxStack`). */
export function stackRoom(item: ItemInstance, grid: Grid | null = null): number {
  return Math.max(0, stackCap(grid, item) - item.stack);
}

/**
 * Two different instances that could share a stack given room: the same stackable kind (`sameStackKind`: base,
 * rarity, affixes, relic, charges, sockets, coating, charity). Provenance does not split stacks: a merged stack
 * remembers how many of its units were found this run (`foundUnits`, moved by `transferUnitsTx`).
 */
export function sameStackable(a: ItemInstance, b: ItemInstance): boolean {
  return a.id !== b.id && sameStackKind(a, b);
}

/** Set the found-this-run units of a stack (0 … stack) through the transaction, in the normal form of `foundUnits`. */
export function setFoundTx(item: ItemInstance, found: number, tx: Tx): void {
  const f = Math.max(0, Math.min(item.stack, found));
  if (f <= 0) {
    tx.unset(item, 'foundUnits');
    tx.unset(item, 'foundThisRun');
    return;
  }
  if (!item.foundThisRun) tx.set(item, 'foundThisRun', true);
  if (f >= item.stack) tx.unset(item, 'foundUnits');
  else if (item.foundUnits !== f) tx.set(item, 'foundUnits', f);
}

/**
 * Move `units` units from one stack into another of the same kind (within a transaction), carrying provenance:
 * the source's found units travel first. A source left at 0 is used up (the caller drops it) and keeps its flags.
 */
export function transferUnitsTx(from: ItemInstance, to: ItemInstance, units: number, tx: Tx): void {
  if (units <= 0) return;
  const fromFound = foundUnitsOf(from);
  const toFound = foundUnitsOf(to);
  const moving = Math.min(fromFound, units);
  tx.set(to, 'stack', to.stack + units);
  tx.set(from, 'stack', from.stack - units);
  setFoundTx(to, toFound + moving, tx);
  if (from.stack > 0) setFoundTx(from, fromFound - moving, tx);
}

function covers(grid: Grid, p: Placement, x: number, y: number): boolean {
  if (grid.mode === 'slots') return p.x === x && p.y === y;
  const s = itemSize(p.item);
  return x >= p.x && x < p.x + s.w && y >= p.y && y < p.y + s.h;
}

function fail(reason: FailReason, cells: { x: number; y: number }[], extra: Partial<PlacementCheck> = {}): PlacementCheck {
  return { ok: false, reason, cells, ...extra };
}

/**
 * Placement check with a set of item ids to ignore (items that are about to leave). The public
 * `canPlaceInGrid` ignores the item itself. Order: merge onto a stack at (x, y), bounds, filter, nesting,
 * stash-only, stack cap (`stack_full`: the stack is larger than this grid allows), overlap / slot swap.
 */
export function checkGrid(grid: Grid, item: ItemInstance, x: number, y: number, rotated: boolean, ignore: ReadonlySet<InstanceId>): PlacementCheck {
  const slots = grid.mode === 'slots';
  const rot = slots ? false : rotated;
  const base = baseOf(item);
  const w = rot ? base.size.h : base.size.w;
  const h = rot ? base.size.w : base.size.h;
  const fw = slots ? 1 : w;
  const fh = slots ? 1 : h;
  const cells: { x: number; y: number }[] = [];
  for (let dy = 0; dy < fh; dy++) {
    for (let dx = 0; dx < fw; dx++) {
      const cx = x + dx;
      const cy = y + dy;
      if (cx >= 0 && cy >= 0 && cx < grid.w && cy < grid.h) cells.push({ x: cx, y: cy });
    }
  }
  if (!Number.isInteger(x) || !Number.isInteger(y)) return fail('out_of_bounds', []);

  // Dropping onto a stack of the same base merges into it (whatever the footprint).
  const at = grid.items.find((p) => !ignore.has(p.item.id) && covers(grid, p, x, y));
  if (at && sameStackable(at.item, item) && stackRoom(at.item, grid) > 0) {
    return { ok: true, cells: placementCells(grid, at), mergeInto: at.item.id };
  }

  if (x < 0 || y < 0 || x + fw > grid.w || y + fh > grid.h) return fail('out_of_bounds', cells);
  if (!acceptsItem(grid.filter, item)) return fail('filter', cells);
  if (grid.owner) {
    if (grid.owner.itemId === item.id) return fail('container_rule', cells);
    if (isContainer(item) && outerArea(item.baseId) >= outerArea(grid.owner.baseId)) return fail('container_rule', cells);
  }
  if (base.container?.stashOnly && grid.id !== 'stash') return fail('stash_only', cells);
  if (item.stack > stackCap(grid, item)) return fail('stack_full', cells);

  const hits = grid.items.filter((p) => !ignore.has(p.item.id) && p.item.id !== item.id && cells.some((c) => covers(grid, p, c.x, c.y)));
  if (hits.length === 0) return { ok: true, cells };
  const first = hits[0];
  if (slots && first) return fail('overlap', cells, { swapWith: first.item.id });
  return fail('overlap', cells);
}

/**
 * Can `item` go at (x, y) with this rotation? Bounds, overlap (ignoring `item` itself), filter, nesting
 * (`grid.owner`: a container must be strictly smaller in outer area than the owner; never into its own grid),
 * stash-only. Reports stack merges (`mergeInto`) and, in `slots` grids, the occupant a drop would swap with
 * (`swapWith`, with ok false: the swap itself is decided at state level, which knows where the item comes from).
 */
export function canPlaceInGrid(grid: Grid, item: ItemInstance, x: number, y: number, rotated?: boolean): PlacementCheck {
  return checkGrid(grid, item, x, y, rotated ?? item.rotated, new Set([item.id]));
}

// --- transactional internals -------------------------------------------------------------------------------------

/** Placement of an item in this grid (direct child only). */
export function placementOf(grid: Grid, itemId: InstanceId): Placement | undefined {
  return grid.items.find((p) => p.item.id === itemId);
}

/**
 * Place within a transaction. A full merge leaves `item.stack` at 0 (the instance is used up; drop it);
 * a partial merge leaves the rest in `item.stack` and returns `leftover`.
 */
export function placeTx(grid: Grid, item: ItemInstance, x: number, y: number, rotated: boolean, tx: Tx): Result<{ merged: boolean; leftover: number }> {
  const check = checkGrid(grid, item, x, y, rotated, new Set([item.id]));
  if (!check.ok) return { ok: false, reason: check.reason ?? 'invalid' };
  const own = placementOf(grid, item.id);
  if (check.mergeInto) {
    const target = grid.items.find((p) => p.item.id === check.mergeInto)?.item;
    if (!target) return { ok: false, reason: 'not_found' };
    const moved = Math.min(item.stack, stackRoom(target, grid));
    transferUnitsTx(item, target, moved, tx);
    if (item.stack === 0 && own) tx.remove(grid, item.id);
    return { ok: true, value: { merged: true, leftover: item.stack } };
  }
  const rot = grid.mode === 'slots' ? false : rotated;
  if (item.rotated !== rot) tx.set(item, 'rotated', rot);
  if (own) {
    if (own.x !== x) tx.set(own, 'x', x);
    if (own.y !== y) tx.set(own, 'y', y);
  } else tx.add(grid, { x, y, item });
  return { ok: true, value: { merged: false, leftover: 0 } };
}

/** First free spot, unrotated over the whole grid first, then rotated; null when it does not fit. */
export function findSpace(grid: Grid, item: ItemInstance): { x: number; y: number; rotated: boolean } | null {
  const ignore = new Set([item.id]);
  const base = baseOf(item);
  const tries = grid.mode === 'slots' || base.size.w === base.size.h ? [false] : [false, true];
  for (const rotated of tries) {
    for (let y = 0; y < grid.h; y++) {
      for (let x = 0; x < grid.w; x++) {
        const check = checkGrid(grid, item, x, y, rotated, ignore);
        if (check.ok && !check.mergeInto) return { x, y, rotated };
        if (check.reason === 'filter' || check.reason === 'container_rule' || check.reason === 'stash_only' || check.reason === 'stack_full') return null;
      }
    }
  }
  return null;
}

/** Stacks in this grid (direct children) that the item could merge into, in placement order. */
export function mergeTargets(grid: Grid, item: ItemInstance): ItemInstance[] {
  if (baseOf(item).maxStack <= 1 || !acceptsItem(grid.filter, item)) return [];
  return grid.items.map((p) => p.item).filter((o) => sameStackable(o, item) && stackRoom(o, grid) > 0);
}

/** Merge as many units as possible into existing stacks of the grid; returns the last stack touched. */
export function mergeIntoGridTx(grid: Grid, item: ItemInstance, tx: Tx): { x: number; y: number } | null {
  let last: { x: number; y: number } | null = null;
  for (const target of mergeTargets(grid, item)) {
    if (item.stack <= 0) break;
    const moved = Math.min(item.stack, stackRoom(target, grid));
    if (moved <= 0) continue;
    transferUnitsTx(item, target, moved, tx);
    const p = placementOf(grid, target.id);
    if (p) last = { x: p.x, y: p.y };
  }
  return last;
}

/** Makes a new instance id (state level passes one backed by `GameState.ids`). */
export type MintId = () => InstanceId;

/** A copy of a stack with a new id and `stack` units (no contents: stackables are never containers). */
export function splitOff(item: ItemInstance, id: InstanceId, stack: number): ItemInstance {
  const copy = JSON.parse(JSON.stringify(item)) as ItemInstance;
  copy.id = id;
  copy.stack = stack;
  delete copy.contents;
  return copy;
}

/**
 * Split `units` off a stack within a transaction: a new instance (id `id`, not placed yet) and the source reduced
 * by `units`. Provenance follows the units: the source's found units go into the piece first.
 */
export function splitOffTx(item: ItemInstance, id: InstanceId, units: number, tx: Tx): ItemInstance {
  const found = foundUnitsOf(item);
  const moving = Math.min(found, units);
  const piece = splitOff(item, id, units);
  delete piece.foundUnits;
  delete piece.foundThisRun;
  if (moving > 0) {
    piece.foundThisRun = true;
    if (moving < units) piece.foundUnits = moving;
  }
  tx.set(item, 'stack', item.stack - units);
  setFoundTx(item, found - moving, tx);
  return piece;
}

/**
 * Put an item into the first of `grids` that takes it, within a transaction (may leave partial changes on
 * failure: the caller rolls back): 1. top up existing stacks in every grid, in order; 2. place the rest in the
 * first free spot, in order. `mergeOnly` grids are topped up first but never get a new placement (the belt for an
 * item `stow` would not hang there itself). A stack larger than a grid's cap is split into cap-sized pieces when `mint` is given
 * (else that grid is skipped). A full merge leaves `item.stack` at 0. Returns where the last units went.
 */
export function spreadTx(grids: readonly Grid[], item: ItemInstance, tx: Tx, mint?: MintId, mergeOnly: readonly Grid[] = []): Result<{ grid: Grid; x: number; y: number; merged: boolean }> {
  let last: { grid: Grid; x: number; y: number } | null = null;
  let merged = false;
  // An item already placed in one of the grids is taken out first (re-placing it, not duplicating it).
  for (const grid of [...mergeOnly, ...grids]) if (placementOf(grid, item.id)) tx.remove(grid, item.id);
  for (const grid of [...mergeOnly, ...grids]) {
    if (item.stack <= 0) break;
    const at = mergeIntoGridTx(grid, item, tx);
    if (at) {
      last = { grid, ...at };
      merged = true;
    }
  }
  while (item.stack > 0) {
    let placed = false;
    for (const grid of grids) {
      const cap = stackCap(grid, item);
      const units = Math.min(item.stack, cap);
      if (units < item.stack && !mint) continue;
      const probe = units < item.stack ? { ...item, stack: units } : item;
      const spot = findSpace(grid, probe);
      if (!spot) continue;
      const piece = units < item.stack && mint ? splitOffTx(item, mint(), units, tx) : item;
      const res = placeTx(grid, piece, spot.x, spot.y, spot.rotated, tx);
      if (!res.ok) continue;
      last = { grid, x: spot.x, y: spot.y };
      placed = true;
      if (piece === item) return { ok: true, value: { ...last, merged } };
      break;
    }
    if (!placed) return { ok: false, reason: 'no_space' };
  }
  if (!last) return { ok: false, reason: 'no_space' };
  return { ok: true, value: { ...last, merged } };
}

/** autoPlace within a transaction (may leave partial merges on failure: the caller rolls back). */
export function autoPlaceTx(grid: Grid, item: ItemInstance, tx: Tx, mint?: MintId): Result<{ x: number; y: number; merged: boolean }> {
  const res = spreadTx([grid], item, tx, mint);
  if (!res.ok) return res;
  return { ok: true, value: { x: res.value.x, y: res.value.y, merged: res.value.merged } };
}

// --- public grid actions -----------------------------------------------------------------------------------------

/**
 * Put the item at (x, y) (merging into a stack when that is what the cell holds). Sets `item.rotated`.
 * Merging moves units out of `item`: a full merge leaves `item.stack` at 0 (discard the instance), a partial one
 * leaves `leftover` units in it (still where it was).
 */
export function placeInGrid(grid: Grid, item: ItemInstance, x: number, y: number, rotated?: boolean): Result<{ merged: boolean; leftover: number }> {
  const tx = new Tx();
  const res = placeTx(grid, item, x, y, rotated ?? item.rotated, tx);
  if (!res.ok) tx.rollback();
  return res;
}

/** Take the item out; null when it is not in this grid. */
export function removeFromGrid(grid: Grid, itemId: InstanceId): ItemInstance | null {
  const index = grid.items.findIndex((p) => p.item.id === itemId);
  if (index < 0) return null;
  const [p] = grid.items.splice(index, 1);
  return p?.item ?? null;
}

/**
 * Merge into existing stacks first, then place the rest in the first free spot. `no_space` leaves the grid and
 * the item as they were (also when the stack is larger than the grid allows and merging cannot absorb the excess:
 * splitting needs new ids, see `moveItem` / `quickMove`). A full merge leaves `item.stack` at 0 and returns the
 * position of the last stack.
 */
export function autoPlace(grid: Grid, item: ItemInstance): Result<{ x: number; y: number; merged: boolean }> {
  const tx = new Tx();
  const res = autoPlaceTx(grid, item, tx);
  if (!res.ok) tx.rollback();
  return res;
}

/** Rotate an item in place (R key) when the rotated footprint fits. `invalid` in `slots` grids. */
export function rotateInGrid(grid: Grid, itemId: InstanceId): Result {
  const p = placementOf(grid, itemId);
  if (!p) return { ok: false, reason: 'not_found' };
  if (grid.mode === 'slots') return { ok: false, reason: 'invalid' };
  const check = checkGrid(grid, p.item, p.x, p.y, !p.item.rotated, new Set([itemId]));
  if (!check.ok || check.mergeInto) return { ok: false, reason: check.reason ?? 'overlap' };
  p.item.rotated = !p.item.rotated;
  return { ok: true, value: undefined };
}
