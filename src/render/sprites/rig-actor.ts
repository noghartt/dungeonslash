// RigActor: the reusable ActorSprite implementation on top of the toolkit's paper-doll rig (src/render/pixel/rig.ts).
// A creature supplies a RigDef, one clip per animation it implements, how sim part ids map to bones, attach points
// and its emissive colours; RigActor does timing, events, fallbacks, caching, flipping, severing, gibs and masks.
//
//   export const actors = { ghoul: (opts) => new RigActor(GHOUL_DEF, opts) };

import { PixelBuffer } from '../pixel/buffer';
import type { Light } from '../pixel/light';
import { renderRig, solve, subtree, type BoneXf, type Pose, type RigDef } from '../pixel/rig';
import type { CreatureId, CreaturePartId, StatusId } from '../../data/ids';
import {
  ACTOR_ANIMS,
  ANIM_FALLBACK,
  type ActorAnim,
  type ActorCondition,
  type ActorEvent,
  type ActorFrame,
  type ActorOptions,
  type ActorSprite,
  type AnimTiming,
  type AttachPoint,
  type BloodKind,
  type DrawOptions,
  type GibSprite,
  type PartVisual,
  type PlayOptions,
} from './types';

/** One animation of a rig actor. */
export interface RigClip {
  /** pose at clip time t (ms since play); use sampleClip(clip, t) or a procedural function of t */
  pose: (tMs: number, actor: RigActorState) => Pose;
  timing: AnimTiming;
  /** dithered hit-flash amount at t (0..1) */
  flash?: (tMs: number) => number;
  /** draw extras into the (unflipped) frame after the rig: smears, muzzle smoke. origin = anchor in buf */
  overlay?: (buf: PixelBuffer, tMs: number, origin: readonly [number, number], actor: RigActorState) => void;
  /**
   * Whole-figure travel from the anchor (unflipped px) that may go far beyond the canvas, e.g. a corpse dragged
   * off the stage: it moves the frame's anchor, attach points, lights and gibs instead of the pose's root.
   */
  travel?: (tMs: number, actor: RigActorState) => readonly [number, number];
}

/** Where a bone point is (anchor-relative, facing applied): `along` px from the joint (default: the end), `side` across. */
export type BonePoint = (bone: string, along?: number, side?: number) => readonly [number, number] | undefined;

/** Where an attach point sits: on a bone, `along` px from its joint (negative = back from its end; absent = the end), `side` px across (+ = the bone's forward side). */
export interface BoneAnchor {
  bone: string;
  along?: number;
  side?: number;
}

/** What RigActor passes to parts through RigContext.state (and to clips). */
export interface RigActorState {
  parts: Readonly<Partial<Record<CreaturePartId, PartVisual>>>;
  statuses: readonly StatusId[];
  condition: Readonly<ActorCondition>;
  seed: number;
  variant?: string;
  elite: boolean;
  phase: number;
  /** current clip time in ms (for procedural details) */
  t: number;
  /** the animation being played (after fallbacks), e.g. to swap a held item while drinking */
  anim: ActorAnim;
  /** `PlayOptions.variant` of the current play() (e.g. 'dragged' for the hero's dead pose) */
  playVariant?: string;
  /** share of max HP left, 0..1 (setHealth; RigActor starts at 1; read as `health ?? 1`) */
  health?: number;
}

export interface RigActorDef {
  id: CreatureId | 'hero';
  rig: RigDef;
  /** frame buffer size and the anchor (feet) inside it, unflipped */
  size: { w: number; h: number; origin: readonly [number, number] };
  height: number;
  ranks: 1 | 2;
  /** authored facing of the art (rigs are drawn facing right); enemies set 'left' */
  facing: 'left' | 'right';
  clips: Partial<Record<ActorAnim, RigClip>>;
  /** sim part id -> the bone whose subtree is that part (severing hides it; detach renders it) */
  partBones: Partial<Record<CreaturePartId, string>>;
  attach: Partial<Record<AttachPoint, BoneAnchor>>;
  emissive: readonly number[];
  blood: BloodKind;
  /** lights carried (lantern, eyes), given attach() for placement and `bone` for any (attached) bone point */
  lights?: (attach: (p: AttachPoint) => readonly [number, number] | undefined, actor: RigActorState, bone: BonePoint) => Light[];
  placeholder?: boolean;
}

const FRAME_SLICE = 1000 / 24;

export class RigActor implements ActorSprite {
  readonly id: CreatureId | 'hero';
  readonly size: { w: number; h: number };
  readonly height: number;
  readonly ranks: 1 | 2;
  readonly facing: 'left' | 'right';
  readonly placeholder?: boolean;
  readonly anims: readonly ActorAnim[];

  private def: RigActorDef;
  private current: ActorAnim = 'idle';
  private resolved: ActorAnim = 'idle';
  private t = 0;
  private speed = 1;
  private loopOverride: boolean | undefined;
  private once: ((e: ActorEvent) => void) | undefined;
  private listeners = new Set<(e: ActorEvent) => void>();
  private st: RigActorState;
  private severed = new Set<string>();
  private version = 0;
  private cache: { key: string; frame: ActorFrame } | undefined;
  private playToken = 0;

  constructor(def: RigActorDef, opts: ActorOptions = {}) {
    this.def = def;
    this.id = def.id;
    this.size = { w: def.size.w, h: def.size.h };
    this.height = def.height;
    this.ranks = def.ranks;
    this.facing = opts.facing ?? def.facing;
    this.placeholder = def.placeholder;
    this.anims = ACTOR_ANIMS.filter((a) => def.clips[a]);
    if (!def.clips.idle) throw new Error(`actor ${def.id}: an idle clip is required`);
    this.st = { parts: {}, statuses: [], condition: {}, seed: opts.seed ?? 0, variant: opts.variant, elite: !!opts.elite, phase: opts.phase ?? 0, t: 0, anim: 'idle', health: 1 };
    this.play('idle');
  }

  get anim(): ActorAnim {
    return this.current;
  }

  get time(): number {
    return this.t;
  }

  /** the anim actually played after fallbacks */
  get playing(): ActorAnim {
    return this.resolved;
  }

  private resolve(anim: ActorAnim): ActorAnim {
    if (this.def.clips[anim]) return anim;
    for (const a of ANIM_FALLBACK[anim]) if (this.def.clips[a]) return a;
    return 'idle';
  }

  private clip(): RigClip {
    return this.def.clips[this.resolved]!;
  }

  timing(anim: ActorAnim): AnimTiming {
    return this.def.clips[this.resolve(anim)]!.timing;
  }

  play(anim: ActorAnim, opts: PlayOptions = {}): void {
    this.playToken++;
    this.current = anim;
    this.resolved = this.resolve(anim);
    this.t = 0;
    this.speed = opts.speed ?? 1;
    this.loopOverride = opts.loop;
    this.once = opts.onEvent;
    this.st = { ...this.st, anim: this.resolved, playVariant: opts.variant };
  }

  onEvent(fn: (e: ActorEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(type: ActorEvent['type']): void {
    const e: ActorEvent = { type, anim: this.current, t: this.t };
    this.once?.(e);
    for (const fn of this.listeners) fn(e);
  }

  private looping(): boolean {
    return this.loopOverride ?? this.clip().timing.loop;
  }

  /**
   * Advance by dtMs of wall time; each clip consumes it at its own play speed. Moments fire at their exact time, in
   * chronological order (release before impact when they coincide), with `this.time` set to the moment; if a
   * callback starts another animation, the rest of the wall time goes to that one (at its speed). One-shots end on
   * their last pose, fire `done`, then return to idle (death -> dead; a one-shot dead rests) unless a done-listener
   * chained something else. Speed 0 freezes the clip.
   */
  update(dtMs: number): void {
    let wall = dtMs;
    // guard against pathological loops (zero-length clips, listeners replaying forever)
    for (let guard = 0; wall > 0 && guard < 64; guard++) {
      const token = this.playToken;
      const speed = this.speed;
      if (!(speed > 0)) return;
      const tm = this.clip().timing;
      const d = Math.max(1, tm.duration);
      const loop = this.looping();
      // a one-shot `dead` (e.g. a corpse dragged away) rests on its last pose once it has ended
      if (!loop && this.current === 'dead' && this.t >= d) return;
      const before = this.t;
      const after = before + wall * speed;
      const wallAt = (clipT: number) => wall - (clipT - before) / speed;
      // moments inside (before, after], in time order
      const moments: { at: number; type: 'release' | 'impact' }[] = [];
      const firstCycle = Math.floor(before / d);
      const lastCycle = loop ? Math.floor(after / d) : 0;
      for (let c = firstCycle; c <= lastCycle; c++) {
        for (const type of ['release', 'impact'] as const) {
          const m = tm[type];
          if (m === undefined) continue;
          const at = c * d + m * d;
          if (at > before && at <= (loop ? after : Math.min(after, d))) moments.push({ at, type });
        }
      }
      moments.sort((a, b) => a.at - b.at || (a.type === 'release' ? -1 : 1));
      let chained = false;
      for (const m of moments) {
        this.t = m.at;
        this.emit(m.type);
        if (token !== this.playToken) {
          wall = wallAt(m.at);
          chained = true;
          break;
        }
      }
      if (chained) continue;
      if (!loop && after >= d) {
        this.t = d;
        const wasDeath = this.current === 'death';
        // a boss's transform ends in its next phase (listeners already see it)
        if (this.current === 'transform') this.setPhase(this.st.phase + 1);
        this.emit('done');
        if (token === this.playToken) {
          if (this.current === 'dead') return; // rests
          this.play(wasDeath ? 'dead' : 'idle');
        }
        wall = wallAt(d);
        continue;
      }
      this.t = after;
      return;
    }
  }

  /** Clip-local time (looping clips wrap, one-shots clamp to their end), snapped to the frame slice: what everything samples. */
  private localT(): number {
    const d = Math.max(1, this.clip().timing.duration);
    if (!this.looping() && this.t >= d) return d; // a finished one-shot shows its exact last pose
    const t = this.looping() ? this.t % d : this.t;
    return Math.floor(t / FRAME_SLICE + 1e-6) * FRAME_SLICE;
  }

  private stateAt(t: number): RigActorState {
    return { ...this.st, t };
  }

  private pose(): Pose {
    const t = this.localT();
    return this.clip().pose(t, this.stateAt(t));
  }

  private flipFor(opts?: { flip?: boolean }): boolean {
    return opts?.flip ?? this.facing === 'left';
  }

  frame(opts?: { flip?: boolean }): ActorFrame {
    const flip = this.flipFor(opts);
    const t = this.localT();
    const key = `${this.resolved}|${t}|${this.version}|${flip}|${this.st.playVariant ?? ''}|${this.looping()}`;
    if (this.cache?.key === key) return this.cache.frame;
    const { w, h, origin } = this.def.size;
    const clip = this.clip();
    const state = this.stateAt(t);
    // render facing the right way round so shading and rim keep the screen light upper-left
    let buf = renderRig(this.def.rig, clip.pose(t, state), {
      w,
      h,
      origin,
      t,
      severed: this.severed,
      state: state as unknown as Record<string, unknown>,
      flash: clip.flash?.(t),
      flipX: flip,
      gore: this.st.condition.gore,
    });
    if (clip.overlay) {
      // overlays are authored in the unflipped frame: mirror once to draw them, once back
      const raw = flip ? new PixelBuffer(w, h).blit(buf, 0, 0, { flipX: true }) : buf;
      clip.overlay(raw, t, origin, state);
      buf = flip ? new PixelBuffer(w, h).blit(raw, 0, 0, { flipX: true }) : raw;
    }
    const [tx, ty] = clip.travel?.(t, state) ?? [0, 0];
    const anchor: [number, number] = flip ? [w - 1 - origin[0] + tx, origin[1] - ty] : [origin[0] - tx, origin[1] - ty];
    const frame: ActorFrame = { buf, anchor, emissive: this.def.emissive };
    this.cache = { key, frame };
    return frame;
  }

  /** the current clip's whole-figure travel (unflipped) */
  private travel(): readonly [number, number] {
    const t = this.localT();
    return this.clip().travel?.(t, this.stateAt(t)) ?? [0, 0];
  }

  draw(target: PixelBuffer, x: number, y: number, opts: DrawOptions = {}): void {
    const f = this.frame({ flip: opts.flip });
    const ox = Math.round(x - f.anchor[0]);
    const oy = Math.round(y - f.anchor[1]);
    const glow = new Set(f.emissive);
    const { buf } = f;
    for (let j = 0; j < buf.h; j++) {
      const ty = oy + j;
      if (ty < 0 || ty >= target.h) continue;
      for (let i = 0; i < buf.w; i++) {
        const tx = ox + i;
        if (tx < 0 || tx >= target.w) continue;
        const c = buf.data[j * buf.w + i]!;
        if (c >>> 24 === 0) continue;
        const k = ty * target.w + tx;
        target.data[k] = c;
        if (opts.emissive) opts.emissive[k] = glow.has(c) ? 1 : 0;
        if (opts.occlusion) opts.occlusion[k] = 1;
      }
    }
  }

  private xf(): Record<string, BoneXf> {
    return solve(this.def.rig.skeleton, this.pose(), 0, 0);
  }

  attach(point: AttachPoint, opts?: { flip?: boolean }): readonly [number, number] | undefined {
    if (point === 'anchor') return [0, 0];
    const partBone = this.def.partBones[point as CreaturePartId];
    const a = this.def.attach[point] ?? (partBone ? { bone: partBone } : undefined);
    if (!a) return undefined;
    // along: px from the joint; negative: px back from the end; absent: the middle of a part bone / the bone's end
    const along = a.along === undefined ? (this.def.attach[point] ? undefined : 'mid') : a.along;
    return this.bonePoint(a.bone, along, a.side, opts);
  }

  /** A point on a still-attached bone, anchor-relative with facing and travel applied. */
  private bonePoint(bone: string, along: number | 'mid' | undefined, side = 0, opts?: { flip?: boolean }): readonly [number, number] | undefined {
    if (this.hidden().has(bone)) return undefined;
    const b = this.xf()[bone];
    if (!b) return undefined;
    const dist = along === undefined ? b.len : along === 'mid' ? b.len / 2 : along < 0 ? b.len + along : along;
    const ux = (b.x1 - b.x0) / (b.len || 1);
    const uy = (b.y1 - b.y0) / (b.len || 1);
    const [tx, ty] = this.travel();
    const x = b.x0 + ux * dist + uy * side + tx;
    const y = b.y0 + uy * dist - ux * side + ty;
    return this.flipFor(opts) ? [-x, y] : [x, y];
  }

  lights(x: number, y: number, opts?: { flip?: boolean }): Light[] {
    if (!this.def.lights) return [];
    const at = (p: readonly [number, number] | undefined): [number, number] | undefined => (p ? [x + p[0], y + p[1]] : undefined);
    return this.def.lights(
      (p) => at(this.attach(p, opts)),
      this.stateAt(this.localT()),
      (bone, along, side) => at(this.bonePoint(bone, along, side, opts)),
    );
  }

  private hidden(): Set<string> {
    const out = new Set<string>();
    for (const s of this.severed) for (const n of subtree(this.def.rig.skeleton, s)) out.add(n);
    return out;
  }

  setParts(parts: Partial<Record<CreaturePartId, PartVisual>>): void {
    const next = { ...this.st.parts, ...parts };
    this.st = { ...this.st, parts: next };
    this.severed = new Set();
    for (const [part, v] of Object.entries(next) as [CreaturePartId, PartVisual][]) {
      const bone = this.def.partBones[part];
      if (bone && v === 'severed') this.severed.add(bone);
    }
    this.version++;
  }

  detach(part: CreaturePartId): GibSprite | undefined {
    const bone = this.def.partBones[part];
    const hidden = this.hidden();
    if (!bone || hidden.has(bone)) return undefined;
    const pose = this.pose();
    const t = this.localT();
    const xf = solve(this.def.rig.skeleton, pose, 0, 0);
    const j = xf[bone]!;
    const S = 2 * Math.max(this.def.size.w, this.def.size.h);
    const origin: [number, number] = [S / 2 - j.x0, S / 2 - j.y0];
    const flip = this.flipFor();
    // only what is still attached comes off (a hand detached earlier stays gone)
    const only = new Set([...subtree(this.def.rig.skeleton, bone)].filter((n) => !hidden.has(n)));
    const raw = renderRig(this.def.rig, pose, { w: S, h: S, origin, t, only, state: this.stateAt(t) as unknown as Record<string, unknown>, flipX: flip, gore: this.st.condition.gore });
    const bounds = raw.bounds();
    this.setParts({ [part]: 'severed' } as Partial<Record<CreaturePartId, PartVisual>>);
    const px = flip ? S - 1 - S / 2 : S / 2;
    const [tx, ty] = this.travel();
    const from: [number, number] = [flip ? -(j.x0 + tx) : j.x0 + tx, j.y0 + ty];
    if (!bounds) return { buf: new PixelBuffer(1, 1), pivot: [0, 0], from, blood: this.def.blood, part };
    return { buf: raw.crop(bounds.x, bounds.y, bounds.w, bounds.h), pivot: [px - bounds.x, S / 2 - bounds.y], from, blood: this.def.blood, part };
  }

  setStatuses(statuses: readonly StatusId[]): void {
    this.st = { ...this.st, statuses: [...statuses] };
    this.version++;
  }

  setCondition(condition: ActorCondition): void {
    this.st = { ...this.st, condition: { ...this.st.condition, ...condition } };
    this.version++;
  }

  setHealth(fraction: number): void {
    const health = Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 1;
    if (health === (this.st.health ?? 1)) return;
    this.st = { ...this.st, health };
    this.version++;
  }

  setPhase(index: number): void {
    const phase = Math.max(0, Math.floor(index));
    if (phase === this.st.phase) return;
    this.st = { ...this.st, phase };
    this.version++;
  }
}
