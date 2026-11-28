/**
 * Attribute → stat formulas, base values, level gains, light bands and clamps (GDD §3).
 * Every number here is documented in docs/systems/character.md §Stats; keep them in sync.
 */
import { LIGHT_BAND_MIN, LIGHT_BANDS } from '../../data/ids';
import type { AttributeId, LightBand, StatKey } from '../../data/ids';
import type { Modifier } from '../types';

/** Value of each stat before attributes and modifiers. Missing keys are 0. */
export const STAT_BASE: Partial<Record<StatKey, number>> = {
  maxHp: 60,
  maxEssence: 10,
  essenceRegen: 2,
  speed: 100,
  dodge: 5,
  critChance: 5,
  critMult: 150,
  deathblowResist: 60,
  fleeChance: 30,
  scrollSlots: 1,
};

/**
 * Attribute contributions: `per × (attribute − pivot)` added as a flat modifier (source kind 'attribute').
 * Pivot 10 = neutral at the base attribute; pivot 0 = the attribute itself scales from zero.
 */
export interface AttributeScaling {
  stat: StatKey;
  attr: AttributeId;
  per: number;
  pivot: 0 | 10;
}

export const ATTRIBUTE_SCALING: readonly AttributeScaling[] = [
  { stat: 'maxHp', attr: 'VIT', per: 4, pivot: 0 },
  { stat: 'maxEssence', attr: 'INT', per: 3, pivot: 0 },
  { stat: 'maxEssence', attr: 'WIL', per: 1, pivot: 0 },
  { stat: 'essenceRegen', attr: 'WIL', per: 0.25, pivot: 10 },
  { stat: 'speed', attr: 'AGI', per: 2, pivot: 10 },
  { stat: 'dodge', attr: 'AGI', per: 1.2, pivot: 10 },
  { stat: 'accuracy', attr: 'PER', per: 1.5, pivot: 10 },
  { stat: 'critChance', attr: 'PER', per: 0.5, pivot: 10 },
  { stat: 'critChance', attr: 'LCK', per: 0.25, pivot: 10 },
  { stat: 'physDamage', attr: 'STR', per: 3, pivot: 10 },
  { stat: 'spellPower', attr: 'INT', per: 3, pivot: 10 },
  { stat: 'resistBleed', attr: 'VIT', per: 2, pivot: 10 },
  { stat: 'resistBlight', attr: 'VIT', per: 2, pivot: 10 },
  { stat: 'resistHoly', attr: 'WIL', per: 1.5, pivot: 10 },
  { stat: 'resistOccult', attr: 'WIL', per: 1.5, pivot: 10 },
  { stat: 'stressResist', attr: 'WIL', per: 2, pivot: 10 },
  { stat: 'injuryResist', attr: 'VIT', per: 1.5, pivot: 10 },
  { stat: 'injuryResist', attr: 'STR', per: 0.5, pivot: 10 },
  { stat: 'deathblowResist', attr: 'VIT', per: 1, pivot: 10 },
  { stat: 'searchPower', attr: 'PER', per: 1, pivot: 0 },
  { stat: 'searchPower', attr: 'LCK', per: 0.5, pivot: 10 },
  { stat: 'trapSense', attr: 'PER', per: 1, pivot: 0 },
  { stat: 'trapSense', attr: 'AGI', per: 0.5, pivot: 10 },
  { stat: 'fleeChance', attr: 'AGI', per: 2, pivot: 10 },
  { stat: 'magicFind', attr: 'LCK', per: 2, pivot: 10 },
  { stat: 'goldFind', attr: 'LCK', per: 3, pivot: 10 },
  { stat: 'ambushChance', attr: 'PER', per: -1, pivot: 10 },
];

/** scrollSlots: 1 + ⌊(INT − 10) / 4⌋ (GDD §6), handled separately because of the floor. */
export const scrollSlotsFromInt = (int: number): number => Math.floor((int - 10) / 4);

/** Per level above 1 (source kind 'level'). */
export const LEVEL_GAINS: Partial<Record<StatKey, number>> = { maxHp: 3, maxEssence: 1 };

/** Attributes never go below this after modifiers. */
export const MIN_ATTRIBUTE = 1;

/** Final clamps (applied after all layers). Missing = unclamped. */
export const STAT_CLAMPS: Partial<Record<StatKey, readonly [number, number]>> = {
  maxHp: [10, Infinity],
  maxEssence: [0, Infinity],
  essenceRegen: [0, Infinity],
  speed: [10, Infinity],
  dodge: [0, 90],
  critChance: [0, 100],
  critMult: [100, Infinity],
  resistBleed: [-100, 90],
  resistBlight: [-100, 90],
  resistFire: [-100, 90],
  resistFrost: [-100, 90],
  resistShock: [-100, 90],
  resistHoly: [-100, 90],
  resistOccult: [-100, 90],
  stressResist: [-100, 90],
  injuryResist: [-100, 90],
  deathblowResist: [0, 95],
  fleeChance: [0, 95],
  lightBonus: [-100, 100],
  scrollSlots: [0, 12],
  lifesteal: [0, 100],
  healingReceived: [-100, Infinity],
  damageTaken: [-90, Infinity],
};

/**
 * "Percent bonus" stats: their value V means ×(1 + V/100) somewhere else (damage dealt / taken, healing, loot).
 * For them `increased` adds percent points like `flat` (PoE: all "increased" are additive) and `more`
 * multiplies the whole factor: V = (100 + base + Σflat + Σincreased) × Π(1 + more/100) − 100.
 */
export const PERCENT_BONUS_STATS: ReadonlySet<StatKey> = new Set<StatKey>([
  'physDamage',
  'spellPower',
  'damage',
  'damageTaken',
  'healingReceived',
  'stressDealt',
  'magicFind',
  'goldFind',
  'xpGain',
]);

/** Integer stats (rounded; scrollSlots floored). Others are kept to 2 decimals. */
export const INTEGER_STATS: ReadonlySet<StatKey> = new Set<StatKey>(['maxHp', 'maxEssence', 'speed', 'searchPower', 'trapSense', 'lightBonus']);

/** Light band of an effective light value (GDD §9.1). */
export function lightBandOf(light: number): LightBand {
  for (const band of LIGHT_BANDS) if (light >= LIGHT_BAND_MIN[band]) return band;
  return 'pitch_black';
}

/** Modifiers of the current light band (source kind 'light'). Loot quality by light is sim/items' (rollLoot). */
export const LIGHT_MODIFIERS: Record<LightBand, readonly Modifier[]> = {
  radiant: [{ target: 'accuracy', kind: 'flat', value: 5 }],
  dim: [],
  shadowy: [
    { target: 'accuracy', kind: 'flat', value: -5 },
    { target: 'ambushChance', kind: 'flat', value: 5 },
  ],
  dark: [
    { target: 'accuracy', kind: 'flat', value: -10 },
    { target: 'dodge', kind: 'flat', value: 3 },
    { target: 'ambushChance', kind: 'flat', value: 15 },
  ],
  pitch_black: [
    { target: 'accuracy', kind: 'flat', value: -20 },
    { target: 'dodge', kind: 'flat', value: 5 },
    { target: 'ambushChance', kind: 'flat', value: 30 },
  ],
};

export const LIGHT_BAND_LABELS: Record<LightBand, string> = {
  radiant: 'Radiant light',
  dim: 'Dim light',
  shadowy: 'Shadowy',
  dark: 'Dark',
  pitch_black: 'Pitch black',
};
