/**
 * What the first-person scenes share: how a frame is lit, edge pulses (hurt, heal), and the mind's hold on the
 * picture (ADAPTER over fp/fx/mind).
 */
import type { AfflictionId, GoreLevel, StatusId, VirtueId } from '../../../data/ids';
import type { Hero } from '../../../sim/types';
import type { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { ambientFor, type FpScene } from '../../fp/core';
import { applyMindFx, mindFxOf, mindStinger, mindSway as sway, type MindFxState, type MindStingerKind } from '../../fp/fx/mind';
import { relightColor } from '../../pixel/relight';
import { fxMs, v2FxCel, v2FxDef, v2FxReplacing } from '../../v2/cels';
import { artEpoch } from '../../v2/store';
import type { V2FxDef } from '../../v2/types';

/**
 * How the game lights a frame (style rules v2 #1, #5, #13): the room lives in the darkest steps and only the
 * pools of light and what stands in them reach the middle values, so the ambient is a third lower than the
 * catalog's; and light bands dither only in a narrow zone at their edges, so a broad light does not speckle
 * whole walls.
 */
export function sceneLook(light: number): Pick<FpScene, 'ambient' | 'lighting'> {
  const a = ambientFor(light);
  return { ambient: [a[0] * 0.68, a[1] * 0.68, a[2] * 0.72], lighting: { steps: 6, edge: 0.1 } };
}

/**
 * Statuses of the hero that show as an aura at the edges of the view. Stances the hero takes turn after turn
 * (guard, riposte) and marks that are the HUD's to tell do not: the frame would never be clean.
 */
export const HERO_STATUS_AURAS: ReadonlySet<StatusId> = new Set<StatusId>(['bleed', 'blight', 'burn', 'frostbite', 'shocked', 'regen', 'hallowed']);

/** A stepped, Bayer-dithered pulse at the frame edges (hurt: blood, heal: sick green), `strength` 0..1. */
export function edgePulse(frame: PixelBuffer, color: number, strength: number, reach = 0.78): void {
  if (strength <= 0) return;
  const { w, h, data } = frame;
  const hw = w / 2;
  const hh = h / 2;
  const gain = (1.1 * strength) / (1 - reach);
  // columns nearer the middle than this are only reached through the row's own distance
  const inner0 = Math.ceil(hw - reach * hw);
  const inner1 = Math.floor(hw + reach * hw);
  for (let y = 0; y < h; y++) {
    const dy = Math.abs(y + 0.5 - hh) / hh;
    const whole = dy >= reach;
    for (let x = 0; x < w; x++) {
      if (!whole && x === inner0) x = inner1;
      if (x >= w) break;
      const dx = Math.abs(x + 0.5 - hw) / hw;
      const d = dx > dy ? dx : dy;
      if (d > reach && (d - reach) * gain > bayer4(x, y)) data[y * w + x] = color;
    }
  }
}

/** A moment of the mind the scene saw happen (an event of the fight or the room), with the ambient time it began. */
export interface MindMoment {
  kind: MindStingerKind;
  /** ambient time (ms) */
  at: number;
}

/** What only the scene knows about the hero's state right now. */
export interface MindLive {
  stress?: number;
  deathsDoor?: boolean;
  affliction?: AfflictionId | null;
  virtue?: VirtueId | null;
  /** 0..1 of the hero's hit points */
  hpPct?: number;
  inCombat?: boolean;
  /** the dead walk in this room */
  undead?: boolean;
  resting?: boolean;
  moments?: readonly MindMoment[];
}

/**
 * The hero's mind as the renderer shows it at ambient time `tMs`: the sim's `Mind` and body, what the fight
 * presents right now, and the stingers of recent moments (a resolve tested, an affliction taking hold, Death's
 * Door opening).
 */
export function mindOf(hero: Hero, live: MindLive | null, tMs: number): MindFxState {
  let mind = mindFxOf(hero, {
    ...(live?.stress !== undefined ? { stress: live.stress } : {}),
    ...(live?.deathsDoor !== undefined ? { deathsDoor: live.deathsDoor } : {}),
    ...(live?.affliction !== undefined ? { affliction: live.affliction } : {}),
    ...(live?.virtue !== undefined ? { virtue: live.virtue } : {}),
    ...(live?.hpPct !== undefined ? { hpPct: live.hpPct } : {}),
    cues: { ...(live?.inCombat !== undefined ? { inCombat: live.inCombat } : {}), ...(live?.undead !== undefined ? { undead: live.undead } : {}), ...(live?.resting !== undefined ? { resting: live.resting } : {}) },
  });
  for (const m of live?.moments ?? []) mind = mindStinger(mind, m.kind, tMs - m.at, tMs, Math.round(m.at));
  return mind;
}

/**
 * The mind's and the dark's hold on the finished picture (fp/fx/mind `applyMindFx`: stress, afflictions, virtues,
 * traumas, Death's Door, the light bands, stingers), over the world and the hands, under the HUD. `depth`: the
 * frame's depth buffer, so what is not there stands behind the walls that are. With screen shake off the passes
 * that move the picture are not played.
 */
export function applyMind(frame: PixelBuffer, mind: MindFxState, light: number, tMs: number, o: { depth?: Float32Array; horizon?: number; still?: boolean } = {}): void {
  applyMindFx(frame, mind, light, tMs, { ...(o.depth ? { depth: o.depth } : {}), ...(o.horizon !== undefined ? { horizonY: o.horizon } : {}), ...(o.still ? { reducedMotion: true } : {}) });
}

/** The sway of the hands with the hero's breath and nerves at `tMs`: whole pixels. */
export function mindSway(mind: MindFxState | null, light: number, tMs: number): { dx: number; dy: number } {
  return mind ? sway(mind, tMs, light) : { dx: 0, dy: 0 };
}

// ---- assets v2 (ADR 0036): the art set, and screen-space sheets over the finished frame --------------------------

/**
 * A number that changes whenever the art the adapters resolve to may have changed (the player switched the art
 * set, images of the pack arrived). A scene that keeps something made from art — face chips, a staged frame —
 * makes it again when this moves.
 */
export function artVersion(): number {
  return artEpoch();
}

/**
 * One cel of a screen-space v2 effect sheet over a finished frame: a sheet the size of the frame lies on it, a
 * smaller one is centred by its anchor. `normal` sheets cover what is under them (a stepped Bayer fade below
 * strength 1); `add` sheets LIGHT it — each of their pixels relights the pixel under it by its own colour, so a
 * glow stays on the ramps of what it falls on. `tMs`: time since the effect began. Returns whether the sheet stood
 * in for this moment — false before it begins and when its cel cannot be had (the caller then draws the procedural
 * effect instead).
 */
export function drawV2Sheet(frame: PixelBuffer, def: V2FxDef, tMs: number, strength = 1): boolean {
  if (tMs < 0) return false;
  const k = Math.floor((tMs * def.fps) / 1000);
  // played out, or nothing to show at this strength: the sheet still stands in for the moment
  if ((!def.loop && k >= def.frames) || strength <= 0) return true;
  const cel = v2FxCel(def.id, k % def.frames);
  if (!cel) return false;
  const { w, h, data } = cel.buf;
  const full = w === frame.w && h === frame.h;
  const x0 = full ? 0 : Math.round(frame.w / 2) - cel.ox;
  const y0 = full ? 0 : Math.round(frame.h / 2) - cel.oy;
  const add = def.blend === 'add';
  const gain = (add ? 0.9 : 1) * Math.min(1, strength);
  for (let y = 0; y < h; y++) {
    const Y = y0 + y;
    if (Y < 0 || Y >= frame.h) continue;
    for (let x = 0; x < w; x++) {
      const c = data[y * w + x]!;
      const X = x0 + x;
      if (c >>> 24 === 0 || X < 0 || X >= frame.w) continue;
      const i = Y * frame.w + X;
      if (add) frame.data[i] = relightColor(frame.data[i]!, 1 + ((c & 255) / 255) * gain, 1 + (((c >>> 8) & 255) / 255) * gain, 1 + (((c >>> 16) & 255) / 255) * gain);
      else if (gain >= 1 || gain > bayer4(X, Y)) frame.data[i] = c;
    }
  }
  return true;
}

/** What the screen-space pass knows of the moment. */
export interface V2ScreenState {
  /** ambient time */
  tMs: number;
  /** 0..1 of the hero's hit points */
  hpPct?: number;
  deathsDoor?: boolean;
  /** light meter 0..100 */
  light?: number;
  /** the hero's stress 0..200, and whether an affliction holds them */
  stress?: number;
  afflicted?: boolean;
  /** 0..1: a blow just taken / a heal just received, fading */
  hurt?: number;
  heal?: number;
  /** the player's gore setting: sheets that show blood (`"gore": true`) are not drawn at `off` */
  gore?: GoreLevel;
}

/** Hit points under which the low-HP sheet pulses; the light under which the dark creeps in; stress that shows. */
const V2_LOW_HP = 0.35;
const V2_DARK_LIGHT = 25;
const V2_MAD_STRESS = 100;

/** The roles a screen-space sheet can take (see `drawV2Screen`). */
export const V2_SCREEN_ROLES = ['vignette', 'darkness', 'madness', 'low_hp', 'deaths_door', 'hurt', 'heal'] as const;
export type V2ScreenRole = (typeof V2_SCREEN_ROLES)[number];

/** The pack's sheet for a role: one that names `screen:<role>` in its `replaces`, else the sheet whose id is the role. */
export function v2ScreenSheet(role: V2ScreenRole, gore: GoreLevel = 'full'): V2FxDef | undefined {
  const def = v2FxReplacing(`screen:${role}`, 'screen') ?? v2FxDef(role);
  return def && def.space === 'screen' && !(def.gore && gore === 'off') ? def : undefined;
}

/**
 * THE HOOK for v2 screen border effects (the later lighting / FX pass). Called by the room and battle scenes over
 * the world, the hands and the mind's passes, under the HUD's marker and numbers. A screen-space sheet of the
 * pack (`"space": "screen"`) takes a role by its id, or by naming `screen:<role>` in its `replaces`:
 *
 *   vignette      always (the frame's dark border)            low_hp        pulsing while the hero is badly hurt
 *   darkness      creeping in as the light meter runs out      deaths_door   while the hero stands at Death's Door
 *   madness       while stress is past breaking or afflicted   hurt / heal   a blow taken / a heal received (fade)
 *
 * Roles the pack does not fill draw nothing; the procedural edge pulses and the mind's passes are still the
 * scenes' (this pass is laid over them, it does not replace them yet). Returns how many sheets were drawn.
 */
export function drawV2Screen(frame: PixelBuffer, s: V2ScreenState): number {
  let n = 0;
  const play = (role: V2ScreenRole, strength: number): void => {
    const def = strength > 0 ? v2ScreenSheet(role, s.gore) : undefined;
    if (def && drawV2Sheet(frame, { ...def, loop: true }, s.tMs, strength)) n++;
  };
  play('vignette', 1);
  if (s.light !== undefined && s.light <= V2_DARK_LIGHT) play('darkness', 0.35 + 0.65 * (1 - s.light / V2_DARK_LIGHT));
  if (s.afflicted || (s.stress ?? 0) >= V2_MAD_STRESS) play('madness', s.afflicted ? 1 : 0.6);
  if (s.hpPct !== undefined && s.hpPct < V2_LOW_HP && !s.deathsDoor) play('low_hp', 0.5 + 0.5 * Math.abs(Math.sin(s.tMs / 420)));
  if (s.deathsDoor) play('deaths_door', 1);
  play('hurt', s.hurt ?? 0);
  play('heal', s.heal ?? 0);
  return n;
}

/** How long a v2 effect sheet plays (ms). */
export const v2SheetMs = fxMs;
