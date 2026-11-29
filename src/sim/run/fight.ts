/**
 * Fights inside rooms: start (ambush, flee rules), advance one action at a time through sim/combat, and apply the
 * result to the run (XP, loot pile, boss aftermath, death).
 */
import { hashSeed, seedRng } from '../../core/rng';
import { createCombat, command, isOver, next } from '../combat';
import { HERO_COMBATANT_ID } from '../types';
import type { AmbushKind, CombatCommand, CombatEvent, CombatState, DeathCause, EncounterInstance, GameState, ItemInstance, RunEvent, RunState, TimedBonus } from '../types';
import { getDungeon } from '../../data/dungeons';
import { effectiveLight } from '../dungeon/checks';
import { bossOf, creatureName } from '../dungeon/enemy-data';
import { genCtx, heroOf, heroStress, settleHero, statsOf, xpHero } from './hero';
import { FLEE_STRESS } from '../../data/ids';
import { addToRoomLoot, safeRollLoot } from './loot';
import { die, recordBossKill, roomFlood } from './flow';
import { companyAfterFight, mirrorCompany, partyForFight } from '../party';

/** Seed of a room's fight: `hashSeed(run.seed, depth, nodeId, 'fight', attempt)` (contract-2). */
export const fightSeed = (run: RunState, nodeId: string, attempt: number): number => hashSeed(run.seed, run.depth, nodeId, 'fight', attempt);

/** Id of the curse a flooded room lays on the hero for the length of a fight (never stored on the run). */
export const FLOOD_BUFF_ID = 'flood';

/**
 * What the hero carries into a fight besides the build: the run's buffs (copies) and, in a flooded room (ADR 0029),
 * the water's own curse (`DungeonDef.flood.bonus`). It lives in the fight's context only, so nothing has to be
 * taken off afterwards.
 */
export function fightBuffs(run: RunState): TimedBonus[] {
  const buffs = structuredClone(run.buffs);
  const flood = roomFlood(run);
  if (flood) buffs.push({ id: FLOOD_BUFF_ID, name: flood.name, description: flood.text, bonus: structuredClone(flood.bonus), positive: false });
  return buffs;
}

export function startFight(state: GameState, encounter: EncounterInstance, ambush: AmbushKind, canFlee: boolean): RunEvent[] {
  const run = state.run as RunState;
  const room = run.room;
  if (!room) return [];
  const hero = heroOf(state);
  // contract-2 F1: the fight's only randomness is its seed (room + attempt), never run.rng
  const attempts = (run.attempts ??= {});
  const attempt = attempts[room.nodeId] ?? 0;
  attempts[room.nodeId] = attempt + 1;
  const seed = fightSeed(run, room.nodeId, attempt);
  // ADR 0030: the company fights beside the hero in its formation (absent when nobody is hired)
  const party = partyForFight(state);
  // copies: state must never share objects (a save / load would split them)
  room.combat = createCombat(
    hero,
    structuredClone(encounter),
    { seed, light: run.light, dungeon: run.dungeon, depth: run.depth, roomType: room.type, ambush, canFlee: canFlee && room.type !== 'boss', buffs: fightBuffs(run), ...(party ? { party } : {}) },
    { rng: seedRng(seed), ids: state.ids },
  );
  room.phase = 'combat';
  room.prompt = null;
  run.counters.fights += 1;
  const events: RunEvent[] = [];
  if (ambush !== 'none') events.push({ type: 'ambush', kind: ambush });
  events.push({ type: 'combatStarted', encounter: structuredClone(encounter) });
  return events;
}

function heroDeath(events: readonly CombatEvent[], combat: CombatState): { cause: DeathCause; killer?: string } {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i] as CombatEvent;
    if (e.type === 'death' && e.target === HERO_COMBATANT_ID) {
      const killer = e.killer ? combat.combatants.find((c) => c.id === e.killer) : undefined;
      return killer ? { cause: e.cause, killer: killer.defId ? creatureName(killer.defId) : killer.name } : { cause: e.cause };
    }
  }
  return { cause: 'damage' };
}

/** Apply a finished fight to the run. */
export function finishFight(state: GameState, events: readonly CombatEvent[]): RunEvent[] {
  const run = state.run as RunState;
  const room = run.room;
  const combat = room?.combat;
  if (!room || !combat) return [];
  const out: RunEvent[] = [];
  const result = combat.result;
  const outcome = combat.outcome ?? result?.outcome ?? 'defeat';
  run.light = Math.max(0, Math.min(100, Math.round(combat.light)));
  out.push(outcome === 'fled' ? { type: 'combatEnded', outcome, fledNode: room.nodeId } : { type: 'combatEnded', outcome });

  // fight-counted run buffs
  for (const b of [...run.buffs]) {
    if (b.fightsLeft === undefined) continue;
    b.fightsLeft -= 1;
    if (b.fightsLeft <= 0) {
      run.buffs = run.buffs.filter((x) => x !== b);
      out.push({ type: 'buff', buff: b, gained: false });
    }
  }
  // weapon oils are worn down by the combat engine itself (sim-combat #57.6)

  const kills = result?.kills ?? [];
  run.counters.kills += kills.length;
  state.meta.kills += kills.length;
  room.combat = null;
  // ADR 0030: the dead leave the company, the broken desert, survivors of a victory learn
  companyAfterFight(state, combat, outcome, result?.xp ?? 0, out);

  if (outcome === 'defeat') {
    const d = heroDeath(events, combat);
    out.push(...die(state, d.cause));
    if (d.killer && state.lastRun) state.lastRun.killer = d.killer;
    return out;
  }
  if (outcome === 'fled') {
    // contract-6 / ruling R1 (#661): the hero slipped PAST the fight — he stays on the node, which counts as passed
    // (visited + fled, never fought again), with no spoils and no XP; the price is FLEE_STRESS on top
    settleHero(state, out); // while the room (and its floor) still exists
    const node = run.map.nodes.find((n) => n.id === room.nodeId);
    if (node) {
      node.visited = true;
      node.fled = true;
    }
    run.room = null;
    run.status = 'map';
    out.push({ type: 'log', text: 'You slip past them into the dark. No spoils.', tone: 'info' });
    if (heroStress(state, FLEE_STRESS, 'fled', out)) out.push(...die(state, 'heartAttack'));
    return out;
  }

  // victory
  if (result && result.xp > 0) xpHero(state, result.xp, out, true); // already scaled by xpGain (#57.7)
  const stats = statsOf(state);
  const ctx = genCtx(state);
  const opts = { depth: run.depth, light: effectiveLight(state, stats), magicFind: stats.stats.magicFind ?? 0, goldFind: stats.stats.goldFind ?? 0, seed: state.seed };
  const loot: ItemInstance[] = [...(result?.loot ?? [])];
  const dungeon = getDungeon(run.dungeon);
  const d = room.detail;
  if (d.type === 'treasure') {
    d.opened = true;
    const table = dungeon.loot.treasure;
    if (table) loot.push(...safeRollLoot(table, ctx, opts));
  } else if (d.type === 'combat' || d.type === 'elite' || d.type === 'boss') {
    const table = dungeon.loot[d.type];
    if (table) loot.push(...safeRollLoot(table, ctx, opts));
  } else {
    const table = dungeon.loot.combat;
    if (table) loot.push(...safeRollLoot(table, ctx, opts));
  }
  if (d.type === 'boss') {
    const boss = bossOf(d.encounter);
    if (boss) out.push({ type: 'bossDefeated', boss });
    recordBossKill(state, out);
  }
  if (loot.length > 0) {
    addToRoomLoot(state, loot, out);
    room.phase = 'loot';
  } else room.phase = 'done';
  return out;
}

export function advanceCombat(state: GameState): { events: CombatEvent[]; runEvents: RunEvent[] } {
  const run = state.run;
  const combat = run?.room?.combat;
  if (!run || !combat || !state.hero || run.room?.phase !== 'combat') return { events: [], runEvents: [] };
  const events = isOver(combat) ? [] : next(combat, state.hero, { rng: seedRng(combat.context.seed), ids: state.ids });
  run.light = Math.max(0, Math.min(100, Math.round(combat.light)));
  mirrorCompany(state, combat, events);
  if (!isOver(combat)) return { events, runEvents: [] };
  return { events, runEvents: finishFight(state, events) };
}

export function commandCombat(state: GameState, cmd: CombatCommand): CombatEvent[] {
  const combat = state.run?.room?.combat;
  if (!combat || !state.hero) return [];
  return command(combat, state.hero, cmd);
}
