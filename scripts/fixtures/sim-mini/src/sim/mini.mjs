// A miniature, deliberately simple implementation of the sim API subset that sim:fuzz drives. Used by the tools'
// selftest to prove the fuzzer passes a correct sim and catches broken ones: set MINI_BUG=<name> to inject a bug.
// Bugs: nondeterministic, overlap, nan, throw, mutate_on_fail, dup_item, death_keeps, endless_fight, negative_gold,
//       stuck_map, no_xp_levelup, shared_ref, stash_change, bad_event, not_implemented, cycle, bigint, hidden_fn,
//       undefined_prop, query_throws, ni_validate, no_events; variants that must pass: poor, decap; flaky_stuck, map_corrupt.
let games = 0;
const BUG = (typeof process !== 'undefined' && process.env.MINI_BUG) || '';
const bug = (n) => BUG === n;

const BASES = {
  sword: { id: 'sword', size: { w: 1, h: 3 }, maxStack: 1, slots: ['mainHand'], weapon: { hands: 1 }, value: 40 },
  ration: { id: 'ration', size: { w: 1, h: 1 }, maxStack: 5, value: 5 },
  bandage: { id: 'bandage', size: { w: 1, h: 1 }, maxStack: 5, value: 8 },
  gold_coins: { id: 'gold_coins', size: { w: 1, h: 1 }, maxStack: 200, value: 1 },
  ruby: { id: 'ruby', size: { w: 1, h: 1 }, maxStack: 1, value: 60 },
  reliquary_pouch: { id: 'reliquary_pouch', size: { w: 2, h: 2 }, maxStack: 1, slots: ['pouch'], container: { w: 2, h: 2, mode: 'cells' }, value: 0 },
  satchel: { id: 'satchel', size: { w: 2, h: 2 }, maxStack: 1, slots: ['backpack'], container: { w: 4, h: 4, mode: 'cells' }, value: 20 },
};
const SLOTS = ['head', 'chest', 'hands', 'legs', 'feet', 'neck', 'medallion', 'ring1', 'ring2', 'mainHand', 'offHand', 'belt', 'backpack', 'pouch'];
const PARTS = ['head', 'torso', 'armL', 'armR', 'legL', 'legR'];

export const baseOf = (item) => { const b = BASES[item.baseId]; if (!b) throw new Error(`unknown base ${item.baseId}`); return b; };
export const itemSize = (item) => { const s = baseOf(item).size; return item.rotated ? { w: s.h, h: s.w } : s; };
export const acceptsItem = () => true;
export const xpToNext = (level) => Math.round(80 * level ** 1.6);
export const validateBody = (body) => { if (BUG === 'ni_validate') { const e = new Error('not implemented: sim/body.validateBody'); e.name = 'NotImplementedError'; throw e; } return validateBody0(body); };
const validateBody0 = (body) => PARTS.filter((p) => !(body.parts[p].hp >= 0)).map((p) => `${p} hp ${body.parts[p].hp}`);
export const partMaxHp = (max) => max;
export const computeStats = () => ({ stats: { maxHp: 30, scrollSlots: 0, maxEssence: 0 } });
export const createBody = (maxHp) => ({ parts: Object.fromEntries(PARTS.map((p) => [p, { hp: maxHp, condition: 'ok' }])), eyes: { eyeL: 'intact', eyeR: 'intact' }, wounds: [], prosthetics: {}, deathsDoor: false });
export const clampBody = () => {};

const R7 = BUG.startsWith('r7');
const repayOf = (debt, gain) => (!R7 || BUG === 'r7_repay_all' ? Math.min(debt, gain) : Math.min(debt, Math.ceil((gain * 50) / 100))); // repay share 50
const nid = (state, prefix) => { const n = state.ids.next++; return prefix + n.toString(36); };
const mkRng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const rnd = (state) => {
  if (bug('nondeterministic')) return Math.random();
  state.rngA = (state.rngA + 0x6d2b79f5) >>> 0; let t = state.rngA; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

function grid(id, w, h, owner) { const g = { id, w, h, mode: 'cells', items: [] }; if (owner) g.owner = owner; return g; }
function item(state, baseId, stack = 1) {
  const it = { id: nid(state, 'i'), baseId, ilvl: 1, rarity: 'common', affixes: [], stack, rotated: false };
  const c = BASES[baseId].container;
  if (c) it.contents = grid(`item:${it.id}`, c.w, c.h, { itemId: it.id, baseId });
  return it;
}
function fits(g, it, x, y) {
  const s = itemSize(it);
  if (x < 0 || y < 0 || x + s.w > g.w || y + s.h > g.h) return false;
  return !g.items.some((p) => { const q = itemSize(p.item); return x < p.x + q.w && p.x < x + s.w && y < p.y + q.h && p.y < y + s.h; });
}
function place(g, it) {
  for (const rotated of [false, true]) {
    it.rotated = rotated;
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (fits(g, it, x, y) || (bug('overlap') && x === 0 && y === 0 && g.items.length > 2)) { g.items.push({ x, y, item: it }); return true; }
  }
  it.rotated = false;
  return false;
}
function heroGrids(hero) {
  const out = [hero.inventory.pockets];
  for (const s of ['backpack', 'pouch']) if (hero.inventory.equipment[s]) out.push(hero.inventory.equipment[s].contents);
  return out;
}
function addToHero(state, it) {
  for (const g of heroGrids(state.hero)) {
    const same = g.items.find((p) => p.item.baseId === it.baseId && p.item.stack + it.stack <= baseOf(it).maxStack && baseOf(it).maxStack > 1);
    if (same) { same.item.stack += it.stack; return true; }
    if (place(g, it)) return true;
  }
  return false;
}
function allHeroItems(hero) { const out = []; for (const g of heroGrids(hero)) for (const p of g.items) out.push({ g, p }); return out; }

export function newGame(opts = {}) {
  games++;
  const state = { version: 1, seed: opts.seed ?? 1, ids: { next: 1 }, hero: null, village: null, run: null, lastRun: null, meta: { expeditions: 0, deaths: 0, extractions: 0, kills: 0, bossesKilled: 0 }, flags: {} };
  if (BUG === 'not_implemented') { const e = new Error('not implemented: sim/stats.createHero'); e.name = 'NotImplementedError'; throw e; }
  state.rngA = (state.seed >>> 0) || 1; // RNG state is plain serialized data: a save resumes the same stream
  state.hero = createHero({ name: opts.name, origin: opts.origin }, { ids: state.ids });
  state.village = { gold: BUG === 'poor' || BUG === 'debt_broke' ? 5 : BUG.startsWith('r7') ? 30 : 250, stash: grid('stash', 10, 12, null), vaultLevel: 0, pouchLevel: 0, shops: {}, unlockedDungeons: ['ossuary', 'crimson_cathedral'], progress: {} };
  if (BUG.startsWith('debt') || BUG === 'bank_mid_run') state.village.debt = 30;
  if (BUG.startsWith('r7')) state.village.debt = 280;
  restock(state);
  return state;
}
function restock(state) {
  state.village.shops = { market: { id: 'market', restockedAt: state.meta.expeditions, buyback: [], offers: [
    { item: item(state, 'ration', 5), price: 6, stock: -1 }, { item: item(state, 'bandage', 5), price: 9, stock: 4 }, { item: item(state, 'ruby'), price: 90, stock: 1 },
  ] } };
}
export const loadoutWarnings = () => [];

export function buy(state, shopId, offerId, count = 1) {
  const shop = state.village.shops[shopId];
  const o = shop?.offers.find((x) => x.item.id === offerId);
  if (!o) return { ok: false, reason: 'not_found' };
  const price = o.price * count;
  if (state.village.gold < price) { if (BUG === 'mutate_on_fail') state.village.gold -= 1; return { ok: false, reason: 'not_enough_gold' }; }
  if (o.stock !== -1 && o.stock < count) return { ok: false, reason: 'unavailable' };
  const it = item(state, o.item.baseId, count);
  if (!addToHero(state, it)) return { ok: false, reason: 'no_space' };
  state.village.gold -= price;
  if (BUG === 'negative_gold') state.village.gold -= 400;
  if (o.stock !== -1) { o.stock -= count; if (o.stock === 0) shop.offers.splice(shop.offers.indexOf(o), 1); }
  return { ok: true, value: { itemId: it.id, paid: price } };
}
export function sell(state, shopId, itemId, count = 1) {
  const f = allHeroItems(state.hero).find((x) => x.p.item.id === itemId);
  if (!f) return { ok: false, reason: 'not_found' };
  const n = Math.min(count, f.p.item.stack);
  const gained = Math.floor(baseOf(f.p.item).value * n * 0.4);
  f.p.item.stack -= n;
  if (f.p.item.stack === 0) f.g.items.splice(f.g.items.indexOf(f.p), 1);
  const repay = repayOf(state.village.debt ?? 0, gained);
  if (repay) state.village.debt -= repay;
  state.village.gold += gained - (BUG === 'debt_sell_bug' ? 0 : repay);
  return { ok: true, value: { gained } };
}
export function quickMove(state, itemId) {
  const room = state.run?.room;
  const lootP = room?.loot?.items.find((p) => p.item.id === itemId);
  if (lootP) {
    room.loot.items.splice(room.loot.items.indexOf(lootP), 1);
    if (!addToHero(state, lootP.item)) { room.loot.items.push(lootP); return { ok: false, reason: 'no_space' }; }
    if (BUG === 'dup_item') room.loot.items.push({ x: 0, y: 0, item: lootP.item }); // same object twice
    return { ok: true, value: { kind: 'grid', gridId: 'pockets', x: 0, y: 0 } };
  }
  if (BUG === 'mutate_on_fail') state.hero.xp += 1;
  return { ok: false, reason: 'not_found' };
}
export function moveItem() { return { ok: false, reason: 'invalid' }; }

// ---- dungeon -------------------------------------------------------------------------------------------------
const TYPES = ['combat', 'treasure', 'rest', 'combat', 'event'];
export function generateLevel(dungeon, depth, seed) {
  const r = mkRng(seed * 31 + depth);
  const rows = 5, nodes = [];
  for (let row = 0; row < rows; row++) {
    const n = row === rows - 1 ? 1 : 2;
    for (let col = 0; col < n; col++) nodes.push({ id: `r${row}c${col}`, row, col, type: row === rows - 1 ? 'boss' : TYPES[Math.floor(r() * TYPES.length)], next: [], revealed: true, visited: false, jx: 0, jy: 0 });
  }
  for (const n of nodes) if (n.row < rows - 1) n.next = nodes.filter((m) => m.row === n.row + 1).map((m) => m.id);
  return { dungeon, depth, seed, rows, nodes, bossId: `r${rows - 1}c0` };
}
export function validateLevel(map) {
  const out = [];
  const reach = new Set(map.nodes.filter((n) => n.row === 0).map((n) => n.id));
  for (let i = 0; i < map.rows; i++) for (const n of map.nodes) if (reach.has(n.id)) n.next.forEach((x) => reach.add(x));
  for (const n of map.nodes) { if (!reach.has(n.id)) out.push(`node ${n.id} unreachable`); if (n.row < map.rows - 1 && !n.next.length) out.push(`node ${n.id} has no exits`); }
  return out;
}
export const availableMoves = (map, pos) => { if (BUG === 'query_throws' && pos) throw new TypeError('cannot read properties of undefined (reading next)'); return availableMoves0(map, pos); };
const availableMoves0 = (map, pos) => (BUG === 'stuck_map' && pos === 'r1c0' ? [] : pos === null ? map.nodes.filter((n) => n.row === 0).map((n) => n.id) : map.nodes.find((n) => n.id === pos).next.filter((id) => true));

// ---- run -------------------------------------------------------------------------------------------------------
export function enterDungeon(state, dungeon) {
  if (state.run) return { ok: false, reason: 'invalid' };
  state.meta.expeditions++;
  if (BUG.startsWith('r7') || BUG === 'pouch_return') { const pouch = state.hero.inventory.equipment.pouch; if (pouch && !pouch.contents.items.some((p) => p.item.baseId === 'gold_coins')) place(pouch.contents, item(state, 'gold_coins', 40)); } // savings in the secure pouch
  const seed = state.seed * 100 + state.meta.expeditions;
  state.run = { id: nid(state, 'r'), seed, rng: 0, dungeon, depth: 1, status: 'map', map: generateLevel(dungeon, 1, seed), position: null, room: null, light: 100, hunger: { roomsSinceMeal: 0, nextMealAt: 6, starving: false }, buffs: [], counters: { roomsEntered: 0, roomsCleared: 0, fights: 0, kills: 0, bossesKilled: 0, xpGained: 0, deepest: 1 }, seenEvents: [] };
  return { ok: true, value: [{ type: 'runStarted', dungeon, depth: 1 }] };
}
export function moveTo(state, roomId) {
  const run = state.run;
  if (!run || run.status !== 'map' || !(availableMoves(run.map, run.position).includes(roomId) || (BUG === 'flee_refight' && run.map.nodes.find((n) => n.id === roomId)?.fled))) return { ok: false, reason: 'invalid' };
  const node = run.map.nodes.find((n) => n.id === roomId);
  node.visited = true;
  if (BUG === 'map_corrupt' && run.counters.roomsEntered === 1) run.map.nodes.find((n) => n.row === 2).next = [];
  run.position = roomId;
  run.light = Math.max(0, run.light - 6);
  run.counters.roomsEntered++;
  run.status = 'room';
  if ((BUG === 'entry_death' || BUG === 'entry_death_combat') && run.counters.roomsEntered === 2) { // dies ON ENTERING the second room (a lethal hidden trap): run.room is cleared by die()
    die(state, 'trap');
    return { ok: true, value: [{ type: 'roomEntered', nodeId: roomId, roomType: BUG === 'entry_death' ? 'boss' : 'combat' }, { type: 'died', cause: 'trap' }] };
  }
  const room = { nodeId: roomId, type: node.type, seed: 1, variant: 0, phase: 'prompt', detail: { type: node.type }, prompt: null, combat: null, loot: null, log: [] };
  run.room = room;
  if (node.type === 'combat' || node.type === 'boss') {
    room.phase = 'combat';
    const hp = node.type === 'boss' ? 40 : 12;
    room.combat = { id: nid(state, 'c'), rng: 0, context: {}, turn: 0, combatants: [
      { id: 'hero', side: 'hero', kind: 'hero', name: 'Hero', parts: PARTS.map((id) => ({ id, hp: state.hero.body.parts[id].hp, maxHp: 30 })), hp: 0, maxHp: 180, essence: 0, maxEssence: 0, stress: state.hero.mind.stress, gauge: 0, cooldowns: {}, statuses: [], alive: true, deathsDoor: false },
      { id: 'e1', side: 'enemy', kind: 'enemy', name: 'Ghoul', parts: BUG === 'decap' ? [{ id: 'head', hp, maxHp: hp }, { id: 'torso', hp: 20, maxHp: 20 }] : [{ id: 'torso', hp, maxHp: hp }], hp: BUG === 'decap' ? hp + 20 : hp, maxHp: BUG === 'decap' ? hp + 20 : hp, essence: 0, maxEssence: 0, stress: 0, gauge: 0, cooldowns: {}, statuses: [], alive: true, deathsDoor: false },
    ], queue: [], light: run.light, tactics: [], outcome: null, result: null, started: false };
    room.combat.combatants[0].hp = room.combat.combatants[0].parts.reduce((a, p) => a + p.hp, 0);
  } else if (node.type === 'treasure') {
    room.prompt = { title: 'Chest', text: 'A chest.', choices: [{ id: 'open', label: 'Open', enabled: true }, { id: 'leave', label: 'Leave', enabled: true }] };
  } else if (node.type === 'rest') {
    room.prompt = { title: 'Camp', text: 'A fire.', choices: [{ id: 'rest', label: 'Rest', enabled: true }, { id: 'leave', label: 'Leave', enabled: true }] };
  } else {
    room.prompt = { title: 'Event', text: 'Something.', choices: [{ id: 'go', label: 'Go on', enabled: true }] };
  }
  return { ok: true, value: [{ type: 'roomEntered', nodeId: roomId, roomType: node.type }] };
}
export function resolveRoom(state, choiceId) {
  const room = state.run?.room;
  if (!room || room.phase !== 'prompt') return { ok: false, reason: 'invalid' };
  if (BUG === 'throw' && state.run.counters.roomsEntered >= 2) throw new Error('boom in resolveRoom');
  if (BUG === 'nan' && choiceId === 'rest') state.hero.body.parts.head.hp = NaN;
  if (bug('stash_change') && choiceId === 'rest') state.village.stash.items.push({ x: 9, y: 11, item: item(state, 'ruby') }); // the Vault changes mid-run
  if (BUG === 'bank_mid_run' && choiceId === 'rest') state.village.gold += 50; // the bank grows mid-run
  if (BUG === 'debt_mid_run' && choiceId === 'rest' && (state.village.debt ?? 0) > 0) state.village.debt -= 10; // debt silently shrinks
  if (choiceId === 'open') {
    room.loot = grid('loot', 4, 3, null);
    place(room.loot, item(state, 'gold_coins', 10 + Math.floor(rnd(state) * 40)));
    if (rnd(state) < 0.5) place(room.loot, item(state, 'ruby'));
    room.phase = 'loot';
  } else if (choiceId === 'rest') {
    for (const p of PARTS) state.hero.body.parts[p].hp = Math.min(30, state.hero.body.parts[p].hp + 10);
    state.hero.mind.stress = Math.max(0, state.hero.mind.stress - 10);
    room.phase = 'done';
  } else room.phase = 'done';
  room.prompt = null;
  return { ok: true, value: [] };
}
export function commandCombat() { return []; }
export function advanceCombat(state) {
  const room = state.run?.room;
  const cs = room?.combat;
  if (!cs || room.phase !== 'combat') return { events: [], runEvents: [] };
  const events = [];
  if (!cs.started) { cs.started = true; events.push({ type: 'combatStart', combatants: ['hero', 'e1'], ambush: 'none', light: cs.light }); }
  if (BUG === 'endless_fight' || (BUG === 'flaky_stuck' && games >= 2)) { cs.turn++; return { events: [{ type: 'turnStart', actor: 'hero', turn: cs.turn }], runEvents: [] }; }
  const hero = cs.combatants[0], foe = cs.combatants[1];
  cs.turn++;
  if (BUG.startsWith('flee') && cs.turn === 2 && room.type === 'combat') { // contract-6 (R1): a successful flee slips PAST the room
    const node = state.run.map.nodes.find((n) => n.id === room.nodeId);
    node.visited = true;
    if (BUG !== 'flee_not_marked') node.fled = true;
    state.run.room = null; state.run.status = 'map';
    if (BUG === 'flee_position') state.run.position = null;
    if (BUG === 'flee_virtue') { state.hero.mind.stress = 0; state.hero.mind.virtue = 'stalwart'; } // the resolve test found a virtue: stress is reset
    else if (BUG !== 'flee_no_stress') state.hero.mind.stress += 10;
    if (BUG === 'flee_xp') state.hero.xp += 20;
    events.push({ type: 'combatEnd', outcome: 'fled', result: { outcome: 'fled', turns: cs.turn, xp: 0, loot: [], kills: [], woundsTaken: [], stressGained: 10 } });
    return { events, runEvents: [{ type: 'combatEnded', outcome: 'fled', fledNode: node.id }, ...(BUG === 'flee_no_stress' ? [] : BUG === 'flee_virtue' ? [{ type: 'stress', delta: -5, stress: 0, reason: 'fled' }, { type: 'virtue', virtue: 'stalwart' }] : [{ type: 'stress', delta: 10, stress: state.hero.mind.stress, reason: 'fled' }])] };
  }
  events.push({ type: 'turnStart', actor: 'hero', turn: cs.turn });
  const dmg = 3 + Math.floor(rnd(state) * 6);
  foe.parts[0].hp = Math.max(0, foe.parts[0].hp - dmg); foe.hp = foe.parts.reduce((a, p) => a + p.hp, 0);
  events.push({ type: 'damage', actor: 'hero', target: 'e1', amount: dmg, mitigated: 0, damageType: 'slash', crit: false, hp: foe.hp, source: 'skill' });
  if (BUG === 'bad_event') events.push({ type: 'damage', actor: 'hero', target: 'e1', amount: NaN, hp: -1 });
  if (foe.parts[0].hp <= 0) { // a vital part (the head) is gone: the creature dies although other parts still have HP
    foe.alive = false;
    events.push({ type: 'death', target: 'e1', killer: 'hero', cause: 'damage', leavesCorpse: true });
    return finishFight(state, room, cs, events, 'victory');
  }
  const hit = 1 + Math.floor(rnd(state) * 5), part = PARTS[Math.floor(rnd(state) * PARTS.length)];
  state.hero.body.parts[part].hp = Math.max(0, state.hero.body.parts[part].hp - hit);
  hero.parts.find((p) => p.id === part).hp = state.hero.body.parts[part].hp;
  hero.hp = hero.parts.reduce((a, p) => a + p.hp, 0);
  events.push({ type: 'damage', actor: 'e1', target: 'hero', part, amount: hit, mitigated: 0, damageType: 'slash', crit: false, hp: hero.hp, source: 'skill' });
  if (state.hero.body.parts.head.hp <= 0 || state.hero.body.parts.torso.hp <= 0) {
    hero.alive = false;
    events.push({ type: 'death', target: 'hero', killer: 'e1', cause: 'damage', leavesCorpse: true });
    return finishFight(state, room, cs, events, 'defeat');
  }
  return { events, runEvents: [] };
}
function finishFight(state, room, cs, events, outcome) {
  cs.outcome = outcome;
  cs.result = { outcome, turns: cs.turn, xp: 60, loot: [], kills: ['ghoul'], woundsTaken: [], stressGained: 0 };
  events.push({ type: 'combatEnd', outcome, result: cs.result });
  state.run.counters.fights++;
  if (outcome === 'defeat') { const dieEvents = die(state, 'damage'); if (state.run.deathFee) { state.lastRun.deathFee = state.run.deathFee.fee; state.lastRun.feePaid = state.run.deathFee.paid; state.lastRun.debtAdded = state.run.deathFee.added; state.lastRun.debt = state.village.debt; } return { events, runEvents: [...dieEvents, { type: 'died', cause: 'damage' }] }; }
  state.run.counters.kills++;
  state.hero.xp += cs.result.xp;
  while (state.hero.xp >= xpToNext(state.hero.level) && !bug('no_xp_levelup')) { state.hero.xp -= xpToNext(state.hero.level); state.hero.level++; state.hero.skillPoints++; }
  room.combat = null;
  if (room.type === 'boss') { state.run.status = 'aftermath'; state.run.counters.bossesKilled++; state.meta.bossesKilled++; state.run.room = null; }
  else { room.phase = 'loot'; room.loot = grid('loot', 4, 3, null); place(room.loot, item(state, 'gold_coins', 5 + Math.floor(rnd(state) * 20))); }
  return { events, runEvents: [] };
}
export function leaveRoom(state) {
  const run = state.run;
  if (!run || run.status !== 'room' || !run.room || run.room.phase === 'combat') return { ok: false, reason: 'invalid' };
  if (run.room.type === 'boss') { run.status = 'aftermath'; run.room = null; return { ok: true, value: [] }; }
  run.counters.roomsCleared++;
  run.room = null; run.status = 'map';
  return { ok: true, value: [] };
}
export const canExtract = (state) => (state.run.status === 'aftermath' ? 'boss' : null);
export function descend(state) {
  const run = state.run;
  if (run.status !== 'aftermath') return { ok: false, reason: 'invalid' };
  run.depth++; run.counters.deepest = run.depth;
  run.map = generateLevel(run.dungeon, run.depth, run.seed); run.position = null; run.status = 'map';
  return { ok: true, value: [] };
}
function summary(state, outcome, gold) { return { outcome, dungeon: state.run.dungeon, depth: state.run.depth, counters: bug('shared_ref') ? state.run.counters : { ...state.run.counters }, gold, items: [], itemsValue: 0, levelsGained: 0, traumasGained: [], wounds: [] }; }
export function extract(state, method) {
  const run = state.run;
  if (!run || run.status !== 'aftermath') return { ok: false, reason: 'invalid' };
  let gold = 0;
  for (const { g, p } of allHeroItems(state.hero)) if (p.item.baseId === 'gold_coins') { gold += p.item.stack; g.items.splice(g.items.indexOf(p), 1); }
  const repayX = repayOf(state.village.debt ?? 0, gold);
  if (repayX) state.village.debt -= repayX;
  if (BUG === 'debt_forgive') state.village.debt = 0; // the debt vanishes without being paid
  const banked = gold - repayX;
  state.village.gold += BUG === 'bank_dupe' ? banked * 2 : banked;
  const xEvents = [...(repayX ? [{ type: 'gold', delta: repayX, reason: 'debtRepaid', debt: state.village.debt }] : []), ...(banked ? [{ type: 'gold', delta: banked, reason: 'deposited' }] : [])];
  state.meta.extractions++;
  run.status = 'extracted'; run.ended = { outcome: 'extracted', method };
  state.lastRun = summary(state, 'extracted', gold);
  return { ok: true, value: xEvents };
}
export function die(state, cause) {
  const run = state.run;
  const hero = state.hero;
  for (const s of SLOTS) { const it = hero.inventory.equipment[s]; if (it && s !== 'pouch' && !(bug('death_keeps') && s === 'backpack')) hero.inventory.equipment[s] = null; }
  hero.inventory.pockets.items = [];
  hero.inventory.scrolls = [];
  if (hero.inventory.equipment.pouch) hero.inventory.equipment.pouch.contents.items = bug('death_keeps') ? hero.inventory.equipment.pouch.contents.items : hero.inventory.equipment.pouch.contents.items;
  let events = [];
  if ((BUG.startsWith('debt') && BUG !== 'debt_sell_bug') || R7) {
    const fee = R7 ? 60 : 25;
    const paid = R7 && BUG !== 'r7_fee_too_big' ? Math.min(fee, Math.floor((state.village.gold * 50) / 100)) : Math.min(state.village.gold, fee); // bank share 50
    let added = fee - paid;
    if (R7 && BUG !== 'r7_no_cap') added = Math.min(added, Math.max(0, 300 - (state.village.debt ?? 0))); // cap 300: the excess is written off
    state.village.gold -= paid; state.village.debt = (state.village.debt ?? 0) + added;
    if (BUG !== 'debt_silent') events = [{ type: 'gold', delta: BUG === 'debt_wrong' ? -10 : -paid, reason: 'deathFee', debt: state.village.debt }, ...(added ? [{ type: 'gold', delta: added, reason: 'debtAdded', debt: state.village.debt }] : [])];
    run.deathFee = { fee: paid + added, paid, added };
  }
  for (const p of PARTS) hero.body.parts[p].hp = 3;
  hero.mind.stress = 0;
  run.status = 'dead'; run.ended = { outcome: 'dead', cause };
  run.room = null;
  state.meta.deaths++;
  state.lastRun = summary(state, 'dead', 0);
  if (BUG === 'cycle') state.lastRun.self = state.lastRun;
  if (BUG === 'bigint') state.lastRun.big = 10n;
  if (BUG === 'hidden_fn') Object.defineProperty(state, 'rngf', { value: () => 1, enumerable: false });
  if (BUG === 'undefined_prop') state.lastRun.note = undefined;
  // the burial kit (R4b): the Gravedigger leaves charity in the stash when the hero dies; it may only ADD
  if (BUG === 'stash_burial') { const kit = item(state, 'ruby'); kit.charity = true; place(state.village.stash, kit); }
  if (BUG === 'stash_burial_loot') place(state.village.stash, item(state, 'ruby')); // real loot appearing is not charity
  if (BUG === 'stash_burial_displace') { const it = state.village.stash.items.shift(); if (!it) { const kit = item(state, 'ruby'); kit.charity = true; place(state.village.stash, kit); } else state.village.stash.items.push({ x: it.x, y: it.y, item: { ...it.item, id: it.item.id + 'x', charity: true } }); }
  return events;
}
export function returnToVillage(state) {
  if (!state.run || (state.run.status !== 'dead' && state.run.status !== 'extracted')) return { ok: false, reason: 'invalid' };
  if (state.run.status === 'dead' && (BUG.startsWith('r7') || BUG === 'pouch_return')) { // the dead hero's secure-pouch coins are banked on the return home
    const pouch = state.hero.inventory.equipment.pouch;
    const coins = pouch.contents.items.filter((p) => p.item.baseId === 'gold_coins').reduce((a, p) => a + p.item.stack, 0);
    if (coins) {
      pouch.contents.items = pouch.contents.items.filter((p) => p.item.baseId !== 'gold_coins');
      const repay = BUG === 'r7_return_all_debt' ? Math.min(state.village.debt ?? 0, coins) : repayOf(state.village.debt ?? 0, coins);
      state.village.debt = (state.village.debt ?? 0) - repay;
      state.village.gold += coins - repay;
    }
  }
  state.run = null;
  restock(state);
  return { ok: true, value: undefined };
}

// ---- hero creation, progression, encounters and fights for sim:balance ---------------------------------------------
export function createHero(opts, ctx) {
  const state = { ids: ctx.ids };
  const parts = Object.fromEntries(PARTS.map((p) => [p, { hp: 30, condition: 'ok' }]));
  const equipment = Object.fromEntries(SLOTS.map((s) => [s, null]));
  const hero = { id: 'h', name: opts.name ?? 'Nameless', origin: opts.origin ?? 'templar', level: 1, xp: 0, skillPoints: 0, essence: 0, baseAttributes: { STR: 10, AGI: 10, VIT: 10, INT: 10, WIL: 10, PER: 10, LCK: 10 }, tree: { allocated: [] }, body: { parts, eyes: { eyeL: 'intact', eyeR: 'intact' }, wounds: [], prosthetics: {}, deathsDoor: false }, mind: { stress: 0, affliction: null, virtue: null, traumas: [] }, statuses: [], inventory: { equipment, pockets: grid('pockets', 4, 1, null), scrolls: [] }, tactics: [] };
  hero.inventory.pockets.mode = 'slots';
  equipment.mainHand = item(state, 'sword');
  equipment.pouch = item(state, 'reliquary_pouch');
  equipment.backpack = item(state, 'satchel');
  const g = hero.inventory.pockets; place(g, item(state, 'ration', 3));
  return hero;
}
export function grantXp(hero, amount) {
  if (BUG === 'hurt_archetype') hero.body.parts.head.hp = 7;
  hero.xp += amount; let levelsGained = 0;
  while (hero.xp >= xpToNext(hero.level) && hero.level < 60) { hero.xp -= xpToNext(hero.level); hero.level++; hero.skillPoints++; levelsGained++; }
  return { levelsGained, level: hero.level };
}
export const allocatableNodes = (hero) => [`n${hero.tree.allocated.length + 1}`, `n${hero.tree.allocated.length + 2}`];
export function allocateNode(hero, id) {
  if (hero.skillPoints < 1) return { ok: false, reason: 'not_enough_points' };
  hero.tree.allocated.push(id); hero.skillPoints--;
  return { ok: true, value: undefined };
}
export function generateItem(baseId, ctx, opts) {
  const it = item({ ids: ctx.ids }, baseId);
  it.ilvl = opts.ilvl; it.rarity = opts.rarity ?? 'common';
  return it;
}
export function rollEncounter(dungeon, depth, kind, light, rng) {
  // weighted: 'a' 80%, 'b' 15%, 'c' 5% (so the balance tool must NOT flatten distinct encounters to equal shares)
  rng.a = (rng.a + 0x6d2b79f5) >>> 0;
  let t = rng.a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const u = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  const variant = u < 0.8 ? 'a' : u < 0.95 ? 'b' : 'c';
  const level = depth + (kind === 'elite' ? 2 : kind === 'boss' ? 3 : 0) + (variant === 'c' ? 1 : 0);
  return { encounterId: `${dungeon}_${kind}_${variant}`, enemies: [{ id: kind === 'boss' ? 'boss_x' : 'ghoul', rank: 1, level }] };
}
export function simulateFight(hero0, enc, seed, opts = {}) {
  const hero = JSON.parse(JSON.stringify(hero0));
  const r = mkRng(seed);
  const maxTurns = opts.maxTurns ?? 500;
  const power = 6 + hero.level * 3 + (hero.inventory.equipment.mainHand?.ilvl ?? 1) * 2 + ((hero.inventory.equipment.mainHand?.rarity === 'rare') ? 4 : 0);
  const foes = enc.enemies.map((e, i) => ({ id: `e${i + 1}`, hp: 22 + e.level * 16, power: 5 + e.level * 3 }));
  const events = [{ type: 'combatStart', combatants: ['hero', ...foes.map((f) => f.id)], ambush: 'none', light: 80 }];
  let turns = 0, hp = Object.values(hero.body.parts).reduce((a, p) => a + p.hp, 0), stress = 0, severed = 0;
  while (turns < maxTurns && hp > 0 && foes.some((f) => f.hp > 0)) {
    turns++;
    if (BUG === 'stalemate') continue;
    events.push({ type: 'turnStart', actor: 'hero', turn: turns });
    const f = foes.find((x) => x.hp > 0);
    const dmg = Math.round(power * (0.5 + r()));
    f.hp -= dmg;
    events.push({ type: 'damage', actor: 'hero', target: f.id, amount: dmg, mitigated: 0, damageType: 'slash', crit: false, hp: Math.max(0, f.hp), source: 'skill' });
    if (f.hp <= 0) { events.push({ type: 'death', target: f.id, killer: 'hero', cause: 'damage', leavesCorpse: true }); continue; }
    const back = Math.round(f.power * (0.4 + r()));
    hp = Math.max(0, hp - back); stress += 1;
    if (r() < 0.04) { severed++; events.push({ type: 'dismember', target: 'hero', part: 'armL', role: 'arm', kind: 'sever', intensity: 2 }); }
    events.push({ type: 'damage', actor: f.id, target: 'hero', part: 'torso', amount: back, mitigated: 0, damageType: 'slash', crit: false, hp, source: 'skill' });
    if (r() < 0.1 && hero.inventory.pockets.items[0]) events.push({ type: 'itemConsumed', itemId: 'x', baseId: 'ration', reason: 'used', stackLeft: 1 });
  }
  const victory = foes.every((f) => f.hp <= 0) && hp > 0;
  if (!victory && hp <= 0) events.push({ type: 'death', target: 'hero', cause: 'damage', leavesCorpse: true });
  const outcome = victory ? 'victory' : 'defeat';
  const scale = hp / Math.max(1, Object.values(hero.body.parts).reduce((a, p) => a + p.hp, 0));
  for (const p of PARTS) hero.body.parts[p].hp = BUG === 'nan_hp' ? NaN : Math.round(hero.body.parts[p].hp * scale);
  const result = { outcome, turns, xp: victory ? 30 : 0, loot: [], kills: [], woundsTaken: Array.from({ length: severed }, () => ({ id: 'w', type: 'severed', roomsUntreated: 0, treated: false })), stressGained: stress };
  events.push({ type: 'combatEnd', outcome, result });
  return { outcome, turns, hero, result, events: opts.keepEvents && BUG !== 'no_events' ? events : undefined };
}

// ---- a miniature `botStep` (sim-world's bot interface: one public-API action per call) -----------------------------------
export const createBot = BUG === 'no_bot' ? undefined : (seed) => ({ rng: { a: seed }, policy: {}, memory: [], steps: 0 });
export function botStep(state, bot) {
  bot.steps++;
  const step = (action, args, r, extra = {}) => ({ action, args, ok: r?.ok !== false, reason: r?.reason, runEvents: r && Array.isArray(r.value) ? r.value : [], combatEvents: 0, ...extra });
  if (!state.run) return step('enterDungeon', ['ossuary'], enterDungeon(state, 'ossuary'));
  const run = state.run;
  if (run.status === 'dead' || run.status === 'extracted') return step('returnToVillage', [], returnToVillage(state));
  if (run.status === 'aftermath') return step('extract', ['boss'], extract(state, 'boss'));
  if (run.status === 'map') { const id = availableMoves(run.map, run.position)[0]; return step('moveTo', [id], moveTo(state, id)); }
  const room = run.room;
  if (room.phase === 'combat') { const r = advanceCombat(state); const over = r.events.some((e) => e.type === 'combatEnd'); return step('advanceCombat', [], { ok: true }, { combatEvents: r.events.length, runEvents: over ? [{ type: 'combatEnded' }] : [] }); }
  if (room.phase === 'loot') { const p = room.loot.items[0]; return p ? step('quickMove', [p.item.id], quickMove(state, p.item.id)) : step('leaveRoom', [], leaveRoom(state)); }
  if (room.phase === 'prompt') return step('resolveRoom', [room.prompt.choices[0].id], resolveRoom(state, room.prompt.choices[0].id));
  return step('leaveRoom', [], leaveRoom(state));
}
