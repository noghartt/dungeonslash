import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PALETTE_HEX, RAMPS } from '../render/pixel/palette';
import { skinVariableNames } from './art';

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

  it('only consumes skin variables that the skin really sets, each with a fallback, and never resizes boxes', () => {
    const provided = new Set(skinVariableNames());
    const used = [...css.matchAll(/var\((--ds-(?:skin|cursor)-[a-z0-9-]+)\s*(,[^)]*)?\)/g)];
    expect(used.length).toBeGreaterThan(60);
    for (const m of used) {
      expect(provided.has(m[1] as string), `${m[1]} is not a variable of installSkin`).toBe(true);
      expect(m[2], `${m[1]} needs a fallback`).toBeDefined();
    }
    // every frame family of the base components is wired
    for (const name of ['panel', 'panel-dark', 'panel-blood', 'panel-plain', 'modal', 'header', 'btn', 'btn-hover', 'btn-pressed', 'btn-disabled', 'btn-primary', 'btn-primary-hover', 'btn-primary-pressed', 'btn-danger', 'btn-danger-hover', 'btn-selected', 'tab', 'tab-hover', 'tab-active', 'tooltip', 'tooltip-common', 'tooltip-magic', 'tooltip-rare', 'tooltip-cursed', 'tooltip-relic', 'input', 'bar', 'bar-notch', 'divider', 'scroll-thumb', 'scroll-track']) {
      expect(css, name).toContain(`var(--ds-skin-${name},`);
    }
    for (const kind of ['hp', 'essence', 'stress', 'xp', 'light', 'atb']) {
      for (const size of ['', '-tall', '-thin']) expect(css).toContain(`var(--ds-skin-bar-${kind}-fill${size},`);
    }
    // the skin section must not touch the box model (screens are laid out to the pixel on the flat metrics)
    const skin = css.slice(css.indexOf('SKIN — the pixel-art frames'));
    const rules = [...skin.matchAll(/:root\[data-skin\][^{]*\{([^}]*)\}/g)];
    expect(rules.length).toBeGreaterThan(40);
    for (const rule of rules) {
      const body = rule[1] as string;
      const selector = rule[0].slice(0, rule[0].indexOf('{')).trim();
      // allowed exceptions: the bar drops its 1 px border so the 7 px strip fills the 7 px box; the header and
      // marker shift their padding / inset inside an unchanged outer box; the divider's art is a pseudo-element
      const exempt = /\.ds-bar\b|\.ds-bar__marker|\.ds-panel__title|\.ds-divider::after/.test(selector);
      if (exempt) continue;
      expect(body, selector).not.toMatch(/(^|[;\s])(border-width|border|padding|margin|width|height|min-height)\s*:/);
    }
  });

  it('keeps blackletter away from anything that must be read (playtest #651: "Vemplar", "YON DIED")', () => {
    const font = (name: string): string => new RegExp(`${name}:\\s*([^;]+);`).exec(css)?.[1] ?? '';
    for (const readable of ['--ds-font-heading', '--ds-font-body', '--ds-font-caps', '--ds-font-prose', '--ds-font-big']) {
      expect(font(readable), readable).not.toBe('');
      expect(font(readable), readable).not.toMatch(/Jacquard/);
    }
    for (const ceremonial of ['--ds-font-logo', '--ds-font-display', '--ds-font-script', '--ds-font-ornament']) {
      expect(font(ceremonial), ceremonial).toMatch(/Jacquard/);
    }
    // faces are only named in the variable block: rules use the variables
    const afterRoot = css.slice(css.indexOf('*,\n*::before'));
    expect(afterRoot).not.toMatch(/font-family:\s*['"]/);
    // every stylesheet of the UI follows the same rule
    for (const file of ['battle/battle.css', 'character/character.css', 'inventory/inventory.css', 'run/run.css', 'tree/tree.css', 'village/village.css']) {
      const sheet = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
      expect(sheet, file).not.toMatch(/Jacquard/);
    }
    // headings are crisp: VT323 at its design size
    expect(font('--ds-font-heading')).toMatch(/^'VT323'/);
    expect(/--ds-text-heading:\s*16px/.test(css)).toBe(true);
  });
});

