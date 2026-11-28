/**
 * Human-readable modifier lines ("+8% increased Armour", "30% less Dodge in darkness"). Pure; used for tree node
 * descriptions and re-exported by sim/stats for tooltips. Owner: sim-character.
 */
import type { AttributeId, StatKey } from '../ids';
import type { Bonus, ModCondition, ModTarget, Modifier } from '../../sim/types';

export const ATTRIBUTE_LABELS: Record<AttributeId, string> = {
  STR: 'Strength',
  AGI: 'Agility',
  VIT: 'Vitality',
  INT: 'Intellect',
  WIL: 'Willpower',
  PER: 'Perception',
  LCK: 'Luck',
};

export const STAT_LABELS: Record<StatKey, string> = {
  maxHp: 'Maximum HP',
  maxEssence: 'Maximum Essence',
  essenceRegen: 'Essence Regeneration',
  speed: 'Speed',
  dodge: 'Dodge',
  accuracy: 'Accuracy',
  critChance: 'Critical Chance',
  critMult: 'Critical Multiplier',
  physDamage: 'Physical Damage',
  spellPower: 'Spell Power',
  armor: 'Armour',
  resistBleed: 'Bleed Resistance',
  resistBlight: 'Blight Resistance',
  resistFire: 'Fire Resistance',
  resistFrost: 'Frost Resistance',
  resistShock: 'Shock Resistance',
  resistHoly: 'Holy Resistance',
  resistOccult: 'Occult Resistance',
  stressResist: 'Stress Resistance',
  injuryResist: 'Injury Resistance',
  deathblowResist: 'Deathblow Resistance',
  searchPower: 'Search Power',
  trapSense: 'Trap Sense',
  fleeChance: 'Flee Chance',
  lightBonus: 'Light',
  magicFind: 'Magic Find',
  goldFind: 'Gold Find',
  scrollSlots: 'Scroll Slots',
  xpGain: 'Experience Gain',
  damage: 'Damage',
  damageTaken: 'Damage Taken',
  lifesteal: 'Lifesteal',
  healingReceived: 'Healing Received',
  stressDealt: 'Stress Dealt',
  statusChance: 'Status Chance',
  ambushChance: 'Ambush Chance',
  priceMod: 'Shop Prices',
};

/** Stats whose flat value is in percent points (shown as "+5% Dodge"). */
const PERCENT_STATS: ReadonlySet<string> = new Set<StatKey>([
  'dodge',
  'accuracy',
  'critChance',
  'critMult',
  'physDamage',
  'spellPower',
  'resistBleed',
  'resistBlight',
  'resistFire',
  'resistFrost',
  'resistShock',
  'resistHoly',
  'resistOccult',
  'stressResist',
  'injuryResist',
  'deathblowResist',
  'fleeChance',
  'magicFind',
  'goldFind',
  'xpGain',
  'damage',
  'damageTaken',
  'lifesteal',
  'healingReceived',
  'stressDealt',
  'statusChance',
  'ambushChance',
  'priceMod',
]);

export function targetLabel(target: ModTarget): string {
  return (ATTRIBUTE_LABELS as Record<string, string>)[target] ?? (STAT_LABELS as Record<string, string>)[target] ?? target;
}

const num = (v: number): string => String(Math.round(Math.abs(v) * 100) / 100);

const LIGHT_TEXT: Record<string, string> = {
  radiant: 'radiant light',
  dim: 'dim light',
  shadowy: 'shadow',
  dark: 'darkness',
  pitch_black: 'pitch black',
};

export function describeCondition(when: ModCondition): string {
  const parts: string[] = [];
  if (when.damageTypes) parts.push(`with ${when.damageTypes.join('/')} damage`);
  if (when.versusTags) parts.push(`vs ${when.versusTags.join('/')}`);
  if (when.versusTiers) parts.push(`vs ${when.versusTiers.join('/')} enemies`);
  if (when.versusStatus) parts.push(`vs ${when.versusStatus === 'bleed' ? 'bleeding' : when.versusStatus} enemies`);
  if (when.weaponTypes) parts.push(`with ${when.weaponTypes.join('/')} skills`);
  if (when.skillTags) parts.push(`with ${when.skillTags.join('/')} skills and spells`);
  if (when.lightBands) parts.push(`in ${when.lightBands.map((b) => LIGHT_TEXT[b] ?? b).join(' or ')}`);
  if (when.selfStatus) parts.push(`while ${when.selfStatus === 'bleed' ? 'bleeding' : `affected by ${when.selfStatus}`}`);
  if (when.selfHpBelowPct !== undefined) parts.push(`while below ${when.selfHpBelowPct}% HP`);
  if (when.selfHpAbovePct !== undefined) parts.push(`while above ${when.selfHpAbovePct}% HP`);
  if (when.selfStressAtLeast !== undefined) parts.push(`at ${when.selfStressAtLeast}+ stress`);
  if (when.selfOnDeathsDoor !== undefined) parts.push(when.selfOnDeathsDoor ? "on Death's Door" : "when not on Death's Door");
  if (when.inCombat !== undefined) parts.push(when.inCombat ? 'in combat' : 'outside combat');
  return parts.join(', ');
}

/** "+2 Strength", "+5% Dodge", "8% increased Armour", "30% less Dodge in darkness". */
export function formatModifier(m: Modifier): string {
  const label = targetLabel(m.target);
  let text: string;
  if (m.kind === 'flat') {
    const sign = m.value < 0 ? '−' : '+';
    text = `${sign}${num(m.value)}${PERCENT_STATS.has(m.target) ? '%' : ''} ${label}`;
  } else if (m.kind === 'increased') {
    text = `${num(m.value)}% ${m.value < 0 ? 'reduced' : 'increased'} ${label}`;
  } else {
    text = `${num(m.value)}% ${m.value < 0 ? 'less' : 'more'} ${label}`;
  }
  if (m.when) {
    const cond = describeCondition(m.when);
    if (cond) text += ` ${cond}`;
  }
  return text;
}

/** One line per modifier, then one per trigger and skill (rules are described by their node text). */
export function formatBonus(bonus: Bonus): string[] {
  const lines = (bonus.modifiers ?? []).map(formatModifier);
  for (const t of bonus.triggers ?? []) {
    const chance = t.chance !== undefined && t.chance < 1 ? `${Math.round(t.chance * 100)}% chance ` : '';
    lines.push(`On ${t.on}: ${chance}${t.effects.map((e) => e.kind).join(', ')}`);
  }
  for (const s of bonus.skills ?? []) lines.push(`Grants skill: ${s}`);
  return lines;
}
