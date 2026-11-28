// Style-frame hero: the Hunter (tricorn, long coat, shoulder cape, blood-red mask, saw-cleaver, flintlock,
// belt lantern). Reference for art-actors: every hero/equipment visual must match this density, palette use and
// motion. ~90 px from boots to hat (ART_DIRECTION.md "Scale").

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

/** Polygon coordinates below are authored for a 60 px figure; K scales them to the 90 px standard. */
const K = 1.5;

const COAT: Material = { ramp: 'rust', base: 2, shadow: 1, light: 1 };
const TROUSERS: Material = { ramp: 'stone', base: 2, shadow: 1, light: 1 };
const BOOT: Material = { ramp: 'rust', base: 1, shadow: 1, light: 2, specular: true };
const GLOVE: Material = { ramp: 'rust', base: 1, shadow: 1, light: 1 };
const SLEEVE: Material = { ramp: 'rust', base: 2, shadow: 1, light: 1 };

export const HERO_SKELETON = humanoidSkeleton(HERO_PROPORTIONS, [
  { name: 'lantern', parent: 'pelvis', offset: [7, 3], len: 7, angle: 0 },
]);

// Head (14 px skull + tricorn ~7 px): upturned brim, buckled band, face in the brim's shadow with a lit eye and
// nose, blood-red mask over mouth and chin, hair at the nape. Pivot = neck joint. Lit from the top (flip-safe).
const HEAD = parseSprite(
  `
  ..........lLLl..........
  ........lhhhhhhl........
  .......hhhhhhhhhh.......
  ......hhhhhhhhhhhh......
  ......hhhhhhhhhhhhh.....
  .....hhhhhhhhhhhhhh.....
  L....bbbbbbbbbgbbbb...L.
  hl...BBBBBBBBBBBBBB..lh.
  hhllhhhhhhhhhhhhhhhllhhL
  .hhhhhhhhhhhhhhhhhhhhhh.
  ..uuuuuuuuuuuuuuuuuuuu..
  .....KKkkkkkddddffFF....
  .....KkkkkkdddfpeFFG....
  .....KkkkkddffffFFFFF...
  .....KkkkddsssssSSSST...
  ......KkkdsmssssSSSST...
  ......KkdssmsssssSSST...
  .......dsssmssssSST.....
  ........ssssmsssST......
  .........sssssss........
  ..........mssm..........
  `,
  {
    h: S[4]!, l: S[5]!, L: S[6]!, H: S[3]!, B: R[2]!, b: R[4]!, g: G[5]!, u: S[1]!, K: S[1]!, k: S[2]!,
    d: F[1]!, f: F[2]!, F: F[3]!, G: F[4]!, p: S[1]!, e: PAL.bone[7]!,
    s: BL[3]!, S: BL[4]!, m: BL[2]!, T: BL[5]!,
  },
);
const HEAD_PIVOT: [number, number] = [12, 20];

// Flintlock pistol, pointing forward along weaponB. Pivot = grip.
const PISTOL = parseSprite(
  `
  ........nSSSSSSSSSSs
  ..gG...nssssssssssss
  .gwwwwWWdddd........
  .wWWwg..............
  .wWWw...............
  .wWw................
  .ww.................
  `,
  { n: ST[7]!, S: ST[5]!, s: ST[3]!, d: ST[2]!, g: G[3]!, G: G[5]!, w: R[4]!, W: R[5]! },
);

const r2 = (p: readonly [number, number]): [number, number] => [Math.round(p[0]), Math.round(p[1])];

function coatSkirt(g: PixelBuffer, ctx: RigContext): void {
  const { xf, t } = ctx;
  const pel = xf.pelvis!;
  const thF = xf.thighF!;
  const shF = xf.shinF!;
  const shB = xf.shinB!;
  const sway = osc(stepTime(t, 10), 1700, 1.5, 0.6);
  const sway2 = osc(stepTime(t, 10), 1300, 1.2, 2.1);
  const P = (x: number, y: number) => pt(pel, x * K, y * K);
  const [kfx, kfy] = along(shF, 5, 0);
  const [kbx, kby] = along(shB, 7, 0);
  const waistB = P(-5, 0);
  const waistF = P(5, 0);
  const hip = P(-6, 5);
  const front = along(thF, 9, 5.2);
  const pts: [number, number][] = [
    waistB,
    waistF,
    [Math.max(waistF[0] + 1, front[0]), front[1]],
    [kfx + 5, kfy + 1],
    [kfx - 1, kfy + 4 + sway2 * 0.5],
    [(kfx + kbx) / 2 - 3, Math.max(kfy, kby) + 5],
    [kbx - 7 + sway, kby + 6],
    [kbx - 12 + sway, kby + 1],
    [hip[0] - 4, hip[1] + 6],
    hip,
  ];
  const minY = Math.min(...pts.map((p) => p[1]));
  const maxY = Math.max(...pts.map((p) => p[1]));
  const ox = Math.round(pel.x0);
  g.fillPolygon(pts, (x, y) => {
    const v = (y - minY) / Math.max(1, maxY - minY);
    // tattered hem: notches along the bottom
    if (y > maxY - 4 && hash3(x - ox, Math.floor((maxY - y) / 2), 77) % 4 === 0) return 0;
    // long folds radiating from the belt: shadow, mid, highlight ridge
    const fold = (x - ox + 42 + Math.floor((y - minY) / 8)) % 7;
    if (fold === 0 && v > 0.15) return R[0]!;
    if (fold === 1 && v > 0.2) return R[1]!;
    if (fold === 4 && v > 0.3 && v < 0.88) return R[3]!;
    return tone(COAT, 0.3 - v * 0.9, x, y);
  });
  // lit front edge of the coat and a darker inner lining showing at the split
  g.line(...r2(waistF), Math.round(kfx + 5), Math.round(kfy), R[3]!);
  g.line(...r2(P(5.5, 1)), Math.round(kfx + 4), Math.round(kfy - 1), R[1]!);
}

function coatTorso(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.torso!;
  const P = (x: number, y: number) => pt(b, x * K, y * K);
  const body = [P(-6, 2), P(5, 2), P(6, -4), P(5, -10), P(3, -14), P(-2, -15), P(-6, -13), P(-7, -6)];
  g.fillPolygon(body, (x, y) => tone(COAT, (b.x0 - x) * 0.1 + 0.15, x, y));
  // dark waistcoat between the lapels, brass buttons down the front
  g.fillPolygon([P(2, -13), P(5.5, -11), P(5.5, -3), P(3, -5)], S[2]!);
  g.line(...r2(P(2, -13)), ...r2(P(3, -4)), R[4]!);
  g.line(...r2(P(2.6, -13)), ...r2(P(3.6, -4.5)), R[2]!);
  for (const yy of [-11, -8.5, -6]) g.plot(...r2(P(4.6, yy)), G[4]!);
  // a back seam
  g.line(...r2(P(-5, -11)), ...r2(P(-5.5, 0)), R[2]!);
  // bandolier: back shoulder to front hip, silver cartridges in leather loops
  const a = P(-4, -13);
  const z = P(5, 0);
  g.line(...r2(a), ...r2(z), R[4]!);
  g.line(...r2([a[0], a[1] + 1]), ...r2([z[0], z[1] + 1]), R[2]!);
  g.line(...r2([a[0], a[1] + 2]), ...r2([z[0], z[1] + 2]), R[1]!);
  for (let i = 1; i < 7; i++) {
    const x = a[0] + ((z[0] - a[0]) * i) / 7;
    const y = a[1] + ((z[1] - a[1]) * i) / 7;
    g.plot(Math.round(x), Math.round(y), ST[7]!);
    g.plot(Math.round(x), Math.round(y) + 1, ST[4]!);
  }
  // belt, brass buckle, a leather pouch on the hip
  const bl = P(-6, 0);
  const br = P(5.5, 0);
  g.line(...r2(bl), ...r2(br), R[1]!);
  g.line(...r2([bl[0], bl[1] - 1]), ...r2([br[0], br[1] - 1]), R[3]!);
  g.line(...r2([bl[0], bl[1] + 1]), ...r2([br[0], br[1] + 1]), R[1]!);
  const bk = P(3, -0.5);
  g.fillRect(Math.round(bk[0]) - 1, Math.round(bk[1]) - 1, 3, 4, G[4]!);
  g.plot(Math.round(bk[0]) - 1, Math.round(bk[1]) - 1, G[6]!);
  g.plot(Math.round(bk[0]), Math.round(bk[1]) + 1, G[2]!);
  const pu = P(-4.5, 1);
  g.fillRect(Math.round(pu[0]) - 2, Math.round(pu[1]), 4, 4, R[3]!);
  g.hline(Math.round(pu[0]) - 2, Math.round(pu[0]) + 1, Math.round(pu[1]), R[5]!);
  g.plot(Math.round(pu[0]), Math.round(pu[1]) + 1, G[4]!);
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
    // two deep folds with a lit ridge beside each
    if ((fx === -7 || fx === 3) && v > 5) return S[2]!;
    if ((fx === -6 || fx === 4) && v > 5) return S[6]!;
    if (fx === -1 && v > 8) return S[3]!;
    return v < 8 ? S[5]! : S[4]!;
  });
  // ragged hem shadow line
  // brass clasp at the throat
  const cl = P(3.5, -16);
  g.fillRect(Math.round(cl[0]), Math.round(cl[1]), 2, 2, G[4]!);
  g.plot(Math.round(cl[0]), Math.round(cl[1]), G[6]!);
  // mask tail fluttering behind the neck
  const n = P(-3.5, -16);
  const flap = osc(stepTime(ctx.t, 8), 900, 1.5, 0);
  g.line(Math.round(n[0]), Math.round(n[1]), Math.round(n[0] - 7), Math.round(n[1] + 6 + flap), BL[4]!);
  g.line(Math.round(n[0]), Math.round(n[1] + 1), Math.round(n[0] - 6), Math.round(n[1] + 8 + flap), BL[3]!);
  g.line(Math.round(n[0]), Math.round(n[1] + 2), Math.round(n[0] - 4), Math.round(n[1] + 9 + flap), BL[2]!);
}

function cleaver(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.weaponF!;
  // wrapped grip and pommel
  for (let d = -4; d <= 5; d++) {
    const [x, y] = along(b, d);
    g.plot(Math.round(x), Math.round(y), d % 2 === 0 ? R[4]! : R[2]!);
    const [x2, y2] = along(b, d, 1);
    g.plot(Math.round(x2), Math.round(y2), R[1]!);
  }
  const [px, py] = along(b, -5);
  g.fillRect(Math.round(px) - 1, Math.round(py) - 1, 2, 2, ST[5]!);
  // hinge of the trick weapon
  const [gx, gy] = along(b, 6.5);
  g.fillRect(Math.round(gx) - 2, Math.round(gy) - 2, 4, 4, ST[3]!);
  g.plot(Math.round(gx) - 1, Math.round(gy) - 1, ST[6]!);
  g.plot(Math.round(gx), Math.round(gy), ST[1]!);
  // saw-cleaver blade: bright cutting edge underneath, saw teeth on the spine, blood toward the tip
  drawBlade(g, b, {
    from: 7,
    to: b.len,
    width: (t) => 2.2 + t * 1.3,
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
  // brass cap, glass with a flame, cage bars, base
  g.fillRect(cx - 3, cy, 7, 1, G[2]!);
  g.fillRect(cx - 1, cy - 1, 3, 1, G[3]!);
  g.fillRect(cx - 3, cy + 1, 7, 5, G[6]!);
  g.fillRect(cx - 1, cy + 2, 2, 3, G[7]!);
  g.vline(cx - 3, cy + 1, cy + 5, G[3]!);
  g.vline(cx + 3, cy + 1, cy + 5, G[2]!);
  g.vline(cx + 1, cy + 1, cy + 5, G[4]!);
  g.fillRect(cx - 3, cy + 6, 7, 1, G[2]!);
  g.fillRect(cx - 2, cy + 7, 5, 1, G[1]!);
}

/** A sleeve with a crease line at `at` (0..1 along the bone). */
function sleeve(r0: number, r1: number, shift: number, crease: number): NonNullable<Part['draw']> {
  return (g, b, c) => {
    limb(g, b, r0, r1, SLEEVE, c.light, shift);
    const [x0, y0] = along(b, b.len * crease, -r0 + 0.5);
    const [x1, y1] = along(b, b.len * crease + 1.5, r0 - 0.5);
    g.line(Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1), R[1 + Math.max(0, shift + 1)]!);
  };
}

/** Gloved hand: palm, cuff, knuckle highlight. */
function glove(r0: number, r1: number, shift: number): NonNullable<Part['draw']> {
  return (g, b, c) => {
    limb(g, b, r0, r1, GLOVE, c.light, shift, 0, b.len);
    const [x, y] = along(b, 0.5);
    g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 2, R[3]!);
    const [kx, ky] = along(b, b.len - 1.5, 1);
    g.plot(Math.round(kx), Math.round(ky), R[3]!);
  };
}

/** Boot: shaft, folded top, two buckled straps, toe cap. */
function boot(r0: number, r1: number, shift: number): NonNullable<Part['draw']> {
  return (g, b, c) => {
    limb(g, b, r0, r1, BOOT, c.light, shift, 1);
    const [x, y] = along(b, 3);
    const top = shift < 0 ? R[3]! : R[4]!;
    g.line(Math.round(x) - 4, Math.round(y), Math.round(x) + 4, Math.round(y), top);
    g.line(Math.round(x) - 4, Math.round(y) + 1, Math.round(x) + 4, Math.round(y) + 1, R[1]!);
    for (const d of [9, 14]) {
      const [sx0, sy0] = along(b, d, -r1);
      const [sx1, sy1] = along(b, d, r1);
      g.line(Math.round(sx0), Math.round(sy0), Math.round(sx1), Math.round(sy1), R[1]!);
      const [bx, by] = along(b, d, r1 - 0.5);
      g.plot(Math.round(bx), Math.round(by), shift < 0 ? ST[4]! : ST[6]!);
    }
  };
}

const parts: Part[] = [
  // far side, one step darker
  { id: 'pistol', bone: 'weaponB', z: 4, sprite: { buf: PISTOL, pivot: [3, 2] } },
  { id: 'armB', bone: 'armB', z: 5, draw: sleeve(3.2, 2.9, -1, 0.75) },
  { id: 'foreB', bone: 'foreB', z: 6, draw: sleeve(2.9, 2.4, -1, 0.5) },
  { id: 'handB', bone: 'handB', z: 7, draw: glove(2.4, 2.0, 0) },
  { id: 'thighB', bone: 'thighB', z: 8, draw: (g, b, c) => limb(g, b, 3.9, 3.1, TROUSERS, c.light, -1) },
  { id: 'shinB', bone: 'shinB', z: 9, draw: boot(3.5, 2.9, -1) },
  { id: 'footB', bone: 'footB', z: 9, draw: (g, b, c) => limb(g, b, 2.6, 2.2, BOOT, c.light, -1, -1, b.len) },
  // near leg (thigh mostly under the coat)
  { id: 'thighF', bone: 'thighF', z: 10, draw: (g, b, c) => limb(g, b, 4.0, 3.25, TROUSERS, c.light) },
  { id: 'shinF', bone: 'shinF', z: 13, draw: boot(3.6, 3.0, 0) },
  {
    id: 'footF', bone: 'footF', z: 13, draw: (g, b, c) => {
      limb(g, b, 2.75, 2.25, BOOT, c.light, 0, -1, b.len);
      const [x, y] = along(b, b.len - 0.5, 1);
      g.plot(Math.round(x), Math.round(y), R[4]!);
    },
  },
  { id: 'skirt', bone: 'pelvis', z: 12, draw: (g, _b, c) => coatSkirt(g, c) },
  { id: 'torso', bone: 'torso', z: 20, draw: (g, _b, c) => coatTorso(g, c) },
  { id: 'lantern', bone: 'lantern', z: 22, draw: (g, _b, c) => lantern(g, c) },
  { id: 'head', bone: 'head', z: 30, sprite: { buf: HEAD, pivot: HEAD_PIVOT } },
  { id: 'cape', bone: 'torso', z: 32, draw: (g, _b, c) => cape(g, c) },
  // near arm and weapon on top
  { id: 'cleaver', bone: 'weaponF', z: 38, draw: (g, _b, c) => cleaver(g, c) },
  { id: 'armF', bone: 'armF', z: 40, draw: sleeve(3.5, 3.1, 0, 0.75) },
  {
    id: 'foreF', bone: 'foreF', z: 41, draw: (g, b, c) => {
      sleeve(3.1, 2.6, 0, 0.45)(g, b, c);
      // turned-back cuff
      const [x, y] = along(b, b.len - 2);
      g.fillRect(Math.round(x) - 2, Math.round(y) - 1, 4, 3, R[4]!);
      g.hline(Math.round(x) - 2, Math.round(x) + 1, Math.round(y) + 1, R[2]!);
    },
  },
  { id: 'handF', bone: 'handF', z: 42, draw: glove(2.75, 2.25, 0) },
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
          armF: 3.96, foreF: -0.9, weaponF: -0.67, armB: -0.7, foreB: 0.5, weaponB: -0.2, lantern: 0.3,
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

export const HERO_SIZE = { w: 144, h: 128, origin: [62, 122] as const };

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
    // smear only during the strike (~2 frames), sampled from the unstepped clip so the arc is smooth
    if (p >= 0.33 && p <= 0.46) {
      const smooth = { ...HERO_ATTACK, fps: 0 };
      drawSmearTrail(buf, HERO_SKELETON, (t) => sampleClip(smooth, t), Math.floor(clipT / (1000 / 12)) * (1000 / 12), {
        bone: 'weaponF',
        // only the blade-tip arc: a crescent <= 3 px thick, bone-white leading edge, dithered tail
        from: HERO_PROPORTIONS.weaponLen - 2,
        to: HERO_PROPORTIONS.weaponLen + 1,
        spanMs: 75,
        colors: [PAL.steel[4]!, PAL.steel[6]!, PAL.bone[7]!],
        origin: HERO_SIZE.origin,
      });
    }
  }
  return buf;
}
