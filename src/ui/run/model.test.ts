import { describe, expect, it } from 'vitest';
import { LIGHT_DECAY_PER_ROOM } from '../../data/ids';
import { createItem } from '../../sim/items';
import { placeInGrid } from '../../sim/inventory';
import { enterDungeon, newGame } from '../../sim/run';
import type { GameState } from '../../sim/types';
import { hudModel, movePreview, stakeOf } from './model';

function inDungeon(): GameState {
  const s = newGame({ seed: 5, origin: 'templar' });
  const r = enterDungeon(s, 'ossuary');
  if (!r.ok) throw new Error(r.reason);
  return s;
}

describe('exploration HUD model', () => {
  it('reads light, band, supplies and the hero from the state', () => {
    const s = inDungeon();
    const m = hudModel(s)!;
    expect(m.light).toBe(100);
    expect(m.band).toBe('radiant');
    expect(m.depth).toBe(1);
    expect(m.hp).toBeGreaterThan(0);
    expect(m.hp).toBeLessThanOrEqual(m.maxHp);
    expect(m.warnings).toEqual([]);
    expect(hudModel({ ...s, run: null })).toBeNull();
  });

  it('warns: pitch black, starving, Death\'s Door', () => {
    const s = inDungeon();
    s.run!.light = 0;
    s.run!.hunger.starving = true;
    s.hero!.body.deathsDoor = true;
    const ids = hudModel(s)!.warnings.map((w) => w.id);
    expect(ids).toEqual(expect.arrayContaining(['pitch_black', 'starving', 'deaths_door']));
    expect(hudModel(s)!.warnings.every((w) => w.text.length <= 14 && w.hint.length > 0)).toBe(true);
  });

  it('previews the next room: light decay and a due meal', () => {
    const s = inDungeon();
    s.run!.light = 30;
    s.run!.hunger.roomsSinceMeal = s.run!.hunger.nextMealAt - 1;
    const p = movePreview(s)!;
    expect(p.lightAfter).toBe(30 - LIGHT_DECAY_PER_ROOM);
    expect(p.meal === 'eat' || p.meal === 'starve').toBe(true);
  });

  it('stake: the pouch and its contents are not at risk', () => {
    const s = inDungeon();
    const hero = s.hero!;
    const ctx = { rng: s.run!.rng, ids: s.ids };
    const ruby = createItem('ruby', ctx, { count: 2 });
    expect(placeInGrid(hero.inventory.equipment.pouch!.contents!, ruby, 0, 0, false).ok).toBe(true);
    const coins = createItem('gold_coins', ctx, { count: 30 });
    expect(placeInGrid(hero.inventory.pockets, coins, 0, 0, false).ok).toBe(true);
    const st = stakeOf(hero);
    expect(st.pouch.map((r) => r.baseId)).toEqual(['ruby']);
    expect(st.coins).toBe(30);
    expect(st.pouchCoins).toBe(0);
    expect(st.atRiskCount).toBeGreaterThan(0);
  });
});
