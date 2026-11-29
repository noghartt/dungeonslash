/**
 * What the first-person scenes share: the hero's light in the room, edge pulses (hurt, heal), the mind's hold on
 * the picture, and the face chips the HUD shows.
 */
import type { StatusId } from '../../../data/ids';
import type { Hero } from '../../../sim/types';
import type { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { PAL } from '../../pixel/palette';
import { ahead, ambientFor, heroLight, type FpLightEx, type FpScene } from '../../fp/core';
import { muzzleLight, type Stage } from '../../fp/scenes/kit';
import type { ViewModelFrame } from '../../fp/viewmodels';
import { enchantLight, type HeroLook, type PlayingClip } from './hero';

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

/**
 * The light the hero carries, for the stage's light-meter value: a broad pool at the eye (its radius follows the
 * meter, its colour and steadiness the light source) and the tighter, warmer pool of the hand that holds it, which
 * falls on the wall and the nearest enemy on that side. None at light 0.
 */
export function addHeroLight(st: Stage, look: HeroLook, clip?: PlayingClip | null): void {
  const light = st.light;
  const l = heroLight(light, st.camera, st.tMs, look.light.color);
  if (l) {
    // a pool, not a floodlight: it has fallen to the room's night four or five cells out even at radiant
    const eye: FpLightEx = { ...l, radius: l.radius * look.light.reach, intensity: (l.intensity ?? 1) * 1.5 * look.light.power, flicker: look.light.flicker, falloff: 1.7 };
    st.lights.push(eye);
    // the flame itself: in the hand that holds a light source, else at the belt on the left
    const carriesRight = (look.main === 'torch' || look.main === 'lantern') && !(look.off === 'torch' || look.off === 'lantern');
    const held = look.off === 'torch' || look.off === 'lantern' || carriesRight;
    const hand = ahead(st.camera, 0.3, carriesRight ? 0.45 : -0.45);
    const k = Math.min(1, light / 50);
    const flame: FpLightEx = {
      x: hand.x,
      y: hand.y,
      z: held ? 0.5 : 0.3,
      radius: (1.6 + 1.8 * k) * look.light.reach,
      color: look.light.color,
      intensity: (0.55 + 0.5 * k) * look.light.power * (held ? 1 : 0.7),
      flicker: look.light.flicker,
      seed: 2,
      falloff: 1.3,
      shadow: false,
    };
    st.lights.push(flame);
  }
  // an oiled / blessed blade throws its own colour on the room while it swings
  const glow = enchantLight(look);
  if (glow) {
    const swinging = clip && clip.clip.anim === 'attack' && clip.tMs < clip.clip.ms;
    const hand = ahead(st.camera, 0.35, 0.3);
    const blade: FpLightEx = { x: hand.x, y: hand.y, z: 0.45, radius: swinging ? 3.2 : 1.6, color: glow, intensity: swinging ? 1.1 : 0.45, flicker: 0.15, seed: 11, falloff: 1.4, shadow: false };
    st.lights.push(blade);
  }
}

/** The flash of a firing view model lights the room for its frames. */
export function addMuzzleFlash(st: Stage, hands: readonly ViewModelFrame[]): void {
  const flash = muzzleLight(hands, st.camera);
  if (flash) st.lights.push(flash);
}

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

/** Below light 25 the edges of the view close in (the dark is felt before the meter is read). */
export function darknessEdges(frame: PixelBuffer, light: number): void {
  if (light >= 26) return;
  const k = 1 - Math.max(0, light) / 26;
  edgePulse(frame, PAL.stone[0]!, 0.35 + 0.5 * k, 0.86 - 0.22 * k);
}

/**
 * The mind's hold on the picture (stress, afflictions, Death's Door).
 *
 * ADAPTER for fp/fx/mind (`applyMindFx`, board #31): until it lands, stress closes the edges in violet and
 * Death's Door rims the frame in a slow blood pulse.
 */
export function applyMind(frame: PixelBuffer, hero: Hero | null, live: { stress?: number; deathsDoor?: boolean } | null, _light: number, tMs: number): void {
  if (!hero) return;
  const stress = live?.stress ?? hero.mind.stress;
  const door = live?.deathsDoor ?? hero.body.deathsDoor;
  if (door) {
    const beat = 0.5 + 0.5 * Math.sin(tMs / 380);
    edgePulse(frame, PAL.blood[2]!, 0.55 + 0.3 * beat, 0.7);
    edgePulse(frame, PAL.blood[4]!, 0.25 + 0.25 * beat, 0.9);
  }
  if (stress >= 50) {
    const k = Math.min(1, (stress - 50) / 150);
    const beat = hero.mind.affliction ? 0.5 + 0.5 * Math.sin(tMs / 260) : 0;
    edgePulse(frame, PAL.violet[1]!, 0.25 + 0.5 * k + 0.15 * beat, 0.9 - 0.2 * k);
  }
}

/** Hand sway from the mind (tremor grows with stress): whole pixels. ADAPTER for fp/fx/mind `mindMotion`. */
export function mindSway(hero: Hero | null, live: { stress?: number } | null, tMs: number): { dx: number; dy: number } {
  const stress = live?.stress ?? hero?.mind.stress ?? 0;
  if (stress < 80) return { dx: 0, dy: 0 };
  const a = stress >= 150 ? 2 : 1;
  const step = Math.floor(tMs / 90);
  return { dx: ((step * 7) % 3) - 1 === 0 ? 0 : (((step * 7) % 3) - 1) * a, dy: step % 2 ? a - 1 : 0 };
}
