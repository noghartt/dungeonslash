import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MASTER_COUNT,
  V2_RAMP_NAMES,
  nearestIndex,
  PAL,
  PALETTE_HEX,
  PALETTE_U32,
  RAMPS,
  alpha,
  color,
  hexToU32,
  isOnPalette,
  nearestColor,
  quantizeColor,
  rampOf,
  rgba,
  shiftColor,
  u32ToHex,
} from './palette';

describe('palette', () => {
  it('is a list of unique #rrggbb colours, ramp by ramp', () => {
    expect(PALETTE_HEX.length).toBe(Object.values(RAMPS).reduce((n, r) => n + r.length, 0));
    for (const h of PALETTE_HEX) expect(h).toMatch(/^#[0-9a-f]{6}$/);
    expect(new Set(PALETTE_HEX).size).toBe(PALETTE_HEX.length);
  });

  it('ramps run dark to light', () => {
    const lum = (c: number) => (c & 255) * 0.3 + ((c >>> 8) & 255) * 0.59 + ((c >>> 16) & 255) * 0.11;
    for (const ramp of Object.values(PAL)) {
      for (let i = 1; i < ramp.length; i++) expect(lum(ramp[i]!)).toBeGreaterThan(lum(ramp[i - 1]!));
    }
  });

  it('round-trips hex and packed colours', () => {
    expect(u32ToHex(hexToU32('#a11b1f'))).toBe('#a11b1f');
    expect(alpha(hexToU32('#000000'))).toBe(255);
    expect(() => hexToU32('#12345')).toThrow();
  });

  it('parses colour refs', () => {
    expect(color('bone.5')).toBe(PAL.bone[5]);
    expect(color('bone5')).toBe(PAL.bone[5]);
    expect(color('#e2543c')).toBe(PAL.blood[7]);
    expect(color('clear')).toBe(0);
    expect(() => color('bone.99')).toThrow();
    expect(() => color('nope.1')).toThrow();
  });

  it('knows which ramp a colour is on and shifts along it (clamped)', () => {
    expect(rampOf(PAL.gold[3]!)).toEqual({ ramp: 'gold', index: 3 });
    expect(rampOf(rgba(1, 2, 3))).toBeUndefined();
    expect(shiftColor(PAL.blood[2]!, 2)).toBe(PAL.blood[4]);
    expect(shiftColor(PAL.blood[1]!, -5)).toBe(PAL.blood[0]);
    expect(shiftColor(PAL.blood[6]!, 9)).toBe(PAL.blood[7]);
  });

  it('quantizes palette colours to themselves (no two share a LUT cell)', () => {
    for (const c of PALETTE_U32) expect(quantizeColor(c)).toBe(c);
  });

  it('quantizes off-palette colours to a near palette colour', () => {
    const q = quantizeColor(rgba(200, 40, 35));
    expect(isOnPalette(q)).toBe(true);
    expect(rampOf(q)?.ramp).toBe('blood');
    expect(quantizeColor(rgba(250, 250, 250))).toBe(nearestColor(250, 250, 250));
    // alpha is preserved
    expect(alpha(quantizeColor(rgba(10, 10, 10, 0)))).toBe(0);
  });

  // --- assets v2: the palette extension (ADR 0036) ---
  it('is the pipeline\'s palette, colour for colour and in order (scripts/assets/palette-v2.hex)', () => {
    const file = readFileSync(new URL('../../../scripts/assets/palette-v2.hex', import.meta.url), 'utf8');
    const hex = file.split(/\s+/).filter(Boolean).map((h) => `#${h.toLowerCase().replace(/^#/, '')}`);
    expect(hex).toEqual([...PALETTE_HEX]);
    // the extension is its last 9 lines: frost, ember, crimson
    expect(V2_RAMP_NAMES).toEqual(['frost', 'ember', 'crimson']);
    expect(hex.slice(-9)).toEqual([...RAMPS.frost, ...RAMPS.ember, ...RAMPS.crimson]);
    expect(MASTER_COUNT).toBe(PALETTE_HEX.length - 9);
    expect(PALETTE_HEX.slice(MASTER_COUNT)).toEqual(hex.slice(-9));
  });

  it('keeps the v2 accents exact and never lands a blend on them', () => {
    for (const name of V2_RAMP_NAMES) {
      for (const c of PAL[name]) {
        expect(isOnPalette(c)).toBe(true);
        expect(rampOf(c)?.ramp).toBe(name);
        expect(quantizeColor(c)).toBe(c);
        // the nearest MASTER colour of an accent is a master colour
        expect(nearestIndex(c & 255, (c >>> 8) & 255, (c >>> 16) & 255)).toBeLessThan(MASTER_COUNT);
      }
    }
    // a colour a hair off an accent (outside its own LUT cell) resolves to a master ramp
    const near = quantizeColor(rgba(0x5d + 8, 0x8f + 8, 0xc0 + 8));
    expect(V2_RAMP_NAMES).not.toContain(rampOf(near)!.ramp);
    for (let r = 0; r < 256; r += 51) for (let g = 0; g < 256; g += 51) for (let b = 0; b < 256; b += 51) expect(V2_RAMP_NAMES).not.toContain(rampOf(nearestColor(r, g, b))!.ramp);
  });
});
