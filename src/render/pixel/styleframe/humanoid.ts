// The reference humanoid skeleton (hero and humanoid enemies). art-actors builds every humanoid on this layout
// (scale the offsets/lengths for taller or hunched bodies). Origin = between the feet on the ground; facing right.
//
//   total       84 px to the crown, ~90 px with a hat or helm (ART_DIRECTION.md "Scale")
//   head        14 px (crown at y = -84), eyes ~4 px below the brow line
//   neck/torso  shoulders at y = -63, hips at y = -42
//   legs        thigh 20 + shin 20, ankle at y = -2
//   arms        upper 15 + fore 14 + hand 5 (hands reach mid-thigh)
//
// Bone names: pelvis, torso, neck, head, armB/foreB/handB (far arm), armF/foreF/handF (near arm),
// thighB/shinB/footB, thighF/shinF/footF, weaponF (in the near hand), weaponB (in the far hand).
// "B" (back/far) limbs are drawn behind the body and one ramp step darker; "F" limbs in front.

import { skeleton, type BoneDef, type Skeleton } from '../rig';

const UP = Math.PI;
const FWD = Math.PI / 2;

export interface HumanoidProportions {
  hip: number;
  torso: number;
  neck: number;
  head: number;
  upperArm: number;
  foreArm: number;
  thigh: number;
  shin: number;
  shoulderDrop: number;
  /** grip angle of the near weapon at rest (0 down, PI/2 forward, PI up) */
  weaponAngle: number;
  weaponLen: number;
}

export const HERO_PROPORTIONS: HumanoidProportions = {
  hip: 42,
  torso: 22,
  neck: 4,
  head: 14,
  upperArm: 15,
  foreArm: 14,
  thigh: 20,
  shin: 20,
  shoulderDrop: 3,
  weaponAngle: FWD - 0.5,
  weaponLen: 34,
};

export function humanoidBones(p: HumanoidProportions = HERO_PROPORTIONS): BoneDef[] {
  const shoulderY = -(p.torso - p.shoulderDrop);
  const foot = Math.round(p.thigh * 0.33);
  const hand = Math.round(p.foreArm * 0.35);
  return [
    { name: 'pelvis', offset: [0, -p.hip], len: 3, angle: UP },
    { name: 'thighB', parent: 'pelvis', offset: [-1, 0], len: p.thigh, angle: 0 },
    { name: 'shinB', parent: 'thighB', offset: [0, p.thigh], len: p.shin, angle: 0 },
    { name: 'footB', parent: 'shinB', offset: [0, p.shin], len: foot, angle: FWD },
    { name: 'thighF', parent: 'pelvis', offset: [1, 0], len: p.thigh, angle: 0 },
    { name: 'shinF', parent: 'thighF', offset: [0, p.thigh], len: p.shin, angle: 0 },
    { name: 'footF', parent: 'shinF', offset: [0, p.shin], len: foot, angle: FWD },
    { name: 'torso', parent: 'pelvis', offset: [0, -2], len: p.torso, angle: UP },
    { name: 'neck', parent: 'torso', offset: [0, -p.torso], len: p.neck, angle: UP },
    { name: 'head', parent: 'neck', offset: [0, -p.neck], len: p.head, angle: UP },
    { name: 'armB', parent: 'torso', offset: [-1, shoulderY], len: p.upperArm, angle: 0 },
    { name: 'foreB', parent: 'armB', offset: [0, p.upperArm], len: p.foreArm, angle: 0 },
    { name: 'handB', parent: 'foreB', offset: [0, p.foreArm], len: hand, angle: 0 },
    { name: 'weaponB', parent: 'handB', offset: [0, 1], len: 10, angle: FWD },
    { name: 'armF', parent: 'torso', offset: [1, shoulderY], len: p.upperArm, angle: 0 },
    { name: 'foreF', parent: 'armF', offset: [0, p.upperArm], len: p.foreArm, angle: 0 },
    { name: 'handF', parent: 'foreF', offset: [0, p.foreArm], len: hand, angle: 0 },
    { name: 'weaponF', parent: 'handF', offset: [0, 1], len: p.weaponLen, angle: p.weaponAngle },
  ];
}

export function humanoidSkeleton(p: HumanoidProportions = HERO_PROPORTIONS, extra: BoneDef[] = []): Skeleton {
  return skeleton([...humanoidBones(p), ...extra]);
}
