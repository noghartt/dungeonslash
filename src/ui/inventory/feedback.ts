/**
 * Small shared UI state of the inventory: the "refused" note shown near the cursor, the last pointer position in
 * view coordinates, the hovered item (keyboard assist) and whether the compare key (Shift) is held.
 */
import { signal } from '@preact/signals';
import { VIEW_W } from '../../data/ids';
import type { InstanceId } from '../../sim/types';

export interface Feedback {
  id: number;
  text: string;
  tone: 'bad' | 'ok';
  x: number;
  y: number;
}

/** Last pointer position in client pixels (updated by the inventory layer). */
export const pointerClient = { x: 0, y: 0 };

/** Last pointer position in 640×360 view pixels (updated by the inventory layer). */
export const pointerView = signal<{ x: number; y: number }>({ x: 320, y: 180 });

export const feedback = signal<Feedback | null>(null);

/** Item under the pointer (keyboard: R rotate, E equip, Q quick-move, Del discard, Space open). */
export const hoveredItem = signal<InstanceId | null>(null);

/** The shop whose counter is on screen (item tooltips then say what it pays). */
export const activeShop = signal<import('../../data/ids').ShopId | null>(null);

/** An item to point at (a service's target under the pointer): its tile glows wherever it is. */
export const pointedItem = signal<InstanceId | null>(null);

/** Shift held: item tooltips compare with the equipped item. */
export const compareHeld = signal(false);

let seq = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

/** Show a short note near the cursor (refused moves, prices). */
export function flash(text: string, tone: Feedback['tone'] = 'bad', at?: { x: number; y: number }): void {
  const p = at ?? pointerView.peek();
  seq += 1;
  feedback.value = { id: seq, text, tone, x: p.x, y: p.y };
  if (timer) clearTimeout(timer);
  const id = seq;
  timer = setTimeout(() => {
    if (feedback.peek()?.id === id) feedback.value = null;
  }, 1800);
}

/** CSS pixels per view pixel of the stage overlay (1 when no stage is mounted, e.g. tests). */
export function stageScale(): number {
  const root = document.querySelector('.ds-stage__ui');
  if (!root) return 1;
  const w = root.getBoundingClientRect().width;
  return w > 0 ? w / VIEW_W : 1;
}

/** Client (page) coordinates → view coordinates. */
export function toView(clientX: number, clientY: number): { x: number; y: number } {
  const root = document.querySelector('.ds-stage__ui');
  if (!root) return { x: clientX, y: clientY };
  const r = root.getBoundingClientRect();
  const s = r.width / VIEW_W || 1;
  return { x: (clientX - r.left) / s, y: (clientY - r.top) / s };
}
