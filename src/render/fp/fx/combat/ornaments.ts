// Reusable, natively rasterised material shapes. Sizes below are target-screen pixels,
// not a bitmap that is rescaled after shading: even a ring at rank four keeps its hole.
import { PixelBuffer } from '../../../pixel/buffer';
import { PAL } from '../../../pixel/palette';
import { prng } from '../../../pixel/prng';
import { type FpSprite, RANK_PX_PER_UNIT } from '../../types';
import type { Rank } from '../../../../data/ids';
import type { EffectId } from './registry';

export function flameRibbon(b: PixelBuffer, x: number, y: number, h: number, w: number, k: number) {
  const row = (v: number, n: number, off: number) =>
    x +
    w * (0.54 * Math.sin(v * 7 + k) * v + 0.43 * Math.sin(3 * v + k) * v * v + off * (1 - v)) +
    n * w * (1 - v) ** 0.78 * (0.62 + 0.38 * Math.sin(v * 8 - k));
  for (let iy = 0; iy < h; iy++) {
    const u = iy / h,
      yy = Math.round(y - iy),
      l = row(u, -1, 0),
      r = row(u, 1, 0);
    b.hline(Math.round(l), Math.round(r), yy, PAL.gold[u > 0.88 ? 3 : 2]!);
    if (u < 0.91) b.hline(Math.round(row(u, -0.77, 0)), Math.round(row(u, 0.61, 0)), yy, PAL.gold[u < 0.62 ? 4 : 5]!);
    if (u < 0.67) b.hline(Math.round(row(u, -0.46, -0.12)), Math.round(row(u, 0.32, -0.12)), yy, PAL.gold[6]!);
    if (u < 0.34) b.hline(Math.round(row(u, -0.24, -0.16)), Math.round(row(u, 0.19, -0.16)), yy, PAL.gold[7]!);
  }
}
export function crystal(b: PixelBuffer, x: number, y: number, dx: number, dy: number, w: number) {
  const len = Math.hypot(dx, dy) || 1,
    nx = (dy * w) / len,
    ny = (-dx * w) / len,
    l: [number, number] = [x + dx * 0.3 + nx, y + dy * 0.3 + ny],
    r: [number, number] = [x + dx * 0.3 - nx, y + dy * 0.3 - ny],
    tip: [number, number] = [x + dx, y + dy],
    base: [number, number] = [x, y];
  b.fillPolygon([base, l, tip, r], PAL.teal[2]!)
    .fillPolygon([base, l, tip], PAL.teal[5]!)
    .line(...l, ...tip, PAL.teal[7]!)
    .line(...base, ...r, PAL.teal[4]!);
  if (w > 2) b.line(x + dx * 0.42, y + dy * 0.42, x + dx * 0.63 + nx * 0.4, y + dy * 0.63 + ny * 0.4, PAL.teal[6]!);
}
export function link(b: PixelBuffer, x: number, y: number, r: number, thin: boolean, angle: number) {
  const ax = Math.cos(angle),
    ay = Math.sin(angle),
    w = r * (thin ? 0.37 : 0.75),
    pts: [number, number][] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6,
      dx = Math.cos(a) * r,
      dy = Math.sin(a) * w;
    pts.push([x + dx * ax - dy * ay, y + dy * ax + dx * ay]);
  }
  for (let i = 0; i < 12; i++) {
    const p = pts[i]!,
      q = pts[(i + 1) % 12]!;
    b.capsule(...p, ...q, Math.max(0.7, r * 0.23), Math.max(0.7, r * 0.23), (s) =>
      s > 0.38 ? PAL.violet[i > 6 ? 6 : 4]! : s > -0.4 ? PAL.steel[i > 6 ? 4 : 2]! : PAL.violet[1]!,
    );
  }
}
export function drop(b: PixelBuffer, x: number, y: number, h: number, w: number, ichor = false) {
  const r = ichor ? PAL.sick : PAL.blood;
  b.capsule(x - w * 0.7, y - h, x, y, 0.5, w, (s) => (s > 0.65 ? r[5]! : s > 0.15 ? r[4]! : s > -0.52 ? r[3]! : r[1]!));
  b.fillEllipse(x - w, y - w * 0.65, w * 2, w * 1.8, (xx) => r[xx < x ? 5 : 3]!).line(
    x - w * 0.5,
    y - w * 0.3,
    x - w * 0.5,
    y + w * 0.42,
    r[7]!,
  );
}
const nearIds: readonly EffectId[] = [
  'burn',
  'bleed',
  'frostbite',
  'cursed',
  'hallowed',
  'blight',
  'shocked',
  'stun',
  'marked',
  'guard',
  'riposte',
  'blind',
  'regen',
  'frenzy',
  'drowning',
];
const cache = new Map<string, FpSprite>();
export function vestment(id: EffectId, frame: number, rank: Rank): FpSprite | undefined {
  if (!nearIds.includes(id)) return;
  const key = `${id}:${frame}:${rank}`,
    cached = cache.get(key);
  if (cached) return cached;
  const ppu = RANK_PX_PER_UNIT[rank - 1]!,
    w = Math.ceil(ppu * 0.77),
    h = Math.ceil(ppu * 0.98),
    b = new PixelBuffer(w, h),
    cx = w * 0.5,
    cy = h * 0.52,
    p = frame / 16,
    turn = p * Math.PI * 2,
    rng = prng(id);
  // Normalized offsets from the ribcage. Side-specific wounds and lopsided trajectories
  // keep the character visible between the two ascending/falling streams.
  const X = (x: number) => cx + x * ppu,
    Y = (z: number) => cy - z * ppu;
  if (id === 'burn') {
    for (let i = 0; i < 28; i++) {
      const side = i % 2 ? 1 : -1,
        a = rng.range(-0.09, 0.09),
        z = rng.range(-0.33, 0.05),
        x = X(side * (z < -0.18 ? 0.08 : 0.125) + a * 0.57),
        y = Y(z);
      // Tongues, not balloons (style rules v2 #17): 3–5 px wide at the root at rank 1 and tapering, licking up
      // from the body's edges; the near-white core is a sliver. The flames stay well under a sixth of the figure,
      // so what burns is still seen burning.
      flameRibbon(
        b,
        x,
        y,
        ppu * (0.07 + rng.range(0.02, 0.11)) * (1 + 0.22 * Math.sin(turn + i)),
        Math.max(1.1, ppu * rng.range(0.007, 0.013)),
        turn + i * 2.2,
      );
    }
    for (let i = 0; i < 37; i++) {
      const v = (p + rng.next()) % 1,
        x = X(rng.jitter(0.18) + Math.sin(turn + i) * 0.014),
        y = Y(v * 0.55 - 0.22);
      // embers: sparks drawn along their rise
      b.capsule(x - 0.5, y + ppu * 0.016, x, y, 0.4, 0.75, (s) => (s > 0.3 ? PAL.gold[6]! : PAL.gold[4]!));
    }
  } else if (id === 'frostbite') {
    for (const side of [-1, 1])
      for (let i = 0; i < 19; i++) {
        const site = i % 5;
        const x = (site === 4 ? 0.046 : site === 3 ? 0.17 : 0.124) * side + rng.jitter(site === 4 ? 0.015 : 0.027),
          z = (site === 4 ? 0.304 : site === 3 ? 0.035 : 0.177) + rng.jitter(0.014),
          len = rng.range(0.021, 0.047) * (1 + 0.08 * Math.sin(turn + i));
        crystal(
          b,
          X(x),
          Y(z),
          side * ppu * rng.range(0.006, 0.021),
          ppu * len * (i % 3 ? 1 : -1),
          rng.range(0.005, 0.014) * ppu,
        );
      }
    for (let i = 0; i < 11; i++) {
      const u = (p + i / 11) % 1,
        x = X(0.025 + u * 0.2),
        y = Y(0.28 - 0.033 * Math.sin(i + turn));
      b.polyline(
        [
          [x, y],
          [x + ppu * 0.019, y - ppu * 0.012],
          [x + ppu * 0.048, y - ppu * 0.01],
        ],
        PAL.teal[u < 0.35 ? 4 : 2]!,
      );
    }
  } else if (id === 'cursed') {
    for (let j = 0; j < 3; j++) {
      const n = j === 0 ? 18 : 23;
      for (let i = 0; i < n; i++) {
        const u = i / (n - 1),
          x = j === 0 ? 0.086 * Math.cos(u * Math.PI * 2 + turn * 0.12) : (j === 1 ? 1 : -1) * (0.154 - u * 0.105),
          z = j === 0 ? 0.356 + 0.024 * Math.sin(u * Math.PI * 2 + turn * 0.12) : 0.22 - u * 0.44 + 0.09 * u * u;
        link(
          b,
          X(x),
          Y(z),
          ppu * 0.0115 + (i % 2) * 0.25,
          (i & 1) === 1,
          j === 0 ? 0.22 * Math.sin(u * Math.PI * 2) : j === 1 ? 1.22 : 1.92,
        );
      }
    }
  } else if (id === 'bleed') {
    for (let n = 0; n < 3; n++) {
      const z = 0.12 - n * 0.075,
        x = n === 1 ? 0.073 : n === 0 ? -0.086 : -0.055,
        y = Y(z),
        len = ppu * (n === 1 ? 0.049 : rng.range(0.07, 0.095));
      const slant = n === 0 ? 0.24 : n === 2 ? -0.14 : 0.04;
      // Everted rim on a split, clotted interior and a fresh line on the upper edge.
      b.capsule(X(x) - len * 0.42, y + len * slant, X(x) + len * 0.42, y - len * slant, ppu * 0.015, ppu * 0.011, (s) =>
        s > 0.54 ? PAL.blood[6]! : PAL.blood[2]!,
      );
      for (let j = 0; j < 5; j++) {
        const xx = X(x) + len * (j / 5 - 0.5),
          base = y + len * slant * (1 - j * 0.43),
          end = base + ppu * (0.035 + 0.07 * Math.sin(j * 1.42 + 0.7 + n) ** 2);
        const bend = Math.sin(j * 3 + n) * ppu * 0.009;
        b.capsule(xx, base, xx + bend, (base + end) * 0.5, ppu * 0.012, ppu * 0.007, (s) =>
          s > 0.58 ? PAL.blood[5]! : PAL.blood[2]!,
        );
        b.capsule(xx + bend, (base + end) * 0.5, xx + 1, end, ppu * 0.007, ppu * 0.005, (s) =>
          s > 0.45 ? PAL.blood[5]! : PAL.blood[2]!,
        );
        const v = (p + j / 5) % 1;
        drop(b, xx + 1 + v * 2, end + v * v * ppu * 0.17, ppu * (0.025 + 0.023 * v), ppu * 0.009);
      }
    }
  } else if (id === 'blight') {
    for (let i = 0; i < 24; i++) {
      const u = (p + rng.next()) % 1,
        x = X(0.09 * Math.sin(i * 4.1 + u) + u * 0.025),
        y = Y(0.26 - u * 0.47),
        r = ppu * (0.009 + u * 0.02);
      b.fillCircle(x, y, r, PAL.sick[2]!)
        .strokeEllipse(x - r, y - r, r * 2, r * 2, PAL.sick[5]!)
        .line(x - r * 0.6, y - r * 0.65, x - r * 0.05, y - r * 0.9, PAL.sick[7]!);
      if (i % 4 === 0) drop(b, x, y + r * 2, r * 3, r * 0.45, true);
    }
  } else if (id === 'shocked') {
    for (let n = 0; n < 4; n++) {
      const side = n % 2 ? 1 : -1;
      let prev: [number, number] = [X(0.085 * side), Y(0.27 - (n % 2) * 0.12)];
      for (let i = 0; i < 8; i++) {
        const [x, y] = prev,
          next: [number, number] = [X(side * (0.11 + 0.043 * Math.sin(i * 2.8 + turn * 2 + n * 0.7))), y + ppu * 0.031];
        b.capsule(x, y, ...next, ppu * 0.006, 0.55, (q) => (q > 0.15 ? PAL.steel[7]! : PAL.teal[5]!)).line(
          x,
          y,
          ...next,
          PAL.steel[8]!,
        );
        if (i % 3 === 0)
          b.polyline(
            [
              [x, y],
              [x + side * ppu * 0.035, y + ppu * 0.015],
              [x + side * ppu * 0.025, y + ppu * 0.037],
              [x + side * ppu * 0.061, y + ppu * 0.054],
            ],
            PAL.teal[6]!,
          );
        prev = next;
      }
    }
  } else if (id === 'stun' || id === 'marked') {
    const k = id === 'stun' ? 3 : 1;
    for (let i = 0; i < k; i++) {
      const a = turn + (i * 2 * Math.PI) / k,
        x = X(k === 1 ? 0 : Math.cos(a) * 0.16),
        y = Y(0.37 + Math.sin(a) * (k === 1 ? 0.011 : 0.04));
      if (id === 'stun') {
        const pts: [number, number][] = [];
        for (let j = 0; j < 8; j++) {
          const t = j * Math.PI * 0.25,
            u = j % 2 ? 0.009 : 0.032;
          pts.push([x + Math.cos(t) * ppu * u, y + Math.sin(t) * ppu * u]);
        }
        b.fillPolygon(pts, PAL.gold[5]!)
          .line(x, y - ppu * 0.029, x, y + ppu * 0.016, PAL.bone[7]!)
          .fillCircle(x, y, 1.1, PAL.gold[7]!);
      } else {
        const w = ppu * 0.115,
          h = ppu * 0.048;
        b.fillPolygon(
          [
            [x - w, y],
            [x - w * 0.45, y - h],
            [x + w * 0.36, y - h],
            [x + w, y],
            [x + w * 0.3, y + h],
            [x - w * 0.35, y + h],
          ],
          PAL.blood[3]!,
        )
          .fillEllipse(x - h * 0.93, y - h, 1.86 * h, 2 * h, PAL.blood[6]!)
          .fillEllipse(x - h * 0.28, y - h, h * 0.56, 2 * h, PAL.blood[0]!)
          .plot(Math.round(x - h * 0.4), Math.round(y - h * 0.62), PAL.bone[7]!);
      }
    }
  } else if (id === 'blind') {
    const x = X(-0.056),
      y = Y(0.297),
      w = ppu * 0.116,
      h = ppu * 0.04;
    b.fillPolygon(
      [
        [x, y],
        [x + w * 0.85, y + h * 0.12],
        [x + w, y],
        [x + w * 0.88, y + h],
        [x + w * 0.2, y + h * 0.82],
        [x, y + h],
      ],
      PAL.violet[1]!,
    ).line(x, y, x + w * 0.88, y + h * 0.16, PAL.violet[4]!);
    b.polyline(
      [
        [x + w, y + h * 0.23],
        [x + w * 1.41, y + h],
        [x + w * 1.65, y + h * 0.71 + Math.sin(turn) * 2],
      ],
      PAL.violet[4]!,
    );
  } else if (id === 'guard' || id === 'riposte' || id === 'frenzy') {
    for (const side of [-1, 1])
      for (let i = 0; i < 7; i++) {
        const x = X(side * (0.14 + 0.045 * Math.sin((i / 6) * Math.PI))),
          y = Y(0.19 - i * 0.063 + Math.sin(turn) * 0.01),
          len = ppu * 0.06;
        const mat = id === 'guard' ? PAL.steel : id === 'frenzy' ? PAL.blood : PAL.gold;
        const tip: [number, number] =
          id === 'guard' ? [x + side * len * 0.21, y + len * 1.4] : [x + side * len * 0.65, y - len * 1.5];
        b.fillPolygon(
          [[x, y], [x + side * len * 0.52, y - len * 0.15], tip, [x - side * len * 0.12, y + len * 0.42]],
          mat[3]!,
        ).line(x + side * len * 0.52, y - len * 0.15, ...tip, mat[6]!);
        if (id === 'guard') b.fillCircle(x + side * len * 0.22, y + len * 0.21, ppu * 0.007, mat[6]!);
      }
  } else if (id === 'drowning') {
    // post-MVP drowned abbey (ADR 0029): black water standing round the chest, runnels falling from it, the last
    // breath going up in bubbles
    const lvl = Y(0.08 + Math.sin(turn) * 0.015);
    for (let i = 0; i < 3; i++) b.strokeEllipse(X(-0.25), lvl - ppu * 0.05 + i * 2, ppu * 0.5, ppu * 0.1, PAL.teal[i === 1 ? 5 : 2]!);
    b.strokeEllipse(X(-0.21), lvl + ppu * 0.1, ppu * 0.42, ppu * 0.08, PAL.night[3]!);
    for (let i = 0; i < 10; i++) {
      const x = X(rng.jitter(0.2)),
        y = Y(0.04 - ((p + i / 10) % 1) * 0.3);
      b.line(x, y, x, y + ppu * 0.035, PAL.teal[3]!);
    }
    for (let i = 0; i < 9; i++) {
      const v = (p + i / 9) % 1,
        x = X(rng.jitter(0.13) + Math.sin(turn + i) * 0.01),
        y = Y(0.14 + v * 0.3),
        r = Math.max(1, ppu * 0.011 * (1 + (i % 3)));
      b.strokeEllipse(x - r, y - r, r * 2, r * 2, PAL.teal[v > 0.75 ? 4 : 7]!);
    }
  } else {
    const yy = Y(-0.29 + p * 0.51);
    for (let i = 0; i < 3; i++)
      b.strokeEllipse(X(-0.23), yy - ppu * 0.044 + i * 2, ppu * 0.46, ppu * 0.088, PAL.gold[i === 1 ? 6 : 3]!);
    if (id === 'hallowed')
      for (let i = 0; i < 13; i++) {
        const a = (i * Math.PI * 2) / 13,
          x = X(0.21 * Math.cos(a)),
          y = Y(0.383 + 0.042 * Math.sin(a)),
          len = ppu * (i % 3 === 0 ? 0.095 : 0.041);
        crystal(b, x, y, Math.cos(a) * len, -len, ppu * 0.012);
      }
    if (id === 'hallowed')
      b.map((c) => {
        const j = PAL.teal.indexOf(c);
        return j < 0 ? c : PAL.gold[j]!;
      });
    else {
      b.map((c) => {
        const j = PAL.gold.indexOf(c);
        return j < 0 ? c : PAL.teal[j]!;
      });
      for (let i = 0; i < 15; i++) {
        const x = X(rng.jitter(0.16)),
          y = Y(-0.28 + ((p + i / 15) % 1) * 0.57);
        b.line(x, y - ppu * 0.012, x, y + ppu * 0.012, PAL.teal[7]!).line(x - 1, y, x + 1, y, PAL.teal[6]!);
      }
    }
  }
  const sprite = {
    buf: b,
    ox: Math.round(cx),
    oy: Math.round(cy),
    pxPerUnit: ppu,
    emissive: Uint8Array.from(b.data, (c) => +(c !== 0)),
  };
  if (cache.size >= 72) cache.delete(cache.keys().next().value!);
  cache.set(key, sprite);
  return sprite;
}
