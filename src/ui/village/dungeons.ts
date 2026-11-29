/**
 * Dungeon card view models & Gate loadout helpers (GDD §9, §10).
 *
 * Reads canonical dungeon definitions directly from `src/data/dungeons` and loadout warnings directly from
 * `src/sim/run.loadoutWarnings(state)` — zero duplicated rules or content.
 */
import { DUNGEON_DEFS, getDungeon } from '../../data/dungeons';
import { findEnemy } from '../../data/enemies';
import type { BuildingId, CreatureTag, DungeonId, TagId } from '../../data/ids';
import { partMaxHp, totalHp } from '../../sim/body';
import { tunedLevel } from '../../sim/combat';
import { countItems, heroGrids } from '../../sim/inventory';
import { isDungeonUnlocked, loadoutWarnings } from '../../sim/run';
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
  readonly dangerTier?: 1 | 2 | 3 | 4 | 5;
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
  /** Depth-1 room tuned level from `sim/combat.tunedLevel(id, 1)`. */
  readonly tunedLevel: number;
  /** Depth-1 boss tuned level from `sim/combat.tunedLevel(id, 1, 'boss')`. */
  readonly bossTunedLevel: number;
  /** Minimum recommended hero level from `DungeonDef.recommendedLevel` (retained for data inspection). */
  readonly recommendedLevel: number | null;
  /** Display text for `DungeonDef.recommendedLevel` ("Lv 4+" or "Lv 4–6"), or null when omitted. */
  readonly recommendedLevelLabel: string | null;
  /** What the Gate says while the dungeon is locked: its own rule's words (`DungeonDef.unlock.hint`) or the common line. */
  readonly lockHint: string;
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

/**
 * Neutral in-world hints driven purely by `DungeonDef.available` and the unlock state (`sim/run.isDungeonUnlocked`).
 * A dungeon with a rule of its own (`DungeonDef.unlock`, the Drowned Abbey) says it in its own words: `lockHint`.
 */
export const SEALED_HINT = 'The seal holds. Nothing has come back from behind it.';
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
    tunedLevel: tunedLevel(def.id, 1),
    bossTunedLevel: tunedLevel(def.id, 1, 'boss'),
    recommendedLevel: rec.min,
    recommendedLevelLabel: rec.label,
    lockHint: def.unlock?.hint ?? LOCKED_HINT,
  };
}

export function listDungeons(): DungeonCardInfo[] {
  return DUNGEON_DEFS.map((def) => toDungeonCardInfo(def));
}

/** Can the hero walk in? The dungeon exists (`available`) and the Gate has opened it (`sim/run.isDungeonUnlocked`). */
export function dungeonEnterable(state: Pick<GameState, 'village'>, card: Pick<DungeonCardInfo, 'id' | 'available'>): boolean {
  return card.available && isDungeonUnlocked(state, card.id);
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
  // Surgeon's Hall carries field_surgery_kit as a guaranteed staple at 100% buyPct (Apothecary only rolls it randomly, #1064)
  no_surgery_kit: { label: 'Surgeon', kind: 'shop', building: 'surgeon' },
  no_backpack: { label: 'Market', kind: 'shop', building: 'market' },
  unspent_points: { label: 'Tree', kind: 'tree' },
  unprepared_scrolls: { label: 'Hero', kind: 'character', tab: 'gear' },
  wounded: { label: 'Surgeon', kind: 'shop', building: 'surgeon' },
  low_hp: { label: 'Surgeon', kind: 'shop', building: 'surgeon' },
  afflicted: { label: 'Chapel', kind: 'shop', building: 'chapel' },
  stressed: { label: 'Chapel', kind: 'shop', building: 'chapel' },
  // post-MVP hirelings (ADR 0030)
  company_unpaid: { label: 'Company', kind: 'character', tab: 'company' },
  company_rations: { label: 'Market', kind: 'shop', building: 'market' },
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

export interface VitalPartSummary {
  readonly part: 'head' | 'torso';
  readonly label: 'Head' | 'Torso';
  readonly hp: number;
  readonly max: number;
  readonly pct: number;
}

/** Quick supply & vital-part counts shown in the Gate loadout summary strip (`countItems` includes equipment once). */
export function loadoutSnapshot(state: GameState): {
  hp: number;
  maxHp: number;
  head: { hp: number; max: number };
  torso: { hp: number; max: number };
  weakestVital: VitalPartSummary;
  stress: number;
  rations: number;
  torches: number;
  beltUsed: number;
  beltMax: number;
} {
  const h = state.hero;
  if (!h) {
    const fallback: VitalPartSummary = { part: 'torso', label: 'Torso', hp: 0, max: 1, pct: 0 };
    return {
      hp: 0,
      maxHp: 1,
      head: { hp: 0, max: 1 },
      torso: { hp: 0, max: 1 },
      weakestVital: fallback,
      stress: 0,
      rations: 0,
      torches: 0,
      beltUsed: 0,
      beltMax: 0,
    };
  }
  const stats = computeStats(h);
  const maxHp = Math.max(1, stats.stats.maxHp);
  const headMax = Math.max(1, partMaxHp(maxHp, 'head'));
  const torsoMax = Math.max(1, partMaxHp(maxHp, 'torso'));
  const headHp = Math.max(0, h.body.parts.head.hp);
  const torsoHp = Math.max(0, h.body.parts.torso.hp);
  const headPct = headHp / headMax;
  const torsoPct = torsoHp / torsoMax;
  const weakestVital: VitalPartSummary =
    torsoPct <= headPct
      ? { part: 'torso', label: 'Torso', hp: torsoHp, max: torsoMax, pct: torsoPct }
      : { part: 'head', label: 'Head', hp: headHp, max: headMax, pct: headPct };
  const rations = countItems(h, 'ration');
  const torches = countItems(h, 'torch_bundle') + countItems(h, 'torch') + countItems(h, 'lantern');
  const belt = heroGrids(h).belt;
  return {
    hp: totalHp(h.body),
    maxHp,
    head: { hp: headHp, max: headMax },
    torso: { hp: torsoHp, max: torsoMax },
    weakestVital,
    stress: h.mind.stress,
    rations,
    torches,
    beltUsed: belt?.items.length ?? 0,
    beltMax: belt ? belt.w * belt.h : 0,
  };
}
