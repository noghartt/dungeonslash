/**
 * Right-click (touch: long-press) context menu of an owned item, the "how many?" split picker and the discard
 * confirmation. Opened by a finger, the menu has finger-sized entries and sits beside the finger, not under it.
 * Entries depend only on what the item IS and where it is; whether an action is allowed is the sim's answer
 * when it is chosen (its reason appears near the cursor).
 */
import { signal } from '@preact/signals';
import { useState } from 'preact/hooks';
import { state } from '../../app/store';
import { findItem } from '../../sim/inventory';
import { baseOf, itemName } from '../../sim/items';
import type { InstanceId } from '../../sim/types';
import { Button, Modal, isTouch } from '../base';
import { inv } from './actions';
import { openContainer } from './containers-state';
import { beginDrag, dropOnZone, splitRequest } from './drag';
import { feedback, pointerClient, toView } from './feedback';

export interface MenuState {
  itemId: InstanceId;
  x: number;
  y: number;
  /** Opened by a long press: big entries, placed beside the finger. */
  touch?: boolean;
}

export const menu = signal<MenuState | null>(null);
export const discardRequest = signal<InstanceId | null>(null);

/** Open the context menu of an owned item at a client point (`touch`: opened by a long press). */
export function openMenu(itemId: InstanceId, clientX: number, clientY: number, touch = false): void {
  const p = toView(clientX, clientY);
  feedback.value = null;
  menu.value = { itemId, x: Math.round(p.x), y: Math.round(p.y), ...(touch ? { touch: true } : {}) };
}

/** Menu entry height in view px (mouse / finger), and the menu's width. */
export const MENU_ENTRY_H = { mouse: 12, touch: 22 } as const;
export const MENU_W = { mouse: 92, touch: 104 } as const;
/** Gap between the fingertip and a menu opened by touch. */
const FINGER_GAP = 16;

/** Where the menu box goes (view px): at the cursor for the mouse; beside the finger, inside the view, for touch. */
export function menuBox(m: { x: number; y: number; touch?: boolean }, entries: number): { left: number; top: number; w: number; h: number } {
  const touch = !!m.touch;
  const w = touch ? MENU_W.touch : MENU_W.mouse;
  const h = 14 + entries * (touch ? MENU_ENTRY_H.touch : MENU_ENTRY_H.mouse);
  if (!touch) return { left: Math.min(m.x, 640 - w), top: Math.min(m.y, 360 - h - 2), w, h };
  // right of the finger, else left of it; vertically centred on it, kept in the view
  const left = m.x + FINGER_GAP + w <= 638 ? m.x + FINGER_GAP : Math.max(2, m.x - FINGER_GAP - w);
  const top = Math.max(2, Math.min(360 - h - 2, Math.round(m.y - h / 2)));
  return { left, top, w, h };
}

export function closeMenu(): void {
  menu.value = null;
}

interface Entry {
  id: string;
  label: string;
  run: () => void;
  danger?: boolean;
}

function entriesFor(itemId: InstanceId): Entry[] {
  const s = state.value;
  const found = findItem(s, itemId);
  if (!found) return [];
  const { item, location } = found;
  const base = baseOf(item);
  const out: Entry[] = [];
  const hero = s.hero;
  if (location.kind === 'equip') {
    if (location.slot !== 'pouch') out.push({ id: 'unequip', label: 'Unequip', run: () => inv.unequip(location.slot) });
  } else if (base.slots?.length) {
    out.push({ id: 'equip', label: 'Equip', run: () => inv.equip(itemId) });
  }
  if (base.consumable) {
    const where = s.run ? 'dungeon' : 'village';
    if (base.consumable.usableIn.includes(where)) out.push({ id: 'use', label: 'Use', run: () => inv.use(itemId) });
  }
  const m = menu.peek();
  if (item.contents) out.push({ id: 'open', label: 'Open', run: () => openContainer(itemId, m ? { x: m.x, y: m.y } : undefined) });
  if (location.kind === 'scroll') {
    out.push({ id: 'unprepare', label: 'Unprepare', run: () => inv.unprepare(location.index) });
  } else if ((base.kind === 'scroll' || base.kind === 'tome') && hero) {
    const free = hero.inventory.scrolls.findIndex((x) => x === null);
    out.push({ id: 'prepare', label: 'Prepare', run: () => inv.prepare(itemId, free >= 0 ? free : 0) });
  }
  if (location.kind === 'grid' && base.size.w !== base.size.h) out.push({ id: 'rotate', label: 'Rotate', run: () => inv.rotate(itemId) });
  if (location.kind === 'grid' && item.stack > 1) {
    out.push({ id: 'split', label: 'Split…', run: () => (splitRequest.value = { itemId, baseId: item.baseId, max: item.stack - 1, target: null, carry: true }) });
  }
  const quickLabel = location.kind === 'grid' && (location.gridId === 'stash' || location.gridId === 'loot') ? 'Take' : s.run ? 'Drop to loot' : 'To the Vault';
  if (!(location.kind === 'equip' && location.slot === 'pouch')) out.push({ id: 'quick', label: quickLabel, run: () => inv.quickMove(itemId) });
  if (!(location.kind === 'equip' && location.slot === 'pouch')) out.push({ id: 'discard', label: 'Discard…', danger: true, run: () => (discardRequest.value = itemId) });
  return out;
}

export function ContextMenu() {
  const m = menu.value;
  if (!m) return null;
  const found = findItem(state.value, m.itemId);
  const entries = entriesFor(m.itemId);
  if (!found || !entries.length) return null;
  const { left, top } = menuBox(m, entries.length);
  return (
    <div class="inv-menu-veil" onPointerDown={() => closeMenu()} onContextMenu={(e) => (e.preventDefault(), closeMenu())}>
      <div class={`inv-menu ${m.touch ? 'inv-menu--touch' : ''}`} style={{ left: `${left}px`, top: `${top}px` }} data-testid="inv-menu" data-touch={m.touch ? 'true' : undefined} onPointerDown={(e) => e.stopPropagation()}>
        <div class={`inv-menu__title inv-rarity--${found.item.rarity}`}>{itemName(found.item)}</div>
        {entries.map((e) => (
          <button
            key={e.id}
            type="button"
            class={`inv-menu__entry ${e.danger ? 'inv-menu__entry--danger' : ''}`}
            data-testid={`inv-menu-${e.id}`}
            onClick={() => {
              closeMenu();
              e.run();
            }}
          >
            {e.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function SplitPicker() {
  const req = splitRequest.value;
  const [text, setText] = useState<string | null>(null);
  if (!req) return null;
  const typed = text === null ? NaN : parseInt(text, 10);
  const amount = Math.max(1, Math.min(req.max, Number.isFinite(typed) ? typed : Math.ceil(req.max / 2)));
  const close = (): void => {
    splitRequest.value = null;
    setText(null);
  };
  const confirm = (): void => {
    close();
    if (req.zone) {
      dropOnZone(req.zone, req.itemId, amount);
      return;
    }
    if (req.target) {
      inv.split(req.itemId, amount, req.target);
      return;
    }
    const found = findItem(state.peek(), req.itemId);
    if (found) beginDrag({ kind: 'item', itemId: req.itemId }, found.item, { count: amount, sticky: true, clientX: pointerClient.x, clientY: pointerClient.y, ...(isTouch() ? { touch: true } : {}) });
  };
  return (
    <Modal
      open
      testid="inv-split"
      title={req.zone ? "Sell how many?" : "Split the stack"}
      width={180}
      onClose={close}
      footer={
        <>
          <Button testid="inv-split-cancel" size="small" sound="close" onClick={close}>
            Cancel
          </Button>
          <Button testid="inv-split-confirm" size="small" variant="primary" onClick={confirm}>
            {req.zone ? 'Sell' : 'Split'} {amount}
          </Button>
        </>
      }
    >
      <div class="ds-col">
        <span class="ds-label">How many? (1–{req.max})</span>
        <div class="ds-row">
          <input
            class="ds-range"
            type="range"
            min={1}
            max={req.max}
            value={amount}
            data-testid="inv-split-range"
            onInput={(e) => setText((e.currentTarget as HTMLInputElement).value)}
          />
          <input
            class="ds-input inv-split__num"
            type="number"
            min={1}
            max={req.max}
            value={text ?? String(amount)}
            data-testid="inv-split-amount"
            onInput={(e) => setText((e.currentTarget as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') confirm();
            }}
          />
        </div>
      </div>
    </Modal>
  );
}

export function DiscardConfirm() {
  const id = discardRequest.value;
  if (!id) return null;
  const found = findItem(state.value, id);
  const close = (): void => {
    discardRequest.value = null;
  };
  if (!found) return null;
  return (
    <Modal
      open
      testid="inv-discard"
      title="Discard for good?"
      variant="blood"
      width={200}
      onClose={close}
      footer={
        <>
          <Button testid="inv-discard-cancel" size="small" sound="close" onClick={close}>
            Keep it
          </Button>
          <Button
            testid="inv-discard-confirm"
            size="small"
            variant="primary"
            onClick={() => {
              close();
              inv.discard(id);
            }}
          >
            Discard
          </Button>
        </>
      }
    >
      <p class="inv-confirm">
        <span class={`inv-rarity--${found.item.rarity}`}>{itemName(found.item)}</span>
        {found.item.stack > 1 ? ` ×${found.item.stack}` : ''}
        {found.item.contents?.items.length ? ' and everything inside it' : ''} will be lost.
      </p>
    </Modal>
  );
}
