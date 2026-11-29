import { describe, expect, it } from 'vitest';
import { ABBEY_ENEMIES, BODY_PLAN_PARTS, BOSSES, CATHEDRAL_ENEMIES, DUNGEONS, DUNGEON_BOSSES, ELITES, MVP_DUNGEONS, OSSUARY_ENEMIES, STAT_KEYS } from '../ids';
import type { CreatureId } from '../ids';
import { findLootTable } from '../items';
import { findSkill } from '../skills';
import type { EnemyDef } from '../../sim/types';
import { ENCOUNTERS, ENEMY_DEFS, bossEncounterId, bossOfDepth, encountersFor, findEnemy, getEncounter, getEnemy, instantiateEncounter } from './index';

const STAT_SET = new Set<string>(STAT_KEYS);

function allSkillIds(def: EnemyDef): string[] {
  const ids = def.skills.map((s) => s.skillId as string);
  for (const p of def.phases ?? []) for (const s of p.skills ?? []) ids.push(s.skillId);
  return ids;
}

describe('enemy registry (GDD §9.2)', () => {
  it('defines the 16 enemies of the three dungeons, their 7 bosses, the mimic and the bone thrall', () => {
    const bosses = DUNGEONS.flatMap((d) => [...DUNGEON_BOSSES[d]]);
    const wanted: CreatureId[] = [...OSSUARY_ENEMIES, ...CATHEDRAL_ENEMIES, ...ABBEY_ENEMIES, ...bosses, 'mimic', 'summoned_bone_thrall'];
    expect(ENEMY_DEFS.map((d) => d.id).sort()).toEqual([...wanted].sort());
    for (const id of wanted) expect(getEnemy(id).id).toBe(id);
    for (const id of ELITES) expect(getEnemy(id).tier).toBe('elite');
    for (const id of bosses) expect(getEnemy(id).tier).toBe('boss');
    expect([...bosses].sort()).toEqual([...BOSSES].sort());
    expect(findEnemy('nope')).toBeUndefined();
    expect(() => getEnemy('nope' as CreatureId)).toThrow();
  });

  it('the Drowned Abbey (ADR 0029): aquatic, its elite on a body of its own, its skills drown, net, coil and douse', () => {
    for (const id of ABBEY_ENEMIES) {
      const def = getEnemy(id);
      expect(def.tags, id).toContain('aquatic');
      // what the drowned are: cold does little to them, lightning a great deal, and a wet hide burns badly
      expect(def.stats.resistFrost ?? 0, id).toBeGreaterThan(0);
      expect(def.stats.resistShock ?? 0, id).toBeLessThan(0);
      expect(def.stats.resistFire ?? 0, id).toBeGreaterThan(0);
    }
    const eel = getEnemy('eel_horror');
    expect(eel.tier).toBe('elite');
    expect(eel.bodyPlan).toBe('boss');
    expect(eel.parts.map((p) => p.id)).toEqual(['head', 'torso', 'maw', 'tail', 'tentacle']);
    expect(eel.parts.some((p) => p.role === 'arm')).toBe(false);
    const effectsOf = (id: string) => findSkill(id)?.effects ?? [];
    for (const id of ['enemy_drag_under', 'enemy_pull_under', 'enemy_undertow', 'enemy_deluge']) {
      expect(effectsOf(id).some((e) => e.kind === 'status' && e.status === 'drowning'), id).toBe(true);
    }
    for (const id of ['enemy_cast_net', 'enemy_constrict']) {
      expect(effectsOf(id).some((e) => e.kind === 'buff' && e.positive === false && e.bonus.modifiers?.every((m) => m.value < 0)), id).toBe(true);
    }
    for (const id of ['enemy_call_the_tide', 'enemy_flood_the_nave', 'enemy_deluge']) {
      expect(effectsOf(id).some((e) => e.kind === 'light' && e.amount < 0 && e.to === 'self'), id).toBe(true);
      // salt water gets into everything: armour and what is held (ADR 0031)
      expect(effectsOf(id).some((e) => e.kind === 'wearGear' && e.what === 'all' && e.amount > 0), id).toBe(true);
    }
    // an anchor and a coil crush the plate they land on
    for (const id of ['enemy_anchor_flail', 'enemy_constrict']) {
      expect(effectsOf(id).some((e) => e.kind === 'wearGear' && (e.what ?? 'armor') === 'armor' && e.amount > 0), id).toBe(true);
    }
  });

  it('the Tidebound Abbess is the boss of every level of the abbey and brings a phase more each time', () => {
    const abbess = getEnemy('tidebound_abbess');
    expect([...DUNGEON_BOSSES.drowned_abbey]).toEqual(['tidebound_abbess']);
    for (let depth = 1; depth <= 7; depth++) expect(bossOfDepth('drowned_abbey', depth)).toBe('tidebound_abbess');
    expect(abbess.phases?.map((p) => p.minLevel ?? 1)).toEqual([1, 2, 3]);
    expect(abbess.phases?.map((p) => p.form)).toEqual(['high_tide', 'pearl', 'deluge']);
    // gated phases come last in every boss's list, in rising order: the phases in force are a prefix
    for (const def of ENEMY_DEFS) {
      let last = 1;
      for (const p of def.phases ?? []) {
        expect(p.minLevel ?? 1, def.id).toBeGreaterThanOrEqual(last);
        last = p.minLevel ?? 1;
      }
    }
  });

  it('body plans: parts sum to 100, vital parts exist, non-boss plans use the canonical part ids', () => {
    for (const def of ENEMY_DEFS) {
      const share = def.parts.reduce((n, p) => n + p.hpShare, 0);
      expect(share, def.id).toBe(100);
      expect(def.parts.some((p) => p.vital), def.id).toBe(true);
      expect(new Set(def.parts.map((p) => p.id)).size, def.id).toBe(def.parts.length);
      if (def.bodyPlan !== 'boss') expect(def.parts.map((p) => p.id), def.id).toEqual([...BODY_PLAN_PARTS[def.bodyPlan]]);
      for (const p of def.parts) {
        expect(p.hitWeight).toBeGreaterThan(0);
        expect(p.name.length).toBeGreaterThan(0);
        for (const m of p.lostBonus?.modifiers ?? []) expect(STAT_SET.has(m.target), `${def.id}.${p.id}`).toBe(true);
      }
      for (const key of Object.keys(def.stats)) expect(STAT_SET.has(key), `${def.id}: ${key}`).toBe(true);
      expect(def.stats.maxHp, def.id).toBeGreaterThan(0);
      expect(def.description.length).toBeGreaterThan(20);
    }
  });

  it('skills exist; lost parts only disable skills the creature has; every creature keeps a plain attack', () => {
    for (const def of ENEMY_DEFS) {
      const ids = allSkillIds(def);
      expect(def.skills.length, def.id).toBeGreaterThan(0);
      for (const id of ids) expect(findSkill(id), `${def.id}: ${id}`).toBeDefined();
      const disabled = new Set<string>();
      for (const p of def.parts) {
        // Vital parts kill when they go, so what they disable never matters.
        if (p.vital) continue;
        for (const id of p.disablesSkills ?? []) {
          expect(ids, `${def.id}.${p.id} disables ${id}`).toContain(id);
          disabled.add(id);
        }
      }
      if (def.id === 'skeleton_archer') continue; // no arms, no bow: it flails
      const lists = [def.skills, ...(def.phases ?? []).map((p) => p.skills).filter((s) => s !== undefined)];
      for (const list of lists) {
        const always = list.filter((u) => {
          const s = findSkill(u.skillId);
          return !!s && !disabled.has(u.skillId) && !u.when && !s.cost?.cooldown && !s.userRanks && s.target.side === 'enemy' && s.effects.some((e) => e.kind === 'damage');
        });
        expect(always.length, `${def.id}: needs an attack no lost part, cooldown or condition can take away`).toBeGreaterThan(0);
      }
    }
  });

  it('bosses have phases in falling order with a text; the Vicar becomes a beast', () => {
    for (const def of ENEMY_DEFS.filter((d) => d.tier === 'boss')) {
      expect(def.phases?.length, def.id).toBeGreaterThan(0);
      let last = 100;
      for (const p of def.phases ?? []) {
        expect(p.atHpPct).toBeLessThan(last);
        last = p.atHpPct;
        expect(p.text.length).toBeGreaterThan(20);
        for (const m of p.bonus?.modifiers ?? []) expect(STAT_SET.has(m.target), def.id).toBe(true);
      }
      expect(def.music).toBe('boss');
    }
    expect(getEnemy('vicar_sanguis').phases?.[0]?.form).toBe('beast');
    expect(getEnemy('vicar_sanguis').phases?.[0]?.skills?.length).toBeGreaterThan(0);
  });

  it('loot tables exist on the item side; summons drop nothing', () => {
    for (const def of ENEMY_DEFS) {
      if (def.id === 'summoned_bone_thrall') {
        expect(def.loot).toBeUndefined();
        expect(def.xp).toBe(0);
        continue;
      }
      expect(def.loot, def.id).toBeDefined();
      expect(findLootTable(def.loot as string), `${def.id}: ${def.loot}`).toBeDefined();
      expect(def.xp).toBeGreaterThan(0);
    }
  });
});

describe('encounter tables', () => {
  it('are well formed: unique ids, known creatures, they fit into four ranks', () => {
    expect(new Set(ENCOUNTERS.map((e) => e.id)).size).toBe(ENCOUNTERS.length);
    for (const e of ENCOUNTERS) {
      expect(e.enemies.length).toBeGreaterThan(0);
      expect(e.enemies.length).toBeLessThanOrEqual(4);
      let ranks = 0;
      for (const c of e.enemies) ranks += getEnemy(c.id).size;
      expect(ranks, e.id).toBeLessThanOrEqual(4);
      expect(e.weight).toBeGreaterThan(0);
      expect(getEncounter(e.id)).toBe(e);
    }
    expect(() => getEncounter('nope')).toThrow();
  });

  it('serve every dungeon, kind and depth, including the endless depths', () => {
    for (const dungeon of DUNGEONS) {
      for (let depth = 1; depth <= 9; depth++) {
        expect(encountersFor(dungeon, depth, 'combat').length, `${dungeon} combat ${depth}`).toBeGreaterThanOrEqual(3);
        expect(encountersFor(dungeon, depth, 'elite').length, `${dungeon} elite ${depth}`).toBeGreaterThanOrEqual(1);
        const boss = encountersFor(dungeon, depth, 'boss');
        expect(boss.length).toBe(1);
        expect(boss[0]?.id).toBe(bossEncounterId(bossOfDepth(dungeon, depth)));
        expect(boss[0]?.enemies.some((c) => c.id === bossOfDepth(dungeon, depth))).toBe(true);
        for (const e of encountersFor(dungeon, depth, 'combat')) expect(e.enemies.every((c) => getEnemy(c.id).tier !== 'boss')).toBe(true);
        for (const e of encountersFor(dungeon, depth, 'elite')) expect(e.enemies.some((c) => getEnemy(c.id).tier === 'elite')).toBe(true);
      }
      expect(bossOfDepth(dungeon, 4)).toBe(DUNGEON_BOSSES[dungeon][0]);
    }
    for (const dungeon of MVP_DUNGEONS) expect(bossOfDepth(dungeon, 6)).toBe(DUNGEON_BOSSES[dungeon][2]);
    // More enemies deeper down.
    const size = (depth: number): number => Math.max(...encountersFor('ossuary', depth, 'combat').map((e) => e.enemies.length));
    expect(size(3)).toBe(4);
    expect(size(1)).toBeLessThan(4);
  });

  it('instantiate at the level of the depth; the mimic fight has both agreed ids', () => {
    const inst = instantiateEncounter(getEncounter('oss_patrol'), 3, 1);
    expect(inst.encounterId).toBe('oss_patrol');
    expect(inst.enemies.map((e) => e.level)).toEqual([4, 4, 4]);
    expect(inst.enemies.map((e) => e.rank)).toEqual([1, 2, 3]);
    expect(getEncounter('mimic').enemies[0]?.id).toBe('mimic');
    expect(getEncounter('special_mimic').kind).toBe('special');
  });
});
