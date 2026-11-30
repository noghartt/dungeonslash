import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { HERO_SKILLS, ITEM_BASES, SPELLS } from '../../data/ids';
import { RELICS, getItemBase } from '../../data/items';
import { PixelBuffer } from '../pixel/buffer';
import { PAL } from '../pixel/palette';
import { skinVariables } from '../../ui/art';
import { hasV2Icon, parseIconPack, setV2IconPack, v2Icon, v2IconAny, v2IconPack, v2SkinFrame, v2SkinImage, v2SkinKey } from './icons';
import { provideV2Images, setArtSet, setV2Pack, v2Status } from './store';

const A = PAL.bone[5]!;
const B = PAL.blood[5]!;

/** A sheet whose pixel (x, y) is A or B by a checker of `cell`: crops can be told apart. */
function sheet(w: number, h: number): PixelBuffer {
  const buf = new PixelBuffer(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) buf.data[y * w + x] = (x + y) % 2 ? A : B;
  return buf;
}

const ICONS = {
  sheets: { items: 'items.png', small: 'small.png' },
  icons: { 'item/ruby': ['items', 0, 0, 24, 24], 'item/longsword': ['items', 24, 0, 24, 96], 'status/bleed': ['small', 1, 0, 12, 12], 'item/far': ['items', 40, 90, 24, 24] },
};
const UI = {
  sheets: { skin: 'skin.png' },
  frames: { 'panel-iron': { at: ['skin', 0, 0, 44, 44], slice: [8, 8, 8, 8], fill: true, repeat: 'repeat', pad: 1 }, tab: { at: ['skin', 0, 44, 16, 12], slice: [4, 4, 0, 4] } },
  images: { cell: ['skin', 44, 0, 24, 24] },
};
const HAS = (p: string): boolean => ['icons/items.png', 'icons/small.png', 'ui/skin.png'].includes(p);

function install(): void {
  setV2Pack(undefined);
  setV2IconPack(parseIconPack(ICONS, UI, HAS));
  setArtSet('v2');
}

afterEach(() => {
  setV2IconPack(undefined);
  setV2Pack(undefined);
  setArtSet('v2');
});

describe('v2 icon pack: parsing', () => {
  it('reads sheets, icons, frames and images; the files are the sheets that are used', () => {
    const p = parseIconPack(ICONS, UI, HAS);
    expect(p.problems).toEqual([]);
    expect(p.icons.get('item/longsword')).toEqual({ sheet: 'icons/items.png', x: 24, y: 0, w: 24, h: 96 });
    expect(p.frames.get('panel-iron')).toEqual({ sheet: 'ui/skin.png', x: 0, y: 0, w: 44, h: 44, t: 8, r: 8, b: 8, l: 8, fill: true, repeat: 'repeat', pad: 1 });
    expect(p.frames.get('tab')).toMatchObject({ t: 4, r: 4, b: 0, l: 4, fill: true, repeat: 'repeat', pad: 1 });
    expect(p.images.get('cell')).toEqual({ sheet: 'ui/skin.png', x: 44, y: 0, w: 24, h: 24 });
    expect(p.files).toEqual(['icons/items.png', 'icons/small.png', 'ui/skin.png']);
  });

  it('skips what is malformed and says why; nothing throws', () => {
    const p = parseIconPack(
      { sheets: { items: 'items.png', gone: 'gone.png', bad: '../x.png' }, icons: { 'item/a': ['items', 0, 0, 24, 24], 'item/b': ['gone', 0, 0, 1, 1], 'item/c': ['items', -1, 0, 4, 4], 'item/d': ['items', 0, 0, 0, 4], 'item/e': 'x', 'no slash': ['items', 0, 0, 1, 1] } },
      { sheets: { skin: 'skin.png' }, frames: { eats: { at: ['skin', 0, 0, 16, 16], slice: [8, 8, 8, 8] }, short: { at: ['skin', 0, 0, 16, 16], slice: [4, 4] }, bare: 7 }, images: { x: ['skin', 0, 0, 99999, 1] } },
      HAS,
    );
    expect([...p.icons.keys()]).toEqual(['item/a']);
    expect(p.frames.size).toBe(0);
    expect(p.images.size).toBe(0);
    expect(p.problems.join('\n')).toMatch(/sheet "gone": gone\.png not found/);
    expect(p.problems.join('\n')).toMatch(/sheet "bad": bad file/);
    expect(p.problems.join('\n')).toMatch(/item\/c: bad rectangle/);
    expect(p.problems.join('\n')).toMatch(/item\/e: not \[sheet, x, y, w, h\]/);
    expect(p.problems.join('\n')).toMatch(/frame eats: bad slice/);
    expect(p.problems.join('\n')).toMatch(/frame short: bad slice/);
    expect(parseIconPack(undefined, undefined, HAS)).toMatchObject({ files: [], problems: [] });
    expect(parseIconPack('x', [], HAS).problems).toHaveLength(2);
  });
});

describe('v2 icon pack: pictures', () => {
  it('answers only under the v2 set, once the atlas is decoded, at the asked size', () => {
    install();
    expect(hasV2Icon('item/ruby')).toBe(true);
    expect(v2Icon('item/ruby', 24, 24)).toBeUndefined(); // nothing decoded: the seam draws its own art
    provideV2Images([['icons/items.png', sheet(64, 100)]]);
    const ruby = v2Icon('item/ruby', 24, 24)!;
    expect([ruby.w, ruby.h]).toEqual([24, 24]);
    expect(v2Icon('item/ruby')).toBe(ruby); // one buffer while the atlas lives: identity tells whether the art changed
    const sword = v2Icon('item/longsword', 24, 96)!;
    expect(sword.data[0]).toBe(sheet(64, 100).data[24]); // cut at its rectangle
    expect(v2Icon('item/longsword', 24, 72)).toBeUndefined(); // another size would break the layout: legacy
    expect(v2Icon('item/unknown')).toBeUndefined();
    expect(v2Icon('status/bleed')).toBeUndefined(); // its sheet is not decoded
    setArtSet('legacy');
    expect(v2Icon('item/ruby', 24, 24)).toBeUndefined();
    expect(v2IconAny('item/ruby')).toBe(ruby); // the gallery reviews the pack under either set
    setArtSet('v2');
    expect(v2Icon('item/ruby', 24, 24)).toBe(ruby);
    provideV2Images([['icons/items.png', sheet(64, 100)]]); // a new atlas: new pictures
    expect(v2Icon('item/ruby', 24, 24)).not.toBe(ruby);
  });

  it('a rectangle outside its decoded sheet loses that one picture and is reported', () => {
    install();
    provideV2Images([['icons/items.png', sheet(64, 100)]]);
    expect(v2Icon('item/far')).toBeUndefined();
    expect(v2Icon('item/ruby')).toBeDefined();
    expect(v2Status().problems.join('\n')).toMatch(/icons\/items\.png: a rectangle \(40,90,24,24\) lies outside the 64 × 100 image/);
  });

  it('the skin: frames with their slices, images at a size, a key that follows the atlas', () => {
    install();
    expect(v2SkinKey()).toBe('');
    expect(v2SkinFrame('panel-iron')).toBeUndefined();
    provideV2Images([['ui/skin.png', sheet(80, 60)]]);
    const key = v2SkinKey();
    expect(key).not.toBe('');
    expect(v2SkinFrame('panel-iron')).toMatchObject({ t: 8, r: 8, b: 8, l: 8, fill: true, repeat: 'repeat', pad: 1 });
    expect(v2SkinFrame('panel-iron')!.buf.w).toBe(44);
    expect(v2SkinImage('cell', 24, 24)).toBeDefined();
    expect(v2SkinImage('cell', 12, 12)).toBeUndefined();
    setArtSet('legacy');
    expect(v2SkinKey()).toBe('');
    expect(v2SkinFrame('panel-iron')).toBeUndefined();
    setArtSet('v2');
    expect(v2SkinKey()).toBe(key);
    provideV2Images([['ui/skin.png', sheet(80, 60)]]);
    expect(v2SkinKey()).not.toBe(key);
  });
});

/** Width and height of a PNG file (its IHDR). */
function pngSize(file: string): { w: number; h: number } {
  const b = readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

// The runtime's half of `scripts/assets/check.py` for the icon pack: whatever is committed under assets/v2/icons
// and assets/v2/ui must be usable as it is — every rectangle on its sheet, every picture at the size the seam
// shows it at, every frame with the slices of the procedural frame it replaces. An absent pack passes.
describe('the shipped icon pack under assets/v2', () => {
  const p = v2IconPack();
  const sizes = new Map<string, { w: number; h: number }>();
  const sizeOf = (sheet: string): { w: number; h: number } => {
    let s = sizes.get(sheet);
    if (!s) {
      s = pngSize(`assets/v2/${sheet}`);
      sizes.set(sheet, s);
    }
    return s;
  };

  it('parses without a problem and every rectangle lies on its sheet', () => {
    expect(p.problems).toEqual([]);
    for (const [key, r] of [...p.icons, ...p.frames, ...p.images]) {
      const s = sizeOf(r.sheet);
      expect(r.x + r.w <= s.w && r.y + r.h <= s.h, `${key} lies on ${r.sheet}`).toBe(true);
    }
  });

  it('item, relic, skill and spell pictures have the seam\'s sizes and name things that exist', () => {
    const relics = new Map(RELICS.map((r) => [r.id as string, r.baseId]));
    const known = { skill: new Set<string>(HERO_SKILLS), spell: new Set<string>(SPELLS) };
    for (const [key, r] of p.icons) {
      const [family, id] = key.split('/') as [string, string];
      if (family === 'item' || family === 'relic') {
        const base = family === 'item' ? (ITEM_BASES as readonly string[]).find((b) => b === id) : relics.get(id);
        expect(base, `${key} names an item`).toBeDefined();
        const size = getItemBase(base as (typeof ITEM_BASES)[number]).size;
        expect([r.w, r.h], key).toEqual([size.w * 24, size.h * 24]);
      } else if (family === 'skill' || family === 'spell') {
        expect([r.w, r.h], key).toEqual([24, 24]);
        if (!id.startsWith('enemy_')) expect(known[family].has(id), `${key} names a ${family}`).toBe(true);
      } else if (['status', 'wound', 'mind', 'attr', 'ui'].includes(family)) {
        expect([r.w, r.h], key).toEqual([12, 12]);
      }
    }
  });

  it('when it draws the items at all, it draws every base, relic, hero skill and spell (no half-v2 inventory)', () => {
    if (![...p.icons.keys()].some((k) => k.startsWith('item/'))) return;
    for (const id of ITEM_BASES) expect(p.icons.has(`item/${id}`), `item/${id}`).toBe(true);
    if ([...p.icons.keys()].some((k) => k.startsWith('relic/'))) for (const r of RELICS) expect(p.icons.has(`relic/${r.id}`), `relic/${r.id}`).toBe(true);
    if ([...p.icons.keys()].some((k) => k.startsWith('skill/'))) for (const id of HERO_SKILLS) expect(p.icons.has(`skill/${id}`), `skill/${id}`).toBe(true);
    if ([...p.icons.keys()].some((k) => k.startsWith('spell/'))) for (const id of SPELLS) expect(p.icons.has(`spell/${id}`), `spell/${id}`).toBe(true);
  });

  it('every skin frame has the slices of the procedural frame, every image its size (ghosts: any)', () => {
    const bufs: PixelBuffer[] = [];
    const legacy = skinVariables((b) => `B${bufs.push(b) - 1}`, 1, { v2: false });
    for (const [name, f] of p.frames) {
      const v = legacy[`--ds-skin-${name}`];
      expect(v, `frame ${name} is a frame of the skin`).toBeDefined();
      const m = /^url\("B\d+"\) (\d+)(?: (\d+) (\d+) (\d+))?/.exec(v!)!;
      const slice = m[2] ? [m[1], m[2], m[3], m[4]].map(Number) : [m[1], m[1], m[1], m[1]].map(Number);
      expect([f.t, f.r, f.b, f.l], `frame ${name}`).toEqual(slice);
    }
    for (const [name, r] of p.images) {
      if (name.startsWith('portrait-frame-')) {
        expect([r.w, r.h], name).toEqual([Number(name.slice(15)), Number(name.slice(15))]);
        continue;
      }
      const v = legacy[`--ds-skin-${name}`];
      expect(v, `image ${name} is an image of the skin`).toBeDefined();
      if (name.startsWith('ghost-')) continue;
      const b = bufs[Number(/B(\d+)/.exec(v!)![1])]!;
      expect([r.w, r.h], `image ${name}`).toEqual([b.w, b.h]);
    }
  });
});
