/**
 * Expedition flow (GDD §2, §9, ADR 0007): enter, move, leave rooms, descend, extract, die, return.
 * Rules and numbers: docs/systems/world.md "Run flow".
 */
import { hashSeed, rngFrom, seedRng } from '../../core/rng';
import { nextId } from '../../core/ids';
import { DEATH_FEE_BANK_SHARE_PCT, DEATH_FEE_MIN, DEATH_FEE_PCT, DEBT_CAP, LIGHT_DECAY_PER_ROOM, LIGHT_MAX, MVP_DUNGEONS, type DungeonId, type ItemBaseId, type TraumaId } from '../../data/ids';
import { DUNGEON_DEFS, findDungeon } from '../../data/dungeons';
import { baseOf, createItem, foundPortion, itemValue } from '../items';
import { autoPlace, canEquip, carriedItems, consumeItems, countItems, loseCarried, stow } from '../inventory';
import { addStress, addTrauma, clearVirtue, healBody, healWound, tickPersistentStatuses, tickWounds } from '../body';
import { emptyRunCounters, freshHunger } from '../defaults';
import type { DeathCause, ExtractionMethod, FloodDef, GameState, ItemInstance, Result, RoomId, RunEvent, RunState, RunSummary } from '../types';
import { availableMoves, findNode, generateLevel, getNode, revealAhead } from '../dungeon/level';
import { lightBand, lightEffects } from '../dungeon/light';
import { effectiveLight } from '../dungeon/checks';
import { generateRoom } from '../dungeon/rooms';
import { lookupEvent } from '../dungeon/events';
import { restockShops } from '../village';
import { bankCarriedCoins, debtEvent, normalizeDebt } from '../village/coins';
import { woundSurgeonCost } from '../village/registry';
import { stressReliefPrice } from '../village/services';
import { fail, gridItems, ok } from '../village/util';
import { damageHero, genCtx, heroOf, heroStress, settleHero, statsOf, totalHp, xpHero } from './hero';
import { startFight } from './fight';
import { applyEffects, newEnv } from './effects';
import { stowOrDrop } from './loot';
import { springTrap } from './rooms';
import { companyAtExtraction, companyHome, companyWhenHeroFalls, feedCompany, hasCompany, payWages } from '../party';
import { isPermadeath } from './permadeath';

/** XP for every room left: 18 × depth (with sim-combat's XP_MULT 4 on fights) — a depth-1 clear brings a new hero to about level 3 by the boss (ruling #801). */
export const ROOM_XP_PER_DEPTH = 18;
/** Bonus XP when a boss dies: 40 × depth. */
export const BOSS_XP_PER_DEPTH = 40;
/** Starvation each room while starving: 5% of max HP to the torso and 8 stress. */
export const STARVATION_HP_PCT = 5;
export const STARVATION_STRESS = 8;
/** HP the Gravedigger patches a dead hero up to (percent of max). */
export const DEATH_PATCH_HP_PCT = 25;
/** What the Gravedigger leaves in the stash after a death (R4b, #709), as charity. */
export const BURIAL_KIT: readonly (readonly [ItemBaseId, number])[] = [
  // R6 (#907): something to carry it in — a naked hero has only 1×1 pockets and the torch bundle is 1×2
  ['rope_belt', 1],
  ['satchel', 1],
  ['rusted_shortsword', 1],
  ['tattered_robe', 1],
  ['ration', 1],
  ['torch_bundle', 1],
];
/** Stress a dead hero comes back with at most. */
export const DEATH_STRESS_CAP = 50;

export const runSeed = (state: GameState): number => hashSeed(state.seed, 'run', state.meta.expeditions);
export const levelSeed = (run: RunState, depth: number): number => hashSeed(run.seed, 'level', run.dungeon, depth);

function requireRun(state: GameState): RunState | null {
  return state.hero && state.run ? state.run : null;
}

// --- enter --------------------------------------------------------------------------------------------------------

/**
 * Is the dungeon open at the Gate? Listed in `village.unlockedDungeons`, or its own rule holds (`DungeonDef.unlock`,
 * ADR 0029: the Drowned Abbey opens once the first boss of the Crimson Cathedral is dead). Reading the rule from
 * `village.progress` keeps saves made before the dungeon existed valid: no migration, the Gate just opens.
 * Says nothing about `DungeonDef.available`.
 */
export function isDungeonUnlocked(state: Pick<GameState, 'village'>, dungeon: DungeonId): boolean {
  const v = state.village;
  if (v.unlockedDungeons.includes(dungeon)) return true;
  const rule = findDungeon(dungeon)?.unlock;
  return !!rule && (v.progress[rule.dungeon] ?? 0) >= rule.depth;
}

export function enterDungeon(state: GameState, dungeon: DungeonId): Result<RunEvent[]> {
  if (!state.hero) return fail('invalid', 'no hero');
  if (state.run) return fail('not_in_village');
  const def = findDungeon(dungeon);
  if (!def || !def.available) return fail('unavailable', 'that dungeon is not open');
  if (!isDungeonUnlocked(state, dungeon)) return fail('locked');
  // an unlock read from progress (a save older than the dungeon) is written down on first entry
  if (!state.village.unlockedDungeons.includes(dungeon)) state.village.unlockedDungeons.push(dungeon);
  const seed = runSeed(state);
  const rng = seedRng(hashSeed(seed, 'run'));
  const run: RunState = {
    id: nextId(state.ids, 'run'),
    seed,
    rng,
    dungeon,
    depth: 1,
    status: 'map',
    map: generateLevel(dungeon, 1, hashSeed(seed, 'level', dungeon, 1)),
    position: null,
    room: null,
    light: LIGHT_MAX,
    hunger: freshHunger(rngFrom(rng).int(5, 7)),
    buffs: [],
    counters: emptyRunCounters(),
    seenEvents: [],
    start: { level: state.hero.level, traumas: [...state.hero.mind.traumas] },
  };
  state.run = run;
  const events: RunEvent[] = [
    { type: 'runStarted', dungeon, depth: 1 },
    { type: 'light', delta: 0, light: run.light, band: lightBand(run.light) },
  ];
  // ADR 0030: the company is paid when it marches; whoever is not paid leaves
  payWages(state, events);
  return ok(events);
}

// --- move ---------------------------------------------------------------------------------------------------------

/**
 * The light a flooded room takes from THIS hero's torch on the way in (ADR 0029): `flood.lightLoss`, halved (rounded
 * up) by `lantern_bearer` like the room's own decay. The one number the sim charges and the map's tooltip shows.
 */
export function floodLightLoss(state: GameState, flood: FloodDef): number {
  return state.hero && statsOf(state).rules.includes('lantern_bearer') ? Math.ceil(flood.lightLoss / 2) : flood.lightLoss;
}

/** The flood of the room the hero stands in (ADR 0029): the dungeon's `FloodDef` when its node is flooded, else null. */
export function roomFlood(run: RunState): FloodDef | null {
  const flood = findDungeon(run.dungeon)?.flood;
  if (!flood || !run.position) return null;
  return findNode(run.map, run.position)?.flooded ? flood : null;
}

/** Per room entered: light, buffs, hunger, wounds, persistent statuses, carried curses, darkness. */
function enterRoomTicks(state: GameState, events: RunEvent[]): DeathCause | null {
  const run = state.run as RunState;
  const hero = heroOf(state);
  const ctx = genCtx(state);
  const rng = rngFrom(run.rng);

  // light (`lantern_bearer`: half as fast)
  const before = run.light;
  const decay = statsOf(state).rules.includes('lantern_bearer') ? Math.ceil(LIGHT_DECAY_PER_ROOM / 2) : LIGHT_DECAY_PER_ROOM;
  run.light = Math.max(0, run.light - decay);
  events.push({ type: 'light', delta: run.light - before, light: run.light, band: lightBand(run.light) });
  // a flooded room (ADR 0029, `DungeonDef.flood`): the torch gutters in the spray (`lantern_bearer` halves this too)
  const flood = roomFlood(run);
  if (flood) {
    const wet = run.light;
    run.light = Math.max(0, run.light - floodLightLoss(state, flood));
    events.push({ type: 'log', text: flood.text, tone: 'info' });
    if (run.light !== wet) events.push({ type: 'light', delta: run.light - wet, light: run.light, band: lightBand(run.light) });
  }

  // run buffs counted in rooms
  for (const b of [...run.buffs]) {
    if (b.roomsLeft === undefined) continue;
    b.roomsLeft -= 1;
    if (b.roomsLeft <= 0) {
      run.buffs = run.buffs.filter((x) => x !== b);
      events.push({ type: 'buff', buff: b, gained: false });
    }
  }

  // hunger
  const h = run.hunger;
  h.roomsSinceMeal += 1;
  if (h.roomsSinceMeal >= h.nextMealAt) {
    if (countItems(hero, 'ration') > 0 && consumeItems(hero, 'ration', 1).ok) {
      h.roomsSinceMeal = 0;
      h.nextMealAt = rng.int(5, 7);
      h.starving = false;
      events.push({ type: 'hunger', ate: true, starving: false, rationsLeft: countItems(hero, 'ration') });
      events.push({ type: 'itemLost', baseId: 'ration', count: 1, reason: 'used' });
    } else {
      if (!h.starving) events.push({ type: 'hunger', ate: false, starving: true, rationsLeft: 0 });
      h.starving = true;
    }
    // ADR 0030: the company eats when the hero does (or goes hungry)
    feedCompany(state, events);
  }
  if (h.starving) {
    const maxHp = statsOf(state).stats.maxHp;
    events.push({ type: 'log', text: 'Hunger gnaws at you from the inside.', tone: 'stress' });
    if (damageHero(state, Math.max(2, Math.round((maxHp * STARVATION_HP_PCT) / 100)), 'blunt', events, 'torso')) return 'starvation';
    if (heroStress(state, STARVATION_STRESS, 'hunger', events)) return 'heartAttack';
  }

  // wounds and persistent statuses
  const ticked = tickWounds(hero.body, ctx);
  for (const w of ticked.added) {
    const e: RunEvent = { type: 'wound', wound: w.type };
    if (w.part) e.part = w.part;
    if (w.eye) e.eye = w.eye;
    events.push(e);
  }
  for (const w of ticked.removed) {
    const e: RunEvent = { type: 'woundTreated', wound: w.type, removed: true };
    if (w.part) e.part = w.part;
    events.push(e);
  }
  const statusesBefore = hero.statuses.map((s) => s.status);
  const hpBefore = totalHp(hero);
  const tick = tickPersistentStatuses(hero, statsOf(state).stats.maxHp, ctx);
  if (tick.damage > 0) {
    const bleeding = statusesBefore.includes('bleed');
    const rotting = statusesBefore.includes('blight');
    const type = bleeding ? 'slash' : 'blight';
    const amount = Math.min(tick.damage, hpBefore);
    events.push({ type: 'damage', part: 'torso', amount, damageType: type, hp: hero.body.parts.torso.hp });
    // name the source (play-opus #677): the HP lost between rooms is not a mystery
    const what = bleeding && rotting ? 'Bleeding and blight cost' : bleeding ? 'Your bleeding costs' : 'The blight in your blood costs';
    events.push({ type: 'log', text: `${what} you ${amount} HP on the way (torso ${hero.body.parts.torso.hp}).`, tone: 'wound' });
  }
  for (const s of tick.expired) events.push({ type: 'statusExpired', status: s });
  // (damage over time never rolls the deathblow: it wears the hero down to Death's Door, only blows kill)

  // generic `roomEntered` triggers of the build (grave_pact: +3 stress …)
  const roomTriggers = statsOf(state).triggers.filter((t) => t.on === 'roomEntered' && t.when?.inCombat !== true);
  if (roomTriggers.length > 0) {
    const env = newEnv('event');
    for (const t of roomTriggers) {
      if (t.chance !== undefined && !rng.chance(t.chance)) continue;
      applyEffects(state, t.effects, env);
      if (env.dead) break;
    }
    events.push(...env.events);
    if (env.dead) return env.dead;
    if (env.pending.length > 0) stowOrDrop(state, env.pending, events);
  }

  // carried curses (cursed_idol) and darkness
  let carriedStress = 0;
  for (const item of carriedItems(hero)) carriedStress += (baseOf(item).carriedStressPerRoom ?? 0) * Math.max(1, item.stack);
  if (carriedStress > 0 && heroStress(state, carriedStress, 'item', events)) return 'heartAttack';
  const stats = statsOf(state);
  if (!stats.rules.includes('ignore_darkness_stress')) {
    const dark = lightEffects(effectiveLight(state, stats)).roomStress;
    if (dark > 0 && heroStress(state, dark, 'darkness', events)) return 'heartAttack';
  }
  return null;
}

export function moveTo(state: GameState, roomId: RoomId): Result<RunEvent[]> {
  const run = requireRun(state);
  if (!run) return fail('not_in_run');
  const events: RunEvent[] = [];
  if (run.status !== 'map' && run.status !== 'room') return fail('invalid', `cannot move while ${run.status}`);
  // validate before leaving the current room, so a refused move changes nothing
  if (!availableMoves(run.map, run.position).includes(roomId)) return fail('invalid', 'not reachable from here');
  if (run.status === 'room') {
    const room = run.room;
    if (!room || room.phase === 'combat') return fail('in_combat');
    if (room.type === 'boss' && room.phase === 'prompt') return fail('invalid', 'the boss bars the way');
    if (room.detail.type === 'trap' && room.detail.detected && !room.detail.sprung) return fail('invalid', 'the trap still bars the way');
    const left = leaveRoom(state);
    if (!left.ok) return left;
    events.push(...left.value);
  }
  if (run.status !== 'map') return fail('invalid', `cannot move while ${run.status}`);
  if (!availableMoves(run.map, run.position).includes(roomId)) return fail('invalid', 'not reachable from here');
  const node = getNode(run.map, roomId);
  node.visited = true;
  node.revealed = true;
  run.previous = run.position;
  run.position = roomId;
  run.counters.roomsEntered += 1;
  revealAhead(run.map, node.row);
  events.push({ type: 'roomEntered', nodeId: roomId, roomType: node.type });

  const death = enterRoomTicks(state, events);
  if (death) {
    events.push(...die(state, death));
    return ok(events);
  }

  const room = generateRoom(state, roomId);
  run.room = room;
  run.status = 'room';
  // settle the hero now (maxima, scroll slots: overflow goes to this room's loot) before any fight starts
  settleHero(state, events);
  const d = room.detail;
  if ('eventId' in d) {
    const def = lookupEvent(d.eventId);
    if (def.once && !run.seenEvents.includes(def.id)) run.seenEvents.push(def.id);
  }
  if (d.type === 'combat' || d.type === 'elite') {
    events.push(...startFight(state, d.encounter, d.ambush, true));
  } else if (d.type === 'trap' && !d.detected) {
    events.push(...springTrap(state));
  } else if (d.type === 'trap') {
    getNode(run.map, roomId).trapDetected = true; // remembered for the level (contract-9)
  }
  return ok(events);
}

// --- leave --------------------------------------------------------------------------------------------------------

export function leaveRoom(state: GameState): Result<RunEvent[]> {
  const run = requireRun(state);
  if (!run) return fail('not_in_run');
  const room = run.room;
  if (run.status !== 'room' || !room) return fail('invalid', 'not in a room');
  if (room.phase === 'combat') return fail('in_combat');
  if (room.type === 'boss' && room.phase === 'prompt') return fail('invalid', 'the boss bars the way');
  // ruling R2 (#661): a detected trap must be disarmed, edged past or turned back from
  if (room.detail.type === 'trap' && room.detail.detected && !room.detail.sprung) return fail('invalid', 'the trap still bars the way');
  const events: RunEvent[] = [];
  run.counters.roomsCleared += 1;
  events.push({ type: 'roomCleared', nodeId: room.nodeId });

  xpHero(state, ROOM_XP_PER_DEPTH * run.depth, events);
  const lootLeft = room.loot ? room.loot.items.length : 0;
  if (lootLeft > 0) events.push({ type: 'log', text: `You leave ${lootLeft} thing${lootLeft === 1 ? '' : 's'} behind for the dark.`, tone: 'loot' });
  const bossDown = room.type === 'boss' && room.phase !== 'prompt';
  run.room = null;
  run.status = bossDown ? 'aftermath' : 'map';
  return ok(events);
}


// --- extraction -------------------------------------------------------------------------------------------------

export function extractionMethods(state: GameState): ExtractionMethod[] {
  const run = requireRun(state);
  if (!run || run.status === 'dead' || run.status === 'extracted') return [];
  const out: ExtractionMethod[] = [];
  if (run.status === 'aftermath') out.push('boss');
  const room = run.room;
  const inFight = room?.phase === 'combat';
  if (run.status === 'room' && room && room.type === 'exit' && !inFight) out.push('exit');
  if (!inFight && countItems(heroOf(state), 'return_bell') > 0) out.push('return_bell');
  return out;
}

export function canExtract(state: GameState): ExtractionMethod | null {
  return extractionMethods(state)[0] ?? null;
}

interface Tally {
  items: RunSummary['items'];
  value: number;
}

/** Items plus everything nested in them, each once. */
export function flatten(items: readonly ItemInstance[]): ItemInstance[] {
  const seen = new Set<string>();
  const out: ItemInstance[] = [];
  const add = (i: ItemInstance): void => {
    if (seen.has(i.id)) return;
    seen.add(i.id);
    out.push(i);
  };
  for (const i of items) {
    add(i);
    if (i.contents) for (const c of gridItems(i.contents)) add(c);
  }
  return out;
}

function tally(items: readonly ItemInstance[], expand = true): Tally {
  const map = new Map<string, RunSummary['items'][number]>();
  let value = 0;
  for (const i of expand ? flatten(items) : items) {
    if (i.baseId === 'gold_coins') continue;
    value += itemValue(i);
    const key = `${i.baseId}|${i.rarity}`;
    const row = map.get(key);
    if (row) row.count += i.stack;
    else map.set(key, { baseId: i.baseId, rarity: i.rarity, count: i.stack });
  }
  return { items: [...map.values()], value };
}

/** A wound that passes by itself (a timed condition), not one that needs treatment. */
const isCondition = (w: { type: string; roomsLeft?: number }): boolean => w.type === 'deathsDoorRecovery' || w.roomsLeft !== undefined;

function summary(state: GameState, outcome: 'extracted' | 'dead', gold: number, t: Tally, extra: Partial<RunSummary>): RunSummary {
  const run = state.run as RunState;
  const hero = heroOf(state);
  const start = run.start ?? { level: hero.level, traumas: [] };
  const traumasGained: TraumaId[] = hero.mind.traumas.filter((x) => !start.traumas.includes(x));
  const s: RunSummary = {
    outcome,
    dungeon: run.dungeon,
    depth: run.depth,
    counters: { ...run.counters },
    gold,
    items: t.items,
    itemsValue: t.value,
    levelsGained: hero.level - start.level,
    traumasGained,
    // contract-7: timed conditions (Death's Door recovery…) are listed apart from the wounds
    wounds: hero.body.wounds.filter((w) => !isCondition(w)).map((w) => w.type),
    conditions: hero.body.wounds.filter(isCondition).map((w) => w.type),
    ...extra,
  };
  return s;
}

export function extract(state: GameState, method: ExtractionMethod): Result<RunEvent[]> {
  const run = requireRun(state);
  if (!run) return fail('not_in_run');
  if (!extractionMethods(state).includes(method)) return fail('unavailable', `cannot extract by ${method} now`);
  const events: RunEvent[] = [];
  performExtract(state, method, events, method === 'return_bell');
  return ok(events);
}

/** Leave the dungeon alive (no validation): deposit coins, summary, status `extracted`. */
export function performExtract(state: GameState, method: ExtractionMethod, events: RunEvent[], consumeBell: boolean): void {
  const run = state.run as RunState;
  const hero = heroOf(state);
  if (consumeBell && consumeItems(hero, 'return_bell', 1).ok) {
    events.push({ type: 'itemLost', baseId: 'return_bell', count: 1, reason: 'used' });
    events.push({ type: 'log', text: 'The bell tolls once. Hands you cannot see drag you upward through the earth.', tone: 'info' });
  }
  // found units only: a stack that merged found and carried-in units counts its `foundUnits`
  const found = tally(flatten(carriedItems(hero)).flatMap((i) => foundPortion(i) ?? []), false);
  // carried coins are banked, the Gravedigger's debt first (contract-4)
  const settled = bankCarriedCoins(state, events);
  const gold = settled.banked;
  run.room = null;
  run.status = 'extracted';
  run.ended = { outcome: 'extracted', method };
  state.meta.extractions += 1;
  const extra: Partial<RunSummary> = { method };
  if (hasCompany(state) || (run.fallen?.length ?? 0) > 0) extra.company = companyAtExtraction(state);
  if (settled.repaid > 0) extra.debtRepaid = settled.repaid;
  if ((state.village.debt ?? 0) > 0 || settled.repaid > 0) extra.debt = state.village.debt ?? 0;
  const s = summary(state, 'extracted', gold, found, extra);
  state.lastRun = s;
  events.push({ type: 'extracted', method, summary: s });
}

// --- death --------------------------------------------------------------------------------------------------------

/** The Gravedigger's fee for a patch-up whose Surgeon + Chapel price would be `treatments` (contract-4). */
export function deathFee(treatments: number): number {
  return Math.max(DEATH_FEE_MIN, Math.round((Math.max(0, treatments) * DEATH_FEE_PCT) / 100));
}

export function die(state: GameState, cause: DeathCause): RunEvent[] {
  const run = requireRun(state);
  if (!run || run.status === 'dead' || run.status === 'extracted') return [];
  const hero = heroOf(state);
  const events: RunEvent[] = [];
  const lost = loseCarried(hero);
  const t = tally(lost);
  let coins = 0;
  for (const i of flatten(lost)) if (i.baseId === 'gold_coins') coins += i.stack;
  for (const row of t.items) events.push({ type: 'itemLost', baseId: row.baseId, count: row.count, reason: 'death' });
  if (coins > 0) events.push({ type: 'gold', delta: -coins, reason: 'lost' });
  if (isPermadeath(state)) return dieForGood(state, run, cause, coins, t, events);
  // a negative trauma from the ordeal (ADR 0007)
  const ctx = genCtx(state);
  const before = [...hero.mind.traumas];
  addTrauma(hero.mind, 'randomNegative', ctx.rng);
  const gained = hero.mind.traumas.filter((x) => !before.includes(x));
  for (const g of gained) events.push({ type: 'trauma', trauma: g, gained: true });
  // the Gravedigger's back-alley stitching: every wound the Surgeon could mend is mended (severed limbs and lost
  // eyes stay: prosthetics); the mind is wrung out to at most DEATH_STRESS_CAP — the trauma is what remains.
  // It is not free (contract-4): he bills DEATH_FEE_PCT % of what the Surgeon and the Chapel would have charged for
  // exactly that, at least DEATH_FEE_MIN, from banked gold; what cannot be paid becomes debt.
  let treatments = 0;
  for (const w of [...hero.body.wounds]) {
    if (w.type === 'deathsDoorRecovery') continue;
    const price = woundSurgeonCost(w.type);
    if (price !== undefined && healWound(hero.body, w.id).ok) treatments += price;
  }
  if (hero.mind.stress > DEATH_STRESS_CAP) {
    treatments += stressReliefPrice(hero.mind.stress - DEATH_STRESS_CAP);
    addStress(hero.mind, DEATH_STRESS_CAP - hero.mind.stress, { stressResist: 0, virtueChance: 0, reason: 'relief' }, ctx.rng);
  }
  // contract-10 (R7, #907): he takes at most DEATH_FEE_BANK_SHARE_PCT % of the Vault, the rest becomes debt, and the
  // debt never exceeds DEBT_CAP — beyond it he writes the rest off (the trauma and the dearer prices remain)
  normalizeDebt(state); // an older save's debt beyond the cap is written off first
  const billed = deathFee(treatments);
  const paid = Math.min(billed, Math.floor((Math.max(0, state.village.gold) * DEATH_FEE_BANK_SHARE_PCT) / 100));
  state.village.gold -= paid;
  if (paid > 0) events.push(debtEvent(-paid, 'deathFee', state.village.debt ?? 0));
  const owed = state.village.debt ?? 0;
  const added = Math.min(billed - paid, DEBT_CAP - owed);
  const writtenOff = billed - paid - added;
  const fee = paid + added;
  state.village.debt = owed + added;
  if (added > 0) events.push(debtEvent(added, 'debtAdded', state.village.debt));
  const owedText = added > 0 ? `; ${added} of it is owed` : '';
  const offText = writtenOff > 0 ? `; he writes off ${writtenOff} he knows you will never pay` : '';
  events.push({ type: 'log', text: `The Gravedigger stitches you up and bills ${billed} gold${paid > 0 ? `, takes ${paid} from the Vault` : ''}${owedText}${offText}.`, tone: 'info' });
  // patched up to walk: Death's Door cleared by healing head and torso above 0
  const maxHp = statsOf(state).stats.maxHp;
  hero.statuses = [];
  healBody(hero.body, Math.round((maxHp * DEATH_PATCH_HP_PCT) / 100), maxHp, ctx, 'torso');
  healBody(hero.body, Math.max(1, Math.round(maxHp * 0.05)), maxHp, ctx, 'head');
  healBody(hero.body, Math.round((maxHp * DEATH_PATCH_HP_PCT) / 100), maxHp, ctx);
  // R4b (#709) never stranded: a burial kit waits in the stash (charity: worth 1 gold a unit to any merchant)
  // stash first; a piece that does not fit (full or fragmented stash) is put on the naked hero instead — the
  // equipment slots are empty after a death, the rest goes to the pockets; nothing in the stash is ever displaced
  const inStash: string[] = [];
  const onHero: string[] = [];
  const nowhere: string[] = [];
  for (const [baseId, count] of BURIAL_KIT) {
    const item = createItem(baseId, ctx, { count });
    item.charity = true;
    const label = baseId.replace(/_/g, ' ');
    if (autoPlace(state.village.stash, item).ok) {
      inStash.push(label);
      continue;
    }
    const slot = baseOf(item).slots?.find((sl) => hero.inventory.equipment[sl] === null && canEquip(hero, item, sl).ok);
    if (slot) {
      hero.inventory.equipment[slot] = item;
      onHero.push(label);
    } else if (stow(hero, item).ok) onHero.push(label);
    else nowhere.push(label);
  }
  const parts: string[] = [];
  if (inStash.length > 0) parts.push(`in your stash: ${inStash.join(', ')}`);
  if (onHero.length > 0) parts.push(`on you, the stash being full: ${onHero.join(', ')}`);
  if (nowhere.length > 0) parts.push(`nowhere for ${nowhere.join(', ')}`);
  events.push({ type: 'log', text: `The Gravedigger leaves a burial kit ${parts.join('; ')}.`, tone: 'info' });
  // ADR 0030: the company breaks when its captain falls — some get out, some do not
  const company = companyWhenHeroFalls(state, events);
  run.room = null;
  run.status = 'dead';
  run.ended = { outcome: 'dead', cause };
  state.meta.deaths += 1;
  const s = summary(state, 'dead', coins, t, { cause, deathFee: fee, feePaid: paid, debtAdded: added, debt: state.village.debt, ...(company.length > 0 ? { company } : {}) });
  state.lastRun = s;
  events.push({ type: 'died', cause, summary: s });
  return events;
}

/**
 * Permadeath (ADR 0028): nobody comes. No patch-up, no fee, no debt, no burial kit, no trauma: the hero stays where
 * he fell and the hunt is over (`returnToVillage` refuses; the app erases the save and records the Graveyard).
 */
function dieForGood(state: GameState, run: RunState, cause: DeathCause, coins: number, t: Tally, events: RunEvent[]): RunEvent[] {
  events.push({ type: 'log', text: 'No one comes down for you. The dead stay dead.', tone: 'death' });
  heroOf(state).statuses = [];
  run.room = null;
  run.status = 'dead';
  run.ended = { outcome: 'dead', cause };
  state.meta.deaths += 1;
  // ADR 0030: the company breaks all the same; the Graveyard only keeps the hero, the last screen says who got out
  const company = companyWhenHeroFalls(state, events);
  const s = summary(state, 'dead', coins, t, { cause, permadeath: true, ...(company.length > 0 ? { company } : {}) });
  state.lastRun = s;
  events.push({ type: 'died', cause, summary: s });
  return events;
}

// --- descend / return -------------------------------------------------------------------------------------------

export function descend(state: GameState): Result<RunEvent[]> {
  const run = requireRun(state);
  if (!run) return fail('not_in_run');
  if (run.status !== 'aftermath') return fail('invalid', 'only after the boss');
  run.depth += 1;
  run.counters.deepest = Math.max(run.counters.deepest, run.depth);
  run.map = generateLevel(run.dungeon, run.depth, levelSeed(run, run.depth));
  run.position = null;
  run.previous = null;
  run.attempts = {};
  run.room = null;
  run.status = 'map';
  return ok([{ type: 'descended', depth: run.depth }]);
}

export function returnToVillage(state: GameState): Result {
  const run = state.run;
  if (!run) return fail('not_in_run');
  if (run.status !== 'dead' && run.status !== 'extracted') return fail('invalid', 'the expedition is not over');
  if (run.status === 'dead' && isPermadeath(state)) return fail('invalid', 'the dead stay dead (permadeath)');
  const hero = heroOf(state);
  bankCarriedCoins(state);
  for (const item of [...carriedItems(hero), ...gridItems(state.village.stash)]) {
    delete item.foundThisRun;
    delete item.foundUnits;
  }
  // a night in Gravenhold: HP back (mangled limbs stay at 0 until treated), fight-born statuses gone,
  // the Death's Door recovery slept off, the virtue fades with the expedition (Mind docs).
  const maxHp = statsOf({ ...state, run: null }).stats.maxHp;
  hero.statuses = [];
  for (const w of [...hero.body.wounds]) if (w.type === 'deathsDoorRecovery') healWound(hero.body, w.id);
  healBody(hero.body, maxHp * 2, maxHp, { rng: seedRng(hashSeed(state.seed, 'rest', state.meta.expeditions)), ids: state.ids });
  clearVirtue(hero.mind);
  state.run = null;
  state.meta.expeditions += 1;
  restockShops(state);
  // ADR 0030: the company mends and a new roster waits at the Gate
  companyHome(state, true);
  return ok(undefined);
}

/** Unlock the next MVP dungeon after any boss kill; record progress. */
export function recordBossKill(state: GameState, events: RunEvent[]): void {
  const run = state.run as RunState;
  const v = state.village;
  v.progress[run.dungeon] = Math.max(v.progress[run.dungeon] ?? 0, run.depth);
  for (const d of MVP_DUNGEONS) {
    if (!v.unlockedDungeons.includes(d)) {
      v.unlockedDungeons.push(d);
      break;
    }
  }
  // dungeons with a rule of their own (ADR 0029): the Drowned Abbey after the Cathedral's first boss
  for (const def of DUNGEON_DEFS) {
    if (!def.unlock || !def.available || v.unlockedDungeons.includes(def.id) || !isDungeonUnlocked(state, def.id)) continue;
    v.unlockedDungeons.push(def.id);
    events.push({ type: 'log', text: `Word will reach Gravenhold before you do: the way to ${def.name} lies open.`, tone: 'boss' });
  }
  run.counters.bossesKilled += 1;
  state.meta.bossesKilled += 1;
  xpHero(state, BOSS_XP_PER_DEPTH * run.depth, events);
}
