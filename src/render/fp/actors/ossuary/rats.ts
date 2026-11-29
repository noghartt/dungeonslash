// bone_rat_swarm, first-person front view: 3–7 mangy grave rats with their spines laid bare along the back,
// bald patches over exposed ribs, naked segmented tails, yellow incisors and ember-red eyes (emissive). A swarm:
// the brief's dismemberment states land on single rats — `severed_arm`: one rat cut in half; `decapitated`: one
// rat headless; `eye_gouged`: the rearing leader loses an eye; `dead`: a scatter of corpses.
// Design units: 1 u = 1/100 world unit, origin on the floor at the swarm's centre, y up is negative. Rats in
// the back rows sit higher on screen and a little smaller (they stand further away on the floor).

import { bayer4 } from '../../../pixel/dither';
import { PAL } from '../../../pixel/palette';
import { fbm2, hash3 } from '../../../pixel/prng';
import { clamp, type Painter, type Pt, type ShadeFn } from './paint';
import { bloodTones, drip, neckNub, pool, spatter, stain, woundRing } from './gore';
import type { FpEnemyDef, FpGibPart, FrameCtx } from './types';
import { CLIP_FRAMES, paintBurn } from './figure';
import { isMangled } from './state';

const S = PAL.stone;
const B = PAL.bone;
const BL = PAL.blood;
const F = PAL.flesh;
const R = PAL.rust;
const INK = S[0]!;
const KIND = 'fresh' as const;

/** Mangy brown fur: violet-grey in shadow, brown in the light, dusty grey-khaki tips. */
const FUR = [S[3]!, S[4]!, R[2]!, R[3]!, R[4]!, B[2]!];
const BONE = { ramp: 'bone', base: 4, shadow: 2, light: 2, specular: true } as const;

function furTone(s: number, shift = 0): number {
  const i = s < -0.6 ? 0 : s < -0.2 ? 1 : s < 0.2 ? 2 : s < 0.55 ? 3 : s < 0.85 ? 4 : 5;
  return FUR[clamp(i + shift, 0, FUR.length - 1)]!;
}

/** Fur with strokes and bald, sore patches (mange), in design coords so it sticks to the rat. */
function fur(p: Painter, s: number, x: number, y: number, seed: number, shift = 0): number {
  const [u, v] = p.U(x + 0.5, y + 0.5);
  if (p.detail >= 1) {
    const m = fbm2(u * 0.35 + seed, v * 0.35, 71);
    if (m > 0.73) {
      // bald, scabbed skin
      if (hash3(Math.floor(u * 2), Math.floor(v * 2), seed) % 7 === 0) return BL[3]!;
      return s > 0.3 ? F[2]! : s > -0.3 ? F[1]! : F[0]!;
    }
  }
  let t = s;
  if (p.detail >= 2 && hash3(Math.floor(u * 2.2 + v * 0.9), Math.floor(v * 3.4), seed + 3) % 7 === 0) t -= 0.45; // strokes
  return furTone(t, shift);
}

/** Naked tail: pinkish grey rings. */
function tailShade(p: Painter, seed: number): ShadeFn {
  return (s, t, x, y) => {
    const ring = Math.floor(t * (p.detail >= 2 ? 16 : p.detail === 1 ? 11 : 7)) % 2 === 0;
    const base = s > 0.4 ? F[3]! : s > -0.25 ? F[2]! : F[1]!;
    if (ring && p.detail >= 1) return s > 0.4 ? F[2]! : F[1]!;
    void seed;
    return base;
  };
}

const PAW = { ramp: 'flesh', base: 3, shadow: 2, light: 1 } as const;

// ---- rats ------------------------------------------------------------------------------------------------------

type RatKind = 'side' | 'front' | 'rear';

interface Rat {
  kind: RatKind;
  x: number;
  /** depth row: 0 front, 1 middle, 2 back */
  row: number;
  /** +1 faces right, -1 left (side rats) */
  facing: 1 | -1;
  scale: number;
  /** bony skull snout */
  bony: boolean;
  seed: number;
}

const ROW_Y = [0, -6.5, -12];
const ROW_S = [1, 0.9, 0.8];

/** The swarm's slots in order of importance; the first `count` are used. */
const SLOTS: readonly Omit<Rat, 'seed'>[] = [
  { kind: 'rear', x: 0, row: 1, facing: 1, scale: 1.0, bony: true },
  { kind: 'front', x: -27, row: 0, facing: 1, scale: 1.0, bony: true },
  { kind: 'side', x: 21, row: 0, facing: -1, scale: 1.0, bony: true },
  { kind: 'side', x: -33, row: 2, facing: 1, scale: 0.95, bony: false },
  { kind: 'front', x: 24, row: 2, facing: 1, scale: 0.9, bony: false },
  { kind: 'side', x: -6, row: 0, facing: 1, scale: 0.72, bony: false },
  { kind: 'front', x: 42, row: 1, facing: 1, scale: 0.8, bony: false },
];

/** Rats in a swarm for a seed: 3..7 (seed 0 → 5). */
export function ratCount(seed: number): number {
  return seed === 0 ? 5 : 3 + (hash3(seed, 7, 1) % 5);
}

function swarm(seed: number): Rat[] {
  const n = ratCount(seed);
  return SLOTS.slice(0, n).map((r, i) => ({
    ...r,
    x: r.x + (seed ? ((hash3(seed, i, 2) % 7) - 3) * 0.8 : 0),
    seed: 17 + i * 31 + seed * 7,
  }));
}

interface RatAnim {
  /** head bob (design units) */
  sniff: number;
  /** tail sway */
  tail: number;
  /** paw lift */
  paw: number;
  /** mouth open 0..1 */
  mouth: number;
}

function ratAnim(f: FrameCtx, i: number): RatAnim {
  const fr = f.frame + i * 5;
  const ph = (fr / 16) * Math.PI * 2;
  return {
    sniff: fr % 4 < 2 ? 0 : 0.5,
    tail: Math.sin(ph) * 1.6,
    paw: fr % 8 < 2 ? 0.8 : 0,
    mouth: (fr % 16) < 6 ? 1 : 0.2,
  };
}

// ---- side rat (profile, facing +x) ----------------------------------------------------------------------------

const BODY: readonly [number, number, number, number][] = [
  [-7.6, -7.0, 6.4, 6.0],
  [-1.6, -7.8, 8.6, 5.9],
  [5.0, -6.8, 5.2, 4.7],
];

function inBody(u: number, v: number): boolean {
  for (const [cx, cy, rx, ry] of BODY) if (((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2 <= 1) return true;
  return false;
}

const SPINE: readonly Pt[] = [[6.6, -10.6], [3.2, -12.6], [-0.8, -13.5], [-4.8, -13.2], [-8.8, -12.6], [-12.2, -10.0]];

interface SideOpts {
  headless?: boolean;
  /** rear up on the hind legs (radians, negative = head up) */
  rear?: number;
  /** mouth open 0..1 (screech) */
  open?: number;
}

function sideRat(p: Painter, f: FrameCtx, r: Rat, a: RatAnim, o: SideOpts = {}): void {
  const sd = r.seed;
  const rear = o.rear ?? 0;
  const furFn = (shift: number): ShadeFn => (s, _t, x, y) => fur(p, s, x, y, sd, shift);
  const dead = f.state === 'dead';
  if (dead) {
    // stiff dead legs sticking out, paws curled
    for (const [x0, y0, x1, y1, sh] of [[5.6, -4.6, 7.2, 2.6, -1], [-7.6, -4.6, -8.6, 2.2, -1], [7.2, -4.4, 10.0, 1.6, 0], [-6.4, -4.0, -5.0, 2.8, 0]] as const) {
      p.capsule(x0, y0, x1, y1, 1.0, 0.6, furFn(sh));
      p.capsule(x1, y1, x1 + 1.2, y1 - 0.6, 0.55, 0.4, { ...PAW, base: 2 + sh });
    }
  } else {
  // hind legs and tail stay on the floor
  p.chain([[-8.2, -5.4], [-6.4, -2.4], [-4.8, -0.6]], 1.3, 0.7, furFn(-1));
  p.capsule(-4.8, -0.6, -2.4, -0.4, 0.55, 0.45, { ...PAW, base: 2 });
  }
  const tw = a.tail;
  p.chain([[-12.4, -6.4 + (rear ? 4.4 : 0)], [-17.0, -4.0 + tw * 0.2 + (rear ? 2.6 : 0)], [-22.0, -3.2 + tw * 0.5 + (rear ? 1.8 : 0)], [-26.6, -4.6 + tw + (rear ? 2.6 : 0)], [-30.0, -3.4 + tw * 1.2 + (rear ? 2.2 : 0)]], 1.15, 0.3, tailShade(p, sd));
  p.with({ pivot: [-8.4, -3.6], angle: rear }, () => {
    // far foreleg (a step darker)
    if (!dead) {
      p.capsule(5.4, -4.6, 6.6, -0.8 - (rear ? a.paw : 0), 1.0, 0.7, furFn(-1));
      p.capsule(6.6, -0.8, 7.8, -0.4, 0.6, 0.5, { ...PAW, base: 2 });
    }
    // body
    p.region(-14.5, -14, 10.5, -1, inBody, (x, y, u, v) => {
      const nx = (u + 1.5) / 14;
      const ny = (v + 7.4) / 6.4;
      let s = -nx * 0.35 - ny * 0.9 + 0.1;
      if (ny > 0.55) return s > -0.4 ? B[2]! : B[1]!; // pale belly fur
      if (nx * nx + ny * ny > 0.85) s -= 0.35;
      return fur(p, s, x, y, sd);
    });
    // a bald flank: skin torn off the ribs
    if (f.detail >= 1 && !r.bony) {
      const [cx, cy] = [-2.6, -7.4];
      p.ellipse(cx, cy, 3.8, 2.8, (x, y, nx, ny) => {
        if (nx * nx + ny * ny > 0.62) return hash3(x, y, sd) % 2 ? BL[2]! : F[1]!;
        return BL[1]!;
      });
      const n = f.detail >= 2 ? 4 : 3;
      for (let i = 0; i < n; i++) {
        const rx = cx - 2.4 + (i * 4.8) / (n - 1);
        p.line(rx + 0.6, cy - 2.0, rx - 0.2, cy + 1.8, B[i % 2 ? 4 : 5]!);
      }
    }
    // near foreleg (raised and clawing when rearing)
    const lift = rear ? 1.4 + a.paw : a.paw;
    if (!dead) p.chain([[6.2, -4.8], [7.4 + (rear ? 1.2 : 0), -2.6], [7.8 + (rear ? 2.0 : 0), -0.8 - lift]], 1.25, 0.8, furFn(0));
    if (!dead) p.capsule(7.8 + (rear ? 2.0 : 0), -0.8 - lift, 9.4 + (rear ? 2.0 : 0), -0.4 - lift, 0.65, 0.5, PAW);
    if (f.detail >= 2 && !dead) p.dot(9.6 + (rear ? 2.0 : 0), -0.3 - lift, B[5]!);
  });
  // near haunch and hind leg
  p.ellipse(-8.6, -5.4, 3.8, 3.6, (x, y, nx, ny) => fur(p, -nx * 0.5 - ny * 0.8, x, y, sd));
  if (!dead) {
    p.chain([[-7.4, -3.2], [-6.0, -1.4], [-4.4, -0.6]], 1.2, 0.7, furFn(0));
    p.capsule(-4.4, -0.6, -1.4, -0.4, 0.6, 0.45, PAW);
    if (f.detail >= 2) p.dot(-1.2, -0.3, B[5]!);
  }
  p.with({ pivot: [-8.4, -3.6], angle: rear }, () => {
    // the spine laid bare along the back: raw flesh, then vertebrae with their spines
    p.chain(SPINE, 1.5, 1.2, (s, _t, x, y) => (s > 0.4 ? F[2]! : hash3(x, y, sd) % 3 ? BL[2]! : F[1]!));
    const nv = [5, 7, 9, 11][f.detail]!;
    for (let i = 0; i < nv; i++) {
      const t = i / (nv - 1);
      const seg = Math.min(SPINE.length - 2, Math.floor(t * (SPINE.length - 1)));
      const lt = t * (SPINE.length - 1) - seg;
      const a0 = SPINE[seg]!;
      const a1 = SPINE[seg + 1]!;
      const vx = a0[0] + (a1[0] - a0[0]) * lt;
      const vy = a0[1] + (a1[1] - a0[1]) * lt;
      p.sphere(vx, vy, 0.95, 0.8, BONE);
      if (f.detail >= 1) p.capsule(vx, vy - 0.4, vx - 0.3, vy - 1.5, 0.4, 0.2, BONE);
    }
    if (o.headless) return;
    // head: fur behind the eyes, a bare skull snout on bony rats
    const hb = a.sniff;
    p.with({ dy: hb, pivot: [7, -7], angle: hb * 0.05 + (rear ? 0.35 : 0) }, () => sideHead(p, f, r, o.open ?? 0));
  });
}

function sideHead(p: Painter, f: FrameCtx, r: Rat, open = 0): void {
  const sd = r.seed;
  if (open > 0) {
    // the lower jaw dropped open: a red-black mouth and the lower incisors
    p.with({ pivot: [9.6, -4.0], angle: open * 0.42 }, () => {
      p.poly([[9.4, -4.6], [17.2, -3.4], [16.6, -2.2], [10.0, -2.6]], (x, y) => furTone(-0.2 - (y % 2) * 0.1));
      p.capsule(16.6, -3.2, 16.9, -4.6, 0.36, 0.28, { ramp: 'bone', base: 5, shadow: 2, light: 1 });
    });
    p.poly([[10.0, -4.6], [17.8, -3.6], [16.4, -2.6 + open * 2.4], [10.4, -3.0]], (x, y) => (hash3(x, y, 3) % 3 ? BL[2]! : INK));
  }
  const head: Pt[] = [[6.2, -10.6], [10.6, -11.4], [14.8, -9.2], [18.6, -5.8], [19.6, -4.2], [18.4, -3.0], [14.2, -2.6 - (open ? 0.6 : 0)], [9.2, -3.4 - (open ? 0.6 : 0)], [5.8, -5.6]];
  p.poly(head, (x, y) => {
    const [u, v] = p.U(x + 0.5, y + 0.5);
    let s = 0.25 - (v + 7) * 0.12;
    if (v > -4.4) s -= 0.4;
    if (r.bony && u > 13.2) {
      // bare skull: bone with a dark nasal pit
      return B[s > 0.4 ? 6 : s > -0.1 ? 5 : s > -0.5 ? 3 : 2]!;
    }
    return fur(p, s, x, y, sd);
  });
  if (r.bony && f.detail >= 1) p.line(13.4, -9.0, 13.0, -3.0, R[2]!); // torn edge of the skin
  // nose
  p.dot(19.2, -4.4, r.bony ? INK : F[3]!);
  // ear: torn, pink inside
  p.ellipse(9.4, -11.8, 2.1, 2.4, (_x, _y, nx, ny) => (nx * nx + ny * ny > 0.5 ? furTone(-nx - ny) : F[2]!));
  if (f.detail >= 2) p.ellipse(10.6, -13.4, 0.6, 0.6, INK);
  if (f.state === 'dead') {
    // eye gone dark
    p.ellipse(13.0, -7.8, 1.0, 0.8, INK);
    return incisors(p, f);
  }
  // eye: a dark socket and the ember-red light
  p.ellipse(13.0, -7.8, 1.05, 0.85, INK);
  p.glow(() => {
    p.dot(13.1, -7.9, BL[7]!);
    if (f.detail >= 2) p.dot(12.6, -7.9, BL[5]!);
  });
  incisors(p, f);
}

function incisors(p: Painter, f: FrameCtx): void {
  p.capsule(17.4, -3.0, 17.8, -1.4, 0.4, 0.3, { ramp: 'bone', base: 5, shadow: 2, light: 1 });
  if (f.detail >= 2) {
    // whiskers
    p.line(18.6, -4.8, 22.4, -6.6, S[7]!);
    p.line(18.8, -4.2, 22.8, -4.4, S[6]!);
  }
}

// ---- front rat (head-on) --------------------------------------------------------------------------------------

interface FrontOpts {
  open?: number;
  gouged?: boolean;
}

function frontHead(p: Painter, f: FrameCtx, r: Rat, o: FrontOpts): void {
  const sd = r.seed;
  // ears
  for (const k of [-1, 1] as const) {
    p.region(k * 4.6 - 2.2, -14.2, k * 4.6 + 2.2, -9.6, (u, v) => {
      const nx = (u - k * 4.6) / 1.9;
      const ny = (v + 11.8) / 2.1;
      // a ragged notch bitten out of the rim
      const notch = ((u - k * 5.6) ** 2 + (v + 13.4) ** 2) < 0.5;
      return nx * nx + ny * ny <= 1 && !notch;
    }, (_x, _y, u, v) => {
      const nx = (u - k * 4.6) / 1.9;
      const ny = (v + 11.8) / 2.1;
      return nx * nx + ny * ny > 0.45 ? furTone(-nx * 0.7 - ny - (k > 0 ? 0.4 : 0)) : k < 0 ? F[2]! : F[1]!;
    });
  }
  const open = o.open ?? 0;
  // the wedge of the head pointing at us
  const head: Pt[] = [[-4.6, -10.6], [-2.4, -12.4], [2.4, -12.4], [4.6, -10.6], [3.6, -7.6], [1.8, -4.2], [0.8, -2.4], [-0.8, -2.4], [-1.8, -4.2], [-3.6, -7.6]];
  p.rimPoly(head, FUR[0]!);
  p.poly(head, (x, y) => {
    const [u, v] = p.U(x + 0.5, y + 0.5);
    let s = 0.3 - u * 0.14 - (v + 9) * 0.04;
    if (v > -10.6 && v < -9.4 && Math.abs(u) > 0.8) s -= 0.6; // brow shadow over the eyes
    if (r.bony && v > -6.8) return B[u < -0.5 ? 6 : u < 0.8 ? 5 : 3]!; // bare skull snout
    if (Math.abs(u) > 3.0) s -= 0.35;
    return fur(p, s, x, y, sd);
  });
  if (r.bony && f.detail >= 1) {
    p.line(-3.0, -6.8, 3.0, -6.8, R[2]!);
    p.dot(-0.5, -3.6, INK);
    p.dot(0.5, -3.6, INK);
  } else {
    p.ellipse(0, -3.0, 0.9, 0.6, F[3]!);
  }
  if (open > 0) {
    // screeching: the lower jaw drops away from the incisors, the mouth a red-black slot
    p.poly([[-1.5, -3.6], [1.5, -3.6], [1.1, -0.4 + open], [-1.1, -0.4 + open]], (x, y) => {
      const [, v] = p.U(x + 0.5, y + 0.5);
      return v > -0.9 + open ? F[1]! : v > -2.0 ? BL[2]! : INK;
    });
    p.capsule(-0.45, -0.6 + open, -0.45, -1.8 + open * 0.5, 0.32, 0.25, { ramp: 'bone', base: 5, shadow: 2, light: 1 });
    p.capsule(0.45, -0.6 + open, 0.45, -1.8 + open * 0.5, 0.32, 0.25, { ramp: 'bone', base: 4, shadow: 2, light: 1 });
  }
  // incisors
  p.capsule(-0.4, -2.8, -0.4, -1.2, 0.36, 0.3, { ramp: 'bone', base: 5, shadow: 2, light: 1 });
  p.capsule(0.4, -2.8, 0.4, -1.2, 0.36, 0.3, { ramp: 'bone', base: 4, shadow: 2, light: 1 });
  // eyes
  for (const k of [-1, 1] as const) {
    if (o.gouged && k < 0) continue;
    p.poly([[k * 1.4, -8.0], [k * 3.6, -9.4], [k * 3.4, -7.8], [k * 2.0, -7.2]], INK);
    p.glow(() => {
      p.dot(k * 2.6, -8.3, BL[7]!);
      if (f.detail >= 2) p.dot(k * 2.6 - k * 0.5, -8.0, BL[5]!);
    });
  }
  if (o.gouged) {
    const t = bloodTones(KIND);
    p.ellipse(-2.6, -8.4, 1.5, 1.2, (x, y, nx, ny) => (nx * nx + ny * ny > 0.6 ? t.rim : ny > 0 ? (hash3(x, y, 5) % 3 ? t.mid : t.light) : INK));
    p.dot(-3.0, -8.7, t.wet);
    stain(p, [[-2.6, -7.4], [-2.9, -5.6], [-2.4, -3.6]], 0.5, KIND, 6);
    drip(p, -2.4, -3.6, 1.6, f.frame, KIND, 3);
    spatter(p, -2.4, -10.0, 2.2, f.detail >= 2 ? 4 : 2, KIND, 9);
  }
  if (f.detail >= 2) {
    for (const k of [-1, 1] as const) {
      p.line(k * 1.6, -3.6, k * 6.4, -4.8, S[7]!);
      p.line(k * 1.8, -3.2, k * 6.8, -2.6, S[6]!);
    }
  }
}

function frontRat(p: Painter, f: FrameCtx, r: Rat, a: RatAnim, gouged = false): void {
  const sd = r.seed;
  // tail curling out from behind
  const tw = a.tail;
  p.chain([[3.4, -5.0], [8.6, -2.4], [13.6, -3.4 + tw * 0.5], [18.0, -1.8 + tw]], 1.0, 0.3, tailShade(p, sd));
  // the back rising behind the head, spine bared along its crest
  p.ellipse(0, -9.6, 7.6, 5.6, (x, y, nx, ny) => fur(p, -nx * 0.6 - ny * 0.8, x, y, sd, -1));
  p.chain([[0, -15.0], [0.2, -12.6]], 1.4, 1.2, (s, _t, x, y) => (s > 0.4 ? F[2]! : hash3(x, y, sd) % 3 ? BL[2]! : F[1]!));
  for (const vy of f.detail >= 1 ? [-15.0, -13.4] : [-14.6]) p.sphere(0.1, vy, 0.95, 0.75, BONE);
  // forepaws
  for (const k of [-1, 1] as const) {
    p.capsule(k * 3.6, -4.4, k * 3.9, -1.0 - (k > 0 ? a.paw : 0), 1.1, 0.8, (s, _t, x, y) => fur(p, s, x, y, sd));
    p.ellipse(k * 4.0, -0.8 - (k > 0 ? a.paw : 0), 1.1, 0.7, (_x, _y, nx) => (nx < 0 ? F[3]! : F[2]!));
  }
  p.with({ dy: a.sniff }, () => frontHead(p, f, r, { gouged, open: gouged ? 0.9 : a.mouth > 0.5 ? 0.7 : 0.25 }));
}

// ---- rearing rat (the leader, standing up) -------------------------------------------------------------------

function rearRat(p: Painter, f: FrameCtx, r: Rat, a: RatAnim, gouged: boolean): void {
  const sd = r.seed;
  const tw = a.tail;
  p.chain([[2.6, -2.2], [8.4, -0.9], [14.2, -2.4 + tw * 0.4], [19.0, -1.2 + tw]], 1.15, 0.3, tailShade(p, sd));
  // hind feet and haunches
  for (const k of [-1, 1] as const) {
    p.capsule(k * 3.0, -1.0, k * 6.6, -0.4, 0.75, 0.55, PAW);
    p.ellipse(k * 4.2, -5.0, 3.8, 4.3, (x, y, nx, ny) => fur(p, -nx * 0.6 - ny * 0.7 - (k > 0 ? 0.3 : 0), x, y, sd));
  }
  // torso upright, the chest skin torn open over the ribs
  p.ellipse(0, -13.4, 5.2, 8.8, (x, y, nx, ny) => {
    const s = -nx * 0.65 - ny * 0.5 + 0.1;
    if (Math.abs(nx) < 0.42 && ny > -0.2) return s > -0.1 ? B[2]! : B[1]!; // pale belly
    return fur(p, nx * nx + ny * ny > 0.8 && s < 0 ? s - 0.35 : s, x, y, sd);
  });
  if (f.detail >= 1) {
    const [cx, cy] = [0, -15.2];
    p.ellipse(cx, cy, 3.0, 3.8, (x, y, nx, ny) => (nx * nx + ny * ny > 0.66 ? (hash3(x, y, sd) % 2 ? BL[2]! : F[1]!) : BL[1]!));
    const n = [0, 3, 4, 5][f.detail]!;
    for (let i = 0; i < n; i++) {
      const ry = cy - 2.6 + (i * 5.0) / Math.max(1, n - 1);
      for (const k of [-1, 1] as const) p.line(k * 0.4, ry, k * 2.6, ry + 0.9, B[k < 0 ? 5 : 4]!);
    }
    p.line(0, cy - 3.0, 0, cy + 2.6, B[5]!);
  }
  // raised forepaws
  for (const k of [-1, 1] as const) {
    const lift = k > 0 ? a.paw : 0;
    p.chain([[k * 4.2, -18.6], [k * 6.0, -15.6], [k * 3.6, -19.4 - lift]], 1.1, 0.75, (s, _t, x, y) => fur(p, s, x, y, sd, k > 0 ? -1 : 0));
    p.ellipse(k * 3.2, -19.8 - lift, 1.1, 0.8, (_x, _y, nx) => (nx < 0 ? F[3]! : F[2]!));
    if (f.detail >= 2) {
      p.dot(k * 2.4, -20.6 - lift, B[5]!);
      p.dot(k * 3.4, -20.9 - lift, B[5]!);
    }
  }
  // head up, screeching
  p.with({ dy: -10.2, sx: 1.1, sy: 1.1, pivot: [0, -12] }, () => frontHead(p, f, r, { open: a.mouth * 1.4, gouged }));
}

// ---- the swarm -------------------------------------------------------------------------------------------------

function placed(p: Painter, r: Rat, dx: number, dy: number, fn: () => void, grow = 1): void {
  const s = r.scale * ROW_S[r.row]! * grow;
  p.with({ dx: r.x + dx, dy: ROW_Y[r.row]! + dy }, () => {
    p.with({ sx: s * (r.kind !== 'front' ? r.facing : 1), sy: s }, fn);
  });
}

/** Per-rat offset of a swarm pose: [dx, dy, grow, mouth]; the swarm moves as a mass toward / away from the camera. */
function swarmMove(f: FrameCtx, i: number, r: Rat): [number, number, number, number] {
  const k = (keys: readonly number[]) => keys[Math.min(keys.length - 1, f.frame)] ?? 0;
  switch (f.pose) {
    case 'attack': {
      // bunch up (held) → surge at the camera (bigger, lower on screen) → impact → scurry back
      const pull = k([0.1, 0.3, 0.5, 0.55, 0.55, 0.2, 0, 0, 0, 0.1, 0.2, 0.15, 0.1, 0]);
      const surge = k([0, 0, -0.1, -0.12, -0.12, 0.7, 1, 1, 0.8, 0.5, 0.3, 0.15, 0.05, 0]);
      return [-r.x * pull * 0.35, 1.2 * pull + surge * 9 * (1 + r.row * 0.3), 1 + surge * 0.28, surge > 0.3 || pull > 0.4 ? 1.3 : 0];
    }
    case 'cast': {
      // overrun: the swarm fans out wide and pours forward
      const spread = k([0, 0.2, 0.4, 0.6, 0.6, 0.6, 0.9, 1, 1, 0.8, 0.6, 0.4, 0.2, 0]);
      return [r.x * spread * 0.35, spread * 6 * (1 + r.row * 0.4), 1 + spread * 0.18, spread > 0.5 ? 1.2 : 0.4];
    }
    case 'block': {
      // huddle into a heap of backs and tails
      const h = k([0.3, 0.7, 1, 1, 1, 0.95, 0.92, 0.95, 1, 1, 1, 1]);
      return [-r.x * h * 0.45, -r.row * 2.5 * h, 1, 0];
    }
    case 'dodge': {
      const d = k([0.3, 0.8, 1, 1, 0.9, 0.6, 0.3, 0]);
      return [(i % 2 ? 1 : -1) * d * 14, -d * 1.5, 1, 0.6];
    }
    case 'dying': {
      // scattering in panic, the bodies falling still one by one
      const d = Math.min(1, f.frame / 6);
      return [(i % 2 ? 1 : -1) * d * (8 + i * 3), d * 1.5, 1, 1.3];
    }
    default:
      return [0, 0, 1, -1];
  }
}

function paintSwarm(p: Painter, f: FrameCtx): void {
  const rats = swarm(f.seed);
  if (f.pose === 'dead' || (f.pose === 'dying' && f.frame >= 8)) {
    paintDead(p, f, rats);
    paintBurn(p, f, BONE_RAT_SWARM.box);
    return;
  }
  const hit = f.pose === 'hit' ? ([1, 0.8, 0.5, 0.25, 0.1, 0, 0, 0][f.frame] ?? 0) : 0;
  const victim = 2; // the big side rat in front
  const mangled = isMangled(f.body, 'mass');
  // the dying fall one by one (front rats first)
  const fallen = (i: number) => f.pose === 'dying' && f.frame >= 3 + i;
  // back rows first
  const order = rats.map((_, i) => i).sort((a, b) => rats[b]!.row - rats[a]!.row || a - b);
  for (const i of order) {
    const r = rats[i]!;
    const a = ratAnim(f, i);
    const [mx, my, grow, mouth] = swarmMove(f, i, r);
    if (mouth >= 0) a.mouth = mouth;
    const jx = hit ? (i % 2 ? 1.6 : -1.6) * hit : 0;
    const jy = hit ? -1.4 * hit : 0;
    if (fallen(i)) {
      placed(p, r, mx, my, () => p.with({ pivot: [0, -6.5], angle: Math.PI - 0.2, dy: -1.8 }, () => sideRat(p, { ...f, state: 'dead', pose: 'dead' }, { ...r, kind: 'side' }, { sniff: 0, tail: 0, paw: 0, mouth: 0 }, { open: 0.6 })), grow);
      continue;
    }
    if (i === victim && (f.state === 'severed_arm' || mangled)) {
      placed(p, r, mx, my, () => cutRat(p, f, r, a), grow);
      continue;
    }
    if ((i === victim && f.state === 'decapitated') || (mangled && i === 0)) {
      placed(p, r, mx, my, () => headlessRat(p, f, r, a), grow);
      continue;
    }
    placed(p, r, jx + mx, jy + my, () => {
      if (r.kind === 'side') sideRat(p, f, r, a);
      else if (r.kind === 'front') frontRat(p, f, r, a, f.state === 'eye_gouged' && i === 1);
      else sideRat(p, f, r, a, { rear: -0.78, open: hit ? 1 : a.mouth });
    }, grow);
  }
  if (mangled) {
    pool(p, -6, -0.6, 26, 2.2, KIND, 41);
    if (f.detail >= 1) spatter(p, 0, -8, 16, f.detail >= 2 ? 12 : 6, KIND, 43);
  }
  paintBurn(p, f, BONE_RAT_SWARM.box);
}

/** A rat cut in two across the belly: the front half still twitching, the back half a step away, guts between. */
function cutRat(p: Painter, f: FrameCtx, r: Rat, a: RatAnim): void {
  const cut = -2.2;
  const t = bloodTones(KIND);
  pool(p, -4.6, -0.6, 11, 1.6, KIND, r.seed);
  const jag = (v: number) => (Math.floor(v * 1.3) % 2 ? 0.45 : -0.2);
  // the back half, knocked away and tipped up
  p.with({ dx: -7.2, dy: 0.6, pivot: [cut, -2], angle: -0.2 }, () => {
    p.clipTo((u, v) => u < cut + jag(v), () => sideRat(p, f, r, { ...a, paw: 0 }, { headless: true }));
    woundFace(p, f, cut - 0.3, t, -1);
  });
  // guts spilled on the floor between the halves
  p.chain([[cut - 0.6, -3.4], [cut - 2.2, -1.2], [cut - 3.8, -2.2], [cut - 5.0, -0.8], [cut - 6.2, -1.4]], 0.9, 0.7, (s, _t2, x, y) => (s > 0.35 ? F[4]! : s > -0.2 ? F[3]! : hash3(x, y, 2) % 2 ? F[2]! : BL[4]!));
  // the front half, still clawing
  p.with({ pivot: [cut, -2], angle: 0.05 }, () => {
    p.clipTo((u, v) => u > cut + jag(v), () => sideRat(p, f, r, a));
    woundFace(p, f, cut + 0.3, t, 1);
  });
  drip(p, cut + 0.3, -4.0, 1.6, f.frame, KIND, r.seed);
}

function woundFace(p: Painter, f: FrameCtx, cut: number, t: ReturnType<typeof bloodTones>, side: 1 | -1): void {
  // the cut face seen edge-on: a ragged band of raw meat with the white knuckle of the spine at the top
  p.region(cut - 1.4, -13.6, cut + 1.4, -1.2, (u, v) => {
    const w = 0.55 + (hash3(Math.floor(v * 2), 3, 9) % 3) * 0.2;
    return Math.abs(u - cut) < w && v > -12.8 && v < -1.8 && inBody(cut - side * 0.6, v);
  }, (x, y, _u, v) => (v > -3.6 ? t.dark : hash3(x, y, 4) % 4 === 0 ? t.light : hash3(x, y, 5) % 3 === 0 ? F[3]! : t.mid));
  p.sphere(cut, -12.2, 0.9, 0.8, BONE);
  p.dot(cut + side * 0.2, -12.6, B[7]!);
  if (f.detail >= 1) p.dot(cut, -6.0, t.wet);
}

/** A rat without its head: the neck a torn stump, blood pumping onto the floor. */
function headlessRat(p: Painter, f: FrameCtx, r: Rat, a: RatAnim): void {
  pool(p, 12, -0.6, 6.5, 1.3, KIND, r.seed);
  sideRat(p, f, r, { ...a, sniff: 0 }, { headless: true });
  p.with({ pivot: [7.6, -7.4], angle: Math.PI / 2 }, () => neckNub(p, 7.6, -7.4, 1.7, f.frame, KIND));
  woundRing(p, 7.6, -7.4, 1.3, 2.6, KIND, 3);
  stain(p, [[8.2, -5.4], [8.8, -3.0], [9.4, -1.2]], 0.5, KIND, 4);
  drip(p, 9.0, -5.6, 1.6, f.frame + 3, KIND, 7);
  if (f.detail >= 1) spatter(p, 13, -4, 4.5, f.detail >= 2 ? 7 : 3, KIND, 2);
}

// ---- dead: a scatter of corpses ----------------------------------------------------------------------------------

function paintDead(p: Painter, f: FrameCtx, rats: Rat[]): void {
  // [x, row, angle, mirror]: belly up with the legs stiff in the air, or keeled over on a side
  const spots: [number, number, number, number][] = [
    [-3, 0, Math.PI - 0.1, 1],
    [-40, 0, Math.PI + 0.22, -1],
    [36, 0, 0.36, -1],
    [-20, 2, Math.PI - 0.3, -1],
    [17, 2, Math.PI + 0.12, 1],
    [-52, 1, -0.3, 1],
    [50, 1, Math.PI - 0.2, -1],
  ];
  const df: FrameCtx = { ...f, state: 'dead', pose: 'dead' };
  const order = rats.map((_, i) => i).sort((a, b) => spots[b]![1] - spots[a]![1] || a - b);
  // the blood first, so the pools run together under the bodies
  for (const i of order) {
    const r = rats[i]!;
    const [x, row] = spots[i]!;
    const s = r.scale * ROW_S[row]!;
    pool(p, x - 2 * s, ROW_Y[row]! * 0.9 - 0.8, 10 * s, 1.6 * s, KIND, r.seed);
  }
  for (const i of order) {
    const r = rats[i]!;
    const [x, row, ang, mir] = spots[i]!;
    const s = r.scale * ROW_S[row]! * 0.85;
    const onBack = Math.abs(Math.abs(ang) - Math.PI) < 1;
    p.with({ dx: x, dy: ROW_Y[row]! * 0.9 }, () => {
      p.with({ sx: s * mir, sy: s }, () => {
        // on its back the spine lies along the floor; on its side the body sinks into a sprawl
        p.with({ pivot: [0, -6.5], angle: ang, dy: onBack ? -1.8 : 2.2 * Math.sign(ang) }, () => sideRat(p, df, { ...r, kind: 'side' }, { sniff: 0, tail: (i % 3) - 1, paw: 0, mouth: 0 }, { open: 0.6 }));
      });
    });
  }
  if (f.detail >= 1) spatter(p, 6, -6, 14, f.detail >= 2 ? 10 : 5, KIND, 3);
}

// ---- gibs ------------------------------------------------------------------------------------------------------

function paintGib(p: Painter, part: FpGibPart, f: FrameCtx): void {
  const r: Rat = { kind: 'side', x: 0, row: 0, facing: 1, scale: 1, bony: true, seed: 17 };
  const a: RatAnim = { sniff: 0, tail: 0, paw: 0, mouth: 0 };
  if (part === 'head') {
    p.with({ dx: -12.5, dy: 7 }, () => {
      sideHead(p, f, r);
      woundRing(p, 6.6, -7.2, 1.0, 2.4, KIND, 2);
    });
    return;
  }
  // the back half of a rat
  p.with({ dx: 8, dy: 8 }, () => {
    p.clipTo((u) => u < -2.2, () => sideRat(p, f, { ...r, bony: false }, a, { headless: true }));
    woundFace(p, f, -2.5, bloodTones(KIND), -1);
  });
}

export const BONE_RAT_SWARM: FpEnemyDef = {
  id: 'bone_rat_swarm',
  height: 0.34,
  box: [-80, -44, 74, 8],
  blood: 'fresh',
  frames: (s) => CLIP_FRAMES[s],
  impact: (s) => (s === 'attack' ? 6 : s === 'cast' ? 7 : undefined),
  paint: paintSwarm,
  gibBox: 22,
  paintGib,
  contact: 50,
  rim: 0,
  seeded: true,
};

export { bayer4 };
