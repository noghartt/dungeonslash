/**
 * Run flow with a scripted fake combat engine (outcomes chosen by the test), on the real character, items and
 * village code. The full-engine integration is expedition.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isNotImplemented } from '../../core/errors';
import { autoPlace, countItems, carriedItems, equip, findItem, heroGrids, quickMove } from '../inventory';
import { baseOf, createItem } from '../items';
import { addStress, addWound, healWound } from '../body';
import { statsOf } from './hero';
import { buy, buyPrice, getShopState, sell, sellPrice } from '../village';
import { stow } from '../inventory';
import { DEBT_CAP, type RoomType } from '../../data/ids';
import type { CombatOutcome, Effect, GameState, RunEvent } from '../types';
import { availableMoves, getNode } from '../dungeon/level';
import { checkInvariants, jsonProblems } from './invariants';
import { grantXp, xpToNext } from '../stats';
import { roomPrompt } from '../dungeon/rooms';
import { BURIAL_KIT } from './flow';
import { FLOOD_BUFF_ID } from './fight';
import { getDungeon } from '../../data/dungeons';
import { applyEffects, newEnv } from './effects';
import {
  advanceCombat,
  canExtract,
  descend,
  enterDungeon,
  extract,
  isDungeonUnlocked,
  leaveRoom,
  loadoutWarnings,
  moveTo,
  newGame,
  resolveRoom,
  RESOLVED_ROOM_XP_PER_DEPTH,
  returnToVillage,
  roomFlood,
  floodLightLoss,
  useItem,
} from './index';

const fight = vi.hoisted(() => ({ outcome: 'victory' as CombatOutcome, xp: 20, created: [] as { seed: number; canFlee: boolean; ambush: string }[] }));

vi.mock('../combat', () => ({
  createCombat: (_hero: unknown, _enc: unknown, context: { light: number; seed: number; canFlee: boolean; ambush: string }) => {
    fight.created.push({ seed: context.seed, canFlee: context.canFlee, ambush: context.ambush });
    return { id: `c${fight.created.length}`, rng: { a: 1, b: 2, c: 3, d: 4 }, context, turn: 0, combatants: [], queue: [], light: Math.max(0, context.light - 2), tactics: [], outcome: null, result: null, started: false };
  },
  next: (s: { turn: number; outcome: CombatOutcome | null; result: unknown; combatants: unknown[] }) => {
    s.turn++;
    if (s.turn < 2) return [{ type: 'turnStart', actor: 'hero', turn: s.turn }];
    const outcome = fight.outcome;
    s.outcome = outcome;
    s.result = { outcome, turns: s.turn, xp: outcome === 'defeat' ? 0 : fight.xp, loot: [], kills: outcome === 'victory' ? ['ghoul'] : [], woundsTaken: [], stressGained: 0 };
    const events: unknown[] = [];
    if (outcome === 'defeat') events.push({ type: 'death', target: 'hero', cause: 'damage', leavesCorpse: true });
    events.push({ type: 'combatEnd', outcome, result: s.result });
    return events;
  },
  isOver: (s: { outcome: CombatOutcome | null }) => s.outcome !== null,
  command: () => [],
}));

const ready = (() => {
  try {
    newGame();
    return true;
  } catch (e) {
    if (isNotImplemented(e)) return false;
    throw e;
  }
})();

function ok<T>(r: { ok: true; value: T } | { ok: false; reason: string; message?: string }): T {
  if (!r.ok) throw new Error(`expected ok, got ${r.reason}${r.message ? `: ${r.message}` : ''}`);
  return r.value;
}

/** Make the next reachable room a given type (test-only map surgery) and enter it. */
function enter(state: GameState, type: RoomType): RunEvent[] {
  const run = state.run!;
  const id = availableMoves(run.map, run.position)[0]!;
  getNode(run.map, id).type = type;
  return ok(moveTo(state, id));
}

function fightToEnd(state: GameState): RunEvent[] {
  for (let i = 0; i < 10; i++) {
    const r = advanceCombat(state);
    if (r.runEvents.length > 0) return r.runEvents;
  }
  throw new Error('fight did not end');
}

function expectValid(state: GameState): void {
  expect(checkInvariants(state)).toEqual([]);
}

describe.skipIf(!ready)('run flow (fake combat)', () => {
  let state: GameState;
  beforeEach(() => {
    fight.outcome = 'victory';
    fight.created = [];
    state = newGame({ seed: 11, origin: 'templar', name: 'Test' });
  });

  it('starts a new game in the village with 250 gold and stocked shops', () => {
    expect(state.hero?.name).toBe('Test');
    expect(state.village.gold).toBe(250);
    expect(state.run).toBeNull();
    for (const id of ['market', 'smithy', 'apothecary', 'scriptorium', 'vault', 'chapel', 'surgeon'] as const) expect(state.village.shops[id]?.offers.length).toBeGreaterThan(0);
    expectValid(state);
    expect(JSON.stringify(newGame({ seed: 11, origin: 'templar', name: 'Test' }))).toBe(JSON.stringify(state));
    expect(Array.isArray(loadoutWarnings(state))).toBe(true);
  });

  it('enters a dungeon once, refuses locked ones', () => {
    expect(enterDungeon(state, 'crimson_cathedral')).toMatchObject({ ok: false, reason: 'locked' });
    expect(enterDungeon(state, 'drowned_abbey')).toMatchObject({ ok: false, reason: 'locked' });
    expect(state.run).toBeNull();
    const events = ok(enterDungeon(state, 'ossuary'));
    expect(events[0]).toEqual({ type: 'runStarted', dungeon: 'ossuary', depth: 1 });
    expect(state.run?.light).toBe(100);
    expect(state.run?.status).toBe('map');
    expect(enterDungeon(state, 'ossuary')).toMatchObject({ ok: false, reason: 'not_in_village' });
    expectValid(state);
  });

  it('moves along edges only, burns light, and a failed move changes nothing', () => {
    ok(enterDungeon(state, 'ossuary'));
    const before = JSON.stringify(state);
    expect(moveTo(state, 'r5c0')).toMatchObject({ ok: false, reason: 'invalid' });
    expect(JSON.stringify(state)).toBe(before);
    const events = enter(state, 'curio');
    expect(events).toContainEqual(expect.objectContaining({ type: 'light', light: 94 }));
    expect(state.run?.room?.phase).toBe('prompt');
    expect(state.run?.room?.prompt?.choices.length).toBeGreaterThan(0);
    expectValid(state);
  });

  it('fights combat rooms at once; victory gives XP, a loot pile and a clear room', () => {
    ok(enterDungeon(state, 'ossuary'));
    enter(state, 'combat');
    expect(state.run?.room?.phase).toBe('combat');
    expect(fight.created[0]?.canFlee).toBe(true);
    const events = fightToEnd(state);
    expect(events).toContainEqual({ type: 'combatEnded', outcome: 'victory' });
    expect(events.some((e) => e.type === 'xp')).toBe(true);
    expect(['loot', 'done']).toContain(state.run?.room?.phase);
    expect(state.run?.counters.kills).toBe(1);
    expectValid(state);
    const left = ok(leaveRoom(state));
    expect(left.some((e) => e.type === 'roomCleared')).toBe(true);
    expect(state.run?.status).toBe('map');
  });

  it('shares no object between the run and its fight (buffs, encounter) or with content (buff bonuses)', () => {
    ok(enterDungeon(state, 'ossuary'));
    enter(state, 'merchant');
    const env = newEnv('event');
    const effect: Effect = { kind: 'buff', name: 'Test Boon', bonus: { modifiers: [{ target: 'dodge', kind: 'flat', value: 5 }] }, fights: 2 };
    applyEffects(state, [effect, effect], env);
    expect(state.run!.buffs[0]!.bonus).not.toBe(effect.bonus);
    ok(leaveRoom(state));
    enter(state, 'combat');
    expect(jsonProblems(state)).toEqual([]);
  });

  it('a fled fight is slipped past: the hero stays on the node, no spoils, no XP, +FLEE_STRESS (ruling R1)', () => {
    ok(enterDungeon(state, 'ossuary'));
    enter(state, 'combat');
    fightToEnd(state);
    ok(leaveRoom(state));
    fight.outcome = 'fled';
    const id = availableMoves(state.run!.map, state.run!.position)[0]!;
    getNode(state.run!.map, id).type = 'combat';
    ok(moveTo(state, id));
    const xp = state.run!.counters.xpGained;
    const stress = state.hero!.mind.stress;
    const events = fightToEnd(state);
    expect(events[0]).toEqual({ type: 'combatEnded', outcome: 'fled', fledNode: id });
    expect(events).toContainEqual(expect.objectContaining({ type: 'stress', reason: 'fled' }));
    expect(state.hero!.mind.stress).toBeGreaterThan(stress);
    expect(state.run!.counters.xpGained).toBe(xp);
    expect(state.run?.status).toBe('map');
    expect(state.run?.position).toBe(id);
    expect(getNode(state.run!.map, id)).toMatchObject({ visited: true, fled: true });
    expect(state.run?.room).toBeNull();
    // the next choices are that node's exits; it is never offered again
    expect(availableMoves(state.run!.map, state.run!.position)).toEqual(getNode(state.run!.map, id).next);
    expect(availableMoves(state.run!.map, state.run!.position)).not.toContain(id);
    expectValid(state);
  });

  it('a detected trap is never free: no leaving, no moving on; turning back returns to the previous node (ruling R2)', () => {
    // find a seed whose trap is detected (an undetected one springs on entry)
    let from: string | null = null;
    let id = '';
    for (let seed = 1; seed <= 60; seed++) {
      state = newGame({ seed, origin: 'gravedigger' });
      ok(enterDungeon(state, 'ossuary'));
      enter(state, 'merchant');
      ok(leaveRoom(state));
      from = state.run!.position;
      id = availableMoves(state.run!.map, from)[0]!;
      getNode(state.run!.map, id).type = 'trap';
      ok(moveTo(state, id));
      const d0 = state.run!.room!.detail;
      if (d0.type === 'trap' && d0.detected) break;
      if (d0.type === 'trap') expect(d0.sprung).toBe(true);
    }
    const d = state.run!.room!.detail;
    if (d.type !== 'trap' || !d.detected) throw new Error('no detected trap in 60 seeds');
    expect(state.run!.room!.prompt!.choices.map((c) => c.id)).toContain('back');
    expect(leaveRoom(state)).toMatchObject({ ok: false });
    const next = getNode(state.run!.map, id).next[0]!;
    expect(moveTo(state, next)).toMatchObject({ ok: false });
    ok(resolveRoom(state, 'back'));
    expect(state.run?.status).toBe('map');
    expect(state.run?.position).toBe(from);
    expect(getNode(state.run!.map, id).visited).toBe(false);
    expectValid(state);
    // contract-9 (play-astra #830): the knowledge is kept — pitch black does not make the trap undetected again
    expect(getNode(state.run!.map, id).trapDetected).toBe(true);
    state.run!.light = 0;
    const before = d.eventId;
    ok(moveTo(state, id));
    const again = state.run!.room!.detail;
    expect(again).toMatchObject({ type: 'trap', detected: true, sprung: false, eventId: before });
    expect(state.run!.room!.prompt!.choices.map((c) => c.id)).toContain('back');
    expect(leaveRoom(state)).toMatchObject({ ok: false });
    ok(resolveRoom(state, 'back'));
    expectValid(state);
  });

  it('a detected trap stays detected however many times the hero turns back, at any light (contract-9)', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const s = newGame({ seed, origin: 'hunter' });
      ok(enterDungeon(s, 'ossuary'));
      for (const n of s.run!.map.nodes.filter((x) => x.type === 'trap' && x.row > 0)) {
        const p = s.run!.map.nodes.find((x) => x.next.includes(n.id))!;
        const t = structuredClone(s);
        t.run!.position = p.id;
        getNode(t.run!.map, p.id).visited = true;
        t.run!.light = 11;
        if (!moveTo(t, n.id).ok) continue;
        const d0 = t.run!.room!.detail;
        if (d0.type !== 'trap' || !d0.detected) continue;
        for (const light of [11, 0, 100]) {
          ok(resolveRoom(t, 'back'));
          t.run!.light = light;
          ok(moveTo(t, n.id));
          expect(t.run!.room!.detail).toMatchObject({ type: 'trap', detected: true, sprung: false });
        }
      }
    }
  });

  it('defeat kills the hero: only the pouch survives, a trauma is gained, the summary is filled', () => {
    ok(enterDungeon(state, 'ossuary'));
    const hero = state.hero!;
    const pouch = heroGrids(hero).pouch!;
    const level = hero.level;
    fight.outcome = 'defeat';
    enter(state, 'combat');
    const events = fightToEnd(state);
    expect(events.some((e) => e.type === 'died')).toBe(true);
    expect(state.run?.status).toBe('dead');
    expect(state.lastRun?.outcome).toBe('dead');
    expect(state.lastRun?.killer).toBeUndefined();
    expect(hero.inventory.equipment.mainHand).toBeNull();
    expect(hero.inventory.equipment.pouch).not.toBeNull();
    expect(heroGrids(hero).pouch?.items.length).toBe(pouch.items.length);
    expect(hero.level).toBe(level);
    expect(hero.mind.traumas.length).toBe(1);
    expect(hero.body.deathsDoor).toBe(false);
    expect(state.meta.deaths).toBe(1);
    expectValid(state);
    const gold = state.village.gold;
    ok(returnToVillage(state));
    expect(state.run).toBeNull();
    expect(state.meta.expeditions).toBe(1);
    expect(state.village.gold).toBeGreaterThanOrEqual(gold);
    expectValid(state);
  });

  it('boss → aftermath → descend, then extract after the next boss with coins deposited', () => {
    ok(enterDungeon(state, 'ossuary'));
    const run = state.run!;
    // walk to the boss
    while (state.run?.status !== 'aftermath') {
      const moves = availableMoves(run.map, run.position);
      const target = moves[0]!;
      const node = getNode(run.map, target);
      if (node.type !== 'boss') node.type = 'merchant';
      ok(moveTo(state, target));
      if (node.type === 'boss') {
        expect(state.run?.room?.phase).toBe('prompt');
        expect(leaveRoom(state)).toMatchObject({ ok: false });
        ok(resolveRoom(state, 'fight'));
        expect(fight.created.at(-1)?.canFlee).toBe(false);
        const ev = fightToEnd(state);
        expect(ev.some((e) => e.type === 'bossDefeated')).toBe(true);
      }
      ok(leaveRoom(state));
    }
    expect(canExtract(state)).toBe('boss');
    expect(state.village.progress.ossuary).toBe(1);
    expect(state.village.unlockedDungeons).toContain('crimson_cathedral');
    ok(descend(state));
    expect(state.run?.depth).toBe(2);
    expect(state.run?.counters.deepest).toBe(2);
    expect(state.run?.status).toBe('map');
    expectValid(state);
    // coins carried come home
    stow(state.hero!, createItem('gold_coins', { rng: state.run!.rng, ids: state.ids }, { count: 37 }));
    state.run!.status = 'aftermath';
    const gold = state.village.gold;
    const events = ok(extract(state, 'boss'));
    expect(events).toContainEqual({ type: 'gold', delta: 37, reason: 'deposited' });
    expect(state.village.gold).toBe(gold + 37);
    expect(state.lastRun?.outcome).toBe('extracted');
    expectValid(state);
    ok(returnToVillage(state));
    expectValid(state);
  });

  it('hunger eats rations every 5–7 rooms and starves without them', () => {
    ok(enterDungeon(state, 'ossuary'));
    const hero = state.hero!;
    const rations = countItems(hero, 'ration');
    state.run!.hunger.nextMealAt = 5;
    state.run!.hunger.roomsSinceMeal = 4;
    const events = enter(state, 'merchant');
    if (rations > 0) {
      expect(events).toContainEqual(expect.objectContaining({ type: 'hunger', ate: true }));
      expect(countItems(hero, 'ration')).toBe(rations - 1);
    }
    ok(leaveRoom(state));
    // no rations left
    while (countItems(hero, 'ration') > 0) {
      const r = carriedItems(hero).find((i) => i.baseId === 'ration')!;
      ok(useItem(state, r.id));
    }
    state.run!.hunger.roomsSinceMeal = state.run!.hunger.nextMealAt - 1;
    const hungry = enter(state, 'merchant');
    expect(hungry).toContainEqual(expect.objectContaining({ type: 'hunger', ate: false, starving: true }));
    expect(hungry.some((e) => e.type === 'damage')).toBe(true);
    expectValid(state);
  });

  it('rest needs a ration; treasure locks need a key; exits extract', () => {
    ok(enterDungeon(state, 'ossuary'));
    enter(state, 'rest');
    const prompt = state.run!.room!.prompt!;
    const rest = prompt.choices.find((c) => c.id === 'rest')!;
    expect(rest.enabled).toBe(countItems(state.hero!, 'ration') > 0);
    ok(leaveRoom(state));
    enter(state, 'treasure');
    const d = state.run!.room!.detail;
    expect(d.type).toBe('treasure');
    if (d.type === 'treasure') {
      d.locked = true;
      d.mimic = false;
      state.run!.room!.prompt = null;
      const keys = countItems(state.hero!, 'crypt_key');
      const p = resolveRoom(state, 'unlock');
      if (keys === 0) expect(p).toMatchObject({ ok: false, reason: 'locked' });
      else ok(p);
    }
    ok(leaveRoom(state));
    enter(state, 'exit');
    expect(canExtract(state)).toBe('exit');
    ok(resolveRoom(state, 'climb'));
    expect(state.run?.status).toBe('extracted');
    expect(state.run?.ended).toEqual({ outcome: 'extracted', method: 'exit' });
    expectValid(state);
  });

  it('a hidden mimic bites when the chest is opened', () => {
    ok(enterDungeon(state, 'ossuary'));
    enter(state, 'treasure');
    const d = state.run!.room!.detail;
    if (d.type !== 'treasure') throw new Error('no chest');
    d.locked = false;
    d.mimic = true;
    ok(resolveRoom(state, 'open'));
    expect(state.run?.room?.phase).toBe('combat');
    expect(fight.created.at(-1)?.ambush).toBe('heroSurprised');
    fightToEnd(state);
    expect(d.opened).toBe(true);
    expectValid(state);
  });

  it('keystones on the road: lantern_bearer halves the light decay, grave_pact stresses every room', () => {
    state.hero!.tree.allocated.push('lantern_bearer', 'grave_pact');
    ok(enterDungeon(state, 'ossuary'));
    const events = enter(state, 'merchant');
    expect(state.run!.light).toBe(97);
    expect(events).toContainEqual(expect.objectContaining({ type: 'stress', delta: 3 }));
  });

  it('event statuses follow the combat semantics: light bleeds refresh, heavy bleeds stack to 2', () => {
    ok(enterDungeon(state, 'ossuary'));
    enter(state, 'merchant');
    const env = newEnv('event');
    const bleed = (severity: 'light' | 'heavy') => ({ kind: 'status', status: 'bleed', duration: -1, severity }) as const;
    // resist 0 for the test: roll until applied
    for (let i = 0; i < 6; i++) applyEffects(state, [bleed('light'), bleed('heavy')], env);
    const light = state.hero!.statuses.filter((x) => x.status === 'bleed' && x.severity === 'light');
    const heavy = state.hero!.statuses.filter((x) => x.status === 'bleed' && x.severity === 'heavy');
    expect(light.length).toBeLessThanOrEqual(1);
    expect(light[0]?.stacks ?? 1).toBe(1);
    expect(heavy.length).toBeLessThanOrEqual(1);
    expect(heavy[0]?.stacks ?? 1).toBeLessThanOrEqual(2);
  });

  it('#935: a resolved curio, trap, event or shrine pays XP once; walking away does not', () => {
    ok(enterDungeon(state, 'ossuary'));
    enter(state, 'shrine');
    const room = state.run!.room!;
    if (room.detail.type !== 'shrine') throw new Error('no shrine');
    room.detail.eventId = 'shrine_bone_saint';
    const xp0 = state.run!.counters.xpGained;
    const events = ok(resolveRoom(state, 'offer_blood'));
    const xp = events.filter((e) => e.type === 'xp').reduce((a, e) => a + (e.type === 'xp' ? e.amount : 0), 0);
    expect(xp).toBeGreaterThanOrEqual(RESOLVED_ROOM_XP_PER_DEPTH);
    expect(state.run!.counters.xpGained - xp0).toBeGreaterThanOrEqual(RESOLVED_ROOM_XP_PER_DEPTH);
    // a curio walked past pays nothing for the room
    ok(leaveRoom(state));
    enter(state, 'curio');
    const c = state.run!.room!;
    if (c.detail.type !== 'curio') throw new Error('no curio');
    const leave = c.prompt?.choices.find((x) => x.id === 'leave');
    if (leave) {
      const before = state.run!.counters.xpGained;
      ok(resolveRoom(state, 'leave'));
      expect(state.run!.counters.xpGained).toBe(before);
    }
    expectValid(state);
  });

  it('#1109: a used rest pays the resolved-room XP — seed 5\'s careful occultist, 13 XP short at 230/243, reaches level 3', () => {
    const s5 = newGame({ seed: 5, origin: 'occultist' });
    ok(enterDungeon(s5, 'ossuary'));
    const hero = s5.hero!;
    grantXp(hero, xpToNext(1) + 230);
    expect(hero.level).toBe(2);
    expect(xpToNext(2) - hero.xp).toBe(13);
    enter(s5, 'rest');
    const room = s5.run!.room!;
    if (room.detail.type !== 'rest') throw new Error('no rest');
    room.detail.eventId = 'rest_crypt_alcove';
    const events = ok(resolveRoom(s5, 'rest'));
    expect(events.some((e) => e.type === 'xp')).toBe(true);
    expect(hero.level).toBe(3);
    // the rested room pays nothing more on the way out
    const before = s5.run!.counters.xpGained;
    ok(resolveRoom(s5, 'leave'));
    expect(s5.run!.counters.xpGained).toBe(before);
  });

  it('#935 (rev-sim #986): an outcome that starts a fight pays no room XP — fled, it pays nothing at all', () => {
    ok(enterDungeon(state, 'ossuary'));
    enter(state, 'event');
    const room = state.run!.room!;
    if (room.detail.type !== 'event') throw new Error('no event');
    // a choice with no check whose every outcome fights: claiming the crypt mason's bone crown
    room.detail.eventId = 'crypt_mason_vault';
    room.used = [];
    const before = state.run!.counters.xpGained;
    const events = ok(resolveRoom(state, 'claim_bone_crown'));
    expect(events.some((e) => e.type === 'xp')).toBe(false);
    expect(state.run!.room!.phase).toBe('combat');
    fight.outcome = 'fled';
    fightToEnd(state);
    fight.outcome = 'victory';
    expect(state.run!.counters.xpGained).toBe(before);
  });

  it('an HP price is paid exactly, torso first, without a deathblow', () => {
    ok(enterDungeon(state, 'ossuary'));
    enter(state, 'shrine');
    const room = state.run!.room!;
    if (room.detail.type !== 'shrine') throw new Error('no shrine');
    room.detail.eventId = 'shrine_bone_saint'; // offer_blood costs 8 HP
    const parts = state.hero!.body.parts;
    parts.torso.hp = 0;
    state.hero!.body.deathsDoor = true;
    parts.head.hp = 2;
    for (const p of ['armL', 'armR', 'legL', 'legR'] as const) parts[p].hp = 2;
    room.prompt = null;
    ok(resolveRoom(state, 'offer_blood'));
    const total = Object.values(parts).reduce((a, p) => a + p.hp, 0);
    expect(total).toBe(2);
    expect(state.run?.status).toBe('room');
  });

  it('keeps HP, essence and scroll slots within the current maxima after every action', () => {
    ok(enterDungeon(state, 'ossuary'));
    const hero = state.hero!;
    hero.body.parts.torso.hp = 999;
    hero.essence = 999;
    hero.inventory.scrolls.push(null, null, null);
    enter(state, 'merchant');
    expect(checkInvariants(state)).toEqual([]);
  });

  it('a concussion in a fight seals the hunter\'s only scroll slot; it unseals when INT recovers (fuzz seed 1)', () => {
    state = newGame({ seed: 1, origin: 'hunter' });
    ok(enterDungeon(state, 'ossuary'));
    const hero = state.hero!;
    expect(hero.inventory.scrolls.length).toBe(1);
    const scroll = createItem('scroll_ember_volley', { rng: state.run!.rng, ids: state.ids }, {});
    hero.inventory.scrolls[0] = scroll;
    enter(state, 'combat');
    const wound = addWound(hero.body, 'concussion', { rng: state.run!.rng, ids: state.ids }, { part: 'head' })!;
    fightToEnd(state);
    expect(statsOf(state).stats.scrollSlots).toBe(0);
    expect(hero.inventory.scrolls).toEqual([scroll]); // kept, sealed
    expect(checkInvariants(state)).toEqual([]);
    // an empty slot beyond the stat is trimmed, a filled one never displaced
    hero.inventory.scrolls.push(null);
    ok(leaveRoom(state));
    expect(hero.inventory.scrolls).toEqual([scroll]);
    healWound(hero.body, wound.id);
    enter(state, 'merchant');
    expect(statsOf(state).stats.scrollSlots).toBe(1);
    expect(hero.inventory.scrolls).toEqual([scroll]); // unsealed
  });

  it('never moves a sealed scroll: holes before it stay, trailing empty slots go', async () => {
    const { syncSealedScrolls } = await import('./hero');
    const c = createItem('scroll_pyre', { rng: { a: 1, b: 2, c: 3, d: 4 }, ids: state.ids }, {});
    const slots: (typeof c | null)[] = [null, null, c, null, null];
    syncSealedScrolls(slots, 1);
    expect(slots).toEqual([null, null, c]);
    syncSealedScrolls(slots, 4);
    expect(slots).toEqual([null, null, c, null]);
    syncSealedScrolls(slots, 0);
    expect(slots).toEqual([null, null, c]);
  });

  it('a refused action settles nothing; a scroll losing its slot is never lost', () => {
    ok(enterDungeon(state, 'ossuary'));
    const hero = state.hero!;
    hero.essence = 999;
    expect(moveTo(state, 'nowhere').ok).toBe(false);
    expect(hero.essence).toBe(999);
    enter(state, 'merchant');
    expect(hero.essence).toBeLessThan(999);
    // a scroll prepared beyond the slot count is never displaced: empty excess slots go, the scroll stays (sealed)
    const scroll = createItem('scroll_pyre', { rng: state.run!.rng, ids: state.ids }, {});
    const slots = hero.inventory.scrolls.length;
    hero.inventory.scrolls.push(null, null, null, scroll);
    ok(resolveRoom(state, 'leave'));
    expect(hero.inventory.scrolls.indexOf(scroll)).toBe(slots + 3);
    expect(hero.inventory.scrolls.length).toBe(slots + 4);
    expect(checkInvariants(state)).toEqual([]);
  });

  it('oils need a weapon to coat and are not spent otherwise', () => {
    ok(enterDungeon(state, 'ossuary'));
    const ctx = { rng: state.run!.rng, ids: state.ids };
    ok(stow(state.hero!, createItem('fire_oil', ctx, { count: 1 })));
    const oil = carriedItems(state.hero!).find((i) => i.baseId === 'fire_oil')!;
    const shield = state.hero!.inventory.equipment.offHand!;
    const before = JSON.stringify(state);
    expect(useItem(state, oil.id, { weaponId: 'missing' })).toMatchObject({ ok: false, reason: 'invalid' });
    expect(useItem(state, oil.id, { weaponId: shield.id })).toMatchObject({ ok: false, reason: 'invalid' });
    expect(JSON.stringify(state)).toBe(before);
    ok(useItem(state, oil.id));
    expect(state.hero!.inventory.equipment.mainHand?.coating?.oil).toBe('fire_oil');
  });

  it('the extraction summary lists only what was found this run, not old gear packed into a found bag', () => {
    ok(enterDungeon(state, 'ossuary'));
    const ctx = { rng: state.run!.rng, ids: state.ids };
    const box = createItem('apothecary_box', ctx, {});
    box.foundThisRun = true;
    box.contents!.items.push({ x: 0, y: 0, item: createItem('bandage', ctx, { count: 2 }) });
    ok(stow(state.hero!, box));
    state.run!.status = 'aftermath';
    ok(extract(state, 'boss'));
    expect(state.lastRun!.items.map((i) => i.baseId)).toEqual(['apothecary_box']);
  });

  it('selling one\'s own kit to the peddler and buying it back does not make it found (rev-sim #642)', () => {
    ok(enterDungeon(state, 'ossuary'));
    const ctx = { rng: state.run!.rng, ids: state.ids };
    ok(stow(state.hero!, createItem('ruby', ctx, {})));
    const ruby = carriedItems(state.hero!).find((i) => i.baseId === 'ruby')!;
    expect(ruby.foundThisRun).toBeUndefined();
    ok(stow(state.hero!, createItem('gold_coins', ctx, { count: 200 })));
    enter(state, 'merchant');
    ok(sell(state, 'peddler', ruby.id));
    const lot = getShopState(state, 'peddler')!.buyback.at(-1)!;
    ok(buy(state, 'peddler', lot.item.id, 1));
    expect(carriedItems(state.hero!).find((i) => i.baseId === 'ruby')?.foundThisRun).toBeUndefined();
    state.run!.status = 'aftermath';
    state.run!.room = null;
    ok(extract(state, 'boss'));
    expect(state.lastRun!.items.some((i) => i.baseId === 'ruby')).toBe(false);
  });

  it('a trauma cure without a name removes a held trauma of that polarity', () => {
    ok(enterDungeon(state, 'ossuary'));
    state.hero!.mind.traumas.push('nyctophobia', 'lucky');
    const env = newEnv('event');
    applyEffects(state, [{ kind: 'trauma', trauma: 'randomNegative', remove: true }], env);
    expect(state.hero!.mind.traumas).toEqual(['lucky']);
    expect(env.events).toContainEqual({ type: 'trauma', trauma: 'nyctophobia', gained: false });
    applyEffects(state, [{ kind: 'trauma', trauma: 'randomNegative', remove: true }], env);
    expect(state.hero!.mind.traumas).toEqual(['lucky']);
  });

  it('uses consumables outside combat: torches add light, a splint needs a fracture', () => {
    ok(enterDungeon(state, 'ossuary'));
    state.run!.light = 40;
    const ctx = { rng: state.run!.rng, ids: state.ids };
    ok(stow(state.hero!, createItem('torch_bundle', ctx, { count: 1 })));
    const torch = carriedItems(state.hero!).find((i) => i.baseId === 'torch_bundle')!;
    const r = ok(useItem(state, torch.id));
    expect(state.run!.light).toBeGreaterThan(40);
    expect(r.some((e) => e.type === 'light')).toBe(true);
    ok(stow(state.hero!, createItem('splint', ctx, { count: 1 })));
    const bandage = carriedItems(state.hero!).find((i) => i.baseId === 'splint')!;
    if (!state.hero!.body.wounds.some((w) => w.type === 'fracture')) expect(useItem(state, bandage.id)).toMatchObject({ ok: false, reason: 'unavailable' });
    expectValid(state);
  });
});

describe.skipIf(!ready)('the Drowned Abbey (ADR 0029)', () => {
  let state: GameState;
  beforeEach(() => {
    fight.outcome = 'victory';
    fight.created = [];
    state = newGame({ seed: 11, origin: 'templar', name: 'Test' });
  });

  /** Walk the run to its boss (every other room a peddler), kill it and stand in the aftermath. */
  function killBoss(s: GameState): RunEvent[] {
    const run = s.run!;
    for (let guard = 0; guard < 40; guard++) {
      const target = availableMoves(run.map, run.position)[0]!;
      const node = getNode(run.map, target);
      if (node.type !== 'boss') node.type = 'merchant';
      ok(moveTo(s, target));
      if (node.type === 'boss') {
        ok(resolveRoom(s, 'fight'));
        const events = fightToEnd(s);
        ok(leaveRoom(s));
        return events;
      }
      ok(leaveRoom(s));
    }
    throw new Error('no boss reached');
  }

  it('opens when the first boss of the Crimson Cathedral dies, not before', () => {
    expect(isDungeonUnlocked(state, 'ossuary')).toBe(true);
    expect(isDungeonUnlocked(state, 'drowned_abbey')).toBe(false);
    ok(enterDungeon(state, 'ossuary'));
    killBoss(state);
    expect(state.village.unlockedDungeons).toEqual(['ossuary', 'crimson_cathedral']);
    expect(isDungeonUnlocked(state, 'drowned_abbey')).toBe(false);
    ok(extract(state, 'boss'));
    ok(returnToVillage(state));
    expect(enterDungeon(state, 'drowned_abbey')).toMatchObject({ ok: false, reason: 'locked' });
    ok(enterDungeon(state, 'crimson_cathedral'));
    const events = killBoss(state);
    expect(state.village.progress.crimson_cathedral).toBe(1);
    expect(state.village.unlockedDungeons).toEqual(['ossuary', 'crimson_cathedral', 'drowned_abbey']);
    expect(events).toContainEqual(expect.objectContaining({ type: 'log', tone: 'boss', text: expect.stringContaining('Drowned Abbey') }));
    ok(extract(state, 'boss'));
    ok(returnToVillage(state));
    const entered = ok(enterDungeon(state, 'drowned_abbey'));
    expect(entered[0]).toEqual({ type: 'runStarted', dungeon: 'drowned_abbey', depth: 1 });
    expectValid(state);
  });

  it('a save made before the abbey existed opens it from its progress alone: no migration', () => {
    // what such a save holds: the Cathedral cleared once, the abbey never listed
    state.village.unlockedDungeons = ['ossuary', 'crimson_cathedral'];
    state.village.progress = { ossuary: 2, crimson_cathedral: 1 };
    expect(isDungeonUnlocked(state, 'drowned_abbey')).toBe(true);
    ok(enterDungeon(state, 'drowned_abbey'));
    expect(state.village.unlockedDungeons).toContain('drowned_abbey');
    expect(state.run?.dungeon).toBe('drowned_abbey');
    expectValid(state);
  });

  it('a flooded room costs light on entry and lays its curse on the fight fought in it; a dry one does neither', () => {
    state.village.progress = { crimson_cathedral: 1 };
    ok(enterDungeon(state, 'drowned_abbey'));
    const flood = getDungeon('drowned_abbey').flood!;
    const run = state.run!;
    expect(roomFlood(run)).toBeNull();
    // the first row is never flooded
    for (const n of run.map.nodes.filter((x) => x.row === 0)) expect(n.flooded).toBeUndefined();
    // dry combat room: the plain decay, no curse
    const first = availableMoves(run.map, run.position)[0]!;
    delete getNode(run.map, first).flooded;
    ok(moveTo(state, first));
    expect(run.light).toBe(100 - 6);
    expect(run.room?.combat?.context.buffs ?? []).toEqual([]);
    fightToEnd(state);
    ok(leaveRoom(state));
    // flooded combat room
    const light = run.light;
    const next = availableMoves(run.map, run.position)[0]!;
    const node = getNode(run.map, next);
    node.type = 'combat';
    node.flooded = true;
    const events = ok(moveTo(state, next));
    expect(roomFlood(run)).toBe(flood);
    expect(run.room?.combat?.context.light).toBe(light - 6 - flood.lightLoss);
    expect(events).toContainEqual({ type: 'log', text: flood.text, tone: 'info' });
    expect(events.filter((e) => e.type === 'light').map((e) => (e.type === 'light' ? e.delta : 0))).toEqual([-6, -flood.lightLoss]);
    const buffs = run.room?.combat?.context.buffs ?? [];
    expect(buffs).toHaveLength(1);
    expect(buffs[0]).toMatchObject({ id: FLOOD_BUFF_ID, name: flood.name, positive: false });
    expect(buffs[0]!.bonus).toEqual(flood.bonus);
    expect(buffs[0]!.bonus).not.toBe(flood.bonus); // a copy: state never shares objects with content
    // the curse belongs to the fight, never to the run
    expect(run.buffs).toEqual([]);
    expect(jsonProblems(state)).toEqual([]);
    fightToEnd(state);
    expectValid(state);
  });

  it('lantern_bearer halves what the flood takes from the torch, as it halves the room\'s own decay', () => {
    state.village.progress = { crimson_cathedral: 1 };
    state.hero!.tree.allocated.push('lantern_bearer');
    ok(enterDungeon(state, 'drowned_abbey'));
    const run = state.run!;
    const id = availableMoves(run.map, run.position)[0]!;
    const node = getNode(run.map, id);
    node.type = 'merchant';
    node.flooded = true;
    // the number the map's tooltip shows is the number the sim charges
    const flood = getDungeon('drowned_abbey').flood!;
    expect(floodLightLoss(state, flood)).toBe(Math.ceil(flood.lightLoss / 2));
    ok(moveTo(state, id));
    expect(run.light).toBe(100 - 3 - floodLightLoss(state, flood));
    const plain = newGame({ seed: 11, origin: 'templar', name: 'Test' });
    expect(floodLightLoss(plain, flood)).toBe(flood.lightLoss);
  });
});

describe.skipIf(!ready)('death debt (contract-4)', () => {
  let state: GameState;
  beforeEach(() => {
    fight.outcome = 'defeat';
    fight.created = [];
    state = newGame({ seed: 21, origin: 'templar' });
  });

  it('bills half of what the Surgeon and the Chapel would charge for the mending, never less than 25', () => {
    ok(enterDungeon(state, 'ossuary'));
    const hero = state.hero!;
    const ctx = { rng: state.run!.rng, ids: state.ids };
    addWound(hero.body, 'mangled', ctx, { part: 'armL' });
    addWound(hero.body, 'fracture', ctx, { part: 'legR' });
    addStress(hero.mind, 150, { stressResist: 0, virtueChance: 0, reason: 'event' }, ctx.rng);
    const stress = hero.mind.stress;
    state.village.gold = 1000;
    enter(state, 'combat');
    fightToEnd(state);
    const treatments = 140 + 60 + (40 + (stress - 50)); // mangled + fracture (WOUND_DEFS) + Chapel for the relieved stress
    expect(state.lastRun?.deathFee).toBe(Math.round(treatments / 2));
    expect(state.lastRun?.feePaid).toBe(Math.round(treatments / 2));
    expect(state.village.gold).toBe(1000 - Math.round(treatments / 2));
    // dying to be mended never beats paying for it: half the price, plus the lost kit and a trauma
    expect(state.lastRun!.deathFee! * 2).toBeGreaterThanOrEqual(treatments - 1);
    expect(state.hero!.mind.traumas.length).toBe(1);
    // the Death's Door recovery is a passing condition, not a wound (contract-7)
    expect(state.lastRun!.wounds).not.toContain('deathsDoorRecovery');
    expect(state.lastRun!.conditions ?? []).toEqual(state.hero!.body.wounds.filter((w) => w.type === 'deathsDoorRecovery').map((w) => w.type));
    expect(checkInvariants(state)).toEqual([]);
  });

  it('R7: he takes half of the Vault, the rest is owed; sales and coins brought home pay half to the debt; prices rise while in debt', () => {
    state.village.gold = 10;
    const price = buyPrice(state, 'market', getShopState(state, 'market')!.offers[0]!.item);
    ok(enterDungeon(state, 'ossuary'));
    enter(state, 'combat');
    const deathEvents = fightToEnd(state);
    // fee 25 (the minimum): half of the 10 banked = 5 paid, 20 owed
    expect(state.lastRun).toMatchObject({ deathFee: 25, feePaid: 5, debtAdded: 20, debt: 20 });
    expect(deathEvents.filter((e) => e.type === 'gold' && (e.reason === 'deathFee' || e.reason === 'debtAdded'))).toEqual([
      { type: 'gold', delta: -5, reason: 'deathFee', debt: 0 },
      { type: 'gold', delta: 20, reason: 'debtAdded', debt: 20 },
    ]);
    expect(state.village).toMatchObject({ gold: 5, debt: 20 });
    ok(returnToVillage(state));
    expect(buyPrice(state, 'market', getShopState(state, 'market')!.offers[0]!.item)).toBeGreaterThan(price);
    // play-astra's debt.mjs, redone: owing 50 with an empty Vault, a sale pays ceil(half) to the debt, the rest is banked
    state.village.debt = 50;
    state.village.gold = 0;
    const gem = createItem('ruby', { rng: { a: 1, b: 2, c: 3, d: 4 }, ids: state.ids }, {});
    ok(stow(state.hero!, gem));
    const r = sell(state, 'market', gem.id);
    if (!r.ok) throw new Error('sale refused');
    const g = r.value.gained;
    expect(g).toBeGreaterThan(1);
    expect(state.village.debt).toBe(50 - Math.ceil(g / 2));
    expect(state.village.gold).toBe(g - Math.ceil(g / 2));
    // an extraction with 40 coins: 20 to the debt, 20 to the Vault
    fight.outcome = 'victory';
    const debt = state.village.debt!;
    const gold = state.village.gold;
    ok(enterDungeon(state, 'ossuary'));
    ok(stow(state.hero!, createItem('gold_coins', { rng: state.run!.rng, ids: state.ids }, { count: 40 })));
    state.run!.status = 'aftermath';
    const events = ok(extract(state, 'boss'));
    expect(state.village.debt).toBe(debt - 20);
    expect(state.village.gold).toBe(gold + 20);
    expect(state.lastRun).toMatchObject({ gold: 20, debtRepaid: 20 });
    expect(events.findIndex((e) => e.type === 'gold' && e.reason === 'debtRepaid')).toBeLessThan(events.findIndex((e) => e.type === 'gold' && e.reason === 'deposited'));
    expect(checkInvariants(state)).toEqual([]);
  });

  it('R7: the debt never exceeds DEBT_CAP — the rest is written off and said so', () => {
    state.village.gold = 0;
    state.village.debt = DEBT_CAP - 10;
    ok(enterDungeon(state, 'ossuary'));
    const ctx = { rng: state.run!.rng, ids: state.ids };
    addWound(state.hero!.body, 'mangled', ctx, { part: 'armL' });
    enter(state, 'combat');
    const events = fightToEnd(state);
    expect(state.village.debt).toBe(DEBT_CAP);
    expect(state.lastRun).toMatchObject({ feePaid: 0, debtAdded: 10, deathFee: 10, debt: DEBT_CAP });
    expect(events.some((e) => e.type === 'log' && /writes off \d+/.test(e.text))).toBe(true);
    // at the cap: a second death adds nothing
    ok(returnToVillage(state));
    ok(enterDungeon(state, 'ossuary'));
    enter(state, 'combat');
    fightToEnd(state);
    expect(state.village.debt).toBe(DEBT_CAP);
    expect(state.lastRun).toMatchObject({ debtAdded: 0, deathFee: 0 });
    expect(checkInvariants(state)).toEqual([]);
  });

  it('R7: an older save owing more than DEBT_CAP is capped at the next settlement (rev-sim #946)', () => {
    // a deposit: cap first, then half of the income repays
    state.village.debt = 600;
    state.village.gold = 0;
    ok(enterDungeon(state, 'ossuary'));
    fight.outcome = 'victory';
    ok(stow(state.hero!, createItem('gold_coins', { rng: state.run!.rng, ids: state.ids }, { count: 10 })));
    state.run!.status = 'aftermath';
    ok(extract(state, 'boss'));
    expect(state.village).toMatchObject({ debt: DEBT_CAP - 5, gold: 5 });
    ok(returnToVillage(state));
    // a death: the events already carry the capped debt
    state.village.debt = 600;
    state.village.gold = 100;
    fight.outcome = 'defeat';
    ok(enterDungeon(state, 'ossuary'));
    enter(state, 'combat');
    const events = fightToEnd(state);
    const fee = events.find((e) => e.type === 'gold' && e.reason === 'deathFee');
    expect(fee).toMatchObject({ delta: -25, debt: DEBT_CAP });
    expect(state.village.debt).toBe(DEBT_CAP);
    expect(state.lastRun).toMatchObject({ feePaid: 25, debtAdded: 0, debt: DEBT_CAP });
  });

  it('R7: a rich hero pays the whole fee when half of his Vault covers it', () => {
    state.village.gold = 400;
    ok(enterDungeon(state, 'ossuary'));
    enter(state, 'combat');
    fightToEnd(state);
    expect(state.lastRun).toMatchObject({ deathFee: 25, feePaid: 25, debtAdded: 0 });
    expect(state.village.gold).toBe(375);
  });
});

describe.skipIf(!ready)('never stranded (R4b, #709)', () => {
  it('a dead-broke hero of each origin can re-enter armed from the burial kit', () => {
    for (const origin of ['templar', 'hunter', 'occultist', 'gravedigger'] as const) {
      fight.outcome = 'defeat';
      const state = newGame({ seed: 41, origin });
      state.village.gold = 0;
      ok(enterDungeon(state, 'ossuary'));
      enter(state, 'combat');
      fightToEnd(state);
      expect(state.run?.status).toBe('dead');
      ok(returnToVillage(state));
      const stash = state.village.stash.items.map((p) => p.item);
      const sword = stash.find((i) => i.baseId === 'rusted_shortsword')!;
      const robe = stash.find((i) => i.baseId === 'tattered_robe')!;
      expect(sword.charity).toBe(true);
      expect(stash.some((i) => i.baseId === 'ration' && i.charity)).toBe(true);
      expect(stash.some((i) => i.baseId === 'torch_bundle' && i.charity)).toBe(true);
      expect(sellPrice(state, 'market', sword)).toBe(1);
      ok(equip(state, sword.id, 'mainHand'));
      ok(equip(state, robe.id, 'chest'));
      expect(state.hero!.inventory.equipment.mainHand?.baseId).toBe('rusted_shortsword');
      ok(enterDungeon(state, 'ossuary'));
      expect(checkInvariants(state)).toEqual([]);
    }
    fight.outcome = 'victory';
  });

  it('R6 (#907): after a death with an empty stash EVERY kit item can be equipped or stowed on the hero', () => {
    for (const origin of ['templar', 'hunter', 'occultist', 'gravedigger'] as const) {
      fight.outcome = 'defeat';
      const state = newGame({ seed: 43, origin });
      state.village.stash.items = [];
      ok(enterDungeon(state, 'ossuary'));
      enter(state, 'combat');
      fightToEnd(state);
      ok(returnToVillage(state));
      const kit = state.village.stash.items.map((p) => p.item).filter((i) => i.charity);
      expect(kit.map((i) => i.baseId).sort()).toEqual(BURIAL_KIT.map(([id]) => id).slice().sort());
      // the containers first (a naked hero has 1×1 pockets), then the rest
      const order = [...kit].sort((a, b) => Number(!baseOf(a).container) - Number(!baseOf(b).container));
      for (const item of order) {
        const res = baseOf(item).slots?.length ? equip(state, item.id) : quickMove(state, item.id);
        expect(res.ok, `${origin}: ${item.baseId}`).toBe(true);
      }
      expect(state.village.stash.items.filter((p) => p.item.charity)).toEqual([]);
      expect(countItems(state.hero!, 'torch_bundle')).toBeGreaterThanOrEqual(1);
      expect(checkInvariants(state)).toEqual([]);
    }
    fight.outcome = 'victory';
  });

  it('a full stash: the kit goes on the naked hero, nothing in the stash is displaced', () => {
    fight.outcome = 'defeat';
    const state = newGame({ seed: 41, origin: 'templar' });
    const ctx = { rng: { a: 1, b: 2, c: 3, d: 4 }, ids: state.ids };
    for (let i = 0; i < 1000; i++) if (!autoPlace(state.village.stash, createItem('onyx', ctx, {})).ok) break;
    const before = state.village.stash.items.map((p) => p.item.id);
    ok(enterDungeon(state, 'ossuary'));
    enter(state, 'combat');
    const events = fightToEnd(state);
    expect(state.village.stash.items.map((p) => p.item.id)).toEqual(before);
    expect(state.hero!.inventory.equipment.mainHand).toMatchObject({ baseId: 'rusted_shortsword', charity: true });
    expect(state.hero!.inventory.equipment.chest).toMatchObject({ baseId: 'tattered_robe', charity: true });
    expect(countItems(state.hero!, 'ration')).toBeGreaterThanOrEqual(1);
    expect(events.some((e) => e.type === 'log' && e.text.includes('stash being full'))).toBe(true);
    fight.outcome = 'victory';
  });
});

describe.skipIf(!ready)('loadout warnings', () => {
  it('no starter kit gets a severe warning on its first expedition', () => {
    for (const origin of ['templar', 'hunter', 'occultist', 'gravedigger'] as const) {
      const severe = loadoutWarnings(newGame({ seed: 3, origin })).filter((w) => w.severe);
      expect(severe, origin).toEqual([]);
    }
  });

  it('flags the dangerous loadouts', () => {
    const state = newGame({ seed: 3, origin: 'templar' });
    state.hero!.inventory.equipment.mainHand = null;
    const ids = loadoutWarnings(state).map((w) => `${w.id}${w.severe ? '!' : ''}`);
    expect(ids).toContain('no_weapon!');
  });

  it('#1059: the rest prompt lists the wounds it cannot mend', () => {
    const state = newGame({ seed: 3, origin: 'templar' });
    ok(enterDungeon(state, 'ossuary'));
    addWound(state.hero!.body, 'mangled', { rng: state.run!.rng, ids: state.ids }, { part: 'legR' });
    enter(state, 'rest');
    const prompt = roomPrompt(state, state.run!.room!);
    expect(prompt?.notes?.some((l) => l.startsWith('Right leg mangled:'))).toBe(true);
  });

  it('#1059: no field surgery kit is a plain warning', () => {
    const state = newGame({ seed: 3, origin: 'templar' });
    const kitless = loadoutWarnings(state).find((w) => w.id === 'no_surgery_kit');
    if (countItems(state.hero!, 'field_surgery_kit') === 0) expect(kitless).toMatchObject({ severe: false, text: expect.stringMatching(/ruined limb/) });
    ok(stow(state.hero!, createItem('field_surgery_kit', { rng: { a: 1, b: 2, c: 3, d: 4 }, ids: state.ids }, {})));
    expect(loadoutWarnings(state).some((w) => w.id === 'no_surgery_kit')).toBe(false);
  });
});
