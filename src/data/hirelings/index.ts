/**
 * Hireling classes (post-MVP, ADR 0030): the fighters for hire at the Gravedigger's Gate. Rules and the tables:
 * docs/systems/character.md "Hirelings", docs/systems/combat.md "The party".
 *
 * A class is a FIXED fighter: a kit (shown, never edited), a body of the six humanoid parts, a short weighted
 * skill list the creature AI plays (their "default tactics"), stats at level 1 and growth per level. Skills are
 * `hireling_*` SkillDefs registered in the skill registry; `side: 'enemy'` means the dungeon's side, `'ally'` the
 * party (the hero included), `userRanks` where in the formation the user must stand to do it.
 *
 * Numbers are measured, not guessed: see the hireling rows of `pnpm sim:expeditions --hire` in world.md §8.
 */
import { HIRELING_CLASSES } from '../ids';
import type { HirelingClassId, HirelingSkillId, Rank } from '../ids';
import type { Effect, EnemyPartDef, HirelingClassDef, SkillDef, TargetSpec } from '../../sim/types';
import { registerSkills } from '../skills';

const ANY: Rank[] = [1, 2, 3, 4];
const FRONT: TargetSpec = { side: 'enemy', ranks: [1], scope: 'single' };
const REACH: TargetSpec = { side: 'enemy', ranks: [1, 2], scope: 'single' };
const FOE: TargetSpec = { side: 'enemy', ranks: ANY, scope: 'single' };
const FOES: TargetSpec = { side: 'enemy', ranks: ANY, scope: 'all' };
const SELF: TargetSpec = { side: 'self', ranks: [], scope: 'single' };
const ALLY: TargetSpec = { side: 'ally', ranks: ANY, scope: 'single' };
const ALLIES: TargetSpec = { side: 'ally', ranks: ANY, scope: 'all' };

const skill = (id: HirelingSkillId, def: Omit<SkillDef, 'id' | 'source'>): SkillDef => ({ id, source: 'enemy', ...def });

/** Skills of the hirelings. Damage is for level 1; `FighterDef.scaling.damagePct` raises it per level. */
export const HIRELING_SKILL_DEFS: readonly SkillDef[] = [
  // --- sellsword: holds the front -----------------------------------------------------------------------------
  skill('hireling_cut', {
    name: 'Cut',
    description: 'A plain soldier\'s cut at the front rank. From ranks 1–2.',
    target: FRONT,
    userRanks: [1, 2],
    accuracy: 88,
    effects: [
      { kind: 'damage', damageType: 'slash', amount: { min: 5, max: 8 } },
      { kind: 'status', status: 'bleed', severity: 'light', duration: 3, chance: 0.15 },
    ],
    anim: 'swing_light',
    sfx: 'swing_light',
    log: ['{actor} cuts {target} across the {part}.', '{actor\'s} longsword bites into {target\'s} {part}.', '{actor} steps in and opens {target\'s} {part}.'],
  }),
  skill('hireling_shield_rush', {
    name: 'Shield Rush',
    description: 'Rams the buckler into the front rank: may stun, and staggers. From rank 1.',
    target: FRONT,
    userRanks: [1],
    accuracy: 84,
    cost: { cooldown: 3 },
    effects: [
      { kind: 'damage', damageType: 'blunt', amount: { min: 3, max: 5 } },
      { kind: 'status', status: 'stun', duration: 1, chance: 0.3 },
      { kind: 'gauge', amount: -150 },
    ],
    anim: 'slam',
    sfx: 'block_shield',
    log: ['{actor} drives the buckler\'s rim into {target\'s} {part}.', '{actor} shoulders {target} back behind the shield.'],
  }),
  skill('hireling_hold_the_line', {
    name: 'Hold the Line',
    description: 'Braces behind the shield: soaks a share of every blow for two turns.',
    target: SELF,
    cost: { cooldown: 3 },
    effects: [{ kind: 'status', status: 'guard', duration: 2, potency: 45 }],
    anim: 'guard',
    sfx: 'block_shield',
    log: ['{actor} sets the shield and plants both feet.', '{actor} spits, raises the buckler and waits for it.'],
  }),

  // --- marksman: kills from the back --------------------------------------------------------------------------
  skill('hireling_shot', {
    name: 'Shot',
    description: 'A load of shot at any rank. From behind the front rank.',
    target: FOE,
    userRanks: [2, 3, 4],
    accuracy: 80,
    effects: [{ kind: 'damage', damageType: 'pierce', amount: { min: 5, max: 9 } }],
    anim: 'shoot',
    sfx: 'gunshot',
    log: ['{actor\'s} shot tears into {target\'s} {part}.', '{actor} fires past your shoulder; {target\'s} {part} takes it.', 'Smoke, a flat crack, and {target\'s} {part} is opened.'],
  }),
  skill('hireling_aimed_shot', {
    name: 'Aimed Shot',
    description: 'Takes a breath and goes for the head. From behind the front rank.',
    target: FOE,
    userRanks: [2, 3, 4],
    accuracy: 78,
    critBonus: 15,
    calledShot: { parts: ['head'], weight: 4 },
    cost: { cooldown: 3 },
    effects: [
      { kind: 'damage', damageType: 'pierce', amount: { min: 8, max: 12 } },
      { kind: 'gauge', amount: -120, chance: 0.5 },
    ],
    anim: 'shoot',
    sfx: 'gunshot',
    log: ['{actor} waits for the moment and puts the ball in {target\'s} {part}.', '{actor} sights along the barrel. {target\'s} {part} bursts.'],
  }),
  skill('hireling_stiletto', {
    name: 'Stiletto',
    description: 'A marksman dragged to the front fights with a knife, badly.',
    target: FRONT,
    userRanks: [1],
    accuracy: 82,
    effects: [{ kind: 'damage', damageType: 'pierce', amount: { min: 2, max: 4 } }],
    anim: 'stab',
    sfx: 'swing_light',
    log: ['{actor} jabs a stiletto at {target\'s} {part}.', 'Out of room to shoot, {actor} stabs at {target\'s} {part}.'],
  }),

  // --- flagellant: hurts, bleeds, and keeps the fear off ------------------------------------------------------
  skill('hireling_scourge', {
    name: 'Scourge',
    description: 'The spiked head on its chain reaches the first two ranks and opens them. From ranks 1–2.',
    target: REACH,
    userRanks: [1, 2],
    accuracy: 86,
    effects: [
      { kind: 'damage', damageType: 'slash', amount: { min: 4, max: 7 } },
      { kind: 'status', status: 'bleed', severity: 'light', duration: 3, chance: 0.5 },
    ],
    anim: 'swing_heavy',
    sfx: 'swing_heavy',
    log: ['{actor\'s} scourge wraps {target\'s} {part} and comes away red.', '{actor} lays the spiked chain across {target\'s} {part}.', 'Singing, {actor} flays {target\'s} {part}.'],
  }),
  skill('hireling_mortify', {
    name: 'Mortify',
    description: 'Strikes the own back bloody: three turns of ecstasy (+35% damage), and the fear lets go.',
    target: SELF,
    cost: { cooldown: 4 },
    effects: [
      { kind: 'damage', damageType: 'slash', amount: { min: 3, max: 4, scale: 'none' }, canCrit: false },
      { kind: 'buff', name: 'Ecstasy', bonus: { modifiers: [{ target: 'damage', kind: 'more', value: 35 }] }, turns: 3 },
      { kind: 'stress', amount: -12 },
    ],
    anim: 'buff',
    sfx: 'hit_flesh',
    log: ['{actor} turns the scourge on the own back and laughs.', '{actor} strikes the own shoulders bloody. The eyes go bright.'],
  }),
  skill('hireling_litany', {
    name: 'Litany of Ash',
    description: 'A hoarse prayer that takes some of the dread off everyone in the party.',
    target: ALLIES,
    cost: { cooldown: 4 },
    effects: [{ kind: 'stress', amount: -6 }],
    anim: 'shriek',
    sfx: 'buff',
    log: ['{actor} roars the Litany of Ash; the dark seems to listen.', '{actor} chants, and the fear loosens its fingers.'],
  }),

  // --- plague doctor: mends, cures, poisons -------------------------------------------------------------------
  skill('hireling_tincture', {
    name: 'Tincture',
    description: 'Tends whoever in the party is worst off: mends flesh, stops bleeding and rot.',
    target: ALLY,
    cost: { cooldown: 1 },
    effects: [
      { kind: 'heal', amount: { min: 4, max: 7, attr: { INT: 0.3 }, scale: 'none' } },
      { kind: 'cleanse', statuses: ['bleed', 'blight', 'burn'] },
    ],
    anim: 'use_item',
    sfx: 'heal',
    log: ['{actor} forces a bitter tincture on {target} and binds what bleeds.', '{actor\'s} gloved hands work fast; {target} can stand again.', '{actor} packs {target\'s} wound and mutters a dosage.'],
  }),
  skill('hireling_lancet', {
    name: 'Lancet',
    description: 'A dirty blade for the first two ranks; what it opens rots. From ranks 1–3.',
    target: REACH,
    userRanks: [1, 2, 3],
    accuracy: 84,
    effects: [
      { kind: 'damage', damageType: 'pierce', amount: { min: 3, max: 5 } },
      { kind: 'status', status: 'blight', duration: 3, stacks: 1, chance: 0.5 },
    ],
    anim: 'stab',
    sfx: 'swing_light',
    log: ['{actor} opens {target\'s} {part} with a lancet that was never clean.', '{actor} lances {target\'s} {part}; the edges blacken.'],
  }),
  skill('hireling_miasma_flask', {
    name: 'Miasma Flask',
    description: 'A flask of something yellow over the whole enemy line: blight.',
    target: FOES,
    accuracy: 90,
    cost: { cooldown: 4 },
    effects: [
      { kind: 'damage', damageType: 'blight', amount: { min: 2, max: 3 }, canCrit: false },
      { kind: 'status', status: 'blight', duration: 3, stacks: 1, chance: 0.6 },
    ],
    anim: 'throw',
    sfx: 'debuff',
    log: ['{actor\'s} flask bursts; yellow vapour crawls over {target}.', 'Glass breaks at {target\'s} feet. {target} breathes it in.'],
  }),
];

registerSkills(HIRELING_SKILL_DEFS);

/** head 15 · torso 41 · arms 11 · legs 11 (sums to 100). A head is a smaller target on someone who expects the blow. */
function body(armor: { head: number; torso: number; arms: number; legs: number }): EnemyPartDef[] {
  const part = (id: EnemyPartDef['id'], role: EnemyPartDef['role'], name: string, hpShare: number, hitWeight: number, a: number, vital: boolean): EnemyPartDef => ({
    id,
    role,
    name,
    hpShare,
    hitWeight,
    armor: a,
    vital,
    severable: !vital || role === 'head',
  });
  return [
    part('head', 'head', 'head', 15, 6, armor.head, true),
    part('torso', 'torso', 'chest', 41, 46, armor.torso, true),
    part('armL', 'arm', 'left arm', 11, 13, armor.arms, false),
    part('armR', 'arm', 'right arm', 11, 13, armor.arms, false),
    part('legL', 'leg', 'left leg', 11, 11, armor.legs, false),
    part('legR', 'leg', 'right leg', 11, 11, armor.legs, false),
  ];
}

const disables = (parts: EnemyPartDef[], which: Partial<Record<string, HirelingSkillId[]>>): EnemyPartDef[] =>
  parts.map((p) => {
    const skills = which[p.id];
    return skills ? { ...p, disablesSkills: skills } : p;
  });

/** Growth per level beyond the first, every class: +9% HP and damage (a level-6 hireling: +45%). */
const GROWTH = { hpPct: 9, damagePct: 9 } as const;

export const HIRELING_CLASS_DEFS: readonly HirelingClassDef[] = [
  {
    id: 'sellsword',
    name: 'Sellsword',
    description: 'A deserter of three wars who has learned what a shield is for. Stands where it hurts and is paid for it.',
    line: 'front',
    role: 'Front rank: takes the blows meant for you, cuts, stuns with the shield.',
    fee: 90,
    wage: 30,
    kit: ['longsword', 'wooden_buckler', 'chainmail', 'iron_sallet'],
    fighter: {
      name: 'Sellsword',
      description: 'Hired steel.',
      tier: 'normal',
      bodyPlan: 'humanoid',
      tags: ['human'],
      size: 1,
      stats: { maxHp: 64, speed: 96, dodge: 6, critChance: 5, stressResist: 20 },
      attributes: { STR: 13, VIT: 13 },
      scaling: GROWTH,
      parts: disables(body({ head: 4, torso: 5, arms: 3, legs: 1 }), { armL: ['hireling_shield_rush', 'hireling_hold_the_line'] }),
      skills: [
        { skillId: 'hireling_cut', weight: 10 },
        { skillId: 'hireling_shield_rush', weight: 5 },
        { skillId: 'hireling_hold_the_line', weight: 8, when: [{ kind: 'selfHpPct', op: 'lt', value: 60 }, { kind: 'selfStatus', status: 'guard', present: false }] },
      ],
      preferredRanks: [1],
      leavesCorpse: true,
      xp: 0,
    },
  },
  {
    id: 'marksman',
    name: 'Marksman',
    description: 'A poacher with a blunderbuss older than he is. Wants somebody else between him and whatever it is.',
    line: 'back',
    role: 'Back rank: shoots anything in the enemy line, aims for heads. Useless with a knife.',
    fee: 110,
    wage: 35,
    kit: ['blunderbuss', 'stiletto', 'hunter_coat', 'leather_hood'],
    fighter: {
      name: 'Marksman',
      description: 'A steady hand behind the line.',
      tier: 'normal',
      bodyPlan: 'humanoid',
      tags: ['human'],
      size: 1,
      stats: { maxHp: 42, speed: 104, dodge: 10, critChance: 10, accuracy: 2 },
      attributes: { AGI: 13, PER: 14 },
      scaling: GROWTH,
      parts: disables(body({ head: 1, torso: 2, arms: 1, legs: 1 }), { armR: ['hireling_shot', 'hireling_aimed_shot'] }),
      skills: [
        { skillId: 'hireling_shot', weight: 10 },
        { skillId: 'hireling_aimed_shot', weight: 7 },
        { skillId: 'hireling_stiletto', weight: 10 },
      ],
      preferredRanks: [3, 4],
      leavesCorpse: true,
      xp: 0,
    },
  },
  {
    id: 'flagellant',
    name: 'Flagellant',
    description: 'One of the Ash Penitents. Asks little pay; the dungeon is the penance. Sings while the scourge works.',
    line: 'front',
    role: 'Front ranks: bleeds the first two enemy ranks, whips up a frenzy, prays the party\'s dread down.',
    fee: 70,
    wage: 20,
    kit: ['morning_star', 'tattered_robe', 'rosary'],
    fighter: {
      name: 'Flagellant',
      description: 'A penitent who has found a use for it.',
      tier: 'normal',
      bodyPlan: 'humanoid',
      tags: ['human'],
      size: 1,
      stats: { maxHp: 54, speed: 108, dodge: 8, critChance: 8, stressResist: 45, resistBleed: 40 },
      attributes: { STR: 12, WIL: 15 },
      scaling: GROWTH,
      parts: body({ head: 0, torso: 1, arms: 0, legs: 0 }),
      skills: [
        { skillId: 'hireling_scourge', weight: 10 },
        { skillId: 'hireling_mortify', weight: 6, when: [{ kind: 'selfHpPct', op: 'gte', value: 45 }] },
        { skillId: 'hireling_litany', weight: 4 },
      ],
      preferredRanks: [1, 2],
      leavesCorpse: true,
      xp: 0,
    },
  },
  {
    id: 'plague_doctor',
    name: 'Plague Doctor',
    description: 'Struck from the Apothecary\'s rolls for reasons nobody will repeat. Keeps people alive out of curiosity.',
    line: 'back',
    role: 'Back rank: mends whoever is worst off, stops bleeding and rot, poisons the enemy line.',
    fee: 130,
    wage: 40,
    kit: ['plague_doctor_mask', 'stiletto', 'leather_jerkin', 'holy_censer'],
    fighter: {
      name: 'Plague Doctor',
      description: 'A beak, a bag, and steady hands.',
      tier: 'normal',
      bodyPlan: 'humanoid',
      tags: ['human'],
      size: 1,
      stats: { maxHp: 40, speed: 100, dodge: 10, critChance: 4, stressResist: 10, resistBlight: 60 },
      attributes: { INT: 15, PER: 12 },
      scaling: GROWTH,
      parts: body({ head: 2, torso: 2, arms: 1, legs: 1 }),
      skills: [
        { skillId: 'hireling_tincture', weight: 24 },
        { skillId: 'hireling_lancet', weight: 8 },
        { skillId: 'hireling_miasma_flask', weight: 6 },
      ],
      preferredRanks: [3, 4],
      leavesCorpse: true,
      xp: 0,
    },
  },
];

const BY_ID = new Map<string, HirelingClassDef>(HIRELING_CLASS_DEFS.map((d) => [d.id, d]));

export function getHirelingClass(id: HirelingClassId): HirelingClassDef {
  const def = BY_ID.get(id);
  if (!def) throw new Error(`unknown hireling class: ${String(id)}`);
  return def;
}

export function findHirelingClass(id: string): HirelingClassDef | undefined {
  return BY_ID.get(id);
}

/** Names the roster draws from (seeded; one company never holds the same name twice). */
export const HIRELING_NAMES: readonly string[] = [
  'Aldric', 'Bertrand', 'Corvin', 'Dietmar', 'Edda', 'Falk', 'Gisela', 'Hartwin', 'Isolde', 'Jorund',
  'Konrad', 'Lioba', 'Meinhard', 'Notburga', 'Odo', 'Petronel', 'Quirin', 'Radegund', 'Sigrun', 'Tancred',
  'Ulrike', 'Volkmar', 'Walpurga', 'Xaver', 'Ysolt', 'Zdenka', 'Anselm', 'Brunhild', 'Cuno', 'Dagny',
  'Egon', 'Frideswide', 'Gerwin', 'Hedda', 'Ignaz', 'Jutta', 'Kaspar', 'Leudegar', 'Mechthild', 'Nikel',
];

/** Sanity of the table itself (asserted by the data test): every listed class has a def. */
export const HIRELING_CLASS_IDS: readonly HirelingClassId[] = HIRELING_CLASSES;
