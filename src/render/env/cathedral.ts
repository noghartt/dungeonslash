// The Crimson Cathedral — a blood cult's church (GDD §9.2, ART_DIRECTION.md §10 "Crimson Cathedral vocabulary"):
// red marble and blood-stained stone, tall lancets of blood/violet glass, tarnished gilt, blood fonts and channels,
// flagellant hooks, censers, crimson drapery; shadows lean violet.
//
//   architecture (variant): nave · side chapel (red rose) · choir (stalls + organ) · baptistery (blood font)
//   boss arenas: vicar_sanguis (high altar, the great chalice) · bleeding_saint (halo of blades) ·
//                red_bride (wedding chapel, veils, the aisle)
//   room-type dressing as in the Ossuary (elite, treasure, trap, shrine, rest, merchant, exit, curio, event)

import { PixelBuffer } from '../pixel/buffer';
import { bayer4, bayer8 } from '../pixel/dither';
import { LIGHT, type RGB } from '../pixel/light';
import { ramp } from '../pixel/palette';
import { fbm2, noise3, prng, valueNoise2 } from '../pixel/prng';
import { osc, stepTime } from '../pixel/rig';
import { drawSmear, drawWallDrips, poolDecal, splatDecal } from '../pixel/styleframe/gore';
import { Build } from './build';
import {
  B,
  BL,
  FL,
  G,
  R,
  S,
  ST,
  V,
  SKULLS_M,
  archApex,
  backChain,
  banner,
  brazier,
  candleCluster,
  cobweb,
  dimBone,
  fgCandelabrum,
  fgCenser,
  fgChains,
  fgColumn,
  fgCurtain,
  fgRubble,
  floorCrack,
  masonry,
  perspectiveFloor,
  pointedArch,
  roundArch,
  wallFootShadow,
  type Spot,
} from './draw';
import { defaultAnchors, glassWindow, moonWindow, type ResolvedSpec, type RoomArt } from './room';
import { goldHeap } from './ossuary';
import { PROP_ANCHOR, ROOM_H, ROOM_W, STAGE, floorRowY, floorX } from './stage';

const K: number = STAGE.k;
const WALL: number = STAGE.wallY;
const BLOOD_LIGHT: RGB = [1.0, 0.42, 0.4];
const VIOLET_LIGHT: RGB = [0.75, 0.5, 0.95];

export type CathedralStyle = 'nave' | 'chapel' | 'choir' | 'baptistery' | 'sanctuary' | 'martyrium' | 'wedding';
const STYLES: CathedralStyle[] = ['nave', 'chapel', 'choir', 'baptistery'];

export function cathedralStyle(spec: ResolvedSpec): CathedralStyle {
  if (spec.roomType === 'boss') return spec.boss === 'bleeding_saint' ? 'martyrium' : spec.boss === 'red_bride' ? 'wedding' : 'sanctuary';
  if (spec.roomType === 'exit') return 'nave';
  if (spec.roomType === 'shrine') return spec.variant % 2 ? 'nave' : 'chapel';
  return STYLES[spec.variant % STYLES.length]!;
}

export function buildCathedral(spec: ResolvedSpec): RoomArt {
  const b = new Build(spec, 'cathedral');
  b.ambient = { crypt: [0.12, 0.085, 0.17], pitch: [0.055, 0.04, 0.09] };
  b.fill = [0.78, 0.58, 0.52];
  b.fog = { color: V[5]!, back: 0.9, front: 0.8, maxAlpha: 0.42 };
  b.rimRamp = 'blood';
  const style = cathedralStyle(spec);
  switch (style) {
    case 'nave':
      nave(b);
      break;
    case 'chapel':
      sideChapel(b);
      break;
    case 'choir':
      choir(b);
      break;
    case 'baptistery':
      baptistery(b);
      break;
    case 'sanctuary':
      sanctuary(b);
      break;
    case 'martyrium':
      martyrium(b);
      break;
    case 'wedding':
      wedding(b);
      break;
  }
  dressRoomType(b, style);
  ensureFires(b);
  stains(b);
  b.defaultMasks();
  return b.done();
}

// ================================================================================================================
// materials and pieces
// ================================================================================================================

/** Far nave: violet-dark vault with ribs converging, a far arcade of tall lancets glowing faintly red. */
function farNave(b: Build): void {
  const g = b.g;
  g.fillRect(0, 0, ROOM_W, WALL, (x, y) => {
    const t = y / WALL;
    const n = fbm2(x / (30 * K), y / (20 * K), 13) - 0.5;
    return ramp(t < 0.3 && noise3(x >> 3, y >> 3, 3) < 0.5 ? 'violet' : 'stone', 1.6 + t * 2 + n * 1.2 + (bayer8(x, y) - 0.5) * 0.9);
  });
  // far arcade of tall narrow lancets, faint red glass
  const w = Math.round(30 * K);
  const off = b.rng.int(0, w);
  for (let ax = -w + off; ax < ROOM_W + w; ax += w) {
    const xa = ax + 9;
    const xb = ax + w - 9;
    const spring = 70;
    for (let y = 30; y < WALL - 10; y++) {
      for (let x = Math.max(0, xa); x < Math.min(ROOM_W, xb); x++) {
        if (!pointedArch(x, y, xa, xb, spring, 0.7)) continue;
        const glass = y < 120 && x > xa + 3 && x < xb - 4 && y > 36;
        g.set(x, y, glass ? (bayer4(x, y) < 0.5 ? BL[2]! : V[1]!) : S[1]!);
      }
    }
  }
  // rib vault lines converging to the top centre
  for (let i = -6; i <= 6; i++) {
    const x0 = 320 + i * 70;
    g.line(x0, 0, 320 + i * 22, 40, S[3]!);
  }
}

/** Red marble: blood ramp with pale veins; `v` = tone, (x, y) for the vein field. */
function marble(x: number, y: number, v: number, seed = 3): number {
  const vein = Math.abs(Math.sin((x * 0.21 + y * 0.09 + fbm2(x / 18, y / 26, seed, 2) * 7) * 1.3)) < 0.06;
  if (vein) return ramp('stone', v + 2.2);
  return ramp('blood', v + (valueNoise2(x / 5, y / 9, seed) - 0.5) * 0.7 + (bayer4(x, y) - 0.5) * 0.6);
}

/** A clustered red-marble column with a gilt capital and base. */
function marbleColumn(b: Build, cx: number, w: number, capY: number, opts: { claws?: boolean; noCap?: boolean } = {}): void {
  const g = b.g;
  const x0 = Math.round(cx - w / 2);
  b.take(x0 - 4, x0 + w + 4);
  for (let y = 0; y < WALL; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const u = (x - x0) / w;
      const flute = (x - x0) % 8 === 0 && x > x0 && x < x0 + w - 1;
      let c = marble(x, y, 3.1 - u * 2.2 + (u < 0.15 ? 0.6 : 0) - (y < 50 ? (50 - y) / 30 : 0), Math.round(cx));
      if (flute) c = BL[1]!;
      if (x === x0 || x === x0 + w - 1) c = S[1]!;
      g.set(x, y, c);
    }
  }
  if (!opts.noCap) {
    // gilt capital: leaf crockets
    const ch = 18;
    g.fillRect(x0 - 5, capY - ch, w + 10, ch, (x, y) => {
      const leaf = Math.sin((x - x0) / 3) * 2 + (y - (capY - ch)) * 0.4;
      const v = 3.4 - (x - x0 + 5) / (w + 10) * 1.8 + (leaf > 4 ? 0.8 : 0) - (y > capY - 4 ? 1 : 0);
      return ramp('gold', v + (bayer4(x, y) - 0.5) * 0.6);
    });
    g.hline(x0 - 6, x0 + w + 5, capY - ch, G[4]!);
    g.hline(x0 - 6, x0 + w + 5, capY, S[1]!);
  }
  // base: gilt ring on a dark plinth
  const baseY = WALL - 20;
  g.fillRect(x0 - 6, baseY, w + 12, WALL - baseY + 8, (x, y) => (y === baseY ? G[3]! : y < baseY + 3 ? ramp('gold', 2.4 - (x - x0) / w) : ramp('stone', 3.4 - (x - x0) / (w + 12) * 1.4 + (bayer4(x, y) - 0.5) * 0.6)));
  if (opts.claws) {
    // three gouges torn down the marble (the beast)
    for (let k = 0; k < 3; k++) {
      const sx = x0 + 6 + k * 6;
      for (let y = 120; y < 172; y++) {
        const x = Math.round(sx + (y - 120) * 0.18);
        g.set(x, y, BL[0]!);
        g.set(x + 1, y, S[6]!);
      }
    }
  }
}

/** Dark wood wainscot with carved trefoil panels, from `top` to the wall foot. */
function wainscot(b: Build, x0: number, x1: number, top: number): void {
  const g = b.g;
  const pw = 26;
  for (let y = top; y < WALL; y++) {
    for (let x = x0; x < x1; x++) {
      const u = (x - x0) % pw;
      const v = y - top;
      let c = ramp('rust', 2.2 + (valueNoise2(x / 1.5, y / 9, 11) - 0.5) * 0.8 + (bayer4(x, y) - 0.5) * 0.4);
      if (v < 3) c = v === 0 ? R[4]! : R[3]!;
      else if (u === 0) c = R[1]!;
      else if (u === 1) c = R[3]!;
      else if (v > 6 && v < WALL - top - 6 && u > 4 && u < pw - 4 && pointedArch(u, v, 5, pw - 4, 18, 0.6)) c = v === 7 || u === 5 ? R[1]! : ramp('rust', 1.4 + (bayer4(x, y) - 0.5) * 0.5);
      g.set(x, y, c);
    }
  }
}

type GlassDesign = 'saint' | 'chalice' | 'eye' | 'lattice' | 'bride';

/**
 * A stained-glass lancet: pointed top, lead came, panes of blood/violet/gold glass forming a figure. Emissive,
 * casts a tinted light, a floor pool and a shaft.
 */
function stainedLancet(b: Build, cx: number, top: number, w: number, h: number, design: GlassDesign, opts: { light?: boolean; shaft?: boolean } = {}): void {
  const g = b.g;
  const xa = cx - Math.floor(w / 2);
  const xb = xa + w;
  const spring = top + Math.round(w * 0.9);
  const ratio = 0.68;
  const apex = Math.floor(archApex(xa, xb, spring, ratio));
  const bottom = top + h;
  for (let y = apex - 4; y < bottom + 5; y++) {
    for (let x = xa - 5; x < xb + 5; x++) {
      const inside = y < bottom && pointedArch(x, y, xa, xb, spring, ratio);
      const frame = y < bottom + 5 && pointedArch(x, y, xa - 5, xb + 5, spring, ratio);
      if (inside) {
        const c = glassColour(x - cx, y - apex, w, bottom - apex, design);
        g.set(x, y, c);
        b.emissive[y * ROOM_W + x] = 1;
      } else if (frame) {
        const lit = x < cx;
        g.set(x, y, y >= bottom ? (y === bottom ? S[6]! : S[3]!) : lit ? ramp('stone', 5 + (bayer4(x, y) - 0.5) * 0.6) : S[3]!);
      }
    }
  }
  b.take(xa - 6, xb + 6);
  if (opts.light !== false) {
    const col = design === 'eye' || design === 'lattice' ? VIOLET_LIGHT : BLOOD_LIGHT;
    b.windows.push(...glassWindow(cx, Math.round((apex + bottom) / 2), cx + 40, col, 150, 0.36));
  }
  if (opts.shaft !== false) b.shafts.push({ x0: cx, y0: bottom - 10, slope: 0.32, w0: w / 2 - 2, spread: 0.09, tint: design === 'eye' || design === 'lattice' ? 'violet' : 'blood', strength: 0.3 });
}

/** Colour of a stained-glass pixel at (dx from centre, dy from apex) of a w×h window. */
function glassColour(dx: number, dy: number, w: number, h: number, design: GlassDesign): number {
  const u = dx / (w / 2); // -1..1
  const v = dy / h; // 0..1
  // lead: a border, the mullion and horizontal saddle bars, plus a diamond came
  const ax = Math.abs(dx);
  if (ax >= w / 2 - 1.5) return S[1]!;
  if (Math.round(dy) % 16 === 15) return S[1]!;
  const diamond = (Math.abs(((dx + dy * 0.6) % 9) + 9) % 9 < 0.9) || (Math.abs(((dx - dy * 0.6) % 9) + 9) % 9 < 0.9);
  const bg = (k: number) => (noise3(Math.floor((dx + 40) / 4), Math.floor(dy / 5), k) < 0.5 ? ramp('violet', 2.6 + (1 - v) * 1.2) : ramp('blood', 2.4 + (1 - v) * 1.4));
  let c: number | undefined;
  switch (design) {
    case 'saint':
    case 'bride': {
      // a haloed figure: halo ring, head, robe widening to the bottom, hands folded
      const hy = 0.22;
      const halo = Math.abs(Math.hypot(u * w * 0.5, (v - hy) * h) - w * 0.32) < 1.6;
      const head = Math.hypot(u * w * 0.5, (v - hy) * h) < w * 0.18;
      const robeW = 0.2 + (v - 0.32) * 0.9;
      const robe = v > 0.3 && v < 0.95 && Math.abs(u) < robeW;
      if (halo) c = G[6]!;
      else if (head) c = design === 'bride' ? B[6]! : FL[4]!;
      else if (robe) {
        if (design === 'bride') c = Math.abs(u) < robeW * 0.3 ? BL[6]! : (v * 20) % 4 < 1 ? BL[3]! : BL[5]!;
        else c = Math.abs(u) < 0.08 ? G[5]! : u < 0 ? BL[5]! : BL[4]!;
        if (design === 'bride' && v < 0.45 && Math.abs(u) < 0.4) c = B[5]!; // veil
      } else c = bg(1);
      if (design === 'saint' && v > 0.38 && v < 0.42 && Math.abs(u) < 0.25) c = BL[6]!; // tears of blood
      break;
    }
    case 'chalice': {
      const cupTop = 0.3;
      const cup = v > cupTop && v < 0.5 && Math.abs(u) < 0.55 - (v - cupTop) * 1.6;
      const stem = v >= 0.5 && v < 0.75 && Math.abs(u) < 0.1;
      const foot = v >= 0.75 && v < 0.82 && Math.abs(u) < 0.4;
      const drop = Math.hypot(u * 0.5, (v - 0.22) * 2) < 0.1;
      if (cup || stem || foot) c = u < -0.1 ? G[6]! : G[5]!;
      else if (drop || (v > cupTop - 0.03 && v < cupTop + 0.03 && Math.abs(u) < 0.5)) c = BL[6]!;
      else c = bg(2);
      break;
    }
    case 'eye': {
      const ey = 0.45;
      const ring = Math.abs(Math.hypot(u * w * 0.5, (v - ey) * h) - w * 0.4) < 1.5;
      const eye = Math.abs(u) < 0.7 && Math.abs(v - ey) * h < (1 - Math.abs(u) / 0.7) * w * 0.18;
      const pupil = Math.hypot(u * w * 0.5, (v - ey) * h) < w * 0.09;
      if (pupil) c = S[0]!;
      else if (eye) c = Math.hypot(u * w * 0.5, (v - ey) * h) < w * 0.16 ? BL[6]! : B[6]!;
      else if (ring) c = G[6]!;
      else c = v > 0.7 ? ramp('blood', 3 + (bayer4(dx, dy) - 0.5)) : bg(3);
      break;
    }
    case 'lattice':
    default:
      c = (Math.floor((dx + 40) / 5) + Math.floor(dy / 6)) % 3 === 0 ? ramp('gold', 4.5 - v) : bg(4);
      break;
  }
  if (diamond && design === 'lattice') return S[1]!;
  return c!;
}

/** Hanging crimson drapery from a rod: folds, a swag, tassels; static (heavy velvet). */
function drapery(b: Build, x0: number, x1: number, top: number, drop: number, opts: { swag?: boolean; pale?: boolean } = {}): void {
  const g = b.g;
  const P = opts.pale ? 'bone' : 'blood';
  g.hline(x0 - 3, x1 + 2, top, G[3]!);
  g.set(x0 - 3, top, G[5]!);
  g.set(x1 + 2, top, G[5]!);
  const w = x1 - x0;
  for (let x = x0; x < x1; x++) {
    const u = (x - x0) / w;
    const len = opts.swag ? drop * (0.25 + 0.75 * Math.abs(u - 0.5) * 2) : drop - Math.round(Math.sin(u * 9) * 3);
    const fold = Math.sin((x - x0) / 3.2);
    for (let y = top + 1; y < top + len; y++) {
      const v = fold * 1.1 + (opts.pale ? 4.4 : 2.6) - ((y - top) / drop) * 0.6;
      let c = ramp(P, v + (bayer4(x, y) - 0.5) * 0.5);
      if (opts.swag && y > top + len - 3) c = opts.pale ? B[3]! : BL[1]!;
      g.set(x, y, c);
    }
    if (!opts.swag && x % 9 === 0) g.vline(x, top + len, top + len + 3, G[2]!);
  }
}

/** Long pew backs at the wall foot, end panels with poppyheads (dark carved wood). */
function pews(b: Build, x0: number, x1: number, y: number): void {
  const g = b.g;
  const top = y - 26;
  g.fillRect(x0, top + 2, x1 - x0, 6, (x, yy) => ramp('rust', (yy === top + 2 ? 3.6 : 2.2) + (valueNoise2(x / 1.4, yy / 8, 5) - 0.5) * 0.7 + (bayer4(x, yy) - 0.5) * 0.4));
  g.fillRect(x0, top + 8, x1 - x0, 12, (x, yy) => ramp('rust', 1.2 + (bayer4(x, yy) - 0.5) * 0.5));
  g.fillRect(x0, top + 14, x1 - x0, 3, (x, yy) => (yy === top + 14 ? R[3]! : R[2]!));
  for (let x = x0 + 30; x < x1 - 8; x += 52) g.fillRect(x, top + 8, 3, 18, R[1]!);
  for (const ex of [x0, x1 - 6]) {
    g.fillRect(ex, top - 4, 6, 30, (x, yy) => ramp('rust', (x === ex ? 3.4 : 2.2) + (bayer4(x, yy) - 0.5) * 0.5));
    g.fillEllipse(ex - 1, top - 9, 8, 8, (x) => (x < ex + 3 ? R[4]! : R[2]!));
  }
  // a hymnal left on a pew, a dropped candle
  g.fillRect(x0 + 40, top, 7, 2, BL[2]!);
}

/** Tall iron candelabrum with `n` candles; pushes flames as candle fixtures. */
function candelabrum(b: Build, x: number, baseY: number, h: number, n = 5): void {
  const g = b.g;
  g.vline(x, baseY - h, baseY, ST[3]!);
  g.vline(x + 1, baseY - h + 4, baseY, ST[1]!);
  g.line(x - 7, baseY, x, baseY - 8, ST[3]!);
  g.line(x + 7, baseY, x, baseY - 8, ST[2]!);
  const arm = 7 * (n - 1);
  for (let i = 0; i < n; i++) {
    const dx = Math.round(-arm / 2 + i * 7);
    const yy = baseY - h - (n % 2 && i === (n - 1) / 2 ? 4 : 0);
    g.line(x, baseY - h + 10, x + dx, yy + 2, ST[2]!);
    g.fillRect(x + dx - 2, yy + 1, 5, 2, ST[4]!);
    const ch = 5 + ((i * 3) % 4);
    g.fillRect(x + dx - 1, yy - ch + 1, 3, ch, (px) => (px === x + dx - 1 ? B[6]! : B[4]!));
    g.vline(x + dx - 2, yy - ch + 3, yy - ch + 5, BL[3]!);
    g.set(x + dx, yy - ch, S[1]!);
    b.fixture('candle', x + dx, yy - ch - 3);
  }
}

/** A swinging censer on a chain: animated albedo (pot, chain, smoke) + a moving fixture. */
function censer(b: Build, x: number, len: number, ph: number): void {
  const pos = (t: number) => {
    const a = osc(stepTime(t, 10), 3600, 0.32, ph);
    return { x: Math.round(x + Math.sin(a) * len), y: Math.round(Math.cos(a) * len) };
  };
  b.fixtures.push({ kind: 'censer', x, y: len, size: 1, seed: b.fixtures.length * 7 + 3, at: (t) => { const p = pos(t); return { x: p.x, y: p.y + 6 }; } });
  b.animated.push((g, t) => {
    const p = pos(t);
    g.line(x, 0, p.x, p.y, ST[3]!);
    for (let k = 0; k < len; k += 4) g.set(Math.round(x + ((p.x - x) * k) / len), Math.round((p.y * k) / len), ST[5]!);
    // pot: a domed brass vessel with pierced holes
    g.fillEllipse(p.x - 5, p.y, 11, 11, (px, py) => ramp('gold', (px < p.x ? 3.4 : 2.3) - (py > p.y + 7 ? 0.8 : 0) + (bayer4(px, py) - 0.5) * 0.4));
    g.fillRect(p.x - 2, p.y - 2, 5, 3, G[3]!);
    g.set(p.x - 2, p.y + 5, BL[5]!);
    g.set(p.x + 1, p.y + 6, BL[5]!);
    g.set(p.x - 1, p.y + 8, G[1]!);
    // smoke drifting up from it
    for (let i = 0; i < 26; i++) {
      const sx = p.x + Math.round(Math.sin(i * 0.5 + t / 500) * (i * 0.18)) + Math.round((i * 0.2 * (p.x - x)) / 30);
      const sy = p.y - i * 2;
      if (sy < 0) break;
      if (bayer4(sx, sy) < 0.7 - i / 40) g.set(sx, sy, i < 8 ? S[7]! : S[6]!);
    }
  });
}

/** Blood font: a stone basin on a carved pedestal, brimming with blood. (x, baseY) = foot. */
function bloodFont(b: Build, x: number, baseY: number, w = 44): void {
  const g = b.g;
  const top = baseY - 46;
  // pedestal
  g.fillRect(x - 7, top + 12, 14, baseY - top - 16, (px, py) => ramp('stone', (px < x - 2 ? 5.6 : 3.6) + (bayer4(px, py) - 0.5) * 0.6 - ((py - top) % 9 === 0 ? 1 : 0)));
  g.fillRect(x - 13, baseY - 6, 26, 6, (px, py) => ramp('stone', (py === baseY - 6 ? 6.5 : 4) - (px - x) / 26 + (bayer4(px, py) - 0.5) * 0.5));
  // basin: a wide bowl, octagonal rim
  for (let j = 0; j < 14; j++) {
    const hw = Math.round(w / 2 - j * 0.9);
    for (let i = -hw; i <= hw; i++) g.set(x + i, top + j, ramp('stone', (i < -hw + 4 ? 6.4 : i > hw - 5 ? 3.4 : 5) - j * 0.08 + (bayer4(x + i, top + j) - 0.5) * 0.5));
  }
  g.hline(x - w / 2, x + w / 2, top, S[7]!);
  // blood surface and spill
  g.fillEllipse(x - w / 2 + 3, top - 2, w - 6, 5, (px) => (px < x - 8 ? BL[5]! : BL[4]!));
  g.hline(x - 6, x - 2, top - 1, BL[7]!);
  for (const dx of [-w / 2 + 2, w / 2 - 6]) {
    for (let y = top + 1; y < top + 18; y++) g.set(Math.round(x + dx + (y - top) * 0.02), y, y > top + 14 ? BL[3]! : BL[4]!);
  }
  g.blit(poolDecal(x + baseY, w + 10, 8, 'fresh'), x - (w + 10) / 2, baseY - 4);
  b.fixture('font', x, top);
}

/** A wooden confessional: two doors, a grille, a curtain; (x, baseY) = left foot. */
function confessional(b: Build, x: number, baseY: number): void {
  const g = b.g;
  const w = 66;
  const h = 92;
  const top = baseY - h;
  g.fillRect(x, top, w, h, (px, py) => ramp('rust', 2.2 + (px - x < 3 ? 1.2 : 0) + (valueNoise2(px / 1.3, py / 9, 7) - 0.5) * 0.8 + (bayer4(px, py) - 0.5) * 0.4));
  // gabled top with a cross-less finial (a chalice knob)
  g.fillPolygon(
    [
      [x - 4, top + 2],
      [x + w / 2, top - 16],
      [x + w + 4, top + 2],
    ],
    (px) => ramp('rust', px < x + w / 2 ? 3.2 : 2),
  );
  g.fillRect(x + w / 2 - 2, top - 22, 4, 6, G[3]!);
  // doors: priest side (closed, grille) and penitent side (curtain)
  g.fillRect(x + 6, top + 14, 24, h - 18, (px, py) => ramp('rust', 1.6 + (px === x + 6 ? 1 : 0) + (bayer4(px, py) - 0.5) * 0.4));
  for (let gy = top + 30; gy < top + 46; gy += 3) g.hline(x + 11, x + 25, gy, ST[3]!);
  for (let gx = x + 11; gx < x + 26; gx += 3) g.vline(gx, top + 30, top + 45, ST[3]!);
  g.fillRect(x + 36, top + 14, 24, h - 18, (px, py) => ramp('blood', 2 + Math.sin((px - x) / 2.4) * 1 + (bayer4(px, py) - 0.5) * 0.5 - (py > baseY - 10 ? 0.6 : 0)));
  g.hline(x + 34, x + 62, top + 13, G[3]!);
  // blood seeping under the curtain
  g.blit(poolDecal(x * 3 + 1, 30, 6, 'fresh'), x + 34, baseY - 3);
  b.take(x - 4, x + w + 4);
}

/** Altar: stone block with a crimson cloth, a gilt chalice and candles. (x, baseY) = centre foot. */
function altar(b: Build, x: number, baseY: number, w = 90): void {
  const g = b.g;
  const h = 34;
  const top = baseY - h;
  g.fillRect(x - w / 2, top, w, h, (px, py) => marble(px, py, 3 - (px - (x - w / 2)) / w * 1.2, 7));
  g.hline(x - w / 2 - 3, x + w / 2 + 2, top, S[6]!);
  g.hline(x - w / 2 - 3, x + w / 2 + 2, top + 1, S[4]!);
  // cloth hanging in front with a gilt border
  g.fillRect(x - w / 2 + 10, top + 2, w - 20, h - 8, (px, py) => ramp('blood', 2.6 + Math.sin((px - x) / 3) * 0.6 + (bayer4(px, py) - 0.5) * 0.5));
  g.hline(x - w / 2 + 10, x + w / 2 - 11, top + h - 7, G[3]!);
  g.vline(x, top + 6, top + h - 10, G[3]!);
  g.hline(x - 4, x + 4, top + 11, G[3]!);
  // chalice
  g.fillRect(x - 5, top - 12, 11, 5, (px) => (px < x ? G[5]! : G[3]!));
  g.vline(x, top - 7, top - 2, G[3]!);
  g.hline(x - 4, x + 4, top - 1, G[4]!);
  g.hline(x - 4, x + 4, top - 12, BL[5]!);
  const flames: Spot[] = [];
  candleCluster(g, x - w / 2 + 12, top, 3, x * 7 + 1, flames, { tall: 1.2 });
  candleCluster(g, x + w / 2 - 12, top, 3, x * 7 + 2, flames, { tall: 1.2 });
  for (const f of flames) b.fixture('candle', f.x, f.y);
}

/** Red-and-black marble floor in perspective, a blood channel cut along it. */
function cathedralFloor(b: Build, kind: 'checker' | 'aisle' | 'channels' = 'checker'): void {
  const g = b.g;
  perspectiveFloor(
    g,
    44,
    (x, y, t) => {
      // dark stone checker veined with old blood: value contrast, low saturation, so fresh blood reads on it
      const col = Math.round(t.X / 44);
      const veined = (t.r + col) % 2 === 0;
      const wear = (valueNoise2(x / 7, y / 3, t.seed % 89) - 0.5) * 0.6;
      if (veined) {
        const vein = Math.abs(Math.sin((x * 0.21 + y * 0.5 + fbm2(x / 18, y / 9, 21, 2) * 7) * 1.3)) < 0.07;
        return vein ? (noise3(x >> 1, y, 5) < 0.5 ? BL[1]! : BL[2]!) : ramp('stone', 1.9 + wear + (t.r / 16) * 0.4 + (bayer4(x, y) - 0.5) * 0.5);
      }
      return ramp('stone', 3 + wear + (t.r / 16) * 0.6 + (bayer4(x, y) - 0.5) * 0.5);
    },
    { bond: false, mortar: S[1]!, lip: (t) => ((t.r + Math.round(t.X / 44)) % 2 === 0 ? S[3]! : S[5]!) },
  );
  if (kind === 'aisle') {
    // a red carpet down the aisle, in perspective toward the vanishing point
    for (let y = WALL; y < ROOM_H; y++) {
      const z = (WALL - STAGE.horizon) / (y - STAGE.horizon);
      const xl = floorX(-56, z);
      const xr = floorX(56, z);
      for (let x = Math.floor(xl); x <= xr; x++) {
        const edge = x - xl < 2 || xr - x < 2;
        g.set(x, y, edge ? G[2]! : ramp('blood', 1.7 + (valueNoise2(x / 3, y / 2, 5) - 0.5) * 0.6 + (bayer4(x, y) - 0.5) * 0.4 - (x > 320 ? 0.3 : 0)));
      }
    }
  }
  if (kind === 'channels' || b.rng.chance(0.5)) {
    // a blood channel cut parallel to the wall
    const y0 = Math.round(floorRowY(0.86));
    for (let x = 0; x < ROOM_W; x++) {
      g.set(x, y0, S[1]!);
      g.set(x, y0 + 1, noise3(x >> 2, 0, 9) < 0.7 ? BL[4]! : BL[3]!);
      g.set(x, y0 + 2, BL[2]!);
      g.set(x, y0 + 3, S[5]!);
    }
    for (let x = 10; x < ROOM_W; x += 97) if (noise3(x, 1, 2) < 0.6) g.hline(x, x + 3, y0 + 1, BL[6]!);
  }
  wallFootShadow(g, 0, ROOM_W, 12);
  const rng = b.fork('floorcracks');
  for (let i = 0; i < 7; i++) {
    const y0 = rng.int(WALL + 6, ROOM_H - 30);
    floorCrack(g, rng.int(10, 630), y0, y0 + rng.int(6, 22), rng.int(0, 1e6), S[1]!);
  }
  // scattered: wax, glass shards, pages
  for (let i = 0; i < 30; i++) {
    const x = rng.int(10, 630);
    const y = rng.int(WALL + 8, ROOM_H - 4);
    const r = rng.next();
    if (r < 0.4) g.hline(x, x + 1, y, B[4]!);
    else if (r < 0.7) g.set(x, y, rng.chance(0.5) ? BL[5]! : V[4]!);
    else if (r < 0.85) {
      g.fillRect(x, y, 5, 3, B[5]!);
      g.hline(x, x + 4, y + 1, B[3]!);
    } else g.set(x, y, S[6]!);
  }
}

function stoneWall(b: Build, x0: number, y0: number, x1: number, y1: number, base = 3.4, seed = 31): void {
  const g = b.g;
  for (let y = Math.max(0, y0); y < y1; y++) {
    for (let x = Math.max(0, x0); x < Math.min(ROOM_W, x1); x++) {
      const ao = y < 60 ? (60 - y) / 60 : 0;
      g.set(x, y, masonry(x, y, seed, base - ao * 2, K, 'stone', 26, 12));
    }
  }
}

/** Damask hanging: dark crimson fabric with a faded repeating motif (behind altars / in the chapel). */
function damask(b: Build, x0: number, y0: number, x1: number, y1: number): void {
  b.g.fillRect(x0, y0, x1 - x0, y1 - y0, (x, y) => {
    const u = ((x - x0) % 18) - 9;
    const v = ((y - y0) % 24) - 12;
    const motif = Math.abs(Math.abs(u) * 1.3 + Math.abs(v) * 0.6 - 7) < 1 || (Math.abs(u) < 2 && Math.abs(v) < 2);
    return ramp('blood', (motif ? 2.4 : 1.4) + (bayer4(x, y) - 0.5) * 0.4 + Math.sin((x - x0) / 9) * 0.3);
  });
}

function cathedralFront(b: Build, opts: { column?: 'left' | 'right' | 'none'; curtain?: 'left' | 'right' | 'none' } = {}): void {
  const rng = b.fork('front');
  // the Cathedral's own foreground: a drapery fall, a great candelabrum burning close, a censer swinging past
  const kind = opts.column !== undefined || opts.curtain !== undefined ? 'mixed' : (['mixed', 'candelabrum', 'censer', 'curtain'] as const)[(b.spec.variant + b.spec.seed) % 4]!;
  if (kind !== 'mixed') {
    const side: 'left' | 'right' = rng.chance(0.5) ? 'left' : 'right';
    const seed = rng.int(0, 1e6);
    const x = side === 'left' ? rng.int(22, 40) : rng.int(600, 618);
    const len = rng.int(120, 170);
    b.front.push((g, rim, t) => {
      if (kind === 'candelabrum') {
        fgCandelabrum(g, x, rim, t);
        fgCurtain(g, side === 'left' ? 'right' : 'left', 40, 90, rim, t, seed % 7);
      } else if (kind === 'censer') {
        fgCenser(g, x, len, rim, t, seed % 5);
        fgColumn(g, side === 'left' ? 'right' : 'left', 34, 90, rim, seed);
      } else {
        fgCurtain(g, side, 70, 150, rim, t, seed % 7);
        fgCurtain(g, side === 'left' ? 'right' : 'left', 36, 70, rim, t, (seed >> 3) % 7);
      }
      fgRubble(g, rim, seed + 3, 10, 0.1, 580);
    });
    return;
  }
  const side = opts.column ?? (rng.chance(0.5) ? 'left' : 'right');
  const curtain = opts.curtain ?? (side === 'left' ? 'right' : 'left');
  const width = rng.int(36, 46);
  const top = rng.int(70, 110);
  const seed = rng.int(0, 1e6);
  const chains: [number, number, number, 'hook' | 'bones' | 'none'][] = [];
  const cx = curtain === 'right' ? 560 : 80;
  chains.push([cx + rng.int(-20, 20), rng.int(150, 210), rng.range(0, 3), 'hook']);
  b.front.push((g, rim, t) => {
    if (side !== 'none') fgColumn(g, side, width, top, rim, seed);
    if (curtain !== 'none') fgCurtain(g, curtain, 58, 120, rim, t, seed % 7);
    fgRubble(g, rim, seed + 3, 14, 0.12, 560);
    fgChains(g, chains, rim, t);
  });
}

// ================================================================================================================
// architecture
// ================================================================================================================

/** The nave: three tall lancets between red marble columns, wainscot, pews, censers, crimson banners. */
function nave(b: Build): void {
  const g = b.g;
  const rng = b.fork('nave');
  farNave(b);
  cathedralFloor(b, rng.chance(0.3) ? 'channels' : 'checker');
  const cols = [rng.int(26, 40), 213, 427, 640 - rng.int(26, 40)];
  stoneWall(b, 0, 0, ROOM_W, WALL, 3.2, 33);
  const designs: GlassDesign[] = rng.chance(0.5) ? ['chalice', 'saint', 'eye'] : ['eye', 'saint', 'chalice'];
  const exit = b.spec.roomType === 'exit';
  for (let i = 0; i < 3; i++) {
    const cx = Math.round((cols[i]! + cols[i + 1]!) / 2);
    if (exit && i === 2) continue;
    stainedLancet(b, cx, 26, i === 1 ? 56 : 44, i === 1 ? 104 : 92, designs[i]!, { shaft: i === 1 || rng.chance(0.4) });
  }
  wainscot(b, 0, ROOM_W, 156);
  for (const c of cols) marbleColumn(b, c, 40, 150);
  // crimson banners and drapes at the column heads
  for (const c of [cols[1]!, cols[2]!]) drapery(b, c - 44, c + 44, 8, 34, { swag: true });
  pews(b, 70, 196, WALL);
  pews(b, 446, 572, WALL);
  for (const [x, ph] of [
    [rng.int(150, 180), 0.4],
    [rng.int(460, 500), 2.1],
  ] as const) censer(b, x, rng.int(70, 96), ph);
  if (exit) collapsedVault(b, PROP_ANCHOR.x);
  cathedralFront(b);
}

/** Side chapel: a red rose window over an altar on a dais, statue niches, damask, censers. */
function sideChapel(b: Build): void {
  const g = b.g;
  const rng = b.fork('chapel');
  farNave(b);
  cathedralFloor(b, 'checker');
  stoneWall(b, 0, 0, ROOM_W, WALL, 3.3, 35);
  damask(b, 150, 92, 490, WALL - 30);
  // the rose: blood and violet glass, gilt tracery
  const cx = 320;
  const cy = 50;
  const R0 = 42;
  for (let y = cy - R0 - 5; y <= cy + R0 + 5; y++) {
    for (let x = cx - R0 - 5; x <= cx + R0 + 5; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = Math.hypot(dx, dy);
      if (d > R0 + 5) continue;
      if (d > R0) {
        g.set(x, y, d > R0 + 3 ? S[2]! : G[2]!);
        continue;
      }
      const a = Math.atan2(dy, dx);
      const petals = 8;
      const la = ((a / ((Math.PI * 2) / petals)) % 1 + 1) % 1;
      const petal = Math.hypot((la - 0.5) * d * 0.8, d - R0 * 0.62) < R0 * 0.3;
      const ring = Math.abs(d - R0 * 0.3) < 1.2 || Math.abs(d - R0 + 1) < 1;
      const spoke = Math.abs(la - 0.5) > 0.47 && d > R0 * 0.3;
      let c: number;
      if (ring || spoke) c = S[1]!;
      else if (d < R0 * 0.3) c = d < R0 * 0.12 ? G[6]! : BL[6]!;
      else if (petal) c = ramp('blood', 4 + (1 - d / R0) * 2.5 + (bayer4(x, y) - 0.5));
      else c = ramp('violet', 3 + (1 - d / R0) * 2 + (bayer4(x, y) - 0.5));
      g.set(x, y, c);
    }
  }
  b.emissiveDisc(cx, cy, R0);
  b.windows.push(...glassWindow(cx, cy, cx + 30, BLOOD_LIGHT, 200, 0.4));
  b.shafts.push({ x0: cx, y0: cy + 30, slope: 0.25, w0: 18, spread: 0.12, tint: 'blood', strength: 0.32 });
  // dais and altar
  g.fillRect(230, WALL - 12, 180, 12, (x, y) => (y === WALL - 12 ? S[6]! : ramp('stone', 4 - (y - WALL + 12) * 0.15 + (bayer4(x, y) - 0.5) * 0.5)));
  g.fillRect(244, WALL - 20, 152, 8, (x, y) => (y === WALL - 20 ? S[7]! : ramp('stone', 4.6 + (bayer4(x, y) - 0.5) * 0.5)));
  altar(b, 320, WALL - 20, 100);
  b.take(260, 380);
  // statue niches with veiled saints weeping blood
  for (const nx of [96, 544]) statueNiche(b, nx, 66, 52, 120);
  for (const c of [rng.int(20, 34), 196, 444, 640 - rng.int(20, 34)]) marbleColumn(b, c, 32, 92);
  drapery(b, 150, 230, 92, 70, { swag: false });
  drapery(b, 410, 490, 92, 70, { swag: false });
  censer(b, rng.int(240, 270), 60, 0.8);
  censer(b, rng.int(380, 410), 66, 2.6);
  cathedralFront(b, { column: 'none' });
}

/** A niche with a veiled saint statue weeping blood (stone, dimmed). */
function statueNiche(b: Build, cx: number, top: number, w: number, h: number): void {
  const g = b.g;
  const xa = cx - w / 2;
  const xb = cx + w / 2;
  const spring = top + 26;
  for (let y = top - 20; y < top + h; y++) {
    for (let x = xa - 4; x < xb + 4; x++) {
      if (pointedArch(x, y, xa, xb, spring, 0.6)) g.set(x, y, ramp('stone', 1.3 + (y - top) / h * 0.8 + (bayer4(x, y) - 0.5) * 0.5));
      else if (pointedArch(x, y, xa - 4, xb + 4, spring, 0.6)) g.set(x, y, x < cx ? G[3]! : G[2]!);
    }
  }
  // the statue: veiled head, robe, hands in prayer, on a plinth
  const sy = top + 8;
  const fig = (x: number, y: number) => {
    const dx = x - cx;
    const head = (dx / 7) ** 2 + ((y - sy - 10) / 9) ** 2 < 1;
    const robe = y > sy + 14 && y < top + h - 12 && Math.abs(dx) < 8 + (y - sy - 14) * 0.13;
    return head || robe;
  };
  for (let y = sy; y < top + h - 12; y++) {
    for (let x = cx - 22; x < cx + 22; x++) {
      if (!fig(x, y)) continue;
      const lx = x < cx - 2 ? 1.2 : x > cx + 4 ? -0.8 : 0;
      const fold = (x - cx) % 4 === 0 && y > sy + 20 ? -0.8 : 0;
      g.set(x, y, ramp('stone', 4.4 + lx + fold + (bayer4(x, y) - 0.5) * 0.4));
    }
  }
  g.set(cx - 3, sy + 11, S[1]!);
  g.set(cx + 2, sy + 11, S[1]!);
  for (const ex of [cx - 3, cx + 2]) for (let y = sy + 12; y < sy + 12 + 10; y++) g.set(ex, y, y > sy + 18 ? BL[3]! : BL[4]!);
  g.fillRect(cx - 14, top + h - 12, 28, 12, (x, y) => (y === top + h - 12 ? S[6]! : ramp('stone', 3.6 - (x - cx) / 30 + (bayer4(x, y) - 0.5) * 0.5)));
  b.take(xa - 4, xb + 4);
}

/** Choir: carved stalls along the wall foot, an organ of steel pipes over a gallery, flayed banners, a lectern. */
function choir(b: Build): void {
  const g = b.g;
  const rng = b.fork('choir');
  farNave(b);
  cathedralFloor(b, 'checker');
  stoneWall(b, 0, 0, ROOM_W, WALL, 3.1, 37);
  // the organ: steel pipes in towers over a carved gallery
  const ox = 320;
  const pipes = 25;
  for (let i = 0; i < pipes; i++) {
    const t = i / (pipes - 1);
    const x = Math.round(ox - 130 + t * 260);
    const tower = Math.abs(t - 0.5) < 0.12 ? 1 : Math.abs(t - 0.15) < 0.08 || Math.abs(t - 0.85) < 0.08 ? 0.75 : 0.5;
    const h = Math.round(40 + tower * 70 - Math.abs(Math.sin(t * Math.PI * 6)) * 10);
    const top = 112 - h;
    for (let y = top; y < 112; y++) {
      g.set(x, y, ST[2]!);
      g.set(x + 1, y, ST[5]!);
      g.set(x + 2, y, ST[4]!);
      g.set(x + 3, y, ST[3]!);
      g.set(x + 4, y, ST[1]!);
    }
    g.fillRect(x + 1, 112 - Math.round(h * 0.2), 3, 2, S[0]!);
    g.hline(x, x + 4, top, ST[6]!);
  }
  // gallery: a carved balustrade with gilt trim
  g.fillRect(150, 112, 340, 22, (x, y) => {
    if (y === 112) return G[3]!;
    if (y === 133) return R[1]!;
    const u = (x - 150) % 14;
    if (u === 0) return R[3]!;
    return pointedArch(u, y - 116, 2, 13, 122 - 116, 0.6) && y < 131 ? R[1]! : ramp('rust', 2.6 + (bayer4(x, y) - 0.5) * 0.5);
  });
  // stalls: tall carved backs with canopies all along the wall foot
  for (let x = 6; x < ROOM_W - 30; x += 34) {
    if (x > 236 && x < 380) continue;
    const top = 140;
    g.fillRect(x, top, 32, WALL - top, (px, py) => {
      const u = px - x;
      if (u === 0) return R[3]!;
      if (u === 31) return R[1]!;
      if (py < top + 8) return ramp('rust', 3.4 - u / 30 + (bayer4(px, py) - 0.5) * 0.5);
      if (pointedArch(u, py - top, 4, 28, 26, 0.62) && py < WALL - 24) return ramp('rust', 1.2 + (bayer4(px, py) - 0.5) * 0.4);
      return ramp('rust', 2.4 - u / 40 + (valueNoise2(px / 1.4, py / 8, 3) - 0.5) * 0.6 + (bayer4(px, py) - 0.5) * 0.4);
    });
    // canopy finial
    g.fillPolygon(
      [
        [x + 2, 140],
        [x + 16, 120],
        [x + 30, 140],
      ],
      (px) => (px < x + 16 ? R[3]! : R[2]!),
    );
    g.fillRect(x + 15, 114, 3, 7, G[3]!);
    g.fillRect(x + 2, WALL - 22, 28, 3, R[4]!);
  }
  b.take(150, 490);
  hoopChandelier(b, 320, 54, 7);
  // flayed banners hanging off the gallery
  for (const [x, ph] of [
    [176, 0.3],
    [436, 1.7],
  ] as const) b.animated.push((gg, t) => banner(gg, x, 134, 50, 22, t, ph, 'flayed'));
  // a lectern before the organ
  lectern(g, 320, WALL + 4);
  const flames: Spot[] = [];
  candleCluster(g, 290, WALL - 2, 3, 77, flames);
  candleCluster(g, 352, WALL - 2, 2, 78, flames);
  for (const f of flames) b.fixture('candle', f.x, f.y);
  // high lancets left and right
  stainedLancet(b, 80, 20, 40, 84, 'lattice', { shaft: false });
  stainedLancet(b, 560, 20, 40, 84, 'eye', { shaft: rng.chance(0.5) });
  for (const c of [130, 510]) marbleColumn(b, c, 34, 108);
  confessionalOrNot(b, rng);
  cathedralFront(b);
}

/** An iron hoop chandelier with candles, hanging on a chain. */
function hoopChandelier(b: Build, cx: number, y: number, n: number): void {
  const g = b.g;
  g.vline(cx, 0, y - 10, ST[2]!);
  for (let k = 0; k < y - 10; k += 3) g.set(cx, k, ST[4]!);
  g.line(cx, y - 10, cx - 30, y, ST[2]!);
  g.line(cx, y - 10, cx + 30, y, ST[2]!);
  g.strokeEllipse(cx - 32, y - 3, 65, 8, ST[3]!);
  g.hline(cx - 30, cx + 30, y + 4, ST[1]!);
  for (let i = 0; i < n; i++) {
    const x = Math.round(cx - 28 + (i * 56) / (n - 1));
    const h = 6 + (i % 2) * 2;
    g.fillRect(x - 1, y - h, 3, h, (px) => (px === x - 1 ? B[6]! : B[4]!));
    g.set(x, y - h - 1, S[1]!);
    b.fixture('candle', x, y - h - 4);
  }
}

function confessionalOrNot(b: Build, rng: ReturnType<typeof prng>): void {
  if (b.spec.roomType !== 'combat' || rng.chance(0.4)) return;
  confessional(b, rng.chance(0.5) ? 150 : 424, WALL + 6);
}

function lectern(g: PixelBuffer, x: number, baseY: number): void {
  g.vline(x, baseY - 40, baseY, R[3]!);
  g.vline(x + 1, baseY - 40, baseY, R[1]!);
  g.fillRect(x - 8, baseY - 3, 17, 3, R[2]!);
  g.fillPolygon(
    [
      [x - 12, baseY - 44],
      [x + 12, baseY - 50],
      [x + 13, baseY - 46],
      [x - 11, baseY - 40],
    ],
    (px) => (px < x ? R[4]! : R[3]!),
  );
  // open book
  g.fillPolygon(
    [
      [x - 10, baseY - 46],
      [x, baseY - 50],
      [x + 10, baseY - 51],
      [x + 10, baseY - 49],
      [x, baseY - 47],
      [x - 10, baseY - 44],
    ],
    (px) => (px < x ? B[6]! : B[5]!),
  );
  g.vline(x + 3, baseY - 49, baseY - 38, BL[4]!);
}

/** Baptistery: a great blood font on steps, gargoyle spouts bleeding into channels, flagellant hooks. */
function baptistery(b: Build): void {
  const g = b.g;
  const rng = b.fork('baptistery');
  farNave(b);
  cathedralFloor(b, 'channels');
  stoneWall(b, 0, 0, ROOM_W, WALL, 3.0, 39);
  // octagon suggestion: two angled wall planes left and right, darker
  for (let y = 0; y < WALL; y++) {
    for (let x = 0; x < 120; x++) if (y > x * 0.4) g.set(x, y, ramp('stone', 2.4 + (bayer4(x, y) - 0.5) * 0.6 + valueNoise2(x / 6, y / 6, 4) * 0.6));
    for (let x = 520; x < ROOM_W; x++) if (y > (640 - x) * 0.4) g.set(x, y, ramp('stone', 1.8 + (bayer4(x, y) - 0.5) * 0.6 + valueNoise2(x / 6, y / 6, 5) * 0.6));
  }
  marbleColumn(b, 124, 30, 70);
  marbleColumn(b, 516, 30, 70);
  // twin lancets
  stainedLancet(b, 250, 24, 38, 90, rng.chance(0.5) ? 'saint' : 'chalice', { shaft: true });
  stainedLancet(b, 390, 24, 38, 90, 'eye', { shaft: false });
  // gargoyle spouts bleeding down the wall into a gutter
  for (const x of [176, 464]) {
    g.fillRect(x - 6, 128, 12, 8, (px, py) => ramp('stone', (px < x ? 5.6 : 3.6) + (bayer4(px, py) - 0.5) * 0.5));
    g.fillRect(x - 3, 136, 6, 3, S[0]!);
    g.set(x - 3, 130, S[0]!);
    g.set(x + 2, 130, S[0]!);
    b.fixture('drip', x, 139);
    b.animated.push((gg, t) => {
      const f = Math.floor(stepTime(t, 10) / 100);
      for (let y = 139; y < WALL - 6; y++) {
        gg.set(x, y, (y + f * 3) % 7 < 5 ? BL[4]! : BL[5]!);
        if ((y + f * 3) % 11 === 0) gg.set(x + 1, y, BL[6]!);
      }
    });
  }
  g.fillRect(150, WALL - 8, 340, 4, (x, y) => (y === WALL - 8 ? S[6]! : BL[3]!));
  // the great font on three steps
  for (let s = 0; s < 3; s++) {
    const w = 200 - s * 40;
    const y = WALL - 2 - s * 7;
    g.fillRect(320 - w / 2, y - 7, w, 7, (x, yy) => (yy === y - 7 ? S[6]! : ramp('stone', 4.2 - s * 0.2 - (x - 320) / w + (bayer4(x, yy) - 0.5) * 0.5)));
  }
  bloodFont(b, 320, WALL - 21, 78);
  candelabrum(b, 232, WALL + 2, 50, 3);
  candelabrum(b, 408, WALL + 2, 50, 3);
  b.take(220, 420);
  // flagellant hooks on chains
  for (const [x, len, ph] of [
    [rng.int(60, 90), rng.int(80, 120), 0.2],
    [rng.int(200, 230), rng.int(40, 70), 1.4],
    [rng.int(420, 450), rng.int(50, 80), 2.2],
    [rng.int(560, 600), rng.int(90, 130), 0.9],
  ] as const) b.animated.push((gg, t) => backChain(gg, x, 0, len, t, ph, rng.chance(0.3) ? 'meat' : 'hook'));
  cathedralFront(b, { column: rng.chance(0.5) ? 'left' : 'right', curtain: 'none' });
}

// ---- boss arenas -----------------------------------------------------------------------------------------------

/** Vicar Sanguis: the high altar under a triple lancet, the great chalice, clawed columns, swagged drapes. */
function sanctuary(b: Build): void {
  const g = b.g;
  farNave(b);
  cathedralFloor(b, 'checker');
  stoneWall(b, 0, 0, ROOM_W, WALL, 3.0, 41);
  damask(b, 170, 60, 470, WALL - 40);
  stainedLancet(b, 250, 14, 40, 110, 'saint', { shaft: false });
  stainedLancet(b, 320, 6, 52, 126, 'chalice', { shaft: true });
  stainedLancet(b, 390, 14, 40, 110, 'eye', { shaft: false });
  for (const c of [40, 170, 470, 600]) marbleColumn(b, c, 44, 118, { claws: c === 170 || c === 600 });
  drapery(b, 100, 216, 0, 60, { swag: true });
  drapery(b, 424, 540, 0, 60, { swag: true });
  // steps up to the high altar
  for (let s = 0; s < 4; s++) {
    const w = 320 - s * 50;
    const y = WALL - s * 6;
    g.fillRect(320 - w / 2, y - 6, w, 6, (x, yy) => (yy === y - 6 ? marble(x, yy, 4.6, 3) : marble(x, yy, 2.8 - (x - 320) / w, 3)));
  }
  // the great chalice on the altar: gilt, brimming, overflowing down the altar front
  const ax = 320;
  const aby = WALL - 24;
  g.fillRect(ax - 60, aby - 30, 120, 30, (x, y) => marble(x, y, 3 - (x - ax + 60) / 120 * 1.4, 5));
  g.hline(ax - 63, ax + 62, aby - 30, S[6]!);
  const cy = aby - 30;
  for (let y = cy - 46; y < cy; y++) {
    const v = (y - (cy - 46)) / 46;
    let hw: number;
    if (v < 0.42) hw = 22 - v * 22; // bowl
    else if (v < 0.8) hw = 3;
    else hw = 4 + (v - 0.8) * 70;
    if (v < 0.42) hw = Math.max(6, 22 * Math.sqrt(1 - (v / 0.42) ** 2) + 2);
    for (let x = Math.round(ax - hw); x <= ax + hw; x++) {
      const u = (x - ax) / Math.max(1, hw);
      g.set(x, y, ramp('gold', 3.2 - u * 1.4 + (u < -0.5 ? 0.6 : 0) + (bayer4(x, y) - 0.5) * 0.4));
    }
  }
  g.fillEllipse(ax - 21, cy - 49, 42, 6, (x) => (x < ax - 6 ? BL[5]! : BL[4]!));
  g.hline(ax - 10, ax - 5, cy - 48, BL[7]!);
  for (const dx of [-17, 9, 19]) for (let y = cy - 44; y < aby; y++) g.set(ax + dx + Math.round((y - cy) * 0.03), y, y > cy ? BL[4]! : BL[5]!);
  const flames: Spot[] = [];
  for (let i = 0; i < 6; i++) candleCluster(g, ax - 150 + i * 60 + (i > 2 ? 0 : 0), WALL - 22 - (i === 0 || i === 5 ? 0 : 6), 3, 900 + i, flames, { tall: 1.3 });
  for (const f of flames) b.fixture('candle', f.x, f.y);
  for (const x of [110, 530]) candelabrum(b, x, WALL + 4, 56, 5);
  b.take(140, 500);
  b.anchors = defaultAnchors(undefined, { x: 320, y: WALL });
  b.g.blit(poolDecal(77, 140, 16, 'fresh'), 250, WALL + 12);
  cathedralFront(b, { column: 'left', curtain: 'right' });
}

/** Bleeding Saint: a halo of blades on the wall, blood streaming from it, an empty statue plinth, votives. */
function martyrium(b: Build): void {
  const g = b.g;
  const rng = b.fork('martyrium');
  farNave(b);
  cathedralFloor(b, 'channels');
  stoneWall(b, 0, 0, ROOM_W, WALL, 3.2, 43);
  for (const c of [60, 580]) marbleColumn(b, c, 44, 100);
  // the halo of blades: a gilt ring with swords radiating, points outward, around an oculus of red glass
  const hx = 320;
  const hy = 86;
  const ringR = 46;
  for (let y = hy - ringR; y <= hy + ringR; y++) {
    for (let x = hx - ringR; x <= hx + ringR; x++) {
      const dx = x + 0.5 - hx;
      const dy = y + 0.5 - hy;
      const d = Math.hypot(dx, dy);
      if (d >= ringR - 2) continue;
      const a = Math.atan2(dy, dx);
      const ray = Math.abs(((a / (Math.PI / 8)) % 1 + 1) % 1 - 0.5) < 0.06 && d > 10;
      const ring = Math.abs(d - 10) < 1 || Math.abs(d - 26) < 1;
      let c: number;
      if (ray || ring) c = S[1]!;
      else if (d < 10) c = d < 5 ? G[7]! : G[6]!;
      else c = ramp('blood', 3.4 + (1 - d / ringR) * 3 + (bayer4(x, y) - 0.5) + (d > 26 && Math.floor(a * 8 / Math.PI) % 2 ? -1 : 0));
      g.set(x, y, c);
      b.emissive[y * ROOM_W + x] = 1;
    }
  }
  b.windows.push(...glassWindow(hx, hy, hx + 20, BLOOD_LIGHT, 220, 0.5));
  b.shafts.push({ x0: hx, y0: hy + 30, slope: 0.1, w0: 26, spread: 0.12, tint: 'blood', strength: 0.3 });
  for (let y = hy - ringR - 4; y <= hy + ringR + 4; y++) {
    for (let x = hx - ringR - 4; x <= hx + ringR + 4; x++) {
      const d = Math.hypot(x + 0.5 - hx, y + 0.5 - hy);
      if (Math.abs(d - ringR) < 3.5) g.set(x, y, ramp('gold', 3.4 - (x - hx) / ringR - (y - hy) / ringR * 0.6 + (bayer4(x, y) - 0.5) * 0.5));
    }
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.1;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const r0 = ringR - 2;
    const r1 = ringR + 34 + (i % 2) * 10;
    for (let r = r0; r < r1; r += 0.5) {
      const x = hx + ca * r;
      const y = hy + sa * r;
      const tip = r > r1 - 6;
      const w = tip ? (r1 - r) / 3 : 1.6;
      for (let k = -w; k <= w; k += 0.5) {
        const px = Math.round(x - sa * k);
        const py = Math.round(y + ca * k);
        g.set(px, py, k < 0 ? ST[6]! : ST[4]!);
      }
      if (Math.abs(r - (r0 + 5)) < 0.5) for (let k = -4; k <= 4; k += 0.5) g.set(Math.round(x - sa * k), Math.round(y + ca * k), G[3]!);
    }
  }
  // the empty plinth where the saint stood, blood running from the halo down to it
  g.fillRect(hx - 30, WALL - 40, 60, 40, (x, y) => (y === WALL - 40 ? S[7]! : marble(x, y, 3 - (x - hx + 30) / 60, 9)));
  for (const dx of [-14, -4, 6, 15]) {
    let x = hx + dx;
    for (let y = hy + ringR - 2; y < WALL - 40; y++) {
      g.set(Math.round(x), y, BL[4]!);
      if (noise3(dx, y >> 2, 3) < 0.3) g.set(Math.round(x) + 1, y, BL[3]!);
      x += (noise3(dx, y, 4) - 0.5) * 0.6;
    }
  }
  g.blit(poolDecal(91, 120, 14, 'fresh'), hx - 60, WALL - 6);
  drawWallDrips(g, hx - 30, hy + 30, 5, 'fresh');
  drawWallDrips(g, hx + 28, hy + 26, 6, 'fresh');
  // tiers of votive candles on both sides
  const flames: Spot[] = [];
  for (const side of [-1, 1]) {
    for (let tier = 0; tier < 3; tier++) {
      const y = WALL - 6 - tier * 16;
      const x0 = hx + side * (56 + tier * 4);
      const x1 = hx + side * (190 - tier * 30);
      g.fillRect(Math.min(x0, x1), y, Math.abs(x1 - x0), 4, (x, yy) => (yy === y ? S[6]! : S[3]!));
      for (let x = Math.min(x0, x1) + 6; x < Math.max(x0, x1) - 4; x += 15) {
        g.fillRect(x - 1, y - 4, 3, 4, BL[3]!);
        g.set(x - 1, y - 4, BL[5]!);
        if ((x + tier) % 2 === 0) flames.push({ x, y: y - 7 });
      }
    }
  }
  for (const f of flames) b.fixture('candle', f.x, f.y);
  stainedLancet(b, 170, 20, 34, 80, 'saint', { shaft: true });
  stainedLancet(b, 470, 20, 34, 80, 'saint', { shaft: false });
  for (const [x, ph] of [
    [118, 0.6],
    [522, 1.9],
  ] as const) b.animated.push((gg, t) => banner(gg, x, 120, 56, 20, t, ph, 'flayed'));
  b.take(140, 500);
  b.anchors = defaultAnchors(undefined, { x: 320, y: WALL });
  void rng;
  cathedralFront(b, { column: 'right', curtain: 'left' });
}

/** Red Bride: wedding chapel — pale veils, the bride window, a red aisle, candles, dead roses. */
function wedding(b: Build): void {
  const g = b.g;
  const rng = b.fork('wedding');
  farNave(b);
  cathedralFloor(b, 'aisle');
  stoneWall(b, 0, 0, ROOM_W, WALL, 3.3, 45);
  stainedLancet(b, 320, 8, 60, 130, 'bride', { shaft: true });
  for (const c of [50, 210, 430, 590]) marbleColumn(b, c, 36, 128);
  // veils of pale gauze between the columns (drawn translucent-looking with a dither, lit with the room)
  for (const [x0, x1] of [
    [70, 190],
    [450, 570],
  ] as const) {
    for (let x = x0; x < x1; x++) {
      const u = (x - x0) / (x1 - x0);
      const len = 150 + Math.sin(u * 7) * 10;
      for (let y = 4; y < len; y++) {
        const fold = Math.sin((x - x0) / 4 + y / 40);
        if (bayer4(x, y) > 0.55 + fold * 0.2 + y / 600) continue;
        g.set(x, y, ramp('bone', 4.2 + fold * 1.1 - y / 140));
      }
    }
    g.hline(x0 - 4, x1 + 3, 4, G[3]!);
  }
  // garlands of dead roses
  for (const [xa, xb] of [
    [210, 300],
    [340, 430],
  ] as const) {
    for (let k = 0; k <= 12; k++) {
      const t = k / 12;
      const x = Math.round(xa + (xb - xa) * t);
      const y = Math.round(150 + Math.sin(t * Math.PI) * 14);
      g.fillRect(x - 1, y - 1, 3, 3, k % 2 ? BL[3]! : BL[4]!);
      g.set(x, y - 1, BL[5]!);
      g.set(x + 2, y + 1, PAL_SICK2);
    }
  }
  // two rows of candle stands along the aisle
  for (const x of [118, 182, 458, 522]) candelabrum(b, x, WALL + 8, 44, 3);
  // the bridal altar: a kneeler, a bouquet, a torn veil
  g.fillRect(280, WALL - 16, 80, 16, (x, y) => (y === WALL - 16 ? B[5]! : ramp('blood', 2.6 - (x - 280) / 80 + (bayer4(x, y) - 0.5) * 0.5)));
  for (let i = 0; i < 9; i++) {
    const x = 314 + rng.int(-6, 8);
    const y = WALL - 22 + rng.int(-3, 3);
    g.fillRect(x, y, 3, 3, BL[rng.int(2, 4)]!);
    g.line(x + 1, y + 3, 320, WALL - 16, PAL_SICK2);
  }
  b.take(200, 440);
  b.anchors = defaultAnchors(undefined, { x: 320, y: WALL });
  // petals strewn
  for (let i = 0; i < 40; i++) {
    const y = rng.int(WALL + 6, ROOM_H - 10);
    const x = rng.int(120, 520);
    g.set(x, y, rng.chance(0.5) ? BL[5]! : BL[3]!);
  }
  cathedralFront(b, { column: 'none', curtain: rng.chance(0.5) ? 'left' : 'right' });
}

const PAL_SICK2 = ramp('sick', 2);

/** A collapsed corner of the vault (exit rooms): a hole, rubble, moonlight; the rope ladder hangs at its foot. */
function collapsedVault(b: Build, hx: number): void {
  const g = b.g;
  for (let y = 0; y < 140; y++) {
    for (let x = hx - 70; x < hx + 70; x++) {
      const hw = 52 - y * 0.32 + (fbm2(x / 7, y / 5, 51) - 0.5) * 22;
      if (y > 110) continue;
      if (Math.abs(x - hx) < hw) g.set(x, y, y < 30 ? (bayer4(x, y) < 0.4 ? V[1]! : S[0]!) : S[0]!);
      else if (Math.abs(x - hx) < hw + 2) g.set(x, y, S[5]!);
    }
  }
  // stars in the sliver of sky
  for (let i = 0; i < 6; i++) g.set(hx - 20 + i * 8, 6 + ((i * 7) % 13), B[6]!);
  b.emissiveWhere(hx - 70, 0, hx + 70, 30, (c) => c === V[1] || c === B[6]);
  b.windows.push(...moonWindow(hx, 10, hx + 10, 200, 0.5));
  b.shafts.push({ x0: hx, y0: 20, slope: 0.12, w0: 30, spread: 0.08, tint: 'moon', strength: 0.4 });
  const rng = prng(hx);
  for (let i = 0; i < 30; i++) {
    const x = hx + rng.jitter(80);
    const y = WALL + rng.range(-10, 14);
    const s = rng.int(3, 8);
    g.fillRect(Math.round(x), Math.round(y), s, Math.round(s * 0.7), (px, py) => ramp('stone', (py === Math.round(y) ? 6 : 4) + (bayer4(px, py) - 0.5) * 0.5));
  }
  b.anchors = defaultAnchors(undefined, { ...PROP_ANCHOR });
}

// ================================================================================================================
// room-type dressing, fires, stains
// ================================================================================================================

function dressRoomType(b: Build, style: CathedralStyle): void {
  const g = b.g;
  const rng = b.fork('dress');
  const type = b.spec.roomType;
  void style;
  switch (type) {
    case 'elite': {
      // an iron rood screen with spikes across the back, braziers, a flayed banner pair
      for (let x = 150; x < 490; x += 10) {
        g.vline(x, 150, WALL - 2, ST[3]!);
        g.vline(x + 1, 150, WALL - 2, ST[1]!);
        g.fillPolygon(
          [
            [x - 2, 150],
            [x + 1, 140],
            [x + 4, 150],
          ],
          (px) => (px <= x ? ST[6]! : ST[3]!),
        );
      }
      g.hline(148, 492, 170, ST[4]!);
      g.hline(148, 492, 171, ST[2]!);
      for (const x of [rng.int(30, 50), rng.int(590, 610)]) {
        const f = brazier(g, x, WALL + 16, 40, 'iron');
        b.fixture('brazier', f.x, f.y, 4);
      }
      g.blit(poolDecal(rng.int(0, 1e6), 90, 14, 'fresh'), rng.int(180, 260), WALL + 22);
      break;
    }
    case 'treasure': {
      // tithes heaped at the wall foot on crimson cloth: coins, chalices, a candlestick
      for (const cx of [rng.int(190, 230), rng.int(540, 580)]) {
        g.fillEllipse(cx - 30, WALL + 2, 60, 12, (x, y) => ramp('blood', 2 + Math.sin(x / 3) * 0.5 + (bayer4(x, y) - 0.5) * 0.5));
        goldHeap(g, cx, WALL + 8, rng.int(0, 1e6));
        g.vline(cx - 18, WALL - 14, WALL + 4, G[3]!);
        g.hline(cx - 21, cx - 15, WALL + 4, G[3]!);
        g.fillRect(cx - 19, WALL - 20, 3, 6, B[5]!);
      }
      b.anchors = defaultAnchors();
      break;
    }
    case 'curio':
      b.anchors = defaultAnchors();
      break;
    case 'event':
      b.anchors = defaultAnchors();
      break;
    case 'trap': {
      for (let i = 0; i < 6; i++) {
        const z = 0.62 + (i % 2) * 0.12;
        const y = Math.round(floorRowY(z));
        const x = 330 + i * 46 + rng.int(-6, 6);
        g.fillRect(x - 10, y, 20, 5, (px, py) => (py === y ? S[1]! : py === y + 4 ? BL[4]! : S[3]!));
      }
      g.blit(poolDecal(rng.int(0, 1e6), 60, 10, 'fresh'), rng.int(380, 420), STAGE.floorY - 14);
      drawSmear(g, [[250, STAGE.floorY - 8], [300, STAGE.floorY - 4], [370, STAGE.floorY - 6]], 2, rng.int(0, 1e6), 'fresh');
      b.anchors = defaultAnchors();
      break;
    }
    case 'shrine': {
      const flames: Spot[] = [];
      candleCluster(g, 400, WALL + 30, 3, 501, flames, { wax: 'blood' });
      candleCluster(g, 534, WALL + 32, 4, 502, flames, { wax: 'blood' });
      for (const f of flames) b.fixture('candle', f.x, f.y);
      b.anchors = defaultAnchors();
      break;
    }
    case 'rest': {
      g.fillEllipse(352, WALL + 34, 56, 12, (px, py) => ramp('blood', 1.8 + (py < WALL + 38 ? 0.8 : 0) + (bayer4(px, py) - 0.5) * 0.6));
      b.anchors = defaultAnchors();
      break;
    }
    case 'merchant': {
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
      b.anchors = defaultAnchors();
      break;
    }
    default:
      break;
  }
}

function ensureFires(b: Build): void {
  const fires = b.fixtures.filter((f) => f.kind === 'torch' || f.kind === 'brazier');
  for (const [x0, x1] of [
    [16, 210],
    [430, 624],
  ] as const) {
    if (fires.some((f) => f.x >= x0 - 30 && f.x <= x1 + 30)) continue;
    for (let tries = 0; tries < 30; tries++) {
      const x = x0 + Math.round(((x1 - x0) * (tries * 0.618 + 0.3)) % (x1 - x0));
      if (b.isTaken(x - 9, x + 9)) continue;
      // a gilt wall lamp-torch
      const y = 150;
      b.g.line(x - 2, y + 22, x, y + 5, G[3]!);
      b.g.line(x + 2, y + 22, x, y + 5, G[2]!);
      b.g.fillRect(x - 4, y + 21, 9, 2, G[3]!);
      b.g.fillRect(x - 3, y, 6, 10, (px, py) => (py < y + 3 ? R[1]! : px === x - 3 ? R[4]! : R[3]!));
      b.g.hline(x - 4, x + 3, y + 2, G[2]!);
      b.fixture('torch', x, y - 2);
      b.take(x - 9, x + 9);
      break;
    }
  }
}

function stains(b: Build): void {
  const rng = b.fork('stains');
  const n = 1 + Math.min(4, b.spec.depth) + (b.spec.roomType === 'elite' || b.spec.roomType === 'boss' ? 2 : 0);
  for (let i = 0; i < n; i++) {
    const x = rng.int(20, 620);
    if (b.isTaken(x - 4, x + 4)) continue;
    drawWallDrips(b.g, x, rng.int(110, WALL - 24), rng.int(0, 1e6), rng.chance(0.5) ? 'fresh' : 'undead');
  }
  for (let i = 0; i < n; i++) {
    const s = splatDecal(rng.int(0, 1e6), rng.int(4, 8), { dir: rng.range(0, Math.PI * 2), kind: rng.chance(0.7) ? 'fresh' : 'undead' });
    b.g.blit(s, rng.int(10, 600), rng.int(WALL + 8, ROOM_H - 30));
  }
  if (rng.chance(0.4)) cobweb(b.g, 0, 0, 14, 'tl', rng.int(0, 1e6), S[5]!);
  void SKULLS_M;
  void dimBone;
  void roundArch;
  void LIGHT;
}
