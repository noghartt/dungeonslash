/**
 * Every inventory mutation of the UI goes through here: one `game.act` transaction calling a sim action, a sound
 * on success, the sim's reason near the cursor on failure. Nothing here decides a rule.
 */
import { appEvents, game, syncScreen } from '../../app/game';
import { gameStore } from '../../app/store';
import { uiSound } from '../../app/ui-sound';
import type { UiSound } from '../../app/ui-sound';
import { errorMessage, isNotImplemented } from '../../core/errors';
import type { EquipSlot } from '../../data/ids';
import { getItemBase } from '../../data/items';
import {
  discard,
  equip,
  findItem,
  moveItem,
  prepareScroll,
  quickMove,
  rotate,
  splitStack,
  unequip,
  unprepareScroll,
} from '../../sim/inventory';
import { useItem } from '../../sim/run';
import type { GameState, InstanceId, ItemTarget, Result, RunEvent } from '../../sim/types';
import { flash } from './feedback';
import { reasonText } from './labels';

/**
 * Run a sim action in a transaction. Success: optional sound. Failure: the reason near the cursor (the audio
 * director plays the error sound on `rejected`). A sim area that is still a stub answers "not yet".
 */
export function perform<T>(action: string, fn: (s: GameState) => Result<T>, sound?: UiSound | null, stubbable = false): Result<T> | null {
  if (stubbable) {
    // a sim area that is still a stub must not flip the whole app into skeleton mode (game.act does on a throw):
    // try it on a copy first
    try {
      fn(structuredClone(gameStore.get()));
    } catch (error) {
      flash(isNotImplemented(error) ? reasonText('not_implemented') : errorMessage(error));
      return null;
    }
  }
  try {
    const res = game.act(fn, action);
    if (res.ok) {
      if (sound) uiSound(sound);
    } else {
      flash(reasonText(res.reason, res.message));
    }
    return res;
  } catch (error) {
    flash(isNotImplemented(error) ? reasonText('not_implemented') : errorMessage(error));
    return null;
  }
}

/** Call a sim QUERY that may still be a contract stub: the fallback instead of NotImplemented. Other errors throw. */
export function ask<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch (error) {
    if (isNotImplemented(error)) return fallback;
    throw error;
  }
}

/**
 * Use a consumable outside combat (sim/run `useItem`). It can move the flow (Return Bell extracts, a ration in a
 * Rest room…): on success the screen follows the state and the returned run events go to the presentation
 * layer (audio director, toasts), exactly as the controller's flow actions do.
 */
function useConsumable(itemId: InstanceId): Result<RunEvent[]> | null {
  const res = perform('useItem', (s) => useItem(s, itemId), 'click', true);
  if (res?.ok) {
    syncScreen();
    if (res.value.length) appEvents.emit('run', res.value);
  }
  return res;
}

const soundFor = (target: ItemTarget): UiSound => (target.kind === 'equip' ? 'equip' : 'drop');

export const inv = {
  move: (itemId: InstanceId, target: ItemTarget, count?: number) => perform('moveItem', (s) => moveItem(s, itemId, target, count), soundFor(target)),
  split: (itemId: InstanceId, count: number, target: ItemTarget) => perform('splitStack', (s) => splitStack(s, itemId, count, target), 'drop'),
  equip: (itemId: InstanceId, slot?: EquipSlot) => perform('equip', (s) => equip(s, itemId, slot), 'equip'),
  unequip: (slot: EquipSlot) => perform('unequip', (s) => unequip(s, slot), 'drop'),
  rotate: (itemId: InstanceId) => perform('rotate', (s) => rotate(s, itemId), 'rotate'),
  quickMove: (itemId: InstanceId) => perform('quickMove', (s) => quickMove(s, itemId), 'drop'),
  discard: (itemId: InstanceId) => perform('discard', (s) => discard(s, itemId), 'drop'),
  prepare: (itemId: InstanceId, index: number) => perform('prepareScroll', (s) => prepareScroll(s, itemId, index), 'equip'),
  unprepare: (index: number) => perform('unprepareScroll', (s) => unprepareScroll(s, index), 'drop'),
  use: useConsumable,
};

/** Where an owned item is right now (fresh state), or null. */
export function locateItem(itemId: InstanceId) {
  return findItem(gameStore.get(), itemId);
}

/** Display name of a base (for menus). */
export const baseName = (baseId: string): string => {
  try {
    return getItemBase(baseId as never).name;
  } catch {
    return baseId;
  }
};
