/**
 * Glossary entries generated from the game's own tables (ADR 0034), so their numbers and names never drift:
 * attributes (from the stat formulas), stats (labels, bases, clamps, attribute scaling), statuses, wounds,
 * traumas, afflictions, virtues, light bands, rarities and hireling classes. Only the one-line intro of each is
 * written here by hand.
 */
import {
  AFFLICTIONS,
  ATTRIBUTES,
  LIGHT_BAND_MIN,
  LIGHT_BANDS,
  RARITIES,
  STATUSES,
  STAT_KEYS,
  TRAUMAS,
  VIRTUES,
  WOUNDS,
} from '../ids';
import type { AttributeId, LightBand, Rarity, StatKey, StatusId, WoundId } from '../ids';
import { AFFLICTION_DEFS, LIMB_WOUND_EFFECTS, TRAUMA_DEFS, VIRTUE_DEFS, WOUND_DEFS, isPositiveTrauma } from '../body';
import { STATUS_DEFS } from '../skills/statuses';
import { HIRELING_CLASS_DEFS } from '../hirelings';
import { findItemBase } from '../items';
import { ATTRIBUTE_LABELS, STAT_LABELS, formatModifier, targetLabel } from '../tree/format';
import { ATTRIBUTE_SCALING, LIGHT_BAND_LABELS, LIGHT_MODIFIERS, STAT_BASE, STAT_CLAMPS } from '../../sim/stats/formulas';
import type { Bonus, ModTarget, Modifier } from '../../sim/types';
import { term } from './markup';
import type { GlossaryEntry } from './types';

// --- ids -------------------------------------------------------------------------------------------------------

/** camelCase → snake_case (`resistBleed` → `resist_bleed`, `eyeInjured` → `eye_injured`). */
export const snake = (s: string): string => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

export const attrTermId = (a: AttributeId): string => `attr_${a.toLowerCase()}`;
export const statTermId = (k: StatKey): string => `stat_${snake(k)}`;
export const statusTermId = (s: StatusId): string => `status_${s}`;
export const woundTermId = (w: WoundId): string => `wound_${snake(w)}`;
export const traumaTermId = (t: string): string => `trauma_${t}`;
export const afflictionTermId = (a: string): string => `affliction_${a}`;
export const virtueTermId = (v: string): string => `virtue_${v}`;
export const lightTermId = (b: LightBand): string => `light_${b}`;
export const rarityTermId = (r: Rarity): string => `rarity_${r}`;
export const hirelingTermId = (c: string): string => `hireling_${c}`;

const isAttr = (t: string): t is AttributeId => (ATTRIBUTES as readonly string[]).includes(t);
const isStat = (t: string): t is StatKey => (STAT_KEYS as readonly string[]).includes(t);

/** The glossary id of a modifier target (an attribute or a stat), or null. */
export function targetTermId(target: ModTarget | string): string | null {
  if (isAttr(target)) return attrTermId(target);
  if (isStat(target)) return statTermId(target);
  return null;
}

/** `formatModifier` with the stat or attribute it names marked up as a term. */
export function modifierMarkup(m: Modifier): string {
  const text = formatModifier(m);
  const id = targetTermId(m.target);
  const label = targetLabel(m.target);
  const at = text.indexOf(label);
  if (!id || at < 0) return text;
  return `${text.slice(0, at)}${term(id, label)}${text.slice(at + label.length)}`;
}

const bonusLines = (b: Bonus | undefined): string[] => (b?.modifiers ?? []).map(modifierMarkup);
const pctStat = (k: StatKey): boolean => formatModifier({ target: k, kind: 'flat', value: 1 }).startsWith('+1%');
const num = (v: number): string => String(Math.round(v * 100) / 100);

// --- attributes --------------------------------------------------------------------------------------------------

const ATTRIBUTE_INTRO: Record<AttributeId, string> = {
  STR: 'Raw might. Hits harder with weapons and lets you wield heavy arms and armour.',
  AGI: 'Quickness. More turns, more dodges, a better chance to flee and to slip past traps.',
  VIT: 'Toughness. More HP, a body that shrugs off bleeding, rot and injuries, and survives the last blow.',
  INT: 'Learning. Stronger spells, more essence, more {t:scroll_slots}; many scrolls ask for it.',
  WIL: 'Nerve. Holds back {t:stress}, makes a {t:virtues|virtue} likelier at the {t:resolve} test, refills essence.',
  PER: 'Sharp senses. Hits more often, finds weak spots and hidden things, sees traps and ambushes coming. Aims for heads.',
  LCK: 'Fortune. Better loot, more gold, a few more crits, kinder events.',
};

const ATTRIBUTE_EXTRA: Partial<Record<AttributeId, string>> = {
  INT: `+1 ${term('stat_scroll_slots', 'Scroll Slot')} per 4 points above 10`,
  PER: 'More head hits per point above 10',
};

function attributeEntry(a: AttributeId): GlossaryEntry {
  const lines = ATTRIBUTE_SCALING.filter((s) => s.attr === a).map((s) => {
    const pct = pctStat(s.stat) ? '%' : '';
    const sign = s.per < 0 ? '−' : '+';
    return `${sign}${num(Math.abs(s.per))}${pct} ${term(statTermId(s.stat), STAT_LABELS[s.stat])} per point${s.pivot === 10 ? ' above 10' : ''}`;
  });
  const extra = ATTRIBUTE_EXTRA[a];
  if (extra) lines.push(extra);
  return {
    id: attrTermId(a),
    title: ATTRIBUTE_LABELS[a],
    category: 'attributes',
    body: `${ATTRIBUTE_INTRO[a]}\n${lines.join('\n')}\nAttributes start at 10 and grow only from the {t:tree} and gear.`,
    see: ATTRIBUTE_SCALING.filter((s) => s.attr === a).map((s) => statTermId(s.stat)),
    aliases: [a],
  };
}

// --- stats -------------------------------------------------------------------------------------------------------

const STAT_INTRO: Record<StatKey, string> = {
  maxHp: 'Your life, split over the {t:body_parts|body parts}. At 0 on head or torso: {t:deaths_door}.',
  maxEssence: 'The pool spells and tomes are cast from.',
  essenceRegen: 'Essence regained at the start of each of your turns.',
  speed: 'How fast your {t:atb|turn gauge} fills: 100 is normal, 200 acts twice as often.',
  dodge: 'Lowers the enemy\'s chance to hit you, point for point against their {t:stat_accuracy|accuracy}.',
  accuracy: 'Added to every attack\'s chance to hit, against the target\'s {t:stat_dodge|dodge}. Hits are always between 5% and 95%.',
  critChance: 'Chance that a skill strikes critically for {t:stat_crit_mult|critical multiplier} damage. A crit taken costs you stress.',
  critMult: 'Damage of a critical hit, in percent: 150 is half again.',
  physDamage: 'Percent added to the damage of weapon skills.',
  spellPower: 'Percent added to the damage and healing of spells.',
  armor: 'Blunts physical blows on the part it covers: armour A stops A/(A+20) of the damage, at most 75%. Each piece covers its own parts (a helmet the head, a chest piece the torso and half the arms); this stat is added to EVERY part.',
  resistBleed: 'Less chance to start {t:status_bleed|bleeding} and less blood lost when you do.',
  resistBlight: 'Less chance to be {t:status_blight|blighted} and less rot damage.',
  resistFire: 'Cuts fire damage by its percent and guards against {t:status_burn|burning}.',
  resistFrost: 'Cuts frost damage by its percent and guards against {t:status_frostbite|frostbite}.',
  resistShock: 'Cuts shock damage by its percent and guards against being {t:status_shocked|shocked}.',
  resistHoly: 'Cuts holy damage by its percent.',
  resistOccult: 'Cuts occult damage by its percent.',
  stressResist: 'Percent less {t:stress} from every source.',
  injuryResist: 'Percent points off every chance of a lasting {t:wounds|wound}: fractures, concussions, hurt eyes.',
  deathblowResist: 'Your chance to survive a blow while at {t:deaths_door}.',
  searchPower: 'Finds more in curios and hidden places, and spots mimics.',
  trapSense: 'Spots traps before you walk into them and helps to disarm them.',
  fleeChance: 'Chance that a {t:flee|flight} from a fight succeeds.',
  lightBonus: 'Added to the torch\'s {t:light} for every purpose: a lantern or a held torch keeps you a band brighter.',
  magicFind: 'Percent better {t:rarity} of the loot you find.',
  goldFind: 'Percent more gold found.',
  scrollSlots: 'How many scrolls and tomes you can have prepared: see {t:scroll_slots}.',
  xpGain: 'Percent more {t:xp|experience} from everything.',
  damage: 'Percent added to ALL damage you deal, weapon and spell.',
  damageTaken: 'Percent more (or less, below 0) damage you take.',
  lifesteal: 'Percent of the HP damage you deal that heals you.',
  healingReceived: 'Percent more (or less) healing from every source.',
  stressDealt: 'Percent more stress your attacks put on others.',
  statusChance: 'Added to the chance of the statuses you inflict.',
  ambushChance: 'Percent points on the chance of being {t:ambush|ambushed}.',
  priceMod: 'Percent on what shops charge you.',
};

function statEntry(k: StatKey): GlossaryEntry {
  const lines: string[] = [STAT_INTRO[k]];
  const base = STAT_BASE[k];
  const from = ATTRIBUTE_SCALING.filter((s) => s.stat === k).map((s) => `${term(attrTermId(s.attr), ATTRIBUTE_LABELS[s.attr])} ${s.per < 0 ? '−' : '+'}${num(Math.abs(s.per))}${pctStat(k) ? '%' : ''} per point${s.pivot === 10 ? ' above 10' : ''}`);
  if (k === 'scrollSlots') from.push(`${term('attr_int', 'Intellect')} +1 per 4 points above 10`);
  if (base !== undefined) lines.push(`Base ${base}${pctStat(k) ? '%' : ''}.`);
  if (from.length) lines.push(`From ${from.join('; ')}.`);
  const clamp = STAT_CLAMPS[k];
  if (clamp && Number.isFinite(clamp[1]) && clamp[1] < 100 && pctStat(k)) lines.push(`Never above ${clamp[1]}%.`);
  const resist = /^resist[A-Z]/.test(k);
  return {
    id: statTermId(k),
    // the stat's label, except where it would read like a concept of its own ('Light')
    title: k === 'lightBonus' ? 'Light Bonus' : STAT_LABELS[k],
    category: resist ? 'resistances' : 'stats',
    body: lines.join('\n'),
    see: ATTRIBUTE_SCALING.filter((s) => s.stat === k).map((s) => attrTermId(s.attr)),
    aliases: [k],
  };
}

// --- statuses, wounds, the mind ------------------------------------------------------------------------------------

function statusEntry(id: StatusId): GlossaryEntry {
  const def = STATUS_DEFS.find((d) => d.id === id);
  if (!def) throw new Error(`glossary: no status def ${id}`);
  const lines = [def.description, ...bonusLines(def.bonus)];
  if (def.tickStress) lines.push(`+${def.tickStress} {t:stress} each turn.`);
  if (def.resist) lines.push(`Resisted by ${term(statTermId(`resist${def.resist[0]?.toUpperCase()}${def.resist.slice(1)}` as StatKey))}.`);
  if (def.persistent) lines.push('Stays on you after the fight until it runs out or is treated.');
  if (def.maxStacks > 1) lines.push(`Stacks up to ${def.maxStacks} times.`);
  return { id: statusTermId(id), title: def.name, category: 'statuses', body: lines.join('\n'), aliases: [id, def.positive ? 'buff' : 'debuff'] };
}

const itemName = (id: string): string => findItemBase(id)?.name ?? id.replace(/_/g, ' ');

function woundEntry(id: WoundId): GlossaryEntry {
  const def = WOUND_DEFS[id];
  const lines = [def.description, ...bonusLines(def.bonus)];
  if (id === 'fracture' || id === 'mangled' || id === 'severed') {
    const limb = LIMB_WOUND_EFFECTS[id];
    lines.push(`On an arm: ${limb.arm.map(modifierMarkup).join(', ')}.`);
    lines.push(`On a leg: ${limb.leg.map(modifierMarkup).join(', ')}.`);
  }
  if (def.treatedBy.length) lines.push(`Treat with: ${def.treatedBy.map(itemName).join(', ')}.`);
  if (def.surgeonCost) lines.push(`The Surgeon mends it for ${def.surgeonCost} gold.`);
  if (def.infectsAfterRooms > 0) lines.push(`Untreated for ${def.infectsAfterRooms} rooms, it turns to {t:wound_infection|infection}.`);
  return { id: woundTermId(id), title: def.name, category: 'wounds', body: lines.join('\n'), see: ['wounds'], aliases: [id] };
}

function traumaEntry(id: (typeof TRAUMAS)[number]): GlossaryEntry {
  const def = TRAUMA_DEFS[id];
  const kind = isPositiveTrauma(id) ? 'A good {t:traumas|trauma}' : 'A {t:traumas|trauma}';
  const lines = [def.description, ...bonusLines(def.bonus), `${kind}: lasts between expeditions. The Chapel of Ash cures it for ${def.cureCost} gold.`];
  return { id: traumaTermId(id), title: def.name, category: 'traumas', body: lines.join('\n'), see: ['traumas'], aliases: [isPositiveTrauma(id) ? 'positive' : 'negative'] };
}

const ACT_OUT: Record<string, string> = {
  skipTurn: 'loses turns',
  randomSkill: 'uses the wrong skill',
  attackSelf: 'hurts itself',
  flee: 'tries to run',
  refuseHeal: 'refuses healing',
  refuseItem: 'refuses items',
};

function afflictionEntry(id: (typeof AFFLICTIONS)[number]): GlossaryEntry {
  const def = AFFLICTION_DEFS[id];
  const acts = def.actOut.map((a) => ACT_OUT[a] ?? a).join(', ');
  const lines = [def.description, ...bonusLines(def.bonus), `Ignores your {t:tactics} ${Math.round(def.actOutChance * 100)}% of turns: ${acts}.`, `+${def.stressPerTurn} {t:stress} each turn.`];
  return { id: afflictionTermId(id), title: def.name, category: 'afflictions', body: lines.join('\n'), see: ['afflictions', 'resolve'] };
}

function virtueEntry(id: (typeof VIRTUES)[number]): GlossaryEntry {
  const def = VIRTUE_DEFS[id];
  const lines = [def.description, ...bonusLines(def.bonus), `Sheds ${def.stressHeal} {t:stress} at once.`];
  return { id: virtueTermId(id), title: def.name, category: 'virtues', body: lines.join('\n'), see: ['virtues', 'resolve'] };
}

// --- light, rarity, hirelings ----------------------------------------------------------------------------------------

function lightEntry(b: LightBand): GlossaryEntry {
  const i = LIGHT_BANDS.indexOf(b);
  const upper = i > 0 ? LIGHT_BAND_MIN[LIGHT_BANDS[i - 1] as LightBand] - 1 : 100;
  const range = b === 'pitch_black' ? 'Light 0: the torch is out.' : `Light ${LIGHT_BAND_MIN[b]}–${upper}.`;
  const mods = LIGHT_MODIFIERS[b].map(modifierMarkup);
  const lines = [range, mods.length ? mods.join(', ') + '.' : 'No change to your stats.'];
  if (i >= 2) lines.push('More stress and stronger enemies, better loot.');
  return { id: lightTermId(b), title: LIGHT_BAND_LABELS[b], category: 'expedition', body: `${lines.join('\n')}\nSee {t:light}.`, see: ['light'] };
}

const RARITY_TEXT: Record<Rarity, [string, string]> = {
  common: ['Common', 'No {t:affixes}: only what the base gives.'],
  magic: ['Magic', 'One or two {t:affixes}.'],
  rare: ['Rare', 'Three or four {t:affixes}.'],
  cursed: ['Cursed', 'Two strong {t:affixes} and a curse that costs you something. Not for the faint.'],
  relic: ['Relic', 'A named unique with fixed powers, some of them rules of their own. Sturdy: it wears slowly.'],
};

function rarityEntry(r: Rarity): GlossaryEntry {
  const [title, text] = RARITY_TEXT[r];
  return { id: rarityTermId(r), title, category: 'items', body: `${text}\nSee {t:rarity}.`, see: ['rarity'] };
}

function hirelingEntries(): GlossaryEntry[] {
  return HIRELING_CLASS_DEFS.map((c) => ({
    id: hirelingTermId(c.id),
    title: c.name,
    category: 'village' as const,
    body: `${c.description}\n${c.role}\nStands in the ${c.line === 'front' ? 'front ({t:ranks} 1–2)' : 'back ({t:ranks} 3–4)'}. Fee ${c.fee}, wage ${c.wage} at level 1.\nA {t:hireling}.`,
    see: ['hireling', 'company'],
  }));
}

/** Every generated entry. */
export function generatedEntries(): GlossaryEntry[] {
  return [
    ...ATTRIBUTES.map(attributeEntry),
    ...STAT_KEYS.map(statEntry),
    ...STATUSES.map(statusEntry),
    ...WOUNDS.map(woundEntry),
    ...AFFLICTIONS.map(afflictionEntry),
    ...VIRTUES.map(virtueEntry),
    ...TRAUMAS.map(traumaEntry),
    ...LIGHT_BANDS.map(lightEntry),
    ...RARITIES.map(rarityEntry),
    ...hirelingEntries(),
  ];
}
