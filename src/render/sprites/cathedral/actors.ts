import type { CreatureId, CreaturePartId, StatusId } from '../../../data/ids';
import { getEnemy } from '../../../data/enemies';
import { getSkill } from '../../../data/skills';
import { LIGHT, type Light } from '../../pixel/light';
import { PixelBuffer } from '../../pixel/buffer';
import { flash, outline, rim } from '../../pixel/post';
import { ramp, shiftColor } from '../../pixel/palette';
import { prng } from '../../pixel/prng';
import { drawBurst } from '../../pixel/styleframe/gore';
import {
  ACTOR_BASE_ANIMS,
  ANIM_FALLBACK,
  type ActorAnim,
  type ActorCondition,
  type ActorEvent,
  type ActorFactory,
  type ActorFrame,
  type ActorOptions,
  type ActorSprite,
  type AnimTiming,
  type AttachPoint,
  type DrawOptions,
  type PartVisual,
  type PlayOptions,
} from '../types';
import { transfigure } from './transfiguration';
import { fallen } from './fallen';
import { kennel } from './kennel';
import { procession } from './procession';
import { Pen, kindList, type Kind, type Point, type State } from './paint';

const scale: Record<Kind, number> = {
  blood_cultist: 1,
  flagellant_zealot: 1.02,
  beast_hound: 1,
  crimson_priest: 0.96,
  vampire_thrall: 1.04,
  executioner: 1.25,
  vicar_sanguis: 1.65,
  bleeding_saint: 1.95,
  red_bride: 1.8,
};
const heights: Record<Kind, number> = {
  blood_cultist: 88,
  flagellant_zealot: 87,
  beast_hound: 48,
  crimson_priest: 97,
  vampire_thrall: 91,
  executioner: 110,
  vicar_sanguis: 168,
  bleeding_saint: 194,
  red_bride: 159,
};
const gait = ['walk', 'advance', 'retreat', 'flee'];
function clock(a: ActorAnim): AnimTiming {
  if (a === 'dead' || a === 'idle') return { duration: 1600, loop: true };
  if (gait.includes(a)) return { duration: 560, loop: a === 'walk' };
  if (['death', 'transform', 'stagger', 'hit', 'dodge'].includes(a))
    return { duration: a === 'transform' ? 1140 : a === 'death' ? 880 : 560, loop: false };
  const magic = ['buff', 'cast', 'shoot', 'throw', 'breath', 'shriek'].includes(a);
  return {
    duration: magic ? 940 : a === 'swing_heavy' || a === 'slam' ? 1020 : a === 'bite' || a === 'stab' ? 520 : 730,
    loop: false,
    impact: 0.48,
    ...(magic ? { release: 0.39 } : {}),
  };
}
const clamp = (n: number) => Math.max(0, Math.min(1, n));
export class CathedralActor implements ActorSprite {
  readonly ranks: 1 | 2;
  readonly height: number;
  readonly size: { w: number; h: number };
  readonly facing: 'left' | 'right';
  readonly anims: ActorAnim[];
  anim: ActorAnim = 'idle';
  time = 0;
  private opts: PlayOptions = {};
  private listeners = new Set<(e: ActorEvent) => void>();
  private parts: Partial<Record<CreaturePartId, PartVisual>> = {};
  private statuses: readonly StatusId[] = [];
  private condition: ActorCondition & { gore?: 'full' | 'reduced' | 'off' } = {};
  private phase: number;
  private phaseTarget?: number;
  private variant: number;
  private version = 0;
  private token = 0;
  private cache?: ReturnType<CathedralActor['paint']>;
  private key = '';
  private elite: boolean;
  constructor(
    readonly id: Kind,
    opts: ActorOptions = {},
  ) {
    const def = getEnemy(id);
    this.ranks = def.size;
    this.anims = [
      ...new Set<ActorAnim>([
        ...ACTOR_BASE_ANIMS.filter((a) => a !== 'transform' || !!def.phases),
        ...def.skills.concat(...(def.phases ?? []).map((p) => p.skills ?? [])).map((s) => getSkill(s.skillId).anim),
      ]),
    ];
    this.height = heights[id];
    this.size = { w: 2 * this.height + 70, h: this.height + 52 };
    this.facing = opts.facing ?? 'left';
    this.phase = opts.phase ?? 0;
    this.elite = opts.elite ?? false;
    this.variant = prng(opts.seed ?? 0).int(0, 65535);
  }
  private resolve(a: ActorAnim) {
    return this.anims.includes(a) ? a : (ANIM_FALLBACK[a].find((f) => this.anims.includes(f)) ?? 'idle');
  }
  timing(a: ActorAnim) {
    return clock(this.resolve(a));
  }
  play(anim: ActorAnim, opts: PlayOptions = {}) {
    this.token++;
    this.anim = this.resolve(anim);
    this.opts = opts;
    this.phaseTarget =
      anim === 'transform'
        ? Math.min(
            this.phase + 1,
            this.id === 'red_bride' ? 2 : this.id === 'vicar_sanguis' || this.id === 'bleeding_saint' ? 1 : 0,
          )
        : undefined;
    this.time = 0;
    this.version++;
  }
  onEvent(fn: (e: ActorEvent) => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
  update(dt: number) {
    if (!(dt > 0)) return;
    const t = clock(this.anim),
      loop = this.opts.loop ?? t.loop,
      token = this.token;
    let left = dt * (this.opts.speed ?? 1);
    if (!Number.isFinite(left)) return;
    while (left > 0) {
      const before = this.time,
        after = Math.min(before + left, t.duration);
      for (const type of ['release', 'impact', 'done'] as const) {
        const mark = type === 'done' ? (loop ? undefined : 1) : t[type];
        if (mark !== undefined && before < t.duration * mark && after >= t.duration * mark) {
          this.time = t.duration * mark;
          if (type === 'done' && this.phaseTarget !== undefined) this.phase = this.phaseTarget;
          const event = { anim: this.anim, t: this.time, type };
          this.opts.onEvent?.(event);
          for (const cb of this.listeners) {
            cb(event);
            if (token !== this.token) break;
          }
          if (token !== this.token) return;
        }
      }
      this.time = after;
      left -= after - before;
      if (after < t.duration) return;
      if (!loop) {
        this.play(this.anim === 'death' ? 'dead' : 'idle');
        return;
      }
      this.time = 0;
    }
  }
  setPhase(index: number) {
    this.phase = Math.max(0, Math.min(this.id === 'red_bride' ? 2 : 1, Math.floor(index)));
    this.phaseTarget = undefined;
    this.version++;
  }
  setParts(parts: Partial<Record<CreaturePartId, PartVisual>>) {
    Object.assign(this.parts, parts);
    this.version++;
  }
  setCondition(c: ActorCondition) {
    Object.assign(this.condition, c);
    this.version++;
  }
  setStatuses(s: readonly StatusId[]) {
    this.statuses = [...s];
    this.version++;
  }
  private sampleTime() {
    const tm = clock(this.anim);
    return Math.max(
      Math.floor(this.time / 80) * 80,
      ...[tm.release, tm.impact].map((m) => (m !== undefined && m * tm.duration <= this.time ? m * tm.duration : 0)),
    );
  }
  private paint(
    left: boolean,
    only?: CreaturePartId,
  ): { frame: ActorFrame; joints: State['joints']; groundShift: number } {
    const a = this.anim,
      { w, h } = this.size,
      buf = new PixelBuffer(w, h),
      anchor: Point = [Math.floor(w / 2), h - 14];
    const t = this.sampleTime(),
      u = t / clock(a).duration,
      atk = clock(a).impact !== undefined;
    const envelope =
      u < 0.29
        ? -(a === 'swing_heavy' && this.id === 'executioner' ? clamp((u - 0.075) / 0.082) : clamp(u / 0.29))
        : u < 0.48
          ? -1 + 2 * clamp((u - 0.29) / 0.19) ** 2
          : u < 0.57
            ? 1
            : clamp((1 - u) / 0.43);
    const death = a === 'dead' ? 1 : a === 'death' ? clamp((u - 0.1) / 0.76) ** 1.5 : 0;
    const flinch = a === 'hit' || a === 'dodge' || a === 'stagger' ? Math.sin(Math.PI * u) * (1.4 - u) : 0;
    const form = a === 'transform' && u >= 0.52 ? (this.phaseTarget ?? this.phase) : this.phase,
      beast = this.id === 'beast_hound' || (this.id === 'vicar_sanguis' && form > 0);
    const size = beast && this.id === 'vicar_sanguis' ? 2.05 : scale[this.id];
    const wave = Math.sin((t * Math.PI) / 800 + (this.variant % 15) * 0.3) * (1 - death);
    const state: State = {
      kind: this.id,
      anchor,
      anim: a,
      progress: u,
      elite: this.elite,
      seed: this.variant,
      phase: form,
      wave,
      stride: gait.includes(a) ? Math.sin(u * 2 * Math.PI) : 0,
      lift: atk ? envelope : 0,
      thrust: atk ? envelope : 0,
      flinch,
      death,
      self: this.opts.variant === 'enemy_self_flagellate',
      cast: ['cast', 'buff', 'shriek', 'guard'].includes(a),
      missing: new Set((Object.keys(this.parts) as CreaturePartId[]).filter((k) => this.parts[k] === 'severed')),
      only,
      gore: this.condition.gore !== 'off',
      mirrored: !left,
      rot: this.undead,
      rupture: a === 'transform' && this.id === 'vicar_sanguis' && this.phase === 0 ? clamp((u - 0.18) / 0.33) : 0,
      damaged: new Set(
        (Object.keys(this.parts) as CreaturePartId[]).filter(
          (k) => this.parts[k] === 'mangled' || this.parts[k] === 'hurt',
        ),
      ),
      joints: {},
    };
    const tremor = a === 'transform' ? Math.sin(t * 0.05) * Math.sin(Math.PI * u) * 3 : 0;
    const root = new Pen(
      buf,
      state,
      anchor[0] +
        flinch * (a === 'dodge' ? 15 : a === 'stagger' ? 11 : 6) +
        tremor -
        death * this.height * (beast ? 0.06 : 0.42) -
        (a === 'bite' || a === 'thrust' || a === 'stab' || a === 'claw' ? 13 : 4) * state.thrust,
      anchor[1] + size * 2 - death * (beast ? 5 : this.id === 'red_bride' ? 69 : 30) * size,
      size,
      death * (beast ? -0.23 : this.id === 'red_bride' ? 0.68 : 1.48) +
        (this.condition.deathsDoor ? 0.08 : 0) +
        tremor * 0.035,
    );
    if (a === 'transform' && this.id === 'vicar_sanguis' && this.phase === 0) transfigure(root);
    else if (death >= 0.72) fallen(new Pen(buf, state, anchor[0], anchor[1] - 5 * size, size), beast);
    else (beast ? kennel : procession)(root);
    for (const paintCut of state.cuts ?? []) paintCut();
    if (state.joints.chain && a === 'throw') {
      state.joints.weaponTip = state.joints.chain;
      state.joints.muzzle = state.joints.chain;
    }
    let groundShift = 0;
    if (death > 0) {
      const box = buf.bounds();
      if (box) {
        groundShift = only ? this.sample(left).groundShift : Math.round(anchor[1] - (box.y + box.h - 1));
        const grounded = buf.clone();
        buf.clear().blit(grounded, 0, groundShift);
        for (const j of Object.values(state.joints)) if (j) j[1] += groundShift;
      }
    }
    if (!only) {
      const j = state.joints,
        body = j.torso ?? root.at(0, -36);
      j.chest ??= [body[0], body[1] - size * (beast ? 3 : 16)];

      const bloodied = this.condition.bloodied ?? 0;
      if (state.gore && (bloodied > 0.1 || this.statuses.includes('bleed'))) {
        const [x, y] = j.chest;
        for (let i = 0; i < 2 + Math.floor(bloodied * 3); i++)
          buf.line(x - 3 + i * 2, y - 2 + i, x - 2 + i * 2, y + 2 + i + ((t / 80) % 4), ramp('blood', 5));
      }
      if (this.statuses.includes('frostbite')) rim(buf, [-1, -1], () => ramp('teal', 6));
      if (this.statuses.includes('burn')) rim(buf, [1, -1], () => ramp('gold', 5));
      const hd = j.head;
      if (hd && this.statuses.includes('stun')) {
        for (let i = 0; i < 3; i++)
          buf.fillCircle(
            hd[0] + Math.cos(i * 2.1 + t * 0.005) * 10,
            hd[1] - 22 * size + Math.sin(i * 2.1 + t * 0.005) * 2,
            1,
            ramp('bone', 6),
          );
      }
      if (this.statuses.includes('marked')) {
        const [x, y] = j.chest;
        buf.line(x - 3, y - 3, x + 3, y + 3, ramp('blood', 7));
        buf.line(x + 3, y - 3, x - 3, y + 3, ramp('blood', 7));
      }
      if (
        (a === 'death' || (a === 'transform' && this.id === 'vicar_sanguis') || (atk && state.self)) &&
        state.gore &&
        u > 0.33 &&
        u < 0.83
      ) {
        const [x, y] = j.chest;
        drawBurst(
          buf,
          {
            x,
            y,
            floorY: anchor[1],
            dir: -2.55,
            spread: 0.68,
            speed: 0.09,
            count: this.condition.gore === 'reduced' ? 8 : 18,
            kind: this.undead ? 'undead' : 'fresh',
            seed: this.variant,
          },
          (u - 0.33) * 760,
        );
      }
      if (atk && u >= 0.39 && u < 0.58) {
        const tip = state.joints.weaponTip,
          mouth = state.joints.mouth;
        if (state.cast) {
          const palm = state.joints.weapon ?? mouth;
          if (palm) {
            const [x, y] = palm;
            for (let i = 0; i < 4; i++) {
              const ang = (i * Math.PI) / 2 + u * 3;
              buf.line(
                x + Math.cos(ang) * 5,
                y + Math.sin(ang) * 5,
                x + Math.cos(ang + 0.45) * 10,
                y + Math.sin(ang + 0.45) * 10,
                ramp('blood', 6),
              );
            }
            buf.fillCircle(x, y, 1, ramp('bone', 6));
          }
        } else if (tip && (a === 'swing_heavy' || a === 'swing_light' || a === 'claw')) {
          const [x, y] = tip;
          buf.polyline(
            [
              [x + 7, y - 11],
              [x + 3, y - 8],
              [x, y - 3],
              [x, y],
            ],
            ramp('steel', 6),
          );
        }
      }
      if ((a === 'hit' || a === 'stagger') && t < 150) flash(buf, ramp('bone', 7), t === 0 ? 0.57 : 0.27);
    }
    rim(buf, [left ? -1 : 1, -1], (c) => shiftColor(c, 1));
    outline(buf);
    const dest = left ? buf : new PixelBuffer(w, h).blit(buf, 0, 0, { flipX: true });
    if (!left) {
      anchor[0] = w - 1 - anchor[0];
      for (const [key, v] of Object.entries(state.joints)) if (v) state.joints[key] = [w - 1 - v[0], v[1]];
    }
    const frame: ActorFrame = { buf: dest, anchor, emissive: [ramp('teal', 7), ramp('gold', 6)] };
    return { frame, joints: state.joints, groundShift };
  }
  private get undead() {
    return this.id === 'red_bride' || this.id === 'vampire_thrall';
  }
  private sample(flip?: boolean) {
    const left = flip ?? this.facing === 'left',
      key = [left, this.version, this.sampleTime()].join(':');
    if (this.key !== key || !this.cache) {
      this.key = key;
      this.cache = this.paint(left);
    }
    return this.cache;
  }
  frame(opts?: { flip?: boolean }) {
    return this.sample(opts?.flip).frame;
  }
  draw(target: PixelBuffer, x: number, y: number, o: DrawOptions = {}) {
    const { buf, anchor, emissive } = this.frame(o);
    const dx = Math.round(x - anchor[0]),
      dy = Math.round(y - anchor[1]);
    target.blit(buf, dx, dy);
    if (o.emissive || o.occlusion) {
      for (let j = Math.max(0, -dy); j < Math.min(buf.h, target.h - dy); j++)
        for (let i = Math.max(0, -dx); i < Math.min(buf.w, target.w - dx); i++) {
          const c = buf.get(i, j);
          if (c >>> 24) {
            const n = (j + dy) * target.w + i + dx;
            if (o.emissive) o.emissive[n] = Number(emissive.includes(c));
            if (o.occlusion) o.occlusion[n] = 1;
          }
        }
    }
  }
  attach(point: AttachPoint, opts?: { flip?: boolean }): Point | undefined {
    if (point === 'anchor') return [0, 0];
    const { frame, joints } = this.sample(opts?.flip);
    if (point === 'overhead') {
      const b = frame.buf.bounds();
      return [0, b ? b.y - frame.anchor[1] - 4 : -this.height];
    }
    if (this.parts[point as CreaturePartId] === 'severed') return;
    const j = joints[point];
    if (j) return [j[0] - frame.anchor[0], j[1] - frame.anchor[1]];
  }
  lights(x: number, y: number, opts?: { flip?: boolean }): Light[] {
    const out: Light[] = [];
    const add = (p: AttachPoint, radius: number, color: Light['color'], intensity: number) => {
      const d = this.attach(p, opts);
      if (d) out.push({ x: x + d[0], y: y + d[1], radius, color, intensity, seed: this.variant });
    };
    if (this.id === 'vampire_thrall') add('eyeL', 15, LIGHT.ghost, 0.24);
    if (this.id === 'vicar_sanguis' && this.phase === 0) add('weaponTip', 18, LIGHT.candle, 0.4);
    if (this.statuses.includes('burn')) add('chest', 36, LIGHT.torch, 0.6);
    if (
      this.anim === 'cast' &&
      this.time > this.timing('cast').duration * 0.25 &&
      this.time < this.timing('cast').duration * 0.58
    )
      add('weapon', 28, LIGHT.blood, 0.6);
    return out;
  }
  detach(part: CreaturePartId) {
    if (
      this.parts[part] === 'severed' ||
      part === 'torso' ||
      part === 'mass' ||
      part === 'wingL' ||
      (this.id === 'bleeding_saint' && part === 'head')
    )
      return;
    const { frame, joints } = this.paint(this.facing === 'left', part),
      p = joints[part],
      b = frame.buf.bounds();
    if (!p || !b) return;
    this.setParts({ [part]: 'severed' });
    return {
      buf: frame.buf.crop(b.x, b.y, b.w, b.h),
      part,
      blood: this.undead ? ('undead' as const) : ('fresh' as const),
      pivot: [p[0] - b.x, p[1] - b.y] as Point,
      from: [p[0] - frame.anchor[0], p[1] - frame.anchor[1]] as Point,
    };
  }
}
export const actors: Partial<Record<CreatureId, ActorFactory>> = Object.fromEntries(
  kindList.map((k) => [k, (opts?: ActorOptions) => new CathedralActor(k, opts)]),
);
