/**
 * The hero in first person: what the game scenes need to know to draw the hands, the carried light and the clips
 * of the hero's actions, derived from the sim hero every composed frame.
 *
 * ADAPTER. The scenes only talk to this module; behind it sits fp/viewmodels. Today that is the six catalog view
 * models picked by weapon type (`renderViewModel`); when fp/viewmodels publishes `deriveHeroAppearance` /
 * `renderHeroView` (board #27) only the bodies of `heroLookOf`, `heroClip` and `heroFrames` change.
 */
import { findItemBase } from '../../../data/items';
import type { BodyPartId, WeaponType } from '../../../data/ids';
import { mainGrip, oneArmFor } from '../../../sim/combat';
import type { Hero, ItemInstance, PartCondition } from '../../../sim/types';
import type { PixelBuffer } from '../../pixel/buffer';
import { LIGHT, type RGB } from '../../pixel/light';
import { drawHands, handsTint, viewModel } from '../../fp/scenes/kit';
import type { Origin, ViewModelAnim, ViewModelFrame, ViewModelId } from '../../fp/viewmodels';
import { handOffset } from './frame';

/** The clips the scenes can ask of the hero (sim `SkillAnim`s and `BodyAnim`s are mapped onto these). */
export type HeroAnim = 'attack' | 'shoot' | 'cast' | 'use_item' | 'guard' | 'dodge' | 'hit' | 'kick' | 'headbutt' | 'bite' | 'punch' | 'stump_bash' | 'shoulder_charge' | 'death';

export interface HeroLight {
  color: RGB;
  /** intensity multiplier of the carried light (a lantern burns steadier and a little brighter than a torch) */
  power: number;
  /** radius multiplier */
  reach: number;
  flicker: number;
}

export interface HeroLook {
  origin: Origin;
  main: ViewModelId | null;
  off: ViewModelId | null;
  /** what the hand holds in the sim (base ids), whether or not there is a view model for it */
  mainBase: string | null;
  offBase: string | null;
  /** the arm cannot hold anything (mangled or severed, no prosthetic) */
  armR: 'ok' | 'ruined';
  armL: 'ok' | 'ruined';
  /** the light the hero carries; null: none (bare hands in the dark still get the meter's glow) */
  light: HeroLight;
  /** the weapon's coating / enchant tints the light it throws when it swings */
  enchant: 'fire' | 'holy' | 'frost' | null;
  /** changes when anything above does */
  key: string;
}

const BY_TYPE: Partial<Record<WeaponType, ViewModelId>> = {
  sword: 'longsword',
  greatsword: 'longsword',
  axe: 'longsword',
  mace: 'longsword',
  spear: 'longsword',
  dagger: 'longsword',
  cleaver: 'longsword',
  scythe: 'gravedigger_shovel',
  shovel: 'gravedigger_shovel',
  firearm: 'flintlock_pistol',
  torch: 'torch',
  lantern: 'lantern',
  catalyst: 'grimoire_catalyst',
};

function modelOf(item: ItemInstance | null | undefined): ViewModelId | null {
  if (!item) return null;
  const type = findItemBase(item.baseId)?.weapon?.type;
  return (type && BY_TYPE[type]) ?? null;
}

const ruined = (c: PartCondition | undefined): boolean => c === 'mangled' || c === 'severed';

const OIL_ENCHANT: Record<string, HeroLook['enchant']> = { fire_oil: 'fire', holy_water: 'holy', frost_resin: 'frost' };
const ENCHANT_LIGHT: Record<NonNullable<HeroLook['enchant']>, RGB> = { fire: [1.3, 0.78, 0.4], holy: [1.2, 1.1, 0.75], frost: [0.7, 0.95, 1.25] };

/**
 * `live`: the hero's parts as PRESENTED by a fight (a limb lost in the action on screen is in the view before the
 * store's hero is taken over).
 */
export function heroLookOf(hero: Hero, live?: readonly { id: string; condition: PartCondition }[]): HeroLook {
  // the limbs as presented by the fight, in a hero the sim's own grip rules can read
  const body = live
    ? { ...hero.body, parts: Object.fromEntries(Object.entries(hero.body.parts).map(([id, p]) => [id, { ...p, condition: live.find((x) => x.id === id)?.condition ?? p.condition }])) as Hero['body']['parts'] }
    : hero.body;
  const now: Hero = live ? { ...hero, body } : hero;
  const eq = hero.inventory.equipment;
  const cond = (id: BodyPartId): PartCondition | undefined => body.parts[id]?.condition;
  const armR = ruined(cond('armR')) && !hero.body.prosthetics.armR ? 'ruined' : 'ok';
  const armL = ruined(cond('armL')) && !hero.body.prosthetics.armL ? 'ruined' : 'ok';
  const mainItem = eq.mainHand ?? null;
  const offItem = eq.offHand ?? null;
  const twoHanded = mainItem ? findItemBase(mainItem.baseId)?.weapon?.hands === 2 : false;
  // which hand swings the weapon is the sim's rule (ADR 0024): as made, taken up by the off hand, a two-hander
  // swung with the one arm left, or not at all
  const grip = mainGrip(now);
  const weapon = modelOf(mainItem);
  let main: ViewModelId | null = null;
  let off: ViewModelId | null = armL === 'ok' && !twoHanded ? modelOf(offItem) : null;
  if (grip === 'main') main = weapon;
  else if (grip === 'off') off = weapon;
  else if (grip === 'oneArm') {
    if (oneArmFor(now) === 'armL') off = weapon;
    else main = weapon;
  }
  if (twoHanded && grip === 'main') off = null;
  const carried = [offItem, mainItem].map((i) => (i ? findItemBase(i.baseId) : undefined)).find((b) => b?.weapon?.type === 'lantern' || b?.weapon?.type === 'torch' || b?.light);
  const lantern = carried?.weapon?.type === 'lantern';
  const censer = carried?.id === 'holy_censer';
  const light: HeroLight = lantern
    ? { color: LIGHT.lantern, power: 1.1, reach: 1.1, flicker: 0.05 }
    : censer
      ? { color: [1.15, 1.05, 0.8], power: 0.9, reach: 0.95, flicker: 0.08 }
      : carried
        ? { color: LIGHT.torch, power: 1, reach: 1, flicker: 0.12 }
        : { color: LIGHT.torch, power: 0.8, reach: 0.9, flicker: 0.1 };
  const enchant = (mainItem?.coating && OIL_ENCHANT[mainItem.coating.oil]) ?? null;
  const origin = hero.origin as Origin;
  return {
    origin,
    main,
    off,
    mainBase: mainItem?.baseId ?? null,
    offBase: offItem?.baseId ?? null,
    armR,
    armL,
    light,
    enchant,
    key: `${origin}|${main}|${off}|${mainItem?.baseId}|${offItem?.baseId}|${armR}|${armL}|${enchant}|${carried?.id ?? ''}`,
  };
}

/** The colour of the glow an enchanted weapon throws on the room while it swings (null: none). */
export function enchantLight(look: HeroLook): RGB | null {
  return look.enchant ? ENCHANT_LIGHT[look.enchant] : null;
}

export interface HeroClip {
  anim: HeroAnim;
  /** which hand plays it; `body`: neither (a kick, a headbutt: the whole view moves) */
  hand: 'main' | 'off' | 'body';
  ms: number;
  /** ms from its start to the blow / release */
  impactMs: number;
}

const ATTACK: HeroClip = { anim: 'attack', hand: 'main', ms: 600, impactMs: 250 };
const CLIPS: Record<HeroAnim, HeroClip> = {
  attack: ATTACK,
  shoot: { anim: 'shoot', hand: 'off', ms: 420, impactMs: 60 },
  // the release matches the fx layer's spell sequence (the sign gathers for 450 ms, then leaves the hand)
  cast: { anim: 'cast', hand: 'off', ms: 750, impactMs: 450 },
  use_item: { anim: 'use_item', hand: 'off', ms: 620, impactMs: 360 },
  guard: { anim: 'guard', hand: 'main', ms: 520, impactMs: 200 },
  dodge: { anim: 'dodge', hand: 'body', ms: 420, impactMs: 120 },
  hit: { anim: 'hit', hand: 'body', ms: 380, impactMs: 0 },
  kick: { anim: 'kick', hand: 'body', ms: 560, impactMs: 260 },
  headbutt: { anim: 'headbutt', hand: 'body', ms: 520, impactMs: 240 },
  bite: { anim: 'bite', hand: 'body', ms: 520, impactMs: 260 },
  punch: { anim: 'punch', hand: 'off', ms: 480, impactMs: 200 },
  stump_bash: { anim: 'stump_bash', hand: 'body', ms: 560, impactMs: 260 },
  shoulder_charge: { anim: 'shoulder_charge', hand: 'body', ms: 620, impactMs: 300 },
  death: { anim: 'death', hand: 'body', ms: 1400, impactMs: 600 },
};

/** Sim animation families (`SkillAnim`) and @mech's `BodyAnim` hints → the hero's clip. */
export function heroAnimOf(anim: string, bodyAnim?: string): HeroAnim {
  if (bodyAnim && bodyAnim !== 'off_hand' && bodyAnim in CLIPS) return bodyAnim as HeroAnim;
  switch (anim) {
    case 'shoot':
    case 'throw':
      return 'shoot';
    case 'cast':
    case 'buff':
    case 'breath':
    case 'shriek':
      return 'cast';
    case 'use_item':
      return 'use_item';
    case 'guard':
      return 'guard';
    case 'dodge':
      return 'dodge';
    case 'hit':
    case 'stagger':
      return 'hit';
    case 'death':
    case 'dead':
      return 'death';
    case 'bite':
      return 'bite';
    default:
      return 'attack';
  }
}

export function heroClip(look: HeroLook, anim: HeroAnim): HeroClip {
  const c = CLIPS[anim];
  if (anim === 'attack') {
    // the weapon swings in whichever hand holds it; bare hands punch
    if (look.main === 'flintlock_pistol') return { ...CLIPS.shoot, hand: 'main' };
    if (!look.main && look.off && look.off !== 'torch' && look.off !== 'lantern' && look.off !== 'grimoire_catalyst') return { ...c, hand: 'off' };
    if (!look.main) return look.armL === 'ok' || look.armR === 'ok' ? CLIPS.punch : CLIPS.headbutt;
    return c;
  }
  if (anim === 'shoot') return look.main === 'flintlock_pistol' ? { ...c, hand: 'main' } : look.off === 'flintlock_pistol' ? c : { ...ATTACK, anim: 'shoot' };
  if (anim === 'cast') return look.off === 'grimoire_catalyst' ? c : { ...c, hand: look.off ? 'off' : 'main' };
  return c;
}

export interface PlayingClip {
  clip: HeroClip;
  /** ms since it started (fight clock) */
  tMs: number;
}

export interface HeroPose {
  /** ambient time (idle sway) */
  tMs: number;
  /** light meter 0..100 */
  light: number;
  clip?: PlayingClip | null;
  /** extra offset of both hands (mind tremor, breathing), whole pixels */
  sway?: { dx: number; dy: number };
}

/** The view-model clip a hero clip plays on the catalog's view models. */
function vmAnim(id: ViewModelId, anim: HeroAnim): ViewModelAnim {
  if (id === 'flintlock_pistol') return anim === 'attack' || anim === 'shoot' ? 'shoot' : 'idle';
  if (id === 'grimoire_catalyst') return anim === 'cast' ? 'cast' : 'idle';
  if (id === 'torch' || id === 'lantern') return anim === 'cast' || anim === 'use_item' || anim === 'guard' ? 'raise_light' : 'idle';
  return anim === 'attack' || anim === 'guard' ? 'attack' : 'idle';
}

/**
 * How far the whole view lurches for a clip without hands (a kick comes up from under the frame, a headbutt
 * throws the camera forward): `[dx, dy]` of the frame and `[dx, dy]` extra of the hands, at clip time `t`.
 */
export function bodyLurch(c: PlayingClip | null | undefined): { view: readonly [number, number]; hands: readonly [number, number] } {
  if (!c) return { view: [0, 0], hands: [0, 0] };
  const { clip, tMs } = c;
  const k = Math.max(0, Math.min(1, tMs / clip.ms));
  const strike = Math.max(0, 1 - Math.abs(tMs - clip.impactMs) / 140);
  const step = (v: number): number => Math.round(v);
  switch (clip.anim) {
    case 'headbutt':
    case 'bite':
      return { view: [0, step(14 * strike)], hands: [0, step(10 * strike)] };
    case 'shoulder_charge':
      return { view: [step(-16 * strike), step(8 * strike)], hands: [step(-20 * strike), step(12 * strike)] };
    case 'kick':
      return { view: [0, step(-6 * strike)], hands: [0, step(14 * strike)] };
    case 'stump_bash':
      return { view: [step(8 * strike), step(4 * strike)], hands: [step(-12 * strike), 0] };
    case 'dodge':
      return { view: [step(-26 * Math.sin(Math.PI * k)), step(8 * Math.sin(Math.PI * k))], hands: [step(-18 * Math.sin(Math.PI * k)), step(16 * Math.sin(Math.PI * k))] };
    case 'hit':
      return { view: [step(5 * (1 - k) * (Math.floor(tMs / 50) % 2 ? 1 : -1)), step(4 * (1 - k))], hands: [0, step(10 * (1 - k))] };
    case 'death':
      return { view: [step(-10 * k), step(60 * k * k)], hands: [0, step(140 * k)] };
    case 'guard':
      return { view: [0, 0], hands: [step(-30 * Math.sin(Math.PI * k)), step(-18 * Math.sin(Math.PI * k))] };
    case 'use_item':
      return { view: [0, 0], hands: [0, step(-14 * Math.sin(Math.PI * k))] };
    default:
      return { view: [0, 0], hands: [0, 0] };
  }
}

/** The hands of the hero for a pose (off hand first). */
export function heroFrames(look: HeroLook, pose: HeroPose): ViewModelFrame[] {
  const out: ViewModelFrame[] = [];
  const playing = pose.clip && pose.clip.tMs < pose.clip.clip.ms ? pose.clip : null;
  const clipFor = (hand: 'main' | 'off', id: ViewModelId): { anim: ViewModelAnim; tMs: number } => {
    if (playing && playing.clip.hand === hand) {
      const anim = vmAnim(id, playing.clip.anim);
      if (anim !== 'idle') return { anim, tMs: playing.tMs };
    }
    return { anim: 'idle', tMs: pose.tMs };
  };
  if (look.off) {
    const c = clipFor('off', look.off);
    out.push(viewModel(look.off, 'off', look.origin, c.anim, c.tMs, pose.light));
  }
  if (look.main) {
    const c = clipFor('main', look.main);
    out.push(viewModel(look.main, 'main', look.origin, c.anim, c.tMs, pose.light));
  }
  return out;
}

/**
 * Where a hand's frame goes in the game frame: its corner (`handOffset`) and, at rest, a step outward and down so
 * the weapon frames the view instead of covering the enemy fan (the 640-wide frame has room at the sides). While
 * the hand plays a clip it comes back in: a swing crosses the frame.
 */
export function handPlace(frame: ViewModelFrame, playing?: PlayingClip | null): readonly [number, number] {
  const [dx, dy] = handOffset(frame);
  const right = dx > 0;
  const busy = playing && playing.clip.hand === (right ? 'main' : 'off') && playing.tMs < playing.clip.ms;
  // 0 while the clip's strike is on screen, 1 at rest; eased over the last third of the clip
  const k = busy ? Math.max(0, (playing.tMs / playing.clip.ms - 0.66) / 0.34) : 1;
  // the left hand keeps further out and lower: the rank-1 enemy stands on that side of the fan
  return [dx + Math.round((right ? 22 : -52) * k), dy + Math.round((right ? 12 : 30) * k)];
}

/** Draw the hero's hands over a rendered game frame. Returns the frames drawn (their `flash` lights the room). */
export function drawHero(frame: PixelBuffer, look: HeroLook, pose: HeroPose): ViewModelFrame[] {
  const hands = heroFrames(look, pose);
  const lurch = bodyLurch(pose.clip && pose.clip.tMs < pose.clip.clip.ms ? pose.clip : null).hands;
  const sx = (pose.sway?.dx ?? 0) + lurch[0];
  const sy = (pose.sway?.dy ?? 0) + lurch[1];
  drawHands(
    frame,
    hands,
    handsTint(pose.light),
    hands.map((h) => {
      const [dx, dy] = handPlace(h, pose.clip);
      return [dx + sx, dy + sy] as const;
    }),
  );
  return hands;
}
