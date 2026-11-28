/**
 * Keep the hero's resources consistent after a build change (tree allocation / refund; usable by any action that
 * changes maxHp, maxEssence or scrollSlots). See docs/systems/character.md §6 "Resources after a build change".
 */
import { clampBody } from '../body';
import type { ComputedStats, Hero, Result } from '../types';

/** Can the prepared scrolls fit `slots` slots without unpreparing any? */
export function scrollsFit(hero: Hero, slots: number): boolean {
  let filled = 0;
  for (const s of hero.inventory.scrolls) if (s) filled++;
  return filled <= slots;
}

/**
 * Keep resources valid after a build change (tree, equipment) of the same hero:
 *  - body: `clampBody(body, after.maxHp)` — parts above their new maximum drop to it; a higher maximum does NOT
 *    refill anything (so swapping +HP / +essence gear or nodes back and forth can never farm HP or essence);
 *  - essence: clamped to 0..new maxEssence, never raised;
 *  - prepared scroll slots: resized to the new `scrollSlots`, grown with empty slots at the end, or shrunk by
 *    dropping empty slots from the end (prepared scrolls keep their index where possible). Fails with `no_space`
 *    and changes nothing when more scrolls are prepared than the new count.
 * Compute `before` / `after` with the same StatContext (run light / buffs) so buffed maxima are respected.
 * `before` is unused today and kept so callers do not change when a rule needs it.
 */
export function reconcileStatChange(hero: Hero, before: ComputedStats, after: ComputedStats): Result {
  const slots = after.stats.scrollSlots;
  if (!scrollsFit(hero, slots)) return { ok: false, reason: 'no_space', message: 'unprepare a scroll first' };
  void before;
  clampBody(hero.body, after.stats.maxHp);
  hero.essence = Math.max(0, Math.min(after.stats.maxEssence, hero.essence));
  const scrolls = hero.inventory.scrolls;
  while (scrolls.length < slots) scrolls.push(null);
  // Shrinking: drop empty slots from the end first, so prepared scrolls keep their slot index where possible.
  for (let i = scrolls.length - 1; scrolls.length > slots && i >= 0; i--) if (scrolls[i] === null) scrolls.splice(i, 1);
  return { ok: true, value: undefined };
}
