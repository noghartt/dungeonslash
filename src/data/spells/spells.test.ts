import { describe, expect, it } from 'vitest';
import { CREATURES, SPELLS, SPELL_REQUIREMENT_KINDS, STATUSES, STAT_KEYS, TAGS } from '../ids';
import type { SpellRequirementKind } from '../ids';
import { SPELL_ITEM_INFO } from '../items';
import type { SpellDef, SpellRequirements } from '../../sim/types';
import { SPELLS_IN_ORDER, SPELL_DEFS, findSpell, getSpell } from './index';

const STAT_SET = new Set<string>(STAT_KEYS);

function kinds(spell: SpellDef): Set<SpellRequirementKind> {
  const out = new Set<SpellRequirementKind>();
  const add = (r: SpellRequirements | undefined): void => {
    if (!r) return;
    if (r.attributes && Object.keys(r.attributes).length > 0) out.add('attribute');
    if (r.sight) out.add('sight');
    if (r.freeHand) out.add('freeHand');
    if (r.bothArms) out.add('bothArms');
    if (r.catalyst) out.add('catalyst');
    if (r.stressMin !== undefined || r.stressMax !== undefined) out.add('stress');
    if (r.corpse) out.add('corpse');
  };
  add(spell.requirements);
  add(spell.tomeRequirements);
  if (spell.scrollCost?.hp || spell.tomeCost.hp) out.add('blood');
  return out;
}

describe('spell registry (GDD §6)', () => {
  it('has all 18 spells once, in both forms', () => {
    expect(SPELL_DEFS.map((s) => s.id).sort()).toEqual([...SPELLS].sort());
    expect(SPELLS_IN_ORDER.map((s) => s.id)).toEqual([...SPELLS]);
    for (const id of SPELLS) expect(getSpell(id).id).toBe(id);
    expect(findSpell('nope')).toBeUndefined();
    expect(() => getSpell('nope' as never)).toThrow();
  });

  it('uses every requirement kind somewhere', () => {
    const used = new Set<SpellRequirementKind>();
    for (const s of SPELL_DEFS) for (const k of kinds(s)) used.add(k);
    for (const k of SPELL_REQUIREMENT_KINDS) expect(used.has(k), k).toBe(true);
    // Both ends of the stress window exist: eldritch spells need a broken mind, hallowing a quiet one.
    expect(getSpell('whispers_of_the_void').requirements.stressMin).toBeGreaterThanOrEqual(100);
    expect(getSpell('consecrate').requirements.stressMax).toBeLessThan(100);
    // Sight Beyond is the spell a blind hero can still read.
    expect(getSpell('sight_beyond').requirements.sight).toBeUndefined();
  });

  it('scroll charges equal the item side, tomes cost something and cool down', () => {
    for (const s of SPELL_DEFS) {
      expect(s.scrollCharges, s.id).toBe(SPELL_ITEM_INFO[s.id].charges);
      expect(s.scrollCharges).toBeGreaterThan(0);
      expect((s.tomeCost.essence ?? 0) + (s.tomeCost.hp ?? 0), s.id).toBeGreaterThan(0);
      expect(s.tomeCost.cooldown, s.id).toBeGreaterThan(0);
      // A tome asks at least what the scroll asks.
      const tome = { ...s.requirements, ...(s.tomeRequirements ?? {}) };
      for (const key of Object.keys(s.requirements) as (keyof SpellRequirements)[]) expect(tome[key], `${s.id}.${key}`).toBeDefined();
    }
  });

  it('effects reference real content and in-fight buffs target stats only', () => {
    for (const s of SPELL_DEFS) {
      expect(s.name.length).toBeGreaterThan(0);
      expect(s.effects.length).toBeGreaterThan(0);
      expect(s.log?.length, s.id).toBeGreaterThan(0);
      for (const t of s.tags) expect(TAGS).toContain(t);
      for (const e of s.effects) {
        if (e.kind === 'status') expect(STATUSES).toContain(e.status);
        if (e.kind === 'summon') expect(CREATURES).toContain(e.creature);
        if (e.kind === 'buff') for (const m of e.bonus.modifiers ?? []) expect(STAT_SET.has(m.target), `${s.id}: ${m.target}`).toBe(true);
        if (e.kind === 'damage') expect(e.amount.max).toBeGreaterThanOrEqual(e.amount.min);
      }
      if (s.requirements.corpse) expect(s.effects.some((e) => e.kind === 'consumeCorpse'), s.id).toBe(true);
    }
  });
});
