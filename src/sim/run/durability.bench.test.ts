/**
 * Opt-in durability statistics (post-MVP item durability, ADR 0031): how much of the main weapon's and the chest
 * armour's durability one expedition costs, measured with the careful bot.
 * `DURABILITY=1 pnpm vitest run src/sim/run/durability.bench.test.ts` (DUR_SEEDS=N, DUR_SCENARIO=first|veteran).
 */
import { describe, it } from 'vitest';
import { ORIGINS } from '../../data/ids';
import type { OriginId } from '../../data/ids';
import { durabilityFraction, wearState } from '../items';
import { DEFAULT_POLICY, createBot, playExpedition } from './bot';
import { newGame } from './new-game';
import { makeVeteran } from './expeditions';

const SEEDS = Number(process.env.DUR_SEEDS ?? 200);

function measure(scenario: 'first' | 'veteran', kits: boolean): string {
  const lines: string[] = [];
  const by: Record<string, { n: number; main: number; chest: number; worn: number; broken: number }> = {};
  for (let i = 0; i < SEEDS; i++) {
    const seed = 1 + i;
    const origin = ORIGINS[i % ORIGINS.length] as OriginId;
    const state = newGame({ seed, origin, name: `Wear ${seed}` });
    if (scenario === 'veteran') makeVeteran(state, seed);
    const supplies = { ...DEFAULT_POLICY.supplies };
    if (!kits) delete supplies.repair_kit;
    const bot = createBot(seed * 31 + 7, { maxDepth: scenario === 'veteran' ? 2 : 1, supplies });
    const r = playExpedition(state, bot, { maxSteps: 20000 });
    if (r.outcome !== 'extracted') continue;
    const eq = state.hero!.inventory.equipment;
    const o = (by[origin] ??= { n: 0, main: 0, chest: 0, worn: 0, broken: 0 });
    o.n += 1;
    o.main += eq.mainHand ? 1 - durabilityFraction(eq.mainHand) : 0;
    o.chest += eq.chest ? 1 - durabilityFraction(eq.chest) : 0;
    for (const item of Object.values(eq)) {
      if (!item) continue;
      const w = wearState(item);
      if (w === 'worn') o.worn += 1;
      if (w === 'broken') o.broken += 1;
    }
  }
  lines.push(`durability ${scenario} (${kits ? 'with' : 'without'} a repair kit), extracted heroes only`);
  for (const [origin, o] of Object.entries(by)) {
    lines.push(`  ${origin.padEnd(12)} n ${String(o.n).padStart(3)}  main hand −${((100 * o.main) / o.n).toFixed(1)} %  chest −${((100 * o.chest) / o.n).toFixed(1)} %  worn pieces ${o.worn}  broken ${o.broken}`);
  }
  return lines.join('\n');
}

describe.skipIf(!process.env.DURABILITY)('durability statistics', () => {
  it('wear per expedition', () => {
    const scenarios = (process.env.DUR_SCENARIO ? [process.env.DUR_SCENARIO] : ['first', 'veteran']) as ('first' | 'veteran')[];
    for (const s of scenarios) {
      console.log(measure(s, false));
      console.log(measure(s, true));
    }
  }, 900_000);
});
