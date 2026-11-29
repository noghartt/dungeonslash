// Catalog entries for the environment (/fp-catalog.html): `textures` (every texture tiled 2 × 2, the sample walls
// stacked as they would stand, lit previews under a warm torch and in the dark) and `props` (every prop generated
// at rank 1 and rank 3, side by side, t = 0 with lit flames; animated).

import { PixelBuffer } from '../../pixel/buffer';
import { putBuffer } from '../../pixel/canvas';
import type { GalleryEntry } from '../../pixel/gallery-types';
import { AMBIENT, LIGHT, LightMap, type Light } from '../../pixel/light';
import { PAL } from '../../pixel/palette';
import { quantize, shade } from '../../pixel/post';
import type { FpTexture } from '../types';
import { FP_H, FP_W, RANK_PX_PER_UNIT } from '../types';
import { cathedralNavePreview, ossuaryCorridorPreview } from './preview';
import { drawFlame } from './flame';
import {
  CATHEDRAL_TEXTURE_IDS,
  OSSUARY_TEXTURE_IDS,
  PROP_IDS,
  PROP_INFO,
  TEXTURE_INFO,
  cathedralTextures,
  ossuaryTextures,
  renderProp,
  type PropId,
} from './index';

import { ROOM_TYPES } from '../../../data/ids';
import { aisle } from './pavements';
import { gravenholdCauseway } from './causeway';
import { ATLAS_SCENES, AMBIENCE_STUDIES, BATTLE_LANE_STUDY } from '../scenes/rooms-atlas';
import { renderScene } from '../scenes/scene';
import { abbeyTextures, ABBEY_TEXTURE_IDS } from './abbey';
import { fitting, FITTINGS } from '../scenes/rooms-furnishings';
import { carving } from '../scenes/rooms-carvings';

const allTextures = (): Record<string, FpTexture> => ({ ...ossuaryTextures(), ...cathedralTextures(), ...abbeyTextures() });

/** Texture tiled nx × ny; see-through texels show a dim backdrop (the same biome's wall, three steps darker). */
function tiled(id: string, nx: number, ny: number): PixelBuffer {
  const tex = allTextures()[id]!;
  const g = new PixelBuffer(tex.buf.w * nx, tex.buf.h * ny);
  if (TEXTURE_INFO[id as keyof typeof TEXTURE_INFO]!.seeThrough) {
    const back = shade(allTextures()[TEXTURE_INFO[id as keyof typeof TEXTURE_INFO]!.biome === 'ossuary' ? 'bone_wall' : 'red_marble_ashlar']!.buf.clone(), -3);
    for (let y = 0; y < g.h; y += back.h) for (let x = 0; x < g.w; x += back.w) g.blit(back, x, y);
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) g.blit(tex.buf, i * tex.buf.w, j * tex.buf.h);
  return g;
}

/** Ossuary sample wall, 1.25 high (64 × 80): the base's bottom course (drain, bone grit) under a bone-wall tile. */
export function ossuarySampleWall(): PixelBuffer {
  const t = ossuaryTextures();
  const g = new PixelBuffer(64, 80);
  g.blit(t.bone_wall.buf, 0, 0);
  g.blit(t.catacomb_brick_base.buf.crop(0, 48, 64, 16), 0, 64);
  return g;
}

/** Cathedral sample wall, 3 high (64 × 192): the stained-glass lancet in its ashlar over the carved wainscot. */
export function cathedralSampleWall(): { buf: PixelBuffer; emissive: Uint8Array } {
  const t = cathedralTextures();
  const g = new PixelBuffer(64, 192);
  g.blit(t.lancet_window.buf, 0, 0);
  g.blit(t.wainscot.buf, 0, 128);
  const emissive = new Uint8Array(64 * 192);
  emissive.set(t.lancet_window.emissive!, 0);
  return { buf: g, emissive };
}

/** A sheet of a biome's textures (lancet spans two rows) and its emissive mask. */
function sheet(ids: readonly string[], cols: number): { buf: PixelBuffer; emissive: Uint8Array } {
  const tex = allTextures();
  const cells: { id: string; x: number; y: number }[] = [];
  const used = new Set<string>();
  let rows = 1;
  let col = 0;
  let row = 0;
  for (const id of ids) {
    const tall = tex[id]!.buf.h > 64;
    while (used.has(`${col},${row}`) || (tall && used.has(`${col},${row + 1}`))) {
      col++;
      if (col >= cols) {
        col = 0;
        row++;
      }
    }
    cells.push({ id, x: col * 64, y: row * 64 });
    used.add(`${col},${row}`);
    if (tall) used.add(`${col},${row + 1}`);
    rows = Math.max(rows, row + (tall ? 2 : 1));
    col++;
    if (col >= cols) {
      col = 0;
      row++;
    }
  }
  const buf = new PixelBuffer(cols * 64, rows * 64).clear(PAL.stone[1]!);
  const emissive = new Uint8Array(buf.w * buf.h);
  for (const c of cells) {
    const t = tex[c.id]!;
    if (TEXTURE_INFO[c.id as keyof typeof TEXTURE_INFO]!.seeThrough) buf.blit(tiled(c.id, 1, 1), c.x, c.y);
    else buf.blit(t.buf, c.x, c.y);
    if (t.emissive) for (let y = 0; y < t.buf.h; y++) for (let x = 0; x < t.buf.w; x++) if (t.emissive[y * t.buf.w + x]) emissive[(c.y + y) * buf.w + c.x + x] = 1;
  }
  return { buf, emissive };
}

/**
 * The sheet under the stepped world light (material-preserving relight, LightMap.apply): `warm` = a torch in the
 * middle of the sheet over crypt ambient (radiant band); `dark` = pitch ambient and one guttering candle.
 */
function litSheet(ids: readonly string[], cols: number, mode: 'warm' | 'dark', tMs: number): PixelBuffer {
  const { buf, emissive } = sheet(ids, cols);
  const scene = buf.clone();
  const lm = new LightMap(scene.w, scene.h, { ambient: mode === 'warm' ? AMBIENT.crypt : AMBIENT.pitch, steps: 6, edge: 0.4 });
  const lights: Light[] =
    mode === 'warm'
      ? [{ x: scene.w * 0.5, y: scene.h * 0.42, radius: Math.max(scene.w, scene.h) * 0.62, color: LIGHT.torch, flicker: 0.1, seed: 3, falloff: 1.3 }]
      : [{ x: scene.w * 0.2, y: scene.h * 0.75, radius: 90, color: LIGHT.candle, intensity: 0.7, flicker: 0.2, seed: 5 }];
  lm.render(lights, tMs);
  lm.apply(scene, emissive);
  return quantize(scene);
}

const texEntries: GalleryEntry[] = [...OSSUARY_TEXTURE_IDS, ...CATHEDRAL_TEXTURE_IDS, ...ABBEY_TEXTURE_IDS].map((id): GalleryEntry => {
  const info = TEXTURE_INFO[id];
  const ny = info.h > 64 ? 1 : 2;
  return {
    id,
    group: 'textures',
    w: info.w * 2,
    h: info.h * ny,
    scale: 3,
    label: `${info.biome === 'ossuary' ? 'Ossuary' : info.biome === 'drowned_abbey' ? 'Drowned Abbey' : 'Cathedral'} ${info.role}, ${info.w}×${info.h}, tiled 2×${ny}${info.seeThrough ? ', see-through (dim backdrop shows through)' : ''}${info.emissive ? ', emissive glass/flame' : ''}`,
    draw: (ctx) => putBuffer(ctx, tiled(id, 2, ny)),
  };
});

const OSS_LIT = OSSUARY_TEXTURE_IDS;
const CAT_LIT = CATHEDRAL_TEXTURE_IDS;

export const fpCatalogEntries: GalleryEntry[] = [
  {id:'gravenhold_causeway',label:'Gravenhold · the drowned road to the candle gate',group:'rooms',w:FP_W,h:FP_H,scale:1,draw:ctx=>putBuffer(ctx,gravenholdCauseway())},
  ...[...ATLAS_SCENES,...AMBIENCE_STUDIES,BATTLE_LANE_STUDY].map((s): GalleryEntry => ({id:s.id,label:s.label,group:'rooms',w:FP_W,h:FP_H,scale:1,draw:(ctx,t)=>putBuffer(ctx,renderScene(s,t))})),
  {id:'processional_pavements',group:'textures',label:'Room pavements · flagstones, treadles, timber causeways, gold inlay and ladder steps',w:64*6,h:128,scale:2,draw(ctx){const sheet=new PixelBuffer(64*6,128).clear(PAL.stone[1]!);ROOM_TYPES.forEach((r,i)=>sheet.blit(aisle(ossuaryTextures().flagstone,r).buf,(i%6)*64,Math.floor(i/6)*64));putBuffer(ctx,sheet);}},
  ...FITTINGS.map((id):GalleryEntry=>{const buf=fitting(id,120).buf;return {id,group:'props',label:id.replaceAll('_',' '),w:buf.w,h:buf.h,scale:2,draw:ctx=>putBuffer(ctx,buf)};}),
  ...(['tide_bell','stake_bed','scriptorium','pilgrim_ladder','fallen_masonry'] as const).map((id): GalleryEntry => {const buf=carving(id,120).buf;return {id,label:id.replaceAll('_',' '),group:'props',w:buf.w,h:buf.h,scale:2,draw:ctx=>putBuffer(ctx,buf)};}),
  {
    id: 'ossuary_sample_wall',
    group: 'textures',
    w: 64,
    h: 80,
    scale: 4,
    label: 'Ossuary wall 1.25 high: base course (drain, bone grit) under the bone wall',
    draw: (ctx) => putBuffer(ctx, ossuarySampleWall()),
  },
  {
    id: 'cathedral_sample_wall',
    group: 'textures',
    w: 64,
    h: 192,
    scale: 3,
    label: 'Cathedral wall 3 high: carved wainscot, red marble ashlar, stained-glass lancet',
    draw: (ctx) => putBuffer(ctx, cathedralSampleWall().buf),
  },
  {
    id: 'ossuary_corridor_preview',
    group: 'textures',
    w: FP_W,
    h: FP_H,
    scale: 2,
    label: 'in-situ check (env preview, not the renderer): Ossuary corridor, hero light at meter 100, props 1:1 at their distance',
    draw: (ctx) => putBuffer(ctx, ossuaryCorridorPreview(0, 100)),
  },
  {
    id: 'cathedral_nave_preview',
    group: 'textures',
    w: FP_W,
    h: FP_H,
    scale: 2,
    label: 'in-situ check (env preview, not the renderer): Crimson Cathedral nave bay, pews, candelabra, altar, glass emissive',
    draw: (ctx) => putBuffer(ctx, cathedralNavePreview(0, 100)),
  },
  ...texEntries,
  {
    id: 'ossuary_wall_lit_preview',
    group: 'textures',
    w: 320,
    h: 192,
    scale: 2,
    animated: true,
    label: 'every Ossuary texture under a torch (crypt ambient, stepped relight, emissive flames unlit)',
    draw: (ctx, t) => putBuffer(ctx, litSheet(OSS_LIT, 5, 'warm', t)),
  },
  {
    id: 'ossuary_wall_dark_preview',
    group: 'textures',
    w: 320,
    h: 192,
    scale: 2,
    animated: true,
    label: 'the same in the dark: pitch ambient, one guttering candle',
    draw: (ctx, t) => putBuffer(ctx, litSheet(OSS_LIT, 5, 'dark', t)),
  },
  {
    id: 'cathedral_wall_lit_preview',
    group: 'textures',
    w: 384,
    h: 128,
    scale: 2,
    animated: true,
    label: 'every Cathedral texture under a torch (glass emissive)',
    draw: (ctx, t) => putBuffer(ctx, litSheet(CAT_LIT, 6, 'warm', t)),
  },
  {
    id: 'cathedral_wall_dark_preview',
    group: 'textures',
    w: 384,
    h: 128,
    scale: 2,
    animated: true,
    label: 'the same in the dark: only the glass and a candle',
    draw: (ctx, t) => putBuffer(ctx, litSheet(CAT_LIT, 6, 'dark', t)),
  },
  ...propEntries(),
  {
    id: 'flame_sizes',
    group: 'props',
    w: 160,
    h: 48,
    scale: 3,
    animated: true,
    label: 'drawFlame(buf, x, y, size, tMs, seed): sizes 3, 5, 8, 12, 18, 26, 34 (10 fps, emissive)',
    draw: (ctx, t) => {
      const g = new PixelBuffer(160, 48).clear(PAL.stone[1]!);
      [3, 5, 8, 12, 18, 26, 34].forEach((s, i) => drawFlame(g, 8 + i * 22, 44, s, t, i + 1));
      putBuffer(ctx, g);
    },
  },
];

/** Each prop at rank 1 and rank 3 side by side, origins aligned (floor / mount / hook on one line). */
function propEntries(): GalleryEntry[] {
  return PROP_IDS.map((id: PropId): GalleryEntry => {
    const a = renderProp(id, RANK_PX_PER_UNIT[0], 0);
    const b = renderProp(id, RANK_PX_PER_UNIT[2], 0);
    const gap = 10;
    const above = Math.max(a.oy, b.oy);
    const below = Math.max(a.buf.h - a.oy, b.buf.h - b.oy);
    const w = a.buf.w + b.buf.w + gap;
    const h = above + below;
    const info = PROP_INFO[id];
    const big = w > 260 || h > 200;
    return {
      id,
      group: 'props',
      w,
      h,
      scale: big ? 2 : 3,
      animated: info.animated,
      label: `${info.biome === 'ossuary' ? 'Ossuary' : 'Cathedral'}, ${info.w}×${info.h} units, ${info.anchor} anchor; rank 1 (${Math.round(RANK_PX_PER_UNIT[0])} px/unit) and rank 3 (${Math.round(RANK_PX_PER_UNIT[2])} px/unit)`,
      draw: (ctx, t) => {
        const g = new PixelBuffer(w, h);
        const ra = renderProp(id, RANK_PX_PER_UNIT[0], t);
        const rb = renderProp(id, RANK_PX_PER_UNIT[2], t);
        g.blit(ra.buf, 0, above - ra.oy);
        g.blit(rb.buf, a.buf.w + gap, above - rb.oy);
        putBuffer(ctx, g);
      },
    };
  });
}
