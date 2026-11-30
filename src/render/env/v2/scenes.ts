// The smaller painted screens of the v2 pack (ADR 0036), as their scenes ask for them: the level map's desk and
// vellum, the loading screen's niche, the shop interiors. Each answer is the pack's still (while the art set is v2
// and it is decoded, at the size the screen was built for) plus the points its code animation needs — or
// undefined, and the screen draws its procedural self. The title and the village have modules of their own.

import type { BuildingId } from '../../../data/ids';
import { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { PAL, quantizeKey } from '../../pixel/palette';
import { noise3 } from '../../pixel/prng';
import { paletteIndexLut } from '../../pixel/relight';
import { requestV2Scenes, v2Scene, v2SceneImage, v2SceneMarks, v2ScenesLoading } from '../../v2/scenes';
import { gutter, motes, stepTables, waverRect } from './fx';

// ---- the level map ------------------------------------------------------------------------------------------------

export interface MapArtV2 {
  /** the desk, 640×360, painted evenly lit: the scene's light map makes the night and the candle light */
  desk: PixelBuffer;
  /** the blank chart, the size of the map's rect, ragged (transparent) at its edges; absent: the drawn parchment */
  vellum?: PixelBuffer;
  /** wick tips of the painted candles: where the scene burns its flames and hangs its lights */
  candles: readonly (readonly [number, number])[];
}

let mapArt: (MapArtV2 & { key: PixelBuffer; paper: PixelBuffer | undefined }) | undefined;

/** The painted desk (and vellum of `w` × `h`) of the level map, or undefined: the procedural desk. */
export function mapArtV2(w: number, h: number): MapArtV2 | undefined {
  requestV2Scenes(['map']);
  const desk = v2SceneImage('map', 'desk', 640, 360);
  if (!desk) return undefined;
  const vellum = v2SceneImage('map', 'vellum', w, h);
  if (mapArt && mapArt.key === desk && mapArt.paper === vellum) return mapArt;
  const candles = v2SceneMarks(v2Scene('map'), 'candle')
    .filter((p) => p.length >= 2)
    .map((p) => [p[0]!, p[1]!] as const);
  mapArt = { key: desk, paper: vellum, desk, candles, ...(vellum ? { vellum } : {}) };
  return mapArt;
}

// ---- the loading screen -------------------------------------------------------------------------------------------

export interface LoadingArtV2 {
  /** the wall niche, painted evenly lit (the scene's candle lights it), the size of the scene's panel */
  niche: PixelBuffer;
  /** the candle's wick tip in the panel */
  wick: { x: number; y: number };
}

/**
 * The painted niche of the loading screen (`w` × `h`); undefined: the procedural niche; `'pending'`: the picture
 * is being loaded right now (the first boot of a v2 session, a switch to v2) — the scene keeps the wall dark for
 * those frames instead of showing the procedural niche and then swapping it.
 */
export function loadingArtV2(w: number, h: number): LoadingArtV2 | 'pending' | undefined {
  const niche = v2SceneImage('loading', 'niche', w, h);
  // 'pending' only while its still is really on its way: one never asked for (the game booted under the legacy
  // set) or given up is the procedural niche, never a blank wall for the length of a level's decode
  if (!niche) return v2ScenesLoading(['loading']) > 0 ? 'pending' : undefined;
  const p = v2SceneMarks(v2Scene('loading'), 'wick')[0];
  return { niche, wick: p && p.length >= 2 ? { x: p[0]!, y: p[1]! } : { x: w >> 1, y: Math.round(h * 0.6) } };
}

// ---- the shop interiors -------------------------------------------------------------------------------------------

const interiorOut = new Map<string, PixelBuffer>();

/**
 * A shop's painted interior (`w` × `h`, on the palette) at time `t`: its candles gutter, its fires waver and their
 * light breathes, dust hangs in the lamplight. Undefined: the procedural interior. The buffer is reused per
 * building.
 */
export function interiorV2(id: BuildingId, time: number, w: number, h: number): PixelBuffer | undefined {
  const t = Number.isFinite(time) ? Math.max(0, time) : 0;
  requestV2Scenes(['interiors']);
  const base = v2SceneImage('interiors', id, w, h);
  if (!base) return undefined;
  const def = v2Scene('interiors');
  let g = interiorOut.get(id);
  if (!g) interiorOut.set(id, (g = new PixelBuffer(w, h)));
  g.data.set(base.data);
  gutter(g, v2SceneMarks(def, `lights.${id}`), t, id.length * 7, 0.16, 140);
  const steps = stepTables();
  const idx = paletteIndexLut();
  v2SceneMarks(def, `fire.${id}`).forEach((r, i) => {
    const fw = r[2] ?? 8;
    const fh = r[3] ?? 8;
    waverRect(g, base, r[0]!, r[1]!, fw, fh, t, 13 + i, 1.8, 100);
    // the fire's light on what stands around it breathes
    const lv = 0.2 + noise3(Math.floor(t / 100), i, 91) * 0.55;
    const cx = r[0]! + (fw >> 1);
    const cy = r[1]! + (fh >> 1);
    const rad = Math.round(Math.max(fw, fh) * 1.6);
    for (let y = Math.max(0, cy - rad); y <= Math.min(h - 1, cy + rad); y++) {
      for (let x = Math.max(0, cx - rad); x <= Math.min(w - 1, cx + rad); x++) {
        const k = 1 - Math.hypot(x - cx, y - cy) / rad;
        if (k <= 0 || k * lv <= bayer4(x, y)) continue;
        const p = idx[quantizeKey(g.data[y * w + x]!)]!;
        if (p >= 0) g.data[y * w + x] = steps.up[p]!;
      }
    }
  });
  motes(g, t, 10, id.length, [PAL.bone[4]!, PAL.rust[5]!], 0.003, -0.002, [Math.round(h * 0.15), Math.round(h * 0.7)]);
  return g;
}
