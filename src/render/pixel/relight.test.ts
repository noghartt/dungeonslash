import { describe, expect, it } from 'vitest';
import { LIGHT } from './light';
import { PAL, rampOf, rgba } from './palette';
import { lightClass, LightClass, relightColor } from './relight';

const under = (c: number, l: readonly number[], f: number) => relightColor(c, l[0]! * f, l[1]! * f, l[2]! * f);

describe('material-preserving relight', () => {
  it('keeps bone, steel and blood on their own ramps under torchlight', () => {
    for (const f of [0.3, 0.6, 0.9, 1.2]) {
      for (const name of ['bone', 'steel', 'blood'] as const) {
        for (const c of PAL[name].slice(3)) expect(rampOf(under(c, LIGHT.torch, f))?.ramp).toBe(name);
      }
    }
  });

  it('gets brighter with more light along the ramp', () => {
    const c = PAL.bone[4]!;
    const i = (x: number) => rampOf(x)!.index;
    expect(i(under(c, LIGHT.torch, 0.6))).toBeLessThanOrEqual(i(under(c, LIGHT.torch, 1.2)));
  });

  it('only hot warm light turns stone into rust', () => {
    expect(rampOf(under(PAL.stone[6]!, LIGHT.torch, 0.5))?.ramp).toBe('stone');
    expect(rampOf(under(PAL.stone[6]!, LIGHT.torch, 1.3))?.ramp).toBe('rust');
    expect(rampOf(under(PAL.stone[6]!, LIGHT.moon, 1.3))?.ramp).toBe('stone');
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
});
