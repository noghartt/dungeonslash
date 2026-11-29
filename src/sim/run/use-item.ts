/** Consumables used outside combat: on the map, in a room, or in the village (GDD §4.2, §9.1). */
import { baseOf } from '../items';
import { canAccess, discard, findItem } from '../inventory';
import type { Effect, GameState, Hero, InstanceId, ItemInstance, Result, RunEvent, UseItemTarget } from '../types';
import { canRefundIn, refundNodeIn } from '../stats';
import { applyEffects, newEnv } from './effects';
import { heroOf } from './hero';
import { addToRoomLoot, stowOrDrop } from './loot';
import { die, extractionMethods, performExtract } from './flow';
import { fail, ok } from '../village/util';
import { roomPrompt } from '../dungeon/rooms';
import { repairTarget } from './wear';

/** A wielded weapon an oil can coat: has a damage roll and is not a shield, catalyst or lantern. */
export function canCoat(item: ItemInstance): boolean {
  const w = baseOf(item).weapon;
  return !!w && w.damage[1] > 0 && w.type !== 'shield' && w.type !== 'catalyst' && w.type !== 'lantern';
}

/** Would this effect do anything to the hero right now? (Treatments without a wound are refused.) */
function useful(hero: Hero, e: Effect, woundId?: InstanceId): boolean {
  switch (e.kind) {
    case 'treatWound':
      return hero.body.wounds.some((w) => w.type === e.wound && !w.treated && (woundId === undefined || w.id === woundId));
    case 'cleanse':
      return hero.statuses.some((s) => (e.statuses === 'negative' ? s.status === 'bleed' || s.status === 'blight' : e.statuses.includes(s.status)) && !(s.status === 'bleed' && e.maxSeverity === 'light' && s.severity === 'heavy'));
    default:
      return true;
  }
}

export function useItem(state: GameState, itemId: InstanceId, target?: UseItemTarget): Result<RunEvent[]> {
  if (!state.hero) return fail('invalid', 'no hero');
  const run = state.run;
  if (run) {
    if (run.status === 'dead' || run.status === 'extracted') return fail('not_in_run');
    if (run.room?.phase === 'combat') return fail('in_combat');
  }
  const found = findItem(state, itemId);
  if (!found) return fail('not_found');
  const access = canAccess(state, found.location);
  if (!access.ok) return access as Result<never>;
  const item = found.item;
  const base = baseOf(item);
  const cons = base.consumable;
  if (!cons) return fail('invalid', 'not usable');
  if (!cons.usableIn.includes(run ? 'dungeon' : 'village')) return fail('unavailable', run ? 'not here' : 'only in a dungeon');
  // lethe_water (contract-2 G4): refund `target.nodeId`, then spend the item
  const respec = cons.effects.some((e) => e.kind === 'respec');
  if (respec) {
    if (!target?.nodeId) return fail('invalid', 'choose a node to forget');
    const can = canRefundIn(state, target.nodeId);
    if (!can.ok) return can as Result<never>;
  }
  const extracting = cons.effects.some((e) => e.kind === 'extract');
  if (extracting && (!run || !extractionMethods(state).includes('return_bell'))) return fail('unavailable');
  const hero = heroOf(state);
  const relevant = cons.effects.filter((e) => e.kind === 'treatWound' || e.kind === 'cleanse');
  if (relevant.length > 0 && relevant.length === cons.effects.length && !relevant.some((e) => useful(hero, e, target?.woundId))) return fail('unavailable', 'nothing to treat');

  // oils need an equipped weapon that strikes (main hand by default; not a shield, catalyst or lantern)
  if (cons.effects.some((e) => e.kind === 'coatWeapon')) {
    const eq = hero.inventory.equipment;
    const weapon = target?.weaponId ? [eq.mainHand, eq.offHand].find((w) => w?.id === target.weaponId) : eq.mainHand;
    if (!weapon || !canCoat(weapon)) return fail('invalid', 'no weapon to coat');
  }
  // post-MVP durability (ADR 0031): a repair kit needs something damaged to mend
  if (cons.effects.some((e) => e.kind === 'repairGear') && !repairTarget(state, target?.gearId)) return fail('unavailable', 'nothing to mend');
  const env = newEnv('event');
  env.itemBase = item.baseId;
  if (target) env.target = target;
  // spend one unit first (the item may be the last bandage in a slot the effect does not care about)
  if (item.stack > 1) item.stack -= 1;
  else {
    const r = discard(state, itemId);
    if (!r.ok) return r as Result<never>;
  }
  env.events.push({ type: 'itemLost', baseId: item.baseId, count: 1, reason: 'used' });
  if (respec && target?.nodeId) {
    refundNodeIn(state, target.nodeId);
    env.events.push({ type: 'log', text: 'The water tastes of nothing. A road you walked is gone from you.', tone: 'info' });
  }
  applyEffects(state, cons.effects.filter((e) => e.kind !== 'extract'), env);
  if (env.dead) {
    env.events.push(...die(state, env.dead));
    return ok(env.events);
  }
  if (env.pending.length > 0) {
    if (run?.room) addToRoomLoot(state, env.pending, env.events);
    else stowOrDrop(state, env.pending, env.events);
  }
  if (extracting && state.run) performExtract(state, 'return_bell', env.events, false);
  // choices may have changed (a ration eaten, HP healed): keep the stored prompt current
  const room = state.run?.room;
  if (room && room.phase === 'prompt') room.prompt = roomPrompt(state, room);
  return ok(env.events);
}
