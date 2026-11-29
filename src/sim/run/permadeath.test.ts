/**
 * Permadeath (ADR 0028): death ends the hunt — no Gravedigger, no fee, no burial kit — and the fallen hero's record.
 * Fights are scripted by a fake combat engine (as in run.test.ts) so the test chooses the outcome.
 */
import { describe, expect, it, vi } from 'vitest';
import { availableMoves, getNode } from '../dungeon/level';
import type { CombatOutcome, GameState, RunEvent } from '../types';
import { advanceCombat, checkInvariants, enterDungeon, fallenRecord, gameMode, isFallen, isPermadeath, moveTo, newGame, returnToVillage } from './index';

const fight = vi.hoisted(() => ({ outcome: 'defeat' as CombatOutcome }));

vi.mock('../combat', () => ({
  createCombat: (_hero: unknown, _enc: unknown, context: { light: number }) => ({ id: 'c1', rng: { a: 1, b: 2, c: 3, d: 4 }, context, turn: 0, combatants: [], queue: [], light: context.light, tactics: [], outcome: null, result: null, started: false }),
  next: (s: { turn: number; outcome: CombatOutcome | null; result: unknown }) => {
    s.turn++;
    if (s.turn < 2) return [{ type: 'turnStart', actor: 'hero', turn: s.turn }];
    const outcome = fight.outcome;
    s.outcome = outcome;
    s.result = { outcome, turns: s.turn, xp: outcome === 'defeat' ? 0 : 20, loot: [], kills: outcome === 'victory' ? ['ghoul'] : [], woundsTaken: [], stressGained: 0 };
    const events: unknown[] = [];
    if (outcome === 'defeat') events.push({ type: 'death', target: 'hero', cause: 'damage', leavesCorpse: true });
    events.push({ type: 'combatEnd', outcome, result: s.result });
    return events;
  },
  isOver: (s: { outcome: CombatOutcome | null }) => s.outcome !== null,
  command: () => [],
}));

function ok<T>(r: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!r.ok) throw new Error(`expected ok, got ${r.reason}`);
  return r.value;
}

/** Enter the Ossuary, walk into a combat room and lose the fight. */
function dieInAFight(state: GameState): RunEvent[] {
  ok(enterDungeon(state, 'ossuary'));
  const run = state.run!;
  const id = availableMoves(run.map, run.position)[0]!;
  getNode(run.map, id).type = 'combat';
  ok(moveTo(state, id));
  for (let i = 0; i < 10; i++) {
    const r = advanceCombat(state);
    if (r.runEvents.length > 0) return r.runEvents;
  }
  throw new Error('fight did not end');
}

describe('permadeath mode', () => {
  it('is opt-in: a new game is standard and carries no mode field unless asked', () => {
    const standard = newGame({ seed: 5 });
    expect('mode' in standard).toBe(false);
    expect(gameMode(standard)).toBe('standard');
    expect(isPermadeath(standard)).toBe(false);
    expect(JSON.stringify(newGame({ seed: 5, mode: 'standard' }))).toBe(JSON.stringify(standard));
    const pd = newGame({ seed: 5, mode: 'permadeath' });
    expect(pd.mode).toBe('permadeath');
    expect(isPermadeath(pd)).toBe(true);
    // the same hero and village otherwise
    expect(JSON.stringify({ ...pd, mode: undefined })).toBe(JSON.stringify({ ...standard, mode: undefined }));
  });

  it('death ends the hunt: no patch-up, no fee, no debt, no burial kit, no trauma', () => {
    const state = newGame({ seed: 11, origin: 'hunter', name: 'Ysolde', mode: 'permadeath' });
    state.village.gold = 100;
    const stashBefore = JSON.stringify(state.village.stash);
    const traumasBefore = [...state.hero!.mind.traumas];
    const events = dieInAFight(state);
    expect(state.run?.status).toBe('dead');
    expect(state.lastRun).toMatchObject({ outcome: 'dead', cause: 'damage', permadeath: true });
    expect(state.lastRun?.deathFee).toBeUndefined();
    expect(state.village.gold).toBe(100);
    expect(state.village.debt ?? 0).toBe(0);
    expect(JSON.stringify(state.village.stash)).toBe(stashBefore);
    expect(state.hero!.mind.traumas).toEqual(traumasBefore);
    expect(state.meta.deaths).toBe(1);
    expect(events.some((e) => e.type === 'died')).toBe(true);
    expect(events.some((e) => e.type === 'log' && /dead stay dead/.test(e.text))).toBe(true);
    expect(events.some((e) => e.type === 'log' && /Gravedigger/.test(e.text))).toBe(false);
    expect(isFallen(state)).toBe(true);
    expect(checkInvariants(state)).toEqual([]);
  });

  it('the fallen cannot walk home: returnToVillage refuses and changes nothing', () => {
    const state = newGame({ seed: 12, mode: 'permadeath' });
    dieInAFight(state);
    const before = JSON.stringify(state);
    expect(returnToVillage(state)).toMatchObject({ ok: false, reason: 'invalid' });
    expect(JSON.stringify(state)).toBe(before);
  });

  it('a standard death is untouched: the Gravedigger still drags the hero home', () => {
    const state = newGame({ seed: 11, origin: 'hunter', name: 'Ysolde' });
    dieInAFight(state);
    expect(state.lastRun?.permadeath).toBeUndefined();
    expect(state.lastRun?.deathFee).toBeGreaterThan(0);
    expect(isFallen(state)).toBe(false);
    expect(fallenRecord(state)).toBeNull();
    ok(returnToVillage(state));
    expect(state.run).toBeNull();
  });

  it('records the fallen hero for the Graveyard: name, origin, level, where, how, expeditions', () => {
    const state = newGame({ seed: 13, origin: 'occultist', name: 'Maud', mode: 'permadeath' });
    expect(fallenRecord(state)).toBeNull();
    dieInAFight(state);
    const rec = fallenRecord(state)!;
    expect(rec).toMatchObject({ name: 'Maud', origin: 'occultist', level: state.hero!.level, dungeon: 'ossuary', depth: 1, cause: 'damage', expeditions: 1 });
    expect(rec.id).toBe(`${state.seed}:${state.run!.id}`); // made without a huntId: the fallback
    const withId = newGame({ seed: 13, mode: 'permadeath', huntId: 'hunt-a' });
    expect(withId.huntId).toBe('hunt-a');
    dieInAFight(withId);
    expect(fallenRecord(withId)?.id).toBe('hunt-a');
    // only a permadeath hunt keeps the id
    expect('huntId' in newGame({ seed: 13, huntId: 'x' })).toBe(false);
    expect(rec.date).toBeUndefined();
    // plain JSON, stable
    expect(JSON.parse(JSON.stringify(rec))).toEqual(rec);
    expect(fallenRecord(structuredClone(state))).toEqual(rec);
  });
});
