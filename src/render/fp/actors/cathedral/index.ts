// Crimson Cathedral enemy billboards for the first-person view (STYLE RULES v2): blood_cultist, flagellant_zealot,
// beast_hound, crimson_priest, vampire_thrall, executioner and the bosses vicar_sanguis (+ vicar_sanguis_beast,
// his beast form), bleeding_saint, red_bride. Every frame is painted natively for its rank distance from a rig
// (never resampled), in any pose — idle, attack, cast, hit, block, dodge, dying, dead — with whatever the sim has
// destroyed: severed / mangled arms and legs (kneeling, crawling), beheading, gouged eyes, a torn jaw, an opened
// belly, burns, pumping stumps, in any combination.
//
//   renderFpActor(id, { rank, pose, tMs, body, form })     // FpSprite, origin on the floor between the feet
//   bodyFromCombatant(combatant, { eyes, statuses })        // sim → BodyState (pure)
//   fpActorClip(id, pose) → { n, ms, impactMs }             // when the blow lands / the spell leaves the hand
//   renderFpEnemy(id, { rank, state, tMs })                 // the first catalog's six states (legacy)

import { FP_FOCAL, type FpSprite } from '../../types';
import { BLOOD_CULTIST } from './cultist';
import { EXECUTIONER } from './executioner';
import { VICAR_SANGUIS } from './vicar';
import { VICAR_BEAST } from './vicar_beast';
import { FLAGELLANT_ZEALOT } from './zealot';
import { CRIMSON_PRIEST } from './priest';
import { VAMPIRE_THRALL } from './thrall';
import { BEAST_HOUND } from './hound';
import { RED_BRIDE } from './bride';
import { BLEEDING_SAINT } from './saint';
import type { CreatureDef, GibPart } from './def';
import { distanceOf, renderActor, renderGib, type Rank } from './render';
import { FRAME_MS } from './rig';
import { goreOf, legacyState, LEGACY_STATES, type ActorPose, type BodyState, type LegacyState } from './state';

export { ACTOR_POSES, bodyFromCombatant, goreOf, type ActorPose, type BodyState, type Gore } from './state';
export type { GibPart } from './def';
export type { Rank } from './render';

const DEFS = {
  blood_cultist: BLOOD_CULTIST,
  flagellant_zealot: FLAGELLANT_ZEALOT,
  beast_hound: BEAST_HOUND,
  crimson_priest: CRIMSON_PRIEST,
  vampire_thrall: VAMPIRE_THRALL,
  executioner: EXECUTIONER,
  vicar_sanguis: VICAR_SANGUIS,
  vicar_sanguis_beast: VICAR_BEAST,
  bleeding_saint: BLEEDING_SAINT,
  red_bride: RED_BRIDE,
} as const satisfies Record<string, CreatureDef>;

export type EnemyId = keyof typeof DEFS;
/** Every cathedral billboard id (`vicar_sanguis_beast` is the Vicar's beast form as its own billboard). */
export const enemyIds = Object.keys(DEFS) as EnemyId[];
export const CATHEDRAL_ENEMY_IDS = enemyIds;
/** Size-2 creatures: their rank-1 sprite is authored for distance 2.0 (they fill the frame). */
const SIZE2: ReadonlySet<EnemyId> = new Set(['vicar_sanguis_beast', 'bleeding_saint']);

/** Standing height in world units (plates and damage numbers anchor on it). */
export const enemyHeights = Object.fromEntries(enemyIds.map((id) => [id, DEFS[id].height])) as Record<EnemyId, number>;

export function isCathedralEnemy(id: string): id is EnemyId {
  return id in DEFS;
}

export interface ActorOptions {
  rank: Rank;
  pose: ActorPose;
  /** ms since the pose started (idle loops; one-shots hold their last frame) */
  tMs: number;
  body?: BodyState;
  /** boss phase form: vicar_sanguis 'beast', bleeding_saint 'unbound', red_bride 'unveiled' | 'feast' */
  form?: string;
  seed?: number;
}

/** The Vicar's 'beast' form is its own billboard. */
function resolve(id: EnemyId, form: string | undefined): { def: CreatureDef; id: EnemyId } {
  if (id === 'vicar_sanguis' && form === 'beast') return { def: DEFS.vicar_sanguis_beast, id: 'vicar_sanguis_beast' };
  return { def: DEFS[id], id };
}

/** The billboard of a cathedral creature at a rank, in a pose, with a body. */
export function renderFpActor(id: EnemyId, o: ActorOptions): FpSprite {
  const r = resolve(id, o.form);
  const form = r.id === 'vicar_sanguis_beast' ? '' : o.form ?? '';
  return renderActor(r.def, { ...o, form }, SIZE2.has(r.id));
}

/** Clip timing of a pose: frames, length and when the blow / spell lands (ms from the pose start). */
export function fpActorClip(id: EnemyId, pose: ActorPose, form = ''): { n: number; frames: number; ms: number; impactMs?: number; releaseMs?: number; loop: boolean } {
  const r = resolve(id, form);
  const c = r.def.clip(pose, { gore: goreOf({}), form: r.id === 'vicar_sanguis_beast' ? '' : form });
  const hit = c.impact !== undefined ? c.impact * FRAME_MS : undefined;
  return { n: c.n, frames: c.n, ms: c.n * FRAME_MS, ...(hit !== undefined ? (pose === 'cast' ? { impactMs: hit, releaseMs: hit } : { impactMs: hit }) : {}), loop: !!c.loop };
}

export function fpActorForms(id: EnemyId): readonly string[] {
  return id === 'vicar_sanguis' ? ['', 'beast'] : DEFS[id].forms;
}

/** Does the creature have a distinct spell-casting clip? */
export function fpActorCaster(id: EnemyId): boolean {
  return DEFS[id].caster;
}

/** What it bleeds (fx BloodKind). */
export function fpActorBlood(id: EnemyId): 'fresh' | 'undead' {
  return DEFS[id].blood;
}

/** Distance its rank sprite is authored for. */
export function fpActorDistance(id: EnemyId, rank: Rank): number {
  return distanceOf(SIZE2.has(id), rank);
}

/** Pixel box of a creature's sprites at a rank (catalog / staging): width, height above and below the floor. */
export function fpActorBox(id: EnemyId, rank: Rank, lying = false): { w: number; above: number; below: number } {
  const def = DEFS[id];
  const s = FP_FOCAL / fpActorDistance(id, rank) / 100;
  const [x0, y0, x1, y1] = def.box;
  const H = -y0;
  const w = lying && !def.upright ? Math.max(x1 - x0, H * 1.25) : x1 - x0;
  return { w: Math.ceil(w * s) + 6, above: Math.ceil(H * s) + 6, below: Math.ceil((y1 + 6) * s) + 4 };
}

/** A severed part (head, arm, leg) centred on its origin, rotated in 45° steps (`rot` 0..7). */
export function renderFpGibPart(id: EnemyId, part: GibPart, rank: Rank, rot = 0): FpSprite {
  return renderGib(DEFS[id], part, rank, rot, SIZE2.has(id));
}

// ---- legacy surface (actors/index.ts registry, scenes) ------------------------------------------------------------

export const enemyStates = LEGACY_STATES;
export type EnemyState = LegacyState;
export interface EnemyOptions {
  rank: Rank;
  state: EnemyState;
  tMs: number;
  seed?: number;
}

/** The first catalog's six states (idle, hit, severed_arm, decapitated, eye_gouged, dead). */
export function renderFpEnemy(id: EnemyId, { rank, state, tMs, seed = 0 }: EnemyOptions): FpSprite {
  const { pose, body } = legacyState(state);
  return renderFpActor(id, { rank, pose, tMs, body, seed });
}

export function renderFpGib(id: EnemyId, part: 'head' | 'arm', rank: Rank, rot: number): FpSprite {
  return renderFpGibPart(id, part, rank, rot);
}
