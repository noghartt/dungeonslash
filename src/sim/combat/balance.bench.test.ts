/**
 * Prints the balance table of docs/systems/combat.md. Skipped in normal runs:
 *   BALANCE=2000 nix develop -c pnpm vitest run src/sim/combat/balance.bench.test.ts
 */
import { describe, it } from 'vitest';
import { TIER_FIGHTS, balanceTable, deepTable, formatMisses, formatTable, formatWinGrid, tierMisses } from './balance';

const fights = Number(process.env.BALANCE ?? 0);

describe.skipIf(!(fights > 0))('balance bench', () => {
  it('prints the table', () => {
    // boundaries:allow perf-now -- wall-clock timing of the bench itself (fights/s); no outcome depends on it
    const t0 = performance.now();
    const rows = balanceTable(fights);
    // boundaries:allow perf-now -- see above
    const ms = performance.now() - t0;
    const total = rows.reduce((n, r) => n + r.stats.fights, 0);
    console.log(`\n${formatTable(rows)}\n\n${total} fights in ${ms.toFixed(0)} ms (${Math.round((total / ms) * 1000)} fights/s)`);
    const deep = deepTable(TIER_FIGHTS);
    const misses = tierMisses(deep);
    console.log(`\n${formatWinGrid(rows)}\n\n${formatWinGrid(deep)}\n\n${formatMisses(misses)}\n\nKNOWN_MISSES = ${JSON.stringify(misses.map((m) => m.key), null, 2)}`);
    for (const r of rows) if (Object.keys(r.stats.deathCauses).length) console.log(r.scenario, r.origin, JSON.stringify(r.stats.deathCauses), 'stalemates', r.stats.stalemates);
  }, 600_000);
});
