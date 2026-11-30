// The lighting model of the v2 art (ADR 0036), in one place: the numbers every v2 adapter uses, and the list of
// hooks the later lighting / FX pass builds on.
//
// THE MODEL. In-world v2 art (textures, props, actors) is albedo-ish: evenly readable form light plus a rim, never
// baked into darkness. The ENGINE makes the room dark and the pools of light:
//
//   textures   plain albedo: relit on their own ramps exactly like the procedural stone (walls must take the
//              room's night and the torch pools whole, or the room stops being dark);
//   props      pre-lit, lightly: `FpSprite.baked` = V2_BAKED.prop — they sit in the room's light, their painted
//              rim survives;
//   actors     pre-lit: `baked` = V2_BAKED.actor on top of the actor light floor — the dark dims them, their
//              painted form stays readable, a pool of light is a highlight on them and not a flat top step;
//   emissives  the `.emit.png` masks: unlit (their own colour at every light level) and, on billboards, a small
//              halo of their colour on what is around them (`FpSprite.glow`, fp/core glow.ts);
//   lights     prop lights burn as the legacy fire of their `kind` (flicker, light-band rules, the light meter);
//              actor and view-model lights are small unshadowed FpLights of their own colour;
//   palette    the frost / ember / crimson accents darken through night / gold / blood (pixel/relight
//              RELIGHT_CHAIN) and nothing of the master ramps climbs onto them;
//   screen     view models and backdrops carry their own full value plan: the hands' tint is eased for them
//              (V2_BAKED.view), and gore is always the engine's, drawn on top by the gore setting.
//
// HOOKS for the later pass (god rays, auras, screen border effects, light pools):
//
//   FpScene.passes / Stage.passes (fp/core, fp/scenes/kit)   screen-space LIGHT passes between the world light
//                                 and the compose: add to the light buffer, the relight keeps it on the palette
//   glowPass + GLOW_RADIUS / GLOW_RINGS (fp/core/glow.ts)     the emissive halo; `FP_GLOW` in the G-buffer marks
//                                 glowing emissives for any pass that wants to find the light sources on screen
//   FpSprite.lights + standActor (scenes/fp/staging.ts)       lights carried by billboards
//   Stage.v2Fixture (fp/scenes/kit.ts)                        prop lights by kind and light band
//   drawV2Screen (scenes/fp/common.ts)                        screen-space sheets over the finished frame,
//                                 under the HUD: border vignettes, Death's Door frame, low-HP pulse
//   EffectLayer + v2 fx `replaces` (scenes/fp/effects.ts)     drawn effects in the world, with their light
//   bakedBins / BAKED_LIFT / BAKED_HOLD (fp/core/compose.ts)  how much baked light survives

import type { RGB } from '../pixel/light';

/** How much of its painted light a v2 sprite keeps under the relight (FpSprite.baked: 0 none … 1), by class. */
export const V2_BAKED = { actor: 0.67, prop: 0.34, fx: 0, view: 0.6 } as const;

/** An actor's own glow: intensity of its light and the most lights one actor may add to a frame. */
export const V2_ACTOR_LIGHT = { intensity: 0.8, max: 2 } as const;

/** Light of an additive / emissive effect sheet while it plays. */
export const V2_FX_LIGHT = { radius: 1.6, intensity: 0.9, flicker: 0.2 } as const;

/**
 * How far an effect's light is pulled toward white. A saturated light (blood red, ghost teal) RECOLOURS what it
 * lights onto its own ramp (pixel/relight `tint`): right for a spell's own procedural light, wrong for the flash
 * of a drawn hit spark, which would paint the struck figure one colour. Washed out, it warms or cools instead.
 */
export const V2_FX_LIGHT_WASH = 0.55;

/**
 * The mean colour of a sheet's emissive (or all opaque) pixels as a light colour, 0..1 per channel, washed toward
 * white by `wash`.
 */
export function lightColorOf(data: Uint32Array, mask?: Uint8Array, wash = V2_FX_LIGHT_WASH): RGB {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let i = 0; i < data.length; i++) {
    const c = data[i]!;
    if (c >>> 24 === 0 || (mask && !mask[i])) continue;
    r += c & 255;
    g += (c >>> 8) & 255;
    b += (c >>> 16) & 255;
    n++;
  }
  if (n === 0) return [1, 0.8, 0.55];
  const m = Math.max(r, g, b, 1);
  // normalised to its strongest channel: a light's colour, not its brightness
  return [wash + (1 - wash) * (r / m), wash + (1 - wash) * (g / m), wash + (1 - wash) * (b / m)];
}

/** Ease a light multiplier toward 1 by `baked` (0..1): the hands' tint for a pre-lit view model. */
export function easeLight(l: RGB, baked: number): RGB {
  const k = Math.max(0, Math.min(1, baked));
  return [l[0] + (1 - l[0]) * k, l[1] + (1 - l[1]) * k, l[2] + (1 - l[2]) * k];
}
