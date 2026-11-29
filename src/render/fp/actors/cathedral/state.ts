// What a cathedral billboard shows, as pure data: the pose (what it is doing) and the body (what is left of it).
// `bodyFromCombatant` maps the sim's part conditions, eye wounds and statuses onto the body; `legacyState` maps
// the first catalog's six states onto pose + body. Everything here is DOM-free and deterministic.

import type { CreaturePartId, EyeId, EyeState, StatusId } from '../../../../data/ids';
import type { PartCondition } from '../../../../sim/types';

/** What the creature is doing. `tMs` of a one-shot pose counts from its start; idle (and block) loop. */
export type ActorPose = 'idle' | 'attack' | 'cast' | 'hit' | 'block' | 'dodge' | 'dying' | 'dead';
export const ACTOR_POSES: readonly ActorPose[] = ['idle', 'attack', 'cast', 'hit', 'block', 'dodge', 'dying', 'dead'];

/** The sim-facing body: part conditions as the sim keeps them, plus the eye / jaw / burn / bleed extras. */
export interface BodyState {
  /** `CombatantPart.condition` per part id; missing = 'ok'. head 'severed' = decapitated, torso 'mangled' = disembowelled. */
  parts?: Partial<Record<CreaturePartId, PartCondition>>;
  /** eye wounds (`wound` events eyeInjured / eyeLost with `eye`) */
  eyes?: Partial<Record<EyeId, EyeState>>;
  /** lower jaw torn off (a mangled head also implies it) */
  jaw?: boolean;
  /** charring 0..1 (burn status: ~0.4; burned to death: 1) */
  burn?: number;
  /** open wounds pump (bleed status): stumps spurt in pulses */
  bleed?: boolean;
  /** 0..1 of its hit points left: cuts accumulate on the body as it drops */
  hpFrac?: number;
  /** the head crushed (a `gib` on the head): skull shards, a dangling half-jaw */
  pulped?: boolean;
}

export type Cond = PartCondition;

/** Normalised gore flags the painters read. Index 0 = the creature's RIGHT (screen left), 1 = its LEFT. */
export interface Gore {
  arm: [Cond, Cond];
  leg: [Cond, Cond];
  head: Cond;
  torso: Cond;
  eye: [EyeState, EyeState];
  jaw: boolean;
  burn: number;
  bleed: boolean;
  /** cuts on the body (0..6, from hpFrac) */
  cuts: number;
  pulped: boolean;
  /** boss parts beyond the humanoid plan (extraArmL, wingL, mass, tail…) */
  extra: Partial<Record<CreaturePartId, Cond>>;
}

const BEAST: Partial<Record<CreaturePartId, ['arm' | 'leg', 0 | 1]>> = {
  foreR: ['arm', 0],
  foreL: ['arm', 1],
  hindR: ['leg', 0],
  hindL: ['leg', 1],
};

/** Normalise a body state (missing = intact). */
export function goreOf(body: BodyState | undefined): Gore {
  const g: Gore = { arm: ['ok', 'ok'], leg: ['ok', 'ok'], head: 'ok', torso: 'ok', eye: ['intact', 'intact'], jaw: false, burn: 0, bleed: false, cuts: 0, pulped: false, extra: {} };
  if (!body) return g;
  for (const [id, cond] of Object.entries(body.parts ?? {}) as [CreaturePartId, Cond][]) {
    if (!cond || cond === 'ok') continue;
    if (id === 'armR') g.arm[0] = cond;
    else if (id === 'armL') g.arm[1] = cond;
    else if (id === 'legR') g.leg[0] = cond;
    else if (id === 'legL') g.leg[1] = cond;
    else if (id === 'head') g.head = cond;
    else if (id === 'torso') g.torso = cond;
    else if (BEAST[id]) {
      const [k, i] = BEAST[id]!;
      g[k][i] = cond;
    } else g.extra[id] = cond;
  }
  if (body.eyes?.eyeR) g.eye[0] = body.eyes.eyeR;
  if (body.eyes?.eyeL) g.eye[1] = body.eyes.eyeL;
  g.jaw = !!body.jaw || g.head === 'mangled';
  g.burn = Math.max(0, Math.min(1, body.burn ?? 0));
  g.bleed = !!body.bleed;
  g.cuts = body.hpFrac === undefined ? 0 : Math.max(0, Math.min(6, Math.round((1 - body.hpFrac) * 7)));
  g.pulped = !!body.pulped;
  if (g.pulped) g.head = 'severed';
  return g;
}

/** Stable cache key of a body. */
export function goreKey(g: Gore): string {
  const ch = (x: Cond) => (x === 'ok' ? 'o' : x === 'mangled' ? 'm' : 's');
  const ey = (x: EyeState) => (x === 'intact' ? 'o' : x === 'injured' ? 'i' : 'l');
  const ex = Object.entries(g.extra)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}${ch(v!)}`)
    .join('');
  return `${ch(g.arm[0])}${ch(g.arm[1])}${ch(g.leg[0])}${ch(g.leg[1])}${ch(g.head)}${ch(g.torso)}${ey(g.eye[0])}${ey(g.eye[1])}${g.jaw ? 'j' : ''}${g.burn ? `b${Math.round(g.burn * 4)}` : ''}${g.bleed ? 'x' : ''}${g.cuts ? `c${g.cuts}` : ''}${g.pulped ? 'p' : ''}${ex}`;
}

/**
 * The body a combatant shows, from the sim: part conditions (`CombatantPart.condition`), the eye wounds seen in
 * `wound` events, and live statuses (`burn` chars it, `bleed` makes stumps pump). Pure.
 */
export function bodyFromCombatant(
  c: { parts: readonly { id: CreaturePartId; condition: PartCondition }[] },
  extra: { eyes?: Partial<Record<EyeId, EyeState>>; statuses?: readonly StatusId[]; burn?: number; jaw?: boolean } = {},
): BodyState {
  const parts: Partial<Record<CreaturePartId, PartCondition>> = {};
  for (const p of c.parts) if (p.condition !== 'ok') parts[p.id] = p.condition;
  const st = new Set(extra.statuses ?? []);
  const out: BodyState = { parts };
  if (extra.eyes) out.eyes = { ...extra.eyes };
  if (extra.jaw) out.jaw = true;
  const burn = extra.burn ?? (st.has('burn') ? 0.4 : 0);
  if (burn > 0) out.burn = burn;
  if (st.has('bleed')) out.bleed = true;
  return out;
}

/** The first catalog's states (still used by the scenes), as pose + body. */
export type LegacyState = 'idle' | 'hit' | 'severed_arm' | 'decapitated' | 'eye_gouged' | 'dead';
export const LEGACY_STATES: readonly LegacyState[] = ['idle', 'hit', 'severed_arm', 'decapitated', 'eye_gouged', 'dead'];
export function legacyState(s: LegacyState): { pose: ActorPose; body: BodyState } {
  switch (s) {
    case 'severed_arm':
      return { pose: 'idle', body: { parts: { armL: 'severed' }, bleed: true } };
    case 'decapitated':
      return { pose: 'idle', body: { parts: { head: 'severed' }, bleed: true } };
    case 'eye_gouged':
      return { pose: 'idle', body: { eyes: { eyeR: 'lost' } } };
    case 'hit':
      return { pose: 'hit', body: {} };
    case 'dead':
      return { pose: 'dead', body: {} };
    default:
      return { pose: 'idle', body: {} };
  }
}
