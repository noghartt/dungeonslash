/**
 * Room choices (`resolveRoom`): generic EventDef resolution (requirements, stat checks, weighted outcomes,
 * effects) plus the built-in behaviour of chests, mimics, traps, shrines, rest sites, exits and bosses.
 */
import { rngFrom } from '../../core/rng';
import { applyDamageToPart } from '../body';
import { consumeItems } from '../inventory';
import { getDungeon } from '../../data/dungeons';
import type { EncounterInstance, EventChoiceDef, EventDef, EventOutcomeDef, GameState, Result, RoomState, RunEvent, RunState, StatCheck } from '../types';
import { checkChance, effectiveLight } from '../dungeon/checks';
import { findAnyEvent, lookupEvent } from '../dungeon/events';
import { findEncounterDef } from '../dungeon/enemy-data';
import { roomPrompt, TRAP_BACK } from '../dungeon/rooms';
import { applyEffects, depthDamageScale, newEnv, type EffectEnv } from './effects';
import { genCtx, heroOf, statsOf, xpHero } from './hero';

/** XP for a resolved curio, trap, event or shrine (#935): 14 × depth, once per room. */
export const RESOLVED_ROOM_XP_PER_DEPTH = 14;
import { addToRoomLoot, safeRollLoot } from './loot';
import { startFight } from './fight';
import { wearHeroGear } from './wear';
import { WEAR } from '../../data/items';
import { die, performExtract } from './flow';
import { fail, ok } from '../village/util';
import { restCompany } from '../party';

function rollCheck(state: GameState, check: StatCheck, events: RunEvent[]): boolean {
  const chance = checkChance(statsOf(state), check);
  const success = rngFrom(genCtx(state).rng).int(0, 99) < chance;
  events.push({ type: 'check', check, chance, success });
  return success;
}

function pickOutcome(state: GameState, outcomes: readonly EventOutcomeDef[] | undefined): EventOutcomeDef | null {
  if (!outcomes || outcomes.length === 0) return null;
  return rngFrom(genCtx(state).rng).weighted(outcomes, (o) => o.weight ?? 1);
}

/** Pay a choice's prices (item, gold, HP: contract-3). Assumes `requirementProblem` passed. */
function payRequirements(state: GameState, choice: EventChoiceDef, events: RunEvent[]): void {
  const req = choice.requires;
  if (!req) return;
  const hero = heroOf(state);
  if (req.item && req.consumesItem && consumeItems(hero, req.item, 1).ok) events.push({ type: 'itemLost', baseId: req.item, count: 1, reason: 'cost' });
  if (req.gold && req.consumesGold !== false && consumeItems(hero, 'gold_coins', req.gold).ok) events.push({ type: 'gold', delta: -req.gold, reason: 'spent' });
  if (req.hp) {
    // an exact price: torso first (it may reach 0: Death's Door, never death), then the legs, arms and head kept at
    // 1 HP while possible, then whatever is left; no wound, no deathblow roll — a price is not an attack
    const stats = statsOf(state);
    const parts = hero.body.parts;
    let left = req.hp;
    const take = (part: 'head' | 'torso' | 'armL' | 'armR' | 'legL' | 'legR', keep: number): void => {
      if (left <= 0 || parts[part].condition !== 'ok') return;
      const n = Math.min(left, Math.max(0, parts[part].hp - keep));
      if (n <= 0) return;
      const r = applyDamageToPart(hero.body, part, n, { maxHp: stats.stats.maxHp, damageType: 'slash', injuryResist: 100, deathblowResist: 100, cannotBeSevered: true, noInjuries: true, noDeathblow: true }, genCtx(state));
      left -= r.dealt;
      events.push({ type: 'damage', part, amount: r.dealt, damageType: 'slash', hp: parts[part].hp });
      if (r.enteredDeathsDoor) events.push({ type: 'deathsDoor', entered: true });
    };
    take('torso', 0);
    for (const part of ['legL', 'legR', 'armL', 'armR', 'head'] as const) take(part, 1);
    for (const part of ['legL', 'legR', 'armL', 'armR', 'head'] as const) take(part, 0);
  }
}

/**
 * Resolve one EventDef choice: pay, roll the check, pick an outcome, apply its effects. Returns the env (pending
 * items, combat, extraction, death) and the outcome.
 */
export function resolveChoice(state: GameState, choice: EventChoiceDef, env: EffectEnv): { success: boolean; outcome: EventOutcomeDef | null } {
  const room = (state.run as RunState).room as RoomState;
  payRequirements(state, choice, env.events);
  const success = choice.check ? rollCheck(state, choice.check, env.events) : true;
  const outcome = pickOutcome(state, success ? choice.success : choice.failure);
  const text = outcome?.text ?? (success ? 'It is done.' : 'Nothing comes of it.');
  const tone = success ? 'info' : 'stress';
  room.log.push({ text, tone });
  env.events.push({ type: 'log', text, tone });
  if (outcome) applyEffects(state, outcome.effects, env);
  return { success, outcome };
}

/** After effects: death, extraction, a fight, the loot pile, and the next phase. */
function settle(state: GameState, env: EffectEnv, nextPhase: RoomState['phase']): RunEvent[] {
  const run = state.run as RunState;
  const events = env.events;
  if (env.dead) {
    events.push(...die(state, env.dead));
    return events;
  }
  const room = run.room as RoomState;
  if (env.pending.length > 0) addToRoomLoot(state, env.pending, events);
  if (env.extract) {
    performExtract(state, room.type === 'exit' ? 'exit' : 'return_bell', events, false);
    return events;
  }
  if (env.combat) {
    events.push(...startFight(state, env.combat, 'none', true));
    return events;
  }
  room.phase = nextPhase === 'done' && room.loot && room.loot.items.length > 0 ? 'loot' : nextPhase;
  room.prompt = roomPrompt(state, room);
  return events;
}

function mimicEncounter(depth: number): EncounterInstance {
  const def = findEncounterDef('special_mimic');
  if (def) return { encounterId: def.id, enemies: def.enemies.map((e) => ({ id: e.id, rank: e.rank, level: depth })) };
  return { encounterId: 'special_mimic', enemies: [{ id: 'mimic', rank: 1, level: depth }] };
}

/**
 * post-MVP durability (ADR 0031): a trap that catches the hero — sprung unseen, or a failed disarm / edge past of a
 * detected one (both report `trapSprung` with `avoided: false`) — bites into every armour piece he wears.
 */
export function trapWear(state: GameState, avoided: boolean, env: EffectEnv): void {
  if (avoided || env.dead || !state.hero) return;
  wearHeroGear(state.hero, WEAR.trap, env.events);
}

/** An undetected trap goes off as the hero walks in (`_sprung`, an AGI reflex save). */
export function springTrap(state: GameState): RunEvent[] {
  const run = state.run as RunState;
  const room = run.room as RoomState;
  const d = room.detail;
  if (d.type !== 'trap') return [];
  const def = lookupEvent(d.eventId);
  const env = newEnv('trap', depthDamageScale(run.depth));
  const choice = def.choices.find((c) => c.id === '_sprung');
  d.sprung = true;
  env.events.push({ type: 'log', text: def.title, tone: 'stress' });
  if (!choice) {
    env.events.push({ type: 'trapSprung', detected: false, avoided: false });
    return settle(state, env, 'done');
  }
  const r = resolveChoice(state, choice, env);
  env.events.splice(1, 0, { type: 'trapSprung', detected: false, avoided: r.success });
  trapWear(state, r.success, env);
  return settle(state, env, 'done');
}

function openChest(state: GameState, env: EffectEnv): RunEvent[] {
  const run = state.run as RunState;
  const room = run.room as RoomState;
  const d = room.detail;
  if (d.type !== 'treasure') return env.events;
  if (d.mimic && !d.mimicRevealed) {
    d.mimicRevealed = true;
    const text = 'The lid yawns open on rows of teeth. The chest was hungry.';
    room.log.push({ text, tone: 'boss' });
    env.events.push({ type: 'mimicRevealed' }, { type: 'log', text, tone: 'boss' });
    env.events.push(...startFight(state, mimicEncounter(run.depth), 'heroSurprised', true));
    return env.events;
  }
  d.opened = true;
  const stats = statsOf(state);
  const dungeon = getDungeon(run.dungeon);
  const table = d.locked ? `${run.dungeon}_treasure_locked` : (dungeon.loot.treasure ?? `${run.dungeon}_treasure`);
  env.pending.push(...safeRollLoot(table, genCtx(state), { depth: run.depth, light: effectiveLight(state, stats), magicFind: stats.stats.magicFind ?? 0, goldFind: stats.stats.goldFind ?? 0, seed: state.seed }));
  return settle(state, env, 'done');
}

export function resolveRoom(state: GameState, choiceId: string): Result<RunEvent[]> {
  const run = state.run;
  if (!run || !state.hero) return fail('not_in_run');
  const room = run.room;
  if (run.status !== 'room' || !room) return fail('invalid', 'not in a room');
  if (room.phase === 'combat') return fail('in_combat');
  if (room.phase !== 'prompt') return fail('invalid', 'nothing to decide');
  const prompt = roomPrompt(state, room);
  const shown = prompt?.choices.find((c) => c.id === choiceId);
  if (!shown) return fail('invalid', `no choice ${choiceId}`);
  if (!shown.enabled) return fail(shown.disabledReason ?? 'unavailable');
  room.used = [...(room.used ?? []), choiceId];
  const env = newEnv(room.type === 'trap' ? 'trap' : 'event', depthDamageScale(run.depth));
  const d = room.detail;
  const defChoice = (def: EventDef): EventChoiceDef | undefined => def.choices.find((c) => c.id === choiceId);

  switch (d.type) {
    case 'combat':
    case 'elite':
      return ok([]);
    case 'boss':
      return ok(startFight(state, d.encounter, 'none', false));
    case 'merchant':
      return ok(settle(state, env, 'done'));
    case 'treasure': {
      const def = lookupEvent(d.eventId);
      const choice = defChoice(def);
      if (choiceId === 'leave') return ok(settle(state, env, 'done'));
      if (choiceId === 'fight') return ok(startFight(state, mimicEncounter(run.depth), 'enemySurprised', true));
      if (choiceId === 'inspect') {
        const check = choice?.check ?? { attributes: ['PER'], stat: 'searchPower', difficulty: 12 };
        const success = rollCheck(state, check, env.events);
        let text: string;
        if (success && d.mimic) {
          d.mimicRevealed = true;
          text = 'The wood is warm. It breathes. There are teeth in the seam of the lid.';
          env.events.push({ type: 'mimicRevealed' });
        } else if (success) text = d.locked ? 'A sturdy lock, but only a lock. Nothing else is wrong with it.' : 'Only a chest. Nothing is wrong with it.';
        else text = (choice?.failure?.[0]?.text ?? 'You see nothing amiss.');
        room.log.push({ text, tone: 'info' });
        env.events.push({ type: 'log', text, tone: 'info' });
        return ok(settle(state, env, 'prompt'));
      }
      if (choice) {
        const r = resolveChoice(state, choice, env);
        if (env.dead) return ok(settle(state, env, 'done'));
        if (choiceId === 'force' && !r.success) return ok(settle(state, env, 'prompt'));
      }
      return ok(openChest(state, env));
    }
    case 'trap':
      if (choiceId === TRAP_BACK) return ok(turnBack(state));
      return resolveEventRoom(state, d, choiceId, env, defChoice);
    case 'curio':
    case 'shrine':
    case 'rest':
    case 'event':
    case 'exit':
      return resolveEventRoom(state, d, choiceId, env, defChoice);
  }
}

/** Shared resolution of the EventDef rooms (curio, trap, shrine, rest, event, exit). */
function resolveEventRoom(
  state: GameState,
  d: Extract<RoomState['detail'], { eventId: string }>,
  choiceId: string,
  env: EffectEnv,
  defChoice: (def: EventDef) => EventChoiceDef | undefined,
): Result<RunEvent[]> {
  const run = state.run as RunState;
  const room = run.room as RoomState;
  const def = lookupEvent(d.eventId);
  const choice = defChoice(def);
  if (!choice) return fail('invalid');
  const r = resolveChoice(state, choice, env);
  let next: RoomState['phase'] = 'done';
  if (d.type === 'curio') d.searched = true;
  if (d.type === 'trap') {
    d.sprung = true;
    env.events.unshift({ type: 'trapSprung', detected: true, avoided: r.success });
    trapWear(state, r.success, env);
  }
  if (d.type === 'shrine') d.used = choice.shrineAction ?? 'pray';
  if (d.type === 'rest' && choiceId !== 'leave') {
    d.rested = true;
    next = 'prompt';
    // ADR 0030: the company rests with the hero; a meal for him is a meal each for them
    // (a meal for him was a meal each for them: the choice's `feed` effect ran `feedCompany`, `env.companyFed` says who ate)
    if (r.success && !env.dead) restCompany(state, env.companyFed, env.events);
  }
  if (d.type === 'event' && r.outcome?.next && findAnyEvent(r.outcome.next)) {
    d.eventId = r.outcome.next;
    room.used = [];
    const chained = lookupEvent(d.eventId);
    if (chained.once && !run.seenEvents.includes(chained.id)) run.seenEvents.push(chained.id);
    next = 'prompt';
  }
  // #935: a careful road must not starve XP — a curio searched, a trap disarmed or edged past, an event seen
  // through or a shrine used pays like a small fight (once per room: the room is done after it). Not when the
  // outcome starts a fight (that fight pays its own XP, a flight none), and not for the neutral built-in 'leave'
  // (walking past); named walk-away choices with their own effects are resolutions and do pay.
  // #1109: a rest that is used (ration eaten or vigil kept) pays the same; it stays open for scrolls afterwards
  const usedRest = d.type === 'rest' && d.rested && choiceId !== 'leave';
  const resolved = next === 'done' && (d.type === 'curio' || d.type === 'trap' || d.type === 'event' || d.type === 'shrine');
  if (!env.dead && !env.combat && choiceId !== 'leave' && (resolved || usedRest)) {
    xpHero(state, RESOLVED_ROOM_XP_PER_DEPTH * run.depth, env.events);
  }
  return ok(settle(state, env, next));
}

/** Turn back from a detected trap (ruling R2): to the previous node, the trap room stays armed and unvisited. */
function turnBack(state: GameState): RunEvent[] {
  const run = state.run as RunState;
  const room = run.room as RoomState;
  const node = run.map.nodes.find((n) => n.id === room.nodeId);
  if (node) node.visited = false;
  run.position = run.previous ?? null;
  run.room = null;
  run.status = 'map';
  const text = 'You back away from the mechanism and retrace your steps.';
  return [{ type: 'log', text, tone: 'info' }];
}
