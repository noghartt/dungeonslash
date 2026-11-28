/**
 * Stat checks of room choices (StatCheck) and the hero's stats in the dungeon.
 *
 * score = Σ listed attributes (mode 'sum', default) or the best one (mode 'best') + stat / 5
 * chance% = clamp(50 + 5 × (score − difficulty), 5, 95)
 */
import { clamp } from '../../core/math';
import { computeStats } from '../stats';
import type { ComputedStats, GameState, Hero, StatCheck } from '../types';

export const CHECK_MIN = 5;
export const CHECK_MAX = 95;

export function heroStats(state: GameState, hero: Hero = state.hero as Hero): ComputedStats {
  const run = state.run;
  return computeStats(hero, run ? { light: run.light, buffs: run.buffs } : {});
}

export function checkScore(stats: ComputedStats, check: StatCheck): number {
  const values = check.attributes.map((a) => stats.attributes[a] ?? 0);
  const base = values.length === 0 ? 0 : check.mode === 'best' ? Math.max(...values) : values.reduce((s, v) => s + v, 0);
  const stat = check.stat ? (stats.stats[check.stat] ?? 0) / 5 : 0;
  return base + stat;
}

export function checkChance(stats: ComputedStats, check: StatCheck): number {
  return Math.round(clamp(50 + 5 * (checkScore(stats, check) - check.difficulty), CHECK_MIN, CHECK_MAX));
}

/** Run light plus the hero's `lightBonus` (lantern, torch, tree), clamped 0..100: what band checks use. */
export function effectiveLight(state: GameState, stats: ComputedStats | null = state.hero ? heroStats(state) : null): number {
  const run = state.run;
  if (!run) return 100;
  return clamp(Math.round(run.light + (stats?.stats.lightBonus ?? 0)), 0, 100);
}
