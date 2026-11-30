import { describe, expect, it } from 'vitest';
import { PixelBuffer } from '../../pixel/buffer';
import { PAL, isOnPalette, rampOf } from '../../pixel/palette';
import { parseClip } from '../../v2/parse';
import { V2_CLASS_MODELS } from './v2-hands';
import { relightMirrored, styleStrikeCel, v2StrikeStyle, type V2StrikeStyle } from './v2-view-art';

const S = PAL.steel;
/** A 40 × 20 cel: a blade (steel 3, not emissive) and a packed smear crescent of the five smear steps, checkered. */
function strikeCel(): { buf: PixelBuffer; emissive: Uint8Array } {
  const buf = new PixelBuffer(40, 20);
  const emissive = new Uint8Array(800);
  for (let x = 0; x < 40; x++) buf.set(x, 10, S[3]!);
  const bands = [S[8]!, S[7]!, S[6]!, S[5]!, S[4]!];
  for (let y = 0; y < 5; y++) {
    for (let x = 4; x < 36; x++) {
      if (y >= 2 && (x + y) % 2 === 1) continue; // the trail is checkered
      buf.set(x, 2 + y, bands[y]!);
      emissive[(2 + y) * 40 + x] = 1;
    }
  }
  return { buf, emissive };
}

describe('v2 view models: strikes drawn by the class of the weapon', () => {
  it('knows the class of a model by its item, else by the class it stands for', () => {
    const style = (id: string): V2StrikeStyle | null => v2StrikeStyle(id, V2_CLASS_MODELS);
    expect(style('longsword')).toBe('blade');
    expect(style('zweihander')).toBe('blade');
    expect(style('war_scythe')).toBe('blade');
    expect(style('bearded_axe')).toBe('axe');
    expect(style('serrated_cleaver')).toBe('axe');
    expect(style('mace')).toBe('blunt');
    expect(style('gravedigger_shovel')).toBe('blunt');
    expect(style('halberd')).toBe('pole');
    expect(style('stiletto')).toBe('dagger');
    expect(style('flintlock_pistol')).toBe('firearm');
    expect(style('hand_main')).toBeNull();
    expect(style('lantern')).toBeNull();
  });

  it('redraws only the smear: every class its own colours and shape, the blade and the arm untouched, on the palette', () => {
    const cel = strikeCel();
    const seen = new Map<V2StrikeStyle, string>();
    for (const style of ['blade', 'axe', 'blunt', 'pole', 'dagger'] as const) {
      const out = styleStrikeCel(cel, style);
      expect(out).toBe(styleStrikeCel(cel, style)); // cached
      for (let x = 0; x < 40; x++) expect(out.buf.get(x, 10)).toBe(S[3]); // the blade
      let kept = 0;
      for (let i = 0; i < out.buf.data.length; i++) {
        const c = out.buf.data[i]!;
        if (c >>> 24 === 0) {
          expect(out.emissive![i]).toBe(0);
          continue;
        }
        expect(isOnPalette(c)).toBe(true);
        if (out.emissive![i]) {
          kept++;
          // nothing of the packed steel crescent is left
          expect([S[8], S[7], S[6], S[5], S[4]]).not.toContain(c);
        }
      }
      seen.set(style, `${kept}:${out.buf.get(10, 2).toString(16)}`);
    }
    // five looks
    expect(new Set(seen.values()).size).toBe(5);
    const count = (s: V2StrikeStyle): number => Number(seen.get(s)!.split(':')[0]);
    // the axe's trail is closed (more pixels than packed), the pole's and the dagger's thinner, the blunt's broken up
    const packed = cel.emissive.reduce((n, v) => n + v, 0);
    expect(count('axe')).toBeGreaterThan(packed);
    expect(count('blade')).toBe(packed);
    expect(count('blunt')).toBeLessThan(packed);
    expect(count('pole')).toBeLessThan(packed);
    expect(count('dagger')).toBeLessThan(count('pole'));
    // the blade's edge is frost, the axe's warm bone
    expect(rampOf(styleStrikeCel(cel, 'blade').buf.get(10, 2))?.ramp).toBe('frost');
    expect(rampOf(styleStrikeCel(cel, 'axe').buf.get(10, 2))?.ramp).toBe('bone');
  });

  it('a shot gets a star of ember rays around the painted flash, never over the gun', () => {
    const buf = new PixelBuffer(60, 40);
    const emissive = new Uint8Array(2400);
    for (let x = 0; x < 30; x++) buf.set(x, 20, S[2]!); // the barrel
    for (const [x, y] of [[31, 20], [32, 20], [31, 19], [32, 21]] as const) {
      buf.set(x, y, PAL.ember[1]!);
      emissive[y * 60 + x] = 1;
    }
    const out = styleStrikeCel({ buf, emissive }, 'firearm');
    let added = 0;
    for (let i = 0; i < 2400; i++) if (out.emissive![i] && !emissive[i]) added++;
    expect(added).toBeGreaterThan(30);
    for (let x = 0; x < 30; x++) expect(out.buf.get(x, 20)).toBe(S[2]);
    expect(out.buf.data.every((c) => c >>> 24 === 0 || isOnPalette(c))).toBe(true);
    // no painted flash: nothing to draw around
    const dry = { buf: new PixelBuffer(10, 10), emissive: new Uint8Array(100) };
    expect(styleStrikeCel(dry, 'firearm')).toBe(dry);
  });
});

describe('v2 view models: a mirrored row lit from its own side', () => {
  it('parses `mirrored` as every frame or a list of frames', () => {
    expect(parseClip({ row: 0, frames: 4, mirrored: true }, 'idle')).toMatchObject({ mirrored: [0, 1, 2, 3] });
    expect(parseClip({ row: 0, frames: 8, mirrored: [7, 0, 6, 9, -1, 'x', 6] }, 'throw')).toMatchObject({ mirrored: [0, 6, 7] });
    expect((parseClip({ row: 0, frames: 4, mirrored: [] }, 'idle') as { mirrored?: unknown }).mirrored).toBeUndefined();
  });

  it('turns the light: the warm lit flank and the cold rim change sides, the shape and the ramps stay', () => {
    // a 21 × 12 fist in a margin of 6, lit from the RIGHT: a cold rim down its left flank, bone brightening rightward
    const P = 6;
    const fw = 21;
    const buf = new PixelBuffer(fw + 2 * P, 12 + 2 * P);
    for (let y = 0; y < 12; y++) {
      for (let x = 0; x < fw; x++) {
        const c = x === 0 ? PAL.night[7]! : x === fw - 1 ? PAL.bone[1]! : PAL.bone[Math.min(7, 1 + Math.floor((x / fw) * 6))]!;
        buf.set(P + x, P + y, c);
      }
    }
    const out = relightMirrored({ buf }).buf;
    expect(out).toBe(relightMirrored({ buf }).buf);
    const lum = (c: number): number => (c & 255) + ((c >>> 8) & 255) + ((c >>> 16) & 255);
    for (let y = P + 3; y < P + 9; y++) {
      // the rim is on the right flank now, the left flank is the dark outline of the bone inside it
      expect(out.get(P + fw - 1, y)).toBe(PAL.night[7]);
      expect(rampOf(out.get(P, y))?.ramp).toBe('bone');
      // the left flank is lit now, the right one in shade; every inner pixel still bone
      expect(lum(out.get(P + 2, y))).toBeGreaterThan(lum(buf.get(P + 2, y)));
      expect(lum(out.get(P + fw - 3, y))).toBeLessThan(lum(buf.get(P + fw - 3, y)));
      for (let x = 1; x < fw - 1; x++) expect(rampOf(out.get(P + x, y))?.ramp).toBe('bone');
    }
    // the shape is the shape
    expect(Array.from(out.data, (c) => (c >>> 24 === 0 ? 0 : 1)).join('')).toBe(Array.from(buf.data, (c) => (c >>> 24 === 0 ? 0 : 1)).join(''));
  });
});
