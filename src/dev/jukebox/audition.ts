import { createEventBus } from '../../core/events';
import { attachAudio, type DirectorEvents } from '../../audio/director';
import { audio } from '../../audio';
import type { CombatEvent } from '../../sim/types';
// A fixed score of sim messages, not a second implementation of combat. The
// trace lets designers hear an individual cue in the context of its neighbours.
const hero = 'hero',
  target = 'warden';
const script: [number, number, CombatEvent][] = [
  [0, 0.15, { type: 'combatStart', combatants: [hero, target], ambush: 'none', light: 22 }],
  [
    1150,
    0.36,
    {
      type: 'skillUsed',
      actor: hero,
      targets: [target],
      source: 'tactic',
      skillId: 'slash',
      anim: 'swing_heavy',
    },
  ],
  [1450, 0.38, { type: 'block', actor: hero, target, absorbed: 26 }],
  [
    2300,
    0.58,
    { type: 'phaseChange', target, phase: 1, form: 'The Ossuary Mouth', text: 'The reliquary opens.' },
  ],
  [
    3510,
    0.78,
    {
      type: 'damage',
      actor: target,
      target: hero,
      hp: 5,
      amount: 38,
      mitigated: 4,
      crit: true,
      damageType: 'blunt',
      source: 'skill',
    },
  ],
  [3760, 1, { type: 'deathsDoor', target: hero, entered: true }],
  [5030, 1, { type: 'virtue', target: hero, virtue: 'stalwart' }],
  [
    6410,
    1,
    {
      type: 'skillUsed',
      actor: hero,
      skillId: 'slash',
      targets: [target],
      source: 'tactic',
      anim: 'swing_heavy',
    },
  ],
  [
    6730,
    1,
    { type: 'dismember', actor: hero, target, part: 'head', role: 'head', kind: 'decapitate', intensity: 3 },
  ],
  [
    7770,
    0.45,
    {
      type: 'combatEnd',
      outcome: 'victory',
      result: {
        outcome: 'victory',
        xp: 40,
        kills: ['bone_warden'],
        loot: [],
        turns: 3,
        woundsTaken: [],
        stressGained: 12,
      },
    },
  ],
];
export function audition(show: (text: string) => void, complete: () => void) {
  const bus = createEventBus<DirectorEvents>(),
    off = attachAudio(bus, () => ({ boss: true, actors: [{ id: target, rank: 2, side: 'enemy', size: 2 }] }));
  bus.emit('navigate', { screen: 'battle' });
  const timers = script.map(([ms, intensity, event]) =>
    setTimeout(() => {
      show(`${(ms / 1000).toFixed(2)} s  /  ${event.type}`);
      audio.setIntensity(intensity);
      bus.emit('combat', [event]);
    }, ms),
  );
  timers.push(
    setTimeout(() => {
      bus.emit('navigate', { screen: 'aftermath' });
      show('Extraction · victory refrain');
      off();
      complete();
    }, 8800),
  );
  return () => {
    for (const t of timers) clearTimeout(t);
    off();
  };
}
