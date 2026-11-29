/**
 * The battle session: the one object between the sim's fight and its presentation.
 *
 *   store (sim state, one action ahead)  ──events──▶  timeline ──▶ presenter ──▶ stage (scene: actors, FX, sound)
 *                                                                        └──▶ view / log / banners (signals → HUD)
 *
 * - It asks for the next action only when nothing is playing, nothing is queued, the fight is not paused and the
 *   battle screen is showing. It never decides anything: commands go to the sim, which answers with events.
 * - The HUD reads the PRESENTED fight from the signals below (`view`, `log`, `banner`, `rule`…), and the fight
 *   at rest from `snapshot` for sim queries (flee chance, turn order, spell requirements).
 * - Speed (1× / 2× / 4×) scales the clock of everything that is acting; pause stops that clock; `skip()` runs
 *   the rest of the current action at once.
 *
 * The scene registers itself as the `Stage` and calls `update(dt)` once per fixed step.
 */
import { signal } from '@preact/signals';
import { appEvents, game, reportError } from '../../../app/game';
import { route } from '../../../app/router';
import { settings } from '../../../app/settings';
import { gameStore } from '../../../app/store';
import type { CombatSpeed } from '../../../data/ids';
import * as simCombat from '../../../sim/combat';
import { fleeChance, previewTurnOrder } from '../../../sim/combat';
import type { CombatCommand, CombatEvent, CombatEventType, CombatOutcome, CombatState, CombatantId, GameState, Hero, LogTone } from '../../../sim/types';
import type { ActorAnim, AnimTiming } from '../../sprites/types';
import { advanceFight, commandFight } from './driver';
import { Presenter } from './presenter';
import { ESCALATION_WARN_TURNS, buildTimeline, stressLine, stressSource } from './timeline';
import type { BannerTone, Op, TimelineContext } from './timeline';
import { applyEvent, findCombatant, viewOf } from './view';
import type { BattleView } from './view';

export interface LogLine {
  id: number;
  text: string;
  tone: LogTone | 'system';
  turn: number;
  /** a line of account under the prose ("Stress +6: the dark."), set a little apart */
  tally?: boolean;
}

export interface Banner {
  id: number;
  tone: BannerTone;
  text: string;
  sub?: string;
}

/** Which tactic rule decided the hero's last action (index −1 = the fallback). */
export interface RuleFired {
  index: number;
  ruleId: string | null;
  turn: number;
}

/** The fight at rest, as last synchronised with the store: what sim queries may be asked about. */
export interface Snapshot {
  hero: Hero;
  combat: CombatState;
}

/** What the scene does for the session. */
export interface Stage {
  /** timing of an actor's animation (for planning a timeline) */
  timing(actor: CombatantId, anim: ActorAnim): AnimTiming;
  /** ms to each blow of a multi-hit animation, where the actor's clip marks them */
  beats?(actor: CombatantId, anim: ActorAnim): readonly number[];
  /** carry out a cue; for `event` cues the view has already been moved forward. `batch`: the action it belongs to */
  run(op: Op, instant: boolean, view: BattleView, batch: readonly CombatEvent[]): void;
  /** build / rebuild every actor from a view at rest (entering, resuming, a loaded state) */
  rebuild(view: BattleView, hero: Hero, combat: CombatState): void;
  /** bring actors in line with a view at rest without replaying anything (after every action) */
  sync(view: BattleView, hero: Hero): void;
  /** 0 while an impact freezes the action (hit-stop), else 1 */
  timeScale(): number;
}

interface Batch {
  events: CombatEvent[];
  /** the game state right after these events were resolved */
  after: GameState;
}

const LOG_LIMIT = 200;
const NO_EVENTS: readonly CombatEvent[] = [];
/** between the last cue of a fight and leaving the screen */
const LEAVE_DELAY_MS = 150;
const ESCALATION_BANNER_MS = 1800;


/**
 * "The dark loses patience" (ruling R5): from the hero's `startsAtTurn`-th own turn every blow of either side lands
 * harder by `damageBonus` (0.3 = +30%) and the creatures no longer heal. `heroTurn` is the hero's turn in progress or next.
 */
export interface Escalation {
  active: boolean;
  damageBonus: number;
  startsAtTurn: number;
  heroTurn: number;
  regenStopped: boolean;
}

/** The sim's own answer, where sim/combat gives one (`escalation(state)`); null in a sim without the rule. */
function simEscalation(combat: CombatState): Escalation | null {
  const read = (simCombat as { escalation?: (state: CombatState) => Escalation }).escalation;
  return typeof read === 'function' ? read(combat) : null;
}

const COMMAND_TYPES: ReadonlySet<CombatEventType> = new Set<CombatEventType>(['commandQueued', 'commandRejected']);
/** Animations that are a hireling DOING something (not flinching, walking or dying). */
const COMPANY_ACTS: ReadonlySet<string> = new Set(['swing_light', 'swing_heavy', 'thrust', 'stab', 'shoot', 'throw', 'cast', 'guard', 'bite', 'claw', 'slam', 'breath', 'shriek', 'buff', 'use_item']);
/** A hireling's stress gain is worth a log line from this many points on. */
const COMPANY_STRESS_SAID = 5;

export class BattleSession {
  /** the fight as presented; null when there is none */
  readonly view = signal<BattleView | null>(null);
  readonly snapshot = signal<Snapshot | null>(null);
  readonly log = signal<LogLine[]>([]);
  readonly banner = signal<Banner | null>(null);
  readonly rule = signal<RuleFired | null>(null);
  readonly speed = signal<CombatSpeed>(1);
  readonly paused = signal(false);
  /** an action is being played */
  readonly busy = signal(false);
  /** next actors in ATB order, at rest */
  readonly order = signal<CombatantId[]>([]);
  readonly fleeChance = signal(0);
  /** how far the fight has escalated (R5), at rest; null when the sim has no such rule */
  readonly escalation = signal<Escalation | null>(null);
  /** where the escalation is read from: the sim; a test may put its own reader here */
  readEscalation: (combat: CombatState) => Escalation | null = simEscalation;
  /** commands waiting for the hero's turn */
  readonly queue = signal<CombatCommand[]>([]);
  readonly outcome = signal<CombatOutcome | null>(null);
  /** standing height of each combatant's sprite (for the plates) */
  readonly heights = signal<Record<CombatantId, number>>({});
  /** head crops of the actors, 16 × 16 (turn order, plates) and 24 × 24 (the hero's portrait): read-only canvases */
  readonly faces = signal<Record<CombatantId, { face: HTMLCanvasElement; bust: HTMLCanvasElement }>>({});
  /**
   * Stacks and charges as presented, by item id (`itemConsumed.stackLeft`, `spellCast.chargesLeft`): the belt and
   * the scroll slots count down when the vial is drunk on screen, not when the sim resolved it. Emptied at rest.
   */
  readonly spent = signal<Record<string, number>>({});
  /** last gore event presented, `turn:kind:target` (tests) */
  readonly lastGore = signal('');
  /**
   * post-MVP hirelings (ADR 0030): what the company's plates animate, as counters per hireling that only go up —
   * `act` (it struck, shot, tended: the plate lunges), `hurt` (a blow landed on it: the plate shakes), `mend` (it
   * was healed). A plate re-runs its animation when its counter changes. Skipped actions count nothing.
   */
  readonly companyFx = signal<Record<CombatantId, { act: number; hurt: number; mend: number }>>({});

  private stage: Stage | null = null;
  private readonly presenter: Presenter;
  private batches: Batch[] = [];
  private current: Batch | null = null;
  private working: BattleView | null = null;
  private unsubscribe: (() => void)[] = [];
  private ids = 1;
  private bannerLeft = 0;
  private finished = false;
  private left = false;
  private leaveIn = 0;
  private autoPause: { type: CombatEventType; ms: number } | null = null;
  private pauseIn = -1;
  private viewDirty = false;

  constructor() {
    this.presenter = new Presenter({ run: (op, instant) => this.run(op, instant) });
  }

  // ---- life cycle ------------------------------------------------------------------------------------------------

  /** The scene entered: show the fight in the store (a fresh one, or one resumed from a save). */
  attach(stage: Stage): void {
    this.detach();
    this.stage = stage;
    this.unsubscribe = [
      appEvents.on('combat', (events) => this.receive(events)),
      // a state loaded while the battle is on screen (debug hook, import) is another fight: start over
      appEvents.on('loaded', () => this.reset()),
    ];
    this.speed.value = settings.peek().combatSpeed;
    this.reset();
  }

  detach(): void {
    for (const off of this.unsubscribe) off();
    this.unsubscribe = [];
    this.presenter.clear();
    this.stage = null;
    this.batches = [];
    this.current = null;
    this.working = null;
    this.view.value = null;
    this.snapshot.value = null;
    this.banner.value = null;
    this.busy.value = false;
  }

  /** Throw away what is being shown and rebuild from the store. */
  reset(): void {
    this.presenter.clear();
    this.batches = [];
    this.current = null;
    this.finished = false;
    this.left = false;
    this.leaveIn = 0;
    this.bannerLeft = 0;
    this.pauseIn = -1;
    this.autoPause = null;
    this.banner.value = null;
    this.rule.value = null;
    this.busy.value = false;
    this.paused.value = false;
    this.outcome.value = null;
    this.spent.value = {};
    this.lastGore.value = '';
    this.companyFx.value = {};
    this.log.value = [];
    this.escalation.value = null;
    const state = gameStore.get();
    const combat = state.run?.room?.combat ?? null;
    const hero = state.hero;
    if (!combat || !hero) {
      this.working = null;
      this.view.value = null;
      this.snapshot.value = null;
      this.order.value = [];
      this.queue.value = [];
      return;
    }
    this.working = viewOf(combat, hero);
    this.rest(state);
    this.stage?.rebuild(this.working, hero, combat);
    if (combat.started) {
      // a fight picked up in the middle (a save, a loaded state) waits for the player to look at it first
      this.say('The fight goes on.', 'system');
      this.paused.value = true;
    }
  }

  /** A fight is on the stage. */
  get active(): boolean {
    return this.working !== null;
  }

  // ---- the clock -------------------------------------------------------------------------------------------------

  /**
   * One fixed step. Returns how far the fight's clocks moved: `fx` for particles (keeps running through a
   * hit-stop), `action` for actors and the timeline (frozen by it). Both are 0 while paused or covered.
   */
  update(dtMs: number): { action: number; fx: number } {
    const stage = this.stage;
    if (!stage || !this.working) return { action: 0, fx: 0 };
    const showing = route.peek().screen === 'battle';
    if (this.paused.peek() || !showing) return { action: 0, fx: 0 };
    const fx = dtMs * this.speed.peek();
    const action = fx * stage.timeScale();

    if (this.bannerLeft > 0) {
      this.bannerLeft -= action;
      if (this.bannerLeft <= 0) this.banner.value = null;
    }
    if (this.presenter.busy) {
      if (this.presenter.advance(action)) this.settle();
    } else if (this.batches.length > 0) {
      this.play();
    } else if (this.finished) {
      this.leaveIn -= action;
      if (this.leaveIn <= 0) this.leave();
    } else {
      this.request();
    }
    if (this.pauseIn >= 0) {
      this.pauseIn -= action;
      if (this.pauseIn < 0) this.paused.value = true;
    }
    this.flush();
    return { action, fx };
  }

  private flush(): void {
    if (!this.viewDirty || !this.working) return;
    this.viewDirty = false;
    // a new object so signal readers re-render; the combatants are shared with the working view (read-only for them)
    this.view.value = { ...this.working, combatants: [...this.working.combatants] };
  }

  /** Ask the sim for the next action (its events come back through `receive`). */
  private request(): void {
    const state = gameStore.get();
    if (!state.run?.room?.combat || !state.hero) {
      // the fight is gone from the state (ended elsewhere): nothing more to show
      this.finished = true;
      this.leaveIn = 0;
      return;
    }
    try {
      advanceFight();
    } catch (error) {
      // a sim error must not be retried sixty times a second: report it once and stop the fight where it is
      reportError(error);
      this.paused.value = true;
      return;
    }
    if (this.batches.length > 0) this.play();
    else {
      // nothing happened: the fight was already over (a state loaded after its last blow)
      this.finished = true;
      this.leaveIn = 0;
    }
  }

  /** Events resolved by the sim (ours, or anybody's: the tactics editor, a script). */
  private receive(events: CombatEvent[]): void {
    if (!this.working || events.length === 0) return;
    const after = gameStore.get();
    // orders are the sim's, not a thing to animate: the HUD shows what is waiting right now
    this.queue.value = [...(after.run?.room?.combat?.queue ?? [])];
    if (events.every((e) => COMMAND_TYPES.has(e.type))) {
      for (const e of events) this.noteCommand(e);
      return;
    }
    this.batches.push({ events, after });
  }

  private play(): void {
    const batch = this.batches.shift();
    const stage = this.stage;
    const view = this.working;
    if (!batch || !stage || !view) return;
    this.current = batch;
    const ctx: TimelineContext = {
      timing: (actor, anim) => stage.timing(actor, anim),
      beats: (actor, anim) => stage.beats?.(actor, anim) ?? [],
      side: (id) => {
        const known = findCombatant(view, id);
        if (known) return known.side;
        for (const e of batch.events) if (e.type === 'summon' && e.combatant.id === id) return e.combatant.side;
        return undefined;
      },
      isHero: (id) => findCombatant(view, id)?.kind === 'hero',
      name: (id) => findCombatant(view, id)?.name ?? '',
    };
    this.busy.value = true;
    this.presenter.load(buildTimeline(batch.events, ctx));
    if (!this.presenter.busy) this.settle();
  }

  /** A timeline is over: the view is replaced by the state it was heading for. */
  private settle(): void {
    const batch = this.current;
    this.current = null;
    if (batch) this.rest(batch.after);
    this.busy.value = this.batches.length > 0;
    this.viewDirty = true;
  }

  /**
   * Take a state at rest: view, snapshot, turn order, flee chance, queue.
   *
   * `state` is the game right after the action just shown. Orders given WHILE it was shown (a belt item queued
   * during the animation, an order withdrawn, new tactics) are in the store, not in that snapshot — and when
   * nothing else is waiting to be shown, the store is the same fight plus exactly those orders. So the live
   * state is taken whenever the presentation has caught up with it; the queue is always the live one.
   */
  private rest(state: GameState): void {
    if (this.finished) return; // after the last blow the store has moved on: keep what was shown
    const live = gameStore.get();
    const liveCombat = live.run?.room?.combat ?? null;
    const shown = state.run?.room?.combat ?? null;
    const caughtUp = this.batches.length === 0 && !!liveCombat && !!shown && liveCombat.id === shown.id && liveCombat.turn === shown.turn;
    const base = caughtUp ? live : state;
    const combat = base.run?.room?.combat ?? null;
    const hero = base.hero;
    if (!combat || !hero) return;
    const active = this.working?.active ?? null;
    this.working = viewOf(combat, hero);
    this.working.active = this.batches.length > 0 ? active : null;
    this.snapshot.value = { hero, combat };
    if (Object.keys(this.spent.peek()).length > 0) this.spent.value = {};
    this.order.value = previewTurnOrder(combat, 8);
    this.fleeChance.value = fleeChance(combat, hero);
    const before = this.escalation.peek();
    const now = combat.outcome ? before : this.readEscalation(combat);
    this.escalation.value = now;
    // the countdown begins: said once in the log, in plain words and with its unit
    if (now && before && !now.active) {
      const left = now.startsAtTurn - now.heroTurn;
      const was = before.startsAtTurn - before.heroTurn;
      if (left >= 1 && left <= ESCALATION_WARN_TURNS && was > ESCALATION_WARN_TURNS) {
        this.say(`The dark grows restless. In ${left} of your turns every blow will land harder, yours and theirs.`, 'system');
      }
    }
    // the turn the dark loses patience: said once, when it is seen to begin (not when a fight is picked up later)
    if (now?.active && before && !before.active) {
      this.banner.value = { id: this.ids++, tone: 'dark', text: 'The dark loses patience', sub: 'Every blow lands harder. Their wounds stop closing.' };
      this.bannerLeft = ESCALATION_BANNER_MS;
    }
    this.queue.value = [...(liveCombat?.queue ?? combat.queue)];
    this.outcome.value = combat.outcome;
    this.stage?.sync(this.working, hero);
    this.viewDirty = true;
    this.flush();
  }

  private leave(): void {
    if (this.left) return;
    this.left = true;
    game.finishBattle();
  }

  // ---- cues ------------------------------------------------------------------------------------------------------

  private run(op: Op, instant: boolean): void {
    const view = this.working;
    if (!view) return;
    switch (op.kind) {
      case 'event':
        applyEvent(view, op.event);
        this.viewDirty = true;
        this.note(op.event, instant);
        break;
      case 'focus':
        view.active = op.actor;
        this.viewDirty = true;
        break;
      case 'banner':
        if (!instant || op.tone === 'victory' || op.tone === 'defeat' || op.tone === 'fled') {
          const banner: Banner = { id: this.ids++, tone: op.tone, text: op.text };
          if (op.sub) banner.sub = op.sub;
          this.banner.value = banner;
          this.bannerLeft = op.ms;
        }
        break;
      case 'end':
        this.finished = true;
        this.leaveIn = LEAVE_DELAY_MS;
        this.outcome.value = op.outcome;
        break;
      case 'anim':
        // a hireling's own action: its plate lunges (the stage has no figure of it)
        if (!instant && COMPANY_ACTS.has(op.anim) && findCombatant(view, op.actor)?.kind === 'hireling') this.companyBeat(op.actor, 'act');
        break;
      case 'move':
        break;
      default:
        op satisfies never;
    }
    this.stage?.run(op, instant, view, this.current?.events ?? NO_EVENTS);
  }

  /** The session's own share of presenting an event: the log, the rule line, test marks. */
  private note(e: CombatEvent, instant: boolean): void {
    switch (e.type) {
      case 'log':
        this.say(e.text, e.tone);
        break;
      case 'stress':
        // what is breaking the hero, where the player reads: every gain of stress with its amount and source
        if (e.delta > 0 && this.working && findCombatant(this.working, e.target)?.kind === 'hero') {
          const view = this.working;
          this.say(stressLine(e, stressSource(e, this.current?.events ?? NO_EVENTS, (id) => findCombatant(view, id)?.name ?? '')), 'stress', true);
        } else if (e.delta >= COMPANY_STRESS_SAID && this.working) {
          // the company's nerves too, when it is more than a twitch
          const view = this.working;
          const who = findCombatant(view, e.target);
          if (who?.kind === 'hireling') this.say(`${who.name}: stress +${Math.round(e.delta)} (${stressSource(e, this.current?.events ?? NO_EVENTS, (id) => findCombatant(view, id)?.name ?? '').phrase}), now ${Math.round(e.stress)}.`, 'stress', true);
        }
        break;
      case 'damage':
        if (!instant && e.amount > 0 && e.source !== 'cost' && this.working && findCombatant(this.working, e.target)?.kind === 'hireling') this.companyBeat(e.target, 'hurt');
        break;
      case 'heal':
        if (!instant && e.amount > 0 && this.working && findCombatant(this.working, e.target)?.kind === 'hireling') this.companyBeat(e.target, 'mend');
        break;
      case 'tacticMatched':
        this.rule.value = { index: e.index, ruleId: e.ruleId, turn: this.working?.turn ?? 0 };
        break;
      case 'dismember':
        this.lastGore.value = `${this.working?.turn ?? 0}:${e.kind}:${e.target}`;
        break;
      case 'itemConsumed':
        this.spent.value = { ...this.spent.peek(), [e.itemId]: e.stackLeft };
        break;
      case 'spellCast':
        if (e.chargesLeft !== undefined) this.spent.value = { ...this.spent.peek(), [e.itemId]: e.chargesLeft };
        break;
      case 'commandRejected':
      case 'commandQueued':
        this.noteCommand(e);
        break;
      default:
        break;
    }
    if (!instant && this.autoPause && this.autoPause.type === e.type) {
      this.pauseIn = this.autoPause.ms;
      this.autoPause = null;
    }
  }

  private companyBeat(id: CombatantId, what: 'act' | 'hurt' | 'mend'): void {
    const all = this.companyFx.peek();
    const now = all[id] ?? { act: 0, hurt: 0, mend: 0 };
    this.companyFx.value = { ...all, [id]: { ...now, [what]: now[what] + 1 } };
  }

  private noteCommand(e: CombatEvent): void {
    if (e.type === 'commandRejected') this.say(`Not now: ${describeCommand(e.command)} (${e.reason.replace(/_/g, ' ')}).`, 'system');
    else if (e.type === 'commandQueued' && e.command.kind === 'cancel') this.say('Orders withdrawn.', 'system');
  }

  private say(text: string, tone: LogLine['tone'], tally = false): void {
    const line: LogLine = { id: this.ids++, text, tone, turn: this.working?.turn ?? 0 };
    if (tally) line.tally = true;
    const all = this.log.peek();
    this.log.value = all.length >= LOG_LIMIT ? [...all.slice(all.length - LOG_LIMIT + 1), line] : [...all, line];
  }

  // ---- the player ------------------------------------------------------------------------------------------------

  setSpeed(speed: CombatSpeed): void {
    this.speed.value = speed;
  }

  setPaused(paused: boolean): void {
    this.pauseIn = -1;
    this.paused.value = paused;
  }

  togglePause(): void {
    this.setPaused(!this.paused.peek());
  }

  /** Finish the action being shown right now (works while paused too). */
  skip(): boolean {
    if (!this.presenter.busy) return false;
    this.presenter.skip();
    this.settle();
    this.flush();
    return true;
  }

  /** Queue a command for the hero's next turn. Returns false when the sim refused it. */
  command(cmd: CombatCommand): boolean {
    if (!this.working || this.finished) return false;
    const events = commandFight(cmd);
    // no answer at all: the fight is already gone from the store (its last blow is still playing)
    if (events.length === 0) return false;
    // new tactics are in force at once: what the HUD says about rules must follow
    if (!this.presenter.busy && this.batches.length === 0) this.rest(gameStore.get());
    return !events.some((e) => e.type === 'commandRejected');
  }

  /** Tests: pause `ms` of fight time after the next event of this type is presented. */
  pauseAfter(type: CombatEventType, ms = 0): void {
    this.autoPause = { type, ms: Math.max(0, ms) };
  }
}

function describeCommand(cmd: CombatCommand): string {
  switch (cmd.kind) {
    case 'flee':
      return 'flee';
    case 'useBeltItem':
      return `belt slot ${cmd.slot + 1}`;
    case 'castScroll':
      return `scroll ${cmd.slot + 1}`;
    case 'setTactics':
      return 'new tactics';
    case 'cancel':
      return 'cancel';
  }
}

/** The session of the battle on screen. */
export const battle = new BattleSession();
