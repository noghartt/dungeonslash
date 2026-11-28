// Catalog group `core`: renderer debug views on the core test scenes (debug textures; the real art is other areas').

import { PixelBuffer } from '../../pixel/buffer';
import { putBuffer } from '../../pixel/canvas';
import { drawText } from '../../pixel/font';
import type { GalleryEntry } from '../../pixel/gallery-types';
import { AMBIENT } from '../../pixel/light';
import { PAL } from '../../pixel/palette';
import { FP_H, FP_W, TEX } from '../types';
import { debugBrick, debugCeiling, debugCornice, debugDoor, debugFloor, debugFloorDark, debugGate, debugGateTop, debugPillar, debugWindow } from './debug-textures';
import { FAR_DEPTH, FOG, fpGBuffer, fpLightBuffer, lightDebugInto, renderFpFrame, type FpScene } from './index';
import { clayScene, coreNaveScene, coreTestScene } from './test-scene';

const scratch = new PixelBuffer(FP_W, FP_H);

function caption(buf: PixelBuffer, text: string): void {
  drawText(buf, text, 4, 4, PAL.bone[6]!, { shadow: PAL.stone[0]! });
}

function depthView(out: PixelBuffer): void {
  const g = fpGBuffer();
  for (let i = 0; i < out.data.length; i++) {
    const d = g.depth[i]!;
    if (d >= FAR_DEPTH) {
      out.data[i] = 0xff200010;
      continue;
    }
    // near = bright; a hue stripe per normal class so faces separate
    const v = Math.max(0, Math.min(255, Math.round(255 / (1 + d * 0.55))));
    const nc = g.normal[i]!;
    const r = nc === 7 ? 255 : nc === 5 ? v : (v * 0.8) | 0;
    const gr = nc === 5 || nc === 6 ? (v * 0.9) | 0 : nc <= 2 ? v : (v * 0.7) | 0;
    const b = nc === 6 ? v : nc === 3 || nc === 4 ? v : (v * 0.6) | 0;
    out.data[i] = (0xff000000 | (b << 16) | (gr << 8) | (nc === 7 ? (v * 0.5 + 127) | 0 : r)) >>> 0;
  }
}

function textureSheet(): PixelBuffer {
  const list = [debugBrick(), debugCornice(), debugPillar(), debugFloor(), debugFloorDark(), debugCeiling(), debugDoor(), debugGate(), debugGateTop(), debugWindow()];
  const out = new PixelBuffer(list.length * (TEX + 2) + 2, TEX + 4).clear(PAL.violet[1]!);
  list.forEach((t, i) => out.blit(t.buf, 2 + i * (TEX + 2), 2));
  return out;
}

const frameEntry = (id: string, label: string, scene: (tMs: number) => FpScene, animated = false, note?: string): GalleryEntry => ({
  id,
  group: 'core',
  w: FP_W,
  h: FP_H,
  scale: 2,
  animated,
  label,
  draw: (ctx, tMs) => {
    const { frame } = renderFpFrame(scene(tMs), scratch);
    if (note) caption(frame, note);
    putBuffer(ctx, frame);
  },
});

export const fpCatalogEntries: GalleryEntry[] = [
  frameEntry('raycast_test', 'core test hall, light 100: pillar, see-through gate, half-raised thin door, sconces, 4 ranks, decals, particles', (t) => coreTestScene(100, t), true),
  frameEntry('raycast_test_light40', 'the same hall at light 40 (shadowy: dimmer sconces, smaller hero light)', (t) => coreTestScene(40, t), true),
  frameEntry('raycast_test_light0', 'light 0 (pitch black: no hero light, sconces out, one candle, actor light floor, emissives)', (t) => coreTestScene(0, t), true),
  frameEntry('light_bands', 'light only: flat pale stone everywhere, no fog — stepped bands, Bayer edges, wall shadows', (t) => ({ ...clayScene(coreTestScene(100, t)), fog: FOG.none }), true),
  frameEntry('fog_bands', 'fog only: full ambient, no lights — the stepped fog levels and the denser floor mist', (t) => ({ ...clayScene(coreTestScene(100, t)), lights: [], ambient: AMBIENT.lit, fog: FOG.ossuary })),
  frameEntry('raycast_test_unlit', 'G-buffer albedo (fully lit, before light and fog)', (t) => ({ ...coreTestScene(100, t), unlit: true })),
  {
    id: 'gbuffer_depth_lightmap',
    group: 'core',
    w: FP_W,
    h: FP_H,
    scale: 2,
    label: 'G-buffer depth (near = bright) tinted by normal class (off-palette debug view)',
    draw: (ctx, tMs) => {
      renderFpFrame(coreTestScene(100, tMs), scratch);
      depthView(scratch);
      putBuffer(ctx, scratch);
    },
  },
  {
    id: 'world_lightmap',
    group: 'core',
    w: FP_W,
    h: FP_H,
    scale: 2,
    label: 'raw world-space light buffer of raycast_test (off-palette debug view)',
    draw: (ctx, tMs) => {
      renderFpFrame(coreTestScene(100, tMs), scratch);
      lightDebugInto(fpLightBuffer(), scratch.data);
      putBuffer(ctx, scratch);
    },
  },
  frameEntry('nave_test', 'wall height 2.5: three-tile stacks, emissive glass, blood-red light, cathedral fog, free camera angle', (t) => coreNaveScene(100, t), true),
  frameEntry('nave_test_light0', 'the nave at light 0: only the glass and its pools', (t) => coreNaveScene(0, t)),
  {
    id: 'debug_textures',
    group: 'core',
    w: 10 * (TEX + 2) + 2,
    h: TEX + 4,
    scale: 2,
    label: 'debug textures of the test scenes (placeholders, not the game art)',
    draw: (ctx) => putBuffer(ctx, textureSheet()),
  },
];
