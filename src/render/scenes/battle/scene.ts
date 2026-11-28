/**
 * The battle scene: the fight on the 640×360 stage (docs/ART_DIRECTION.md §4.1, ADR 0009).
 *
 * It owns the actors (sprites, where they stand, their tweens), the room backdrop, the FX system and the combat
 * sounds, and it is the `Stage` of the battle session: the session plays a timeline and tells the scene, cue by
 * cue, what to animate and which event to present. The scene never reads the store to decide anything about the
 * fight; it shows the session's view.
 *
 * A frame: room (static + animated back pieces) → decals, back particles, fog → contact shadows → actors (corpses
 * first, then the back ranks forward) → front particles, gibs → lights (room fixtures, the hero's lantern from the
 * light meter, actor lights, FX flashes) → LightMap → glow, numbers, markers → foreground → palette clamp.
 * Composing costs a few milliseconds, so it happens at most `COMPOSE_FPS` times a second (the bible's lit-frame
 * cadence) or at once on an impact; the other frames present the cached picture (with the shake offset).
 */
import { gameStore } from '../../../app/store';
import { settings } from '../../../app/settings';
import { combatCue, playCues } from '../../../audio/director';
import { hashString } from '../../../core/rng';
import type { CreaturePartId, GoreLevel, StatusId } from '../../../data/ids';
import type { CombatEvent, CombatState, CombatantId, Hero } from '../../../sim/types';
import { FxSystem, fluidFor, fxForCombatEvent, playFx } from '../../fx';
import type { AtJoint, Atmosphere, Descriptor, EventLook } from '../../fx';
import { PixelBuffer } from '../../pixel/buffer';
import { bufferToCanvas, createCanvas, ctx2d, putBuffer } from '../../pixel/canvas';
import { bayer4 } from '../../pixel/dither';
import type { LightMap } from '../../pixel/light';
import { INK, PAL } from '../../pixel/palette';
import { createEnemyActor, createHeroActor, heroLook } from '../../sprites';
import { clearOssuaryFrames } from '../../sprites/ossuary/actors';
import type { ActorAnim, ActorSprite, AnimTiming, PartVisual } from '../../sprites';
import type { Scene, SceneContext } from '../../stage';
import { createBattleBackdrop } from './backdrop-port';
import type { BattleBackdrop } from './backdrop-port';
import { STAGE, slotX, strikeX } from './layout';
import { battle } from './session';
import type { Stage } from './session';
import { SKIP_WORDS, stressSource } from './timeline';
import type { Op } from './timeline';
import { effectiveLight, findCombatant, standing } from './view';
import type { BattleView, ViewCombatant, ViewPart } from './view';

/** Lit frames per second (ART_DIRECTION §7: a scene re-lights at most ~12–15 times a second). */
const COMPOSE_FPS = 15;
const COMPOSE_MS = 1000 / COMPOSE_FPS;
const VANISH_MS = 420;
const DEFAULT_TIMING: AnimTiming = { duration: 700, loop: false, impact: 0.45 };
/** Floating words of art-fx's event mapping that say how a blow went. */
const OUTCOME_WORDS: ReadonlySet<string> = new Set(['MISS', 'DODGE', 'BLOCK', 'PARRY', 'RESIST', 'FIZZLE']);

/** Events whose presentation must be on screen in the very next frame. */
const IMPACT_EVENTS: ReadonlySet<CombatEvent['type']> = new Set<CombatEvent['type']>(['hit', 'damage', 'dismember', 'gore', 'death', 'block', 'dodge', 'miss', 'riposte', 'phaseChange']);

interface StageActor {
  id: CombatantId;
  sprite: ActorSprite;
  side: ViewCombatant['side'];
  hero: boolean;
  x: number;
  y: number;
  tween: { from: number; to: number; t: number; ms: number } | null;
  dead: boolean;
  /** fading out: ms left (corpse eaten, body turned to dust), then removed */
  vanish: number;
  /** start fading at this action-clock time (after the death animation) */
  vanishAt: number;
  /** boss form the sprite shows (combatant.phase + 1) */
  form: number;
}

function partVisual(p: ViewPart): PartVisual {
  if (p.condition === 'severed') return 'severed';
  if (p.condition === 'mangled' || (p.hp <= 0 && !p.vital)) return 'mangled';
  return p.hp <= p.maxHp * 0.5 ? 'hurt' : 'ok';
}

const statusIds = (c: ViewCombatant): StatusId[] => c.statuses.map((s) => s.status);

export interface BattlePerf {
  /** composed (lit) frames measured */
  frames: number;
  /** ms per composed frame: mean, 95th percentile and worst of the last 240 */
  meanMs: number;
  p95Ms: number;
  maxMs: number;
  /** ms per presented frame that only blits the cached picture */
  blitMs: number;
  actors: number;
  particles: number;
  /** mean ms per composed frame by stage: room copy, decals + fog, actors, front FX + lights, light map + glow + clamp, canvas */
  phases: { room: number; back: number; actors: number; front: number; light: number; put: number };
}

export class BattleScene implements Scene, Stage {
  private backdrop: BattleBackdrop | null = null;
  private fx: FxSystem | null = null;
  private readonly actors = new Map<CombatantId, StageActor>();
  private view: BattleView | null = null;
  private hero: Hero | null = null;
  private focus: CombatantId | null = null;
  /** ambient time (flames, idle breathing): always runs */
  private t = 0;
  /** fight time (speed-scaled, frozen by pause and hit-stop) */
  private clock = 0;
  private frame: HTMLCanvasElement | null = null;
  private frameCtx: CanvasRenderingContext2D | null = null;
  private lastCompose = -Infinity;
  private dirty = true;
  private sounds: (() => void)[] = [];
  private readonly statusKeys = new Set<string>();
  private readonly samples: number[] = [];
  private blitMs = 0;
  private readonly phaseMs = [0, 0, 0, 0, 0, 0];
  private phaseFrames = 0;
  private atmosphere: Atmosphere | null = null;
  private gore: GoreLevel = 'full';
  private roomKey = '';
  private atmosphereMeter = -1;

  // ---- Scene -----------------------------------------------------------------------------------------------------

  enter(_ctx: SceneContext): void {
    this.t = 0;
    this.clock = 0;
    this.lastCompose = -Infinity;
    this.dirty = true;
    this.frame = createCanvas(STAGE.w, STAGE.h);
    this.frameCtx = ctx2d(this.frame);
    this.setRoom();
    installDebug(this);
    battle.attach(this);
  }

  /** The room of the fight in the store: its backdrop and a fresh FX system (decals belong to a room). */
  private setRoom(): void {
    const state = gameStore.get();
    const run = state.run;
    const room = run?.room;
    const bossId = room?.combat?.combatants.find((c) => c.tier === 'boss' && c.side === 'enemy')?.defId;
    // the fight knows where it is fought (the same as the run's dungeon and depth in play)
    const where = room?.combat?.context;
    const dungeon = where?.dungeon ?? run?.dungeon ?? 'ossuary';
    const depth = where?.depth ?? run?.depth ?? 1;
    const roomType = bossId ? 'boss' : (where?.roomType ?? room?.type ?? 'combat');
    const s = settings.peek();
    const key = `${run?.id ?? ''}|${dungeon}|${depth}|${room?.nodeId ?? ''}|${roomType}|${room?.variant ?? 0}|${room?.seed ?? 0}|${bossId ?? ''}|${room?.combat?.id ?? ''}|${s.gore}|${s.screenShake}`;
    if (key === this.roomKey && this.backdrop && this.fx) return;
    this.roomKey = key;
    this.backdrop = createBattleBackdrop({
      dungeon,
      roomType,
      variant: room?.variant ?? 0,
      seed: room?.seed ?? 1,
      depth,
      ...(bossId ? { boss: bossId } : {}),
    });
    this.gore = s.gore;
    this.fx = new FxSystem({
      seed: (room?.seed ?? 1) >>> 0,
      gore: s.gore,
      screenShake: s.screenShake,
      floorY: STAGE.floorY,
      ...(this.backdrop.masks ? { masks: this.backdrop.masks } : {}),
    });
    this.statusKeys.clear();
    this.atmosphere = null;
    this.atmosphereMeter = -1;
  }

  exit(): void {
    battle.detach();
    this.silence();
    // frames of the creatures of this fight are of no use to the next room
    clearOssuaryFrames();
    this.actors.clear();
    this.statusKeys.clear();
    this.fx = null;
    this.backdrop = null;
    this.roomKey = '';
    this.frame = null;
    this.frameCtx = null;
    this.view = null;
    this.hero = null;
  }

  update(dtMs: number): void {
    this.t += dtMs;
    const { action, fx: fxDt } = battle.update(dtMs);
    this.clock += action;
    this.fx?.update(fxDt);
    for (const a of this.actors.values()) {
      // whoever is acting follows the fight's clock; whoever stands and breathes keeps breathing through a pause
      const resting = a.sprite.anim === 'idle' || a.sprite.anim === 'dead';
      a.sprite.update(resting ? dtMs : action);
      if (a.tween) {
        a.tween.t += action;
        const k = Math.min(1, a.tween.t / a.tween.ms);
        // ease out: a lunge starts fast and plants
        a.x = Math.round(a.tween.from + (a.tween.to - a.tween.from) * (1 - (1 - k) * (1 - k)));
        if (k >= 1) {
          a.tween = null;
          // arrived: stop walking
          if (a.sprite.anim === 'advance' || a.sprite.anim === 'retreat' || a.sprite.anim === 'walk') a.sprite.play('idle');
        }
      }
      if (a.vanishAt >= 0 && this.clock >= a.vanishAt) {
        a.vanishAt = -1;
        a.vanish = VANISH_MS;
      } else if (a.vanish > 0) {
        a.vanish -= dtMs;
        if (a.vanish <= 0) this.actors.delete(a.id);
      }
    }
  }

  render(g: CanvasRenderingContext2D): void {
    const frame = this.frame;
    if (!frame || !this.backdrop || !this.fx) {
      g.fillStyle = '#050408';
      g.fillRect(0, 0, STAGE.w, STAGE.h);
      return;
    }
    if (this.dirty || this.t - this.lastCompose >= COMPOSE_MS - 0.5) {
      const start = performance.now();
      this.compose();
      const ms = performance.now() - start;
      this.samples.push(ms);
      if (this.samples.length > 240) this.samples.shift();
      this.lastCompose = this.t;
      this.dirty = false;
    }
    const start = performance.now();
    const shake = this.fx.shake;
    if (shake.x !== 0 || shake.y !== 0) {
      g.fillStyle = '#050408';
      g.fillRect(0, 0, STAGE.w, STAGE.h);
    }
    g.drawImage(frame, shake.x, shake.y);
    this.blitMs = this.blitMs * 0.9 + (performance.now() - start) * 0.1;
  }

  // ---- Stage (the session's side) --------------------------------------------------------------------------------

  timing(actor: CombatantId, anim: ActorAnim): AnimTiming {
    return this.actors.get(actor)?.sprite.timing(anim) ?? DEFAULT_TIMING;
  }

  /** The blows of a multi-hit clip (`impact`, `impact2`, `impact3`… of actors that list their marks), in ms. */
  beats(actor: CombatantId, anim: ActorAnim): readonly number[] {
    const sprite = this.actors.get(actor)?.sprite as (ActorSprite & { marks?: (anim: ActorAnim) => Readonly<Record<string, number>> }) | undefined;
    if (!sprite || typeof sprite.marks !== 'function') return [];
    const out: [number, number][] = [];
    for (const [name, ms] of Object.entries(sprite.marks(anim))) {
      const m = /^impact(\d*)$/.exec(name);
      if (m && Number.isFinite(ms)) out.push([m[1] ? Number(m[1]) : 1, ms]);
    }
    return out.sort((a, b) => a[0] - b[0]).map(([, ms]) => ms);
  }

  timeScale(): number {
    return this.fx?.timeScale ?? 1;
  }

  rebuild(view: BattleView, hero: Hero, combat: CombatState): void {
    this.silence();
    this.setRoom();
    this.actors.clear();
    battle.faces.value = {};
    for (const key of this.statusKeys) this.fx?.status(key, null);
    this.statusKeys.clear();
    this.view = view;
    this.hero = hero;
    this.focus = null;
    for (const c of view.combatants) {
      if (!c.alive && !c.corpse && c.kind !== 'hero') continue; // blown apart, eaten or dust: nothing lies there
      const a = this.spawn(c, view);
      if (!c.alive) {
        a.dead = true;
        this.layOut(a, true);
        a.sprite.play('dead');
        // a body that has been lying there has bled out
        this.fx?.mark('pool', a.x, STAGE.floorY + 1, fluidFor(c));
      }
    }
    if (this.fx) this.fx.deathsDoor = !!findCombatant(view, 'hero')?.deathsDoor;
    this.publishHeights();
    // a fight resumed in the middle has been going on: seed nothing else (decals of the past are gone with the save)
    void combat;
    this.dirty = true;
  }

  sync(view: BattleView, hero: Hero): void {
    this.view = view;
    this.hero = hero;
    const heroSide = standing(view, 'hero').length;
    for (const c of view.combatants) {
      let a = this.actors.get(c.id);
      if (!a) {
        if (!c.alive && !c.corpse && c.kind !== 'hero') continue;
        a = this.spawn(c, view);
      }
      if (c.alive) {
        // nobody is acting: everybody stands in their slot
        if (!a.tween) a.x = slotX(c, heroSide);
        this.dress(a, c);
      } else if (!a.dead) {
        this.kill(a, c, true);
      } else if (!c.corpse && c.kind !== 'hero' && a.vanish <= 0 && a.vanishAt < 0) {
        a.vanish = VANISH_MS;
      }
    }
    for (const a of [...this.actors.values()]) if (!findCombatant(view, a.id)) this.actors.delete(a.id);
    if (this.fx) this.fx.deathsDoor = !!findCombatant(view, 'hero')?.deathsDoor;
    this.publishHeights();
  }

  run(op: Op, instant: boolean, view: BattleView, batch: readonly CombatEvent[]): void {
    this.view = view;
    switch (op.kind) {
      case 'focus':
        this.focus = op.actor;
        break;
      case 'anim': {
        const a = this.actors.get(op.actor);
        if (!a || instant) break;
        if (a.dead && op.anim !== 'death') break;
        a.sprite.play(op.anim, op.variant ? { variant: op.variant } : {});
        break;
      }
      case 'move': {
        const a = this.actors.get(op.actor);
        if (!a || a.dead) break;
        const to = this.destination(a, op, view);
        if (instant || op.ms <= 0) {
          a.x = to;
          a.tween = null;
        } else a.tween = { from: a.x, to, t: 0, ms: op.ms };
        break;
      }
      case 'event':
        this.present(op.event, instant, view, batch);
        break;
      case 'banner':
      case 'end':
        break;
      default:
        op satisfies never;
    }
    if (instant) {
      // skipped: nothing that was still to be heard belongs to what is now on screen
      this.silence();
      this.dirty = true;
    }
  }

  // ---- actors ----------------------------------------------------------------------------------------------------

  private spawn(c: ViewCombatant, view: BattleView): StageActor {
    const form = (c.phase ?? -1) + 1;
    const sprite =
      c.kind === 'hero' && this.hero
        ? createHeroActor(heroLook(this.hero))
        : c.defId
          ? createEnemyActor(c.defId, { seed: hashString(c.id), elite: c.tier === 'elite', phase: form, facing: c.side === 'hero' ? 'right' : 'left' })
          : createEnemyActor('skeleton_soldier', { seed: hashString(c.id) });
    const a: StageActor = {
      id: c.id,
      sprite,
      side: c.side,
      hero: c.kind === 'hero',
      x: slotX(c, standing(view, 'hero').length),
      y: STAGE.floorY,
      tween: null,
      dead: false,
      vanish: 0,
      vanishAt: -1,
      form,
    };
    // not everybody breathes in step
    sprite.update(hashString(c.id) % 1200);
    this.dress(a, c);
    this.actors.set(c.id, a);
    return a;
  }

  /** Body, statuses and condition of a sprite from the view. */
  private dress(a: StageActor, c: ViewCombatant): void {
    if (a.hero && this.hero) {
      const look = heroLook(this.hero);
      // limbs lost during the action being shown are in the view before the store's hero is taken over
      const parts = { ...look.parts };
      for (const p of c.parts) if (p.condition === 'severed' && !this.hero.body.prosthetics[p.id as keyof Hero['body']['prosthetics']]) parts[p.id as keyof typeof parts] = 'severed';
      a.sprite.setParts(parts);
      a.sprite.setCondition({ ...look.condition, deathsDoor: c.deathsDoor, bloodied: c.maxHp > 0 ? Math.max(0, 1 - c.hp / c.maxHp) : 0, gore: this.gore });
    } else {
      const parts: Partial<Record<CreaturePartId, PartVisual>> = {};
      for (const p of c.parts) parts[p.id] = partVisual(p);
      a.sprite.setParts(parts);
      a.sprite.setCondition({ bloodied: c.maxHp > 0 ? Math.max(0, 1 - c.hp / c.maxHp) : 0, gore: this.gore });
    }
    a.sprite.setStatuses(statusIds(c));
    a.sprite.setHealth?.(c.maxHp > 0 ? Math.max(0, Math.min(1, c.hp / c.maxHp)) : 0);
  }

  private kill(a: StageActor, c: ViewCombatant, instant: boolean): void {
    a.dead = true;
    a.tween = null;
    this.layOut(a, instant);
    a.sprite.setStatuses([]);
    if (instant) a.sprite.play('dead');
    const stays = c.corpse || c.kind === 'hero';
    if (!stays) {
      if (instant) a.vanish = Math.max(1, a.vanish || VANISH_MS / 2);
      else a.vanishAt = this.clock + a.sprite.timing('death').duration + 250;
    }
  }

  /** The dead do not lie on top of each other: a body falling where one already lies is thrown a step further back. */
  private layOut(a: StageActor, instant: boolean): void {
    if (a.hero) return;
    let crowd = 0;
    for (const other of this.actors.values()) if (other !== a && other.dead && other.vanish <= 0 && Math.abs(other.x - a.x) < 26) crowd += 1;
    if (crowd === 0) return;
    const to = a.x + (a.side === 'enemy' ? 1 : -1) * 24 * crowd;
    if (instant) a.x = to;
    else a.tween = { from: a.x, to, t: 0, ms: 320 };
    a.y = STAGE.floorY - Math.min(4, 2 * crowd);
  }

  private destination(a: StageActor, op: Extract<Op, { kind: 'move' }>, view: BattleView): number {
    const me = findCombatant(view, a.id);
    const heroSide = standing(view, 'hero').length;
    if (op.to === 'flee') return a.side === 'hero' ? -90 : STAGE.w + 90;
    if (op.to === 'strike' && op.target) {
      const target = this.actors.get(op.target);
      if (target) return strikeX(a.side, target.x, me?.size ?? 1);
    }
    return me ? slotX(me, heroSide) : a.x;
  }

  /** What the HUD needs to know about the actors: how tall they stand and what their faces look like. */
  private publishHeights(): void {
    const out: Record<CombatantId, number> = {};
    // a form that towers or crouches says where its head is (`overhead`); else the nominal standing height
    for (const a of this.actors.values()) {
      const over = a.sprite.attach('overhead');
      out[a.id] = over ? Math.max(24, Math.round(-over[1])) : a.sprite.height;
    }
    battle.heights.value = out;
    const known = battle.faces.peek();
    let faces = known;
    for (const a of this.actors.values()) {
      if (known[a.id] || a.dead) continue;
      if (faces === known) faces = { ...known };
      faces[a.id] = { face: this.crop(a, 16, 0), bust: this.crop(a, 24, 3) };
    }
    for (const id of Object.keys(faces)) {
      if (this.actors.has(id)) continue;
      if (faces === known) faces = { ...known };
      delete faces[id];
    }
    if (faces !== known) battle.faces.value = faces;
  }

  /** A square of the actor's current frame around its head (`drop` px lower, for a bust). */
  private crop(a: StageActor, size: number, drop: number): HTMLCanvasElement {
    const f = a.sprite.frame();
    const head = a.sprite.attach('head') ?? [0, -a.sprite.height + 8];
    const cx = Math.round(f.anchor[0] + head[0]);
    const cy = Math.round(f.anchor[1] + head[1]) + drop;
    return bufferToCanvas(f.buf.crop(cx - size / 2, cy - size / 2, size, size));
  }

  // ---- events ----------------------------------------------------------------------------------------------------

  private present(e: CombatEvent, instant: boolean, view: BattleView, batch: readonly CombatEvent[]): void {
    const fx = this.fx;
    // 1. what the event does to the actors, shown or skipped
    switch (e.type) {
      case 'combatStart':
        // what was a chest shows its teeth
        if (!instant) for (const a of this.actors.values()) if (a.sprite.id === 'mimic') a.sprite.play('transform');
        break;
      case 'damage':
      case 'heal': {
        // a swarm thins, a boss shows its wounds
        const c = findCombatant(view, e.target);
        if (c && c.maxHp > 0) this.actors.get(e.target)?.sprite.setHealth?.(Math.max(0, Math.min(1, c.hp / c.maxHp)));
        break;
      }
      case 'partDamaged': {
        const a = this.actors.get(e.target);
        const c = findCombatant(view, e.target);
        const part = c?.parts.find((p) => p.id === e.part);
        if (!a || !c || !part) break;
        if (part.condition === 'severed' && e.previous !== 'severed') this.sever(a, e.part, instant);
        else if (!(a.hero && part.condition === 'ok')) a.sprite.setParts({ [e.part]: partVisual(part) } as Partial<Record<CreaturePartId, PartVisual>>);
        break;
      }
      case 'dismember': {
        const a = this.actors.get(e.target);
        if (!a) break;
        if (instant) this.sever(a, e.part, true);
        // a body blown apart leaves nothing standing
        if (e.kind === 'gib' && e.intensity >= 3) a.vanish = instant ? 1 : 160;
        break;
      }
      case 'death': {
        const a = this.actors.get(e.target);
        const c = findCombatant(view, e.target);
        if (a && c) {
          this.kill(a, c, instant);
          if (instant && c.corpse) fx?.mark('pool', a.x, STAGE.floorY + 1, fluidFor(c));
        }
        if (this.focus === e.target) this.focus = null;
        break;
      }
      case 'corpseConsumed': {
        const a = this.actors.get(e.target);
        if (a) a.vanish = instant ? 1 : VANISH_MS;
        break;
      }
      case 'summon': {
        const c = findCombatant(view, e.combatant.id);
        if (c && !this.actors.has(c.id)) this.spawn(c, view);
        this.publishHeights();
        break;
      }
      case 'statusApplied':
      case 'statusExpired': {
        const a = this.actors.get(e.target);
        const c = findCombatant(view, e.target);
        if (a && c) a.sprite.setStatuses(statusIds(c));
        break;
      }
      case 'deathsDoor': {
        const a = this.actors.get(e.target);
        a?.sprite.setCondition({ deathsDoor: e.entered });
        if (a?.hero && fx) fx.deathsDoor = e.entered;
        break;
      }
      case 'affliction':
      case 'virtue':
        this.actors.get(e.target)?.sprite.setCondition({ mind: e.type === 'affliction' ? 'afflicted' : 'virtuous' });
        break;
      case 'phaseChange': {
        const a = this.actors.get(e.target);
        if (a) a.form = e.phase + 1;
        break;
      }
      case 'combatEnd':
        if (!instant && e.outcome === 'victory') for (const a of this.actors.values()) if (a.side === 'hero' && !a.dead) a.sprite.play('buff');
        break;
      default:
        break;
    }
    if (instant || !fx) return;

    // 2. heard when it is seen
    this.sounds.push(playCues(combatCue(e, view.combatants)));
    if (this.sounds.length > 48) this.sounds.splice(0, this.sounds.length - 48);

    // 3. blood, sparks, numbers
    const look: EventLook = {
      combatants: view.combatants,
      // the action this event belongs to: a named skill's own effect replaces the plain arc, a miss sheds no blood
      batch,
      isHero: (id) => findCombatant(view, id)?.kind === 'hero',
      isSummon: (id) => findCombatant(view, id)?.kind === 'summon',
    };
    for (const d of fxForCombatEvent(e, look)) {
      const at = this.locate(d, view);
      if (!at) continue;
      // the banner under the boss bar names the new form: no second caption over the boss's head
      if (d.op === 'text' && e.type === 'phaseChange') continue;
      // stress names what caused it, under the number (the big captions of a lost turn and of Death's Door say it already)
      if (d.op === 'text' && e.type === 'stress') {
        playFx(fx, d, at);
        const source = stressSource(e, batch, (id) => findCombatant(view, id)?.name ?? '');
        if (e.delta > 0 && source.word !== SKIP_WORDS.fleeFailed && source.word !== "DEATH'S DOOR") fx.caption(source.word, at.x, at.feet - at.height - 15, d.color);
        continue;
      }
      // a lost turn is said in words (not the reason's id), at the size of the numbers
      if (d.op === 'text' && e.type === 'turnSkipped') {
        fx.caption(SKIP_WORDS[e.reason] ?? d.text, at.x, at.feet - at.height - 15, 'bone', true);
        continue;
      }
      // the words that tell how a blow went are read at the size of the numbers, not lost on the bone wall
      if (d.op === 'text' && OUTCOME_WORDS.has(d.text)) fx.caption(d.text, at.x, at.feet - at.height - 15, d.color, true);
      else playFx(fx, d, at);
    }
    if (IMPACT_EVENTS.has(e.type)) this.dirty = true;
  }

  /** Cut a part off a sprite; shown: it flies as a gib. */
  private sever(a: StageActor, part: CreaturePartId, instant: boolean): void {
    const gib = a.sprite.detach(part);
    if (!gib) {
      a.sprite.setParts({ [part]: 'severed' } as Partial<Record<CreaturePartId, PartVisual>>);
      return;
    }
    // it flies away from the blow: the enemy's to the right, the hero's to the left
    if (!instant) this.fx?.detach(gib, a.x, a.y, a.side === 'enemy' ? 1 : -1);
  }

  /** Where an effect happens: the wound, the hand that dealt it, the victim's feet. */
  private locate(d: Descriptor, view: BattleView): AtJoint | undefined {
    const target = this.actors.get(d.target);
    if (!target) return undefined;
    const height = target.sprite.height;
    const chest: readonly [number, number] = target.sprite.attach('chest') ?? [0, -Math.round(height * 0.62)];
    const source = d.actor && d.actor !== d.target ? this.actors.get(d.actor) : undefined;
    const dir: 1 | -1 = source ? (source.x <= target.x ? 1 : -1) : target.side === 'enemy' ? 1 : -1;
    let off = (d.part ? target.sprite.attach(d.part) : undefined) ?? chest;
    // an after-image is the whole figure: it is placed by the feet
    if (d.op === 'ghost' || d.op === 'summon' || d.op === 'explode') off = d.op === 'ghost' ? [0, 0] : [0, -Math.round(height * 0.4)];
    const hand = source ? (source.sprite.attach('weaponTip') ?? source.sprite.attach('muzzle') ?? source.sprite.attach('chest') ?? [0, -54]) : undefined;
    const out: AtJoint = {
      x: target.x + off[0],
      y: target.y + off[1],
      sx: source && hand ? source.x + hand[0] : target.x + chest[0],
      sy: source && hand ? source.y + hand[1] : target.y + chest[1] - 24,
      feet: target.y,
      height,
      dir,
    };
    if (d.op === 'gore' && d.part && (d.kind === 'sever' || d.kind === 'decapitate' || d.kind === 'gib')) {
      const part = d.part;
      out.detach = () => target.sprite.detach(part);
    }
    if (d.op === 'ghost') {
      const f = target.sprite.frame();
      out.afterimage = { buf: f.buf, pivot: f.anchor };
    }
    if (d.op === 'signature') {
      // a named spell / skill / boss beat: every target's joint in order, the caster's figure, where a thrall rises
      const aims: { x: number; y: number; feet: number }[] = [];
      for (const id of d.targets) {
        const a = this.actors.get(id);
        if (!a) continue;
        const c = a.sprite.attach('chest') ?? [0, -Math.round(a.sprite.height * 0.62)];
        aims.push({ x: a.x + c[0], y: a.y + c[1], feet: a.y });
      }
      if (aims.length > 0) out.targets = aims;
      const caster = source ?? target;
      const pose = caster.sprite.frame();
      out.actorImage = { buf: pose.buf, pivot: pose.anchor };
      out.subjectPose = () => {
        const f = target.sprite.frame();
        return { part: { buf: f.buf, pivot: f.anchor }, x: target.x, feet: target.y };
      };
      out.summonX = slotX({ side: 'hero', rank: 1, size: 1 }, Math.max(2, standing(view, 'hero').length));
    }
    return out;
  }

  private silence(): void {
    for (const cancel of this.sounds) cancel();
    this.sounds = [];
  }

  // ---- the picture -----------------------------------------------------------------------------------------------

  /** the light value the last frame was lit by (debug hook) */
  litBy = 100;

  private compose(): void {
    const backdrop = this.backdrop;
    const fx = this.fx;
    const ctx = this.frameCtx;
    if (!backdrop || !fx || !ctx) return;
    const view = this.view;
    // the room is lit by the light the fight is fought in: the torch plus what the hero carries (a lantern)
    const meter = Math.round(view ? effectiveLight(view) : (gameStore.get().run?.light ?? 100));
    this.litBy = meter;
    const t0 = performance.now();
    const frame = backdrop.begin(this.t, meter);
    const g = frame.g;
    const t1 = performance.now();

    // draw order: the lying and the fading first, then the back ranks forward, the one who acts on top
    const order = [...this.actors.values()].sort((p, q) => this.depth(p) - this.depth(q));

    this.air(backdrop, fx, meter, order);
    this.statusLoops(fx, view);
    // shadows under the blood: a pool at somebody's feet stays red
    for (const a of order) if (!a.dead && a.vanish <= 0) contactShadow(g, a.x + (a.side === 'hero' ? 2 : -2), a.y, a.sprite.ranks === 2 ? 34 : a.hero ? 22 : 17);
    fx.drawBack(g);
    const t2 = performance.now();
    for (const a of order) {
      // a figure fading out (a corpse eaten, a body turned to dust) or dissolving into shadow (umbral step)
      const opacity = a.vanish > 0 ? Math.max(0, Math.min(1, a.vanish / VANISH_MS)) : a.dead ? 1 : fx.actorOpacity(a.x, a.y);
      if (opacity < 1) {
        const f = a.sprite.frame();
        g.blitDithered(f.buf, Math.round(a.x - f.anchor[0]), Math.round(a.y - f.anchor[1]), opacity);
      } else a.sprite.draw(g, a.x, a.y, { emissive: frame.emissive, occlusion: frame.occ });
    }
    const t3 = performance.now();
    fx.drawFront(g);

    for (const a of order) {
      if (a.dead) continue;
      if (a.hero) {
        // the hero's own light follows the light meter (ART_DIRECTION §7), held where the lantern hangs
        const p = a.sprite.attach('offhand') ?? a.sprite.attach('chest') ?? [8, -40];
        backdrop.addHeroLight(frame, a.x + p[0], a.y + p[1]);
      } else for (const l of a.sprite.lights(a.x, a.y)) frame.lights.push(l);
    }
    fx.appendLights(frame.lights);
    const t4 = performance.now();

    const out = backdrop.finish(frame, (lit: PixelBuffer, _lm: LightMap) => {
      fx.drawGlow(lit);
      this.marker(lit);
    });
    const t5 = performance.now();
    putBuffer(ctx, out);
    const t6 = performance.now();
    const p = this.phaseMs;
    p[0]! += t1 - t0;
    p[1]! += t2 - t1;
    p[2]! += t3 - t2;
    p[3]! += t4 - t3;
    p[4]! += t5 - t4;
    p[5]! += t6 - t5;
    this.phaseFrames += 1;
  }

  private depth(a: StageActor): number {
    if (a.dead || a.vanish > 0) return -1000 + a.x * 0.001;
    if (a.id === this.focus || a.tween) return 1000;
    // further from the middle of the stage = further back in its line
    return a.side === 'hero' ? a.x : STAGE.w - a.x;
  }

  /** Fixtures for smoke and sparks, the fog parting around whoever stands on the stage. */
  private air(backdrop: BattleBackdrop, fx: FxSystem, meter: number, order: readonly StageActor[]): void {
    if (!this.atmosphere || this.atmosphereMeter !== meter) {
      this.atmosphereMeter = meter;
      this.atmosphere = {
        fixtures: backdrop.fixtures(meter),
        floorY: STAGE.floorY,
        seed: 81,
        fixturesLitByRoom: backdrop.lightsFixtures,
        wallFootY: STAGE.wallFootY,
        fogDensity: backdrop.drawsFog ? 0 : 1,
      };
    }
    this.atmosphere.actorXs = order.filter((a) => !a.dead).map((a) => a.x);
    fx.atmosphere = this.atmosphere;
  }

  /** Status loops (flames, frost, drips) ride on their actors. */
  private statusLoops(fx: FxSystem, view: BattleView | null): void {
    const live = new Set<string>();
    if (view) {
      for (const c of view.combatants) {
        if (!c.alive) continue;
        const a = this.actors.get(c.id);
        if (!a) continue;
        for (const s of c.statuses) {
          const key = `${c.id}:${s.status}`;
          live.add(key);
          fx.status(key, s.status, a.x, a.y, a.sprite.height);
        }
      }
    }
    for (const key of this.statusKeys) if (!live.has(key)) fx.status(key, null);
    this.statusKeys.clear();
    for (const key of live) this.statusKeys.add(key);
  }

  /** Whose turn it is: a small gold chevron over the head, bobbing on the beat. */
  private marker(g: PixelBuffer): void {
    const a = this.focus ? this.actors.get(this.focus) : undefined;
    if (!a || a.dead) return;
    const x = a.x;
    const y = a.y - a.sprite.height - 9 + (Math.floor(this.t / 260) % 2);
    const gold = PAL.gold[6] as number;
    const dim = PAL.gold[4] as number;
    for (let i = 0; i < 4; i++) {
      const w = 3 - i;
      for (let dx = -w - 1; dx <= w + 1; dx++) g.set(x + dx, y + i, INK);
      g.set(x, y + i + 1, INK);
      for (let dx = -w; dx <= w; dx++) g.set(x + dx, y + i, i === 0 ? gold : dim);
    }
    for (let dx = -4; dx <= 4; dx++) g.set(x + dx, y - 1, INK);
  }

  // ---- measurements ----------------------------------------------------------------------------------------------

  perf(): BattlePerf {
    const sorted = [...this.samples].sort((a, b) => a - b);
    const n = sorted.length;
    const sum = sorted.reduce((s, v) => s + v, 0);
    return {
      frames: n,
      meanMs: n ? sum / n : 0,
      p95Ms: n ? (sorted[Math.min(n - 1, Math.floor(n * 0.95))] as number) : 0,
      maxMs: n ? (sorted[n - 1] as number) : 0,
      blitMs: this.blitMs,
      actors: this.actors.size,
      particles: this.fx?.particleCount ?? 0,
      phases: {
        room: this.phaseMs[0]! / Math.max(1, this.phaseFrames),
        back: this.phaseMs[1]! / Math.max(1, this.phaseFrames),
        actors: this.phaseMs[2]! / Math.max(1, this.phaseFrames),
        front: this.phaseMs[3]! / Math.max(1, this.phaseFrames),
        light: this.phaseMs[4]! / Math.max(1, this.phaseFrames),
        put: this.phaseMs[5]! / Math.max(1, this.phaseFrames),
      },
    };
  }

  /** Compose `n` frames in a row and time them (tools; does not move the fight). */
  bench(n = 60): BattlePerf {
    this.samples.length = 0;
    this.phaseMs.fill(0);
    this.phaseFrames = 0;
    for (let i = 0; i < n; i++) {
      const start = performance.now();
      this.t += COMPOSE_MS;
      this.compose();
      this.samples.push(performance.now() - start);
    }
    return this.perf();
  }
}

/** Dithered contact shadow under a standing actor. */
function contactShadow(g: PixelBuffer, cx: number, cy: number, w: number): void {
  for (let y = -3; y <= 3; y++) {
    for (let x = -w; x <= w; x++) {
      const d = (x / w) ** 2 + (y / 3) ** 2;
      if (d < 1 && 1 - d > bayer4(cx + x, cy + y) * 0.8) g.set(cx + x, cy + y, INK);
    }
  }
}

// ---- debug hook ----------------------------------------------------------------------------------------------------

/** `window.__dsBattle`: what tools and e2e scenarios need beyond the DOM (timing marks, measurements). */
export interface BattleDebug {
  /** presented state of the fight */
  state(): { active: boolean; busy: boolean; paused: boolean; speed: number; turn: number; outcome: string | null; lastGore: string; log: number; /** the light the stage was last lit by */ litBy: number };
  /** pause `ms` of fight time after the next event of `type` is presented */
  pauseAfter(type: CombatEvent['type'], ms?: number): void;
  perf(): BattlePerf;
  bench(frames?: number): BattlePerf;
}

function installDebug(scene: BattleScene): void {
  if (typeof window === 'undefined') return;
  const hook: BattleDebug = {
    state: () => ({
      active: battle.active,
      busy: battle.busy.peek(),
      paused: battle.paused.peek(),
      speed: battle.speed.peek(),
      turn: battle.view.peek()?.turn ?? 0,
      outcome: battle.outcome.peek(),
      lastGore: battle.lastGore.peek(),
      log: battle.log.peek().length,
      litBy: scene.litBy,
    }),
    pauseAfter: (type, ms) => battle.pauseAfter(type, ms),
    perf: () => scene.perf(),
    bench: (frames) => scene.bench(frames),
  };
  (window as unknown as { __dsBattle?: BattleDebug }).__dsBattle = hook;
}
