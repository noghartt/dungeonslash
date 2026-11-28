/**
 * Dungeon metadata & loadout check helpers for Gravedigger's Gate (GDD §9, §10).
 *
 * Reads `src/data/dungeons/index.ts` automatically once sim-world merges it, falling back to canonical GDD §9.2
 * metadata enriched from `src/data/enemies`. Calls `sim/run.loadoutWarnings(state)` first and falls back cleanly
 * only while `sim/run` is still a contract stub.
 */
import { isNotImplemented } from '../../core/errors';
import {
  DUNGEONS,
  DUNGEON_BOSSES,
  DUNGEON_ENEMIES,
  ELITES,
  MVP_DUNGEONS,
  STRESS_RESOLVE_THRESHOLD,
} from '../../data/ids';
import type { BuildingId, CreatureTag, DungeonId, TagId } from '../../data/ids';
import { findEnemy } from '../../data/enemies';
import { totalHp } from '../../sim/body';
import { carriedItems } from '../../sim/inventory';
import { loadoutWarnings as simLoadoutWarnings } from '../../sim/run';
import { computeStats } from '../../sim/stats';
import type { DungeonDef, GameState } from '../../sim/types';

export interface DungeonCardInfo {
  readonly id: DungeonId;
  readonly name: string;
  readonly subtitle: string;
  readonly description: string;
  readonly available: boolean;
  readonly unlockHint: string;
  readonly enemyFamilies: readonly string[];
  readonly enemyNames: readonly string[];
  readonly firstBossName: string | null;
  readonly favouredTags: readonly TagId[];
}

interface DungeonDataModule {
  DUNGEON_DEFS?: Partial<Record<DungeonId, DungeonDef>> | readonly DungeonDef[];
  getDungeon?: (id: DungeonId) => DungeonDef;
}

// Automatically picks up src/data/dungeons/index.ts once sim-world lands without failing before it exists.
const DUNGEON_MODULES = import.meta.glob<DungeonDataModule>('../../data/dungeons/index.ts', { eager: true });

function loadDataDungeon(id: DungeonId): DungeonDef | null {
  for (const mod of Object.values(DUNGEON_MODULES)) {
    if (typeof mod.getDungeon === 'function') {
      try {
        return mod.getDungeon(id);
      } catch {
        // fall through to DUNGEON_DEFS / fallback
      }
    }
    const defs = mod.DUNGEON_DEFS;
    if (Array.isArray(defs)) {
      const found = defs.find((d) => d.id === id);
      if (found) return found;
    } else if (defs && typeof defs === 'object' && id in defs) {
      const found = (defs as Partial<Record<DungeonId, DungeonDef>>)[id];
      if (found) return found;
    }
  }
  return null;
}

const FALLBACK_DUNGEONS: Readonly<
  Record<
    DungeonId,
    {
      name: string;
      subtitle: string;
      description: string;
      available: boolean;
      unlockHint: string;
      fallbackTags: readonly CreatureTag[];
      favouredTags: readonly TagId[];
    }
  >
> = {
  ossuary: {
    name: 'The Ossuary',
    subtitle: 'Catacombs of Bone',
    description: 'Catacombs of bone lined with stacked femurs and hollow prayers. Risen dead and bone-gnawing rats guard old relics.',
    available: true,
    unlockHint: 'Open from the start',
    fallbackTags: ['undead', 'beast', 'swarm', 'human', 'cultist'],
    favouredTags: ['bone', 'silver', 'iron'],
  },
  crimson_cathedral: {
    name: 'Crimson Cathedral',
    subtitle: 'Sanctum of the Blood Cult',
    description: 'Stained glass weeping red wax over slick marble aisles. Flagellants, hounds and thralls bleed for a fallen vicar.',
    available: true,
    unlockHint: 'Slay the Depth 1 Ossuary boss',
    fallbackTags: ['human', 'cultist', 'beast', 'vampire', 'undead'],
    favouredTags: ['blood', 'holy', 'flame'],
  },
  drowned_abbey: {
    name: 'Drowned Abbey',
    subtitle: 'The Sunken Cloister',
    description: 'Salt-choked vaults beneath the cliffside tide. The iron seal has not yielded since the abbey sank.',
    available: false,
    unlockHint: 'The tide has not withdrawn. The seal holds.',
    fallbackTags: ['aquatic', 'eldritch'],
    favouredTags: ['frost', 'storm', 'void'],
  },
};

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

function titleWords(id: string): string {
  return id
    .split('_')
    .map((part) => (part ? `${part[0]!.toUpperCase()}${part.slice(1)}` : ''))
    .join(' ');
}

function deriveFamilies(enemyIds: readonly string[], fallbackTags: readonly CreatureTag[]): string[] {
  const seen = new Set<CreatureTag>();
  for (const id of enemyIds) {
    const def = findEnemy(id);
    if (!def) continue;
    for (const tag of def.tags) seen.add(tag);
  }
  const tags = seen.size > 0 ? [...seen] : [...fallbackTags];
  return tags.map((tag) => CREATURE_TAG_LABEL[tag]);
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

export function listDungeons(): DungeonCardInfo[] {
  return DUNGEONS.map((id) => {
    const def = loadDataDungeon(id);
    const fb = FALLBACK_DUNGEONS[id];
    const enemyIds = def ? [...def.enemies, ...def.elites] : [...DUNGEON_ENEMIES[id]];
    const eliteIds = def ? [...def.elites] : [...ELITES];
    const bosses = def ? def.bosses : DUNGEON_BOSSES[id];
    const firstBossId = bosses[0];
    const firstBossName = firstBossId ? (findEnemy(firstBossId)?.name ?? titleWords(firstBossId)) : null;
    return {
      id,
      name: def?.name ?? fb.name,
      subtitle: def?.subtitle ?? fb.subtitle,
      description: def?.description ?? fb.description,
      available: def ? def.available : fb.available && (MVP_DUNGEONS as readonly DungeonId[]).includes(id),
      unlockHint: fb.unlockHint,
      enemyFamilies: deriveFamilies(enemyIds, fb.fallbackTags),
      enemyNames: deriveEnemyNames(enemyIds, eliteIds),
      firstBossName,
      favouredTags: def?.favouredTags ?? fb.favouredTags,
    };
  });
}

export function dungeonName(id: DungeonId): string {
  return loadDataDungeon(id)?.name ?? FALLBACK_DUNGEONS[id].name;
}

export interface LoadoutWarning {
  id: string;
  text: string;
  severe: boolean;
}

export type WarningFix =
  | { label: string; kind: 'stash' }
  | { label: string; kind: 'character'; tab?: string }
  | { label: string; kind: 'tree' }
  | { label: string; kind: 'shop'; building: BuildingId };

/**
 * Ask `sim/run.loadoutWarnings(state)` first. When `sim/run` is still a Phase 1 stub (`NotImplementedError`),
 * derive read-only warnings from `state` so the Gate loadout check and severe confirmation still work.
 */
export function getLoadoutWarnings(state: GameState): LoadoutWarning[] {
  try {
    return simLoadoutWarnings(state);
  } catch (error) {
    if (!isNotImplemented(error)) throw error;
    return fallbackLoadoutWarnings(state);
  }
}

function fallbackLoadoutWarnings(state: GameState): LoadoutWarning[] {
  const h = state.hero;
  if (!h) return [];
  const out: LoadoutWarning[] = [];
  const stats = computeStats(h);
  const hp = totalHp(h.body);
  const maxHp = Math.max(1, stats.stats.maxHp);

  if (h.body.deathsDoor) {
    out.push({ id: 'deaths_door', text: "On Death's Door — visit the Surgeon before descending.", severe: true });
  } else if (hp < maxHp * 0.5) {
    out.push({ id: 'low_hp', text: `Low health (${hp}/${maxHp} HP).`, severe: true });
  }

  const untreated = h.body.wounds.filter((w) => !w.treated);
  if (untreated.length > 0) {
    out.push({
      id: 'untreated_wounds',
      text: `${untreated.length} untreated wound${untreated.length === 1 ? '' : 's'} — will fester in the dark.`,
      severe: true,
    });
  }

  if (h.mind.affliction) {
    out.push({ id: 'afflicted', text: `Afflicted (${titleWords(h.mind.affliction)}) — cleanse at the Chapel.`, severe: true });
  } else if (h.mind.stress >= STRESS_RESOLVE_THRESHOLD) {
    out.push({ id: 'high_stress', text: `High stress (${h.mind.stress}/200) — near breaking.`, severe: true });
  }

  const carried = carriedItems(h);
  const hasRation = carried.some((i) => i.baseId === 'ration');
  const hasLight =
    h.inventory.equipment.offHand?.baseId === 'torch' ||
    h.inventory.equipment.offHand?.baseId === 'lantern' ||
    carried.some((i) => i.baseId === 'torch_bundle' || i.baseId === 'torch' || i.baseId === 'lantern');
  const belt = h.inventory.equipment.belt?.contents;
  const beltCount = belt?.items.length ?? 0;

  if (!h.inventory.equipment.mainHand) {
    out.push({ id: 'no_weapon', text: 'No main-hand weapon equipped.', severe: false });
  }
  if (!hasRation) {
    out.push({ id: 'no_rations', text: 'No rations carried — hunger will drain you.', severe: false });
  }
  if (!hasLight) {
    out.push({ id: 'no_torch', text: 'No torch or lantern — darkness breeds stress.', severe: false });
  }
  if (beltCount === 0) {
    out.push({ id: 'empty_belt', text: 'Belt quick slots are empty (no in-combat supplies).', severe: false });
  }
  if (h.skillPoints > 0) {
    out.push({
      id: 'unspent_points',
      text: `${h.skillPoints} unspent passive skill point${h.skillPoints === 1 ? '' : 's'}.`,
      severe: false,
    });
  }
  return out;
}

/** Suggest a direct one-click fix destination for any warning from `loadoutWarnings(state)`. */
export function fixForWarning(warning: LoadoutWarning): WarningFix {
  const key = `${warning.id} ${warning.text}`.toLowerCase();
  if (/ration|food|hunger|torch|light|lantern/.test(key)) {
    return { label: 'Market', kind: 'shop', building: 'market' };
  }
  if (/wound|deaths?_?door|hp|health|bleed|sepsis|infect|fractur|mangl|sever|eye/.test(key)) {
    return { label: 'Surgeon', kind: 'shop', building: 'surgeon' };
  }
  if (/afflict|stress|trauma|mind|sanity/.test(key)) {
    return { label: 'Chapel', kind: 'shop', building: 'chapel' };
  }
  if (/point|skill|tree|passive/.test(key)) {
    return { label: 'Tree', kind: 'tree' };
  }
  if (/belt|pouch|pack|stash|supply|supplies|bandage|vial|ammo/.test(key)) {
    return { label: 'Vault', kind: 'stash' };
  }
  if (/weapon|armou?r|gear|equip|scroll|tactic/.test(key)) {
    return { label: 'Hero', kind: 'character', tab: 'gear' };
  }
  return { label: 'Vault', kind: 'stash' };
}

/** Quick counts shown in the Gate loadout summary strip. */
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
  const carried = carriedItems(h);
  const rations = carried.filter((i) => i.baseId === 'ration').reduce((sum, i) => sum + i.stack, 0);
  const torches =
    carried.filter((i) => i.baseId === 'torch_bundle' || i.baseId === 'torch' || i.baseId === 'lantern').reduce((sum, i) => sum + i.stack, 0) +
    (h.inventory.equipment.offHand?.baseId === 'torch' || h.inventory.equipment.offHand?.baseId === 'lantern' ? 1 : 0);
  const belt = h.inventory.equipment.belt?.contents;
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
