import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PALETTE_HEX, RAMPS } from '../render/pixel/palette';

const css = readFileSync(new URL('./theme.css', import.meta.url), 'utf8');
const variables = new Map<string, string>();
for (const m of css.matchAll(/(--ds-[a-z0-9-]+):\s*(#[0-9a-fA-F]{3,8})\s*;/g)) variables.set(m[1] as string, (m[2] as string).toLowerCase());

describe('theme.css', () => {
  it('uses only colours of the master palette', () => {
    const palette = new Set(PALETTE_HEX.map((c) => c.toLowerCase()));
    const used = [...css.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0].toLowerCase());
    expect(used.length).toBeGreaterThan(40);
    for (const colour of used) expect(palette.has(colour), `${colour} is not in the master palette`).toBe(true);
    // translucent overlays are only ever black, ink or white
    for (const m of css.matchAll(/rgba?\(([^)]*)\)/g)) expect(m[1], m[0]).toMatch(/^(0 0 0|5 4 8|255 255 255) \/ \d+%$/);
  });

  it('follows the colour roles of the art direction (§3)', () => {
    const role = (name: string): string | undefined => variables.get(name);
    expect(role('--ds-void')).toBe(RAMPS.stone[0]);
    expect(role('--ds-bone')).toBe(RAMPS.bone[6]); // primary text
    expect(role('--ds-bone-dim')).toBe(RAMPS.bone[4]); // secondary text
    expect(role('--ds-stone-500')).toBe(RAMPS.stone[7]); // disabled text
    expect(role('--ds-blood-bright')).toBe(RAMPS.blood[6]); // danger
    expect(role('--ds-gold')).toBe(RAMPS.gold[6]);
    expect(role('--ds-rarity-common')).toBe(RAMPS.bone[5]);
    expect(role('--ds-rarity-magic')).toBe(RAMPS.teal[6]);
    expect(role('--ds-rarity-rare')).toBe(RAMPS.gold[6]);
    expect(role('--ds-rarity-cursed')).toBe(RAMPS.violet[6]);
    expect(role('--ds-rarity-relic')).toBe(RAMPS.rust[7]);
  });

  it('defines every variable it uses', () => {
    const defined = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
    // set at runtime: the stage scale, and the skin of src/ui/art (always used with a fallback)
    const runtime = (name: string): boolean => name === '--ds-scale' || name.startsWith('--ds-skin-') || name.startsWith('--ds-cursor-');
    for (const m of css.matchAll(/var\((--[a-z0-9-]+)\s*(,[^)]*)?\)/g)) {
      const name = m[1] as string;
      if (runtime(name)) expect(m[2], `${name} needs a fallback`).toBeDefined();
      else expect(defined.has(name), `${name} is used but never defined`).toBe(true);
    }
  });
});
