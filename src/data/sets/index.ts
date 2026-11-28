/**
 * Named sets and tag synergies (sim-items, GDD §7.4). Thresholds are cumulative: a hero with 5 `blood` items has
 * the 3- and the 5-bonus. Set pieces count distinct equipped bases of the set.
 */
import { TAGS } from '../ids';
import type { SetId, TagId } from '../ids';
import type { Bonus, Modifier, ModCondition, SetDef, SynergyDef } from '../../sim/types';

const flat = (target: Modifier['target'], value: number, when?: ModCondition): Modifier =>
  when ? { target, kind: 'flat', value, when } : { target, kind: 'flat', value };
const mods = (...modifiers: Modifier[]): Bonus => ({ modifiers });

const DARK: ModCondition = { lightBands: ['dark', 'pitch_black'] };

export const SET_DEFS: readonly SetDef[] = [
  {
    id: 'pale_bishop',
    name: 'Regalia of the Pale Bishop',
    pieces: ['holy_censer', 'rosary', 'medallion_of_saints', 'signet_ring'],
    bonuses: [
      { pieces: 2, description: '+2 Intellect, 10% increased spell power', bonus: mods(flat('INT', 2), flat('spellPower', 10)) },
      {
        pieces: 3,
        description: '20% increased holy damage, +10% occult resistance',
        bonus: mods(flat('damage', 20, { damageTypes: ['holy'] }), flat('resistOccult', 10)),
      },
      {
        pieces: 4,
        description: '25% more healing received, 15% increased spell power; casting a spell relieves 3 stress',
        bonus: {
          modifiers: [flat('healingReceived', 25), flat('spellPower', 15)],
          triggers: [{ on: 'spellCast', effects: [{ kind: 'stress', amount: -3, to: 'self' }] }],
        },
      },
    ],
  },
  {
    id: 'butchers_regalia',
    name: 'The Butcher’s Regalia',
    pieces: ['serrated_cleaver', 'executioner_axe', 'chain_gauntlets', 'blood_medallion', 'leather_greaves'],
    bonuses: [
      { pieces: 2, description: '+2 Strength, +10% status chance', bonus: mods(flat('STR', 2), flat('statusChance', 10)) },
      { pieces: 3, description: '20% increased physical damage, 3% lifesteal', bonus: mods(flat('physDamage', 20), flat('lifesteal', 3)) },
      {
        pieces: 4,
        description: 'Critical hits cause hemorrhage; kills heal 3% of max HP',
        bonus: {
          rules: ['crits_cause_hemorrhage'],
          triggers: [{ on: 'kill', effects: [{ kind: 'heal', amount: { min: 0, max: 0, pctMaxHp: 3, scale: 'none' }, to: 'self' }] }],
        },
      },
    ],
  },
  {
    id: 'nightstalker',
    name: 'Garb of the Nightstalker',
    pieces: ['stiletto', 'leather_hood', 'hunter_coat', 'hunter_boots'],
    bonuses: [
      { pieces: 2, description: '+2 Agility, +5 dodge', bonus: mods(flat('AGI', 2), flat('dodge', 5)) },
      {
        pieces: 3,
        description: '+5% critical chance; 25% increased damage in darkness',
        bonus: mods(flat('critChance', 5), flat('damage', 25, DARK)),
      },
      {
        pieces: 4,
        description: 'Cannot be surprised; darkness causes no stress; +30% critical multiplier in darkness',
        bonus: { modifiers: [flat('critMult', 30, DARK)], rules: ['cannot_be_surprised', 'ignore_darkness_stress'] },
      },
    ],
  },
];

export const SYNERGIES: readonly SynergyDef[] = [
  {
    tag: 'blood',
    name: 'Blood Communion',
    thresholds: [
      { count: 3, description: '6% lifesteal', bonus: mods(flat('lifesteal', 6)) },
      { count: 5, description: 'Critical hits cause hemorrhage', bonus: { rules: ['crits_cause_hemorrhage'] } },
    ],
  },
  {
    tag: 'holy',
    name: 'Sanctity',
    thresholds: [
      { count: 2, description: '+10% holy and occult resistance', bonus: mods(flat('resistHoly', 10), flat('resistOccult', 10)) },
      {
        count: 3,
        description: '20% increased damage against undead and eldritch things, +10% stress resistance',
        bonus: mods(flat('damage', 20, { versusTags: ['undead', 'eldritch'] }), flat('stressResist', 10)),
      },
      { count: 5, description: '+10% deathblow resistance', bonus: mods(flat('deathblowResist', 10)) },
    ],
  },
  {
    tag: 'silver',
    name: 'Silvered Hunt',
    thresholds: [
      { count: 2, description: '25% increased damage against beasts and undead', bonus: mods(flat('damage', 25, { versusTags: ['beast', 'undead'] })) },
      { count: 4, description: '+8% critical chance against vampires', bonus: mods(flat('critChance', 8, { versusTags: ['vampire'] })) },
    ],
  },
  {
    tag: 'bone',
    name: 'Ossuary Rites',
    thresholds: [
      { count: 2, description: '+10 max essence', bonus: mods(flat('maxEssence', 10)) },
      { count: 3, description: '+10% injury resistance, +5% deathblow resistance', bonus: mods(flat('injuryResist', 10), flat('deathblowResist', 5)) },
      {
        count: 5,
        description: 'Kills restore 5 essence',
        bonus: { triggers: [{ on: 'kill', effects: [{ kind: 'essence', amount: 5, to: 'self' }] }] },
      },
    ],
  },
  {
    tag: 'flame',
    name: 'Kindling',
    thresholds: [
      { count: 2, description: '15% increased fire damage, +5 light', bonus: mods(flat('damage', 15, { damageTypes: ['fire'] }), flat('lightBonus', 5)) },
      { count: 4, description: '+10% fire resistance, +10% status chance', bonus: mods(flat('resistFire', 10), flat('statusChance', 10)) },
    ],
  },
  {
    tag: 'frost',
    name: 'Rime',
    thresholds: [
      { count: 2, description: '15% increased frost damage, +15% frost resistance', bonus: mods(flat('damage', 15, { damageTypes: ['frost'] }), flat('resistFrost', 15)) },
      { count: 4, description: '5% reduced damage taken', bonus: mods(flat('damageTaken', -5)) },
    ],
  },
  {
    tag: 'storm',
    name: 'Tempest',
    thresholds: [
      { count: 2, description: '15% increased shock damage, +3 speed', bonus: mods(flat('damage', 15, { damageTypes: ['shock'] }), flat('speed', 3)) },
      { count: 4, description: '+5% critical chance with shock damage', bonus: mods(flat('critChance', 5, { damageTypes: ['shock'] })) },
    ],
  },
  {
    tag: 'void',
    name: 'Abyssal Gaze',
    thresholds: [
      { count: 2, description: '15% increased occult damage, 10% increased spell power', bonus: mods(flat('damage', 15, { damageTypes: ['occult'] }), flat('spellPower', 10)) },
      { count: 4, description: '+25% stress dealt, −10% stress resistance', bonus: mods(flat('stressDealt', 25), flat('stressResist', -10)) },
    ],
  },
  {
    tag: 'hunter',
    name: 'Hunter’s Instinct',
    thresholds: [
      { count: 2, description: '+5 accuracy, +3% critical chance', bonus: mods(flat('accuracy', 5), flat('critChance', 3)) },
      { count: 4, description: '20% increased damage against beasts, +10% flee chance', bonus: mods(flat('damage', 20, { versusTags: ['beast'] }), flat('fleeChance', 10)) },
    ],
  },
  {
    tag: 'iron',
    name: 'Iron Discipline',
    thresholds: [
      { count: 3, description: '+2 armour on every part, +10% injury resistance', bonus: mods(flat('armor', 2), flat('injuryResist', 10)) },
      { count: 5, description: '10% reduced damage taken, −5 speed', bonus: mods(flat('damageTaken', -10), flat('speed', -5)) },
    ],
  },
];

const SET_BY_ID = new Map<string, SetDef>(SET_DEFS.map((s) => [s.id, s]));
const SYNERGY_BY_TAG = new Map<string, SynergyDef>(SYNERGIES.map((s) => [s.tag, s]));

export function getSet(id: SetId): SetDef {
  const def = SET_BY_ID.get(id);
  if (!def) throw new Error(`unknown set: ${id}`);
  return def;
}

export function getSynergy(tag: TagId): SynergyDef {
  const def = SYNERGY_BY_TAG.get(tag);
  if (!def) throw new Error(`unknown synergy tag: ${tag}`);
  return def;
}

/** Every tag has a synergy (checked in tests). */
export const SYNERGY_TAGS: readonly TagId[] = TAGS;
