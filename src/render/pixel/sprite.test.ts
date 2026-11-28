import { describe, expect, it } from 'vitest';
import { gridRows, parseSprite, sprite, pad, flipX } from './sprite';
import { PAL, INK } from './palette';

describe('sprite DSL', () => {
  it('dedents multi-line grids and drops blank edges', () => {
    expect(gridRows('\n    ab\n     c\n  ')).toEqual(['ab', ' c']);
    expect(gridRows(['x', 'yy'])).toEqual(['x', 'yy']);
  });

  it('parses a grid into palette pixels with . and space transparent', () => {
    const buf = parseSprite(
      `
      .b.
      bob
       b
      `,
      { b: 'bone.5', o: INK },
    );
    expect(buf.w).toBe(3);
    expect(buf.h).toBe(3);
    expect(buf.get(0, 0)).toBe(0);
    expect(buf.get(1, 0)).toBe(PAL.bone[5]);
    expect(buf.get(1, 1)).toBe(INK);
    expect(buf.get(0, 2)).toBe(0);
    expect(buf.get(1, 2)).toBe(PAL.bone[5]);
  });

  it('pads ragged rows with transparency', () => {
    const buf = parseSprite(['bbb', 'b'], { b: 'bone.1' });
    expect(buf.w).toBe(3);
    expect(buf.get(2, 1)).toBe(0);
  });

  it('reports unknown characters with their position', () => {
    expect(() => parseSprite(['b?'], { b: 'bone.1' })).toThrow(/"\?" at row 0, column 1/);
  });

  it('rejects multi-character legend keys and empty sprites', () => {
    expect(() => parseSprite(['b'], { bb: 'bone.1' })).toThrow();
    expect(() => parseSprite([], {})).toThrow();
  });

  it('builds sprites with a bottom-centre anchor by default, flips and pads', () => {
    const s = sprite({ legend: { b: 'bone.1', s: 'steel.3' }, rows: ['bs.', 'bbb'] });
    expect(s.anchor).toEqual([1, 1]);
    const f = flipX(s.buf);
    expect(f.get(2, 0)).toBe(PAL.bone[1]);
    expect(f.get(1, 0)).toBe(PAL.steel[3]);
    const p = pad(s.buf, 2);
    expect([p.w, p.h]).toEqual([7, 6]);
    expect(p.get(2, 2)).toBe(PAL.bone[1]);
  });
});
