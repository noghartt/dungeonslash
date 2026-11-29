/**
 * Encounter tables per dungeon, depth and kind (GDD §9.1–9.2). Owner: sim-combat.
 *
 * sim/dungeon `rollEncounter` owns the weighted pick (and may raise levels in darkness); this file owns WHO can
 * stand together. `encountersFor` returns the candidates for a depth — tables marked "deep" have no `maxDepth`
 * and serve every level from their `minDepth` on, which is what makes the endless depths work: beyond level 3
 * the same groups return with higher levels (`EnemyDef.scaling`).
 *
 * Ranks are 1 (front) … 4; a size-2 creature also fills the next rank. The engine closes gaps, so tables only
 * need the ORDER right.
 */
import type { BossId, CreatureId, DungeonId, Rank } from '../ids';
import { DUNGEON_BOSSES, MAX_LEVEL } from '../ids';
import type { EncounterDef, EncounterId, EncounterInstance } from '../../sim/types';

type Kind = EncounterDef['kind'];

function enc(
  id: EncounterId,
  dungeon: DungeonId,
  kind: Kind,
  depths: readonly [min: number, max?: number],
  weight: number,
  creatures: readonly CreatureId[],
): EncounterDef {
  const enemies: EncounterDef['enemies'] = [];
  let rank = 1;
  for (const c of creatures) {
    enemies.push({ id: c, rank: Math.min(4, rank) as Rank });
    rank += 1;
  }
  const def: EncounterDef = { id, dungeon, kind, minDepth: depths[0], weight, enemies };
  if (depths[1] !== undefined) def.maxDepth = depths[1];
  return def;
}

const O = 'ossuary' as const;
const C = 'crimson_cathedral' as const;
const A = 'drowned_abbey' as const;

export const ENCOUNTERS: readonly EncounterDef[] = [
  // --- Ossuary: level 1 ----------------------------------------------------------------------------------------
  enc('oss_two_soldiers', O, 'combat', [1, 1], 10, ['skeleton_soldier', 'skeleton_soldier']),
  enc('oss_soldier_archer', O, 'combat', [1, 1], 10, ['skeleton_soldier', 'skeleton_archer']),
  enc('oss_ghoul_rats', O, 'combat', [1, 1], 8, ['ghoul', 'bone_rat_swarm']),
  enc('oss_rat_tide', O, 'combat', [1, 1], 6, ['bone_rat_swarm', 'bone_rat_swarm', 'bone_rat_swarm']),
  enc('oss_soldier_acolyte', O, 'combat', [1, 1], 7, ['skeleton_soldier', 'crypt_acolyte']),
  enc('oss_lone_ghoul', O, 'combat', [1, 1], 4, ['ghoul']),
  enc('oss_patrol', O, 'combat', [1, 2], 5, ['skeleton_soldier', 'skeleton_soldier', 'skeleton_archer']),
  // --- Ossuary: level 2 ----------------------------------------------------------------------------------------
  enc('oss_ghoul_pack', O, 'combat', [2, 2], 8, ['ghoul', 'ghoul', 'bone_rat_swarm', 'bone_rat_swarm']),
  enc('oss_firing_line', O, 'combat', [2, 2], 8, ['skeleton_soldier', 'skeleton_archer', 'skeleton_archer']),
  enc('oss_tended_dead', O, 'combat', [2, 2], 8, ['skeleton_soldier', 'ghoul', 'crypt_acolyte']),
  enc('oss_gravediggers', O, 'combat', [2, 2], 6, ['ghoul', 'ghoul', 'crypt_acolyte']),
  // --- Ossuary: level 3 and the endless depths -----------------------------------------------------------------
  enc('oss_levy', O, 'combat', [3], 8, ['skeleton_soldier', 'skeleton_archer', 'crypt_acolyte']),
  enc('oss_feeding', O, 'combat', [3], 8, ['ghoul', 'ghoul', 'bone_rat_swarm', 'bone_rat_swarm']),
  enc('oss_deep_choir', O, 'combat', [3], 7, ['skeleton_soldier', 'ghoul', 'skeleton_archer', 'crypt_acolyte']),
  enc('oss_necropolis', O, 'combat', [3], 6, ['ghoul', 'skeleton_soldier', 'crypt_acolyte']),
  enc('oss_plague_run', O, 'combat', [3], 5, ['bone_rat_swarm', 'bone_rat_swarm', 'ghoul', 'skeleton_archer']),
  // --- Ossuary: elites -----------------------------------------------------------------------------------------
  enc('oss_grave_knight', O, 'elite', [1, 1], 10, ['grave_knight']),
  enc('oss_knight_and_squire', O, 'elite', [2, 2], 9, ['grave_knight', 'skeleton_archer']),
  enc('oss_knight_retinue', O, 'elite', [2, 2], 8, ['grave_knight', 'skeleton_soldier', 'skeleton_archer']),
  enc('oss_knight_vigil', O, 'elite', [3], 10, ['grave_knight', 'skeleton_soldier', 'crypt_acolyte']),
  enc('oss_twin_knights', O, 'elite', [4], 4, ['grave_knight', 'grave_knight']),
  // --- Ossuary: bosses -----------------------------------------------------------------------------------------
  enc('boss_bone_warden', O, 'boss', [1, 1], 1, ['bone_warden']),
  enc('boss_rat_mother', O, 'boss', [2, 2], 1, ['bone_rat_swarm', 'rat_mother']),
  enc('boss_choir_of_teeth', O, 'boss', [3, 3], 1, ['choir_of_teeth']),

  // --- Crimson Cathedral: level 1 ------------------------------------------------------------------------------
  enc('cat_two_cultists', C, 'combat', [1, 1], 10, ['blood_cultist', 'blood_cultist']),
  enc('cat_cultist_hound', C, 'combat', [1, 1], 9, ['blood_cultist', 'beast_hound', 'beast_hound']),
  enc('cat_zealot_priest', C, 'combat', [1, 1], 8, ['flagellant_zealot', 'blood_cultist', 'crimson_priest']),
  enc('cat_kennel', C, 'combat', [1, 1], 6, ['beast_hound', 'beast_hound', 'beast_hound']),
  enc('cat_lone_thrall', C, 'combat', [1, 1], 4, ['vampire_thrall', 'blood_cultist']),
  enc('cat_cultist_priest', C, 'combat', [1, 1], 6, ['blood_cultist', 'blood_cultist', 'crimson_priest']),
  enc('cat_congregation', C, 'combat', [2, 2], 8, ['blood_cultist', 'blood_cultist', 'crimson_priest']),
  // --- Crimson Cathedral: level 2 ------------------------------------------------------------------------------
  enc('cat_procession', C, 'combat', [2, 2], 8, ['flagellant_zealot', 'flagellant_zealot', 'crimson_priest']),
  enc('cat_hunt', C, 'combat', [2, 2], 8, ['beast_hound', 'beast_hound', 'blood_cultist']),
  enc('cat_thrall_and_keepers', C, 'combat', [2, 2], 8, ['vampire_thrall', 'blood_cultist', 'crimson_priest']),
  enc('cat_two_thralls', C, 'combat', [2, 2], 5, ['vampire_thrall', 'vampire_thrall', 'blood_cultist']),
  // --- Crimson Cathedral: level 3 and the endless depths -------------------------------------------------------
  enc('cat_high_mass', C, 'combat', [3], 8, ['flagellant_zealot', 'blood_cultist', 'crimson_priest']),
  enc('cat_wedding_party', C, 'combat', [3], 8, ['vampire_thrall', 'vampire_thrall', 'crimson_priest']),
  enc('cat_blood_hunt', C, 'combat', [3], 7, ['beast_hound', 'beast_hound', 'flagellant_zealot']),
  enc('cat_vigil', C, 'combat', [3], 6, ['vampire_thrall', 'flagellant_zealot', 'crimson_priest']),
  enc('cat_penitents', C, 'combat', [3], 5, ['flagellant_zealot', 'flagellant_zealot', 'beast_hound']),
  // --- Crimson Cathedral: elites -------------------------------------------------------------------------------
  enc('cat_executioner', C, 'elite', [1, 1], 10, ['executioner']),
  enc('cat_executioner_and_hound', C, 'elite', [2, 2], 6, ['executioner', 'beast_hound']),
  enc('cat_public_execution', C, 'elite', [2, 2], 10, ['executioner', 'blood_cultist']),
  enc('cat_tribunal', C, 'elite', [3], 10, ['executioner', 'vampire_thrall']),
  enc('cat_two_headsmen', C, 'elite', [4], 4, ['executioner', 'executioner']),
  // --- Crimson Cathedral: bosses -------------------------------------------------------------------------------
  enc('boss_vicar_sanguis', C, 'boss', [1, 1], 1, ['vicar_sanguis']),
  enc('boss_bleeding_saint', C, 'boss', [2, 2], 1, ['blood_cultist', 'bleeding_saint']),
  enc('boss_red_bride', C, 'boss', [3, 3], 1, ['red_bride']),

  // --- Specials (events, chests) -------------------------------------------------------------------------------
  enc('mimic', O, 'special', [1], 1, ['mimic']),
  enc('special_mimic', O, 'special', [1], 1, ['mimic']),
  enc('mimic_cathedral', C, 'special', [1], 1, ['mimic']),
  enc('ambush_grave_robbers', O, 'special', [1], 1, ['ghoul', 'ghoul']),
  enc('ambush_cult_cell', C, 'special', [1], 1, ['blood_cultist', 'blood_cultist', 'flagellant_zealot']),

  // === post-MVP: the Drowned Abbey (ADR 0029) ====================================================================
  // Two or three bodies on the first level (it is the third dungeon), three or four below; the eel horror alone on
  // the first level, with company after. The Abbess is the boss of every level (`BossPhaseDef.minLevel`).
  // --- level 1 ---
  enc('abb_pall_bearers', A, 'combat', [1, 1], 10, ['drowned_monk', 'drowned_monk', 'fishman']),
  enc('abb_vespers', A, 'combat', [1, 1], 8, ['drowned_monk', 'fishman', 'abyssal_priest']),
  enc('abb_low_mass', A, 'combat', [1, 1], 7, ['drowned_monk', 'drowned_monk', 'abyssal_priest']),
  enc('abb_three_brothers', A, 'combat', [1, 1], 7, ['drowned_monk', 'drowned_monk', 'drowned_monk']),
  enc('abb_fishers', A, 'combat', [1, 1], 4, ['fishman', 'fishman', 'abyssal_priest']),
  enc('abb_shoal', A, 'combat', [1, 1], 4, ['fishman', 'fishman', 'fishman']),
  // --- level 2 ---
  enc('abb_procession', A, 'combat', [2, 2], 8, ['drowned_monk', 'drowned_monk', 'abyssal_priest']),
  enc('abb_catch', A, 'combat', [2, 2], 8, ['drowned_monk', 'fishman', 'abyssal_priest']),
  enc('abb_hunting_party', A, 'combat', [2, 2], 6, ['fishman', 'fishman', 'drowned_monk']),
  enc('abb_deep_shoal', A, 'combat', [2, 2], 6, ['fishman', 'fishman', 'fishman']),
  enc('abb_net_menders', A, 'combat', [2, 2], 6, ['fishman', 'fishman', 'abyssal_priest']),
  // --- level 3 and the endless depths ---
  enc('abb_undertow', A, 'combat', [3], 8, ['drowned_monk', 'drowned_monk', 'fishman']),
  enc('abb_compline', A, 'combat', [3], 6, ['drowned_monk', 'drowned_monk', 'abyssal_priest']),
  enc('abb_reef', A, 'combat', [3], 8, ['drowned_monk', 'fishman', 'abyssal_priest']),
  enc('abb_spawning', A, 'combat', [3], 5, ['fishman', 'fishman', 'drowned_monk']),
  enc('abb_chapter', A, 'combat', [3], 5, ['drowned_monk', 'drowned_monk', 'drowned_monk']),
  enc('abb_high_water', A, 'combat', [4], 6, ['drowned_monk', 'drowned_monk', 'fishman', 'abyssal_priest']),
  enc('abb_black_tide', A, 'combat', [4], 4, ['fishman', 'fishman', 'fishman', 'drowned_monk']),
  // --- elites ---
  enc('abb_eel_horror', A, 'elite', [1, 1], 10, ['eel_horror']),
  enc('abb_eel_risen', A, 'elite', [2, 2], 10, ['eel_horror']),
  enc('abb_eel_deep', A, 'elite', [3], 6, ['eel_horror']),
  enc('abb_eel_and_fisher', A, 'elite', [3], 10, ['eel_horror', 'fishman']),
  enc('abb_eel_pool', A, 'elite', [4], 6, ['eel_horror', 'fishman', 'abyssal_priest']),
  enc('abb_two_eels', A, 'elite', [4], 4, ['eel_horror', 'eel_horror']),
  // --- the boss of every level ---
  enc('boss_tidebound_abbess', A, 'boss', [1], 1, ['tidebound_abbess']),
  // --- specials (events) ---
  enc('mimic_abbey', A, 'special', [1], 1, ['mimic']),
  enc('ambush_drowned_brothers', A, 'special', [1], 1, ['drowned_monk', 'drowned_monk']),
  enc('ambush_wreckers', A, 'special', [1], 1, ['fishman', 'fishman', 'fishman']),
];

const ENCOUNTER_BY_ID = new Map<string, EncounterDef>(ENCOUNTERS.map((e) => [e.id, e]));

export function getEncounter(id: EncounterId): EncounterDef {
  const def = ENCOUNTER_BY_ID.get(id);
  if (!def) throw new Error(`unknown encounter: ${id}`);
  return def;
}

export function findEncounter(id: EncounterId): EncounterDef | undefined {
  return ENCOUNTER_BY_ID.get(id);
}

/** The boss of a level: index (depth − 1) of DUNGEON_BOSSES, cycling in the endless depths. */
export function bossOfDepth(dungeon: DungeonId, depth: number): BossId {
  const bosses = DUNGEON_BOSSES[dungeon];
  return bosses[(Math.max(1, Math.floor(depth)) - 1) % bosses.length] as BossId;
}

/** How many tiers of four levels a dungeon starts above the Ossuary (the Drowned Abbey: two, ADR 0029). */
const DUNGEON_TIER: Record<DungeonId, number> = { ossuary: 0, crimson_cathedral: 1, drowned_abbey: 2 };

/**
 * The hero level a depth is TUNED for (ruling #958): the one definition of "at tier". The balance targets are
 * measured at exactly this level (`TIER_ROWS` in sim/combat/balance.ts, checked against this function by test) and
 * a hero one tier (four levels) below wins about 20 points less often. It informs, it does not excuse: the
 * fairness target "a healthy hero rarely dies in a standard room" (≤ 25% of deaths) is judged on ALL
 * healthy-standard deaths (#996); deaths below `tunedLevel − 2` are only counted beside it (`underLevelledDeaths`
 * in sim/run/expeditions), and the player is told the tuned level before he descends.
 *
 *   Ossuary            1 (its boss: 4) / 8 / 12, then +4 per further depth
 *   Crimson Cathedral  8 / 12 / 16, then +4
 *   Drowned Abbey      12 / 16 / 20, then +4
 *
 * `what`: the rooms of the depth (default) or its boss. They differ only on the first level of the Ossuary, which
 * a fresh hero enters at level 1 and whose Warden expects the level-4 hero those rooms make of him.
 */
export function tunedLevel(dungeon: DungeonId, depth: number, what: 'rooms' | 'boss' = 'rooms'): number {
  const d = Math.max(1, Math.floor(depth));
  if (dungeon === 'ossuary' && d === 1 && what === 'rooms') return 1;
  return Math.min(MAX_LEVEL, 4 * (d + DUNGEON_TIER[dungeon]));
}

/** Encounter id of a boss fight: `boss_<bossId>`. */
export function bossEncounterId(boss: BossId): EncounterId {
  return `boss_${boss}`;
}

/**
 * Candidate encounters for a room. `combat` / `elite`: every table whose depth window holds `depth`. `boss`: the
 * one boss fight of that level (cycling beyond level 3). `special` is never rolled: events name those by id.
 */
export function encountersFor(dungeon: DungeonId, depth: number, kind: 'combat' | 'elite' | 'boss'): EncounterDef[] {
  const d = Math.max(1, Math.floor(depth));
  if (kind === 'boss') {
    const def = ENCOUNTER_BY_ID.get(bossEncounterId(bossOfDepth(dungeon, d)));
    return def ? [def] : [];
  }
  return ENCOUNTERS.filter((e) => e.dungeon === dungeon && e.kind === kind && e.minDepth <= d && (e.maxDepth === undefined || d <= e.maxDepth));
}

/** A concrete fight from a table entry: every creature at `level` (= dungeon depth, raised by `levelBonus`). */
export function instantiateEncounter(def: EncounterDef, depth: number, levelBonus = 0): EncounterInstance {
  const level = Math.max(1, Math.floor(depth) + Math.max(0, Math.floor(levelBonus)));
  return { encounterId: def.id, enemies: def.enemies.map((e) => ({ id: e.id, rank: e.rank, level })) };
}
