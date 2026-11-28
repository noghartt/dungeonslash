/**
 * Light bands and what they do outside combat (GDD §9.1). Lower light → more stress, more ambushes, stronger
 * enemies, better loot. The combat engine reads the light itself for in-fight effects.
 */
import { LIGHT_BAND_MIN, LIGHT_MAX, type LightBand } from '../../data/ids';
import { clamp } from '../../core/math';

export function lightBand(light: number): LightBand {
  const l = clamp(Math.round(light), 0, LIGHT_MAX);
  if (l >= LIGHT_BAND_MIN.radiant) return 'radiant';
  if (l >= LIGHT_BAND_MIN.dim) return 'dim';
  if (l >= LIGHT_BAND_MIN.shadowy) return 'shadowy';
  if (l >= LIGHT_BAND_MIN.dark) return 'dark';
  return 'pitch_black';
}

export interface LightBandEffects {
  /** Stress gained on entering a room. */
  roomStress: number;
  /** Base ambush chance in percent for combat / elite rooms. */
  ambush: number;
  /** Chance (0..1) of one extra enemy in a rolled encounter. */
  extraEnemy: number;
  /** Levels added to rolled enemies. */
  enemyLevels: number;
}

/* Better loot in the dark is applied by sim/items.rollLoot from the light value itself (rarity, +1 roll at dark). */

/** docs/systems/world.md "Light". */
export const LIGHT_BAND_EFFECTS: Record<LightBand, LightBandEffects> = {
  radiant: { roomStress: 0, ambush: 3, extraEnemy: 0, enemyLevels: 0 },
  dim: { roomStress: 1, ambush: 8, extraEnemy: 0.05, enemyLevels: 0 },
  shadowy: { roomStress: 3, ambush: 15, extraEnemy: 0.15, enemyLevels: 0 },
  dark: { roomStress: 6, ambush: 25, extraEnemy: 0.3, enemyLevels: 1 },
  pitch_black: { roomStress: 10, ambush: 40, extraEnemy: 0.5, enemyLevels: 2 },
};

export function lightEffects(light: number): LightBandEffects {
  return LIGHT_BAND_EFFECTS[lightBand(light)];
}
