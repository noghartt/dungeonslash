/** Open container windows (nested containers open as floating windows; several at once, each a drop target). */
import { signal } from '@preact/signals';
import type { InstanceId } from '../../sim/types';

export interface OpenContainer {
  itemId: InstanceId;
  x: number;
  y: number;
}

export const openContainers = signal<OpenContainer[]>([]);

export function openContainer(itemId: InstanceId): void {
  const list = openContainers.peek();
  const others = list.filter((c) => c.itemId !== itemId);
  const n = others.length;
  const prev = list.find((c) => c.itemId === itemId);
  // bring to front, cascade new windows
  openContainers.value = [...others, prev ?? { itemId, x: 150 + (n % 5) * 14, y: 40 + (n % 5) * 14 }];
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
