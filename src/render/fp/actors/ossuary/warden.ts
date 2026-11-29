// bone_warden (boss, size 2), first-person front view on the 3D rig: the keeper of the first gallery, a colossus
// the dead built from the dead — 1.55 units of fused skeletons. A crown of skulls (head), a cage of fused ribcages
// round a lantern of marrow-light (torso: an emissive core that backlights the bars), a glaive of lashed femurs
// with a blade of a great scapula (right arm), a long grasping arm ending in a hand of many hands (left arm),
// pillar-legs of stacked long bones and skulls. Form 'unbound' (phase 2): the cage torn away, the marrow-light
// burns white, and the body comes apart into a storm of bones that still has hands.
// Clips: idle (the lantern pulsing), attack = glaive (wind-up held → smear → impact → recovery), cast = call the
// interred (the grasping hand slams the floor, hands claw up out of it), block = rib cage (arms locked over the
// lantern), dodge (a heavy lurch), hit, dying → collapses into a cairn of bones, the light going out.

import { hash3 } from '../../../pixel/prng';
import { PAL } from '../../../pixel/palette';
import { tone } from '../../../pixel/materials';
import { lerp, shifted, type Painter, type Pt } from './paint';
import { drip, hpWounds, pool, pulpedHead, splinteredBone, stain, woundRing } from './gore';
import { BONE, BONE_D, boneWear, sinewLine, skull, teethRow } from './bones';
import { CLIP_FRAMES, DYING_LAND, drawOrdered, landBounce, paintBurn, poseFor, rigFor, type DrawItem, guardClip } from './figure';
import { add, depth, humanDims, kOf, lerp3, mulv, norm, onHead, onTorso, pr, restPose, sub, torsoDir, torsoPt, type Clip, type HPose, type Limb, type Rig, type V3 } from './rig';
import { hpCuts, isMangled, isSevered, partOf, type FpActorPose } from './state';
import type { FpEnemyDef, FpGibPart, FrameCtx } from './types';
import { blade, smear } from './weapons';

const B = PAL.bone;
const G = PAL.gold;
const T = PAL.teal;
const INK = PAL.stone[0]!;
const KIND = 'undead' as const;

const D = humanDims(150, 6.4, {});
const W = { ...D, shoulderW: D.head * 1.55, hipW: D.head * 0.6, upperArm: D.upperArm * 1.08, foreArm: D.foreArm * 1.12, stance: D.head * 0.95 };
const H = W.head;

// ---- poses ---------------------------------------------------------------------------------------------------------------

/** aux[0] = lantern pulse (0..1), aux[1] = hands rising from the floor (0..1) */
function idle(frame: number, n: number): HPose {
  const ph = (frame / n) * Math.PI * 2;
  const breath = Math.sin(ph);
  const p = restPose(W, [0, 0]);
  return {
    ...p,
    pelvis: [0, 3 + (breath > 0.3 ? 1 : 0), 0],
    pitch: 0.1,
    lean: Math.sin(ph) * 0.015,
    head: [Math.sin(ph + 0.5) * 0.03, 0.12, 0],
    breath: breath > 0 ? 0.9 : 0.1,
    // the glaive held upright at its side, the grasping hand hanging open by the knee
    handR: [H * 0.15, H * 1.55, H * 0.85],
    poleR: [-0.9, 0.2, -0.4],
    toolR: [-0.12, -1, 0.15],
    gripR: 1,
    handL: [H * 0.45, H * 2.05, H * 0.6],
    poleL: [0.9, 0.2, -0.4],
    gripL: 0.3 + (frame % 16 < 8 ? 0 : 0.3),
    footR: [-W.stance * 1.1, -W.ankleH, H * 0.1],
    footL: [W.stance * 1.1, -W.ankleH, 0],
    aux: [0.5 + Math.sin(ph * 2) * 0.5, 0],
  };
}

const GLAIVE: Clip = {
  frames: CLIP_FRAMES.attack,
  loop: false,
  impact: 6,
  keys: [
    [0, {}],
    [2, { pelvis: [-2, 5, -3], twist: 0.35, lean: -0.08, handR: [-H * 0.2, -H * 1.1, -H * 0.5], poleR: [-1, 0.2, 0], toolR: [0.35, -0.6, -0.7], aux: [1, 0] }, 'out'],
    [4, { pelvis: [-2, 5.5, -3.5], twist: 0.38, lean: -0.09, handR: [-H * 0.25, -H * 1.2, -H * 0.6], poleR: [-1, 0.2, 0], toolR: [0.35, -0.55, -0.75], aux: [1, 0] }, 'lin'],
    [5, { pelvis: [2, 4, 5], twist: -0.05, pitch: 0.2, handR: [H * 0.7, H * 0.4, H * 1.5], poleR: [-1, -0.2, 0], toolR: [0.55, -0.1, 0.85], aux: [1, 0] }, 'in'],
    [6, { pelvis: [4, 6, 9], twist: -0.34, lean: 0.06, pitch: 0.26, handR: [H * 1.3, H * 1.5, H * 1.4], poleR: [-1, -0.3, 0.2], toolR: [0.8, 0.5, 0.3], aux: [1, 0] }, 'out'],
    [7, { pelvis: [4, 6.2, 9], twist: -0.36, lean: 0.06, pitch: 0.27, handR: [H * 1.35, H * 1.6, H * 1.35], poleR: [-1, -0.3, 0.2], toolR: [0.8, 0.52, 0.28], aux: [0.8, 0] }, 'lin'],
    [8, { pelvis: [3, 5.5, 7], twist: -0.42, lean: 0.07, pitch: 0.2, handR: [H * 1.5, H * 1.9, H * 1.0], poleR: [-1, -0.3, 0.2], toolR: [0.75, 0.65, 0.1] }, 'out'],
    [11, { pelvis: [-1, 3.2, -0.5], twist: 0.05 }, 'io'],
    [13, {}, 'io'],
  ],
};

/** cast = call the interred: the grasping hand slams the floor; skeletal hands claw up round the feet. */
const CALL: Clip = {
  frames: CLIP_FRAMES.cast,
  loop: false,
  release: 6,
  impact: 6,
  keys: [
    [0, {}],
    [3, { pelvis: [1, 4, -2], twist: -0.25, lean: 0.06, pitch: -0.05, head: [0, -0.2, 0], handL: [-H * 0.3, -H * 1.3, H * 0.2], poleL: [1, 0.3, 0], gripL: 0, aux: [1, 0] }, 'out'],
    [5, { pelvis: [1, 4.4, -2.4], twist: -0.27, lean: 0.07, pitch: -0.06, head: [0, -0.22, 0], handL: [-H * 0.35, -H * 1.4, H * 0.15], poleL: [1, 0.3, 0], gripL: 0, aux: [1, 0.1] }, 'lin'],
    [6, { pelvis: [2, 14, 6], twist: 0.15, lean: 0.1, pitch: 0.55, head: [0, 0.3, 0], handL: [H * 0.1, H * 2.7, H * 1.9], poleL: [1, 0, -0.5], gripL: 0, aux: [1, 0.6] }, 'in'],
    [9, { pelvis: [2, 14, 6], twist: 0.15, lean: 0.1, pitch: 0.55, head: [0, 0.3, 0], handL: [H * 0.1, H * 2.7, H * 1.9], poleL: [1, 0, -0.5], gripL: 0.2, aux: [0.8, 1] }, 'lin'],
    [13, { aux: [0.5, 0.4] }, 'io'],
  ],
};

const CAGE: Clip = guardClip({ pelvis: [0, 6, -2], pitch: 0.2, head: [0, 0.3, 0], handR: [H * 1.1, H * 0.9, H * 1.1], poleR: [-1, 0.5, 0], toolR: [0.2, -1, 0.1], handL: [-H * 1.1, H * 0.7, H * 1.2], poleL: [1, 0.5, 0], gripL: 1, aux: [0.3, 0] });

const DODGE: Clip = {
  frames: CLIP_FRAMES.dodge,
  loop: false,
  keys: [
    [0, { pelvis: [0, 6, 0] }],
    [2, { pelvis: [-H * 0.7, 5, -3], lean: -0.15, twist: 0.2, footR: [-W.stance * 1.6, -W.ankleH, -H * 0.2] }, 'out'],
    [5, { pelvis: [-H * 0.72, 5, -3], lean: -0.16, twist: 0.2, footR: [-W.stance * 1.6, -W.ankleH, -H * 0.2] }, 'lin'],
    [7, {}, 'io'],
  ],
};

const CLIPS: Partial<Record<FpActorPose, Clip>> = { attack: GLAIVE, cast: CALL, block: CAGE, dodge: DODGE };

// ---- bone masses ---------------------------------------------------------------------------------------------------------------

/** A small skull (design units, centred at x, y, radius r), facing us, eyes dark or ghost-lit. */
function smallSkull(p: Painter, x: number, y: number, r: number, lit = false, tilt = 0): void {
  p.with({ pivot: [x, y], angle: tilt }, () => {
    p.ellipse(x, y, r, r * 0.95, (px, py, nx, ny) => tone(BONE, -nx * 0.7 - ny * 0.7 + 0.1, px, py));
    p.ellipse(x, y + r * 0.85, r * 0.62, r * 0.35, (px, py, nx) => tone(BONE_D, -nx * 0.6, px, py));
    for (const k of [-1, 1]) {
      p.ellipse(x + k * r * 0.38, y + r * 0.1, r * 0.26, r * 0.24, INK);
      if (lit && p.detail >= 1) p.glow(() => p.dot(x + k * r * 0.38, y + r * 0.12, T[6]!));
    }
    p.ellipse(x, y + r * 0.45, r * 0.12, r * 0.16, INK);
    if (p.detail >= 2) for (let i = -2; i <= 2; i++) p.dot(x + i * r * 0.18, y + r * 0.78, i % 2 ? B[6]! : B[4]!);
  });
}

/** A pillar-leg: a bundle of lashed femurs, skulls wedged in the bundle, a foot of skulls and long bones. */
function pillarLeg(p: Painter, f: FrameCtx, r: Rig, l: Limb, side: -1 | 1, cond: 'ok' | 'mangled' | 'severed'): void {
  const K = (H / 24) * 1.45;
  const m = shifted(BONE, side > 0 ? -1 : 0);
  if (cond === 'severed') {
    const end = lerp3(l.a, l.b, 0.5);
    for (const o of [-1, 0, 1]) {
      const a = add(l.a, [o * 3 * K, 0, 0]);
      const b = add(end, [o * 3.4 * K, (o % 2) * 2 * K, 0]);
      const [ax, ay] = pr(r, a);
      const [bx, by] = pr(r, b);
      p.capsule(ax, ay, bx, by, 2.6 * K, 2.2 * K, m);
      splinteredBone(p, bx, by, (bx - ax) * 0.2, (by - ay) * 0.2, 1.8 * K, KIND, 3 + o);
    }
    const [ex, ey] = pr(r, end);
    drip(p, ex, ey + 4 * K, 3, f.frame, KIND, 5 + side, 0.6, true, 0);
    return;
  }
  // thigh bundle and shin bundle: three bones each, slightly splayed
  for (const [a0, b0, rr] of [[l.a, l.b, 3.0], [add(l.b, [0, 2 * K, 0]), l.c, 2.6]] as const) {
    for (const o of [-1, 1, 0]) {
      const a = add(a0, [o * 3.4 * K, 0, -Math.abs(o) * 1.5]);
      const b = add(b0, [o * 3.0 * K, 0, -Math.abs(o) * 1.5]);
      const [ax, ay] = pr(r, a);
      const [bx, by] = pr(r, b);
      const ka = kOf(r, a);
      p.capsule(ax, ay, bx, by, rr * K * ka, rr * 0.85 * K * ka, o === 0 ? m : shifted(m, -1));
      p.sphere(ax, ay, rr * 1.35 * K * ka, rr * 1.15 * K * ka, m);
      p.sphere(bx, by, rr * 1.3 * K * ka, rr * 1.1 * K * ka, m);
    }
  }
  // sinew lashing round the bundles
  const [kx, ky] = pr(r, l.b);
  if (p.detail >= 1) {
    for (const t of [0.3, 0.7]) {
      const [x, y] = pr(r, lerp3(l.a, l.b, t));
      p.chain([[x - 6 * K, y - 1], [x, y + 1.2], [x + 6 * K, y - 0.6]], 0.8 * K, 0.8 * K, (s) => (s > 0.2 ? PAL.flesh[2]! : PAL.blood[1]!));
    }
  }
  smallSkull(p, kx, ky, 5.2 * K * kOf(r, l.b), false, side * 0.2);
  // the foot: a slab of skulls and long bones splayed toward us
  for (const [o, z] of [[-1, 0], [0, 1], [1, 0]] as const) {
    const a: V3 = add(l.c, [o * 3 * K, W.ankleH * 0.5, 0]);
    const b: V3 = add(l.c, [o * 4.5 * K + side * 1.5 * K, W.ankleH * 0.9, (9 + z * 3) * K]);
    const [ax, ay] = pr(r, a);
    const [bx, by] = pr(r, b);
    p.capsule(ax, ay, bx, by, 2.2 * K, 1.6 * K, m);
    p.sphere(bx, by, 2.4 * K * kOf(r, b), 1.8 * K, m);
  }
  if (cond === 'mangled') {
    const [cx, cy] = pr(r, lerp3(l.b, l.c, 0.5));
    p.polyline([[cx - 6 * K, cy - 2], [cx - 1, cy + 2], [cx + 2, cy - 1], [cx + 6 * K, cy + 2]], INK);
    stain(p, [[cx, cy + 2], [cx - 1, cy + 9 * K], [cx, cy + 16 * K]], 1.0 * K, KIND, 4 + side);
  }
}

/** The marrow lantern: a cage of fused ribcages round an emissive core that backlights the bars. */
function lantern(p: Painter, f: FrameCtx, pulse: number, cracked: boolean, unbound: boolean): void {
  const cy = -(W.shoulderY + W.hipY) / 2 - H * 0.15;
  const rx = W.shoulderW * 0.95;
  const ry = (W.shoulderY - W.hipY) * 0.55;
  const coreR = H * (unbound ? 0.7 : 0.48) * (0.92 + pulse * 0.12);
  // the hollow
  p.ellipse(0, cy, rx * 0.92, ry * 0.95, (_x, _y, nx, ny) => (Math.hypot(nx, ny) > 0.82 ? PAL.stone[1]! : PAL.violet[1]!));
  // the marrow-light: a near-white core with stepped rings (STYLE RULES v2 §17), emissive
  p.glow(() => {
    p.ellipse(0, cy, coreR * 1.5, coreR * 1.42, (x, y, nx, ny) => {
      const d = Math.hypot(nx, ny);
      if (d > 0.86) return (x + y) % 2 === 0 ? G[2]! : 0;
      return d > 0.7 ? G[3]! : 0;
    });
    p.ellipse(0, cy, coreR, coreR * 0.95, (_x, _y, nx, ny) => {
      const d = Math.hypot(nx, ny);
      if (unbound) return d > 0.7 ? G[6]! : d > 0.35 ? G[7]! : B[7]!;
      return d > 0.72 ? G[5]! : d > 0.38 ? G[6]! : G[7]!;
    });
    // marrow motes drifting up
    for (let i = 0; i < 6; i++) {
      const a = (hash3(i, 3, 1) % 100) / 100 - 0.5;
      const rise = ((f.frame * 2 + i * 7) % 20) / 20;
      p.dot(a * coreR * 2.2, cy - rise * coreR * 2.2, i % 2 ? G[6]! : B[6]!);
    }
  });
  if (unbound) {
    // the cage torn away: broken rib stubs round the rim, the light pouring through
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.3;
      const x0 = Math.cos(a) * rx * 0.95;
      const y0 = cy + Math.sin(a) * ry;
      p.capsule(x0, y0, x0 * 0.82, cy + Math.sin(a) * ry * 0.8, 1.3, 0.8, BONE);
      p.dot(x0 * 0.8, cy + Math.sin(a) * ry * 0.78, B[7]!);
    }
    return;
  }
  // the bars: curved ribs of several ribcages, fused, dark against the light on their inner edge
  const n = [7, 8, 10, 11][f.detail]!;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const y = cy - ry * 0.85 + t * ry * 1.7;
    const w = rx * Math.sqrt(Math.max(0.05, 1 - ((y - cy) / ry) ** 2));
    for (const k of [-1, 1] as const) {
      if (cracked && k > 0 && i > 1 && i < n - 2 && i % 2 === 0) {
        // a smashed bar: the end hangs broken, light leaking through the gap
        p.chain([[k * 2.5, y], [k * w * 0.5, y - 1.5], [k * w * 0.62, y + 1.5]], 1.4, 1.2, shifted(BONE, -1));
        p.dot(k * w * 0.62, y + 1.5, B[7]!);
        continue;
      }
      p.chain([[k * 2.5, y + 0.5], [k * w * 0.55, y - 1.8], [k * w * 0.95, y + 0.5], [k * w * 0.9, y + 3]], 1.5, 1.2, shifted(BONE, k > 0 ? -1 : 0));
      if (f.detail >= 1) p.line(k * w * 0.3, y + 0.8, k * w * 0.75, y - 0.4, G[3]!); // light bleeding round the bar
    }
  }
  // the spine column down the middle, in silhouette against the core
  for (let i = 0; i < 7; i++) p.sphere(0, cy - ry * 0.85 + i * ry * 0.28, 2.6, 1.5, BONE_D);
  // the furnace bounces warm light onto the bars nearest it, strongest on their inner, lower faces
  const reach = coreR * 2.6;
  p.tint(-rx, cy - ry, rx, cy + ry, (u, v) => Math.hypot(u, (v - cy) * 1.1) < reach, (c, x, y) => {
    const ref = PAL.bone.indexOf(c);
    if (ref < 0) return c;
    const [u, v] = p.U(x + 0.5, y + 0.5);
    const d = Math.hypot(u, (v - cy) * 1.1) / reach;
    const toward = d < 0.55 || (hash3(x, y, 3) % 3 === 0 && d < 0.8);
    if (!toward) return c;
    return ref >= 5 ? G[4]! : ref >= 3 ? G[3]! : PAL.rust[3]!;
  });
  // skulls fused over the shoulders and the hip girdle
  const sk: [number, number, number][] = [[-rx * 0.8, cy - ry * 0.78, 4.6], [rx * 0.8, cy - ry * 0.78, 4.6], [-rx * 0.48, cy - ry * 0.98, 4.0], [rx * 0.48, cy - ry * 0.96, 4.0], [-rx * 0.45, cy + ry * 0.92, 4.2], [0, cy + ry * 1.0, 4.6], [rx * 0.45, cy + ry * 0.92, 4.2]];
  // the skulls are wedged into the cage: bone packed round them
  for (const [x, y, r0] of sk) p.ellipse(x, y + r0 * 0.3, r0 * 1.35, r0 * 1.1, (px, py, nx, ny) => tone(BONE_D, -nx * 0.6 - ny * 0.6 - 0.2, px, py));
  sk.forEach(([x, y, r0], i) => smallSkull(p, x, y, r0, i < 2, (i % 3 - 1) * 0.2));
  if (cracked) {
    stain(p, [[rx * 0.4, cy], [rx * 0.45, cy + ry * 0.6], [rx * 0.4, cy + ry * 1.2]], 1.2, KIND, 21);
    drip(p, rx * 0.4, cy + ry * 1.2, 3, f.frame, KIND, 22, 0.6, true, 0);
  }
}

/** The crown of skulls: a great skull ringed by a crown of smaller skulls, ghost-teal eyes. */
function crown(p: Painter, f: FrameCtx, jaw: number): void {
  const cy = -(W.height - H * 0.55);
  const sc = H / 17.7;
  p.withMatrix([sc, 0, 0, sc, 0, cy + 74.2 * sc], () => skull(p, f, { jaw, eye: f.pose === 'dying' ? 0 : 2, body: f.body, jawState: f.body.jaw ? 'torn' : 'ok' }));
  const n = 7;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const x = lerp(-H * 0.62, H * 0.62, t);
    const y = cy - H * 0.36 - Math.sin(t * Math.PI) * H * 0.22;
    smallSkull(p, x, y, H * (i === 3 ? 0.2 : 0.15), i === 3, (t - 0.5) * 0.7);
  }
}

/** The glaive: a shaft of lashed femurs and a great curved blade of scapula bone edged with rusted iron. */
function glaive(p: Painter, f: FrameCtx, r: Rig, hand: V3, dir: V3): { tip: Pt; base: Pt } {
  const butt = add(hand, mulv(dir, -H * 1.1));
  const head = add(hand, mulv(dir, H * 2.6));
  const tip3 = add(hand, mulv(dir, H * 4.2));
  const [bx, by] = pr(r, butt);
  const [hx, hy] = pr(r, head);
  const k = kOf(r, head);
  p.capsule(bx, by, hx, hy, 1.5 * k, 1.4 * k, BONE_D);
  for (const t of [0.25, 0.5, 0.75]) {
    const [x, y] = pr(r, lerp3(butt, head, t));
    p.sphere(x, y, 2.0 * k, 1.6 * k, BONE);
  }
  const tip = pr(r, tip3);
  blade(p, [hx, hy], tip, { hw: 4.2, point: 0.55, notches: f.detail >= 1 ? [0.2, 0.42] : [], seed: 37, rust: 0.8, blood: 0.6, leaf: 0.35 }, k);
  return { tip, base: [hx, hy] };
}

/** A hand of many hands: a palm of fused carpals sprouting long bone fingers (curl 0..1). */
function manyHand(p: Painter, w: Pt, dir: Pt, curl: number, k: number): void {
  const L = Math.hypot(dir[0], dir[1]) || 1;
  const ux = dir[0] / L;
  const uy = dir[1] / L;
  const nx = -uy;
  const ny = ux;
  const s = k * (H / 24) * 2.2;
  const at = (d: number, o: number): Pt => [w[0] + (ux * d + nx * o) * s, w[1] + (uy * d + ny * o) * s];
  const palm = at(2.5, 0);
  p.ellipse(palm[0], palm[1], 3.2 * s, 2.8 * s, (x, y, ex, ey) => tone(BONE, -ex * 0.7 - ey * 0.6, x, y));
  for (let i = 0; i < 7; i++) {
    const o = (i - 3) * 0.95;
    const a = at(4.2, o * 0.9);
    const b = at(7.2 - curl * 1.5, o * 1.2 - curl * 0.5);
    const c = at(9.4 - curl * 3.5, o * 1.25 - curl * 1.5);
    p.chain([a, b, c], 0.55 * s, 0.32 * s, i % 2 ? BONE : BONE_D);
    if (p.detail >= 2) p.dot(b[0], b[1], B[6]!);
  }
}

function boneArmBig(p: Painter, r: Rig, l: Limb, side: -1 | 1): void {
  const K = (H / 24) * 1.4;
  const m = shifted(BONE, side > 0 ? -1 : 0);
  const [sx, sy] = pr(r, l.a);
  const [ex, ey] = pr(r, l.b);
  const [wx, wy] = pr(r, l.c);
  const ks = kOf(r, l.a);
  p.sphere(sx, sy, 4.6 * K * ks, 4.2 * K * ks, m);
  for (const o of [-1, 1]) p.capsule(sx + o * 1.2 * K, sy, ex + o * 1.6 * K, ey, 2.4 * K * ks, 2.0 * K * kOf(r, l.b), o > 0 ? shifted(m, -1) : m);
  for (const o of [-1, 1]) p.capsule(ex + o * 1.4 * K, ey, wx + o * 1.2 * K, wy, 1.9 * K * kOf(r, l.b), 1.6 * K * kOf(r, l.c), o > 0 ? shifted(m, -1) : m);
  // smaller bones of other dead fused along the limb, lashed on with dried sinew
  if (p.detail >= 1) {
    for (const [a, b, t0, t1] of [[sx, sy, 0.15, 0.8], [ex, ey, 0.15, 0.85]] as const) {
      const [cx2, cy2] = a === sx ? [ex, ey] : [wx, wy];
      const dx = cx2 - a;
      const dy = cy2 - b;
      const L = Math.hypot(dx, dy) || 1;
      const nx = -dy / L;
      const ny = dx / L;
      const o = side * 2.6 * K;
      p.capsule(a + dx * t0 + nx * o, b + dy * t0 + ny * o, a + dx * t1 + nx * o, b + dy * t1 + ny * o, 0.9 * K, 0.8 * K, shifted(m, -1));
      for (const t of [0.3, 0.62]) {
        const px = a + dx * t;
        const py = b + dy * t;
        p.capsule(px - nx * 2.6 * K, py - ny * 2.6 * K, px + nx * 3.4 * K, py + ny * 3.4 * K, 0.7 * K, 0.7 * K, (sh) => (sh > 0.2 ? PAL.flesh[2]! : PAL.blood[1]!));
      }
    }
  }
  // a skull wedged in the elbow
  smallSkull(p, ex, ey, 3.6 * K * kOf(r, l.b), false, side * 0.3);
  if (p.detail >= 1) sinewLine(p, [[ex - 3 * K, ey - 2], [ex, ey + 2], [ex + 2 * K, ey + 5]]);
}

/** Skeletal hands clawing up out of the floor round the feet (call the interred). */
function risingHands(p: Painter, f: FrameCtx, amount: number): void {
  if (amount <= 0.05) return;
  const xs = [-62, -40, 36, 58, -18, 20];
  xs.forEach((x, i) => {
    const h = Math.min(1, amount * 1.3 - i * 0.08) * 22;
    if (h <= 1) return;
    p.capsule(x, 0, x + (i % 2 ? 1.5 : -1.5), -h, 1.4, 1.1, BONE_D);
    for (const o of [-1.6, -0.5, 0.6, 1.6]) p.capsule(x + (i % 2 ? 1.5 : -1.5), -h, x + o * 1.6 + (f.frame % 2), -h - 5, 0.55, 0.35, BONE);
    pool(p, x, -0.4, 6, 1.2, KIND, 30 + i);
  });
}

/** The unbound storm: bones and severed hands orbiting the core (they cast no light; the core lights them). */
function storm(p: Painter, f: FrameCtx): void {
  const cy = -(W.shoulderY + W.hipY) / 2;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + f.frame * 0.24 * (i % 2 ? 1 : -0.7);
    const rr = 60 + (hash3(i, 2, 3) % 30);
    const x = Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr * 0.6;
    const ang = a + Math.PI / 2;
    const len = 6 + (i % 3) * 3;
    p.capsule(x - Math.cos(ang) * len, y - Math.sin(ang) * len, x + Math.cos(ang) * len, y + Math.sin(ang) * len, 1.3, 1.0, i % 3 ? BONE : BONE_D);
    if (i % 4 === 0) manyHand(p, [x, y], [Math.cos(a), Math.sin(a)], 0.6, 0.5);
  }
}

// ---- figure ----------------------------------------------------------------------------------------------------------------

function paintWarden(p: Painter, f: FrameCtx): void {
  if (f.pose === 'dead' || (f.pose === 'dying' && f.frame >= DYING_LAND)) {
    p.with({ dy: -landBounce(f.frame) }, () => paintDead(p, f));
    return;
  }
  const unbound = f.form === 'unbound';
  const pose = poseFor(W, f, idle, CLIPS);
  if (unbound) pose.pelvis = add(pose.pelvis, [0, -4 + Math.sin(f.frame * 0.8) * 2, 0]);
  const r = rigFor(W, pose, f);
  const body = f.body;
  const pulse = f.pose === 'dying' ? Math.max(0, 1 - f.frame / 6) * (pose.aux[0] ?? 0) : pose.aux[0] ?? 0.5;
  const items: DrawItem[] = [];
  p.wear = boneWear;
  if (unbound) items.push({ z: -80, draw: () => storm(p, f) });
  if ((pose.aux[1] ?? 0) > 0.05) items.push({ z: 50, draw: () => risingHands(p, f, pose.aux[1] ?? 0) });
  for (const side of [-1, 1] as const) {
    const id = side < 0 ? 'legR' : 'legL';
    const l = side < 0 ? r.legR : r.legL;
    // unbound: the joints drift apart
    items.push({ z: depth(l.a, l.b) - 6, draw: () => p.with({ dy: unbound ? -3 : 0, dx: unbound ? side * 3 : 0 }, () => pillarLeg(p, f, r, l, side, partOf(body, id))) });
  }
  items.push({ z: 0, draw: () => onTorso(p, r, () => {
    lantern(p, f, pulse, isMangled(body, 'torso'), unbound);
    hpWounds(p, f.frame, hpCuts(body), KIND, [-W.shoulderW * 0.8, -(W.shoulderY - H * 0.2), W.shoulderW * 0.8, -(W.hipY - H * 0.2)], 'bone', 19);
  }) });
  if (isSevered(body, 'head')) {
    items.push({ z: depth(r.neck) + 2, draw: () => {
      const top = torsoPt(r, [0, -W.neckY - H * 0.15, 0]);
      const [x, y] = pr(r, top);
      const k = kOf(r, top);
      for (let i = 0; i < 3; i++) p.sphere(x, y + i * 3 * k, 4 * k, 2 * k, BONE_D);
      if (body.pulped) {
        pulpedHead(p, x, y - 2, k * 2.6, f.frame, KIND, true);
        return;
      }
      woundRing(p, x, y - 1, 4.5 * k, 2 * k, KIND, 3);
      splinteredBone(p, x, y - 2, 0.5, -6 * k, 1.8 * k, KIND, 3);
      stain(p, [[x - 2, y + 2], [x - 3, y + 10 * k], [x - 2, y + 20 * k]], 1.2 * k, KIND, 4);
    } });
  } else {
    items.push({ z: depth(r.neck) + 3, shadow: true, draw: () => p.with({ dy: unbound ? -5 : 0 }, () => {
      // thick gnarled cervical vertebrae from the cage up into the skull
      const base3 = torsoPt(r, [0, -W.shoulderY + H * 0.1, 0]);
      for (let i = 0; i < 4; i++) {
        const c = lerp3(base3, r.neck, (i + 0.3) / 4);
        const [x, y] = pr(r, c);
        const k = kOf(r, c);
        p.sphere(x, y, H * 0.2 * k, H * 0.1 * k, i % 2 ? BONE : BONE_D);
        p.capsule(x - H * 0.24 * k, y, x - H * 0.34 * k, y + H * 0.05 * k, H * 0.05 * k, H * 0.03 * k, BONE_D);
        p.capsule(x + H * 0.24 * k, y, x + H * 0.34 * k, y + H * 0.05 * k, H * 0.05 * k, H * 0.03 * k, BONE_D);
      }
      onHead(p, r, () => crown(p, f, pose.jaw));
    }) });
  }
  for (const side of [-1, 1] as const) {
    const l = side < 0 ? r.armR : r.armL;
    const cond = partOf(body, side < 0 ? 'armR' : 'armL');
    const off: V3 = unbound ? [side * 5, -2, 0] : [0, 0, 0];
    if (cond === 'severed') {
      items.push({ z: depth(l.a) + 1, draw: () => {
        const [sx, sy] = pr(r, l.a);
        const K = H / 24;
        p.sphere(sx, sy, 4.6 * K, 4.2 * K, BONE_D);
        for (const o of [-1, 0, 1]) splinteredBone(p, sx + o * 2 * K, sy + 3 * K, side * 2 + o, 6, 1.6 * K, KIND, 4 + o);
        woundRing(p, sx, sy + 3 * K, 4 * K, 2.4 * K, KIND, 7);
        drip(p, sx, sy + 6 * K, 3, f.frame, KIND, 9, 0.6, true, 0);
      } });
      continue;
    }
    const lr: Limb = cond === 'mangled' ? { ...l, c: add(lerp3(l.b, l.c, 0.4), [side * 4, 22, 2]) } : l;
    if (!unbound) {
      // rusted chains and tendons binding the shoulder to the cage
      items.push({ z: depth(l.a) + 0.5, draw: () => {
        const [sx, sy] = pr(r, l.a);
        const [cx, cy] = pr(r, torsoPt(r, [side * W.shoulderW * 0.55, -W.shoulderY + H * 0.6, H * 0.2]));
        const n = 6;
        for (let i = 0; i < n; i++) {
          const t = (i + 0.5) / n;
          const x = sx + (cx - sx) * t;
          const y = sy + (cy - sy) * t + Math.sin(t * Math.PI) * 3;
          p.ellipse(x, y, i % 2 ? 1.6 : 1.0, i % 2 ? 1.0 : 1.6, (_x, _y, nx, ny) => (Math.hypot(nx, ny) < 0.45 ? INK : -nx - ny > 0.2 ? PAL.rust[5]! : PAL.rust[2]!));
        }
        sinewLine(p, [[sx, sy + 3], [(sx + cx) / 2, (sy + cy) / 2 + 6], [cx, cy + 3]]);
      } });
    }
    items.push({ z: depth(l.b, l.c) + 1, shadow: true, draw: () => p.with({ dx: off[0], dy: off[1] }, () => {
      if (side < 0) {
        if (f.pose === 'attack' && (f.frame === 5 || f.frame === 6) && cond === 'ok') {
          const prev = rigFor(W, poseFor(W, { ...f, frame: f.frame - 1 }, idle, CLIPS), f);
          const tipOf = (rr: Rig) => pr(rr, add(rr.armR.c, mulv(norm(torsoDir(rr, rr.pose.toolR)), H * 4.2)));
          const piv = pr(r, l.a);
          const t0 = tipOf(prev);
          const t1 = tipOf(r);
          const a0 = Math.atan2(t0[1] - piv[1], t0[0] - piv[0]);
          let a1 = Math.atan2(t1[1] - piv[1], t1[0] - piv[0]);
          if (a1 - a0 > Math.PI) a1 -= Math.PI * 2;
          if (a0 - a1 > Math.PI) a1 += Math.PI * 2;
          const rad = Math.max(Math.hypot(t1[0] - piv[0], t1[1] - piv[1]), Math.hypot(t0[0] - piv[0], t0[1] - piv[1]));
          if (f.frame === 5) smear(p, piv, rad * 0.62, rad, a0, a1, B[7]!, B[6]!, B[5]!);
          else smear(p, piv, rad * 0.75, rad, a1 - (a1 - a0) * 0.4, a1, B[6]!, B[5]!, B[4]!);
        }
        boneArmBig(p, r, lr, side);
        if (cond === 'ok') {
          glaive(p, f, r, lr.c, norm(torsoDir(r, pose.toolR)));
          const [wx, wy] = pr(r, lr.c);
          manyHand(p, [wx, wy], [0.3, 1], 1, kOf(r, lr.c) * 0.6);
        } else {
          const [wx, wy] = pr(r, lr.c);
          manyHand(p, [wx, wy], [side * 0.2, 1], 1, kOf(r, lr.c) * 0.6);
          drip(p, wx, wy + 8, 3, f.frame, KIND, 5, 0.6, true, 0);
        }
      } else {
        boneArmBig(p, r, lr, side);
        const [wx, wy] = pr(r, lr.c);
        const [dx, dy] = pr(r, add(lr.c, lr.dir));
        manyHand(p, [wx, wy], [dx - wx, dy - wy], cond === 'mangled' ? 1 : pose.gripL, kOf(r, lr.c));
      }
    }) });
  }
  drawOrdered(p, items);
  paintBurn(p, f, WARDEN.box);
  p.wear = undefined;
}

/** Dead: a cairn of fused bones and skulls, the lantern dark, the crown rolled to the front. */
function paintDead(p: Painter, f: FrameCtx): void {
  p.wear = boneWear;
  pool(p, 0, -2, 70, 6, KIND, 3);
  p.with({ pivot: [0, 0], sy: 0.75 }, () => {
    for (let i = 0; i < 26; i++) {
      const x = ((hash3(i, 1, 9) % 100) / 100 - 0.5) * 120;
      const h = (1 - Math.abs(x) / 70) * 26;
      const y = -((hash3(i, 2, 9) % 100) / 100) * Math.max(4, h);
      const a = ((hash3(i, 3, 9) % 100) / 100) * Math.PI;
      const len = 8 + (i % 4) * 3;
      p.capsule(x - Math.cos(a) * len, y - Math.sin(a) * len * 0.4, x + Math.cos(a) * len, y + Math.sin(a) * len * 0.4, 2.0, 1.7, i % 3 ? BONE : BONE_D);
    }
    for (let i = 0; i < 9; i++) smallSkull(p, ((hash3(i, 4, 9) % 100) / 100 - 0.5) * 100, -4 - (hash3(i, 5, 9) % 14), 4.5, false, (i % 3 - 1) * 0.4);
    // the dark lantern: a broken cage on top of the heap
    p.ellipse(4, -26, 22, 13, (_x, _y, nx, ny) => (Math.hypot(nx, ny) > 0.8 ? PAL.stone[1]! : PAL.violet[1]!));
    for (let i = 0; i < 6; i++) p.chain([[4 - 20 + i * 8, -36], [4 - 20 + i * 8 + 2, -26], [4 - 20 + i * 8, -16]], 1.4, 1.1, BONE_D);
    // a last ember of marrow
    if (f.pose === 'dying') p.glow(() => p.ellipse(4, -26, 2.4, 2.2, G[4]!));
  });
  if (!isSevered(f.body, 'head')) p.with({ dx: -38, dy: 132, sx: 0.85, sy: 0.85, pivot: [0, -(W.height - H * 0.55)], angle: -0.5 }, () => crown(p, { ...f, pose: 'dead' }, 1));
  p.wear = undefined;
}

function paintGib(p: Painter, part: FpGibPart, f: FrameCtx): void {
  if (part === 'head') {
    p.with({ dy: W.height - H * 0.55 }, () => crown(p, { ...f, pose: 'dead' }, 0.6));
    return;
  }
  // an arm / leg: a bundle of long bones
  for (const o of [-1, 0, 1]) {
    p.capsule(o * 3, -24, o * 3.5, 24, 2.6, 2.2, o ? BONE_D : BONE);
    p.sphere(o * 3, -24, 3.4, 3, BONE);
  }
  if (part === 'arm') manyHand(p, [0, 24], [0, 1], 0.8, 1);
  void sub;
  void teethRow;
}

export const WARDEN: FpEnemyDef = {
  id: 'bone_warden',
  height: 1.55,
  size: 2,
  blood: 'undead',
  box: [-110, -190, 110, 18],
  frames: (s) => CLIP_FRAMES[s],
  impact: (s) => (s === 'attack' ? GLAIVE.impact : s === 'cast' ? CALL.impact : undefined),
  release: (s) => (s === 'cast' ? CALL.release : undefined),
  paint: paintWarden,
  gibBox: 34,
  gibs: ['head', 'arm', 'leg'],
  paintGib,
  contact: 48,
  rim: T[4]!,
};
