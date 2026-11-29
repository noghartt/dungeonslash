import { describe, expect, it } from 'vitest';
import type { CreatureId, OriginId } from '../../../data/ids';
import { command, createCombat, isOver, next } from '../../../sim/combat';
import { genContext, makeHero } from '../../../sim/combat/testkit';
import type { CombatContext, CombatEvent, CombatEventType, CombatResult, CombatState, EncounterInstance } from '../../../sim/types';
import type { ActorAnim, AnimTiming } from '../../sprites/types';
import { Presenter } from './presenter';
import { MELEE_ANIMS, PACE, SKIP_WORDS, buildTimeline, eventCues, stressLine, stressSource } from './timeline';
import type { Op, Timeline, TimelineContext } from './timeline';

const TIMINGS: Partial<Record<ActorAnim, AnimTiming>> = {
  swing_light: { duration: 700, loop: false, impact: 0.42 },
  swing_heavy: { duration: 1000, loop: false, impact: 0.5 },
  shoot: { duration: 600, loop: false, release: 0.4 },
  cast: { duration: 900, loop: false, release: 0.5 },
  throw: { duration: 600, loop: false, release: 0.5 },
  hit: { duration: 400, loop: false },
  death: { duration: 900, loop: false },
  transform: { duration: 1400, loop: false },
  idle: { duration: 1400, loop: true },
};

function context(sides: Record<string, 'hero' | 'enemy'> = {}): TimelineContext {
  return {
    timing: (_actor, anim) => TIMINGS[anim] ?? { duration: 600, loop: false, impact: 0.5 },
    side: (id) => sides[id] ?? (id === 'hero' ? 'hero' : 'enemy'),
    isHero: (id) => id === 'hero',
    name: (id) => id,
  };
}

const RESULT: CombatResult = { outcome: 'victory', turns: 3, xp: 12, loot: [], kills: ['ghoul'], woundsTaken: [], stressGained: 0 };

const at = (tl: Timeline, pred: (op: Op) => boolean): number => {
  const c = tl.cues.find((x) => pred(x.op));
  if (!c) throw new Error('cue not found');
  return c.t;
};
const eventAt = (tl: Timeline, type: CombatEventType, nth = 0): number => {
  const all = eventCues(tl).filter((c) => c.event.type === type);
  const c = all[nth];
  if (!c) throw new Error(`no ${type} #${nth}`);
  return c.t;
};

/** Invariants every timeline must satisfy. */
function wellFormed(events: readonly CombatEvent[], tl: Timeline): void {
  const cues = eventCues(tl);
  // every event exactly once, in the sim's order, at non-decreasing times
  expect(cues.map((c) => c.index)).toEqual(events.map((_, i) => i));
  cues.forEach((c, i) => expect(c.event).toBe(events[i]));
  for (let i = 1; i < tl.cues.length; i++) expect(tl.cues[i]!.t).toBeGreaterThanOrEqual(tl.cues[i - 1]!.t);
  for (const c of tl.cues) {
    expect(Number.isInteger(c.t)).toBe(true);
    expect(c.t).toBeGreaterThanOrEqual(0);
    expect(c.t).toBeLessThanOrEqual(tl.duration);
  }
  // whoever walks to strike walks home (unless it died there or the fight ended in flight)
  const out = new Set<string>();
  for (const c of tl.cues) {
    if (c.op.kind === 'move' && c.op.to === 'strike') out.add(c.op.actor);
    if (c.op.kind === 'move' && c.op.to === 'home') out.delete(c.op.actor);
    if (c.op.kind === 'event' && c.op.event.type === 'death') out.delete(c.op.event.target);
  }
  expect([...out]).toEqual([]);
  // the end cue is last and only there when the fight ended
  const ends = tl.cues.filter((c) => c.op.kind === 'end');
  expect(ends.length).toBe(events.some((e) => e.type === 'combatEnd') ? 1 : 0);
  if (ends.length) expect(tl.cues[tl.cues.length - 1]!.op.kind).toBe('end');
}

describe('battle timeline', () => {
  it('an empty batch is an empty timeline', () => {
    expect(buildTimeline([], context())).toEqual({ cues: [], duration: 0 });
  });

  it('a melee blow: highlight, walk in, swing, results on the impact frame, walk home', () => {
    const events: CombatEvent[] = [
      { type: 'turnStart', actor: 'hero', turn: 4 },
      { type: 'tacticMatched', ruleId: 'r3', index: 2 },
      { type: 'skillUsed', actor: 'hero', skillId: 'slash', targets: ['e1'], anim: 'swing_light', source: 'tactic' },
      { type: 'hit', actor: 'hero', target: 'e1', part: 'torso', crit: false },
      { type: 'log', text: 'You slash the ghoul across the chest.', tone: 'hit' },
      { type: 'damage', actor: 'hero', target: 'e1', part: 'torso', amount: 6, mitigated: 0, damageType: 'slash', crit: false, hp: 4, source: 'skill' },
      { type: 'gore', target: 'e1', part: 'torso', kind: 'spray', intensity: 1 },
      { type: 'partDamaged', target: 'e1', part: 'torso', hp: 4, maxHp: 10, condition: 'ok', previous: 'ok' },
      { type: 'intent', actor: 'e1', intent: { skillId: 'enemy_ghoul_claw', targets: ['hero'], kind: 'attack' } },
    ];
    const tl = buildTimeline(events, context());
    wellFormed(events, tl);
    expect(tl.cues[0]).toEqual({ t: 0, op: { kind: 'focus', actor: 'hero' } });
    const walk = at(tl, (op) => op.kind === 'move' && op.to === 'strike');
    expect(walk).toBe(PACE.turnLead);
    expect(tl.cues.find((c) => c.op.kind === 'move' && c.op.to === 'strike')?.op).toMatchObject({ actor: 'hero', target: 'e1' });
    const swing = at(tl, (op) => op.kind === 'anim' && op.anim === 'swing_light');
    expect(swing).toBe(walk + PACE.advance);
    // the whoosh with the swing, the wound exactly on the clip's impact mark
    expect(eventAt(tl, 'skillUsed')).toBe(swing);
    const impact = swing + 700 * 0.42;
    expect(eventAt(tl, 'hit')).toBe(impact);
    expect(eventAt(tl, 'damage')).toBe(impact);
    expect(eventAt(tl, 'gore')).toBe(impact);
    expect(at(tl, (op) => op.kind === 'anim' && op.actor === 'e1' && op.anim === 'hit')).toBe(impact);
    // home after the clip, and the next action only after that
    const home = at(tl, (op) => op.kind === 'move' && op.to === 'home');
    expect(home).toBeGreaterThanOrEqual(swing + 700);
    expect(tl.duration).toBeGreaterThanOrEqual(home + PACE.retreat);
    expect(tl.cues[tl.cues.length - 1]!.op).toEqual({ kind: 'focus', actor: null });
  });

  it('a critical blow staggers, an overflow or a blood price does not flinch anybody', () => {
    const crit: CombatEvent[] = [
      { type: 'skillUsed', actor: 'e1', skillId: 'enemy_ghoul_claw', targets: ['hero'], anim: 'claw', source: 'ai' },
      { type: 'hit', actor: 'e1', target: 'hero', part: 'armL', crit: true },
      { type: 'damage', actor: 'e1', target: 'hero', part: 'armL', amount: 9, mitigated: 1, damageType: 'slash', crit: true, hp: 60, source: 'skill' },
      { type: 'damage', target: 'hero', part: 'torso', amount: 3, mitigated: 0, damageType: 'slash', crit: false, hp: 57, source: 'overflow' },
    ];
    const tl = buildTimeline(crit, context());
    wellFormed(crit, tl);
    const anims = tl.cues.filter((c) => c.op.kind === 'anim' && c.op.actor === 'hero').map((c) => (c.op as { anim: string }).anim);
    expect(anims).toEqual(['stagger']);

    const cost: CombatEvent[] = [
      { type: 'damage', target: 'hero', part: 'torso', amount: 5, mitigated: 0, damageType: 'slash', crit: false, hp: 50, source: 'cost' },
      { type: 'spellCast', actor: 'hero', spellId: 'sanguine_lance', form: 'scroll', itemId: 'i1', slot: 0, targets: ['e1'], anim: 'cast' },
      { type: 'hit', actor: 'hero', target: 'e1', part: 'torso', crit: false },
      { type: 'damage', actor: 'hero', target: 'e1', part: 'torso', amount: 14, mitigated: 0, damageType: 'pierce', crit: false, hp: 2, source: 'spell' },
    ];
    const tl2 = buildTimeline(cost, context());
    wellFormed(cost, tl2);
    expect(tl2.cues.some((c) => c.op.kind === 'anim' && c.op.actor === 'hero' && (c.op.anim === 'hit' || c.op.anim === 'stagger'))).toBe(false);
    // a spell is presented when it leaves the hand and lands after its flight; nobody walks
    expect(tl2.cues.some((c) => c.op.kind === 'move')).toBe(false);
    const cast = at(tl2, (op) => op.kind === 'anim' && op.anim === 'cast');
    expect(eventAt(tl2, 'spellCast')).toBe(cast + 900 * 0.5);
    expect(eventAt(tl2, 'hit')).toBe(cast + 900 * 0.5 + PACE.castTravel);
  });

  it('a flurry lands blow after blow, a sweep target after target', () => {
    const events: CombatEvent[] = [
      { type: 'skillUsed', actor: 'e1', skillId: 'enemy_swarm_overrun', targets: ['hero'], anim: 'bite', source: 'ai' },
      { type: 'hit', actor: 'e1', target: 'hero', part: 'legL', crit: false },
      { type: 'damage', actor: 'e1', target: 'hero', part: 'legL', amount: 1, mitigated: 0, damageType: 'pierce', crit: false, hp: 70, source: 'skill' },
      { type: 'miss', actor: 'e1', target: 'hero' },
      { type: 'hit', actor: 'e1', target: 'hero', part: 'torso', crit: false },
      { type: 'damage', actor: 'e1', target: 'hero', part: 'torso', amount: 2, mitigated: 0, damageType: 'pierce', crit: false, hp: 68, source: 'skill' },
    ];
    const tl = buildTimeline(events, context());
    wellFormed(events, tl);
    const first = eventAt(tl, 'hit', 0);
    expect(eventAt(tl, 'miss')).toBe(first + PACE.stagger);
    expect(eventAt(tl, 'hit', 1)).toBe(first + 2 * PACE.stagger);
    expect(eventAt(tl, 'damage', 1)).toBe(first + 2 * PACE.stagger);
    // the hero flinches once per blow that hurt
    expect(tl.cues.filter((c) => c.op.kind === 'anim' && c.op.actor === 'hero' && c.op.anim === 'hit').length).toBe(2);
  });

  it('a flurry clip that marks its beats lands every blow on its own frame', () => {
    const events: CombatEvent[] = [
      { type: 'skillUsed', actor: 'e1', skillId: 'enemy_swarm_overrun', targets: ['hero'], anim: 'bite', source: 'ai' },
      { type: 'hit', actor: 'e1', target: 'hero', part: 'legL', crit: false },
      { type: 'damage', actor: 'e1', target: 'hero', part: 'legL', amount: 1, mitigated: 0, damageType: 'pierce', crit: false, hp: 70, source: 'skill' },
      { type: 'miss', actor: 'e1', target: 'hero' },
      { type: 'hit', actor: 'e1', target: 'hero', part: 'torso', crit: false },
      { type: 'damage', actor: 'e1', target: 'hero', part: 'torso', amount: 2, mitigated: 0, damageType: 'pierce', crit: false, hp: 68, source: 'skill' },
      { type: 'hit', actor: 'e1', target: 'hero', part: 'head', crit: false },
    ];
    const ctx = { ...context(), beats: () => [300, 520, 760] };
    const tl = buildTimeline(events, ctx);
    wellFormed(events, tl);
    const start = at(tl, (op) => op.kind === 'anim' && op.anim === 'bite');
    // the first blow on the clip's impact mark (600 × 0.5), the next two on their own beats, a fourth after the last
    expect(eventAt(tl, 'hit', 0)).toBe(start + 300);
    expect(eventAt(tl, 'miss')).toBe(start + 520);
    expect(eventAt(tl, 'hit', 1)).toBe(start + 760);
    expect(eventAt(tl, 'hit', 2)).toBe(start + 760 + PACE.stagger);
  });

  it('a riposte answers after the blow with its own swing; the attacker walks home after it', () => {
    const events: CombatEvent[] = [
      { type: 'turnStart', actor: 'e1', turn: 2 },
      { type: 'skillUsed', actor: 'e1', skillId: 'enemy_grave_cleave', targets: ['hero'], anim: 'swing_heavy', source: 'ai' },
      { type: 'hit', actor: 'e1', target: 'hero', part: 'armR', crit: false },
      { type: 'block', actor: 'e1', target: 'hero', absorbed: 3 },
      { type: 'damage', actor: 'e1', target: 'hero', part: 'armR', amount: 7, mitigated: 2, damageType: 'slash', crit: false, hp: 80, source: 'skill' },
      { type: 'riposte', actor: 'e1', target: 'hero' },
      { type: 'hit', actor: 'hero', target: 'e1', part: 'armR', crit: false },
      { type: 'damage', actor: 'hero', target: 'e1', part: 'armR', amount: 6, mitigated: 1, damageType: 'slash', crit: false, hp: 90, source: 'skill' },
      { type: 'intent', actor: 'e1', intent: { skillId: 'enemy_grave_cleave', targets: ['hero'], kind: 'attack' } },
    ];
    const tl = buildTimeline(events, context());
    wellFormed(events, tl);
    const blow = eventAt(tl, 'hit', 0);
    // a guarded hero raises the guard instead of flinching
    expect(tl.cues.filter((c) => c.op.kind === 'anim' && c.op.actor === 'hero').map((c) => (c.op as { anim: string }).anim)).toEqual(['guard', 'swing_light']);
    const answer = eventAt(tl, 'riposte');
    expect(answer).toBe(blow + PACE.riposteLead);
    expect(eventAt(tl, 'hit', 1)).toBe(answer + 700 * 0.42);
    expect(at(tl, (op) => op.kind === 'anim' && op.actor === 'e1' && op.anim === 'hit')).toBe(eventAt(tl, 'hit', 1));
    expect(at(tl, (op) => op.kind === 'move' && op.to === 'home')).toBeGreaterThanOrEqual(answer + 700);
  });

  it('ticks come before the action, each with a beat of its own', () => {
    const events: CombatEvent[] = [
      { type: 'turnStart', actor: 'hero', turn: 9 },
      { type: 'statusTicked', target: 'hero', status: 'bleed', stacks: 1, durationLeft: 2 },
      { type: 'log', text: 'You bleed.', tone: 'status' },
      { type: 'damage', target: 'hero', part: 'head', amount: 2, mitigated: 0, damageType: 'slash', crit: false, hp: 90, source: 'status' },
      { type: 'gore', target: 'hero', part: 'head', kind: 'pool', intensity: 1 },
      { type: 'statusTicked', target: 'hero', status: 'regen', stacks: 1, durationLeft: 1 },
      { type: 'heal', target: 'hero', amount: 3, hp: 93, source: 'status' },
      { type: 'turnSkipped', actor: 'hero', reason: 'stun' },
      { type: 'statusExpired', target: 'hero', status: 'stun', by: 'time' },
    ];
    const tl = buildTimeline(events, context());
    wellFormed(events, tl);
    expect(eventAt(tl, 'damage')).toBe(PACE.turnLead);
    expect(eventAt(tl, 'heal')).toBe(PACE.turnLead + PACE.tick);
    expect(eventAt(tl, 'turnSkipped')).toBe(PACE.turnLead + 2 * PACE.tick);
    expect(tl.cues.some((c) => c.op.kind === 'anim' && c.op.actor === 'hero' && c.op.anim === 'stagger')).toBe(true);
    expect(tl.cues.some((c) => c.op.kind === 'anim' && c.op.anim === 'hit')).toBe(false);
  });

  it('death plays the collapse, the line closes up, and a body blown apart has no collapse', () => {
    const events: CombatEvent[] = [
      { type: 'skillUsed', actor: 'hero', skillId: 'cleave', targets: ['e1', 'e2'], anim: 'swing_heavy', source: 'tactic' },
      { type: 'hit', actor: 'hero', target: 'e1', part: 'head', crit: false },
      { type: 'damage', actor: 'hero', target: 'e1', part: 'head', amount: 9, mitigated: 0, damageType: 'slash', crit: false, hp: 0, source: 'skill' },
      { type: 'dismember', actor: 'hero', target: 'e1', part: 'head', role: 'head', kind: 'decapitate', intensity: 3 },
      { type: 'death', target: 'e1', killer: 'hero', cause: 'decapitated', leavesCorpse: true },
      { type: 'hit', actor: 'hero', target: 'e2', part: 'torso', crit: true },
      { type: 'damage', actor: 'hero', target: 'e2', part: 'torso', amount: 30, mitigated: 0, damageType: 'slash', crit: true, hp: 0, source: 'skill' },
      { type: 'dismember', actor: 'hero', target: 'e2', part: 'torso', role: 'torso', kind: 'gib', intensity: 3 },
      { type: 'gore', target: 'e2', kind: 'gibs', intensity: 3 },
      { type: 'death', target: 'e2', killer: 'hero', cause: 'damage', leavesCorpse: false },
      { type: 'move', target: 'e3', from: 3, to: 1 },
      { type: 'xp', amount: 30 },
      { type: 'combatEnd', outcome: 'victory', result: RESULT },
    ];
    const tl = buildTimeline(events, context());
    wellFormed(events, tl);
    expect(tl.cues.filter((c) => c.op.kind === 'anim' && c.op.anim === 'death').map((c) => (c.op as { actor: string }).actor)).toEqual(['e1']);
    expect(eventAt(tl, 'dismember', 0)).toBe(eventAt(tl, 'hit', 0));
    expect(eventAt(tl, 'hit', 1)).toBeGreaterThan(eventAt(tl, 'death', 0));
    const shuffle = tl.cues.find((c) => c.op.kind === 'move' && c.op.actor === 'e3');
    expect(shuffle?.op).toMatchObject({ to: 'home' });
    expect(shuffle?.t).toBe(eventAt(tl, 'move'));
    // the hero is home before the banner, the banner is held, then the end
    const end = eventAt(tl, 'combatEnd');
    expect(end).toBeGreaterThanOrEqual(at(tl, (op) => op.kind === 'move' && op.actor === 'hero' && op.to === 'home') + PACE.retreat);
    expect(tl.cues.find((c) => c.op.kind === 'banner')?.op).toMatchObject({ tone: 'victory', text: 'Victory' });
    expect(tl.duration).toBe(end + PACE.endVictory);
  });

  it('the opening is read before the first turn; an ambush is announced', () => {
    const events: CombatEvent[] = [
      { type: 'combatStart', combatants: ['hero', 'e1'], ambush: 'heroSurprised', light: 40 },
      { type: 'log', text: 'In your way: a ghoul.', tone: 'info' },
      { type: 'stress', target: 'hero', delta: 8, stress: 20, reason: 'horror' },
      { type: 'intent', actor: 'e1', intent: { skillId: 'enemy_ghoul_claw', targets: ['hero'], kind: 'attack' } },
      { type: 'turnStart', actor: 'hero', turn: 1 },
      { type: 'turnSkipped', actor: 'hero', reason: 'surprised' },
    ];
    const tl = buildTimeline(events, context());
    wellFormed(events, tl);
    expect(tl.cues.find((c) => c.op.kind === 'banner')?.op).toMatchObject({ tone: 'ambush' });
    expect(eventAt(tl, 'turnStart')).toBeGreaterThanOrEqual(eventAt(tl, 'intent') + PACE.introHold);
  });

  it('the mind breaking, Death’s Door and a boss changing shape take their time', () => {
    const events: CombatEvent[] = [
      { type: 'skillUsed', actor: 'e1', skillId: 'enemy_ghoul_howl', targets: ['hero'], anim: 'shriek', source: 'ai' },
      { type: 'log', text: 'The ghoul howls.', tone: 'info' },
      { type: 'stress', target: 'hero', delta: 14, stress: 103, reason: 'attack' },
      { type: 'resolveTest', target: 'hero', virtueChance: 25 },
      { type: 'affliction', target: 'hero', affliction: 'paranoid', bark: 'They are all in on it.' },
      { type: 'deathsDoor', target: 'hero', entered: true },
      { type: 'deathblowResisted', target: 'hero', chance: 60 },
      { type: 'phaseChange', target: 'e1', phase: 0, form: 'beast', text: 'The vestments split.' },
    ];
    const tl = buildTimeline(events, context());
    wellFormed(events, tl);
    expect(eventAt(tl, 'log')).toBe(0);
    expect(eventAt(tl, 'affliction')).toBe(eventAt(tl, 'resolveTest') + PACE.resolve);
    expect(eventAt(tl, 'deathsDoor')).toBe(eventAt(tl, 'affliction') + PACE.mindBanner);
    const tones = tl.cues.filter((c) => c.op.kind === 'banner').map((c) => (c.op as { tone: string }).tone);
    expect(tones).toEqual(['resolve', 'affliction', 'door', 'door', 'boss']);
    const change = eventAt(tl, 'phaseChange');
    expect(at(tl, (op) => op.kind === 'anim' && op.anim === 'transform')).toBe(change);
    expect(tl.duration).toBeGreaterThanOrEqual(change + 1400);
  });

  it('fleeing: the attempt, then the run or the stumble', () => {
    const fled: CombatEvent[] = [
      { type: 'turnStart', actor: 'hero', turn: 5 },
      { type: 'skillUsed', actor: 'hero', skillId: 'flee', targets: ['hero'], anim: 'flee', source: 'command' },
      { type: 'fleeAttempt', actor: 'hero', chance: 55, success: true },
      { type: 'combatEnd', outcome: 'fled', result: { ...RESULT, outcome: 'fled' } },
    ];
    const tl = buildTimeline(fled, context());
    wellFormed(fled, tl);
    expect(tl.cues.find((c) => c.op.kind === 'move')?.op).toMatchObject({ actor: 'hero', to: 'flee' });
    expect(tl.cues[tl.cues.length - 1]!.op).toEqual({ kind: 'end', outcome: 'fled' });

    const failed: CombatEvent[] = [
      { type: 'turnStart', actor: 'hero', turn: 5 },
      { type: 'skillUsed', actor: 'hero', skillId: 'flee', targets: ['hero'], anim: 'flee', source: 'command' },
      { type: 'fleeAttempt', actor: 'hero', chance: 55, success: false },
      { type: 'turnSkipped', actor: 'hero', reason: 'fleeFailed' },
      { type: 'stress', target: 'hero', delta: 8, stress: 30, reason: 'fleeFailed' },
    ];
    const tl2 = buildTimeline(failed, context());
    wellFormed(failed, tl2);
    expect(tl2.cues.some((c) => c.op.kind === 'move')).toBe(false);
    expect(tl2.cues.some((c) => c.op.kind === 'anim' && c.op.anim === 'stagger')).toBe(true);
  });

  it('melee families match the sim’s', () => {
    expect([...MELEE_ANIMS].sort()).toEqual(['bite', 'claw', 'slam', 'stab', 'swing_heavy', 'swing_light', 'thrust']);
  });

  it('is deterministic and well-formed over real fights of every kind', () => {
    const fights: [OriginId, CreatureId[], Partial<CombatContext>, number][] = [
      ['templar', ['skeleton_soldier', 'skeleton_archer'], {}, 1],
      ['hunter', ['ghoul', 'bone_rat_swarm', 'crypt_acolyte'], { light: 5 }, 1],
      ['occultist', ['skeleton_soldier', 'skeleton_soldier', 'crypt_acolyte'], {}, 1],
      ['gravedigger', ['grave_knight'], { roomType: 'elite', ambush: 'heroSurprised' }, 1],
      ['templar', ['blood_cultist', 'flagellant_zealot', 'beast_hound', 'crimson_priest'], { dungeon: 'crimson_cathedral' }, 4],
      ['occultist', ['bone_warden'], { roomType: 'boss', canFlee: false }, 4],
      ['templar', ['vicar_sanguis'], { roomType: 'boss', canFlee: false, dungeon: 'crimson_cathedral' }, 6],
    ];
    const seen = new Set<CombatEventType>();
    let actions = 0;
    let longest = 0;
    for (const [origin, ids, over, level] of fights) {
      for (let seed = 2; seed <= 9; seed++) {
        const hero = makeHero(origin, { level, belt: { blood_vial: 2, fire_bomb: 1 } });
        const gen = genContext(seed);
        const encounter: EncounterInstance = { enemies: ids.map((id, i) => ({ id, rank: (i + 1) as 1 | 2 | 3 | 4, level: 1 })) };
        const state: CombatState = createCombat(hero, encounter, { seed, light: 100, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true, ...over }, gen);
        const ctx: TimelineContext = {
          timing: (_a, anim) => TIMINGS[anim] ?? { duration: 600, loop: false, impact: 0.5 },
          side: (id) => state.combatants.find((c) => c.id === id)?.side,
          isHero: (id) => id === 'hero',
        };
        let n = 0;
        while (!isOver(state) && n++ < 250) {
          if (n === 3) command(state, hero, { kind: 'useBeltItem', slot: 0 });
          if (n === 7 && seed % 4 === 0) command(state, hero, { kind: 'flee' });
          const events = next(state, hero, gen);
          const tl = buildTimeline(events, ctx);
          wellFormed(events, tl);
          expect(buildTimeline(events, ctx)).toEqual(tl);
          for (const e of events) seen.add(e.type);
          actions += 1;
          if (!events.some((e) => e.type === 'combatEnd' || e.type === 'combatStart')) longest = Math.max(longest, tl.duration);
          // an ordinary action is watchable: not instant, not a cutscene
          if (events.length > 0) expect(tl.duration).toBeGreaterThan(200);
        }
      }
    }
    expect(actions).toBeGreaterThan(600);
    expect(longest).toBeLessThan(9000);
    // the sample covers the union (rare events are covered by the hand-written cases above)
    expect(seen.size).toBeGreaterThanOrEqual(34);
  });
});

describe('presenter', () => {
  const events: CombatEvent[] = [
    { type: 'turnStart', actor: 'hero', turn: 1 },
    { type: 'skillUsed', actor: 'hero', skillId: 'slash', targets: ['e1'], anim: 'swing_light', source: 'fallback' },
    { type: 'hit', actor: 'hero', target: 'e1', part: 'torso', crit: false },
    { type: 'damage', actor: 'hero', target: 'e1', part: 'torso', amount: 6, mitigated: 0, damageType: 'slash', crit: false, hp: 4, source: 'skill' },
  ];

  it('runs every cue once, in order, whatever the step size', () => {
    const tl = buildTimeline(events, context());
    for (const step of [1, 7, 16.667, 50, 333, 5000]) {
      const ran: Op[] = [];
      const p = new Presenter({ run: (op, instant) => (expect(instant).toBe(false), void ran.push(op)) });
      p.load(tl);
      expect(p.busy).toBe(true);
      let guard = 0;
      let finished = 0;
      while (p.busy && guard++ < 100000) if (p.advance(step)) finished += 1;
      expect(ran).toEqual(tl.cues.map((c) => c.op));
      expect(finished).toBe(1);
      expect(p.advance(100)).toBe(false);
      expect(p.progress).toBe(1);
    }
  });

  it('never runs a cue before its time', () => {
    const tl = buildTimeline(events, context());
    const p = new Presenter({ run: (op) => void ran.push(op) });
    const ran: Op[] = [];
    p.load(tl);
    const impact = eventAt(tl, 'damage');
    p.advance(impact - 1);
    expect(ran.some((op) => op.kind === 'event' && op.event.type === 'damage')).toBe(false);
    p.advance(1);
    expect(ran.some((op) => op.kind === 'event' && op.event.type === 'damage')).toBe(true);
    expect(p.busy).toBe(true);
  });

  it('skip runs the rest at once, flagged instant, and loading over a running timeline finishes it first', () => {
    const tl = buildTimeline(events, context());
    const ran: [Op['kind'], boolean][] = [];
    const p = new Presenter({ run: (op, instant) => void ran.push([op.kind, instant]) });
    p.load(tl);
    p.advance(200);
    const before = ran.length;
    expect(p.skip()).toBe(true);
    expect(p.busy).toBe(false);
    expect(ran.length).toBe(tl.cues.length);
    expect(ran.slice(before).every(([, instant]) => instant)).toBe(true);
    expect(p.skip()).toBe(false);
    p.load(tl);
    p.load(tl);
    expect(ran.length).toBeGreaterThanOrEqual(tl.cues.length * 2);
    expect(p.busy).toBe(true);
  });

  it('an empty timeline is over at once', () => {
    const p = new Presenter({ run: () => undefined });
    p.load({ cues: [], duration: 0 });
    expect(p.busy).toBe(false);
  });
});

describe('words over a lost turn', () => {
  it('are words, never the reason id (a playtest read "FLEEFAILED")', () => {
    for (const [reason, word] of Object.entries(SKIP_WORDS)) {
      expect(word).toMatch(/^[A-Z]+( [A-Z]+)*$/);
      // a camelCase id is not a word
      if (/[A-Z]/.test(reason)) expect(word.replace(/ /g, '')).not.toBe(reason.toUpperCase());
    }
    expect(SKIP_WORDS.fleeFailed).toBe('NO WAY OUT');
  });
});

describe('what a stress change is blamed on', () => {
  type Stress = Extract<CombatEvent, { type: 'stress' }>;
  const stress = (delta: number, reason: Stress['reason']): Stress => ({ type: 'stress', target: 'hero', delta, stress: 50, reason });
  const name = (id: string): string => (id === 'c2' ? 'Grave Knight' : id === 'hero' ? 'Aldric' : '');

  it('names the one whose turn it is for dread, horror and cruel blows', () => {
    const e = stress(6, 'attack');
    const batch: CombatEvent[] = [{ type: 'turnStart', actor: 'c2', turn: 4 }, e];
    expect(stressSource(e, batch, name)).toEqual({ word: 'DREAD', phrase: "the grave knight's dread" });
    expect(stressLine(e, stressSource(e, batch, name))).toBe("Stress +6: the grave knight's dread.");
    const crit = stress(5, 'critTaken');
    expect(stressSource(crit, [{ type: 'turnStart', actor: 'c2', turn: 4 }, crit], name).phrase).toBe("the grave knight's cruel blow");
    const sight = stress(4, 'horror');
    expect(stressSource(sight, [sight], name).phrase).toBe('what stands before you');
    // the sim's own word for who did it (contract-11) wins over the inference
    const named = { ...stress(4, 'horror'), actor: 'c2' } as Stress;
    expect(stressSource(named, [named], name).phrase).toBe('the sight of the grave knight');
    const door = stress(15, 'deathsDoor' as Stress['reason']);
    expect(stressSource(door, [door], name)).toEqual({ word: "DEATH'S DOOR", phrase: "Death's Door" });
    // the hero's own doing is nobody's dread
    const own = stress(3, 'attack');
    expect(stressSource(own, [{ type: 'turnStart', actor: 'hero', turn: 5 }, own], name).phrase).toBe('dread');
  });

  it('tells Death\'s Door, a ruined limb and a plain wound apart', () => {
    const door = stress(15, 'wound');
    expect(stressSource(door, [{ type: 'deathsDoor', target: 'hero', entered: true }, door], name)).toEqual({ word: "DEATH'S DOOR", phrase: "Death's Door" });
    const limb = stress(8, 'wound');
    expect(stressSource(limb, [{ type: 'partDamaged', target: 'hero', part: 'armL', hp: 0, maxHp: 15, condition: 'mangled', previous: 'ok' }, limb], name).phrase).toBe('a limb ruined');
    // only what happened since the last stress change counts
    const later = stress(4, 'wound');
    expect(stressSource(later, [{ type: 'deathsDoor', target: 'hero', entered: true }, door, later], name).phrase).toBe('a wound');
  });

  it('has words for every reason, and reads relief as relief', () => {
    for (const reason of ['attack', 'critTaken', 'darkness', 'horror', 'gore', 'trap', 'curio', 'hunger', 'fleeFailed', 'fled', 'affliction', 'wound', 'item', 'event', 'relief', 'virtue', 'kill'] as const) {
      const e = stress(reason === 'relief' || reason === 'kill' ? -4 : 4, reason);
      const source = stressSource(e, [e], name);
      expect(source.word).toMatch(/^[A-Z' ]+$/);
      expect(source.phrase.length).toBeGreaterThan(3);
      expect(stressLine(e, source)).toMatch(/^Stress [+−]4: .+\.$/);
    }
    expect(stressLine(stress(-4, 'kill'), stressSource(stress(-4, 'kill'), [], name))).toBe('Stress −4: a kill.');
    expect(stressSource(stress(2, 'darkness'), [], name).word).toBe('THE DARK');
  });
});
