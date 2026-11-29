// skeleton_soldier, first-person front view on the 3D rig: a levy of a forgotten war, 7 heads tall in a rusted
// kettle helm with a mail aventail, ghost-teal eyes deep in the sockets, a rusted pauldron on the sword shoulder
// and a strap across the ribs, a notched gladius in the right hand (screen left), a rotten round shield with a
// faded cross on the left arm (screen right; the sim's "shield arm"), a rotten red tabard on a rope belt.
// Clips: idle (guard, jaw chatter), attack = rusty slash (wind-up over the shoulder held 300 ms → smear → impact →
// follow-through → long recovery), cast = shield shove, block = shield up, dodge, hit, dying → a heap of bones.
// Undead: wounds ooze clotted ichor, bone splinters (bones.ts).

import { fbm2, hash3 } from '../../../pixel/prng';
import { PAL } from '../../../pixel/palette';
import { tone, type Material } from '../../../pixel/materials';
import { lerp, shifted, type Painter, type Pt } from './paint';
import { pool, stain } from './gore';
import {
  BONE,
  boneArm,
  boneClaw,
  boneFist,
  boneLeg,
  boneNeckStump,
  boneShoulderStump,
  boneWear,
  forearmOnly,
  headMap,
  INK,
  lerp3,
  neckBones,
  pelvisWings,
  ribcage,
  skull,
  torsoMap,
} from './bones';
import { CLIP_FRAMES, DYING_LAND, dodgeClip, drawOrdered, landBounce, paintBurn, poseFor, rigFor, type DrawItem } from './figure';
import {
  add,
  clipPose,
  depth,
  humanDims,
  kOf,
  mulv,
  norm,
  onFrame,
  onHead,
  onTorso,
  pr,
  restPose,
  rot,
  solveRig,
  sub,
  torsoDir,
  torsoPt,
  type Clip,
  type HPose,
  type Rig,
  type V3,
} from './rig';
import { isMangled, isSevered, partOf, type FpActorPose } from './state';
import type { FpEnemyDef, FpGibPart, FrameCtx } from './types';
import { blade, hilt, roundShield, smear } from './weapons';

const B = PAL.bone;
const BL = PAL.blood;
const R = PAL.rust;
const ST = PAL.steel;
const KIND = 'undead' as const;

const STEEL: Material = { ramp: 'steel', base: 4, shadow: 2, light: 2, specular: true };
const LEATHER: Material = { ramp: 'rust', base: 2, shadow: 1, light: 1 };

export const SOLDIER_DIMS = humanDims(84, 7);
const D = SOLDIER_DIMS;
const H = D.head;

// ---- poses and clips ----------------------------------------------------------------------------------------------

/** aux[0] = tabard sway, aux[1] = ghost eye level (0..2) */
function idle(frame: number, n: number): HPose {
  const ph = (frame / n) * Math.PI * 2;
  const breath = Math.sin(ph);
  const chatter = frame % 16 >= 10 && frame % 16 < 14 ? (frame % 2 ? 0.9 : 0.2) : 0;
  const p = restPose(D, [0, 2]);
  return {
    ...p,
    pelvis: [0.6, 1.6 + (breath > 0.35 ? 0.6 : breath < -0.35 ? 0 : 0.3), 0],
    lean: Math.sin(ph) * 0.012 - 0.02,
    hipRoll: 0.04,
    head: [Math.sin(ph + 1) * 0.03, 0.04, 0],
    jaw: chatter,
    breath: breath > 0 ? 0.8 : 0.2,
    handR: [H * 0.05, H * 1.75, H * 0.95],
    poleR: [-0.8, 0.2, -0.6],
    toolR: [-0.28 + Math.sin(ph + 0.4) * 0.02, -1, 0.42],
    gripR: 1,
    handL: [H * 0.05, H * 1.75, H * 0.75],
    poleL: [0.9, 0.3, -0.3],
    toolL: [0.55, 0.05, 1],
    gripL: 1,
    footR: [-D.stance * 1.15, -D.ankleH, H * 0.15],
    footL: [D.stance * 1.1, -D.ankleH, -H * 0.1],
    aux: [Math.round(Math.sin(ph + 0.8) * 1.2), frame % 16 === 6 ? 1 : 2],
  };
}

const ATTACK: Clip = {
  frames: CLIP_FRAMES.attack,
  loop: false,
  impact: 6,
  keys: [
    [0, {}],
    // wind-up: the gladius drawn back high over the right shoulder, the body coiled; held 300 ms
    [2, { pelvis: [-1, 2, -1], twist: 0.32, lean: -0.06, head: [0, 0.08, -0.1], handR: [-H * 0.2, -H * 1.0, -H * 0.4], poleR: [-1, 0.2, 0], toolR: [0.35, -0.55, -0.75], jaw: 0.4, handL: [-H * 0.1, H * 1.6, H * 1.3] }, 'out'],
    [4, { pelvis: [-1, 2.4, -1.4], twist: 0.36, lean: -0.07, head: [0, 0.1, -0.1], handR: [-H * 0.25, -H * 1.1, -H * 0.5], poleR: [-1, 0.2, 0], toolR: [0.35, -0.5, -0.8], jaw: 0.5, handL: [-H * 0.1, H * 1.6, H * 1.3] }, 'lin'],
    // smear: the blade comes over and down toward the camera
    [5, { pelvis: [1, 1.5, 3], twist: -0.1, lean: 0.02, pitch: 0.1, handR: [H * 0.7, H * 0.45, H * 1.6], poleR: [-1, -0.2, 0], toolR: [0.55, -0.15, 0.85], jaw: 1, handL: [-H * 0.2, H * 1.7, H * 0.9] }, 'in'],
    // impact: across the body, low and forward; held
    [6, { pelvis: [2, 2.5, 5], twist: -0.34, lean: 0.06, pitch: 0.16, head: [0.05, 0.12, 0.1], handR: [H * 1.35, H * 1.75, H * 1.5], poleR: [-1, -0.3, 0.2], toolR: [0.8, 0.5, 0.35], jaw: 1, handL: [-H * 0.3, H * 1.8, H * 0.6] }, 'out'],
    [7, { pelvis: [2, 2.6, 5], twist: -0.36, lean: 0.06, pitch: 0.17, head: [0.05, 0.12, 0.1], handR: [H * 1.4, H * 1.85, H * 1.45], poleR: [-1, -0.3, 0.2], toolR: [0.8, 0.52, 0.3], jaw: 0.8, handL: [-H * 0.3, H * 1.8, H * 0.6] }, 'lin'],
    // follow-through, then a long recovery with a small overshoot
    [8, { pelvis: [2, 2.2, 4], twist: -0.42, lean: 0.07, pitch: 0.12, handR: [H * 1.55, H * 2.2, H * 1.0], poleR: [-1, -0.3, 0.2], toolR: [0.75, 0.65, 0.1], jaw: 0.4, handL: [-H * 0.3, H * 1.8, H * 0.6] }, 'out'],
    [11, { pelvis: [-0.5, 0.3, -0.5], twist: 0.04, handR: [-H * 0.05, H * 1.7, H * 0.9], toolR: [-0.32, -1, 0.38] }, 'io'],
    [13, {}, 'io'],
  ],
};

/** cast = shield shove: the shield drawn in, then rammed at the camera (it grows with the perspective). */
const SHOVE: Clip = {
  frames: CLIP_FRAMES.cast,
  loop: false,
  impact: 5,
  release: 5,
  keys: [
    [0, {}],
    [2, { pelvis: [1, 3, -3], twist: -0.25, lean: 0.04, pitch: -0.05, handL: [-H * 0.6, H * 1.0, H * 0.4], poleL: [1, 0.3, -0.4], toolL: [-0.1, 0, 1], jaw: 0.3 }, 'out'],
    [4, { pelvis: [1, 3.2, -3.6], twist: -0.28, lean: 0.05, pitch: -0.06, handL: [-H * 0.65, H * 1.0, H * 0.3], poleL: [1, 0.3, -0.4], toolL: [-0.1, 0, 1], jaw: 0.4 }, 'lin'],
    [5, { pelvis: [0, 1.5, 8], twist: 0.2, lean: -0.02, pitch: 0.2, handL: [-H * 0.75, H * 0.85, H * 2.2], poleL: [1, 0, -0.2], toolL: [-0.05, 0, 1], jaw: 1 }, 'in'],
    [7, { pelvis: [0, 1.5, 8], twist: 0.22, lean: -0.02, pitch: 0.2, handL: [-H * 0.75, H * 0.85, H * 2.15], poleL: [1, 0, -0.2], toolL: [-0.05, 0, 1], jaw: 0.6 }, 'lin'],
    [11, { pelvis: [0, 0.4, 0.5] }, 'io'],
    [13, {}, 'io'],
  ],
};

const BLOCK: Clip = {
  frames: CLIP_FRAMES.block,
  loop: false,
  impact: 3,
  keys: [
    [0, {}],
    [2, { pelvis: [0, 3.5, -1], pitch: 0.12, head: [0, 0.22, 0], handL: [-H * 0.95, H * 0.75, H * 1.55], poleL: [1, 0.4, -0.2], toolL: [-0.08, 0.05, 1], handR: [H * 0.25, H * 1.25, H * 0.45], toolR: [-0.45, -1, -0.15], jaw: 0.2 }, 'out'],
    // the blow lands on the shield: jolted back a step
    [3, { pelvis: [-1, 4, -3.5], pitch: 0.04, lean: -0.04, head: [-0.05, 0.12, 0], handL: [-H * 0.9, H * 0.7, H * 1.2], poleL: [1, 0.4, -0.2], toolL: [-0.12, 0.1, 1], handR: [H * 0.2, H * 1.25, H * 0.35], toolR: [-0.5, -1, -0.2], jaw: 0.9 }, 'out'],
    [5, { pelvis: [0, 3.5, -1.6], pitch: 0.1, head: [0, 0.2, 0], handL: [-H * 0.95, H * 0.75, H * 1.5], poleL: [1, 0.4, -0.2], toolL: [-0.08, 0.05, 1], handR: [H * 0.25, H * 1.25, H * 0.45], toolR: [-0.45, -1, -0.15], jaw: 0.3 }, 'io'],
    [7, { pelvis: [0, 3.5, -1.2], pitch: 0.12, head: [0, 0.22, 0], handL: [-H * 0.95, H * 0.75, H * 1.55], poleL: [1, 0.4, -0.2], toolL: [-0.08, 0.05, 1], handR: [H * 0.25, H * 1.25, H * 0.45], toolR: [-0.45, -1, -0.15], jaw: 0.2 }, 'lin'],
    [9, {}, 'io'],
  ],
};

const CLIPS: Partial<Record<FpActorPose, Clip>> = { attack: ATTACK, cast: SHOVE, block: BLOCK, dodge: dodgeClip(D, -1) };

// ---- gear (old front-view coordinates on the cards) ----------------------------------------------------------------

function tabardHem(u: number, seed: number, sway: number, base: number): number {
  const col = Math.floor((u + 40) * 0.95);
  const h = hash3(col, 5, seed) % 100;
  const long = h < 14 ? 4.2 : h < 40 ? 2.0 : 0;
  const fray = ((hash3(Math.floor((u + 40) * 2.6), 9, seed) % 100) / 100) * 1.1;
  return base + long + fray + sway * 0.35 * (long > 0 ? 1.5 : 1);
}

/** Hard bands (no dither on moving sprite interiors, STYLE RULES v2 §13). */
function bandOf(l: number, edges: readonly number[]): number {
  let i = 0;
  for (const e of edges) if (l > e) i++;
  return i;
}

function foldLight(u: number, v: number, top: number, period: number, phase: number, sway: number): number {
  const dv = v - top;
  const fan = u / (1 + dv * 0.018);
  const ph = (fan + sway * 0.12 * (dv / 20)) / period + phase + Math.sin(dv * 0.22 + u) * 0.05;
  return Math.sin(ph * Math.PI * 2) * 0.85 + Math.sin(ph * Math.PI * 6 + 1) * 0.15 - u * 0.04;
}

export function tabard(p: Painter, f: FrameCtx, sway: number, back: boolean, burnt = 0): void {
  if (back) {
    for (const k of [-1, 1] as const) {
      const top = -44.4;
      p.region(k < 0 ? -13 : 4.5, top, k < 0 ? -4.5 : 13, -22, (u, v) => {
        const au = u * k;
        if (v < top) return false;
        const t = (v - top) / 15;
        return au > lerp(4.8, 5.4, t) && au < lerp(10.2, 12.2, t) && v < tabardHem(u, 23, sway, -30.2 - burnt * 6);
      }, (_x, _y, u, v) => {
        let l = foldLight(u, v, top, 2.9, 0.3, sway) - (k > 0 ? 0.45 : 0);
        if (v - top < 1.2) l -= 0.6;
        return BL[bandOf(l, [-0.5, 0.45])]!;
      });
    }
    return;
  }
  const top = -44.6;
  const half = (v: number) => lerp(5.3, 6.1, (v - top) / 20);
  const hemBase = -24.6 - burnt * 6;
  p.region(-8, top, 8, -18, (u, v) => v >= top && Math.abs(u) < half(v) && v < tabardHem(u, 17, sway, hemBase), (x, y, u, v) => {
    const dv = v - top;
    let l = foldLight(u, v, top, 3.6, 0.1, sway);
    if (dv < 1.1) l -= 0.75;
    if (dv > 15) l -= 0.25;
    if (fbm2(u * 0.3, v * 0.3, 41) > 0.64) l -= 0.6;
    let ci = 1 + bandOf(l, [-0.55, 0.05, 0.62]);
    if (p.detail >= 1) {
      const edge = half(v) - Math.abs(u);
      const trim = edge > 0.45 && edge < (p.detail >= 2 ? 1.05 : 1.25);
      const hemTrim = v > hemBase - 2.6 && v < hemBase - 1.7;
      if ((trim || hemTrim) && hash3(Math.floor(u * 2), Math.floor(v * 2), 6) % 5 !== 0) {
        return l > 0 ? R[4]! : l > -0.6 ? R[3]! : R[2]!;
      }
    }
    if (p.detail >= 2 && hash3(x, y, 13) % 37 === 0) ci = Math.max(1, ci - 1);
    return BL[Math.min(4, ci)]!;
  });
  if (p.detail >= 1) {
    const holes: [number, number, number][] = [[-2.4, -33.4, 0.7], [2.9, -29.4, 0.55], [0.8, -38.2, 0.45]];
    for (const [hx, hy, hr] of holes.slice(0, p.detail >= 2 ? 3 : 1)) {
      p.erase(hx - hr * 1.3, hy - hr, hx + hr * 1.3, hy + hr, (u, v) => (u - hx) ** 2 / (hr * 1.2) ** 2 + (v - hy) ** 2 / hr ** 2 <= 1);
    }
    p.erase(0.6, -31, 2.6, -22, (u, v) => v > -30.2 + Math.abs(u - 1.5) * 3.0 && Math.abs(u - 1.5) < 0.4 + (v + 30) * 0.05);
  }
}

export function ropeBelt(p: Painter): void {
  p.chain([[-9.8, -44.6], [-4, -45.1], [3, -45.0], [9.8, -44.4]], 0.75, 0.75, (s, _t, x, y) => {
    const twist = (x + y * 2) % 4;
    if (s > 0.3) return twist === 0 ? R[3]! : R[5]!;
    if (s < -0.4) return R[1]!;
    return twist === 0 ? R[2]! : R[4]!;
  });
  p.sphere(2.6, -44.5, 1.3, 1.1, { ramp: 'rust', base: 4, shadow: 2, light: 1 });
  p.chain([[2.2, -43.6], [2.0, -41.5], [2.4, -39.6]], 0.42, 0.36, { ramp: 'rust', base: 3, shadow: 1, light: 1 });
  p.chain([[3.2, -43.6], [3.7, -41.2], [3.4, -40.2]], 0.42, 0.36, { ramp: 'rust', base: 3, shadow: 1, light: 1 });
}

function strap(p: Painter, f: FrameCtx): void {
  const pts: Pt[] = [[-9.6, -61.6], [-4, -59.9], [1.5, -58.3], [6.5, -56.8], [10.8, -55.6]];
  p.chain(pts, 0.85, 0.85, LEATHER);
  if (f.detail >= 2) {
    for (let i = 0; i < 9; i++) {
      const t = (i + 0.5) / 9;
      const seg = Math.min(pts.length - 2, Math.floor(t * (pts.length - 1)));
      const lt = t * (pts.length - 1) - seg;
      const a = pts[seg]!;
      const b = pts[seg + 1]!;
      p.dot(lerp(a[0], b[0], lt), lerp(a[1], b[1], lt) - 0.35, R[4]!);
    }
  }
  if (f.detail >= 1) {
    const [bx, by] = [0.2, -58.6];
    p.poly([[bx - 1.0, by - 1.1], [bx + 1.1, by - 0.8], [bx + 1.0, by + 1.1], [bx - 1.1, by + 0.8]], (x, y) => {
      const [u, v] = p.U(x + 0.5, y + 0.5);
      if (Math.abs(u - bx) < 0.45 && Math.abs(v - by) < 0.45 && f.detail >= 2) return R[1]!;
      return u < bx ? R[6]! : R[4]!;
    });
  }
}

/** Rusted pauldron: three lames cupping the shoulder, drawn round the shoulder point in its own small frame. */
function pauldron(p: Painter, f: FrameCtx): void {
  const lames: [number, number, number, number][] = [
    [-0.6, 4.4, 4.3, 2.4],
    [-0.3, 2.2, 4.9, 2.8],
    [0, -0.7, 5.4, 3.7],
  ];
  lames.forEach(([ex, ey, rx, ry], li) => {
    const k = 2 - li;
    const lip = (nx: number) => ey + ry * 0.38 - nx * nx * ry * 0.38;
    p.region(ex - rx - 0.5, ey - ry - 0.5, ex + rx + 0.5, ey + ry, (u, v) => {
      const nx = (u - ex) / rx;
      const ny = (v - ey) / ry;
      return nx * nx + ny * ny <= 1 && v < lip(nx);
    }, (x, y, u, v) => {
      const nx = (u - ex) / rx;
      const ny = (v - ey) / ry;
      const edge = lip(nx) - v;
      const rust = fbm2(u * 0.6, v * 0.6, 7 + k);
      if (edge < 0.45) return rust > 0.62 ? R[5]! : nx < -0.1 ? ST[7]! : nx < 0.5 ? ST[6]! : ST[5]!;
      if (edge < 0.9) return ST[1]!;
      let s = -nx * 0.85 - ny * 0.55 + (k === 0 ? 0.2 : 0);
      if (nx * nx + ny * ny > 0.78 && s < 0.2) s -= 0.3;
      if (rust > 0.6) return s > 0.45 ? R[5]! : s > -0.2 ? R[4]! : R[2]!;
      if (rust > 0.55) return s > 0 ? R[3]! : ST[2]!;
      return tone(STEEL, s, x, y);
    });
    if (f.detail >= 2) {
      for (const rx0 of k === 0 ? [-3.2, 0, 3.0] : [-2.6, 2.4]) {
        const ry0 = lip(rx0 / rx) - 1.45;
        p.dot(ex + rx0, ry0, ST[8]!);
        p.dot(ex + rx0 + 0.45, ry0 + 0.45, ST[1]!);
      }
    }
  });
  if (f.detail >= 2) p.ellipse(-1.8, -2.4, 1.0, 0.65, (_x, _y, nx, ny) => (nx + ny < -0.4 ? ST[2]! : nx + ny > 0.6 ? ST[7]! : ST[3]!));
}

export function aventail(p: Painter, f: FrameCtx): void {
  for (const k of [-1, 1] as const) {
    p.poly([[k * 5.2, -77.6], [k * 8.9, -76.4], [k * 8.8, -70.2], [k * 7.8, -67.9], [k * 5.4, -68.6]], (x, y) => {
      const [u, v] = p.U(x + 0.5, y + 0.5);
      if (v > -69.2 + (hash3(x, 3, 9) % 3) * 0.45) return hash3(x, y, 1) % 2 ? ST[1]! : 0;
      const dark = k > 0 ? 1 : 0;
      if (f.detail >= 2) {
        const ring = (x + (y & 1) * 2) % 3;
        return ring === 0 ? ST[1]! : y & 1 ? ST[3 - dark]! : ST[4 - dark]!;
      }
      if (f.detail === 1) return (x + y) % 2 ? ST[2]! : ST[3 - dark]!;
      return ST[2 + (u * k < 7 ? 1 : 0) - dark]!;
    });
  }
}

export function kettleHelm(p: Painter, f: FrameCtx, dented = false): void {
  const cx = 0;
  const cy = -78.6;
  const rx = 6.9;
  const ry = 6.5;
  p.region(cx - rx - 1, cy - ry - 1, cx + rx + 1, -77.2, (u, v) => ((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2 <= 1 && v < -77.3, (x, y, u, v) => {
    const nx = (u - cx) / rx;
    const ny = (v - cy) / ry;
    let s = -nx * 0.78 - ny * 0.55 + 0.05;
    if (nx * nx + ny * ny > 0.8 && s < 0.2) s -= 0.3;
    if (v > -79.4) s -= 0.35;
    const r = fbm2(u * 0.55, v * 0.55, 3);
    if (r > 0.6) return s > 0.3 ? R[5]! : s > -0.3 ? R[4]! : R[2]!;
    if (r > 0.55) return s > 0 ? R[3]! : ST[2]!;
    return tone(STEEL, s, x, y);
  });
  p.capsule(0.2, -84.8, 0.2, -79.8, 0.55, 0.5, (s) => (s > 0.1 ? ST[6]! : s < -0.4 ? ST[2]! : ST[4]!));
  if (f.detail >= 1) {
    const xs = f.detail >= 2 ? [-5.4, -2.7, 0, 2.7, 5.4] : [-3.6, 0, 3.6];
    for (const x of xs) {
      p.dot(x, -78.6, ST[6]!);
      if (f.detail >= 2) p.dot(x + 0.45, -78.2, ST[1]!);
    }
  }
  if (f.detail >= 2 || dented) {
    p.ellipse(-3.3, -81.8, dented ? 2.4 : 1.25, dented ? 1.6 : 0.8, (_x, _y, nx, ny) => (nx + ny < -0.4 ? ST[2]! : nx + ny > 0.6 ? ST[7]! : ST[3]!));
    p.ellipse(3.4, -81.0, 0.55, 0.5, INK);
    p.dot(3.4, -80.2, R[3]!);
  }
  const brimTop = (u: number) => -77.9 + (Math.abs(u) / 9.8) ** 2 * 1.9;
  const brimBot = (u: number) => -76.9 + (Math.abs(u) / 9.8) ** 2 * 1.5 - (Math.abs(u) < 6 ? 0.2 : 0);
  p.region(-10, -78.6, 10, -74.6, (u, v) => Math.abs(u) <= 9.8 && v >= brimTop(u) && v <= brimBot(u), (_x, _y, u, v) => {
    const t = (v - brimTop(u)) / Math.max(0.2, brimBot(u) - brimTop(u));
    const r = fbm2(u * 0.6, v * 0.6, 4);
    if (t < 0.38) {
      if (r > 0.62) return R[4]!;
      return u < -2 ? ST[6]! : u < 4 ? ST[5]! : ST[4]!;
    }
    if (r > 0.6) return R[2]!;
    return t < 0.75 ? ST[3]! : ST[2]!;
  });
  // the brim casts a hard shadow over the brow and the top of the sockets
  p.tint(-8.5, -77.6, 8.5, -73.0, (u, v) => v > brimBot(u) && v < brimBot(u) + 2.4, (c, x, y) => {
    if (c === INK) return c;
    const [u, v] = p.U(x + 0.5, y + 0.5);
    const d = v - brimBot(u);
    const k = d < 1.2 ? 2 : 1;
    const ref = PAL.bone.indexOf(c);
    if (ref >= 0) return B[Math.max(1, ref - k)]!;
    const sr = PAL.steel.indexOf(c);
    if (sr >= 0) return ST[Math.max(1, sr - k)]!;
    return c;
  });
}

// ---- figure ------------------------------------------------------------------------------------------------------------

/** The gladius in the right fist: the blade along toolR, foreshortened by the perspective of its tip. */
function gladiusAt(p: Painter, f: FrameCtx, r: Rig, wrist: V3, tool: V3): { base: Pt; tip: Pt; grip: Pt } {
  const dir = norm(torsoDir(r, tool));
  const hand = add(wrist, mulv(r.armR.dir, H * 0.25));
  const base3 = add(hand, mulv(dir, H * 0.28));
  const tip3 = add(hand, mulv(dir, H * 2.35));
  const base = pr(r, base3);
  const tip = pr(r, tip3);
  const grip = pr(r, hand);
  const k = kOf(r, base3);
  blade(p, base, tip, { hw: 1.45 * (H / 12), point: 0.76, notches: f.detail >= 1 ? [0.42, 0.64] : [], fuller: true, leaf: 0.06, seed: 19 }, k);
  const L = Math.hypot(tip[0] - base[0], tip[1] - base[1]) || 1;
  hilt(p, base, [(tip[0] - base[0]) / L, (tip[1] - base[1]) / L], k * (H / 12) * 0.9);
  return { base, tip, grip };
}

function paintSoldier(p: Painter, f: FrameCtx): void {
  if (f.pose === 'dead' || (f.pose === 'dying' && f.frame >= DYING_LAND)) {
    p.with({ dy: -landBounce(f.frame) }, () => paintDead(p, f));
    return;
  }
  const pose = poseFor(D, f, idle, CLIPS);
  const r = rigFor(D, pose, f);
  const body = f.body;
  const sway = pose.aux[0] ?? 0;
  const eye = f.pose === 'dying' ? (f.frame < 3 ? 1 : 0) : pose.aux[1] ?? 2;
  const items: DrawItem[] = [];
  const pelvisCard = (fn: () => void) => onFrame(p, r, r.pelvis, rot([1, 0, 0], pose.twist * 0.35, pose.pitch * 0.25, pose.hipRoll), rot([0, 1, 0], pose.twist * 0.35, pose.pitch * 0.25, pose.hipRoll), [0, -D.hipY], () => p.withMatrix(torsoMap(D), fn), 8);
  p.wear = boneWear;
  // back flaps of the tabard
  items.push({ z: -40, draw: () => pelvisCard(() => tabard(p, f, sway, true, body.burn ?? 0)) });
  // legs
  for (const side of [-1, 1] as const) {
    const id = side < 0 ? 'legR' : 'legL';
    const l = side < 0 ? r.legR : r.legL;
    items.push({ z: depth(l.a, l.b) - 6, draw: () => boneLeg(p, f, r, l, side, partOf(body, id)) });
  }
  // pelvis, tabard front, belt
  items.push({ z: -1, draw: () => pelvisCard(() => {
    pelvisWings(p);
    tabard(p, f, sway, false, body.burn ?? 0);
    ropeBelt(p);
  }) });
  // ribcage, strap
  items.push({ z: 0, draw: () => onTorso(p, r, () => p.withMatrix(torsoMap(D), () => {
    ribcage(p, f, isMangled(body, 'torso'));
    strap(p, f);
  })) });
  // neck and head
  const headZ = depth(r.neck) + 2;
  if (isSevered(body, 'head')) {
    items.push({ z: headZ, draw: () => {
      const top = torsoPt(r, [0, -D.neckY - H * 0.15, 0]);
      neckBones(p, r, torsoPt(r, [0, -D.neckY + 1, 0]), top);
      boneNeckStump(p, f, pr(r, top), kOf(r, top) * (H / 12));
    } });
  } else {
    items.push({ z: headZ, shadow: true, draw: () => {
      neckBones(p, r, torsoPt(r, [0, -D.neckY + 1, 0]), r.neck);
      onHead(p, r, () => p.withMatrix(headMap(D), () => {
        aventail(p, f);
        skull(p, f, { jaw: pose.jaw * 1.2, eye, body, jawState: body.jaw ? 'torn' : 'ok' });
        kettleHelm(p, f, isMangled(body, 'head'));
      }));
    } });
  }
  // sword arm (right, screen left) and its gladius
  const armR = r.armR;
  const armRCond = partOf(body, 'armR');
  if (armRCond === 'severed') {
    items.push({ z: depth(armR.a) + 1, draw: () => boneShoulderStump(p, f, r, armR, -1) });
  } else {
    const swordZ = depth(armR.b, armR.c) + 1;
    items.push({ z: swordZ, shadow: true, draw: () => {
      // the smear of the strike, behind the blade
      if (f.pose === 'attack' && (f.frame === 5 || f.frame === 6) && armRCond === 'ok') {
        const prev = rigFor(D, poseFor(D, { ...f, frame: f.frame - 1 }, idle, CLIPS), f);
        const tipOf = (rr: Rig) => pr(rr, add(add(rr.armR.c, mulv(rr.armR.dir, H * 0.25)), mulv(norm(torsoDir(rr, rr.pose.toolR)), H * 2.35)));
        const piv = pr(r, armR.a);
        const t0 = tipOf(prev);
        const t1 = tipOf(r);
        const a0 = Math.atan2(t0[1] - piv[1], t0[0] - piv[0]);
        let a1 = Math.atan2(t1[1] - piv[1], t1[0] - piv[0]);
        if (a1 - a0 > Math.PI) a1 -= Math.PI * 2;
        if (a0 - a1 > Math.PI) a1 += Math.PI * 2;
        const rad = Math.hypot(t1[0] - piv[0], t1[1] - piv[1]);
        const rad0 = Math.hypot(t0[0] - piv[0], t0[1] - piv[1]);
        if (f.frame === 5) smear(p, piv, Math.max(rad, rad0) * 0.55, Math.max(rad, rad0), a0, a1);
        else smear(p, piv, rad * 0.55, rad, a1 - (a1 - a0) * 0.45, a1, ST[7]!, ST[6]!, ST[5]!);
      }
      boneArm(p, f, r, armR, -1, armRCond, (w, dir, k) => {
        if (armRCond === 'mangled') boneClaw(p, w, dir, 1, 0, k * (H / 12));
      });
      if (armRCond === 'ok') {
        const g = gladiusAt(p, f, r, armR.c, pose.toolR);
        const L = Math.hypot(g.tip[0] - g.base[0], g.tip[1] - g.base[1]) || 1;
        boneFist(p, g.grip, [(g.tip[0] - g.base[0]) / L, (g.tip[1] - g.base[1]) / L], 0, kOf(r, armR.c) * (H / 12));
      }
    } });
    items.push({ z: depth(armR.a) + 0.5, draw: () => {
      const [sx, sy] = pr(r, armR.a);
      const ang = Math.atan2(armR.b[1] - armR.a[1], armR.b[0] - armR.a[0]) - Math.PI / 2;
      const k = kOf(r, armR.a) * (H / 12) * 0.85;
      p.with({ dx: sx, dy: sy - 1.2 * k, angle: ang * 0.5 - 0.35, sx: k, sy: k }, () => pauldron(p, f));
    } });
  }
  // shield arm (left, screen right) and the shield on its forearm
  const armL = r.armL;
  const armLCond = partOf(body, 'armL');
  if (armLCond === 'severed') {
    items.push({ z: depth(armL.a) + 1, draw: () => boneShoulderStump(p, f, r, armL, 1) });
  } else {
    const fz = depth(armL.b, armL.c);
    items.push({ z: fz + 0.5, shadow: true, draw: () => boneArm(p, f, r, armL, 1, armLCond, (w, dir, k) => boneClaw(p, w, dir, pose.gripL, -1, k * (H / 12))) });
    if (armLCond === 'ok') {
      const n = norm(torsoDir(r, pose.toolL));
      const centre = add(lerp3(armL.b, armL.c, 0.5), mulv(n, H * 0.3));
      items.push({ z: centre[2] + 2, shadow: true, draw: () => roundShield(p, r, centre, n, H * 1.05, { seed: 3, device: 'cross' }) });
    }
  }
  drawOrdered(p, items);
  paintBurn(p, f, SKELETON_SOLDIER.box);
  p.wear = undefined;
}

// ---- dead: a low heap of bones on the floor ---------------------------------------------------------------------------

function paintDead(p: Painter, f: FrameCtx): void {
  const df: FrameCtx = { ...f, pose: 'dead' };
  p.wear = boneWear;
  pool(p, 0, -1.4, 27, 3.0, KIND, 5);
  p.region(-18, -9, 20, 0, (u, v) => {
    const top = -6.0 + Math.sin(u * 0.45) * 1.3 + (hash3(Math.floor(u * 1.2), 0, 3) % 3) * 0.35;
    return v > top && v < -0.6 && u > -14 + Math.sin(v) && u < 17 - Math.cos(v * 1.3);
  }, (_x, _y, u, v) => {
    const l = Math.sin(u * 1.1 + v * 0.6) * 0.8 - (v > -2.4 ? 0.5 : 0);
    return BL[1 + bandOf(l, [-0.35, 0.45])]!;
  });
  p.with({ pivot: [0, 0], sy: 0.82 }, () => {
    const bones: [number, number, number, number, number][] = [
      [-27, -2.4, -9, -5.6, 1.55],
      [-6, -3.0, 13, -1.4, 1.4],
      [17, -6.4, 31, -2.2, 1.3],
      [10, -11.0, 25, -13.6, 1.1],
    ];
    for (const [x0, y0, x1, y1, rr] of bones) {
      p.capsule(x0, y0, x1, y1, rr, rr * 0.85, BONE);
      p.sphere(x0, y0, rr * 1.45, rr * 1.25, BONE);
      p.sphere(x1, y1, rr * 1.4, rr * 1.15, BONE);
    }
    p.with({ pivot: [0, -58], angle: -Math.PI / 2 + 0.22, dx: 1, dy: 46 }, () => ribcage(p, df, isMangled(f.body, 'torso')));
    p.with({ pivot: [0, -44], angle: 0.55, dx: 17, dy: 35.5 }, () => pelvisWings(p));
    forearmOnly(p, [22, -15], [30, -9.4]);
    boneClaw(p, [30.4, -9.0], [1, 0.6], 1, 0);
    if (!isSevered(f.body, 'armR')) {
      const base: Pt = [-21, -2.6];
      blade(p, base, [base[0] + 26, base[1] + 3.1], { hw: 1.5, point: 0.76, notches: [0.42, 0.64], fuller: true, seed: 19 });
      hilt(p, base, [0.99, 0.12], 1);
    }
    if (!isSevered(f.body, 'armL')) {
      // the shield fallen flat, seen from the low eye: a squashed disc
      p.with({ pivot: [24, -4], sy: 0.32, dx: 0, dy: 0 }, () => {
        p.ellipse(24, -4, 15, 15, (_x, _y, nx, ny) => (nx * nx + ny * ny > 0.75 ? ST[nx < 0 ? 4 : 2]! : ny < -0.2 ? R[4]! : R[3]!));
        p.ellipse(24, -4, 3.5, 3.5, ST[5]!);
      });
    }
  });
  if (!isSevered(f.body, 'head')) {
    p.with({ pivot: [0, -72], angle: -0.42, dx: -15.5, dy: 64.5, sx: 0.8, sy: 0.8 }, () => {
      aventail(p, df);
      skull(p, df, { jaw: 1.6, eye: 0, body: f.body, jawState: f.body.jaw ? 'torn' : 'ok' });
      kettleHelm(p, df, isMangled(f.body, 'head'));
    });
  }
  stain(p, [[1, -4.0], [2.5, -1.2]], 0.6, KIND, 8);
  p.wear = undefined;
}

// ---- gibs -----------------------------------------------------------------------------------------------------------------

function paintGib(p: Painter, part: FpGibPart, f: FrameCtx): void {
  const df: FrameCtx = { ...f, pose: 'dead' };
  if (part === 'head' || part === 'jaw') {
    p.with({ dy: 74 * 0.75, sx: 0.75, sy: 0.75 }, () => {
      if (part === 'jaw') {
        p.with({ dy: 6 }, () => skull(p, df, { jaw: 0, eye: 0, body: {}, jawState: 'ok' }));
        return;
      }
      aventail(p, df);
      skull(p, df, { jaw: 0.6, eye: 0, body: {}, jawState: 'ok' });
      kettleHelm(p, df);
    });
    return;
  }
  if (part === 'leg') {
    p.with({ dy: 18 }, () => {
      p.capsule(0, -36, -1, -19, 1.8, 1.45, BONE);
      p.sphere(-1, -19, 2.3, 1.4, BONE);
      p.capsule(-1, -18, -0.5, -2, 1.3, 0.95, BONE);
      p.capsule(1, -18, 1.2, -2.2, 0.6, 0.5, shifted(BONE, -1));
      p.sphere(-0.3, -0.5, 2.2, 1.2, BONE);
    });
    return;
  }
  p.with({ dx: 0, dy: 12 }, () => {
    p.sphere(0, -26, 2.0, 1.9, BONE);
    p.capsule(0, -26, 1, -12, 1.55, 1.25, BONE);
    p.sphere(1, -12, 1.75, 1.3, BONE);
    forearmOnly(p, [1, -12], [2.4, 0]);
    boneClaw(p, [2.4, 0], [0.1, 1], 1, 0);
  });
}

export const SKELETON_SOLDIER: FpEnemyDef = {
  id: 'skeleton_soldier',
  height: 0.86,
  blood: 'undead',
  box: [-58, -100, 58, 14],
  frames: (s) => CLIP_FRAMES[s],
  impact: (s) => (s === 'attack' ? ATTACK.impact : s === 'cast' ? SHOVE.impact : s === 'block' ? BLOCK.impact : undefined),
  release: (s) => (s === 'cast' ? SHOVE.release : undefined),
  paint: paintSoldier,
  gibBox: 24,
  gibs: ['head', 'arm', 'leg', 'jaw'],
  paintGib,
  contact: 17,
};

// re-exports for the archer / knight that share the figure
export { clipPose, solveRig, sub };
