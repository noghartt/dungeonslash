// bone_warden (boss, ~170 px, two ranks wide): the ossuary's guardian, built of the wall itself. Pillar-legs of
// bundled femurs footed on skulls, a barrel of great ribs caging the marrow lantern (the cold light it runs on),
// yokes of piled skulls for shoulders, a glaive of lashed thigh bones with a blade the size of a door, a grasping
// hand as wide as a man, and for a head one huge skull under a crown of lesser ones.
//
// Forms: '' and 'unbound' (phase at 50 %): the ribs are torn off, the lantern burns white, the joints float apart
// and a storm of bone orbits what is left. `transform` plays the tearing.
//
// Sim parts -> bones: head (crown of skulls) -> head, armR (glaive arm) -> armF, armL (grasping arm) -> armB,
// legR -> thighF, legL -> thighB. The torso (marrow lantern) is never severed.

import type { PixelBuffer } from '../../pixel/buffer';
import { LIGHT } from '../../pixel/light';
import { INK } from '../../pixel/palette';
import { hash3 } from '../../pixel/prng';
import { ease, skeleton, stepTime, type BoneXf, type Part, type RigContext, type RigDef } from '../../pixel/rig';
import { parseSprite } from '../../pixel/sprite';
import { humanoidBones, type HumanoidProportions } from '../../pixel/styleframe/humanoid';
import { drawBlade } from '../../pixel/styleframe/parts';
import { B, BL, R, ST, T, along, boneMass, boneStumpOf, glowDot, local, miniSkull, neckStumpOf, num, pt, rd, str } from './kit/draw';
import { BACK, FWD, clip, finishAnims, idleAnim, key, stockAnims, type HAnim, type HStyle, type KeySpec } from './kit/humanoid';
import type { CreatureModel } from './kit/model';

const PROPORTIONS: HumanoidProportions = {
  hip: 80,
  torso: 46,
  neck: 10,
  head: 22,
  upperArm: 34,
  foreArm: 32,
  thigh: 39,
  shin: 39,
  shoulderDrop: 4,
  weaponAngle: FWD,
  weaponLen: 86,
};

// the standard humanoid layout, with the shoulders hung from the BACK of the rib barrel (a hunchback's yoke): the
// arms frame the lantern instead of hiding it
const SKEL = skeleton([
  ...humanoidBones(PROPORTIONS).map((b) => (b.name === 'armF' ? { ...b, offset: [-9, b.offset[1] + 2] as const } : b.name === 'armB' ? { ...b, offset: [-12, b.offset[1] + 3] as const } : b.name === 'neck' ? { ...b, offset: [-3, b.offset[1]] as const } : b)),
  { name: 'jaw', parent: 'head', offset: [9, 0], len: 16, angle: FWD },
]);

const unbound = (c: RigContext): boolean => str(c, 'form') === 'unbound';
const dead = (c: RigContext): boolean => str(c, 'anim') === 'dead' || num(c, 'out') > 0;

/** A limb of packed bone: the capsule's light value picks the tone, the wall's femur-head texture fills it. */
function massLimb(g: PixelBuffer, b: BoneXf, r0: number, r1: number, light: readonly [number, number], shift: number, seed: number, from = 0, to = b.len): void {
  const [x0, y0] = along(b, from);
  const [x1, y1] = along(b, to);
  g.capsule(x0, y0, x1, y1, r0, r1, (s, _t, x, y) => {
    const [lx, ly] = local(b, x, y);
    return boneMass(Math.round(lx), Math.round(ly), s + shift * 0.5, seed, 6);
  }, light);
}

/** Long bones lashed in a bundle along a bone (the shafts of the pillar-legs and the forearms). */
function bundle(g: PixelBuffer, b: BoneXf, r: number, light: readonly [number, number], shift: number, from: number, to: number): void {
  const [x0, y0] = along(b, from);
  const [x1, y1] = along(b, to);
  g.capsule(x0, y0, x1, y1, r, r * 0.9, (s, t, x, y) => {
    const [lx] = local(b, x, y);
    const stripe = ((Math.round(lx) % 4) + 4) % 4;
    const base = s > 0.4 ? 5 : s > -0.1 ? 4 : s > -0.6 ? 3 : 2;
    // lashings of sinew every third of the way
    if (Math.abs(t - 0.33) < 0.035 || Math.abs(t - 0.7) < 0.035) return BL[2]!;
    return B[Math.max(1, Math.min(7, base + shift + (stripe === 0 ? -2 : stripe === 1 ? 1 : 0)))]!;
  }, light);
}

// The great skull, facing right: brow like a lintel, sockets a fist deep with the cold light far back in them,
// the upper teeth long as fingers. Pivot = the neck joint.
const SKULL = parseSprite(
  `
  ..........wwwwBBBBBBBBbb........
  .......wwwBBBBBBBBBBBBBBbbb.....
  .....wwBBBBBBBBBBBBBBBBBBBbbb...
  ....wBBBBBBBcBBBBBBBBBBBBBBbbb..
  ...wBBBBBBBBBcBBBBBBBBBBBBBbbbb.
  ..wBBBBBBBBBBBcBBBBBBBBBBBbbbbbm
  ..BBBBBBBBBBBBBcBBBBBBBBbbbbbbbm
  .wBBBBBBBBBBBBBBcBBBBbbbbmmmmmbm
  .BBBBBBBBBBBBBBBBcBbbbmmxxxxxxmm
  .BBBBBBBBBBBBBBBBBbbbmxxxxxxxxxm
  .BBBBBBBBBBBBBBBBBbbmxxxxxxexxxm
  .BBBBBBBBBBBBBBBBbbbmxxxxxeTexxm
  .bBBBBBBBBBBBBBBbbbbmxxxxxxexxxm
  .bBBBBBBBBBBBBBbbbbbbmxxxxxxxxmm
  .bbBBBBBBBBBBbbbbbbbbbmmxxxxmmbm
  ..bBBBBBBBBbbbbbbbbbbbbbmmmmbbbm
  ..bbBBBBBbbbbbbbbbbbbbbbbbnnbbbm
  ...bbbbbbbbbbbmmbbbbbbbbbnnnnbm.
  ...mbbbbbbbbbmm.mbbbbbbbbbnnbbm.
  ....mbbbbbbbmm...mbbbbbbbbbbbbm.
  .....mmbbbmmm.....mbbtdtdtdtdtt.
  .......mmm.........mtTtTtTtTtTt.
  ....................tdtdtdtdtd..
  ....................t.t.t.t.t...
  `,
  { w: B[7]!, B: B[6]!, b: B[5]!, m: B[3]!, c: B[3]!, x: INK, e: T[6]!, T: T[7]!, n: B[1]!, t: B[7]!, d: B[2]! },
);
const SKULL_PIVOT: [number, number] = [9, 21];

const JAW = parseSprite(
  `
  mbtdtdtdtdtdtdtm
  mbbbbbbbbbbbbbbm
  .mbbbbbbbbbbbbm.
  ..mbbbbbbbbbbm..
  ...mmbbbbbbmm...
  .....mmmmmm.....
  `,
  { m: B[3]!, b: B[5]!, t: B[7]!, d: B[2]! },
);

function crown(g: PixelBuffer, b: BoneXf, ctx: RigContext): void {
  // a crown of lesser skulls standing on the great one, femur spikes between them; in the unbound form they lift
  // off and circle
  const loose = unbound(ctx);
  const t = stepTime(ctx.t, 8);
  const lx = ctx.light[0];
  [[-7, -30, 10, 0], [3, -33, 11, 0], [14, -29, 9, -1], [-13, -22, 8, -1]].forEach(([dx, dy, s, sh], i) => {
    const bob = loose ? Math.round(Math.sin(t / 300 + i * 1.7) * 3) - 6 : 0;
    const drift = loose ? Math.round(Math.cos(t / 420 + i * 2.1) * 3) : 0;
    const [x, y] = rd(pt(b, dx! + drift, dy! + bob));
    miniSkull(g, x, y, s!, sh!, T[7]!, lx);
  });
  for (const [dx, h] of [[-9, 10], [0, 15], [10, 14], [19, 9]] as const) {
    const a = rd(pt(b, dx, -19));
    const c = rd(pt(b, dx + (dx < 3 ? -2 : 2), -19 - h - (loose ? 3 : 0)));
    g.line(a[0], a[1], c[0], c[1], B[4]!);
    g.plot(c[0], c[1], B[6]!);
  }
}

/** The marrow lantern: spine, the cold fire, and the cage of great ribs round it (or its torn stumps). */
function lantern(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.torso!;
  const P = (x: number, y: number) => pt(b, x, y);
  const open = unbound(ctx) || num(ctx, 'torn') > 0.5;
  const out = dead(ctx);
  const t = stepTime(ctx.t, 10);
  // the spine: a column of vertebrae as thick as a thigh
  for (let y = 2; y >= -44; y -= 5) {
    const [x0, y0] = rd(P(-13, y));
    g.fillRect(x0 - 1, y0 - 2, 7, 4, B[4]!);
    g.hline(x0 - 1, x0 + 5, y0 - 2, B[5]!);
    g.hline(x0 - 1, x0 + 5, y0 + 1, B[2]!);
    g.plot(x0 - 3, y0 - 1, B[3]!);
    g.plot(x0 - 4, y0 - 1, B[2]!);
  }
  // the fire itself
  const flare = num(ctx, 'flare');
  const [cx, cy] = rd(P(8, -24));
  if (!out) {
    const pulse = Math.floor(t / 100) % 6 < 3 ? 0 : 1;
    const r = (open ? 13 : 9) + pulse + Math.round(flare * 4);
    glowDot(g, cx, cy, r, open || flare > 0.6 ? B[7]! : T[7]!, open ? T[7]! : T[6]!, open ? T[6]! : T[4]!);
    // tongues of it licking up
    for (let i = 0; i < (open ? 7 : 4); i++) {
      const fx = cx - 6 + ((i * 5 + Math.floor(t / 100) * 3) % 13);
      const fh = 3 + ((i * 3 + Math.floor(t / 100)) % (open ? 9 : 5));
      g.vline(fx, cy - r - fh, cy - r, i % 2 ? T[6]! : T[7]!);
    }
  } else {
    // out: a cinder of old marrow
    g.fillCircle(cx, cy + 4, 4, B[2]!);
    g.plot(cx - 1, cy + 3, B[3]!);
  }
  // the ribs: seven a side, 2 px thick, each a hand's breadth from the next
  const cage = num(ctx, 'cage');
  for (let i = 0; i < 7; i++) {
    const y0 = -43 + i * 6;
    const reach = 27 - Math.max(0, i - 3) * 2.6 + (i < 2 ? i * 3 - 4 : 0);
    let pts: [number, number][];
    if (open) {
      // torn: splintered stubs pointing out and up, two of them still hanging by a thread
      const hang = i === 2 || i === 5;
      pts = hang ? [P(-9, y0), P(-2, y0 - 3), P(reach * 0.55, y0 - 5 - i), P(reach * 0.8, y0 - 12 - i)] : [P(-9, y0), P(-3, y0 - 3), P(2 + (i % 3) * 2, y0 - 5)];
    } else {
      pts = [P(-9, y0), P(-2, y0 - 3), P(reach - 4, y0 - 2.5), P(reach, y0 + 1), P(reach - 1.5, y0 + 4.5)];
    }
    for (let k = 0; k + 1 < pts.length; k++) {
      const col = k < 1 ? B[3]! : k < 2 ? (i < 2 ? B[6]! : B[5]!) : B[4]!;
      const [ax, ay] = rd(pts[k]!);
      const [bx, by] = rd(pts[k + 1]!);
      g.line(ax, ay, bx, by, col);
      g.line(ax, ay + 1, bx, by + 1, k < 2 ? B[3]! : B[2]!);
    }
    if (open) {
      const [ex, ey] = rd(pts[pts.length - 1]!);
      g.plot(ex, ey - 1, B[7]!);
    }
    // bone cage (guard): a second set of ribs grown shut across the front
    if (cage > 0 && !open) {
      const a = P(reach - 1, y0 + 1);
      const z = P(reach + 4 + cage * 9, y0 + 2 + (i - 3) * cage * 1.5);
      g.line(...rd(a), ...rd(z), B[6]!);
      g.line(rd(a)[0], rd(a)[1] + 1, rd(z)[0], rd(z)[1] + 1, B[3]!);
    }
  }
  // sternum plate (gone when the cage is torn)
  if (!open) {
    g.line(...rd(P(25, -40)), ...rd(P(25, -17)), B[5]!);
    g.line(...rd(P(26, -40)), ...rd(P(26, -17)), B[3]!);
  }
}

function pelvis(g: PixelBuffer, ctx: RigContext): void {
  // a pelvis built of pelvises: a wide basin of packed bone, skulls set in the wings
  const b = ctx.xf.pelvis!;
  const P = (x: number, y: number) => pt(b, x, y);
  const lx = ctx.light[0];
  g.fillPolygon([P(-19, -8), P(18, -8), P(21, 2), P(13, 10), P(3, 6), P(-6, 11), P(-20, 4)], (x, y) => {
    const [px, py] = local(b, x, y);
    return boneMass(Math.round(px), Math.round(py), (lx < 0 ? -px : px) / 22 + (py < -3 ? 0.5 : -0.1), 3, 5);
  });
  miniSkull(g, ...rd(P(8, -6)), 10, 0, 0, lx);
  miniSkull(g, ...rd(P(-17, -5)), 8, -1, 0, lx);
  g.fillPolygon([P(-2, 5), P(4, 5), P(1, 12)], INK);
}

/** Pillar-leg segment: a bundle of long bones, a collar of knuckles, a skull for a knee. */
function pillar(shift: number, r: number, knee: boolean): NonNullable<Part['draw']> {
  return (g, b, c) => {
    bundle(g, b, r, c.light, shift, 2, b.len - 3);
    massLimb(g, b, r + 2, r + 2, c.light, shift, 5, -2, 5);
    massLimb(g, b, r + 1.5, r + 1.5, c.light, shift, 6, b.len - 5, b.len);
    if (knee) {
      const [x, y] = rd(along(b, b.len, 3));
      miniSkull(g, x - 5, y - 6, 11, shift < 0 ? -2 : 0, 0, c.light[0]);
    }
  };
}

function foot(shift: number): NonNullable<Part['draw']> {
  return (g, b, c) => {
    // a plinth of three skulls under each pillar (the ankle rides 9 px above the floor)
    const x = Math.round(b.x0);
    const y = Math.round(b.y0) + 6;
    const sh = shift < 0 ? -2 : -1;
    g.fillRect(x - 11, y - 3, 25, 6, (px, py) => boneMass(px - x, py - y, py < y - 1 ? 0.5 : -0.3, 9, 5));
    miniSkull(g, x - 12, y - 8, 9, sh, 0, c.light[0]);
    miniSkull(g, x - 3, y - 9, 10, sh + 1, 0, c.light[0]);
    miniSkull(g, x + 7, y - 8, 9, sh, 0, c.light[0]);
  };
}

/** Shoulder: a heap of skulls yoked over the joint. */
function yoke(g: PixelBuffer, b: BoneXf, ctx: RigContext, shift: number): void {
  const lx = ctx.light[0];
  const P = (x: number, y: number) => rd(pt(b, x, y));
  g.fillEllipse(P(-3, 2)[0] - 13, P(-3, 2)[1] - 10, 26, 19, (x, y) => boneMass(x - Math.round(b.x0), y - Math.round(b.y0), (y < b.y0 - 2 ? 0.6 : -0.2) + shift * 0.5, 13, 6));
  miniSkull(g, P(-13, -11)[0], P(-13, -11)[1], 11, shift, 0, lx);
  miniSkull(g, P(-2, -9)[0], P(-2, -9)[1], 10, shift - 1, 0, lx);
  // ribs standing up out of the heap like horns
  g.line(...P(-8, -9), ...P(-14, -21), B[4 + shift]!);
  g.plot(...P(-14, -22), B[6 + shift]!);
  g.line(...P(-12, -8), ...P(-21, -15), B[3 + shift]!);
}

/** The grasping hand: five finger bones as long as forearms, hooked. */
function graspingHand(shift: number): NonNullable<Part['draw']> {
  return (g, b, c) => {
    massLimb(g, b, 6, 5, c.light, shift, 17, -2, 7);
    const open = num(c, 'grasp', 0.5);
    [[4.5, 19], [2.2, 23], [0, 24], [-2.4, 21], [-4.6, 15]].forEach(([side, len], i) => {
      const spread = side! * (0.6 + open * 0.9);
      const curl = (1 - open) * 7;
      const k0 = rd(along(b, 6, side! * 0.8));
      const k1 = rd(along(b, 6 + len! * 0.45, spread));
      const k2 = rd(along(b, 6 + len! * 0.8, spread + (i < 4 ? curl * 0.4 : -curl * 0.3) + 1));
      const k3 = rd(along(b, 6 + len!, spread + curl + 3));
      const c1 = B[Math.max(1, (i === 4 ? 4 : 5) + shift)]!;
      const c2 = B[Math.max(1, 4 + shift)]!;
      g.line(k0[0], k0[1], k1[0], k1[1], c1);
      g.line(k0[0], k0[1] + 1, k1[0], k1[1] + 1, B[Math.max(0, 2 + shift)]!);
      g.line(k1[0], k1[1], k2[0], k2[1], c2);
      g.line(k2[0], k2[1], k3[0], k3[1], B[Math.max(1, 6 + shift)]!);
      g.plot(k1[0], k1[1], B[Math.max(1, 6 + shift)]!);
    });
  };
}

/** The glaive: thigh bones lashed end to end, a butt spike, and a rust-black blade like a headsman's. */
function glaive(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.weaponF!;
  // a sweep toward the viewer foreshortens the whole weapon (the bone is stretched < 1)
  const k = b.len / PROPORTIONS.weaponLen;
  const at = (d: number, side = 0): [number, number] => along(b, d * k, side);
  const back = -34;
  // pole: three femurs, the knuckles showing at the lashings
  for (let d = back; d < 56; d++) {
    for (const s of [-1.2, 0, 1.2]) {
      const [x, y] = at(d, s);
      const joint = (d - back) % 30 < 3;
      g.plot(Math.floor(x), Math.floor(y), joint ? (s > 0 ? B[6]! : B[3]!) : s > 0.5 ? B[5]! : s < -0.5 ? B[2]! : B[4]!);
    }
    if ((d - back) % 30 === 3) {
      for (const s of [-2, 2]) g.plot(...rd(at(d, s)), BL[2]!);
      for (const s of [-2, -1, 0, 1, 2]) g.plot(...rd(at(d + 1, s)), R[2]!);
    }
  }
  const [bx, by] = rd(at(back - 3));
  g.plot(bx, by, B[6]!);
  g.line(...rd(at(back)), bx, by, B[5]!);
  // langets and the blade: a broad single-edged cleaver with a back hook
  g.line(...rd(at(50, 2.5)), ...rd(at(60, 2.5)), ST[3]!);
  g.line(...rd(at(50, -2.5)), ...rd(at(60, -2.5)), ST[2]!);
  drawBlade(g, b, {
    from: 54 * k,
    to: b.len + 6 * k,
    width: (t) => (t < 0.12 ? 2 + t * 40 : t > 0.8 ? 7 * (1 - (t - 0.8) / 0.2) + 0.4 : 6.8 + Math.sin(t * 9) * 0.5),
    edgeSide: 1,
    rust: 0.3,
    blood: 0.25,
    seed: 23,
  });
  g.fillPolygon([at(62, -6), at(70, -6), at(66, -13)], (x, y) => (hash3(x, y, 3) % 4 === 0 ? R[3]! : ST[3]!));
  for (const d of [66, 77]) {
    const [nx, ny] = at(d, 7);
    g.set(Math.round(nx), Math.round(ny), 0);
    g.set(Math.round(nx) + 1, Math.round(ny), 0);
  }
  // rags of a banner under the blade
  const sway = Math.round(Math.sin(stepTime(ctx.t, 8) / 380) * 1.5);
  const [fx, fy] = rd(at(52, -2));
  for (let i = 0; i < 4; i++) g.vline(fx - i * 2, fy + 1, fy + 8 - (i % 2) * 3 + sway, i % 2 ? BL[2]! : BL[3]!);
}

/** The storm: shards of rib and knuckle orbiting the body (unbound), or streaming out of the lantern (marrow storm). */
function storm(front: boolean): NonNullable<Part['draw']> {
  return (g, b, c) => {
    const gust = num(c, 'storm');
    if (!unbound(c) && gust <= 0) return;
    if (dead(c)) return;
    const t = stepTime(c.t, 12);
    const [cx, cy] = pt(b, 8, -24);
    const dir = c.light[0] < 0 ? 1 : 1;
    for (let i = 0; i < (gust > 0 ? 80 : 26); i++) {
      const a = t / (380 + (i % 5) * 60) + i * 2.399;
      const z = Math.sin(a);
      if (z > 0 !== front) continue;
      const rx = 34 + (i % 7) * 6;
      const ry = 12 + (i % 4) * 5;
      let x = cx + Math.cos(a) * rx;
      let y = cy - 8 + (((i * 37) % 90) - 45) + Math.sin(a) * ry * 0.4;
      if (gust > 0) {
        // blown forward out of the chest in a widening cone
        const k = ((t / 260 + i * 0.137) % 1) * gust;
        x = cx + dir * (14 + k * 170);
        y = cy + (((i * 53) % 61) - 30) * (0.2 + k * 1.3);
      }
      const len = (gust > 0 ? 3 : 2) + (i % 3);
      const ang = a * 2 + i;
      const x1 = x + Math.cos(ang) * len;
      const y1 = y + Math.sin(ang) * len;
      g.line(Math.round(x), Math.round(y), Math.round(x1), Math.round(y1), front ? (i % 3 ? B[5]! : B[6]!) : B[3]!);
      if (front && i % 4 === 0) g.plot(Math.round(x1), Math.round(y1), B[7]!);
      if (gust > 0 && i % 3 === 0) {
        g.plot(Math.round(x) - dir * 2, Math.round(y), T[6]!);
        g.plot(Math.round(x) - dir * 4, Math.round(y), T[5]!);
      }
    }
  };
}

const parts: Part[] = [
  { id: 'stormBack', bone: 'torso', z: 1, draw: storm(false) },
  { id: 'yokeB', bone: 'armB', z: 3, draw: (g, b, c) => yoke(g, b, c, -1) },
  { id: 'armB', bone: 'armB', z: 4, draw: (g, b, c) => { massLimb(g, b, 7, 6, c.light, -1, 21, 4, b.len); } },
  { id: 'foreB', bone: 'foreB', z: 5, draw: (g, b, c) => { bundle(g, b, 5, c.light, -1, 2, b.len - 2); massLimb(g, b, 6.5, 6.5, c.light, -1, 22, -3, 4); } },
  { id: 'handB', bone: 'handB', z: 6, draw: graspingHand(-1) },
  { id: 'thighB', bone: 'thighB', z: 7, draw: pillar(-1, 7, true) },
  { id: 'shinB', bone: 'shinB', z: 8, draw: pillar(-1, 6, false) },
  { id: 'footB', bone: 'footB', z: 8.5, draw: foot(-1) },
  { id: 'lantern', bone: 'torso', z: 10, draw: (g, _b, c) => lantern(g, c) },
  { id: 'pelvis', bone: 'pelvis', z: 11, draw: (g, _b, c) => pelvis(g, c) },
  { id: 'thighF', bone: 'thighF', z: 12, draw: pillar(0, 8, true) },
  { id: 'shinF', bone: 'shinF', z: 13, draw: pillar(0, 7, false) },
  { id: 'footF', bone: 'footF', z: 13.5, draw: foot(0) },
  { id: 'neck', bone: 'neck', z: 15, visible: (c) => !unbound(c), draw: (g, b, c) => massLimb(g, b, 6, 5, c.light, -1, 31, -4, b.len + 3) },
  { id: 'jaw', bone: 'jaw', z: 19, sprite: { buf: JAW, pivot: [0, 0] } },
  { id: 'skull', bone: 'head', z: 20, sprite: { buf: SKULL, pivot: SKULL_PIVOT } },
  { id: 'crown', bone: 'head', z: 21, draw: (g, b, c) => crown(g, b, c) },
  { id: 'glaive', bone: 'weaponF', z: 28, draw: (g, _b, c) => glaive(g, c) },
  { id: 'armF', bone: 'armF', z: 30, draw: (g, b, c) => { massLimb(g, b, 8, 7, c.light, 0, 41, 4, b.len); } },
  { id: 'foreF', bone: 'foreF', z: 31, draw: (g, b, c) => { bundle(g, b, 6, c.light, 0, 2, b.len - 2); massLimb(g, b, 7.5, 7.5, c.light, 0, 42, -3, 4); } },
  {
    id: 'handF', bone: 'handF', z: 32, draw: (g, b, c) => {
      // a fist of knuckles round the pole
      massLimb(g, b, 7, 6, c.light, 0, 43, -2, 9);
      for (const s of [-4, -1, 2]) g.line(...rd(along(b, 3, s)), ...rd(along(b, 9, s + 1)), B[6]!);
    },
  },
  { id: 'yokeF', bone: 'armF', z: 33, draw: (g, b, c) => yoke(g, b, c, 0) },
  { id: 'stormFront', bone: 'torso', z: 40, draw: storm(true) },
];

const RIG: RigDef = { skeleton: SKEL, parts, stumps: { '*': boneStumpOf(3), neck: neckStumpOf(3), head: neckStumpOf(3) }, stumpZ: 29 };

const WARDEN: HStyle = {
  sk: SKEL,
  trunk: { pelvis: 0.05, torso: 0.2, neck: -0.12, head: -0.02, handB: 0.5 },
  limbs: { armF: -0.3, foreF: 1.05, weaponF: 2.25, armB: 0.3, foreB: 1.25, weaponB: FWD, thighF: 0.4, shinF: -0.1, footF: FWD, thighB: -0.36, shinB: -0.06, footB: FWD },
  breath: 2400,
  hip: 80,
  floor: -9,
};

const flareIn = (duration: number, from: number, to: number) => (t: number) => ({ flare: t < duration * from ? 0 : t < duration * to ? (t - duration * from) / (duration * (to - from)) : Math.max(0, 1 - (t - duration * to) / 260) });

/** Glaive, overhand: hauled up over the crown, brought down two ranks away. */
function glaiveAnim(st: HStyle, duration = 1300): HAnim {
  return clip(
    st,
    [
      { at: 0 },
      { at: 0.18, ease: ease.out, trunk: { torso: -0.08 }, limbs: { armF: 0.7, foreF: 1.9, weaponF: 2.8, armB: 0.1, foreB: 0.8 }, root: [-3, 0] },
      { at: 0.42, ease: ease.inOut, trunk: { torso: -0.28, head: 0.1, pelvis: -0.05 }, limbs: { armF: 2.75, foreF: 3.3, weaponF: 3.75, armB: -0.2, foreB: 0.7, thighF: 0.16, shinF: -0.2, thighB: -0.38, shinB: -0.18 }, root: [-7, 0] },
      { at: 0.52, ease: ease.in, trunk: { torso: 0.3, head: -0.1, pelvis: 0.08, jaw: -0.5 }, limbs: { armF: 1.3, foreF: 1.25, weaponF: 1.15, armB: -0.6, foreB: 0.3, thighF: 0.7, shinF: -0.05, thighB: -0.5, shinB: -0.3 }, root: [14, 0] },
      { at: 0.58, ease: ease.out, trunk: { torso: 0.4, head: -0.05, pelvis: 0.1, jaw: -0.3 }, limbs: { armF: 0.95, foreF: 0.95, weaponF: 0.95, armB: -0.6, foreB: 0.3, thighF: 0.72, shinF: -0.05, thighB: -0.5, shinB: -0.3 }, root: [15, 0] },
      { at: 0.78, ease: ease.linear, trunk: { torso: 0.38, pelvis: 0.1 }, limbs: { armF: 0.95, foreF: 0.97, weaponF: 1.0, armB: -0.5, foreB: 0.4, thighF: 0.72, shinF: -0.05, thighB: -0.5, shinB: -0.3 }, root: [15, 0] },
      { at: 1, ease: ease.inOut },
    ],
    { duration, marks: { impact: 0.52 }, smear: { bone: 'weaponF', from: 86, to: 92, start: 0.52, end: 0.62 }, swapArm: true },
  );
}

/** Sweep: the glaive goes back level, then scythes round at knee height through every rank. */
function sweepAnim(st: HStyle, duration = 1250): HAnim {
  return clip(
    st,
    [
      { at: 0 },
      { at: 0.34, ease: ease.inOut, trunk: { torso: -0.12, pelvis: -0.1, head: 0.2 }, limbs: { armF: -1.1, foreF: -0.9, weaponF: -1.35, armB: 0.9, foreB: 1.5, thighF: 0.5, shinF: -0.4, thighB: -0.2, shinB: -0.5 }, root: [-8, 0] },
      // the blade comes round the near side: for one frame it points at you
      { at: 0.4, ease: ease.in, trunk: { torso: 0.1, pelvis: 0.02, head: 0.05 }, limbs: { armF: -0.2, foreF: 0.3, weaponF: 0.2, armB: 0.2, foreB: 0.9, thighF: 0.7, shinF: -0.3, thighB: -0.4, shinB: -0.5 }, root: [2, 0], stretch: { weaponF: 0.3 } },
      { at: 0.46, ease: ease.linear, trunk: { torso: 0.32, pelvis: 0.14, head: -0.12, jaw: -0.6 }, limbs: { armF: 0.9, foreF: 1.15, weaponF: 1.34, armB: -0.6, foreB: 0.2, thighF: 0.85, shinF: -0.25, thighB: -0.55, shinB: -0.45 }, root: [12, 0] },
      { at: 0.56, ease: ease.out, trunk: { torso: 0.36, pelvis: 0.14, head: -0.1, jaw: -0.4 }, limbs: { armF: 1.5, foreF: 1.85, weaponF: 2.3, armB: -0.7, foreB: 0.1, thighF: 0.85, shinF: -0.25, thighB: -0.55, shinB: -0.45 }, root: [14, 0] },
      { at: 0.76, ease: ease.inOut, trunk: { torso: 0.26, pelvis: 0.1 }, limbs: { armF: 1.3, foreF: 1.8, weaponF: 2.5, armB: -0.4, foreB: 0.4, thighF: 0.7, shinF: -0.2, thighB: -0.45, shinB: -0.35 }, root: [10, 0] },
      { at: 1, ease: ease.inOut },
    ],
    { duration, marks: { impact: 0.46 }, smear: { bone: 'weaponF', from: 84, to: 92, start: 0.46, end: 0.6 }, swapArm: true },
  );
}

/** Bone cage: it hugs itself and the ribs grow shut across the lantern. */
function cageAnim(st: HStyle, duration = 1000): HAnim {
  const hold: Omit<KeySpec, 'at'> = { trunk: { torso: 0.16, head: 0.14, pelvis: 0.06 }, limbs: { armB: 0.9, foreB: 2.2, armF: 0.5, foreF: 2.0, weaponF: 3.0, thighF: 0.5, shinF: -0.35, thighB: -0.1, shinB: -0.4 }, root: [0, 0] };
  return clip(
    st,
    [{ at: 0 }, { at: 0.3, ease: ease.out, ...hold }, { at: 0.8, ease: ease.linear, ...hold }, { at: 1, ease: ease.inOut }],
    { duration, marks: { impact: 0.3 }, state: (t) => ({ cage: t < duration * 0.14 ? 0 : t < duration * 0.36 ? (t - duration * 0.14) / (duration * 0.22) : t < duration * 0.8 ? 1 : Math.max(0, 1 - (t - duration * 0.8) / (duration * 0.2)), grasp: 0.1 }) },
  );
}

/** Rattling roar: it bends to you, the jaw drops to the breastbone, every skull in the crown chatters. */
function roarAnim(st: HStyle, duration = 1150): HAnim {
  return clip(
    st,
    [
      { at: 0 },
      { at: 0.2, ease: ease.out, trunk: { torso: -0.2, head: -0.25, neck: -0.1 }, limbs: { armF: -0.5, foreF: 0.6, weaponF: 2.0, armB: -0.3, foreB: 0.5 }, root: [-4, 0] },
      { at: 0.38, ease: ease.in, trunk: { torso: 0.42, pelvis: 0.1, neck: 0.1, head: 0.1, jaw: -1.2 }, limbs: { armF: -0.7, foreF: 0.2, weaponF: 1.7, armB: -0.9, foreB: -0.2, thighF: 0.62, shinF: -0.2, thighB: -0.45, shinB: -0.3 }, root: [8, 0] },
      { at: 0.78, ease: ease.linear, trunk: { torso: 0.44, pelvis: 0.1, neck: 0.1, head: 0.12, jaw: -1.25 }, limbs: { armF: -0.75, foreF: 0.15, weaponF: 1.7, armB: -0.95, foreB: -0.25, thighF: 0.62, shinF: -0.2, thighB: -0.45, shinB: -0.3 }, root: [8, 0] },
      { at: 1, ease: ease.inOut },
    ],
    {
      duration,
      marks: { impact: 0.38 },
      state: (t) => ({ ...flareIn(duration, 0.2, 0.38)(t), grasp: 1 }),
      layer: (t) => (t > duration * 0.38 && t < duration * 0.78 ? { angles: { head: Math.floor(t / 60) % 2 ? 0.04 : -0.04, jaw: Math.floor(t / 60) % 2 ? -0.06 : 0 }, root: [Math.floor(t / 60) % 2, 0] } : {}),
    },
  );
}

/** Call the interred: the grasping hand goes into the floor to the wrist and drags the dead up by their hair. */
function callAnim(st: HStyle, duration = 1200): HAnim {
  return clip(
    st,
    [
      { at: 0 },
      { at: 0.22, ease: ease.out, trunk: { torso: -0.1 }, limbs: { armB: 2.4, foreB: 2.9 }, root: [-2, 0] },
      { at: 0.42, ease: ease.in, trunk: { torso: 0.55, pelvis: 0.2, head: 0.2 }, limbs: { armB: 0.75, foreB: 0.55, armF: -0.6, foreF: 0.7, weaponF: 2.6, thighF: 0.95, shinF: -0.6, thighB: 0.1, shinB: -1.0 }, root: [6, 0] },
      { at: 0.6, ease: ease.linear, trunk: { torso: 0.57, pelvis: 0.2, head: 0.2 }, limbs: { armB: 0.75, foreB: 0.5, armF: -0.6, foreF: 0.7, weaponF: 2.6, thighF: 0.95, shinF: -0.6, thighB: 0.1, shinB: -1.0 }, root: [6, 0] },
      { at: 0.74, ease: ease.out, trunk: { torso: 0.1, head: -0.1 }, limbs: { armB: 1.5, foreB: 2.4, armF: -0.4, foreF: 0.8, weaponF: 2.4, thighF: 0.5, shinF: -0.3, thighB: -0.2, shinB: -0.3 }, root: [2, 0] },
      { at: 1, ease: ease.inOut },
    ],
    { duration, marks: { impact: 0.42, release: 0.74 }, state: (t) => ({ grasp: t > duration * 0.42 && t < duration * 0.72 ? 0 : 0.9, flare: t > duration * 0.42 && t < duration * 0.74 ? 0.5 : 0 }) },
  );
}

/** Marrow storm (unbound): arms thrown wide, the chest offered, and the lantern empties itself at you. */
function stormAnim(st: HStyle, duration = 1300): HAnim {
  return clip(
    st,
    [
      { at: 0 },
      { at: 0.24, ease: ease.out, trunk: { torso: 0.3, head: 0.2, pelvis: 0.08 }, limbs: { armF: 0.6, foreF: 1.9, weaponF: 2.8, armB: 0.7, foreB: 1.9 }, root: [2, 0] },
      { at: 0.4, ease: ease.in, trunk: { torso: -0.3, head: -0.3, pelvis: -0.06, jaw: -1.0 }, limbs: { armF: -1.3, foreF: -0.6, weaponF: 0.4, armB: -1.5, foreB: -0.9, thighF: 0.45, shinF: -0.1, thighB: -0.4, shinB: -0.25 }, root: [-2, 0] },
      { at: 0.82, ease: ease.linear, trunk: { torso: -0.32, head: -0.32, pelvis: -0.06, jaw: -1.05 }, limbs: { armF: -1.35, foreF: -0.65, weaponF: 0.4, armB: -1.55, foreB: -0.95, thighF: 0.45, shinF: -0.1, thighB: -0.4, shinB: -0.25 }, root: [-2, 0] },
      { at: 1, ease: ease.inOut },
    ],
    {
      duration,
      marks: { release: 0.4, impact: 0.5, impact2: 0.6, impact3: 0.7, impact4: 0.8 },
      state: (t) => ({ storm: t < duration * 0.4 ? 0 : t < duration * 0.82 ? Math.min(1, (t - duration * 0.4) / 200) : Math.max(0, 1 - (t - duration * 0.82) / 160), flare: t > duration * 0.3 && t < duration * 0.82 ? 1 : 0, grasp: 1 }),
      layer: (t) => (t > duration * 0.4 && t < duration * 0.82 ? { root: [Math.floor(t / 60) % 2 ? -1 : 0, 0] } : {}),
    },
  );
}

/** Unbinding: both hands into its own chest, and the cage comes away in them. */
function unbindAnim(st: HStyle, duration = 1700): HAnim {
  return clip(
    st,
    [
      { at: 0 },
      { at: 0.2, ease: ease.out, trunk: { torso: 0.3, head: 0.35, pelvis: 0.08 }, limbs: { armF: 0.55, foreF: 2.3, weaponF: 3.2, armB: 0.75, foreB: 2.3 }, root: [0, 0] },
      { at: 0.46, ease: ease.linear, trunk: { torso: 0.36, head: 0.4, pelvis: 0.1 }, limbs: { armF: 0.5, foreF: 2.35, weaponF: 3.2, armB: 0.7, foreB: 2.35 }, root: [0, 0] },
      { at: 0.56, ease: ease.in, trunk: { torso: -0.42, head: -0.45, pelvis: -0.08, jaw: -1.2 }, limbs: { armF: -1.5, foreF: -0.9, weaponF: 0.2, armB: -1.7, foreB: -1.1, thighF: 0.5, shinF: -0.1, thighB: -0.45, shinB: -0.3 }, root: [-4, 0] },
      { at: 0.84, ease: ease.linear, trunk: { torso: -0.44, head: -0.46, pelvis: -0.08, jaw: -1.25 }, limbs: { armF: -1.55, foreF: -0.95, weaponF: 0.2, armB: -1.75, foreB: -1.15, thighF: 0.5, shinF: -0.1, thighB: -0.45, shinB: -0.3 }, root: [-4, 0] },
      { at: 1, ease: ease.inOut },
    ],
    {
      duration,
      marks: { impact: 0.56 },
      flash: (t) => (t > duration * 0.56 && t < duration * 0.56 + 90 ? 0.8 : t > duration * 0.56 && t < duration * 0.56 + 170 ? 0.45 : 0),
      state: (t) => ({ torn: t > duration * 0.56 ? 1 : 0, flare: t > duration * 0.2 ? 1 : 0, grasp: t < duration * 0.56 ? 0.1 : 1, storm: t > duration * 0.56 && t < duration * 0.84 ? 0.5 : 0 }),
      layer: (t) => (t > duration * 0.2 && t < duration * 0.56 ? { angles: { torso: Math.floor(t / 70) % 2 ? 0.03 : -0.03 }, root: [Math.floor(t / 70) % 2, 0] } : {}),
    },
  );
}

/** The fall of a thing that size: to its knees, then forward on its face, the glaive ringing on the flags. */
function collapse(st: HStyle): { death: HAnim; dead: HAnim } {
  const heap: KeySpec = {
    at: 1,
    abs: true,
    ease: ease.in,
    trunk: { pelvis: 0.5, torso: 0.95, neck: 0.2, head: 0.5, jaw: -0.5 },
    limbs: { thighF: FWD + 0.25, shinF: BACK + 0.2, footF: BACK, thighB: FWD - 0.05, shinB: BACK + 0.35, footB: BACK, armF: 1.2, foreF: 1.45, weaponF: 1.52, armB: 0.9, foreB: 1.3, weaponB: FWD },
    root: [-4, 64],
  };
  const duration = 1700;
  const death = clip(
    st,
    [
      { at: 0 },
      { at: 0.12, ease: ease.out, trunk: { torso: -0.4, head: -0.4, jaw: -0.9 }, limbs: { armF: -0.8, foreF: 0.3, weaponF: 1.9, armB: -1.0, foreB: 0.2 }, root: [-6, 0] },
      // down on its knees: the floor shakes
      { at: 0.42, ease: ease.in, trunk: { pelvis: 0.0, torso: 0.1, head: 0.3, jaw: -0.6 }, limbs: { thighF: 1.25, shinF: -1.2, footF: BACK, thighB: 0.9, shinB: -1.35, footB: BACK, armF: 0.2, foreF: 0.7, weaponF: 1.7, armB: 0.1, foreB: 0.5 }, root: [-2, 0] },
      { at: 0.56, ease: ease.out, trunk: { pelvis: 0.0, torso: 0.0, head: 0.35, jaw: -0.6 }, limbs: { thighF: 1.25, shinF: -1.2, footF: BACK, thighB: 0.9, shinB: -1.35, footB: BACK, armF: 0.1, foreF: 0.5, weaponF: 1.6, armB: 0.0, foreB: 0.4 }, root: [-2, 0] },
      { ...heap, at: 0.84 },
      { ...heap, at: 0.9, root: [-4, 62], ease: ease.out },
      heap,
    ],
    { duration, marks: { kneel: 0.42, collapse: 0.84 }, free: true, flash: (t) => (t < 80 ? 0.8 : t < 165 ? 0.45 : 0), state: (t) => ({ flare: t < duration * 0.5 ? 0.6 : 0, grasp: 0.9, out: t > duration * 0.84 ? 1 : 0 }) },
  );
  const dead = clip(st, [{ ...heap, at: 0 }], { duration: 1000, loop: true, free: true, state: () => ({ grasp: 0.7 }) });
  return { death, dead };
}

export const boneWarden: CreatureModel = {
  id: 'bone_warden',
  w: 408,
  h: 296,
  origin: [180, 286],
  anchorBone: { head: 'head', eye: 'head', mouth: 'head', hand: 'handF', weapon: 'weaponF', offhand: 'handB' },
  rig: RIG,
  partBone: { head: 'head', armR: 'armF', armL: 'armB', legR: 'thighF', legL: 'thighB' },
  parts: ['head', 'armL', 'armR', 'legL', 'legR'],
  severable: ['head', 'armL', 'armR', 'legL', 'legR'],
  forms: ['', 'unbound'],
  anims: finishAnims(WARDEN, {
    idle: idleAnim(WARDEN, (t) => ({ jaw: Math.floor(t / 125) % 16 < 2 ? -0.2 : 0 }), 0.7),
    ...stockAnims(WARDEN, { walk: { period: 1300, stride: 0.34, lean: 0.05, armSwing: 0.04 }, recoil: 0.35 }),
    ...collapse(WARDEN),
    swing_heavy: glaiveAnim(WARDEN),
    slam: sweepAnim(WARDEN),
    guard: cageAnim(WARDEN),
    shriek: roarAnim(WARDEN),
    cast: callAnim(WARDEN),
    breath: stormAnim(WARDEN),
    transform: unbindAnim(WARDEN),
  }, (p, s) => {
    // unbound: the great skull has left the neck and rides the air above it
    if (s.form !== 'unbound' || s.anim === 'dead' || s.anim === 'death') return p;
    const bob = Math.sin(stepTime(s.clock, 8) / 420) * 0.25;
    return { root: p.root, angles: p.angles, stretch: { ...(p.stretch ?? {}), neck: 2.1 + bob } };
  }),
  emissive: [T[7]!, T[6]!],
  blood: 'undead',
  anchors: (xf) => ({
    head: [xf.head!.x0 + 7, xf.head!.y0 - 11],
    eye: [xf.head!.x0 + 17, xf.head!.y0 - 10],
    mouth: [xf.jaw!.x1, xf.jaw!.y1],
    chest: pt(xf.torso!, 8, -24),
    torso: pt(xf.torso!, 8, -24),
    muzzle: pt(xf.torso!, 24, -24),
    hand: [xf.handF!.x1, xf.handF!.y1],
    offhand: [xf.handB!.x1, xf.handB!.y1],
    weapon: [xf.weaponF!.x1, xf.weaponF!.y1],
    feet: [xf.pelvis!.x0, 0],
    top: [xf.head!.x1, xf.head!.y1 - 14],
  }),
  lights: (xf, s) => {
    if (s.anim === 'dead') return [];
    const [x, y] = pt(xf.torso!, 8, -24);
    const hot = s.form === 'unbound';
    // kept low: a strong ghost light would repaint the bone around it teal (the light model's tint hop)
    return [{ x, y, radius: hot ? 84 : 60, color: LIGHT.ghost, intensity: hot ? 0.42 : 0.3, flicker: 0.12, seed: 17 }];
  },
  gibPose: key(WARDEN, { abs: true, limbs: { foreF: 0.15, weaponF: 0.3, foreB: 0.2, footF: FWD, footB: FWD } }),
  sheetStep: 190,
  slots: 2,
  height: 172,
};
