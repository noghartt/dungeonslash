/**
 * Improvised attacks (ADR 0024, "the limb cliff"): what a hero does with the body when the main-hand weapon cannot
 * be used — the weapon arm mangled or gone, a two-hander short of an arm, an empty hand. Owner: sim-combat.
 *
 * Each is granted by what the body still has (`IMPROVISED_RULES[id].needs`, judged by the engine on `hero.body`):
 * a working arm punches, a ruined one clubs with the stump, two working legs kick and charge, the head always
 * butts, a mouth with no arm left bites. They are blunt (the bite tears), less sure than a weapon, scale with
 * Strength and modestly with level (engine: `IMPROVISED_LEVEL_STEP`), and some hurt the one who uses them
 * (`recoil`: the engine rolls it after a blow that connected). The fallback AI picks among them by `priority`
 * and cooldown, so a disarmed hero rotates through what he has.
 *
 * `anim` is the legacy family the battle scene knows; `bodyAnim` is what first-person view models animate.
 */
import type { ImprovisedSkillId, Rank } from '../ids';
import type { SkillDef, TargetSpec } from '../../sim/types';

const front = (ranks: Rank[] = [1]): TargetSpec => ({ side: 'enemy', ranks, scope: 'single' });

/** What the body must still have for an improvised attack to be granted. */
export type ImprovisedNeed =
  /** At least one arm with a grip (ok, or a gripping prosthetic). */
  | 'usableArm'
  /** At least one arm mangled, or severed without a gripping prosthetic: the stump. */
  | 'ruinedArm'
  /** Both legs working (one to stand on, one to kick with; a charge needs both). */
  | 'bothLegs'
  /** Nothing: a hero always has a head. */
  | 'head'
  /** No arm with a grip left. */
  | 'noUsableArm';

export interface ImprovisedRule {
  needs: ImprovisedNeed;
  /**
   * Self-injury after a blow that connected, rolled once: `bleed` opens a light bleed on the limb used (the
   * stump), `damage` hurts the part used (the head: never below 1 HP, no wounds, no deathblow).
   */
  recoil?: { chance: number; bleed?: boolean; damage?: [number, number] };
}

export const IMPROVISED_RULES: Record<ImprovisedSkillId, ImprovisedRule> = {
  punch: { needs: 'usableArm' },
  stump_bash: { needs: 'ruinedArm', recoil: { chance: 0.35, bleed: true } },
  kick: { needs: 'bothLegs' },
  headbutt: { needs: 'head', recoil: { chance: 0.25, damage: [1, 3] } },
  bite: { needs: 'noUsableArm' },
  shoulder_charge: { needs: 'bothLegs' },
};

export const IMPROVISED_SKILL_DEFS: readonly SkillDef[] = [
  {
    id: 'punch',
    name: 'Punch',
    description: 'The hand that still works, closed. Not a weapon, but it lands more often than the rest.',
    source: 'basic',
    target: front(),
    accuracy: 82,
    effects: [{ kind: 'damage', damageType: 'blunt', amount: { min: 0, max: 2, attr: { STR: 0.6 }, scale: 'none' } }],
    anim: 'slam',
    bodyAnim: 'punch',
    sfx: 'hit_flesh',
    priority: 2,
    log: ['You drive your fist into {target\'s} {part}.', 'Knuckles meet {target\'s} {part}.', 'You punch {target} in the {part}, hard.'],
  },
  {
    id: 'stump_bash',
    name: 'Stump Bash',
    description: 'Club with what is left of the arm. It hits harder than it should and may stun; a third of the time the stump opens again (a light bleed).',
    source: 'basic',
    target: front(),
    accuracy: 78,
    cost: { cooldown: 2 },
    effects: [
      { kind: 'damage', damageType: 'blunt', amount: { min: 1, max: 3, attr: { STR: 0.7 }, scale: 'none' } },
      { kind: 'status', status: 'stun', duration: 1, chance: 0.1 },
    ],
    anim: 'slam',
    bodyAnim: 'stump_bash',
    sfx: 'hit_flesh',
    priority: 4,
    log: ['You swing the ruin of your arm into {target\'s} {part}.', 'You club {target\'s} {part} with the stump, and both of you feel it.'],
  },
  {
    id: 'kick',
    name: 'Kick',
    description: 'A boot to the knees. Goes low, and often staggers (the target loses some of its turn).',
    source: 'basic',
    target: front(),
    accuracy: 78,
    calledShot: { parts: ['leg'], weight: 2 },
    effects: [
      { kind: 'damage', damageType: 'blunt', amount: { min: 0, max: 3, attr: { STR: 0.65 }, scale: 'none' } },
      { kind: 'gauge', amount: -150, chance: 0.4 },
    ],
    anim: 'slam',
    bodyAnim: 'kick',
    sfx: 'hit_flesh',
    priority: 3,
    log: ['You kick {target} in the {part}.', 'Your boot slams into {target\'s} {part}.', 'You stamp at {target\'s} {part}.'],
  },
  {
    id: 'headbutt',
    name: 'Headbutt',
    description: 'Your forehead against theirs (Strength and Vitality behind it). May stun; a quarter of the time it hurts you too.',
    source: 'basic',
    target: front(),
    accuracy: 74,
    calledShot: { parts: ['head'], weight: 3 },
    cost: { cooldown: 2 },
    effects: [
      { kind: 'damage', damageType: 'blunt', amount: { min: 0, max: 3, attr: { STR: 0.55, VIT: 0.15 }, scale: 'none' } },
      { kind: 'status', status: 'stun', duration: 1, chance: 0.2 },
    ],
    anim: 'slam',
    bodyAnim: 'headbutt',
    sfx: 'bone_crunch',
    priority: 5,
    log: ['You drive your forehead into {target\'s} {part}.', 'You headbutt {target}; something in the {part} gives.'],
  },
  {
    id: 'bite',
    name: 'Bite',
    description: 'No arm left to fight with: teeth. Tears, and may open a light bleed.',
    source: 'basic',
    target: front(),
    accuracy: 80,
    effects: [
      { kind: 'damage', damageType: 'pierce', amount: { min: 0, max: 2, attr: { STR: 0.5 }, scale: 'none' } },
      { kind: 'status', status: 'bleed', severity: 'light', duration: 3, chance: 0.35 },
    ],
    anim: 'bite',
    bodyAnim: 'bite',
    sfx: 'gore_squelch',
    priority: 3,
    log: ['You sink your teeth into {target\'s} {part}.', 'You bite {target\'s} {part} and do not let go.'],
  },
  {
    id: 'shoulder_charge',
    name: 'Shoulder Charge',
    description: 'Your whole weight, shoulder first (Strength and Vitality). Hard to land; when it does it knocks the target back a rank and off its stride.',
    source: 'basic',
    target: front(),
    accuracy: 72,
    cost: { cooldown: 3 },
    effects: [
      { kind: 'damage', damageType: 'blunt', amount: { min: 0, max: 3, attr: { STR: 0.6, VIT: 0.2 }, scale: 'none' } },
      { kind: 'move', ranks: 1, chance: 0.5 },
      { kind: 'gauge', amount: -250, chance: 0.5 },
    ],
    anim: 'slam',
    bodyAnim: 'shoulder_charge',
    sfx: 'hit_flesh',
    priority: 6,
    log: ['You throw your shoulder into {target\'s} {part}.', 'You charge {target} and hit the {part} with everything you have.'],
  },
];
