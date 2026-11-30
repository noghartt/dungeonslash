// Gallery group `v2` (gallery.html#v2): every asset the pack under `assets/v2` holds, discovered from its files —
// actors per rank and clip (and their whole sheets, and one figure under four lights the way the fight relights
// it), textures (alone and tiled 2 × 2, to see the seams), props, view models, effects and backdrops (ADR 0018,
// 0036). Nothing here names an asset: what lands in the pack shows up at the next build.
//
// The entries are made from the pack's JSON at import, their sizes from the JSON (and, for textures and backdrops,
// from the PNG header, read without decoding). Nothing is decoded at import: decoded, the pack is gigabytes. Each
// entry's `prepare()` decodes the files it draws and `release()` lets them go (gallery-images.ts: counted,
// evicted beyond a small budget, all of them when the page moves on). Without a decoder (Node) there are no
// entries.

import { PixelBuffer } from '../pixel/buffer';
import { putBuffer } from '../pixel/canvas';
import type { GalleryEntry } from '../pixel/gallery-types';
import { INK, PAL } from '../pixel/palette';
import { relightColor } from '../pixel/relight';
import { bakedLevel } from '../fp/core/compose';
import { cutCel, frameAt, v2ActorCel, v2FxCel, v2Textures } from './cels';
import { acquireGalleryFiles, evictGalleryFiles, releaseGalleryFiles } from './gallery-images';
import { V2_BAKED } from './lighting';
import { canDecodeV2 } from './loader';
import { v2ImageAny, v2MaskAny, v2Pack } from './store';
import type { FpTexture } from '../fp/types';
import type { V2Clip, V2Rank } from './types';

const pack = v2Pack();
const can = canDecodeV2();

/** Width and height from a PNG's header (IHDR), fetched but not decoded; undefined when it cannot be read. */
async function pngSize(path: string): Promise<{ w: number; h: number } | undefined> {
  const url = pack.images.get(path);
  if (!url || typeof fetch !== 'function') return undefined;
  try {
    const head = new DataView(await (await fetch(url)).arrayBuffer());
    return head.byteLength >= 24 ? { w: head.getUint32(16), h: head.getUint32(20) } : undefined;
  } catch {
    return undefined;
  }
}

/** The pack files under a prefix (`actors/ghoul/r1.` = the rank's sheet, emissive and part masks). */
const filesUnder = (prefix: string): string[] => [...pack.images.keys()].filter((f) => f.startsWith(prefix));

const BG = PAL.stone[1]!;
const BG_ALT = PAL.stone[2]!;

/** A backing of dark checks, so transparent pixels and the cel's edges read. */
function backing(w: number, h: number, cell = 8): PixelBuffer {
  const buf = new PixelBuffer(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) buf.data[y * w + x] = ((x / cell) | 0) + ((y / cell) | 0) & 1 ? BG : BG_ALT;
  return buf;
}

function over(dst: PixelBuffer, src: PixelBuffer, dx: number, dy: number, map?: (c: number, i: number) => number): void {
  for (let y = 0; y < src.h; y++) {
    const Y = dy + y;
    if (Y < 0 || Y >= dst.h) continue;
    for (let x = 0; x < src.w; x++) {
      const X = dx + x;
      const c = src.data[y * src.w + x]!;
      if (c >>> 24 === 0 || X < 0 || X >= dst.w) continue;
      dst.data[Y * dst.w + X] = map ? map(c, y * src.w + x) : c;
    }
  }
}

const clipFrame = (clip: V2Clip, tMs: number): number => (clip.loop ? frameAt(clip.frames, clip.fps, tMs) : frameAt(clip.frames + 3, clip.fps, tMs) % (clip.frames + 3) >= clip.frames ? clip.frames - 1 : frameAt(clip.frames + 3, clip.fps, tMs));

const entries: GalleryEntry[] = [];
/** An entry that draws these pack files: decoded when the page shows it, let go when it does not. */
const add = (files: readonly string[], e: Omit<GalleryEntry, 'group' | 'prepare' | 'release'>): void => {
  if (!can) return;
  const own = files.filter((f) => pack.images.has(f));
  entries.push({ group: 'v2', ...e, prepare: () => acquireGalleryFiles(own), release: () => releaseGalleryFiles(own) });
};

/** A whole sheet on the backing (review: every cel, the grid as authored), `size` from the JSON or the PNG header. */
function sheetEntry(id: string, file: string, size: { w: number; h: number } | undefined, label: string, scale = 2): void {
  if (!size) return;
  add([file], {
    id,
    w: size.w,
    h: size.h,
    scale: size.w > 900 ? 1 : scale,
    label,
    draw(ctx) {
      const img = v2ImageAny(file);
      const still = backing(size.w, size.h);
      if (img) over(still, img, 0, 0);
      putBuffer(ctx, still);
    },
  });
}

// ---- actors: per rank and clip, the sheets, and the figure in the fight's light --------------------------------------

/** Light levels a fight shows a figure in: the dark's actor floor, a dim room, full light, a torch pool. */
const LIGHTS: readonly (readonly [string, readonly [number, number, number]])[] = [
  ['floor', [0.5, 0.49, 0.56]],
  ['dim', [0.72, 0.66, 0.6]],
  ['full', [1, 1, 1]],
  ['pool', [1.5, 1.22, 0.86]],
];

for (const [id, def] of pack.actors) {
  def.ranks.forEach((sheet, r) => {
    if (!sheet) return;
    const rows = Math.max(...Object.values(def.clips).map((c) => c.row)) + 1;
    const cols = Math.max(...Object.values(def.clips).map((c) => c.frames));
    const rankFiles = filesUnder(`actors/${id}/r${r + 1}.`);
    sheetEntry(`actor_${id}_r${r + 1}_sheet`, sheet.file, { w: sheet.cellW * cols, h: sheet.cellH * rows }, `${id} rank ${r + 1} · cell ${sheet.cellW}×${sheet.cellH} · anchor ${sheet.anchorX},${sheet.anchorY}${sheet.emit ? ' · emit' : ''}`, r === 0 ? 1 : 2);
    for (const [name, clip] of Object.entries(def.clips)) {
      add(rankFiles, {
        id: `actor_${id}_r${r + 1}_${name}`,
        w: sheet.cellW,
        h: sheet.cellH,
        scale: r === 0 ? 2 : 3,
        animated: true,
        label: `${clip.frames} f @ ${clip.fps} fps${clip.impactFrame !== undefined ? ` · impact ${clip.impactFrame}` : ''}`,
        draw(ctx, t) {
          const buf = backing(sheet.cellW, sheet.cellH);
          // the floor line and the anchor column: feet must stand on it in every frame
          for (let x = 0; x < buf.w; x++) buf.data[Math.min(buf.h - 1, sheet.anchorY) * buf.w + x] = PAL.stone[4]!;
          const cel = v2ActorCel(id, r as V2Rank, name, clipFrame(clip, t));
          if (cel) {
            over(buf, cel.buf, sheet.anchorX - cel.ox, sheet.anchorY - cel.oy);
            // emissive pixels ringed, so the mask can be checked against the art
            if (cel.emissive && Math.floor(t / 600) % 2 === 1) over(buf, cel.buf, sheet.anchorX - cel.ox, sheet.anchorY - cel.oy, (c, i) => (cel.emissive![i] ? PAL.gold[7]! : c));
          }
          putBuffer(ctx, buf);
        },
      });
    }
  });
  const first = def.ranks.findIndex((s) => !!s);
  const sheet = def.ranks[first];
  if (sheet) {
    add(filesUnder(`actors/${id}/r${first + 1}.`), {
      id: `actor_${id}_lit`,
      w: sheet.cellW * LIGHTS.length,
      h: sheet.cellH,
      scale: first === 0 ? 2 : 3,
      label: `relit as the fight does (baked ${V2_BAKED.actor}): ${LIGHTS.map((l) => l[0]).join(' · ')}`,
      draw(ctx) {
        const buf = new PixelBuffer(sheet.cellW * LIGHTS.length, sheet.cellH).clear(INK);
        const cel = v2ActorCel(id, first as V2Rank, 'idle', 0);
        if (cel) {
          LIGHTS.forEach(([, l], k) => {
            const lum = 0.3 * l[0] + 0.59 * l[1] + 0.11 * l[2];
            const f = bakedLevel(lum, Math.round(V2_BAKED.actor * 3)) / Math.max(1e-6, lum);
            over(buf, cel.buf, k * sheet.cellW + sheet.anchorX - cel.ox, sheet.anchorY - cel.oy, (c, i) => (cel.emissive?.[i] ? c : relightColor(c, l[0] * f, l[1] * f, l[2] * f)));
          });
        }
        putBuffer(ctx, buf);
      },
    });
  }
}

// ---- environment --------------------------------------------------------------------------------------------------

const texSizes = new Map<string, { w: number; h: number }>();
if (can) {
  const files = [...pack.env.values()].flatMap((env) => Object.values(env.textures).map((t) => t.file));
  const sizes = await Promise.all(files.map(pngSize));
  files.forEach((f, i) => sizes[i] && texSizes.set(f, sizes[i]!));
}

for (const [dungeon, env] of pack.env) {
  // read through the same call the renderer uses, laid over an empty legacy record
  const legacy: Record<string, FpTexture> = Object.fromEntries(Object.keys(env.textures).map((id) => [id, { id, buf: new PixelBuffer(1, 1) }]));
  const envFiles = Object.values(env.textures).flatMap((t) => [t.file, ...(t.emit ? [t.emit] : [])]);
  for (const [id, def] of Object.entries(env.textures)) {
    const size = texSizes.get(def.file);
    if (!size) continue;
    // a tile's frames lie in a row: the tile is one frame wide
    const w = Math.round(size.w / Math.max(1, def.frames));
    const h = size.h;
    add(envFiles, {
      id: `tex_${dungeon}_${id}`,
      w: w * 3 + 8,
      h: h * 2,
      scale: 2,
      label: `${w}×${h}${def.emit ? ' · emit' : ''}${def.frames > 1 ? ` · ${def.frames} frames` : ''} · alone, and tiled 2×2`,
      draw(ctx) {
        const buf = backing(w * 3 + 8, h * 2);
        const tex = v2Textures(dungeon, legacy)[id];
        if (tex?.authored) {
          over(buf, tex.buf, 0, 0);
          // emissive texels ringed under the single tile
          if (tex.emissive) over(buf, tex.buf, 0, h, (c, i) => (tex.emissive![i] ? PAL.gold[7]! : c));
          for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) over(buf, tex.buf, w + 8 + dx * w, dy * h);
        }
        putBuffer(ctx, buf);
      },
    });
  }
  for (const [id, def] of Object.entries(env.props)) {
    add([def.file, ...(def.emit ? [def.emit] : [])], {
      id: `prop_${dungeon}_${id}`,
      w: def.frameW,
      h: def.frameH,
      scale: 3,
      animated: def.frames > 1,
      label: `${(def.frameW / def.pxPerUnit).toFixed(2)}×${(def.frameH / def.pxPerUnit).toFixed(2)} u @ ${def.pxPerUnit} px/u · ${def.frames} f${def.emit ? ' · emit' : ''}${def.lights?.length ? ` · ${def.lights.map((l) => l.kind).join(', ')}` : ''}`,
      draw(ctx, t) {
        const buf = backing(def.frameW, def.frameH);
        const img = v2ImageAny(def.file);
        const cel = img ? cutCel(img, def.emit ? v2MaskAny(def.emit) : undefined, frameAt(def.frames, def.fps, t) * def.frameW, 0, def.frameW, def.frameH) : null;
        if (cel) over(buf, cel.buf, 0, 0);
        // the anchor: where the prop stands, hangs or is mounted
        buf.set(def.anchorX, Math.min(def.frameH - 1, def.anchorY), PAL.teal[7]!);
        putBuffer(ctx, buf);
      },
    });
  }
}

if (can) {
  const list = [...pack.backdrops];
  const sizes = await Promise.all(list.map(([, file]) => pngSize(file)));
  list.forEach(([id, file], i) => sheetEntry(`backdrop_${id}`, file, sizes[i], 'backdrop', 1));
}

// ---- view models and effects --------------------------------------------------------------------------------------

for (const [id, def] of pack.viewmodels) {
  const files = [def.file, ...(def.emit ? [def.emit] : [])];
  for (const [name, clip] of Object.entries(def.clips)) {
    add(files, {
      id: `view_${id}_${name}`,
      w: def.frameW,
      h: def.frameH,
      scale: 2,
      animated: true,
      label: `${def.hand} hand · ${def.corner} · ${clip.frames} f @ ${clip.fps} fps${clip.impactFrame !== undefined ? ` · impact ${clip.impactFrame}` : ''}`,
      draw(ctx, t) {
        const buf = backing(def.frameW, def.frameH);
        const img = v2ImageAny(def.file);
        const cel = img ? cutCel(img, def.emit ? v2MaskAny(def.emit) : undefined, clipFrame(clip, t) * def.frameW, clip.row * def.frameH, def.frameW, def.frameH) : null;
        if (cel) over(buf, cel.buf, 0, 0);
        for (const l of def.lights) buf.set(l.x, l.y, PAL.teal[7]!);
        putBuffer(ctx, buf);
      },
    });
  }
}

for (const [id, def] of pack.fx) {
  add([def.file, ...(def.emit ? [def.emit] : [])], {
    id: `fx_${id}`,
    w: def.frameW,
    h: def.frameH,
    scale: def.frameW > 320 ? 1 : 2,
    animated: true,
    label: `${def.space} · ${def.blend}${def.emissive ? ' · emissive' : ''} · ${def.frames} f @ ${def.fps} fps${def.replaces.length ? ` · replaces ${def.replaces.join(', ')}` : ''}${def.gore ? ' · gore' : ''}`,
    draw(ctx, t) {
      const buf = backing(def.frameW, def.frameH, 16);
      const cel = v2FxCel(id, frameAt(def.frames, def.fps, t));
      if (cel) over(buf, cel.buf, 0, 0);
      putBuffer(ctx, buf);
    },
  });
}

export const galleryEntries: GalleryEntry[] = entries;
/** The page moved on: let go of every decoded sheet no entry shows. */
export const galleryEvict = evictGalleryFiles;
