/**
 * Prints the limb-cliff table of docs/systems/combat.md §9 (ADR 0024). Skipped in normal runs:
 *   LIMBS=600 nix develop -c pnpm vitest run src/sim/combat/limbs.bench.test.ts
 */
import { describe, it } from 'vitest';
import { formatWinGrid, limbCliffTable } from './balance';

const fights = Number(process.env.LIMBS ?? 0);

describe.skipIf(!(fights > 0))('limb cliff bench', () => {
  it('prints the table', () => {
    const rows = limbCliffTable(fights);
    console.log(`\n${formatWinGrid(rows)}`);
  }, 600_000);
});
