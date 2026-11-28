/**
 * Integration: a bot plays whole expeditions through the public API on the real character, items, combat and
 * world code (enter → paths → rooms → fights → boss → descend / extract or die → village → sell / buy → again),
 * for many seeds, asserting the state invariants after EVERY step.
 */
import { describe, expect, it } from 'vitest';
import { hashString } from '../../core/rng';
import { isNotImplemented } from '../../core/errors';
import { ORIGINS } from '../../data/ids';
import type { GameState } from '../types';
import { checkInvariants } from './invariants';
import { createBot, newGame, playExpedition, type ExpeditionResult } from './index';

const ready = (() => {
  try {
    const state = newGame({ seed: 1 });
    playExpedition(state, createBot(1), { maxSteps: 400 });
    return true;
  } catch (e) {
    if (isNotImplemented(e)) return false;
    throw e;
  }
})();

const SEEDS = Number(process.env.EXPEDITION_SEEDS ?? 40);
const EXPEDITIONS = Number(process.env.EXPEDITION_RUNS ?? 4);
const MAX_STEPS = 6000;

interface Played {
  results: ExpeditionResult[];
  hash: number;
  state: GameState;
}

function play(seed: number, check: boolean): Played {
  const origin = ORIGINS[seed % ORIGINS.length];
  const state = newGame({ seed, origin, name: `Bot ${seed}` });
  const bot = createBot(seed * 31 + 7, { maxDepth: 1 + (seed % 3), greed: (seed % 5) / 4 });
  const results: ExpeditionResult[] = [];
  for (let e = 0; e < EXPEDITIONS; e++) {
    const r = playExpedition(state, bot, {
      maxSteps: MAX_STEPS,
      onStep: check
        ? (step, s) => {
            const problems = checkInvariants(s);
            if (problems.length > 0) throw new Error(`seed ${seed} exp ${e} step ${bot.steps} ${step.action}(${JSON.stringify(step.args)}): ${problems.slice(0, 5).join(' | ')}`);
            if (s.village.gold < 0) throw new Error('negative gold');
          }
        : undefined,
    });
    results.push(r);
    if (r.outcome === 'stuck') break;
  }
  return { results, hash: hashString(JSON.stringify(state)), state };
}

describe.skipIf(!ready)('bot expeditions (real sim)', () => {
  const all: ExpeditionResult[] = [];
  let bosses = 0;
  let levels = 0;

  it(`plays ${SEEDS} seeds × ${EXPEDITIONS} expeditions without breaking an invariant or getting stuck`, () => {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const { results, state } = play(seed, true);
      for (const r of results) expect(r.outcome, `seed ${seed}`).not.toBe('stuck');
      expect(state.run).toBeNull();
      expect(state.meta.expeditions).toBe(results.length);
      all.push(...results);
      bosses += state.meta.bossesKilled;
      levels += state.hero!.level;
    }
    const deaths = all.filter((r) => r.outcome === 'dead').length;
    const extractions = all.filter((r) => r.outcome === 'extracted').length;
    const depth = all.reduce((s, r) => s + r.depth, 0) / all.length;
    const maxDepth = Math.max(...all.map((r) => r.depth));
    const steps = all.reduce((s, r) => s + r.steps, 0) / all.length;
    // printed for docs/systems/world.md
    console.log(`[expeditions] n=${all.length} deaths=${deaths} extractions=${extractions} meanDepth=${depth.toFixed(2)} maxDepth=${maxDepth} meanSteps=${steps.toFixed(0)} bossKills=${bosses} meanFinalLevel=${(levels / SEEDS).toFixed(2)}`);
    expect(deaths + extractions).toBe(all.length);
    expect(extractions).toBeGreaterThan(0);
  }, 300_000);

  it('is deterministic: the same seed gives the same final state', () => {
    for (const seed of [3, 8]) {
      expect(play(seed, false).hash).toBe(play(seed, false).hash);
    }
  }, 120_000);
});
