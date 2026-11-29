// The hero's arm: a posable hand (palm, four fingers of three phalanges, thumb), wrist, forearm, glove and sleeve.
//
// Hand space (right hand, centimetres): origin = centre of the palm, +y = wrist → knuckles, +x = the thumb side,
// +z = out of the back of the hand (the palm faces −z). A held thing lies across the palm along x; `gripFrame`
// gives its frame. The left arm is the same model drawn with `Solid.mirror`.

import { PAL } from '../../pixel/palette';
import type { OriginId, ProstheticId } from '../../../data/ids';
import type { FpElement, GloveKind, LimbVisualState, SleeveKind } from './appearance';
import { RAMP, bloodStain, clothFolds, fbm2, hash3, leatherGrain, line, lod, mail, mat, noise3, r, rep, rivet, stitch, wraps } from './mats';
import { type Mat, type Material, type Paint, type Solid, type V3, add, chain, cross, dot, len, lerp, lerp3, norm, rotX, scale, sub, translate, xf, xfDir } from './solid';

const D = Math.PI / 180;

// ---- poses --------------------------------------------------------------------------------------------------------

export interface HandPose {
  /** flexion (degrees) of the three joints of index, middle, ring, pinky */
  fingers: readonly (readonly [number, number, number])[];
  /** fan between neighbouring fingers, degrees */
  spread: number;
  /** thumb: directions (hand space) of its metacarpal, proximal and distal bones */
  thumb: readonly [V3, V3, V3];
}

const allFingers = (a: number, b: number, c: number): [number, number, number][] => [
  [a, b, c],
  [a + 1, b + 1, c],
  [a + 3, b + 2, c + 1],
  [a + 6, b + 3, c + 2],
];

/** Finger flexion for a handle of radius `rg` cm. */
function gripFingers(rg: number): [number, number, number][] {
  const t = Math.max(0, Math.min(1, (rg - 1.1) / 2.1));
  return allFingers(lerp(76, 50, t), lerp(95, 60, t), lerp(62, 40, t));
}

/** Fingers wrapped round a handle of radius `rg` cm lying across the palm, the thumb closing the ring. */
export function gripPose(rg: number): HandPose {
  const c = gripCentre(rg);
  // the thumb runs round the handle the other way and closes the fist: its tip lies across the index and
  // middle fingers, outside them
  const on = (deg: number, x: number, r: number): V3 => [x, c[1] + r * Math.cos(deg * D), c[2] + r * Math.sin(deg * D)];
  const j1 = on(206, 3.9, rg + 1.05);
  const j2 = on(256, 3.6, rg + 1.9);
  const j3 = on(302, 2.0, rg + 2.85);
  return {
    fingers: gripFingers(rg),
    spread: 0,
    thumb: [norm(sub(j1, THUMB_BASE)), norm(sub(j2, j1)), norm(sub(j3, j2))],
  };
}

export const POSE = {
  fist: {
    fingers: allFingers(84, 104, 74),
    spread: 0,
    thumb: [norm([0.5, 0.6, -0.62]), norm([-0.45, 0.7, -0.55]), norm([-0.9, 0.3, -0.3])],
  },
  open: {
    fingers: [
      [8, 12, 8],
      [5, 10, 8],
      [9, 14, 10],
      [14, 18, 12],
    ],
    spread: 9,
    thumb: [norm([0.85, 0.45, -0.25]), norm([0.75, 0.62, -0.2]), norm([0.6, 0.78, -0.15])],
  },
  /** casting: fingers hooked like talons around something unseen */
  claw: {
    fingers: [
      [18, 52, 44],
      [10, 58, 48],
      [20, 56, 46],
      [30, 50, 42],
    ],
    spread: 15,
    thumb: [norm([0.85, 0.35, -0.4]), norm([0.55, 0.6, -0.58]), norm([0.1, 0.6, -0.8])],
  },
  /** prayer / blessing: flat, fingers together */
  flat: {
    fingers: allFingers(2, 4, 3),
    spread: 1,
    thumb: [norm([0.55, 0.8, -0.2]), norm([0.3, 0.94, -0.12]), norm([0.2, 0.97, -0.1])],
  },
  /** mangled: fingers broken at wrong angles */
  limp: {
    fingers: [
      [38, 30, 12],
      [14, 64, 30],
      [52, 18, 48],
      [26, 70, 10],
    ],
    spread: 11,
    thumb: [norm([0.7, 0.3, -0.64]), norm([0.6, 0.55, -0.58]), norm([0.75, 0.6, -0.26])],
  },
  /** two fingers and thumb around a small neck (vials, scroll, bandage end) */
  pinch: {
    fingers: [
      [44, 62, 40],
      [50, 66, 42],
      [72, 96, 66],
      [78, 100, 70],
    ],
    spread: 2,
    thumb: [norm([0.6, 0.55, -0.58]), norm([0.1, 0.75, -0.65]), norm([-0.35, 0.75, -0.56])],
  },
} as const satisfies Record<string, HandPose>;

export function blendPose(a: HandPose, b: HandPose, t: number): HandPose {
  return {
    fingers: a.fingers.map((f, i) => [lerp(f[0], b.fingers[i]![0], t), lerp(f[1], b.fingers[i]![1], t), lerp(f[2], b.fingers[i]![2], t)] as const),
    spread: lerp(a.spread, b.spread, t),
    thumb: [norm(lerp3(a.thumb[0], b.thumb[0], t)), norm(lerp3(a.thumb[1], b.thumb[1], t)), norm(lerp3(a.thumb[2], b.thumb[2], t))],
  };
}

// ---- skeleton -----------------------------------------------------------------------------------------------------

const MCP_X = [2.95, 1.0, -0.95, -2.75];
const MCP_Y = [4.2, 4.5, 4.3, 3.8];
const PHALANX: readonly (readonly [number, number, number])[] = [
  [4.0, 2.4, 2.0],
  [4.4, 2.7, 2.1],
  [4.1, 2.5, 2.0],
  [3.2, 1.9, 1.7],
];
const FINGER_R = [0.98, 1.02, 0.95, 0.82];
const THUMB_BASE: V3 = [3.3, -1.9, -0.7];
const THUMB_LEN = [3.6, 3.1, 2.6] as const;
export const WRIST: V3 = [0, -4.7, 0];

function fingerJoints(pose: HandPose, i: number): V3[] {
  const fl = pose.fingers[i]!;
  const yaw = (1.5 - i) * pose.spread * D;
  const pts: V3[] = [[MCP_X[i]!, MCP_Y[i]!, 0.25]];
  let a = 0;
  for (let k = 0; k < 3; k++) {
    a += fl[k]! * D;
    const l = PHALANX[i]![k]!;
    const dy = Math.cos(a);
    const dz = -Math.sin(a);
    const p = pts[k]!;
    // splay: rotate the bone's y component about z
    pts.push([p[0] + Math.sin(yaw) * dy * l, p[1] + Math.cos(yaw) * dy * l, p[2] + dz * l]);
  }
  return pts;
}

function thumbJoints(pose: HandPose): V3[] {
  const pts: V3[] = [THUMB_BASE];
  for (let k = 0; k < 3; k++) pts.push(add(pts[k]!, scale(pose.thumb[k]!, THUMB_LEN[k]!)));
  return pts;
}

const gripCache = new Map<number, V3>();

/**
 * Where a handle of radius `rg` sits in the hand for `gripPose(rg)`: the centre (y, z) that best touches the
 * middle finger's three phalanges from inside.
 */
export function gripCentre(rg: number): V3 {
  const key = Math.round(rg * 20);
  const hit = gripCache.get(key);
  if (hit) return hit;
  const j = fingerJoints({ fingers: gripFingers(rg), spread: 0, thumb: [[1, 0, 0], [1, 0, 0], [1, 0, 0]] }, 1);
  const want = rg + FINGER_R[1]! * 0.92;
  let best: V3 = [0, 2, -3];
  let bestE = Infinity;
  for (let y = 0; y <= 6; y += 0.1) {
    for (let z = -7; z <= 0; z += 0.1) {
      let e = 0;
      for (let k = 0; k < 3; k++) {
        const a = j[k]!;
        const b = j[k + 1]!;
        // signed distance to the bone's line, positive on the side the finger curls toward
        const vy = b[1] - a[1];
        const vz = b[2] - a[2];
        const l = Math.hypot(vy, vz);
        const d = ((y - a[1]) * vz - (z - a[2]) * vy) / l;
        e += (d - want) * (d - want) * (k === 2 ? 0.5 : 1);
      }
      // the palm (z ≈ −1.3) must also clear it
      const palm = -1.25 - z;
      if (palm < rg) e += (rg - palm) * (rg - palm) * 3;
      if (e < bestE) {
        bestE = e;
        best = [0, y, z];
      }
    }
  }
  gripCache.set(key, best);
  return best;
}

/**
 * Frame of the thing held in a hammer grip: its +y runs along the hand's x (out past the thumb and index, where a
 * blade goes), its +x (a blade's cutting edge, a pistol's barrel) points where the knuckles point.
 * `slide` moves the hand along the handle (cm); `roll` twists the thing in the fist (radians).
 */
export function gripFrame(H: Mat, rg: number, slide = 0, roll = 0): Mat {
  const c = gripCentre(rg);
  const local: Mat = { r: [0, 1, 0, 1, 0, 0, 0, 0, -1], t: [-slide, c[1], c[2]] };
  const m = chain(H, local);
  return roll ? chain(m, { r: [Math.cos(roll), 0, Math.sin(roll), 0, 1, 0, -Math.sin(roll), 0, Math.cos(roll)], t: [0, 0, 0] }) : m;
}

/** Hand frame from where the held thing points (`thing` = its +y) and where the knuckles point; origin at `at`. */
export function handFrame(at: V3, thing: V3, knuckles: V3): Mat {
  const x = norm(thing);
  let y = sub(knuckles, scale(x, dot(knuckles, x)));
  y = norm(y);
  const z = cross(x, y);
  return { r: [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]], t: at };
}

// ---- looks --------------------------------------------------------------------------------------------------------

export interface ArmLook {
  origin: OriginId;
  glove: GloveKind;
  sleeve: SleeveKind;
  state: LimbVisualState;
  /** 0..1 */
  bloody: number;
  bleeding: boolean;
  fractured: boolean;
  /** 0–3 trim level of the glove / the sleeve (rarity of the hands / chest item) */
  gloveTrim: number;
  sleeveTrim: number;
  afflictedBy: readonly FpElement[];
  seed: number;
  /** 0..1: a fresh dressing wound round the forearm from the wrist back (the bandage clip) */
  wrapped?: number;
  /** the sleeve is cut off at this many cm from the elbow (a stump): blood soaks its last hand's breadth */
  cutAt?: number;
  /** unique chest / hands armour: its own sleeve and glove */
  chestRelic?: string | null;
  handsRelic?: string | null;
  /** a fitted prosthetic (state 'prosthetic'): hook_hand, clockwork_arm */
  prosthetic?: ProstheticId | null;
}

export const DEFAULT_LOOK: ArmLook = {
  origin: 'hunter',
  glove: 'leather',
  sleeve: 'coat',
  state: 'intact',
  bloody: 0,
  bleeding: false,
  fractured: false,
  gloveTrim: 0,
  sleeveTrim: 0,
  afflictedBy: [],
  seed: 1,
};

interface GloveSkin {
  finger: (i: number, lens: readonly number[]) => Material;
  thumb: Material;
  palm: Material;
  knuckle: Material;
  /** extra radius on fingers */
  pad: number;
}

const skinTint = (p: Paint, look: ArmLook): void => {
  for (const e of look.afflictedBy) {
    if (e === 'frost' && p.l > 0.5) p.ramp = RAMP.deadFlesh;
    if (e === 'poison' && fbm2(p.u * 0.8, p.v * 0.8, look.seed + 4, 2) > 0.56) p.ramp = RAMP.moss;
    if (e === 'fire' && fbm2(p.u * 0.9, p.v * 0.9, look.seed + 8, 2) > 0.6) p.ramp = RAMP.meat;
  }
};

/** Blood running down an arm part: `t` 0..1 along the part toward the hand. */
const gore = (p: Paint, look: ArmLook, t: number): boolean => (look.bloody > 0.05 ? bloodStain(p, t, look.bloody * 0.9, look.seed + 17) : false);

function bareSkin(look: ArmLook, dirty: number): GloveSkin {
  const base = (p: Paint): void => {
    p.l += (fbm2(p.u * 0.9, p.v * 0.9, look.seed, 2) - 0.5) * 0.12;
    if (dirty > 0 && fbm2(p.u * 0.55 + 9, p.v * 0.55, look.seed + 2, 3) > 1 - dirty * 0.5) {
      p.ramp = RAMP.rags;
      p.l *= 0.8;
    }
    skinTint(p, look);
  };
  return {
    pad: 0,
    finger: (i, lens) =>
      mat(RAMP.flesh, {
        paint: (p) => {
          base(p);
          const a = p.u / p.w;
          const dorsal = Math.cos(a);
          // knuckle wrinkles on the back of each joint
          for (const j of [lens[0]!, lens[0]! + lens[1]!]) {
            if (dorsal > 0.1 && (line(p.v - j, 0.06, p.px) || line(p.v - j - 0.32, 0.05, p.px))) p.l -= 0.2;
            if (dorsal < -0.2 && line(p.v - j, 0.08, p.px)) p.l -= 0.24;
          }
          // nail
          const tip = lens[0]! + lens[1]! + lens[2]!;
          if (dorsal > 0.62 && p.v > tip - 1.15 && p.v < tip - 0.1) {
            p.ramp = RAMP.bone;
            p.l = Math.min(1, p.l + 0.1);
            if (p.v > tip - 0.3) p.l -= 0.45;
          }
          gore(p, look, 0.5 + p.v / 20);
        },
      }),
    thumb: mat(RAMP.flesh, {
      paint: (p) => {
        base(p);
        const dorsal = Math.cos(p.u / p.w);
        if (dorsal > 0.1 && (line(p.v - 6.7, 0.06, p.px) || line(p.v - 3.6, 0.07, p.px))) p.l -= 0.2;
        if (dorsal > 0.55 && p.v > 7.9 && p.v < 9.2) {
          p.ramp = RAMP.bone;
          if (p.v > 8.95) p.l -= 0.45;
        }
        gore(p, look, 0.6);
      },
    }),
    palm: mat(RAMP.flesh, {
      paint: (p) => {
        base(p);
        const a = p.u / p.w;
        const dorsal = -Math.sin(a);
        if (dorsal > 0.3) {
          // tendons fanning to the knuckles, veins between them
          const x = Math.cos(a) * 4;
          for (const tx of [2.6, 0.9, -0.8, -2.4]) if (line(x - tx * (0.55 + p.v / 22), 0.1, p.px) && p.v > 3.5) p.l += 0.1;
          if (line(x - 0.2 - Math.sin(p.v * 0.9 + look.seed) * 0.5, 0.07, p.px) && p.v > 2 && p.v < 8) p.l -= 0.1;
        }
        gore(p, look, p.v / 11);
      },
    }),
    knuckle: mat(RAMP.flesh, {
      paint: (p) => {
        base(p);
        if (look.bloody > 0.3 && noise3(Math.floor(p.u * 3), Math.floor(p.v * 3), look.seed) > 0.4) p.ramp = RAMP.meat;
      },
    }),
  };
}

function leatherGlove(look: ArmLook): GloveSkin {
  const ramp = look.origin === 'hunter' ? RAMP.hunterLeather : look.origin === 'occultist' ? RAMP.redLeather : RAMP.leather;
  const thread = look.origin === 'hunter' ? RAMP.leather : RAMP.ash;
  const base = (p: Paint): void => leatherGrain(p, look.seed);
  return {
    pad: 0.14,
    finger: (_i, lens) =>
      mat(ramp, {
        gain: 0.8,
        spec: 5,
        paint: (p) => {
          base(p);
          const a = p.u / p.w;
          const dorsal = Math.cos(a);
          const side = Math.sin(a);
          // a single dark seam down each side, creases at the joints, the knuckle plane above each crease lit
          if (line(Math.abs(side) - 0.94, 0.03, p.px)) p.l -= 0.16;
          for (const j of [lens[0]!, lens[0]! + lens[1]!]) {
            if (line(p.v - j, 0.06, p.px)) p.l -= 0.3;
            else if (dorsal > 0.1 && p.v > j - 0.9 && p.v < j - 0.15) p.l += 0.12;
          }
          void thread;
          const tip = lens[0]! + lens[1]! + lens[2]!;
          if (p.v > tip - 0.25 && dorsal > 0.2) p.l -= 0.12;
          gore(p, look, 0.5 + p.v / 20);
        },
      }),
    thumb: mat(ramp, {
      gain: 0.8,
      spec: 5,
      paint: (p) => {
        base(p);
        if (line(Math.abs(Math.sin(p.u / p.w)) - 0.94, 0.03, p.px)) p.l -= 0.16;
        if (line(p.v - 6.7, 0.07, p.px) || line(p.v - 3.6, 0.08, p.px)) p.l -= 0.28;
        else if (Math.cos(p.u / p.w) > 0.1 && p.v > 5.8 && p.v < 6.5) p.l += 0.12;
        gore(p, look, 0.6);
      },
    }),
    palm: mat(ramp, {
      gain: 0.8,
      paint: (p) => {
        base(p);
        const a = p.u / p.w;
        const dorsal = -Math.sin(a);
        const x = Math.cos(a) * 4;
        if (dorsal > 0.2) {
          // three raised darts on the back, a reinforcing patch over the knuckles
          for (const tx of [1.9, 0, -1.9]) {
            const d = x - tx * (0.6 + p.v / 24);
            if (p.v > 3.2 && p.v < 8.4) {
              if (line(d, 0.07, p.px)) p.l -= 0.2;
              else if (line(d - 0.2, 0.07, p.px)) p.l += 0.12;
            }
          }
          if (p.v > 8.5) {
            p.l += 0.08;
            if (stitch(p, p.v - 8.6, x, thread, 0.5)) return;
          }
          if (look.gloveTrim >= 2 && p.v > 1.2 && p.v < 2.8 && Math.abs(x) < 2.6) {
            p.ramp = RAMP.brass;
            if (line(p.v - 2, 0.08, p.px) || ((Math.floor(x / 0.7) & 1) === 0 && p.v > 1.5 && p.v < 2.5)) p.l += 0.25;
          }
        }
        // wrist strap with a buckle on the back
        if (p.v < 1.0 && p.v > -0.2) {
          p.l -= 0.12;
          if (line(p.v - 0.95, 0.05, p.px) || line(p.v + 0.15, 0.05, p.px)) p.l -= 0.2;
          if (dorsal > 0.5 && Math.abs(x) < 0.7) {
            p.ramp = look.gloveTrim ? RAMP.brass : RAMP.iron;
            p.l += Math.abs(x) > 0.4 || Math.abs(p.v - 0.4) > 0.35 ? 0.35 : -0.2;
          }
        }
        gore(p, look, p.v / 11);
      },
    }),
    knuckle: mat(ramp, { gain: 0.8, spec: 5, paint: (p) => {
      base(p);
      p.l += 0.06;
    } }),
  };
}

function mailGlove(look: ArmLook): GloveSkin {
  const palmRamp = RAMP.leather;
  const m = (p: Paint): void => {
    mail(p);
    if (look.bloody > 0.2) gore(p, look, 0.7);
  };
  return {
    pad: 0.2,
    finger: () => mat(RAMP.mail, { spec: 0, gain: 0.92, paint: (p) => {
      if (Math.cos(p.u / p.w) < -0.25) {
        p.ramp = palmRamp;
        leatherGrain(p, look.seed);
        return;
      }
      m(p);
    } }),
    thumb: mat(RAMP.mail, { gain: 0.92, paint: (p) => {
      if (Math.cos(p.u / p.w) < -0.35) {
        p.ramp = palmRamp;
        leatherGrain(p, look.seed);
        return;
      }
      m(p);
    } }),
    palm: mat(RAMP.mail, {
      gain: 0.92,
      paint: (p) => {
        const a = p.u / p.w;
        const dorsal = -Math.sin(a);
        if (dorsal < -0.3) {
          p.ramp = palmRamp;
          leatherGrain(p, look.seed);
          return;
        }
        // leather-bound cuff with rivets
        if (p.v < 1.1) {
          p.ramp = palmRamp;
          p.l -= 0.05;
          if (line(p.v - 1.05, 0.06, p.px)) p.l -= 0.25;
          const x = Math.cos(a) * 4;
          rivet(p, Math.round(x / 1.3) * 1.3 * (p.u / (x || 1)), 0.45, 0.16, look.gloveTrim ? RAMP.brass : RAMP.steel);
          return;
        }
        m(p);
      },
    }),
    knuckle: mat(RAMP.mail, { gain: 0.92, paint: m }),
  };
}

function plateGauntlet(look: ArmLook): GloveSkin {
  const trimRamp = look.gloveTrim >= 2 ? RAMP.gilt : look.gloveTrim === 1 ? RAMP.brass : RAMP.steel;
  const wear = (p: Paint): void => {
    p.l += (fbm2(p.u * 1.5, p.v * 1.5, look.seed + 3, 2) - 0.5) * 0.1;
  };
  const lames = (p: Paint, lens: readonly number[], pitch: number): void => {
    // overlapping lames: each one a bright leading lip, a body, a dark undercut
    let v0 = 0;
    for (const l of lens) {
      const n = Math.max(1, Math.round(l / pitch));
      const k = l / n;
      if (p.v >= v0 && p.v < v0 + l) {
        const f = rep(p.v - v0, k) / k;
        if (f < Math.max(0.16, 0.9 / (k * p.px))) p.l -= 0.34;
        else if (f < Math.max(0.36, 1.9 / (k * p.px))) p.l += 0.2;
        else if (f > 0.85) p.l -= 0.08;
      }
      v0 += l;
    }
  };
  return {
    pad: 0.3,
    finger: (_i, lens) =>
      mat(RAMP.steel, {
        spec: 14,
        paint: (p) => {
          const dorsal = Math.cos(p.u / p.w);
          if (dorsal < -0.3) {
            p.ramp = RAMP.darkLeather;
            leatherGrain(p, look.seed);
            return;
          }
          wear(p);
          lames(p, lens, 1.35);
          gore(p, look, 0.5 + p.v / 20);
        },
      }),
    thumb: mat(RAMP.steel, {
      spec: 14,
      paint: (p) => {
        if (Math.cos(p.u / p.w) < -0.4) {
          p.ramp = RAMP.darkLeather;
          return;
        }
        wear(p);
        lames(p, [3.6, 3.1, 2.6], 1.5);
        gore(p, look, 0.6);
      },
    }),
    palm: mat(RAMP.steel, {
      spec: 14,
      paint: (p) => {
        const a = p.u / p.w;
        const dorsal = -Math.sin(a);
        const x = Math.cos(a) * 4;
        if (dorsal < -0.35) {
          p.ramp = RAMP.darkLeather;
          leatherGrain(p, look.seed);
          return;
        }
        wear(p);
        // metacarpal plate: a raised medial ridge, two lames toward the knuckles, a border with rivets
        if (p.v > 6.9) {
          const f = rep(p.v - 6.9, 1.25) / 1.25;
          if (f < 0.2) p.l -= 0.34;
          else if (f < 0.42) p.l += 0.2;
        } else if (p.v > 1.6) {
          if (line(x, 0.12, p.px)) p.l += 0.22;
          else if (line(Math.abs(x) - 0.3, 0.07, p.px)) p.l -= 0.16;
          if (line(p.v - 6.75, 0.07, p.px) || line(p.v - 1.75, 0.07, p.px)) p.l -= 0.3;
          if (look.gloveTrim >= 1 && (line(p.v - 6.3, 0.14, p.px) || line(p.v - 2.2, 0.14, p.px))) {
            p.ramp = trimRamp;
            p.l += 0.1;
          }
          if (look.gloveTrim >= 2) {
            // an engraved cross on the back of the hand
            const cy = p.v - 4.3;
            if ((Math.abs(x - 1.6) < 0.16 && Math.abs(cy) < 1.3) || (Math.abs(cy + 0.3) < 0.16 && Math.abs(x - 1.6) < 0.8)) {
              p.ramp = trimRamp;
              p.l += 0.15;
            }
          }
          for (const rx of [-2.7, 2.7]) for (const ry of [2.6, 5.9]) if (rivet(p, (p.u * rx) / (x || 1e-3), ry, 0.15, trimRamp)) return;
        } else {
          // flared cuff
          if (line(p.v - 1.5, 0.08, p.px)) p.l -= 0.3;
          if (line(p.v - 0.1, 0.16, p.px)) {
            p.ramp = trimRamp;
            p.l += 0.2;
          }
        }
        gore(p, look, p.v / 11);
      },
    }),
    knuckle: mat(look.gloveTrim ? trimRamp : RAMP.steel, { spec: 10, paint: (p) => {
      p.l += 0.1;
    } }),
  };
}

function wrapsGlove(look: ArmLook): GloveSkin {
  const skin = bareSkin(look, 0.7);
  const bandage = (p: Paint, along: number): void => {
    p.ramp = RAMP.dirtyLinen;
    wraps(p, 1.5, 0.45, look.seed);
    if (fbm2(p.u * 0.7, p.v * 0.7, look.seed + 31, 2) > 0.62) p.l -= 0.16;
    gore(p, look, along);
  };
  return {
    pad: 0.05,
    finger: (i, lens) => {
      const m = skin.finger(i, lens);
      return mat(RAMP.flesh, {
        paint: (p) => {
          if (p.v < lens[0]! * 0.62) bandage(p, 0.6);
          else m.paint!(p);
        },
      });
    },
    thumb: mat(RAMP.flesh, { paint: (p) => (p.v < 5.2 ? bandage(p, 0.6) : skin.thumb.paint!(p)) }),
    palm: mat(RAMP.dirtyLinen, { paint: (p) => bandage(p, p.v / 11) }),
    knuckle: mat(RAMP.dirtyLinen, { paint: (p) => bandage(p, 0.8) }),
  };
}

/** Field dressing over whatever is underneath: thick linen, seeping blood. */
function bandagedSkin(look: ArmLook): GloveSkin {
  const seep = (p: Paint, t: number): void => {
    p.ramp = RAMP.linen;
    wraps(p, 1.25, 0.5, look.seed);
    const n = fbm2(p.u * 0.5 + 3, p.v * 0.4, look.seed + 41, 3);
    if (n + t * 0.12 > 0.7) {
      p.ramp = n + t * 0.12 > 0.78 ? RAMP.blood : RAMP.driedBlood;
      p.l = p.l * 0.85;
    }
  };
  const skin = bareSkin({ ...look, bloody: Math.max(look.bloody, 0.5) }, 0.3);
  return {
    pad: 0.2,
    finger: (i, lens) => {
      const m = skin.finger(i, lens);
      return mat(RAMP.flesh, { paint: (p) => (i >= 2 || p.v < lens[0]! + 0.6 ? seep(p, 0.5) : m.paint!(p)) });
    },
    thumb: mat(RAMP.flesh, { paint: (p) => (p.v < 6.4 ? seep(p, 0.4) : skin.thumb.paint!(p)) }),
    palm: mat(RAMP.linen, { paint: (p) => seep(p, p.v / 11) }),
    knuckle: mat(RAMP.linen, { paint: (p) => seep(p, 0.9) }),
  };
}

/** A hand torn open: flesh and bone where the glove was. */
function mangledSkin(look: ArmLook, under: GloveSkin): GloveSkin {
  const torn = (inner: Material, bias: number): Material =>
    mat(inner.ramp, {
      ...inner,
      paint: (p) => {
        // long gashes across the hand: a few open wounds, the skin or leather between them intact
        const n = fbm2(p.u * 0.45 + 1, p.v * 1.5, look.seed + 51, 3) + bias - 0.13;
        if (n > 0.5) {
          p.ramp = n > 0.56 ? RAMP.meat : RAMP.driedBlood;
          p.l = p.l * 0.9 + (fbm2(p.u * 2.4, p.v * 2.4, look.seed + 5, 2) - 0.5) * 0.4;
          if (n > 0.6 && fbm2(p.u * 1.6, p.v * 0.5, look.seed + 9, 2) > 0.62) {
            p.ramp = RAMP.bone;
            p.l += 0.25;
          }
          if (p.l > 0.7 && hash3(p.sx, p.sy, look.seed) % 11 === 0) p.color = PAL.blood[7]!;
          return;
        }
        if (n > 0.46) {
          p.ramp = RAMP.driedBlood;
          return;
        }
        inner.paint?.(p);
      },
    });
  return {
    pad: under.pad,
    finger: (i, lens) => torn(under.finger(i, lens), i % 2 ? 0.08 : -0.02),
    thumb: torn(under.thumb, 0),
    palm: torn(under.palm, 0.06),
    knuckle: torn(under.knuckle, 0.2),
  };
}

function skinFor(look: ArmLook): GloveSkin {
  let s: GloveSkin;
  switch (look.glove) {
    case 'leather':
      s = leatherGlove(look);
      break;
    case 'mail':
      s = mailGlove(look);
      break;
    case 'plate':
      s = plateGauntlet(look);
      break;
    case 'wraps':
      s = wrapsGlove(look);
      break;
    default:
      s = bareSkin(look, look.origin === 'gravedigger' ? 0.6 : look.origin === 'occultist' ? 0 : 0.25);
  }
  if (look.handsRelic === 'the_surgeons_last_gloves') s = surgeonGlove(look);
  if (look.state === 'prosthetic' && look.prosthetic === 'clockwork_arm') s = clockworkSkin(look);
  if (look.state === 'bandaged') return bandagedSkin(look);
  if (look.state === 'mangled') return mangledSkin({ ...look, bloody: 0.35 }, skinFor({ ...look, state: 'intact', bloody: 0.35 }));
  return s;
}

/** The Surgeon's Last Gloves: pale kid leather gone grey, old blood to the wrist, fingertips black with it. */
function surgeonGlove(look: ArmLook): GloveSkin {
  const kid = RAMP.dirtyLinen;
  const stain = (p: Paint, tipward: number): void => {
    leatherGrain(p, look.seed);
    const n = fbm2(p.u * 0.7, p.v * 0.5, look.seed + 61, 3);
    // old blood: black-brown to the second knuckle, a fresher edge only at the very tips
    const k = tipward * 0.8 + n * 0.3;
    if (k > 0.8) {
      p.ramp = k > 0.97 ? RAMP.blood : RAMP.driedBlood;
      p.l *= 0.85;
    }
  };
  return {
    pad: 0.1,
    finger: (_i, lens) =>
      mat(kid, {
        gain: 0.85,
        paint: (p) => {
          const tip = lens[0]! + lens[1]! + lens[2]!;
          stain(p, 0.35 + (p.v / tip) * 0.6);
          if (line(Math.abs(Math.sin(p.u / p.w)) - 0.94, 0.03, p.px)) p.l -= 0.2;
          for (const j of [lens[0]!, lens[0]! + lens[1]!]) if (line(p.v - j, 0.06, p.px)) p.l -= 0.28;
        },
      }),
    thumb: mat(kid, { gain: 0.85, paint: (p) => {
      stain(p, 0.35 + (p.v / 9.3) * 0.6);
      if (line(p.v - 6.7, 0.07, p.px) || line(p.v - 3.6, 0.08, p.px)) p.l -= 0.28;
    } }),
    palm: mat(kid, {
      gain: 0.85,
      paint: (p) => {
        stain(p, 0.1 + (p.v / 9) * 0.4);
        const a = p.u / p.w;
        const x = Math.cos(a) * 4;
        // three points on the back, a buttoned wrist vent
        if (-Math.sin(a) > 0.2) for (const tx of [1.9, 0, -1.9]) if (p.v > 3.5 && p.v < 8 && line(x - tx * (0.6 + p.v / 24), 0.06, p.px)) p.l -= 0.22;
        if (p.v < 1.2) {
          if (line(p.v - 1.15, 0.06, p.px)) p.l -= 0.25;
          rivet(p, p.u - rep(p.u, 2.4) + 1.2, 0.5, 0.18, RAMP.bone);
        }
      },
    }),
    knuckle: mat(kid, { gain: 0.85, paint: (p) => stain(p, 0.5) }),
  };
}

/** A clockwork hand: brass lames over catgut, pinned joints, a wound spring housing on the back. */
function clockworkSkin(look: ArmLook): GloveSkin {
  const joint = (p: Paint, lens: readonly number[]): void => {
    p.l += (fbm2(p.u * 1.4, p.v * 1.4, look.seed + 3, 2) - 0.5) * 0.12;
    let v0 = 0;
    for (const l of lens) {
      // each phalanx a sleeve with a dark gap at the joint and a pin head on its side
      if (p.v > v0 + l - 0.45 && p.v < v0 + l) p.ramp = RAMP.iron;
      else if (p.v > v0 && p.v < v0 + 0.3) p.l += 0.22;
      if (Math.abs(Math.sin(p.u / p.w)) > 0.8 && Math.abs(p.v - (v0 + l - 0.22)) < Math.max(0.22, 0.9 / p.px)) {
        p.ramp = RAMP.steel;
        p.l += 0.35;
      }
      v0 += l;
    }
  };
  return {
    pad: 0.22,
    finger: (_i, lens) => mat(RAMP.brass, { spec: 14, paint: (p) => joint(p, lens) }),
    thumb: mat(RAMP.brass, { spec: 14, paint: (p) => joint(p, [3.6, 3.1, 2.6]) }),
    palm: mat(RAMP.brass, {
      spec: 14,
      paint: (p) => {
        p.l += (fbm2(p.u * 1.2, p.v * 1.2, look.seed + 5, 2) - 0.5) * 0.12;
        const a = p.u / p.w;
        const x = Math.cos(a) * 4;
        if (-Math.sin(a) > 0.2) {
          // the spring housing: a drum with a winding square, four tendon rods fanning to the knuckles
          const d = Math.hypot(x, p.v - 3.4);
          if (d < 1.9) {
            p.l += d < 0.45 ? -0.4 : line(d - 1.85, 0.08, p.px) ? -0.3 : Math.floor((Math.atan2(p.v - 3.4, x) + 3.2) * 2.6) % 2 ? 0.14 : -0.06;
            if (d < 0.45) p.ramp = RAMP.iron;
          } else for (const tx of [2.6, 0.9, -0.8, -2.4]) if (p.v > 5.2 && line(x - tx * (0.6 + p.v / 22), 0.09, p.px)) {
            p.ramp = RAMP.steel;
            p.l += 0.2;
          }
        } else p.ramp = RAMP.darkLeather;
        if (p.v < 1.1) {
          p.ramp = RAMP.iron;
          if (rivet(p, p.u - rep(p.u, 1.7) + 0.85, 0.5, 0.15, RAMP.brass)) return;
        }
      },
    }),
    knuckle: mat(RAMP.iron, { spec: 12 }),
  };
}

// ---- drawing ------------------------------------------------------------------------------------------------------

/** Draw the hand (no forearm) in frame `H`. */
export function drawHand(s: Solid, H: Mat, pose: HandPose, look: ArmLook): void {
  const skin = skinFor(look);
  const pad = skin.pad;
  // palm: a flattened tube wrist → knuckles; u runs round it (0 at the thumb side, the back at 3π/2)
  s.part();
  s.tube(
    H,
    skin.palm,
    [
      [0, -4.6, -0.1],
      [0.1, -3.2, -0.15],
      [0.15, 0, -0.2],
      [0.1, 3.0, -0.1],
      [0.05, 4.3, 0],
    ],
    [3.0 + pad, 3.5 + pad, 4.25 + pad, 4.3 + pad, 3.95 + pad],
    { seg: 14, squash: 0.36, up: [0, 0, -1], capA: false },
  );
  // the wrist: a flattened knob that carries the forearm into the hand (no peg seam where the two tubes meet)
  s.ball(chain(H, translate(0, -5.0, -0.1)), skin.palm, 3.25 + pad, { sy: 0.9, sz: 0.72, seg: 10 });
  // heel of the thumb
  s.ball(chain(H, translate(2.6, -1.6, -0.9)), skin.palm, 1.9 + pad, { sy: 1.5, sz: 0.8, seg: 8 });
  const ordered = [3, 2, 1, 0];
  for (const i of ordered) {
    const j = fingerJoints(pose, i);
    const r0 = FINGER_R[i]! + pad;
    s.part();
    s.tube(H, skin.finger(i, PHALANX[i]!), j, [r0, r0 * 0.95, r0 * 0.88, r0 * 0.78], { seg: 8, up: [1, 0, 0], capA: false });
    // knuckle
    s.ball(chain(H, translate(j[0]![0], j[0]![1] - 0.15, j[0]![2] + 0.15)), skin.knuckle, r0 * 1.12, { seg: 7, sy: 1.1 });
  }
  const t = thumbJoints(pose);
  s.part();
  s.tube(H, skin.thumb, t, [1.45 + pad, 1.18 + pad, 1.05 + pad, 0.9 + pad], { seg: 9, up: [0, 1, 0] });
  if (look.handsRelic === 'fist_of_the_penitent') {
    // a spike on every knuckle, a rosary wound twice round the wrist with its cross on the back of the hand
    const spike = mat(RAMP.steel, { spec: 16 });
    s.part();
    for (let i = 0; i < 4; i++) s.lathe(chain(H, translate(MCP_X[i]!, MCP_Y[i]! + 0.5, 0.7 + pad), rotX(0.45)), spike, [[0, 0.66], [0.4, 0.55], [2.6, 0.01]], { seg: 5, flat: true });
    const bead = mat(RAMP.bone, { spec: 8 });
    s.part();
    for (let k = 0; k < 22; k++) {
      const a = (k / 11) * Math.PI * 2;
      const y = -2.2 + (k >= 11 ? 1.0 : 0) + Math.cos(a) * 0.5;
      s.ball(chain(H, translate(Math.cos(a) * (4.5 + pad), y, Math.sin(a) * (1.85 + pad) - 0.2)), bead, 0.42, { seg: 5 });
    }
    const cross = mat(RAMP.gilt, { spec: 12 });
    s.box(chain(H, translate(0.4, -1.2, 1.55 + pad)), cross, 0.22, 1.2, 0.14);
    s.box(chain(H, translate(0.4, -0.8, 1.55 + pad)), cross, 0.7, 0.2, 0.14);
  }
  if (look.handsRelic === 'the_surgeons_last_gloves') {
    // a scalpel tucked in the cuff, edge out
    s.part();
    s.box(chain(H, translate(-1.2, -5.4, 1.5 + pad), rotX(0.1)), mat(RAMP.steel, { spec: 18 }), 0.22, 2.6, 0.12);
    s.sheet(chain(H, translate(-1.2, -2.8, 1.5 + pad)), mat(RAMP.blade, { spec: 20, paint: (p) => {
      if (p.u > 0.25) p.color = PAL.steel[8]!;
    } }), [
      { y: 0, xl: -0.25, xr: 0.3, t: 0.1 },
      { y: 1.2, xl: -0.25, xr: 0.55, t: 0.1 },
      { y: 2.4, xl: -0.2, xr: -0.1, t: 0.05 },
    ]);
  }
}

type Sleeve = { m: Material; r0: number; r1: number; cuff?: Material; cuffAt?: number; open?: boolean; under?: Material };

/** The sleeve of the equipped chest piece; unique chest armour paints its own over the base's cut. */
function sleeveMaterial(look: ArmLook, lenCm: number): Sleeve {
  const base = baseSleeve(look, lenCm);
  const seed = look.seed;
  switch (look.chestRelic) {
    case 'rat_kings_mantle':
      // pelts of many rats sewn edge to edge: fur lying every which way, bald seams, a mangy patch
      return {
        ...base,
        m: mat(r('night.0', 'night.1', 'stone.2', 'rust.1', 'stone.4', 'rust.3'), {
          mask: base.m.mask,
          paint: (p) => {
            const cu = Math.floor(p.u / 3.4);
            const cv = Math.floor((p.v + (cu & 1) * 2.6) / 5.2);
            const h = hash3(cu, cv, seed);
            const fu = rep(p.u, 3.4);
            const fv = rep(p.v + (cu & 1) * 2.6, 5.2);
            p.l += ((h % 7) - 3) * 0.035;
            // hairs: short strokes along each pelt's own lie
            const lie = ((h >>> 4) % 5) * 0.25 - 0.5;
            if (lod(0.3, p.px, 1.4) > 0.4 && rep(p.u + p.v * lie, 0.42) < 0.14) p.l += rep(p.v * 1.7 + (h % 3), 1) < 0.5 ? 0.16 : -0.14;
            if (fu < Math.max(0.14, 0.8 / p.px) || fv < Math.max(0.14, 0.8 / p.px)) {
              p.ramp = RAMP.flesh;
              p.l = 0.35;
              if (rep(p.u + p.v, 0.7) < 0.3) p.l -= 0.2;
            }
            if (h % 11 === 0 && Math.hypot(fu - 1.7, fv - 2.6) < 1) p.ramp = RAMP.deadFlesh;
            if (look.bloody > 0.05) bloodStain(p, 0.25 + (p.v / lenCm) * 0.75, look.bloody * 0.4, seed + 17);
          },
        }),
      };
    case 'the_stitched_saint':
      // mail patched with squares of skin, whip-stitched in, and little saints' medals riveted through
      return {
        ...base,
        m: mat(base.m.ramp, {
          ...base.m,
          paint: (p) => {
            const cu = Math.floor(p.u / 5.2);
            const cv = Math.floor(p.v / 6.4);
            const h = hash3(cu, cv, seed + 9);
            const fu = rep(p.u, 5.2) - 2.6;
            const fv = rep(p.v, 6.4) - 3.2;
            if (h % 3 === 0 && Math.abs(fu) < 1.9 && Math.abs(fv) < 2.3) {
              p.ramp = h % 2 ? RAMP.flesh : RAMP.deadFlesh;
              p.l = p.l * 0.8 + (fbm2(p.u, p.v, seed, 2) - 0.5) * 0.2;
              const edge = Math.min(1.9 - Math.abs(fu), 2.3 - Math.abs(fv));
              if (edge < Math.max(0.3, 1.4 / p.px) && rep(p.u + p.v, 0.7) < 0.32) {
                p.ramp = RAMP.driedBlood;
                p.l = 0.5;
              }
              // a vein or two under the dead skin
              if (line(fu - Math.sin(p.v * 1.3) * 0.5, 0.05, p.px)) p.ramp = RAMP.violetSilk;
              return;
            }
            base.m.paint?.(p);
            if (h % 5 === 1 && Math.hypot(fu, fv) < Math.max(0.75, 2 / p.px)) {
              p.ramp = RAMP.gilt;
              p.l = Math.hypot(fu, fv) < 0.3 ? 0.3 : fu - fv > 0.2 ? 0.9 : 0.6;
            }
          },
        }),
      };
    case 'robes_of_the_unwritten':
      // blank pages sewn to the silk, a few of them filling with writing that glows
      return {
        ...base,
        m: mat(base.m.ramp, {
          ...base.m,
          paint: (p) => {
            const cu = Math.floor(p.u / 4.6);
            const cv = Math.floor((p.v + (cu & 1) * 3) / 6.2);
            const h = hash3(cu, cv, seed + 5);
            const fu = rep(p.u, 4.6) - 2.3;
            const fv = rep(p.v + (cu & 1) * 3, 6.2) - 3.1;
            if (h % 2 === 0 && Math.abs(fu) < 1.7 && Math.abs(fv) < 2.5) {
              p.ramp = RAMP.parchment;
              p.l = p.l * 0.75 + 0.05;
              if (h % 6 === 0 && rep(fv, 0.8) < 0.3 && Math.abs(fu) < 1.3 && hash3(Math.floor(p.u * 3), Math.floor(p.v / 0.8), seed) % 4) {
                p.color = PAL.violet[5]!;
                p.emissive = true;
              }
              if (Math.abs(fu) > 1.45 && rep(p.v, 0.6) < 0.25) p.l -= 0.3;
              return;
            }
            base.m.paint?.(p);
          },
        }),
      };
    default:
      return base;
  }
}

function baseSleeve(look: ArmLook, lenCm: number): Sleeve {
  const trim = look.sleeveTrim;
  const g = (p: Paint): boolean => {
    if (look.cutAt !== undefined) {
      // soaked from the cut back: solid at the edge, breaking into runs
      const d = look.cutAt - p.v;
      const n = fbm2(p.u * 0.7, p.v * 0.25, look.seed + 19, 3);
      // the soak stays in the torn cuff band; below it only a few thin dark runs
      const runs = d < 9 && fbm2(p.u * 1.6, 2, look.seed + 23, 2) > 0.66;
      if (d > 1.2 + n * 3.2 && !runs) return false;
      p.ramp = d < 1 + n * 2 ? RAMP.blood : RAMP.driedBlood;
      p.l = p.l * 0.85 + (d < 1 ? 0.12 : 0);
      if (d < 2.2 && p.l > 0.62 && hash3(p.sx, p.sy >> 1, look.seed) % 13 === 0) p.color = PAL.blood[7]!;
      return true;
    }
    // on the sleeve blood is runs from the wrist back, never a red sleeve
    return look.bloody > 0.05 ? bloodStain(p, 0.25 + (p.v / lenCm) * 0.75, look.bloody * 0.4, look.seed + 17) : false;
  };
  switch (look.sleeve) {
    case 'plate': {
      const trimRamp = trim >= 2 ? RAMP.gilt : trim === 1 ? RAMP.brass : RAMP.steel;
      return {
        r0: 5.6,
        r1: 3.9,
        m: mat(RAMP.steel, {
          spec: 16,
          paint: (p) => {
            p.l += (fbm2(p.u * 1.2, p.v * 0.6, look.seed + 3, 2) - 0.5) * 0.1;
            const a = p.u / 5.6;
            // vambrace: a medial ridge, fluting, a hinged seam, riveted borders
            if (line(Math.sin(a + 1.2), 0.035, p.px)) p.l += 0.22;
            for (const f of [0.55, -0.55]) if (line(Math.sin(a + 1.2 + f), 0.03, p.px)) p.l -= 0.16;
            const vv = lenCm - p.v;
            if (line(vv - 1.2, 0.1, p.px) || line(vv - 13.5, 0.1, p.px)) p.l -= 0.32;
            if (vv < 1.1 || (vv > 12.3 && vv < 13.4)) {
              p.ramp = trimRamp;
              p.l += 0.08;
              if (trim >= 2 && ((Math.floor(p.u / 0.6) + Math.floor(vv / 0.5)) & 1) === 0) p.l -= 0.16;
            }
            if (vv > 1.4 && vv < 12.2) for (let k = 0; k < 4; k++) if (rivet(p, 2.2 + k * 8.6, lenCm - 1.9 - (k & 1) * 9.6, 0.17, trimRamp)) return;
            if (trim >= 2 && vv > 4 && vv < 10 && Math.abs(Math.sin(a + 1.2)) > 0.25) {
              // engraved band of running script
              const d = rep(vv - 4, 6) - 3;
              if (line(d, 0.9, p.px) && (Math.floor(p.u / 0.45) % 3 !== 0) && line(Math.abs(d) - 0.55, 0.3, p.px)) p.l -= 0.2;
            }
            g(p);
          },
        }),
      };
    }
    case 'mail':
    case 'tabard':
      return {
        r0: 5.5,
        r1: 3.8,
        m: mat(RAMP.mail, {
          gain: 0.9,
          paint: (p) => {
            const vv = lenCm - p.v;
            if (vv < 1.3) {
              // leather binding at the wrist
              p.ramp = RAMP.leather;
              leatherGrain(p, look.seed);
              if (line(vv - 1.25, 0.06, p.px)) p.l -= 0.25;
              stitch(p, vv - 0.6, p.u, RAMP.ash, 0.6);
              return;
            }
            if (look.sleeve === 'tabard' && vv > 9) {
              // the white surcoat's sleeve ends above the mail
              p.ramp = RAMP.linen;
              clothFolds(p, 3.4, 0.12, look.seed);
              if (line(vv - 9.1, 0.12, p.px)) p.l -= 0.3;
              if (vv < 10.6) {
                p.ramp = trim >= 1 ? RAMP.gilt : RAMP.crimson;
                if (((Math.floor(p.u / 0.7) + Math.floor(vv / 0.5)) & 1) === 0) p.l += 0.14;
              }
              g(p);
              return;
            }
            mail(p);
            p.l += Math.sin(p.v * 0.9 + Math.sin(p.u)) * 0.05;
            g(p);
          },
        }),
      };
    case 'coat':
      return {
        r0: 6.2,
        r1: 4.4,
        m: mat(RAMP.coat, {
          paint: (p) => {
            const vv = lenCm - p.v;
            clothFolds(p, 4.2, 0.1, look.seed);
            p.l += (fbm2(p.u * 1.4, p.v * 1.4, look.seed, 2) - 0.5) * 0.1;
            if (vv < 6) {
              // turned-back cuff: a lighter band, top-stitched, two buttons
              p.l += 0.1;
              if (line(vv - 6, 0.1, p.px)) p.l -= 0.35;
              if (stitch(p, vv - 5.3, p.u, RAMP.leather, 0.6) || stitch(p, vv - 0.5, p.u, RAMP.leather, 0.6)) return;
              for (const bv of [1.9, 3.9]) if (rivet(p, 4.4, lenCm - bv, 0.34, trim ? RAMP.gilt : RAMP.brass)) return;
              if (trim >= 2 && vv > 0.9 && vv < 4.9 && Math.abs(rep(p.u, 2.2) - 1.1) < 0.12) p.l -= 0.14;
            } else if (vv > 8 && vv < 10.2) {
              // a strap round the forearm
              p.ramp = RAMP.leather;
              leatherGrain(p, look.seed);
              if (line(vv - 8.05, 0.07, p.px) || line(vv - 10.15, 0.07, p.px)) p.l -= 0.3;
              if (Math.abs(p.u - 10) < 0.9) {
                p.ramp = RAMP.iron;
                p.l += Math.abs(p.u - 10) > 0.55 || Math.abs(vv - 9.1) > 0.7 ? 0.3 : -0.25;
              }
            }
            g(p);
          },
        }),
      };
    case 'robe':
    case 'vestment': {
      const silk = look.sleeve === 'vestment';
      return {
        r0: silk ? 5.8 : 7.6,
        r1: silk ? 4.6 : 7.4,
        open: true,
        under: mat(RAMP.flesh),
        m: mat(silk ? RAMP.obsidian.slice(0, 5) : RAMP.violetSilk, {
          spec: silk ? 6 : 0,
          paint: (p) => {
            const vv = lenCm - p.v;
            clothFolds(p, silk ? 3 : 5.2, silk ? 0.1 : 0.16, look.seed);
            // embroidered hem: gold thread sigils between two lines
            if (vv < 3.6) {
              if (line(vv - 3.4, 0.08, p.px) || line(vv - 0.5, 0.08, p.px)) {
                p.ramp = trim ? RAMP.gilt : RAMP.brass;
                p.l += 0.1;
                return;
              }
              const cell = 2.4;
              const fu = rep(p.u, cell) - cell / 2;
              const fv = vv - 1.95;
              const h = hash3(Math.floor(p.u / cell), 5, look.seed);
              const ring = Math.hypot(fu, fv);
              if (line(ring - 0.8, 0.07, p.px) || (h & 1 ? line(fu, 0.06, p.px) && Math.abs(fv) < 0.8 : line(fv - fu * 0.6, 0.06, p.px) && ring < 0.8)) {
                p.ramp = silk ? RAMP.violetSilk : trim ? RAMP.gilt : RAMP.brass;
                p.l += silk ? 0.5 : 0.12;
                return;
              }
            } else if (silk && fbm2(p.u * 0.5, p.v * 0.35, look.seed + 7, 2) > 0.6 && ((Math.floor(p.u * p.px) + Math.floor(p.v * p.px)) & 3) === 0) {
              p.ramp = RAMP.violetSilk;
              p.l += 0.3;
            }
            g(p);
          },
        }),
      };
    }
    case 'leather':
      return {
        r0: 5.2,
        r1: 3.9,
        m: mat(RAMP.leather, {
          gain: 0.95,
          paint: (p) => {
            const vv = lenCm - p.v;
            leatherGrain(p, look.seed);
            // laced bracer: a seam with cross lacing, three straps with buckles, studs
            const a = p.u / 5.2;
            const seam = Math.sin(a - 0.4);
            if (vv < 15) {
              if (line(seam, 0.03, p.px) && Math.cos(a - 0.4) > 0) p.l -= 0.3;
              else if (Math.abs(seam) < 0.2 && Math.cos(a - 0.4) > 0 && line(rep(vv + seam * 6 * (Math.floor(vv / 1.6) & 1 ? 1 : -1), 1.6) - 0.8, 0.09, p.px)) {
                p.ramp = RAMP.ash;
                p.l += 0.2;
                return;
              }
              for (const sv of [1.6, 7.4, 13.2]) {
                if (Math.abs(vv - sv) < 0.75) {
                  p.l -= 0.1;
                  if (line(Math.abs(vv - sv) - 0.72, 0.06, p.px)) p.l -= 0.24;
                  if (rivet(p, rep(p.u, 3.2) < 1.6 ? p.u - rep(p.u, 3.2) + 0.8 : p.u + 99, lenCm - sv, 0.16, trim ? RAMP.brass : RAMP.iron)) return;
                }
              }
              if (line(vv - 15, 0.1, p.px)) p.l -= 0.3;
              if (trim >= 2 && vv > 3 && vv < 6 && Math.cos(a - 0.4) < -0.2 && ((Math.floor(p.u / 0.5) + Math.floor(vv / 0.5)) & 1) === 0) p.l += 0.12;
            } else {
              p.ramp = RAMP.wool;
              clothFolds(p, 3.8, 0.12, look.seed);
            }
            g(p);
          },
        }),
      };
    case 'canvas':
      // sleeves rolled above the wrist: bare, dirty forearm and a thick roll
      return {
        r0: 4.9,
        r1: 3.3,
        m: mat(RAMP.flesh, {
          paint: (p) => {
            const vv = lenCm - p.v;
            if (vv > 11) {
              p.ramp = RAMP.canvas;
              clothFolds(p, 3.6, 0.14, look.seed);
              const roll = rep(vv - 11, 2.2);
              if (vv < 15.4) {
                p.l += roll < 0.5 ? -0.3 : roll < 1.1 ? 0.14 : 0;
                if (stitch(p, vv - 13.3, p.u, RAMP.ash, 0.7)) return;
              }
              if ((Math.floor(p.u * p.px) + Math.floor(p.v * p.px)) % 3 === 0) p.l -= 0.05;
              g(p);
              return;
            }
            p.l += (fbm2(p.u * 0.9, p.v * 0.9, look.seed, 2) - 0.5) * 0.12;
            if (fbm2(p.u * 0.5 + 9, p.v * 0.4, look.seed + 2, 3) > 0.6) {
              p.ramp = RAMP.rags;
              p.l *= 0.85;
            }
            // sinew along the forearm and a few dark hairs
            if (line(Math.sin(p.u / 4.9 - 0.3) - 0.2, 0.03, p.px)) p.l += 0.1;
            if (lod(0.2, p.px, 1) > 0.5 && hash3(Math.floor(p.u * 2.2), Math.floor(p.v * 1.4), look.seed) % 5 === 0 && line(rep(p.u, 0.45) - 0.2, 0.03, p.px)) p.l -= 0.16;
            skinTint(p, look);
            g(p);
          },
        }),
      };
    case 'rags':
      return {
        r0: 5.6,
        r1: 4.4,
        open: true,
        under: mat(RAMP.flesh, { paint: (p) => skinTint(p, look) }),
        m: mat(RAMP.rags, {
          mask: (u, v) => {
            const vv = lenCm - v;
            // frayed hem and moth holes
            if (vv < 2.2 + 2.2 * fbm2(u * 0.9, 3, look.seed + 61, 2)) return false;
            return !(fbm2(u * 0.6, v * 0.5, look.seed + 67, 2) > 0.7 && vv < 12);
          },
          paint: (p) => {
            clothFolds(p, 4.4, 0.15, look.seed);
            // coarse sackcloth weave
            if (lod(0.33, p.px, 1.6) > 0.4) {
              if (Math.floor(p.u * 3) % 2 === 0) p.l -= 0.05;
              if (Math.floor(p.v * 3) % 2 === 0) p.l -= 0.05;
            }
            if (fbm2(p.u * 0.4, p.v * 0.4, look.seed + 5, 2) > 0.62) p.l -= 0.14;
            g(p);
          },
        }),
      };
    default:
      return {
        r0: 4.7,
        r1: 3.1,
        m: mat(RAMP.flesh, {
          paint: (p) => {
            p.l += (fbm2(p.u * 0.9, p.v * 0.9, look.seed, 2) - 0.5) * 0.12;
            if (line(Math.sin(p.u / 4.7 - 0.3) - 0.2, 0.03, p.px)) p.l += 0.1;
            // old scars
            const h = hash3(Math.floor(p.v / 5), 3, look.seed);
            if (line(rep(p.v, 5) - 2.2 - (p.u - 6) * 0.3, 0.05, p.px) && Math.abs(p.u - 6 - (h % 5)) < 1.4) {
              p.ramp = RAMP.deadFlesh;
              p.l += 0.2;
            }
            skinTint(p, look);
            g(p);
          },
        }),
      };
  }
}

/**
 * The forearm from `elbow` (view space) to the wrist of hand frame `H`, with its sleeve.
 * `cut` (0..1) ends it early: a stump at that fraction of the forearm.
 */
export function drawForearm(s: Solid, H: Mat, elbow: V3, look: ArmLook, cut = 1): { end: V3; dir: V3; radius: number } {
  const wrist = xf(H, [WRIST[0], WRIST[1] + 0.6, WRIST[2]]);
  const full = sub(wrist, elbow);
  const L = len(full);
  const dir = norm(full);
  const up = norm(xfDir(H, [0, 0, 1]));
  // a severed arm: the sleeve is painted as if it ran on (so its pattern does not squash), blood only near the cut
  const sl = sleeveMaterial(cut < 1 ? { ...look, bloody: 0, cutAt: L * cut } : look, L);
  const end = add(elbow, scale(dir, L * cut));
  const n = 6;
  const pts: V3[] = [];
  const radii: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * cut;
    pts.push(add(elbow, scale(dir, L * t)));
    // the forearm swells below the elbow and narrows to the wrist
    const swell = Math.sin(Math.min(1, t * 1.6) * Math.PI) * 0.35;
    radii.push(lerp(sl.r0, sl.r1, t) + swell);
  }
  s.part();
  if (sl.under) {
    // a wide sleeve: the arm inside, then the cloth around it, hanging a little below
    const inner = pts.map((p, i) => ({ p, r: lerp(4.4, 3.0, (i / n) * cut) }));
    s.tube({ r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] }, sl.under, inner.map((q) => q.p), inner.map((q) => q.r), { seg: 10, up, squash: 0.82, capA: false, capB: false });
    s.part();
    const droop: V3 = [0, -1.2, 0];
    const outer = pts.slice(0, n).map((p, i) => add(p, scale(droop, (i / n) * (sl.r0 > 7 ? 2.2 : 0.6))));
    s.tube({ r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] }, sl.m, outer, radii.slice(0, n), { seg: 14, up, squash: 0.9, capA: false, capB: false, v0: 0 });
  } else {
    s.tube({ r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] }, sl.m, pts, radii, { seg: 14, up, squash: 0.8, capA: false, capB: false });
  }
  if (look.chestRelic === 'the_wardens_ribs' && cut >= 1) {
    // a dead warden's ribs strapped along the forearm: four curved bones over the sleeve, lashed with cord
    const bone = mat(RAMP.bone, { spec: 8, paint: (p) => {
      p.l += (fbm2(p.u * 1.3, p.v * 0.8, look.seed + 33, 2) - 0.5) * 0.2;
      if (line(rep(p.v, 2.6) - 0.4, 0.06, p.px)) p.l -= 0.2;
    } });
    const side = norm(cross(dir, up));
    s.part();
    for (let k = 0; k < 4; k++) {
      const t = 0.5 + k * 0.11;
      const c = add(elbow, scale(dir, L * t));
      const rr = lerp(sl.r0, sl.r1, t) + 0.75;
      const arc: V3[] = [];
      for (let q = 0; q <= 6; q++) {
        const a = -1.25 + (q / 6) * 2.5;
        arc.push(add(add(c, scale(up, Math.cos(a) * rr * 0.86)), add(scale(side, Math.sin(a) * rr), scale(dir, Math.sin(a) * Math.sin(a) * -1.2))));
      }
      s.tube({ r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] }, bone, arc, [0.3, 0.5, 0.58, 0.6, 0.58, 0.5, 0.3], { seg: 5, squash: 0.7 });
    }
    s.part();
    s.tube({ r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] }, mat(RAMP.darkLeather), [add(add(elbow, scale(dir, L * 0.46)), scale(up, sl.r0 * 0.8)), add(add(elbow, scale(dir, L * 0.88)), scale(up, sl.r1 * 0.95 + 0.7))], 0.28, { seg: 4 });
  }
  if (look.chestRelic === 'rat_kings_mantle' && cut >= 1) {
    // tails left on at the hem
    const tail = mat(RAMP.flesh, { paint: (p) => {
      if (rep(p.v, 0.7) < 0.22) p.l -= 0.2;
    } });
    const side = norm(cross(dir, up));
    s.part();
    for (let k = 0; k < 4; k++) {
      const a = k * 1.7 + 0.4;
      const c = add(add(elbow, scale(dir, L * 0.8)), add(scale(side, Math.cos(a) * sl.r1), scale(up, Math.sin(a) * sl.r1 * 0.8)));
      const len2 = 6 + (k % 3) * 2.5;
      s.tube({ r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] }, tail, [c, add(c, [Math.cos(a) * 1.2, -len2 * 0.5, 0.5]), add(c, [Math.cos(a) * 2 + (k & 1 ? 1 : -1), -len2, 0.2])], [0.36, 0.26, 0.1], { seg: 4 });
    }
  }
  if (look.wrapped && look.wrapped > 0.02) {
    // a dressing being wound on: turns of linen from the wrist back, the newest edge still loose
    const w0 = 0.96;
    const w1 = 0.96 - 0.5 * look.wrapped;
    const wp: V3[] = [];
    const wr: number[] = [];
    for (let i = 0; i <= 4; i++) {
      const t = w1 + ((w0 - w1) * i) / 4;
      wp.push(add(elbow, scale(dir, L * t)));
      wr.push(lerp(sl.r0, sl.r1, t) + Math.sin(Math.min(1, t * 1.6) * Math.PI) * 0.35 + 0.45);
    }
    s.part();
    s.tube({ r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] }, mat(RAMP.linen, { paint: (p) => {
      wraps(p, 1.5, 0.5, look.seed);
      const n = fbm2(p.u * 0.5 + 3, p.v * 0.4, look.seed + 41, 3);
      if (n > 0.62) p.ramp = n > 0.7 ? RAMP.blood : RAMP.driedBlood;
    } }), wp, wr, { seg: 14, up, squash: 0.8, capA: false, capB: false });
  }
  return { end, dir, radius: radii[radii.length - 1]! };
}

/** A shoulder and upper arm in the sleeve's cloth / plate (shoulder charge): a thick tube with a rounded end. */
export function drawUpperArm(s: Solid, from: V3, to: V3, look: ArmLook, radius: number): void {
  const L = len(sub(to, from));
  // the sleeve's cloth as it is high on the arm: paint it with a length far longer than what is seen
  const sl = sleeveMaterial({ ...look, state: 'intact' }, 90);
  const I: Mat = { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };
  s.part();
  s.tube(I, sl.m, [from, lerp3(from, to, 0.5), to], [radius * 0.95, radius, radius * 0.88], { seg: 16, capA: false, v0: 20 });
  if (look.sleeve === 'plate' || look.sleeve === 'mail' || look.sleeve === 'tabard') {
    // a pauldron: two lames and a rolled edge over the point of the shoulder
    const steel = mat(RAMP.steel, { spec: 14, paint: (p) => {
      if (rep(p.v, 3.2) < 0.4) p.l -= 0.3;
      else if (rep(p.v, 3.2) < 0.9) p.l += 0.16;
    } });
    s.part();
    s.tube(I, steel, [lerp3(from, to, 0.5), lerp3(from, to, 0.78), lerp3(from, to, 1.02)], [radius * 1.1, radius * 1.08, radius * 0.9], { seg: 16, capA: false });
  } else {
    // a leather shoulder patch with a stitched edge
    const patch = mat(RAMP.leather, { paint: (p) => {
      leatherGrain(p, look.seed);
      if (p.v < 1.2 && rep(p.u, 1.1) < 0.6) {
        p.ramp = RAMP.ash;
        p.l += 0.25;
      }
    } });
    s.part();
    s.tube(I, patch, [lerp3(from, to, 0.6), lerp3(from, to, 0.82), lerp3(from, to, 1.02)], [radius * 1.05, radius * 1.05, radius * 0.9], { seg: 16, capA: false });
  }
  void L;
}

/** The raw or dressed end of a severed forearm at `end`, pointing along `dir`; `R` = the arm's radius there. */
export function drawStump(s: Solid, end: V3, dir: V3, look: ArmLook, tMs = 0, R = 4.4): void {
  const dressed = look.state === 'stump_bandaged';
  const frame = { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] as V3 };
  const back = add(end, scale(dir, -8));
  s.part();
  if (dressed) {
    // a thick club of linen, blood blooming through at the tip, a knot with two tails
    const m = mat(RAMP.linen, {
      paint: (p) => {
        wraps(p, 1.35, 0.6, look.seed);
        const bloom = fbm2(p.u * 0.4, p.v * 0.4, look.seed + 71, 3) * 0.6 + (p.v - 5) * 0.085;
        if (bloom > 0.5) {
          p.ramp = bloom > 0.62 ? RAMP.blood : RAMP.driedBlood;
          p.l *= 0.9;
          if (bloom > 0.72 && look.bleeding && p.l > 0.5 && hash3(p.sx, p.sy, look.seed) % 13 === 0) p.color = PAL.blood[7]!;
        }
      },
    });
    s.tube(frame, m, [back, add(end, scale(dir, -3.5)), add(end, scale(dir, 0.6))], [R + 0.5, R + 0.9, R + 0.1], { seg: 12, capA: false });
    s.part();
    const side = norm(cross(dir, [0, 0, 1]));
    const knot = add(add(end, scale(dir, -4.2)), scale(side, -(R + 0.6)));
    s.ball({ r: frame.r, t: knot }, mat(RAMP.linen), 1.3, { seg: 7 });
    const sway = Math.sin(tMs / 380) * 0.5;
    const tail = mat(RAMP.dirtyLinen, { paint: (p) => {
      if (line(Math.abs(p.u) - 0.45, 0.05, p.px)) p.l -= 0.2;
      if (p.v > 4 && fbm2(p.u, p.v * 0.4, look.seed, 2) > 0.55) p.ramp = RAMP.driedBlood;
    } });
    s.ribbon(frame, tail, [knot, add(knot, [-1.6 + sway, -3.2, 0]), add(knot, [-1.0 + sway * 2, -6.8, 0.4])], [1.4, 1.2, 0.6]);
    s.ribbon(frame, tail, [knot, add(knot, [1.2 + sway, -2.6, 0.3]), add(knot, [2.4 + sway * 2, -4.8, 0.2])], [1.2, 1.0, 0.5]);
    return;
  }
  // raw: a ragged collar of soaked cloth and skin, the wet face of the cut (skin, fat, muscle in rings), the two
  // bones standing out of it, strings of blood hanging from the lower lip
  const M = { r: aimR(dir), t: end };
  const collar = mat(RAMP.driedBlood, {
    mask: (u, v) => v < 0.2 + 2.4 * fbm2(u * 0.9, 1, look.seed + 79, 2),
    paint: (p) => {
      p.ramp = p.v > 0.6 ? RAMP.blood : RAMP.driedBlood;
      p.l += (fbm2(p.u * 1.7, p.v * 1.7, look.seed + 83, 2) - 0.5) * 0.3;
    },
  });
  s.lathe(M, collar, [[-2.2, R + 0.25], [0.4, R + 0.2], [3.0, R - 0.2]], { seg: 14 });
  s.part();
  const face = mat(RAMP.meat, {
    paint: (p) => {
      const rr = p.w / R;
      const n = fbm2(p.u * 1.5, p.w * 2.2, look.seed + 73, 2);
      if (rr > 0.86) {
        // skin edge, curled back and bloodless
        p.ramp = RAMP.flesh;
        p.l = p.l * 0.8 + 0.1;
      } else if (rr > 0.74) {
        // the dark ring under the skin
        p.ramp = RAMP.driedBlood;
        p.l = 0.35 + n * 0.3;
      } else {
        // muscle: bundles radiating from the bones, wet
        p.ramp = n > 0.6 ? RAMP.blood : RAMP.meat;
        p.l = 0.3 + n * 0.5;
        if (line(rep(p.u, 1.1) - 0.55, 0.07, p.px)) p.l -= 0.2;
        if (rr < 0.3) p.l -= 0.15;
      }
      if (p.l > 0.66 && rr < 0.8 && hash3(p.sx, p.sy, look.seed + 1) % 6 === 0) p.color = PAL.blood[7]!;
    },
  });
  s.lathe(M, face, [[0.2, R - 0.1], [1.0, R * 0.8], [1.6, R * 0.45], [1.8, 0.01]], { seg: 14 });
  s.part();
  const boneM = mat(RAMP.bone, {
    spec: 8,
    paint: (p) => {
      // marrow in the middle of the sawn end, blood crawling up the shaft
      if (p.w < 0.42 && p.v > 2.2) {
        p.ramp = RAMP.driedBlood;
        p.l = 0.25;
        return;
      }
      if (fbm2(p.u * 1.6, p.v * 1.2, look.seed + 89, 2) + (2.2 - p.v) * 0.14 > 0.74) p.ramp = RAMP.blood;
      p.l += 0.08;
    },
  });
  // radius and ulna, snapped at different lengths, one splintered to a point
  s.lathe(chain(M, translate(R * 0.3, 0, R * 0.12)), boneM, [[0.6, 1.25], [2.8, 1.1], [3.7, 1.2], [3.9, 0.9], [3.95, 0.01]], { seg: 8 });
  s.lathe(chain(M, translate(-R * 0.32, 0, -R * 0.1), rotX(0.1)), boneM, [[0.6, 0.95], [1.8, 0.85], [2.9, 0.55], [4.4, 0.01]], { seg: 6, flat: true });
  // strings of blood and a shred of sinew off the lower lip
  s.part();
  const wet = mat(RAMP.blood, { spec: 12, noRim: true });
  const sway = Math.sin(tMs / 300) * 0.35;
  for (let k = 0; k < 3; k++) {
    const a = k * 2.1 + (look.seed % 5);
    const base: V3 = add(add(end, scale(dir, 0.8)), [Math.cos(a) * R * 0.5, -R * 0.75, Math.sin(a) * R * 0.3]);
    const l = 2.6 + ((look.seed >> (k * 3)) % 5) * 0.9 + Math.sin(tMs / 500 + k) * 0.6;
    s.tube(frame, wet, [base, add(base, [sway * 0.5, -l * 0.5, 0]), add(base, [sway, -l, 0])], [0.34, 0.2, 0.4], { seg: 5 });
  }
  s.ribbon(frame, mat(RAMP.flesh, { paint: (p) => {
    if (p.v > 1.5) p.ramp = RAMP.meat;
  } }), [add(end, [R * 0.4, -R * 0.6, 0]), add(end, [R * 0.6 + sway, -R * 0.6 - 2.4, 0.3]), add(end, [R * 0.3 + sway * 2, -R * 0.6 - 4.6, 0.2])], [1.3, 0.9, 0.3]);
}

function aimR(dir: V3): number[] {
  const y = norm(dir);
  const ref: V3 = Math.abs(y[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const x = norm(cross(y, ref));
  const z = cross(x, y);
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}

/** A whole arm: forearm + sleeve, then hand (or the stump). Returns the stump end when severed. */
export function drawArm(s: Solid, H: Mat, elbow: V3, pose: HandPose, look: ArmLook, tMs = 0): V3 | null {
  if (look.state === 'stump' || look.state === 'stump_bandaged') {
    const { end, dir, radius } = drawForearm(s, H, elbow, look, 0.6);
    drawStump(s, end, dir, look, tMs, radius);
    return end;
  }
  if (look.state === 'prosthetic' && look.prosthetic !== 'clockwork_arm') {
    // a hook: the forearm ends in a boiled-leather cup strapped on, an iron hook screwed into its cap
    const { end, dir, radius } = drawForearm(s, H, elbow, { ...look, cutAt: undefined }, 0.86);
    const M = { r: aimR(dir), t: end };
    const cup = mat(RAMP.leather, { paint: (p) => {
      leatherGrain(p, look.seed);
      if (line(p.v + 2.4, 0.4, p.px) || line(p.v - 0.6, 0.4, p.px)) {
        p.l -= 0.16;
        if (rep(p.u, 6) < 1.1) {
          p.ramp = RAMP.iron;
          p.l += 0.4;
        }
      }
      if (stitch(p, rep(p.u, 9) - 4.5, p.v, RAMP.ash, 0.6)) return;
    } });
    s.part();
    s.lathe(M, cup, [[-4.6, radius + 0.5], [-4.2, radius + 0.75], [1.6, radius + 0.45], [3.4, radius * 0.7], [4.2, 1.5], [4.5, 1.3]], { seg: 12 });
    const iron = mat(RAMP.steel, { spec: 16, paint: (p) => {
      p.l += (fbm2(p.u * 1.5, p.v * 0.7, look.seed + 3, 2) - 0.5) * 0.14;
      if (look.bloody > 0.3 && p.v > 9 && fbm2(p.u, p.v * 0.5, look.seed, 2) > 0.5) p.ramp = RAMP.driedBlood;
    } });
    s.part();
    s.lathe(M, iron, [[4.3, 1.5], [4.9, 1.7], [5.5, 1.1], [6.2, 0.7]], { seg: 8 });
    // the hook: a stem out of the cap to where a palm would be, then a curl round whatever a fist would hold
    const c = gripCentre(1.5);
    const R = 2.45;
    const hook: V3[] = [add(end, scale(dir, 5.6)), xf(H, [0, c[1] + R * Math.cos(3.6), c[2] + R * Math.sin(3.6) + 0.4])];
    for (let q = 0; q <= 9; q++) {
      const a = 3.6 - (q / 9) * 4.9;
      hook.push(xf(H, [q * 0.12, c[1] + R * Math.cos(a), c[2] + R * Math.sin(a)]));
    }
    s.tube({ r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] }, iron, hook, [0.75, 0.72, 0.7, 0.68, 0.66, 0.64, 0.6, 0.56, 0.5, 0.42, 0.3, 0.1], { seg: 6, capB: false });
    return null;
  }
  if (look.state === 'prosthetic') {
    // a clockwork arm: brass plates over rods from the elbow, the wound hand at its end
    const brassLook: ArmLook = { ...look, sleeve: 'plate', sleeveTrim: 1, chestRelic: null };
    const wrist = xf(H, WRIST);
    const full = sub(wrist, elbow);
    const L2 = len(full);
    const dir = norm(full);
    const up = norm(xfDir(H, [0, 0, 1]));
    const side = norm(cross(dir, up));
    const I: Mat = { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };
    const plate = mat(RAMP.brass, { spec: 14, paint: (p) => {
      p.l += (fbm2(p.u * 1.2, p.v * 0.6, look.seed + 3, 2) - 0.5) * 0.12;
      if (rep(p.v, 6.5) < 0.4) p.l -= 0.3;
      else if (rep(p.v, 6.5) < 0.9) p.l += 0.16;
      if (rivet(p, p.u - rep(p.u, 2.6) + 1.3, p.v - rep(p.v, 6.5) + 1.6, 0.16, RAMP.steel)) return;
    } });
    s.part();
    // two rods (radius and ulna) with a plate between them and a piston alongside
    for (const sx of [-1, 1]) s.tube(I, mat(RAMP.steel, { spec: 16 }), [add(elbow, scale(side, sx * 2.6)), add(wrist, scale(side, sx * 2.0))], 0.75, { seg: 6, capA: false });
    s.tube(I, plate, [add(elbow, scale(dir, L2 * 0.08)), add(elbow, scale(dir, L2 * 0.55))], [4.1, 3.3], { seg: 10, squash: 0.62, up, capA: false });
    s.part();
    s.tube(I, mat(RAMP.iron, { spec: 12 }), [add(add(elbow, scale(dir, L2 * 0.5)), scale(up, 1.6)), add(add(elbow, scale(dir, L2 * 0.92)), scale(up, 1.3))], 0.5, { seg: 5 });
    // a cog at the wrist and the winding key
    const G: Mat = { r: aimR(up), t: add(add(elbow, scale(dir, L2 * 0.72)), scale(up, 1.9)) };
    s.part();
    s.lathe(G, mat(RAMP.brass, { spec: 14, mask: (u) => rep(u, 1.5) < 1.0, paint: (p) => {
      if (p.w < 0.6) p.ramp = RAMP.iron;
    } }), [[0, 2.3], [0.5, 2.3], [0.55, 0.01]], { seg: 14, uScale: 2.3 });
    s.lathe(G, mat(RAMP.brass, { spec: 14 }), [[0, 1.6], [0.6, 1.6], [0.7, 0.01]], { seg: 10 });
    void brassLook;
    drawHand(s, H, pose, look);
    return null;
  }
  drawForearm(s, H, elbow, look);
  drawHand(s, H, look.state === 'mangled' ? POSE.limp : pose, look);
  return null;
}
