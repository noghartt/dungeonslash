// The Ossuary's rank and file: skeleton_soldier (the style-frame enemy ported onto the contract, three seeded
// variants), skeleton_archer and the hero's summoned_bone_thrall. ~88 px with a helm; authored facing right.
//
// Sim parts -> bones: head -> head (decapitation leaves the neck nub), armR (sword / draw arm) -> armF (near),
// armL (shield / bow arm) -> armB (far), legR -> thighF, legL -> thighB. The torso is never severed.

import type { PixelBuffer } from '../../pixel/buffer';
import { MAT, tone } from '../../pixel/materials';
import { INK } from '../../pixel/palette';
import { hash3 } from '../../pixel/prng';
import { ease, osc, stepTime, type Part, type RigContext, type RigDef } from '../../pixel/rig';
import { parseSprite } from '../../pixel/sprite';
import { humanoidSkeleton, type HumanoidProportions } from '../../pixel/styleframe/humanoid';
import { drawBlade, pt } from '../../pixel/styleframe/parts';
import { B, BL, BONE, F, OLD_BONE, R, S, ST, T, V, along, bonyLimb, boneClaw, boneStumpOf, glowDot, limb, neckStumpOf, num, ragFill, rd, sinew } from './kit/draw';
import { FWD, clip, finishAnims, idleAnim, key, stockAnims, type HAnim, type HStyle } from './kit/humanoid';
import type { CreatureModel } from './kit/model';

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
  weaponAngle: FWD - 0.4,
  weaponLen: 26,
};

const SK = humanoidSkeleton(SKELETON_PROPORTIONS, [{ name: 'jaw', parent: 'head', offset: [3, 0], len: 6, angle: FWD }]);

// ---- sprites ---------------------------------------------------------------------------------------------------

// Side-view skull facing right: cracked cranium, deep socket with a ghost-light eye, nasal cavity, upper teeth.
// Pivot = top of the neck (bottom-back of the skull). `e` is the eye (recoloured per creature).
const SKULL_ROWS = `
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
`;
const skullLegend = (eye: number, shift = 0) => ({
  w: B[7 + shift]!, B: B[6 + shift]!, b: B[5 + shift]!, m: B[3 + shift]!, c: B[3 + shift]!, x: INK, e: eye, n: B[1]!, t: B[6 + shift]!, T: B[2]!,
});
const SKULL = parseSprite(SKULL_ROWS, skullLegend(T[7]!));
const SKULL_OLD = parseSprite(SKULL_ROWS, skullLegend(T[7]!, -1));
const SKULL_THRALL = parseSprite(SKULL_ROWS, skullLegend(V[6]!, -1));
// a veteran of worse: half the face caved in, the upper teeth mostly gone
const SKULL_BROKEN = parseSprite(
  `
  ....wwBBBbb...
  ..wwBBBcBBBbb.
  .wBBBBcxcBBbbb
  wBBBBcxxcBbbbm
  BBBBBBcxcbxxxm
  BBBBBBBcbxxexm
  bBBBBBbbbbxxbm
  bbBBbbbbbbbnbm
  mbbbbbmbbbnnb.
  .mbbbmmb.tT...
  ..mmm.....t...
  `,
  skullLegend(T[7]!),
);
const SKULL_PIVOT: [number, number] = [4, 10];

const JAW_ROWS = `
  mbtTtTtm
  .mbbbbbm
  ..mbbbm.
  ...mm...
`;
const JAW = parseSprite(JAW_ROWS, { m: B[3]!, b: B[5]!, t: B[6]!, T: B[2]! });
const JAW_OLD = parseSprite(JAW_ROWS, { m: B[2]!, b: B[4]!, t: B[5]!, T: B[1]! });

// Dented, rust-eaten kettle helm with a mail aventail over the nape. Pivot = the neck joint (like the skull).
const HELM_KETTLE = parseSprite(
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
const HELM_KETTLE_PIVOT: [number, number] = [5, 11];

// Conical nasal helm, verdigris on old bronze, a brow band and a nasal bar in front of the socket.
const HELM_NASAL = parseSprite(
  `
  ........gG......
  .......gGGg.....
  ......gGGGgg....
  .....gGGGGggd...
  ....gGGGvGgggd..
  ...gGGGvggggvgd.
  ..bbBBBBBBBBbbbb
  ..dddddddddddddn
  ...............n
  ...............n
  ...............d
  `,
  { G: R[5]!, g: R[4]!, d: R[1]!, v: T[4]!, b: R[3]!, B: R[6]!, n: R[4]! },
);
const HELM_NASAL_PIVOT: [number, number] = [5, 11];

// Archer's hood: boiled leather cap with a torn cowl over the nape and shoulders.
const HOOD = parseSprite(
  `
  .....rRRRRr.....
  ...rRRRRRRRRr...
  ..rRRrRRRRrrrd..
  .rRrrrrrrrrrrdd.
  .rrrrrdddddddd..
  rrrrdd..........
  rrrdd...........
  rrrd............
  drrd............
  .drrd...........
  .ddrrd..........
  ..d.dd..........
  `,
  { R: R[4]!, r: R[3]!, d: R[1]! },
);
const HOOD_PIVOT: [number, number] = [5, 11];

const PELVIS_ROWS = `
  .bBBBBBBBb.
  bBbbmbbmbBb
  bbbm.b.mbbb
  .bm..b..mb.
  ..m.....m..
`;
const PELVIS = parseSprite(PELVIS_ROWS, { B: B[5]!, b: B[4]!, m: B[2]! });
const PELVIS_OLD = parseSprite(PELVIS_ROWS, { B: B[4]!, b: B[3]!, m: B[1]! });

// ---- procedural parts ------------------------------------------------------------------------------------------

interface Look {
  /** bone shift along the ramp (old bones are darker) */
  old: boolean;
  /** what glows in the sockets */
  eye: number;
}

function spineAndRibs(g: PixelBuffer, ctx: RigContext, old: boolean, core?: number): void {
  const b = ctx.xf.torso!;
  const sh = old ? -1 : 0;
  const P = (x: number, y: number) => pt(b, x, y);
  // vertebral column: 3x2 blocks with dark discs between them (lumbar visible below the ribs)
  for (let y = 0; y >= -21; y -= 3) {
    const [x0, y0] = rd(P(-3, y));
    g.fillRect(x0, y0 - 1, 3, 2, B[4 + sh]!);
    g.plot(x0, y0 - 1, B[5 + sh]!);
    g.plot(x0 + 2, y0, B[2 + sh]!);
  }
  // a soul-light caged in the ribs (thrall): drawn before the ribs so they bar it
  if (core !== undefined) {
    const [cx, cy] = rd(P(3, -13));
    const fl = Math.floor(stepTime(ctx.t, 10) / 100) % 3;
    glowDot(g, cx, cy - (fl === 1 ? 1 : 0), 3, V[6]!, V[5]!, V[3]!);
    g.plot(cx + (fl === 2 ? 1 : -1), cy - 4, V[5]!);
    void core;
  }
  // seven ribs at a 3 px pitch: 1 px of bone with a lit crest; the 2 px gaps are inked by the outline pass
  for (let i = 0; i < 7; i++) {
    const y0 = -20 + i * 3;
    const reach = 8 - Math.max(0, i - 3) * 1.3;
    const pts: [number, number][] = [P(-2, y0), P(1, y0 - 1.5), P(reach - 1.5, y0 - 1), P(reach, y0 + 0.5), P(reach - 0.5, y0 + 2)];
    for (let k = 0; k + 1 < pts.length; k++) {
      const col = k < 1 ? B[3 + sh]! : k < 3 ? (i < 2 ? B[6 + sh]! : B[5 + sh]!) : B[4 + sh]!;
      g.line(...rd(pts[k]!), ...rd(pts[k + 1]!), col);
    }
  }
  // sternum, a torn strip of dried flesh and sinew still on the ribs
  g.line(...rd(P(8, -20)), ...rd(P(7.5, -10)), B[4 + sh]!);
  if (core === undefined) {
    g.line(...rd(P(2, -14)), ...rd(P(3, -9)), F[1]!);
    g.line(...rd(P(3, -14)), ...rd(P(4, -10)), BL[2]!);
    g.plot(...rd(P(4, -8)), BL[1]!);
    g.plot(...rd(P(5, -6)), BL[2]!);
  }
}

/** Rotten tabard / loin rags hanging from the pelvis: the front flap follows the near thigh, frayed hem. */
function tabard(g: PixelBuffer, ctx: RigContext, tones: readonly [number, number, number, number], belt: boolean, short = false): void {
  const pel = ctx.xf.pelvis!;
  const thF = ctx.xf.thighF!;
  const K = 1.5;
  const sway = osc(stepTime(ctx.t, 8), 1400, 1.2, 0.4);
  const [kx, ky] = along(thF, short ? 9 : 14, 3);
  const P = (x: number, y: number) => pt(pel, x * K, y * K);
  const pts: [number, number][] = [
    P(-4, -1), P(4, -1), [kx + 1, ky - 1], [kx, ky + 3], [kx - 3, ky + 1], [kx - 5 + sway, ky + (short ? 4 : 6)],
    [kx - 8 + sway, ky + 3], P(-5, short ? 6 : 9),
  ];
  const top = Math.round(pel.y0);
  const bottom = Math.max(...pts.map((p) => p[1]));
  g.fillPolygon(pts, ragFill(Math.round(pel.x0), top, bottom, tones, 0, short ? 6 : 5));
  if (!belt) return;
  // rope belt with a knot
  g.line(...rd(P(-4, 0)), ...rd(P(4, 0)), R[3]!);
  g.line(...rd(P(-4, 0.7)), ...rd(P(4, 0.7)), R[1]!);
  g.fillRect(...rd(P(2, 0.5)), 2, 2, R[4]!);
  g.vline(rd(P(2.5, 1))[0], rd(P(2.5, 1))[1], rd(P(2.5, 1))[1] + 4, R[2]!);
}

function pauldron(g: PixelBuffer, ctx: RigContext, verdigris = false): void {
  // a rusted shoulder plate (two lames) cupping the top of the arm, strap across the ribs
  const b = ctx.xf.armF!;
  const P = (x: number, y: number) => rd(pt(b, x, y));
  const plate = (y0: number, w: number) => {
    const pts: [number, number][] = [P(-w, y0 + 2), P(-w + 1, y0 - 1), P(0, y0 - 2.5), P(w - 1, y0 - 1), P(w, y0 + 2)];
    const lx = ctx.light[0] < 0 ? 1 : -1;
    g.fillPolygon(pts, (px, py) => tone(MAT.rustyIron, (py < pts[2]![1] + 2 ? 0.7 : -0.1) + ((px - pts[2]![0]) * lx < 0 ? 0.2 : -0.3), px, py));
    g.line(...pts[0]!, ...pts[4]!, R[1]!);
  };
  plate(1, 5);
  plate(5, 4.5);
  g.plot(...P(-3, 1), verdigris ? T[5]! : ST[6]!);
  g.plot(...P(3, 2), verdigris ? T[4]! : ST[4]!);
  g.line(...P(-1, 7), ...P(3, 11), R[2]!);
}

/** Notched short sword in the near hand. `kind`: 0 gladius, 1 falchion (broad, clipped point), 2 long blade. */
function sword(g: PixelBuffer, ctx: RigContext, kind: number): void {
  const b = ctx.xf.weaponF!;
  const [hx0, hy0] = along(b, -2);
  const [hx1, hy1] = along(b, 3);
  g.line(Math.round(hx0), Math.round(hy0), Math.round(hx1), Math.round(hy1), R[2]!);
  const [pa, pb] = along(b, -2.5);
  g.fillRect(Math.round(pa) - 1, Math.round(pb) - 1, 2, 2, R[4]!);
  const [ga, gb] = along(b, 4, 2.5);
  const [gc, gd] = along(b, 4, -2.5);
  g.line(Math.round(ga), Math.round(gb), Math.round(gc), Math.round(gd), kind === 2 ? ST[3]! : R[4]!);
  g.plot(Math.round(ga), Math.round(gb), ST[5]!);
  const len = kind === 2 ? b.len + 3 : kind === 1 ? b.len - 3 : b.len;
  drawBlade(g, b, {
    from: 5,
    to: len,
    width: kind === 1 ? (t) => (t > 0.8 ? 2.6 * (1 - (t - 0.8) / 0.2) + 0.4 : 1.4 + t * 1.5) : (t) => (t > 0.85 ? (1.75 * (1 - t)) / 0.15 + 0.2 : 1.75),
    edgeSide: 1,
    rust: kind === 1 ? 0.45 : kind === 2 ? 0.15 : 0.3,
    seed: 11 + kind,
  });
  for (const d of kind === 1 ? [10, 15] : [11, 17]) {
    const [nx, ny] = along(b, d, kind === 1 ? 2.2 : 1.6);
    g.set(Math.round(nx), Math.round(ny), 0);
  }
}

/**
 * Rotten shield on the far hand, seen three-quarter: 0 round planks with an iron boss, 1 the same with a third
 * bitten away, 2 a kite shield with a skull device. Lies flat when the arm does.
 */
function shield(g: PixelBuffer, ctx: RigContext, kind: number): void {
  const b = ctx.xf.weaponB!;
  const cx = Math.round(b.x0);
  const cy = Math.round(b.y0);
  const flat = Math.abs(Math.sin(b.delta)) > 0.8;
  const w = 13;
  const h = kind === 2 ? 24 : 20;
  const [ew, eh] = flat ? [h, Math.round(w * 0.6)] : [w, h];
  const x0 = cx - Math.floor(ew / 2);
  const y0 = cy - Math.floor(eh / 2) - (flat ? 0 : 1);
  const lx = ctx.light[0];
  const inside = (px: number, py: number): number => {
    const nx = (px + 0.5 - (x0 + ew / 2)) / (ew / 2);
    const ny = (py + 0.5 - (y0 + eh / 2)) / (eh / 2);
    if (kind === 2 && !flat) {
      // kite: flat top, tapering to a point
      const t = (ny + 1) / 2;
      const half = t < 0.3 ? 1 : 1 - ((t - 0.3) / 0.7) ** 1.4;
      return Math.abs(nx) > half ? 2 : Math.max(Math.abs(nx) / Math.max(half, 0.05), t < 0.08 ? 1 : 0);
    }
    return Math.sqrt(nx * nx + ny * ny);
  };
  for (let py = y0; py < y0 + eh; py++) {
    for (let px = x0; px < x0 + ew; px++) {
      const d = inside(px, py);
      if (d > 1) continue;
      // the bite out of the broken shield
      if (kind === 1 && px - x0 + (py - y0) * 0.6 > ew * 0.95 + (hash3(px, py, 3) % 2)) continue;
      const lit = (lx < 0 ? px - x0 : x0 + ew - 1 - px) < ew * 0.4;
      let c: number;
      if (d > 0.78) c = lit && py - y0 < eh * 0.6 ? ST[4]! : ST[2]!;
      else {
        const plank = (px - x0) % 3 === 2;
        c = plank ? R[1]! : lit ? R[4]! : R[3]!;
        if (kind === 2 && !plank) c = lit ? S[6]! : S[5]!;
        if (hash3(px, py, 17 + kind) % 11 === 0) c = R[2]!;
      }
      g.plot(px, py, c);
    }
  }
  if (flat) return;
  if (kind === 2) {
    // a faded skull device
    const sx = cx - 2;
    const sy = cy - 5;
    g.fillRect(sx, sy, 5, 4, B[3]!);
    g.fillRect(sx + 1, sy + 4, 3, 2, B[3]!);
    g.plot(sx + 1, sy + 2, INK);
    g.plot(sx + 3, sy + 2, INK);
  } else {
    // iron boss, an old stripe of someone's blood
    g.fillRect(cx - 1, cy - 2, 3, 3, ST[4]!);
    g.plot(cx - (lx < 0 ? 1 : -1), cy - 2, ST[6]!);
    g.plot(cx + (lx < 0 ? 1 : -1), cy, ST[2]!);
    g.line(cx - 3, cy + 4, cx + 2, cy + 6, BL[3]!);
  }
}

/** Longbow of horn and sinew on the far hand: the stave lies across the weaponB bone, which points where it aims. */
function bow(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.weaponB!;
  const pull = num(ctx, 'pull');
  // the stave bends as it is drawn: shorter, deeper
  const H = 19 - Math.round(pull * 2);
  const bend = 46 / (1 + pull * 0.9);
  const stave = (s: number): [number, number] => along(b, 2 - (s * s) / bend + (Math.abs(s) > H - 3 ? (Math.abs(s) - H + 3) * 0.9 : 0), s);
  let prev = rd(stave(-H));
  for (let s = -H + 1; s <= H; s++) {
    const p = rd(stave(s));
    g.line(prev[0], prev[1], p[0], p[1], Math.abs(s) > H - 4 ? B[5]! : R[5]!);
    // thicker in the middle: a second line on the belly side
    if (Math.abs(s) < H - 5) {
      const q = rd(along(b, 3 - (s * s) / bend, s));
      g.plot(q[0], q[1], Math.abs(s) < 3 ? R[2]! : R[3]!);
    }
    prev = p;
  }
  // grip binding
  const [gx, gy] = rd(along(b, 2, 0));
  g.fillRect(gx - 1, gy - 1, 2, 3, R[1]!);
  // the string: straight at rest, drawn back to the near hand
  const a = rd(stave(-H));
  const c = rd(stave(H));
  const hand = ctx.xf.handF;
  const armGone = ctx.state.hidden instanceof Set && (ctx.state.hidden.has('armF') || ctx.state.hidden.has('foreF'));
  if (pull > 0.02 && hand && !armGone) {
    const m = rd([hand.x1, hand.y1]);
    g.line(a[0], a[1], m[0], m[1], BL[3]!);
    g.line(c[0], c[1], m[0], m[1], BL[3]!);
  } else {
    const twang = num(ctx, 'twang');
    const m = rd(along(b, -4 + twang, 0));
    g.line(a[0], a[1], m[0], m[1], BL[3]!);
    g.line(m[0], m[1], c[0], c[1], BL[3]!);
  }
  // the nocked arrow: bone shaft, hair fletching, a filed bone point
  if (num(ctx, 'arrow') > 0 && hand && !armGone) {
    const tail: [number, number] = pull > 0.02 ? [hand.x1, hand.y1] : along(b, -4, 0);
    const ux = Math.sin(b.angle);
    const uy = Math.cos(b.angle);
    const L = 30;
    const tip: [number, number] = [tail[0] + ux * L, tail[1] + uy * L];
    g.line(...rd(tail), ...rd(tip), B[5]!);
    g.plot(...rd(tip), B[7]!);
    g.plot(...rd([tip[0] - ux, tip[1] - uy - 1]), B[6]!);
    g.plot(...rd([tail[0] + ux * 2, tail[1] + uy * 2 - 1]), S[7]!);
    g.plot(...rd([tail[0] + ux * 3, tail[1] + uy * 3 + 1]), S[6]!);
  }
}

function quiver(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.torso!;
  const P = (x: number, y: number) => pt(b, x, y);
  // a hide tube slung across the back, three shafts over the shoulder
  g.fillPolygon([P(-9, -4), P(-6, -3), P(-3, -19), P(-6, -20)], (x, y) => (hash3(x, y, 5) % 7 === 0 ? R[1]! : (x + y) % 4 === 0 ? R[3]! : R[2]!));
  g.line(...rd(P(-9, -4)), ...rd(P(-6, -20)), R[1]!);
  g.line(...rd(P(-4, -16)), ...rd(P(7, -8)), R[1]!);
  for (const [dx, dy, c] of [[-6, -26, S[7]!], [-4, -27, S[6]!], [-2, -25, S[7]!]] as const) {
    g.line(...rd(P(dx + 1, -19)), ...rd(P(dx, dy)), B[4]!);
    g.plot(...rd(P(dx, dy)), c);
    g.plot(...rd(P(dx - 1, dy + 1)), c);
  }
}

/** A scrap of cloak over the shoulders (archer), torn at the hem, lifting with the breath. */
function mantle(g: PixelBuffer, ctx: RigContext, tones: readonly [number, number, number, number]): void {
  const b = ctx.xf.torso!;
  const sway = osc(stepTime(ctx.t, 8), 1600, 1, 1.1);
  const P = (x: number, y: number) => pt(b, x, y);
  const pts: [number, number][] = [P(-5, -21), P(6, -22), P(9, -17), P(7, -12), P(3, -13), P(0, -9 + sway * 0.4), P(-5, -11), P(-9 + sway, -6), P(-8, -15)];
  const top = Math.min(...pts.map((p) => p[1]));
  const bottom = Math.max(...pts.map((p) => p[1]));
  g.fillPolygon(pts, ragFill(Math.round(b.x0), Math.round(top), bottom, tones, 4, 4));
}

/** What a dry skeleton sheds when it hits the floor: the jaw, a few ribs, finger bones, a vertebra or two. */
function debris(g: PixelBuffer, ctx: RigContext, old: boolean): void {
  const pel = ctx.xf.pelvis!;
  const head = ctx.xf.head!;
  const floor = Math.round(pel.y0) + 3;
  const c = (i: number) => B[Math.max(1, i - (old ? 1 : 0))]!;
  // the jaw, teeth up, between the skull and the spine
  const jx = Math.round((head.x0 + ctx.xf.neck!.x0) / 2) - 3;
  g.hline(jx, jx + 6, floor, c(4));
  g.hline(jx + 1, jx + 5, floor - 1, c(5));
  for (let i = 0; i < 3; i++) g.plot(jx + 1 + i * 2, floor - 2, c(6));
  // loose ribs and small bones flung either side of the body
  const bits: readonly (readonly [number, number, number, number])[] = [[-34, 0, 6, 1], [-22, -1, 4, -1], [14, 0, 5, 1], [27, -1, 4, 0], [44, 0, 6, -1], [-48, 0, 3, 0]];
  for (const [dx, dy, len, rise] of bits) {
    const x = Math.round(pel.x0) + dx;
    g.line(x, floor + dy, x + len, floor + dy - rise, c(4));
    g.plot(x, floor + dy, c(5));
    g.plot(x + len, floor + dy - rise, c(6));
  }
  // vertebrae
  g.fillRect(Math.round(pel.x0) - 12, floor - 1, 2, 2, c(4));
  g.fillRect(Math.round(pel.x0) + 34, floor - 1, 2, 2, c(3));
}

const skullOf = (variant: (c: RigContext) => number, table: readonly PixelBuffer[]) => (c: RigContext) => ({ buf: table[variant(c) % table.length]!, pivot: SKULL_PIVOT });

interface RigOpts {
  kind: 'soldier' | 'archer' | 'thrall';
}

const variantOf = (c: RigContext): number => num(c, 'variant');

function buildRig(o: RigOpts): RigDef {
  const soldier = o.kind === 'soldier';
  const archer = o.kind === 'archer';
  const thrall = o.kind === 'thrall';
  const old = (c: RigContext) => thrall || (soldier && variantOf(c) === 2);
  const mat = (c: RigContext) => (old(c) ? OLD_BONE : BONE);
  const boneOf = (shift: number, r0: number, r1: number, twin = false): NonNullable<Part['draw']> => {
    const a = bonyLimb(BONE, shift, r0, r1, twin);
    const z = bonyLimb(OLD_BONE, shift, r0, r1, twin);
    return (g, b, c) => (old(c) ? z : a)(g, b, c);
  };
  const tabardTones = (c: RigContext): readonly [number, number, number, number] =>
    thrall ? [S[4]!, S[5]!, S[6]!, S[7]!] : archer ? [R[1]!, R[2]!, R[3]!, R[4]!] : variantOf(c) === 1 ? [S[3]!, S[4]!, S[5]!, S[6]!] : variantOf(c) === 2 ? [V[0]!, V[1]!, V[2]!, V[3]!] : [BL[1]!, BL[2]!, BL[3]!, BL[4]!];
  const parts: Part[] = [
    { id: 'quiver', bone: 'torso', z: 3, visible: () => archer, draw: (g, _b, c) => quiver(g, c) },
    { id: 'armB', bone: 'armB', z: 4, draw: boneOf(-1, 1.5, 1.2) },
    { id: 'foreB', bone: 'foreB', z: 5, draw: boneOf(-1, 1.6, 1.3, true) },
    { id: 'handB', bone: 'handB', z: 6, draw: boneClaw(-1) },
    { id: 'thighB', bone: 'thighB', z: 7, draw: boneOf(-1, 1.7, 1.4) },
    { id: 'shinB', bone: 'shinB', z: 8, draw: boneOf(-1, 1.9, 1.5, true) },
    { id: 'footB', bone: 'footB', z: 8, draw: (g, b, c) => limb(g, b, 1.2, 0.9, mat(c), c.light, -1, -1, b.len) },
    { id: 'spine', bone: 'torso', z: 10, draw: (g, _b, c) => spineAndRibs(g, c, old(c), thrall ? V[6]! : undefined) },
    { id: 'pelvis', bone: 'pelvis', z: 11, sprite: (c) => ({ buf: old(c) ? PELVIS_OLD : PELVIS, pivot: [5, 1] }) },
    { id: 'thighF', bone: 'thighF', z: 12, draw: boneOf(0, 1.9, 1.5) },
    { id: 'kneeSinew', bone: 'thighF', z: 12.5, draw: sinew(19, 1.5, 3, thrall ? V[3]! : BL[2]!) },
    { id: 'shinF', bone: 'shinF', z: 13, draw: boneOf(0, 2.0, 1.6, true) },
    {
      id: 'footF', bone: 'footF', z: 13, draw: (g, b, c) => {
        limb(g, b, 1.4, 1.0, mat(c), c.light, 0, -1, b.len);
        const [x, y] = along(b, b.len, 0);
        g.plot(Math.round(x) + 1, Math.round(y), B[4]!);
      },
    },
    { id: 'tabard', bone: 'pelvis', z: 14, draw: (g, _b, c) => tabard(g, c, tabardTones(c), soldier && variantOf(c) !== 1, archer || thrall || (soldier && variantOf(c) === 1)) },
    { id: 'neck', bone: 'neck', z: 15, visible: (c) => !num(c, 'fallen'), draw: boneOf(-1, 1.4, 1.3) },
    { id: 'debris', bone: 'pelvis', z: 2, visible: (c) => num(c, 'fallen') > 0, draw: (g, _b, c) => debris(g, c, old(c)) },
    { id: 'mantle', bone: 'torso', z: 16, visible: () => archer, draw: (g, _b, c) => mantle(g, c, [R[1]!, R[2]!, R[3]!, R[4]!]) },
    { id: 'rags', bone: 'torso', z: 16, visible: (c) => soldier && variantOf(c) === 1, draw: (g, _b, c) => mantle(g, c, [S[3]!, S[4]!, S[5]!, S[6]!]) },
    { id: 'jaw', bone: 'jaw', z: 19, visible: (c) => !(soldier && variantOf(c) === 1) && !num(c, 'fallen'), sprite: (c) => ({ buf: old(c) ? JAW_OLD : JAW, pivot: [0, 0] }) },
    {
      id: 'skull', bone: 'head', z: 20,
      sprite: thrall ? { buf: SKULL_THRALL, pivot: SKULL_PIVOT } : soldier ? skullOf(variantOf, [SKULL, SKULL_BROKEN, SKULL_OLD]) : { buf: SKULL, pivot: SKULL_PIVOT },
    },
    { id: 'helmKettle', bone: 'head', z: 21, visible: (c) => soldier && variantOf(c) === 0, sprite: { buf: HELM_KETTLE, pivot: HELM_KETTLE_PIVOT } },
    { id: 'helmNasal', bone: 'head', z: 21, visible: (c) => soldier && variantOf(c) === 2, sprite: { buf: HELM_NASAL, pivot: HELM_NASAL_PIVOT } },
    { id: 'hood', bone: 'head', z: 21, visible: () => archer, sprite: { buf: HOOD, pivot: HOOD_PIVOT } },
    {
      // a rag tied round the brow, its tails trailing (ragged variant)
      id: 'headband', bone: 'head', z: 21, visible: (c) => soldier && variantOf(c) === 1,
      draw: (g, b, c) => {
        const sway = Math.round(osc(stepTime(c.t, 8), 1100, 1.5));
        g.line(...rd(pt(b, -4, -7)), ...rd(pt(b, 8, -8)), BL[3]!);
        g.line(...rd(pt(b, -4, -6)), ...rd(pt(b, 4, -7)), BL[2]!);
        g.line(...rd(pt(b, -4, -7)), ...rd(pt(b, -8, -4 + sway)), BL[3]!);
        g.line(...rd(pt(b, -4, -6)), ...rd(pt(b, -7, -1 + sway)), BL[2]!);
      },
    },
    { id: 'shield', bone: 'weaponB', z: 24, visible: () => soldier, draw: (g, _b, c) => shield(g, c, variantOf(c)) },
    { id: 'bow', bone: 'weaponB', z: 24, visible: () => archer, draw: (g, _b, c) => bow(g, c) },
    { id: 'sword', bone: 'weaponF', z: 28, visible: () => soldier, draw: (g, _b, c) => sword(g, c, variantOf(c)) },
    { id: 'armF', bone: 'armF', z: 30, draw: boneOf(0, 1.7, 1.4) },
    { id: 'shoulderSinew', bone: 'armF', z: 30.5, draw: sinew(3, -1.5, 4, thrall ? V[3]! : BL[2]!) },
    { id: 'foreF', bone: 'foreF', z: 31, draw: boneOf(0, 1.8, 1.4, true) },
    { id: 'handF', bone: 'handF', z: 32, draw: boneClaw(0, thrall ? 7 : 5) },
    { id: 'pauldron', bone: 'armF', z: 33, visible: (c) => soldier && variantOf(c) !== 1, draw: (g, _b, c) => pauldron(g, c, variantOf(c) === 2) },
    {
      // the binding of the spell: violet thread wound round wrists and brow (thrall)
      id: 'bindings', bone: 'foreF', z: 34, visible: () => thrall,
      draw: (g, b) => {
        for (const d of [9, 11]) {
          const [x, y] = rd(along(b, d, 1.5));
          const [x2, y2] = rd(along(b, d + 1, -1.5));
          g.line(x, y, x2, y2, V[4]!);
        }
        g.plot(...rd(along(b, 10, 1.5)), V[6]!);
      },
    },
  ];
  const ichor = thrall ? V : BL;
  return { skeleton: SK, parts, stumps: { '*': boneStumpOf(1, ichor), neck: neckStumpOf(1, ichor), head: neckStumpOf(1, ichor) }, stumpZ: 29 };
}

// ---- stances and animations ------------------------------------------------------------------------------------

const SOLDIER: HStyle = {
  sk: SK,
  trunk: { pelvis: 0.1, torso: 0.38, neck: -0.3, head: -0.12, handB: 0.3 },
  limbs: { armF: -0.4, foreF: 0.62, weaponF: 1.7, armB: 0.62, foreB: 1.62, weaponB: FWD, thighF: 0.4, shinF: -0.22, footF: 1.5, thighB: -0.3, shinB: 0.02, footB: 1.52 },
  breath: 1400,
  hip: 40,
};

/** jaw chatters in bursts */
const chatter = (t: number): number => (Math.floor(t / 125) % 8 < 3 ? (Math.floor(t / 125) % 2 ? -0.35 : 0) : 0);

/** Overhead diagonal cut with the near arm: raise behind the head, chop through, drag low, recover. */
function slashAnim(st: HStyle, duration = 720, reach = 26): HAnim {
  return clip(
    st,
    [
      { at: 0 },
      {
        at: 0.3,
        ease: ease.out,
        trunk: { torso: -0.3, head: 0.12, pelvis: -0.05 },
        limbs: { armF: 2.75, foreF: 3.55, weaponF: 4.0, thighF: 0.25, shinF: -0.25, thighB: -0.4, shinB: -0.15, armB: 0.6, foreB: 1.4 },
        root: [-3, 0],
      },
      {
        at: 0.44,
        ease: ease.in,
        trunk: { torso: 0.16, head: -0.1, pelvis: 0.04, jaw: -0.5 },
        limbs: { armF: 1.35, foreF: 1.25, weaponF: 1.15, thighF: 0.62, shinF: -0.1, thighB: -0.45, shinB: -0.25, armB: -0.2, foreB: 0.7 },
        root: [7, 0],
      },
      {
        at: 0.58,
        ease: ease.out,
        trunk: { torso: 0.22, head: -0.05, pelvis: 0.05, jaw: -0.3 },
        limbs: { armF: 0.6, foreF: 0.6, weaponF: 0.3, thighF: 0.64, shinF: -0.12, thighB: -0.45, shinB: -0.25, armB: -0.3, foreB: 0.6 },
        root: [8, 0],
      },
      { at: 0.74, ease: ease.inOut, trunk: { torso: 0.18 }, limbs: { armF: 0.4, foreF: 0.6, weaponF: 0.5, thighF: 0.6, shinF: -0.15, thighB: -0.42, shinB: -0.2 }, root: [6, 0] },
      { at: 1, ease: ease.inOut },
    ],
    { duration, marks: { impact: 0.44 }, smear: { bone: 'weaponF', from: reach - 2, to: reach + 1, start: 0.44, end: 0.58 }, swapArm: true },
  );
}

/** Shove with whatever the far arm holds (shield, bow, a bare forearm): coil, ram, recover. */
function shoveAnim(st: HStyle, duration = 640): HAnim {
  return clip(
    st,
    [
      { at: 0 },
      {
        at: 0.28,
        ease: ease.out,
        trunk: { torso: -0.2, pelvis: -0.05, head: 0.1 },
        limbs: { armB: -0.5, foreB: 1.3, armF: -0.7, foreF: 0.2, weaponF: 1.2, thighF: 0.2, shinF: -0.35, thighB: -0.35, shinB: -0.2 },
        root: [-4, 0],
      },
      {
        at: 0.42,
        ease: ease.in,
        trunk: { torso: 0.3, pelvis: 0.1, head: -0.15 },
        limbs: { armB: 1.25, foreB: 1.5, armF: -0.9, foreF: -0.3, weaponF: 0.6, thighF: 0.75, shinF: -0.05, thighB: -0.6, shinB: -0.35 },
        root: [10, 0],
      },
      { at: 0.6, ease: ease.out, trunk: { torso: 0.34, pelvis: 0.1 }, limbs: { armB: 1.2, foreB: 1.45, armF: -0.8, foreF: -0.1, weaponF: 0.7, thighF: 0.75, shinF: -0.05, thighB: -0.6, shinB: -0.35 }, root: [11, 0] },
      { at: 1, ease: ease.inOut },
    ],
    { duration, marks: { impact: 0.42 } },
  );
}

function commonAnims(st: HStyle): Record<string, HAnim> {
  return {
    idle: idleAnim(st, (t) => ({ jaw: chatter(t) })),
    ...stockAnims(st, { walk: { period: 760, stride: 0.45, lean: 0.06 }, // it lands with the sword along its side and the off arm across the ribs, so the skull lies clear of both
      death: { scatter: true, trunk: { head: -0.55 }, arms: { armF: FWD - 0.12, foreF: FWD + 0.08, weaponF: FWD - 0.03, armB: FWD - 0.5, foreB: FWD + 0.45 } },
    }),
  };
}

const SIZE = { w: 216, h: 128, origin: [108, 120] as const, sheetStep: 106 };
const ANCHOR_BONE = { head: 'head', eye: 'head', mouth: 'head', hand: 'handF', weapon: 'weaponF', offhand: 'handB', muzzle: 'weaponB' } as const;

const GIB_POSE = key(SOLDIER, { abs: true, limbs: { foreF: 0.15, weaponF: 0.5, foreB: 0.2, weaponB: 0.4, footF: FWD, footB: FWD } });

const humanoidAnchors: CreatureModel['anchors'] = (xf) => ({
  head: [xf.head!.x0 + 3, xf.head!.y0 - 6],
  chest: [(xf.torso!.x0 + xf.torso!.x1) / 2 + 3, (xf.torso!.y0 + xf.torso!.y1) / 2],
  hand: [xf.handF!.x1, xf.handF!.y1],
  offhand: [xf.handB!.x1, xf.handB!.y1],
  weapon: [xf.weaponF!.x1, xf.weaponF!.y1],
  feet: [xf.pelvis!.x0, 0],
  top: [xf.head!.x1, xf.head!.y1 - 4],
});

const PARTS = ['head', 'armL', 'armR', 'legL', 'legR'] as const;
const PART_BONE = { head: 'head', armR: 'armF', armL: 'armB', legR: 'thighF', legL: 'thighB' } as const;
const SEVERABLE = ['head', 'armL', 'armR', 'legL', 'legR'] as const;

export const skeletonSoldier: CreatureModel = {
  id: 'skeleton_soldier',
  ...SIZE,
  rig: buildRig({ kind: 'soldier' }),
  partBone: PART_BONE,
  parts: PARTS,
  severable: SEVERABLE,
  anims: finishAnims(SOLDIER, {
    ...commonAnims(SOLDIER),
    swing_light: slashAnim(SOLDIER),
    slam: shoveAnim(SOLDIER),
  }),
  emissive: [T[7]!],
  blood: 'undead',
  anchors: humanoidAnchors,
  anchorBone: ANCHOR_BONE,
  variants: 3,
  gibPose: GIB_POSE,
  slots: 1,
  height: 88,
};

// ---- archer ----------------------------------------------------------------------------------------------------

const ARCHER: HStyle = {
  sk: SK,
  trunk: { pelvis: 0.06, torso: 0.24, neck: -0.2, head: -0.1 },
  limbs: { armF: -0.25, foreF: 0.45, weaponF: 1.6, armB: 0.45, foreB: 0.95, weaponB: 1.05, thighF: 0.32, shinF: -0.18, footF: 1.5, thighB: -0.28, shinB: 0.0, footB: 1.52 },
  breath: 1500,
  hip: 40,
};

/** Raise the bow, draw to the jaw, hold, loose. `aim` lengthens the hold (aimed shot shares the clip). */
function shootAnim(st: HStyle, duration = 980): HAnim {
  const frame = 1000 / 12;
  const release = Math.round((0.66 * duration) / frame) * frame;
  return clip(
    st,
    [
      { at: 0 },
      { at: 0.2, ease: ease.out, trunk: { torso: -0.14, head: 0.04 }, limbs: { armB: 1.5, foreB: 1.52, weaponB: FWD + 0.04, armF: 1.3, foreF: 1.5 } },
      { at: 0.5, ease: ease.inOut, trunk: { torso: -0.26, head: 0.08, pelvis: -0.04 }, limbs: { armB: 1.55, foreB: 1.56, weaponB: FWD + 0.06, armF: -1.95, foreF: 1.62, thighB: -0.36 }, root: [-1, 0] },
      { at: 0.655, ease: ease.linear, trunk: { torso: -0.28, head: 0.08, pelvis: -0.04 }, limbs: { armB: 1.56, foreB: 1.57, weaponB: FWD + 0.06, armF: -2.0, foreF: 1.64, thighB: -0.36 }, root: [-1, 0] },
      // loose: the string hand flies back, the bow arm kicks forward
      { at: 0.72, ease: ease.out, trunk: { torso: -0.2, head: 0.04 }, limbs: { armB: 1.5, foreB: 1.62, weaponB: FWD + 0.25, armF: -2.1, foreF: -0.6, thighB: -0.36 }, root: [0, 0] },
      { at: 0.86, ease: ease.inOut, trunk: { torso: -0.1 }, limbs: { armB: 1.2, foreB: 1.4, weaponB: FWD + 0.1, armF: -0.9, foreF: 0.2 } },
      { at: 1, ease: ease.inOut },
    ],
    {
      duration,
      marks: { nock: 0.2, release: 0.66 },
      state: (t) => {
        const drawing = t > duration * 0.2 && t < release;
        const pull = drawing ? Math.min(1, (t - duration * 0.2) / (duration * 0.3)) : 0;
        const since = t - release;
        return { pull, arrow: t > duration * 0.1 && t < release ? 1 : 0, twang: since >= 0 && since < 240 ? [3, -2, 1][Math.floor(since / 80)]! : 0 };
      },
      layer: (t) => (t > duration * 0.5 && t < release ? { angles: { foreF: Math.floor(t / 60) % 2 ? 0.02 : -0.02 } } : {}),
    },
  );
}

export const skeletonArcher: CreatureModel = {
  id: 'skeleton_archer',
  ...SIZE,
  rig: buildRig({ kind: 'archer' }),
  partBone: PART_BONE,
  parts: PARTS,
  severable: SEVERABLE,
  anims: finishAnims(ARCHER, {
    ...commonAnims(ARCHER),
    shoot: shootAnim(ARCHER),
    slam: shoveAnim(ARCHER),
  }),
  emissive: [T[7]!],
  blood: 'undead',
  anchors: (xf, s) => ({ ...humanoidAnchors!(xf, s), muzzle: [xf.weaponB!.x0 + 12, xf.weaponB!.y0] }),
  anchorBone: ANCHOR_BONE,
  gibPose: GIB_POSE,
  slots: 1,
  height: 86,
};

// ---- summoned bone thrall (fights on the hero's side) ----------------------------------------------------------

const THRALL: HStyle = {
  sk: SK,
  trunk: { pelvis: 0.12, torso: 0.46, neck: -0.34, head: -0.1, handF: 0.3, handB: 0.3 },
  limbs: { armF: 0.5, foreF: 1.3, weaponF: 1.6, armB: 0.2, foreB: 1.0, weaponB: FWD, thighF: 0.42, shinF: -0.25, footF: 1.5, thighB: -0.32, shinB: 0.0, footB: 1.52 },
  breath: 1700,
  hip: 40,
};

/** Bare-handed rake: the near claw comes over the top, the far one follows. */
function rakeAnim(st: HStyle, duration = 640): HAnim {
  return clip(
    st,
    [
      { at: 0 },
      { at: 0.3, ease: ease.out, trunk: { torso: -0.28, head: 0.1 }, limbs: { armF: 2.5, foreF: 3.2, armB: 0.9, foreB: 1.6, thighF: 0.25, shinF: -0.3 }, root: [-3, 0] },
      { at: 0.44, ease: ease.in, trunk: { torso: 0.3, head: -0.1, jaw: -0.6 }, limbs: { armF: 1.2, foreF: 0.9, armB: 0.2, foreB: 1.2, thighF: 0.7, shinF: -0.1, thighB: -0.55, shinB: -0.3 }, root: [7, 0] },
      { at: 0.6, ease: ease.out, trunk: { torso: 0.36, jaw: -0.3 }, limbs: { armF: 0.5, foreF: 0.3, armB: 1.3, foreB: 1.2, thighF: 0.72, shinF: -0.1, thighB: -0.55, shinB: -0.3 }, root: [8, 0] },
      { at: 1, ease: ease.inOut },
    ],
    { duration, marks: { impact: 0.44 }, smear: { bone: 'handF', from: 5, to: 8, start: 0.44, end: 0.6 }, swapArm: true },
  );
}

export const boneThrall: CreatureModel = {
  id: 'summoned_bone_thrall',
  ...SIZE,
  rig: buildRig({ kind: 'thrall' }),
  partBone: PART_BONE,
  parts: PARTS,
  severable: SEVERABLE,
  anims: finishAnims(THRALL, {
    ...commonAnims(THRALL),
    swing_light: rakeAnim(THRALL),
    slam: shoveAnim(THRALL),
  }),
  emissive: [V[6]!, V[5]!],
  blood: 'violet',
  anchors: humanoidAnchors,
  anchorBone: ANCHOR_BONE,
  gibPose: GIB_POSE,
  slots: 1,
  height: 84,
};

