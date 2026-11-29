// Invariant checkers for the simulation, used by sim:fuzz (every step) and sim:balance (every fight).
// Pure functions over plain JSON state; the few sim helpers they need are injected through `env` so the same code
// can be unit-tested on hand-made states (selftest) and run on the real sim (src/sim via sim-loader).
//
// env = {
//   itemSize(item): {w,h}      footprint incl. rotation (sim/items.itemSize)
//   baseOf(item): ItemBaseDef  (sim/items.baseOf)
//   acceptsItem?(filter, item) (sim/inventory.acceptsItem)
//   validateBody?(body): string[]       validateLevel?(map): string[]
//   xpToNext?(level): number            maxHp?(hero, state): number   (sim/stats.computeStats(hero, {light, buffs}).stats.maxHp)
//   partMaxHp?(maxHp, part): number     scrollSlots?(hero, state): number
// }
const LIMITS = { maxLevel: 60, stressMax: 200, lightMax: 100, stashWidth: 10, stashBaseRows: 12, stashRowsPerUpgrade: 4, stashMaxRows: 40, gaugeMax: 1000 };

const isInt = (n) => Number.isInteger(n);
const isObj = (v) => v !== null && typeof v === 'object';

// ---- generic JSON / aliasing walk ---------------------------------------------------------------------------------
/** Problems that break the JSON round trip or share objects between two places of the state. */
export function checkJson(state, { limit = 12, allowShared = false } = {}) {
  const out = [];
  const seen = new Map();
  const ancestors = new Set(); // objects on the current path: meeting one again is a cycle (never allowed), not mere sharing
  const add = (m) => { if (out.length < limit) out.push(m); };
  const walk = (v, path) => {
    if (out.length >= limit) return;
    const t = typeof v;
    if (v === null || t === 'string' || t === 'boolean') return;
    if (t === 'undefined') { add(`json: ${path} is undefined (a save drops it: the property vanishes on load)`); return; }
    if (t === 'number') { if (!Number.isFinite(v)) add(`json: ${path} is ${v} (becomes null in a save)`); return; }
    if (t === 'function' || t === 'symbol' || t === 'bigint') { add(`json: ${path} is a ${t}`); return; }
    if (ancestors.has(v)) { add(`json: ${path} is a cycle back to ${seen.get(v)} (a save cannot write it)`); return; }
    if (seen.has(v)) {
      if (!allowShared) add(`json: ${path} is the same object as ${seen.get(v)} (shared reference or cycle; a save splits or cannot write it)`);
      return;
    }
    seen.set(v, path);
    ancestors.add(v);
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) {
        if (v[i] === undefined) add(`json: ${path}[${i}] is undefined (becomes null)`);
        else walk(v[i], `${path}[${i}]`);
      }
      ancestors.delete(v);
      return;
    }
    const proto = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) { add(`json: ${path} is a ${v.constructor?.name ?? 'class instance'} (not plain data)`); return; }
    for (const k of Reflect.ownKeys(v)) {
      const d = Object.getOwnPropertyDescriptor(v, k);
      if (typeof k === 'symbol') { add(`json: ${path} has a symbol key (not saved)`); continue; }
      if (!d.enumerable) { add(`json: ${path}.${k} is a non-enumerable property (not saved: the game cannot resume from a save)`); continue; }
      if (d.get || d.set) { add(`json: ${path}.${k} is an accessor (not plain data)`); continue; }
      walk(d.value, `${path}.${k}`);
    }
    ancestors.delete(v);
  };
  walk(state, 'state');
  return out;
}

// ---- inventory ------------------------------------------------------------------------------------------------------
/** Every grid in the state with a label: hero pockets / equipped containers, stash, room loot, nested containers. Items: {item, where}. */
export function collectGrids(state) {
  const grids = [];
  const addGrid = (grid, label, parentItem) => {
    if (!grid) return;
    grids.push({ grid, label, parentItem });
    for (const p of grid.items ?? []) if (p?.item?.contents) addGrid(p.item.contents, `${label}>${p.item.baseId}#${p.item.id}`, p.item);
  };
  const hero = state.hero;
  if (hero) {
    addGrid(hero.inventory?.pockets, 'pockets', null);
    for (const [slot, item] of Object.entries(hero.inventory?.equipment ?? {})) if (item?.contents) addGrid(item.contents, `equip.${slot}`, item);
  }
  addGrid(state.village?.stash, 'stash', null);
  addGrid(state.run?.room?.loot, 'loot', null);
  return grids;
}

/** Every item instance in player-owned places (grids, equipment, prepared scrolls), with where it is. */
export function collectItems(state) {
  const items = [];
  for (const { grid, label } of collectGrids(state)) for (const p of grid.items ?? []) if (p?.item) items.push({ item: p.item, where: label });
  const hero = state.hero;
  if (hero) {
    for (const [slot, item] of Object.entries(hero.inventory?.equipment ?? {})) if (item) items.push({ item, where: `equip.${slot}` });
    (hero.inventory?.scrolls ?? []).forEach((item, i) => { if (item) items.push({ item, where: `scroll.${i}` }); });
  }
  return items;
}

/** Items per base id, counting stacks and everything nested inside containers: the conservation ledger. */
export function ledger(state, filter = () => true) {
  const out = {};
  const visit = (item) => {
    if (filter(item)) out[item.baseId] = (out[item.baseId] ?? 0) + (item.stack ?? 1);
    if (item.contents) for (const p of item.contents.items ?? []) visit(p.item);
  };
  const hero = state.hero;
  if (hero) {
    for (const p of hero.inventory?.pockets?.items ?? []) visit(p.item);
    for (const item of Object.values(hero.inventory?.equipment ?? {})) if (item) visit(item);
    for (const item of hero.inventory?.scrolls ?? []) if (item) visit(item);
  }
  for (const p of state.village?.stash?.items ?? []) visit(p.item);
  for (const p of state.run?.room?.loot?.items ?? []) visit(p.item);
  return out;
}

export function diffLedger(a, b) {
  const d = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if ((a[k] ?? 0) !== (b[k] ?? 0)) d[k] = (b[k] ?? 0) - (a[k] ?? 0);
  return d;
}

export function checkGrids(state, env) {
  const out = [];
  const ids = new Map();
  const noteId = (id, where) => {
    if (typeof id !== 'string' || !id) { out.push(`inventory: item at ${where} has no id`); return; }
    if (ids.has(id)) out.push(`inventory: item id ${id} appears twice (${ids.get(id)} and ${where}): duplicated item`);
    else ids.set(id, where);
  };
  for (const { grid, label, parentItem } of collectGrids(state)) {
    const at = `grid ${label}`;
    if (!isInt(grid.w) || !isInt(grid.h) || grid.w < 1 || grid.h < 1) { out.push(`inventory: ${at} has bad size ${grid.w}x${grid.h}`); continue; }
    if (grid.mode !== 'cells' && grid.mode !== 'slots') out.push(`inventory: ${at} has mode ${grid.mode}`);
    const expectId = parentItem ? `item:${parentItem.id}` : label === 'pockets' ? 'pockets' : label;
    if (grid.id !== expectId) out.push(`inventory: ${at} has id "${grid.id}", expected "${expectId}"`);
    if (parentItem) {
      if (!grid.owner || grid.owner.itemId !== parentItem.id || grid.owner.baseId !== parentItem.baseId) out.push(`inventory: ${at} owner ${JSON.stringify(grid.owner)} does not match its container ${parentItem.baseId}#${parentItem.id}`);
    } else if (grid.owner) out.push(`inventory: ${at} has an owner but is not a container's inner grid`);
    const occ = new Map();
    for (const p of grid.items ?? []) {
      const it = p?.item;
      const where = `${label}@(${p?.x},${p?.y})`;
      if (!it) { out.push(`inventory: ${at} has an empty placement`); continue; }
      noteId(it.id, where);
      if (!isInt(p.x) || !isInt(p.y) || p.x < 0 || p.y < 0) { out.push(`inventory: ${it.baseId}#${it.id} at non-integer/negative cell ${p.x},${p.y} in ${at}`); continue; }
      let base;
      try { base = env.baseOf(it); } catch (e) { out.push(`inventory: ${it.baseId}#${it.id} has no base def (${e.message})`); continue; }
      // contract-2 G3: a container's `stackLimit` (coin_purse) replaces the base `maxStack` for stacks inside it
      let maxStack = base.maxStack ?? 1;
      if (parentItem) { try { const lim = env.baseOf(parentItem).container?.stackLimit; if (lim && maxStack > 1) maxStack = Math.max(maxStack, lim); } catch { /* reported elsewhere */ } }
      if (!isInt(it.stack) || it.stack < 1 || it.stack > maxStack) out.push(`inventory: ${it.baseId}#${it.id} stack ${it.stack} outside 1..${maxStack} in ${at}`);
      if (grid.mode === 'slots') {
        if (it.rotated) out.push(`inventory: ${it.baseId}#${it.id} is rotated in slot grid ${at}`);
        if (p.x >= grid.w || p.y >= grid.h) out.push(`inventory: ${it.baseId}#${it.id} outside slot grid ${at} (${p.x},${p.y})`);
        const key = `${p.x},${p.y}`;
        if (occ.has(key)) out.push(`inventory: slot ${key} of ${at} holds both ${occ.get(key)} and ${it.baseId}#${it.id}`);
        occ.set(key, `${it.baseId}#${it.id}`);
      } else {
        const sz = env.itemSize(it);
        if (p.x + sz.w > grid.w || p.y + sz.h > grid.h) out.push(`inventory: ${it.baseId}#${it.id} (${sz.w}x${sz.h}${it.rotated ? ' rotated' : ''}) at ${p.x},${p.y} sticks out of ${at} (${grid.w}x${grid.h})`);
        for (let y = p.y; y < Math.min(grid.h, p.y + sz.h); y++) for (let x = p.x; x < Math.min(grid.w, p.x + sz.w); x++) {
          const key = `${x},${y}`;
          if (occ.has(key)) out.push(`inventory: ${it.baseId}#${it.id} overlaps ${occ.get(key)} at cell ${key} in ${at}`);
          else occ.set(key, `${it.baseId}#${it.id}`);
        }
      }
      if (env.acceptsItem && grid.filter && !env.acceptsItem(grid.filter, it)) out.push(`inventory: ${it.baseId}#${it.id} violates the filter of ${at}`);
      if (base.container) {
        if (!it.contents) out.push(`inventory: container ${it.baseId}#${it.id} has no inner grid`);
        if (base.container.stashOnly && label !== 'stash') out.push(`inventory: stash-only ${it.baseId}#${it.id} is in ${at}`);
        if (parentItem) {
          const area = (b) => b.size.w * b.size.h;
          if (area(base) >= area(env.baseOf(parentItem))) out.push(`inventory: container ${it.baseId} (area ${area(base)}) sits in ${parentItem.baseId} (area ${area(env.baseOf(parentItem))}): nesting rule`);
        }
      }
    }
  }
  // equipment & scroll slots
  const hero = state.hero;
  if (hero) {
    const eq = hero.inventory?.equipment ?? {};
    for (const [slot, item] of Object.entries(eq)) {
      if (!item) continue;
      noteId(item.id, `equip.${slot}`);
      let base;
      try { base = env.baseOf(item); } catch { out.push(`inventory: equipped ${item.baseId} has no base def`); continue; }
      if (!base.slots?.includes(slot)) out.push(`inventory: ${item.baseId}#${item.id} equipped in ${slot} but fits ${JSON.stringify(base.slots)}`);
      if (item.rotated) out.push(`inventory: equipped ${item.baseId}#${item.id} is rotated`);
    }
    const main = eq.mainHand;
    if (main && eq.offHand) { try { if (env.baseOf(main).weapon?.hands === 2) out.push(`inventory: two-handed ${main.baseId} equipped with ${eq.offHand.baseId} in the off hand`); } catch { /* reported above */ } }
    (hero.inventory?.scrolls ?? []).forEach((item, i) => {
      if (!item) return;
      noteId(item.id, `scroll.${i}`);
      try { if (!env.baseOf(item).spell) out.push(`inventory: ${item.baseId}#${item.id} in scroll slot ${i} is not a spell item`); } catch { /* reported elsewhere */ }
    });
    if (env.scrollSlots) {
      const want = env.scrollSlots(hero, state);
      // contract-5 / ruling #476 + #477 (sealed slots): nothing is ever forced out of a slot, so `scrolls.length` may EXCEED the stat
      // (the scrolls past it are sealed) but never fall short; outside a fight only TRAILING empty slots beyond the stat are trimmed:
      // length === stat, or length > stat with an occupied last slot (empty holes before a sealed scroll are fine)
      const len = hero.inventory.scrolls?.length ?? 0;
      const room = state.run?.room;
      const inFight = room?.phase === 'combat' || Boolean(room?.combat && !room.combat.outcome); // a LIVE fight: the prepared list is frozen
      if (isInt(want)) {
        if (len < want) out.push(`inventory: ${len} scroll slots but the scrollSlots stat is ${want} (the array must grow to the stat)`);
        else if (!inFight && len > want && hero.inventory.scrolls[len - 1] == null) out.push(`inventory: ${len} scroll slots for a scrollSlots stat of ${want} and the last one is empty (only trailing empty slots beyond the stat are trimmed; sealed slots hold a scroll)`);
      }
    }
  }
  // shop stock items: unique ids too (a bought item must leave the stock)
  for (const [shopId, shop] of Object.entries(state.village?.shops ?? {})) {
    for (const o of [...(shop?.offers ?? []), ...(shop?.buyback ?? [])]) {
      if (!o?.item) { out.push(`shop ${shopId}: offer without item`); continue; }
      if (o.stock !== -1 && (!isInt(o.stock) || o.stock < 0)) out.push(`shop ${shopId}: ${o.item.baseId} stock ${o.stock}`);
      if (!Number.isFinite(o.price) || o.price < 0) out.push(`shop ${shopId}: ${o.item.baseId} price ${o.price}`);
      if (o.stock !== -1) noteId(o.item.id, `shop.${shopId}`);
    }
  }
  return out;
}

// ---- hero, village, run -----------------------------------------------------------------------------------------------
export function checkHero(state, env) {
  const out = [];
  const hero = state.hero;
  if (!hero) return out;
  const num = (v, name, min, max, int = false) => {
    if (!Number.isFinite(v) || (int && !isInt(v)) || (min !== undefined && v < min) || (max !== undefined && v > max)) out.push(`hero: ${name} = ${v} (expected ${int ? 'integer ' : ''}${min ?? '-∞'}..${max ?? '∞'})`);
  };
  num(hero.level, 'level', 1, LIMITS.maxLevel, true);
  num(hero.skillPoints, 'skillPoints', 0, undefined, true);
  num(hero.essence, 'essence', 0);
  if (isInt(hero.level) && Number.isFinite(hero.xp)) {
    num(hero.xp, 'xp', 0);
    if (env.xpToNext && hero.level < LIMITS.maxLevel && hero.xp >= env.xpToNext(hero.level)) out.push(`hero: xp ${hero.xp} ≥ xpToNext(${hero.level}) = ${env.xpToNext(hero.level)} (level-up lost)`);
  }
  for (const [a, v] of Object.entries(hero.baseAttributes ?? {})) num(v, `baseAttributes.${a}`, 1);
  const mind = hero.mind ?? {};
  num(mind.stress, 'mind.stress', 0, LIMITS.stressMax);
  if (mind.affliction && mind.virtue) out.push(`hero: both affliction ${mind.affliction} and virtue ${mind.virtue}`);
  if (new Set(mind.traumas ?? []).size !== (mind.traumas ?? []).length) out.push(`hero: duplicate traumas ${JSON.stringify(mind.traumas)}`);
  if (env.validateBody) for (const m of env.validateBody(hero.body)) out.push(`body: ${m}`);
  const maxHp = env.maxHp?.(hero, state);
  for (const [part, bp] of Object.entries(hero.body?.parts ?? {})) {
    if (!Number.isFinite(bp.hp) || bp.hp < 0) out.push(`body: ${part} hp ${bp.hp}`);
    if (maxHp !== undefined && env.partMaxHp && bp.hp > env.partMaxHp(maxHp, part)) out.push(`body: ${part} hp ${bp.hp} > max ${env.partMaxHp(maxHp, part)}`);
    if (bp.condition === 'severed' && bp.hp !== 0) out.push(`body: severed ${part} has ${bp.hp} hp`);
  }
  return out;
}

export function checkVillage(state) {
  const out = [];
  const v = state.village;
  if (!v) return ['village: missing'];
  if (!isInt(v.gold) || v.gold < 0) out.push(`village: gold = ${v.gold}`);
  if (!isInt(v.vaultLevel) || v.vaultLevel < 0 || v.vaultLevel > 7) out.push(`village: vaultLevel = ${v.vaultLevel}`);
  if (v.debt !== undefined && (!isInt(v.debt) || v.debt < 0)) out.push(`village: debt = ${v.debt} (must be a non-negative integer or missing)`);
  if (!isInt(v.pouchLevel) || v.pouchLevel < 0 || v.pouchLevel > 1) out.push(`village: pouchLevel = ${v.pouchLevel}`);
  if (v.stash) {
    const rows = Math.min(LIMITS.stashMaxRows, LIMITS.stashBaseRows + LIMITS.stashRowsPerUpgrade * (v.vaultLevel ?? 0));
    if (v.stash.w !== LIMITS.stashWidth || v.stash.h !== rows) out.push(`village: stash is ${v.stash.w}x${v.stash.h}, vault level ${v.vaultLevel} needs ${LIMITS.stashWidth}x${rows}`);
  }
  for (const [k, n] of Object.entries(state.meta ?? {})) if (!isInt(n) || n < 0) out.push(`meta: ${k} = ${n}`);
  if (!isInt(state.ids?.next) || state.ids.next < 1) out.push(`ids: next = ${state.ids?.next}`);
  return out;
}

const levelCache = new Map(); // validateLevel results keyed by the map's full content (a map mutated after generation is re-validated)
export function checkRun(state, env) {
  const out = [];
  const run = state.run;
  if (!run) { if (state.lastRun === undefined) out.push('state: lastRun missing'); return out; }
  const num = (v, name, min, max, int = false) => {
    if (!Number.isFinite(v) || (int && !isInt(v)) || (min !== undefined && v < min) || (max !== undefined && v > max)) out.push(`run: ${name} = ${v}`);
  };
  num(run.light, 'light', 0, LIMITS.lightMax);
  num(run.depth, 'depth', 1, undefined, true);
  num(run.hunger?.roomsSinceMeal, 'hunger.roomsSinceMeal', 0, undefined, true);
  num(run.hunger?.nextMealAt, 'hunger.nextMealAt', 1, undefined, true);
  for (const [k, n] of Object.entries(run.counters ?? {})) num(n, `counters.${k}`, 0, undefined, true);
  const map = run.map;
  const nodes = map?.nodes ?? [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  if (env.validateLevel && map) {
    const key = JSON.stringify(map);
    let errs = levelCache.get(key);
    if (!errs) { errs = env.validateLevel(map); levelCache.set(key, errs); if (levelCache.size > 50) levelCache.clear(); }
    for (const m of errs) out.push(`map: ${m}`);
  }
  for (const n of nodes) {
    // contract-6 (R1 of #661): a fled node was passed — always visited, its room is gone for good; contract-9: trap knowledge lives on trap nodes
    if (n.fled && !n.visited) out.push(`map: node ${n.id} is fled but not visited`);
    if (n.fled && run.room?.nodeId === n.id) out.push(`run: the hero is inside the fled room ${n.id} (a fled fight is never fought again)`);
    if (n.trapDetected && n.type !== 'trap') out.push(`map: node ${n.id} (${n.type}) has trapDetected but is not a trap room`);
  }
  if (run.previous != null && !byId.has(run.previous)) out.push(`run: previous ${run.previous} is not a node of the map`);
  for (const [node, n] of Object.entries(run.attempts ?? {})) { if (!byId.has(node)) out.push(`run: attempts for unknown node ${node}`); num(n, `attempts.${node}`, 0, undefined, true); }
  if (run.position !== null && !byId.has(run.position)) out.push(`run: position ${run.position} is not a node of the map`);
  const room = run.room;
  const status = run.status;
  if (!['map', 'room', 'aftermath', 'dead', 'extracted'].includes(status)) out.push(`run: status ${status}`);
  if (status === 'room' && !room) out.push('run: status room without a room');
  if (status === 'map' && room) out.push('run: status map but a room is set');
  if (room) {
    if (room.nodeId !== run.position) out.push(`run: room ${room.nodeId} but position ${run.position}`);
    const node = byId.get(room.nodeId);
    if (node && node.type !== room.type) out.push(`run: room type ${room.type} differs from its node type ${node.type}`);
    if (!['prompt', 'combat', 'loot', 'done'].includes(room.phase)) out.push(`run: room.phase ${room.phase}`);
    if (room.phase === 'combat' && !room.combat) out.push('run: phase combat without a combat state');
    if (room.phase === 'loot' && !room.loot) out.push('run: phase loot without a loot grid');
    if (room.loot && room.loot.id !== 'loot') out.push(`run: loot grid id "${room.loot.id}"`);
    if (room.combat) out.push(...checkCombat(room.combat, state.hero));
  }
  if (status === 'dead' && run.ended?.outcome !== 'dead') out.push('run: status dead but ended says otherwise');
  if (status === 'extracted' && run.ended?.outcome !== 'extracted') out.push('run: status extracted but ended says otherwise');
  if ((status === 'dead' || status === 'extracted') && !state.lastRun) out.push(`run: ${status} without lastRun summary`);
  return out;
}

export function checkCombat(cs, hero) {
  const out = [];
  if (!Array.isArray(cs.combatants) || cs.combatants.length < 2) { out.push('combat: needs the hero and at least one enemy'); return out; }
  const names = new Set();
  for (const c of cs.combatants) {
    const w = `combat: ${c.name ?? c.id}`;
    if (names.has(c.id)) out.push(`${w}: duplicate combatant id ${c.id}`);
    names.add(c.id);
    let sum = 0;
    for (const p of c.parts ?? []) {
      if (!Number.isFinite(p.hp) || p.hp < 0 || p.hp > p.maxHp) out.push(`${w}.${p.id}: hp ${p.hp} outside 0..${p.maxHp}`);
      sum += p.hp;
    }
    // a creature that died of a vital-part hit keeps HP on its other parts but its bar (hp) reads 0: only living ones must add up
    if (c.alive !== false && c.parts?.length && Math.abs(sum - c.hp) > 0.5 && c.hp !== undefined) out.push(`${w}: hp ${c.hp} ≠ Σ parts ${sum}`);
    if (!Number.isFinite(c.gauge) || c.gauge < 0 || c.gauge > LIMITS.gaugeMax) out.push(`${w}: gauge ${c.gauge}`);
    if (!Number.isFinite(c.essence) || c.essence < 0 || c.essence > c.maxEssence + 1e-9) out.push(`${w}: essence ${c.essence}/${c.maxEssence}`);
    if (c.kind === 'hero' && (c.stress < 0 || c.stress > LIMITS.stressMax)) out.push(`${w}: stress ${c.stress}`);
    for (const [k, v] of Object.entries(c.cooldowns ?? {})) if (!Number.isFinite(v) || v < 0) out.push(`${w}: cooldown ${k} = ${v}`);
    for (const s of c.statuses ?? []) if (!Number.isFinite(s.stacks) || s.stacks < 0 || !Number.isFinite(s.potency)) out.push(`${w}: status ${s.status} stacks ${s.stacks} potency ${s.potency}`);
  }
  if (hero) {
    const hc = cs.combatants.find((c) => c.kind === 'hero' || c.id === 'hero');
    if (!hc) out.push('combat: no hero combatant');
    else if (hero.body) {
      for (const p of hc.parts ?? []) {
        const bp = hero.body.parts?.[p.id];
        if (bp && bp.hp !== p.hp) out.push(`combat: hero part ${p.id} hp ${p.hp} not mirrored into hero.body (${bp.hp})`);
      }
      if (Math.abs((hc.stress ?? 0) - hero.mind.stress) > 1e-9) out.push(`combat: hero stress ${hc.stress} not mirrored into hero.mind (${hero.mind.stress})`);
    }
  }
  if (cs.outcome && !cs.result) out.push(`combat: outcome ${cs.outcome} without a result`);
  return out;
}

/** Event-stream rules for one fight (all events from combatStart to combatEnd). */
export function checkEvents(events) {
  const out = [];
  const dead = new Set();
  let started = false, ended = false;
  events.forEach((e, i) => {
    const at = `event #${i} ${e.type}`;
    if (ended) { out.push(`${at}: after combatEnd`); return; }
    if (e.type === 'combatStart') { if (started) out.push(`${at}: second combatStart`); started = true; return; }
    if (!started) { out.push(`${at}: before combatStart`); return; }
    if (e.type === 'turnStart' || e.type === 'skillUsed' || e.type === 'spellCast' || e.type === 'itemUsed') {
      if (dead.has(e.actor)) out.push(`${at}: dead combatant ${e.actor} acts`);
    }
    if (e.type === 'damage') {
      if (!Number.isFinite(e.amount) || e.amount < 0) out.push(`${at}: amount ${e.amount}`);
      if (!Number.isFinite(e.hp) || e.hp < 0) out.push(`${at}: hp after ${e.hp}`);
    }
    if (e.type === 'death') { if (dead.has(e.target)) out.push(`${at}: ${e.target} dies twice`); dead.add(e.target); }
    if (e.type === 'combatEnd') ended = true;
    for (const [k, v] of Object.entries(e)) if (typeof v === 'number' && !Number.isFinite(v)) out.push(`${at}: ${k} is ${v}`);
  });
  if (started && !ended) out.push('events: combatStart without combatEnd');
  return out;
}

/** All state invariants in one call. */
export function checkState(state, env) {
  // a non-serializable state (cycles, shared objects, non-data) can make the structural walks below loop or lie: report it alone
  const json = checkJson(state, { allowShared: env.allowSharedRefs });
  if (json.length) return json;
  return [...checkGrids(state, env), ...checkHero(state, env), ...checkVillage(state), ...checkRun(state, env)];
}

/** After `die`: only the secure pouch (and its contents) may remain of the carried and equipped items. */
export function checkDeath(before, after) {
  const out = [];
  const pouchBefore = before.hero?.inventory?.equipment?.pouch;
  const keep = new Set();
  const collect = (item) => { keep.add(item.id); for (const p of item.contents?.items ?? []) collect(p.item); };
  if (pouchBefore) collect(pouchBefore);
  const survivors = collectItems({ hero: after.hero, village: { stash: null }, run: null });
  // R4b (#709): the Gravedigger's burial kit — `charity` units that were NOT there before — may be put on the naked hero when the stash is full
  const hadBefore = new Set(collectItems({ hero: before.hero, village: { stash: null }, run: null }).map((s) => s.item.id));
  let charityUnits = 0;
  for (const { item, where } of survivors) {
    if (keep.has(item.id)) continue;
    if (item.charity && !hadBefore.has(item.id)) { charityUnits += item.stack ?? 1; continue; }
    out.push(`death: ${item.baseId}#${item.id} survived in ${where} but is not in the secure pouch${item.charity ? ' (a charity unit that was already carried before the death)' : ' and is not burial-kit charity'}`);
  }
  if (charityUnits > 12) out.push(`death: ${charityUnits} charity units on the hero (a small burial kit is expected)`);
  const have = new Set(survivors.map((s) => s.item.id));
  for (const id of keep) if (!have.has(id)) out.push(`death: pouch item ${id} was lost (the secure pouch is kept)`);
  return out;
}

/**
 * The Gravedigger's burial kit (R4b), checked EXACTLY on the dying step across the stash and the naked hero.
 * `kit` = Map base → units the sim may leave (the real `BURIAL_KIT` of src/sim/run/flow.ts); null = unknown (fixtures): then at most
 * `fallbackMax` charity units in total. Rules: the stash grid keeps its shape; every item that was in the stash is still there, in the same
 * cell and rotation, same charity flag, stack never smaller; a stack may GROW only if it is charity (charity never merges with ordinary
 * goods); every new item is charity; per base, charity units after (stash + hero) minus charity units before (stash + the pouch the hero
 * keeps) never exceed the kit count of that base; what the hero carries beyond the pouch must be new charity (see `checkDeath`).
 */
export function checkBurial(before, after, kit = null, fallbackMax = 12) {
  const out = [];
  const sb = before.village?.stash, sa = after.village?.stash;
  if (!sb || !sa) return out;
  const shape = (g) => JSON.stringify({ ...g, items: undefined });
  if (shape(sb) !== shape(sa)) out.push('burial: the stash grid itself changed (size, id, mode, filter, owner)');
  const nowById = new Map(sa.items.map((p) => [p.item.id, p]));
  for (const p of sb.items) {
    const q = nowById.get(p.item.id);
    if (!q) { out.push(`burial: ${p.item.baseId}#${p.item.id} left the stash`); continue; }
    const rest = (x) => JSON.stringify({ x: x.x, y: x.y, item: { ...x.item, stack: 0, contents: undefined } });
    if (rest(q) !== rest(p) || JSON.stringify(q.item.contents) !== JSON.stringify(p.item.contents)) out.push(`burial: ${p.item.baseId}#${p.item.id} in the stash was changed (moved, rotated, re-flagged or edited)`);
    if (q.item.stack < p.item.stack) out.push(`burial: the stack of ${p.item.baseId}#${p.item.id} shrank (${p.item.stack} → ${q.item.stack})`);
    else if (q.item.stack > p.item.stack && !q.item.charity) out.push(`burial: the ordinary stack of ${p.item.baseId}#${p.item.id} grew ${p.item.stack} → ${q.item.stack} (only charity stacks may grow: charity never merges with ordinary goods)`);
  }
  const wasIds = new Set(sb.items.map((p) => p.item.id));
  for (const p of sa.items) if (!wasIds.has(p.item.id) && !p.item.charity) out.push(`burial: new ${p.item.baseId}#${p.item.id} (×${p.item.stack}) appeared in the stash and is not charity`);
  // per-base charity accounting over stash + hero
  const units = (items, into) => { for (const { item } of items) if (item.charity) into[item.baseId] = (into[item.baseId] ?? 0) + (item.stack ?? 1); return into; };
  const pouchOf = (st) => { const pouch = st.hero?.inventory?.equipment?.pouch; const list = []; const visit = (it) => { list.push({ item: it }); for (const p of it.contents?.items ?? []) visit(p.item); }; if (pouch) visit(pouch); return list; };
  const stashItems = (st) => collectItems({ hero: null, village: { stash: st.village.stash }, run: null }).map((x) => ({ item: x.item }));
  const heroItems = (st) => collectItems({ hero: st.hero, village: { stash: null }, run: null }).map((x) => ({ item: x.item }));
  const b = units([...stashItems(before), ...pouchOf(before)], {});
  const a = units([...stashItems(after), ...heroItems(after)], {});
  let total = 0;
  for (const base of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const d = (a[base] ?? 0) - (b[base] ?? 0);
    if (d > 0) total += d;
    if (kit && d > (kit.get(base) ?? 0)) out.push(`burial: ${d} charity unit(s) of ${base} added, the burial kit has ${kit.get(base) ?? 0}`);
  }
  if (!kit && total > fallbackMax) out.push(`burial: ${total} charity units added (a small kit is expected)`);
  return out;
}
