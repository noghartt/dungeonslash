// The Ossuary creatures' internal model: every creature is a `CreatureModel` (a rig, a table of animations that are
// pure functions of time, and the mapping from the sim's body parts to rig bones). `renderFrame` is a pure function
// of (model, FrameState): the ActorSprite adapter (actors.ts) and the gallery both go through it. DOM-free.

import type { CreaturePartId } from '../../../../data/ids';
import { PixelBuffer } from '../../../pixel/buffer';
import { drawRig, drawSmearTrail, hiddenBones, solve, stepTime, subtree, type BoneXf, type Pose, type RigDef } from '../../../pixel/rig';
import { PAL } from '../../../pixel/palette';
import type { Light } from '../../../pixel/light';

export interface FrameState {
  /** animation name (a key of `CreatureModel.anims`) */
  anim: string;
  /** ms since the animation started */
  t: number;
  /** ms since the actor was created: drives secondary motion that must not restart with each animation */
  clock: number;
  /** sim parts that are gone (severed or destroyed) */
  lost: ReadonlySet<CreaturePartId>;
  /** boss form / phase id ('' = the first form) */
  form: string;
  /** variant index (palette swaps, seeded details) */
  variant: number;
  /** 0..1 share of HP left (swarms thin out, bosses crack) */
  hp: number;
  /** which way the actor faces on screen; rigs are authored facing right */
  facing: 'left' | 'right';
  /** 0..1 dithered hit flash on top of the animation's own */
  flash?: number;
  /** the player's gore setting: 'off' dresses stumps dry, 'reduced' stops their drips (default 'full') */
  gore?: 'off' | 'reduced' | 'full';
}

export interface AnimContext extends FrameState {
  /** bones hidden by the lost parts */
  gone: ReadonlySet<string>;
}

export interface Smear {
  bone: string;
  from: number;
  to: number;
  /** ms window of the animation in which the trail shows */
  start: number;
  end: number;
  colors?: readonly [number, number, number];
}

export interface Anim {
  duration: number;
  loop?: boolean;
  /** named moments in ms (impact, release, cast, step, collapse...) */
  marks?: Readonly<Record<string, number>>;
  pose(t: number, s: AnimContext): Pose;
  /** the same motion without frame stepping (smear trails sample it) */
  smooth?(t: number, s: AnimContext): Pose;
  /** 0..1 flash at local time t */
  flash?(t: number): number;
  smear?: Smear | ((s: AnimContext) => Smear | undefined);
  /** free-form state handed to the rig parts (`ctx.state`) */
  state?(t: number, s: AnimContext): Record<string, unknown>;
  /** bones hidden during this animation in addition to the lost parts (a head that has rolled off a corpse) */
  hide?(t: number, s: AnimContext): readonly string[];
}

export interface CreatureModel {
  id: string;
  /** frame size and the rig origin (between the feet) inside it, authored facing right */
  w: number;
  h: number;
  origin: readonly [number, number];
  rig: RigDef;
  /** sim part -> the bone severed with it (parts without a bone change the drawing through `lost` only) */
  partBone: Partial<Record<CreaturePartId, string>>;
  /** the sim parts this creature can visibly lose */
  parts: readonly CreaturePartId[];
  /** parts whose loss gives a gib (`gib()` renders the bone subtree) */
  severable: readonly CreaturePartId[];
  anims: Readonly<Record<string, Anim>>;
  /** palette colours that glow (left unlit by the light map) */
  emissive: readonly number[];
  /** blood kind for the fx system */
  blood: 'fresh' | 'undead' | 'sick' | 'violet';
  /** named points in rig space for the pose of a frame (head, chest, hand, muzzle...) */
  anchors?(xf: Record<string, BoneXf>, s: AnimContext): Record<string, readonly [number, number]>;
  /** anchor name -> the bone it rides on: the anchor is gone when that bone is (a weapon tip without its arm) */
  anchorBone?: Readonly<Record<string, string>>;
  /** lights the creature carries (candle, marrow lantern, ghost eyes), in rig space relative to the anchor */
  lights?(xf: Record<string, BoneXf>, s: AnimContext): Light[];
  /** forms (boss phases) this model draws, '' first */
  forms?: readonly string[];
  variants?: number;
  /** pose used for gibs (limbs lie straight) */
  gibPose?: Pose;
  /** extra `ctx.state` for every frame */
  state?(s: AnimContext): Record<string, unknown>;
  /** horizontal step between frames on the review sheets (default 2/3 of the frame width) */
  sheetStep?: number;
  /** rank slots taken on the floor line (1 = 80 px) */
  slots: 1 | 2;
  /** body height in px (for plates above the head) */
  height: number;
}

export const NO_PARTS: ReadonlySet<CreaturePartId> = new Set();

export function frameState(anim: string, t: number, over: Partial<FrameState> = {}): FrameState {
  return { anim, t, clock: t, lost: NO_PARTS, form: '', variant: 0, hp: 1, facing: 'left', ...over };
}

export function bonesLost(m: CreatureModel, lost: ReadonlySet<CreaturePartId>): Set<string> {
  const out = new Set<string>();
  for (const p of lost) {
    const b = m.partBone[p];
    if (b) out.add(b);
  }
  return out;
}

function context(m: CreatureModel, s: FrameState): { ctx: AnimContext; severed: Set<string> } {
  const severed = bonesLost(m, s.lost);
  return { ctx: { ...s, gone: hiddenBones(m.rig.skeleton, severed) }, severed };
}

export function animOf(m: CreatureModel, name: string): Anim {
  const a = m.anims[name] ?? m.anims.idle;
  if (!a) throw new Error(`${m.id}: no animation ${name}`);
  return a;
}

/** Local time of an animation: loops wrap, one-shots clamp at their duration. */
export function localTime(a: Anim, t: number): number {
  if (a.loop) return ((t % a.duration) + a.duration) % a.duration;
  return Math.max(0, Math.min(a.duration, t));
}

export function poseOf(m: CreatureModel, s: FrameState): { pose: Pose; ctx: AnimContext; severed: Set<string>; anim: Anim; t: number } {
  const { ctx, severed } = context(m, s);
  const anim = animOf(m, s.anim);
  const t = localTime(anim, s.t);
  return { pose: anim.pose(t, ctx), ctx, severed, anim, t };
}

const SMEAR_COLORS: readonly [number, number, number] = [PAL.steel[4]!, PAL.steel[6]!, PAL.bone[7]!];

/** One frame of a creature in a `m.w` x `m.h` buffer (origin at `m.origin`, mirrored when facing left). */
export function renderFrame(m: CreatureModel, s: FrameState): PixelBuffer {
  const { pose, ctx, severed, anim, t } = poseOf(m, s);
  const flipX = s.facing === 'left';
  for (const h of anim.hide?.(t, ctx) ?? []) severed.add(h);
  const state = { ...(m.state?.(ctx) ?? {}), ...(anim.state?.(t, ctx) ?? {}), lost: s.lost, form: s.form, variant: s.variant, hp: s.hp, anim: s.anim, animT: t, hidden: severed, gore: s.gore ?? 'full' };
  const g = new PixelBuffer(m.w, m.h);
  drawRig(g, m.rig, pose, {
    w: m.w,
    h: m.h,
    origin: m.origin,
    t: s.clock,
    severed,
    state,
    flash: Math.max(anim.flash?.(t) ?? 0, s.flash ?? 0),
    flipX,
  });
  const smear = typeof anim.smear === 'function' ? anim.smear(ctx) : anim.smear;
  if (smear && t >= smear.start - 1 && t < smear.end - 1 && !ctx.gone.has(smear.bone)) {
    // only the tip's arc, sampled from the unstepped motion so the crescent is smooth, at the figure's frame time
    const ft = stepTime(t + 1, 12);
    const smooth = anim.smooth ?? anim.pose;
    drawSmearTrail(g, m.rig.skeleton, (tt) => smooth(Math.max(0, tt), ctx), ft, {
      bone: smear.bone,
      from: smear.from,
      to: smear.to,
      spanMs: 75,
      colors: smear.colors ?? SMEAR_COLORS,
      origin: m.origin,
      flipX,
    });
  }
  sinkClip(g, m.origin[1] + FLOOR_DEPTH);
  return g;
}

/** How far below the anchor row art may reach (the near foot of a figure standing in depth). */
export const FLOOR_DEPTH = 2;

/**
 * Nothing sinks into the floor: rows below `floor` are cut, and the cut edge is inked so the silhouette stays
 * closed (a blade biting the flags, a tongue lying on them).
 */
function sinkClip(g: PixelBuffer, floor: number): void {
  if (floor + 1 >= g.h) return;
  const { w, h, data } = g;
  const INK = PAL.stone[0]!;
  for (let x = 0; x < w; x++) {
    const i = (floor + 1) * w + x;
    if (data[i]! >>> 24 !== 0 && data[i + w]! >>> 24 !== 0) data[i] = INK;
  }
  for (let y = floor + 2; y < h; y++) data.fill(0, y * w, (y + 1) * w);
}

/** Bone transforms of a frame in rig space (origin 0,0; facing right). */
export function frameXf(m: CreatureModel, s: FrameState): { xf: Record<string, BoneXf>; ctx: AnimContext } {
  const { pose, ctx } = poseOf(m, s);
  return { xf: solve(m.rig.skeleton, pose, 0, 0), ctx };
}

/** Where the rig origin sits inside a rendered frame (a left-facing frame is mirrored across the buffer). */
export function rootIn(m: CreatureModel, facing: 'left' | 'right'): [number, number] {
  return [facing === 'left' ? m.w - 1 - m.origin[0] : m.origin[0], m.origin[1]];
}

/** A named anchor of a frame relative to the actor's root on screen (x mirrored when facing left). */
export function anchorOf(m: CreatureModel, s: FrameState, name: string): [number, number] {
  const { xf, ctx } = frameXf(m, s);
  const a = m.anchors?.(xf, ctx)[name] ?? [0, -m.height * 0.6];
  return [Math.round(s.facing === 'left' ? -a[0] : a[0]), Math.round(a[1])];
}

export interface Gib {
  buf: PixelBuffer;
  /** the severed joint inside `buf` */
  pivot: [number, number];
}

/**
 * The severed part as its own sprite: the bone subtree rendered alone (with its own ink outline), cropped, with
 * the joint as pivot. Facing follows the actor. Undefined for parts that have no bone.
 */
export function renderGib(m: CreatureModel, part: CreaturePartId, s: Partial<FrameState> = {}): Gib | undefined {
  const bone = m.partBone[part];
  if (!bone) return undefined;
  const sk = m.rig.skeleton;
  const pose = m.gibPose ?? {};
  const full = frameState('idle', 0, s);
  const { ctx } = context(m, { ...full, lost: NO_PARTS });
  const xf = solve(sk, pose, 0, 0);
  const j = xf[bone]!;
  const W = Math.max(m.w, m.h) * 2;
  const origin: [number, number] = [Math.round(W / 2 - j.x0), Math.round(W / 2 - j.y0)];
  const g = new PixelBuffer(W, W);
  const flipX = full.facing === 'left';
  const state = { ...(m.state?.(ctx) ?? {}), lost: NO_PARTS, form: full.form, variant: full.variant, hp: full.hp, anim: 'gib', animT: 0, hidden: new Set<string>(), gib: true };
  drawRig(g, m.rig, pose, { w: W, h: W, origin, t: 0, state, only: subtree(sk, bone), flipX, rimLight: 1 });
  const b = g.bounds();
  if (!b) return undefined;
  const px = flipX ? W - 1 - W / 2 : W / 2;
  return { buf: g.crop(b.x, b.y, b.w, b.h), pivot: [Math.round(px - b.x), Math.round(W / 2 - b.y)] };
}

/**
 * A part cut off NOW: its bone subtree in the pose and facing of the frame `s`, cropped, with the cut as pivot and
 * `from` = where that cut is relative to the actor's anchor on screen. Bones already lost are left out.
 */
export function renderGibIn(m: CreatureModel, part: CreaturePartId, s: FrameState): (Gib & { from: [number, number] }) | undefined {
  const bone = m.partBone[part];
  if (!bone) return undefined;
  const sk = m.rig.skeleton;
  const { pose, ctx, anim, t } = poseOf(m, s);
  if (ctx.gone.has(bone)) return undefined;
  const xf = solve(sk, pose, 0, 0);
  const j = xf[bone]!;
  const only = new Set([...subtree(sk, bone)].filter((b) => !ctx.gone.has(b)));
  const W = Math.max(m.w, m.h) * 2;
  const origin: [number, number] = [Math.round(W / 2 - j.x0), Math.round(W / 2 - j.y0)];
  const flipX = s.facing === 'left';
  const state = { ...(m.state?.(ctx) ?? {}), ...(anim.state?.(t, ctx) ?? {}), lost: s.lost, form: s.form, variant: s.variant, hp: s.hp, anim: 'gib', animT: 0, hidden: new Set<string>(), gib: true };
  const g = new PixelBuffer(W, W);
  drawRig(g, m.rig, pose, { w: W, h: W, origin, t: s.clock, state, only, flipX });
  const b = g.bounds();
  if (!b) return undefined;
  // the joint sits at origin + j = W / 2 (rounded); mirrored frames map x -> W - 1 - x
  const jx = origin[0] + j.x0;
  const px = flipX ? W - 1 - jx : jx;
  const py = origin[1] + j.y0;
  return { buf: g.crop(b.x, b.y, b.w, b.h), pivot: [Math.round(px - b.x), Math.round(py - b.y)], from: [Math.round(flipX ? -j.x0 : j.x0), Math.round(j.y0)] };
}
