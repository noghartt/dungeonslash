// eel_horror — first-person front view: a giant lamprey-eel rising out of a hole of black flood water in the
// floor, its thick slimy body standing in a swaying S up to a head that faces the camera with a round sucking
// maw ringed by hooked teeth (its silhouette: the toothed disk). Small milky eyes sit on the sides, feelers hang
// around the maw, a ragged fin fringe runs down the back, gill pores line the neck; the hide is olive-black with
// sick spots, the belly a paler band. It rears back (held telegraph), then lunges at the camera — the maw grows
// to fill the frame. Its tail loop breaks the water beside it.
//
// Body plan (no sim def yet, post-MVP): head, torso (the column), tail, maw, tentacle (the feelers).
// Gore: decapitated → the column ends in a ragged ring round the spine; maw torn; eyes; torso gashed open with
// guts; tail severed; feelers cut; slashes by hp; burns. Living: bleeds fresh. 1 u = 1/100 world unit.

import { fbm2, hash3 } from '../../../pixel/prng';
import type { FpActorPose, FpBodyState } from '../look';
import { partOf } from '../look';
import { B, BL, clamp, K, lerp, lightOf, N, Proj, S, smooth, T, toneOf, V, type Mat, type Painter, type Pt, type V3 } from './kit';
import { waterDrip } from './cloth';
import { char, cuts, drip, gut, neckStump, pool, socket, spatter, stain, stump, tornJaw } from './gore';

const HIDE: Mat = { ramp: 'night', base: 2, shadow: 1, light: 3, spec: true };
const BELLY: Mat = { ramp: 'bone', base: 1, shadow: 1, light: 2 };

export const EEL_HEIGHT = 0.96;
export const EEL_BOX: readonly [number, number, number, number] = [-78, -150, 82, 12];

interface EelPose {
  /** centreline control points from the water up to the head (figure space, z toward the camera) */
  spine: V3[];
  /** maw opening 0..1 */
  maw: number;
  /** head tilt (radians, in plane) */
  tilt: number;
  /** body knock (hit) */
  knock: number;
  /** collapsed into a heap on the floor */
  slump: number;
}

const ease = smooth;

function poseOf(pose: FpActorPose, frame: number, phase: number): EelPose {
  const w = Math.sin(phase * Math.PI * 2);
  const w2 = Math.sin(phase * Math.PI * 2 + 1.3);
  // rest: an S rising from the hole
  const rest = (sway: number, lean: number, rise = 1, fwd = 0): V3[] => [
    [0, 0, 0],
    [8 + sway * 2, -22 * rise, -6],
    [-10 + sway * 4, -48 * rise, 4 + fwd * 0.3],
    [4 + sway * 3 + lean * 6, -74 * rise, 6 + fwd * 0.6],
    [lean * 10 + sway * 2, -92 * rise, 10 + fwd],
  ];
  let spine = rest(w, 0);
  let maw = 0.25 + Math.max(0, w2) * 0.3;
  let tilt = w * 0.05;
  let knock = 0;
  let slump = 0;
  switch (pose) {
    case 'attack': {
      const k = [0, 1, 1, 1, 0, 0, 0, 0.4, 0.7, 1][Math.min(9, frame)]!; // 1 = reared back
      const lunge = [0, 0, 0, 0, 0.8, 1, 1, 0.6, 0.25, 0][Math.min(9, frame)]!;
      const back: V3[] = [[0, 0, 0], [10, -24, -8], [-6, -54, -6], [10, -84, -16], [2, -104, -30]];
      const strike: V3[] = [[0, 0, 0], [4, -24, 4], [-4, -46, 22], [2, -62, 46], [0, -66, 74]];
      const r0 = rest(w, 0);
      spine = r0.map((p, i) => {
        const a = back[i]!;
        const b = strike[i]!;
        const q: V3 = [lerp(p[0], a[0], k), lerp(p[1], a[1], k), lerp(p[2], a[2], k)];
        return [lerp(q[0], b[0], lunge), lerp(q[1], b[1], lunge), lerp(q[2], b[2], lunge)];
      });
      maw = Math.max(0.4 * k, lunge > 0.5 ? 1 : 0.6 * lunge);
      tilt = -0.18 * k;
      break;
    }
    case 'cast': {
      const k = ease(Math.min(1, frame / 3)) * (frame > 9 ? 0.5 : 1);
      spine = rest(w * 0.4, 0, 1 + 0.12 * k, -6 * k);
      maw = 0.3 + 0.7 * k;
      tilt = Math.sin(frame * 1.7) * 0.08 * k;
      break;
    }
    case 'hit': {
      const k = [1, 0.8, 0.5, 0.25, 0.1, 0][Math.min(5, frame)]!;
      spine = rest(w, -0.7 * k, 1 - 0.05 * k, -18 * k);
      maw = 0.8 * k + 0.2;
      tilt = 0.3 * k;
      knock = k;
      break;
    }
    case 'block': {
      spine = rest(w * 0.5, 0, 0.82, -8).map(([x, y, z], i) => [x * (1 + i * 0.15), y, z] as V3);
      maw = 0.05;
      tilt = 0.1;
      break;
    }
    case 'dodge': {
      const k = [0.6, 1, 1, 0.7, 0.3, 0][Math.min(5, frame)]!;
      spine = rest(w, 0).map(([x, y, z], i) => [x - k * 6 * i, y + k * 4 * (i / 4), z] as V3);
      tilt = -0.3 * k;
      break;
    }
    case 'dying':
    case 'dead': {
      const k = pose === 'dead' ? 1 : ease(Math.min(1, frame / 8));
      const thrash = pose === 'dying' ? Math.sin(frame * 2.1) * (1 - k) : 0;
      const heap: V3[] = [[0, 0, 0], [-20, -4, 6], [-38, -6, 10], [-20, -8, 22], [6, -7, 26]];
      spine = rest(thrash * 2, 0).map((p, i) => [lerp(p[0], heap[i]![0], k), lerp(p[1], heap[i]![1], k), lerp(p[2], heap[i]![2], k)] as V3);
      maw = 0.6 + 0.3 * (1 - k);
      tilt = lerp(0, 1.25, k);
      slump = k;
      break;
    }
    default:
      break;
  }
  return { spine, maw, tilt, knock, slump };
}

/** Catmull-Rom through the control points. */
function sample(ctrl: V3[], n: number): V3[] {
  const out: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * (ctrl.length - 1);
    const k = Math.min(ctrl.length - 2, Math.floor(t));
    const u = t - k;
    const p0 = ctrl[Math.max(0, k - 1)]!;
    const p1 = ctrl[k]!;
    const p2 = ctrl[k + 1]!;
    const p3 = ctrl[Math.min(ctrl.length - 1, k + 2)]!;
    const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);
    out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1]), f(p0[2], p1[2], p2[2], p3[2])]);
  }
  return out;
}

function hideShade(p: Painter, seed: number) {
  return (nx: number, ny: number, nz: number, t: number, x: number, y: number): number => {
    const v = lightOf(nx, ny, nz);
    const [u, w] = p.U(x + 0.5, y + 0.5);
    // pale belly scutes where the column faces the camera: ring plates, lit on top, a dark seam between
    if (Math.abs(nx + 0.12) < 0.26 && nz > 0.85) {
      const ph = ((t * 34) % 1 + 1) % 1;
      if (ph < 0.16) return toneOf(BELLY, v - 0.7, x, y);
      return toneOf(BELLY, v * 1.1 + (ph < 0.4 ? 0.25 : -0.1), x, y);
    }
    if (p.detail >= 1) {
      const spot = fbm2(u * 0.32 + seed, w * 0.32, 71);
      if (spot > 0.64) return v > 0.3 ? K[3]! : K[1]!;
      if (spot < 0.26) return v > 0.2 ? N[1]! : S[1]!;
      // slime glints
      if (v > 0.74 && hash3(Math.floor(u * 1.5), Math.floor(w * 0.7), seed) % 9 === 0) return T[4]!;
    }
    return toneOf(HIDE, v * 1.12, x, y);
  };
}

export interface EelPaintOptions {
  pose: FpActorPose;
  frame: number;
  phase: number;
  body: FpBodyState | undefined;
  rank: number;
  seed: number;
  D: number;
}

export function paintEel(p: Painter, o: EelPaintOptions): void {
  const proj = new Proj(o.D);
  const P = (v: V3) => proj.p(v);
  const Rr = (r: number, v: V3) => proj.r(r, v[2]);
  const ep = poseOf(o.pose, o.frame, o.phase);
  const body = o.body;
  const headGone = partOf(body, 'head') === 'severed';
  const tailGone = partOf(body, 'tail') === 'severed';
  const feelersGone = partOf(body, 'tentacle') === 'severed';
  const gutted = partOf(body, 'torso') === 'mangled';
  const torn = partOf(body, 'maw') !== 'ok' || !!body?.jaw;
  const bleeding = !!body?.bleed;
  const pts = sample(ep.spine, 22);
  const radius = (i: number) => lerp(9.5, 7.2, i / pts.length);
  const sh = hideShade(p, o.seed);
  const knock = ep.knock * 3;

  // the hole of black flood water it rises from (or the floor pool when dead)
  const water = (front: boolean) => {
    p.region(-30, -8, 30, 6, (u, v) => {
      const a = (u / 26) ** 2 + ((v + 0.5) / 5) ** 2;
      return a <= 1 && (front ? v > -0.5 : v <= -0.5);
    }, (x, y, u, v) => {
      const a = (u / 26) ** 2 + ((v + 0.5) / 5) ** 2;
      const ripple = Math.sin(Math.sqrt(a) * 14 - o.frame * 0.9) > 0.75;
      if (a > 0.86) return ripple ? T[3]! : N[2]!;
      if (ripple && a > 0.25) return N[3]!;
      return hash3(x, y, 2) % 23 === 0 ? T[4]! : N[0]!;
    });
  };
  if (ep.slump < 0.5) water(false);
  else pool(p, -8, -1, 40, 6, 'fresh', 5);

  // tail loop breaking the water beside it
  const tailPts = sample([[18, 0, -4], [26, -14, -6], [36, -18, -4], [42, -8, -2], [44, 0, 0]], 10).map(([x, y, z]) => [x + Math.sin(o.phase * Math.PI * 2) * 2, y * (1 - ep.slump * 0.7), z] as V3);
  const tailEnd = tailGone ? 6 : tailPts.length - 1;
  const tail = tailPts.slice(0, tailEnd + 1);
  p.tube(tail.map(P), tail.map((q, i) => Rr(lerp(5, 2.2, i / 10), q)), tail.map((q) => q[2]), sh);
  if (!tailGone && p.detail >= 1) {
    // tail fin
    const t = P(tailPts[tailPts.length - 1]!);
    p.poly([[t[0] - 1, t[1] - 2], [t[0] + 6, t[1] - 7], [t[0] + 5, t[1] + 1]], (x, y) => (hash3(x, y, 9) % 3 ? N[2]! : K[2]!));
  }
  if (tailGone) {
    const a = P(tailPts[tailEnd]!);
    const b = P(tailPts[tailEnd - 1]!);
    stump(p, a, [a[0] - b[0], a[1] - b[1]], Rr(3.6, tailPts[tailEnd]!), 'fresh', o.frame, bleeding, 23);
  }

  const draw = () => {
    // fin fringe down the back (behind the column, on its right side)
    if (p.detail >= 1) {
      for (let i = 2; i < pts.length - 3; i++) {
        const q = P(pts[i]!);
        const r = Rr(radius(i), pts[i]!);
        const L = r * (0.45 + (hash3(i, 1, o.seed) % 4) * 0.08);
        p.poly([[q[0] + r * 0.7, q[1] - r * 0.5], [q[0] + r * 0.7 + L, q[1] - r * 0.1 + Math.sin(i + o.frame) * 0.6], [q[0] + r * 0.7, q[1] + r * 0.5]], (x, y) => (hash3(x, y, i) % 4 ? N[2]! : V[2]!));
      }
    }
    // the column: one continuous tube (self-occluding by depth)
    const end = headGone ? pts.length - 3 : pts.length - 1;
    const col = pts.slice(0, end + 1);
    p.tube(col.map(P), col.map((q, i) => Rr(radius(i), q)), col.map((q) => q[2]), sh);
    // the water line hides the base: ripples wrap the column
    if (ep.slump < 0.5) water(true);
    // gill pores up the neck
    if (p.detail >= 1 && !headGone) {
      for (let i = 0; i < 6; i++) {
        const q = pts[pts.length - 5 + (i % 3)]!;
        const pq = P(q);
        const r = Rr(radius(pts.length - 5), q);
        p.dot(pq[0] + (i < 3 ? -1 : 1) * r * 0.6, pq[1] + (i % 3) * 1.2, BL[2]!);
      }
    }
    // cuts and the gutted gash along the column
    const mid = P(pts[Math.floor(pts.length * 0.45)]!);
    const midR = Rr(radius(10), pts[10]!);
    if (gutted) gut(p, mid[0], mid[1], midR * 0.85, ep.slump > 0.5 ? 4 : 18, o.frame, 'fresh', o.seed);
    const spots: [number, number, number][] = [6, 9, 13, 16, 18].map((i) => {
      const q = P(pts[i]!);
      return [q[0] + (hash3(i, 3, 1) % 5 - 2), q[1], 6];
    });
    cuts(p, spots, body?.hpFrac, 'fresh', 31);
    // head
    const top = pts[pts.length - 1]!;
    const prev = pts[pts.length - 3]!;
    const ht = P(top);
    const hk = proj.k(top[2]);
    if (headGone) {
      const q = P(pts[end]!);
      neckStump(p, q[0], q[1], Rr(radius(end), pts[end]!) * 0.85, o.frame, 'fresh', bleeding || o.pose !== 'dead', !!body?.pulped);
    } else {
      p.with({ pivot: ht, angle: ep.tilt }, () => head(p, ht, hk, ep, o, sh, torn, feelersGone, bleeding, P(prev)));
    }
  };
  p.with({ dx: knock }, draw);
  if (body?.burn) char(p, -40, -150, 50, 8, body.burn, o.seed);
}

function head(p: Painter, c: Pt, k: number, ep: EelPose, o: EelPaintOptions, sh: ReturnType<typeof hideShade>, torn: boolean, feelersGone: boolean, bleeding: boolean, neck: Pt): void {
  const rx = 13 * k;
  const ry = 11.5 * k;
  const eyes = o.body?.eyes;
  // feelers behind / around the maw
  const sway = Math.sin(o.phase * Math.PI * 2) * 1.5 * k;
  const feelers: [number, number, number][] = [[-0.9, 0.2, 1], [-0.75, 0.75, 0.85], [0.9, 0.25, 1], [0.7, 0.8, 0.9]];
  for (const [fx, fy, L] of feelers) {
    const a: Pt = [c[0] + fx * rx * 0.9, c[1] + fy * ry * 0.7];
    if (feelersGone) {
      stump(p, a, [fx, 1], 1.4 * k, 'fresh', o.frame, bleeding, 40 + fx * 10, false);
      continue;
    }
    const len = 15 * k * L;
    p.chain([a, [a[0] + fx * 4 * k + sway, a[1] + len * 0.5], [a[0] + fx * 2 * k + sway * 1.6, a[1] + len]], 1.3 * k, 0.4 * k, sh);
  }
  // the head: a blunt flattened bulb, gill slits behind
  p.blob(c[0], c[1], rx, ry, (nx, ny, nz, x, y) => sh(nx, ny * 0.8, nz, 0, x, y));
  void neck;
  // eyes, small and milky on the sides
  for (const s of [0, 1] as const) {
    const ex = c[0] + (s === 0 ? -1 : 1) * rx * 0.78;
    const ey = c[1] - ry * 0.35;
    const st = s === 0 ? eyes?.eyeR : eyes?.eyeL;
    if (st === 'lost' || st === 'injured') {
      socket(p, ex, ey, 1.4 * k, 'fresh', st === 'lost', o.frame, 6 * k, s + 3);
      continue;
    }
    p.blob(ex, ey, 1.8 * k, 1.6 * k, () => N[1]!);
    p.blob(ex, ey, 1.3 * k, 1.15 * k, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.4 ? N[6]! : N[5]!));
    p.glow(() => p.dot(ex - 0.4 * k, ey - 0.4 * k, T[7]!));
  }
  // the maw: a round sucking disk with rings of hooked teeth, the throat a black hole
  const mr = 9.4 * k * (0.75 + ep.maw * 0.32);
  const mc: Pt = [c[0], c[1] + ry * 0.12];
  if (torn) {
    tornJaw(p, mc[0], mc[1] - mr * 0.2, mr * 0.95, o.frame, 'fresh', B[4]!, 17);
    return;
  }
  // the sucking disk: a fleshy lip ring (wet blood[6] glint on the lit rim), a gullet of blood[2–4] darkening to ink
  p.blob(mc[0], mc[1], mr, mr * 0.95, (nx, ny, nz, px, py) => {
    const d = Math.sqrt(nx * nx + ny * ny);
    const v = lightOf(nx, ny, nz);
    if (d > 0.86) return v > 0.72 && nx < -0.3 && ny < -0.3 && hash3(px, py, 2) % 4 === 0 ? BL[6]! : v > 0.15 ? V[3]! : V[1]!;
    if (d > 0.62) return v > 0.1 ? BL[4]! : BL[3]!;
    if (d > 0.4) return BL[2]!;
    if (d > 0.25) return BL[1]!;
    return S[0]!;
  });
  const throat = mr * (0.18 + ep.maw * 0.22);
  p.blob(mc[0], mc[1], throat, throat, () => S[0]!);
  // concentric rings of hooked teeth pointing inward (triangles: wide at the root, a sharp tip toward the throat)
  const rings = p.detail >= 2 ? 3 : p.detail >= 1 ? 2 : 1;
  for (let r = 0; r < rings; r++) {
    const rr = mr * (0.84 - r * 0.19);
    const n = Math.max(7, Math.round((14 - r * 3) * Math.min(1.3, k)));
    const len = mr * (0.2 - r * 0.03);
    const half = (Math.PI / n) * 0.55;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2 + r * 0.4 + (o.pose === 'idle' ? Math.sin(o.phase * Math.PI * 2) * 0.05 : 0);
      const root0: Pt = [mc[0] + Math.cos(a0 - half) * rr, mc[1] + Math.sin(a0 - half) * rr * 0.95];
      const root1: Pt = [mc[0] + Math.cos(a0 + half) * rr, mc[1] + Math.sin(a0 + half) * rr * 0.95];
      // hooked: the tip bends a little sideways
      const tip: Pt = [mc[0] + Math.cos(a0 + half * 0.6) * (rr - len), mc[1] + Math.sin(a0 + half * 0.6) * (rr - len) * 0.95];
      const lit = Math.cos(a0 - 3.9) > 0.2;
      p.poly([root0, root1, tip], r === 0 ? (lit ? B[6]! : B[4]!) : lit ? B[5]! : B[3]!);
      if (p.detail >= 2) p.dot(tip[0], tip[1], B[7]!);
    }
  }
  // drool of black water from the lower lip
  waterDrip(p, mc[0] - mr * 0.3, mc[1] + mr * 0.95, o.frame, 4, 14);
  if (o.pose === 'attack' && ep.maw > 0.9) spatter(p, mc[0], mc[1], mr * 1.3, 10, 'fresh', o.frame);
  void drip;
  void stain;
  void clamp;
}

/** Gibs: the head (with its maw), a chunk of the column, the tail end, a feeler. */
export function paintEelGib(p: Painter, part: string, D: number): void {
  const proj = new Proj(D);
  const sh = hideShade(p, 3);
  if (part === 'head' || part === 'maw' || part === 'extraHead') {
    const ep = poseOf('dead', 0, 0);
    head(p, [0, 0], proj.k(0), { ...ep, maw: 0.7 }, { pose: 'dead', frame: 0, phase: 0, body: undefined, rank: 0, seed: 0, D }, sh, false, false, false, [0, 10]);
    stump(p, [0, 9], [0, 1], 6, 'fresh', 0, false, 5);
    return;
  }
  if (part === 'tentacle') {
    p.chain([[0, -6], [2, 0], [0, 6]], 1.4, 0.5, sh);
    stump(p, [0, -6], [0, -1], 1.4, 'fresh', 0, false, 6);
    return;
  }
  // a chunk of the body / tail
  p.chain([[-8, 2], [0, -2], [9, 1]], 6, 4, sh);
  stump(p, [-8, 2], [-1, 0.2], 5.5, 'fresh', 0, false, 7);
  stump(p, [9, 1], [1, 0], 4, 'fresh', 0, false, 8);
}
