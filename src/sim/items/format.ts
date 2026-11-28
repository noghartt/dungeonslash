/**
 * Human-readable modifier lines for tooltips (describeItem, set / synergy descriptions in the UI).
 */
import { ATTRIBUTES } from '../../data/ids';
import type { AttributeId, StatKey } from '../../data/ids';
import type { ModCondition, Modifier, ModTarget } from '../types';

const ATTRIBUTE_NAMES: Record<AttributeId, string> = {
  STR: 'Strength',
  AGI: 'Agility',
  VIT: 'Vitality',
  INT: 'Intellect',
  WIL: 'Willpower',
  PER: 'Perception',
  LCK: 'Luck',
};

/** Display names of stats; `pct` = the value is in percent points. */
export const STAT_LABELS: Record<StatKey, { label: string; pct: boolean }> = {
  maxHp: { label: 'maximum health', pct: false },
  maxEssence: { label: 'maximum essence', pct: false },
  essenceRegen: { label: 'essence per turn', pct: false },
  speed: { label: 'speed', pct: false },
  dodge: { label: 'dodge', pct: true },
  accuracy: { label: 'accuracy', pct: true },
  critChance: { label: 'critical chance', pct: true },
  critMult: { label: 'critical multiplier', pct: true },
  physDamage: { label: 'physical damage', pct: true },
  spellPower: { label: 'spell power', pct: true },
  armor: { label: 'armour', pct: false },
  resistBleed: { label: 'bleed resistance', pct: true },
  resistBlight: { label: 'blight resistance', pct: true },
  resistFire: { label: 'fire resistance', pct: true },
  resistFrost: { label: 'frost resistance', pct: true },
  resistShock: { label: 'shock resistance', pct: true },
  resistHoly: { label: 'holy resistance', pct: true },
  resistOccult: { label: 'occult resistance', pct: true },
  stressResist: { label: 'stress resistance', pct: true },
  injuryResist: { label: 'injury resistance', pct: true },
  deathblowResist: { label: 'deathblow resistance', pct: true },
  searchPower: { label: 'search power', pct: false },
  trapSense: { label: 'trap sense', pct: false },
  fleeChance: { label: 'flee chance', pct: true },
  lightBonus: { label: 'light', pct: false },
  magicFind: { label: 'magic find', pct: true },
  goldFind: { label: 'gold find', pct: true },
  scrollSlots: { label: 'scroll slots', pct: false },
  xpGain: { label: 'experience gained', pct: true },
  damage: { label: 'damage', pct: true },
  damageTaken: { label: 'damage taken', pct: true },
  lifesteal: { label: 'lifesteal', pct: true },
  healingReceived: { label: 'healing received', pct: true },
  stressDealt: { label: 'stress dealt', pct: true },
  statusChance: { label: 'status chance', pct: true },
  ambushChance: { label: 'ambush chance', pct: true },
  priceMod: { label: 'shop prices', pct: true },
};

export function targetLabel(target: ModTarget): { label: string; pct: boolean } {
  if ((ATTRIBUTES as readonly string[]).includes(target)) return { label: ATTRIBUTE_NAMES[target as AttributeId], pct: false };
  return STAT_LABELS[target as StatKey];
}

const BAND_NAMES = { radiant: 'radiant light', dim: 'dim light', shadowy: 'shadow', dark: 'darkness', pitch_black: 'pitch black' } as const;

export function conditionText(when: ModCondition | undefined): string {
  if (!when) return '';
  const parts: string[] = [];
  if (when.damageTypes?.length) parts.push(`with ${when.damageTypes.join(' / ')}`);
  if (when.versusTags?.length) parts.push(`against ${when.versusTags.join(', ')}`);
  if (when.versusTiers?.length) parts.push(`against ${when.versusTiers.join(' and ')} foes`);
  if (when.versusStatus) parts.push(`against ${when.versusStatus} targets`);
  if (when.weaponTypes?.length) parts.push(`with ${when.weaponTypes.join(' / ')} skills`);
  if (when.skillTags?.length) parts.push(`with ${when.skillTags.join(' / ')} skills`);
  if (when.lightBands?.length) parts.push(`in ${when.lightBands.map((b) => BAND_NAMES[b]).join(' or ')}`);
  if (when.selfStatus) parts.push(`while ${when.selfStatus}`);
  if (when.selfHpBelowPct !== undefined) parts.push(`below ${when.selfHpBelowPct}% health`);
  if (when.selfHpAbovePct !== undefined) parts.push(`above ${when.selfHpAbovePct}% health`);
  if (when.selfStressAtLeast !== undefined) parts.push(`at ${when.selfStressAtLeast}+ stress`);
  if (when.selfOnDeathsDoor) parts.push("at Death's Door");
  if (when.inCombat === true) parts.push('in combat');
  if (when.inCombat === false) parts.push('outside combat');
  return parts.length ? ` ${parts.join(', ')}` : '';
}

/** "+5% critical chance", "12% increased maximum health", "−3 speed", "+20% damage against undead". */
export function formatModifier(mod: Modifier): string {
  const { label, pct } = targetLabel(mod.target);
  const cond = conditionText(mod.when);
  const abs = Math.abs(mod.value);
  if (mod.kind === 'flat') {
    const sign = mod.value < 0 ? '−' : '+';
    return `${sign}${abs}${pct ? '%' : ''} ${label}${cond}`;
  }
  const word = mod.kind === 'increased' ? (mod.value < 0 ? 'reduced' : 'increased') : mod.value < 0 ? 'less' : 'more';
  return `${abs}% ${word} ${label}${cond}`;
}
