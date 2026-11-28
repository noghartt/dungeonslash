/**
 * Keep the hero's resources consistent after a build change (tree allocation / refund; usable by any action that
 * changes maxHp, maxEssence or scrollSlots). See docs/systems/character.md §6 "Resources after a build change".
 */
import { clampBody } from '../body';
import type { ComputedStats, Hero, Result } from '../types';

/**
 * Scroll-slot sync (coordinator rule #476): GROW to `slots` at once; TRIM trailing empty slots beyond `slots`;
 * never move an occupied slot (removing an empty slot in the middle would shift the ones after it, so a gap before
 * a sealed scroll stays, sealed too). Occupied slots at index ≥ `slots` stay and are SEALED (not castable) until the
 * stat recovers or the player unprepares them. Afterwards `scrolls.length === max(slots, last occupied index + 1)`.
 */
export function syncScrollSlotCount(hero: Hero, slots: number): void {
  const scrolls = hero.inventory.scrolls;
  const target = Math.max(0, Math.floor(slots));
  while (scrolls.length < target) scrolls.push(null);
  while (scrolls.length > target && scrolls[scrolls.length - 1] === null) scrolls.pop();
}

/** Indices of prepared-scroll slots that are sealed (index ≥ the scrollSlots stat). */
export function sealedScrollSlots(hero: Hero, slots: number): number[] {
  const out: number[] = [];
  for (let i = Math.max(0, Math.floor(slots)); i < hero.inventory.scrolls.length; i++) out.push(i);
  return out;
}

/**
 * Keep resources valid after a build change (tree, equipment) of the same hero:
 *  - body: `clampBody(body, after.maxHp)` — parts above their new maximum drop to it; a higher maximum does NOT
 *    refill anything (so swapping +HP / +essence gear or nodes back and forth can never farm HP or essence);
 *  - essence: clamped to 0..new maxEssence, never raised;
 *  - prepared scroll slots: `syncScrollSlotCount` (grow; trim empty excess; occupied excess slots are sealed).
 * Compute `before` / `after` with the same StatContext (run light / buffs) so buffed maxima are respected.
 * `before` is unused today and kept so callers do not change when a rule needs it. Always ok.
 */
export function reconcileStatChange(hero: Hero, before: ComputedStats, after: ComputedStats): Result {
  void before;
  clampBody(hero.body, after.stats.maxHp);
  hero.essence = Math.max(0, Math.min(after.stats.maxEssence, hero.essence));
  syncScrollSlotCount(hero, after.stats.scrollSlots);
  return { ok: true, value: undefined };
}
