/**
 * Character sheet groups and value / breakdown formatting. Values and breakdowns come from sim/stats
 * (`computeStats(...).breakdown`); this only arranges them for reading.
 */
import type { AttributeId, StatKey } from '../../data/ids';
import { formatModifier } from '../../sim/stats';
import type { ComputedStats, ModTarget, SourcedModifier } from '../../sim/types';

export interface StatGroup {
  id: 'offence' | 'defence' | 'resistances' | 'mind' | 'exploration' | 'magic';
  label: string;
  keys: StatKey[];
}

export const STAT_GROUPS: readonly StatGroup[] = [
  { id: 'offence', label: 'Offence', keys: ['physDamage', 'damage', 'critChance', 'critMult', 'accuracy', 'speed', 'statusChance', 'lifesteal'] },
  { id: 'magic', label: 'Magic', keys: ['maxEssence', 'essenceRegen', 'spellPower', 'scrollSlots'] },
  { id: 'defence', label: 'Defence', keys: ['maxHp', 'armor', 'dodge', 'injuryResist', 'deathblowResist', 'damageTaken', 'healingReceived', 'fleeChance'] },
  { id: 'mind', label: 'Mind', keys: ['stressResist', 'stressDealt'] },
  { id: 'resistances', label: 'Resistances', keys: ['resistBleed', 'resistBlight', 'resistFire', 'resistFrost', 'resistShock', 'resistHoly', 'resistOccult'] },
  { id: 'exploration', label: 'Exploration', keys: ['searchPower', 'trapSense', 'lightBonus', 'ambushChance', 'magicFind', 'goldFind', 'xpGain', 'priceMod'] },
];

/** Percent-point stats print with a "%" (the sim's own formatter decides). */
export function isPercentStat(key: ModTarget): boolean {
  return formatModifier({ target: key, kind: 'flat', value: 1 }).startsWith('+1%');
}

const fmt = (v: number): string => String(Math.round(v * 100) / 100 + 0);

/** "100", "12%", "1.5". Bonus stats that are 0 = none read as "0%". */
export function formatStatValue(key: ModTarget, value: number): string {
  return `${fmt(value)}${isPercentStat(key) ? '%' : ''}`;
}

export interface BreakdownView {
  base: number;
  flat: SourcedModifier[];
  increased: SourcedModifier[];
  more: SourcedModifier[];
  conditional: SourcedModifier[];
}

/** Split the unconditional modifiers on `target` by layer (base + flat → increased → more), plus conditionals. */
export function breakdownOf(computed: ComputedStats, target: ModTarget, baseAttribute?: number): BreakdownView {
  const view: BreakdownView = { base: baseAttribute ?? 0, flat: [], increased: [], more: [], conditional: [] };
  for (const m of computed.breakdown) {
    if (m.target !== target) continue;
    if (m.source.kind === 'base' && m.kind === 'flat') view.base += m.value;
    else if (m.kind === 'flat') view.flat.push(m);
    else if (m.kind === 'increased') view.increased.push(m);
    else view.more.push(m);
  }
  for (const m of computed.conditional) if (m.target === target) view.conditional.push(m);
  return view;
}

export function signed(key: ModTarget, v: number): string {
  const n = fmt(Math.abs(v));
  return `${v < 0 ? '−' : '+'}${n}${isPercentStat(key) ? '%' : ''}`;
}

export const ATTRIBUTE_ORDER: readonly AttributeId[] = ['STR', 'AGI', 'VIT', 'INT', 'WIL', 'PER', 'LCK'];

export const ATTRIBUTE_HINT: Record<AttributeId, string> = {
  STR: 'Physical damage, heavy gear',
  AGI: 'Dodge, speed, flight',
  VIT: 'HP, bleed and blight, deathblows',
  INT: 'Spells, essence, scroll slots',
  WIL: 'Stress, resolve, holy and occult',
  PER: 'Accuracy, crits, searching',
  LCK: 'Loot, gold, fate',
};
