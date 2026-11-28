import { describe, expect, it } from 'vitest';
import { availableMoves, generateLevel } from '../../../sim/dungeon';
import { CHART, clampScroll, focusScroll, layoutChart, nodeState } from './model';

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

  it('lays rows top to bottom with the boss last, inside the chart width', () => {
    const chart = layoutChart(map, null, []);
    const boss = chart.byId.get(map.bossId)!;
    for (const n of chart.nodes) {
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.x).toBeLessThanOrEqual(CHART.w);
      if (n.id !== boss.id) expect(n.y).toBeLessThan(boss.y);
    }
    expect(chart.h).toBeGreaterThan(boss.y);
  });

  it('fogs the rows nobody has seen, never the boss', () => {
    const chart = layoutChart(map, null, []);
    map.nodes.forEach((n) => {
      const c = chart.byId.get(n.id)!;
      if (n.type === 'boss') expect(c.fogged).toBe(false);
      else expect(c.fogged).toBe(map.nodes.filter((x) => x.row === n.row).every((x) => !x.revealed && !x.visited));
    });
  });

  it('keeps the scroll inside the chart and the hero in view', () => {
    const chart = layoutChart(map, null, []);
    expect(clampScroll(chart, -50, 200)).toBe(0);
    expect(clampScroll(chart, 99999, 200)).toBe(Math.max(0, chart.h - 200));
    const deep = map.nodes.find((n) => n.row === map.rows - 2)!;
    const s = focusScroll(chart, deep.id, 200);
    const y = chart.byId.get(deep.id)!.y - s;
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y).toBeLessThanOrEqual(200);
  });

  it('nodeState: the current room wins over reachable / visited', () => {
    const n = { ...map.nodes[0]!, visited: true };
    expect(nodeState(n, n.id, [n.id])).toBe('current');
    expect(nodeState(n, null, [n.id])).toBe('reachable');
    expect(nodeState(n, null, [])).toBe('visited');
    expect(nodeState({ ...n, visited: false, revealed: false }, null, [])).toBe('unknown');
  });
});
