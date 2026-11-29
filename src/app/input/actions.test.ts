import { describe, expect, it } from 'vitest';
import { ACTION_DEFS, ACTION_IDS, actionsFor, allConflicts, conflicts, contextsMeet, defaultBindings, keyName, keyLabel, overridesOf, padLabel, rebind, resolveBindings, sanitizeControls, validBinding } from './actions';

describe('input actions', () => {
  it('have unique ids and keyboard defaults that are the keys the game always used', () => {
    expect(new Set(ACTION_IDS).size).toBe(ACTION_IDS.length);
    const d = defaultBindings();
    expect(d.keyboard.back).toEqual(['Escape']);
    expect(d.keyboard.sheet).toEqual(['i']);
    expect(d.keyboard.character).toEqual(['c']);
    expect(d.keyboard.tree).toEqual(['t']);
    expect(d.keyboard.equipment).toEqual(['e']);
    expect(d.keyboard.pause).toEqual(['Space']);
    expect(d.keyboard.skip).toEqual(['Enter']);
    expect([1, 2, 3, 4, 5, 6].map((n) => d.keyboard[`belt${n}` as 'belt1'])).toEqual([['1'], ['2'], ['3'], ['4'], ['5'], ['6']]);
    expect(d.keyboard.rotate).toEqual(['r']);
    expect(d.keyboard.equipItem).toEqual(['e']);
    expect(d.keyboard.quickMove).toEqual(['q']);
    expect(d.keyboard.openContainer).toEqual(['Space']);
    expect(d.keyboard.discard).toEqual(['Delete', 'Backspace']);
    expect(d.keyboard.compare).toEqual(['Shift']);
    expect(d.keyboard.zoomIn).toEqual(['+', '=']);
    expect(d.keyboard.zoomOut).toEqual(['-']);
    // the pad-only actions have no key: arrows and Enter keep doing what they did
    for (const id of ['confirm', 'navUp', 'navDown', 'navLeft', 'navRight', 'tabNext', 'tabPrev', 'menu', 'inspect', 'flee', 'speedUp', 'speedDown', 'itemMenu'] as const) expect(d.keyboard[id]).toEqual([]);
  });

  it('give the standard pad layout', () => {
    const d = defaultBindings();
    expect(d.gamepad.confirm).toEqual(['a']);
    expect(d.gamepad.back).toEqual(['b']);
    expect(d.gamepad.rotate).toEqual(['x']);
    expect(d.gamepad.inspect).toEqual(['x']);
    expect(d.gamepad.tabPrev).toEqual(['lb']);
    expect(d.gamepad.tabNext).toEqual(['rb']);
    expect(d.gamepad.pause).toEqual(['start']);
    expect(d.gamepad.menu).toEqual(['start']);
    expect(d.gamepad.navUp).toEqual(['up', 'lsUp']);
    expect(d.gamepad.speedDown).toEqual(['lt']);
    expect(d.gamepad.speedUp).toEqual(['rt']);
  });

  it('defaults have no clash between actions that listen at the same time', () => {
    expect(allConflicts(defaultBindings())).toEqual([]);
  });

  it('contexts: global meets every context; others only their own', () => {
    expect(contextsMeet('back', 'rotate')).toBe(true);
    expect(contextsMeet('pause', 'openContainer')).toBe(false);
    expect(contextsMeet('menu', 'pause')).toBe(false);
    expect(contextsMeet('equipment', 'pause')).toBe(true);
  });

  it('names keys as the bindings store them', () => {
    expect(keyName(' ')).toBe('Space');
    expect(keyName('R')).toBe('r');
    expect(keyName('Escape')).toBe('Escape');
    expect(keyLabel('Escape')).toBe('Esc');
    expect(keyLabel('r')).toBe('R');
    expect(padLabel('lsUp')).toBe('L-stick up');
    expect(validBinding('keyboard', 'r')).toBe(true);
    expect(validBinding('keyboard', 'R')).toBe(false);
    expect(validBinding('keyboard', 'Dead')).toBe(false);
    expect(validBinding('gamepad', 'a')).toBe(true);
    expect(validBinding('gamepad', 'r')).toBe(false);
  });

  it('resolves overrides over the defaults, and back to the minimal overrides', () => {
    const r = resolveBindings({ keyboard: { rotate: ['t'] }, gamepad: { flee: [] } });
    expect(r.keyboard.rotate).toEqual(['t']);
    expect(r.gamepad.flee).toEqual([]);
    expect(r.keyboard.back).toEqual(['Escape']);
    expect(overridesOf(r)).toEqual({ keyboard: { rotate: ['t'] }, gamepad: { flee: [] } });
    expect(overridesOf(defaultBindings())).toBeUndefined();
    expect(actionsFor(r, 'keyboard', 't')).toEqual(['tree', 'rotate']);
  });

  it('sanitises stored controls: unknown actions, foreign values, duplicates and extra slots go', () => {
    expect(sanitizeControls(undefined)).toBeUndefined();
    expect(sanitizeControls('junk')).toBeUndefined();
    expect(sanitizeControls({ keyboard: { nope: ['x'] } })).toBeUndefined();
    expect(sanitizeControls({ keyboard: { rotate: ['t', 't', 'R', 5, 'y', 'z'] }, gamepad: { confirm: ['a', 'bogus'], back: 'b' } })).toEqual({
      keyboard: { rotate: ['t', 'y'] },
      gamepad: { confirm: ['a'] },
    });
  });

  it('finds conflicts only among actions that listen together', () => {
    const d = defaultBindings();
    // R is rotate's; tree (village) never listens with the inventory
    expect(conflicts(d, 'keyboard', 'tree', 'r')).toEqual([]);
    // Escape is back's, global: a clash for anything
    expect(conflicts(d, 'keyboard', 'rotate', 'Escape')).toEqual(['back']);
    expect(conflicts(d, 'keyboard', 'equipItem', 'q')).toEqual(['quickMove']);
  });

  it('rebinding swaps a clash: the other action gets the old binding of the slot', () => {
    const { bindings, swapped } = rebind(defaultBindings(), 'keyboard', 'rotate', 0, 'q');
    expect(swapped).toEqual(['quickMove']);
    expect(bindings.keyboard.rotate).toEqual(['q']);
    expect(bindings.keyboard.quickMove).toEqual(['r']);
    expect(allConflicts(bindings)).toEqual([]);
  });

  it('rebinding an empty slot takes the key away from a clashing action', () => {
    const { bindings, swapped } = rebind(defaultBindings(), 'keyboard', 'rotate', 1, 'q');
    expect(swapped).toEqual(['quickMove']);
    expect(bindings.keyboard.rotate).toEqual(['r', 'q']);
    expect(bindings.keyboard.quickMove).toEqual([]);
  });

  it('rebinding without a clash, clearing, and moving within the action', () => {
    const d = defaultBindings();
    const a = rebind(d, 'keyboard', 'rotate', 0, 'g');
    expect(a.swapped).toEqual([]);
    expect(a.bindings.keyboard.rotate).toEqual(['g']);
    // the defaults table is not touched
    expect(d.keyboard.rotate).toEqual(['r']);
    const cleared = rebind(d, 'keyboard', 'discard', 0, null);
    expect(cleared.bindings.keyboard.discard).toEqual(['Backspace']);
    const moved = rebind(d, 'keyboard', 'discard', 1, 'Delete');
    expect(moved.bindings.keyboard.discard).toEqual(['Backspace', 'Delete']);
    // a pad clash is per device
    const pad = rebind(d, 'gamepad', 'flee', 0, 'a');
    expect(pad.swapped).toEqual(['confirm']);
    expect(pad.bindings.gamepad.confirm).toEqual(['y']);
    expect(pad.bindings.keyboard).toEqual(d.keyboard);
  });

  it('every action has a label and a group', () => {
    for (const a of ACTION_DEFS) {
      expect(a.label.length).toBeGreaterThan(0);
      expect(a.contexts.length).toBeGreaterThan(0);
    }
  });
});
