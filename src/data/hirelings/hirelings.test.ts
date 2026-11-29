import { describe, expect, it } from 'vitest';
import { BODY_PARTS, HIRELING_CLASSES, isItemBaseId } from '../ids';
import { findSkill } from '../skills';
import { HIRELING_CLASS_DEFS, HIRELING_NAMES, HIRELING_SKILL_DEFS, findHirelingClass, getHirelingClass } from './index';

describe('hireling classes', () => {
  it('every class id has exactly one definition', () => {
    expect(HIRELING_CLASS_DEFS.map((d) => d.id).sort()).toEqual([...HIRELING_CLASSES].sort());
    for (const id of HIRELING_CLASSES) expect(getHirelingClass(id).id).toBe(id);
    expect(findHirelingClass('nobody')).toBeUndefined();
  });

  it('bodies are the six humanoid parts, shares sum to 100, head and torso are vital', () => {
    for (const def of HIRELING_CLASS_DEFS) {
      const parts = def.fighter.parts;
      expect(parts.map((p) => p.id)).toEqual([...BODY_PARTS]);
      expect(parts.reduce((s, p) => s + p.hpShare, 0)).toBe(100);
      expect(parts.filter((p) => p.vital).map((p) => p.id)).toEqual(['head', 'torso']);
      expect(def.fighter.size).toBe(1);
      expect(def.fighter.tags).toContain('human');
    }
  });

  it('skills are registered `hireling_*` creature skills, and every part that disables one names a real one', () => {
    for (const s of HIRELING_SKILL_DEFS) {
      expect(s.id.startsWith('hireling_')).toBe(true);
      expect(s.source).toBe('enemy'); // never offered to the hero's tactics
      expect(findSkill(s.id)).toBe(s);
      expect(s.log && s.log.length > 0).toBe(true);
    }
    for (const def of HIRELING_CLASS_DEFS) {
      expect(def.fighter.skills.length).toBeGreaterThanOrEqual(3);
      for (const use of def.fighter.skills) expect(findSkill(use.skillId), `${def.id}: ${use.skillId}`).toBeDefined();
      for (const p of def.fighter.parts) for (const id of p.disablesSkills ?? []) expect(def.fighter.skills.some((u) => u.skillId === id)).toBe(true);
    }
  });

  it('every class can do something where it wants to stand, and attacks from there', () => {
    for (const def of HIRELING_CLASS_DEFS) {
      for (const rank of def.fighter.preferredRanks) {
        const usable = def.fighter.skills.map((u) => findSkill(u.skillId)!).filter((s) => !s.userRanks || s.userRanks.includes(rank));
        expect(usable.some((s) => s.target.side === 'enemy'), `${def.id} at rank ${rank}`).toBe(true);
      }
      expect(def.line === 'front' ? def.fighter.preferredRanks.includes(1) : !def.fighter.preferredRanks.includes(1)).toBe(true);
    }
  });

  it('kits are real item bases; fees and wages are positive', () => {
    for (const def of HIRELING_CLASS_DEFS) {
      expect(def.kit.length).toBeGreaterThan(0);
      for (const id of def.kit) expect(isItemBaseId(id), `${def.id}: ${id}`).toBe(true);
      expect(def.fee).toBeGreaterThan(0);
      expect(def.wage).toBeGreaterThan(0);
      expect(def.wage).toBeLessThan(def.fee);
    }
  });

  it('names are unique and enough for a full roster beside a full company', () => {
    expect(new Set(HIRELING_NAMES).size).toBe(HIRELING_NAMES.length);
    expect(HIRELING_NAMES.length).toBeGreaterThanOrEqual(12);
  });
});
