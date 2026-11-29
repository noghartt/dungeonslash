/**
 * Drag and drop of items (mouse first). One drag at a time, kept in signals:
 *   - `drag`: what is carried, the hovered drop target and the sim's verdict for it (re-renders the grids);
 *   - `pointerView` (feedback.ts): where the ghost is (re-renders only the ghost).
 * Validity ALWAYS comes from the sim: `canPlace` (a dry run of `moveItem`) for owned items, `buy` on a copy of
 * the state for shop offers, a registered drop zone's own check for anything else (sell counter, …).
 *
 * Drop targets are DOM elements with `data-drop`: `grid` (+ `data-grid`, `data-w`, `data-h`, `data-mode`),
 * `equip` (+ `data-slot`), `scroll` (+ `data-index`), `zone` (+ `data-zone`, see `registerDropZone`).
 * Scrolling containers with `data-autoscroll` scroll while the pointer is near their top / bottom edge.
 *
 * Touch (ADR 0027): a drag follows only the finger that started it (`pointerId`); the item is drawn ABOVE the finger
 * and aimed with its own position (`liftedPoint`), not with the fingertip; a second finger on the touch bar of the
 * layer rotates it (the R key) or puts it back (Esc); a sticky carry (Split…) becomes a normal drag on the next
 * touch, so the item can be placed before the finger lifts. A `pointercancel` puts the item back.
 */
import { signal } from '@preact/signals';
import { isAction } from '../../app/input/bindings';
import { gameStore } from '../../app/store';
import { uiSound } from '../../app/ui-sound';
import { isNotImplemented } from '../../core/errors';
import { EQUIP_SLOTS } from '../../data/ids';
import type { EquipSlot, ShopId } from '../../data/ids';
import { canPlace, findGrid, findItem, placementCells, splitStack, stackRoom } from '../../sim/inventory';
import { baseOf, sameStackKind } from '../../sim/items';
import { buy } from '../../sim/village';
import type { FailReason, GameState, GridId, InstanceId, ItemInstance, ItemTarget } from '../../sim/types';
import { TOUCH_SLOP, hideTooltip, isTouch } from '../base';
import { inv, perform } from './actions';
import { dropCell, liftedPoint, rotateGrab } from './geometry';
import { CELL } from './icon-source';
import { flash, pointerView, stageScale, toView } from './feedback';
import { reasonText } from './labels';

export type DragSource =
  | { kind: 'item'; itemId: InstanceId }
  | { kind: 'offer'; shopId: ShopId; itemId: InstanceId; buyback: boolean };

export type DropTarget =
  | { kind: 'grid'; gridId: GridId; x: number; y: number }
  | { kind: 'equip'; slot: EquipSlot }
  | { kind: 'scroll'; index: number }
  | { kind: 'zone'; zone: string };

export interface DropCheck {
  ok: boolean;
  reason?: FailReason | string;
  message?: string;
  /** Cells to tint in the target grid. */
  cells: { x: number; y: number }[];
  mergeInto?: InstanceId;
  swapWith?: InstanceId;
  /** Extra text under the ghost ("Sell for 12 gold"). */
  label?: string;
}

export interface DragState {
  source: DragSource;
  /** Snapshot of the carried item (ghost art, footprint). */
  item: ItemInstance;
  rotated: boolean;
  /** Cell of the item under the pointer when it was picked up (footprint offset). */
  grab: { x: number; y: number };
  /** Shift-drag: ask how many units on drop. */
  split: boolean;
  /** Units to move (a split chosen beforehand); undefined = the whole stack. */
  count?: number;
  /** Picked up by a click (Split menu): follows the pointer, the next click drops. */
  sticky: boolean;
  target: DropTarget | null;
  check: DropCheck | null;
  /** Equipment slots that would take the item right now (glow while dragging). */
  slotsOk: Partial<Record<EquipSlot, boolean>>;
  /** Carried by a finger: aimed above it, with the touch bar (rotate / put back) on screen. */
  touch: boolean;
  /** Where the touch bar sits: the side away from the finger when the drag began. */
  barSide: 'left' | 'right';
}

export const drag = signal<DragState | null>(null);

/** A pending "how many?" question after a shift-drop. */
export interface SplitRequest {
  itemId: InstanceId;
  baseId: string;
  max: number;
  target: ItemTarget | null;
  /** A shift-drop on a drop zone (sell counter): the chosen units go to that zone. */
  zone?: string;
  /** Split from the context menu: the chosen units are then carried (sticky drag). */
  carry: boolean;
}
export const splitRequest = signal<SplitRequest | null>(null);

// --- drop zones --------------------------------------------------------------------------------------------------

export interface DropZone {
  check(source: DragSource, item: ItemInstance, count: number | undefined): DropCheck;
  drop(source: DragSource, item: ItemInstance, count: number | undefined): void;
}

const zones = new Map<string, DropZone>();

/** Hand `count` units of an owned item to a registered zone (after the split picker). */
export function dropOnZone(zoneId: string, itemId: InstanceId, count: number): void {
  const zone = zones.get(zoneId);
  const found = findItem(gameStore.get(), itemId);
  if (zone && found) zone.drop({ kind: 'item', itemId }, found.item, count);
}

/** Register a custom drop target (`data-drop="zone" data-zone="<id>"`); returns the unregister function. */
export function registerDropZone(id: string, zone: DropZone): () => void {
  zones.set(id, zone);
  return () => {
    if (zones.get(id) === zone) zones.delete(id);
  };
}

// --- geometry ----------------------------------------------------------------------------------------------------

/** Footprint of an item in cells with a rotation. */
export function footprint(item: ItemInstance, rotated: boolean): { w: number; h: number } {
  const s = baseOf(item).size;
  return rotated ? { w: s.h, h: s.w } : { w: s.w, h: s.h };
}

function targetKey(t: DropTarget | null): string {
  if (!t) return '';
  switch (t.kind) {
    case 'grid':
      return `g:${t.gridId}:${t.x}:${t.y}`;
    case 'equip':
      return `e:${t.slot}`;
    case 'scroll':
      return `s:${t.index}`;
    case 'zone':
      return `z:${t.zone}`;
  }
}

/** The topmost element under a client point that is not the drag's own UI (touch bar). */
function elementUnder(clientX: number, clientY: number): Element | null {
  const all = typeof document.elementsFromPoint === 'function' ? document.elementsFromPoint(clientX, clientY) : [document.elementFromPoint(clientX, clientY)];
  for (const el of all) if (el && !el.closest('[data-drag-ui]')) return el;
  return null;
}

/** The drop target under a client point for the current drag. */
export function hitTest(clientX: number, clientY: number, d: DragState): DropTarget | null {
  const hit = elementUnder(clientX, clientY);
  const el = hit?.closest<HTMLElement>('[data-drop]');
  if (!el) return null;
  const kind = el.dataset['drop'];
  if (kind === 'equip' && el.dataset['slot']) return { kind: 'equip', slot: el.dataset['slot'] as EquipSlot };
  if (kind === 'scroll' && el.dataset['index'] !== undefined) return { kind: 'scroll', index: Number(el.dataset['index']) };
  if (kind === 'zone' && el.dataset['zone']) return { kind: 'zone', zone: el.dataset['zone'] };
  if (kind === 'grid' && el.dataset['grid']) {
    const r = el.getBoundingClientRect();
    const gridId = el.dataset['grid'] as GridId;
    const slots = el.dataset['mode'] === 'slots';
    // over a stack of the same kind: drop onto it (merge), wherever the carried item was grabbed
    const onStack = slots ? null : stackUnder(gridId, d.item, dropCell(clientX - r.left, clientY - r.top, CELL * stageScale(), { x: 0, y: 0 }, true));
    if (onStack) return { kind: 'grid', gridId, x: onStack.x, y: onStack.y };
    const { x, y } = dropCell(clientX - r.left, clientY - r.top, CELL * stageScale(), d.grab, slots);
    return { kind: 'grid', gridId, x, y };
  }
  return null;
}

/**
 * The pointer cell when it lies on a stack that the carried item could merge into (`sameStackKind`, room left):
 * the sim merges a drop whose cell is covered by such a stack, so the pointer — not the grab offset — decides.
 */
function stackUnder(gridId: GridId, item: ItemInstance, cell: { x: number; y: number }): { x: number; y: number } | null {
  const grid = findGrid(checkState ?? gameStore.get(), gridId);
  if (!grid || baseOf(item).maxStack <= 1) return null;
  const p = grid.items.find((q) => placementCells(grid, q).some((c) => c.x === cell.x && c.y === cell.y));
  if (!p || p.item.id === item.id || !sameStackKind(p.item, item) || stackRoom(p.item, grid) <= 0) return null;
  return cell;
}

// --- checks ------------------------------------------------------------------------------------------------------

let checkState: GameState | null = null;
const checkCache = new Map<string, DropCheck>();

function toItemTarget(t: DropTarget, rotated: boolean): ItemTarget | null {
  if (t.kind === 'grid') return { kind: 'grid', gridId: t.gridId, x: t.x, y: t.y, rotated };
  if (t.kind === 'equip') return { kind: 'equip', slot: t.slot };
  if (t.kind === 'scroll') return { kind: 'scroll', index: t.index };
  return null;
}

function rectCells(t: DropTarget, d: DragState): { x: number; y: number }[] {
  if (t.kind !== 'grid') return [];
  const f = footprint(d.item, d.rotated);
  const out: { x: number; y: number }[] = [];
  for (let dy = 0; dy < f.h; dy++) for (let dx = 0; dx < f.w; dx++) out.push({ x: t.x + dx, y: t.y + dy });
  return out;
}

function evaluate(d: DragState, t: DropTarget): DropCheck {
  const s = checkState ?? gameStore.get();
  if (t.kind === 'zone') {
    const zone = zones.get(t.zone);
    if (!zone) return { ok: false, reason: 'invalid', cells: [] };
    try {
      if (d.split && d.count === undefined) {
        // shift-drag: the amount is asked on drop; check that at least one unit is welcome
        const c = zone.check(d.source, d.item, 1);
        return c.ok ? { ...c, label: 'Drop to choose how many' } : c;
      }
      return zone.check(d.source, d.item, d.count);
    } catch (error) {
      return { ok: false, reason: isNotImplemented(error) ? 'not_implemented' : 'invalid', cells: [] };
    }
  }
  const target = toItemTarget(t, d.rotated);
  if (!target) return { ok: false, reason: 'invalid', cells: [] };
  if (d.source.kind === 'item') {
    const partial = d.split || (d.count !== undefined && d.count < d.item.stack);
    if (partial) {
      // a part of a stack only goes into a grid cell, and the preview is the exact split (on a copy)
      if (target.kind !== 'grid') return { ok: false, reason: 'invalid', message: 'a split stack goes into a bag or the stash', cells: [] };
      const copy = structuredClone(s);
      const res = splitStack(copy, d.source.itemId, d.count ?? 1, target);
      if (!res.ok) return { ok: false, reason: res.reason, cells: rectCells(t, d), ...(res.message ? { message: res.message } : {}) };
      const merged = findItem(s, res.value.newItemId) !== null;
      return merged ? { ok: true, cells: rectCells(t, d), mergeInto: res.value.newItemId } : { ok: true, cells: rectCells(t, d) };
    }
    const c = canPlace(s, d.source.itemId, target);
    const out: DropCheck = { ok: c.ok, cells: c.cells.length ? c.cells : rectCells(t, d) };
    if (c.reason) out.reason = c.reason;
    if (c.mergeInto) out.mergeInto = c.mergeInto;
    if (c.swapWith) out.swapWith = c.swapWith;
    return out;
  }
  // a shop offer: ask `buy` on a copy of the state
  if (target.kind !== 'grid') return { ok: false, reason: 'wrong_slot', cells: [] };
  const copy = structuredClone(s);
  const src = d.source;
  try {
    const res = buy(copy, src.shopId, src.itemId, d.count ?? 1, target);
    return res.ok ? { ok: true, cells: rectCells(t, d), label: `Buy for ${res.value.paid} gold` } : { ok: false, reason: res.reason, cells: rectCells(t, d), ...(res.message ? { message: res.message } : {}) };
  } catch (error) {
    return { ok: false, reason: isNotImplemented(error) ? 'not_implemented' : 'invalid', cells: rectCells(t, d) };
  }
}

function checkFor(d: DragState, t: DropTarget | null): DropCheck | null {
  if (!t) return null;
  const key = `${targetKey(t)}:${d.rotated ? 1 : 0}`;
  const hit = checkCache.get(key);
  if (hit) return hit;
  const c = evaluate(d, t);
  checkCache.set(key, c);
  return c;
}

// --- lifecycle ---------------------------------------------------------------------------------------------------

/** Last pointer (finger) position, and the point the item is aimed with (the same for the mouse). */
let lastClient = { x: 0, y: 0 };
let lastAim = { x: 0, y: 0 };
let scrollTimer: ReturnType<typeof setInterval> | null = null;
let detach: (() => void) | null = null;
/** The pointer a drag follows (null: any, e.g. a sticky carry waiting for the next press). */
let dragPointer: number | null = null;

/** Client point → the view point the item is aimed with, and the client point of that. */
function aim(d: DragState, clientX: number, clientY: number): { view: { x: number; y: number }; client: { x: number; y: number } } {
  const v = toView(clientX, clientY);
  if (!d.touch) return { view: v, client: { x: clientX, y: clientY } };
  const lifted = liftedPoint(v, footprint(d.item, d.rotated), d.grab, CELL);
  const s = stageScale();
  return { view: lifted, client: { x: clientX + (lifted.x - v.x) * s, y: clientY + (lifted.y - v.y) * s } };
}

function refresh(clientX: number, clientY: number): void {
  const d = drag.peek();
  if (!d) return;
  lastClient = { x: clientX, y: clientY };
  const a = aim(d, clientX, clientY);
  lastAim = a.client;
  pointerView.value = a.view;
  const target = hitTest(a.client.x, a.client.y, d);
  if (targetKey(target) === targetKey(d.target) && d.check) return;
  drag.value = { ...d, target, check: checkFor(d, target) };
}

/** Auto-scroll a `data-autoscroll` container while the pointer is near its top or bottom edge. */
function autoScroll(): void {
  const d = drag.peek();
  if (!d) return;
  const el = elementUnder(lastAim.x, lastAim.y)?.closest<HTMLElement>('[data-autoscroll]');
  if (!el) return;
  const r = el.getBoundingClientRect();
  const edge = 18 * stageScale();
  let dy = 0;
  if (lastAim.y < r.top + edge) dy = -1;
  else if (lastAim.y > r.bottom - edge) dy = 1;
  if (!dy) return;
  const before = el.scrollTop;
  el.scrollTop += dy * Math.round(CELL / 3);
  if (el.scrollTop !== before) {
    drag.value = { ...d, target: null, check: null };
    refresh(lastClient.x, lastClient.y);
  }
}

function equipVerdicts(item: ItemInstance, source: DragSource): Partial<Record<EquipSlot, boolean>> {
  const out: Partial<Record<EquipSlot, boolean>> = {};
  if (source.kind !== 'item' || !checkState) return out;
  const slots = baseOf(item).slots ?? [];
  for (const slot of EQUIP_SLOTS) {
    if (!slots.includes(slot)) continue;
    out[slot] = canPlace(checkState, source.itemId, { kind: 'equip', slot }).ok;
  }
  return out;
}

export interface BeginOptions {
  grab?: { x: number; y: number };
  split?: boolean;
  count?: number;
  sticky?: boolean;
  /** Carried by a finger (aimed above it; the touch bar shows). */
  touch?: boolean;
  /** Follow only this pointer (the finger that picked the item up). */
  pointerId?: number;
  clientX: number;
  clientY: number;
}

/** Pick an item up. */
export function beginDrag(source: DragSource, item: ItemInstance, opts: BeginOptions): void {
  endDrag();
  checkState = structuredClone(gameStore.get());
  checkCache.clear();
  hideTooltip();
  const state: DragState = {
    source,
    item: structuredClone(item),
    rotated: item.rotated,
    grab: opts.grab ?? { x: 0, y: 0 },
    split: !!opts.split && item.stack > 1,
    sticky: !!opts.sticky,
    target: null,
    check: null,
    slotsOk: {},
    touch: !!opts.touch,
    barSide: toView(opts.clientX, opts.clientY).x > 320 ? 'left' : 'right',
  };
  if (opts.count !== undefined) state.count = opts.count;
  state.slotsOk = equipVerdicts(item, source);
  drag.value = state;
  dragPointer = opts.pointerId ?? null;
  document.documentElement.classList.add('inv-dragging');
  uiSound('pickup');

  const mine = (e: PointerEvent): boolean => dragPointer === null || e.pointerId === dragPointer;
  const onMove = (e: PointerEvent): void => {
    if (!mine(e)) return;
    // a sticky carry waiting for its touch does not follow stray moves of other pointers
    if (drag.peek()?.sticky && isTouch(e)) return;
    refresh(e.clientX, e.clientY);
  };
  const onUp = (e: PointerEvent): void => {
    if (drag.peek()?.sticky || !mine(e)) return;
    finishDrag(e.clientX, e.clientY);
  };
  const onDown = (e: PointerEvent): void => {
    const d = drag.peek();
    if (!d?.sticky) return;
    if ((e.target as Element | null)?.closest?.('[data-drag-ui]')) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.button === 2) return;
    if (isTouch(e)) {
      // the next touch picks the carried units up under that finger: place them, then lift to drop
      dragPointer = e.pointerId;
      drag.value = { ...d, sticky: false, touch: true, target: null, check: null };
      refresh(e.clientX, e.clientY);
      return;
    }
    finishDrag(e.clientX, e.clientY);
  };
  const onCancel = (e: PointerEvent): void => {
    if (dragPointer !== null && e.pointerId === dragPointer) cancelDrag();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (isAction(e, 'back')) {
      e.preventDefault();
      e.stopPropagation();
      cancelDrag();
    } else if (isAction(e, 'rotate')) {
      e.preventDefault();
      e.stopPropagation();
      rotateDrag();
    }
  };
  const onContext = (e: MouseEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    // a finger held still turns into `contextmenu` on Android: that is not the right button
    if (isTouch(e as MouseEvent & { pointerType?: string })) return;
    rotateDrag();
  };
  const onBlur = (): void => cancelDrag();
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('pointercancel', onCancel, true);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('contextmenu', onContext, true);
  window.addEventListener('blur', onBlur);
  scrollTimer = setInterval(autoScroll, 40);
  detach = () => {
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('pointercancel', onCancel, true);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('contextmenu', onContext, true);
    window.removeEventListener('blur', onBlur);
  };
  refresh(opts.clientX, opts.clientY);
}

/** Aim the carried item at a client point without a pointer (the gamepad's cursor, ADR 0033). */
export function dragTo(clientX: number, clientY: number): void {
  refresh(clientX, clientY);
}

/** Rotate the carried item (R or right click while dragging). */
export function rotateDrag(): void {
  const d = drag.peek();
  if (!d) return;
  const s = baseOf(d.item).size;
  if (s.w === s.h) return;
  const rotated = !d.rotated;
  const grab = rotateGrab(d.grab, footprint(d.item, rotated), rotated);
  drag.value = { ...d, rotated, grab, target: null, check: null };
  uiSound('rotate');
  refresh(lastClient.x, lastClient.y);
}

function endDrag(): void {
  detach?.();
  detach = null;
  if (scrollTimer) clearInterval(scrollTimer);
  scrollTimer = null;
  checkState = null;
  checkCache.clear();
  dragPointer = null;
  document.documentElement.classList.remove('inv-dragging');
  drag.value = null;
}

/** Esc: put it back where it was (nothing changed in the state). */
export function cancelDrag(): void {
  if (drag.peek()) endDrag();
}

/** Drop at a client point: commit through the sim, or show why not. */
export function finishDrag(clientX: number, clientY: number): void {
  const d0 = drag.peek();
  if (!d0) return;
  refresh(clientX, clientY);
  const d = drag.peek() ?? d0;
  const target = d.target;
  endDrag();
  if (!target) return;
  dropOn(d, target);
}

function dropOn(d: DragState, t: DropTarget): void {
  if (t.kind === 'zone') {
    const zone = zones.get(t.zone);
    if (!zone) return;
    const check = d.check;
    if (check && !check.ok) {
      flash(reasonText(check.reason, check.message));
      uiSound('error');
      return;
    }
    if (d.source.kind === 'item' && d.split && d.count === undefined) {
      splitRequest.value = { itemId: d.source.itemId, baseId: d.item.baseId, max: d.item.stack, target: null, zone: t.zone, carry: false };
      return;
    }
    zone.drop(d.source, d.item, d.count);
    return;
  }
  const target = toItemTarget(t, d.rotated);
  if (!target) return;
  if (d.source.kind === 'offer') {
    const src = d.source;
    perform('buy', (s) => buy(s, src.shopId, src.itemId, d.count ?? 1, target), 'purchase', true);
    return;
  }
  const itemId = d.source.itemId;
  const partial = d.split || (d.count !== undefined && d.count < d.item.stack);
  if (partial && target.kind !== 'grid') {
    // the chosen quantity never silently becomes the whole stack
    flash(reasonText('invalid', 'a split stack goes into a bag or the stash'));
    uiSound('error');
    return;
  }
  if (d.split && d.count === undefined && target.kind === 'grid') {
    splitRequest.value = { itemId, baseId: d.item.baseId, max: d.item.stack - 1, target, carry: false };
    return;
  }
  if (d.count !== undefined && d.count < d.item.stack && target.kind === 'grid') {
    inv.split(itemId, d.count, target);
    return;
  }
  inv.move(itemId, target);
}

// --- pressing on an item: click, double click, or the start of a drag ----------------------------------------

/**
 * Wire a pointerdown on an item element: a drag starts once the pointer moved a few pixels (so clicks and double
 * clicks still work; a finger needs `TOUCH_SLOP` CSS px, so a tap or a long press stays one). `grab` is computed
 * from where the item was pressed. Returns a function that disarms it (a long press took the press).
 */
export function armDrag(e: PointerEvent, source: DragSource, item: ItemInstance, opts: { slots?: boolean } = {}): () => void {
  if (e.button !== 0 || drag.peek()) return () => {};
  const touch = isTouch(e);
  // one finger works the items: the first one on the glass (a second finger is for the touch bar)
  if (touch && !e.isPrimary) return () => {};
  const pointerId = e.pointerId;
  const el = e.currentTarget as HTMLElement | null;
  const startX = e.clientX;
  const startY = e.clientY;
  const shift = e.shiftKey;
  let grab = { x: 0, y: 0 };
  if (el && !opts.slots) {
    const r = el.getBoundingClientRect();
    const cell = CELL * stageScale();
    const f = footprint(item, item.rotated);
    grab = {
      x: Math.max(0, Math.min(f.w - 1, Math.floor((startX - r.left) / cell))),
      y: Math.max(0, Math.min(f.h - 1, Math.floor((startY - r.top) / cell))),
    };
  }
  const threshold = touch ? TOUCH_SLOP : 3 * stageScale();
  const move = (ev: PointerEvent): void => {
    if (touch && ev.pointerId !== pointerId) return;
    // another drag began meanwhile (it owns the carried item): this press no longer arms anything
    if (drag.peek()) {
      cleanup();
      return;
    }
    if (touch ? Math.hypot(ev.clientX - startX, ev.clientY - startY) <= threshold : Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY) < threshold) return;
    cleanup();
    beginDrag(source, item, { grab, split: shift, clientX: ev.clientX, clientY: ev.clientY, ...(touch ? { touch: true, pointerId } : {}) });
  };
  const up = (ev: PointerEvent): void => {
    if (touch && ev.pointerId !== pointerId) return;
    cleanup();
  };
  const cleanup = (): void => {
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', up, true);
  };
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
  return cleanup;
}
