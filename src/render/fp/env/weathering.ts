// Cold reflected light, mortar staining and seam occlusion on architecture. Albedo variants are
// immutable, cached per material: no texture synthesis in a hot frame. Emissive deposits stay intact.
import { PAL, ramp, rampOf } from '../../pixel/palette';
import { hash3 } from '../../pixel/prng';
import type { FpTexture } from '../types';
const cache = new WeakMap<FpTexture, Map<string, FpTexture>>();
export function aged(t: FpTexture, amount: number, seam = false): FpTexture {
  // assets v2 (ADR 0036): painted tiles carry their own age and tile as they were painted
  if (t.authored) return t;
  const key = `${amount}:${seam}`,
    by = cache.get(t) ?? new Map<string, FpTexture>();
  cache.set(t, by);
  const hit = by.get(key);
  if (hit) return hit;
  const buf = t.buf.clone();
  for (let i = 0; i < buf.data.length; i++) {
    if (t.emissive?.[i] || !buf.data[i]) continue;
    const ref = rampOf(buf.data[i]!);
    if (!ref) continue;
    const x = i % buf.w,
      y = Math.floor(i / buf.w),
      shadow = seam && y > buf.h - 4 ? 2 : 0;
    let v = ref.index - amount - shadow,
      mat = ref.ramp;
    if (mat === 'stone' && v < 6) mat = 'night';
    if (mat === 'bone' && amount > 0) {
      v = ref.index + 1 - amount - shadow;
      mat = v < 4 ? 'night' : 'stone';
    }
    // The central blood channel runs along x. Outside its carved lip the material is veined slate.
    if (mat === 'blood' && (t.id === 'checker_marble' || (t.id.includes('channel') && (y < 23 || y > 40)))) {
      mat = 'night';
      v = Math.min(4, v + 1);
    }
    if (mat === 'teal' && ref.index < 6 && t.id !== 'choir_grille') {
      mat = 'night';
      v += 1;
    }
    // Moss thumbprints bloom from the lower lip in patches rather than snowing over the tile.
    if (seam && y > buf.h - 8 && hash3(x >> 2, y >> 2, 7) % 5 === 0 && v > 1) {
      mat = 'sick';
      v = 1;
    }
    buf.data[i] = ramp(mat, v);
  }
  // Drafted tool marks: groups of short oblique chisel cuts inside the stone face, each notch
  // with a cold lower arris. Stop at mortar/material changes; never incise painted glass or bones.
  const salt = Array.from(t.id).reduce((a, c) => (31 * a + c.charCodeAt(0)) | 0, 13);
  for (let ty = 2; ty < buf.h - 4; ty += 8)
    for (let tx = 2; tx < buf.w - 6; tx += 9) {
      const h = hash3(tx, ty, salt);
      if (h % 3 === 0) continue;
      const x = tx + (h % 3),
        y = ty + ((h >>> 4) % 4);
      for (let j = 0; j < 2 + (h % 2); j++)
        for (let q = 0; q < 2 + (j % 2); q++) {
          const i = (y + q) * buf.w + x + j * 2 - (q >> 1),
            ref = rampOf(buf.data[i]!);
          if (t.emissive?.[i] || !ref || ref.index < 3 || !['stone', 'night', 'teal'].includes(ref.ramp)) continue;
          buf.data[i] = ramp(ref.ramp, ref.index - 1);
          if (q === 0 && !t.emissive?.[i - 1] && buf.data[i - 1] === ramp(ref.ramp, ref.index))
            buf.data[i - 1] = ramp(ref.ramp, ref.index + 1);
        }
    }
  // Engaged half-shafts at a bay boundary: adjacent, differently coloured relief panels meet
  // at the back of a stone roll, never flush along a rectangular cut in the stone.
  if (seam)
    for (let y = 0; y < buf.h; y++)
      for (const x of [0, 1, buf.w - 2, buf.w - 1]) {
        const i = y * buf.w + x;
        if (t.emissive?.[i] || !buf.data[i]) continue;
        const band = (y + 2) % 32,
          lip = band === 0 ? 2 : band === 2 ? -1 : 0;
        buf.data[i] = ramp('stone', (x === 0 ? 4 : x === 1 ? 2 : x === buf.w - 2 ? 4 : 5) + lip);
      }
  const out = { ...t, id: `${t.id}:aged:${key}`, buf };
  by.set(key, out);
  return out;
}
export function moonGrate(t: FpTexture) {
  const buf = aged(t, 2).buf.clone(),
    emissive = new Uint8Array(buf.w * buf.h);
  for (let y = 19; y < 47; y++)
    for (let x = 9; x < 54; x++) {
      const edge = Math.min(x - 9, 53 - x, y - 19, 46 - y),
        slit = edge > 2 && x % 8 > 2 && y % 17 > 2;
      buf.set(x, y, slit ? PAL.night[5]! : PAL.steel[edge < 1 ? 4 : 1]!);
      if (slit) emissive[y * buf.w + x] = 1;
    }
  return { id: `${t.id}:oculus`, buf, emissive };
}
