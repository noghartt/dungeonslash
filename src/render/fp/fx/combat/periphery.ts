// First-person status tells painted against the glass, not projected from the enemy. Draw
// narrow side tiles so the optical centre and reticle ALWAYS remain unobstructed.
import { PixelBuffer } from '../../../pixel/buffer';
import { PAL } from '../../../pixel/palette';
import { fbm2, prng } from '../../../pixel/prng';
import { bayer4 } from '../../../pixel/dither';
import { drop, flameRibbon, link } from './ornaments';
import type { EffectId } from './registry';

const ids: readonly EffectId[] = ['bleed', 'burn', 'hallowed', 'cursed', 'blight'];
const cache = new Map<string, PixelBuffer>();
// Two simultaneous 640×360 statuses occupy 2 × 16 phases × two 108×360 edge
// tiles. Keep those cycles hot, but cap bytes (not just entry count) for other sizes.
const PIXEL_BUDGET = 2 * 16 * 2 * 108 * 360;
let cachedPixels = 0;
function edge(id: EffectId, frame: number, w: number, h: number, right: boolean) {
  const key = `${id}:${frame}:${w}:${h}:${+right}`,
    old = cache.get(key);
  if (old) return old;
  const b = new PixelBuffer(w, h),
    s = h / 360,
    rng = prng(id + right),
    p = frame / 16,
    a = p * 2 * Math.PI;
  // x is measured IN from each edge; asymmetry in the two seeds prevents a mirror border.
  const X = (x: number) => (right ? w - 1 - x : x);
  if (id === 'bleed') {
    const r = PAL.blood;
    for (let j = 0; j < 11; j++) {
      const x = w * rng.range(-0.05, 0.93),
        y = -h * rng.range(0, 0.05),
        thick = s * rng.range(2, 5.5),
        run = h * (1.05 - x / w) * rng.range(0.22, 0.72);
      let last: [number, number] = [X(x), y];
      for (let i = 0; i < 13; i++) {
        const u = (i + 1) / 13,
          xx = X(x + w * 0.038 * Math.sin(u * 8 + j) * u),
          yy = y + u * run;
        b.capsule(...last, xx, yy, thick * (1 - u) + 0.9 * s, thick * (1 - u) + 0.7 * s, (q) =>
          q > 0.68 ? r[6]! : q > 0.2 ? r[4]! : r[2]!,
        );
        if (i % 5 === 0) b.capsule(xx, yy, X(x + w * 0.05), yy + h * 0.028, 0.8 * s, 1.4 * s, () => r[3]!);
        last = [xx, yy];
      }
      drop(b, last[0], last[1] + run * 0.43 * ((p + j / 11) % 1) ** 2, thick * 3, thick * 0.7);
    }
    // Lateral arterial flecks and attached wet menisci, rather than a flat red veil.
    for (let i = 0; i < 38; i++) {
      const x = w * rng.next() ** 2 * 0.62,
        y = h * rng.next(),
        r = rng.range(0.7, 3.6) * s;
      drop(b, X(x), y, r * 2.5, r);
    }
  } else if (id === 'burn') {
    // A narrow band of scorched halation. Bayer breaks its inner boundary; the tongues
    // themselves stay opaque pixel clusters and leave the hero's grasp unobstructed.
    for (let y = 0; y < h; y++) {
      const v = y / h,
        reach = w * (0.02 + 0.22 * v * v) * (1 + 0.14 * Math.sin(y * 0.09 + a));
      for (let k = 0; k < reach; k++) {
        if (k / reach < 0.65 || ((y & 3) * 3 + (k & 3) * 5) % 8 < 3) b.set(X(k), y, PAL.rust[k / reach < 0.26 ? 3 : 2]!);
      }
    }
    for (let i = 0; i < 29; i++) {
      const u = rng.next(),
        x = X(w * u * 0.94),
        base = h + rng.range(-0.025, 0.12) * h;
      flameRibbon(
        b,
        x,
        base,
        (0.057 + 0.114 * (1 - u) ** 2) * h * (1 + 0.09 * Math.sin(a + i)),
        s * (4 + (1 - u) * 13),
        a * 0.85 + i * 3,
      );
    }
    for (let i = 0; i < 13; i++) {
      const y = h * rng.range(0.17, 0.9);
      flameRibbon(
        b,
        X(w * rng.range(-0.02, 0.085)),
        y,
        0.019 * h + rng.next() * 0.055 * h,
        w * rng.range(0.045, 0.09),
        a + i,
      );
    }
    for (let i = 0; i < 45; i++) {
      const u = (p + rng.next()) % 1,
        x = X(w * rng.next() * (1 - u * 0.7)),
        y = h * (1 - u * 0.86);
      b.capsule(x - 1, y + s * 3, x, y, 0.55 * s, s * 1.3, () => PAL.gold[rng.chance(0.2) ? 6 : 4]!);
    }
  } else if (id === 'hallowed') {
    // A fragment of an illuminated manuscript: ogive, crocket leaves, punched quatrefoils.
    for (let j = 0; j < 3; j++) {
      const ww = w * (0.92 - j * 0.14),
        hh = h * (0.43 - j * 0.055);
      let last: [number, number] = [X(ww), 0];
      for (let i = 1; i <= 27; i++) {
        const u = i / 27,
          xx = X(ww * (1 - Math.sin((u * Math.PI) / 2))),
          yy = hh * u;
        b.capsule(...last, xx, yy, s * (j === 1 ? 1.55 : 1), s, () => PAL.gold[j === 1 ? 5 : 3]!);
        if (i % 4 === 0 && j === 0) {
          const n = right ? -1 : 1;
          b.fillPolygon(
            [
              [xx, yy],
              [xx + n * s * 2, yy - s * 10],
              [xx + n * s * 8, yy - s * 11],
              [xx + n * s * 5, yy - s * 5],
            ],
            PAL.gold[5]!,
          );
        }
        last = [xx, yy];
      }
    }
    for (let i = 0; i < 5; i++) {
      const xx = X(w * (0.09 + i * 0.15)),
        yy = h * (0.45 - i * 0.085);
      b.line(xx, 0, xx, yy, PAL.gold[2 + (i % 2)]!);
      const r = s * (i % 2 ? 3 : 5),
        len = 3 * r;
      b.fillPolygon(
        [
          [xx, yy - len],
          [xx + r, yy],
          [xx, yy + len],
          [xx - r, yy],
        ],
        PAL.gold[4]!,
      ).line(xx, yy - len, xx - r, yy, PAL.gold[7]!);
      b.line(xx - r * 2, yy, xx + r * 2, yy, PAL.gold[6]!);
    }
    for (let i = 0; i < 24; i++) {
      const u = (p + i / 24) % 1,
        x = X(rng.next() * w * 0.56),
        y = h * (1 - u);
      if (i % 4 === 0) b.line(x - 2 * s, y, x + 2 * s, y, PAL.gold[5]!);
      b.line(x, y - s, x, y + s * 2, PAL.gold[6]!);
    }
  } else if (id === 'cursed') {
    for (let j = 0; j < 3; j++) {
      const len = j === 0 ? 0.92 : j === 1 ? 0.54 : 0.31,
        rad = s * (j === 0 ? 8 : j === 1 ? 5.8 : 4.2),
        n = Math.ceil((h * len) / (rad * 1.46));
      let xx = 0,
        yy = 0;
      for (let i = 0; i < n; i++) {
        const u = i / (n - 1),
          x = w * ((1 - u) ** 2 * (0.86 - j * 0.21) + 0.075 + 0.046 * Math.sin(a + u * 5 + j));
        xx = X(x);
        yy = h * len * u;
        link(b, xx, yy, rad, i % 2 === 0, 1.49 + (right ? -1 : 1) * (0.38 * (1 - u) + 0.12 * Math.sin(u * 4 + a)));
      }
      b.fillPolygon(
        [
          [xx, yy],
          [xx + rad * 1.2, yy + rad * 1.8],
          [xx, yy + rad * 4],
          [xx - rad * 1.2, yy + rad * 1.8],
        ],
        PAL.violet[4]!,
      )
        .fillEllipse(xx - rad * 0.64, yy + rad, rad * 1.28, rad * 1.5, PAL.violet[6]!)
        .line(xx, yy + rad, xx, yy + rad * 2.3, PAL.night[0]!);
    }
  } else {
    // Bilious peripheral ulcer: capillaries branch out of raised, wet seed pods, low on the lens.
    for (let y = 0; y < h; y += 2)
      for (let x = 0; x < w * 0.67; x += 2) {
        const dist = x / w + Math.min(y / h, (h - y) / h) * 1.6;
        if (dist > 0.62) continue;
        const cloud = fbm2((x + frame * 0.6) / (12 * s), (y - frame * s) / (15 * s), 31 + (right ? 9 : 0), 2);
        if (cloud > 0.34 + dist * 0.94)
          for (let j = 0; j < 2; j++)
            for (let i = 0; i < 2; i++)
              if (bayer4(x + i, y + j) < (cloud - dist) * 0.86) b.plot(X(x + i), y + j, PAL.sick[cloud > 0.67 ? 3 : 2]!);
      }
    for (let j = 0; j < 6; j++) {
      const x = X(w * rng.range(0.04, 0.54)),
        fall = (p + j * 0.18) % 1,
        h0 = rng.range(0.008, 0.067) * h;
      b.capsule(x, -s, x + s * 0.4, h0, s * 2, s * 0.77, () => PAL.sick[3]!);
      drop(b, x, h0 + fall * fall * 0.12 * h, 3.5 * s, 1.6 * s, true);
    }
    for (let cluster = 0; cluster < 5; cluster++) {
      const u = cluster / 5,
        baseY = h * (0.98 - 0.72 * u) + rng.jitter(10) * s,
        span = w * (0.13 + 0.52 * (1 - u) ** 2),
        root = X(-2 * s),
        tip = X(span);
      // Connect neighbouring blisters with fleshy cords, not ruler-straight border lines.
      b.capsule(root, baseY - h * 0.065, X(span * 0.4), baseY - h * 0.031, s * 4, s * 3, (q) =>
        q > 0.35 ? PAL.sick[4]! : PAL.sick[1]!,
      );
      b.capsule(X(span * 0.4), baseY - h * 0.031, tip, baseY, s * 3, s * 1.2, (q) =>
        q > 0.4 ? PAL.sick[4]! : PAL.sick[2]!,
      );
      for (let i = 0; i < 14; i++) {
        const v = rng.next(),
          xx = X(v * span + rng.jitter(6) * s),
          yy = baseY - h * 0.048 * (1 - v) + rng.jitter(8) * s,
          rr = s * rng.range(2.5, 8.5) * (1 - 0.4 * u);
        b.fillEllipse(xx - rr, yy - rr * 0.78, 1.95 * rr, rr * 1.55, PAL.sick[2]!)
          .fillEllipse(xx - rr * 0.85, yy - rr * 0.75, 1.6 * rr, 1.1 * rr, PAL.sick[4]!)
          .fillEllipse(xx - rr * 0.55, yy - rr * 0.67, rr * 0.81, rr * 0.48, PAL.sick[6]!);
        if (i % 3 === 0) {
          b.fillCircle(xx + rr * 0.2, yy, Math.max(1, rr * 0.24), PAL.blood[2]!);
          drop(b, xx, yy + rr * (2.8 + ((p + i * 0.22) % 1) * 4), rr * 2, rr * 0.3, true);
        }
      }
    }
  }
  const pixels = w * h;
  if (pixels <= PIXEL_BUDGET) {
    while (cachedPixels + pixels > PIXEL_BUDGET || cache.size >= 96) {
      const oldest = cache.keys().next().value!;
      cachedPixels -= cache.get(oldest)!.data.length;
      cache.delete(oldest);
    }
    cache.set(key, b);
    cachedPixels += pixels;
  }
  return b;
}
export function drawPeriphery(dst: PixelBuffer, id: EffectId, frame: number, level: number) {
  if (!ids.includes(id)) return false;
  const w = Math.max(1, Math.round(Math.min(dst.w * 0.18, dst.h * 0.3)));
  for (const right of [false, true]) {
    const tile = edge(id, frame, w, dst.h, right),
      x = right ? dst.w - w : 0;
    if (level >= 0.95) dst.blit(tile, x, 0);
    else dst.blitDithered(tile, x, 0, level);
  }
  return true;
}
