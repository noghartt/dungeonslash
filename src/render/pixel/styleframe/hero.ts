// Style-frame hero: the Hunter (tricorn, long coat, shoulder cape, blood-red mask, saw-cleaver, flintlock,
// belt lantern). Reference for art-actors: every hero/equipment visual must match this density, palette use and
// motion. ~72 px from boots to hat.

import { PixelBuffer } from '../buffer';
import { tone, type Material } from '../materials';
import { PAL } from '../palette';
import { parseSprite } from '../sprite';
import { addPoses, clipProgress, drawSmearTrail, ease, osc, renderRig, sampleClip, stepTime, type Clip, type Part, type Pose, type RigContext, type RigDef } from '../rig';
import { humanoidSkeleton, HERO_PROPORTIONS } from './humanoid';
import { along, drawBlade, limb, pt } from './parts';
import { hash3 } from '../prng';

const S = PAL.stone;
const R = PAL.rust;
const BL = PAL.blood;
const ST = PAL.steel;
const G = PAL.gold;
const F = PAL.flesh;

/** Polygon coordinates below were authored for a 60 px figure; K scales them to the 72 px standard. */
const K = 1.2;

const COAT: Material = { ramp: 'rust', base: 3, shadow: 1, light: 1 };
const TROUSERS: Material = { ramp: 'stone', base: 3, shadow: 1, light: 1 };
const BOOT: Material = { ramp: 'rust', base: 2, shadow: 1, light: 2, specular: true };
const GLOVE: Material = { ramp: 'rust', base: 1, shadow: 1, light: 1 };
const SLEEVE: Material = { ramp: 'rust', base: 3, shadow: 1, light: 1 };

export const HERO_SKELETON = humanoidSkeleton(HERO_PROPORTIONS, [
  { name: 'lantern', parent: 'pelvis', offset: [5, 2], len: 6, angle: 0 },
]);

// Head: tricorn with upturned brim, face in the brim's shadow (one eye catching light), mask over mouth and
// chin. Pivot = neck joint. Lit from the top so it reads the same flipped.
const HEAD = parseSprite(
  `
  ........lll........
  ......lhhhhhl......
  .....hhhhhhhhh.....
  ....hhhhhhhhhhh....
  ....hhhhhhhhhhh....
  l..hbbbbbbbbbbbh..l
  hl.hbbbbbbbbbbbh.lh
  hhhhhhhhhhhhhhhhhhh
  .HHBBBBBBBBBBBBBBH.
  ....kkkkdddffFFf...
  ....kkkkddffeFFFf..
  ....kkkkdddffFFF...
  ....kkkdddsssSSSs..
  .....kksssssSSSSs..
  .....sssssssssSs...
  ......sssssssss....
  .......ssssss......
  `,
  {
    h: S[3]!, l: S[5]!, H: S[2]!, B: S[1]!, b: R[3]!, d: F[0]!, k: S[1]!, f: F[2]!, F: F[3]!,
    e: PAL.bone[7]!, s: BL[2]!, S: BL[3]!,
  },
);
const HEAD_PIVOT: [number, number] = [9, 16];

// Flintlock pistol, pointing forward along weaponB. Pivot = grip.
const PISTOL = parseSprite(
  `
  ......nSSSSSSSSs
  .gwwwwWsssssssss
  .wWwg...........
  .wWw............
  .ww.............
  `,
  { n: ST[6]!, S: ST[5]!, s: ST[3]!, g: G[4]!, w: R[4]!, W: R[5]! },
);

const r2 = (p: readonly [number, number]): [number, number] => [Math.round(p[0]), Math.round(p[1])];

function coatSkirt(g: PixelBuffer, ctx: RigContext): void {
  const { xf, t } = ctx;
  const pel = xf.pelvis!;
  const thF = xf.thighF!;
  const shF = xf.shinF!;
  const shB = xf.shinB!;
  const sway = osc(stepTime(t, 10), 1700, 1.2, 0.6);
  const sway2 = osc(stepTime(t, 10), 1300, 1, 2.1);
  const P = (x: number, y: number) => pt(pel, x * K, y * K);
  const [kfx, kfy] = along(shF, 4, 0);
  const [kbx, kby] = along(shB, 6, 0);
  const waistB = P(-5, 0);
  const waistF = P(5, 0);
  const hip = P(-6, 5);
  const front = along(thF, 7, 4.2);
  const pts: [number, number][] = [
    waistB,
    waistF,
    [Math.max(waistF[0] + 1, front[0]), front[1]],
    [kfx + 4, kfy + 1],
    [kfx - 1, kfy + 3 + sway2 * 0.5],
    [(kfx + kbx) / 2 - 2, Math.max(kfy, kby) + 4],
    [kbx - 6 + sway, kby + 5],
    [kbx - 10 + sway, kby + 1],
    [hip[0] - 3, hip[1] + 5],
    hip,
  ];
  const minY = Math.min(...pts.map((p) => p[1]));
  const maxY = Math.max(...pts.map((p) => p[1]));
  const ox = Math.round(pel.x0);
  g.fillPolygon(pts, (x, y) => {
    const v = (y - minY) / Math.max(1, maxY - minY);
    // tattered hem: notches along the bottom
    if (y > maxY - 3 && hash3(x - ox, 3, 77) % 4 === 0) return 0;
    // long folds radiating from the belt
    const fold = (x - ox + 40 + Math.floor((y - minY) / 7)) % 6;
    if (fold === 0 && v > 0.2) return R[1]!;
    if (fold === 1 && v > 0.25) return R[2]!;
    if (fold === 3 && v > 0.35 && v < 0.85) return R[4]!;
    return tone(COAT, 0.3 - v * 0.9, x, y);
  });
  // lit front edge of the coat
  g.line(...r2(waistF), Math.round(kfx + 4), Math.round(kfy), R[4]!);
}

function coatTorso(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.torso!;
  const P = (x: number, y: number) => pt(b, x * K, y * K);
  const body = [P(-6, 2), P(5, 2), P(6, -4), P(5, -10), P(3, -14), P(-2, -15), P(-6, -13), P(-7, -6)];
  g.fillPolygon(body, (x, y) => tone(COAT, (b.x0 - x) * 0.12 + 0.15, x, y));
  // dark waistcoat showing between the lapels
  g.fillPolygon([P(2, -13), P(5.5, -11), P(5.5, -3), P(3, -5)], S[2]!);
  g.line(...r2(P(2, -13)), ...r2(P(3, -4)), R[4]!);
  // bandolier: back shoulder to front hip, silver cartridges
  const a = P(-4, -13);
  const z = P(5, 0);
  g.line(...r2(a), ...r2(z), R[4]!);
  g.line(...r2([a[0], a[1] + 1]), ...r2([z[0], z[1] + 1]), R[1]!);
  for (let i = 1; i < 5; i++) {
    const x = a[0] + ((z[0] - a[0]) * i) / 5;
    const y = a[1] + ((z[1] - a[1]) * i) / 5;
    g.plot(Math.round(x), Math.round(y), ST[7]!);
  }
  // belt with a brass buckle
  const bl = P(-6, 0);
  const br = P(5.5, 0);
  g.line(...r2(bl), ...r2(br), R[1]!);
  g.line(...r2([bl[0], bl[1] - 1]), ...r2([br[0], br[1] - 1]), R[2]!);
  const bk = P(3, -0.5);
  g.fillRect(Math.round(bk[0]), Math.round(bk[1]) - 1, 2, 3, G[4]!);
  g.plot(Math.round(bk[0]), Math.round(bk[1]) - 1, G[6]!);
}

function cape(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.torso!;
  const P = (x: number, y: number) => pt(b, x * K, y * K);
  const sway = osc(stepTime(ctx.t, 10), 1500, 0.8, 1.3);
  // short shoulder cape with a ragged hem
  const pts = [
    P(-3, -17), P(2, -17), P(5, -15), P(7, -12), P(7, -8), P(5, -7 + sway), P(3, -8), P(1, -6 + sway),
    P(-2, -7), P(-4, -5 + sway), P(-7, -7), P(-8, -10), P(-7, -14),
  ];
  const minY = Math.min(...pts.map((p) => p[1]));
  const ox = Math.round(b.x0);
  g.fillPolygon(pts, (x, y) => {
    const v = y - minY;
    if (v < 1) return S[7]!;
    if (v < 3) return S[6]!;
    const fx = x - ox;
    if ((fx === -5 || fx === 2) && v > 5) return S[2]!;
    if ((fx === -4 || fx === 3) && v > 5) return S[6]!;
    return v < 7 ? S[5]! : S[4]!;
  });
  // brass clasp at the throat
  const cl = P(3.5, -16);
  g.plot(Math.round(cl[0]), Math.round(cl[1]), G[5]!);
  g.plot(Math.round(cl[0]) + 1, Math.round(cl[1]), G[3]!);
  // mask tail fluttering behind the neck
  const n = P(-3.5, -16);
  const flap = osc(stepTime(ctx.t, 8), 900, 1.2, 0);
  g.line(Math.round(n[0]), Math.round(n[1]), Math.round(n[0] - 5), Math.round(n[1] + 5 + flap), BL[3]!);
  g.line(Math.round(n[0]), Math.round(n[1] + 1), Math.round(n[0] - 4), Math.round(n[1] + 7 + flap), BL[2]!);
}

function cleaver(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.weaponF!;
  // grip and pommel
  const [hx0, hy0] = along(b, -3);
  const [hx1, hy1] = along(b, 4);
  g.line(Math.round(hx0), Math.round(hy0), Math.round(hx1), Math.round(hy1), R[3]!);
  const [px, py] = along(b, -3);
  g.plot(Math.round(px), Math.round(py), ST[5]!);
  // hinge
  const [gx, gy] = along(b, 5);
  g.fillRect(Math.round(gx) - 1, Math.round(gy) - 1, 3, 3, ST[3]!);
  g.plot(Math.round(gx), Math.round(gy), ST[6]!);
  // saw-cleaver blade: cutting edge on the underside, saw teeth on the spine, blood toward the tip
  drawBlade(g, b, {
    from: 5,
    to: b.len,
    width: (t) => 1.8 + t * 1.0,
    edgeSide: -1,
    teeth: 1,
    blood: 0.32,
    seed: 3,
  });
}

function lantern(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.lantern!;
  const [x0, y0] = along(b, 0);
  const [x1, y1] = along(b, 3);
  g.line(Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1), ST[4]!);
  const cx = Math.round(x1);
  const cy = Math.round(y1);
  g.fillRect(cx - 2, cy, 5, 1, G[2]!);
  g.plot(cx, cy - 1, G[3]!);
  g.fillRect(cx - 2, cy + 1, 5, 4, G[6]!);
  g.plot(cx - 1, cy + 2, G[7]!);
  g.plot(cx, cy + 2, G[7]!);
  g.vline(cx - 2, cy + 1, cy + 4, G[3]!);
  g.vline(cx + 2, cy + 1, cy + 4, G[2]!);
  g.fillRect(cx - 2, cy + 5, 5, 1, G[2]!);
}

const parts: Part[] = [
  // far side, one step darker
  { id: 'pistol', bone: 'weaponB', z: 4, sprite: { buf: PISTOL, pivot: [2, 1] } },
  { id: 'armB', bone: 'armB', z: 5, draw: (g, b, c) => limb(g, b, 2.6, 2.3, SLEEVE, c.light, -1) },
  { id: 'foreB', bone: 'foreB', z: 6, draw: (g, b, c) => limb(g, b, 2.3, 1.9, SLEEVE, c.light, -1) },
  { id: 'handB', bone: 'handB', z: 7, draw: (g, b, c) => limb(g, b, 1.9, 1.6, GLOVE, c.light, 0, 0, 3) },
  { id: 'thighB', bone: 'thighB', z: 8, draw: (g, b, c) => limb(g, b, 3.1, 2.5, TROUSERS, c.light, -1) },
  { id: 'shinB', bone: 'shinB', z: 9, draw: (g, b, c) => limb(g, b, 2.8, 2.3, BOOT, c.light, -1, 1) },
  { id: 'footB', bone: 'footB', z: 9, draw: (g, b, c) => limb(g, b, 2.1, 1.8, BOOT, c.light, -1, -1, b.len) },
  // near leg (thigh mostly under the coat)
  { id: 'thighF', bone: 'thighF', z: 10, draw: (g, b, c) => limb(g, b, 3.2, 2.6, TROUSERS, c.light) },
  {
    id: 'shinF', bone: 'shinF', z: 13, draw: (g, b, c) => {
      limb(g, b, 2.9, 2.4, BOOT, c.light, 0, 1);
      // folded boot top + buckle
      const [x, y] = along(b, 3);
      g.line(Math.round(x) - 3, Math.round(y), Math.round(x) + 3, Math.round(y), R[4]!);
      g.line(Math.round(x) - 3, Math.round(y) + 1, Math.round(x) + 3, Math.round(y) + 1, R[1]!);
      const [bx, by] = along(b, 9, 1);
      g.plot(Math.round(bx), Math.round(by), ST[6]!);
    },
  },
  { id: 'footF', bone: 'footF', z: 13, draw: (g, b, c) => limb(g, b, 2.2, 1.8, BOOT, c.light, 0, -1, b.len) },
  { id: 'skirt', bone: 'pelvis', z: 12, draw: (g, _b, c) => coatSkirt(g, c) },
  { id: 'torso', bone: 'torso', z: 20, draw: (g, _b, c) => coatTorso(g, c) },
  { id: 'lantern', bone: 'lantern', z: 22, draw: (g, _b, c) => lantern(g, c) },
  { id: 'head', bone: 'head', z: 30, sprite: { buf: HEAD, pivot: HEAD_PIVOT } },
  { id: 'cape', bone: 'torso', z: 32, draw: (g, _b, c) => cape(g, c) },
  // near arm and weapon on top
  { id: 'cleaver', bone: 'weaponF', z: 38, draw: (g, _b, c) => cleaver(g, c) },
  { id: 'armF', bone: 'armF', z: 40, draw: (g, b, c) => limb(g, b, 2.8, 2.5, SLEEVE, c.light) },
  {
    id: 'foreF', bone: 'foreF', z: 41, draw: (g, b, c) => {
      limb(g, b, 2.5, 2.1, SLEEVE, c.light);
      // turned-back cuff
      const [x, y] = along(b, b.len - 1.5);
      g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 2, R[4]!);
    },
  },
  { id: 'handF', bone: 'handF', z: 42, draw: (g, b, c) => limb(g, b, 2.2, 1.8, GLOVE, c.light, 0, 0, 3) },
];

export const HERO_RIG: RigDef = { skeleton: HERO_SKELETON, parts };

/** Palette colours that glow (left unlit by the light map): the lantern glass. */
export const HERO_EMISSIVE = [G[6]!, G[7]!];

// ---- poses and clips ------------------------------------------------------------------------------------------

/** Combat stance: front foot forward, knees soft, cleaver low and forward, pistol held back. */
export const HERO_STANCE: Pose = {
  angles: {
    torso: 0.1,
    head: -0.1,
    thighF: 0.38,
    shinF: -0.3,
    footF: -0.08,
    thighB: -0.3,
    shinB: 0.05,
    footB: 0.25,
    armF: 0.25,
    foreF: 0.7,
    weaponF: -1.17,
    armB: -0.35,
    foreB: 0.7,
    weaponB: -0.4,
    lantern: -0.1,
  },
  root: [0, 1],
};

export function heroIdlePose(tMs: number): Pose {
  const t = stepTime(tMs, 8);
  const breath = osc(t, 1600, 1);
  return addPoses(HERO_STANCE, {
    root: [0, breath > 0.3 ? 1 : 0],
    angles: {
      torso: osc(t, 1600, 0.035),
      head: osc(t, 1600, -0.03, 0.4),
      armF: osc(t, 1600, 0.05, 0.3),
      foreF: osc(t, 1600, 0.06, 0.5),
      weaponF: osc(t, 1600, -0.06, 0.7),
      armB: osc(t, 1600, -0.04, 0.2),
      lantern: osc(t, 1100, 0.18, 0.1),
    },
  });
}

/** Overhead cleaver chop: wind-up, snap, follow-through, recover. Mark `impact` at 0.42. */
export const HERO_ATTACK: Clip = {
  duration: 1000,
  loop: false,
  fps: 12,
  marks: { impact: 0.42, smearStart: 0.3 },
  keys: [
    { at: 0, pose: HERO_STANCE },
    {
      at: 0.28,
      ease: ease.out,
      pose: {
        root: [-2, 1],
        angles: {
          torso: -0.12, head: 0.05, thighF: 0.3, shinF: -0.25, thighB: -0.25, shinB: 0.1, footB: 0.25,
          armF: 3.4, foreF: 0.9, weaponF: 0.6, armB: -0.7, foreB: 0.5, weaponB: -0.2, lantern: 0.3,
        },
      },
    },
    {
      at: 0.42,
      ease: ease.in,
      pose: {
        root: [6, 3],
        angles: {
          torso: 0.42, head: -0.25, thighF: 0.7, shinF: -0.75, footF: 0.05, thighB: -0.55, shinB: 0.2, footB: 0.4,
          armF: 1.5, foreF: 0.1, weaponF: -1.05, armB: -0.9, foreB: 0.4, weaponB: -0.3, lantern: -0.35,
        },
      },
    },
    {
      at: 0.6,
      ease: ease.out,
      pose: {
        root: [7, 3],
        angles: {
          torso: 0.5, head: -0.25, thighF: 0.72, shinF: -0.78, thighB: -0.55, shinB: 0.2, footB: 0.4,
          armF: 0.75, foreF: 0.05, weaponF: -0.97, armB: -0.8, foreB: 0.4, lantern: -0.5,
        },
      },
    },
    { at: 1, ease: ease.inOut, pose: HERO_STANCE },
  ],
};

export const HERO_SIZE = { w: 112, h: 96, origin: [48, 92] as const };

/** Pose of the hero for an animation at time t (attack loops every 1.6 s). */
export function heroPose(anim: 'idle' | 'attack', tMs: number): Pose {
  return anim === 'idle' ? heroIdlePose(tMs) : sampleClip(HERO_ATTACK, tMs % 1600);
}

/** Render the hero at time t: `idle` or `attack`. */
export function renderHero(anim: 'idle' | 'attack', tMs: number, opts: { flash?: number } = {}): PixelBuffer {
  const pose = heroPose(anim, tMs);
  const buf = renderRig(HERO_RIG, pose, { w: HERO_SIZE.w, h: HERO_SIZE.h, origin: HERO_SIZE.origin, t: tMs, flash: opts.flash });
  if (anim === 'attack') {
    const clipT = tMs % 1600;
    const p = clipProgress(HERO_ATTACK, clipT);
    // smear only during the strike, sampled from the unstepped clip so the arc is smooth
    if (p >= 0.3 && p <= 0.52) {
      const smooth = { ...HERO_ATTACK, fps: 0 };
      drawSmearTrail(buf, HERO_SKELETON, (t) => sampleClip(smooth, t), Math.floor(clipT / (1000 / 12)) * (1000 / 12), {
        bone: 'weaponF',
        from: HERO_PROPORTIONS.weaponLen * 0.55,
        to: HERO_PROPORTIONS.weaponLen + 1,
        spanMs: 90,
        colors: [PAL.steel[3]!, PAL.steel[5]!, PAL.bone[6]!],
        origin: HERO_SIZE.origin,
      });
    }
  }
  return buf;
}
