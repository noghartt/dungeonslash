/**
 * The PRESENTED fight: what the scene and the HUD show while the sim is already one action ahead.
 *
 * `game.advanceCombat()` commits the state after an action at once; its events are then animated over a second or
 * two. Reading HP from the store would show the wound before the blow lands (and after the last blow the store
 * has no fight at all). So the battle keeps a `BattleView`: built from the `CombatState` when nothing is playing
 * (`viewOf`), then moved forward one event at a time as the presenter shows them (`applyEvent`, exhaustive over
 * the event union: the contract promises an event for every HUD-visible change). When a timeline ends the view is
 * replaced by `viewOf(state)` again, so nothing can drift for longer than one action.
 *
 * Pure and DOM-free (unit-tested against real fights in view.test.ts).
 */
import type { AfflictionId, BleedSeverity, CreatureId, CreaturePartId, CreatureTag, EnemyTier, EyeId, EyeState, PartRole, StatusId, VirtueId } from '../../../data/ids';
import { LIGHT_MAX } from '../../../data/ids';
import type { HirelingClassId } from '../../../data/ids';
import { companyRows } from './layout';
import type { CompanyRow } from './layout';
import type { CombatEvent, CombatOutcome, CombatSide, CombatState, Combatant, CombatantId, Hero, Intent, PartCondition } from '../../../sim/types';

type Rank = Combatant['rank'];

export interface ViewPart {
  id: CreaturePartId;
  role: PartRole;
  name: string;
  hp: number;
  maxHp: number;
  condition: PartCondition;
  vital: boolean;
}

export interface ViewStatus {
  status: StatusId;
  /** own turns left; −1 = until treated / the fight ends */
  duration: number;
  stacks: number;
  severity?: BleedSeverity;
}

export interface ViewBuff {
  name: string;
  turnsLeft: number;
  positive: boolean;
}

export interface ViewCombatant {
  id: CombatantId;
  side: CombatSide;
  kind: Combatant['kind'];
  defId?: CreatureId;
  name: string;
  level: number;
  tier: EnemyTier;
  tags: CreatureTag[];
  rank: Rank;
  size: 1 | 2;
  parts: ViewPart[];
  /** own turns until usable again, per skill / spell id */
  cooldowns: Record<string, number>;
  eyes?: Record<EyeId, EyeState>;
  hp: number;
  maxHp: number;
  essence: number;
  maxEssence: number;
  stress: number;
  statuses: ViewStatus[];
  buffs: ViewBuff[];
  gauge: number;
  alive: boolean;
  deathsDoor: boolean;
  /** dead and lying on the field */
  corpse: boolean;
  intent?: Intent;
  phase?: number;
  form?: string;
  turnsLeft?: number;
  /** post-MVP hirelings: the class of a hireling (its portrait and words) */
  classId?: HirelingClassId;
}

export interface BattleView {
  /** actions resolved so far, as presented */
  turn: number;
  /** the torch: the run's light meter as the fight burns it down */
  light: number;
  /** what the hero's own light source adds (the `lightBonus` stat: a lantern); read at every sync */
  lightBonus: number;
  /** whose turn is being shown */
  active: CombatantId | null;
  combatants: ViewCombatant[];
  affliction: AfflictionId | null;
  virtue: VirtueId | null;
  outcome: CombatOutcome | null;
}

export function viewOfCombatant(c: Combatant): ViewCombatant {
  const out: ViewCombatant = {
    id: c.id,
    side: c.side,
    kind: c.kind,
    name: c.name,
    level: c.level,
    tier: c.tier,
    tags: [...c.tags],
    rank: c.rank,
    size: c.size,
    parts: c.parts.map((p) => ({ id: p.id, role: p.role, name: p.name, hp: p.hp, maxHp: p.maxHp, condition: p.condition, vital: p.vital })),
    hp: c.hp,
    maxHp: c.maxHp,
    essence: c.essence,
    maxEssence: c.maxEssence,
    stress: c.stress,
    statuses: c.statuses.map((s) => ({ status: s.status, duration: s.duration, stacks: s.stacks, ...(s.severity ? { severity: s.severity } : {}) })),
    buffs: c.buffs.map((b) => ({ name: b.name, turnsLeft: b.turnsLeft, positive: b.positive })),
    gauge: c.gauge,
    alive: c.alive,
    deathsDoor: c.deathsDoor,
    corpse: c.corpse,
    cooldowns: { ...c.cooldowns },
  };
  if (c.defId) out.defId = c.defId;
  if (c.classId) out.classId = c.classId;
  if (c.eyes) out.eyes = { ...c.eyes };
  if (c.intent) out.intent = { ...c.intent, targets: [...c.intent.targets] };
  if (c.phase !== undefined) out.phase = c.phase;
  if (c.form !== undefined) out.form = c.form;
  if (c.turnsLeft !== undefined) out.turnsLeft = c.turnsLeft;
  return out;
}

/**
 * The light the fight is fought in, as presented: the torch plus the hero's own light source, the sim's rule
 * (sim/combat `effectiveLight`). Bands, darkness stress and the room's lighting all follow this, not the raw meter.
 */
export function effectiveLight(view: Pick<BattleView, 'light' | 'lightBonus'>): number {
  return Math.max(0, Math.min(LIGHT_MAX, view.light + view.lightBonus));
}

/** The view of a state at rest. `hero` supplies the mind's affliction / virtue (not part of the combatant). */
export function viewOf(state: CombatState, hero?: Pick<Hero, 'mind'> | null): BattleView {
  return {
    turn: state.turn,
    light: state.light,
    lightBonus: state.combatants.find((c) => c.kind === 'hero')?.stats.lightBonus ?? 0,
    active: null,
    combatants: state.combatants.map(viewOfCombatant),
    affliction: hero?.mind.affliction ?? null,
    virtue: hero?.mind.virtue ?? null,
    outcome: state.outcome,
  };
}

export function findCombatant(view: BattleView, id: CombatantId | undefined | null): ViewCombatant | undefined {
  if (!id) return undefined;
  for (const c of view.combatants) if (c.id === id) return c;
  return undefined;
}

export const heroOfView = (view: BattleView): ViewCombatant | undefined => view.combatants.find((c) => c.kind === 'hero');

/**
 * post-MVP hirelings (ADR 0030): the company as its plates list it — the living in formation order (front rank on
 * top), then the fallen in the order they marched. The index in this list is the plate's place in the column.
 */
export function companyOfView(view: BattleView): ViewCombatant[] {
  const all = view.combatants.filter((c) => c.kind === 'hireling');
  return [...all.filter((c) => c.alive).sort((a, b) => a.rank - b.rank), ...all.filter((c) => !c.alive)];
}

/**
 * The rows of the company column for a view: the line (hirelings and the hero's own slim row, by rank) and the
 * fallen below it. Empty when no hireling marched: a hero alone has no column.
 */
export function companyRowsOf(view: BattleView): CompanyRow[] {
  const all = view.combatants.filter((c) => c.kind === 'hireling');
  if (all.length === 0) return [];
  const line = view.combatants
    .filter((c) => c.alive && (c.kind === 'hireling' || c.kind === 'hero'))
    .sort((a, b) => a.rank - b.rank)
    .map((c) => ({ id: c.id, hero: c.kind === 'hero' }));
  return companyRows(
    line,
    all.filter((c) => !c.alive).map((c) => c.id),
  );
}

/** Does this combatant stand on the stage as a billboard? (The hero is the view itself; the company is plates.) */
export const isStaged = (c: Pick<ViewCombatant, 'kind'>): boolean => c.kind !== 'hero' && c.kind !== 'hireling';

/** Still standing on the given side, front rank first. */
export function standing(view: BattleView, side: CombatSide): ViewCombatant[] {
  return view.combatants.filter((c) => c.side === side && c.alive).sort((a, b) => a.rank - b.rank);
}

/** Does this combatant still take up room on the stage (alive, or a corpse)? */
export const onStage = (c: ViewCombatant): boolean => c.alive || c.corpse;

function upsertStatus(c: ViewCombatant, next: ViewStatus): void {
  const i = c.statuses.findIndex((s) => s.status === next.status && (next.status !== 'bleed' || s.severity === next.severity));
  if (i >= 0) c.statuses[i] = next;
  else c.statuses.push(next);
}

/**
 * Move the view forward by one presented event (mutates `view`). Events that change nothing visible in the HUD
 * are listed explicitly: adding an event type to the contract fails the build here until someone decides.
 */
export function applyEvent(view: BattleView, e: CombatEvent): void {
  switch (e.type) {
    case 'combatStart':
      view.light = e.light;
      return;
    case 'turnStart':
      view.turn = e.turn;
      view.active = e.actor;
      return;
    case 'damage': {
      const c = findCombatant(view, e.target);
      if (c) c.hp = e.hp;
      return;
    }
    case 'heal': {
      const c = findCombatant(view, e.target);
      if (c) c.hp = e.hp;
      return;
    }
    case 'partDamaged': {
      const c = findCombatant(view, e.target);
      const part = c?.parts.find((p) => p.id === e.part);
      if (c && part) {
        part.hp = e.hp;
        part.maxHp = e.maxHp;
        part.condition = e.condition;
        // total HP is the sum of the parts (a heart attack empties the torso without a `damage` event)
        if (c.alive || c.kind === 'hero') c.hp = c.parts.reduce((sum, p) => sum + p.hp, 0);
      }
      return;
    }
    case 'dismember': {
      const c = findCombatant(view, e.target);
      const part = c?.parts.find((p) => p.id === e.part);
      // a whole body blown apart (`gib` on the trunk) leaves the part states alone; a pulped head is gone
      if (part && (e.kind !== 'gib' || part.role === 'head')) {
        part.hp = 0;
        part.condition = 'severed';
      }
      return;
    }
    case 'wound': {
      const c = findCombatant(view, e.target);
      if (c?.eyes && e.eye) {
        if (e.wound === 'eyeLost') c.eyes[e.eye] = 'lost';
        else if (e.wound === 'eyeInjured' && c.eyes[e.eye] === 'intact') c.eyes[e.eye] = 'injured';
      }
      return;
    }
    case 'essence': {
      const c = findCombatant(view, e.target);
      if (c) c.essence = e.essence;
      return;
    }
    case 'stress': {
      const c = findCombatant(view, e.target);
      if (c) c.stress = e.stress;
      return;
    }
    case 'statusApplied': {
      const c = findCombatant(view, e.target);
      if (c) upsertStatus(c, { status: e.status, duration: e.duration, stacks: e.stacks, ...(e.severity ? { severity: e.severity } : {}) });
      return;
    }
    case 'statusTicked': {
      const c = findCombatant(view, e.target);
      const s = c?.statuses.find((x) => x.status === e.status);
      if (s) {
        s.stacks = e.stacks;
        s.duration = e.durationLeft;
      }
      return;
    }
    case 'statusExpired': {
      const c = findCombatant(view, e.target);
      if (!c) return;
      const same = c.statuses.filter((s) => s.status === e.status);
      // the sim names which bleed ended once its events carry it (an additive `severity`); until then: a guess
      const severity = (e as { severity?: BleedSeverity }).severity;
      const named = severity ? same.find((s) => s.severity === severity) : undefined;
      if (same.length <= 1 || e.by === 'death') c.statuses = c.statuses.filter((s) => s.status !== e.status);
      else if (named) c.statuses = c.statuses.filter((s) => s !== named);
      else {
        // a light and a heavy bleed side by side: the event does not say which one ended. Light bleeds are the
        // ones that run out or are bandaged; a wrong guess lasts until the resync at the end of the action.
        const gone = same.find((s) => s.severity === 'light') ?? same.filter((s) => s.duration >= 0).sort((a, b) => a.duration - b.duration)[0] ?? same[0];
        c.statuses = c.statuses.filter((s) => s !== gone);
      }
      return;
    }
    case 'buffApplied': {
      const c = findCombatant(view, e.target);
      if (c) {
        c.buffs = c.buffs.filter((b) => b.name !== e.name);
        c.buffs.push({ name: e.name, turnsLeft: e.turns, positive: e.positive });
      }
      return;
    }
    case 'buffExpired': {
      const c = findCombatant(view, e.target);
      if (c) c.buffs = c.buffs.filter((b) => b.name !== e.name);
      return;
    }
    case 'affliction':
      view.affliction = e.affliction;
      view.virtue = null;
      return;
    case 'virtue':
      view.virtue = e.virtue;
      view.affliction = null;
      return;
    case 'deathsDoor': {
      const c = findCombatant(view, e.target);
      if (c) c.deathsDoor = e.entered;
      return;
    }
    case 'death': {
      const c = findCombatant(view, e.target);
      if (c) {
        c.alive = false;
        c.corpse = e.leavesCorpse;
        c.gauge = 0;
        c.statuses = [];
        c.buffs = [];
        delete c.intent;
        // a dead creature has nothing left anywhere (its HP is the sum of its parts)
        if (c.kind !== 'hero') {
          c.hp = 0;
          for (const p of c.parts) p.hp = 0;
        }
      }
      if (view.active === e.target) view.active = null;
      return;
    }
    case 'corpseConsumed': {
      const c = findCombatant(view, e.target);
      if (c) c.corpse = false;
      return;
    }
    case 'move': {
      const c = findCombatant(view, e.target);
      if (c) c.rank = e.to;
      return;
    }
    case 'gauge': {
      const c = findCombatant(view, e.target);
      if (c) c.gauge = e.gauge;
      return;
    }
    case 'summon': {
      if (findCombatant(view, e.combatant.id)) return;
      const born = viewOfCombatant(e.combatant);
      // a fighter called up walks to the front and the line behind it steps back: the sim reports the summon's
      // rank, not the shuffle it causes, so make room the way the engine does
      const blocked = view.combatants.some((c) => c.alive && c.side === born.side && c.rank < born.rank + born.size && born.rank < c.rank + c.size);
      if (blocked) for (const c of view.combatants) if (c.alive && c.side === born.side && c.rank >= born.rank) c.rank = Math.min(4, c.rank + born.size) as Rank;
      view.combatants.push(born);
      return;
    }
    case 'phaseChange': {
      const c = findCombatant(view, e.target);
      if (c) {
        c.phase = e.phase;
        c.form = e.form;
      }
      return;
    }
    case 'intent': {
      const c = findCombatant(view, e.actor);
      if (c && c.alive) c.intent = { ...e.intent, targets: [...e.intent.targets] };
      return;
    }
    case 'light':
      view.light = e.light;
      return;
    case 'combatEnd':
      view.outcome = e.outcome;
      view.active = null;
      // nobody announces anything any more
      for (const c of view.combatants) delete c.intent;
      return;
    // nothing the view keeps: the scene, the log and the audio present these
    case 'turnSkipped':
    case 'tacticMatched':
    case 'skillUsed':
    case 'spellCast':
    case 'spellFailed':
    case 'itemUsed':
    case 'itemConsumed':
    case 'hit':
    case 'miss':
    case 'dodge':
    case 'block':
    case 'riposte':
    case 'gore':
    case 'statusResisted':
    case 'resolveTest':
    case 'heartAttack':
    case 'deathblowResisted':
    case 'fleeAttempt':
    case 'commandQueued':
    case 'commandRejected':
    case 'xp':
    case 'loot':
    case 'itemWorn': // post-MVP item durability (ADR 0031)
    case 'log':
      return;
    default:
      e satisfies never;
  }
}

/**
 * What view.test.ts compares between a view reduced from events and the view of the real state. Left out, because
 * the sim changes them without an event and the resync at the end of a timeline corrects them: status durations
 * counting down, which of two bleeds ended, essence and part maxima after a stat recompute (a wound, a virtue), gauges.
 */
export function fingerprint(view: BattleView): unknown {
  return {
    light: view.light,
    outcome: view.outcome,
    affliction: view.affliction,
    virtue: view.virtue,
    combatants: view.combatants.map((c) => ({
      id: c.id,
      rank: c.alive ? c.rank : 0,
      hp: c.hp,
      stress: c.stress,
      alive: c.alive,
      corpse: c.corpse,
      deathsDoor: c.deathsDoor,
      parts: c.parts.map((p) => `${p.id}:${p.hp}:${p.condition}`),
      eyes: c.eyes ? `${c.eyes.eyeL}/${c.eyes.eyeR}` : '',
      statuses: c.statuses.map((s) => s.status).sort(),
      buffs: c.buffs.map((b) => b.name).sort(),
      intent: c.intent ? `${c.intent.skillId}>${c.intent.targets.join(',')}` : '',
      phase: c.phase ?? -1,
    })),
  };
}
