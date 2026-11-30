import { hasGlossaryEntry } from '../../data/glossary';
import { describe, expect, it } from 'vitest';
import { HINT_IDS, TOUR_IDS } from '../../app/tutorial';
import { HINTS } from './hints';
import { termIds } from './text';
import { TOURS } from './tours';

/** The glossary ids agreed with the glossary worker (ADR 0035): stat_ and status_ ids are open families. */
const GLOSSARY = new Set([
  'attr_str', 'attr_agi', 'attr_vit', 'attr_int', 'attr_wil', 'attr_per', 'attr_lck',
  'light', 'hunger', 'stress', 'deaths_door', 'atb', 'ranks', 'tactics', 'belt', 'scroll_slots', 'rarity', 'durability',
  'extraction', 'death_debt', 'permadeath', 'company', 'flea_market', 'tree', 'keystone', 'body_parts', 'xp',
]);
const known = (id: string): boolean => GLOSSARY.has(id) || /^stat_[a-zA-Z]+$/.test(id) || /^status_[a-z_]+$/.test(id);
const sentences = (text: string): number => text.split(/[.!?](?:\s|$)/).filter((s) => s.trim()).length;

describe('tour and hint content', () => {
  it('has every tour, short steps with unique ids, anchors as test ids, known glossary terms', () => {
    for (const id of TOUR_IDS) {
      const def = TOURS[id];
      expect(def.id).toBe(id);
      expect(def.steps.length).toBeGreaterThan(3);
      expect(new Set(def.steps.map((s) => s.id)).size).toBe(def.steps.length);
      for (const s of def.steps) {
        expect(s.title.length).toBeGreaterThan(0);
        expect(sentences(s.text), `${id}/${s.id}`).toBeLessThanOrEqual(4);
        for (const a of s.anchor ?? []) expect(a).toMatch(/^[a-z_]+(-[a-zA-Z0-9_]+)*-?\*?$/);
        for (const t of termIds(s.text)) expect(known(t), `${id}/${s.id}: ${t}`).toBe(true);
        // a task is shown with its anchor (where to do it) and has a way to do it for the player
        if (s.task) expect(s.anchor?.length).toBeGreaterThan(0);
      }
    }
    // the first tour has a task the player must DO with the grid
    expect(TOURS.first_steps.steps.some((s) => s.id === 'drag-pouch' && s.task)).toBe(true);
  });

  it('has one hint per hint id, each short with known terms', () => {
    expect(HINTS.map((h) => h.id).sort()).toEqual([...HINT_IDS].sort());
    for (const h of HINTS) {
      expect(sentences(h.text)).toBeLessThanOrEqual(3);
      for (const t of termIds(h.text)) expect(known(t), `${h.id}: ${t}`).toBe(true);
    }
  });
});

describe('hint and tour moments', () => {
  it('a new hunter in the village: the first tour starts there, no hint is due; hints wait for calm screens', async () => {
    const { newGame } = await import('../../sim/run/new-game');
    const { dueHint } = await import('./hints');
    const state = newGame({ seed: 1 });
    const village = { screen: 'village' as const, params: {}, state };
    expect(TOURS.first_steps.startsOn(village)).toBe(true);
    expect(TOURS.into_dark.startsOn(village)).toBe(false);
    expect(dueHint(village, () => false)).toBeNull();
    const levelled = structuredClone(state);
    levelled.hero!.level = 2;
    levelled.hero!.skillPoints = 1;
    expect(dueHint({ ...village, state: levelled }, () => false)?.id).toBe('level_up');
    expect(dueHint({ ...village, state: levelled }, (id) => id === 'level_up')).toBeNull();
    expect(dueHint({ screen: 'battle', params: {}, state: levelled }, () => false)).toBeNull();
    expect(dueHint({ screen: 'shop', params: { building: 'market' }, state }, () => false)?.id).toBe('flea_market');
  });
});

describe('tour terms resolve in the glossary (ADR 0034 × 0035)', () => {
  it('every {t:id} in tours and hints is a glossary entry', async () => {
    const { termIds } = await import('./text');
    const src = JSON.stringify([await import('./tours'), await import('./hints')]);
    const ids = [...new Set(termIds(src))];
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.filter((id) => !hasGlossaryEntry(id))).toEqual([]);
  });
});
