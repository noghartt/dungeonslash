/**
 * The limb cliff (ADR 0024): what a body without a usable weapon still does. Pure reads of the hero's body and
 * loadout; the rolls (recoil) happen in actions.ts. Rules: docs/systems/combat.md §4 "Fighting with what is left".
 *
 *  - **Disarmed**: the main-hand weapon cannot be used (no weapon in the main hand, its arm ruined, a two-hander
 *    short of an arm) and no off-hand grip saves it. Only then are the improvised attacks granted, each by what the
 *    body still has (`IMPROVISED_RULES`).
 *  - **Off-hand grip**: a ONE-handed main-hand weapon whose arm is ruined is taken up by the other hand when that
 *    hand is usable and holds nothing; its skills keep working at `OFF_HAND_GRIP`. A two-hander with one arm
 *    left that has a full grip (not a hook; nothing else in the hands) is swung one-armed at `ONE_ARM_GRIP`.
 */
import { IMPROVISED_SKILLS } from '../../data/ids';
import type { BodyPartId, CreaturePartId, ImprovisedSkillId, SkillId } from '../../data/ids';
import { IMPROVISED_RULES } from '../../data/skills';
import type { ImprovisedNeed } from '../../data/skills';
import type { BodyAnim, Combatant, Hero } from '../types';
import { heroArmGrip, heroHands, heroLegWalks, heroLegs, itemBase, itemBroken } from './peers';
import { OFF_HAND_GRIP, ONE_ARM_GRIP } from './tuning';

export const isImprovised = (id: string): id is ImprovisedSkillId => (IMPROVISED_SKILLS as readonly string[]).includes(id);

/**
 * How the main-hand weapon can be wielded right now: `main` as made; `off` a one-hander taken up by the free other
 * hand (the weapon arm ruined); `oneArm` a two-hander swung with the one arm left (nothing else in the hands);
 * `none` not at all (no weapon, no usable arm for it, or the other hand is full).
 */
export function mainGrip(hero: Hero): 'main' | 'off' | 'oneArm' | 'none' {
  const eq = hero.inventory.equipment;
  // post-MVP durability (ADR 0031): a broken weapon is no weapon (the hand holding it is still full).
  const w = eq.mainHand && !itemBroken(eq.mainHand) ? itemBase(eq.mainHand).weapon : undefined;
  if (!w) return 'none';
  const hands = heroHands(hero);
  if (w.hands === 2) {
    if (hands.twoHanded) return 'main';
    // One-armed, a two-hander needs an arm with a full grip (a hook holds a one-hander, never this).
    return !eq.offHand && oneArmFor(hero) ? 'oneArm' : 'none';
  }
  if (hands.mainHand) return 'main';
  // The weapon arm is ruined: a one-hander goes to the other hand, if that hand is free and works.
  return hands.offHand && !eq.offHand ? 'off' : 'none';
}

/** The arm that swings a two-hander alone: one with a full grip, the main arm first. */
export function oneArmFor(hero: Hero): 'armR' | 'armL' | undefined {
  if (heroArmGrip(hero, 'armR') === 'any') return 'armR';
  return heroArmGrip(hero, 'armL') === 'any' ? 'armL' : undefined;
}

/** The accuracy and damage a grip costs (`OFF_HAND_GRIP`, `ONE_ARM_GRIP`); undefined for the weapon's own grip. */
export function gripPenalty(grip: 'off' | 'oneArm' | undefined): { accuracy: number; damageMult: number } | undefined {
  return grip === 'off' ? OFF_HAND_GRIP : grip === 'oneArm' ? ONE_ARM_GRIP : undefined;
}

/** No usable main-hand weapon: the improvised attacks are granted. */
export const isDisarmed = (hero: Hero): boolean => mainGrip(hero) === 'none';

function needMet(hero: Hero, need: ImprovisedNeed): boolean {
  const hands = heroHands(hero);
  switch (need) {
    case 'usableArm':
      return hands.mainHand || hands.offHand;
    case 'ruinedArm':
      return !hands.mainHand || !hands.offHand;
    case 'bothLegs':
      return heroLegs(hero) >= 2;
    case 'noUsableArm':
      return !hands.mainHand && !hands.offHand;
    case 'head':
      return true;
    default:
      return false;
  }
}

/** The improvised attacks this body has now (none while a weapon can be used). */
export function improvisedSkills(hero: Hero): ImprovisedSkillId[] {
  if (!isDisarmed(hero)) return [];
  return IMPROVISED_SKILLS.filter((id) => needMet(hero, IMPROVISED_RULES[id].needs));
}

/** The body part a hero's improvised attack (or bare-handed strike) is done with, for `skillUsed.limb`. */
export function heroLimb(hero: Hero, anim: BodyAnim): BodyPartId {
  const hands = heroHands(hero);
  switch (anim) {
    case 'punch':
      return hands.mainHand ? 'armR' : 'armL';
    case 'stump_bash':
      return !hands.mainHand ? 'armR' : 'armL';
    case 'kick':
      return heroLegWalks(hero, 'legR') ? 'legR' : 'legL';
    case 'off_hand':
      return 'armL';
    case 'shoulder_charge':
      return 'torso';
    default:
      return 'head';
  }
}

/** What `unarmed_strike` looks like on this body: a punch while an arm works, else a kick, else the head. */
export function unarmedAnim(hero: Hero): BodyAnim {
  const hands = heroHands(hero);
  if (hands.mainHand || hands.offHand) return 'punch';
  return heroLegs(hero) >= 1 ? 'kick' : 'headbutt';
}

/**
 * The body animation and limb of a hero's skill use, when it has one. A weapon held in the left hand because the
 * right arm is ruined (`off`, or a two-hander one-armed in the left) is `off_hand`.
 */
export function heroBodyAnim(hero: Hero, skillId: SkillId, bodyAnim: BodyAnim | undefined, grip: 'off' | 'oneArm' | undefined): { bodyAnim: BodyAnim; limb: BodyPartId } | undefined {
  const leftHand = grip === 'off' || (grip === 'oneArm' && oneArmFor(hero) === 'armL');
  const anim: BodyAnim | undefined = leftHand ? 'off_hand' : grip ? undefined : skillId === 'unarmed_strike' ? unarmedAnim(hero) : bodyAnim;
  return anim ? { bodyAnim: anim, limb: heroLimb(hero, anim) } : undefined;
}

/** The part a creature's improvised attack is done with: a working leg for a kick, else the head. */
export function creatureLimb(c: Combatant, anim: BodyAnim): CreaturePartId | undefined {
  if (anim === 'kick') return c.parts.find((p) => p.role === 'leg' && p.condition === 'ok')?.id;
  return c.parts.find((p) => p.role === 'head' && p.condition === 'ok')?.id;
}
