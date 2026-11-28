/**
 * Passive tree CONTENT: what each sector, cluster, notable and keystone grants. The geometry (positions, links)
 * is generated from this in ./layout.ts. Owner: sim-character. See docs/systems/character.md §Tree.
 *
 * Sector order is clockwise from north. Each sector: two attributes (travel nodes), cluster A (5 smalls + 1
 * notable), cluster B (4 smalls + 2 notables), 1–2 keystones. Between neighbouring sectors a lateral bridge of
 * 2 smalls + 1 notable.
 */
import type { AttributeId, OriginId, RuleFlagId, StatKey } from '../ids';
import type { Bonus, ModCondition, Modifier, TriggeredEffect } from '../../sim/types';

type Target = AttributeId | StatKey;
const flat = (target: Target, value: number, when?: ModCondition): Modifier => (when ? { target, kind: 'flat', value, when } : { target, kind: 'flat', value });
const inc = (target: Target, value: number, when?: ModCondition): Modifier =>
  when ? { target, kind: 'increased', value, when } : { target, kind: 'increased', value };
const more = (target: Target, value: number, when?: ModCondition): Modifier => (when ? { target, kind: 'more', value, when } : { target, kind: 'more', value });

const DARK: ModCondition = { lightBands: ['dark', 'pitch_black'] };
const GLOOM: ModCondition = { lightBands: ['shadowy', 'dark', 'pitch_black'] };

export interface SmallSpec {
  name: string;
  mods: Modifier[];
  icon?: string;
}

export interface NotableSpec {
  id: string;
  name: string;
  /** Flavour line; the modifier lines are appended automatically. */
  flavour: string;
  bonus: Bonus;
  icon?: string;
}

export interface KeystoneSpec {
  /** Node id; also the rule flag in `bonus.rules`. */
  id: RuleFlagId;
  name: string;
  flavour: string;
  /** Rule text (what the flag does), shown before the modifier lines. */
  rule: string;
  /** Rule flags granted; the first is the keystone's own. */
  rules: RuleFlagId[];
  modifiers?: Modifier[];
  triggers?: TriggeredEffect[];
}

export interface SectorSpec {
  key: string;
  /** Degrees, screen coordinates (−90 = north, 0 = east, +y south). */
  angle: number;
  origin?: OriginId;
  attrs: [AttributeId, AttributeId];
  clusterA: { key: string; smalls: [SmallSpec, SmallSpec, SmallSpec, SmallSpec, SmallSpec]; notable: NotableSpec };
  clusterB: { key: string; smalls: [SmallSpec, SmallSpec, SmallSpec, SmallSpec]; notables: [NotableSpec, NotableSpec] };
  keystones: [KeystoneSpec] | [KeystoneSpec, KeystoneSpec];
}

export interface BridgeSpec {
  /** Between SECTORS[i] and SECTORS[i + 1] (cyclic). */
  notable: NotableSpec;
}

const s = (name: string, ...mods: Modifier[]): SmallSpec => ({ name, mods });
const attr = (a: AttributeId): SmallSpec => s(ATTR_NAME[a], flat(a, 2));
const ATTR_NAME: Record<AttributeId, string> = {
  STR: 'Strength',
  AGI: 'Agility',
  VIT: 'Vitality',
  INT: 'Intellect',
  WIL: 'Willpower',
  PER: 'Perception',
  LCK: 'Luck',
};
const n = (id: string, name: string, flavour: string, ...modifiers: Modifier[]): NotableSpec => ({ id, name, flavour, bonus: { modifiers } });

export const SECTORS: SectorSpec[] = [
  {
    key: 'n',
    angle: -90,
    origin: 'templar',
    attrs: ['STR', 'VIT'],
    clusterA: {
      key: 'bulwark',
      smalls: [s('Iron Skin', inc('armor', 8)), s('Thick Blood', inc('maxHp', 5)), attr('STR'), s('Hardy', flat('injuryResist', 5)), attr('VIT')],
      notable: n('bastion_of_iron', 'Bastion of Iron', "The order's walls fell. Its knights did not.", inc('armor', 20), inc('maxHp', 8), flat('injuryResist', 8)),
    },
    clusterB: {
      key: 'crusade',
      smalls: [s('Zeal', flat('physDamage', 6)), s('Holy Ward', flat('resistHoly', 8)), s("Crusader's Vigour", inc('maxHp', 4)), s('Shield Discipline', inc('armor', 6))],
      notables: [
        n('oath_of_the_pyre', 'Oath of the Pyre', 'Burn the dead. Burn them twice.', flat('physDamage', 12), flat('resistFire', 15), inc('damage', 10, { versusTags: ['undead', 'vampire'] })),
        n('unbroken_line', 'Unbroken Line', 'Where the line holds, the dark does not pass.', flat('deathblowResist', 10), inc('armor', 15), flat('stressResist', 8)),
      ],
    },
    keystones: [
      {
        id: 'iron_flesh',
        name: 'Iron Flesh',
        flavour: 'Sinew like chain, bone like iron.',
        rule: 'Your limbs cannot be severed.',
        rules: ['iron_flesh'],
        modifiers: [more('dodge', -30), flat('injuryResist', 20), inc('armor', 15)],
      },
      {
        id: 'unflinching',
        name: 'Unflinching',
        flavour: 'You do not duck. You do not blink.',
        rule: 'You cannot be surprised (no ambushes) and you cannot dodge.',
        rules: ['unflinching', 'cannot_be_surprised'],
        modifiers: [more('dodge', -100), inc('armor', 40), flat('injuryResist', 10), flat('stressResist', 5)],
      },
    ],
  },
  {
    key: 'ne',
    angle: -45,
    attrs: ['STR', 'AGI'],
    clusterA: {
      key: 'butchery',
      smalls: [
        s("Butcher's Edge", flat('physDamage', 6)),
        attr('AGI'),
        s('Rending', flat('statusChance', 4)),
        attr('STR'),
        s('Hack and Saw', inc('damage', 6, { weaponTypes: ['axe', 'cleaver'] })),
      ],
      notable: n('red_harvest', 'Red Harvest', 'Every cut a furrow, every furrow a crop.', flat('statusChance', 10), flat('lifesteal', 2), flat('physDamage', 10)),
    },
    clusterB: {
      key: 'abattoir',
      smalls: [s('Meat Hooks', flat('physDamage', 6)), s('Cleaver Rhythm', inc('speed', 3)), s('Blood Spatter', flat('resistBleed', 10)), attr('STR')],
      notables: [
        n('the_dismemberer', 'The Dismemberer', 'Joints are only suggestions.', flat('critMult', 25), inc('damage', 15, { weaponTypes: ['axe', 'cleaver', 'greatsword'] })),
        n('slaughterhouse_floor', 'Slaughterhouse Floor', 'You have stood ankle-deep in worse.', flat('stressResist', 10), flat('lifesteal', 3), flat('resistBleed', 15)),
      ],
    },
    keystones: [
      {
        id: 'berserker_heart',
        name: 'Berserker Heart',
        flavour: 'The heart beats louder than fear.',
        rule: 'You cannot flee or defend.',
        rules: ['berserker_heart'],
        modifiers: [more('damage', 25, { selfHpBelowPct: 50 }), inc('speed', 10), flat('stressResist', -10)],
      },
    ],
  },
  {
    key: 'e',
    angle: 0,
    origin: 'hunter',
    attrs: ['AGI', 'PER'],
    clusterA: {
      key: 'marksman',
      smalls: [s('Keen Sight', flat('accuracy', 5)), attr('AGI'), s('Fleet', flat('dodge', 3)), attr('PER'), s('Precision', flat('critChance', 2))],
      notable: n('deadeye', 'Deadeye', 'One breath, one ball, one fewer beast.', flat('accuracy', 12), flat('critChance', 5), flat('critMult', 15)),
    },
    clusterB: {
      key: 'predator',
      smalls: [
        s('Stalker', inc('speed', 4)),
        s('Quicksilver Rounds', inc('damage', 10, { weaponTypes: ['firearm'] })),
        s('Trap Lore', flat('trapSense', 3)),
        s("Hunter's Pace", flat('dodge', 3)),
      ],
      notables: [
        n('beast_slayer', 'Beast Slayer', 'Fur, fang and the man beneath.', inc('damage', 20, { versusTags: ['beast', 'vampire'] }), flat('resistBlight', 10)),
        n('blood_trail', 'Blood Trail', 'Follow the red; it always ends in a carcass.', flat('critChance', 6, { versusStatus: 'bleed' }), flat('accuracy', 8, { versusStatus: 'marked' }), inc('speed', 5)),
      ],
    },
    keystones: [
      {
        id: 'glass_cannon',
        name: 'Glass Cannon',
        flavour: 'Strike first. There will be no second.',
        rule: 'You deal far more damage and take far more.',
        rules: ['glass_cannon'],
        modifiers: [more('damage', 40), flat('damageTaken', 40), more('maxHp', -20)],
      },
    ],
  },
  {
    key: 'se',
    angle: 45,
    attrs: ['AGI', 'INT'],
    clusterA: {
      key: 'nightstalker',
      smalls: [s('Shadowstep', flat('dodge', 3)), attr('INT'), s('Quiet Feet', flat('ambushChance', -5)), attr('AGI'), s('Dark Adapted', flat('accuracy', 6, DARK))],
      notable: n('veil_of_night', 'Veil of Night', 'Where the light ends, you begin.', flat('dodge', 10, GLOOM), inc('speed', 6), flat('ambushChance', -10)),
    },
    clusterB: {
      key: 'umbral',
      smalls: [s('Venom Lore', flat('resistBlight', 10)), s('Umbral Edge', flat('critChance', 2)), s('Night Eyes', flat('trapSense', 3)), s('Gloom Weaver', flat('spellPower', 6))],
      notables: [
        n('cutthroat', 'Cutthroat', 'A whisper, a sting, a gurgle.', flat('critMult', 25), flat('critChance', 8, { weaponTypes: ['dagger'] })),
        n('umbral_rite', 'Umbral Rite', 'Speak to the dark in its own tongue.', flat('spellPower', 15, { skillTags: ['void'] }), flat('resistOccult', 10), inc('speed', 4)),
      ],
    },
    keystones: [
      {
        id: 'night_hunter',
        name: 'Night Hunter',
        flavour: 'The torch is for prey.',
        rule: 'Darkness causes you no stress.',
        rules: ['night_hunter', 'ignore_darkness_stress'],
        modifiers: [more('damage', 20, GLOOM), flat('critChance', 10, DARK), flat('lightBonus', -15)],
      },
    ],
  },
  {
    key: 's',
    angle: 90,
    origin: 'occultist',
    attrs: ['INT', 'WIL'],
    clusterA: {
      key: 'occult',
      smalls: [s('Arcane Reserves', flat('maxEssence', 8)), attr('INT'), s('Whispered Rites', flat('spellPower', 6)), attr('WIL'), s('Ritual Breath', flat('essenceRegen', 0.5))],
      notable: n('the_black_library', 'The Black Library', 'Every margin annotated in someone else’s blood.', flat('scrollSlots', 1), flat('spellPower', 12), inc('maxEssence', 10)),
    },
    clusterB: {
      key: 'abyss',
      smalls: [s('Abyssal Gaze', flat('resistOccult', 10)), s('Iron Mind', flat('stressResist', 5)), s('Deep Wells', flat('maxEssence', 8)), s('Stargazer', flat('spellPower', 6))],
      notables: [
        n('voice_from_below', 'Voice from Below', 'It speaks only when you are close to breaking.', flat('spellPower', 20, { selfStressAtLeast: 100 }), flat('stressDealt', 15)),
        n('cartographer_of_stars', 'Cartographer of Stars', 'The heavens are a map of the crypt above.', flat('scrollSlots', 1), flat('essenceRegen', 1), flat('INT', 3)),
      ],
    },
    keystones: [
      {
        id: 'eldritch_sight',
        name: 'Eldritch Sight',
        flavour: 'Close your eyes. See.',
        rule: 'Blindness is ignored (spells need no sight, no Blind penalty). Your Perception equals your Intellect.',
        rules: ['eldritch_sight'],
        modifiers: [flat('stressResist', -10), flat('resistOccult', 10)],
      },
    ],
  },
  {
    key: 'sw',
    angle: 135,
    attrs: ['INT', 'VIT'],
    clusterA: {
      key: 'sanguine',
      smalls: [s('Leech', flat('lifesteal', 1)), attr('INT'), s('Haemal Flow', inc('maxHp', 4)), attr('VIT'), s('Crimson Script', flat('spellPower', 8, { skillTags: ['blood'] }))],
      notable: n('sanguine_communion', 'Sanguine Communion', 'Drink, and be drunk from.', flat('lifesteal', 3), flat('healingReceived', 15), flat('spellPower', 10, { skillTags: ['blood'] })),
    },
    clusterB: {
      key: 'ossuary',
      smalls: [s('Marrow', flat('resistBlight', 8)), s('Bone Ward', inc('armor', 6)), s('Grave Chill', flat('resistFrost', 10)), s('Corpse Lore', flat('spellPower', 6, { skillTags: ['bone'] }))],
      notables: [
        n('choir_of_the_ossuary', 'Choir of the Ossuary', 'The skulls sing along.', flat('spellPower', 15, { skillTags: ['bone'] }), flat('stressResist', 8), flat('resistOccult', 8)),
        {
          id: 'feast_of_crows',
          name: 'Feast of Crows',
          flavour: 'Nothing is wasted.',
          bonus: {
            modifiers: [flat('healingReceived', 10)],
            triggers: [{ on: 'kill', chance: 0.5, effects: [{ kind: 'heal', to: 'self', amount: { min: 0, max: 0, pctMaxHp: 3, scale: 'none' } }] }],
          },
        },
      ],
    },
    keystones: [
      {
        id: 'blood_magic',
        name: 'Blood Magic',
        flavour: 'Ink is for cowards.',
        rule: 'Spells and tomes cost HP (from the torso) instead of essence. You have no essence.',
        rules: ['blood_magic'],
        modifiers: [more('maxEssence', -100), more('essenceRegen', -100), inc('maxHp', 15), flat('spellPower', 10)],
      },
      {
        id: 'ghoul_hunger',
        name: 'Ghoul Hunger',
        flavour: 'Warm meat mends warm meat.',
        rule: 'When you kill an enemy that leaves a corpse, you devour it and heal 8% of your max HP. Other healing is weaker.',
        rules: ['ghoul_hunger'],
        modifiers: [flat('healingReceived', -40), flat('resistBlight', 20)],
        triggers: [{ on: 'kill', effects: [{ kind: 'consumeCorpse' }, { kind: 'heal', to: 'self', amount: { min: 0, max: 0, pctMaxHp: 8, scale: 'none' } }] }],
      },
    ],
  },
  {
    key: 'w',
    angle: 180,
    origin: 'gravedigger',
    attrs: ['PER', 'LCK'],
    clusterA: {
      key: 'grave',
      smalls: [s('Grave Robber', flat('goldFind', 8)), attr('PER'), s('Searching Hands', flat('searchPower', 2)), attr('LCK'), s('Coffin Sense', flat('trapSense', 2))],
      notable: n('resurrection_man', 'Resurrection Man', 'The dead do not need their rings.', flat('magicFind', 15), flat('goldFind', 15), flat('searchPower', 3)),
    },
    clusterB: {
      key: 'lantern',
      smalls: [s('Lamplighter', flat('lightBonus', 4)), s('Wick Trimmer', flat('lightBonus', 4)), attr('LCK'), s('Watchful', flat('ambushChance', -5))],
      notables: [
        n('keeper_of_the_flame', 'Keeper of the Flame', 'The little flame is the last friend.', flat('lightBonus', 10), flat('resistFire', 15), flat('stressResist', 5)),
        n('lucky_bones', 'Lucky Bones', 'Knucklebones, thrown and read.', flat('critChance', 4), flat('magicFind', 10), flat('LCK', 3)),
      ],
    },
    keystones: [
      {
        id: 'lantern_bearer',
        name: 'Lantern Bearer',
        flavour: 'Carry the light for those who cannot.',
        rule: 'Your light burns down half as fast. Bright rooms yield poorer loot.',
        rules: ['lantern_bearer'],
        modifiers: [flat('lightBonus', 20), flat('magicFind', -25), flat('stressResist', 10)],
      },
      {
        id: 'grave_pact',
        name: 'Grave Pact',
        flavour: 'The dead share their treasures, for a price.',
        rule: 'Every room you enter costs you 3 stress.',
        rules: ['grave_pact'],
        modifiers: [flat('magicFind', 40), flat('goldFind', 40), more('maxHp', -10)],
        triggers: [{ on: 'roomEntered', effects: [{ kind: 'stress', to: 'self', amount: 3 }] }],
      },
    ],
  },
  {
    key: 'nw',
    angle: -135,
    attrs: ['VIT', 'WIL'],
    clusterA: {
      key: 'vigil',
      smalls: [s('Vigil', flat('stressResist', 4)), attr('VIT'), s('Last Rites', flat('deathblowResist', 4)), attr('WIL'), s('Penance', flat('resistHoly', 8))],
      notable: n('the_night_watch', 'The Night Watch', 'Someone must stay awake.', flat('stressResist', 12), flat('ambushChance', -10), inc('maxHp', 5)),
    },
    clusterB: {
      key: 'penitent',
      smalls: [s('Scar Tissue', flat('injuryResist', 5)), s('Hair Shirt', flat('resistBleed', 10)), s('Prayer Beads', flat('stressResist', 4)), s('Stubborn Heart', flat('deathblowResist', 4))],
      notables: [
        n('saints_endurance', "Saint's Endurance", 'They flayed the saint for nine days. He forgave them on the tenth.', flat('deathblowResist', 10), flat('healingReceived', 15), flat('VIT', 2)),
        n('litany_of_pain', 'Litany of Pain', 'Each wound a verse.', inc('damage', 15, { selfHpBelowPct: 50 }), flat('stressResist', 6), flat('resistHoly', 10)),
      ],
    },
    keystones: [
      {
        id: 'martyrdom',
        name: 'Martyrdom',
        flavour: 'Suffering is the shortest road to heaven.',
        rule: "On Death's Door you deal 50% more damage, and deathblows against you are harder to land.",
        rules: ['martyrdom'],
        modifiers: [flat('deathblowResist', 25), more('damage', 50, { selfOnDeathsDoor: true }), flat('healingReceived', -25)],
      },
      {
        id: 'iron_will',
        name: 'Iron Will',
        flavour: 'The mind is a fortress; the garrison is starving.',
        rule: 'Resolve tests always end in a virtue. You take more stress.',
        rules: ['iron_will'],
        modifiers: [flat('stressResist', -25)],
      },
    ],
  },
];

/** Bridge i links SECTORS[i] to SECTORS[(i + 1) % 8]. */
export const BRIDGES: BridgeSpec[] = [
  { notable: n('butchers_oath', "Butcher's Oath", 'Swear on the cleaver.', flat('physDamage', 10), flat('STR', 2)) },
  { notable: n('the_flaying_knife', 'The Flaying Knife', 'Skin comes off in one piece, if you are patient.', flat('critChance', 4), flat('statusChance', 6)) },
  { notable: n('moonless_hunt', 'Moonless Hunt', 'No moon, no witnesses.', flat('accuracy', 10, DARK), flat('critMult', 10)) },
  { notable: n('forbidden_margins', 'Forbidden Margins', 'Read what the scribes scratched out.', flat('spellPower', 8), flat('dodge', 4)) },
  { notable: n('hemomancy', 'Hemomancy', 'Blood remembers every word.', flat('spellPower', 10, { skillTags: ['blood'] }), flat('maxEssence', 10)) },
  { notable: n('corpse_candles', 'Corpse Candles', 'Tallow from the dead burns longest.', flat('lightBonus', 5), flat('resistBlight', 12), flat('searchPower', 2)) },
  { notable: n('pilgrims_lantern', "Pilgrim's Lantern", 'A light for the long road down.', flat('stressResist', 8), flat('lightBonus', 5)) },
  { notable: n('holy_wrath', 'Holy Wrath', 'Unto ash.', flat('resistHoly', 10), inc('damage', 12, { versusTags: ['undead', 'eldritch'] })) },
];
