import { describe, expect, it } from 'vitest';
import { EQUIP_SLOTS, RARITIES } from '../../data/ids';
import { isOnPalette } from '../../render/pixel/palette';
import type { PixelBuffer } from '../../render/pixel/buffer';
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
