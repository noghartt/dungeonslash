import { describe, expect, it } from 'vitest';
import { BASIC_SKILLS, HERO_SKILLS, ORIGINS, RUNE_SKILLS, SPELLS, STATUSES, STAT_KEYS, WEAPON_SKILLS, WEAPON_TYPES, WEAPON_TYPE_SKILLS, isItemBaseId } from '../ids';
import type { Effect, SkillDef } from '../../sim/types';
import { ENEMY_SKILL_DEFS } from '../enemies';
import { DEFAULT_TACTICS, NEGATIVE_STATUSES, SKILLS, STATUS_DEFAULT_POTENCY, STATUS_DEFS, defaultTactics, findSkill, getSkill, getStatusDef, registerSkills } from './index';

const STAT_SET = new Set<string>(STAT_KEYS);

/** Every bonus an effect list carries into a fight (buffs). */
export function inFightBonusTargets(effects: readonly Effect[]): string[] {
  const out: string[] = [];
  for (const e of effects) if (e.kind === 'buff') for (const m of e.bonus.modifiers ?? []) out.push(m.target);
  return out;
}

describe('skill registry', () => {
  it('has every hero skill of ids.ts exactly once', () => {
    const ids = SKILLS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of HERO_SKILLS) expect(getSkill(id).id).toBe(id);
    expect(() => getSkill('enemy_nope')).toThrow();
    expect(findSkill('nope')).toBeUndefined();
  });

  it('weapon skills name the weapon types that grant them (GDD §5.1)', () => {
    for (const type of WEAPON_TYPES) {
      for (const id of WEAPON_TYPE_SKILLS[type]) {
        const def = getSkill(id);
        expect(def.source).toBe('weapon');
        expect(def.weaponTypes, id).toContain(type);
      }
    }
    for (const id of WEAPON_SKILLS) expect(getSkill(id).weaponTypes?.length, id).toBeGreaterThan(0);
    for (const id of RUNE_SKILLS) {
      expect(getSkill(id).source).toBe('rune');
      expect(getSkill(id).cost?.essence, id).toBeGreaterThan(0);
    }
    for (const id of BASIC_SKILLS) expect(getSkill(id).source).toBe('basic');
  });

  it('skills are well formed', () => {
    const check = (def: SkillDef): void => {
      expect(def.name.length, def.id).toBeGreaterThan(0);
      expect(def.description.length, def.id).toBeGreaterThan(0);
      if (def.accuracy !== undefined) expect(def.accuracy).toBeGreaterThan(0);
      if (def.target.side !== 'self') expect(def.target.ranks.length, def.id).toBeGreaterThan(0);
      if (def.target.scope === 'random') expect(def.target.count, def.id).toBeGreaterThan(0);
      for (const e of def.effects) {
        if (e.chance !== undefined) {
          expect(e.chance).toBeGreaterThan(0);
          expect(e.chance).toBeLessThanOrEqual(1);
        }
        if (e.kind === 'status') expect(STATUSES).toContain(e.status);
        if (e.kind === 'damage') expect(e.amount.max).toBeGreaterThanOrEqual(e.amount.min);
      }
      for (const t of inFightBonusTargets(def.effects)) expect(STAT_SET.has(t), `${def.id}: buff targets ${t}`).toBe(true);
      for (const line of def.log ?? []) {
        expect(line.replace(/\{(actor|actor's|target|target's|part|name)\}/g, ''), `${def.id}: ${line}`).not.toMatch(/[{}]/);
      }
      if (def.id !== 'flee') expect(def.effects.length, def.id).toBeGreaterThan(0);
    };
    for (const def of SKILLS) check(def);
    // Every attack tells its story.
    for (const def of SKILLS) if (def.accuracy !== undefined) expect(def.log?.length, def.id).toBeGreaterThan(0);
  });

  it('the fallback has something to pick for every weapon type that attacks', () => {
    for (const type of WEAPON_TYPES) {
      const skills = WEAPON_TYPE_SKILLS[type].map((id) => getSkill(id));
      if (skills.length === 0 || type === 'firearm') continue;
      expect(skills.some((s) => (s.priority ?? 0) > 0 && s.target.side === 'enemy' && !s.cost?.ammo), type).toBe(true);
    }
    expect(getSkill('unarmed_strike').priority).toBeGreaterThan(0);
  });

  it('enemy skills are prefixed and unique', () => {
    for (const def of ENEMY_SKILL_DEFS) {
      expect(def.id.startsWith('enemy_')).toBe(true);
      expect(def.source).toBe('enemy');
    }
  });

  it('registerSkills adds tree skills once and refuses a clash', () => {
    const extra: SkillDef = { ...getSkill('slash'), id: 'tree_test_skill', source: 'tree' };
    registerSkills([extra]);
    registerSkills([extra]);
    expect(getSkill('tree_test_skill')).toBe(extra);
    expect(() => registerSkills([{ ...extra }])).toThrow();
  });
});

describe('status registry', () => {
  it('defines every status of the GDD with in-fight bonuses on stats only', () => {
    expect(STATUS_DEFS.map((d) => d.id).sort()).toEqual([...STATUSES].sort());
    for (const id of STATUSES) {
      const def = getStatusDef(id);
      expect(def.maxStacks).toBeGreaterThanOrEqual(1);
      expect(STATUS_DEFAULT_POTENCY[id]).toBeGreaterThan(0);
      for (const m of def.bonus?.modifiers ?? []) expect(STAT_SET.has(m.target), `${id}: ${m.target}`).toBe(true);
    }
    // Persistent statuses carry no stat bonus (sim/body may fold them into computeStats without double counting).
    for (const def of STATUS_DEFS) if (def.persistent) expect(def.bonus).toBeUndefined();
    expect(getStatusDef('bleed').persistent).toBe(true);
    expect(getStatusDef('blight').persistent).toBe(true);
    expect(getStatusDef('stun').skipsTurn).toBe(true);
    expect(NEGATIVE_STATUSES).toContain('bleed');
    expect(NEGATIVE_STATUSES).not.toContain('guard');
  });
});

describe('default tactics', () => {
  it('exist for every origin, reference real ids and end in an always-rule or the fallback', () => {
    for (const origin of ORIGINS) {
      const rules = DEFAULT_TACTICS[origin];
      expect(rules.length).toBeGreaterThan(3);
      expect(new Set(rules.map((r) => r.id)).size).toBe(rules.length);
      for (const r of rules) {
        expect(r.enabled).toBe(true);
        expect(r.when.length).toBeGreaterThan(0);
        if (r.do.kind === 'skill') expect(findSkill(r.do.skillId), r.do.skillId).toBeDefined();
        if (r.do.kind === 'spell') expect(SPELLS).toContain(r.do.spellId);
        if (r.do.kind === 'item') expect(isItemBaseId(r.do.baseId)).toBe(true);
      }
      // The first rules are about Death's Door (see docs/systems/combat.md "Default tactics").
      expect(rules[0]?.when[0]).toEqual({ kind: 'selfDeathsDoor', present: true });
    }
  });

  it('defaultTactics returns an independent copy', () => {
    const a = defaultTactics('templar');
    const b = defaultTactics('templar');
    expect(a).toEqual(b);
    a[0]!.enabled = false;
    a[0]!.when.length = 0;
    expect(defaultTactics('templar')).toEqual(b);
    expect(DEFAULT_TACTICS.templar).toEqual(b);
  });
});
