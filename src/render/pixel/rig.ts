// Paper-doll rig: a small 2D skeleton posed procedurally, with parts (sprites or draw callbacks) attached to
// bones. Missing (severed) bones hide their parts and every descendant's, and a stump is drawn at the joint.
// Rigs are authored facing RIGHT; enemies are rendered with `flipX`.
//
// Conventions (y down, pixels):
//   * Rest angles: 0 points down (+y), PI/2 forward (+x), PI up.
//   * A bone's `offset` is its joint position relative to the parent's joint, in REST-pose screen coordinates.
//     When the parent rotates, the offset rotates with it. Root offsets are relative to the rig origin (feet).
//   * Pose angles are deltas (radians) inherited by children. POSITIVE = FORWARD for every bone: a hanging limb
//     swings forward, an upright spine/neck/head leans forward, a forward-pointing foot/weapon tips up. (Upright
//     bones therefore turn clockwise on screen for +, hanging ones counter-clockwise; solve() handles it.)

import { PixelBuffer } from './buffer';
import { flash as flashPass, outline as outlinePass, type OutlineOptions } from './post';
import { PAL, shiftColor } from './palette';
import type { GoreLevel } from '../../data/ids';

export interface BoneDef {
  name: string;
  parent?: string;
  /** Joint position relative to the parent's joint (rest pose, screen px). */
  offset: readonly [number, number];
  len: number;
  /** Rest angle in world space (0 = down, PI = up, + = forward). */
  angle: number;
}

export interface Skeleton {
  readonly bones: readonly BoneDef[];
  readonly byName: ReadonlyMap<string, BoneDef>;
  readonly children: ReadonlyMap<string, readonly string[]>;
}

export function skeleton(bones: readonly BoneDef[]): Skeleton {
  const byName = new Map<string, BoneDef>();
  const children = new Map<string, string[]>();
  for (const b of bones) {
    if (byName.has(b.name)) throw new Error(`duplicate bone ${b.name}`);
    if (b.parent && !byName.has(b.parent)) throw new Error(`bone ${b.name}: parent ${b.parent} must come first`);
    byName.set(b.name, b);
    children.set(b.name, []);
    if (b.parent) children.get(b.parent)!.push(b.name);
  }
  return { bones, byName, children };
}

/** All descendants of a bone, including itself. */
export function subtree(sk: Skeleton, name: string): Set<string> {
  const out = new Set<string>();
  const walk = (n: string) => {
    out.add(n);
    for (const c of sk.children.get(n) ?? []) walk(c);
  };
  walk(name);
  return out;
}

export interface Pose {
  /** Root displacement in px. */
  root?: readonly [number, number];
  /** Angle deltas (radians) per bone. */
  angles?: Readonly<Record<string, number>>;
  /** Length multipliers per bone (squash/stretch, foreshortening). */
  stretch?: Readonly<Record<string, number>>;
}

export interface BoneXf {
  name: string;
  /** joint (start) */
  x0: number;
  y0: number;
  /** end */
  x1: number;
  y1: number;
  /** world angle (0 down, PI/2 forward, PI up) */
  angle: number;
  /** accumulated rotation relative to rest, counter-clockwise on screen (what a rest-authored sprite is turned by) */
  delta: number;
  len: number;
}

export const dir = (a: number): [number, number] => [Math.sin(a), Math.cos(a)];
/** Rotate a vector by a (same convention as dir: rotate([0,1], a) === dir(a)). */
export const rotate = (v: readonly [number, number], a: number): [number, number] => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [v[0] * c + v[1] * s, -v[0] * s + v[1] * c];
};

/** Forward kinematics: world transforms of every bone for a pose, with the rig origin at (ox, oy). */
export function solve(sk: Skeleton, pose: Pose, ox: number, oy: number): Record<string, BoneXf> {
  const out: Record<string, BoneXf> = {};
  const ang = pose.angles ?? {};
  const str = pose.stretch ?? {};
  const [rx, ry] = pose.root ?? [0, 0];
  for (const b of sk.bones) {
    let x0: number;
    let y0: number;
    let delta: number;
    // "+ = forward": upright bones (rest angle pointing up) turn the other way round
    const sign = Math.cos(b.angle) < -0.5 ? -1 : 1;
    const own = (ang[b.name] ?? 0) * sign;
    if (b.parent) {
      const p = out[b.parent]!;
      // a stretched parent carries its children along its own rest axis (wrist stays on a shortened arm)
      let off = b.offset;
      const ps = str[b.parent];
      if (ps !== undefined && ps !== 1) {
        const [ux, uy] = dir(sk.byName.get(b.parent)!.angle);
        const a = off[0] * ux + off[1] * uy;
        off = [off[0] + ux * a * (ps - 1), off[1] + uy * a * (ps - 1)];
      }
      const [dx, dy] = rotate(off, p.delta);
      x0 = p.x0 + dx;
      y0 = p.y0 + dy;
      delta = p.delta + own;
    } else {
      x0 = ox + b.offset[0] + rx;
      y0 = oy + b.offset[1] + ry;
      delta = own;
    }
    const angle = b.angle + delta;
    const len = b.len * (str[b.name] ?? 1);
    const [ux, uy] = dir(angle);
    out[b.name] = { name: b.name, x0, y0, x1: x0 + ux * len, y1: y0 + uy * len, angle, delta, len };
  }
  return out;
}

export interface RigContext {
  /** all bone transforms */
  xf: Record<string, BoneXf>;
  /** animation time (ms) */
  t: number;
  severed: ReadonlySet<string>;
  /** free-form per-actor state (wounds, equipment ids, variant seed...) */
  state: Readonly<Record<string, unknown>>;
  /**
   * Key-light direction in RIG space (unit vector towards the light). Screen light is upper-left; for a rig
   * rendered with flipX this is mirrored, so procedural shading stays lit from the upper-left on screen.
   */
  light: readonly [number, number];
  /** player gore setting: 'off' dresses stumps (no blood, no bone), 'reduced' keeps them dry (no drip) */
  gore: GoreLevel;
  /** where the rig origin (the floor point between the feet at rest) is in the buffer: things dropped on the floor */
  origin: readonly [number, number];
}

export interface PartSprite {
  buf: PixelBuffer;
  /** joint position inside the sprite (rest orientation) */
  pivot: readonly [number, number];
  /** extra rotation of the sprite relative to the bone (radians, same convention as poses) */
  angle?: number;
}

export interface Part {
  id: string;
  bone: string;
  /** draw order (low first) */
  z: number;
  sprite?: PartSprite | ((ctx: RigContext) => PartSprite | undefined);
  draw?: (g: PixelBuffer, b: BoneXf, ctx: RigContext) => void;
  /** extra bones whose severing also hides this part (e.g. a coat that spans both thighs) */
  dependsOn?: readonly string[];
  /** hide when this returns false (equipment toggles) */
  visible?: (ctx: RigContext) => boolean;
}

/** Draws the wound at a severed joint. `b` is the severed bone's transform (its joint is the stump). */
export type StumpFn = (g: PixelBuffer, b: BoneXf, ctx: RigContext) => void;

export interface RigDef {
  skeleton: Skeleton;
  parts: readonly Part[];
  /** Stump drawers per bone; `'*'` is the fallback. */
  stumps?: Readonly<Record<string, StumpFn>>;
  /** Stumps draw at this z (default: just above the severed limb's parent parts). */
  stumpZ?: number;
}

export interface RenderRigOptions {
  w: number;
  h: number;
  /** rig origin (between the feet) inside the buffer */
  origin: readonly [number, number];
  t?: number;
  severed?: ReadonlySet<string>;
  state?: Readonly<Record<string, unknown>>;
  /** 1px ink outline around the whole silhouette (default true) or custom options. */
  outline?: boolean | OutlineOptions;
  /**
   * Rim light from the house key light (upper-left on screen): silhouette pixels facing the light move this
   * many steps up their ramp. Default 1; 0 disables.
   */
  rimLight?: number;
  /** 0..1 dithered hit-flash toward bone white. */
  flash?: number;
  flashColor?: number;
  /** mirror to face left */
  flipX?: boolean;
  /** only draw parts on these bones (detached gibs) */
  only?: ReadonlySet<string>;
  /** player gore setting passed to parts and stumps (default 'full') */
  gore?: GoreLevel;
}

/** Bones hidden because they or an ancestor are severed. */
export function hiddenBones(sk: Skeleton, severed: ReadonlySet<string>): Set<string> {
  const hidden = new Set<string>();
  for (const s of severed) if (sk.byName.has(s)) for (const n of subtree(sk, s)) hidden.add(n);
  return hidden;
}

export function renderRig(rig: RigDef, pose: Pose, o: RenderRigOptions): PixelBuffer {
  const g = new PixelBuffer(o.w, o.h);
  drawRig(g, rig, pose, o);
  return g;
}

/** Render a rig into an existing buffer (the buffer is cleared only where the rig draws). */
export function drawRig(target: PixelBuffer, rig: RigDef, pose: Pose, o: RenderRigOptions): PixelBuffer {
  const sk = rig.skeleton;
  const severed = o.severed ?? new Set<string>();
  const xf = solve(sk, pose, o.origin[0], o.origin[1]);
  const light: readonly [number, number] = o.flipX ? [Math.SQRT1_2, -Math.SQRT1_2] : [-Math.SQRT1_2, -Math.SQRT1_2];
  const ctx: RigContext = { xf, t: o.t ?? 0, severed, state: o.state ?? {}, light, gore: o.gore ?? 'full', origin: o.origin };
  const hidden = hiddenBones(sk, severed);
  const g = new PixelBuffer(target.w, target.h);

  type Item = { z: number; run: () => void };
  const items: Item[] = [];
  for (const part of rig.parts) {
    if (o.only && !o.only.has(part.bone)) continue;
    if (!o.only && (hidden.has(part.bone) || part.dependsOn?.some((d) => hidden.has(d)))) continue;
    if (part.visible && !part.visible(ctx)) continue;
    const b = xf[part.bone];
    if (!b) throw new Error(`part ${part.id}: unknown bone ${part.bone}`);
    items.push({
      z: part.z,
      run: () => {
        if (part.sprite) {
          const s = typeof part.sprite === 'function' ? part.sprite(ctx) : part.sprite;
          if (s) g.blitRotated(s.buf, s.pivot[0], s.pivot[1], b.x0, b.y0, -(b.delta + (s.angle ?? 0)));
        }
        part.draw?.(g, b, ctx);
      },
    });
  }
  if (!o.only) {
    for (const s of severed) {
      const b = xf[s];
      if (!b) continue;
      // a stump only shows if its parent is still attached
      const parent = sk.byName.get(s)?.parent;
      if (parent && hidden.has(parent)) continue;
      const fn = rig.stumps?.[s] ?? rig.stumps?.['*'] ?? defaultStump;
      items.push({ z: rig.stumpZ ?? 50, run: () => fn(g, b, ctx) });
    }
  }
  items.sort((a, b) => a.z - b.z).forEach((it) => it.run());

  const rimSteps = o.rimLight ?? 1;
  if (rimSteps) {
    const lx = light[0] < 0 ? -1 : 1;
    const lit = g.data.slice();
    for (let y = 0; y < g.h; y++) {
      for (let x = 0; x < g.w; x++) {
        const c = lit[y * g.w + x]!;
        if (c >>> 24 === 0) continue;
        const side = x + lx < 0 || x + lx >= g.w ? 0 : lit[y * g.w + x + lx]!;
        const up = y === 0 ? 0 : lit[(y - 1) * g.w + x]!;
        if (side >>> 24 === 0 || up >>> 24 === 0) g.data[y * g.w + x] = shiftColor(c, rimSteps);
      }
    }
  }

  if (o.outline !== false) outlinePass(g, o.outline === true || o.outline === undefined ? {} : o.outline);
  if (o.flash && o.flash > 0) flashPass(g, o.flashColor ?? PAL.bone[7]!, o.flash);
  target.blit(g, 0, 0, { flipX: o.flipX });
  return target;
}

/** Gore 'off': a stump dressed in a dark wrap (no flesh, no bone, no blood). Returns true when it drew. */
export function dressedStump(g: PixelBuffer, b: BoneXf, ctx: RigContext, r = 2): boolean {
  if (ctx.gore !== 'off') return false;
  const x = Math.round(b.x0);
  const y = Math.round(b.y0);
  g.fillEllipse(x - r, y - r, 2 * r + 1, 2 * r, PAL.bone[2]!);
  g.hline(x - r + 1, x + r - 1, y - 1, PAL.bone[4]!);
  g.hline(x - r + 1, x + r - 1, y + r - 1, PAL.bone[1]!);
  return true;
}

/** Generic (living) stump: wet torn flesh ring, a white bone end, fresh blood running off it. */
export const defaultStump: StumpFn = (g, b, ctx) => {
  if (dressedStump(g, b, ctx)) return;
  const x = Math.round(b.x0);
  const y = Math.round(b.y0);
  g.fillEllipse(x - 2, y - 2, 5, 4, PAL.blood[4]!);
  g.hline(x - 2, x + 2, y + 1, PAL.blood[2]!);
  g.plot(x - 1, y - 2, PAL.blood[6]!);
  g.plot(x, y - 1, PAL.bone[7]!);
  g.plot(x + 1, y - 1, PAL.bone[5]!);
  if (ctx.gore === 'reduced') return;
  // the drip lengthens and drops at 8 fps
  const drip = 2 + (Math.floor(stepTime(ctx.t, 8) / 125) % 4);
  for (let i = 2; i < 2 + drip; i++) g.plot(x, y + i, i < 3 ? PAL.blood[5]! : PAL.blood[3]!);
  g.plot(x + 1, y + 2, PAL.blood[3]!);
};

// ---- animation ------------------------------------------------------------------------------------------------

export type Ease = (t: number) => number;
export const ease = {
  linear: (t: number) => t,
  in: (t: number) => t * t,
  out: (t: number) => 1 - (1 - t) * (1 - t),
  inOut: (t: number) => t * t * (3 - 2 * t),
  /** overshoot then settle: snappy strikes */
  outBack: (t: number) => {
    const c = 1.9;
    return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
  },
  /** hold then snap */
  snap: (t: number) => (t < 0.5 ? 0 : 1),
} satisfies Record<string, Ease>;

export interface Keyframe {
  /** 0..1 of the clip */
  at: number;
  pose: Pose;
  /** easing INTO this key from the previous one */
  ease?: Ease;
}

export interface Clip {
  duration: number;
  loop: boolean;
  keys: readonly Keyframe[];
  /** Named moments (0..1), e.g. { impact: 0.42 } so scenes can sync hits, sparks, sounds. */
  marks?: Readonly<Record<string, number>>;
  /** Quantize time to this many frames per second (pixel-art stepping). Default 12. */
  fps?: number;
}

export function lerpPose(a: Pose, b: Pose, t: number): Pose {
  const angles: Record<string, number> = {};
  const stretch: Record<string, number> = {};
  for (const k of new Set([...Object.keys(a.angles ?? {}), ...Object.keys(b.angles ?? {})])) {
    angles[k] = (a.angles?.[k] ?? 0) * (1 - t) + (b.angles?.[k] ?? 0) * t;
  }
  for (const k of new Set([...Object.keys(a.stretch ?? {}), ...Object.keys(b.stretch ?? {})])) {
    stretch[k] = (a.stretch?.[k] ?? 1) * (1 - t) + (b.stretch?.[k] ?? 1) * t;
  }
  const ar = a.root ?? [0, 0];
  const br = b.root ?? [0, 0];
  return { root: [ar[0] * (1 - t) + br[0] * t, ar[1] * (1 - t) + br[1] * t], angles, stretch };
}

/** Sum of poses (layering: base clip + procedural breathing + hit recoil). */
export function addPoses(...poses: Pose[]): Pose {
  const angles: Record<string, number> = {};
  const stretch: Record<string, number> = {};
  let rx = 0;
  let ry = 0;
  for (const p of poses) {
    for (const [k, v] of Object.entries(p.angles ?? {})) angles[k] = (angles[k] ?? 0) + v;
    for (const [k, v] of Object.entries(p.stretch ?? {})) stretch[k] = (stretch[k] ?? 1) * v;
    rx += p.root?.[0] ?? 0;
    ry += p.root?.[1] ?? 0;
  }
  return { root: [rx, ry], angles, stretch };
}

/** Clip-local progress (0..1) at time tMs, frame-stepped. */
export function clipProgress(clip: Clip, tMs: number): number {
  const d = clip.duration;
  const fps = clip.fps ?? 12;
  // wrap (loops) or clamp (one-shots) the clip-local time first, then step it to frames
  if (!clip.loop && tMs >= d) return 1;
  const local = clip.loop ? ((tMs % d) + d) % d : Math.max(0, tMs);
  const frameMs = 1000 / fps;
  // (epsilon: a time that is a whole number of frames in exact arithmetic must not floor one frame short)
  const stepped = fps > 0 ? Math.floor(local / frameMs + 1e-6) * frameMs : local;
  return Math.min(1, stepped / d);
}

/** Pose of a clip at time tMs (looping clips wrap; one-shots clamp). */
export function sampleClip(clip: Clip, tMs: number): Pose {
  const p = clipProgress(clip, tMs);
  const keys = clip.keys;
  if (keys.length === 0) return {};
  if (p <= keys[0]!.at) return keys[0]!.pose;
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i]!;
    if (p <= k.at) {
      const prev = keys[i - 1]!;
      const span = k.at - prev.at;
      const local = span > 0 ? (p - prev.at) / span : 1;
      return lerpPose(prev.pose, k.pose, (k.ease ?? ease.inOut)(local));
    }
  }
  // wrap back to the first key for loops, else hold the last
  const last = keys[keys.length - 1]!;
  if (!clip.loop) return last.pose;
  const first = keys[0]!;
  const span = 1 - last.at + first.at;
  const local = span > 0 ? (p - last.at) / span : 1;
  return lerpPose(last.pose, first.pose, (first.ease ?? ease.inOut)(local));
}

/** Smooth periodic wobble for procedural idles: amp * sin(2PI t / period + phase). */
export function osc(tMs: number, periodMs: number, amp: number, phase = 0): number {
  return amp * Math.sin((tMs / periodMs) * Math.PI * 2 + phase);
}

/** Frame-stepped time for pixel animation (avoids sub-frame jitter). */
export function stepTime(tMs: number, fps = 12): number {
  const f = 1000 / fps;
  return Math.floor(tMs / f) * f;
}

// ---- motion smears -------------------------------------------------------------------------------------------

export interface SmearOptions {
  /** bone whose segment sweeps (usually a weapon) */
  bone: string;
  /** part of the bone that smears, as distances along it */
  from: number;
  to: number;
  /** how far back in time the trail reaches (ms) */
  spanMs: number;
  /** sample spacing (ms); default 16 */
  stepMs?: number;
  /** colours: [tail, body, leading edge] */
  colors: readonly [number, number, number];
  /** rig origin inside the target buffer */
  origin: readonly [number, number];
  /** mirror like renderRig's flipX */
  flipX?: boolean;
}

/**
 * Swing smear: fills the area swept by part of a bone over the last `spanMs` of a pose function, fading toward
 * the tail with ordered dithering. Draw it under the rig (or after, only into transparent pixels).
 */
export function drawSmearTrail(g: PixelBuffer, sk: Skeleton, poseAt: (tMs: number) => Pose, tMs: number, o: SmearOptions): void {
  const step = o.stepMs ?? 16;
  const n = Math.max(2, Math.ceil(o.spanMs / step));
  const seg = (t: number): [number, number, number, number] => {
    const b = solve(sk, poseAt(t), o.origin[0], o.origin[1])[o.bone]!;
    const ux = (b.x1 - b.x0) / (b.len || 1);
    const uy = (b.y1 - b.y0) / (b.len || 1);
    let ax = b.x0 + ux * o.from;
    let bx = b.x0 + ux * o.to;
    const ay = b.y0 + uy * o.from;
    const by = b.y0 + uy * o.to;
    if (o.flipX) {
      ax = g.w - ax;
      bx = g.w - bx;
    }
    return [ax, ay, bx, by];
  };
  let prev = seg(tMs);
  for (let i = 1; i <= n; i++) {
    const cur = seg(tMs - i * step);
    const k = 1 - (i - 1) / n; // 1 at the lead .. 0 at the tail
    const quad: [number, number][] = [
      [prev[0], prev[1]],
      [prev[2], prev[3]],
      [cur[2], cur[3]],
      [cur[0], cur[1]],
    ];
    g.fillPolygon(quad, (x, y) => {
      if (g.get(x, y) >>> 24 !== 0) return 0;
      if (k < 0.55 && k * 1.8 < ditherThreshold(x, y)) return 0;
      // near the blade's outer end is the bright leading edge
      const ex = x - prev[2];
      const ey = y - prev[3];
      const nearTip = ex * ex + ey * ey < 6;
      return nearTip || k > 0.85 ? o.colors[2] : k > 0.45 ? o.colors[1] : o.colors[0];
    });
    prev = cur;
  }
}

function ditherThreshold(x: number, y: number): number {
  const m = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  return (m[((y & 3) << 2) | (x & 3)]! + 0.5) / 16;
}

// ---- inverse kinematics --------------------------------------------------------------------------------------

/**
 * Two-bone IK: returns `pose` with `upper` and `lower` (a chain: lower's parent is upper) re-angled so the end of
 * `lower` reaches `target` (rig space, same origin as solve(sk, pose, 0, 0)), or points at it when out of reach.
 * `bend` picks the elbow/knee side (+1 / -1). Used for two-handed grips, hands on wounds, reaching for a vial.
 */
export function solveTwoBoneIK(
  sk: Skeleton,
  pose: Pose,
  upper: string,
  lower: string,
  target: readonly [number, number],
  bend: 1 | -1 = 1,
): Pose {
  const xf = solve(sk, pose, 0, 0);
  const u = xf[upper];
  const l = xf[lower];
  const ub = sk.byName.get(upper);
  const lb = sk.byName.get(lower);
  if (!u || !l || !ub || !lb || lb.parent !== upper) return pose;
  const L1 = u.len;
  const L2 = l.len;
  const dx = target[0] - u.x0;
  const dy = target[1] - u.y0;
  const d = Math.max(Math.abs(L1 - L2) + 0.01, Math.min(L1 + L2 - 0.01, Math.hypot(dx, dy)));
  const toTarget = Math.atan2(dx, dy); // dir(a) = (sin a, cos a)
  const cosA = (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d);
  const A = Math.acos(Math.max(-1, Math.min(1, cosA)));
  const upperWorld = toTarget + bend * A;
  const ex = u.x0 + Math.sin(upperWorld) * L1;
  const ey = u.y0 + Math.cos(upperWorld) * L1;
  const lowerWorld = Math.atan2(target[0] - ex, target[1] - ey);
  const parentDelta = ub.parent ? xf[ub.parent]!.delta : 0;
  const signOf = (angle: number) => (Math.cos(angle) < -0.5 ? -1 : 1);
  const upperDelta = upperWorld - ub.angle;
  const ownUpper = upperDelta - parentDelta;
  const ownLower = lowerWorld - lb.angle - upperDelta;
  return { ...pose, angles: { ...(pose.angles ?? {}), [upper]: ownUpper * signOf(ub.angle), [lower]: ownLower * signOf(lb.angle) } };
}
