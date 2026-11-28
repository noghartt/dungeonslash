// rat_mother (boss, two ranks wide, ~130 px at the ears, the tail higher): a rat the size of a hay cart, sat up on
// her haunches. Mange and sores over a belly stretched thin; a blind head with yellow chisels for teeth; forepaws
// like a man's hands; a naked tail thick as an arm; and under her, the brood sac, heaving, with young spilling out
// of it across the floor.
//
// Forms: '' and 'ravenous' (phase at 40 %): she has torn the sac open and eaten what was in it; her muzzle is red
// to the eyes, she leans in, and the ruin of her belly drags behind. `transform` plays the meal.
//
// Sim parts: head (blind head) -> bone `head` (severable), foreR / foreL (forepaws) -> `foreR` / `foreL`
// (severable), tail -> `tail0` (severable), mass (brood sac) -> no bone: drawn burst once lost. Torso: none.

import type { PixelBuffer } from '../../pixel/buffer';
import { hash3, valueNoise2 } from '../../pixel/prng';
import { ease, skeleton, stepTime, type BoneDef, type Part, type Pose, type RigContext, type RigDef } from '../../pixel/rig';
import { B, BL, F, R, S, SK, V, along, fleshStumpOf, local, lostPart, num, pt, rd, str } from './kit/draw';
import { hitFlash, poseClip } from './kit/clip';
import type { Anim, CreatureModel } from './kit/model';
import { drawRat } from './rat-swarm';

const UP = Math.PI;
const FWD = Math.PI / 2;
const BACK = -Math.PI / 2;

const SPINE_A = UP - 0.85;
const NECK_A = UP - 1.1;
const HEAD_A = FWD - 0.35;
const off = (len: number, a: number): [number, number] => [Math.sin(a) * len, Math.cos(a) * len];

const TAIL_N = 7;
const TAIL_LEN = 19;

const bones: BoneDef[] = [
  { name: 'hips', offset: [-22, -52], len: 12, angle: UP },
  { name: 'spine', parent: 'hips', offset: [0, 0], len: 58, angle: SPINE_A },
  { name: 'neck', parent: 'spine', offset: off(58, SPINE_A), len: 20, angle: NECK_A },
  { name: 'head', parent: 'neck', offset: off(20, NECK_A), len: 46, angle: HEAD_A },
  { name: 'jaw', parent: 'head', offset: [8, 9], len: 30, angle: HEAD_A - 0.12 },
  { name: 'foreL', parent: 'spine', offset: [36, -28], len: 26, angle: 0.3 },
  { name: 'pawL', parent: 'foreL', offset: off(26, 0.3), len: 22, angle: 1.0 },
  { name: 'foreR', parent: 'spine', offset: [42, -24], len: 28, angle: 0.4 },
  { name: 'pawR', parent: 'foreR', offset: off(28, 0.4), len: 24, angle: 1.05 },
  { name: 'tail0', parent: 'hips', offset: [-56, 38], len: TAIL_LEN, angle: BACK },
];
for (let i = 1; i < TAIL_N; i++) bones.push({ name: `tail${i}`, parent: `tail${i - 1}`, offset: [-TAIL_LEN, 0], len: TAIL_LEN, angle: BACK });
const SKEL = skeleton(bones);

const ravenous = (c: RigContext): boolean => str(c, 'form') === 'ravenous';
const burst = (c: RigContext): boolean => lostPart(c, 'mass') || ravenous(c) || num(c, 'torn') > 0.5;
const isDead = (c: RigContext): boolean => str(c, 'anim') === 'dead';

/**
 * Mangy hide over an ellipse: stepped light from the key, fur where it still grows (short dark strokes), bald
 * stretched skin in patches, sores. `skin` 0..1 biases toward bare skin (the belly).
 */
function hide(cx: number, cy: number, rx: number, ry: number, light: readonly [number, number], seed: number, skin = 0, shift = 0): (x: number, y: number) => number {
  return (x, y) => {
    const nx = (x + 0.5 - cx) / rx;
    const ny = (y + 0.5 - cy) / ry;
    // a rounded form: the light value bends with the surface, so the bands curve round the belly
    const z = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
    const s = (nx * light[0] + ny * light[1]) * 0.85 + z * 0.5 - 0.2;
    // fur holds on the back and shoulders; the underside is stretched bare
    const bald = valueNoise2(x / 9, y / 7, seed) * 0.5 + (ny * 0.55 + 0.35) * (0.4 + skin * 1.3);
    const band = (s > 0.5 ? 3 : s > 0.12 ? 2 : s > -0.3 ? 1 : 0) + shift;
    if (bald > 0.72) {
      // bare skin: stretched, veined, wet
      const vein = hash3(Math.round(x / 2 + Math.sin(y / 5) * 2), Math.round(y / 9), seed + 3) % 17 === 0;
      if (vein && band < 3) return V[2]!;
      if (hash3(x >> 1, y >> 1, seed + 5) % 41 === 0) return BL[3]!;
      return F[Math.max(1, Math.min(5, band + 2))]!;
    }
    // fur: strokes lying along the body
    const stroke = hash3(x + (y >> 1), y >> 2, seed + 1) % 9 === 0;
    // brown-black fur: warm against the cold stone of the room
    return R[Math.max(0, Math.min(6, band + 2 + (stroke ? -1 : 0)))]!;
  };
}

function drawBelly(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.hips!;
  const cx = b.x0;
  const cy = b.y0;
  const swell = num(ctx, 'swell');
  const rx = 60 + swell * 2;
  const ry = 49 + swell;
  // the haunch and the great belly: one mass resting on the floor
  g.fillEllipse(Math.round(cx - rx), Math.round(cy - ry + 2), Math.round(rx * 2), Math.round(ry * 2), hide(cx, cy, rx, ry, ctx.light, 3, 0.5));
  // the hind foot under it: long, splayed, clawed
  const fx = Math.round(cx + 4);
  const fy = Math.round(cy + ry + 1);
  g.fillEllipse(fx - 4, fy - 9, 36, 10, (x, y) => (y < fy - 5 ? F[3]! : F[2]!));
  for (let i = 0; i < 4; i++) {
    g.line(fx + 22 + i * 3, fy - 5 + (i % 2), fx + 30 + i * 3, fy - 2, F[2]!);
    g.plot(fx + 31 + i * 3, fy - 1, B[5]!);
    g.plot(fx + 32 + i * 3, fy - 1, B[6]!);
  }
  // the thigh over the belly: a darker crescent of haunch
  g.fillEllipse(Math.round(cx - 34), Math.round(cy - 22), 56, 60, hide(cx - 6, cy + 8, 28, 30, ctx.light, 9, 0.1, -1));
  // teats down the underside
  for (let i = 0; i < 5; i++) {
    const tx = Math.round(cx + 18 + i * 8);
    const ty = Math.round(cy + ry - 9 - i * i * 1.2);
    g.plot(tx, ty, F[4]!);
    g.plot(tx, ty + 1, F[2]!);
  }
}

function drawSac(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.hips!;
  const t = stepTime(ctx.t, 8);
  const cx = Math.round(b.x0 + 52);
  const cy = Math.round(b.y0 + 33);
  const dead = isDead(ctx);
  if (burst(ctx)) {
    // torn open: flaps of membrane, a slick of birth-water and blood, what is left of the young
    g.fillEllipse(cx - 24, cy + 6, 50, 13, (x, y) => (hash3(x >> 1, y, 3) % 4 === 0 ? BL[4]! : y > cy + 14 ? BL[1]! : BL[2]!));
    for (const [dx, h, c] of [[-16, 12, F[3]!], [-6, 17, F[2]!], [6, 14, F[3]!], [15, 9, F[2]!]] as const) {
      g.line(cx + dx, cy + 10, cx + dx + (dx < 0 ? -3 : 3), cy + 10 - h, c);
      g.line(cx + dx + 1, cy + 10, cx + dx + (dx < 0 ? -2 : 4), cy + 11 - h, BL[3]!);
    }
    g.plot(cx - 3, cy + 9, BL[6]!);
    drawRat(g, cx - 8, cy + 18, { dir: 1, len: 9, fur: [F[1]!, F[2]!, F[3]!], step: 0, tail: 1, bones: 'none', dead: true });
    drawRat(g, cx + 12, cy + 18, { dir: -1, len: 8, fur: [F[1]!, F[2]!, F[3]!], step: 0, tail: 2, bones: 'none', dead: true });
    return;
  }
  // whole: a membrane bag, veined, with shapes turning in it
  const pulse = dead ? 0 : Math.round(Math.sin(t / 380) * 1.5 + num(ctx, 'push') * 3);
  const rx = 28 + pulse;
  const ry = 19 - Math.round(pulse / 2);
  g.fillEllipse(cx - rx, cy - ry + 2, rx * 2, ry * 2, (x, y) => {
    const nx = (x - cx) / rx;
    const ny = (y - cy - 2) / ry;
    const s = nx * ctx.light[0] + ny * ctx.light[1];
    // the young: dark curled bodies behind the skin, shifting
    const k = Math.sin((x + Math.sin(t / 500) * 3) / 4.2) * Math.cos((y + Math.cos(t / 640) * 2) / 3.6);
    if (k > 0.45 && Math.abs(nx) < 0.8 && Math.abs(ny) < 0.75) return s > 0.2 ? F[1]! : V[1]!;
    if (hash3(Math.round(x / 2 + Math.sin(y / 3) * 2), Math.round(y / 7), 7) % 9 === 0) return BL[3]!;
    return s > 0.55 ? F[5]! : s > 0 ? F[4]! : s > -0.5 ? F[3]! : F[2]!;
  });
  // a wet, sickly shine where the light catches the membrane
  const hx = cx + Math.round(rx * 0.45 * (ctx.light[0] < 0 ? -1 : 1));
  g.plot(hx, cy - Math.round(ry * 0.5), SK[7]!);
  g.plot(hx + 1, cy - Math.round(ry * 0.5), SK[6]!);
  g.plot(hx, cy - Math.round(ry * 0.5) + 1, SK[6]!);
}

/** The brood: naked young underfoot. More of them pour out while she is giving birth. */
function drawBrood(g: PixelBuffer, ctx: RigContext): void {
  if (ravenous(ctx)) return;
  const b = ctx.xf.hips!;
  const fy = Math.round(b.y0 + 52);
  const t = stepTime(ctx.t, 10);
  const birth = num(ctx, 'birth');
  const dead = isDead(ctx);
  const gone = lostPart(ctx, 'mass');
  const n = gone ? 2 : 5 + Math.round(birth * 5);
  for (let i = 0; i < n; i++) {
    const home = 30 + i * 16 + (i % 2) * 5;
    const wander = dead ? 0 : Math.round(Math.sin(t / 300 + i * 2.2) * 5);
    const out = i >= 5 ? Math.round(birth * (20 + i * 9)) - 60 : 0;
    const x = Math.round(b.x0 + home + wander + out);
    const dir = Math.cos(t / 300 + i * 2.2) > 0 || i >= 5 ? 1 : -1;
    drawRat(g, x, fy, { dir: dir as 1 | -1, len: 10 + (i % 3), fur: i % 2 ? [F[1]!, F[2]!, F[4]!] : [S[4]!, S[5]!, S[7]!], step: Math.floor(t / 100 + i) % 4, tail: t / 200 + i, bones: 'none', dead: dead && i % 2 === 0 });
  }
}

function drawChest(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.spine!;
  const [cx, cy] = along(b, 40, 0);
  const breathe = num(ctx, 'swell');
  // shoulders and chest: a second, smaller mass leaning out over the belly
  g.fillEllipse(Math.round(cx - 31), Math.round(cy - 29 - breathe), 62, 58 + breathe * 2, hide(cx, cy, 31, 29, ctx.light, 13, 0.15));
  // the spine showing through the hide along her back
  for (let d = 6; d < 60; d += 6) {
    const [x, y] = rd(along(b, d, -25 + Math.abs(d - 34) * 0.16));
    g.plot(x, y, R[6]!);
    g.plot(x + 1, y, R[5]!);
    g.plot(x, y + 1, R[1]!);
  }
}

function drawNeck(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.neck!;
  g.capsule(b.x0 - 4, b.y0 + 5, b.x1, b.y1 + 2, 21, 16, (s, _t, x, y) => {
    const fur = hash3(x + (y >> 1), y >> 2, 21) % 9 === 0;
    return R[Math.max(0, Math.min(6, (s > 0.5 ? 5 : s > 0 ? 4 : s > -0.5 ? 3 : 2) - (fur ? 1 : 0)))]!;
  }, ctx.light);
}

/** The blind head, in the head bone's rest space (x along the muzzle, y down): skull, torn ears, dead eyes. */
function drawHead(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.head!;
  const rav = ravenous(ctx);
  const A = (d: number, side: number) => along(b, d, side);
  // skull wedge: wide at the cheeks, long in the muzzle
  const pts: [number, number][] = [A(-6, -4), A(-8, 9), A(2, 17), A(16, 15), A(34, 9), A(46, 5), A(48, 0), A(44, -4), A(22, -8), A(4, -9)];
  const lit = ctx.light;
  g.fillPolygon(pts, (x, y) => {
    const [lx, ly] = local(b, x, y);
    // rest-space axes of this bone: lx toward +x of the sprite, so use the along/side decomposition instead
    const ux = (b.x1 - b.x0) / b.len;
    const uy = (b.y1 - b.y0) / b.len;
    const d = (x - b.x0) * ux + (y - b.y0) * uy;
    const side = (x - b.x0) * uy - (y - b.y0) * ux;
    void lx;
    void ly;
    const s = side / 12 + (lit[1] < 0 ? 0.1 : 0);
    const mange = valueNoise2(x / 5, y / 5, 31) > 0.62;
    if (d > 36) return side > 2 ? F[4]! : F[3]!; // the bare snout
    if (mange) return s > 0.4 ? F[4]! : s > -0.2 ? F[3]! : F[2]!;
    const stroke = hash3(x + (y >> 1), y >> 2, 33) % 9 === 0;
    return R[Math.max(0, Math.min(6, (s > 0.75 ? 6 : s > 0.3 ? 5 : s > -0.3 ? 4 : 3) - (stroke ? 1 : 0)))]!;
  });
  // nose, whiskers
  const [nx, ny] = rd(A(48, 2));
  g.fillRect(nx - 1, ny - 2, 3, 3, F[4]!);
  g.plot(nx + 1, ny - 2, F[5]!);
  g.plot(nx, ny, F[1]!);
  for (const [s0, s1, d1] of [[0, 9, 60], [-2, 2, 62], [-4, -6, 59]] as const) {
    const a = rd(A(42, s0));
    const z = rd(A(d1, s1 + Math.sin(stepTime(ctx.t, 8) / 200 + s0) * 1.5));
    g.line(a[0], a[1], z[0], z[1], S[7]!);
  }
  // the eye: a boiled egg in a sore socket, weeping (blood once she is ravenous)
  const [ex, ey] = rd(A(20, 8));
  g.fillEllipse(ex - 3, ey - 2, 7, 6, F[1]!);
  g.fillEllipse(ex - 2, ey - 1, 5, 4, S[9]!);
  g.plot(ex - 1, ey - 1, S[10]!);
  g.plot(ex + 1, ey + 1, S[7]!);
  g.hline(ex - 2, ex + 2, ey + 3, BL[3]!);
  const weep = rav ? BL[5]! : SK[5]!;
  g.vline(ex + 1, ey + 4, ey + 7 + (Math.floor(stepTime(ctx.t, 8) / 250) % 3), weep);
  // ears: big, bat-thin, notched and torn; the far one a step darker
  const ear = (d: number, side: number, h: number, shade: number) => {
    const e: [number, number][] = [A(d - 6, side), A(d + 6, side + 1), A(d + 10, side + h * 0.65), A(d + 5, side + h), A(d - 4, side + h * 0.95), A(d - 9, side + h * 0.6)];
    g.fillPolygon(e, (x, y) => {
      if (hash3(x >> 1, y >> 1, 35) % 23 === 0) return 0; // holes
      return (x + y) % 3 === 0 ? F[2 + shade]! : F[3 + shade]!;
    });
    g.line(...rd(e[0]!), ...rd(e[5]!), R[3 + shade]!);
    g.line(...rd(e[5]!), ...rd(e[4]!), R[4 + shade]!);
    g.line(...rd(e[4]!), ...rd(e[3]!), R[4 + shade]!);
    g.line(...rd(A(d, side + 2)), ...rd(A(d + 2, side + h * 0.8)), BL[3]!);
  };
  ear(-6, 6, 22, -1);
  ear(7, 9, 26, 0);
  // the chisels: two upper incisors, orange-brown at the root
  const [tx, ty] = rd(A(41, -5));
  for (let i = 0; i < 2; i++) {
    const a = rd(A(40 + i * 4, -4));
    const z = rd(A(42 + i * 4, -15));
    g.line(a[0], a[1], z[0], z[1], i ? B[6]! : B[7]!);
    g.line(a[0] + 1, a[1], z[0] + 1, z[1], i ? B[4]! : B[5]!);
    g.plot(a[0], a[1], R[5]!);
    g.plot(a[0] + 1, a[1], R[4]!);
  }
  void tx;
  void ty;
  // the lip line, and gore to the eyes once she has fed
  g.line(...rd(A(8, -6)), ...rd(A(40, -5)), F[1]!);
  if (rav) {
    for (let i = 0; i < 46; i++) {
      const d = 14 + (hash3(i, 1, 41) % 32);
      const sd = -7 + (hash3(i, 2, 41) % 13);
      const [x, y] = rd(A(d, sd));
      if (g.get(x, y) >>> 24) g.plot(x, y, i % 3 === 0 ? BL[5]! : i % 3 === 1 ? BL[4]! : BL[3]!);
    }
  }
}

function drawJaw(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.jaw!;
  const head = ctx.xf.head!;
  const rav = ravenous(ctx);
  const open = -(b.delta - head.delta);
  const A = (d: number, side: number) => along(b, d, side);
  // the mouth behind it when it gapes
  if (open > 0.12) {
    g.fillPolygon([A(0, 2), along(head, 10, -7), along(head, 42, -5), A(29, 3)], (x, y) => ((x + y) % 4 === 0 ? BL[3]! : BL[1]!));
  }
  g.fillPolygon([A(-2, 2), A(28, 3), A(31, 0), A(26, -5), A(8, -7), A(-3, -5)], (x, y) => {
    const side = (x - b.x0) * ((b.y1 - b.y0) / b.len) - (y - b.y0) * ((b.x1 - b.x0) / b.len);
    return side > 0 ? F[3]! : side > -3 ? F[2]! : F[1]!;
  });
  // lower incisors, and a line of small wet teeth
  for (let i = 0; i < 2; i++) {
    const a = rd(A(25 + i * 3, 2));
    const z = rd(A(27 + i * 3, 11));
    g.line(a[0], a[1], z[0], z[1], i ? B[5]! : B[7]!);
    g.plot(a[0], a[1], R[5]!);
  }
  for (let d = 6; d < 22; d += 4) g.plot(...rd(A(d, 3)), B[6]!);
  // a rope of spit; or, ravenous, the tail of something small still hanging out of her mouth
  const t = Math.floor(stepTime(ctx.t, 8) / 125);
  const [dx, dy] = rd(A(22, -5));
  if (rav) {
    for (let i = 0; i < 9; i++) g.plot(dx + Math.round(Math.sin(i / 2 + t / 2) * 1.5), dy + i, i < 5 ? F[3]! : F[2]!);
    g.plot(dx, dy - 1, BL[5]!);
  } else if (t % 9 < 6) {
    for (let i = 0; i < Math.min(6, (t % 9) + 1); i++) g.plot(dx, dy + i, i > 3 ? S[9]! : S[7]!);
  }
}

function foreleg(shift: number): NonNullable<Part['draw']> {
  return (g, b, c) => {
    g.capsule(b.x0, b.y0, b.x1, b.y1, 8, 5.5, (s, _t, x, y) => {
      const fur = hash3(x + (y >> 1), y >> 2, 51) % 9 === 0;
      return R[Math.max(0, Math.min(6, (s > 0.5 ? 5 : s > 0 ? 4 : s > -0.5 ? 3 : 2) + shift - (fur ? 1 : 0)))]!;
    }, c.light);
  };
}

/** A paw like a starved man's hand: bare, pink, four long fingers with yellow claws. */
function paw(shift: number): NonNullable<Part['draw']> {
  return (g, b, c) => {
    g.capsule(b.x0, b.y0, b.x1, b.y1, 5, 3.4, (s) => F[Math.max(1, Math.min(5, (s > 0.4 ? 4 : s > -0.3 ? 3 : 2) + shift))]!, c.light);
    const grip = num(c, 'grip', 0.4);
    for (const [side, len] of [[3, 11], [1, 13], [-1, 13], [-3, 10]] as const) {
      const a = rd(along(b, b.len - 1, side * 0.8));
      const m = rd(along(b, b.len + len * 0.55, side * (1.2 + grip * 0.3)));
      const z = rd(along(b, b.len + len, side * 1.2 - grip * 6));
      g.line(a[0], a[1], m[0], m[1], F[Math.max(1, 3 + shift)]!);
      g.line(m[0], m[1], z[0], z[1], F[Math.max(1, 2 + shift)]!);
      g.plot(z[0], z[1], B[Math.max(2, 6 + shift)]!);
    }
  };
}

function tailSeg(i: number): NonNullable<Part['draw']> {
  return (g, b, c) => {
    // thinner as it goes, thinner still when it is stretched in a lash
    const k = b.len / TAIL_LEN;
    const r0 = Math.max(1.4, (8.5 - i * 1.05) / Math.sqrt(k));
    const r1 = Math.max(1.2, (8.5 - (i + 1) * 1.05) / Math.sqrt(k));
    g.capsule(b.x0, b.y0, b.x1, b.y1, r0, r1, (s, t) => {
      // ringed like a worm: a dark line every few pixels
      const ring = Math.floor(t * b.len) % 4 === 0;
      return ring ? F[1]! : s > 0.45 ? F[4]! : s > -0.2 ? F[3]! : F[2]!;
    }, c.light);
    if (i % 2 === 0) g.plot(...rd(along(b, b.len * 0.5, r0 * 0.6)), BL[3]!);
  };
}

const parts: Part[] = [
  ...Array.from({ length: TAIL_N }, (_, i): Part => ({ id: `tail${i}`, bone: `tail${i}`, z: 2 + i * 0.01, draw: tailSeg(i) })),
  { id: 'foreL', bone: 'foreL', z: 4, draw: foreleg(-1) },
  { id: 'pawL', bone: 'pawL', z: 5, draw: paw(-1) },
  { id: 'belly', bone: 'hips', z: 8, draw: (g, _b, c) => drawBelly(g, c) },
  { id: 'chest', bone: 'spine', z: 10, draw: (g, _b, c) => drawChest(g, c) },
  { id: 'neck', bone: 'neck', z: 11, draw: (g, _b, c) => drawNeck(g, c) },
  { id: 'sac', bone: 'hips', z: 12, draw: (g, _b, c) => drawSac(g, c) },
  { id: 'brood', bone: 'hips', z: 13, draw: (g, _b, c) => drawBrood(g, c) },
  { id: 'jaw', bone: 'jaw', z: 18, draw: (g, _b, c) => drawJaw(g, c) },
  { id: 'head', bone: 'head', z: 20, draw: (g, _b, c) => drawHead(g, c) },
  { id: 'foreR', bone: 'foreR', z: 30, draw: foreleg(0) },
  { id: 'pawR', bone: 'pawR', z: 31, draw: paw(0) },
];

const RIG: RigDef = {
  skeleton: SKEL,
  parts,
  stumps: { '*': fleshStumpOf(3, BL, 5), head: fleshStumpOf(5, BL, 5), tail0: fleshStumpOf(3, BL, 5) },
  stumpZ: 25,
};

// ---- poses -------------------------------------------------------------------------------------------------------

interface RM {
  /** whole-body pitch (+ leans toward the hero) */
  pitch?: number;
  spine?: number;
  neck?: number;
  head?: number;
  /** jaw opening, radians (0 shut) */
  jaw?: number;
  /** near / far foreleg: [upper, paw] */
  foreR?: readonly [number, number];
  foreL?: readonly [number, number];
  /** tail: curl per segment (- = up and over the back) and its stretch */
  tail?: readonly number[];
  reach?: number;
  root?: readonly [number, number];
}

const TAIL_REST = [0.1, -0.35, -0.6, -0.62, -0.5, -0.25, 0.15];
const TAIL_LIMP = [0.14, 0.02, -0.04, 0.02, 0, 0, 0];

function rm(p: RM = {}): Pose {
  const angles: Record<string, number> = {
    hips: p.pitch ?? 0,
    spine: p.spine ?? 0,
    neck: p.neck ?? 0,
    head: p.head ?? 0,
    jaw: -(p.jaw ?? 0.08),
    foreR: p.foreR?.[0] ?? 0,
    pawR: p.foreR?.[1] ?? 0,
    foreL: p.foreL?.[0] ?? 0,
    pawL: p.foreL?.[1] ?? 0,
  };
  const stretch: Record<string, number> = {};
  const tail = p.tail ?? TAIL_REST;
  for (let i = 0; i < TAIL_N; i++) {
    angles[`tail${i}`] = tail[i] ?? 0;
    stretch[`tail${i}`] = p.reach ?? 1;
  }
  return { root: p.root ?? [0, 0], angles, stretch };
}

/** Breathing and the small life that never stops: belly, whiskers (in the head drawing), the tail's slow sway. */
function alive(p: Pose, clock: number, amp = 1): Pose {
  const t = stepTime(clock, 8);
  const w = (period: number, a: number, ph = 0) => a * amp * Math.sin((t / period) * Math.PI * 2 + ph);
  const angles: Record<string, number> = { ...(p.angles ?? {}) };
  angles.spine = (angles.spine ?? 0) + w(2200, 0.02);
  angles.head = (angles.head ?? 0) + w(2200, 0.04, 1) + (Math.floor(t / 125) % 23 === 0 ? 0.12 : 0);
  angles.pawR = (angles.pawR ?? 0) + w(1300, 0.08);
  angles.pawL = (angles.pawL ?? 0) + w(1500, 0.08, 2);
  for (let i = 2; i < TAIL_N; i++) angles[`tail${i}`] = (angles[`tail${i}`] ?? 0) + w(2600, 0.06, i * 0.7);
  return { root: p.root ?? [0, 0], angles, stretch: p.stretch ?? {} };
}

const swellOf = (clock: number): number => (Math.sin((stepTime(clock, 8) / 2200) * Math.PI * 2) > 0.2 ? 1 : 0);
const breathing: Anim['state'] = (_t, s) => ({ swell: swellOf(s.clock) });
const live = (amp = 1) => (p: Pose, _t: number, s: { clock: number }): Pose => alive(p, s.clock, amp);

const REST = rm();
const K = (at: number, p: RM, e?: (t: number) => number) => ({ at, pose: rm(p), ease: e });

const ANIMS: Record<string, Anim> = {
  idle: { duration: 2200, loop: true, pose: (_t, s) => alive(REST, s.clock), state: breathing },
  // she does not walk: she hauls, forepaws first, the belly following in a wave
  walk: {
    duration: 1100,
    loop: true,
    marks: { step: 275, step2: 825 },
    pose: (t0, s) => {
      const t = stepTime(t0, 10);
      const ph = (t / 1100) * Math.PI * 2;
      return alive(rm({ pitch: 0.05 + 0.05 * Math.sin(ph), spine: 0.08 * Math.sin(ph), foreR: [0.5 * Math.sin(ph), -0.3 * Math.sin(ph)], foreL: [-0.5 * Math.sin(ph), 0.3 * Math.sin(ph)], root: [Math.round(Math.sin(ph) * 2), Math.sin(ph * 2) > 0.5 ? -1 : 0] }), s.clock, 0.5);
    },
    state: breathing,
  },
  // gnaw: rears, then the head comes down like a pick and the chisels close
  bite: poseClip(
    860,
    [
      K(0, {}),
      K(0.28, { pitch: -0.12, spine: -0.22, neck: -0.2, head: -0.45, jaw: 0.75, foreR: [-0.5, -0.4], foreL: [-0.4, -0.3], root: [-4, 0] }, ease.out),
      K(0.44, { pitch: 0.2, spine: 0.42, neck: 0.3, head: 0.35, jaw: 0.9, foreR: [0.8, 0.5], foreL: [0.7, 0.4], root: [12, 0] }, ease.in),
      K(0.5, { pitch: 0.22, spine: 0.46, neck: 0.34, head: 0.45, jaw: 0.0, foreR: [0.9, 0.6], foreL: [0.8, 0.5], root: [14, 0] }, ease.linear),
      K(0.6, { pitch: 0.2, spine: 0.42, neck: 0.22, head: 0.2, jaw: 0.12, foreR: [0.85, 0.6], foreL: [0.75, 0.5], root: [13, 0] }, ease.linear),
      K(0.7, { pitch: 0.22, spine: 0.46, neck: 0.36, head: 0.5, jaw: 0.0, foreR: [0.9, 0.6], foreL: [0.8, 0.5], root: [14, 0] }, ease.linear),
      K(1, {}, ease.inOut),
    ],
    { marks: { impact: 0.5 }, state: (t) => ({ grip: t > 370 && t < 620 ? 1 : 0.4 }) },
  ),
  // tail lash: it stands up over her like a scorpion's, then comes down across every rank
  slam: poseClip(
    1100,
    [
      K(0, {}),
      K(0.32, { pitch: 0.12, spine: 0.14, head: 0.2, tail: [-0.7, -0.5, -0.35, -0.2, -0.05, 0.1, 0.2], reach: 1.2, root: [2, 0] }, ease.out),
      K(0.44, { pitch: 0.22, spine: 0.2, head: 0.25, jaw: 0.5, tail: [-1.15, -0.55, -0.42, -0.4, -0.38, -0.32, -0.25], reach: 2.35, root: [6, 0] }, ease.in),
      K(0.52, { pitch: 0.24, spine: 0.22, head: 0.25, jaw: 0.5, tail: [-1.25, -0.6, -0.5, -0.46, -0.44, -0.4, -0.3], reach: 2.4, root: [6, 0] }, ease.out),
      K(0.7, { pitch: 0.1, spine: 0.1, tail: [-0.5, -0.4, -0.4, -0.4, -0.3, -0.2, -0.1], reach: 1.5, root: [3, 0] }, ease.inOut),
      K(1, {}, ease.inOut),
    ],
    { marks: { impact: 0.44 }, smear: { bone: `tail${TAIL_N - 1}`, from: TAIL_LEN * 2, to: TAIL_LEN * 2.4, start: 0.44, end: 0.56 } },
  ),
  // birth: she bears down; the sac clenches and the young come out running
  buff: poseClip(
    1200,
    [
      K(0, {}),
      K(0.25, { pitch: -0.08, spine: -0.16, neck: -0.2, head: -0.3, jaw: 0.5, foreR: [-0.3, 0.5], foreL: [-0.2, 0.4] }, ease.out),
      K(0.45, { pitch: 0.08, spine: 0.2, neck: 0.2, head: 0.3, jaw: 0.7, foreR: [0.5, 0.9], foreL: [0.4, 0.8], root: [0, 1] }, ease.in),
      K(0.8, { pitch: 0.08, spine: 0.22, neck: 0.2, head: 0.32, jaw: 0.6, foreR: [0.5, 0.9], foreL: [0.4, 0.8], root: [0, 1] }, ease.linear),
      K(1, {}, ease.inOut),
    ],
    { marks: { impact: 0.45, release: 0.45 }, state: (t) => ({ push: t > 300 && t < 960 ? 1 : 0, birth: t < 540 ? 0 : Math.min(1, (t - 540) / 420), swell: t > 300 && t < 960 ? 2 : 0, grip: 1 }), layer: (p, t) => (t > 540 && t < 960 ? { ...p, root: [(p.root?.[0] ?? 0) + (Math.floor(t / 70) % 2), p.root?.[1] ?? 0] } : p) },
  ),
  // plague breath: she fills (the whole chest lifts), then empties herself across the room
  breath: poseClip(
    1250,
    [
      K(0, {}),
      K(0.34, { pitch: -0.14, spine: -0.3, neck: -0.25, head: -0.35, jaw: 0.2, foreR: [-0.6, -0.2], foreL: [-0.5, -0.2], root: [-4, 0] }, ease.inOut),
      K(0.46, { pitch: 0.14, spine: 0.3, neck: 0.3, head: -0.05, jaw: 1.05, foreR: [0.4, 0.3], foreL: [0.3, 0.3], root: [8, 0] }, ease.in),
      K(0.82, { pitch: 0.16, spine: 0.32, neck: 0.3, head: -0.02, jaw: 1.0, foreR: [0.4, 0.3], foreL: [0.3, 0.3], root: [8, 0] }, ease.linear),
      K(1, {}, ease.inOut),
    ],
    { marks: { release: 0.46 }, state: (t) => ({ swell: t > 150 && t < 560 ? 3 : 0, spew: t > 575 && t < 1030 ? 1 : 0 }), layer: (p, t) => (t > 575 && t < 1030 ? { ...p, root: [(p.root?.[0] ?? 0) + (Math.floor(t / 60) % 2), p.root?.[1] ?? 0] } : p) },
  ),
  // squeal: head thrown up and back, the whole of her shaking with it
  shriek: poseClip(
    1050,
    [
      K(0, {}),
      K(0.2, { spine: 0.15, neck: 0.2, head: 0.3, jaw: 0.1 }, ease.out),
      K(0.36, { pitch: -0.1, spine: -0.28, neck: -0.45, head: -0.6, jaw: 1.15, foreR: [-0.7, -0.6], foreL: [-0.6, -0.5], tail: [-0.3, -0.4, -0.5, -0.5, -0.4, -0.3, -0.2] }, ease.in),
      K(0.8, { pitch: -0.1, spine: -0.3, neck: -0.47, head: -0.62, jaw: 1.2, foreR: [-0.7, -0.6], foreL: [-0.6, -0.5], tail: [-0.3, -0.4, -0.5, -0.5, -0.4, -0.3, -0.2] }, ease.linear),
      K(1, {}, ease.inOut),
    ],
    { marks: { impact: 0.36 }, layer: (p, t) => (t > 375 && t < 840 ? { ...p, root: [(p.root?.[0] ?? 0) + (Math.floor(t / 55) % 2 ? 1 : -1), p.root?.[1] ?? 0] } : p), state: () => ({ grip: 0 }) },
  ),
  hit: poseClip(
    620,
    [K(0, {}), K(0.14, { pitch: -0.1, spine: -0.2, neck: -0.2, head: -0.3, jaw: 0.6, foreR: [-0.6, -0.3], foreL: [-0.5, -0.3], root: [-4, 0] }, ease.out), K(0.45, { pitch: -0.05, spine: -0.1, head: -0.1, jaw: 0.3, root: [-4, 0] }, ease.out), K(1, {}, ease.inOut)],
    { flash: hitFlash, state: () => ({ swell: 2 }) },
  ),
  stagger: poseClip(
    1200,
    [
      K(0, {}),
      K(0.12, { pitch: -0.16, spine: -0.3, neck: -0.3, head: -0.4, jaw: 0.9, foreR: [-0.9, -0.5], foreL: [-0.8, -0.5], root: [-6, 0] }, ease.out),
      K(0.4, { pitch: 0.1, spine: 0.3, neck: 0.4, head: 0.6, jaw: 0.4, foreR: [0.3, 0.6], foreL: [0.2, 0.6], tail: TAIL_LIMP, root: [-7, 0] }, ease.inOut),
      K(0.62, { pitch: 0.12, spine: 0.34, neck: 0.45, head: 0.7, jaw: 0.3, foreR: [0.4, 0.7], foreL: [0.3, 0.7], tail: TAIL_LIMP, root: [-6, 0] }, ease.inOut),
      K(1, {}, ease.inOut),
    ],
    { flash: hitFlash, marks: { recover: 0.62 } },
  ),
  dodge: poseClip(560, [K(0, {}), K(0.3, { pitch: -0.14, spine: -0.26, neck: -0.2, head: -0.2, foreR: [-0.5, -0.3], foreL: [-0.4, -0.3], root: [-5, 0] }, ease.out), K(0.6, { pitch: -0.12, spine: -0.2, neck: -0.15, head: -0.15, root: [-5, 0] }, ease.inOut), K(1, {}, ease.inOut)]),
  // death: one last rearing squeal, then the whole weight of her goes over onto its side and the sac goes with it
  death: poseClip(
    1500,
    [
      K(0, {}),
      K(0.14, { pitch: -0.14, spine: -0.3, neck: -0.4, head: -0.6, jaw: 1.1, foreR: [-0.9, -0.6], foreL: [-0.8, -0.5], root: [-4, 0] }, ease.out),
      K(0.4, { pitch: -0.1, spine: -0.2, neck: -0.2, head: 0.1, jaw: 0.7, foreR: [0.2, 0.4], foreL: [0.1, 0.3], tail: [-0.4, -0.6, -0.5, 0.2, 0.5, 0.2, -0.2], root: [-5, 0] }, ease.inOut),
      K(0.72, { pitch: 0.3, spine: 0.75, neck: 0.5, head: 0.6, jaw: 0.5, foreR: [0.9, 0.9], foreL: [0.8, 0.9], tail: TAIL_LIMP, root: [4, 4] }, ease.in),
      K(0.8, { pitch: 0.32, spine: 0.8, neck: 0.48, head: 0.5, jaw: 0.6, foreR: [0.85, 0.85], foreL: [0.75, 0.85], tail: TAIL_LIMP, root: [4, 3] }, ease.out),
      K(1, { pitch: 0.32, spine: 0.82, neck: 0.5, head: 0.62, jaw: 0.45, foreR: [0.9, 0.9], foreL: [0.8, 0.9], tail: TAIL_LIMP, root: [4, 4] }, ease.inOut),
    ],
    { flash: hitFlash, marks: { collapse: 0.72 }, state: (t) => ({ torn: t > 1080 ? 1 : 0, grip: 0.9 }) },
  ),
  dead: { duration: 1000, loop: true, pose: () => rm({ pitch: 0.32, spine: 0.82, neck: 0.5, head: 0.62, jaw: 0.45, foreR: [0.9, 0.9], foreL: [0.8, 0.9], tail: TAIL_LIMP, root: [4, 4] }), state: () => ({ torn: 1, grip: 0.9 }) },
  // ravenous: she doubles over onto her own belly and feeds, and comes up red
  transform: poseClip(
    1900,
    [
      K(0, {}),
      K(0.14, { pitch: -0.1, spine: -0.24, neck: -0.3, head: -0.5, jaw: 1.0 }, ease.out),
      K(0.34, { pitch: 0.2, spine: 0.62, neck: 0.7, head: 1.0, jaw: 0.9, foreR: [0.8, 1.2], foreL: [0.7, 1.1], root: [0, 2] }, ease.in),
      K(0.44, { pitch: 0.22, spine: 0.66, neck: 0.8, head: 1.2, jaw: 0.0, foreR: [0.9, 1.3], foreL: [0.8, 1.2], root: [0, 2] }, ease.linear),
      K(0.54, { pitch: 0.2, spine: 0.6, neck: 0.6, head: 0.8, jaw: 0.5, foreR: [0.7, 1.1], foreL: [0.6, 1.0], root: [0, 2] }, ease.linear),
      K(0.64, { pitch: 0.22, spine: 0.66, neck: 0.8, head: 1.2, jaw: 0.0, foreR: [0.9, 1.3], foreL: [0.8, 1.2], root: [0, 2] }, ease.linear),
      K(0.84, { pitch: -0.12, spine: -0.3, neck: -0.45, head: -0.6, jaw: 1.2, foreR: [-0.7, -0.5], foreL: [-0.6, -0.5], root: [2, 0] }, ease.inOut),
      K(1, { pitch: 0.1, spine: 0.14, head: 0.1 }, ease.inOut),
    ],
    { marks: { impact: 0.44 }, state: (t) => ({ torn: t > 830 ? 1 : 0, grip: 1, gorge: t > 830 ? 1 : 0 }), flash: (t) => (t > 833 && t < 900 ? 0.5 : 0) },
  ),
};
// the idle life (breathing, tail sway) runs under every one-shot too, at a quarter strength
for (const name of ['bite', 'slam', 'buff', 'breath', 'hit', 'stagger', 'dodge']) {
  const a = ANIMS[name]!;
  const pose = a.pose;
  ANIMS[name] = { ...a, pose: (t, s) => live(0.25)(pose(t, s), t, s) };
}

// ravenous: every pose leans in, lower, the tail lashing
function lean(a: Anim): Anim {
  const tilt = (p: Pose, s: { form: string; anim: string; clock: number }): Pose => {
    if (s.form !== 'ravenous' || s.anim === 'dead' || s.anim === 'death' || s.anim === 'transform') return p;
    const angles = { ...(p.angles ?? {}) };
    angles.hips = (angles.hips ?? 0) + 0.1;
    angles.spine = (angles.spine ?? 0) + 0.16;
    angles.head = (angles.head ?? 0) + 0.08;
    angles.jaw = (angles.jaw ?? 0) - 0.22;
    const t = stepTime(s.clock, 10);
    for (let i = 3; i < TAIL_N; i++) angles[`tail${i}`] = (angles[`tail${i}`] ?? 0) + Math.sin(t / 160 + i) * 0.12;
    return { root: [(p.root?.[0] ?? 0) + 6, p.root?.[1] ?? 0], angles, stretch: p.stretch ?? {} };
  };
  const smooth = a.smooth;
  return { ...a, pose: (t, s) => tilt(a.pose(t, s), s), smooth: smooth ? (t, s) => tilt(smooth(t, s), s) : undefined };
}
for (const name of Object.keys(ANIMS)) ANIMS[name] = lean(ANIMS[name]!);
ANIMS.advance = { ...ANIMS.walk!, duration: 1100 };
ANIMS.retreat = { ...ANIMS.walk!, pose: (t, s) => ANIMS.walk!.pose(1100 - (t % 1100), s) };

/** The plague breath itself is FX; this is the bile that shows between her teeth while it lasts. */
const spew: Part = {
  id: 'spew',
  bone: 'jaw',
  z: 19,
  visible: (c) => num(c, 'spew') > 0,
  draw: (g, b, c) => {
    const f = Math.floor(stepTime(c.t, 12) / 83);
    for (let i = 0; i < 14; i++) {
      const d = 20 + ((i * 7 + f * 5) % 26);
      const [x, y] = rd(along(b, d, 6 + ((i * 5) % 9) - (d - 20) * 0.1));
      g.plot(x, y, i % 3 === 0 ? SK[7]! : i % 3 === 1 ? SK[6]! : SK[4]!);
      if (i % 4 === 0) g.plot(x + 1, y, SK[5]!);
    }
  },
};
parts.push(spew);

export const ratMother: CreatureModel = {
  id: 'rat_mother',
  w: 488,
  h: 248,
  origin: [236, 238],
  anchorBone: { head: 'head', eye: 'head', mouth: 'head', muzzle: 'head', hand: 'pawR', offhand: 'pawL', weapon: 'tail0', tail: 'tail0' },
  rig: RIG,
  partBone: { head: 'head', foreR: 'foreR', foreL: 'foreL', tail: 'tail0' },
  parts: ['head', 'foreL', 'foreR', 'tail', 'mass'],
  severable: ['head', 'foreL', 'foreR', 'tail'],
  forms: ['', 'ravenous'],
  anims: ANIMS,
  emissive: [],
  blood: 'fresh',
  anchors: (xf) => {
    const head = xf.head!;
    const hips = xf.hips!;
    return {
      head: along(head, 16, 6),
      eye: along(head, 20, 8),
      mouth: along(head, 44, -4),
      muzzle: along(head, 48, -6),
      chest: along(xf.spine!, 40, 0),
      torso: [hips.x0 + 10, hips.y0],
      mass: [hips.x0 + 46, hips.y0 + 34],
      hand: [xf.pawR!.x1, xf.pawR!.y1],
      offhand: [xf.pawL!.x1, xf.pawL!.y1],
      weapon: [xf[`tail${TAIL_N - 1}`]!.x1, xf[`tail${TAIL_N - 1}`]!.y1],
      tail: [xf.tail2!.x0, xf.tail2!.y0],
      top: [head.x0, head.y0 - 30],
      feet: [hips.x0 + 22, 0],
    };
  },
  gibPose: rm({ tail: [0, 0, 0, 0, 0, 0, 0], jaw: 0.5 }),
  sheetStep: 250,
  slots: 2,
  height: 132,
};
