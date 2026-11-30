/**
 * The hero in first person: what the game scenes need to draw the hands, what they hold, the light they carry
 * and the clips of the hero's actions — derived from the sim hero (and the limbs / statuses a fight presents)
 * every time something changes, never stored.
 *
 * ADAPTER over fp/viewmodels: `deriveHeroAppearance` (items by base / rarity / relic, sleeves and gloves by
 * armour, enchants, arms intact / mangled / stump / prosthetic, the light source, the mind's tremor),
 * `heroClip` (which clip an action is, with what this body still has) and `renderHeroView` (the layers for the
 * game's 640 × 360 frame, the lights the view model casts, the camera's part in a clip). The scenes speak sim:
 * `SkillAnim`, `skillUsed.bodyAnim / limb`, spell and item ids.
 */
import type { CombatEvent, Hero, PartCondition, StatusInstance } from '../../../sim/types';
import type { StatusId } from '../../../data/ids';
import type { PixelBuffer } from '../../pixel/buffer';
import type { RGB } from '../../pixel/light';
import { heroLightRadius, unproject, type FpCamera, type FpLightEx } from '../../fp/core';
import { drawHands, handsTint, type Stage } from '../../fp/scenes/kit';
import { VIEW_ANIMS, deriveHeroAppearance, heroClip as viewClip, heroLightOf, renderHeroView, type HeroAction, type HeroAppearance, type HeroViewFrame, type ViewAnimId, type ViewModelFrame } from '../../fp/viewmodels';
import { GAME_H, GAME_HORIZON, GAME_W } from './frame';
import { V2_BAKED, easeLight } from '../../v2/lighting';
import { isV2Layer, v2BodyLayer, v2ClipCast, v2ClipTiming, v2HandClip, v2HandLayer, v2HandModels, type V2Hand } from './v2-hands';
import { VIEW_ANIM_IDS } from '../../fp/viewmodels';

export type { HeroAction };
/**
 * A clip of the hero's hands. `hold` (assets v2): the clip's last frame stays on screen until the next clip — a
 * v2 row that says `"hold": true` (the lantern's `raise_light`).
 */
export type HeroClip = import('../../fp/viewmodels').HeroClip & { hold?: boolean };

/** The hero as the first person shows them (pure data, a function of the sim hero and the presented fight). */
export interface HeroLook {
  ap: HeroAppearance;
  /** changes when anything visible does */
  key: string;
}

export interface HeroLive {
  /** the hero's parts as PRESENTED by a fight (a limb lost in the action on screen) */
  parts?: readonly { id: string; condition: PartCondition }[];
  /** statuses and buffs of the hero's combatant (weapon enchants from buffs, bleeding arms) */
  statuses?: readonly (StatusId | StatusInstance)[];
  buffs?: readonly (string | { name: string; positive?: boolean })[];
  /** light meter 0..100: at 0 nothing burns */
  light?: number;
}

const keys = new WeakMap<HeroAppearance, string>();

export function heroLookOf(hero: Hero, live: HeroLive = {}): HeroLook {
  const ap = deriveHeroAppearance(hero, {
    ...(live.parts ? { parts: live.parts } : {}),
    ...(live.statuses ? { statuses: live.statuses } : {}),
    ...(live.buffs ? { buffs: live.buffs } : {}),
    // the meter decides only whether anything burns: the look must not change with every point of light spent
    light: (live.light ?? 100) > 0 ? 100 : 0,
  });
  let key = keys.get(ap);
  if (!key) {
    key = JSON.stringify(ap);
    keys.set(ap, key);
  }
  return { ap, key };
}

// ---- actions and clips ----------------------------------------------------------------------------------------

/**
 * What the hero does, in the view models' terms, for a timeline animation of the hero (`anim`: a sim `SkillAnim`
 * or one of the actor animations the timeline plays on a target: hit, dodge, death…) and the action's events
 * (`skillUsed` carries @mech's `bodyAnim` / `limb`; `spellCast` and `itemUsed` name what is cast or used).
 */
export function heroAction(anim: string, batch: readonly CombatEvent[] = [], actor?: string): HeroAction {
  const mine = <T extends CombatEvent['type']>(type: T): Extract<CombatEvent, { type: T }> | undefined =>
    batch.find((e): e is Extract<CombatEvent, { type: T }> => e.type === type && (!actor || (e as { actor?: string }).actor === actor));
  switch (anim) {
    case 'hit':
    case 'stagger':
      return { kind: 'hit' };
    case 'dodge':
      return { kind: 'dodge' };
    case 'guard':
      return { kind: 'defend' };
    case 'death':
    case 'dead':
      return { kind: 'death' };
    case 'cast':
    case 'breath':
    case 'shriek': {
      const spell = mine('spellCast');
      return { kind: 'cast', ...(spell ? { spellId: spell.spellId } : {}) };
    }
    case 'use_item': {
      const item = mine('itemUsed');
      return { kind: 'use_item', ...(item ? { itemBase: item.baseId } : {}) };
    }
    case 'buff': {
      // a prayer, a stance, a draught: what was used decides
      const item = mine('itemUsed');
      if (item) return { kind: 'use_item', itemBase: item.baseId };
      return mine('spellCast') ? { kind: 'cast', spellId: mine('spellCast')!.spellId } : { kind: 'heal' };
    }
    default: {
      const used = mine('skillUsed');
      return { kind: 'attack', ...(used ? { skillId: used.skillId } : {}), anim: used?.bodyAnim ?? anim, ...(used?.limb ? { limb: used.limb } : {}) };
    }
  }
}

/** The clip an action plays for this hero: which arm (or the body), how long, when the blow lands. */
export function heroClip(look: HeroLook, action: HeroAction): HeroClip {
  return v2Timed(look, viewClip(look.ap, action));
}

/**
 * assets v2 (ADR 0036): when the hand that acts shows a v2 view model with a row for this clip, the clip takes
 * the row's length, its blow lands on the row's impact frame (the pack's slash lands at 333 ms, its thrust at
 * 250 ms; the procedural ones at 100 ms), and a row that says `hold` keeps its last frame.
 */
function v2Timed(look: HeroLook, clip: HeroClip): HeroClip {
  if (clip.loop) return clip;
  // the row that plays it: the arm the clip names, the other one's when only it has the row, a gesture's bare
  // hand, the two-armed `hands`, a blow of the body (`v2ClipCast`)
  const cast = v2ClipCast(look.ap, v2HandModels(look.ap), clip);
  const row = cast.acting ?? cast.body ?? null;
  if (!row) return clip;
  const t = v2ClipTiming(row.clip);
  return { ...clip, ms: t.ms, impactMs: clip.impactMs > 0 ? t.impactMs || Math.round(t.ms / 2) : 0, ...(row.clip.hold ? { hold: true } : {}) };
}

/**
 * A clip of the hands by its view animation id (`slash`, `raise_light`…), for tools and for moments that are not
 * an action of the fight: the arm the animation belongs to, its procedural length — or the v2 row's, as `heroClip`.
 * Null for an id that is no view animation.
 */
export function heroAnimClip(look: HeroLook, anim: string): HeroClip | null {
  if (!(VIEW_ANIM_IDS as readonly string[]).includes(anim)) return null;
  const info = VIEW_ANIMS[anim as ViewAnimId];
  // the light is raised by the hand that holds it (a torch in the main hand too), not always by the off hand
  const held = look.ap.light.hand;
  const hand = anim === 'raise_light' && (held === 'main' || held === 'off') ? held : info.hand;
  return v2Timed(look, { anim: anim as ViewAnimId, hand, ms: info.durationMs, impactMs: info.impactMs ?? 0, loop: info.loop });
}

export interface PlayingClip {
  clip: HeroClip;
  /** ms since it started (fight clock) */
  tMs: number;
}

/** Is the clip still on screen at its time? (a death holds its last frame; so does a clip that says `hold`) */
export function clipRuns(c: PlayingClip | null | undefined): c is PlayingClip {
  return !!c && c.tMs >= 0 && (c.clip.loop || c.tMs < c.clip.ms || c.clip.anim === 'death' || c.clip.hold === true);
}

// ---- the view ---------------------------------------------------------------------------------------------------

export interface HeroPose {
  /** ambient time (idle sway, flames) */
  tMs: number;
  /** light meter 0..100 */
  light: number;
  clip?: PlayingClip | null;
  /** screen row of the horizon of the scene (default the game's) */
  horizon?: number;
  /**
   * In a fight: the screen row of the top of the HUD deck. The view models then take their fight stance — hands in
   * the bottom corners just above the deck, smaller, weapons pointing down the hall under the enemy lanes, a
   * shield edge-on, a book half shut — and every clip rises from that guard. Omit in a room (the larger carry).
   */
  deckTop?: number;
}

/**
 * The light value the view model is rendered for. The view-model cache is keyed by it, and a cel costs
 * milliseconds to make, so the hands step with the light in six grades instead of re-rendering forty idle cels
 * for every point the torch burns down.
 */
export function viewLight(light: number): number {
  return light <= 0 ? 0 : Math.max(20, Math.min(100, Math.round(light / 20) * 20));
}

/** The view model's frame for a pose in the game's frame: layers, its lights, the camera's part, events. */
export function heroView(look: HeroLook, pose: HeroPose): HeroViewFrame {
  const playing = clipRuns(pose.clip) ? pose.clip : null;
  const last = playing && !playing.clip.loop ? Math.min(playing.tMs, playing.clip.ms - 1) : (playing?.tMs ?? 0);
  const view = renderHeroView(look.ap, {
    tMs: pose.tMs,
    sceneMs: pose.tMs,
    ...(playing ? { clips: [{ anim: playing.clip.anim, tMs: last, ...(playing.clip.hand === 'main' || playing.clip.hand === 'off' ? { hand: playing.clip.hand } : {}), ...(playing.clip.prop ? { prop: playing.clip.prop } : {}) }] } : {}),
    light: viewLight(pose.light),
    frameW: GAME_W,
    frameH: GAME_H,
    horizonY: pose.horizon ?? GAME_HORIZON,
    ...(pose.deckTop !== undefined ? { stance: 'fight' as const, floor: pose.deckTop } : {}),
  });
  return v2Hands(look, pose, playing ? { clip: playing.clip, tMs: last } : null, view);
}

/**
 * assets v2 (ADR 0036): the hands the pack has a view model for replace their layers of the procedural view,
 * hand by hand (`v2-hands.ts`: the lantern in the off hand, a sword in the main hand; a hand that is hurt, gone
 * or holds anything else stays procedural). What the procedural view says besides its pixels is kept — the
 * camera's part in a clip, the release point, emitters, the glow of an enchanted blade — except the flame of the
 * light carried, which moves to where the v2 lantern burns. Returns `view` itself when no hand is v2.
 */
function v2Hands(look: HeroLook, pose: HeroPose, playing: PlayingClip | null, view: HeroViewFrame): HeroViewFrame {
  const own = v2HandModels(look.ap);
  // the clip's cast: who plays it with which row, the gesture models swapped in for it, a body blow's model
  const cast = v2ClipCast(look.ap, own, playing?.clip ?? null);
  const models = cast.models;
  if (!models.main && !models.off && !cast.body) return view;
  let layers = view.layers;
  let lights = view.lights;
  for (const hand of ['off', 'main'] as const satisfies readonly V2Hand[]) {
    const def = models[hand];
    if (!def) continue;
    const carriesLight = look.ap.light.hand === hand && look.ap.light.lit;
    // the acting hand plays the cast's row; the other one its own row of a clip of both arms (a walk), else idles
    const row = cast.acting?.hand === hand ? { name: cast.acting.name, clip: cast.acting.clip } : playing ? v2HandClip(def, hand, playing.clip.hand === hand || playing.clip.hand === 'both' ? playing.clip : null) : null;
    const made = v2HandLayer(def, hand, { tMs: pose.tMs, clip: playing, row, frameW: GAME_W, frameH: GAME_H, ...(pose.deckTop !== undefined ? { deckTop: pose.deckTop } : {}) }, carriesLight ? look.ap.light.kind : null);
    if (!made) continue;
    // its layers out (a two-armed model: both arms' and the two-hander's; a two-hander set aside for a gesture
    // too), the v2 cel in at the place of the first of them (the off hand is drawn under the main)
    const replaces = (l: ViewModelFrame): boolean => l.hand === hand || (l.hand === 'both' && (def.hand === 'both' || look.ap.twoHanded)) || (def.hand === 'both' && l.hand === 'off');
    const at = layers.findIndex(replaces);
    const rest = layers.filter((l) => !replaces(l));
    const index = at < 0 ? (hand === 'off' ? 0 : rest.length) : Math.min(at, rest.length);
    layers = [...rest.slice(0, index), made.layer, ...rest.slice(index)];
    // the hero's flame moves to where the v2 model burns (its `hero` light, on its track) — only when it has one
    lights = [...(made.lights.some((l) => l.hero) ? lights.filter((l) => !l.hero) : lights), ...made.lights];
  }
  // a blow of the body: the pack's boot / brow / jaws / shoulder in place of the procedural ones, over the hands
  if (cast.body && playing) {
    const layer = v2BodyLayer(cast.body.def, cast.body, playing.tMs, GAME_W, GAME_H);
    if (layer) layers = [...layers.filter((l) => l.hand !== 'body'), layer];
  }
  return layers === view.layers ? view : { ...view, layers, lights };
}

/** Blit the view's layers over a rendered game frame, sunk toward the room's half-light when the meter is low. */
export function drawHeroView(frame: PixelBuffer, view: HeroViewFrame, light: number, sway: { dx: number; dy: number } = { dx: 0, dy: 0 }): void {
  const tint = handsTint(light);
  const nudge = [[sway.dx, sway.dy] as const];
  if (!view.layers.some(isV2Layer)) {
    drawHands(
      frame,
      view.layers,
      tint,
      view.layers.map(() => nudge[0]!),
    );
    return;
  }
  // assets v2 (ADR 0036): a v2 view model is painted in its own light (the full value plan of the frame it was
  // made for), so the dark sinks it only part of the way; its emissive pixels are never tinted
  const eased = easeLight(tint, V2_BAKED.view);
  for (const layer of view.layers) drawHands(frame, [layer], isV2Layer(layer) ? eased : tint, nudge);
}

/** World point of a screen point of the frame, `depth` cells in front of the camera (a hand, a muzzle, a book). */
export function viewPoint(camera: FpCamera, sx: number, sy: number, depth = 0.4): { x: number; y: number; z: number } {
  const p = unproject(sx, sy, depth, camera);
  return { x: p.x, y: p.y, z: Math.max(0.05, p.z) };
}

/** Intensity of the pool at the eye and of the flame (plus what a full meter adds to it), per unit of power. */
const POOL_GAIN = 0.95;
const FLAME_GAIN = 0.45;
const FLAME_GAIN_LIT = 0.4;
/**
 * The most light (intensity × the colour's luma) the pool and the flame may give together. Measured: at this level
 * the wall a cell and a half from the hero is warm stone, never limestone tan (HOT_STONE in fp/core).
 */
const HERO_LIGHT_BUDGET = 1.36;

/**
 * The hero's light in the room (the place does not add one: the light is the hero's). At light 0 nothing burns.
 *  - the pool at the eye: its radius follows the light meter, its colour, reach and steadiness the light source
 *    carried (a lantern burns wider and steadier than a torch; with no source at all a weaker belt glow);
 *  - what the view model itself casts, where it is on screen: the flame in the hand, an enchanted blade's glow, a
 *    spell gathering in the palm (their colours relight the walls beside them);
 *  - the flash of a shot or a release, for its frames.
 */
export function addHeroLight(st: Stage, look: HeroLook, view: HeroViewFrame | null): void {
  const meter = st.light;
  if (!(meter > 0)) return;
  const src = heroLightOf(look.ap);
  const carried = src && look.ap.light.kind !== 'weapon' ? src : null;
  const color: RGB = carried?.color ?? [1.25, 0.86, 0.55];
  const reach = carried ? look.ap.light.radiusMul : 0.85;
  const k = Math.min(1, meter / 50);
  // A brighter source (a lantern against the belt torch) gives more light up to the budget, then only more reach:
  // pool and flame together, at their brightest and in this colour, stay under what bleaches stone (see below).
  const asked = carried ? 0.75 + 0.5 * carried.intensity : 0.8;
  const luma = color[0] * 0.3 + color[1] * 0.59 + color[2] * 0.11;
  const power = Math.min(asked, HERO_LIGHT_BUDGET / ((POOL_GAIN + FLAME_GAIN + FLAME_GAIN_LIT * k) * luma));
  const cam = st.camera;
  const fx = Math.cos(cam.angle);
  const fy = Math.sin(cam.angle);
  const eye = cam.eye ?? 0.5;
  // A pool, not a floodlight: it has fallen to the room's night four or five cells out even at radiant. And the
  // hero's light WARMS the stone beside it but never bleaches it: the pool and the flame together stay under
  // HOT_STONE (fp/core), the level where fire-lit stone turns to limestone tan — the mark of a fixture's hot core
  // (a sconce, a campfire), which is how a room's own fires read against the light carried through it.
  const pool: FpLightEx = {
    x: cam.x + fx * 0.04 - fy * 0.16,
    y: cam.y + fy * 0.04 + fx * 0.16,
    z: Math.max(0.05, eye - 0.12),
    radius: heroLightRadius(meter) * reach,
    color,
    intensity: POOL_GAIN * power,
    flicker: carried?.flicker ?? 0.1,
    seed: 7,
    falloff: 1.7,
    shadow: false,
  };
  st.lights.push(pool);
  let flame = false;
  for (const l of view?.lights ?? []) {
    const at = viewPoint(cam, l.sx, l.sy, 0.35);
    if (l.hero) flame = true;
    const lit: FpLightEx = {
      ...at,
      radius: l.hero ? (1.6 + 1.8 * k) * reach : l.radius,
      color: l.color,
      intensity: l.hero ? (FLAME_GAIN + FLAME_GAIN_LIT * k) * power : l.intensity,
      flicker: l.flicker,
      seed: 2 + Math.round(l.sx),
      falloff: 1.3,
      shadow: false,
    };
    st.lights.push(lit);
  }
  if (!flame) {
    // no flame in a hand: the expedition's torch burns at the belt, low on the left
    const belt: FpLightEx = { x: cam.x + fx * 0.3 + fy * 0.45, y: cam.y + fy * 0.3 - fx * 0.45, z: 0.3, radius: (1.6 + 1.8 * k) * reach, color, intensity: (FLAME_GAIN + FLAME_GAIN_LIT * k) * power * 0.7, flicker: 0.12, seed: 2, falloff: 1.3, shadow: false };
    st.lights.push(belt);
  }
  if (view?.flash) {
    const at = viewPoint(cam, GAME_W / 2, GAME_H * 0.7, 0.35);
    const flash: FpLightEx = { ...at, radius: 6, color: view.flash.color, intensity: 1.15 * view.flash.intensity, falloff: 1.25, shadow: false };
    st.lights.push(flash);
  }
}

/** Every clip of the view models that a fight can ask of the hero (warm-up). */
export const HERO_ANIMS: readonly ViewAnimId[] = Object.keys(VIEW_ANIMS) as ViewAnimId[];
