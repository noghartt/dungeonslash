/**
 * The input-action layer (ADR 0033): actions with default keys and pad buttons, rebinding, the gamepad, spatial
 * focus navigation and the input modality. `installInput()` runs once at boot.
 *
 * How a press travels:
 * * a **key**: the browser's own `keydown`; every handler asks `isAction(event, id)`;
 * * a **pad button**: the poller finds the button's actions; the four directions move the focus, confirm clicks it,
 *   the tab actions step the nearest tab row; everything else is sent as a synthetic `keydown` carrying the
 *   actions (`dispatchActions`), so the same handlers answer it with the same guards;
 * * keys bound to the pad-only actions (directions, confirm, tabs, inspect) work the same way through a window
 *   listener here.
 */
import { effect } from '@preact/signals';
import { hideTooltip, tooltip } from '../../ui/base/tooltip';
import { actionsFor } from './actions';
import type { ActionId, PadInput } from './actions';
import { actionsOf, bindings, dispatchActions } from './bindings';
import { clearPadHover, confirmFocus, ensureFocus, focusedInLayer, hoverFor, moveFocus, stepTabs } from './focus-nav';
import { startPadPolling } from './gamepad';
import type { PadPress } from './gamepad';
import { installModality, modality, setModality } from './modality';
import { DIRECTION_OF_ACTION } from './spatial';
import { signal } from '@preact/signals';

export * from './actions';
export { actionsOf, beltSlotOf, bindings, dispatchActions, fromPad, isAction, resetBindings, saveBindings } from './bindings';
export type { ActionKeyEvent } from './bindings';
export { candidates, clearPadHover, confirmFocus, ensureFocus, focusedInLayer, hoverFor, moveFocus, navigable, padFocus, spatialMove, registerPadHandler, stepTabs, topLayer } from './focus-nav';
export type { PadHandler } from './focus-nav';
export { modality, setModality } from './modality';
export type { Modality } from './modality';
export { nearestInDirection, navScore, firstCandidate } from './spatial';
export type { Direction, Rect } from './spatial';

/** Number of connected pads (the Controls page says whether one is seen). */
export const padCount = signal(0);

type PadCapture = (input: PadInput) => void;
let capture: PadCapture | null = null;

/** The next pad press goes to `fn` instead of the game (the Controls page's "press a button"). Returns a cancel. */
export function capturePad(fn: PadCapture): () => void {
  capture = fn;
  return () => {
    if (capture === fn) capture = null;
  };
}

const NAV = Object.keys(DIRECTION_OF_ACTION) as (keyof typeof DIRECTION_OF_ACTION)[];
const DIRECT: readonly ActionId[] = ['navUp', 'navDown', 'navLeft', 'navRight', 'confirm', 'tabNext', 'tabPrev'];

/** Run the pad-only actions of a press; returns the rest (to be sent as a synthetic key). */
function runDirect(actions: readonly ActionId[], repeat: boolean): ActionId[] {
  const nav = NAV.find((a) => actions.includes(a));
  if (nav) moveFocus(DIRECTION_OF_ACTION[nav]);
  if (repeat) return [];
  if (actions.includes('confirm')) confirmFocus();
  if (actions.includes('tabNext')) stepTabs(1);
  else if (actions.includes('tabPrev')) stepTabs(-1);
  return actions.filter((a) => !DIRECT.includes(a));
}

/** A pad press: what the game does with it. Exposed for tests and the debug hook. */
export function handlePadPress(press: PadPress): void {
  if (press.release) {
    // hold actions (compare) end when their button is let go: a synthetic keyup carrying the actions
    if (capture) return;
    const held = actionsFor(bindings.peek(), 'gamepad', press.input).filter((a) => !DIRECT.includes(a));
    if (held.length) dispatchActions(held, document, 'keyup');
    return;
  }
  if (capture) {
    if (!press.repeat) capture(press.input);
    return;
  }
  const actions = actionsFor(bindings.peek(), 'gamepad', press.input);
  if (!actions.length) return;
  const first = modality.peek() !== 'pad';
  setModality('pad');
  // the first pad press after mouse play shows where the focus is before it moves it
  if (first && !focusedInLayer() && actions.some((a) => NAV.includes(a as (typeof NAV)[number]))) {
    ensureFocus();
    return;
  }
  const rest = runDirect(actions, press.repeat);
  if (rest.length) dispatchActions(rest);
}

/** Toggle the focused element's tooltip (the inspect action). */
function inspect(): void {
  const el = focusedInLayer();
  if (!el) return;
  if (tooltip.peek()) {
    clearPadHover();
    hideTooltip();
  } else hoverFor(el);
}

const typing = (t: EventTarget | null): boolean => {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable) && (el as HTMLInputElement).type !== 'range';
};

let installed = false;

export function installInput(win: Window = window): void {
  if (installed) return;
  installed = true;
  installModality(win);
  // the pad's hover ends when the mouse takes over
  let last = modality.peek();
  effect(() => {
    const m = modality.value;
    if (last === 'pad' && m !== 'pad') clearPadHover();
    last = m;
  });
  startPadPolling({ win, onPress: (press) => handlePadPress(press), onPads: (n) => (padCount.value = n) });
  // keys bound to the pad-only actions, and inspect (pad or key) once nothing else took the press
  win.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    const pad = !!(event as { dsActions?: unknown }).dsActions;
    // a text field types its keys (actionsOf already keeps only Escape there); nothing here acts on it
    if (!pad && typing(event.target)) return;
    const actions = actionsOf(event);
    if (!actions.length) return;
    if (actions.includes('inspect')) {
      inspect();
      return;
    }
    if (pad) return;
    const direct = actions.filter((a) => DIRECT.includes(a));
    if (!direct.length) return;
    event.preventDefault();
    runDirect(direct, event.repeat);
  });
}
