/**
 * Contract fixture: one fully populated GameState (hero in a dungeon, in mid-fight) that must type-check and
 * survive a JSON round trip. It doubles as a worked example of how the types fit together.
 */
import { describe, expect, it } from 'vitest';
import { seedRng } from '../core/rng';
import { NotImplementedError, isNotImplemented, notImplemented } from '../core/errors';
import { BODY_PARTS, EQUIP_SLOTS, STAT_KEYS } from '../data/ids';
import {
  blankHero,
  defaultSettings,
  emptyGameState,
  emptyGrid,
  emptyRunCounters,
  freshHunger,
  healthyBody,
  neutralComputedStats,
  partHpSplit,
  zeroStats,
} from './defaults';
import * as stats from './stats';
import * as body from './body';
import * as items from './items';
import * as inventory from './inventory';
import * as combat from './combat';
import * as dungeon from './dungeon';
import * as run from './run';
import * as village from './village';
import { GAME_STATE_VERSION, HERO_COMBATANT_ID } from './types';
import type {
  CombatEvent,
  CombatState,
  Combatant,
  EnemyDef,
  GameState,
  ItemBaseDef,
  ItemInstance,
  RunEvent,
  SkillDef,
  SpellDef,
  TacticRule,
  TreeNodeDef,
} from './types';

const sword: ItemInstance = {
  id: 'i1',
  baseId: 'longsword',
  ilvl: 2,
  rarity: 'magic',
  affixes: [{ affixId: 'of_the_leech', tier: 1, values: [3] }],
  stack: 1,
  rotated: false,
  sockets: ['rune_blood', null],
  coating: { oil: 'holy_water', fightsLeft: 2 },
};

const belt: ItemInstance = {
  id: 'i2',
  baseId: 'leather_belt',
  ilvl: 1,
  rarity: 'common',
  affixes: [],
  stack: 1,
  rotated: false,
  contents: {
    ...emptyGrid('item:i2', 3, 1, 'slots', { kinds: ['consumable', 'ammo', 'oil'], baseIds: ['torch'] }),
    owner: { itemId: 'i2', baseId: 'leather_belt' },
    items: [{ x: 0, y: 0, item: { id: 'i3', baseId: 'bandage', ilvl: 1, rarity: 'common', affixes: [], stack: 3, rotated: false } }],
  },
};

const scroll: ItemInstance = { id: 'i4', baseId: 'scroll_pyre', ilvl: 1, rarity: 'common', affixes: [], stack: 1, rotated: false, charges: 2 };

const tactics: TacticRule[] = [
  { id: 't1', enabled: true, when: [{ kind: 'selfHpPct', op: 'lt', value: 35 }], do: { kind: 'item', baseId: 'blood_vial' } },
  { id: 't2', enabled: true, when: [{ kind: 'enemyCount', op: 'gte', value: 3 }, { kind: 'corpsePresent', present: true }], do: { kind: 'spell', spellId: 'corpse_explosion' } },
  { id: 't3', enabled: true, when: [{ kind: 'always' }], do: { kind: 'skill', skillId: 'slash', prefer: 'lowestHp' } },
];

function heroCombatant(): Combatant {
  const hp = partHpSplit(100);
  return {
    id: HERO_COMBATANT_ID,
    side: 'hero',
    kind: 'hero',
    name: 'Ysolde',
    level: 3,
    tier: 'normal',
    tags: ['human'],
    rank: 1,
    size: 1,
    parts: BODY_PARTS.map((id) => ({
      id,
      role: id === 'head' ? 'head' : id === 'torso' ? 'torso' : id.startsWith('arm') ? 'arm' : 'leg',
      name: id,
      hp: hp[id],
      maxHp: hp[id],
      armor: 2,
      hitWeight: 10,
      condition: 'ok',
      vital: id === 'head' || id === 'torso',
      severable: id !== 'head' && id !== 'torso',
    })),
    eyes: { eyeL: 'intact', eyeR: 'injured' },
    hp: 100,
    maxHp: 100,
    essence: 5,
    maxEssence: 10,
    stress: 40,
    stats: zeroStats(),
    conditional: [{ target: 'damage', kind: 'increased', value: 25, when: { versusTags: ['beast', 'undead'] } }],
    rules: ['blood_magic'],
    triggers: [{ on: 'crit', effects: [{ kind: 'status', status: 'bleed', duration: 3, severity: 'heavy' }] }],
    statuses: [{ status: 'bleed', duration: 2, stacks: 1, potency: 2, severity: 'light', part: 'armL' }],
    buffs: [],
    gauge: 400,
    turns: 2,
    cooldowns: { lunge: 1 },
    alive: true,
    deathsDoor: false,
    corpse: false,
  };
}

function sampleState(): GameState {
  const state = emptyGameState(1234);
  const hero = blankHero({ name: 'Ysolde', origin: 'hunter' });
  hero.level = 3;
  hero.tactics = tactics;
  hero.inventory.equipment.mainHand = sword;
  hero.inventory.equipment.belt = belt;
  hero.inventory.scrolls = [scroll];
  hero.inventory.pockets.items.push({ x: 1, y: 0, item: { id: 'i5', baseId: 'crypt_key', ilvl: 1, rarity: 'common', affixes: [], stack: 1, rotated: false } });
  hero.body.eyes.eyeR = 'injured';
  hero.body.wounds.push({ id: 'w1', type: 'eyeInjured', eye: 'eyeR', roomsUntreated: 1, treated: false });
  hero.body.prosthetics.legL = 'peg_leg';
  hero.mind.traumas = ['hemophobia', 'hardened'];
  hero.statuses = [{ status: 'bleed', duration: -1, stacks: 1, potency: 2, severity: 'light', part: 'armL' }];
  state.hero = hero;
  state.village.shops.market = { id: 'market', offers: [{ item: { ...scroll, id: 'i6' }, price: 40, stock: -1 }], buyback: [], restockedAt: 0 };

  const fight: CombatState = {
    id: 'c1',
    rng: seedRng('fight'),
    context: { seed: 9, light: 58, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true },
    turn: 4,
    combatants: [heroCombatant()],
    queue: [{ kind: 'useBeltItem', slot: 0 }, { kind: 'flee' }],
    light: 57,
    tactics,
    outcome: null,
    result: null,
    started: true,
  };

  state.run = {
    id: 'r1',
    seed: 77,
    rng: seedRng(77),
    dungeon: 'ossuary',
    depth: 1,
    status: 'room',
    map: {
      dungeon: 'ossuary',
      depth: 1,
      seed: 77,
      rows: 2,
      nodes: [
        { id: 'n0', row: 0, col: 0, type: 'combat', next: ['n1'], revealed: true, visited: true, jx: 0.1, jy: -0.2 },
        { id: 'n1', row: 1, col: 0, type: 'boss', next: [], revealed: true, visited: false, jx: 0, jy: 0 },
      ],
      bossId: 'n1',
    },
    position: 'n0',
    room: {
      nodeId: 'n0',
      type: 'combat',
      seed: 5,
      variant: 2,
      phase: 'combat',
      detail: { type: 'combat', encounter: { enemies: [{ id: 'ghoul', rank: 1, level: 1 }] }, ambush: 'none' },
      prompt: null,
      combat: fight,
      loot: emptyGrid('loot', 6, 4),
      log: [{ text: 'Something gnaws in the dark.', tone: 'info' }],
    },
    light: 58,
    hunger: freshHunger(),
    buffs: [{ id: 'b1', name: 'Blessing of Ash', bonus: { modifiers: [{ target: 'resistOccult', kind: 'flat', value: 10 }] }, roomsLeft: 3, positive: true }],
    counters: emptyRunCounters(),
    seenEvents: ['weeping_statue'],
  };
  return state;
}

describe('contract', () => {
  it('a full GameState is plain JSON', () => {
    const state = sampleState();
    const copy = JSON.parse(JSON.stringify(state)) as GameState;
    expect(copy).toEqual(state);
    expect(copy.version).toBe(GAME_STATE_VERSION);
    expect(structuredClone(state)).toEqual(state);
  });

  it('defaults are complete', () => {
    expect(Object.keys(zeroStats()).sort()).toEqual([...STAT_KEYS].sort());
    expect(Object.keys(blankHero().inventory.equipment).sort()).toEqual([...EQUIP_SLOTS].sort());
    const b = healthyBody(100);
    expect(BODY_PARTS.map((p) => b.parts[p].hp)).toEqual([12, 36, 13, 13, 13, 13]);
    for (const hp of [1, 7, 33, 99, 100, 101, 250, 999]) {
      expect(Object.values(partHpSplit(hp)).reduce((a, c) => a + c, 0)).toBe(hp);
    }
    expect(neutralComputedStats().stats.maxHp).toBe(0);
    expect(emptyGameState().village.gold).toBe(250);
    expect(emptyGameState().village.stash).toMatchObject({ w: 10, h: 12 });
    expect(defaultSettings().gore).toBe('full');
  });

  it('events and definitions type-check against the unions', () => {
    const events: CombatEvent[] = [
      { type: 'turnStart', actor: HERO_COMBATANT_ID, turn: 1 },
      { type: 'skillUsed', actor: HERO_COMBATANT_ID, skillId: 'rend_limb', targets: ['e1'], anim: 'swing_heavy', source: 'tactic' },
      { type: 'hit', actor: HERO_COMBATANT_ID, target: 'e1', part: 'armL', crit: true },
      { type: 'damage', actor: HERO_COMBATANT_ID, target: 'e1', part: 'armL', amount: 14, mitigated: 2, damageType: 'slash', crit: true, hp: 6, source: 'skill' },
      { type: 'partDamaged', target: 'e1', part: 'armL', hp: 0, maxHp: 8, condition: 'severed', previous: 'mangled' },
      { type: 'dismember', actor: HERO_COMBATANT_ID, target: 'e1', part: 'armL', role: 'arm', kind: 'sever', intensity: 2 },
      { type: 'log', text: "The ghoul's arm comes away in a ribbon of black blood.", tone: 'gore' },
    ];
    const runEvents: RunEvent[] = [{ type: 'light', delta: -6, light: 52, band: 'dim' }];
    const skill: SkillDef = {
      id: 'enemy_ghoul_claw',
      name: 'Rending Claws',
      description: '',
      source: 'enemy',
      target: { side: 'enemy', ranks: [1], scope: 'single' },
      accuracy: 85,
      effects: [
        { kind: 'damage', damageType: 'slash', amount: { min: 4, max: 7 } },
        { kind: 'wound', wound: 'eyeInjured', chance: 0.1, part: 'head' },
        { kind: 'stress', amount: 6 },
      ],
      anim: 'claw',
    };
    const spell: SpellDef = {
      id: 'eldritch_gaze',
      name: 'Eldritch Gaze',
      description: '',
      tags: ['void'],
      requirements: { attributes: { INT: 14 }, sight: true, freeHand: true, stressMin: 100 },
      target: { side: 'enemy', ranks: [1, 2, 3, 4], scope: 'all' },
      effects: [{ kind: 'damage', damageType: 'occult', amount: { min: 6, max: 10, scale: 'spell' } }],
      scrollCharges: 2,
      tomeCost: { essence: 6, cooldown: 3 },
      anim: 'cast',
      sfx: 'spell_occult',
    };
    const enemy: EnemyDef = {
      id: 'bone_rat_swarm',
      name: 'Bone Rat Swarm',
      description: '',
      tier: 'normal',
      bodyPlan: 'swarm',
      tags: ['undead', 'beast', 'swarm'],
      size: 1,
      stats: { maxHp: 18, speed: 120 },
      scaling: { hpPct: 20, damagePct: 12 },
      parts: [{ id: 'mass', role: 'mass', name: 'the swarm', hpShare: 100, hitWeight: 1, armor: 0, vital: true, severable: false }],
      skills: [{ skillId: 'enemy_swarm_gnaw', weight: 1 }],
      preferredRanks: [1, 2],
      leavesCorpse: false,
      xp: 12,
    };
    const base: ItemBaseDef = {
      id: 'scroll_case',
      name: 'Scroll Case',
      description: '',
      kind: 'container',
      size: { w: 1, h: 2 },
      maxStack: 1,
      container: { w: 1, h: 4, mode: 'cells', filter: { kinds: ['scroll'] } },
      tags: [],
      value: 60,
      dropWeight: 2,
      canHaveAffixes: false,
    };
    const node: TreeNodeDef = {
      id: 'blood_magic',
      kind: 'keystone',
      name: 'Blood Magic',
      description: 'Spells cost HP instead of essence.',
      x: 0,
      y: 400,
      links: ['start_occultist'],
      bonus: { rules: ['blood_magic'] },
      keystone: 'blood_magic',
    };
    expect(events).toHaveLength(7);
    expect([runEvents.length, skill.id, spell.id, enemy.id, base.id, node.id]).toBeTruthy();
  });

  it('the sim API surface exists: every contracted function is exported by its area', () => {
    // Phase 2 owners replace the bodies; these names are what UI and other areas import. Add, never remove.
    const surface: Record<string, [Record<string, unknown>, string[]]> = {
      stats: [stats, ['xpToNext', 'originAttributes', 'createHero', 'grantXp', 'applyModifiers', 'collectModifiers', 'computeStats', 'unmetRequirements', 'allocatableNodes', 'canAllocate', 'allocateNode', 'canRefund', 'refundNode', 'pathToNode']],
      body: [body, ['partMaxHp', 'createBody', 'totalHp', 'clampBody', 'applyDamageToPart', 'healBody', 'severLimb', 'damageEye', 'isBlind', 'eyeState', 'usableHands', 'canFlee', 'addWound', 'treatWoundWithItem', 'healWound', 'tickWounds', 'fitProsthetic', 'validateBody', 'addStress', 'virtueChance', 'cureAffliction', 'addTrauma', 'removeTrauma', 'bodyModifiers', 'tickPersistentStatuses']],
      items: [items, ['createItem', 'generateItem', 'rollLoot', 'baseOf', 'itemSize', 'itemName', 'itemTags', 'itemBonus', 'itemValue', 'describeItem', 'canStack', 'equipmentSynergies', 'equipmentBonuses']],
      inventory: [inventory, ['createGrid', 'acceptsItem', 'occupancy', 'canPlaceInGrid', 'placeInGrid', 'removeFromGrid', 'findSpace', 'autoPlace', 'rotateInGrid', 'heroGrids', 'carriedItems', 'countItems', 'consumeItems', 'canEquip', 'stow', 'syncScrollSlots', 'loseCarried', 'findGrid', 'findItem', 'canAccess', 'canPlace', 'moveItem', 'equip', 'unequip', 'rotate', 'splitStack', 'quickMove', 'discard', 'prepareScroll', 'unprepareScroll']],
      combat: [combat, ['createCombat', 'next', 'command', 'isOver', 'createEngine', 'simulateFight', 'previewTurnOrder', 'heroCombatant', 'livingEnemies', 'availableSkills', 'checkSpellRequirements', 'evaluateTactics', 'fleeChance', 'validateTactics', 'setTactics']],
      dungeon: [dungeon, ['generateLevel', 'validateLevel', 'getNode', 'availableMoves', 'lightBand', 'rollEncounter', 'generateRoom', 'roomPrompt', 'ambushChance']],
      run: [run, ['newGame', 'loadoutWarnings', 'enterDungeon', 'moveTo', 'resolveRoom', 'advanceCombat', 'commandCombat', 'useItem', 'leaveRoom', 'canExtract', 'descend', 'extract', 'die', 'returnToVillage']],
      village: [village, ['createVillage', 'stockShop', 'restockShops', 'getShopState', 'buyPrice', 'sellPrice', 'buy', 'sell', 'vaultUpgrade', 'upgradeVault', 'upgradePouch', 'listServices', 'treat', 'depositCoins', 'withdrawCoins']],
    };
    for (const [area, [mod, names]] of Object.entries(surface)) {
      for (const name of names) expect(typeof mod[name], `sim/${area}.${name}`).toBe('function');
    }
  });

  it('an unimplemented stub fails loudly and names itself', () => {
    // `notImplemented` is what every stub body calls; this is the error Phase 1 callers (the app shell) handle.
    let thrown: unknown;
    try {
      notImplemented('sim/stats.computeStats');
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(NotImplementedError);
    expect(isNotImplemented(thrown)).toBe(true);
    expect((thrown as Error).message).toBe('not implemented: sim/stats.computeStats');
    expect(isNotImplemented(new TypeError('x'))).toBe(false);
  });
});
