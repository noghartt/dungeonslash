import { describe, expect, it } from 'vitest';
import { SCREENS } from '../data/ids';
import { blankHero, emptyGameState, emptyGrid, emptyRunCounters, freshHunger } from '../sim/defaults';
import { seedRng } from '../core/rng';
import type { GameState, RunState } from '../sim/types';
import {
  FLOW, FLOW_EVENTS, FLOW_PHASES, PHASE_SCREEN, SIDE_SCREENS, VILLAGE_SHOPS, canOpenSide, isSideScreen, phaseOfScreen,
  phaseOfState, routeParams, screenAllowed, transition,
} from './flow';
import type { FlowEvent, FlowPhase } from './flow';

function withRun(status: RunState['status'], roomPhase?: 'prompt' | 'combat' | 'loot' | 'done'): GameState {
  const state = emptyGameState(1);
  state.hero = blankHero();
  state.run = {
    id: 'r1', seed: 1, rng: seedRng(1), dungeon: 'ossuary', depth: 1, status,
    map: { dungeon: 'ossuary', depth: 1, seed: 1, rows: 1, nodes: [], bossId: 'b' },
    position: null,
    room: roomPhase
      ? { nodeId: 'n', type: 'rest', seed: 1, variant: 0, phase: roomPhase, detail: { type: 'rest', eventId: 'rest', rested: false }, prompt: null, combat: null, loot: emptyGrid('loot', 4, 4), log: [] }
      : null,
    light: 100, hunger: freshHunger(), buffs: [], counters: emptyRunCounters(), seenEvents: [],
  };
  return state;
}

describe('flow machine', () => {
  it('walks the core loop of the GDD', () => {
    const walk = (start: FlowPhase, events: FlowEvent[]): FlowPhase[] => {
      const seen: FlowPhase[] = [];
      let phase = start;
      for (const e of events) {
        const next = transition(phase, e);
        expect(next, `${phase} --${e}-->`).not.toBeNull();
        phase = next as FlowPhase;
        seen.push(phase);
      }
      return seen;
    };
    expect(
      walk('title', ['newGame', 'openGate', 'enterDungeon', 'enterRoom', 'startBattle', 'battleWon', 'roomDone', 'startBattle', 'bossDefeated', 'descend', 'enterRoom', 'extract', 'returnToVillage']),
    ).toEqual(['village', 'gate', 'map', 'room', 'battle', 'room', 'map', 'battle', 'aftermath', 'map', 'room', 'extraction', 'village']);
    expect(walk('battle', ['die', 'returnToVillage'])).toEqual(['death', 'village']);
    expect(walk('aftermath', ['extract', 'returnToVillage'])).toEqual(['extraction', 'village']);
  });

  it('rejects illegal moves', () => {
    expect(transition('title', 'enterDungeon')).toBeNull();
    expect(transition('village', 'startBattle')).toBeNull();
    expect(transition('battle', 'openGate')).toBeNull();
    expect(transition('death', 'descend')).toBeNull();
    expect(transition('map', 'descend')).toBeNull(); // only after a boss
  });

  it('every phase is reachable from the title and can get back to the village', () => {
    const reach = (from: FlowPhase): Set<FlowPhase> => {
      const seen = new Set<FlowPhase>([from]);
      const queue = [from];
      while (queue.length) {
        const p = queue.pop() as FlowPhase;
        for (const next of Object.values(FLOW[p])) {
          if (!seen.has(next)) {
            seen.add(next);
            queue.push(next);
          }
        }
      }
      return seen;
    };
    expect([...reach('title')].sort()).toEqual([...FLOW_PHASES].sort());
    for (const p of FLOW_PHASES) expect(reach(p).has('village'), p).toBe(true);
    for (const p of FLOW_PHASES) for (const e of Object.keys(FLOW[p])) expect(FLOW_EVENTS).toContain(e);
  });

  it('maps phases and screens both ways and covers every GDD screen', () => {
    for (const p of FLOW_PHASES) expect(phaseOfScreen(PHASE_SCREEN[p])).toBe(p);
    const flowScreens = FLOW_PHASES.map((p) => PHASE_SCREEN[p]);
    expect([...flowScreens, ...SIDE_SCREENS].sort()).toEqual([...SCREENS].sort());
    expect(isSideScreen('tree')).toBe(true);
    expect(isSideScreen('battle')).toBe(false);
    expect(phaseOfScreen('stash')).toBeNull();
  });

  it('resumes a state in the right phase', () => {
    expect(phaseOfState(emptyGameState())).toBe('title');
    const village = emptyGameState();
    village.hero = blankHero();
    expect(phaseOfState(village)).toBe('village');
    expect(phaseOfState(withRun('map'))).toBe('map');
    expect(phaseOfState(withRun('room', 'prompt'))).toBe('room');
    expect(phaseOfState(withRun('room', 'loot'))).toBe('room');
    expect(phaseOfState(withRun('room', 'combat'))).toBe('battle');
    expect(phaseOfState(withRun('aftermath'))).toBe('aftermath');
    expect(phaseOfState(withRun('dead'))).toBe('death');
    expect(phaseOfState(withRun('extracted'))).toBe('extraction');
  });

  it('guards screens by state', () => {
    const none = emptyGameState();
    expect(screenAllowed('title', none, 'title', true)).toBe(true);
    expect(screenAllowed('settings', none, 'title', true)).toBe(true);
    expect(screenAllowed('village', none, 'title', true)).toBe(false);
    expect(screenAllowed('battle', none, 'title', false)).toBe(false);

    const village = emptyGameState();
    village.hero = blankHero();
    expect(screenAllowed('village', village, 'village', true)).toBe(true);
    expect(screenAllowed('dungeon_select', village, 'village', true)).toBe(true);
    expect(screenAllowed('battle', village, 'village', true)).toBe(false);
    expect(screenAllowed('battle', village, 'village', false)).toBe(true); // skeleton walk while the sim is stubbed
    expect(screenAllowed('stash', village, 'village', true)).toBe(true);
    expect(screenAllowed('shop', village, 'village', true)).toBe(true);

    const fight = withRun('room', 'combat');
    expect(screenAllowed('battle', fight, 'battle', true)).toBe(true);
    expect(screenAllowed('room', fight, 'battle', true)).toBe(false);
    expect(screenAllowed('village', fight, 'battle', true)).toBe(false);
    expect(screenAllowed('stash', fight, 'battle', true)).toBe(false);
    expect(screenAllowed('character', fight, 'battle', true)).toBe(true);
    expect(screenAllowed('level_map', withRun('map'), 'map', true)).toBe(true);
  });

  it('side screens open only where they make sense', () => {
    expect(canOpenSide('settings', 'title')).toBe(true);
    expect(canOpenSide('character', 'title')).toBe(false);
    expect(canOpenSide('tree', 'map')).toBe(true);
    expect(canOpenSide('stash', 'map')).toBe(false);
    expect(canOpenSide('stash', 'gate')).toBe(true);
    expect(canOpenSide('shop', 'room')).toBe(true); // no state given (skeleton): any room may be the merchant
    expect(canOpenSide('shop', 'battle')).toBe(false);
    expect(canOpenSide('shop', 'gate')).toBe(false);

    // with a state, the shop opens in a dungeon only inside a merchant room (the peddler)
    const rest = withRun('room', 'prompt');
    expect(canOpenSide('shop', 'room', rest)).toBe(false);
    expect(screenAllowed('shop', rest, 'room', true)).toBe(false);
    expect(screenAllowed('shop', rest, 'room', false)).toBe(true); // skeleton walk
    const merchant = withRun('room', 'prompt');
    merchant.run!.room!.type = 'merchant';
    expect(canOpenSide('shop', 'room', merchant)).toBe(true);
    expect(screenAllowed('shop', merchant, 'room', true)).toBe(true);
    const village = emptyGameState();
    village.hero = blankHero();
    expect(canOpenSide('shop', 'village', village)).toBe(true);
    expect(canOpenSide('character', 'death')).toBe(false);
  });

  it('corrects shop params to what the state allows (play-astra bug 5)', () => {
    const village = emptyGameState();
    village.hero = blankHero();
    expect(VILLAGE_SHOPS).not.toContain('peddler');
    expect(VILLAGE_SHOPS).toEqual(expect.arrayContaining(['market', 'smithy', 'apothecary', 'scriptorium', 'chapel', 'surgeon', 'vault']));
    // in the village: village shops only
    expect(routeParams('shop', { building: 'chapel' }, village)).toEqual({ building: 'chapel' });
    expect(routeParams('shop', { building: 'peddler' }, village)).toEqual({ building: 'market' });
    expect(routeParams('shop', { building: 'gate' }, village)).toEqual({ building: 'market' });
    expect(routeParams('shop', {}, village)).toEqual({ building: 'market' });
    expect(routeParams('shop', { building: 'smithy', tab: 'sell' }, village)).toEqual({ building: 'smithy', tab: 'sell' });
    // in a run: the peddler and nothing else, whatever the link says
    const merchant = withRun('room', 'prompt');
    merchant.run!.room!.type = 'merchant';
    expect(routeParams('shop', { building: 'market' }, merchant)).toEqual({ building: 'peddler' });
    expect(routeParams('shop', { building: 'chapel', side: 'vault' }, merchant)).toEqual({ building: 'peddler' });
    expect(routeParams('shop', {}, merchant)).toEqual({ building: 'peddler' });
    // other screens keep their params (a copy)
    const params = { tab: 'tactics' };
    expect(routeParams('character', params, village)).toEqual(params);
    expect(routeParams('character', params, village)).not.toBe(params);
  });
});

