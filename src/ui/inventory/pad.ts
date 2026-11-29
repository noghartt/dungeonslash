/**
 * Items with a gamepad (ADR 0033). The pad's focus walks the grids cell by cell (cells, slots and drop zones are
 * places of the focus navigation); this handler adds what a pointer would do there:
 *
 * * **A** on a cell or slot with an item (or on a shop offer): pick it up — a sticky drag grabbed at that cell;
 * * the directions then move the carried item with the focus (only across places it can be dropped on);
 * * **A** again drops it where the focus is (the sim's verdict, as for the mouse); **X** rotates it (the rotate
 *   action, also while carried); **B** puts it back (the back action);
 * * **Y** (item menu) opens the context menu of the focused item.
 *
 * Everything goes through `beginDrag` / `dragTo` / `finishDrag`, so validity, tints and the ghost are the
 * mouse's.
 */
import { effect } from '@preact/signals';
import { ensureFocus, focusedInLayer, modality, registerPadHandler, spatialMove } from '../../app/input';
import { hideTooltip } from '../base';
import { findItem } from '../../sim/inventory';
import { gameStore } from '../../app/store';
import type { InstanceId } from '../../sim/types';
import { beginDrag, drag, dragTo, finishDrag, footprint } from './drag';
import { CELL } from './icon-source';
import { stageScale } from './feedback';
import { tileInfo } from './item-tile';
import { openMenu } from './menu';

/** The pad carries the current drag (not the mouse). */
let carrying = false;

const centre = (el: Element): { x: number; y: number } => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

/** The item tile under the centre of a place (a cell under its item, a slot, the tile itself). */
function tileUnder(el: HTMLElement): HTMLElement | null {
  if (el.classList.contains('inv-item')) return el;
  const own = el.querySelector<HTMLElement>(':scope > .inv-item');
  if (own) return own;
  const c = centre(el);
  for (const hit of el.ownerDocument.elementsFromPoint(c.x, c.y)) {
    const tile = (hit as HTMLElement).closest?.<HTMLElement>('.inv-item');
    if (tile) return tile;
  }
  return null;
}

const isPlace = (el: HTMLElement): boolean => el.classList.contains('inv-cell') || el.hasAttribute('data-drop') || el.classList.contains('inv-item');

function pick(place: HTMLElement): boolean {
  const tileEl = tileUnder(place);
  const info = tileInfo(tileEl);
  if (!tileEl || !info) return false;
  const c = centre(place);
  let grab = { x: 0, y: 0 };
  if (!info.slot) {
    const r = tileEl.getBoundingClientRect();
    const cell = CELL * stageScale();
    const f = footprint(info.item, info.item.rotated);
    grab = { x: Math.max(0, Math.min(f.w - 1, Math.floor((c.x - r.left) / cell))), y: Math.max(0, Math.min(f.h - 1, Math.floor((c.y - r.top) / cell))) };
  }
  // the latest copy of an owned item (the tile's may be a render old)
  const item = info.source.kind === 'item' ? (findItem(gameStore.get(), info.source.itemId)?.item ?? info.item) : info.item;
  beginDrag(info.source, item, { grab, sticky: true, clientX: c.x, clientY: c.y });
  carrying = true;
  dragTo(c.x, c.y);
  return true;
}

/** The item id on a focused place (for the item menu). */
function itemOn(el: HTMLElement | null): InstanceId | null {
  if (!el || !isPlace(el)) return null;
  const info = tileInfo(tileUnder(el));
  return info && info.source.kind === 'item' ? info.source.itemId : null;
}

/** The item menu of the focused item, opened at its place (the pad's Y; the item-menu action). */
export function openItemMenuAt(itemId: InstanceId): void {
  const el = focusedInLayer();
  const on = el && itemOn(el) === itemId ? el : document.querySelector(`.inv-item[data-item="${itemId}"]`);
  if (!on) return;
  const c = centre(on);
  hideTooltip();
  openMenu(itemId, c.x, c.y);
  // the menu is the pad's layer now: its first entry takes the focus once it is drawn
  if (modality.peek() === 'pad') requestAnimationFrame(() => ensureFocus());
}

let installed = 0;
let detach: (() => void) | null = null;

/** Mounted with the inventory layer (once, however many layers). */
export function installInventoryPad(): () => void {
  if (installed++ === 0) {
    const off = registerPadHandler({
      confirm(focused) {
        if (carrying && drag.peek()) {
          const at = focused ?? null;
          if (!at) return true;
          const c = centre(at);
          carrying = false;
          finishDrag(c.x, c.y);
          return true;
        }
        if (!focused || drag.peek() || !isPlace(focused)) return false;
        return pick(focused);
      },
      nav(dir, focused) {
        if (!carrying || !drag.peek() || !focused) return false;
        // while carrying, the focus moves only between places the item can be dropped on
        spatialMove(focused, dir, (el) => el.classList.contains('inv-cell') || (el.hasAttribute('data-drop') && el.dataset['drop'] !== 'grid'));
        return true;
      },
      moved(el) {
        if (!carrying || !drag.peek()) return;
        const c = centre(el);
        dragTo(c.x, c.y);
      },
    });
    const stop = effect(() => {
      if (!drag.value) carrying = false;
    });
    detach = () => {
      off();
      stop();
    };
  }
  return () => {
    if (--installed === 0) {
      detach?.();
      detach = null;
      carrying = false;
    }
  };
}
