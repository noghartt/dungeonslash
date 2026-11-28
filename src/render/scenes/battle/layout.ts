/**
 * Battle staging (docs/ART_DIRECTION.md §4.1): where everybody stands and where the HUD may be. Pure numbers, shared
 * by the scene (actors, FX) and the HUD (plates above the heads), so the two can never disagree.
 */
import type { CombatSide } from '../../../sim/types';

export const STAGE = {
  w: 640,
  h: 360,
  /** every combatant's feet */
  floorY: 270,
  /** HUD-safe strips: top 0..hudTop (turn order, light), bottom hudBottom..360 (deck) */
  hudTop: 16,
  hudBottom: 290,
  heroHome: 140,
  /** where a hero-side melee attacker stops in front of the enemy line */
  heroStrike: 236,
  ranks: [332, 412, 492, 572],
  /** distance between a melee attacker's feet and its target's */
  reach: 96,
  wallFootY: 205,
} as const;

/** How much higher the plates of even ranks float than their neighbours'. */
export const PLATE_STAGGER = 14;

/** With an ally in front (the bone thrall) the hero's side stands in two ranks. */
const HERO_SIDE_PAIR = [188, 96] as const;

export interface Standing {
  side: CombatSide;
  rank: number;
  size: 1 | 2;
}

/**
 * Feet x of a combatant. `heroSideCount` = how many stand on the hero's side (alone: the hero's home; two: the
 * summon in front, the hero a step behind).
 */
export function slotX(c: Standing, heroSideCount = 1): number {
  if (c.side === 'hero') {
    // whoever has stepped back to rank 2 stands back, whether or not the one in front has arrived yet
    if (c.rank >= 2) return HERO_SIDE_PAIR[1];
    return heroSideCount <= 1 ? STAGE.heroHome : HERO_SIDE_PAIR[0];
  }
  const i = Math.max(0, Math.min(STAGE.ranks.length - 1, Math.round(c.rank) - 1));
  const x = STAGE.ranks[i] as number;
  if (c.size === 2) {
    // a two-rank creature stands between its ranks (the room's boss anchor)
    const next = STAGE.ranks[Math.min(STAGE.ranks.length - 1, i + 1)] as number;
    return Math.round((x + next) / 2) + 8;
  }
  return x;
}

/** Where a melee attacker stands to strike a target whose feet are at `targetX`. */
export function strikeX(attackerSide: CombatSide, targetX: number, attackerSize: 1 | 2 = 1): number {
  const reach = STAGE.reach + (attackerSize === 2 ? 28 : 0);
  // the hero's side never walks through the enemy front; the enemy never walks past the hero's back
  if (attackerSide === 'hero') return Math.min(targetX - reach, STAGE.ranks[0] - reach);
  return Math.max(targetX + reach, STAGE.heroHome + 40);
}

/**
 * Where an enemy plate of width `w` floats above a head at `x`, `height` px tall: its left edge and its BOTTOM edge
 * (plates grow upwards with a second line of name). Kept on screen and clear of the top strip (`minH`: the
 * shortest a plate can be).
 */
export function platePosition(x: number, height: number, w: number, minH = 26, rank = 1): { left: number; bottom: number } {
  const headTop = STAGE.floorY - height;
  // damage numbers rise for ~26 px right above the head; the plate sits above that band. Neighbours are staggered
  // (even ranks a step higher), so a second line of name or a row of statuses never runs into the next plate.
  const bottom = Math.max(STAGE.hudTop + 2 + minH, headTop - 40 - (rank % 2 === 0 ? PLATE_STAGGER : 0));
  const left = Math.max(1, Math.min(STAGE.w - w - 1, Math.round(x - w / 2)));
  return { left, bottom };
}
