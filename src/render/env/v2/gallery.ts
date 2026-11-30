// Gallery group `v2`, the scenes (gallery.html#v2): the painted full-screen art of the pack — the animated title,
// the village with its building masks, the level map's desk and vellum, the loading niche, the shop interiors —
// drawn by the same code the screens use, so what is reviewed here is what the game shows. Nothing is decoded at
// import: each entry's `prepare()` decodes its scene's stills (and the title its loop) when the page shows it, and
// `release()` lets them go (v2/gallery-images.ts). Under Node nothing can be decoded and there are no entries.

import { BUILDINGS } from '../../../data/ids';
import { PixelBuffer } from '../../pixel/buffer';
import { putBuffer } from '../../pixel/canvas';
import { drawText, textWidth } from '../../pixel/font';
import type { GalleryEntry } from '../../pixel/gallery-types';
import { PAL } from '../../pixel/palette';
import { acquireGalleryFiles, evictGalleryFiles, releaseGalleryFiles } from '../../v2/gallery-images';
import { canDecodeV2 } from '../../v2/loader';
import { loadV2SceneLoop, v2Scene, v2SceneFiles, v2SceneImage, v2SceneLoop, v2SceneMarks } from '../../v2/scenes';
import { v2Active } from '../../v2/store';
import { INTERIOR_H, INTERIOR_W } from '../interiors';
import { ROOM_H, ROOM_W } from '../stage';
import { interiorV2, loadingArtV2, mapArtV2 } from './scenes';
import { renderTitleV2 } from './title';
import { villageV2 } from './village';

const entries: GalleryEntry[] = [];
/** An entry of a scene: shown only if the pack has the scene's `need`ed stills; they are decoded while it is shown. */
const add = (scene: string, need: readonly string[], e: Omit<GalleryEntry, 'group' | 'prepare' | 'release'>, loop = false): void => {
  const def = v2Scene(scene);
  if (!canDecodeV2() || !def || need.some((n) => !def.images[n])) return;
  const files = v2SceneFiles([scene]);
  entries.push({
    group: 'v2',
    ...e,
    prepare: async () => {
      await acquireGalleryFiles(files);
      if (loop && v2Active() && def.loop) await loadV2SceneLoop(scene);
    },
    release: () => releaseGalleryFiles(files),
  });
};
/** Draw a scene frame, or nothing while it is not there. */
const put = (ctx: CanvasRenderingContext2D, g: PixelBuffer | undefined): void => {
  if (g) putBuffer(ctx, g);
};

add(
  'title',
  ['base'],
  {
    id: 'scene_title',
    w: ROOM_W,
    h: ROOM_H,
    scale: 2,
    animated: true,
    label: `title: key art + ${v2Scene('title')?.loop ? `${v2Scene('title')!.loop!.frames}-frame loop @ ${v2Scene('title')!.loop!.fps} fps (delta pixels)` : 'no loop'} + cloud / mist veils, guttering windows, ash`,
    draw: (ctx, t) => put(ctx, renderTitleV2(t)),
  },
  true,
);
add('title', ['base', 'zones'], {
  id: 'scene_title_zones',
  w: ROOM_W,
  h: ROOM_H,
  scale: 1,
  label: 'title zones: sky (cloud shadow) and mist, the windows that gutter (gold), the rose window (teal)',
  draw(ctx) {
    const zones = v2SceneImage('title', 'zones', ROOM_W, ROOM_H);
    const base = v2SceneImage('title', 'base', ROOM_W, ROOM_H);
    if (!zones || !base) return;
    const g = base.clone();
    for (let i = 0; i < g.data.length; i++) if (zones.data[i]! >>> 24 !== 0 && ((i % ROOM_W) + ((i / ROOM_W) | 0)) % 2 === 0) g.data[i] = zones.data[i]!;
    for (const r of v2SceneMarks(v2Scene('title'), 'lights')) g.strokeRect(r[0]! - 1, r[1]! - 1, (r[2] ?? 1) + 2, (r[3] ?? 1) + 2, PAL.gold[6]!);
    for (const r of v2SceneMarks(v2Scene('title'), 'rose')) g.strokeRect(r[0]!, r[1]!, r[2] ?? 1, r[3] ?? 1, PAL.teal[6]!);
    putBuffer(ctx, g);
  },
});

add('village', ['base', 'ids'], {
  id: 'scene_village',
  w: ROOM_W,
  h: ROOM_H,
  scale: 2,
  animated: true,
  label: 'village: the painted street + wavering fires, curling smoke, guttering windows, cloud shadow, mist, puddles, crows',
  draw: (ctx, t) => put(ctx, villageV2()?.render(t)),
});
add('village', ['base', 'ids'], {
  id: 'scene_village_hover',
  w: ROOM_W,
  h: ROOM_H,
  scale: 1,
  animated: true,
  label: 'village hover: every building in turn, gold rim and brighter windows',
  draw(ctx, t) {
    const village = villageV2();
    if (village) putBuffer(ctx, village.render(t, village.buildings[Math.floor((Number.isFinite(t) ? Math.max(0, t) : 0) / 900) % village.buildings.length]!.id));
  },
});
add('village', ['base', 'ids'], {
  id: 'scene_village_hit',
  w: ROOM_W,
  h: ROOM_H,
  scale: 1,
  label: 'village hit areas from ids.png: silhouette polygons (teal), doors (gold), label anchors',
  draw(ctx) {
    const village = villageV2();
    if (!village) return;
    const g = village.render(0).clone();
    for (const b of village.buildings) {
      g.polyline(b.polygon, PAL.teal[6]!, true);
      g.fillRect(b.door.x - 1, b.door.y - 1, 3, 3, PAL.gold[6]!);
      const name = b.id.toUpperCase();
      drawText(g, name, b.label.x - Math.floor(textWidth(name) / 2), b.label.y, PAL.bone[7]!);
    }
    putBuffer(ctx, g);
  },
});

const VELLUM = { x: 8, y: 30, w: 624, h: 220 } as const; // the map scene's rect (scenes/map/model.ts MAP_RECT)
add('map', ['desk'], {
  id: 'scene_map',
  w: ROOM_W,
  h: ROOM_H,
  scale: 1,
  label: 'level map: the desk and the blank vellum as painted (evenly lit; the scene makes the candle light), wicks marked',
  draw(ctx) {
    const map = mapArtV2(VELLUM.w, VELLUM.h);
    if (!map) return;
    const g = map.desk.clone();
    if (map.vellum) g.blit(map.vellum, VELLUM.x, VELLUM.y);
    for (const [x, y] of map.candles) g.fillRect(x - 1, y - 1, 3, 3, PAL.teal[6]!);
    putBuffer(ctx, g);
  },
});

const NICHE = { w: 240, h: 204 } as const; // the loading scene's panel (app/scenes/loading.ts)
add('loading', ['niche'], {
  id: 'scene_loading',
  w: NICHE.w,
  h: NICHE.h,
  scale: 2,
  label: 'loading niche as painted (evenly lit; the scene lights it with its candle), wick marked',
  draw(ctx) {
    const niche = loadingArtV2(NICHE.w, NICHE.h);
    if (!niche || niche === 'pending') return;
    const g = niche.niche.clone();
    g.fillRect(niche.wick.x - 1, niche.wick.y - 1, 3, 3, PAL.teal[6]!);
    putBuffer(ctx, g);
  },
});

const interiors = v2Scene('interiors');
if (BUILDINGS.some((id) => interiors?.images[id])) add('interiors', [], {
  id: 'scene_interiors',
  w: INTERIOR_W * 2,
  h: INTERIOR_H * 4,
  scale: 2,
  animated: true,
  label: 'shop interiors (320x180 each) with their keepers: candles gutter, the forge wavers',
  draw(ctx, t) {
    const g = new PixelBuffer(INTERIOR_W * 2, INTERIOR_H * 4);
    BUILDINGS.forEach((id, i) => {
      const room = interiorV2(id, t, INTERIOR_W, INTERIOR_H);
      if (room) g.blit(room, (i % 2) * INTERIOR_W, Math.floor(i / 2) * INTERIOR_H);
      drawText(g, id.toUpperCase(), (i % 2) * INTERIOR_W + 4, Math.floor(i / 2) * INTERIOR_H + 4, PAL.bone[6]!);
    });
    putBuffer(ctx, g);
  },
});

export const galleryEntries: GalleryEntry[] = entries;
export const galleryEvict = evictGalleryFiles;
