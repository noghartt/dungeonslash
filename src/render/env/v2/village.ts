// The v2 village (ADR 0036): the painted night street of Gravenhold of the pack (`assets/v2/scenes/village`) with
// its eight buildings found PER PIXEL in the pack's mask (`ids.png`, one colour per building: `colors["ids.<id>"]`),
// so the hub's hit areas, focus polygons, nameplates and the gold hover rim follow the painting, whatever it is.
// The picture is a still; its night is made here, on the palette: torches and the forge waver and throw a
// flickering pool, chimney smoke curls, windows gutter, cloud shadow drifts over the sky and the moon, mist creeps
// along the cobbles, the reflections in the puddles shiver, crows cross the roofs.
//
// Without the still or the mask — legacy set, no decoder, a file missing, of another size, or a mask that does not
// hold all eight buildings — `villageV2()` answers undefined and the procedural village is used, whole: art, hit
// areas and layout together (never a v2 picture under the procedural hit boxes).

import { BUILDINGS, type BuildingId } from '../../../data/ids';
import { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { PAL, quantizeKey } from '../../pixel/palette';
import { noise3 } from '../../pixel/prng';
import { paletteIndexLut } from '../../pixel/relight';
import { rejectV2Sheet } from '../../v2/store';
import { requestV2Scenes, v2Scene, v2SceneImage, v2SceneMarks, type V2SceneDef } from '../../v2/scenes';
import { embers } from '../draw';
import { ROOM_H, ROOM_W } from '../stage';
import { curlRect, driftNoise, gutter, stepTables, veil, waverRect, type VeilLayer } from './fx';

/** Back to front: what is drawn in front wins a pixel (the same order as the procedural village). */
export const VILLAGE_ORDER: readonly BuildingId[] = ['chapel', 'scriptorium', 'gate', 'surgeon', 'apothecary', 'market', 'smithy', 'vault'];

export interface VillageV2Building {
  id: BuildingId;
  rect: { x: number; y: number; w: number; h: number };
  polygon: [number, number][];
  door: { x: number; y: number };
  label: { x: number; y: number };
}

export interface VillageV2 {
  buildings: readonly VillageV2Building[];
  hit(x: number, y: number): BuildingId | null;
  /** The frame at `t` (640×360, on the palette): a buffer of its own, reused by the next call. */
  render(t: number, hover?: BuildingId | null): PixelBuffer;
}

const ZONE_SKY = 9;
const ZONE_STREET = 10;
const SKY = { w: 1024, h: 216 } as const;
const FOG = { w: 768, h: 110, y0: 250 } as const;

interface Built extends VillageV2 {
  base: PixelBuffer;
  mask: PixelBuffer;
}

let built: Built | undefined;
let refused: PixelBuffer | undefined;

function build(base: PixelBuffer, mask: PixelBuffer, def: V2SceneDef): Built | string {
  const W = ROOM_W;
  const H = ROOM_H;
  // which building each pixel is (index in VILLAGE_ORDER + 1), from the mask's colours
  const ids = new Uint8Array(W * H);
  const byColor = new Map<number, number>();
  VILLAGE_ORDER.forEach((id, i) => {
    const c = def.colors[`ids.${id}`];
    if (c !== undefined) byColor.set(c, i + 1);
  });
  for (let i = 0; i < ids.length; i++) {
    const c = mask.data[i]!;
    if (c >>> 24 !== 0) ids[i] = byColor.get(c) ?? 0;
  }
  const buildings: VillageV2Building[] = [];
  const rims = new Map<BuildingId, Uint32Array>();
  for (let k = 0; k < VILLAGE_ORDER.length; k++) {
    const id = VILLAGE_ORDER[k]!;
    const idx = k + 1;
    let x0 = W;
    let y0 = H;
    let x1 = -1;
    let y1 = -1;
    const rim: number[] = [];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (ids[y * W + x] !== idx) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1 || ids[y * W + x - 1] !== idx || ids[y * W + x + 1] !== idx || ids[(y - 1) * W + x] !== idx || ids[(y + 1) * W + x] !== idx;
        if (edge) rim.push(y * W + x);
      }
    }
    if (x1 < 0) return `the mask holds no "${id}"`;
    rims.set(id, Uint32Array.from(rim));
    // the silhouette as a polygon: the top of every fourth column, closed along the bottom
    const polygon: [number, number][] = [[x0, y1 + 1]];
    for (let x = x0; x <= x1 + 1; x += 4) {
      const xx = Math.min(x, x1);
      let top = y1;
      for (let y = y0; y <= y1; y++) {
        if (ids[y * W + xx] === idx) {
          top = y;
          break;
        }
      }
      polygon.push([xx, top]);
    }
    polygon.push([x1 + 1, y1 + 1]);
    const door = v2SceneMarks(def, `door.${id}`)[0];
    const label = v2SceneMarks(def, `label.${id}`)[0];
    buildings.push({
      id,
      rect: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 },
      polygon,
      door: door && door.length >= 2 ? { x: door[0]!, y: door[1]! } : { x: Math.round((x0 + x1) / 2), y: y1 },
      label: label && label.length >= 2 ? { x: label[0]!, y: label[1]! } : { x: Math.round((x0 + x1) / 2), y: Math.max(4, y0 - 8) },
    });
  }

  // zones of the veils: the open sky above the roofs (cloud shadow) and the street with the feet of the walls (mist)
  const horizon = Math.max(...buildings.map((b) => b.rect.y + b.rect.h));
  const zone = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (y < SKY.h && ids[i] === 0 && y < horizon - 60) zone[i] = ZONE_SKY;
      else if (y >= FOG.y0) zone[i] = ZONE_STREET;
    }
  }
  const cloudA = driftNoise(SKY.w, SKY.h, 130, 34, 17);
  const cloudB = driftNoise(SKY.w, SKY.h, 70, 20, 29);
  const fogN = driftNoise(FOG.w, FOG.h, 80, 9, 13);
  // the mist lies on the cobbles and thins out up the walls and toward the bottom edge
  const fogBias = Float32Array.from({ length: H }, (_, y) => Math.min(1, Math.abs(y - (horizon + 4)) / 34) * 0.4);
  const skyBias = Float32Array.from({ length: H }, (_, y) => Math.max(0, (y - 110) / 90) * 0.4);

  const torches = v2SceneMarks(def, 'torch');
  const forges = v2SceneMarks(def, 'forge');
  const lamps = v2SceneMarks(def, 'lamp');
  const plumes = v2SceneMarks(def, 'smoke');
  const lights = v2SceneMarks(def, 'lights');
  const puddles = v2SceneMarks(def, 'puddles');
  const out = new PixelBuffer(W, H);
  const steps = stepTables();
  const idxLut = paletteIndexLut();

  /** A fire's pool of light breathing: pixels around it step up the ramp, by an ordered dither whose reach flickers. */
  const pool = (g: PixelBuffer, cx: number, cy: number, r: number, level: number): void => {
    const d = g.data;
    for (let y = Math.max(0, cy - r); y <= Math.min(H - 1, cy + r); y++) {
      for (let x = Math.max(0, cx - r); x <= Math.min(W - 1, cx + r); x++) {
        const k = 1 - Math.hypot(x - cx, (y - cy) * 1.15) / r;
        if (k <= 0 || k * level <= bayer4(x, y)) continue;
        const p = idxLut[quantizeKey(d[y * W + x]!)]!;
        if (p >= 0) d[y * W + x] = steps.up[p]!;
      }
    }
  };

  const crow = (g: PixelBuffer, x: number, y: number, frame: number): void => {
    const INK = PAL.stone[0]!;
    const wings = [
      [-4, -2, -2, -1, 2, -1, 4, -2],
      [-4, 0, -2, -1, 2, -1, 4, 0],
      [-4, 1, -2, 0, 2, 0, 4, 1],
    ][frame % 3]!;
    g.line(x + wings[0]!, y + wings[1]!, x + wings[2]!, y + wings[3]!, INK);
    g.line(x + wings[4]!, y + wings[5]!, x + wings[6]!, y + wings[7]!, INK);
    g.hline(x - 2, x + 2, y - 1, INK);
    g.hline(x - 1, x + 1, y, INK);
  };

  const render = (time: number, hover: BuildingId | null = null): PixelBuffer => {
    const t = Number.isFinite(time) ? Math.max(0, time) : 0;
    const g = out;
    g.data.set(base.data);
    // cloud shadow over the sky and the moon
    const clouds: VeilLayer[] = [
      { noise: cloudA, w: SKY.w, h: SKY.h, shift: t * 0.007, y0: 0, weight: 0.6 },
      { noise: cloudB, w: SKY.w, h: SKY.h, shift: t * 0.0034 + 500, y0: 0, weight: 0.4 },
    ];
    veil(g, zone, ZONE_SKY, [0, SKY.h], clouds, 0.52, 0.68, steps.down, steps.downRed, { bias: skyBias, soft: 0.16 });
    // chimney smoke curls upward
    plumes.forEach((r, i) => curlRect(g, base, r[0]!, r[1]!, r[2] ?? 12, r[3] ?? 24, t, i * 2.1, 2, 2400 + i * 500));
    // windows gutter; the hovered building's burn brighter
    gutter(g, lights, t, 11, 0.05);
    // fires: the flames waver, their pools breathe
    torches.forEach((r, i) => {
      waverRect(g, base, r[0]!, r[1]!, r[2] ?? 9, r[3] ?? 14, t, 31 + i, 1.6, 100);
      const lv = 0.25 + noise3(Math.floor(t / 110), i, 77) * 0.5;
      pool(g, r[0]! + ((r[2] ?? 9) >> 1), r[1]! + (r[3] ?? 14), 26, lv);
    });
    lamps.forEach((r, i) => waverRect(g, base, r[0]!, r[1]!, r[2] ?? 5, r[3] ?? 6, t, 51 + i, 0.8, 160));
    forges.forEach((r, i) => {
      const w = r[2] ?? 30;
      const h = r[3] ?? 30;
      waverRect(g, base, r[0]!, r[1]!, w, h, t, 71 + i, 2.2, 90);
      const lv = 0.3 + noise3(Math.floor(t / 90), i, 79) * 0.6;
      pool(g, r[0]! + (w >> 1), r[1]! + h + 6, Math.round(w * 1.3), lv);
      embers(g, r[0]! + (w >> 1), r[1]! + h - 6, t, i + 3, 9, h + 6);
    });
    // the puddles' reflections shiver: rows slip sideways by a pixel
    for (const r of puddles) {
      const [px, py, pw, ph] = [r[0]!, r[1]!, r[2] ?? 0, r[3] ?? 0];
      // clipped to the frame: the rows and columns walked are the rect's intersection with it, never its raw size
      const xa = Math.max(0, px);
      const xb = Math.min(W, px + pw);
      for (let y = Math.max(0, py); y < Math.min(H, py + ph); y++) {
        const dx = Math.round(Math.sin(y * 1.7 + t / 380) * 0.9 + Math.sin(y * 0.6 - t / 610) * 0.6);
        if (dx === 0) continue;
        for (let xx = xa; xx < xb; xx++) {
          const sx = Math.max(xa, Math.min(xb - 1, xx - dx));
          g.data[y * W + xx] = base.data[y * W + sx]!;
        }
      }
    }
    // mist along the cobbles and the feet of the walls
    veil(g, zone, ZONE_STREET, [FOG.y0, FOG.y0 + FOG.h], [{ noise: fogN, w: FOG.w, h: FOG.h, shift: t * 0.0052, y0: FOG.y0, weight: 1 }], 0.5, 0.72, steps.upCool, steps.upCool, { bias: fogBias, soft: 0.12 });
    // crows crossing above the roofs
    const f = Math.floor(t / 125);
    for (let i = 0; i < 4; i++) {
      const period = 19000 + i * 3100;
      const k = ((t + i * 4700) % period) / period;
      crow(g, Math.round(-20 + k * 700), Math.round(26 + i * 13 + Math.sin(k * 11 + i) * 8), f + i);
    }
    if (hover) {
      const b = buildings.find((it) => it.id === hover);
      const idx = VILLAGE_ORDER.indexOf(hover) + 1;
      if (b) {
        // its windows and fires burn brighter …
        const d = g.data;
        const { x: bx, y: by, w: bw, h: bh } = b.rect;
        for (let y = by; y < by + bh; y++) {
          for (let x = bx; x < bx + bw; x++) {
            const i = y * W + x;
            if (ids[i] !== idx) continue;
            const p = idxLut[quantizeKey(d[i]!)]!;
            if (p >= 0) d[i] = steps.upWarm[p]!;
          }
        }
        // … and a gold rim runs round its silhouette
        const rim = rims.get(hover);
        if (rim) for (const i of rim) d[i] = PAL.gold[4]!;
      }
    }
    return g;
  };

  return {
    base,
    mask,
    buildings,
    hit(x, y) {
      x = Math.floor(x);
      y = Math.floor(y);
      if (x < 0 || y < 0 || x >= W || y >= H) return null;
      const i = ids[y * W + x]!;
      return i ? VILLAGE_ORDER[i - 1]! : null;
    },
    render,
  };
}

/** The v2 village, while the set is v2 and its still and mask are decoded and whole; else undefined (legacy). */
export function villageV2(): VillageV2 | undefined {
  requestV2Scenes(['village']);
  const base = v2SceneImage('village', 'base', ROOM_W, ROOM_H);
  const mask = v2SceneImage('village', 'ids', ROOM_W, ROOM_H);
  const def = v2Scene('village');
  if (!base || !mask || !def) return undefined;
  if (built && built.base === base && built.mask === mask) return built;
  if (refused === mask) return undefined;
  const made = build(base, mask, def);
  if (typeof made === 'string') {
    // a mask that cannot name every building: the whole village stays procedural, and the debug hook says why
    refused = mask;
    rejectV2Sheet(def.images['ids']!, made);
    return undefined;
  }
  return (built = made);
}

/** Are all the buildings the sim knows in the order the mask is read by? (a unit test keeps them equal) */
export const VILLAGE_ORDER_COMPLETE = BUILDINGS.every((b) => VILLAGE_ORDER.includes(b)) && VILLAGE_ORDER.length === BUILDINGS.length;
