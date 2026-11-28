// Style-frame enemy: skeleton_soldier (Ossuary). Rusted kettle helm and pauldron, notched gladius, rotten red
// tabard, sinew still clinging to the joints, ghost-teal eye. Authored facing right, rendered flipped (facing
// the hero). Severable: armF / armB (shoulder), neck (decapitation), thighF / thighB.

import { PixelBuffer } from '../buffer';
import { MAT, tone, type Material } from '../materials';
import { INK, PAL } from '../palette';
import { parseSprite } from '../sprite';
import { addPoses, ease, osc, renderRig, sampleClip, solve, stepTime, subtree, type BoneXf, type Clip, type Part, type Pose, type RigContext, type RigDef, type StumpFn } from '../rig';
import { humanoidSkeleton, type HumanoidProportions } from './humanoid';
import { along, drawBlade, limb, pt } from './parts';
import { hash3 } from '../prng';

const B = PAL.bone;
const BL = PAL.blood;
const R = PAL.rust;
const ST = PAL.steel;
const T = PAL.teal;

const BONE: Material = { ramp: 'bone', base: 4, shadow: 2, light: 1, specular: true };

export const SKELETON_PROPORTIONS: HumanoidProportions = {
  hip: 32,
  torso: 18,
  neck: 5,
  head: 10,
  upperArm: 12,
  foreArm: 11,
  thigh: 16,
  shin: 15,
  shoulderDrop: 2,
  weaponAngle: Math.PI / 2 - 0.4,
  weaponLen: 21,
};

/** Rib/tabard coordinates were authored for a 60 px figure; K scales them to the 72 px standard. */
const K = 1.2;

export const SKELETON_SKELETON = humanoidSkeleton(SKELETON_PROPORTIONS, [
  { name: 'jaw', parent: 'head', offset: [1, -2], len: 5, angle: Math.PI / 2 },
]);

// Side-view skull facing right: big cranium at the back, socket and nasal cavity at the front, upper teeth.
// Pivot = top of the neck (bottom-back of the skull).
const SKULL = parseSprite(
  `
  ...wBBBb...
  ..wBBBBBbb.
  .wBBBBBBbbb
  wBBBBBBBbbm
  BBBBBBxxxbm
  BBBBBbxxebm
  bBBBbbbxxbm
  mbbbbbbbnbm
  .mbbbmtttt.
  ..mmm......
  `,
  { w: B[7]!, B: B[6]!, b: B[5]!, m: B[3]!, x: INK, e: T[7]!, n: B[1]!, t: B[6]! },
);
const SKULL_PIVOT: [number, number] = [4, 9];

const JAW = parseSprite(
  `
  mbttttm
  .mbbbm.
  ..mm...
  `,
  { m: B[3]!, b: B[5]!, t: B[6]! },
);

// Dented, rust-eaten skullcap with a mail aventail hanging over the nape. Pivot = neck joint (like the skull).
const HELM = parseSprite(
  `
  ....sSSSs..
  ..sSSSSSSs.
  .ssSSsssssr
  .rssssrrsrr
  mrrrsssrrr.
  mcm........
  cmc........
  mcm........
  .m.........
  `,
  { S: ST[5]!, s: ST[3]!, r: R[3]!, m: ST[2]!, c: ST[4]! },
);
const HELM_PIVOT: [number, number] = [4, 11];

const PELVIS = parseSprite(
  `
  .bBBBBBb.
  bBbbmbbBb
  .bbm.mbb.
  ..mm.mm..
  ..m...m..
  `,
  { B: B[5]!, b: B[4]!, m: B[2]! },
);

function spineAndRibs(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.torso!;
  const P = (x: number, y: number) => pt(b, x * K, y * K);
  // lumbar vertebrae below the ribcage, then the thoracic column behind the ribs
  for (let i = 0; i <= 15; i += 1.7) {
    const [x, y] = rd(P(-2, -i));
    g.plot(x, y, B[4]!);
    g.plot(x + 1, y, B[3]!);
    if (i < 4) g.plot(x, y - 1, B[2]!);
  }
  // six ribs at a 2 px pitch: bone stripe + dark gap (the outline pass inks the gaps)
  const top = Math.round(b.y0 - 14 * K);
  for (let i = 0; i < 6; i++) {
    const y0 = (top + i * 2 - b.y0) / K;
    const reach = 5.5 - Math.max(0, i - 2) * 0.9;
    const pts: [number, number][] = [P(-1.5, y0), P(1, y0 - 1 / K), P(reach - 1, y0 - 1 / K), P(reach, y0), P(reach, y0 + 1 / K)];
    for (let k = 0; k + 1 < pts.length; k++) {
      g.line(...rd(pts[k]!), ...rd(pts[k + 1]!), k < 1 ? B[3]! : k < 3 ? (i === 0 ? B[6]! : B[5]!) : B[4]!);
    }
  }
  // sternum and a strip of dried flesh still hanging off the ribs
  g.line(...rd(P(5, -14)), ...rd(P(5, -9)), B[4]!);
  g.plot(...rd(P(2, -10)), PAL.flesh[1]!);
  g.plot(...rd(P(2, -9)), BL[2]!);
  g.plot(...rd(P(3, -8)), BL[1]!);
}

function rd(p: readonly [number, number]): [number, number] {
  return [Math.round(p[0]), Math.round(p[1])];
}

function tabard(g: PixelBuffer, ctx: RigContext): void {
  const pel = ctx.xf.pelvis!;
  const thF = ctx.xf.thighF!;
  const sway = osc(stepTime(ctx.t, 8), 1400, 1, 0.4);
  const [kx, ky] = along(thF, 11, 2.5);
  const P = (x: number, y: number) => pt(pel, x * K, y * K);
  // rotten tabard: front flap follows the front thigh, back flap hangs; frayed hem
  const pts: [number, number][] = [
    P(-4, -1), P(4, -1), [kx + 1, ky - 1], [kx, ky + 2], [kx - 2, ky + 1], [kx - 4 + sway, ky + 5],
    [kx - 6 + sway, ky + 2], P(-5, 8),
  ];
  const top = pel.y0;
  g.fillPolygon(pts, (x, y) => {
    const v = y - top;
    const fold = (x - Math.round(pel.x0) + 40) % 4;
    if (v > 6 && hash3(x, 1, 5) % 3 === 0 && hash3(x, y, 6) % 2 === 0) return 0; // frayed threads
    if (v < 1) return BL[4]!;
    if (fold === 0) return BL[1]!;
    if (fold === 1 && v < 5) return BL[3]!;
    return BL[2]!;
  });
  // rope belt
  g.line(...rd(P(-4, 0)), ...rd(P(4, 0)), R[3]!);
  g.plot(...rd(P(2, 1)), R[2]!);
}

function pauldron(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.armF!;
  const [x, y] = [b.x0, b.y0];
  g.fillEllipse(Math.round(x) - 4, Math.round(y) - 3, 8, 6, (px, py) => tone(MAT.rustyIron, (px < x ? 0.6 : -0.2) + (py < y ? 0.5 : -0.4), px, py));
  g.plot(Math.round(x) - 2, Math.round(y) - 2, ST[5]!);
  g.plot(Math.round(x) + 2, Math.round(y), ST[2]!);
}

function gladius(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.weaponF!;
  const [hx0, hy0] = along(b, -1);
  const [hx1, hy1] = along(b, 2);
  g.line(Math.round(hx0), Math.round(hy0), Math.round(hx1), Math.round(hy1), R[2]!);
  const [gx, gy] = along(b, 3);
  const [ga, gb] = along(b, 3, 2);
  const [gc, gd] = along(b, 3, -2);
  g.line(Math.round(ga), Math.round(gb), Math.round(gc), Math.round(gd), R[4]!);
  void gx;
  void gy;
  drawBlade(g, b, {
    from: 4,
    to: b.len,
    width: (t) => (t > 0.85 ? (1.4 * (1 - t)) / 0.15 + 0.2 : 1.4),
    edgeSide: 1,
    rust: 0.35,
    seed: 11,
  });
}

function bonyLimb(shift: number, r0: number, r1: number): NonNullable<Part['draw']> {
  return (g, b, c) => {
    limb(g, b, r0, r1, BONE, c.light, shift, 0.5, b.len - 0.5);
    // knobbly joint at the far end
    const [x, y] = along(b, b.len);
    g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 2, 2, shift < 0 ? B[3]! : B[5]!);
  };
}

function claw(shift: number): NonNullable<Part['draw']> {
  return (g, b) => {
    const c = shift < 0 ? B[3]! : B[5]!;
    const [x0, y0] = along(b, 0);
    const [x1, y1] = along(b, 4, 1.5);
    const [x2, y2] = along(b, 4, -1);
    g.line(Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1), c);
    g.line(Math.round(x0), Math.round(y0), Math.round(x2), Math.round(y2), c);
  };
}

/** Splintered bone + clotted grave-blood: undead stumps ooze, they do not spurt. */
export const boneStump: StumpFn = (g, b) => {
  const x = Math.round(b.x0);
  const y = Math.round(b.y0);
  g.fillRect(x - 1, y - 1, 3, 2, BL[2]!);
  g.plot(x - 1, y - 1, BL[4]!);
  g.plot(x, y - 2, B[6]!);
  g.plot(x + 1, y - 3, B[5]!);
  g.plot(x, y + 1, BL[3]!);
  g.plot(x, y + 2, BL[1]!);
};

export const neckStump: StumpFn = (g, b, ctx) => {
  const x = Math.round(b.x0);
  const y = Math.round(b.y0);
  g.fillRect(x - 1, y - 1, 3, 2, BL[3]!);
  g.plot(x, y - 2, B[6]!);
  g.plot(x - 1, y - 2, B[4]!);
  // a thin pulse of dark ichor
  const pulse = Math.floor(stepTime(ctx.t, 10) / 100) % 4;
  for (let i = 0; i < pulse; i++) g.plot(x + (i > 1 ? 1 : 0), y - 3 - i, i % 2 ? BL[2]! : BL[4]!);
};

const parts: Part[] = [
  { id: 'armB', bone: 'armB', z: 4, draw: bonyLimb(-1, 1.2, 1.0) },
  { id: 'foreB', bone: 'foreB', z: 5, draw: bonyLimb(-1, 1.0, 0.8) },
  { id: 'handB', bone: 'handB', z: 6, draw: claw(-1) },
  { id: 'thighB', bone: 'thighB', z: 7, draw: bonyLimb(-1, 1.4, 1.1) },
  { id: 'shinB', bone: 'shinB', z: 8, draw: bonyLimb(-1, 1.1, 0.8) },
  { id: 'footB', bone: 'footB', z: 8, draw: (g, b, c) => limb(g, b, 1.0, 0.7, BONE, c.light, -1, -1, b.len) },
  { id: 'spine', bone: 'torso', z: 10, draw: (g, _b, c) => spineAndRibs(g, c) },
  { id: 'pelvis', bone: 'pelvis', z: 11, sprite: { buf: PELVIS, pivot: [4, 1] } },
  { id: 'thighF', bone: 'thighF', z: 12, draw: bonyLimb(0, 1.5, 1.2) },
  { id: 'shinF', bone: 'shinF', z: 13, draw: bonyLimb(0, 1.2, 0.9) },
  { id: 'footF', bone: 'footF', z: 13, draw: (g, b, c) => limb(g, b, 1.1, 0.7, BONE, c.light, 0, -1, b.len) },
  { id: 'tabard', bone: 'pelvis', z: 14, draw: (g, _b, c) => tabard(g, c) },
  { id: 'neck', bone: 'neck', z: 15, draw: (g, b, c) => limb(g, b, 1.1, 1.0, BONE, c.light, -1) },
  { id: 'skull', bone: 'head', z: 20, sprite: { buf: SKULL, pivot: SKULL_PIVOT } },
  { id: 'jaw', bone: 'jaw', z: 19, sprite: { buf: JAW, pivot: [0, 0] } },
  { id: 'helm', bone: 'head', z: 21, sprite: { buf: HELM, pivot: HELM_PIVOT } },
  { id: 'gladius', bone: 'weaponF', z: 28, draw: (g, _b, c) => gladius(g, c) },
  { id: 'armF', bone: 'armF', z: 30, draw: bonyLimb(0, 1.3, 1.1) },
  { id: 'foreF', bone: 'foreF', z: 31, draw: bonyLimb(0, 1.1, 0.9) },
  { id: 'handF', bone: 'handF', z: 32, draw: claw(0) },
  { id: 'pauldron', bone: 'armF', z: 33, draw: (g, _b, c) => pauldron(g, c) },
];

export const SKELETON_RIG: RigDef = {
  skeleton: SKELETON_SKELETON,
  parts,
  stumps: { '*': boneStump, neck: neckStump, head: neckStump },
  stumpZ: 29,
};

/** Hunched, knees bent, gladius raised forward, the empty hand clawing. */
export const SKELETON_STANCE: Pose = {
  root: [0, 3],
  angles: {
    pelvis: 0.1,
    torso: 0.38,
    neck: -0.3,
    head: -0.12,
    thighF: 0.5,
    shinF: -0.62,
    footF: 0.1,
    thighB: -0.2,
    shinB: 0.32,
    footB: -0.05,
    armF: 0.15,
    foreF: 1.15,
    weaponF: -0.2,
    armB: 0.2,
    foreB: 0.9,
    handB: 0.5,
  },
};

export function skeletonIdlePose(tMs: number): Pose {
  const t = stepTime(tMs, 8);
  // jaw chatters in bursts
  const chatter = Math.floor(t / 125) % 8 < 3 ? (Math.floor(t / 125) % 2 ? 0.35 : 0) : 0;
  return addPoses(SKELETON_STANCE, {
    root: [0, osc(t, 1400, 1) > 0.2 ? 1 : 0],
    angles: {
      torso: osc(t, 1400, 0.04),
      head: osc(t, 1400, 0.06, 1),
      jaw: chatter,
      armF: osc(t, 1400, 0.06, 0.4),
      foreF: osc(t, 1400, 0.05, 0.8),
      armB: osc(t, 1400, -0.08, 0.2),
      foreB: osc(t, 1400, 0.1, 0.6),
    },
  });
}

/** Knocked back by a blow: jerk, stagger, recover. */
export const SKELETON_HIT: Clip = {
  duration: 700,
  loop: false,
  fps: 12,
  keys: [
    { at: 0, pose: SKELETON_STANCE },
    {
      at: 0.12,
      ease: ease.out,
      pose: {
        root: [-4, 0],
        angles: {
          torso: -0.25, neck: -0.2, head: -0.5, jaw: 0.5, thighF: 0.2, shinF: -0.1, thighB: -0.45, shinB: 0.3,
          armF: -0.6, foreF: 0.4, weaponF: 0.2, armB: -0.9, foreB: 0.2,
        },
      },
    },
    {
      at: 0.4,
      ease: ease.out,
      pose: {
        root: [-5, 1],
        angles: {
          torso: 0.05, neck: -0.1, head: -0.1, jaw: 0.2, thighF: 0.3, shinF: -0.25, thighB: -0.4, shinB: 0.25,
          armF: -0.2, foreF: 0.7, weaponF: -0.2, armB: -0.5, foreB: 0.4,
        },
      },
    },
    { at: 1, ease: ease.inOut, pose: SKELETON_STANCE },
  ],
};

export const SKELETON_SIZE = { w: 96, h: 96, origin: [48, 92] as const };

/** Palette colours that glow (left unlit by the light map): the ghost-light eye. */
export const SKELETON_EMISSIVE = [T[7]!];

export type SkeletonState = 'idle' | 'hit' | 'dismembered' | 'decapitated';

export function skeletonPose(state: SkeletonState, tMs: number): { pose: Pose; flash: number } {
  if (state === 'hit') {
    // t = 0 shows the recoil right after the flash
    const local = (tMs + 150) % 1400;
    const pose = sampleClip(SKELETON_HIT, local);
    const flash = local < 70 ? 1 : local < 140 ? 0.5 : 0;
    return { pose, flash };
  }
  if (state === 'decapitated') {
    // headless stagger: arms flung, knees buckling
    const t = stepTime(tMs, 8);
    return {
      pose: addPoses(SKELETON_STANCE, {
        root: [osc(t, 900, 1), 2],
        angles: {
          torso: -0.15 + osc(t, 900, 0.08), armF: -0.4 + osc(t, 700, 0.2), foreF: 0.3, armB: -0.8 + osc(t, 800, 0.2, 1),
          thighF: 0.15, shinF: -0.4, thighB: -0.1, shinB: 0.3,
        },
      }),
      flash: 0,
    };
  }
  return { pose: skeletonIdlePose(tMs), flash: 0 };
}

export function severedFor(state: SkeletonState): Set<string> {
  if (state === 'dismembered') return new Set(['armF']);
  if (state === 'decapitated') return new Set(['neck']);
  return new Set();
}

/** Render the skeleton soldier facing LEFT (toward the hero). */
export function renderSkeleton(state: SkeletonState, tMs: number): PixelBuffer {
  const { pose, flash } = skeletonPose(state, tMs);
  return renderRig(SKELETON_RIG, pose, {
    w: SKELETON_SIZE.w,
    h: SKELETON_SIZE.h,
    origin: SKELETON_SIZE.origin,
    t: tMs,
    severed: severedFor(state),
    flash,
    flipX: true,
  });
}

/** A severed part (bone subtree) rendered on its own, its joint at the centre of a 96x96 buffer (gibs, debris). */
export function renderSkeletonGib(bone: 'armF' | 'armB' | 'neck', pose: Pose = SKELETON_STANCE): { buf: PixelBuffer; pivot: [number, number] } {
  const only = subtree(SKELETON_SKELETON, bone);
  const xf = solve(SKELETON_SKELETON, pose, 0, 0);
  const j = xf[bone]!;
  const origin: [number, number] = [48 - j.x0, 48 - j.y0];
  const buf = renderRig(SKELETON_RIG, pose, { w: 96, h: 96, origin, only });
  return { buf, pivot: [48, 48] };
}

export function skeletonEye(xf: Record<string, BoneXf>): [number, number] {
  const head = xf.head!;
  return pt(head, 2, -3);
}

/** Screen position of a bone joint of a skeleton rendered with renderSkeleton and blitted with its origin at (x, y). */
export function skeletonJoint(state: SkeletonState, tMs: number, bone: string, x: number, y: number): [number, number] {
  const { pose } = skeletonPose(state, tMs);
  const xf = solve(SKELETON_SKELETON, pose, 0, 0);
  const b = xf[bone]!;
  // flipped: buffer x -> w - 1 - x, so a rig offset bx lands at x - 1 - bx (origin.x = w / 2)
  return [x - 1 - b.x0, y + b.y0];
}
