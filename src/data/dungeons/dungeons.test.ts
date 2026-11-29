import { describe, expect, it } from 'vitest';
import { CURIOS, DUNGEON_BOSSES, DUNGEONS, MVP_DUNGEONS, SHRINE_ACTIONS, isCreatureId, isItemBaseId, ROOM_TYPES } from '../ids';
import { ABBEY_ROOM_EVENTS, DUNGEON_DEFS, ROOM_EVENTS, bossForDepth, findDungeon, getDungeon } from './index';
import type { Effect, EventDef } from '../../sim/types';

/** Loot table ids agreed with sim-items (#49). */
const GENERIC_TABLES = ['minor_trinkets', 'field_supplies', 'scrolls_any', 'valuables_any', 'gear_any', 'shrine_desecrated'];
const CURIO_TABLES = CURIOS.map((c) => `curio_${c}`);
const knownTable = (id: string): boolean =>
  GENERIC_TABLES.includes(id) || CURIO_TABLES.includes(id) || DUNGEONS.some((d) => id.startsWith(`${d}_`));

const effectsOf = (e: EventDef): Effect[] => e.choices.flatMap((c) => [...c.success, ...(c.failure ?? [])].flatMap((o) => o.effects));

describe('dungeon registry', () => {
  it('has a def for every dungeon id, all of them enterable', () => {
    for (const id of DUNGEONS) expect(getDungeon(id).id).toBe(id);
    for (const id of DUNGEONS) expect(getDungeon(id).available).toBe(true);
    // ADR 0029: the abbey has an elite, an unlock rule on the Cathedral's first boss and a flood
    const abbey = getDungeon('drowned_abbey');
    expect(abbey.elites).toEqual(['eel_horror']);
    expect(abbey.enemies).toEqual(['drowned_monk', 'fishman', 'abyssal_priest']);
    expect(abbey.unlock).toMatchObject({ dungeon: 'crimson_cathedral', depth: 1 });
    expect(abbey.unlock?.hint.length).toBeGreaterThan(20);
    expect(abbey.flood?.lightLoss).toBeGreaterThan(0);
    expect(abbey.flood?.never).toEqual(expect.arrayContaining(['rest', 'merchant', 'boss']));
    for (const m of abbey.flood?.bonus.modifiers ?? []) expect(m.value).toBeLessThan(0);
    for (const id of MVP_DUNGEONS) {
      expect(getDungeon(id).unlock).toBeUndefined();
      expect(getDungeon(id).flood).toBeUndefined();
    }
    expect(findDungeon('nope')).toBeUndefined();
    expect(() => getDungeon('nope' as never)).toThrow();
  });

  it('uses canonical enemies, bosses and loot table ids', () => {
    for (const d of DUNGEON_DEFS) {
      expect(d.bosses).toEqual([...DUNGEON_BOSSES[d.id]]);
      for (const e of [...d.enemies, ...d.elites]) expect(isCreatureId(e)).toBe(true);
      for (const t of Object.keys(d.roomWeights)) expect(ROOM_TYPES).toContain(t);
      expect(d.roomWeights.boss).toBeUndefined();
      for (const id of Object.values(d.loot)) expect(id?.startsWith(`${d.id}_`)).toBe(true);
      expect(d.rows[0]).toBeGreaterThanOrEqual(9);
      expect(d.rows[1]).toBeLessThanOrEqual(12);
    }
    expect(getDungeon('ossuary').elites).toEqual(['grave_knight']);
    expect(getDungeon('crimson_cathedral').elites).toEqual(['executioner']);
  });

  it('cycles bosses for endless depths', () => {
    expect(bossForDepth('ossuary', 1)).toBe('bone_warden');
    expect(bossForDepth('ossuary', 3)).toBe('choir_of_teeth');
    expect(bossForDepth('ossuary', 4)).toBe('bone_warden');
    expect(bossForDepth('crimson_cathedral', 8)).toBe('bleeding_saint');
  });
});

describe('room events', () => {
  it('have unique ids and 2–5 choices with outcomes', () => {
    const ids = new Set<string>();
    for (const e of ROOM_EVENTS) {
      expect(ids.has(e.id), e.id).toBe(false);
      ids.add(e.id);
      expect(e.choices.length).toBeGreaterThanOrEqual(2);
      expect(e.choices.length).toBeLessThanOrEqual(5);
      for (const c of e.choices) {
        expect(c.success.length, `${e.id}.${c.id}`).toBeGreaterThan(0);
        if (c.check) expect(c.failure?.length ?? 0, `${e.id}.${c.id} failure`).toBeGreaterThan(0);
      }
      expect(e.text.length).toBeGreaterThan(20);
    }
  });

  it('reference only existing ids, persistent statuses and agreed loot tables', () => {
    for (const e of ROOM_EVENTS) {
      for (const f of effectsOf(e)) {
        if (f.kind === 'status') expect(['bleed', 'blight']).toContain(f.status);
        if (f.kind === 'loot') expect(knownTable(f.table), `${e.id}: ${f.table}`).toBe(true);
        if (f.kind === 'item') expect(isItemBaseId(f.baseId)).toBe(true);
        if (f.kind === 'gold') expect(f.amount[0]).toBeGreaterThanOrEqual(0);
      }
      for (const c of e.choices) if (c.requires?.item) expect(isItemBaseId(c.requires.item)).toBe(true);
    }
  });

  it('cover every room kind per dungeon and every curio', () => {
    for (const d of DUNGEONS) {
      for (const kind of ['curio', 'trap', 'shrine', 'rest', 'treasure', 'exit'] as const) {
        expect(ROOM_EVENTS.some((e) => e.kind === kind && (!e.dungeons || e.dungeons.includes(d))), `${d} ${kind}`).toBe(true);
      }
    }
    for (const c of CURIOS) expect(ROOM_EVENTS.some((e) => e.curio === c), c).toBe(true);
  });

  it('the Drowned Abbey has rooms of its own of every kind, and they are only ever its own (ADR 0029)', () => {
    for (const e of ABBEY_ROOM_EVENTS) expect(e.dungeons, e.id).toEqual(['drowned_abbey']);
    expect([...new Set(ABBEY_ROOM_EVENTS.map((e) => e.kind))].sort()).toEqual(['curio', 'rest', 'shrine', 'trap', 'treasure']);
    expect(ABBEY_ROOM_EVENTS.filter((e) => e.kind === 'curio').length).toBeGreaterThanOrEqual(3);
    expect(ABBEY_ROOM_EVENTS.filter((e) => e.kind === 'trap').length).toBeGreaterThanOrEqual(2);
    // what is the abbey's: water takes the torch (every trap of its own can cost light)
    for (const e of ABBEY_ROOM_EVENTS.filter((x) => x.kind === 'trap')) {
      const fails = e.choices.flatMap((c) => c.failure ?? []).flatMap((o) => o.effects);
      if (e.id === 'trap_sluice') expect(fails.some((f) => f.kind === 'light' && f.amount < 0), e.id).toBe(true);
    }
    // appended after everything else: the pools of the other dungeons are the same lists in the same order
    const others = ROOM_EVENTS.filter((e) => !ABBEY_ROOM_EVENTS.includes(e));
    expect(ROOM_EVENTS.slice(0, others.length)).toEqual(others);
    expect(others.every((e) => !e.dungeons?.includes('drowned_abbey'))).toBe(true);
  });

  it('follow the built-in choice conventions', () => {
    for (const e of ROOM_EVENTS) {
      const ids = e.choices.map((c) => c.id);
      if (e.kind === 'treasure') expect(ids).toEqual(expect.arrayContaining(['inspect', 'open', 'unlock', 'force', 'leave']));
      if (e.kind === 'trap') expect(ids).toEqual(expect.arrayContaining(['_sprung', 'disarm', 'edge']));
      if (e.kind === 'shrine') expect(e.choices.map((c) => c.shrineAction).sort()).toEqual([...SHRINE_ACTIONS].sort());
      if (e.kind === 'rest') expect(e.choices.find((c) => c.id === 'rest')?.requires).toEqual({ item: 'ration', consumesItem: true });
      if (e.kind === 'exit') expect(effectsOf(e).some((f) => f.kind === 'extract')).toBe(true);
      // hp prices are never repeated as damage (contract-3)
      for (const c of e.choices) if (c.requires?.hp) expect([...c.success, ...(c.failure ?? [])].flatMap((o) => o.effects).some((f) => f.kind === 'damage')).toBe(false);
    }
  });
});

describe('shrine desecration spoils', () => {
  it('every successful desecration rolls the shrine_desecrated table (uniques: the Stolen Halo)', () => {
    const shrines = ROOM_EVENTS.filter((e) => e.kind === 'shrine');
    expect(shrines.length).toBeGreaterThan(0);
    for (const e of shrines) {
      for (const c of e.choices.filter((x) => x.shrineAction === 'desecrate')) {
        const effects = c.success.flatMap((o) => o.effects);
        expect(effects.some((x) => x.kind === 'loot' && x.table === 'shrine_desecrated'), `${e.id}.${c.id}`).toBe(true);
      }
    }
  });
});
