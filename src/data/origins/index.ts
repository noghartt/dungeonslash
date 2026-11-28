/**
 * Origins (GDD §3.2). Owner: sim-character. Attribute spreads sum to +8 over the base 10.
 * Kits: equippable items are equipped (in list order, first fitting slot), scrolls are prepared, the rest is
 * stowed (see `createHero` in src/sim/stats).
 */
import { ORIGINS, TREE_START_NODES } from '../ids';
import type { OriginId } from '../ids';
import type { OriginDef, TacticRule } from '../../sim/types';

// --- default tactics -----------------------------------------------------------------------------------------
// VERBATIM COPY of src/data/skills/tactics.ts (owner sim-combat, balance-tuned). Registries may not import each
// other, so the lists are duplicated; src/data/origins/tactics-drift.test.ts fails when they differ. Change them
// there first, then copy here.
/** Stay alive: shared by every origin, always first. */
const SURVIVAL_RULES: readonly Omit<TacticRule, 'id'>[] = [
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

function defaultRules(origin: OriginId): TacticRule[] {
  return [...SURVIVAL_RULES, ...ORIGIN_RULES[origin]].map((rule, i) => ({
    id: `tac_${origin}_${i + 1}`,
    enabled: rule.enabled,
    when: rule.when.map((c) => ({ ...c })),
    do: { ...rule.do },
  }));
}


const ORIGIN_LIST: OriginDef[] = [
  {
    id: 'templar',
    name: 'Templar',
    description:
      'A knight of a burned order, still wearing its iron. Strong, hard to kill, slow to break. Starts in the north of the tree, among bulwarks and crusades.',
    attributes: { STR: 4, VIT: 3, WIL: 1 },
    bonus: { modifiers: [{ target: 'resistHoly', kind: 'flat', value: 10 }, { target: 'injuryResist', kind: 'flat', value: 5 }] },
    kit: [
      { baseId: 'longsword' },
      { baseId: 'kite_shield' },
      { baseId: 'chainmail' },
      { baseId: 'iron_sallet' },
      { baseId: 'leather_belt' },
      { baseId: 'satchel' },
      { baseId: 'reliquary_pouch' },
      { baseId: 'blood_vial', count: 2 },
      { baseId: 'bandage', count: 2 },
      { baseId: 'ration', count: 2 },
      { baseId: 'torch_bundle', count: 1 },
    ],
    treeStart: TREE_START_NODES.templar,
    tactics: defaultRules('templar'),
  },
  {
    id: 'hunter',
    name: 'Hunter',
    description:
      'A beast-slayer with a saw-toothed cleaver and a pistol loaded with quicksilver. Quick and keen-eyed. Starts in the east, among marksmen and predators.',
    attributes: { AGI: 4, PER: 3, LCK: 1 },
    bonus: { modifiers: [{ target: 'critMult', kind: 'flat', value: 10 }, { target: 'trapSense', kind: 'flat', value: 2 }] },
    kit: [
      { baseId: 'serrated_cleaver' },
      { baseId: 'flintlock_pistol' },
      { baseId: 'hunter_coat' },
      { baseId: 'leather_belt' },
      { baseId: 'satchel' },
      { baseId: 'reliquary_pouch' },
      { baseId: 'quicksilver_bullets', count: 12 },
      { baseId: 'blood_vial', count: 2 },
      { baseId: 'bandage', count: 2 },
      { baseId: 'ration', count: 2 },
    ],
    treeStart: TREE_START_NODES.hunter,
    tactics: defaultRules('hunter'),
  },
  {
    id: 'occultist',
    name: 'Occultist',
    description:
      'A reader of forbidden margins. Fragile flesh, sharp mind, two scrolls already prepared. Starts in the south, among the occult and the abyss.',
    attributes: { INT: 4, WIL: 3, PER: 1 },
    bonus: { modifiers: [{ target: 'resistOccult', kind: 'flat', value: 10 }, { target: 'maxEssence', kind: 'flat', value: 5 }] },
    kit: [
      { baseId: 'ritual_dagger' },
      { baseId: 'grimoire_catalyst' },
      { baseId: 'occult_vestments' },
      { baseId: 'rope_belt' },
      { baseId: 'satchel' },
      { baseId: 'reliquary_pouch' },
      { baseId: 'tome_ember_volley' },
      { baseId: 'scroll_rite_of_mending' },
      { baseId: 'blood_vial', count: 1 },
      { baseId: 'bandage', count: 2 },
      { baseId: 'ration', count: 2 },
    ],
    treeStart: TREE_START_NODES.occultist,
    tactics: defaultRules('occultist'),
  },
  {
    id: 'gravedigger',
    name: 'Gravedigger',
    description:
      'Has buried more hunters than anyone alive, and robbed most of them. Lucky, observant, carries the crypt key. Starts in the west, among graves and lanterns.',
    attributes: { PER: 3, LCK: 3, VIT: 2 },
    bonus: { modifiers: [{ target: 'searchPower', kind: 'flat', value: 2 }, { target: 'goldFind', kind: 'flat', value: 10 }] },
    kit: [
      { baseId: 'gravedigger_shovel' },
      // Two-handed shovel blocks the off hand: the lantern hangs on the belt (GDD §5.1, still gives its light).
      { baseId: 'lantern' },
      { baseId: 'leather_jerkin' },
      { baseId: 'leather_belt' },
      { baseId: 'satchel' },
      { baseId: 'reliquary_pouch' },
      { baseId: 'crypt_key' },
      { baseId: 'blood_vial', count: 1 },
      { baseId: 'bandage', count: 2 },
      { baseId: 'ration', count: 2 },
      { baseId: 'torch_bundle', count: 1 },
    ],
    treeStart: TREE_START_NODES.gravedigger,
    tactics: defaultRules('gravedigger'),
  },
];

export const ORIGIN_DEFS: Record<OriginId, OriginDef> = (() => {
  const out = {} as Record<OriginId, OriginDef>;
  for (const def of ORIGIN_LIST) out[def.id] = def;
  for (const id of ORIGINS) if (!out[id]) throw new Error(`data/origins: missing origin ${id}`);
  return out;
})();

export function getOrigin(id: OriginId): OriginDef {
  const def = Object.prototype.hasOwnProperty.call(ORIGIN_DEFS, id) ? ORIGIN_DEFS[id] : undefined;
  if (!def) throw new Error(`data/origins: unknown origin '${id}'`);
  return def;
}

export function findOrigin(id: string): OriginDef | undefined {
  return Object.prototype.hasOwnProperty.call(ORIGIN_DEFS, id) ? ORIGIN_DEFS[id as OriginId] : undefined;
}
