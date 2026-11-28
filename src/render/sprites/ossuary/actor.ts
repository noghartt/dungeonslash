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
  private last: { key: string; frame: ActorFrame } | undefined;
  /** everything set from outside that changes the picture (parts, statuses, condition, seed), as one string */
  private stateKey = '';
  /** this actor's place in the breath, in ms on the frame grid: actors of one kind are out of step */
  private phase0: number;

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
    // actors of one kind do not breathe in step (four phases: enough to break the unison, few enough to share frames)
    this.phase0 = (((this.seed % 4) + 4) % 4) * 4 * FRAME_MS;
    this.touch();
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
   * The canonical sample of "now". Everything a frame depends on is read off ONE frame counter (12 fps, 1 ms into
   * the frame, clear of rounding at the boundaries): the clip time, and the clock that drives secondary motion,
   * which restarts from the actor's own phase with every animation and wraps with the loops. So a frame, its
   * attach points and its gibs never depend on how finely the scene steps time, nothing is rendered twice for one
   * animation frame, and the same moment of the same animation is the same frame every time it comes round
   * (which is what lets `frame()` keep them).
   */
  private state(flip: boolean): FrameState {
    // whole animation frames, so that the same frame always yields the same numbers (and the same key)
    const frames = (ms: number): number => Math.floor((ms + 0.001) / FRAME_MS);
    const ms = (n: number): number => n * FRAME_MS + 1;
    // a stunned body does not hold its guard: it reels in place
    const stunned = this.statuses.includes('stun') && this.resolved === 'idle' && !!this.model.anims.stagger;
    const frozen = this.statuses.includes('frostbite');
    let anim: string = this.resolved;
    const a = this.clip();
    const d = a.duration;
    // a corpse is still: one frame, rendered once
    const still = this.resolved === 'dead';
    // real time since play() at normal speed, clip time otherwise (a sped-up strike must not skip its key poses)
    let n = this.speed === 1 ? frames(this.clock - this.clockAtPlay) : frames(this.t);
    let t: number;
    if (this.looping()) {
      // loops wrap on a whole number of cycles, at least ~3 s long and at most ~5 s (the long idles are 4 breaths)
      const cycles = d > 5000 ? 0.5 : Math.ceil(2800 / d);
      n %= Math.max(1, Math.round((d * cycles) / FRAME_MS));
      t = a.loop ? ms(n) % d : ms(frames(this.t) % Math.max(1, Math.round(d / FRAME_MS)));
    } else {
      t = this.t >= d ? d : Math.min(ms(n), d);
    }
    const since = ms(n);
    let clock = this.phase0 + since;
    if (still) {
      t = 0;
      clock = 0;
    }
    if (stunned) {
      const st = animOf(this.model, 'stagger');
      anim = 'stagger';
      const sway = Math.floor(since / 166) % 4;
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

  /** something that changes the picture was set: rebuild the key of the outside state */
  private touch(): void {
    const parts = Object.entries(this.partState).filter(([, v]) => v !== 'ok').map(([p, v]) => `${p}:${v}`).sort().join(',');
    const c = this.condition;
    const statuses = [...this.statuses].sort().join(',');
    const bloodied = (c.bloodied ?? 0).toFixed(2);
    // the seed only shapes wounds, blood and status patterns: unmarked actors of one kind share their frames
    const marked = parts !== '' || statuses !== '' || bloodied !== '0.00';
    this.stateKey = `${parts}|${statuses}|${bloodied}|${c.gore ?? 'full'}|${this.elite ? 'e' : ''}|${marked ? this.seed : ''}`;
    this.last = undefined;
  }

  private flipFor(opts?: { flip?: boolean }): boolean {
    return opts?.flip ?? this.facing === 'left';
  }

  private look(): LookState {
    return { parts: this.partState, statuses: this.statuses, bloodied: this.condition.bloodied ?? 0, elite: this.elite, clock: this.clock, seed: this.seed, gore: this.condition.gore ?? 'full' };
  }

  /**
   * The current frame, trimmed to its art (plus the anchor): `buf` is usually much smaller than `size`, so place it
   * by `anchor`, never by `size`. Frames are shared and kept (see FRAMES below): treat `buf` as read-only.
   */
  frame(opts?: { flip?: boolean }): ActorFrame {
    const flip = this.flipFor(opts);
    const s = this.state(flip);
    const look = this.look();
    // looks that flicker on their own clock (burning edges, shock, the elite rim) are rendered fresh each frame
    const volatile = look.elite || look.statuses.some((st) => st === 'burn' || st === 'shocked');
    const key = `${this.model.id}|${s.anim}|${s.t}|${s.clock}|${s.form}|${s.variant}|${s.hp.toFixed(2)}|${flip}|${this.stateKey}|${volatile ? Math.floor(this.clock / FRAME_MS) : ''}`;
    if (this.last?.key === key) return this.last.frame;
    let frame = volatile ? undefined : FRAMES.get(key);
    if (!frame) {
      const full = renderFrame(this.model, s);
      const emissive = applyLook(full, this.model, s, look);
      frame = trim(full, rootIn(this.model, s.facing), emissive);
      if (!volatile) FRAMES.set(key, frame);
    }
    this.last = { key, frame };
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
    this.touch();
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
    this.touch();
  }

  setCondition(condition: ActorCondition): void {
    this.condition = { ...this.condition, ...condition };
    this.touch();
  }

  /** boss phase (0-based index into the model's forms); `transform` steps it by itself when it finishes */
  setPhase(index: number): void {
    const n = this.model.forms?.length ?? 1;
    const next = Math.max(0, Math.min(n - 1, index));
    if (next === this.phase) return;
    this.phase = next;
    this.touch();
  }

  /** boss form by the sim's key (`phaseChange.form`: 'unbound', 'ravenous', 'chorus', 'crescendo'; '' = the first) */
  setForm(form: string): void {
    const i = (this.model.forms ?? ['']).indexOf(form);
    if (i >= 0) this.setPhase(i);
  }

  /**
   * Share of max HP left, 0..1 (ActorSprite.setHealth). The swarm draws 7 -> 3 bodies with it. A scene that
   * never calls it gets the same from `setCondition({ bloodied })` (1 - bloodied).
   */
  setHealth(pct: number): void {
    const v = Math.max(0, Math.min(1, pct));
    if (v === this.hp) return;
    this.hp = v;
    this.touch();
  }
}

/** A rendered canvas cut down to the art and the anchor point (a boss canvas is mostly air: 3-4x less to keep). */
function trim(full: PixelBuffer, anchor: readonly [number, number], emissive: readonly number[]): ActorFrame {
  const b = full.bounds();
  if (!b) return { buf: full, anchor, emissive };
  const x0 = Math.max(0, Math.min(b.x, anchor[0]));
  const y0 = Math.max(0, Math.min(b.y, anchor[1]));
  const x1 = Math.min(full.w - 1, Math.max(b.x + b.w - 1, anchor[0]));
  const y1 = Math.min(full.h - 1, Math.max(b.y + b.h - 1, anchor[1]));
  return { buf: full.crop(x0, y0, x1 - x0 + 1, y1 - y0 + 1), anchor: [anchor[0] - x0, anchor[1] - y0], emissive };
}

/**
 * Rendered frames, shared by every Ossuary actor and kept least-recently-used within a byte budget. A frame is a
 * pure function of its key (creature, animation frame, form, variant, lost parts, statuses...), and idles are
 * loops, so after the first cycle an actor standing in its rank costs a map lookup per frame.
 */
class FrameCache {
  private map = new Map<string, ActorFrame>();
  private bytes = 0;
  constructor(private budget: number) {}

  get(key: string): ActorFrame | undefined {
    const f = this.map.get(key);
    if (f) {
      // refresh its place in the queue
      this.map.delete(key);
      this.map.set(key, f);
    }
    return f;
  }

  set(key: string, frame: ActorFrame): void {
    const size = frame.buf.data.byteLength;
    if (size > this.budget) return;
    this.map.set(key, frame);
    this.bytes += size;
    while (this.bytes > this.budget) {
      const oldest = this.map.keys().next().value!;
      this.bytes -= this.map.get(oldest)!.buf.data.byteLength;
      this.map.delete(oldest);
    }
  }

  get size(): number {
    return this.map.size;
  }

  get byteLength(): number {
    return this.bytes;
  }

  clear(): void {
    this.map.clear();
    this.bytes = 0;
  }
}

/** 32 MB of trimmed frames: several bosses' idle loops (about 55 frames of ~0.15 MB each) and the ranks beside them. */
export const FRAMES = new FrameCache(32 * 1024 * 1024);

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
