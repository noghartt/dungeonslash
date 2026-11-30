/**
 * The room outside a fight (screens `room`, `aftermath`), in first person (ADR 0025): the place of the run's
 * dungeon and room type seen through the hunter's eyes — its dressing in the room's current state (chest opened,
 * shrine used, fire burnt down), the hero's hands with what they hold, the light of the run's light meter in the
 * colour of the light source carried. Entering a room is a step forward with a head bob. RunEvents flash it:
 * damage makes the view flinch with a blood pulse at the edges, a sprung trap shakes the frame, healing glows.
 *
 * Reads the store and `appEvents`, never changes state. Recomposes at COMPOSE_FPS and presents the cached frame
 * in between (ART_DIRECTION §7).
 */
import { appEvents } from '../../../app/game';
import { settings } from '../../../app/settings';
import { gameStore } from '../../../app/store';
import type { GameState, RunEvent } from '../../../sim/types';
import { PAL } from '../../pixel/palette';
import type { Scene, SceneContext } from '../../stage';
import { PRISTINE, enemyDistance, enemySprite } from '../fp/actors';
import { applyMind, drawV2Screen, edgePulse, mindOf, mindSway, raiseLightAt, raisesLight, sceneLook, v2ScreenRole } from '../fp/common';
import { COMPOSE_MS, ROOM_HORIZON, gameFrame } from '../fp/frame';
import { fpAnimatedTiles, type FpMap } from '../../fp/core';
import { lightBand } from '../../fp/types';
import { addHeroLight, drawHeroView, heroAnimClip, heroClip, heroLookOf, heroView, type HeroLook, type PlayingClip } from '../fp/hero';
import { placeAmbient, placeFog, placeKey, placeOf, stagePlace, type PlaceSpec } from '../fp/place';

/** Light bands from bright to dark (fp/types `lightBand`). */
const BAND_ORDER = ['radiant', 'dim', 'shadowy', 'dark', 'pitch_black'];
const WALK_MS = 900;
/** how far back (cells) the step into a room starts */
const WALK_BACK = 0.28;
const HURT_MS = 380;
const HEAL_MS = 500;
const SHAKE_MS = 300;
/** how long the pack's `trap` border plays (assets v2) */
const TRAP_MS = 660;

/** Rooms the hero has already walked into this session: coming back from a fight or a side screen skips the step. */
const walkedIn = new Set<string>();

function roomKey(s: GameState): string | null {
  const r = s.run;
  if (!r?.room) return null;
  return `${r.id}|${r.depth}|${r.room.nodeId}`;
}

/** `window.__dsRoom` (tools, e2e). */
export interface RoomDebug {
  /** what the v2 ambience staged in the last composed frame (assets v2): light shafts, glares, sprites of the pack */
  ambient(): { shafts: number; glares: number; sprites: number };
  /** the clip the hero's hands play now (`raise_light` when the light is raised to look), or null */
  hands(): string | null;
  /** the animated tiles of the room's map (assets v2: water, a flame in a niche) and the frame each shows now */
  tiles(): { id: string; frames: number; frame: number }[];
}

export class RoomScene implements Scene {
  private t = 0;
  private lastCompose = Number.NEGATIVE_INFINITY;
  private dirty = true;
  private room = '';
  private place: PlaceSpec | null = null;
  private placeId = '';
  private look: HeroLook | null = null;
  private walkStart = Number.NEGATIVE_INFINITY;
  private hurtAt = Number.NEGATIVE_INFINITY;
  private healAt = Number.NEGATIVE_INFINITY;
  /** a trap sprung on the hero (assets v2: the pack's `trap` border) */
  private trapAt = Number.NEGATIVE_INFINITY;
  /** the hero raised their light to look (ambient time it began): on entering a dark room, when the light sinks, on a search */
  private raiseAt = Number.NEGATIVE_INFINITY;
  /** the light band the room was last seen in (a drop into a darker one raises the light) */
  private band: string | null = null;
  private shakeUntil = 0;
  private off: (() => void) | null = null;
  /** composed frames so far (tests, profiling) */
  paints = 0;

  enter(_ctx: SceneContext): void {
    // `window.__dsRoom`: what tools need of the room beyond the DOM
    if (typeof window !== 'undefined') (window as unknown as { __dsRoom?: RoomDebug }).__dsRoom = { ambient: () => placeAmbient(), hands: () => this.handsClip(), tiles: () => (this.map ? fpAnimatedTiles(this.map) : []) };
    this.t = 0;
    this.lastCompose = Number.NEGATIVE_INFINITY;
    this.dirty = true;
    this.walkStart = Number.NEGATIVE_INFINITY;
    this.hurtAt = Number.NEGATIVE_INFINITY;
    this.healAt = Number.NEGATIVE_INFINITY;
    this.trapAt = Number.NEGATIVE_INFINITY;
    this.raiseAt = Number.NEGATIVE_INFINITY;
    this.band = null;
    this.handsAnim = null;
    this.shakeUntil = 0;
    this.off = appEvents.on('run', (events) => this.onRun(events));
    this.sync(gameStore.get());
  }

  exit(): void {
    this.off?.();
    this.off = null;
    this.place = null;
    this.look = null;
    this.room = '';
  }

  /** The clip the hands play now (tools). */
  private handsClip(): string | null {
    return this.handsAnim;
  }
  private handsAnim: string | null = null;
  /** the map of the last composed frame (tools) */
  private map: FpMap | null = null;

  private onRun(events: readonly RunEvent[]): void {
    for (const e of events) {
      if (e.type === 'damage' && e.damageType !== 'stress') this.hurtAt = this.t;
      if (e.type === 'trapSprung' && !e.avoided) {
        this.trapAt = this.t;
        if (settings.peek().screenShake) this.shakeUntil = this.t + SHAKE_MS;
      }
      if (e.type === 'heal') this.healAt = this.t;
      // a search, an inspection, a look for the trap: the hero holds the light up to see
      if (e.type === 'check' && (e.check.stat === 'searchPower' || e.check.stat === 'trapSense' || e.check.attributes.includes('PER'))) this.raise();
    }
    this.dirty = true;
  }

  /** Raise the light now (unless it is already up). Only a hero who carries a burning light does. */
  private raise(at: number = this.t): void {
    const light = this.look?.ap.light;
    // (a light in a hand only: a belt lantern is not raised, a glowing blade is no light to look by)
    if (!light || !raisesLight(1, light)) return;
    const clip = this.look ? heroAnimClip(this.look, 'raise_light') : null;
    if (clip && raiseLightAt(clip.ms, this.t - this.raiseAt) !== null && this.raiseAt <= this.t) return;
    this.raiseAt = at;
    this.dirty = true;
  }

  /** Follow the store: a new room starts a step in, new gear or a lost limb changes the hands, the room its dressing. */
  private sync(s: GameState): void {
    const key = roomKey(s);
    if (key && key !== this.room) {
      this.room = key;
      if (!walkedIn.has(key)) {
        walkedIn.add(key);
        if (walkedIn.size > 64) walkedIn.clear();
        this.walkStart = this.t;
      }
    }
    if (s.run) {
      const place = placeOf(s, 'boss');
      const id = placeKey(place);
      if (id !== this.placeId) {
        this.placeId = id;
        this.place = place;
      }
    }
    if (s.hero) {
      const look = heroLookOf(s.hero, { light: s.run?.light ?? 100 });
      if (look.key !== this.look?.key) this.look = look;
    }
    // the light: walking into a dark room the hero lifts it to see what is there (as the step in ends), and
    // again whenever it sinks into a darker band while they stand in the room
    const light = s.run?.light ?? 100;
    const band = lightBand(light);
    const entered = !!key && this.t - this.walkStart < 1 && this.walkStart > Number.NEGATIVE_INFINITY;
    if (this.look) {
      if (entered && this.raiseAt < this.walkStart && raisesLight(light, this.look.ap.light)) this.raise(this.walkStart + WALK_MS * 0.55);
      else if (this.band !== null && band !== this.band && BAND_ORDER.indexOf(band) > BAND_ORDER.indexOf(this.band) && raisesLight(light, this.look.ap.light)) this.raise();
    }
    this.band = band;
  }

  update(dtMs: number): void {
    this.t += dtMs;
  }

  render(g: CanvasRenderingContext2D): void {
    const frame = gameFrame();
    const walking = this.t - this.walkStart < WALK_MS;
    if (this.dirty || this.t - this.lastCompose >= COMPOSE_MS - 0.5) {
      this.sync(gameStore.get());
      this.compose(walking);
      this.lastCompose = this.t;
      this.dirty = false;
    }
    if (this.t < this.shakeUntil) {
      const k = Math.floor(this.t / 40) % 4;
      frame.present(g, k === 0 ? 2 : k === 2 ? -2 : 0, k === 1 ? 1 : 0);
    } else frame.present(g);
  }

  private compose(walking: boolean): void {
    const s = gameStore.get();
    const place = this.place;
    const frame = gameFrame();
    if (!place) {
      frame.buf.clear(PAL.stone[0]!);
      frame.commit();
      return;
    }
    const run = s.run;
    const light = run?.light ?? 60;
    const t = this.t;
    const look = this.look;
    const st = stagePlace(place, light, t, { ...(look ? { heroColor: look.ap.light.color } : {}), goreLevel: settings.peek().gore });

    // a creature that was a chest squats where the chest stood, waiting (its fight is the battle scene's)
    const d = run?.room?.detail;
    if (d?.type === 'treasure' && d.mimic && d.mimicRevealed && run?.room?.phase === 'prompt') {
      const dist = enemyDistance('mimic', 2);
      st.sprites.push({ sprite: enemySprite('mimic', { rank: 2, pose: 'idle', tMs: t, body: PRISTINE, gore: settings.peek().gore }), x: st.camera.x + dist, y: st.camera.y, actor: true });
    }

    st.camera = { ...st.camera, horizon: ROOM_HORIZON };
    // the step into the room: the camera comes forward with a head bob
    if (walking) {
      const p = Math.min(1, (t - this.walkStart) / WALK_MS);
      const ease = 1 - (1 - p) * (1 - p);
      const back = WALK_BACK * (1 - ease);
      const bob = Math.round(Math.sin(p * Math.PI * 3) * 2 * (1 - p));
      st.camera = { ...st.camera, x: st.camera.x - Math.cos(st.camera.angle) * back, y: st.camera.y - Math.sin(st.camera.angle) * back, horizon: ROOM_HORIZON + bob };
    }

    const hurt = t - this.hurtAt < HURT_MS;
    const still = !settings.peek().screenShake;
    // a blow taken outside a fight (a trap, hunger): the hands flinch
    let clip: PlayingClip | null = hurt && look ? { clip: heroClip(look, { kind: 'hit' }), tMs: t - this.hurtAt } : null;
    // … or hold their light up to look (a flinch comes first)
    if (!clip && look) {
      const raise = heroAnimClip(look, 'raise_light');
      const at = raise ? raiseLightAt(raise.ms, t - this.raiseAt) : null;
      if (raise && at !== null) clip = { clip: raise, tMs: at };
    }
    this.handsAnim = clip ? clip.clip.anim : null;
    const hero = look ? heroView(look, { tMs: t, light, clip, horizon: ROOM_HORIZON }) : null;
    if (look) addHeroLight(st, look, hero);
    const mind = s.hero ? mindOf(s.hero, { resting: run?.room?.type === 'rest', inCombat: false }, t) : null;
    this.map = st.map;
    const buf = frame.render(st.scene(placeFog(place), sceneLook(light)));
    if (hero) drawHeroView(buf, hero, light, mindSway(mind, light, t));
    // the mind and the dark, over the world and the hands
    if (mind) applyMind(buf, mind, light, t, { depth: frame.renderer.g.depth, horizon: st.camera.horizon ?? ROOM_HORIZON, still });
    // assets v2: the pack's screen-space sheets (border vignette, a blow taken, a heal)
    drawV2Screen(buf, { tMs: t, light, gore: settings.peek().gore, ...(s.hero ? { stress: s.hero.mind.stress, afflicted: !!s.hero.mind.affliction } : {}), hurt: Math.max(0, 1 - (t - this.hurtAt) / HURT_MS), heal: Math.max(0, 1 - (t - this.healAt) / HEAL_MS), trap: Math.max(0, 1 - (t - this.trapAt) / TRAP_MS) });
    // (assets v2: a `hurt` / `heal` sheet of the pack was drawn above in place of these pulses)
    if (hurt) {
      if (!v2ScreenRole('hurt', settings.peek().gore)) edgePulse(buf, PAL.blood[3]!, 0.7 * (1 - (t - this.hurtAt) / HURT_MS), 0.88);
    } else if (t - this.healAt < HEAL_MS && !v2ScreenRole('heal', settings.peek().gore)) edgePulse(buf, PAL.sick[3]!, 0.7 * (1 - (t - this.healAt) / HEAL_MS), 0.86);
    frame.commit();
    this.paints += 1;
  }
}
