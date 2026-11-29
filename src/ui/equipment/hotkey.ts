/**
 * `E` opens the Equipment tab from the dungeon (map, rooms, battle): `useEquipmentHotkey()` in a screen's HUD.
 * Ignored while typing, with a modifier held, when a modal is open, or when the character screen is already up.
 */
import { useEffect } from 'preact/hooks';
import { navigate, phase } from '../../app/game';
import { canOpenSide } from '../../app/flow';
import { route } from '../../app/router';
import { isAction } from '../../app/input/bindings';

export const EQUIPMENT_KEY = 'e';

export function openEquipment(): void {
  void navigate('character', { tab: 'equipment' });
}

export function isEquipmentKey(event: KeyboardEvent): boolean {
  if (!isAction(event, 'equipment') || event.ctrlKey || event.metaKey || event.altKey) return false;
  const target = event.target as HTMLElement | null;
  if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)) return false;
  return true;
}

export function useEquipmentHotkey(): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      // an item action took the press (R over an item when Equipment shares R): item actions win (ADR 0033)
      if (event.defaultPrevented || !isEquipmentKey(event)) return;
      if (route.peek().screen === 'character' || document.querySelector('.ds-modal')) return;
      if (!canOpenSide('character', phase.peek())) return;
      event.preventDefault();
      openEquipment();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
