/**
 * Affix registry (sim-items, GDD §7.3): prefixes, suffixes and curses with item-level tiers (PoE-like).
 *
 * Tier `n` unlocks at item level ILVL_TIERS[n − 1] (item level = depth tier). Rolled values are integers in
 * [min, max] per tier. `kinds` / `slots` / `weaponTypes` restrict where an affix can roll (all given filters must
 * pass). One affix per `group` on an item.
 *
 * LOCAL rule: on items with an `armor` block (armour pieces, shields), affix modifiers that target `armor` are
 * LOCAL — they raise that piece's own armour value, spread over the parts it covers (see `itemArmor` in
 * sim/items), instead of the global `armor` stat. Affixes whose `group` starts with `local_` only roll on bases
 * that have an `armor` block.
 */
import type { AffixType, EquipSlot, ItemKind, StatKey, AttributeId, TagId, WeaponType } from '../ids';
import type { AffixDef, AffixId, AffixMod, AffixTier, ModCondition, ModKind } from '../../sim/types';

/** Item level at which tier 1, 2, 3, 4, 5 become available. */
export const ILVL_TIERS = [1, 2, 4, 6, 9] as const;

type Range = readonly [number, number];

interface ModSpec {
  target: StatKey | AttributeId;
  kind: ModKind;
  /** One range per tier. */
  ranges: readonly Range[];
  when?: ModCondition;
}

const m = (target: StatKey | AttributeId, kind: ModKind, ranges: readonly Range[], when?: ModCondition): ModSpec =>
  when ? { target, kind, ranges, when } : { target, kind, ranges };

function tiers(...specs: ModSpec[]): AffixTier[] {
  const count = Math.max(...specs.map((s) => s.ranges.length));
  const out: AffixTier[] = [];
  for (let i = 0; i < count; i++) {
    const mods: AffixMod[] = [];
    for (const s of specs) {
      const r = s.ranges[Math.min(i, s.ranges.length - 1)] as Range;
      const mod: AffixMod = { target: s.target, kind: s.kind, min: r[0], max: r[1] };
      if (s.when) mod.when = s.when;
      mods.push(mod);
    }
    out.push({ tier: i + 1, minIlvl: ILVL_TIERS[Math.min(i, ILVL_TIERS.length - 1)] ?? 1, mods });
  }
  return out;
}

interface AffixInput {
  id: AffixId;
  name: string;
  type: AffixType;
  group?: string;
  mods: ModSpec[];
  kinds?: ItemKind[];
  slots?: EquipSlot[];
  weaponTypes?: WeaponType[];
  addsTag?: TagId;
  weight?: number;
}

function affix(a: AffixInput): AffixDef {
  const def: AffixDef = { id: a.id, name: a.name, type: a.type, group: a.group ?? a.id, tiers: tiers(...a.mods), weight: a.weight ?? 100 };
  if (a.kinds) def.kinds = a.kinds;
  if (a.slots) def.slots = a.slots;
  if (a.weaponTypes) def.weaponTypes = a.weaponTypes;
  if (a.addsTag) def.addsTag = a.addsTag;
  return def;
}

// --- families ----------------------------------------------------------------------------------------------------
const WEAPON: ItemKind[] = ['weapon'];
const ARMED: ItemKind[] = ['weapon', 'offhand'];
const ARMOR: ItemKind[] = ['armor'];
const DEFENSIVE: ItemKind[] = ['armor', 'offhand', 'belt'];
const JEWEL: ItemKind[] = ['jewelry'];
const WORN: ItemKind[] = ['armor', 'jewelry', 'belt'];
const ANY_EQUIP: ItemKind[] = ['weapon', 'offhand', 'armor', 'jewelry', 'belt'];
const CASTER: ItemKind[] = ['offhand', 'jewelry', 'armor'];

const UNDEADISH: ModCondition = { versusTags: ['undead', 'beast', 'vampire'] };
const DARK: ModCondition = { lightBands: ['shadowy', 'dark', 'pitch_black'] };

const ATTR = [[1, 1], [2, 2], [3, 3], [4, 5], [6, 7]] as const;
const RES = [[6, 10], [11, 16], [17, 23], [24, 30], [31, 38]] as const;
const ELEM_DMG = [[8, 12], [13, 18], [19, 26], [27, 35], [36, 45]] as const;

// --- prefixes -----------------------------------------------------------------------------------------------------
const PREFIXES: AffixDef[] = [
  affix({ id: 'cruel', name: 'Cruel', type: 'prefix', group: 'phys_damage', kinds: WEAPON, mods: [m('physDamage', 'flat', [[8, 14], [15, 24], [25, 36], [37, 50], [51, 65]])] }),
  affix({ id: 'honed', name: 'Honed', type: 'prefix', group: 'crit_chance', kinds: WEAPON, mods: [m('critChance', 'flat', [[2, 3], [4, 5], [6, 7], [8, 10], [11, 13]])] }),
  affix({ id: 'steady', name: 'Steady', type: 'prefix', group: 'accuracy', kinds: ARMED, mods: [m('accuracy', 'flat', [[3, 5], [6, 8], [9, 12], [13, 16], [17, 21]])] }),
  affix({ id: 'serrated', name: 'Serrated', type: 'prefix', group: 'status_chance', kinds: WEAPON, addsTag: 'blood', mods: [m('statusChance', 'flat', [[4, 6], [7, 10], [11, 14], [15, 19], [20, 25]])] }),
  affix({ id: 'smouldering', name: 'Smouldering', type: 'prefix', group: 'element_damage', kinds: ARMED, addsTag: 'flame', mods: [m('damage', 'flat', ELEM_DMG, { damageTypes: ['fire'] })] }),
  affix({ id: 'rimebound', name: 'Rimebound', type: 'prefix', group: 'element_damage', kinds: ARMED, addsTag: 'frost', mods: [m('damage', 'flat', ELEM_DMG, { damageTypes: ['frost'] })] }),
  affix({ id: 'storm_touched', name: 'Storm-Touched', type: 'prefix', group: 'element_damage', kinds: ARMED, addsTag: 'storm', mods: [m('damage', 'flat', ELEM_DMG, { damageTypes: ['shock'] })] }),
  affix({ id: 'hallowed', name: 'Hallowed', type: 'prefix', group: 'element_damage', kinds: ARMED, addsTag: 'holy', mods: [m('damage', 'flat', ELEM_DMG, { damageTypes: ['holy'] })] }),
  affix({ id: 'void_touched', name: 'Void-Touched', type: 'prefix', group: 'element_damage', kinds: ARMED, addsTag: 'void', mods: [m('damage', 'flat', ELEM_DMG, { damageTypes: ['occult'] })] }),
  affix({ id: 'silvered', name: 'Silvered', type: 'prefix', group: 'versus_damage', kinds: ARMED, addsTag: 'silver', mods: [m('damage', 'flat', [[10, 15], [16, 22], [23, 30], [31, 40], [41, 52]], UNDEADISH)] }),
  affix({ id: 'flaying', name: 'Flaying', type: 'prefix', group: 'versus_damage', kinds: WEAPON, addsTag: 'hunter', mods: [m('damage', 'flat', [[10, 15], [16, 22], [23, 30], [31, 40], [41, 52]], { versusTags: ['human', 'cultist'] })] }),
  affix({ id: 'grave_kissed', name: 'Grave-Kissed', type: 'prefix', group: 'crit_mult', kinds: ARMED, addsTag: 'bone', mods: [m('critMult', 'flat', [[10, 15], [16, 22], [23, 30], [31, 40], [41, 52]])] }),
  affix({ id: 'stalking', name: 'Stalking', type: 'prefix', group: 'dark_damage', kinds: ARMED, addsTag: 'hunter', mods: [m('damage', 'flat', [[10, 15], [16, 22], [23, 30], [31, 40], [41, 52]], DARK)] }),
  affix({ id: 'swift', name: 'Swift', type: 'prefix', group: 'speed', kinds: WEAPON, mods: [m('speed', 'flat', [[3, 4], [5, 6], [7, 8], [9, 11], [12, 14]])] }),
  affix({ id: 'fleet', name: 'Fleet', type: 'prefix', group: 'speed', slots: ['feet'], mods: [m('speed', 'flat', [[3, 4], [5, 6], [7, 8], [9, 11], [12, 14]])] }),
  affix({ id: 'iron_bound', name: 'Iron-Bound', type: 'prefix', group: 'local_armor', kinds: ['armor', 'offhand'], addsTag: 'iron', mods: [m('armor', 'flat', [[1, 2], [2, 3], [3, 5], [5, 7], [7, 9]])] }),
  affix({ id: 'reinforced', name: 'Reinforced', type: 'prefix', group: 'local_armor_pct', kinds: ['armor', 'offhand'], mods: [m('armor', 'increased', [[15, 25], [26, 40], [41, 60], [61, 80], [81, 100]])] }),
  affix({ id: 'vital', name: 'Vital', type: 'prefix', group: 'max_hp', kinds: DEFENSIVE, mods: [m('maxHp', 'flat', [[4, 7], [8, 12], [13, 18], [19, 25], [26, 33]])] }),
  affix({ id: 'unyielding', name: 'Unyielding', type: 'prefix', group: 'injury_resist', kinds: ARMOR, mods: [m('injuryResist', 'flat', [[4, 6], [7, 10], [11, 14], [15, 19], [20, 25]])] }),
  affix({ id: 'shadowed', name: 'Shadowed', type: 'prefix', group: 'dodge', kinds: WORN, mods: [m('dodge', 'flat', [[2, 3], [4, 5], [6, 7], [8, 10], [11, 13]])] }),
  affix({ id: 'martyrs', name: 'Martyr’s', type: 'prefix', group: 'deathblow', kinds: WORN, addsTag: 'holy', mods: [m('deathblowResist', 'flat', [[3, 4], [5, 7], [8, 10], [11, 14], [15, 18]])] }),
  affix({ id: 'lucid', name: 'Lucid', type: 'prefix', group: 'stress_resist', kinds: WORN, mods: [m('stressResist', 'flat', [[4, 6], [7, 10], [11, 14], [15, 19], [20, 25]])] }),
  affix({ id: 'sanguine', name: 'Sanguine', type: 'prefix', group: 'lifesteal', kinds: ['weapon', 'jewelry'], addsTag: 'blood', mods: [m('lifesteal', 'flat', [[1, 1], [2, 2], [3, 3], [4, 4], [5, 6]])] }),
  affix({ id: 'arcane', name: 'Arcane', type: 'prefix', group: 'spell_power', kinds: CASTER, mods: [m('spellPower', 'flat', [[6, 10], [11, 16], [17, 23], [24, 31], [32, 40]])] }),
  affix({ id: 'wellspring', name: 'Wellspring', type: 'prefix', group: 'max_essence', kinds: CASTER, mods: [m('maxEssence', 'flat', [[3, 5], [6, 9], [10, 14], [15, 20], [21, 27]])] }),
  affix({ id: 'gilded', name: 'Gilded', type: 'prefix', group: 'gold_find', kinds: WORN, mods: [m('goldFind', 'flat', [[6, 10], [11, 16], [17, 23], [24, 31], [32, 40]])] }),
  affix({ id: 'fortunate', name: 'Fortunate', type: 'prefix', group: 'magic_find', kinds: JEWEL, mods: [m('magicFind', 'flat', [[5, 8], [9, 13], [14, 19], [20, 26], [27, 35]])] }),
  affix({ id: 'lantern_lit', name: 'Lantern-Lit', type: 'prefix', group: 'light', kinds: ['offhand', 'jewelry'], slots: ['offHand', 'neck', 'medallion'], addsTag: 'flame', mods: [m('lightBonus', 'flat', [[3, 5], [6, 8], [9, 12], [13, 16], [17, 21]])] }),
  affix({ id: 'bone_carved', name: 'Bone-Carved', type: 'prefix', group: 'max_hp', kinds: JEWEL, addsTag: 'bone', mods: [m('maxHp', 'flat', [[3, 5], [6, 9], [10, 14], [15, 19], [20, 25]])] }),
  affix({ id: 'pilgrims', name: 'Pilgrim’s', type: 'prefix', group: 'xp_gain', kinds: JEWEL, mods: [m('xpGain', 'flat', [[4, 6], [7, 10], [11, 14], [15, 19], [20, 25]])] }),
  affix({ id: 'ironclad', name: 'Ironclad', type: 'prefix', group: 'global_armor', kinds: ['jewelry', 'belt'], addsTag: 'iron', mods: [m('armor', 'flat', [[1, 1], [1, 2], [2, 3], [3, 4], [4, 5]])] }),
  affix({ id: 'frostbitten', name: 'Frostbitten', type: 'prefix', group: 'resist_pair', kinds: ARMOR, addsTag: 'frost', mods: [m('resistFrost', 'flat', [[8, 12], [13, 18], [19, 25], [26, 32], [33, 40]]), m('resistFire', 'flat', [[3, 5], [5, 7], [7, 9], [9, 12], [12, 15]])] }),
  affix({ id: 'stormproof', name: 'Stormproof', type: 'prefix', group: 'resist_pair', kinds: ARMOR, addsTag: 'storm', mods: [m('resistShock', 'flat', [[8, 12], [13, 18], [19, 25], [26, 32], [33, 40]]), m('resistFrost', 'flat', [[3, 5], [5, 7], [7, 9], [9, 12], [12, 15]])] }),
];

// --- suffixes -----------------------------------------------------------------------------------------------------
const attrSuffix = (id: AffixId, name: string, attr: AttributeId): AffixDef =>
  affix({ id, name, type: 'suffix', group: `attr_${attr}`, kinds: ANY_EQUIP, mods: [m(attr, 'flat', ATTR)] });
const resistSuffix = (id: AffixId, name: string, target: StatKey, addsTag?: TagId): AffixDef =>
  affix({ id, name, type: 'suffix', group: target, kinds: WORN.concat('offhand'), mods: [m(target, 'flat', RES)], ...(addsTag ? { addsTag } : {}) });

const SUFFIXES: AffixDef[] = [
  attrSuffix('of_the_ox', 'of the Ox', 'STR'),
  attrSuffix('of_the_wolf', 'of the Wolf', 'AGI'),
  attrSuffix('of_the_bear', 'of the Bear', 'VIT'),
  attrSuffix('of_the_owl', 'of the Owl', 'INT'),
  attrSuffix('of_the_anchorite', 'of the Anchorite', 'WIL'),
  attrSuffix('of_the_hawk', 'of the Hawk', 'PER'),
  attrSuffix('of_the_magpie', 'of the Magpie', 'LCK'),
  resistSuffix('of_the_furnace', 'of the Furnace', 'resistFire'),
  resistSuffix('of_winter', 'of Winter', 'resistFrost'),
  resistSuffix('of_grounding', 'of Grounding', 'resistShock'),
  resistSuffix('of_the_plague_pit', 'of the Plague Pit', 'resistBlight'),
  resistSuffix('of_clotting', 'of Clotting', 'resistBleed', 'blood'),
  resistSuffix('of_the_saint', 'of the Saint', 'resistHoly', 'holy'),
  resistSuffix('of_the_abyss', 'of the Abyss', 'resistOccult', 'void'),
  affix({ id: 'of_the_leech', name: 'of the Leech', type: 'suffix', group: 'lifesteal', kinds: ['weapon', 'jewelry'], addsTag: 'blood', mods: [m('lifesteal', 'flat', [[1, 2], [2, 3], [3, 4], [4, 5], [5, 7]])] }),
  affix({ id: 'of_haste', name: 'of Haste', type: 'suffix', group: 'speed', kinds: ['jewelry', 'belt'], mods: [m('speed', 'flat', [[2, 3], [4, 5], [6, 7], [8, 9], [10, 12]])] }),
  affix({ id: 'of_the_shade', name: 'of the Shade', type: 'suffix', group: 'dodge', kinds: ['armor', 'offhand', 'jewelry'], mods: [m('dodge', 'flat', [[2, 3], [4, 5], [6, 7], [8, 10], [11, 13]])] }),
  affix({ id: 'of_precision', name: 'of Precision', type: 'suffix', group: 'accuracy', kinds: ['weapon', 'jewelry', 'armor'], mods: [m('accuracy', 'flat', [[3, 5], [6, 8], [9, 12], [13, 16], [17, 21]])] }),
  affix({ id: 'of_slaughter', name: 'of Slaughter', type: 'suffix', group: 'crit_mult', kinds: ['weapon', 'jewelry'], mods: [m('critMult', 'flat', [[8, 12], [13, 18], [19, 25], [26, 33], [34, 42]])] }),
  affix({ id: 'of_ruin', name: 'of Ruin', type: 'suffix', group: 'crit_chance', kinds: ['jewelry', 'armor'], slots: ['hands', 'neck', 'medallion', 'ring1', 'ring2'], mods: [m('critChance', 'flat', [[1, 2], [2, 3], [3, 4], [4, 5], [5, 7]])] }),
  affix({ id: 'of_vigour', name: 'of Vigour', type: 'suffix', group: 'max_hp_pct', kinds: ['armor', 'belt'], mods: [m('maxHp', 'increased', [[3, 4], [5, 6], [7, 8], [9, 11], [12, 14]])] }),
  affix({ id: 'of_the_lamp', name: 'of the Lamp', type: 'suffix', group: 'light', kinds: ['armor', 'belt'], slots: ['head', 'belt'], addsTag: 'flame', mods: [m('lightBonus', 'flat', [[3, 5], [6, 8], [9, 12], [13, 16], [17, 21]])] }),
  affix({ id: 'of_searching', name: 'of Searching', type: 'suffix', group: 'search', kinds: ['armor', 'jewelry'], mods: [m('searchPower', 'flat', [[3, 5], [6, 8], [9, 12], [13, 16], [17, 21]])] }),
  affix({ id: 'of_wariness', name: 'of Wariness', type: 'suffix', group: 'traps', kinds: ['armor', 'jewelry'], mods: [m('trapSense', 'flat', [[4, 6], [7, 10], [11, 14], [15, 19], [20, 25]]), m('ambushChance', 'flat', [[-3, -2], [-5, -4], [-7, -6], [-9, -8], [-12, -10]])] }),
  affix({ id: 'of_flight', name: 'of Flight', type: 'suffix', group: 'flee', kinds: ['armor'], slots: ['feet', 'legs'], mods: [m('fleeChance', 'flat', [[4, 6], [7, 10], [11, 14], [15, 19], [20, 25]])] }),
  affix({ id: 'of_iron_nerve', name: 'of Iron Nerve', type: 'suffix', group: 'stress_resist', kinds: ['jewelry', 'offhand'], mods: [m('stressResist', 'flat', [[4, 6], [7, 10], [11, 14], [15, 19], [20, 25]])] }),
  affix({ id: 'of_the_mender', name: 'of the Mender', type: 'suffix', group: 'healing', kinds: WORN, mods: [m('healingReceived', 'flat', [[5, 8], [9, 13], [14, 19], [20, 26], [27, 35]])] }),
  affix({ id: 'of_dread', name: 'of Dread', type: 'suffix', group: 'stress_dealt', kinds: ARMED, addsTag: 'void', mods: [m('stressDealt', 'flat', [[8, 12], [13, 18], [19, 25], [26, 33], [34, 42]])] }),
  affix({ id: 'of_plunder', name: 'of Plunder', type: 'suffix', group: 'gold_find', kinds: ['weapon', 'armor', 'belt'], mods: [m('goldFind', 'flat', [[6, 10], [11, 16], [17, 23], [24, 31], [32, 40]])] }),
  affix({ id: 'of_fortune', name: 'of Fortune', type: 'suffix', group: 'magic_find', kinds: ['armor', 'belt'], slots: ['head', 'hands', 'belt'], mods: [m('magicFind', 'flat', [[4, 7], [8, 12], [13, 17], [18, 24], [25, 32]])] }),
  affix({ id: 'of_wisdom', name: 'of Wisdom', type: 'suffix', group: 'essence_regen', kinds: CASTER, mods: [m('essenceRegen', 'flat', [[1, 1], [1, 2], [2, 2], [2, 3], [3, 4]])] }),
  affix({ id: 'of_the_scribe', name: 'of the Scribe', type: 'suffix', group: 'scroll_slots', kinds: ['offhand', 'jewelry'], weight: 15, mods: [m('scrollSlots', 'flat', [[1, 1], [1, 1], [1, 1], [1, 1], [2, 2]])] }),
  affix({ id: 'of_the_hunt', name: 'of the Hunt', type: 'suffix', group: 'versus_beast', kinds: ARMED, addsTag: 'hunter', mods: [m('damage', 'flat', [[10, 15], [16, 22], [23, 30], [31, 40], [41, 52]], { versusTags: ['beast'] })] }),
  affix({ id: 'of_the_crusade', name: 'of the Crusade', type: 'suffix', group: 'versus_undead', kinds: ARMED, addsTag: 'holy', mods: [m('damage', 'flat', [[10, 15], [16, 22], [23, 30], [31, 40], [41, 52]], { versusTags: ['undead', 'eldritch'] })] }),
  affix({ id: 'of_the_executioner', name: 'of the Executioner', type: 'suffix', group: 'low_hp_damage', kinds: WEAPON, addsTag: 'iron', weight: 60, mods: [m('damage', 'flat', [[12, 18], [19, 26], [27, 35], [36, 46], [47, 58]], { versusTiers: ['elite', 'boss'] })] }),
];

// --- curses (cursed rarity only) ----------------------------------------------------------------------------------
const curse = (id: AffixId, name: string, ...mods: ModSpec[]): AffixDef => affix({ id, name, type: 'curse', group: `curse_${id}`, kinds: ANY_EQUIP, mods });

const CURSES: AffixDef[] = [
  curse('of_rot', 'of Rot', m('maxHp', 'increased', [[-10, -6], [-14, -10], [-18, -14]])),
  curse('of_the_hunted', 'of the Hunted', m('ambushChance', 'flat', [[8, 12], [12, 16], [16, 22]])),
  curse('of_frailty', 'of Frailty', m('injuryResist', 'flat', [[-14, -8], [-20, -14], [-26, -20]])),
  curse('of_madness', 'of Madness', m('stressResist', 'flat', [[-14, -8], [-20, -14], [-26, -20]])),
  curse('of_the_open_vein', 'of the Open Vein', m('resistBleed', 'flat', [[-25, -15], [-35, -25], [-45, -35]])),
  curse('of_gloom', 'of Gloom', m('lightBonus', 'flat', [[-10, -6], [-14, -10], [-18, -14]])),
  curse('of_sloth', 'of Sloth', m('speed', 'flat', [[-8, -5], [-11, -8], [-14, -11]])),
  curse('of_brittle_bone', 'of Brittle Bone', m('deathblowResist', 'flat', [[-12, -8], [-16, -12], [-20, -16]])),
  curse('of_withering', 'of Withering', m('healingReceived', 'flat', [[-20, -12], [-28, -20], [-36, -28]])),
  curse('of_misfortune', 'of Misfortune', m('magicFind', 'flat', [[-20, -12], [-28, -20], [-36, -28]]), m('LCK', 'flat', [[-2, -1], [-3, -2], [-4, -3]])),
  curse('of_greed', 'of Greed', m('priceMod', 'flat', [[10, 15], [15, 20], [20, 30]])),
  curse('of_cataracts', 'of Cataracts', m('accuracy', 'flat', [[-8, -5], [-11, -8], [-14, -11]]), m('PER', 'flat', [[-1, -1], [-2, -1], [-2, -2]])),
  curse('of_the_flayed', 'of the Flayed', m('damageTaken', 'flat', [[6, 9], [9, 12], [12, 16]])),
];

export const AFFIXES: readonly AffixDef[] = [...PREFIXES, ...SUFFIXES, ...CURSES];

const AFFIX_BY_ID = new Map<string, AffixDef>(AFFIXES.map((a) => [a.id, a]));

export function findAffix(id: AffixId): AffixDef | undefined {
  return AFFIX_BY_ID.get(id);
}

export function getAffix(id: AffixId): AffixDef {
  const def = AFFIX_BY_ID.get(id);
  if (!def) throw new Error(`unknown affix: ${id}`);
  return def;
}
