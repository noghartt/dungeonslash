// The bot and the invariant harness behind `pnpm sim:fuzz`. It plays whole expeditions through the PUBLIC sim API
// (sim/run, sim/village, sim/inventory, sim/stats) and checks the invariants of sim-invariants.mjs after every call.
// Everything the bot decides comes from a seeded PRNG of its own, so (seed ⇒ same run) and a failure is reproduced by
// re-running its seed. See docs/TESTING.md "sim:fuzz".
import { createHash } from 'node:crypto';
import { isNotImplemented } from './not-implemented.mjs';
import { checkCombat, checkDeath, checkJson, checkEvents, checkState, collectItems, diffLedger, ledger } from './sim-invariants.mjs';

export const ORIGINS = ['templar', 'hunter', 'occultist', 'gravedigger'];
const PERSONAS = ['cautious', 'greedy', 'diver'];
const SHOP_WANTS = ['ration', 'torch_bundle', 'bandage', 'blood_vial', 'antiseptic', 'splint', 'tourniquet', 'return_bell', 'fire_oil', 'laudanum'];

export function mulberry32(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (n) => Math.floor(next() * n),
    chance: (p) => next() < p,
    pick: (arr) => arr[Math.floor(next() * arr.length)],
  };
}

/** Thrown when a sim stub has not been implemented yet: the runner reports it as "area not implemented". */
export class AreaNotImplemented extends Error {
  constructor(what) { super(what); this.name = 'AreaNotImplemented'; }
}

/** A broken invariant: carries everything needed to reproduce and debug it. */
export class FuzzFailure extends Error {
  constructor(kind, messages, extra = {}) { super(`${kind}: ${messages[0]}`); this.kind = kind; this.messages = messages; Object.assign(this, extra); }
}

const sha = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12);
const dump = (v) => { try { return JSON.stringify(v); } catch { return null; } };
const clone = (v) => { const d = dump(v); return d === null ? null : JSON.parse(d); };
const short = (v, n = 90) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s && s.length > n ? s.slice(0, n - 1) + '…' : s; };

/**
 * Play one seed. `api` = { run, village, inventory?, stats?, dungeon, … } (module namespaces), `env` = invariant helpers.
 * Returns { seed, steps, hashes, finalHash, stats } or throws FuzzFailure / AreaNotImplemented.
 * opts: { expeditions, maxSteps (per expedition), maxDepth, check (false = replay only hashes), verbose, log }
 */
export function playSeed(api, env, seed, opts = {}) {
  const o = { expeditions: 3, maxSteps: 2500, maxFightActions: 700, maxDepth: 6, check: true, ...opts };
  const rng = mulberry32(seed * 7919 + 13);
  const botRng = { a: (seed * 2654435761) >>> 0 || 1, b: 0x9e3779b9, c: 0x85ebca6b, d: 0xc2b2ae35 }; // RngState for the bot's own sim/body calls
  const persona = PERSONAS[seed % PERSONAS.length];
  const stats = { expeditions: 0, deaths: 0, extractions: 0, maxDepth: 0, fights: 0, bossesKilled: 0, rooms: {}, rejected: {}, actions: {}, bought: 0, sold: 0, persona };
  const hashes = [];
  const actions = [];
  let step = 0;
  let expedition = 0;
  let state = null;
  let lastHash = null, sameHash = 0;
  let prevIds = 0;
  const knownTraps = new Map(); // `${dungeon}|${depth}|${seed}` → Set of node ids whose trap the hero detected (contract-9: knowledge is kept)
  let runFrozen = null; // { stash, shops, gold, debt } while a run is active
  const fightEvents = [];
  let fightActions = 0;

  const fail = (kind, messages, before, extra) => {
    throw new FuzzFailure(kind, messages, { seed, step, expedition, persona, recent: actions.slice(-14), actions: actions.slice(), stateBefore: before ? JSON.parse(before) : null, stateAfter: state ? clone(state) : null, hashes: hashes.slice(), ...extra });
  };

  /** JSON of the state; a state that cannot be serialized (cycle, BigInt, …) is an invariant failure with the JSON walk's explanation. */
  const serialize = (before) => {
    try { return JSON.stringify(state); } catch (e) {
      const msgs = checkJson(state, { allowShared: env.allowSharedRefs });
      fail('invariant', msgs.length ? msgs : [`state is not serializable: ${e.message}`], before ?? null);
    }
  };


  /**
   * Rules about the map that every step must keep: contract-6 R1 (a successful flee slips PAST the room: node `fled` + `visited`, position
   * stays on it, run.room cleared, status 'map', no XP, no loot, the `stress` event of FLEE_STRESS) and contract-9 (trap knowledge never
   * un-detects within a level).
   */
  const checkMapRules = (st, res, beforeStr, failFn) => {
    const run = st.run;
    const key = `${run.map.dungeon}|${run.map.depth}|${run.map.seed}`;
    const known = knownTraps.get(key) ?? new Set();
    for (const n of run.map.nodes) {
      if (known.has(n.id) && !n.trapDetected) failFn('invariant', [`map: the trap of ${n.id} was detected earlier on this level but trapDetected is gone (knowledge is kept, contract-9)`], beforeStr);
      if (n.trapDetected) known.add(n.id);
    }
    knownTraps.set(key, known);
    const ev = runEventsOf(res);
    const fled = ev.find((e) => e.type === 'combatEnded' && e.outcome === 'fled');
    if (fled) stats.flees = (stats.flees ?? 0) + 1;
    if (!fled || fled.fledNode === undefined) return; // sims before contract-6 do not name the node: nothing to check
    const was = JSON.parse(beforeStr);
    const node = run.map.nodes.find((n) => n.id === fled.fledNode);
    const bad = [];
    if (!node) bad.push(`fledNode ${fled.fledNode} is not on the map`);
    else {
      if (!node.fled) bad.push(`node ${node.id} is not marked fled`);
      if (!node.visited) bad.push(`node ${node.id} is not marked visited`);
    }
    // the stress of slipping past can itself kill (a heart attack at 200 right after the retreat): then the death rules apply instead
    const diedOfIt = run.status === 'dead';
    if (!diedOfIt) {
      if (run.status !== 'map') bad.push(`status is '${run.status}', expected 'map'`);
      if (run.room !== null) bad.push('run.room was not cleared');
      if (run.position !== fled.fledNode) bad.push(`position is ${run.position}, it must stay on the fled node ${fled.fledNode}`);
      if (st.hero.xp !== was.hero.xp || st.hero.level !== was.hero.level) bad.push(`a fled fight granted XP (level ${was.hero.level} xp ${was.hero.xp} → level ${st.hero.level} xp ${st.hero.xp})`);
    }
    const stress = ev.find((e) => e.type === 'stress' && e.reason === 'fled');
    if (!stress) bad.push("no `stress` event with reason 'fled' (the price of slipping past)");
    // a resolve test passed with a VIRTUE right after the retreat resets stress downwards: the event's net delta may then be <= 0
    else if (!diedOfIt && !(stress.delta > 0) && !ev.some((e) => e.type === 'virtue')) bad.push(`the flee stress is ${stress.delta}: slipping past must cost stress (FLEE_STRESS 10, scaled by the hero's stress resistance)`);
    if (bad.length) failFn('flee-rule', bad.map((m) => `flee: ${m}`), beforeStr);
  };

  /** Run one sim call with checks. `kind`: 'result' (returns Result), 'other'. `expect`: optional extra validation. */
  const act = (label, fn, { ledgerRule, post, progress = false } = {}) => {
    step++;
    const before = serialize(null);
    const ledgerBefore = o.check && ledgerRule ? ledger(state) : null;
    const beforeStatus = state.run?.status ?? null;
    actions.push(label);
    stats.actions[label.replace(/\(.*$/, '')] = (stats.actions[label.replace(/\(.*$/, '')] ?? 0) + 1;
    let res;
    try {
      res = fn();
    } catch (e) {
      if (isNotImplemented(e)) throw new AreaNotImplemented(String(e.message).replace(/^not implemented:\s*/, ''));
      fail('exception', [`${label} threw ${e?.name ?? 'Error'}: ${e?.message ?? e}`, ...(e?.stack ? [String(e.stack).split('\n').slice(1, 6).join('\n')] : [])], before);
    }
    if (res && typeof res === 'object' && typeof res.action === 'string') {
      // a bot step (sim-world's botStep): name the log line after what the bot actually did
      actions[actions.length - 1] = `${res.action}(${(res.args ?? []).map((a) => short(a, 24)).join(',')})`;
      const key = res.action;
      stats.actions[key] = (stats.actions[key] ?? 0) + 1;
    }
    const afterStr = serialize(before);
    const ok = !(res && typeof res === 'object' && res.ok === false);
    if (!ok) {
      stats.rejected[`${label.replace(/\(.*$/, '')}:${res.reason}`] = (stats.rejected[`${label.replace(/\(.*$/, '')}:${res.reason}`] ?? 0) + 1;
      if (o.check && afterStr !== before) fail('failed-action-changed-state', [`${label} returned ok:false (${res.reason}${res.message ? ': ' + res.message : ''}) but changed the state`], before);
    }
    // budgets hold in replay mode too: a sim that is only sometimes stuck must not hang the second run
    if (step > o.maxSteps * (expedition + 1)) fail('step-budget', [`more than ${o.maxSteps} actions in expedition ${expedition + 1} without finishing (stuck loop?). Last: ${actions.slice(-6).join(' → ')}`], before);
    if (o.check) {
      const errs = checkState(state, env);
      if (errs.length) fail('invariant', errs.slice(0, 12), before);
      if (state.ids.next < prevIds) fail('invariant', [`ids.next went backwards: ${prevIds} → ${state.ids.next}`], before);
      prevIds = state.ids.next;
      if (ledgerRule && ok) {
        const diff = diffLedger(ledgerBefore, ledger(state));
        const bad = ledgerRule(diff, res);
        if (bad) fail('item-conservation', [`${label}: ${bad}; ledger change ${JSON.stringify(diff)}`], before);
      }
      if (runFrozen && (state.run || beforeStatus !== null)) {
        if (state.run) {
          const stashNow = dump(state.village.stash);
          if (stashNow !== runFrozen.stash) {
            // the one exception (R4b, #709): the Gravedigger leaves a burial kit in the stash when the hero DIES; nothing already there moves
            if (!(beforeStatus !== 'dead' && state.run.status === 'dead')) fail('invariant', [`the stash changed during the expedition (${label})`], before);
            const was = JSON.parse(runFrozen.stash).items, now = JSON.parse(stashNow).items;
            const nowById = new Map(now.map((p) => [p.item.id, p]));
            const sansStack = (p) => JSON.stringify({ ...p, item: { ...p.item, stack: 0 } });
            // existing stacks may GROW (the kit's ration joins yours), nothing may move, shrink or vanish
            const moved = was.filter((p) => { const q = nowById.get(p.item.id); return !q || sansStack(q) !== sansStack(p) || q.item.stack < p.item.stack; });
            if (moved.length) fail('invariant', [`${label}: the death changed or removed ${moved.length} item(s) already in the stash (${moved.slice(0, 3).map((p) => p.item.baseId).join(', ')}); the burial kit may only ADD (new items or taller stacks)`], before);
            // only CHARITY units (`item.charity`) may appear: the burial kit, never real loot or a copy of the hero's gear
            const wasById = new Map(was.map((p) => [p.item.id, p]));
            let added = 0;
            for (const p of now) {
              const before0 = wasById.get(p.item.id);
              const grown = before0 ? p.item.stack - before0.item.stack : p.item.stack;
              if (grown <= 0) continue;
              if (!p.item.charity) fail('invariant', [`${label}: ${grown} unit(s) of ${p.item.baseId} appeared in the stash at death and are not charity (the burial kit is \`charity: true\`)`], before);
              added += grown;
            }
            if (added > 12) fail('invariant', [`${label}: the burial kit added ${added} units to the stash (a small charity kit is expected)`], before);
            runFrozen.stash = stashNow;
          }
        }
        if (state.run && dump(state.village.shops) !== runFrozen.shops) fail('invariant', [`village shops changed during the expedition (${label})`], before);
        // Banked gold and the Gravedigger's debt (contract-4 death debt) are reconciled EXACTLY, step by step:
        //  - an ordinary step (move, fight, loot, use…): banked gold and debt are unchanged;
        //  - the dying step: gold falls by exactly the `deathFee` events and debt rises by exactly `debtAdded`;
        //  - the extracting step (and the return home): gold rises by the `deposited` events and the debt falls by the
        //    `debtRepaid` events, and no more money appears than coins left the hero's bags;
        //  - returning home banks the coins still carried (after a death: the secure pouch's), bounded by the coins that left the bags.
        const ev = runEventsOf(res);
        const evVisible = Boolean(res && (Array.isArray(res.runEvents) || (res.ok === true && Array.isArray(res.value))));
        const sumOf = (reason, f = (e) => e.delta) => ev.filter((e) => e.type === 'gold' && e.reason === reason).reduce((a, e) => a + f(e), 0);
        const fee = sumOf('deathFee', (e) => -e.delta), added = sumOf('debtAdded'), repaidEv = sumOf('debtRepaid'), depositedEv = sumOf('deposited');
        const gold = state.village.gold, debt = state.village.debt ?? 0;
        const dGold = gold - runFrozen.gold, dDebt = debt - runFrozen.debt;
        const status1 = state.run?.status ?? null;
        const died = beforeStatus !== 'dead' && status1 === 'dead';
        const extracted = beforeStatus !== 'extracted' && status1 === 'extracted';
        const returned = beforeStatus !== null && state.run === null;
        if (Number.isFinite(env.consts.debtCap) && debt > env.consts.debtCap) fail('invariant', [`${label}: village.debt ${debt} exceeds DEBT_CAP ${env.consts.debtCap} (R7: the excess is written off)`], before);
        const bank = `banked gold ${runFrozen.gold} → ${gold}, debt ${runFrozen.debt} → ${debt}`;
        if (died) {
          if (dGold !== -fee) fail('invariant', [`${label}: the hero died but ${bank}: the events account for a deathFee of ${fee}${evVisible ? '' : ' (the action returned no run events)'}`], before);
          if (dDebt !== added) fail('invariant', [`${label}: the hero died but ${bank}: the events add ${added} debt (debtAdded)`], before);
          const maxFromBank = Math.floor((runFrozen.gold * env.consts.bankShare) / 100);
          if (fee > maxFromBank) fail('invariant', [`${label}: the Gravedigger took ${fee} from a bank of ${runFrozen.gold}; at most DEATH_FEE_BANK_SHARE_PCT (${env.consts.bankShare} %) = ${maxFromBank} may be taken (R7)`], before);
        } else if (extracted || returned) { // returning home banks what the hero still carries: after a death that is the secure pouch's coins
          const was = JSON.parse(before);
          const coinsBefore = carriedCoins(was), coinsAfter = carriedCoins(state);
          if (dGold < 0 || dDebt > 0) fail('invariant', [`${label}: an extraction must not take money from the bank or add debt (${bank})`], before);
          if (dGold + -dDebt > coinsBefore - coinsAfter) fail('invariant', [`${label}: ${bank}: ${dGold + -dDebt} gold appeared in the bank / was repaid but only ${coinsBefore - coinsAfter} coins left the hero's bags (money created)`], before);
          if (extracted && evVisible) {
            const income = depositedEv + repaidEv; // what the deposit was worth before the debt took its share
            const wantRepay = Math.min(runFrozen.debt, Math.ceil((income * env.consts.repayShare) / 100));
            if (repaidEv !== wantRepay) fail('invariant', [`${label}: ${income} coins deposited with ${runFrozen.debt} debt: ${repaidEv} went to the debt, DEBT_REPAY_SHARE_PCT (${env.consts.repayShare} %) says ${wantRepay} (R7)`], before);
          }
          if (extracted && evVisible && (dGold !== depositedEv || -dDebt !== repaidEv)) fail('invariant', [`${label}: ${bank} but the events say deposited ${depositedEv}, debt repaid ${repaidEv}`], before);
        } else if (dGold !== 0 || dDebt !== 0) {
          fail('invariant', [`${label}: ${bank} during the expedition: banked gold and debt may change only when the hero dies (deathFee/debtAdded) or extracts (deposited/debtRepaid)`], before);
        }
        if (res && res.ok !== false && died && state.lastRun) {
          const lr = state.lastRun;
          if (lr.deathFee !== undefined && lr.deathFee !== (lr.feePaid ?? 0) + (lr.debtAdded ?? 0)) fail('invariant', [`lastRun: deathFee ${lr.deathFee} ≠ feePaid ${lr.feePaid} + debtAdded ${lr.debtAdded}`], before);
          if (lr.debt !== undefined && lr.debt !== debt) fail('invariant', [`lastRun.debt ${lr.debt} ≠ village.debt ${debt}`], before);
        }
        runFrozen.gold = gold;
        runFrozen.debt = debt;
      }
      if (state.run?.map) checkMapRules(state, res, before, fail);
      if (beforeStatus !== 'dead' && state.run?.status === 'dead') {
        const errs2 = checkDeath(JSON.parse(before), state);
        if (errs2.length) fail('death-rule', errs2, before);
      }
      if (post && ok) { const bad = post(res, JSON.parse(before)); if (bad) fail('invariant', [`${label}: ${bad}`], before); }
    }
    const h = sha(afterStr);
    hashes.push(h);
    if (o.check && ok && h === lastHash) {
      sameHash++;
      if (sameHash >= 3 && progress) fail('stuck', [`state did not change in ${sameHash + 1} consecutive actions (last: ${actions.slice(-4).join(', ')})`], before);
    } else sameHash = 0;
    lastHash = h;
    if (o.verbose) o.log?.(`  ${String(step).padStart(4)} ${label}${ok ? '' : `  ✗ ${res.reason}`}`);
    return res;
  };

  // ---------------------------------------------------------------- bot helpers
  const heroItems = () => collectItems({ hero: state.hero, village: { stash: null }, run: null }).map((x) => x.item);
  const allOwned = () => collectItems(state);
  const baseOf = (it) => env.baseOf(it);
  const ledgerUnchanged = (diff) => (Object.keys(diff).length ? 'moving items must not create or destroy any' : null);
  const hasFn = (mod, name) => typeof api[mod]?.[name] === 'function';

  const randomCell = (grid) => ({ x: rng.int(grid.w), y: rng.int(grid.h) });

  const monkeyInventory = () => {
    if (!hasFn('inventory', 'moveItem')) return;
    const inv = api.inventory;
    const roll = rng.int(7);
    const owned = allOwned();
    if (!owned.length) return;
    const pick = rng.pick(owned).item;
    if (roll === 0 && hasFn('inventory', 'equip') && baseOf(pick).slots?.length) {
      act(`equip(${pick.baseId})`, () => inv.equip(state, pick.id), { ledgerRule: ledgerUnchanged });
    } else if (roll === 1 && hasFn('inventory', 'unequip')) {
      const slots = Object.entries(state.hero.inventory.equipment).filter(([, it]) => it).map(([s]) => s);
      if (slots.length) { const s = rng.pick(slots); act(`unequip(${s})`, () => inv.unequip(state, s), { ledgerRule: ledgerUnchanged }); }
    } else if (roll === 2 && hasFn('inventory', 'rotate')) {
      act(`rotate(${pick.baseId})`, () => inv.rotate(state, pick.id), { ledgerRule: ledgerUnchanged });
    } else if (roll === 3 && hasFn('inventory', 'splitStack') && pick.stack > 1) {
      const gridId = state.run ? 'pockets' : rng.pick(['pockets', 'stash']);
      const g = gridId === 'stash' ? state.village.stash : state.hero.inventory.pockets;
      const c = randomCell(g);
      act(`splitStack(${pick.baseId},1)`, () => inv.splitStack(state, pick.id, 1, { kind: 'grid', gridId, ...c }), { ledgerRule: ledgerUnchanged });
    } else if (roll === 4 && hasFn('inventory', 'quickMove')) {
      act(`quickMove(${pick.baseId})`, () => inv.quickMove(state, pick.id), { ledgerRule: ledgerUnchanged });
    } else if (roll === 5 && hasFn('inventory', 'prepareScroll') && baseOf(pick).spell) {
      act(`prepareScroll(${pick.baseId})`, () => inv.prepareScroll(state, pick.id, rng.int(Math.max(1, state.hero.inventory.scrolls.length))), { ledgerRule: ledgerUnchanged });
    } else {
      const grids = state.run ? ['pockets'] : ['pockets', 'stash'];
      const gridId = rng.pick(grids);
      const g = gridId === 'stash' ? state.village.stash : state.hero.inventory.pockets;
      const c = randomCell(g);
      act(`moveItem(${pick.baseId}→${gridId}@${c.x},${c.y})`, () => inv.moveItem(state, pick.id, { kind: 'grid', gridId, ...c, rotated: rng.chance(0.3) }), { ledgerRule: ledgerUnchanged });
    }
  };

  const shopping = () => {
    if (!hasFn('village', 'buy')) return;
    for (const [shopId, shop] of Object.entries(state.village.shops ?? {})) {
      if (!shop?.offers?.length || shopId === 'peddler') continue;
      const wants = shop.offers.filter((of) => SHOP_WANTS.includes(of.item.baseId) || rng.chance(0.05));
      for (const of of wants.slice(0, 3)) {
        if (!rng.chance(0.7)) continue;
        const n = Math.min(of.stock === -1 ? 3 : of.stock, 1 + rng.int(3)) || 1;
        const gold = state.village.gold;
        const base = of.item.baseId;
        const res = act(`buy(${shopId},${base}×${n})`, () => api.village.buy(state, shopId, of.item.id, n), {
          ledgerRule: (diff) => (diff[base] === n && Object.keys(diff).length === 1 ? null : `buying ${n}× ${base} must add exactly that to the inventory`),
          post: (r) => (state.village.gold !== gold - r.value.paid ? `gold ${gold} → ${state.village.gold} but paid ${r.value.paid}` : r.value.paid < 0 ? 'negative price' : null),
        });
        if (res.ok) stats.bought += n;
      }
    }
  };

  const selling = () => {
    if (!hasFn('village', 'sell')) return;
    const candidates = heroItems().filter((it) => !it.contents && !Object.values(state.hero.inventory.equipment).includes(it));
    for (const it of candidates.slice(0, 2)) {
      if (!rng.chance(0.5)) continue;
      const n = Math.max(1, Math.min(it.stack, 1 + rng.int(2)));
      const gold = state.village.gold;
      const res = act(`sell(${it.baseId}×${n})`, () => api.village.sell(state, 'market', it.id, n), {
        ledgerRule: (diff) => (diff[it.baseId] === -n && Object.keys(diff).length === 1 ? null : `selling ${n}× ${it.baseId} must remove exactly that`),
        // sale proceeds pay the Gravedigger's debt first (contract-4): the bank gains only the rest
        post: (r, b) => {
          const d0 = b.village.debt ?? 0, repaid = Math.min(d0, Math.max(0, Math.ceil((r.value.gained * env.consts.repayShare) / 100)));
          if (r.value.gained < 0) return 'negative sale price';
          if (state.village.gold !== gold + r.value.gained - repaid) return `gold ${gold} → ${state.village.gold} but gained ${r.value.gained} with ${d0} debt to repay first`;
          if ((state.village.debt ?? 0) !== d0 - repaid) return `debt ${d0} → ${state.village.debt ?? 0}, expected ${d0 - repaid}`;
          return null;
        },
      });
      if (res.ok) stats.sold += n;
    }
  };

  const services = () => {
    if (!hasFn('village', 'listServices') || !hasFn('village', 'treat')) return;
    for (const building of ['chapel', 'surgeon', 'smithy', 'vault']) {
      let offers;
      offers = act(`listServices(${building})`, () => api.village.listServices(state, building));
      const enabled = (offers ?? []).filter((x) => x.enabled && x.price <= state.village.gold);
      if (!enabled.length || !rng.chance(0.5)) continue;
      const of = rng.pick(enabled);
      const gold = state.village.gold;
      act(`treat(${of.service})`, () => api.village.treat(state, of.service, of.target), { post: (r) => (state.village.gold !== gold - r.value.paid ? `gold ${gold} → ${state.village.gold} but paid ${r.value.paid}` : null) });
    }
    if (hasFn('village', 'upgradeVault') && rng.chance(0.15)) { const g = state.village.gold; act('upgradeVault', () => api.village.upgradeVault(state), { post: (r) => (state.village.gold !== g - r.value.paid ? `gold ${g} → ${state.village.gold} but paid ${r.value.paid}` : null) }); }
    if (hasFn('village', 'upgradePouch') && rng.chance(0.1)) { const g = state.village.gold; act('upgradePouch', () => api.village.upgradePouch(state), { post: (r) => (state.village.gold !== g - r.value.paid ? `gold ${g} → ${state.village.gold} but paid ${r.value.paid}` : null) }); }
  };

  const spendPoints = () => {
    if (!hasFn('stats', 'allocatableNodes')) return;
    for (let i = 0; i < 4 && state.hero.skillPoints > 0; i++) {
      const nodes = api.stats.allocatableNodes(state.hero);
      if (!nodes.length) break;
      const id = rng.pick(nodes);
      act(`allocateNode(${id})`, () => api.stats.allocateNode(state.hero, id), { post: (r, b) => (b.hero.skillPoints - 1 !== state.hero.skillPoints ? `skillPoints ${b.hero.skillPoints} → ${state.hero.skillPoints}` : null) });
    }
  };

  /** Hero HP as a fraction of the sum of its parts' maxima (1 when the sim exposes no stats). */
  const hpPct = () => {
    const hero = state.hero;
    const maxHp = env.maxHp?.(hero, state);
    if (!maxHp || !env.partMaxHp) return 1;
    let hp = 0, max = 0;
    for (const [id, bp] of Object.entries(hero.body.parts)) { hp += bp.hp; max += env.partMaxHp(maxHp, id); }
    return max ? hp / max : 1;
  };

  /**
   * "Lifeline" (the diver persona, or --lifeline for all): between rooms the hero is healed to full through sim/body so that the
   * bot survives long enough to reach bosses, aftermaths, deeper levels and endless depths, which a mortal bot never sees.
   */
  const lifeline = () => {
    if (!hasFn('body', 'healBody') || hpPct() >= 0.7) return;
    const hero = state.hero;
    act('lifeline(heal)', () => {
      const ctx = { rng: botRng, ids: state.ids };
      api.body.healBody(hero.body, 9999, env.maxHp(hero, state), ctx);
      for (const w of [...hero.body.wounds]) if (hasFn('body', 'healWound')) api.body.healWound(hero.body, w.id);
      hero.mind.stress = 0;
      // the removed wounds changed the stats (a concussion costs INT): grow the scroll slots to the stat like the village does
      if (hasFn('inventory', 'syncScrollSlots') && env.scrollSlots) api.inventory.syncScrollSlots(hero, env.scrollSlots(hero, state));
      return { ok: true, value: undefined };
    });
  };

  const useSupplies = () => {
    if (!hasFn('run', 'useItem')) return;
    const mine = heroItems();
    const find = (base) => mine.find((it) => it.baseId === base);
    const noGain = (diff) => (Object.values(diff).some((d) => d > 0) ? 'using an item must not create items' : null);
    const hero = state.hero;
    const run = state.run;
    if (run.hunger?.starving || (run.hunger && run.hunger.roomsSinceMeal >= run.hunger.nextMealAt)) { const it = find('ration'); if (it) act('useItem(ration)', () => api.run.useItem(state, it.id), { ledgerRule: noGain }); }
    if (run.light < 45) { const it = find('torch_bundle'); if (it) act('useItem(torch_bundle)', () => api.run.useItem(state, it.id), { ledgerRule: noGain }); }
    if (hpPct() < 0.55) { const it = find('greater_blood_vial') ?? find('blood_vial'); if (it) act(`useItem(${it.baseId})`, () => api.run.useItem(state, it.id), { ledgerRule: noGain }); }
    const wound = hero.body.wounds[0];
    if (wound && rng.chance(0.6)) { const it = find(rng.pick(['bandage', 'splint', 'antiseptic', 'tourniquet'])); if (it) act(`useItem(${it.baseId})`, () => api.run.useItem(state, it.id, { woundId: wound.id }), { ledgerRule: noGain }); }
    if (hero.mind.stress > 120 && rng.chance(0.5)) { const it = find('laudanum') ?? find('smelling_salts'); if (it) act(`useItem(${it.baseId})`, () => api.run.useItem(state, it.id), { ledgerRule: noGain }); }
  };

  const lootRoom = () => {
    const room = state.run.room;
    for (const p of [...(room.loot?.items ?? [])]) {
      if (!state.run?.room?.loot?.items.some((q) => q.item.id === p.item.id)) continue;
      if (hasFn('inventory', 'quickMove')) act(`quickMove(loot:${p.item.baseId})`, () => api.inventory.quickMove(state, p.item.id), { ledgerRule: ledgerUnchanged });
    }
    act('leaveRoom', () => api.run.leaveRoom(state), { progress: true });
  };

  const fightStep = () => {
    const room = state.run.room;
    if (rng.chance(0.06) && hasFn('run', 'commandCombat')) {
      const cmd = rng.pick([{ kind: 'flee' }, { kind: 'useBeltItem', slot: rng.int(4) }, { kind: 'cancel' }]);
      act(`commandCombat(${cmd.kind})`, () => api.run.commandCombat(state, cmd), { });
    }
    if (hpPct() < 0.3 && rng.chance(0.4) && hasFn('run', 'commandCombat')) act('commandCombat(flee)', () => api.run.commandCombat(state, { kind: 'flee' }));
    const turnBefore = room.combat.turn;
    const r = act('advanceCombat', () => api.run.advanceCombat(state), { progress: true });
    const events = r?.events ?? [];
    fightEvents.push(...events);
    if (events.length && o.check && state.run?.room?.combat && state.run.room.combat.turn < turnBefore) fail('invariant', [`combat.turn went backwards ${turnBefore} → ${state.run.room.combat.turn}`], null);
    if (events.some((e) => e.type === 'combatEnd')) {
      if (o.check) { const errs = checkEvents(fightEvents); if (errs.length) fail('combat-events', errs.slice(0, 10), null, { events: fightEvents.slice(-60) }); }
      fightEvents.length = 0;
      stats.fights++;
      fightActions = 0;
    } else if (++fightActions > o.maxFightActions) {
      fail('step-budget', [`a fight lasted more than ${o.maxFightActions} actions without ending (turn ${state.run.room.combat?.turn}); the engine's maxTurns guard did not trigger`], null, { events: fightEvents.slice(-40) });
    }
  };

  const mapStep = () => {
    const run = state.run;
    const moves = api.dungeon.availableMoves(run.map, run.position);
    if (!moves.length) fail('stuck', [`status 'map' at ${run.position} but availableMoves is empty (depth ${run.depth}, row ${run.map.nodes.find((n) => n.id === run.position)?.row}/${run.map.rows - 1})`], dump(state));
    useSupplies();
    if (state.run.status !== 'map') return;
    // a fled room can never be entered again: ask the sim to (it must refuse and change nothing)
    const fledNodes = run.map.nodes.filter((n) => n.fled);
    if (fledNodes.length && rng.chance(0.5)) {
      const target = rng.pick(fledNodes);
      const r = act(`moveTo(fled ${target.id})`, () => api.run.moveTo(state, target.id));
      if (r.ok) fail('flee-rule', [`moveTo(${target.id}) succeeded on a fled node: a fled fight is never fought again`], dump(state));
      if (state.run.status !== 'map') return;
    }
    if (persona === 'diver' || o.lifeline) lifeline();
    const byId = new Map(run.map.nodes.map((n) => [n.id, n]));
    const hurt = hpPct() < 0.6;
    const weight = (n) => ({ cautious: hurt ? { elite: 0.05, trap: 0.2, combat: 0.4, rest: 6, exit: 6 } : { elite: 0.15, trap: 0.4, rest: 3, combat: 1 }, greedy: { treasure: 3, curio: 3, elite: 2 }, diver: { exit: 0.1, rest: 0.5, boss: 5 } }[persona][n.type] ?? 1);
    const ws = moves.map((id) => weight(byId.get(id)));
    let t = rng.next() * ws.reduce((a, b) => a + b, 0), idx = 0;
    while (idx < ws.length - 1 && (t -= ws[idx]) > 0) idx++;
    const id = moves[idx];
    const type = byId.get(id).type;
    stats.rooms[type] = (stats.rooms[type] ?? 0) + 1;
    act(`moveTo(${id}:${type})`, () => api.run.moveTo(state, id), { progress: true });
  };

  const roomStep = () => {
    const room = state.run.room;
    if (room.phase === 'combat') return fightStep();
    if (room.phase === 'loot') return lootRoom();
    if (room.phase === 'done') { act('leaveRoom', () => api.run.leaveRoom(state), { progress: true }); return; }
    const choices = room.prompt?.choices ?? [];
    const enabled = choices.filter((c) => c.enabled);
    if (rng.chance(0.2)) monkeyInventory();
    if (state.run.status !== 'room' || state.run.room?.phase !== 'prompt') return;
    if (!enabled.length) {
      const r = act('leaveRoom', () => api.run.leaveRoom(state), { progress: true });
      if (!r.ok) fail('stuck', [`room ${room.type} (${room.nodeId}) has no enabled choice and leaveRoom fails (${r.reason}): the hero cannot continue`], dump(state));
      return;
    }
    const c = rng.pick(enabled);
    act(`resolveRoom(${c.id})`, () => api.run.resolveRoom(state, c.id), { progress: true });
  };

  const aftermath = () => {
    const method = api.run.canExtract(state);
    const hurt = state.hero.body.wounds.length > 1 || state.hero.mind.stress > 100;
    const dive = persona === 'diver' ? 0.9 : persona === 'greedy' ? 0.5 : 0.25;
    if (state.run.depth < o.maxDepth && (!method || (!hurt && rng.chance(dive)))) {
      const r = act('descend', () => api.run.descend(state));
      if (r.ok) { stats.maxDepth = Math.max(stats.maxDepth, state.run.depth); return; }
    }
    const m = method ?? 'boss';
    const r = act(`extract(${m})`, () => api.run.extract(state, m));
    if (!r.ok) fail('stuck', [`aftermath: neither descend nor extract(${m}) is possible (${r.reason})`], dump(state));
  };

  // everything below runs inside one boundary: stubs become AreaNotImplemented, any other throw outside `act` (a query such as
  // availableMoves, an env helper) becomes a FuzzFailure with the seed and recent actions instead of crashing the tool
  try {
    // ---------------------------------------------------------------- the game
    state = api.run.newGame({ seed, origin: ORIGINS[seed % ORIGINS.length], name: 'Fuzz' });
    actions.push(`newGame(seed ${seed}, ${ORIGINS[seed % ORIGINS.length]})`);
    step++;
    if (o.check) { const errs = checkState(state, env); if (errs.length) fail('invariant', errs.slice(0, 12), null); }
    hashes.push(sha(serialize(null)));
    prevIds = state.ids.next;

      if (o.heroLevel > 1 && hasFn('stats', 'grantXp')) {
      // a stronger bot reaches the boss aftermath, deeper levels and endless depths that a level-1 hero never sees
      act(`grantXp(→level ${o.heroLevel})`, () => { for (let g = 0; g < 200 && state.hero.level < o.heroLevel; g++) api.stats.grantXp(state.hero, Math.max(1, api.stats.xpToNext(state.hero.level) - state.hero.xp)); return { ok: true, value: undefined }; });
    }
    if (o.attrs > 0) {
      // data-only power-up (base attributes are plain data): a hero that survives bosses reaches deep and endless levels
      act(`attrs(+${o.attrs})`, () => {
        for (const a of Object.keys(state.hero.baseAttributes)) state.hero.baseAttributes[a] += o.attrs;
        if (hasFn('inventory', 'syncScrollSlots')) api.inventory.syncScrollSlots(state.hero, env.scrollSlots(state.hero, state));
        if (hasFn('body', 'healBody')) api.body.healBody(state.hero.body, 99999, env.maxHp(state.hero, state), { rng: botRng, ids: state.ids });
        return { ok: true, value: undefined };
      });
    }
    if (o.simBot) {
      // `--bot sim`: sim-world's botStep drives (exactly one public-API action per call) under THIS harness: invariants after every
      // step, budgets, run isolation, death rule, determinism by replay. Its refusals (ok:false) must leave the state unchanged.
      const bot = api.run.createBot(seed, o.botPolicy);
      let done = 0, refusedInRow = 0;
      while (done < o.expeditions) {
        expedition = done;
        const r = act('botStep', () => api.run.botStep(state, bot), { progress: true });
        refusedInRow = r.ok === false ? refusedInRow + 1 : 0;
        if (refusedInRow >= 40) fail('stuck', [`the bot was refused ${refusedInRow} times in a row (last: ${actions.slice(-3).join(', ')} → ${r.reason ?? '?'})`], dump(state));
        if (r.ok !== false && r.action === 'enterDungeon') {
          runFrozen = { stash: dump(state.village.stash), shops: dump(state.village.shops), gold: state.village.gold, debt: state.village.debt ?? 0 };
          stats.expeditions++;
          stats.maxDepth = Math.max(stats.maxDepth, 1);
        }
        if (r.ok !== false && r.action === 'descend') stats.maxDepth = Math.max(stats.maxDepth, state.run?.depth ?? 0);
        if (r.ok !== false && r.action === 'advanceCombat' && r.runEvents?.some((e) => e.type === 'combatEnded' || e.type === 'died')) stats.fights++;
        if (r.ok !== false && r.action === 'moveTo' && state.run?.room) stats.rooms[state.run.room.type] = (stats.rooms[state.run.room.type] ?? 0) + 1;
        if (r.ok !== false && r.action === 'returnToVillage') {
          if (state.lastRun?.outcome === 'dead') stats.deaths++; else stats.extractions++;
          runFrozen = null;
          done++;
        }
      }
      stats.bossesKilled = Math.max(stats.bossesKilled, state.meta.bossesKilled ?? 0);
      delete stats.actions.botStep;
      stats.persona = 'sim-bot';
      return { seed, steps: step, hashes, actions, finalHash: sha(serialize(null)), stats };
    }
    for (expedition = 0; expedition < o.expeditions; expedition++) {
      // ---- village
      spendPoints();
      if (hasFn('run', 'loadoutWarnings')) {
        act('loadoutWarnings', () => api.run.loadoutWarnings(state), { post: (w) => (Array.isArray(w) && w.every((x) => x && typeof x.text === 'string') ? null : 'loadoutWarnings must return {id,text,severe}[]') });
      }
      for (let i = 0; i < 2 + rng.int(3); i++) { if (rng.chance(0.5)) shopping(); else selling(); }
      services();
      for (let i = 0; i < rng.int(4); i++) monkeyInventory();
      const dungeon = rng.pick(state.village.unlockedDungeons);
      const enter = act(`enterDungeon(${dungeon})`, () => api.run.enterDungeon(state, dungeon));
      if (!enter.ok) fail('stuck', [`enterDungeon(${dungeon}) failed (${enter.reason}${enter.message ? ': ' + enter.message : ''}) although it is unlocked`], dump(state));
      runFrozen = { stash: dump(state.village.stash), shops: dump(state.village.shops), gold: state.village.gold, debt: state.village.debt ?? 0 };
      stats.expeditions++;
      stats.maxDepth = Math.max(stats.maxDepth, 1);
      // ---- expedition
      while (state.run && state.run.status !== 'dead' && state.run.status !== 'extracted') {
        switch (state.run.status) {
          case 'map': mapStep(); break;
          case 'room': roomStep(); break;
          case 'aftermath': aftermath(); break;
          default: fail('invariant', [`unknown run status ${state.run.status}`], dump(state));
        }
      }
      const ended = state.run.status;
      if (ended === 'dead') stats.deaths++; else stats.extractions++;
      stats.bossesKilled = Math.max(stats.bossesKilled, state.meta.bossesKilled ?? 0);
      act('returnToVillage', () => api.run.returnToVillage(state), {
        post: () => (state.run !== null ? 'run is still set after returnToVillage' : !state.lastRun ? 'lastRun missing' : null),
      });
      runFrozen = null;
      if (!state.hero) fail('invariant', ['hero vanished'], null);
    }
    return { seed, steps: step, hashes, actions, finalHash: sha(serialize(null)), stats };
  } catch (e) {
    if (e instanceof FuzzFailure || e instanceof AreaNotImplemented) throw e;
    if (isNotImplemented(e)) throw new AreaNotImplemented(String(e.message).replace(/^not implemented:\s*/, ''));
    fail('exception', [`${e?.name ?? 'Error'}: ${e?.message ?? e}`, ...(e?.stack ? [String(e.stack).split('\n').slice(1, 6).join('\n')] : [])], null);
  }
}

/** Coins (`gold_coins`) the hero carries: pockets and everything in the equipped containers (not the stash, not the room's loot). */
function carriedCoins(state) {
  return collectItems(state).filter((x) => x.item.baseId === 'gold_coins' && (x.where.startsWith('pockets') || x.where.startsWith('equip.'))).reduce((a, x) => a + x.item.stack, 0);
}

/** RunEvents carried by a sim result: botStep / advanceCombat `.runEvents`, or a Result<RunEvent[]>'s value. */
function runEventsOf(res) {
  if (res && Array.isArray(res.runEvents)) return res.runEvents;
  if (res && res.ok === true && Array.isArray(res.value)) return res.value;
  return [];
}

/** Build the invariant `env` from loaded sim modules (missing optional helpers are simply skipped). */
export function makeEnv(api) {
  const f = (mod, name) => (typeof api[mod]?.[name] === 'function' ? api[mod][name].bind(api[mod]) : undefined);
  // stats as the game computes them in a run: light and active run buffs (boons/curses) change maxHp / scrollSlots
  const stats = (hero, state) => f('stats', 'computeStats')?.(hero, state?.run ? { light: state.run.light, buffs: state.run.buffs } : undefined);
  return {
    itemSize: f('items', 'itemSize'),
    baseOf: f('items', 'baseOf'),
    acceptsItem: f('inventory', 'acceptsItem'),
    validateBody: f('body', 'validateBody'),
    validateLevel: f('dungeon', 'validateLevel'),
    xpToNext: f('stats', 'xpToNext'),
    partMaxHp: f('body', 'partMaxHp'),
    maxHp: (hero, state) => stats(hero, state)?.stats?.maxHp,
    scrollSlots: (hero, state) => stats(hero, state)?.stats?.scrollSlots,
  };
}

export { checkCombat };
