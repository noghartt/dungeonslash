/**
 * Tooltips. One floating box for the whole UI, drawn by `<TooltipLayer />` (mounted once by the app root) in the
 * 640×360 space and kept inside it. Show one by wrapping anything in `<Tooltip>`, or imperatively with
 * `showTooltip` / `hideTooltip` (inventory cells, tree nodes, canvas hit areas).
 *
 * Touch (no hover): `touchTip` from an anchor's `onPointerDown`. A tap shows the tip of an element that does
 * nothing on tap (and a second tap on it, or a press anywhere else, takes it down); an element whose tap acts
 * (a button) shows its tip on a long press instead, and the press does not act. A touch tip is placed away from
 * the finger (`placeTip`).
 */
import { signal } from '@preact/signals';
import type { CSSProperties, ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { VIEW_H, VIEW_W } from '../../data/ids';
import type { Rarity } from '../../data/ids';
import { placeTip } from './tip-place';
import { claimTip, focusFromTouch, isTouch, pressGesture } from './touch';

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
}

export interface TooltipOptions {
  rarity?: Rarity;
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
  tooltip.value = { ...viewRect(anchor), content, title, owner, el, ...(options.rarity ? { rarity: options.rarity } : {}), ...(options.touch ? { touch: options.touch } : {}) };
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

/** Hide the tooltip (only if it belongs to `owner`, when given). */
export function hideTooltip(owner?: unknown): void {
  if (owner === undefined || tooltip.peek()?.owner === owner) tooltip.value = null;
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

/** A press anywhere outside a touch tip's element takes the tip down. */
function useTouchDismiss(): void {
  useEffect(() => {
    const onDown = (e: PointerEvent): void => {
      const t = tooltip.peek();
      if (!t?.touch) return;
      const target = e.target instanceof Node ? e.target : null;
      if (target && t.el?.contains(target)) return;
      // an anchor that lets presses through (pointer-events: none, a disabled map room on a phone) still owns its box
      const r = t.el?.getBoundingClientRect();
      if (r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return;
      tooltip.value = null;
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, []);
}

/** Mount once, above everything else in the UI root. */
export function TooltipLayer() {
  const state = tooltip.value;
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useTouchDismiss();

  useLayoutEffect(() => {
    if (!state || !box.current) {
      setPos(null);
      return;
    }
    // measure in view pixels: offsetWidth / offsetHeight ignore the stage transform
    const w = box.current.offsetWidth;
    const h = box.current.offsetHeight;
    const p = placeTip(state, { w, h }, { w: VIEW_W, h: VIEW_H }, state.touch ?? null);
    setPos({ left: p.left, top: p.top });
  }, [state]);

  if (!state) return <div class="ds-tooltip-layer" />;
  return (
    <div class="ds-tooltip-layer">
      <div
        ref={box}
        class={`ds-tooltip ${state.rarity ? `ds-tooltip--${state.rarity}` : ''}`}
        role="tooltip"
        data-testid="tooltip"
        data-touch={state.touch ? 'true' : undefined}
        style={{ left: `${pos?.left ?? 0}px`, top: `${pos?.top ?? 0}px`, visibility: pos ? 'visible' : 'hidden' }}
      >
        {state.title !== undefined && <div class="ds-tooltip__title">{state.title}</div>}
        {state.content}
      </div>
    </div>
  );
}
