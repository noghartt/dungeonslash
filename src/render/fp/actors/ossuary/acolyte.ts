// crypt_acolyte, first-person front view on the 3D rig: a living man who chose the Ossuary, 7.5 heads under a
// pointed grave-wool cowl (his silhouette), a gaunt pale face in the hood's shadow with a violet glint in the eyes,
// a stole embroidered with bone-thread glyphs, a rosary of finger bones, a candle burning in a skull in his left
// hand, his right — the casting hand — bound in black ink and grave-linen. Living: he bleeds fresh red, stumps spurt.
// Clips: idle (whispering, the candle guttering), attack = dark bolt (violet gathers in the right hand, held → the
// hand thrust at the camera, the bolt leaves at `release`), cast = raise dead (arms flung up, grave light from the
// floor), block (cowering behind the skull-candle held out as a ward), dodge, hit, dying → a heap of robe.

import { fbm2, hash3 } from '../../../pixel/prng';
import { PAL } from '../../../pixel/palette';
import { lerp, type Painter, type Pt } from './paint';
import { bloodTones, disembowel, drip, hpWounds, neckNub, pool, pulpedHead, spatter, spurt, stain, woundRing } from './gore';
import { CLIP_FRAMES, DYING_LAND, dodgeClip, drawOrdered, landBounce, paintBurn, poseFor, rigFor, type DrawItem, guardClip } from './figure';
import { add, depth, humanDims, kOf, lerp3, mulv, onHead, onTorso, pr, restPose, type Clip, type HPose, type Limb, type Rig, type V3 } from './rig';
import { eyeOf, hpCuts, isMangled, isSevered, partOf, stanceOf, type FpActorPose } from './state';
import type { FpEnemyDef, FpGibPart, FrameCtx } from './types';

const S = PAL.stone;
const B = PAL.bone;
const BL = PAL.blood;
const F = PAL.flesh;
const V = PAL.violet;
const INK = S[0]!;
const KIND = 'fresh' as const;

const D = humanDims(85, 7.5);
const H = D.head;

// ---- materials ----------------------------------------------------------------------------------------------------------

/** Grave-wool: violet-black, lit folds go cold grey; never redder than blood (crimson budget). */
function wool(s: number): number {
  return s > 0.62 ? S[6]! : s > 0.15 ? S[5]! : s > -0.35 ? V[2]! : S[2]!;
}

/** The skirt's wool a step darker so the glowing hand and the candle carry the figure. */
function woolLow(s: number): number {
  return s > 0.7 ? S[4]! : s > 0.1 ? S[3]! : s > -0.4 ? V[1]! : S[1]!;
}

/** Pale living skin in the hood's shadow: flesh 1–4. */
function skin(s: number): number {
  return s > 0.6 ? F[3]! : s > 0.1 ? F[2]! : s > -0.4 ? F[1]! : F[0]!;
}

// ---- poses ----------------------------------------------------------------------------------------------------------------

/** aux[0] = violet charge in the right hand (0..1), aux[1] = grave light (0..1), aux[2] = candle (1 lit) */
function idle(frame: number, n: number): HPose {
  const ph = (frame / n) * Math.PI * 2;
  const breath = Math.sin(ph);
  const p = restPose(D, [0, 0, 1]);
  return {
    ...p,
    pelvis: [-1, 0.8 + (breath > 0.3 ? 0.5 : 0), 0],
    pitch: 0.06,
    hipRoll: -0.04,
    lean: Math.sin(ph) * 0.02 + 0.03,
    head: [Math.sin(ph + 0.6) * 0.04, 0.16, 0],
    jaw: frame % 4 < 2 ? 0.25 : 0,
    breath: breath > 0 ? 0.8 : 0.2,
    // the casting hand half raised, fingers working; the skull-candle held at the hip
    handR: [H * 0.4, H * 1.55, H * 1.1],
    poleR: [-0.8, 0.4, -0.4],
    gripR: frame % 8 < 4 ? 0.3 : 0.7,
    handL: [-H * 0.25, H * 1.75, H * 1.0],
    poleL: [0.8, 0.3, -0.5],
    gripL: 1,
    footR: [-D.stance * 0.9, -D.ankleH, H * 0.1],
    footL: [D.stance * 0.9, -D.ankleH, 0],
    aux: [0.15 + (frame % 8 < 4 ? 0.1 : 0), 0, 1],
  };
}

const BOLT: Clip = {
  frames: CLIP_FRAMES.attack,
  loop: false,
  impact: 5,
  release: 5,
  keys: [
    [0, {}],
    // gather: the right hand drawn back by the ear, the violet swelling in it; held
    [2, { pelvis: [-1, 1.5, -1.5], twist: 0.2, head: [0, 0.1, -0.08], jaw: 0.6, handR: [-H * 0.35, -H * 0.15, H * 0.5], poleR: [-1, 0.6, 0], gripR: 0.1, aux: [0.7, 0, 1] }, 'out'],
    [4, { pelvis: [-1, 1.8, -1.8], twist: 0.22, head: [0, 0.1, -0.08], jaw: 0.8, handR: [-H * 0.4, -H * 0.25, H * 0.45], poleR: [-1, 0.6, 0], gripR: 0, aux: [1, 0, 1] }, 'lin'],
    // release: the palm thrust at the camera
    [5, { pelvis: [1, 1.2, 3], twist: -0.2, pitch: 0.12, head: [0, 0.18, 0.06], jaw: 1, handR: [H * 0.9, H * 0.4, H * 2.6], poleR: [-1, 0.2, 0], gripR: 0, aux: [1.4, 0, 1] }, 'step'],
    [7, { pelvis: [1, 1.2, 3], twist: -0.22, pitch: 0.12, head: [0, 0.18, 0.06], jaw: 0.6, handR: [H * 0.95, H * 0.45, H * 2.5], poleR: [-1, 0.2, 0], gripR: 0.2, aux: [0.2, 0, 1] }, 'out'],
    [11, { pelvis: [0, 0.8, 0.3], aux: [0, 0, 1] }, 'io'],
    [13, {}, 'io'],
  ],
};

const RAISE: Clip = {
  frames: CLIP_FRAMES.cast,
  loop: false,
  release: 7,
  keys: [
    [0, {}],
    [3, { pelvis: [0, 4, -1], pitch: 0.3, head: [0, 0.6, 0], jaw: 0.4, handR: [H * 0.5, H * 2.2, H * 1.3], handL: [-H * 0.5, H * 2.2, H * 1.3], gripR: 0.2, gripL: 1, aux: [0, 0.4, 1] }, 'out'],
    [6, { pelvis: [0, 4.5, -1.5], pitch: 0.34, head: [0, 0.65, 0], jaw: 0.5, handR: [H * 0.6, H * 2.3, H * 1.4], handL: [-H * 0.6, H * 2.3, H * 1.4], gripR: 0, gripL: 1, aux: [0, 0.7, 1] }, 'lin'],
    [7, { pelvis: [0, -1, 0], pitch: -0.12, head: [0, -0.45, 0], jaw: 1.2, handR: [-H * 1.1, -H * 1.9, H * 0.5], poleR: [-0.6, 1, 0], handL: [H * 1.1, -H * 1.9, H * 0.5], poleL: [0.6, 1, 0], gripR: 0, gripL: 1, aux: [0, 1.4, 1] }, 'in'],
    [10, { pelvis: [0, -0.8, 0], pitch: -0.1, head: [0, -0.42, 0], jaw: 1, handR: [-H * 1.1, -H * 1.8, H * 0.5], poleR: [-0.6, 1, 0], handL: [H * 1.1, -H * 1.8, H * 0.5], poleL: [0.6, 1, 0], gripR: 0.1, gripL: 1, aux: [0, 0.8, 1] }, 'lin'],
    [13, { aux: [0, 0, 1] }, 'io'],
  ],
};

const BLOCK: Clip = guardClip({ pelvis: [0, 4, -2], pitch: 0.2, head: [0.1, 0.45, 0.2], jaw: 0.3, handL: [-H * 0.7, H * 0.6, H * 2.0], poleL: [1, 0.4, -0.2], handR: [H * 0.9, H * 0.1, H * 1.1], poleR: [-1, 0.6, 0], gripR: 1 });

const CLIPS: Partial<Record<FpActorPose, Clip>> = { attack: BOLT, cast: RAISE, block: BLOCK, dodge: dodgeClip(D, -1) };

// ---- parts -----------------------------------------------------------------------------------------------------------------

/** The robe's skirt in world space: from the hips over the knees to a hem on the floor round the feet. */
function skirt(p: Painter, f: FrameCtx, r: Rig, front: boolean): void {
  const st = stanceOf(f.body);
  const pts3: V3[] = [];
  const hw = D.hipW * 2.5;
  const hips = (k: number): V3 => add(r.pelvis, [k * hw, -H * 0.1, front ? H * 0.2 : -H * 0.4]);
  const hem = (l: Limb, k: number): V3 => {
    if (st === 'crawl') return add(r.pelvis, [k * hw * 1.2, D.hipY - r.pelvis[1] * 0 - 1, -H * 1.6]);
    const knee = l.b;
    const onFloor = knee[1] > -H * 0.6; // kneeling: the hem pools round the knee
    const base: V3 = onFloor ? [knee[0] + k * H * 0.9, -0.5, knee[2] + H * 0.3] : [l.c[0] + k * H * 0.75, -0.6, l.c[2] + H * 0.15];
    return base;
  };
  pts3.push(hips(-1));
  pts3.push(add(lerp3(hips(-1), hem(r.legR, -1), 0.5), [-H * 0.15, 0, 0]));
  pts3.push(hem(r.legR, -1));
  pts3.push(add(lerp3(hem(r.legR, -1), hem(r.legL, 1), 0.5), [0, 0.2, H * 0.3]));
  pts3.push(hem(r.legL, 1));
  pts3.push(add(lerp3(hips(1), hem(r.legL, 1), 0.5), [H * 0.15, 0, 0]));
  pts3.push(hips(1));
  const pts = pts3.map((v) => pr(r, v));
  const xs = pts.map((q) => q[0]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const top = Math.min(...pts.map((q) => q[1]));
  const bot = Math.max(...pts.map((q) => q[1]));
  const bloodySide = isSevered(f.body, 'legR') ? -1 : isSevered(f.body, 'legL') ? 1 : 0;
  // ragged hem: nibble the bottom edge
  p.poly(pts, (x, y) => {
    const [u, v] = p.U(x + 0.5, y + 0.5);
    const tx = (u - minX) / Math.max(1, maxX - minX);
    const tv = (v - top) / Math.max(1, bot - top);
    if (tv > 0.93 && hash3(Math.floor(u * 1.3), 0, 4) % 3 === 0) return 0;
    // folds fanning from the belt toward the hem
    const fan = (tx - 0.5) * (1 + tv * 1.6);
    let s = Math.sin(fan * 9.5 + 0.6) * 0.75 - (tx - 0.5) * 0.7;
    if (!front) s -= 0.8;
    if (tv < 0.06) s -= 0.5;
    const grime = fbm2(u * 0.3, v * 0.3, 71);
    if (tv > 0.86 && grime > 0.5 + (1 - tv) * 2) return s > 0 ? PAL.rust[1]! : S[1]!; // grave mud on the hem
    if (bloodySide && (tx - 0.5) * bloodySide > 0.05 && tv > 0.35 && grime > 0.35) return s > 0 ? BL[3]! : BL[2]!;
    return woolLow(s);
  });
}

/** Sandalled feet peeking from under the hem. */
function foot(p: Painter, r: Rig, l: Limb, side: -1 | 1): void {
  const a: V3 = [l.c[0], -D.ankleH * 0.5, l.c[2] + H * 0.1];
  const b: V3 = [l.c[0] + side * H * 0.1, -D.ankleH * 0.3, l.c[2] + H * 0.75];
  const [ax, ay] = pr(r, a);
  const [bx, by] = pr(r, b);
  const k = kOf(r, b);
  p.capsule(ax, ay, bx, by, H * 0.17 * k, H * 0.15 * k, (s) => skin(s - 0.2));
  p.line(ax - 1, ay + 0.6, bx - 1, by - 0.4, PAL.rust[2]!);
}

/** The robe's upper body on the torso card (rest coordinates): wool, the stole with glyphs, a rosary, a rope belt. */
function bodice(p: Painter, f: FrameCtx, breath: number): void {
  const top = -(D.shoulderY + H * 0.2);
  const bot = -(D.hipY - H * 0.2);
  const half = (v: number) => lerp(D.shoulderW * 1.15, D.hipW * 2.5, (v - top) / (bot - top));
  p.region(-D.shoulderW * 1.3, top - 1, D.shoulderW * 1.3, bot + 1, (u, v) => v > top + Math.abs(u) * 0.08 && v < bot && Math.abs(u) < half(v), (_x, _y, u, v) => {
    const nx = u / half(v);
    let s = -nx * 0.7 + 0.15 + Math.sin(u * 0.9 + v * 0.15) * 0.25;
    if (v < top + H * 0.35 && Math.abs(nx) > 0.5) s += 0.25; // shoulder tops
    if (Math.abs(nx) > 0.85) s -= 0.45;
    s += breath * 0.05;
    return wool(s);
  });
  // the stole: two bands down from the neck, faded bone thread glyphs
  for (const k of [-1, 1] as const) {
    const x0 = k * H * 0.32;
    p.region(x0 - H * 0.2, top, x0 + H * 0.2, bot, (u, v) => Math.abs(u - x0 - k * (v - top) * 0.03) < H * 0.15 && v > top + H * 0.05 && v < bot - 0.5, (x, y, u, v) => {
      const du = u - x0 - k * (v - top) * 0.03;
      // bone-thread borders and small glyphs (a cross, a ring, a bar) stitched down the band
      if (f.detail >= 1 && Math.abs(Math.abs(du) - H * 0.12) < 0.5 / p.s) return k < 0 ? B[2]! : B[1]!;
      const gv = Math.floor((v - top) / (H * 0.42));
      const gy = ((v - top) / (H * 0.42)) % 1;
      const kind = hash3(gv, k, 7) % 3;
      const glyph = f.detail >= 1 && gy > 0.2 && gy < 0.8 && (kind === 0 ? Math.abs(du) < 0.5 / p.s || Math.abs(gy - 0.5) < 0.06 : kind === 1 ? Math.abs(Math.hypot(du / (H * 0.07), (gy - 0.5) * 5) - 1) < 0.35 : Math.abs(gy - 0.35) < 0.05 || Math.abs(gy - 0.65) < 0.05) && Math.abs(du) < H * 0.08;
      if (glyph) return k < 0 ? B[3]! : B[2]!;
      return k < 0 ? V[2]! : V[1]!;
    });
  }
  // rosary of finger bones in a loop across the chest
  const n = f.detail >= 2 ? 13 : f.detail === 1 ? 9 : 6;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const x = lerp(-D.shoulderW * 0.75, D.shoulderW * 0.6, t);
    const y = top + H * 0.5 + Math.sin(t * Math.PI) * H * 0.9;
    p.capsule(x - 0.5, y, x + 0.5, y + 0.25, 0.55, 0.45, { ramp: 'bone', base: 4, shadow: 2, light: 1 });
  }
  // rope belt with a hanging bone fetish
  p.chain([[-D.hipW * 2.3, bot - 0.6], [0, bot - 0.2], [D.hipW * 2.3, bot - 0.8]], 0.7, 0.7, (s, _t, x, y) => ((x + y) % 3 === 0 ? PAL.rust[2]! : s > 0.2 ? PAL.rust[4]! : PAL.rust[3]!));
  p.chain([[H * 0.5, bot], [H * 0.55, bot + H * 0.8], [H * 0.45, bot + H * 1.3]], 0.3, 0.3, () => PAL.rust[2]!);
  p.sphere(H * 0.45, bot + H * 1.45, H * 0.14, H * 0.16, { ramp: 'bone', base: 4, shadow: 2, light: 1 });
}

/** A wide sleeve from the shoulder to the wrist, the hand at its end (projected joints). */
function sleeveArm(p: Painter, f: FrameCtx, r: Rig, l: Limb, side: -1 | 1, cond: 'ok' | 'mangled', hand: (w: Pt, dir: Pt, k: number) => void): void {
  const [sx, sy] = pr(r, l.a);
  const [ex, ey] = pr(r, l.b);
  let wrist = l.c;
  if (cond === 'mangled') wrist = add(lerp3(l.b, l.c, 0.5), [side * H * 0.2, H * 0.8, H * 0.1]);
  const [wx, wy] = pr(r, wrist);
  const ks = kOf(r, l.a);
  const kw = kOf(r, wrist);
  const sh = side > 0 ? -0.25 : 0;
  p.capsule(sx, sy, ex, ey, H * 0.33 * ks, H * 0.3 * kOf(r, l.b), (s) => wool(s + sh));
  // the bell of the sleeve widening at the wrist, dark inside
  p.capsule(ex, ey, wx, wy, H * 0.3 * kOf(r, l.b), H * 0.46 * kw, (s) => wool(s + sh + 0.1));
  p.ellipse(wx, wy, H * 0.3 * kw, H * 0.2 * kw, S[1]!);
  const [dx, dy] = pr(r, add(wrist, l.dir));
  if (cond === 'mangled') {
    // the forearm broken inside the sleeve: the hand hangs limp, blood soaking out and dripping off the fingers
    p.ellipse(wx, wy - 2, H * 0.4 * kw, H * 0.5 * kw, (x, y) => (hash3(x, y, 3) % 3 ? BL[3]! : BL[2]!));
    hand([wx, wy], [side * 0.15, 1], kw);
    drip(p, wx, wy + H * 0.9, 2.4, f.frame, KIND, 3 + side, 0.6, true, 0);
    return;
  }
  hand([wx, wy], [dx - wx, dy - wy], kw);
  void f;
}

/** Long pale fingers (curl 0..1), ink-bound on the casting hand. */
function paleHand(p: Painter, w: Pt, dir: Pt, curl: number, k: number, inked: boolean): void {
  const L = Math.hypot(dir[0], dir[1]) || 1;
  const ux = dir[0] / L;
  const uy = dir[1] / L;
  const nx = -uy;
  const ny = ux;
  const s = k * (H / 11.3);
  const at = (d: number, o: number): Pt => [w[0] + (ux * d + nx * o) * s, w[1] + (uy * d + ny * o) * s];
  const palm = at(1.6, 0);
  p.ellipse(palm[0], palm[1], 1.5 * s, 1.7 * s, (_x, _y, ex, ey) => skin(-ex * 0.7 - ey * 0.5 + 0.2));
  if (inked) p.line(palm[0] - 1 * s, palm[1], palm[0] + 1 * s, palm[1] + 0.4 * s, INK);
  for (const o of [-1.1, -0.35, 0.35, 1.1]) {
    const a = at(2.8, o);
    const b = at(4.6 - curl * 1.4, o * 1.15 - curl * 0.4);
    const c = at(5.6 - curl * 2.6, o * 1.15 - curl * 1.1);
    p.chain([a, b, c], 0.42 * s, 0.32 * s, (sh) => skin(sh));
    if (inked) p.dot(b[0], b[1], INK);
  }
  const t1 = at(1.6, -1.8);
  const t2 = at(3.0, -2.4);
  p.chain([at(1.0, -1.0), t1, t2], 0.45 * s, 0.35 * s, (sh) => skin(sh));
}

/** The violet charge in the casting hand: a near-white core, rings stepping down the violet ramp (emissive). */
function voidGlow(p: Painter, c: Pt, amount: number, k: number, frame: number): void {
  if (amount <= 0.05) return;
  const R0 = (1.2 + amount * 3.2) * k * (H / 11.3);
  p.glow(() => {
    p.ellipse(c[0], c[1], R0 * 1.5, R0 * 1.5, (x, y, nx, ny) => {
      const d = Math.hypot(nx, ny);
      if (d > 0.82) return (x + y + frame) % 2 === 0 ? V[3]! : 0;
      return d > 0.6 ? V[4]! : 0;
    });
    p.ellipse(c[0], c[1], R0, R0, (_x, _y, nx, ny) => {
      const d = Math.hypot(nx, ny);
      return d > 0.7 ? V[5]! : d > 0.35 ? V[6]! : B[7]!;
    });
    // motes spiralling in
    for (let i = 0; i < 5; i++) {
      const a = frame * 0.9 + i * 1.26;
      const rr = R0 * (1.9 - ((frame + i) % 3) * 0.3);
      p.dot(c[0] + Math.cos(a) * rr, c[1] + Math.sin(a) * rr, i % 2 ? V[6]! : V[5]!);
    }
  });
}

/** Grave light rising from the floor round the feet while he raises the dead (emissive teal / sick motes). */
function graveLight(p: Painter, amount: number, frame: number): void {
  if (amount <= 0.05) return;
  p.glow(() => {
    const w = 30 * Math.min(1, amount);
    p.ellipse(0, 0, w, 3.2 * Math.min(1, amount), (x, y, nx, ny) => (Math.hypot(nx, ny) > 0.75 ? ((x + y) % 2 ? PAL.teal[3]! : 0) : PAL.teal[4]!));
    for (let i = 0; i < 14; i++) {
      const x = ((hash3(i, 1, 3) % 100) / 100 - 0.5) * w * 2;
      const rise = ((frame * 3 + (hash3(i, 2, 3) % 40)) % 40) * amount;
      p.dot(x, -rise, i % 3 ? PAL.teal[6]! : PAL.sick[6]!);
      if (amount > 0.6) p.dot(x, -rise + 1, PAL.teal[4]!);
    }
  });
}

/** The skull-candle in the left hand: a small skull, a stub of tallow, an emissive flame. */
function skullCandle(p: Painter, f: FrameCtx, at: Pt, k: number, lit: boolean): void {
  const s = k * (H / 11.3);
  p.ellipse(at[0], at[1] - 1.2 * s, 1.9 * s, 1.7 * s, (_x, _y, nx, ny) => (nx * nx + ny * ny > 0.8 ? B[2]! : -nx - ny > 0.3 ? B[5]! : B[4]!));
  p.ellipse(at[0] - 0.7 * s, at[1] - 1.1 * s, 0.45 * s, 0.4 * s, INK);
  p.ellipse(at[0] + 0.7 * s, at[1] - 1.1 * s, 0.45 * s, 0.4 * s, INK);
  p.capsule(at[0], at[1] - 3 * s, at[0], at[1] - 4.6 * s, 0.6 * s, 0.6 * s, { ramp: 'bone', base: 5, shadow: 2, light: 1 });
  if (!lit) return;
  const fl = f.frame % 3;
  p.glow(() => {
    p.ellipse(at[0], at[1] - 5.8 * s, 0.7 * s, (1.4 + fl * 0.2) * s, (_x, _y, _nx, ny) => (ny < -0.3 ? PAL.gold[5]! : ny < 0.3 ? PAL.gold[6]! : PAL.gold[7]!));
  });
}

/** The face inside the hood (head card, rest coordinates): gaunt, sunken, lit from below by his own candle. */
function hoodedHead(p: Painter, f: FrameCtx, jaw: number, front: boolean): void {
  const cy = -(D.height - H * 0.5);
  if (!front) {
    p.poly([[-H * 0.78, cy + H * 0.7], [-H * 0.74, cy - H * 0.2], [-H * 0.5, cy - H * 0.65], [-H * 0.1, cy - H * 0.95], [H * 0.15, cy - H * 1.35], [H * 0.4, cy - H * 0.85], [H * 0.72, cy - H * 0.3], [H * 0.8, cy + H * 0.7]], (x, y) => {
      const [u, v] = p.U(x + 0.5, y + 0.5);
      const edge = Math.abs(u) > H * 0.55 || v < cy - H * 0.7;
      if (!edge) return u > 0 ? S[1]! : S[2]!;
      return wool(-u * 0.12 - (v - cy) * 0.06 + 0.1);
    });
    return;
  }
  // the hollow of the hood round the face: the deepest dark
  p.ellipse(0, cy + H * 0.08, H * 0.42, H * 0.58, (_x, _y, nx) => (nx > 0.2 ? S[0]! : S[1]!));
  // the face: an oval narrowing to a pointed chin, sunken, lit from below-left by his candle and the hood rim's
  // shadow over the brow
  const faceW = (v: number) => {
    const t = (v - (cy - H * 0.4)) / (H * 0.85);
    if (t < 0 || t > 1) return 0;
    return H * 0.3 * Math.sin(Math.min(1, t * 1.6 + 0.25) * Math.PI * 0.5) * (1 - Math.max(0, t - 0.55) * 1.3);
  };
  p.region(-H * 0.4, cy - H * 0.42, H * 0.4, cy + H * 0.5, (u, v) => Math.abs(u) < faceW(v), (_x, _y, u, v) => {
    const ty = (v - cy) / H;
    const nx = u / Math.max(0.5, faceW(v));
    let s2 = -nx * 0.75 + 0.15;
    if (ty < -0.15) s2 -= 1.1; // hood shadow over the brow
    else if (ty < 0.0) s2 -= 0.35;
    if (ty > -0.08 && ty < 0.05 && Math.abs(u) > H * 0.07 && Math.abs(u) < H * 0.24) s2 -= 0.9; // sockets
    if (ty > 0.06 && ty < 0.13 && Math.abs(nx) > 0.45) s2 += 0.45; // cheekbones
    if (ty > 0.15 && ty < 0.3 && Math.abs(nx) > 0.5) s2 -= 0.65; // hollow cheeks
    if (Math.abs(u) < H * 0.05 && ty > -0.05 && ty < 0.17) s2 += 0.35; // the bridge of the nose
    if (Math.abs(u) < H * 0.06 && ty > 0.17 && ty < 0.21) s2 -= 0.6; // under the nose
    if (ty > 0.34) s2 += 0.1; // the chin catches the candle
    return skin(s2);
  });
  // eyes: a violet glint deep in each socket (emissive), or what a blade left of them
  for (const id of ['eyeR', 'eyeL'] as const) {
    const k = id === 'eyeR' ? -1 : 1;
    const e: Pt = [k * H * 0.17, cy - H * 0.02];
    const st = eyeOf(f.body, id);
    if (st === 'lost') {
      const t = bloodTones(KIND);
      p.ellipse(e[0], e[1], H * 0.1, H * 0.08, (x, y) => (hash3(x, y, 2) % 3 ? t.dark : t.mid));
      stain(p, [[e[0], e[1] + H * 0.06], [e[0] - k * H * 0.02, e[1] + H * 0.3], [e[0] + k * H * 0.02, e[1] + H * 0.5]], H * 0.04, KIND, 4 + k);
      drip(p, e[0], e[1] + H * 0.5, 1.8, f.frame, KIND, 6 + k, 0.6, true, 0);
      continue;
    }
    if (st === 'injured') {
      p.line(e[0] - H * 0.09, e[1], e[0] + H * 0.09, e[1], V[2]!);
      stain(p, [[e[0], e[1] + H * 0.05], [e[0], e[1] + H * 0.25]], H * 0.035, KIND, 8 + k);
      continue;
    }
    if (f.pose !== 'dead') p.glow(() => p.dot(e[0], e[1], f.detail >= 2 ? V[6]! : V[5]!));
  }
  // mouth: a thin dark slit that opens as he whispers
  if (!f.body.jaw) {
    p.ellipse(0, cy + H * 0.3 + jaw * H * 0.04, H * 0.11, H * (0.02 + jaw * 0.07), INK);
  } else {
    // the jaw torn away: the tongue and the raw throat under the upper teeth
    const t = bloodTones(KIND);
    p.region(-H * 0.25, cy + H * 0.22, H * 0.25, cy + H * 0.6, (u, v) => Math.abs(u) < H * 0.22 - (v - cy - H * 0.22) * 0.3, (x, y, u, v) => (v < cy + H * 0.3 && Math.abs(u) < H * 0.12 ? INK : hash3(x, y, 3) % 3 ? t.mid : t.dark));
    p.capsule(0, cy + H * 0.3, H * 0.03, cy + H * 0.62, H * 0.07, H * 0.05, (s) => (s > 0.3 ? F[3]! : t.dark));
    drip(p, H * 0.03, cy + H * 0.64, 2.6, f.frame, KIND, 12, 0.6, true, 0);
  }
  if (isMangled(f.body, 'head')) {
    // a cleft through the hood and brow, the blood sheeting down the face
    p.region(-H * 0.4, cy - H * 0.9, H * 0.2, cy - H * 0.1, (u, v) => Math.abs(u + (v - cy) * 0.35 + H * 0.05) < H * 0.06, (x, y) => (hash3(x, y, 9) % 3 ? BL[3]! : BL[2]!));
    stain(p, [[-H * 0.1, cy - H * 0.15], [-H * 0.14, cy + H * 0.15], [-H * 0.1, cy + H * 0.45]], H * 0.06, KIND, 21);
    drip(p, -H * 0.1, cy + H * 0.5, 2, f.frame + 2, KIND, 22, 0.6, true, 0);
  }
  // the hood's front rim framing the face
  p.region(-H * 0.85, cy - H * 1.3, H * 0.85, cy + H * 0.75, (u, v) => {
    const outer = Math.abs(u) < H * 0.8 - Math.max(0, cy - H * 0.45 - v) * 0.6;
    const inner = ((u / (H * 0.4)) ** 2 + ((v - cy - H * 0.06) / (H * 0.56)) ** 2) < 1;
    return outer && !inner && v > cy - H * 1.25 + Math.abs(u - H * 0.15) * 0.45;
  }, (_x, _y, u, v) => wool(-u / H * 0.6 + Math.sin(u * 0.9 + v * 0.2) * 0.35 + (v < cy - H * 0.5 ? 0.3 : 0)));
}

// ---- figure ----------------------------------------------------------------------------------------------------------------

function paintAcolyte(p: Painter, f: FrameCtx): void {
  if (f.pose === 'dead' || (f.pose === 'dying' && f.frame >= DYING_LAND)) {
    p.with({ dy: -landBounce(f.frame) }, () => paintDead(p, f));
    return;
  }
  const pose = poseFor(D, f, idle, CLIPS);
  const r = rigFor(D, pose, f);
  const body = f.body;
  const items: DrawItem[] = [];
  const st = stanceOf(body);
  items.push({ z: -40, draw: () => skirt(p, f, r, false) });
  for (const side of [-1, 1] as const) {
    const id = side < 0 ? 'legR' : 'legL';
    const l = side < 0 ? r.legR : r.legL;
    if (isSevered(body, id) || st === 'crawl') continue;
    items.push({ z: depth(l.c) - 3, draw: () => foot(p, r, l, side) });
  }
  items.push({ z: -1, draw: () => {
    skirt(p, f, r, true);
    // a lost leg: blood soaking through and pooling round the hem on that side
    for (const side of [-1, 1] as const) {
      if (!isSevered(body, side < 0 ? 'legR' : 'legL')) continue;
      const l = side < 0 ? r.legR : r.legL;
      const [x, y] = pr(r, lerp3(l.a, l.b, 0.6));
      stain(p, [[x, y], [x + side * 1.2, y + 6], [x, y + 12]], H * 0.12, KIND, 31 + side);
      pool(p, x, 0.5, H * 1.1, 2.2, KIND, 4 + side);
      spurt(p, x, y + 3, side * 1, 0.3, f.frame, KIND, body.bleed ? 1 : 0.7, 7 + side);
    }
  } });
  items.push({ z: 0, draw: () => onTorso(p, r, () => {
    bodice(p, f, pose.breath);
    hpWounds(p, f.frame, hpCuts(body), KIND, [-D.shoulderW * 0.8, -(D.shoulderY - H * 0.3), D.shoulderW * 0.8, -(D.hipY - H * 0.5)], 'cloth', 13);
    if (isMangled(body, 'torso')) disembowel(p, 0, -(D.hipY + H * 0.5), H * 0.75, f.frame, KIND, 9);
  }) });
  // head
  const headZ = depth(r.neck) + 2;
  if (isSevered(body, 'head')) {
    items.push({ z: headZ, draw: () => {
      const n = r.neck;
      const [x, y] = pr(r, add(n, [0, H * 0.15, 0]));
      const k = kOf(r, n);
      p.ellipse(x, y + H * 0.2 * k, H * 0.55 * k, H * 0.25 * k, (_x, _y, nx) => wool(-nx * 0.6));
      p.capsule(x, y + H * 0.1 * k, x, y - H * 0.25 * k, H * 0.22 * k, H * 0.2 * k, (s) => skin(s));
      if (body.pulped) {
        pulpedHead(p, x, y - H * 0.2 * k, k * (H / 11.3) * 1.3, f.frame, KIND, false);
        return;
      }
      woundRing(p, x, y - H * 0.25 * k, H * 0.24 * k, H * 0.1 * k, KIND, 5);
      neckNub(p, x, y - H * 0.28 * k, H * 0.1 * k, f.frame, KIND);
      spurt(p, x + 0.5, y - H * 0.3 * k, 0.4, -1.5, f.frame, KIND, body.bleed ? 1.3 : 1, 9);
      stain(p, [[x - 1, y], [x - 1.5, y + H * 0.6], [x - 1, y + H * 1.4]], H * 0.07, KIND, 3);
    } });
  } else {
    items.push({ z: headZ, shadow: true, draw: () => onHead(p, r, () => {
      hoodedHead(p, f, 0, false);
      hoodedHead(p, f, pose.jaw, true);
    }) });
  }
  // arms
  const charge = pose.aux[0] ?? 0;
  for (const side of [-1, 1] as const) {
    const l = side < 0 ? r.armR : r.armL;
    const cond = partOf(body, side < 0 ? 'armR' : 'armL');
    if (cond === 'severed') {
      items.push({ z: depth(l.a) + 1, draw: () => {
        const [sx, sy] = pr(r, l.a);
        const end = add(l.a, [side * H * 0.15, H * 0.45, 0]);
        const [ex, ey] = pr(r, end);
        p.capsule(sx, sy, ex, ey, H * 0.33, H * 0.36, (s) => wool(s));
        woundRing(p, ex, ey + 1, H * 0.22, H * 0.15, KIND, 7);
        p.sphere(ex, ey + 1, H * 0.07, H * 0.06, { ramp: 'bone', base: 5, shadow: 2, light: 2, specular: true });
        spurt(p, ex, ey + 1.5, side * 1.4, 0.2, f.frame, KIND, body.bleed ? 1.25 : 0.9, 3 + side);
        stain(p, [[ex - side, ey + 2], [ex - side * 1.5, ey + 8], [ex - side, ey + 14]], H * 0.08, KIND, 11);
        drip(p, ex - side, ey + 14, 2.6, f.frame, KIND, 2, 0.6, true, 0);
      } });
      continue;
    }
    items.push({ z: depth(l.b, l.c) + 1, shadow: true, draw: () => sleeveArm(p, f, r, l, side, cond, (w, dir, k) => {
      if (side > 0 && cond === 'ok') {
        paleHand(p, w, dir, 1, k, false);
        const [hx, hy] = [w[0] + dir[0] / (Math.hypot(dir[0], dir[1]) || 1) * 2.4 * k, w[1] + dir[1] / (Math.hypot(dir[0], dir[1]) || 1) * 2.4 * k];
        skullCandle(p, f, [hx, hy], k, (pose.aux[2] ?? 1) > 0.5 && f.pose !== 'dying');
      } else paleHand(p, w, dir, side < 0 ? pose.gripR : 1, k, side < 0);
      if (side < 0 && cond === 'ok') {
        const L = Math.hypot(dir[0], dir[1]) || 1;
        voidGlow(p, [w[0] + (dir[0] / L) * 3.2 * k, w[1] + (dir[1] / L) * 3.2 * k], charge, k, f.frame);
      }
    }) });
  }
  if ((pose.aux[1] ?? 0) > 0.05) items.push({ z: -60, draw: () => graveLight(p, pose.aux[1] ?? 0, f.frame) });
  drawOrdered(p, items);
  paintBurn(p, f, ACOLYTE.box);
}

function paintDead(p: Painter, f: FrameCtx): void {
  const body = f.body;
  pool(p, -4, -1.6, 32, 3.6, KIND, 11);
  p.with({ pivot: [0, 0], sy: 0.7 }, () => {
    // the robe in a long heap, the hood toward us
    p.region(-34, -16, 34, 0, (u, v) => {
      const top = -9 - Math.sin((u + 34) / 68 * Math.PI) * 5 + Math.sin(u * 0.6) * 1.2;
      return v > top && v < -0.4 && Math.abs(u) < 33 - Math.abs(v) * 0.4;
    }, (_x, _y, u, v) => wool(Math.sin(u * 0.55 + v * 0.3) * 0.7 - (v > -3 ? 0.5 : 0)));
    if (!isSevered(body, 'head')) {
      p.ellipse(-24, -8, 6.5, 6, (_x, _y, nx, ny) => wool(-nx * 0.6 - ny * 0.4));
      p.ellipse(-23, -7, 3.6, 3.8, (_x, _y, nx) => skin(-nx * 0.8 - 0.3));
      p.ellipse(-24, -7.6, 0.8, 0.5, INK);
      p.ellipse(-21.6, -7.6, 0.8, 0.5, INK);
    }
    if (!isSevered(body, 'armR')) paleHand(p, [10, -6], [1, 0.3], 0.8, 1, true);
    if (!isSevered(body, 'armL')) skullCandle(p, { ...f, pose: 'dead' }, [26, -2], 1, false);
    if (isMangled(body, 'torso')) disembowel(p, 0, -8, 6, 0, KIND, 9);
  });
  stain(p, [[-18, -3], [-14, -1.4]], 0.7, KIND, 12);
  if (f.detail >= 1) spatter(p, -10, -6, 9, f.detail >= 2 ? 9 : 4, KIND, 5);
  paintBurn(p, f, ACOLYTE.box);
}

function paintGib(p: Painter, part: FpGibPart, f: FrameCtx): void {
  const df: FrameCtx = { ...f, pose: 'dead', body: {} };
  if (part === 'head') {
    p.with({ dy: D.height - H * 0.5 }, () => {
      hoodedHead(p, df, 0.3, false);
      hoodedHead(p, df, 0.3, true);
      woundRing(p, 0, -(D.height - H * 1.05), H * 0.25, H * 0.1, KIND, 3);
    });
    return;
  }
  if (part === 'leg') {
    p.capsule(0, -14, 0, 8, H * 0.28, H * 0.2, (s) => skin(s));
    p.capsule(0, 8, 3, 10, H * 0.15, H * 0.12, (s) => skin(s));
    woundRing(p, 0, -14, H * 0.28, H * 0.12, KIND, 4);
    return;
  }
  p.capsule(0, -10, 1, 4, H * 0.33, H * 0.42, (s) => wool(s));
  paleHand(p, [1, 4.5], [0.1, 1], 0.9, 1, true);
  woundRing(p, 0, -10, H * 0.3, H * 0.14, KIND, 5);
}

export const ACOLYTE: FpEnemyDef = {
  id: 'crypt_acolyte',
  height: 0.86,
  blood: 'fresh',
  box: [-58, -100, 58, 12],
  frames: (s) => CLIP_FRAMES[s],
  impact: (s) => (s === 'attack' ? BOLT.impact : undefined),
  release: (s) => (s === 'attack' ? BOLT.release : s === 'cast' ? RAISE.release : undefined),
  paint: paintAcolyte,
  gibBox: 16,
  gibs: ['head', 'arm', 'leg'],
  paintGib,
  contact: 18,
  rim: PAL.night[7]!,
};

export { mulv };
