// ghoul: a gravedigger who got hungry. Hunched until its knuckles brush the floor, arms as long as its legs twice
// over, skin the colour of a drowned thing and wet with it, a jaw that opens too far. ~72 px at the hump.
//
// Sim parts -> bones: head (face) -> head, armR -> armF (near claw), armL -> armB, legR -> thighF, legL -> thighB.

import type { PixelBuffer } from '../../pixel/buffer';
import type { Material } from '../../pixel/materials';
import { INK } from '../../pixel/palette';
import { hash3 } from '../../pixel/prng';
import { ease, osc, stepTime, type Part, type RigContext, type RigDef } from '../../pixel/rig';
import { parseSprite } from '../../pixel/sprite';
import { humanoidSkeleton, type HumanoidProportions } from '../../pixel/styleframe/humanoid';
import { B, BL, F, S, SK, T, along, fleshStumpOf, limb, local, pt, ragFill, rd } from './kit/draw';
import { FWD, clip, finishAnims, idleAnim, key, stockAnims, type HAnim, type HStyle } from './kit/humanoid';
import type { CreatureModel } from './kit/model';

const PROPORTIONS: HumanoidProportions = {
  hip: 32,
  torso: 25,
  neck: 5,
  head: 12,
  upperArm: 20,
  foreArm: 19,
  thigh: 17,
  shin: 15,
  shoulderDrop: 3,
  weaponAngle: FWD,
  weaponLen: 6,
};

const SKEL = humanoidSkeleton(PROPORTIONS, [{ name: 'jaw', parent: 'head', offset: [4, -1], len: 7, angle: FWD }]);

/** Drowned skin: grey-pink mid tones, a wet highlight on whatever faces the light. */
const SKIN: Material = { ramp: 'flesh', base: 3, shadow: 2, light: 1, specular: true };

// Bald, long-skulled head facing right: sunken socket with a ghost-light pupil, a slit for a nose, a torn ear,
// the upper row of a mouth that goes back to the ear. Pivot = neck (bottom-back).
const HEAD = parseSprite(
  `
  .....ffFFFf.....
  ...ffFFHFFFFf...
  ..fFFFHFFFFFFf..
  .ffFFFFFFFFddFf.
  eefFFFFFFfdxxdF.
  .eeFFFFFffdxgdFf
  ..dfFFFfffddddnF
  ..dffffffffffnn.
  ...dffrrtTtTtTt.
  ....ddr.TtTtTt..
  `,
  { F: F[4]!, f: F[3]!, H: F[5]!, d: F[2]!, e: F[2]!, x: INK, g: T[7]!, n: F[0]!, t: B[7]!, T: B[3]!, r: BL[3]! },
);
const HEAD_PIVOT: [number, number] = [4, 9];

// The lower jaw: long, underslung, a row of fangs, gore in the gaps. Pivot = the hinge.
const JAW = parseSprite(
  `
  dtTtTtTtBf
  dfrfffffff
  .dffrfffd.
  ..dddfdd..
  `,
  { f: F[3]!, d: F[2]!, t: B[7]!, T: BL[3]!, B: B[7]!, r: BL[6]! },
);

function body(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.torso!;
  const P = (x: number, y: number) => pt(b, x, y);
  // the trunk in rest space (x forward, y up the spine is negative): a hump over the shoulder blades, a slack
  // belly, the waist pinched above the hips
  const pts: [number, number][] = [
    P(-5, 2), P(4, 3), P(8, -3), P(9, -9), P(8, -16), P(6, -22), P(2, -26), P(-3, -27), P(-8, -23), P(-10, -16), P(-8, -8), P(-6, -2),
  ];
  g.fillPolygon(pts, (x, y) => {
    const [lx, ly] = local(b, x, y);
    // lit along the back (the top of a hunched body), darker toward the belly
    const back = -lx / 9;
    let c = back > 0.8 ? F[5]! : back > 0.35 ? F[4]! : back > -0.3 ? F[3]! : back > -0.7 ? F[2]! : F[1]!;
    // ribs showing through the side: dark furrows that curve toward the belly
    const rib = Math.round(-ly + lx * 0.5);
    if (lx > -4 && lx < 6 && ly < -6 && ly > -22 && ((rib % 4) + 4) % 4 === 0) c = back > 0.35 ? F[3]! : back > -0.3 ? F[2]! : F[1]!;
    // rot blooming on the flank
    const n = hash3(Math.round(lx / 2), Math.round(ly / 2), 9) % 13;
    if (lx > -2 && ly > -12 && n === 0) c = SK[3]!;
    if (lx > 1 && ly > -9 && n === 1) c = SK[2]!;
    return c;
  });
  // the spine standing out of the back like a row of knuckles; wet highlights between
  for (let i = 0; i < 7; i++) {
    const [x, y] = rd(P(-9 + (i < 2 ? i * 1.5 : i > 4 ? (i - 4) * 2.4 + 1 : 2.2), -5 - i * 3.3));
    g.plot(x, y, B[5]!);
    g.plot(x, y + 1, F[1]!);
    if (i % 2 === 0) g.plot(x + 1, y - 1, F[5]!);
  }
  // slick: the hump shines, and the rot weeps
  for (const [x, y, c] of [[-9, -20, F[5]!], [-7, -24, F[5]!], [-10, -13, F[5]!], [2, -6, SK[6]!], [5, -10, SK[5]!], [-1, -3, SK[6]!]] as const) g.plot(...rd(P(x, y)), c);
  // an old spade wound in the belly, still leaking
  g.line(...rd(P(4, -7)), ...rd(P(7, -4)), BL[2]!);
  g.plot(...rd(P(5, -5)), BL[4]!);
  const drip = Math.floor(stepTime(ctx.t, 8) / 250) % 4;
  g.plot(rd(P(7, -3))[0], rd(P(7, -3))[1] + drip, BL[3]!);
}

/** A long hand: knuckled palm and three hooked claws, bloody to the second joint. */
function hand(shift: number): NonNullable<Part['draw']> {
  return (g, b, c) => {
    limb(g, b, 2.1, 1.7, SKIN, c.light, shift, 0, 4);
    const base = shift < 0 ? B[3]! : B[5]!;
    const tip = shift < 0 ? BL[2]! : BL[3]!;
    for (const [side, len] of [[2.2, 9], [0.4, 10], [-1.4, 9]] as const) {
      const [x0, y0] = rd(along(b, 3, side * 0.7));
      const [x1, y1] = rd(along(b, 3 + len * 0.6, side));
      const [x2, y2] = rd(along(b, 3 + len, side + 1.6));
      g.line(x0, y0, x1, y1, base);
      g.line(x1, y1, x2, y2, tip);
      g.plot(x0, y0, shift < 0 ? F[1]! : F[2]!);
      // still wet: a bead of red on the hook of each claw
      if (shift === 0) g.plot(x2, y2, side > 1 ? BL[7]! : BL[6]!);
    }
  };
}

function foot(shift: number): NonNullable<Part['draw']> {
  return (g, b, c) => {
    limb(g, b, 1.9, 1.4, SKIN, c.light, shift, -2, b.len + 1);
    for (const side of [0.8, -0.8]) {
      const [x, y] = rd(along(b, b.len + 3, side));
      g.plot(x, y, shift < 0 ? B[3]! : B[5]!);
    }
  };
}

function shroud(g: PixelBuffer, ctx: RigContext): void {
  // what is left of a winding sheet, knotted round the hips
  const pel = ctx.xf.pelvis!;
  const thF = ctx.xf.thighF!;
  const sway = osc(stepTime(ctx.t, 8), 1300, 1.2, 0.3);
  const [kx, ky] = along(thF, 9, 3);
  const P = (x: number, y: number) => pt(pel, x, y);
  const pts: [number, number][] = [P(-7, -3), P(6, -2), [kx + 2, ky - 1], [kx, ky + 4], [kx - 4, ky + 1], [kx - 7 + sway, ky + 7], [kx - 11 + sway, ky + 2], P(-8, 8)];
  const bottom = Math.max(...pts.map((p) => p[1]));
  g.fillPolygon(pts, ragFill(Math.round(pel.x0), Math.round(pel.y0) - 3, bottom, [S[3]!, S[5]!, S[6]!, S[7]!], 3, 6));
  g.line(...rd(P(-7, -2)), ...rd(P(6, -1)), S[3]!);
}

const skin = (shift: number, r0: number, r1: number, from = 0): NonNullable<Part['draw']> => (g, b, c) => {
  limb(g, b, r0, r1, SKIN, c.light, shift, from, b.len);
  // a wet glint along the lit side of the near limbs
  if (shift === 0) {
    const [x, y] = rd(along(b, b.len * 0.35, c.light[0] < 0 ? -r0 * 0.6 : r0 * 0.6));
    g.plot(x, y, F[5]!);
  }
};

const parts: Part[] = [
  { id: 'armB', bone: 'armB', z: 4, draw: skin(-1, 2.6, 2.0) },
  { id: 'foreB', bone: 'foreB', z: 5, draw: skin(-1, 2.0, 1.6) },
  { id: 'handB', bone: 'handB', z: 6, draw: hand(-1) },
  { id: 'thighB', bone: 'thighB', z: 7, draw: skin(-1, 3.4, 2.5) },
  { id: 'shinB', bone: 'shinB', z: 8, draw: skin(-1, 2.4, 1.7) },
  { id: 'footB', bone: 'footB', z: 8, draw: foot(-1) },
  { id: 'neck', bone: 'neck', z: 9, draw: skin(0, 3, 2.6, -2) },
  { id: 'body', bone: 'torso', z: 10, draw: (g, _b, c) => body(g, c) },
  { id: 'thighF', bone: 'thighF', z: 12, draw: skin(0, 3.8, 2.8) },
  { id: 'shinF', bone: 'shinF', z: 13, draw: skin(0, 2.7, 1.9) },
  { id: 'footF', bone: 'footF', z: 13, draw: foot(0) },
  { id: 'shroud', bone: 'pelvis', z: 14, draw: (g, _b, c) => shroud(g, c) },
  { id: 'jaw', bone: 'jaw', z: 19, sprite: { buf: JAW, pivot: [0, 0] } },
  {
    // the gullet behind the teeth when the mouth gapes, and a string of drool
    id: 'gullet', bone: 'jaw', z: 18,
    draw: (g, b, c) => {
      const open = b.delta - c.xf.head!.delta;
      if (Math.abs(open) > 0.25) {
        const h = c.xf.head!;
        g.fillPolygon([pt(h, 5, -1), pt(h, 12, -1), [b.x1 - 1, b.y1], [b.x0 + 1, b.y0 + 1]], BL[1]!);
        g.plot(...rd(pt(h, 7, 0)), BL[3]!);
        g.plot(...rd(pt(h, 10, 0)), BL[7]!);
      }
      const d = Math.floor(stepTime(c.t, 8) / 125) % 12;
      if (d < 7) {
        const [x, y] = rd([b.x1 - 2, b.y1 + 2]);
        for (let i = 0; i < Math.min(4, d + 1); i++) g.plot(x, y + i, i === Math.min(3, d) ? S[9]! : S[7]!);
      }
    },
  },
  { id: 'head', bone: 'head', z: 20, sprite: { buf: HEAD, pivot: HEAD_PIVOT } },
  { id: 'armF', bone: 'armF', z: 30, draw: skin(0, 2.9, 2.2) },
  { id: 'foreF', bone: 'foreF', z: 31, draw: skin(0, 2.2, 1.7) },
  { id: 'handF', bone: 'handF', z: 32, draw: hand(0) },
];

const RIG: RigDef = {
  skeleton: SKEL,
  parts,
  stumps: { '*': fleshStumpOf(1, BL, 4), head: fleshStumpOf(2, BL, 4) },
  stumpZ: 29,
};

const GHOUL: HStyle = {
  sk: SKEL,
  trunk: { pelvis: 0.3, torso: 0.72, neck: -0.55, head: -0.35, handF: 0.5, handB: 0.5 },
  limbs: { armF: 0.5, foreF: 0.35, armB: 0.3, foreB: 0.6, weaponF: FWD, weaponB: FWD, thighF: 0.85, shinF: -0.45, footF: 1.5, thighB: 0.1, shinB: -0.55, footB: 1.52 },
  breath: 1100,
  hip: 32,
};

/** The near claw rakes down across the face, the far one follows through low. */
function clawAnim(st: HStyle, duration = 600): HAnim {
  return clip(
    st,
    [
      { at: 0 },
      { at: 0.28, ease: ease.out, trunk: { torso: -0.5, head: 0.25, jaw: -0.5, pelvis: -0.1 }, limbs: { armF: 2.6, foreF: 3.3, armB: -0.3, foreB: 0.5, thighF: 0.6, shinF: -0.6 }, root: [-4, 0] },
      { at: 0.42, ease: ease.in, trunk: { torso: 0.2, head: -0.1, jaw: -0.8 }, limbs: { armF: 1.35, foreF: 1.0, armB: 0.9, foreB: 1.7, thighF: 1.0, shinF: -0.2, thighB: -0.4, shinB: -0.5 }, root: [9, 0] },
      { at: 0.58, ease: ease.out, trunk: { torso: 0.3, jaw: -0.4 }, limbs: { armF: 0.3, foreF: 1.0, armB: 1.45, foreB: 1.2, thighF: 1.0, shinF: -0.2, thighB: -0.4, shinB: -0.5 }, root: [10, 0] },
      { at: 0.72, ease: ease.out, trunk: { torso: 0.3, jaw: -0.2 }, limbs: { armF: 0.3, foreF: 0.9, armB: 0.7, foreB: 0.5, thighF: 0.95, shinF: -0.25, thighB: -0.35, shinB: -0.5 }, root: [9, 0] },
      { at: 1, ease: ease.inOut },
    ],
    { duration, marks: { impact: 0.42, impact2: 0.58 }, smear: { bone: 'handF', from: 9, to: 13, start: 0.42, end: 0.58 }, swapArm: true },
  );
}

/** Crouch, spring, and the jaw closes on whatever is soft. */
function biteAnim(st: HStyle, duration = 660): HAnim {
  return clip(
    st,
    [
      { at: 0 },
      { at: 0.3, ease: ease.out, trunk: { torso: 0.15, neck: -0.2, head: -0.3, jaw: -1.0, pelvis: 0.1 }, limbs: { armF: -0.5, foreF: 0.3, armB: -0.7, foreB: 0.1, thighF: 1.15, shinF: -0.75, thighB: 0.5, shinB: -0.9 }, root: [-5, 0] },
      { at: 0.46, ease: ease.in, trunk: { torso: 0.1, neck: 0.25, head: 0.15, jaw: -1.2, pelvis: 0.05 }, limbs: { armF: 1.5, foreF: 1.3, armB: 1.3, foreB: 1.6, thighF: 0.5, shinF: 0.2, thighB: -0.7, shinB: -0.5 }, root: [14, -5] },
      { at: 0.54, ease: ease.linear, trunk: { torso: 0.15, neck: 0.3, head: 0.3, jaw: 0, pelvis: 0.05 }, limbs: { armF: 1.3, foreF: 1.0, armB: 1.2, foreB: 1.2, thighF: 0.6, shinF: 0, thighB: -0.6, shinB: -0.6 }, root: [15, -2] },
      // worrying the bite: the head shakes
      { at: 0.66, ease: ease.linear, trunk: { torso: 0.1, neck: 0.1, head: 0.05, jaw: -0.1 }, limbs: { armF: 1.2, foreF: 0.9, armB: 1.1, foreB: 1.1, thighF: 0.95, shinF: -0.3, thighB: -0.4, shinB: -0.6 }, root: [14, 0] },
      { at: 0.76, ease: ease.linear, trunk: { torso: 0.18, neck: 0.3, head: 0.3, jaw: -0.05 }, limbs: { armF: 1.2, foreF: 0.9, armB: 1.1, foreB: 1.1, thighF: 0.95, shinF: -0.3, thighB: -0.4, shinB: -0.6 }, root: [13, 0] },
      { at: 1, ease: ease.inOut },
    ],
    { duration, marks: { impact: 0.54 } },
  );
}

/** Howl: rears up off its knuckles, head back, the jaw unhinged; holds the note, trembling. */
function howlAnim(st: HStyle, duration = 900): HAnim {
  return clip(
    st,
    [
      { at: 0 },
      { at: 0.18, ease: ease.out, trunk: { torso: 0.15, head: 0.2, jaw: -0.2 }, limbs: { armF: 0.2, foreF: 0.1, armB: 0.1, foreB: 0.2 }, root: [0, 0] },
      { at: 0.36, ease: ease.out, trunk: { torso: -0.6, pelvis: -0.2, neck: -0.3, head: -0.55, jaw: -1.3 }, limbs: { armF: -0.6, foreF: -0.1, armB: -0.9, foreB: -0.3, thighF: 0.55, shinF: -0.3, thighB: -0.1, shinB: -0.35 }, root: [-1, 0] },
      { at: 0.74, ease: ease.linear, trunk: { torso: -0.64, pelvis: -0.2, neck: -0.3, head: -0.6, jaw: -1.35 }, limbs: { armF: -0.7, foreF: -0.2, armB: -1.0, foreB: -0.4, thighF: 0.55, shinF: -0.3, thighB: -0.1, shinB: -0.35 }, root: [-1, 0] },
      { at: 1, ease: ease.inOut },
    ],
    {
      duration,
      marks: { impact: 0.36 },
      layer: (t) => (t > duration * 0.36 && t < duration * 0.74 ? { angles: { head: Math.floor(t / 70) % 2 ? 0.05 : -0.05, jaw: Math.floor(t / 70) % 2 ? -0.08 : 0 } } : {}),
    },
  );
}

const twitch = (t: number): number => (Math.floor(t / 125) % 19 === 0 ? 0.25 : 0);

export const ghoul: CreatureModel = {
  id: 'ghoul',
  w: 216,
  h: 128,
  origin: [108, 120],
  sheetStep: 110,
  anchorBone: { head: 'head', eye: 'head', mouth: 'head', hand: 'handF', weapon: 'weaponF', offhand: 'handB', muzzle: 'handF' },
  rig: RIG,
  partBone: { head: 'head', armR: 'armF', armL: 'armB', legR: 'thighF', legL: 'thighB' },
  parts: ['head', 'armL', 'armR', 'legL', 'legR'],
  severable: ['head', 'armL', 'armR', 'legL', 'legR'],
  anims: finishAnims(GHOUL, {
    idle: idleAnim(GHOUL, (t) => ({ head: twitch(t), jaw: -0.25 + 0.15 * Math.sin(t / 180) + twitch(t), neck: -twitch(t) * 0.5 }), 1.6),
    ...stockAnims(GHOUL, {
      walk: { period: 620, stride: 0.55, lean: 0.04, armSwing: 0.3, lift: 2 },
      recoil: 0.8,
      // arms that long go to the floor: it catches itself on its knuckles
      staggerLimbs: { armF: 0.85, foreF: 1.25, armB: 0.7, foreB: 1.15 },
      death: { trunk: { jaw: -1.0, head: -0.5 }, arms: { armF: FWD + 0.25, foreF: FWD - 0.2, armB: FWD - 0.1, foreB: FWD + 0.3 }, lie: 5 },
    }),
    claw: clawAnim(GHOUL),
    bite: biteAnim(GHOUL),
    shriek: howlAnim(GHOUL),
  }),
  emissive: [T[7]!],
  blood: 'undead',
  anchors: (xf) => ({
    head: [xf.head!.x0 + 5, xf.head!.y0 - 5],
    mouth: [xf.jaw!.x1, xf.jaw!.y1],
    chest: [(xf.torso!.x0 + xf.torso!.x1) / 2, (xf.torso!.y0 + xf.torso!.y1) / 2],
    hand: [xf.handF!.x1, xf.handF!.y1],
    offhand: [xf.handB!.x1, xf.handB!.y1],
    feet: [xf.pelvis!.x0, 0],
    top: [xf.torso!.x1, xf.torso!.y1 - 8],
  }),
  gibPose: key(GHOUL, { abs: true, trunk: { jaw: -0.6 }, limbs: { foreF: 0.2, foreB: 0.2, footF: FWD, footB: FWD } }),
  slots: 1,
  height: 74,
};
