// From decoded sheets to what the renderer draws (ADR 0036): actor cels as billboards, props resampled for their
// distance, textures, view-model cels, effect cels, backdrops. Everything is cut once and cached like the
// procedural art caches its cels (a composed frame must not pay for v2: a cel lookup is a Map read), and every
// answer is `undefined` when the set is legacy or the pixels are not there — the caller then draws the legacy art.
//
// DOM-free: it only reads the store.

import { PixelBuffer } from '../pixel/buffer';
import { FP_FOCAL, RANK_DIST, type FpSprite, type FpSpriteLight, type FpTexture } from '../fp/types';
import { lightOn, type V2PoseFrame } from './clips';
import { V2_ACTOR_LIGHT, V2_BAKED } from './lighting';
import { artEpoch, onArtChange, v2Active, v2Image, v2ImageAny, v2Pack } from './store';
import type { V2ActorDef, V2FxDef, V2PropDef, V2Rank, V2TextureDef, V2ViewModelDef } from './types';

const EMPTY = new PixelBuffer(1, 1);

/** A rectangle of a sheet as its own buffer with its emissive mask; null when it lies outside the sheet. */
export function cutCel(sheet: PixelBuffer, emit: PixelBuffer | undefined, x: number, y: number, w: number, h: number): { buf: PixelBuffer; emissive?: Uint8Array } | null {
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
      if (sameSize && emit!.data[so + xx]! >>> 24 !== 0) (em ??= new Uint8Array(w * h))[yy * w + xx] = 1;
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
});

// ---- actors -------------------------------------------------------------------------------------------------------

/** The actor of a creature, if the pack has one and the set is v2 (its sheets may still be undecoded: ask per rank). */
export function v2ActorDef(id: string | undefined): V2ActorDef | undefined {
  return v2Active() && id !== undefined ? v2Pack().actors.get(id) : undefined;
}

/** Is this rank of the actor drawable now? */
export function v2ActorReady(id: string | undefined, rank: V2Rank): boolean {
  const sheet = v2ActorDef(id)?.ranks[rank];
  return !!sheet && v2Image(sheet.file) !== undefined;
}

/** Is any rank of the actor drawable now? (Clip timings and sizes are then the pack's.) */
export function v2ActorActive(id: string | undefined): boolean {
  const def = v2ActorDef(id);
  return !!def && def.ranks.some((s) => !!s && v2Image(s.file) !== undefined);
}

/**
 * One cel of an actor: trimmed to its pixels, origin between the feet, authored for its rank's distance. Null
 * when the rank has no sheet, it is not decoded, or the cel lies outside it.
 */
export function v2ActorCel(id: string, rank: V2Rank, clip: string, frame: number): FpSprite | null {
  return actorCels.get(`${id}|${rank}|${clip}|${frame}`, () => {
    const def = v2ActorDef(id);
    const sheet = def?.ranks[rank];
    const row = def?.clips[clip];
    const img = sheet ? v2Image(sheet.file) : undefined;
    if (!def || !sheet || !row || !img) return null;
    const cel = cutCel(img, sheet.emit ? v2Image(sheet.emit) : undefined, frame * sheet.cellW, row.row * sheet.cellH, sheet.cellW, sheet.cellH);
    if (!cel) return null;
    const pxPerUnit = FP_FOCAL / RANK_DIST[rank];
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
    return out;
  });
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
  const masked = !!sheet?.emit && v2Image(sheet.emit) !== undefined;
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
  return actorPoses.get(`${id}|${rank}|${f.clip}|${f.frame}|${shiftPx}|${sinkPx}`, () => {
    // a sinking body's glow goes out with it
    const lights = sinkPx > 0 ? [] : actorLights(def, rank, cel, f, 0);
    if (shiftPx === 0 && sinkPx === 0 && lights.length === 0) return cel;
    let out: FpSprite = { ...cel, ox: cel.ox - shiftPx };
    if (sinkPx > 0) {
      const keep = cel.oy - sinkPx;
      if (keep <= 0) return { buf: EMPTY, ox: 0, oy: 0, pxPerUnit: cel.pxPerUnit };
      // the rows above the new floor line, standing on it
      const { emissive: _all, ...rest } = out;
      out = { ...rest, buf: cel.buf.crop(0, 0, cel.buf.w, keep), oy: keep };
      if (cel.emissive) out.emissive = cel.emissive.subarray(0, cel.buf.w * keep);
    }
    if (lights.length > 0) out.lights = lights;
    return out;
  });
}

// ---- environment --------------------------------------------------------------------------------------------------

/** The v2 prop of a legacy prop id (the first dungeon of the pack that has it), if the set is v2 and it is decoded. */
export function v2PropDef(id: string): V2PropDef | undefined {
  if (!v2Active()) return undefined;
  for (const env of v2Pack().env.values()) {
    const p = env.props[id];
    if (p && v2Image(p.file)) return p;
  }
  return undefined;
}

/** Frame of an animated sheet at a time. */
export function frameAt(frames: number, fps: number, tMs: number): number {
  return frames <= 1 ? 0 : Math.floor((Math.max(0, tMs) * fps) / 1000) % frames;
}

/**
 * A v2 prop as a billboard for `pxPerUnit`, at time `tMs`: its frame resampled nearest-neighbour from the scale
 * it was authored at (cached per prop, scale and frame). Undefined: draw the legacy prop.
 */
export function v2PropSprite(id: string, pxPerUnit: number, tMs = 0): FpSprite | undefined {
  const def = v2PropDef(id);
  if (!def) return undefined;
  const k = Math.round(pxPerUnit * 100) / 100;
  const frame = frameAt(def.frames, def.fps, tMs);
  return (
    propCels.get(`${id}|${k}|${frame}`, () => {
      const img = v2Image(def.file);
      if (!img) return null;
      const cel = cutCel(img, def.emit ? v2Image(def.emit) : undefined, frame * def.frameW, 0, def.frameW, def.frameH);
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

function textureOf(dungeon: string, def: V2TextureDef, any: boolean): FpTexture | null {
  const img = any ? v2ImageAny(def.file) : v2Image(def.file);
  if (!img) return null;
  // animated textures lie in a row: the first frame is the still (a moving surface is a later pass)
  const w = Math.max(1, Math.floor(img.w / Math.max(1, def.frames)));
  const emit = def.emit ? (any ? v2ImageAny(def.emit) : v2Image(def.emit)) : undefined;
  const cel = cutCel(img, emit, 0, 0, w, img.h);
  if (!cel) return null;
  const tex: FpTexture = { id: `v2_${dungeon}_${def.id}`, buf: cel.buf, authored: true };
  if (cel.emissive) tex.emissive = cel.emissive;
  return tex;
}

/** The v2 texture of a legacy texture id in a dungeon, if the set is v2 and it is decoded. */
export function v2Texture(dungeon: string, id: string): FpTexture | undefined {
  if (!v2Active()) return undefined;
  const def = v2Pack().env.get(dungeon)?.textures[id];
  if (!def) return undefined;
  return textures.get(`${dungeon}|${id}`, () => textureOf(dungeon, def, false)) ?? undefined;
}

const merged = new WeakMap<object, { epoch: number; out: object }>();

/**
 * A legacy texture set with every texture the pack has for that dungeon laid over its namesake. Returns the
 * legacy record itself when nothing is replaced; the merged record is made once per art change.
 */
export function v2Textures<T extends Record<string, FpTexture>>(dungeon: string, legacy: T): T {
  if (!v2Active() || !v2Pack().env.has(dungeon)) return legacy;
  const hit = merged.get(legacy);
  if (hit && hit.epoch === artEpoch()) return hit.out as T;
  let out: Record<string, FpTexture> | undefined;
  for (const id of Object.keys(legacy)) {
    const t = v2Texture(dungeon, id);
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

export function v2ViewModelDef(id: string | undefined): V2ViewModelDef | undefined {
  if (!v2Active() || id === undefined) return undefined;
  const def = v2Pack().viewmodels.get(id);
  return def && v2Image(def.file) ? def : undefined;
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
    const cel = cutCel(img, def.emit ? v2Image(def.emit) : undefined, frame * def.frameW, row.row * def.frameH, def.frameW, def.frameH);
    if (!cel) return null;
    return { ...cel, ...viewModelOrigin(def, w, h) };
  });
}

// ---- effects ------------------------------------------------------------------------------------------------------

export function v2FxDef(id: string | undefined): V2FxDef | undefined {
  if (!v2Active() || id === undefined) return undefined;
  const def = v2Pack().fx.get(id);
  return def && v2Image(def.file) ? def : undefined;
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
    for (const def of v2Pack().fx.values()) {
      if (!v2Image(def.file)) continue;
      for (const r of def.replaces) if (!map.has(`${def.space}|${r}`)) map.set(`${def.space}|${r}`, def);
    }
    replacing = { epoch: artEpoch(), map };
  }
  return space ? replacing.map.get(`${space}|${legacyId}`) : (replacing.map.get(`world|${legacyId}`) ?? replacing.map.get(`screen|${legacyId}`));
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
    const cel = cutCel(img, def.emit ? v2Image(def.emit) : undefined, (frame % perRow) * def.frameW, Math.floor(frame / perRow) * def.frameH, def.frameW, def.frameH);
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
