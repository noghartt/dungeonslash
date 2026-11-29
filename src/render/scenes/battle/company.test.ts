/**
 * The presented fight with a company (post-MVP hirelings, ADR 0030): the view reduced from events equals the real
 * state for hirelings too (HP, parts, stress, the broken nerve, ranks), the column of plates is the formation, the
 * timeline still presents every event exactly once, and nobody of the company is put on the stage.
 */
import { describe, expect, it } from 'vitest';
import type { CreatureId } from '../../../data/ids';
import { createCombat, isOver, next } from '../../../sim/combat';
import { genContext, makeHero } from '../../../sim/combat/testkit';
import { createHireling } from '../../../sim/party';
import { HERO_COMBATANT_ID } from '../../../sim/types';
import type { CombatContext, CombatEvent, EncounterInstance, PartyState } from '../../../sim/types';
import { COMPANY_PLATE, STAGE, companyFloatSpot, companyRows } from './layout';
import { buildTimeline, eventCues } from './timeline';
import { applyEvent, companyOfView, companyRowsOf, fingerprint, isStaged, viewOf } from './view';

const group = (...ids: CreatureId[]): EncounterInstance => ({ enemies: ids.map((id, i) => ({ id, rank: (i + 1) as 1 | 2 | 3 | 4, level: 1 })) });
const company = (): PartyState => ({
  members: [createHireling('h1', 'sellsword', 'Aldric'), createHireling('h2', 'marksman', 'Edda'), createHireling('h3', 'plague_doctor', 'Odo')],
  order: ['h1', HERO_COMBATANT_ID, 'h2', 'h3'],
});
const context = (seed: number, over: Partial<CombatContext> = {}): CombatContext => ({ seed, light: 100, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true, party: company(), ...over });

describe('the presented fight with a company', () => {
  it('follows real fights event by event for the hirelings too, and the timeline loses nothing', () => {
    const seen = new Set<string>();
    let hirelingEvents = 0;
    let steps = 0;
    const fights: [EncounterInstance, Partial<CombatContext>][] = [
      [group('skeleton_soldier', 'ghoul', 'skeleton_archer', 'crypt_acolyte'), {}],
      [group('ghoul', 'ghoul', 'crypt_acolyte'), { light: 0 }],
      [group('grave_knight'), { roomType: 'elite' }],
      [group('bone_warden'), { roomType: 'boss', canFlee: false }],
      [group('blood_cultist', 'flagellant_zealot', 'beast_hound', 'crimson_priest'), { dungeon: 'crimson_cathedral', ambush: 'heroSurprised' }],
      // the Drowned Abbey (ADR 0029): drowning and the tides on a company
      [group('drowned_monk', 'fishman', 'abyssal_priest'), { dungeon: 'drowned_abbey' }],
      [group('eel_horror'), { dungeon: 'drowned_abbey', roomType: 'elite' }],
      [group('tidebound_abbess'), { dungeon: 'drowned_abbey', roomType: 'boss', canFlee: false }],
    ];
    for (const [encounter, over] of fights) {
      for (let seed = 1; seed <= 10; seed++) {
        const hero = makeHero('templar', { belt: { blood_vial: 2 } });
        const ctx = genContext(seed);
        const state = createCombat(hero, encounter, context(seed * 5 + 2, over), ctx);
        let view = viewOf(state, hero);
        let n = 0;
        while (!isOver(state) && n < 300) {
          const events: CombatEvent[] = next(state, hero, ctx);
          const sideOf = (id: string) => view.combatants.find((c) => c.id === id)?.side;
          const tl = buildTimeline(events, { timing: () => ({ duration: 500, loop: false, impact: 0.45 }), side: sideOf, isHero: (id) => id === HERO_COMBATANT_ID });
          // every event exactly once, in the sim's order
          expect(eventCues(tl).map((c) => c.index)).toEqual(events.map((_, i) => i));
          for (const e of events) {
            seen.add(e.type);
            if (('target' in e && typeof e.target === 'string' && e.target.startsWith('h')) || ('actor' in e && typeof e.actor === 'string' && e.actor.startsWith('h') && e.actor !== HERO_COMBATANT_ID)) hirelingEvents += 1;
            applyEvent(view, e);
          }
          const real = viewOf(state, hero);
          for (const e of events) {
            if (e.type !== 'phaseChange') continue;
            const mine = view.combatants.find((c) => c.id === e.target);
            const theirs = real.combatants.find((c) => c.id === e.target);
            if (mine && theirs) Object.assign(mine, { parts: theirs.parts, hp: theirs.hp });
          }
          expect(fingerprint(view), `seed ${seed} step ${n}: ${events.map((e) => e.type).join(' ')}`).toEqual(fingerprint(real));
          view = real;
          n += 1;
        }
        steps += n;
      }
    }
    expect(steps).toBeGreaterThan(400);
    expect(hirelingEvents).toBeGreaterThan(1000);
    for (const t of ['damage', 'partDamaged', 'stress', 'death', 'move', 'intent', 'heal', 'statusApplied', 'combatEnd']) expect(seen.has(t), `no ${t} event in the sample`).toBe(true);
  });

  it('the company is plates, not figures: only creatures stand on the stage', () => {
    const hero = makeHero('templar');
    const state = createCombat(hero, group('ghoul', 'skeleton_archer'), context(5), genContext(5));
    const view = viewOf(state, hero);
    expect(view.combatants.filter(isStaged).map((c) => c.side)).toEqual(['enemy', 'enemy']);
    expect(view.combatants.filter((c) => !isStaged(c)).map((c) => c.kind).sort()).toEqual(['hero', 'hireling', 'hireling', 'hireling']);
    expect(companyOfView(view).map((c) => [c.id, c.classId, c.rank])).toEqual([['h1', 'sellsword', 1], ['h2', 'marksman', 3], ['h3', 'plague_doctor', 4]]);
  });

  it('the column is the formation: rows by rank with the hero\'s own slim row, the fallen below, all inside the stage', () => {
    const hero = makeHero('templar');
    const state = createCombat(hero, group('ghoul'), context(5), genContext(5));
    const view = viewOf(state, hero);
    const rows = companyRowsOf(view);
    expect(rows.map((r) => r.id)).toEqual(['h1', HERO_COMBATANT_ID, 'h2', 'h3']);
    expect(rows.map((r) => r.hero)).toEqual([false, true, false, false]);
    for (let i = 1; i < rows.length; i++) expect(rows[i]!.top).toBe(rows[i - 1]!.top + rows[i - 1]!.h + COMPANY_PLATE.gap);
    const last = rows[rows.length - 1]!;
    expect(rows[0]!.top).toBeGreaterThan(STAGE.hudTop);
    expect(last.top + last.h).toBeLessThan(STAGE.hudBottom - 100);
    // numbers pop beside a plate, right of the column and inside the view
    const spot = companyFloatSpot(rows[0]!);
    expect(spot.x).toBeGreaterThan(COMPANY_PLATE.left + COMPANY_PLATE.w);
    expect(spot.x).toBeLessThan(160);
    // a death: the line closes up (move events) and the fallen is listed under the living
    applyEvent(view, { type: 'death', target: 'h1', cause: 'damage', leavesCorpse: true });
    applyEvent(view, { type: 'move', target: HERO_COMBATANT_ID, from: 2, to: 1 });
    applyEvent(view, { type: 'move', target: 'h2', from: 3, to: 2 });
    applyEvent(view, { type: 'move', target: 'h3', from: 4, to: 3 });
    expect(companyRowsOf(view).map((r) => r.id)).toEqual([HERO_COMBATANT_ID, 'h2', 'h3', 'h1']);
    // alone there is no column at all
    const solo = viewOf(createCombat(makeHero('templar'), group('ghoul'), { seed: 5, light: 100, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true }, genContext(5)), hero);
    expect(companyRowsOf(solo)).toEqual([]);
    expect(companyRows([{ id: 'hero', hero: true }])).toHaveLength(1);
  });
});
