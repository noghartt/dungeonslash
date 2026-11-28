import { describe, expect, it } from 'vitest';
import { BUILDINGS, DUNGEONS } from '../../data/ids';
import { blankHero, emptyGameState, emptyRunCounters } from '../../sim/defaults';
import { BUILDING_META, STREET_ORDER, buildingAlert } from './buildings';
import { fixForWarning, getLoadoutWarnings, listDungeons } from './dungeons';
import { buildVillageNotices } from './notices';

describe('ui/village helpers', () => {
  it('covers every canonical building in metadata and street order', () => {
    expect([...STREET_ORDER].sort()).toEqual([...BUILDINGS].sort());
    for (const id of BUILDINGS) {
      expect(BUILDING_META[id].name.length).toBeGreaterThan(0);
      expect(BUILDING_META[id].service.length).toBeGreaterThan(0);
    }
  });

  it('lists every dungeon with canonical CreatureTag families, all enemies incl. elites, and in-world copy', () => {
    const list = listDungeons();
    expect(list.map((d) => d.id)).toEqual([...DUNGEONS]);
    const validFamilies = new Set(['Undead', 'Beast', 'Human', 'Cultist', 'Vampire', 'Eldritch', 'Swarm', 'Aquatic']);
    for (const d of list) {
      expect(d.description.toLowerCase()).not.toContain('mvp');
      expect(d.unlockHint.toLowerCase()).not.toContain('mvp');
      for (const fam of d.enemyFamilies) expect(validFamilies.has(fam), `unexpected family ${fam}`).toBe(true);
    }
    const ossuary = list.find((d) => d.id === 'ossuary')!;
    expect(ossuary.available).toBe(true);
    expect(ossuary.description.toLowerCase()).not.toContain('flooded');
    expect(ossuary.enemyNames).toContain('Crypt Acolyte');
    expect(ossuary.enemyNames).toContain('Grave Knight (Elite)');
    expect(ossuary.firstBossName).toContain('Bone Warden');
    const cathedral = list.find((d) => d.id === 'crimson_cathedral')!;
    expect(cathedral.enemyNames).toContain('Vampire Thrall');
    expect(cathedral.enemyNames).toContain('Executioner (Elite)');
    const abbey = list.find((d) => d.id === 'drowned_abbey')!;
    expect(abbey.available).toBe(false);
    expect(abbey.enemyFamilies).toEqual(['Aquatic', 'Eldritch']);
  });

  it('builds notices and alerts for last run, restock, untreated wounds and affliction', () => {
    const s = emptyGameState(3);
    s.hero = blankHero({ name: 'Aldric', origin: 'templar' });
    s.meta.expeditions = 2;
    s.village.shops.market = { id: 'market', offers: [], buyback: [], restockedAt: 2 };
    s.lastRun = {
      outcome: 'extracted',
      method: 'boss',
      dungeon: 'ossuary',
      depth: 2,
      counters: { ...emptyRunCounters(), kills: 9, roomsCleared: 8 },
      gold: 145,
      items: [{ baseId: 'ruby', rarity: 'common', count: 1 }],
      itemsValue: 100,
      levelsGained: 1,
      traumasGained: [],
      wounds: ['fracture'],
    };
    s.hero.body.wounds = [{ id: 'w1', type: 'fracture', part: 'legL', roomsUntreated: 1, treated: false }];
    s.hero.mind.affliction = 'paranoid';
    s.hero.mind.stress = 125;

    const notices = buildVillageNotices(s);
    expect(notices.map((n) => n.id)).toEqual(['last-run', 'restocked', 'wounds', 'affliction']);
    expect(buildingAlert(s, 'surgeon')?.kind).toBe('danger');
    expect(buildingAlert(s, 'chapel')?.kind).toBe('danger');
    expect(buildingAlert(s, 'market')?.kind).toBe('info');
  });

  it('produces severe loadout warnings for wounds / affliction and maps fixes sensibly', () => {
    const s = emptyGameState(3);
    s.hero = blankHero({ name: 'Vesna', origin: 'hunter' });
    // Fresh hero has no severe warnings in stub fallback so entering does not block skeleton flow
    const clean = getLoadoutWarnings(s);
    expect(clean.some((w) => w.severe)).toBe(false);

    s.hero.body.wounds = [{ id: 'w1', type: 'mangled', part: 'armL', roomsUntreated: 2, treated: false }];
    s.hero.mind.affliction = 'fearful';
    s.hero.skillPoints = 2;
    const warnings = getLoadoutWarnings(s);
    expect(warnings.filter((w) => w.severe).length).toBeGreaterThanOrEqual(2);
    expect(fixForWarning(warnings.find((w) => w.id === 'untreated_wounds')!)).toEqual({ label: 'Surgeon', kind: 'shop', building: 'surgeon' });
    expect(fixForWarning(warnings.find((w) => w.id === 'afflicted')!)).toEqual({ label: 'Chapel', kind: 'shop', building: 'chapel' });
    expect(fixForWarning(warnings.find((w) => w.id === 'no_torch')!)).toEqual({ label: 'Market', kind: 'shop', building: 'market' });
    expect(fixForWarning(warnings.find((w) => w.id === 'unspent_points')!)).toEqual({ label: 'Tree', kind: 'tree' });
  });
});
