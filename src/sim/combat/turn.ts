/**
 * The ATB clock and the shape of a turn (ADR 0004): `step` resolves exactly one combatant's turn — status ticks,
 * then its action (or the loss of it) — and returns the events in order. The first step also opens the fight.
 */
import { getStatusDef } from '../../data/skills';
import { ATB_GAUGE_MAX } from '../types';
import type { CombatEvent, CombatOutcome, CombatResult, CombatState, Combatant, CombatantId, Hero, IdSource, ItemInstance, StatusInstance } from '../types';
import { creatureTurn, heroTurn } from './actions';
import { mirrorHeroOut, refreshHero, syncHeroBody } from './create';
import { heal, inflict, kill, stressHeroBy, stressHireling } from './damage';
import { fireTriggers } from './effects';
import { chooseIntent, refreshIntents } from './enemy-ai';
import { defOf, effectiveLight, emit, emitExpired, escalationOf, heroOf, hirelings, isHero, isHireling, lightBandOf, living, makeFight, partOf, roll, trunkOf } from './fight';
import type { Fight } from './fight';
import { afflictionDef, lootOf } from './peers';
import * as P from './prose';
import { nameOf, say } from './prose';
import { effStat, hasRule, resistOf, speedOf } from './stats';
import { RESIST_STAT } from '../../data/ids';
import type { CreatureId } from '../../data/ids';
import { DARKNESS_STRESS, HIRELING_STRESS, LIGHT_BURN_EVERY, STRESS, STUN_IMMUNITY_KEY, STUN_IMMUNITY_TURNS, XP_MULT, XP_PER_LEVEL } from './tuning';

// --- ATB --------------------------------------------------------------------------------------------------------

/**
 * Advance every living gauge until the first reaches ATB_GAUGE_MAX and return that combatant (ties: the one
 * earlier in `combatants`, so the hero first).
 */
export function advanceClock(state: CombatState): Combatant | null {
  let actor: Combatant | null = null;
  let best = Infinity;
  for (const c of state.combatants) {
    if (!c.alive) continue;
    const t = Math.max(0, ATB_GAUGE_MAX - c.gauge) / speedOf(state, c);
    if (t < best) {
      best = t;
      actor = c;
    }
  }
  if (!actor) return null;
  for (const c of state.combatants) {
    if (!c.alive) continue;
    c.gauge = c === actor ? ATB_GAUGE_MAX : Math.min(ATB_GAUGE_MAX - 0.001, c.gauge + speedOf(state, c) * best);
  }
  return actor;
}

/** The next `count` actors in ATB order with speeds as they are now (does not touch the state). */
export function turnOrder(state: CombatState, count: number): CombatantId[] {
  const sim: { id: CombatantId; gauge: number; speed: number }[] = [];
  for (const c of state.combatants) if (c.alive) sim.push({ id: c.id, gauge: c.gauge, speed: speedOf(state, c) });
  const out: CombatantId[] = [];
  if (sim.length === 0 || state.outcome) return out;
  for (let n = 0; n < count; n++) {
    let pick = sim[0] as (typeof sim)[number];
    let best = Infinity;
    for (const s of sim) {
      const t = Math.max(0, ATB_GAUGE_MAX - s.gauge) / s.speed;
      if (t < best) {
        best = t;
        pick = s;
      }
    }
    for (const s of sim) s.gauge += s.speed * best;
    pick.gauge = 0;
    out.push(pick.id);
  }
  return out;
}

// --- opening ----------------------------------------------------------------------------------------------------

const COUNT_WORDS = ['no', 'a', 'two', 'three', 'four'];

/** "a ghoul and two skeleton soldiers" · "the Bone Warden". */
export function describeGroup(foes: readonly Combatant[]): string {
  const groups: { name: string; count: number; proper: boolean }[] = [];
  for (const c of foes) {
    const proper = c.tier === 'boss';
    const name = proper ? nameOf(c) : c.name.toLowerCase();
    const g = groups.find((x) => x.name === name);
    if (g) g.count += 1;
    else groups.push({ name, count: 1, proper });
  }
  const parts = groups.map((g) => {
    if (g.proper) return g.name;
    if (g.count === 1) return `${/^[aeiou]/.test(g.name) ? 'an' : 'a'} ${g.name}`;
    const plural = g.name.endsWith('s') ? `${g.name}es` : g.name.endsWith('y') ? `${g.name.slice(0, -1)}ies` : `${g.name}s`;
    return `${COUNT_WORDS[g.count] ?? String(g.count)} ${plural}`;
  });
  if (parts.length === 0) return 'nothing';
  if (parts.length === 1) return parts[0] as string;
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1] as string}`;
}

function open(f: Fight): void {
  const { state } = f;
  state.started = true;
  const hero = heroOf(state);
  let ambush = state.context.ambush;
  if (ambush === 'heroSurprised' && hasRule(hero, 'cannot_be_surprised')) {
    ambush = 'none';
    state.context.ambush = 'none';
  }
  emit(f, { type: 'combatStart', combatants: state.combatants.map((c) => c.id), ambush, light: state.light });
  const foes = living(state, 'enemy');
  say(f, 'info', P.START.open, { name: describeGroup(foes) });
  if (ambush === 'heroSurprised') {
    say(f, 'stress', P.START.heroSurprised);
    stressHeroBy(f, STRESS.ambushed, 'horror');
  } else if (ambush === 'enemySurprised') say(f, 'info', P.START.enemySurprised);
  for (const c of foes) {
    const sight = defOf(c)?.stressOnSight ?? 0;
    if (sight > 0 && hero.alive) {
      say(f, 'stress', P.START.horror, { actor: c });
      stressHeroBy(f, sight, 'horror', c);
    }
  }
  fireTriggers(f, hero, 'combatStart');
  for (const c of foes) {
    if (c.intent) emit(f, { type: 'intent', actor: c.id, intent: { ...c.intent, targets: c.intent.targets.slice() } });
    else chooseIntent(f, c);
  }
  // ADR 0030: the company's first moves are known too (their plates show them)
  for (const c of hirelings(state)) {
    if (c.intent) emit(f, { type: 'intent', actor: c.id, intent: { ...c.intent, targets: c.intent.targets.slice() } });
    else chooseIntent(f, c);
  }
}

// --- status ticks -----------------------------------------------------------------------------------------------

/** Start-of-turn work of the statuses a combatant carries. Returns true when it loses the turn. */
function tickStatuses(f: Fight, c: Combatant, present: readonly StatusInstance[]): boolean {
  let lost = false;
  for (const s of present) {
    if (!c.alive) return true;
    if (!c.statuses.includes(s)) continue;
    const def = getStatusDef(s.status);
    const amount = Math.max(0, Math.round(s.potency * Math.max(1, s.stacks)));
    if (def.tickDamage && amount > 0) {
      const resist = def.resist ? resistOf(f.state, c, RESIST_STAT[def.resist]) : 0;
      const dmg = Math.round(amount * (1 - Math.max(0, resist) / 100));
      emit(f, { type: 'statusTicked', target: c.id, status: s.status, stacks: s.stacks, durationLeft: s.duration });
      if (dmg > 0) {
        const pool = P.STATUS_TICK[s.status];
        if (pool) say(f, 'status', P.voiceOf(c, pool), { target: c });
        // A bleed drains the part it sits on (the hero's), everything else the trunk.
        const own = isHero(c) && s.status === 'bleed' && s.part ? partOf(c, s.part) : undefined;
        const part = own && own.condition === 'ok' ? own : trunkOf(c);
        inflict(f, {
          target: c,
          amount: dmg,
          damageType: def.tickDamage,
          part,
          crit: false,
          source: 'status',
          raw: true,
          noInjuries: true,
          // Bleeding, rot and fire wear the hero down to Death's Door and keep them there; they never roll the
          // deathblow. It takes a blow to push a body through the Door.
          noDeathblow: true,
          cause: s.status === 'bleed' ? 'bleed' : s.status === 'blight' ? 'blight' : s.status === 'burn' ? 'burn' : 'damage',
        });
      }
      // ADR 0029 (`drowning`): the panic of it, on the hero only (creatures have no stress bar), counted against
      // the measure of whoever holds him under.
      if (def.tickStress && def.tickStress > 0 && isHero(c) && c.alive) {
        stressHeroBy(f, def.tickStress, 'attack', s.source ? f.state.combatants.find((x) => x.id === s.source) : undefined);
      }
    } else if (def.tickHeal && amount > 0) {
      emit(f, { type: 'statusTicked', target: c.id, status: s.status, stacks: s.stacks, durationLeft: s.duration });
      // R5: nothing regenerates once the dark has lost patience.
      if (isHero(c) || isHireling(c) || !escalationOf(f.state).active) heal(f, c, amount, 'status');
    } else if (s.status === 'shocked') {
      if (roll(f, Math.max(0, Math.min(100, s.potency)) / 100)) {
        emit(f, { type: 'statusTicked', target: c.id, status: s.status, stacks: s.stacks, durationLeft: s.duration });
        const pool = P.STATUS_TICK.shocked;
        if (pool) say(f, 'status', P.voiceOf(c, pool), { target: c });
        lost = true;
      }
    }
    if (def.skipsTurn) lost = true;
  }
  return lost || !c.alive;
}

/** End-of-turn countdown of what the combatant carried when the turn began. */
function expire(f: Fight, c: Combatant, statuses: readonly StatusInstance[], buffs: readonly Combatant['buffs'][number][]): void {
  if (!c.alive) return;
  const kept: StatusInstance[] = [];
  for (const s of c.statuses) {
    if (statuses.includes(s) && s.duration !== -1) {
      s.duration -= 1;
      if (s.duration <= 0) {
        emitExpired(f, c, s, 'time');
        if (s.status === 'stun') c.cooldowns[STUN_IMMUNITY_KEY] = STUN_IMMUNITY_TURNS;
        continue;
      }
    }
    kept.push(s);
  }
  c.statuses = kept;
  const keptBuffs: Combatant['buffs'] = [];
  for (const b of c.buffs) {
    if (buffs.includes(b) && b.turnsLeft !== -1) {
      b.turnsLeft -= 1;
      if (b.turnsLeft <= 0) {
        emit(f, { type: 'buffExpired', target: c.id, name: b.name });
        continue;
      }
    }
    keptBuffs.push(b);
  }
  c.buffs = keptBuffs;
}

// --- one turn ---------------------------------------------------------------------------------------------------

function heroUpkeep(f: Fight, c: Combatant): void {
  const regen = effStat(f.state, c, 'essenceRegen');
  if (regen > 0 && c.essence < c.maxEssence) {
    const gain = Math.min(c.maxEssence - c.essence, Math.max(1, Math.round(regen)));
    c.essence += gain;
    f.hero.essence = c.essence;
    emit(f, { type: 'essence', target: c.id, delta: gain, essence: c.essence });
  }
  const dark = DARKNESS_STRESS[lightBandOf(effectiveLight(f.state))];
  if (dark > 0 && !hasRule(c, 'ignore_darkness_stress')) {
    if (c.turns % 3 === 0) say(f, 'stress', P.STRESS_LINES.darkness);
    stressHeroBy(f, dark, 'darkness');
  }
  const affliction = f.hero.mind.affliction;
  if (affliction && c.alive) {
    const perTurn = afflictionDef(affliction).stressPerTurn;
    if (perTurn > 0) stressHeroBy(f, perTurn, 'affliction');
  }
}

/** The torch burns in combat (GDD §9.1): one point every LIGHT_BURN_EVERY hero turns. */
function burnLight(f: Fight): void {
  const tally = f.state.tally;
  if (!tally) return;
  tally.lightClock += 1;
  // `lantern_bearer`: the light burns down half as fast (sim/run halves the per-room decay).
  const every = hasRule(heroOf(f.state), 'lantern_bearer') ? LIGHT_BURN_EVERY * 2 : LIGHT_BURN_EVERY;
  if (tally.lightClock < every) return;
  tally.lightClock = 0;
  if (f.state.light <= 0) return;
  const before = lightBandOf(effectiveLight(f.state));
  f.state.light -= 1;
  emit(f, { type: 'light', delta: -1, light: f.state.light });
  if (lightBandOf(effectiveLight(f.state)) !== before) {
    say(f, 'info', P.LIGHT_LINES.dimmer);
    refreshHero(f);
  }
}

function takeTurn(f: Fight, c: Combatant): void {
  const { state } = f;
  f.acting = c;
  f.tempo = 0;
  emit(f, { type: 'turnStart', actor: c.id, turn: state.turn });
  for (const key of Object.keys(c.cooldowns)) {
    const left = (c.cooldowns[key] ?? 0) - 1;
    if (left > 0) c.cooldowns[key] = left;
    else delete c.cooldowns[key];
  }
  const statuses = c.statuses.slice();
  const buffs = c.buffs.slice();

  const ambush = state.context.ambush;
  // (ADR 0030: an ambush catches the whole company, not only its captain.)
  const surprised =
    c.turns === 0 && ((ambush === 'heroSurprised' && c.side === 'hero' && (c.kind === 'hero' || c.kind === 'hireling')) || (ambush === 'enemySurprised' && c.side === 'enemy' && c.kind === 'enemy'));

  let lost = tickStatuses(f, c, statuses);
  if (c.alive && isHero(c)) heroUpkeep(f, c);
  if (c.alive && isHireling(c)) {
    // the dark works on hired nerves as it does on the hero's
    const band = lightBandOf(effectiveLight(state));
    const dark = band === 'pitch_black' ? HIRELING_STRESS.pitchBlack : band === 'dark' ? HIRELING_STRESS.dark : 0;
    if (dark > 0) stressHireling(f, c, dark, 'darkness');
  }
  if (c.alive && !state.outcome) fireTriggers(f, c, 'turnStart');

  if (c.alive && !state.outcome) {
    if (surprised) {
      emit(f, { type: 'turnSkipped', actor: c.id, reason: 'surprised' });
      say(f, 'info', isHero(c) ? P.SKIPPED.surprised.hero : P.SKIPPED.surprised.foe, { actor: c });
      lost = true;
    } else if (lost) {
      emit(f, { type: 'turnSkipped', actor: c.id, reason: 'stun' });
      say(f, 'status', isHero(c) ? P.SKIPPED.stun.hero : P.SKIPPED.stun.foe, { actor: c });
    }
    if (!lost) {
      if (isHero(c)) heroTurn(f, c);
      else creatureTurn(f, c);
    }
  }

  if (c.alive) {
    expire(f, c, statuses, buffs);
    c.turns += 1;
    if (isHero(c) && escalationOf(state).steps === 1 && !state.outcome) {
      say(f, 'info', P.ESCALATION.begin);
      // Regeneration stops: what was knitting ends here, visibly (and none takes hold from now on).
      for (const x of state.combatants) {
        if (!x.alive || isHero(x)) continue;
        for (const st of x.statuses) if (st.status === 'regen') emitExpired(f, x, st, 'time');
        x.statuses = x.statuses.filter((st) => st.status !== 'regen');
      }
    }
    // A turn empties the gauge, except for what a quick action of its own put back (`Fight.tempo`).
    c.gauge = Math.max(0, Math.min(ATB_GAUGE_MAX - 1, Math.round(f.tempo)));
    if (c.turnsLeft !== undefined) {
      c.turnsLeft -= 1;
      if (c.turnsLeft <= 0) kill(f, c, { cause: 'expired' });
    }
  }
  if (!state.outcome) {
    if (c.alive && !isHero(c)) chooseIntent(f, c);
    refreshIntents(f, c);
  }
  if (isHero(c) && c.alive && !state.outcome) burnLight(f);
}

// --- ending -----------------------------------------------------------------------------------------------------

function outcomeNow(state: CombatState): CombatOutcome | null {
  if (state.outcome) return state.outcome;
  if (!heroOf(state).alive) return 'defeat';
  if (living(state, 'enemy').length === 0) return 'victory';
  return null;
}

function finish(f: Fight, outcome: CombatOutcome): void {
  const { state, hero } = f;
  state.outcome = outcome;
  const c = heroOf(state);
  const kills: CreatureId[] = [];
  let xp = 0;
  const loot: ItemInstance[] = [];
  for (const e of state.combatants) {
    if (e.alive || e.side !== 'enemy' || e.kind !== 'enemy' || !e.defId) continue;
    kills.push(e.defId);
    const def = defOf(e);
    if (!def) continue;
    xp += def.xp * XP_MULT * (1 + XP_PER_LEVEL * (e.level - 1));
    if (outcome === 'victory' && def.loot) {
      for (const item of lootOf(def.loot, f.gen, {
        depth: state.context.depth,
        // The band the fight was fought in: the torch plus what the hero carries (a lantern keeps the dark, and
        // its richer loot, away).
        light: effectiveLight(state),
        magicFind: c.stats.magicFind ?? 0,
        goldFind: c.stats.goldFind ?? 0,
      })) {
        loot.push(item);
      }
    }
  }
  xp = Math.max(0, Math.round(xp * Math.max(0, 1 + (c.stats.xpGain ?? 0) / 100)));
  // contract-6: a hero who slips past a fight earns nothing from it, whatever fell before he ran; a dead one
  // keeps the tally for the summary (the run decides what a death is worth).
  if (outcome === 'fled') xp = 0;

  // Fight-long things end with the fight: summons fall, the weapon's coating wears by one fight.
  for (const s of state.combatants) {
    if (s.alive && s.side === 'hero' && s.kind === 'summon') kill(f, s, { cause: 'expired' });
  }
  const weapon = hero.inventory.equipment.mainHand;
  if (weapon?.coating) {
    weapon.coating.fightsLeft -= 1;
    if (weapon.coating.fightsLeft <= 0) delete weapon.coating;
  }
  for (const e of state.combatants) delete e.intent;

  if (f.heroDirty && c.alive) refreshHero(f);
  syncHeroBody(f);
  mirrorHeroOut(f);

  const before = new Set(state.tally?.woundIdsAtStart ?? []);
  const result: CombatResult = {
    outcome,
    turns: state.turn,
    xp,
    loot,
    kills,
    woundsTaken: hero.body.wounds.filter((w) => !before.has(w.id)).map((w) => ({ ...w })),
    stressGained: hero.mind.stress - (state.tally?.stressAtStart ?? hero.mind.stress),
  };
  state.result = result;
  state.queue = [];
  if (outcome === 'victory') {
    say(f, 'info', hirelings(state).length > 0 ? P.COMPANY.victory : P.END.victory);
    if (xp > 0) emit(f, { type: 'xp', amount: xp });
    if (loot.length > 0) emit(f, { type: 'loot', items: structuredClone(loot) });
  } else if (outcome === 'fled') say(f, 'info', P.END.fled);
  else say(f, 'death', P.END.defeat);
  emit(f, { type: 'combatEnd', outcome, result: structuredClone(result) });
}

// --- the step ---------------------------------------------------------------------------------------------------

/** Resolve one turn. See `next` in index.ts. */
export function step(state: CombatState, hero: Hero, ids: IdSource): CombatEvent[] {
  if (state.outcome) return [];
  const f = makeFight(state, hero, ids);
  if (!state.started) open(f);
  let outcome = outcomeNow(state);
  if (!outcome) {
    const actor = advanceClock(state);
    if (actor) {
      state.turn += 1;
      takeTurn(f, actor);
    }
    outcome = outcomeNow(state);
  }
  // Also for a hero who died this turn: the wound that killed him may have lowered his max HP, and the body
  // he leaves must not hold more HP in a part than that (the run reads it for the death screen and patch-up).
  if (f.heroDirty) refreshHero(f);
  if (outcome) finish(f, outcome);
  else mirrorHeroOut(f);
  return f.out;
}

