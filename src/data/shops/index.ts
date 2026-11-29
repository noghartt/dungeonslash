/**
 * Shop definitions (GDD §10): one per village building with a counter, plus the wandering dungeon peddler (§9.3).
 * Registry owned by sim-world; prices are percentages of `itemValue` (sim/items). Stock scales with the deepest
 * level reached (sim/village.stockShop). Tables: docs/systems/world.md "Economy".
 */
import type { ShopId } from '../ids';
import type { ShopDef } from '../../sim/types';

export const SHOP_DEFS: readonly ShopDef[] = [
  {
    id: 'market',
    building: 'market',
    name: 'The Pale Market',
    keeper: 'Old Maud',
    barks: ['Everything has a price, hunter. Even what you dragged up from below.', 'Bones, coins, teeth. I buy it all.', 'Rations and rope. The dark is hungry; so will you be.'],
    // R4 (#709): basics; sim/village adds the cheapest base of every weapon type and armour slot (cheapestPerClass)
    staples: ['ration', 'torch_bundle', 'bandage', 'torch', 'lantern', 'rope_belt', 'satchel', 'rusted_shortsword', 'hatchet', 'wooden_buckler', 'tattered_robe', 'leather_hood', 'cloth_trousers', 'worn_boots', 'leather_gloves'],
    stock: [
      { kinds: ['armor'], count: [1, 2], rarities: { common: 80, magic: 20 } },
      { kinds: ['jewelry'], count: [0, 1], rarities: { common: 60, magic: 40 } },
      { baseIds: ['coin_purse', 'crypt_key'], count: [1, 2] },
    ],
    buyPct: 100,
    sellPct: 35,
    buys: 'all',
    services: [],
  },
  {
    id: 'smithy',
    building: 'smithy',
    name: 'Iron & Ichor',
    keeper: 'Brother Anvil',
    barks: ['Steel remembers every skull it split.', 'Bring me runes and I will wake your blade.', 'That edge is a disgrace. Buy another.'],
    // R4 (#709): every origin's kit tools are always in stock (templar, hunter, occultist, gravedigger)
    staples: ['rusted_shortsword', 'hatchet', 'mace', 'spear', 'longsword', 'kite_shield', 'serrated_cleaver', 'flintlock_pistol', 'ritual_dagger', 'grimoire_catalyst', 'gravedigger_shovel', 'lantern', 'wooden_buckler', 'leather_jerkin', 'leather_greaves', 'chainmail', 'hunter_coat', 'repair_kit'], // repair_kit: post-MVP item durability
    stock: [
      { kinds: ['weapon'], count: [3, 5], rarities: { common: 60, magic: 32, rare: 8 } },
      { kinds: ['offhand'], count: [1, 2], rarities: { common: 65, magic: 30, rare: 5 } },
      { kinds: ['armor'], count: [3, 4], rarities: { common: 60, magic: 32, rare: 8 } },
      { kinds: ['rune'], count: [0, 1] },
    ],
    buyPct: 110,
    sellPct: 45,
    buys: ['weapon', 'offhand', 'armor', 'jewelry', 'rune'],
    services: ['socket_rune', 'unsocket_rune'],
  },
  {
    id: 'apothecary',
    building: 'apothecary',
    name: 'The Apothecary',
    keeper: 'Mistress Hollow',
    barks: ['A tincture for every wound. Mostly.', 'Do not drink the green one before supper.', 'Bleeding? Splendid. I have just the thing.'],
    staples: ['bandage', 'tourniquet', 'splint', 'antiseptic', 'smelling_salts', 'blood_vial', 'antidote', 'ration', 'torch_bundle', 'quicksilver_bullets', 'return_bell', 'field_surgery_kit', 'repair_kit'], // repair_kit: post-MVP item durability
    stock: [
      { baseIds: ['greater_blood_vial', 'laudanum', 'field_surgery_kit', 'fire_bomb', 'throwing_knives'], count: [2, 4] },
      { kinds: ['oil'], count: [1, 3] },
      { baseIds: ['apothecary_box'], count: [0, 1] },
    ],
    buyPct: 110,
    sellPct: 45,
    buys: ['consumable', 'ammo', 'oil'],
    services: [],
  },
  {
    id: 'scriptorium',
    building: 'scriptorium',
    name: 'The Scriptorium',
    keeper: 'The Blind Scribe',
    barks: ['Ink and blood are cousins.', 'Read carefully. Some pages read back.', 'A scroll burns once. A tome burns forever.'],
    staples: ['scroll_case', 'grimoire_catalyst', 'ritual_dagger', 'occult_vestments'],
    stock: [
      { kinds: ['scroll'], count: [3, 5] },
      { kinds: ['tome'], count: [0, 1] },
    ],
    buyPct: 115,
    sellPct: 45,
    buys: ['scroll', 'tome'],
    services: [],
  },
  {
    id: 'vault',
    building: 'vault',
    name: 'The Vault',
    keeper: 'Warden Crane',
    barks: ['What goes in the Vault stays in the Vault.', 'More shelves? It can be arranged. For a price.', 'Your pouch is the only thing the dark cannot take.'],
    staples: ['scroll_case', 'apothecary_box', 'coin_purse', 'relic_case', 'leather_belt', 'rucksack'],
    stock: [{ baseIds: ['bandolier', 'gravedigger_pack', 'pilgrim_reliquary'], count: [0, 2] }],
    buyPct: 110,
    sellPct: 40,
    buys: ['container', 'belt', 'backpack'],
    services: ['vault_expand', 'pouch_upgrade'],
  },
  {
    id: 'chapel',
    building: 'chapel',
    name: 'Chapel of Ash',
    keeper: 'Mother Cinder',
    barks: ['Kneel. The ash forgives what the blood cannot.', 'Your mind is a cracked bell, child.', 'Lethe\u2019s water: drink, and forget a road you walked.'],
    staples: ['lethe_water'],
    stock: [{ baseIds: ['holy_water'], count: [1, 2] }],
    buyPct: 100,
    sellPct: 40,
    buys: ['valuable'],
    services: ['stress_relief', 'cure_affliction', 'cure_trauma'],
  },
  {
    id: 'surgeon',
    building: 'surgeon',
    name: 'Surgeon\u2019s Hall',
    keeper: 'Doctor Vesalius Graft',
    barks: ['Lie still. The saw is dull, but I am not.', 'An arm for an arm. Brass, mind you.', 'Eyes are cheap. Seeing is expensive.'],
    staples: ['hook_hand', 'peg_leg', 'glass_eye', 'splint', 'field_surgery_kit'],
    stock: [{ baseIds: ['clockwork_arm', 'iron_leg', 'eldritch_eye'], count: [0, 2] }],
    buyPct: 100,
    sellPct: 40,
    buys: ['prosthetic'],
    services: ['heal_wounds', 'treat_wound', 'fit_prosthetic', 'eye_transplant'],
  },
  {
    id: 'peddler',
    name: 'Wandering Peddler',
    keeper: 'the Peddler',
    barks: ['Coin, hunter. Only coin.', 'Prices are higher down here. So is the risk of not buying.', 'You will not find another of me before the boss.'],
    staples: ['ration', 'torch_bundle', 'bandage'],
    stock: [
      { baseIds: ['blood_vial', 'tourniquet', 'splint', 'antiseptic', 'smelling_salts', 'antidote', 'return_bell', 'crypt_key'], count: [2, 3] },
      { kinds: ['scroll'], count: [0, 1] },
      { kinds: ['weapon', 'armor', 'jewelry'], count: [1, 2], rarities: { common: 30, magic: 50, rare: 20 } },
    ],
    buyPct: 175,
    sellPct: 25,
    buys: 'all',
    services: [],
  },
];

const BY_ID = new Map<ShopId, ShopDef>(SHOP_DEFS.map((s) => [s.id, s]));

export function findShop(id: string): ShopDef | undefined {
  return BY_ID.get(id as ShopId);
}

export function getShop(id: ShopId): ShopDef {
  const def = BY_ID.get(id);
  if (!def) throw new Error(`unknown shop: ${id}`);
  return def;
}

/** The shop that sits in a building (vault, market, smithy, apothecary, scriptorium, chapel, surgeon). */
export function shopOfBuilding(building: string): ShopDef | undefined {
  return SHOP_DEFS.find((s) => s.building === building);
}

/** GDD §7.1 / §10 economy constants (docs/systems/world.md). */
export const VAULT_UPGRADE_COSTS = [250, 500, 900, 1400, 2100, 3000, 4200] as const;
export const POUCH_UPGRADE_COST = 600;
export const POUCH_SIZES = [2, 3] as const;
export const RUNE_SOCKET_COST = 75;
export const RUNE_UNSOCKET_COST = 120;
export const STRESS_RELIEF_BASE = 40;
export const STRESS_RELIEF_PER_POINT = 1;
export const CURE_AFFLICTION_COST = 250;
/** Fallback prices when a definition has none. */
export const DEFAULT_TRAUMA_CURE_COST = 300;
export const DEFAULT_WOUND_COST = 120;
export const DEFAULT_FIT_COST = 200;
