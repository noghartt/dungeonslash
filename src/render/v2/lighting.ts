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

import type { FpGBuffer } from '../fp/core/gbuffer';
import type { FpView } from '../fp/core/camera';
import { bayer4 } from '../pixel/dither';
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

// ---- screen-space light passes of the v2 set (fp/core `FpScene.passes`): shafts of light, the glare of a flame ------
//
// Both ADD TO THE LIGHT BUFFER between the world light and the relight, so what they show is the ordinary relight
// of whatever lies there — stone warms or cools on its own ramp, an actor in a shaft is lit by it — and the frame
// stays on the palette. Like every light here they are STEPPED (three bands, a narrow Bayer edge between them),
// never a smooth gradient. Pure functions of the G-buffer, the view and the time; DOM-free.


/** A screen-space light pass (fp/core `FpPass`; repeated here so this module does not import the renderer). */
export type V2LightPass = (g: FpGBuffer, rgb: Float32Array, view: FpView, tMs: number) => void;

/** How wide the dithered edge between two bands of a v2 light pass is (in bands). */
export const V2_PASS_EDGE = 0.34;
/** Bands of a shaft and of a glare. */
export const V2_PASS_BANDS = 3;

/**
 * A shaft of light through the air of a room: from an opening (`x0 y0 z0`: a grate in the vault, a window) to
 * where it meets the floor (`x1 y1 z1`), `r0` / `r1` wide (half widths, world units) at its ends.
 */
export interface V2Shaft {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  r0: number;
  r1: number;
  color: RGB;
  /** light added on the shaft's axis at the opening (a multiplier like every light: ~0.3–0.6) */
  strength: number;
  /** blades the bars of the opening cut it into (default 3) */
  rays?: number;
  seed?: number;
  /**
   * The lit air itself: two palette colours (thin, dense) stippled over the shaft where it is seen, as unlit
   * pixels in a screen-space Bayer pattern — so the beam shows against a dark or fogged wall, where lighting the
   * wall alone would show nothing. Absent: the shaft only lights what is behind it.
   */
  haze?: readonly [number, number];
  /** how much of the shaft's core the haze covers at the opening, 0..1 (default 0.5) */
  density?: number;
}

/** A world point on the screen of a view (the renderer's own projection); null behind the camera. */
export function projectView(view: FpView, x: number, y: number, z: number): { sx: number; sy: number; d: number } | null {
  const dx = x - view.x;
  const dy = y - view.y;
  const d = dx * view.fx + dy * view.fy;
  if (d < 0.05) return null;
  const k = view.focal / d;
  return { sx: view.w / 2 + (dx * view.rx + dy * view.ry) * k, sy: view.horizon + (view.eye - z) * k, d };
}

/**
 * GOD RAYS. Each shaft lights what is seen THROUGH it (the wall behind, the floor it lands on, a body standing in
 * it) and nothing that stands in front of it: brightest at the opening and on its axis, cut into blades by the
 * bars of the opening, the blades swaying a little as the dust turns. With `haze` the lit air itself is drawn as
 * a stipple of unlit pixels (this pass then also WRITES the G-buffer's albedo, emissive mask and depth for them).
 */
export function shaftPass(shafts: readonly V2Shaft[]): V2LightPass {
  return (g, rgb, view, tMs) => {
    const W = g.w;
    const H = g.h;
    const depth = g.depth;
    const normal = g.normal;
    const albedo = g.albedo.data;
    const emissive = g.emissive;
    // the air moves slowly, and in steps (ART_DIRECTION §7: nothing animates smoothly)
    const tt = Math.floor(tMs / 110) * 0.11;
    for (const s of shafts) {
      const a = projectView(view, s.x0, s.y0, s.z0);
      const b = projectView(view, s.x1, s.y1, s.z1);
      if (!a || !b || Math.abs(b.sy - a.sy) < 2) continue;
      const ya = Math.max(0, Math.floor(Math.min(a.sy, b.sy)));
      const yb = Math.min(H - 1, Math.ceil(Math.max(a.sy, b.sy)));
      const rays = s.rays ?? 3;
      const seed = s.seed ?? 0;
      const haze = s.haze;
      const density = s.density ?? 0.5;
      for (let y = ya; y <= yb; y++) {
        const u = (y + 0.5 - a.sy) / (b.sy - a.sy);
        if (u < 0 || u > 1) continue;
        // perspective: 1/depth is linear on screen; `w` is how far down the shaft this row really is
        const inv = (1 - u) / a.d + u / b.d;
        const d = 1 / inv;
        const w = u / b.d / inv;
        const cx = a.sx + (b.sx - a.sx) * u;
        const hw = ((s.r0 + (s.r1 - s.r0) * w) * view.focal) / d;
        if (hw < 0.75) continue;
        const along = 1 - 0.5 * w;
        const sway = 0.16 * Math.sin(tt * 1.3 + w * 2.6 + seed) + 0.07 * Math.sin(tt * 2.9 + w * 6 + seed * 3);
        const x0 = Math.max(0, Math.floor(cx - hw));
        const x1 = Math.min(W - 1, Math.ceil(cx + hw));
        const near = d - 0.08;
        for (let x = x0; x <= x1; x++) {
          const i = y * W + x;
          if (depth[i]! < near || normal[i] === 0) continue;
          const q = (x + 0.5 - cx) / hw;
          const aq = q < 0 ? -q : q;
          if (aq >= 1) continue;
          const blade = Math.sin((q * rays * 0.5 + sway) * Math.PI * 2) > -0.25 ? 1 : 0.3;
          const v = (1 - aq * aq) * along * blade;
          const dth = bayer4(x, y);
          // the lit air: a stipple of the light's own colour, at the shaft's own distance (so the fog takes it there)
          if (haze && emissive[i] === 0 && v * density > dth) {
            albedo[i] = v > 0.62 ? haze[1] : haze[0];
            emissive[i] = 1;
            depth[i] = d;
            continue;
          }
          const lv = Math.min(V2_PASS_BANDS, Math.floor(v * V2_PASS_BANDS + dth * V2_PASS_EDGE + 0.5 - V2_PASS_EDGE / 2)) / V2_PASS_BANDS;
          if (lv <= 0) continue;
          const k = s.strength * lv;
          const o = i * 3;
          rgb[o] = rgb[o]! + s.color[0] * k;
          rgb[o + 1] = rgb[o + 1]! + s.color[1] * k;
          rgb[o + 2] = rgb[o + 2]! + s.color[2] * k;
        }
      }
    }
  };
}

/** The glare of a flame: a disc of its light around it on the screen, `radius` world units at its distance. */
export interface V2Glare {
  x: number;
  y: number;
  z: number;
  radius: number;
  color: RGB;
  strength: number;
  seed?: number;
}

/** Largest glare disc on screen (pixels): a flame at arm's length must not flood the frame. */
export const V2_GLARE_MAX_PX = 56;

/**
 * GLARE. A flame that is seen (not hidden behind a wall or a body) lifts what lies around it ON SCREEN — the wall
 * behind it, the vault above — in two or three stepped rings: the eye's own bloom, which is what makes a light
 * source read as one in a dark frame. What stands in front of the flame is not lifted.
 */
export function glarePass(glares: readonly V2Glare[]): V2LightPass {
  return (g, rgb, view, tMs) => {
    const W = g.w;
    const H = g.h;
    const depth = g.depth;
    const normal = g.normal;
    const step = Math.floor(tMs / 90);
    for (const f of glares) {
      const p = projectView(view, f.x, f.y, f.z);
      if (!p) continue;
      const rad = Math.min(V2_GLARE_MAX_PX, (f.radius * view.focal) / p.d);
      if (rad < 2.5 || p.sx < -rad || p.sy < -rad || p.sx > W + rad || p.sy > H + rad) continue;
      const ix = Math.floor(p.sx);
      const iy = Math.floor(p.sy);
      // out of sight: no glare (a flame off-screen still glares over the frame's edge)
      if (ix >= 0 && iy >= 0 && ix < W && iy < H && depth[iy * W + ix]! < p.d - 0.2) continue;
      // a flame breathes: the disc swells and shrinks a pixel or two, in steps
      const seed = f.seed ?? 0;
      const breath = 1 + 0.07 * Math.sin(step * 0.9 + seed * 1.7) + 0.04 * Math.sin(step * 2.3 + seed);
      const r = rad * breath;
      const y0 = Math.max(0, Math.floor(p.sy - r));
      const y1 = Math.min(H - 1, Math.ceil(p.sy + r));
      const x0 = Math.max(0, Math.floor(p.sx - r));
      const x1 = Math.min(W - 1, Math.ceil(p.sx + r));
      const near = p.d - 0.3;
      for (let y = y0; y <= y1; y++) {
        const dy = y + 0.5 - p.sy;
        for (let x = x0; x <= x1; x++) {
          const dx = x + 0.5 - p.sx;
          const v = 1 - Math.sqrt(dx * dx + dy * dy) / r;
          if (v <= 0) continue;
          const i = y * W + x;
          if (depth[i]! < near || normal[i] === 0) continue;
          const lv = Math.min(V2_PASS_BANDS, Math.floor(v * Math.sqrt(v) * V2_PASS_BANDS + bayer4(x, y) * V2_PASS_EDGE + 0.5 - V2_PASS_EDGE / 2)) / V2_PASS_BANDS;
          if (lv <= 0) continue;
          const k = f.strength * lv;
          const o = i * 3;
          rgb[o] = rgb[o]! + f.color[0] * k;
          rgb[o + 1] = rgb[o + 1]! + f.color[1] * k;
          rgb[o + 2] = rgb[o + 2]! + f.color[2] * k;
        }
      }
    }
  };
}
