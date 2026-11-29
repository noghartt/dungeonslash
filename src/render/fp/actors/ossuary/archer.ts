// skeleton_archer, first-person front view on the 3D rig: a skeleton under a ragged, pointed grave-cowl (its
// silhouette: the hood point) with a tattered mantle over the shoulders, a quiver of bone-headed arrows on its back,
// a black yew bow strung with its own tendons in the left hand (screen right, the sim's "bow arm"), drawing with the
// right ("draw arm"). It shoots at the camera: at full draw the arrow is foreshortened to its barbed point, the bow
// hand reaching toward us. Clips: idle (arrow nocked low), attack = bone arrow (nock → full draw held → release:
// the string snaps, the arrow leaves at `release` → recovery), cast = aimed shot (a longer, steadier draw), block =
// the bow raised crosswise, dodge, hit, dying → a heap of bones and a snapped bow. Undead: it oozes ichor.

import { fbm2, hash3 } from '../../../pixel/prng';
import { PAL } from '../../../pixel/palette';
import { lerp, type Painter, type Pt } from './paint';
import { pool, stain } from './gore';
import {
  BONE,
  boneArm,
  boneClaw,
  boneLeg,
  boneNeckStump,
  boneShoulderStump,
  boneWear,
  forearmOnly,
  headMap,
  INK,
  neckBones,
  pelvisWings,
  ribcage,
  skull,
  torsoMap,
} from './bones';
import { CLIP_FRAMES, DYING_LAND, dodgeClip, drawOrdered, landBounce, paintBurn, poseFor, rigFor, type DrawItem } from './figure';
import { add, depth, humanDims, kOf, lerp3, mulv, norm, onFrame, onHead, onTorso, pr, restPose, rot, torsoDir, torsoPt, type Clip, type HPose, type Rig, type V3 } from './rig';
import { isMangled, isSevered, partOf, type FpActorPose } from './state';
import type { FpEnemyDef, FpGibPart, FrameCtx } from './types';
import { arrow, bowShape } from './weapons';

const B = PAL.bone;
const R = PAL.rust;
const S = PAL.stone;
const KIND = 'undead' as const;

const D = humanDims(84, 7);
const H = D.head;

// ---- poses -----------------------------------------------------------------------------------------------------------

/** aux[0] = draw (0 slack .. 1 full), aux[1] = arrow on the string (1) or loosed (0), aux[2] = ghost eye level */
function idle(frame: number, n: number): HPose {
  const ph = (frame / n) * Math.PI * 2;
  const breath = Math.sin(ph);
  const p = restPose(D, [0, 1, 2]);
  return {
    ...p,
    pelvis: [-0.5, 1.4 + (breath > 0.35 ? 0.6 : breath < -0.35 ? 0 : 0.3), 0],
    lean: Math.sin(ph) * 0.012 + 0.02,
    hipRoll: -0.04,
    twist: -0.12,
    head: [Math.sin(ph + 1) * 0.03, 0.06, -0.05],
    jaw: frame % 16 >= 11 && frame % 16 < 14 ? (frame % 2 ? 0.8 : 0.2) : 0,
    breath: breath > 0 ? 0.8 : 0.2,
    // bow low in the left hand, an arrow laid across it, the right hand on the nock
    handL: [-H * 0.15, H * 1.75, H * 0.9],
    poleL: [0.9, 0.2, -0.4],
    toolL: [0.35, -1, 0.25],
    gripL: 1,
    handR: [H * 0.55, H * 1.6, H * 1.1],
    poleR: [-0.9, 0.2, -0.4],
    gripR: 0.8,
    footR: [-D.stance * 1.2, -D.ankleH, -H * 0.05],
    footL: [D.stance * 1.05, -D.ankleH, H * 0.25],
    aux: [0, 1, frame % 16 === 6 ? 1 : 2],
  };
}

/** Full draw: the bow arm straight at the camera, the string at the jaw. */
const DRAW: Partial<HPose> = {
  pelvis: [0, 2, -1],
  twist: 0.16,
  lean: -0.03,
  head: [0.08, 0.05, 0.1],
  handL: [H * 0.1, H * 0.3, H * 2.3],
  poleL: [1, 0.3, 0],
  toolL: [0.32, -1, 0.05],
  handR: [H * 0.62, H * 0.05, H * 0.55],
  poleR: [-1, 0.1, -0.2],
  gripR: 0.9,
};

const SHOT = (holdTo: number, release: number, frames: number): Clip => ({
  frames,
  loop: false,
  impact: release,
  release,
  keys: [
    [0, {}],
    // nock and raise
    [2, { ...DRAW, handL: [-H * 0.7, H * 0.6, H * 1.7], handR: [H * 0.2, H * 0.6, H * 1.4], aux: [0.3, 1, 2] }, 'out'],
    // full draw, held (the telegraph)
    [3, { ...DRAW, aux: [1, 1, 2] }, 'out'],
    [holdTo, { ...DRAW, pelvis: [0, 2.2, -1.2], aux: [1, 1, 2] }, 'lin'],
    // release: the string snaps forward, the draw hand flies back past the ear
    [release, { ...DRAW, handR: [H * 1.3, -H * 0.3, -H * 0.2], gripR: 0.1, head: [0.1, 0.0, 0.14], aux: [0, 0, 2] }, 'step'],
    [release + 2, { ...DRAW, pelvis: [0, 1.5, -1.6], handR: [H * 1.4, -H * 0.1, -H * 0.4], gripR: 0.1, aux: [0, 0, 2] }, 'out'],
    [frames - 3, { aux: [0, 0, 2] }, 'io'],
    [frames - 1, { aux: [0, 1, 2] }, 'step'],
  ],
});

const ATTACK = SHOT(5, 6, CLIP_FRAMES.attack);
/** cast = aimed shot: a longer, steadier draw before the loose. */
const AIMED = SHOT(7, 8, CLIP_FRAMES.cast);

const BLOCK: Clip = {
  frames: CLIP_FRAMES.block,
  loop: false,
  impact: 3,
  keys: [
    [0, {}],
    [2, { pelvis: [0, 3.5, -1], pitch: 0.1, head: [0, 0.2, 0], handL: [-H * 0.6, H * 0.6, H * 1.5], poleL: [1, 0.4, -0.2], toolL: [1, -0.15, 0.05], handR: [H * 0.6, H * 0.6, H * 1.5], poleR: [-1, 0.4, -0.2], aux: [0, 0, 2] }, 'out'],
    [3, { pelvis: [-1, 4, -3.5], pitch: 0.03, lean: -0.04, head: [-0.05, 0.1, 0], handL: [-H * 0.55, H * 0.55, H * 1.2], poleL: [1, 0.4, -0.2], toolL: [1, -0.1, 0.05], handR: [H * 0.55, H * 0.55, H * 1.2], poleR: [-1, 0.4, -0.2], jaw: 0.9, aux: [0, 0, 2] }, 'out'],
    [7, { pelvis: [0, 3.5, -1.2], pitch: 0.1, head: [0, 0.2, 0], handL: [-H * 0.6, H * 0.6, H * 1.5], poleL: [1, 0.4, -0.2], toolL: [1, -0.15, 0.05], handR: [H * 0.6, H * 0.6, H * 1.5], poleR: [-1, 0.4, -0.2], aux: [0, 0, 2] }, 'io'],
    [9, { aux: [0, 1, 2] }, 'io'],
  ],
};

const CLIPS: Partial<Record<FpActorPose, Clip>> = { attack: ATTACK, cast: AIMED, block: BLOCK, dodge: dodgeClip(D, 1) };

// ---- gear ----------------------------------------------------------------------------------------------------------------

/** Grave-cloth: a cold green-grey, mouldy, frayed. */
function cloth(s: number, u: number, v: number): number {
  const m = fbm2(u * 0.35, v * 0.35, 63);
  if (m > 0.7) return s > 0.2 ? PAL.sick[2]! : PAL.sick[1]!;
  return s > 0.5 ? S[6]! : s > 0 ? S[5]! : s > -0.5 ? S[4]! : S[3]!;
}

/** The pointed cowl round the skull (old head coordinates): back part drawn before the skull, front edge after. */
function cowl(p: Painter, f: FrameCtx, front: boolean): void {
  if (!front) {
    // the hood's dark inside and its peak, behind the skull
    p.poly([[-9.6, -66.0], [-9.4, -76.0], [-7.6, -82.6], [-3.6, -86.4], [1.4, -91.4], [4.4, -86.0], [7.8, -82.2], [9.6, -75.6], [9.8, -66.0]], (x, y) => {
      const [u, v] = p.U(x + 0.5, y + 0.5);
      const edge = Math.abs(u) > 8.2 || v < -84.4;
      if (!edge) return u > 0 ? S[1]! : S[2]!;
      const s = -u * 0.12 - (v + 80) * 0.06;
      return cloth(s, u, v);
    });
    return;
  }
  // the rim of the hood framing the face, heavy folds, a frayed edge that hangs over the brow
  p.region(-10, -90, 10, -64, (u, v) => {
    const outer = Math.abs(u) < 9.9 - Math.max(0, -78 - v) * 0.55;
    const inner = Math.abs(u) < 7.4 - Math.max(0, -76 - v) * 0.72 && v > -82.2;
    return outer && !inner && v < -65.4 && v > -88.8 + Math.abs(u - 1.2) * 0.4;
  }, (_x, _y, u, v) => {
    const fold = Math.sin(u * 1.3 + v * 0.25) * 0.4;
    const s = -u * 0.09 + fold + (v < -80 ? 0.2 : 0);
    return cloth(s, u, v);
  });
  // ragged fringe over the brow
  if (f.detail >= 1) {
    for (let i = 0; i < 7; i++) {
      const x = -5.4 + i * 1.8;
      const l = 1.2 + (hash3(i, 3, 7) % 3) * 0.6;
      p.capsule(x, -81.8, x + 0.2, -81.8 + l, 0.55, 0.3, (s) => cloth(s - 0.3, x, -81));
    }
  }
}

/** The mantle over the shoulders and upper chest (old torso coordinates), ragged hem. */
function mantle(p: Painter, f: FrameCtx, sway: number): void {
  p.region(-15, -70, 15, -52, (u, v) => {
    const top = -68.6 + Math.abs(u) * 0.12;
    const hem = -58.2 + Math.abs(u) * 0.28 + ((hash3(Math.floor((u + 20) * 0.9), 2, 5) % 4) * 0.7) + Math.sin(u + sway) * 0.4;
    return v > top && v < hem && Math.abs(u) < 14.4 - Math.max(0, v + 60) * 0.1;
  }, (x, y, u, v) => {
    const fold = Math.sin(u * 0.9 + 0.5) * 0.55;
    let s = fold - u * 0.05 + (v < -66 ? 0.25 : 0);
    if (Math.abs(u) < 2.4 && v > -66) s -= 0.7; // the parting at the throat
    if (f.detail >= 2 && hash3(x, y, 19) % 29 === 0) s -= 0.5;
    return cloth(s, u, v);
  });
  // a bone clasp at the throat and the quiver strap across the ribs
  p.sphere(0, -66.4, 1.3, 1.1, { ramp: 'bone', base: 5, shadow: 2, light: 1 });
  p.chain([[-10.5, -60.5], [-4, -57.6], [3, -54.2], [9.6, -50.6]], 0.8, 0.8, { ramp: 'rust', base: 2, shadow: 1, light: 1 });
}

/** A ragged loincloth of the same grave-cloth. */
function loin(p: Painter, f: FrameCtx, sway: number): void {
  p.region(-9, -46, 9, -26, (u, v) => {
    const hem = -31 + (hash3(Math.floor((u + 20) * 1.1), 5, 9) % 5) * 0.9 + sway * 0.3;
    return v > -45.6 && v < hem && Math.abs(u) < 7.2 - (v + 45) * 0.1;
  }, (_x, _y, u, v) => {
    let s = Math.sin(u * 1.2 + 0.3) * 0.6 - u * 0.05;
    if (v < -44.4) s -= 0.6;
    return cloth(s, u, v);
  });
  p.chain([[-9.6, -45.4], [0, -45.9], [9.6, -45.2]], 0.7, 0.7, { ramp: 'rust', base: 2, shadow: 1, light: 1 });
  void f;
}

/** The quiver on the back: a leather tube over the right shoulder, bone fletching and nocks above it. */
function quiver(p: Painter, f: FrameCtx, r: Rig): void {
  const base = torsoPt(r, [-D.shoulderW * 0.35, -D.hipY - 2, -H * 0.6]);
  const top = torsoPt(r, [-D.shoulderW * 1.1, -D.shoulderY - H * 0.55, -H * 0.5]);
  const [bx, by] = pr(r, base);
  const [tx, ty] = pr(r, top);
  p.capsule(bx, by, tx, ty, 2.3, 2.6, { ramp: 'rust', base: 2, shadow: 1, light: 1 });
  const n = f.detail >= 2 ? 5 : 3;
  for (let i = 0; i < n; i++) {
    const o = (i - (n - 1) / 2) * 1.1;
    const ax = tx + o + (i % 2) * 0.4;
    const ay = ty - 2.6 - (i % 3) * 0.8;
    p.line(tx + o * 0.6, ty, ax, ay, R[4]!);
    p.capsule(ax, ay, ax - 0.3, ay - 1.8, 0.55, 0.35, (s) => (s > 0.2 ? S[7]! : S[5]!));
    p.dot(ax - 0.3, ay - 2.2, B[5]!);
  }
}

// ---- the bow on the rig ----------------------------------------------------------------------------------------------

function bowAndArrow(p: Painter, f: FrameCtx, r: Rig, pose: HPose, withArrow: boolean, drawHand: boolean): void {
  const grip = add(r.armL.c, mulv(r.armL.dir, H * 0.3));
  const up = norm(torsoDir(r, pose.toolL));
  const draw = pose.aux[0] ?? 0;
  // the arrow axis: from the grip toward where the draw hand pulls (back), forward = away from it
  const nock3 = drawHand ? add(r.armR.c, mulv(r.armR.dir, H * 0.25)) : add(grip, mulv(torsoDir(r, [0, 0, -1]), H * 0.9));
  const back = norm([nock3[0] - grip[0], nock3[1] - grip[1], nock3[2] - grip[2]]);
  const limb = H * 2.1;
  const bend = H * (0.35 + draw * 0.5);
  const top3 = add(add(grip, mulv(up, limb)), mulv(back, bend));
  const bot3 = add(add(grip, mulv(up, -limb)), mulv(back, bend));
  const k = kOf(r, grip);
  const G = pr(r, grip);
  const T = pr(r, top3);
  const Bt = pr(r, bot3);
  // string: to the nock when drawn, straight when slack
  const N = draw > 0.05 && drawHand ? pr(r, nock3) : ([lerp(T[0], Bt[0], 0.5), lerp(T[1], Bt[1], 0.5)] as Pt);
  const sinew = (x: number, y: number) => (hash3(x, y, 3) % 3 ? PAL.flesh[2]! : PAL.blood[2]!);
  p.line(T[0], T[1], N[0], N[1], sinew);
  p.line(N[0], N[1], Bt[0], Bt[1], sinew);
  bowShape(p, G, T, Bt, 0.25, k * (H / 12));
  if (withArrow) {
    // the arrow points along -back (at the camera when drawn)
    const tip3 = add(grip, mulv(back, -H * 0.9));
    const nockPt = draw > 0.05 && drawHand ? N : pr(r, add(grip, mulv(back, H * 1.4)));
    arrow(p, nockPt, pr(r, tip3), kOf(r, tip3) * (H / 12));
  }
}

// ---- figure --------------------------------------------------------------------------------------------------------------

function paintArcher(p: Painter, f: FrameCtx): void {
  if (f.pose === 'dead' || (f.pose === 'dying' && f.frame >= DYING_LAND)) {
    p.with({ dy: -landBounce(f.frame) }, () => paintDead(p, f));
    return;
  }
  const pose = poseFor(D, f, idle, CLIPS);
  const r = rigFor(D, pose, f);
  const body = f.body;
  const sway = Math.round(Math.sin((f.frame / 16) * Math.PI * 2 + 0.8) * 1.2);
  const eye = f.pose === 'dying' ? (f.frame < 3 ? 1 : 0) : pose.aux[2] ?? 2;
  const items: DrawItem[] = [];
  const pelvisCard = (fn: () => void) => onFrame(p, r, r.pelvis, rot([1, 0, 0], pose.twist * 0.35, pose.pitch * 0.25, pose.hipRoll), rot([0, 1, 0], pose.twist * 0.35, pose.pitch * 0.25, pose.hipRoll), [0, -D.hipY], () => p.withMatrix(torsoMap(D), fn), 8);
  p.wear = boneWear;
  items.push({ z: -30, draw: () => quiver(p, f, r) });
  for (const side of [-1, 1] as const) {
    const id = side < 0 ? 'legR' : 'legL';
    const l = side < 0 ? r.legR : r.legL;
    items.push({ z: depth(l.a, l.b) - 6, draw: () => boneLeg(p, f, r, l, side, partOf(body, id)) });
  }
  items.push({ z: -1, draw: () => pelvisCard(() => {
    pelvisWings(p);
    loin(p, f, sway);
  }) });
  items.push({ z: 0, draw: () => onTorso(p, r, () => p.withMatrix(torsoMap(D), () => {
    ribcage(p, f, isMangled(body, 'torso'));
    mantle(p, f, sway);
  })) });
  const headZ = depth(r.neck) + 2;
  if (isSevered(body, 'head')) {
    items.push({ z: headZ, draw: () => {
      const top = torsoPt(r, [0, -D.neckY - H * 0.15, 0]);
      neckBones(p, r, torsoPt(r, [0, -D.neckY + 1, 0]), top);
      boneNeckStump(p, f, pr(r, top), kOf(r, top) * (H / 12));
    } });
  } else {
    items.push({ z: headZ, shadow: true, draw: () => {
      neckBones(p, r, torsoPt(r, [0, -D.neckY + 1, 0]), r.neck);
      onHead(p, r, () => p.withMatrix(headMap(D), () => {
        cowl(p, f, false);
        skull(p, f, { jaw: pose.jaw * 1.2, eye, body, jawState: body.jaw ? 'torn' : 'ok' });
        cowl(p, f, true);
      }));
    } });
  }
  const condL = partOf(body, 'armL');
  const condR = partOf(body, 'armR');
  const bowOk = condL === 'ok';
  const drawOk = condR === 'ok';
  for (const side of [-1, 1] as const) {
    const l = side < 0 ? r.armR : r.armL;
    const cond = side < 0 ? condR : condL;
    if (cond === 'severed') {
      items.push({ z: depth(l.a) + 1, draw: () => boneShoulderStump(p, f, r, l, side) });
      continue;
    }
    items.push({ z: depth(l.b, l.c) + 1, shadow: true, draw: () => boneArm(p, f, r, l, side, cond, (w, dir, k) => boneClaw(p, w, dir, side < 0 ? pose.gripR : pose.gripL, side > 0 ? -1 : 0, k * (H / 12))) });
  }
  if (bowOk) {
    const grip = r.armL.c;
    items.push({ z: grip[2] + 3, shadow: true, draw: () => bowAndArrow(p, f, r, pose, drawOk && (pose.aux[1] ?? 1) > 0.5, drawOk) });
  }
  drawOrdered(p, items);
  paintBurn(p, f, ARCHER.box);
  p.wear = undefined;
}

function paintDead(p: Painter, f: FrameCtx): void {
  const df: FrameCtx = { ...f, pose: 'dead' };
  p.wear = boneWear;
  pool(p, 0, -1.4, 26, 3.0, KIND, 7);
  p.with({ pivot: [0, 0], sy: 0.82 }, () => {
    // the cloak in a heap, the bones over it
    p.ellipse(2, -4, 22, 5, (_x, _y, nx, ny) => cloth(-ny * 0.6 - nx * 0.3, nx * 20, ny * 5));
    const bones: [number, number, number, number, number][] = [
      [-24, -2.4, -7, -5.0, 1.5],
      [-4, -3.0, 14, -1.4, 1.4],
      [16, -6.4, 29, -2.2, 1.3],
    ];
    for (const [x0, y0, x1, y1, rr] of bones) {
      p.capsule(x0, y0, x1, y1, rr, rr * 0.85, BONE);
      p.sphere(x0, y0, rr * 1.45, rr * 1.25, BONE);
      p.sphere(x1, y1, rr * 1.4, rr * 1.15, BONE);
    }
    p.with({ pivot: [0, -58], angle: -Math.PI / 2 + 0.3, dx: 3, dy: 47 }, () => ribcage(p, df, isMangled(f.body, 'torso')));
    p.with({ pivot: [0, -44], angle: -0.5, dx: -15, dy: 36 }, () => pelvisWings(p));
    forearmOnly(p, [20, -14], [27, -8]);
    boneClaw(p, [27.4, -7.6], [1, 0.5], 1, 0);
    // the bow, snapped
    if (!isSevered(f.body, 'armL')) {
      bowShape(p, [-6, -2.6], [-22, -4.4], [-2, -1.2], 0.1);
      bowShape(p, [8, -1.6], [2, -1.0], [20, -3.6], 0.12);
    }
  });
  if (!isSevered(f.body, 'head')) {
    p.with({ pivot: [0, -72], angle: 0.5, dx: 18, dy: 66.5, sx: 0.78, sy: 0.78 }, () => {
      cowl(p, df, false);
      skull(p, df, { jaw: 1.6, eye: 0, body: f.body, jawState: f.body.jaw ? 'torn' : 'ok' });
      cowl(p, df, true);
    });
  }
  stain(p, [[1, -4.0], [2.5, -1.2]], 0.6, KIND, 8);
  p.wear = undefined;
}

function paintGib(p: Painter, part: FpGibPart, f: FrameCtx): void {
  const df: FrameCtx = { ...f, pose: 'dead' };
  if (part === 'head' || part === 'jaw') {
    p.with({ dy: 76 * 0.75, sx: 0.75, sy: 0.75 }, () => {
      if (part === 'jaw') {
        p.with({ dy: 6 }, () => skull(p, df, { jaw: 0, eye: 0, body: {}, jawState: 'ok' }));
        return;
      }
      cowl(p, df, false);
      skull(p, df, { jaw: 0.6, eye: 0, body: {}, jawState: 'ok' });
      cowl(p, df, true);
    });
    return;
  }
  if (part === 'leg') {
    p.with({ dy: 18 }, () => {
      p.capsule(0, -36, -1, -19, 1.8, 1.45, BONE);
      p.sphere(-1, -19, 2.3, 1.4, BONE);
      p.capsule(-1, -18, -0.5, -2, 1.3, 0.95, BONE);
      p.sphere(-0.3, -0.5, 2.2, 1.2, BONE);
    });
    return;
  }
  p.with({ dy: 12 }, () => {
    p.sphere(0, -26, 2.0, 1.9, BONE);
    p.capsule(0, -26, 1, -12, 1.55, 1.25, BONE);
    p.sphere(1, -12, 1.75, 1.3, BONE);
    forearmOnly(p, [1, -12], [2.4, 0]);
    boneClaw(p, [2.4, 0], [0.1, 1], 1, 0);
  });
}

export const ARCHER: FpEnemyDef = {
  id: 'skeleton_archer',
  height: 0.9,
  blood: 'undead',
  box: [-60, -104, 60, 14],
  frames: (s) => CLIP_FRAMES[s],
  impact: (s) => (s === 'attack' ? ATTACK.impact : s === 'cast' ? AIMED.impact : s === 'block' ? BLOCK.impact : undefined),
  release: (s) => (s === 'attack' ? ATTACK.release : s === 'cast' ? AIMED.release : undefined),
  paint: paintArcher,
  gibBox: 24,
  gibs: ['head', 'arm', 'leg', 'jaw'],
  paintGib,
  contact: 16,
};

export { INK, lerp3 };
