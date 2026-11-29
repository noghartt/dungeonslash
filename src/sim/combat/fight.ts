/**
 * The working context of one `next()` / `command()` call and small helpers every rule file uses.
 * Nothing here is stored: `CombatState` is the only state (ADR 0004).
 */
import { hashSeed, rngFrom } from '../../core/rng';
import type { Rng, RngState } from '../../core/rng';
import { LIGHT_BANDS, LIGHT_BAND_MIN, LIGHT_MAX } from '../../data/ids';
import type { CreaturePartId, LightBand } from '../../data/ids';
import { findEnemy } from '../../data/enemies';
import { findHirelingClass } from '../../data/hirelings';
import { HERO_COMBATANT_ID } from '../types';
import type { CombatEvent, CombatState, Combatant, CombatantPart, FighterDef, GenContext, Hero, IdSource, StatusInstance } from '../types';
import { ESCALATION_START, ESCALATION_STEP } from './tuning';
import type { FightKind } from './tuning';

export interface Fight {
  state: CombatState;
  hero: Hero;
  ids: IdSource;
  /** What the engine hands to sim/body and sim/items: the fight's own rng and the caller's id counter. */
  gen: GenContext;
  rng: Rng;
  /** Events of this call, in order. */
  out: CombatEvent[];
  /** The hero's stats must be recomputed (wound, affliction, virtue, light). */
  heroDirty: boolean;
  /** Nesting of triggered effects (triggers do not trigger triggers). */
  triggerDepth: number;
  /** Whose turn this call resolves, once it has started. */
  acting?: Combatant;
  /**
   * Gauge the acting combatant keeps when its turn ends, from `gauge` effects on itself during the turn (a quick
   * action such as `dig_in`: +500 = the next turn comes in half the time). Negative values are ignored.
   */
  tempo: number;
}

const rngCache = new WeakMap<RngState, Rng>();

/** A generator bound to the fight's rng state (advances it in place); cached per state object. */
export function rngOf(state: RngState): Rng {
  let rng = rngCache.get(state);
  if (!rng) {
    rng = rngFrom(state);
    rngCache.set(state, rng);
  }
  return rng;
}

export function makeFight(state: CombatState, hero: Hero, ids: IdSource): Fight {
  return { state, hero, ids, gen: { rng: state.rng, ids }, rng: rngOf(state.rng), out: [], heroDirty: false, triggerDepth: 0, tempo: 0 };
}

/** The kind of a fight: the highest tier among the enemies it began with (summons do not change it). */
export function fightKind(state: CombatState): FightKind {
  let kind: FightKind = 'standard';
  for (const c of state.combatants) {
    if (c.side !== 'enemy' || c.kind !== 'enemy') continue;
    if (c.tier === 'boss') return 'boss';
    if (c.tier === 'elite') kind = 'elite';
  }
  return kind;
}

/**
 * R5, "the dark loses patience": how far the fight has escalated. From the hero's `startsAtTurn`-th own turn
 * (`ESCALATION_START` for the fight's kind) every hero turn adds a step of `ESCALATION_STEP` to every packet of HP
 * damage; while `active`, creatures do not heal and `regen` does nothing. Derived from the hero's completed
 * turns and the combatants, so a resumed fight computes the same.
 */
export function escalationOf(state: CombatState): { active: boolean; steps: number; damageBonus: number; startsAtTurn: number } {
  const hero = state.combatants[0];
  const startsAtTurn = ESCALATION_START[fightKind(state)];
  const steps = Math.max(0, (hero?.turns ?? 0) - (startsAtTurn - 2));
  return { active: steps > 0, steps, damageBonus: Math.round(steps * ESCALATION_STEP * 100) / 100, startsAtTurn };
}

/** `statusExpired` for a status instance (with the severity of a bleed, so two bleeds can be told apart). */
export function emitExpired(f: Fight, target: Combatant, s: { status: StatusInstance['status']; severity?: StatusInstance['severity'] }, by: 'time' | 'cleanse' | 'death' | 'replaced'): void {
  const ev: Extract<CombatEvent, { type: 'statusExpired' }> = { type: 'statusExpired', target: target.id, status: s.status, by };
  if (s.severity) ev.severity = s.severity;
  f.out.push(ev);
}

export function emit(f: Fight, event: CombatEvent): void {
  f.out.push(event);
}

/** Roll only when the outcome is open, so certain and impossible chances do not consume numbers. */
export function roll(f: Fight, chance: number): boolean {
  if (!(chance > 0)) return false;
  if (chance >= 1) return true;
  return f.rng.next() < chance;
}

/**
 * A stable pseudo-random index for PROSE only: derived from the fight seed, the turn and how many events this
 * call has produced, never from `state.rng` — adding a log variant must not change a single outcome.
 */
export function proseIndex(f: Fight, count: number, salt = 0): number {
  if (count <= 1) return 0;
  return hashSeed(f.state.context.seed, f.state.turn, f.out.length, salt) % count;
}

export const isHero = (c: Combatant): boolean => c.id === HERO_COMBATANT_ID;

export function heroOf(state: CombatState): Combatant {
  const first = state.combatants[0];
  if (first && first.id === HERO_COMBATANT_ID) return first;
  const found = state.combatants.find((c) => c.id === HERO_COMBATANT_ID);
  if (!found) throw new Error('combat state has no hero combatant');
  return found;
}

export function byId(state: CombatState, id: string): Combatant | undefined {
  for (const c of state.combatants) if (c.id === id) return c;
  return undefined;
}

/** Living combatants of a side, front rank first. */
export function living(state: CombatState, side: Combatant['side']): Combatant[] {
  const out: Combatant[] = [];
  for (const c of state.combatants) if (c.alive && c.side === side) out.push(c);
  if (out.length > 1) out.sort((a, b) => a.rank - b.rank);
  return out;
}

export function opponents(state: CombatState, c: Combatant): Combatant[] {
  return living(state, c.side === 'hero' ? 'enemy' : 'hero');
}

export function allies(state: CombatState, c: Combatant): Combatant[] {
  return living(state, c.side);
}

/** A hired fighter of the hero's party (ADR 0030): a creature-like combatant with a class instead of a `defId`. */
export const isHireling = (c: Combatant): boolean => c.kind === 'hireling';

/** Living hirelings, front rank first. */
export function hirelings(state: CombatState): Combatant[] {
  const out: Combatant[] = [];
  for (const c of state.combatants) if (c.alive && c.kind === 'hireling') out.push(c);
  if (out.length > 1) out.sort((a, b) => a.rank - b.rank);
  return out;
}

/** What the creature rules read of a combatant: an enemy's def, or the fighter of a hireling's class. */
export function defOf(c: Combatant): FighterDef | undefined {
  if (c.defId) return findEnemy(c.defId);
  return c.classId ? findHirelingClass(c.classId)?.fighter : undefined;
}

export function partOf(c: Combatant, id: CreaturePartId): CombatantPart | undefined {
  for (const p of c.parts) if (p.id === id) return p;
  return undefined;
}

/** The part that stands for "the body" of a creature: its vital torso, else its first vital part, else the first. */
export function trunkOf(c: Combatant): CombatantPart {
  let firstVital: CombatantPart | undefined;
  for (const p of c.parts) {
    if (!p.vital) continue;
    if (p.role === 'torso') return p;
    if (!firstVital && p.role !== 'head') firstVital = p;
  }
  if (firstVital) return firstVital;
  for (const p of c.parts) if (p.vital) return p;
  return c.parts[0] as CombatantPart;
}

export function sumHp(c: Combatant): number {
  let hp = 0;
  for (const p of c.parts) hp += p.hp;
  return hp;
}

export function hpPct(c: Combatant): number {
  return c.maxHp > 0 ? (c.hp / c.maxHp) * 100 : 0;
}

export function lightBandOf(light: number): LightBand {
  for (const band of LIGHT_BANDS) if (light >= LIGHT_BAND_MIN[band]) return band;
  return 'pitch_black';
}

/** The light the fight is fought in: the torch plus the hero's `lightBonus`. */
export function effectiveLight(state: CombatState): number {
  const bonus = heroOf(state).stats.lightBonus ?? 0;
  return Math.max(0, Math.min(LIGHT_MAX, state.light + bonus));
}

export function hasStatus(c: Combatant, status: string): boolean {
  for (const s of c.statuses) if (s.status === status) return true;
  return false;
}

/** Ranks a combatant fills (a size-2 creature fills two). */
export function occupies(c: Combatant, rank: number): boolean {
  return rank >= c.rank && rank < c.rank + c.size;
}
