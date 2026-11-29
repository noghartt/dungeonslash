import { describe, expect, it } from 'vitest';
import { DUNGEONS } from '../../data/ids';
import { getDungeon } from '../../data/dungeons';
import { availableMoves, crossingCount, floodChance, generateLevel, getNode, revealAhead, validateLevel, varietyProblems } from './level';
import { lightBand } from './light';
import type { LevelMap, MapNode } from '../types';

const parents = (map: LevelMap, id: string): MapNode[] => map.nodes.filter((n) => n.next.includes(id));

describe('generateLevel', () => {
  it('is deterministic per (dungeon, depth, seed) and differs across seeds', () => {
    const a = generateLevel('ossuary', 1, 42);
    const b = generateLevel('ossuary', 1, 42);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const c = generateLevel('ossuary', 1, 43);
    expect(JSON.stringify(c)).not.toBe(JSON.stringify(a));
    expect(JSON.stringify(generateLevel('ossuary', 2, 42))).not.toBe(JSON.stringify(a));
  });

  it('produces valid maps for many seeds, dungeons and depths (incl. endless depths)', () => {
    for (const dungeon of DUNGEONS) {
      for (let depth = 1; depth <= 8; depth++) {
        for (let seed = 1; seed <= 60; seed++) {
          const map = generateLevel(dungeon, depth, seed * 7919 + depth);
          expect(validateLevel(map), `${dungeon} d${depth} s${seed}`).toEqual([]);
          expect(map.rows).toBeGreaterThanOrEqual(9);
          expect(map.rows).toBeLessThanOrEqual(12);
          for (let r = 0; r < map.rows - 1; r++) {
            const n = map.nodes.filter((x) => x.row === r).length;
            expect(n).toBeGreaterThanOrEqual(2);
            expect(n).toBeLessThanOrEqual(4);
          }
          expect(JSON.parse(JSON.stringify(map))).toEqual(map);
        }
      }
    }
  }, 60_000);

  it('follows the room placement rules', () => {
    let exits = 0;
    let merchants = 0;
    let maps = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const map = generateLevel(seed % 2 ? 'ossuary' : 'crimson_cathedral', 1 + (seed % 4), seed);
      maps++;
      const boss = getNode(map, map.bossId);
      expect(boss.type).toBe('boss');
      expect(map.nodes.filter((n) => n.row === map.rows - 1)).toHaveLength(1);
      // first row: combat; camp row: rest (+ maybe one merchant)
      for (const n of map.nodes.filter((x) => x.row === 0)) expect(n.type).toBe('combat');
      for (const n of map.nodes.filter((x) => x.row === map.rows - 2)) expect(['rest', 'merchant']).toContain(n.type);
      expect(map.nodes.some((n) => n.row === map.rows - 2 && n.type === 'rest')).toBe(true);
      for (const n of map.nodes.filter((x) => x.row === 1)) expect(['elite', 'rest', 'merchant', 'exit', 'shrine']).not.toContain(n.type);
      expect(map.nodes.filter((n) => n.type === 'exit').length).toBeLessThanOrEqual(1);
      expect(map.nodes.filter((n) => n.type === 'elite').length).toBeGreaterThanOrEqual(1);
      for (const n of map.nodes) {
        for (const p of parents(map, n.id)) {
          if (n.type === 'merchant') expect(p.type).not.toBe('merchant');
          if (n.type === 'elite') expect(p.type).not.toBe('elite');
          if (n.type === 'rest' && n.row !== map.rows - 2) expect(p.type).not.toBe('rest');
        }
        if (n.type === 'elite') expect(n.row).toBeGreaterThanOrEqual(Math.floor(map.rows * 0.35));
      }
      exits += map.nodes.filter((n) => n.type === 'exit').length;
      merchants += map.nodes.filter((n) => n.type === 'merchant').length;
    }
    expect(exits / maps).toBeGreaterThan(0.05); // rare but present
    expect(exits / maps).toBeLessThan(0.6);
    expect(merchants).toBeGreaterThan(0);
  }, 60_000);

  it('has branching and merging paths', () => {
    let branches = 0;
    let merges = 0;
    for (let seed = 1; seed <= 50; seed++) {
      const map = generateLevel('ossuary', 1, seed);
      branches += map.nodes.filter((n) => n.next.length >= 2).length;
      merges += map.nodes.filter((n) => parents(map, n.id).length >= 2).length;
    }
    expect(branches).toBeGreaterThan(100);
    expect(merges).toBeGreaterThan(100);
  });

  it('reveals the first rows, elites from 3 rows ahead and the boss, then more as the hero advances', () => {
    const map = generateLevel('ossuary', 1, 5);
    expect(map.nodes.filter((n) => n.revealed).every((n) => n.row <= 2 || n.type === 'boss' || (n.type === 'elite' && n.row <= 3))).toBe(true);
    for (const n of map.nodes) if (n.type === 'elite' && n.row <= 3) expect(n.revealed).toBe(true);
    revealAhead(map, 4);
    expect(map.nodes.filter((n) => n.row <= 6).every((n) => n.revealed)).toBe(true);
  });
});

describe('flooded rooms (ADR 0029)', () => {
  it('only the Drowned Abbey floods: about the share its def says, deeper more, never the first row, a camp or the boss', () => {
    const flood = getDungeon('drowned_abbey').flood!;
    const share = (depth: number): number => {
      let wet = 0;
      let all = 0;
      for (let seed = 1; seed <= 200; seed++) {
        const map = generateLevel('drowned_abbey', depth, seed * 31 + depth);
        expect(validateLevel(map)).toEqual([]);
        for (const n of map.nodes) {
          if (n.flooded) {
            expect(n.row).toBeGreaterThan(0);
            expect(flood.never).not.toContain(n.type);
            wet++;
          }
          if (n.row > 0 && !flood.never.includes(n.type)) all++;
        }
        // the same seed floods the same rooms
        if (seed <= 5) expect(JSON.stringify(generateLevel('drowned_abbey', depth, seed * 31 + depth))).toBe(JSON.stringify(map));
      }
      return (100 * wet) / all;
    };
    expect(floodChance(flood, 1)).toBe(flood.chancePct);
    expect(floodChance(flood, 2)).toBe(flood.chancePct + flood.perDepthPct);
    expect(floodChance(flood, 99)).toBe(flood.maxPct);
    const d1 = share(1);
    const d3 = share(3);
    expect(Math.abs(d1 - floodChance(flood, 1))).toBeLessThan(4);
    expect(Math.abs(d3 - floodChance(flood, 3))).toBeLessThan(4);
    expect(d3).toBeGreaterThan(d1);
    for (const dungeon of ['ossuary', 'crimson_cathedral'] as const) {
      for (let seed = 1; seed <= 40; seed++) expect(generateLevel(dungeon, 1 + (seed % 3), seed).nodes.some((n) => 'flooded' in n)).toBe(false);
    }
  });
});

describe('map variety (play-opus #651, coordinator #661)', () => {
  it('over 500 seeds: every road offers a choice on ≥ 70% of its steps, never two forced steps in a row, every road meets an elite, shrine or event', () => {
    let crossings = 0;
    for (let seed = 1; seed <= 500; seed++) {
      const map = generateLevel(seed % 2 ? 'ossuary' : 'crimson_cathedral', 1 + (seed % 5), seed * 7919);
      expect(varietyProblems(map), `seed ${seed}`).toEqual([]);
      crossings += crossingCount(map);
      // every road from the entrance: walk all of them (small DAGs) and count interesting rooms
      const byId = new Map(map.nodes.map((n) => [n.id, n]));
      const walk = (id: string, seen: number): number => {
        const n = byId.get(id) as MapNode;
        const k = seen + (['elite', 'shrine', 'event'].includes(n.type) ? 1 : 0);
        return n.next.length === 0 ? k : Math.min(...n.next.map((x) => walk(x, k)));
      };
      for (const start of map.nodes.filter((n) => n.row === 0)) expect(walk(start.id, 0)).toBeGreaterThan(0);
      // and every road offers a choice on ≥ 70% of its steps before the camp row (rev-sim #690)
      const choices = (id: string): number => {
        const n = byId.get(id) as MapNode;
        if (n.row > map.rows - 3) return 0;
        return (n.next.length >= 2 ? 1 : 0) + Math.min(...n.next.map(choices));
      };
      for (const start of map.nodes.filter((n) => n.row === 0)) expect(choices(start.id)).toBeGreaterThanOrEqual(Math.ceil(0.7 * (map.rows - 2)));
    }
    expect(crossings / 500).toBeLessThan(6); // a few short crossings at most
    // depth 1: from every non-elite room a road avoids elites (#709)
    for (let seed = 1; seed <= 200; seed++) {
      const map = generateLevel(seed % 2 ? 'ossuary' : 'crimson_cathedral', 1, seed * 31);
      const byId = new Map(map.nodes.map((n) => [n.id, n]));
      const avoids = (id: string): boolean => {
        const n = byId.get(id) as MapNode;
        return n.type !== 'elite' && (n.next.length === 0 || n.next.some(avoids));
      };
      for (const n of map.nodes) if (n.type !== 'elite') expect(avoids(n.id), `seed ${seed} ${n.id}`).toBe(true);
    }
  }, 60_000);
});

describe('availableMoves / validateLevel', () => {
  it('starts in row 0 and follows edges', () => {
    const map = generateLevel('ossuary', 1, 9);
    expect(availableMoves(map, null).sort()).toEqual(map.nodes.filter((n) => n.row === 0).map((n) => n.id).sort());
    const first = map.nodes[0] as MapNode;
    expect(availableMoves(map, first.id)).toEqual(first.next);
    expect(availableMoves(map, map.bossId)).toEqual([]);
    expect(availableMoves(map, 'nope')).toEqual([]);
  });

  it('catches broken maps', () => {
    const map = generateLevel('ossuary', 1, 9);
    const broken = structuredClone(map);
    const n0 = broken.nodes.find((n) => n.row === 0) as MapNode;
    n0.next = [];
    expect(validateLevel(broken).some((p) => p.includes('dead end'))).toBe(true);
    const skip = structuredClone(map);
    (skip.nodes.find((n) => n.row === 0) as MapNode).next.push(skip.bossId);
    expect(validateLevel(skip).some((p) => p.includes('skips rows'))).toBe(true);
    const orphan = structuredClone(map);
    for (const n of orphan.nodes) n.next = n.next.filter((id) => id !== 'r3c0');
    expect(validateLevel(orphan).some((p) => p.includes('r3c0: unreachable'))).toBe(true);
    const dull = structuredClone(map);
    for (const n of dull.nodes) if (['elite', 'shrine', 'event'].includes(n.type)) n.type = 'combat';
    expect(validateLevel(dull).some((p) => p.includes('no elite, shrine or event'))).toBe(true);
    const forced = structuredClone(map);
    for (const n of forced.nodes) if (n.row <= forced.rows - 3) n.next = n.next.slice(0, 1);
    expect(validateLevel(forced).some((p) => p.includes('forced steps') || p.includes('offer a choice'))).toBe(true);
  });
});

describe('lightBand', () => {
  it('maps light values to the GDD bands', () => {
    expect(lightBand(100)).toBe('radiant');
    expect(lightBand(76)).toBe('radiant');
    expect(lightBand(75)).toBe('dim');
    expect(lightBand(51)).toBe('dim');
    expect(lightBand(50)).toBe('shadowy');
    expect(lightBand(26)).toBe('shadowy');
    expect(lightBand(25)).toBe('dark');
    expect(lightBand(1)).toBe('dark');
    expect(lightBand(0)).toBe('pitch_black');
    expect(lightBand(-5)).toBe('pitch_black');
    expect(lightBand(500)).toBe('radiant');
  });
});
