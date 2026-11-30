/**
 * DungeonSlash domain contract: every shape shared between sim, data, render, ui and app.
 *
 * SHARED CONTRACT, owned by `foundation`. Other owners: additive changes only (new optional field, new union
 * member, new type) in a clearly separate block at the end of the relevant section; never rename or delete.
 *
 * Rules of this file
 * ------------------
 * 1. STATE types (`GameState` and everything reachable from it: Hero, Grid, ItemInstance, RunState, CombatState…)
 *    are plain JSON: no classes, functions, Maps, Sets, Dates, `undefined` inside arrays, NaN or Infinity.
 *    `JSON.parse(JSON.stringify(state))` must be a perfect copy.
 * 2. DEFINITION types (`…Def`) describe content. They live in registries under `src/data/<area>/index.ts`
 *    (see the map at the bottom of this file) and are referenced from state BY ID, never embedded.
 * 3. EVENTS (`CombatEvent`, `RunEvent`) are what the sim tells the presentation layer. They are plain JSON too.
 * 4. Sim ACTIONS (functions in `src/sim/<area>`) take the state they act on as their first argument, MUTATE IT IN
 *    PLACE and return a `Result` and/or events. Sim QUERIES (`canPlace`, `computeStats`, previews) are pure.
 *    The app calls actions inside `store.update(...)`, which owns change notification; tests may
 *    `structuredClone` first. An action that returns `{ ok: false }` must leave the state untouched.
 * 5. Units: percentages are PERCENT POINTS everywhere (25 means 25%), probabilities inside definitions that are
 *    named `chance` are 0..1. HP, essence, stress, light, gold are integers.
 *
 * Section order follows the GDD: §3 hero and stats · §4 body and mind · §7 items and inventory · effects ·
 * §5 skills, §6 spells · enemies · tactics · combat · §8 tree · §9 dungeons and runs · §10 village ·
 * settings · GameState · registry map.
 */

import type { RngState } from '../core/rng';
import type {
  AffixType,
  AfflictionId,
  AttributeId,
  BleedSeverity,
  BodyPartId,
  BodyPlanId,
  BossId,
  BuildingId,
  CombatSpeed,
  CreatureId,
  CreaturePartId,
  CreatureTag,
  CurioId,
  DamageType,
  DungeonId,
  EnemyTier,
  EquipSlot,
  EyeId,
  EyeState,
  GoreLevel,
  ItemBaseId,
  ItemKind,
  KeystoneId,
  LightBand,
  MusicTrackId,
  OilId,
  OriginId,
  PartRole,
  ProstheticId,
  ProstheticSocket,
  Rank,
  Rarity,
  ResistType,
  RoomType,
  RuleFlagId,
  RuneId,
  ServiceId,
  SetId,
  SfxId,
  ShopId,
  ShrineAction,
  SkillId,
  SpellForm,
  SpellId,
  SpellRequirementKind,
  StatKey,
  StatusId,
  TagId,
  TraumaId,
  TreeNodeKind,
  VirtueId,
  WeaponType,
  WoundId,
} from '../data/ids';

// --- post-MVP hirelings (ADR 0030) ---
import type { HirelingClassId } from '../data/ids';

export type { RngState } from '../core/rng';

// ===============================================================================================================
// Primitives
// ===============================================================================================================

/** Outcome of a sim action. On `ok: false` the state was not changed. */
export type Result<T = void> = { ok: true; value: T } | { ok: false; reason: FailReason; message?: string };

/** Machine-readable reasons the UI can map to a message / `ui_error` sound. Extend at the end. */
export type FailReason =
  | 'not_implemented'
  | 'invalid' // malformed request (unknown id, wrong phase)
  | 'not_found'
  | 'out_of_bounds'
  | 'overlap'
  | 'filter' // grid filter rejects the item
  | 'container_rule' // container inside an equal or smaller container
  | 'stash_only'
  | 'wrong_slot'
  | 'requirements' // attribute requirements not met
  | 'two_handed' // off hand blocked by a two-hander / main hand holds one
  | 'hand_unusable' // arm mangled or severed
  | 'slot_blocked'
  | 'no_space'
  | 'stack_full'
  | 'not_enough_gold'
  | 'not_enough_points'
  | 'not_adjacent' // tree node not connected to an allocated node
  | 'disconnects_tree' // refund would split the tree
  | 'max_level'
  | 'locked'
  | 'no_ration'
  | 'cannot_flee'
  | 'not_in_village'
  | 'not_in_run'
  | 'in_combat'
  | 'blind'
  | 'afflicted' // affliction refuses the action
  | 'unavailable';

/** Unique instance id (items, wounds, combatants, runs). Made by `nextId` in src/core/ids.ts from `GameState.ids`. */
export type InstanceId = string;

/** Deterministic id counter kept in the save. Pass it to anything that creates instances. */
export interface IdSource {
  next: number;
}

/** What random generators need. `rng` is advanced in place. */
export interface GenContext {
  rng: RngState;
  ids: IdSource;
}

export interface Size {
  w: number;
  h: number;
}

export type Comparison = 'lt' | 'lte' | 'eq' | 'gte' | 'gt';

/** Inclusive integer range [min, max]. */
export type IntRange = readonly [min: number, max: number];

// ===============================================================================================================
// §3 Attributes, stats, modifiers
// ===============================================================================================================

export type Attributes = Record<AttributeId, number>;

/**
 * Derived stats (GDD §3.3), one number per `StatKey`. Units:
 *
 * | key | unit / meaning |
 * |---|---|
 * | maxHp | HP points, split over body parts by BODY_PART_HP_SHARE |
 * | maxEssence, essenceRegen | essence points; regen is per own turn in combat |
 * | speed | ATB fill per tick; 100 is the baseline hero. A combatant acts when its gauge reaches ATB_GAUGE_MAX |
 * | dodge, accuracy | percent points. Hit chance = skill accuracy + attacker accuracy − defender dodge, clamped 5..95 |
 * | critChance | percent points |
 * | critMult | percent (150 = crits deal ×1.5) |
 * | physDamage | % bonus to slash/pierce/blunt damage dealt (0 = none) |
 * | spellPower | % bonus to spell damage and healing (0 = none) |
 * | armor | armour points added to EVERY body part; per-part totals are `ComputedStats.armorByPart` |
 * | resistX | percent points, clamped −100..90: less damage of that type; bleed/blight also lower the status chance |
 * | stressResist | % less stress gained |
 * | injuryResist | percent points off the chance of fracture / sever / eye wounds |
 * | deathblowResist | percent points; base 60 (GDD §4.1) |
 * | searchPower, trapSense | points compared to a room's difficulty |
 * | fleeChance | percent points |
 * | lightBonus | light points added to the run's light for band checks and the renderer radius |
 * | magicFind, goldFind, xpGain | % increase (0 = none) |
 * | scrollSlots | count: 1 + ⌊(INT − 10) / 4⌋ + tree (GDD §6) |
 * | damage, damageTaken, lifesteal, healingReceived, stressDealt, statusChance, ambushChance, priceMod | see EXTRA_STAT_KEYS in ids.ts |
 */
export type StatBlock = Record<StatKey, number>;

/** ATB: gauge value at which a combatant acts (GDD §5). */
export const ATB_GAUGE_MAX = 1000;

/** PoE layers (GDD §3.3). `final = (base + Σflat) × (1 + Σincreased / 100) × Π(1 + more / 100)`. */
export type ModKind = 'flat' | 'increased' | 'more';

export type ModTarget = AttributeId | StatKey;

/**
 * One line of a build. `value` is absolute for `flat`, percent points for `increased` / `more`
 * (negative = reduced / less). Attribute modifiers are applied before stats are derived from attributes.
 * A modifier with `when` is CONDITIONAL: `computeStats` does not fold it into `stats`, it passes it on in
 * `ComputedStats.conditional` and the system that knows the context (combat, run) applies it.
 */
export interface Modifier {
  target: ModTarget;
  kind: ModKind;
  value: number;
  when?: ModCondition;
}

/** All given fields must hold (AND). Lists inside a field are alternatives (OR). */
export interface ModCondition {
  /** Applies to damage of these types (for `damage`, `damageTaken`, `critChance`…). */
  damageTypes?: DamageType[];
  /** The other combatant (target when dealing, attacker when taking) has one of these tags. */
  versusTags?: CreatureTag[];
  versusTiers?: EnemyTier[];
  /** The other combatant has this status (e.g. damage vs `marked`). */
  versusStatus?: StatusId;
  /** The acting skill was granted by one of these weapon types. */
  weaponTypes?: WeaponType[];
  /** The acting skill / spell carries one of these tags. */
  skillTags?: TagId[];
  lightBands?: LightBand[];
  selfStatus?: StatusId;
  /** Own total HP at or below this percentage. */
  selfHpBelowPct?: number;
  selfHpAbovePct?: number;
  selfStressAtLeast?: number;
  selfOnDeathsDoor?: boolean;
  /** Only in / only outside combat. */
  inCombat?: boolean;
}

export type ModSourceKind =
  | 'base'
  | 'origin'
  | 'level'
  | 'attribute'
  | 'tree'
  | 'item'
  | 'affix'
  | 'rune'
  | 'set'
  | 'synergy'
  | 'prosthetic'
  | 'wound'
  | 'eye'
  | 'trauma'
  | 'affliction'
  | 'virtue'
  | 'status'
  | 'light'
  | 'buff'
  | 'carried';

/** Where a modifier came from, for stat tooltips. `id` is the id in the source's own namespace. */
export interface ModSource {
  kind: ModSourceKind;
  id: string;
  /** Display name ("Longsword", "Iron Flesh"). */
  label: string;
}

export interface SourcedModifier extends Modifier {
  source: ModSource;
}

export type TriggerEvent =
  | 'combatStart'
  | 'turnStart'
  | 'hit' // own attack hits
  | 'crit'
  | 'kill'
  | 'hitTaken'
  | 'critTaken'
  | 'dodge'
  | 'block'
  | 'spellCast'
  | 'corpseCreated'
  | 'roomEntered'
  | 'deathsDoor'
  // contract-2 (bloodlust, hemophobia, martyrdom-style bonuses without hard-coded ids)
  | 'dismember' // own attack severs, decapitates or gibs a part
  | 'goreSeen' // any dismember / gib event happens on the field, whoever caused it
  | 'woundTaken' // the owner receives a persistent wound
  | 'afflicted' // the owner's resolve test ends in an affliction
  | 'virtuous'; // … or in a virtue

/** "On X, (chance) do effects". Effects default to the trigger's natural target (see `Effect.to`). */
export interface TriggeredEffect {
  on: TriggerEvent;
  /** 0..1, default 1. */
  chance?: number;
  when?: ModCondition;
  effects: Effect[];
}

/**
 * What any build source grants: tree nodes, item bases, affixes, runes, set and synergy thresholds, traumas,
 * afflictions, virtues, wounds, statuses, prosthetics, temporary buffs.
 */
export interface Bonus {
  /**
   * contract-2, IN-FIGHT RULE: a bonus that starts and ends inside a fight (`StatusDef.bonus`, `buff` effects with
   * `turns`, `EnemyPartDef.lostBonus`, `BossPhaseDef.bonus`) may target StatKeys ONLY. Attribute targets there are
   * a data error (registries test for it) and are ignored by the engine: attributes are folded into stats once,
   * by `computeStats`, before the fight. Everything that lives outside a fight (tree, items, wounds, traumas,
   * afflictions, run buffs with `rooms` / `fights`) may target attributes freely.
   */
  modifiers?: Modifier[];
  /** Rule flags (keystones and friends) the sim checks by id. */
  rules?: RuleFlagId[];
  triggers?: TriggeredEffect[];
  /** Skills made available regardless of weapon. */
  skills?: SkillId[];
}

/**
 * Result of `computeStats(hero, ctx)` (sim/stats). Never stored in the save: recompute when the hero changes.
 */
export interface ComputedStats {
  /** Final attributes after modifiers. */
  attributes: Attributes;
  /** Final stats from unconditional modifiers. */
  stats: StatBlock;
  /** Armour per body part: covering equipment (GDD §4.1 coverage) + `stats.armor`. */
  armorByPart: Record<BodyPartId, number>;
  /** Conditional modifiers, to be applied by the system that knows the context. */
  conditional: SourcedModifier[];
  rules: RuleFlagId[];
  triggers: TriggeredEffect[];
  /** Skills from `Bonus.skills` (tree, relics). Weapon and rune skills come from `availableSkills` (sim/combat). */
  bonusSkills: SkillId[];
  /** Count of each tag over equipped items (GDD §7.4). */
  tagCounts: Record<TagId, number>;
  /** Equipped pieces per set. */
  setCounts: Record<SetId, number>;
  /** Every unconditional modifier that went into `attributes` / `stats`, for tooltips. */
  breakdown: SourcedModifier[];
}

/** Context that changes stats without being part of the hero. All optional. */
export interface StatContext {
  /** Current run light (0–100); omitted in the village. */
  light?: number;
  /** Temporary bonuses of the run (shrine boons…). */
  buffs?: TimedBonus[];
}

/** A bonus with a lifetime, stored on the run. */
export interface TimedBonus {
  id: InstanceId;
  /** Display name ("Blessing of Ash"). */
  name: string;
  description?: string;
  bonus: Bonus;
  /** Rooms left (decremented when a room is entered); omitted = until the expedition ends. */
  roomsLeft?: number;
  /** Fights left (decremented when a fight ends). */
  fightsLeft?: number;
  /** Shown as a boon (true) or a curse (false). */
  positive: boolean;
}

/** Origin content (GDD §3.2). Registry: src/data/origins (sim-character). */
export interface OriginDef {
  id: OriginId;
  name: string;
  description: string;
  /** Added to the base 10 of each attribute. */
  attributes: Partial<Attributes>;
  /** Starting kit. Equippable items are equipped, the rest goes to belt / pockets / backpack. */
  kit: { baseId: ItemBaseId; count?: number }[];
  /** Tree start node (TREE_START_NODES). */
  treeStart: TreeNodeId;
  /** Default tactics of a new hero. */
  tactics: TacticRule[];
  // --- additions (sim-character) ---
  /** Small permanent origin bonus (source kind 'origin' in stat breakdowns). */
  bonus?: Bonus;
}

// ===============================================================================================================
// §4 Body and mind
// ===============================================================================================================

/** `mangled`: at 0 HP, unusable. `severed`: gone until a prosthetic is fitted (GDD §4.1). Head/torso stay `ok`. */
export type PartCondition = 'ok' | 'mangled' | 'severed';

export interface BodyPart {
  /** Current HP. The maximum is `partMaxHp(stats.maxHp, part)` (sim/body): it changes with the build. */
  hp: number;
  condition: PartCondition;
}

/**
 * A persistent wound (GDD §4.2). Survives combat; needs an item or the Surgeon.
 * `mangled` / `severed` always name a limb in `part`; `eyeInjured` / `eyeLost` name an `eye`;
 * `fracture` names a limb; `concussion` has part `head`; `infection`, `sepsis`, `deathsDoorRecovery` have none.
 */
export interface Wound {
  id: InstanceId;
  type: WoundId;
  part?: BodyPartId;
  eye?: EyeId;
  /** Rooms entered since the wound was inflicted without treatment (infection after 3, GDD §4.2). */
  roomsUntreated: number;
  /** Field-treated (splinted, disinfected): no longer festers, but only the Surgeon removes it. */
  treated: boolean;
  /** For timed wounds (`deathsDoorRecovery`: 3 rooms). Removed at 0. */
  roomsLeft?: number;
}

/**
 * The hero's body (ADR 0006).
 *
 * INVARIANT kept by sim/body (all body mutation goes through its functions; never write these fields elsewhere):
 * `parts[limb].condition` and `eyes` are the fast-read mirror of the structural wounds in `wounds`:
 *   condition 'mangled' ⇔ a `mangled` wound on that limb · 'severed' ⇔ a `severed` wound ·
 *   eyes[e] 'injured' ⇔ an `eyeInjured` wound with that eye · 'lost' ⇔ an `eyeLost` wound.
 * A fitted prosthetic does not change the condition: the limb stays `severed`, the prosthetic gives the function
 * back (as defined by its `ProstheticProps`).
 */
export interface Body {
  parts: Record<BodyPartId, BodyPart>;
  eyes: Record<EyeId, EyeState>;
  wounds: Wound[];
  /** Fitted by the Surgeon; part of the body, not an item any more (not lost on death). */
  prosthetics: Partial<Record<ProstheticSocket, ProstheticId>>;
  /** Head or torso at 0 HP, or a heart attack (GDD §4.1, §4.3). */
  deathsDoor: boolean;
}

/**
 * Stress and its consequences (GDD §4.3). At most one of `affliction` / `virtue` is set.
 * Choice: a resolve test happens once when stress first reaches 100; the result lasts until stress is brought
 * back to 0, the Chapel cures it, or (virtue) the expedition ends. No second test while one is active.
 */
export interface Mind {
  /** 0..200. */
  stress: number;
  affliction: AfflictionId | null;
  virtue: VirtueId | null;
  /** Persistent quirks, unique ids. Cured at the Chapel. */
  traumas: TraumaId[];
}

/** A status on a combatant (GDD §4.2). `bleed` and `blight` on the hero persist between rooms until treated. */
export interface StatusInstance {
  status: StatusId;
  /** Own turns left; −1 = until the fight ends (or until treated, for persistent ones). */
  duration: number;
  /** Stacks (bleed/blight/burn intensify). */
  stacks: number;
  /** Damage or heal per tick, or strength of the effect, as the StatusDef defines. */
  potency: number;
  /** Only for `bleed`. */
  severity?: BleedSeverity;
  /** The bleeding / burning part, when the status sits on one. */
  part?: CreaturePartId;
  /** Combatant that applied it (kill credit), when still relevant. */
  source?: CombatantId;
}

// --- definitions (registry: src/data/body, sim-character; statuses: src/data/skills, sim-combat) -------------

export interface WoundDef {
  id: WoundId;
  name: string;
  description: string;
  /** Applied while the hero has the wound (per wound instance). */
  bonus: Bonus;
  /** Field items that treat it (GDD §4.2), e.g. fracture → splint. Empty = Surgeon only. */
  treatedBy: ItemBaseId[];
  /** What a field treatment turns it into (field_surgery_kit: mangled → fracture); omitted = marks `treated`. */
  treatedInto?: WoundId;
  /** Rooms untreated before it adds an `infection` (0 = never). */
  infectsAfterRooms: number;
  /** Base Surgeon price in gold; omitted = cannot be healed there (severed → prosthetic). */
  surgeonCost?: number;
}

export interface TraumaDef {
  id: TraumaId;
  name: string;
  description: string;
  positive: boolean;
  bonus: Bonus;
  /** Chapel price to remove it. */
  cureCost: number;
}

export interface AfflictionDef {
  id: AfflictionId;
  name: string;
  description: string;
  bonus: Bonus;
  /** Chance per own turn (0..1) to act on its own instead of following tactics (GDD §4.3). */
  actOutChance: number;
  /** What acting out can be; the sim picks one at random. */
  actOut: ('skipTurn' | 'randomSkill' | 'attackSelf' | 'flee' | 'refuseHeal' | 'refuseItem')[];
  /** Stress added per own turn. */
  stressPerTurn: number;
  /** Lines for the combat log when acting out. */
  barks: string[];
}

export interface VirtueDef {
  id: VirtueId;
  name: string;
  description: string;
  bonus: Bonus;
  /** Stress removed when it triggers. */
  stressHeal: number;
  barks: string[];
}

export interface StatusDef {
  id: StatusId;
  name: string;
  description: string;
  /** Shown as a buff (true) or a debuff. */
  positive: boolean;
  /** How a second application combines. */
  stacking: 'refresh' | 'stack' | 'max';
  maxStacks: number;
  /** Resist that lowers the application chance and tick damage. */
  resist?: ResistType;
  /** Damage per tick at the start of the bearer's turn = potency × stacks, of this type. */
  tickDamage?: DamageType;
  /** Heal per tick = potency × stacks. */
  tickHeal?: boolean;
  /** Bonus while active (per stack when `stacking` is 'stack'). */
  bonus?: Bonus;
  /** Bearer loses its turn (`stun`). */
  skipsTurn?: boolean;
  /** Stays on the hero after the fight until treated (`bleed`, `blight`). */
  persistent?: boolean;
  // --- post-MVP drowned abbey (ADR 0029) ---
  /** Stress the HERO gains at the start of each own turn while it lasts (`drowning`: panic). Creatures have no stress bar. */
  tickStress?: number;
}

// ===============================================================================================================
// §7 Items, grids, equipment (ADR 0005)
// ===============================================================================================================

export type AffixId = string;
export type RelicId = string;
export type LootTableId = string;

/**
 * Which items a grid accepts. An item passes when
 *   (no `kinds` and no `baseIds` given, OR its kind is in `kinds`, OR its base is in `baseIds`)
 *   AND its kind is not in `excludeKinds` AND its unrotated size fits `maxW` × `maxH` (when given).
 */
export interface ItemFilter {
  kinds?: ItemKind[];
  baseIds?: ItemBaseId[];
  excludeKinds?: ItemKind[];
  maxW?: number;
  maxH?: number;
}

/**
 * Grid ids. `pockets` (hero), `stash` (village), `loot` (the current room's loot pile),
 * `item:<itemInstanceId>` (the inner grid of a container item, which includes the equipped belt, backpack and
 * pouch). Resolve with `findGrid(state, gridId)` (sim/inventory).
 */
export type GridId = 'pockets' | 'stash' | 'loot' | `item:${string}`;

/**
 * `cells`: classic RE4/Tarkov grid, an item covers w×h cells (h×w when rotated).
 * `slots`: every cell is one slot that holds one item (or stack) whatever its size, subject to the filter.
 *          Used by pockets (4 × 1×1: filter maxW/maxH 1) and belt quick slots (ADR 0005: "1×1-or-larger slots").
 */
export type GridMode = 'cells' | 'slots';

export interface Grid {
  id: GridId;
  w: number;
  h: number;
  mode: GridMode;
  filter?: ItemFilter;
  /**
   * Set on the inner grid of a container item (id `item:<itemId>`), absent on pockets / stash / loot. It lets
   * grid-level checks apply the nesting rule without a lookup: a container item may go into this grid only when
   * its outer AREA (w × h cells of its base) is strictly smaller than the outer area of `owner.baseId`
   * (GDD §7.1 "cannot hold a container with an equal or larger outer size"; choice: sizes compare by area, which
   * also makes cycles impossible). Written by `createItem` (sim/items), never changed afterwards.
   */
  owner?: { itemId: InstanceId; baseId: ItemBaseId };
  items: Placement[];
}

/** Top-left cell of an item in a grid. The footprint is the item's size, swapped when `item.rotated`. */
export interface Placement {
  x: number;
  y: number;
  item: ItemInstance;
}

export interface AffixInstance {
  affixId: AffixId;
  /** 1 = weakest tier. */
  tier: number;
  /** Rolled value per modifier of the tier, same order as `AffixTier.mods`. */
  values: number[];
}

export interface WeaponCoating {
  oil: OilId;
  fightsLeft: number;
}

/**
 * One item (or one stack). It lives in exactly ONE place: a `Placement` of a grid, an equipment slot, a prepared
 * scroll slot, or a shop's stock. Moving it means removing it there and adding it elsewhere (sim/inventory).
 */
export interface ItemInstance {
  id: InstanceId;
  baseId: ItemBaseId;
  /** Item level = depth tier it dropped at (GDD §7.3); 1 for shop basics. */
  ilvl: number;
  rarity: Rarity;
  affixes: AffixInstance[];
  /** 1 for non-stackables; ≤ base `maxStack`. */
  stack: number;
  /** Rotated 90° in its grid (ADR 0005). Always false outside `cells` grids. */
  rotated: boolean;
  /** Generated name of rare / cursed items ("Grave-Kissed Longsword of the Leech"). */
  name?: string;
  /** For `relic` rarity: the fixed unique it is. */
  relicId?: RelicId;
  /** Scrolls: casts left; crumbles at 0 (GDD §6). */
  charges?: number;
  /** Weapons: rune sockets, null = empty. The rune item is consumed into the socket. */
  sockets?: (RuneId | null)[];
  /** Weapons: oil applied (GDD §5.1). */
  coating?: WeaponCoating;
  /** Containers, belts, backpacks, pouches: the inner grid, id `item:<this.id>`. Travels with the item. */
  contents?: Grid;
  /** Picked up during the current expedition (extraction summary, "found this run"). Cleared in the village. */
  foundThisRun?: boolean;
  /**
   * Stacks that merged found and carried-in units (identical stackables always merge, whatever their provenance):
   * how many of the `stack` units were found this run. Only with `foundThisRun`; missing = the whole stack. Read it
   * through `foundUnitsOf` (sim/items), which clamps it to `stack` (units used from a mixed stack are the carried-in
   * ones first). Cleared with `foundThisRun` in the village.
   */
  foundUnits?: number;
  /**
   * contract-8 (ruling R4b of #709, the BURIAL KIT): left by the Gravedigger so a dead-broke hero is never
   * stranded. An ordinary item in every respect (equippable, usable, lost on death like any other) except its
   * worth: shops pay at most 1 gold per unit for it (`sellPrice`) and `itemValue` reports 1 per unit, so the
   * kit cannot be farmed. Charity units stack only with charity units (`canStack` requires equal `!!charity`),
   * and the flag stays with the item for good. Missing = false. The UI marks such items
   * ("the Gravedigger's charity") in the tooltip.
   */
  charity?: boolean;
}

/** Equipment paper doll: one item or null per slot (GDD §7.2). */
export type Equipment = Record<EquipSlot, ItemInstance | null>;

/**
 * Everything the hero carries (GDD §7.1).
 *  - Belt quick slots, backpack grid and secure pouch grid are the `contents` of the items in the `belt`,
 *    `backpack` and `pouch` equipment slots (no backpack equipped = no backpack grid). `heroGrids(hero)`
 *    (sim/inventory) lists them.
 *  - `scrolls` are the prepared scroll slots: the scroll / tome item is MOVED here from a grid when prepared
 *    (village or Rest room only) and is the only place spells can be cast from.
 *    contract-5, SEALED SLOTS (ruling #476/#477): nothing is ever forced out of a slot. `scrolls.length` is at
 *    least the `scrollSlots` stat. A slot whose index ≥ the stat is SEALED: its scroll stays where it is but
 *    cannot be cast (a failed spell requirement) and nothing can be prepared or moved into it; the player may
 *    unprepare it by hand, and it unseals when the stat recovers. `syncScrollSlots` (sim/inventory) GROWS the
 *    array to the stat at once and TRIMS only trailing empty slots beyond it (an empty slot before a sealed
 *    scroll stays, so indices never shift); it displaces nothing and its returned list is always empty.
 *    Invariant outside fights: `length === scrollSlots`, or `length > scrollSlots` and the last slot is occupied.
 *    `isScrollSlotSealed(index, slots)` (sim/inventory) is the test the UI and the engine use.
 *  - Hands: `mainHand` is held by `armR`, `offHand` by `armL` (choice; GDD §4.1 "items in that hand unusable").
 *  - contract-2, the secure pouch: there is exactly ONE pouch per save, created by `createHero` and equipped in the
 *    `pouch` slot for good. It cannot be unequipped, moved, stowed, sold or discarded (`slot_blocked`), no other
 *    item fits the slot, shops never stock pouch bases and loot never drops them; `loseCarried` keeps it and its
 *    contents. Its SIZE is owned by `VillageState.pouchLevel`: `createItem` always makes the 2×2 grid, and
 *    `upgradePouch` (sim/village) raises the level and resizes the equipped pouch's `contents` grid to 3×3 in the
 *    same action (items keep their cells). A nested container still obeys the nesting rule inside the pouch.
 */
export interface HeroInventory {
  equipment: Equipment;
  pockets: Grid;
  scrolls: (ItemInstance | null)[];
}

/**
 * Where a PLAYER-OWNED item is or should go: a grid cell (hero grids, stash, room loot, any nested container), an
 * equipment slot or a prepared scroll slot. Shop stock and buyback are NOT locations: goods change hands only
 * through `buy` / `sell` (sim/village), never through inventory moves.
 */
export type ItemLocation =
  | { kind: 'grid'; gridId: GridId; x: number; y: number }
  | { kind: 'equip'; slot: EquipSlot }
  | { kind: 'scroll'; index: number };

/** A drop target for `canPlace` / `moveItem`: a location plus the rotation to use in `cells` grids. */
export type ItemTarget = ItemLocation & { rotated?: boolean };

/**
 * Which places inventory actions may touch right now. Every state-level action of sim/inventory checks BOTH the
 * source and the target with `canAccess` and fails with the given reason; the UI greys out the rest.
 *
 * | situation                                   | hero grids, equipment | scroll slots | stash (and containers in it) | room loot |
 * |---------------------------------------------|-----------------------|--------------|------------------------------|-----------|
 * | village (`run` null)                        | yes                   | yes          | yes                          | —         |
 * | run, on the map / in a room, no fight       | yes                   | Rest room only (`unavailable`) | no (`not_in_village`) | when `room.loot` exists |
 * | run, fight in progress (`room.phase` 'combat') | no (`in_combat`)   | no           | no                           | no        |
 * | run finished (`dead` / `extracted`)         | no (`not_in_run`)     | no           | no                           | no        |
 *
 * In a fight the inventory changes only through the combat engine (belt items, scroll charges, ammo).
 */
export type InventoryAccess = Result;

/** Answer of `canPlace` for drag-and-drop feedback (ADR 0005: green / red cells). */
export interface PlacementCheck {
  ok: boolean;
  reason?: FailReason;
  /** Cells the item would cover (to tint them), also when not ok. */
  cells: { x: number; y: number }[];
  /** Dropping here merges into this stack instead of occupying cells. */
  mergeInto?: InstanceId;
  /** Dropping here swaps with this item (equipment slots, slot grids). */
  swapWith?: InstanceId;
}

// --- item definitions (registry: src/data/items, sim-items) --------------------------------------------------

export interface WeaponProps {
  type: WeaponType;
  /** 1 or 2 hands. Two-handers go in `mainHand` and block `offHand`; axes/maces/spears exist in both forms. */
  hands: 1 | 2;
  /** Base damage roll. 0–0 for non-damaging off-hands (catalyst, lantern). */
  damage: IntRange;
  damageType: DamageType;
  /** Percent points added while wielded. */
  accuracy?: number;
  critChance?: number;
  /** Rune sockets (0–2). */
  sockets: number;
  /** Firearms: base id of the ammo a shot spends, drawn from the belt (only belt items are usable in combat). */
  ammo?: ItemBaseId;
}

export interface ArmorProps {
  armor: number;
  /**
   * Coverage factor per body part, 1 = full, 0.5 = half (GDD §4.1: helmet → head; chest → torso 1, arms 0.5;
   * gloves → arms; legs → legs; boots → legs 0.5). A part's armour = Σ armor × factor.
   */
  covers: Partial<Record<BodyPartId, number>>;
}

export interface ContainerProps {
  /** Inner grid. Belts: w = quick slots, h = 1, mode 'slots'. */
  w: number;
  h: number;
  mode: GridMode;
  filter?: ItemFilter;
  /** Can only be placed in the stash (`relic_case`). */
  stashOnly?: boolean;
  /**
   * contract-2: stack cap for items INSIDE this container, replacing the item base's `maxStack` when larger
   * (`coin_purse`: "coins only, huge stack", GDD §7.1). Grid-level code finds it through `Grid.owner.baseId`.
   * Taking a stack out into a grid with a smaller cap splits it (`moveItem` moves at most what fits; `autoPlace`
   * / `stow` spread the rest over further stacks).
   */
  stackLimit?: number;
}

export type UseContext = 'combat' | 'dungeon' | 'village';

export interface ConsumableProps {
  /** Where it can be used. In combat only from a belt slot. */
  usableIn: UseContext[];
  target: 'self' | 'enemy' | 'allEnemies' | 'weapon' | 'none';
  effects: Effect[];
  /** Uses per unit before it is consumed; default 1. */
  uses?: number;
  sfx?: SfxId;
}

export interface SpellItemProps {
  spellId: SpellId;
  form: SpellForm;
}

export interface RuneProps {
  /** Element added to the weapon's hits. */
  element: DamageType;
  /** Skill added to the weapon (RUNE_SKILL). */
  skill: SkillId;
  bonus?: Bonus;
}

export interface ProstheticProps {
  sockets: ProstheticSocket[];
  /**
   * How much of the missing part's function returns, 0..1 (hook_hand: holds one-handed items; eldritch_eye: sight
   * restored). The exact rules are sim/body's.
   */
  function: number;
  bonus?: Bonus;
  /** Surgeon's fee to fit it. */
  fitCost: number;
}

export interface LightSourceProps {
  /** `lightBonus` while equipped. */
  lightBonus: number;
}

/**
 * Static definition of an item base (GDD §7.5). Optional blocks say what the item can do; `kind` is its
 * category. Scroll / tome bases are generated from the spell list (`scroll_<spellId>`).
 */
export interface ItemBaseDef {
  id: ItemBaseId;
  name: string;
  /** Flavour / tooltip text. */
  description: string;
  kind: ItemKind;
  /** Cells, unrotated. */
  size: Size;
  /** > 1 = stackable. Stackables are always `common` with no affixes. */
  maxStack: number;
  /** Equipment slots it fits (rings: ['ring1', 'ring2']); empty / omitted = not equippable. */
  slots?: EquipSlot[];
  /** Attribute minimums to equip. */
  requirements?: Partial<Attributes>;
  weapon?: WeaponProps;
  armor?: ArmorProps;
  container?: ContainerProps;
  consumable?: ConsumableProps;
  spell?: SpellItemProps;
  rune?: RuneProps;
  prosthetic?: ProstheticProps;
  light?: LightSourceProps;
  /** Granted while equipped (implicit modifiers, skills). */
  bonus?: Bonus;
  /** Granted while merely carried anywhere on the hero (`cursed_idol`: stress). */
  carriedBonus?: Bonus;
  /** Stress gained per room while carried. */
  carriedStressPerRoom?: number;
  tags: TagId[];
  set?: SetId;
  /** Gold value of one unit at `common` rarity. */
  value: number;
  /** Lowest depth tier it drops at; omitted = 1. */
  minIlvl?: number;
  /** Relative drop weight within its kind; 0 = never drops (shop / quest only). */
  dropWeight: number;
  /** Can roll magic / rare / cursed (equipment only). */
  canHaveAffixes: boolean;
}

export interface AffixMod {
  target: ModTarget;
  kind: ModKind;
  /** Rolled inclusive range (integers). */
  min: number;
  max: number;
  when?: ModCondition;
}

export interface AffixTier {
  tier: number;
  /** Lowest item level that can roll this tier. */
  minIlvl: number;
  mods: AffixMod[];
}

export interface AffixDef {
  id: AffixId;
  /** Name fragment: "Grave-Kissed" (prefix), "of the Leech" (suffix), "of Rot" (curse). */
  name: string;
  type: AffixType;
  /** Only one affix per group on an item. */
  group: string;
  tiers: AffixTier[];
  /** Item kinds / slots it can roll on; omitted = any equippable. */
  kinds?: ItemKind[];
  slots?: EquipSlot[];
  weaponTypes?: WeaponType[];
  /** Tag the affix adds to the item (counts for synergies). */
  addsTag?: TagId;
  weight: number;
}

export interface RelicDef {
  id: RelicId;
  baseId: ItemBaseId;
  name: string;
  description: string;
  bonus: Bonus;
  extraTags?: TagId[];
  minIlvl: number;
}

/** Tag synergy (GDD §7.4): thresholds on the count of one tag over equipped items. */
export interface SynergyDef {
  tag: TagId;
  name: string;
  thresholds: { count: number; description: string; bonus: Bonus }[];
}

export interface SetDef {
  id: SetId;
  name: string;
  pieces: ItemBaseId[];
  /** 2 / 3 / 4-piece bonuses, cumulative. */
  bonuses: { pieces: number; description: string; bonus: Bonus }[];
}

export interface LootEntry {
  /** A specific base, or any base of a kind (rolled by drop weight and depth). */
  baseId?: ItemBaseId;
  kind?: ItemKind;
  weight: number;
  count?: IntRange;
  minDepth?: number;
}

export interface LootTableDef {
  id: LootTableId;
  /** How many entries are rolled. */
  rolls: IntRange;
  entries: LootEntry[];
  /** `gold_coins` added on top. */
  gold?: IntRange;
}

// --- contract additions (items-data: uniques and easter eggs, docs/systems/items.md "Uniques") ---------------
// Additive only: interface declarations below MERGE into the ones above (TypeScript declaration merging).

/** Aura colour family a renderer draws around a unique's icon / view model. */
export type VisualGlow = 'none' | 'blood' | 'holy' | 'void' | 'frost' | 'flame' | 'storm' | 'moon' | 'bile' | 'gold' | 'ghost';
/** Surface decoration of a unique (blade engraving, embroidery, inlay). */
export type VisualEngraving =
  | 'none'
  | 'thorns'
  | 'runes'
  | 'scripture'
  | 'eyes'
  | 'teeth'
  | 'waves'
  | 'veins'
  | 'filigree'
  | 'cracks'
  | 'skulls'
  | 'stars'
  | 'chains'
  | 'coins';
/** Ramp names of the master palette (src/render/pixel/palette.ts RAMPS), sim-side so data stays DOM-free. */
export type VisualRamp = 'stone' | 'bone' | 'blood' | 'rust' | 'flesh' | 'gold' | 'sick' | 'violet' | 'teal' | 'steel';

/** Hint for icon / view-model renderers: how a unique differs from its plain base. All optional. */
export interface ItemVisual {
  glow?: VisualGlow;
  engraving?: VisualEngraving;
  /** [primary, secondary, accent?] ramps. */
  palette?: VisualRamp[];
  /** One line for the artist: silhouette changes against the base ("a bell for a mace head"). */
  shape?: string;
}

export interface RelicDef {
  /** In-world flavour quote, shown in italics under the description. */
  lore?: string;
  visual?: ItemVisual;
  /**
   * Exclusive uniques never come from the random `relic` rarity roll (`generateItem`); they drop only from loot
   * entries that name them (`LootEntry.relicId`): a boss, a depth, a light band, a desecrated shrine, a secret.
   */
  exclusive?: boolean;
  /** A homage / joke item (UI may mark it; tests keep them in-world). */
  easterEgg?: boolean;
  /** Where it is found, for the docs and a future bestiary ("Red Bride", "pitch-black boss hoards, depth 3+"). */
  dropHint?: string;
}

export interface ItemBaseDef {
  /** A one-off base (unique consumable / valuable): never rolled by kind, only named by loot entries. */
  unique?: boolean;
  easterEgg?: boolean;
  lore?: string;
  visual?: ItemVisual;
  dropHint?: string;
}

/** Seed-based secret: the entry exists only in saves whose master seed satisfies `seed mod mod === rem`. */
export interface LootSecret {
  mod: number;
  rem: number;
}

export interface LootEntry {
  /** Drop exactly this unique (on its base, `baseId` must be the relic's base). Gated by the relic's `minIlvl`. */
  relicId?: RelicId;
  /** Only at these room depths and shallower ("first floor only"). */
  maxDepth?: number;
  /** Only when the light band at the roll is one of these ("only in pitch black"). */
  lightBands?: LightBand[];
  /** Only in saves whose seed matches (`rollLoot` opts `seed`; absent seed = never). */
  secret?: LootSecret;
}

export interface ItemView {
  /** Flavour quote of the relic / unique base (italic line under the description). */
  lore?: string;
  /** Renderer hint of the relic / unique base. */
  visual?: ItemVisual;
  /** A relic or a one-off unique base. */
  unique?: boolean;
  easterEgg?: boolean;
}

export interface ItemGenOptions {
  /** With `rarity: 'relic'`: this unique (when its base matches) instead of a random one of the base. */
  relicId?: RelicId;
}

/** Options of `generateItem` (sim/items). */
export interface ItemGenOptions {
  ilvl: number;
  /** Force a rarity; otherwise rolled from depth, light and magic find. */
  rarity?: Rarity;
  /** % magic find of the finder. */
  magicFind?: number;
  count?: number;
}

/** Item ready for a tooltip: `describeItem(item)` (sim/items). */
export interface ItemView {
  name: string;
  base: ItemBaseDef;
  rarity: Rarity;
  size: Size;
  tags: TagId[];
  /** Human-readable modifier lines, implicit first. */
  lines: string[];
  value: number;
}

// ===============================================================================================================
// Effects — the verbs shared by skills, spells, consumables, events, shrines, traps and triggers
// ===============================================================================================================

/**
 * A rolled amount. `final = (roll(min..max) + weapon × weaponRoll + Σ attr × attribute + pctMaxHp% of max HP)`,
 * then scaled by `physDamage` (scale 'phys'), `spellPower` ('spell') or nothing ('none').
 * Default scale: 'phys' for skills, 'spell' for spells, 'none' for consumables and events.
 */
export interface Amount {
  min: number;
  max: number;
  /** Fraction of the wielded weapon's damage roll added (1 = 100%). */
  weapon?: number;
  /** Added per point of the attribute. */
  attr?: Partial<Attributes>;
  /** Percent of the receiver's max HP added. */
  pctMaxHp?: number;
  scale?: 'phys' | 'spell' | 'none';
}

/** Which part an effect goes for. `called`: the skill's called shot; `random`: normal hit-location roll. */
export type PartSelector = 'random' | 'called' | 'worst' | 'all' | CreaturePartId | PartRole;

interface EffectBase {
  /** Who receives it: the action's target (default) or the acting combatant. */
  to?: 'target' | 'self';
  /** 0..1, default 1. Rolled per receiver. */
  chance?: number;
}

export type Effect = EffectBase &
  (
    | {
        kind: 'damage';
        /** `weapon` = the damage type of the wielded weapon (plus rune / oil element). */
        damageType: DamageType | 'weapon';
        amount: Amount;
        /** 0..1 of the part's armour ignored (`impale`). */
        armorPierce?: number;
        /** Default true for skills, false otherwise. */
        canCrit?: boolean;
        /** Kills outright when the target's HP% is at or below this (`harvest`: 25). */
        executeBelowPct?: number;
        /** Added sever chance (0..1) against a mangled limb (`rend_limb`). */
        severChance?: number;
        /** Damage multiplier per creature tag (`bury` vs undead). */
        versus?: Partial<Record<CreatureTag, number>>;
      }
    | { kind: 'heal'; amount: Amount; part?: PartSelector }
    | { kind: 'essence'; amount: number }
    /** Positive adds stress, negative relieves it. Goes through `stressResist` when positive. */
    | { kind: 'stress'; amount: number }
    | {
        kind: 'status';
        status: StatusId;
        /** Turns; −1 = until the fight ends. */
        duration: number;
        potency?: number;
        stacks?: number;
        severity?: BleedSeverity;
      }
    /** Remove statuses. For `bleed`, `maxSeverity` 'light' leaves heavy bleeds (bandage vs tourniquet). */
    | { kind: 'cleanse'; statuses: StatusId[] | 'negative'; maxSeverity?: BleedSeverity }
    /** Inflict a persistent wound, reduced by `injuryResist`. `eye` (contract-2) picks the eye of eye wounds. */
    | { kind: 'wound'; wound: WoundId; part?: PartSelector; eye?: EyeId }
    /** Field-treat one wound of this type (see `WoundDef.treatedBy` / `treatedInto`). */
    | { kind: 'treatWound'; wound: WoundId }
    /** Push (positive) or pull (negative) the receiver by ranks; on `self`, step back / forward. */
    | { kind: 'move'; ranks: number }
    | { kind: 'summon'; creature: CreatureId; side: CombatSide; turns?: number }
    /** Uses up one corpse on the field (`corpse_explosion`, `ghoul_hunger`). */
    | { kind: 'consumeCorpse' }
    | { kind: 'light'; amount: number }
    /** Eat: resets the hunger counter. */
    | { kind: 'feed' }
    | { kind: 'coatWeapon'; oil: OilId; element: DamageType; fights: number }
    /** Leave the dungeon alive (`return_bell`). Not usable in combat. */
    | { kind: 'extract' }
    /** Refund tree nodes (`lethe_water`): the player then picks which. */
    | { kind: 'respec'; points: number }
    | { kind: 'reveal'; what: 'map' | 'mimic' | 'intents' | 'hiddenLoot' }
    /** Temporary bonus: in combat for `turns`, on the run for `rooms` / `fights`. */
    | { kind: 'buff'; name: string; bonus: Bonus; turns?: number; rooms?: number; fights?: number; positive?: boolean }
    | { kind: 'gold'; amount: IntRange }
    | { kind: 'xp'; amount: number }
    | { kind: 'item'; baseId: ItemBaseId; count?: number; rarity?: Rarity }
    | { kind: 'loot'; table: LootTableId }
    | { kind: 'removeItem'; baseId: ItemBaseId; count?: number }
    | { kind: 'trauma'; trauma: TraumaId | 'randomNegative' | 'randomPositive'; remove?: boolean }
    /**
     * Starts a fight (events, mimics, ambush curios). contract-2: `encounterId` is an id of ENCOUNTERS
     * (src/data/enemies) or a CreatureId, meaning a lone creature of that kind at the current depth.
     */
    | { kind: 'combat'; encounterId: EncounterId }
    /**
     * contract-2: push the receiver's ATB gauge by `amount` points (ATB_GAUGE_MAX = one action; negative delays:
     * the "interrupts / staggers" of `shoot`, GDD §5.1; positive hastens). Clamped to 0..ATB_GAUGE_MAX.
     */
    | { kind: 'gauge'; amount: number }
    /** Sets a story flag in `GameState.flags`. */
    | { kind: 'flag'; key: string; value: boolean | number | string }
    // --- post-MVP item durability (ADR 0031) ---
    /**
     * Extra wear on the receiver's gear (rust, acid, crushing blows, traps): `amount` durability points off every
     * equipped armour piece covering the hit part (`armor`, the default), off the wielded weapons (`weapon`), or
     * both (`all`). Fixed, never rolled. Only the hero's gear wears.
     */
    | { kind: 'wearGear'; amount: number; what?: 'armor' | 'weapon' | 'all' }
    /** Restore `pct` % of an item's maximum durability (repair kit; `UseItemTarget.gearId`, default the most worn piece worn). */
    | { kind: 'repairGear'; pct: number }
    // --- end post-MVP item durability ---
  );

export type EffectKind = Effect['kind'];

// ===============================================================================================================
// §5 Skills and §6 spells (registries: src/data/skills, src/data/spells — sim-combat)
// ===============================================================================================================

export type CombatSide = 'hero' | 'enemy';

/** Who an action can be aimed at. Ranks are those of the TARGET's side (1 = front). */
export interface TargetSpec {
  side: 'enemy' | 'self' | 'ally';
  /** Reachable target ranks; ignored for `self`. */
  ranks: Rank[];
  /** `single`: one target chosen by AI / tactics; `all`: everyone in `ranks`; `random`: `count` random ones. */
  scope: 'single' | 'all' | 'random';
  count?: number;
}

/** Animation families the battle scene knows how to play. */
export type SkillAnim =
  | 'swing_light'
  | 'swing_heavy'
  | 'thrust'
  | 'stab'
  | 'shoot'
  | 'throw'
  | 'cast'
  | 'guard'
  | 'bite'
  | 'claw'
  | 'slam'
  | 'breath'
  | 'shriek'
  | 'buff'
  | 'use_item'
  | 'flee';

/**
 * additions (sim-combat, ADR 0024 "the limb cliff"): what the BODY does when the weapon cannot. Carried next to
 * `anim` (which stays a `SkillAnim` the battle scene knows) by improvised attacks (`IMPROVISED_SKILLS`), by
 * `unarmed_strike`, by armless creatures' kicks and bites, and (`off_hand`) by a one-handed main-hand weapon taken
 * up by the off hand because the weapon arm is ruined. Renderers that know it animate this instead of `anim`.
 */
export type BodyAnim = 'punch' | 'kick' | 'headbutt' | 'bite' | 'stump_bash' | 'shoulder_charge' | 'off_hand';

export interface ActionCost {
  essence?: number;
  /** HP taken from the torso (blood cost). */
  hp?: number;
  /** Ammo spent from the belt. */
  ammo?: { baseId: ItemBaseId; count: number };
  /** Own turns before it can be used again. */
  cooldown?: number;
}

export interface SkillDef {
  id: SkillId;
  name: string;
  description: string;
  source: 'weapon' | 'rune' | 'tree' | 'basic' | 'enemy';
  /** Weapon types that grant it (weapon skills). */
  weaponTypes?: WeaponType[];
  target: TargetSpec;
  /** Ranks the USER may stand in (enemies; heroes are always rank 1). Omitted = any. */
  userRanks?: Rank[];
  /** Base hit chance in percent points before accuracy / dodge; omitted = cannot miss (self skills). */
  accuracy?: number;
  /** Percent points added to crit chance (`stab`). */
  critBonus?: number;
  /** Called shot (GDD §4.1): multiplies the hit-location weight of parts with these roles / ids. */
  calledShot?: { parts: (PartRole | CreaturePartId)[]; weight: number };
  cost?: ActionCost;
  effects: Effect[];
  tags?: TagId[];
  anim: SkillAnim;
  sfx?: SfxId;
  /** Combat-log templates; `{actor}`, `{target}`, `{part}` are replaced. */
  log?: string[];
  /** How good the fallback AI thinks it is as a default attack; higher = preferred ("best weapon skill"). */
  priority?: number;
  /** additions (ADR 0024): the body animation of an improvised attack (copied onto `skillUsed.bodyAnim`). */
  bodyAnim?: BodyAnim;
}

/** GDD §6 requirements; every given field must hold. */
export interface SpellRequirements {
  attributes?: Partial<Attributes>;
  /** Needs sight: fails when Blind (both eyes lost or `blind` status) unless a rule says otherwise. */
  sight?: boolean;
  /** A free hand: at least one usable arm whose hand slot (mainHand / offHand) holds nothing. */
  freeHand?: boolean;
  /** Both arms usable (neither mangled nor severed without a prosthetic), whatever they hold. */
  bothArms?: boolean;
  /** Catalyst in the off hand (and the arm holding it usable). */
  catalyst?: boolean;
  /** Stress window, inclusive (eldritch spells: min 100). */
  stressMin?: number;
  stressMax?: number;
  /** A corpse on the field. */
  corpse?: boolean;
}

export interface SpellDef {
  id: SpellId;
  name: string;
  description: string;
  /** School, as item tags (flame, frost, storm, holy, blood, void, bone). */
  tags: TagId[];
  requirements: SpellRequirements;
  target: TargetSpec;
  accuracy?: number;
  effects: Effect[];
  /** Scroll form (1×2): charges when found; each cast costs `scrollCost` (usually nothing). */
  scrollCharges: number;
  scrollCost?: ActionCost;
  /** Tome form (2×2): unlimited casts with this cost and cooldown, and extra requirements. */
  tomeCost: ActionCost;
  tomeRequirements?: SpellRequirements;
  anim: SkillAnim;
  sfx?: SfxId;
  log?: string[];
}

/** Answer of `checkSpellRequirements` (sim/combat), for greyed-out scrolls and tooltips. */
export interface RequirementCheck {
  ok: boolean;
  failed: SpellRequirementKind[];
}

// ===============================================================================================================
// Enemies and encounters (registry: src/data/enemies — sim-combat)
// ===============================================================================================================

export type EncounterId = string;

export interface EnemyPartDef {
  id: CreaturePartId;
  role: PartRole;
  /** Display name in logs ("left claw", "third maw"). */
  name: string;
  /** Percent of max HP; parts sum to 100. */
  hpShare: number;
  hitWeight: number;
  armor: number;
  /** At 0 HP the creature dies (head, torso, core…). */
  vital: boolean;
  severable: boolean;
  /** Applied once the part is mangled or severed (arm lost → weaker). */
  lostBonus?: Bonus;
  /** Skills that need this part. */
  disablesSkills?: SkillId[];
}

export interface EnemySkillUse {
  skillId: SkillId;
  /** Relative weight in the AI's choice. */
  weight: number;
  /** Extra conditions (same language as hero tactics, evaluated from the enemy's point of view). */
  when?: TacticCondition[];
  // --- post-MVP drowned abbey (ADR 0029) ---
  /**
   * The `when` must still hold when the announced intent is carried out. Conditions are otherwise read once, when
   * the intent is chosen; with this flag an intent whose `when` no longer holds is dropped (a new one is announced
   * at once, as for any intent that became impossible). For skills that make no sense twice over: two monks do not
   * both drag the same hero under. Omitted = as before.
   */
  recheck?: boolean;
}

export interface BossPhaseDef {
  /** Entered when total HP% drops to this or below. */
  atHpPct: number;
  /** Visual form key for the renderer (`vicar_sanguis`: 'beast'). */
  form: string;
  name?: string;
  /** Log line of the transformation. */
  text: string;
  bonus?: Bonus;
  /** Replaces the skill list. */
  skills?: EnemySkillUse[];
  /** HP restored on transformation, percent of max. */
  healPct?: number;
  // --- post-MVP drowned abbey (ADR 0029) ---
  /**
   * The phase exists only for a boss of at least this level (level = dungeon depth): a boss that returns on deeper
   * levels brings phases the first meeting did not have (`tidebound_abbess`). Gated phases must come LAST in the
   * list (data test), so the phases in force are always a prefix of it. Omitted = always.
   */
  minLevel?: number;
}

export interface EnemyDef {
  id: CreatureId;
  name: string;
  description: string;
  tier: EnemyTier;
  bodyPlan: BodyPlanId;
  tags: CreatureTag[];
  /** Ranks it occupies (large bosses: 2). */
  size: 1 | 2;
  /** Base stats at depth 1; missing keys are 0 (critMult 150, speed 100). */
  stats: Partial<StatBlock>;
  /** contract-2: attributes for `Amount.attr` and checks; missing ones are 10. Usually omitted. */
  attributes?: Partial<Attributes>;
  /** Per depth beyond 1: % more HP and damage. */
  scaling: { hpPct: number; damagePct: number };
  /** Parts; for non-boss plans the ids must be BODY_PLAN_PARTS[bodyPlan]. */
  parts: EnemyPartDef[];
  skills: EnemySkillUse[];
  preferredRanks: Rank[];
  /** Stress the hero gains when it appears (horrors). */
  stressOnSight?: number;
  /** Leaves a corpse (false: collapses to dust, swarms). */
  leavesCorpse: boolean;
  xp: number;
  loot?: LootTableId;
  phases?: BossPhaseDef[];
  music?: MusicTrackId;
}

export interface EncounterDef {
  id: EncounterId;
  dungeon: DungeonId;
  kind: 'combat' | 'elite' | 'boss' | 'special';
  minDepth: number;
  maxDepth?: number;
  weight: number;
  enemies: { id: CreatureId; rank: Rank }[];
}

/** A concrete fight to start: who stands where at which level. */
export interface EncounterInstance {
  encounterId?: EncounterId;
  enemies: { id: CreatureId; rank: Rank; level: number }[];
}

// ===============================================================================================================
// §5 Tactics (gambits)
// ===============================================================================================================

/**
 * `when <conditions> do <action>` (GDD §5). All conditions of a rule must hold. Rules are evaluated top-down;
 * the first enabled rule whose conditions hold AND whose action is currently possible wins; with no match the
 * hero uses the best usable weapon skill (`SkillDef.priority`), else `unarmed_strike`.
 */
export interface TacticRule {
  id: InstanceId;
  enabled: boolean;
  when: TacticCondition[];
  do: TacticAction;
}

export type TacticCondition =
  | { kind: 'always' }
  | { kind: 'selfHpPct'; op: Comparison; value: number }
  | { kind: 'selfPartHpPct'; part: BodyPartId; op: Comparison; value: number }
  | { kind: 'selfPartCondition'; part: BodyPartId; condition: PartCondition }
  | { kind: 'selfStatus'; status: StatusId; present: boolean }
  | { kind: 'selfDeathsDoor'; present: boolean }
  /** contract-2: permanently Blind or under the `blind` status (cannot read most scrolls). */
  | { kind: 'selfBlind'; present: boolean }
  /** contract-2: an affliction / a virtue is active. */
  | { kind: 'selfAffliction'; present: boolean }
  | { kind: 'selfVirtue'; present: boolean }
  | { kind: 'selfEssencePct'; op: Comparison; value: number }
  | { kind: 'stress'; op: Comparison; value: number }
  | { kind: 'enemyCount'; op: Comparison; value: number }
  | { kind: 'enemyTag'; tag: CreatureTag; present: boolean }
  | { kind: 'enemyTier'; tier: EnemyTier; present: boolean }
  /** A specific creature is (not) among the living enemies. */
  | { kind: 'enemyIs'; id: CreatureId; present: boolean }
  | { kind: 'enemyAtRank'; rank: Rank; present: boolean }
  /** `any`: some enemy matches · `all`: every enemy · `target`: the enemy the action would hit. */
  | { kind: 'enemyHpPct'; who: 'any' | 'all' | 'target'; op: Comparison; value: number }
  | { kind: 'enemyStatus'; who: 'any' | 'all' | 'target'; status: StatusId; present: boolean }
  | { kind: 'corpsePresent'; present: boolean }
  | { kind: 'light'; op: Comparison; value: number }
  | { kind: 'turn'; op: Comparison; value: number };

export type TacticConditionKind = TacticCondition['kind'];

/** How a single-target action picks its target among the reachable ones. */
export type TargetPreference =
  | 'front'
  | 'back'
  | 'lowestHp'
  | 'highestHp'
  | 'lowestHpPct'
  | 'marked'
  | 'elite'
  | 'caster'
  | 'random';

export type TacticAction =
  | { kind: 'skill'; skillId: SkillId; prefer?: TargetPreference }
  /** Cast the prepared scroll / tome of this spell (first slot that has it and passes requirements). */
  | { kind: 'spell'; spellId: SpellId; prefer?: TargetPreference }
  /** Use the first belt item of this base. */
  | { kind: 'item'; baseId: ItemBaseId; prefer?: TargetPreference }
  | { kind: 'defend' }
  | { kind: 'flee' };

export type TacticActionKind = TacticAction['kind'];

// ===============================================================================================================
// §5 Combat state, commands and events (ADR 0004)
// ===============================================================================================================

export type CombatantId = InstanceId;

/** Fixed id of the hero's combatant in every fight. */
export const HERO_COMBATANT_ID: CombatantId = 'hero';

export interface CombatantPart {
  id: CreaturePartId;
  role: PartRole;
  name: string;
  hp: number;
  maxHp: number;
  armor: number;
  hitWeight: number;
  condition: PartCondition;
  vital: boolean;
  severable: boolean;
}

/** What an enemy will do on its next turn, shown on its plate (GDD §11 "intent"). */
export interface Intent {
  skillId: SkillId;
  targets: CombatantId[];
  /** Coarse category for the icon. */
  kind: 'attack' | 'heavy' | 'debuff' | 'stress' | 'buff' | 'heal' | 'summon' | 'guard' | 'unknown';
}

/**
 * One fighter. Heroes, enemies and summons share the shape (ADR 0006).
 * For the hero (`id === HERO_COMBATANT_ID`) the parts are exactly BODY_PARTS, and the combat engine MIRRORS
 * `parts`, `eyes`, `stress`, `essence`, `deathsDoor` and persistent statuses / new wounds back into the `Hero`
 * after every `next()`, so `hero.body` and `hero.mind` are always current (also for a save in mid-fight).
 */
export interface Combatant {
  id: CombatantId;
  side: CombatSide;
  /** post-MVP hirelings (ADR 0030): `'hireling'` is a hired fighter of the hero's party (`classId` set, no `defId`). */
  kind: 'hero' | 'enemy' | 'summon' | 'hireling';
  /** The creature definition; omitted for the hero. */
  defId?: CreatureId;
  /**
   * post-MVP hirelings: the class of a `'hireling'` (its fighter def: src/data/hirelings). Its `id` is the
   * `Hireling.id`. A hireling also uses two fields that were the hero's alone: `stress` (0..HIRELING_STRESS_MAX,
   * moved by `stress` events that name it) and `deathsDoor` (its own, once per fight: ADR 0030).
   */
  classId?: HirelingClassId;
  name: string;
  level: number;
  tier: EnemyTier;
  tags: CreatureTag[];
  /**
   * Front rank it stands in; a size-2 creature also fills `rank + 1`.
   * contract-2, the hero's side: it has ranks like the enemy side. Alone, the hero stands in rank 1. A summon on
   * the hero's side (`summoned_bone_thrall`; at most one at a time) stands IN FRONT: it takes rank 1 and the hero
   * steps back to rank 2 (`move` events), and returns to rank 1 when the summon dies or expires. Enemy skills aim
   * at hero-side ranks through their `TargetSpec.ranks` exactly as hero skills aim at enemy ranks: a melee skill
   * (ranks [1]) hits the thrall, a ranged one ([1, 2] …) can pick the hero. The hero's own skills ignore the
   * hero's rank (`SkillDef.userRanks` is for enemies).
   */
  rank: Rank;
  /**
   * contract-2: attributes for the fight (`Amount.attr`, spell attribute requirements, flee checks): the hero's
   * final attributes from `computeStats` at fight start (refreshed when the engine recomputes the hero's stats),
   * an enemy's `EnemyDef.attributes` with 10 for missing ones. Omitted = all 10.
   */
  attributes?: Attributes;
  size: 1 | 2;
  parts: CombatantPart[];
  /** Hero only. */
  eyes?: Record<EyeId, EyeState>;
  /** Σ parts hp / maxHp, kept by the engine for bars. */
  hp: number;
  maxHp: number;
  essence: number;
  maxEssence: number;
  /** Hero only (enemies ignore stress damage unless a skill says otherwise); 0 for others. */
  stress: number;
  /** Stats at fight start plus fight-long changes; statuses and conditionals are applied on top when used. */
  stats: StatBlock;
  conditional: Modifier[];
  rules: RuleFlagId[];
  triggers: TriggeredEffect[];
  statuses: StatusInstance[];
  /** In-fight buffs from `buff` effects. */
  buffs: { name: string; bonus: Bonus; turnsLeft: number; positive: boolean }[];
  /** ATB gauge 0..ATB_GAUGE_MAX. */
  gauge: number;
  /** Own turns taken. */
  turns: number;
  /** Turns until usable, per skill / spell id. */
  cooldowns: Record<string, number>;
  alive: boolean;
  deathsDoor: boolean;
  /** Dead and still lying on the field (spell fuel). */
  corpse: boolean;
  /** Enemies: telegraphed next action. */
  intent?: Intent;
  /** Bosses: index into `EnemyDef.phases` (−1 = base form) and the form key. */
  phase?: number;
  form?: string;
  /** Summons: own turns left. */
  turnsLeft?: number;
}

/** Who was surprised at the start (GDD §9.1: lower light → more ambushes). */
export type AmbushKind = 'none' | 'heroSurprised' | 'enemySurprised';

export type CombatOutcome = 'victory' | 'defeat' | 'fled';

/** Inputs of `createCombat`. */
export interface CombatContext {
  /**
   * contract-2: the ONLY source of the fight's randomness. `createCombat` seeds `CombatState.rng` from it
   * (`seedRng(seed)`); sim/run derives it from the run seed and the room (`hashSeed(run.seed, depth, nodeId,
   * 'fight', attempt)`), never from `run.rng`.
   */
  seed: number;
  /** Run light 0–100 at fight start. */
  light: number;
  dungeon: DungeonId;
  depth: number;
  roomType: RoomType;
  ambush: AmbushKind;
  /** Bosses and some events forbid fleeing. */
  canFlee: boolean;
  /** Run buffs that apply to the hero. */
  buffs?: TimedBonus[];
  // --- post-MVP hirelings (ADR 0030) ---
  /**
   * The hero's party going into the fight (a copy): the hirelings and the formation (`order`, front rank first,
   * `HERO_COMBATANT_ID` among the hireling ids). Omitted or empty = the hero fights alone, exactly as before.
   */
  party?: PartyState;
}

/**
 * A fight (ADR 0004). Stored in `RunState.room.combat` while it lasts, so a save in mid-fight resumes exactly.
 * Same initial state + same commands ⇒ same events.
 */
export interface CombatState {
  id: InstanceId;
  /**
   * contract-2: EVERY roll of the fight draws from this stream and from nothing else (ADR 0004: same state +
   * same commands ⇒ same events, also after a save / load in mid-fight). Calls the engine makes into other areas
   * (sim/body, sim/items loot) get `{ rng: state.rng, ids }`.
   */
  rng: RngState;
  context: CombatContext;
  /** Actions resolved so far (all sides). */
  turn: number;
  /** Hero first, then enemies and summons in creation order. Dead ones stay (corpses, gore). */
  combatants: Combatant[];
  /** Player commands not yet consumed, oldest first. */
  queue: CombatCommand[];
  /** Current light (the torch burns in combat). */
  light: number;
  /** Tactics in force (a copy; `setTactics` replaces it and the hero's). */
  tactics: TacticRule[];
  outcome: CombatOutcome | null;
  /** Filled when the fight ends. */
  result: CombatResult | null;
  /** `combatStart` already emitted. */
  started: boolean;
  // --- sim-combat addition (additive) ---
  /** Bookkeeping of the running fight, written only by sim/combat. Absent in states made by hand. */
  tally?: CombatTally;
}

/** sim-combat addition: what the engine has to remember between `next()` calls to fill `CombatResult`. */
export interface CombatTally {
  /** Hero stress when the fight started (`CombatResult.stressGained`). */
  stressAtStart: number;
  /** Ids of the wounds the hero already had (`CombatResult.woundsTaken` = the rest). */
  woundIdsAtStart: InstanceId[];
  /** Hero turns since the torch last lost a point of light. */
  lightClock: number;
  /** Flee attempts so far (each failure makes the next one easier). */
  fleeAttempts: number;
  /**
   * The hero's UNCONDITIONAL stat layers `[Σflat (base and attributes included), Σincreased, Πmore]` per stat, from
   * `ComputedStats.breakdown` at the last recompute. In-fight modifiers (statuses, buffs, conditionals) are folded
   * into these layers, so `more` multipliers stay separate exactly as in `contextualStat` (sim/stats) — and a
   * fight resumed from a save computes the same numbers. Stats without an entry use `Combatant.stats`.
   */
  heroLayers?: Partial<Record<StatKey, [flat: number, increased: number, more: number]>>;
  /**
   * The part of `heroLayers` that is the permanent Blind penalty (both eyes lost), kept apart so that a
   * temporary `eldritch_sight` (the Sight Beyond buff) can lift exactly it for as long as it lasts.
   */
  heroBlind?: Modifier[];
  /** Stress each enemy has put on the hero so far, by combatant id (capped per enemy: `STRESS_CAP_PER_ENEMY`). */
  stressBy?: Record<CombatantId, number>;
  /** Stress the fight has put on the hero so far, from every source (capped per fight: `FIGHT_STRESS_BUDGET`). */
  stressTotal?: number;
}

export interface CombatResult {
  outcome: CombatOutcome;
  turns: number;
  xp: number;
  /** Dropped items, not yet in any grid (the run puts them into the room's loot grid). */
  loot: ItemInstance[];
  kills: CreatureId[];
  /** Persistent wounds the hero received during the fight. */
  woundsTaken: Wound[];
  stressGained: number;
}

/**
 * Player interventions (GDD §5). Queued with `command()`, consumed deterministically at the hero's next turn
 * (or immediately for `setTactics` / `cancel`). Pause and speed are presentation only: the scene just stops or
 * hurries its calls to `next()`.
 */
export type CombatCommand =
  /** Try to flee as the hero's next action (AGI check; failure costs the turn and stress). */
  | { kind: 'flee' }
  /** Use the item in this belt slot as the hero's next action. */
  | { kind: 'useBeltItem'; slot: number; target?: CombatantId }
  /** Cast the prepared scroll in this slot as the hero's next action. */
  | { kind: 'castScroll'; slot: number; target?: CombatantId }
  /** Replace the tactics from the next hero turn on (battle HUD tactics shortcut). */
  | { kind: 'setTactics'; tactics: TacticRule[] }
  /** Drop all queued commands. */
  | { kind: 'cancel' };

export type CombatCommandKind = CombatCommand['kind'];

/** Object form of the engine (ADR 0004 `engine.next()` / `engine.command()`); see `createEngine` in sim/combat. */
export interface CombatEngine {
  readonly state: CombatState;
  /** Resolve exactly one action (or one status tick) and return what happened, in order. Empty when over. */
  next(): CombatEvent[];
  command(cmd: CombatCommand): CombatEvent[];
  isOver(): boolean;
}

export type StressReason =
  | 'attack'
  | 'critTaken'
  | 'darkness'
  | 'horror'
  | 'gore'
  | 'trap'
  | 'curio'
  | 'hunger'
  | 'fleeFailed'
  | 'fled' // contract-6: the price of slipping past a fight (FLEE_STRESS)
  | 'affliction'
  | 'wound'
  | 'item'
  | 'event'
  | 'relief'
  | 'virtue'
  | 'kill'
  | 'deathsDoor'; // contract-11: the shock of entering Death's Door (was reported as 'wound')

export type DeathCause =
  | 'damage'
  | 'deathblow'
  | 'decapitated'
  | 'bleed'
  | 'blight'
  | 'burn'
  | 'heartAttack'
  | 'executed'
  | 'starvation'
  | 'trap'
  | 'event'
  | 'expired'; // summon ran out

export type LogTone = 'info' | 'hit' | 'crit' | 'miss' | 'gore' | 'wound' | 'status' | 'stress' | 'heal' | 'death' | 'loot' | 'boss';

/** How much mess a gore event makes, before the gore setting scales it. 1 = splash, 2 = spray, 3 = gibs. */
export type GoreIntensity = 1 | 2 | 3;

/**
 * Everything the battle scene, HUD, audio and log need, in the order it happened (ADR 0004). The sim resolves
 * one action per `next()` and returns its events; presentation never decides outcomes.
 *
 * Conventions: `actor` does, `target` receives; `part` is the hit part of the target; amounts are positive
 * integers; fields ending in `Left` / named `hp`, `stress`, `essence` are the value AFTER the event. Every
 * state change visible in the HUD has an event, so a client could rebuild the fight from events alone.
 */
export type CombatEvent =
  | { type: 'combatStart'; combatants: CombatantId[]; ambush: AmbushKind; light: number }
  | { type: 'turnStart'; actor: CombatantId; turn: number }
  /** The actor loses its turn. */
  | { type: 'turnSkipped'; actor: CombatantId; reason: 'stun' | 'surprised' | 'affliction' | 'fleeFailed' | 'noAction' }
  /** Which tactic rule decided the hero's action (index in `CombatState.tactics`; −1 = fallback). */
  | { type: 'tacticMatched'; ruleId: InstanceId | null; index: number }
  | {
      type: 'skillUsed';
      actor: CombatantId;
      skillId: SkillId;
      targets: CombatantId[];
      anim: SkillAnim;
      sfx?: SfxId;
      /** Why this action: tactics, fallback, a queued command, enemy AI, or an affliction acting out. */
      source: 'tactic' | 'fallback' | 'command' | 'ai' | 'affliction' | 'riposte' | 'trigger';
      /** additions (ADR 0024): what the body does (improvised attacks, `unarmed_strike`, an off-hand grip). */
      bodyAnim?: BodyAnim;
      /** additions (ADR 0024): the part it is done with (the ruined arm of a stump bash, the kicking leg, 'head'). */
      limb?: CreaturePartId;
    }
  | {
      type: 'spellCast';
      actor: CombatantId;
      spellId: SpellId;
      form: SpellForm;
      itemId: InstanceId;
      slot: number;
      targets: CombatantId[];
      anim: SkillAnim;
      sfx?: SfxId;
      /** Scrolls: charges after the cast. */
      chargesLeft?: number;
    }
  | { type: 'spellFailed'; actor: CombatantId; spellId: SpellId; failed: SpellRequirementKind[] }
  | { type: 'itemUsed'; actor: CombatantId; itemId: InstanceId; baseId: ItemBaseId; slot: number; targets: CombatantId[]; sfx?: SfxId }
  /** A stack shrank or an item was destroyed (used up, scroll crumbled to ash, ammo spent). */
  | { type: 'itemConsumed'; itemId: InstanceId; baseId: ItemBaseId; reason: 'used' | 'crumbled' | 'ammo'; stackLeft: number }
  | { type: 'hit'; actor: CombatantId; target: CombatantId; part: CreaturePartId; crit: boolean }
  | { type: 'miss'; actor: CombatantId; target: CombatantId }
  | { type: 'dodge'; actor: CombatantId; target: CombatantId }
  /** `guard` soaked (part of) a hit. */
  | { type: 'block'; actor: CombatantId; target: CombatantId; absorbed: number }
  /** `target` strikes back at `actor`'s attacker out of turn; the counter's own hit/damage events follow. */
  | { type: 'riposte'; actor: CombatantId; target: CombatantId }
  | {
      type: 'damage';
      /** Omitted for status ticks and costs. */
      actor?: CombatantId;
      target: CombatantId;
      /** Omitted for damage that is not located (blood cost goes to torso and names it). */
      part?: CreaturePartId;
      amount: number;
      /** Removed by armour / resist. */
      mitigated: number;
      damageType: DamageType;
      crit: boolean;
      /** Total HP of the target after it. */
      hp: number;
      source: 'skill' | 'spell' | 'item' | 'status' | 'cost' | 'overflow' | 'trigger';
    }
  /** A part's HP or condition changed (also by healing). Drives the body diagram. */
  | { type: 'partDamaged'; target: CombatantId; part: CreaturePartId; hp: number; maxHp: number; condition: PartCondition; previous: PartCondition }
  /** A persistent wound was inflicted (hero) or its enemy equivalent (fracture, eye…). */
  | { type: 'wound'; target: CombatantId; wound: WoundId; part?: CreaturePartId; eye?: EyeId }
  /**
   * A part was cut off or destroyed: `sever` (limb), `decapitate` (head), `gib` (the part or the whole body is
   * blown apart). The renderer stops drawing the part and spawns it as a physics gib.
   */
  | { type: 'dismember'; actor?: CombatantId; target: CombatantId; part: CreaturePartId; role: PartRole; kind: 'sever' | 'decapitate' | 'gib'; intensity: GoreIntensity }
  /** Blood without dismemberment: spray on a hit, pool under a bleeder, mist on a crit. */
  | { type: 'gore'; target: CombatantId; part?: CreaturePartId; kind: 'spray' | 'pool' | 'mist' | 'gibs'; intensity: GoreIntensity }
  | { type: 'heal'; actor?: CombatantId; target: CombatantId; part?: CreaturePartId; amount: number; hp: number; source: 'skill' | 'spell' | 'item' | 'status' | 'lifesteal' | 'trigger' }
  | { type: 'essence'; target: CombatantId; delta: number; essence: number }
  | { type: 'statusApplied'; actor?: CombatantId; target: CombatantId; status: StatusId; severity?: BleedSeverity; duration: number; stacks: number }
  | { type: 'statusResisted'; actor?: CombatantId; target: CombatantId; status: StatusId }
  /** A status did its per-turn work; its damage / heal comes as separate `damage` / `heal` events after it. */
  | { type: 'statusTicked'; target: CombatantId; status: StatusId; stacks: number; durationLeft: number }
  /**
   * sim-combat addition (additive): `severity` is set for `bleed`, so a view holding a light and a heavy bleed
   * side by side knows which one ended.
   */
  | { type: 'statusExpired'; target: CombatantId; status: StatusId; by: 'time' | 'cleanse' | 'death' | 'replaced'; severity?: BleedSeverity }
  | { type: 'buffApplied'; target: CombatantId; name: string; turns: number; positive: boolean }
  | { type: 'buffExpired'; target: CombatantId; name: string }
  /**
   * contract-11: `actor` is who caused it, when someone did (the attacker of 'attack' / 'critTaken', the creature
   * whose sight is the 'horror', the killer of 'gore'); omitted for the dark, hunger, relief and the like.
   */
  | { type: 'stress'; target: CombatantId; delta: number; stress: number; reason: StressReason; actor?: CombatantId }
  /** Stress reached 100: the resolve test result follows as `affliction` or `virtue`. */
  | { type: 'resolveTest'; target: CombatantId; virtueChance: number }
  | { type: 'affliction'; target: CombatantId; affliction: AfflictionId; bark?: string }
  | { type: 'virtue'; target: CombatantId; virtue: VirtueId; bark?: string }
  /** Stress reached 200. */
  | { type: 'heartAttack'; target: CombatantId }
  | { type: 'deathsDoor'; target: CombatantId; entered: boolean }
  | { type: 'deathblowResisted'; target: CombatantId; chance: number }
  | { type: 'death'; target: CombatantId; killer?: CombatantId; cause: DeathCause; leavesCorpse: boolean }
  | { type: 'corpseConsumed'; target: CombatantId; by: CombatantId }
  | { type: 'move'; target: CombatantId; from: Rank; to: Rank }
  /** contract-2: a `gauge` effect moved a combatant on the turn-order strip (stagger / haste). `gauge` is the value after. */
  | { type: 'gauge'; actor?: CombatantId; target: CombatantId; delta: number; gauge: number }
  | { type: 'summon'; actor?: CombatantId; combatant: Combatant }
  /** A boss changes form (`vicar_sanguis` → beast). */
  | { type: 'phaseChange'; target: CombatantId; phase: number; form: string; text: string }
  | { type: 'intent'; actor: CombatantId; intent: Intent }
  | { type: 'fleeAttempt'; actor: CombatantId; chance: number; success: boolean }
  | { type: 'commandQueued'; command: CombatCommand }
  | { type: 'commandRejected'; command: CombatCommand; reason: FailReason }
  | { type: 'light'; delta: number; light: number }
  | { type: 'xp'; amount: number }
  | { type: 'loot'; items: ItemInstance[] }
  // --- post-MVP item durability (ADR 0031) ---
  /**
   * A piece of the hero's gear crossed a durability threshold: `worn` (below 25 %: −10 % damage / armour) or
   * `broken` (0: no stats, armour or skills until repaired; a broken weapon leaves the hero to fight with what is
   * left, ADR 0024). `durability` / `max` after the wear. Not sent for every point of wear.
   */
  | { type: 'itemWorn'; actor: CombatantId; itemId: InstanceId; baseId: ItemBaseId; slot: EquipSlot; durability: number; max: number; condition: 'worn' | 'broken' }
  // --- end post-MVP item durability ---
  | { type: 'combatEnd'; outcome: CombatOutcome; result: CombatResult }
  /** Gory prose for the combat log ("The ghoul's claws open your left eye."). */
  | { type: 'log'; text: string; tone: LogTone };

export type CombatEventType = CombatEvent['type'];
export type CombatEventOf<T extends CombatEventType> = Extract<CombatEvent, { type: T }>;

/** Result of the headless `simulateFight` (ADR 0004), for tests and balance tools. */
export interface FightResult {
  outcome: CombatOutcome;
  turns: number;
  /** The hero after the fight (a copy; the input hero is not modified). */
  hero: Hero;
  result: CombatResult;
  /** All events, when asked for. */
  events?: CombatEvent[];
}

// ===============================================================================================================
// §8 Passive tree (registry: src/data/tree — sim-character)
// ===============================================================================================================

/** Node ids are content. The four start nodes are TREE_START_NODES; keystone nodes use their KeystoneId. */
export type TreeNodeId = string;

export interface TreeNodeDef {
  id: TreeNodeId;
  kind: TreeNodeKind;
  /** Small nodes may share a generic name ("Strength"). */
  name: string;
  description: string;
  /** Layout position in tree units (origin = centre, +x east, +y south); the view pans / zooms over it. */
  x: number;
  y: number;
  /** Adjacent nodes. Links are undirected and listed on BOTH ends. */
  links: TreeNodeId[];
  bonus: Bonus;
  /** Start nodes: whose start it is. */
  origin?: OriginId;
  /** Keystone nodes: the rule (also present in `bonus.rules`). */
  keystone?: KeystoneId;
  /** Cluster key for grouping, search and art ("blood", "bulwark"). */
  cluster?: string;
  /** Icon key for render/icons; omitted = derived from the first modifier. */
  icon?: string;
}

/** The hero's allocation. The origin's start node is always allocated and cannot be refunded. */
export interface TreeState {
  allocated: TreeNodeId[];
}

// ===============================================================================================================
// §9 Dungeons, level maps, rooms, runs
// ===============================================================================================================

export type RoomId = string;
export type EventId = string;

/** Registry: src/data/dungeons (sim-world). */
export interface DungeonDef {
  id: DungeonId;
  name: string;
  /** "catacombs of bone". */
  subtitle: string;
  description: string;
  /** Post-MVP biomes are listed but not enterable. */
  available: boolean;
  enemies: CreatureId[];
  elites: CreatureId[];
  /** Boss per depth (index depth − 1); deeper levels cycle with scaling. */
  bosses: BossId[];
  /** Relative frequency of each room type in generated maps (boss is placed, not rolled). */
  roomWeights: Partial<Record<RoomType, number>>;
  rows: IntRange;
  nodesPerRow: IntRange;
  music: MusicTrackId;
  /** Loot table per room type. */
  loot: Partial<Record<RoomType, LootTableId>>;
  /** Item tags that drop more often here. */
  favouredTags: TagId[];
  /**
   * contract-6 (#661): what the Gate shows on the dungeon's card so a cliff is announced. `recommendedLevel` is
   * the hero level a first descent (depth 1) is tuned for — contract-7: a single level or an inclusive range
   * `[from, to]` ("levels 4–6"); `dangerTier` is 1 (the first dungeon) … 5 for the skulls.
   * Deeper levels add to both in the UI's wording only. Omitted = not rated.
   */
  recommendedLevel?: number | IntRange;
  dangerTier?: 1 | 2 | 3 | 4 | 5;
  // --- post-MVP drowned abbey (ADR 0029) ---
  /**
   * What opens the dungeon at the Gate besides `VillageState.unlockedDungeons`: the boss of level `depth` of
   * `dungeon` has been killed (`VillageState.progress[dungeon] >= depth`). Read through sim/run `isDungeonUnlocked`,
   * so a save made before the dungeon existed opens it as soon as its progress says so. `hint` is the Gate's line
   * while it is still locked.
   */
  unlock?: { dungeon: DungeonId; depth: number; hint: string };
  /** Biome rule: rooms of its levels may stand under water (`MapNode.flooded`). Omitted = never. */
  flood?: FloodDef;
}

/**
 * post-MVP drowned abbey (ADR 0029): flooded rooms. A room is flooded with `chancePct` + `perDepthPct` × (depth − 1)
 * percent (at most `maxPct`), decided per node from the level seed without touching the level's rng stream; room
 * types in `never` stay dry. Walking into one costs `lightLoss` more light (the torch gutters in the spray; halved by
 * `lantern_bearer` like the room's own decay), and a fight fought in one gives the hero `bonus` for its length
 * (`name`, shown as a curse on the run-buff list of the fight).
 */
export interface FloodDef {
  chancePct: number;
  perDepthPct: number;
  maxPct: number;
  never: RoomType[];
  lightLoss: number;
  name: string;
  /** One line for the room's log and the map ("Black water stands knee-deep here."). */
  text: string;
  bonus: Bonus;
}

/**
 * One node of the level DAG (GDD §9.1). Rows go 0 (entrance side) … rows − 1 (the boss, alone in its row).
 * Edges only go from a row to the next one.
 */
export interface MapNode {
  id: RoomId;
  row: number;
  /** Column within the row, 0-based, left to right. */
  col: number;
  type: RoomType;
  /** Rooms reachable from here (ids in row + 1). */
  next: RoomId[];
  /** The type is shown on the map; false = "?" until adjacent / revealed. */
  revealed: boolean;
  visited: boolean;
  /**
   * contract-6 (R1): the hero slipped past this room's fight (see `AfterFight`): passed, no spoils, never
   * fightable again. Always together with `visited`. Missing = false. The map draws its own sigil for it.
   */
  fled?: boolean;
  /**
   * contract-9 (play-astra bugs 2 #830): the hero has DETECTED the trap of this (trap) room. Knowledge is kept:
   * once true it stays true for the level, so turning back (`RunState.previous`) and entering again offers the
   * same disarm / edge past / turn back choices — the room is generated with `detail.detected = true` instead of
   * rolling detection anew (light may worsen the odds of the checks, never erase the knowledge). Set when the
   * detection roll succeeds on entry; missing = not detected (yet).
   */
  trapDetected?: boolean;
  /**
   * post-MVP drowned abbey (ADR 0029): the room stands under water (`DungeonDef.flood`). Set when the level is
   * generated, shown on the map; missing = dry.
   */
  flooded?: boolean;
  /** Layout jitter in −0.5..0.5 cells so the map looks hand-drawn. */
  jx: number;
  jy: number;
}

export interface LevelMap {
  dungeon: DungeonId;
  depth: number;
  seed: number;
  rows: number;
  nodes: MapNode[];
  /** Id of the boss node. */
  bossId: RoomId;
}

/** A stat check shown to the player before choosing and rolled by the sim. */
export interface StatCheck {
  /** Attributes whose sum (or the best, per `mode`) is tested. */
  attributes: AttributeId[];
  mode?: 'sum' | 'best';
  /** A stat added to the roll (searchPower, trapSense). */
  stat?: StatKey;
  difficulty: number;
}

/** A requirement to pick a choice. */
export interface ChoiceRequirement {
  /** The hero carries at least one of this item (kept unless `consumesItem`). */
  item?: ItemBaseId;
  /** The item is spent when chosen. */
  consumesItem?: boolean;
  /**
   * A PRICE in carried `gold_coins`: the choice is enabled only when the hero carries that many, and they are
   * taken when the choice is picked (before any check is rolled). Outcomes therefore never repeat the cost as a
   * negative `gold` effect (`gold` effects only ever give coins).
   */
  gold?: number;
  /**
   * A PRICE in HP, paid when the choice is picked (from the torso first; it can put the hero on Death's Door but
   * the choice is disabled when total HP ≤ the price). Outcomes never repeat it as a `damage` effect.
   */
  hp?: number;
  attributes?: Partial<Attributes>;
  /** The story flag must be set (truthy). */
  flag?: string;
  // --- contract-2 (all optional; every given field must hold) ---
  /**
   * contract-3 (settles #51 / #62 / #64): `gold` is paid by default, like `hp`. Set this to `false` for the rare
   * choice that only wants to SEE the purse (a minimum that is not spent); `true` is the default and may be
   * written out for clarity.
   */
  consumesGold?: boolean;
  /** The story flag must be unset / falsy. */
  notFlag?: string;
  /** The hero has this trauma / is of this origin. */
  trauma?: TraumaId;
  origin?: OriginId;
  /** The run's light band is one of these. */
  lightBands?: LightBand[];
  /** Stress window, inclusive. */
  stressMin?: number;
  stressMax?: number;
}

export interface EventOutcomeDef {
  text: string;
  effects: Effect[];
  /** Continue with another event (chains). */
  next?: EventId;
  weight?: number;
}

export interface EventChoiceDef {
  id: string;
  label: string;
  requires?: ChoiceRequirement;
  check?: StatCheck;
  /** Outcomes on success (or without a check); one is picked by weight. */
  success: EventOutcomeDef[];
  failure?: EventOutcomeDef[];
  /** Shrines: which canonical action this is. */
  shrineAction?: ShrineAction;
}

/**
 * A text interaction with 2–3 choices (GDD §9.3). The same shape drives events, curios, traps, shrines, rest
 * sites, treasure chests and exits, so the room screen needs one panel. Registry: src/data/events (sim-world).
 */
export interface EventDef {
  id: EventId;
  kind: 'event' | 'curio' | 'trap' | 'shrine' | 'rest' | 'treasure' | 'exit';
  curio?: CurioId;
  title: string;
  text: string;
  /** Art key for the room diorama prop / illustration. */
  art?: string;
  dungeons?: DungeonId[];
  minDepth?: number;
  weight: number;
  /** At most once per expedition. */
  once?: boolean;
  /** contract-2: spawn gates on story flags (`GameState.flags`): only offered when set / when not set. */
  requiresFlag?: string;
  excludesFlag?: string;
  choices: EventChoiceDef[];
}

/** A choice as presented right now. */
export interface RoomChoice {
  id: string;
  label: string;
  /** Tooltip: cost, risk. */
  hint?: string;
  /** Success chance in percent when the choice has a check and the hero may see it. */
  chance?: number;
  enabled: boolean;
  /** Why it is disabled. */
  disabledReason?: FailReason;
  /**
   * contract-10 (#907): the missing requirement in the player's words ("Needs the dying hunter's tin",
   * "Needs 40 coins", "Only in the dark"). Set by the sim whenever `enabled` is false; the UI prints it as is and
   * never falls back to a generic "Not here".
   */
  disabledText?: string;
  /**
   * contract-10 (ruling R8 of #907), RISK IS TELEGRAPHED: what picking this choice CAN cost, derived by
   * `roomPrompt` from every outcome the choice can reach (success, failure and chained events), so the player
   * knows before clicking. Kinds: `fight` (a `combat` effect), `wound` (damage, a wound, bleed / blight),
   * `stress` (positive stress), `loss` (items or gold taken beyond the stated price), `curse` (a negative trauma
   * or a negative buff). Omitted or empty = no such outcome. `risksOnFailureOnly` says the listed risks only
   * come from failing the check ("On failure: a fight") rather than from any outcome.
   */
  risks?: ChoiceRisk[];
  risksOnFailureOnly?: boolean;
}

/** contract-10: see `RoomChoice.risks`. */
export type ChoiceRisk = 'fight' | 'wound' | 'stress' | 'loss' | 'curse';

/** What the room panel shows: text and the choices available now. Null prompt = nothing to decide. */
export interface RoomPrompt {
  title: string;
  text: string;
  art?: string;
  choices: RoomChoice[];
  /**
   * contract-12: facts the player should know before choosing, printed under the text, one per line, in the
   * player's words (rest site: each wound the rest cannot mend and what would — "Right leg mangled: a Field
   * Surgery Kit could set it — you carry none"). Plain sentences, no markup. Omitted or empty = nothing to add.
   */
  notes?: string[];
}

/** Type-specific facts of the current room. */
export type RoomDetail =
  | { type: 'combat' | 'elite' | 'boss'; encounter: EncounterInstance; ambush: AmbushKind }
  | { type: 'treasure'; eventId: EventId; locked: boolean; mimic: boolean; mimicRevealed: boolean; opened: boolean }
  | { type: 'curio'; eventId: EventId; curio: CurioId; searched: boolean }
  | { type: 'trap'; eventId: EventId; detected: boolean; sprung: boolean }
  | { type: 'shrine'; eventId: EventId; used: ShrineAction | null }
  | { type: 'rest'; eventId: EventId; rested: boolean }
  | { type: 'merchant'; shop: ShopState }
  | { type: 'event'; eventId: EventId }
  | { type: 'exit'; eventId: EventId };

/**
 * `prompt`: waiting for `resolveRoom(choice)` · `combat`: a fight is running (`combat` set) ·
 * `loot`: the loot grid is open · `done`: nothing left, the player may move on.
 */
export type RoomPhase = 'prompt' | 'combat' | 'loot' | 'done';

/**
 * contract-2, AFTER A FIGHT (applied by `advanceCombat` in sim/run on the call that returns `combatEnd`):
 *  - `victory`: XP, `room.loot` filled, `room.phase` 'loot' (or 'done' when there is none); a boss sets
 *    `run.status` 'aftermath' once the room is left.
 *  - `defeat`: `die(state, cause)` is called by `advanceCombat` itself: `run.status` 'dead', `lastRun` filled.
 *    Callers never call `die` after a fight.
 *  - `fled` — contract-6, ruling R1 of #661, REPLACES the contract-2 text (which sent the hero back to
 *    `run.previous` and let the fight be re-entered): a successful flee means the hero got PAST the fight.
 *    `run.room` is cleared, `run.status` is 'map', `run.position` STAYS on the node, which is marked
 *    `visited` and `fled` (`MapNode.fled`): it counts as passed for movement (the next choices are its `next`),
 *    gives no loot and no XP (`CombatResult.xp` / `loot` of a fled fight are not granted) and can never be
 *    fought again. The price: FLEE_STRESS stress on top (RunEvent `stress`, reason 'fled') and the light the
 *    fight burnt; wounds, stress and spent items are kept. A FAILED attempt costs the turn, stress
 *    (`fleeFailed`) and lets the enemies act, as before. Fleeing is refused (`cannot_flee`) where
 *    `CombatContext.canFlee` is false: bosses cannot be fled.
 *    Events of the retreat, in order: `combatEnded { outcome: 'fled', fledNode }`, `stress { reason: 'fled' }`.
 */
export type AfterFight = CombatOutcome;

/** The room the hero is in. Generated on entry from the node's seed. */
export interface RoomState {
  nodeId: RoomId;
  type: RoomType;
  seed: number;
  /** Diorama variant index for the renderer (stable per room). */
  variant: number;
  phase: RoomPhase;
  detail: RoomDetail;
  prompt: RoomPrompt | null;
  combat: CombatState | null;
  /** Loot pile (grid id `loot`): the player drags what fits; the rest is left behind. */
  loot: Grid | null;
  /** Narrative lines so far (event outcomes, check results), oldest first. */
  log: { text: string; tone: LogTone }[];
  // --- sim-world addition (Phase 2) ---
  /** Choice ids already taken in this room (a chest inspected once, a tried choice greyed out). */
  used?: string[];
}

export interface HungerState {
  /** Rooms entered since the last meal. */
  roomsSinceMeal: number;
  /** The next meal is due when `roomsSinceMeal` reaches this (rolled 5–7, GDD §9.1). */
  nextMealAt: number;
  /** A meal was due and there was no ration: −HP and stress each room until fed. */
  starving: boolean;
}

/**
 * `map`: choosing the next room · `room`: inside a room (see `room.phase`) · `aftermath`: boss dead, choose
 * Descend / Return · `dead` / `extracted`: finished, summary pending; the run is removed when the player
 * continues to the village.
 */
export type RunStatus = 'map' | 'room' | 'aftermath' | 'dead' | 'extracted';

export type ExtractionMethod = 'boss' | 'exit' | 'return_bell';

export interface RunCounters {
  roomsEntered: number;
  roomsCleared: number;
  fights: number;
  kills: number;
  bossesKilled: number;
  xpGained: number;
  /** Deepest level reached. */
  deepest: number;
}

/**
 * An expedition (GDD §9).
 *
 * Gold (choice, GDD §7.5 / §9.1): banked gold is the number `VillageState.gold` and is never at risk. Gold found
 * in a dungeon is `gold_coins` ITEMS that take grid space (a `coin_purse` helps); the peddler trades in carried
 * coins. On returning to the village carried coins are deposited automatically; on death they are lost with
 * everything else outside the pouch.
 */
export interface RunState {
  id: InstanceId;
  seed: number;
  /** Stream for run-level rolls. Map, rooms and fights fork from `seed` by label so they are order-independent. */
  rng: RngState;
  dungeon: DungeonId;
  /** Level, 1-based. */
  depth: number;
  status: RunStatus;
  map: LevelMap;
  /** Node the hero is in / last visited; null before the first room of a level. */
  position: RoomId | null;
  /**
   * The node the hero stood in before entering `position` (null from the first row). contract-6: a fled fight
   * no longer returns here (R1); it is where "turn back" from a DETECTED trap leads (R2 of #661: the hero is put
   * back on this node with the trap room unvisited and still armed, and may choose another path).
   */
  previous?: RoomId | null;
  /** contract-2, unused since contract-6 (fled fights are never restarted); kept so old saves stay valid. */
  attempts?: Record<RoomId, number>;
  room: RoomState | null;
  /** 0–100 (GDD §9.1). */
  light: number;
  hunger: HungerState;
  buffs: TimedBonus[];
  counters: RunCounters;
  /** Events flagged `once` already seen this expedition. */
  seenEvents: EventId[];
  /** How the run ended, once it has. */
  ended?: { outcome: 'extracted'; method: ExtractionMethod } | { outcome: 'dead'; cause: DeathCause; killer?: CreatureId };
  // --- sim-world addition (Phase 2) ---
  /** The hero when the expedition started, for the summary (levels gained, traumas gained). */
  start?: { level: number; traumas: TraumaId[] };
  // --- post-MVP hirelings (ADR 0030) ---
  /** Hirelings who left the company during this expedition (dead, deserted), for the summary. Missing = none. */
  fallen?: CompanyFate[];
}

/**
 * What exploration tells the presentation layer (the `CombatEvent` of the dungeon). Returned by sim/run actions.
 */
export type RunEvent =
  | { type: 'runStarted'; dungeon: DungeonId; depth: number }
  | { type: 'roomEntered'; nodeId: RoomId; roomType: RoomType }
  | { type: 'light'; delta: number; light: number; band: LightBand }
  | { type: 'hunger'; ate: boolean; starving: boolean; rationsLeft: number }
  | { type: 'stress'; delta: number; stress: number; reason: StressReason }
  | { type: 'resolveTest'; virtueChance: number }
  | { type: 'affliction'; affliction: AfflictionId }
  | { type: 'virtue'; virtue: VirtueId }
  | { type: 'damage'; part: BodyPartId; amount: number; damageType: DamageType; hp: number }
  | { type: 'heal'; part?: BodyPartId; amount: number; hp: number }
  | { type: 'wound'; wound: WoundId; part?: BodyPartId; eye?: EyeId }
  | { type: 'woundTreated'; wound: WoundId; part?: BodyPartId; removed: boolean }
  | { type: 'statusApplied'; status: StatusId; severity?: BleedSeverity }
  | { type: 'statusExpired'; status: StatusId }
  | { type: 'deathsDoor'; entered: boolean }
  | { type: 'check'; check: StatCheck; chance: number; success: boolean }
  | { type: 'ambush'; kind: AmbushKind }
  | { type: 'combatStarted'; encounter: EncounterInstance }
  /** contract-6: `fledNode` is set when the outcome is 'fled': the node now marked `MapNode.fled`. */
  | { type: 'combatEnded'; outcome: CombatOutcome; fledNode?: RoomId }
  | { type: 'trapSprung'; detected: boolean; avoided: boolean }
  | { type: 'mimicRevealed' }
  | { type: 'loot'; items: InstanceId[] }
  | { type: 'itemGained'; itemId: InstanceId; baseId: ItemBaseId; count: number }
  | { type: 'itemLost'; baseId: ItemBaseId; count: number; reason: 'used' | 'cost' | 'stolen' | 'noSpace' | 'death' }
  /**
   * `delta` is the change of the purse the reason names: carried coins for found / spent / lost, banked gold for
   * deposited. contract-4: `deathFee` = banked gold taken by the Gravedigger (negative), `debtAdded` = debt
   * incurred (positive, no gold moved), `debtRepaid` = coins that went to the debt instead of the bank
   * (positive = debt reduced by that much). The debt reasons carry the resulting `debt`. (A separate `debt`
   * event type was asked for in #379; it is folded into `gold` so the exhaustive RunEvent switches of audio and
   * fx keep compiling: a death emits `deathFee` and, if the bank was short, `debtAdded`.)
   */
  | {
      type: 'gold';
      delta: number;
      reason: 'found' | 'spent' | 'deposited' | 'lost' | 'deathFee' | 'debtAdded' | 'debtRepaid';
      /** contract-4b: `VillageState.debt` after this event; set on the three debt reasons. */
      debt?: number;
    }
  | { type: 'xp'; amount: number }
  | { type: 'levelUp'; level: number; skillPoints: number }
  | { type: 'trauma'; trauma: TraumaId; gained: boolean }
  | { type: 'buff'; buff: TimedBonus; gained: boolean }
  | { type: 'reveal'; what: 'map' | 'mimic' | 'intents' | 'hiddenLoot' }
  | { type: 'roomCleared'; nodeId: RoomId }
  | { type: 'bossDefeated'; boss: CreatureId }
  | { type: 'descended'; depth: number }
  | { type: 'extracted'; method: ExtractionMethod; summary: RunSummary }
  | { type: 'died'; cause: DeathCause; summary: RunSummary }
  | { type: 'log'; text: string; tone: LogTone };

export type RunEventType = RunEvent['type'];

/** Shown on the death and extraction screens; kept as `GameState.lastRun`. */
export interface RunSummary {
  outcome: 'extracted' | 'dead';
  method?: ExtractionMethod;
  cause?: DeathCause;
  /** Name of what killed the hero. */
  killer?: string;
  dungeon: DungeonId;
  depth: number;
  counters: RunCounters;
  /** Coins deposited (extraction) or lost (death). */
  gold: number;
  /** Items brought home / lost, as base ids with counts for the list. */
  items: { baseId: ItemBaseId; rarity: Rarity; count: number }[];
  /** Sell value of `items`. */
  itemsValue: number;
  levelsGained: number;
  traumasGained: TraumaId[];
  /**
   * Persistent wounds the hero came back with. contract-7 (R3 of #661): TIMED conditions that pass on their own
   * (`deathsDoorRecovery`) are not listed here but in `conditions`, so the screens can label them apart.
   */
  wounds: WoundId[];
  /** contract-7: timed conditions the hero came back with (today only `deathsDoorRecovery`). Missing = none. */
  conditions?: WoundId[];
  // --- contract-4, death debt (see `VillageState.debt`); all optional, missing = 0 ---
  /** Death: the Gravedigger's fee for the patch-up. `deathFee = feePaid + debtAdded`. */
  deathFee?: number;
  /** Death: the part of the fee taken from banked gold at once. */
  feePaid?: number;
  /** Death: the part that could not be paid and became debt. */
  debtAdded?: number;
  /** Extraction: carried coins that went to the debt instead of the bank (`gold` is what was actually banked). */
  debtRepaid?: number;
  /** The debt after this run was settled. */
  debt?: number;
  /** post-MVP permadeath (ADR 0028): the death ended the hunt (no Gravedigger, no fee, no burial kit). */
  permadeath?: boolean;
  // --- post-MVP hirelings (ADR 0030) ---
  /** What became of each hireling who marched (missing = the hero went alone). */
  company?: CompanyFate[];
}

// ===============================================================================================================
// §10 Village
// ===============================================================================================================

/** Registry: src/data/shops (sim-world). */
export interface ShopDef {
  id: ShopId;
  /** The building it is in; omitted for the dungeon peddler. */
  building?: BuildingId;
  name: string;
  keeper: string;
  /** Greeting lines. */
  barks: string[];
  /** Always in stock, unlimited. */
  staples: ItemBaseId[];
  /** Random stock rolled at each restock. */
  stock: { kinds?: ItemKind[]; baseIds?: ItemBaseId[]; count: IntRange; rarities?: Partial<Record<Rarity, number>> }[];
  /** Price multipliers in percent of item value: buying from the shop, selling to it. */
  buyPct: number;
  sellPct: number;
  /** Kinds it buys; omitted = nothing, the market buys everything (GDD §10 "sell anything"). */
  buys?: ItemKind[] | 'all';
  services: ServiceId[];
}

/** One offer. `stock` −1 = unlimited (staples). */
export interface ShopOffer {
  item: ItemInstance;
  price: number;
  stock: number;
}

export interface ShopState {
  id: ShopId;
  offers: ShopOffer[];
  /** Items the player sold here this visit cycle, available to buy back at the sale price until restock. */
  buyback: ShopOffer[];
  /** `GameState.meta.expeditions` at the last restock. */
  restockedAt: number;
}

/** What a service applies to. */
export type ServiceTarget =
  | { kind: 'none' }
  | { kind: 'wound'; woundId: InstanceId }
  | { kind: 'trauma'; trauma: TraumaId }
  | { kind: 'item'; itemId: InstanceId; runeItemId?: InstanceId; socket?: number }
  | { kind: 'prosthetic'; itemId: InstanceId; socket: ProstheticSocket };

/** A service as offered right now: `listServices(state, building)` (sim/village). */
export interface ServiceOffer {
  service: ServiceId;
  target: ServiceTarget;
  label: string;
  description: string;
  price: number;
  enabled: boolean;
  disabledReason?: FailReason;
}

export interface VillageState {
  /** Banked gold (GDD §10: starts at 250). */
  gold: number;
  /** 10 wide; rows = 12 + 4 × vaultLevel, up to 40 (GDD §7.1). */
  stash: Grid;
  /** Vault upgrades bought (0–7). */
  vaultLevel: number;
  /**
   * Secure pouch upgrades bought (0 = 2×2, 1 = 3×3). contract-2: this is the source of truth for the pouch
   * size; `upgradePouch` resizes the equipped pouch's grid with it (see `HeroInventory`).
   */
  pouchLevel: number;
  shops: Partial<Record<ShopId, ShopState>>;
  unlockedDungeons: DungeonId[];
  /** Deepest level whose boss was killed, per dungeon. */
  progress: Partial<Record<DungeonId, number>>;
  /**
   * contract-4, DEATH DEBT (coordinator ruling #376, addendum to ADR 0007). Gold owed to the Gravedigger;
   * missing = 0, never negative. On death he mends the hero as before and bills a fee = DEATH_FEE_PCT % of what
   * the Surgeon and the Chapel would have charged for exactly those treatments (at least DEATH_FEE_MIN). The
   * fee is taken from banked `gold` at once; what cannot be paid is added here. While `debt > 0`:
   *  - every gain of banked gold pays the debt FIRST (coins deposited on extraction / return / at the Vault,
   *    proceeds of sales in village shops); only the rest reaches `gold`;
   *  - village shop buy prices are DEBT_PRICE_PCT % higher (`buyPrice`; the peddler is not affected).
   * Only sim/run (`die`) raises it and only sim/village lowers it.
   *
   * contract-10 (ruling R7 of #907) SOFTENS the three amounts above; where they differ, this paragraph rules:
   *  - on death the Gravedigger takes at most DEATH_FEE_BANK_SHARE_PCT % of the banked gold toward his fee
   *    (`paid = min(fee, floor(gold × share / 100))`); the rest of the fee becomes debt;
   *  - the debt never exceeds DEBT_CAP: what would go beyond it is written off (not owed, not recorded);
   *  - a gain of banked gold pays the debt with DEBT_REPAY_SHARE_PCT % of it (`toDebt = min(debt,
   *    ceil(gain × share / 100))`), the other part reaches `gold` — income is shared, not confiscated.
   * `RunSummary.deathFee` is the fee actually charged (`feePaid + debtAdded`, i.e. after the write-off).
   */
  debt?: number;
  // --- post-MVP flea market (ADR 0032) ---
  /** The Pale Market's flea board and price memory (sim/village/market.ts); missing = an untouched market. */
  market?: MarketState;
  // --- end post-MVP flea market ---
  // --- post-MVP hirelings (ADR 0030) ---
  /**
   * Hirelings for hire at the Gravedigger's Gate, re-rolled after every expedition from the save seed. Missing or
   * stale (`rolledAt !== meta.expeditions`) = read through `companyRoster` (sim/party), which derives it.
   */
  roster?: HirelingRoster;
}

// --- post-MVP flea market (ADR 0032) ---------------------------------------------------------------------------

/**
 * A stash item put up on the flea board at an asking price (escrow: it is in no grid while listed). Buyers come
 * once per expedition (`tickMarket`, at the restock): sold, the gold is banked (debt share first); not sold, the
 * listing turns `unsold` and stays on the board until it is relisted (a new fee) or withdrawn.
 */
export interface FleaListing {
  /** = the item's id. */
  id: InstanceId;
  item: ItemInstance;
  /** Asking price for the whole stack, whole gold. */
  ask: number;
  /** Fee paid when listed (never refunded). */
  fee: number;
  /** `meta.expeditions` when listed. */
  listedAt: number;
  status: 'listed' | 'unsold';
}

/** One line of the "sold while you were away" notice. */
export interface FleaSaleNotice {
  baseId: ItemBaseId;
  name: string;
  rarity: Rarity;
  stack: number;
  /** The asking price the buyer paid. */
  price: number;
  /** Of it: paid to the Gravedigger's debt, and banked. */
  repaid: number;
  banked: number;
}

export interface MarketState {
  /**
   * Price pressure per item base in percent points (−50 … +20; missing = 0): what merchants pay and the flea
   * market's fair value are × (100 + p) %, merchants sell at × (100 + max(0, p)) %. Set at each restock.
   */
  pressure?: Partial<Record<ItemBaseId, number>>;
  /** Trades since the last restock per base (sales −1, purchases of non-staples +1); folded into `pressure`. */
  pending?: Partial<Record<ItemBaseId, number>>;
  /** The last pressures (oldest first, at most 8) of bases that moved, for the trend shown at the market. */
  history?: Partial<Record<ItemBaseId, number[]>>;
  listings?: FleaListing[];
  /** What the buyers did at the last restock; `seen` once the player dismissed it. */
  report?: { expedition: number; sold: FleaSaleNotice[]; unsold: number; seen?: boolean };
}

export interface ShopOffer {
  /**
   * A buyback lot whose sale was counted as market supply (ADR 0032): buying the whole lot back cancels exactly that
   * count. Missing on lots of older saves and on lots that were never counted (charity, coin), which cancel nothing.
   */
  supplyCounted?: boolean;
}

// --- end post-MVP flea market ----------------------------------------------------------------------------------

// ===============================================================================================================
// The hero
// ===============================================================================================================

export interface Hero {
  id: InstanceId;
  name: string;
  origin: OriginId;
  /** 1..MAX_LEVEL. */
  level: number;
  /** XP into the current level: 0 ≤ xp < xpToNext(level) (GDD §3.4). Never lost. */
  xp: number;
  /** Unspent passive points (1 per level gained). */
  skillPoints: number;
  /** Base 10 + origin spread; everything else comes from modifiers. */
  baseAttributes: Attributes;
  tree: TreeState;
  body: Body;
  mind: Mind;
  /** Current essence (max from stats). */
  essence: number;
  /** Persistent statuses carried between rooms (`bleed`, `blight`); fight-only statuses live on the combatant. */
  statuses: StatusInstance[];
  inventory: HeroInventory;
  tactics: TacticRule[];
}

/**
 * contract-2: what a consumable used outside combat is applied to (`useItem` in sim/run). Which field is needed
 * depends on the item's effects: `treatWound` → `woundId`; `coatWeapon` → `weaponId` (default: main hand);
 * `respec` (`lethe_water`) → `nodeId`, the tree node to refund: `useItem` checks `canRefund`, calls `refundNode`
 * and only then spends the item, so the lethe rule lives in the sim, not in the UI.
 */
export interface UseItemTarget {
  woundId?: InstanceId;
  weaponId?: InstanceId;
  combatantId?: CombatantId;
  nodeId?: TreeNodeId;
}

/** contract-2: a problem `validateTactics` (sim/combat) found in one rule. */
export interface TacticProblem {
  /** Index of the rule in the list. */
  index: number;
  ruleId: InstanceId;
  /**
   * `error`: the rule can never work (unknown id, malformed); `warning`: not usable with the current loadout (no
   * weapon grants the skill, the hand is gone, the scroll slot is sealed); `info` (sim-combat addition, additive):
   * the rule only WAITS for something the hero does not carry yet — an item that is not on the belt, a spell
   * that is not prepared. Default rule lists name such things on purpose; show them muted, not as a fault.
   */
  severity: 'error' | 'warning' | 'info';
  message: string;
}

/** Options of a new game (title screen, `__ds.newGame`). */
export interface NewGameOptions {
  name?: string;
  origin?: OriginId;
  seed?: number;
  /** post-MVP permadeath (ADR 0028). Default 'standard'. */
  mode?: GameMode;
  /** post-MVP permadeath (ADR 0028): the hunt's unique id (made by the app), kept on a permadeath state only. */
  huntId?: string;
}

// ===============================================================================================================
// Settings (persisted separately from the save, key `ds.settings`)
// ===============================================================================================================

export interface Settings {
  version: number;
  /** 0..1 per bus. */
  volume: { master: number; music: number; sfx: number };
  gore: GoreLevel;
  /** Screen shake scale 0..1 (0 = off). */
  screenShake: number;
  /** Default speed when a fight starts. */
  combatSpeed: CombatSpeed;
  // --- post-MVP controller support and input rebinding ---
  /** Rebound inputs (ADR 0033); absent = every action on its default keys and buttons. */
  controls?: ControlBindings;
}

// --- post-MVP controller support and input rebinding ---
/**
 * Player overrides of the input bindings, per device: action id (`src/app/input/actions.ts`) → keys (normalised
 * `KeyboardEvent.key`) or standard-mapping pad inputs. Only actions that differ from their defaults are stored; an
 * empty list unbinds an action.
 */
export interface ControlBindings {
  keyboard?: Record<string, string[]>;
  gamepad?: Record<string, string[]>;
}

// ===============================================================================================================
// GameState — the save
// ===============================================================================================================

/** Bump when the save shape changes and add a migration in src/core/save.ts. */
export const GAME_STATE_VERSION = 1;

export interface GameMeta {
  /** Expeditions started (drives shop restock). */
  expeditions: number;
  deaths: number;
  extractions: number;
  kills: number;
  bossesKilled: number;
}

/**
 * The single serializable game state (ARCHITECTURE "Rules between layers").
 *  - `hero` is null until a game is created on the title screen.
 *  - `run` is null in the village; while it is set the hero is in a dungeon.
 *  - The screen is NOT saved: the app derives where to resume from `hero` / `run.status` / `run.room.phase`.
 */
export interface GameState {
  version: number;
  /** Master seed of this save; run seeds derive from it and `meta.expeditions`. */
  seed: number;
  ids: IdSource;
  hero: Hero | null;
  village: VillageState;
  run: RunState | null;
  /** Summary of the last finished run, for the death / extraction screens. */
  lastRun: RunSummary | null;
  meta: GameMeta;
  /** Story flags set by events. */
  flags: Record<string, boolean | number | string>;
  /** post-MVP permadeath (ADR 0028): how death is resolved. Missing = 'standard' (every save before it). */
  mode?: GameMode;
  /**
   * post-MVP permadeath (ADR 0028): a unique id of this hunt, made by the APP at creation (the sim stays
   * deterministic: it only copies `NewGameOptions.huntId`). Burials, tombstones and conditional save erasure key on
   * it. Only permadeath hunts carry it.
   */
  huntId?: string;
  // --- post-MVP hirelings (ADR 0030) ---
  /** The hero's company: hired fighters and the formation. Missing = nobody hired (read through `partyOf`, sim/party). */
  party?: PartyState;
}

// --- post-MVP permadeath (ADR 0028) ---------------------------------------------------------------------------
/** 'standard': the Gravedigger drags a dead hero home (ADR 0007). 'permadeath': death ends the hunt and the save. */
export type GameMode = 'standard' | 'permadeath';

/** One entry of the Graveyard (the Fallen): a permadeath hero whose hunt ended in death. Plain JSON. */
export interface FallenHero {
  /** The hunt's `huntId` (fallback: seed + run id), so recording it twice keeps one entry. */
  id: string;
  name: string;
  origin: OriginId;
  level: number;
  dungeon: DungeonId;
  depth: number;
  cause?: DeathCause;
  /** Name of what killed the hero, when known. */
  killer?: string;
  /** Expeditions walked, the fatal one included. */
  expeditions: number;
  kills: number;
  /** YYYY-MM-DD, set by the app when it records the death (the sim has no clock). */
  date?: string;
}
// --- end post-MVP permadeath ---

// ===============================================================================================================
// --- post-MVP hirelings (ADR 0030): a party of up to PARTY_MAX — the hero and hired fighters ---------------------
// ===============================================================================================================

/** One part of a hireling's body between fights (ids: BODY_PARTS; maxima come from class and level). */
export interface HirelingPart {
  hp: number;
  condition: PartCondition;
}

/**
 * A hired fighter (or one offered for hire). Plain JSON. In a fight it is a `Combatant` of kind `'hireling'` with
 * the same `id`, driven by the creature AI over its class's skills; sim/run mirrors HP, part conditions and stress
 * back here after every action, so a save in mid-fight is valid.
 * Simplified against the hero on purpose: no equipment grid (a fixed kit, lost with the body), no persistent
 * wounds beyond a part's `condition`, no Death's Door (a vital part at 0 kills), stress 0..HIRELING_STRESS_MAX
 * with one consequence (the nerve breaks: weaker for the rest of the fight, gone after it).
 */
export interface Hireling {
  /** Deterministic: `hl_<expedition>_<index>` of the roster roll that offered it. */
  id: InstanceId;
  classId: HirelingClassId;
  name: string;
  /** 1..HIRELING_MAX_LEVEL. */
  level: number;
  /** XP into the current level (`xpToNext`, as the hero). */
  xp: number;
  parts: Record<BodyPartId, HirelingPart>;
  stress: number;
  /** Expeditions marched and kills made in this company (the record on the company screen). */
  expeditions: number;
  kills: number;
}

/** The company. `order` is the formation, front rank first: hireling ids and `HERO_COMBATANT_ID`. */
export interface PartyState {
  members: Hireling[];
  order: CombatantId[];
}

export interface HirelingRoster {
  /** `GameState.meta.expeditions` when it was rolled. */
  rolledAt: number;
  offers: Hireling[];
}

/** What became of a hireling on an expedition (run summary, death and extraction screens). */
export interface CompanyFate {
  name: string;
  classId: HirelingClassId;
  level: number;
  /**
   * `returned`: came home with the hero · `dead`: fell in the dungeon · `deserted`: nerve broke, slipped away ·
   * `escaped`: got out alive when the hero fell (still under contract) · `lost`: did not get out when the hero fell.
   */
  fate: 'returned' | 'dead' | 'deserted' | 'escaped' | 'lost';
}

/**
 * The fighter of a hireling class in the shape the creature engine reads (parts, weighted skills, stats at level 1,
 * scaling per level). It is an `EnemyDef` without an id: a hireling is not a creature of the bestiary.
 */
export type FighterDef = Omit<EnemyDef, 'id'>;

/** Registry: src/data/hirelings (`HIRELING_CLASS_DEFS`, `getHirelingClass`). */
export interface HirelingClassDef {
  id: HirelingClassId;
  name: string;
  description: string;
  /** Where the class wants to stand: `front` = ranks 1–2, `back` = behind them (default formation, roster hint). */
  line: 'front' | 'back';
  /** One line for the roster: what it does in a fight. */
  role: string;
  /** Signing fee and wage per expedition at level 1 (gold); both grow with level (`hireFee`, `wageOf`: sim/party). */
  fee: number;
  wage: number;
  /** The fixed kit (shown read-only; it is theirs and is lost with them). Slots it fills are the bases' own. */
  kit: ItemBaseId[];
  fighter: FighterDef;
}
// --- end post-MVP hirelings ------------------------------------------------------------------------------------

// ===============================================================================================================
// Registry map — where content lives (each `index.ts` exports the list, a `getX(id)` that throws on unknown ids,
// and where useful a `findX(id): X | undefined`)
// ===============================================================================================================
//
// | registry (owner)                    | exports                                                              |
// |-------------------------------------|----------------------------------------------------------------------|
// | src/data/origins/   (sim-character) | ORIGIN_DEFS, getOrigin(id): OriginDef                                |
// | src/data/tree/      (sim-character) | TREE_NODES, getTreeNode(id): TreeNodeDef                             |
// | src/data/body/      (sim-character) | getWoundDef, getTraumaDef, getAfflictionDef, getVirtueDef            |
// | src/data/items/     (sim-items)     | ITEM_BASE_DEFS, getItemBase(id): ItemBaseDef, RELICS, getRelic,      |
// |                                     | LOOT_TABLES, getLootTable                                            |
// | src/data/affixes/   (sim-items)     | AFFIXES, getAffix(id): AffixDef                                      |
// | src/data/sets/      (sim-items)     | SET_DEFS, getSet(id): SetDef, SYNERGIES, getSynergy(tag): SynergyDef |
// | src/data/skills/    (sim-combat)    | SKILLS, getSkill(id): SkillDef, STATUS_DEFS, getStatusDef(id)        |
// | src/data/spells/    (sim-combat)    | SPELL_DEFS, getSpell(id): SpellDef                                   |
// | src/data/enemies/   (sim-combat)    | ENEMY_DEFS, getEnemy(id): EnemyDef, ENCOUNTERS, getEncounter(id)     |
// | src/data/dungeons/  (sim-world)     | DUNGEON_DEFS, getDungeon(id): DungeonDef                             |
// | src/data/events/    (sim-world)     | EVENTS, getEvent(id): EventDef                                       |
// | src/data/shops/     (sim-world)     | SHOP_DEFS, getShop(id): ShopDef                                      |
//
// `src/data` may import `src/sim/types.ts` (types only) and `src/data/ids.ts`; `src/sim/<area>` imports the
// registries it needs. Neither imports render, ui, audio or app.

// --- post-MVP item durability (ADR 0031, docs/systems/items.md "Durability") ------------------------------------

export interface ItemInstance {
  /**
   * Durability points lost (weapons, shields, firearms, armour; see `maxDurability` in sim/items). Missing or 0 =
   * whole, so items of older saves load at full durability. At `maxDurability` the item is broken: it stays in
   * its slot but gives no stats, armour or skills until repaired. Below 25 % it is worn (−10 % damage / armour).
   */
  wear?: number;
}

/** How a piece of gear is holding up (`wearState`, sim/items). */
export type WearState = 'whole' | 'worn' | 'broken';

export interface ItemView {
  /** Items with durability: points left, maximum and state (tooltip bar, wear pips). */
  durability?: { current: number; max: number; state: WearState };
}

export interface UseItemTarget {
  /** `repairGear` (repair kit): the item to mend; default the equipped piece with the lowest durability fraction. */
  gearId?: InstanceId;
}

// --- end post-MVP item durability ---

// --- post-MVP tutorial (ADR 0035) --------------------------------------------------------------------------------

export interface Settings {
  /** The guided tours and one-shot hints (src/app/tutorial.ts); absent = nothing seen yet, hints on. */
  tutorial?: TutorialProgress;
}

/** What the player has already been shown. Stored with the settings (not the save): it belongs to the player. */
export interface TutorialProgress {
  /** Tours finished or skipped (ids of `TOUR_IDS`, src/app/tutorial.ts). A tour in this list is not offered again. */
  seen?: string[];
  /** One-shot hints dismissed (ids of `HINT_IDS`). */
  hints?: string[];
  /** The player turned the one-shot hints off (Settings → Tutorial). */
  hintsOff?: boolean;
}

// --- end post-MVP tutorial ---

// --- assets v2: the art set (ADR 0036) -----------------------------------------------------------------------------

export interface Settings {
  /**
   * Which art the dungeon is drawn with: `legacy` = the procedural pixel art made in code, `v2` = the generated
   * gothic set of `assets/v2`, with the legacy art standing in for every asset the pack does not have. Absent =
   * `v2` (src/app/settings.ts `artSetOf`). Presentation only: the sim never reads it.
   */
  artSet?: 'legacy' | 'v2';
}

// --- end assets v2 ---

// --- assets v2: the sound set (ADR 0037) ---------------------------------------------------------------------------

export interface Settings {
  /**
   * Which sounds play: `legacy` = the synth made in code (ADR 0003, 0017), `v2` = the generated files of
   * `assets/v2/audio`, with the synth standing in for every id the pack does not have. Absent = `v2`
   * (src/app/settings.ts `soundSetOf`). Presentation only: the sim never reads it.
   */
  soundSet?: 'legacy' | 'v2';
}
