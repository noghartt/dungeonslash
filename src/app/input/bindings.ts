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
import { route } from '../router';
import { actionLive, keyName, overridesOf, resolveBindings } from './actions';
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

/** A key press that is part of an IME composition (or the Escape that cancels one): never an action. */
export function composing(event: KeyboardEvent): boolean {
  return event.isComposing === true || event.keyCode === 229;
}

/** Is the event's target a place where keys are text (a field, a select, contenteditable)? */
export function editableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName !== 'INPUT') return false;
  const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
  return !['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file', 'image'].includes(type);
}

/**
 * Does a real key mean `action`, as bound? Never while composing; in a text field only the native Escape counts,
 * as `back` (rebound shortcuts are typing there); only where the action listens (`actionLive`).
 */
function keyMeans(event: KeyboardEvent, action: ActionId): boolean {
  if (!event.key || composing(event)) return false;
  if (editableTarget(event.target)) return event.key === 'Escape' && action === 'back';
  return bindings.peek().keyboard[action].includes(keyName(event.key));
}

const live = (action: ActionId): boolean => actionLive(action, route.peek().screen);

/** The actions an event stands for (and that listen on this screen): a pad event's list, else the key's actions. */
export function actionsOf(event: KeyboardEvent): readonly ActionId[] {
  const own = (event as ActionKeyEvent).dsActions;
  if (own) return own.filter(live);
  const table = bindings.peek().keyboard;
  return (Object.keys(table) as ActionId[]).filter((id) => live(id) && keyMeans(event, id));
}

/** Does this key event mean `action`? (Pad events: by their action list; keys: by the current bindings.) */
export function isAction(event: KeyboardEvent, action: ActionId): boolean {
  if (!live(action)) return false;
  const own = (event as ActionKeyEvent).dsActions;
  if (own) return own.includes(action);
  return keyMeans(event, action);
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
