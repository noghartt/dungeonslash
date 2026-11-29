/**
 * The live binding table (from the settings) and how a key event is asked for an action (ADR 0033).
 *
 * Every keyboard handler of the game asks `isAction(event, 'rotate')` instead of comparing `event.key`. A gamepad
 * press reaches the same handlers as a synthetic `keydown` that carries its actions (`actionEvent`): `isAction`
 * answers from that list, so a pad button works wherever the key does, with the same capture / bubble order, the
 * same modal and typing guards, and whatever the keyboard binding is.
 */
import { computed } from '@preact/signals';
import { settings, updateSettings } from '../settings';
import { keyName, overridesOf, resolveBindings } from './actions';
import type { ActionId, InputDevice, ResolvedBindings } from './actions';

/** The resolved bindings of the current settings. */
export const bindings = computed<ResolvedBindings>(() => resolveBindings(settings.value.controls));

/** Store a whole binding table (only the differences from the defaults are kept). */
export function saveBindings(r: ResolvedBindings): void {
  const controls = overridesOf(r);
  updateSettings(controls ? { controls } : { controls: undefined as never });
}

/** All actions back on their defaults. */
export function resetBindings(): void {
  updateSettings({ controls: undefined as never });
}

/** A key event made by the gamepad layer carries the actions of the pressed button. */
export interface ActionKeyEvent extends KeyboardEvent {
  dsActions?: readonly ActionId[];
  dsDevice?: InputDevice;
}

/** The actions an event stands for: a pad event's list, else every action bound to its key. */
export function actionsOf(event: KeyboardEvent): readonly ActionId[] {
  const own = (event as ActionKeyEvent).dsActions;
  if (own) return own;
  const k = keyName(event.key);
  const table = bindings.peek().keyboard;
  const out: ActionId[] = [];
  for (const id of Object.keys(table) as ActionId[]) if (table[id].includes(k)) out.push(id);
  return out;
}

/** Does this key event mean `action`? (Pad events: by their action list; keys: by the current bindings.) */
export function isAction(event: KeyboardEvent, action: ActionId): boolean {
  const own = (event as ActionKeyEvent).dsActions;
  if (own) return own.includes(action);
  if (!event.key) return false;
  return bindings.peek().keyboard[action].includes(keyName(event.key));
}

/** Made by a gamepad (not a key)? */
export function fromPad(event: Event): boolean {
  return (event as ActionKeyEvent).dsDevice === 'gamepad';
}

/** The belt slot (0..5) an event asks for, or null. */
export function beltSlotOf(event: KeyboardEvent): number | null {
  for (let i = 0; i < 6; i++) if (isAction(event, `belt${i + 1}` as ActionId)) return i;
  return null;
}

/**
 * A synthetic `keydown` standing for `actions` (no `key`: code that still compares keys never mistakes it for one),
 * dispatched on the focused element so it travels like a key press.
 */
export function dispatchActions(actions: readonly ActionId[], doc: Document = document, type: 'keydown' | 'keyup' = 'keydown'): ActionKeyEvent {
  const event = new KeyboardEvent(type, { key: '', bubbles: true, cancelable: true, composed: true }) as ActionKeyEvent;
  Object.defineProperty(event, 'dsActions', { value: actions });
  Object.defineProperty(event, 'dsDevice', { value: 'gamepad' });
  const target = (doc.activeElement as HTMLElement | null) ?? doc.body;
  (target ?? doc.documentElement).dispatchEvent(event);
  return event;
}
