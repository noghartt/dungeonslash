/**
 * What the first-person scenes share: how a frame is lit, edge pulses (hurt, heal), and the mind's hold on the
 * picture (ADAPTER over fp/fx/mind).
 */
import type { AfflictionId, StatusId, VirtueId } from '../../../data/ids';
import type { Hero } from '../../../sim/types';
import type { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { ambientFor, type FpScene } from '../../fp/core';
import { applyMindFx, mindFxOf, mindStinger, mindSway as sway, type MindFxState, type MindStingerKind } from '../../fp/fx/mind';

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
