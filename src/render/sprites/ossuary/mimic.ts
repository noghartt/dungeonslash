// mimic: a chest that was never a chest. Iron-bound oak on four stubby crab legs; the lid is an upper jaw, both
// rims are fangs, the inside is a wet gullet with one patient eye in it and a tongue as long as two ranks.
//
// Body plan `amorphous`: `core` (the gullet; vital, nothing to see go) and `mass` (lid and planks): once the mass
// is destroyed the lid is torn off at the hinges, the staves are staved in and the gullet shows through.
// `transform` is the REVEAL: it starts as a closed, innocent chest and bursts open (play it when the fight begins).

import type { PixelBuffer } from '../../pixel/buffer';
import { INK } from '../../pixel/palette';
import { hash3 } from '../../pixel/prng';
import { ease, sampleClip, skeleton, stepTime, type Clip, type Part, type Pose, type RigContext, type RigDef } from '../../pixel/rig';
import { B, BL, F, G, R, S, SK, ST, V, along, local, lostPart, num, pt, rd, str } from './kit/draw';
import type { Anim, CreatureModel } from './kit/model';

const UP = Math.PI;
const FWD = Math.PI / 2;
const HALF = 25;
const TALL = 27;
const LID = 50;

const SKEL = skeleton([
  { name: 'body', offset: [0, -4], len: TALL, angle: UP },
  { name: 'lid', parent: 'body', offset: [-HALF, -TALL], len: LID, angle: FWD },
  { name: 't0', parent: 'body', offset: [-4, -TALL - 2], len: 14, angle: FWD },
  { name: 't1', parent: 't0', offset: [14, 0], len: 14, angle: FWD },
  { name: 't2', parent: 't1', offset: [14, 0], len: 11, angle: FWD },
  { name: 't3', parent: 't2', offset: [11, 0], len: 10, angle: FWD },
]);

/** Old oak staves under iron straps; `ly` runs 0 (top) .. 1 (bottom) of the piece, `lit` marks the lit top. */
function wood(lx: number, v: number, seed: number, lightLeft: boolean, broken: boolean): number {
  const stave = ((Math.round(lx) + 70) % 7 + 7) % 7;
  if (broken && hash3(Math.round(lx / 3), Math.round(v * 6), seed) % 6 === 0) return 0;
  if (stave === 0) return R[1]!;
  let c = v < 0.18 ? R[5]! : v < 0.55 ? R[4]! : v < 0.85 ? R[3]! : R[2]!;
  if ((stave === 1) === lightLeft && v < 0.6) c = v < 0.18 ? R[6]! : R[5]!;
  const n = hash3(Math.round(lx), Math.round(v * 22), seed) % 13;
  if (n === 0) c = R[2]!;
  if (n === 1 && v > 0.6) c = S[3]!; // damp
  return c;
}

function strap(lx: number, edge: number, lightLeft: boolean): number {
  const n = hash3(Math.round(lx), edge, 7) % 9;
  if (n === 0) return R[4]!;
  return edge === 0 ? ST[5]! : edge === 2 ? ST[1]! : lightLeft === lx < 0 ? ST[4]! : ST[3]!;
}

function drawBody(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.body!;
  const broken = lostPart(ctx, 'mass');
  const lightLeft = ctx.light[0] < 0;
  const P = (x: number, y: number) => pt(b, x, y);
  g.fillPolygon([P(-HALF, 0), P(HALF, 0), P(HALF, -TALL), P(-HALF, -TALL)], (x, y) => {
    const [lx, ly] = local(b, x, y);
    const v = (ly + TALL) / TALL;
    const row = Math.round(ly);
    if (row >= -5 && row <= -3) return strap(lx, row + 5, lightLeft);
    if (row >= -(TALL - 4) && row <= -(TALL - 6)) return strap(lx, row + TALL - 4, lightLeft);
    if (Math.abs(lx) > HALF - 3) return strap(ly, Math.abs(lx) > HALF - 1.2 ? 2 : 1, lightLeft);
    const c = wood(lx, v, 3, lightLeft, broken);
    // staved in: the holes show the meat behind the planks
    return c === 0 ? (hash3(x, y, 9) % 3 ? BL[2]! : V[1]!) : c;
  });
  // rivets, and the brass lock plate with its keyhole (the bait)
  for (const lx of [-HALF + 4, -HALF + 13, HALF - 13, HALF - 4]) for (const ly of [-4, -(TALL - 5)]) g.plot(...rd(P(lx, ly)), ST[7]!);
  const [kx, ky] = rd(P(HALF - 7, -TALL / 2 + 1));
  g.fillRect(kx - 2, ky - 3, 5, 7, G[3]!);
  g.plot(kx - 2, ky - 3, G[4]!);
  g.vline(kx + 2, ky - 3, ky + 3, G[1]!);
  g.plot(kx, ky - 1, INK);
  g.plot(kx, ky, INK);
  g.plot(kx, ky + 1, INK);
  if (broken) {
    // splinters standing out of the wreck
    for (const [lx, h] of [[-12, 4], [-3, 6], [6, 3]] as const) g.line(...rd(P(lx, -TALL)), ...rd(P(lx + 1, -TALL - h)), R[4]!);
  }
}

/** A row of fangs along a rim. `sign` +1 hangs them (upper jaw), -1 stands them up (lower). */
function fangs(g: PixelBuffer, b: Parameters<typeof pt>[0], x0: number, x1: number, y: number, sign: 1 | -1, seed: number): void {
  // gums first
  g.line(...rd(pt(b, x0, y)), ...rd(pt(b, x1, y)), BL[3]!);
  for (let x = x0, i = 0; x <= x1; x += 5, i++) {
    const h = 4 + (hash3(i, seed, 5) % 4) + (x > x1 - 11 ? 3 : 0);
    const lean = (hash3(i, seed, 6) % 3) - 1;
    const base = rd(pt(b, x, y + sign));
    const tip = rd(pt(b, x + lean * 0.5, y + sign * h));
    g.line(base[0], base[1], tip[0], tip[1], B[6]!);
    const b2 = rd(pt(b, x + 1, y + sign));
    const t2 = rd(pt(b, x + 1 + lean * 0.3, y + sign * (h - 2)));
    g.line(b2[0], b2[1], t2[0], t2[1], B[4]!);
    g.plot(tip[0], tip[1], B[7]!);
  }
}

function drawLid(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.lid!;
  const lightLeft = ctx.light[0] < 0;
  const P = (x: number, y: number) => pt(b, x, y);
  // a domed lid in its own rest space: x runs from the hinge to the lip, y up is negative
  const pts = [P(0, 1), P(LID, 1), P(LID, -6), P(LID - 7, -12), P(8, -12), P(0, -7)];
  g.fillPolygon(pts, (x, y) => {
    const [lx, ly] = local(b, x, y);
    const v = (ly + 12) / 13;
    const cx = lx - HALF;
    if (Math.round(ly) >= -1) return strap(cx, ly > 0 ? 2 : 1, lightLeft);
    if (Math.abs(cx + 14) < 1.5 || Math.abs(cx - 14) < 1.5) return strap(ly, Math.abs(cx) > 14 ? 2 : 0, lightLeft);
    return wood(cx, v, 11, lightLeft, false) || R[2]!;
  });
  g.line(...rd(P(9, -12)), ...rd(P(LID - 8, -12)), R[6]!);
  // the hasp that pretends to hold it shut
  const [hx, hy] = rd(P(LID - 6, 0));
  g.fillRect(hx - 1, hy - 1, 3, 4, G[3]!);
  g.plot(hx - 1, hy - 1, G[4]!);
}

function drawGullet(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.body!;
  const lid = ctx.xf.lid!;
  const open = lid.delta - b.delta;
  const broken = lostPart(ctx, 'mass');
  if (!broken && Math.abs(open) < 0.04) return;
  const P = (x: number, y: number) => pt(b, x, y);
  const hinge = P(-HALF, -TALL);
  const lip = broken ? P(HALF, -TALL - 16) : pt(lid, LID, 0);
  const far = broken ? P(-HALF + 4, -TALL - 13) : pt(lid, 4, 0);
  // the inside of the mouth: wet red at the rim, violet-black down the throat
  g.fillPolygon([hinge, far, lip, P(HALF, -TALL), P(-HALF, -TALL)], (x, y) => {
    const [lx, ly] = local(b, x, y);
    const depth = (HALF - lx) / (HALF * 2);
    const h = -(ly + TALL);
    if (broken && h > 9 + (hash3(Math.round(lx / 2), 1, 5) % 5)) return 0;
    if (depth > 0.72) return V[0]!;
    if (depth > 0.5) return (x + y) % 2 ? V[1]! : BL[1]!;
    if (h < 2) return BL[2]!;
    return hash3(Math.round(lx / 2), Math.round(ly / 2), 4) % 5 === 0 ? BL[4]! : BL[3]!;
  });
  // ridges of the palate
  for (let i = 0; i < 3; i++) {
    const a = P(-4 + i * 7, -TALL - 1);
    const c: [number, number] = [a[0] + (lip[0] - a[0]) * 0.25, a[1] + (lip[1] - a[1]) * 0.45];
    if (Math.abs(open) > 0.3 || broken) g.line(...rd(a), ...rd(c), BL[1]!);
  }
  // the eye: deep in, never blinking for long
  const blink = Math.floor(stepTime(ctx.t, 8) / 125) % 29 === 0;
  const dead = str(ctx, 'anim') === 'dead';
  const e = rd([hinge[0] + (lip[0] - hinge[0]) * 0.24 + 5, hinge[1] + (lip[1] - hinge[1]) * 0.3 - 1 + (broken ? 2 : 0)]);
  if ((Math.abs(open) > 0.1 || broken) && !blink) {
    g.fillRect(e[0] - 1, e[1] - 1, 4, 3, dead ? S[5]! : SK[7]!);
    g.plot(e[0] - 1, e[1] - 1, dead ? S[4]! : SK[6]!);
    g.plot(e[0] + 2, e[1] + 1, dead ? S[4]! : SK[5]!);
    g.vline(e[0] + (dead ? 0 : 1), e[1] - 1, e[1] + 1, INK);
  }
}

function drawTongue(g: PixelBuffer, ctx: RigContext): void {
  const segs = ['t0', 't1', 't2', 't3'].map((n) => ctx.xf[n]!);
  const radii = [3.6, 3.2, 2.6, 2.0, 1.2];
  segs.forEach((b, i) => {
    // thinner when stretched: a lash is a rope, not a slab
    const k = b.len / [14, 14, 11, 10][i]!;
    const r0 = Math.max(1.2, radii[i]! / Math.sqrt(k));
    const r1 = Math.max(1, radii[i + 1]! / Math.sqrt(k));
    g.capsule(b.x0, b.y0, b.x1, b.y1, r0, r1, (s, _t, x, y) => {
      if (s > 0.55) return BL[6]!;
      if (s > 0.1) return BL[5]!;
      if (s > -0.5) return (x + y) % 3 === 0 ? BL[5]! : BL[4]!;
      return BL[2]!;
    }, ctx.light);
    // barbs along the top
    const [bx, by] = rd(along(b, b.len * 0.5, r0 + 0.5));
    g.plot(bx, by, B[5]!);
  });
  // forked tip
  const tip = segs[3]!;
  g.line(...rd(along(tip, tip.len, 0)), ...rd(along(tip, tip.len + 3, 1.5)), BL[5]!);
  g.line(...rd(along(tip, tip.len, 0)), ...rd(along(tip, tip.len + 3, -1.5)), BL[4]!);
  // a rope of spit from the lip
  const b = ctx.xf.body!;
  const d = Math.floor(stepTime(ctx.t, 8) / 125) % 10;
  if (d < 6 && !num(ctx, 'closed')) {
    const [x, y] = rd(pt(b, HALF - 4, -TALL + 2));
    for (let i = 0; i < Math.min(5, d + 1); i++) g.plot(x + 1, y + i, i === Math.min(4, d) ? S[9]! : S[7]!);
  }
  // spit gathering behind the teeth before it is thrown
  const spit = num(ctx, 'spit');
  if (spit > 0) {
    const [sx, sy] = rd(pt(b, HALF - 6, -TALL - 4));
    const r = Math.round(1 + spit * 3);
    g.fillEllipse(sx - r, sy - r, r * 2 + 1, r * 2 + 1, (x, y) => (x - sx + (y - sy) < -1 ? SK[7]! : (x + y) % 2 ? SK[5]! : SK[6]!));
  }
}

function drawLegs(g: PixelBuffer, ctx: RigContext): void {
  if (num(ctx, 'closed') > 0.5) return;
  const b = ctx.xf.body!;
  const anim = str(ctx, 'anim', 'idle');
  const moving = anim === 'walk' || anim === 'advance' || anim === 'retreat';
  const f = Math.floor((moving ? num(ctx, 'animT') : ctx.t) / (moving ? 70 : 250));
  const dead = anim === 'dead';
  const floor = Math.round(ctx.xf.body!.y0 + 4 - (ctx.state.lift as number | undefined ?? 0));
  [-HALF + 5, -8, 8, HALF - 4].forEach((lx, i) => {
    const [x0, y0] = rd(pt(b, lx, 0));
    const up = !dead && (moving ? (f + i) % 2 === 0 : (f + i * 3) % 9 === 0) ? 1 : 0;
    const foot = dead ? y0 + 1 : Math.max(y0 + 1, floor - up);
    const kx = x0 + (lx < 0 ? -3 : 3);
    // a jointed, chitinous little leg: knee out, claw down
    g.line(x0, y0, kx, Math.round((y0 + foot) / 2) - 1, i % 2 ? F[2]! : F[3]!);
    g.line(kx, Math.round((y0 + foot) / 2) - 1, kx + (lx < 0 ? -1 : 1), foot, i % 2 ? F[1]! : F[2]!);
    g.plot(kx + (lx < 0 ? -2 : 2), foot, B[5]!);
  });
}

const parts: Part[] = [
  { id: 'legs', bone: 'body', z: 2, draw: (g, _b, c) => drawLegs(g, c) },
  { id: 'gullet', bone: 'body', z: 5, draw: (g, _b, c) => drawGullet(g, c) },
  { id: 'tongue', bone: 't0', z: 10.5, visible: (c) => num(c, 'closed') < 0.5, draw: (g, _b, c) => drawTongue(g, c) },
  { id: 'body', bone: 'body', z: 10, draw: (g, _b, c) => drawBody(g, c) },
  { id: 'lowerTeeth', bone: 'body', z: 11, visible: (c) => num(c, 'closed') < 0.5, draw: (g, b) => fangs(g, b, -HALF + 9, HALF - 1, -TALL, -1, 3) },
  { id: 'lid', bone: 'lid', z: 12, visible: (c) => !lostPart(c, 'mass'), draw: (g, _b, c) => drawLid(g, c) },
  { id: 'upperTeeth', bone: 'lid', z: 13, visible: (c) => !lostPart(c, 'mass') && num(c, 'closed') < 0.5, draw: (g, b) => fangs(g, b, 11, LID - 1, 1, 1, 8) },
  {
    // the hinges, torn, when the lid is gone
    id: 'hingeStump', bone: 'body', z: 14, visible: (c) => lostPart(c, 'mass'),
    draw: (g, b) => {
      const [x, y] = rd(pt(b, -HALF + 1, -TALL));
      g.fillRect(x - 1, y - 3, 4, 4, ST[3]!);
      g.plot(x, y - 4, ST[5]!);
      g.line(x + 3, y - 2, x + 7, y - 5, R[4]!);
      g.line(x + 2, y - 3, x + 3, y - 8, R[3]!);
      g.plot(x + 1, y + 1, BL[3]!);
      g.plot(x + 1, y + 2, BL[2]!);
    },
  },
];

const RIG: RigDef = { skeleton: SKEL, parts };

// ---- animation ---------------------------------------------------------------------------------------------------

interface M {
  /** lid opening, radians (0 shut) */
  lid?: number;
  /** body pitch (+ forward) */
  body?: number;
  root?: readonly [number, number];
  /** tongue: the four joint angles and the stretch of every segment */
  tongue?: readonly [number, number, number, number];
  reach?: number;
}

/** Tongue coiled in the mouth with the tip lolling over the teeth. */
const COILED: readonly [number, number, number, number] = [0.1, -0.2, -1.1, -0.45];
const LIMP: readonly [number, number, number, number] = [0, -0.3, -1.0, -0.2];

function mp(m: M): Pose {
  const t = m.tongue ?? COILED;
  const r = m.reach ?? 1;
  return {
    root: m.root ?? [0, 0],
    angles: { body: m.body ?? 0, lid: m.lid ?? 0.2, t0: t[0], t1: t[1], t2: t[2], t3: t[3] },
    stretch: { t0: r, t1: r, t2: r, t3: r },
  };
}

function mclip(duration: number, keys: readonly (M & { at: number; ease?: (t: number) => number })[], extra: Partial<Anim> & { marks?: Record<string, number> } = {}): Anim {
  const frame = 1000 / 12;
  const snap = (at: number): number => (at <= 0 || at >= 1 ? at : Math.min(1, (Math.round((at * duration) / frame) * frame) / duration));
  const c: Clip = { duration, loop: false, fps: 12, keys: keys.map((k) => ({ at: snap(k.at), ease: k.ease, pose: mp(k) })) };
  const marks: Record<string, number> = {};
  for (const [k, v] of Object.entries(extra.marks ?? {})) marks[k] = Math.ceil(snap(v) * duration);
  return { duration, ...extra, marks: extra.marks ? marks : undefined, pose: (t) => sampleClip(c, t) };
}

const flash = (t: number): number => (t < 80 ? 0.8 : t < 165 ? 0.45 : 0);
const REST: M = { lid: 0.2 };

const idle: Anim = {
  duration: 1600,
  loop: true,
  pose: (_t, s) => {
    const t = stepTime(s.clock, 8);
    const breathe = Math.sin((t / 1600) * Math.PI * 2);
    const flick = Math.floor(t / 125) % 11 < 2 ? 0.35 : 0;
    return mp({ lid: 0.2 + breathe * 0.09, root: [0, breathe > 0.3 ? -1 : 0], tongue: [COILED[0], COILED[1], COILED[2] + flick, COILED[3] - flick + breathe * 0.1] });
  },
};

function scuttle(period: number, dir: 1 | -1): Anim {
  return {
    duration: period,
    loop: true,
    marks: { step: Math.round(period * 0.5) },
    pose: (t0) => {
      const t = stepTime(t0, 12);
      const ph = (t / period) * Math.PI * 2;
      const hop = Math.abs(Math.sin(ph));
      return mp({ lid: 0.15 + hop * 0.3, body: dir * 0.08 * Math.sin(ph), root: [0, -Math.round(hop * 3)] });
    },
    state: (t0) => ({ lift: Math.round(Math.abs(Math.sin((stepTime(t0, 12) / period) * Math.PI * 2)) * 3) }),
  };
}

const ANIMS: Record<string, Anim> = {
  idle,
  walk: scuttle(420, 1),
  advance: scuttle(300, 1),
  retreat: scuttle(380, -1),
  // chomp: squat, leap with the lid thrown right back, come down shut on the target, worry it
  bite: mclip(
    800,
    [
      { at: 0, ...REST },
      { at: 0.22, ease: ease.out, lid: 0.04, body: -0.16, root: [-5, 1] },
      { at: 0.42, ease: ease.out, lid: 1.35, body: 0.2, root: [14, -12], tongue: [0.5, 0.3, 0.2, 0.1] },
      { at: 0.52, ease: ease.in, lid: 0.0, body: 0.12, root: [24, 0], tongue: [0.1, -0.6, -0.8, 0.3] },
      { at: 0.62, ease: ease.linear, lid: 0.16, body: 0.02, root: [22, -1] },
      { at: 0.72, ease: ease.linear, lid: 0.0, body: 0.14, root: [24, 0] },
      { at: 1, ease: ease.inOut, ...REST },
    ],
    { marks: { impact: 0.52 } },
  ),
  // the tongue: coil, lash out flat and far (reach), hold, reel in
  throw: mclip(
    900,
    [
      { at: 0, ...REST },
      { at: 0.22, ease: ease.out, lid: 0.95, body: -0.1, root: [-3, 0], tongue: [0.9, -1.3, -1.4, -1.0], reach: 0.9 },
      { at: 0.4, ease: ease.in, lid: 0.8, body: 0.08, root: [3, 0], tongue: [0.12, -0.06, -0.04, 0.02], reach: 2.5 },
      { at: 0.56, ease: ease.linear, lid: 0.8, body: 0.08, root: [3, 0], tongue: [0.16, -0.14, 0.1, -0.3], reach: 2.45 },
      { at: 0.76, ease: ease.inOut, lid: 0.6, body: 0, root: [0, 0], tongue: [0.3, -0.5, -0.6, 0.6], reach: 1.4 },
      { at: 1, ease: ease.inOut, ...REST },
    ],
    { marks: { impact: 0.4 } },
  ),
  // spit: swallow down, heave, hawk the glob out
  breath: mclip(
    820,
    [
      { at: 0, ...REST },
      { at: 0.3, ease: ease.out, lid: 0.02, body: -0.22, root: [-4, 1] },
      { at: 0.46, ease: ease.out, lid: 0.3, body: -0.26, root: [-5, 0] },
      { at: 0.56, ease: ease.in, lid: 0.85, body: 0.22, root: [5, -2], tongue: [0.4, 0.2, 0.1, 0.1] },
      { at: 0.72, ease: ease.out, lid: 0.7, body: 0.1, root: [3, 0], tongue: [0.1, -0.3, -0.3, 0.2] },
      { at: 1, ease: ease.inOut, ...REST },
    ],
    { marks: { release: 0.56 }, state: (t) => ({ spit: t > 240 && t < 460 ? Math.min(1, (t - 240) / 180) : 0 }) },
  ),
  hit: mclip(
    560,
    [
      { at: 0, ...REST },
      { at: 0.15, ease: ease.out, lid: 0.75, body: -0.22, root: [-5, -1], tongue: LIMP },
      { at: 0.45, ease: ease.out, lid: 0.1, body: -0.08, root: [-6, 0] },
      { at: 1, ease: ease.inOut, ...REST },
    ],
    { flash },
  ),
  stagger: mclip(
    1100,
    [
      { at: 0, ...REST },
      { at: 0.12, ease: ease.out, lid: 1.5, body: -0.3, root: [-7, -2], tongue: LIMP },
      { at: 0.35, ease: ease.inOut, lid: 1.2, body: 0.16, root: [-9, 0], tongue: [-0.6, -0.5, -0.3, -0.1] },
      { at: 0.6, ease: ease.inOut, lid: 1.4, body: -0.1, root: [-8, 0], tongue: [-0.7, -0.4, -0.2, 0] },
      { at: 1, ease: ease.inOut, ...REST },
    ],
    { flash, marks: { recover: 0.6 } },
  ),
  dodge: mclip(520, [
    { at: 0, ...REST },
    { at: 0.3, ease: ease.out, lid: 0.03, body: -0.12, root: [-11, -7] },
    { at: 0.55, ease: ease.in, lid: 0.3, body: 0.04, root: [-12, 0] },
    { at: 1, ease: ease.inOut, ...REST },
  ]),
  death: mclip(
    1000,
    [
      { at: 0, ...REST },
      { at: 0.14, ease: ease.out, lid: 1.2, body: -0.25, root: [-5, -3], tongue: LIMP },
      { at: 0.4, ease: ease.inOut, lid: 0.3, body: 0.2, root: [-6, 0], tongue: [0.3, -0.2, -0.2, 0], reach: 1.3 },
      { at: 0.62, ease: ease.out, lid: 1.9, body: -0.12, root: [-7, -1], tongue: [-0.2, -0.6, -0.3, 0.1], reach: 1.3 },
      { at: 0.84, ease: ease.in, lid: 2.5, body: -0.06, root: [-7, 4], tongue: [0, -0.2, -1.0, 0.9], reach: 1.3 },
      { at: 1, ease: ease.out, lid: 2.62, body: -0.04, root: [-7, 4], tongue: [0, -0.2, -1.1, 1.2], reach: 1.3 },
    ],
    { flash, marks: { collapse: 0.84 } },
  ),
  dead: { duration: 1000, loop: true, pose: () => mp({ lid: 2.62, body: -0.04, root: [-7, 4], tongue: [0, -0.2, -1.1, 1.2], reach: 1.3 }) },
  // the reveal: a chest on the floor; a tremor; the lid lifts a finger's width (the eye); then it is all teeth
  transform: mclip(
    1000,
    [
      { at: 0, lid: 0, root: [0, 4] },
      { at: 0.28, lid: 0, root: [0, 4] },
      { at: 0.36, ease: ease.out, lid: 0.12, root: [0, 4] },
      { at: 0.52, ease: ease.linear, lid: 0.12, root: [0, 4] },
      { at: 0.64, ease: ease.in, lid: 1.4, body: -0.14, root: [0, -6], tongue: [0.7, 0.3, 0.3, 0.2], reach: 1.5 },
      { at: 0.8, ease: ease.out, lid: 0.9, body: 0.1, root: [0, 0], tongue: [0.2, -0.4, -0.5, 0.3] },
      { at: 1, ease: ease.inOut, ...REST },
    ],
    {
      marks: { impact: 0.64 },
      state: (t) => ({ closed: t < 520 ? 1 : 0 }),
    },
  ),
};

export const mimic: CreatureModel = {
  id: 'mimic',
  w: 296,
  h: 128,
  origin: [116, 118],
  rig: RIG,
  partBone: {},
  parts: ['mass'],
  severable: [],
  anims: ANIMS,
  emissive: [SK[7]!, SK[6]!],
  blood: 'violet',
  anchors: (xf) => {
    const b = xf.body!;
    const lip = pt(b, HALF, -TALL - 3);
    return {
      head: [xf.lid!.x0 + (xf.lid!.x1 - xf.lid!.x0) * 0.5, xf.lid!.y0 + (xf.lid!.y1 - xf.lid!.y0) * 0.5 - 6],
      mouth: lip,
      muzzle: lip,
      chest: pt(b, 0, -TALL / 2),
      core: pt(b, -6, -TALL - 3),
      mass: pt(b, 0, -TALL / 2),
      hand: [xf.t3!.x1, xf.t3!.y1],
      weapon: [xf.t3!.x1, xf.t3!.y1],
      top: [b.x0, Math.min(xf.lid!.y1, b.y1) - 12],
      feet: [b.x0, 0],
    };
  },
  sheetStep: 160,
  slots: 1,
  height: 52,
};
