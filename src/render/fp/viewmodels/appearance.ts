// What the hero looks like from behind their own eyes: a pure, DOM-free reading of the sim state.
//
//   deriveHeroAppearance(hero, ctx?) -> HeroAppearance
//
// Everything the first-person layers need about the hero comes out of this one function, so the view models
// (render/fp/viewmodels), the combat fx (render/fp/fx), the mind fx and the UI doll all agree on the same facts:
// which item each hand holds and how it should look (base, rarity, unique, wear, blood, runes), what the weapon
// is enchanted with (glow + particles + light), what gives light, what each arm looks like (sleeve and glove from
// the equipped chest / hands armour, intact / mangled / bandaged / stump / prosthetic) and the state of the mind.
//
// Contract (sim/types HeroInventory): `mainHand` is held by `armR`, `offHand` by `armL`.
// No rendering here, no randomness: the same hero always derives the same appearance.

import type {
  AfflictionId,
  ArmId,
  ItemBaseId,
  LegId,
  OilId,
  OriginId,
  ProstheticId,
  Rarity,
  RuneId,
  StatusId,
  TagId,
  TraumaId,
  VirtueId,
  WeaponType,
} from '../../../data/ids';
import { findAffix } from '../../../data/affixes';
import { findItemBase, findRelic } from '../../../data/items';
import { usableHands } from '../../../sim/body';
import { beltLantern } from '../../../sim/items';
import type { Body, Combatant, Hero, ItemInstance, PartCondition, StatusInstance } from '../../../sim/types';
import type { RGB } from '../../pixel/light';
import type { RampName } from '../../pixel/palette';

// ---- vocabulary ---------------------------------------------------------------------------------------------------

/** What a weapon (or a hand) can be charged with. `poison` is blight / bile, `void` is occult, `curse` a cursed item. */
export const FP_ELEMENTS = ['fire', 'frost', 'shock', 'blood', 'holy', 'poison', 'void', 'curse'] as const;
export type FpElement = (typeof FP_ELEMENTS)[number];

export type EnchantParticle = 'embers' | 'frost_motes' | 'sparks' | 'blood_drips' | 'holy_motes' | 'bile_drips' | 'void_wisps' | 'curse_smoke';

/** How an element reads on screen: the same table drives the blade glow, the particles and the light it casts. */
export interface ElementStyle {
  /** palette ramp of the glow (core = its two brightest steps) */
  ramp: RampName;
  /** light colour multiplier (FpLight.color) */
  light: RGB;
  /** light radius in cells at intensity 1 */
  radius: number;
  flicker: number;
  particle: EnchantParticle;
}

export const ELEMENT_STYLE: Record<FpElement, ElementStyle> = {
  fire: { ramp: 'gold', light: [1.2, 0.86, 0.5], radius: 2.4, flicker: 0.22, particle: 'embers' },
  frost: { ramp: 'teal', light: [0.55, 0.95, 1.05], radius: 2.0, flicker: 0.05, particle: 'frost_motes' },
  shock: { ramp: 'steel', light: [0.85, 0.95, 1.2], radius: 2.2, flicker: 0.45, particle: 'sparks' },
  blood: { ramp: 'blood', light: [1.1, 0.25, 0.22], radius: 1.8, flicker: 0.12, particle: 'blood_drips' },
  holy: { ramp: 'gold', light: [1.2, 1.1, 0.8], radius: 2.8, flicker: 0.04, particle: 'holy_motes' },
  poison: { ramp: 'sick', light: [0.6, 1.0, 0.35], radius: 1.8, flicker: 0.1, particle: 'bile_drips' },
  void: { ramp: 'violet', light: [0.75, 0.45, 1.1], radius: 2.0, flicker: 0.16, particle: 'void_wisps' },
  curse: { ramp: 'violet', light: [0.5, 0.3, 0.7], radius: 1.4, flicker: 0.3, particle: 'curse_smoke' },
};

export type EnchantSource = 'buff' | 'oil' | 'rune' | 'relic' | 'affix' | 'base' | 'cursed';

export interface WeaponEnchant {
  element: FpElement;
  source: EnchantSource;
  /** 0..1: how strongly it glows (an oil or a buff burns hot, a tag on the base only smoulders) */
  intensity: number;
  /** weaker second charge (a flame rune on a holy blade), drawn as rune colour only */
  secondary?: FpElement;
}

/** Decoration vocabulary a model may honour (unknown values fall back to the model's default). */
export type Engraving = 'none' | 'fuller_lines' | 'script' | 'thorns' | 'runes' | 'scales' | 'eyes' | 'filigree' | 'skulls' | 'waves' | 'tally' | 'teeth' | 'veins' | 'cracks' | 'stars' | 'chains' | 'coins';

/** Optional, additive hint on a RelicDef / ItemBaseDef (`visual: { glow, engraving, palette, gem }`) from data/items. */
export interface ItemVisualHint {
  glow?: string;
  engraving?: string;
  palette?: string | readonly string[];
  gem?: string;
  /** one line for the artist (sim `ItemVisual.shape`) */
  shape?: string;
  /** view model to use instead of the base's own (a whip on a spear base…) */
  model?: string;
}

/** One held item, resolved for drawing. */
export interface ItemVisual {
  instanceId: string;
  baseId: ItemBaseId;
  /** view model id: the base id, a relic id that has its own model, or the hint's `model` */
  model: string;
  name: string;
  weaponType: WeaponType | null;
  hands: 1 | 2;
  rarity: Rarity;
  relicId: string | null;
  /** stable per-instance seed: notches, rust blotches and stains never move between frames or sessions */
  seed: number;
  ilvl: number;
  tags: readonly TagId[];
  affixIds: readonly string[];
  /** 0 plain · 1 trimmed (magic) · 2 ornate (rare / cursed) · 3 masterwork (relic) */
  ornament: 0 | 1 | 2 | 3;
  /** 0..1 rust, pitting, notches (high on a rusted shortsword and low-level commons, none on relics) */
  wear: number;
  /** 0..1 old blood dried on the business end (blood tag, serrated / sanguine affixes, `ctx.bloodied`) */
  bloodied: number;
  engraving: Engraving;
  /** ramp of the pommel / guard gem, when there is one */
  gem: RampName | null;
  /** a unique's own ramps: [body metal / main material, fittings, accent] (null = the base's materials) */
  palette: readonly RampName[] | null;
  /** rune sockets as fitted (null = empty socket, still drawn as a hollow) */
  sockets: readonly (RuneId | null)[];
  coating: OilId | null;
  enchant: WeaponEnchant | null;
  /** it burns / shines by itself (torch, lantern, censer) */
  lit: boolean;
  hint: ItemVisualHint | null;
}

export type SleeveKind = 'bare' | 'rags' | 'robe' | 'leather' | 'coat' | 'mail' | 'plate' | 'vestment' | 'tabard' | 'canvas';
export type GloveKind = 'bare' | 'wraps' | 'leather' | 'mail' | 'plate';

/**
 * `intact` ok · `mangled` at 0 HP and useless (torn open, fingers broken) · `bandaged` mangled but field-treated ·
 * `stump` severed and raw · `stump_bandaged` severed and dressed · `prosthetic` severed with a fitted hook / arm.
 */
export type LimbVisualState = 'intact' | 'mangled' | 'bandaged' | 'stump' | 'stump_bandaged' | 'prosthetic';

export interface ArmVisual {
  arm: ArmId;
  state: LimbVisualState;
  /** the arm can hold what is in its slot (sim/body `usableHands`) */
  canHold: boolean;
  prosthetic: ProstheticId | null;
  sleeve: SleeveKind;
  glove: GloveKind;
  /** base id of the equipped chest / hands item (null = none) and their rarity, for trims */
  chestBase: ItemBaseId | null;
  handsBase: ItemBaseId | null;
  chestRarity: Rarity | null;
  handsRarity: Rarity | null;
  /** relic ids of the chest / hands item (uniques have their own sleeve and glove) */
  chestRelic: string | null;
  handsRelic: string | null;
  /** 0..1 fresh blood on the limb: its missing HP, a bleed on it, an undressed stump */
  bloody: number;
  bleeding: boolean;
  fractured: boolean;
  /** statuses that sit on the skin (burn, frostbite, blight) for tints and particles */
  afflictedBy: readonly FpElement[];
}

export interface LegVisual {
  leg: LegId;
  state: LimbVisualState;
  prosthetic: ProstheticId | null;
  /** 'plate' | 'leather' | 'cloth' from the legs / feet armour */
  boot: 'bare' | 'cloth' | 'leather' | 'plate';
}

export type LightSourceKind = 'torch' | 'lantern' | 'belt_lantern' | 'censer' | 'weapon' | 'none';

export interface HeroLightVisual {
  kind: LightSourceKind;
  /** the item that gives it, resolved for drawing (a belt-hung lantern is drawn on the hip) */
  item: ItemVisual | null;
  baseId: ItemBaseId | null;
  relicId: string | null;
  /** which hand holds it ('belt' = hung, no hand) */
  hand: 'main' | 'off' | 'belt' | null;
  color: RGB;
  /** multiplies the light-meter radius of the hero light (1 = STYLE §5 `1.2 + 4.8·m` cells) */
  radiusMul: number;
  /** radius in cells at a full light meter (6 × radiusMul; a glowing weapon alone: its element's radius) */
  radius: number;
  /** 0..1 */
  intensity: number;
  flicker: number;
  /** burning (false at light meter 0 or without a source) */
  lit: boolean;
}

/** `calm` < 50 · `tense` < 100 · `breaking` ≥ 100 without a resolve · `afflicted` · `virtuous` */
export type MindBand = 'calm' | 'tense' | 'breaking' | 'afflicted' | 'virtuous';

export interface MindVisual {
  stress: number;
  /** 0..1 of STRESS_MAX */
  stress01: number;
  band: MindBand;
  affliction: AfflictionId | null;
  virtue: VirtueId | null;
  traumas: readonly TraumaId[];
  /** hand tremor amplitude in px (0, 1 or 2) for the idle sway */
  tremor: 0 | 1 | 2;
}

/** The improvised blunt attacks of a hero who cannot hold a weapon (sim: @mech). */
export type ImprovisedAttack = 'punch' | 'stump_bash' | 'kick' | 'headbutt' | 'bite' | 'shoulder_charge';

export interface HeroAppearance {
  origin: OriginId;
  /** right arm / main hand, left arm / off hand; null = empty hand (or the arm cannot hold it: see `stowed`) */
  main: ItemVisual | null;
  off: ItemVisual | null;
  /** equipped but not held because the arm is mangled / severed: drawn nowhere, listed for the UI */
  stowed: readonly ItemVisual[];
  twoHanded: boolean;
  /** the off hand holds the MAIN-hand weapon (its own arm is ruined, the off slot was empty): attacks use the off arm */
  offHandWield: boolean;
  arms: { main: ArmVisual; off: ArmVisual };
  legs: { left: LegVisual; right: LegVisual };
  light: HeroLightVisual;
  mind: MindVisual;
  /** statuses on the hero (fight ones too when a combatant is passed) */
  statuses: readonly StatusId[];
  deathsDoor: boolean;
  /** HP of the whole body, 0..1 (pain: flinch strength, blood on the sleeves) */
  hp01: number;
  /** what the hero can still hit with when no weapon can be held, best first */
  improvised: readonly ImprovisedAttack[];
}

export interface AppearanceContext {
  /** the hero's combatant during a fight: its statuses and buffs are read on top of `hero.statuses` */
  combatant?: Pick<Combatant, 'statuses' | 'buffs' | 'hp' | 'maxHp'>;
  /** live overrides for scenes that track the fight themselves (same meaning as the combatant's fields) */
  parts?: readonly { id: string; condition: PartCondition }[];
  statuses?: readonly (StatusId | StatusInstance)[];
  buffs?: readonly (string | { name: string; bonus?: Combatant['buffs'][number]['bonus']; positive?: boolean })[];
  /** light meter 0..100 (default 100): at 0 nothing burns */
  light?: number;
  /** 0..1 fresh gore on the weapon from this fight (the scene counts kills / hits; the sim does not track it) */
  bloodied?: number;
  /** max HP for `hp01` outside fights (default: Σ part hp is shown as 1) */
  maxHp?: number;
}

// ---- tables -------------------------------------------------------------------------------------------------------

const OIL_ELEMENT: Record<OilId, FpElement> = { fire_oil: 'fire', holy_water: 'holy', frost_resin: 'frost' };
const RUNE_ELEMENT: Record<RuneId, FpElement> = {
  rune_flame: 'fire',
  rune_frost: 'frost',
  rune_storm: 'shock',
  rune_blood: 'blood',
  rune_holy: 'holy',
  rune_void: 'void',
};
/** tag → element, strongest claim first (silver / bone / hunter / iron do not glow) */
const TAG_ELEMENT: readonly (readonly [TagId, FpElement])[] = [
  ['flame', 'fire'],
  ['frost', 'frost'],
  ['storm', 'shock'],
  ['holy', 'holy'],
  ['void', 'void'],
  ['blood', 'blood'],
];
const STATUS_ELEMENT: Partial<Record<StatusId, FpElement>> = { burn: 'fire', frostbite: 'frost', shocked: 'shock', blight: 'poison', bleed: 'blood' };
/** words a data `visual.glow` hint may use → element */
const GLOW_WORD: Record<string, FpElement> = {
  fire: 'fire', flame: 'fire', ember: 'fire', burn: 'fire',
  frost: 'frost', ice: 'frost', moon: 'frost', moonlight: 'frost', teal: 'frost', ghost: 'frost',
  shock: 'shock', storm: 'shock', lightning: 'shock',
  blood: 'blood', crimson: 'blood', gore: 'blood',
  holy: 'holy', gold: 'holy', sacred: 'holy', sun: 'holy',
  poison: 'poison', blight: 'poison', bile: 'poison', rot: 'poison', sick: 'poison', plague: 'poison',
  void: 'void', occult: 'void', violet: 'void', eldritch: 'void', arcane: 'void',
  curse: 'curse', cursed: 'curse', shadow: 'curse',
};
const ENGRAVINGS: readonly Engraving[] = ['none', 'fuller_lines', 'script', 'thorns', 'runes', 'scales', 'eyes', 'filigree', 'skulls', 'waves', 'tally', 'teeth', 'veins', 'cracks', 'stars', 'chains', 'coins'];
/** data spellings (sim `VisualEngraving`) that differ from ours */
const ENGRAVING_ALIAS: Record<string, Engraving> = { scripture: 'script' };
const RAMPS: readonly RampName[] = ['stone', 'bone', 'blood', 'rust', 'flesh', 'gold', 'sick', 'violet', 'teal', 'steel'];

const SLEEVE_BY_CHEST: Record<string, SleeveKind> = {
  tattered_robe: 'rags',
  leather_jerkin: 'leather',
  chainmail: 'mail',
  hunter_coat: 'coat',
  plate_cuirass: 'plate',
  occult_vestments: 'vestment',
};
const SLEEVE_BY_ORIGIN: Record<OriginId, SleeveKind> = { templar: 'tabard', hunter: 'coat', occultist: 'robe', gravedigger: 'canvas' };
const GLOVE_BY_HANDS: Record<string, GloveKind> = { leather_gloves: 'leather', chain_gauntlets: 'mail', plate_gauntlets: 'plate' };
/** what the bare origin wears on its hands when the `hands` slot is empty */
const GLOVE_BY_ORIGIN: Record<OriginId, GloveKind> = { templar: 'leather', hunter: 'leather', occultist: 'bare', gravedigger: 'wraps' };

const LIGHT_COLOR: Record<Exclude<LightSourceKind, 'none' | 'weapon'>, RGB> = {
  torch: [1.15, 0.98, 0.8],
  lantern: [1.1, 1.0, 0.82],
  belt_lantern: [1.1, 1.0, 0.82],
  censer: [1.05, 0.95, 0.85],
};

// ---- helpers ------------------------------------------------------------------------------------------------------

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** FNV-1a, 32 bit: a stable seed from an instance id. */
export function seedOf(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function hintOf(item: ItemInstance): ItemVisualHint | null {
  const relic = item.relicId ? (findRelic(item.relicId) as { visual?: ItemVisualHint } | undefined) : undefined;
  const base = findItemBase(item.baseId) as { visual?: ItemVisualHint } | undefined;
  const v = relic?.visual ?? base?.visual;
  return v && typeof v === 'object' ? v : null;
}

function tagsOf(item: ItemInstance): TagId[] {
  const set = new Set<TagId>(findItemBase(item.baseId)?.tags ?? []);
  for (const a of item.affixes) {
    const t = findAffix(a.affixId)?.addsTag;
    if (t) set.add(t);
  }
  if (item.relicId) for (const t of findRelic(item.relicId)?.extraTags ?? []) set.add(t);
  return [...set];
}

/** A glow word of a data hint → element (undefined = not a known word). */
export function elementOfWord(word: string | undefined): FpElement | undefined {
  if (!word) return undefined;
  const w = word.toLowerCase();
  if ((FP_ELEMENTS as readonly string[]).includes(w)) return w as FpElement;
  return GLOW_WORD[w];
}

function enchantOf(item: ItemInstance, tags: readonly TagId[], hint: ItemVisualHint | null, buffs: readonly FpElement[]): WeaponEnchant | null {
  const claims: WeaponEnchant[] = [];
  for (const e of buffs) claims.push({ element: e, source: 'buff', intensity: 1 });
  if (item.coating && item.coating.fightsLeft > 0) claims.push({ element: OIL_ELEMENT[item.coating.oil], source: 'oil', intensity: 0.9 });
  for (const r of item.sockets ?? []) if (r) claims.push({ element: RUNE_ELEMENT[r], source: 'rune', intensity: 0.75 });
  const hinted = elementOfWord(hint?.glow);
  // a unique's own glow is its identity: it outranks runes and affixes (a buff or an oil still shows on top)
  if (hinted) claims.splice(claims.findIndex((c) => c.source !== 'buff' && c.source !== 'oil') >>> 0, 0, { element: hinted, source: 'relic', intensity: 0.85 });
  const baseTags = new Set<TagId>(findItemBase(item.baseId)?.tags ?? []);
  for (const [tag, el] of TAG_ELEMENT) {
    if (!tags.includes(tag)) continue;
    if (!baseTags.has(tag)) claims.push({ element: el, source: item.relicId ? 'relic' : 'affix', intensity: item.relicId ? 0.8 : 0.55 });
  }
  if (item.rarity === 'cursed') claims.push({ element: 'curse', source: 'cursed', intensity: 0.5 });
  if (claims.length === 0) return null;
  const first = claims[0]!;
  const second = claims.find((c) => c.element !== first.element);
  return second ? { ...first, secondary: second.element } : first;
}

function engravingOf(item: ItemInstance, tags: readonly TagId[], hint: ItemVisualHint | null, seed: number): Engraving {
  const h = hint?.engraving?.toLowerCase();
  if (h && ENGRAVING_ALIAS[h]) return ENGRAVING_ALIAS[h]!;
  if (h && (ENGRAVINGS as readonly string[]).includes(h)) return h as Engraving;
  if (item.rarity === 'common') return 'none';
  if (item.sockets?.some(Boolean)) return 'runes';
  if (item.rarity === 'cursed') return seed & 1 ? 'eyes' : 'thorns';
  if (tags.includes('holy')) return 'script';
  if (tags.includes('void')) return 'eyes';
  if (tags.includes('blood')) return 'thorns';
  if (tags.includes('bone')) return 'skulls';
  if (tags.includes('frost') || tags.includes('storm')) return 'waves';
  if (tags.includes('hunter')) return 'tally';
  return item.rarity === 'magic' ? 'fuller_lines' : item.rarity === 'relic' ? 'filigree' : 'scales';
}

function gemOf(item: ItemInstance, tags: readonly TagId[], hint: ItemVisualHint | null, enchant: WeaponEnchant | null): RampName | null {
  const g = hint?.gem?.toLowerCase();
  if (g) {
    if ((RAMPS as readonly string[]).includes(g)) return g as RampName;
    const e = elementOfWord(g);
    if (e) return ELEMENT_STYLE[e].ramp;
  }
  if (item.rarity === 'common' || item.rarity === 'magic') return null;
  if (enchant) return ELEMENT_STYLE[enchant.element].ramp;
  if (item.rarity === 'cursed') return 'violet';
  if (tags.includes('silver')) return 'teal';
  return item.rarity === 'relic' ? 'blood' : 'gold';
}

function paletteOf(hint: ItemVisualHint | null): RampName[] | null {
  const p = hint?.palette;
  if (!p) return null;
  const list = (typeof p === 'string' ? [p] : [...p]).filter((r): r is RampName => (RAMPS as readonly string[]).includes(r));
  return list.length ? list : null;
}

const WEAR_BY_RARITY: Record<Rarity, number> = { common: 0.34, magic: 0.2, rare: 0.1, cursed: 0.42, relic: 0 };
const ORNAMENT: Record<Rarity, 0 | 1 | 2 | 3> = { common: 0, magic: 1, rare: 2, cursed: 2, relic: 3 };
const BLOODY_AFFIX = new Set(['serrated', 'sanguine', 'of_the_leech', 'of_slaughter', 'flaying', 'cruel', 'of_the_executioner', 'of_the_open_vein', 'of_the_flayed']);

/** Resolve one item instance for drawing (also used by the catalog to preview loose items). */
export function deriveItemVisual(item: ItemInstance, opts: { buffs?: readonly FpElement[]; bloodied?: number; light?: number } = {}): ItemVisual {
  const base = findItemBase(item.baseId);
  const hint = hintOf(item);
  const tags = tagsOf(item);
  const seed = seedOf(item.id);
  const enchant = enchantOf(item, tags, hint, opts.buffs ?? []);
  const ilvl = Math.max(1, item.ilvl || 1);
  let wear = WEAR_BY_RARITY[item.rarity] - Math.min(0.25, (ilvl - 1) * 0.08) + ((seed >>> 8) & 15) / 100;
  if (item.baseId === 'rusted_shortsword') wear = Math.max(wear, 0.85);
  if (item.rarity === 'relic') wear = 0;
  let blood = opts.bloodied ?? 0;
  if (tags.includes('blood')) blood = Math.max(blood, 0.45);
  if (item.affixes.some((a) => BLOODY_AFFIX.has(a.affixId))) blood = Math.max(blood, 0.6);
  const type = base?.weapon?.type ?? null;
  const selfLit = type === 'torch' || type === 'lantern' || item.baseId === 'holy_censer';
  return {
    instanceId: item.id,
    baseId: item.baseId,
    model: hint?.model ?? item.relicId ?? item.baseId,
    name: item.name ?? (item.relicId ? findRelic(item.relicId)?.name : undefined) ?? base?.name ?? item.baseId,
    weaponType: type,
    hands: base?.weapon?.hands ?? 1,
    rarity: item.rarity,
    relicId: item.relicId ?? null,
    seed,
    ilvl,
    tags,
    affixIds: item.affixes.map((a) => a.affixId),
    ornament: ORNAMENT[item.rarity],
    wear: clamp01(wear),
    bloodied: clamp01(blood),
    engraving: engravingOf(item, tags, hint, seed),
    gem: gemOf(item, tags, hint, enchant),
    palette: paletteOf(hint),
    sockets: item.sockets ? [...item.sockets] : [],
    coating: item.coating && item.coating.fightsLeft > 0 ? item.coating.oil : null,
    enchant,
    lit: selfLit && (opts.light ?? 100) > 0,
    hint,
  };
}

function limbState(body: Body, part: ArmId | LegId): LimbVisualState {
  const c = body.parts[part].condition;
  if (c === 'ok') return 'intact';
  const wound = body.wounds.find((w) => w.part === part && w.type === (c === 'mangled' ? 'mangled' : 'severed'));
  if (c === 'mangled') return wound?.treated ? 'bandaged' : 'mangled';
  if (body.prosthetics[part]) return 'prosthetic';
  return wound?.treated ? 'stump_bandaged' : 'stump';
}

function armVisual(hero: Hero, arm: ArmId, canHold: boolean, statuses: readonly StatusInstance[], maxHp: number | undefined): ArmVisual {
  const { body, inventory, origin } = hero;
  const chest = inventory.equipment.chest;
  const hands = inventory.equipment.hands;
  const state = limbState(body, arm);
  const part = body.parts[arm];
  const bleeding = statuses.some((s) => s.status === 'bleed' && s.part === arm) || state === 'stump';
  // the arm's own max HP is 14 % of the body's (BODY_PART_HP_SHARE); without it, only wounds make blood
  const partMax = maxHp ? Math.max(1, Math.round(maxHp * 0.14)) : 0;
  let bloody = partMax ? clamp01(1 - part.hp / partMax) * 0.7 : 0;
  if (state === 'stump') bloody = 1;
  else if (state === 'mangled') bloody = Math.max(bloody, 0.45);
  else if (state === 'bandaged' || state === 'stump_bandaged') bloody = Math.max(bloody, 0.3);
  if (bleeding) bloody = Math.max(bloody, 0.55);
  const afflictedBy: FpElement[] = [];
  for (const s of statuses) {
    const e = STATUS_ELEMENT[s.status];
    if (e && e !== 'blood' && (s.part === undefined || s.part === arm) && !afflictedBy.includes(e)) afflictedBy.push(e);
  }
  return {
    arm,
    state,
    canHold,
    prosthetic: body.prosthetics[arm] ?? null,
    sleeve: (chest && SLEEVE_BY_CHEST[chest.baseId]) || (chest ? 'leather' : SLEEVE_BY_ORIGIN[origin]),
    glove: (hands && GLOVE_BY_HANDS[hands.baseId]) || (hands ? 'leather' : GLOVE_BY_ORIGIN[origin]),
    chestBase: chest?.baseId ?? null,
    handsBase: hands?.baseId ?? null,
    chestRarity: chest?.rarity ?? null,
    handsRarity: hands?.rarity ?? null,
    chestRelic: chest?.relicId ?? null,
    handsRelic: hands?.relicId ?? null,
    bloody,
    bleeding,
    fractured: body.wounds.some((w) => w.type === 'fracture' && w.part === arm),
    afflictedBy,
  };
}

function legVisual(hero: Hero, leg: LegId): LegVisual {
  const eq = hero.inventory.equipment;
  const b = eq.feet?.baseId ?? eq.legs?.baseId;
  const boot: LegVisual['boot'] = !b ? 'bare' : b === 'iron_sabatons' || b === 'plate_greaves' ? 'plate' : b === 'cloth_trousers' ? 'cloth' : 'leather';
  return { leg, state: limbState(hero.body, leg), prosthetic: hero.body.prosthetics[leg] ?? null, boot };
}

function mindVisual(hero: Hero, stress: number): MindVisual {
  const m = hero.mind;
  const band: MindBand = m.affliction ? 'afflicted' : m.virtue ? 'virtuous' : stress >= 100 ? 'breaking' : stress >= 50 ? 'tense' : 'calm';
  const shaky = m.affliction === 'fearful' || m.affliction === 'paranoid' || m.affliction === 'frenzied';
  const tremor: 0 | 1 | 2 = m.virtue ? 0 : shaky || stress >= 150 ? 2 : stress >= 75 || m.affliction ? 1 : 0;
  return { stress, stress01: clamp01(stress / 200), band, affliction: m.affliction, virtue: m.virtue, traumas: [...m.traumas], tremor };
}

function lightVisual(main: ItemVisual | null, off: ItemVisual | null, hungItem: ItemInstance | null, light: number): HeroLightVisual {
  const hung = hungItem ? deriveItemVisual(hungItem, { light }) : null;
  const none: HeroLightVisual = { kind: 'none', item: null, baseId: null, relicId: null, hand: null, color: [1, 1, 1], radiusMul: 0, radius: 0, intensity: 0, flicker: 0, lit: false };
  const held = [off, main].find((v) => v && (v.weaponType === 'torch' || v.weaponType === 'lantern' || v.baseId === 'holy_censer'));
  const of = (kind: Exclude<LightSourceKind, 'none' | 'weapon'>, v: ItemVisual, hand: HeroLightVisual['hand']): HeroLightVisual => {
    const tint = elementOfWord(v.hint?.glow ?? undefined);
    return {
      kind,
      item: v,
      baseId: v.baseId,
      relicId: v.relicId ?? null,
      hand,
      color: v.relicId === 'the_everburning_brand' ? [0.8, 0.95, 1.2] : tint ? ELEMENT_STYLE[tint].light : v.relicId === 'lantern_of_the_drowned_saint' ? [0.6, 1.0, 1.0] : LIGHT_COLOR[kind],
      radiusMul: kind === 'censer' ? 0.6 : kind === 'belt_lantern' ? 0.85 : 1,
      radius: 6 * (kind === 'censer' ? 0.6 : kind === 'belt_lantern' ? 0.85 : 1),
      intensity: light > 0 ? 1 : 0,
      flicker: kind === 'torch' ? 0.2 : kind === 'censer' ? 0.12 : 0.06,
      lit: light > 0,
    };
  };
  // a torch or lantern outshines a censer: prefer them when both hands carry something that glows
  const real = [off, main].find((v) => v && (v.weaponType === 'torch' || v.weaponType === 'lantern'));
  const pick = real ?? held;
  if (pick) return of(pick.weaponType === 'torch' ? 'torch' : pick.weaponType === 'lantern' ? 'lantern' : 'censer', pick, pick === off ? 'off' : 'main');
  if (hung) return of('belt_lantern', hung, 'belt');
  const glowing = [main, off].find((v) => v?.enchant && v.enchant.intensity >= 0.5);
  if (glowing?.enchant) {
    const st = ELEMENT_STYLE[glowing.enchant.element];
    return { kind: 'weapon', item: glowing, baseId: glowing.baseId, relicId: glowing.relicId, hand: glowing === main ? 'main' : 'off', color: st.light, radiusMul: 0.35 * glowing.enchant.intensity, radius: st.radius * glowing.enchant.intensity, intensity: 0.5 * glowing.enchant.intensity, flicker: st.flicker, lit: true };
  }
  return none;
}

/** Elements a fight buff / status lends to the weapon in hand (`hallowed` → holy, `frenzy` → blood, named buffs). */
function buffElements(statuses: readonly StatusInstance[], buffs: AppearanceContext['buffs']): FpElement[] {
  const out: FpElement[] = [];
  const add = (e: FpElement | undefined): void => {
    if (e && !out.includes(e)) out.push(e);
  };
  for (const b of buffs ?? []) {
    const name = typeof b === 'string' ? b : b.name;
    if (typeof b !== 'string' && b.positive === false) continue;
    for (const word of name.toLowerCase().split(/[^a-z]+/)) add(elementOfWord(word));
    if (typeof b !== 'string') for (const m of b.bonus?.modifiers ?? []) for (const d of m.when?.damageTypes ?? []) add(d === 'occult' ? 'void' : d === 'blight' ? 'poison' : elementOfWord(d));
  }
  for (const s of statuses) {
    if (s.status === 'hallowed') add('holy');
    if (s.status === 'frenzy') add('blood');
  }
  return out;
}

// ---- the function -------------------------------------------------------------------------------------------------

/**
 * Read the hero (and, in a fight, their combatant) into what the first-person layers draw. Pure and total: an
 * unknown base, relic or affix id degrades to plain defaults instead of throwing.
 */
export function deriveHeroAppearance(hero: Hero, ctx: AppearanceContext = {}): HeroAppearance {
  const light = ctx.light ?? 100;
  const eq = hero.inventory.equipment;
  const statuses: StatusInstance[] = [...hero.statuses];
  const live: StatusInstance[] = [...(ctx.combatant?.statuses ?? [])];
  for (const s of ctx.statuses ?? []) live.push(typeof s === 'string' ? { status: s, duration: -1, stacks: 1, potency: 0 } : s);
  for (const s of live) if (!statuses.some((h) => h.status === s.status && h.part === s.part)) statuses.push(s);
  const buffs = buffElements(statuses, [...(ctx.combatant?.buffs ?? []), ...(ctx.buffs ?? [])]);
  // live part conditions (a limb lost this very turn) on top of the hero's body
  let body = hero.body;
  if (ctx.parts?.length) {
    body = { ...hero.body, parts: { ...hero.body.parts }, wounds: [...hero.body.wounds] };
    for (const p of ctx.parts) {
      const id = p.id as keyof Body['parts'];
      const cur = body.parts[id];
      if (!cur || cur.condition === p.condition) continue;
      body.parts[id] = { ...cur, condition: p.condition, hp: p.condition === 'ok' ? cur.hp : 0 };
      if (p.condition !== 'ok' && !body.wounds.some((w) => w.part === id && w.type === p.condition)) body.wounds.push({ id: `live:${id}`, type: p.condition, part: id, roomsUntreated: 0, treated: false });
    }
  }
  const seen: Hero = body === hero.body ? hero : { ...hero, body };
  const usable = usableHands(body);

  const mainItem = eq.mainHand ? deriveItemVisual(eq.mainHand, { buffs, bloodied: ctx.bloodied, light }) : null;
  const offItem = eq.offHand ? deriveItemVisual(eq.offHand, { light }) : null;
  const twoHandedItem = mainItem?.hands === 2;
  let main = mainItem && (twoHandedItem ? usable.twoHanded : usable.mainHand) ? mainItem : null;
  let off = offItem && usable.offHand && !(main && twoHandedItem) ? offItem : null;
  // the off hand takes up a one-handed weapon the ruined main arm dropped (sim: `bodyAnim: 'off_hand'`)
  let offHandWield = false;
  if (!main && mainItem && !twoHandedItem && !offItem && usable.offHand) {
    off = mainItem;
    offHandWield = true;
  }
  const stowed = [mainItem, offItem].filter((v): v is ItemVisual => !!v && v !== main && v !== off);
  if (main && !usable.mainHand) main = null;

  const maxHp = ctx.combatant?.maxHp ?? ctx.maxHp;
  const arms = { main: armVisual(seen, 'armR', usable.mainHand, statuses, maxHp), off: armVisual(seen, 'armL', usable.offHand, statuses, maxHp) };
  const legs = { left: legVisual(seen, 'legL'), right: legVisual(seen, 'legR') };

  const hpNow = ctx.combatant?.hp ?? Object.values(body.parts).reduce((a, p) => a + p.hp, 0);
  const improvised: ImprovisedAttack[] = [];
  for (const a of [arms.off, arms.main]) {
    if (a.state === 'intact' || a.state === 'prosthetic') {
      if (!improvised.includes('punch')) improvised.push('punch');
    } else if (!improvised.includes('stump_bash')) improvised.push('stump_bash');
  }
  const walks = (l: LegVisual): boolean => l.state === 'intact' || l.state === 'prosthetic';
  if (walks(legs.left) || walks(legs.right)) improvised.push('kick');
  if (walks(legs.left) && walks(legs.right)) improvised.push('shoulder_charge');
  improvised.push('headbutt', 'bite');

  return {
    origin: hero.origin,
    main,
    off,
    stowed,
    twoHanded: !!main && twoHandedItem,
    offHandWield,
    arms,
    legs,
    light: lightVisual(main, off, beltLantern(eq), light),
    mind: mindVisual(hero, hero.mind.stress),
    statuses: [...new Set(statuses.map((s) => s.status))],
    deathsDoor: body.deathsDoor,
    hp01: maxHp ? clamp01(hpNow / maxHp) : 1,
    improvised,
  };
}

/** The hero's carried light as the fp light model wants it, or null when nothing burns (integration seam). */
export function heroLightOf(ap: HeroAppearance): { color: RGB; radius: number; intensity: number; flicker: number } | null {
  const l = ap.light;
  return l.lit && l.kind !== 'none' ? { color: l.color, radius: l.radius, intensity: l.intensity, flicker: l.flicker } : null;
}

/** Same type under a name that cannot be confused with the sim's data hint `ItemVisual`. */
export type HeldItemVisual = ItemVisual;
