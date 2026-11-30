/**
 * Tooltips. One floating box for the whole UI, drawn by `<TooltipLayer />` (mounted once by the app root) in the
 * 640×360 space and kept inside it. Show one by wrapping anything in `<Tooltip>`, or imperatively with
 * `showTooltip` / `hideTooltip` (inventory cells, tree nodes, canvas hit areas).
 *
 * Touch (no hover): `touchTip` from an anchor's `onPointerDown`. A tap shows the tip of an element that does
 * nothing on tap (and a second tap on it, or a press anywhere else, takes it down); an element whose tap acts
 * (a button) shows its tip on a long press instead, and the press does not act. A touch tip is placed away from
 * the finger (`placeTip`).
 *
 * Nested tips (ADR 0034, Paradox-style glossary terms): a tooltip whose content holds glossary terms (`.ds-term`)
 * **locks** after `LOCK_MS` (a gilt fill runs along its foot) or at once on the `lockTip` action (Shift) or a
 * click on its term; a locked tip takes the pointer, so the mouse can move into it and hover the terms inside,
 * which open the next level (`showNestedTip`), up to `MAX_TIP_LEVELS`. A level closes when the pointer has left it,
 * its anchor and its children for `GRACE_MS`; an unlocked one closes with its anchor as before. Touch: a tip with
 * terms is locked from the start; a tap on a term inside opens the next level; a finger's box takes only taps on its
 * terms (term.css), so any other tap goes through as before and closes the stack.
 */
import { signal } from '@preact/signals';
import type { CSSProperties, ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { VIEW_H, VIEW_W } from '../../data/ids';
import type { Rarity } from '../../data/ids';
import { placeTip } from './tip-place';
import { claimTip, focusFromTouch, isTouch, pressGesture } from './touch';
import { isAction } from '../../app/input/bindings';
import { hintText } from './key-hint';

export interface TooltipState {
  title?: ComponentChildren;
  content: ComponentChildren;
  /** Anchor rectangle in view (640×360) coordinates; the box is placed below it, or above when it would not fit. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Identity of the owner so one tooltip does not hide another's. */
  owner: unknown;
  /** Item rarity: tints the frame (GDD §7.3). */
  rarity?: Rarity;
  /** Shown by a finger at this view point: placed away from it, dismissed by the next press elsewhere. */
  touch?: { x: number; y: number };
  /** The element the tip belongs to (a press inside it does not dismiss a touch tip). */
  el?: Element;
  /** Locked (ADR 0034): the box takes the pointer and stays while the pointer is inside it or its children. */
  locked?: boolean;
  /** How a tip with terms locks: 'delay' (default) by itself after LOCK_MS, 'key' only by the lock key or a click. */
  lock?: 'delay' | 'key';
  grace?: number;
}

/** A nested tip (level ≥ 1): the tooltip of a glossary term inside another tooltip. */
export interface NestedTip {
  /** What it explains (a glossary id): a second hover on the same term keeps it. */
  key: string;
  title?: ComponentChildren;
  content: ComponentChildren;
  /** The term it hangs from, and its rectangle in view coordinates. */
  el: Element;
  x: number;
  y: number;
  w: number;
  h: number;
  locked: boolean;
  touch?: { x: number; y: number };
}

/** Delay before a lockable tip locks by itself (Paradox: ~0.6 s). */
export const LOCK_MS = 600;
/** How long the pointer may be outside a locked tip (crossing the gap from its anchor) before it closes. */
export const GRACE_MS = 300;
/** The base tip plus at most this many nested levels in total. */
export const MAX_TIP_LEVELS = 4;

/** Levels 1.. (index 0 is level 1). Cleared whenever the base tip goes or changes owner. */
export const nestedTips = signal<NestedTip[]>([]);

export interface TooltipOptions {
  rarity?: Rarity;
  /**
   * 'key': a tip of a dense grid (inventory cells, tree nodes) locks only by the lock key, never by itself, so a
   * pointer moving on across the grid is never caught by a box that waited for it (ADR 0034).
   */
  lock?: 'delay' | 'key';
  /** How long (ms) a locked tip waits for the pointer that left its anchor (default GRACE_MS): a tip far from its anchor needs longer. */
  grace?: number;
  /** View point of the finger that asked for it (see `touchTip`). */
  touch?: { x: number; y: number } | null;
}

export const tooltip = signal<TooltipState | null>(null);

/** Rectangle of an element in view coordinates (undoes the stage scale). */
export function viewRect(element: Element): { x: number; y: number; w: number; h: number } {
  const root = element.closest('.ds-stage__ui') ?? document.querySelector('.ds-stage__ui');
  const r = element.getBoundingClientRect();
  if (!root) return { x: r.left, y: r.top, w: r.width, h: r.height };
  const base = root.getBoundingClientRect();
  const scale = base.width / VIEW_W || 1;
  return { x: (r.left - base.left) / scale, y: (r.top - base.top) / scale, w: r.width / scale, h: r.height / scale };
}

/** Client point → view point (undoes the stage scale). */
export function viewPoint(clientX: number, clientY: number): { x: number; y: number } {
  const root = typeof document !== 'undefined' ? document.querySelector('.ds-stage__ui') : null;
  if (!root) return { x: clientX, y: clientY };
  const base = root.getBoundingClientRect();
  const scale = base.width / VIEW_W || 1;
  return { x: (clientX - base.left) / scale, y: (clientY - base.top) / scale };
}

export function showTooltip(anchor: Element, content: ComponentChildren, title?: ComponentChildren, owner: unknown = anchor, options: TooltipOptions = {}): void {
  const el = owner instanceof Element ? owner : anchor;
  const prev = tooltip.peek();
  // the same owner showing again (a content update, the pointer back on the anchor) keeps its lock and its children
  const same = !!prev && prev.owner === owner;
  if (!same && prev?.locked && !prev.touch && !options.touch && closeTimer !== null) {
    // the pointer is crossing from a locked tip's anchor to the tip (or just left it): another anchor on the way
    // does not take over; if the pointer is still on it when the locked tip closes, it shows then
    pending = () => showTooltip(anchor, content, title, owner, options);
    pendingAnchor = anchor;
    return;
  }
  pending = null;
  pendingAnchor = null;
  if (!same) nestedTips.value = [];
  cancelClose();
  tooltip.value = { ...viewRect(anchor), content, title, owner, el, ...(options.rarity ? { rarity: options.rarity } : {}), ...(options.touch ? { touch: options.touch } : {}), ...(options.lock ? { lock: options.lock } : {}), ...(options.grace ? { grace: options.grace } : {}), ...(same && prev?.locked ? { locked: true } : {}) };
}

// --- nested levels (ADR 0034) ----------------------------------------------------------------------------------

/** The tooltip level an element sits in (0 = the base box), or -1 outside every tooltip. */
export function tipLevelOf(el: Element | null): number {
  const box = el?.closest('[data-tip-level]');
  return box ? Number(box.getAttribute('data-tip-level')) : -1;
}

/** Number of open levels (0 = none). */
export function openTipLevels(): number {
  return tooltip.peek() ? 1 + nestedTips.peek().length : 0;
}

/**
 * Open `level` (≥ 1) hanging from `el` (a term inside level − 1); deeper levels close. Ignored beyond
 * `MAX_TIP_LEVELS` or when the parent level is not open.
 */
export function showNestedTip(level: number, el: Element, key: string, content: ComponentChildren, title?: ComponentChildren, opts: { touch?: { x: number; y: number } | null; locked?: boolean } = {}): void {
  if (level < 1 || level >= MAX_TIP_LEVELS || level > openTipLevels()) return;
  const list = nestedTips.peek();
  const current = list[level - 1];
  cancelClose();
  if (current && current.el === el && current.key === key) {
    // the same term again: keep it (and its children), only lock it if asked
    if (opts.locked && !current.locked) lockTipLevel(level);
    return;
  }
  const next = list.slice(0, level - 1);
  next.push({ key, content, title, el, ...viewRect(el), locked: !!opts.locked || !!opts.touch, ...(opts.touch ? { touch: opts.touch } : {}) });
  nestedTips.value = next;
}

/** Close `level` and everything above it (level 0 closes the base tip too). */
export function closeTipsFrom(level: number): void {
  if (level <= 0) {
    tooltip.value = null;
    nestedTips.value = [];
    return;
  }
  if (nestedTips.peek().length >= level) nestedTips.value = nestedTips.peek().slice(0, level - 1);
}

/** Lock `level` (0 = the base tip). */
export function lockTipLevel(level: number): void {
  if (level === 0) {
    const t = tooltip.peek();
    if (t && !t.locked) tooltip.value = { ...t, locked: true };
    return;
  }
  const list = nestedTips.peek();
  const tip = list[level - 1];
  if (tip && !tip.locked) nestedTips.value = list.map((n, i) => (i === level - 1 ? { ...n, locked: true } : n));
}

/** Is `level` open and locked? */
export function tipLocked(level: number): boolean {
  return level === 0 ? !!tooltip.peek()?.locked : !!nestedTips.peek()[level - 1]?.locked;
}

/** The nested level hanging from `el`, or 0. */
export function levelOfAnchor(el: Element): number {
  const i = nestedTips.peek().findIndex((n) => n.el === el);
  return i < 0 ? 0 : i + 1;
}

// the last mouse position (client px): where the stack is checked when an anchor lets go of a locked tip
const mouse = { x: -1, y: -1, known: false };
let closeTimer: ReturnType<typeof setTimeout> | null = null;
/** A show held back while a locked tip had the pointer's grace (see `showTooltip`). */
let pending: (() => void) | null = null;
let pendingAnchor: Element | null = null;

function cancelClose(): void {
  if (closeTimer !== null) clearTimeout(closeTimer);
  closeTimer = null;
  pending = null;
  pendingAnchor = null;
}

const inside = (el: Element | null | undefined, x: number, y: number): boolean => {
  if (!el || !el.isConnected) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
};

/**
 * The deepest level the point keeps open (-1: none): a level is held by its anchor, and when locked by its box;
 * holding a level holds every level below it.
 */
export function heldLevel(x: number, y: number, doc: Document = document): number {
  const base = tooltip.peek();
  if (!base) return -1;
  const box = (level: number): Element | null => doc.querySelector(`.ds-tooltip-layer [data-tip-level="${level}"]`);
  let held = -1;
  if (inside(base.el, x, y) || (base.locked && inside(box(0), x, y))) held = 0;
  nestedTips.peek().forEach((n, i) => {
    if (inside(n.el, x, y) || (n.locked && inside(box(i + 1), x, y))) held = i + 1;
  });
  return held;
}

/** Close what the mouse no longer holds (now, or after the grace when something locked would close). */
function checkStack(immediate = false): void {
  if (!tooltip.peek()) return cancelClose();
  const base = tooltip.peek();
  if (base?.touch) return;
  if (base?.el && !base.el.isConnected) {
    cancelClose();
    closeTipsFrom(0);
    return;
  }
  const held = mouse.known ? heldLevel(mouse.x, mouse.y) : -1;
  if (held >= openTipLevels() - 1) return cancelClose();
  if (immediate) {
    cancelClose();
    closeTipsFrom(held + 1);
    const show = pending;
    const at = pendingAnchor;
    pending = null;
    pendingAnchor = null;
    // the anchor the pointer (or the pad's focus) reached meanwhile shows its own tip now
    if (held < 0 && show && at && (inside(at, mouse.x, mouse.y) || at.contains(document.activeElement))) show();
    return;
  }
  if (closeTimer === null)
    closeTimer = setTimeout(() => {
      closeTimer = null;
      checkStack(true);
    }, base?.grace ?? GRACE_MS);
}

/** Is a tip shown by a finger for this element (or owner) right now? */
export function touchTipOf(owner: unknown): boolean {
  const t = tooltip.peek();
  return !!t?.touch && (t.owner === owner || t.el === owner);
}

/**
 * True when a tap on `target` (inside `root`) already does something: a live button, link or field. A control that
 * is a button only for the keyboard (focus shows its tip) says `data-tip-tap`: a tap shows its tip.
 */
export function tapActs(target: EventTarget | null, root: Element): boolean {
  const el = target instanceof Element ? target.closest('button, a[href], input, select, textarea, [role="button"], [data-tap]') : null;
  if (!el || !root.contains(el) || el.hasAttribute('data-tip-tap')) return false;
  return !(el as HTMLButtonElement).disabled && el.getAttribute('aria-disabled') !== 'true';
}

/**
 * The touch side of a tooltip anchor, called from its `onPointerDown` (a no-op for the mouse). `show(at)` gets the
 * finger's view point (pass it on as `showTooltip(…, { touch: at })`). `mode`: 'tap' — a tap toggles the tip and a
 * long press shows it; 'hold' — only a long press shows it (the tap belongs to the element's own action, and takes
 * a tip that is up down);
 * 'auto' — 'hold' when the press lands on a live control inside `el`, else 'tap'. Returns a cancel function
 * (keep it and call it when the anchor goes away). Nested anchors: the innermost one (its handler runs first)
 * claims the press (`claimTip`), the outer ones leave it alone. Nothing is shown for an anchor no longer in the DOM.
 */
export function touchTip(e: PointerEvent, el: Element, show: (at: { x: number; y: number }) => void, mode: 'tap' | 'hold' | 'auto' = 'tap', owner: unknown = el): () => void {
  if (!isTouch(e) || !claimTip(e)) return () => {};
  const m = mode === 'auto' ? (tapActs(e.target, el) ? 'hold' : 'tap') : mode;
  const wasOpen = touchTipOf(owner);
  const showAt = (x: number, y: number): void => {
    if (el.isConnected) show(viewPoint(x, y));
  };
  return pressGesture(e, {
    onHold: showAt,
    onTap: (x: number, y: number) => {
      // 'tap': toggle; 'hold': the tap is the element's own action, which takes a held-up tip down
      if (wasOpen) hideTooltip(tooltip.peek()?.owner);
      else if (m === 'tap') showAt(x, y);
    },
  });
}

/**
 * Hide the tooltip (only if it belongs to `owner`, when given). A LOCKED tip asked by its owner (the pointer left
 * the anchor) stays while the mouse is inside it or its children (ADR 0034); without an owner it always goes.
 */
export function hideTooltip(owner?: unknown): void {
  const t = tooltip.peek();
  if (!t) return;
  if (owner === undefined) {
    cancelClose();
    closeTipsFrom(0);
    return;
  }
  if (t.owner !== owner) return;
  if (t.locked && !t.touch && (t.el as Element | undefined)?.isConnected) {
    checkStack();
    return;
  }
  cancelClose();
  closeTipsFrom(0);
}

export interface TipHandlerOptions {
  /** See `touchTip` (default 'tap'). */
  mode?: 'tap' | 'hold' | 'auto';
  /** Only show when this says so (e.g. not while an item is carried). */
  enabled?: () => boolean;
}

/**
 * Pointer props for an element with an imperative tip: hover for the mouse (exactly as before), tap / long press
 * for a finger. `show(el, touch)` must pass `touch` on to `showTooltip(…, { touch })`.
 * `<span {...tipHandlers((el, touch) => showTooltip(el, text, title, el, { touch }))} />`
 */
export function tipHandlers(show: (el: HTMLElement, touch?: { x: number; y: number }) => void, opts: TipHandlerOptions = {}) {
  const ok = (): boolean => opts.enabled?.() ?? true;
  return {
    onPointerEnter: (e: PointerEvent) => {
      if (!isTouch(e) && ok()) show(e.currentTarget as HTMLElement);
    },
    onPointerLeave: (e: PointerEvent) => {
      if (!isTouch(e)) hideTooltip(e.currentTarget);
    },
    onPointerDown: (e: PointerEvent) => {
      const el = e.currentTarget as HTMLElement;
      if (ok()) touchTip(e, el, (at) => show(el, at), opts.mode ?? 'tap');
    },
  };
}

export interface TooltipProps {
  content: ComponentChildren;
  title?: ComponentChildren;
  /** Item rarity: tints the frame. */
  rarity?: Rarity;
  /** Disable without unmounting. */
  off?: boolean;
  class?: string;
  style?: CSSProperties;
  children: ComponentChildren;
}

/** Shows `content` while the pointer is over (or focus is inside) the children. */
export function Tooltip({ content, title, rarity, off = false, class: cls, style, children }: TooltipProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const gesture = useRef<(() => void) | null>(null);
  const show = (): void => {
    if (!off && ref.current) showTooltip(ref.current, content, title, ref.current, rarity ? { rarity } : {});
  };
  const hide = (): void => hideTooltip(ref.current);
  useLayoutEffect(
    () => () => {
      gesture.current?.();
      hideTooltip(ref.current);
    },
    [],
  );
  return (
    <span
      ref={ref}
      class={`ds-tooltip-anchor ${cls ?? ''}`}
      style={style}
      onPointerEnter={(e) => !isTouch(e) && show()}
      onPointerLeave={(e) => !isTouch(e) && hide()}
      onPointerDown={(e) => {
        const el = ref.current;
        if (!off && el) gesture.current = touchTip(e, el, (at) => showTooltip(el, content, title, el, { ...(rarity ? { rarity } : {}), touch: at }), 'auto');
      }}
      // a tap focuses the button it lands on: that is not a request for the tip
      onFocusIn={() => !focusFromTouch() && show()}
      onFocusOut={() => {
        if (focusFromTouch()) gesture.current?.();
        if (!touchTipOf(ref.current)) hide();
      }}
    >
      {children}
    </span>
  );
}

/**
 * A press anywhere outside a touch tip's element (and outside every open tip box) takes the tips down; a press
 * inside a box closes the levels above that box (a term pressed there then opens its own level).
 */
function useTouchDismiss(): void {
  useEffect(() => {
    const onDown = (e: PointerEvent): void => {
      const t = tooltip.peek();
      if (!t) return;
      const target = e.target instanceof Node ? e.target : null;
      const level = target instanceof Element ? tipLevelOf(target) : -1;
      if (level >= 0) {
        // inside an open box: the levels above it close (a term there opens its own on the click)
        if (!(target instanceof Element && target.closest('.ds-term'))) closeTipsFrom(level + 1);
        return;
      }
      if (!t.touch && !t.locked) return;
      if (target && t.el?.contains(target)) {
        closeTipsFrom(1);
        return;
      }
      // an anchor that lets presses through (pointer-events: none, a disabled map room on a phone) still owns its box
      const r = t.el?.getBoundingClientRect();
      if (r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return;
      // a touch tip, or a locked mouse tip: a press elsewhere closes the whole stack
      closeTipsFrom(0);
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, []);
}

/** Mouse moves keep or close locked levels; the lock key locks the deepest open level that can be locked. */
function useStackInput(): void {
  useEffect(() => {
    const onMove = (e: PointerEvent): void => {
      if (isTouch(e)) return;
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      mouse.known = true;
      if (tooltip.peek() && (tooltip.peek()?.locked || nestedTips.peek().length)) checkStack();
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.repeat || !tooltip.peek() || !isAction(e, 'lockTip')) return;
      for (let level = openTipLevels() - 1; level >= 0; level--) {
        if (tipLocked(level)) continue;
        if (document.querySelector(`.ds-tooltip-layer [data-tip-level="${level}"] .ds-term`)) lockTipLevel(level);
        break;
      }
    };
    // boundary events (out / leave / over / enter) come BEFORE the move: note the position from the first of them,
    // so an anchor's leave already sees where the pointer went
    const onBoundary = (e: PointerEvent): void => {
      if (isTouch(e)) return;
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      mouse.known = true;
    };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerout', onBoundary, true);
    window.addEventListener('pointerover', onBoundary, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerout', onBoundary, true);
      window.removeEventListener('pointerover', onBoundary, true);
      window.removeEventListener('keydown', onKey);
      cancelClose();
    };
  }, []);
}

interface TipBoxProps {
  level: number;
  anchor: { x: number; y: number; w: number; h: number };
  title?: ComponentChildren;
  content: ComponentChildren;
  rarity?: Rarity | undefined;
  touch?: { x: number; y: number } | undefined;
  locked: boolean;
  /** Identity of what is shown: a new one restarts the lock fill. */
  ident: unknown;
  lockMode?: 'delay' | 'key' | undefined;
}

/** One tooltip box of the stack, placed against its anchor, with the lock fill when it holds terms. */
function TipBox({ level, anchor, title, content, rarity, touch, locked, ident, lockMode = 'delay' }: TipBoxProps) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [terms, setTerms] = useState(false);

  useLayoutEffect(() => {
    if (!box.current) return;
    setTerms(!!box.current.querySelector('.ds-term'));
  }, [content, title]);
  // placed after the box knows whether it has terms (the lock fill and the key hint change its height)
  useLayoutEffect(() => {
    if (!box.current) return;
    // measure in view pixels: offsetWidth / offsetHeight ignore the stage transform
    const w = box.current.offsetWidth;
    const h = box.current.offsetHeight;
    const p = placeTip(anchor, { w, h }, { w: VIEW_W, h: VIEW_H }, touch ?? null);
    setPos((old) => (old && old.left === p.left && old.top === p.top ? old : { left: p.left, top: p.top }));
  }, [anchor.x, anchor.y, anchor.w, anchor.h, content, title, touch, terms, locked]);

  // a box with terms locks by itself after LOCK_MS (a finger's box is locked from the start)
  useEffect(() => {
    if (!terms || locked) return;
    if (touch) {
      lockTipLevel(level);
      return;
    }
    if (lockMode === 'key') return;
    const timer = setTimeout(() => lockTipLevel(level), LOCK_MS);
    return () => clearTimeout(timer);
  }, [terms, locked, ident, level, touch, lockMode]);
  const keyHint = terms && !locked && !touch && lockMode === 'key' ? hintText('lockTip', false) : '';

  return (
    <div
      ref={box}
      class={`ds-tooltip ${rarity ? `ds-tooltip--${rarity}` : ''} ${terms ? 'ds-tooltip--terms' : ''}`}
      role="tooltip"
      data-testid={level === 0 ? 'tooltip' : `tooltip-${level}`}
      data-tip-level={level}
      data-locked={locked && terms ? 'true' : undefined}
      data-touch={touch ? 'true' : undefined}
      style={{ left: `${pos?.left ?? 0}px`, top: `${pos?.top ?? 0}px`, visibility: pos ? 'visible' : 'hidden', zIndex: level }}
    >
      {title !== undefined && <div class="ds-tooltip__title">{title}</div>}
      {content}
      {keyHint && <div class="ds-tooltip__lockhint">{keyHint}: lock</div>}
      {terms && !touch && (locked || lockMode !== 'key') && <div key={String(locked)} class={`ds-tooltip__lock ${locked ? 'ds-tooltip__lock--on' : ''}`} style={locked ? undefined : { animationDuration: `${LOCK_MS}ms` }} aria-hidden="true" />}
    </div>
  );
}

/** Mount once, above everything else in the UI root. */
export function TooltipLayer() {
  const state = tooltip.value;
  const nested = nestedTips.value;
  useTouchDismiss();
  useStackInput();

  if (!state) return <div class="ds-tooltip-layer" />;
  return (
    <div class="ds-tooltip-layer">
      <TipBox level={0} anchor={state} title={state.title} content={state.content} rarity={state.rarity} touch={state.touch} locked={!!state.locked} ident={state.owner} lockMode={state.lock} />
      {nested.map((n, i) => (
        <TipBox key={`${i}-${n.key}`} level={i + 1} anchor={n} title={n.title} content={n.content} touch={n.touch} locked={n.locked} ident={n.el} />
      ))}
    </div>
  );
}
