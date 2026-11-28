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
  // a mark fires on the first pose step at or after it, so the frame on screen at `impact` has reached the key
  const fps = clip.fps ?? 12;
  const step = fps > 0 ? 1000 / fps : 0;
  const snap = (m: number | undefined) => (m === undefined || !step ? m : Math.min(1, (Math.ceil((m * clip.duration) / step - 1e-6) * step) / clip.duration));
  return {
    pose: (t) => sampleClip(clip, t),
    timing: { duration: clip.duration, loop: false, impact: snap(clip.marks?.impact), release: snap(clip.marks?.release) },
    ...extra,
  };
}

/** Hit-flash curve (bible §8: dithered, never a solid silhouette): 2 frames at 80 %, then a frame at 45 %. */
export const hitFlash = (t: number): number => (t < 80 ? 0.8 : t < 165 ? 0.45 : 0);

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
  const keyed = (duration: number, keys: [number, Pose, ((t: number) => number)?][]): Clip => ({
    duration,
    loop: false,
    fps: 12,
    keys: [{ at: 0, pose: stance }, ...keys.map(([at, d, e]) => ({ at, pose: addPoses(stance, d), ease: e ?? ease.inOut })), { at: 1, pose: stance, ease: ease.inOut }],
  });
  // hit: a 6 px knock back with the head snapped back, held for a beat, then recovering
  const hit = keyed(500, [
    [0.12, { root: [-6, 1], angles: { torso: -0.35, head: -0.55, armF: -0.35, armB: -0.5, thighF: 0.15, shinF: -0.25 } }, ease.out],
    [0.4, { root: [-5, 1], angles: { torso: -0.25, head: -0.35, armF: -0.25, armB: -0.35, thighF: 0.1, shinF: -0.2 } }],
  ]);
  // stagger: thrown back ~10 px, arms out; then doubled over on bent knees, reeling; then back on guard
  const stagger = keyed(900, [
    [0.1, { root: [-8, 2], angles: { torso: -0.45, head: -0.55, armF: -0.9, foreF: 0.3, armB: -1.1, foreB: 0.3, thighF: 0.2, shinF: -0.3 } }, ease.out],
    [0.35, { root: [-11, 7], angles: { torso: 0.6, head: 0.35, thighF: 0.65, shinF: -1.05, thighB: 0.4, shinB: -0.85, armF: 0.5, foreF: 0.9, armB: -0.7, foreB: 0.2 } }, ease.out],
    [0.65, { root: [-10, 6], angles: { torso: 0.5, head: 0.25, thighF: 0.6, shinF: -1.0, thighB: 0.35, shinB: -0.8, armF: 0.45, foreF: 0.8, armB: -0.55, foreB: 0.2 } }],
  ]);
  // dodge: lean and step away from the attacker, dropping 4 px on a bent front knee
  const dodge = keyed(600, [
    [0.3, { root: [-12, 4], angles: { torso: -0.4, head: -0.2, thighB: -0.45, shinB: 0.25, thighF: 0.3, shinF: -0.7, armF: -0.2, armB: -0.5 } }, ease.out],
    [0.7, { root: [-12, 4], angles: { torso: -0.35, head: -0.15, thighB: -0.45, shinB: 0.25, thighF: 0.3, shinF: -0.7, armF: -0.2, armB: -0.5 } }],
  ]);
  return {
    walk: loopClip(800, (t) => walkPose(t, 800)),
    advance: loopClip(500, (t) => addPoses(walkPose(t, 500), { angles: { torso: 0.12 } })),
    retreat: loopClip(700, (t) => addPoses(walkPose(700 - (t % 700), 700), { angles: { torso: -0.05 } })),
    hit: { pose: (t) => sampleClip(hit, t), timing: { duration: hit.duration, loop: false }, flash: hitFlash },
    stagger: { pose: (t) => sampleClip(stagger, t), timing: { duration: stagger.duration, loop: false }, flash: (t) => (t < 80 ? 0.8 : 0) },
    dodge: { pose: (t) => sampleClip(dodge, t), timing: { duration: dodge.duration, loop: false } },
    death: { pose: (t) => sampleClip(fall, t), timing: { duration: 900, loop: false } },
    dead: loopClip(1000, () => DEAD_POSE(stance)),
  };
}

/** Lying on the back, limbs loose (the whole rig rotates around the hips). */
export function DEAD_POSE(stance: Pose): Pose {
  return addPoses(stance, { root: [-8, 34], angles: { pelvis: -1.45, torso: -0.05, head: -0.3, neck: 0, thighF: 0.25, shinF: -0.2, thighB: 0.1, shinB: -0.05, armF: -2.6, foreF: 0.4, armB: -2.9, foreB: 0.3 } });
}
