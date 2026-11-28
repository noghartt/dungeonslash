/** Open container windows (nested containers open as floating windows; several at once, each a drop target). */
import { signal } from '@preact/signals';
import type { InstanceId } from '../../sim/types';

export interface OpenContainer {
  itemId: InstanceId;
  x: number;
  y: number;
}

export const openContainers = signal<OpenContainer[]>([]);

/** Open (or bring to the front) a container window; new windows open beside `near` (view px), cascading. */
export function openContainer(itemId: InstanceId, near?: { x: number; y: number }): void {
  const list = openContainers.peek();
  const others = list.filter((c) => c.itemId !== itemId);
  const n = others.length % 5;
  const prev = list.find((c) => c.itemId === itemId);
  let at = { x: 250 + n * 14, y: 40 + n * 14 };
  if (near) {
    const x = near.x < 320 ? near.x + 36 : near.x - 36 - 150;
    at = { x: Math.max(2, Math.min(640 - 160, Math.round(x + n * 10))), y: Math.max(2, Math.min(240, Math.round(near.y - 20 + n * 10))) };
  }
  openContainers.value = [...others, prev ?? { itemId, ...at }];
}

export function closeContainer(itemId: InstanceId): void {
  openContainers.value = openContainers.peek().filter((c) => c.itemId !== itemId);
}

export function moveContainer(itemId: InstanceId, x: number, y: number): void {
  openContainers.value = openContainers.peek().map((c) => (c.itemId === itemId ? { ...c, x, y } : c));
}

export function closeTopContainer(): boolean {
  const list = openContainers.peek();
  if (!list.length) return false;
  openContainers.value = list.slice(0, -1);
  return true;
}
