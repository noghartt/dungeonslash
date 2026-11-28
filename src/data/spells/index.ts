/**
 * The 18 spells of GDD §6, each castable from a scroll (charges) and from a tome (essence or blood, cooldown,
 * heavier requirements). Owner: sim-combat.
 *
 * Conventions used by the engine (src/sim/combat/spells.ts):
 *  - Amounts default to `scale: 'spell'` (× spellPower). A spell with `accuracy` rolls to hit like a skill and
 *    its first damage effect picks a hit location; without `accuracy` it cannot miss.
 *  - `requirements` hold for both forms; `tomeRequirements` are added for the tome.
 *  - A cost with `hp` is a BLOOD cost (requirement kind `blood`: the torso must hold more HP than the cost).
 *    `scrollCost` is paid on top of the charge; `tomeCost.essence` becomes HP under the `blood_magic` keystone.
 *  - `consumeCorpse` uses up one corpse; the `corpse` requirement makes sure there is one.
 *  - `damageType: 'stress'` against enemies makes them FALTER (lose ATB gauge) when `versus` names one of their
 *    tags; creatures without a mind to break ignore it.
 *  - Log templates are in the second person: `{target}` "the ghoul", `{target's}`, `{part}`.
 */
import type { Rank, SpellId } from '../ids';
import { SPELLS } from '../ids';
import type { SpellDef, TargetSpec } from '../../sim/types';

const ANY_RANK: Rank[] = [1, 2, 3, 4];
const one: TargetSpec = { side: 'enemy', ranks: ANY_RANK, scope: 'single' };
const everyone: TargetSpec = { side: 'enemy', ranks: ANY_RANK, scope: 'all' };
const some = (count: number): TargetSpec => ({ side: 'enemy', ranks: ANY_RANK, scope: 'random', count });
const SELF: TargetSpec = { side: 'self', ranks: [], scope: 'single' };

export const SPELL_DEFS: readonly SpellDef[] = [
  // --- flame ---------------------------------------------------------------------------------------------------
  {
    id: 'ember_volley',
    name: 'Ember Volley',
    description: 'Three darts of cinder at random enemies. Each may set its target alight.',
    tags: ['flame'],
    requirements: { sight: true },
    target: some(3),
    accuracy: 90,
    effects: [
      { kind: 'damage', damageType: 'fire', amount: { min: 2, max: 4, attr: { INT: 0.1 } } },
      { kind: 'status', status: 'burn', duration: 2, chance: 0.25 },
    ],
    scrollCharges: 3,
    tomeCost: { essence: 15, cooldown: 2 },
    tomeRequirements: { attributes: { INT: 13 } },
    anim: 'cast',
    sfx: 'spell_fire',
    log: ['A cinder dart bursts on {target\'s} {part}.', 'Embers stitch across {target\'s} {part}.'],
  },
  {
    id: 'pyre',
    name: 'Pyre',
    description: 'One enemy becomes its own funeral: heavy fire damage, and it keeps burning.',
    tags: ['flame'],
    requirements: { sight: true, attributes: { INT: 12 } },
    target: one,
    accuracy: 92,
    effects: [
      { kind: 'damage', damageType: 'fire', amount: { min: 12, max: 16, attr: { INT: 0.3 } } },
      { kind: 'status', status: 'burn', duration: 3, potency: 3 },
    ],
    scrollCharges: 2,
    tomeCost: { essence: 24, cooldown: 3 },
    tomeRequirements: { attributes: { INT: 15 }, catalyst: true },
    anim: 'cast',
    sfx: 'spell_fire',
    log: ['{target} goes up like a pitch-soaked effigy.', 'Fire climbs {target\'s} {part} and takes hold.'],
  },
  // --- frost ---------------------------------------------------------------------------------------------------
  {
    id: 'rime_shard',
    name: 'Rime Shard',
    description: 'A spike of grave ice. Frost damage; the target slows.',
    tags: ['frost'],
    requirements: { sight: true },
    target: one,
    accuracy: 92,
    effects: [
      { kind: 'damage', damageType: 'frost', amount: { min: 7, max: 10, attr: { INT: 0.2 } } },
      { kind: 'status', status: 'frostbite', duration: 2, chance: 0.9 },
    ],
    scrollCharges: 3,
    tomeCost: { essence: 12, cooldown: 1 },
    tomeRequirements: { attributes: { INT: 12 } },
    anim: 'cast',
    sfx: 'spell_frost',
    log: ['A shard of black ice punches into {target\'s} {part}.', 'Rime spreads from the shard buried in {target\'s} {part}.'],
  },
  {
    id: 'grave_chill',
    name: 'Grave Chill',
    description: 'The cold of the opened tomb over every rank. Light frost damage, frostbite on most.',
    tags: ['frost', 'bone'],
    requirements: { attributes: { INT: 13 } },
    target: everyone,
    effects: [
      { kind: 'damage', damageType: 'frost', amount: { min: 4, max: 6, attr: { INT: 0.15 } } },
      { kind: 'status', status: 'frostbite', duration: 2, chance: 0.7 },
    ],
    scrollCharges: 2,
    tomeCost: { essence: 27, cooldown: 4 },
    tomeRequirements: { attributes: { INT: 16 } },
    anim: 'cast',
    sfx: 'spell_frost',
    log: ['Breath smokes; frost creeps over {target\'s} {part}.', 'The chill of the open grave settles on {target}.'],
  },
  // --- storm ---------------------------------------------------------------------------------------------------
  {
    id: 'storm_litany',
    name: 'Storm Litany',
    description: 'Both arms raised, the litany shouted: lightning strikes two random enemies and leaves them twitching.',
    tags: ['storm'],
    requirements: { bothArms: true },
    target: some(2),
    accuracy: 95,
    effects: [
      { kind: 'damage', damageType: 'shock', amount: { min: 7, max: 10, attr: { INT: 0.2 } } },
      { kind: 'status', status: 'shocked', duration: 2, chance: 0.6 },
    ],
    scrollCharges: 2,
    tomeCost: { essence: 21, cooldown: 3 },
    tomeRequirements: { attributes: { INT: 14 } },
    anim: 'cast',
    sfx: 'spell_shock',
    log: ['Lightning finds {target\'s} {part} and stays a moment.', 'The litany ends in thunder; {target\'s} {part} smokes.'],
  },
  // --- holy ----------------------------------------------------------------------------------------------------
  {
    id: 'lux_benedicta',
    name: 'Lux Benedicta',
    description: 'Blessed light floods the room: the torch burns brighter, the undead sear, eyes are dazzled.',
    tags: ['holy'],
    requirements: { attributes: { WIL: 12 } },
    target: everyone,
    effects: [
      { kind: 'light', amount: 25, to: 'self' },
      { kind: 'damage', damageType: 'holy', amount: { min: 3, max: 5, attr: { WIL: 0.2 } }, versus: { undead: 2.5, vampire: 2.5 } },
      { kind: 'status', status: 'blind', duration: 2, chance: 0.4 },
    ],
    scrollCharges: 2,
    tomeCost: { essence: 18, cooldown: 4 },
    tomeRequirements: { attributes: { WIL: 14 } },
    anim: 'cast',
    sfx: 'spell_holy',
    log: ['The light falls on {target} and it flinches from it.', 'Radiance scalds {target\'s} {part}.'],
  },
  {
    id: 'rite_of_mending',
    name: 'Rite of Mending',
    description: 'A hand laid on the wound, a prayer said fast. Heals and closes bleeds.',
    tags: ['holy'],
    requirements: {},
    target: SELF,
    effects: [
      { kind: 'heal', amount: { min: 10, max: 14, attr: { WIL: 0.3 } } },
      { kind: 'cleanse', statuses: ['bleed'] },
    ],
    scrollCharges: 3,
    tomeCost: { essence: 24, cooldown: 4 },
    tomeRequirements: { attributes: { WIL: 14 }, catalyst: true },
    anim: 'buff',
    sfx: 'heal',
    log: ['You press a hand to the wound and the flesh crawls shut.', 'The rite is said; torn meat knits under your palm.'],
  },
  {
    id: 'consecrate',
    name: 'Consecrate',
    description: 'Hallow the ground you stand on. Needs a quiet mind; the undead burn where they stand.',
    tags: ['holy'],
    requirements: { attributes: { WIL: 13 }, stressMax: 99 },
    target: everyone,
    effects: [
      { kind: 'status', status: 'hallowed', duration: 4, to: 'self' },
      { kind: 'damage', damageType: 'holy', amount: { min: 2, max: 4, attr: { WIL: 0.15 } }, versus: { undead: 3, vampire: 3, eldritch: 2 } },
    ],
    scrollCharges: 2,
    tomeCost: { essence: 21, cooldown: 5 },
    tomeRequirements: { attributes: { WIL: 15 } },
    anim: 'cast',
    sfx: 'spell_holy',
    log: ['The stones under {target} turn to a white-hot griddle.', 'Hallowed ground bites at {target\'s} {part}.'],
  },
  // --- blood ---------------------------------------------------------------------------------------------------
  {
    id: 'sanguine_lance',
    name: 'Sanguine Lance',
    description: 'Paid for in your own blood: a spear of it through one enemy and most of its armour.',
    tags: ['blood'],
    requirements: { sight: true },
    target: one,
    accuracy: 94,
    effects: [
      { kind: 'damage', damageType: 'pierce', amount: { min: 12, max: 16, attr: { INT: 0.25 } }, armorPierce: 0.6 },
      { kind: 'status', status: 'bleed', severity: 'light', duration: 3, chance: 0.5 },
    ],
    scrollCharges: 3,
    scrollCost: { hp: 5 },
    tomeCost: { hp: 7, cooldown: 1 },
    tomeRequirements: { attributes: { INT: 12 } },
    anim: 'cast',
    sfx: 'spell_blood',
    log: ['Your blood leaves you as a lance and enters {target\'s} {part}.', 'A red spear nails {target} through the {part}.'],
  },
  {
    id: 'hemoplague',
    name: 'Hemoplague',
    description: 'Your blood, made sick, thrown over every rank: heavy bleeds and blight.',
    tags: ['blood'],
    requirements: {},
    target: everyone,
    effects: [
      { kind: 'status', status: 'bleed', severity: 'heavy', duration: -1, chance: 0.7 },
      { kind: 'status', status: 'blight', duration: 3, stacks: 2, chance: 0.8 },
    ],
    scrollCharges: 2,
    scrollCost: { hp: 7 },
    tomeCost: { hp: 9, cooldown: 4 },
    tomeRequirements: { attributes: { INT: 14 } },
    anim: 'cast',
    sfx: 'spell_blood',
    log: ['{target\'s} veins stand out black and begin to weep.', 'The plague takes in {target}; it bleeds from the eyes.'],
  },
  {
    id: 'blood_pact',
    name: 'Blood Pact',
    description: 'Cut deep and bargain: blood for essence and a few turns of terrible strength.',
    tags: ['blood'],
    requirements: {},
    target: SELF,
    effects: [
      { kind: 'essence', amount: 10 },
      {
        kind: 'buff',
        name: 'Blood Pact',
        turns: 4,
        positive: true,
        bonus: {
          modifiers: [
            { target: 'damage', kind: 'increased', value: 30 },
            { target: 'spellPower', kind: 'flat', value: 30 },
            { target: 'lifesteal', kind: 'flat', value: 8 },
          ],
        },
      },
    ],
    scrollCharges: 2,
    scrollCost: { hp: 9 },
    tomeCost: { hp: 12, cooldown: 6 },
    anim: 'buff',
    sfx: 'spell_blood',
    log: ['You open your palm to the bone. Something accepts.', 'The pact is sealed in what runs down your wrist.'],
  },
  // --- void ----------------------------------------------------------------------------------------------------
  {
    id: 'whispers_of_the_void',
    name: 'Whispers of the Void',
    description: 'Only a mind already broken can repeat them. Occult damage to every rank; the living falter.',
    tags: ['void'],
    requirements: { stressMin: 100 },
    target: everyone,
    effects: [
      { kind: 'damage', damageType: 'occult', amount: { min: 9, max: 13, attr: { INT: 0.2 } } },
      { kind: 'damage', damageType: 'stress', amount: { min: 12, max: 18, scale: 'none' }, versus: { human: 1, cultist: 1, beast: 1, vampire: 0.5 }, canCrit: false },
      { kind: 'stress', amount: 5, to: 'self' },
    ],
    scrollCharges: 2,
    tomeCost: { essence: 18, cooldown: 3 },
    tomeRequirements: { attributes: { INT: 14 } },
    anim: 'shriek',
    sfx: 'spell_occult',
    log: ['You say what the dark says. {target} hears it.', 'The whisper goes into {target} through the {part} and comes out wrong.'],
  },
  {
    id: 'eldritch_gaze',
    name: 'Eldritch Gaze',
    description: 'Look at it the way the things below look at you. Occult damage; the target is marked and may freeze.',
    tags: ['void'],
    requirements: { sight: true, stressMin: 40 },
    target: one,
    effects: [
      { kind: 'damage', damageType: 'occult', amount: { min: 8, max: 11, attr: { INT: 0.2 } } },
      { kind: 'status', status: 'marked', duration: 3 },
      { kind: 'status', status: 'stun', duration: 1, chance: 0.45 },
    ],
    scrollCharges: 2,
    tomeCost: { essence: 18, cooldown: 3 },
    tomeRequirements: { attributes: { INT: 14 }, catalyst: true },
    anim: 'cast',
    sfx: 'spell_occult',
    log: ['You look at {target}. It understands that it has been seen.', 'Your gaze peels {target\'s} {part} like wet paper.'],
  },
  {
    id: 'umbral_step',
    name: 'Umbral Step',
    description: 'Step into your own shadow: for two turns you are hard to hit and strike from where they are not looking.',
    tags: ['void'],
    requirements: { attributes: { AGI: 12 } },
    target: SELF,
    effects: [
      {
        kind: 'buff',
        name: 'Umbral Step',
        turns: 2,
        positive: true,
        bonus: {
          modifiers: [
            { target: 'dodge', kind: 'flat', value: 35 },
            { target: 'critChance', kind: 'flat', value: 35 },
            { target: 'fleeChance', kind: 'flat', value: 40 },
          ],
        },
      },
    ],
    scrollCharges: 2,
    tomeCost: { essence: 15, cooldown: 4 },
    tomeRequirements: { attributes: { AGI: 14 } },
    anim: 'buff',
    sfx: 'spell_occult',
    log: ['You step sideways into your own shadow.', 'The dark closes over you like water.'],
  },
  {
    id: 'sight_beyond',
    name: 'Sight Beyond',
    description: 'See without eyes. Clears blindness and can be cast blind; for five turns you read every blow before it lands.',
    tags: ['void'],
    requirements: {},
    target: SELF,
    effects: [
      { kind: 'cleanse', statuses: ['blind'] },
      { kind: 'reveal', what: 'intents' },
      {
        kind: 'buff',
        name: 'Sight Beyond',
        turns: 5,
        positive: true,
        bonus: {
          rules: ['eldritch_sight'],
          modifiers: [
            { target: 'accuracy', kind: 'flat', value: 15 },
            { target: 'dodge', kind: 'flat', value: 10 },
            { target: 'critChance', kind: 'flat', value: 8 },
          ],
        },
      },
    ],
    scrollCharges: 2,
    tomeCost: { essence: 15, cooldown: 5 },
    tomeRequirements: { attributes: { INT: 12 } },
    anim: 'buff',
    sfx: 'spell_occult',
    log: ['Behind your eyes another eye opens.', 'You see the room from above, and everything in it, and yourself.'],
  },
  // --- bone ----------------------------------------------------------------------------------------------------
  {
    id: 'corpse_explosion',
    name: 'Corpse Explosion',
    description: 'A corpse on the field bursts: bone shrapnel and rot over every rank.',
    tags: ['bone', 'flame'],
    requirements: { corpse: true },
    target: everyone,
    effects: [
      { kind: 'consumeCorpse', to: 'self' },
      { kind: 'damage', damageType: 'pierce', amount: { min: 9, max: 13, attr: { INT: 0.2 } } },
      { kind: 'status', status: 'blight', duration: 3, chance: 0.5 },
    ],
    scrollCharges: 2,
    tomeCost: { essence: 18, cooldown: 2 },
    tomeRequirements: { attributes: { INT: 13 } },
    anim: 'cast',
    sfx: 'gore_squelch',
    log: ['Rib splinters from the burst corpse pepper {target\'s} {part}.', 'The corpse comes apart, and part of it goes into {target\'s} {part}.'],
  },
  {
    id: 'bone_thrall',
    name: 'Bone Thrall',
    description: 'A corpse on the field gets up on your side and fights for six of its turns.',
    tags: ['bone'],
    requirements: { corpse: true },
    target: SELF,
    effects: [
      { kind: 'consumeCorpse' },
      { kind: 'summon', creature: 'summoned_bone_thrall', side: 'hero', turns: 6 },
    ],
    scrollCharges: 1,
    tomeCost: { essence: 30, cooldown: 6 },
    tomeRequirements: { attributes: { INT: 14 }, catalyst: true },
    anim: 'cast',
    sfx: 'skeleton_rattle',
    log: ['The corpse sheds its meat and stands up for you.', 'Bones click together in the wrong order and bow.'],
  },
  // --- ward ----------------------------------------------------------------------------------------------------
  {
    id: 'sanctuary',
    name: 'Sanctuary',
    description: 'A circle nothing wants to cross: soak most of every hit for two turns, mend, and breathe.',
    tags: ['holy'],
    requirements: { freeHand: true, attributes: { WIL: 12 } },
    target: SELF,
    effects: [
      { kind: 'status', status: 'guard', duration: 2, potency: 60 },
      { kind: 'status', status: 'regen', duration: 3, potency: 4 },
      { kind: 'stress', amount: -8 },
    ],
    scrollCharges: 1,
    tomeCost: { essence: 27, cooldown: 6 },
    tomeRequirements: { attributes: { WIL: 14 } },
    anim: 'buff',
    sfx: 'spell_holy',
    log: ['You draw the circle with your heel and the air inside goes still.', 'A pale ring closes around you. They hesitate at its edge.'],
  },
];

const SPELL_BY_ID = new Map<string, SpellDef>(SPELL_DEFS.map((d) => [d.id, d]));

export function getSpell(id: SpellId): SpellDef {
  const def = SPELL_BY_ID.get(id);
  if (!def) throw new Error(`unknown spell: ${String(id)}`);
  return def;
}

export function findSpell(id: string): SpellDef | undefined {
  return SPELL_BY_ID.get(id);
}

/** Spells in canonical order (SPELLS of ids.ts). */
export const SPELLS_IN_ORDER: readonly SpellDef[] = SPELLS.map((id) => getSpell(id));
