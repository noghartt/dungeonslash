import { describe, expect, it } from 'vitest';
import { seedRng } from '../../../core/rng';
import { ORIGINS } from '../../../data/ids';
import { severLimb } from '../../../sim/body';
import { emptyGameState } from '../../../sim/defaults';
import { createHero } from '../../../sim/stats';
import type { Hero, ItemInstance } from '../../../sim/types';
import { deriveHeroAppearance, deriveItemVisual, elementOfWord, seedOf } from './appearance';

function hero(origin: (typeof ORIGINS)[number]): { hero: Hero; ctx: { rng: ReturnType<typeof seedRng>; ids: ReturnType<typeof emptyGameState>['ids'] } } {
  const state = emptyGameState(3);
  const ctx = { rng: seedRng(3), ids: state.ids };
  return { hero: createHero({ name: 'Test', origin }, ctx), ctx };
}

const item = (over: Partial<ItemInstance>): ItemInstance => ({ id: 'i1', baseId: 'longsword', ilvl: 1, rarity: 'common', affixes: [], stack: 1, rotated: false, ...over });

describe('deriveHeroAppearance', () => {
  it('reads every origin kit without throwing and is pure', () => {
    for (const origin of ORIGINS) {
      const { hero: h } = hero(origin);
      const before = JSON.stringify(h);
      const a = deriveHeroAppearance(h);
      expect(JSON.stringify(h)).toBe(before);
      expect(deriveHeroAppearance(h)).toEqual(a);
      expect(a.origin).toBe(origin);
      expect(a.arms.main.state).toBe('intact');
      expect(a.mind.band).toBe('calm');
      if (origin !== 'gravedigger') expect(a.main?.baseId).toBe(h.inventory.equipment.mainHand?.baseId);
    }
  });

  it('templar: chainmail sleeves, a two-hander hides the off hand, the gravedigger lantern gives light', () => {
    const t = deriveHeroAppearance(hero('templar').hero);
    expect(t.arms.main.sleeve).toBe('mail');
    expect(t.off?.baseId).toBe('kite_shield');
    const g = deriveHeroAppearance(hero('gravedigger').hero);
    expect(g.twoHanded).toBe(true);
    expect(g.off).toBeNull();
    expect(['belt_lantern', 'lantern']).toContain(g.light.kind);
    expect(deriveHeroAppearance(hero('gravedigger').hero, { light: 0 }).light.lit).toBe(false);
  });

  it('a severed arm drops its item, becomes a stump and offers the stump bash', () => {
    const { hero: h, ctx } = hero('templar');
    severLimb(h.body, 'armR', ctx);
    const a = deriveHeroAppearance(h);
    expect(a.arms.main.state).toBe('stump');
    expect(a.arms.main.bleeding).toBe(true);
    expect(a.main).toBeNull();
    expect(a.stowed.map((s) => s.baseId)).toContain('longsword');
    expect(a.improvised).toContain('stump_bash');
    expect(a.improvised).toContain('punch');
    h.body.wounds.find((w) => w.type === 'severed')!.treated = true;
    expect(deriveHeroAppearance(h).arms.main.state).toBe('stump_bandaged');
    severLimb(h.body, 'armL', ctx);
    expect(deriveHeroAppearance(h).improvised).toEqual(['stump_bash', 'kick', 'shoulder_charge', 'headbutt', 'bite']);
  });

  it('the off hand takes up a one-handed weapon the ruined main arm dropped', () => {
    const { hero: h, ctx } = hero('templar');
    h.inventory.equipment.offHand = null;
    severLimb(h.body, 'armR', ctx);
    const a = deriveHeroAppearance(h);
    expect(a.offHandWield).toBe(true);
    expect(a.off?.baseId).toBe('longsword');
    expect(a.main).toBeNull();
  });

  it('accepts live fight state: parts, status ids, buff names', () => {
    const { hero: h } = hero('hunter');
    const a = deriveHeroAppearance(h, { parts: [{ id: 'armL', condition: 'severed' }], statuses: ['burn'], buffs: ['Fire Oil'] });
    expect(a.arms.off.state).toBe('stump');
    expect(a.off).toBeNull();
    expect(a.arms.main.afflictedBy).toContain('fire');
    expect(a.main?.enchant).toMatchObject({ element: 'fire', source: 'buff' });
    expect(h.body.parts.armL.condition).toBe('ok');
  });

  it('mind passes through with a tremor', () => {
    const { hero: h } = hero('hunter');
    h.mind.stress = 160;
    h.mind.affliction = 'fearful';
    const m = deriveHeroAppearance(h).mind;
    expect(m).toMatchObject({ band: 'afflicted', affliction: 'fearful', tremor: 2, stress: 160 });
  });
});

describe('deriveItemVisual', () => {
  it('enchant priority: buff > oil > rune > affix > cursed', () => {
    expect(deriveItemVisual(item({})).enchant).toBeNull();
    expect(deriveItemVisual(item({ rarity: 'cursed' })).enchant?.element).toBe('curse');
    const smouldering = item({ rarity: 'magic', affixes: [{ affixId: 'smouldering', tier: 1, values: [3] }] });
    expect(deriveItemVisual(smouldering).enchant).toMatchObject({ element: 'fire', source: 'affix' });
    const runed = { ...smouldering, sockets: ['rune_frost' as const] };
    expect(deriveItemVisual(runed).enchant).toMatchObject({ element: 'frost', source: 'rune', secondary: 'fire' });
    const oiled = { ...runed, coating: { oil: 'holy_water' as const, fightsLeft: 2 } };
    expect(deriveItemVisual(oiled).enchant).toMatchObject({ element: 'holy', source: 'oil' });
    expect(deriveItemVisual(oiled, { buffs: ['blood'] }).enchant).toMatchObject({ element: 'blood', source: 'buff' });
  });

  it('rarity drives ornament and wear; relics are pristine and keep their relic model', () => {
    expect(deriveItemVisual(item({})).ornament).toBe(0);
    expect(deriveItemVisual(item({ baseId: 'rusted_shortsword' })).wear).toBeGreaterThan(0.8);
    const relic = deriveItemVisual(item({ rarity: 'relic', relicId: 'aldrics_oath' }));
    expect(relic).toMatchObject({ ornament: 3, wear: 0, model: 'aldrics_oath' });
    expect(relic.enchant?.element).toBe('holy');
    expect(relic.gem).toBe('gold');
  });

  it('unknown ids degrade to defaults', () => {
    const v = deriveItemVisual(item({ baseId: 'no_such_base' as never, relicId: 'nope', affixes: [{ affixId: 'nope', tier: 1, values: [] }] }));
    expect(v.weaponType).toBeNull();
    expect(v.model).toBe('nope');
  });

  it('helpers', () => {
    expect(seedOf('a')).toBe(seedOf('a'));
    expect(seedOf('a')).not.toBe(seedOf('b'));
    expect(elementOfWord('Moonlight')).toBe('frost');
    expect(elementOfWord('thorns')).toBeUndefined();
  });
});
