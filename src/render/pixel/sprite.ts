// Sprite DSL: hand-authored pixel art as palette-indexed string grids.
//
//   const skull = sprite({
//     legend: { o: 'stone.0', b: 'bone.4', B: 'bone.6', x: 'stone.1' },
//     rows: `
//       .bbbbb.
//       bBBBBBb
//       BxxBxxb
//       .bbobb.
//     `,
//   });
//
// `.` is always transparent; a space is transparent unless the legend defines it. Multi-line strings are
// dedented and blank first/last lines dropped. Colour refs are `ramp.index`, `#rrggbb` or packed ints. Parsing is
// pure (PixelBuffer); canvases come from canvas.ts (`spriteCanvas`).

import { PixelBuffer } from './buffer';
import { color as parseColor } from './palette';

export type Legend = Readonly<Record<string, string | number>>;

export interface SpriteDef {
  legend: Legend;
  /** Rows top to bottom, or one multi-line string. */
  rows: readonly string[] | string;
  /** Pivot in sprite pixels (default: bottom centre). */
  anchor?: readonly [number, number];
}

export interface Sprite {
  readonly w: number;
  readonly h: number;
  readonly buf: PixelBuffer;
  readonly anchor: readonly [number, number];
}

/** Split a multi-line template into rows: drops blank leading/trailing lines and common indentation. */
export function gridRows(src: readonly string[] | string): string[] {
  if (typeof src !== 'string') return [...src];
  const lines = src.split('\n');
  while (lines.length && lines[0]!.trim() === '') lines.shift();
  while (lines.length && lines[lines.length - 1]!.trim() === '') lines.pop();
  const indent = Math.min(...lines.filter((l) => l.trim() !== '').map((l) => /^ */.exec(l)![0].length));
  return lines.map((l) => l.slice(Number.isFinite(indent) ? indent : 0).replace(/\s+$/, ''));
}

/** Parse rows + legend into a PixelBuffer. Throws on unknown characters (with row/column). */
export function parseSprite(rows: readonly string[] | string, legend: Legend): PixelBuffer {
  const lines = gridRows(rows);
  if (lines.length === 0) throw new Error('sprite has no rows');
  const w = Math.max(...lines.map((l) => [...l].length));
  if (w === 0) throw new Error('sprite has zero width');
  const colors = new Map<string, number>();
  for (const [k, v] of Object.entries(legend)) {
    if ([...k].length !== 1) throw new Error(`legend key must be one character: "${k}"`);
    colors.set(k, typeof v === 'number' ? v >>> 0 : parseColor(v));
  }
  const buf = new PixelBuffer(w, lines.length);
  lines.forEach((line, y) => {
    [...line].forEach((ch, x) => {
      if (ch === '.' || (ch === ' ' && !colors.has(' '))) return;
      const c = colors.get(ch);
      if (c === undefined) throw new Error(`sprite: unknown character "${ch}" at row ${y}, column ${x}`);
      buf.set(x, y, c);
    });
  });
  return buf;
}

export function sprite(def: SpriteDef): Sprite {
  const buf = parseSprite(def.rows, def.legend);
  return { w: buf.w, h: buf.h, buf, anchor: def.anchor ?? [Math.floor(buf.w / 2), buf.h - 1] };
}

/** Lazily parsed sprite (parsed on first use, then cached). */
export function lazySprite(def: SpriteDef): () => Sprite {
  let s: Sprite | undefined;
  return () => (s ??= sprite(def));
}

export function flipX(buf: PixelBuffer): PixelBuffer {
  const out = new PixelBuffer(buf.w, buf.h);
  return out.blit(buf, 0, 0, { flipX: true });
}

export function flipY(buf: PixelBuffer): PixelBuffer {
  const out = new PixelBuffer(buf.w, buf.h);
  return out.blit(buf, 0, 0, { flipY: true });
}

/** Pad a buffer by `n` transparent pixels on each side (room for outlines and rotation). */
export function pad(buf: PixelBuffer, n = 1): PixelBuffer {
  const out = new PixelBuffer(buf.w + n * 2, buf.h + n * 2);
  return out.blit(buf, n, n);
}
