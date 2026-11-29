/**
 * State invariants checked after every bot step (integration test, `pnpm sim:fuzz`). Empty list = consistent.
 */
import { partMaxHp, validateBody } from '../body';
import { computeStats } from '../stats';
import { itemSize, maxDurability } from '../items';
import type { GameState, Grid, ItemInstance } from '../types';
import { validateLevel } from '../dungeon/level';
import { BODY_PARTS, HIRELINGS_MAX, HIRELING_MAX_LEVEL, HIRELING_STRESS_MAX, STRESS_MAX, isHirelingClassId } from '../../data/ids';
import { hirelingPartMax, normalizedOrder } from '../party';
import { HERO_COMBATANT_ID } from '../types';
import type { Hireling } from '../types';

/** ADR 0030: a hireling as stored (in the company or on the roster) is sound. */
function hirelingProblems(h: Hireling, where: string, out: string[], inFight = false): void {
  if (!isHirelingClassId(h.classId)) {
    out.push(`${where}: unknown class ${String(h.classId)}`);
    return;
  }
  if (!Number.isInteger(h.level) || h.level < 1 || h.level > HIRELING_MAX_LEVEL) out.push(`${where}: level ${h.level}`);
  if (!Number.isInteger(h.xp) || h.xp < 0) out.push(`${where}: xp ${h.xp}`);
  if (!Number.isInteger(h.stress) || h.stress < 0 || h.stress > HIRELING_STRESS_MAX) out.push(`${where}: stress ${h.stress}`);
  const max = hirelingPartMax(h);
  for (const part of BODY_PARTS) {
    const p = h.parts[part];
    if (!p) {
      out.push(`${where}: no ${part}`);
      continue;
    }
    if (!Number.isInteger(p.hp) || p.hp < 0 || p.hp > max[part]) out.push(`${where}: ${part} hp ${p.hp} of ${max[part]}`);
    if (p.condition !== 'ok' && p.hp !== 0) out.push(`${where}: ${part} ${p.condition} with ${p.hp} HP`);
    // (during a fight the dead stay listed until it ends: a head may be off)
    if (!inFight && p.condition !== 'ok' && (part === 'torso' || part === 'head')) out.push(`${where}: ${part} ${p.condition} on the living`);
  }
}

/**
 * NaN / Infinity / undefined / non-plain objects / SHARED references (the same object reachable twice: a JSON round
 * trip would split it into two) anywhere in a JSON-bound value.
 */
export function jsonProblems(value: unknown, path = '$', out: string[] = [], seen: Map<object, string> = new Map()): string[] {
  if (out.length > 20) return out;
  if (value === null) return out;
  if (typeof value === 'object') {
    const first = seen.get(value);
    if (first !== undefined) {
      out.push(`${path}: shared reference with ${first}`);
      return out;
    }
    seen.set(value, path);
  }
  switch (typeof value) {
    case 'number':
      if (!Number.isFinite(value)) out.push(`${path}: ${value}`);
      return out;
    case 'string':
    case 'boolean':
      return out;
    case 'undefined':
      out.push(`${path}: undefined`);
      return out;
    case 'object': {
      if (Array.isArray(value)) {
        value.forEach((v, i) => jsonProblems(v, `${path}[${i}]`, out, seen));
        return out;
      }
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) {
        out.push(`${path}: non-plain object`);
        return out;
      }
      for (const [k, v] of Object.entries(value)) if (v !== undefined) jsonProblems(v, `${path}.${k}`, out, seen);
      return out;
    }
    default:
      out.push(`${path}: ${typeof value}`);
      return out;
  }
}

function gridProblems(grid: Grid, where: string, out: string[], ids: Map<string, string>): void {
  const cells = new Map<string, string>();
  for (const p of grid.items) {
    const item = p.item;
    trackId(item, `${where}`, out, ids);
    const size = grid.mode === 'slots' ? { w: 1, h: 1 } : itemSize(item);
    if (p.x < 0 || p.y < 0 || p.x + size.w > grid.w || p.y + size.h > grid.h) out.push(`${where}: ${item.id} (${item.baseId}) out of bounds at ${p.x},${p.y}`);
    for (let dx = 0; dx < size.w; dx++) {
      for (let dy = 0; dy < size.h; dy++) {
        const key = `${p.x + dx},${p.y + dy}`;
        const other = cells.get(key);
        if (other) out.push(`${where}: ${item.id} overlaps ${other} at ${key}`);
        cells.set(key, item.id);
      }
    }
    if (!(item.stack >= 1) || !Number.isInteger(item.stack)) out.push(`${where}: ${item.id} bad stack ${item.stack}`);
    if (item.contents) gridProblems(item.contents, `${where}>${item.id}`, out, ids);
  }
}

/** post-MVP item durability (ADR 0031): wear is a whole number of points within the item's maximum. */
function wearProblem(item: ItemInstance, where: string, out: string[]): void {
  if (item.wear === undefined) return;
  const max = maxDurability(item);
  if (!Number.isInteger(item.wear) || item.wear < 0 || item.wear > max) out.push(`${where}: ${item.id} (${item.baseId}) bad wear ${item.wear} of ${max}`);
}

function trackId(item: ItemInstance, where: string, out: string[], ids: Map<string, string>): void {
  wearProblem(item, where, out);
  const seen = ids.get(item.id);
  if (seen) out.push(`item id ${item.id} in two places: ${seen} and ${where}`);
  ids.set(item.id, where);
}

export function checkInvariants(state: GameState): string[] {
  const out: string[] = [];
  jsonProblems(state, '$', out);
  const json = JSON.stringify(state);
  if (JSON.stringify(JSON.parse(json)) !== json) out.push('JSON round trip changed the state');
  const ids = new Map<string, string>();
  if (!Number.isInteger(state.village.gold) || state.village.gold < 0) out.push(`gold ${state.village.gold}`);
  const debt = state.village.debt ?? 0;
  if (!Number.isInteger(debt) || debt < 0) out.push(`debt ${debt}`);
  if (!Number.isInteger(state.ids.next) || state.ids.next < 1) out.push(`ids.next ${state.ids.next}`);
  if (state.village.stash.w !== 10 || state.village.stash.h < 12 || state.village.stash.h > 40) out.push('stash size');
  gridProblems(state.village.stash, 'stash', out, ids);
  const hero = state.hero;
  if (hero) {
    for (const p of validateBody(hero.body)) out.push(`body: ${p}`);
    for (const [part, p] of Object.entries(hero.body.parts)) if (!Number.isInteger(p.hp) || p.hp < 0) out.push(`body.${part}.hp ${p.hp}`);
    if (hero.mind.stress < 0 || hero.mind.stress > STRESS_MAX || !Number.isInteger(hero.mind.stress)) out.push(`stress ${hero.mind.stress}`);
    if (hero.mind.affliction && hero.mind.virtue) out.push('both affliction and virtue');
    if (hero.essence < 0) out.push(`essence ${hero.essence}`);
    if (state.run?.room?.phase !== 'combat') {
      const stats = computeStats(hero, state.run ? { light: state.run.light, buffs: state.run.buffs } : {});
      for (const part of BODY_PARTS) {
        const max = partMaxHp(stats.stats.maxHp, part);
        if (hero.body.parts[part].hp > max) out.push(`body.${part}.hp ${hero.body.parts[part].hp} > max ${max}`);
      }
      if (hero.essence > Math.max(0, stats.stats.maxEssence)) out.push(`essence ${hero.essence} > max ${stats.stats.maxEssence}`);
      const slots = Math.max(0, stats.stats.scrollSlots);
      const scrolls = hero.inventory.scrolls;
      // outside a running fight (rulings #476/#477): exactly the stat's slots, or more only up to a sealed scroll last
      if (!(scrolls.length === slots || (scrolls.length > slots && scrolls[scrolls.length - 1] !== null))) out.push(`scroll slots ${scrolls.length} for ${slots}`);
    }
    for (const [slot, item] of Object.entries(hero.inventory.equipment)) {
      if (!item) continue;
      trackId(item, `equip.${slot}`, out, ids);
      if (item.contents) gridProblems(item.contents, `equip.${slot}`, out, ids);
    }
    hero.inventory.scrolls.forEach((s, i) => s && trackId(s, `scroll.${i}`, out, ids));
    gridProblems(hero.inventory.pockets, 'pockets', out, ids);
  }
  for (const [id, shop] of Object.entries(state.village.shops)) {
    for (const o of [...(shop?.offers ?? []), ...(shop?.buyback ?? [])]) {
      trackId(o.item, `shop.${id}`, out, ids);
      if (!(o.price >= 0)) out.push(`shop.${id}: price ${o.price}`);
    }
  }
  // ADR 0030: the company
  const party = state.party;
  if (party) {
    if (party.members.length > HIRELINGS_MAX) out.push(`company of ${party.members.length}`);
    const seen = new Set<string>();
    for (const m of party.members) {
      if (seen.has(m.id)) out.push(`hireling ${m.id} twice`);
      seen.add(m.id);
      hirelingProblems(m, `party.${m.id}`, out, state.run?.room?.phase === 'combat');
      // outside a fight nobody in the company is a corpse (the dead leave it when the fight ends)
      if (state.run?.room?.phase !== 'combat' && (m.parts.torso.hp <= 0 || m.parts.head.hp <= 0)) out.push(`party.${m.id}: dead but in the company`);
    }
    const want = normalizedOrder(party);
    if (party.order.length !== want.length || party.order.some((id, i) => id !== want[i])) out.push(`formation ${party.order.join(',')} for ${want.join(',')}`);
    if (!party.order.includes(HERO_COMBATANT_ID)) out.push('formation without the hero');
  }
  const roster = state.village.roster;
  if (roster) {
    if (!Number.isInteger(roster.rolledAt) || roster.rolledAt < 0) out.push(`roster.rolledAt ${roster.rolledAt}`);
    for (const o of roster.offers) {
      hirelingProblems(o, `roster.${o.id}`, out);
      if (party?.members.some((m) => m.id === o.id)) out.push(`roster.${o.id}: hired and still offered`);
    }
  }
  const run = state.run;
  if (run) {
    if (!hero) out.push('run without hero');
    // structure after every step; the variety rules are a generation-time property (validateLevel's default)
    for (const p of validateLevel(run.map, { variety: false })) out.push(`map: ${p}`);
    if (!Number.isInteger(run.light) || run.light < 0 || run.light > 100) out.push(`light ${run.light}`);
    if (run.position !== null && !run.map.nodes.some((n) => n.id === run.position)) out.push(`position ${run.position} not on the map`);
    for (const n of run.map.nodes) if (n.fled && !n.visited) out.push(`${n.id}: fled but not visited`);
    if (run.room && run.map.nodes.find((n) => n.id === run.room?.nodeId)?.fled) out.push(`${run.room.nodeId}: a fled room entered again`);
    if (run.status === 'room' && !run.room) out.push('status room without a room');
    if (run.status !== 'room' && run.room) out.push(`status ${run.status} with a room`);
    const room = run.room;
    if (room) {
      if ((room.phase === 'combat') !== (room.combat !== null)) out.push(`room phase ${room.phase} with combat ${room.combat ? 'set' : 'null'}`);
      if (room.loot) gridProblems(room.loot, 'loot', out, ids);
      if (room.detail.type === 'merchant') for (const o of [...room.detail.shop.offers, ...room.detail.shop.buyback]) trackId(o.item, 'peddler', out, ids);
    }
    if ((run.status === 'dead' || run.status === 'extracted') && !run.ended) out.push('finished run without `ended`');
    if (run.hunger.roomsSinceMeal < 0 || run.hunger.nextMealAt < 5 || run.hunger.nextMealAt > 7) out.push('hunger out of range');
  }
  return out;
}
