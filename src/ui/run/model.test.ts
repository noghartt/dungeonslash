import { describe, expect, it } from 'vitest';
import { LIGHT_DECAY_PER_ROOM } from '../../data/ids';
import { createItem } from '../../sim/items';
import { placeInGrid } from '../../sim/inventory';
import { enterDungeon, moveTo, newGame } from '../../sim/run';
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

  it('names the weakest vital part and lists run boons with what is left', () => {
    const s = inDungeon();
    s.hero!.body.parts.head.hp = 2;
    const m = hudModel(s)!;
    expect(m.vital.part).toBe('head');
    expect(m.vital.hp).toBe(2);
    expect(m.vital.pct).toBeLessThan(35);
    s.run!.buffs.push({ id: 'b1', name: 'Blessing of Ash', positive: true, roomsLeft: 2, bonus: { modifiers: [{ target: 'dodge', kind: 'flat', value: 5 }] } });
    const b = hudModel(s)!.buffs[0]!;
    expect(b).toMatchObject({ name: 'Blessing of Ash', positive: true, left: '2 rooms left' });
    expect(b.lines.join(' ')).toMatch(/Dodge/);
  });

  it('previews the next room with the sim itself: light decay, a due meal, nothing changed', () => {
    const s = inDungeon();
    s.run!.light = 30;
    s.run!.hunger.roomsSinceMeal = s.run!.hunger.nextMealAt - 1;
    const before = JSON.stringify(s);
    const p = movePreview(s)!;
    expect(p.lightAfter).toBe(30 - LIGHT_DECAY_PER_ROOM);
    expect(p.decay).toBe(LIGHT_DECAY_PER_ROOM);
    expect(p.meal).toBe('eat');
    expect(JSON.stringify(s)).toBe(before);
    // the same answer as really walking in
    const id = s.run!.map.nodes.find((n) => n.row === 0)!.id;
    const real = structuredClone(s);
    expect(moveTo(real, id).ok).toBe(true);
    expect(movePreview(s, id)!.lightAfter).toBe(real.run!.light);
  });

  it('previews follow keystones: lantern_bearer halves the decay', () => {
    const s = inDungeon();
    s.hero!.tree.allocated.push('lantern_bearer');
    const p = movePreview(s)!;
    const real = structuredClone(s);
    moveTo(real, s.run!.map.nodes.find((n) => n.row === 0)!.id);
    expect(p.lightAfter).toBe(real.run!.light);
    expect(p.decay).toBeLessThan(LIGHT_DECAY_PER_ROOM);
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
