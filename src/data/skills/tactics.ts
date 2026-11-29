/**
 * Default tactics per origin (GDD §5 "Hero AI = player tactics"), for `OriginDef.tactics`. Owner: sim-combat.
 *
 * A rule whose action is not possible right now (item not on the belt, scroll not prepared or out of charges,
 * skill on cooldown, nothing in reach, nothing to cure) is skipped, so these lists can name things a hero does
 * not carry yet: buy the vial and the rule starts to fire. After the last rule the hero falls back to the best
 * weapon skill, which already rotates cooldown skills (lunge, rend_limb, skull_bash…).
 */
import type { OriginId } from '../ids';
import type { TacticRule } from '../../sim/types';

/** A head or a torso below this share of its own maximum is the cue to heal (ruling #709: the vital parts, not the total). */
export const VITAL_PCT = 35;

/**
 * Stay alive (ruling #709): the life bars are the HEAD and the TORSO, not the total — either at 0 is Death's
 * Door whatever the limbs hold, so the rules watch them. A vial mends the worst part first, which is the one
 * that tripped the rule. Only what every kit carries is named, and only the vial: a bandage in a fight closes
 * Death's Door for one blow and costs the turn that would have dealt one (measured over the reference table —
 * the lists win more without that rule, the templar 4–13 points against elites and bosses). Bandages are for
 * between rooms (`fieldCare`), or for a rule the player writes.
 */
const SURVIVAL: readonly Omit<TacticRule, 'id'>[] = [
  { enabled: true, when: [{ kind: 'selfDeathsDoor', present: true }], do: { kind: 'item', baseId: 'blood_vial' } },
  { enabled: true, when: [{ kind: 'selfPartHpPct', part: 'torso', op: 'lt', value: VITAL_PCT }], do: { kind: 'item', baseId: 'blood_vial' } },
  { enabled: true, when: [{ kind: 'selfPartHpPct', part: 'head', op: 'lt', value: VITAL_PCT }], do: { kind: 'item', baseId: 'blood_vial' } },
];

/**
 * Each origin: at most 8 rules in all, readable at a glance, naming only what its kit carries. After the last
 * rule the hero uses his best weapon skill (which rotates cooldown skills by itself), so no list ends in
 * "otherwise attack".
 */
const ORIGIN_RULES: Record<OriginId, readonly Omit<TacticRule, 'id'>[]> = {
  /**
   * Sword and board: the riposte for elites and bosses, the lunge past the front rank. No rule sends the shield
   * bash at an elite: measured, a turn spent on a 6-damage bash with a one-in-four stun loses to a sword blow
   * (level 4 against the executioner: 11% with the rule, 24% without; the grave knight and the Warden the same
   * either way). The bash stays in the kit for players who want the stun.
   */
  templar: [
    ...SURVIVAL,
    { enabled: true, when: [{ kind: 'enemyTier', tier: 'elite', present: true }, { kind: 'selfStatus', status: 'riposte', present: false }], do: { kind: 'skill', skillId: 'riposte_stance' } },
    { enabled: true, when: [{ kind: 'enemyTier', tier: 'boss', present: true }, { kind: 'selfStatus', status: 'riposte', present: false }], do: { kind: 'skill', skillId: 'riposte_stance' } },
    { enabled: true, when: [{ kind: 'enemyAtRank', rank: 2, present: true }], do: { kind: 'skill', skillId: 'lunge', prefer: 'lowestHp' } },
  ],
  /** Cleaver and pistol: the point-blank shot for what deserves it, a bullet for what hides in the back or is nearly done. */
  hunter: [
    ...SURVIVAL,
    { enabled: true, when: [{ kind: 'enemyTier', tier: 'elite', present: true }], do: { kind: 'skill', skillId: 'point_blank', prefer: 'elite' } },
    { enabled: true, when: [{ kind: 'enemyTier', tier: 'boss', present: true }], do: { kind: 'skill', skillId: 'point_blank', prefer: 'elite' } },
    { enabled: true, when: [{ kind: 'enemyAtRank', rank: 2, present: true }], do: { kind: 'skill', skillId: 'shoot', prefer: 'caster' } },
    { enabled: true, when: [{ kind: 'enemyHpPct', who: 'target', op: 'lte', value: 35 }], do: { kind: 'skill', skillId: 'shoot', prefer: 'lowestHp' } },
  ],
  /**
   * Dagger, catalyst and two books: the Rite when the torso runs low, and a vial when the Rite has no charge left
   * or it is the head (playtest: she died at Death's Door with four vials on the belt); the Volley — paid in
   * essence, it comes back — against a crowd, an elite or a boss, the dagger for the rest.
   */
  occultist: [
    { enabled: true, when: [{ kind: 'selfDeathsDoor', present: true }], do: { kind: 'spell', spellId: 'rite_of_mending' } },
    { enabled: true, when: [{ kind: 'selfDeathsDoor', present: true }], do: { kind: 'item', baseId: 'blood_vial' } },
    { enabled: true, when: [{ kind: 'selfPartHpPct', part: 'torso', op: 'lt', value: VITAL_PCT }], do: { kind: 'spell', spellId: 'rite_of_mending' } },
    { enabled: true, when: [{ kind: 'selfPartHpPct', part: 'torso', op: 'lt', value: VITAL_PCT }], do: { kind: 'item', baseId: 'blood_vial' } },
    { enabled: true, when: [{ kind: 'selfPartHpPct', part: 'head', op: 'lt', value: VITAL_PCT }], do: { kind: 'item', baseId: 'blood_vial' } },
    { enabled: true, when: [{ kind: 'enemyCount', op: 'gte', value: 2 }], do: { kind: 'spell', spellId: 'ember_volley' } },
    { enabled: true, when: [{ kind: 'enemyTier', tier: 'elite', present: true }], do: { kind: 'spell', spellId: 'ember_volley' } },
    { enabled: true, when: [{ kind: 'enemyTier', tier: 'boss', present: true }], do: { kind: 'spell', spellId: 'ember_volley' } },
  ],
  /** The shovel: dig in (it is quick) against anything worth the trouble and against a crowd, bury the weakest in reach. */
  gravedigger: [
    ...SURVIVAL,
    { enabled: true, when: [{ kind: 'enemyTier', tier: 'elite', present: true }, { kind: 'selfStatus', status: 'guard', present: false }], do: { kind: 'skill', skillId: 'dig_in' } },
    { enabled: true, when: [{ kind: 'enemyTier', tier: 'boss', present: true }, { kind: 'selfStatus', status: 'guard', present: false }], do: { kind: 'skill', skillId: 'dig_in' } },
    { enabled: true, when: [{ kind: 'enemyCount', op: 'gte', value: 2 }, { kind: 'selfStatus', status: 'guard', present: false }], do: { kind: 'skill', skillId: 'dig_in' } },
    { enabled: true, when: [{ kind: 'always' }], do: { kind: 'skill', skillId: 'bury', prefer: 'lowestHp' } },
  ],
};

/** The most rules a default list holds (ruling #709). */
export const MAX_DEFAULT_RULES = 8;

function build(origin: OriginId): TacticRule[] {
  return ORIGIN_RULES[origin].map((rule, i) => ({
    id: `tac_${origin}_${i + 1}`,
    enabled: rule.enabled,
    when: rule.when.map((c) => ({ ...c })),
    do: { ...rule.do },
  }));
}

/** A fresh copy of an origin's default rules (safe to store on a hero and edit). */
export function defaultTactics(origin: OriginId): TacticRule[] {
  return build(origin);
}

/** For `OriginDef.tactics`. Treat as read-only; use `defaultTactics` for a copy. */
export const DEFAULT_TACTICS: Record<OriginId, TacticRule[]> = {
  templar: build('templar'),
  hunter: build('hunter'),
  occultist: build('occultist'),
  gravedigger: build('gravedigger'),
};
