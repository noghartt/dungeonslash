/**
 * Tooltip for one DOM element of the battle HUD. The base `<Tooltip>` wraps its children in an inline span and
 * anchors the box to that span, which is nowhere near a child that is absolutely positioned (plates over heads,
 * parts of the body diagram). `<Tip>` puts the handlers on the element itself, keeps the text current while the
 * pointer rests on it (HP changes under the cursor) and takes the tooltip down when the element goes away.
 * Touch: a tap shows it on an element that does nothing on tap, a long press on a live button (belt, scrolls).
 */
import { cloneElement } from 'preact';
import type { ComponentChildren, VNode } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { focusFromTouch, hideTooltip, isTouch, showTooltip, tooltip, touchTip, touchTipOf } from '../base';

export interface TipProps {
  title?: ComponentChildren;
  content: ComponentChildren;
  /** exactly one DOM element (div, span, button…), not a component */
  children: VNode;
}

export function Tip({ title, content, children }: TipProps) {
  const ref = useRef<Element | null>(null);
  const gesture = useRef<(() => void) | null>(null);
  const show = (): void => {
    if (ref.current) showTooltip(ref.current, content, title, ref.current);
  };
  const hide = (): void => hideTooltip(ref.current);
  // while it is showing, follow the fight
  useLayoutEffect(() => {
    const el = ref.current;
    const t = tooltip.peek();
    if (el && t?.owner === el) showTooltip(el, content, title, el, t.touch ? { touch: t.touch } : {});
  });
  useLayoutEffect(() => {
    const el = ref.current;
    return () => {
      gesture.current?.();
      hideTooltip(el);
    };
  }, []);
  const own = (children.props as { onPointerDown?: (e: PointerEvent) => void }).onPointerDown;
  return cloneElement(children, {
    ref,
    onPointerEnter: (e: PointerEvent) => !isTouch(e) && show(),
    onPointerLeave: (e: PointerEvent) => !isTouch(e) && hide(),
    'data-tip-anchor': '',
    onPointerDown: (e: PointerEvent) => {
      own?.(e);
      const el = ref.current;
      if (el) gesture.current = touchTip(e, el, (at) => showTooltip(el, content, title, el, { touch: at }), 'auto');
    },
    onFocusIn: () => !focusFromTouch() && show(),
    onFocusOut: () => {
      if (focusFromTouch()) gesture.current?.();
      if (!touchTipOf(ref.current)) hide();
    },
  });
}
