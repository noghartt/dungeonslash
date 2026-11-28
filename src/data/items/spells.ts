/**
 * Scroll and tome bases (GDD §6), generated from the spell list: `scroll_<spellId>` (1×2, N charges) and
 * `tome_<spellId>` (2×2, unlimited casts, rare).
 *
 * `SPELL_ITEM_INFO` holds what the item side needs (display name, school tags, scroll charges). The combat rules
 * of the spell (requirements, costs, effects) are sim-combat's `SpellDef` in src/data/spells; its
 * `scrollCharges` must equal the charges here (checked by a test once both exist).
 */
import { SPELLS, scrollBaseId, tomeBaseId } from '../ids';
import type { SpellId, TagId } from '../ids';
import type { ItemBaseDef } from '../../sim/types';
import { base } from './build';

export interface SpellItemInfo {
  name: string;
  tags: TagId[];
  /** Charges of a fresh scroll. */
  charges: number;
  /** Lowest depth a scroll drops at; tomes one deeper. */
  minIlvl: number;
  /** Relative scarcity: 1 common … 3 rare. */
  rarity: 1 | 2 | 3;
  flavour: string;
}

export const SPELL_ITEM_INFO: Record<SpellId, SpellItemInfo> = {
  ember_volley: { name: 'Ember Volley', tags: ['flame'], charges: 3, minIlvl: 1, rarity: 1, flavour: 'a spray of cinders that clings to hair and cloth' },
  pyre: { name: 'Pyre', tags: ['flame'], charges: 2, minIlvl: 2, rarity: 2, flavour: 'the pyre of a heretic, kindled under one chosen foe' },
  rime_shard: { name: 'Rime Shard', tags: ['frost'], charges: 3, minIlvl: 1, rarity: 1, flavour: 'a lance of black ice grown from the reader’s breath' },
  grave_chill: { name: 'Grave Chill', tags: ['frost', 'bone'], charges: 2, minIlvl: 1, rarity: 2, flavour: 'the cold of the deep earth, poured over the living' },
  storm_litany: { name: 'Storm Litany', tags: ['storm'], charges: 2, minIlvl: 2, rarity: 2, flavour: 'a chant that calls lightning down through stone' },
  lux_benedicta: { name: 'Lux Benedicta', tags: ['holy'], charges: 2, minIlvl: 1, rarity: 1, flavour: 'blessed light that sears the unclean' },
  rite_of_mending: { name: 'Rite of Mending', tags: ['holy'], charges: 3, minIlvl: 1, rarity: 1, flavour: 'a surgeon-saint’s prayer that pulls torn flesh together' },
  consecrate: { name: 'Consecrate', tags: ['holy'], charges: 2, minIlvl: 2, rarity: 2, flavour: 'ground made holy, where the dead stumble' },
  sanguine_lance: { name: 'Sanguine Lance', tags: ['blood'], charges: 3, minIlvl: 1, rarity: 1, flavour: 'your own blood, hardened into a spear and thrown' },
  hemoplague: { name: 'Hemoplague', tags: ['blood'], charges: 2, minIlvl: 2, rarity: 2, flavour: 'a curse that makes every wound weep and never stop' },
  blood_pact: { name: 'Blood Pact', tags: ['blood'], charges: 2, minIlvl: 2, rarity: 2, flavour: 'strength bought with a measure of your life' },
  whispers_of_the_void: { name: 'Whispers of the Void', tags: ['void'], charges: 2, minIlvl: 1, rarity: 2, flavour: 'words from beyond the walls of the world, spoken into a mind' },
  eldritch_gaze: { name: 'Eldritch Gaze', tags: ['void'], charges: 2, minIlvl: 3, rarity: 3, flavour: 'a look that sees through flesh, and burns what it sees' },
  corpse_explosion: { name: 'Corpse Explosion', tags: ['bone', 'flame'], charges: 2, minIlvl: 2, rarity: 2, flavour: 'a cadaver made to burst like an overripe fruit' },
  bone_thrall: { name: 'Bone Thrall', tags: ['bone'], charges: 1, minIlvl: 2, rarity: 3, flavour: 'a skeleton raised to fight at your side, for a while' },
  sanctuary: { name: 'Sanctuary', tags: ['holy'], charges: 1, minIlvl: 2, rarity: 3, flavour: 'a circle of chalk and prayer the wicked cannot cross' },
  sight_beyond: { name: 'Sight Beyond', tags: ['void'], charges: 2, minIlvl: 1, rarity: 2, flavour: 'eyes that are not yours, opened for a time' },
  umbral_step: { name: 'Umbral Step', tags: ['void'], charges: 2, minIlvl: 2, rarity: 2, flavour: 'a step into the shadow, and out of it somewhere else' },
};

const SCROLL_DROP = { 1: 6, 2: 3, 3: 1 } as const;

export const SPELL_ITEM_DEFS: ItemBaseDef[] = SPELLS.flatMap((spell): ItemBaseDef[] => {
  const info = SPELL_ITEM_INFO[spell];
  return [
    base({
      id: scrollBaseId(spell),
      name: `Scroll of ${info.name}`,
      description: `Brittle vellum bearing ${info.flavour}. Each reading burns a line from the page; at the last it crumbles to ash.`,
      kind: 'scroll',
      size: { w: 1, h: 2 },
      spell: { spellId: spell, form: 'scroll' },
      tags: [...info.tags],
      value: 20 + 10 * info.rarity,
      minIlvl: info.minIlvl,
      dropWeight: SCROLL_DROP[info.rarity],
    }),
    base({
      id: tomeBaseId(spell),
      name: `Tome of ${info.name}`,
      description: `A chained book on ${info.flavour}. Its words do not burn away; the reader does, a little, each time.`,
      kind: 'tome',
      size: { w: 2, h: 2 },
      spell: { spellId: spell, form: 'tome' },
      tags: [...info.tags],
      value: 200 + 75 * info.rarity,
      minIlvl: info.minIlvl + 1,
      dropWeight: SCROLL_DROP[info.rarity] / 6,
    }),
  ];
});
