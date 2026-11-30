import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { EQUIP_SLOTS, RARITIES } from '../../data/ids';
import { PAL, isOnPalette } from '../../render/pixel/palette';
import { PixelBuffer } from '../../render/pixel/buffer';
import { parseIconPack, setV2IconPack } from '../../render/v2/icons';
import { provideV2Images, setArtSet, setV2Pack } from '../../render/v2/store';
import { cursorVariables, installSkin, skinVariables } from './index';

describe('skin variables', () => {
  const seen: PixelBuffer[] = [];
  const encode = (buf: PixelBuffer): string => {
    seen.push(buf);
    return `data:test/${buf.w}x${buf.h}`;
  };
  const vars = skinVariables(encode, 3);

  it('has every agreed frame with its width and padding', () => {
    const frames = [
      'panel', 'panel-iron', 'panel-stone', 'panel-bone', 'panel-parchment', 'panel-blood', 'panel-dark', 'panel-plain', 'header', 'tooltip',
      ...RARITIES.map((r) => `tooltip-${r}`), 'modal', 'btn', 'btn-hover', 'btn-pressed', 'btn-disabled', 'btn-primary', 'btn-primary-hover',
      'btn-primary-pressed', 'btn-danger', 'btn-danger-hover', 'btn-selected', 'tab', 'tab-hover', 'tab-active', 'bar', 'slot', 'slot-hover',
      'slot-valid', 'slot-invalid', 'slot-blocked', 'input', 'well',
    ];
    for (const f of frames) {
      const v = vars[`--ds-skin-${f}`];
      expect(v, f).toMatch(/^url\("data:test\/\d+x\d+"\) \d+( \d+ \d+ \d+)?( fill)? \/ (\d+px|0)( (\d+px|0)){0,3} (repeat|stretch|round)$/);
      expect(vars[`--ds-skin-${f}-w`], f).toMatch(/^(\d+px|0)( (\d+px|0)){0,3}$/);
      expect(vars[`--ds-skin-${f}-pad`], f).toMatch(/^\d+px$/);
    }
  });

  it('has the tiles, ghosts, bars, ornaments and cursors', () => {
    const images = [
      'cell', 'cell-hover', 'cell-valid', 'cell-invalid', 'cell-occupied', ...EQUIP_SLOTS.map((s) => `ghost-${s}`), 'ghost-scroll',
      'ghost-prosthetic-arm', 'ghost-prosthetic-leg', 'ghost-prosthetic-eye', 'ghost-belt-slot', 'bar-notch', 'light-bands', 'scroll-thumb',
      'scroll-track', 'divider', 'divider-cap', 'divider-bone', 'divider-bone-cap', 'corner', 'seal', ...RARITIES.map((r) => `seal-${r}`),
    ];
    for (const kind of ['hp', 'essence', 'stress', 'xp', 'light', 'atb']) {
      for (const part of ['fill', 'back']) for (const s of ['', '-tall', '-thin']) images.push(`bar-${kind}-${part}${s}`);
    }
    for (const i of images) {
      expect(vars[`--ds-skin-${i}`], i).toMatch(/^url\("data:test\/\d+x\d+"\)$/);
      expect(vars[`--ds-skin-${i}-size`], i).toMatch(/^\d+px \d+px$/);
    }
    expect(vars['--ds-skin-cell-size']).toBe('24px 24px');
    for (const c of ['default', 'pointer', 'grab', 'grabbing', 'forbidden', 'text']) {
      expect(vars[`--ds-cursor-${c}`], c).toMatch(/^url\("data:test\/\d+x\d+"\) \d+ \d+, [a-z-]+$/);
    }
  });

  it('every skin pixel is on the master palette and alpha is 0 or 255', () => {
    for (const buf of seen) {
      for (const c of buf.data) {
        expect(isOnPalette(c)).toBe(true);
        expect([0, 255]).toContain(c >>> 24);
      }
    }
  });

  it('cursors follow the stage scale, rounded, at least 1', () => {
    const at = (s: number) => cursorVariables((b) => `data:${b.w}`, s)['--ds-cursor-default'];
    expect(at(1)).not.toBe(at(3));
    expect(at(0.4)).toBe(at(1));
    expect(at(1.5625)).toBe(at(2));
    expect(at(Number.NaN)).toBe(at(1));
  });

  it('install / dispose: a newer install owns the root, cursors are encoded once per scale', () => {
    const props = new Map<string, string>();
    const root = {
      dataset: { scale: '3' },
      style: { setProperty: (k: string, v: string) => props.set(k, v), removeProperty: (k: string) => props.delete(k) },
    } as unknown as HTMLElement;
    let encoded = 0;
    const encode = (b: PixelBuffer) => `data:${++encoded}/${b.w}x${b.h}`;
    const disposeA = installSkin(root, { encode });
    const count = props.size;
    expect(props.get('--ds-skin-panel')).toMatch(/^url\("data:/);
    expect(props.get('--ds-cursor-default')).toMatch(/^url\("data:\d+\/33x36"\) 0 0, default$/); // 11×12 at scale 3
    const afterA = encoded;
    const disposeB = installSkin(root, { encode });
    // static images are re-encoded per install, cursors come from the per-scale cache
    expect(encoded - afterA).toBe(afterA - 6);
    disposeA(); // stale: B owns the root now
    expect(props.size).toBe(count);
    disposeB();
    expect(props.size).toBe(0);
  });
});

// Assets v2 (ADR 0036): the pack's skin stands in for the procedural one, piece by piece, and only where the box
// model stays the theme's.
describe('skin variables: the v2 skin', () => {
  const sheet = (): PixelBuffer => {
    const buf = new PixelBuffer(128, 64);
    buf.data.fill(PAL.night[3]!);
    return buf;
  };
  const pack = () =>
    parseIconPack(
      undefined,
      {
        sheets: { skin: 'skin.png' },
        frames: {
          'panel-iron': { at: ['skin', 0, 0, 44, 44], slice: [8, 8, 8, 8], fill: true, repeat: 'repeat', pad: 1 },
          'panel-stone': { at: ['skin', 0, 0, 44, 44], slice: [10, 10, 10, 10] }, // not the procedural 8: never shown
          tab: { at: ['skin', 44, 0, 20, 12], slice: [4, 4, 0, 4] },
        },
        images: { cell: ['skin', 64, 0, 24, 24], 'cell-hover': ['skin', 64, 0, 20, 20], 'ghost-head': ['skin', 88, 0, 30, 31], seal: ['skin', 0, 44, 13, 13] },
      },
      (p) => p === 'ui/skin.png',
    );
  const encode = (b: PixelBuffer): string => `data:${b.w}x${b.h}/${b.data[0] === PAL.night[3] ? 'v2' : 'legacy'}`;

  beforeEach(() => {
    setV2Pack(undefined);
    setV2IconPack(pack());
    setArtSet('v2');
  });
  afterAll(() => {
    setV2IconPack(undefined);
    setV2Pack(undefined);
    setArtSet('v2');
  });

  it('takes the pack\'s frame at the procedural slices and its image at the procedural size, and nothing else', () => {
    const legacy = skinVariables(encode, 1);
    expect(Object.values(legacy).some((v) => v.includes('/v2'))).toBe(false); // nothing decoded yet
    provideV2Images([['ui/skin.png', sheet()]]);
    const vars = skinVariables(encode, 1);
    expect(Object.keys(vars)).toEqual(Object.keys(legacy));
    expect(vars['--ds-skin-panel-iron']).toBe('url("data:44x44/v2") 8 fill / 8px repeat');
    expect(vars['--ds-skin-panel-iron-w']).toBe(legacy['--ds-skin-panel-iron-w']);
    expect(vars['--ds-skin-tab']).toBe('url("data:20x12/v2") 4 4 0 4 fill / 4px 4px 0 4px repeat');
    expect(vars['--ds-skin-panel-stone']).toBe(legacy['--ds-skin-panel-stone']); // other slices: the box model wins
    expect(vars['--ds-skin-panel']).toBe(legacy['--ds-skin-panel']); // the pack names no `panel`
    expect(vars['--ds-skin-cell']).toBe('url("data:24x24/v2")');
    expect(vars['--ds-skin-cell-hover']).toBe(legacy['--ds-skin-cell-hover']); // 20 × 20 is not a cell
    expect(vars['--ds-skin-ghost-head']).toBe('url("data:30x31/v2")'); // ghosts say their own size
    expect(vars['--ds-skin-ghost-head-size']).toBe('30px 31px');
    expect(vars['--ds-cursor-default']).toBe(legacy['--ds-cursor-default']);
    expect(skinVariables(encode, 1, { v2: false })).toEqual(legacy);
    setArtSet('legacy');
    expect(skinVariables(encode, 1)).toEqual(legacy);
  });

  it('installSkin follows the art: the atlas arrives, the set is switched, a disposed install is deaf', () => {
    const props = new Map<string, string>();
    const root = { dataset: {}, style: { setProperty: (k: string, v: string) => props.set(k, v), removeProperty: (k: string) => props.delete(k) } } as unknown as HTMLElement;
    const dispose = installSkin(root, { encode });
    const count = props.size;
    expect(props.get('--ds-skin-panel-iron')).toMatch(/legacy/);
    provideV2Images([['ui/skin.png', sheet()]]);
    expect(props.get('--ds-skin-panel-iron')).toBe('url("data:44x44/v2") 8 fill / 8px repeat');
    expect(props.get('--ds-skin-seal')).toBe('url("data:13x13/v2")');
    expect(props.size).toBe(count);
    setArtSet('legacy');
    expect(props.get('--ds-skin-panel-iron')).toMatch(/legacy/);
    expect(props.get('--ds-skin-seal')).toMatch(/legacy/);
    setArtSet('v2');
    expect(props.get('--ds-skin-panel-iron')).toMatch(/v2/);
    dispose();
    expect(props.size).toBe(0);
    setArtSet('legacy');
    expect(props.size).toBe(0);
  });
});
