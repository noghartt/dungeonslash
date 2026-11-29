/**
 * What the company screens show, read from the game state (post-MVP hirelings, ADR 0030). Pure: no DOM, no rules of
 * its own — every number comes from sim/party and the class tables (src/data/hirelings).
 */
import { BODY_PARTS } from '../../data/ids';
import type { BodyPartId, DungeonId, ItemBaseId } from '../../data/ids';
import { getHirelingClass } from '../../data/hirelings';
import { findSkill } from '../../data/skills';
import { canChangeFormation, companyRoster, dungeonAnswer, formation, hireFee, hireProblem, hirelingHp, hirelingMaxHp, hirelingPartMax, partyMembers, unpaidAtDeparture, wageOf, wagesDue } from '../../sim/party';
import { xpToNext } from '../../sim/stats';
import { HERO_COMBATANT_ID } from '../../sim/types';
import type { GameState, Hireling } from '../../sim/types';

export const PART_LABEL: Record<BodyPartId, string> = { head: 'Head', torso: 'Torso', armL: 'Left arm', armR: 'Right arm', legL: 'Left leg', legR: 'Right leg' };

export interface HirelingCard {
  id: string;
  name: string;
  classId: Hireling['classId'];
  className: string;
  level: number;
  hp: number;
  maxHp: number;
  stress: number;
  /** place in the line, 1-based (0: not in the company) */
  rank: number;
  line: 'front' | 'back';
  wage: number;
  /** worst thing to say about the body: "left arm severed", "right leg mangled", "" */
  ailment: string;
  /** 0..1 how bloodied */
  bloodied: number;
  /** part conditions for the portrait */
  parts: Partial<Record<BodyPartId, Hireling['parts'][BodyPartId]['condition']>>;
}

export function cardOf(h: Hireling, rank = 0): HirelingCard {
  const def = getHirelingClass(h.classId);
  const maxHp = hirelingMaxHp(h);
  const hp = hirelingHp(h);
  const bad = BODY_PARTS.filter((p) => h.parts[p].condition !== 'ok');
  const parts: HirelingCard['parts'] = {};
  for (const p of bad) parts[p] = h.parts[p].condition;
  return {
    id: h.id,
    name: h.name,
    classId: h.classId,
    className: def.name,
    level: h.level,
    hp,
    maxHp,
    stress: h.stress,
    rank,
    line: def.line,
    wage: wageOf(h),
    ailment: bad.map((p) => `${PART_LABEL[p].toLowerCase()} ${h.parts[p].condition}`).join(', '),
    bloodied: Math.max(0, Math.min(1, 1 - hp / Math.max(1, maxHp))),
    parts,
  };
}

/** A row of the formation: a hireling's card, or the hero's own place. */
export type LineRow = { kind: 'hero'; id: typeof HERO_COMBATANT_ID; rank: number } | { kind: 'hireling'; id: string; rank: number; card: HirelingCard };

export interface CompanyModel {
  line: LineRow[];
  members: HirelingCard[];
  /** who is for hire now (village only: empty in a run) */
  offers: { card: HirelingCard; fee: number; problem: string | null }[];
  gold: number;
  wages: number;
  /** names of those who would leave unpaid if the company marched now */
  unpaid: string[];
  canReorder: boolean;
  inRun: boolean;
  full: boolean;
}

export function companyModel(state: GameState): CompanyModel {
  const members = partyMembers(state);
  const order = formation(state);
  const line: LineRow[] = order.map((id, i) => {
    if (id === HERO_COMBATANT_ID) return { kind: 'hero', id: HERO_COMBATANT_ID, rank: i + 1 };
    const h = members.find((m) => m.id === id) as Hireling;
    return { kind: 'hireling', id, rank: i + 1, card: cardOf(h, i + 1) };
  });
  const inRun = state.run !== null;
  return {
    line,
    members: line.flatMap((r) => (r.kind === 'hireling' ? [r.card] : [])),
    offers: inRun ? [] : companyRoster(state).map((o) => ({ card: cardOf(o), fee: hireFee(o), problem: hireProblem(state, o.id)?.message ?? null })),
    gold: state.village.gold,
    wages: wagesDue(state),
    unpaid: inRun ? [] : unpaidAtDeparture(state).map((m) => m.name),
    canReorder: canChangeFormation(state) && members.length > 0,
    inRun,
    full: members.length >= 3,
  };
}

/** The formation with the row at `index` moved one place toward the front (−1) or the back (+1); null when it cannot. */
export function movedOrder(order: readonly string[], index: number, dir: -1 | 1): string[] | null {
  const to = index + dir;
  if (index < 0 || index >= order.length || to < 0 || to >= order.length) return null;
  const next = [...order];
  [next[index], next[to]] = [next[to] as string, next[index] as string];
  return next;
}

export interface HirelingDetail {
  card: HirelingCard;
  description: string;
  role: string;
  xp: number;
  xpToNext: number;
  expeditions: number;
  kills: number;
  parts: { id: BodyPartId; label: string; hp: number; max: number; condition: string; armor: number }[];
  stats: { label: string; value: string }[];
  kit: ItemBaseId[];
  skills: { id: string; name: string; text: string }[];
  /** the percent of HP every enemy gains in a fight this hireling walks into (rooms, elites, bosses) */
  answer: { rooms: number; elite: number; boss: number };
}

export function detailOf(h: Hireling, rank = 0, place?: { dungeon: DungeonId; depth: number }): HirelingDetail {
  const def = getHirelingClass(h.classId);
  const max = hirelingPartMax(h);
  const f = def.fighter;
  const pct = (n: number | undefined): string => `${Math.round(n ?? 0)}%`;
  return {
    card: cardOf(h, rank),
    description: def.description,
    role: def.role,
    xp: h.xp,
    xpToNext: xpToNext(h.level),
    expeditions: h.expeditions,
    kills: h.kills,
    parts: BODY_PARTS.map((id) => ({ id, label: PART_LABEL[id], hp: h.parts[id].hp, max: max[id], condition: h.parts[id].condition, armor: f.parts.find((p) => p.id === id)?.armor ?? 0 })),
    stats: [
      { label: 'Speed', value: String(f.stats.speed ?? 100) },
      { label: 'Dodge', value: pct(f.stats.dodge) },
      { label: 'Crit', value: pct(f.stats.critChance) },
      { label: 'Nerve', value: pct(f.stats.stressResist) },
      { label: 'Damage', value: `+${Math.round(f.scaling.damagePct * (h.level - 1))}%` },
    ],
    kit: [...def.kit],
    answer: dungeonAnswer(h, place),
    skills: f.skills.map((u) => {
      const s = findSkill(u.skillId);
      return { id: u.skillId, name: s?.name ?? u.skillId, text: s?.description ?? '' };
    }),
  };
}

/** The Gate's button: "Company 2/3 · 50g", or who is waiting when the hero marches alone. */
export function companyLabel(state: GameState): string {
  const n = partyMembers(state).length;
  if (n > 0) return `Company ${n}/3 · wages ${wagesDue(state)}g`;
  const offers = state.run ? 0 : companyRoster(state).length;
  return offers > 0 ? `Company · ${offers} for hire` : 'Company';
}
