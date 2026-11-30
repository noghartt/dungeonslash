/**
 * The battle scene in first person (ADR 0025, docs/explore/first-person/STYLE.md §6): the fight seen through the
 * hunter's eyes. The hero never moves; the four enemy ranks stand at four distances down the hall, fanned so all
 * read at once (`layout.ts`); the hero is present as hands, weapon and light.
 *
 * It owns the enemy billboards (where they stand, their poses and wounds), the hero's clips, the gore world of the
 * room, the combat effects and the combat sounds, and it is the `Stage` of the battle session: the session plays a
 * timeline and tells the scene, cue by cue, what to animate and which event to present. The scene never reads the
 * store to decide anything about the fight; it shows the session's view.
 *
 * A frame: the place staged for the light the fight is fought in (fixtures by light band) → the hero's light in
 * the colour of what is carried → contact shadows and enemy billboards (pose + wounds from the presented
 * combatant) → gore (droplets, gibs, the decals on floor and walls) → effects (sparks, bolts, their lights) →
 * the renderer core (walls, floor, billboards, world light, fog, palette clamp) → hands and weapon → turn marker,
 * numbers and words → the dark at the edges, the mind's hold, the pulse of a blow taken. Composing costs 10–20 ms,
 * so it happens at most `COMPOSE_FPS` times a second (the bible's lit-frame cadence) or at once on an impact; the
 * other frames present the cached picture (with the shake offset).
 */
import { gameStore } from '../../../app/store';
import { settings } from '../../../app/settings';
import { combatCue, playCues } from '../../../audio/director';
import { hashString } from '../../../core/rng';
import type { GoreLevel, StatusId } from '../../../data/ids';
import type { CombatEvent, CombatState, CombatantId, Hero } from '../../../sim/types';
import { fxForCombatEvent } from '../../fx';
import type { EventLook } from '../../fx';
import { PixelBuffer } from '../../pixel/buffer';
import { bufferToCanvas } from '../../pixel/canvas';
import { INK, PAL, type RampName } from '../../pixel/palette';
import { ahead, isSolid, project, type FpCamera } from '../../fp/core';
import { GoreWorld, type BloodKind } from '../../fp/fx';
import { drawDamageNumber, type DamageKind } from '../../fp/hud/battle';
import { inkText, shadowBand, textWidth } from '../../fp/hud/widgets';
import type { Stage as FpStage } from '../../fp/scenes/kit';
import type { FpSprite } from '../../fp/types';
import { createHeroActor, heroLook } from '../../sprites';
import type { ActorAnim, AnimTiming } from '../../sprites';
import type { Scene, SceneContext } from '../../stage';
import { enemyBlood, enemyCentred, enemyClip, enemyDistance, enemyFace, enemyGib, enemyHeight, enemyPoseOf, enemyPxPerUnit, enemySprite, partAnchor, type EnemyBody, type EnemyPose } from '../fp/actors';
import { HERO_STATUS_AURAS, applyMind, artVersion, drawV2Screen, edgePulse, mindOf, mindSway, RAISE_LIGHT, raiseLightAt, raisesLight, sceneLook, v2ScreenDrawn, v2ScreenRole, type MindMoment, type ViewRect } from '../fp/common';
import { EffectLayer, SPELL_RELEASE_MS, blockEffect, deathEffect, dodgeEffect, healEffect, hitEffect, spellEffect, statusEffect, type EffectSpec, type World } from '../fp/effects';
import { COMPOSE_MS, GAME_H, GAME_HORIZON, GAME_W, gameFrame } from '../fp/frame';
import { addHeroLight, clipRuns, drawHeroView, heroAction, heroAnimClip, heroClip, heroLookOf, heroView, viewPoint, type HeroClip, type HeroLook, type PlayingClip } from '../fp/hero';
import { poolDecal } from '../fp/gore';
import { standActor } from '../fp/staging';
import { placeAmbient, placeFog, placeKey, placeMap, placeOf, stagePlace, type PlaceSpec } from '../fp/place';
import { hirelingFaces } from '../fp/company';
import { COMPANY_SPOT, STAGE, STRIKE_DIST, companyFloatSpot, heightOnScreen, slotSpot } from './layout';
import { battle } from './session';
import type { Stage } from './session';
import { SKIP_WORDS, stressSource } from './timeline';
import type { Op } from './timeline';
import { companyRowsOf, effectiveLight, findCombatant, isStaged } from './view';
import type { BattleView, ViewCombatant } from './view';

const VANISH_MS = 420;
/** How long a hireling's action holds the stage (they are plates, not figures: no clip gives a length). */
const COMPANY_ACT_MS = 520;
const SLOT_MS = 260;
const HURT_MS = 380;
const NUMBER_MS = 1100;
/** Floating words of art-fx's event mapping that say how a blow went. */
const OUTCOME_WORDS: ReadonlySet<string> = new Set(['MISS', 'DODGE', 'BLOCK', 'PARRY', 'RESIST', 'FIZZLE']);
/** Events whose presentation must be on screen in the very next frame. */
const IMPACT_EVENTS: ReadonlySet<CombatEvent['type']> = new Set<CombatEvent['type']>(['hit', 'damage', 'dismember', 'gore', 'death', 'block', 'dodge', 'miss', 'riposte', 'phaseChange']);
const LOOPING: ReadonlySet<string> = new Set(['idle', 'walk', 'advance', 'retreat', 'dead']);
const RELEASED: ReadonlySet<string> = new Set(['shoot', 'throw', 'cast', 'breath']);

interface Tween {
  fromD: number;
  fromL: number;
  toD: number;
  toL: number;
  t: number;
  ms: number;
}

/** What a fight shows of the frame: between the top strip and the deck (assets v2: the borders are fitted to it). */
const BATTLE_VIEW: ViewRect = { x: 0, y: STAGE.hudTop, w: GAME_W, h: STAGE.hudBottom - STAGE.hudTop };

interface FpActor {
  id: CombatantId;
  defId: string | undefined;
  side: ViewCombatant['side'];
  rank: number;
  size: 1 | 2;
  /** boss form the billboard shows (the combatant's `form`) */
  form: string | undefined;
  /** phase of its idle (each breathes in its own time); the paint itself is shared (ENEMY_PAINT_SEED) */
  seed: number;
  /** where it stands now: cells ahead of the camera and to its right */
  dist: number;
  lane: number;
  tween: Tween | null;
  pose: EnemyPose;
  /** fight-clock time the pose began */
  poseAt: number;
  dead: boolean;
  /** fading out: ms left (corpse eaten, body turned to dust), then removed */
  vanish: number;
  /** start fading at this fight-clock time (after the death animation) */
  vanishAt: number;
  /** running away into the dark */
  fleeing: boolean;
}

interface Floater {
  x: number;
  y: number;
  /** a damage number … */
  value?: number;
  kind?: DamageKind;
  /** … or a word */
  text?: string;
  color?: number;
  big?: boolean;
  /** ambient time it popped */
  born: number;
}

const DAMAGE_KIND: Record<string, DamageKind> = { slash: 'slash', pierce: 'pierce', blunt: 'blunt', fire: 'fire', frost: 'frost', shock: 'shock', holy: 'holy', occult: 'occult', blight: 'blight', bleed: 'bleed', stress: 'stress' };

function bodyOf(c: ViewCombatant): EnemyBody {
  return { parts: c.parts, ...(c.eyes ? { eyes: c.eyes } : {}), statuses: c.statuses, hp: c.hp, maxHp: c.maxHp };
}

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
  /** mean ms per composed frame by stage: place staging, gore + effects, enemy billboards, hands + numbers + screen passes, the renderer core, canvas */
  phases: { room: number; back: number; actors: number; front: number; light: number; put: number };
  /** the renderer core's own split of the LAST composed frame (ms) and what it drew: where `phases.light` goes */
  core?: { world: number; sprites: number; light: number; compose: number; lights: number; spritesDrawn: number };
}

export class BattleScene implements Scene, Stage {
  private readonly actors = new Map<CombatantId, FpActor>();
  private view: BattleView | null = null;
  private hero: Hero | null = null;
  private look: HeroLook | null = null;
  private focus: CombatantId | null = null;
  /** ambient time (flames, idle breathing, numbers): always runs */
  private t = 0;
  /** fight time (speed-scaled, frozen by pause and hit-stop) */
  private clock = 0;
  /** gore time (speed-scaled, runs through a hit-stop) */
  private goreT = 0;
  private lastCompose = -Infinity;
  private dirty = true;
  private sounds: (() => void)[] = [];
  private readonly samples: number[] = [];
  private blitMs = 0;
  private readonly phaseMs = [0, 0, 0, 0, 0, 0];
  private phaseFrames = 0;
  private gore: GoreWorld | null = null;
  private goreLevel: GoreLevel = 'full';
  private readonly effects = new EffectLayer();
  private floaters: Floater[] = [];
  private place: PlaceSpec | null = null;
  private roomKey = '';
  /** the hero's clip in progress */
  /** the hero's clip; `gesture`: the light raised to look (not an action: it is held and lowered again) */
  private clip: { clip: HeroClip; at: number; gesture?: boolean } | null = null;
  /** the hero steps in to strike / back: 0..1 */
  private lunge = 0;
  private lungeTween: { from: number; to: number; t: number; ms: number } | null = null;
  private heroDead = false;
  private heroFled = 0;
  private hurtAt = -Infinity;
  private healAt = -Infinity;
  private hitStopUntil = 0;
  private shake = { until: 0, amp: 0 };
  private camera: FpCamera | null = null;
  /** screen point the hero's view model released its last spell / shot from */
  private release: { sx: number; sy: number } | null = null;
  /** moments of the mind the fight presented (stingers), newest last */
  private moments: MindMoment[] = [];
  private serial = 1;
  /** spells whose sequence already began with the cast gesture */
  private readonly spellsBegun = new WeakSet<CombatEvent>();

  // ---- Scene -----------------------------------------------------------------------------------------------------

  enter(_ctx: SceneContext): void {
    this.t = 0;
    this.clock = 0;
    this.goreT = 0;
    this.lastCompose = -Infinity;
    this.dirty = true;
    this.setRoom();
    installDebug(this);
    battle.attach(this);
  }

  /** The room of the fight in the store: its place and a fresh gore world (decals belong to a room). */
  private setRoom(): void {
    const state = gameStore.get();
    const run = state.run;
    const room = run?.room;
    const s = settings.peek();
    const place: PlaceSpec = { ...placeOf(state, 'combat'), lane: true };
    // while a fight runs the place does not change with the room's bookkeeping (cleared, opened…)
    const key = `${run?.id ?? ''}|${place.dungeon}|${place.depth}|${room?.nodeId ?? ''}|${place.roomType}|${place.variant}|${place.seed}|${place.boss ?? ''}|${room?.combat?.id ?? ''}|${s.gore}`;
    if (key === this.roomKey && this.place && this.gore) return;
    this.roomKey = key;
    this.place = place;
    this.goreLevel = s.gore;
    this.effects.gore = s.gore;
    const map = placeMap(place);
    this.gore = new GoreWorld({ w: map.w, h: map.h }, (cx, cy) => isSolid(map, cx, cy), map.wallHeight, (place.seed ^ 0x51ed) >>> 0, { setting: s.gore });
    this.goreT = 0;
    this.effects.clear();
    this.floaters = [];
    this.moments = [];
    this.release = null;
  }

  exit(): void {
    battle.detach();
    this.silence();
    this.actors.clear();
    this.effects.clear();
    this.floaters = [];
    this.gore = null;
    this.place = null;
    this.roomKey = '';
    this.view = null;
    this.hero = null;
    this.look = null;
    this.clip = null;
    this.camera = null;
  }

  update(dtMs: number): void {
    this.t += dtMs;
    const { action, fx: fxDt } = battle.update(dtMs);
    this.clock += action;
    this.goreT += fxDt;
    if (this.lungeTween) {
      const w = this.lungeTween;
      w.t += action;
      const k = Math.min(1, w.t / w.ms);
      this.lunge = w.from + (w.to - w.from) * (1 - (1 - k) * (1 - k));
      if (k >= 1) this.lungeTween = null;
    }
    if (this.heroFled > 0 && this.heroFled < 1) this.heroFled = Math.min(1, this.heroFled + action / 520);
    for (const a of this.actors.values()) {
      if (a.tween) {
        a.tween.t += action;
        const k = Math.min(1, a.tween.t / a.tween.ms);
        // ease out: a lunge starts fast and plants
        const e = 1 - (1 - k) * (1 - k);
        a.dist = a.tween.fromD + (a.tween.toD - a.tween.fromD) * e;
        a.lane = a.tween.fromL + (a.tween.toL - a.tween.fromL) * e;
        if (k >= 1) a.tween = null;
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
    const frame = gameFrame();
    if (!this.place || !this.gore) {
      g.fillStyle = '#050408';
      g.fillRect(0, 0, GAME_W, GAME_H);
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
    let dx = 0;
    let dy = 0;
    if (this.t < this.shake.until) {
      const k = Math.floor(this.t / 34) % 4;
      const a = this.shake.amp;
      dx = k === 0 ? a : k === 2 ? -a : 0;
      dy = k === 1 ? Math.ceil(a / 2) : k === 3 ? -Math.floor(a / 2) : 0;
    }
    frame.present(g, dx, dy);
    this.blitMs = this.blitMs * 0.9 + (performance.now() - start) * 0.1;
  }

  // ---- Stage (the session's side) --------------------------------------------------------------------------------

  timing(actor: CombatantId, anim: ActorAnim): AnimTiming {
    if (LOOPING.has(anim)) return { duration: 1000, loop: true };
    const c = this.view ? findCombatant(this.view, actor) : undefined;
    // a hireling has no figure on the stage (ADR 0030): its action is a beat of fixed length, told by its plate
    if (c?.kind === 'hireling') return { duration: COMPANY_ACT_MS, loop: false, impact: 0.45, ...(RELEASED.has(anim) ? { release: 0.45 } : {}) };
    const isHero = c ? c.kind === 'hero' : !this.actors.has(actor);
    if (isHero) {
      const clip = this.look ? heroClip(this.look, heroAction(anim)) : { ms: 600, impactMs: 250 };
      const ms = clip.ms > 0 ? clip.ms : 600;
      const mark = clip.impactMs > 0 ? clip.impactMs / ms : 0.45;
      return { duration: ms, loop: false, impact: mark, ...(RELEASED.has(anim) ? { release: mark } : {}) };
    }
    const a = this.actors.get(actor);
    // the art of the rank the actor stands in times the clip (a v2 sheet, or the legacy billboard: fp/actors)
    const clip = enemyClip(a?.defId, enemyPoseOf(anim), a?.form, a?.rank);
    const mark = clip.ms > 0 && clip.impactMs > 0 ? clip.impactMs / clip.ms : 0.45;
    return { duration: clip.ms || 700, loop: false, impact: mark, ...(RELEASED.has(anim) ? { release: mark } : {}) };
  }

  timeScale(): number {
    return this.t < this.hitStopUntil ? 0 : 1;
  }

  rebuild(view: BattleView, hero: Hero, combat: CombatState): void {
    this.silence();
    this.setRoom();
    this.actors.clear();
    battle.faces.value = {};
    this.view = view;
    this.hero = hero;
    this.focus = null;
    this.clip = null;
    this.lunge = 0;
    this.lungeTween = null;
    this.heroFled = 0;
    this.takeHero(view, hero);
    // a fight that begins in the dark: the hero lifts their light at what comes out of it
    if (view.turn === 0 && this.look && raisesLight(effectiveLight(view), this.look.ap.light)) {
      const raise = heroAnimClip(this.look, 'raise_light');
      if (raise) this.clip = { clip: raise, at: this.clock, gesture: true };
    }
    for (const c of view.combatants) {
      if (!isStaged(c)) continue;
      if (!c.alive && !c.corpse) continue; // blown apart, eaten or dust: nothing lies there
      const a = this.spawn(c);
      if (!c.alive) {
        a.dead = true;
        a.pose = 'dead';
        // a body that has been lying there has bled out
        this.pool(a, c, 500);
      }
    }
    this.publish(view);
    // a fight resumed in the middle has been going on: seed nothing else (decals of the past are gone with the save)
    void combat;
    this.dirty = true;
  }

  sync(view: BattleView, hero: Hero): void {
    this.view = view;
    this.hero = hero;
    this.takeHero(view, hero);
    for (const c of view.combatants) {
      if (!isStaged(c)) continue;
      let a = this.actors.get(c.id);
      if (!a) {
        if (!c.alive && !c.corpse) continue;
        a = this.spawn(c);
      }
      a.rank = c.rank;
      a.form = c.form;
      if (c.alive) {
        // nobody is acting: everybody stands in their slot
        const home = this.home(a);
        if (!a.tween && (Math.abs(a.dist - home.dist) > 0.01 || Math.abs(a.lane - home.lane) > 0.01)) a.tween = { fromD: a.dist, fromL: a.lane, toD: home.dist, toL: home.lane, t: 0, ms: SLOT_MS };
        if (!a.tween && a.pose !== 'idle' && this.clock - a.poseAt > enemyClip(a.defId, a.pose, a.form, a.rank).ms) this.pose(a, 'idle');
      } else if (!a.dead) {
        this.kill(a, c, true);
      } else if (!c.corpse && a.vanish <= 0 && a.vanishAt < 0) {
        a.vanish = VANISH_MS;
      }
    }
    for (const a of [...this.actors.values()]) if (!findCombatant(view, a.id)) this.actors.delete(a.id);
    this.publish(view);
  }

  run(op: Op, instant: boolean, view: BattleView, batch: readonly CombatEvent[]): void {
    this.view = view;
    switch (op.kind) {
      case 'focus':
        this.focus = op.actor;
        break;
      case 'anim': {
        if (instant) break;
        const c = findCombatant(view, op.actor);
        // a cast gesture begins its spell: the sign gathers in the hand while the hand moves, and leaves it at the
        // clip's release (the fx sequence releases SPELL_RELEASE_MS in)
        if (op.anim === 'cast') {
          const spell = batch.find((e) => e.type === 'spellCast' && e.actor === op.actor && !this.spellsBegun.has(e));
          if (spell?.type === 'spellCast') {
            const tm = this.timing(op.actor, 'cast');
            this.castSpell(spell, view, this.clock + tm.duration * (tm.release ?? tm.impact ?? 0.5) - SPELL_RELEASE_MS);
          }
        }
        if (c?.kind === 'hero') {
          if (this.heroDead && op.anim !== 'death') break;
          if (LOOPING.has(op.anim)) break;
          // what exactly is done rides on the action's events: the skill and @mech's limb-cliff hint on `skillUsed`
          // (kick, headbutt, bite, stump_bash, punch, off_hand + the limb), the spell, the item
          const look = this.look;
          if (look) this.clip = { clip: heroClip(look, heroAction(op.anim, batch, op.actor)), at: this.clock };
          if (op.anim === 'hit' || op.anim === 'stagger') this.hurtAt = this.t;
          break;
        }
        const a = this.actors.get(op.actor);
        if (!a) break;
        if (a.dead && op.anim !== 'death') break;
        if (op.anim === 'advance' || op.anim === 'retreat' || op.anim === 'walk') break;
        this.pose(a, enemyPoseOf(op.anim));
        break;
      }
      case 'move': {
        const c = findCombatant(view, op.actor);
        if (c?.kind === 'hero') {
          // the hero steps in and back: the view leans; flight: the picture falls away
          const to = op.to === 'strike' ? 1 : 0;
          if (op.to === 'flee') this.heroFled = instant ? 1 : 0.001;
          else if (instant || op.ms <= 0) {
            this.lunge = to;
            this.lungeTween = null;
          } else this.lungeTween = { from: this.lunge, to, t: 0, ms: op.ms };
          break;
        }
        const a = this.actors.get(op.actor);
        if (!a || a.dead) break;
        const home = this.home(a);
        const to =
          op.to === 'strike'
            ? // a blow at the hero is struck from right in front of the eye; at an ally, from beside it
              op.target && findCombatant(view, op.target)?.kind !== 'hero'
              ? { dist: 1.35, lane: -0.5 }
              : { dist: Math.min(home.dist, STRIKE_DIST + (a.size === 2 ? 0.55 : 0)), lane: home.lane * 0.42 }
            : op.to === 'flee'
              ? { dist: home.dist + 5, lane: home.lane }
              : home;
        if (op.to === 'flee') a.fleeing = true;
        if (instant || op.ms <= 0) {
          a.dist = to.dist;
          a.lane = to.lane;
          a.tween = null;
        } else a.tween = { fromD: a.dist, fromL: a.lane, toD: to.dist, toL: to.lane, t: 0, ms: op.ms };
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

  /** The hero's hands, weapon and light follow the store's hero and the limbs as the fight presents them. */
  private takeHero(view: BattleView, hero: Hero): void {
    const me = view.combatants.find((c) => c.kind === 'hero');
    const look = heroLookOf(hero, { ...(me ? { parts: me.parts, statuses: me.statuses.map((x) => x.status), buffs: me.buffs } : {}), light: effectiveLight(view) });
    if (look.key !== this.look?.key) this.look = look;
    this.heroDead = !!me && !me.alive;
  }

  private home(a: FpActor): { dist: number; lane: number } {
    const spot = slotSpot(a, a.side === 'enemy' && enemyCentred(a.defId, a.rank, a.form));
    // a billboard authored for its own distance (a boss that fills the frame) stands exactly there
    return a.side === 'enemy' && (a.size === 2 || spot.lane === 0) ? { dist: Math.max(spot.dist === 0 ? 2 : enemyDistance(a.defId, a.rank, a.form), 1), lane: spot.lane } : spot;
  }

  private spawn(c: ViewCombatant): FpActor {
    const form = c.form;
    const a: FpActor = {
      id: c.id,
      defId: c.defId,
      side: c.side,
      rank: c.rank,
      size: c.size,
      form,
      seed: hashString(c.id) % 997,
      dist: 0,
      lane: 0,
      tween: null,
      pose: 'idle',
      poseAt: this.clock,
      dead: false,
      vanish: 0,
      vanishAt: -1,
      fleeing: false,
    };
    const home = this.home(a);
    a.dist = home.dist;
    a.lane = home.lane;
    this.actors.set(c.id, a);
    return a;
  }

  private pose(a: FpActor, pose: EnemyPose): void {
    a.pose = pose;
    a.poseAt = this.clock;
    this.dirty = true;
  }

  private kill(a: FpActor, c: ViewCombatant, instant: boolean): void {
    a.dead = true;
    a.tween = null;
    const home = this.home(a);
    // the dead do not lie on top of each other: a body falling where one already lies is thrown a step further back
    let crowd = 0;
    for (const other of this.actors.values()) if (other !== a && other.dead && other.vanish <= 0 && Math.abs(other.dist - home.dist) < 0.3 && Math.abs(other.lane - home.lane) < 0.3) crowd += 1;
    a.dist = home.dist + 0.28 * crowd;
    a.lane = home.lane + 0.12 * crowd;
    if (instant) {
      a.pose = 'dead';
      a.poseAt = this.clock;
    } else this.pose(a, 'dying');
    if (!c.corpse) {
      if (instant) a.vanish = Math.max(1, a.vanish || VANISH_MS / 2);
      else a.vanishAt = this.clock + enemyClip(a.defId, 'dying', a.form, a.rank).ms + 250;
    }
  }

  private camPoint(a: FpActor): { x: number; y: number } {
    const cam = this.camera ?? ({ x: 0, y: 0, angle: 0 } as FpCamera);
    return ahead(cam, a.dist, a.lane);
  }

  /** Blood under a body. */
  private pool(a: FpActor, c: ViewCombatant, amount: number): void {
    const gore = this.gore;
    if (!gore) return;
    this.ensureCamera();
    const p = this.camPoint(a);
    const kind = enemyBlood(c.defId, c.tags, c.form);
    poolDecal(gore, this.goreLevel, this.goreT, { x: p.x, y: p.y + 0.05, material: kind === 'undead' ? 'ichor' : 'blood', amount, durationMs: 1400 });
  }

  private ensureCamera(): void {
    if (!this.camera && this.place) this.camera = stagePlace(this.place, 50, 0).camera;
  }

  /** What the HUD needs to know about the actors: where their heads are on screen and what their faces look like. */
  private publish(view: BattleView): void {
    this.ensureCamera();
    const cam = this.camera;
    const out: Record<CombatantId, number> = {};
    if (cam) {
      for (const a of this.actors.values()) {
        const home = this.home(a);
        const p = ahead(cam, home.dist, home.lane);
        const head = project(p.x, p.y, enemyHeight(a.defId, a.form, a.rank), cam);
        if (head) out[a.id] = heightOnScreen(head.sy);
      }
    }
    battle.heights.value = out;
    const known = battle.faces.peek();
    let faces = known;
    for (const c of view.combatants) {
      if (known[c.id]) continue;
      const a = this.actors.get(c.id);
      if (isStaged(c) && (!a || a.dead)) continue;
      try {
        const made =
          c.kind === 'hero' ? this.heroFaces() : c.kind === 'hireling' ? (c.classId ? hirelingFaces(c.classId) : null) : { face: bufferToCanvas(enemyFace(c.defId, 16, a?.form)), bust: bufferToCanvas(enemyFace(c.defId, 24, a?.form)) };
        if (!made) continue;
        if (faces === known) faces = { ...known };
        faces[c.id] = made;
      } catch {
        /* a face chip is decoration: the HUD falls back to its own mark */
      }
    }
    for (const id of Object.keys(faces)) {
      if (findCombatant(view, id)) continue;
      if (faces === known) faces = { ...known };
      delete faces[id];
    }
    if (faces !== known) battle.faces.value = faces;
  }

  /** The hero's portrait chips: the paper doll of the side view (gear, wounds), which the first person cannot show. */
  private heroFaces(): { face: HTMLCanvasElement; bust: HTMLCanvasElement } | null {
    if (!this.hero) return null;
    const sprite = createHeroActor(heroLook(this.hero));
    const f = sprite.frame();
    const head = sprite.attach('head') ?? [0, -sprite.height + 8];
    const crop = (size: number, drop: number): HTMLCanvasElement => {
      const cx = Math.round(f.anchor[0] + head[0]);
      const cy = Math.round(f.anchor[1] + head[1]) + drop;
      return bufferToCanvas(f.buf.crop(cx - size / 2, cy - size / 2, size, size));
    };
    return { face: crop(16, 0), bust: crop(24, 3) };
  }

  // ---- events ----------------------------------------------------------------------------------------------------

  /** World point of a combatant's body part (the hero: just in front of the eye). */
  private partPoint(view: BattleView, id: CombatantId, partId?: string): { x: number; y: number; z: number; height: number } | null {
    this.ensureCamera();
    const cam = this.camera;
    if (!cam) return null;
    const c = findCombatant(view, id);
    if (!c || c.kind === 'hero') {
      const p = ahead(cam, 0.45, 0.05);
      return { x: p.x, y: p.y, z: 0.42, height: 0.85 };
    }
    if (c.kind === 'hireling') {
      // beside the hero, just out of sight at the left: what is done to them shows at the edge of the view
      const p = ahead(cam, COMPANY_SPOT.dist, COMPANY_SPOT.lane);
      return { x: p.x, y: p.y, z: COMPANY_SPOT.z, height: 0.9 };
    }
    const a = this.actors.get(id);
    if (!a) return null;
    const height = enemyHeight(a.defId, a.form, a.rank);
    const anchor = partAnchor(a.defId, a.rank, partId, a.form);
    const p = ahead(cam, a.dist - 0.03, a.lane + anchor.right);
    return { x: p.x, y: p.y, z: anchor.up, height };
  }

  private screenOf(p: { x: number; y: number; z: number }): { x: number; y: number } | null {
    const cam = this.camera;
    const s = cam ? project(p.x, p.y, p.z, cam) : null;
    return s ? { x: Math.round(s.sx), y: Math.round(s.sy) } : null;
  }

  /** Where numbers and words for a combatant pop: over the wound, or (the hero) low in the middle of the view. */
  private floatAt(view: BattleView, id: CombatantId, partId?: string): { x: number; y: number } | null {
    const c = findCombatant(view, id);
    if (!c) return null;
    if (c.kind === 'hero') return { x: Math.round(GAME_W / 2), y: STAGE.hudBottom - 46 };
    // the company's numbers pop beside their plates
    if (c.kind === 'hireling') {
      const row = companyRowsOf(view).find((r) => r.id === id);
      return row ? companyFloatSpot(row) : null;
    }
    const p = this.partPoint(view, id, partId);
    const s = p ? this.screenOf(p) : null;
    if (!s) return null;
    return { x: Math.max(20, Math.min(GAME_W - 20, s.x)), y: Math.max(STAGE.hudTop + 26, Math.min(STAGE.hudBottom - 12, s.y)) };
  }

  private float(f: Omit<Floater, 'born'>): void {
    // numbers that pop in the same place at the same moment step aside instead of overprinting
    let y = f.y;
    for (const o of this.floaters) if (this.t - o.born < 320 && Math.abs(o.x - f.x) < 40 && Math.abs(o.y - y) < 14) y -= o.big || f.big ? 16 : 12;
    this.floaters.push({ ...f, y, born: this.t });
    if (this.floaters.length > 24) this.floaters.splice(0, this.floaters.length - 24);
  }

  private effect(e: Omit<EffectSpec, 't0'>): void {
    this.effects.add({ ...e, t0: this.clock });
  }

  private impact(ms: number, amp: number): void {
    this.hitStopUntil = Math.max(this.hitStopUntil, this.t + ms);
    if (settings.peek().screenShake && amp > 0) this.shake = { until: this.t + 160 + ms, amp };
  }

  private present(e: CombatEvent, instant: boolean, view: BattleView, batch: readonly CombatEvent[]): void {
    // 1. what the event does to the actors, shown or skipped
    switch (e.type) {
      case 'death': {
        const a = this.actors.get(e.target);
        const c = findCombatant(view, e.target);
        if (a && c) {
          this.kill(a, c, instant);
          if (c.corpse) this.pool(a, c, instant ? 500 : 800);
        }
        if (c?.kind === 'hero') {
          this.heroDead = true;
          if (!instant && this.look && this.clip?.clip.anim !== 'death') this.clip = { clip: heroClip(this.look, { kind: 'death' }), at: this.clock };
        }
        if (this.focus === e.target) this.focus = null;
        break;
      }
      case 'dismember': {
        const a = this.actors.get(e.target);
        // a BODY blown apart leaves nothing standing (a limb blown off leaves the rest)
        if (a && e.kind === 'gib' && e.intensity >= 3 && (e.role === 'torso' || e.role === 'mass')) a.vanish = instant ? 1 : 160;
        break;
      }
      case 'partDamaged': {
        // a limb of the hero ruined in this very action: the hand that held the weapon lets go now
        if (findCombatant(view, e.target)?.kind === 'hero' && this.hero) this.takeHero(view, this.hero);
        break;
      }
      case 'corpseConsumed': {
        const a = this.actors.get(e.target);
        if (a) a.vanish = instant ? 1 : VANISH_MS;
        break;
      }
      case 'affliction':
      case 'virtue':
      case 'heartAttack':
      case 'resolveTest':
      case 'deathsDoor':
      case 'stress': {
        // moments of the mind: the picture itself answers (fp/fx/mind stingers)
        if (instant || findCombatant(view, e.target)?.kind !== 'hero') break;
        const kind: MindMoment['kind'] | null =
          e.type === 'affliction' ? 'affliction' : e.type === 'virtue' ? 'virtue' : e.type === 'heartAttack' ? 'heart_attack' : e.type === 'resolveTest' ? 'resolve_test' : e.type === 'deathsDoor' ? (e.entered ? 'deaths_door' : null) : e.delta >= 12 ? 'stress_spike' : null;
        if (kind) {
          this.moments.push({ kind, at: this.t });
          if (this.moments.length > 6) this.moments.shift();
        }
        break;
      }
      case 'summon': {
        const c = findCombatant(view, e.combatant.id);
        if (c && c.kind !== 'hero' && !this.actors.has(c.id)) this.spawn(c);
        this.publish(view);
        break;
      }
      case 'move': {
        const a = this.actors.get(e.target);
        if (a) {
          a.rank = e.to;
          const home = this.home(a);
          if (instant) {
            a.dist = home.dist;
            a.lane = home.lane;
            a.tween = null;
          } else a.tween = { fromD: a.dist, fromL: a.lane, toD: home.dist, toL: home.lane, t: 0, ms: SLOT_MS };
        }
        this.publish(view);
        break;
      }
      case 'phaseChange': {
        const a = this.actors.get(e.target);
        if (a) {
          a.form = e.form;
          const home = this.home(a);
          a.dist = home.dist;
          a.lane = home.lane;
        }
        this.publish(view);
        break;
      }
      default:
        break;
    }
    if (instant) return;

    // 2. heard when it is seen
    this.sounds.push(playCues(combatCue(e, view.combatants)));
    if (this.sounds.length > 48) this.sounds.splice(0, this.sounds.length - 48);

    // 3. blood, sparks, bolts
    this.show(e, view, batch);

    // 4. numbers and words (art-fx's event mapping decides what is said and in which colour)
    const look: EventLook = {
      combatants: view.combatants,
      batch,
      isHero: (id) => findCombatant(view, id)?.kind === 'hero',
      isSummon: (id) => findCombatant(view, id)?.kind === 'summon',
    };
    for (const d of fxForCombatEvent(e, look)) {
      if (d.op !== 'text') continue;
      // the banner under the boss bar names the new form: no second caption over the boss's head
      if (e.type === 'phaseChange') continue;
      const at = this.floatAt(view, d.target, d.part);
      if (!at) continue;
      // words are read against dark stone: the ramp's light end
      const ramp = PAL[d.color as RampName] ?? PAL.bone;
      const color = d.color === 'stone' ? PAL.bone[5]! : ramp[Math.max(0, ramp.length - 2)]!;
      if (e.type === 'damage') {
        const kind: DamageKind = e.crit ? 'crit' : e.source === 'status' && e.damageType === 'slash' ? 'bleed' : (DAMAGE_KIND[e.damageType] ?? 'slash');
        this.float({ ...at, value: e.amount, kind, big: e.crit });
      } else if (e.type === 'heal') this.float({ ...at, value: e.amount, kind: 'heal' });
      else if (e.type === 'stress') {
        // one line: how much, and what did it ("+6 DREAD"); the big captions of a lost turn and Death's Door say theirs
        const source = stressSource(e, batch, (id) => findCombatant(view, id)?.name ?? '');
        const named = e.delta > 0 && source.word !== SKIP_WORDS.fleeFailed && source.word !== "DEATH'S DOOR";
        // a spike of dread is said loudly; the drip of the dark quietly, but always readably (the lightest violet)
        this.float({ ...at, text: named ? `${e.delta > 0 ? '+' : ''}${Math.round(e.delta)} ${source.word}` : d.text, color: e.delta > 0 ? PAL.violet[PAL.violet.length - 1]! : color, big: Math.abs(e.delta) >= 8 });
      } else if (e.type === 'turnSkipped') this.float({ ...at, text: SKIP_WORDS[e.reason] ?? d.text, color: PAL.bone[6]!, big: true });
      else this.float({ ...at, text: d.text.replace(/_/g, ' ').toUpperCase(), color, big: OUTCOME_WORDS.has(d.text) || d.crit });
    }
    if (IMPACT_EVENTS.has(e.type)) this.dirty = true;
  }

  /** The world-space show of an event: gore, the fx layer's effects, pulses. */
  private show(e: CombatEvent, view: BattleView, batch: readonly CombatEvent[]): void {
    const gore = this.gore;
    const heroIs = (id: CombatantId | undefined): boolean => !!id && findCombatant(view, id)?.kind === 'hero';
    switch (e.type) {
      case 'damage': {
        const at = this.partPoint(view, e.target, e.part);
        if (heroIs(e.target)) {
          if (e.source !== 'cost') {
            this.hurtAt = this.t;
            if (e.source !== 'status') this.impact(e.crit ? 90 : 0, e.crit ? 3 : 2);
          }
          break;
        }
        // a status doing its work shows as its aura; a price paid is not a blow
        if (!at || e.source === 'cost' || e.source === 'overflow' || e.source === 'status') break;
        // @mech's improvised attacks land as what they are (a kick's dust, a bite)
        const used = batch.find((b): b is Extract<CombatEvent, { type: 'skillUsed' }> => b.type === 'skillUsed' && b.actor === e.actor);
        // the fx art is painted for the middle ranks: on a near body it is drawn at most 1.6× (a splash the size
        // of the wound, its jets still fine), a heavy blow a little larger
        const d = this.depthOf(at);
        this.effect({ id: hitEffect(e.damageType, e.crit, used?.bodyAnim), at, scale: Math.min(1, 0.59 * Math.max(0.6, d)) * (e.crit ? 1.15 : 1) });
        const a = this.actors.get(e.target);
        if (a && !a.dead && a.pose !== 'hit') this.pose(a, 'hit');
        if (e.crit && heroIs(e.actor)) this.impact(110, 2);
        break;
      }
      case 'gore':
      case 'dismember': {
        if (!gore) break;
        const c = findCombatant(view, e.target);
        const at = this.partPoint(view, e.target, e.part);
        if (!c || !at) break;
        const cam = this.camera!;
        const kind: BloodKind = heroIs(e.target) ? 'fresh' : enemyBlood(c.defId, c.tags, c.form);
        // blood flies away from the blow: off the enemy to the side its lane is on and up; off the hero, forward
        const a = this.actors.get(e.target);
        const side = a ? (a.lane >= 0 ? 1 : -1) : 0;
        const fwd = { x: Math.cos(cam.angle), y: Math.sin(cam.angle) };
        const right = { x: -fwd.y, y: fwd.x };
        const dir: [number, number, number] = heroIs(e.target) ? [fwd.x, fwd.y, 0.2] : [fwd.x * 0.5 + right.x * side * 0.9, fwd.y * 0.5 + right.y * side * 0.9, 0.55];
        const seed = (this.serial++ * 2654435761) >>> 0;
        if (e.type === 'dismember') {
          const part = c.parts.find((p) => p.id === e.part);
          const severed = e.kind === 'decapitate' || part?.role === 'head' ? 'head' : 'arm';
          const gib = a && e.kind !== 'gib' ? enemyGib(a.defId, e.part, a.rank, seed % 8, a.form, this.goreLevel) : null;
          gore.addEvent(this.goreT, {
            seed,
            origin: [at.x, at.y, at.z],
            dir,
            kind,
            amount: e.kind === 'decapitate' ? 120 : e.kind === 'gib' ? 150 : 80,
            severed,
            ...(gib ? { gibSprite: gib } : a ? { gibPxPerUnit: enemyPxPerUnit(a.defId, a.rank, a.form) } : {}),
            spread: e.kind === 'gib' ? 1.1 : 0.6,
            speed: 2.6,
          });
          // a body blown apart comes down as its pieces: the head one way, an arm the other
          if (a && e.kind === 'gib' && (e.role === 'torso' || e.role === 'mass')) {
            for (const [k, role] of (['head', 'arm', 'arm'] as const).entries()) {
              const piece = enemyGib(a.defId, role === 'head' ? 'head' : k === 1 ? 'armL' : 'armR', a.rank, (seed + k * 3) % 8, a.form, this.goreLevel);
              if (!piece) continue;
              const turn = (k - 1) * 0.9;
              gore.addEvent(this.goreT + 30 * k, {
                seed: seed + 17 * (k + 1),
                origin: [at.x, at.y, at.z + (role === 'head' ? 0.25 : 0)],
                dir: [dir[0] + right.x * turn, dir[1] + right.y * turn, 0.7],
                kind,
                amount: 40,
                severed: role,
                gibSprite: piece,
                spread: 0.9,
                speed: 2.2,
              });
            }
          }
          this.impact(e.kind === 'sever' ? 120 : 180, 3);
        } else if (e.kind === 'pool') {
          poolDecal(gore, this.goreLevel, this.goreT, { x: at.x, y: at.y, material: kind === 'undead' ? 'ichor' : 'blood', amount: 180 + 160 * e.intensity, durationMs: 900 });
        } else {
          gore.addEvent(this.goreT, { seed, origin: [at.x, at.y, at.z], dir, kind, amount: (e.kind === 'mist' ? 10 : e.kind === 'gibs' ? 46 : 16) + 12 * e.intensity, spread: e.kind === 'mist' ? 1.0 : 0.55, ...(e.kind === 'gibs' ? { chips: 8 } : {}) });
        }
        break;
      }
      case 'death': {
        const c = findCombatant(view, e.target);
        const a = this.actors.get(e.target);
        if (c && c.kind !== 'hero' && c.tier === 'boss') this.impact(220, 3);
        // one of yours goes down beside you
        if (c?.kind === 'hireling') {
          this.hurtAt = this.t;
          this.impact(140, 2);
        }
        // nothing is left to lie there: the figure comes apart out of its own pixels instead of fading
        if (a && c && !c.corpse && a.vanish <= 0) {
          const feet = this.camPoint(a);
          this.effect({ id: deathEffect(c.tags), at: { x: feet.x, y: feet.y, z: 0 }, subject: this.spriteOf(a, c, 'hit'), tags: c.tags });
          this.actors.delete(a.id);
        }
        break;
      }
      case 'dodge': {
        const a = this.actors.get(e.target);
        const c = findCombatant(view, e.target);
        if (a && c) {
          const feet = this.camPoint(a);
          this.effect({ id: dodgeEffect(), at: { x: feet.x, y: feet.y, z: 0 }, subject: this.spriteOf(a, c, 'idle') });
        }
        break;
      }
      case 'block':
      case 'riposte': {
        const id = e.type === 'riposte' ? 'parry' : blockEffect();
        if (heroIs(e.target)) {
          this.effects.screen(id, this.t);
          this.impact(0, 1);
        } else {
          const at = this.partPoint(view, e.target);
          if (at) this.effect({ id, at });
        }
        break;
      }
      case 'heal': {
        if (heroIs(e.target)) {
          this.healAt = this.t;
          this.effects.screen(e.source === 'item' ? 'potion' : healEffect(), this.t);
        } else {
          const at = this.partPoint(view, e.target);
          if (at) this.effect({ id: healEffect(), at });
        }
        break;
      }
      case 'spellCast': {
        // the event is presented when the spell leaves the hand; its sequence began with the cast gesture
        if (!this.spellsBegun.has(e)) this.castSpell(e, view, this.clock - SPELL_RELEASE_MS);
        break;
      }
      case 'phaseChange': {
        const at = this.partPoint(view, e.target);
        if (at) this.effect({ id: 'whispers_of_the_void', at, scale: 1.4 });
        this.impact(160, 3);
        break;
      }
      case 'summon': {
        const at = this.partPoint(view, e.combatant.id);
        if (at) this.effect({ id: 'bone_thrall', at });
        break;
      }
      default:
        break;
    }
  }

  /**
   * A spell from the gesture to what it does: the fx layer's sequence from the caster's hand (or body) to the
   * target, a field over the line for spells that take all of it. What a caster does to itself shows on the
   * caster: the hero's at the hands, a creature's on its body. `t0`: fight-clock time the gesture began.
   */
  private castSpell(e: Extract<CombatEvent, { type: 'spellCast' }>, view: BattleView, t0: number): void {
    this.spellsBegun.add(e);
    const fx = spellEffect(e.spellId);
    const fromHero = findCombatant(view, e.actor)?.kind === 'hero';
    const from = fromHero ? this.handPoint() : this.partPoint(view, e.actor);
    const others = e.targets.filter((id) => id !== e.actor);
    if (others.length === 0) {
      if (fromHero) this.effects.screen(fx.impact, this.t + Math.max(0, t0 + SPELL_RELEASE_MS - this.clock));
      else if (from) this.effects.add({ id: fx.impact, at: from, t0: t0 + SPELL_RELEASE_MS });
      return;
    }
    const points = others
      .map((id) => this.partPoint(view, id))
      .filter((p): p is NonNullable<typeof p> => p !== null)
      .sort((p, q) => this.depthOf(p) - this.depthOf(q));
    if (points.length === 0 || !from) return;
    // one sequence per spell: a field across the ranks, or the carrier to the first of them and impacts on the rest
    this.effects.add({ id: fx.impact, spell: e.spellId, at: points[0]!, from, t0, ...(fx.area && points.length > 1 ? { area: points } : {}) });
    if (!fx.area) for (const at of points.slice(1)) this.effects.add({ id: fx.impact, spell: e.spellId, at, from, t0 });
  }

  /** Distance of a world point down the hall. */
  private depthOf(p: { x: number; y: number }): number {
    const cam = this.camera;
    return cam ? (p.x - cam.x) * Math.cos(cam.angle) + (p.y - cam.y) * Math.sin(cam.angle) : 0;
  }

  /** The billboard an actor shows now (what an afterimage or a dissolve is made of). */
  private spriteOf(a: FpActor, c: ViewCombatant, pose: EnemyPose): FpSprite {
    return enemySprite(a.defId, { rank: a.rank, pose, tMs: pose === 'idle' ? this.t + a.seed * 37 : 120, body: bodyOf(c), ...(a.form ? { form: a.form } : {}), gore: this.goreLevel });
  }

  private handPoint(): { x: number; y: number; z: number } | null {
    const cam = this.camera;
    if (!cam) return null;
    // where the view model says the spell leaves (palm, book, muzzle), else by the hand that acts
    if (this.release) return viewPoint(cam, this.release.sx, this.release.sy, 0.4);
    const p = ahead(cam, 0.4, (this.clip?.clip.hand ?? 'off') === 'off' ? -0.28 : 0.28);
    return { x: p.x, y: p.y, z: 0.36 };
  }

  private silence(): void {
    for (const cancel of this.sounds) cancel();
    this.sounds = [];
  }

  // ---- the picture -----------------------------------------------------------------------------------------------

  /** the light value the last frame was lit by (debug hook) */
  litBy = 100;
  /** the art the face chips and the staging were made from (fp/common `artVersion`) */
  private art = artVersion();

  private compose(): void {
    const place = this.place;
    const gore = this.gore;
    if (!place || !gore) return;
    const view = this.view;
    const frame = gameFrame();
    // the player switched the art set (or its images arrived): the face chips and the heads' heights are the
    // other set's — make them again; the billboards themselves are asked for anew every frame
    if (artVersion() !== this.art) {
      this.art = artVersion();
      battle.faces.value = {};
      if (view) this.publish(view);
    }
    // the room is lit by the light the fight is fought in: the torch plus what the hero carries (a lantern)
    const meter = Math.round(view ? effectiveLight(view) : (gameStore.get().run?.light ?? 100));
    this.litBy = meter;
    const look = this.look;
    const t0 = performance.now();
    const st: FpStage = stagePlace(place, meter, this.t, { ...(look ? { heroColor: look.ap.light.color } : {}), goreLevel: this.goreLevel });
    this.camera = st.camera;
    const t1 = performance.now();

    // the hero's clip: the hands play it, the view leans with what the body does
    let playing: PlayingClip | null = this.clip ? { clip: this.clip.clip, tMs: this.clock - this.clip.at } : null;
    // the light raised as a fight begins in the dark: up, held, lowered again (fp/common `raiseLightAt`)
    if (playing && this.clip?.gesture) {
      const at = raiseLightAt(playing.clip.ms, playing.tMs, RAISE_LIGHT.holdMs * 0.55);
      if (at === null) playing = this.clip = null;
      else playing = { clip: playing.clip, tMs: at };
    }
    const me = view?.combatants.find((c) => c.kind === 'hero');
    const still = !settings.peek().screenShake;
    const mind = this.hero
      ? mindOf(
          this.hero,
          {
            ...(me ? { stress: me.stress, deathsDoor: me.deathsDoor, hpPct: me.maxHp > 0 ? Math.max(0, me.hp / me.maxHp) : 1 } : {}),
            ...(view ? { affliction: view.affliction, virtue: view.virtue } : {}),
            inCombat: true,
            undead: !!view?.combatants.some((c) => c.alive && c.side === 'enemy' && c.tags.includes('undead')),
            moments: this.moments,
          },
          this.t,
        )
      : null;
    const sway = mindSway(mind, meter, this.t);
    // the hands in their fight stance: in the corners above the deck, clear of the enemy fan; clips rise from it
    const hero = look ? heroView(look, { tMs: this.t, light: meter, clip: clipRuns(playing) ? playing : null, deckTop: STAGE.hudBottom }) : null;
    if (hero?.events.release) this.release = hero.events.release;
    if (look) addHeroLight(st, look, hero);

    for (const a of this.actors.values()) this.stageActor(st, a, view);
    const t2 = performance.now();
    st.gore(gore.at(this.goreT));
    this.auras(view);
    this.effects.stage(st, this.clock, this.t);
    const t3 = performance.now();

    // the view: a step in to strike, and the camera's part in the hero's clip (a dodge's sweep, a headbutt's lunge,
    // the recoil of a blow taken; with screen shake off a flinch moves only the hands)
    const cam = st.camera;
    const step = this.lunge * 0.22;
    const lean = hero && !(still && playing?.clip.anim === 'flinch') ? hero.camera : { dx: 0, dy: 0, shake: 0 };
    const jolt = !still && lean.shake > 0 ? Math.round(lean.shake) * (Math.floor(this.t / 40) % 2 ? 1 : -1) : 0;
    st.camera = { ...cam, x: cam.x + Math.cos(cam.angle) * step, y: cam.y + Math.sin(cam.angle) * step, horizon: (cam.horizon ?? GAME_HORIZON) + Math.round(lean.dy), cx: (cam.cx ?? GAME_W / 2) + Math.round(lean.dx) + jolt };
    const buf = frame.render(st.scene(placeFog(place), sceneLook(meter)));
    const t4 = performance.now();

    if (hero) drawHeroView(buf, hero, meter, sway);
    // what the hero's own body bears shows at the edges of the view and near the hands
    this.effects.drawScreen(buf, this.t, this.debugStatus ? [this.debugStatus as StatusId] : me && me.alive ? (me.statuses.map((x) => x.status) as StatusId[]).filter((x) => HERO_STATUS_AURAS.has(x)) : [], BATTLE_VIEW);
    // the mind and the dark, over the world and the hands, under the HUD's marker and numbers
    if (mind) applyMind(buf, mind, meter, this.t, { depth: frame.renderer.g.depth, horizon: st.camera.horizon ?? GAME_HORIZON, still });
    // assets v2: the pack's screen-space sheets (border vignette, low HP, Death's Door, a blow taken), under the HUD
    drawV2Screen(buf, {
      tMs: this.t,
      ...(me ? { hpPct: me.maxHp > 0 ? Math.max(0, me.hp / me.maxHp) : 1, deathsDoor: me.deathsDoor, stress: me.stress } : {}),
      afflicted: !!view?.affliction,
      light: meter,
      gore: this.goreLevel,
      hurt: Math.max(0, 1 - (this.t - this.hurtAt) / HURT_MS),
      heal: Math.max(0, 1 - (this.t - this.healAt) / 500),
      view: BATTLE_VIEW,
    });
    this.marker(buf, st);
    this.numbers(buf);
    // (assets v2: a `hurt` / `heal` sheet of the pack was drawn above in place of these pulses)
    if (this.t - this.hurtAt < HURT_MS) {
      if (!v2ScreenRole('hurt', this.goreLevel)) edgePulse(buf, PAL.blood[3]!, 0.7 * (1 - (this.t - this.hurtAt) / HURT_MS), 0.88);
    } else if (this.t - this.healAt < 500 && !v2ScreenRole('heal', this.goreLevel)) edgePulse(buf, PAL.sick[3]!, 0.7 * (1 - (this.t - this.healAt) / 500), 0.86);
    if (this.heroFled > 0) edgePulse(buf, PAL.stone[0]!, 1.2 * this.heroFled, 1 - this.heroFled);
    const t5 = performance.now();
    frame.commit();
    const t6 = performance.now();
    const p = this.phaseMs;
    p[0]! += t1 - t0;
    p[1]! += t3 - t2;
    p[2]! += t2 - t1;
    p[3]! += t5 - t4;
    p[4]! += t4 - t3;
    p[5]! += t6 - t5;
    this.phaseFrames += 1;
  }

  /** Status auras ride on their bearers (flames, frost, drips): the fx layer loops them while the status lasts. */
  private auras(view: BattleView | null): void {
    this.effects.beginAuras();
    if (view && this.camera) {
      for (const c of view.combatants) {
        if (!c.alive || c.kind === 'hero') continue;
        const a = this.actors.get(c.id);
        if (!a || a.vanish > 0) continue;
        const height = enemyHeight(a.defId, a.form, a.rank);
        const feet = ahead(this.camera, a.dist - 0.04, a.lane);
        const at: World = { x: feet.x, y: feet.y, z: height * 0.55 };
        for (const s of c.statuses) {
          const id = statusEffect(s.status).aura;
          if (id) this.effects.keepAura(`${c.id}:${s.status}`, id, at, a.rank);
        }
      }
    }
    for (const d of this.debugAuras) this.effects.keepAura(d.key, d.id as never, d.at, d.rank);
    this.effects.endAuras();
  }

  /** One enemy (or ally) billboard with its contact shadow. */
  private stageActor(st: FpStage, a: FpActor, view: BattleView | null): void {
    const c = view ? findCombatant(view, a.id) : undefined;
    const clip = enemyClip(a.defId, a.pose, a.form, a.rank);
    let pose = a.pose;
    let tPose = this.clock - a.poseAt;
    if (pose === 'dying' && tPose >= clip.ms) pose = 'dead';
    else if (!clip.loop && pose !== 'dead' && pose !== 'dying' && tPose >= clip.ms) pose = 'idle';
    // whoever stands and breathes keeps breathing through a pause, each in their own time
    if (pose === 'idle' || pose === 'dead') tPose = this.t + a.seed * 37;
    const body = c ? bodyOf(c) : undefined;
    const sprite = enemySprite(a.defId, { rank: a.rank, pose, tMs: tPose, ...(body ? { body } : {}), ...(a.form ? { form: a.form } : {}), gore: this.goreLevel });
    // fading out: a corpse eaten, a body turned to dust, a creature fleeing into the dark
    let dither: number | undefined;
    if (a.vanish > 0) dither = Math.max(0.02, Math.min(1, a.vanish / VANISH_MS));
    else if (a.fleeing && a.tween) dither = Math.max(0.05, 1 - a.tween.t / a.tween.ms);
    standActor(st, sprite, a.dist, a.lane, { lying: pose === 'dead', ...(dither !== undefined ? { dither } : {}) });
  }

  /** Whose turn it is: a small gold chevron over the head, bobbing on the beat. */
  private marker(g: PixelBuffer, st: FpStage): void {
    const a = this.focus ? this.actors.get(this.focus) : undefined;
    if (!a || a.dead) return;
    const p = ahead(st.camera, a.dist, a.lane);
    const head = project(p.x, p.y, enemyHeight(a.defId, a.form, a.rank), st.camera);
    if (!head) return;
    const x = Math.round(head.sx);
    const y = Math.max(STAGE.hudTop + 4, Math.round(head.sy) - 6 + (Math.floor(this.t / 260) % 2));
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

  /** Damage numbers and words: pop, rise, fade (stepped at 12 fps). */
  private numbers(g: PixelBuffer): void {
    this.floaters = this.floaters.filter((f) => this.t - f.born <= NUMBER_MS);
    for (const f of this.floaters) {
      const age = this.t - f.born;
      if (f.value !== undefined && f.kind) {
        drawDamageNumber(g, { x: f.x, y: f.y, value: f.value, kind: f.kind, ageMs: age });
        continue;
      }
      if (!f.text) continue;
      const tt = Math.floor(age / 83) * 83;
      const rise = Math.round(tt < 160 ? (tt / 160) * 8 : 8 + (tt - 160) * 0.01);
      if (tt > 800 && (Math.floor(tt / 83) & 1) === 1) continue;
      // words are read over anything: a dithered dark band behind them, ink outline, the status colour
      const scale = f.big ? 2 : 1;
      const w = textWidth(f.text, scale);
      const ty = f.y - rise - (f.big ? 8 : 3);
      shadowBand(g, Math.round(f.x - w / 2) - 10, ty - 3, w + 20, 5 * scale + 6, 0.8);
      inkText(g, f.text, f.x, ty, f.color ?? PAL.bone[6]!, { scale, align: 'center' });
    }
  }

  // ---- measurements ----------------------------------------------------------------------------------------------

  /**
   * Play a clip of the hero's hands by its view animation id (`slash`, `raise_light`…), as if it had begun
   * `agoMs` of fight time ago (tools: stills of a clip at a moment, e.g. a strike on its impact frame). Returns
   * the clip (its length and impact), or null for an unknown id or without a hero. The fight is not touched.
   */
  playHero(anim: string, agoMs = 0): { anim: string; ms: number; impactMs: number; hold: boolean } | null {
    const clip = this.look ? heroAnimClip(this.look, anim) : null;
    if (!clip) return null;
    this.clip = { clip, at: this.clock - Math.max(0, agoMs) };
    this.dirty = true;
    return { anim: clip.anim, ms: clip.ms, impactMs: clip.impactMs, hold: clip.hold === true };
  }

  /**
   * Play an effect of the fx layer as the fight would (tools: stills of every effect under either art set). `on`:
   * the battle rank it lands on (default the nearest enemy), or `'hero'` for the hero's own view (screen space).
   * `spell`: the whole sequence of that spell from the hero's hand. `agoMs`: as if begun that long ago. Returns
   * whether there was a place to play it. The fight is not touched.
   */
  playFx(o: { id: string; on?: number | 'hero'; spell?: string; tags?: readonly string[]; agoMs?: number; aura?: boolean; status?: boolean }): boolean {
    const view = this.view;
    const ago = Math.max(0, o.agoMs ?? 0);
    this.dirty = true;
    if (o.on === 'hero') {
      if (o.status) this.debugStatus = o.id;
      else this.effects.screen(o.id as never, this.t - ago);
      return true;
    }
    const foes = [...this.actors.values()].filter((a) => !a.dead && a.side === 'enemy').sort((p, q) => p.rank - q.rank);
    const a = foes.find((f) => f.rank === o.on) ?? foes[0];
    const at = a && view ? this.partPoint(view, a.id) : null;
    if (!a || !at || !view) return false;
    const c = findCombatant(view, a.id);
    const feet = this.camPoint(a);
    if (o.spell) {
      const fx = spellEffect(o.spell as never);
      const from = this.handPoint();
      if (!from) return false;
      this.effects.add({ id: fx.impact, spell: o.spell as never, at, from, t0: this.clock - ago });
    } else if (o.aura) {
      this.debugAuras.push({ key: `debug:${a.id}:${o.id}`, id: o.id, at: { x: feet.x, y: feet.y, z: at.height * 0.55 }, rank: a.rank });
    } else if (o.id === 'death' || o.id === 'dodge') {
      this.effects.add({ id: o.id as never, at: { x: feet.x, y: feet.y, z: 0 }, ...(c ? { subject: this.spriteOf(a, c, o.id === 'death' ? 'hit' : 'idle') } : {}), ...(o.tags ? { tags: o.tags } : c ? { tags: c.tags } : {}), t0: this.clock - ago });
    } else this.effects.add({ id: o.id as never, at, t0: this.clock - ago });
    return true;
  }
  /** auras kept alive by `playFx({ aura: true })`, a status the hero is shown to bear by `{ on: 'hero', status: true }` (tools) */
  private debugAuras: { key: string; id: string; at: World; rank: number }[] = [];
  private debugStatus: string | null = null;

  /** What the fx layer drew in the last composed frame: by sheets of the pack, by the procedural layer (tools). */
  fxDrawn(): { v2: number; legacy: number; carriers: number; screenV2: number; screenLegacy: number; roles: Record<string, number>; ambient: { shafts: number; glares: number; sprites: number } } {
    return { ...this.effects.drawn, roles: v2ScreenDrawn(), ambient: placeAmbient() };
  }

  /** Forget everything `playFx` started (tools). */
  clearFx(): void {
    this.effects.clear();
    this.debugAuras = [];
    this.debugStatus = null;
    this.dirty = true;
  }

  /** The billboards on the stage (debug hook). */
  cast(): { id: string; defId?: string; rank: number; dist: number; lane: number; pose: string; dead: boolean; vanish: number }[] {
    return [...this.actors.values()].map((a) => ({ id: a.id, ...(a.defId ? { defId: a.defId } : {}), rank: a.rank, dist: Math.round(a.dist * 100) / 100, lane: Math.round(a.lane * 100) / 100, pose: a.pose, dead: a.dead, vanish: Math.round(a.vanish) }));
  }

  perf(): BattlePerf {
    const sorted = [...this.samples].sort((a, b) => a - b);
    const n = sorted.length;
    const sum = sorted.reduce((s, v) => s + v, 0);
    const per = (i: number): number => this.phaseMs[i]! / Math.max(1, this.phaseFrames);
    const core = gameFrame().stats;
    return {
      frames: n,
      meanMs: n ? sum / n : 0,
      p95Ms: n ? (sorted[Math.min(n - 1, Math.floor(n * 0.95))] as number) : 0,
      maxMs: n ? (sorted[n - 1] as number) : 0,
      blitMs: this.blitMs,
      actors: this.actors.size,
      particles: this.effects.count,
      phases: { room: per(0), back: per(1), actors: per(2), front: per(3), light: per(4), put: per(5) },
      ...(core ? { core: { world: core.msWorld, sprites: core.msSprites, light: core.msLight, compose: core.msCompose, lights: core.lightsUsed, spritesDrawn: core.spritesDrawn } } : {}),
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

// ---- debug hook ----------------------------------------------------------------------------------------------------

/** `window.__dsBattle`: what tools and e2e scenarios need beyond the DOM (timing marks, measurements). */
export interface BattleDebug {
  /** presented state of the fight */
  state(): { active: boolean; busy: boolean; paused: boolean; speed: number; turn: number; outcome: string | null; lastGore: string; log: number; /** the light the stage was last lit by */ litBy: number };
  /** pause `ms` of fight time after the next event of `type` is presented */
  pauseAfter(type: CombatEvent['type'], ms?: number): void;
  perf(): BattlePerf;
  bench(frames?: number): BattlePerf;
  /** the billboards on the stage: who stands where, in which pose (tools) */
  actors(): { id: string; defId?: string; rank: number; dist: number; lane: number; pose: string; dead: boolean; vanish: number }[];
  /** play a clip of the hero's hands by view animation id, begun `agoMs` ago (stills of a clip at a moment) */
  playHero(anim: string, agoMs?: number): { anim: string; ms: number; impactMs: number; hold: boolean } | null;
  /** play an effect of the fx layer on a rank (or `'hero'`: the hero's own view), a spell's whole sequence, an aura (tools) */
  playFx(o: { id: string; on?: number | 'hero'; spell?: string; tags?: readonly string[]; agoMs?: number; aura?: boolean; status?: boolean }): boolean;
  /** forget everything `playFx` started */
  clearFx(): void;
  /** what the fx layer drew in the last composed frame: effects by sheets of the pack / by the procedural layer */
  fxDrawn(): { v2: number; legacy: number; carriers: number; screenV2: number; screenLegacy: number; /** the pack's screen borders drawn, by role, with their reach 0..1 */ roles: Record<string, number>; /** what the v2 ambience staged: light shafts, glares, sprites of the pack */ ambient: { shafts: number; glares: number; sprites: number } };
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
    actors: () => scene.cast(),
    playHero: (anim, agoMs) => scene.playHero(anim, agoMs),
    playFx: (o) => scene.playFx(o),
    clearFx: () => scene.clearFx(),
    fxDrawn: () => scene.fxDrawn(),
  };
  (window as unknown as { __dsBattle?: BattleDebug }).__dsBattle = hook;
}
