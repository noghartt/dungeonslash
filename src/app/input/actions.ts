/**
 * The input actions of the game (ADR 0033): named things a player does, each with default keyboard keys and
 * default gamepad buttons, and the pure rules for resolving, rebinding and checking bindings. DOM-free.
 *
 * Keyboard bindings are normalised `KeyboardEvent.key` values (`keyName`): a single character in lower case
 * (`'r'`, `'1'`, `'+'`), `'Space'` for the space bar, otherwise the key's own name (`'Escape'`, `'Enter'`,
 * `'Delete'`, `'Shift'`, `'ArrowUp'`). Matching on `key` (not `code`) is what the game always did.
 *
 * Gamepad bindings are buttons of the W3C "standard" mapping (`PAD_BUTTONS`) plus the two sticks' directions.
 *
 * Contexts say where an action listens; two actions may share a binding only when their contexts never meet
 * (`global` meets every context). `conflicts` and `rebind` use them.
 */
import type { ControlBindings } from '../../sim/types';

export type InputDevice = 'keyboard' | 'gamepad';

/**
 * Where an action listens. `global` meets every other context. Screen contexts (`title`, `village`, `dungeon`,
 * `battle`, `tree`, `settings`, `sheet`) are where the player is (`screenContexts`); `inventory` and `inspect`
 * travel with the item grids and the focus and are live on every screen.
 */
export type InputContext = 'global' | 'title' | 'village' | 'dungeon' | 'battle' | 'tree' | 'settings' | 'sheet' | 'inventory' | 'inspect';

/** Contexts that are not tied to a screen: live everywhere (their handlers exist only where they make sense). */
const EVERYWHERE: readonly InputContext[] = ['global', 'inventory', 'inspect'];

/**
 * The screen contexts of a screen. Side screens with their own UI (character, stash, shop) are `sheet`; the tree is
 * only `tree` and the settings only `settings`, so a binding shared with a village or dungeon shortcut never fires
 * there.
 */
export function screenContexts(screen: string): readonly InputContext[] {
  switch (screen) {
    case 'title':
      return ['title'];
    case 'village':
    case 'dungeon_select':
      return ['village'];
    case 'level_map':
    case 'room':
    case 'aftermath':
    case 'death':
    case 'extraction':
      return ['dungeon'];
    case 'battle':
      return ['battle'];
    case 'tree':
      return ['tree'];
    case 'settings':
      return ['settings'];
    default:
      return ['sheet'];
  }
}

/** Does `action` listen on `screen`? (The same contexts the conflict check uses.) */
export function actionLive(action: string, screen: string): boolean {
  const ctx = BY_ID.get(action)?.contexts ?? [];
  if (ctx.some((c) => EVERYWHERE.includes(c))) return true;
  const here = screenContexts(screen);
  return ctx.some((c) => here.includes(c));
}

/** Standard-mapping buttons by index (W3C Gamepad "standard" layout), then the stick directions. */
export const PAD_BUTTONS = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'select', 'start', 'ls', 'rs', 'up', 'down', 'left', 'right', 'home'] as const;
export const PAD_AXES = ['lsLeft', 'lsRight', 'lsUp', 'lsDown', 'rsLeft', 'rsRight', 'rsUp', 'rsDown'] as const;
export type PadButton = (typeof PAD_BUTTONS)[number];
export type PadAxis = (typeof PAD_AXES)[number];
export type PadInput = PadButton | PadAxis;
export const PAD_INPUTS: readonly PadInput[] = [...PAD_BUTTONS, ...PAD_AXES];

export type ActionGroup = 'general' | 'navigation' | 'village' | 'battle' | 'inventory' | 'tree';

export interface ActionDef {
  id: string;
  label: string;
  group: ActionGroup;
  contexts: readonly InputContext[];
  keys: readonly string[];
  pad: readonly PadInput[];
}

const def = <I extends string>(id: I, label: string, group: ActionGroup, contexts: readonly InputContext[], keys: readonly string[], pad: readonly PadInput[]): ActionDef & { id: I } => ({ id, label, group, contexts, keys, pad });

/**
 * Every action, in the order the Controls page lists them. Keyboard defaults are exactly the keys the game used
 * before actions existed; actions a pad needs and the keyboard never had (confirm, the four directions, tabs, menu,
 * speed, flee, inspect, item menu) have no default key and can be given one.
 */
export const ACTION_DEFS = [
  def('confirm', 'Confirm / press', 'general', ['global'], [], ['a']),
  def('back', 'Back / close', 'general', ['global'], ['Escape'], ['b']),
  def('menu', 'Settings menu', 'general', ['title', 'village', 'dungeon', 'settings'], [], ['start']),
  def('sheet', 'Equipment sheet', 'general', ['global'], ['i'], ['select']),
  def('tabPrev', 'Previous tab', 'general', ['global'], [], ['lb']),
  def('tabNext', 'Next tab', 'general', ['global'], [], ['rb']),
  def('inspect', 'Inspect (tooltip)', 'general', ['inspect'], [], ['x']),
  def('navUp', 'Move up', 'navigation', ['global'], [], ['up', 'lsUp']),
  def('navDown', 'Move down', 'navigation', ['global'], [], ['down', 'lsDown']),
  def('navLeft', 'Move left', 'navigation', ['global'], [], ['left', 'lsLeft']),
  def('navRight', 'Move right', 'navigation', ['global'], [], ['right', 'lsRight']),
  def('character', 'Character sheet', 'village', ['village'], ['c'], []),
  def('tree', 'Passive tree', 'village', ['village'], ['t'], []),
  def('equipment', 'Equipment (dungeon)', 'village', ['dungeon', 'battle'], ['e'], []),
  def('pause', 'Pause / resume', 'battle', ['battle'], ['Space'], ['start']),
  def('skip', 'Skip the action', 'battle', ['battle'], ['Enter'], []),
  def('speedDown', 'Slower', 'battle', ['battle'], [], ['lt']),
  def('speedUp', 'Faster', 'battle', ['battle'], [], ['rt']),
  def('flee', 'Flee', 'battle', ['battle'], [], ['y']),
  def('belt1', 'Belt slot 1', 'battle', ['battle'], ['1'], []),
  def('belt2', 'Belt slot 2', 'battle', ['battle'], ['2'], []),
  def('belt3', 'Belt slot 3', 'battle', ['battle'], ['3'], []),
  def('belt4', 'Belt slot 4', 'battle', ['battle'], ['4'], []),
  def('belt5', 'Belt slot 5', 'battle', ['battle'], ['5'], []),
  def('belt6', 'Belt slot 6', 'battle', ['battle'], ['6'], []),
  def('rotate', 'Rotate item', 'inventory', ['inventory'], ['r'], ['x']),
  def('equipItem', 'Equip / unequip item', 'inventory', ['inventory'], ['e'], []),
  def('quickMove', 'Quick-move item', 'inventory', ['inventory'], ['q'], []),
  def('openContainer', 'Open container', 'inventory', ['inventory'], ['Space'], []),
  def('discard', 'Discard item', 'inventory', ['inventory'], ['Delete', 'Backspace'], []),
  def('compare', 'Compare (hold)', 'inventory', ['inventory'], ['Shift'], []),
  def('itemMenu', 'Item menu', 'inventory', ['inventory'], [], ['y']),
  def('zoomIn', 'Zoom in', 'tree', ['tree'], ['+', '='], ['rt']),
  def('zoomOut', 'Zoom out', 'tree', ['tree'], ['-'], ['lt']),
  // --- post-MVP glossary terms (ADR 0034): lock the open tooltip so the pointer can move into it. Shift is shared
  // with Compare (inventory): over an item Compare takes it first (the inventory layer marks the press handled) ---
  def('lockTip', 'Lock tooltip', 'general', ['inspect'], ['Shift'], []),
] as const satisfies readonly ActionDef[];

export type ActionId = (typeof ACTION_DEFS)[number]['id'];
export const ACTION_IDS: readonly ActionId[] = ACTION_DEFS.map((d) => d.id);
const BY_ID = new Map<string, ActionDef>(ACTION_DEFS.map((d) => [d.id, d]));

export const GROUP_LABELS: Record<ActionGroup, string> = {
  general: 'General',
  navigation: 'Navigation (pad / keys)',
  village: 'Screens',
  battle: 'Battle',
  inventory: 'Items',
  tree: 'Passive tree',
};

/** Bindings per device slot: at most this many keys / buttons per action. */
export const MAX_BINDINGS = 2;

export function actionDef(id: string): ActionDef | undefined {
  return BY_ID.get(id);
}

export function isActionId(id: unknown): id is ActionId {
  return typeof id === 'string' && BY_ID.has(id);
}

/** The full binding table of one device: every action → its keys / buttons. */
export type BindingTable = Record<ActionId, readonly string[]>;
export interface ResolvedBindings {
  keyboard: BindingTable;
  gamepad: BindingTable;
}

export function defaultBindings(): ResolvedBindings {
  const keyboard = {} as Record<ActionId, readonly string[]>;
  const gamepad = {} as Record<ActionId, readonly string[]>;
  for (const d of ACTION_DEFS) {
    keyboard[d.id] = [...d.keys];
    gamepad[d.id] = [...d.pad];
  }
  return { keyboard, gamepad };
}

/** `KeyboardEvent.key` → binding name. */
export function keyName(key: string): string {
  if (key === ' ' || key === 'Spacebar') return 'Space';
  if (key.length === 1) return key.toLowerCase();
  return key;
}

/** Is this a value a binding of this device may hold? */
export function validBinding(device: InputDevice, value: unknown): value is string {
  if (typeof value !== 'string' || value === '') return false;
  if (device === 'gamepad') return (PAD_INPUTS as readonly string[]).includes(value);
  // a key name: one character, or a named key as the browser names them (`ArrowUp`, `F5`, `Escape`: a capital, then
  // letters and digits, at most 24), never a dead / unknown key or a name inherited from Object
  if (value.length === 1) return value === value.toLowerCase() && value !== ' ';
  return value.length <= 24 && /^[A-Z][A-Za-z0-9]*$/.test(value) && value !== 'Dead' && value !== 'Unidentified' && value !== 'Process';
}

/** Sanitise stored overrides: unknown actions, foreign values and duplicates go; at most MAX_BINDINGS each. */
export function sanitizeControls(raw: unknown): ControlBindings | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const out: ControlBindings = {};
  for (const device of ['keyboard', 'gamepad'] as const) {
    const table = (raw as Record<string, unknown>)[device];
    if (typeof table !== 'object' || table === null) continue;
    const clean: Record<string, string[]> = {};
    for (const [id, list] of Object.entries(table as Record<string, unknown>)) {
      if (!isActionId(id) || !Array.isArray(list)) continue;
      const values: string[] = [];
      for (const v of list) if (validBinding(device, v) && !values.includes(v) && values.length < MAX_BINDINGS) values.push(v);
      clean[id] = values;
    }
    if (Object.keys(clean).length > 0) out[device] = clean;
  }
  return out.keyboard || out.gamepad ? out : undefined;
}

/** Defaults with the stored overrides on top. */
export function resolveBindings(controls: ControlBindings | undefined): ResolvedBindings {
  const r = defaultBindings();
  if (!controls) return r;
  for (const device of ['keyboard', 'gamepad'] as const) {
    const over = controls[device];
    if (!over) continue;
    const table = r[device] as Record<string, readonly string[]>;
    for (const [id, list] of Object.entries(over)) if (isActionId(id)) table[id] = [...list];
  }
  return r;
}

const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/** The overrides that turn the defaults into `r` (only actions that differ), or undefined when there are none. */
export function overridesOf(r: ResolvedBindings): ControlBindings | undefined {
  const d = defaultBindings();
  const out: ControlBindings = {};
  for (const device of ['keyboard', 'gamepad'] as const) {
    const diff: Record<string, string[]> = {};
    for (const id of ACTION_IDS) if (!same(r[device][id], d[device][id])) diff[id] = [...r[device][id]];
    if (Object.keys(diff).length > 0) out[device] = diff;
  }
  return out.keyboard || out.gamepad ? out : undefined;
}

/** Do two actions ever listen at the same time? */
export function contextsMeet(a: ActionId, b: ActionId): boolean {
  const ca = actionDef(a)?.contexts ?? [];
  const cb = actionDef(b)?.contexts ?? [];
  if (ca.includes('global') || cb.includes('global')) return true;
  return ca.some((c) => cb.includes(c));
}

/** Actions (other than `action`) that already use `value` on `device` and listen at the same time as `action`. */
export function conflicts(r: ResolvedBindings, device: InputDevice, action: ActionId, value: string): ActionId[] {
  return ACTION_IDS.filter((id) => id !== action && r[device][id].includes(value) && contextsMeet(id, action));
}

/** Every clash in a table (pairs, each once): the Controls page warns about them, a unit test keeps the defaults clean. */
export function allConflicts(r: ResolvedBindings): { device: InputDevice; value: string; actions: [ActionId, ActionId] }[] {
  const out: { device: InputDevice; value: string; actions: [ActionId, ActionId] }[] = [];
  for (const device of ['keyboard', 'gamepad'] as const) {
    for (let i = 0; i < ACTION_IDS.length; i++) {
      const a = ACTION_IDS[i] as ActionId;
      for (const value of r[device][a]) {
        for (let j = i + 1; j < ACTION_IDS.length; j++) {
          const b = ACTION_IDS[j] as ActionId;
          if (r[device][b].includes(value) && contextsMeet(a, b)) out.push({ device, value, actions: [a, b] });
        }
      }
    }
  }
  return out;
}

/**
 * Bindings an item action shares with a screen action (Rotate and dungeon Equipment both on R; E is Equip item and
 * Equipment by default). Not a clash: over an item the item action takes the press first (the inventory layer listens
 * in the capture phase and marks the press handled; screen handlers ignore handled presses), anywhere else the screen
 * action has it. The Controls page lists them so the priority is visible.
 */
export function sharedWithItems(r: ResolvedBindings): { device: InputDevice; value: string; item: ActionId; screen: ActionId }[] {
  const out: { device: InputDevice; value: string; item: ActionId; screen: ActionId }[] = [];
  const itemActions = ACTION_IDS.filter((id) => actionDef(id)?.contexts.includes('inventory'));
  const screenActions = ACTION_IDS.filter((id) => !(actionDef(id)?.contexts ?? []).some((c) => EVERYWHERE.includes(c)));
  for (const device of ['keyboard', 'gamepad'] as const) {
    for (const item of itemActions) {
      for (const value of r[device][item]) {
        for (const screen of screenActions) if (r[device][screen].includes(value)) out.push({ device, value, item, screen });
      }
    }
  }
  return out;
}

export interface RebindResult {
  bindings: ResolvedBindings;
  /** Actions that lost `value` to the rebound action; each got the action's old binding of that slot, if any. */
  swapped: ActionId[];
  /** Of `swapped`: those that could not take the old binding (it would clash for them) and lost the slot instead. */
  unbound: ActionId[];
}

/**
 * Put `value` into slot `slot` of `action` on `device`. A clash is resolved by a swap: every action that listens
 * at the same time and used `value` gets the binding the slot held before (or loses `value` when the slot was
 * empty). `value` null clears the slot.
 */
export function rebind(r: ResolvedBindings, device: InputDevice, action: ActionId, slot: number, value: string | null): RebindResult {
  const next: ResolvedBindings = { keyboard: { ...r.keyboard }, gamepad: { ...r.gamepad } };
  const table = next[device] as Record<ActionId, readonly string[]>;
  const own = [...table[action]];
  const index = Math.max(0, Math.min(slot, MAX_BINDINGS - 1, own.length));
  const old = own[index] ?? null;
  if (value === null) {
    if (index < own.length) own.splice(index, 1);
    table[action] = own;
    return { bindings: next, swapped: [], unbound: [] };
  }
  if (own.includes(value) && own[index] !== value) {
    // already bound in the other slot: move it here
    own.splice(own.indexOf(value), 1);
  }
  const swapped = conflicts(r, device, action, value);
  const gets: ActionId[] = [];
  for (const other of swapped) {
    const list = [...table[other]];
    const at = list.indexOf(value);
    if (old !== null && !list.includes(old)) {
      list[at] = old;
      gets.push(other);
    } else list.splice(at, 1);
    table[other] = list;
  }
  if (index < own.length) own[index] = value;
  else own.push(value);
  table[action] = own.slice(0, MAX_BINDINGS);
  // the displaced binding must be safe where it lands: checked against the resulting table, else that slot goes
  const unbound: ActionId[] = [];
  if (old !== null) {
    for (const other of gets) {
      if (conflicts(next, device, other, old).length === 0) continue;
      table[other] = table[other].filter((v) => v !== old);
      unbound.push(other);
    }
  }
  return { bindings: next, swapped, unbound };
}

/** Actions bound to a key / pad input. */
export function actionsFor(r: ResolvedBindings, device: InputDevice, value: string): ActionId[] {
  return ACTION_IDS.filter((id) => r[device][id].includes(value));
}

// --- names for hints -----------------------------------------------------------------------------------------

const KEY_LABELS = new Map<string, string>(Object.entries({
  Escape: 'Esc',
  Space: 'Space',
  Enter: 'Enter',
  Delete: 'Del',
  Backspace: 'Bksp',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Control: 'Ctrl',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
}));

/** A key's name on a hint ("R", "Esc", "Space"). */
export function keyLabel(value: string): string {
  const named = KEY_LABELS.get(value);
  if (named !== undefined) return named;
  return value.length === 1 ? value.toUpperCase() : String(value).slice(0, 24);
}

const PAD_LABELS: Record<PadInput, string> = {
  a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT', select: 'View', start: 'Menu', ls: 'L3', rs: 'R3',
  up: 'D-pad up', down: 'D-pad down', left: 'D-pad left', right: 'D-pad right', home: 'Guide',
  lsLeft: 'L-stick left', lsRight: 'L-stick right', lsUp: 'L-stick up', lsDown: 'L-stick down',
  rsLeft: 'R-stick left', rsRight: 'R-stick right', rsUp: 'R-stick up', rsDown: 'R-stick down',
};

/** A pad input's name ("A", "LB", "D-pad up"). */
export function padLabel(value: string): string {
  return Object.prototype.hasOwnProperty.call(PAD_LABELS, value) ? PAD_LABELS[value as PadInput] : String(value).slice(0, 24);
}
