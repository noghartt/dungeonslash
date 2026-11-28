/**
 * Keep the hero's resources consistent after a build change (tree allocation / refund; usable by any action that
 * changes maxHp, maxEssence or scrollSlots). See docs/systems/character.md §6 "Resources after a build change".
 */
import { BODY_PARTS } from '../../data/ids';
import { partMaxHp } from '../body';
import type { ComputedStats, Hero, Result } from '../types';

/** Can the prepared scrolls fit `slots` slots without unpreparing any? */
export function scrollsFit(hero: Hero, slots: number): boolean {
  let filled = 0;
  for (const s of hero.inventory.scrolls) if (s) filled++;
  return filled <= slots;
}

/**
 * Apply the difference between two stat computations of the same hero:
 *  - every `ok` part with HP gains / loses the change of its own maximum, never below 1 (a build change cannot put
 *    the hero on Death's Door); parts at 0 (mangled, severed, Death's Door) are left alone;
 *  - essence gains / loses the change of maxEssence, clamped to 0..new maximum;
 *  - prepared scroll slots are resized to the new `scrollSlots`: grown with empty slots at the end, or
 *    and shrunk by dropping empty slots from the end (prepared scrolls keep their index where possible). Fails with `no_space` (and changes nothing) when more scrolls are prepared than the new count.
 * Deltas instead of clamping to absolute maxima keep run buffs (not visible here) from being cut off.
 */
export function reconcileStatChange(hero: Hero, before: ComputedStats, after: ComputedStats): Result {
  const slots = after.stats.scrollSlots;
  if (!scrollsFit(hero, slots)) return { ok: false, reason: 'no_space', message: 'unprepare a scroll first' };
  const oldMax = before.stats.maxHp;
  const newMax = after.stats.maxHp;
  if (oldMax !== newMax) {
    for (const p of BODY_PARTS) {
      const part = hero.body.parts[p];
      if (part.condition !== 'ok' || part.hp <= 0) continue;
      const delta = partMaxHp(newMax, p) - partMaxHp(oldMax, p);
      if (delta === 0) continue;
      const next = Math.min(partMaxHp(newMax, p), part.hp + delta);
      part.hp = Math.max(1, next);
    }
  }
  const maxE = after.stats.maxEssence;
  hero.essence = Math.max(0, Math.min(maxE, hero.essence + (maxE - before.stats.maxEssence)));
  const scrolls = hero.inventory.scrolls;
  while (scrolls.length < slots) scrolls.push(null);
  // Shrinking: drop empty slots from the end first, so prepared scrolls keep their slot index where possible.
  for (let i = scrolls.length - 1; scrolls.length > slots && i >= 0; i--) if (scrolls[i] === null) scrolls.splice(i, 1);
  return { ok: true, value: undefined };
}
