/**
 * Tooltip for one DOM element of the battle HUD. The base `<Tooltip>` wraps its children in an inline span and
 * anchors the box to that span, which is nowhere near a child that is absolutely positioned (plates over heads,
 * parts of the body diagram). `<Tip>` puts the handlers on the element itself, keeps the text current while the
 * pointer rests on it (HP changes under the cursor) and takes the tooltip down when the element goes away.
 */
import { cloneElement } from 'preact';
import type { ComponentChildren, VNode } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { hideTooltip, showTooltip, tooltip } from '../base';

export interface TipProps {
  title?: ComponentChildren;
  content: ComponentChildren;
  /** exactly one DOM element (div, span, button…), not a component */
  children: VNode;
}

export function Tip({ title, content, children }: TipProps) {
  const ref = useRef<Element | null>(null);
  const show = (): void => {
    if (ref.current) showTooltip(ref.current, content, title, ref.current);
  };
  const hide = (): void => hideTooltip(ref.current);
  // while it is showing, follow the fight
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && tooltip.peek()?.owner === el) showTooltip(el, content, title, el);
  });
  useLayoutEffect(() => {
    const el = ref.current;
    return () => hideTooltip(el);
  }, []);
  return cloneElement(children, { ref, onPointerEnter: show, onPointerLeave: hide, onFocusIn: show, onFocusOut: hide });
}
