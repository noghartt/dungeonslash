/**
 * Which device the player used last (ADR 0033): `pointer` (mouse or finger), `keyboard` or `pad`. The focus ring
 * shows only for `keyboard` (where the browser says `:focus-visible`) and `pad`; hints show pad glyphs for `pad`.
 * Mirrored on `<html data-modality>` for CSS.
 */
import { signal } from '@preact/signals';

export type Modality = 'pointer' | 'keyboard' | 'pad';

export const modality = signal<Modality>('pointer');

export function setModality(m: Modality, doc: Document | null = typeof document !== 'undefined' ? document : null): void {
  if (modality.peek() !== m) modality.value = m;
  if (doc && doc.documentElement.dataset['modality'] !== m) doc.documentElement.dataset['modality'] = m;
}

const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'OS']);

let installed = false;

/** Track the modality from real input (pad presses set it themselves). */
export function installModality(win: Window = window): void {
  if (installed) return;
  installed = true;
  const doc = win.document;
  setModality('pointer', doc);
  win.addEventListener('pointerdown', () => setModality('pointer', doc), true);
  // a mouse that moves after pad play takes the focus ring away again (a resting hand on the mouse does not)
  win.addEventListener(
    'pointermove',
    (e) => {
      if (modality.peek() !== 'pointer' && (Math.abs(e.movementX) + Math.abs(e.movementY) > 4)) setModality('pointer', doc);
    },
    true,
  );
  win.addEventListener(
    'keydown',
    (e) => {
      // synthetic pad events are untrusted; modifier keys alone (Shift to compare) are not a change of device
      if (!e.isTrusted || MODIFIERS.has(e.key)) return;
      setModality('keyboard', doc);
    },
    true,
  );
}
