/** Opt-in expedition statistics: `EXPEDITIONS=1 pnpm vitest run src/sim/run/expeditions.bench.test.ts` (EXP_SEEDS=N). */
import { describe, it } from 'vitest';
import { formatExpeditionStats, measureExpeditions } from './expeditions';

const SEEDS = Number(process.env.EXP_SEEDS ?? 200);

describe.skipIf(!process.env.EXPEDITIONS)('expedition statistics', () => {
  it('first expedition and veteran', () => {
    for (const scenario of ['first', 'veteran'] as const) console.log(formatExpeditionStats(measureExpeditions({ seeds: SEEDS, scenario })));
  }, 600_000);
});
