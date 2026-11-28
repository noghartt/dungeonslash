/**
 * The protocol of ADR 0004: createCombat → next()* → combatEnd; one turn per call; same seed + commands ⇒ same
 * fight; state is plain JSON and a fight resumed from a save continues identically; the Hero mirrors the fight.
 */
import { describe, expect, it } from 'vitest';
import { seedRng } from '../../core/rng';
import { BODY_PARTS, ORIGINS } from '../../data/ids';
import { getEncounter, instantiateEncounter } from '../../data/enemies';
import { totalHp, validateBody } from '../body';
import { ATB_GAUGE_MAX, HERO_COMBATANT_ID } from '../types';
import type { CombatContext, CombatEvent, CombatState, Hero } from '../types';
import { command, createCombat, createEngine, fightLight, heroCombatant, isOver, livingEnemies, next, previewTurnOrder, simulateFight } from './index';
import { encounterOf, eventsOf, makeHero, sharedReferences, startFight } from './testkit';

describe('combat protocol', () => {
  it('createCombat builds a serializable state and never touches ctx.rng', () => {
    const hero = makeHero('templar');
    const rng = seedRng(42);
    const before = { ...rng };
    const ids = { next: 10 };
    const state = createCombat(hero, encounterOf(['skeleton_soldier', 'skeleton_archer']), { seed: 7, light: 80, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true }, { rng, ids });
    expect(rng).toEqual(before);
    expect(ids.next).toBeGreaterThan(10);
    expect(state.started).toBe(false);
    expect(state.outcome).toBeNull();
    // The fight's own stream comes from the context seed alone (the starting gauges have already drawn from it).
    const again = createCombat(makeHero('templar'), encounterOf(['skeleton_soldier', 'skeleton_archer']), { ...state.context }, { rng: seedRng(1), ids: { next: 10 } });
    expect(again.rng).toEqual(state.rng);
    expect(again.combatants.map((c) => c.gauge)).toEqual(state.combatants.map((c) => c.gauge));
    expect(state.rng).not.toEqual(seedRng(7));
    for (const e of livingEnemies(state)) expect(e.intent?.targets).toEqual([HERO_COMBATANT_ID]);
    expect(state.combatants[0]?.id).toBe(HERO_COMBATANT_ID);
    expect(state.combatants.map((c) => c.rank)).toEqual([1, 1, 2]);
    expect(state.light).toBe(80);
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
    const h = heroCombatant(state);
    expect(h.parts.map((p) => p.id)).toEqual([...BODY_PARTS]);
    expect(h.hp).toBe(totalHp(hero.body));
    expect(h.maxHp).toBe(h.parts.reduce((n, p) => n + p.maxHp, 0));
    for (const c of state.combatants) {
      expect(c.gauge).toBeGreaterThan(0);
      expect(c.gauge).toBeLessThan(ATB_GAUGE_MAX);
      expect(c.hp).toBe(c.parts.reduce((n, p) => n + p.hp, 0));
    }
    expect(livingEnemies(state).map((c) => c.defId)).toEqual(['skeleton_soldier', 'skeleton_archer']);
  });

  it('next() resolves exactly one turn; the first call opens the fight; the last one ends it', () => {
    const t = startFight('templar', ['skeleton_soldier', 'skeleton_soldier'], { seed: 3 });
    const first = t.step();
    expect(first[0]?.type).toBe('combatStart');
    expect(eventsOf(first, 'turnStart')).toHaveLength(1);
    // Both enemies announce their first move; if one of them acted in this call it announced its next one too.
    const acted = eventsOf(first, 'turnStart')[0]?.actor;
    expect(eventsOf(first, 'intent').length).toBeGreaterThanOrEqual(acted === HERO_COMBATANT_ID ? 2 : 3);
    for (const e of t.enemies) expect(e.intent !== undefined).toBe(e.alive);
    let calls = 1;
    let last: CombatEvent[] = first;
    while (!isOver(t.state)) {
      last = t.step();
      calls += 1;
      expect(eventsOf(last, 'turnStart')).toHaveLength(1);
      expect(eventsOf(last, 'combatStart')).toHaveLength(0);
      expect(t.ctx.rng).toEqual(seedRng(999)); // the caller's rng is never advanced
    }
    expect(t.state.turn).toBe(calls);
    const end = last[last.length - 1];
    expect(end?.type).toBe('combatEnd');
    if (end?.type === 'combatEnd') {
      expect(end.result).toEqual(t.state.result);
      expect(end.outcome).toBe(t.state.outcome);
      expect(end.result.turns).toBe(calls);
    }
    expect(t.step()).toEqual([]);
    expect(command(t.state, t.hero, { kind: 'flee' })[0]?.type).toBe('commandRejected');
  });

  it('same seed ⇒ identical events and hero; another seed ⇒ another fight', () => {
    for (const origin of ORIGINS) {
      const hero = makeHero(origin);
      const enc = instantiateEncounter(getEncounter('oss_patrol'), 1);
      const a = simulateFight(hero, enc, 1234, { keepEvents: true });
      const b = simulateFight(hero, enc, 1234, { keepEvents: true });
      expect(b.events).toEqual(a.events);
      expect(b.hero).toEqual(a.hero);
      expect(b.result).toEqual(a.result);
      const c = simulateFight(hero, enc, 1235, { keepEvents: true });
      expect(c.events).not.toEqual(a.events);
    }
  });

  it('simulateFight works on a copy and reports the fight', () => {
    const hero = makeHero('hunter');
    const snapshot = structuredClone(hero);
    const r = simulateFight(hero, encounterOf(['ghoul', 'bone_rat_swarm']), 5, { keepEvents: true });
    expect(hero).toEqual(snapshot);
    expect(r.hero).not.toBe(hero);
    expect(r.turns).toBe(r.result.turns);
    expect(r.outcome).toBe(r.result.outcome);
    expect(r.events?.[0]?.type).toBe('combatStart');
    expect(r.events?.[r.events.length - 1]?.type).toBe('combatEnd');
    expect(simulateFight(hero, encounterOf(['ghoul']), 5).events).toBeUndefined();
    if (r.outcome === 'victory') {
      expect(r.result.kills.sort()).toEqual(['bone_rat_swarm', 'ghoul']);
      expect(r.result.xp).toBeGreaterThan(0);
    }
  });

  it('maxTurns turns a stalemate into a defeat', () => {
    const r = simulateFight(makeHero('templar'), encounterOf(['grave_knight']), 9, { maxTurns: 3, keepEvents: true });
    expect(r.turns).toBe(3);
    expect(r.outcome).toBe('defeat');
    expect(r.events?.[r.events.length - 1]?.type).toBe('combatEnd');
  });

  it('a fight saved in the middle resumes exactly (JSON round trip of state and hero after every step)', () => {
    for (const [origin, creatures] of [
      ['occultist', ['skeleton_soldier', 'crypt_acolyte', 'bone_rat_swarm']],
      ['templar', ['grave_knight']],
      ['hunter', ['ghoul', 'ghoul']],
    ] as const) {
      const straight = startFight(origin, creatures, { seed: 77 });
      const expected = straight.run();
      let state: CombatState = startFight(origin, creatures, { seed: 77 }).state;
      let hero: Hero = makeHero(origin);
      const ctx = { rng: seedRng(999), ids: { next: 5000 } };
      state = createCombat(hero, encounterOf(creatures), { seed: 77, light: 100, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true }, ctx);
      const got: CombatEvent[] = [];
      while (!isOver(state)) {
        for (const e of next(state, hero, ctx)) got.push(e);
        state = JSON.parse(JSON.stringify(state)) as CombatState;
        hero = JSON.parse(JSON.stringify(hero)) as Hero;
      }
      expect(got).toEqual(expected);
      expect(hero).toEqual(straight.hero);
    }
  });

  it('holds no object twice: nothing shared inside the state, with the Hero, or with what the caller passed in', () => {
    for (const origin of ORIGINS) {
      const hero = makeHero(origin, { level: 5 });
      // What computeStats hands out does share objects between entries, and content shares a bonus between
      // buffs; the state must not keep them that way, nor keep what the caller passed in.
      const bonus = { modifiers: [{ target: 'accuracy' as const, kind: 'flat' as const, value: 5 }] };
      const context: CombatContext = {
        seed: 3,
        light: 60,
        dungeon: 'ossuary',
        depth: 1,
        roomType: 'combat',
        ambush: 'none',
        canFlee: true,
        buffs: [
          { id: 'b1', name: 'Blessing', bonus, fightsLeft: 2, positive: true },
          { id: 'b2', name: 'Blessing again', bonus, fightsLeft: 1, positive: true },
        ],
      };
      const encounter = instantiateEncounter(getEncounter('oss_tended_dead'), 2);
      const ctx = { rng: seedRng(1), ids: { next: 100 } };
      const state = createCombat(hero, encounter, context, ctx);
      expect(state.context.buffs).toEqual(context.buffs);
      expect(state.context.buffs).not.toBe(context.buffs);
      const world = (): unknown => ({ state, hero, encounter });
      expect(sharedReferences(world())).toEqual([]);
      // The walk does see sharing where there is some (the caller's two buffs), and none of it reaches the state.
      expect(sharedReferences({ state, buffs: context.buffs })).toEqual(['$.buffs[1].bonus: shared with $.buffs[0].bonus']);
      for (let i = 0; i < 400 && !isOver(state); i++) {
        next(state, hero, ctx);
        expect(sharedReferences(world())).toEqual([]);
      }
      // So a save taken at any point is the same fight: the round trip changes nothing a walk can see.
      expect(JSON.parse(JSON.stringify(state))).toEqual(state);
    }
  });

  it('fightLight: the fight is fought at the torch plus the hero\'s light bonus, and the band follows that', () => {
    const digger = makeHero('gravedigger'); // carries a lantern
    const t = startFight(digger, ['skeleton_soldier'], { context: { light: 17 } });
    const l = fightLight(t.state);
    expect(l.raw).toBe(17);
    expect(l.bonus).toBeGreaterThan(0);
    expect(l.effective).toBe(Math.min(100, 17 + l.bonus));
    expect(l.band).not.toBe(fightLight(startFight('templar', ['skeleton_soldier'], { context: { light: 17 } }).state).band);
    expect(fightLight(startFight('templar', ['skeleton_soldier'], { context: { light: 17 } }).state)).toEqual({ raw: 17, bonus: 0, effective: 17, band: 'dark' });
  });

  it('keeps the Hero a mirror of the hero combatant after every step', () => {
    const t = startFight('gravedigger', ['ghoul', 'skeleton_archer', 'bone_rat_swarm'], { seed: 11 });
    while (!isOver(t.state)) {
      t.step();
      const c = heroCombatant(t.state);
      for (const p of c.parts) {
        const bp = t.hero.body.parts[p.id as (typeof BODY_PARTS)[number]];
        expect(p.hp).toBe(bp.hp);
        expect(p.condition).toBe(bp.condition);
        expect(p.hp).toBeLessThanOrEqual(p.maxHp);
      }
      expect(c.eyes).toEqual(t.hero.body.eyes);
      expect(c.deathsDoor).toBe(t.hero.body.deathsDoor);
      expect(c.stress).toBe(t.hero.mind.stress);
      expect(c.essence).toBe(t.hero.essence);
      expect(c.hp).toBe(totalHp(t.hero.body));
      expect(validateBody(t.hero.body)).toEqual([]);
      expect(t.hero.statuses.every((s) => s.status === 'bleed' || s.status === 'blight')).toBe(true);
      for (const s of t.hero.statuses) expect(c.statuses.some((x) => x.status === s.status)).toBe(true);
    }
  });

  it('previewTurnOrder predicts who acts next and leaves the state alone', () => {
    const t = startFight('hunter', ['skeleton_soldier', 'bone_rat_swarm', 'skeleton_archer'], { seed: 21 });
    for (let i = 0; i < 12 && !isOver(t.state); i++) {
      const snapshot = JSON.stringify(t.state);
      const order = previewTurnOrder(t.state, 6);
      expect(JSON.stringify(t.state)).toBe(snapshot);
      expect(order).toHaveLength(6);
      const events = t.step();
      expect(eventsOf(events, 'turnStart')[0]?.actor).toBe(order[0]);
    }
    expect(previewTurnOrder(t.state, 0)).toEqual([]);
  });

  it('faster combatants act more often', () => {
    const t = startFight('templar', ['bone_rat_swarm', 'grave_knight'], { seed: 2 });
    const order = previewTurnOrder(t.state, 60);
    const rat = t.enemies[0]!.id;
    const knight = t.enemies[1]!.id;
    const count = (id: string): number => order.filter((x) => x === id).length;
    expect(count(rat)).toBeGreaterThan(count(knight));
    expect(count(rat)).toBeGreaterThan(count(HERO_COMBATANT_ID));
  });

  it('createEngine is the object form of the same functions', () => {
    const t = startFight('templar', ['bone_rat_swarm'], { seed: 4 });
    const engine = createEngine(t.state, t.hero, t.ctx);
    expect(engine.state).toBe(t.state);
    expect(engine.isOver()).toBe(false);
    expect(engine.command({ kind: 'cancel' })[0]?.type).toBe('commandQueued');
    let guard = 0;
    while (!engine.isOver() && guard++ < 500) engine.next();
    expect(engine.isOver()).toBe(true);
    expect(engine.next()).toEqual([]);
  });
});
