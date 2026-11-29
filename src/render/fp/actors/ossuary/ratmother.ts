// rat_mother (boss, size 2), first-person front view: every swarm in the Ossuary came out of her. A rat the size of
// the gallery, hunched toward the camera: the head low and thrust forward (foreshortened, the yellow incisors
// nearest), blind — the eyes long since sealed under scar — a bald, scabbed scalp and torn ears, a hump of a back
// with the spine bared along it in bone (the bone-rat mark), forepaws with long grey fingers spread on the floor,
// a naked ringed tail curling round onto the flagstones, and under her chest the brood sac, a taut, veined bag with
// the young squirming in it. Form 'ravenous' (phase 2): she has eaten her young — the sac is a torn ruin dragging
// behind her, blood everywhere, the mouth red to the eyes.
// Clips: idle (the flank heaving, sniffing, the brood squirming), attack = gnaw (the head pulled back, held → a
// lunge at the camera, jaws wide), cast = plague breath (the head up, a green-black miasma rolling out at
// `release`), block (hunched, forepaws up), dodge (a lurch aside), hit, dying → she keels over.

import { fbm2, hash3 } from '../../../pixel/prng';
import { PAL } from '../../../pixel/palette';
import { tone } from '../../../pixel/materials';
import { clamp, lerp, type Painter, type Pt } from './paint';
import { bloodTones, disembowel, drip, hpWounds, neckNub, pool, pulpedHead, spatter, splinteredBone, spurt, stain, woundRing } from './gore';
import { CLIP_FRAMES, DYING_LAND, drawOrdered, landBounce, paintBurn, type DrawItem } from './figure';
import { eyeOf, hpCuts, isMangled, isSevered, type FpActorPose } from './state';
import type { FpEnemyDef, FpGibPart, FrameCtx } from './types';
import { EYE, type V3 } from './rig';

const S = PAL.stone;
const B = PAL.bone;
const BL = PAL.blood;
const F = PAL.flesh;
const R = PAL.rust;
const SK = PAL.sick;
const INK = S[0]!;
const KIND = 'fresh' as const;

const BONE = { ramp: 'bone', base: 4, shadow: 2, light: 2, specular: true } as const;
const FUR = [S[2]!, S[3]!, R[1]!, R[2]!, R[3]!, B[2]!];

function furTone(s: number): number {
  const i = s < -0.6 ? 0 : s < -0.2 ? 1 : s < 0.15 ? 2 : s < 0.5 ? 3 : s < 0.85 ? 4 : 5;
  return FUR[i]!;
}

/** Mangy fur with bald, sore patches (design coordinates). */
function fur(p: Painter, s: number, x: number, y: number, seed: number): number {
  const [u, v] = p.U(x + 0.5, y + 0.5);
  const m = fbm2(u * 0.11 + seed, v * 0.11, 71);
  if (m > 0.76 && p.detail >= 1) {
    if (hash3(Math.floor(u * 0.8), Math.floor(v * 0.8), seed) % 9 === 0) return BL[3]!;
    return s > 0.3 ? F[2]! : s > -0.3 ? F[1]! : F[0]!;
  }
  let t = s;
  // short strokes of matted fur running down the body
  if (p.detail >= 1) {
    const h = hash3(Math.floor(u * 0.7), Math.floor(v * 0.28 + (Math.floor(u * 0.7) % 3) * 0.33), seed + 3) % 7;
    if (h === 0) t -= 0.45;
    else if (h === 1) t += 0.3;
  }
  return furTone(t);
}

// ---- pose ------------------------------------------------------------------------------------------------------------------

interface MPose {
  /** head (snout tip) position (design units, z toward the camera) */
  head: V3;
  /** jaw open 0..1+ */
  jaw: number;
  /** flank heave 0..1 */
  heave: number;
  /** body shift and drop */
  dx: number;
  dy: number;
  /** forepaw lift 0..1 each [R, L] */
  paw: [number, number];
  tail: number;
  /** plague breath 0..1 */
  breath: number;
  /** side lean (radians) */
  lean: number;
}

const REST: MPose = { head: [0, -46, 38], jaw: 0.25, heave: 0, dx: 0, dy: 0, paw: [0, 0], tail: 0, breath: 0, lean: 0 };

function mix(a: MPose, b: Partial<MPose>, t: number): MPose {
  const o = { ...a, ...b } as MPose;
  const L = (x: number, y: number) => x + (y - x) * t;
  return {
    head: [L(a.head[0], o.head[0]), L(a.head[1], o.head[1]), L(a.head[2], o.head[2])],
    jaw: L(a.jaw, o.jaw),
    heave: L(a.heave, o.heave),
    dx: L(a.dx, o.dx),
    dy: L(a.dy, o.dy),
    paw: [L(a.paw[0], o.paw[0]), L(a.paw[1], o.paw[1])],
    tail: L(a.tail, o.tail),
    breath: L(a.breath, o.breath),
    lean: L(a.lean, o.lean),
  };
}

type Key = [number, Partial<MPose>];
function keyed(keys: Key[], frame: number, base: MPose): MPose {
  if (frame <= keys[0]![0]) return mix(base, keys[0]![1], 1);
  for (let i = 1; i < keys.length; i++) {
    const [f1, p1] = keys[i]!;
    if (frame <= f1) {
      const [f0, p0] = keys[i - 1]!;
      const t = (frame - f0) / Math.max(1, f1 - f0);
      const e = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t);
      return mix(mix(base, p0, 1), p1, e);
    }
  }
  return mix(base, keys[keys.length - 1]![1], 1);
}

function poseOf(f: FrameCtx): MPose {
  const ph = ((f.frame % 16) / 16) * Math.PI * 2;
  const ravenous = f.form === 'ravenous';
  const idle: MPose = {
    ...REST,
    head: [Math.sin(ph) * 6, -46 + Math.sin(ph * 2) * 1.2 + (ravenous ? 4 : 0), 38 + (ravenous ? 6 : 0)],
    jaw: ravenous ? 0.7 + (f.frame % 2) * 0.2 : 0.2 + (f.frame % 8 < 2 ? 0.35 : 0),
    heave: (Math.sin(ph) + 1) / 2,
    tail: Math.sin(ph + 1) * 1,
    paw: [f.frame % 16 === 5 ? 0.3 : 0, f.frame % 16 === 12 ? 0.3 : 0],
    dy: ravenous ? 4 : 0,
  };
  switch (f.pose) {
    case 'attack':
      return keyed([
        [0, {}],
        [2, { head: [0, -64, 12], jaw: 0.8, dy: -4, heave: 1 }],
        [4, { head: [0, -66, 8], jaw: 0.9, dy: -5, heave: 1 }],
        [5, { head: [0, -36, 78], jaw: 1.6, dy: 2, paw: [0.3, 0.3] }],
        [7, { head: [2, -32, 84], jaw: 1.2, dy: 3 }],
        [9, { head: [0, -40, 56], jaw: 0.6 }],
        [13, {}],
      ], f.frame, idle);
    case 'cast':
      return keyed([
        [0, {}],
        [3, { head: [0, -78, 18], jaw: 0.4, heave: 1, dy: -6 }],
        [5, { head: [0, -80, 16], jaw: 0.5, heave: 1, dy: -6 }],
        [6, { head: [0, -64, 44], jaw: 1.7, breath: 1, dy: -2 }],
        [10, { head: [0, -62, 46], jaw: 1.5, breath: 0.8, dy: -2 }],
        [13, { breath: 0 }],
      ], f.frame, idle);
    case 'block':
      return keyed([
        [0, {}],
        [2, { head: [0, -52, 10], jaw: 0.3, paw: [1, 1], dy: -8 }],
        [6, { head: [0, -50, 8], jaw: 0.5, paw: [0.92, 0.95], dy: -7 }],
        [11, { head: [0, -52, 10], jaw: 0.3, paw: [1, 1], dy: -8 }],
      ], f.frame, idle);
    case 'dodge':
      return keyed([
        [0, { dy: 3 }],
        [2, { dx: -28, lean: -0.12, head: [-30, -44, 30] }],
        [5, { dx: -30, lean: -0.12, head: [-32, -44, 30] }],
        [7, {}],
      ], f.frame, idle);
    case 'hit':
      return keyed([
        [0, { dx: 6, dy: -2, head: [12, -58, 18], jaw: 1.4, lean: 0.1 }],
        [2, { dx: 4, head: [8, -54, 24], jaw: 1.1, lean: 0.07 }],
        [6, {}],
      ], f.frame, idle);
    case 'dying':
      return keyed([
        [0, { dx: 6, head: [12, -60, 16], jaw: 1.6, lean: 0.1 }],
        [3, { dy: 10, head: [6, -30, 40], jaw: 1.2, lean: 0.15 }],
        [7, { dy: 24, head: [18, -14, 46], jaw: 0.8, lean: 0.3 }],
      ], f.frame, idle);
    default:
      return idle;
  }
}

// ---- projection ------------------------------------------------------------------------------------------------------------

/** Perspective for the boss's distance: design point (z toward the camera) → sprite-plane design point, scale. */
function projector(f: FrameCtx) {
  const Dd = f.dist * 100;
  const k = (z: number) => Dd / Math.max(Dd * 0.3, Dd - z);
  const P = (v: V3): [number, number] => {
    const kk = k(v[2]);
    return [v[0] * kk, -EYE + (v[1] + EYE) * kk];
  };
  return { P, k };
}

// ---- parts -------------------------------------------------------------------------------------------------------------------

/** The back: a great hump, its outline broken by clumps of matted fur, the spine bared along it in bone (broken
 * processes of every size), ribs pressing through bald flanks, and her young clinging in the fur. */
function back(p: Painter, f: FrameCtx, m: MPose, P: (v: V3) => Pt, k: (z: number) => number): void {
  const [cx, cy] = P([m.dx, -84 + m.dy - m.heave * 2, -70]);
  const kk = k(-70);
  const rx = 84 * kk;
  const ry = 50 * kk;
  // a lopsided hump: higher over her right shoulder, the outline ragged with fur
  const edge = (a: number) => 1 + 0.07 * Math.sin(a * 5 + 0.7) + 0.04 * Math.sin(a * 13) + (a < -1.9 && a > -2.8 ? 0.08 : 0);
  p.region(cx - rx * 1.2, cy - ry * 1.3, cx + rx * 1.2, cy + ry * 1.1, (u, v) => {
    const nx = (u - cx) / rx;
    const ny = (v - cy) / ry;
    const a = Math.atan2(ny, nx);
    const e = edge(a);
    return nx * nx + ny * ny <= e * e;
  }, (x, y, u, v) => {
    const nx = (u - cx) / rx;
    const ny = (v - cy) / ry;
    // the far flank sinks into the dark; the top catches the light
    return fur(p, -nx * 0.45 - ny * 0.85 - 0.45 + (ny < -0.6 ? 0.3 : 0), x, y, 5);
  });
  // clumps of matted fur breaking the silhouette: tufts pointing outward, darker roots, lit tips on the moon side
  const n = [10, 14, 20, 24][f.detail]!;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI + 0.15 + (i / (n - 1)) * (Math.PI - 0.3) + ((hash3(i, 4, 5) % 10) - 5) * 0.01;
    const e = edge(a);
    const bx = cx + Math.cos(a) * rx * e * 0.95;
    const by = cy + Math.sin(a) * ry * e * 0.95;
    const l = (5 + (hash3(i, 5, 5) % 4) * 2) * kk;
    const tx = bx + Math.cos(a + ((i % 3) - 1) * 0.25) * l;
    const ty = by + Math.sin(a + ((i % 3) - 1) * 0.25) * l;
    p.capsule(bx, by, tx, ty, 2.4 * kk, 0.3, (sh) => (sh > 0.5 ? (Math.cos(a) > 0.3 ? S[5]! : FUR[4]!) : sh > -0.2 ? FUR[2]! : FUR[0]!));
  }
  // the spine: vertebrae of every size along the crest, processes broken off, the bone yellowed
  const nv = [7, 9, 12, 15][f.detail]!;
  for (let i = 0; i < nv; i++) {
    const t = i / (nv - 1);
    const a = -Math.PI + 0.35 + t * (Math.PI - 0.7);
    const e = edge(a);
    const x = cx + Math.cos(a) * rx * e * 0.86;
    const y = cy + Math.sin(a) * ry * e * 0.86;
    const big = 0.7 + Math.sin(t * Math.PI) * 0.6 + (hash3(i, 7, 3) % 3) * 0.12;
    p.sphere(x, y, 3.4 * kk * big, 2.4 * kk * big, BONE);
    const spine = (hash3(i, 8, 3) % 4) === 0 ? 2.5 : 7 + (hash3(i, 9, 3) % 5) * 1.5;
    const ox = Math.cos(a) * spine * kk * big;
    const oy = Math.sin(a) * spine * kk * big;
    p.capsule(x, y, x + ox, y + oy, 1.2 * kk * big, 0.4, BONE);
    if (p.detail >= 1) p.dot(x - 1, y - 1, B[6]!);
    // the raw skin round each bared bone
    if (p.detail >= 1) p.dot(x + 1.5 * kk, y + 1.8 * kk, BL[2]!);
  }
  // ribs pressing through the bald flanks
  if (f.detail >= 1) {
    for (const sd of [-1, 1] as const) {
      for (let i = 0; i < 4; i++) {
        const x = cx + sd * rx * (0.55 + i * 0.1);
        p.chain([[x, cy - ry * 0.3], [x + sd * 4, cy + ry * 0.1], [x + sd * 3, cy + ry * 0.45]], 1.2 * kk, 0.9 * kk, (sh) => (sh > 0.2 ? F[2]! : F[1]!));
      }
    }
  }
  // her young, clinging in the fur of her back: dark little shapes with red pin eyes
  const pups: [number, number, number][] = [[-0.55, -0.55, 1], [0.35, -0.72, -1], [0.7, -0.3, -1], [-0.25, -0.2, 1]];
  pups.slice(0, f.detail >= 2 ? 4 : f.detail === 1 ? 3 : 2).forEach(([px, py, dir], i) => {
    const x = cx + px * rx;
    const y = cy + py * ry + ((f.frame + i * 3) % 6 < 3 ? 0 : -1);
    const s = 5 * kk;
    p.ellipse(x, y, s * 1.6, s * 0.9, (_x, _y, nx, ny) => (-nx - ny > 0.5 ? FUR[2]! : FUR[0]!));
    p.ellipse(x + dir * s * 1.5, y - s * 0.3, s * 0.8, s * 0.65, (_x, _y, nx, ny) => (-nx - ny > 0.4 ? FUR[3]! : FUR[1]!));
    p.chain([[x - dir * s * 1.4, y], [x - dir * s * 2.6, y + s * 0.6], [x - dir * s * 3.2, y + s * 1.6]], 0.5 * kk, 0.3, () => F[1]!);
    p.glow(() => p.dot(x + dir * s * 1.8, y - s * 0.45, BL[5]!));
  });
}

/** A naked ringed tail curling round the left flank onto the floor toward the camera. */
function tail(p: Painter, f: FrameCtx, m: MPose, P: (v: V3) => Pt, k: (z: number) => number, severed: boolean): void {
  const pts: V3[] = [];
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = -0.5 + t * 2.4 + m.tail * 0.15 * t;
    pts.push([m.dx + 78 + Math.sin(a) * 40 * (1 - t * 0.2), -10 - (1 - t) * 30 + Math.sin(t * 9 + m.tail) * 2, -60 + t * 120]);
  }
  const cut = severed ? 4 : n;
  const P2 = pts.slice(0, cut + 1).map(P);
  p.chain(P2, 6 * k(-60), 2.2 * k(20), (s, t, x, y) => {
    const ring = Math.floor(t * (f.detail >= 2 ? 40 : 24)) % 2 === 0;
    const base = s > 0.4 ? F[3]! : s > -0.25 ? F[2]! : F[1]!;
    if (ring && p.detail >= 1) return s > 0.4 ? F[2]! : F[1]!;
    void x;
    void y;
    return base;
  });
  if (severed) {
    const [ex, ey] = P2[P2.length - 1]!;
    woundRing(p, ex, ey, 4 * k(-40), 3 * k(-40), KIND, 9);
    p.sphere(ex, ey, 1.2, 1.1, BONE);
    spurt(p, ex, ey, 1.2, -0.4, f.frame, KIND, f.body.bleed ? 1.2 : 0.8, 4);
    // the lost tail lying on the floor in front
    const lost = pts.slice(cut + 2).map((v) => P([v[0] + 14, -2, v[2] + 6]));
    if (lost.length > 1) p.chain(lost, 3.2, 1.8, (s) => (s > 0.3 ? F[2]! : F[1]!));
    pool(p, lost[0]?.[0] ?? ex, 1, 14, 2.2, KIND, 3);
  }
}

/** A foreleg: a furred arm from the shoulder to a long-fingered paw spread on the floor (lift 0..1). */
function foreleg(p: Painter, f: FrameCtx, m: MPose, P: (v: V3) => Pt, k: (z: number) => number, side: -1 | 1, cond: 'ok' | 'mangled' | 'severed', lift: number): void {
  // asymmetric crouch: her right forepaw reaches forward, the left is planted wide and back
  const reach = side < 0 ? 1 : 0;
  const sh: V3 = [m.dx + side * 46, -62 + m.dy, -6];
  const el: V3 = [m.dx + side * (60 + reach * 4), -34 + m.dy * 0.6 - lift * 14 + reach * 4, 8 + lift * 6 + reach * 10];
  const wr: V3 = [m.dx + side * (54 - reach * 14 + (1 - reach) * 8), -4 - lift * 34, 22 + lift * 16 + reach * 26 - (1 - reach) * 8];
  const [sx, sy] = P(sh);
  const [ex, ey] = P(el);
  const [wx, wy] = P(wr);
  const ks = k(sh[2]);
  if (cond === 'severed') {
    const end = lerp3(sh, el, 0.55);
    const [cx, cy] = P(end);
    p.capsule(sx, sy, cx, cy, 13 * ks, 10 * ks, (s, _t, x, y) => fur(p, s, x, y, 9 + side));
    woundRing(p, cx, cy + 2, 9 * ks, 5 * ks, KIND, 3 + side);
    p.sphere(cx, cy + 2, 3 * ks, 2.6 * ks, BONE);
    spurt(p, cx, cy + 4, side * 1.5, 0.3, f.frame, KIND, f.body.bleed ? 1.4 : 1.1, 5 + side);
    pool(p, cx + side * 6, 1, 26, 3, KIND, 7 + side);
    return;
  }
  p.capsule(sx, sy, ex, ey, 13 * ks, 9 * k(el[2]), (s, _t, x, y) => fur(p, s, x, y, 9 + side));
  p.capsule(ex, ey, wx, wy, 8.5 * k(el[2]), 5.5 * k(wr[2]), (s, _t, x, y) => fur(p, s - 0.1, x, y, 11 + side));
  // a ruff of matted fur on the elbow
  if (p.detail >= 1) for (let i = 0; i < 5; i++) p.capsule(ex + side * 4, ey - 3 + i * 2.5, ex + side * (12 + (i % 2) * 3), ey + i * 3, 2.2, 0.4, (sh) => furTone(sh - 0.2));
  // the paw: a bald grey palm, long fingers splayed toward us, black hooked claws
  const kw = k(wr[2]);
  p.ellipse(wx, wy, 7 * kw, 4.5 * kw, (_x, _y, nx, ny) => (-nx * 0.6 - ny * 0.6 > 0.2 ? F[3]! : F[2]!));
  for (let i = 0; i < 5; i++) {
    const o = (i - 2) * 3.4;
    const a: V3 = [wr[0] + o, wr[1] + 1, wr[2] + 2];
    const b: V3 = [wr[0] + o * 1.5 + side * 2, wr[1] + 3 - lift * 4, wr[2] + 14 - lift * 4];
    const [ax, ay] = P(a);
    const [bx, by] = P(b);
    p.capsule(ax, ay, bx, by, 1.8 * kw, 1.3 * k(b[2]), (s) => (s > 0.3 ? F[3]! : s > -0.3 ? F[2]! : F[1]!));
    const c: V3 = [b[0] + o * 0.2, b[1] + 1.5, b[2] + 5];
    const [cx2, cy2] = P(c);
    p.capsule(bx, by, cx2, cy2, 1.1 * k(b[2]), 0.3, () => (i % 2 ? S[1]! : INK));
  }
  if (cond === 'mangled') {
    const [mx, my] = P(lerp3(el, wr, 0.4));
    woundRing(p, mx, my, 6 * kw, 4 * kw, KIND, 3 + side);
    splinteredBone(p, mx, my, side * 3, -6, 1.6, KIND, 6 + side);
    drip(p, mx, my + 5, 3, f.frame, KIND, 8 + side, 0.6, true, 0);
  }
}

const lerp3 = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** The chest and shoulders: shaggy, hunched, the teats in rows under it. */
function chest(p: Painter, f: FrameCtx, m: MPose, P: (v: V3) => Pt, k: (z: number) => number, torn: boolean): void {
  const [cx, cy] = P([m.dx, -58 + m.dy - m.heave * 1.5, -14]);
  const kk = k(-14);
  p.ellipse(cx, cy, 62 * kk, 36 * kk, (x, y, nx, ny) => fur(p, -nx * 0.7 - ny * 0.6 - 0.25, x, y, 3));
  // shaggy ruff at the bottom edge
  if (f.detail >= 1) {
    for (let i = 0; i < 16; i++) {
      const x = cx + (i / 15 - 0.5) * 100 * kk;
      const y = cy + 30 * kk * Math.sqrt(Math.max(0, 1 - ((i / 15 - 0.5) * 1.6) ** 2));
      p.capsule(x, y - 3, x + (i % 3 - 1), y + 4 + (i % 4), 1.6, 0.6, (s) => furTone(s - 0.3));
    }
  }
  if (torn) {
    // the flank torn open: ribs and wet meat
    p.with({ dx: cx + 26 * kk, dy: cy }, () => {
      p.ellipse(0, 0, 14 * kk, 10 * kk, (x, y) => (hash3(x, y, 5) % 3 ? BL[3]! : F[1]!));
      for (let i = 0; i < 4; i++) p.chain([[-10 * kk, -6 + i * 4], [0, -7 + i * 4], [10 * kk, -5 + i * 4]], 1.3, 1.1, BONE);
      stain(p, [[0, 8], [-1, 16], [0, 24]], 1.4, KIND, 31);
    });
  }
}

/** The brood sac: a taut, veined, translucent bag under the chest with the young squirming inside. */
function broodSac(p: Painter, f: FrameCtx, m: MPose, P: (v: V3) => Pt, k: (z: number) => number, ruined: boolean): void {
  const [cx, cy] = P([m.dx, -26 + m.dy * 0.5, 4]);
  const kk = k(4);
  if (ruined) {
    // torn open and empty, dragging: flaps of membrane, a slick of blood and dead young
    pool(p, cx, 1, 48 * kk, 5, KIND, 11);
    p.region(cx - 30 * kk, cy - 14 * kk, cx + 30 * kk, cy + 26 * kk, (u, v) => {
      const nx = (u - cx) / (28 * kk);
      const ny = (v - cy - 4) / (18 * kk);
      return nx * nx + ny * ny < 1 && (v > cy + Math.sin(u * 0.3) * 4 || Math.abs(nx) > 0.6);
    }, (x, y, u) => (hash3(x, y, 2) % 4 === 0 ? BL[4]! : (u - cx) < 0 ? F[2]! : F[1]!));
    disembowel(p, cx, cy - 14 * kk, 12 * kk, f.frame, KIND, 7);
    for (let i = 0; i < 4; i++) {
      const x = cx + (i - 1.5) * 14 * kk;
      p.ellipse(x, -2, 4.5, 2.6, (_x, _y, nx) => (nx < 0 ? F[2]! : BL[3]!));
    }
    if (f.detail >= 1) spatter(p, cx, cy, 30 * kk, f.detail >= 2 ? 14 : 7, KIND, 13);
    return;
  }
  const rx = 30 * kk * (1 + m.heave * 0.04);
  const ry = 22 * kk;
  p.ellipse(cx, cy, rx, ry, (x, y, nx, ny) => {
    const s = -nx * 0.6 - ny * 0.6;
    const d = nx * nx + ny * ny;
    // pups inside: dark curled shapes that shift with the frame
    for (let i = 0; i < 5; i++) {
      const px = Math.sin(i * 2.1 + f.frame * 0.25) * 0.55;
      const py = Math.cos(i * 1.7 + f.frame * 0.2) * 0.4;
      if ((nx - px) ** 2 / 0.06 + (ny - py) ** 2 / 0.035 < 1) return s > 0 ? F[1]! : F[0]!;
    }
    // veins, dark and swollen
    if (p.detail >= 1 && Math.abs(Math.sin(nx * 7 + ny * 3) + Math.sin(ny * 9)) < 0.14) return ny > 0.2 ? BL[1]! : PAL.violet[2]!;
    // the underside sinks into her own shadow; the taut skin is bruised and blood-dark at the bottom
    if (ny > 0.45) return d > 0.75 ? BL[1]! : s > 0 ? F[1]! : BL[2]!;
    if (d > 0.82) return s > 0 ? F[1]! : F[0]!;
    if (s > 0.6 && d < 0.35) return F[3]!;
    return s > 0.1 ? F[2]! : F[1]!;
  });
  p.dot(cx - rx * 0.4, cy - ry * 0.45, F[4]!);
  // teats along the sac and a drip of milk-blood
  if (f.detail >= 1) for (let i = 0; i < 4; i++) p.ellipse(cx + (i - 1.5) * 12 * kk, cy + ry * 0.95, 1.6, 2.2, F[2]!);
  drip(p, cx + 4, cy + ry, 3, f.frame, KIND, 5, 0.6, true, 0);
}

/** The head: low, thrust at the camera, blind; drawn round the projected snout (nearest = biggest). */
function head(p: Painter, f: FrameCtx, m: MPose, P: (v: V3) => Pt, k: (z: number) => number, opts: { torn: boolean; split: boolean; ravenous: boolean }): void {
  const hv = m.head;
  const skull3: V3 = [hv[0] + m.dx, hv[1] - 10 + m.dy, hv[2] - 30];
  const [hx, hy] = P(skull3);
  const kh = k(skull3[2]);
  const [nx, ny] = P([hv[0] + m.dx, hv[1] + m.dy, hv[2]]);
  const kn = k(hv[2]);
  const t = bloodTones(KIND);
  // neck into the shoulders
  const [qx, qy] = P([m.dx, -60 + m.dy, -20]);
  p.capsule(qx, qy, hx, hy, 30 * k(-20), 26 * kh, (s, _t, x, y) => fur(p, s - 0.2, x, y, 21));
  // ears: round, thin, torn at the rim, pink-grey inside
  for (const sd of [-1, 1] as const) {
    const ex = hx + sd * 24 * kh;
    const ey = hy - 20 * kh;
    const er = 12 * kh;
    p.region(ex - er - 1, ey - er - 1, ex + er + 1, ey + er + 1, (u, v) => {
      const a = Math.atan2(v - ey, u - ex);
      const notch = hash3(Math.floor((a + 4) * 3), sd + 2, 5) % 4 === 0 ? 0.72 : 1;
      return (u - ex) ** 2 + (v - ey) ** 2 <= (er * notch) ** 2;
    }, (_x, _y, u, v) => {
      const d = Math.hypot(u - ex, v - ey) / er;
      // a cupped ear: dark in the bowl, a pink crescent where the light gets in, the rim lit on the left
      if (d < 0.7) {
        const dv = (v - ey) / er;
        return dv > 0.3 ? F[0]! : dv > -0.15 ? F[1]! : (u - ex) * sd < 0 ? F[2]! : F[1]!;
      }
      return -(u - ex) / er * 0.6 - (v - ey) / er * 0.6 > 0.1 ? F[3]! : F[1]!;
    });
  }
  // the head: a rounded wedge, broad across the cheeks and the brow, narrowing to the nose that points at us; the
  // top plane of the snout catches the light, the cheeks turn away into shadow
  const cheekY = hy + 2 * kh;
  const noseY = ny + 4 * kn;
  const halfW = (v: number): number => {
    if (v < cheekY) {
      const t = (cheekY - v) / (22 * kh);
      return t >= 1 ? 0 : 29 * kh * Math.sqrt(1 - t * t) * (1 - t * 0.15);
    }
    const t = (v - cheekY) / Math.max(1, noseY - cheekY);
    return t > 1.25 ? 0 : lerp(29 * kh, 8 * kn, Math.min(1, t) ** 0.8) * (t > 1 ? 1 - (t - 1) * 3 : 1);
  };
  p.region(hx - 32 * kh, hy - 22 * kh, hx + 32 * kh, noseY + 6 * kn, (u, v) => Math.abs(u - (hx + (nx - hx) * Math.max(0, Math.min(1, (v - cheekY) / Math.max(1, noseY - cheekY))))) < halfW(v), (x, y, u, v) => {
    const t = Math.max(0, Math.min(1, (v - cheekY) / Math.max(1, noseY - cheekY)));
    const mid = hx + (nx - hx) * t;
    const across = (u - mid) / Math.max(1, halfW(v));
    let sh = -across * 0.6 + 0.3;
    if (Math.abs(across) < 0.3) sh += 0.35; // the bridge
    if (v < cheekY - 12 * kh) sh += 0.2; // the brow
    if (Math.abs(across) > 0.75) sh -= 0.45; // cheeks turning away
    return fur(p, sh, x, y, 23);
  });
  // scabs on the bald crown
  for (let i = 0; i < 6; i++) {
    const a = (hash3(i, 5, 3) % 100) / 100 - 0.5;
    const b = (hash3(i, 6, 3) % 100) / 100;
    p.ellipse(hx + a * 26 * kh, hy - (8 + b * 10) * kh, 1.2 * kh, 0.9 * kh, (_x, _y, ex) => (ex < 0 ? BL[3]! : BL[1]!));
  }
  // cheek tufts
  if (f.detail >= 1) for (const sd of [-1, 1]) for (let i = 0; i < 4; i++) p.capsule(hx + sd * 24 * kh, hy + (2 + i * 4) * kh, hx + sd * (32 + i) * kh, hy + (6 + i * 5) * kh, 2.2 * kh, 0.6, (s2) => furTone(s2 - 0.2));
  // blind eyes: sealed under scar, a wet corner (or what a blade left of them)
  for (const id of ['eyeR', 'eyeL'] as const) {
    const sd = id === 'eyeR' ? -1 : 1;
    const ex = hx + sd * 17 * kh;
    const ey = hy - 3 * kh;
    const st = eyeOf(f.body, id);
    if (st === 'lost') {
      p.ellipse(ex, ey, 4 * kh, 3 * kh, (x, y) => (hash3(x, y, 2) % 3 ? BL[2]! : BL[4]!));
      stain(p, [[ex, ey + 2], [ex - sd, ey + 10 * kh]], 1.2, KIND, 4 + sd);
      continue;
    }
    // sunk deep in a pit of the skull, sealed under puckered scar
    p.ellipse(ex, ey, 7 * kh, 5 * kh, (_x, _y, ex2, ey2) => (ey2 < -0.5 ? S[2]! : S[1]!));
    p.ellipse(ex, ey + 0.6 * kh, 5 * kh, 2.8 * kh, (_x, _y, ex2, ey2) => (ey2 < -0.3 ? F[2]! : -ex2 * 0.5 > 0.2 ? F[1]! : F[0]!));
    p.line(ex - 4.4 * kh, ey + 0.8 * kh, ex + 4.4 * kh, ey + sd * 0.5 + 0.8 * kh, st === 'injured' ? BL[4]! : INK);
    if (p.detail >= 1) for (const o of [-2.5, 0, 2.5]) p.line(ex + o * kh, ey - 0.6 * kh, ex + o * kh * 1.2, ey + 2.2 * kh, F[0]!);
    p.dot(ex - sd * 3.4 * kh, ey + 1, st === 'injured' ? BL[5]! : PAL.steel[6]!);
    if (st === 'injured') stain(p, [[ex, ey + 1], [ex, ey + 8 * kh]], 0.9, KIND, 6 + sd);
  }
  // the snarl: the muzzle wrinkled up in deep folds over the nose
  if (p.detail >= 1) {
    for (let i = 0; i < 4; i++) {
      const t = 0.35 + i * 0.13;
      const y = hy + (ny - hy) * t;
      const w = (14 - i * 2.4) * (kh + kn) / 2;
      p.polyline([[nx - w, y + 1.2], [nx - w * 0.4, y - 0.6], [nx, y + 0.2], [nx + w * 0.4, y - 0.6], [nx + w, y + 1.2]], S[1]!);
      p.polyline([[nx - w * 0.8, y + 0.2], [nx - w * 0.35, y - 1.4], [nx + w * 0.35, y - 1.4], [nx + w * 0.8, y + 0.2]], FUR[4]!);
    }
  }
  // the whisker pads either side of the nose
  for (const sd of [-1, 1]) p.ellipse(nx + sd * 5.5 * kn, ny + 4.5 * kn, 6.5 * kn, 5.5 * kn, (x, y, ex, ey) => fur(p, -ex * 0.6 - ey * 0.7 + (sd < 0 ? 0.2 : -0.1), x, y, 27));
  // the mouth below the pads: open jaws, the long incisors hanging nearest
  const mouthY = ny + 9 * kn;
  const jaw = m.jaw;
  if (!opts.torn) {
    p.ellipse(nx, mouthY + (2 + jaw * 6) * kn, 7.5 * kn, (2.5 + jaw * 7) * kn, (x, y, _ex, ey) => (ey > 0.45 ? (opts.ravenous ? t.mid : BL[2]!) : hash3(x, y, 3) % 5 === 0 ? BL[3]! : INK));
    // lower jaw and its incisors pointing up
    p.ellipse(nx, mouthY + (6 + jaw * 13) * kn, 7 * kn, 3.6 * kn, (x, y, ex, ey) => fur(p, -ex * 0.5 - ey * 0.8 - 0.2, x, y, 29));
    p.poly([[nx - 2.4 * kn, mouthY + (4 + jaw * 12) * kn], [nx + 2.4 * kn, mouthY + (4 + jaw * 12) * kn], [nx + 1.5 * kn, mouthY + (jaw * 12 - 3) * kn], [nx - 1.5 * kn, mouthY + (jaw * 12 - 3) * kn]], (x) => (x % 2 ? B[3]! : B[4]!));
  } else {
    p.ellipse(nx, mouthY + 6 * kn, 9 * kn, 8 * kn, (x, y) => (hash3(x, y, 5) % 3 ? t.mid : t.dark));
    p.capsule(nx, mouthY + 4 * kn, nx + 1, mouthY + 18 * kn, 3 * kn, 2 * kn, (s2) => (s2 > 0.3 ? F[3]! : t.dark));
    drip(p, nx + 1, mouthY + 19 * kn, 4, f.frame, KIND, 13, 0.6, true, ny + 30 * kn);
  }
  // the lips peeled back off raw gums
  p.ellipse(nx, mouthY - 1.6 * kn, 8.5 * kn, 2.6 * kn, (x, y, _ex, ey) => (ey < -0.3 ? F[1]! : hash3(x, y, 2) % 3 ? BL[3]! : F[2]!));
  // upper incisors: two long yellowed chisels, chipped, stained at the root
  for (const sd of [-1, 1]) {
    const x0 = nx + sd * 1.7 * kn;
    const len = (11 + (sd < 0 ? 1.5 : 0)) * kn;
    p.poly([[x0 - 1.7 * kn, mouthY - 2 * kn], [x0 + 1.7 * kn, mouthY - 2 * kn], [x0 + 1.3 * kn, mouthY + len - 1.2 * kn], [x0 + (sd < 0 ? -0.2 : 0.6) * kn, mouthY + len], [x0 - 1.3 * kn, mouthY + len - 0.6 * kn]], (x, y) => {
      const [u, v] = p.U(x + 0.5, y + 0.5);
      if (v < mouthY + 1.5 * kn) return PAL.rust[2]!;
      if (v > mouthY + len - 2.5 * kn) return B[3]!;
      return u < x0 - 0.4 * kn ? B[5]! : u < x0 + 0.6 * kn ? B[4]! : PAL.gold[2]!;
    });
  }
  p.line(nx, mouthY - 1 * kn, nx, mouthY + 10 * kn, INK);
  if (opts.ravenous) {
    stain(p, [[nx - 5, mouthY + 4], [nx - 7, mouthY + 14], [nx - 5, mouthY + 24]], 1.8 * kn, KIND, 41);
    stain(p, [[nx + 6, mouthY + 2], [nx + 7, mouthY + 10]], 1.3 * kn, KIND, 42);
  }
  // the nose pad: wet, pink-grey, nostrils
  p.ellipse(nx, ny, 5.2 * kn, 3.8 * kn, (_x, _y, ex, ey) => (-ex - ey > 0.7 ? F[4]! : ey > 0.35 ? F[1]! : F[3]!));
  p.dot(nx - 1.8 * kn, ny + 0.4 * kn, INK);
  p.dot(nx + 1.8 * kn, ny + 0.4 * kn, INK);
  p.dot(nx - 1.5 * kn, ny - 1.6 * kn, F[5]!);
  if (f.detail >= 1) {
    for (let i = 0; i < 4; i++) {
      for (const sd of [-1, 1]) p.line(nx + sd * 8 * kn, ny + (3 + i) * kn, nx + sd * (30 + i * 5) * kn, ny + (-6 + i * 5) * kn, i % 2 ? S[6]! : S[4]!);
    }
  }
  if (opts.split) {
    p.region(hx - 16 * kh, hy - 22 * kh, hx + 8 * kh, hy + 4 * kh, (u, v) => Math.abs(u - hx + 4 * kh + (v - hy) * 0.4) < 1.8 * kh, (x, y) => (hash3(x, y, 9) % 3 ? t.dark : B[5]!));
    stain(p, [[hx - 4 * kh, hy - 4 * kh], [hx - 5 * kh, hy + 8 * kh], [hx - 4 * kh, hy + 18 * kh]], 1.4 * kh, KIND, 23);
  }
}

/** Plague breath: a rolling green-black miasma out of the open jaws (lit by nothing: it eats the light). */
function miasma(p: Painter, f: FrameCtx, m: MPose, P: (v: V3) => Pt, k: (z: number) => number): void {
  if (m.breath <= 0.05) return;
  const [nx, ny] = P([m.head[0] + m.dx, m.head[1] + m.dy + 8, m.head[2] + 6]);
  const kn = k(m.head[2] + 6);
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const x = nx + Math.sin(i * 1.7 + f.frame * 0.4) * 18 * t * kn;
    const y = ny + t * 34 * kn * m.breath;
    const r = (4 + t * 9) * kn * m.breath;
    p.ellipse(x, y, r, r * 0.8, (px, py, ex, ey) => {
      const d = ex * ex + ey * ey;
      if (d > 0.45 && (px + py + f.frame) % 2) return 0;
      if (fbm2(px * 0.3, py * 0.3 + f.frame, 9) > 0.62) return 0;
      return d > 0.4 ? SK[1]! : -ex - ey > 0.5 ? SK[3]! : SK[2]!;
    });
  }
  p.glow(() => {
    for (let i = 0; i < 8; i++) p.dot(nx + Math.sin(i * 2.3 + f.frame) * 16 * kn, ny + ((i * 7 + f.frame * 3) % 30) * kn, SK[6]!);
  });
}

// ---- figure ------------------------------------------------------------------------------------------------------------------

function paintMother(p: Painter, f: FrameCtx): void {
  if (f.pose === 'dead' || (f.pose === 'dying' && f.frame >= DYING_LAND)) {
    p.with({ dy: -landBounce(f.frame) }, () => paintDead(p, f));
    return;
  }
  const m = poseOf(f);
  const { P, k } = projector(f);
  const body = f.body;
  const ravenous = f.form === 'ravenous';
  const items: DrawItem[] = [];
  const withLean = (fn: () => void) => p.with({ pivot: [m.dx, 0], angle: m.lean }, fn);
  items.push({ z: -90, draw: () => withLean(() => back(p, f, m, P, k)) });
  items.push({ z: -80, draw: () => withLean(() => tail(p, f, m, P, k, isSevered(body, 'tail'))) });
  items.push({ z: -20, draw: () => withLean(() => {
    chest(p, f, m, P, k, isMangled(body, 'torso'));
    const [cx, cy] = P([m.dx, -58 + m.dy, -14]);
    hpWounds(p, f.frame, hpCuts(body), KIND, [cx - 50, cy - 26, cx + 50, cy + 22], 'flesh', 21);
  }) });
  items.push({ z: -10, draw: () => withLean(() => broodSac(p, f, m, P, k, ravenous || isMangled(body, 'mass') || isSevered(body, 'mass'))) });
  for (const side of [-1, 1] as const) {
    const id = side < 0 ? 'foreR' : 'foreL';
    const cond = isSevered(body, id) ? 'severed' : isMangled(body, id) ? 'mangled' : 'ok';
    items.push({ z: 10, shadow: true, draw: () => withLean(() => foreleg(p, f, m, P, k, side, cond, side < 0 ? m.paw[0] : m.paw[1])) });
  }
  if (isSevered(body, 'head')) {
    items.push({ z: 20, draw: () => withLean(() => {
      const [qx, qy] = P([m.dx, -58 + m.dy, 6]);
      const kk = k(6);
      p.capsule(P([m.dx, -60 + m.dy, -20])[0], P([m.dx, -60 + m.dy, -20])[1], qx, qy, 24 * k(-20), 20 * kk, (s, _t, x, y) => fur(p, s, x, y, 21));
      if (body.pulped) {
        pulpedHead(p, qx, qy, kk * 3.2, f.frame, KIND, false);
        return;
      }
      woundRing(p, qx, qy, 18 * kk, 12 * kk, KIND, 5);
      p.ellipse(qx + 4, qy - 2, 3.5 * kk, 2.5 * kk, INK);
      neckNub(p, qx - 3, qy, 4 * kk, f.frame, KIND);
      spurt(p, qx, qy - 4, 0.4, -1.4, f.frame, KIND, 1.6, 9);
      pool(p, qx, 1, 40 * kk, 4, KIND, 15);
    }) });
  } else {
    items.push({ z: 30, shadow: true, draw: () => withLean(() => head(p, f, m, P, k, { torn: !!body.jaw, split: isMangled(body, 'head'), ravenous })) });
  }
  items.push({ z: 60, draw: () => miasma(p, f, m, P, k) });
  drawOrdered(p, items);
  paintBurn(p, f, MOTHER.box);
}

function paintDead(p: Painter, f: FrameCtx): void {
  const { P, k } = projector(f);
  pool(p, 0, -2, 90, 7, KIND, 9);
  const m: MPose = { ...REST, dy: 30, lean: 0.25, head: [40, -12, 8], jaw: 0.5, heave: 0 };
  p.with({ pivot: [0, 0], angle: 0.08, sy: 0.7 }, () => {
    back(p, { ...f, pose: 'dead' }, { ...m, dy: 52 }, P, k);
    chest(p, f, { ...m, dy: 40 }, P, k, isMangled(f.body, 'torso'));
  });
  if (!isSevered(f.body, 'head')) p.with({ dy: 4 }, () => head(p, { ...f, pose: 'dead' }, { ...m, dy: 0 }, P, k, { torn: !!f.body.jaw, split: isMangled(f.body, 'head'), ravenous: f.form === 'ravenous' }));
  broodSac(p, f, { ...m, dy: 24 }, P, k, true);
  if (f.detail >= 1) spatter(p, 0, -10, 50, f.detail >= 2 ? 16 : 8, KIND, 3);
  paintBurn(p, f, MOTHER.box);
}

function paintGib(p: Painter, part: FpGibPart, f: FrameCtx): void {
  const { P, k } = projector({ ...f, dist: 2 });
  if (part === 'head') {
    p.with({ dy: 40 }, () => head(p, { ...f, pose: 'dead' }, { ...REST, head: [0, -46, 0], jaw: 0.8 }, P, k, { torn: false, split: false, ravenous: false }));
    return;
  }
  // a forepaw / the tail
  p.capsule(-4, -20, 2, 14, 8, 5, (s, _t, x, y) => fur(p, s, x, y, 9));
  woundRing(p, -4, -20, 8, 4, KIND, 3);
  for (let i = 0; i < 5; i++) p.capsule(2 + (i - 2) * 3, 16, 2 + (i - 2) * 4.5, 26, 1.6, 1.0, (s) => (s > 0 ? F[3]! : F[2]!));
  void clamp;
  void tone;
}

export const MOTHER: FpEnemyDef = {
  id: 'rat_mother',
  height: 1.05,
  size: 2,
  blood: 'fresh',
  box: [-130, -150, 140, 30],
  frames: (s) => CLIP_FRAMES[s],
  impact: (s) => (s === 'attack' ? 5 : undefined),
  release: (s) => (s === 'cast' ? 6 : undefined),
  paint: paintMother,
  gibBox: 40,
  gibs: ['head', 'arm'],
  paintGib,
  contact: 95,
  rim: 0,
};

export type { FpActorPose };
