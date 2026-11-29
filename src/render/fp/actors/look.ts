// The shared enemy-billboard contract (board #24, adopted by every biome shard; the registry owns this copy):
// a POSE clip (idle, attack, cast, hit, block, dodge, dying, dead) at a time, plus a BODY state derived purely
// from the sim (part conditions, eyes, wounds, dismember events, statuses). Biome modules export
// `renderFpActor(id, FpActorOptions)` and `fpActorClip(id, pose)`; `actors/index.ts` dispatches.
//
//   let body = fpBodyFromCombatant(combatant);                  // fight start / load
//   body = fpBodyReduce(body, event);                           // each CombatEvent whose target is that combatant
//   renderFpActor('fishman', { rank: 1, pose: 'attack', tMs: msSincePoseStart, body });
//
// Pure and deterministic: no DOM, no clock.

import type { CreaturePartId, EyeId, EyeState, StatusId } from '../../../data/ids';
import type { CombatEvent, PartCondition } from '../../../sim/types';
import type { FpSprite } from '../types';

/** Battle rank index: 0 = rank 1 (nearest) … 3 = rank 4. */
export type FpRank = 0 | 1 | 2 | 3;

/** What the creature does. Loops: idle, block. One-shots (tMs = ms since the pose started): the rest. */
export type FpActorPose = 'idle' | 'attack' | 'cast' | 'hit' | 'block' | 'dodge' | 'dying' | 'dead';
export const FP_ACTOR_POSES: readonly FpActorPose[] = ['idle', 'attack', 'cast', 'hit', 'block', 'dodge', 'dying', 'dead'];

/**
 * Visible damage. `parts` by sim part id (CombatantPart.condition): head 'severed' = decapitated, torso
 * 'mangled' = disembowelled / ribs open, a lost leg → kneeling, both legs → crawling; non-humanoid ids (foreL,
 * tail, tentacle, extraArmL, mass, maw …) where the body has them. Every combination is legal.
 */
export interface FpBodyState {
  parts?: Partial<Record<CreaturePartId, PartCondition>>;
  /** the creature's own left / right (screen right / left: it faces the camera) */
  eyes?: Partial<Record<EyeId, EyeState>>;
  /** lower jaw torn off / hanging */
  jaw?: boolean;
  /** 0..1: scorched → charred */
  burn?: number;
  /** open wounds pump (stumps spurt arterial pulses) */
  bleed?: boolean;
  /** registry addition (additive): whole-body hp share 0..1, so cuts and blood accumulate as it drops */
  hpFrac?: number;
  /** registry addition: the head was crushed (dismember `gib` on the head) rather than cut off */
  pulped?: boolean;
}

export interface FpActorOptions {
  rank: FpRank;
  pose: FpActorPose;
  /** ms since the pose started (idle / block: free-running loop time) */
  tMs: number;
  body?: FpBodyState;
  /** boss phase form (BossPhaseDef.form) */
  form?: string;
  seed?: number;
}

/** Clip timing of a pose: length, when the blow connects (attack), when the spell leaves the hands (cast). */
export interface FpActorClip {
  ms: number;
  impactMs?: number;
  releaseMs?: number;
  /** stepped frames in the clip (10 fps) */
  frames?: number;
  loop?: boolean;
}

/** What a biome module exports for the registry. */
export interface FpActorModule {
  readonly ids: readonly string[];
  renderFpActor(id: string, o: FpActorOptions): FpSprite;
  fpActorClip?(id: string, pose: FpActorPose): FpActorClip;
}

/** Default clips (10 fps): attack = 3-frame held telegraph → smear → impact hold → longer recovery (STYLE v2 §16). */
export const FP_DEFAULT_CLIPS: Readonly<Record<FpActorPose, FpActorClip>> = {
  idle: { ms: 1600, frames: 16, loop: true },
  attack: { ms: 1000, impactMs: 500, frames: 10 },
  cast: { ms: 1200, impactMs: 700, releaseMs: 700, frames: 12 },
  hit: { ms: 600, frames: 6 },
  block: { ms: 1200, frames: 12, loop: true },
  dodge: { ms: 600, frames: 6 },
  dying: { ms: 1000, frames: 10 },
  dead: { ms: 0, frames: 1 },
};

/** Head hp share at or below which the face reads torn (jaw off). */
export const FP_JAW_TORN_AT = 0.35;
/** Torso hp share at or below which the belly reads opened (torso 'mangled'). */
export const FP_TORSO_OPEN_AT = 0.3;

/** The part shape `fpBodyFromCombatant` reads (a sim `CombatantPart` fits). */
export interface FpPartLike {
  id: CreaturePartId;
  hp: number;
  maxHp: number;
  condition: PartCondition;
}

/** The combatant shape it reads (a sim `Combatant` fits). */
export interface FpCombatantLike {
  parts: readonly FpPartLike[];
  statuses?: readonly { status: StatusId | string; severity?: string; stacks?: number }[];
  eyes?: Partial<Record<EyeId, EyeState>>;
  hp?: number;
  maxHp?: number;
}

/** The condition a part SHOWS: the sim keeps vital head / torso 'ok' to the end, so thresholds open them. */
function shownCondition(id: CreaturePartId, hp: number, maxHp: number, condition: PartCondition): PartCondition {
  if (condition !== 'ok') return condition;
  const share = maxHp > 0 ? hp / maxHp : 1;
  if (id === 'torso' && share <= FP_TORSO_OPEN_AT) return 'mangled';
  if (id !== 'head' && id !== 'torso' && hp <= 0) return 'mangled';
  return 'ok';
}

/** The body state of a combatant from its parts, statuses and eyes. Pure. */
export function fpBodyFromCombatant(c: FpCombatantLike, extra: { eyes?: Partial<Record<EyeId, EyeState>>; burn?: number } = {}): FpBodyState {
  const parts: Partial<Record<CreaturePartId, PartCondition>> = {};
  let jaw = false;
  for (const p of c.parts) {
    const cond = shownCondition(p.id, p.hp, p.maxHp, p.condition);
    if (cond !== 'ok') parts[p.id] = cond;
    if (p.id === 'head' && p.condition !== 'severed' && p.maxHp > 0 && p.hp / p.maxHp <= FP_JAW_TORN_AT) jaw = true;
  }
  const out: FpBodyState = { parts };
  if (jaw) out.jaw = true;
  const eyes = extra.eyes ?? c.eyes;
  if (eyes) out.eyes = { ...eyes };
  let burn = extra.burn ?? 0;
  for (const s of c.statuses ?? []) {
    if (s.status === 'bleed') out.bleed = true;
    if (s.status === 'burn') burn = Math.max(burn, Math.min(1, 0.35 + 0.15 * (s.stacks ?? 1)));
  }
  if (burn > 0) out.burn = burn;
  if (c.maxHp && c.maxHp > 0 && c.hp !== undefined) out.hpFrac = Math.max(0, Math.min(1, c.hp / c.maxHp));
  return out;
}

function clone(b: FpBodyState): FpBodyState {
  const n: FpBodyState = { ...b, parts: { ...(b.parts ?? {}) } };
  if (b.eyes) n.eyes = { ...b.eyes };
  return n;
}

/**
 * Fold one CombatEvent (whose `target` is this combatant) into its body state. Pure: returns a new object, or
 * the same one when nothing visible changed.
 *  - `partDamaged`: condition + thresholds (torso ≤ 30 % → opened, head ≤ 35 % → jaw torn)
 *  - `dismember`: sever / decapitate → 'severed'; `gib` on the head → pulped skull; on the trunk → torso opened
 *  - `wound` eyeInjured / eyeLost: the named eye, else the creature's left eye first, then the right
 *  - `statusApplied` / `statusExpired`: bleed, burn; `death` by burn chars the body; `damage` updates hpFrac
 */
export function fpBodyReduce(b: FpBodyState, ev: CombatEvent): FpBodyState {
  switch (ev.type) {
    case 'partDamaged': {
      const cond = shownCondition(ev.part, ev.hp, ev.maxHp, ev.condition);
      const n = clone(b);
      const was = n.parts![ev.part];
      // nothing grows back: a severed part stays severed, an opened torso stays open
      if (was === 'severed' || (was === 'mangled' && cond === 'ok')) {
        /* keep */
      } else if (cond === 'ok') delete n.parts![ev.part];
      else n.parts![ev.part] = cond;
      if (ev.part === 'head' && ev.maxHp > 0 && ev.hp / ev.maxHp <= FP_JAW_TORN_AT && ev.condition !== 'severed') n.jaw = true;
      return n;
    }
    case 'dismember': {
      const n = clone(b);
      if (ev.kind === 'gib' && ev.role === 'head') {
        n.parts![ev.part] = 'severed';
        n.pulped = true;
      } else if (ev.kind === 'gib' && (ev.role === 'torso' || ev.role === 'mass')) n.parts![ev.part] = 'mangled';
      else n.parts![ev.part] = 'severed';
      n.bleed = true;
      return n;
    }
    case 'wound': {
      if (ev.wound !== 'eyeInjured' && ev.wound !== 'eyeLost') return b;
      const n = clone(b);
      const eyes = (n.eyes ??= {});
      const st: EyeState = ev.wound === 'eyeLost' ? 'lost' : 'injured';
      const L = eyes.eyeL ?? 'intact';
      const eye: EyeId = ev.eye ?? (L === 'lost' ? 'eyeR' : L === 'intact' || st === 'lost' ? 'eyeL' : 'eyeR');
      if (eyes[eye] !== 'lost') eyes[eye] = st;
      return n;
    }
    case 'statusApplied': {
      if (ev.status === 'bleed') return b.bleed ? b : { ...clone(b), bleed: true };
      if (ev.status === 'burn') return { ...clone(b), burn: Math.max(b.burn ?? 0, Math.min(1, 0.35 + 0.15 * ev.stacks)) };
      return b;
    }
    case 'statusExpired': {
      if (ev.status === 'bleed' && b.bleed) return { ...clone(b), bleed: false };
      return b;
    }
    case 'damage': {
      if (ev.damageType === 'fire' && (b.burn ?? 0) < 0.3) return { ...clone(b), burn: 0.3 };
      return b;
    }
    case 'death':
      return ev.cause === 'burn' ? { ...clone(b), burn: 1 } : b;
    default:
      return b;
  }
}

/** Short stable key of a body state (sprite caches). `hpFrac` is bucketed in quarters. */
export function fpBodyKey(b: FpBodyState | undefined): string {
  if (!b) return '-';
  const parts = Object.entries(b.parts ?? {})
    .filter(([, c]) => c && c !== 'ok')
    .sort(([a], [z]) => (a < z ? -1 : 1))
    .map(([k, c]) => `${k}${c === 'severed' ? 's' : 'm'}`)
    .join('');
  const e = (s: EyeState | undefined) => (s === 'lost' ? 'l' : s === 'injured' ? 'i' : '0');
  const hp = b.hpFrac === undefined ? 'x' : String(Math.min(3, Math.floor(b.hpFrac * 4)));
  return `${parts}|${e(b.eyes?.eyeL)}${e(b.eyes?.eyeR)}${b.jaw ? 'j' : ''}${b.pulped ? 'p' : ''}${b.bleed ? 'b' : ''}${Math.round((b.burn ?? 0) * 4)}${hp}`;
}

/** Condition of a part in a body state ('ok' when absent). */
export function partOf(b: FpBodyState | undefined, id: CreaturePartId): PartCondition {
  return b?.parts?.[id] ?? 'ok';
}

/** Legacy billboard states (STYLE.md §6) → pose + body, for shards that only have the old states. */
export type FpLegacyState = 'idle' | 'hit' | 'severed_arm' | 'decapitated' | 'eye_gouged' | 'dead';
export function fpLegacyToActor(state: FpLegacyState): { pose: FpActorPose; body: FpBodyState } {
  switch (state) {
    case 'hit':
      return { pose: 'hit', body: {} };
    case 'severed_arm':
      return { pose: 'idle', body: { parts: { armR: 'severed' }, bleed: true } };
    case 'decapitated':
      return { pose: 'idle', body: { parts: { head: 'severed' }, bleed: true } };
    case 'eye_gouged':
      return { pose: 'idle', body: { eyes: { eyeL: 'lost' } } };
    case 'dead':
      return { pose: 'dead', body: {} };
    default:
      return { pose: 'idle', body: {} };
  }
}

/** Pose + body → the closest legacy state (for shards that only render the old states). */
export function fpActorToLegacy(pose: FpActorPose, body: FpBodyState | undefined): FpLegacyState {
  if (pose === 'dead' || pose === 'dying') return 'dead';
  if (partOf(body, 'head') === 'severed') return 'decapitated';
  if (partOf(body, 'armL') === 'severed' || partOf(body, 'armR') === 'severed') return 'severed_arm';
  if (body?.eyes?.eyeL === 'lost' || body?.eyes?.eyeR === 'lost' || body?.eyes?.eyeL === 'injured' || body?.eyes?.eyeR === 'injured') return 'eye_gouged';
  if (pose === 'hit') return 'hit';
  return 'idle';
}
