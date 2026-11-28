// Reusable humanoid base for every two-legged fighter (hero, skeletons, cultists, knights...): the standard 90 px
// skeleton, part-drawing helpers, the sim-part -> bone map, standard attach points and stock clips built from a
// stance pose. Creature artists build their RigActorDef from these and override what makes their creature itself.

import { addPoses, ease, osc, stepTime, sampleClip, type Clip, type Pose } from '../../pixel/rig';
import type { CreaturePartId } from '../../../data/ids';
import type { AttachPoint } from '../types';
import type { BoneAnchor, RigClip } from '../rig-actor';

export { HERO_PROPORTIONS, humanoidBones, humanoidSkeleton, type HumanoidProportions } from '../../pixel/styleframe/humanoid';
export { along, bonePolygon, drawBlade, limb, pt, type BladeOptions } from '../../pixel/styleframe/parts';

/**
 * Sim humanoid parts -> rig bones. Rigs are authored facing right, so the NEAR limbs ("F") are the right ones and
 * the far limbs ("B") the left ones (this stays true when an enemy is drawn flipped). Severing a part hides the
 * bone's whole subtree: `head` keeps the neck as a nub (decapitation), arms go at the shoulder, legs at the hip.
 */
export const HUMANOID_PART_BONES: Readonly<Partial<Record<CreaturePartId, string>>> = {
  head: 'head',
  armR: 'armF',
  armL: 'armB',
  legR: 'thighF',
  legL: 'thighB',
};

/** Standard attach points of the humanoid skeleton (add `weaponTip` with the weapon's length per creature). */
export const HUMANOID_ATTACH: Readonly<Partial<Record<AttachPoint, BoneAnchor>>> = {
  head: { bone: 'head', along: 6 },
  overhead: { bone: 'head', along: 22 },
  mouth: { bone: 'head', along: 4, side: 4 },
  eyeR: { bone: 'head', along: 7, side: 4 },
  eyeL: { bone: 'head', along: 7, side: 2 },
  chest: { bone: 'torso', along: 14 },
  torso: { bone: 'torso', along: 10 },
  weapon: { bone: 'handF', along: 2 },
  offhand: { bone: 'handB', along: 2 },
  muzzle: { bone: 'weaponB' },
  weaponTip: { bone: 'weaponF' },
  armR: { bone: 'armF', along: 6 },
  armL: { bone: 'armB', along: 6 },
  legR: { bone: 'thighF', along: 10 },
  legL: { bone: 'thighB', along: 10 },
};

/** A looping clip from a pose function. */
export function loopClip(duration: number, pose: (tMs: number) => Pose): RigClip {
  return { pose: (t) => pose(t), timing: { duration, loop: true } };
}

/** A one-shot clip from a toolkit keyframe Clip (marks.impact / marks.release become the timing moments). */
export function keyClip(clip: Clip, extra: Partial<RigClip> = {}): RigClip {
  return {
    pose: (t) => sampleClip(clip, t),
    timing: { duration: clip.duration, loop: false, impact: clip.marks?.impact, release: clip.marks?.release },
    ...extra,
  };
}

/** Hit-flash curve: 2 frames of white, then a frame at half. */
export const hitFlash = (t: number): number => (t < 80 ? 1 : t < 160 ? 0.5 : 0);

/**
 * Stock clips for a humanoid from its stance: walk cycle, advance, retreat, hit, stagger, dodge, death and dead.
 * Creatures override any of them; attacks are always their own.
 */
export function stockHumanoidClips(stance: Pose): Record<'walk' | 'advance' | 'retreat' | 'hit' | 'stagger' | 'dodge' | 'death' | 'dead', RigClip> {
  const walkPose = (t: number, rate: number): Pose => {
    const s = stepTime(t, 10);
    const ph = (s / rate) * Math.PI * 2;
    return addPoses(stance, {
      root: [0, Math.abs(Math.sin(ph)) > 0.7 ? -1 : 0],
      angles: {
        thighF: Math.sin(ph) * 0.45,
        shinF: -Math.max(0, -Math.sin(ph - 0.6)) * 0.6,
        thighB: -Math.sin(ph) * 0.45,
        shinB: -Math.max(0, Math.sin(ph - 0.6)) * 0.6,
        armB: Math.sin(ph) * 0.25,
        torso: 0.05 + Math.abs(Math.cos(ph)) * 0.03,
      },
    });
  };
  const fall: Clip = {
    duration: 900,
    loop: false,
    fps: 12,
    keys: [
      { at: 0, pose: stance },
      { at: 0.25, ease: ease.out, pose: addPoses(stance, { root: [-3, 4], angles: { torso: -0.3, head: -0.4, thighF: 0.4, shinF: -1.2, thighB: 0.3, shinB: -1.3, armF: -0.6, armB: -0.8 } }) },
      { at: 0.6, ease: ease.in, pose: addPoses(stance, { root: [-6, 22], angles: { pelvis: -0.9, torso: -0.4, head: -0.3, thighF: 1.4, shinF: -1.6, thighB: 1.2, shinB: -1.5, armF: -1.2, armB: -1.4 } }) },
      { at: 1, ease: ease.out, pose: DEAD_POSE(stance) },
    ],
  };
  return {
    walk: loopClip(800, (t) => walkPose(t, 800)),
    advance: loopClip(500, (t) => addPoses(walkPose(t, 500), { angles: { torso: 0.12 } })),
    retreat: loopClip(700, (t) => addPoses(walkPose(700 - (t % 700), 700), { angles: { torso: -0.05 } })),
    hit: {
      pose: (t) => addPoses(stance, { root: [t < 200 ? -4 : -4 + ((t - 200) / 300) * 4, 0], angles: { torso: t < 250 ? -0.25 : -0.1, head: -0.3, armF: -0.3, armB: -0.4 } }),
      timing: { duration: 500, loop: false },
      flash: hitFlash,
    },
    stagger: {
      pose: (t) => addPoses(stance, { root: [-6 + osc(stepTime(t, 10), 300, 2), 2], angles: { torso: -0.35 + osc(stepTime(t, 10), 300, 0.12), head: -0.4, armF: -0.7, armB: -0.9, thighF: 0.2, shinF: -0.4 } }),
      timing: { duration: 900, loop: false },
      flash: (t) => (t < 80 ? 1 : 0),
    },
    dodge: {
      pose: (t) => {
        const k = t < 180 ? t / 180 : t < 420 ? 1 : 1 - (t - 420) / 180;
        return addPoses(stance, { root: [-10 * k, 2 * k], angles: { torso: -0.35 * k, thighB: -0.3 * k, shinF: -0.3 * k } });
      },
      timing: { duration: 600, loop: false },
    },
    death: { pose: (t) => sampleClip(fall, t), timing: { duration: 900, loop: false } },
    dead: loopClip(1000, () => DEAD_POSE(stance)),
  };
}

/** Lying on the back, limbs loose (the whole rig rotates around the hips). */
export function DEAD_POSE(stance: Pose): Pose {
  return addPoses(stance, { root: [-8, 34], angles: { pelvis: -1.45, torso: -0.05, head: -0.3, neck: 0, thighF: 0.25, shinF: -0.2, thighB: 0.1, shinB: -0.05, armF: -2.6, foreF: 0.4, armB: -2.9, foreB: 0.3 } });
}
