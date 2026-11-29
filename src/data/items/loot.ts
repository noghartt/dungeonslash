/**
 * Loot tables (GDD §9). Ids (agreed on the board with sim-world and sim-combat):
 *  - rooms, per dungeon d: `${d}_combat | _elite | _boss | _treasure | _treasure_locked | _curio | _event | _shrine |
 *    _trap | _merchant_stock` (`roomLootTable`). `_boss` is the hoard of the boss room; the boss's own drop is
 *    `boss_<bossId>`.
 *  - enemies (EnemyDef.loot): `enemy_minion`, `enemy_normal`, `enemy_elite`, `mimic`, `boss_<bossId>`
 *    (`enemyLootTable`).
 *  - curios: `curio_<curioId>`.
 *  - generic (events, shrines, effects `{ kind: 'loot' }`): `minor_trinkets`, `field_supplies`, `scrolls_any`,
 *    `valuables_any`, `gear_any`.
 * Depth gates live in the entries (`minDepth`) and in each base's `minIlvl`; light, magic find and gold find are
 * applied by `rollLoot` (sim/items).
 */
import { BOSSES, CURIOS, DUNGEONS } from '../ids';
import type { BossId, CreatureId, CurioId, DungeonId, EnemyTier, ItemBaseId, ItemKind, RoomType } from '../ids';
import type { IntRange, LootEntry, LootTableDef, LootTableId, RelicId } from '../../sim/types';
import { RELIC_DEFS } from './relics';
import { UNIQUE_RELIC_DEFS } from './uniques';

const k = (kind: ItemKind, weight: number, extra: Partial<LootEntry> = {}): LootEntry => ({ kind, weight, ...extra });
const b = (baseId: ItemBaseId, weight: number, extra: Partial<LootEntry> = {}): LootEntry => ({ baseId, weight, ...extra });
/** An entry that drops exactly this unique (on its own base). */
function u(relicId: RelicId, weight: number, extra: Partial<LootEntry> = {}): LootEntry {
  const relic = [...RELIC_DEFS, ...UNIQUE_RELIC_DEFS].find((r) => r.id === relicId);
  if (!relic) throw new Error(`loot: unknown relic ${relicId}`);
  return { baseId: relic.baseId, relicId, weight, ...extra };
}
const favoured = (ids: readonly ItemBaseId[], weight: number): LootEntry[] => ids.map((id) => b(id, weight));

function table(id: LootTableId, rolls: IntRange, entries: LootEntry[], gold?: IntRange): LootTableDef {
  return gold ? { id, rolls, entries, gold } : { id, rolls, entries };
}

/** Bases each dungeon drops more often (its biome's flavour). */
export const DUNGEON_FAVOURED: Record<DungeonId, readonly ItemBaseId[]> = {
  ossuary: [
    'bone_crown',
    'bone_ring',
    'bone_charm_necklace',
    'rune_holy',
    'mace',
    'gravedigger_shovel',
    'saint_finger_bone',
    'holy_water',
    'scroll_grave_chill',
    'scroll_corpse_explosion',
  ],
  crimson_cathedral: [
    'blood_ruby_ring',
    'blood_medallion',
    'ritual_dagger',
    'serrated_cleaver',
    'executioner_axe',
    'rune_blood',
    'blood_vial',
    'ruby',
    'scroll_sanguine_lance',
    'scroll_hemoplague',
  ],
  drowned_abbey: [
    'sapphire',
    'frost_resin',
    'rune_frost',
    'rune_storm',
    'spear',
    'silver_chain',
    'scroll_rime_shard',
    'scroll_storm_litany',
  ],
};

/** Bases each boss drops more often. */
export const BOSS_FAVOURED: Record<BossId, readonly ItemBaseId[]> = {
  bone_warden: ['bone_crown', 'bone_ring', 'bone_charm_necklace', 'war_scythe', 'rune_holy'],
  rat_mother: ['plague_doctor_mask', 'antidote', 'gravedigger_pack', 'bone_ring', 'scroll_hemoplague'],
  choir_of_teeth: ['rosary', 'eye_medallion', 'bone_reliquary', 'rune_void', 'scroll_whispers_of_the_void'],
  vicar_sanguis: ['blood_ruby_ring', 'blood_medallion', 'serrated_cleaver', 'rune_blood', 'flintlock_pistol'],
  bleeding_saint: ['medallion_of_saints', 'holy_censer', 'rune_holy', 'greater_blood_vial', 'saint_finger_bone'],
  red_bride: ['stiletto', 'silver_ring', 'blood_ruby_ring', 'ruby', 'oil_painting'],
  tidebound_abbess: ['sapphire', 'frost_resin', 'rune_frost', 'silver_chain', 'pilgrim_reliquary'],
};

/** Room types that have a loot table (rest / exit / merchant have none; the peddler uses `_merchant_stock`). */
export const LOOT_ROOM_TYPES = ['combat', 'elite', 'boss', 'treasure', 'curio', 'event', 'shrine', 'trap'] as const satisfies readonly RoomType[];

/**
 * Seed-based secret (`LootEntry.secret`): the grey cartridge exists only in saves whose master seed is 3 mod 7
 * (rollLoot needs the save seed in `opts.seed`).
 */
export const CARTRIDGE_SECRET = { mod: 7, rem: 3 } as const;

/** Uniques a boss drops (its own `boss_<id>` table), on top of BOSS_FAVOURED. */
export const BOSS_UNIQUES: Record<BossId, LootEntry[]> = {
  bone_warden: [u('the_wardens_ribs', 2)],
  rat_mother: [u('rat_kings_mantle', 2)],
  choir_of_teeth: [u('the_hymnal_of_teeth', 2), u('the_third_lid', 0.6), b('madmans_notes', 1)],
  vicar_sanguis: [b('old_blood_ichor', 2), u('the_vael_scourge', 0.5), b('pile_of_secrets', 0.6)],
  bleeding_saint: [u('the_weeping_censer', 2), b('saints_last_breath', 2)],
  red_bride: [u('the_red_brides_veil', 2), u('the_vael_scourge', 0.8), b('pile_of_secrets', 0.6)],
  tidebound_abbess: [u('tidecaller', 2), u('pearl_of_the_tide', 0.8)],
};

/** Moonlight shows itself only in the dark, deep down. */
const MOONLIGHT = { minDepth: 3, lightBands: ['pitch_black'] } satisfies Partial<LootEntry>;

function dungeonTables(d: DungeonId): LootTableDef[] {
  const fav = DUNGEON_FAVOURED[d];
  return [
    table(
      `${d}_combat`,
      [0, 2],
      [
        k('consumable', 30, { count: [1, 2] }),
        b('ration', 8),
        b('torch_bundle', 8),
        k('valuable', 12),
        k('weapon', 8),
        k('armor', 10),
        k('offhand', 4),
        k('jewelry', 4),
        k('scroll', 6),
        k('ammo', 4, { count: [3, 6] }),
        k('oil', 3),
        k('rune', 1, { minDepth: 2 }),
        b('crypt_key', 3),
        ...favoured(fav, 2),
      ],
      [3, 15],
    ),
    table(
      `${d}_elite`,
      [2, 3],
      [
        k('weapon', 14),
        k('armor', 14),
        k('offhand', 6),
        k('jewelry', 10),
        k('scroll', 10),
        k('tome', 0.6, { minDepth: 2 }),
        k('rune', 4),
        k('valuable', 14),
        k('consumable', 14, { count: [1, 2] }),
        k('belt', 3),
        k('backpack', 2),
        k('container', 2),
        // post-MVP (ADR 0029): the abbey's own uniques, in its tables only
        ...(d === 'drowned_abbey' ? [u('the_lampreys_tooth', 0.8), u('the_ringers_cowl', 0.8)] : []),
        ...favoured(fav, 3),
      ],
      [15, 40],
    ),
    table(
      `${d}_boss`,
      [4, 5],
      [
        k('weapon', 16),
        k('armor', 16),
        k('offhand', 8),
        k('jewelry', 14),
        k('scroll', 8),
        k('tome', 2),
        k('rune', 6),
        k('valuable', 14),
        k('backpack', 3),
        k('belt', 3),
        k('container', 3),
        b('greater_blood_vial', 4, { count: [1, 2] }),
        b('lethe_water', 1),
        u('pale_moonlight', 0.8, MOONLIGHT),
        ...(d === 'crimson_cathedral' ? [b('old_blood_ichor', 1)] : []),
        ...(d === 'ossuary' ? [u('the_everburning_brand', 1)] : []),
        ...favoured(fav, 4),
      ],
      [50, 120],
    ),
    table(
      `${d}_treasure`,
      [2, 3],
      [
        k('valuable', 25),
        k('jewelry', 10),
        k('weapon', 8),
        k('armor', 8),
        k('scroll', 8),
        k('consumable', 10, { count: [1, 2] }),
        k('container', 3),
        k('rune', 2),
        b('crypt_key', 3),
        ...favoured(fav, 2),
      ],
      [20, 60],
    ),
    table(
      `${d}_treasure_locked`,
      [3, 4],
      [
        k('valuable', 25),
        k('jewelry', 14),
        k('weapon', 12),
        k('armor', 12),
        k('scroll', 8),
        k('tome', 1, { minDepth: 2 }),
        k('rune', 5),
        k('container', 4),
        k('backpack', 2),
        b('return_bell', 2),
        b('lethe_water', 1),
        u('pale_moonlight', 0.5, MOONLIGHT),
        u('the_everburning_brand', 0.6, { minDepth: 2 }),
        ...(d === 'drowned_abbey' ? [u('the_ringers_cowl', 0.6)] : []),
        b('grey_cartridge', 2, { secret: CARTRIDGE_SECRET }),
        ...favoured(fav, 3),
      ],
      [50, 120],
    ),
    table(
      `${d}_curio`,
      [1, 2],
      [
        k('valuable', 20),
        k('consumable', 20),
        k('scroll', 8),
        k('jewelry', 5),
        k('rune', 2),
        b('crypt_key', 4),
        k('weapon', 3),
        k('armor', 3),
        u('take_this', 1.5, { maxDepth: 1 }),
        b('wall_roast', 0.5),
        ...favoured(fav, 2),
      ],
      [5, 20],
    ),
    table(
      `${d}_event`,
      [1, 2],
      [
        k('consumable', 20),
        k('valuable', 15),
        k('scroll', 8),
        k('jewelry', 6),
        k('weapon', 4),
        k('armor', 4),
        k('rune', 2),
        ...favoured(fav, 2),
      ],
      [5, 25],
    ),
    table(
      `${d}_shrine`,
      [1, 1],
      [
        k('scroll', 12),
        b('rune_holy', 4),
        b('holy_water', 8),
        b('rosary', 3),
        b('medallion_of_saints', 2),
        b('saint_finger_bone', 4),
        k('jewelry', 4),
        k('tome', 0.5, { minDepth: 2 }),
        u('the_jolly_sun', 0.4),
        b('saints_last_breath', 0.6),
      ],
    ),
    table(
      `${d}_trap`,
      [0, 1],
      [k('consumable', 10), k('ammo', 5, { count: [2, 5] }), k('weapon', 3), k('valuable', 3), b('crypt_key', 2), b('wall_roast', 0.6)],
      [0, 10],
    ),
    table(`${d}_merchant_stock`, [6, 9], [
      k('consumable', 30),
      k('scroll', 10),
      k('weapon', 6),
      k('armor', 6),
      k('jewelry', 4),
      k('oil', 6),
      k('ammo', 6, { count: [4, 8] }),
      k('rune', 2),
      k('container', 2),
      k('belt', 2),
      k('backpack', 1),
      b('return_bell', 2),
      ...favoured(fav, 2),
    ]),
  ];
}

const ENEMY_TABLES: LootTableDef[] = [
  table('enemy_minion', [0, 1], [k('consumable', 6), k('valuable', 3), k('ammo', 2, { count: [1, 3] }), b('ration', 2)], [0, 4]),
  table(
    'enemy_normal',
    [0, 1],
    [k('consumable', 10), k('valuable', 6), k('weapon', 3), k('armor', 3), k('jewelry', 1), k('scroll', 2), k('ammo', 2, { count: [2, 4] })],
    [1, 8],
  ),
  table(
    'enemy_elite',
    [1, 2],
    [
      k('weapon', 8),
      k('armor', 8),
      k('jewelry', 5),
      k('scroll', 5),
      k('rune', 2),
      k('valuable', 6),
      k('consumable', 6),
      u('pyramid_of_penance', 0.3, { minDepth: 3, lightBands: ['dark', 'pitch_black'] }),
    ],
    [10, 30],
  ),
  table(
    'mimic',
    [2, 4],
    [k('valuable', 20), k('jewelry', 10), k('weapon', 6), k('armor', 6), k('rune', 3), k('scroll', 5), k('tome', 0.5), u('big_fearsome_gun', 0.8)],
    [30, 80],
  ),
  ...BOSSES.map((boss) =>
    table(
      `boss_${boss}`,
      [2, 3],
      [k('weapon', 8), k('armor', 8), k('jewelry', 8), k('rune', 3), k('valuable', 6), k('tome', 1), ...favoured(BOSS_FAVOURED[boss], 6), ...BOSS_UNIQUES[boss]],
      [40, 100],
    ),
  ),
];

const CURIO_FAVOURED: Record<CurioId, LootEntry[]> = {
  coffin: [k('jewelry', 10), k('valuable', 12), b('ancient_coin', 8, { count: [1, 4] }), k('weapon', 4), k('armor', 4)],
  altar: [k('scroll', 12), b('holy_water', 6), b('saint_finger_bone', 4), b('rune_holy', 2), k('jewelry', 3)],
  bookshelf: [k('scroll', 20), k('tome', 1, { minDepth: 2 }), b('scroll_case', 3), b('madmans_notes', 1), b('grey_cartridge', 1.2, { secret: CARTRIDGE_SECRET })],
  corpse_pile: [
    k('consumable', 16, { count: [1, 2] }),
    b('ration', 6),
    b('ancient_coin', 4),
    k('weapon', 4),
    k('armor', 4),
    b('crypt_key', 3),
    b('the_lost_lunch', 1),
  ],
  reliquary: [b('bone_reliquary', 4), b('saint_finger_bone', 6), b('silver_chalice', 6), k('jewelry', 6), b('rune_holy', 2)],
};

const CURIO_TABLES: LootTableDef[] = CURIOS.map((curio) => table(`curio_${curio}`, [1, 2], CURIO_FAVOURED[curio], [0, 15]));

const GENERIC_TABLES: LootTableDef[] = [
  table('minor_trinkets', [1, 1], [k('valuable', 10), b('ancient_coin', 6, { count: [1, 3] }), k('jewelry', 2)], [2, 10]),
  table('field_supplies', [1, 2], [
    b('bandage', 10, { count: [1, 3] }),
    b('ration', 8),
    b('torch_bundle', 8),
    b('blood_vial', 6),
    b('splint', 3),
    b('antiseptic', 3),
    b('tourniquet', 3),
    b('antidote', 3),
    b('the_lost_lunch', 0.3),
  ]),
  table('scrolls_any', [1, 1], [k('scroll', 20), k('tome', 1, { minDepth: 2 })]),
  table('valuables_any', [1, 2], [k('valuable', 20)], [5, 20]),
  table('gear_any', [1, 1], [k('weapon', 10), k('offhand', 4), k('armor', 12), k('jewelry', 6)]),
  // the spoils of a desecrated shrine (shrine event `desecrate` success; sim-world wires it)
  table('shrine_desecrated', [1, 2], [k('valuable', 20), b('ancient_coin', 6, { count: [1, 3] }), k('jewelry', 4), u('the_stolen_halo', 1.5)], [5, 20]),
];

export const LOOT_TABLE_DEFS: LootTableDef[] = [...DUNGEONS.flatMap(dungeonTables), ...ENEMY_TABLES, ...CURIO_TABLES, ...GENERIC_TABLES];

/** Loot table of a room (DungeonDef.loot), null for rooms without one. `locked` picks the crypt-key chest. */
export function roomLootTable(dungeon: DungeonId, roomType: RoomType, opts: { locked?: boolean } = {}): LootTableId | null {
  if (roomType === 'treasure' && opts.locked) return `${dungeon}_treasure_locked`;
  if (roomType === 'merchant') return `${dungeon}_merchant_stock`;
  return (LOOT_ROOM_TYPES as readonly RoomType[]).includes(roomType) ? `${dungeon}_${roomType}` : null;
}

/** Loot table of an enemy (EnemyDef.loot): bosses and the mimic have their own, the rest go by tier. */
export function enemyLootTable(tier: EnemyTier, creature?: CreatureId): LootTableId {
  if (creature === 'mimic') return 'mimic';
  if (creature && (BOSSES as readonly string[]).includes(creature)) return `boss_${creature}`;
  if (tier === 'boss') return 'enemy_elite';
  return `enemy_${tier}`;
}
