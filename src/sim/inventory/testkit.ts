/**
 * Fixtures and invariant checks for inventory tests (and for other areas' tests that need a stocked hero).
 * Not used by the game itself.
 */
import { seedRng } from '../../core/rng';
import { EQUIP_SLOTS } from '../../data/ids';
import type { EquipSlot, ItemBaseId, RoomType } from '../../data/ids';
import { baseAttributes, blankHero, emptyGameState, emptyRunCounters, freshHunger } from '../defaults';
import { createItem } from '../items/create';
import { baseOf, foundUnitsOf, isContainer, itemSize, outerArea } from '../items/query';
import type { GameState, GenContext, Grid, Hero, ItemInstance, RoomPhase, RunState } from '../types';
import { acceptsItem, createGrid, placeInGrid, stackCap } from './grid';

export interface Kit {
  state: GameState;
  hero: Hero;
  ctx: GenContext;
  make(baseId: ItemBaseId, count?: number): ItemInstance;
  /** Put an item straight into a slot (no rules). */
  wear(slot: EquipSlot, baseId: ItemBaseId): ItemInstance;
  /** Place an item in a grid at (x, y) or throw. */
  put(grid: Grid, item: ItemInstance, x: number, y: number, rotated?: boolean): ItemInstance;
}

/** A village state with a level-1 hero (attributes 14) wearing a leather belt, a satchel and the pouch. */
export function villageKit(seed = 1, opts: { attributes?: number; bare?: boolean } = {}): Kit {
  const state = emptyGameState(seed);
  const hero = blankHero();
  hero.baseAttributes = baseAttributes(opts.attributes ?? 14);
  state.hero = hero;
  const ctx: GenContext = { rng: seedRng(seed), ids: state.ids };
  const make = (baseId: ItemBaseId, count?: number): ItemInstance => createItem(baseId, ctx, count !== undefined ? { count } : {});
  const wear = (slot: EquipSlot, baseId: ItemBaseId): ItemInstance => {
    const item = make(baseId);
    hero.inventory.equipment[slot] = item;
    return item;
  };
  const put = (grid: Grid, item: ItemInstance, x: number, y: number, rotated = false): ItemInstance => {
    const res = placeInGrid(grid, item, x, y, rotated);
    if (!res.ok || res.value.merged) throw new Error(`fixture: cannot put ${item.baseId} at ${x},${y} in ${grid.id}: ${res.ok ? 'merged' : res.reason}`);
    return item;
  };
  if (!opts.bare) {
    wear('belt', 'leather_belt');
    wear('backpack', 'satchel');
    wear('pouch', 'reliquary_pouch');
  }
  return { state, hero, ctx, make, wear, put };
}

/** Put the state into a run standing in a room of `type` / `phase`, with a loot grid unless `loot` is false. */
export function enterRoom(state: GameState, opts: { type?: RoomType; phase?: RoomPhase; loot?: boolean; status?: RunState['status'] } = {}): RunState {
  const run: RunState = {
    id: 'run1',
    seed: 1,
    rng: seedRng(99),
    dungeon: 'ossuary',
    depth: 1,
    status: opts.status ?? 'room',
    map: { dungeon: 'ossuary', depth: 1, seed: 1, rows: 1, nodes: [], bossId: 'boss' },
    position: 'n1',
    room: {
      nodeId: 'n1',
      type: opts.type ?? 'treasure',
      seed: 1,
      variant: 0,
      phase: opts.phase ?? 'loot',
      detail: { type: 'treasure', eventId: 'chest', locked: false, mimic: false, mimicRevealed: false, opened: true },
      prompt: null,
      combat: null,
      loot: opts.loot === false ? null : createGrid('loot', 8, 6),
      log: [],
    },
    light: 80,
    hunger: freshHunger(),
    buffs: [],
    counters: emptyRunCounters(),
    seenEvents: [],
  };
  state.run = run;
  return run;
}

interface Walked {
  item: ItemInstance;
  where: string;
}

function walkGrid(grid: Grid, where: string, out: Walked[], problems: string[]): void {
  const cells = new Map<string, string>();
  for (const p of grid.items) {
    const item = p.item;
    const base = baseOf(item);
    out.push({ item, where: `${where}@${p.x},${p.y}` });
    const size = grid.mode === 'slots' ? { w: 1, h: 1 } : itemSize(item);
    if (grid.mode === 'slots' && item.rotated) problems.push(`${grid.id}: ${item.id} rotated in a slots grid`);
    if (p.x < 0 || p.y < 0 || p.x + size.w > grid.w || p.y + size.h > grid.h) problems.push(`${grid.id}: ${item.id} out of bounds`);
    for (let dy = 0; dy < size.h; dy++) {
      for (let dx = 0; dx < size.w; dx++) {
        const key = `${p.x + dx},${p.y + dy}`;
        const other = cells.get(key);
        if (other) problems.push(`${grid.id}: ${item.id} overlaps ${other} at ${key}`);
        cells.set(key, item.id);
      }
    }
    if (!acceptsItem(grid.filter, item)) problems.push(`${grid.id}: filter rejects ${item.baseId}`);
    if (grid.owner) {
      if (grid.owner.itemId === item.id) problems.push(`${grid.id}: item inside itself`);
      if (isContainer(item) && outerArea(item.baseId) >= outerArea(grid.owner.baseId)) problems.push(`${grid.id}: nesting rule broken by ${item.baseId}`);
    }
    if (base.container?.stashOnly && grid.id !== 'stash') problems.push(`${grid.id}: stash-only ${item.baseId} outside the stash`);
    if (item.stack < 1 || item.stack > stackCap(grid, item)) problems.push(`${grid.id}: ${item.id} stack ${item.stack}`);
    if (item.foundUnits !== undefined && (!item.foundThisRun || !Number.isInteger(item.foundUnits) || item.foundUnits < 1)) problems.push(`${grid.id}: ${item.id} foundUnits ${item.foundUnits}`);
    if (item.contents) {
      if (item.contents.id !== `item:${item.id}`) problems.push(`${item.id}: contents id ${item.contents.id}`);
      if (item.contents.owner?.itemId !== item.id || item.contents.owner.baseId !== item.baseId) problems.push(`${item.id}: contents owner`);
      walkGrid(item.contents, `${where}>${item.id}`, out, problems);
    }
  }
}

/** Every player-owned item with where it is, plus structural problems found on the way. */
export function walkState(state: GameState): { items: Walked[]; problems: string[] } {
  const items: Walked[] = [];
  const problems: string[] = [];
  const hero = state.hero;
  if (hero) {
    const eq = hero.inventory.equipment;
    for (const slot of EQUIP_SLOTS) {
      const item = eq[slot];
      if (!item) continue;
      items.push({ item, where: `equip:${slot}` });
      if (!baseOf(item).slots?.includes(slot)) problems.push(`equip ${slot}: ${item.baseId} does not fit`);
      if (item.rotated) problems.push(`equip ${slot}: rotated`);
      if (item.contents) walkGrid(item.contents, `equip:${slot}`, items, problems);
    }
    if (eq.mainHand && baseOf(eq.mainHand).weapon?.hands === 2 && eq.offHand) problems.push('two-hander with an off hand');
    hero.inventory.scrolls.forEach((s, i) => {
      if (!s) return;
      items.push({ item: s, where: `scroll:${i}` });
      const kind = baseOf(s).kind;
      if (kind !== 'scroll' && kind !== 'tome') problems.push(`scroll slot ${i}: ${s.baseId}`);
    });
    walkGrid(hero.inventory.pockets, 'pockets', items, problems);
  }
  walkGrid(state.village.stash, 'stash', items, problems);
  if (state.run?.room?.loot) walkGrid(state.run.room.loot, 'loot', items, problems);
  const ids = new Map<string, string>();
  const objects = new Set<ItemInstance>();
  for (const w of items) {
    const prev = ids.get(w.item.id);
    if (prev) problems.push(`duplicate id ${w.item.id} at ${prev} and ${w.where}`);
    ids.set(w.item.id, w.where);
    if (objects.has(w.item)) problems.push(`shared item object ${w.item.id}`);
    objects.add(w.item);
  }
  return { items, problems };
}

/** Units per base over every player-owned place. */
export function unitTotals(state: GameState): Record<string, number> {
  const out: Record<string, number> = {};
  for (const { item } of walkState(state).items) out[item.baseId] = (out[item.baseId] ?? 0) + item.stack;
  return out;
}

/** Found-this-run units per base over every player-owned place (`foundUnitsOf`). */
export function foundTotals(state: GameState): Record<string, number> {
  const out: Record<string, number> = {};
  for (const { item } of walkState(state).items) {
    const n = foundUnitsOf(item);
    if (n > 0) out[item.baseId] = (out[item.baseId] ?? 0) + n;
  }
  return out;
}

/** Structural problems plus a JSON round-trip check. Empty = fine. */
export function inventoryProblems(state: GameState): string[] {
  const problems = walkState(state).problems;
  const text = JSON.stringify(state);
  if (JSON.stringify(JSON.parse(text)) !== text) problems.push('JSON round trip differs');
  return problems;
}
