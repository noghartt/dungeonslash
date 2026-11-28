// Stand-in gibs for the fx layer (the actors area supplies the real ones from its rigs: pass them as
// `GoreBurstOptions.gibSprite`). A severed head and a forearm, living ('fresh') or skeletal ('undead'), generated
// natively at the requested pxPerUnit, 1 px ink outline, lit from the upper left.

import { PixelBuffer } from '../../pixel/buffer';
import { MAT, shader, tone } from '../../pixel/materials';
import { INK, PAL } from '../../pixel/palette';
import { outline, swapRamp } from '../../pixel/post';
import type { FpSprite } from '../types';
import type { BloodKind } from './particles';

const cache = new Map<string, FpSprite>();

/**
 * A severed part as a billboard sprite (origin = centre). `part` head ≈ 0.14 units tall, arm ≈ 0.3 long.
 * `bloodless` (gore off): the cut is a dark stump, no red.
 */
export function gibSprite(part: 'head' | 'arm', kind: BloodKind, pxPerUnit: number, bloodless = false): FpSprite {
  const key = `${part}:${kind}:${Math.round(pxPerUnit)}:${bloodless ? 1 : 0}`;
  let s = cache.get(key);
  if (!s) {
    const buf = part === 'head' ? (kind === 'undead' ? skull(pxPerUnit) : head(pxPerUnit)) : arm(kind, pxPerUnit);
    if (bloodless) swapRamp(buf, 'blood', 'stone', -1);
    outline(buf);
    s = { buf, ox: buf.w >> 1, oy: buf.h >> 1, pxPerUnit };
    cache.set(key, s);
  }
  return s;
}

function skull(ppu: number): PixelBuffer {
  const d = Math.max(7, Math.round(0.15 * ppu)); // cranium width
  const W = d + 4;
  const H = Math.round(d * 1.25) + 4;
  const g = new PixelBuffer(W, H);
  const B = PAL.bone;
  const cx = W / 2;
  const cr = d / 2;
  const cyc = 2 + cr;
  // cranium
  g.fillEllipse(cx - cr, 2, d, d, (x, y) => {
    const s = (-(x + 0.5 - cx) - (y + 0.5 - cyc)) / (cr * 1.4);
    return tone(MAT.bone, s);
  });
  // jaw block under it
  const jw = Math.max(3, Math.round(d * 0.56));
  const jy = Math.round(2 + d * 0.78);
  const jh = Math.max(2, Math.round(d * 0.4));
  g.fillRect(Math.round(cx - jw / 2), jy, jw, jh, (x) => (x < cx - jw * 0.15 ? B[5]! : x < cx + jw * 0.25 ? B[4]! : B[3]!));
  // sockets
  const er = Math.max(1, Math.round(d * 0.14));
  const ey = Math.round(2 + d * 0.52);
  const ex = Math.max(2, Math.round(d * 0.22));
  g.fillEllipse(Math.round(cx - ex - er), ey - er, er * 2 + 1, er * 2 + 1, INK);
  g.fillEllipse(Math.round(cx + ex - er), ey - er, er * 2 + 1, er * 2 + 1, INK);
  if (er >= 2) g.set(Math.round(cx + ex), ey, PAL.teal[7]!); // a last ghost-light
  // nose, teeth
  g.set(Math.round(cx), ey + er + 1, B[1]!);
  if (d >= 12) g.set(Math.round(cx), ey + er + 2, B[1]!);
  const ty = jy + Math.max(1, Math.round(jh * 0.35));
  for (let x = Math.round(cx - jw / 2) + 1; x < Math.round(cx + jw / 2) - 0; x++) g.set(x, ty, (x & 1) === 0 ? B[7]! : B[1]!);
  if (jh >= 4) g.hline(Math.round(cx - jw / 2) + 1, Math.round(cx + jw / 2) - 1, ty + 1, B[2]!);
  // crack and the ichor at the cut
  if (d >= 10) {
    g.set(Math.round(cx - cr * 0.2), 3, B[2]!);
    g.set(Math.round(cx - cr * 0.1), 4, B[2]!);
    g.set(Math.round(cx - cr * 0.25), 5, B[2]!);
  }
  g.hline(Math.round(cx - jw / 2) + 1, Math.round(cx + jw / 2) - 2, jy + jh - 1, PAL.blood[2]!);
  g.set(Math.round(cx), jy + jh - 1, PAL.blood[3]!);
  return g;
}

function head(ppu: number): PixelBuffer {
  const d = Math.max(7, Math.round(0.14 * ppu));
  const hh = Math.round(d * 1.2);
  const W = d + 6;
  const H = hh + 7;
  const g = new PixelBuffer(W, H);
  const F = PAL.flesh;
  const BLD = PAL.blood;
  const cx = W / 2;
  const top = 2;
  // face
  g.fillEllipse(cx - d / 2, top, d, hh, (x, y) => {
    const s = (-(x + 0.5 - cx) / (d / 2) - (y + 0.5 - (top + hh / 2)) / (hh / 2)) * 0.62;
    return tone(MAT.flesh, s);
  });
  // lank hair: a dark cap falling on the shadow side
  const hair = PAL.stone[3]!;
  const hairHi = PAL.stone[5]!;
  for (let y = top; y < top + hh * 0.72; y++) {
    for (let x = 0; x < W; x++) {
      if (g.get(x, y) >>> 24 === 0) continue;
      const nx = (x + 0.5 - cx) / (d / 2);
      const ny = (y + 0.5 - top) / hh;
      if (ny < 0.3 - nx * nx * 0.12 || (nx > 0.45 && ny < 0.72) || (nx < -0.72 && ny < 0.55)) g.set(x, y, nx < -0.1 && ny < 0.14 ? hairHi : hair);
    }
  }
  // eyes (shut, sunken), mouth agape
  const ey = Math.round(top + hh * 0.5);
  const ex = Math.max(1, Math.round(d * 0.2));
  g.set(Math.round(cx - ex), ey, INK);
  g.set(Math.round(cx + ex) - 1, ey, INK);
  if (d >= 12) {
    g.set(Math.round(cx - ex) - 1, ey, F[0]!);
    g.set(Math.round(cx + ex), ey, F[0]!);
    g.set(Math.round(cx - ex), ey + 1, F[1]!);
  }
  const my = Math.round(top + hh * 0.76);
  g.hline(Math.round(cx) - 1, Math.round(cx) + (d >= 12 ? 1 : 0), my, INK);
  if (d >= 12) g.set(Math.round(cx), my + 1, BLD[2]!);
  // torn neck: wet ring, a bone end, a drip
  const ny0 = top + hh - 1;
  const nw = Math.max(3, Math.round(d * 0.5));
  for (let x = Math.round(cx - nw / 2); x < Math.round(cx + nw / 2); x++) {
    g.set(x, ny0, BLD[4]!);
    g.set(x, ny0 + 1, (x & 1) === 0 ? BLD[5]! : BLD[3]!);
    if ((x * 7) % 3 === 0) g.set(x, ny0 + 2, BLD[4]!);
  }
  g.set(Math.round(cx), ny0 + 1, PAL.bone[6]!);
  g.set(Math.round(cx - nw / 2), ny0, BLD[6]!);
  g.set(Math.round(cx) + 1, ny0 + 3, BLD[5]!);
  return g;
}

function arm(kind: BloodKind, ppu: number): PixelBuffer {
  const len = Math.max(10, Math.round(0.3 * ppu));
  const th = Math.max(1.2, 0.022 * ppu);
  const W = len + 8;
  const H = Math.round(th * 2) + 10;
  const g = new PixelBuffer(W, H);
  const y = H / 2;
  const mat = kind === 'undead' ? MAT.bone : MAT.flesh;
  const x0 = 4;
  const x1 = x0 + len * 0.72;
  if (kind === 'undead') {
    // radius and ulna, knuckled ends, finger bones
    g.capsule(x0, y - 1, x1, y - 1.5, th * 0.45, th * 0.4, shader(mat));
    g.capsule(x0, y + 1.5, x1, y + 1, th * 0.4, th * 0.36, shader(MAT.oldBone));
    g.fillCircle(x0, y, th * 0.8, PAL.bone[5]!);
    g.fillCircle(x1, y, th * 0.75, PAL.bone[4]!);
    for (let f = -1; f <= 1; f++) g.line(Math.round(x1 + 1), Math.round(y + f), Math.round(x0 + len), Math.round(y + f * 2.4), f === 0 ? PAL.bone[6]! : PAL.bone[4]!);
    g.set(x0 - 1, Math.round(y), PAL.blood[2]!);
    g.set(x0, Math.round(y) + 1, PAL.blood[1]!);
  } else {
    // a sleeve stump, forearm, slack hand
    g.capsule(x0, y, x0 + len * 0.3, y, th * 1.15, th * 1.05, shader(MAT.cloth));
    g.capsule(x0 + len * 0.28, y, x1, y + 0.5, th * 0.9, th * 0.7, shader(mat));
    g.capsule(x1, y + 0.5, x0 + len, y + 1.5, th * 0.85, th * 0.5, shader(mat));
    g.line(Math.round(x0 + len * 0.86), Math.round(y + 1), Math.round(x0 + len), Math.round(y + 3), PAL.flesh[2]!);
    // torn end
    for (let k = -Math.round(th); k <= Math.round(th); k++) {
      g.set(x0 - 1, Math.round(y + k), (k & 1) === 0 ? PAL.blood[5]! : PAL.blood[3]!);
      if (k % 2 === 0) g.set(x0 - 2, Math.round(y + k), PAL.blood[4]!);
    }
    g.set(x0 - 2, Math.round(y), PAL.bone[6]!);
    g.set(x0, Math.round(y - th), PAL.blood[6]!);
  }
  return g;
}
