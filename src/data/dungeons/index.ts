/**
 * Dungeon definitions (GDD §9.2). Registry owned by sim-world.
 *
 * Loot table ids follow sim-items' naming (`${dungeon}_${roomType}`, see src/data/items). Room weights are the
 * relative frequency of each rolled room type; the level generator adds placement rules on top (docs/systems/world.md).
 */
import type { DungeonId } from '../ids';
import { DUNGEON_BOSSES, DUNGEON_ENEMIES, ELITES } from '../ids';
import type { DungeonDef, LootTableId } from '../../sim/types';
import type { RoomType } from '../ids';

const ROOM_LOOT_TYPES = ['combat', 'elite', 'boss', 'treasure', 'curio', 'event', 'shrine', 'trap'] as const satisfies readonly RoomType[];

function lootFor(dungeon: DungeonId): Partial<Record<RoomType, LootTableId>> {
  const out: Partial<Record<RoomType, LootTableId>> = {};
  for (const t of ROOM_LOOT_TYPES) out[t] = `${dungeon}_${t}`;
  out.merchant = `${dungeon}_merchant_stock`;
  return out;
}

const isElite = (id: string): boolean => (ELITES as readonly string[]).includes(id);

/** Default room-type weights (boss is placed, never rolled). */
const BASE_WEIGHTS: Partial<Record<RoomType, number>> = {
  combat: 34,
  elite: 8,
  treasure: 9,
  curio: 12,
  trap: 7,
  shrine: 5,
  rest: 6,
  merchant: 4,
  event: 10,
  exit: 2,
};

export const DUNGEON_DEFS: readonly DungeonDef[] = [
  {
    id: 'ossuary',
    name: 'The Ossuary',
    subtitle: 'catacombs of bone',
    description:
      'Beneath Gravenhold the dead were stacked until the walls became bone. Something down there still keeps count, and the count is never finished.',
    available: true,
    recommendedLevel: 1,
    dangerTier: 1,
    enemies: DUNGEON_ENEMIES.ossuary.filter((e) => !isElite(e)),
    elites: DUNGEON_ENEMIES.ossuary.filter(isElite),
    bosses: [...DUNGEON_BOSSES.ossuary],
    roomWeights: { ...BASE_WEIGHTS, curio: 14, trap: 8, event: 10 },
    rows: [9, 12],
    nodesPerRow: [2, 4],
    music: 'dungeon_ossuary',
    loot: lootFor('ossuary'),
    favouredTags: ['bone', 'silver', 'iron'],
  },
  {
    id: 'crimson_cathedral',
    name: 'The Crimson Cathedral',
    subtitle: 'blood cult',
    description:
      'The cathedral bleeds from its stained glass. Its congregation never left: they kneel in the nave, they whip their backs raw, they sing in a choir that has no tongues.',
    available: true,
    // sim-combat pass 2: tuned as the second dungeon, one tier after the Ossuary at equal depth
    recommendedLevel: 4,
    dangerTier: 2,
    enemies: DUNGEON_ENEMIES.crimson_cathedral.filter((e) => !isElite(e)),
    elites: DUNGEON_ENEMIES.crimson_cathedral.filter(isElite),
    bosses: [...DUNGEON_BOSSES.crimson_cathedral],
    roomWeights: { ...BASE_WEIGHTS, combat: 36, elite: 9, shrine: 7, event: 12, curio: 11 },
    rows: [10, 12],
    nodesPerRow: [2, 4],
    music: 'dungeon_cathedral',
    loot: lootFor('crimson_cathedral'),
    favouredTags: ['blood', 'holy', 'flame'],
  },
  {
    id: 'drowned_abbey',
    name: 'The Drowned Abbey',
    subtitle: 'tide-sunk cloister',
    description: 'A cloister the sea took back. At low tide its bells still ring under the water, and something below answers them.',
    // post-MVP (ADR 0029): the third dungeon, one tier after the Cathedral at equal depth
    available: true,
    recommendedLevel: 12,
    dangerTier: 3,
    enemies: DUNGEON_ENEMIES.drowned_abbey.filter((e) => !isElite(e)),
    elites: DUNGEON_ENEMIES.drowned_abbey.filter(isElite),
    bosses: [...DUNGEON_BOSSES.drowned_abbey],
    roomWeights: { ...BASE_WEIGHTS, combat: 36, elite: 9, curio: 11, trap: 8, shrine: 6, event: 12 },
    rows: [10, 12],
    nodesPerRow: [2, 4],
    // the abbey's own track (`dungeon_abbey`) is the audio worker's; the director picks the track by dungeon id
    music: 'dungeon_ossuary',
    loot: lootFor('drowned_abbey'),
    favouredTags: ['frost', 'void'],
    unlock: { dungeon: 'crimson_cathedral', depth: 1, hint: 'The tide has not withdrawn. It will, for whoever has put down the shepherd of the Crimson Cathedral.' },
    flood: {
      chancePct: 30,
      perDepthPct: 8,
      maxPct: 55,
      never: ['rest', 'merchant', 'exit', 'boss'],
      lightLoss: 4,
      name: 'Knee-deep water',
      text: 'Black water stands knee-deep here. It drags at your legs, and the torch spits in the spray.',
      bonus: {
        modifiers: [
          { target: 'speed', kind: 'more', value: -10 },
          { target: 'dodge', kind: 'flat', value: -8 },
        ],
      },
    },
  },
];

const BY_ID = new Map<DungeonId, DungeonDef>(DUNGEON_DEFS.map((d) => [d.id, d]));

export function findDungeon(id: string): DungeonDef | undefined {
  return BY_ID.get(id as DungeonId);
}

export function getDungeon(id: DungeonId): DungeonDef {
  const def = BY_ID.get(id);
  if (!def) throw new Error(`unknown dungeon: ${id}`);
  return def;
}

/** Boss of a depth: index depth − 1, cycling for endless depths. */
export function bossForDepth(dungeon: DungeonId, depth: number): DungeonDef['bosses'][number] {
  const def = getDungeon(dungeon);
  const i = (Math.max(1, Math.floor(depth)) - 1) % def.bosses.length;
  return def.bosses[i] as DungeonDef['bosses'][number];
}

export { ROOM_EVENTS, CURIO_EVENTS, TRAP_EVENTS, SHRINE_EVENTS, REST_EVENTS, TREASURE_EVENTS, EXIT_EVENTS, FALLBACK_EVENTS, ABBEY_ROOM_EVENTS } from './rooms';
