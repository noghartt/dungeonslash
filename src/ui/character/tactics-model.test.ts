import { describe, expect, it } from 'vitest';
import { getOrigin } from '../../data/origins';
import { ORIGINS } from '../../data/ids';
import type { TacticRule } from '../../sim/types';
import { CONDITION_KINDS, conditionFields, describeCondition, moveRule, newRule, setConditionField, summarizeRule } from './tactics-model';
import { collectTabs, resolveTab } from './tabs';

describe('tactics model', () => {
  it('has a picker entry and a description for every condition kind of the contract', () => {
    for (const info of CONDITION_KINDS) {
      const c = info.make();
      expect(c.kind).toBe(info.kind);
      expect(describeCondition(c).length).toBeGreaterThan(3);
      for (const f of conditionFields(c)) expect(f.key in c).toBe(true);
    }
  });

  it('summarizes rules in plain language', () => {
    const heal: TacticRule = { id: 'r1', enabled: true, when: [{ kind: 'selfHpPct', op: 'lt', value: 35 }], do: { kind: 'item', baseId: 'blood_vial' } };
    expect(summarizeRule(heal)).toBe('When my HP is below 35%: use Blood Vial from the belt.');
    const slash: TacticRule = { id: 'r2', enabled: true, when: [{ kind: 'always' }], do: { kind: 'skill', skillId: 'slash', prefer: 'lowestHpPct' } };
    expect(summarizeRule(slash)).toBe('Otherwise: use Slash, aiming at the most wounded.');
    const door: TacticRule = { id: 'r3', enabled: true, when: [{ kind: 'selfDeathsDoor', present: true }, { kind: 'enemyAtRank', rank: 2, present: true }], do: { kind: 'defend' } };
    expect(summarizeRule(door)).toBe("When I stand at Death's Door and a foe stands in rank 2: defend.");
    expect(summarizeRule({ ...heal, enabled: false })).toMatch(/^\(Off\)/);
    // every origin's defaults read as sentences
    for (const o of ORIGINS) for (const r of getOrigin(o).tactics) expect(summarizeRule(r)).toMatch(/^(When|Otherwise).*\.$/);
  });

  it('edits fields with clamping and typed values', () => {
    const c = setConditionField({ kind: 'selfHpPct', op: 'lt', value: 50 }, 'value', '250');
    expect(c).toEqual({ kind: 'selfHpPct', op: 'lt', value: 100 });
    expect(setConditionField({ kind: 'enemyAtRank', rank: 1, present: true }, 'rank', '3')).toEqual({ kind: 'enemyAtRank', rank: 3, present: true });
    expect(setConditionField({ kind: 'selfBlind', present: true }, 'present', 'false')).toEqual({ kind: 'selfBlind', present: false });
  });

  it('moves rules and makes new ones', () => {
    expect(moveRule([1, 2, 3], 0, 2)).toEqual([2, 3, 1]);
    expect(moveRule([1, 2, 3], 2, 5)).toEqual([1, 2, 3]);
    const r = newRule('draft-1', { skills: ['slash'], spells: [], items: [] });
    expect(r.do).toEqual({ kind: 'skill', skillId: 'slash', prefer: 'front' });
  });
});

describe('character tabs', () => {
  const C = () => null;
  const tabs = collectTabs({
    '../inventory/character-tab.tsx': { characterTab: { id: 'gear', label: 'Gear', order: 10, Component: C } },
    '../character/character-tab.tsx': {
      characterTabs: [
        { id: 'tactics', label: 'Tactics', order: 30, Component: C },
        { id: 'sheet', label: 'Sheet', order: 0, Component: C },
      ],
    },
  });
  it('collects single and multiple exports, sorted by order', () => {
    expect(tabs.map((t) => t.id)).toEqual(['sheet', 'gear', 'tactics']);
  });
  it('resolves ids, legacy aliases and falls back to the first tab', () => {
    expect(resolveTab(tabs, 'tactics')?.id).toBe('tactics');
    expect(resolveTab(tabs, 'equipment')?.id).toBe('gear');
    expect(resolveTab(tabs, 'nope')?.id).toBe('sheet');
    expect(resolveTab(tabs, undefined)?.id).toBe('sheet');
  });
});
