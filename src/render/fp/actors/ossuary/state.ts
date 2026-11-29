// Body / pose state of an enemy billboard (board #24, shared shape with the cathedral shard): pure data the
// combat view derives from the sim and hands to `renderFpActor`. Everything here is DOM-free and pure.
//
//   const body = fpBodyFromCombatant(combatant, { eyes: { eyeL: 'lost' }, statuses: ['burning'] });
//   renderFpActor('grave_knight', { rank: 0, pose: 'attack', tMs: msSinceSkillUsed, body });
//
// What the sim can destroy and how it reads on the sprite:
//   parts.armL / armR  'mangled' → the arm hangs broken and bloody · 'severed' → a stump that spurts (living) or oozes
//   parts.legL / legR  'mangled' → limps, weight off it · one 'severed' → kneels on the other · both → crawls
//   parts.head         'mangled' → split scalp / cracked skull · 'severed' → decapitated (neck stump pulses)
//   parts.torso        'mangled' → disembowelled (living) / ribs caved in (undead)
//   eyes.eyeL / eyeR   'injured' → bloodied, swollen shut · 'lost' → gouged socket
//   jaw                torn jaw hanging by a strip (also implied by a mangled head on the jaw-heavy creatures)
//   burn 0..1          charring, blistered skin, smouldering embers
//   bleed              stumps spurt in arterial pulses instead of dripping
// Boss parts (tail, mass, maw, extraHead, tentacle, core, foreL/foreR) are read by the boss painters.

import type { CreaturePartId, EyeId, EyeState, StatusId } from '../../../../data/ids';
import type { PartCondition } from '../../../../sim/types';
import type { FpRank } from './types';

/** What the enemy is doing (clip). Every pose but `idle` and `dead` is a one-shot clip timed from its start. */
export type FpActorPose = 'idle' | 'attack' | 'cast' | 'hit' | 'block' | 'dodge' | 'dying' | 'dead';
export const FP_ACTOR_POSES: readonly FpActorPose[] = ['idle', 'attack', 'cast', 'hit', 'block', 'dodge', 'dying', 'dead'];

/** Damage the body shows: pure data derived from the sim (`fpBodyFromCombatant`). */
export interface FpBodyState {
  /** CombatantPart.condition by part id; missing = 'ok'. */
  parts?: Partial<Record<CreaturePartId, PartCondition>>;
  /** `wound` events eyeInjured / eyeLost. */
  eyes?: Partial<Record<EyeId, EyeState>>;
  /** lower jaw torn off / hanging */
  jaw?: boolean;
  /** 0..1 charring (burning status, fire damage) */
  burn?: number;
  /** stumps spurt (bleed status) */
  bleed?: boolean;
  /** registry addition: whole-body hp share 0..1 — cuts and blood accumulate on the body as it drops */
  hpFrac?: number;
  /** registry addition: the head was crushed (a `gib` on the head) rather than cut off */
  pulped?: boolean;
}

export interface FpActorOptions {
  rank: FpRank;
  pose: FpActorPose;
  /** ms since the pose started (idle loops; one-shot clips hold their last frame) */
  tMs: number;
  body?: FpBodyState;
  /** boss phase form (BossPhaseDef.form): 'unbound', 'ravenous', 'chorus', 'crescendo' */
  form?: string;
  /** variation / phase seed (default 0) */
  seed?: number;
}

/** Timing of a clip (ms) and its key moments: `impactMs` (the blow lands), `releaseMs` (a projectile / spell leaves). */
export interface FpActorClip {
  ms: number;
  frames: number;
  loop: boolean;
  impactMs?: number;
  releaseMs?: number;
}

/** The parts of a body plan that can visibly change. */
export const ARM_IDS = ['armL', 'armR'] as const;
export const LEG_IDS = ['legL', 'legR'] as const;

/**
 * The body state of a combatant (pure). `extra.eyes` from `wound` events (enemies carry no eye record),
 * `extra.statuses` adds charring (burn) and spurting stumps (bleed), `extra.burn` overrides the charring amount.
 */
export function fpBodyFromCombatant(
  c: { parts: readonly { id: CreaturePartId; condition: PartCondition }[]; statuses?: readonly { id: StatusId }[] },
  extra: { eyes?: Partial<Record<EyeId, EyeState>>; statuses?: readonly StatusId[]; burn?: number; jaw?: boolean } = {},
): FpBodyState {
  const parts: Partial<Record<CreaturePartId, PartCondition>> = {};
  for (const p of c.parts) if (p.condition !== 'ok') parts[p.id] = p.condition;
  const st = new Set<string>([...(extra.statuses ?? []), ...(c.statuses ?? []).map((s) => s.id)]);
  const out: FpBodyState = {};
  if (Object.keys(parts).length) out.parts = parts;
  if (extra.eyes && Object.values(extra.eyes).some((e) => e && e !== 'intact')) out.eyes = { ...extra.eyes };
  const burn = extra.burn ?? (st.has('burn') ? 0.6 : 0);
  if (burn > 0) out.burn = Math.min(1, burn);
  if (st.has('bleed')) out.bleed = true;
  if (extra.jaw) out.jaw = true;
  return out;
}

/** Condition of a part (default ok). */
export function partOf(b: FpBodyState | undefined, id: CreaturePartId): PartCondition {
  return b?.parts?.[id] ?? 'ok';
}
/** A part is gone (a crushed head counts as gone). */
export const isSevered = (b: FpBodyState | undefined, id: CreaturePartId): boolean => partOf(b, id) === 'severed' || (id === 'head' && !!b?.pulped);
export const isMangled = (b: FpBodyState | undefined, id: CreaturePartId): boolean => partOf(b, id) === 'mangled';
export const eyeOf = (b: FpBodyState | undefined, id: EyeId): EyeState => b?.eyes?.[id] ?? 'intact';

/** Leg stance from the leg parts: two legs, one lost (kneel on the other), both lost (crawl). */
export type FpStance = 'stand' | 'limp' | 'kneel' | 'crawl';
export function stanceOf(b: FpBodyState | undefined, legs: readonly CreaturePartId[] = LEG_IDS): FpStance {
  const lost = legs.filter((l) => isSevered(b, l)).length;
  if (lost >= 2) return 'crawl';
  if (lost === 1) return 'kneel';
  return legs.some((l) => isMangled(b, l)) ? 'limp' : 'stand';
}

/** Stable cache key of a body state ('' for an intact body). */
export function bodyKey(b: FpBodyState | undefined): string {
  if (!b) return '';
  const parts = b.parts ? Object.entries(b.parts).filter(([, v]) => v && v !== 'ok').sort(([a], [c]) => (a < c ? -1 : 1)).map(([k, v]) => `${k}=${v![0]}`).join(',') : '';
  const eyes = b.eyes ? Object.entries(b.eyes).filter(([, v]) => v && v !== 'intact').sort(([a], [c]) => (a < c ? -1 : 1)).map(([k, v]) => `${k}=${v![0]}`).join(',') : '';
  const burn = b.burn ? Math.round(Math.min(1, b.burn) * 4) : 0;
  const cuts = hpCuts(b);
  const k = `${parts}|${eyes}|${b.jaw ? 'j' : ''}${burn ? `b${burn}` : ''}${b.bleed ? 's' : ''}${cuts ? `c${cuts}` : ''}${b.pulped ? 'p' : ''}`;
  return k === '||' ? '' : k;
}

/** How many wounds the body shows for its hp share (0 at full hp … 6 near death). */
export function hpCuts(b: FpBodyState | undefined): number {
  const h = b?.hpFrac;
  if (h === undefined || h >= 0.95) return 0;
  return Math.min(6, Math.max(1, Math.round((1 - h) * 6.5)));
}

/** Legacy enemy states (renderFpEnemy) as pose + body. */
export type FpLegacyState = 'idle' | 'hit' | 'severed_arm' | 'decapitated' | 'eye_gouged' | 'dead';
export function legacyToActor(state: FpLegacyState): { pose: FpActorPose; body?: FpBodyState } {
  switch (state) {
    case 'severed_arm':
      return { pose: 'idle', body: { parts: { armL: 'severed' } } };
    case 'decapitated':
      return { pose: 'idle', body: { parts: { head: 'severed' } } };
    case 'eye_gouged':
      return { pose: 'idle', body: { eyes: { eyeR: 'lost' } } };
    default:
      return { pose: state };
  }
}
