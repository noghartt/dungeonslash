// Pose authoring helpers for the Ossuary rigs.
//
// The rig's pose angles are deltas inherited down the bone chain, which is awkward for limbs: a hand's direction
// depends on the torso lean, the shoulder and the elbow. `world()` lets a key pose state LIMB DIRECTIONS IN WORLD
// SPACE (0 = down, PI/2 = forward, PI = up, -PI/2 = back; keep them continuous across keys, e.g. 3.6 for "up and
// a little behind") and converts them to the rig's own deltas, so the same strike works for a hunched ghoul and an
// upright knight. `ground()` puts the lowest foot on the floor whatever the legs do (one leg lost, knees bent).

import { solve, type Pose, type Skeleton } from '../../../pixel/rig';

export type Angles = Readonly<Record<string, number>>;

const signOf = (restAngle: number): number => (Math.cos(restAngle) < -0.5 ? -1 : 1);

/**
 * A pose whose listed bones point in the given WORLD directions; every other bone keeps `base`'s own angle.
 * Bones are processed parent-first, so a world angle for a forearm accounts for whatever the upper arm does.
 */
export function world(sk: Skeleton, base: Pose, dirs: Angles): Pose {
  const own: Record<string, number> = { ...(base.angles ?? {}) };
  const delta: Record<string, number> = {};
  for (const b of sk.bones) {
    const pd = b.parent ? delta[b.parent]! : 0;
    const s = signOf(b.angle);
    const w = dirs[b.name];
    if (w !== undefined) own[b.name] = (w - b.angle - pd) * s;
    delta[b.name] = pd + (own[b.name] ?? 0) * s;
  }
  return { root: base.root ?? [0, 0], angles: own, stretch: base.stretch ?? {} };
}

/** Shorthand: a pose from own angles (+ = forward) for the trunk and world directions for the limbs. */
export function wpose(sk: Skeleton, trunk: Angles, limbs: Angles, root: readonly [number, number] = [0, 0], stretch?: Angles): Pose {
  return world(sk, { root, angles: trunk, stretch: stretch ?? {} }, limbs);
}

/** Layer own-angle offsets (breathing, sway, recoil) on a pose. */
export function nudge(p: Pose, angles: Angles, root: readonly [number, number] = [0, 0]): Pose {
  const out: Record<string, number> = { ...(p.angles ?? {}) };
  for (const [k, v] of Object.entries(angles)) out[k] = (out[k] ?? 0) + v;
  const r = p.root ?? [0, 0];
  return { root: [r[0] + root[0], r[1] + root[1]], angles: out, stretch: p.stretch ?? {} };
}

/**
 * Put the lowest of the `feet` bones on the floor (rig y = `floor`, default -2: the ankle height of the standard
 * humanoid). The pose's own root y is kept as a lift on top (negative = airborne). Bones in `skip` are ignored
 * (severed legs); with no foot left, `fallback` (e.g. the pelvis) is rested on the floor instead.
 */
export function ground(sk: Skeleton, p: Pose, feet: readonly string[], opts: { floor?: number; skip?: ReadonlySet<string>; fallback?: string; fallbackY?: number } = {}): Pose {
  const lift = p.root?.[1] ?? 0;
  const flat: Pose = { root: [p.root?.[0] ?? 0, 0], angles: p.angles ?? {}, stretch: p.stretch ?? {} };
  const xf = solve(sk, flat, 0, 0);
  let low = -Infinity;
  for (const f of feet) {
    if (opts.skip?.has(f)) continue;
    const b = xf[f];
    if (!b) continue;
    low = Math.max(low, b.y0, b.y1);
  }
  let target = opts.floor ?? -2;
  if (low === -Infinity) {
    const b = opts.fallback ? xf[opts.fallback] : undefined;
    if (!b) return p;
    low = b.y0;
    target = opts.fallbackY ?? -3;
  }
  return { root: [flat.root![0], Math.round(target - low) + lift], angles: flat.angles ?? {}, stretch: flat.stretch ?? {} };
}

/** Swap the own angles of two bone chains (a far arm doing the near arm's strike once the near arm is gone). */
export function swapChains(p: Pose, pairs: readonly (readonly [string, string])[]): Pose {
  const a: Record<string, number> = { ...(p.angles ?? {}) };
  for (const [x, y] of pairs) {
    const ax = a[x] ?? 0;
    a[x] = a[y] ?? 0;
    a[y] = ax;
  }
  return { root: p.root ?? [0, 0], angles: a, stretch: p.stretch ?? {} };
}
