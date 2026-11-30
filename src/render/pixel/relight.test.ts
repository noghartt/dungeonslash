import { describe, expect, it } from 'vitest';
import { LIGHT, LightMap } from './light';
import { PixelBuffer } from './buffer';
import { PAL, rampOf, rgba } from './palette';
import { BLOOD_LIT_MAX, RELIGHT_CHAIN, lightClass, LightClass, relightColor } from './relight';
import { V2_RAMP_NAMES } from './palette';

const under = (c: number, l: readonly number[], f: number) => relightColor(c, l[0]! * f, l[1]! * f, l[2]! * f);

describe('material-preserving relight', () => {
  it('keeps bone, steel and blood on their own ramps under torchlight', () => {
    for (const f of [0.3, 0.6, 0.9, 1.2]) {
      for (const name of ['bone', 'steel', 'blood'] as const) {
        for (const c of PAL[name].slice(3)) expect(rampOf(under(c, LIGHT.torch, f))?.ramp).toBe(name);
      }
    }
  });

  it('never lights blood past blood[6]: a fresh pool under a lantern stays red; blood[7] only where emissive', () => {
    const lights = [LIGHT.torch, LIGHT.lantern, LIGHT.candle, [1, 1, 1], [1.4, 0.3, 0.25]] as const;
    for (const l of lights) {
      for (const f of [0.6, 1, 1.3, 1.6]) {
        for (const c of PAL.blood) expect(rampOf(under(c, l, f))!.index, `blood under ${l} x${f}`).toBeLessThanOrEqual(BLOOD_LIT_MAX);
        // blood-red light tints other materials, never onto the orange top step either
        for (const c of [PAL.bone[6]!, PAL.stone[8]!]) {
          const r = rampOf(under(c, l, f))!;
          if (r.ramp === 'blood') expect(r.index).toBeLessThanOrEqual(BLOOD_LIT_MAX);
        }
      }
    }
    // through the light map: two blood[7] pixels under strong warm light, the second one emissive
    const buf = new PixelBuffer(2, 1).clear(PAL.blood[7]!);
    new LightMap(2, 1, { ambient: [1.4, 1.15, 0.9] }).render([]).apply(buf, new Uint8Array([0, 1]));
    expect([buf.get(0, 0), buf.get(1, 0)]).toEqual([PAL.blood[6], PAL.blood[7]]);
  });

  it('gets brighter with more light along the ramp', () => {
    const c = PAL.bone[4]!;
    const i = (x: number) => rampOf(x)!.index;
    expect(i(under(c, LIGHT.torch, 0.6))).toBeLessThanOrEqual(i(under(c, LIGHT.torch, 1.2)));
  });

  it('only hot warm light turns stone into tan limestone (bone <= 4), never darker than the stone step', () => {
    const lum = (c: number) => (c & 255) * 0.3 + ((c >>> 8) & 255) * 0.59 + ((c >>> 16) & 255) * 0.11;
    expect(rampOf(under(PAL.stone[6]!, LIGHT.torch, 0.5))?.ramp).toBe('stone');
    expect(rampOf(under(PAL.stone[6]!, LIGHT.torch, 1.3))?.ramp).toBe('bone');
    expect(rampOf(under(PAL.stone[6]!, LIGHT.moon, 1.3))?.ramp).toBe('stone');
    for (const c of PAL.stone.slice(3)) {
      const hot = under(c, LIGHT.torch, 1.3);
      const ref = rampOf(hot)!;
      expect(ref.ramp === 'stone' || (ref.ramp === 'bone' && ref.index >= 2 && ref.index <= 4)).toBe(true);
      // never darker than staying on the stone ramp would have been
      const stay = PAL.stone.reduce((best, s) => (Math.abs(lum(s) - lum(c) * 1.1) < Math.abs(lum(best) - lum(c) * 1.1) ? s : best));
      if (ref.ramp === 'bone') expect(lum(hot)).toBeGreaterThanOrEqual(lum(stay) - 0.001);
    }
  });

  it('sinks every material into cold stone in darkness', () => {
    expect(rampOf(relightColor(PAL.bone[2]!, 0.08, 0.07, 0.12))?.ramp).toBe('stone');
    expect(rampOf(relightColor(PAL.rust[1]!, 0.08, 0.07, 0.12))?.ramp).toBe('stone');
  });

  it('lets strongly coloured light tint what it lights', () => {
    expect(lightClass(...(LIGHT.ghost as [number, number, number]))).toBe(LightClass.Teal);
    expect(rampOf(under(PAL.bone[5]!, LIGHT.ghost, 1))?.ramp).toBe('teal');
    expect(lightClass(...(LIGHT.torch as [number, number, number]))).toBe(LightClass.Warm);
  });

  it('multiplies off-palette colours (fog) for the final clamp', () => {
    const fog = rgba(140, 135, 150);
    const lit = relightColor(fog, 0.5, 0.5, 0.5);
    expect(lit & 255).toBe(70);
  });

  // --- assets v2: the palette extension under light (ADR 0036) ---
  it('v2 accents darken through the ramp they continue and sink into the cold dark below it', () => {
    const lum = (c: number) => (c & 255) * 0.3 + ((c >>> 8) & 255) * 0.59 + ((c >>> 16) & 255) * 0.11;
    const parent = { frost: 'night', ember: 'gold', crimson: 'blood' } as const;
    for (const name of V2_RAMP_NAMES as readonly (keyof typeof parent)[]) {
      const chain = RELIGHT_CHAIN[name]!;
      for (let i = 1; i < chain.length; i++) expect(lum(chain[i]!), `${name} chain runs dark to light`).toBeGreaterThan(lum(chain[i - 1]!));
      for (const c of PAL[name]) {
        // at full light it is itself; brighter, it stops at its own top step
        expect(relightColor(c, 1, 1, 1)).toBe(c);
        expect(rampOf(relightColor(c, 1.6, 1.6, 1.6))?.ramp).toBe(name);
        let last = Infinity;
        for (const f of [1, 0.8, 0.6, 0.4, 0.25, 0.12, 0.04]) {
          const lit = relightColor(c, f, f, f);
          const ramp = rampOf(lit)!.ramp;
          expect([name, parent[name], 'stone'], `${name} at ${f}`).toContain(ramp);
          expect(lum(lit)).toBeLessThanOrEqual(last);
          last = lum(lit);
        }
        expect(rampOf(relightColor(c, 0.02, 0.02, 0.02))?.ramp).toBe('stone');
        // coloured light does not recolour what is the colour of a light already
        expect([name, parent[name]]).toContain(rampOf(under(c, [0.4, 1.3, 1.1], 0.9))!.ramp);
      }
    }
  });

  it('nothing of the master ramps climbs onto a v2 accent, under any light', () => {
    const lights = [LIGHT.torch, LIGHT.lantern, LIGHT.candle, [1, 1, 1], [1.4, 0.3, 0.25], [0.4, 1.3, 1.1], [0.6, 0.8, 1.4]] as const;
    for (const [name, ramp] of Object.entries(PAL)) {
      if ((V2_RAMP_NAMES as readonly string[]).includes(name)) continue;
      for (const c of ramp) for (const l of lights) for (const f of [0.2, 0.6, 1, 1.6]) expect(V2_RAMP_NAMES, `${name} under ${l} x${f}`).not.toContain(rampOf(under(c, l, f))!.ramp);
    }
  });
});
