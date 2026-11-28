// OssuaryActor: the ActorSprite contract (../types.ts) over a CreatureModel (kit/model.ts).
//
// Timing rules (the scene relies on them):
//   * `update(dt)` delivers impact / release / done in chronological order, each with the actor already AT that
//     moment (frame(), attach() and detach() inside a callback see the strike pose, not the wind-up).
//   * A callback may call play(): the rest of that update is dropped, the new animation starts at 0.
//   * One-shots hold their last pose, emit `done`, then go to `idle` (`death` -> `dead`, `transform` -> the next
//     form's `idle`). Looping (own or forced by play({loop})) wraps the clip time and repeats the events per cycle.
//   * Only the first `impact` and the `release` mark become events; multi-hit clips list their other beats in
//     `marks(anim)` (impact2, impact3...) for scenes that want to sync every hit.

import type { CreatureId, CreaturePartId, StatusId } from '../../../data/ids';
import type { PixelBuffer } from '../../pixel/buffer';
import type { Light } from '../../pixel/light';
import { solve, stepTime, type BoneXf } from '../../pixel/rig';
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
} from '../types';
import { animOf, poseOf, renderFrame, renderGibIn, rootIn, type Anim, type AnimContext, type CreatureModel, type FrameState } from './kit/model';
import { applyLook, type LookState } from './kit/overlays';

const FRAME_MS = 1000 / 12;

/** Variant names per creature (ActorOptions.variant); the index is the model's variant number. */
export const VARIANT_NAMES: Readonly<Record<string, readonly string[]>> = {
  skeleton_soldier: ['helm', 'rags', 'veteran'],
  bone_rat_swarm: ['grey', 'black'],
  crypt_acolyte: ['candle', 'censer'],
};

export class OssuaryActor implements ActorSprite {
  readonly id: CreatureId;
  readonly size: { readonly w: number; readonly h: number };
  readonly height: number;
  readonly ranks: 1 | 2;
  readonly facing: 'left' | 'right';
  readonly anims: readonly ActorAnim[];
  readonly model: CreatureModel;

  private current: ActorAnim = 'idle';
  private resolved: ActorAnim = 'idle';
  /** ms since play(), scaled by speed (keeps growing in a loop) */
  private t = 0;
  /** ms since the actor exists (secondary motion, idle breathing) */
  private clock = 0;
  /** the clock when the current animation started (clip time and clock then tick on the same frames) */
  private clockAtPlay = 0;
  private speed = 1;
  private loopOverride: boolean | undefined;
  private once: ((e: ActorEvent) => void) | undefined;
  private listeners = new Set<(e: ActorEvent) => void>();
  private token = 0;
  private partState: Partial<Record<CreaturePartId, PartVisual>> = {};
  private lost = new Set<CreaturePartId>();
  private statuses: readonly StatusId[] = [];
  private condition: ActorCondition = {};
  private variant: number;
  private phase: number;
  private hp: number | undefined;
  private elite: boolean;
  private seed: number;
  private version = 0;
  private cache: { key: string; frame: ActorFrame } | undefined;

  constructor(model: CreatureModel, opts: ActorOptions = {}, authored: 'left' | 'right' = 'left') {
    this.model = model;
    this.id = model.id as CreatureId;
    this.size = { w: model.w, h: model.h };
    this.height = model.height;
    this.ranks = model.slots;
    this.facing = opts.facing ?? authored;
    this.anims = ACTOR_ANIMS.filter((a) => model.anims[a]);
    this.seed = opts.seed ?? 0;
    const names = VARIANT_NAMES[model.id] ?? [];
    const named = opts.variant ? names.indexOf(opts.variant) : -1;
    const n = model.variants ?? 1;
    this.variant = named >= 0 ? named : ((this.seed % n) + n) % n;
    this.phase = Math.max(0, Math.min((model.forms?.length ?? 1) - 1, opts.phase ?? 0));
    this.elite = !!opts.elite;
    // actors of one kind do not breathe in step
    this.clock = (this.seed * 373) % 1400;
    this.play('idle');
  }

  get anim(): ActorAnim {
    return this.current;
  }

  /** clip time in ms (wrapped for loops) */
  get time(): number {
    return this.sampleTime();
  }

  /** the animation actually shown after fallbacks */
  get playing(): ActorAnim {
    return this.resolved;
  }

  /** boss phase index (0-based) */
  get phaseIndex(): number {
    return this.phase;
  }

  private resolve(anim: ActorAnim): ActorAnim {
    if (this.model.anims[anim]) return anim;
    for (const a of ANIM_FALLBACK[anim]) if (this.model.anims[a]) return a;
    return 'idle';
  }

  private clip(): Anim {
    return animOf(this.model, this.resolved);
  }

  private looping(): boolean {
    return this.loopOverride ?? !!this.clip().loop;
  }

  private sampleTime(): number {
    const d = this.clip().duration;
    return this.looping() ? ((this.t % d) + d) % d : Math.min(this.t, d);
  }

  timing(anim: ActorAnim): AnimTiming {
    const a = animOf(this.model, this.resolve(anim));
    const out: AnimTiming = { duration: a.duration, loop: !!a.loop };
    if (a.marks?.impact !== undefined) out.impact = a.marks.impact / a.duration;
    if (a.marks?.release !== undefined) out.release = a.marks.release / a.duration;
    return out;
  }

  /** every named moment of an animation in ms (impact, impact2, release, step, collapse...) */
  marks(anim: ActorAnim): Readonly<Record<string, number>> {
    return animOf(this.model, this.resolve(anim)).marks ?? {};
  }

  play(anim: ActorAnim, opts: PlayOptions = {}): void {
    this.token++;
    this.current = anim;
    this.resolved = this.resolve(anim);
    this.t = 0;
    this.clockAtPlay = this.clock;
    this.speed = opts.speed ?? 1;
    this.loopOverride = opts.loop;
    this.once = opts.onEvent;
  }

  onEvent(fn: (e: ActorEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(type: ActorEvent['type']): void {
    const e: ActorEvent = { type, anim: this.current, t: this.t };
    const once = this.once;
    once?.(e);
    for (const fn of [...this.listeners]) fn(e);
  }

  update(dtMs: number): void {
    if (!(dtMs > 0)) return;
    const clock0 = this.clock;
    const rate = this.speed > 0 ? this.speed : 1;
    const a = this.clip();
    const d = a.duration;
    const from = this.t;
    const to = from + dtMs * this.speed;
    const token = this.token;
    const moments: { at: number; type: ActorEvent['type'] }[] = [];
    const add = (base: number) => {
      for (const type of ['impact', 'release'] as const) {
        const m = a.marks?.[type];
        if (m === undefined) continue;
        const at = base + m;
        if (at > from && at <= to) moments.push({ at, type });
      }
    };
    if (this.looping()) {
      for (let c = Math.floor(from / d); c * d <= to; c++) add(c * d);
    } else {
      add(0);
      if (from < d && to >= d) moments.push({ at: d, type: 'done' });
    }
    // release before impact when they share a moment (the projectile leaves, then lands)
    moments.sort((x, y) => x.at - y.at || (x.type === 'release' ? -1 : y.type === 'release' ? 1 : 0));
    for (const m of moments) {
      // the actor IS at the moment while its listeners run: clip time and clock both
      this.t = m.at;
      this.clock = clock0 + (m.at - from) / rate;
      this.emit(m.type);
      if (token !== this.token) return;
      if (m.type === 'done') {
        const was = this.current;
        if (was === 'transform') this.setPhase(this.phase + 1);
        this.play(was === 'death' ? 'dead' : 'idle');
        return;
      }
    }
    this.t = this.looping() ? to : Math.min(to, d);
    this.clock = clock0 + dtMs;
  }

  /**
   * The canonical sample of "now": clip time and clock both sit on the 12 fps pixel-animation grid (1 ms into
   * the frame, clear of rounding at the boundaries), so a frame, its attach points and its gibs never depend on
   * how finely the scene steps time, and nothing is rendered twice for one animation frame.
   */
  private state(flip: boolean): FrameState {
    const grid = (ms: number): number => Math.floor((ms + 0.001) / FRAME_MS) * FRAME_MS + 1;
    // a stunned body does not hold its guard: it reels in place
    const stunned = this.statuses.includes('stun') && this.resolved === 'idle' && !!this.model.anims.stagger;
    const frozen = this.statuses.includes('frostbite');
    let anim: string = this.resolved;
    const d = this.clip().duration;
    // a corpse is still: one frame, rendered once
    const still = this.resolved === 'dead';
    // one tick source for both: at normal speed the clip time is read off the same frame counter as the clock
    const since = grid(this.clock - this.clockAtPlay);
    const local = this.speed === 1 ? (this.looping() ? since % d : since) : grid(this.sampleTime());
    let t = still ? 0 : this.t >= d && !this.looping() ? d : Math.min(local, d);
    let clock = still ? 0 : this.clockAtPlay + since;
    if (stunned) {
      const st = animOf(this.model, 'stagger');
      anim = 'stagger';
      const sway = Math.floor(stepTime(this.clock, 6) / 166) % 4;
      t = (st.marks?.recover ?? st.duration * 0.6) - [0, 90, 170, 90][sway]!;
    }
    // frost slows the secondary motion to a crawl
    if (frozen) clock = stepTime(clock, 3);
    return {
      anim,
      t,
      clock,
      lost: this.lost,
      form: this.model.forms?.[this.phase] ?? '',
      variant: this.variant,
      // a scene that never reports health still thins the swarm: `bloodied` stands in for the HP lost
      hp: this.hp ?? Math.max(0, 1 - (this.condition.bloodied ?? 0)),
      facing: flip ? 'left' : 'right',
      gore: this.condition.gore ?? 'full',
    };
  }

  private flipFor(opts?: { flip?: boolean }): boolean {
    return opts?.flip ?? this.facing === 'left';
  }

  private look(): LookState {
    return { parts: this.partState, statuses: this.statuses, bloodied: this.condition.bloodied ?? 0, elite: this.elite, clock: this.clock, seed: this.seed, gore: this.condition.gore ?? 'full' };
  }

  frame(opts?: { flip?: boolean }): ActorFrame {
    const flip = this.flipFor(opts);
    const s = this.state(flip);
    const key = `${s.anim}|${s.t}|${s.clock}|${this.version}|${flip}`;
    if (this.cache?.key === key) return this.cache.frame;
    const buf = renderFrame(this.model, s);
    const emissive = applyLook(buf, this.model, s, this.look());
    const frame: ActorFrame = { buf, anchor: rootIn(this.model, s.facing), emissive };
    this.cache = { key, frame };
    return frame;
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

  private solved(flip: boolean): { xf: Record<string, BoneXf>; ctx: AnimContext } {
    const { pose, ctx } = poseOf(this.model, this.state(flip));
    return { xf: solve(this.model.rig.skeleton, pose, 0, 0), ctx };
  }

  attach(point: AttachPoint, opts?: { flip?: boolean }): readonly [number, number] | undefined {
    if (point === 'anchor') return [0, 0];
    const flip = this.flipFor(opts);
    const { xf, ctx } = this.solved(flip);
    const bone = this.model.partBone[point as CreaturePartId];
    if ((bone && ctx.gone.has(bone)) || this.lost.has(point as CreaturePartId)) return undefined;
    const named = this.model.anchors?.(xf, ctx) ?? {};
    let p: readonly [number, number] | undefined;
    // the point itself, then its stand-ins; a point riding on a lost bone is gone
    for (const name of [point, ...(ALIASES[point] ?? [])]) {
      if (!named[name]) continue;
      const rides = this.model.anchorBone?.[name];
      if (rides && ctx.gone.has(rides)) continue;
      p = named[name];
      break;
    }
    if (!p && bone && xf[bone]) {
      const b = xf[bone]!;
      p = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
    }
    if (!p) return undefined;
    return [Math.round(flip ? -p[0] : p[0]), Math.round(p[1])];
  }

  lights(x: number, y: number, opts?: { flip?: boolean }): Light[] {
    if (!this.model.lights) return [];
    const flip = this.flipFor(opts);
    const { xf, ctx } = this.solved(flip);
    return this.model.lights(xf, ctx).map((l) => ({ ...l, x: x + (flip ? -l.x : l.x), y: y + l.y }));
  }

  setParts(parts: Partial<Record<CreaturePartId, PartVisual>>): void {
    this.partState = { ...this.partState, ...parts };
    this.lost = new Set();
    for (const [part, v] of Object.entries(this.partState) as [CreaturePartId, PartVisual][]) {
      if (!this.model.parts.includes(part)) continue;
      // a part that cannot come off is drawn destroyed once it is mangled (a staved-in lid, a burst sac)
      if (v === 'severed' || (v === 'mangled' && !this.model.severable.includes(part))) this.lost.add(part);
    }
    this.version++;
  }

  detach(part: CreaturePartId): GibSprite | undefined {
    if (!this.model.severable.includes(part) || this.lost.has(part)) return undefined;
    const flip = this.flipFor();
    const gib = renderGibIn(this.model, part, this.state(flip));
    this.setParts({ [part]: 'severed' } as Partial<Record<CreaturePartId, PartVisual>>);
    if (!gib) return undefined;
    return { buf: gib.buf, pivot: gib.pivot, from: gib.from, blood: BLOOD[this.model.blood], part };
  }

  setStatuses(statuses: readonly StatusId[]): void {
    this.statuses = [...statuses];
    this.version++;
  }

  setCondition(condition: ActorCondition): void {
    this.condition = { ...this.condition, ...condition };
    this.version++;
  }

  /** boss phase (0-based index into the model's forms); `transform` steps it by itself when it finishes */
  setPhase(index: number): void {
    const n = this.model.forms?.length ?? 1;
    const next = Math.max(0, Math.min(n - 1, index));
    if (next === this.phase) return;
    this.phase = next;
    this.version++;
  }

  /** boss form by the sim's key (`phaseChange.form`: 'unbound', 'ravenous', 'chorus', 'crescendo'; '' = the first) */
  setForm(form: string): void {
    const i = (this.model.forms ?? ['']).indexOf(form);
    if (i >= 0) this.setPhase(i);
  }

  /**
   * 0..1 share of HP left (not in the ActorSprite contract: an extension). The swarm draws 7 -> 3 bodies with
   * it. A scene that only uses the contract gets the same from `setCondition({ bloodied })` (1 - bloodied).
   */
  setHealth(pct: number): void {
    const v = Math.max(0, Math.min(1, pct));
    if (v === this.hp) return;
    this.hp = v;
    this.version++;
  }
}

const ALIASES: Partial<Record<AttachPoint, readonly string[]>> = {
  overhead: ['top', 'head'],
  weapon: ['hand'],
  weaponTip: ['weapon', 'hand'],
  muzzle: ['mouth', 'hand'],
  mouth: ['head'],
  eyeL: ['eye', 'head'],
  eyeR: ['eye', 'head'],
  torso: ['chest'],
  core: ['chest'],
  mass: ['chest'],
};

const BLOOD: Record<CreatureModel['blood'], BloodKind> = { fresh: 'fresh', undead: 'undead', sick: 'ichor', violet: 'ichor' };
