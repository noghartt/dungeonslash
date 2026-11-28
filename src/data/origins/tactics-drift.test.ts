/**
 * ORIGIN_DEFS[o].tactics is a verbatim copy of sim-combat's balance-tuned defaults (src/data/skills/tactics.ts);
 * registries may not import each other, so this test keeps the copies equal.
 */
import { describe, expect, it } from 'vitest';
import { seedRng } from '../../core/rng';
import { ORIGINS } from '../ids';
import { defaultTactics } from '../skills';
import { createHero } from '../../sim/stats';
import { validateTactics } from '../../sim/combat';
import type { TacticRule } from '../../sim/types';
import { getOrigin } from './index';

const withoutIds = (rules: readonly TacticRule[]) => rules.map(({ id: _id, ...rest }) => rest);

describe('origin tactics', () => {
  for (const origin of ORIGINS) {
    it(`${origin}: equal to defaultTactics (rule ids aside) and valid for a new hero`, () => {
      expect(withoutIds(getOrigin(origin).tactics)).toEqual(withoutIds(defaultTactics(origin)));
      const hero = createHero({ name: 'T', origin }, { rng: seedRng(1), ids: { next: 1 } });
      expect(withoutIds(hero.tactics)).toEqual(withoutIds(defaultTactics(origin)));
      expect(new Set(hero.tactics.map((r) => r.id)).size).toBe(hero.tactics.length);
      expect(validateTactics(hero, hero.tactics).filter((p) => p.severity === 'error')).toEqual([]);
    });
  }
});
