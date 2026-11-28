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

/** Stay alive: shared by every origin, always first. */
const SURVIVAL: readonly Omit<TacticRule, 'id'>[] = [
  // Death's Door comes from a head or torso at 0, whatever the total says: get off it before anything else.
  { enabled: true, when: [{ kind: 'selfDeathsDoor', present: true }], do: { kind: 'item', baseId: 'greater_blood_vial' } },
  { enabled: true, when: [{ kind: 'selfDeathsDoor', present: true }], do: { kind: 'item', baseId: 'blood_vial' } },
  { enabled: true, when: [{ kind: 'selfDeathsDoor', present: true }], do: { kind: 'spell', spellId: 'rite_of_mending' } },
  // No vial left: even a bandage closes the Door (it mends the worst part first), and that is worth the turn.
  { enabled: true, when: [{ kind: 'selfDeathsDoor', present: true }], do: { kind: 'item', baseId: 'bandage' } },
  { enabled: true, when: [{ kind: 'selfHpPct', op: 'lt', value: 30 }], do: { kind: 'item', baseId: 'greater_blood_vial' } },
  { enabled: true, when: [{ kind: 'selfHpPct', op: 'lt', value: 35 }], do: { kind: 'item', baseId: 'blood_vial' } },
  // A turn spent on a dressing is a turn not spent killing: only when it is bad, and never for a scratch in a melee.
  { enabled: true, when: [{ kind: 'selfStatus', status: 'bleed', present: true }, { kind: 'selfHpPct', op: 'lt', value: 55 }], do: { kind: 'item', baseId: 'tourniquet' } },
  { enabled: true, when: [{ kind: 'selfStatus', status: 'bleed', present: true }, { kind: 'selfHpPct', op: 'lt', value: 40 }, { kind: 'enemyCount', op: 'lte', value: 1 }], do: { kind: 'item', baseId: 'bandage' } },
  { enabled: true, when: [{ kind: 'selfStatus', status: 'blight', present: true }, { kind: 'selfHpPct', op: 'lt', value: 50 }], do: { kind: 'item', baseId: 'antidote' } },
  { enabled: true, when: [{ kind: 'stress', op: 'gte', value: 85 }], do: { kind: 'item', baseId: 'laudanum' } },
];

const ORIGIN_RULES: Record<OriginId, readonly Omit<TacticRule, 'id'>[]> = {
  /** Sword and board: answer elites and bosses with the riposte, bash elites off their feet, otherwise lunge and slash. */
  templar: [
    { enabled: true, when: [{ kind: 'selfHpPct', op: 'lt', value: 40 }, { kind: 'selfStatus', status: 'guard', present: false }, { kind: 'enemyCount', op: 'gte', value: 2 }], do: { kind: 'skill', skillId: 'brace' } },
    { enabled: true, when: [{ kind: 'enemyTier', tier: 'elite', present: true }, { kind: 'selfStatus', status: 'riposte', present: false }], do: { kind: 'skill', skillId: 'riposte_stance' } },
    { enabled: true, when: [{ kind: 'enemyTier', tier: 'boss', present: true }, { kind: 'selfStatus', status: 'riposte', present: false }], do: { kind: 'skill', skillId: 'riposte_stance' } },
    { enabled: true, when: [{ kind: 'enemyStatus', who: 'target', status: 'stun', present: false }, { kind: 'enemyTier', tier: 'elite', present: true }], do: { kind: 'skill', skillId: 'shield_bash', prefer: 'elite' } },
    { enabled: true, when: [{ kind: 'enemyAtRank', rank: 2, present: true }], do: { kind: 'skill', skillId: 'lunge', prefer: 'lowestHp' } },
    // No closing "always slash": the fallback already alternates lunge (when it is ready) and slash.
  ],
  /** Cleaver and pistol: shoot what hides in the back, save the point-blank shot for what deserves it. */
  hunter: [
    { enabled: true, when: [{ kind: 'enemyTier', tier: 'elite', present: true }], do: { kind: 'skill', skillId: 'point_blank', prefer: 'elite' } },
    { enabled: true, when: [{ kind: 'enemyTier', tier: 'boss', present: true }], do: { kind: 'skill', skillId: 'point_blank', prefer: 'elite' } },
    { enabled: true, when: [{ kind: 'enemyAtRank', rank: 2, present: true }], do: { kind: 'skill', skillId: 'shoot', prefer: 'caster' } },
    { enabled: true, when: [{ kind: 'enemyHpPct', who: 'target', op: 'lte', value: 35 }], do: { kind: 'skill', skillId: 'shoot', prefer: 'lowestHp' } },
    { enabled: true, when: [{ kind: 'always' }], do: { kind: 'skill', skillId: 'saw', prefer: 'front' } },
  ],
  /** Dagger and catalyst: scrolls for crowds and for what will not die, the knife for the rest. */
  occultist: [
    { enabled: true, when: [{ kind: 'selfHpPct', op: 'lt', value: 55 }], do: { kind: 'spell', spellId: 'rite_of_mending' } },
    { enabled: true, when: [{ kind: 'selfHpPct', op: 'lt', value: 40 }, { kind: 'selfStatus', status: 'guard', present: false }], do: { kind: 'spell', spellId: 'sanctuary' } },
    { enabled: true, when: [{ kind: 'corpsePresent', present: true }, { kind: 'enemyCount', op: 'gte', value: 2 }], do: { kind: 'spell', spellId: 'corpse_explosion' } },
    { enabled: true, when: [{ kind: 'corpsePresent', present: true }, { kind: 'enemyCount', op: 'gte', value: 2 }], do: { kind: 'spell', spellId: 'bone_thrall' } },
    { enabled: true, when: [{ kind: 'enemyCount', op: 'gte', value: 2 }], do: { kind: 'spell', spellId: 'ember_volley' } },
    { enabled: true, when: [{ kind: 'enemyTier', tier: 'elite', present: true }], do: { kind: 'spell', spellId: 'ember_volley' } },
    { enabled: true, when: [{ kind: 'enemyTier', tier: 'boss', present: true }], do: { kind: 'spell', spellId: 'ember_volley' } },
    { enabled: true, when: [{ kind: 'enemyCount', op: 'gte', value: 3 }], do: { kind: 'spell', spellId: 'grave_chill' } },
    { enabled: true, when: [{ kind: 'enemyTier', tier: 'elite', present: true }], do: { kind: 'spell', spellId: 'pyre', prefer: 'elite' } },
    { enabled: true, when: [{ kind: 'enemyTier', tier: 'boss', present: true }], do: { kind: 'spell', spellId: 'pyre', prefer: 'elite' } },
    { enabled: true, when: [{ kind: 'enemyHpPct', who: 'target', op: 'gte', value: 60 }], do: { kind: 'spell', spellId: 'sanguine_lance', prefer: 'highestHp' } },
    { enabled: true, when: [{ kind: 'enemyHpPct', who: 'target', op: 'gte', value: 60 }], do: { kind: 'spell', spellId: 'rime_shard', prefer: 'highestHp' } },
    { enabled: true, when: [{ kind: 'enemyStatus', who: 'target', status: 'blind', present: false }, { kind: 'enemyHpPct', who: 'target', op: 'gte', value: 50 }], do: { kind: 'skill', skillId: 'gouge_eye', prefer: 'highestHp' } },
    { enabled: true, when: [{ kind: 'always' }], do: { kind: 'skill', skillId: 'stab', prefer: 'lowestHp' } },
  ],
  /** The shovel: dig in (it is quick) against anything worth the trouble and against a crowd, bury everything else. */
  gravedigger: [
    { enabled: true, when: [{ kind: 'enemyTier', tier: 'elite', present: true }, { kind: 'selfStatus', status: 'guard', present: false }], do: { kind: 'skill', skillId: 'dig_in' } },
    { enabled: true, when: [{ kind: 'enemyTier', tier: 'boss', present: true }, { kind: 'selfStatus', status: 'guard', present: false }], do: { kind: 'skill', skillId: 'dig_in' } },
    { enabled: true, when: [{ kind: 'enemyCount', op: 'gte', value: 2 }, { kind: 'selfStatus', status: 'guard', present: false }], do: { kind: 'skill', skillId: 'dig_in' } },
    { enabled: true, when: [{ kind: 'always' }], do: { kind: 'skill', skillId: 'bury', prefer: 'lowestHp' } },
  ],
};

function build(origin: OriginId): TacticRule[] {
  return [...SURVIVAL, ...ORIGIN_RULES[origin]].map((rule, i) => ({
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
