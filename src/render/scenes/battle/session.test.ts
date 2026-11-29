import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appEvents, game, phase, resetGameForTests } from '../../../app/game';
import { route, setRoute } from '../../../app/router';
import { gameStore } from '../../../app/store';
import { seedRng } from '../../../core/rng';
import type { CreatureId, OriginId } from '../../../data/ids';
import { createCombat, isOver, next } from '../../../sim/combat';
import { genContext, makeHero } from '../../../sim/combat/testkit';
import { emptyGameState, emptyRunCounters, freshHunger } from '../../../sim/defaults';
import type { CombatCommand, CombatEvent, CombatEventType, CombatState, GameState, RunState } from '../../../sim/types';
import { battle } from './session';
import type { Stage } from './session';
import type { Op } from './timeline';
import { fingerprint, viewOf } from './view';

/**
 * sim/run as the battle needs it: `advanceCombat` / `commandCombat` over the real sim/combat, leaving the fight
 * the way the expedition flow does (the fight disappears from the state with its last action), without the rest
 * of the expedition rules — so these tests are about the session, whatever sim/run does around a fight.
 */
const sim = vi.hoisted(() => ({ advances: 0, onAdvance: null as null | (() => void) }));
vi.mock('../../../sim/run', async () => {
  const { NotImplementedError } = await import('../../../core/errors');
  const combat = await import('../../../sim/combat');
  const { seedRng: seed } = await import('../../../core/rng');
  const stubbed = (name: string) => () => {
    throw new NotImplementedError(`sim/run.${name}`);
  };
  return {
    newGame: stubbed('newGame'),
    advanceCombat(state: GameState) {
      sim.advances += 1;
      sim.onAdvance?.();
      const run = state.run;
      const fight = run?.room?.combat;
      if (!run || !run.room || !fight || !state.hero) return { events: [], runEvents: [] };
      const events = combat.isOver(fight) ? [] : combat.next(fight, state.hero, { rng: seed(fight.context.seed), ids: state.ids });
      if (!combat.isOver(fight)) return { events, runEvents: [] };
      const outcome = fight.outcome;
      run.room.combat = null;
      if (outcome === 'fled') {
        run.room = null;
        run.status = 'map';
      } else if (outcome === 'defeat') run.status = 'dead';
      else run.room.phase = 'done';
      return { events, runEvents: [{ type: 'combatEnded', outcome }] };
    },
    commandCombat(state: GameState, cmd: CombatCommand) {
      const fight = state.run?.room?.combat;
      return fight && state.hero ? combat.command(fight, state.hero, cmd) : [];
    },
  };
});

class FakeStage implements Stage {
  ops: { op: Op; instant: boolean }[] = [];
  rebuilds = 0;
  syncs = 0;
  scale = 1;
  timing() {
    return { duration: 600, loop: false, impact: 0.5 };
  }
  run(op: Op, instant: boolean, _view: unknown, batch: readonly CombatEvent[]): void {
    if (op.kind === 'event') expect(batch).toContain(op.event);
    this.ops.push({ op, instant });
  }
  rebuild(): void {
    this.rebuilds += 1;
  }
  sync(): void {
    this.syncs += 1;
  }
  timeScale(): number {
    return this.scale;
  }
  events(): CombatEvent[] {
    return this.ops.flatMap((o) => (o.op.kind === 'event' ? [o.op.event] : []));
  }
}

function fightState(origin: OriginId, enemies: CreatureId[], seed: number, edit?: (s: GameState) => void): GameState {
  const state = emptyGameState(seed);
  // a quick slot for the fire bombs, whatever the kit keeps on its belt: a full belt gives up its LAST slot
  const kit = makeHero(origin).inventory.equipment.belt?.contents;
  const last = kit && kit.items.length >= kit.w * kit.h ? [...kit.items].sort((a, b) => b.y - a.y || b.x - a.x)[0]?.item.baseId : undefined;
  const hero = makeHero(origin, { unbelt: last ? [last] : [], belt: { fire_bomb: 2 } });
  state.hero = hero;
  state.ids = { next: 9000 };
  const encounter = { enemies: enemies.map((id, i) => ({ id, rank: (i + 1) as 1 | 2 | 3 | 4, level: 1 })) };
  const fight = createCombat(hero, encounter, { seed, light: 100, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true }, { rng: seedRng(seed), ids: state.ids });
  const run: RunState = {
    id: 'r1',
    seed,
    rng: seedRng(seed),
    dungeon: 'ossuary',
    depth: 1,
    status: 'room',
    map: { dungeon: 'ossuary', depth: 1, seed, rows: 1, nodes: [], bossId: 'b' },
    position: 'n0',
    room: { nodeId: 'n0', type: 'combat', seed, variant: 0, phase: 'combat', detail: { type: 'combat', encounter, ambush: 'none' }, prompt: null, combat: fight, loot: null, log: [] },
    light: 100,
    hunger: freshHunger(),
    buffs: [],
    counters: emptyRunCounters(),
    seenEvents: [],
  };
  state.run = run;
  edit?.(state);
  return state;
}

/** What the same fight does when nobody watches. */
function headless(state: GameState): CombatEvent[] {
  const copy = structuredClone(state);
  const fight = copy.run!.room!.combat!;
  const out: CombatEvent[] = [];
  for (let n = 0; n < 500 && !isOver(fight); n++) out.push(...next(fight, copy.hero!, { rng: seedRng(fight.context.seed), ids: copy.ids }));
  return out;
}

const STEP = 1000 / 60;
const original = battle.readEscalation;

function enter(state: GameState): FakeStage {
  game.loadState(state);
  expect(route.peek().screen).toBe('battle');
  const stage = new FakeStage();
  battle.attach(stage);
  return stage;
}

/** Step the session until it leaves the battle screen (or `max` steps). */
function play(stage: FakeStage, opts: { max?: number; each?: (step: number) => void } = {}): number {
  let steps = 0;
  while (route.peek().screen === 'battle' && battle.active && steps < (opts.max ?? 400000)) {
    battle.update(STEP);
    opts.each?.(steps);
    steps += 1;
  }
  void stage;
  return steps;
}

const strip = (events: CombatEvent[]): string => JSON.stringify(events.filter((e) => e.type !== 'commandQueued'));

beforeEach(() => {
  battle.detach();
  resetGameForTests();
  sim.advances = 0;
  sim.onAdvance = null;
});

describe('battle session', () => {
  it('plays a whole fight: every event presented once, in order; the screen follows the state at the end', () => {
    const state = fightState('templar', ['skeleton_soldier', 'ghoul'], 11);
    const want = headless(state);
    const stage = enter(state);
    expect(stage.rebuilds).toBe(1);
    expect(battle.view.value?.combatants.length).toBe(3);
    play(stage);
    expect(strip(stage.events())).toBe(strip(want));
    expect(stage.ops.every((o) => !o.instant)).toBe(true);
    expect(stage.ops.filter((o) => o.op.kind === 'end').length).toBe(1);
    // the last picture was held, then the flow moved on
    expect(route.peek().screen).not.toBe('battle');
    expect(phase.peek()).toBe(want.some((e) => e.type === 'combatEnd' && e.outcome === 'victory') ? 'room' : 'death');
    expect(battle.outcome.value).toBe(want.find((e) => e.type === 'combatEnd')?.type === 'combatEnd' ? (want.find((e) => e.type === 'combatEnd') as { outcome: string }).outcome : null);
    expect(battle.log.value.filter((l) => l.tone !== 'system' && !l.tally).map((l) => l.text)).toEqual(want.flatMap((e) => (e.type === 'log' ? [e.text] : [])));
    // every gain of stress is accounted for in the log, with its amount and its source
    const gains = want.flatMap((e) => (e.type === 'stress' && e.delta > 0 ? [e.delta] : []));
    const tallies = battle.log.value.filter((l) => l.tally);
    expect(gains.length).toBeGreaterThan(0);
    expect(tallies.map((l) => l.text.replace(/:.*/, ''))).toEqual(gains.map((d) => `Stress +${d}`));
    for (const l of tallies) expect(l.text).toMatch(/^Stress \+\d+: [a-zA-Z' ]{4,}\.$/);
  });

  it('never asks for the next action while one is playing, and shows the sim state whenever it rests', () => {
    const state = fightState('hunter', ['ghoul', 'bone_rat_swarm', 'crypt_acolyte'], 5);
    const stage = enter(state);
    let presented = 0;
    let resolved = 0;
    let rests = 0;
    const off = appEvents.on('combat', (events) => {
      resolved += events.length;
    });
    sim.onAdvance = () => {
      // everything resolved so far has been shown before more is asked for
      expect(battle.busy.peek()).toBe(false);
      expect(stage.events().length).toBe(presented);
      expect(presented).toBe(resolved);
    };
    play(stage, {
      each: () => {
        presented = stage.events().length;
        const fight = gameStore.get().run?.room?.combat;
        if (!battle.busy.peek() && fight && battle.view.peek()) {
          expect(fingerprint(battle.view.peek()!)).toEqual(fingerprint(viewOf(fight, gameStore.get().hero)));
          rests += 1;
        }
      },
    });
    off();
    expect(sim.advances).toBeGreaterThan(4);
    expect(rests).toBeGreaterThan(4);
  });

  it('speed, frame time, pauses and skips change what is seen, never what happens', () => {
    const state = fightState('occultist', ['skeleton_soldier', 'skeleton_soldier', 'crypt_acolyte'], 8);
    const want = strip(headless(state));
    const variants: ((stage: FakeStage, step: number) => void)[] = [
      () => battle.setSpeed(1),
      () => battle.setSpeed(4),
      (_s, step) => {
        if (step % 7 === 0) battle.skip();
      },
      (_s, step) => {
        if (step % 50 === 10) battle.setPaused(true);
        if (step % 50 === 30) battle.setPaused(false);
        if (step % 90 === 45) battle.setSpeed(([1, 2, 4] as const)[(step / 90) % 3 | 0] ?? 2);
      },
    ];
    for (const variant of variants) {
      battle.detach();
      resetGameForTests();
      const stage = enter(structuredClone(state));
      play(stage, { each: (step) => variant(stage, step) });
      expect(strip(stage.events())).toBe(want);
    }
  });

  it('pause stops the clock and the requests; skip finishes the action on screen', () => {
    const stage = enter(fightState('templar', ['skeleton_soldier', 'skeleton_archer'], 3));
    for (let i = 0; i < 20; i++) battle.update(STEP);
    expect(battle.busy.value).toBe(true);
    battle.setPaused(true);
    const seen = stage.ops.length;
    const asked = sim.advances;
    for (let i = 0; i < 600; i++) expect(battle.update(STEP)).toEqual({ action: 0, fx: 0 });
    expect(stage.ops.length).toBe(seen);
    expect(sim.advances).toBe(asked);
    // skipping works while paused: the rest of the action is applied at once, flagged instant
    expect(battle.skip()).toBe(true);
    expect(battle.busy.value).toBe(false);
    expect(stage.ops.length).toBeGreaterThan(seen);
    expect(stage.ops.slice(seen).every((o) => o.instant)).toBe(true);
    const fight = gameStore.get().run!.room!.combat!;
    expect(fingerprint(battle.view.value!)).toEqual(fingerprint(viewOf(fight, gameStore.get().hero)));
    expect(battle.skip()).toBe(false);
    for (let i = 0; i < 60; i++) battle.update(STEP);
    expect(sim.advances).toBe(asked);
    battle.setPaused(false);
    battle.update(STEP);
    expect(sim.advances).toBe(asked + 1);
  });

  it('speed scales the clock; a hit-stop freezes the action but not the particles', () => {
    const stage = enter(fightState('templar', ['skeleton_soldier'], 2));
    battle.setSpeed(4);
    expect(battle.update(10)).toEqual({ action: 40, fx: 40 });
    stage.scale = 0;
    expect(battle.update(10)).toEqual({ action: 0, fx: 40 });
  });

  it('reports the escalation at rest and says once when the dark loses patience', () => {
    // the rule is sim-combat's (R5); the session only reads it: here from the hero's own turns, early
    const read = (combat: CombatState) => {
      const turns = combat.combatants[0]?.turns ?? 0;
      const steps = Math.max(0, turns - 1);
      return { active: steps > 0, damageBonus: steps / 10, startsAtTurn: 3, heroTurn: turns + 1, regenStopped: steps > 0 };
    };
    battle.readEscalation = read;
    try {
      const stage = enter(fightState('templar', ['grave_knight'], 6));
      battle.setSpeed(4);
      expect(battle.escalation.peek()).toEqual({ active: false, damageBonus: 0, startsAtTurn: 3, heroTurn: 1, regenStopped: false });
      const banners = new Set<number>();
      let last = 0;
      play(stage, {
        max: 60000,
        each: () => {
          const b = battle.banner.peek();
          if (b?.tone === 'dark') banners.add(b.id);
          const e = battle.escalation.peek();
          // it only ever grows, and it is what the sim says of the state shown
          if (e) {
            expect(e.damageBonus).toBeGreaterThanOrEqual(last);
            last = e.damageBonus;
          }
          const snap = battle.snapshot.peek();
          if (snap && e && !snap.combat.outcome) expect(e).toEqual(read(snap.combat));
        },
      });
      expect(last).toBeGreaterThan(0);
      expect(banners.size).toBe(1);

      // a fight picked up when it already runs: the tag is there, the announcement is not repeated
      battle.detach();
      resetGameForTests();
      battle.readEscalation = () => ({ active: true, damageBonus: 0.4, startsAtTurn: 20, heroTurn: 23, regenStopped: true });
      enter(fightState('templar', ['skeleton_soldier'], 2));
      expect(battle.escalation.peek()?.damageBonus).toBe(0.4);
      expect(battle.banner.peek()).toBeNull();
    } finally {
      battle.readEscalation = original;
    }
  });

  it('the presented turn never runs backwards: across pauses, skips, orders and failed flights', () => {
    const stage = enter(fightState('templar', ['mimic'], 5));
    battle.setSpeed(4);
    let last = 0;
    let step = 0;
    const seen = new Set<number>();
    const look = (what: string): void => {
      const turn = battle.view.peek()?.turn ?? last;
      expect(turn, `${what} at step ${step}`).toBeGreaterThanOrEqual(last);
      // what is shown is never ahead of the sim either
      const live = gameStore.get().run?.room?.combat?.turn;
      if (live !== undefined) expect(turn).toBeLessThanOrEqual(live);
      last = turn;
      seen.add(turn);
    };
    play(stage, {
      max: 40000,
      each: (n) => {
        step = n;
        look('playing');
        if (n % 97 === 40) {
          battle.setPaused(true);
          look('paused');
          if (n % 2 === 0) battle.skip();
          look('skipped');
          battle.command({ kind: 'flee' });
          look('flee ordered');
          for (let i = 0; i < 5; i++) battle.update(STEP);
          look('still paused');
          battle.setPaused(false);
        }
      },
    });
    expect(stage.events().some((e) => e.type === 'turnSkipped' && e.reason === 'fleeFailed')).toBe(true);
    expect(last).toBeGreaterThan(8);
    // every action was shown under its own number
    for (let turn = 1; turn <= last; turn++) expect(seen.has(turn), `turn ${turn} was shown`).toBe(true);
  });

  it('waits while another screen covers the battle', () => {
    const stage = enter(fightState('templar', ['skeleton_soldier', 'ghoul'], 4));
    for (let i = 0; i < 30; i++) battle.update(STEP);
    const seen = stage.ops.length;
    const asked = sim.advances;
    setRoute('character', { tab: 'tactics' });
    for (let i = 0; i < 600; i++) battle.update(STEP);
    expect(stage.ops.length).toBe(seen);
    expect(sim.advances).toBe(asked);
    setRoute('battle');
    for (let i = 0; i < 600; i++) battle.update(STEP);
    expect(stage.ops.length).toBeGreaterThan(seen);
  });

  it('commands go to the sim: queued ones show at once, refused ones are reported', () => {
    const stage = enter(fightState('templar', ['grave_knight'], 6));
    const slot = gameStore.get().hero!.inventory.equipment.belt!.contents!.items.find((p) => p.item.baseId === 'fire_bomb')!.x;
    expect(battle.command({ kind: 'useBeltItem', slot })).toBe(true);
    expect(battle.queue.value).toEqual([{ kind: 'useBeltItem', slot }]);
    expect(gameStore.get().run!.room!.combat!.queue).toEqual([{ kind: 'useBeltItem', slot }]);
    expect(battle.command({ kind: 'cancel' })).toBe(true);
    expect(battle.queue.value).toEqual([]);
    expect(battle.command({ kind: 'useBeltItem', slot: 99 })).toBe(false);
    expect(battle.log.value.some((l) => l.tone === 'system' && /Not now/.test(l.text))).toBe(true);
    // the item is used on the hero's next turn and the belt counts down when that is SHOWN
    expect(battle.command({ kind: 'useBeltItem', slot })).toBe(true);
    const id = gameStore.get().hero!.inventory.equipment.belt!.contents!.items.find((p) => p.x === slot)!.item.id;
    let counted = false;
    play(stage, {
      max: 20000,
      each: () => {
        if (battle.spent.peek()[id] === 1) counted = true;
      },
    });
    expect(stage.events().some((e) => e.type === 'itemUsed' && e.baseId === 'fire_bomb')).toBe(true);
    expect(counted).toBe(true);
  });

  it('orders given while an action is being shown survive its end (pause, queue, skip; cancel in mid-animation)', () => {
    const stage = enter(fightState('templar', ['grave_knight'], 6));
    const slot = gameStore.get().hero!.inventory.equipment.belt!.contents!.items.find((p) => p.item.baseId === 'fire_bomb')!.x;
    // an enemy's action is on screen (the hero's own turn would consume the order at once)
    let guard = 0;
    while (guard++ < 20000 && !(battle.busy.peek() && battle.view.peek()?.active && battle.view.peek()?.active !== 'hero')) battle.update(STEP);
    expect(battle.busy.value).toBe(true);
    battle.setPaused(true);
    expect(battle.command({ kind: 'useBeltItem', slot })).toBe(true);
    expect(battle.queue.value).toEqual([{ kind: 'useBeltItem', slot }]);
    expect(battle.skip()).toBe(true);
    // the action's own snapshot predates the order: the HUD must still show it, and the sim still holds it
    expect(gameStore.get().run!.room!.combat!.queue).toEqual([{ kind: 'useBeltItem', slot }]);
    expect(battle.queue.value).toEqual([{ kind: 'useBeltItem', slot }]);
    expect(battle.snapshot.value?.combat.queue).toEqual([{ kind: 'useBeltItem', slot }]);
    // withdrawn in the middle of the next animation: it does not come back when that one ends
    battle.setPaused(false);
    guard = 0;
    while (guard++ < 20000 && !(battle.busy.peek() && battle.view.peek()?.active && battle.view.peek()?.active !== 'hero')) {
      battle.update(STEP);
      if (!gameStore.get().run?.room?.combat?.queue.length) break;
    }
    if (gameStore.get().run?.room?.combat?.queue.length) {
      expect(battle.command({ kind: 'cancel' })).toBe(true);
      expect(battle.queue.value).toEqual([]);
      battle.skip();
      expect(battle.queue.value).toEqual([]);
      expect(battle.snapshot.value?.combat.queue).toEqual([]);
    }
    // new tactics given at rest are what the HUD reads at once
    battle.setPaused(true);
    battle.skip();
    const rules = gameStore.get().hero!.tactics.slice(0, 2);
    expect(battle.command({ kind: 'setTactics', tactics: rules })).toBe(true);
    expect(battle.snapshot.value?.combat.tactics.length).toBe(2);
    void stage;
  });

  it('a command after the last blow is refused, not silently accepted', () => {
    const stage = enter(fightState('templar', ['skeleton_soldier'], 2));
    battle.setSpeed(4);
    let guard = 0;
    while (guard++ < 400000 && gameStore.get().run?.room?.combat) battle.update(STEP);
    // the store has no fight any more; its last action is still being shown
    expect(gameStore.get().run?.room?.combat ?? null).toBeNull();
    expect(route.peek().screen).toBe('battle');
    expect(battle.command({ kind: 'flee' })).toBe(false);
    play(stage);
    expect(route.peek().screen).not.toBe('battle');
  });

  it('pauseAfter freezes the fight a moment after an event is shown', () => {
    const state = fightState('templar', ['skeleton_soldier', 'ghoul'], 11);
    const stage = enter(state);
    battle.pauseAfter('damage', 80);
    let steps = 0;
    while (!battle.paused.peek() && steps++ < 20000) battle.update(STEP);
    expect(battle.paused.value).toBe(true);
    const types = stage.events().map((e) => e.type);
    expect(types.filter((t: CombatEventType) => t === 'damage').length).toBe(1);
    expect(battle.busy.value).toBe(true);
  });

  it('pauseAfter also catches a late, rare event (a boss changing form)', () => {
    let state: GameState | null = null;
    for (let seed = 1; seed < 40 && !state; seed++) {
      const candidate = fightState('hunter', ['bone_warden'], seed);
      if (headless(candidate).some((e) => e.type === 'phaseChange')) state = candidate;
    }
    expect(state).not.toBeNull();
    const stage = enter(state!);
    battle.setSpeed(4);
    battle.pauseAfter('damage', 60);
    let steps = 0;
    while (!battle.paused.peek() && steps++ < 20000) battle.update(STEP);
    battle.togglePause();
    battle.pauseAfter('phaseChange', 500);
    steps = 0;
    while (!battle.paused.peek() && route.peek().screen === 'battle' && steps++ < 200000) battle.update(STEP);
    expect(battle.paused.value).toBe(true);
    expect(stage.events().filter((e) => e.type === 'phaseChange').length).toBe(1);
    expect(battle.view.value?.combatants[1]?.phase).toBe(0);
  });

  it('a fight picked up in the middle waits paused and shows the saved state', () => {
    const state = fightState('templar', ['skeleton_soldier', 'ghoul'], 11);
    const fight = state.run!.room!.combat!;
    const ctx = genContext(11);
    for (let i = 0; i < 6; i++) next(fight, state.hero!, { rng: ctx.rng, ids: state.ids });
    expect(fight.started).toBe(true);
    const stage = enter(state);
    expect(battle.paused.value).toBe(true);
    expect(battle.view.value?.turn).toBe(fight.turn);
    expect(fingerprint(battle.view.value!)).toEqual(fingerprint(viewOf(fight, state.hero)));
    expect(battle.log.value.map((l) => l.text)).toEqual(['The fight goes on.']);
    for (let i = 0; i < 120; i++) battle.update(STEP);
    expect(sim.advances).toBe(0);
    battle.setPaused(false);
    play(stage);
    expect(route.peek().screen).not.toBe('battle');
  });

  it('a state loaded while the battle is on screen starts over with that fight', () => {
    const stage = enter(fightState('templar', ['skeleton_soldier'], 2));
    for (let i = 0; i < 40; i++) battle.update(STEP);
    game.loadState(fightState('hunter', ['ghoul', 'ghoul', 'ghoul'], 3));
    expect(stage.rebuilds).toBe(2);
    expect(battle.view.value?.combatants.length).toBe(4);
    expect(battle.busy.value).toBe(false);
  });
});
