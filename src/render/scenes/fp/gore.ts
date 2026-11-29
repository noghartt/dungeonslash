/**
 * Blood the scenes put on the floor themselves (not thrown by a blow): the pool under a body, a `pool` gore event
 * of the sim, the hero's own in the death scene. ONE policy for the player's gore setting (ART_DIRECTION §8): at
 * `off` there is none; at `reduced` a small stain appears at once and does not grow; at `full` the pool is poured
 * over its time. (`GoreWorld.addEvent` scales thrown blood by the setting itself; `addDecal` does not, hence this.)
 */
import type { GoreLevel } from '../../../data/ids';
import type { GoreWorld } from '../../fp/fx';

export interface PoolSpec {
  /** world point on the floor */
  x: number;
  y: number;
  material: 'blood' | 'ichor';
  /** volume at gore `full` */
  amount: number;
  /** ms the pool is poured over at gore `full` */
  durationMs: number;
  jitter?: number;
}

/** Share of a pool left at gore `reduced`. */
export const REDUCED_POOL = 0.3;

/** What a pool becomes under a gore setting: null (none), or the decal to schedule. */
export function poolPlan(level: GoreLevel, p: PoolSpec): { amount: number; durationMs: number } | null {
  if (level === 'off') return null;
  if (level === 'reduced') return { amount: Math.max(1, Math.round(p.amount * REDUCED_POOL)), durationMs: 0 };
  return { amount: p.amount, durationMs: p.durationMs };
}

/** Schedule a pool on the floor at gore-world time `atMs`. Returns whether anything was put down. */
export function poolDecal(gore: GoreWorld, level: GoreLevel, atMs: number, p: PoolSpec): boolean {
  const plan = poolPlan(level, p);
  if (!plan) return false;
  gore.addDecal(atMs, { surface: 'floor', x: p.x, y: p.y, material: p.material, amount: plan.amount, durationMs: plan.durationMs, jitter: p.jitter ?? 5 });
  return true;
}
