// Shared humanoid animation building blocks (skeletons, ghoul, acolyte, grave knight, thrall, the Bone Warden).
//
// A `HStyle` is a stance: own angles for the trunk (pelvis, torso, neck, head, hands, jaw: "+ = forward") and WORLD
// directions for the limbs and weapons (see kit/pose.ts). Key poses are stated as differences from that stance, so
// a clip written once reads correctly on every body. `finishAnims()` wraps the clips with what lost parts do to a
// body: a lost weapon arm hands the strike to the other arm, a lost leg leaves the body balancing on the other (or
// sitting on its pelvis), and whatever the legs do, the lowest foot stays on the floor line.

import { ease, sampleClip, stepTime, type Clip, type Ease, type Pose, type Skeleton } from '../../../pixel/rig';
import type { Anim, AnimContext } from './model';
import { ground, nudge, swapChains, world, wpose, type Angles } from './pose';

export const UP = Math.PI;
export const FWD = Math.PI / 2;
export const BACK = -Math.PI / 2;

export interface HStyle {
  sk: Skeleton;
  /** stance own angles: pelvis, torso, neck, head, hands, jaw... */
  trunk: Angles;
  /** stance world directions: arms, forearms, weapons, thighs, shins, feet */
  limbs: Angles;
  /** breathing period, ms */
  breath: number;
  /** hip height (for corpses resting on the floor) */
  hip: number;
  /** rig y of the lowest foot joint at rest (default -2) */
  floor?: number;
}

export type KeySpec = {
  at: number;
  /** trunk own-angle DIFFERENCES from the stance */
  trunk?: Angles;
  /** limb WORLD directions replacing the stance's */
  limbs?: Angles;
  root?: readonly [number, number];
  stretch?: Angles;
  ease?: Ease;
  /** absolute: ignore the stance entirely (corpses) */
  abs?: boolean;
};

export function key(st: HStyle, k: Omit<KeySpec, 'at' | 'ease'> = {}): Pose {
  if (k.abs) return wpose(st.sk, k.trunk ?? {}, k.limbs ?? {}, k.root ?? [0, 0], k.stretch);
  const trunk: Record<string, number> = { ...st.trunk };
  for (const [b, v] of Object.entries(k.trunk ?? {})) trunk[b] = (trunk[b] ?? 0) + v;
  return wpose(st.sk, trunk, { ...st.limbs, ...(k.limbs ?? {}) }, k.root ?? [0, 0], k.stretch);
}

const ARM_PAIRS = [['armF', 'armB'], ['foreF', 'foreB'], ['handF', 'handB']] as const;
const FEET = ['footF', 'footB'] as const;

export interface HAnim extends Anim {
  /** the near arm's strike passes to the far arm when the near arm is gone */
  swapArm?: boolean;
  /** root is absolute: no grounding, no leg adaptation (falls, corpses) */
  free?: boolean;
}

export interface ClipOpts {
  duration: number;
  loop?: boolean;
  fps?: number;
  /** named moments as fractions of the clip (like `at`); snapped to the frame grid with the keys */
  marks?: Record<string, number>;
  flash?: (t: number) => number;
  /** blade-tip smear between two fractions of the clip */
  smear?: { bone: string; from: number; to: number; start: number; end: number; colors?: readonly [number, number, number] };
  state?: HAnim['state'];
  hide?: HAnim['hide'];
  swapArm?: boolean;
  free?: boolean;
  /** layered on the sampled pose (tremble, jaw chatter) */
  layer?: (t: number, s: AnimContext) => { angles?: Angles; root?: readonly [number, number] };
}

/** An animation from stance-relative key poses. */
export function clip(st: HStyle, keys: readonly KeySpec[], o: ClipOpts): HAnim {
  const fps = o.fps ?? 12;
  const frame = 1000 / fps;
  // keys and marks sit ON frames: the frame shown at a mark's time is exactly its key pose
  const snap = (at: number): number => (at <= 0 || at >= 1 ? at : Math.min(1, (Math.round((at * o.duration) / frame) * frame) / o.duration));
  const c: Clip = {
    duration: o.duration,
    loop: o.loop ?? false,
    fps,
    // a free clip is not grounded per frame: its stance-relative keys are put on the floor here, once
    keys: keys.map((k) => ({ at: snap(k.at), ease: k.ease, pose: o.free && !k.abs ? ground(st.sk, key(st, k), FEET, { floor: st.floor }) : key(st, k) })),
  };
  const smoothClip: Clip = { ...c, fps: 0 };
  const marks: Record<string, number> = {};
  for (const [k, v] of Object.entries(o.marks ?? {})) marks[k] = Math.ceil(snap(v) * o.duration);
  const layered = (p: Pose, t: number, s: AnimContext): Pose => {
    if (!o.layer) return p;
    const l = o.layer(t, s);
    return nudge(p, l.angles ?? {}, l.root ?? [0, 0]);
  };
  return {
    duration: o.duration,
    loop: o.loop,
    marks: o.marks ? marks : undefined,
    flash: o.flash,
    smear: o.smear ? { ...o.smear, start: snap(o.smear.start) * o.duration, end: snap(o.smear.end) * o.duration } : undefined,
    state: o.state,
    hide: o.hide,
    swapArm: o.swapArm,
    free: o.free,
    pose: (t, s) => layered(sampleClip(c, t), t, s),
    smooth: (t, s) => layered(sampleClip(smoothClip, t), t, s),
  };
}

/** What lost parts do to a humanoid pose (see the file header). */
export function adapt(st: HStyle, a: HAnim, p: Pose, s: AnimContext): Pose {
  if (a.swapArm && s.gone.has('armF') && !s.gone.has('armB')) p = swapChains(p, ARM_PAIRS);
  if (a.free) return p;
  const legF = !s.gone.has('thighF');
  const legB = !s.gone.has('thighB');
  if (legF !== legB) {
    // balancing on one leg: it stands straight under the hips, the trunk leans over it, a nervous hop
    const leg = legF ? 'F' : 'B';
    const hop = Math.floor(stepTime(s.clock, 8) / 125) % 6 === 0 ? -2 : 0;
    p = world(st.sk, nudge(p, { torso: 0.1, pelvis: 0.04 }, [legF ? -2 : 2, hop]), { [`thigh${leg}`]: 0.07, [`shin${leg}`]: -0.05, [`foot${leg}`]: FWD });
  } else if (!legF && !legB) {
    // a torso on the floor: propped upright, still fighting
    p = nudge(p, { pelvis: -0.1, torso: -0.12 });
  }
  return ground(st.sk, p, FEET, { skip: s.gone, fallback: 'pelvis', fallbackY: -4, floor: st.floor });
}

/** Wrap a table of animations with the lost-part adaptation and the floor contact. */
export function finishAnims(st: HStyle, anims: Record<string, HAnim>, post?: (p: Pose, s: AnimContext, a: HAnim) => Pose): Record<string, Anim> {
  const out: Record<string, Anim> = {};
  for (const [name, a] of Object.entries(anims)) {
    const smooth = a.smooth;
    const fin = (p: Pose, s: AnimContext): Pose => {
      const q = adapt(st, a, p, s);
      return post ? post(q, s, a) : q;
    };
    out[name] = { ...a, pose: (t, s) => fin(a.pose(t, s), s), smooth: smooth ? (t, s) => fin(smooth(t, s), s) : undefined };
  }
  return out;
}

// ---- standard clips ---------------------------------------------------------------------------------------------

/** Two frames of DITHERED bone-white (ART_DIRECTION §8): heavy, then light. */
const hitFlash = (t: number): number => (t < 80 ? 0.8 : t < 165 ? 0.45 : 0);

/** Breathing idle: 1 px root bob, counter-rotating head, restless arms. `extra` adds per-creature motion. */
export function idleAnim(st: HStyle, extra?: (t: number, s: AnimContext) => Angles, amp = 1): HAnim {
  const P = st.breath;
  const base = key(st);
  return {
    duration: P * 4,
    loop: true,
    pose: (_t, s) => {
      const t = stepTime(s.clock, 8);
      const w = (ph: number, a: number) => a * amp * Math.sin((t / P) * Math.PI * 2 + ph);
      return nudge(
        base,
        {
          torso: w(0, 0.04),
          head: w(1, 0.06),
          armF: w(0.4, 0.06),
          foreF: w(0.8, 0.05),
          armB: w(0.2, -0.08),
          foreB: w(0.6, 0.1),
          ...(extra?.(t, s) ?? {}),
        },
        [0, Math.sin((t / P) * Math.PI * 2) > 0.2 ? 1 : 0],
      );
    },
  };
}

/** Shambling walk cycle (looping). `stride` = thigh swing in radians, `lean` = extra forward lean. */
export function walkAnim(st: HStyle, o: { period?: number; stride?: number; lean?: number; armSwing?: number; lift?: number; reverse?: boolean } = {}): HAnim {
  const period = o.period ?? 720;
  const stride = o.stride ?? 0.5;
  const swing = o.armSwing ?? 0.12;
  const base = st.limbs;
  return {
    duration: period,
    loop: true,
    marks: { step: Math.round(period * 0.25), step2: Math.round(period * 0.75) },
    pose: (t0) => {
      const t = stepTime(o.reverse ? period - (t0 % period) : t0, 10);
      const ph = (t / period) * Math.PI * 2;
      const leg = (p: number): [number, number] => {
        const th = 0.08 + stride * Math.sin(p);
        // the knee folds while the leg swings forward (cos > 0), stays straight while it pushes
        const bend = Math.max(0, Math.cos(p)) * 0.9 + 0.12;
        return [th, th - bend];
      };
      const [tf, sf] = leg(ph);
      const [tb, sb] = leg(ph + Math.PI);
      return key(st, {
        trunk: { torso: (o.lean ?? 0.08) + 0.03 * Math.sin(ph * 2), head: -0.04 * Math.sin(ph * 2) },
        limbs: {
          thighF: tf,
          shinF: sf,
          footF: FWD + Math.max(0, Math.cos(ph)) * -0.5,
          thighB: tb,
          shinB: sb,
          footB: FWD + Math.max(0, Math.cos(ph + Math.PI)) * -0.5,
          armF: (base.armF ?? 0) - swing * Math.sin(ph),
          foreF: (base.foreF ?? 0) - swing * Math.sin(ph),
          armB: (base.armB ?? 0) + swing * Math.sin(ph),
          foreB: (base.foreB ?? 0) + swing * Math.sin(ph),
        },
        root: [0, -(o.lift ?? 0) * Math.abs(Math.sin(ph))],
      });
    },
  };
}

/** Knocked back by a blow: flash, jerk, recover (~0.6 s). `k` scales the recoil (heavy bodies barely move). */
export function hitAnim(st: HStyle, k = 1, duration = 620): HAnim {
  const L = st.limbs;
  return clip(
    st,
    [
      { at: 0 },
      {
        at: 0.14,
        ease: ease.out,
        trunk: { torso: -0.6 * k, neck: -0.1 * k, head: -0.4 * k, jaw: -0.5 },
        limbs: { armF: (L.armF ?? 0) - 0.7 * k, foreF: (L.foreF ?? 0) - 0.5 * k, armB: (L.armB ?? 0) - 0.9 * k, foreB: (L.foreB ?? 0) - 0.6 * k, weaponF: (L.weaponF ?? 0) + 0.4 * k, thighB: (L.thighB ?? 0) - 0.3 * k, shinB: (L.shinB ?? 0) - 0.4 * k },
        root: [-5 * k, 0],
      },
      {
        at: 0.45,
        ease: ease.out,
        trunk: { torso: -0.25 * k, head: -0.1 * k, jaw: -0.2 },
        limbs: { armF: (L.armF ?? 0) - 0.3 * k, armB: (L.armB ?? 0) - 0.5 * k, thighB: (L.thighB ?? 0) - 0.25 * k, shinB: (L.shinB ?? 0) - 0.3 * k },
        root: [-6 * k, 0],
      },
      { at: 1, ease: ease.inOut },
    ],
    { duration, flash: hitFlash, marks: { recover: 0.45 } },
  );
}

/** Lean out of the way and come back (a miss against this body). */
export function dodgeAnim(st: HStyle, k = 1, duration = 520): HAnim {
  const L = st.limbs;
  return clip(
    st,
    [
      { at: 0 },
      { at: 0.3, ease: ease.out, trunk: { torso: -0.5 * k, pelvis: -0.12 * k, head: 0.2 * k }, limbs: { thighB: (L.thighB ?? 0) - 0.4 * k, shinB: (L.shinB ?? 0) - 0.5 * k, thighF: (L.thighF ?? 0) + 0.1, armF: (L.armF ?? 0) - 0.3 * k, armB: (L.armB ?? 0) - 0.5 * k }, root: [-9 * k, 0] },
      { at: 0.62, ease: ease.inOut, trunk: { torso: -0.4 * k, pelvis: -0.1 * k, head: 0.15 * k }, limbs: { thighB: (L.thighB ?? 0) - 0.35 * k, shinB: (L.shinB ?? 0) - 0.45 * k, armB: (L.armB ?? 0) - 0.4 * k }, root: [-8 * k, 0] },
      { at: 1, ease: ease.inOut },
    ],
    { duration },
  );
}

/** The loops and reactions every humanoid shares: walk, advance, retreat, hit, stagger, dodge, death, dead. */
export function stockAnims(st: HStyle, o: { walk?: Parameters<typeof walkAnim>[1]; recoil?: number; death?: Parameters<typeof deathAnims>[1]; staggerLimbs?: Angles } = {}): Record<string, HAnim> {
  const w = o.walk ?? {};
  const period = w.period ?? 720;
  return {
    walk: walkAnim(st, w),
    advance: walkAnim(st, { ...w, period: Math.round(period * 0.72), lean: (w.lean ?? 0.08) + 0.1, stride: (w.stride ?? 0.5) + 0.08 }),
    retreat: walkAnim(st, { ...w, period: Math.round(period * 0.9), lean: -0.06, reverse: true }),
    hit: hitAnim(st, o.recoil ?? 1),
    stagger: staggerAnim(st, o.recoil ?? 1, 1100, o.staggerLimbs),
    dodge: dodgeAnim(st, o.recoil ?? 1),
    ...deathAnims(st, o.death),
  };
}

/** Reeling: a long loss of balance (stuns, heavy crits): two steps back, weapon low, head lolling, then back. */
export function staggerAnim(st: HStyle, k = 1, duration = 1100, low: Angles = {}): HAnim {
  const L = st.limbs;
  return clip(
    st,
    [
      { at: 0 },
      {
        at: 0.12,
        ease: ease.out,
        trunk: { torso: -0.75 * k, head: -0.5 * k, jaw: -0.6 },
        limbs: { armF: (L.armF ?? 0) - 1.0 * k, foreF: (L.foreF ?? 0) - 0.9 * k, weaponF: (L.weaponF ?? 0) - 0.3, armB: (L.armB ?? 0) - 1.2 * k, foreB: (L.foreB ?? 0) - 0.7 * k, thighB: -0.6, shinB: -0.9, thighF: 0.5, shinF: 0.2 },
        root: [-7 * k, 0],
      },
      {
        at: 0.38,
        ease: ease.inOut,
        trunk: { torso: 0.35 * k, head: 0.5 * k, neck: 0.2, jaw: -0.3 },
        limbs: { armF: 0.1, foreF: 0.3, weaponF: 0.95, armB: 0.2, foreB: 0.4, thighF: 0.5, shinF: -0.5, thighB: -0.1, shinB: -0.6, ...low },
        root: [-9 * k, 0],
      },
      {
        at: 0.62,
        ease: ease.inOut,
        trunk: { torso: 0.45 * k, head: 0.6 * k, neck: 0.25, jaw: -0.15 },
        limbs: { armF: 0.2, foreF: 0.35, weaponF: 0.85, armB: 0.3, foreB: 0.5, thighF: 0.45, shinF: -0.55, thighB: 0, shinB: -0.55, ...low },
        root: [-8 * k, 0],
      },
      { at: 1, ease: ease.inOut },
    ],
    { duration, flash: hitFlash, marks: { recover: 0.62 } },
  );
}

/**
 * Death: the knees go, the body drops on its back, away from the blow, and lies there. Returns the fall and the
 * resting corpse (`dead`, a still frame). `spread` opens the arms on the floor.
 */
/** `scatter`: a dry skeleton comes apart when it lands (the skull parts from the spine; rigs draw the loose bones on `state.fallen`). */
export function deathAnims(st: HStyle, o: { duration?: number; arms?: Angles; trunk?: Angles; lie?: number; scatter?: boolean } = {}): { death: HAnim; dead: HAnim } {
  const lieY = st.hip - (o.lie ?? 4);
  const flat: KeySpec = {
    at: 1,
    abs: true,
    ease: ease.in,
    trunk: { pelvis: -1.5, torso: -0.04, neck: -0.12, head: -0.3, jaw: -0.6, ...(o.trunk ?? {}) },
    limbs: { thighF: FWD + 0.04, shinF: FWD + 0.02, footF: FWD + 1.0, thighB: FWD + 0.02, shinB: FWD + 0.1, footB: FWD + 0.8, armF: BACK - 0.2, foreF: BACK - 0.05, weaponF: BACK - 0.1, armB: BACK - 0.05, foreB: BACK - 0.5, weaponB: 0, ...(o.arms ?? {}) },
    root: [-10, lieY],
    stretch: o.scatter ? { neck: 2.9 } : undefined,
  };
  const duration = o.duration ?? 900;
  const landed = Math.ceil((Math.round((0.82 * duration) / (1000 / 12)) * (1000 / 12)));
  const L = st.limbs;
  const death = clip(
    st,
    [
      { at: 0 },
      {
        at: 0.16,
        ease: ease.out,
        trunk: { torso: -0.7, head: -0.6, jaw: -0.8 },
        limbs: { armF: (L.armF ?? 0) - 1.2, foreF: (L.foreF ?? 0) - 1.0, armB: (L.armB ?? 0) - 1.3, foreB: (L.foreB ?? 0) - 0.8, weaponF: (L.weaponF ?? 0) + 0.6 },
        root: [-5, 0],
      },
      {
        // the knees fold: sitting back on the heels for an instant
        at: 0.5,
        ease: ease.inOut,
        trunk: { pelvis: -0.45, torso: -0.5, head: -0.5, jaw: -0.9 },
        limbs: { thighF: 1.1, shinF: -0.5, thighB: 0.8, shinB: -0.8, armF: -1.0, foreF: -0.6, armB: -1.3, foreB: -0.9, weaponF: 0.4 },
        root: [-8, 0],
      },
      // sat down hard, legs out in front, the trunk still going over
      {
        at: 0.68,
        abs: true,
        ease: ease.in,
        trunk: { pelvis: -0.75, torso: -0.3, neck: -0.2, head: -0.4, jaw: -0.9 },
        limbs: { thighF: FWD + 0.1, shinF: FWD - 0.02, footF: FWD + 1.0, thighB: FWD + 0.04, shinB: FWD + 0.12, footB: FWD + 0.8, armF: -1.1, foreF: -0.7, weaponF: 0.9, armB: -1.4, foreB: -1.0, weaponB: BACK },
        root: [-9, lieY],
      },
      { ...flat, at: 0.82 },
      // one bounce of the limbs as it settles
      { ...flat, at: 0.9, root: [-10, lieY - 1], ease: ease.out },
      flat,
    ],
    { duration, flash: hitFlash, marks: { collapse: 0.82 }, free: true, state: (t) => ({ fallen: t >= landed - 1 ? 1 : 0 }) },
  );
  const dead = clip(st, [{ ...flat, at: 0 }], { duration: 1000, loop: true, free: true, state: () => ({ fallen: 1 }) });
  return { death, dead };
}

