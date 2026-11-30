// From decoded sheets to what the renderer draws (ADR 0036): actor cels as billboards, props resampled for their
// distance, textures, view-model cels, effect cels, backdrops. Everything is cut once and cached like the
// procedural art caches its cels (a composed frame must not pay for v2: a cel lookup is a Map read), and every
// answer is `undefined` when the set is legacy or the pixels are not there — the caller then draws the legacy art.
//
// DOM-free: it only reads the store.

import { PixelBuffer } from '../pixel/buffer';
import { FP_FOCAL, RANK_DIST, TEX, type FpSprite, type FpSpriteLight, type FpTexture } from '../fp/types';
import { lightOn, type V2PoseFrame } from './clips';
import { V2_ACTOR_LIGHT, V2_BAKED } from './lighting';
import { requestV2Files } from './resident';
import { artEpoch, onArtChange, rejectV2Sheet, v2Active, v2Failed, v2Image, v2ImageAny, v2Mask, v2Pack, type V2Mask } from './store';
import { V2_PART_ALIAS, V2_PART_COLORS, type V2ActorDef, type V2Clip, type V2FxDef, type V2PropDef, type V2Rank, type V2TextureDef, type V2ViewModelDef } from './types';

const EMPTY = new PixelBuffer(1, 1);

/** A rectangle of a sheet as its own buffer with its emissive mask (store.ts V2Mask: 1 byte per pixel); null when it lies outside the sheet. */
export function cutCel(sheet: PixelBuffer, emit: V2Mask | undefined, x: number, y: number, w: number, h: number): { buf: PixelBuffer; emissive?: Uint8Array } | null {
  if (x < 0 || y < 0 || x + w > sheet.w || y + h > sheet.h) return null;
  const buf = new PixelBuffer(w, h);
  const sameSize = emit !== undefined && emit.w === sheet.w && emit.h === sheet.h;
  let em: Uint8Array | undefined;
  for (let yy = 0; yy < h; yy++) {
    const so = (y + yy) * sheet.w + x;
    for (let xx = 0; xx < w; xx++) {
      const c = sheet.data[so + xx]!;
      if (c >>> 24 === 0) continue;
      buf.data[yy * w + xx] = c;
      if (sameSize && emit!.data[so + xx] !== 0) (em ??= new Uint8Array(w * h))[yy * w + xx] = 1;
    }
  }
  return em ? { buf, emissive: em } : { buf };
}

/** Bounding box of the opaque pixels, or null when there are none. */
export function opaqueBox(buf: PixelBuffer): { x: number; y: number; w: number; h: number } | null {
  let x0 = buf.w;
  let y0 = buf.h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < buf.h; y++) {
    for (let x = 0; x < buf.w; x++) {
      if (buf.data[y * buf.w + x]! >>> 24 === 0) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Nearest-neighbour resample of a cel and its mask by `s` (pixel centres; 1 returns the cel itself). */
export function resampleCel(buf: PixelBuffer, emissive: Uint8Array | undefined, s: number): { buf: PixelBuffer; emissive?: Uint8Array } {
  if (Math.abs(s - 1) < 1e-3) return emissive ? { buf, emissive } : { buf };
  const w = Math.max(1, Math.round(buf.w * s));
  const h = Math.max(1, Math.round(buf.h * s));
  const out = new PixelBuffer(w, h);
  let em: Uint8Array | undefined;
  for (let y = 0; y < h; y++) {
    const sy = Math.min(buf.h - 1, Math.floor(((y + 0.5) * buf.h) / h));
    for (let x = 0; x < w; x++) {
      const si = sy * buf.w + Math.min(buf.w - 1, Math.floor(((x + 0.5) * buf.w) / w));
      const c = buf.data[si]!;
      if (c >>> 24 === 0) continue;
      out.data[y * w + x] = c;
      if (emissive && emissive[si]) (em ??= new Uint8Array(w * h))[y * w + x] = 1;
    }
  }
  return em ? { buf: out, emissive: em } : { buf: out };
}

// ---- caches (dropped whenever the art changes) --------------------------------------------------------------------

class Lru<T> {
  private map = new Map<string, T>();
  constructor(private readonly limit: number) {}
  get(key: string, make: () => T): T {
    let v = this.map.get(key);
    if (v === undefined) {
      v = make();
      this.map.set(key, v);
      if (this.map.size > this.limit) this.map.delete(this.map.keys().next().value!);
    }
    return v;
  }
  clear(): void {
    this.map.clear();
  }
}

// ---- sheets are checked against their JSON when they are first asked for ------------------------------------------
//
// `scripts/assets/check.py` guards the shipped pack; the runtime does not trust it. A decoded sheet that cannot
// deliver what its JSON promises — a texture the map builder would throw on, a clip row that runs off the image —
// makes its ONE asset unusable as a whole: it is drawn by the legacy art (never half v2, half legacy, and never
// an exception in a frame), and the reason is reported (`v2Status().problems`). Checked once per art change.

const sheetOk = new Map<string, boolean>();

function checked(path: string, why: () => string | null, key = path): boolean {
  let ok = sheetOk.get(key);
  if (ok === undefined) {
    const reason = why();
    ok = reason === null;
    if (reason !== null) rejectV2Sheet(path, reason);
    sheetOk.set(key, ok);
  }
  return ok;
}

/** Why a grid of clips does not fit a sheet (null: it fits). */
export function clipsFit(img: { w: number; h: number }, cellW: number, cellH: number, clips: Readonly<Record<string, V2Clip>>): string | null {
  for (const [name, c] of Object.entries(clips)) {
    if (c.frames * cellW > img.w || (c.row + 1) * cellH > img.h) return `clip "${name}" (row ${c.row}, ${c.frames} × ${cellW}×${cellH}) runs off the ${img.w}×${img.h} sheet`;
  }
  return null;
}

/**
 * Why a decoded tile cannot be a texture of the first-person map (null: it can). Walls are `TEX` wide and a whole
 * number of `TEX` tall; floors and ceilings (`flat`) are exactly `TEX × TEX` — what fp/core `buildFpMap` insists on.
 */
export function tileProblem(w: number, h: number, flat: boolean): string | null {
  if (w === TEX && h >= TEX && h % TEX === 0 && (!flat || h === TEX)) return null;
  return `texture is ${w}×${h}; a ${flat ? 'floor / ceiling' : 'wall'} must be ${TEX}×${flat ? TEX : `n·${TEX}`}`;
}

const actorCels = new Lru<FpSprite | null>(4096);
const actorPoses = new Lru<FpSprite>(1024);
const propCels = new Lru<FpSprite | null>(768);
const textures = new Lru<FpTexture | null>(256);
const viewCels = new Lru<V2ViewCel | null>(512);
const fxCels = new Lru<FpSprite | null>(1024);
onArtChange(() => {
  actorCels.clear();
  actorPoses.clear();
  propCels.clear();
  textures.clear();
  viewCels.clear();
  fxCels.clear();
  sheetOk.clear();
});

// ---- actors -------------------------------------------------------------------------------------------------------

/** The actor of a creature, if the pack has one and the set is v2 (its sheets may still be undecoded: ask per rank). */
export function v2ActorDef(id: string | undefined): V2ActorDef | undefined {
  return v2Active() && id !== undefined ? v2Pack().actors.get(id) : undefined;
}

/**
 * Is this rank of the actor drawable now? Its sheet is decoded and holds every clip of the actor (a sheet too
 * small for one of its rows is no sheet: the rank is legacy as a whole, sprite, timing and anchors together).
 */
export function v2ActorReady(id: string | undefined, rank: V2Rank): boolean {
  return v2ActorDrawRank(id, rank) !== undefined;
}

/** Is this rank's OWN sheet decoded and whole? */
function ownRankReady(def: V2ActorDef, rank: V2Rank): boolean {
  const sheet = def.ranks[rank];
  const img = sheet ? v2Image(sheet.file) : undefined;
  return !!sheet && !!img && checked(sheet.file, () => clipsFit(img, sheet.cellW, sheet.cellH, def.clips));
}

/** Nearest first, the sharper of two equally near (ranks 0..3). */
const NEAREST: readonly (readonly V2Rank[])[] = [
  [1, 2, 3],
  [0, 2, 3],
  [1, 3, 0],
  [2, 1, 0],
];

/**
 * The rank whose sheet draws this rank of the actor now, or undefined (legacy). Its own when decoded (a sheet
 * that is not whole is no sheet: legacy). A sheet of the pack not decoded YET is asked for (resident.ts:
 * decoded on demand) and meanwhile the nearest decoded rank of the same creature stands in — the same figure,
 * clips and anchors, drawn at its own pixels per unit, so the world size is the same and only the detail
 * sharpens when the sheet arrives (`ask`: a cel is being drawn — only then is the sheet asked for). A sheet that
 * failed to load is legacy.
 */
export function v2ActorDrawRank(id: string | undefined, rank: V2Rank, ask = false): V2Rank | undefined {
  const def = v2ActorDef(id);
  const sheet = def?.ranks[rank];
  if (!def || !sheet) return undefined;
  if (v2Image(sheet.file)) return ownRankReady(def, rank) ? rank : undefined;
  if (v2Failed(sheet.file) !== undefined) return undefined;
  // (only a DRAW asks: what the timeline and the warm-up merely query must not decode a dungeon's roster)
  if (ask) requestV2Files([sheet.file, sheet.emit, sheet.parts]);
  for (const r of NEAREST[rank]!) if (ownRankReady(def, r)) return r;
  return undefined;
}

/** The pack files of a rank of an actor (sheet, emissive and part masks). */
export function v2ActorRankFiles(id: string, rank: V2Rank): string[] {
  const sheet = v2Pack().actors.get(id)?.ranks[rank];
  return sheet ? [sheet.file, sheet.emit, sheet.parts].filter((f): f is string => !!f) : [];
}

/** Is any rank of the actor drawable now? */
export function v2ActorActive(id: string | undefined): boolean {
  return v2ActorDef(id) !== undefined && ([0, 1, 2, 3] as const).some((r) => v2ActorReady(id, r));
}

/** Is every rank of the actor drawable now? (Then an answer about the creature holds whatever rank it stands in.) */
export function v2ActorWhole(id: string | undefined): boolean {
  return v2ActorDef(id) !== undefined && ([0, 1, 2, 3] as const).every((r) => v2ActorReady(id, r));
}

/**
 * One cel of an actor: trimmed to its pixels, origin between the feet, authored for its rank's distance (or the
 * sheet's own `dist`: a size-2 boss at 2.0). Null
 * when the rank has no sheet, it is not decoded, or the cel lies outside it.
 */
export function v2ActorCel(id: string, asked: V2Rank, clip: string, frame: number): FpSprite | null {
  // (a rank not decoded yet is drawn with the nearest decoded rank: v2ActorDrawRank)
  const rank = v2ActorDrawRank(id, asked, true);
  if (rank === undefined) return null;
  return actorCels.get(`${id}|${rank}|${clip}|${frame}`, () => {
    const def = v2ActorDef(id);
    const sheet = def?.ranks[rank];
    const row = def?.clips[clip];
    const img = sheet ? v2Image(sheet.file) : undefined;
    if (!def || !sheet || !row || !img) return null;
    const cel = cutCel(img, sheet.emit ? v2Mask(sheet.emit) : undefined, frame * sheet.cellW, row.row * sheet.cellH, sheet.cellW, sheet.cellH);
    if (!cel) return null;
    const pxPerUnit = FP_FOCAL / (sheet.dist ?? RANK_DIST[rank]);
    const box = opaqueBox(cel.buf);
    if (!box) return { buf: EMPTY, ox: 0, oy: 0, pxPerUnit };
    const buf = cel.buf.crop(box.x, box.y, box.w, box.h);
    const out: FpSprite = { buf, ox: sheet.anchorX - box.x, oy: sheet.anchorY - box.y, pxPerUnit, baked: V2_BAKED.actor };
    if (cel.emissive) {
      const em = new Uint8Array(box.w * box.h);
      for (let y = 0; y < box.h; y++) for (let x = 0; x < box.w; x++) em[y * box.w + x] = cel.emissive[(box.y + y) * sheet.cellW + box.x + x]!;
      out.emissive = em;
      out.glow = true;
    }
    // the body-part mask of this cel, when the rank has one (same size as the sheet, or it is not used)
    const mask = sheet.parts ? v2Image(sheet.parts) : undefined;
    if (mask && mask.w === img.w && mask.h === img.h) {
      const codes = new Uint8Array(box.w * box.h);
      let any = false;
      let bits = 0;
      const x0 = frame * sheet.cellW + box.x;
      const y0 = row.row * sheet.cellH + box.y;
      for (let y = 0; y < box.h; y++) {
        for (let x = 0; x < box.w; x++) {
          const m = mask.data[(y0 + y) * mask.w + x0 + x]!;
          if (m >>> 24 === 0 || buf.data[y * box.w + x]! >>> 24 === 0) continue;
          const code = PART_CODE_OF_COLOR.get(m & 0xffffff);
          if (code !== undefined) {
            codes[y * box.w + x] = code;
            bits |= partBit(code);
            any = true;
          }
        }
      }
      if (any) {
        celParts.set(buf, codes);
        partBits.set(codes, bits);
      }
    }
    return out;
  });
}

// ---- body parts of a cel (assets v2: `<rank>.parts.png`, types.ts V2_PART_COLORS) -------------------------------------

const PART_NAMES = Object.keys(V2_PART_COLORS);
/** mask colour (0xBBGGRR, as a PixelBuffer packs it) → part code (1-based index into the legend) */
const PART_CODE_OF_COLOR = new Map<number, number>(
  PART_NAMES.map((name, i) => {
    const v = parseInt(V2_PART_COLORS[name]!.slice(1), 16);
    return [((v & 255) << 16) | (v & 0xff00) | (v >>> 16), i + 1];
  }),
);
const celParts = new WeakMap<PixelBuffer, Uint8Array>();
/** Which part codes a cel's map holds, one bit per code (set when the map is made; read once for a cropped one). */
const partBits = new WeakMap<Uint8Array, number>();
const partBit = (code: number): number => (code > 0 && code <= 31 ? 1 << (code - 1) : 0);

/**
 * The part codes present in a cel's part map as bits (`1 << (code − 1)`): asked for every severed part of every
 * composed frame, so it is computed once per map, never by scanning it again.
 */
export function v2PartBits(parts: Uint8Array): number {
  let bits = partBits.get(parts);
  if (bits === undefined) {
    bits = 0;
    for (let i = 0; i < parts.length; i++) bits |= partBit(parts[i]!);
    partBits.set(parts, bits);
  }
  return bits;
}

/** Does a part map hold any pixel of this code? (Constant time after its first question.) */
export function v2HasPart(parts: Uint8Array, code: number): boolean {
  if (code > 31) for (let i = 0; i < parts.length; i++) if (parts[i] === code) return true;
  return (v2PartBits(parts) & partBit(code)) !== 0;
}

/** The code a sim body part has in a cel's part map (0: the legend has no such part — the trunk, a core). */
export function v2PartCode(part: string): number {
  return PART_NAMES.indexOf(V2_PART_ALIAS[part] ?? part) + 1;
}

/**
 * Which body part each pixel of an actor cel belongs to (one code per pixel of `sprite.buf`, 0 = the trunk), when
 * the rank's sheet has a part mask and this cel has marked pixels; else undefined. Keyed by the cel's pixels, so a
 * cel moved sideways for a flinch has the same map.
 */
export function v2CelParts(sprite: FpSprite): Uint8Array | undefined {
  return celParts.get(sprite.buf);
}

const glowCentres = new WeakMap<FpSprite, { right: number; up: number } | null>();

/** Where a cel's emissive pixels are, in world units from its origin (their centroid); null when it has none. */
export function emissiveCentre(cel: FpSprite): { right: number; up: number } | null {
  let c = glowCentres.get(cel);
  if (c !== undefined) return c;
  c = null;
  const em = cel.emissive;
  if (em) {
    const w = cel.buf.w;
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (let i = 0; i < em.length; i++) {
      if (!em[i]) continue;
      sx += (i % w) + 0.5;
      sy += Math.floor(i / w) + 0.5;
      n++;
    }
    if (n > 0) c = { right: (sx / n - cel.ox) / cel.pxPerUnit, up: (cel.oy - sy / n) / cel.pxPerUnit };
  }
  glowCentres.set(cel, c);
  return c;
}

/**
 * The lights an actor carries on one cel. A light is the glow of something painted — lit eyes, a lantern — so
 * it FOLLOWS THE EMISSIVE MASK when the rank's sheet has one: on a cel without emissive pixels it is out (eyes
 * shut in a blow, gone dark in death), and an actor's single light sits where the cel's emissive pixels are (the
 * head that rears and lunges takes its glow along) rather than where the JSON put it for the standing figure.
 * Without a mask the light burns where it was authored, on the frames it names, and never on a death row.
 */
function actorLights(def: V2ActorDef, rank: V2Rank, cel: FpSprite, f: V2PoseFrame, sunk: number): FpSpriteLight[] {
  if (def.lights.length === 0) return [];
  const sheet = def.ranks[rank];
  const masked = !!sheet?.emit && v2Mask(sheet.emit) !== undefined;
  const centre = masked ? emissiveCentre(cel) : null;
  if (masked ? !centre : f.clip.startsWith('dying')) return [];
  const out: FpSpriteLight[] = [];
  for (const l of def.lights) {
    if (!lightOn(l.frame, f.frame) || out.length >= V2_ACTOR_LIGHT.max) continue;
    const at = centre && def.lights.length === 1 ? centre : { right: l.x, up: l.y };
    out.push({ right: at.right + f.shift, up: at.up - sunk, color: l.color, radius: l.radius, intensity: V2_ACTOR_LIGHT.intensity, flicker: l.flicker });
  }
  return out;
}

/**
 * The billboard of a pose frame (clips.ts `poseFrame`): the cel, moved sideways for a flinch, sunk under the floor
 * line for the death of a creature without a death row, with the lights the actor carries on that cel.
 */
export function v2ActorSprite(id: string, rank: V2Rank, f: V2PoseFrame): FpSprite | null {
  const cel = v2ActorCel(id, rank, f.clip, f.frame);
  if (!cel) return null;
  const def = v2ActorDef(id)!;
  const shiftPx = Math.round(f.shift * cel.pxPerUnit);
  const sinkPx = f.sink > 0 ? Math.round(f.sink * cel.oy) : 0;
  if (shiftPx === 0 && sinkPx === 0 && def.lights.length === 0) return cel;
  return actorPoses.get(`${id}|${v2ActorDrawRank(id, rank)}|${rank}|${f.clip}|${f.frame}|${shiftPx}|${sinkPx}`, () => {
    // a sinking body's glow goes out with it
    const lights = sinkPx > 0 ? [] : actorLights(def, v2ActorDrawRank(id, rank) ?? rank, cel, f, 0);
    if (shiftPx === 0 && sinkPx === 0 && lights.length === 0) return cel;
    let out: FpSprite = { ...cel, ox: cel.ox - shiftPx };
    if (sinkPx > 0) {
      const keep = cel.oy - sinkPx;
      if (keep <= 0) return { buf: EMPTY, ox: 0, oy: 0, pxPerUnit: cel.pxPerUnit };
      // the rows above the new floor line, standing on it
      const { emissive: _all, ...rest } = out;
      out = { ...rest, buf: cel.buf.crop(0, 0, cel.buf.w, keep), oy: keep };
      if (cel.emissive) out.emissive = cel.emissive.subarray(0, cel.buf.w * keep);
      // the body-part mask goes with the pixels (it is keyed by the buffer): a severed limb stays severed as the
      // body sinks
      const parts = celParts.get(cel.buf);
      if (parts) celParts.set(out.buf, parts.subarray(0, cel.buf.w * keep)); // (its part bits are read once, v2PartBits)
    }
    if (lights.length > 0) out.lights = lights;
    return out;
  });
}

// ---- environment --------------------------------------------------------------------------------------------------

/**
 * The v2 prop of a legacy prop id FOR A DUNGEON, if the set is v2 and its sheet is decoded and whole. `dungeons`
 * are the packs to ask, in order — the dungeon the prop is staged in, then the prop's home biome — and nothing
 * else is ever searched: what a shared prop looks like must not depend on which dungeons happen to be decoded
 * (which ones the player visited this session). Without `dungeons`: the first dungeon of the pack, by name, that
 * HAS the prop — decoded or not.
 */
export function v2PropOf(id: string, dungeons?: readonly (string | undefined)[]): { dungeon: string; def: V2PropDef } | undefined {
  if (!v2Active()) return undefined;
  const env = v2Pack().env;
  let dungeon: string | undefined;
  if (dungeons) dungeon = dungeons.find((d) => d !== undefined && env.get(d)?.props[id] !== undefined);
  else dungeon = [...env.keys()].sort().find((d) => env.get(d)!.props[id] !== undefined);
  const def = dungeon !== undefined ? env.get(dungeon)!.props[id] : undefined;
  const img = def ? v2Image(def.file) : undefined;
  if (dungeon === undefined || !def || !img) return undefined;
  if (!checked(def.file, () => (def.frames * def.frameW > img.w || def.frameH > img.h ? `prop ${id}: ${def.frames} × ${def.frameW}×${def.frameH} runs off the ${img.w}×${img.h} sheet` : null))) return undefined;
  return { dungeon, def };
}

export function v2PropDef(id: string, dungeons?: readonly (string | undefined)[]): V2PropDef | undefined {
  return v2PropOf(id, dungeons)?.def;
}

/** Frame of an animated sheet at a time. */
export function frameAt(frames: number, fps: number, tMs: number): number {
  return frames <= 1 ? 0 : Math.floor((Math.max(0, tMs) * fps) / 1000) % frames;
}

/**
 * A v2 prop as a billboard for `pxPerUnit`, at time `tMs`: its frame resampled nearest-neighbour from the scale
 * it was authored at (cached per dungeon, prop, scale and frame). `dungeons`: see `v2PropOf`. Undefined: draw the
 * legacy prop.
 */
export function v2PropSprite(id: string, pxPerUnit: number, tMs = 0, dungeons?: readonly (string | undefined)[]): FpSprite | undefined {
  const found = v2PropOf(id, dungeons);
  if (!found) return undefined;
  const { def, dungeon } = found;
  const k = Math.round(pxPerUnit * 100) / 100;
  const frame = frameAt(def.frames, def.fps, tMs);
  return (
    propCels.get(`${dungeon}|${id}|${k}|${frame}`, () => {
      const img = v2Image(def.file);
      if (!img) return null;
      const cel = cutCel(img, def.emit ? v2Mask(def.emit) : undefined, frame * def.frameW, 0, def.frameW, def.frameH);
      if (!cel) return null;
      const s = k / def.pxPerUnit;
      const r = resampleCel(cel.buf, cel.emissive, s);
      const out: FpSprite = { buf: r.buf, ox: Math.round(def.anchorX * s), oy: Math.round(def.anchorY * s), pxPerUnit: k, baked: V2_BAKED.prop };
      if (r.emissive) {
        out.emissive = r.emissive;
        out.glow = true;
      }
      return out;
    }) ?? undefined
  );
}

function textureOf(dungeon: string, def: V2TextureDef, flat: boolean): FpTexture | null {
  const img = v2Image(def.file);
  if (!img) return null;
  // animated textures lie in a row: frame 0 is the still, the others play by time (fp/core `compileFpMap`)
  const n = Math.max(1, def.frames);
  const w = Math.floor(img.w / n);
  // a tile the map builder would refuse (and throw on, in every map of the dungeon) is not used at all
  if (!checked(def.file, () => tileProblem(w, img.h, flat), `${def.file}#${flat ? 'flat' : 'wall'}`)) return null;
  const emit = def.emit ? v2Mask(def.emit) : undefined;
  const cel = cutCel(img, emit, 0, 0, w, img.h);
  if (!cel) return null;
  const tex: FpTexture = { id: `v2_${dungeon}_${def.id}`, buf: cel.buf, authored: true };
  if (cel.emissive) tex.emissive = cel.emissive;
  if (n > 1) {
    const frames: { buf: PixelBuffer; emissive?: Uint8Array }[] = [cel];
    for (let k = 1; k < n; k++) {
      const f = cutCel(img, emit, k * w, 0, w, img.h);
      if (f) frames.push(f);
    }
    // (a sheet too narrow for its frame count was already refused above: w would not be a tile's width)
    if (frames.length === n) {
      tex.frames = frames;
      tex.fps = def.fps;
    }
  }
  // what a painted tile paints as light (a candle in a niche, glass) throws the halo every v2 emissive throws
  if (tex.emissive || tex.frames?.some((f) => f.emissive)) tex.glow = true;
  return tex;
}

/**
 * The v2 texture of a legacy texture id in a dungeon, if the set is v2, it is decoded, and its size is one the
 * map takes (`tileProblem`: `flat` = it is used as a floor or ceiling). Undefined: the legacy texture.
 */
export function v2Texture(dungeon: string, id: string, flat = false): FpTexture | undefined {
  if (!v2Active()) return undefined;
  const def = v2Pack().env.get(dungeon)?.textures[id];
  if (!def) return undefined;
  return textures.get(`${dungeon}|${id}|${flat ? 1 : 0}`, () => textureOf(dungeon, def, flat)) ?? undefined;
}

const merged = new WeakMap<object, { epoch: number; out: object }>();

/**
 * A legacy texture set with every texture the pack has for that dungeon laid over its namesake — each on its own:
 * one the map could not take (wrong size) stays legacy, the others are replaced. `flat` says which ids are floors
 * and ceilings. Returns the legacy record itself when nothing is replaced; the merged record is made once per art
 * change.
 */
export function v2Textures<T extends Record<string, FpTexture>>(dungeon: string, legacy: T, flat: (id: string) => boolean = () => false): T {
  if (!v2Active() || !v2Pack().env.has(dungeon)) return legacy;
  const hit = merged.get(legacy);
  if (hit && hit.epoch === artEpoch()) return hit.out as T;
  let out: Record<string, FpTexture> | undefined;
  for (const id of Object.keys(legacy)) {
    const t = v2Texture(dungeon, id, flat(id));
    if (!t) continue;
    out ??= { ...legacy };
    out[id] = t;
  }
  merged.set(legacy, { epoch: artEpoch(), out: out ?? legacy });
  return (out ?? legacy) as T;
}

/** The backdrop (vista, sky, matte) of an id, or of a dungeon's `env.json`, if the set is v2 and it is decoded. */
export function v2Backdrop(id: string): PixelBuffer | undefined {
  if (!v2Active()) return undefined;
  const p = v2Pack();
  return v2Image(p.backdrops.get(id) ?? p.env.get(id)?.backdrop);
}

// ---- view models --------------------------------------------------------------------------------------------------

export interface V2ViewCel {
  buf: PixelBuffer;
  emissive?: Uint8Array;
  /** where its left top goes on a frame of the size asked for */
  x: number;
  y: number;
}

/** The view model of an id, if the set is v2 and its sheet is decoded and holds every clip it names. */
export function v2ViewModelDef(id: string | undefined): V2ViewModelDef | undefined {
  if (!v2Active() || id === undefined) return undefined;
  const def = v2Pack().viewmodels.get(id);
  const img = def ? v2Image(def.file) : undefined;
  return def && img && checked(def.file, () => clipsFit(img, def.frameW, def.frameH, def.clips)) ? def : undefined;
}

/** Where a view model's cel hangs on a `w × h` frame (its corner, its offsets). */
export function viewModelOrigin(def: V2ViewModelDef, w: number, h: number): { x: number; y: number } {
  const [v, hz] = def.corner.split('-') as ['top' | 'bottom', 'left' | 'right' | 'center'];
  const x = hz === 'left' ? def.offsetX : hz === 'right' ? w - def.frameW - def.offsetX : Math.round((w - def.frameW) / 2) + def.offsetX;
  const y = v === 'top' ? def.offsetY : h - def.frameH - def.offsetY;
  return { x, y };
}

/** One cel of a view model, placed on a `w × h` frame. Null when it lies outside its sheet. */
export function v2ViewCel(id: string, clip: string, frame: number, w: number, h: number): V2ViewCel | null {
  return viewCels.get(`${id}|${clip}|${frame}|${w}|${h}`, () => {
    const def = v2ViewModelDef(id);
    const row = def?.clips[clip];
    const img = def ? v2Image(def.file) : undefined;
    if (!def || !row || !img) return null;
    const cel = cutCel(img, def.emit ? v2Mask(def.emit) : undefined, frame * def.frameW, row.row * def.frameH, def.frameW, def.frameH);
    if (!cel) return null;
    return { ...cel, ...viewModelOrigin(def, w, h) };
  });
}

// ---- effects ------------------------------------------------------------------------------------------------------

/** Why an effect sheet cannot deliver its frames (rows of `frameW × frameH`, wrapping), or null. */
export function fxSheetProblem(def: V2FxDef, img: { w: number; h: number }): string | null {
  const perRow = Math.floor(img.w / def.frameW);
  if (perRow >= 1 && Math.ceil(def.frames / perRow) * def.frameH <= img.h) return null;
  return `${def.frames} frames of ${def.frameW}×${def.frameH} do not fit the ${img.w}×${img.h} sheet`;
}

function fxUsable(def: V2FxDef | undefined): def is V2FxDef {
  const img = def ? v2Image(def.file) : undefined;
  return !!def && !!img && checked(def.file, () => fxSheetProblem(def, img));
}

/** May this sheet still become usable (it is not decoded yet and did not fail)? */
const fxComing = (def: V2FxDef): boolean => !v2Image(def.file) && v2Failed(def.file) === undefined;

/**
 * The effect sheet of an id, if the set is v2 and its sheet is decoded and holds every frame it names. A sheet
 * not decoded yet is asked for (resident.ts: effects are decoded the first time they are used) and the caller
 * plays the procedural effect meanwhile.
 */
export function v2FxDef(id: string | undefined): V2FxDef | undefined {
  if (!v2Active() || id === undefined) return undefined;
  const def = v2Pack().fx.get(id);
  if (def && fxComing(def)) requestV2Files([def.file, def.emit]);
  return fxUsable(def) ? def : undefined;
}

let replacing: { epoch: number; map: Map<string, V2FxDef> } | undefined;

/**
 * The v2 sheet that plays for a legacy effect id (`"replaces"` in its fx.json) in a space, if the set is v2 and it
 * is decoded. Indexed by space AND id: one legacy id may have a world sheet and a screen sheet (`bleed` is the
 * blood aura on a creature and the dripping border on the hero's own view). Without `space`: the world sheet,
 * else the screen one.
 */
export function v2FxReplacing(legacyId: string, space?: V2FxDef['space']): V2FxDef | undefined {
  if (!v2Active()) return undefined;
  if (!replacing || replacing.epoch !== artEpoch()) {
    const map = new Map<string, V2FxDef>();
    // every sheet that is or may become usable claims its ids (in pack order, as if all were decoded): one not
    // decoded yet is asked for the first time its id is (below), and the procedural effect plays meanwhile
    for (const def of v2Pack().fx.values()) {
      if (!fxUsable(def) && !fxComing(def)) continue;
      for (const r of def.replaces) if (!map.has(`${def.space}|${r}`)) map.set(`${def.space}|${r}`, def);
    }
    replacing = { epoch: artEpoch(), map };
  }
  const def = space ? replacing.map.get(`${space}|${legacyId}`) : (replacing.map.get(`world|${legacyId}`) ?? replacing.map.get(`screen|${legacyId}`));
  if (!def) return undefined;
  if (fxUsable(def)) return def;
  const coming: V2FxDef = def;
  if (fxComing(coming)) requestV2Files([coming.file, coming.emit]);
  return undefined;
}

/** How long an effect sheet plays once (ms). */
export function fxMs(def: V2FxDef): number {
  return Math.round((def.frames * 1000) / def.fps);
}

/** One cel of an effect sheet as a billboard (world space) or a plain cel (screen space: `ox`, `oy` = its anchor). */
export function v2FxCel(id: string, frame: number): FpSprite | null {
  return fxCels.get(`${id}|${frame}`, () => {
    const def = v2FxDef(id);
    const img = def ? v2Image(def.file) : undefined;
    if (!def || !img) return null;
    // frames in a row; a sheet taller than one frame wraps onto further rows
    const perRow = Math.max(1, Math.floor(img.w / def.frameW));
    const cel = cutCel(img, def.emit ? v2Mask(def.emit) : undefined, (frame % perRow) * def.frameW, Math.floor(frame / perRow) * def.frameH, def.frameW, def.frameH);
    if (!cel) return null;
    const out: FpSprite = { buf: cel.buf, ox: def.anchorX, oy: def.anchorY, pxPerUnit: def.pxPerUnit };
    if (def.emissive || def.blend === 'add') {
      // light itself: every pixel unlit, with a halo
      const em = new Uint8Array(cel.buf.w * cel.buf.h);
      for (let i = 0; i < em.length; i++) if (cel.buf.data[i]! >>> 24 !== 0) em[i] = 1;
      out.emissive = em;
      out.glow = true;
    } else if (cel.emissive) {
      out.emissive = cel.emissive;
      out.glow = true;
    }
    return out;
  });
}
