/**
 * Dungeon card view models & Gate loadout helpers (GDD §9, §10).
 *
 * Reads canonical dungeon definitions directly from `src/data/dungeons` and loadout warnings directly from
 * `src/sim/run.loadoutWarnings(state)` — zero duplicated rules or content.
 */
import { DUNGEON_DEFS, getDungeon } from '../../data/dungeons';
import { findEnemy } from '../../data/enemies';
import type { BuildingId, CreatureTag, DungeonId, TagId } from '../../data/ids';
import { totalHp } from '../../sim/body';
import { countItems, heroGrids } from '../../sim/inventory';
import { loadoutWarnings } from '../../sim/run';
import type { LoadoutWarning } from '../../sim/run';
import { computeStats } from '../../sim/stats';
import type { DungeonDef, GameState, IntRange } from '../../sim/types';

export type { LoadoutWarning };

/**
 * Accepts both contract-6 (`recommendedLevel?: number`, `dangerTier?: 1..5`) and
 * contract-7 (`recommendedLevel?: number | IntRange`).
 */
export interface DungeonTierFields {
  readonly recommendedLevel?: number | IntRange;
  readonly dangerTier?: 1 | 2 | 3 | 4 | 5 | string;
}

export interface DungeonCardInfo {
  readonly id: DungeonId;
  readonly name: string;
  readonly subtitle: string;
  readonly description: string;
  readonly available: boolean;
  readonly enemyFamilies: readonly string[];
  readonly enemyNames: readonly string[];
  readonly firstBossName: string | null;
  readonly favouredTags: readonly TagId[];
  /** Danger tier label from `DungeonDef.dangerTier`, or null when omitted. */
  readonly dangerTier: string | null;
  /** Minimum recommended hero level from `DungeonDef.recommendedLevel` (used to flag under-levelled heroes). */
  readonly recommendedLevel: number | null;
  /** Display text for `DungeonDef.recommendedLevel` ("Lv 4+" or "Lv 4–6"), or null when omitted. */
  readonly recommendedLevelLabel: string | null;
}

const CREATURE_TAG_LABEL: Readonly<Record<CreatureTag, string>> = {
  undead: 'Undead',
  beast: 'Beast',
  human: 'Human',
  cultist: 'Cultist',
  vampire: 'Vampire',
  eldritch: 'Eldritch',
  swarm: 'Swarm',
  aquatic: 'Aquatic',
};

const ROMAN_TIERS = ['I', 'II', 'III', 'IV', 'V'] as const;

/** Neutral in-world hints driven purely by `DungeonDef.available` and `village.unlockedDungeons`. */
export const SEALED_HINT = 'The tide has not withdrawn. The seal holds.';
export const LOCKED_HINT = 'Locked. Clear an open dungeon to break the ward.';

function titleWords(id: string): string {
  return id
    .split('_')
    .map((part) => (part ? `${part[0]!.toUpperCase()}${part.slice(1)}` : ''))
    .join(' ');
}

function deriveFamilies(enemyIds: readonly string[]): string[] {
  const seen = new Set<CreatureTag>();
  for (const id of enemyIds) {
    const def = findEnemy(id);
    if (!def) continue;
    for (const tag of def.tags) seen.add(tag);
  }
  return [...seen].map((tag) => CREATURE_TAG_LABEL[tag]);
}

function deriveEnemyNames(enemyIds: readonly string[], eliteIds: readonly string[]): string[] {
  const eliteSet = new Set<string>(eliteIds);
  return enemyIds.map((id) => {
    const def = findEnemy(id);
    const name = def?.name ?? titleWords(id);
    const isElite = def ? def.tier === 'elite' : eliteSet.has(id);
    return isElite ? `${name} (Elite)` : name;
  });
}

function formatDangerTier(tier: DungeonTierFields['dangerTier']): string | null {
  if (typeof tier === 'string') {
    const trimmed = tier.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof tier === 'number' && Number.isFinite(tier) && tier >= 1) {
    const n = Math.floor(tier);
    const roman = ROMAN_TIERS[n - 1];
    return roman ? `Tier ${roman}` : `Tier ${n}`;
  }
  return null;
}

function parseRecommendedLevel(raw: DungeonTierFields['recommendedLevel']): { min: number | null; label: string | null } {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 1) {
    const n = Math.floor(raw);
    return { min: n, label: `Lv ${n}+` };
  }
  if (Array.isArray(raw) && raw.length >= 2) {
    const lo = Number(raw[0]);
    const hi = Number(raw[1]);
    if (Number.isFinite(lo) && lo >= 1) {
      const min = Math.floor(lo);
      const max = Number.isFinite(hi) && hi >= min ? Math.floor(hi) : min;
      return { min, label: max > min ? `Lv ${min}–${max}` : `Lv ${min}` };
    }
  }
  return { min: null, label: null };
}

export function toDungeonCardInfo(def: Omit<DungeonDef, 'recommendedLevel' | 'dangerTier'> & DungeonTierFields): DungeonCardInfo {
  const allEnemyIds = [...def.enemies, ...def.elites];
  const firstBossId = def.bosses[0];
  const firstBossName = firstBossId ? (findEnemy(firstBossId)?.name ?? titleWords(firstBossId)) : null;
  const rec = parseRecommendedLevel(def.recommendedLevel);
  return {
    id: def.id,
    name: def.name,
    subtitle: def.subtitle,
    description: def.description,
    available: def.available,
    enemyFamilies: deriveFamilies(allEnemyIds),
    enemyNames: deriveEnemyNames(allEnemyIds, def.elites),
    firstBossName,
    favouredTags: def.favouredTags,
    dangerTier: formatDangerTier(def.dangerTier),
    recommendedLevel: rec.min,
    recommendedLevelLabel: rec.label,
  };
}

export function listDungeons(): DungeonCardInfo[] {
  return DUNGEON_DEFS.map((def) => toDungeonCardInfo(def));
}

export function dungeonName(id: DungeonId): string {
  return getDungeon(id).name;
}

export type WarningFix =
  | { label: string; kind: 'stash' }
  | { label: string; kind: 'character'; tab?: string }
  | { label: string; kind: 'tree' }
  | { label: string; kind: 'shop'; building: BuildingId };

/** Direct mapping from `sim/run.loadoutWarnings` IDs to the village screen that fixes them. */
const WARNING_FIX_BY_ID: Readonly<Record<string, WarningFix>> = {
  no_weapon: { label: 'Hero', kind: 'character', tab: 'gear' },
  no_rations: { label: 'Market', kind: 'shop', building: 'market' },
  few_rations: { label: 'Market', kind: 'shop', building: 'market' },
  no_light: { label: 'Market', kind: 'shop', building: 'market' },
  no_torches: { label: 'Market', kind: 'shop', building: 'market' },
  no_belt: { label: 'Market', kind: 'shop', building: 'market' },
  empty_belt: { label: 'Vault', kind: 'stash' },
  no_meds: { label: 'Apothecary', kind: 'shop', building: 'apothecary' },
  no_backpack: { label: 'Market', kind: 'shop', building: 'market' },
  unspent_points: { label: 'Tree', kind: 'tree' },
  unprepared_scrolls: { label: 'Hero', kind: 'character', tab: 'gear' },
  wounded: { label: 'Surgeon', kind: 'shop', building: 'surgeon' },
  low_hp: { label: 'Surgeon', kind: 'shop', building: 'surgeon' },
  afflicted: { label: 'Chapel', kind: 'shop', building: 'chapel' },
  stressed: { label: 'Chapel', kind: 'shop', building: 'chapel' },
};

const DEFAULT_FIX: WarningFix = { label: 'Vault', kind: 'stash' };

/** Ask `sim/run.loadoutWarnings(state)` directly. */
export function getLoadoutWarnings(state: GameState): LoadoutWarning[] {
  return loadoutWarnings(state);
}

/** Pick the one-click fix destination for a `sim/run.loadoutWarnings` entry by its canonical ID. */
export function fixForWarning(warning: LoadoutWarning): WarningFix {
  return WARNING_FIX_BY_ID[warning.id] ?? DEFAULT_FIX;
}

/** Quick supply counts shown in the Gate loadout summary strip (`countItems` includes equipment once). */
export function loadoutSnapshot(state: GameState): {
  hp: number;
  maxHp: number;
  stress: number;
  rations: number;
  torches: number;
  beltUsed: number;
  beltMax: number;
} {
  const h = state.hero;
  if (!h) return { hp: 0, maxHp: 1, stress: 0, rations: 0, torches: 0, beltUsed: 0, beltMax: 0 };
  const stats = computeStats(h);
  const rations = countItems(h, 'ration');
  const torches = countItems(h, 'torch_bundle') + countItems(h, 'torch') + countItems(h, 'lantern');
  const belt = heroGrids(h).belt;
  return {
    hp: totalHp(h.body),
    maxHp: Math.max(1, stats.stats.maxHp),
    stress: h.mind.stress,
    rations,
    torches,
    beltUsed: belt?.items.length ?? 0,
    beltMax: belt ? belt.w * belt.h : 0,
  };
}
