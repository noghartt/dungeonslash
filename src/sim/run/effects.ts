/**
 * Effects outside combat: room events, traps, shrines, rest sites and consumables used on the map
 * (docs/systems/world.md "Effects outside combat"). Combat-only verbs (move, summon, consumeCorpse) are ignored;
 * statuses other than the persistent `bleed` / `blight` do nothing outside a fight.
 */
import { rngFrom } from '../../core/rng';
import { nextId } from '../../core/ids';
import { clamp } from '../../core/math';
import { RESIST_STAT, TREATMENT_ITEMS, isCreatureId, type ItemBaseId, type StatusId, type WoundId } from '../../data/ids';
import { BLEED_POTENCY, STATUS_DEFAULT_POTENCY, getStatusDef } from '../../data/skills';
import { injuryChance } from '../body';
import { baseOf, createItem, generateItem } from '../items';
import { consumeItems, countItems } from '../inventory';
import { treatWoundWithItem } from '../body';
import type { DeathCause, Effect, EncounterInstance, GameState, ItemInstance, RunEvent, StatusInstance, TimedBonus } from '../types';
import { damageHero, genCtx, healHero, heroOf, heroStress, lightRun, statsOf, traumaHero, woundHero, xpHero } from './hero';
import { feedCompany } from '../party';
import { effectiveLight } from '../dungeon/checks';
import { findEncounterDef } from '../dungeon/enemy-data';
import { rollEncounter } from '../dungeon/encounter';
import { safeRollLoot } from './loot';
import { repairWithKit, wearHeroGear } from './wear';

export interface EffectEnv {
  events: RunEvent[];
  /** Items produced (loot, gold, items): they go to the room's loot pile (or are stowed outside rooms). */
  pending: ItemInstance[];
  /** Multiplier for flat damage (room events scale with depth). */
  damageScale: number;
  /** Death cause if an effect kills the hero. */
  cause: DeathCause;
  /** Target chosen by the player for item use. */
  target?: { woundId?: string; weaponId?: string; gearId?: string };
  /** The item being used (field treatment goes through its base). */
  itemBase?: ItemBaseId;
  /** Set by a `combat` effect. */
  combat?: EncounterInstance;
  /** Set by an `extract` effect. */
  extract?: boolean;
  /** Set when the hero died. */
  dead?: DeathCause;
  /** post-MVP hirelings (ADR 0030): ids of the hirelings who ate with the hero in a `feed` effect of this env. */
  companyFed?: string[];
}

export function newEnv(cause: DeathCause, damageScale = 1): EffectEnv {
  return { events: [], pending: [], damageScale, cause };
}

/** Depth scaling of flat damage in room events: +25% per level below the first. */
export const depthDamageScale = (depth: number): number => 1 + 0.25 * Math.max(0, depth - 1);

const PERSISTENT: readonly StatusId[] = ['bleed', 'blight'];
/** Wounds whose chance `injuryResist` reduces. */
const INJURIES: readonly WoundId[] = ['fracture', 'mangled', 'severed', 'concussion', 'eyeInjured', 'eyeLost'];

export function applyEffects(state: GameState, effects: readonly Effect[], env: EffectEnv): void {
  for (const effect of effects) {
    if (env.dead) return;
    applyEffect(state, effect, env);
  }
}

export function applyEffect(state: GameState, effect: Effect, env: EffectEnv): void {
  const hero = heroOf(state);
  const run = state.run;
  const ctx = genCtx(state);
  const rng = rngFrom(ctx.rng);
  // injuries: the chance is reduced by injuryResist in percent points (sim/body injuryChance), like in a fight
  if (effect.kind === 'wound' && INJURIES.includes(effect.wound)) {
    if (!rng.chance(injuryChance(effect.chance ?? 1, statsOf(state).stats.injuryResist ?? 0))) return;
  } else if (effect.chance !== undefined && !rng.chance(effect.chance)) return;
  const ev = env.events;
  switch (effect.kind) {
    case 'damage': {
      const a = effect.amount;
      const stats = statsOf(state);
      let amount = rng.int(a.min, a.max) + ((a.pctMaxHp ?? 0) * stats.stats.maxHp) / 100;
      for (const [attr, per] of Object.entries(a.attr ?? {})) amount += (stats.attributes[attr as 'STR'] ?? 0) * (per ?? 0);
      amount = Math.round(amount * env.damageScale);
      if (amount <= 0) return;
      const type = effect.damageType === 'weapon' ? 'blunt' : effect.damageType;
      if (type === 'stress') {
        if (heroStress(state, amount, 'event', ev)) env.dead = 'heartAttack';
        return;
      }
      if (damageHero(state, amount, type, ev)) env.dead = env.cause;
      return;
    }
    case 'heal': {
      const a = effect.amount;
      const stats = statsOf(state);
      const amount = rng.int(a.min, a.max) + ((a.pctMaxHp ?? 0) * stats.stats.maxHp) / 100;
      const part = effect.part && ['head', 'torso', 'armL', 'armR', 'legL', 'legR'].includes(effect.part) ? (effect.part as 'head') : undefined;
      healHero(state, amount * (1 + (stats.stats.healingReceived ?? 0) / 100), ev, part);
      return;
    }
    case 'essence': {
      const max = statsOf(state).stats.maxEssence;
      hero.essence = clamp(Math.round(hero.essence + effect.amount), 0, Math.max(0, max));
      return;
    }
    case 'stress':
      if (heroStress(state, effect.amount, effect.amount < 0 ? 'relief' : env.cause === 'trap' ? 'trap' : 'event', ev)) env.dead = 'heartAttack';
      return;
    case 'status': {
      // same semantics as the combat engine (sim/combat applyStatus) for the persistent statuses on the hero:
      // resisted by the status's resist; a light bleed refreshes and never stacks; others stack to maxStacks;
      // one instance per bleed severity
      if (!PERSISTENT.includes(effect.status)) return;
      const def = getStatusDef(effect.status);
      const resist = def.resist ? (statsOf(state).stats[RESIST_STAT[def.resist]] ?? 0) : 0;
      if (!rng.chance(1 - clamp(resist, 0, 100) / 100)) return;
      const severity = effect.status === 'bleed' ? (effect.severity ?? 'light') : undefined;
      const potency = effect.potency ?? (severity ? BLEED_POTENCY[severity] : STATUS_DEFAULT_POTENCY[effect.status]);
      const stacks = Math.max(1, effect.stacks ?? 1);
      const existing = hero.statuses.find((x) => x.status === effect.status && x.severity === severity);
      if (existing) {
        if (def.stacking === 'stack' && severity !== 'light') existing.stacks = Math.min(def.maxStacks, existing.stacks + stacks);
        existing.potency = Math.max(existing.potency, potency);
        if (existing.duration !== -1) existing.duration = effect.duration === -1 ? -1 : Math.max(existing.duration, effect.duration);
      } else {
        const inst: StatusInstance = { status: effect.status, duration: effect.duration, stacks: severity === 'light' ? 1 : Math.min(def.maxStacks, stacks), potency };
        if (severity) inst.severity = severity;
        hero.statuses.push(inst);
      }
      const e: RunEvent = { type: 'statusApplied', status: effect.status };
      if (severity) e.severity = severity;
      ev.push(e);
      return;
    }
    case 'cleanse': {
      const keep = (s: StatusInstance): boolean => {
        const listed = effect.statuses === 'negative' ? PERSISTENT.includes(s.status) : effect.statuses.includes(s.status);
        if (!listed) return true;
        if (s.status === 'bleed' && effect.maxSeverity === 'light' && s.severity === 'heavy') return true;
        return false;
      };
      const removed = hero.statuses.filter((s) => !keep(s));
      hero.statuses = hero.statuses.filter(keep);
      for (const s of removed) ev.push({ type: 'statusExpired', status: s.status });
      return;
    }
    case 'wound':
      woundHero(state, effect.wound, ev, effect.part, effect.eye);
      return;
    case 'treatWound': {
      const w = hero.body.wounds.find((x) => x.type === effect.wound && (env.target?.woundId === undefined || x.id === env.target.woundId) && !x.treated);
      if (!w) return;
      for (const item of env.itemBase ? [env.itemBase] : TREATMENT_ITEMS) {
        const r = treatWoundWithItem(hero.body, w.id, item);
        if (r.ok) {
          const e: RunEvent = { type: 'woundTreated', wound: w.type, removed: r.value.removed };
          if (w.part) e.part = w.part;
          ev.push(e);
          return;
        }
      }
      return;
    }
    case 'light':
      lightRun(state, effect.amount, ev);
      return;
    case 'feed':
      if (run) {
        run.hunger.roomsSinceMeal = 0;
        run.hunger.starving = false;
        run.hunger.nextMealAt = rng.int(5, 7);
        ev.push({ type: 'hunger', ate: true, starving: false, rationsLeft: countItems(hero, 'ration') });
        // ADR 0030: the hunger clock is the company's too — whenever the hero eats (a ration from the pack before the
        // meal is due, the meal of a rest), every hireling eats a ration or goes hungry. `env.companyFed` tells a rest
        // who ate, so it charges nobody twice.
        env.companyFed = feedCompany(state, ev);
      }
      return;
    case 'coatWeapon': {
      const weapon = env.target?.weaponId
        ? [hero.inventory.equipment.mainHand, hero.inventory.equipment.offHand].find((i) => i?.id === env.target?.weaponId)
        : hero.inventory.equipment.mainHand;
      if (weapon && baseOf(weapon).weapon && baseOf(weapon).weapon?.type !== 'shield') weapon.coating = { oil: effect.oil, fightsLeft: effect.fights };
      return;
    }
    case 'extract':
      env.extract = true;
      return;
    case 'reveal':
      if (effect.what === 'map' && run) for (const n of run.map.nodes) n.revealed = true;
      if (effect.what === 'mimic' && run?.room?.detail.type === 'treasure' && run.room.detail.mimic) {
        run.room.detail.mimicRevealed = true;
        ev.push({ type: 'mimicRevealed' });
      }
      ev.push({ type: 'reveal', what: effect.what });
      return;
    case 'buff': {
      if (!run) return;
      const buff: TimedBonus = { id: nextId(state.ids, 'b'), name: effect.name, bonus: structuredClone(effect.bonus), positive: effect.positive ?? true };
      if (effect.rooms !== undefined) buff.roomsLeft = effect.rooms;
      if (effect.fights !== undefined) buff.fightsLeft = effect.fights;
      run.buffs.push(buff);
      ev.push({ type: 'buff', buff: structuredClone(buff), gained: true });
      return;
    }
    case 'gold': {
      const goldFind = statsOf(state).stats.goldFind ?? 0;
      const n = Math.round(rng.int(effect.amount[0], effect.amount[1]) * (1 + goldFind / 100));
      if (n > 0) env.pending.push(createItem('gold_coins', ctx, { count: n }));
      return;
    }
    case 'xp':
      xpHero(state, effect.amount, ev);
      return;
    case 'item': {
      const count = Math.max(1, effect.count ?? 1);
      const depth = run?.depth ?? 1;
      env.pending.push(effect.rarity && effect.rarity !== 'common' ? generateItem(effect.baseId, ctx, { ilvl: depth, rarity: effect.rarity }) : createItem(effect.baseId, ctx, { count, ilvl: depth }));
      return;
    }
    case 'loot': {
      const stats = statsOf(state);
      env.pending.push(...safeRollLoot(effect.table, ctx, { depth: run?.depth ?? 1, light: effectiveLight(state, stats), magicFind: stats.stats.magicFind ?? 0, goldFind: stats.stats.goldFind ?? 0, seed: state.seed }));
      return;
    }
    case 'removeItem': {
      const n = Math.min(effect.count ?? 1, countItems(hero, effect.baseId));
      if (n > 0 && consumeItems(hero, effect.baseId, n).ok) ev.push({ type: 'itemLost', baseId: effect.baseId, count: n, reason: 'cost' });
      return;
    }
    case 'trauma':
      traumaHero(state, effect.trauma, effect.remove ?? false, ev);
      return;
    case 'combat': {
      if (!run) return;
      const def = findEncounterDef(effect.encounterId);
      if (def) env.combat = { encounterId: def.id, enemies: def.enemies.map((e) => ({ id: e.id, rank: e.rank, level: run.depth })) };
      else if (isCreatureId(effect.encounterId)) env.combat = { enemies: [{ id: effect.encounterId, rank: 1, level: run.depth }] };
      else env.combat = rollEncounter(run.dungeon, run.depth, 'combat', effectiveLight(state), ctx.rng);
      return;
    }
    case 'flag':
      state.flags[effect.key] = effect.value;
      return;
    // post-MVP item durability (ADR 0031)
    case 'wearGear':
      wearHeroGear(hero, effect.amount, ev, effect.what);
      return;
    case 'repairGear':
      repairWithKit(state, effect.pct, env.target?.gearId, ev);
      return;
    case 'respec':
    case 'gauge':
    case 'move':
    case 'summon':
    case 'consumeCorpse':
      return;
  }
}
