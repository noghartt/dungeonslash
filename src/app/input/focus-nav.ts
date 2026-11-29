/**
 * Focus navigation for the gamepad (and for keys bound to the four directions), ADR 0033.
 *
 * * **Layer**: the top-most of the rotate layer, the last open modal, the item menu, else the whole UI overlay.
 *   Focus never leaves it (modals trap it).
 * * **Candidates**: enabled, visible, focusable elements of the layer (buttons, fields, links, `[tabindex]`,
 *   `[data-nav]`) plus inventory cells (`.inv-cell`, given `tabindex=-1` when the pad first lands on one); never
 *   `disabled`, `aria-disabled="true"`, `inert`, hidden or zero-sized.
 * * **Move**: screen handlers first (`registerPadHandler`: the passive tree walks its graph, an item carried by
 *   the pad follows the cursor), else the nearest candidate in the direction (`spatial.ts`). A range input takes
 *   left / right as its own value, a select cycles its options.
 * * **Hover**: the pad has no pointer, so the focused element is "hovered" for it — `pointerenter` / `pointerleave`
 *   go to the element under its centre and its ancestors, as a mouse would send them: tooltips, the map's path
 *   preview, the tree's path, the inventory's hovered item (its R / E / Q keys) all follow the focus.
 * * **Confirm**: handlers first (inventory pick / place), else a click on the focused element.
 */
import { modality } from './modality';
import { firstCandidate, nearestInDirection } from './spatial';
import type { Direction, Rect } from './spatial';

export interface PadHandler {
  /** A direction while `focused` has the focus; true = handled (no spatial move). */
  nav?(dir: Direction, focused: HTMLElement | null): boolean;
  /** Confirm on `focused`; true = handled (no click). */
  confirm?(focused: HTMLElement | null): boolean;
  /** The pad moved the focus to `el` (after hover emulation). */
  moved?(el: HTMLElement): void;
}

const handlers: PadHandler[] = [];

/** Register a handler (the newest is asked first); returns the unregister function. */
export function registerPadHandler(h: PadHandler): () => void {
  handlers.unshift(h);
  return () => {
    const i = handlers.indexOf(h);
    if (i >= 0) handlers.splice(i, 1);
  };
}

const FOCUSABLE = 'button, input, select, textarea, a[href], [tabindex], [data-nav], .inv-cell, .inv-item, [data-drop="equip"], [data-drop="scroll"], [data-drop="zone"]';
/** Placed things the pad lands on although they are not focusable by Tab (given `tabindex=-1` on arrival). */
const PAD_PLACES = '.inv-cell, .inv-item, [data-drop], [data-nav]';

/** The layer the pad works in. */
export function topLayer(doc: Document = document): HTMLElement | null {
  const rotate = doc.querySelector<HTMLElement>('[data-testid="shell-rotate"]');
  // the rotate layer is position: fixed (no offsetParent): it is up when it is displayed
  if (rotate && rotate.style.display !== 'none' && rotate.getBoundingClientRect().width > 0) return rotate;
  // the top of the modal stack (the window opened last), not the last one in document order
  let top: HTMLElement | null = null;
  for (const m of doc.querySelectorAll<HTMLElement>('.ds-modal')) if (!top || Number(m.dataset['modalSeq'] ?? 0) >= Number(top.dataset['modalSeq'] ?? 0)) top = m;
  if (top) return top;
  const veil = doc.querySelector<HTMLElement>('.inv-menu-veil');
  if (veil) return veil;
  return doc.querySelector<HTMLElement>('.ds-stage__ui') ?? doc.body;
}

function visible(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return false;
  const check = (el as HTMLElement & { checkVisibility?: (o?: object) => boolean }).checkVisibility;
  if (typeof check === 'function' && !check.call(el, { visibilityProperty: true, checkOpacity: false })) return false;
  return true;
}

/** Can the pad land on this element? */
export function navigable(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled) return false;
  if (el.getAttribute('aria-disabled') === 'true') return false;
  if (el.getAttribute('tabindex') === '-1' && !el.matches(PAD_PLACES)) return false;
  // an item on a cell or in a slot is reached through that cell / slot
  if (el.classList.contains('inv-item') && el.parentElement?.closest('[data-drop]')) return false;
  if (el.closest('[inert], [aria-hidden="true"], .ds-tooltip, [data-nav-skip]')) return false;
  if (el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'hidden') return false;
  // the drag's own touch bar and the cells under the loading screen are not places
  if (el.closest('[data-drag-ui]')) return false;
  return visible(el);
}

export function candidates(layer: HTMLElement | null = topLayer()): HTMLElement[] {
  if (!layer) return [];
  const out: HTMLElement[] = [];
  for (const el of layer.querySelectorAll<HTMLElement>(FOCUSABLE)) if (navigable(el)) out.push(el);
  return out;
}

const rectOf = (el: Element): Rect => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};

/** The focused element, when it is inside the pad's layer. */
export function focusedInLayer(doc: Document = document): HTMLElement | null {
  const active = doc.activeElement as HTMLElement | null;
  const layer = topLayer(doc);
  if (!active || active === doc.body || !layer || !layer.contains(active)) return null;
  return active;
}

// --- hover emulation ---------------------------------------------------------------------------------------------

let hoverChain: Element[] = [];

function hoverTarget(el: HTMLElement): Element {
  const r = el.getBoundingClientRect();
  const doc = el.ownerDocument;
  const hit = doc.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  if (!hit) return el;
  if (el.contains(hit)) return hit;
  // a cell / drop slot sits under what is placed on it: hover that
  if (el.classList.contains('inv-cell') || el.hasAttribute('data-drop')) return hit;
  return el;
}

function pointer(type: 'pointerenter' | 'pointerleave', target: Element, x: number, y: number): void {
  const Ctor = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
  target.dispatchEvent(new Ctor(type, { bubbles: false, cancelable: false, clientX: x, clientY: y, pointerType: 'mouse', pointerId: 1, isPrimary: true } as PointerEventInit));
}

/** Leave whatever the pad hovered (a mouse took over, or the pad focus is gone). */
export function clearPadHover(): void {
  for (const el of hoverChain) if (el.isConnected) pointer('pointerleave', el, 0, 0);
  hoverChain = [];
}

/** "Hover" the element under `el`'s centre and its ancestors, leaving the previous chain. */
export function hoverFor(el: HTMLElement): void {
  const target = hoverTarget(el);
  const chain: Element[] = [];
  for (let e: Element | null = target; e && e !== el.ownerDocument.body; e = e.parentElement) chain.push(e);
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  for (const old of hoverChain) if (!chain.includes(old) && old.isConnected) pointer('pointerleave', old, x, y);
  const entering = chain.filter((e) => !hoverChain.includes(e)).reverse();
  hoverChain = chain;
  for (const e of entering) pointer('pointerenter', e, x, y);
}

// --- focus -------------------------------------------------------------------------------------------------------

/** Give `el` the focus as the pad does (tabindex for cells, hover, handlers told). */
/** Where the pad was lately (newest first): a closed menu or window hands the focus back to the latest live one. */
const history: HTMLElement[] = [];

export function padFocus(el: HTMLElement): void {
  const at = history.indexOf(el);
  if (at >= 0) history.splice(at, 1);
  history.unshift(el);
  history.length = Math.min(history.length, 12);
  if (!el.hasAttribute('tabindex') && !el.matches('button, input, select, textarea, a[href]')) el.tabIndex = -1;
  el.focus({ preventScroll: false });
  hoverFor(el);
  for (const h of [...handlers]) h.moved?.(el);
}

function initial(layer: HTMLElement | null): HTMLElement | null {
  const list = candidates(layer);
  if (!list.length) return null;
  // the main action of the layer first (a primary button), else the top-left-most
  const primary = list.findIndex((el) => el.classList.contains('ds-btn--primary') && !el.closest('.ds-tabs'));
  return list[firstCandidate(list.map(rectOf), primary)] ?? null;
}

/** Focus somewhere sensible on the top layer when nothing there has it. */
export function ensureFocus(doc: Document = document): HTMLElement | null {
  const current = focusedInLayer(doc);
  if (current && navigable(current)) return current;
  // back where the pad was before a menu or a window took the focus away
  const layer = topLayer(doc);
  const back = history.find((h) => h.isConnected && !!layer?.contains(h) && navigable(h));
  const el = back ?? initial(layer);
  if (el) padFocus(el);
  return el;
}

/** View pixels a pad step scrolls a focused list. */
const SCROLL_STEP_VIEW = 24;

/** A focused scrolling list takes up / down as scrolling until its end, then the focus moves on. */
function stepScroll(el: HTMLElement, dir: Direction): boolean {
  if ((dir !== 'up' && dir !== 'down') || !el.hasAttribute('tabindex') || el.scrollHeight <= el.clientHeight + 1) return false;
  const before = el.scrollTop;
  const scale = el.getBoundingClientRect().height / Math.max(1, el.offsetHeight) || 1;
  const step = Math.max(8, Math.round(SCROLL_STEP_VIEW * scale));
  el.scrollTop = before + (dir === 'down' ? step : -step);
  return el.scrollTop !== before;
}

function stepField(el: HTMLElement, dir: Direction): boolean {
  if (stepScroll(el, dir)) return true;
  if (dir !== 'left' && dir !== 'right') return false;
  if (el instanceof HTMLInputElement && el.type === 'range') {
    if (dir === 'left') el.stepDown();
    else el.stepUp();
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  if (el instanceof HTMLSelectElement && el.options.length > 0) {
    const n = el.options.length;
    el.selectedIndex = (el.selectedIndex + (dir === 'left' ? n - 1 : 1)) % n;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  return false;
}

/** Move the focus one step in `dir`. Returns the newly focused element (or the unchanged one). */
export function moveFocus(dir: Direction, doc: Document = document): HTMLElement | null {
  const current = focusedInLayer(doc);
  for (const h of [...handlers]) if (h.nav?.(dir, current)) return focusedInLayer(doc);
  if (!current || !navigable(current)) return ensureFocus(doc);
  if (stepField(current, dir)) return current;
  return spatialMove(current, dir);
}

/** The plain spatial step from `current` among the layer's candidates (that pass `filter`). */
export function spatialMove(current: HTMLElement, dir: Direction, filter?: (el: HTMLElement) => boolean): HTMLElement {
  const list = candidates(topLayer(current.ownerDocument)).filter((el) => el !== current && (!filter || filter(el)));
  const next = list[nearestInDirection(rectOf(current), list.map(rectOf), dir)];
  if (next) padFocus(next);
  return next ?? current;
}

/** Confirm on the focused element: handlers first, else click it (or find a focus first). */
export function confirmFocus(doc: Document = document): void {
  const current = focusedInLayer(doc);
  // the target is checked again at the press: a control that became disabled, aria-disabled, hidden or covered
  // since the focus landed is never activated; the focus moves to one that can be (without activating it)
  if (current && !navigable(current)) {
    const el = doc.activeElement as HTMLElement | null;
    el?.blur?.();
    ensureFocus(doc);
    return;
  }
  for (const h of [...handlers]) if (h.confirm?.(current)) return;
  if (!current) {
    ensureFocus(doc);
    return;
  }
  if (current instanceof HTMLInputElement && (current.type === 'text' || current.type === 'search')) {
    current.select?.();
    return;
  }
  current.click();
}

/** Next / previous tab of the tab row nearest the focus (or the first visible one). */
export function stepTabs(delta: 1 | -1, doc: Document = document): boolean {
  const layer = topLayer(doc);
  if (!layer) return false;
  const rows = [...layer.querySelectorAll<HTMLElement>('[role="tablist"]')].filter(visible);
  if (!rows.length) return false;
  const active = doc.activeElement;
  const row = rows.find((r) => active && r.contains(active)) ?? rows[0] as HTMLElement;
  const tabs = [...row.querySelectorAll<HTMLElement>('[role="tab"]')];
  const usable = tabs.filter((t) => !(t as HTMLButtonElement).disabled);
  if (usable.length < 2) return false;
  const at = Math.max(0, usable.findIndex((t) => t.getAttribute('aria-selected') === 'true'));
  const next = usable[(at + delta + usable.length) % usable.length] as HTMLElement;
  next.click();
  // the content changed under the focus: keep the focus on the tab row so the next press starts there
  if (modality.peek() === 'pad') padFocus(next);
  return true;
}
