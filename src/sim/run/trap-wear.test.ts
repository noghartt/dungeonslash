import { describe, expect, it } from 'vitest';
import { WEAR } from '../../data/items';
import { getNode } from '../dungeon/level';
import type { GameState, RunEvent } from '../types';
import { enterDungeon, moveTo, newGame, resolveRoom } from './index';

/** Total wear on the hero's armour pieces. */
const armourWear = (s: GameState): number => (['head', 'chest', 'hands', 'legs', 'feet'] as const).reduce((n, slot) => n + (s.hero!.inventory.equipment[slot]?.wear ?? 0), 0);
const sprung = (events: readonly RunEvent[]) => events.find((e): e is Extract<RunEvent, { type: 'trapSprung' }> => e.type === 'trapSprung');

describe('traps wear armour (ADR 0031)', () => {
  it('a trap that catches the hero wears every armour piece — sprung unseen or a failed disarm — and a disarm does not', () => {
    const seen = { unseenFail: false, detectedFail: false, detectedOk: false };
    for (let seed = 1; seed <= 300 && !(seen.unseenFail && seen.detectedFail && seen.detectedOk); seed++) {
      const s = newGame({ seed, origin: 'templar' });
      if (!enterDungeon(s, 'ossuary').ok) continue;
      for (const n of s.run!.map.nodes.filter((x) => x.type === 'trap' && x.row > 0)) {
        const p = s.run!.map.nodes.find((x) => x.next.includes(n.id))!;
        for (const light of [100, 0]) {
          const t = structuredClone(s);
          t.run!.position = p.id;
          getNode(t.run!.map, p.id).visited = true;
          t.run!.light = light;
          const pieces = (['head', 'chest', 'hands', 'legs', 'feet'] as const).filter((slot) => t.hero!.inventory.equipment[slot]).length;
          const moved = moveTo(t, n.id);
          if (!moved.ok || t.run?.status === 'dead' || t.hero?.body.deathsDoor) continue;
          const d = t.run!.room!.detail;
          if (d.type !== 'trap') continue;
          if (!d.detected) {
            const ev = sprung(moved.value);
            if (ev && !ev.avoided) {
              expect(armourWear(t)).toBe(WEAR.trap * pieces);
              seen.unseenFail = true;
            }
            continue;
          }
          for (const choice of t.run!.room!.prompt!.choices.filter((c) => c.id !== 'back')) {
            const u = structuredClone(t);
            const r = resolveRoom(u, choice.id);
            if (!r.ok || u.run?.status === 'dead') continue;
            const ev = sprung(r.value);
            if (!ev) continue;
            if (ev.avoided) {
              expect(armourWear(u)).toBe(0);
              seen.detectedOk = true;
            } else {
              expect(armourWear(u)).toBe(WEAR.trap * pieces);
              seen.detectedFail = true;
            }
          }
        }
      }
    }
    expect(seen).toEqual({ unseenFail: true, detectedFail: true, detectedOk: true });
  });
});
