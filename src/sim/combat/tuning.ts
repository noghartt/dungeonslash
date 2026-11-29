/**
 * Every number of the combat rules that is not content (skills, enemies and spells carry their own).
 * docs/systems/combat.md documents these; change them together.
 */
import type { DamageType, EnemyTier, LightBand, OilId, PartRole } from '../../data/ids';
import type { Modifier } from '../types';

/** Hit chance = skill accuracy + attacker accuracy − defender dodge, clamped to this (contract, StatBlock docs). */
export const HIT_MIN = 5;
export const HIT_MAX = 95;

/** Physical mitigation of a part: armour / (armour + ARMOR_K), at most ARMOR_MAX_REDUCTION. */
export const ARMOR_K = 20;
export const ARMOR_MAX_REDUCTION = 0.75;
/** Resists are clamped to this before use (percent points). */
export const RESIST_MIN = -100;
export const RESIST_MAX = 90;
/** `damageTaken` and `damage` (increased %) never push a multiplier below this. */
export const MIN_DAMAGE_MULT = 0.1;

/** Share of damage to an enemy's mangled part, or beyond a part's HP, that goes on to its trunk. */
export const ENEMY_OVERFLOW_SHARE = 0.5;
/** A killing blow of at least this share of the creature's max HP leaves gibs instead of a corpse. */
export const GIB_SHARE = 0.6;

/** Sever chances against an enemy part that this hit mangled or that was already mangled. */
export const SEVER = { slash: 0.15, crit: 0.2, overkill: 0.25, alreadyMangled: 0.1, decapitate: 0.2 } as const;

/** Runes and oils: extra hit of this share of the weapon hit, in the element, on the same part. */
export const ELEMENT_RIDER_SHARE = 0.25;
export const OIL_ELEMENT: Record<OilId, DamageType> = { fire_oil: 'fire', holy_water: 'holy', frost_resin: 'frost' };

/** The hero aims: head hit weight × (1 + this × (PER − 10)), never below ×0.5 (GDD §4.1). */
export const PER_HEAD_WEIGHT = 0.06;

/** Chance multipliers for `stun` by tier, and own turns of immunity after a stun ends. */
export const STUN_TIER_FACTOR: Record<EnemyTier, number> = { minion: 1, normal: 1, elite: 0.7, boss: 0.4 };
export const STUN_IMMUNITY_TURNS = 2;
export const STUN_IMMUNITY_KEY = '~stun_immunity';

/** What losing a part costs a creature whose def gives no `lostBonus` (per lost part). */
export const ROLE_LOST_MODIFIERS: Record<PartRole, readonly Modifier[]> = {
  head: [{ target: 'accuracy', kind: 'flat', value: -15 }],
  torso: [],
  arm: [
    { target: 'damage', kind: 'more', value: -25 },
    { target: 'accuracy', kind: 'flat', value: -5 },
  ],
  leg: [
    { target: 'speed', kind: 'more', value: -20 },
    { target: 'dodge', kind: 'flat', value: -10 },
  ],
  tail: [{ target: 'dodge', kind: 'flat', value: -5 }],
  wing: [
    { target: 'dodge', kind: 'flat', value: -15 },
    { target: 'speed', kind: 'more', value: -10 },
  ],
  mass: [{ target: 'damageTaken', kind: 'increased', value: 15 }],
  special: [],
};

/** Global knobs of the balance pass: multipliers on every enemy's HP and damage by tier. */
export const ENEMY_HP_MULT: Record<EnemyTier, number> = { minion: 1, normal: 1, elite: 1.25, boss: 1 };
export const ENEMY_DAMAGE_MULT: Record<EnemyTier, number> = { minion: 1.15, normal: 1.25, elite: 1.62, boss: 1.6 };
/** XP per level beyond the first, as a share of the def's XP. */
export const XP_PER_LEVEL = 0.3;
/**
 * Every creature's XP is worth this many times its `EnemyDef.xp` (ruling #801): a road through the first level
 * holds about three standard fights (1–8), and they bring a new hero to level 3 (323 XP) by the boss room; the
 * first boss then makes level 4.
 */
export const XP_MULT = 4;

/** Darkness makes enemies stronger (GDD §9.1). The hero's own light modifiers come from sim/stats. */
export const LIGHT_ENEMY_BONUS: Record<LightBand, { damage: number; accuracy: number; crit: number }> = {
  radiant: { damage: 0, accuracy: 0, crit: 0 },
  dim: { damage: 0, accuracy: 0, crit: 0 },
  shadowy: { damage: 8, accuracy: 3, crit: 2 },
  dark: { damage: 16, accuracy: 6, crit: 4 },
  pitch_black: { damage: 28, accuracy: 10, crit: 8 },
};
/** Stress per hero turn in the dark (reason `darkness`), unless `ignore_darkness_stress`. */
export const DARKNESS_STRESS: Record<LightBand, number> = { radiant: 0, dim: 0, shadowy: 0, dark: 1, pitch_black: 3 };
/** The torch loses one point of light every this many hero turns. */
export const LIGHT_BURN_EVERY = 3;

/** Stress events of a fight (before `stressResist`; negative = relief). */
export const STRESS = {
  critTaken: 6,
  ambushed: 8,
  fleeFailed: 8,
  deathsDoor: 15,
  mangled: 6,
  severed: 16,
  eyeInjured: 6,
  eyeLost: 14,
  fracture: 4,
  concussion: 4,
  allyGibbed: 3,
  kill: -2,
  killElite: -6,
  killBoss: -15,
  critDealt: -1,
} as const;

/** What a fight is, by the highest tier that stood in it at the start: sets its patience and its stress budget. */
export type FightKind = 'standard' | 'elite' | 'boss';

/**
 * R5 (rulings #709, #939), "the dark loses patience": from the hero's `ESCALATION_START[kind]`-th own turn every
 * packet of HP damage, from either side, is raised by `ESCALATION_STEP` per hero turn since; creatures no longer
 * heal and their `regen` ends (the hero's own healing still works). The starts are measured on the reference
 * table, not round numbers (coordinator #1132): for elites and bosses the MEDIAN fight length in hero turns
 * (12–13 and 14) plus one, so half of the intended-tier fights are over before it begins; for standard rooms,
 * which are short unless something is wrong, the 90th percentile (10). The ramp decides the rest within about
 * five hero turns (p95 = start + 5 or 6). A fight that can be neither won nor lost ends.
 */
export const ESCALATION_START: Record<FightKind, number> = { standard: 10, elite: 13, boss: 15 };
export const ESCALATION_STEP = 0.25;
/**
 * While the dark has lost patience, a hero at Death's Door loses this many points of `deathblowResist` per step:
 * a long fight is decided at the Door too, not held open by one lucky roll after another.
 */
export const ESCALATION_DOOR_STEP = 10;
/**
 * The most stress ONE FIGHT can put on the hero, from every source together (dread, wounds, Death's Door,
 * darkness, afflictions; ruling #939). 200 is a heart attack: a hero dies of fear only if he walked in already
 * frayed. Counted in `tally.stressTotal` as the stress that lands (after resistance, before a virtue's relief).
 */
export const FIGHT_STRESS_BUDGET: Record<FightKind, number> = { standard: 60, elite: 80, boss: 100 };
/** R5: a hero on one useless leg still runs, at this share of the chance; on none he does not. */
export const ONE_LEG_FLEE_FACTOR = 1 / 3;
/**
 * The most stress one enemy can put on the hero in one fight, by tier (ruling #709: a single grave knight took
 * a mind from 30 to 177). Counted per combatant in `tally.stressBy`; what the fight itself does (wounds,
 * Death's Door, darkness) is not capped.
 */
export const STRESS_CAP_PER_ENEMY: Record<EnemyTier, number> = { minion: 15, normal: 25, elite: 40, boss: 60 };

/** Flee: stat `fleeChance` − this per living enemy beyond the first + this per earlier failed attempt. */
export const FLEE_PER_EXTRA_ENEMY = 5;
export const FLEE_RETRY_BONUS = 10;
export const FLEE_MIN = 5;
export const FLEE_MAX = 95;

/** Starting gauge: speed + a roll in 0..this. A surprised side loses its first turn instead. */
export const START_GAUGE_ROLL = 250;

/** Fights must end: from this turn on every enemy deals +ENRAGE_PER_TURN % damage per further turn. */
export const ENRAGE_TURN = 60;
export const ENRAGE_PER_TURN = 5;
/** Hard stop of `simulateFight` (contract default). */
export const DEFAULT_MAX_TURNS = 500;

/**
 * The limb cliff (ADR 0024). A one-handed main-hand weapon taken up by the off hand (the weapon arm ruined, the
 * other hand free) hits with this accuracy offset (percent points) and damage multiplier.
 */
export const OFF_HAND_GRIP = { accuracy: -15, damageMult: 0.8 } as const;
/** A two-hander swung with the one arm left (the other hand empty): this accuracy offset and damage multiplier. */
export const ONE_ARM_GRIP = { accuracy: -10, damageMult: 0.75 } as const;
/**
 * Improvised attacks (`IMPROVISED_SKILLS`) are not weapon blows: `physDamage` does not scale them (their amounts
 * are `scale: 'none'`); Strength does, and this much more per hero level beyond the first (+2% a level).
 */
export const IMPROVISED_LEVEL_STEP = 0.02;

/**
 * A creature whose every arm is ruined kicks, butts and bites (`enemy_kick` …) with this share of the mean damage
 * of the armed skills it lost (the arm-loss penalties of `ROLE_LOST_MODIFIERS` still apply on top).
 */
export const IMPROVISED_FOE_SHARE = 0.8;

// --- post-MVP hirelings (ADR 0030) --------------------------------------------------------------------------------
/** A hireling's above-average attributes (those its class lists over 10) grow by this per level beyond the first. */
export const HIRELING_ATTRIBUTE_PER_LEVEL = 0.5;
/**
 * The hero striking from behind the line: a MELEE skill used from rank 3 or 4 of the party (two fighters in front)
 * reaches past their shoulders at this accuracy offset and damage multiplier. Ranks 1–2 fight as ever (the hero
 * behind a bone thrall or one front-liner loses nothing); missiles and spells do not care where the hero stands.
 */
export const BACK_RANK_MELEE = { fromRank: 3, accuracy: -15, damageMult: 0.75 } as const;
/**
 * Hireling stress (0..HIRELING_STRESS_MAX), before the class's `stressResist`. Dread aimed at a hireling lands as
 * rolled; the rest are the fight's own shocks. At the maximum the nerve breaks: `HIRELING_BROKEN` for the rest of
 * the fight, and the hireling is gone when it ends (sim/party).
 */
export const HIRELING_STRESS = {
  critTaken: 6,
  mangled: 10,
  severed: 15,
  comradeFell: 15,
  heroAtDeathsDoor: 10,
  /** their own Death's Door: the blow that should have killed them */
  deathsDoor: 25,
  kill: -3,
  /** per own turn, by light band */
  dark: 1,
  pitchBlack: 2,
} as const;
/** What a broken nerve costs a hireling until the fight ends. */
export const HIRELING_BROKEN = {
  name: 'Broken',
  modifiers: [
    { target: 'accuracy', kind: 'flat', value: -15 },
    { target: 'damage', kind: 'more', value: -25 },
    { target: 'damageTaken', kind: 'increased', value: 15 },
  ],
} as const;
/**
 * The dungeon answers numbers with numbers: while a hireling STANDS in a fight, every creature of the dungeon in it
 * is harder to hurt — each packet of HP damage to an enemy is divided by `1 + Σ shares`, never below 1 point for
 * a packet that would have dealt 1 or more alone (`companyHardening`, create.ts; `mitigate`, damage.ts; +45 %
 * reads "it takes 45 % more to bring it down"). The creatures themselves are untouched (same HP,
 * same damage), and the answer is counted from who stands NOW: when a hireling falls, what they drew falls away, so
 * a hero whose company is dead never fights fatter enemies than a hero who came alone. (The first version raised
 * enemy HP at the start of the fight; dead hirelings then left the hero with inflated enemies — a trap.)
 *
 * Measured (`pnpm sim:expeditions --policy '{"hire":…}'`, docs/systems/world.md §8.1): with no answer one sellsword
 * took the first boss from 32 % to 60 %; a hireling deals about half a hero's damage, and this takes roughly that
 * back, so what a company buys is bodies in front and hands that mend.
 *
 * The share is per HEAD by the enemy's tier, and a head is weighed (`companyAnswerPct`):
 *  - by level: `1 + COMPANY_LEVEL_STEP × (level − 1)` — a hireling grows 9 % a level and the answer grows with it;
 *  - at a BOSS a back-liner counts `COMPANY_BOSS_BACK_SHARE`: a gun or a pair of hands is not a body in its way;
 *  - by its place in the count (`COMPANY_STACK`): the heaviest head whole, the second and third for less;
 *  - out of its depth: a hireling below the level the place is tuned for counts `level / tunedLevel`, never less
 *    than `COMPANY_OUT_OF_DEPTH_MIN` (a green company on a deep level is not what the dungeon fears).
 * Set so that hiring is not a trap on an expedition of ONE LEVEL (coordinator ruling; four measured policies): with
 * the same boss rule as a hero alone ("matched") it survives as often with a company as without, and kills the
 * boss more often. Accepted exception: a matched veteran who descends with two or three hirelings (52–54 % against
 * 62 %; ADR 0030).
 */
export const COMPANY_ENEMY_HP_PCT: Record<EnemyTier, number> = { minion: 45, normal: 45, elite: 50, boss: 50 };
export const COMPANY_BOSS_BACK_SHARE = 0.65;
export const COMPANY_LEVEL_STEP = 0.09;
export const COMPANY_STACK: readonly number[] = [1, 0.6, 0.4];
export const COMPANY_OUT_OF_DEPTH_MIN = 0.5;
/** Stress the hero takes when one of the company falls beside him (reason `gore`), and when one breaks (`horror`). */
export const HERO_STRESS_HIRELING_FELL = 8;
// --- end post-MVP hirelings ---------------------------------------------------------------------------------------

/** In-fight buffs given without a turn count last this many own turns. */
export const DEFAULT_BUFF_TURNS = 3;
/** Weight of the hero against a summon when an enemy may pick either. */
export const HERO_TARGET_WEIGHT = 2;
/** Creatures summoned in a fight that may be alive at once on the enemy side. */
export const MAX_SUMMONS = 2;
