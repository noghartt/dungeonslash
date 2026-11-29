import { describe, expect, it } from 'vitest';
import { MAIN_HAND_BASES, OFF_HAND_BASES } from '../../../data/ids';
import { isOnPalette } from '../../pixel/palette';
import { FP_H, FP_W } from '../types';
import { MODELS, VIEWMODEL_IDS, VIEW_ANIMS, VIEW_ANIM_IDS, attackAnimFor, renderHeroView, renderViewModel, sampleAppearance, type ViewModelOptions } from './index';

const idle: ViewModelOptions = { hand: 'off', origin: 'hunter', anim: 'idle', tMs: 0 };

describe('first-person equipment (legacy one-arm entry)', () => {
  it.each(VIEWMODEL_IDS)('%s holds a stable integer cel and respects the frame', (id) => {
    const a = renderViewModel(id, idle);
    const b = renderViewModel(id, { ...idle, tMs: 93 });
    expect(a.x).toBe(b.x);
    expect(a.y).toBe(b.y);
    expect(a.buf.data.every((v, i) => v === b.buf.data[i] && (v >>> 24 === 0 || isOnPalette(v)))).toBe(true);
    expect(a.buf.h).toBeGreaterThan(80);
    expect(a.y + a.buf.h).toBeLessThanOrEqual(FP_H);
    expect(a.x + a.buf.w).toBeLessThanOrEqual(FP_W);
    if (a.emissive) expect(a.emissive.length).toBe(a.buf.data.length);
  });
  it('switches off the fire but keeps the silhouette readable in darkness', () => {
    const a = renderViewModel('torch', { ...idle, light: 0 });
    expect(a.emissive?.some(Boolean)).toBe(false);
    expect(a.buf.bounds()).toBeDefined();
    expect(renderViewModel('torch', idle).emissive?.some(Boolean)).toBe(true);
  });
  it('extinguishes the room flash before recoil finishes', () => {
    const f = (tMs: number) => renderViewModel('flintlock_pistol', { ...idle, anim: 'shoot', tMs });
    expect(f(0).flash?.intensity).toBe(1);
    expect(f(150).flash).toBeDefined();
    expect(f(160).flash).toBeUndefined();
  });
});

describe('view models', () => {
  it('every main-hand and off-hand base has its own model', () => {
    for (const id of [...MAIN_HAND_BASES, ...OFF_HAND_BASES]) expect(MODELS[id], id).toBeDefined();
  });

  it.each([...MAIN_HAND_BASES])('%s draws on-palette inside the frame and is deterministic', (id) => {
    const ap = sampleAppearance({ main: { base: id, rarity: 'rare', affixes: ['serrated'] }, off: null });
    const a = renderHeroView(ap, { anim: 'idle', tMs: 0 });
    const b = renderHeroView(sampleAppearance({ main: { base: id, rarity: 'rare', affixes: ['serrated'] }, off: null, stress: 0 }), { anim: 'idle', tMs: 0 });
    const main = a.layers.find((l) => l.hand === 'main' || l.hand === 'both')!;
    const again = b.layers.find((l) => l.hand === 'main' || l.hand === 'both')!;
    expect(main.buf.w * main.buf.h).toBeGreaterThan(3000);
    expect(main.x).toBeGreaterThanOrEqual(0);
    expect(main.x + main.buf.w).toBeLessThanOrEqual(FP_W);
    expect(main.y + main.buf.h).toBeLessThanOrEqual(FP_H);
    expect(main.buf.data.every((v) => v >>> 24 === 0 || isOnPalette(v))).toBe(true);
    expect(Array.from(again.buf.data)).toEqual(Array.from(main.buf.data));
  });

  it('rarity, wear and enchant change the pixels of the same base', () => {
    const px = (o: Parameters<typeof sampleAppearance>[0]): string => {
      const l = renderHeroView(sampleAppearance(o), { anim: 'idle', tMs: 0 }).layers.find((x) => x.hand === 'main')!;
      return `${l.x},${l.y},${l.buf.w},${l.buf.h}:${Array.from(l.buf.data).join(',')}`;
    };
    const common = px({ main: 'longsword', off: null });
    const relic = px({ main: { base: 'longsword', relic: 'aldrics_oath' }, off: null });
    const oiled = px({ main: { base: 'longsword', oil: 'fire_oil' }, off: null });
    expect(relic).not.toBe(common);
    expect(oiled).not.toBe(common);
    const lit = renderHeroView(sampleAppearance({ main: { base: 'longsword', oil: 'fire_oil' }, off: null }), { anim: 'idle', tMs: 0 });
    expect(lit.layers.find((l) => l.hand === 'main')!.emissive!.some(Boolean)).toBe(true);
    expect(lit.lights.length).toBeGreaterThan(0);
    expect(lit.emitters.some((e) => e.kind === 'embers')).toBe(true);
  });

  it('the fighting stance keeps the idle weapon low and out of the enemy lanes at the game frame', () => {
    for (const origin of ['templar', 'hunter', 'occultist', 'gravedigger'] as const) {
      const v = renderHeroView(sampleAppearance({ origin }), { anim: 'idle', tMs: 0, frameW: 640, frameH: 360, horizonY: 172, stance: 'fight', floor: 290 });
      expect(v.layers.length).toBeGreaterThan(0);
      let covered = 0;
      for (const l of v.layers) {
        expect(l.x + l.buf.w).toBeLessThanOrEqual(640);
        for (let y = 0; y < l.buf.h; y++) {
          for (let x = 0; x < l.buf.w; x++) {
            if (!(l.buf.data[y * l.buf.w + x]! >>> 24)) continue;
            const X = l.x + x;
            const Y = l.y + y;
            if (Y >= 290) continue;
            covered++;
            // nothing of the idle hands stands in the lanes above the guard line
            if (X > 190 && X < 440) expect(Y, `${origin} ${X},${Y}`).toBeGreaterThanOrEqual(215);
          }
        }
      }
      // visible above the deck: well under a quarter of the view
      expect(covered / (640 * 290)).toBeLessThan(0.14);
    }
  });

  it('a severed arm draws a stump and no weapon; the stump bleeds', () => {
    const v = renderHeroView(sampleAppearance({ origin: 'templar', armMain: 'stump' }), { anim: 'idle', tMs: 0 });
    expect(v.layers.some((l) => l.hand === 'main')).toBe(true);
    expect(v.emitters.some((e) => e.kind === 'stump_blood')).toBe(true);
  });
});

describe('animations', () => {
  it.each([...VIEW_ANIM_IDS])('%s: every frame draws, the impact frame says so, the clip settles', (id) => {
    const ap = sampleAppearance({ origin: 'hunter' });
    const info = VIEW_ANIMS[id];
    let impacts = 0;
    let drawn = 0;
    for (let f = 0; f < info.frames; f++) {
      const v = renderHeroView(ap, { anim: id, tMs: f * 100 });
      // arms may be below the frame on the way in and out; most of a clip shows them
      if (v.layers.length) drawn++;
      for (const l of v.layers) expect(l.buf.data.every((c) => c >>> 24 === 0 || isOnPalette(c)), `${id} frame ${f} palette`).toBe(true);
      if (v.events.impact) {
        impacts++;
        expect(f * 100).toBe(info.impactMs);
        expect(v.events.release).not.toBeNull();
      }
    }
    expect(impacts).toBe(info.impactMs === null ? 0 : 1);
    expect(drawn).toBeGreaterThanOrEqual(Math.ceil(info.frames * 0.5));
    if (!info.loop) expect(renderHeroView(ap, { anim: id, tMs: info.durationMs }).settled).toBe(true);
  });

  it('player attacks strike at once: the impact is within 200 ms and the recovery is longer', () => {
    for (const id of ['slash', 'thrust', 'smash', 'punch', 'stump_bash', 'parry'] as const) {
      const info = VIEW_ANIMS[id];
      expect(info.impactMs!).toBeLessThanOrEqual(200);
      expect(info.durationMs - info.impactMs!).toBeGreaterThan(info.impactMs! + 300);
    }
  });

  it('maps sim skill animations onto what the hero holds', () => {
    const sword = sampleAppearance({ origin: 'templar' });
    expect(attackAnimFor(sword, 'swing_light', 'blade')).toBe('slash');
    expect(attackAnimFor(sword, 'swing_heavy', 'haft')).toBe('smash');
    expect(attackAnimFor(sword, 'stab', 'dagger')).toBe('thrust');
    expect(attackAnimFor(sword, 'shoot', 'pistol')).toBe('shoot');
    const maimed = sampleAppearance({ origin: 'templar', armMain: 'stump', armOff: 'stump' });
    expect(attackAnimFor(maimed, 'swing_light', 'stump')).toBe('stump_bash');
  });
});
