// Hero animation set per loadout: a stance per weapon class / off-hand class, every SkillAnim the hero can use,
// the stock reactions, Death's Door and limb-loss overrides, two-handed grips (IK), drinking (IK to the mouth),
// swing smears. All clips are pure functions of time (deterministic).

import { addPoses, drawSmearTrail, ease, osc, sampleClip, solve, solveTwoBoneIK, stepTime, type Clip, type Pose, type Skeleton } from '../../pixel/rig';
import { PAL } from '../../pixel/palette';
import { hitFlash, stockHumanoidClips, DEAD_POSE } from '../humanoid';
import type { RigActorState, RigClip } from '../rig-actor';
import type { ActorAnim } from '../types';
import type { OffClass, WeaponClass, WeaponVisual } from './weapons';

const BASE_WEAPON_LEN = 34;

export interface Loadout {
  weapon: WeaponVisual;
  off: OffClass;
}

const isHeavy = (c: WeaponClass) => c === 'greatblade' || c === 'greataxe' || c === 'greatblunt' || c === 'shovel' || c === 'scythe' || c === 'polearm';

/** The stance (rest pose of the fight) for a loadout. */
export function stanceFor(l: Loadout): Pose {
  const base: Record<string, number> = { torso: 0.1, head: -0.1, thighF: 0.38, shinF: -0.3, footF: -0.08, thighB: -0.3, shinB: 0.05, footB: 0.25, lantern: -0.1 };
  const w = l.weapon;
  // near arm + weapon
  if (w.hands === 2) Object.assign(base, { armF: 0.55, foreF: 0.9, weaponF: -0.35, torso: 0.14 });
  else if (w.cls === 'spear') Object.assign(base, { armF: 0.35, foreF: 1.2, weaponF: -1.05 });
  else if (w.cls === 'dagger') Object.assign(base, { armF: 0.5, foreF: 1.1, weaponF: -1.1, torso: 0.2, thighF: 0.5, shinF: -0.5 });
  else if (w.cls === 'unarmed') Object.assign(base, { armF: 0.4, foreF: 1.4, weaponF: 0 });
  else Object.assign(base, { armF: 0.25, foreF: 0.7, weaponF: -0.8 });
  // far arm + off hand
  if (w.hands === 2) Object.assign(base, { armB: 0.4, foreB: 0.9 });
  else
    switch (l.off) {
      case 'shield':
        Object.assign(base, { armB: 0.75, foreB: 0.85, weaponB: 0 });
        break;
      case 'firearm':
        // pistol held at the chest ahead of the coat, muzzle down-forward, clear of the cleaver hand
        Object.assign(base, { armB: 0.95, foreB: 0.45, weaponB: -1.5 });
        break;
      case 'catalyst':
        Object.assign(base, { armB: 0.35, foreB: 1.15, weaponB: -0.9 });
        break;
      case 'censer':
        // the censer held out at shoulder height, swinging on its chain ahead of the body, clear of the weapon
        Object.assign(base, { armB: 1.35, foreB: 0.1, weaponB: -1.2 });
        break;
      case 'torch':
        Object.assign(base, { armB: 0.9, foreB: 1.1, weaponB: 0.6 });
        break;
      case 'lantern':
        // held out at chest height ahead of the body, clear of the weapon arm
        Object.assign(base, { armB: 1.25, foreB: 0.25, weaponB: -1.4 });
        break;
      default:
        Object.assign(base, { armB: -0.2, foreB: 0.6 });
    }
  return { root: [0, 1], angles: base, stretch: { weaponF: w.len / BASE_WEAPON_LEN } };
}

/**
 * Pose deltas on top of the stance, keyed at moments of an attack. Key times and marks are snapped to the 12 fps
 * pose steps, so the frame on screen when `impact`/`release` fires IS the impact/release key pose.
 */
function attack(stance: Pose, duration: number, keys: [number, Pose, ((t: number) => number)?][], marks: Clip['marks']): Clip {
  const step = 1000 / 12;
  const snap = (u: number) => Math.min(1, (Math.round((u * duration) / step) * step) / duration);
  return {
    duration,
    loop: false,
    fps: 12,
    marks: marks && Object.fromEntries(Object.entries(marks).map(([k, v]) => [k, snap(v)])),
    keys: [{ at: 0, pose: stance }, ...keys.map(([at, d, e]) => ({ at: snap(at), pose: addPoses(stance, d), ease: e ?? ease.inOut })), { at: 1, pose: stance, ease: ease.inOut }],
  };
}

const DRAG_TUGS = 8;
const DRAG_TUG_MS = 400;

/** Length of the death fall (the stock humanoid fall). */
const DEATH_MS = 900;

/**
 * The main weapon leaving the hand as the hero dies: undefined while held, then 0..1 as it tumbles to the floor
 * (it lands in front of the body and stays there, also while the corpse is dragged away).
 */
export function weaponDrop(st: RigActorState): number | undefined {
  if (st.anim === 'dead') return 1;
  if (st.anim !== 'death') return undefined;
  const k = (st.t / DEATH_MS - 0.3) / 0.28;
  return k < 0 ? undefined : Math.min(1, k * k);
}

/** Keep the weapon tip (plus its head) above the floor line (y = 0 at the rig origin) by tipping the weapon up. */
function grounded(sk: Skeleton, pose: Pose): Pose {
  const w = solve(sk, pose, 0, 0).weaponF;
  if (!w) return pose;
  const lift = -3; // the head's half-width above the floor
  if (w.y1 <= lift) return pose;
  const c = (lift - w.y0) / (w.len || 1);
  if (c <= -1 || c >= 1) return pose;
  // the closest world angle whose tip lies on the line (dir(a) = [sin a, cos a]): same side (forward/back)
  const side = Math.sin(w.angle) >= 0 ? 1 : -1;
  const target = side * Math.acos(c);
  let da = target - w.angle;
  da = Math.atan2(Math.sin(da), Math.cos(da));
  return addPoses(pose, { angles: { weaponF: da } });
}

/** Clips for a loadout. `sk` is the hero skeleton (IK for two-handed grips and drinking). */
export function heroClips(l: Loadout, sk: Skeleton): Partial<Record<ActorAnim, RigClip>> {
  const stance = stanceFor(l);
  const heavy = isHeavy(l.weapon.cls);
  const two = l.weapon.hands === 2;
  const w = l.weapon;

  // ---- post-processing applied to every pose: two-handed grip, limb loss, Death's Door ----
  const finish = (p: Pose, st: RigActorState, anim: ActorAnim): Pose => {
    let pose = p;
    const parts = st.parts;
    const armFLimp = parts.armR === 'mangled';
    const armBLimp = parts.armL === 'mangled';
    if (armFLimp) pose = addPoses(pose, { angles: { armF: -(pose.angles?.armF ?? 0) + 0.15, foreF: -(pose.angles?.foreF ?? 0) + 0.25, weaponF: -(pose.angles?.weaponF ?? 0) - 1.3 } });
    if (parts.legR === 'mangled' || parts.legL === 'mangled') pose = addPoses(pose, { root: [0, 3], angles: { thighF: 0.15, shinF: -0.45, torso: 0.12 } });
    // one leg gone (no prosthesis): the other plants under the body, the hips sag
    if (anim !== 'death' && anim !== 'dead' && anim !== 'flee') {
      if (parts.legR === 'severed') pose = addPoses(pose, { root: [0, 1], angles: { thighB: -(pose.angles?.thighB ?? 0) + 0.08, shinB: -(pose.angles?.shinB ?? 0), torso: 0.06 } });
      else if (parts.legL === 'severed') pose = addPoses(pose, { root: [0, 1], angles: { thighF: -(pose.angles?.thighF ?? 0) + 0.1, shinF: -(pose.angles?.shinF ?? 0) - 0.05, torso: 0.06 } });
    }
    if (st.condition.deathsDoor && (anim === 'idle' || anim === 'walk')) {
      // hunched, swaying, the free hand pressed to the wound
      pose = addPoses(pose, { root: [0, 3 + (osc(stepTime(st.t, 6), 1900, 1) > 0.4 ? 1 : 0)], angles: { torso: 0.32 + osc(stepTime(st.t, 6), 1900, 0.05), head: 0.25, thighF: 0.15, shinF: -0.4, armF: -0.2, weaponF: -0.4 } });
      if (!two && !armBLimp && parts.armL !== 'severed') {
        const xf = solve(sk, pose, 0, 0);
        const t = xf.torso!;
        pose = solveTwoBoneIK(sk, pose, 'armB', 'foreB', [t.x0 + (t.x1 - t.x0) * 0.45 + 2, t.y0 + (t.y1 - t.y0) * 0.45], -1);
      }
    }
    // a long weapon never goes through the floor: its tip comes to rest on the flagstones instead
    if (anim !== 'dead' && parts.armR !== 'severed') pose = grounded(sk, pose);
    if (two && !armBLimp && parts.armL !== 'severed' && anim !== 'use_item' && anim !== 'death' && anim !== 'dead' && anim !== 'flee') {
      // the far hand on the grip, behind the near hand
      const xf = solve(sk, pose, 0, 0);
      const wb = xf.weaponF!;
      const ux = (wb.x1 - wb.x0) / (wb.len || 1);
      const uy = (wb.y1 - wb.y0) / (wb.len || 1);
      const g = w.grip2 ?? -6;
      pose = solveTwoBoneIK(sk, pose, 'armB', 'foreB', [wb.x0 + ux * g, wb.y0 + uy * g], -1);
    }
    return pose;
  };
  const clip = (c: Clip, extra: Partial<RigClip> = {}, anim: ActorAnim = 'idle'): RigClip => ({
    pose: (t, st) => finish(sampleClip(c, t), st, anim),
    timing: { duration: c.duration, loop: c.loop, impact: c.marks?.impact, release: c.marks?.release },
    ...extra,
  });
  const smear = (c: Clip, from: number, to: number): RigClip['overlay'] => (buf, t, origin, st) => {
    const p = t / c.duration;
    if (p < from || p > to) return;
    // no blade, no trail: unarmed, or the sword arm hangs mangled or is gone
    if (w.cls === 'unarmed' || st.parts.armR === 'severed' || st.parts.armR === 'mangled') return;
    const smooth = { ...c, fps: 0 };
    drawSmearTrail(buf, sk, (tt) => finish(sampleClip(smooth, tt), st, 'swing_heavy'), Math.floor(t / (1000 / 12)) * (1000 / 12), {
      bone: 'weaponF',
      from: w.len - 3,
      to: w.len + 1,
      spanMs: 75,
      colors: [PAL.steel[4]!, PAL.steel[6]!, PAL.bone[7]!],
      origin,
    });
  };

  // ---- idle ----
  const idle: RigClip = {
    pose: (tMs, st) => {
      const t = stepTime(tMs, 8);
      const period = st.condition.deathsDoor ? 2200 : 1600;
      const p = addPoses(stance, {
        root: [0, osc(t, period, 1) > 0.3 ? 1 : 0],
        angles: {
          torso: osc(t, period, 0.035),
          head: osc(t, period, -0.03, 0.4),
          armF: osc(t, period, 0.05, 0.3),
          foreF: osc(t, period, 0.06, 0.5),
          weaponF: osc(t, period, -0.06, 0.7),
          armB: osc(t, period, -0.04, 0.2),
          lantern: osc(t, 1100, 0.18, 0.1),
        },
      });
      return finish(p, st, 'idle');
    },
    timing: { duration: 1600, loop: true },
  };

  // ---- attacks ----
  const chop = attack(
    stance,
    heavy ? 1150 : 1000,
    [
      [0.28, { root: [-2, 0], angles: { torso: -0.22, head: 0.15, thighF: -0.08, shinF: 0.05, thighB: 0.05, shinB: 0.05, armF: 3.71, foreF: -1.6, weaponF: 0.5, armB: -0.35 } }, ease.out],
      // impact: the blade has come down in front, at chest height of the foe, the torso bent into it
      [0.42, { root: [7, 3], angles: { torso: 0.45, head: -0.1, thighF: 0.36, shinF: -0.5, thighB: -0.28, shinB: 0.18, footB: 0.15, armF: 1.0, foreF: -0.55, weaponF: -0.35, armB: -0.55 } }, ease.in],
      // follow-through toward the floor
      [0.6, { root: [8, 4], angles: { torso: 0.52, head: -0.1, thighF: 0.38, shinF: -0.52, thighB: -0.28, shinB: 0.18, armF: 0.35, foreF: -0.5, weaponF: -0.4, armB: -0.45 } }, ease.out],
    ],
    { impact: 0.42 },
  );
  const slash = attack(
    stance,
    800,
    [
      [0.3, { root: [-2, 0], angles: { torso: -0.18, armF: -0.9, foreF: 0.2, weaponF: 1.2, armB: 0.2 } }, ease.out],
      [0.45, { root: [5, 1], angles: { torso: 0.3, armF: 1.3, foreF: -0.3, weaponF: 0.4, armB: -0.4, thighF: 0.2, shinF: -0.25 } }, ease.in],
      [0.62, { root: [6, 1], angles: { torso: 0.36, armF: 1.7, foreF: -0.4, weaponF: -0.2, armB: -0.45, thighF: 0.2, shinF: -0.25 } }, ease.out],
    ],
    { impact: 0.45 },
  );
  // a sword's point comes up to the chest; a spear or polearm is already level and drives straight in
  const thrustTip = w.cls === 'spear' || w.cls === 'polearm' ? 0.2 : 0.75;
  const thrust = attack(
    stance,
    850,
    [
      [0.32, { root: [-4, 1], angles: { torso: -0.12, armF: -0.4, foreF: 0.3, weaponF: 0.4, thighF: -0.1, thighB: 0.15 } }, ease.out],
      [0.45, { root: [10, 2], angles: { torso: 0.3, armF: 1.0, foreF: -0.9, weaponF: thrustTip, thighF: 0.35, shinF: -0.4, thighB: -0.3, shinB: 0.2 } }, ease.in],
      [0.62, { root: [10, 2], angles: { torso: 0.3, armF: 0.95, foreF: -0.85, weaponF: thrustTip, thighF: 0.35, shinF: -0.4, thighB: -0.3, shinB: 0.2 } }],
    ],
    { impact: 0.45 },
  );
  const stab = attack(
    stance,
    560,
    [
      [0.3, { root: [-3, 1], angles: { torso: -0.05, armF: -0.6, foreF: 0.5, weaponF: 0.3 } }, ease.out],
      [0.42, { root: [8, 2], angles: { torso: 0.35, armF: 1.1, foreF: -1.0, weaponF: 1.0, thighF: 0.3, shinF: -0.4 } }, ease.in],
      [0.6, { root: [8, 2], angles: { torso: 0.35, armF: 1.0, foreF: -0.8, weaponF: 1.0, thighF: 0.3, shinF: -0.4 } }],
    ],
    { impact: 0.42 },
  );
  const slam = attack(
    stance,
    1200,
    l.off === 'shield' && !two
      ? [
          [0.3, { root: [-4, 1], angles: { torso: -0.15, armB: -0.4, foreB: 0.2 } }, ease.out],
          [0.45, { root: [12, 2], angles: { torso: 0.35, armB: 0.9, foreB: -0.3, thighF: 0.4, shinF: -0.5, thighB: -0.3 } }, ease.in],
          [0.62, { root: [12, 2], angles: { torso: 0.3, armB: 0.8, foreB: -0.2, thighF: 0.4, shinF: -0.5, thighB: -0.3 } }],
        ]
      : [
          [0.35, { root: [-3, -1], angles: { torso: -0.3, head: 0.2, armF: 3.65, foreF: -1.3, weaponF: 0.6, thighF: -0.1, shinF: 0.1 } }, ease.out],
          [0.5, { root: [8, 6], angles: { torso: 0.55, head: -0.2, armF: 1.0, foreF: -0.8, weaponF: -0.2, thighF: 0.55, shinF: -0.9, thighB: -0.3, shinB: 0.5 } }, ease.in],
          [0.7, { root: [8, 6], angles: { torso: 0.55, head: -0.2, armF: 0.9, foreF: -0.7, weaponF: -0.25, thighF: 0.55, shinF: -0.9, thighB: -0.3, shinB: 0.5 } }],
        ],
    { impact: l.off === 'shield' && !two ? 0.45 : 0.5 },
  );
  const shoot = attack(
    stance,
    950,
    [
      // (deltas on the firearm stance armB 0.95 / foreB 0.45 / weaponB -1.5): aim at arm's length, recoil kicks up
      [0.3, { angles: { torso: -0.05, armB: 0.55, foreB: -0.1, weaponB: -0.25, head: -0.05 } }, ease.out],
      [0.45, { angles: { torso: -0.05, armB: 0.55, foreB: -0.1, weaponB: -0.25 } }],
      [0.52, { root: [-2, 0], angles: { torso: -0.15, armB: 0.95, foreB: -0.05, weaponB: 0.1 } }, ease.out],
      [0.75, { angles: { torso: -0.05, armB: 0.6, foreB: -0.1, weaponB: -0.2 } }],
    ],
    { release: 0.45, impact: 0.47 },
  );
  const cast = attack(
    stance,
    1100,
    [
      // reading: the catalyst held open at the chest (never over the face), the head bowed over it
      [0.35, { root: [0, 1], angles: { torso: -0.12, head: 0.3, armB: 0.75, foreB: 0.55, weaponB: -0.5, armF: -0.3 } }, ease.out],
      // release: thrust out at shoulder height, the free hand flung back
      [0.55, { root: [4, 1], angles: { torso: 0.18, head: -0.2, armB: 1.55, foreB: -0.25, weaponB: -0.3, armF: -0.6, foreF: 0.4 } }, ease.in],
      [0.75, { root: [4, 1], angles: { torso: 0.15, head: -0.1, armB: 1.5, foreB: -0.2, weaponB: -0.3, armF: -0.4 } }],
    ],
    { release: 0.55 },
  );
  const throwIt = attack(
    stance,
    850,
    [
      [0.3, { root: [-3, 0], angles: { torso: -0.25, armF: 3.9, foreF: -1.2, weaponF: 0.3 } }, ease.out],
      [0.5, { root: [5, 1], angles: { torso: 0.3, armF: 1.5, foreF: -0.2, weaponF: -0.3, thighF: 0.25, shinF: -0.3 } }, ease.in],
      [0.7, { root: [5, 1], angles: { torso: 0.32, armF: 0.9, foreF: -0.2, weaponF: -0.4 } }],
    ],
    { release: 0.5 },
  );
  const guard = attack(
    stance,
    800,
    l.off === 'shield' && !two
      ? [
          [0.35, { root: [-2, 3], angles: { torso: 0.18, head: 0.1, thighF: 0.2, shinF: -0.4, thighB: -0.1, shinB: 0.3, armB: 0.5, foreB: 0.4 } }, ease.out],
          [0.8, { root: [-2, 3], angles: { torso: 0.18, head: 0.1, thighF: 0.2, shinF: -0.4, thighB: -0.1, shinB: 0.3, armB: 0.5, foreB: 0.4 } }],
        ]
      : [
          [0.35, { root: [-2, 3], angles: { torso: 0.1, thighF: 0.2, shinF: -0.4, thighB: -0.1, shinB: 0.3, armF: 0.9, foreF: 1.0, weaponF: 0.9 } }, ease.out],
          [0.8, { root: [-2, 3], angles: { torso: 0.1, thighF: 0.2, shinF: -0.4, thighB: -0.1, shinB: 0.3, armF: 0.9, foreF: 1.0, weaponF: 0.9 } }],
        ],
    {},
  );
  const buff = attack(
    stance,
    1000,
    [
      [0.35, { root: [0, -1], angles: { torso: -0.1, head: -0.2, armF: 1.0, foreF: 1.6, weaponF: 1.0, armB: 0.3 } }, ease.out],
      [0.7, { root: [0, -1], angles: { torso: -0.1, head: -0.2, armF: 1.0, foreF: 1.6, weaponF: 1.0, armB: 0.3 } }],
    ],
    { impact: 0.4 },
  );
  // drinking: the far hand brings a vial to the mouth (IK), head tips back
  const drinkBase = attack(
    stance,
    1300,
    [
      [0.3, { angles: { head: -0.1 } }, ease.out],
      [0.5, { root: [0, -1], angles: { head: -0.45, torso: -0.12 } }],
      [0.75, { root: [0, -1], angles: { head: -0.45, torso: -0.12 } }],
    ],
    { impact: 0.6 },
  );
  const drink: RigClip = {
    pose: (t, st) => {
      let p = sampleClip(drinkBase, t);
      const k = t < 300 ? t / 300 : t < 1000 ? 1 : Math.max(0, 1 - (t - 1000) / 300);
      if (k > 0 && st.parts.armL !== 'severed') {
        const xf = solve(sk, p, 0, 0);
        const h = xf.head!;
        const hand = xf.handB!;
        const tx = hand.x0 + (h.x0 + 7 - hand.x0) * k;
        const ty = hand.y0 + (h.y0 - 2 - hand.y0) * k;
        p = solveTwoBoneIK(sk, p, 'armB', 'foreB', [tx, ty], -1);
      }
      return finish(p, st, 'use_item');
    },
    timing: { duration: drinkBase.duration, loop: false, impact: drinkBase.marks!.impact },
  };
  // fleeing: a stumbling run backward, cleaver trailing, looking over the shoulder
  const flee: RigClip = {
    pose: (tMs, st) => {
      const t = stepTime(tMs, 12);
      const ph = (t / 420) * Math.PI * 2;
      return finish(
        addPoses(stance, {
          root: [-((tMs / 1200) * 26), Math.abs(Math.sin(ph)) > 0.7 ? -2 : 0],
          angles: { torso: -0.25, head: -0.5, thighF: Math.sin(ph) * 0.7, shinF: -Math.max(0, -Math.sin(ph - 0.6)) * 0.9, thighB: -Math.sin(ph) * 0.7, shinB: -Math.max(0, Math.sin(ph - 0.6)) * 0.9, armF: -0.8 + Math.sin(ph) * 0.3, armB: 0.6 - Math.sin(ph) * 0.3 },
        }),
        st,
        'flee',
      );
    },
    timing: { duration: 1200, loop: false },
  };

  const stock = stockHumanoidClips(stance);
  const wrap = (c: RigClip, anim: ActorAnim): RigClip => ({ ...c, pose: (t, st) => finish(c.pose(t, st), st, anim) });
  // dead, or dead and dragged away by the Gravedigger (variant 'dragged'): the body slides off to the left
  const dead: RigClip = {
    pose: (t, st) => {
      const p = DEAD_POSE(stance);
      if (st.playVariant !== 'dragged') return p;
      // hauled off by the outflung arms in tugs (a fast heave, then a pause), 8 x 28 px: off the stage's left edge
      const tug = Math.min(DRAG_TUGS, t / DRAG_TUG_MS);
      const n = Math.floor(tug);
      const f = Math.min(1, (tug - n) / 0.4);
      const slide = (n + (n < DRAG_TUGS ? ease.out(f) : 0)) * 28;
      const heave = n < DRAG_TUGS && f < 1 ? 1 : 0;
      return addPoses(p, { root: [-slide, -heave], angles: { armB: -0.5 - heave * 0.2, armF: -0.3 - heave * 0.2, head: heave * 0.15, shinF: heave * 0.2 } });
    },
    timing: { duration: DRAG_TUGS * DRAG_TUG_MS, loop: false },
  };

  const clips: Partial<Record<ActorAnim, RigClip>> = {
    idle,
    walk: wrap(stock.walk, 'walk'),
    advance: wrap(stock.advance, 'advance'),
    retreat: wrap(stock.retreat, 'retreat'),
    hit: { ...wrap(stock.hit, 'hit'), flash: hitFlash },
    stagger: wrap(stock.stagger, 'stagger'),
    dodge: wrap(stock.dodge, 'dodge'),
    death: wrap(stock.death, 'death'),
    // one-shot: the plain corpse holds still, the dragged one ends off to the left and stays gone ('done' = gone)
    dead,
    swing_heavy: clip(chop, { overlay: smear(chop, 0.32, 0.46) }, 'swing_heavy'),
    swing_light: clip(slash, { overlay: smear(slash, 0.36, 0.5) }, 'swing_light'),
    thrust: clip(thrust, {}, 'thrust'),
    stab: clip(stab, {}, 'stab'),
    slam: clip(slam, { overlay: smear(slam, 0.38, 0.52) }, 'slam'),
    throw: clip(throwIt, {}, 'throw'),
    guard: clip(guard, {}, 'guard'),
    buff: clip(buff, {}, 'buff'),
    use_item: drink,
    flee,
  };
  if (l.off === 'firearm' && !two) clips.shoot = clip(shoot, {}, 'shoot');
  if ((l.off === 'catalyst' || l.off === 'censer') && !two) clips.cast = clip(cast, {}, 'cast');
  else clips.cast = clip(buff, {}, 'cast');
  return clips;
}

