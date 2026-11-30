/**
 * The hero's hands from the v2 pack (ADR 0036, docs/ASSETS_V2.md §2.3): which view model a hand shows, which
 * cel of it a moment asks for, where it hangs, and the lights it carries. Pure functions over the pack; the
 * adapter (hero.ts) swaps the layers of a hand of the procedural view for these, hand by hand.
 *
 * Which items have a v2 model (everything else, and every hand that is not whole, stays procedural):
 *   the lantern carried in the off hand, burning   → `lantern`
 *   a one-handed sword held in the main hand       → `longsword`
 *
 * Clips are named by the procedural `ViewAnimId`s. A hand plays the clip of an action it takes part in; a clip
 * the model lacks falls back inside v2: the strikes stand in for each other (slash / thrust / smash), anything
 * else is the idle loop; a death lowers the hand out of the frame.
 */
import type { HeroAppearance, HeroClip, ViewLight, ViewModelFrame } from '../../fp/viewmodels';
import { v2ViewCel, v2ViewModelDef } from '../../v2/cels';
import type { V2Clip, V2ViewModelDef } from '../../v2/types';

export type V2Hand = 'main' | 'off';

/** The v2 view model each hand shows for a look, if the pack has it and the set is v2. */
export function v2HandModels(ap: HeroAppearance): Partial<Record<V2Hand, V2ViewModelDef>> {
  const out: Partial<Record<V2Hand, V2ViewModelDef>> = {};
  const whole = (hand: V2Hand): boolean => ap.arms[hand].state === 'intact' && ap.arms[hand].canHold;
  // the light carried: a lantern in the off hand, while it burns
  if (ap.light.kind === 'lantern' && ap.light.hand === 'off' && ap.light.lit && whole('off')) {
    const def = v2ViewModelDef('lantern');
    if (def && def.hand === 'off') out.off = def;
  }
  // the weapon: a sword in its own hand, held the ordinary way
  if (ap.main && ap.main.weaponType === 'sword' && ap.main.hands === 1 && !ap.twoHanded && !ap.offHandWield && whole('main')) {
    const def = v2ViewModelDef('longsword');
    if (def && def.hand === 'main') out.main = def;
  }
  return out;
}

const STRIKES: readonly string[] = ['slash', 'thrust', 'smash'];

/** The row a hand plays for a clip of the hero, or null (it stays in its idle loop). */
export function v2HandClip(def: V2ViewModelDef, hand: V2Hand, clip: Pick<HeroClip, 'anim' | 'hand'> | null): { name: string; clip: V2Clip } | null {
  if (!clip || clip.anim === 'idle') return null;
  if (clip.hand !== hand && clip.hand !== 'both') return null;
  const own = def.clips[clip.anim];
  if (own) return { name: clip.anim, clip: own };
  if (STRIKES.includes(clip.anim)) for (const name of STRIKES) if (def.clips[name]) return { name, clip: def.clips[name]! };
  return null;
}

/**
 * The hand whose v2 model plays a clip of the hero: the arm the clip names when its model has a row for it —
 * else, when that arm's model is v2 but has no such row (the lantern arm cannot `block`), the OTHER hand's model
 * if it has that very row (the sword parries). Null: no v2 hand plays it (both keep to their idle loops).
 */
export function v2ActingHand(models: Partial<Record<V2Hand, V2ViewModelDef>>, clip: Pick<HeroClip, 'anim' | 'hand'> | null): V2Hand | null {
  if (!clip || (clip.hand !== 'main' && clip.hand !== 'off')) return null;
  const own = clip.hand;
  const mine = models[own];
  if (mine && v2HandClip(mine, own, clip)) return own;
  const other: V2Hand = own === 'main' ? 'off' : 'main';
  return mine && models[other]?.clips[clip.anim] ? other : null;
}

/** Does the row hold its last frame until the next clip (`"hold": true`)? */
export function v2ClipHolds(def: V2ViewModelDef, hand: V2Hand, clip: Pick<HeroClip, 'anim' | 'hand'> | null): boolean {
  return v2HandClip(def, hand, clip)?.clip.hold === true;
}

/** Length and impact of a v2 row, as the battle timeline needs them. */
export function v2ClipTiming(clip: V2Clip): { ms: number; impactMs: number } {
  return { ms: Math.round((clip.frames * 1000) / clip.fps), impactMs: clip.impactFrame === undefined ? 0 : Math.round((clip.impactFrame * 1000) / clip.fps) };
}

export interface V2HandPose {
  /** ambient time (the idle loop) */
  tMs: number;
  /** the hero's clip in progress and its time */
  clip: { clip: Pick<HeroClip, 'anim' | 'hand' | 'ms'>; tMs: number } | null;
  frameW: number;
  frameH: number;
  /** in a fight: the top row of the HUD deck — the hands hang from it instead of the frame's bottom edge */
  deckTop?: number;
}

const layers = new Map<string, ViewModelFrame>();
const LAYERS_MAX = 256;
const mine = new WeakSet<ViewModelFrame>();

/** Is this layer a v2 cel? (The blit eases the hands' tint for them: they are painted in their own light.) */
export function isV2Layer(layer: ViewModelFrame): boolean {
  return mine.has(layer);
}

/**
 * Which lights of a model are the hero's own carried light, given the kind of light source this hand carries
 * burning (`carried`: `lantern`, `torch`…, or null when this hand carries none). A light that says `"hero": true`
 * is — while its `kind`, if it names one, is the kind carried; when no light of the model says so, its first is.
 */
export function v2HeroLights(def: V2ViewModelDef, carried: string | null): boolean[] {
  if (carried === null) return def.lights.map(() => false);
  const said = def.lights.some((l) => l.hero === true);
  return def.lights.map((l, i) => (said ? l.hero === true : i === 0) && (l.kind === undefined || l.kind === carried));
}

/**
 * The layer of a v2 hand for a pose and the lights it carries (screen points, each on its track for the cel
 * shown); null when its cel is not there. `carried`: see `v2HeroLights`.
 */
export function v2HandLayer(def: V2ViewModelDef, hand: V2Hand, pose: V2HandPose, carried: string | null): { layer: ViewModelFrame; lights: ViewLight[] } | null {
  const playing = v2HandClip(def, hand, pose.clip?.clip ?? null);
  let name = 'idle';
  let frame = 0;
  if (playing && pose.clip) {
    name = playing.name;
    frame = playing.clip.loop ? Math.floor((pose.clip.tMs * playing.clip.fps) / 1000) % playing.clip.frames : Math.min(playing.clip.frames - 1, Math.floor((Math.max(0, pose.clip.tMs) * playing.clip.fps) / 1000));
  } else {
    const idle = def.clips['idle']!;
    frame = Math.floor((Math.max(0, pose.tMs) * idle.fps) / 1000) % idle.frames;
  }
  const cel = v2ViewCel(def.id, name, frame, pose.frameW, pose.frameH);
  if (!cel) return null;
  // above the battle deck in a fight; a death lowers the hand out of the picture (in eight steps)
  // (unless the model is composed with the deck over its bottom: `deckLift: false`)
  let dy = pose.deckTop !== undefined && def.corner.startsWith('bottom') && def.deckLift !== false ? pose.deckTop - pose.frameH : 0;
  if (pose.clip && pose.clip.clip.anim === 'death' && !playing) dy += Math.round((Math.min(8, Math.floor((pose.clip.tMs / Math.max(1, pose.clip.clip.ms)) * 8) + 1) / 8) * def.frameH);
  const key = `${def.id}|${name}|${frame}|${pose.frameW}|${pose.frameH}|${dy}`;
  let layer = layers.get(key);
  if (!layer || layer.buf !== cel.buf) {
    layer = { buf: cel.buf, x: cel.x, y: cel.y + dy, hand, ...(cel.emissive ? { emissive: cel.emissive } : {}) };
    mine.add(layer);
    layers.set(key, layer);
    if (layers.size > LAYERS_MAX) layers.delete(layers.keys().next().value!);
  }
  const own = v2HeroLights(def, carried);
  const lights: ViewLight[] = def.lights.map((l, i) => {
    // the light rides its track: where the flame is on THIS cel of this clip
    const [lx, ly] = l.track?.[name]?.[frame] ?? [l.x, l.y];
    return { sx: layer.x + lx, sy: layer.y + ly, color: l.color, radius: l.radius, intensity: 1, flicker: l.flicker, ...(own[i] ? { hero: true } : {}) };
  });
  return { layer, lights };
}
