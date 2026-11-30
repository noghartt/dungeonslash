// assets v2 (ADR 0036): the mind passes work on a finished frame as palette indices. The v2 accents painted by v2
// art must come through that round trip as themselves — the quantize table alone would turn them into master
// colours (it is the master palette's: a blend never lands on an accent).
import { describe, expect, it } from 'vitest';
import { PixelBuffer } from '../../../pixel/buffer';
import { MASTER_COUNT, PALETTE_U32, isOnPalette, quantizeLut, quantizeKey } from '../../../pixel/palette';
import { applyMindFx, mindFxOf } from './index';
import { toIndexSprite } from './frame';
import { indexLut } from './pal';
import { newGame } from '../../../../sim/run';

describe('mind passes and the v2 accents', () => {
  it('every palette colour, accents included, is its own index', () => {
    const lut = indexLut();
    PALETTE_U32.forEach((c, i) => expect(lut[quantizeKey(c)]).toBe(i));
    const strip = new PixelBuffer(PALETTE_U32.length, 1);
    PALETTE_U32.forEach((c, x) => strip.set(x, 0, c));
    expect([...toIndexSprite(strip).data]).toEqual(PALETTE_U32.map((_, i) => i));
    // while the quantize table still sends an accent's cell to a master colour
    for (const c of PALETTE_U32.slice(MASTER_COUNT)) expect(PALETTE_U32.indexOf(quantizeLut()[quantizeKey(c)]!)).toBeLessThan(MASTER_COUNT);
  });

  it('a calm mind in full light leaves a frame of accents as it was', () => {
    const hero = newGame({ seed: 3, origin: 'templar', name: 'Test' }).hero!;
    const frame = new PixelBuffer(64, 36);
    for (let i = 0; i < frame.data.length; i++) frame.data[i] = PALETTE_U32[MASTER_COUNT + (i % (PALETTE_U32.length - MASTER_COUNT))]!;
    const before = frame.clone();
    applyMindFx(frame, mindFxOf(hero, { stress: 0, hpPct: 1 }), 100, 0, { reducedMotion: true });
    let kept = 0;
    for (let i = 0; i < frame.data.length; i++) {
      expect(isOnPalette(frame.data[i]!)).toBe(true);
      if (frame.data[i] === before.data[i]) kept++;
    }
    // the middle of the picture is untouched by a calm mind: the accents there are still accents
    expect(kept).toBeGreaterThan(frame.data.length * 0.5);
  });
});
