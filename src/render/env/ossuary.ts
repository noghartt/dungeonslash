// The Ossuary — catacombs of bone (GDD §9.2). Room backdrops generalized from the style frame:
//
//   architecture (variant): rose hall · columbarium · charnel vault (Sedlec) · collapsed crypt
//   boss arenas: bone_warden (the wall it tore itself out of) · rat_mother (sewer nest) · choir_of_teeth (bone organ)
//   room-type dressing: elite (portcullis, braziers), treasure (grave goods), trap (plates, slits, victims), shrine,
//   rest (quiet alcove), merchant (lanterns), exit (ceiling breach + moon shaft), curio/event (clear centre)
//
// Every room keeps the stage strip (floor band y 205–290) free of tall props in front of actors.

import { PixelBuffer } from '../pixel/buffer';
import { bayer4, bayer8 } from '../pixel/dither';
import { LIGHT } from '../pixel/light';
import { INK, ramp } from '../pixel/palette';
import { fbm2, hash3, noise3, prng, valueNoise2 } from '../pixel/prng';
import { osc, stepTime } from '../pixel/rig';
import { drawWallDrips, poolDecal, splatDecal, drawSmear } from '../pixel/styleframe/gore';
import { Build } from './build';
import {
  B,
  BL,
  G,
  R,
  S,
  SK,
  ST,
  T,
  V,
  SKULLS,
  SKULLS_M,
  SKULL_BIG,
  SKULL_JAW,
  archApex,
  archivolt,
  backChain,
  banner,
  bonePile,
  brazier,
  cage,
  candleCluster,
  cobweb,
  crack,
  debris,
  dimBone,
  fgBonePile,
  fgCage,
  fgChains,
  fgColumn,
  fgRubble,
  fgSprite,
  floorCrack,
  masonry,
  perspectiveFloor,
  pointedArch,
  roundArch,
  sconce,
  wallFootShadow,
  type Spot,
} from './draw';
import { defaultAnchors, moonWindow, type ResolvedSpec, type RoomArt } from './room';
import { PROP_ANCHOR, ROOM_H, ROOM_W, STAGE, floorRowY } from './stage';

const K: number = STAGE.k;
const WALL: number = STAGE.wallY;
const LEDGE: number = STAGE.ledgeY;

export type OssuaryStyle = 'rose' | 'columbarium' | 'charnel' | 'collapsed' | 'warden' | 'nest' | 'choir';

const STYLES: OssuaryStyle[] = ['rose', 'columbarium', 'charnel', 'collapsed'];

export function ossuaryStyle(spec: ResolvedSpec): OssuaryStyle {
  if (spec.roomType === 'boss') return spec.boss === 'rat_mother' ? 'nest' : spec.boss === 'choir_of_teeth' ? 'choir' : 'warden';
  if (spec.roomType === 'exit') return 'collapsed';
  if (spec.roomType === 'shrine') return spec.variant % 2 ? 'columbarium' : 'rose';
  if (spec.roomType === 'elite') return spec.variant % 2 ? 'charnel' : 'rose';
  return STYLES[spec.variant % STYLES.length]!;
}

export function buildOssuary(spec: ResolvedSpec): RoomArt {
  const b = new Build(spec, 'ossuary');
  const style = ossuaryStyle(spec);
  b.fog = { color: S[9]!, back: 1, front: 1, maxAlpha: 0.55 };
  switch (style) {
    case 'rose':
      roseHall(b);
      break;
    case 'columbarium':
      columbarium(b);
      break;
    case 'charnel':
      charnelVault(b);
      break;
    case 'collapsed':
      collapsedCrypt(b);
      break;
    case 'warden':
      wardenHall(b);
      break;
    case 'nest':
      ratNest(b);
      break;
    case 'choir':
      toothChoir(b);
      break;
  }
  if (style !== 'nest') ossuaryFloor(b, style === 'choir' ? 'slabs' : spec.roomType === 'treasure' || spec.roomType === 'shrine' ? 'slabs' : 'flags');
  dressRoomType(b, style);
  ensureTorches(b);
  oldBlood(b, style);
  b.defaultMasks();
  return b.done();
}

// ================================================================================================================
// shared pieces
// ================================================================================================================

/** Far vault: dark, blue, hazy stone with two tiers of small far arches (atmospheric perspective). */
function farVault(b: Build, x0 = 0, x1 = ROOM_W, bottom = WALL): void {
  const g = b.g;
  g.fillRect(x0, 0, x1 - x0, bottom, (x, y) => {
    const t = y / WALL;
    const n = fbm2(x / (30 * K), y / (18 * K), 3) - 0.5;
    return ramp('stone', 2.2 + t * 2 + n * 1.3 + (bayer8(x, y) - 0.5) * 0.9);
  });
  const tier = (base: number, h: number, w: number, col: number, voidCol: number, off: number) => {
    for (let ax = -w + off; ax < ROOM_W + w; ax += w) {
      const xa = ax + Math.round(5 * K);
      const xb = ax + w - Math.round(5 * K);
      for (let y = Math.max(0, Math.round(base - h)); y < base; y++) {
        for (let x = Math.max(x0, ax); x < Math.min(x1, ax + w); x++) {
          if (pointedArch(x, y, xa, xb, base - h * 0.55, 0.62)) g.set(x, y, voidCol);
          else if (y > base - h + 4 * K) g.set(x, y, bayer4(x, y) < 0.5 ? col : S[2]!);
        }
      }
    }
  };
  tier(WALL - 6 * K, 92 * K, Math.round(46 * K), S[5]!, S[2]!, 12 + b.rng.int(0, 20));
  tier(WALL - 50 * K, 40 * K, Math.round(24 * K), S[4]!, S[1]!, 3 + b.rng.int(0, 10));
}

/** Gothic rose window (moon behind it): spokes, rings, trefoil lobes, teal/violet glass. Emissive + moon light. */
function roseWindow(b: Build, cx: number, cy: number, R0: number, spokes = 12, poolX = cx): void {
  const g = b.g;
  const inner = R0 * 0.35;
  const seg = (Math.PI * 2) / spokes;
  for (let y = Math.floor(cy - R0 - 4); y <= cy + R0 + 4; y++) {
    for (let x = Math.floor(cx - R0 - 4); x <= cx + R0 + 4; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = Math.hypot(dx, dy);
      if (d > R0 + 4) continue;
      if (d > R0) {
        g.set(x, y, d > R0 + 2.5 ? S[2]! : S[4]!);
        continue;
      }
      const a = Math.atan2(dy, dx);
      const spoke = Math.abs(((a / seg) % 1 + 1) % 1 - 0.5) < 0.09 * (R0 / Math.max(d, 1)) * (34 / R0) * (12 / spokes);
      const ring = Math.abs(d - inner) < 1 || Math.abs(d - R0 + 1) < 1;
      const la = ((a / seg) % 1 + 1) % 1;
      const lobeR = R0 * 0.15 * (12 / spokes);
      const lobe = d > R0 * 0.53 && Math.abs(Math.hypot((la - 0.5) * R0 * seg, d - R0 * 0.74) - lobeR) < 0.8;
      if (spoke && d > inner) g.set(x, y, S[1]!);
      else if (ring || lobe) g.set(x, y, S[2]!);
      else if (d < R0 * 0.12) g.set(x, y, S[1]!);
      else {
        const pane = (Math.floor((a + Math.PI) / seg) + (d > inner ? 1 : 0)) % 3;
        const lum = 1 - d / R0;
        g.set(x, y, ramp(pane === 0 ? 'violet' : 'teal', (pane === 2 ? 4 : 3) + lum * 2.5 + (bayer4(x, y) - 0.5)));
      }
    }
  }
  b.emissiveDisc(cx, cy, R0);
  b.windows.push(...moonWindow(cx, cy - 4, poolX, 210, 0.45));
}

/** A tall lancet window with teal/violet glass and a moon behind (emissive), `w`×`h`, apex at `top`. */
function lancet(b: Build, cx: number, top: number, w: number, h: number, glass: 'moon' | 'violet' = 'moon'): void {
  const g = b.g;
  const xa = cx - Math.floor(w / 2);
  const xb = xa + w;
  const spring = top + Math.round(w * 0.8);
  for (let y = top - 3; y < top + h + 3; y++) {
    for (let x = xa - 3; x < xb + 3; x++) {
      const inside = y < top + h && pointedArch(x, y, xa, xb, spring, 0.62);
      const frame = y < top + h + 3 && pointedArch(x, y, xa - 3, xb + 3, spring, 0.62);
      if (inside) {
        const mull = x === cx || (y - top) % 11 === 10;
        const t = (y - top) / h;
        g.set(x, y, mull ? S[1]! : ramp(glass === 'violet' ? 'violet' : 'teal', 4.6 - t * 2 + (bayer4(x, y) - 0.5) + (x < cx ? 0.4 : 0)));
        b.emissive[y * ROOM_W + x] = 1;
      } else if (frame) g.set(x, y, y > top + h ? S[5]! : x < cx ? S[5]! : S[3]!);
    }
  }
}

function wallMasonryRect(b: Build, x0: number, y0: number, x1: number, y1: number, skip?: (x: number, y: number) => boolean, base = 4.2, seed = 5): void {
  for (let y = Math.max(0, y0); y < y1; y++) {
    for (let x = Math.max(0, x0); x < Math.min(ROOM_W, x1); x++) {
      if (skip?.(x, y)) continue;
      const ao = y < 60 * K ? (60 * K - y) / (60 * K) : 0;
      b.g.set(x, y, masonry(x, y, seed, base - ao * 2.6, K));
    }
  }
}

/** Femur-end courses and skull courses, with a centre motif (style-frame bone wall, generalized). */
function boneWall(b: Build, x0: number, x1: number, top: number, bottom: number, seed: number, motif: 'cross' | 'rosette' | 'saltire' | 'none' = 'none', dim = 0): void {
  const g = b.g;
  const rng = prng(seed);
  g.fillRect(x0, top, x1 - x0, bottom - top, S[1]!);
  const pitch = 11;
  const knobW = 6;
  const knobH = 4;
  let y = bottom;
  const order: ('femur' | 'skull')[] = rng.chance(0.5) ? ['femur', 'skull', 'femur', 'skull', 'femur', 'skull'] : ['skull', 'femur', 'skull', 'femur', 'skull', 'femur'];
  const bands: { y: number; h: number; kind: 'femur' | 'skull' }[] = [];
  for (const kind of order) {
    const h = kind === 'skull' ? pitch + 1 : Math.round(15 * K);
    y -= h;
    bands.push({ y: Math.max(top, y), h: Math.min(h, y + h - top), kind });
    if (y <= top) break;
  }
  if (y > top) bands.push({ y: top, h: y - top, kind: 'femur' });
  for (const band of bands) {
    if (band.h <= 0) continue;
    if (band.kind === 'skull') {
      if (band.h < 9) continue;
      for (let x = x0 + (band.y % 3); x < x1 - pitch + 1; x += pitch) {
        if (rng.chance(0.04)) continue;
        g.blit(SKULLS_M[rng.int(0, SKULLS_M.length - 1)]!, x, band.y + 1 + rng.int(-1, 1), { map: dimBone((rng.chance(0.3) ? 3 : 2) + dim), flipX: rng.chance(0.5) });
      }
      continue;
    }
    for (let r = 0; r < band.h - 1; r += knobH) {
      const stagger = (r / knobH) % 2 ? Math.floor(knobW / 2) : 0;
      for (let x = x0 + stagger; x < x1 - knobW + 1; x += knobW) {
        const roll = rng.next();
        if (roll < 0.05) continue;
        const yy = band.y + r + rng.int(-1, 0);
        const base = (rng.chance(0.4) ? 1 : 2) - dim;
        const hi = rng.chance(0.25) ? 2 : 1;
        if (roll > 0.95 && x + knobW * 2 < x1) {
          const len = knobW * 2 - 1;
          g.hline(x + 1, x + len - 1, yy + 1, ramp('bone', base + 1));
          g.hline(x + 1, x + len - 1, yy + 2, ramp('bone', base - 1));
          for (const ex of [x, x + len - 1]) {
            g.vline(ex, yy, yy + 3, ramp('bone', base));
            g.set(ex, yy, ramp('bone', base + hi));
          }
          x += knobW;
          continue;
        }
        for (const cx of [x, x + 3]) {
          g.set(cx, yy, ramp('bone', base + hi));
          g.set(cx + 1, yy, ramp('bone', base + 1));
          g.set(cx, yy + 1, ramp('bone', base + 1));
          g.set(cx + 1, yy + 1, ramp('bone', base));
          g.set(cx, yy + 2, ramp('bone', base - 1));
          g.set(cx + 1, yy + 2, ramp('bone', base - 2));
        }
        g.set(x + 2, yy + 1, ramp('bone', base - 1));
      }
    }
  }
  const cx = Math.round((x0 + x1) / 2);
  const cyM = Math.round((top + bottom) / 2);
  if (motif === 'cross' && x1 - x0 > 160) {
    for (let yy = top + 2; yy < bottom - pitch + 2; yy += pitch) g.blit(SKULLS_M[(yy / pitch) % 3 | 0]!, cx - 5, yy, { map: dimBone(1 + dim) });
    const armY = top + Math.round(17 * K);
    for (let xx = cx - 5 - 3 * pitch; xx <= cx + 5 + 2 * pitch; xx += pitch) g.blit(SKULLS_M[(xx / pitch) % 3 | 0]!, xx, armY, { map: dimBone(1 + dim) });
    g.blit(SKULL_BIG, cx - 6, armY - 3, { map: dimBone(dim) });
  } else if (motif === 'rosette' && x1 - x0 > 120) {
    // a ring of skulls around a big skull, femur rays between them
    const rr = 26;
    g.fillEllipse(cx - rr - 6, cyM - rr - 6, rr * 2 + 13, rr * 2 + 13, S[1]!);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const fx = cx + Math.cos(a) * (rr - 12);
      const fy = cyM + Math.sin(a) * (rr - 12);
      g.line(Math.round(cx + Math.cos(a) * 9), Math.round(cyM + Math.sin(a) * 9), Math.round(fx), Math.round(fy), ramp('bone', 3 - dim));
      g.set(Math.round(fx), Math.round(fy), ramp('bone', 4 - dim));
    }
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      g.blit(SKULLS_M[i % 3]!, Math.round(cx + Math.cos(a) * rr - 5), Math.round(cyM + Math.sin(a) * rr - 5), { map: dimBone(1 + dim) });
    }
    g.blit(SKULL_BIG, cx - 6, cyM - 5, { map: dimBone(dim) });
  } else if (motif === 'saltire' && x1 - x0 > 120) {
    // two great femurs crossed under a skull
    for (const s of [-1, 1]) {
      const xa = cx - 30 * s;
      const xb = cx + 30 * s;
      g.line(xa, cyM - 22, xb, cyM + 22, ramp('bone', 4 - dim));
      g.line(xa, cyM - 21, xb, cyM + 23, ramp('bone', 2 - dim));
      for (const [ex, ey] of [
        [xa, cyM - 22],
        [xb, cyM + 22],
      ] as const) {
        g.fillRect(ex - 2, ey - 2, 5, 4, ramp('bone', 3 - dim));
        g.set(ex - 1, ey - 2, ramp('bone', 5 - dim));
      }
    }
    g.blit(SKULL_BIG, cx - 6, cyM - 6, { map: dimBone(dim) });
  }
  // plinth of rough blocks at the bottom
  g.fillRect(x0, bottom, x1 - x0, WALL - bottom, (x, yy) => masonry(x, yy - bottom, 9, 3.5, K));
  g.hline(x0, x1 - 1, bottom, S[5]!);
}

function ledge(b: Build, y = LEDGE, x0 = 0, x1 = ROOM_W): void {
  const rows = Math.round(6 * K);
  const tones = [7, 6, 5, 4, 3, 1];
  for (let r = 0; r < rows; r++) {
    const tone = tones[Math.min(tones.length - 1, Math.floor((r / rows) * tones.length))]!;
    for (let x = x0; x < x1; x++) b.g.set(x, y + r, r === rows - 2 && x % Math.round(6 * K) === 0 ? S[1]! : S[tone]!);
  }
}

/** Clustered gothic pillar with a carved skull capital; sconce optional. */
function pillar(b: Build, cx: number, w: number, opts: { capital?: number; sconceY?: number; broken?: number } = {}): void {
  const g = b.g;
  const x0 = Math.round(cx - w / 2);
  const cw = Math.round(8 * K);
  const top = opts.broken ?? 0;
  b.take(x0 - 5, x0 + w + 5);
  for (let y = top; y < WALL; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const u = x - x0;
      if (opts.broken !== undefined && y < top + 10 && noise3(u >> 1, 0, cx) * 12 > y - top + (u / w) * 4) continue;
      let c: number;
      const colL = u < cw;
      const colR = u >= w - cw;
      if (u === 0 || u === w - 1 || u === cw || u === w - cw - 1) c = S[1]!;
      else if (colL || colR) {
        const q = (colL ? u : u - (w - cw)) / K;
        c = ramp('stone', 6.4 - Math.abs(q - 2.5) * 0.55 + (bayer4(x, y) - 0.5) * 0.7 - (colR ? 1.2 : 0));
      } else {
        const q = (u - cw - 1) / Math.max(1, w - 2 * cw - 2);
        const v = 7 - q * 3.2 + (valueNoise2(x / (3 * K), y / (5 * K), 7) - 0.5) * 1.4;
        c = ramp('stone', v + (bayer4(x, y) - 0.5) * 0.9);
        if (y % Math.round(14 * K) === 0) c = S[3]!;
      }
      if (y < 70 * K) c = ramp('stone', Math.max(1, stoneIdx(c) - (70 * K - y) / (22 * K)));
      g.set(x, y, c);
    }
  }
  if (opts.capital !== undefined && opts.broken === undefined) {
    const capH = Math.round(12 * K);
    const capY = opts.capital - capH;
    g.fillRect(x0 - 3, capY, w + 6, capH, (x, y) => (y === capY ? S[7]! : y === capY + capH - 1 ? S[2]! : ramp('stone', 5.5 - (x - x0) / (14 * K) + (bayer4(x, y) - 0.5))));
    g.blit(SKULL_BIG, Math.round(cx) - 6, capY + Math.round((capH - 10) / 2));
  }
  const baseY = WALL - Math.round(22 * K);
  g.fillRect(x0 - 5, baseY, w + 10, WALL - baseY + Math.round(6 * K), (x, y) => {
    if (y === baseY) return S[7]!;
    if (y === baseY + 1 || y === baseY + Math.round(8 * K)) return S[2]!;
    return ramp('stone', 5.5 - (x - x0 + 5) / (16 * K) + (bayer4(x, y) - 0.5) * 0.9);
  });
  if (opts.sconceY !== undefined) {
    sconce(g, Math.round(cx), opts.sconceY + 2);
    b.fixture('torch', cx, opts.sconceY);
  }
}

function stoneIdx(c: number): number {
  const i = S.indexOf(c);
  return i >= 0 ? i : 4;
}

/** Floor: flagstones (style frame), grave slabs (inscribed, crosses) or a bone mosaic. */
function ossuaryFloor(b: Build, kind: 'flags' | 'slabs' | 'bone'): void {
  const g = b.g;
  const k = K;
  if (kind === 'flags') {
    perspectiveFloor(
      g,
      52,
      (x, y, t) => {
        const tone = 4.3 + ((t.seed % 100) / 100 - 0.5) * 1.2 + (t.r / 14) * 0.8;
        const wear = valueNoise2(x / (5 * k), y / (2.5 * k), t.seed % 97) - 0.5;
        return ramp('stone', tone + wear * 0.8 + (bayer4(x, y) - 0.5) * 0.5);
      },
      { lip: (t) => ramp('stone', 4.3 + ((t.seed % 100) / 100 - 0.5) * 1.2 + 1) },
    );
  } else if (kind === 'slabs') {
    perspectiveFloor(
      g,
      78,
      (x, y, t) => {
        const tone = 4.6 + ((t.seed % 100) / 100 - 0.5) * 1.0;
        const wear = valueNoise2(x / (6 * k), y / (3 * k), t.seed % 97) - 0.5;
        return ramp('stone', tone + wear * 0.7 + (bayer4(x, y) - 0.5) * 0.5);
      },
      { lip: () => S[6]!, rowStep: 0.12 },
    );
    // incised crosses and names on a few slabs, near the wall
    const rng = b.fork('slabs');
    for (let i = 0; i < 6; i++) {
      const x = rng.int(40, 600);
      const y = rng.int(WALL + 10, WALL + 40);
      g.vline(x, y, y + 6, S[2]!);
      g.hline(x - 3, x + 3, y + 2, S[2]!);
      g.set(x + 1, y, S[6]!);
    }
  } else {
    // bone mosaic: skull-and-femur tiles inlaid in dark mortar
    perspectiveFloor(
      g,
      40,
      (x, y, t) => {
        const cx = (x * 7 + y * 3) % 9;
        const tone = (t.r + Math.round(t.X / 40)) % 2 === 0 ? 2.4 : 3.6;
        return ramp('bone', tone - 1 + (valueNoise2(x / 4, y / 2, t.seed % 31) - 0.5) * 0.6 + (bayer4(x, y) - 0.5) * 0.4 + (cx === 0 ? -0.5 : 0));
      },
      { mortar: S[1]!, lip: () => B[3]!, bond: false },
    );
  }
  wallFootShadow(g, 0, ROOM_W, Math.round(8 * k));
  // cracks
  const rng = b.fork('floorcracks');
  for (let i = 0; i < 9; i++) {
    const y0 = rng.int(WALL + 6, ROOM_H - 30);
    floorCrack(g, rng.int(10, 630), y0, y0 + rng.int(6, 22), rng.int(0, 1e6));
  }
  debris(g, b.spec.seed ^ 404, 40 + b.spec.depth * 6);
}

/** Every room keeps a fire in its left and right thirds (the staging must read at every light level). */
function ensureTorches(b: Build): void {
  const fires = b.fixtures.filter((f) => f.kind === 'torch' || f.kind === 'brazier');
  for (const [x0, x1] of [
    [16, 210],
    [430, 624],
  ] as const) {
    if (fires.some((f) => f.x >= x0 - 30 && f.x <= x1 + 30)) continue;
    for (let tries = 0; tries < 30; tries++) {
      const x = x0 + Math.round(((x1 - x0) * (tries * 0.618 + 0.3)) % (x1 - x0));
      if (b.isTaken(x - 9, x + 9)) continue;
      sconce(b.g, x, 144);
      b.fixture('torch', x, 142);
      b.take(x - 9, x + 9);
      break;
    }
  }
}

/** Old blood on the walls and floor (undead ichor in the Ossuary), more of it deeper. */
function oldBlood(b: Build, style: string): void {
  const rng = b.fork('oldblood');
  const n = 1 + Math.min(4, b.spec.depth) + (b.spec.roomType === 'elite' || b.spec.roomType === 'boss' ? 2 : 0) + (b.spec.roomType === 'trap' ? 2 : 0);
  for (let i = 0; i < n; i++) {
    const x = rng.int(20, 620);
    if (b.isTaken(x - 4, x + 4)) continue;
    drawWallDrips(b.g, x, rng.int(LEDGE + 20, WALL - 24), rng.int(0, 1e6), 'undead');
  }
  for (let i = 0; i < n; i++) {
    const s = splatDecal(rng.int(0, 1e6), rng.int(4, 8), { dir: rng.range(0, Math.PI * 2), kind: 'undead' });
    b.g.blit(s, rng.int(10, 600), rng.int(WALL + 8, ROOM_H - 30));
  }
  if (style === 'warden' || b.spec.depth >= 2 || b.spec.roomType === 'elite') {
    const y = rng.int(WALL + 30, STAGE.floorY + 10);
    const x = rng.int(80, 500);
    drawSmear(b.g, [[x, y], [x + 40, y + 4], [x + 90, y + 2], [x + 130, y + 8]], 3, rng.int(0, 1e6), 'undead');
  }
}

/** Foreground: a broken column on one side, chains on the other, rubble and skulls along the bottom. */
function ossuaryFront(b: Build, opts: { column?: 'left' | 'right' | 'none'; chains?: boolean } = {}): void {
  const rng = b.fork('front');
  // the foreground varies with the room: a broken column, a heap of the dead, or a gibbet cage hanging close
  const kind = opts.column !== undefined ? 'column' : (['column', 'pile', 'cage', 'column', 'pile', 'cage', 'column', 'cage'] as const)[(b.spec.variant + b.spec.seed) % 8]!;
  if (kind !== 'column') {
    const sideK: 'left' | 'right' = rng.chance(0.5) ? 'left' : 'right';
    const seedK = rng.int(0, 1e6);
    const chainLen = rng.int(40, 80);
    const cx = sideK === 'left' ? rng.int(26, 48) : rng.int(592, 614);
    const ph = rng.range(0, 3);
    const otherChains: [number, number, number, 'hook' | 'bones' | 'none'][] =
      opts.chains === false ? [] : [[sideK === 'left' ? rng.int(600, 630) : rng.int(10, 40), rng.int(150, 210), rng.range(0, 3), 'hook']];
    b.front.push((g, rim, t) => {
      if (kind === 'pile') fgBonePile(g, sideK, rim, seedK);
      else fgCage(g, cx, chainLen, rim, t, ph);
      fgRubble(g, rim, seedK + 3, kind === 'pile' && sideK === 'left' ? 0 : 24, kind === 'pile' && sideK === 'right' ? 0 : 0.2);
      fgChains(g, otherChains, rim, t);
    });
    return;
  }
  const side = opts.column ?? (rng.chance(0.6) ? 'left' : 'right');
  const width = rng.int(38, 50);
  const top = rng.int(86, 120);
  const seed = rng.int(0, 1e6);
  const chainX = side === 'left' ? [rng.int(590, 606), rng.int(612, 624), rng.int(628, 636)] : [rng.int(4, 14), rng.int(20, 34), rng.int(40, 52)];
  const chains: [number, number, number, 'hook' | 'bones' | 'none'][] =
    opts.chains === false
      ? []
      : [
          [chainX[0]!, rng.int(170, 214), rng.range(0, 3), 'hook'],
          [chainX[1]!, rng.int(110, 160), rng.range(0, 3), rng.chance(0.5) ? 'bones' : 'none'],
          [chainX[2]!, rng.int(180, 220), rng.range(0, 3), 'hook'],
        ];
  if (side !== 'none') {
    const nearX = side === 'left' ? rng.int(4, 20) : rng.int(610, 628);
    chains.push([nearX + (side === 'left' ? width + 6 : -width - 6), rng.int(60, 100), rng.range(0, 3), 'none']);
  }
  const skullA = rng.int(width + 10, 120);
  const skullB = rng.int(560, 610);
  b.front.push((g, rim, t) => {
    if (side !== 'none') fgColumn(g, side, width, top, rim, seed);
    fgRubble(g, rim, seed + 3);
    fgSprite(g, SKULL_BIG, side === 'left' ? skullA : 640 - skullA, ROOM_H - 17, rim);
    fgSprite(g, SKULL_BIG, side === 'left' ? skullB : 640 - skullB, ROOM_H - 21, rim);
    fgChains(g, chains, rim, t);
  });
}

function ledgeCandles(b: Build, y: number, count: number, avoid: (x: number) => boolean = () => false): void {
  const rng = b.fork('ledgecandles');
  const flames: Spot[] = [];
  let placed = 0;
  for (let tries = 0; tries < 40 && placed < count; tries++) {
    const x = rng.int(30, 610);
    if (b.isTaken(x - 16, x + 16) || avoid(x)) continue;
    candleCluster(b.g, x, y, rng.int(2, 4), rng.int(0, 1e6), flames);
    b.take(x - 14, x + 14);
    placed++;
  }
  for (const f of flames) b.fixture('candle', f.x, f.y);
}

function floorCandles(b: Build, spots: readonly (readonly [number, number, number])[]): void {
  const flames: Spot[] = [];
  for (const [x, y, n] of spots) candleCluster(b.g, x, y, n, hash3(x, y, b.spec.seed), flames);
  for (const f of flames) b.fixture('candle', f.x, f.y);
}

function cageAndBanners(b: Build, opts: { cageX?: number; banners?: number; style?: 'eye' | 'skull'; bannerXs?: number[] } = {}): void {
  const rng = b.fork('cage');
  if (opts.cageX !== undefined) {
    const cx = opts.cageX;
    const chain = rng.int(38, 62);
    const ph = rng.range(0, 3);
    const occ = rng.chance(0.7) ? 'corpse' : 'skeleton';
    b.animated.push((g, t) => cage(g, cx, -4, chain, t, ph, occ));
  }
  const xs = opts.bannerXs ?? [];
  for (let i = 0; i < (opts.banners ?? 0); i++) {
    const x = xs[i];
    if (x === undefined) break;
    const len = rng.int(62, 80);
    const ph = rng.range(0, 3);
    const style = opts.style ?? 'eye';
    b.animated.push((g, t) => banner(g, x, 2, len, 22, t, ph, style));
  }
}

// ================================================================================================================
// architecture
// ================================================================================================================

/** The style-frame hall: great pointed arch, rose window, mid arcade, bone wall bays, two pillars, candle ledge. */
function roseHall(b: Build): void {
  const g = b.g;
  const rng = b.fork('rose');
  const half = 196 + rng.int(-14, 10);
  const xa = 320 - half;
  const xb = 320 + half;
  const spring = 100;
  const ratio = 0.56;
  const archR = (xb - xa) * ratio;
  farVault(b);
  // rose window, moon behind
  const roseR = rng.int(40, 48);
  const roseY = 40;
  // mid arcade: 2 or 3 arches inside the great arch, skull balustrade
  const nMid = rng.chance(0.65) ? 2 : 3;
  const midSpring = 108;
  const mx0 = xa + 8;
  const mx1 = xb - 8;
  const span = (mx1 - mx0 - 44 * (nMid - 1)) / nMid;
  const mids: { xa: number; xb: number }[] = [];
  for (let i = 0; i < nMid; i++) {
    const a = Math.round(mx0 + 30 + i * (span + 44) - (i === 0 ? 0 : 0));
    mids.push({ xa: a, xb: Math.round(a + span - 30) });
  }
  const top = Math.round(midSpring - 58 * K);
  for (let y = Math.max(0, top); y < WALL - 2; y++) {
    for (let x = mx0; x < mx1; x++) {
      if (mids.some((m) => pointedArch(x, y, m.xa, m.xb, midSpring, 0.6))) continue;
      if (Math.hypot(x + 0.5 - 320, y + 0.5 - roseY) < roseR + 5) continue;
      const pier = !mids.some((m) => x >= m.xa && x < m.xb);
      const n = valueNoise2(x / (9 * K), y / (7 * K), 21);
      const v = pier ? 3.2 + ((x - mx0) % Math.round(40 * K) < 6 * K ? 1 : 0) : 2.6;
      g.set(x, y, ramp('stone', v + n * 1.2 + (bayer4(x, y) - 0.5) * 0.8 - (y < top + 28 * K ? 0.8 : 0)));
    }
  }
  for (const m of mids) {
    g.vline(m.xa - 1, Math.max(0, top), WALL - 2, S[1]!);
    g.vline(m.xb, Math.max(0, top), WALL - 2, S[1]!);
  }
  g.hline(mx0, mx1, midSpring, S[1]!);
  g.hline(mx0, mx1, midSpring + 1, S[4]!);
  const by = Math.round(WALL - 2 - 50 * K);
  for (const m of mids) for (let x = m.xa + 4; x < m.xb - 11; x += 11) g.blit(SKULLS_M[(x / 11) % 3 | 0]!, x, by, { map: dimBone(2) });
  g.hline(mids[0]!.xa, mids[mids.length - 1]!.xb, by + Math.round(7 * K), S[2]!);
  roseWindow(b, 320, roseY, roseR, rng.chance(0.5) ? 12 : 8, 320 + (STAGE.floorY - 84) * 0.22);
  b.shafts.push({ x0: 318, y0: 84, slope: 0.22, w0: 12 * K, spread: 0.16 * K, tint: 'moon' });
  // the main wall around the great arch
  const inArch = (x: number, y: number) => (y >= spring ? x >= xa && x < xb : pointedArch(x, y, xa, xb, spring, ratio));
  wallMasonryRect(b, 0, 0, ROOM_W, LEDGE, inArch);
  archivolt(g, xa, xb, spring, ratio, Math.round(12 * K), K, 'stone', 5, 3);
  void archR;
  // bone wall bays and the ledge
  const pw = 64;
  const p0 = xa - 32;
  const p1 = xb + 32;
  const motif = rng.pick(['cross', 'rosette', 'saltire'] as const);
  const bwTop = LEDGE + Math.round(6 * K);
  const bwBot = WALL - Math.round(10 * K);
  boneWall(b, 0, Math.round(p0 - pw / 2), bwTop, bwBot, b.spec.seed + 11);
  boneWall(b, Math.round(p0 + pw / 2), Math.round(p1 - pw / 2), bwTop, bwBot, b.spec.seed + 12, motif);
  boneWall(b, Math.round(p1 + pw / 2), ROOM_W, bwTop, bwBot, b.spec.seed + 13);
  ledge(b);
  pillar(b, p0, pw, { capital: LEDGE, sconceY: 142 });
  pillar(b, p1, pw, { capital: LEDGE, sconceY: 142 });
  ledgeCandles(b, LEDGE, rng.int(3, 5));
  const cageX = rng.chance(0.6) ? rng.pick([rng.int(200, 250), rng.int(390, 440)]) : undefined;
  const bannerXs = [rng.int(140, 160), rng.int(458, 478)];
  cageAndBanners(b, { cageX, banners: rng.int(1, 2), bannerXs: rng.chance(0.5) ? bannerXs : bannerXs.reverse(), style: rng.chance(0.75) ? 'eye' : 'skull' });
  // remains along the wall foot
  if (rng.chance(0.8)) bonePile(g, rng.int(14, 40), 238, 54, 22, rng.int(0, 1e6));
  if (rng.chance(0.8)) bonePile(g, rng.int(600, 640), 232, 44, 20, rng.int(0, 1e6));
  floorCandles(b, [
    [rng.int(56, 76), 220, rng.int(3, 4)],
    [rng.int(510, 530), 216, rng.int(2, 3)],
  ]);
  cobweb(g, Math.round(p0 + pw / 2) + 1, LEDGE + 1, 10, 'tl', rng.int(0, 1e6), S[5]!);
  ossuaryFront(b);
}

/** Columbarium: a wall of arched burial niches (loculi) with skulls, bones, sealed slabs and candles; high lancets. */
function columbarium(b: Build): void {
  const g = b.g;
  const rng = b.fork('columbarium');
  farVault(b);
  const p0 = rng.int(62, 78);
  const p1 = 640 - rng.int(62, 78);
  const pw = 52;
  // upper wall with a strip of lancet windows
  wallMasonryRect(b, 0, 0, ROOM_W, WALL, undefined, 3.9, 6);
  const nL = rng.int(3, 5);
  const lw = 16;
  const gap = 34;
  const lx0 = 320 - Math.round(((nL - 1) * gap) / 2);
  for (let i = 0; i < nL; i++) lancet(b, lx0 + i * gap, 12, lw, 44, i % 2 && rng.chance(0.5) ? 'violet' : 'moon');
  b.windows.push(...moonWindow(320, 30, 300, 200, 0.42));
  b.shafts.push({ x0: 320, y0: 58, slope: -0.12, w0: (nL * gap) / 2.6, spread: 0.1, tint: 'moon', strength: 0.32 });
  // a string course under the windows
  for (let r = 0; r < 5; r++) g.hline(0, ROOM_W - 1, 62 + r, S[[7, 6, 5, 3, 1][r]!]!);
  // loculi grid
  const cw = 26;
  const ch = 24;
  const gx0 = Math.round(p0 + pw / 2 + 8);
  const gx1 = Math.round(p1 - pw / 2 - 8);
  const cols = Math.floor((gx1 - gx0) / cw);
  const ox = gx0 + Math.floor((gx1 - gx0 - cols * cw) / 2);
  const flames: Spot[] = [];
  for (let row = 0; row < 5; row++) {
    const y0 = 74 + row * ch;
    for (let col = 0; col < cols; col++) {
      const x0 = ox + col * cw + 3;
      const w = cw - 6;
      const h = ch - 6;
      const roll = noise3(col, row, b.spec.seed);
      // opening
      for (let y = y0; y < y0 + h; y++) {
        for (let x = x0; x < x0 + w; x++) {
          if (!roundArch(x, y, x0, x0 + w, y0 + w / 2)) continue;
          g.set(x, y, y < y0 + 3 ? S[0]! : ramp('stone', 1.2 + (y - y0) / h + (bayer4(x, y) - 0.5) * 0.6));
        }
      }
      // lit rim (upper-left) and a sill
      g.hline(x0 - 1, x0 + w, y0 + h, S[6]!);
      g.hline(x0 - 1, x0 + w, y0 + h + 1, S[3]!);
      if (roll < 0.34) g.blit(SKULLS_M[(col + row) % 3]!, x0 + Math.floor((w - 10) / 2), y0 + h - 10, { map: dimBone(2), flipX: roll < 0.17 });
      else if (roll < 0.5) {
        g.blit(SKULLS[(col * 3 + row) % 3]!, x0 + 2, y0 + h - 7, { map: dimBone(2) });
        g.blit(SKULLS[(col + row * 2) % 3]!, x0 + w - 9, y0 + h - 7, { map: dimBone(3) });
      } else if (roll < 0.66) {
        for (let yy = y0 + 8; yy < y0 + h; yy += 3) for (let xx = x0 + 1; xx < x0 + w - 2; xx += 4) {
          g.set(xx, yy, B[3]!);
          g.set(xx + 1, yy, B[2]!);
          g.set(xx, yy + 1, B[1]!);
        }
      } else if (roll < 0.86) {
        // sealed slab with an incised cross (some cracked)
        g.fillRect(x0, y0 + 2, w, h - 2, (x, y) => ramp('stone', 4.8 + (valueNoise2(x / 3, y / 3, col * 7 + row) - 0.5) * 0.8 + (bayer4(x, y) - 0.5) * 0.4));
        g.vline(x0 + Math.floor(w / 2), y0 + 5, y0 + h - 4, S[2]!);
        g.hline(x0 + Math.floor(w / 2) - 3, x0 + Math.floor(w / 2) + 3, y0 + 8, S[2]!);
        g.hline(x0, x0 + w - 1, y0 + 2, S[6]!);
        if (roll > 0.8) crack(g, x0 + rng.int(3, w - 3), y0 + 3, h - 5, rng.int(0, 1e6), S[1]!, S[6]!);
      } else if (roll < 0.94 && flames.length < 7) {
        candleCluster(g, x0 + Math.floor(w / 2), y0 + h, 2, rng.int(0, 1e6), flames, { tall: 0.6 });
      }
    }
  }
  // pillars
  pillar(b, p0, pw, { capital: 74, sconceY: 152 });
  pillar(b, p1, pw, { capital: 74, sconceY: 152 });
  for (const f of flames) b.fixture('candle', f.x, f.y);
  // a bone chandelier hanging in the centre (Sedlec)
  boneChandelier(b, 320, rng.int(40, 56));
  // dressing
  if (rng.chance(0.7)) bonePile(g, rng.int(10, 30), 236, 50, 22, rng.int(0, 1e6));
  if (rng.chance(0.7)) bonePile(g, rng.int(610, 636), 234, 44, 18, rng.int(0, 1e6));
  floorCandles(b, [[rng.int(110, 140), 222, rng.int(2, 4)]]);
  cobweb(g, Math.round(p0 + pw / 2) + 1, 67, 12, 'tl', rng.int(0, 1e6), S[5]!);
  cobweb(g, Math.round(p1 - pw / 2) - 2, 67, 9, 'tr', rng.int(0, 1e6), S[5]!);
  ossuaryFront(b);
}

/** Bone chandelier: femur arms, skull garlands and candles, hanging on a chain from the vault (animated sway). */
function boneChandelier(b: Build, cx: number, chain: number): void {
  const arms = 6;
  const w = 64;
  const flames: Spot[] = [];
  // the chandelier is static in the albedo (heavy, it barely moves); candles become fixtures
  const g = b.g;
  g.vline(cx, 0, chain, ST[2]!);
  for (let y = 0; y < chain; y += 3) g.set(cx, y, ST[4]!);
  const y0 = chain;
  // central skull cluster
  g.blit(SKULL_BIG, cx - 6, y0, { map: dimBone(1) });
  g.blit(SKULLS_M[1]!, cx - 14, y0 + 6, { map: dimBone(2) });
  g.blit(SKULLS_M[2]!, cx + 4, y0 + 6, { map: dimBone(2), flipX: true });
  for (let i = 0; i < arms; i++) {
    const t = i / (arms - 1);
    const ax = Math.round(cx - w / 2 + t * w);
    const ay = y0 + 14 + Math.round(Math.abs(t - 0.5) * 10);
    // femur arm curving out
    g.line(cx + (ax < cx ? -4 : 4), y0 + 12, ax, ay, B[3]!);
    g.line(cx + (ax < cx ? -4 : 4), y0 + 13, ax, ay + 1, B[1]!);
    g.fillRect(ax - 2, ay - 1, 5, 3, B[3]!);
    g.set(ax - 1, ay - 1, B[5]!);
    // candle on the arm
    const h = 6 + (i % 3);
    g.fillRect(ax - 1, ay - 1 - h, 3, h, (px) => (px === ax - 1 ? B[6]! : B[4]!));
    g.set(ax, ay - 2 - h, S[1]!);
    flames.push({ x: ax, y: ay - h - 4 });
  }
  // garland of small skulls hanging below
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const x = Math.round(cx - w / 2 + 4 + t * (w - 8));
    const y = y0 + 22 + Math.round(Math.sin(t * Math.PI) * 10);
    g.blit(SKULLS[i % 3]!, x - 3, y, { map: dimBone(2) });
  }
  g.vline(cx, y0 + 30, y0 + 40, B[2]!);
  g.blit(SKULLS_M[0]!, cx - 5, y0 + 40, { map: dimBone(1) });
  b.take(cx - w / 2 - 4, cx + w / 2 + 4);
  for (const f of flames) b.fixture('candle', f.x, f.y);
}

/** Charnel vault (Sedlec): a ribbed ceiling plane, a wall of bone mosaics, garlands, a skull monstrance, side passages. */
function charnelVault(b: Build): void {
  const g = b.g;
  const rng = b.fork('charnel');
  const ceilY = 46;
  // the ceiling plane in perspective (mirror of the floor): transverse ribs
  const hz = STAGE.horizon;
  for (let y = 0; y < ceilY; y++) {
    const z = (hz - ceilY) / Math.max(1, hz - y);
    const rib = Math.abs(((Math.log(z) / Math.log(1.18)) % 1 + 1) % 1 - 0.5) < 0.12;
    for (let x = 0; x < ROOM_W; x++) {
      const v = rib ? 3.4 + (y / ceilY) * 1.2 : 1.6 + (y / ceilY) * 1.3 + (valueNoise2(x / 14, y / 5, 9) - 0.5) * 0.8;
      g.set(x, y, ramp('stone', v + (bayer4(x, y) - 0.5) * 0.7));
    }
  }
  // the back wall: dark mortar packed with bones
  g.fillRect(0, ceilY, ROOM_W, WALL - ceilY, (x, y) => ramp('stone', 1.4 + (bayer8(x, y) - 0.5) * 0.6 + valueNoise2(x / 20, y / 20, 4) * 0.6));
  // femur-end courses all over, bigger skull courses as bands
  boneWall(b, 0, ROOM_W, ceilY + 4, WALL - Math.round(10 * K), b.spec.seed + 21, 'none', 1);
  // side passages (dark round-arched openings with steps going down and a faint far candle)
  const doorW = 62;
  const doors = [rng.int(52, 78), 640 - rng.int(52, 78)];
  for (const dc of doors) {
    const x0 = dc - doorW / 2;
    const x1 = dc + doorW / 2;
    const spring = 128;
    for (let y = 80; y < WALL; y++) {
      for (let x = x0 - 8; x < x1 + 8; x++) {
        const inner = roundArch(x, y, x0, x1, spring);
        const outer = roundArch(x, y, x0 - 8, x1 + 8, spring);
        if (inner) {
          const depth = (y - 90) / (WALL - 90);
          // steps descending into the dark
          const step = Math.floor((y - 150) / 7);
          let c = S[0]!;
          if (y > 150) c = (y - 150) % 7 === 0 ? S[3]! : ramp('stone', 1 + depth * 0.8 - step * 0.1);
          g.set(x, y, c);
        } else if (outer) {
          const a = Math.atan2(y - spring, x - dc);
          const joint = Math.abs((((a * 8) % 1) + 1) % 1 - 0.5) > 0.44;
          g.set(x, y, joint ? S[2]! : ramp('stone', (x < dc ? 6 : 4) + (bayer4(x, y) - 0.5) * 0.6));
        }
      }
    }
    // a candle far down the passage
    g.fillRect(dc - 1, 158, 2, 5, B[3]!);
    b.fixture('candle', dc, 155);
    b.take(x0 - 8, x1 + 8);
  }
  // garlands: catenaries of skulls hanging across the upper wall
  const anchorsX = [130, 225, 320, 415, 510];
  for (let i = 0; i + 1 < anchorsX.length; i++) {
    const xa = anchorsX[i]!;
    const xb = anchorsX[i + 1]!;
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      const x = Math.round(xa + (xb - xa) * t);
      const y = Math.round(ceilY + 8 + Math.sin(t * Math.PI) * 22);
      g.blit(SKULLS[(k + i) % 3]!, x - 3, y, { map: dimBone(1) });
    }
    g.blit(SKULLS_M[i % 3]!, xa - 5, ceilY + 2, { map: dimBone(0) });
  }
  g.blit(SKULLS_M[2]!, anchorsX[anchorsX.length - 1]! - 5, ceilY + 2, { map: dimBone(0) });
  // the monstrance: rays of femurs around a ring of skulls, a crowned big skull in the middle
  const mx = 320;
  const my = 132;
  g.fillEllipse(mx - 50, my - 46, 101, 93, S[1]!);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r0 = 30;
    const r1 = 46 + (i % 2) * 4;
    g.line(Math.round(mx + Math.cos(a) * r0), Math.round(my + Math.sin(a) * r0 * 0.92), Math.round(mx + Math.cos(a) * r1), Math.round(my + Math.sin(a) * r1 * 0.92), i % 2 ? B[2]! : B[3]!);
    g.set(Math.round(mx + Math.cos(a) * r1), Math.round(my + Math.sin(a) * r1 * 0.92), B[4]!);
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.blit(SKULLS_M[i % 3]!, Math.round(mx + Math.cos(a) * 22 - 5), Math.round(my + Math.sin(a) * 20 - 5), { map: dimBone(1) });
  }
  g.blit(SKULL_BIG, mx - 6, my - 5);
  // crown of finger bones
  for (let i = -2; i <= 2; i++) g.vline(mx + i * 3, my - 10 - Math.abs(i % 2) * 2, my - 6, B[4]!);
  // an offering shelf under it with candles
  ledge(b, my + 50, mx - 40, mx + 40);
  const mFlames: Spot[] = [];
  candleCluster(g, mx - 22, my + 50, 3, 61, mFlames);
  candleCluster(g, mx + 24, my + 50, 2, 62, mFlames);
  for (const f of mFlames) b.fixture('candle', f.x, f.y);
  // bell-shaped skull pyramids standing at the wall foot
  for (const px of [rng.int(170, 196), rng.int(444, 470)]) skullPyramid(b, px, WALL + 4, 46, 52);
  // torches on the wall between the doors and the pyramids
  for (const tx of [doors[0]! + 64, doors[1]! - 64]) {
    sconce(g, tx, 140);
    b.fixture('torch', tx, 138);
    b.take(tx - 8, tx + 8);
  }
  // a narrow grille high in the wall: moonlight
  const gx = rng.pick([250, 390]);
  g.fillRect(gx - 9, ceilY + 2, 18, 12, T[3]!);
  for (let x = gx - 8; x < gx + 9; x += 3) g.vline(x, ceilY + 2, ceilY + 13, S[0]!);
  g.hline(gx - 10, gx + 9, ceilY + 1, S[5]!);
  for (let y = ceilY + 2; y < ceilY + 14; y++) for (let x = gx - 9; x < gx + 9; x++) if (g.get(x, y) === T[3]) b.emissive[y * ROOM_W + x] = 1;
  b.windows.push(...moonWindow(gx, ceilY + 8, gx + 40, 160, 0.35));
  b.shafts.push({ x0: gx, y0: ceilY + 14, slope: 0.18, w0: 8, spread: 0.12, tint: 'moon', strength: 0.34 });
  ossuaryFront(b, { column: rng.chance(0.5) ? 'none' : 'right' });
}

/** Bell-shaped pyramid of skulls (Sedlec corners). */
function skullPyramid(b: Build, cx: number, baseY: number, w: number, h: number): void {
  const g = b.g;
  for (let y = baseY - h; y < baseY; y++) {
    const t = (y - (baseY - h)) / h;
    const hw = (w / 2) * Math.sqrt(t) * (0.7 + 0.3 * t);
    for (let x = Math.floor(cx - hw); x <= cx + hw; x++) g.set(x, y, S[1]!);
  }
  for (let y = baseY - 9; y > baseY - h; y -= 8) {
    const t = (y - (baseY - h)) / h;
    const hw = (w / 2) * Math.sqrt(Math.max(0, t)) * (0.7 + 0.3 * t);
    for (let x = cx - hw + 2; x < cx + hw - 8; x += 9) g.blit(SKULLS_M[Math.abs(Math.round(x + y)) % 3]!, Math.round(x), y, { map: dimBone(y < baseY - h / 2 ? 2 : 1) });
  }
  g.blit(SKULLS_M[0]!, cx - 5, baseY - h - 4, { map: dimBone(1) });
  // iron cross on top
  g.vline(cx, baseY - h - 16, baseY - h - 4, ST[3]!);
  g.hline(cx - 3, cx + 3, baseY - h - 12, ST[3]!);
  g.set(cx - 3, baseY - h - 12, ST[5]!);
}

/** Collapsed crypt: a wall breached into the earth (roots, a buried coffin), a snapped pillar, a ceiling hole. */
function collapsedCrypt(b: Build): void {
  const g = b.g;
  const rng = b.fork('collapsed');
  farVault(b);
  const exit = b.spec.roomType === 'exit';
  const holeX = exit ? PROP_ANCHOR.x : rng.int(170, 250);
  // the breach on the right side of the wall (left of the stage when the ladder hangs on the right)
  const bx0 = exit ? rng.int(120, 150) : rng.int(370, 410);
  const bx1 = exit ? rng.int(290, 320) : rng.int(540, 580);
  // the breach follows the masonry: whole blocks knocked out of a smooth region, so its edge is stepped brick
  const shape = (x: number, y: number) => {
    if (x < bx0 - 30 || x > bx1 + 30) return false;
    const cx = (bx0 + bx1) / 2;
    const hw = (bx1 - bx0) / 2;
    const top = 56 + fbm2(x / 14, 0, 31) * 36;
    const side = Math.abs(x - cx) / hw;
    return y > top + side * side * 40 && side < 1 + (fbm2(y / 10, 4, 32) - 0.5) * 0.35 && y < WALL - 4;
  };
  const bw = Math.round(22 * K);
  const bh = Math.round(9 * K);
  const block = (x: number, y: number) => {
    const row = Math.floor(y / bh);
    const off = (((row * Math.round(13 * K)) % bw) + bw) % bw;
    const col = Math.floor((x + off) / bw);
    return { cx: col * bw - off + bw / 2, cy: row * bh + bh / 2, row, col };
  };
  const breach = (x: number, y: number) => {
    if (y >= WALL) return false;
    const k = block(x, y);
    return shape(k.cx, k.cy) || (shape(x, y) && noise3(k.col, k.row, 33) < 0.5);
  };
  // masonry everywhere else, a bone wall bay on the left
  wallMasonryRect(b, 0, 0, ROOM_W, WALL, (x, y) => breach(x, y), 3.9, 8);
  const pL = exit ? rng.int(370, 390) : rng.int(54, 70);
  const pM = exit ? rng.int(560, 590) : rng.int(300, 330);
  boneWall(b, Math.round(pL + 26), Math.round(pM - 26), LEDGE + 9, WALL - 15, b.spec.seed + 31, rng.chance(0.5) ? 'cross' : 'none', 1);
  ledge(b, LEDGE, Math.round(pL + 26), Math.round(pM - 26));
  // earth behind the wall: strata of packed soil, stones, a shadow under the broken course above
  const hcx = Math.round((bx0 + bx1) / 2);
  const hollow = (x: number, y: number) => ((x - hcx) / 26) ** 2 + ((y - 150) / 34) ** 2 < 1 + (fbm2(x / 6, y / 6, 35) - 0.5) * 0.8;
  for (let y = 40; y < WALL; y++) {
    for (let x = bx0 - 30; x < bx1 + 30; x++) {
      if (!breach(x, y)) continue;
      const n = fbm2(x / 8, y / 6, 33);
      const stratum = Math.floor((y + fbm2(x / 30, 0, 36) * 10) / 9) % 3;
      let c = ramp('rust', 1.8 + stratum * 0.45 + n * 1.2 + (bayer4(x, y) - 0.5) * 0.6);
      if (noise3(x >> 2, y >> 2, 34) < 0.06) c = noise3(x, y, 37) < 0.5 ? S[5]! : S[3]!;
      // the shadow cast by the broken course above the hole
      if (!breach(x, y - 3) || !breach(x, y - 6)) c = !breach(x, y - 2) ? R[0]! : ramp('rust', 1);
      // the tunnel dug into it: a ragged mouth dithering to black
      if (hollow(x, y)) {
        const d = Math.hypot((x - hcx) / 26, (y - 150) / 34);
        c = d > 0.85 ? (bayer4(x, y) < 0.5 ? R[0]! : S[0]!) : S[0]!;
      }
      g.set(x, y, c);
    }
  }
  // broken block edges: the lit tops and dark undersides of the stones that remain around the hole
  for (let y = 40; y < WALL; y++) {
    for (let x = bx0 - 30; x < bx1 + 30; x++) {
      if (breach(x, y)) continue;
      if (breach(x, y + 1) && !breach(x, y - 1)) g.set(x, y, S[2]!);
      else if (breach(x - 1, y) && bayer4(x, y) < 0.5) g.set(x, y, S[6]!);
      else if (breach(x + 1, y)) g.set(x, y, S[1]!);
    }
  }
  // buried coffin end jutting out of the earth
  const cx0 = bx0 + 8;
  g.fillPolygon(
    [
      [cx0, 150],
      [cx0 + 26, 146],
      [cx0 + 30, 168],
      [cx0 + 2, 172],
    ],
    (x, y) => (breach(x, y) && !hollow(x, y) ? ramp('rust', 3 + (valueNoise2(x / 1.5, y / 6, 13) - 0.3) * 1.4 - (x - cx0) / 30) : 0),
  );
  for (let x = cx0 + 1; x <= cx0 + 28; x++) {
    const y = Math.round(158 - ((x - cx0 - 1) * 3) / 27);
    if (breach(x, y) && !hollow(x, y)) g.set(x, y, ST[2]!);
  }
  if (breach(cx0 + 15, 165)) g.blit(SKULLS_M[1]!, cx0 + 10, 160, { map: dimBone(1) });
  // bones embedded
  for (let i = 0; i < 10; i++) {
    const x = rng.int(bx0, bx1);
    const y = rng.int(90, WALL - 10);
    if (!breach(x, y) || !breach(x + 8, y + 2)) continue;
    g.line(x, y, x + 7, y + rng.int(-2, 2), B[3]!);
    g.set(x, y, B[4]!);
  }
  // roots hanging into the room from the top of the breach
  for (let i = 0; i < 9; i++) {
    let x = rng.int(bx0, bx1);
    let y = 60 + rng.int(0, 30);
    const len = rng.int(30, 90);
    for (let k = 0; k < len; k++) {
      g.set(Math.round(x), y, k < len * 0.6 ? R[3]! : R[2]!);
      if (k < len * 0.3) g.set(Math.round(x) + 1, y, R[1]!);
      x += rng.jitter(0.6);
      y += 1;
      if (y >= WALL) break;
    }
  }
  b.take(bx0 - 20, bx1 + 20);
  // a pillar snapped mid-height, its drum lying on the floor
  pillar(b, pM, 52, { broken: rng.int(60, 90) });
  pillar(b, pL, 52, { capital: LEDGE, sconceY: 146 });
  const dx = exit ? rng.int(40, 80) : rng.int(430, 500);
  drumOnFloor(g, dx, WALL + 6);
  // rubble at the foot of the breach
  rubbleHeap(g, Math.round((bx0 + bx1) / 2), WALL + 2, bx1 - bx0 + 30, 26, rng.int(0, 1e6));
  // the hole in the vault, moonlight falling straight down
  for (let y = 0; y < 26; y++) {
    for (let x = holeX - 40; x < holeX + 40; x++) {
      const hw = 30 - y * 0.6 + (fbm2(x / 6, y / 3, 41) - 0.5) * 16;
      if (Math.abs(x - holeX) < hw) g.set(x, y, y < 8 ? T[1]! : S[0]!);
      else if (Math.abs(x - holeX) < hw + 2) g.set(x, y, S[5]!);
    }
  }
  b.emissiveWhere(holeX - 40, 0, holeX + 40, 8, (c) => c === T[1]);
  b.windows.push(...moonWindow(holeX, 4, holeX + 6, 190, 0.5));
  b.shafts.push({ x0: holeX, y0: 6, slope: 0.03, w0: 22, spread: 0.08, tint: 'moon', strength: 0.4 });
  // dirt still trickling
  const tx = holeX + rng.int(-10, 10);
  b.fixture('drip', tx, 20);
  b.animated.push((gg, t) => {
    for (let y = 20; y < WALL + 20; y += 1) {
      const ph = (Math.floor(stepTime(t, 10) / 100) * 7 + y) % 9;
      if (ph < 2) gg.set(tx + (y % 5 === 0 ? 1 : 0), y, R[3]!);
    }
  });
  cobweb(g, Math.round(pL + 27), LEDGE + 10, 12, 'tl', rng.int(0, 1e6), S[5]!);
  ossuaryFront(b, { column: exit ? 'left' : 'right' });
}

function drumOnFloor(g: PixelBuffer, cx: number, y: number): void {
  // a column drum lying on its side, seen end-on on the left: an ellipse face + the shaft
  const len = 54;
  const r = 13;
  g.fillRect(cx, y - r * 2, len, r * 2, (x, yy) => ramp('stone', 6.5 - ((yy - (y - r * 2)) / (r * 2)) * 3 + (bayer4(x, yy) - 0.5) * 0.8));
  g.hline(cx, cx + len - 1, y - r * 2, S[7]!);
  g.fillEllipse(cx - 8, y - r * 2, 16, r * 2 + 1, (x, yy) => ramp('stone', 5.2 + (valueNoise2(x / 2, yy / 2, 3) - 0.5) + (bayer4(x, yy) - 0.5) * 0.5));
  g.strokeEllipse(cx - 8, y - r * 2, 16, r * 2 + 1, S[3]!);
  g.fillEllipse(cx - 4, y + 1, len + 8, 5, S[1]!);
}

function rubbleHeap(g: PixelBuffer, cx: number, baseY: number, w: number, h: number, seed: number): void {
  const rng = prng(seed);
  for (let i = 0; i < 40; i++) {
    const t = rng.next();
    const x = cx + (rng.next() - 0.5) * w;
    const top = baseY - h * Math.max(0, 1 - Math.abs((x - cx) / (w / 2))) ** 0.8;
    const y = rng.range(top, baseY);
    const s = rng.int(3, 9);
    g.fillPolygon(
      [
        [x - s, y + s * 0.5],
        [x - s * 0.4, y - s * 0.6],
        [x + s * 0.7, y - s * 0.4],
        [x + s, y + s * 0.5],
      ],
      (px, py) => ramp('stone', (py < y - s * 0.2 ? 6 : px > x ? 3.5 : 4.5) + t * 0.6 + (bayer4(px, py) - 0.5) * 0.5),
    );
  }
}

// ---- boss arenas -----------------------------------------------------------------------------------------------

/** Hall of the Bone Warden: an arch of bone voussoirs over a skull-packed alcove and the warden's empty throne. */
function wardenHall(b: Build): void {
  const g = b.g;
  const rng = b.fork('warden');
  farVault(b);
  wallMasonryRect(b, 0, 0, ROOM_W, WALL, undefined, 3.8, 12);
  const xa = 200;
  const xb = 440;
  const spring = 138;
  const ratio = 0.52;
  const apex = archApex(xa, xb, spring, ratio);
  // the alcove behind: densely stacked skulls, darker than the side walls
  const mcx = 320;
  fillPointedArea(b, xa, xb, spring, ratio, S[1]!);
  for (let y = Math.floor(apex) + 4; y < WALL - 8; y += 10) {
    for (let x = xa + ((y / 10) % 2 ? 5 : 0); x < xb - 8; x += 11) {
      if (!pointedArch(x, y, xa, xb, spring, ratio) || !pointedArch(x + 10, y, xa, xb, spring, ratio)) continue;
      // a dark recess behind the throne so its silhouette stands clear of the skull wall
      if (x + 10 > mcx - 52 && x < mcx + 52 && y > 50) continue;
      g.blit(SKULLS_M[Math.abs(x * 7 + y) % 3]!, x, y + rng.int(-1, 1), { map: dimBone(y < 70 ? 3 : 2), flipX: (x + y) % 2 === 0 });
    }
  }
  g.fillRect(mcx - 52, 50, 104, WALL - 50, (x, y) => ramp('stone', 0.6 + (y - 50) / 220 + (bayer4(x, y) - 0.5) * 0.5));
  // the warden's throne, empty: a colossal seat of bone the boss rose from (architecture: static, dimmed, cracked)
  wardenThrone(g, mcx, WALL - 2);
  // bones that fell out of the wall
  bonePile(g, mcx - 30, WALL + 8, 90, 16, rng.int(0, 1e6), 1);
  bonePile(g, mcx + 52, WALL + 6, 60, 12, rng.int(0, 1e6), 1);
  // the arch: voussoirs of packed bone, a row of skulls on its outer moulding, a colossal keystone skull
  archivolt(g, xa, xb, spring, ratio, 20, K, 'bone', 3, 9);
  const r = (xb - xa) * ratio;
  for (const side of [-1, 1]) {
    const cx = side < 0 ? xb - r : xa + r;
    for (let a = 0; a < 1; a += 0.055) {
      const ang = side < 0 ? Math.PI + a * 1.6 : -a * 1.6;
      const px = cx + Math.cos(ang) * (r + 24);
      const py = spring + Math.sin(ang) * (r + 24);
      if (side < 0 ? px > mcx - 8 : px < mcx + 8) continue;
      if (py > spring) continue;
      g.blit(SKULLS_M[Math.round(a * 20) % 3]!, Math.round(px) - 5, Math.round(py) - 5, { map: dimBone(1) });
    }
  }
  colossalSkull(g, mcx, Math.round(apex) + 4, 0);
  for (const xx of [xa - 26, xb + 6]) g.fillRect(xx, spring, 20, WALL - spring, (x, y) => ramp('bone', (x < xx + 10 ? 3 : 2) + (bayer4(x, y) - 0.5) * 0.6 - (y % 13 === 0 ? 1.5 : 0)));
  // side walls: skull courses and pillars, bone braziers at the foot
  boneWall(b, 0, 96, LEDGE + 9, WALL - 15, b.spec.seed + 41, 'none');
  boneWall(b, 544, ROOM_W, LEDGE + 9, WALL - 15, b.spec.seed + 42, 'none');
  ledge(b, LEDGE, 0, 110);
  ledge(b, LEDGE, 530, ROOM_W);
  pillar(b, 122, 52, { capital: LEDGE, sconceY: 146 });
  pillar(b, 518, 52, { capital: LEDGE, sconceY: 146 });
  b.take(xa - 30, xb + 30);
  for (const x of [38, 602]) {
    const f = brazier(g, x, WALL + 18, 44, 'bone');
    b.fixture('brazier', f.x, f.y, 4);
  }
  ledgeCandles(b, LEDGE, 2);
  cageAndBanners(b, { banners: 2, bannerXs: [146, 474], style: 'skull' });
  b.animated.push((gg, t) => cage(gg, 176, -4, 56, t, 1.2, 'skeleton'));
  b.animated.push((gg, t) => cage(gg, 466, -4, 44, t, 0.4, 'corpse'));
  b.windows.push(...moonWindow(200, -10, 260, 220, 0.3));
  b.shafts.push({ x0: 170, y0: 0, slope: 0.35, w0: 18, spread: 0.08, tint: 'moon', strength: 0.22 });
  b.anchors = defaultAnchors(undefined, { x: 320, y: WALL });
  ossuaryFront(b, { column: 'left' });
}

/** The Bone Warden's empty throne: a dais of skulls, a seat, armrests ending in great skulls, a femur-pillared back. */
function wardenThrone(g: PixelBuffer, cx: number, base: number): void {
  const bone = (v: number, x: number, y: number) => ramp('bone', v + 0.6 + (bayer4(x, y) - 0.5) * 0.5);
  // dais: three steps of packed skulls
  for (let s = 0; s < 3; s++) {
    const w = 150 - s * 26;
    const y1 = base - s * 9;
    g.fillRect(cx - w / 2, y1 - 9, w, 9, (x, y) => (y === y1 - 9 ? B[3]! : bone(1.4 - (x - cx) / w, x, y)));
    for (let x = cx - w / 2 + 2; x < cx + w / 2 - 9; x += 10) g.blit(SKULLS[(x + s) % 3]!, x, y1 - 8, { map: dimBone(2) });
  }
  const seatY = base - 30;
  // the back: a fan of great femurs rising behind the seat, a rosette of skulls, a crowned skull crest
  for (let i = -5; i <= 5; i++) {
    const x = cx + i * 7;
    const top = seatY - 92 + Math.abs(i) * 6;
    for (let y = top; y < seatY; y++) {
      g.set(x - 1, y, bone(1, x, y));
      g.set(x, y, bone(i <= 0 ? 2.6 : 1.8, x, y));
      g.set(x + 1, y, bone(i <= 0 ? 2 : 1.4, x, y));
      g.set(x + 2, y, B[0]!);
    }
    g.fillRect(x - 2, top - 3, 5, 4, (px, py) => bone(px < x ? 3 : 2, px, py));
    g.set(x - 1, top - 3, B[4]!);
  }
  const ry = seatY - 58;
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    g.blit(SKULLS_M[k % 3]!, Math.round(cx + Math.cos(a) * 18 - 5), Math.round(ry + Math.sin(a) * 15 - 5), { map: dimBone(2) });
  }
  g.blit(SKULL_BIG, cx - 6, ry - 5, { map: dimBone(1) });
  for (let i = -2; i <= 2; i++) g.vline(cx + i * 3, seatY - 112 - (i % 2 === 0 ? 4 : 0), seatY - 104, B[2]!);
  // seat and armrests ending in great skulls
  g.fillRect(cx - 44, seatY, 88, 8, (x, y) => (y === seatY ? B[3]! : bone(1.6 - (x - cx) / 120, x, y)));
  for (const side of [-1, 1]) {
    const ax = cx + side * 50;
    g.fillRect(Math.min(ax, ax - side * 14) - (side > 0 ? 0 : 0), seatY - 18, 14, 28, (x, y) => bone(side < 0 ? 2.2 : 1.4, x, y));
    g.blit(SKULL_BIG, ax - 6 + (side > 0 ? 1 : -1), seatY - 30, { map: dimBone(1), flipX: side > 0 });
  }
  // cracks and a few bones fallen from the seat
  g.line(cx - 10, seatY - 80, cx - 4, seatY - 40, B[0]!);
  g.line(cx - 4, seatY - 40, cx - 8, seatY - 10, B[0]!);
  g.line(cx + 22, seatY - 70, cx + 18, seatY - 30, B[0]!);
}

function fillPointedArea(b: Build, xa: number, xb: number, spring: number, ratio: number, c: number): void {
  const apex = Math.floor(archApex(xa, xb, spring, ratio));
  for (let y = Math.max(0, apex); y < WALL; y++) for (let x = xa; x < xb; x++) if (pointedArch(x, y, xa, xb, spring, ratio)) b.g.set(x, y, c);
}

/** A colossal skull (procedural, ~38 px): keystone of the warden's arch. */
function colossalSkull(g: PixelBuffer, cx: number, cy: number, dim: number): void {
  const w = 38;
  const h = 34;
  for (let y = -h / 2; y < h / 2; y++) {
    for (let x = -w / 2; x < w / 2; x++) {
      const cranium = (x / (w / 2)) ** 2 + ((y + 3) / (h / 2.2)) ** 2 < 1;
      const jaw = Math.abs(x) < w * 0.3 && y > 6 && y < h / 2;
      if (!cranium && !jaw) continue;
      const lx = -x / (w / 2) - (y + 3) / (h / 2.2);
      let c = ramp('bone', 4 - dim + lx * 0.9 + (bayer4(x, y) - 0.5) * 0.4);
      const eyeL = ((x + 9) / 6) ** 2 + ((y - 1) / 5.5) ** 2 < 1;
      const eyeR = ((x - 9) / 6) ** 2 + ((y - 1) / 5.5) ** 2 < 1;
      const nose = Math.abs(x) < 2.5 - (y - 8) * 0.3 && y > 6 && y < 12;
      if (eyeL || eyeR || nose) c = S[0]!;
      if (y > 13 && y < 15 && Math.abs(x) < w * 0.3) c = S[0]!;
      if (y >= 13 && Math.abs(x) < w * 0.3 && Math.round(x) % 3 === 0) c = ramp('bone', 2 - dim);
      g.set(cx + x, cy + y, c);
    }
  }
  // cracks
  g.line(cx - 4, cy - 14, cx - 1, cy - 6, ramp('bone', 1));
  g.line(cx - 1, cy - 6, cx - 3, cy - 2, ramp('bone', 1));
}

/** Rat Mother's nest: sewer culverts spilling filth, rat holes with eyes, a mound of rags, straw and gnawed bones. */
function ratNest(b: Build): void {
  const g = b.g;
  const rng = b.fork('nest');
  b.fog = { color: SK[4]!, back: 1.1, front: 1, maxAlpha: 0.45 };
  b.ambient = { crypt: [0.1, 0.12, 0.13], pitch: [0.045, 0.055, 0.07] };
  farVault(b, 0, ROOM_W, 100);
  // brick vault: dark rust/stone bricks, slimy moss streaks
  for (let y = 0; y < WALL; y++) {
    for (let x = 0; x < ROOM_W; x++) {
      const brick = masonry(x, y, 51, 3.4 - (y < 50 ? (50 - y) / 30 : 0), K * 0.8, (x >> 6) % 3 === 0 ? 'stone' : 'rust', 18, 7);
      const moss = fbm2(x / 12, y / 30, 52) > 0.6 && valueNoise2(x / 3, y / 18, 53) > 0.45;
      g.set(x, y, moss ? ramp('sick', 1.5 + fbm2(x / 4, y / 4, 54) * 1.6 + (bayer4(x, y) - 0.5) * 0.6) : brick);
    }
  }
  // culverts: round openings with filth pouring out
  const culverts = [
    [92, 64],
    [320, 96],
    [548, 64],
  ] as const;
  for (const [cx, w] of culverts) {
    const x0 = cx - w / 2;
    const x1 = cx + w / 2;
    const spring = WALL - Math.round(w * 0.45);
    for (let y = spring - w / 2 - 10; y < WALL; y++) {
      for (let x = x0 - 9; x < x1 + 9; x++) {
        const inner = roundArch(x, y, x0, x1, spring);
        const ring = roundArch(x, y, x0 - 9, x1 + 9, spring);
        if (inner) g.set(x, y, y > WALL - 10 ? ramp('sick', 2.5 + (bayer4(x, y) - 0.5)) : S[0]!);
        else if (ring) {
          const a = Math.atan2(y - spring, x - cx);
          const joint = Math.abs((((a * 9) % 1) + 1) % 1 - 0.5) > 0.42;
          g.set(x, y, joint ? S[1]! : ramp('stone', (x < cx ? 5 : 3.5) + (bayer4(x, y) - 0.5) * 0.6));
        }
      }
    }
    // eyes in the dark of the culvert: the brood watching (emissive glints)
    const eyeRng = prng(cx * 13 + 1);
    for (let i = 0; i < (w > 80 ? 14 : 4); i++) {
      const ex = Math.round(cx + eyeRng.jitter(w / 2 - 8));
      const ey = Math.round(spring + eyeRng.range(-w * 0.25, w * 0.4));
      if (!roundArch(ex, ey, x0 + 3, x1 - 4, spring) || ey > WALL - 12 || g.get(ex, ey) !== S[0]) continue;
      for (const dx of [0, 3]) {
        g.set(ex + dx, ey, eyeRng.chance(0.3) ? BL[7]! : BL[6]!);
        b.emissive[ey * ROOM_W + ex + dx] = 1;
      }
    }
    // a grate in the side culverts
    if (w < 80) for (let x = x0 + 4; x < x1 - 2; x += 6) g.vline(x, spring - w / 2 + 4, WALL - 2, ST[2]!);
    // filth spill down onto the floor (animated flow in the albedo)
    const sx = cx - 6;
    b.animated.push((gg, t) => {
      const f = Math.floor(stepTime(t, 10) / 100);
      for (let y = WALL - 10; y < WALL + 22; y++) {
        for (let x = sx; x < sx + 12; x++) {
          const k = (y - (WALL - 10)) / 32;
          const hw = 6 - k * 2;
          if (Math.abs(x - (sx + 6)) > hw) continue;
          const v = (noise3(x, y - f * 2, 3) + k) * 3;
          gg.set(x, y, ramp('sick', 2 + (v % 3) * 0.6));
        }
      }
    });
    b.fixture('drip', cx, WALL - 8);
    b.take(x0 - 9, x1 + 9);
  }
  // rat holes with glinting eyes (emissive blood glints)
  for (let i = 0; i < 7; i++) {
    const x = rng.int(20, 620);
    if (b.isTaken(x - 8, x + 8)) continue;
    const y = WALL - rng.int(2, 6);
    g.fillEllipse(x - 5, y - 6, 10, 9, S[0]!);
    g.hline(x - 5, x + 4, y + 2, S[4]!);
    if (rng.chance(0.7)) {
      g.set(x - 2, y - 2, BL[6]!);
      g.set(x + 1, y - 2, BL[6]!);
      b.emissive[(y - 2) * ROOM_W + x - 2] = 1;
      b.emissive[(y - 2) * ROOM_W + x + 1] = 1;
    }
  }
  // wet floor with puddles
  perspectiveFloor(
    g,
    46,
    (x, y, t) => {
      const wet = fbm2(x / 30, y / 6, 61);
      if (wet > 0.62) return ramp('sick', 1.4 + (wet - 0.62) * 6 + (bayer4(x, y) - 0.5) * 0.5);
      return ramp('stone', 3.4 + ((t.seed % 100) / 100 - 0.5) + (valueNoise2(x / 6, y / 3, t.seed % 41) - 0.5) * 0.7 + (bayer4(x, y) - 0.5) * 0.5);
    },
    { lip: () => S[4]! },
  );
  wallFootShadow(g);
  // the nest: rags, straw, bones, a gnawed carcass
  const nx = 320;
  const ny = WALL + 14;
  for (let y = ny - 40; y < ny + 8; y++) {
    for (let x = nx - 120; x < nx + 120; x++) {
      const dx = (x - nx) / 120;
      const dy = (ny - y) / 40;
      if (dx * dx + dy * dy * 1.3 > 1 + (fbm2(x / 6, y / 5, 62) - 0.5) * 0.5) continue;
      const n = valueNoise2(x / 3, y / 2, 63);
      let c = n < 0.35 ? ramp('bone', 2 + n * 3) : n < 0.6 ? ramp('stone', 3 + n * 2) : ramp('rust', 2 + (n - 0.6) * 4);
      if (dy > 0.75) c = ramp('rust', 1.5);
      g.set(x, y, c);
    }
  }
  for (let i = 0; i < 60; i++) {
    const x = nx + rng.jitter(110);
    const y = ny - rng.range(0, 36) * Math.sqrt(Math.max(0, 1 - ((x - nx) / 120) ** 2));
    const a = rng.jitter(1.2);
    const len = rng.int(4, 12);
    g.line(Math.round(x), Math.round(y), Math.round(x + Math.cos(a) * len), Math.round(y + Math.sin(a) * len * 0.5), rng.chance(0.5) ? B[3]! : B[2]!);
  }
  for (let i = 0; i < 8; i++) g.blit(SKULLS_M[i % 3]!, nx + rng.int(-100, 90), ny - rng.int(6, 30), { map: dimBone(rng.int(1, 2)) });
  // hanging meat
  for (const [x, len] of [
    [rng.int(170, 210), rng.int(50, 70)],
    [rng.int(430, 470), rng.int(40, 70)],
  ] as const) {
    const ph = rng.range(0, 3);
    b.animated.push((gg, t) => backChain(gg, x, 0, len, t, ph, 'meat'));
  }
  // blight lamps and a torch
  for (const x of [236, 404]) {
    g.fillRect(x - 3, 118, 7, 9, (px) => (px === x - 3 ? SK[5]! : SK[4]!));
    g.hline(x - 4, x + 4, 117, ST[3]!);
    g.hline(x - 4, x + 4, 127, ST[3]!);
    g.vline(x, 100, 116, ST[2]!);
    b.emissiveWhere(x - 3, 118, x + 4, 127, (c) => c === SK[5] || c === SK[4]);
    b.fixture('blightlamp', x, 122);
  }
  sconce(g, 30, 140);
  b.fixture('torch', 30, 138);
  b.anchors = defaultAnchors(undefined, { x: 320, y: WALL });
  ossuaryFront(b, { column: 'right' });
}

/** Choir of Teeth: tiers of skull choristers with open jaws, an organ of femurs, a jawbone arch, ghost-fire. */
function toothChoir(b: Build): void {
  const g = b.g;
  const rng = b.fork('choir');
  b.ambient = { crypt: [0.09, 0.11, 0.17], pitch: [0.04, 0.05, 0.09] };
  b.fog = { color: T[5]!, back: 1, front: 0.9, maxAlpha: 0.4 };
  farVault(b);
  wallMasonryRect(b, 0, 0, ROOM_W, 70, undefined, 3.6, 14);
  // apse darkness behind the organ
  g.fillRect(0, 70, ROOM_W, WALL - 70, (x, y) => ramp('stone', 1.6 + (bayer8(x, y) - 0.5) * 0.6 + valueNoise2(x / 30, y / 20, 4) * 0.5));
  // organ of femurs: pipes of bone, tallest in the middle, skull caps
  const pipes = 17;
  for (let i = 0; i < pipes; i++) {
    const t = i / (pipes - 1);
    const x = Math.round(320 - 92 + t * 184);
    const h = Math.round(70 + Math.cos((t - 0.5) * Math.PI) * 70);
    const top = 160 - h;
    for (let y = top; y < 160; y++) {
      g.set(x, y, B[1]!);
      g.set(x + 1, y, B[3]!);
      g.set(x + 2, y, B[4]!);
      g.set(x + 3, y, B[3]!);
      g.set(x + 4, y, B[2]!);
      g.set(x + 5, y, B[1]!);
      if ((y - top) % 22 === 0) g.hline(x, x + 5, y, B[5]!);
    }
    // mouth of the pipe: a small skull with an open jaw
    g.fillRect(x + 1, 160 - Math.round(h * 0.25), 4, 3, S[0]!);
    g.fillEllipse(x - 1, top - 6, 8, 8, B[3]!);
    g.set(x + 1, top - 3, S[0]!);
    g.set(x + 4, top - 3, S[0]!);
  }
  g.fillRect(212, 160, 216, 14, (x, y) => (y === 160 ? B[4]! : ramp('rust', 2.5 + (bayer4(x, y) - 0.5))));
  // the jawbone arch framing the organ: an inverted mandible with teeth along its inside
  const ja = 200;
  const jb = 440;
  for (let y = 0; y < WALL; y++) {
    for (let x = ja - 16; x < jb + 16; x++) {
      const outer = roundArch(x, y, ja - 16, jb + 16, 150);
      const inner = roundArch(x, y, ja, jb, 150);
      if (outer && !inner) {
        const lx = x < 320 ? 1 : -0.6;
        g.set(x, y, ramp('bone', 3 + lx * 0.6 + (valueNoise2(x / 4, y / 4, 5) - 0.5) * 0.6 + (bayer4(x, y) - 0.5) * 0.4));
      }
    }
  }
  // teeth on the inside edge: big molars and fangs pointing inward
  for (let i = 0; i < 22; i++) {
    const a = Math.PI + ((i + 0.5) / 22) * Math.PI;
    const r = 120;
    const x = 320 + Math.cos(a) * r;
    const y = 150 + Math.sin(a) * r;
    const len = i % 4 === 1 ? 14 : 9;
    const tipx = 320 + Math.cos(a) * (r - len);
    const tipy = 150 + Math.sin(a) * (r - len);
    const nx = -Math.sin(a) * 3;
    const ny = Math.cos(a) * 3;
    g.fillPolygon(
      [
        [x - nx, y - ny],
        [x + nx, y + ny],
        [tipx, tipy],
      ],
      (px, py) => (px + py < x + y ? B[6]! : B[4]!),
    );
    g.set(Math.round(tipx), Math.round(tipy), B[7]!);
    g.line(Math.round(x + nx), Math.round(y + ny), Math.round(tipx), Math.round(tipy), B[2]!);
  }
  for (const s of [ja - 16, jb]) g.fillRect(s, 150, 16, WALL - 150, (x, y) => ramp('bone', (x < 320 ? 3.6 : 2.4) + (bayer4(x, y) - 0.5) * 0.5 - (y > 190 ? 1 : 0)));
  // tiers of choristers: skull rows with open jaws on stepped stalls, left and right of the arch
  for (const [x0, x1] of [
    [0, ja - 18],
    [jb + 18, ROOM_W],
  ] as const) {
    for (let tier = 0; tier < 4; tier++) {
      const y = 92 + tier * 26;
      g.fillRect(x0, y + 12, x1 - x0, 6, (x, yy) => (yy === y + 12 ? R[4]! : ramp('rust', 2.4 + (bayer4(x, yy) - 0.5))));
      g.fillRect(x0, y + 18, x1 - x0, 8, (x, yy) => ramp('rust', 1.2 + (bayer4(x, yy) - 0.5)));
      for (let x = x0 + 3 + (tier % 2) * 6; x < x1 - 10; x += 13) {
        const open = noise3(x, tier, 9) < 0.6;
        g.blit(open ? SKULL_JAW : SKULLS_M[(x + tier) % 3]!, x, y + 2, { map: dimBone(tier < 2 ? 1 : 0) });
        if (open && noise3(x, tier, 10) < 0.35) {
          // ghost-light in the sockets
          g.set(x + 2, y + 6, T[6]!);
          g.set(x + 7, y + 6, T[6]!);
          b.emissive[(y + 6) * ROOM_W + x + 2] = 1;
          b.emissive[(y + 6) * ROOM_W + x + 7] = 1;
        }
      }
    }
  }
  // ghost-fire candelabra in front of the organ
  for (const x of [176, 464]) {
    g.vline(x, 168, WALL + 10, ST[3]!);
    g.hline(x - 8, x + 8, 168, ST[3]!);
    for (const dx of [-8, 0, 8]) {
      g.fillRect(x + dx - 1, 160, 3, 8, (px) => (px === x + dx - 1 ? B[6]! : B[4]!));
      b.fixture('ghostfire', x + dx, 157, 1);
    }
  }
  b.windows.push(...moonWindow(320, 10, 330, 200, 0.3));
  b.shafts.push({ x0: 320, y0: 0, slope: 0.02, w0: 36, spread: 0.1, tint: 'ghost', strength: 0.18 });
  // ghost-fire bowls on the choir tiers
  for (const x of [60, 150, 490, 580]) {
    g.fillRect(x - 4, 140, 9, 4, (px) => (px === x - 4 ? ST[5]! : ST[3]!));
    g.vline(x, 144, 152, ST[2]!);
    b.fixture('ghostfire', x, 138, 2);
  }
  b.anchors = defaultAnchors(undefined, { x: 320, y: WALL });
  ossuaryFront(b, { column: rng.chance(0.5) ? 'left' : 'right' });
}

// ================================================================================================================
// room-type dressing
// ================================================================================================================

function dressRoomType(b: Build, style: OssuaryStyle): void {
  const g = b.g;
  const rng = b.fork('dress');
  const type = b.spec.roomType;
  switch (type) {
    case 'elite': {
      // a portcullis across the centre opening, braziers flanking the stage, gore
      const px = 320;
      const pw = 120;
      for (let y = 112; y < WALL - 2; y++) {
        for (let x = px - pw / 2; x < px + pw / 2; x++) {
          if ((x - (px - pw / 2)) % 12 < 3) g.set(x, y, (x - (px - pw / 2)) % 12 === 0 ? ST[4]! : ST[2]!);
          else if ((y - 112) % 18 < 2) g.set(x, y, (y - 112) % 18 === 0 ? ST[4]! : ST[2]!);
        }
      }
      for (let x = px - pw / 2; x < px + pw / 2; x += 12) g.fillRect(x, WALL - 6, 3, 6, ST[5]!);
      for (const x of [rng.int(30, 50), rng.int(590, 610)]) {
        const f = brazier(g, x, WALL + 16, 40, 'iron');
        b.fixture('brazier', f.x, f.y, 4);
      }
      g.blit(poolDecal(rng.int(0, 1e6), 90, 14, 'undead'), rng.int(180, 260), WALL + 22);
      break;
    }
    case 'treasure': {
      // grave goods heaped at the wall foot, glinting tarnished gold
      for (const cx of [rng.int(200, 240), rng.int(540, 580)]) goldHeap(g, cx, WALL + 8, rng.int(0, 1e6));
      b.anchors = defaultAnchors();
      floorCandles(b, [
        [404, WALL + 28, 2],
        [526, WALL + 30, 3],
      ]);
      break;
    }
    case 'curio': {
      b.anchors = defaultAnchors();
      floorCandles(b, [[rng.int(520, 540), WALL + 26, 2]]);
      break;
    }
    case 'event': {
      b.anchors = defaultAnchors();
      break;
    }
    case 'trap': {
      // pressure plates in the floor, dart slits in the wall, a previous victim
      for (let i = 0; i < 6; i++) {
        const z = 0.62 + (i % 2) * 0.12;
        const y = Math.round(floorRowY(z));
        const x = 330 + i * 46 + rng.int(-6, 6);
        g.fillRect(x - 10, y, 20, 5, (px, py) => (py === y ? S[2]! : py === y + 4 ? S[6]! : S[4]!));
        g.hline(x - 11, x + 10, y - 1, S[1]!);
      }
      for (let i = 0; i < 5; i++) {
        const x = 200 + i * 60 + rng.int(-10, 10);
        if (b.isTaken(x - 8, x + 8)) continue;
        g.fillRect(x - 6, 176, 12, 3, S[0]!);
        g.hline(x - 6, x + 5, 179, S[6]!);
      }
      g.blit(poolDecal(rng.int(0, 1e6), 60, 10, 'fresh'), rng.int(380, 420), STAGE.floorY - 14);
      drawSmear(g, [[250, STAGE.floorY - 8], [300, STAGE.floorY - 4], [370, STAGE.floorY - 6]], 2, rng.int(0, 1e6), 'fresh');
      b.anchors = defaultAnchors();
      break;
    }
    case 'shrine': {
      // offerings on the floor around the shrine anchor, many candles
      floorCandles(b, [
        [400, WALL + 30, 3],
        [534, WALL + 32, 4],
        [380, WALL + 46, 2],
      ]);
      for (let i = 0; i < 5; i++) g.blit(SKULLS_M[i % 3]!, 410 + i * 22 + rng.int(-4, 4), WALL + 20 + rng.int(0, 6), { map: dimBone(1) });
      b.anchors = defaultAnchors();
      break;
    }
    case 'rest': {
      // a quiet corner: no fresh blood, a bedroll and a hung cloak
      bedroll(g, 380, WALL + 40);
      b.anchors = defaultAnchors();
      break;
    }
    case 'merchant': {
      // lanterns strung on a line, crates and sacks
      for (let i = 0; i < 4; i++) {
        const x = 388 + i * 50;
        const y = 120 + (i % 2) * 8;
        g.fillRect(x - 3, y, 7, 9, (px) => (px === x - 3 ? G[4]! : G[3]!));
        g.hline(x - 4, x + 4, y - 1, ST[3]!);
        g.hline(x - 4, x + 4, y + 9, ST[3]!);
        b.emissiveWhere(x - 3, y, x + 4, y + 9, (c) => c === G[4] || c === G[3]);
        b.fixture('lamp', x, y + 4);
      }
      g.line(366, 112, 560, 118, R[2]!);
      crate(g, 576, WALL + 26, 26, 22);
      crate(g, 604, WALL + 20, 20, 18);
      sack(g, 336, WALL + 30);
      b.anchors = defaultAnchors();
      break;
    }
    case 'exit': {
      b.anchors = defaultAnchors(undefined, { ...PROP_ANCHOR });
      break;
    }
    case 'boss':
    case 'combat':
    default:
      if (style !== 'nest' && style !== 'warden' && style !== 'choir' && rng.chance(0.35)) {
        // a broken coffin leaning on the wall
        coffinLeaning(g, rng.pick([150, 470]), WALL + 4);
      }
      break;
  }
}

/** A heap of grave goods: tarnished coins, a goblet, a skull. */
export function goldHeap(g: PixelBuffer, cx: number, baseY: number, seed: number): void {
  const rng = prng(seed);
  for (let y = baseY - 12; y <= baseY; y++) {
    for (let x = cx - 22; x <= cx + 22; x++) {
      const dx = (x - cx) / 22;
      const dy = (baseY - y) / 12;
      if (dx * dx + dy * dy > 1) continue;
      const v = 2.6 + (1 - dy) * 0.4 - dx * 0.6 + (noise3(x, y, seed) < 0.2 ? 1 : 0);
      g.set(x, y, ramp('gold', v + (bayer4(x, y) - 0.5) * 0.5));
    }
  }
  for (let i = 0; i < 10; i++) {
    const x = cx + rng.int(-18, 18);
    const y = baseY - rng.int(0, 8);
    g.hline(x, x + 1, y, G[4]!);
  }
  // a goblet and a skull
  g.fillRect(cx + 8, baseY - 20, 5, 4, G[3]!);
  g.vline(cx + 10, baseY - 16, baseY - 12, G[2]!);
  g.hline(cx + 8, cx + 12, baseY - 12, G[3]!);
  g.set(cx + 8, baseY - 20, G[4]!);
  g.blit(SKULLS_M[0]!, cx - 14, baseY - 18, { map: dimBone(1) });
}

function coffinLeaning(g: PixelBuffer, x: number, baseY: number): void {
  const h = 56;
  g.fillPolygon(
    [
      [x + 4, baseY - h],
      [x + 18, baseY - h - 2],
      [x + 24, baseY - h + 14],
      [x + 20, baseY],
      [x + 6, baseY + 1],
      [x, baseY - h + 16],
    ],
    (px, py) => ramp('rust', 3 + (px - x) / -14 + valueNoise2(px / 1.5, py / 7, 13) * 1.6 + (bayer4(px, py) - 0.5) * 0.6),
  );
  g.fillPolygon(
    [
      [x + 6, baseY - h + 4],
      [x + 15, baseY - h + 3],
      [x + 18, baseY - h + 16],
      [x + 15, baseY - 8],
      [x + 8, baseY - 7],
      [x + 3, baseY - h + 18],
    ],
    (_px, py) => (py < baseY - h + 10 ? R[0]! : S[0]!),
  );
  g.line(x + 9, baseY - 30, x + 7, baseY - 22, B[4]!);
  g.set(x + 9, baseY - 29, B[5]!);
  g.line(x + 2, baseY - 20, x + 21, baseY - 22, ST[2]!);
}

function bedroll(g: PixelBuffer, x: number, y: number): void {
  g.fillEllipse(x - 28, y - 6, 56, 12, (px, py) => ramp('rust', 2.6 + (py < y - 2 ? 0.8 : 0) + (bayer4(px, py) - 0.5) * 0.6));
  g.fillEllipse(x + 16, y - 9, 16, 10, (px, py) => ramp('stone', 5 + (py < y - 5 ? 1 : 0) + (bayer4(px, py) - 0.5) * 0.5));
  g.hline(x - 26, x + 14, y - 3, R[1]!);
}

function crate(g: PixelBuffer, x: number, baseY: number, w: number, h: number): void {
  g.fillRect(x, baseY - h, w, h, (px, py) => ramp('rust', 3 + (px - x < 2 ? 1 : 0) + (valueNoise2(px / 1.5, py / 5, 3) - 0.5) * 0.8 + (bayer4(px, py) - 0.5) * 0.4));
  g.strokeRect(x, baseY - h, w, h, R[1]!);
  g.line(x, baseY - h, x + w - 1, baseY - 1, R[2]!);
  g.hline(x, x + w - 1, baseY - h, R[5]!);
}

function sack(g: PixelBuffer, x: number, baseY: number): void {
  g.fillEllipse(x - 9, baseY - 18, 18, 18, (px, py) => ramp('bone', 2.4 + (px < x - 2 ? 1 : 0) - (py > baseY - 6 ? 0.8 : 0) + (bayer4(px, py) - 0.5) * 0.6));
  g.fillRect(x - 3, baseY - 22, 6, 5, B[2]!);
  g.hline(x - 4, x + 3, baseY - 18, R[2]!);
}

// keep the unused-import linter quiet for helpers some styles do not use
void V;
void INK;
void osc;
void hash3;
