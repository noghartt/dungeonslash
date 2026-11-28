// Reference actors built from the style frame: the Hunter (first hero actor, replaced by the full paper doll in
// src/render/sprites/hero) and the skeleton_soldier stand-in that the registry returns for every creature without
// registered art (`placeholder: true`), so the battle scene works before the monster artists land.

import { addPoses, ease, sampleClip, type Clip } from '../pixel/rig';
import { HERO_ATTACK, HERO_EMISSIVE, HERO_RIG, HERO_SIZE, HERO_STANCE, heroIdlePose } from '../pixel/styleframe/hero';
import {
  SKELETON_EMISSIVE,
  SKELETON_HIT,
  SKELETON_RIG,
  SKELETON_SIZE,
  SKELETON_STANCE,
  skeletonIdlePose,
} from '../pixel/styleframe/skeleton-soldier';
import { LIGHT } from '../pixel/light';
import type { CreatureId } from '../../data/ids';
import { HUMANOID_ATTACH, HUMANOID_PART_BONES, hitFlash, keyClip, loopClip, stockHumanoidClips } from './humanoid';
import { RigActor, type RigActorDef } from './rig-actor';
import type { ActorOptions, ActorSprite } from './types';

const HERO_CHOP_FAST: Clip = { ...HERO_ATTACK, duration: 700 };

export const REFERENCE_HERO_DEF: RigActorDef = {
  id: 'hero',
  rig: HERO_RIG,
  size: { w: HERO_SIZE.w, h: HERO_SIZE.h, origin: HERO_SIZE.origin },
  height: 90,
  ranks: 1,
  facing: 'right',
  clips: {
    ...stockHumanoidClips(HERO_STANCE),
    idle: loopClip(1600, heroIdlePose),
    swing_heavy: keyClip(HERO_ATTACK),
    swing_light: keyClip(HERO_CHOP_FAST),
  },
  partBones: HUMANOID_PART_BONES,
  attach: { ...HUMANOID_ATTACH, weaponTip: { bone: 'weaponF' }, muzzle: { bone: 'weaponB' }, offhand: { bone: 'lantern', along: 5 } },
  emissive: HERO_EMISSIVE,
  blood: 'fresh',
  lights: (at) => {
    const p = at('offhand');
    return p ? [{ x: p[0], y: p[1], radius: 110, color: LIGHT.lantern, flicker: 0.08, seed: 3, intensity: 0.9 }] : [];
  },
};

const SKELETON_SLASH: Clip = {
  duration: 800,
  loop: false,
  fps: 12,
  marks: { impact: 0.45 },
  keys: [
    { at: 0, pose: SKELETON_STANCE },
    { at: 0.3, ease: ease.out, pose: addPoses(SKELETON_STANCE, { root: [-2, 0], angles: { torso: -0.15, armF: 2.6, foreF: 0.6, weaponF: 0.4 } }) },
    { at: 0.45, ease: ease.in, pose: addPoses(SKELETON_STANCE, { root: [6, 1], angles: { torso: 0.25, armF: 1.2, foreF: 0.1, weaponF: -0.6 } }) },
    { at: 0.65, ease: ease.out, pose: addPoses(SKELETON_STANCE, { root: [6, 1], angles: { torso: 0.3, armF: 0.4, foreF: 0.2, weaponF: -0.8 } }) },
    { at: 1, ease: ease.inOut, pose: SKELETON_STANCE },
  ],
};

export const PLACEHOLDER_SKELETON_DEF: RigActorDef = {
  id: 'skeleton_soldier',
  rig: SKELETON_RIG,
  size: { w: SKELETON_SIZE.w, h: SKELETON_SIZE.h, origin: SKELETON_SIZE.origin },
  height: 88,
  ranks: 1,
  facing: 'left',
  clips: {
    ...stockHumanoidClips(SKELETON_STANCE),
    idle: loopClip(1400, skeletonIdlePose),
    hit: { pose: (t) => sampleClip(SKELETON_HIT, t), timing: { duration: SKELETON_HIT.duration, loop: false }, flash: hitFlash },
    swing_light: keyClip(SKELETON_SLASH),
  },
  partBones: HUMANOID_PART_BONES,
  attach: { ...HUMANOID_ATTACH, weaponTip: { bone: 'weaponF' }, eyeR: { bone: 'head', along: 5, side: 6 } },
  emissive: SKELETON_EMISSIVE,
  blood: 'undead',
};

export function referenceHeroActor(opts?: ActorOptions): ActorSprite {
  return new RigActor(REFERENCE_HERO_DEF, opts);
}

/** Stand-in for creatures without registered art: the style-frame skeleton, flagged `placeholder`. */
export function placeholderActor(id: CreatureId, opts?: ActorOptions): ActorSprite {
  return new RigActor({ ...PLACEHOLDER_SKELETON_DEF, id, placeholder: true }, opts);
}
