// bone_rat_swarm: rats that nest in ribcages. A heaving mound of seven bodies over a broken ribcage and a skull,
// some of them grown into the bones they live in. It has one sim part (`mass`): it loses BODIES, not limbs, as
// its HP falls (7 rats at full health, 3 when nearly dead; `setHealth` on the actor). ~40 px tall.
//
// One bone, one part: everything is drawn procedurally from the animation name and time in `ctx.state`.

import type { PixelBuffer } from '../../pixel/buffer';
import { INK } from '../../pixel/palette';
import { skeleton, stepTime, type Part, type RigContext, type RigDef } from '../../pixel/rig';
import { B, BL, F, R, S, miniSkull, num, str } from './kit/draw';
import type { Anim, CreatureModel } from './kit/model';

const SKEL = skeleton([{ name: 'mass', offset: [0, 0], len: 10, angle: Math.PI }]);

type Fur = readonly [number, number, number];
const FURS: readonly (readonly Fur[])[] = [
  [[S[4]!, S[6]!, S[8]!], [R[1]!, R[3]!, R[4]!]],
  [[S[2]!, S[4]!, S[6]!], [R[0]!, R[2]!, R[3]!]],
];

export interface RatLook {
  /** +1 faces right (toward the hero in rig space) */
  dir: 1 | -1;
  len: number;
  fur: Fur;
  /** leg cycle 0..3 */
  step: number;
  /** tail curl phase */
  tail: number;
  /** grown into bone: spines of rib along the back, or a skull worn like a helm */
  bones: 'none' | 'ribs' | 'skull';
  /** on its back, legs in the air */
  dead?: boolean;
  /** jaws open */
  bite?: boolean;
  /** body angle while airborne (-1 nose up .. 1 nose down) */
  pitch?: number;
}

/** One rat with its feet at (x, y). */
export function drawRat(g: PixelBuffer, x: number, y: number, o: RatLook): void {
  x = Math.round(x);
  y = Math.round(y);
  const [dark, mid, light] = o.fur;
  const d = o.dir;
  const L = o.len;
  const bw = Math.round(L * 0.66);
  const bh = Math.max(5, Math.round(L * 0.44));
  const pitch = o.pitch ?? 0;
  const flip = o.dead ? -1 : 1;
  // body: top lit, belly dark; the haunch is the fat end
  const bx = x - Math.round(bw / 2) - d;
  const by = y - bh - (o.dead ? 0 : 1);
  g.fillEllipse(bx, by, bw, bh, (px, py) => {
    const v = (py - by) / (bh - 1);
    const lit = o.dead ? v > 0.7 : v < 0.3;
    const dk = o.dead ? v < 0.25 : v > 0.72;
    return lit ? light : dk ? dark : mid;
  });
  const hx0 = x - d * Math.round(bw * 0.32);
  g.fillEllipse(hx0 - Math.round(bh * 0.55), by - 1 + (o.dead ? 1 : 0), Math.round(bh * 1.1), bh + 1, (px, py) => (py - by < bh * 0.3 ? (o.dead ? dark : light) : py - by > bh * 0.75 ? (o.dead ? mid : dark) : mid));
  // head: a wedge with a pink nose, a torn ear, one red eye
  const hw = Math.max(4, Math.round(L * 0.34));
  const hh = Math.max(4, Math.round(L * 0.3));
  const hx = x + d * Math.round(bw * 0.52);
  const hy = y - Math.round(bh * 0.62) + Math.round(pitch * 2) - (o.dead ? -1 : 1);
  g.fillEllipse(hx - Math.floor(hw / 2), hy - Math.floor(hh / 2), hw, hh, (px, py) => (py < hy ? light : mid));
  const nx = hx + d * Math.floor(hw / 2);
  g.plot(nx, hy, mid);
  g.plot(nx + d, hy, F[3]!);
  g.plot(hx - d, hy - Math.floor(hh / 2) - 1 * flip, F[2]!);
  g.plot(hx - d * 2, hy - Math.floor(hh / 2) * flip, dark);
  g.plot(hx + d, hy - 1, o.dead ? INK : BL[6]!);
  if (o.bite) {
    g.plot(nx, hy + 1, B[7]!);
    g.plot(nx - d, hy + 2, BL[3]!);
    g.plot(nx + d, hy + 2, B[6]!);
  }
  // legs: four strokes, alternating with the step (in the air: tucked)
  const legs: [number, number][] = [[-0.34, 0], [-0.18, 1], [0.2, 2], [0.36, 3]];
  for (const [k, i] of legs) {
    const lx = x + d * Math.round(bw * k);
    const up = (o.step + i) % 4 < 2 ? 0 : 1;
    if (o.dead) {
      g.plot(lx, by - 1, F[2]!);
      g.plot(lx + (i % 2 ? 1 : -1), by - 2, F[3]!);
    } else {
      g.plot(lx, y - 1 + (up ? -1 : 0), dark);
      g.plot(lx + (up ? d : 0), y - (up ? 1 : 0), F[2]!);
    }
  }
  // tail: a naked whip from the haunch
  let tx = x - d * Math.round(bw * 0.6);
  let ty = y - Math.round(bh * 0.4);
  const n = Math.round(L * 0.75);
  for (let i = 0; i < n; i++) {
    const k = i / n;
    const curl = o.dead ? 0.6 : Math.sin(o.tail + k * 3.2) * (1.1 - k * 0.3);
    tx -= d;
    ty += o.dead ? (ty < y - 1 ? 1 : 0) : Math.round(curl - 0.25 + k * 0.5);
    ty = Math.min(ty, y);
    g.plot(tx, ty, k < 0.4 ? F[2]! : F[3]!);
  }
  if (o.bones === 'ribs' && !o.dead) {
    // rib ends grown through the back like a ridge of spines
    for (let i = 0; i < 4; i++) {
      const sx = x - d * (Math.round(bw * 0.3) - i * 2);
      g.plot(sx, by - 1, B[6]!);
      g.plot(sx - d, by - 2 - (i % 2), B[5]!);
      g.plot(sx, by, B[3]!);
    }
  } else if (o.bones === 'skull') {
    // nesting in a skull, wearing it: the rat looks out of the eye socket
    miniSkull(g, hx - 3 - (d > 0 ? 1 : 2), hy - 6, 8, 0, 0, -1);
    g.plot(hx + d, hy - 2, BL[6]!);
  }
}

interface Slot {
  x: number;
  y: number;
  len: number;
  dir: 1 | -1;
  bones: RatLook['bones'];
  fur: 0 | 1;
}

// The mound, back/bottom rats first: three on the floor, two riding them, one on top, a straggler in front.
const SLOTS: readonly Slot[] = [
  { x: -17, y: 0, len: 16, dir: -1, bones: 'none', fur: 1 },
  { x: 16, y: 0, len: 15, dir: 1, bones: 'ribs', fur: 0 },
  { x: -1, y: 0, len: 17, dir: 1, bones: 'none', fur: 0 },
  { x: -11, y: -8, len: 14, dir: 1, bones: 'skull', fur: 1 },
  { x: 8, y: -9, len: 15, dir: 1, bones: 'none', fur: 1 },
  { x: -2, y: -16, len: 14, dir: 1, bones: 'ribs', fur: 0 },
  { x: 27, y: 0, len: 12, dir: 1, bones: 'none', fur: 0 },
];
/** Which rats are lost first as HP falls (the top of the heap, then the straggler...). */
const LOSS_ORDER = [6, 3, 5, 0, 4, 1, 2];

/** How many rats a share of HP leaves standing (7 at full, 3 at the last). */
export function ratsFor(hp: number): number {
  return Math.max(3, Math.min(7, Math.ceil(hp * 7 + 0.001)));
}

function nest(g: PixelBuffer, ox: number, oy: number, scattered: boolean): void {
  // a broken ribcage half sunk in filth: five ribs arcing over the nest, the spine along the floor
  if (!scattered) {
    for (let i = 0; i < 4; i++) {
      const x0 = -22 + i * 10;
      let prev: [number, number] | undefined;
      for (let k = 0; k <= 12; k++) {
        const a = (k / 12) * Math.PI * 0.62;
        const px = ox + Math.round(x0 + Math.sin(a) * 9);
        const py = oy + Math.round(-1 - (1 - Math.cos(a)) * 14 - Math.sin(a) * 9);
        if (prev) {
          g.line(prev[0], prev[1], px, py, k > 9 ? B[5]! : k > 4 ? B[4]! : B[3]!);
          g.line(prev[0] + 1, prev[1], px + 1, py, k > 9 ? B[3]! : B[2]!);
        }
        prev = [px, py];
      }
    }
    for (let x = -24; x < 18; x += 4) {
      g.fillRect(ox + x, oy - 2, 3, 2, B[3]!);
      g.plot(ox + x, oy - 2, B[4]!);
    }
  } else {
    // kicked apart: loose ribs on the floor
    for (const [x, w] of [[-26, 9], [-8, 7], [12, 10], [26, 6]] as const) {
      g.hline(ox + x, ox + x + w, oy - 1 - (x % 2 ? 1 : 0), B[3]!);
      g.plot(ox + x + w, oy - 2 - (x % 2 ? 1 : 0), B[4]!);
    }
  }
  // the skull that goes with it, on its side
  miniSkull(g, ox + (scattered ? -38 : -31), oy - 9, 9, -1, 0, -1);
  g.plot(ox + (scattered ? 30 : 22), oy - 1, B[4]!);
  g.plot(ox + (scattered ? 33 : 24), oy - 1, B[2]!);
}

function drawSwarm(g: PixelBuffer, ctx: RigContext): void {
  const ox = Math.round(ctx.xf.mass!.x0);
  const oy = Math.round(ctx.xf.mass!.y0);
  const anim = str(ctx, 'anim', 'idle');
  const at = num(ctx, 'animT');
  const dur = ANIMS[anim]?.duration ?? 1000;
  const p = Math.max(0, Math.min(1, at / dur));
  const hp = num(ctx, 'hp', 1);
  const furs = FURS[num(ctx, 'variant') % FURS.length]!;
  const clock = stepTime(ctx.t, 10);
  const alive = new Set(LOSS_ORDER.slice(7 - ratsFor(hp)));
  const dying = anim === 'death' || anim === 'dead';
  nest(g, ox, oy, dying && (anim === 'dead' || p > 0.3));

  SLOTS.forEach((s, i) => {
    if (!alive.has(i) && !(anim === 'hit' && i === LOSS_ORDER[7 - ratsFor(hp) - 1] && p < 0.6)) return;
    const seed = i * 1.9;
    const fur = furs[s.fur]!;
    let x = s.x;
    let y = s.y;
    let dir = s.dir;
    let step = Math.floor(clock / 100 + i * 3) % 4;
    let dead = false;
    let bite = false;
    let pitch = 0;
    const tail = clock / 220 + seed;
    // restless scurrying in place: each rat wanders a few pixels on its own rhythm
    const wander = Math.round(Math.sin(clock / 420 + seed) * 3);
    const hop = Math.floor(clock / 100 + i * 5) % 7 === 0 ? -1 : 0;
    const heave = s.y < 0 ? Math.round(Math.sin(clock / 500 + seed) * 1.2) : 0;
    x += wander;
    y += hop + heave;
    if (Math.cos(clock / 420 + seed) < -0.55 && s.y === 0) dir = -dir as 1 | -1;

    if (anim === 'walk' || anim === 'advance' || anim === 'retreat') {
      dir = anim === 'retreat' ? -1 : 1;
      step = Math.floor(at / 60 + i) % 4;
      x = s.x + Math.round(Math.sin(at / 130 + seed) * 4);
      y = s.y + (Math.floor(at / 80 + i * 2) % 3 === 0 ? -1 : 0);
    } else if (anim === 'bite') {
      // gather, pour forward in a staggered wave, worry the target, run back
      const launch = 0.24 + (i % 4) * 0.035;
      const land = launch + 0.2;
      const reach = 30 + ((i * 7) % 5) * 4 - s.x * 0.5;
      dir = 1;
      if (p < launch) {
        const k = Math.min(1, p / 0.2);
        x = s.x - Math.round(5 * k);
        y = s.y + (s.y < 0 ? Math.round(2 * k) : 0);
        step = 0;
      } else if (p < land) {
        const k = (p - launch) / (land - launch);
        x = s.x - 5 + Math.round((reach + 5) * k);
        y = Math.round(s.y * (1 - k) - Math.sin(k * Math.PI) * (12 + (i % 3) * 4) - 3 * k);
        pitch = k < 0.5 ? -1 : 1;
        bite = k > 0.5;
        step = 1;
      } else if (p < 0.76) {
        x = s.x + Math.round(reach) + (Math.floor(at / 60 + i) % 2);
        y = -3 - (i % 3) * 3 + (Math.floor(at / 60 + i) % 2);
        bite = true;
        step = Math.floor(at / 50) % 4;
      } else {
        const k = (p - 0.76) / 0.24;
        x = Math.round((s.x + reach) * (1 - k) + s.x * k);
        y = Math.round((-3 - (i % 3) * 3) * (1 - k) + s.y * k);
        dir = -1;
        step = Math.floor(at / 50 + i) % 4;
      }
    } else if (anim === 'hit' || anim === 'stagger' || anim === 'dodge') {
      // the heap bursts apart from the blow and closes again
      const big = anim === 'stagger' ? 1.7 : anim === 'dodge' ? 1.3 : 1;
      const k = p < 0.2 ? p / 0.2 : Math.max(0, 1 - (p - 0.2) / 0.8);
      const away = (s.x >= 0 ? 1 : -1) * (anim === 'dodge' ? 1 : s.x >= 6 ? 0.4 : 1);
      x = s.x + Math.round((away * (8 + (i % 3) * 3) - (anim === 'dodge' ? 0 : 5)) * k * big);
      y = s.y - Math.round(Math.sin(Math.min(1, p / 0.45) * Math.PI) * (5 + (i % 2) * 4) * (s.y < 0 ? 1.3 : 0.6));
      dir = away > 0 ? 1 : -1;
      step = Math.floor(at / 50 + i) % 4;
      if (!alive.has(i)) {
        // the one this blow killed: flung back, on its back by the time it lands
        x = s.x - Math.round(p * 46);
        y = s.y - Math.round(Math.sin(Math.min(1, p / 0.6) * Math.PI) * 16);
        dead = true;
      }
    } else if (dying) {
      // the heap comes apart: four are thrown and lie where they fall, the rest bolt for the dark
      const flee = i % 3 === 1;
      const k = anim === 'dead' ? 1 : Math.min(1, p / 0.62);
      const fx = [-34, 0, 30, -16, 14, -2, 40][i]!;
      if (flee) {
        if (anim === 'dead' || p > 0.85) return;
        dir = -1;
        x = s.x - Math.round(k * 70);
        y = Math.round(s.y * (1 - k));
        step = Math.floor(at / 45) % 4;
      } else {
        x = Math.round(s.x + (fx - s.x) * k);
        y = Math.round(s.y * (1 - k) - Math.sin(k * Math.PI) * (10 + (i % 3) * 5));
        dead = k > 0.45;
        pitch = k < 1 ? -1 : 0;
      }
    }
    drawRat(g, ox + x, oy + Math.min(0, y), { dir, len: s.len, fur, step, tail, bones: s.bones, dead, bite, pitch });
  });
}

const still = (): { root: [number, number] } => ({ root: [0, 0] });
const flash = (t: number): number => (t < 80 ? 0.8 : t < 165 ? 0.45 : 0);

const ANIMS: Record<string, Anim> = {
  idle: { duration: 2000, loop: true, pose: still },
  walk: { duration: 480, loop: true, pose: still, marks: { step: 120, step2: 360 } },
  advance: { duration: 360, loop: true, pose: still },
  retreat: { duration: 420, loop: true, pose: still },
  // gnaw and overrun share the surge: the scene lands the sim's 2-3 hits on impact, impact2, impact3
  bite: { duration: 920, pose: still, marks: { impact: 417, impact2: 500, impact3: 584 } },
  hit: { duration: 520, pose: still, flash },
  stagger: { duration: 900, pose: still, flash },
  dodge: { duration: 480, pose: still },
  death: { duration: 820, pose: still, flash, marks: { collapse: 500 } },
  dead: { duration: 1000, loop: true, pose: still },
};

const parts: Part[] = [{ id: 'swarm', bone: 'mass', z: 1, draw: (g, _b, c) => drawSwarm(g, c) }];
const RIG: RigDef = { skeleton: SKEL, parts };

export const boneRatSwarm: CreatureModel = {
  id: 'bone_rat_swarm',
  w: 192,
  h: 80,
  origin: [84, 72],
  rig: RIG,
  partBone: {},
  parts: [],
  severable: [],
  anims: ANIMS,
  emissive: [],
  blood: 'fresh',
  variants: 2,
  anchors: () => ({ head: [8, -14], chest: [0, -10], mouth: [20, -6], hand: [22, -6], top: [-2, -30], feet: [0, 0], mass: [0, -10] }),
  sheetStep: 104,
  slots: 1,
  height: 38,
};
