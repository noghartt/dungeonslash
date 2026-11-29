/**
 * Combat statuses (GDD §4.2). Owner: sim-combat.
 *
 * Reading the numbers (the engine is src/sim/combat/statuses.ts):
 *  - `duration` on an instance counts the bearer's own turns. Tick damage / healing happens at the START of the
 *    bearer's turn; the duration drops at the END of that turn (a status applied during the bearer's own turn is
 *    not counted down on that turn, so `guard` 1 covers every attack until the bearer's next turn ends).
 *  - `potency` is damage / heal per stack and tick for the DoT / HoT statuses, percent of damage soaked for
 *    `guard`, percent of weapon damage struck back for `riposte`, and the percent chance to lose a turn for
 *    `shocked`.
 *  - Bonuses target StatKeys only (never attributes): they are applied on top of `Combatant.stats` when used.
 *  - `bleed` and `blight` carry NO stat bonus on purpose: they persist on the hero between rooms, and sim/body
 *    may fold persistent statuses into `computeStats` without counting anything twice.
 */
import type { BleedSeverity, StatusId } from '../ids';
import { STATUSES } from '../ids';
import type { StatusDef } from '../../sim/types';

export const STATUS_DEFS: readonly StatusDef[] = [
  {
    id: 'bleed',
    name: 'Bleeding',
    description: 'Loses blood at the start of every turn. A light bleed clots by itself and never stacks; a heavy bleed runs until it is tied off, and worsens.',
    positive: false,
    stacking: 'stack',
    maxStacks: 2,
    resist: 'bleed',
    tickDamage: 'slash',
    persistent: true,
  },
  {
    id: 'blight',
    name: 'Blighted',
    description: 'Rot in the blood: blight damage at the start of every turn, worse with every stack.',
    positive: false,
    stacking: 'stack',
    maxStacks: 5,
    resist: 'blight',
    tickDamage: 'blight',
    persistent: true,
  },
  {
    id: 'burn',
    name: 'Burning',
    description: 'On fire: fire damage at the start of every turn.',
    positive: false,
    stacking: 'stack',
    maxStacks: 3,
    resist: 'fire',
    tickDamage: 'fire',
  },
  {
    id: 'frostbite',
    name: 'Frostbitten',
    description: 'Numb and slow: acts less often and dodges poorly.',
    positive: false,
    stacking: 'refresh',
    maxStacks: 1,
    resist: 'frost',
    bonus: {
      modifiers: [
        { target: 'speed', kind: 'more', value: -25 },
        { target: 'dodge', kind: 'flat', value: -10 },
      ],
    },
  },
  {
    id: 'shocked',
    name: 'Shocked',
    description: 'Muscles jump on their own: may lose a turn, and aims badly.',
    positive: false,
    stacking: 'refresh',
    maxStacks: 1,
    resist: 'shock',
    bonus: { modifiers: [{ target: 'accuracy', kind: 'flat', value: -10 }] },
  },
  {
    id: 'stun',
    name: 'Stunned',
    description: 'Loses the next turn.',
    positive: false,
    stacking: 'refresh',
    maxStacks: 1,
    skipsTurn: true,
  },
  {
    id: 'blind',
    name: 'Blinded',
    description: 'Cannot see: attacks go wide and scrolls cannot be read.',
    positive: false,
    stacking: 'refresh',
    maxStacks: 1,
    bonus: {
      modifiers: [
        { target: 'accuracy', kind: 'flat', value: -35 },
        { target: 'dodge', kind: 'flat', value: -10 },
      ],
    },
  },
  {
    id: 'marked',
    name: 'Marked',
    description: 'Singled out: takes more damage from everything.',
    positive: false,
    stacking: 'refresh',
    maxStacks: 1,
    bonus: {
      modifiers: [
        { target: 'damageTaken', kind: 'increased', value: 25 },
        { target: 'dodge', kind: 'flat', value: -5 },
      ],
    },
  },
  {
    id: 'guard',
    name: 'Guarding',
    description: 'Braced behind steel: soaks a share of every hit.',
    positive: true,
    stacking: 'max',
    maxStacks: 1,
  },
  {
    id: 'riposte',
    name: 'Riposte',
    description: 'Strikes back at whoever attacks in melee.',
    positive: true,
    stacking: 'refresh',
    maxStacks: 1,
  },
  {
    id: 'regen',
    name: 'Regenerating',
    description: 'Flesh knits: heals at the start of every turn.',
    positive: true,
    stacking: 'refresh',
    maxStacks: 1,
    tickHeal: true,
  },
  {
    id: 'hallowed',
    name: 'Hallowed',
    description: 'Stands on consecrated ground: the mind holds and the unclean recoil.',
    positive: true,
    stacking: 'refresh',
    maxStacks: 1,
    bonus: {
      modifiers: [
        { target: 'stressResist', kind: 'flat', value: 30 },
        { target: 'resistOccult', kind: 'flat', value: 30 },
        { target: 'resistHoly', kind: 'flat', value: 30 },
        { target: 'damage', kind: 'increased', value: 25, when: { versusTags: ['undead', 'vampire', 'eldritch'] } },
      ],
    },
  },
  {
    id: 'frenzy',
    name: 'Frenzied',
    description: 'Blood-drunk: hits harder and faster, and forgets to protect itself.',
    positive: true,
    stacking: 'refresh',
    maxStacks: 1,
    bonus: {
      modifiers: [
        { target: 'damage', kind: 'increased', value: 30 },
        { target: 'speed', kind: 'increased', value: 15 },
        { target: 'damageTaken', kind: 'increased', value: 20 },
        { target: 'accuracy', kind: 'flat', value: -5 },
      ],
    },
  },
  // --- post-MVP drowned abbey (ADR 0029) ---
  {
    id: 'drowning',
    name: 'Drowning',
    description: 'Held under black water: the lungs burn and the mind goes white. Loses breath at the start of every turn, panics, and fights badly until it tears free.',
    positive: false,
    stacking: 'refresh',
    maxStacks: 1,
    // suffocation: no armour and no resistance helps against water in the lungs
    tickDamage: 'blunt',
    tickStress: 3,
    bonus: {
      modifiers: [
        { target: 'accuracy', kind: 'flat', value: -10 },
        { target: 'dodge', kind: 'flat', value: -10 },
      ],
    },
  },
];

const STATUS_BY_ID = new Map<string, StatusDef>(STATUS_DEFS.map((d) => [d.id, d]));

export function getStatusDef(id: StatusId): StatusDef {
  const def = STATUS_BY_ID.get(id);
  if (!def) throw new Error(`unknown status: ${String(id)}`);
  return def;
}

/**
 * Default potency of a status when the applying effect gives none (per stack and tick for DoTs, see the file
 * comment). Skills and spells override it with `Effect.potency`.
 */
export const STATUS_DEFAULT_POTENCY: Record<StatusId, number> = {
  bleed: 2,
  blight: 2,
  burn: 2,
  frostbite: 25,
  shocked: 25,
  stun: 1,
  blind: 35,
  marked: 25,
  guard: 40,
  riposte: 70,
  regen: 3,
  hallowed: 1,
  frenzy: 1,
  drowning: 2,
};

/** Default tick damage per stack of a bleed by severity (when the effect gives no potency). */
export const BLEED_POTENCY: Record<BleedSeverity, number> = { light: 2, heavy: 3 };

/** Statuses a `cleanse: 'negative'` removes. */
export const NEGATIVE_STATUSES: readonly StatusId[] = STATUSES.filter((s) => !getStatusDef(s).positive);
