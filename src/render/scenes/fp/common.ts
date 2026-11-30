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

// ---- raising the light ---------------------------------------------------------------------------------------------
//
// The hands have a `raise_light` clip (the lantern or torch lifted to look: fp/viewmodels, and the v2 lantern's own
// row) that nothing played. It is the hero LOOKING: on walking into a place that is dark (the light meter at or
// under `darkAt`: shadowy and below), when the light sinks into a darker band while they stand there, when they
// search or inspect something (a `check` of perception / search / trap sense), and as a fight begins in the dark.
// The gesture is the clip, held, then played backwards — the same under both art sets.

export const RAISE_LIGHT = {
  /** the light meter at or under which a place is dark enough to raise the light on entering it */
  darkAt: 50,
  /** how long the light stays up, and how long it takes to come down again (ms) */
  holdMs: 1300,
  lowerMs: 380,
} as const;

/**
 * Where in the `raise_light` clip (ms into it) the hands are, `sinceMs` after the hero began to raise the light:
 * up at the clip's own pace, held on its last frame, lowered by playing it backwards. Null: the gesture is over
 * (or has not begun).
 */
export function raiseLightAt(clipMs: number, sinceMs: number, holdMs: number = RAISE_LIGHT.holdMs, lowerMs: number = RAISE_LIGHT.lowerMs): number | null {
  if (!(sinceMs >= 0) || clipMs <= 0) return null;
  if (sinceMs < clipMs) return sinceMs;
  if (sinceMs < clipMs + holdMs) return clipMs - 1;
  const k = (sinceMs - clipMs - holdMs) / Math.max(1, lowerMs);
  return k >= 1 ? null : Math.max(0, Math.round((clipMs - 1) * (1 - k)));
}

/**
 * Does a hero carrying this light raise it on coming into a place lit like this? Only a burning light held in a
 * hand is raised (a lantern hung from the belt is not: no hand holds it; a glowing blade is no light to look by).
 */
export function raisesLight(light: number, carried: { lit: boolean; kind: string; hand?: string | null }): boolean {
  return carried.lit && carried.kind !== 'weapon' && carried.kind !== 'none' && (carried.hand === 'off' || carried.hand === 'main') && light > 0 && light <= RAISE_LIGHT.darkAt;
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

/** The part of the game frame the player sees: a HUD deck or a top strip covers the rest. */
export interface ViewRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface V2SheetOptions {
  /**
   * The visible view. A frame-sized sheet (a border) is FITTED to it without being rescaled: its top half hangs
   * from the rect's top edge, its bottom half stands on the rect's bottom edge (left and right likewise), so every
   * side of a border is seen in a fight, where the deck hides the frame's lower fifth. A smaller sheet is centred
   * on the rect by its anchor.
   */
  rect?: ViewRect;
  /**
   * How `strength` below 1 thins a `normal` sheet. `dither`: a stepped Bayer fade of all of it (a flash dying
   * away). `creep`: the sheet draws back toward the frame's edge — what reaches deepest into the view goes first,
   * the rim stays solid — so a border grows and recedes with the state it shows instead of flickering.
   */
  fade?: 'dither' | 'creep';
}

/** How deep each pixel of a cel lies inside its own shape (chamfer distance to the nearest clear pixel, ≤ 255). */
const celDepths = new WeakMap<PixelBuffer, { depth: Uint8Array; max: number }>();

/**
 * Depth of every opaque pixel of a cel: steps to the nearest transparent pixel (the outside of the cel counts as
 * solid, so a border is deepest at the frame's edge and shallowest where it reaches into the view). Made once per
 * cel.
 */
export function celDepth(buf: PixelBuffer): { depth: Uint8Array; max: number } {
  let d = celDepths.get(buf);
  if (d) return d;
  const { w, h, data } = buf;
  const depth = new Uint8Array(w * h);
  // two-pass chamfer (city-block is enough for a creeping edge)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (data[i]! >>> 24 === 0) continue;
      const up = y > 0 ? depth[i - w]! : 255;
      const left = x > 0 ? depth[i - 1]! : 255;
      depth[i] = Math.min(255, Math.min(up, left) + 1);
    }
  }
  let max = 0;
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (depth[i] === 0) continue;
      const down = y < h - 1 ? depth[i + w]! : 255;
      const right = x < w - 1 ? depth[i + 1]! : 255;
      const v = Math.min(depth[i]!, Math.min(255, Math.min(down, right) + 1));
      depth[i] = v;
      // a cel with no clear pixel at all has no "inside": treat it as flat
      if (v > max && v < 255) max = v;
    }
  }
  d = { depth, max };
  celDepths.set(buf, d);
  return d;
}

const placements = new WeakMap<PixelBuffer, Map<string, { xs: Int32Array; ys: Int32Array }>>();

/** The first destination column / row of each source column / row of a screen cel, cached per cel and geometry. */
function sheetPlacement(cel: { buf: PixelBuffer; ox: number; oy: number }, sc: number, W: number, H: number, full: boolean, r: ViewRect | undefined): { xs: Int32Array; ys: Int32Array } {
  const { w, h } = cel.buf;
  const key = `${sc}|${W}|${H}|${full ? 1 : 0}|${r ? `${r.x},${r.y},${r.w},${r.h}` : '-'}|${cel.ox},${cel.oy}`;
  let byKey = placements.get(cel.buf);
  if (!byKey) placements.set(cel.buf, (byKey = new Map()));
  let hit = byKey.get(key);
  if (hit) return hit;
  const xs = new Int32Array(w);
  const ys = new Int32Array(h);
  if (full && r) {
    for (let x = 0; x < w; x++) xs[x] = x * 2 < w ? r.x + x * sc : r.x + r.w - (w - x) * sc;
    for (let y = 0; y < h; y++) ys[y] = y * 2 < h ? r.y + y * sc : r.y + r.h - (h - y) * sc;
  } else {
    const x0 = full ? 0 : Math.round(r ? r.x + r.w / 2 : W / 2) - cel.ox * sc;
    const y0 = full ? 0 : Math.round(r ? r.y + r.h / 2 : H / 2) - cel.oy * sc;
    for (let x = 0; x < w; x++) xs[x] = x0 + x * sc;
    for (let y = 0; y < h; y++) ys[y] = y0 + y * sc;
  }
  // (a view rect that moves every frame would grow this: keep the last few geometries per cel)
  if (byKey.size >= 4) byKey.delete(byKey.keys().next().value!);
  byKey.set(key, (hit = { xs, ys }));
  return hit;
}

/**
 * One cel of a screen-space v2 effect sheet over a finished frame: a sheet the size of the frame (at its `scale`)
 * lies on it — fitted to `o.rect` when the view is smaller than the frame — a smaller one is centred by its
 * anchor. `normal` sheets cover what is under them; `add` sheets are LIGHT — a pixel of theirs shows where it is
 * brighter than the pixel under it and never darkens one (a flame at the frame's edge burns over the dark room and
 * does not black out a lit wall), so the frame stays on the palette. `strength` below 1 thins the sheet
 * (`o.fade`). `tMs`: time since the effect began. Returns whether the sheet stood in for this moment —
 * false before it begins and when its cel cannot be had (the caller then draws the procedural effect instead).
 */
export function drawV2Sheet(frame: PixelBuffer, def: V2FxDef, tMs: number, strength = 1, o: V2SheetOptions = {}): boolean {
  if (tMs < 0) return false;
  const k = Math.floor((tMs * def.fps) / 1000);
  // played out, or nothing to show at this strength: the sheet still stands in for the moment
  if ((!def.loop && k >= def.frames) || strength <= 0) return true;
  const cel = v2FxCel(def.id, k % def.frames);
  if (!cel) return false;
  const { w, h, data } = cel.buf;
  const sc = def.scale ?? 1;
  const W = frame.w;
  const H = frame.h;
  const full = w * sc === W && h * sc === H;
  const r = o.rect;
  // where each source column / row lands (its first destination pixel): made once per cel and view geometry
  const { xs, ys } = sheetPlacement(cel, sc, W, H, full, r);
  // the rows / columns the fitted halves may write (a half never crosses the other side of the rect)
  const clipX0 = r ? Math.max(0, r.x) : 0;
  const clipX1 = r ? Math.min(W, r.x + r.w) : W;
  const clipY0 = r ? Math.max(0, r.y) : 0;
  const clipY1 = r ? Math.min(H, r.y + r.h) : H;
  const add = def.blend === 'add';
  const level = Math.min(1, strength);
  const creep = o.fade === 'creep' && level < 1;
  const dm = creep ? celDepth(cel.buf) : null;
  const cut = dm ? (1 - level) * dm.max : 0;
  const out = frame.data;
  for (let y = 0; y < h; y++) {
    const Y0 = ys[y]!;
    if (Y0 + sc <= clipY0 || Y0 >= clipY1) continue;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const c = data[row + x]!;
      if (c >>> 24 === 0) continue;
      const X0 = xs[x]!;
      if (X0 + sc <= clipX0 || X0 >= clipX1) continue;
      const over = dm ? dm.depth[row + x]! - cut : 0;
      if (dm && over <= 0) continue;
      // an `add` sheet is light: it shows where it is brighter than what lies under it, and never darkens
      const lum = add ? (c & 255) * 3 + ((c >>> 8) & 255) * 6 + ((c >>> 16) & 255) : 0;
      for (let dy = 0; dy < sc; dy++) {
        const Y = Y0 + dy;
        if (Y < clipY0 || Y >= clipY1) continue;
        for (let dx = 0; dx < sc; dx++) {
          const X = X0 + dx;
          if (X < clipX0 || X >= clipX1) continue;
          const i = Y * W + X;
          if (dm) {
            // the creeping edge is a two-pixel stipple, the rest solid
            if (over <= 2 && over <= bayer4(X, Y) * 2) continue;
          } else if (level < 1 && level <= bayer4(X, Y)) continue;
          if (add) {
            const u = out[i]!;
            if ((u & 255) * 3 + ((u >>> 8) & 255) * 6 + ((u >>> 16) & 255) >= lum) continue;
          }
          out[i] = c;
        }
      }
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
  /** the part of the frame the player sees (a fight's deck hides the rest): the borders are fitted to it */
  view?: ViewRect;
  /** a moment of the place the room scene saw happen (`trap`: a trap sprung on the hero), 0..1 fading */
  trap?: number;
}

/** Hit points under which the low-HP sheet pulses; the light under which the dark creeps in; stress that shows. */
const V2_LOW_HP = 0.35;
const V2_DARK_LIGHT = 25;
const V2_MAD_STRESS = 100;

/** The roles a screen-space sheet can take (see `drawV2Screen`). */
export const V2_SCREEN_ROLES = ['vignette', 'darkness', 'madness', 'low_hp', 'deaths_door', 'hurt', 'heal', 'trap'] as const;
export type V2ScreenRole = (typeof V2_SCREEN_ROLES)[number];

/** The pack's sheet for a role: one that names `screen:<role>` in its `replaces`, else the sheet whose id is the role. */
export function v2ScreenSheet(role: V2ScreenRole, gore: GoreLevel = 'full'): V2FxDef | undefined {
  const def = v2FxReplacing(`screen:${role}`, 'screen') ?? v2FxDef(role);
  return def && def.space === 'screen' && !(def.gore && gore === 'off') ? def : undefined;
}

/**
 * How far each border reaches into the view, 0..1 of the sheet's own depth (`fade: 'creep'`), for a state. The
 * borders are STRONG AT THE RIM AND CLEAR IN THE MIDDLE: they begin as a thin frame when their state begins and
 * grow with it, so the fight in the centre is never hidden by the news that it goes badly.
 *
 *   darkness     light 25 → 0.55 … light 0 → 1
 *   madness      stress 100 → 0.65 … 200 → 1; an affliction: 1
 *   low_hp       35 % HP → 0.72 … 0 → 0.92, swelling on each of the two beats of a heart
 */
export function v2ScreenStrength(role: V2ScreenRole, s: V2ScreenState): number {
  switch (role) {
    case 'vignette':
      return 1;
    case 'darkness':
      return s.light !== undefined && s.light <= V2_DARK_LIGHT ? 0.55 + 0.45 * (1 - Math.max(0, s.light) / V2_DARK_LIGHT) : 0;
    case 'madness':
      return s.afflicted ? 1 : (s.stress ?? 0) >= V2_MAD_STRESS ? Math.min(1, 0.65 + (0.35 * ((s.stress ?? 0) - V2_MAD_STRESS)) / 100) : 0;
    case 'low_hp': {
      if (s.hpPct === undefined || s.hpPct >= V2_LOW_HP || s.deathsDoor) return 0;
      // two beats and a rest, quicker as the hit points go
      const p = (s.tMs % (900 - 300 * (1 - s.hpPct / V2_LOW_HP))) / (900 - 300 * (1 - s.hpPct / V2_LOW_HP));
      const beat = Math.max(0, Math.sin(p * Math.PI * 4)) * (p < 0.5 ? 1 : 0);
      return 0.72 + 0.2 * (1 - s.hpPct / V2_LOW_HP) + 0.08 * beat;
    }
    case 'deaths_door':
      return s.deathsDoor ? 1 : 0;
    case 'hurt':
      return s.hurt ?? 0;
    case 'heal':
      return s.heal ?? 0;
    case 'trap':
      return s.trap ?? 0;
  }
}

/**
 * The v2 screen border effects, called by the room and battle scenes over the world, the hands and the mind's
 * passes, under the HUD's marker and numbers. A screen-space sheet of the pack (`"space": "screen"`) takes a role
 * by its id, or by naming `screen:<role>` in its `replaces`:
 *
 *   vignette      always (the frame's dark border)            low_hp        while the hero is badly hurt (heartbeat)
 *   darkness      creeping in as the light meter runs out      deaths_door   while the hero stands at Death's Door
 *   madness       while stress is past breaking or afflicted   hurt / heal   a blow taken / a heal received (fade)
 *   trap          a trap sprung on the hero (rooms)
 *
 * HOW THEY SIT WITH THE PROCEDURAL PASSES (decided for the v2 polish pass): the borders are LAYERED over the
 * mind's passes, not instead of them. Those passes grade the whole picture — the pool of the hero's light and the
 * grain outside it, the drained colour of stress, the things at the rim of the dark — and are information the
 * player reads; a border is the frame around that picture. So the borders are fitted to the visible view
 * (`s.view`), keep to its rim (`v2ScreenStrength`: a thin frame that grows with the state) and never reach the
 * centre. Only the two plain edge pulses are REPLACED: a `hurt` / `heal` sheet stands in for the procedural
 * `edgePulse` of a blow taken / a heal received (`v2ScreenRole`: the scenes ask before they pulse).
 *
 * Roles the pack does not fill draw nothing. Returns how many sheets were drawn.
 */
export function drawV2Screen(frame: PixelBuffer, s: V2ScreenState): number {
  let n = 0;
  const o: V2SheetOptions = { fade: 'creep', ...(s.view ? { rect: s.view } : {}) };
  lastRoles = {};
  for (const role of V2_SCREEN_ROLES) {
    const strength = v2ScreenStrength(role, s);
    const def = strength > 0 ? v2ScreenSheet(role, s.gore) : undefined;
    if (!def) continue;
    // a looping border creeps with its state; a one-shot (a blow taken, a trap) plays through as its state fades
    const shown = def.loop ? drawV2Sheet(frame, def, s.tMs, strength, o) : drawV2Sheet(frame, def, (1 - Math.min(1, strength)) * fxMs(def), 1, o);
    if (shown) {
      n++;
      lastRoles[role] = Math.round(strength * 100) / 100;
    }
  }
  return n;
}

let lastRoles: Partial<Record<V2ScreenRole, number>> = {};
/** The roles the last `drawV2Screen` drew, with how far each reached (tools, e2e). */
export function v2ScreenDrawn(): Partial<Record<V2ScreenRole, number>> {
  return { ...lastRoles };
}

/**
 * Does the pack draw this role now (the set is v2 and a decoded sheet fills it)? The scenes ask before drawing the
 * procedural pulse the role replaces (`hurt`, `heal`).
 */
export function v2ScreenRole(role: V2ScreenRole, gore: GoreLevel = 'full'): boolean {
  const def = v2ScreenSheet(role, gore);
  return !!def && v2FxCel(def.id, 0) !== null;
}

/** How long a v2 effect sheet plays (ms). */
export const v2SheetMs = fxMs;
