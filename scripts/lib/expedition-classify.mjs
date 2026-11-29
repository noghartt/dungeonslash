// How a death is classified in the expedition report. `entry` = the hero's condition when it entered the room it died in
// ({ hpPct, light, starving, level, depth, roomType }), `step` = the bot step that killed it. One definition (world.md §8), shared with the CLI and its tests.

/** Lowest hero level a depth is tuned for: depth 1 ≈ levels 1–4, depth 2 ≈ 5–8, depth 3 ≈ 9–12 … (#338). Same definition as world.md §8. */
export const INTENDED_LEVEL_FLOOR = (depth) => 4 * (depth - 1) + 1;

export const classify = (entry, step) => {
  // `entry` = the hero's condition when it entered the room it died in
  if (!entry) return 'unknown';
  if (entry.hpPct < 0.5 || entry.starving || entry.light < 20) return 'greed';
  // dying while ENTERING a room (a starvation tick, a lethal hidden trap, a heart attack) is a hazard, never "a healthy hero deathblown in a fight"
  if (step && step.action !== 'advanceCombat') return 'hazard';
  // OVERREACH (ruling #904): dying in a STANDARD room (combat / elite) at a depth whose intended level band is above the hero's level — depth d
  // is tuned for levels 4(d−1)+1 … 4d (depth 2 ≈ 5–8, #338) — is the player pushing beyond the hero, i.e. greed in the sense of #357
  if ((entry.roomType === 'combat' || entry.roomType === 'elite') && entry.depth >= 2 && entry.level < INTENDED_LEVEL_FLOOR(entry.depth)) return 'overreach';
  if (entry.roomType === 'boss') return 'boss';
  if (entry.roomType === 'elite') return 'elite';
  if (entry.roomType === 'combat') return entry.hpPct >= 0.7 ? 'healthy' : 'hurt';
  return 'hazard';
};

