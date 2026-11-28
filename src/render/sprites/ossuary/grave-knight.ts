// grave_knight (elite, ~112 px): buried in his harness, standing. Rust-eaten plate over mail, a great helm under a
// corroded burial crown with one cold light behind the sights, the rags of a violet cloak, a tower shield on the
// far arm and a grave-sword as long as a man in the near hand.
//
// Sim parts -> bones: head (helm) -> head, armR (sword arm) -> armF, armL (shield arm) -> armB, legR -> thighF,
// legL -> thighB.

import type { PixelBuffer } from '../../pixel/buffer';
import { LIGHT } from '../../pixel/light';
import type { Material } from '../../pixel/materials';
import { tone } from '../../pixel/materials';
import { INK } from '../../pixel/palette';
import { hash3, valueNoise2 } from '../../pixel/prng';
import { ease, osc, stepTime, type Part, type RigContext, type RigDef } from '../../pixel/rig';
import { parseSprite } from '../../pixel/sprite';
import { humanoidSkeleton, type HumanoidProportions } from '../../pixel/styleframe/humanoid';
import { drawBlade } from '../../pixel/styleframe/parts';
import { B, BL, G, R, S, ST, T, V, along, boneStumpOf, limb, local, neckStumpOf, num, pt, ragFill, rd } from './kit/draw';
import { FWD, clip, finishAnims, idleAnim, key, stockAnims, type HAnim, type HStyle } from './kit/humanoid';
import type { CreatureModel } from './kit/model';

const PROPORTIONS: HumanoidProportions = {
  hip: 52,
  torso: 28,
  neck: 4,
  head: 15,
  upperArm: 19,
  foreArm: 17,
  thigh: 25,
  shin: 25,
  shoulderDrop: 3,
  weaponAngle: FWD - 0.3,
  weaponLen: 62,
};

const SKEL = humanoidSkeleton(PROPORTIONS);

const PLATE: Material = { ramp: 'steel', base: 4, shadow: 2, light: 1, specular: true };
const MAIL: Material = { ramp: 'steel', base: 2, shadow: 1, light: 1 };

/** Plate with rust eating in from the edges: the capsule's steel tone, or rust where the noise says so. */
function plate(g: PixelBuffer, b: Parameters<typeof limb>[1], r0: number, r1: number, light: readonly [number, number], shift: number, from = 0, to = b.len, seed = 0): void {
  const [x0, y0] = along(b, from);
  const [x1, y1] = along(b, to);
  const m = shift ? { ...PLATE, base: PLATE.base + shift } : PLATE;
  g.capsule(x0, y0, x1, y1, r0, r1, (s, t, x, y) => {
    // rust blooms in patches (heavier toward the joints, where the wet sat), pitted with darker spots
    const bloom = valueNoise2(x / 4.5, y / 4.5, 91 + seed) + (t > 0.78 || t < 0.16 ? 0.16 : 0);
    if (bloom > 0.66) return hash3(x, y, 93 + seed) % 5 === 0 ? R[1]! : s > 0.3 ? R[5]! : s > -0.3 ? R[4]! : R[2]!;
    if (bloom > 0.6) return s > 0 ? R[3]! : R[2]!;
    return tone(m, s, x, y);
  }, light);
}

// Great helm facing right: a riveted barrel with a cross of sights and breaths, the brow dented, a burial crown
// of tarnished gilt biting into it. The light behind the sights is the only thing in there. Pivot = neck.
const HELM = parseSprite(
  `
  ...g..g...g..g....
  ...gG.gG.gG.gG....
  ..gGGgGGgGGgGGg...
  ..gyGGyGGyGGyGg...
  ..dddddddddddddd..
  .sSSSSSSSSSSSSSSs.
  sSSSHSSSSSSSSSsssd
  sSSSSSSSSSSSsrsssd
  sSSSSSSSxxxeexxxsd
  sSSsSSSSSSSssxsssd
  sSSSSSSSSSSsoxosdd
  sSrSSSSSSSSssxsssd
  ssSSSSSSSSSsosossd
  .ssSSSSSSsssssssd.
  .dsssSSsssssssddd.
  ..ddssssssssdddd..
  ...mmmmmmmmmmmm...
  `,
  { S: ST[5]!, s: ST[4]!, H: ST[7]!, d: ST[2]!, r: R[4]!, x: INK, e: T[7]!, o: INK, m: ST[2]!, g: G[2]!, G: G[4]!, y: G[5]! },
);
const HELM_PIVOT: [number, number] = [7, 16];

function cuirass(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.torso!;
  const P = (x: number, y: number) => pt(b, x, y);
  // mail showing at the waist under the plate
  g.fillPolygon([P(-10, 4), P(10, 4), P(11, -8), P(-11, -8)], (x, y) => ((x + y) % 2 === 0 ? ST[3]! : ST[1]!));
  // breastplate: keeled, the keel catching the light, rust in the lee of it
  const body = [P(-11, -5), P(10, -4), P(13, -12), P(14, -20), P(9, -28), P(-2, -30), P(-11, -27), P(-13, -16)];
  g.fillPolygon(body, (x, y) => {
    const [lx, ly] = local(b, x, y);
    const bloom = valueNoise2(lx / 5, ly / 5, 17) + (ly > -12 ? 0.12 : 0) + (lx < -6 ? 0.08 : 0);
    if (bloom > 0.68) return hash3(x, y, 19) % 5 === 0 ? R[1]! : lx > 2 ? R[5]! : R[3]!;
    if (bloom > 0.62) return lx > 2 ? R[3]! : R[2]!;
    if (Math.abs(lx - 7) < 0.8) return ST[7]!;
    return tone(PLATE, (lx > 7 ? -0.2 : 0.35) + (ly < -20 ? 0.3 : 0) - (lx < -6 ? 0.7 : 0), x, y);
  });
  // a rent in the plate where something went in long ago: dark, a rib in it
  g.fillPolygon([P(0, -17), P(4, -19), P(5, -14), P(1, -12)], INK);
  g.line(...rd(P(1, -16)), ...rd(P(4, -15)), B[4]!);
  g.plot(...rd(P(2, -14)), BL[2]!);
  // gorget and rivets
  g.line(...rd(P(-6, -27)), ...rd(P(8, -26)), ST[2]!);
  for (const [x, y] of [[-9, -22], [11, -18], [10, -8], [-10, -9]] as const) g.plot(...rd(P(x, y)), ST[6]!);
}

function fauld(g: PixelBuffer, ctx: RigContext): void {
  // tassets over a mail skirt, and what is left of a surcoat between them
  const pel = ctx.xf.pelvis!;
  const thF = ctx.xf.thighF!;
  const sway = osc(stepTime(ctx.t, 8), 1900, 1.2, 0.4);
  const P = (x: number, y: number) => pt(pel, x, y);
  const [kx, ky] = along(thF, 13, 4);
  g.fillPolygon([P(-12, -3), P(11, -3), [kx + 4, ky], [kx - 2, ky + 3], P(-12, 12)], (x, y) => ((x + y) % 2 === 0 ? ST[3]! : ST[1]!));
  const lame = (x0: number, w: number, y0: number, shade: number) => {
    const pts: [number, number][] = [P(x0, y0), P(x0 + w, y0), P(x0 + w + 1, y0 + 7), P(x0 + w / 2, y0 + 9), P(x0 - 1, y0 + 7)];
    g.fillPolygon(pts, (x, y) => (hash3(x, y, 23) % 9 === 0 ? R[3]! : tone(PLATE, shade + (y < pts[0]![1] + 2 ? 0.5 : 0), x, y)));
    g.line(...rd(pts[4]!), ...rd(pts[3]!), ST[1]!);
    g.line(...rd(pts[3]!), ...rd(pts[2]!), ST[1]!);
  };
  lame(-12, 7, -2, -0.5);
  lame(4, 8, -2, 0.2);
  // surcoat rag
  const pts: [number, number][] = [P(-3, -2), P(3, -2), [kx - 1, ky + 8], [kx - 4 + sway, ky + 14], [kx - 8 + sway, ky + 9], P(-4, 10)];
  g.fillPolygon(pts, ragFill(Math.round(pel.x0), Math.round(pel.y0) - 2, Math.max(...pts.map((p) => p[1])), [V[0]!, V[1]!, V[2]!, V[3]!], 2, 6));
  // sword belt
  g.line(...rd(P(-12, -3)), ...rd(P(11, -2)), R[3]!);
  g.line(...rd(P(-12, -2)), ...rd(P(11, -1)), R[1]!);
  g.fillRect(...rd(P(4, -3)), 3, 3, G[3]!);
}

function cloak(g: PixelBuffer, ctx: RigContext): void {
  // the rags of a burial cloak from the shoulders to the calves, behind everything; it lifts when he roars
  const b = ctx.xf.torso!;
  const lift = num(ctx, 'presence');
  const t = stepTime(ctx.t, 8);
  const s1 = osc(t, 2100, 2, 0.3) - lift * 9;
  const s2 = osc(t, 1700, 1.5, 1.4) - lift * 5;
  const P = (x: number, y: number) => pt(b, x, y);
  const top = P(-8, -27);
  const pts: [number, number][] = [
    P(2, -28), top, [top[0] - 9 + s2 * 0.4, top[1] + 22 - lift * 3], [top[0] - 13 + s1, top[1] + 52 - lift * 8], [top[0] - 6 + s1, top[1] + 60 - lift * 8],
    [top[0] - 1 + s2, top[1] + 54 - lift * 4], [top[0] + 5 + s2 * 0.5, top[1] + 62 - lift * 3], [top[0] + 9, top[1] + 40], P(4, -10),
  ];
  const minY = Math.min(...pts.map((p) => p[1]));
  const maxY = Math.max(...pts.map((p) => p[1]));
  const ox = Math.round(b.x0);
  g.fillPolygon(pts, (x, y) => {
    const v = (y - minY) / Math.max(1, maxY - minY);
    if (v > 0.8 && hash3(x - ox, Math.floor(y / 2), 41) % 3 === 0) return 0;
    if (v > 0.5 && hash3(Math.floor((x - ox) / 3), Math.floor(y / 5), 43) % 11 === 0) return 0; // holes
    const fold = (((x - ox) + 70 + Math.floor((y - minY) / 7)) % 6 + 6) % 6;
    return fold === 0 ? V[0]! : fold === 3 && v < 0.85 ? V[2]! : V[1]!;
  });
}

/** Tower shield on the far arm: iron-bound planks to the knee, a grave cross, the foot of it chewed by damp. */
function towerShield(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.weaponB!;
  const flat = Math.abs(Math.sin(b.delta)) > 0.8;
  const W = 21;
  const H = 46;
  const cx = Math.round(b.x0) + 2;
  const cy = Math.round(b.y0) + 3;
  const lx = ctx.light[0];
  if (flat) {
    // lying on the floor: seen edge-on
    g.fillRect(cx - H / 2, cy - 3, H, 6, (x, y) => (y < cy - 1 ? ST[4]! : (x - cx) % 4 === 0 ? R[1]! : R[3]!));
    g.hline(cx - H / 2, cx + H / 2 - 1, cy + 2, ST[1]!);
    return;
  }
  const x0 = cx - Math.floor(W / 2);
  const y0 = cy - Math.floor(H / 2);
  for (let j = 0; j < H; j++) {
    const v = j / (H - 1);
    // shoulders at the top, a blunt point at the foot
    const inset = v < 0.06 ? 2 : v > 0.8 ? Math.round(((v - 0.8) / 0.2) ** 1.3 * (W / 2 - 2)) : 0;
    for (let i = inset; i < W - inset; i++) {
      const px = x0 + i;
      const py = y0 + j;
      const u = lx < 0 ? i / (W - 1) : 1 - i / (W - 1);
      const edge = i === inset || i === W - inset - 1 || j === 0 || j === H - 1 || (v > 0.8 && (i === inset + 1 || i === W - inset - 2));
      let c: number;
      if (edge) c = u < 0.5 && v < 0.7 ? ST[5]! : ST[2]!;
      else if (j % 15 === 7) c = u < 0.4 ? ST[5]! : ST[3]!; // iron bands
      else if (j % 15 === 8) c = ST[1]!;
      else {
        const plank = i % 5 === 0;
        c = plank ? R[1]! : u < 0.3 ? R[4]! : u < 0.7 ? R[3]! : R[2]!;
        if (hash3(i, j, 29) % 13 === 0) c = R[2]!;
        // damp rot climbing from the foot
        if (v > 0.72 && hash3(i, j, 31) % 3 === 0) c = S[3]!;
      }
      // a bite out of the upper corner
      if (j < 7 && (lx < 0 ? i > W - 6 : i < 5) && j + (lx < 0 ? W - 1 - i : i) < 6 + (hash3(i, j, 5) % 2)) continue;
      g.plot(px, py, c);
    }
  }
  // the grave cross, in flaking bone-white paint
  for (let j = 9; j < 31; j++) if (hash3(j, 3, 7) % 5) g.plot(cx, y0 + j, B[4]!);
  for (let j = 9; j < 31; j++) if (hash3(j, 4, 7) % 4) g.plot(cx + 1, y0 + j, B[3]!);
  for (let i = -5; i <= 6; i++) if (hash3(i, 5, 7) % 5) g.plot(cx + i, y0 + 16, B[4]!);
  for (let i = -5; i <= 6; i++) if (hash3(i, 6, 7) % 4) g.plot(cx + i, y0 + 17, B[3]!);
  // boss rivets
  for (const [i, j] of [[3, 3], [W - 4, 3], [3, 22], [W - 4, 22], [3, 37], [W - 4, 37]] as const) g.plot(x0 + i, y0 + j, ST[7]!);
}

/** The grave-sword: a hand-and-a-half blade as long as the soldier is tall, pitted, the fuller black with old blood. */
function greatsword(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.weaponF!;
  // grip, pommel, a long straight guard
  g.line(...rd(along(b, -7)), ...rd(along(b, 4)), R[2]!);
  g.line(...rd(along(b, -6, 1)), ...rd(along(b, 3, 1)), R[4]!);
  const [px, py] = rd(along(b, -8));
  g.fillRect(px - 1, py - 1, 3, 3, ST[4]!);
  g.plot(px - 1, py - 1, ST[6]!);
  g.line(...rd(along(b, 5, 8)), ...rd(along(b, 5, -8)), ST[4]!);
  g.line(...rd(along(b, 6, 8)), ...rd(along(b, 6, -8)), ST[2]!);
  g.plot(...rd(along(b, 5, 8)), ST[6]!);
  g.plot(...rd(along(b, 5, -8)), R[4]!);
  drawBlade(g, b, {
    from: 7,
    to: b.len,
    width: (t) => (t > 0.88 ? (4 * (1 - t)) / 0.12 + 0.3 : 4.2 - t * 0.9),
    edgeSide: 1,
    rust: 0.3,
    blood: 0.3,
    seed: 5,
  });
  // the fuller
  g.line(...rd(along(b, 9, 0)), ...rd(along(b, b.len * 0.7, 0)), ST[2]!);
  for (const d of [19, 33, 46]) {
    const [nx, ny] = along(b, d, 4);
    g.set(Math.round(nx), Math.round(ny), 0);
  }
}

const armPlate = (shift: number, r0: number, r1: number, seed: number): NonNullable<Part['draw']> => (g, b, c) => {
  plate(g, b, r0, r1, c.light, shift, 0, b.len, seed);
  // couter / poleyn: a round cop at the joint
  const [x, y] = rd(along(b, b.len, 0));
  g.fillCircle(x, y, Math.round(r1) + 1, shift < 0 ? ST[2]! : ST[4]!);
  g.plot(x - (c.light[0] < 0 ? 1 : -1), y - 1, shift < 0 ? ST[4]! : ST[6]!);
};

function gauntlet(shift: number): NonNullable<Part['draw']> {
  return (g, b, c) => {
    plate(g, b, 3.8, 3.2, c.light, shift, -1, 7, 3);
    g.line(...rd(along(b, 2, 3.5)), ...rd(along(b, 2, -3.5)), ST[1]!);
  };
}

function sabaton(shift: number): NonNullable<Part['draw']> {
  return (g, b, c) => {
    plate(g, b, 3.8, 2.6, c.light, shift, -4, b.len + 3, 7);
    const [x, y] = rd(along(b, b.len + 3, 0));
    g.plot(x, y, shift < 0 ? ST[3]! : ST[5]!);
  };
}

function pauldron(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.armF!;
  const P = (x: number, y: number) => rd(pt(b, x, y));
  const lx = ctx.light[0] < 0 ? 1 : -1;
  const lame = (y0: number, w: number) => {
    const pts: [number, number][] = [P(-w, y0 + 3), P(-w + 1, y0 - 2), P(0, y0 - 4), P(w - 1, y0 - 2), P(w, y0 + 3)];
    g.fillPolygon(pts, (px, py) => (hash3(px, py, 51) % 10 === 0 ? R[3]! : tone(PLATE, (py < pts[2]![1] + 3 ? 0.7 : -0.2) + ((px - pts[2]![0]) * lx < 0 ? 0.25 : -0.35), px, py)));
    g.line(...pts[0]!, ...pts[4]!, ST[1]!);
  };
  lame(0, 10);
  lame(6, 9);
  lame(12, 7);
  // a spike on the crest, gilt gone green-black
  g.line(...P(0, -4), ...P(-1, -9), G[2]!);
  g.plot(...P(-1, -10), G[4]!);
}

const parts: Part[] = [
  { id: 'cloak', bone: 'torso', z: 2, draw: (g, _b, c) => cloak(g, c) },
  { id: 'armB', bone: 'armB', z: 4, draw: armPlate(-1, 5, 4.2, 1) },
  { id: 'foreB', bone: 'foreB', z: 5, draw: armPlate(-1, 4.2, 3.6, 2) },
  { id: 'handB', bone: 'handB', z: 6, draw: gauntlet(-1) },
  { id: 'thighB', bone: 'thighB', z: 7, draw: armPlate(-1, 6.4, 5, 3) },
  { id: 'shinB', bone: 'shinB', z: 8, draw: (g, b, c) => plate(g, b, 5, 3.8, c.light, -1, 0, b.len, 4) },
  { id: 'footB', bone: 'footB', z: 8, draw: sabaton(-1) },
  { id: 'cuirass', bone: 'torso', z: 10, draw: (g, _b, c) => cuirass(g, c) },
  { id: 'thighF', bone: 'thighF', z: 12, draw: armPlate(0, 7, 5.4, 5) },
  { id: 'shinF', bone: 'shinF', z: 13, draw: (g, b, c) => plate(g, b, 5.4, 4, c.light, 0, 0, b.len, 6) },
  { id: 'footF', bone: 'footF', z: 13, draw: sabaton(0) },
  { id: 'fauld', bone: 'pelvis', z: 14, draw: (g, _b, c) => fauld(g, c) },
  { id: 'neck', bone: 'neck', z: 15, draw: (g, b, c) => limb(g, b, 4, 4, MAIL, c.light, 0, -1, b.len + 1) },
  { id: 'helm', bone: 'head', z: 20, sprite: { buf: HELM, pivot: HELM_PIVOT } },
  {
    // the light behind the sights flares when he calls on what he is
    id: 'gaze', bone: 'head', z: 21,
    draw: (g, b, c) => {
      const k = num(c, 'presence');
      if (k <= 0) return;
      const [x, y] = rd(pt(b, 6, -8));
      g.hline(x - 2, x + 2, y, T[7]!);
      g.plot(x, y - 1, T[6]!);
      g.plot(x, y + 1, T[6]!);
      if (k > 0.5) g.hline(x - 3, x + 3, y, T[7]!);
    },
  },
  { id: 'shield', bone: 'weaponB', z: 24, draw: (g, _b, c) => towerShield(g, c) },
  { id: 'sword', bone: 'weaponF', z: 18, draw: (g, _b, c) => greatsword(g, c) },
  { id: 'armF', bone: 'armF', z: 30, draw: armPlate(0, 5.6, 4.6, 8) },
  { id: 'foreF', bone: 'foreF', z: 31, draw: armPlate(0, 4.6, 4, 9) },
  { id: 'handF', bone: 'handF', z: 32, draw: gauntlet(0) },
  { id: 'pauldron', bone: 'armF', z: 33, draw: (g, _b, c) => pauldron(g, c) },
];

const RIG: RigDef = { skeleton: SKEL, parts, stumps: { '*': boneStumpOf(2), neck: neckStumpOf(2), head: neckStumpOf(2) }, stumpZ: 29 };

const KNIGHT: HStyle = {
  sk: SKEL,
  trunk: { pelvis: 0.04, torso: 0.14, neck: -0.05, head: 0.06, handB: 0.2 },
  limbs: { armF: -0.35, foreF: 1.75, weaponF: 3.85, armB: 0.5, foreB: 1.35, weaponB: FWD, thighF: 0.3, shinF: -0.12, footF: 1.5, thighB: -0.26, shinB: -0.02, footB: 1.52 },
  breath: 2200,
  hip: 52,
};

/** The great overhand: the sword goes up behind the crown, comes down through everything, bites the floor. */
function cleaveAnim(st: HStyle, duration = 1160): HAnim {
  return clip(
    st,
    [
      { at: 0 },
      { at: 0.16, ease: ease.out, trunk: { torso: -0.1 }, limbs: { armF: 0.6, foreF: 2.2, weaponF: 3.7, armB: 0.2, foreB: 1.1 }, root: [-2, 0] },
      { at: 0.4, ease: ease.inOut, trunk: { torso: -0.3, head: 0.12, pelvis: -0.06 }, limbs: { armF: 2.9, foreF: 3.6, weaponF: 4.2, armB: -0.1, foreB: 0.9, thighF: 0.15, shinF: -0.2, thighB: -0.4, shinB: -0.2 }, root: [-5, 0] },
      { at: 0.5, ease: ease.in, trunk: { torso: 0.3, head: -0.1, pelvis: 0.08 }, limbs: { armF: 1.2, foreF: 1.0, weaponF: 0.85, armB: -0.5, foreB: 0.5, thighF: 0.75, shinF: -0.05, thighB: -0.55, shinB: -0.35 }, root: [10, 0] },
      { at: 0.56, ease: ease.out, trunk: { torso: 0.42, head: -0.05, pelvis: 0.1 }, limbs: { armF: 0.75, foreF: 0.6, weaponF: 0.45, armB: -0.5, foreB: 0.5, thighF: 0.78, shinF: -0.05, thighB: -0.55, shinB: -0.35 }, root: [11, 0] },
      { at: 0.76, ease: ease.linear, trunk: { torso: 0.4, pelvis: 0.1 }, limbs: { armF: 0.75, foreF: 0.62, weaponF: 0.5, armB: -0.4, foreB: 0.6, thighF: 0.78, shinF: -0.05, thighB: -0.55, shinB: -0.35 }, root: [11, 0] },
      { at: 1, ease: ease.inOut },
    ],
    { duration, marks: { impact: 0.5 }, smear: { bone: 'weaponF', from: 59, to: 63, start: 0.5, end: 0.6 }, swapArm: true },
  );
}

/** Shield wall: the tower shield is planted in front, the knight folds down behind it, one cold light over the rim. */
function guardAnim(st: HStyle, duration = 900): HAnim {
  return clip(
    st,
    [
      { at: 0 },
      { at: 0.22, ease: ease.out, trunk: { torso: -0.08 }, limbs: { armB: 1.1, foreB: 1.9, armF: -0.5, foreF: 1.2, weaponF: 3.3 }, root: [0, 0] },
      { at: 0.4, ease: ease.in, trunk: { torso: 0.3, pelvis: 0.1, head: -0.1 }, limbs: { armB: 0.9, foreB: 1.45, armF: -0.7, foreF: 0.9, weaponF: 3.0, thighF: 0.75, shinF: -0.5, thighB: -0.1, shinB: -0.75 }, root: [3, 0] },
      { at: 0.82, ease: ease.linear, trunk: { torso: 0.3, pelvis: 0.1, head: -0.1 }, limbs: { armB: 0.9, foreB: 1.45, armF: -0.7, foreF: 0.9, weaponF: 3.0, thighF: 0.75, shinF: -0.5, thighB: -0.1, shinB: -0.75 }, root: [3, 0] },
      { at: 1, ease: ease.inOut },
    ],
    { duration, marks: { impact: 0.4 }, state: (t) => ({ presence: t > duration * 0.4 && t < duration * 0.82 ? 0.4 : 0 }) },
  );
}

/** Deathly presence: he straightens to his full height, the sword rises, the cloak lifts in no wind. */
function presenceAnim(st: HStyle, duration = 1100): HAnim {
  return clip(
    st,
    [
      { at: 0 },
      { at: 0.2, ease: ease.out, trunk: { torso: 0.12, head: 0.2 }, limbs: { armF: -0.1, foreF: 1.2, weaponF: 3.2 } },
      { at: 0.42, ease: ease.out, trunk: { torso: -0.22, pelvis: -0.04, head: -0.14, neck: -0.05 }, limbs: { armF: 1.9, foreF: 2.6, weaponF: 3.0, armB: 0.2, foreB: 0.9, thighF: 0.16, shinF: -0.04, thighB: -0.14, shinB: 0 }, root: [0, 0] },
      { at: 0.8, ease: ease.linear, trunk: { torso: -0.24, pelvis: -0.04, head: -0.16, neck: -0.05 }, limbs: { armF: 1.95, foreF: 2.65, weaponF: 3.05, armB: 0.2, foreB: 0.9, thighF: 0.16, shinF: -0.04, thighB: -0.14, shinB: 0 }, root: [0, 0] },
      { at: 1, ease: ease.inOut },
    ],
    {
      duration,
      marks: { impact: 0.42 },
      state: (t) => ({ presence: t < duration * 0.2 ? 0 : t < duration * 0.42 ? (t - duration * 0.2) / (duration * 0.22) : t < duration * 0.8 ? 1 : Math.max(0, 1 - (t - duration * 0.8) / (duration * 0.2)) }),
    },
  );
}

export const graveKnight: CreatureModel = {
  id: 'grave_knight',
  w: 320,
  h: 192,
  origin: [160, 182],
  sheetStep: 150,
  anchorBone: { head: 'head', eye: 'head', mouth: 'head', hand: 'handF', weapon: 'weaponF', offhand: 'handB', muzzle: 'handF' },
  rig: RIG,
  partBone: { head: 'head', armR: 'armF', armL: 'armB', legR: 'thighF', legL: 'thighB' },
  parts: ['head', 'armL', 'armR', 'legL', 'legR'],
  severable: ['head', 'armL', 'armR', 'legL', 'legR'],
  anims: finishAnims(KNIGHT, {
    idle: idleAnim(KNIGHT, undefined, 0.6),
    ...stockAnims(KNIGHT, {
      walk: { period: 1040, stride: 0.36, lean: 0.04, armSwing: 0.05 },
      recoil: 0.45,
      death: { duration: 1200, arms: { armF: -1.2, foreF: -1.75, weaponF: -1.5, armB: -1.9, foreB: -1.3 }, lie: 6 },
    }),
    swing_heavy: cleaveAnim(KNIGHT),
    guard: guardAnim(KNIGHT),
    shriek: presenceAnim(KNIGHT),
  }),
  emissive: [T[7]!, T[6]!],
  blood: 'undead',
  anchors: (xf) => ({
    head: [xf.head!.x0 + 2, xf.head!.y0 - 8],
    eye: [xf.head!.x0 + 6, xf.head!.y0 - 8],
    mouth: [xf.head!.x0 + 7, xf.head!.y0 - 4],
    chest: [(xf.torso!.x0 + xf.torso!.x1) / 2 + 3, (xf.torso!.y0 + xf.torso!.y1) / 2],
    hand: [xf.handF!.x1, xf.handF!.y1],
    offhand: [xf.weaponB!.x0, xf.weaponB!.y0],
    weapon: [xf.weaponF!.x1, xf.weaponF!.y1],
    feet: [xf.pelvis!.x0, 0],
    top: [xf.head!.x1, xf.head!.y1 - 6],
  }),
  lights: (xf, s) => (s.gone.has('head') || s.anim === 'dead' ? [] : [{ x: xf.head!.x0 + 6, y: xf.head!.y0 - 8, radius: 22, color: LIGHT.ghost, intensity: 0.4, flicker: 0.1, seed: 9 }]),
  gibPose: key(KNIGHT, { abs: true, limbs: { foreF: 0.15, weaponF: 0.4, foreB: 0.2, weaponB: 0.2, footF: FWD, footB: FWD } }),
  slots: 1,
  height: 112,
};
