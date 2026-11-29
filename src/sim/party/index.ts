/**
 * sim/party — the company: hirelings beside the hero, a party of up to PARTY_MAX (post-MVP, ADR 0030).
 * Rules and tables: docs/systems/character.md "Hirelings"; the fight side: docs/systems/combat.md "The party";
 * what an expedition does to them: docs/systems/world.md "The company".
 *
 * Content: src/data/hirelings (classes, their fighters and skills, names).
 *
 * State (all optional, so a save from before hirelings loads unchanged):
 *   `GameState.party`      — who is hired and the formation; read it through `partyOf`
 *   `VillageState.roster`  — who is for hire now; read it through `companyRoster` (derived when missing or stale)
 *   `RunState.fallen`      — who left the company on this expedition, for the summary
 *
 * Public actions (`hire`, `dismiss`, `setFormation`, `treatHireling`) validate first and change nothing on failure.
 * The functions under "expedition hooks" are called by sim/run at fixed points of its flow and do nothing at all
 * when nobody is hired: a hero without a company plays exactly as before (same rolls, same numbers).
 */
import { clamp } from '../../core/math';
import { hashSeed, rngFrom, seedRng } from '../../core/rng';
import { BODY_PARTS, HIRELINGS_MAX, HIRELING_CLASSES, HIRELING_MAX_LEVEL, HIRELING_STRESS_MAX } from '../../data/ids';
import type { BodyPartId, DungeonId, HirelingClassId } from '../../data/ids';
import { HIRELING_NAMES, getHirelingClass } from '../../data/hirelings';
import { companyReport } from '../combat/company';
import { companyAnswerPct, hirelingMaxHp as fighterMaxHp, hirelingPartMaxHp } from '../combat/create';
import { canAccess, consumeItems, countItems, discard, findItem } from '../inventory';
import { baseOf } from '../items';
import { xpToNext } from '../stats';
import { HERO_COMBATANT_ID } from '../types';
import type { CombatEvent, CombatOutcome, CombatState, CombatantId, CompanyFate, GameState, Hireling, HirelingClassDef, HirelingPart, HirelingRoster, InstanceId, PartyState, Result, RunEvent } from '../types';
import { fail, ok } from '../village/util';

// --- numbers (docs/systems/character.md "Hirelings") ---------------------------------------------------------------

/** Offers at the Gate after every expedition. */
export const ROSTER_SIZE = 3;
/** Fee and wage grow by this share per level beyond the first. */
export const FEE_PER_LEVEL = 0.25;
export const WAGE_PER_LEVEL = 0.2;
/** Share of a won fight's XP every surviving hireling earns (the hero's own XP is not reduced). */
export const HIRELING_XP_SHARE = 0.6;
/** A meal missed: stress, and this share of max HP off the torso (never below 1 HP: hunger does not kill them). */
export const HUNGRY_STRESS = 10;
export const HUNGRY_HP_PCT = 5;
/** A rest with a ration each: share of max HP mended and stress eased; without food (or a vigil): the lesser pair. */
export const REST_FED = { healPct: 35, stress: -20 } as const;
export const REST_UNFED = { healPct: 8, stress: -6 } as const;
/** A night in Gravenhold takes this much stress off a hireling. */
export const VILLAGE_STRESS_RELIEF = 30;
/** When the hero falls: chance in percent that a hireling gets out, and what it does to the nerves of one who did. */
export const ESCAPE = { base: 60, perDepth: -5, shaken: -15, lame: -20, min: 10, max: 90, stress: 25 } as const;
/** A field surgery kit puts a mangled limb back to this share of its HP. */
export const FIELD_SURGERY_HP_PCT = 25;

// --- reading the state --------------------------------------------------------------------------------------------

const EMPTY_PARTY: PartyState = Object.freeze({ members: Object.freeze([]) as unknown as Hireling[], order: Object.freeze([HERO_COMBATANT_ID]) as unknown as CombatantId[] }) as PartyState;

/** The company as stored, or an empty one (frozen: never write to the result; actions create `state.party`). */
export function partyOf(state: Pick<GameState, 'party'>): PartyState {
  return state.party ?? EMPTY_PARTY;
}

export function partyMembers(state: Pick<GameState, 'party'>): readonly Hireling[] {
  return partyOf(state).members;
}

export const hasCompany = (state: Pick<GameState, 'party'>): boolean => partyOf(state).members.length > 0;

export function findHireling(state: Pick<GameState, 'party'>, id: InstanceId): Hireling | undefined {
  return partyOf(state).members.find((m) => m.id === id);
}

/** A formation that names the hero and every member exactly once, in the given order where it is sound. */
export function normalizedOrder(party: PartyState): CombatantId[] {
  const ids = new Set<string>([HERO_COMBATANT_ID, ...party.members.map((m) => m.id)]);
  const out: CombatantId[] = [];
  for (const id of party.order) if (ids.has(id) && !out.includes(id)) out.push(id);
  if (!out.includes(HERO_COMBATANT_ID)) out.push(HERO_COMBATANT_ID);
  for (const m of party.members) if (!out.includes(m.id)) out.push(m.id);
  return out;
}

/** The formation, front rank first: hireling ids and `HERO_COMBATANT_ID`. Alone: `['hero']`. */
export function formation(state: Pick<GameState, 'party'>): CombatantId[] {
  return normalizedOrder(partyOf(state));
}

function ensureParty(state: GameState): PartyState {
  if (!state.party) state.party = { members: [], order: [HERO_COMBATANT_ID] };
  state.party.order = normalizedOrder(state.party);
  return state.party;
}

// --- a hireling's numbers -----------------------------------------------------------------------------------------

export const classOf = (h: Pick<Hireling, 'classId'>): HirelingClassDef => getHirelingClass(h.classId);

export function hirelingMaxHp(h: Pick<Hireling, 'classId' | 'level'>): number {
  return fighterMaxHp(classOf(h).fighter, h.level);
}

/** Max HP per body part. */
export function hirelingPartMax(h: Pick<Hireling, 'classId' | 'level'>): Record<BodyPartId, number> {
  return hirelingPartMaxHp(classOf(h).fighter, h.level) as Record<BodyPartId, number>;
}

export function hirelingHp(h: Hireling): number {
  let hp = 0;
  for (const p of BODY_PARTS) hp += h.parts[p]?.hp ?? 0;
  return hp;
}

/**
 * What the dungeon answers this hireling with: by how many percent every enemy of a fight is harder to bring down
 * while they stand in it (rooms and minions, elites, bosses), as the first head of a company. The price of a
 * hireling that is not paid in gold; shown before hiring. `place`: where the company is (a hireling out of their
 * depth is answered with less); omitted = at full weight.
 */
export function dungeonAnswer(h: Pick<Hireling, 'classId' | 'level'>, place?: { dungeon: DungeonId; depth: number }): { rooms: number; elite: number; boss: number } {
  return { rooms: Math.round(companyAnswerPct(h, 'normal', place)), elite: Math.round(companyAnswerPct(h, 'elite', place)), boss: Math.round(companyAnswerPct(h, 'boss', place)) };
}

const roundTo5 = (n: number): number => Math.max(5, Math.round(n / 5) * 5);

/** Signing fee of a hireling at its level (gold, paid once from banked gold). */
export function hireFee(h: Pick<Hireling, 'classId' | 'level'>): number {
  return roundTo5(classOf(h).fee * (1 + FEE_PER_LEVEL * (Math.max(1, h.level) - 1)));
}

/** Wage per expedition at its level (gold, paid from banked gold when the company marches). */
export function wageOf(h: Pick<Hireling, 'classId' | 'level'>): number {
  return roundTo5(classOf(h).wage * (1 + WAGE_PER_LEVEL * (Math.max(1, h.level) - 1)));
}

/** What the company costs to march once. */
export function wagesDue(state: Pick<GameState, 'party'>): number {
  let sum = 0;
  for (const m of partyOf(state).members) sum += wageOf(m);
  return sum;
}

/** Who will not march (and leaves the company) with the banked gold as it is: wages are paid in formation order. */
export function unpaidAtDeparture(state: Pick<GameState, 'party' | 'village'>): Hireling[] {
  let gold = state.village.gold;
  const out: Hireling[] = [];
  const party = partyOf(state);
  for (const id of normalizedOrder(party)) {
    const m = party.members.find((x) => x.id === id);
    if (!m) continue;
    const wage = wageOf(m);
    if (gold >= wage) gold -= wage;
    else out.push(m);
  }
  return out;
}

function freshParts(classId: HirelingClassId, level: number): Record<BodyPartId, HirelingPart> {
  const max = hirelingPartMax({ classId, level });
  const out = {} as Record<BodyPartId, HirelingPart>;
  for (const p of BODY_PARTS) out[p] = { hp: max[p] ?? 1, condition: 'ok' };
  return out;
}

/** A hireling of a class at a level, whole and calm (tests, tools, the roster). */
export function createHireling(id: InstanceId, classId: HirelingClassId, name: string, level = 1): Hireling {
  const lvl = clamp(Math.floor(level), 1, HIRELING_MAX_LEVEL);
  return { id, classId, name, level: lvl, xp: 0, parts: freshParts(classId, lvl), stress: 0, expeditions: 0, kills: 0 };
}

/** Mend up to `amount` HP: the vital part that is worst off first, then the limbs that still work. Returns HP restored. */
export function healHireling(h: Hireling, amount: number): number {
  const max = hirelingPartMax(h);
  let left = Math.max(0, Math.round(amount));
  let healed = 0;
  const pct = (p: BodyPartId): number => (h.parts[p].hp / Math.max(1, max[p])) * 100;
  const vital: BodyPartId[] = (['torso', 'head'] as BodyPartId[]).sort((a, b) => pct(a) - pct(b));
  const limbs = BODY_PARTS.filter((p) => p !== 'head' && p !== 'torso').sort((a, b) => pct(a) - pct(b));
  for (const p of [...vital, ...limbs]) {
    if (left <= 0) break;
    const part = h.parts[p];
    if (part.condition !== 'ok') continue;
    const gain = Math.min(left, Math.max(0, max[p] - part.hp));
    part.hp += gain;
    left -= gain;
    healed += gain;
  }
  return healed;
}

function addStress(h: Hireling, delta: number): number {
  const before = h.stress;
  h.stress = clamp(Math.round(before + delta), 0, HIRELING_STRESS_MAX);
  return h.stress - before;
}

/** Grant XP; returns levels gained. A level raises every part's maximum and mends by the difference. */
export function grantHirelingXp(h: Hireling, amount: number): number {
  let gained = 0;
  h.xp += Math.max(0, Math.round(amount));
  while (h.level < HIRELING_MAX_LEVEL && h.xp >= xpToNext(h.level)) {
    h.xp -= xpToNext(h.level);
    const before = hirelingPartMax(h);
    h.level += 1;
    const after = hirelingPartMax(h);
    for (const p of BODY_PARTS) if (h.parts[p].condition === 'ok') h.parts[p].hp = Math.min(after[p], h.parts[p].hp + Math.max(0, after[p] - before[p]));
    gained += 1;
  }
  if (h.level >= HIRELING_MAX_LEVEL) h.xp = 0;
  return gained;
}

const titleOf = (h: Pick<Hireling, 'classId' | 'name'>): string => `${h.name} the ${classOf(h).name.toLowerCase()}`;
const fateOf = (h: Hireling, fate: CompanyFate['fate']): CompanyFate => ({ name: h.name, classId: h.classId, level: h.level, fate });

// --- the roster ---------------------------------------------------------------------------------------------------

/**
 * The offers of the current visit, derived from the save seed and the expedition count alone (never from a running
 * stream): `ROSTER_SIZE` hirelings of different classes, at or a little under the hero's level, with names nobody
 * in the company bears.
 */
export function rollRoster(state: GameState): HirelingRoster {
  const at = state.meta.expeditions;
  const rng = rngFrom(seedRng(hashSeed(state.seed, 'roster', at)));
  const classes = rng.shuffle([...HIRELING_CLASSES]).slice(0, ROSTER_SIZE);
  const taken = new Set(partyOf(state).members.map((m) => m.name));
  const names = rng.shuffle(HIRELING_NAMES.filter((n) => !taken.has(n)));
  const heroLevel = state.hero?.level ?? 1;
  const offers: Hireling[] = classes.map((classId, i) => {
    const level = clamp(heroLevel - rng.int(0, 2), 1, HIRELING_MAX_LEVEL);
    return createHireling(`hl_${at}_${i}`, classId, names[i] ?? `Stranger ${i + 1}`, level);
  });
  return { rolledAt: at, offers };
}

/** Who is for hire now. Stored when fresh; otherwise derived (and stored by the next `hire`). */
export function companyRoster(state: GameState): readonly Hireling[] {
  const stored = state.village.roster;
  if (stored && stored.rolledAt === state.meta.expeditions) return stored.offers;
  return rollRoster(state).offers;
}

/** Why hiring this offer would fail right now (for a disabled button), or null. */
export function hireProblem(state: GameState, offerId: InstanceId): { reason: Extract<Result, { ok: false }>['reason']; message: string } | null {
  if (!state.hero) return { reason: 'invalid', message: 'No hero.' };
  if (state.run) return { reason: 'not_in_village', message: 'Hirelings are signed in Gravenhold.' };
  const offer = companyRoster(state).find((o) => o.id === offerId);
  if (!offer) return { reason: 'not_found', message: 'Gone to another company.' };
  if (partyOf(state).members.length >= HIRELINGS_MAX) return { reason: 'unavailable', message: `The company is full (${HIRELINGS_MAX}).` };
  if (state.village.gold < hireFee(offer)) return { reason: 'not_enough_gold', message: `Needs ${hireFee(offer)} gold.` };
  return null;
}

/** Sign an offer of the roster: the fee leaves banked gold, the hireling takes a place in the formation. */
export function hire(state: GameState, offerId: InstanceId): Result<{ id: InstanceId }> {
  const problem = hireProblem(state, offerId);
  if (problem) return fail(problem.reason, problem.message);
  const fresh = state.village.roster && state.village.roster.rolledAt === state.meta.expeditions ? state.village.roster : rollRoster(state);
  const offer = fresh.offers.find((o) => o.id === offerId);
  if (!offer) return fail('not_found');
  state.village.gold -= hireFee(offer);
  state.village.roster = { rolledAt: fresh.rolledAt, offers: fresh.offers.filter((o) => o.id !== offerId) };
  const party = ensureParty(state);
  party.members.push(offer);
  // The first front-liner steps in front of the hero; a second one falls in right behind him (the hero is never put
  // deeper than rank 2 unasked: from rank 3 his melee is weaker); back-liners go to the end of the line.
  const order = party.order.filter((id) => id !== offer.id);
  const heroAt = Math.max(0, order.indexOf(HERO_COMBATANT_ID));
  if (classOf(offer).line === 'front') order.splice(heroAt === 0 ? 0 : heroAt + 1, 0, offer.id);
  else order.push(offer.id);
  party.order = order;
  return ok({ id: offer.id });
}

/** Let a hireling go (village only). Nothing is refunded. */
export function dismiss(state: GameState, hirelingId: InstanceId): Result {
  if (state.run) return fail('not_in_village', 'Nobody is paid off in the dark.');
  const party = state.party;
  if (!party || !party.members.some((m) => m.id === hirelingId)) return fail('not_found');
  party.members = party.members.filter((m) => m.id !== hirelingId);
  party.order = normalizedOrder(party);
  return ok(undefined);
}

// --- formation ----------------------------------------------------------------------------------------------------

/**
 * May the formation be changed now? In Gravenhold, at the mouth of a level (before its first room), and in a rest
 * room once the fighting is done. Elsewhere the line stands as it marched in.
 */
export function canChangeFormation(state: GameState): boolean {
  const run = state.run;
  if (!run) return true;
  if (run.status === 'map') return run.position === null;
  if (run.status !== 'room' || !run.room) return false;
  return run.room.type === 'rest' && run.room.phase !== 'combat';
}

/** Set the formation: every id of the company and `HERO_COMBATANT_ID` exactly once, front rank first. */
export function setFormation(state: GameState, order: readonly CombatantId[]): Result {
  if (!state.hero) return fail('invalid');
  if (!canChangeFormation(state)) return fail('unavailable', 'The line can be re-ordered in Gravenhold, at the mouth of a level, or at a rest.');
  const party = partyOf(state);
  const want = normalizedOrder(party);
  if (order.length !== want.length || new Set(order).size !== order.length || !order.every((id) => want.includes(id))) return fail('invalid', 'not a formation of this company');
  if (party.members.length === 0) return ok(undefined);
  ensureParty(state).order = [...order];
  return ok(undefined);
}

// --- field care ---------------------------------------------------------------------------------------------------

export interface HirelingTreatment {
  itemId: InstanceId;
  baseId: string;
  name: string;
  count: number;
  /** What it would do: "mends flesh", "eases the nerves", "sets a mangled limb". */
  does: string[];
}

function treatmentOf(h: Hireling, item: { baseId: string }): string[] {
  const cons = baseOf(item as Parameters<typeof baseOf>[0]).consumable;
  // (a ration is a meal, eaten when meals are: it is not medicine)
  if (!cons || !cons.usableIn.includes('dungeon') || cons.effects.some((e) => e.kind === 'feed')) return [];
  const does: string[] = [];
  const max = hirelingMaxHp(h);
  for (const e of cons.effects) {
    if (e.kind === 'heal' && hirelingHp(h) < max && BODY_PARTS.some((p) => h.parts[p].condition === 'ok' && h.parts[p].hp < hirelingPartMax(h)[p])) does.push('mends flesh');
    else if (e.kind === 'stress' && e.amount < 0 && h.stress > 0) does.push('eases the nerves');
    else if (e.kind === 'treatWound' && e.wound === 'mangled' && BODY_PARTS.some((p) => h.parts[p].condition === 'mangled')) does.push('sets a mangled limb');
  }
  return does;
}

/** Carried consumables that would do this hireling some good right now (the company screen's "give" list). */
export function hirelingTreatments(state: GameState, hirelingId: InstanceId): HirelingTreatment[] {
  const h = findHireling(state, hirelingId);
  const hero = state.hero;
  if (!h || !hero || !state.run || state.run.room?.phase === 'combat') return [];
  const out: HirelingTreatment[] = [];
  const seen = new Set<string>();
  const visit = (item: Parameters<typeof baseOf>[0]): void => {
    if (seen.has(item.baseId)) return;
    const does = treatmentOf(h, item);
    if (does.length === 0) return;
    seen.add(item.baseId);
    out.push({ itemId: item.id, baseId: item.baseId, name: baseOf(item).name, count: countItems(hero, item.baseId), does });
  };
  const inv = hero.inventory;
  for (const p of inv.pockets.items) visit(p.item);
  for (const slot of ['belt', 'backpack', 'pouch'] as const) {
    const grid = inv.equipment[slot]?.contents;
    if (!grid) continue;
    for (const p of grid.items) {
      visit(p.item);
      if (p.item.contents) for (const q of p.item.contents.items) visit(q.item);
    }
  }
  return out;
}

/**
 * Use a carried consumable on a hireling, in a dungeon outside a fight (in Gravenhold they mend by themselves):
 * a vial mends, laudanum eases, a field surgery kit sets a mangled limb. Refused when it would do nothing.
 */
export function treatHireling(state: GameState, itemId: InstanceId, hirelingId: InstanceId): Result<RunEvent[]> {
  const hero = state.hero;
  const run = state.run;
  if (!hero) return fail('invalid', 'no hero');
  if (!run || run.status === 'dead' || run.status === 'extracted') return fail('not_in_run');
  if (run.room?.phase === 'combat') return fail('in_combat');
  const h = findHireling(state, hirelingId);
  if (!h) return fail('not_found');
  const found = findItem(state, itemId);
  if (!found) return fail('not_found');
  const access = canAccess(state, found.location);
  if (!access.ok) return access as Result<never>;
  const item = found.item;
  const base = baseOf(item);
  if (treatmentOf(h, item).length === 0) return fail('unavailable', 'it would do nothing for them');
  const effects = base.consumable?.effects ?? [];
  // spend one unit first
  if (item.stack > 1) item.stack -= 1;
  else {
    const r = discard(state, itemId);
    if (!r.ok) return r as Result<never>;
  }
  const events: RunEvent[] = [{ type: 'itemLost', baseId: item.baseId, count: 1, reason: 'used' }];
  const rng = rngFrom(run.rng);
  const max = hirelingMaxHp(h);
  const told: string[] = [];
  for (const e of effects) {
    if (e.kind === 'heal') {
      const rolled = (e.amount.min >= e.amount.max ? e.amount.min : rng.int(e.amount.min, e.amount.max)) + ((e.amount.pctMaxHp ?? 0) * max) / 100;
      const healed = healHireling(h, rolled);
      if (healed > 0) told.push(`mends ${healed} HP`);
    } else if (e.kind === 'stress' && e.amount < 0) {
      const d = addStress(h, e.amount);
      if (d !== 0) told.push(`eases ${-d} stress`);
    } else if (e.kind === 'treatWound' && e.wound === 'mangled') {
      const limb = BODY_PARTS.find((p) => h.parts[p].condition === 'mangled');
      if (limb) {
        h.parts[limb] = { hp: Math.max(1, Math.round((hirelingPartMax(h)[limb] * FIELD_SURGERY_HP_PCT) / 100)), condition: 'ok' };
        told.push('sets the mangled limb');
      }
    }
  }
  events.push({ type: 'log', text: `You tend ${h.name} with ${article(base.name)}: it ${told.join(', ') || 'does little'}.`, tone: 'heal' });
  return ok(events);
}

const article = (name: string): string => `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name.toLowerCase()}`;

// --- expedition hooks (called by sim/run; all are no-ops without a company) -------------------------------------------

function remove(state: GameState, h: Hireling, fate: CompanyFate['fate']): void {
  const party = state.party;
  if (!party) return;
  party.members = party.members.filter((m) => m.id !== h.id);
  party.order = normalizedOrder(party);
  if (state.run) (state.run.fallen ??= []).push(fateOf(h, fate));
}

/**
 * The company marches (`enterDungeon`): wages leave banked gold in formation order. Whoever cannot be paid does not
 * march and leaves the company for good.
 */
export function payWages(state: GameState, events: RunEvent[]): void {
  const party = state.party;
  if (!party || party.members.length === 0) return;
  let paid = 0;
  const marched: string[] = [];
  for (const id of normalizedOrder(party)) {
    const m = party.members.find((x) => x.id === id);
    if (!m) continue;
    const wage = wageOf(m);
    if (state.village.gold >= wage) {
      state.village.gold -= wage;
      paid += wage;
      marched.push(m.name);
      continue;
    }
    party.members = party.members.filter((x) => x.id !== m.id);
    events.push({ type: 'log', text: `${titleOf(m)} will not march unpaid (${wage} gold) and leaves your company.`, tone: 'info' });
  }
  party.order = normalizedOrder(party);
  if (paid > 0) events.push({ type: 'log', text: `Wages paid: ${paid} gold (${marched.join(', ')}).`, tone: 'info' });
}

/** The party as a fight takes it (a copy), or undefined when the hero goes in alone. */
export function partyForFight(state: GameState): PartyState | undefined {
  const party = state.party;
  if (!party || party.members.length === 0) return undefined;
  return structuredClone({ members: party.members, order: normalizedOrder(party) });
}

/**
 * After every action of a fight: copy what the fight did to the company (part HP, conditions, stress) into the
 * stored hirelings, and credit kills, so a save between any two actions holds them as they are.
 */
export function mirrorCompany(state: GameState, combat: CombatState, events: readonly CombatEvent[]): void {
  const party = state.party;
  if (!party || party.members.length === 0) return;
  for (const r of companyReport(combat)) {
    const m = party.members.find((x) => x.id === r.id);
    if (!m) continue;
    for (const p of r.parts) {
      const own = m.parts[p.id as BodyPartId];
      if (!own) continue;
      own.hp = Math.max(0, Math.round(p.hp));
      own.condition = p.condition;
    }
    m.stress = clamp(Math.round(r.stress), 0, HIRELING_STRESS_MAX);
  }
  for (const e of events) {
    if (e.type !== 'death' || !e.killer) continue;
    const m = party.members.find((x) => x.id === e.killer);
    const victim = combat.combatants.find((c) => c.id === e.target);
    if (m && victim?.side === 'enemy') m.kills += 1;
  }
}

/**
 * A fight is over (`finishFight`): the dead leave the company with their kit, the broken slip away, the line closes
 * up in the order it ended the fight in, and on a victory every survivor earns `HIRELING_XP_SHARE` of the XP.
 * (A defeat is settled by `companyWhenHeroFalls`, called from `die`.)
 */
export function companyAfterFight(state: GameState, combat: CombatState, outcome: CombatOutcome, xp: number, out: RunEvent[]): void {
  const party = state.party;
  if (!party || party.members.length === 0) return;
  const reports = companyReport(combat);
  for (const r of reports) {
    const m = party.members.find((x) => x.id === r.id);
    if (!m) continue;
    if (!r.alive) {
      remove(state, m, 'dead');
      out.push({ type: 'log', text: `${titleOf(m)} is dead. What they carried stays with the body.`, tone: 'death' });
    } else if (r.broken && outcome !== 'defeat') {
      remove(state, m, 'deserted');
      out.push({ type: 'log', text: `${titleOf(m)} has seen enough. When you look round, they are gone, and their pay with them.`, tone: 'stress' });
    }
  }
  // the line as the fight left it (a shove, a death): survivors keep the ranks they ended in
  if (outcome !== 'defeat') {
    const rankOf = new Map<string, number>();
    for (const c of combat.combatants) if (c.side === 'hero' && c.kind !== 'summon') rankOf.set(c.id, c.rank);
    const before = normalizedOrder(party);
    party.order = [...before].sort((a, b) => (rankOf.get(a) ?? 9) - (rankOf.get(b) ?? 9) || before.indexOf(a) - before.indexOf(b));
  }
  if (outcome === 'victory' && xp > 0) {
    const share = Math.round(xp * HIRELING_XP_SHARE);
    for (const m of party.members) {
      const levels = grantHirelingXp(m, share);
      if (levels > 0) out.push({ type: 'log', text: `${m.name} has learned something down here: level ${m.level}.`, tone: 'info' });
    }
  }
}

/**
 * The hero ate — a meal that was due (`enterRoomTicks`), a ration from the pack before it was (the `feed` effect of
 * sim/run), the meal of a rest: the hunger clock is shared, so every hireling eats a ration from the hero's bags too,
 * in formation order. Whoever gets none goes hungry: stress and a little HP, never death. Returns who ate.
 */
export function feedCompany(state: GameState, events: RunEvent[]): string[] {
  const party = state.party;
  const hero = state.hero;
  const fed: string[] = [];
  if (!party || party.members.length === 0 || !hero || !state.run) return fed;
  let eaten = 0;
  const hungry: string[] = [];
  for (const id of normalizedOrder(party)) {
    const m = party.members.find((x) => x.id === id);
    if (!m) continue;
    if (countItems(hero, 'ration') > 0 && consumeItems(hero, 'ration', 1).ok) {
      eaten += 1;
      fed.push(m.id);
      continue;
    }
    hungry.push(m.name);
    addStress(m, HUNGRY_STRESS);
    const torso = m.parts.torso;
    torso.hp = Math.max(1, torso.hp - Math.max(1, Math.round((hirelingMaxHp(m) * HUNGRY_HP_PCT) / 100)));
  }
  if (eaten > 0) {
    events.push({ type: 'itemLost', baseId: 'ration', count: eaten, reason: 'used' });
    events.push({ type: 'log', text: `The company eats: ${eaten} ration${eaten === 1 ? '' : 's'}.`, tone: 'info' });
  }
  if (hungry.length > 0) events.push({ type: 'log', text: `${hungry.join(' and ')} ${hungry.length === 1 ? 'goes' : 'go'} hungry, and ${hungry.length === 1 ? 'says' : 'say'} so.`, tone: 'stress' });
  return fed;
}

/**
 * The hero rested (`resolveRoom` in a rest room). `fed`: the hirelings who ate with him when the rest was a meal
 * (the meal's `feed` effect ran `feedCompany`, which took the rations and told the hungry so: nothing is charged
 * here); undefined when the rest had no meal (a vigil). Whoever ate is mended; the others get a thin rest.
 */
export function restCompany(state: GameState, fed: readonly string[] | undefined, events: RunEvent[]): void {
  const party = state.party;
  const hero = state.hero;
  if (!party || party.members.length === 0 || !hero) return;
  for (const m of party.members) {
    const rest = fed?.includes(m.id) ? REST_FED : REST_UNFED;
    healHireling(m, (hirelingMaxHp(m) * rest.healPct) / 100);
    addStress(m, rest.stress);
  }
  const n = party.members.length;
  const ate = fed ? party.members.filter((m) => fed.includes(m.id)).length : 0;
  events.push({
    type: 'log',
    text: !fed ? 'The company dozes in turns, hands on hilts.' : ate === n ? 'The company sleeps on a full stomach.' : `Only ${ate} of your ${n} hirelings ${ate === 1 ? 'sleeps' : 'sleep'} fed; the rest sleep hungry.`,
    tone: 'heal',
  });
}

/**
 * The hero fell (`die`): the company breaks. Each hireling gets out with a chance by depth, nerves and legs; those
 * who do are still under contract, shaken; the others are lost. The rolls come from a seed of their own (run,
 * depth, place, hireling), never from the run's stream.
 */
export function companyWhenHeroFalls(state: GameState, events: RunEvent[]): CompanyFate[] {
  const run = state.run;
  const party = state.party;
  const fates: CompanyFate[] = (run?.fallen ?? []).map((f) => ({ ...f }));
  if (!run || !party || party.members.length === 0) return fates;
  for (const m of [...party.members]) {
    const lame = m.parts.legL.condition !== 'ok' || m.parts.legR.condition !== 'ok';
    const chance = clamp(ESCAPE.base + ESCAPE.perDepth * (run.depth - 1) + (m.stress >= 70 ? ESCAPE.shaken : 0) + (lame ? ESCAPE.lame : 0), ESCAPE.min, ESCAPE.max);
    const rng = rngFrom(seedRng(hashSeed(run.seed, 'company-escape', run.depth, run.position ?? '', m.id)));
    if (m.parts.torso.hp > 0 && m.parts.head.hp > 0 && rng.next() * 100 < chance) {
      addStress(m, ESCAPE.stress);
      // nobody who got out breaks on the road home: they are frightened, not gone
      m.stress = Math.min(m.stress, HIRELING_STRESS_MAX - 5);
      fates.push(fateOf(m, 'escaped'));
      events.push({ type: 'log', text: `${titleOf(m)} gets out alive and waits for you in Gravenhold.`, tone: 'info' });
    } else {
      party.members = party.members.filter((x) => x.id !== m.id);
      fates.push(fateOf(m, 'lost'));
      events.push({ type: 'log', text: `${titleOf(m)} does not come out of the dark.`, tone: 'death' });
    }
  }
  party.order = normalizedOrder(party);
  return fates;
}

/** The company's part of an extraction summary: who fell on the way and who walks out with the hero. */
export function companyAtExtraction(state: GameState): CompanyFate[] {
  return [...(state.run?.fallen ?? []).map((f) => ({ ...f })), ...partyOf(state).members.map((m) => fateOf(m, 'returned'))];
}

/**
 * Back in Gravenhold (`returnToVillage`, after the expedition is counted): the company mends (what a surgeon can
 * set is set; a severed limb stays severed), drinks some of the fear off, and a new roster waits at the Gate.
 */
export function companyHome(state: GameState, marched: boolean): void {
  const party = state.party;
  if (party) {
    for (const m of party.members) {
      const max = hirelingPartMax(m);
      for (const p of BODY_PARTS) {
        const part = m.parts[p];
        if (part.condition === 'severed') continue;
        part.condition = 'ok';
        part.hp = max[p];
      }
      addStress(m, -VILLAGE_STRESS_RELIEF);
      if (marched) m.expeditions += 1;
    }
    party.order = normalizedOrder(party);
  }
  // only a state that has met the company keeps a roster (an untouched save stays byte-identical)
  if (state.village.roster || (party && party.members.length > 0)) state.village.roster = rollRoster(state);
}
