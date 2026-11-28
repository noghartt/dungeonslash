/**
 * Origins (GDD §3.2). Owner: sim-character. Attribute spreads sum to +8 over the base 10.
 * Kits: equippable items are equipped (in list order, first fitting slot), scrolls are prepared, the rest is
 * stowed (see `createHero` in src/sim/stats).
 */
import { ORIGINS, TREE_START_NODES } from '../ids';
import type { OriginId } from '../ids';
import type { OriginDef, TacticRule } from '../../sim/types';

const rule = (id: string, when: TacticRule['when'], action: TacticRule['do']): TacticRule => ({ id, enabled: true, when, do: action });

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
    tactics: [
      rule('templar_heal', [{ kind: 'selfHpPct', op: 'lt', value: 35 }], { kind: 'item', baseId: 'blood_vial' }),
      rule('templar_bandage', [{ kind: 'selfStatus', status: 'bleed', present: true }], { kind: 'item', baseId: 'bandage' }),
      rule('templar_brace', [{ kind: 'enemyCount', op: 'gte', value: 3 }, { kind: 'selfHpPct', op: 'lt', value: 60 }], { kind: 'skill', skillId: 'brace' }),
      rule('templar_slash', [{ kind: 'always' }], { kind: 'skill', skillId: 'slash', prefer: 'lowestHpPct' }),
    ],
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
    tactics: [
      rule('hunter_heal', [{ kind: 'selfHpPct', op: 'lt', value: 35 }], { kind: 'item', baseId: 'blood_vial' }),
      rule('hunter_shoot_elite', [{ kind: 'enemyTier', tier: 'elite', present: true }], { kind: 'skill', skillId: 'shoot', prefer: 'elite' }),
      rule('hunter_saw', [{ kind: 'always' }], { kind: 'skill', skillId: 'saw', prefer: 'front' }),
    ],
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
      { baseId: 'scroll_ember_volley' },
      { baseId: 'scroll_rite_of_mending' },
      { baseId: 'blood_vial', count: 1 },
      { baseId: 'bandage', count: 2 },
      { baseId: 'ration', count: 2 },
    ],
    treeStart: TREE_START_NODES.occultist,
    tactics: [
      rule('occultist_mend', [{ kind: 'selfHpPct', op: 'lt', value: 45 }], { kind: 'spell', spellId: 'rite_of_mending' }),
      rule('occultist_heal', [{ kind: 'selfHpPct', op: 'lt', value: 30 }], { kind: 'item', baseId: 'blood_vial' }),
      rule('occultist_volley', [{ kind: 'enemyCount', op: 'gte', value: 2 }], { kind: 'spell', spellId: 'ember_volley' }),
      rule('occultist_stab', [{ kind: 'always' }], { kind: 'skill', skillId: 'stab', prefer: 'lowestHp' }),
    ],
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
    tactics: [
      rule('gravedigger_heal', [{ kind: 'selfHpPct', op: 'lt', value: 35 }], { kind: 'item', baseId: 'blood_vial' }),
      rule('gravedigger_bury', [{ kind: 'enemyTag', tag: 'undead', present: true }], { kind: 'skill', skillId: 'bury' }),
      rule('gravedigger_dig_in', [{ kind: 'selfHpPct', op: 'lt', value: 55 }, { kind: 'enemyCount', op: 'gte', value: 2 }], { kind: 'skill', skillId: 'dig_in' }),
    ],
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
