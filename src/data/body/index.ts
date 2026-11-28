/**
 * Body and mind content (GDD §4, ADR 0006): wounds, traumas, afflictions, virtues, prosthetic effects.
 * Owner: sim-character. Rules that use these tables live in src/sim/body; formulas are documented in
 * docs/systems/character.md.
 */
import { AFFLICTIONS, NEGATIVE_TRAUMAS, POSITIVE_TRAUMAS, PROSTHETICS, TRAUMAS, VIRTUES, WOUNDS } from '../ids';
import type {
  AfflictionId,
  ItemBaseId,
  ProstheticId,
  ProstheticSocket,
  TraumaId,
  VirtueId,
  WoundId,
} from '../ids';
import type { AfflictionDef, Bonus, ModTarget, ModCondition, ModKind, Modifier, TraumaDef, VirtueDef, WoundDef } from '../../sim/types';

const mod = (target: ModTarget, kind: ModKind, value: number, when?: ModCondition): Modifier =>
  when ? { target, kind, value, when } : { target, kind, value };
const flat = (target: ModTarget, value: number, when?: ModCondition): Modifier => mod(target, 'flat', value, when);
const inc = (target: ModTarget, value: number, when?: ModCondition): Modifier => mod(target, 'increased', value, when);
const more = (target: ModTarget, value: number, when?: ModCondition): Modifier => mod(target, 'more', value, when);
const bonus = (...modifiers: Modifier[]): Bonus => ({ modifiers });

const DARK = { lightBands: ['dark', 'pitch_black'] } as const satisfies ModCondition;

// ---------------------------------------------------------------------------------------------------------------
// Wounds (GDD §4.2)
// ---------------------------------------------------------------------------------------------------------------

/** Rooms an untreated `infection` takes to become `sepsis`. */
export const SEPSIS_AFTER_ROOMS = 3;
/** Rooms `deathsDoorRecovery` lasts (GDD §4.1). */
export const DEATHS_DOOR_RECOVERY_ROOMS = 3;
/** Wounds that a field treatment REMOVES (instead of marking them `treated`). */
export const FIELD_CURED_WOUNDS: readonly WoundId[] = ['infection', 'concussion'];

const WOUND_LIST: WoundDef[] = [
  {
    id: 'fracture',
    name: 'Fracture',
    description: 'A broken bone grinds under the skin. Splint it before it festers.',
    bonus: {},
    treatedBy: ['splint'],
    infectsAfterRooms: 3,
    surgeonCost: 60,
  },
  {
    id: 'mangled',
    name: 'Mangled',
    description: 'Torn meat and splinters of bone. The limb is useless until a field surgery kit or the Surgeon.',
    bonus: bonus(flat('stressResist', -5)),
    treatedBy: ['field_surgery_kit'],
    treatedInto: 'fracture',
    infectsAfterRooms: 3,
    surgeonCost: 140,
  },
  {
    id: 'severed',
    name: 'Severed',
    description: 'Gone. A tourniquet closes the stump; only the Surgeon can fit a prosthetic.',
    bonus: bonus(flat('stressResist', -5)),
    treatedBy: ['tourniquet'],
    infectsAfterRooms: 3,
  },
  {
    id: 'concussion',
    name: 'Concussion',
    description: 'The world rings and swims. Smelling salts clear the head.',
    bonus: bonus(flat('accuracy', -10), inc('spellPower', -20), flat('INT', -2), flat('stressResist', -10)),
    treatedBy: ['smelling_salts'],
    infectsAfterRooms: 0,
    surgeonCost: 40,
  },
  {
    id: 'eyeInjured',
    name: 'Injured Eye',
    description: 'A weeping, half-blind eye. Bandage it or it will rot.',
    bonus: bonus(flat('accuracy', -5), flat('PER', -1)),
    treatedBy: ['bandage'],
    infectsAfterRooms: 3,
    surgeonCost: 50,
  },
  {
    id: 'eyeLost',
    name: 'Lost Eye',
    description: 'An empty socket. Only a transplant gives sight back.',
    bonus: bonus(flat('accuracy', -10), flat('PER', -3)),
    treatedBy: ['bandage'],
    infectsAfterRooms: 3,
  },
  {
    id: 'infection',
    name: 'Infection',
    description: `An untreated wound has turned. Antiseptic, or it becomes sepsis in ${SEPSIS_AFTER_ROOMS} rooms.`,
    bonus: bonus(inc('maxHp', -10), flat('healingReceived', -20), flat('resistBlight', -10)),
    treatedBy: ['antiseptic'],
    infectsAfterRooms: 0,
    surgeonCost: 50,
  },
  {
    id: 'sepsis',
    name: 'Sepsis',
    description: 'Rot in the blood. Your body is failing; only the Surgeon can cut it out.',
    bonus: bonus(inc('maxHp', -25), flat('healingReceived', -30), flat('VIT', -2), inc('speed', -10)),
    treatedBy: [],
    infectsAfterRooms: 0,
    surgeonCost: 200,
  },
  {
    id: 'deathsDoorRecovery',
    name: "Death's Door Recovery",
    description: `You came back from the brink, shaking. Fades after ${DEATHS_DOOR_RECOVERY_ROOMS} rooms.`,
    bonus: bonus(inc('speed', -10), flat('accuracy', -5), inc('damage', -10), flat('stressResist', -10)),
    treatedBy: [],
    infectsAfterRooms: 0,
    surgeonCost: 30,
  },
];

/**
 * Part-dependent effects of limb wounds, applied per wound instance on top of `WoundDef.bonus`. With a prosthetic
 * fitted on a severed limb, the severed penalty is scaled by (1 − prosthetic function): peg leg half, iron leg and
 * clockwork arm none, hook hand half (sim/body `bodyBonuses`).
 */
export const LIMB_WOUND_EFFECTS: Record<'fracture' | 'mangled' | 'severed', Record<'arm' | 'leg', Modifier[]>> = {
  fracture: {
    arm: [flat('physDamage', -15), flat('accuracy', -8)],
    leg: [inc('speed', -10), flat('dodge', -8), flat('fleeChance', -15)],
  },
  // GDD §4.1 (ruling #502): a mangled leg is −50% dodge, −25% speed (and no fleeing); a severed one −35% speed.
  mangled: {
    arm: [flat('physDamage', -10), flat('accuracy', -10)],
    leg: [more('dodge', -50), more('speed', -25)],
  },
  severed: {
    arm: [flat('physDamage', -10), flat('accuracy', -10)],
    leg: [more('dodge', -50), more('speed', -35)],
  },
};

/** Penalty while Blind (both eyes lost, no seeing prosthetic). Ignored with `eldritch_sight`. */
export const BLIND_MODIFIERS: readonly Modifier[] = [
  flat('accuracy', -50),
  flat('critChance', -10),
  flat('searchPower', -10),
  flat('trapSense', -10),
];

// ---------------------------------------------------------------------------------------------------------------
// Prosthetics (GDD §7.2 / §7.5; fitted by the Surgeon, become part of the body)
// ---------------------------------------------------------------------------------------------------------------

export interface ProstheticEffect {
  id: ProstheticId;
  name: string;
  sockets: readonly ProstheticSocket[];
  /** 0..1, mirrors `ProstheticProps.function` of the item. */
  function: number;
  /** Arms: what the hand can hold. `oneHanded`: one-handed items only (no two-handers). */
  grip?: 'oneHanded' | 'any';
  /** Legs: walking leg (removes the severed-leg penalty, allows fleeing). */
  walks?: boolean;
  /** Eyes: the eye counts as `intact`. */
  sees?: boolean;
  /** Extra modifiers of the prosthetic itself (the severed penalty is scaled by 1 − function separately). */
  modifiers: Modifier[];
  description: string;
}

const PROSTHETIC_LIST: ProstheticEffect[] = [
  {
    id: 'hook_hand',
    name: 'Hook Hand',
    sockets: ['armL', 'armR'],
    function: 0.5,
    grip: 'oneHanded',
    modifiers: [flat('resistBleed', 5)],
    description: 'Holds one-handed items. Half the lost-arm penalty remains.',
  },
  {
    id: 'clockwork_arm',
    name: 'Clockwork Arm',
    sockets: ['armL', 'armR'],
    function: 1,
    grip: 'any',
    modifiers: [flat('STR', 2), inc('speed', -3)],
    description: 'A full arm of brass and gut-string: no lost-arm penalty. +2 STR, 3% reduced speed.',
  },
  {
    id: 'peg_leg',
    name: 'Peg Leg',
    sockets: ['legL', 'legR'],
    function: 0.5,
    walks: true,
    modifiers: [flat('fleeChance', -15)],
    description: 'You can walk and flee again, badly: half the lost-leg penalty remains, −15 flee chance.',
  },
  {
    id: 'iron_leg',
    name: 'Iron Leg',
    sockets: ['legL', 'legR'],
    function: 1,
    walks: true,
    modifiers: [flat('injuryResist', 5)],
    description: 'Heavy and sure: no lost-leg penalty. +5 injury resist.',
  },
  {
    id: 'glass_eye',
    name: 'Glass Eye',
    sockets: ['eyeL', 'eyeR'],
    function: 0,
    modifiers: [flat('stressResist', 5), flat('LCK', 1)],
    description: 'Sees nothing, but people stop staring. +5 stress resist, +1 LCK.',
  },
  {
    id: 'eldritch_eye',
    name: 'Eldritch Eye',
    sockets: ['eyeL', 'eyeR'],
    function: 1,
    sees: true,
    modifiers: [flat('INT', 2), flat('resistOccult', 10), flat('stressResist', -10)],
    description: 'Sight returns, and more than sight. +2 INT, +10 occult resist, −10 stress resist.',
  },
];

// ---------------------------------------------------------------------------------------------------------------
// Traumas (GDD §4.3)
// ---------------------------------------------------------------------------------------------------------------

const TRAUMA_LIST: TraumaDef[] = [
  {
    id: 'hemophobia',
    name: 'Hemophobia',
    description: 'The sight of blood unmans you.',
    positive: false,
    bonus: bonus(inc('damage', -15, { versusStatus: 'bleed' }), flat('stressResist', -20, { selfStatus: 'bleed' })),
    cureCost: 200,
  },
  {
    id: 'claustrophobia',
    name: 'Claustrophobia',
    description: 'The walls lean closer every room.',
    positive: false,
    bonus: bonus(flat('stressResist', -10), flat('dodge', -3)),
    cureCost: 180,
  },
  {
    id: 'nyctophobia',
    name: 'Nyctophobia',
    description: 'Darkness has teeth.',
    positive: false,
    bonus: bonus(flat('stressResist', -25, DARK), flat('accuracy', -10, DARK)),
    cureCost: 220,
  },
  {
    id: 'ossophobia',
    name: 'Ossophobia',
    description: 'Bones should not walk.',
    positive: false,
    bonus: bonus(inc('damage', -15, { versusTags: ['undead'] }), flat('stressResist', -20, { versusTags: ['undead'] })),
    cureCost: 200,
  },
  {
    id: 'night_terrors',
    name: 'Night Terrors',
    description: 'Rest brings no rest.',
    positive: false,
    bonus: bonus(flat('healingReceived', -15, { inCombat: false }), inc('maxEssence', -10)),
    cureCost: 160,
  },
  {
    id: 'tremors',
    name: 'Tremors',
    description: 'Your hands will not stop shaking.',
    positive: false,
    bonus: bonus(flat('accuracy', -8), flat('critChance', -3), inc('spellPower', -10)),
    cureCost: 220,
  },
  {
    id: 'kleptomania',
    name: 'Kleptomania',
    description: 'Shopkeepers count their wares when you walk in.',
    positive: false,
    bonus: bonus(flat('priceMod', 15), flat('goldFind', 10)),
    cureCost: 120,
  },
  {
    id: 'phantom_limb',
    name: 'Phantom Limb',
    description: 'It itches. It is not there.',
    positive: false,
    bonus: bonus(flat('stressResist', -5), flat('damageTaken', 5)),
    cureCost: 150,
  },
  {
    id: 'survivors_guilt',
    name: "Survivor's Guilt",
    description: 'Why you, and not them?',
    positive: false,
    bonus: bonus(flat('stressResist', -15), flat('healingReceived', -10)),
    cureCost: 180,
  },
  {
    id: 'flagellant_urge',
    name: 'Flagellant Urge',
    description: 'Pain is the only prayer that is answered.',
    positive: false,
    bonus: bonus(inc('damage', 10, { selfHpBelowPct: 50 }), flat('healingReceived', -25), flat('resistBleed', -15)),
    cureCost: 160,
  },
  {
    id: 'hardened',
    name: 'Hardened',
    description: 'You have seen worse. You think.',
    positive: true,
    bonus: bonus(flat('stressResist', 15)),
    cureCost: 60,
  },
  {
    id: 'eagle_eye',
    name: 'Eagle Eye',
    description: 'Nothing escapes your notice.',
    positive: true,
    bonus: bonus(flat('accuracy', 8), flat('PER', 2)),
    cureCost: 60,
  },
  {
    id: 'iron_gut',
    name: 'Iron Gut',
    description: 'Rot and rancid meat sit well with you.',
    positive: true,
    bonus: bonus(flat('resistBlight', 25), flat('healingReceived', 10)),
    cureCost: 60,
  },
  {
    id: 'night_owl',
    name: 'Night Owl',
    description: 'Your eyes love the dark.',
    positive: true,
    bonus: bonus(flat('accuracy', 10, DARK), flat('dodge', 5, DARK)),
    cureCost: 60,
  },
  {
    id: 'bloodlust',
    name: 'Bloodlust',
    description: 'The smell of blood quickens you.',
    positive: true,
    bonus: bonus(inc('damage', 10, { versusStatus: 'bleed' }), flat('lifesteal', 2)),
    cureCost: 60,
  },
  {
    id: 'lucky',
    name: 'Lucky',
    description: 'Fortune smiles, crookedly.',
    positive: true,
    bonus: bonus(flat('LCK', 3), flat('critChance', 2)),
    cureCost: 60,
  },
  {
    id: 'quick_reflexes',
    name: 'Quick Reflexes',
    description: 'You move before you think.',
    positive: true,
    bonus: bonus(flat('dodge', 6), inc('speed', 5)),
    cureCost: 60,
  },
  {
    id: 'steady_hands',
    name: 'Steady Hands',
    description: 'A surgeon’s calm in the slaughter.',
    positive: true,
    bonus: bonus(flat('accuracy', 5), flat('critMult', 15)),
    cureCost: 60,
  },
];

// ---------------------------------------------------------------------------------------------------------------
// Afflictions and virtues (GDD §4.3)
// ---------------------------------------------------------------------------------------------------------------

const AFFLICTION_LIST: AfflictionDef[] = [
  {
    id: 'paranoid',
    name: 'Paranoid',
    description: 'Everyone is a traitor. Refuses help and twitches at shadows.',
    bonus: bonus(flat('dodge', 5), flat('accuracy', -10), flat('stressResist', -10)),
    actOutChance: 0.2,
    actOut: ['refuseHeal', 'refuseItem', 'skipTurn'],
    stressPerTurn: 2,
    barks: ['Keep your poultices. I know what is in them.', 'They are watching from the walls.', 'Who moved? WHO MOVED?'],
  },
  {
    id: 'hopeless',
    name: 'Hopeless',
    description: 'What is the point? Fights limply, refuses to be healed.',
    bonus: bonus(inc('damage', -20), flat('healingReceived', -50)),
    actOutChance: 0.25,
    actOut: ['skipTurn', 'refuseHeal'],
    stressPerTurn: 3,
    barks: ['We are already dead.', 'Leave me. Just leave me.', 'The candle is out. It was always out.'],
  },
  {
    id: 'masochistic',
    name: 'Masochistic',
    description: 'Pain is clarity. Lowers its guard and cuts itself.',
    bonus: bonus(flat('damageTaken', 10), flat('dodge', -10)),
    actOutChance: 0.15,
    actOut: ['attackSelf', 'refuseHeal'],
    stressPerTurn: 2,
    barks: ['More. MORE.', 'Let it bleed, it feels like prayer.', 'Again, harder.'],
  },
  {
    id: 'frenzied',
    name: 'Frenzied',
    description: 'Blood in the eyes. Hits harder, wilder, and forgets the plan.',
    bonus: bonus(inc('damage', 15), flat('accuracy', -10), flat('dodge', -10)),
    actOutChance: 0.3,
    actOut: ['randomSkill', 'refuseItem'],
    stressPerTurn: 1,
    barks: ['RED! IT IS ALL RED!', 'Tear them open!', 'No plans. Only meat.'],
  },
  {
    id: 'fearful',
    name: 'Fearful',
    description: 'Wants out, now. Cowers and tries to run.',
    bonus: bonus(flat('dodge', 10), inc('damage', -25), flat('fleeChance', 20)),
    actOutChance: 0.25,
    actOut: ['flee', 'skipTurn'],
    stressPerTurn: 2,
    barks: ['I cannot, I cannot, I cannot…', 'Run! Why are you not running?', 'Please, not the dark again.'],
  },
  {
    id: 'irrational',
    name: 'Irrational',
    description: 'Laughs at the wrong moments and does the wrong things.',
    bonus: bonus(flat('accuracy', -15), flat('critChance', 5)),
    actOutChance: 0.3,
    actOut: ['randomSkill', 'attackSelf', 'skipTurn'],
    stressPerTurn: 2,
    barks: ['Hahaha! The bones are SINGING!', 'Left is right, and right is teeth.', 'Shh. The walls are telling a joke.'],
  },
];

const VIRTUE_LIST: VirtueDef[] = [
  {
    id: 'stalwart',
    name: 'Stalwart',
    description: 'Unbending as an old oak.',
    bonus: bonus(flat('deathblowResist', 15), flat('stressResist', 25), flat('injuryResist', 10)),
    stressHeal: 15,
    barks: ['I have stood in worse places than this.', 'Not today.'],
  },
  {
    id: 'courageous',
    name: 'Courageous',
    description: 'Fear burns away into resolve.',
    bonus: bonus(inc('damage', 15), flat('stressResist', 20)),
    stressHeal: 20,
    barks: ['Come then! All of you!', 'The dark is only dark.'],
  },
  {
    id: 'focused',
    name: 'Focused',
    description: 'Every motion is measured.',
    bonus: bonus(flat('accuracy', 12), flat('critChance', 8)),
    stressHeal: 15,
    barks: ['Breathe. Aim. Again.', 'I see every seam in their armour.'],
  },
  {
    id: 'vigorous',
    name: 'Vigorous',
    description: 'The body remembers how to heal.',
    bonus: bonus(flat('healingReceived', 25), inc('maxHp', 10), flat('resistBleed', 20)),
    stressHeal: 15,
    barks: ['Blood clots. Bones knit. Onward.', 'I feel… alive.'],
  },
  {
    id: 'powerful',
    name: 'Powerful',
    description: 'A terrible strength wakes.',
    bonus: bonus(inc('damage', 25), inc('speed', 10)),
    stressHeal: 10,
    barks: ['I will break them like kindling.', 'Strength! At last!'],
  },
];

// ---------------------------------------------------------------------------------------------------------------
// Registries
// ---------------------------------------------------------------------------------------------------------------

function registry<I extends string, T extends { id: I }>(kind: string, ids: readonly I[], list: readonly T[]): Record<I, T> {
  const out = {} as Record<I, T>;
  for (const def of list) {
    if (out[def.id]) throw new Error(`data/body: duplicate ${kind} ${def.id}`);
    out[def.id] = def;
  }
  for (const id of ids) if (!out[id]) throw new Error(`data/body: missing ${kind} ${id}`);
  return out;
}

export const WOUND_DEFS: Record<WoundId, WoundDef> = registry('wound', WOUNDS, WOUND_LIST);
export const TRAUMA_DEFS: Record<TraumaId, TraumaDef> = registry('trauma', TRAUMAS, TRAUMA_LIST);
export const AFFLICTION_DEFS: Record<AfflictionId, AfflictionDef> = registry('affliction', AFFLICTIONS, AFFLICTION_LIST);
export const VIRTUE_DEFS: Record<VirtueId, VirtueDef> = registry('virtue', VIRTUES, VIRTUE_LIST);
export const PROSTHETIC_EFFECTS: Record<ProstheticId, ProstheticEffect> = registry('prosthetic', PROSTHETICS, PROSTHETIC_LIST);

function lookup<T>(kind: string, table: Record<string, T>, id: string): T {
  const def = Object.prototype.hasOwnProperty.call(table, id) ? table[id] : undefined;
  if (!def) throw new Error(`data/body: unknown ${kind} '${id}'`);
  return def;
}

export const getWoundDef = (id: WoundId): WoundDef => lookup('wound', WOUND_DEFS, id);
export const getTraumaDef = (id: TraumaId): TraumaDef => lookup('trauma', TRAUMA_DEFS, id);
export const getAfflictionDef = (id: AfflictionId): AfflictionDef => lookup('affliction', AFFLICTION_DEFS, id);
export const getVirtueDef = (id: VirtueId): VirtueDef => lookup('virtue', VIRTUE_DEFS, id);
export const getProstheticEffect = (id: ProstheticId): ProstheticEffect => lookup('prosthetic', PROSTHETIC_EFFECTS, id);

export const isNegativeTrauma = (id: TraumaId): boolean => (NEGATIVE_TRAUMAS as readonly string[]).includes(id);
export const isPositiveTrauma = (id: TraumaId): boolean => (POSITIVE_TRAUMAS as readonly string[]).includes(id);

/** Field items per wound, for UI hints ("treat with: splint"). */
export function treatmentsFor(wound: WoundId): readonly ItemBaseId[] {
  return getWoundDef(wound).treatedBy;
}
