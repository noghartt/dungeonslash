/**
 * Combat effects of the first-person fight: what is playing, where, since when. The art and its choreography are
 * fp/fx's (`fxFrame`, `fxAreaFrame`, `drawScreenFx` of src/render/fp/fx/combat: every spell, physical and
 * improvised hits, heal / block / dodge, status and enchant auras, death dissolves — pure functions of the time
 * since an effect began). This layer is the scene's side of that seam: the battle scene says WHAT happened WHERE
 * (`add`, `aura`, `screen`), the layer samples each effect on the fight clock every composed frame and adds its
 * billboards, points and tinted lights to the stage, so a spell lights the walls it passes.
 */
import type { DamageType, GoreLevel, SpellId, StatusId } from '../../../data/ids';
import type { PixelBuffer } from '../../pixel/buffer';
import { EFFECTS, drawScreenFx, fxClip, fxDry, fxForBlock, fxForDeath, fxForDodge, fxForHeal, fxForHit, fxForSpell, fxForStatus, fxFrame, type FxId } from '../../fp/fx/combat';
import { fxAreaFrame } from '../../fp/fx/combat/field';
import { SPELL_ATTACK, spellAttackFrame } from '../../fp/fx/combat/sequence';
import type { Stage } from '../../fp/scenes/kit';
import { FP_FOCAL, type FpLight, type FpSprite } from '../../fp/types';
import type { FpBillboard } from '../../fp/core';
import type { RGB } from '../../pixel/light';
import { frameAt, fxMs, v2FxCel, v2FxDef, v2FxReplacing } from '../../v2/cels';
import { V2_FX_LIGHT, lightColorOf } from '../../v2/lighting';
import type { V2FxDef } from '../../v2/types';
import { drawV2Sheet, type ViewRect } from './common';

export type { FxId };

export interface World {
  x: number;
  y: number;
  z: number;
}

export interface EffectSpec {
  id: FxId;
  /**
   * The whole of a spell, played as one sequence from `t0`: the sign gathering at `from` (the caster's hand) until
   * SPELL_RELEASE_MS, its carrier crossing the hall to `at` and lighting what it passes, the impact (a field over
   * `area` for spells that take the whole line). `id` is then the spell's own effect.
   */
  spell?: SpellId;
  at: World;
  /** a bolt flies from here to `at` */
  from?: World;
  /** a field across several targets, front to back (replaces `at`) */
  area?: readonly World[];
  /** fight-clock time it starts (may lie ahead: an impact scheduled for when its bolt lands) */
  t0: number;
  seed?: number;
  scale?: number;
  /** the struck figure, for afterimages and dissolves made of its own pixels (`at` = its feet) */
  subject?: FpSprite;
  /**
   * assets v2: what kind of thing the effect happens to (a creature's tags: `undead`, `beast`…). A sheet of the
   * pack that names `"<effect>:<tag>"` in its `replaces` (`death:undead`) is played for it before the effect's own.
   */
  tags?: readonly string[];
}

/** Effects of the hero's own body play at the frame's edges and near the hands, not in the world. */
export interface ScreenEffect {
  id: FxId;
  /** ambient time it started */
  t0: number;
  strength: number;
}

/** Statuses whose aura is blood. */
const BLOODY_STATUSES: ReadonlySet<StatusId> = new Set<StatusId>(['bleed']);

const IMPROVISED: ReadonlySet<string> = new Set(['kick', 'punch', 'headbutt', 'stump_bash', 'bite', 'shoulder_charge']);

/** The effect of a blow landing: by damage type, or the improvised attack that dealt it. */
export function hitEffect(type: DamageType, crit: boolean, bodyAnim?: string): FxId {
  return bodyAnim && IMPROVISED.has(bodyAnim) ? (bodyAnim as FxId) : fxForHit(type, { crit });
}

export const spellEffect = (id: SpellId): ReturnType<typeof fxForSpell> => fxForSpell(id);
export const statusEffect = (id: StatusId): { aura?: FxId; screen?: FxId } => fxForStatus(id);
export const healEffect = (): FxId => fxForHeal();
export const blockEffect = (): FxId => fxForBlock();
export const dodgeEffect = (): FxId => fxForDodge();
export const deathEffect = (tags: readonly string[]): FxId => fxForDeath(tags as never);
/** A spell sequence: ms from its start to the release from the hand, and to the impact. */
export const SPELL_RELEASE_MS = SPELL_ATTACK.releaseMs;
export const SPELL_IMPACT_MS = SPELL_ATTACK.impactMs;
/** ms from the start of a flying effect to its landing (0: it does not fly). */
export const flightMs = (id: FxId): number => fxClip(id).impactMs;

// ---- assets v2 (ADR 0036): drawn effect sheets of the pack that stand in for procedural effects ----------------------

const fxColors = new WeakMap<FpSprite, RGB>();

/**
 * The v2 sheet that plays for a procedural effect now (`"replaces"` in its fx.json), in the space asked for.
 * A sheet that shows blood is not used with the gore setting off: the procedural effect then plays its dry self.
 */
export function v2Effect(id: FxId, space: 'world' | 'screen', gore: GoreLevel): V2FxDef | undefined {
  // with gore off the procedural layer plays a wet blow's dry self: the sheet of THAT effect is the one to show
  const def = v2FxReplacing(gore === 'off' ? fxDry(id) : id, space);
  return def && !(def.gore && gore === 'off') ? def : undefined;
}

/**
 * The sheet for an effect that happens to a KIND of thing (`tags`: a creature's): the first tag the pack has a
 * sheet for (`"replaces": ["death:undead"]`), else the effect's own (`v2Effect`). A bloody variant is passed over
 * with the gore setting off, for the next tag or the plain sheet.
 */
export function v2EffectFor(id: FxId, tags: readonly string[] | undefined, space: 'world' | 'screen', gore: GoreLevel): V2FxDef | undefined {
  for (const tag of tags ?? []) {
    const def = v2FxReplacing(`${id}:${tag}`, space);
    if (def && !(def.gore && gore === 'off')) return def;
  }
  return v2Effect(id, space, gore);
}

/**
 * The pack's sheet for what TRAVELS before an effect lands: `"replaces": ["flight:<spell or effect id>"]` is the
 * carrier crossing the hall (a looping projectile), `"cast:<id>"` the sign gathering in the caster's hand (absent:
 * the flight sheet, growing). World space. A sheet that shows blood is passed over with the gore setting off, as
 * for impacts (`v2Effect`): none left, the carrier is the procedural one.
 */
export function v2Carrier(id: string, phase: 'cast' | 'flight', gore: GoreLevel): V2FxDef | undefined {
  const ok = (def: V2FxDef | undefined): V2FxDef | undefined => (def && !(def.gore && gore === 'off') ? def : undefined);
  return (phase === 'cast' ? ok(v2FxReplacing(`cast:${id}`, 'world')) : undefined) ?? ok(v2FxReplacing(`flight:${id}`, 'world'));
}

/** The most a carrier sheet is magnified on screen (screen pixels per sheet pixel). */
export const V2_CARRIER_ZOOM = 2;
/** The largest a mote of a carrier's trail is drawn (screen pixels). */
export const V2_CARRIER_MOTE = 3;

/** A standing man's height (world units): what a sheet played "on a body" is authored for. */
const V2_BODY = 0.85;

/** How much larger than authored a sheet plays on a body of this billboard (a boss dies a bigger death). */
export function v2BodyScale(subject: FpSprite | undefined): number {
  if (!subject || subject.buf.w < 3) return 1;
  return Math.max(0.6, Math.min(2.2, subject.oy / subject.pxPerUnit / V2_BODY));
}

/** The pack's blood burst (`fx/blood_burst`, found by id), for what bleeds besides the effects it replaces. */
export const V2_BLOOD_BURST = 'blood_burst';

/**
 * A wet blow (slash, pierce, bite…: one whose procedural effect sprays) drawn by a DRY v2 sheet has lost its
 * spray with the procedural billboards. With the gore setting at full the pack's blood burst plays with the
 * spark, so the blow is as wet as under the legacy set; `reduced` and `off` keep it dry (the gore world still
 * puts down what the fight spills). Undefined: nothing to add.
 */
export function v2WetBurst(id: FxId, sheet: V2FxDef, gore: GoreLevel): V2FxDef | undefined {
  if (gore !== 'full' || sheet.gore || sheet.over || fxDry(id) === id) return undefined;
  const burst = v2FxDef(V2_BLOOD_BURST);
  return burst && burst.space === 'world' ? burst : undefined;
}

/**
 * One moment of a world-space v2 sheet at a point: its billboard (natural size: it is authored in pixels per
 * world unit) and, for a sheet that is light itself (`add` / `emissive`), a small light of its colour that fades
 * with the clip. Null when the sheet is over (or has not begun).
 */
export function v2EffectAt(def: V2FxDef, tMs: number, at: World, seed = 1, scale = 1): { billboard: FpBillboard; light: FpLight | null } | null {
  if (tMs < 0) return null;
  const k = Math.floor((tMs * def.fps) / 1000);
  if (!def.loop && k >= def.frames) return null;
  const sprite = v2FxCel(def.id, k % def.frames);
  if (!sprite) return null;
  // a sheet that stands on the floor (`"ground": true`) is put there, whatever part of the body was struck
  const billboard: FpBillboard = { sprite, x: at.x, y: at.y, z: def.ground ? 0 : at.z, ...(scale !== 1 ? { scale } : {}) };
  if (!sprite.emissive) return { billboard, light: null };
  let color = fxColors.get(sprite);
  if (!color) fxColors.set(sprite, (color = lightColorOf(sprite.buf.data, sprite.emissive)));
  const fade = def.loop ? 1 : 1 - tMs / Math.max(1, fxMs(def));
  return { billboard, light: { x: at.x, y: at.y, z: Math.max(0.05, at.z), radius: V2_FX_LIGHT.radius, color, intensity: V2_FX_LIGHT.intensity * fade, flicker: V2_FX_LIGHT.flicker, seed } };
}

/** Where a v2 sheet is in its life, `tMs` after it began: not yet (a carrier still in flight), playing, or played. */
export function v2EffectPhase(def: V2FxDef, tMs: number): 'before' | 'playing' | 'over' {
  if (tMs < 0) return 'before';
  return !def.loop && Math.floor((tMs * def.fps) / 1000) >= def.frames ? 'over' : 'playing';
}

export class EffectLayer {
  private playing: EffectSpec[] = [];
  private auras = new Map<string, { id: FxId; at: World; rank: 1 | 2 | 3 | 4 }>();
  private screens: ScreenEffect[] = [];
  private readonly seen = new Set<string>();
  private serial = 1;
  /**
   * The player's gore setting. Every sample passes it to the fx layer (which then plays the dry variant of a
   * bloody effect: a blow without spray, no dripping aura), and at `off` the hero's own bleeding is not painted
   * on the edges of the view.
   */
  gore: GoreLevel = 'full';
  /**
   * What the last `stage` / `drawScreen` drew, for tools and tests: effects drawn by a sheet of the pack (`v2`),
   * by the procedural layer (`legacy`), carriers in flight drawn by a sheet, and the same for the hero's side.
   */
  readonly drawn = { v2: 0, legacy: 0, carriers: 0, screenV2: 0, screenLegacy: 0 };

  add(e: EffectSpec): void {
    this.playing.push({ ...e, seed: e.seed ?? this.serial++ * 7919 });
    if (this.playing.length > 40) this.playing.splice(0, this.playing.length - 40);
  }

  /**
   * The looping auras of this frame (statuses on bodies): between `beginAuras()` and `endAuras()` name every aura
   * that still lasts; the ones not named are dropped.
   */
  beginAuras(): void {
    this.seen.clear();
  }
  keepAura(key: string, id: FxId, at: World, rank = 1): void {
    this.seen.add(key);
    // the fx layer paints auras natively for each rank distance
    this.auras.set(key, { id, at, rank: Math.max(1, Math.min(4, Math.round(rank))) as 1 | 2 | 3 | 4 });
  }
  endAuras(): void {
    for (const key of [...this.auras.keys()]) if (!this.seen.has(key)) this.auras.delete(key);
  }

  /** A one-shot effect of the hero's own body (heal, block, parry, potion) at ambient time `t0`. */
  screen(id: FxId, t0: number, strength = 1): void {
    this.screens.push({ id, t0, strength });
    if (this.screens.length > 8) this.screens.shift();
  }

  clear(): void {
    this.playing = [];
    this.auras.clear();
    this.screens = [];
  }

  get count(): number {
    return this.playing.length + this.auras.size;
  }

  /** Add what is playing at fight-clock `clock` (auras: ambient `tMs`) to the stage; forget what is over. */
  stage(st: Stage, clock: number, tMs: number = clock): void {
    const keep: EffectSpec[] = [];
    const drawn = this.drawn;
    drawn.v2 = drawn.legacy = drawn.carriers = 0;
    for (const e of this.playing) {
      const t = clock - e.t0;
      if (t < 0) {
        keep.push(e);
        continue;
      }
      const o = { gore: this.gore, seed: e.seed, ...(e.from ? { from: e.from } : {}), ...(e.scale !== undefined ? { scale: e.scale } : {}), ...(e.subject ? { subject: e.subject } : {}) };
      const f = e.spell
        ? spellAttackFrame(e.spell, t, { ...o, from: e.from ?? e.at, target: e.at, ...(e.area && e.area.length > 1 ? { targets: e.area } : {}) })
        : e.area && e.area.length > 0
          ? fxAreaFrame(e.id, t, e.area, o)
          : fxFrame(e.id, t, e.at, o);
      // a field has no end of its own: it lasts its clip
      if (!f || t >= (e.spell ? SPELL_ATTACK.durationMs : fxClip(e.id).ms)) continue;
      keep.push(e);
      // assets v2: a drawn sheet of the pack plays where this effect lands (every target of a field), from the
      // moment it lands, IN PLACE OF the procedural billboards and points — or over them (`"over": true`).
      //   before it lands   what travels: the pack's carrier sheet (`flight:<id>` / `cast:<id>`) rides the
      //                     procedural path — the sign gathering in the hand, the carrier crossing the hall —
      //                     in place of the procedural carrier; its trail of motes and its light stay. Without
      //                     such a sheet the flight is procedural
      //   while it plays    the sheet's cel replaces the procedural impact — only if the cel is really there:
      //                     one that cannot be had leaves the procedural effect on screen
      //   once it played    nothing of the impact is left to draw
      // What is made of the subject's OWN pixels (a dissolve, afterimages: `actor` billboards) is always kept —
      // the sheet plays with it, sized for the body. The effect's own lights stay throughout: a spell still
      // lights the walls it passes.
      const v2 = v2EffectFor(e.id, e.tags, 'world', this.gore);
      const flight = e.spell ? SPELL_ATTACK.impactMs : fxClip(e.id).impactMs;
      if (t < flight && f.billboards.length > 0) {
        const phase = e.spell && t < SPELL_ATTACK.releaseMs ? 'cast' : 'flight';
        const carrier = v2Carrier(e.spell ?? e.id, phase, this.gore);
        const cel = carrier ? v2FxCel(carrier.id, frameAt(carrier.frames, carrier.fps, t)) : null;
        if (cel) {
          const b = f.billboards[0]!;
          // the gathering sign grows as the procedural one does (0.4 → 0.92 of its size); in flight it is whole.
          // Close to the eye (in the hero's hand) it is drawn no coarser than V2_CARRIER_ZOOM screen pixels per
          // sheet pixel: a sign in the hand is small, and pixel art blown up five times is not pixel art
          const zoom = FP_FOCAL / Math.max(0.2, st.depth(b.x, b.y)) / cel.pxPerUnit;
          const scale = Math.min(phase === 'cast' ? Math.min(1, (b.scale ?? 1) / 0.92) : 1, V2_CARRIER_ZOOM / zoom);
          f.billboards[0] = { x: b.x, y: b.y, z: b.z, sprite: cel, ...(scale !== 1 ? { scale } : {}) };
          // its trail of motes likewise: no mote larger on screen than a few pixels
          for (const p of f.points) {
            const cap = V2_CARRIER_MOTE * Math.max(0.2, st.depth(p.x, p.y));
            if ((p.size ?? 3) > cap) p.size = cap;
          }
          drawn.carriers++;
        }
      }
      let replaced = false;
      if (v2) {
        const landed = t - flight;
        const phase = v2EffectPhase(v2, landed);
        if (phase === 'over') replaced = true;
        else if (phase === 'playing') {
          // (a flying effect lands dry — a comet, a shard — unless it is a spell of blood)
          const wet = flight > 0 && !(e.spell && EFFECTS[e.spell][1] === 'blood') ? undefined : v2WetBurst(e.id, v2, this.gore);
          const scale = v2BodyScale(e.subject);
          for (const at of e.area && e.area.length > 0 ? e.area : [e.at]) {
            const m = v2EffectAt(v2, landed, at, e.seed, scale);
            if (!m) continue;
            // the spray first: the spark is drawn over it
            const b = wet ? v2EffectAt(wet, landed, at, e.seed) : null;
            if (b) st.sprites.push(b.billboard);
            st.sprites.push(m.billboard);
            if (m.light) st.lights.push(m.light);
            replaced = true;
          }
        }
      }
      if (replaced) drawn.v2++;
      if (!replaced || v2?.over) {
        if (t >= flight) drawn.legacy++;
        for (const b of f.billboards) st.sprites.push(b);
        for (const p of f.points) st.points.push(p);
      } else if (e.subject) {
        for (const b of f.billboards) if (b.actor) st.sprites.push(b);
      }
      for (const l of f.lights) st.lights.push(l);
    }
    this.playing = keep;
    for (const a of this.auras.values()) {
      // assets v2: a looping sheet of the pack rides on the bearer in place of (or over) the procedural aura
      // (only when its cel is really there: else the procedural aura stays)
      const v2 = v2Effect(a.id, 'world', this.gore);
      const m = v2 ? v2EffectAt({ ...v2, loop: true }, tMs, a.at) : null;
      if (v2 && m) {
        st.sprites.push(m.billboard);
        drawn.v2++;
        if (!v2.over) continue;
      }
      const f = fxFrame(a.id, tMs, a.at, { rank: a.rank, gore: this.gore });
      if (!f) continue;
      drawn.legacy++;
      for (const b of f.billboards) st.sprites.push(b);
      for (const p of f.points) st.points.push(p);
      // an aura glows on its bearer; a light per status per enemy would not fit the frame budget
    }
  }

  /**
   * The hero's side, over the finished frame: one-shots near the hands, and a looping aura at the frame's edges
   * for every status the hero carries (`statuses`), at ambient time `tMs`.
   */
  drawScreen(frame: PixelBuffer, tMs: number, statuses: readonly StatusId[] = [], view?: ViewRect): void {
    const fit = view ? { rect: view } : {};
    const drawn = this.drawn;
    drawn.screenV2 = drawn.screenLegacy = 0;
    const count = (shown: boolean, over: boolean | undefined): void => {
      if (shown) drawn.screenV2++;
      if (!shown || over) drawn.screenLegacy++;
    };
    for (const s of statuses) {
      if (this.gore === 'off' && BLOODY_STATUSES.has(s)) continue;
      const id = fxForStatus(s).screen;
      if (!id) continue;
      const strength = this.gore === 'reduced' && BLOODY_STATUSES.has(s) ? 0.4 : 0.8;
      // (a border of the pack is authored for the rim: it is shown whole — half of it with reduced gore)
      const reach = this.gore === 'reduced' && BLOODY_STATUSES.has(s) ? 0.5 : 1;
      // assets v2: a screen-space sheet of the pack in place of (or over) the procedural edge aura
      // (`drawV2Sheet` says whether the sheet stood in for this moment: a cel that cannot be had does not)
      const v2 = v2Effect(id, 'screen', this.gore);
      const shown = !!v2 && drawV2Sheet(frame, { ...v2, loop: true }, tMs, reach, { ...fit, fade: 'creep' });
      count(shown, v2?.over);
      if (!shown || v2!.over) drawScreenFx(frame, id, tMs, strength);
    }
    this.screens = this.screens.filter((s) => tMs - s.t0 < fxClip(s.id).ms);
    for (const s of this.screens) {
      const v2 = v2Effect(s.id, 'screen', this.gore);
      // a looping border played as a one-shot (a spell on oneself) comes in whole and draws back over its last quarter
      const out = v2?.loop ? Math.min(1, (1 - (tMs - s.t0) / fxClip(s.id).ms) * 4) : 1;
      const shown = !!v2 && drawV2Sheet(frame, v2, tMs - s.t0, s.strength * out, v2.loop ? { ...fit, fade: 'creep' } : fit);
      count(shown, v2?.over);
      if (!shown || v2!.over) drawScreenFx(frame, s.id, tMs - s.t0, s.strength);
    }
  }
}
