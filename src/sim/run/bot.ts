/**
 * A simple bot that plays whole expeditions through the PUBLIC sim API (sim/run, sim/village, sim/inventory,
 * sim/stats), one action per `botStep`. Used by the integration test and by `pnpm sim:fuzz` (tools).
 *
 * Interface (agreed with tools):
 *   const bot = createBot(seed, policy?)          // plain JSON, keep it next to the state
 *   const step = botStep(state, bot)              // exactly one action; mutates state and bot
 *   playExpedition(state, bot, { maxSteps })      // village → dungeon → … → back in the village
 * `bot.memory` remembers failed attempts so a refused action is not retried forever.
 */
import { rngFrom, seedRng, type RngState } from '../../core/rng';
import { BODY_PARTS, LIGHT_BAND_MIN, MVP_DUNGEONS, RULE_FLAGS, type DungeonId, type HirelingClassId, type ItemBaseId, type ShopId } from '../../data/ids';
import { companyRoster, hire, hireFee, hirelingHp, hirelingMaxHp, hirelingPartMax, hirelingTreatments, partyMembers, treatHireling, wageOf, wagesDue } from '../party';
import { partMaxHp } from '../body';
import { findDungeon, getDungeon } from '../../data/dungeons';
import { allocatableNodes, allocateNodeIn, computeStats } from '../stats';
import { carriedItems, countItems, equip, quickMove } from '../inventory';
import { baseOf, durabilityFraction, wearState } from '../items';
import type { GameState, ItemInstance, Result, RunEvent } from '../types';
import { setTactics } from '../combat';
import { defaultTactics } from '../../data/skills';
import { availableMoves, getNode } from '../dungeon/level';
import { roomPrompt } from '../dungeon/rooms';
import { buy, buyPrice, getShopState, listServices, sell, sellPrice, treat } from '../village';
import { gridItems } from '../village/util';
import { advanceCombat, commandCombat, descend, enterDungeon, extract, extractionMethods, isDungeonUnlocked, leaveRoom, moveTo, resolveRoom, returnToVillage, useItem } from './index';

export interface BotPolicy {
  /** Descend after a boss only while depth < maxDepth. */
  maxDepth: number;
  /** Ring the return bell / take an exit below this HP percent. */
  extractBelowHpPct: number;
  /** 0..1: how readily the bot takes risky choices (curios, desecration, elites). */
  greed: number;
  /** Supplies to buy before each expedition. */
  supplies: Partial<Record<ItemBaseId, number>>;
  /** Gold kept in reserve in the village. */
  reserveGold: number;
  /** Ring the return bell instead of facing a boss below this hero level (+ depth − 1) … */
  bossMinLevel: number;
  /** … or below this HP percent. */
  bossMinHpPct: number;
  /** Try to flee a (non-boss) fight once below this HP percent or on Death's Door. */
  fleeBelowHpPct: number;
  /** Use the origin's default tactics (sim/combat `setTactics`) once in the village. */
  defaultTactics: boolean;
  /** A fight-avoiding player (#935): standard and elite rooms cost this much more on the path (0 = default). */
  fightAversion?: number;
  /**
   * post-MVP hirelings (ADR 0030). Omitted = the bot never hires (the measured single-hero proxy, unchanged).
   * With it, in the village it signs up to `max` hirelings of these classes in this order of preference whenever
   * the fee and one expedition's wages leave `reserve` gold (default 60) for supplies; it carries a ration more per
   * hireling and meal, and in the dungeon it gives a vial to a hireling below half HP when it has one to spare.
   */
  hire?: { classes: HirelingClassId[]; max: number; reserve?: number; fitPct?: number; matched?: boolean };
  /**
   * Where to go, when the Gate has opened it (ADR 0029: the abbey's expedition measure). Omitted = a random open
   * dungeon of the MVP, as always: a bot that was not told to never walks into the Drowned Abbey, so opening it
   * moves no number of the Ossuary's and the Cathedral's measures.
   */
  dungeon?: DungeonId;
}

export const DEFAULT_POLICY: BotPolicy = {
  maxDepth: 3,
  extractBelowHpPct: 50,
  greed: 0.5,
  // repair_kit: post-MVP item durability (ADR 0031), bought last with what is left
  supplies: { ration: 2, return_bell: 1, torch_bundle: 3, blood_vial: 3, field_surgery_kit: 1, bandage: 2, splint: 1, antiseptic: 2, repair_kit: 1 },
  reserveGold: 40,
  bossMinLevel: 1,
  bossMinHpPct: 90,
  fleeBelowHpPct: 40,
  defaultTactics: true,
};

export interface Bot {
  rng: RngState;
  policy: BotPolicy;
  /** Keys of attempts that failed since the last state change of that kind (cleared on entering / leaving). */
  memory: string[];
  steps: number;
}

export interface BotStep {
  action: string;
  args: unknown[];
  ok: boolean;
  reason?: string;
  runEvents: RunEvent[];
  combatEvents: number;
}

export function createBot(seed: number, policy: Partial<BotPolicy> = {}): Bot {
  return { rng: seedRng(seed), policy: { ...DEFAULT_POLICY, ...policy }, memory: [], steps: 0 };
}

function hpPct(state: GameState): number {
  const hero = state.hero!;
  const max = computeStats(hero, state.run ? { light: state.run.light, buffs: state.run.buffs } : {}).stats.maxHp;
  const hp = Object.values(hero.body.parts).reduce((s, p) => s + p.hp, 0);
  return max > 0 ? (100 * hp) / max : 0;
}

function done(action: string, args: unknown[], r: Result<RunEvent[]> | Result<unknown>, bot: Bot, key?: string): BotStep {
  if (!r.ok && key && !bot.memory.includes(key)) bot.memory.push(key);
  const step: BotStep = { action, args, ok: r.ok, runEvents: r.ok && Array.isArray(r.value) ? (r.value as RunEvent[]) : [], combatEvents: 0 };
  if (!r.ok) step.reason = r.reason;
  return step;
}

const tried = (bot: Bot, key: string): boolean => bot.memory.includes(key);

const REKIT_SLOTS = ['belt', 'backpack', 'mainHand', 'chest', 'offHand', 'head', 'legs', 'feet', 'hands'] as const;
const SELL_FROM_STASH: readonly string[] = ['valuable', 'jewelry', 'weapon', 'armor', 'offhand', 'rune', 'scroll', 'tome'];

function buySupplies(state: GameState, bot: Bot, supplies: Partial<Record<ItemBaseId, number>>): BotStep | null {
  const hero = state.hero!;
  for (const [baseId, want] of Object.entries(supplies) as [ItemBaseId, number][]) {
    if (countItems(hero, baseId) >= want) continue;
    for (const shopId of ['apothecary', 'market', 'surgeon'] as ShopId[]) {
      const shop = getShopState(state, shopId);
      const offer = shop?.offers.find((o) => o.item.baseId === baseId);
      if (!offer) continue;
      const key = `buy:${shopId}:${baseId}:${countItems(hero, baseId)}`;
      if (tried(bot, key) || state.village.gold - buyPrice(state, shopId, offer.item) < bot.policy.reserveGold) continue;
      const before = countItems(hero, baseId);
      const step = done('buy', [shopId, offer.item.id], buy(state, shopId, offer.item.id, 1), bot, key);
      if (step.ok && countItems(hero, baseId) <= before) bot.memory.push(key); // went to the stash: stop buying
      return step;
    }
  }
  return null;
}

// --- village ------------------------------------------------------------------------------------------------------

/** Spend a skill point (village, or the dungeon map between fights — a player levels up as he goes). */
function spendPoints(state: GameState, bot: Bot): BotStep | null {
  const hero = state.hero!;
  if (hero.skillPoints <= 0) return null;
  const all = allocatableNodes(hero);
  // like sim-combat's reference veterans: plain nodes first, keystones (rule changers with a price) only when nothing else
  const plain = all.filter((id) => !(RULE_FLAGS as readonly string[]).includes(id));
  const nodes = plain.length > 0 ? plain : all;
  const key = `alloc:${hero.skillPoints}:${hero.tree.allocated.length}`;
  if (nodes.length === 0 || tried(bot, key)) return null;
  const id = rngFrom(bot.rng).pick(nodes);
  return done('allocateNode', [id], allocateNodeIn(state, id), bot, key);
}

function villageStep(state: GameState, bot: Bot): BotStep {
  const hero = state.hero!;
  const rng = rngFrom(bot.rng);
  // 0. sensible tactics
  if (bot.policy.defaultTactics && !tried(bot, 'tactics')) {
    bot.memory.push('tactics');
    return done('setTactics', [hero.origin], setTactics(hero, defaultTactics(hero.origin)), bot);
  }
  // 1. spend skill points
  const spent = spendPoints(state, bot);
  if (spent) return spent;
  const equipped = new Set(Object.values(hero.inventory.equipment).filter((i): i is ItemInstance => i !== null).map((i) => i.id));
  // 1b. a severed limb: buy the cheap prosthetic and have it fitted
  for (const [limb, baseId] of [['armR', 'hook_hand'], ['armL', 'hook_hand'], ['legL', 'peg_leg'], ['legR', 'peg_leg']] as const) {
    if (hero.body.parts[limb].condition !== 'severed' || hero.body.prosthetics[limb]) continue;
    const fit = listServices(state, 'surgeon').find((o) => o.service === 'fit_prosthetic' && o.target.kind === 'prosthetic' && o.target.socket === limb);
    if (fit) {
      const key = `fit:${limb}`;
      if (!tried(bot, key) && fit.enabled) return done('treat', ['fit_prosthetic', limb], treat(state, 'fit_prosthetic', fit.target), bot, key);
      continue;
    }
    const offer = getShopState(state, 'surgeon')?.offers.find((o) => o.item.baseId === baseId);
    const key = `prosthetic:${limb}:${countItems(hero, baseId)}`;
    if (offer && !tried(bot, key)) return done('buy', ['surgeon', offer.item.id], buy(state, 'surgeon', offer.item.id, 1), bot, key);
  }
  // 1c. food first (a starving hero dies on the road)
  const food = buySupplies(state, bot, { ration: Math.min(2, bot.policy.supplies.ration ?? 2) });
  if (food) return food;
  // 2. gear lost on death: re-kit empty slots from the shops (cheapest fitting offer), belt and backpack first
  for (const slot of REKIT_SLOTS) {
    if (hero.inventory.equipment[slot]) continue;
    if (slot === 'offHand' && hero.inventory.equipment.mainHand && baseOf(hero.inventory.equipment.mainHand).weapon?.hands === 2) continue;
    const owned = [...carriedItems(hero), ...gridItems(state.village.stash)].find((i) => (baseOf(i).slots ?? []).includes(slot) && !equipped.has(i.id) && !tried(bot, `equip:${i.id}`));
    if (owned) return done('equip', [owned.id, slot], equip(state, owned.id, slot), bot, `equip:${owned.id}`);
    let best: { shop: ShopId; id: string; price: number } | null = null;
    for (const shopId of ['market', 'smithy', 'vault'] as ShopId[]) {
      for (const o of getShopState(state, shopId)?.offers ?? []) {
        const base = baseOf(o.item);
        if (!(base.slots ?? []).includes(slot) || (slot === 'offHand' && base.weapon?.type !== 'torch' && base.weapon?.type !== 'lantern' && base.weapon?.type !== 'shield')) continue;
        if (Object.entries(base.requirements ?? {}).some(([a, v]) => (computeStats(hero).attributes[a as 'STR'] ?? 0) < (v ?? 0))) continue;
        const price = buyPrice(state, shopId, o.item);
        if (state.village.gold - price < bot.policy.reserveGold / 2) continue;
        if (!best || price < best.price) best = { shop: shopId, id: o.item.id, price };
      }
    }
    const key = `rekit:${slot}`;
    if (best && !tried(bot, key)) {
      bot.memory.push(key);
      return done('buy', [best.shop, best.id], buy(state, best.shop, best.id, 1), bot);
    }
  }
  // 3. sell loot (carried and stashed, never what is worn) at the market
  const sellable: ItemInstance[] = [
    ...carriedItems(hero).filter((i) => SELL_FROM_STASH.includes(baseOf(i).kind) && !equipped.has(i.id) && !hero.inventory.scrolls.includes(i)),
    ...gridItems(state.village.stash).filter((i) => SELL_FROM_STASH.includes(baseOf(i).kind) && (!i.contents || i.contents.items.length === 0)),
  ];
  for (const item of sellable) {
    const key = `sell:${item.id}`;
    if (tried(bot, key) || sellPrice(state, 'market', item) <= 0) continue;
    return done('sell', ['market', item.id], sell(state, 'market', item.id), bot, key);
  }
  // 4. surgeon and chapel
  for (const [building, service] of [['surgeon', 'heal_wounds'], ['chapel', 'cure_affliction'], ['chapel', 'stress_relief']] as const) {
    const offer = listServices(state, building).find((o) => o.service === service && o.enabled);
    if (!offer) continue;
    if (service === 'stress_relief' && hero.mind.stress < 40) continue;
    if (service === 'heal_wounds' && hero.body.wounds.length === 0) continue;
    const key = `treat:${service}:${state.meta.expeditions}`;
    if (tried(bot, key) || state.village.gold - offer.price < bot.policy.reserveGold) continue;
    bot.memory.push(key);
    return done('treat', [service], treat(state, service, offer.target), bot);
  }
  // 4b. post-MVP item durability (ADR 0031): the smithy mends worn gear. Everything when it can be afforded and
  // something worn is below 70 %, else the most worn equipped pieces one by one.
  const repairs = repairStep(state, bot);
  if (repairs) return repairs;
  // 4b. the company (ADR 0030; only a bot told to hire)
  const hiring = bot.policy.hire;
  if (hiring) {
    const members = partyMembers(state);
    if (members.length < hiring.max) {
      const roster = companyRoster(state);
      for (const classId of hiring.classes) {
        const offer = roster.find((o) => o.classId === classId && !members.some((m) => m.classId === classId));
        if (!offer) continue;
        const key = `hire:${offer.id}`;
        if (tried(bot, key) || state.village.gold - hireFee(offer) - wageOf(offer) - wagesDue(state) < (hiring.reserve ?? 60)) continue;
        return done('hire', [offer.id], hire(state, offer.id), bot, key);
      }
    }
  }
  // 5. supplies (every hireling eats when the hero does: the same meals for every mouth, and as many again for each
  // level the bot means to go down — a company that eats the captain's rations starves him on the second level)
  const company = partyMembers(state).length;
  const supplies = company > 0 ? { ...bot.policy.supplies, ration: (bot.policy.supplies.ration ?? 2) * (1 + company) * Math.max(1, bot.policy.maxDepth) } : bot.policy.supplies;
  // wages come first: gold that pays the company at the Gate is not spent on supplies
  const wages = wagesDue(state);
  if (wages > 0) {
    const saved = bot.policy.reserveGold;
    bot.policy.reserveGold = saved + wages;
    const kept = buySupplies(state, bot, supplies);
    bot.policy.reserveGold = saved;
    if (kept) return kept;
  } else {
    const extra = buySupplies(state, bot, supplies);
    if (extra) return extra;
  }
  // 6. enter
  const wanted = bot.policy.dungeon;
  const open = state.village.unlockedDungeons.filter((d) => findDungeon(d)?.available && (MVP_DUNGEONS as readonly string[]).includes(d));
  const dungeon = wanted && findDungeon(wanted)?.available && isDungeonUnlocked(state, wanted) ? wanted : rng.pick(open.length > 0 ? open : ['ossuary' as const]);
  bot.memory = [];
  return done('enterDungeon', [dungeon], enterDungeon(state, dungeon), bot);
}

/** Below this durability fraction an equipped piece is worth the smith's hammer before the next expedition. */
export const BOT_REPAIR_BELOW = 0.7;

function repairStep(state: GameState, bot: Bot): BotStep | null {
  const hero = state.hero!;
  const worn = Object.values(hero.inventory.equipment)
    .filter((i): i is ItemInstance => !!i && wearState(i) !== null && durabilityFraction(i) < BOT_REPAIR_BELOW)
    .sort((a, b) => durabilityFraction(a) - durabilityFraction(b));
  if (worn.length === 0) return null;
  const offers = listServices(state, 'smithy');
  const all = offers.find((o) => o.service === 'repair_all' && o.enabled);
  const allKey = `repair:all:${state.meta.expeditions}`;
  if (all && !tried(bot, allKey) && state.village.gold - all.price >= bot.policy.reserveGold) {
    bot.memory.push(allKey);
    return done('treat', ['repair_all'], treat(state, 'repair_all', all.target), bot);
  }
  for (const item of worn) {
    const offer = offers.find((o) => o.service === 'repair_item' && o.enabled && o.target.kind === 'item' && o.target.itemId === item.id);
    const key = `repair:${item.id}:${state.meta.expeditions}`;
    if (!offer || tried(bot, key) || state.village.gold - offer.price < bot.policy.reserveGold / 2) continue;
    bot.memory.push(key);
    return done('treat', ['repair_item', item.id], treat(state, 'repair_item', offer.target), bot);
  }
  return null;
}

// --- dungeon ------------------------------------------------------------------------------------------------------

/** A consumable worth using right now (outside combat), as [itemId, label]. */
function maintenance(state: GameState, bot: Bot): BotStep | null {
  const hero = state.hero!;
  const run = state.run!;
  const items = carriedItems(hero);
  const find = (id: ItemBaseId): ItemInstance | undefined => items.find((i) => i.baseId === id);
  const tryUse = (id: ItemBaseId, why: string, target?: { woundId?: string }): BotStep | null => {
    const item = find(id);
    const key = `use:${id}:${why}:${run.counters.roomsEntered}`;
    if (!item || tried(bot, key)) return null;
    return done('useItem', [item.id, target], useItem(state, item.id, target), bot, key);
  };
  // field care between rooms (sim-combat's reference `fieldCare`): parts matter, not only total HP
  const maxHp = computeStats(hero, { light: run.light, buffs: run.buffs }).stats.maxHp;
  let worst = 100;
  for (const part of BODY_PARTS) {
    const bp = hero.body.parts[part];
    if (bp.condition === 'ok') worst = Math.min(worst, (100 * bp.hp) / Math.max(1, partMaxHp(maxHp, part)));
  }
  if (hero.body.deathsDoor || hpPct(state) < 65 || worst < 40) {
    const r = tryUse('greater_blood_vial', 'hp') ?? tryUse('blood_vial', 'hp');
    if (r) return r;
  }
  // the company (ADR 0030): a vial for a hireling below half HP, while one is left for the hero himself
  for (const m of partyMembers(state)) {
    if (hirelingHp(m) * 2 >= hirelingMaxHp(m)) continue;
    const vial = hirelingTreatments(state, m.id).find((t) => (t.baseId === 'blood_vial' || t.baseId === 'greater_blood_vial') && t.count > 1);
    const key = `tend:${m.id}:${run.counters.roomsEntered}`;
    if (!vial || tried(bot, key)) continue;
    return done('treatHireling', [vial.itemId, m.id], treatHireling(state, vial.itemId, m.id), bot, key);
  }
  const bleed = hero.statuses.find((s) => s.status === 'bleed');
  if (bleed?.severity === 'heavy') {
    const r = tryUse('tourniquet', 'bleed');
    if (r) return r;
  }
  if (bleed || worst < 50) {
    const r = tryUse('bandage', 'bleed');
    if (r) return r;
  }
  if (hero.statuses.some((s) => s.status === 'blight')) {
    const r = tryUse('antidote', 'blight');
    if (r) return r;
  }
  for (const w of hero.body.wounds) {
    if (w.treated) continue;
    const item: ItemBaseId | null = w.type === 'fracture' ? 'splint' : w.type === 'infection' ? 'antiseptic' : w.type === 'mangled' ? 'field_surgery_kit' : w.type === 'concussion' ? 'smelling_salts' : null;
    if (!item) continue;
    const r = tryUse(item, `wound:${w.id}`, { woundId: w.id });
    if (r) return r;
  }
  // light (sim-combat #890: the shadowy band costs ~14 points of boss win): keep one bundle for the boss door and
  // walk in radiant; between rooms relight below dim, spending the last bundle only when it gets dark
  const bossNext = run.position !== null && availableMoves(run.map, run.position).some((id) => getNode(run.map, id).type === 'boss');
  const torches = countItems(hero, 'torch_bundle');
  if (bossNext ? run.light < LIGHT_BAND_MIN.radiant : run.light < LIGHT_BAND_MIN.dim && (torches > 1 || run.light < LIGHT_BAND_MIN.shadowy)) {
    const r = tryUse('torch_bundle', bossNext ? 'boss-light' : 'light');
    if (r) return r;
  }
  if (run.hunger.starving) {
    const r = tryUse('ration', 'food');
    if (r) return r;
  }
  // post-MVP item durability (ADR 0031): a worn or broken piece gets the repair kit (the kit picks the most worn)
  if (Object.values(hero.inventory.equipment).some((i) => !!i && (wearState(i) === 'worn' || wearState(i) === 'broken'))) {
    const r = tryUse('repair_kit', 'gear');
    if (r) return r;
  }
  return null;
}

/**
 * Path planning like a careful player: every node gets a danger score (fights cost, elites a lot unless the hero is
 * fresh and greedy, rests and exits are welcome when hurt), the cheapest path to the boss is computed backwards over
 * the DAG, and the next room is drawn among the moves weighted by how cheap their best path is.
 */
export function chooseRoom(state: GameState, bot: Bot): string | null {
  const run = state.run!;
  const moves = availableMoves(run.map, run.position);
  if (moves.length === 0) return null;
  const rng = rngFrom(bot.rng);
  const hp = hpPct(state);
  const g = bot.policy.greed;
  const danger = (type: string): number => {
    switch (type) {
      case 'elite':
        return (hp > 85 ? 4 - 2 * g : 8) + (bot.policy.fightAversion ?? 0);
      case 'combat':
        return (hp > 60 ? 1 : 2.5) + (bot.policy.fightAversion ?? 0);
      case 'trap':
        return 0.6;
      case 'rest':
        return hp < 70 ? -2 : 0;
      case 'exit':
        return hp < bot.policy.extractBelowHpPct + 20 ? -4 : 0;
      case 'treasure':
        return -0.5 * g;
      default:
        return 0;
    }
  };
  // the bot only knows what the player sees: an unrevealed '?' room costs the dungeon's expected danger
  const weights = getDungeon(run.dungeon).roomWeights;
  let wSum = 0;
  let dSum = 0;
  for (const [t, w] of Object.entries(weights)) {
    wSum += w ?? 0;
    dSum += (w ?? 0) * danger(t);
  }
  const unseen = wSum > 0 ? dSum / wSum : 1;
  const best = new Map<string, number>();
  const nodes = [...run.map.nodes].sort((x, y) => y.row - x.row);
  for (const n of nodes) {
    const tail = n.next.length > 0 ? Math.min(...n.next.map((id) => best.get(id) ?? 0)) : 0;
    best.set(n.id, (n.revealed ? danger(n.type) : unseen) + tail);
  }
  const lo = Math.min(...moves.map((id) => best.get(id) ?? 0));
  return rng.weighted(moves, (id) => Math.exp(-2 * ((best.get(id) ?? 0) - lo)));
}

/**
 * post-MVP hirelings (ADR 0030; only a bot told to hire): is the company fit for a boss or a deeper level? Every
 * hireling still marching has head and torso at half or better. A captain who walks a half-dead line up to a boss
 * pays for it — every head counts for the dungeon — so the proxy rings the bell instead, as it does for its own wounds.
 */
function companyFit(state: GameState, bot: Bot, minPct?: number): boolean {
  if (!bot.policy.hire || bot.policy.hire.matched) return true;
  const fitPct = minPct ?? bot.policy.hire.fitPct ?? 65;
  for (const m of partyMembers(state)) {
    const max = hirelingPartMax(m);
    if (m.parts.torso.hp * 2 < max.torso || m.parts.head.hp * 2 < max.head) return false;
    if (hirelingHp(m) * 100 < fitPct * hirelingMaxHp(m)) return false;
  }
  return true;
}

function promptStep(state: GameState, bot: Bot): BotStep {
  const run = state.run!;
  const room = run.room!;
  const rng = rngFrom(bot.rng);
  const prompt = roomPrompt(state, room);
  const enabled = (prompt?.choices ?? []).filter((c) => c.enabled && c.id !== 'back' && !tried(bot, `choice:${room.nodeId}:${c.id}:${(room.used ?? []).length}`));
  const byId = (id: string) => enabled.find((c) => c.id === id);
  let pick = byId('fight') ?? null;
  if (!pick && room.type === 'exit') {
    const leaving = hpPct(state) < bot.policy.extractBelowHpPct + 20 || run.depth >= bot.policy.maxDepth || rng.chance(1 - bot.policy.greed);
    pick = byId(leaving ? 'climb' : 'stay') ?? null;
  }
  if (!pick && room.type === 'treasure') pick = byId('inspect') ?? byId('open') ?? byId('unlock') ?? byId('force') ?? byId('leave') ?? null;
  if (!pick && room.type === 'rest') pick = byId('rest') ?? byId('vigil') ?? byId('leave') ?? null;
  if (!pick && enabled.length > 0) {
    const scored = enabled.map((c) => ({ c, w: c.id === 'leave' ? 1 - bot.policy.greed + 0.2 : c.chance === undefined ? 1 : Math.max(0.05, c.chance / 100) * (0.5 + bot.policy.greed) }));
    pick = rng.weighted(scored, (s) => s.w).c;
  }
  if (!pick) return done('leaveRoom', [], leaveRoom(state), bot, `leave:${room.nodeId}`);
  return done('resolveRoom', [pick.id], resolveRoom(state, pick.id), bot, `choice:${room.nodeId}:${pick.id}:${(room.used ?? []).length}`);
}

function dungeonStep(state: GameState, bot: Bot): BotStep {
  const run = state.run!;
  switch (run.status) {
    case 'dead':
    case 'extracted': {
      bot.memory = [];
      return done('returnToVillage', [], returnToVillage(state), bot);
    }
    case 'aftermath': {
      const deeper = run.depth < bot.policy.maxDepth && hpPct(state) >= 60 && companyFit(state, bot, 0);
      return deeper ? done('descend', [], descend(state), bot) : done('extract', ['boss'], extract(state, 'boss'), bot);
    }
    case 'map': {
      const spent = spendPoints(state, bot);
      if (spent) return spent;
      const m = maintenance(state, bot);
      if (m) return m;
      // a crippled leg or weapon arm (no prosthetic) decides more fights than total HP (sim-combat #481): leave
      const body = state.hero!.body;
      const crippled = (['legL', 'legR', 'armR'] as const).some((p) => body.parts[p].condition !== 'ok' && !body.prosthetics[p]);
      const bossNext = availableMoves(run.map, run.position).some((id) => getNode(run.map, id).type === 'boss');
      const tooWeak = bossNext && (state.hero!.level < bot.policy.bossMinLevel + run.depth - 1 || hpPct(state) < bot.policy.bossMinHpPct || !companyFit(state, bot));
      if ((tooWeak || crippled || hpPct(state) < bot.policy.extractBelowHpPct) && extractionMethods(state).includes('return_bell')) {
        const bell = carriedItems(state.hero!).find((i) => i.baseId === 'return_bell');
        if (bell && !tried(bot, `bell:${run.counters.roomsEntered}`)) return done('useItem', [bell.id], useItem(state, bell.id), bot, `bell:${run.counters.roomsEntered}`);
      }
      const target = chooseRoom(state, bot);
      if (!target) return done('stuck', [], { ok: false, reason: 'invalid' }, bot);
      return done('moveTo', [target], moveTo(state, target), bot, `move:${target}`);
    }
    case 'room': {
      const room = run.room!;
      switch (room.phase) {
        case 'combat': {
          // a competent player runs from a fight that is going wrong (bosses cannot be fled)
          const fight = room.combat;
          const hero = state.hero!;
          const fleeKey = `flee:${fight?.id ?? ''}:${fight?.turn ?? 0}`;
          const fleeTried = bot.memory.some((k) => k.startsWith(`flee:${fight?.id ?? ''}:`));
          if (fight?.context.canFlee && !fleeTried && (hero.body.deathsDoor || hpPct(state) < bot.policy.fleeBelowHpPct)) {
            bot.memory.push(fleeKey);
            const events = commandCombat(state, { kind: 'flee' });
            return { action: 'commandCombat', args: [{ kind: 'flee' }], ok: !events.some((e) => e.type === 'commandRejected'), runEvents: [], combatEvents: events.length };
          }
          const r = advanceCombat(state);
          return { action: 'advanceCombat', args: [], ok: true, runEvents: r.runEvents, combatEvents: r.events.length };
        }
        case 'prompt': {
          const m = room.type === 'boss' || room.type === 'rest' ? maintenance(state, bot) : null;
          return m ?? promptStep(state, bot);
        }
        case 'loot': {
          for (const p of room.loot?.items ?? []) {
            const key = `loot:${p.item.id}`;
            if (tried(bot, key)) continue;
            return done('quickMove', [p.item.id], quickMove(state, p.item.id), bot, key);
          }
          return done('leaveRoom', [], leaveRoom(state), bot, `leave:${room.nodeId}`);
        }
        case 'done': {
          const m = maintenance(state, bot);
          if (m) return m;
          return done('leaveRoom', [], leaveRoom(state), bot, `leave:${room.nodeId}`);
        }
      }
    }
  }
  return done('stuck', [], { ok: false, reason: 'invalid' }, bot);
}

export function botStep(state: GameState, bot: Bot): BotStep {
  bot.steps += 1;
  if (!state.hero) return { action: 'stuck', args: [], ok: false, reason: 'no hero', runEvents: [], combatEvents: 0 };
  return state.run ? dungeonStep(state, bot) : villageStep(state, bot);
}

export interface ExpeditionResult {
  steps: number;
  outcome: 'dead' | 'extracted' | 'stuck';
  depth: number;
  /** Failures of individual steps (refused actions), for statistics. */
  refused: number;
}

/** From the village: prepare, enter, play until back in the village (or the step budget runs out). */
export function playExpedition(state: GameState, bot: Bot, opts: { maxSteps?: number; onStep?: (step: BotStep, state: GameState) => void } = {}): ExpeditionResult {
  const max = opts.maxSteps ?? 20000;
  let steps = 0;
  let refused = 0;
  let entered = false;
  let outcome: ExpeditionResult['outcome'] = 'stuck';
  let depth = 0;
  while (steps < max) {
    const step = botStep(state, bot);
    steps++;
    if (!step.ok) refused++;
    opts.onStep?.(step, state);
    if (step.action === 'enterDungeon' && step.ok) entered = true;
    if (state.run) depth = Math.max(depth, state.run.depth);
    if (state.run?.ended) outcome = state.run.ended.outcome;
    if (entered && !state.run) return { steps, outcome, depth, refused };
    if (step.action === 'stuck') return { steps, outcome: 'stuck', depth, refused };
  }
  return { steps, outcome: 'stuck', depth, refused };
}
