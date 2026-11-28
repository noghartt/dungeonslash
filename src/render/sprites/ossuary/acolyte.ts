// crypt_acolyte: a living man who chose this place. Cowled robe the colour of the dark he works in, a blood-red
// stole stitched with bone, a garland of finger bones at the belt; a fat grave candle (or a censer) in the far
// hand, the near hand bare for the casting. ~90 px. Variants: 0 candle, 1 censer.
//
// Sim parts -> bones: head (hooded head) -> head, armR (casting hand) -> armF, armL -> armB (the light goes with
// it), legR -> thighF, legL -> thighB.

import type { PixelBuffer } from '../../pixel/buffer';
import { LIGHT } from '../../pixel/light';
import type { Material } from '../../pixel/materials';
import { tone } from '../../pixel/materials';
import { INK } from '../../pixel/palette';
import { hash3 } from '../../pixel/prng';
import { ease, osc, stepTime, type Part, type RigContext, type RigDef } from '../../pixel/rig';
import { parseSprite } from '../../pixel/sprite';
import { HERO_PROPORTIONS, humanoidSkeleton } from '../../pixel/styleframe/humanoid';
import { B, BL, F, G, R, S, SK, ST, V, along, fleshStumpOf, glowDot, limb, local, num, pt, rd, str } from './kit/draw';
import { FWD, clip, finishAnims, idleAnim, key, stockAnims, type HAnim, type HStyle } from './kit/humanoid';
import type { CreatureModel } from './kit/model';

const SKEL = humanoidSkeleton({ ...HERO_PROPORTIONS, weaponLen: 8, weaponAngle: FWD });

// violet-black wool: it stays cloth under firelight (grey `stone` cloth would take the limestone hop of lit masonry)
const ROBE: Material = { ramp: 'violet', base: 1, shadow: 1, light: 1, soft: true };
const SLEEVE: Material = { ramp: 'violet', base: 1, shadow: 1, light: 1 };
const SKIN: Material = { ramp: 'flesh', base: 3, shadow: 1, light: 1 };

// Deep cowl facing right: the face is a hole with a chin in it. Pivot = the neck joint.
const HOOD = parseSprite(
  `
  .......hHHHh.......
  .....hHHHHHHHh.....
  ....hHHLHHHHHHh....
  ...hHHLHHHHHHHHh...
  ..hHHLHHHHHHkkkHh..
  ..hHHHHHHHHkxxxkHh.
  .hHHHHHHHHkxxxexkH.
  .hHHHHHHHkkxxxxxfh.
  .hHHHHHHHkxxxxffFh.
  .dhHHHHHHkkxffmfF..
  .dhhHHHHHhkkfffF...
  ..dhhHHHHHhkkff....
  ..ddhhHHHHhhhk.....
  ...ddhhhhhhhd......
  `,
  { H: V[1]!, h: V[1]!, L: V[2]!, d: V[0]!, k: V[0]!, x: INK, e: B[6]!, f: F[3]!, F: F[4]!, m: F[1]! },
);
const HOOD_PIVOT: [number, number] = [8, 13];

function skirt(g: PixelBuffer, ctx: RigContext): void {
  const { xf, t } = ctx;
  const pel = xf.pelvis!;
  const shF = xf.shinF!;
  const shB = xf.shinB!;
  const thF = xf.thighF!;
  const gone = ctx.state.hidden instanceof Set ? (ctx.state.hidden as Set<string>) : new Set<string>();
  const sway = osc(stepTime(t, 8), 1900, 1.4, 0.6);
  const P = (x: number, y: number) => pt(pel, x, y);
  // the hem follows whichever shins are still there; a missing leg lets the cloth hang straight
  const hemF: [number, number] = gone.has('thighF') ? [pel.x0 + 5, pel.y0 + 30] : along(shF, 12, 0);
  const hemB: [number, number] = gone.has('thighB') ? [pel.x0 - 5, pel.y0 + 30] : along(shB, 13, 0);
  const front = gone.has('thighF') ? P(7, 12) : along(thF, 12, 6);
  const pts: [number, number][] = [
    P(-7, -2),
    P(7, -2),
    [Math.max(pel.x0 + 7, front[0]), front[1]],
    [hemF[0] + 6, hemF[1]],
    [hemF[0] + 1, hemF[1] + 3 + sway * 0.4],
    [(hemF[0] + hemB[0]) / 2, Math.max(hemF[1], hemB[1]) + 2],
    [hemB[0] - 6 + sway, hemB[1] + 3],
    [hemB[0] - 10 + sway, hemB[1] - 2],
    P(-9, 10),
  ];
  const minY = Math.min(...pts.map((p) => p[1]));
  const maxY = Math.max(...pts.map((p) => p[1]));
  const ox = Math.round(pel.x0);
  const lit = ctx.light[0] < 0 ? -1 : 1;
  g.fillPolygon(pts, (x, y) => {
    const v = (y - minY) / Math.max(1, maxY - minY);
    // a hem dragged through grave dirt: ragged, and darker toward the floor
    if (y > maxY - 3 && hash3(x - ox, 2, 31) % 3 === 0) return 0;
    const fold = (((x - ox) * lit + 49 + Math.floor((y - minY) / 9)) % 7 + 7) % 7;
    if (fold === 0 && v > 0.1) return V[0]!;
    if (fold === 1 && v > 0.15) return V[1]!;
    if (fold === 4 && v > 0.25 && v < 0.9) return V[2]!;
    if (v > 0.86) return hash3(x, y, 3) % 2 ? R[1]! : V[0]!;
    return tone(ROBE, 0.25 - v * 0.8, x, y);
  });
  // the stole: a crimson band down the front, bone stitches
  const s0 = P(4, -2);
  const s1: [number, number] = [hemF[0] + 3, hemF[1] - 3];
  for (let i = 0; i <= 24; i++) {
    const k = i / 24;
    const x = Math.round(s0[0] + (s1[0] - s0[0]) * k);
    const y = Math.round(s0[1] + (s1[1] - s0[1]) * k);
    g.plot(x, y, BL[4]!);
    g.plot(x + 1, y, BL[3]!);
    g.plot(x - 1, y, BL[2]!);
    if (i % 5 === 2) g.plot(x, y, B[5]!);
  }
  g.plot(Math.round(s1[0]), Math.round(s1[1]) + 1, B[4]!);
  g.plot(Math.round(s1[0]) + 1, Math.round(s1[1]) + 1, B[3]!);
}

function robeTorso(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.torso!;
  const P = (x: number, y: number) => pt(b, x, y);
  const body = [P(-8, 3), P(7, 3), P(8, -6), P(7, -15), P(4, -21), P(-3, -23), P(-8, -20), P(-10, -9)];
  g.fillPolygon(body, (x, y) => {
    const [lx, ly] = local(b, x, y);
    // lit across the chest from the upper front, a hard fold under the arm
    if (lx < -6 && ly > -18) return V[0]!;
    return tone(ROBE, 0.2 + (ly < -14 ? 0.35 : 0) - (lx < -2 ? 0.5 : 0) + (lx > 4 ? 0.15 : 0), x, y);
  });
  // stole over the chest
  g.fillPolygon([P(3, -21), P(6, -20), P(7, 3), P(4, 3)], (x, y) => (hash3(x, y, 7) % 9 === 0 ? B[5]! : (x + y) % 5 === 0 ? BL[2]! : BL[4]!));
  g.line(...rd(P(3, -21)), ...rd(P(4, 3)), BL[2]!);
  // rope belt and its garland of finger bones
  g.line(...rd(P(-8, 1)), ...rd(P(7, 1)), R[4]!);
  g.line(...rd(P(-8, 2)), ...rd(P(7, 2)), R[2]!);
  const swing = Math.round(osc(stepTime(ctx.t, 8), 1500, 1));
  for (let i = 0; i < 4; i++) {
    const [x, y] = rd(P(-6 + i * 3, 3));
    g.vline(x + (i % 2 ? swing : 0), y, y + 2 + (i % 2), i % 2 ? B[4]! : B[5]!);
    g.plot(x + (i % 2 ? swing : 0), y + 3 + (i % 2), B[6]!);
  }
}

/** Bell sleeve: narrow at the shoulder, wide and dark-mouthed at the wrist. */
const sleeve = (shift: number, r0: number, r1: number): NonNullable<Part['draw']> => (g, b, c) => {
  limb(g, b, r0, r1, SLEEVE, c.light, shift, 0, b.len + 1);
};

function hand(shift: number): NonNullable<Part['draw']> {
  return (g, b, c) => {
    limb(g, b, 1.8, 1.4, SKIN, c.light, shift, 0, 4);
    // long fingers, spread
    for (const side of [1.6, 0.2, -1.2]) {
      const [x0, y0] = rd(along(b, 3, side * 0.5));
      const [x1, y1] = rd(along(b, 7, side));
      g.line(x0, y0, x1, y1, shift < 0 ? F[2]! : F[4]!);
    }
  };
}

/** The casting hand: grave-light gathers in the palm while the cast builds, flares at the release. */
function castGlow(g: PixelBuffer, ctx: RigContext): void {
  const k = num(ctx, 'cast');
  if (k <= 0.02) return;
  const b = ctx.xf.handF!;
  const [x, y] = rd(along(b, 8, 0));
  const r = k > 0.95 ? 5 : Math.max(1, Math.round(k * 4));
  glowDot(g, x, y, r, k > 0.95 ? B[7]! : V[6]!, V[5]!, V[3]!);
  // motes drawn in toward the palm
  const f = Math.floor(stepTime(ctx.t, 12) / 83);
  for (let i = 0; i < 4; i++) {
    const a = (i * 1.7 + f * 0.9) % (Math.PI * 2);
    const d = 8 - ((f + i * 2) % 5);
    if (k < 0.95) g.plot(Math.round(x + Math.cos(a) * d), Math.round(y + Math.sin(a) * d), i % 2 ? V[6]! : V[4]!);
  }
}

/** What the far hand holds: a grave candle with a live flame, or a censer breathing rot. Stays upright. */
function lightSource(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.weaponB!;
  const censer = num(ctx, 'variant') === 1;
  const down = str(ctx, 'anim') === 'dead' || Math.abs(Math.sin(b.delta)) > 0.75;
  const x = Math.round(b.x0);
  const y = Math.round(b.y0);
  const f = Math.floor(stepTime(ctx.t, 10) / 100);
  if (censer) {
    // chain and a pierced brass bulb swinging under the fist
    const sw = down ? 0 : Math.round(osc(stepTime(ctx.t, 10), 1200, 3));
    for (let i = 1; i < 9; i++) g.plot(x + Math.round((sw * i) / 9), y + i, i % 2 ? ST[4]! : ST[2]!);
    const cx = x + sw;
    const cy = y + 12;
    g.fillEllipse(cx - 3, cy - 3, 7, 7, (px, py) => (px - cx + (py - cy) < -1 ? R[6]! : px - cx + (py - cy) > 2 ? R[2]! : R[4]!));
    g.plot(cx - 1, cy, SK[6]!);
    g.plot(cx + 1, cy + 1, SK[5]!);
    g.plot(cx, cy - 4, R[5]!);
    if (!down) {
      // smoke curling up: three stippled wisps
      for (let i = 0; i < 7; i++) {
        const wx = cx + Math.round(Math.sin((f + i) * 0.9) * (1 + i * 0.4));
        const wy = cy - 5 - i * 2 - (f % 2);
        if ((i + f) % 3 !== 0) g.plot(wx, wy, i < 3 ? SK[5]! : SK[3]!);
      }
    }
    return;
  }
  if (down) {
    // dropped: the candle lies on its side, the wick smoking
    g.fillRect(x - 5, y - 1, 10, 3, B[5]!);
    g.hline(x - 5, x + 4, y + 1, B[3]!);
    g.plot(x + 5, y, S[6]!);
    return;
  }
  // a fat tallow candle in the fist: runnels of wax, the pool round the wick
  g.fillRect(x - 2, y - 9, 4, 11, B[5]!);
  g.vline(x - 2, y - 9, y + 1, ctx.light[0] < 0 ? B[6]! : B[3]!);
  g.vline(x + 1, y - 9, y + 1, ctx.light[0] < 0 ? B[3]! : B[6]!);
  g.plot(x - 1, y - 10, B[6]!);
  g.plot(x, y - 10, B[7]!);
  g.plot(x + 2, y - 6, B[5]!);
  g.plot(x + 2, y - 5, B[4]!);
  g.plot(x - 3, y - 4, B[5]!);
  // flame: three shapes at 10 fps
  const lean = [0, 1, 0, -1][f % 4]!;
  const tall = [4, 5, 4, 3][f % 4]!;
  g.plot(x, y - 11, G[4]!);
  for (let i = 0; i < tall; i++) {
    const fx = x + (i > 1 ? lean : 0);
    g.plot(fx, y - 12 - i, i === 0 ? G[7]! : i < tall - 1 ? G[6]! : G[5]!);
    if (i < 2) g.plot(fx - 1, y - 12 - i, G[5]!);
    if (i === 1) g.plot(fx + 1, y - 12 - i, G[5]!);
  }
}

const parts: Part[] = [
  { id: 'armB', bone: 'armB', z: 4, draw: sleeve(-1, 3, 3.2) },
  { id: 'foreB', bone: 'foreB', z: 5, draw: sleeve(-1, 3.2, 4) },
  { id: 'handB', bone: 'handB', z: 6, draw: hand(-1) },
  { id: 'thighB', bone: 'thighB', z: 7, draw: (g, b, c) => limb(g, b, 3, 2.4, ROBE, c.light, -2) },
  { id: 'shinB', bone: 'shinB', z: 8, draw: (g, b, c) => limb(g, b, 2.2, 1.6, SKIN, c.light, -1) },
  { id: 'footB', bone: 'footB', z: 8, draw: (g, b, c) => limb(g, b, 1.8, 1.4, SKIN, c.light, -1, -1, b.len) },
  { id: 'thighF', bone: 'thighF', z: 9, draw: (g, b, c) => limb(g, b, 3.2, 2.6, ROBE, c.light, -1) },
  { id: 'shinF', bone: 'shinF', z: 9, draw: (g, b, c) => limb(g, b, 2.4, 1.7, SKIN, c.light, 0) },
  {
    id: 'footF', bone: 'footF', z: 9, draw: (g, b, c) => {
      // bare, dirty feet bound in rags
      limb(g, b, 2, 1.5, SKIN, c.light, 0, -1, b.len + 1);
      const [x, y] = rd(along(b, 2, 0));
      g.vline(x, y - 2, y + 1, S[6]!);
      g.vline(x + 2, y - 2, y + 1, S[5]!);
    },
  },
  { id: 'skirt', bone: 'pelvis', z: 12, draw: (g, _b, c) => skirt(g, c) },
  { id: 'torso', bone: 'torso', z: 14, draw: (g, _b, c) => robeTorso(g, c) },
  { id: 'neck', bone: 'neck', z: 15, draw: (g, b, c) => limb(g, b, 2.6, 2.4, ROBE, c.light, -1, -1, b.len + 2) },
  { id: 'hood', bone: 'head', z: 20, sprite: { buf: HOOD, pivot: HOOD_PIVOT } },
  { id: 'light', bone: 'weaponB', z: 24, draw: (g, _b, c) => lightSource(g, c) },
  { id: 'armF', bone: 'armF', z: 30, draw: sleeve(0, 3.2, 3.4) },
  { id: 'foreF', bone: 'foreF', z: 31, draw: sleeve(0, 3.4, 4.4) },
  {
    id: 'cuff', bone: 'foreF', z: 31.5, draw: (g, b) => {
      // the dark mouth of the sleeve
      const [x, y] = rd(along(b, b.len + 1, 0));
      g.fillEllipse(x - 2, y - 2, 5, 5, V[0]!);
    },
  },
  { id: 'handF', bone: 'handF', z: 32, draw: hand(0) },
  { id: 'cast', bone: 'handF', z: 40, draw: (g, _b, c) => castGlow(g, c) },
];

const RIG: RigDef = { skeleton: SKEL, parts, stumps: { '*': fleshStumpOf(1, BL, 5), head: fleshStumpOf(2, BL, 5) }, stumpZ: 29 };

const ACOLYTE: HStyle = {
  sk: SKEL,
  trunk: { pelvis: 0.04, torso: 0.2, neck: -0.05, head: 0.1, handF: 0.3 },
  limbs: { armF: 0.1, foreF: 0.75, armB: 0.55, foreB: 1.75, weaponB: FWD, weaponF: FWD, thighF: 0.22, shinF: -0.1, footF: 1.5, thighB: -0.18, shinB: -0.02, footB: 1.52 },
  breath: 1700,
  hip: 42,
};

/** Draws the light back, thrusts the bare palm out; grave-light gathers and is let go. */
function castAnim(st: HStyle, duration = 920): HAnim {
  const frame = 1000 / 12;
  const rel = Math.round((0.56 * duration) / frame) * frame;
  return clip(
    st,
    [
      { at: 0 },
      { at: 0.2, ease: ease.out, trunk: { torso: -0.14, head: -0.12 }, limbs: { armF: -0.5, foreF: 0.5, armB: 0.1, foreB: 1.3 }, root: [-2, 0] },
      { at: 0.46, ease: ease.inOut, trunk: { torso: -0.2, head: -0.18 }, limbs: { armF: 2.5, foreF: 2.9, armB: -0.2, foreB: 1.0 }, root: [-2, 0] },
      { at: 0.56, ease: ease.in, trunk: { torso: 0.22, head: 0.1 }, limbs: { armF: 1.4, foreF: 1.55, armB: -0.4, foreB: 0.8, thighF: 0.42, shinF: -0.05 }, root: [5, 0] },
      { at: 0.72, ease: ease.out, trunk: { torso: 0.26, head: 0.1 }, limbs: { armF: 1.35, foreF: 1.6, armB: -0.4, foreB: 0.8, thighF: 0.42, shinF: -0.05 }, root: [5, 0] },
      { at: 1, ease: ease.inOut },
    ],
    {
      duration,
      marks: { release: 0.56 },
      state: (t) => ({ cast: t < duration * 0.15 ? 0 : t < rel ? Math.min(0.9, (t - duration * 0.15) / (rel - duration * 0.15)) : t < rel + frame * 1.5 ? 1 : Math.max(0, 0.6 - (t - rel) / 300) }),
    },
  );
}

export const cryptAcolyte: CreatureModel = {
  id: 'crypt_acolyte',
  w: 216,
  h: 128,
  origin: [108, 120],
  sheetStep: 106,
  anchorBone: { head: 'head', mouth: 'head', hand: 'handF', muzzle: 'handF', offhand: 'handB' },
  rig: RIG,
  partBone: { head: 'head', armR: 'armF', armL: 'armB', legR: 'thighF', legL: 'thighB' },
  parts: ['head', 'armL', 'armR', 'legL', 'legR'],
  severable: ['head', 'armL', 'armR', 'legL', 'legR'],
  anims: finishAnims(ACOLYTE, {
    idle: idleAnim(ACOLYTE, (t) => ({ head: 0.04 * Math.sin(t / 900), foreB: 0.03 * Math.sin(t / 500) }), 0.7),
    ...stockAnims(ACOLYTE, { walk: { period: 820, stride: 0.34, lean: 0.05, armSwing: 0.05 }, death: { arms: { armF: -1.9, foreF: -1.2, armB: -1.2, foreB: -1.9, weaponB: -FWD } } }),
    cast: castAnim(ACOLYTE),
  }),
  emissive: [G[5]!, G[6]!, G[7]!, V[5]!, V[6]!],
  blood: 'fresh',
  variants: 2,
  anchors: (xf) => ({
    head: [xf.head!.x0 + 3, xf.head!.y0 - 7],
    mouth: [xf.head!.x0 + 6, xf.head!.y0 - 3],
    chest: [(xf.torso!.x0 + xf.torso!.x1) / 2 + 2, (xf.torso!.y0 + xf.torso!.y1) / 2],
    hand: [xf.handF!.x1 + 3, xf.handF!.y1],
    muzzle: [xf.handF!.x1 + 3, xf.handF!.y1],
    offhand: [xf.weaponB!.x0, xf.weaponB!.y0 - 12],
    feet: [xf.pelvis!.x0, 0],
    top: [xf.head!.x1, xf.head!.y1 - 4],
  }),
  lights: (xf, s) => {
    if (s.gone.has('armB') || s.anim === 'dead') return [];
    const b = xf.weaponB!;
    return s.variant === 1
      ? [{ x: b.x0, y: b.y0 + 10, radius: 26, color: LIGHT.blight, intensity: 0.35, flicker: 0.15, seed: 5 }]
      : [{ x: b.x0, y: b.y0 - 13, radius: 40, color: LIGHT.candle, intensity: 0.55, flicker: 0.2, seed: 5 }];
  },
  gibPose: key(ACOLYTE, { abs: true, limbs: { foreF: 0.2, foreB: 0.2, footF: FWD, footB: FWD, weaponB: FWD } }),
  slots: 1,
  height: 90,
};
