/**
 * Tooltips. One floating box for the whole UI, drawn by `<TooltipLayer />` (mounted once by the app root) in the
 * 640×360 space and kept inside it. Show one by wrapping anything in `<Tooltip>`, or imperatively with
 * `showTooltip` / `hideTooltip` (inventory cells, tree nodes, canvas hit areas).
 */
import { signal } from '@preact/signals';
import type { CSSProperties, ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { clamp } from '../../core/math';
import { VIEW_H, VIEW_W } from '../../data/ids';
import type { Rarity } from '../../data/ids';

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
}

export interface TooltipOptions {
  rarity?: Rarity;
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

export function showTooltip(anchor: Element, content: ComponentChildren, title?: ComponentChildren, owner: unknown = anchor, options: TooltipOptions = {}): void {
  tooltip.value = { ...viewRect(anchor), content, title, owner, ...(options.rarity ? { rarity: options.rarity } : {}) };
}

/** Hide the tooltip (only if it belongs to `owner`, when given). */
export function hideTooltip(owner?: unknown): void {
  if (owner === undefined || tooltip.peek()?.owner === owner) tooltip.value = null;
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
  const show = (): void => {
    if (!off && ref.current) showTooltip(ref.current, content, title, ref.current, rarity ? { rarity } : {});
  };
  const hide = (): void => hideTooltip(ref.current);
  useLayoutEffect(() => () => hideTooltip(ref.current), []);
  return (
    <span ref={ref} class={`ds-tooltip-anchor ${cls ?? ''}`} style={style} onPointerEnter={show} onPointerLeave={hide} onFocusIn={show} onFocusOut={hide}>
      {children}
    </span>
  );
}

/** Mount once, above everything else in the UI root. */
export function TooltipLayer() {
  const state = tooltip.value;
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!state || !box.current) {
      setPos(null);
      return;
    }
    // measure in view pixels: offsetWidth / offsetHeight ignore the stage transform
    const w = box.current.offsetWidth;
    const h = box.current.offsetHeight;
    const gap = 3;
    let top = state.y + state.h + gap;
    if (top + h > VIEW_H - 2) top = state.y - h - gap;
    const left = clamp(Math.round(state.x), 2, Math.max(2, VIEW_W - w - 2));
    setPos({ left, top: clamp(Math.round(top), 2, Math.max(2, VIEW_H - h - 2)) });
  }, [state]);

  if (!state) return <div class="ds-tooltip-layer" />;
  return (
    <div class="ds-tooltip-layer">
      <div
        ref={box}
        class={`ds-tooltip ${state.rarity ? `ds-tooltip--${state.rarity}` : ''}`}
        role="tooltip"
        data-testid="tooltip"
        style={{ left: `${pos?.left ?? 0}px`, top: `${pos?.top ?? 0}px`, visibility: pos ? 'visible' : 'hidden' }}
      >
        {state.title !== undefined && <div class="ds-tooltip__title">{state.title}</div>}
        {state.content}
      </div>
    </div>
  );
}
