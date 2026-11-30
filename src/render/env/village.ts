// The village of Gravenhold at night under the blood moon (GDD §10, ART_DIRECTION.md §10 "Village / exteriors"):
// a gothic hamlet whose eight service buildings are distinct, clickable silhouettes:
//
//   back row:  chapel (Chapel of Ash, the tall spire) · scriptorium (the candlelit tower)
//   front row: gate (Gravedigger's Gate) · surgeon (Surgeon's Hall, glass dome) · apothecary (timber, bottle bay)
//              market (The Pale Market, arcade + awnings) · smithy (Iron & Ichor, forge chimney) · vault (fortress)
//
// Sky ramp violet[0]→[2] with sparse bone stars, the blood moon (blood[5–7], blood[2] halo, a soft blood tint on the
// roofs), far hills with the Crimson Cathedral and a gallows, lit windows (emissive gold, warm pools below), door
// torches, chimney smoke, crows, ground fog, parallax (`camX`). Hover: 1 px gold[4] rim on the building.
//
//   const v = renderVillage(tMs, { hover });          // 640×360, lit, palette-clamped
//   const id = villageHit(mouseX, mouseY);            // BuildingId | null (per-pixel, front buildings first)
//   villageLayout().buildings                         // rect, polygon, door, label anchor per building

import { PixelBuffer } from '../pixel/buffer';
import { putBuffer, type AnyCtx } from '../pixel/canvas';
import { bayer4, bayer8 } from '../pixel/dither';
import { LIGHT, LightMap, type Light, type RGB } from '../pixel/light';
import { INK, PAL, ramp, type RampName } from '../pixel/palette';
import { quantize } from '../pixel/post';
import { fbm2, noise3, prng, valueNoise2 } from '../pixel/prng';
import { osc, stepTime } from '../pixel/rig';
import type { BuildingId } from '../../data/ids';
import { drawFlame, embers, halo, pointedArch, roundArch } from './draw';
import { ROOM_H, ROOM_W } from './stage';
import { villageV2, type VillageV2 } from './v2/village';

const S = PAL.stone;
const B = PAL.bone;
const R = PAL.rust;
const G = PAL.gold;
const T = PAL.teal;
const ST = PAL.steel;
const BL = PAL.blood;
const V = PAL.violet;
const SK = PAL.sick;

export interface VillageBuilding {
  id: BuildingId;
  name: string;
  /** bounding box of the visible silhouette */
  rect: { x: number; y: number; w: number; h: number };
  /** silhouette outline (visible part), clockwise from the bottom left; good enough for hit areas and focus rings */
  polygon: [number, number][];
  /** where the hero walks to / the door */
  door: { x: number; y: number };
  /** where a name label can float (above the roof) */
  label: { x: number; y: number };
}

export interface VillageOptions {
  /** the building under the pointer: gold rim + brighter windows */
  hover?: BuildingId | null;
  /** parallax pan in px (-24..24): far layers move less, near layers more */
  camX?: number;
  /** skip lighting (debug) */
  unlit?: boolean;
}

const NAMES: Record<BuildingId, string> = {
  vault: 'The Vault',
  market: 'The Pale Market',
  smithy: 'Iron & Ichor',
  apothecary: 'Apothecary',
  scriptorium: 'Scriptorium',
  chapel: 'Chapel of Ash',
  surgeon: "Surgeon's Hall",
  gate: "Gravedigger's Gate",
};

const STREET = 282;

// ---- building layers -------------------------------------------------------------------------------------------

interface Fixture {
  kind: 'window' | 'torch' | 'lamp' | 'forge' | 'bottles' | 'rose';
  x: number;
  y: number;
  w?: number;
}

interface Layer {
  id: BuildingId | null;
  g: PixelBuffer;
  emissive: Uint8Array;
  fixtures: Fixture[];
  chimneys: { x: number; y: number; heavy?: boolean }[];
  door: { x: number; y: number };
  /** parallax depth: 0 = far, 1 = front */
  depth: number;
}

function newLayer(id: BuildingId | null, depth: number, door = { x: 0, y: STREET }): Layer {
  return { id, g: new PixelBuffer(ROOM_W, ROOM_H), emissive: new Uint8Array(ROOM_W * ROOM_H), fixtures: [], chimneys: [], door, depth };
}

const ashlar = (x: number, y: number, base: number, bw = 14, bh = 7, rampName: RampName = 'stone', seed = 3): number => {
  const row = Math.floor(y / bh);
  const off = (row % 2) * Math.floor(bw / 2);
  const bx = ((x + off) % bw + bw) % bw;
  const by = ((y % bh) + bh) % bh;
  if (bx === 0 || by === 0) return ramp(rampName, base - 1.6);
  return ramp(rampName, base + (noise3(Math.floor((x + off) / bw), row, seed) - 0.5) * 0.9 + (by === 1 ? 0.6 : 0) + (bayer4(x, y) - 0.5) * 0.5);
};

/** Slate roof: courses of tiles, lit left slope, `poly` filled. */
function roof(L: Layer, poly: [number, number][], rampName: RampName = 'stone', base = 3, apexX?: number): void {
  L.g.fillPolygon(poly, (x, y) => {
    const course = y % 4 === 0;
    const tile = ((x + (Math.floor(y / 4) % 2) * 3) % 6) === 0;
    const left = apexX === undefined ? 0 : x < apexX ? 0.8 : -0.5;
    if (course) return ramp(rampName, base - 1.2 + left);
    if (tile) return ramp(rampName, base - 0.6 + left);
    return ramp(rampName, base + left + (valueNoise2(x / 3, y / 3, 9) - 0.5) * 0.6 + (bayer4(x, y) - 0.5) * 0.4);
  });
}

/** A window: lit (emissive warm glass with mullions, a sill, a light) / dark / shuttered. */
function windowAt(L: Layer, x: number, y: number, w: number, h: number, kind: 'lit' | 'dark' | 'shut' = 'lit', top: 'flat' | 'round' | 'pointed' = 'flat'): void {
  const g = L.g;
  for (let yy = y - 1; yy <= y + h; yy++) {
    for (let xx = x - 1; xx <= x + w; xx++) {
      const inShape = (px: number, py: number) => (top === 'flat' ? true : top === 'round' ? roundArch(px, py, x, x + w, y + w / 2) : pointedArch(px, py, x, x + w, y + w * 0.8, 0.62));
      if (yy < y || yy >= y + h || xx < x || xx >= x + w || !inShape(xx, yy)) {
        if (yy >= y - 1 && yy <= y + h && xx >= x - 1 && xx <= x + w && (inShape(xx + 1, yy) || inShape(xx - 1, yy) || inShape(xx, yy + 1) || inShape(xx, yy - 1)) && yy < y + h) g.set(xx, yy, S[1]!);
        continue;
      }
      let c: number;
      if (kind === 'lit') {
        const mull = xx === x + Math.floor(w / 2) || yy === y + Math.floor(h / 2);
        c = mull ? R[1]! : yy > y + h - 3 ? G[5]! : (xx + yy) % 5 === 0 ? G[7]! : G[6]!;
        if (!mull) L.emissive[yy * ROOM_W + xx] = 1;
      } else if (kind === 'shut') c = (xx - x) % 3 === 0 ? R[1]! : R[3]!;
      else c = ramp('stone', 1 + (bayer4(xx, yy) - 0.5) * 0.5);
      g.set(xx, yy, c);
    }
  }
  g.hline(x - 2, x + w + 1, y + h, S[6]!);
  if (kind === 'lit') L.fixtures.push({ kind: 'window', x: x + Math.floor(w / 2), y: y + Math.floor(h / 2), w });
}

function doorAt(L: Layer, x: number, w: number, h: number, kind: 'wood' | 'iron' = 'wood'): void {
  const g = L.g;
  const y0 = STREET - h;
  for (let y = y0; y < STREET; y++) {
    for (let x2 = x; x2 < x + w; x2++) {
      if (!roundArch(x2, y, x, x + w, y0 + w / 2)) continue;
      const plank = (x2 - x) % 4 === 0;
      g.set(x2, y, kind === 'iron' ? ((y - y0) % 6 === 0 ? ST[4]! : plank ? ST[1]! : ST[2]!) : plank ? R[1]! : ramp('rust', 2.4 - (x2 - x) / (w * 2) + (bayer4(x2, y) - 0.5) * 0.4));
    }
  }
  g.set(x + w - 3, STREET - Math.round(h / 2), kind === 'iron' ? ST[6]! : G[3]!);
  g.hline(x - 2, x + w + 1, STREET - 1, S[5]!);
  L.door = { x: x + Math.floor(w / 2), y: STREET };
}

function torchAt(L: Layer, x: number, y: number): void {
  const g = L.g;
  g.line(x, y + 12, x - 3, y + 4, ST[3]!);
  g.fillRect(x - 4, y, 4, 6, (px, py) => (py < y + 2 ? R[1]! : px === x - 4 ? R[4]! : R[3]!));
  L.fixtures.push({ kind: 'torch', x: x - 2, y: y - 1 });
}

function hangingSign(L: Layer, x: number, y: number, draw: (g: PixelBuffer, cx: number, cy: number) => void): void {
  const g = L.g;
  g.hline(x, x + 20, y, ST[3]!);
  g.set(x + 20, y + 1, ST[3]!);
  g.vline(x + 4, y, y + 3, ST[2]!);
  g.vline(x + 16, y, y + 3, ST[2]!);
  g.fillRect(x + 2, y + 4, 17, 12, (px, py) => (px === x + 2 || py === y + 4 ? R[4]! : ramp('rust', 2.6 + (bayer4(px, py) - 0.5) * 0.5)));
  draw(g, x + 10, y + 10);
}

// ---- the eight buildings -----------------------------------------------------------------------------------------

function chapel(): Layer {
  const L = newLayer('chapel', 0.55);
  const g = L.g;
  const base = 214;
  // nave with steep roof
  g.fillRect(214, 140, 86, base - 140, (x, y) => ashlar(x, y, 3.6 - (x - 214) / 100, 12, 6, 'stone', 11));
  roof(L, [
    [208, 142],
    [257, 104],
    [306, 142],
  ], 'stone', 2.8, 257);
  // rose window on the gable end
  const rx = 262;
  const ry = 160;
  for (let y = ry - 12; y <= ry + 12; y++) {
    for (let x = rx - 12; x <= rx + 12; x++) {
      const d = Math.hypot(x - rx, y - ry);
      if (d > 12) continue;
      if (d > 10) g.set(x, y, S[5]!);
      else {
        const a = Math.atan2(y - ry, x - rx);
        const spoke = Math.abs(((a / (Math.PI / 4)) % 1 + 1) % 1 - 0.5) > 0.42;
        g.set(x, y, spoke || Math.abs(d - 4) < 0.8 ? S[1]! : d < 4 ? G[7]! : (Math.floor(a * 4 / Math.PI) + 8) % 2 ? BL[6]! : G[6]!);
        if (!spoke) L.emissive[y * ROOM_W + x] = 1;
      }
    }
  }
  L.fixtures.push({ kind: 'rose', x: rx, y: ry });
  windowAt(L, 226, 176, 7, 18, 'lit', 'pointed');
  windowAt(L, 290, 176, 7, 18, 'lit', 'pointed');
  // the spire: tower with belfry, then a needle
  g.fillRect(224, 70, 30, base - 70, (x, y) => ashlar(x, y, 4.4 - (x - 224) / 30, 10, 6, 'stone', 12));
  // the belfry, lit from within (the bell-ringer's lamp), the bell dark against it
  windowAt(L, 229, 80, 20, 20, 'lit', 'pointed');
  g.fillEllipse(234, 86, 11, 10, (x) => (x < 238 ? G[3]! : G[2]!));
  g.vline(239, 81, 86, S[1]!);
  for (let y = 86; y < 96; y++) for (let x = 234; x < 245; x++) if (g.get(x, y) === G[3] || g.get(x, y) === G[2]) L.emissive[y * ROOM_W + x] = 0;
  windowAt(L, 234, 108, 9, 14, 'lit', 'round');
  g.fillPolygon(
    [
      [220, 72],
      [239, 14],
      [258, 72],
    ],
    (x, y) => ramp('stone', (x < 239 ? 3.4 : 2.2) + (y % 5 === 0 ? -0.8 : 0) + (bayer4(x, y) - 0.5) * 0.4),
  );
  g.vline(239, 4, 14, ST[3]!);
  g.hline(236, 242, 8, ST[3]!);
  for (const [x, y] of [
    [222, 72],
    [255, 72],
  ] as const) g.fillPolygon([[x - 3, y], [x, y - 14], [x + 3, y]], (px) => (px < x ? S[4]! : S[2]!));
  L.door = { x: 262, y: base };
  return L;
}

function scriptorium(): Layer {
  const L = newLayer('scriptorium', 0.55);
  const g = L.g;
  const base = 214;
  // a long study hall and the tall tower
  g.fillRect(376, 150, 98, base - 150, (x, y) => ashlar(x, y, 3.4 - (x - 376) / 140, 12, 6, 'stone', 21));
  roof(L, [
    [372, 152],
    [384, 132],
    [470, 132],
    [478, 152],
  ], 'rust', 2.2, 384);
  for (let x = 388; x < 470; x += 14) windowAt(L, x, 160, 6, 12, (x / 14) % 3 === 1 ? 'dark' : 'lit', 'round');
  g.fillRect(400, 58, 40, base - 58, (x, y) => ashlar(x, y, 4.2 - (x - 400) / 40 * 1.6, 10, 6, 'stone', 22));
  // conical roof with a finial
  g.fillPolygon(
    [
      [394, 60],
      [420, 18],
      [446, 60],
    ],
    (x, y) => ramp('rust', (x < 420 ? 3 : 1.8) + (y % 4 === 0 ? -0.7 : 0) + (bayer4(x, y) - 0.5) * 0.4),
  );
  g.vline(420, 8, 18, G[3]!);
  g.fillEllipse(418, 6, 5, 5, G[3]!);
  // many small candlelit windows up the tower, a great arched window
  windowAt(L, 408, 70, 5, 9, 'lit', 'round');
  windowAt(L, 427, 76, 5, 9, 'lit', 'round');
  windowAt(L, 414, 96, 12, 26, 'lit', 'pointed');
  windowAt(L, 406, 134, 5, 9, 'dark', 'round');
  windowAt(L, 430, 140, 5, 9, 'lit', 'round');
  // a little balcony
  g.fillRect(398, 124, 44, 3, S[5]!);
  for (let x = 399; x < 442; x += 3) g.vline(x, 120, 123, S[3]!);
  L.door = { x: 420, y: base };
  return L;
}

function gate(): Layer {
  const L = newLayer('gate', 1);
  const g = L.g;
  // a gatehouse: crenellated block, a pointed archway with a half-raised portcullis, a corner turret
  const x0 = 6;
  const x1 = 104;
  g.fillRect(x0, 128, x1 - x0, STREET - 128, (x, y) => ashlar(x, y, 4 - (x - x0) / 80, 14, 8, 'stone', 31));
  for (let x = x0; x < x1; x += 10) g.fillRect(x, 120, 6, 8, (px, py) => ashlar(px, py, 4.2, 14, 8, 'stone', 31));
  // turret
  g.fillRect(12, 90, 26, 40, (x, y) => ashlar(x, y, 4.4 - (x - 12) / 26, 10, 6, 'stone', 32));
  g.fillPolygon(
    [
      [8, 92],
      [25, 54],
      [42, 92],
    ],
    (x, y) => ramp('stone', (x < 25 ? 3 : 2) + (y % 4 === 0 ? -0.7 : 0)),
  );
  windowAt(L, 22, 102, 5, 10, 'lit', 'round');
  // the archway: dark road out to the graves, fog, a hanging lantern
  const ax0 = 36;
  const ax1 = 84;
  for (let y = 150; y < STREET; y++) {
    for (let x = ax0 - 5; x < ax1 + 5; x++) {
      const inner = pointedArch(x, y, ax0, ax1, 192, 0.62);
      const outer = pointedArch(x, y, ax0 - 5, ax1 + 5, 192, 0.62);
      if (inner) {
        const far = (y - 170) / (STREET - 170);
        let c = ramp('stone', 0.6 + far * 1.2 + (bayer8(x, y) - 0.5) * 0.6);
        // the far graveyard through the arch: crosses against the violet sky
        if (y < 214 && y > 196) c = (x + y) % 3 ? V[1]! : V[2]!;
        if (y >= 206 && y < 214 && ((x - ax0) % 11 === 3 || ((x - ax0) % 11 > 1 && (x - ax0) % 11 < 6 && y === 208))) c = S[0]!;
        g.set(x, y, c);
      } else if (outer) g.set(x, y, x < (ax0 + ax1) / 2 ? S[6]! : S[3]!);
    }
  }
  // portcullis bars, raised half way
  for (let x = ax0 + 2; x < ax1; x += 5) g.vline(x, 168, 214, ST[3]!);
  for (const y of [182, 198, 214]) g.hline(ax0 + 1, ax1 - 1, y, ST[2]!);
  for (let x = ax0 + 2; x < ax1; x += 5) g.fillRect(x, 214, 1, 3, ST[5]!);
  // hanging lantern in the arch
  g.vline(60, 170, 222, ST[2]!);
  g.fillRect(57, 222, 7, 9, (x, y) => (x === 57 || x === 63 || y === 222 ? ST[3]! : G[6]!));
  for (let y = 223; y < 231; y++) for (let x = 58; x < 63; x++) L.emissive[y * ROOM_W + x] = 1;
  L.fixtures.push({ kind: 'lamp', x: 60, y: 226 });
  torchAt(L, 30, 214);
  torchAt(L, 94, 214);
  // sign: crossed shovels
  hangingSign(L, 86, 140, (gg, cx, cy) => {
    gg.line(cx - 5, cy - 4, cx + 5, cy + 4, B[4]!);
    gg.line(cx + 5, cy - 4, cx - 5, cy + 4, B[4]!);
  });
  L.door = { x: 60, y: STREET };
  return L;
}

function surgeon(): Layer {
  const L = newLayer('surgeon', 1);
  const g = L.g;
  const x0 = 108;
  const x1 = 196;
  g.fillRect(x0, 124, x1 - x0, STREET - 124, (x, y) => ashlar(x, y, 4.6 - (x - x0) / 70, 12, 6, 'stone', 41));
  g.hline(x0 - 3, x1 + 2, 124, S[7]!);
  g.fillRect(x0 - 3, 125, x1 - x0 + 6, 3, S[4]!);
  // the operating theatre's glass dome
  const cx = 152;
  for (let y = 92; y < 124; y++) {
    for (let x = cx - 34; x <= cx + 34; x++) {
      const d = ((x - cx) / 34) ** 2 + ((y - 124) / 32) ** 2;
      if (d > 1) continue;
      const rib = Math.abs(((Math.atan2(124 - y, x - cx) / (Math.PI / 8)) % 1) - 0.5) > 0.42 || (y - 92) % 9 === 0;
      if (rib || d > 0.86) g.set(x, y, ST[3]!);
      else {
        const lit = y > 112 || (x + y) % 7 === 0;
        g.set(x, y, lit ? (y > 116 ? G[5]! : G[4]!) : ramp('teal', 1.4 + (bayer4(x, y) - 0.5) * 0.6));
        if (lit) L.emissive[y * ROOM_W + x] = 1;
      }
    }
  }
  L.fixtures.push({ kind: 'window', x: cx, y: 112, w: 40 });
  g.vline(cx, 84, 92, ST[3]!);
  // tall shuttered and lit windows, three storeys
  for (const [x, y, k] of [
    [118, 140, 'lit'],
    [144, 140, 'shut'],
    [170, 140, 'lit'],
    [118, 186, 'dark'],
    [170, 186, 'lit'],
  ] as const) windowAt(L, x, y, 9, 22, k, 'round');
  doorAt(L, 140, 18, 34, 'wood');
  g.fillRect(136, STREET - 4, 26, 4, S[6]!);
  // a lantern over the door, a sign: a bone saw
  g.fillRect(148, 236, 5, 7, (x, y) => (x === 148 || y === 236 ? ST[3]! : G[6]!));
  for (let y = 237; y < 243; y++) for (let x = 149; x < 153; x++) L.emissive[y * ROOM_W + x] = 1;
  L.fixtures.push({ kind: 'lamp', x: 150, y: 240 });
  hangingSign(L, 176, 214, (gg, sx, sy) => {
    gg.hline(sx - 6, sx + 4, sy - 2, ST[6]!);
    for (let x = sx - 6; x <= sx + 4; x += 2) gg.set(x, sy - 1, ST[4]!);
    gg.fillRect(sx + 4, sy - 4, 3, 5, R[4]!);
  });
  L.chimneys.push({ x: 186, y: 112 });
  g.fillRect(182, 108, 8, 16, (x, y) => ashlar(x, y, 3.6, 6, 4, 'stone', 42));
  return L;
}

function apothecary(): Layer {
  const L = newLayer('apothecary', 1);
  const g = L.g;
  const x0 = 200;
  const x1 = 268;
  // ground floor plaster, overhanging timber upper floor
  g.fillRect(x0 + 3, 206, x1 - x0 - 6, STREET - 206, (x, y) => ramp('bone', 2.6 - (x - x0) / 90 + (valueNoise2(x / 4, y / 4, 3) - 0.5) * 0.6 + (bayer4(x, y) - 0.5) * 0.4));
  g.fillRect(x0 - 2, 150, x1 - x0 + 4, 56, (x, y) => ramp('bone', 3 - (x - x0) / 80 + (valueNoise2(x / 4, y / 4, 4) - 0.5) * 0.6 + (bayer4(x, y) - 0.5) * 0.4));
  // timber framing
  for (const x of [x0 - 2, x0 + 20, x0 + 44, x1]) g.fillRect(x, 150, 3, 56, (px) => (px === x ? R[3]! : R[1]!));
  g.fillRect(x0 - 4, 203, x1 - x0 + 8, 4, (x, y) => (y === 203 ? R[4]! : R[2]!));
  g.fillRect(x0 - 2, 150, x1 - x0 + 4, 3, R[2]!);
  g.line(x0 + 1, 152, x0 + 20, 202, R[2]!);
  g.line(x0 + 47, 202, x1, 152, R[2]!);
  // crooked steep roof with a dormer
  roof(L, [
    [x0 - 8, 152],
    [x0 + 30, 96],
    [x1 + 6, 152],
  ], 'stone', 2.6, x0 + 30);
  g.fillRect(x0 + 24, 118, 16, 16, (x, y) => ramp('bone', 2.6 + (bayer4(x, y) - 0.5) * 0.4));
  g.fillPolygon(
    [
      [x0 + 21, 120],
      [x0 + 32, 108],
      [x0 + 43, 120],
    ],
    (x) => ramp('stone', x < x0 + 32 ? 3 : 2),
  );
  windowAt(L, x0 + 28, 122, 8, 9, 'lit');
  windowAt(L, x0 + 6, 164, 10, 14, 'lit');
  windowAt(L, x0 + 50, 164, 10, 14, 'dark');
  // the bay window full of glowing bottles
  const bx = x0 + 6;
  const by = 220;
  g.fillRect(bx - 2, by - 2, 34, 30, R[2]!);
  for (let y = by; y < by + 26; y++) {
    for (let x = bx; x < bx + 30; x++) {
      const shelf = (y - by) % 9 === 8;
      if (shelf) {
        g.set(x, y, R[3]!);
        continue;
      }
      const slot = Math.floor((x - bx) / 4);
      const row = Math.floor((y - by) / 9);
      const hgt = 4 + ((slot + row) % 3);
      const inBottle = (x - bx) % 4 !== 3 && (y - by) % 9 >= 8 - hgt;
      if (inBottle) {
        const rm: RampName = (['teal', 'sick', 'violet', 'blood'] as const)[(slot * 3 + row) % 4]!;
        g.set(x, y, ramp(rm, (x - bx) % 4 === 0 ? 6 : 5));
        L.emissive[y * ROOM_W + x] = 1;
      } else g.set(x, y, G[4]!);
      if (!inBottle) L.emissive[y * ROOM_W + x] = 1;
    }
  }
  L.fixtures.push({ kind: 'bottles', x: bx + 15, y: by + 13, w: 30 });
  doorAt(L, x0 + 44, 14, 30, 'wood');
  // hanging herbs, the mortar sign
  for (let x = x0 + 4; x < x0 + 38; x += 6) {
    g.vline(x, 206, 210, R[2]!);
    g.fillRect(x - 1, 210, 3, 4, SK[3]!);
  }
  hangingSign(L, x1 - 4, 186, (gg, cx, cy) => {
    gg.fillRect(cx - 4, cy - 1, 9, 5, B[4]!);
    gg.hline(cx - 5, cx + 5, cy - 2, B[5]!);
    gg.line(cx + 1, cy - 2, cx + 5, cy - 6, R[5]!);
  });
  L.chimneys.push({ x: x0 + 56, y: 112 });
  g.fillRect(x0 + 52, 108, 8, 24, (x, y) => ashlar(x, y, 3.4, 6, 4, 'rust', 43));
  return L;
}

function market(): Layer {
  const L = newLayer('market', 1);
  const g = L.g;
  const x0 = 272;
  const x1 = 410;
  g.fillRect(x0, 170, x1 - x0, STREET - 170, (x, y) => ashlar(x, y, 3.8 - (x - x0) / 160, 16, 7, 'stone', 51));
  // hipped roof, a lantern cupola with a scale weathervane
  roof(L, [
    [x0 - 6, 172],
    [x0 + 26, 140],
    [x1 - 26, 140],
    [x1 + 6, 172],
  ], 'rust', 2.4, x0 + 60);
  g.fillRect(330, 120, 22, 20, (x, y) => ashlar(x, y, 4, 6, 5, 'stone', 52));
  windowAt(L, 335, 124, 12, 10, 'lit');
  g.fillPolygon(
    [
      [326, 122],
      [341, 106],
      [356, 122],
    ],
    (x) => ramp('rust', x < 341 ? 3.2 : 2),
  );
  g.vline(341, 92, 106, ST[3]!);
  g.hline(335, 347, 96, ST[3]!);
  g.vline(335, 96, 99, ST[3]!);
  g.vline(347, 96, 99, ST[3]!);
  g.hline(333, 337, 100, ST[4]!);
  g.hline(345, 349, 100, ST[4]!);
  // upper row of small windows
  for (let x = x0 + 10; x < x1 - 8; x += 18) windowAt(L, x, 180, 7, 10, (x / 18) % 4 === 1 ? 'dark' : 'lit', 'round');
  // ground floor: an open arcade, warm inside, stalls
  for (let i = 0; i < 4; i++) {
    const ax = x0 + 8 + i * 32;
    for (let y = 206; y < STREET; y++) {
      for (let x = ax; x < ax + 26; x++) {
        if (!roundArch(x, y, ax, ax + 26, 219)) continue;
        const v = (y - 206) / (STREET - 206);
        const u = (x - ax) / 26;
        // the warm hall beyond: a back wall glow, hanging wares, a counter in front
        const hanging = (x - ax) % 7 === 3 && v > 0.15 && v < 0.15 + ((x - ax) % 3) * 0.08 + 0.12;
        let c: number;
        if (v > 0.62) c = ramp('rust', 3.2 - u + (bayer4(x, y) - 0.5) * 0.5);
        else if (v > 0.56) c = R[5]!;
        else if (hanging) c = R[1]!;
        else c = ramp('gold', 3 + (1 - Math.abs(u - 0.5) * 2) * 1.4 - v * 1.2 + (bayer4(x, y) - 0.5) * 0.8);
        g.set(x, y, c);
        if (v <= 0.56 && !hanging) L.emissive[y * ROOM_W + x] = 1;
      }
    }
    L.fixtures.push({ kind: 'window', x: ax + 13, y: 230, w: 26 });
    // goods on the stall counter
    for (let k = 0; k < 4; k++) g.fillRect(ax + 3 + k * 6, STREET - 16, 4, 4, (['blood', 'bone', 'sick', 'rust'] as const).map((r) => ramp(r, 4))[k]!);
  }
  // striped awnings over the arcade
  for (let x = x0 + 2; x < x1 - 2; x++) {
    for (let y = 199; y < 207 + (x % 6 < 3 ? 1 : 0); y++) g.set(x, y, Math.floor((x - x0) / 6) % 2 ? (y === 199 ? BL[5]! : BL[3]!) : y === 199 ? B[6]! : B[4]!);
  }
  // crates and a barrel by the door
  g.fillRect(x1 - 4, STREET - 14, 14, 14, (x, y) => ramp('rust', 2.8 + ((x + y) % 7 === 0 ? -1 : 0) + (bayer4(x, y) - 0.5) * 0.4));
  g.fillEllipse(x0 - 12, STREET - 16, 12, 16, (x) => ramp('rust', x < x0 - 7 ? 3.6 : 2.4));
  hangingSign(L, x0 + 56, 160, (gg, cx, cy) => {
    gg.hline(cx - 6, cx + 6, cy - 3, G[3]!);
    gg.vline(cx, cy - 5, cy + 4, G[3]!);
    gg.hline(cx - 7, cx - 4, cy + 1, G[4]!);
    gg.hline(cx + 4, cx + 7, cy + 1, G[4]!);
  });
  L.chimneys.push({ x: x0 + 18, y: 140 });
  L.door = { x: x0 + 69, y: STREET };
  return L;
}

function smithy(): Layer {
  const L = newLayer('smithy', 1);
  const g = L.g;
  const x0 = 414;
  const x1 = 500;
  g.fillRect(x0, 196, x1 - x0, STREET - 196, (x, y) => ashlar(x, y, 3.4 - (x - x0) / 120, 18, 9, 'stone', 61));
  roof(L, [
    [x0 - 6, 198],
    [x0 + 18, 178],
    [x1 + 4, 178],
    [x1 + 8, 198],
  ], 'stone', 2.4, x0 + 30);
  // the great chimney
  g.fillRect(466, 112, 22, 70, (x, y) => ashlar(x, y, 3.8 - (x - 466) / 30, 7, 5, 'rust', 62));
  g.fillRect(463, 110, 28, 4, (x) => ramp('stone', x < 474 ? 5 : 3.5));
  L.chimneys.push({ x: 477, y: 108, heavy: true });
  // the open forge: an arch glowing orange, the fire inside, sparks
  const fx0 = 428;
  const fx1 = 468;
  for (let y = 222; y < STREET; y++) {
    for (let x = fx0; x < fx1; x++) {
      if (!roundArch(x, y, fx0, fx1, 240)) continue;
      const d = Math.hypot(x - 448, (y - (STREET - 8)) * 1.4) / 40;
      // the hearth: coals and flame low, the glowing back of the forge, tools hanging dark against it
      const tool = (x - fx0) % 9 === 4 && y < 246;
      let c: number;
      if (tool) c = S[1]!;
      else if (d < 0.22) c = G[7]!;
      else if (d < 0.38) c = G[6]!;
      else if (d < 0.6) c = G[5]!;
      else c = ramp('gold', 4.2 - d * 2 + (bayer4(x, y) - 0.5) * 0.8);
      g.set(x, y, c);
      if (!tool) L.emissive[y * ROOM_W + x] = 1;
    }
  }
  L.fixtures.push({ kind: 'forge', x: 448, y: STREET - 14 });
  // anvil and a quench barrel outside
  g.fillRect(474, STREET - 10, 16, 4, ST[4]!);
  g.hline(472, 492, STREET - 11, ST[6]!);
  g.fillRect(479, STREET - 6, 6, 6, ST[2]!);
  g.line(486, STREET - 14, 494, STREET - 18, R[3]!);
  g.fillRect(492, STREET - 20, 4, 4, ST[3]!);
  g.fillEllipse(420, STREET - 14, 10, 14, (x) => ramp('rust', x < 424 ? 3.4 : 2.2));
  windowAt(L, 418, 204, 6, 8, 'lit');
  hangingSign(L, x1 - 16, 200, (gg, cx, cy) => {
    gg.fillRect(cx - 5, cy - 4, 8, 4, ST[5]!);
    gg.vline(cx - 1, cy, cy + 4, R[4]!);
    gg.set(cx + 5, cy + 3, SK[5]!);
  });
  L.door = { x: 448, y: STREET };
  return L;
}

function vault(): Layer {
  const L = newLayer('vault', 1);
  const g = L.g;
  const x0 = 506;
  const x1 = 634;
  // massive ashlar, a squat round tower at the right
  g.fillRect(x0, 160, x1 - x0, STREET - 160, (x, y) => ashlar(x, y, 4.4 - (x - x0) / 140, 20, 10, 'stone', 71));
  for (let x = x0; x < 600; x += 12) g.fillRect(x, 152, 8, 8, (px, py) => ashlar(px, py, 4.6, 20, 10, 'stone', 71));
  g.fillRect(598, 96, 40, STREET - 96, (x, y) => ashlar(x, y, 4.4 - Math.abs(x - 608) / 14, 10, 8, 'stone', 72));
  g.fillPolygon(
    [
      [594, 98],
      [618, 50],
      [642, 98],
    ],
    (x, y) => ramp('stone', (x < 618 ? 3.4 : 2.2) + (y % 4 === 0 ? -0.6 : 0)),
  );
  windowAt(L, 612, 116, 5, 10, 'lit', 'round');
  for (const x of [610, 622]) {
    windowAt(L, x, 170, 5, 12, 'dark', 'round');
    for (let y = 170; y < 182; y += 3) g.hline(x, x + 4, y, ST[3]!);
  }
  // portico: pediment on two squat columns, the iron door with a great lock
  g.fillPolygon(
    [
      [520, 190],
      [556, 170],
      [592, 190],
    ],
    (x, y) => ramp('stone', (y === 190 ? 6 : x < 556 ? 5 : 3.8) + (bayer4(x, y) - 0.5) * 0.4),
  );
  g.fillRect(520, 190, 72, 5, (x) => ramp('stone', x < 556 ? 5.6 : 4.2));
  for (const cx of [528, 584]) g.fillRect(cx - 5, 195, 10, STREET - 195, (x) => ramp('stone', 6 - Math.abs(x - cx + 2) * 0.5));
  doorAt(L, 542, 28, 64, 'iron');
  torchAt(L, 538, 218);
  torchAt(L, 578, 218);
  g.fillEllipse(549, 232, 14, 14, ST[5]!);
  g.fillEllipse(551, 234, 10, 10, ST[3]!);
  g.fillRect(555, 237, 2, 5, S[0]!);
  // barred windows with one lit
  windowAt(L, 512, 206, 6, 12, 'lit');
  for (let y = 206; y < 218; y += 3) g.hline(512, 517, y, ST[2]!);
  // a gargoyle at the corner, a lamp at the door
  g.fillPolygon(
    [
      [594, 158],
      [584, 150],
      [588, 160],
    ],
    () => S[5]!,
  );
  g.fillRect(526, 226, 5, 7, (x, y) => (x === 526 || y === 226 ? ST[3]! : G[6]!));
  for (let y = 227; y < 233; y++) for (let x = 527; x < 531; x++) L.emissive[y * ROOM_W + x] = 1;
  L.fixtures.push({ kind: 'lamp', x: 528, y: 230 });
  L.door = { x: 556, y: STREET };
  return L;
}

// ---- backdrop layers (not clickable) -----------------------------------------------------------------------------

function sky(g: PixelBuffer, em: Uint8Array): void {
  for (let y = 0; y < 230; y++) {
    for (let x = 0; x < ROOM_W; x++) {
      const t = y / 200;
      const v = t * 2.2 + (bayer8(x, y) - 0.5) * 0.9;
      g.set(x, y, ramp('violet', Math.min(2.4, v)));
    }
  }
  // clouds drifting across, dark bands
  for (let y = 20; y < 160; y++) {
    for (let x = 0; x < ROOM_W; x++) {
      const n = fbm2(x / 70, y / 14, 77, 3);
      if (n > 0.6) g.set(x, y, n > 0.68 ? S[1]! : bayer4(x, y) < 0.5 ? S[1]! : V[1]!);
    }
  }
  const rng = prng(99);
  for (let i = 0; i < 70; i++) {
    const x = rng.int(0, ROOM_W - 1);
    const y = rng.int(0, 150);
    if (g.get(x, y) === S[1]) continue;
    g.set(x, y, rng.chance(0.2) ? B[7]! : B[6]!);
    em[y * ROOM_W + x] = 1;
  }
}

const MOON = { x: 500, y: 58, r: 30 };

function moon(g: PixelBuffer, em: Uint8Array): void {
  const { x: cx, y: cy, r } = MOON;
  for (let y = cy - r - 10; y <= cy + r + 10; y++) {
    for (let x = cx - r - 10; x <= cx + r + 10; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d <= r) {
        const lx = (x - cx + (y - cy)) / r;
        const crater = valueNoise2(x / 6, y / 6, 5) > 0.62;
        g.set(x, y, crater ? BL[4]! : ramp('blood', 6 - lx * 0.9 - d / r * 0.6 + (bayer4(x, y) - 0.5) * 0.6));
        em[y * ROOM_W + x] = 1;
      } else if (d < r + 3) {
        g.set(x, y, BL[2]!);
        em[y * ROOM_W + x] = 1;
      } else if (d < r + 10 && bayer4(x, y) < (1 - (d - r - 3) / 7) * 0.6) {
        g.set(x, y, BL[1]!);
        em[y * ROOM_W + x] = 1;
      }
    }
  }
}

function farHills(g: PixelBuffer, em: Uint8Array): void {
  // rolling hills, the Crimson Cathedral far on the left, a gallows on the right
  for (let x = 0; x < ROOM_W; x++) {
    const h = 196 - fbm2(x / 90, 0.5, 81, 3) * 40 - (x < 140 ? (140 - x) * 0.25 : 0);
    for (let y = Math.round(h); y < 240; y++) g.set(x, y, ramp('stone', 1 + (y - h) / 60 + (bayer4(x, y) - 0.5) * 0.4));
    g.set(x, Math.round(h), V[3]!);
  }
  // the distant cathedral: spires and tiny red windows
  const cx = 70;
  const base = 168;
  g.fillRect(cx - 26, base - 30, 52, 30, S[1]!);
  for (const [sx, top] of [
    [cx - 20, base - 70],
    [cx, base - 92],
    [cx + 20, base - 66],
  ] as const) {
    g.fillRect(sx - 4, top + 14, 9, base - top - 14, S[1]!);
    g.fillPolygon([[sx - 5, top + 15], [sx, top], [sx + 5, top + 15]], () => S[1]!);
    g.set(sx, top - 1, V[3]!);
    g.vline(sx - 5, top + 15, base, V[2]!);
  }
  for (const [x, y] of [
    [cx - 12, base - 20],
    [cx - 1, base - 50],
    [cx + 11, base - 22],
    [cx + 1, base - 14],
  ] as const) {
    g.set(x, y, BL[5]!);
    g.set(x, y + 1, BL[4]!);
    em[y * ROOM_W + x] = 1;
    em[(y + 1) * ROOM_W + x] = 1;
  }
  // the gallows on the hill, a body hanging
  const gx = 590;
  const gy = 176;
  g.vline(gx, gy - 34, gy, S[1]!);
  g.hline(gx, gx + 18, gy - 34, S[1]!);
  g.line(gx, gy - 26, gx + 8, gy - 34, S[1]!);
  g.vline(gx + 16, gy - 34, gy - 26, S[1]!);
  g.fillRect(gx + 14, gy - 26, 4, 12, S[1]!);
  g.vline(gx + 15, gy - 14, gy - 8, S[1]!);
  // dead trees
  for (const tx of [170, 360, 548]) {
    let y = 200;
    g.vline(tx, 170, 200, S[1]!);
    for (const [dx, dy] of [
      [-8, -10],
      [7, -14],
      [-4, -22],
    ] as const) g.line(tx, y - 18 - dy / 2, tx + dx, y - 18 + dy, S[1]!);
    y = 0;
    void y;
  }
}

function midRoofs(g: PixelBuffer): void {
  // a dark band of roofs and chimneys behind the front row
  const rng = prng(5);
  let x = 0;
  while (x < ROOM_W) {
    const w = rng.int(26, 54);
    const top = rng.int(176, 206);
    const peak = rng.chance(0.6);
    for (let xx = x; xx < Math.min(ROOM_W, x + w); xx++) {
      const u = (xx - x) / w;
      const roofY = peak ? top - Math.round((0.5 - Math.abs(u - 0.5)) * 30) : top;
      for (let y = roofY; y < STREET; y++) g.set(xx, y, ramp('stone', 1.6 + (y - roofY) / 80 + (bayer4(xx, y) - 0.5) * 0.4));
      g.set(xx, roofY, V[2]!);
    }
    if (rng.chance(0.5)) g.fillRect(x + rng.int(4, w - 8), top - 14, 5, 14, S[2]!);
    x += w + rng.int(-6, 4);
  }
}

function street(g: PixelBuffer): void {
  // cobbles in perspective, a gutter, puddles reflecting nothing much
  for (let y = STREET; y < ROOM_H; y++) {
    const z = (y - STREET + 8) / 8;
    const rowH = Math.max(2, Math.round(2 + z * 1.4));
    const row = Math.floor((y - STREET) / rowH);
    const cw = Math.round(5 + z * 3);
    for (let x = 0; x < ROOM_W; x++) {
      const off = (row % 2) * Math.floor(cw / 2);
      const bx = (x + off) % cw;
      const by = (y - STREET) % rowH;
      const joint = bx === 0 || by === 0;
      const puddle = fbm2(x / 40, y / 8, 91) > 0.66;
      const v = joint ? 1.6 : 3.4 + (noise3(Math.floor((x + off) / cw), row, 3) - 0.5) * 1.2 + (by === 1 ? 0.6 : 0);
      g.set(x, y, puddle ? (joint ? S[2]! : ramp('violet', 2 + (bayer4(x, y) - 0.5))) : ramp('stone', v + (bayer4(x, y) - 0.5) * 0.4 - (y - STREET) / 200));
    }
  }
  g.hline(0, ROOM_W - 1, STREET, S[5]!);
  g.hline(0, ROOM_W - 1, STREET + 1, S[2]!);
}

/** Street lamps between buildings (in the front layer, not clickable). */
function streetLamps(g: PixelBuffer, em: Uint8Array, fx: Fixture[]): void {
  for (const x of [104, 270, 412, 503]) {
    g.vline(x, STREET - 54, STREET + 6, ST[2]!);
    g.vline(x + 1, STREET - 52, STREET + 6, ST[1]!);
    g.hline(x - 2, x + 3, STREET + 6, ST[3]!);
    g.line(x, STREET - 54, x + 6, STREET - 58, ST[2]!);
    g.fillRect(x + 4, STREET - 58, 6, 8, (px, py) => (px === x + 4 || px === x + 9 || py === STREET - 58 ? ST[3]! : G[6]!));
    for (let y = STREET - 57; y < STREET - 50; y++) for (let xx = x + 5; xx < x + 9; xx++) em[y * ROOM_W + xx] = 1;
    fx.push({ kind: 'lamp', x: x + 7, y: STREET - 54 });
  }
}

// ---- composition -------------------------------------------------------------------------------------------------

interface VillageArt {
  albedo: PixelBuffer;
  emissive: Uint8Array;
  ids: Uint8Array;
  layers: Layer[];
  fixtures: Fixture[];
  chimneys: Layer['chimneys'];
  buildings: VillageBuilding[];
  rims: Map<BuildingId, Uint32Array>;
}

const ORDER: BuildingId[] = ['chapel', 'scriptorium', 'gate', 'surgeon', 'apothecary', 'market', 'smithy', 'vault'];

let artCache: VillageArt | undefined;

function buildVillage(): VillageArt {
  const albedo = new PixelBuffer(ROOM_W, ROOM_H);
  const emissive = new Uint8Array(ROOM_W * ROOM_H);
  const ids = new Uint8Array(ROOM_W * ROOM_H);
  albedo.fillRect(0, 0, ROOM_W, ROOM_H, S[1]!);
  sky(albedo, emissive);
  moon(albedo, emissive);
  farHills(albedo, emissive);
  midRoofs(albedo);
  const layers = [chapel(), scriptorium(), gate(), surgeon(), apothecary(), market(), smithy(), vault()];
  // between the back and front rows: a band of fog-dark roofs already drawn; compose back to front
  for (const L of layers) {
    const idx = ORDER.indexOf(L.id!) + 1;
    for (let i = 0; i < L.g.data.length; i++) {
      const c = L.g.data[i]!;
      if (c >>> 24 === 0) continue;
      albedo.data[i] = c;
      emissive[i] = L.emissive[i]!;
      ids[i] = idx;
    }
  }
  // rims: the moonlit top edges of every silhouette (violet), the edges facing the moon (blood); never relit
  for (let y = 1; y < STREET; y++) {
    for (let x = 1; x < ROOM_W - 1; x++) {
      const i = y * ROOM_W + x;
      if (!ids[i] || emissive[i]) continue;
      if (!ids[i - ROOM_W]) {
        albedo.data[i] = V[3]!;
        emissive[i] = 1;
      } else if (!ids[i + 1] && x < MOON.x && bayer4(x, y) < 0.75) {
        albedo.data[i] = BL[2]!;
        emissive[i] = 1;
      }
    }
  }
  street(albedo);
  const fixtures: Fixture[] = layers.flatMap((L) => L.fixtures);
  streetLamps(albedo, emissive, fixtures);
  // per-building visible silhouettes: rect, polygon (column tops), rim pixels for the hover state
  const buildings: VillageBuilding[] = [];
  const rims = new Map<BuildingId, Uint32Array>();
  layers.forEach((L) => {
    const id = L.id!;
    const idx = ORDER.indexOf(id) + 1;
    let x0 = ROOM_W;
    let y0 = ROOM_H;
    let x1 = -1;
    let y1 = -1;
    const rim: number[] = [];
    for (let y = 0; y < ROOM_H; y++) {
      for (let x = 0; x < ROOM_W; x++) {
        if (ids[y * ROOM_W + x] !== idx) continue;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
        const edge = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ].some(([dx, dy]) => {
          const nx = x + dx!;
          const ny = y + dy!;
          return nx < 0 || ny < 0 || nx >= ROOM_W || ny >= ROOM_H || ids[ny * ROOM_W + nx] !== idx;
        });
        if (edge && y < STREET) rim.push(y * ROOM_W + x);
      }
    }
    rims.set(id, Uint32Array.from(rim));
    const poly: [number, number][] = [[x0, y1 + 1]];
    for (let x = x0; x <= x1 + 1; x += 4) {
      const xx = Math.min(x, x1);
      let top = y1;
      for (let y = 0; y <= y1; y++) if (ids[y * ROOM_W + xx] === idx) {
        top = y;
        break;
      }
      poly.push([xx, top]);
    }
    poly.push([x1 + 1, y1 + 1]);
    buildings.push({
      id,
      name: NAMES[id],
      rect: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 },
      polygon: poly,
      door: L.door,
      label: { x: Math.round((x0 + x1) / 2), y: Math.max(4, y0 - 8) },
    });
  });
  return { albedo, emissive, ids, layers, fixtures, chimneys: layers.flatMap((L) => L.chimneys), buildings, rims };
}

function art(): VillageArt {
  return (artCache ??= buildVillage());
}

const v2Layouts = new WeakMap<VillageV2, { buildings: readonly VillageBuilding[] }>();

/**
 * The clickable buildings: visible rect, silhouette polygon, door, label anchor. Stable while the art is: the
 * painted village of the v2 pack has its own silhouettes (v2/village.ts), the procedural one these.
 */
export function villageLayout(): { buildings: readonly VillageBuilding[] } {
  const v2 = villageV2();
  if (v2) {
    let layout = v2Layouts.get(v2);
    if (!layout) v2Layouts.set(v2, (layout = { buildings: v2.buildings.map((b) => ({ ...b, name: NAMES[b.id] })) }));
    return layout;
  }
  return villageLayoutLegacy();
}

let legacyLayout: { art: VillageArt; layout: { buildings: readonly VillageBuilding[] } } | undefined;

/**
 * The procedural village's buildings, whatever the art set (the gallery's `env` group). The SAME object on every
 * call while the procedural art is: the village scene and the adapter's `rects` compare layouts by identity (a
 * fresh wrapper per call read as "the layout changed" every frame and redrew the village at the display rate).
 */
export function villageLayoutLegacy(): { buildings: readonly VillageBuilding[] } {
  const a = art();
  if (legacyLayout?.art !== a) legacyLayout = { art: a, layout: { buildings: a.buildings } };
  return legacyLayout.layout;
}

/** The building under a screen point (per-pixel: what is drawn in front wins), or null. */
export function villageHit(x: number, y: number): BuildingId | null {
  const v2 = villageV2();
  if (v2) return v2.hit(x, y);
  x = Math.floor(x);
  y = Math.floor(y);
  if (x < 0 || y < 0 || x >= ROOM_W || y >= ROOM_H) return null;
  const i = art().ids[y * ROOM_W + x]!;
  return i ? ORDER[i - 1]! : null;
}

// ---- dynamic: smoke, crows, fog, flames ---------------------------------------------------------------------------

function smoke(g: PixelBuffer, x: number, y: number, t: number, heavy: boolean): void {
  const n = heavy ? 34 : 18;
  for (let i = 0; i < n; i++) {
    const life = heavy ? 3600 : 4200;
    const k = ((t + i * (life / n)) % life) / life;
    const sx = x - Math.round(k * 52 + Math.sin(k * 5 + i) * 5 * k);
    const sy = y - Math.round(k * (heavy ? 70 : 50) - k * k * 10);
    const r = Math.round(2 + k * (heavy ? 9 : 6));
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        if ((1 - k) * 0.9 < bayer4(sx + dx, sy + dy) + 0.2) continue;
        g.set(sx + dx, sy + dy, k < 0.3 ? S[5]! : S[4]!);
      }
    }
  }
}

function crowShape(g: PixelBuffer, x: number, y: number, frame: number, col: number): void {
  // 9×5 flapping crow (3 frames)
  const wings = [
    [-4, -2, -2, -1, 2, -1, 4, -2],
    [-4, 0, -2, -1, 2, -1, 4, 0],
    [-4, 1, -2, 0, 2, 0, 4, 1],
  ][frame % 3]!;
  g.line(x + wings[0]!, y + wings[1]!, x + wings[2]!, y + wings[3]!, col);
  g.line(x + wings[4]!, y + wings[5]!, x + wings[6]!, y + wings[7]!, col);
  g.line(x - 2, y - 1, x + 2, y - 1, col);
  g.hline(x - 1, x + 1, y, col);
  g.set(x + 2, y - 2, col);
}

function crows(g: PixelBuffer, t: number, camX: number): void {
  const f = Math.floor(stepTime(t, 8) / 125);
  for (let i = 0; i < 6; i++) {
    const period = 16000 + i * 2300;
    const k = ((t + i * 3700) % period) / period;
    const x = Math.round(-20 + k * 700 - camX * 0.3);
    const y = Math.round(40 + i * 14 + Math.sin(k * 12 + i) * 8);
    crowShape(g, x, y, f + i, INK);
  }
  // perched on the rooftops: the chapel ridge, the vault tower, the gallows
  for (const [x, y] of [
    [248, 116],
    [262, 124],
    [616, 50],
    [292, 146],
  ] as const) {
    const bob = Math.floor(t / 700 + x) % 5 === 0 ? 1 : 0;
    g.fillRect(x - 1, y - 3 + bob, 3, 3, INK);
    g.set(x + 2, y - 3 + bob, INK);
    g.set(x - 2, y - 1, INK);
  }
}

const FOG_COL = PAL.stone[8]!;

let villageFog: Float32Array | undefined;
const VFOG_W = 1024;
const VFOG_TOP = 236;

/** Ground fog: a precomputed x-tileable noise field scrolled over time (no per-frame noise). */
function groundFog(g: PixelBuffer, t: number, camX: number): void {
  if (!villageFog) {
    const rows = ROOM_H - VFOG_TOP;
    villageFog = new Float32Array(VFOG_W * rows);
    for (let r = 0; r < rows; r++) {
      for (let x = 0; x < VFOG_W; x++) {
        const w = x / VFOG_W;
        const y = VFOG_TOP + r;
        villageFog[r * VFOG_W + x] = fbm2(x / 60, y / 10, 13, 3) * (1 - w) + fbm2((x - VFOG_W) / 60, y / 10, 13, 3) * w;
      }
    }
  }
  const field = villageFog;
  const o = ((Math.floor(t * 0.006) + Math.round(camX * 0.6)) % VFOG_W + VFOG_W) % VFOG_W;
  const cr = FOG_COL & 255;
  const cg = (FOG_COL >>> 8) & 255;
  const cb = (FOG_COL >>> 16) & 255;
  const data = g.data;
  for (let y = VFOG_TOP; y < ROOM_H; y++) {
    const band = Math.max(0, 1 - Math.abs(y - 290) / 44) + Math.max(0, 1 - Math.abs(y - 246) / 16) * 0.6;
    if (band <= 0.02) continue;
    const row = (y - VFOG_TOP) * VFOG_W;
    for (let x = 0; x < ROOM_W; x++) {
      const a0 = band * (field[row + ((x + o) % VFOG_W)]! - 0.42) * 1.6;
      if (a0 <= 0) continue;
      const a = Math.min(0.45, a0);
      const i = y * ROOM_W + x;
      const c = data[i]!;
      const ia = 1 - a;
      data[i] = (0xff000000 | (((((c >>> 16) & 255) * ia + cb * a) | 0) << 16) | (((((c >>> 8) & 255) * ia + cg * a) | 0) << 8) | (((c & 255) * ia + cr * a) | 0)) >>> 0;
    }
  }
}

// ---- lights --------------------------------------------------------------------------------------------------------

const AMBIENT: RGB = [0.2, 0.18, 0.25];
const MOON_TINT: RGB = [0.85, 0.42, 0.42];

let lmCache: LightMap | undefined;

function lightMap(): LightMap {
  if (lmCache) return lmCache;
  const lm = new LightMap(ROOM_W, ROOM_H, { ambient: AMBIENT, steps: 7, edge: 0.3, vignette: 0.35 });
  const statics: Light[] = [
    // the blood moon's tint over the roofs
    { x: MOON.x, y: MOON.y + 40, radius: 300, color: MOON_TINT, intensity: 0.38, squash: 0.9, falloff: 1.2 },
    { x: 320, y: 210, radius: 420, color: [0.6, 0.57, 0.66], intensity: 0.32, squash: 0.5, falloff: 1 },
  ];
  for (const f of art().fixtures) {
    if (f.kind === 'window') {
      statics.push({ x: f.x, y: f.y, radius: 16 + (f.w ?? 6), color: LIGHT.candle, intensity: 0.55 });
      statics.push({ x: f.x, y: f.y + 22, radius: 26 + (f.w ?? 6), color: LIGHT.candle, intensity: 0.45, squash: 0.35 });
    } else if (f.kind === 'rose') statics.push({ x: f.x, y: f.y, radius: 40, color: [1.0, 0.6, 0.45], intensity: 0.5 });
    else if (f.kind === 'bottles') statics.push({ x: f.x, y: f.y, radius: 44, color: [0.6, 1.0, 0.8], intensity: 0.5 });
  }
  lm.setStatic(statics);
  return (lmCache = lm);
}

function dynamicLights(t: number): Light[] {
  const out: Light[] = [];
  art().fixtures.forEach((f, i) => {
    if (f.kind === 'torch') {
      out.push({ x: f.x, y: f.y, radius: 90, color: LIGHT.torch, intensity: 0.9, flicker: 0.18, seed: i, falloff: 1.6 });
      out.push({ x: f.x, y: STREET + 4, radius: 60, color: LIGHT.torch, intensity: 0.6, flicker: 0.18, seed: i, squash: 0.35 });
    } else if (f.kind === 'lamp') {
      out.push({ x: f.x, y: f.y, radius: 64, color: LIGHT.lantern, intensity: 0.7, flicker: 0.08, seed: i });
      out.push({ x: f.x, y: STREET + 6, radius: 50, color: LIGHT.lantern, intensity: 0.5, flicker: 0.08, seed: i, squash: 0.3 });
    } else if (f.kind === 'forge') {
      out.push({ x: f.x, y: f.y, radius: 120, color: [1.3, 0.75, 0.4], intensity: 1.0, flicker: 0.25, seed: i, falloff: 1.5 });
      out.push({ x: f.x, y: STREET + 10, radius: 90, color: [1.3, 0.75, 0.4], intensity: 0.7, flicker: 0.25, seed: i, squash: 0.3 });
    }
  });
  return out;
}

// ---- entry points --------------------------------------------------------------------------------------------------

/**
 * Render Gravenhold (640×360, on the palette). `hover` rims a building in gold[4]. The painted street of the v2
 * pack when the player's art set is v2 and it is decoded (ADR 0036, v2/village.ts), else the procedural one.
 */
export function renderVillage(t = 0, opts: VillageOptions = {}): PixelBuffer {
  const v2 = villageV2();
  if (v2) return v2.render(t, opts.hover ?? null).clone();
  return renderVillageLegacy(t, opts);
}

/** The procedural Gravenhold (640×360, lit, palette-clamped). */
export function renderVillageLegacy(t = 0, opts: VillageOptions = {}): PixelBuffer {
  const a = art();
  const camX = Math.max(-24, Math.min(24, Math.round(opts.camX ?? 0)));
  const g = a.albedo.clone();
  const em = a.emissive.slice();
  if (camX !== 0) {
    // parallax: shift the far layers (sky, hills) less than the street; buildings stay put (they are the UI)
    const src = a.albedo;
    const sx = Math.round(camX * 0.25);
    for (let y = 0; y < 200; y++) for (let x = 0; x < ROOM_W; x++) if (a.ids[y * ROOM_W + x] === 0) g.data[y * ROOM_W + x] = src.get(Math.max(0, Math.min(ROOM_W - 1, x + sx)), y);
  }
  // window flicker: a candle gutters here and there
  const fl = Math.floor(stepTime(t, 6) / 166);
  for (const f of a.fixtures) {
    if (f.kind !== 'window' || noise3(f.x, f.y, fl) > 0.08) continue;
    for (let y = f.y - 2; y <= f.y + 2; y++) for (let x = f.x - 2; x <= f.x + 2; x++) if (g.get(x, y) === G[6]) g.set(x, y, G[5]!);
  }
  for (const c of a.chimneys) smoke(g, c.x, c.y, t, !!c.heavy);
  groundFog(g, t, camX);
  if (opts.unlit) return quantize(g);
  const lm = lightMap();
  lm.render(dynamicLights(t), t);
  lm.apply(g, em);
  // emissive extras after light: flames, the forge's sparks, halos
  a.fixtures.forEach((f, i) => {
    if (f.kind === 'torch') {
      halo(g, f.x, f.y - 3, 6);
      drawFlame(g, f.x, f.y, 2, t, i);
    } else if (f.kind === 'forge') {
      embers(g, f.x, f.y - 30, t, i, 8, 40);
      embers(g, 477, 104, t, i + 3, 10, 50);
    }
  });
  crows(g, t, camX);
  if (opts.hover) {
    const rim = a.rims.get(opts.hover);
    if (rim) for (const i of rim) g.data[i] = G[4]!;
    // brighter windows on the hovered building
    const idx = ORDER.indexOf(opts.hover) + 1;
    for (let i = 0; i < g.data.length; i++) if (a.ids[i] === idx && g.data[i] === G[5]) g.data[i] = G[6]!;
  }
  // foreground: a crooked iron fence along the bottom edge and a dead branch at the top left
  fgFence(g, lm, t);
  return quantize(g);
}

function fgFence(g: PixelBuffer, lm: LightMap, t: number): void {
  for (let x = 0; x < ROOM_W; x += 9) {
    if (x > 120 && x < 520) continue;
    const lean = Math.round(Math.sin(x * 0.7) * 1.5);
    const top = 326 + Math.round(noise3(x, 0, 2) * 6);
    g.line(x, ROOM_H - 1, x + lean, top, INK);
    g.fillPolygon(
      [
        [x + lean - 2, top + 2],
        [x + lean, top - 4],
        [x + lean + 2, top + 2],
      ],
      () => INK,
    );
    const [r] = lm.at(x + lean, top);
    if (r > 0.5) g.set(x + lean - 1, top, R[2]!);
  }
  g.hline(0, 120, 336, INK);
  g.hline(520, ROOM_W - 1, 338, INK);
  // dead branch with a crow
  const sway = Math.round(osc(stepTime(t, 8), 6000, 1));
  g.line(0, 10, 60, 24 + sway, INK);
  g.line(0, 11, 60, 25 + sway, INK);
  g.line(30, 17, 44, 4 + sway, INK);
  g.line(46, 21 + sway, 66, 30 + sway, INK);
  g.fillRect(52, 15 + sway, 4, 4, INK);
  g.set(56, 15 + sway, INK);
  void SK;
  void T;
}

/** A building's hit box in the shape the village scene's adapter expects (render/scenes/village/types.ts). */
export interface GravenholdRect {
  readonly id: BuildingId;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly labelX: number;
  readonly labelY: number;
}

/**
 * The village art as the village scene's `VillageArtAdapter` (structurally: `{ rects, hit, draw }`):
 * `setVillageArt(gravenholdArt())` swaps the placeholder for this art.
 */
export function gravenholdArt(): {
  readonly rects: Readonly<Record<BuildingId, GravenholdRect>>;
  hit(x: number, y: number): BuildingId | null;
  draw(target: PixelBuffer | CanvasRenderingContext2D, tMs: number, hovered: BuildingId | null): void;
} {
  // the adapter is made once and kept by the scene; what it answers follows the art in use (v2 pack / procedural)
  const cache = new WeakMap<object, Record<BuildingId, GravenholdRect>>();
  return {
    get rects() {
      const layout = villageLayout();
      let rects = cache.get(layout);
      if (!rects) {
        rects = Object.fromEntries(layout.buildings.map((b) => [b.id, { id: b.id, x: b.rect.x, y: b.rect.y, w: b.rect.w, h: b.rect.h, labelX: b.label.x, labelY: b.label.y }])) as Record<BuildingId, GravenholdRect>;
        cache.set(layout, rects);
      }
      return rects;
    },
    hit: villageHit,
    draw(target, tMs, hovered) {
      const v2 = villageV2();
      const frame = v2 ? v2.render(tMs, hovered) : renderVillageLegacy(tMs, { hover: hovered });
      if (target instanceof PixelBuffer) target.copyFrom(frame);
      else putBuffer(target, frame);
    },
  };
}

/** Draw Gravenhold into a canvas context at (0, 0). */
export function drawVillage(ctx: AnyCtx, t = 0, opts: VillageOptions = {}): void {
  putBuffer(ctx, renderVillage(t, opts));
}
