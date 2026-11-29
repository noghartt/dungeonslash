import { describe, expect, it } from 'vitest';
import { seedRng } from '../../../core/rng';
import { ORIGINS } from '../../../data/ids';
import { PALETTE_HEX, u32ToHex } from '../../../render/pixel/palette';
import type { PixelBuffer } from '../../../render/pixel/buffer';
import { emptyGameState } from '../../../sim/defaults';
import { computeStats, createHero } from '../../../sim/stats';
import { FIG_H, FIG_W, paintHero, placeHeld } from './hero';
import { figureKey, figureLook } from './look';
import { paintNiche } from './niche';

const palette = new Set(PALETTE_HEX.map((h) => h.toLowerCase()));

function offPalette(buf: PixelBuffer): string[] {
  const bad = new Set<string>();
  for (const c of buf.data) if (c >>> 24 !== 0 && (c >>> 24 !== 255 || !palette.has(u32ToHex(c)))) bad.add(u32ToHex(c));
  return [...bad];
}

function opaque(buf: PixelBuffer): number {
  let n = 0;
  for (const c of buf.data) if (c >>> 24) n++;
  return n;
}

function heroOf(origin: (typeof ORIGINS)[number]) {
  const state = emptyGameState(3);
  return createHero({ name: 'T', origin }, { rng: seedRng(3), ids: state.ids });
}

describe('equipment doll figure', () => {
  it('paints every origin in master-palette colours, deterministically', () => {
    for (const origin of ORIGINS) {
      const h = heroOf(origin);
      const look = figureLook(h, computeStats(h).stats.maxHp);
      const a = paintHero(look);
      const b = paintHero(look);
      for (const layer of ['back', 'body', 'hands'] as const) {
        expect(offPalette(a[layer]), `${origin} ${layer}`).toEqual([]);
        expect(a[layer].data).toEqual(b[layer].data);
      }
      expect(opaque(a.body)).toBeGreaterThan(2500);
    }
    expect(offPalette(paintNiche())).toEqual([]);
  });

  it('the gear changes the picture', () => {
    const h = heroOf('templar');
    const max = computeStats(h).stats.maxHp;
    const dressed = paintHero(figureLook(h, max)).body;
    h.inventory.equipment.chest = null;
    h.inventory.equipment.head = null;
    const bare = paintHero(figureLook(h, max)).body;
    let diff = 0;
    for (let i = 0; i < bare.data.length; i++) if (bare.data[i] !== dressed.data[i]) diff++;
    expect(diff).toBeGreaterThan(800);
  });

  it('a severed arm loses its hand; a hook hand gives one back; a mangled arm bleeds', () => {
    const h = heroOf('hunter');
    const max = computeStats(h).stats.maxHp;
    h.body.parts.armR = { hp: 0, condition: 'severed' };
    let look = figureLook(h, max);
    expect(look.arms.R.state).toBe('severed');
    let fig = paintHero(look);
    expect(fig.grips.R.present).toBe(false);
    expect(look.mainHeld).toBe(false);
    h.body.prosthetics.armR = 'hook_hand';
    look = figureLook(h, max);
    fig = paintHero(look);
    expect(fig.grips.R.present).toBe(true);
    h.body.parts.armL = { hp: 0, condition: 'mangled' };
    const torn = paintHero(figureLook(h, max)).body;
    let blood = 0;
    for (const c of torn.data) if (['#3e080f', '#5c0c14', '#a11b1f'].includes(u32ToHex(c))) blood++;
    expect(blood).toBeGreaterThan(20);
    expect(figureKey(look)).not.toEqual(figureKey(figureLook(h, max)));
  });

  it('ADR 0024: a weapon taken up by the off hand is drawn in the left hand', () => {
    const h = heroOf('templar');
    h.inventory.equipment.offHand = null;
    h.body.parts.armR = { hp: 0, condition: 'mangled' };
    const look = figureLook(h, computeStats(h).stats.maxHp);
    expect(look).toMatchObject({ mainHeld: true, mainSide: 'L' });
    expect(heroOf('templar') && figureLook(heroOf('templar'), 100).mainSide).toBe('R');
  });

  it('places held items on the grip, long hafts on the floor, unusable ones against the wall', () => {
    const grip = { x: 29, y: 137 };
    const sword = placeHeld('longsword', 24, 96, grip, 'R', true);
    expect(sword.y + 96 - 9).toBe(grip.y);
    const pistol = placeHeld('flintlock_pistol', 48, 24, grip, 'L', true);
    expect(pistol.rotate).toBe(true);
    expect(pistol.x + 24).toBeLessThanOrEqual(FIG_W);
    expect(placeHeld('kite_shield', 48, 72, { ...grip, fx: 78, fy: 116 }, 'L', true).front).toBe(true);
    const shovel = placeHeld('gravedigger_shovel', 24, 120, grip, 'R', true);
    expect(shovel.y + 120).toBeLessThanOrEqual(FIG_H);
    const lean = placeHeld('longsword', 24, 96, grip, 'L', false);
    expect(lean.mode).toBe('lean');
    expect(lean.x + 24).toBeLessThanOrEqual(FIG_W);
    expect(placeHeld('lantern', 24, 48, grip, 'L', true).mode).toBe('hang');
  });
});
