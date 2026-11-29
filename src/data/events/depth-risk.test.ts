/** R8 (#907): no event that can be rolled at depth 1 may start an elite-tier or mimic fight. */
import { describe, expect, it } from 'vitest';
import { EVENTS, findEvent } from './index';
import { ROOM_EVENTS } from '../dungeons';
import { findEncounter, findEnemy } from '../enemies';
import type { EventDef } from '../../sim/types';

const ALL: readonly EventDef[] = [...EVENTS, ...ROOM_EVENTS];
const byId = (id: string): EventDef | undefined => findEvent(id) ?? ROOM_EVENTS.find((e) => e.id === id);

/** A combat target that is too hard for depth 1: an elite/boss encounter, an elite/boss creature, a mimic. */
const hardCreature = (id: string): boolean => {
  if (id === 'mimic') return true;
  const enemy = findEnemy(id);
  return !!enemy && (enemy.tier === 'elite' || enemy.tier === 'boss');
};

function hardFight(encounterId: string): boolean {
  const enc = findEncounter(encounterId);
  if (enc) return enc.kind === 'elite' || enc.kind === 'boss' || enc.enemies.some((e) => hardCreature(e.id));
  return hardCreature(encounterId);
}

/** Every fight an event can start, following `next` chains. */
function fightsOf(def: EventDef, seen = new Set<string>()): string[] {
  if (seen.has(def.id)) return [];
  seen.add(def.id);
  const out: string[] = [];
  for (const c of def.choices) {
    for (const o of [...(c.success ?? []), ...(c.failure ?? [])]) {
      for (const e of o.effects) if (e.kind === 'combat') out.push(e.encounterId);
      const next = o.next ? byId(o.next) : undefined;
      if (next && (next.minDepth ?? 1) <= 1) out.push(...fightsOf(next, seen));
    }
  }
  return out;
}

describe('depth-1 events never start an elite or mimic fight (R8, #907)', () => {
  it('the classifier knows the hard fights', () => {
    expect(hardFight('mimic')).toBe(true);
    expect(hardFight('grave_knight')).toBe(true);
  });

  it('no depth-1-eligible event (the treasure room mimic excepted) has an elite/mimic combat outcome', () => {
    const bad = ALL.filter((e) => e.kind !== 'treasure' && (e.minDepth ?? 1) <= 1)
      .flatMap((e) => fightsOf(e).filter(hardFight).map((f) => `${e.id} → ${f}`));
    expect(bad).toEqual([]);
  });
});
