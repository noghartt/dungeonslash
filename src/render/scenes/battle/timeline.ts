/**
 * From the events of ONE `advanceCombat()` to a timeline the presenter plays: who is highlighted, who walks where,
 * which animation starts when, and at which millisecond each event is PRESENTED (applied to the HUD view, heard,
 * splashed across the floor).
 *
 * Pure and deterministic: the same events and the same animation timings give the same timeline, whatever the
 * frame rate, the speed setting or a skip. It only decides WHEN, never WHAT: every event of the batch appears as
 * exactly one `event` cue, in the sim's order (cue times never run backwards), so the presentation cannot change
 * an outcome or lose a state change (tested in timeline.test.ts).
 *
 * Shape of a turn:
 *
 *   turnStart ── ticks (bleed, burn…) ── [walk in] ── skill anim ──▶ impact: hit · damage · gore · death …
 *                                                        │              └─ further hits of a flurry, +stagger each
 *                                                        └─ a riposte answers with its own swing and impact
 *   … [walk back] ── intents, light, xp ── combatEnd (banner, hold) ── end
 *
 * Times are milliseconds at speed 1×; the presenter scales its clock for 2× / 4×.
 */
import type { CombatEvent, CombatOutcome, CombatSide, CombatantId, SkillAnim, StressReason } from '../../../sim/types';
import type { ActorAnim, AnimTiming } from '../../sprites/types';

/** Where an actor is sent: its slot, in front of a target, off the stage (flight), or onto it (a summon). */
export type MoveTo = 'home' | 'strike' | 'flee';

/** The word over the head of somebody who loses the turn: words, not the event's reason id ("FLEEFAILED"). */
export const SKIP_WORDS: Record<Extract<CombatEvent, { type: 'turnSkipped' }>['reason'], string> = {
  stun: 'STUNNED',
  surprised: 'SURPRISED',
  affliction: 'FALTERS',
  fleeFailed: 'NO WAY OUT',
  noAction: 'HESITATES',
};

/** How many of the hero's own turns before the escalation (R5) the HUD starts its countdown, and the log says so. */
export const ESCALATION_WARN_TURNS = 5;

/** Where a stress gain came from, for the caption over the hero (`word`) and the log (`phrase`). */
export interface StressSource {
  word: string;
  phrase: string;
}

// `deathsDoor` is contract-11's reason (the sim reports it as `wound` until it follows): named here so both compile
const STRESS_SOURCES: Record<StressReason | 'deathsDoor', StressSource> = {
  deathsDoor: { word: "DEATH'S DOOR", phrase: "Death's Door" },
  attack: { word: 'DREAD', phrase: 'dread' },
  critTaken: { word: 'A CRUEL BLOW', phrase: 'a cruel blow' },
  darkness: { word: 'THE DARK', phrase: 'the dark' },
  horror: { word: 'HORROR', phrase: 'what stands before you' },
  gore: { word: 'GORE', phrase: 'the butchery' },
  trap: { word: 'TRAP', phrase: 'a trap' },
  curio: { word: 'CURIO', phrase: 'what you touched' },
  hunger: { word: 'HUNGER', phrase: 'hunger' },
  fleeFailed: { word: 'NO WAY OUT', phrase: 'no way out' },
  fled: { word: 'FLIGHT', phrase: 'running' },
  affliction: { word: 'AFFLICTION', phrase: 'your own broken mind' },
  wound: { word: 'A WOUND', phrase: 'a wound' },
  item: { word: 'ITEM', phrase: 'what you used' },
  event: { word: 'FATE', phrase: 'what happened here' },
  relief: { word: 'RELIEF', phrase: 'a moment of relief' },
  virtue: { word: 'RESOLVE', phrase: 'resolve' },
  kill: { word: 'A KILL', phrase: 'a kill' },
};

/**
 * What is breaking the hero: the sim's `StressReason` of a `stress` event, made exact by the action it belongs to.
 * `wound` covers Death's Door, a ruined limb and a plain wound: the event just before tells which. `attack`,
 * `critTaken` and `horror` are somebody's doing: the one whose turn it is (`name` gives the name shown).
 */
export function stressSource(e: Extract<CombatEvent, { type: 'stress' }>, batch: readonly CombatEvent[], name: (id: CombatantId) => string): StressSource {
  const base = (STRESS_SOURCES as Record<string, StressSource | undefined>)[e.reason] ?? { word: String(e.reason).toUpperCase(), phrase: String(e.reason) };
  const at = batch.indexOf(e);
  const before = at >= 0 ? batch.slice(0, at) : [];
  if (e.reason === 'wound') {
    for (let i = before.length - 1; i >= 0; i--) {
      const b = before[i] as CombatEvent;
      if (b.type === 'stress') break;
      if (b.type === 'deathsDoor' && b.target === e.target && b.entered) return { word: "DEATH'S DOOR", phrase: "Death's Door" };
      if (b.type === 'dismember' && b.target === e.target) return { word: 'MAIMED', phrase: 'a limb lost' };
      if (b.type === 'partDamaged' && b.target === e.target && b.condition !== 'ok' && b.previous === 'ok') return { word: 'MAIMED', phrase: 'a limb ruined' };
    }
    return base;
  }
  if (e.reason === 'attack' || e.reason === 'critTaken' || e.reason === 'horror') {
    // the sim names the one responsible where it knows (contract-11's `actor`); else: whose turn it is
    let actor = (e as { actor?: CombatantId }).actor;
    if (!actor) for (const b of before) if (b.type === 'turnStart') actor = b.actor;
    const who = actor && actor !== e.target ? name(actor) : '';
    if (!who) return base;
    const whose = `the ${who.replace(/^the /i, '').toLowerCase()}`;
    if (e.reason === 'attack') return { word: base.word, phrase: `${whose}'s dread` };
    if (e.reason === 'horror') return { word: base.word, phrase: `the sight of ${whose}` };
    return { word: base.word, phrase: `${whose}'s cruel blow` };
  }
  return base;
}

/** "Stress +6: the grave knight's dread." — the log's account of a stress change. */
export function stressLine(e: Extract<CombatEvent, { type: 'stress' }>, source: StressSource): string {
  return `Stress ${e.delta > 0 ? '+' : '−'}${Math.abs(Math.round(e.delta))}: ${source.phrase}.`;
}

export type BannerTone = 'ambush' | 'affliction' | 'virtue' | 'door' | 'boss' | 'victory' | 'defeat' | 'fled' | 'resolve' | 'dark';

export type Op =
  /** whose turn it is (null: nobody) */
  | { kind: 'focus'; actor: CombatantId | null }
  /** start an animation on an actor (one-shots fall back to idle by themselves) */
  | { kind: 'anim'; actor: CombatantId; anim: ActorAnim; variant?: string }
  /** tween an actor's feet over `ms` */
  | { kind: 'move'; actor: CombatantId; to: MoveTo; target?: CombatantId; ms: number }
  /** present an event: view, log, sound, FX. `index` = its place in the batch; `hit` = which blow of a flurry */
  | { kind: 'event'; event: CombatEvent; index: number }
  /** a line across the stage for `ms` */
  | { kind: 'banner'; tone: BannerTone; text: string; sub?: string; ms: number }
  /** the fight is over and its last picture has been held long enough */
  | { kind: 'end'; outcome: CombatOutcome };

export interface Cue {
  /** ms from the start of the timeline */
  t: number;
  op: Op;
}

export interface Timeline {
  cues: Cue[];
  /** ms until the next action may be asked for */
  duration: number;
}

export interface TimelineContext {
  /** timing of an actor's animation (`ActorSprite.timing`); unknown actors get a default */
  timing(actor: CombatantId, anim: ActorAnim): AnimTiming;
  /** which side a combatant fights on (undefined: unknown, treated as an enemy of the actor) */
  side(id: CombatantId): CombatSide | undefined;
  isHero(id: CombatantId): boolean;
  /**
   * ms from the start of an actor's animation to each of its blows, in order (a flurry clip marks every beat);
   * absent or one entry: the blows after the first follow at `PACE.stagger`
   */
  beats?(actor: CombatantId, anim: ActorAnim): readonly number[];
  /** display name for banners */
  name?(id: CombatantId): string;
}

/** Animations that need the attacker next to its target (the same families the sim calls melee). */
export const MELEE_ANIMS: ReadonlySet<SkillAnim> = new Set<SkillAnim>(['swing_light', 'swing_heavy', 'thrust', 'stab', 'bite', 'claw', 'slam']);

/** Pacing, ms at 1×. */
export const PACE = {
  /** the opening: one beat per line of the introduction */
  introBeat: 260,
  introHold: 500,
  /** highlight before anything happens */
  turnLead: 160,
  /** a status doing its work at the start of a turn */
  tick: 300,
  advance: 220,
  retreat: 240,
  /** a spell / thrown thing in flight (the FX system's cast: 200 ms glow + 340 ms travel) */
  castTravel: 540,
  throwTravel: 300,
  shotTravel: 50,
  /** between the blows of a flurry or the targets of a sweep */
  stagger: 170,
  /** breath between a blow and its riposte */
  riposteLead: 200,
  /** after the last result of an action before anything else starts */
  tail: 280,
  /** between two actions */
  gap: 120,
  death: 220,
  heroDeath: 1100,
  dismember: 140,
  wound: 140,
  phase: 1200,
  phaseBanner: 1100,
  resolve: 750,
  mindBanner: 1500,
  doorBanner: 800,
  heartAttack: 700,
  deathblow: 520,
  summon: 480,
  corpse: 260,
  skipped: 480,
  flee: 520,
  move: 260,
  endVictory: 1700,
  endDefeat: 2600,
  endFled: 900,
} as const;

const DEFAULT_TIMING: AnimTiming = { duration: 700, loop: false, impact: 0.45 };

interface Action {
  actor: CombatantId;
  melee: boolean;
  /** when its results land */
  impactAt: number;
  /** when its animation is over */
  animEnd: number;
  /** a result event has been placed (the cursor has jumped to the impact) */
  landed: boolean;
  /** blows / targets seen so far */
  hits: number;
  /** targets that already flinched for the current blow */
  flinched: Set<CombatantId>;
  /** when each blow of the clip lands (absolute ms), where the clip says so */
  beats: readonly number[];
}

const isAttackOn = (ctx: TimelineContext, actor: CombatantId, targets: readonly CombatantId[]): CombatantId | undefined => {
  const mine = ctx.side(actor);
  return targets.find((t) => t !== actor && ctx.side(t) !== mine);
};

/** Build the timeline of one batch of events (one `advanceCombat()`; an empty batch gives an empty timeline). */
export function buildTimeline(events: readonly CombatEvent[], ctx: TimelineContext): Timeline {
  const cues: Cue[] = [];
  /** the cursor: where the next event goes; never moves back */
  let t = 0;
  /** the latest moment anything scheduled so far is still playing */
  let busyUntil = 0;
  let action: Action | null = null;
  /** an attacker standing in front of its target, to be sent home when its turn is over */
  let away: { actor: CombatantId; since: number } | null = null;
  let turnActor: CombatantId | null = null;
  let opened = false;
  let ended = false;
  /** bodies blown apart in this batch: they have no death animation */
  const gibbed = new Set<CombatantId>();

  const push = (at: number, op: Op): void => {
    cues.push({ t: Math.max(0, Math.round(at)), op });
    if (at > busyUntil) busyUntil = at;
  };
  const hold = (until: number): void => {
    if (until > busyUntil) busyUntil = until;
  };
  const timing = (actor: CombatantId, anim: ActorAnim): AnimTiming => {
    const tm = ctx.timing(actor, anim);
    return tm && tm.duration > 0 ? tm : DEFAULT_TIMING;
  };
  const playAnim = (at: number, actor: CombatantId, anim: ActorAnim, variant?: string): number => {
    push(at, variant ? { kind: 'anim', actor, anim, variant } : { kind: 'anim', actor, anim });
    const tm = timing(actor, anim);
    const end = at + (tm.loop ? 0 : tm.duration);
    hold(end);
    return end;
  };

  /** Send the attacker home and let the action's animation and reactions play out. */
  const closeAction = (): void => {
    if (action) {
      t = Math.max(t, action.landed ? t : action.impactAt);
      hold(action.animEnd);
      hold(t + PACE.tail);
    }
    action = null;
    if (away) {
      const start = Math.max(t + 80, away.since);
      push(start, { kind: 'move', actor: away.actor, to: 'home', ms: PACE.retreat });
      push(start, { kind: 'anim', actor: away.actor, anim: 'retreat' });
      hold(start + PACE.retreat);
      away = null;
    }
  };

  /** Everything scheduled so far must be over before the next thing starts. */
  const settle = (): void => {
    closeAction();
    t = Math.max(t, busyUntil);
  };

  /** Start an action animation; returns the action. */
  const startAction = (actor: CombatantId, anim: SkillAnim, targets: readonly CombatantId[], variant: string, travel: number): Action => {
    // a second action inside the same turn (an affliction acting out, a trigger) waits for the first one's blow
    if (action) {
      t = Math.max(t, action.landed ? t : action.impactAt) + PACE.riposteLead;
      hold(action.animEnd);
      action = null;
    }
    const foe = isAttackOn(ctx, actor, targets);
    const melee = MELEE_ANIMS.has(anim) && foe !== undefined;
    let start = t;
    if (melee && away?.actor !== actor) {
      push(start, { kind: 'move', actor, to: 'strike', target: foe, ms: PACE.advance });
      push(start, { kind: 'anim', actor, anim: 'advance' });
      start += PACE.advance;
      away = { actor, since: start };
    }
    const tm = timing(actor, anim);
    const animEnd = playAnim(start, actor, anim, variant);
    // a projectile leaves at `release` and lands after its flight; a blow lands at `impact`
    const mark = tm.release !== undefined && travel > 0 ? tm.release : (tm.impact ?? tm.release ?? 0.5);
    const fireAt = start + tm.duration * mark;
    const impactAt = tm.release !== undefined && travel > 0 ? fireAt + travel : fireAt;
    if (away?.actor === actor) away.since = Math.max(away.since, animEnd);
    // the event that announces the action is presented when it fires (muzzle flash, cast glow, the swing's whoosh)
    t = Math.max(t, travel > 0 ? fireAt : start);
    // a clip that marks every blow of a flurry: each `hit` / `miss` after the first lands on its own beat
    const marks = travel > 0 ? [] : (ctx.beats?.(actor, anim) ?? []);
    const beats = marks.length > 1 ? marks.map((ms) => start + ms) : [];
    return { actor, melee, impactAt, animEnd, landed: false, hits: 0, flinched: new Set(), beats };
  };

  /** Jump the cursor to the moment the current action's results land. */
  const land = (): void => {
    if (action && !action.landed) {
      action.landed = true;
      t = Math.max(t, action.impactAt);
    }
  };

  events.forEach((e, index) => {
    const cue = (at = t): void => push(at, { kind: 'event', event: e, index });
    switch (e.type) {
      // ---- the opening -------------------------------------------------------------------------------------
      case 'combatStart':
        opened = true;
        cue();
        if (e.ambush === 'heroSurprised') push(t, { kind: 'banner', tone: 'ambush', text: 'Ambush!', sub: 'They were waiting in the dark.', ms: 1100 });
        else if (e.ambush === 'enemySurprised') push(t, { kind: 'banner', tone: 'ambush', text: 'Caught unaware', sub: 'You strike first.', ms: 1100 });
        t += e.ambush === 'none' ? PACE.introBeat : 700;
        return;

      // ---- a turn ------------------------------------------------------------------------------------------
      case 'turnStart':
        settle();
        if (opened) t += PACE.introHold;
        opened = false;
        turnActor = e.actor;
        push(t, { kind: 'focus', actor: e.actor });
        cue();
        t += PACE.turnLead;
        return;
      case 'tacticMatched':
      case 'commandQueued':
      case 'commandRejected':
      case 'spellFailed':
        cue();
        if (e.type === 'spellFailed') t += PACE.skipped;
        return;
      case 'turnSkipped':
        land();
        cue();
        if (e.reason === 'stun' || e.reason === 'fleeFailed') playAnim(t, e.actor, 'stagger');
        t += PACE.skipped;
        return;

      // ---- actions -----------------------------------------------------------------------------------------
      case 'skillUsed': {
        if (e.anim === 'flee') {
          settle();
          cue();
          playAnim(t, e.actor, 'flee');
          t += 240;
          return;
        }
        const travel = e.anim === 'shoot' ? PACE.shotTravel : e.anim === 'throw' ? PACE.throwTravel : e.anim === 'cast' ? PACE.castTravel : 0;
        action = startAction(e.actor, e.anim, e.targets, e.skillId, travel);
        cue();
        return;
      }
      case 'spellCast':
        action = startAction(e.actor, e.anim, e.targets, e.spellId, PACE.castTravel);
        cue();
        return;
      case 'itemUsed': {
        const thrown = isAttackOn(ctx, e.actor, e.targets) !== undefined;
        action = startAction(e.actor, thrown ? 'throw' : 'use_item', e.targets, e.baseId, thrown ? PACE.throwTravel : 0);
        cue();
        return;
      }
      case 'fleeAttempt':
        cue();
        if (e.success) {
          push(t, { kind: 'move', actor: e.actor, to: 'flee', ms: PACE.flee });
          push(t, { kind: 'anim', actor: e.actor, anim: 'flee' });
        }
        t += PACE.flee;
        return;

      // ---- a blow and what it does -------------------------------------------------------------------------
      case 'hit':
      case 'miss':
      case 'dodge': {
        land();
        if (action) {
          if (action.hits > 0) {
            const beat = action.beats[action.hits];
            t = beat !== undefined ? Math.max(t, beat) : t + PACE.stagger;
          }
          action.hits += 1;
          action.flinched.clear();
        }
        if (e.type === 'dodge') playAnim(t, e.target, 'dodge');
        cue();
        return;
      }
      case 'block':
        land();
        playAnim(t, e.target, 'guard');
        if (action) action.flinched.add(e.target);
        cue();
        return;
      case 'riposte': {
        // `target` answers `actor`'s blow out of turn: its own swing, then the results that follow
        land();
        t += PACE.riposteLead;
        cue();
        const tm = timing(e.target, 'swing_light');
        const end = playAnim(t, e.target, 'swing_light', 'riposte');
        if (action) hold(action.animEnd);
        if (away) away.since = Math.max(away.since, end);
        action = { actor: e.target, melee: false, impactAt: t + tm.duration * (tm.impact ?? 0.45), animEnd: end, landed: false, hits: 0, flinched: new Set(), beats: [] };
        return;
      }
      case 'damage': {
        if (e.source === 'cost') {
          // paid when the action starts, not when it lands
          cue();
          return;
        }
        if (e.source === 'status') {
          cue();
          t += PACE.tick;
          return;
        }
        land();
        const struck = e.source !== 'overflow' && e.amount > 0 && e.actor !== undefined && e.actor !== e.target;
        if (struck && !(action?.flinched.has(e.target) ?? false)) {
          playAnim(t, e.target, e.crit ? 'stagger' : 'hit');
          action?.flinched.add(e.target);
        }
        cue();
        return;
      }
      case 'heal':
        if (e.source === 'status') {
          cue();
          t += PACE.tick;
          return;
        }
        land();
        cue();
        return;
      case 'partDamaged':
      case 'gore':
      case 'statusApplied':
      case 'statusResisted':
      case 'buffApplied':
      case 'gauge':
        land();
        cue();
        return;
      case 'essence':
      case 'itemConsumed':
      case 'log':
      case 'statusTicked':
        // bookkeeping and prose ride with whatever is being shown: no jump to the impact, no time of their own
        cue();
        return;
      case 'wound':
        land();
        cue();
        t += PACE.wound;
        return;
      case 'dismember':
        land();
        if (e.kind === 'gib' && e.intensity >= 3) gibbed.add(e.target);
        cue();
        t += PACE.dismember;
        return;
      case 'stress':
        land();
        cue();
        return;
      case 'resolveTest':
        land();
        cue();
        push(t, { kind: 'banner', tone: 'resolve', text: 'Resolve is tested…', ms: PACE.resolve });
        t += PACE.resolve;
        return;
      case 'affliction':
      case 'virtue': {
        land();
        cue();
        const word = e.type === 'affliction' ? e.affliction : e.virtue;
        push(t, { kind: 'banner', tone: e.type, text: word, ...(e.bark ? { sub: e.bark } : {}), ms: PACE.mindBanner });
        if (e.type === 'affliction') playAnim(t, e.target, 'stagger');
        else playAnim(t, e.target, 'buff');
        t += PACE.mindBanner;
        return;
      }
      case 'heartAttack':
        land();
        cue();
        playAnim(t, e.target, 'stagger');
        t += PACE.heartAttack;
        return;
      case 'deathsDoor':
        land();
        cue();
        if (e.entered && ctx.isHero(e.target)) {
          push(t, { kind: 'banner', tone: 'door', text: "Death's Door", ms: PACE.doorBanner });
          t += PACE.doorBanner * 0.5;
        }
        return;
      case 'deathblowResisted':
        land();
        cue();
        push(t, { kind: 'banner', tone: 'door', text: 'Death refused', sub: `${Math.round(e.chance)}%`, ms: PACE.deathblow });
        t += PACE.deathblow;
        return;
      case 'death': {
        land();
        cue();
        const hero = ctx.isHero(e.target);
        if (!gibbed.has(e.target) && e.cause !== 'expired') {
          const end = playAnim(t + 60, e.target, 'death');
          if (hero) hold(end);
        }
        if (away?.actor === e.target) away = null;
        if (action?.actor === e.target) action = null;
        t += hero ? PACE.heroDeath : PACE.death;
        return;
      }
      case 'corpseConsumed':
        land();
        cue();
        t += PACE.corpse;
        return;
      case 'summon':
        land();
        cue();
        t += PACE.summon;
        return;
      case 'phaseChange': {
        land();
        t += 120;
        cue();
        const end = playAnim(t, e.target, 'transform');
        // one word under the boss bar (the bar itself takes the new name): the change is the show, its prose is in the log
        push(t, { kind: 'banner', tone: 'boss', text: e.form.replace(/[_-]+/g, ' '), ms: PACE.phaseBanner });
        t = Math.max(t + PACE.phase, end);
        return;
      }
      case 'move':
        land();
        cue();
        // the view has the new rank once the event is presented: walk to the new slot
        push(t, { kind: 'move', actor: e.target, to: 'home', ms: PACE.move });
        hold(t + PACE.move);
        return;

      // ---- the end of a turn, the end of a fight -----------------------------------------------------------
      case 'statusExpired':
      case 'buffExpired':
      case 'intent':
      case 'light':
        land();
        cue();
        return;
      case 'xp':
      case 'loot':
      case 'itemWorn': // post-MVP item durability (ADR 0031)
        settle();
        cue();
        return;
      case 'combatEnd': {
        settle();
        t += e.outcome === 'defeat' ? 300 : 200;
        push(t, { kind: 'focus', actor: null });
        cue();
        const ms = e.outcome === 'victory' ? PACE.endVictory : e.outcome === 'defeat' ? PACE.endDefeat : PACE.endFled;
        if (e.outcome === 'victory') push(t, { kind: 'banner', tone: 'victory', text: 'Victory', sub: `${e.result.kills.length} slain · ${e.result.xp} xp`, ms });
        else if (e.outcome === 'defeat') push(t, { kind: 'banner', tone: 'defeat', text: 'You Died', ms });
        else push(t, { kind: 'banner', tone: 'fled', text: 'You slip past', sub: 'No spoils. No glory.', ms });
        t += ms;
        push(t, { kind: 'end', outcome: e.outcome });
        ended = true;
        return;
      }
      default:
        e satisfies never;
    }
  });

  settle();
  if (!ended && turnActor !== null) push(t, { kind: 'focus', actor: null });
  const duration = cues.length === 0 ? 0 : Math.round(t + (ended ? 0 : PACE.gap));
  // stable by time: cues scheduled for the same millisecond keep the order they were made in
  const order = cues.map((c, i) => ({ c, i })).sort((a, b) => a.c.t - b.c.t || a.i - b.i);
  return { cues: order.map((o) => o.c), duration };
}

/** The `event` cues of a timeline, in play order. */
export function eventCues(tl: Timeline): { t: number; event: CombatEvent; index: number }[] {
  const out: { t: number; event: CombatEvent; index: number }[] = [];
  for (const c of tl.cues) if (c.op.kind === 'event') out.push({ t: c.t, event: c.op.event, index: c.op.index });
  return out;
}
