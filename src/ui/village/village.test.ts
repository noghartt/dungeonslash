import { describe, expect, it } from 'vitest';
import { BUILDINGS, DUNGEONS } from '../../data/ids';
import { DUNGEON_DEFS } from '../../data/dungeons';
import { seedRng } from '../../core/rng';
import { tunedLevel } from '../../sim/combat';
import { blankHero, emptyGameState, emptyRunCounters } from '../../sim/defaults';
import { createItem } from '../../sim/items';
import { BUILDING_META, STREET_ORDER, buildingAlert } from './buildings';
import { heroConditions } from './conditions';
import { LOCKED_HINT, SEALED_HINT, dungeonEnterable, fixForWarning, getLoadoutWarnings, listDungeons, loadoutSnapshot, toDungeonCardInfo } from './dungeons';
import { buildVillageNotices, debtRepayText } from './notices';

describe('ui/village helpers', () => {
  it('covers every canonical building in metadata and street order', () => {
    expect([...STREET_ORDER].sort()).toEqual([...BUILDINGS].sort());
    for (const id of BUILDINGS) {
      expect(BUILDING_META[id].name.length).toBeGreaterThan(0);
      expect(BUILDING_META[id].service.length).toBeGreaterThan(0);
    }
  });

  it('projects DUNGEON_DEFS directly with canonical CreatureTag families and elites', () => {
    const list = listDungeons();
    expect(list.map((d) => d.id)).toEqual([...DUNGEONS]);
    expect(list.map((d) => d.name)).toEqual(DUNGEON_DEFS.map((d) => d.name));
    expect(list.map((d) => d.available)).toEqual(DUNGEON_DEFS.map((d) => d.available));

    const validFamilies = new Set(['Undead', 'Beast', 'Human', 'Cultist', 'Vampire', 'Eldritch', 'Swarm', 'Aquatic']);
    for (const d of list) {
      for (const fam of d.enemyFamilies) expect(validFamilies.has(fam), `unexpected family ${fam}`).toBe(true);
    }
    expect(SEALED_HINT.toLowerCase()).not.toContain('mvp');
    expect(LOCKED_HINT.toLowerCase()).not.toContain('mvp');

    const ossuary = list.find((d) => d.id === 'ossuary')!;
    expect(ossuary.available).toBe(true);
    expect(ossuary.enemyNames).toContain('Crypt Acolyte');
    expect(ossuary.enemyNames).toContain('Grave Knight (Elite)');
    expect(ossuary.firstBossName).toContain('Bone Warden');
    expect(ossuary.tunedLevel).toBe(tunedLevel('ossuary', 1));
    expect(ossuary.bossTunedLevel).toBe(tunedLevel('ossuary', 1, 'boss'));

    const cathedral = list.find((d) => d.id === 'crimson_cathedral')!;
    expect(cathedral.enemyNames).toContain('Vampire Thrall');
    expect(cathedral.enemyNames).toContain('Executioner (Elite)');
    expect(cathedral.tunedLevel).toBe(tunedLevel('crimson_cathedral', 1));
    expect(cathedral.bossTunedLevel).toBe(tunedLevel('crimson_cathedral', 1, 'boss'));

    const abbey = list.find((d) => d.id === 'drowned_abbey')!;
    expect(abbey.available).toBe(true);
    expect(abbey.enemyFamilies).toContain('Aquatic');
    expect(abbey.enemyNames).toContain('Eel Horror (Elite)');
    expect(abbey.firstBossName).toContain('Tidebound Abbess');
    // the Gate says the abbey's own rule while it is locked, the common line for the others
    expect(abbey.lockHint).toBe(DUNGEON_DEFS.find((d) => d.id === 'drowned_abbey')!.unlock!.hint);
    expect(cathedral.lockHint).toBe(LOCKED_HINT);
    const fresh = emptyGameState();
    expect(dungeonEnterable(fresh, ossuary)).toBe(true);
    expect(dungeonEnterable(fresh, abbey)).toBe(false);
    fresh.village.progress = { crimson_cathedral: 1 };
    expect(dungeonEnterable(fresh, abbey)).toBe(true);
    expect(dungeonEnterable(fresh, { ...abbey, available: false })).toBe(false);
    expect(abbey.tunedLevel).toBe(tunedLevel('drowned_abbey', 1));
    expect(abbey.bossTunedLevel).toBe(tunedLevel('drowned_abbey', 1, 'boss'));

    // Additive DungeonDef dangerTier & recommendedLevel fields (contract-6 number + contract-7 IntRange)
    const rawCathedral = DUNGEON_DEFS.find((d) => d.id === 'crimson_cathedral')!;
    const withNumTier = toDungeonCardInfo({ ...rawCathedral, dangerTier: 2, recommendedLevel: 4 });
    expect(withNumTier.dangerTier).toBe('Tier II');
    expect(withNumTier.recommendedLevel).toBe(4);
    expect(withNumTier.recommendedLevelLabel).toBe('Lv 4+');
    const withRange = toDungeonCardInfo({ ...rawCathedral, dangerTier: 3, recommendedLevel: [4, 6] });
    expect(withRange.dangerTier).toBe('Tier III');
    expect(withRange.recommendedLevel).toBe(4);
    expect(withRange.recommendedLevelLabel).toBe('Lv 4–6');
  });

  it('builds notices strictly from state (shops restocked requires matching shop record)', () => {
    const s = emptyGameState(3);
    s.hero = blankHero({ name: 'Aldric', origin: 'templar' });
    s.meta.expeditions = 2;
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

    // No shop restockedAt === 2 yet: must NOT claim shops restocked
    expect(buildVillageNotices(s).map((n) => n.id)).toEqual(['last-run', 'wounds', 'affliction']);

    // Once a shop actually restocks at expedition 2, the notice and building alert appear
    s.village.shops.market = { id: 'market', offers: [], buyback: [], restockedAt: 2 };
    s.village.debt = 65;
    s.lastRun.debtRepaid = 35;
    const notices = buildVillageNotices(s);
    expect(notices.map((n) => n.id)).toEqual(['last-run', 'debt', 'restocked', 'wounds', 'affliction']);
    expect(notices[0]?.text).toContain('-35g debt');
    expect(notices[1]?.text).toContain('65g');
    expect(buildingAlert(s, 'surgeon')?.kind).toBe('danger');
    expect(buildingAlert(s, 'chapel')?.kind).toBe('danger');
    expect(buildingAlert(s, 'market')?.kind).toBe('info');
  });

  it('uses real sim/run loadoutWarnings IDs and maps each to the right fix destination', () => {
    // Explicit hero state (no reliance on starter kit contents) covering severe & plain warnings
    const s = emptyGameState(3);
    s.hero = blankHero({ name: 'Aldric', origin: 'templar' });
    s.hero.body.wounds = [{ id: 'w1', type: 'mangled', part: 'armL', roomsUntreated: 2, treated: false }];
    s.hero.mind.affliction = 'fearful';
    s.hero.skillPoints = 2;

    const warnings = getLoadoutWarnings(s);
    const byId = new Map(warnings.map((w) => [w.id, w]));
    expect(byId.get('no_weapon')?.severe).toBe(true);
    expect(byId.get('no_rations')?.severe).toBe(true);
    expect(byId.get('no_belt')?.severe).toBe(true);
    expect(byId.get('wounded')?.severe).toBe(true);
    expect(byId.get('afflicted')?.severe).toBe(true);
    expect(byId.get('unspent_points')?.severe).toBe(false);
    // Settled light rule (#401): missing torches/light is always a plain warning
    expect(byId.get('no_light')?.severe).toBe(false);
    expect(byId.get('no_surgery_kit')?.severe).toBe(false);

    expect(fixForWarning(byId.get('no_weapon')!)).toEqual({ label: 'Hero', kind: 'character', tab: 'gear' });
    expect(fixForWarning(byId.get('no_rations')!)).toEqual({ label: 'Market', kind: 'shop', building: 'market' });
    expect(fixForWarning(byId.get('no_light')!)).toEqual({ label: 'Market', kind: 'shop', building: 'market' });
    expect(fixForWarning(byId.get('no_backpack')!)).toEqual({ label: 'Market', kind: 'shop', building: 'market' });
    expect(fixForWarning(byId.get('no_surgery_kit')!)).toEqual({ label: 'Surgeon', kind: 'shop', building: 'surgeon' });
    expect(fixForWarning(byId.get('wounded')!)).toEqual({ label: 'Surgeon', kind: 'shop', building: 'surgeon' });
    expect(fixForWarning(byId.get('afflicted')!)).toEqual({ label: 'Chapel', kind: 'shop', building: 'chapel' });
    expect(fixForWarning(byId.get('unspent_points')!)).toEqual({ label: 'Tree', kind: 'tree' });

    // Equipped light source with no torch bundles -> `no_torches` (plain warning) -> Market
    const ctx = { rng: seedRng(3), ids: s.ids };
    s.hero.inventory.equipment.offHand = createItem('lantern', ctx);
    const noTorches = getLoadoutWarnings(s).find((w) => w.id === 'no_torches');
    expect(noTorches?.severe).toBe(false);
    expect(fixForWarning(noTorches!)).toEqual({ label: 'Market', kind: 'shop', building: 'market' });
  });

  it('counts an equipped off-hand lantern or torch exactly once in loadoutSnapshot', () => {
    const s = emptyGameState(7);
    s.hero = blankHero({ name: 'LanternBearer', origin: 'templar' });
    const ctx = { rng: seedRng(7), ids: s.ids };
    s.hero.inventory.equipment.offHand = createItem('lantern', ctx);
    expect(loadoutSnapshot(s).torches).toBe(1);

    s.hero.inventory.equipment.offHand = createItem('torch', ctx);
    expect(loadoutSnapshot(s).torches).toBe(1);
  });

  it('explains lingering affliction after death (R3: Gravedigger does not cure the mind)', () => {
    const s = emptyGameState(7);
    s.hero = blankHero({ name: 'Aldric', origin: 'templar' });
    s.hero.mind = { stress: 50, affliction: 'fearful', virtue: null, traumas: [] };
    s.lastRun = {
      outcome: 'dead',
      dungeon: 'crimson_cathedral',
      depth: 1,
      killer: 'Blood Cultist',
      counters: { ...emptyRunCounters(), kills: 2, roomsCleared: 1 },
      gold: 0,
      items: [],
      itemsValue: 0,
      levelsGained: 0,
      traumasGained: [],
      wounds: [],
    };
    const notice = buildVillageNotices(s).find((n) => n.id === 'affliction');
    expect(notice?.text).toBe('Still Fearful — the Chapel can lift it');
    expect(notice?.detail).toContain('Gravedigger does not cure the mind');
    expect(notice?.building).toBe('chapel');
  });

  it('reports the weakest vital part (head or torso) in loadoutSnapshot (#709)', () => {
    const s = emptyGameState(7);
    s.hero = blankHero({ name: 'Morwen', origin: 'occultist' });
    // Low torso (10/36 ≈ 28%) while total HP is still well over 50%
    s.hero.body.parts.torso.hp = 10;
    const snapTorso = loadoutSnapshot(s);
    expect(snapTorso.weakestVital.part).toBe('torso');
    expect(snapTorso.weakestVital.hp).toBe(10);
    expect(snapTorso.weakestVital.pct).toBeLessThan(0.35);

    // Lower head % (3/12 = 25%) beats torso (30/36 = 83%)
    s.hero.body.parts.torso.hp = 30;
    s.hero.body.parts.head.hp = 3;
    const snapHead = loadoutSnapshot(s);
    expect(snapHead.weakestVital.part).toBe('head');
    expect(snapHead.weakestVital.hp).toBe(3);
    expect(snapHead.weakestVital.pct).toBeLessThan(0.35);
  });

  it('formats R7 split-debt repayment copy from DEBT_REPAY_SHARE_PCT and DEBT_CAP (#907, #960)', () => {
    const text = debtRepayText();
    expect(text).toContain('While debt remains, up to half of each deposit or shop sale (rounded up) repays it.');
    expect(text).toContain('The rest goes to the Vault.');
    expect(text).toContain('Debt cannot exceed 300g.');
    expect(text).not.toMatch(/Vault\s*\(capped/i);

    const custom = debtRepayText(25, 150);
    expect(custom).toContain('up to 25%');
    expect(custom).toContain('Debt cannot exceed 150g.');
  });

  it('projects active timed conditions from wounds and statuses without counting them as untreated wounds (#1059, #1092)', () => {
    const s = emptyGameState(7);
    s.hero = blankHero({ name: 'Aldric', origin: 'templar' });
    s.hero.body.wounds = [
      { id: 'w_rec', type: 'deathsDoorRecovery', roomsUntreated: 0, treated: false, roomsLeft: 3 },
      // Legacy/timerless deathsDoorRecovery stays a condition with unknown duration, never an untreated Surgeon wound
      { id: 'w_rec_legacy', type: 'deathsDoorRecovery', roomsUntreated: 0, treated: false },
    ];
    s.hero.statuses = [
      { status: 'bleed', duration: 2, stacks: 1, potency: 4, part: 'torso' },
      { status: 'blight', duration: -1, stacks: 1, potency: 3, part: 'torso' },
    ];

    const conds = heroConditions(s.hero);
    expect(conds).toHaveLength(4);
    expect(conds[0]).toMatchObject({
      id: 'deathsDoorRecovery',
      name: "Death's Door Recovery",
      duration: '3 rooms left',
      shortDuration: '3 rooms',
      positive: false,
    });
    expect(conds[0]!.effects.length).toBeGreaterThan(0);

    expect(conds[1]).toMatchObject({
      id: 'deathsDoorRecovery',
      name: "Death's Door Recovery",
      duration: null,
      shortDuration: null,
      positive: false,
    });

    // Finite status counts down per room outside combat (never "/ turn" or "turns left")
    expect(conds[2]).toMatchObject({
      id: 'bleed',
      duration: '2 rooms left',
      shortDuration: '2 rooms',
      positive: false,
    });
    expect(conds[2]!.effects.join(' ')).not.toMatch(/turn/i);

    // Persistent status with duration -1 lasts until treated
    expect(conds[3]).toMatchObject({
      id: 'blight',
      duration: 'Until treated',
      shortDuration: null,
      positive: false,
    });

    // Timed conditions (with or without roomsLeft) do NOT trigger untreated-wound notices or Surgeon alerts
    expect(buildVillageNotices(s).find((n) => n.id === 'wounds')).toBeUndefined();
    expect(buildingAlert(s, 'surgeon')).toBeNull();
  });
});
