// Style-frame enemy: skeleton_soldier (Ossuary), ~88 px with the helm. Rusted kettle helm and pauldron, notched gladius, rotten red
// tabard, sinew still clinging to the joints, ghost-teal eye. Authored facing right, rendered flipped (facing
// the hero). Severable: armF / armB (shoulder), head (decapitation: the neck stays as a nub), thighF / thighB.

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
  hip: 40,
  torso: 22,
  neck: 6,
  head: 12,
  upperArm: 15,
  foreArm: 14,
  thigh: 20,
  shin: 19,
  shoulderDrop: 3,
  weaponAngle: Math.PI / 2 - 0.4,
  weaponLen: 26,
};

/** Tabard coordinates are authored for a 60 px figure; K scales them to the 90 px standard. */
const K = 1.5;

export const SKELETON_SKELETON = humanoidSkeleton(SKELETON_PROPORTIONS, [
  { name: 'jaw', parent: 'head', offset: [3, 0], len: 6, angle: Math.PI / 2 },
]);

// Side-view skull facing right: big cracked cranium at the back, deep socket with a ghost-light eye, nasal
// cavity, cheekbone, upper teeth. Pivot = top of the neck (bottom-back of the skull).
const SKULL = parseSprite(
  `
  ....wwBBBbb...
  ..wwBBBBBBBbb.
  .wBBBBcBBBBbbb
  wBBBBBBcBBbbbm
  BBBBBBBBcbxxxm
  BBBBBBBBbxxexm
  bBBBBBbbbbxxbm
  bbBBbbbbbbbnbm
  mbbbbbmbbbnnb.
  .mbbbmmbttTtt.
  ..mmm..tTtTt..
  `,
  { w: B[7]!, B: B[6]!, b: B[5]!, m: B[3]!, c: B[3]!, x: INK, e: T[7]!, n: B[1]!, t: B[6]!, T: B[2]! },
);
const SKULL_PIVOT: [number, number] = [4, 10];

const JAW = parseSprite(
  `
  mbtTtTtm
  .mbbbbbm
  ..mbbbm.
  ...mm...
  `,
  { m: B[3]!, b: B[5]!, t: B[6]!, T: B[2]! },
);

// Dented, rust-eaten skullcap with a mail aventail hanging over the nape. Pivot = the neck joint (like the skull).
const HELM = parseSprite(
  `
  .....sSSSSs.....
  ...sSSSSSSSSs...
  ..sSSsSSSssssd..
  .sssssssssrssdd.
  .dssrssssssrsdd.
  mddddddddddddd..
  cmcm............
  mcmc............
  cmcm............
  mcmc............
  .cm.............
  `,
  { S: ST[5]!, s: ST[4]!, d: ST[2]!, r: R[4]!, m: ST[1]!, c: ST[4]! },
);
const HELM_PIVOT: [number, number] = [5, 11];

const PELVIS = parseSprite(
  `
  .bBBBBBBBb.
  bBbbmbbmbBb
  bbbm.b.mbbb
  .bm..b..mb.
  ..m.....m..
  `,
  { B: B[5]!, b: B[4]!, m: B[2]! },
);

function spineAndRibs(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.torso!;
  const P = (x: number, y: number) => pt(b, x, y);
  // vertebral column: 3x2 blocks with dark discs between them (lumbar visible below the ribs)
  for (let y = 0; y >= -21; y -= 3) {
    const [x0, y0] = rd(P(-3, y));
    g.fillRect(x0, y0 - 1, 3, 2, B[4]!);
    g.plot(x0, y0 - 1, B[5]!);
    g.plot(x0 + 2, y0, B[2]!);
  }
  // seven ribs at a 3 px pitch: 1 px of bone with a lit crest; the 2 px gaps are inked by the outline pass
  for (let i = 0; i < 7; i++) {
    const y0 = -20 + i * 3;
    const reach = 8 - Math.max(0, i - 3) * 1.3;
    const pts: [number, number][] = [P(-2, y0), P(1, y0 - 1.5), P(reach - 1.5, y0 - 1), P(reach, y0 + 0.5), P(reach - 0.5, y0 + 2)];
    for (let k = 0; k + 1 < pts.length; k++) {
      const col = k < 1 ? B[3]! : k < 3 ? (i < 2 ? B[6]! : B[5]!) : B[4]!;
      g.line(...rd(pts[k]!), ...rd(pts[k + 1]!), col);
    }
  }
  // sternum, a torn strip of dried flesh and sinew still on the ribs
  g.line(...rd(P(8, -20)), ...rd(P(7.5, -10)), B[4]!);
  g.line(...rd(P(2, -14)), ...rd(P(3, -9)), PAL.flesh[1]!);
  g.line(...rd(P(3, -14)), ...rd(P(4, -10)), BL[2]!);
  g.plot(...rd(P(4, -8)), BL[1]!);
  g.plot(...rd(P(5, -6)), BL[2]!);
}

function rd(p: readonly [number, number]): [number, number] {
  return [Math.round(p[0]), Math.round(p[1])];
}

function tabard(g: PixelBuffer, ctx: RigContext): void {
  const pel = ctx.xf.pelvis!;
  const thF = ctx.xf.thighF!;
  const sway = osc(stepTime(ctx.t, 8), 1400, 1.2, 0.4);
  const [kx, ky] = along(thF, 14, 3);
  const P = (x: number, y: number) => pt(pel, x * K, y * K);
  // rotten tabard: front flap follows the front thigh, back flap hangs; frayed hem
  const pts: [number, number][] = [
    P(-4, -1), P(4, -1), [kx + 1, ky - 1], [kx, ky + 3], [kx - 3, ky + 1], [kx - 5 + sway, ky + 6],
    [kx - 8 + sway, ky + 3], P(-5, 9),
  ];
  const top = pel.y0;
  g.fillPolygon(pts, (x, y) => {
    const v = y - top;
    const fold = (x - Math.round(pel.x0) + 40) % 5;
    if (v > 8 && hash3(x, 1, 5) % 3 === 0 && hash3(x, y, 6) % 2 === 0) return 0; // frayed threads
    if (v < 1) return BL[4]!;
    if (fold === 0) return BL[1]!;
    if (fold === 1 && v < 7) return BL[3]!;
    if (fold === 3 && v > 3) return BL[3]!;
    return BL[2]!;
  });
  // rope belt with a knot
  g.line(...rd(P(-4, 0)), ...rd(P(4, 0)), R[3]!);
  g.line(...rd(P(-4, 0.7)), ...rd(P(4, 0.7)), R[1]!);
  g.fillRect(...rd(P(2, 0.5)), 2, 2, R[4]!);
  g.vline(rd(P(2.5, 1))[0], rd(P(2.5, 1))[1], rd(P(2.5, 1))[1] + 4, R[2]!);
}

function pauldron(g: PixelBuffer, ctx: RigContext): void {
  // a rusted shoulder plate (two lames) cupping the top of the arm, strap across the ribs
  const b = ctx.xf.armF!;
  const P = (x: number, y: number) => rd(pt(b, x, y));
  const plate = (y0: number, w: number, base: number) => {
    const pts: [number, number][] = [P(-w, y0 + 2), P(-w + 1, y0 - 1), P(0, y0 - 2.5), P(w - 1, y0 - 1), P(w, y0 + 2)];
    g.fillPolygon(pts, (px, py) => tone(MAT.rustyIron, (py < pts[2]![1] + 2 ? 0.7 : -0.1) + (px < pts[2]![0] ? 0.2 : -0.3), px, py));
    g.line(...pts[0]!, ...pts[4]!, R[1]!);
    void base;
  };
  plate(1, 5, 3);
  plate(5, 4.5, 2);
  g.plot(...P(-3, 1), ST[6]!);
  g.plot(...P(3, 2), ST[4]!);
  g.line(...P(-1, 7), ...P(3, 11), R[2]!);
}

function gladius(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.weaponF!;
  const [hx0, hy0] = along(b, -2);
  const [hx1, hy1] = along(b, 3);
  g.line(Math.round(hx0), Math.round(hy0), Math.round(hx1), Math.round(hy1), R[2]!);
  const [pa, pb] = along(b, -2.5);
  g.fillRect(Math.round(pa) - 1, Math.round(pb) - 1, 2, 2, R[4]!);
  // crossguard
  const [ga, gb] = along(b, 4, 2.5);
  const [gc, gd] = along(b, 4, -2.5);
  g.line(Math.round(ga), Math.round(gb), Math.round(gc), Math.round(gd), R[4]!);
  g.plot(Math.round(ga), Math.round(gb), ST[5]!);
  drawBlade(g, b, {
    from: 5,
    to: b.len,
    width: (t) => (t > 0.85 ? (1.75 * (1 - t)) / 0.15 + 0.2 : 1.75),
    edgeSide: 1,
    rust: 0.3,
    seed: 11,
  });
  // notches bitten out of the edge
  for (const d of [11, 17]) {
    const [nx, ny] = along(b, d, 1.6);
    g.set(Math.round(nx), Math.round(ny), 0);
  }
}

/** Long bone: shaft with knobbly epiphyses (+ sinew); `twin` draws two thin bones (forearm, shin). */
function bonyLimb(shift: number, r0: number, r1: number, twin = false): NonNullable<Part['draw']> {
  return (g, b, c) => {
    if (twin) {
      limb(g, b, r0 * 0.6, r1 * 0.6, BONE, c.light, shift, 1, b.len - 1, 1);
      limb(g, b, r0 * 0.5, r1 * 0.5, BONE, c.light, shift - 1, 1, b.len - 1, -1.3);
    } else {
      limb(g, b, r0, r1, BONE, c.light, shift, 1, b.len - 1);
    }
    // knobbly joint ends
    const knob = (d: number) => {
      const [x, y] = along(b, d);
      g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3, shift < 0 ? B[3]! : B[5]!);
      g.plot(Math.round(x) - 1, Math.round(y) - 1, shift < 0 ? B[4]! : B[6]!);
    };
    knob(b.len);
    knob(0.5);
  };
}

function claw(shift: number): NonNullable<Part['draw']> {
  return (g, b) => {
    const c = shift < 0 ? B[3]! : B[5]!;
    const [x0, y0] = along(b, 0);
    for (const [d, side] of [[5, 2], [5.5, 0.5], [5, -1]] as const) {
      const [mx, my] = along(b, d * 0.55, side * 0.6);
      const [x1, y1] = along(b, d, side);
      g.line(Math.round(x0), Math.round(y0), Math.round(mx), Math.round(my), c);
      g.line(Math.round(mx), Math.round(my), Math.round(x1), Math.round(y1), shift < 0 ? B[2]! : B[4]!);
    }
  };
}

/** Splintered bone + clotted grave-blood: undead stumps ooze, they do not spurt. */
export const boneStump: StumpFn = (g, b) => {
  const x = Math.round(b.x0);
  const y = Math.round(b.y0);
  g.fillRect(x - 2, y - 1, 4, 3, BL[2]!);
  g.fillRect(x - 1, y - 1, 2, 2, BL[4]!);
  g.plot(x, y - 2, B[6]!);
  g.plot(x + 1, y - 3, B[5]!);
  g.plot(x - 1, y - 3, B[4]!);
  g.plot(x, y + 2, BL[3]!);
  g.plot(x, y + 3, BL[2]!);
  g.plot(x - 1, y + 4, BL[1]!);
};

/**
 * Decapitation stump at the top of the neck (the `head` joint): the neck vertebra stays as a nub with a white
 * splintered tip, a ring of dark ichor, and a pulse that wells up and falls back. Nothing else sits above it.
 */
export const neckStump: StumpFn = (g, b, ctx) => {
  const x = Math.round(b.x0);
  const y = Math.round(b.y0);
  g.fillRect(x - 2, y, 5, 2, BL[2]!);
  g.fillRect(x - 1, y, 3, 1, BL[4]!);
  g.plot(x, y - 1, B[7]!);
  g.plot(x + 1, y - 1, B[5]!);
  g.plot(x - 1, y - 1, B[4]!);
  g.plot(x - 2, y + 2, BL[3]!);
  g.plot(x + 2, y + 2, BL[1]!);
  const pulse = [0, 2, 3, 1][Math.floor(stepTime(ctx.t, 10) / 100) % 4]!;
  for (let i = 0; i < pulse; i++) g.plot(x + (i === 2 ? 1 : 0), y - 2 - i, i % 2 ? BL[3]! : BL[5]!);
};

/** Dark red sinew strands across a joint. */
function sinew(bone: string, d: number, side: number, len: number): NonNullable<Part['draw']> {
  return (g, b) => {
    const [x, y] = along(b, d, side);
    g.line(Math.round(x), Math.round(y), Math.round(x + side), Math.round(y + len), BL[2]!);
    void bone;
  };
}

const parts: Part[] = [
  { id: 'armB', bone: 'armB', z: 4, draw: bonyLimb(-1, 1.5, 1.2) },
  { id: 'foreB', bone: 'foreB', z: 5, draw: bonyLimb(-1, 1.6, 1.3, true) },
  { id: 'handB', bone: 'handB', z: 6, draw: claw(-1) },
  { id: 'thighB', bone: 'thighB', z: 7, draw: bonyLimb(-1, 1.7, 1.4) },
  { id: 'shinB', bone: 'shinB', z: 8, draw: bonyLimb(-1, 1.9, 1.5, true) },
  { id: 'footB', bone: 'footB', z: 8, draw: (g, b, c) => limb(g, b, 1.2, 0.9, BONE, c.light, -1, -1, b.len) },
  { id: 'spine', bone: 'torso', z: 10, draw: (g, _b, c) => spineAndRibs(g, c) },
  { id: 'pelvis', bone: 'pelvis', z: 11, sprite: { buf: PELVIS, pivot: [5, 1] } },
  { id: 'thighF', bone: 'thighF', z: 12, draw: bonyLimb(0, 1.9, 1.5) },
  { id: 'kneeSinew', bone: 'thighF', z: 12.5, draw: sinew('thighF', 19, 1.5, 3) },
  { id: 'shinF', bone: 'shinF', z: 13, draw: bonyLimb(0, 2.0, 1.6, true) },
  {
    id: 'footF', bone: 'footF', z: 13, draw: (g, b, c) => {
      limb(g, b, 1.4, 1.0, BONE, c.light, 0, -1, b.len);
      const [x, y] = along(b, b.len, 0);
      g.plot(Math.round(x) + 1, Math.round(y), B[4]!);
    },
  },
  { id: 'tabard', bone: 'pelvis', z: 14, draw: (g, _b, c) => tabard(g, c) },
  { id: 'neck', bone: 'neck', z: 15, draw: bonyLimb(-1, 1.4, 1.3) },
  { id: 'skull', bone: 'head', z: 20, sprite: { buf: SKULL, pivot: SKULL_PIVOT } },
  { id: 'jaw', bone: 'jaw', z: 19, sprite: { buf: JAW, pivot: [0, 0] } },
  { id: 'helm', bone: 'head', z: 21, sprite: { buf: HELM, pivot: HELM_PIVOT } },
  { id: 'gladius', bone: 'weaponF', z: 28, draw: (g, _b, c) => gladius(g, c) },
  { id: 'armF', bone: 'armF', z: 30, draw: bonyLimb(0, 1.7, 1.4) },
  { id: 'shoulderSinew', bone: 'armF', z: 30.5, draw: sinew('armF', 3, -1.5, 4) },
  { id: 'foreF', bone: 'foreF', z: 31, draw: bonyLimb(0, 1.8, 1.4, true) },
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

export const SKELETON_SIZE = { w: 128, h: 120, origin: [64, 114] as const };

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
  if (state === 'decapitated') return new Set(['head']);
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

/** A severed part (bone subtree) rendered on its own, its joint at the centre of a 128x128 buffer (gibs, debris). */
export function renderSkeletonGib(bone: 'armF' | 'armB' | 'head', pose: Pose = SKELETON_STANCE): { buf: PixelBuffer; pivot: [number, number] } {
  const only = subtree(SKELETON_SKELETON, bone);
  const xf = solve(SKELETON_SKELETON, pose, 0, 0);
  const j = xf[bone]!;
  const origin: [number, number] = [64 - j.x0, 64 - j.y0];
  const buf = renderRig(SKELETON_RIG, pose, { w: 128, h: 128, origin, only });
  return { buf, pivot: [64, 64] };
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
