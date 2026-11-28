// The ActorSprite contract: every fighter on the battle stage (hero, enemies, bosses, the hero-side bone thrall)
// implements it. The battle scene owns positions, timing of turns and effects; an actor owns its look, its pose
// and the moments inside its animations (`impact`, `release`, `done`) the scene syncs damage, FX and SFX to.
//
// Rendering follows ADR 0009 and docs/ART_DIRECTION.md: actors draw their ALBEDO (fully lit, palette colours, ink
// outline) into the scene's PixelBuffer; the scene's LightMap lights the frame afterwards. Pixels in an actor's
// emissive colours (eyes, lantern glass, magic) are flagged so the light map leaves them unlit, and every opaque
// actor pixel is flagged in the occlusion mask (light floor for actors, volumetric overlays pass behind them).
//
// Coordinates: x right, y down, game pixels at 640x360. An actor's anchor is the point between its feet on the
// floor line (OSSUARY_LAYOUT.stageY = 270 in the style frame). Actors are authored FACING RIGHT; enemies are
// drawn with `flip: true` (facing the hero on the left). Sizes per ART_DIRECTION.md §4: humanoids ~90 px,
// commons 70-100, elites ~110, bosses 140-220 (may rise into the top HUD strip).

import type { PixelBuffer } from '../pixel/buffer';
import type { Light } from '../pixel/light';
import type { BodyPartId, CreatureId, CreaturePartId, EquipSlot, GoreLevel, ItemBaseId, OriginId, ProstheticId, Rarity, StatusId } from '../../data/ids';
import type { SkillAnim } from '../../sim/types';

/** Animations every actor understands besides the skill families. */
export const ACTOR_BASE_ANIMS = [
  /** breathing loop, secondary motion */
  'idle',
  /** walk cycle in place (the scene moves the actor) */
  'walk',
  /** quick step toward the target before a melee skill (in place; the scene moves) */
  'advance',
  /** step back to the slot */
  'retreat',
  /** flinch from a blow (one-shot) */
  'hit',
  /** heavy recoil / stun wobble (one-shot) */
  'stagger',
  /** sidestep / lean away (one-shot) */
  'dodge',
  /** collapse (one-shot, ends on the `dead` pose) */
  'death',
  /** lying dead (static loop) */
  'dead',
  /** boss phase change (bosses with phases; others fall back to `stagger`) */
  'transform',
] as const;
export type ActorBaseAnim = (typeof ACTOR_BASE_ANIMS)[number];

/** Every SkillAnim of the contract (src/sim/types.ts), as a runtime list. Kept exhaustive by a type test. */
export const SKILL_ANIMS = [
  'swing_light',
  'swing_heavy',
  'thrust',
  'stab',
  'shoot',
  'throw',
  'cast',
  'guard',
  'bite',
  'claw',
  'slam',
  'breath',
  'shriek',
  'buff',
  'use_item',
  'flee',
] as const satisfies readonly SkillAnim[];

export type ActorAnim = SkillAnim | ActorBaseAnim;
export const ACTOR_ANIMS: readonly ActorAnim[] = [...ACTOR_BASE_ANIMS, ...SKILL_ANIMS];

/**
 * When an actor lacks a specific animation it plays the first one it has from this chain (then `idle`). Actors
 * must still implement every anim their sim skills use (reviewers check); the chain only keeps the scene safe.
 */
export const ANIM_FALLBACK: Readonly<Record<ActorAnim, readonly ActorAnim[]>> = {
  idle: [],
  walk: ['advance', 'idle'],
  advance: ['walk', 'idle'],
  retreat: ['walk', 'advance', 'idle'],
  hit: ['stagger', 'idle'],
  stagger: ['hit', 'idle'],
  dodge: ['hit', 'idle'],
  death: ['stagger', 'hit'],
  dead: ['death'],
  transform: ['stagger', 'shriek', 'hit'],
  swing_light: ['swing_heavy', 'stab', 'claw', 'slam'],
  swing_heavy: ['swing_light', 'slam', 'claw'],
  thrust: ['stab', 'swing_light'],
  stab: ['thrust', 'swing_light', 'claw'],
  shoot: ['throw', 'cast'],
  throw: ['shoot', 'cast', 'swing_light'],
  cast: ['buff', 'shriek', 'use_item'],
  guard: ['buff', 'idle'],
  bite: ['claw', 'swing_light', 'slam'],
  claw: ['bite', 'swing_light', 'slam'],
  slam: ['swing_heavy', 'claw', 'bite'],
  breath: ['shriek', 'cast'],
  shriek: ['cast', 'buff'],
  buff: ['cast', 'guard'],
  use_item: ['buff', 'cast'],
  flee: ['retreat', 'walk', 'dodge'],
};

/** Moments inside an animation, as fractions 0..1 of its duration (absent = the anim has no such moment). */
export interface AnimTiming {
  /** total length in ms (loops: one cycle) */
  duration: number;
  loop: boolean;
  /** the blow lands: apply damage, hit FX, impact SFX */
  impact?: number;
  /** a projectile / spell / thrown item leaves the actor: spawn it at attach('muzzle' | 'weaponTip' | 'mouth') */
  release?: number;
}

export type ActorEventType = 'impact' | 'release' | 'done';

export interface ActorEvent {
  type: ActorEventType;
  anim: ActorAnim;
  /** ms since play() */
  t: number;
}

export interface PlayOptions {
  /** playback rate (2 = twice as fast; the battle speed setting). Default 1. */
  speed?: number;
  /** force looping (default: the anim's own setting) */
  loop?: boolean;
  /** called for impact / release / done of THIS play() (also delivered to onEvent of the actor) */
  onEvent?: (e: ActorEvent) => void;
  /** which skill/spell/item drives a generic anim (e.g. 'shoot' with a flintlock vs a crossbow), if it matters */
  variant?: string;
}

/** Named attachment points for FX and the HUD. Creature part ids are also valid points. */
export type AttachPoint =
  | 'anchor'
  | 'head'
  | 'chest'
  | 'mouth'
  | 'eyeL'
  | 'eyeR'
  | 'weapon'
  | 'weaponTip'
  | 'offhand'
  | 'muzzle'
  | 'overhead'
  | CreaturePartId;

/**
 * How a body part looks. `severed` hides the part and its children and draws a stump. A part the sim can destroy
 * but not sever (a mimic's lid, a brood sac, the choir's mouths) shows 'mangled'/'severed' as destroyed in place.
 */
export type PartVisual = 'ok' | 'hurt' | 'mangled' | 'severed';

export type BloodKind = 'fresh' | 'undead' | 'ichor' | 'none';

/** A detached part, ready for the FX system to throw: rendered in the actor's current pose and facing. */
export interface GibSprite {
  buf: PixelBuffer;
  /** rotation pivot inside buf (the cut) */
  pivot: readonly [number, number];
  /** where the pivot is, relative to the actor's anchor, at the moment of detaching (facing applied) */
  from: readonly [number, number];
  /** what bleeds out of the cut */
  blood: BloodKind;
  part: CreaturePartId;
}

export interface DrawOptions {
  /** mirror (enemies face left). Default: the actor's `facing`. */
  flip?: boolean;
  /** scene emissive mask (target.w * target.h bytes): pixels in the actor's emissive colours are flagged */
  emissive?: Uint8Array;
  /** scene occlusion mask: every opaque actor pixel is flagged (actor light floor, shafts pass behind) */
  occlusion?: Uint8Array;
}

/** One rendered frame: the albedo buffer and where its anchor is. */
export interface ActorFrame {
  buf: PixelBuffer;
  /** anchor (feet) inside buf, AFTER facing is applied */
  anchor: readonly [number, number];
  /** palette colours that must stay unlit (eyes, lantern glass, magic) */
  emissive: readonly number[];
}

/** Persistent condition that changes the look (not the pose clips). */
export interface ActorCondition {
  /** 0..1 blood-soaked as a fight goes on */
  bloodied?: number;
  /** Death's Door posture / tint */
  deathsDoor?: boolean;
  /** mind state aura hook (hero) */
  mind?: 'steady' | 'afflicted' | 'virtuous';
  /** the player's gore setting (settings.gore): 'off' dresses stumps and drops soaking/drips, 'reduced' keeps
   * stumps dry. Default 'full'. FX are gated separately by the FX system. */
  gore?: GoreLevel;
}

export interface ActorSprite {
  readonly id: CreatureId | 'hero';
  /** frame buffer size; the anchor is where the feet are (see `frame().anchor`) */
  readonly size: { readonly w: number; readonly h: number };
  /** nominal standing height in px (HUD plates float above it) and how many ranks it occupies */
  readonly height: number;
  readonly ranks: 1 | 2;
  /** authored facing; enemies are drawn flipped by default */
  readonly facing: 'left' | 'right';
  /** true for stand-in art (no real sprite registered yet) */
  readonly placeholder?: boolean;

  /** start an animation from its first frame (fallbacks via ANIM_FALLBACK) */
  play(anim: ActorAnim, opts?: PlayOptions): void;
  /** the animation currently playing and its clip time (ms) */
  readonly anim: ActorAnim;
  readonly time: number;
  /** advance time; fires impact/release/done callbacks that fall inside the step; one-shots end on their last pose
   * and then return to `idle` (except `death`, which ends on `dead`, and a one-shot `dead` such as the hero dragged
   * away, which rests on its last pose) */
  update(dtMs: number): void;
  /** timing of an animation without playing it (the scene plans turns with it) */
  timing(anim: ActorAnim): AnimTiming;
  /** which anims this actor really implements (no fallback) */
  readonly anims: readonly ActorAnim[];
  /** subscribe to all events (returns unsubscribe) */
  onEvent(fn: (e: ActorEvent) => void): () => void;

  /** the current frame (cached until time/state changes) */
  frame(opts?: { flip?: boolean }): ActorFrame;
  /** blit the current frame with its anchor at (x, y) into the scene albedo; flags emissive/occlusion masks */
  draw(target: PixelBuffer, x: number, y: number, opts?: DrawOptions): void;
  /** offset of a point from the anchor in the current frame (facing applied); undefined if missing (severed) */
  attach(point: AttachPoint, opts?: { flip?: boolean }): readonly [number, number] | undefined;
  /** lights the actor carries (lantern, glowing eyes, burning weapon) when standing with its anchor at (x, y) */
  lights(x: number, y: number, opts?: { flip?: boolean }): Light[];

  /** body state by sim part id; parts not listed keep their state. Severing hides the part + children, draws a stump */
  setParts(parts: Partial<Record<CreaturePartId, PartVisual>>): void;
  /** sever a part now and return it as a gib (undefined if the actor has no such part or it is already gone) */
  detach(part: CreaturePartId): GibSprite | undefined;
  /** active statuses: the actor may tint/pose (frozen, stunned, burning); the FX system draws particles at attach points */
  setStatuses(statuses: readonly StatusId[]): void;
  setCondition(condition: ActorCondition): void;
  /**
   * Bosses: jump to a phase (0-based) without animating, e.g. when a saved fight resumes or a phaseChange event
   * was skipped. Playing `transform` animates into the next phase and steps the phase by itself when it ends.
   * Optional: actors without phases leave it out.
   */
  setPhase?(index: number): void;
  /**
   * Share of max HP left, 0..1 (the combatant's hp / maxHp), set by the scene whenever it changes. Actors that show
   * damage by amount rather than by part (a swarm thinning out, a boss's wounds opening) read it. Optional: actors
   * without such a look leave it out; RigActor stores it in `RigActorState.health` (default 1) for parts and clips.
   */
  setHealth?(fraction: number): void;
}

export interface ActorOptions {
  /** seeded variety (palette swaps, details): the same seed gives the same look */
  seed?: number;
  /** named variant (e.g. 'helm' | 'rags' | 'jawless'), creature-specific */
  variant?: string;
  /** override the authored facing (a hero-side bone thrall faces right) */
  facing?: 'left' | 'right';
  elite?: boolean;
  /** boss phase index (0-based) */
  phase?: number;
}

export type ActorFactory = (opts?: ActorOptions) => ActorSprite;

/** Modules matching src/render/sprites/<area>/actors.ts export this. */
export interface ActorModule {
  actors?: Partial<Record<CreatureId, ActorFactory>>;
}

// ---- the hero's look ---------------------------------------------------------------------------------------------

export type EyeVisual = 'intact' | 'injured' | 'lost' | 'glass' | 'eldritch';

/** What the hero paper doll needs to know; built purely from a Hero by `heroLook()` (src/render/sprites/hero). */
export interface HeroLook {
  origin: OriginId;
  /** equipped item bases per slot (+ rarity for accents, relic id for unique looks) */
  equipment: Partial<Record<EquipSlot, { baseId: ItemBaseId; rarity: Rarity; relicId?: string }>>;
  /** a lantern hanging from the belt (GDD §5.1): it glows */
  beltLantern?: boolean;
  parts: Record<BodyPartId, PartVisual>;
  prosthetics: Partial<Record<'armL' | 'armR' | 'legL' | 'legR' | 'eyeL' | 'eyeR', ProstheticId>>;
  eyes: { eyeL: EyeVisual; eyeR: EyeVisual };
  condition: ActorCondition;
}
