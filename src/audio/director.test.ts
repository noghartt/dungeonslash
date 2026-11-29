import { describe, it, expect, vi } from 'vitest';
import { createEventBus } from '../core/events';
import { emptyRunCounters, zeroStats } from '../sim/defaults';
import type { Combatant, CombatEvent, RunEvent, RunSummary } from '../sim/types';
import { SCREENS, SFX_IDS } from '../data/ids';
import {
  attachAudio,
  combatCue,
  runCue,
  ui,
  uiSounds,
  musicFor,
  intensityFor,
  type DirectorEvents,
} from './director';
const target = 'hero',
  actor = 'enemy',
  part = 'head',
  status = 'bleed',
  wound = 'fracture',
  affliction = 'fearful',
  virtue = 'stalwart',
  baseId = 'bandage',
  itemId = 'i',
  reason = 'horror',
  damageType = 'slash',
  ambush = 'none',
  cause = 'damage',
  outcome = 'victory',
  command = { kind: 'flee' } as const;
const hero: Combatant = {
  id: target,
  kind: 'hero',
  side: 'hero',
  name: 'H',
  level: 1,
  tier: 'normal',
  tags: [],
  rank: 1,
  size: 1,
  parts: [],
  hp: 90,
  maxHp: 100,
  essence: 0,
  maxEssence: 10,
  stress: 0,
  stats: zeroStats(),
  conditional: [],
  rules: [],
  triggers: [],
  statuses: [],
  buffs: [],
  gauge: 0,
  turns: 0,
  cooldowns: {},
  alive: true,
  deathsDoor: false,
  corpse: false,
};
const beast: Combatant = { ...hero, id: actor, kind: 'enemy', side: 'enemy', rank: 3, size: 2 };
const summary: RunSummary = {
  outcome: 'extracted',
  dungeon: 'ossuary',
  depth: 1,
  counters: emptyRunCounters(),
  gold: 3,
  items: [],
  itemsValue: 0,
  levelsGained: 0,
  traumasGained: [],
  wounds: [],
};
type Examples<E extends { type: string }> = {
  [T in E['type']]: [Omit<Extract<E, { type: T }>, 'type'>, string[]];
};
const combat = {
  combatStart: [{ combatants: [hero.id, actor], ambush, light: 22 }, ['item_equip']],
  turnStart: [{ actor, turn: 1 }, []],
  turnSkipped: [{ actor, reason: 'stun' }, []],
  tacticMatched: [{ ruleId: null, index: -1 }, []],
  skillUsed: [
    { actor, targets: [target], anim: 'shoot', source: 'ai', skillId: 'shoot' },
    ['gunshot', 'reload'],
  ],
  spellCast: [
    { actor, targets: [target], anim: 'cast', itemId, slot: 0, form: 'tome', spellId: 'pyre' },
    ['spell_fire'],
  ],
  spellFailed: [{ actor, spellId: 'pyre', failed: [] }, ['ui_error']],
  itemUsed: [{ actor, itemId, baseId, slot: 0, targets: [target] }, ['item_equip']],
  itemConsumed: [{ itemId, baseId, reason: 'used', stackLeft: 0 }, []],
  hit: [{ actor, target, part, crit: true }, ['crit_hit']],
  damage: [
    { actor, target, hp: 3, amount: 25, mitigated: 2, crit: true, damageType, source: 'skill' },
    ['hit_flesh'],
  ],
  miss: [{ actor, target }, ['swing_light']],
  dodge: [{ actor, target }, ['swing_light']],
  block: [{ actor, target, absorbed: 4 }, ['block_shield']],
  riposte: [{ actor, target }, ['parry']],
  partDamaged: [{ target, part, hp: 3, maxHp: 6, condition: 'ok', previous: 'ok' }, []],
  wound: [{ target, wound }, ['bone_crunch']],
  dismember: [
    { target, part, role: 'head', kind: 'decapitate', intensity: 3 },
    ['decapitate', 'blood_splatter'],
  ],
  gore: [{ target, kind: 'gibs', intensity: 2 }, ['gore_squelch']],
  heal: [{ target, hp: 3, amount: 2, source: 'item' }, ['heal']],
  essence: [{ target, essence: 3, delta: 1 }, []],
  gauge: [{ actor, target, delta: -25, gauge: 155 }, []],
  statusApplied: [{ target, status, duration: 2, stacks: 1 }, ['debuff']],
  statusResisted: [{ target, status }, ['block_shield']],
  statusTicked: [{ target, status, stacks: 1, durationLeft: 2 }, []],
  statusExpired: [{ target, status, by: 'time' }, []],
  buffApplied: [{ target, name: 'A', positive: true, turns: 2 }, ['buff']],
  buffExpired: [{ target, name: 'A' }, []],
  stress: [{ target, delta: 20, stress: 100, reason }, ['stress_heartbeat']],
  resolveTest: [{ target, virtueChance: 0.4 }, ['stress_heartbeat']],
  affliction: [{ target, affliction }, ['affliction_sting']],
  virtue: [{ target, virtue }, ['virtue_chime']],
  heartAttack: [{ target }, ['stress_heartbeat', 'hero_pain']],
  deathsDoor: [{ target, entered: true }, ['deaths_door']],
  deathblowResisted: [{ target, chance: 0.6 }, ['stress_heartbeat']],
  death: [{ target, cause, leavesCorpse: true }, ['hero_death']],
  corpseConsumed: [{ target, by: actor }, ['gore_squelch']],
  move: [{ target, from: 2, to: 1 }, ['footsteps_stone']],
  summon: [{ combatant: beast }, ['monster_growl']],
  phaseChange: [{ target, phase: 2, form: 'Mouth', text: '!' }, ['boss_roar', 'death_bell']],
  intent: [{ actor, intent: { skillId: 'slash', targets: [target], kind: 'attack' } }, []],
  fleeAttempt: [{ actor, chance: 0.5, success: true }, ['footsteps_stone']],
  commandQueued: [{ command }, []],
  commandRejected: [{ command, reason: 'in_combat' }, ['ui_error']],
  light: [{ light: 38, delta: 12 }, ['torch_ignite']],
  xp: [{ amount: 8 }, []],
  loot: [{ items: [] }, []],
  itemWorn: [{ actor, itemId: 'i1', baseId: 'longsword', slot: 'mainHand', durability: 0, max: 260, condition: 'broken' }, ['hit_armor']],
  combatEnd: [
    { outcome, result: { outcome, turns: 1, xp: 3, loot: [], kills: [], woundsTaken: [], stressGained: 2 } },
    ['victory_sting'],
  ],
  log: [{ text: 'x', tone: 'info' }, []],
} satisfies Examples<CombatEvent>;
const run = {
  runStarted: [{ depth: 1, dungeon: 'ossuary' }, ['door_creak']],
  roomEntered: [{ nodeId: 'a', roomType: 'treasure' }, ['footsteps_stone']],
  light: [{ delta: 12, light: 56, band: 'dim' }, ['torch_ignite']],
  hunger: [{ ate: false, starving: true, rationsLeft: 0 }, ['hero_pain']],
  stress: [{ delta: 12, stress: 98, reason }, ['stress_heartbeat']],
  resolveTest: [{ virtueChance: 0.4 }, ['stress_heartbeat']],
  affliction: [{ affliction }, ['affliction_sting']],
  virtue: [{ virtue }, ['virtue_chime']],
  damage: [{ part, amount: 4, hp: 7, damageType }, ['hero_pain']],
  heal: [{ amount: 4, hp: 8 }, ['heal']],
  wound: [{ wound }, ['bone_crunch']],
  woundTreated: [{ wound, removed: true }, ['heal']],
  statusApplied: [{ status }, ['debuff']],
  statusExpired: [{ status }, []],
  deathsDoor: [{ entered: false }, ['heal']],
  check: [{ check: { attributes: ['PER'], difficulty: 3 }, chance: 0.5, success: true }, ['ui_click']],
  ambush: [{ kind: ambush }, ['trap_spring']],
  combatStarted: [{ encounter: { enemies: [] } }, []],
  combatEnded: [{ outcome }, []],
  trapSprung: [{ detected: true, avoided: false }, ['trap_spring']],
  mimicRevealed: [{}, ['chest_open', 'monster_growl']],
  loot: [{ items: [itemId] }, ['item_pickup']],
  itemGained: [{ baseId, itemId, count: 1 }, ['item_pickup']],
  itemLost: [{ baseId, reason: 'stolen', count: 1 }, ['item_drop']],
  gold: [{ delta: 3, reason: 'found' }, ['coins']],
  xp: [{ amount: 3 }, []],
  levelUp: [{ level: 2, skillPoints: 1 }, ['level_up']],
  trauma: [{ trauma: 'tremors', gained: true }, ['affliction_sting']],
  buff: [{ buff: { id: 'i', name: 'bone', positive: true, bonus: {} }, gained: true }, ['buff']],
  reveal: [{ what: 'map' }, ['curio_search']],
  roomCleared: [{ nodeId: 'a' }, []],
  bossDefeated: [{ boss: 'bone_warden' }, ['death_bell']],
  descended: [{ depth: 2 }, ['descend']],
  extracted: [{ method: 'exit', summary }, ['victory_sting']],
  died: [{ cause, summary: { ...summary, outcome: 'dead' } }, ['death_bell']],
  log: [{ tone: 'info', text: 'x' }, []],
} satisfies Examples<RunEvent>;
describe('sound direction', () => {
  for (const [type, [fields, expected]] of Object.entries(combat))
    it(`combat/${type}`, () =>
      expect(combatCue({ type, ...fields } as CombatEvent, [hero, beast]).map((c) => c.id)).toEqual(
        expected,
      ));
  for (const [type, [fields, expected]] of Object.entries(run))
    it(`run/${type}`, () =>
      expect(runCue({ type, ...fields } as RunEvent).map((c) => c.id)).toEqual(expected));
  it('locates a heavy rear enemy opposite the hero, and a more violent cut lower and louder', () => {
    const hit = combat.dismember[0],
      a = combatCue({ type: 'dismember', ...hit, intensity: 1 }, [hero, beast])[0]!,
      b = combatCue({ type: 'dismember', ...hit, target: actor }, [hero, beast])[0]!;
    expect(a.pan).toBeLessThan(0);
    expect(b.pan).toBeGreaterThan(0.5);
    expect(b.pitch).toBeLessThan(a.pitch);
    expect(b.volume).toBeGreaterThan(a.volume);
  });
  it('scores a returning region, overlay, boss encounter and outcomes', () => {
    expect(SCREENS.map((s) => musicFor(s))).not.toContain(undefined);
    expect(musicFor('room', { dungeon: 'crimson_cathedral' })).toBe('dungeon_cathedral');
    expect(musicFor('battle', { boss: true })).toBe('boss');
    expect(musicFor('battle', { boss: true, outcome: 'defeat' })).toBe('death');
    expect(musicFor('settings')).toBeNull();
  });
  it('scores the flooded map and rooms, retaining shared battle music', () => {
    const where = { dungeon: 'drowned_abbey' } as const;
    expect(musicFor('level_map', where)).toBe('dungeon_abbey');
    expect(musicFor('room', where)).toBe('dungeon_abbey');
    expect(musicFor('battle', { ...where, boss: true })).toBe('boss');
    expect(runCue({ type: 'roomEntered', ...run.roomEntered[0] }, undefined, where.dungeon)[0]?.id).toBe('sfx_splash_step');
  });
  it('gives unnamed eel gestures a lash but honours explicit skill sound', () => {
    const eel = { ...beast, defId: 'eel_horror' } as const;
    const event = { ...combat.skillUsed[0], type: 'skillUsed', anim: 'thrust' } as const;
    expect(combatCue(event, [eel])[0]?.id).toBe('sfx_eel_lash');
    expect(combatCue({ ...event, sfx: 'spell_shock' }, [eel])[0]?.id).toBe('spell_shock');
  });
  it('layers with pressure, not corpse count', () => {
    const level = (...combatants: Combatant[]) => intensityFor({ combatants });
    const calm = level(hero, beast);
    expect(level({ ...hero, hp: 20 }, beast)).toBeGreaterThan(calm);
    expect(level(hero, beast, beast)).toBeGreaterThan(calm);
    expect(level(hero, { ...beast, phase: 1 })).toBeGreaterThan(calm);
    expect(level({ ...hero, deathsDoor: true }, beast)).toBe(1);
    expect(level(hero, { ...beast, alive: false })).toBe(0);
  });
  it('separates material, elemental and status impacts; a friendly summon is not the hero', () => {
    const hit = combat.damage[0];
    expect(combatCue({ type: 'damage', ...hit, source: 'status', damageType: 'fire' })[0]?.id).toBe(
      'torch_crackle',
    );
    expect(combatCue({ type: 'damage', ...hit, damageType: 'frost' })[0]?.id).toBe('spell_frost');
    expect(
      combatCue({ type: 'death', target: 's1', cause: 'damage', leavesCorpse: true }, [
        { ...beast, id: 's1', side: 'hero', kind: 'summon' },
      ])[0]?.id,
    ).toBe('monster_growl');
    expect(runCue({ type: 'loot', items: ['i'] }, 'treasure')[0]?.id).toBe('chest_open');
  });
  it('leaves resolved combat batches silent for animation-owned playback', () => {
    const bus = createEventBus<DirectorEvents>(),
      out = { sfx: vi.fn(), playMusic: vi.fn(), setIntensity: vi.fn() },
      off = attachAudio(bus, () => ({}), out, { combatSfx: false });
    bus.emit('combat', [{ type: 'death', ...combat.death[0] }]);
    expect(out.sfx).not.toHaveBeenCalled();
    off();
  });
  it('maps all UI actions to valid samples', () => {
    for (const key of Object.keys(uiSounds) as (keyof typeof uiSounds)[])
      expect(SFX_IDS).toContain(ui(key).id);
  });
  it('detaches subscriptions and cancels delayed layers', () => {
    vi.useFakeTimers();
    try {
      const bus = createEventBus<DirectorEvents>(),
        out = { sfx: vi.fn(), playMusic: vi.fn(), setIntensity: vi.fn() },
        off = attachAudio(bus, () => ({ boss: true }), out);
      bus.emit('navigate', { screen: 'battle' });
      bus.emit('combat', [{ type: 'dismember', ...combat.dismember[0] }]);
      expect(out.playMusic).toHaveBeenCalledWith('boss');
      expect(out.sfx).toHaveBeenCalledTimes(1);
      off();
      vi.runAllTimers();
      bus.emit('run', [{ type: 'descended', depth: 2 }]);
      expect(out.sfx).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
