/**
 * Canonical IDs of DungeonSlash (GDD is the source; section numbers in comments).
 *
 * SHARED CONTRACT, owned by `foundation`. Other owners: additive changes only (new id at the END of a list, in the
 * "additions" block at the bottom when it is not in the GDD), never rename or delete. Report additions.
 *
 * Every list is an `as const` array (iterate it, build `Record<Id, …>` registries from it) plus a union type.
 * This file is pure data: no imports, no DOM, no logic besides tiny lookup helpers.
 *
 * Namespaces overlap on purpose where the GDD does (skill `slash` / damage type `slash`, skill `burn` / status
 * `burn`, weapon type `torch` / item base `torch`, spell `bone_thrall` …): an id is only meaningful together with
 * its list. Never mix lists into one lookup table.
 */

// ---------------------------------------------------------------------------------------------------------------
// §3 The hero
// ---------------------------------------------------------------------------------------------------------------

/** GDD §3.1 */
export const ATTRIBUTES = ['STR', 'AGI', 'VIT', 'INT', 'WIL', 'PER', 'LCK'] as const;
export type AttributeId = (typeof ATTRIBUTES)[number];

/** GDD §3.2 */
export const ORIGINS = ['templar', 'hunter', 'occultist', 'gravedigger'] as const;
export type OriginId = (typeof ORIGINS)[number];

/** Tree start direction per origin (GDD §3.2 "Tree start"). */
export const ORIGIN_TREE_START = {
  templar: 'north',
  hunter: 'east',
  occultist: 'south',
  gravedigger: 'west',
} as const satisfies Record<OriginId, 'north' | 'east' | 'south' | 'west'>;

/** GDD §3.3 `resist.{…}` */
export const RESIST_TYPES = ['bleed', 'blight', 'fire', 'frost', 'shock', 'holy', 'occult'] as const;
export type ResistType = (typeof RESIST_TYPES)[number];

/**
 * GDD §3.3 derived stats, flattened to camelCase keys so that `StatBlock = Record<StatKey, number>` and a
 * `Modifier` can target any of them:
 *  - `resist.{bleed,…}` of the GDD is `resistBleed … resistOccult` (see RESIST_STAT).
 *  - `armor` is the global armour bonus that applies to EVERY body part (tree, affixes, statuses); the per-part
 *    value "from coverage" is `ComputedStats.armorByPart` (types.ts).
 * Units are documented on `StatBlock` in src/sim/types.ts.
 */
export const CORE_STAT_KEYS = [
  'maxHp',
  'maxEssence',
  'essenceRegen',
  'speed',
  'dodge',
  'accuracy',
  'critChance',
  'critMult',
  'physDamage',
  'spellPower',
  'armor',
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
  'searchPower',
  'trapSense',
  'fleeChance',
  'lightBonus',
  'magicFind',
  'goldFind',
  'scrollSlots',
  'xpGain',
] as const;
export type CoreStatKey = (typeof CORE_STAT_KEYS)[number];

export const RESIST_STAT = {
  bleed: 'resistBleed',
  blight: 'resistBlight',
  fire: 'resistFire',
  frost: 'resistFrost',
  shock: 'resistShock',
  holy: 'resistHoly',
  occult: 'resistOccult',
} as const satisfies Record<ResistType, CoreStatKey>;

/** GDD §3.4 */
export const MAX_LEVEL = 60;

// ---------------------------------------------------------------------------------------------------------------
// §4 Body, injuries and the mind
// ---------------------------------------------------------------------------------------------------------------

/** GDD §4.1 */
export const BODY_PARTS = ['head', 'torso', 'armL', 'armR', 'legL', 'legR'] as const;
export type BodyPartId = (typeof BODY_PARTS)[number];

export const LIMBS = ['armL', 'armR', 'legL', 'legR'] as const;
export type LimbId = (typeof LIMBS)[number];
export const ARMS = ['armL', 'armR'] as const;
export type ArmId = (typeof ARMS)[number];
export const LEGS = ['legL', 'legR'] as const;
export type LegId = (typeof LEGS)[number];

export const EYES = ['eyeL', 'eyeR'] as const;
export type EyeId = (typeof EYES)[number];
export const EYE_STATES = ['intact', 'injured', 'lost'] as const;
export type EyeState = (typeof EYE_STATES)[number];

/** Share of max HP per part, in percent (GDD §4.1). Sums to 100. */
export const BODY_PART_HP_SHARE = {
  head: 12,
  torso: 36,
  armL: 13,
  armR: 13,
  legL: 13,
  legR: 13,
} as const satisfies Record<BodyPartId, number>;

/** Base hit-location weights (GDD §4.1). */
export const HIT_LOCATION_WEIGHT = {
  torso: 40,
  armL: 14,
  armR: 14,
  legL: 12,
  legR: 12,
  head: 8,
} as const satisfies Record<BodyPartId, number>;

/** GDD §4.2 combat statuses. `bleed` carries a severity (BLEED_SEVERITIES). */
export const STATUSES = [
  'bleed',
  'blight',
  'burn',
  'frostbite',
  'shocked',
  'stun',
  'blind',
  'marked',
  'guard',
  'riposte',
  'regen',
  'hallowed',
  'frenzy',
  // --- post-MVP drowned abbey (ADR 0029): held under black water by a creature of the abbey ---
  'drowning',
] as const;
export type StatusId = (typeof STATUSES)[number];

export const BLEED_SEVERITIES = ['light', 'heavy'] as const;
export type BleedSeverity = (typeof BLEED_SEVERITIES)[number];

/** GDD §4.2 persistent wounds (`sepsis` is the escalation of `infection`). */
export const WOUNDS = [
  'fracture',
  'mangled',
  'severed',
  'concussion',
  'eyeInjured',
  'eyeLost',
  'infection',
  'sepsis',
  'deathsDoorRecovery',
] as const;
export type WoundId = (typeof WOUNDS)[number];

/** GDD §4.2 field treatment items (all are also in CONSUMABLE_BASES). */
export const TREATMENT_ITEMS = [
  'bandage',
  'tourniquet',
  'splint',
  'antiseptic',
  'field_surgery_kit',
  'smelling_salts',
] as const;
export type TreatmentItemId = (typeof TREATMENT_ITEMS)[number];

/** GDD §4.3 */
export const STRESS_MAX = 200;
export const STRESS_RESOLVE_THRESHOLD = 100;

export const AFFLICTIONS = ['paranoid', 'hopeless', 'masochistic', 'frenzied', 'fearful', 'irrational'] as const;
export type AfflictionId = (typeof AFFLICTIONS)[number];

export const VIRTUES = ['stalwart', 'courageous', 'focused', 'vigorous', 'powerful'] as const;
export type VirtueId = (typeof VIRTUES)[number];

export const NEGATIVE_TRAUMAS = [
  'hemophobia',
  'claustrophobia',
  'nyctophobia',
  'ossophobia',
  'night_terrors',
  'tremors',
  'kleptomania',
  'phantom_limb',
  'survivors_guilt',
  'flagellant_urge',
] as const;
export type NegativeTraumaId = (typeof NEGATIVE_TRAUMAS)[number];

export const POSITIVE_TRAUMAS = [
  'hardened',
  'eagle_eye',
  'iron_gut',
  'night_owl',
  'bloodlust',
  'lucky',
  'quick_reflexes',
  'steady_hands',
] as const;
export type PositiveTraumaId = (typeof POSITIVE_TRAUMAS)[number];

export const TRAUMAS = [...NEGATIVE_TRAUMAS, ...POSITIVE_TRAUMAS] as const;
export type TraumaId = (typeof TRAUMAS)[number];

// ---------------------------------------------------------------------------------------------------------------
// §5 Combat
// ---------------------------------------------------------------------------------------------------------------

/** GDD §5. `stress` is mental damage: it goes to the stress bar, never to HP. */
export const DAMAGE_TYPES = [
  'slash',
  'pierce',
  'blunt',
  'fire',
  'frost',
  'shock',
  'blight',
  'holy',
  'occult',
  'stress',
] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

/** Mitigated by armour (per body part). Everything else except `stress` is mitigated by a resist. */
export const PHYSICAL_DAMAGE_TYPES = ['slash', 'pierce', 'blunt'] as const;
export type PhysicalDamageType = (typeof PHYSICAL_DAMAGE_TYPES)[number];

export const ELEMENTAL_DAMAGE_TYPES = ['fire', 'frost', 'shock', 'blight', 'holy', 'occult'] as const;
export type ElementalDamageType = (typeof ELEMENTAL_DAMAGE_TYPES)[number];

/** Which resist mitigates which elemental damage type (same names; `bleed` resists the status only). */
export const DAMAGE_RESIST = {
  fire: 'fire',
  frost: 'frost',
  shock: 'shock',
  blight: 'blight',
  holy: 'holy',
  occult: 'occult',
} as const satisfies Record<ElementalDamageType, ResistType>;

/** Ranks: 1 = front … 4 = back (GDD §5). */
export const RANKS = [1, 2, 3, 4] as const;
export type Rank = (typeof RANKS)[number];
export const MAX_ENEMIES = 4;

/** GDD §5.1 */
export const WEAPON_TYPES = [
  'sword',
  'greatsword',
  'axe',
  'mace',
  'spear',
  'dagger',
  'scythe',
  'cleaver',
  'shovel',
  'firearm',
  'shield',
  'torch',
  'catalyst',
  'lantern',
] as const;
export type WeaponType = (typeof WEAPON_TYPES)[number];

/** Weapon skills, in the order of the GDD §5.1 table. */
export const WEAPON_SKILLS = [
  'slash',
  'lunge',
  'riposte_stance',
  'cleave',
  'overhead_smash',
  'hack',
  'rend_limb',
  'crush',
  'skull_bash',
  'thrust',
  'impale',
  'stab',
  'gouge_eye',
  'reap',
  'harvest',
  'saw',
  'trick_shift',
  'dig_in',
  'bury',
  'shoot',
  'point_blank',
  'shield_bash',
  'brace',
  'burn',
] as const;
export type WeaponSkillId = (typeof WEAPON_SKILLS)[number];

/** Weapon type → skills it grants (GDD §5.1). `catalyst` and `lantern` grant no skill. */
export const WEAPON_TYPE_SKILLS = {
  sword: ['slash', 'lunge', 'riposte_stance'],
  greatsword: ['cleave', 'overhead_smash'],
  axe: ['hack', 'rend_limb'],
  mace: ['crush', 'skull_bash'],
  spear: ['thrust', 'impale'],
  dagger: ['stab', 'gouge_eye'],
  scythe: ['reap', 'harvest'],
  cleaver: ['saw', 'trick_shift'],
  shovel: ['dig_in', 'bury'],
  firearm: ['shoot', 'point_blank'],
  shield: ['shield_bash', 'brace'],
  torch: ['burn'],
  catalyst: [],
  lantern: [],
} as const satisfies Record<WeaponType, readonly WeaponSkillId[]>;

/** GDD §5.1 runes (also item bases) and the skill each adds. */
export const RUNES = ['rune_flame', 'rune_frost', 'rune_storm', 'rune_blood', 'rune_holy', 'rune_void'] as const;
export type RuneId = (typeof RUNES)[number];

export const RUNE_SKILLS = ['ember_strike', 'rime_cut', 'arc_lash', 'blood_spray', 'smite', 'void_rend'] as const;
export type RuneSkillId = (typeof RUNE_SKILLS)[number];

export const RUNE_SKILL = {
  rune_flame: 'ember_strike',
  rune_frost: 'rime_cut',
  rune_storm: 'arc_lash',
  rune_blood: 'blood_spray',
  rune_holy: 'smite',
  rune_void: 'void_rend',
} as const satisfies Record<RuneId, RuneSkillId>;

/** GDD §5.1 oils (also consumable item bases): temporary weapon element for N fights. */
export const OILS = ['fire_oil', 'holy_water', 'frost_resin'] as const;
export type OilId = (typeof OILS)[number];

// ---------------------------------------------------------------------------------------------------------------
// §6 Spells
// ---------------------------------------------------------------------------------------------------------------

export const SPELLS = [
  'ember_volley',
  'pyre',
  'rime_shard',
  'grave_chill',
  'storm_litany',
  'lux_benedicta',
  'rite_of_mending',
  'consecrate',
  'sanguine_lance',
  'hemoplague',
  'blood_pact',
  'whispers_of_the_void',
  'eldritch_gaze',
  'corpse_explosion',
  'bone_thrall',
  'sanctuary',
  'sight_beyond',
  'umbral_step',
] as const;
export type SpellId = (typeof SPELLS)[number];

export const SPELL_FORMS = ['scroll', 'tome'] as const;
export type SpellForm = (typeof SPELL_FORMS)[number];

/** GDD §6 requirement kinds (any combination on a spell). */
export const SPELL_REQUIREMENT_KINDS = [
  'attribute',
  'sight',
  'freeHand',
  'bothArms',
  'catalyst',
  'stress',
  'blood',
  'corpse',
] as const;
export type SpellRequirementKind = (typeof SPELL_REQUIREMENT_KINDS)[number];

// ---------------------------------------------------------------------------------------------------------------
// §7 Items, inventory and equipment
// ---------------------------------------------------------------------------------------------------------------

/** GDD §7.2 */
export const EQUIP_SLOTS = [
  'head',
  'chest',
  'hands',
  'legs',
  'feet',
  'neck',
  'medallion',
  'ring1',
  'ring2',
  'mainHand',
  'offHand',
  'belt',
  'backpack',
  'pouch',
] as const;
export type EquipSlot = (typeof EQUIP_SLOTS)[number];

/** Prosthetic sockets "per limb" (GDD §7.2) plus the eyes (glass_eye, eldritch_eye of §7.5). */
export const PROSTHETIC_SOCKETS = ['armL', 'armR', 'legL', 'legR', 'eyeL', 'eyeR'] as const;
export type ProstheticSocket = (typeof PROSTHETIC_SOCKETS)[number];

/** GDD §7.3 */
export const RARITIES = ['common', 'magic', 'rare', 'cursed', 'relic'] as const;
export type Rarity = (typeof RARITIES)[number];

/** GDD §7.4 */
export const TAGS = ['blood', 'holy', 'silver', 'bone', 'flame', 'frost', 'storm', 'void', 'hunter', 'iron'] as const;
export type TagId = (typeof TAGS)[number];

export const SETS = ['pale_bishop', 'butchers_regalia', 'nightstalker'] as const;
export type SetId = (typeof SETS)[number];

// --- §7.5 item bases, one list per group ---------------------------------------------------------------------

export const MAIN_HAND_BASES = [
  'rusted_shortsword',
  'longsword',
  'bastard_sword',
  'zweihander',
  'hatchet',
  'bearded_axe',
  'executioner_axe',
  'mace',
  'morning_star',
  'warhammer',
  'spear',
  'halberd',
  'stiletto',
  'ritual_dagger',
  'war_scythe',
  'serrated_cleaver',
  'gravedigger_shovel',
] as const;
export type MainHandBaseId = (typeof MAIN_HAND_BASES)[number];

/**
 * Marked "(2H)" in GDD §7.5: occupy `mainHand` and block `offHand`.
 * This list is the GDD's statement; the RULES read `WeaponProps.hands` of the item base (src/data/items), which is
 * authoritative. A data test in sim-items asserts that the two agree (`hands === 2` ⇔ listed here).
 */
export const TWO_HANDED_BASES = [
  'bastard_sword',
  'zweihander',
  'executioner_axe',
  'warhammer',
  'halberd',
  'war_scythe',
  'gravedigger_shovel',
] as const satisfies readonly MainHandBaseId[];

export const OFF_HAND_BASES = [
  'wooden_buckler',
  'kite_shield',
  'flintlock_pistol',
  'blunderbuss',
  'grimoire_catalyst',
  'holy_censer',
  'torch',
  'lantern',
] as const;
export type OffHandBaseId = (typeof OFF_HAND_BASES)[number];

export const HEAD_BASES = ['leather_hood', 'iron_sallet', 'plague_doctor_mask', 'templar_greathelm', 'bone_crown'] as const;
export type HeadBaseId = (typeof HEAD_BASES)[number];

export const CHEST_BASES = [
  'tattered_robe',
  'leather_jerkin',
  'chainmail',
  'hunter_coat',
  'plate_cuirass',
  'occult_vestments',
] as const;
export type ChestBaseId = (typeof CHEST_BASES)[number];

export const HANDS_BASES = ['leather_gloves', 'chain_gauntlets', 'plate_gauntlets'] as const;
export type HandsBaseId = (typeof HANDS_BASES)[number];

export const LEGS_BASES = ['cloth_trousers', 'leather_greaves', 'plate_greaves'] as const;
export type LegsBaseId = (typeof LEGS_BASES)[number];

export const FEET_BASES = ['worn_boots', 'hunter_boots', 'iron_sabatons'] as const;
export type FeetBaseId = (typeof FEET_BASES)[number];

export const NECK_BASES = ['rosary', 'bone_charm_necklace', 'silver_chain'] as const;
export type NeckBaseId = (typeof NECK_BASES)[number];

export const MEDALLION_BASES = ['medallion_of_saints', 'blood_medallion', 'eye_medallion'] as const;
export type MedallionBaseId = (typeof MEDALLION_BASES)[number];

export const RING_BASES = ['iron_band', 'silver_ring', 'blood_ruby_ring', 'bone_ring', 'signet_ring'] as const;
export type RingBaseId = (typeof RING_BASES)[number];

export const BELT_BASES = ['rope_belt', 'leather_belt', 'bandolier'] as const;
export type BeltBaseId = (typeof BELT_BASES)[number];

/** Quick slots per belt (GDD §7.5). */
export const BELT_SLOTS = { rope_belt: 2, leather_belt: 3, bandolier: 5 } as const satisfies Record<BeltBaseId, number>;

export const BACKPACK_BASES = ['satchel', 'rucksack', 'gravedigger_pack', 'pilgrim_reliquary'] as const;
export type BackpackBaseId = (typeof BACKPACK_BASES)[number];

/** Inner grid per backpack, cells [w, h] (GDD §7.1). */
export const BACKPACK_GRID = {
  satchel: [4, 3],
  rucksack: [5, 4],
  gravedigger_pack: [6, 5],
  pilgrim_reliquary: [6, 7],
} as const satisfies Record<BackpackBaseId, readonly [number, number]>;

export const POUCH_BASES = ['reliquary_pouch'] as const;
export type PouchBaseId = (typeof POUCH_BASES)[number];

export const CONTAINER_BASES = ['scroll_case', 'apothecary_box', 'coin_purse', 'relic_case'] as const;
export type ContainerBaseId = (typeof CONTAINER_BASES)[number];

export const CONSUMABLE_BASES = [
  'bandage',
  'tourniquet',
  'splint',
  'antiseptic',
  'field_surgery_kit',
  'smelling_salts',
  'blood_vial',
  'greater_blood_vial',
  'laudanum',
  'antidote',
  'ration',
  'torch_bundle',
  'lethe_water',
  'return_bell',
  'fire_oil',
  'holy_water',
  'frost_resin',
  'quicksilver_bullets',
  'fire_bomb',
  'throwing_knives',
] as const;
export type ConsumableBaseId = (typeof CONSUMABLE_BASES)[number];

export const KEY_BASES = ['crypt_key'] as const;
export type KeyBaseId = (typeof KEY_BASES)[number];

export const VALUABLE_BASES = [
  'gold_coins',
  'silver_chalice',
  'candelabra',
  'ancient_coin',
  'ruby',
  'sapphire',
  'onyx',
  'bone_reliquary',
  'saint_finger_bone',
  'vial_of_ichor',
  'cursed_idol',
  'oil_painting',
] as const;
export type ValuableBaseId = (typeof VALUABLE_BASES)[number];

export const PROSTHETICS = ['hook_hand', 'clockwork_arm', 'peg_leg', 'iron_leg', 'glass_eye', 'eldritch_eye'] as const;
export type ProstheticId = (typeof PROSTHETICS)[number];

// --- additions (items-data): one-off unique and easter-egg bases (docs/systems/items.md "Uniques"). Never rolled
// by kind (drop weight 0); only loot entries that name them drop them.
export const UNIQUE_ITEM_BASES = [
  'saints_last_breath',
  'old_blood_ichor',
  'madmans_notes',
  'grey_cartridge',
  'the_lost_lunch',
  'wall_roast',
  'pile_of_secrets',
] as const;
export type UniqueItemBaseId = (typeof UNIQUE_ITEM_BASES)[number];

// --- post-MVP item durability (ADR 0031): the field repair kit (a consumable, `repairGear`) ---
export const REPAIR_BASES = ['repair_kit'] as const;
export type RepairBaseId = (typeof REPAIR_BASES)[number];
// --- end post-MVP item durability ---

/** `scroll_<spellId>` / `tome_<spellId>` (GDD §7.5 "Spells"). */
export type ScrollBaseId = `scroll_${SpellId}`;
export type TomeBaseId = `tome_${SpellId}`;
export const SCROLL_BASES: readonly ScrollBaseId[] = SPELLS.map((s): ScrollBaseId => `scroll_${s}`);
export const TOME_BASES: readonly TomeBaseId[] = SPELLS.map((s): TomeBaseId => `tome_${s}`);

export const scrollBaseId = (spell: SpellId): ScrollBaseId => `scroll_${spell}`;
export const tomeBaseId = (spell: SpellId): TomeBaseId => `tome_${spell}`;

/** Every item base of the MVP. `ItemBaseDef`s for all of them live in src/data/items (sim-items). */
export const ITEM_BASES = [
  ...MAIN_HAND_BASES,
  ...OFF_HAND_BASES,
  ...HEAD_BASES,
  ...CHEST_BASES,
  ...HANDS_BASES,
  ...LEGS_BASES,
  ...FEET_BASES,
  ...NECK_BASES,
  ...MEDALLION_BASES,
  ...RING_BASES,
  ...BELT_BASES,
  ...BACKPACK_BASES,
  ...POUCH_BASES,
  ...CONTAINER_BASES,
  ...CONSUMABLE_BASES,
  ...RUNES,
  ...SCROLL_BASES,
  ...TOME_BASES,
  ...KEY_BASES,
  ...VALUABLE_BASES,
  ...PROSTHETICS,
  ...UNIQUE_ITEM_BASES,
  ...REPAIR_BASES, // post-MVP item durability
] as const;
export type ItemBaseId =
  | MainHandBaseId
  | OffHandBaseId
  | HeadBaseId
  | ChestBaseId
  | HandsBaseId
  | LegsBaseId
  | FeetBaseId
  | NeckBaseId
  | MedallionBaseId
  | RingBaseId
  | BeltBaseId
  | BackpackBaseId
  | PouchBaseId
  | ContainerBaseId
  | ConsumableBaseId
  | RuneId
  | ScrollBaseId
  | TomeBaseId
  | KeyBaseId
  | ValuableBaseId
  | ProstheticId
  | UniqueItemBaseId
  | RepairBaseId; // post-MVP item durability

// ---------------------------------------------------------------------------------------------------------------
// §8 Passive tree
// ---------------------------------------------------------------------------------------------------------------

export const TREE_NODE_KINDS = ['start', 'small', 'notable', 'keystone'] as const;
export type TreeNodeKind = (typeof TREE_NODE_KINDS)[number];

/** Keystones named in GDD §8. Each is also a rule flag the sim checks (see `RuleFlagId`). */
export const KEYSTONES = [
  'blood_magic',
  'iron_flesh',
  'eldritch_sight',
  'martyrdom',
  'berserker_heart',
  'lantern_bearer',
  'ghoul_hunger',
  'glass_cannon',
] as const;
export type KeystoneId = (typeof KEYSTONES)[number];

/** Ids of the 4 start nodes of the tree (one per origin, GDD §8). Other node ids are owned by src/data/tree. */
export const TREE_START_NODES = {
  templar: 'start_templar',
  hunter: 'start_hunter',
  occultist: 'start_occultist',
  gravedigger: 'start_gravedigger',
} as const satisfies Record<OriginId, string>;

// ---------------------------------------------------------------------------------------------------------------
// §9 Dungeons
// ---------------------------------------------------------------------------------------------------------------

export const DUNGEONS = ['ossuary', 'crimson_cathedral', 'drowned_abbey'] as const;
export type DungeonId = (typeof DUNGEONS)[number];
/**
 * The two dungeons of the MVP. `drowned_abbey` came after it (ADR 0029): it is a full dungeon now, opened by
 * `DungeonDef.unlock`; this list still means "the first two" (the unlock chain of `recordBossKill`, the bot's
 * default choice of where to go, the MVP data tests).
 */
export const MVP_DUNGEONS = ['ossuary', 'crimson_cathedral'] as const satisfies readonly DungeonId[];

export const ROOM_TYPES = [
  'combat',
  'elite',
  'treasure',
  'curio',
  'trap',
  'shrine',
  'rest',
  'merchant',
  'event',
  'exit',
  'boss',
] as const;
export type RoomType = (typeof ROOM_TYPES)[number];

/** GDD §9.1 light bands with their lower bound (light is 0–100). */
export const LIGHT_BANDS = ['radiant', 'dim', 'shadowy', 'dark', 'pitch_black'] as const;
export type LightBand = (typeof LIGHT_BANDS)[number];
export const LIGHT_BAND_MIN = {
  radiant: 76,
  dim: 51,
  shadowy: 26,
  dark: 1,
  pitch_black: 0,
} as const satisfies Record<LightBand, number>;
export const LIGHT_MAX = 100;
/** Light lost per room entered (GDD §9.1). */
export const LIGHT_DECAY_PER_ROOM = 6;

/** GDD §9.3 */
export const CURIOS = ['coffin', 'altar', 'bookshelf', 'corpse_pile', 'reliquary'] as const;
export type CurioId = (typeof CURIOS)[number];

export const SHRINE_ACTIONS = ['pray', 'offer_blood', 'desecrate'] as const;
export type ShrineAction = (typeof SHRINE_ACTIONS)[number];

/** GDD §9.2 enemies per biome (elites last). */
export const OSSUARY_ENEMIES = [
  'skeleton_soldier',
  'skeleton_archer',
  'ghoul',
  'bone_rat_swarm',
  'crypt_acolyte',
  'grave_knight',
] as const;
export const CATHEDRAL_ENEMIES = [
  'blood_cultist',
  'flagellant_zealot',
  'beast_hound',
  'crimson_priest',
  'vampire_thrall',
  'executioner',
] as const;
export const ABBEY_ENEMIES = ['drowned_monk', 'fishman', 'eel_horror', 'abyssal_priest'] as const;

export const ENEMIES = [...OSSUARY_ENEMIES, ...CATHEDRAL_ENEMIES, ...ABBEY_ENEMIES] as const;
export type EnemyId = (typeof ENEMIES)[number];

// --- post-MVP drowned abbey (ADR 0029): `eel_horror` is the abbey's elite (appended) ---
export const ELITES = ['grave_knight', 'executioner', 'eel_horror'] as const satisfies readonly EnemyId[];
export type EliteId = (typeof ELITES)[number];

/** GDD §9.2 bosses, in level order per dungeon. */
export const BOSSES = [
  'bone_warden',
  'rat_mother',
  'choir_of_teeth',
  'vicar_sanguis',
  'bleeding_saint',
  'red_bride',
  'tidebound_abbess',
] as const;
export type BossId = (typeof BOSSES)[number];

export const DUNGEON_ENEMIES = {
  ossuary: OSSUARY_ENEMIES,
  crimson_cathedral: CATHEDRAL_ENEMIES,
  drowned_abbey: ABBEY_ENEMIES,
} as const satisfies Record<DungeonId, readonly EnemyId[]>;

/** Boss of level 1, 2, 3 (index = depth − 1). Deeper levels repeat with scaling ("endless depths"). */
export const DUNGEON_BOSSES = {
  ossuary: ['bone_warden', 'rat_mother', 'choir_of_teeth'],
  crimson_cathedral: ['vicar_sanguis', 'bleeding_saint', 'red_bride'],
  drowned_abbey: ['tidebound_abbess'],
} as const satisfies Record<DungeonId, readonly BossId[]>;

/** ADR 0006 body plans. */
export const BODY_PLANS = ['humanoid', 'beast', 'swarm', 'amorphous', 'boss'] as const;
export type BodyPlanId = (typeof BODY_PLANS)[number];

// ---------------------------------------------------------------------------------------------------------------
// §10 Village
// ---------------------------------------------------------------------------------------------------------------

export const BUILDINGS = ['vault', 'market', 'smithy', 'apothecary', 'scriptorium', 'chapel', 'surgeon', 'gate'] as const;
export type BuildingId = (typeof BUILDINGS)[number];

export const STARTING_GOLD = 250;

/** contract-6 (ruling R1 of #661): stress paid for slipping past a fight (a successful flee). */
export const FLEE_STRESS = 10;

/**
 * contract-4, death debt (ruling #376; see `VillageState.debt` in types.ts): the Gravedigger's fee is this
 * percentage of the Surgeon / Chapel price of what he mended, never less than the minimum; while in debt,
 * village shops charge this much more.
 */
export const DEATH_FEE_PCT = 50;
export const DEATH_FEE_MIN = 25;
export const DEBT_PRICE_PCT = 10;
/**
 * contract-10 (ruling R7 of #907, softening the death debt): the share of banked gold the Gravedigger may take
 * toward his fee at the moment of death, the share of every later income (deposits, sales) that goes to the debt
 * while one is owed, and the most that can ever be owed (the rest is written off).
 */
export const DEATH_FEE_BANK_SHARE_PCT = 50;
export const DEBT_REPAY_SHARE_PCT = 50;
export const DEBT_CAP = 300;

/** GDD §7.1 stash: 10 wide, 12 rows, +4 rows per Vault upgrade up to 40 rows. */
export const STASH_WIDTH = 10;
export const STASH_BASE_ROWS = 12;
export const STASH_ROWS_PER_UPGRADE = 4;
export const STASH_MAX_ROWS = 40;
/** GDD §7.1 pockets: 4 separate 1×1 cells. */
export const POCKET_COUNT = 4;

// ---------------------------------------------------------------------------------------------------------------
// §11 Screens, §12 presentation, ADR 0003 audio
// ---------------------------------------------------------------------------------------------------------------

/**
 * GDD §11 screens, in the order listed there. Route params (see src/app/router.ts):
 *  - `shop` takes `{ building }` and serves every building with a counter: market, smithy, apothecary,
 *    scriptorium, chapel (services + lethe_water), surgeon (services + prosthetics).
 *  - `stash` is the Vault; `dungeon_select` is the Gravedigger's Gate; `aftermath` is the boss aftermath.
 *  - `character` takes `{ tab }` (equipment | body | stats | traumas | scrolls | tactics).
 */
export const SCREENS = [
  'title',
  'village',
  'character',
  'stash',
  'shop',
  'tree',
  'dungeon_select',
  'level_map',
  'room',
  'battle',
  'aftermath',
  'death',
  'extraction',
  'settings',
] as const;
export type ScreenId = (typeof SCREENS)[number];

export const GORE_LEVELS = ['off', 'reduced', 'full'] as const;
export type GoreLevel = (typeof GORE_LEVELS)[number];

export const COMBAT_SPEEDS = [1, 2, 4] as const;
export type CombatSpeed = (typeof COMBAT_SPEEDS)[number];

/** Internal resolution (GDD §12, ADR 0009). */
export const VIEW_W = 640;
export const VIEW_H = 360;

/** ADR 0003 music tracks. `src/audio` exports the same list; the coordinator keeps them equal. */
export const MUSIC_TRACKS = [
  'title',
  'village',
  'dungeon_ossuary',
  'dungeon_cathedral',
  'battle',
  'boss',
  'victory',
  'death',
  // --- post-MVP drowned abbey audio ---
  'dungeon_abbey',
] as const;
export type MusicTrackId = (typeof MUSIC_TRACKS)[number];

/** ADR 0003 SFX. */
export const SFX_IDS = [
  'ui_click',
  'ui_hover',
  'ui_open',
  'ui_close',
  'ui_error',
  'item_pickup',
  'item_drop',
  'item_rotate',
  'item_equip',
  'coins',
  'purchase',
  'sell',
  'door_creak',
  'footsteps_stone',
  'torch_ignite',
  'torch_crackle',
  'chest_open',
  'trap_spring',
  'curio_search',
  'swing_light',
  'swing_heavy',
  'hit_flesh',
  'hit_armor',
  'hit_bone',
  'block_shield',
  'parry',
  'crit_hit',
  'gunshot',
  'reload',
  'blood_splatter',
  'gore_squelch',
  'dismember',
  'bone_crunch',
  'decapitate',
  'hero_pain',
  'hero_death',
  'monster_growl',
  'monster_screech',
  'skeleton_rattle',
  'rat_squeal',
  'spell_fire',
  'spell_frost',
  'spell_shock',
  'spell_holy',
  'spell_blood',
  'spell_occult',
  'heal',
  'buff',
  'debuff',
  'stress_heartbeat',
  'affliction_sting',
  'virtue_chime',
  'deaths_door',
  'death_bell',
  'level_up',
  'boss_roar',
  'victory_sting',
  'descend',
  // --- post-MVP drowned abbey audio ---
  'sfx_water_drip',
  'sfx_splash_step',
  'sfx_eel_lash',
  'sfx_drown_gurgle',
  'sfx_tide_bell',
] as const;
export type SfxId = (typeof SFX_IDS)[number];

export const AUDIO_BUSES = ['master', 'music', 'sfx'] as const;
export type AudioBus = (typeof AUDIO_BUSES)[number];

// ===============================================================================================================
// CONTRACT ADDITIONS — ids the GDD implies but does not list. Chosen by `foundation`; each has a reason.
// New ids from other owners go below this line too, at the end of the relevant list.
// ===============================================================================================================

/**
 * Stats that are needed by GDD rules but are not in the §3.3 list (percent points, base 0):
 *  - `damage` / `damageTaken`: generic damage dealt / taken (usually with a `Modifier.when` condition:
 *    "silver ×2: +25% damage vs beasts and undead", "+20% fire damage", `glass_cannon`).
 *  - `lifesteal`: % of HP damage dealt that heals the attacker (`rune_blood`, "blood ×3: 6% lifesteal").
 *  - `healingReceived`: % more/less healing (`hopeless`, `sepsis`, …).
 *  - `stressDealt`: % more stress damage dealt.
 *  - `statusChance`: added to the chance of statuses the combatant applies.
 *  - `ambushChance`: % chance modifier of being ambushed (PER "ambush avoidance", darkness).
 *  - `priceMod`: % shop price change for buying (traumas, events).
 */
export const EXTRA_STAT_KEYS = [
  'damage',
  'damageTaken',
  'lifesteal',
  'healingReceived',
  'stressDealt',
  'statusChance',
  'ambushChance',
  'priceMod',
] as const;
export type ExtraStatKey = (typeof EXTRA_STAT_KEYS)[number];

export const STAT_KEYS = [...CORE_STAT_KEYS, ...EXTRA_STAT_KEYS] as const;
export type StatKey = CoreStatKey | ExtraStatKey;

/** Hero skills that need no weapon: the fallback when no weapon skill is usable, and the tactic actions. */
export const BASIC_SKILLS = ['unarmed_strike', 'defend', 'flee'] as const;
export type BasicSkillId = (typeof BASIC_SKILLS)[number];

/** Skills a hero can have from weapons, runes and basics. */
export const HERO_SKILLS = [...WEAPON_SKILLS, ...RUNE_SKILLS, ...BASIC_SKILLS] as const;
export type HeroSkillId = WeaponSkillId | RuneSkillId | BasicSkillId;

/**
 * Any skill. Enemy skills are content of src/data/enemies and are prefixed `enemy_` (e.g. `enemy_ghoul_claw`);
 * skills granted by tree notables are content of src/data/tree and are prefixed `tree_`.
 */
export type EnemySkillId = `enemy_${string}`;
export type TreeSkillId = `tree_${string}`;
export type SkillId = HeroSkillId | EnemySkillId | TreeSkillId | ImprovisedSkillId | HirelingSkillId;

// --- additions (sim-combat, ADR 0024 "the limb cliff"): improvised attacks --------------------------------------
/**
 * What a hero does with the body when the main-hand weapon cannot be used (a ruined weapon arm, a two-hander short
 * of an arm, an empty hand): each is granted by what the body still has (rules in docs/systems/combat.md §4).
 * Kept out of `HERO_SKILLS` / `HeroSkillId` on purpose (those are the weapon, rune and basic skills).
 */
export const IMPROVISED_SKILLS = ['punch', 'stump_bash', 'kick', 'headbutt', 'bite', 'shoulder_charge'] as const;
export type ImprovisedSkillId = (typeof IMPROVISED_SKILLS)[number];

/**
 * What an enemy is, for "damage vs beasts and undead", "stress to undead", phobias (`ossophobia` → undead/bone,
 * `hemophobia` → blood). Tier (elite, boss) is separate: ENEMY_TIERS.
 */
export const CREATURE_TAGS = ['undead', 'beast', 'human', 'cultist', 'vampire', 'eldritch', 'swarm', 'aquatic'] as const;
export type CreatureTag = (typeof CREATURE_TAGS)[number];

export const ENEMY_TIERS = ['minion', 'normal', 'elite', 'boss'] as const;
export type EnemyTier = (typeof ENEMY_TIERS)[number];

/**
 * Creatures that fight but are not in the §9.2 tables: the treasure `mimic` (§9.3) and the minion raised by the
 * `bone_thrall` spell (§6), which fights on the hero's side.
 */
export const EXTRA_CREATURES = ['mimic', 'summoned_bone_thrall'] as const;
export type ExtraCreatureId = (typeof EXTRA_CREATURES)[number];

export const CREATURES = [...ENEMIES, ...BOSSES, ...EXTRA_CREATURES] as const;
/** Anything with an `EnemyDef`. */
export type CreatureId = EnemyId | BossId | ExtraCreatureId;

/**
 * Body parts of non-humanoid body plans (ADR 0006). Humanoids use BODY_PARTS. A part has a ROLE that carries
 * the generic rules (vital parts kill at 0, arms weaken, legs slow), so the sim never switches on the id.
 */
export const CREATURE_PARTS = [
  ...BODY_PARTS,
  'foreL',
  'foreR',
  'hindL',
  'hindR',
  'tail',
  'wingL',
  'wingR',
  'mass',
  'core',
  'maw',
  'extraHead',
  'extraArmL',
  'extraArmR',
  'tentacle',
] as const;
export type CreaturePartId = (typeof CREATURE_PARTS)[number];

export const PART_ROLES = ['head', 'torso', 'arm', 'leg', 'tail', 'wing', 'mass', 'special'] as const;
export type PartRole = (typeof PART_ROLES)[number];

export const BODY_PART_ROLE = {
  head: 'head',
  torso: 'torso',
  armL: 'arm',
  armR: 'arm',
  legL: 'leg',
  legR: 'leg',
} as const satisfies Record<BodyPartId, PartRole>;

/** Default part list per body plan. `boss` plans list their parts in the EnemyDef. */
export const BODY_PLAN_PARTS = {
  humanoid: ['head', 'torso', 'armL', 'armR', 'legL', 'legR'],
  beast: ['head', 'torso', 'foreL', 'foreR', 'hindL', 'hindR'],
  swarm: ['mass'],
  amorphous: ['core', 'mass'],
  boss: [],
} as const satisfies Record<BodyPlanId, readonly CreaturePartId[]>;

/** What an item is (drives filters, belt rules, shop categories, icons). */
export const ITEM_KINDS = [
  'weapon',
  'offhand',
  'armor',
  'jewelry',
  'belt',
  'backpack',
  'pouch',
  'container',
  'consumable',
  'ammo',
  'oil',
  'rune',
  'scroll',
  'tome',
  'key',
  'valuable',
  'currency',
  'prosthetic',
] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** Kinds a belt quick slot accepts (ADR 0005: "consumables/torches/ammo"); the `torch` base is accepted too. */
export const BELT_ITEM_KINDS = ['consumable', 'ammo', 'oil'] as const satisfies readonly ItemKind[];

export const AFFIX_TYPES = ['prefix', 'suffix', 'curse'] as const;
export type AffixType = (typeof AFFIX_TYPES)[number];

/** Places with a stock of goods: village buildings with a counter plus the wandering dungeon peddler (§9.3). */
export const SHOPS = ['vault', 'market', 'smithy', 'apothecary', 'scriptorium', 'chapel', 'surgeon', 'peddler'] as const;
export type ShopId = (typeof SHOPS)[number];

/** Village services that are not "buy an item" (GDD §10). */
export const SERVICES = [
  'vault_expand',
  'pouch_upgrade',
  'socket_rune',
  'unsocket_rune',
  'stress_relief',
  'cure_affliction',
  'cure_trauma',
  'heal_wounds',
  'treat_wound',
  'fit_prosthetic',
  'eye_transplant',
  // --- post-MVP item durability (ADR 0031) ---
  'repair_item',
  'repair_all',
  // --- end post-MVP item durability ---
] as const;
export type ServiceId = (typeof SERVICES)[number];

export const SERVICE_BUILDING = {
  vault_expand: 'vault',
  pouch_upgrade: 'vault',
  socket_rune: 'smithy',
  unsocket_rune: 'smithy',
  stress_relief: 'chapel',
  cure_affliction: 'chapel',
  cure_trauma: 'chapel',
  heal_wounds: 'surgeon',
  treat_wound: 'surgeon',
  fit_prosthetic: 'surgeon',
  eye_transplant: 'surgeon',
  // --- post-MVP item durability (ADR 0031) ---
  repair_item: 'smithy',
  repair_all: 'smithy',
  // --- end post-MVP item durability ---
} as const satisfies Record<ServiceId, BuildingId>;

/** Tabs of the character screen (GDD §11). */
export const CHARACTER_TABS = ['equipment', 'body', 'stats', 'traumas', 'scrolls', 'tactics'] as const;
export type CharacterTab = (typeof CHARACTER_TABS)[number];

/** Rule-changing flags the sim checks by id. Keystones are rule flags; synergies and relics may add more. */
export const EXTRA_RULE_FLAGS = [
  'crits_cause_hemorrhage', // GDD §7.4 "blood ×5: crits cause hemorrhage" (heavy bleed on crit)
  'cannot_be_surprised',
  'ignore_darkness_stress',
  'stress_while_carried', // cursed_idol
  // contract-2: "+reach" of `trick_shift` (GDD §5.1). While a combatant has this flag (usually from an in-fight
  // buff), every single-target enemy skill it uses reaches one rank further than its `TargetSpec.ranks`.
  'extended_reach',
  // --- additions (sim-character): extra tree keystones beyond GDD §8 (rules in docs/systems/character.md) ---
  'unflinching',
  'night_hunter',
  'grave_pact',
  'iron_will',
] as const;
export type ExtraRuleFlagId = (typeof EXTRA_RULE_FLAGS)[number];
export const RULE_FLAGS = [...KEYSTONES, ...EXTRA_RULE_FLAGS] as const;
export type RuleFlagId = KeystoneId | ExtraRuleFlagId;

// --- tiny type guards ------------------------------------------------------------------------------------------

const has = <T extends string>(list: readonly T[], id: string): id is T => (list as readonly string[]).includes(id);

export const isItemBaseId = (id: string): id is ItemBaseId => has(ITEM_BASES, id);
export const isSpellId = (id: string): id is SpellId => has(SPELLS, id);
export const isScreenId = (id: string): id is ScreenId => has(SCREENS, id);
export const isOriginId = (id: string): id is OriginId => has(ORIGINS, id);
export const isDungeonId = (id: string): id is DungeonId => has(DUNGEONS, id);
export const isBuildingId = (id: string): id is BuildingId => has(BUILDINGS, id);
export const isCreatureId = (id: string): id is CreatureId => has(CREATURES, id);
export const isBodyPartId = (id: string): id is BodyPartId => has(BODY_PARTS, id);
export const isStatKey = (id: string): id is StatKey => has(STAT_KEYS, id);
export const isAttributeId = (id: string): id is AttributeId => has(ATTRIBUTES, id);

/** `scroll_pyre` → `pyre`; null when the base is not a scroll or tome. */
export function spellOfBase(base: string): SpellId | null {
  const m = /^(?:scroll|tome)_(.+)$/.exec(base);
  return m && m[1] !== undefined && isSpellId(m[1]) ? m[1] : null;
}

// --- post-MVP hirelings (ADR 0030) -----------------------------------------------------------------------------
/**
 * Hirelings: up to `HIRELINGS_MAX` hired fighters beside the hero (a party of `PARTY_MAX`). Class definitions
 * live in src/data/hirelings; their skills are `hireling_*` (used by the creature AI, never by hero tactics).
 */
export const HIRELING_CLASSES = ['sellsword', 'marksman', 'flagellant', 'plague_doctor'] as const;
export type HirelingClassId = (typeof HIRELING_CLASSES)[number];
export type HirelingSkillId = `hireling_${string}`;
/** The hero plus hirelings. */
export const PARTY_MAX = 4;
export const HIRELINGS_MAX = PARTY_MAX - 1;
/** A hireling's stress runs 0..this; at the top their nerve breaks (they desert after the fight). */
export const HIRELING_STRESS_MAX = 100;
export const HIRELING_MAX_LEVEL = 12;
export const isHirelingClassId = (id: string): id is HirelingClassId => has(HIRELING_CLASSES, id);
// --- end post-MVP hirelings ------------------------------------------------------------------------------------
