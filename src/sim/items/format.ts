/**
 * Human-readable modifier lines for tooltips (describeItem, set / synergy descriptions in the UI).
 */
import { ATTRIBUTES } from '../../data/ids';
import type { AttributeId, StatKey } from '../../data/ids';
import type { Effect, ModCondition, Modifier, ModTarget, TriggeredEffect, TriggerEvent } from '../types';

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

const TRIGGER_WORDS: Partial<Record<TriggerEvent, string>> = {
  combatStart: 'At the start of a fight',
  turnStart: 'At the start of your turn',
  hit: 'On hit',
  crit: 'On a critical hit',
  kill: 'On a kill',
  hitTaken: 'When hit',
  critTaken: 'When critically hit',
  dodge: 'On a dodge',
  block: 'On a block',
  spellCast: 'When you cast a spell',
  corpseCreated: 'When a corpse falls',
  roomEntered: 'On entering a room',
  deathsDoor: "At Death's Door",
  dismember: 'On a dismemberment',
  goreSeen: 'When gore is seen',
  woundTaken: 'When wounded',
  afflicted: 'When afflicted',
  virtuous: 'When virtuous',
};

function amountText(a: { min: number; max: number }): string {
  return a.min === a.max ? `${a.min}` : `${a.min}–${a.max}`;
}

/** One effect as a short phrase ("stun the target 1 turn", "restore 4 essence"). */
export function effectText(e: Effect): string {
  const who = e.to === 'self' ? 'yourself' : 'the target';
  switch (e.kind) {
    case 'status':
      return `${e.to === 'self' ? 'gain' : 'inflict'} ${e.severity === 'heavy' ? 'heavy ' : ''}${e.status}${e.duration > 0 ? ` (${e.duration} turn${e.duration === 1 ? '' : 's'})` : ''}`;
    case 'heal':
      return `heal ${amountText(e.amount)}`;
    case 'essence':
      return `${e.amount < 0 ? 'lose' : 'restore'} ${Math.abs(e.amount)} essence`;
    case 'stress':
      return e.amount < 0 ? `relieve ${-e.amount} stress` : `${e.to === 'self' ? 'gain' : 'deal'} ${e.amount} stress`;
    case 'gauge':
      return e.amount < 0 ? `stagger ${who}` : `hasten ${who}`;
    case 'move':
      return e.ranks < 0 ? `pull ${who} ${-e.ranks} rank${e.ranks === -1 ? '' : 's'} forward` : `push ${who} ${e.ranks} rank${e.ranks === 1 ? '' : 's'} back`;
    case 'damage':
      return `deal ${amountText(e.amount)} ${e.damageType === 'weapon' ? '' : `${e.damageType} `}damage`;
    case 'light':
      return `${e.amount < 0 ? 'dim' : 'brighten'} the light by ${Math.abs(e.amount)}`;
    // post-MVP item durability (ADR 0031)
    case 'wearGear':
      return `wear ${e.what === 'weapon' ? 'the weapon' : 'the armour'} by ${e.amount}`;
    case 'repairGear':
      return `restore ${e.pct}% of an item's durability`;
    default:
      return e.kind;
  }
}

/** "On a critical hit: 40% chance to inflict stun (1 turn)". */
export function formatTrigger(t: TriggeredEffect): string {
  const head = TRIGGER_WORDS[t.on] ?? `On ${t.on}`;
  const chance = t.chance !== undefined && t.chance < 1 ? `${Math.round(t.chance * 100)}% chance to ` : '';
  return `${head}${conditionText(t.when)}: ${chance}${t.effects.map(effectText).join(', ')}`;
}
