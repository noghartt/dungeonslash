/**
 * The hero's hands from the v2 pack (ADR 0036, docs/ASSETS_V2.md §2.3): which view model a hand shows, which
 * cel of it a moment asks for, where it hangs, and the lights it carries. Pure functions over the pack; the
 * adapter (hero.ts) swaps the layers of a hand of the procedural view for these, hand by hand.
 *
 * Which item has which v2 model (every hand that is not whole stays procedural):
 *   an item in a hand → its own model (a relic's or a hint's `model`), else its base's, else its CLASS's
 *     (`V2_CLASS_MODELS`: a sword → `longsword`, a greatsword → `bastard_sword`…) — the first of these the pack
 *     has for that hand: `main` for a one-handed weapon, `both` for a two-handed one (it stands for both arms),
 *     `off` for what the off hand carries; a light source (lantern, torch, censer) only while it burns;
 *   an empty, whole hand → `hand_main` / `hand_off` (the bare fist);
 *   a weapon the off hand took up from a ruined main arm stays procedural.
 *
 * Clips are named by the procedural `ViewAnimId`s. A hand plays the clip of an action it takes part in; a clip
 * the model lacks falls back inside v2: the strikes stand in for each other (slash / thrust / smash), a parry is
 * the block (else a strike), a light source raises its light for a `cast`, anything else is the idle loop; a death lowers the hand out of the frame.
 *
 * Gestures (`v2ClipCast`): a clip that puts the thing in hand aside — drink, use an item, throw, cast with a bare
 * hand, punch — is played by the bare hand of its side (`hand_main` / `hand_off`: rows `drink`, `use_item`,
 * `throw` / `throw_knife`, `cast` / `cast_holy`, `punch`) when the hand's own model has no row for it; `pray` and
 * `bandage` by `hands` (both arms, when both are whole); the body's blows (kick, headbutt, bite, shoulder_charge)
 * by `body_<clip>`, over the hands, in place of the procedural boot / brow / jaws / shoulder.
 */
import type { HeroAppearance, HeroClip, ItemVisual, ViewLight, ViewModelFrame } from '../../fp/viewmodels';
import { v2ViewCel, v2ViewModelDef } from '../../v2/cels';
import { requestV2Files } from '../../v2/resident';
import { v2Active, v2Pack } from '../../v2/store';
import type { V2Clip, V2ViewModelDef } from '../../v2/types';
import { V2_STRIKE_ROWS, relightMirrored, styleStrikeCel, v2StrikeStyle, type ViewCelArt } from './v2-view-art';

export type V2Hand = 'main' | 'off';

/**
 * The class fallbacks of the v2 view models (as `BY_TYPE` of the procedural models): the model an item of a weapon
 * type is drawn with when the pack has none of its own — one-handed first, then two-handed (the hand the model is
 * for decides which applies).
 */
export const V2_CLASS_MODELS: Readonly<Record<string, readonly string[]>> = {
  sword: ['longsword', 'bastard_sword'],
  greatsword: ['bastard_sword', 'zweihander'],
  axe: ['bearded_axe', 'executioner_axe'],
  mace: ['mace', 'warhammer'],
  spear: ['spear', 'halberd'],
  dagger: ['stiletto'],
  scythe: ['war_scythe'],
  cleaver: ['serrated_cleaver'],
  shovel: ['gravedigger_shovel'],
  firearm: ['flintlock_pistol'],
  shield: ['wooden_buckler'],
  torch: ['torch'],
  catalyst: ['grimoire_catalyst'],
  lantern: ['lantern'],
};

/** The bare hands, the two-armed gestures and the body's blows (ids of the pack). */
export const V2_BARE: Readonly<Record<V2Hand, string>> = { main: 'hand_main', off: 'hand_off' };
export const V2_BOTH_HANDS = 'hands';
export const v2BodyModelId = (anim: string): string => `body_${anim}`;

/** Ids of the models an item may be drawn with, best first: its own, its base's, its class's. */
export function v2ItemModelIds(item: Pick<ItemVisual, 'model' | 'baseId' | 'weaponType'>): string[] {
  const out: string[] = [];
  for (const id of [item.model, item.baseId, ...(V2_CLASS_MODELS[item.weaponType ?? ''] ?? [])]) if (id && !out.includes(id)) out.push(id);
  return out;
}

/** A light source carried in a hand: drawn by the pack only while it burns (unlit, the procedural one shows it dark). */
const burnsOnlyLit = (item: ItemVisual): boolean => item.weaponType === 'torch' || item.weaponType === 'lantern' || item.baseId === 'holy_censer';

type Lookup = (id: string) => V2ViewModelDef | undefined;

/**
 * The model ids each hand of a look asks for (`lookup` says which the pack has for which hand: decoded models by
 * default; the warm-up asks the pack's definitions, before anything is decoded).
 */
function pickModels(ap: HeroAppearance, lookup: Lookup): Partial<Record<V2Hand, V2ViewModelDef>> {
  const out: Partial<Record<V2Hand, V2ViewModelDef>> = {};
  const whole = (hand: V2Hand): boolean => ap.arms[hand].state === 'intact' && ap.arms[hand].canHold;
  const first = (ids: readonly string[], hand: V2ViewModelDef['hand']): V2ViewModelDef | undefined => {
    for (const id of ids) {
      const def = lookup(id);
      if (def && def.hand === hand) return def;
    }
    return undefined;
  };
  // the main hand: its weapon held the ordinary way (a two-hander with both arms), or the bare fist
  if (whole('main') && !ap.offHandWield) {
    if (ap.main) {
      if (!burnsOnlyLit(ap.main) || ap.main.lit) {
        const def = first(v2ItemModelIds(ap.main), ap.twoHanded ? 'both' : 'main');
        if (def && (!ap.twoHanded || whole('off'))) out.main = def;
      }
    } else {
      const def = first([V2_BARE.main], 'main');
      if (def) out.main = def;
    }
  }
  // the off hand: what it carries (a light source while it burns), or the bare fist; a two-hander holds it
  if (whole('off') && !ap.twoHanded && !ap.offHandWield) {
    if (ap.off) {
      if (!burnsOnlyLit(ap.off) || ap.off.lit) {
        const def = first(v2ItemModelIds(ap.off), 'off');
        if (def) out.off = def;
      }
    } else {
      const def = first([V2_BARE.off], 'off');
      if (def) out.off = def;
    }
  }
  return out;
}

/**
 * Fetch the sheets of models the pack has but has not decoded (a weapon picked up mid-run, a gesture of the bare
 * hands, a body blow): the hand stays procedural until they arrive, then the art changes once. What is decoded,
 * on its way or failed is not asked again (resident.ts); a sheet evicted since is asked for again.
 */
function askFor(ids: readonly string[]): void {
  if (!v2Active()) return;
  const pack = v2Pack();
  const files: (string | undefined)[] = [];
  for (const id of ids) {
    const def = pack.viewmodels.get(id);
    if (def) files.push(def.file, def.emit);
  }
  if (files.length) requestV2Files(files);
}

/** The v2 view model each hand shows for a look, if the pack has it (decoded) and the set is v2. */
export function v2HandModels(ap: HeroAppearance): Partial<Record<V2Hand, V2ViewModelDef>> {
  const out = pickModels(ap, v2ViewModelDef);
  // what the pack would draw these hands with, decoded or not: anything missing is fetched for next time
  if (v2Active()) askFor(v2HeroModelIds(ap).filter((id) => !v2ViewModelDef(id)));
  return out;
}

/**
 * The view models of the pack this hero shows AT REST (the models of the hands as they are): what the warm-up
 * fetches for a level, from the pack's definitions (nothing need be decoded). The bare hands' gestures, the
 * two-armed `hands` and the body's blows are fetched the first time one is played (the gesture is procedural
 * that once).
 */
export function v2HeroModelIds(ap: HeroAppearance): string[] {
  const pack = v2Pack();
  const lookup: Lookup = (id) => pack.viewmodels.get(id);
  const picked = pickModels(ap, lookup);
  return [...new Set<string>([picked.main?.id, picked.off?.id].filter((x): x is string => !!x))];
}

/** The pack files of view models (sheets and emissive masks). */
export function v2ModelFiles(ids: readonly string[]): string[] {
  const pack = v2Pack();
  const out: string[] = [];
  for (const id of ids) {
    const def = pack.viewmodels.get(id);
    for (const f of def ? [def.file, def.emit] : []) if (f && pack.images.has(f)) out.push(f);
  }
  return out;
}

const STRIKES: readonly string[] = ['slash', 'thrust', 'smash'];
/** clips the bare hand of a side plays in place of a model that has no row for them (the thing in hand is put aside) */
const GESTURES: readonly string[] = ['drink', 'use_item', 'throw', 'cast', 'punch'];
/** clips of both arms that the `hands` model plays */
const BOTH_GESTURES: readonly string[] = ['pray', 'bandage'];
/** the body's blows: a model of their own each (`body_kick`…) */
const BODY_ANIMS: readonly string[] = ['kick', 'headbutt', 'bite', 'shoulder_charge'];

/** The row a hand plays for a clip of the hero, or null (it stays in its idle loop). */
export function v2HandClip(def: V2ViewModelDef, hand: V2Hand, clip: Pick<HeroClip, 'anim' | 'hand'> | null): { name: string; clip: V2Clip } | null {
  if (!clip || clip.anim === 'idle') return null;
  if (clip.hand !== hand && clip.hand !== 'both') return null;
  const own = def.clips[clip.anim];
  if (own) return { name: clip.anim, clip: own };
  if (STRIKES.includes(clip.anim)) for (const name of STRIKES) if (def.clips[name]) return { name, clip: def.clips[name]! };
  // a parry is a beat with the blade: its block, else a strike
  if (clip.anim === 'parry') for (const name of ['block', ...STRIKES]) if (def.clips[name]) return { name, clip: def.clips[name]! };
  // a light held up for a spell (the procedural lantern lifts and flares): its raise, not held
  if (clip.anim === 'cast' && def.clips['raise_light']) return { name: 'raise_light', clip: { ...def.clips['raise_light']!, hold: false } };
  return null;
}

/** A row of a gesture model for a clip: the prop's or element's own row first (`throw_knife`, `cast_holy`). */
function gestureRow(def: V2ViewModelDef, anim: string, variant: string | undefined): { name: string; clip: V2Clip } | null {
  const v = variant ? `${anim}_${variant}` : undefined;
  if (v && def.clips[v]) return { name: v, clip: def.clips[v]! };
  return def.clips[anim] ? { name: anim, clip: def.clips[anim]! } : null;
}

/** What a clip of the hero asks of the v2 pack: the model each hand shows meanwhile and which row plays. */
export interface V2ClipCast {
  /** the model each hand shows while the clip runs (a gesture swaps the bare hand in; `both` models sit in `main`) */
  models: Partial<Record<V2Hand, V2ViewModelDef>>;
  /** the hand whose model plays the clip and the row it plays (null: no v2 hand plays it) */
  acting: { hand: V2Hand; name: string; clip: V2Clip } | null;
  /** a blow of the body: its own model and row, drawn over the hands in place of the procedural body layers */
  body?: { def: V2ViewModelDef; name: string; clip: V2Clip };
}

/**
 * The pack's part in a clip of the hero (`models` = `v2HandModels(ap)`): which hand plays it with which row, the
 * gesture models swapped in for it, a body blow's model. Pure over the decoded pack.
 */
export function v2ClipCast(ap: HeroAppearance, models: Partial<Record<V2Hand, V2ViewModelDef>>, clip: Pick<HeroClip, 'anim' | 'hand' | 'prop'> | null): V2ClipCast {
  if (!clip || clip.anim === 'idle') return { models, acting: null };
  const whole = (hand: V2Hand): boolean => ap.arms[hand].state === 'intact' && ap.arms[hand].canHold;
  // the body's blows: hands as they are, the boot / brow / jaws / shoulder of the pack
  if (clip.hand === 'body') {
    const def = BODY_ANIMS.includes(clip.anim) ? v2ViewModelDef(v2BodyModelId(clip.anim)) : undefined;
    if (!def && BODY_ANIMS.includes(clip.anim)) askFor([v2BodyModelId(clip.anim)]);
    const row = def?.clips[clip.anim];
    return def && row ? { models, acting: null, body: { def, name: clip.anim, clip: row } } : { models, acting: null };
  }
  // two arms at once: prayer and bandaging are the `hands` model's, when neither hand's own model has the row
  if (clip.hand === 'both' && BOTH_GESTURES.includes(clip.anim)) {
    if (!(models.main?.clips[clip.anim] || models.off?.clips[clip.anim]) && whole('main') && whole('off') && !ap.offHandWield) {
      const def = v2ViewModelDef(V2_BOTH_HANDS);
      if (!def) askFor([V2_BOTH_HANDS]);
      const row = def?.hand === 'both' ? def.clips[clip.anim] : undefined;
      if (def && row) return { models: { main: def }, acting: { hand: 'main', name: clip.anim, clip: row } };
    }
    return { models, acting: null };
  }
  const acting = v2ActingHand(models, clip);
  if (acting) {
    const def = models[acting]!;
    const row = def.id === V2_BARE[acting] && GESTURES.includes(clip.anim) ? gestureRow(def, clip.anim, clip.anim === 'cast' ? castElement(ap, acting) : clip.prop) : v2HandClip(def, acting, { ...clip, hand: acting });
    if (row) return { models, acting: { hand: acting, ...row } };
  }
  // a gesture its side's own model cannot make: the bare hand of that side makes it, the thing in hand set aside
  if ((clip.hand === 'main' || clip.hand === 'off') && GESTURES.includes(clip.anim) && whole(clip.hand) && !ap.offHandWield) {
    const side = clip.hand;
    const own = models[side] ?? (side === 'off' && models.main?.hand === 'both' ? models.main : undefined);
    if (own && v2HandClip(own, side, clip)) return { models, acting: null };
    const def = v2ViewModelDef(V2_BARE[side]);
    if (!def) askFor([V2_BARE[side]]);
    const row = def && def.hand === side ? gestureRow(def, clip.anim, clip.anim === 'cast' ? castElement(ap, side) : clip.prop) : null;
    if (def && row) {
      // a two-hander is set aside whole: the bare hand alone
      const next: Partial<Record<V2Hand, V2ViewModelDef>> = models.main?.hand === 'both' ? { [side]: def } : { ...models, [side]: def };
      return { models: next, acting: { hand: side, ...row } };
    }
  }
  return { models, acting: null };
}

/** The element of a spell cast by a hand, as the procedural hands colour it (the item's charge, else the origin's). */
function castElement(ap: HeroAppearance, side: V2Hand): string {
  return (side === 'main' ? ap.main : ap.off)?.enchant?.element ?? (ap.origin === 'templar' ? 'holy' : 'void');
}

/**
 * The hand whose v2 model plays a clip of the hero: the arm the clip names when its model has a row for it —
 * else, when that arm's model is v2 but has no such row (the lantern arm cannot `block`), the OTHER hand's model
 * if it has that very row (the sword parries). Null: no v2 hand plays it (both keep to their idle loops).
 */
export function v2ActingHand(models: Partial<Record<V2Hand, V2ViewModelDef>>, clip: Pick<HeroClip, 'anim' | 'hand'> | null): V2Hand | null {
  if (!clip || (clip.hand !== 'main' && clip.hand !== 'off')) return null;
  const own = clip.hand;
  // a two-hander (`both`, kept in `main`) is both arms: it plays what either arm is asked to
  if (models.main?.hand === 'both') return v2HandClip(models.main, 'main', { ...clip, hand: 'main' }) ? 'main' : null;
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
  /** the row this hand plays for the clip (from `v2ClipCast`); absent: the hand's own row for it, if any */
  row?: { name: string; clip: V2Clip } | null;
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
  const playing = pose.row !== undefined ? pose.row : v2HandClip(def, hand, pose.clip?.clip ?? null);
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
  const art = v2CelArt(def, name, frame, cel);
  // above the battle deck in a fight; a death lowers the hand out of the picture (in eight steps)
  // (unless the model is composed with the deck over its bottom: `deckLift: false`)
  let dy = pose.deckTop !== undefined && def.corner.startsWith('bottom') && def.deckLift !== false ? pose.deckTop - pose.frameH : 0;
  if (pose.clip && pose.clip.clip.anim === 'death' && !playing) dy += Math.round((Math.min(8, Math.floor((pose.clip.tMs / Math.max(1, pose.clip.clip.ms)) * 8) + 1) / 8) * def.frameH);
  const key = `${def.id}|${name}|${frame}|${pose.frameW}|${pose.frameH}|${dy}`;
  let layer = layers.get(key);
  if (!layer || layer.buf !== art.buf) {
    layer = { buf: art.buf, x: cel.x, y: cel.y + dy, hand: def.hand === 'both' ? 'both' : hand, ...(art.emissive ? { emissive: art.emissive } : {}) };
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

/**
 * What code does to a cel before it is shown (v2-view-art.ts): a row painted for the other hand and mirrored is
 * lit from its own side, a strike is drawn in the look of its weapon's class.
 */
export function v2CelArt(def: V2ViewModelDef, row: string, frame: number, cel: ViewCelArt): ViewCelArt {
  let art: ViewCelArt = cel;
  if (def.clips[row]?.mirrored?.includes(frame)) art = relightMirrored(art);
  if (V2_STRIKE_ROWS.has(row)) {
    const style = v2StrikeStyle(def.id, V2_CLASS_MODELS);
    if (style) art = styleStrikeCel(art, style);
  }
  return art;
}

/**
 * The layer of a blow of the body (`body_kick`…) at a time of its clip, placed by its corner; tagged `body` like the
 * procedural boot / brow / jaws / shoulder it stands in for. Null when its cel is not there.
 */
export function v2BodyLayer(def: V2ViewModelDef, row: { name: string; clip: V2Clip }, tMs: number, frameW: number, frameH: number): ViewModelFrame | null {
  const frame = Math.min(row.clip.frames - 1, Math.floor((Math.max(0, tMs) * row.clip.fps) / 1000));
  const cel = v2ViewCel(def.id, row.name, frame, frameW, frameH);
  if (!cel) return null;
  const key = `${def.id}|${row.name}|${frame}|${frameW}|${frameH}|body`;
  let layer = layers.get(key);
  if (!layer || layer.buf !== cel.buf) {
    layer = { buf: cel.buf, x: cel.x, y: cel.y, hand: 'body', ...(cel.emissive ? { emissive: cel.emissive } : {}) };
    mine.add(layer);
    layers.set(key, layer);
    if (layers.size > LAYERS_MAX) layers.delete(layers.keys().next().value!);
  }
  return layer;
}
