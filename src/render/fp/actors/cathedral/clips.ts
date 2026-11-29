// Clip library of the humanoid cast (10 fps, STYLE RULES v2 §16): idle breathing loops; attacks with a held
// anticipation (2–3 frames), a smear frame, an impact held for 2 frames, follow-through and a longer recovery with
// a 1 px overshoot; casts (gather → hold → release → recover); hit recoils; a raised guard; a side-step dodge;
// dying (impact → sag → knees → topple → bounce → rest); and the dead pose.

import { over, type Clip, type Key, type Limb, type Pose } from './rig';

export interface ClipStyle {
  /** weapon hand (0 = the creature's right = screen left) */
  w: 0 | 1;
  attack: 'stab' | 'lash' | 'chop' | 'claw' | 'swing' | 'grab';
  cast: 'raise' | 'offer' | 'chant' | 'scream';
  block: 'weapon' | 'arms' | 'haft';
  /** idle stance */
  base: Pose;
  /** idle intensity (thralls twitch, priests barely move) */
  restless?: number;
}

const arms = (w: 0 | 1, weapon: Limb, off: Limb): [Limb, Limb] => (w === 0 ? [weapon, off] : [off, weapon]);
const legs = (a: Limb, b: Limb = a): [Limb, Limb] => [a, b];

export function idleClip(st: ClipStyle): Clip {
  const n = 12;
  const r = st.restless ?? 1;
  const keys: Key[] = [];
  for (let f = 0; f <= n; f++) {
    const ph = (f / n) * Math.PI * 2;
    const br = 0.5 + 0.5 * Math.sin(ph);
    const lag = 0.5 + 0.5 * Math.sin(ph - 1.1);
    const b = st.base;
    keys.push([
      f,
      over(b, {
        breath: br * 1.6 * r,
        y: -br * 0.5 * r,
        tilt: (b.tilt ?? 0) + Math.sin(ph * 0.5) * 0.03 * r,
        sway: Math.sin(ph - 1.6) * 0.8 * r,
        arm: [
          { ...(b.arm?.[0] ?? {}), a: (b.arm?.[0]?.a ?? 0.12) + lag * 0.035 * r, b: (b.arm?.[0]?.b ?? 0.15) + lag * 0.04 * r },
          { ...(b.arm?.[1] ?? {}), a: (b.arm?.[1]?.a ?? 0.12) + lag * 0.035 * r, b: (b.arm?.[1]?.b ?? 0.15) + br * 0.04 * r },
        ],
      }),
    ]);
  }
  return { n, keys, loop: true };
}

export function attackClip(st: ClipStyle): Clip {
  const b = st.base;
  const w = st.w;
  const P = (o: Pose): Pose => over(b, o);
  switch (st.attack) {
    case 'stab':
      return {
        n: 11,
        impact: 4,
        keys: [
          [0, b],
          [1, P({ turn: w === 0 ? -0.35 : 0.35, lean: w === 0 ? -0.06 : 0.06, hy: -0.5, arm: arms(w, { a: 2.3, b: -0.6, fu: 0.9, z: 1 }, { a: 0.5, b: 0.9 }) })],
          [2, P({ turn: w === 0 ? -0.5 : 0.5, lean: w === 0 ? -0.1 : 0.1, hy: -0.8, y: -1, arm: arms(w, { a: 2.6, b: -0.6, fu: 0.85, z: 1 }, { a: 0.7, b: 1.1 }), leg: legs({ a: 0.12 }) })],
          [3, P({ turn: 0.1, bow: 0.25, arm: arms(w, { a: 1.5, b: 0.5, fu: 0.85, fl: 0.9, s: 1.15 }, { a: 0.45, b: 0.6 }) })],
          [4, P({ turn: w === 0 ? 0.45 : -0.45, bow: 0.45, y: 1, arm: arms(w, { a: 0.75, b: 2.5, fu: 0.6, fl: 0.5, s: 1.45 }, { a: 0.35, b: 0.4 }), leg: legs({ a: 0.18, b: 0.15 }) })],
          [5, P({ turn: w === 0 ? 0.48 : -0.48, bow: 0.48, y: 1, arm: arms(w, { a: 0.72, b: 2.45, fu: 0.6, fl: 0.5, s: 1.45 }, { a: 0.35, b: 0.4 }), leg: legs({ a: 0.18, b: 0.15 }) })],
          [6, P({ turn: w === 0 ? 0.3 : -0.3, bow: 0.35, arm: arms(w, { a: 0.3, b: 1.0, fu: 0.9 }, { a: 0.25, b: 0.3 }) })],
          [8, P({ turn: -0.05, bow: 0.08, y: 0.5, arm: arms(w, { a: 0.1, b: 0.55 }, { a: 0.15, b: 0.25 }) })],
          [10, b],
        ],
      };
    case 'lash':
      return {
        n: 12,
        impact: 5,
        keys: [
          [0, b],
          [1, P({ turn: w === 0 ? -0.3 : 0.3, lean: w === 0 ? -0.1 : 0.1, arm: arms(w, { a: 2.2, b: -0.7, z: -1 }, { a: 0.6, b: 0.6 }) })],
          [3, P({ turn: w === 0 ? -0.55 : 0.55, lean: w === 0 ? -0.16 : 0.16, hy: -1, y: -1, arm: arms(w, { a: 2.8, b: -0.6, fu: 0.9, z: -1 }, { a: 0.8, b: 0.5 }) })],
          [4, P({ turn: 0.1, bow: 0.2, arm: arms(w, { a: 2.0, b: 0.1, fu: 0.9 }, { a: 0.5, b: 0.4 }) })],
          [5, P({ turn: w === 0 ? 0.5 : -0.5, bow: 0.4, lean: w === 0 ? 0.08 : -0.08, y: 1, arm: arms(w, { a: 0.9, b: 1.5, fu: 0.85, s: 1.2 }, { a: 0.3, b: 0.3 }), leg: legs({ a: 0.16, b: 0.12 }) })],
          [6, P({ turn: w === 0 ? 0.55 : -0.55, bow: 0.42, lean: w === 0 ? 0.1 : -0.1, y: 1, arm: arms(w, { a: 0.6, b: 1.9, fu: 0.85, s: 1.2 }, { a: 0.3, b: 0.3 }), leg: legs({ a: 0.16, b: 0.12 }) })],
          [8, P({ turn: 0.2, bow: 0.2, arm: arms(w, { a: 0.3, b: 1.2 }, { a: 0.2, b: 0.3 }) })],
          [11, b],
        ],
      };
    case 'chop':
      // two-handed headsman's swing: gather, wind up over the right shoulder (held), sweep across, bite, recover
      return {
        n: 13,
        impact: 6,
        keys: [
          [0, b],
          [1, P({ turn: -0.15, twoHand: 12, arm: [{ a: 0.7, b: 1.5, fu: 0.8 }, { fu: 0.9 }] })],
          [2, P({ turn: -0.4, lean: -0.06, twoHand: 9, arm: [{ a: 2.0, b: -0.25, fu: 0.85, z: -1 }, { fu: 0.9, z: -1 }] })],
          [3, P({ turn: -0.65, lean: -0.1, hy: -1, y: -1, tilt: -0.06, twoHand: 7, arm: [{ a: 2.25, b: -0.5, fu: 0.9, z: -1 }, { fu: 0.9, z: -1 }], leg: [{ a: 0.14 }, { a: 0.1 }] })],
          [4, P({ turn: -0.7, lean: -0.12, hy: -1, y: -1, tilt: -0.07, twoHand: 7, arm: [{ a: 2.32, b: -0.5, fu: 0.9, z: -1 }, { fu: 0.9, z: -1 }], leg: [{ a: 0.14 }, { a: 0.1 }] })],
          [5, P({ turn: 0.15, bow: 0.2, twoHand: 12, arm: [{ a: 1.3, b: 2.3, s: 1.1 }, {}] })],
          [6, P({ turn: 0.55, bow: 0.3, lean: 0.1, y: 1, twoHand: 16, arm: [{ a: 0.55, b: 1.9, fu: 0.85 }, {}], leg: [{ a: 0.1 }, { a: 0.22, b: 0.15 }] })],
          [7, P({ turn: 0.58, bow: 0.32, lean: 0.11, y: 1, twoHand: 16, arm: [{ a: 0.55, b: 1.95, fu: 0.85 }, {}], leg: [{ a: 0.1 }, { a: 0.22, b: 0.15 }] })],
          [9, P({ turn: 0.3, bow: 0.2, twoHand: 14, arm: [{ a: 0.35, b: 1.3 }, {}] })],
          [11, P({ turn: 0.1, arm: [{ a: 0.25, b: 0.6 }, { a: 0.3, b: 0.2 }] })],
          [12, b],
        ],
      };
    case 'claw':
      return {
        n: 12,
        impact: 4,
        keys: [
          [0, b],
          [1, P({ bow: 0.1, jaw: 0.4, arm: [{ a: 1.9, b: -0.4, z: 1 }, { a: 1.7, b: -0.4, z: 1 }] })],
          [2, P({ bow: 0.05, jaw: 0.7, hy: -1, y: -1, arm: [{ a: 2.4, b: -0.5, fu: 0.9 }, { a: 2.2, b: -0.5, fu: 0.9 }] })],
          [3, P({ bow: 0.35, jaw: 0.9, turn: 0.3, arm: [{ a: 1.4, b: 0.8, s: 1.2 }, { a: 2.3, b: -0.4 }] })],
          [4, P({ bow: 0.5, jaw: 1, turn: 0.5, y: 1, arm: [{ a: 0.6, b: 1.6, fu: 0.8, s: 1.35 }, { a: 1.9, b: 0.9 }] })],
          [5, P({ bow: 0.5, jaw: 1, turn: -0.4, y: 1, arm: [{ a: 0.5, b: 1.7, fu: 0.8, s: 1.3 }, { a: 0.6, b: 1.6, fu: 0.8, s: 1.35 }] })],
          [6, P({ bow: 0.45, jaw: 0.8, turn: -0.5, arm: [{ a: 0.5, b: 1.6 }, { a: 0.4, b: 1.9, s: 1.3 }] })],
          [8, P({ bow: 0.2, jaw: 0.3, arm: [{ a: 0.4, b: 0.8 }, { a: 0.35, b: 0.9 }] })],
          [11, b],
        ],
      };
    case 'swing':
      return {
        n: 12,
        impact: 5,
        keys: [
          [0, b],
          [2, P({ turn: w === 0 ? -0.4 : 0.4, lean: w === 0 ? -0.08 : 0.08, arm: arms(w, { a: 1.9, b: -0.2, z: -1 }, { a: 0.3, b: 0.9 }) })],
          [3, P({ turn: w === 0 ? -0.5 : 0.5, lean: w === 0 ? -0.1 : 0.1, hy: -1, arm: arms(w, { a: 2.3, b: -0.3, z: -1 }, { a: 0.3, b: 1.0 }) })],
          [4, P({ turn: 0, bow: 0.15, arm: arms(w, { a: 1.3, b: -0.1 }, { a: 0.3, b: 0.8 }) })],
          [5, P({ turn: w === 0 ? 0.45 : -0.45, bow: 0.3, y: 1, arm: arms(w, { a: 0.6, b: 1.3, fu: 0.8, s: 1.2 }, { a: 0.3, b: 0.7 }) })],
          [6, P({ turn: w === 0 ? 0.5 : -0.5, bow: 0.3, y: 1, arm: arms(w, { a: 0.9, b: 2.4, fu: 0.85 }, { a: 0.3, b: 0.7 }) })],
          [8, P({ turn: 0.1, arm: arms(w, { a: 0.4, b: 0.9 }, { a: 0.2, b: 0.5 }) })],
          [11, b],
        ],
      };
    case 'grab':
    default:
      return {
        n: 11,
        impact: 4,
        keys: [
          [0, b],
          [2, P({ bow: 0.1, hy: -1, jaw: 0.5, arm: [{ a: 1.5, b: 0.3 }, { a: 1.5, b: 0.3 }] })],
          [4, P({ bow: 0.55, y: 2, jaw: 1, arm: [{ a: 0.6, b: 1.1, fu: 0.7, fl: 0.6, s: 1.4 }, { a: 0.6, b: 1.1, fu: 0.7, fl: 0.6, s: 1.4 }] })],
          [5, P({ bow: 0.6, y: 2, jaw: 1, arm: [{ a: 0.58, b: 1.15, fu: 0.7, fl: 0.6, s: 1.4 }, { a: 0.58, b: 1.15, fu: 0.7, fl: 0.6, s: 1.4 }] })],
          [7, P({ bow: 0.3, jaw: 0.4, arm: [{ a: 0.4, b: 0.5 }, { a: 0.4, b: 0.5 }] })],
          [10, b],
        ],
      };
  }
}

export function castClip(st: ClipStyle): Clip {
  const b = st.base;
  const w = st.w;
  const P = (o: Pose): Pose => over(b, o);
  switch (st.cast) {
    case 'raise':
      // one hand climbs above the head gathering light, then thrusts it at the viewer
      return {
        n: 12,
        impact: 7,
        keys: [
          [0, b],
          [2, P({ hy: -0.5, arm: arms(w, { a: 1.2, b: 1.2 }, { a: 0.6, b: 1.4 }) })],
          [4, P({ hy: -1.5, tilt: -0.05, y: -1, arm: arms(w, { a: 2.6, b: -0.4, fu: 0.95 }, { a: 0.7, b: 1.3 }) })],
          [6, P({ hy: -1.8, tilt: -0.07, y: -1, arm: arms(w, { a: 2.75, b: -0.35, fu: 0.95 }, { a: 0.75, b: 1.3 }) })],
          [7, P({ bow: 0.35, y: 1, arm: arms(w, { a: 0.9, b: -0.2, fu: 0.6, fl: 0.5, s: 1.45 }, { a: 0.4, b: 0.8 }) })],
          [8, P({ bow: 0.38, y: 1, arm: arms(w, { a: 0.85, b: -0.2, fu: 0.6, fl: 0.5, s: 1.45 }, { a: 0.4, b: 0.8 }) })],
          [11, b],
        ],
      };
    case 'offer':
      // both hands cup a gathering orb before the chest, then lift it out toward the viewer
      return {
        n: 12,
        impact: 7,
        keys: [
          [0, b],
          [2, P({ nod: 0.4, arm: [{ a: 0.55, b: 1.55 }, { a: 0.55, b: 1.55 }] })],
          [5, P({ nod: 0.5, breath: 1.5, arm: [{ a: 0.65, b: 1.65 }, { a: 0.65, b: 1.65 }] })],
          [7, P({ nod: -0.2, hy: -1, bow: 0.25, arm: [{ a: 1.0, b: 2.7, fl: 0.7, s: 1.25 }, { a: 1.0, b: 2.7, fl: 0.7, s: 1.25 }] })],
          [8, P({ nod: -0.2, hy: -1, bow: 0.28, arm: [{ a: 1.05, b: 2.8, fl: 0.65, s: 1.3 }, { a: 1.05, b: 2.8, fl: 0.65, s: 1.3 }] })],
          [11, b],
        ],
      };
    case 'scream':
      return {
        n: 11,
        impact: 4,
        keys: [
          [0, b],
          [2, P({ nod: 0.5, bow: 0.3, arm: [{ a: 0.5, b: 1.6, fu: 0.85 }, { a: 0.5, b: 1.6, fu: 0.85 }] })],
          [4, P({ nod: -0.6, hy: -2, y: -1, jaw: 1, tilt: 0.06, arm: [{ a: 2.3, b: -0.35 }, { a: 2.2, b: -0.3 }] })],
          [6, P({ nod: -0.6, hy: -2, y: -1, jaw: 1, tilt: -0.06, arm: [{ a: 2.4, b: -0.35 }, { a: 2.3, b: -0.3 }] })],
          [10, b],
        ],
      };
    case 'chant':
    default:
      return {
        n: 12,
        impact: 6,
        keys: [
          [0, b],
          [2, P({ nod: 0.3, arm: [{ a: 0.6, b: 1.9 }, { a: 0.6, b: 1.9 }] })],
          [4, P({ nod: -0.3, hy: -1, jaw: 0.5, arm: [{ a: 2.3, b: -0.6 }, { a: 2.3, b: -0.6 }] })],
          [6, P({ nod: -0.4, hy: -1.2, jaw: 0.7, y: -1, arm: [{ a: 2.5, b: -0.55 }, { a: 2.5, b: -0.55 }] })],
          [8, P({ nod: -0.3, hy: -1, jaw: 0.5, arm: [{ a: 2.4, b: -0.5 }, { a: 2.4, b: -0.5 }] })],
          [11, b],
        ],
      };
  }
}

export function hitClip(st: ClipStyle): Clip {
  const b = st.base;
  const P = (o: Pose): Pose => over(b, o);
  return {
    n: 7,
    keys: [
      [0, P({ x: 3, y: -1, lean: 0.12, tilt: 0.25, nod: -0.5, jaw: 0.6, hy: -1, arm: [{ a: 0.6, b: 0.6 }, { a: 0.7, b: 0.5 }] })],
      [1, P({ x: 2.5, lean: 0.1, tilt: 0.2, nod: -0.3, jaw: 0.5, arm: [{ a: 0.5, b: 0.6 }, { a: 0.6, b: 0.5 }] })],
      [3, P({ x: 1, lean: 0.03, tilt: 0.05, jaw: 0.2 })],
      [4, P({ x: -0.5, lean: -0.02 })],
      [6, b],
    ],
  };
}

export function blockClip(st: ClipStyle): Clip {
  const b = st.base;
  const w = st.w;
  const P = (o: Pose): Pose => over(b, o);
  const guard: Pose =
    st.block === 'arms'
      ? P({ bow: 0.3, nod: 0.5, y: 1, arm: [{ a: 1.25, b: 2.95, fl: 0.9, s: 1.15 }, { a: 1.2, b: 2.95, fl: 0.9, s: 1.15 }], leg: legs({ a: 0.2, b: 0.2 }) })
      : st.block === 'haft'
        ? P({ bow: 0.2, y: 1, arm: [{ a: 1.1, b: 2.5, s: 1.1 }, { a: 1.1, b: 2.5, s: 1.1 }], leg: legs({ a: 0.2, b: 0.2 }) })
        : P({ bow: 0.25, nod: 0.3, y: 1, turn: w === 0 ? 0.2 : -0.2, arm: arms(w, { a: 1.4, b: 2.95, s: 1.1 }, { a: 0.6, b: 1.9 }), leg: legs({ a: 0.2, b: 0.2 }) });
  // a held guard that breathes (loops while the creature defends)
  return {
    n: 8,
    loop: true,
    keys: [
      [0, guard],
      [4, over(guard, { y: (guard.y ?? 0) + 0.6, breath: 1 })],
      [8, guard],
    ],
  };
}

export function dodgeClip(st: ClipStyle, side: -1 | 1 = -1): Clip {
  const b = st.base;
  const P = (o: Pose): Pose => over(b, o);
  const dx = side * 26;
  return {
    n: 8,
    keys: [
      [0, P({ y: 1, bow: 0.15, leg: legs({ a: 0.2, b: 0.25 }) })],
      [1, P({ x: dx * 0.55, y: -3, air: false, lean: side * 0.28, tilt: side * 0.15, arm: [{ a: 0.8, b: 0.6 }, { a: 0.7, b: 0.6 }], leg: [{ a: 0.3, b: 0.2 }, { a: 0.1, b: -0.1 }] })],
      [2, P({ x: dx, y: -1, lean: side * 0.22, tilt: side * 0.1, arm: [{ a: 0.6, b: 0.5 }, { a: 0.6, b: 0.5 }], leg: legs({ a: 0.22, b: 0.25 }) })],
      [4, P({ x: dx, y: 1, lean: side * 0.1, bow: 0.15, leg: legs({ a: 0.2, b: 0.2 }) })],
      [6, P({ x: dx * 0.3, lean: -side * 0.02 })],
      [7, b],
    ],
  };
}

/** Dying: impact → sag → knees → topple (to screen right) → bounce → rest (frame 11 = the dead pose). */
export function dyingClip(st: ClipStyle): Clip {
  const b = st.base;
  const P = (o: Pose): Pose => over(b, o);
  const kneel = legs({ a: 0.25, b: 0.1, fu: 0.85, fl: 0.2 });
  return {
    n: 12,
    keys: [
      [0, P({ x: 3, lean: 0.12, tilt: 0.3, nod: -0.6, jaw: 0.8, hy: -1, arm: [{ a: 0.7, b: 0.4 }, { a: 0.8, b: 0.3 }] })],
      [1, P({ x: 2, lean: 0.05, tilt: 0.2, nod: -0.2, jaw: 0.6, arm: [{ a: 0.4, b: 0.2 }, { a: 0.5, b: 0.2 }] })],
      [2, P({ bow: 0.3, nod: 0.6, jaw: 0.4, tilt: -0.1, arm: [{ a: 0.2, b: 0.1 }, { a: 0.25, b: 0.1 }], leg: legs({ a: 0.25, b: 0.35, fl: 0.75 }) })],
      [4, P({ bow: 0.45, nod: 0.8, jaw: 0.5, tilt: -0.15, arm: [{ a: 0.15, b: 0.05 }, { a: 0.2, b: 0.05 }], leg: kneel })],
      [5, P({ bow: 0.4, nod: 0.7, jaw: 0.5, fall: 0.35, arm: [{ a: 0.2, b: 0 }, { a: 0.5, b: 0 }], leg: kneel })],
      [6, P({ bow: 0.3, nod: 0.4, jaw: 0.6, fall: 0.85, arm: [{ a: 0.4, b: 0 }, { a: 0.9, b: 0.1 }], leg: kneel })],
      [7, P({ bow: 0.2, nod: 0.2, jaw: 0.7, fall: 1.45, arm: [{ a: 0.7, b: 0.1 }, { a: 1.4, b: 0.2 }], leg: legs({ a: 0.25, b: 0.4, fu: 0.9, fl: 0.6 }) })],
      [8, P({ bow: 0.15, nod: 0.1, jaw: 0.6, fall: 1.36, arm: [{ a: 0.8, b: 0.2 }, { a: 1.5, b: 0.3 }], leg: legs({ a: 0.3, b: 0.35, fu: 0.9, fl: 0.7 }) })],
      [9, deadPose(st)],
      [11, deadPose(st)],
    ],
  };
}

/** The corpse: lying across the view (rotated to the floor), limbs flung. */
export function deadPose(st: ClipStyle): Pose {
  return over(st.base, {
    fall: Math.PI / 2,
    bow: 0.1,
    nod: -0.2,
    jaw: 0.7,
    tilt: 0.25,
    arm: [{ a: 0.25, b: 0.3 }, { a: 0.7, b: 0.6, fu: 0.75 }],
    leg: [{ a: 0.08, b: -0.1 }, { a: 0.28, b: 0.45, fl: 0.85 }],
  });
}

export function deadClip(st: ClipStyle): Clip {
  return { n: 1, keys: [[0, deadPose(st)]] };
}

/** The standard humanoid clip set for a style. */
export function humanClips(st: ClipStyle): Record<'idle' | 'attack' | 'cast' | 'hit' | 'block' | 'dodge' | 'dying' | 'dead', Clip> {
  return {
    idle: idleClip(st),
    attack: attackClip(st),
    cast: castClip(st),
    hit: hitClip(st),
    block: blockClip(st),
    dodge: dodgeClip(st),
    dying: dyingClip(st),
    dead: deadClip(st),
  };
}
