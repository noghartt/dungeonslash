// Plain debug textures and sprites for the renderer-core test scenes (the real gothic textures, props and enemies
// are other areas' work). On-palette, deterministic, generated once and cached.

import { PixelBuffer } from '../../pixel/buffer';
import { PAL } from '../../pixel/palette';
import { outline } from '../../pixel/post';
import { hash3, noise3 } from '../../pixel/prng';
import { TEX, type FpSprite, type FpTexture } from '../types';

const cache = new Map<string, unknown>();
function once<T>(key: string, make: () => T): T {
  let v = cache.get(key) as T | undefined;
  if (v === undefined) {
    v = make();
    cache.set(key, v);
  }
  return v;
}

function tex(id: string, h: number, draw: (b: PixelBuffer) => void, emissive?: (b: PixelBuffer) => Uint8Array): FpTexture {
  return once(`tex:${id}`, () => {
    const buf = new PixelBuffer(TEX, h);
    draw(buf);
    const t: FpTexture = { id, buf };
    if (emissive) t.emissive = emissive(buf);
    return t;
  });
}

/** Running-bond blocks: `bw × bh` texel bricks with 1 px mortar, a lit top-left edge and a dark bottom-right edge. */
function masonry(b: PixelBuffer, y0: number, y1: number, bw: number, bh: number, ramp: readonly number[], base: number, mortar: number, seed: number): void {
  for (let y = y0; y < y1; y++) {
    const course = Math.floor((y - y0) / bh);
    const yy = (y - y0) % bh;
    const shift = course % 2 === 0 ? 0 : bw >> 1;
    for (let x = 0; x < TEX; x++) {
      const xs = (x + shift) % TEX;
      const col = Math.floor(xs / bw);
      const xx = xs % bw;
      if (yy === bh - 1 || xx === bw - 1) {
        b.set(x, y, mortar);
        continue;
      }
      const h = hash3(col, course, seed);
      let step = base + ((h % 5 === 0 ? 1 : 0) - (h % 7 === 0 ? 1 : 0));
      if (yy === 0 || xx === 0) step += 1; // lit arris (light from the upper left)
      else if (yy === bh - 2 || xx === bw - 2) step -= 1; // shadowed arris
      else if (noise3(x, y, seed + 9) < 0.07) step -= 1; // pitting, under half a ramp step on average
      b.set(x, y, ramp[Math.max(1, Math.min(ramp.length - 1, step))]!);
    }
  }
}

/** Catacomb wall: a base course of big blocks under 16 × 8 bricks. */
export const debugBrick = (): FpTexture =>
  tex('debug_brick', TEX, (b) => {
    masonry(b, 0, 48, 16, 8, PAL.stone, 6, PAL.stone[3]!, 11);
    masonry(b, 48, 64, 32, 16, PAL.stone, 5, PAL.stone[2]!, 12);
    b.hline(0, TEX - 1, 47, PAL.stone[7]!); // plinth edge catches the light
  });

/** Cornice course (its lower 16 rows cap a 1.25-unit wall). */
export const debugCornice = (): FpTexture =>
  tex('debug_cornice', TEX, (b) => {
    masonry(b, 0, 64, 32, 16, PAL.stone, 5, PAL.stone[2]!, 13);
    b.fillRect(0, 48, TEX, 3, PAL.stone[4]!);
    b.hline(0, TEX - 1, 51, PAL.stone[7]!);
    b.hline(0, TEX - 1, 63, PAL.stone[3]!);
  });

/** Pale ashlar for the pillar (bone-tinted limestone drums). */
export const debugPillar = (): FpTexture =>
  tex('debug_pillar', TEX, (b) => {
    masonry(b, 0, 64, 64, 16, PAL.stone, 7, PAL.stone[4]!, 14);
    for (let x = 0; x < TEX; x++) {
      // fluting: darker grooves every 8 texels
      if (x % 8 === 7) b.vline(x, 0, 63, PAL.stone[5]!);
      else if (x % 8 === 0) b.vline(x, 0, 63, PAL.stone[8]!);
    }
    for (let y = 15; y < 64; y += 16) b.hline(0, TEX - 1, y, PAL.stone[4]!);
  });

/** Worn flagstones, 2 × 2 per cell. */
export const debugFloor = (): FpTexture =>
  tex('debug_floor', TEX, (b) => {
    masonry(b, 0, 64, 32, 32, PAL.stone, 5, PAL.stone[2]!, 21);
    for (let y = 0; y < TEX; y++) {
      for (let x = 0; x < TEX; x++) {
        const n = noise3(x >> 1, y >> 1, 22);
        if (n < 0.05 && x % 32 < 30 && y % 32 < 30 && x % 32 > 1 && y % 32 > 1) b.set(x, y, PAL.stone[4]!);
      }
    }
  });

/** Checker floor (alternate cells) to read the floor casting. */
export const debugFloorDark = (): FpTexture =>
  tex('debug_floor_dark', TEX, (b) => {
    masonry(b, 0, 64, 32, 32, PAL.stone, 4, PAL.stone[2]!, 23);
  });

/** Ceiling: planks / ribs running along x with a cross rib per cell. */
export const debugCeiling = (): FpTexture =>
  tex('debug_ceiling', TEX, (b) => {
    for (let y = 0; y < TEX; y++) {
      for (let x = 0; x < TEX; x++) {
        const plank = y >> 4;
        let step = 4 + (hash3(plank, x >> 5, 31) % 4 === 0 ? 1 : 0);
        if ((y & 15) === 15) step = 2;
        else if ((y & 15) === 0) step += 1;
        b.set(x, y, PAL.stone[step]!);
      }
    }
    b.fillRect(0, 0, 4, TEX, PAL.stone[6]!);
    b.vline(4, 0, 63, PAL.stone[3]!);
    b.vline(0, 0, 63, PAL.stone[7]!);
  });

/** Iron-banded oak door. */
export const debugDoor = (): FpTexture =>
  tex('debug_door', TEX, (b) => {
    for (let y = 0; y < TEX; y++) {
      for (let x = 0; x < TEX; x++) {
        const plank = x >> 3;
        let step = 3 + (hash3(plank, 0, 41) % 3 === 0 ? 1 : 0);
        if ((x & 7) === 7) step = 1;
        else if ((x & 7) === 0) step += 1;
        else if (noise3(x, y >> 2, 42) < 0.12) step -= 1;
        b.set(x, y, PAL.rust[step]!);
      }
    }
    for (const y of [8, 30, 52]) {
      b.fillRect(0, y, TEX, 5, PAL.steel[3]!);
      b.hline(0, TEX - 1, y, PAL.steel[5]!);
      b.hline(0, TEX - 1, y + 4, PAL.steel[1]!);
      for (let x = 4; x < TEX; x += 8) b.set(x, y + 2, PAL.steel[6]!);
    }
    b.fillRect(50, 34, 5, 7, PAL.steel[2]!);
    b.fillRect(51, 35, 3, 3, PAL.steel[6]!);
    b.vline(0, 0, 63, PAL.stone[2]!);
    b.vline(63, 0, 63, PAL.stone[2]!);
  });

/** Iron gate: bars with see-through gaps (alpha 0), two rails and spear tips. */
export const debugGate = (): FpTexture =>
  tex('debug_gate', TEX, (b) => {
    for (let x = 3; x < TEX; x += 8) {
      b.vline(x, 6, 63, PAL.steel[4]!);
      b.vline(x + 1, 6, 63, PAL.steel[2]!);
      b.set(x, 5, PAL.steel[5]!);
      b.set(x, 4, PAL.steel[5]!);
      b.set(x + 1, 5, PAL.steel[2]!);
    }
    for (const y of [12, 50]) {
      b.fillRect(0, y, TEX, 3, PAL.steel[3]!);
      b.hline(0, TEX - 1, y, PAL.steel[5]!);
      b.hline(0, TEX - 1, y + 2, PAL.steel[1]!);
    }
  });

/** Stone lintel over the gate (the lower 16 rows cap a 1.25-unit wall); the rest stays see-through. */
export const debugGateTop = (): FpTexture =>
  tex('debug_gate_top', TEX, (b) => {
    b.fillRect(0, 48, TEX, 16, PAL.stone[5]!);
    b.hline(0, TEX - 1, 48, PAL.stone[7]!);
    b.hline(0, TEX - 1, 63, PAL.stone[2]!);
    for (let x = 15; x < TEX; x += 16) b.vline(x, 49, 62, PAL.stone[3]!);
  });

/** Tall-nave test: a lancet window tile with emissive blood-red glass and lead cames. */
export const debugWindow = (): FpTexture =>
  tex(
    'debug_window',
    TEX,
    (b) => {
      masonry(b, 0, 64, 16, 8, PAL.stone, 6, PAL.stone[3]!, 51);
      for (let y = 6; y < 60; y++) {
        const half = y < 22 ? Math.round(Math.sqrt(Math.max(0, 1 - ((22 - y) / 16) ** 2)) * 12) : 12;
        for (let x = 32 - half; x < 32 + half; x++) {
          const came = x === 31 || x === 32 || y % 12 === 0 || (x + y) % 16 === 0;
          b.set(x, y, came ? PAL.stone[1]! : PAL.blood[5 + (hash3(x >> 3, y >> 3, 52) % 3)]!);
        }
        b.set(32 - half - 1, y, PAL.stone[8]!);
        b.set(32 + half, y, PAL.stone[4]!);
      }
    },
    (b) => {
      const m = new Uint8Array(b.w * b.h);
      const glass = new Set([PAL.blood[5]!, PAL.blood[6]!, PAL.blood[7]!]);
      for (let i = 0; i < m.length; i++) if (glass.has(b.data[i]!)) m[i] = 1;
      return m;
    },
  );

// ---- sprites ----------------------------------------------------------------------------------------------------

/**
 * A capsule figure (bone-white mannequin with ghost-teal emissive eyes), `HUMAN_HEIGHT` tall, generated natively
 * for `pxPerUnit` so it blits 1:1 at the matching distance. Origin between the feet.
 */
export function debugFigure(pxPerUnit: number, tint: 'bone' | 'flesh' | 'steel' = 'bone'): FpSprite {
  return once(`figure:${pxPerUnit.toFixed(3)}:${tint}`, () => {
    const hgt = Math.round(0.85 * pxPerUnit);
    const u = hgt / 100; // design units: a 100-px-tall figure
    const w = Math.max(12, Math.round(46 * u) + 4);
    const b = new PixelBuffer(w, hgt + 3);
    const cx = w / 2;
    const ramp = PAL[tint];
    const top = ramp.length - 1;
    const sh = (base: number) => (s: number): number => ramp[Math.max(0, Math.min(top, base + (s > 0.45 ? 1 : s < -0.3 ? -2 : s < 0.05 ? -1 : 0)))]!;
    const y = (v: number) => 1 + v * u;
    const x = (v: number) => cx + v * u;
    // far arm, legs, torso, near arm, head
    b.capsule(x(11), y(30), x(15), y(58), 3.2 * u, 2.4 * u, sh(top - 4));
    b.capsule(x(-5), y(56), x(-7), y(98), 4.4 * u, 2.8 * u, sh(top - 3));
    b.capsule(x(5), y(56), x(7), y(98), 4.4 * u, 2.8 * u, sh(top - 4));
    b.capsule(x(0), y(26), x(0), y(54), 9.5 * u, 7 * u, sh(top - 2));
    b.capsule(x(-11), y(30), x(-16), y(58), 3.4 * u, 2.6 * u, sh(top - 2));
    b.fillEllipse(Math.round(x(-7.5)), Math.round(y(2)), Math.max(3, Math.round(15 * u)), Math.max(3, Math.round(17 * u)), (px, py) =>
      ramp[Math.max(0, top - 1 - (px - x(0) > 2.5 * u ? 1 : 0) - (py - y(2) > 12 * u ? 1 : 0))]!,
    );
    const eyeY = Math.round(y(9));
    const eyeW = Math.max(1, Math.round(2.2 * u));
    b.fillRect(Math.round(x(-4.5)), eyeY, eyeW, eyeW, PAL.teal[7]!);
    b.fillRect(Math.round(x(2.2)), eyeY, eyeW, eyeW, PAL.teal[7]!);
    outline(b);
    const emissive = new Uint8Array(b.w * b.h);
    for (let i = 0; i < emissive.length; i++) if (b.data[i] === PAL.teal[7]!) emissive[i] = 1;
    return { buf: b, ox: Math.round(cx), oy: hgt + 2, pxPerUnit, emissive };
  });
}

/** An iron sconce with a pitch torch; origin at the bracket (mount it ~0.1 off a wall at z ≈ 0.55). */
export function debugSconce(pxPerUnit: number, lit: boolean, frame = 0): FpSprite {
  return once(`sconce:${pxPerUnit.toFixed(3)}:${lit}:${frame}`, () => {
    const u = pxPerUnit / 160;
    const w = Math.max(7, Math.round(22 * u));
    const h = Math.max(12, Math.round(52 * u));
    const b = new PixelBuffer(w + 2, h + 2);
    const cx = (w + 2) / 2;
    const emissive = new Uint8Array(b.w * b.h);
    // bracket and shaft
    b.capsule(cx, 1 + 26 * u, cx, 1 + 50 * u, 1.6 * u + 0.4, 1.2 * u + 0.4, (s) => PAL.rust[s > 0.2 ? 4 : 2]!);
    b.fillRect(Math.round(cx - 4 * u), Math.round(1 + 24 * u), Math.max(3, Math.round(8 * u)), Math.max(2, Math.round(4 * u)), PAL.steel[3]!);
    b.hline(Math.round(cx - 4 * u), Math.round(cx + 4 * u) - 1, Math.round(1 + 24 * u), PAL.steel[5]!);
    outline(b);
    if (lit) {
      // flame: three nested teardrops on the gold ramp, wobbling per frame
      const wob = [0, 1, -1, 0][frame & 3]!;
      const flame = (rx: number, ry: number, top: number, c: number, dx: number) => {
        for (let yy = 0; yy < ry * 2; yy++) {
          const t = yy / (ry * 2);
          const half = Math.sin(Math.PI * Math.pow(t, 0.62)) * rx;
          const lean = (1 - t) * dx;
          for (let xx = Math.round(cx - half + lean); xx < Math.round(cx + half + lean); xx++) {
            const py = Math.round(top + yy);
            if (b.inBounds(xx, py)) {
              b.set(xx, py, c);
              emissive[py * b.w + xx] = 1;
            }
          }
        }
      };
      flame(7 * u + 0.5, 12 * u, 1 + 1 * u, PAL.gold[4]!, wob * u * 2);
      flame(5 * u + 0.3, 9 * u, 1 + 6 * u, PAL.gold[5]!, wob * u * 1.4);
      flame(2.6 * u + 0.2, 5.5 * u, 1 + 12 * u, PAL.gold[7]!, wob * u);
    }
    return { buf: b, ox: Math.round(cx), oy: Math.round(1 + 26 * u), pxPerUnit, emissive };
  });
}

/** A candle stub with a tiny flame; origin at its base. */
export function debugCandle(pxPerUnit: number): FpSprite {
  return once(`candle:${pxPerUnit.toFixed(3)}`, () => {
    const u = pxPerUnit / 160;
    const w = Math.max(3, Math.round(5 * u));
    const h = Math.max(6, Math.round(22 * u));
    const b = new PixelBuffer(w + 2, h + 2);
    const fl = Math.max(2, Math.round(7 * u));
    b.fillRect(1, 1 + fl, w, h - fl, PAL.bone[5]!);
    b.vline(1, 1 + fl, h, PAL.bone[6]!);
    b.vline(w, 1 + fl, h, PAL.bone[3]!);
    outline(b);
    const emissive = new Uint8Array(b.w * b.h);
    const cx = Math.floor((w + 2) / 2);
    for (let y = 1; y <= fl; y++) {
      const c = y < fl * 0.5 ? PAL.gold[5]! : PAL.gold[7]!;
      for (let x = cx - (y > fl * 0.4 && w > 3 ? 1 : 0); x <= cx + (y > fl * 0.4 && w > 3 ? 1 : 0); x++) {
        b.set(x, y, c);
        emissive[y * b.w + x] = 1;
      }
    }
    return { buf: b, ox: cx, oy: h + 1, pxPerUnit, emissive };
  });
}
