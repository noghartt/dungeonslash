/**
 * The inventory's top layer: the drag ghost, the "refused" note near the cursor, the context menu, the split
 * picker, the discard confirmation and the open container windows, plus the keyboard assist. It is mounted
 * automatically (through a portal into the stage overlay) by the first inventory component on screen, so a screen
 * that embeds `<GridView>` / `<InventoryPanel>` / `<LootPanel>` needs nothing else.
 *
 * Keyboard (pointer over an item, nothing carried): R rotate · E equip / unequip · Q quick-move · Space open a
 * container · Delete discard. While carrying: R or right click rotates, Esc puts it back. Shift: compare tooltips.
 * Touch: every one of those is in the item's long-press menu; while a finger carries an item the touch bar offers
 * Rotate and Put back (a second finger), and the item is drawn above the finger.
 */
import { signal } from '@preact/signals';
import { createContext, render } from 'preact';
import { useContext, useEffect, useRef } from 'preact/hooks';
import { isAction } from '../../app/input/bindings';
import { gameStore, state } from '../../app/store';
import { findItem } from '../../sim/inventory';
import { baseOf } from '../../sim/items';
import { hideTooltip } from '../base';
import { inv } from './actions';
import { ContainerWindows } from './containers';
import { closeTopContainer, openContainer, openContainers } from './containers-state';
import { cancelDrag, drag, rotateDrag, splitRequest } from './drag';
import { compareHeld, feedback, hoveredItem, pointedItem, pointerClient, pointerView, toView } from './feedback';
import { CELL } from './icon-source';
import { ItemArt } from './item-tile';
import { ContextMenu, DiscardConfirm, SplitPicker, closeMenu, discardRequest, menu } from './menu';
import { reasonText } from './labels';
import { installInventoryPad, openItemMenuAt } from './pad';
import './inventory.css';

function Ghost() {
  const d = drag.value;
  const p = pointerView.value;
  if (!d) return null;
  const left = Math.round(p.x - d.grab.x * CELL - CELL / 2);
  const top = Math.round(p.y - d.grab.y * CELL - CELL / 2);
  const units = d.count ?? d.item.stack;
  const c = d.check;
  const note = c ? (c.ok ? (c.label ?? (c.mergeInto ? 'Merge' : c.swapWith ? 'Swap' : null)) : reasonText(c.reason, c.message)) : null;
  return (
    <div class={`inv-ghost ${c ? (c.ok ? 'inv-ghost--ok' : 'inv-ghost--bad') : ''}`} style={{ left: `${left}px`, top: `${top}px` }} data-testid="inv-ghost">
      <div class="inv-ghost__art">
        <ItemArt item={d.item} rotated={d.rotated} />
      </div>
      {baseOf(d.item).maxStack > 1 && <span class="inv-item__stack">{units}</span>}
      {d.split && d.count === undefined && <span class="inv-ghost__split">split</span>}
      {note && <div class={`inv-ghost__note ${c?.ok ? '' : 'inv-ghost__note--bad'}`}>{note}</div>}
    </div>
  );
}

/**
 * While a finger carries an item: Rotate (the R key) and Put back (Esc), pressed with another finger. They act on
 * pointerdown (a second finger's tap makes no click while the first is down) and are not drop targets
 * (`data-drag-ui`). The bar sits at the top (the bottom edge has drop targets: the sell counter), on the side away
 * from where the drag began.
 */
function TouchBar() {
  const d = drag.value;
  if (!d?.touch) return null;
  const size = baseOf(d.item).size;
  const press = (fn: () => void) => (e: PointerEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    fn();
  };
  return (
    <div class={`inv-touchbar inv-touchbar--${d.barSide}`} data-drag-ui="" data-testid="inv-touchbar">
      {size.w !== size.h && (
        <button type="button" class={`ds-btn ds-btn--small inv-touchbar__btn ${d.rotated ? 'ds-btn--selected' : ''}`} data-testid="inv-touch-rotate" onPointerDown={press(rotateDrag)}>
          Rotate
        </button>
      )}
      <button type="button" class="ds-btn ds-btn--small inv-touchbar__btn" data-testid="inv-touch-cancel" onPointerDown={press(cancelDrag)}>
        Put back
      </button>
    </div>
  );
}

function Note() {
  const f = feedback.value;
  if (!f) return null;
  const left = Math.max(2, Math.min(640 - 150, Math.round(f.x + 8)));
  const top = Math.max(2, Math.min(346, Math.round(f.y - 16)));
  return (
    <div key={f.id} class={`inv-note inv-note--${f.tone}`} style={{ left: `${left}px`, top: `${top}px` }} data-testid="inv-note">
      {f.text}
    </div>
  );
}

const typing = (e: KeyboardEvent): boolean => {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
};

function useKeys(): void {
  useEffect(() => {
    const onMove = (e: PointerEvent): void => {
      pointerClient.x = e.clientX;
      pointerClient.y = e.clientY;
      if (!drag.peek()) pointerView.value = toView(e.clientX, e.clientY);
    };
    // a finger has no moves between taps: its presses are where it was
    const onDown = (e: PointerEvent): void => {
      if (e.pointerType === 'touch') onMove(e);
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (isAction(e, 'compare')) compareHeld.value = true;
      if (drag.peek() || typing(e) || document.querySelector('.ds-modal')) return;
      if (isAction(e, 'back')) {
        if (menu.peek()) {
          closeMenu();
          e.stopPropagation();
        } else if (closeTopContainer()) {
          e.stopPropagation();
        }
        return;
      }
      const id = hoveredItem.peek();
      if (!id || e.ctrlKey || e.metaKey || e.altKey) return;
      const found = findItem(gameStore.get(), id);
      if (!found) return;
      if (isAction(e, 'rotate')) inv.rotate(id);
      else if (isAction(e, 'equipItem')) {
        if (found.location.kind === 'equip') inv.unequip(found.location.slot);
        else if (found.location.kind === 'scroll') inv.unprepare(found.location.index);
        else inv.equip(id);
      } else if (isAction(e, 'quickMove')) inv.quickMove(id);
      else if (isAction(e, 'openContainer') && found.item.contents) openContainer(id, pointerView.peek());
      else if (isAction(e, 'discard')) discardRequest.value = id;
      else if (isAction(e, 'itemMenu')) openItemMenuAt(id);
      else return;
      e.preventDefault();
      hideTooltip();
    };
    const onKeyUp = (e: KeyboardEvent): void => {
      if (isAction(e, 'compare')) compareHeld.value = false;
    };
    const onBlur = (): void => {
      compareHeld.value = false;
    };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
      // a held compare (key or pad button) never outlives the layer
      compareHeld.value = false;
    };
  }, []);
}

/** True inside the layer's own tree: grids in container windows must not keep the layer alive themselves. */
const InsideLayer = createContext(false);

/** The layer itself (normally mounted by `useInventoryLayer`). */
export function InventoryLayer() {
  useKeys();
  useEffect(() => installInventoryPad(), []);
  // read the state so open windows / menus follow every commit
  void state.value;
  return (
    <InsideLayer.Provider value={true}>
    <div class="inv-layer" data-testid="inv-layer" data-compare={compareHeld.value ? 'true' : 'false'}>
      <ContainerWindows />
      <ContextMenu />
      <DiscardConfirm />
      <SplitPicker />
      <Ghost />
      <TouchBar />
      <Note />
    </div>
    </InsideLayer.Provider>
  );
}

// --- auto mounting -----------------------------------------------------------------------------------------------

const owners = signal<number[]>([]);
let nextToken = 1;
let host: HTMLElement | null = null;

function layerHost(): HTMLElement | null {
  if (host?.isConnected) return host;
  const root = document.querySelector('.ds-stage__ui') ?? document.body;
  if (!root) return null;
  host = document.createElement('div');
  host.className = 'inv-layer-host';
  root.appendChild(host);
  return host;
}

function resetTransient(): void {
  cancelDrag();
  menu.value = null;
  splitRequest.value = null;
  discardRequest.value = null;
  openContainers.value = [];
  hoveredItem.value = null;
  pointedItem.value = null;
  compareHeld.value = false;
}

/**
 * Called by every inventory component. While at least one is mounted, the layer lives in its own small Preact
 * root (a host div in the stage overlay; no preact/compat portal, which would remap `onChange` app-wide); when the
 * last one unmounts (screen change) the layer goes and drags, menus and container windows are reset.
 * Returns nothing to render (kept as a value so callers can place `{layer}` harmlessly).
 */
export function useInventoryLayer(): null {
  const inside = useContext(InsideLayer);
  const token = useRef(0);
  if (!token.current) token.current = nextToken++;
  useEffect(() => {
    // components rendered BY the layer (container windows) are not screen owners
    if (inside) return;
    const t = token.current;
    const before = owners.peek();
    owners.value = [...before, t];
    if (!before.length) {
      const target = layerHost();
      if (target) render(<InventoryLayer />, target);
    }
    return () => {
      const rest = owners.peek().filter((x) => x !== t);
      owners.value = rest;
      if (!rest.length) {
        resetTransient();
        if (host) render(null, host);
      }
    };
  }, []);
  return null;
}
