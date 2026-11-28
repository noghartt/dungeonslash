import { describe, expect, it } from 'vitest';
import { availableMoves, generateLevel } from '../../../sim/dungeon';
import { MAP_RECT, layoutChart, nodeAt, nodeState } from './model';

describe('level map chart', () => {
  const map = generateLevel('ossuary', 1, 1234);

  it('marks row 0 reachable at the entrance and nothing else enterable', () => {
    const moves = availableMoves(map, null);
    const chart = layoutChart(map, null, moves);
    for (const n of chart.nodes) expect(n.state === 'reachable').toBe(n.node.row === 0);
    expect(chart.nodes).toHaveLength(map.nodes.length);
    expect(chart.edges.length).toBe(map.nodes.reduce((s, n) => s + n.next.length, 0));
  });

  it('follows a walked path: current, visited, the next rooms reachable, the trail walked', () => {
    const m = structuredClone(map);
    const a = m.nodes.find((n) => n.row === 0)!;
    const b = m.nodes.find((n) => n.id === a.next[0])!;
    a.visited = true;
    b.visited = true;
    const moves = availableMoves(m, b.id);
    const chart = layoutChart(m, b.id, moves);
    expect(chart.byId.get(a.id)!.state).toBe('visited');
    expect(chart.byId.get(b.id)!.state).toBe('current');
    for (const id of b.next) expect(chart.byId.get(id)!.state).toBe('reachable');
    const trail = chart.edges.find((e) => e.from.id === a.id && e.to.id === b.id)!;
    expect(trail.state).toBe('walked');
    expect(chart.edges.filter((e) => e.from.id === b.id).every((e) => e.state === 'open')).toBe(true);
  });

  it('lays rows left to right inside the rect, the boss alone at the right edge', () => {
    const chart = layoutChart(map, null, []);
    const boss = chart.byId.get(map.bossId)!;
    for (const n of chart.nodes) {
      expect(n.x - n.r).toBeGreaterThanOrEqual(MAP_RECT.x);
      expect(n.x + n.r).toBeLessThanOrEqual(MAP_RECT.x + MAP_RECT.w);
      expect(n.y - n.r).toBeGreaterThanOrEqual(MAP_RECT.y);
      expect(n.y + n.r).toBeLessThanOrEqual(MAP_RECT.y + MAP_RECT.h);
      if (n.id !== boss.id) expect(n.x).toBeLessThan(boss.x);
    }
    for (let row = 1; row < map.rows; row++) expect(chart.rowX[row]!).toBeGreaterThan(chart.rowX[row - 1]!);
  });

  it('every level fits without overlapping discs (all depths, many seeds)', () => {
    for (const dungeon of ['ossuary', 'crimson_cathedral'] as const) {
      for (let depth = 1; depth <= 6; depth++) {
        for (let seed = 1; seed <= 25; seed++) {
          const chart = layoutChart(generateLevel(dungeon, depth, seed * 7919), null, []);
          for (const a of chart.nodes) {
            expect(a.y - a.r).toBeGreaterThanOrEqual(MAP_RECT.y);
            expect(a.y + a.r).toBeLessThanOrEqual(MAP_RECT.y + MAP_RECT.h);
            for (const b of chart.nodes) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r + 2);
          }
        }
      }
    }
  });

  it('hit-tests by the same layout', () => {
    const chart = layoutChart(map, null, []);
    for (const n of chart.nodes) expect(nodeAt(chart, n.x + 1, n.y - 1)?.id).toBe(n.id);
    expect(nodeAt(chart, MAP_RECT.x + 1, MAP_RECT.y + 1)).toBeNull();
  });

  it('fogs the rows nobody has seen, never the boss', () => {
    const chart = layoutChart(map, null, []);
    map.nodes.forEach((n) => {
      const c = chart.byId.get(n.id)!;
      if (n.type === 'boss') expect(c.fogged).toBe(false);
      else expect(c.fogged).toBe(map.nodes.filter((x) => x.row === n.row).every((x) => !x.revealed && !x.visited));
    });
    // the walked trail runs in row order, the current room last
    const m = structuredClone(map);
    const a = m.nodes.find((n) => n.row === 0)!;
    const b = m.nodes.find((n) => n.id === a.next[0])!;
    a.visited = b.visited = true;
    expect(layoutChart(m, b.id, []).trail).toEqual([a.id, b.id]);
  });

  it('nodeState: the current room wins over reachable / visited', () => {
    const n = { ...map.nodes[0]!, visited: true };
    expect(nodeState(n, n.id, [n.id])).toBe('current');
    expect(nodeState(n, null, [n.id])).toBe('reachable');
    expect(nodeState(n, null, [])).toBe('visited');
    expect(nodeState({ ...n, visited: false, revealed: false }, null, [])).toBe('unknown');
    // contract-6: a fight slipped past is 'fled' (passed, not won); standing on it, it is still the current room
    const fled = { ...n, visited: true, fled: true } as typeof n;
    expect(nodeState(fled, null, [])).toBe('fled');
    expect(nodeState(fled, fled.id, [])).toBe('current');
  });
});
