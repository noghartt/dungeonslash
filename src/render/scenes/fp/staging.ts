/**
 * Putting a creature's billboard on a stage, the same way in the fight and in previews: on its spot ahead of the
 * camera, with a squashed dark ellipse under its feet (style rules v2 §7: nothing floats).
 */
import { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { PAL } from '../../pixel/palette';
import { ahead, type FpLightEx } from '../../fp/core';
import type { Stage } from '../../fp/scenes/kit';
import type { FpSprite } from '../../fp/types';

const shadows = new Map<number, FpSprite>();

/** A squashed dark ellipse for under a billboard's feet, `width` world units across. */
export function contactShadow(pxPerUnit: number, width: number): FpSprite {
  const w = Math.max(6, Math.round(width * pxPerUnit));
  const h = Math.max(3, Math.round(w * 0.16));
  const key = w * 64 + h;
  let s = shadows.get(key);
  if (!s) {
    const buf = new PixelBuffer(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = ((x + 0.5 - w / 2) / (w / 2)) ** 2 + ((y + 0.5 - h / 2) / (h / 2)) ** 2;
        if (d < 1 && 1 - d > bayer4(x, y) * 0.75) buf.set(x, y, PAL.stone[0]!);
      }
    }
    s = { buf, ox: Math.round(w / 2), oy: Math.round(h / 2), pxPerUnit };
    shadows.set(key, s);
  }
  return s;
}

export interface StandOptions {
  /** ordered-dither opacity (a body fading out); no shadow then */
  dither?: number;
  /** lying on the floor: no contact shadow (the body is its own) */
  lying?: boolean;
}

/** Stand `sprite` `dist` cells ahead of the stage's camera and `lane` to its right, as an actor, with its shadow. */
export function standActor(st: Stage, sprite: FpSprite, dist: number, lane: number, o: StandOptions = {}): { x: number; y: number } {
  const p = ahead(st.camera, dist, lane);
  if (!o.lying && o.dither === undefined) {
    const sh = contactShadow(sprite.pxPerUnit, Math.min(0.9, 0.52 * (sprite.buf.w / sprite.pxPerUnit) + 0.12));
    const q = st.shift(p.x, p.y, 0, -0.02);
    st.sprites.push({ sprite: sh, x: q.x, y: q.y, z: 0.012 });
  }
  st.sprites.push({ sprite, x: p.x, y: p.y, actor: true, ...(o.dither !== undefined ? { dither: o.dither } : {}) });
  // assets v2 (ADR 0036): the lights a billboard carries (lit eyes, a lantern in a fist) burn where it stands,
  // a hair in front of it so they light its own face; small and unshadowed, they flicker in their own time
  if (sprite.lights && o.dither === undefined) {
    sprite.lights.forEach((l, i) => {
      const q = st.shift(p.x, p.y, l.right, 0.06);
      const lit: FpLightEx = { x: q.x, y: q.y, z: Math.max(0.04, l.up), radius: l.radius, color: l.color, intensity: l.intensity ?? 0.8, flicker: l.flicker ?? 0, seed: 11 + i + Math.round(dist * 7 + lane * 13), falloff: 1.6, shadow: false };
      st.lights.push(lit);
    });
  }
  return p;
}
