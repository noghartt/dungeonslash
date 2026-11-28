// Tiny 3x5 bitmap font for in-canvas text (damage numbers, gallery labels, debug). UI text in the DOM uses the
// bundled fontsource pixel fonts instead. Uppercase only (lowercase is mapped to uppercase).

import { PixelBuffer } from './buffer';
import { outline } from './post';
import { INK } from './palette';

const G: Record<string, string> = {
  A: '.#./#.#/###/#.#/#.#', B: '##./#.#/##./#.#/##.', C: '.##/#../#../#../.##', D: '##./#.#/#.#/#.#/##.',
  E: '###/#../##./#../###', F: '###/#../##./#../#..', G: '.##/#../#.#/#.#/.##', H: '#.#/#.#/###/#.#/#.#',
  I: '###/.#./.#./.#./###', J: '..#/..#/..#/#.#/.#.', K: '#.#/#.#/##./#.#/#.#', L: '#../#../#../#../###',
  M: '#...#/##.##/#.#.#/#...#/#...#', N: '#..#/##.#/#.##/#..#/#..#', O: '.#./#.#/#.#/#.#/.#.',
  P: '##./#.#/##./#../#..', Q: '.#./#.#/#.#/##./.##', R: '##./#.#/##./#.#/#.#', S: '.##/#../.#./..#/##.',
  T: '###/.#./.#./.#./.#.', U: '#.#/#.#/#.#/#.#/###', V: '#.#/#.#/#.#/#.#/.#.', W: '#...#/#...#/#.#.#/##.##/#...#',
  X: '#.#/#.#/.#./#.#/#.#', Y: '#.#/#.#/.#./.#./.#.', Z: '###/..#/.#./#../###',
  '0': '###/#.#/#.#/#.#/###', '1': '.#./##./.#./.#./###', '2': '##./..#/.#./#../###', '3': '##./..#/.#./..#/##.',
  '4': '#.#/#.#/###/..#/..#', '5': '###/#../##./..#/##.', '6': '.##/#../###/#.#/###', '7': '###/..#/.#./.#./.#.',
  '8': '###/#.#/###/#.#/###', '9': '###/#.#/###/..#/##.',
  '.': './././././#', ',': '././././#/#', ':': './#/./#/.', ';': './#/./#/#', '!': '#/#/#/./#', '?': '##./..#/.#./.../.#.',
  '-': '.../.../###/.../...', '+': '.../.#./###/.#./...', '=': '.../###/.../###/...', '_': '.../.../.../.../###',
  '/': '..#/..#/.#./#../#..', '(': '.#/#./#./#./.#', ')': '#./.#/.#/.#/#.', '%': '#.#/..#/.#./#../#.#',
  "'": '#/#/./././', '"': '#.#/#.#/.../.../...', '#': '#.#/###/#.#/###/#.#', '<': '..#/.#./#../.#./..#',
  '>': '#../.#./..#/.#./#..', '*': '.../#.#/.#./#.#/...', '×': '.../#.#/.#./#.#/...', ' ': '../../../../..',
};

interface Glyph {
  w: number;
  rows: string[];
}
const glyphs = new Map<string, Glyph>(
  Object.entries(G).map(([k, v]) => {
    const rows = v.split('/');
    return [k, { w: Math.max(...rows.map((r) => r.length)), rows }];
  }),
);

export const FONT_HEIGHT = 5;
export const LINE_HEIGHT = 7;

function glyphOf(ch: string): Glyph {
  return glyphs.get(ch) ?? glyphs.get(ch.toUpperCase()) ?? glyphs.get('?')!;
}

/** Width in pixels of a single line of text (1px letter spacing). */
export function textWidth(text: string, scale = 1): number {
  let w = 0;
  for (const ch of text) w += glyphOf(ch).w + 1;
  return Math.max(0, w - 1) * scale;
}

export interface TextOptions {
  scale?: number;
  /** Colour of a 1px drop shadow (down-right), or undefined. */
  shadow?: number;
  align?: 'left' | 'center' | 'right';
}

/** Draw text with its top-left at (x, y). Newlines start a new line. Returns the width drawn. */
export function drawText(buf: PixelBuffer, text: string, x: number, y: number, color: number, opts: TextOptions = {}): number {
  const { scale = 1, shadow, align = 'left' } = opts;
  let maxW = 0;
  text.split('\n').forEach((line, li) => {
    const lw = textWidth(line, scale);
    maxW = Math.max(maxW, lw);
    let cx = align === 'center' ? x - Math.floor(lw / 2) : align === 'right' ? x - lw : x;
    const cy = y + li * LINE_HEIGHT * scale;
    for (const ch of line) {
      const g = glyphOf(ch);
      g.rows.forEach((row, ry) => {
        for (let rx = 0; rx < row.length; rx++) {
          if (row[rx] !== '#') continue;
          if (shadow !== undefined) buf.fillRect(cx + rx * scale + scale, cy + ry * scale + scale, scale, scale, shadow);
          buf.fillRect(cx + rx * scale, cy + ry * scale, scale, scale, color);
        }
      });
      cx += (g.w + 1) * scale;
    }
  });
  return maxW;
}

/** Text rendered into its own buffer with an ink outline (floating combat numbers, labels on art). */
export function textBuffer(text: string, color: number, opts: { scale?: number; outline?: number | false } = {}): PixelBuffer {
  const scale = opts.scale ?? 1;
  const lines = text.split('\n');
  const w = Math.max(1, ...lines.map((l) => textWidth(l, scale))) + 2;
  const h = (lines.length * LINE_HEIGHT - 2) * scale + 2;
  const buf = new PixelBuffer(w, h);
  drawText(buf, text, 1, 1, color, { scale });
  if (opts.outline !== false) outline(buf, { color: opts.outline ?? INK, diagonal: true });
  return buf;
}
