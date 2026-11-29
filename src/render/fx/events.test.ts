import { expect, it } from 'vitest';
import type { CombatEvent, CombatEventType } from '../../sim/types';
import { fluidFor, fxForCombatEvent, type Descriptor } from './events';
/** Contract sweep: silent events are as important as visible ones. In particular a located
 * hit + damage + part change must not enqueue three impacts for the same blow. The live
 * presentation fields are present below; bookkeeping payloads are immaterial to this test. */
const operations = {
  combatStart: [],
  turnStart: [],
  turnSkipped: ['text'],
  tacticMatched: [],
  skillUsed: ['signature'],
  spellCast: ['signature'],
  spellFailed: ['text'],
  itemUsed: [],
  itemConsumed: [],
  hit: [],
  miss: ['hit', 'text'],
  dodge: ['ghost', 'text'],
  block: ['hit', 'text'],
  riposte: ['hit', 'text'],
  damage: ['text', 'hit'],
  partDamaged: [],
  wound: ['text'],
  dismember: ['gore'],
  gore: ['gore'],
  heal: ['text'],
  essence: [],
  statusApplied: ['status', 'text'],
  statusResisted: ['text'],
  statusTicked: [],
  statusExpired: ['status'],
  buffApplied: ['text'],
  buffExpired: [],
  stress: ['text'],
  resolveTest: [],
  affliction: ['text'],
  virtue: ['text'],
  heartAttack: ['text'],
  deathsDoor: ['door', 'text'],
  deathblowResisted: ['text'],
  death: ['gore'],
  corpseConsumed: [],
  move: [],
  gauge: [],
  summon: ['summon'],
  phaseChange: ['signature', 'text'],
  intent: [],
  fleeAttempt: [],
  commandQueued: [],
  commandRejected: [],
  light: [],
  xp: [],
  loot: [],
  itemWorn: [],
  combatEnd: [],
  log: [],
} satisfies Record<CombatEventType, Descriptor['op'][]>;
it.each(Object.entries(operations))('maps %s exactly once per cue', (type, ops) => {
  const stub = {
    type,
    actor: 'a',
    target: 'b',
    targets: ['b'],
    spellId: 'pyre',
    skillId: 'shoot',
    damageType: 'blunt',
    source: 'skill',
    amount: 7,
    status: 'burn',
    form: 'beast',
    kind: 'sever',
    intensity: 1,
    combatant: { id: 'c' },
    anim: 'shoot',
    entered: true,
  };
  const cues = fxForCombatEvent(stub as CombatEvent);
  expect(cues.map((d) => d.op)).toEqual(ops);
  expect(cues.every((d) => typeof d.target === 'string')).toBe(true);
});
const sources = {
  skill: ['text', 'hit'],
  item: ['text', 'hit'],
  trigger: ['text', 'hit'],
  spell: ['text'],
  status: ['text', 'tick'],
  overflow: ['text'],
  cost: ['text'],
} satisfies Record<Extract<CombatEvent, { type: 'damage' }>['source'], Descriptor['op'][]>;
it('separates primary strikes, passive damage, spell resolution and accounting', () => {
  for (const source of Object.keys(sources) as (keyof typeof sources)[]) {
    const event = { type: 'damage', target: 'rat', amount: 1, mitigated: 0, crit: false, hp: 7, source } as const;
    expect(fxForCombatEvent({ ...event, damageType: 'slash' }).map((d) => d.op)).toEqual(sources[source]);
    const fire = fxForCombatEvent({ ...event, damageType: 'fire' });
    if (source === 'status') expect(fire[1]).toMatchObject({ op: 'tick', kind: 'fire' });
  }
});
it('resolves opaque target ids to the creature rather than assuming red blood', () => {
  expect(fluidFor('skeleton_soldier')).toBe('undead');
  expect(fluidFor('ghoul')).toBe('undead');
  expect(fluidFor('bone_rat_swarm')).toBe('fresh');
  expect(fluidFor('rat_mother')).toBe('bile');
  expect(fluidFor('mimic')).toBe('void');
  expect(fluidFor('blood_cultist')).toBe('fresh');
  expect(fluidFor(['beast', 'blight'])).toBe('bile');
  expect(
    fxForCombatEvent(
      { type: 'gore', kind: 'spray', target: 'foe7', intensity: 2 },
      { combatants: [{ id: 'foe7', defId: 'skeleton_soldier', tags: ['undead'] }] },
    ),
  ).toMatchObject([{ op: 'gore', fluid: 'undead' }, { op: 'shatter' }]);
});
