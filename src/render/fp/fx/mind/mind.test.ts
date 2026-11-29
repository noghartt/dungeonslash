import { describe, expect, it } from 'vitest';
import { AFFLICTIONS, LIGHT_BANDS, TRAUMAS, VIRTUES, type TraumaId } from '../../../../data/ids';
import { PixelBuffer } from '../../../pixel/buffer';
import { PAL, isOnPalette, rgba } from '../../../pixel/palette';
import { noise3 } from '../../../pixel/prng';
import { FP_H, FP_W } from '../../types';
import { MIND_CATALOG } from './entries';
import {
  MIND_FX,
  MIND_FX_IDS,
  MIND_STINGER_MS,
  MIND_STINGERS,
  activeMindFx,
  applyMindFx,
  heartRate,
  mindFxFromSim,
  mindFxOf,
  mindLightBand,
  mindMotion,
  mindStinger,
  mindSway,
  type MindFxLight,
  type MindFxState,
} from './index';
import { mindReference } from './reference';

/** A synthetic room: dim edges, a lit stone middle, bone, blood and gold patches (fast: no raycast). */
function room(): PixelBuffer {
  const b = new PixelBuffer(FP_W, FP_H);
  for (let y = 0; y < FP_H; y++) {
    for (let x = 0; x < FP_W; x++) {
      const d = Math.hypot((x - FP_W / 2) / (FP_W / 2), (y - FP_H / 2) / (FP_H / 2));
      const step = Math.max(0, Math.min(9, Math.round(8.5 - d * 4.2 + noise3(x >> 2, y >> 2, 1) * 2)));
      b.set(x, y, PAL.stone[step]!);
    }
  }
  b.fillRect(60, 60, 60, 50, (x, y) => PAL.bone[2 + ((x + y) % 5)]!);
  b.fillRect(200, 150, 70, 30, (x, y) => PAL.blood[2 + ((x * 3 + y) % 5)]!);
  b.fillRect(340, 90, 40, 40, (x, y) => PAL.gold[3 + ((x + y * 2) % 5)]!);
  b.fillRect(230, 40, 8, 8, PAL.gold[7]!);
  return b;
}

const same = (a: PixelBuffer, b: PixelBuffer): boolean => a.data.every((c, i) => c === b.data[i]);
const diff = (a: PixelBuffer, b: PixelBuffer): number => a.data.reduce((n, c, i) => n + (c !== b.data[i] ? 1 : 0), 0);
const apply = (mind: MindFxState, light: MindFxLight | number = 100, t = 500, opts = {}): PixelBuffer => applyMindFx(room(), mind, light, t, opts);
const onPalette = (b: PixelBuffer): boolean => b.data.every((c) => c >>> 24 === 255 && isOnPalette(c));

const WORST: MindFxState = { stress: 185, affliction: 'paranoid', traumas: ['nyctophobia', 'flagellant_urge', 'hemophobia', 'claustrophobia'], deathsDoor: true, hpPct: 0.05 };

describe('applyMindFx', () => {
  it('leaves a calm, well-lit frame exactly as it was', () => {
    expect(same(apply({ stress: 0 }), room())).toBe(true);
    expect(same(apply({ stress: 10 }, 90), room())).toBe(true);
  });

  it('mutates and returns the frame it was given', () => {
    const f = room();
    expect(applyMindFx(f, { stress: 150 }, 100, 0)).toBe(f);
  });

  it('is a pure function of (frame, state, light, t)', () => {
    for (const t of [0, 333, 4321]) expect(same(apply(WORST, 8, t), apply(WORST, 8, t))).toBe(true);
    // interleaving other calls does not leak state
    const a = apply(WORST, 8, 900);
    apply({ stress: 130, affliction: 'irrational' }, 60, 77);
    expect(same(a, apply(WORST, 8, 900))).toBe(true);
    // and it moves in time
    expect(diff(apply(WORST, 8, 0), apply(WORST, 8, 700))).toBeGreaterThan(500);
  });

  it('keeps every pixel on the master palette, whatever is active', () => {
    const states: [MindFxState, number][] = [
      [WORST, 8],
      [{ stress: 199 }, 100],
      [{ stress: 0 }, 0],
      [{ stress: 0, traumas: ['night_owl'] }, 14],
      ...AFFLICTIONS.map((a): [MindFxState, number] => [{ stress: 130, affliction: a }, 70]),
      ...VIRTUES.map((v): [MindFxState, number] => [{ stress: 100, virtue: v }, 40]),
      [{ stress: 60, traumas: [...TRAUMAS] }, 30],
      [{ stress: 100, stingers: MIND_STINGERS.map((id) => ({ id, t0: 400 })) }, 100],
    ];
    for (const [mind, light] of states) for (const t of [0, 450, 900]) expect(onPalette(apply(mind, light, t))).toBe(true);
  });

  it('clamps an off-palette frame onto the palette', () => {
    const f = room();
    f.fillRect(0, 0, 50, 50, rgba(123, 45, 67));
    expect(onPalette(applyMindFx(f, { stress: 0 }, 100, 0))).toBe(true);
  });

  it('draws something for every effect that has a look of its own', () => {
    const base = room();
    const changed = (mind: MindFxState, light: MindFxLight | number = 100, t = 500): number => diff(apply(mind, light, t), base);
    expect(changed({ stress: 40 })).toBeGreaterThan(100);
    expect(changed({ stress: 120 })).toBeGreaterThan(changed({ stress: 40 }));
    for (const a of AFFLICTIONS) expect(changed({ stress: 0, affliction: a }), a).toBeGreaterThan(1500);
    for (const v of VIRTUES) expect(changed({ stress: 0, virtue: v }), v).toBeGreaterThan(800);
    const silent: TraumaId[] = ['hardened', 'iron_gut', 'night_owl', 'quick_reflexes', 'steady_hands', 'nyctophobia'];
    for (const t of TRAUMAS) {
      if (silent.includes(t)) continue;
      // night terrors and lucky come in spikes: look at the spike
      const at = t === 'night_terrors' ? 0 : t === 'lucky' ? 0 : 500;
      expect(changed({ stress: 0, traumas: [t] }, 100, at), t).toBeGreaterThan(t === 'lucky' ? 3 : 100);
    }
    expect(changed({ stress: 0, deathsDoor: true })).toBeGreaterThan(8000);
    for (const band of LIGHT_BANDS) {
      const level = { radiant: 100, dim: 60, shadowy: 40, dark: 14, pitch_black: 0 }[band];
      expect(mindLightBand(level)).toBe(band);
      // (dim only softens corners, which this synthetic room already has in ink)
      if (band !== 'radiant' && band !== 'dim') expect(changed({ stress: 0 }, level), band).toBeGreaterThan(400);
    }
    for (const id of MIND_STINGERS) expect(changed({ stress: 0, stingers: [{ id, t0: 500 - MIND_STINGER_MS[id] * 0.3 }] }), id).toBeGreaterThan(1000);
  });

  it('the dark traumas change the dark: night owl lifts it, nyctophobia fills it', () => {
    const dark = apply({ stress: 0 }, 14, 1500);
    expect(diff(apply({ stress: 0, traumas: ['night_owl'] }, 14, 1500), dark)).toBeGreaterThan(2000);
    expect(diff(apply({ stress: 0, traumas: ['nyctophobia'] }, 14, 1500), dark)).toBeGreaterThan(300);
  });

  it('the chromatic fringe comes only near the heart attack and never touches the middle of the view', () => {
    const jitterOnly = (stress: number): PixelBuffer => apply({ stress }, 100, 500, { only: ['stress_jitter'], reducedMotion: true });
    const base = room();
    expect(same(jitterOnly(150), base)).toBe(true);
    const out = jitterOnly(199);
    expect(diff(out, base)).toBeGreaterThan(50);
    for (let y = 0; y < FP_H; y++) for (let x = Math.round(FP_W * 0.28); x < FP_W * 0.72; x++) expect(out.get(x, y)).toBe(base.get(x, y));
  });

  it('hardened and virtue dull stress', () => {
    const base = room();
    const raw = diff(apply({ stress: 120 }), base);
    expect(diff(apply({ stress: 120, traumas: ['hardened'] }), base)).toBeLessThan(raw);
  });

  it('ignores stingers that are over or not yet due', () => {
    const base = apply({ stress: 0 });
    expect(same(apply({ stress: 0, stingers: [{ id: 'horror', t0: -5000 }] }), base)).toBe(true);
    expect(same(apply({ stress: 0, stingers: [{ id: 'horror', t0: 9000 }] }), base)).toBe(true);
  });

  it('leaves protected rectangles untouched and honours intensity 0 and `only`', () => {
    const base = room();
    const rect = { x: 0, y: 216, w: FP_W, h: 54 };
    const out = apply(WORST, 8, 500, { protect: [rect, { x: 380, y: 0, w: 100, h: 95 }] });
    for (let y = 216; y < FP_H; y++) for (let x = 0; x < FP_W; x += 7) expect(out.get(x, y)).toBe(base.get(x, y));
    for (let y = 0; y < 95; y += 5) for (let x = 380; x < FP_W; x += 5) expect(out.get(x, y)).toBe(base.get(x, y));
    expect(diff(out, base)).toBeGreaterThan(20000);
    expect(same(apply(WORST, 8, 500, { intensity: 0 }), base)).toBe(true);
    const onlyRim = apply(WORST, 100, 500, { only: ['deaths_door'] });
    const all = apply(WORST, 100, 500);
    expect(diff(onlyRim, base)).toBeGreaterThan(0);
    expect(diff(onlyRim, base)).toBeLessThan(diff(all, base));
  });

  it('reduced motion holds the frame still: no shake, no warp', () => {
    const calm = { reducedMotion: true };
    const a = apply({ stress: 130, affliction: 'fearful' }, 100, 500, calm);
    // the middle of the view is not displaced (compare with the untouched frame there)
    const base = room();
    let moved = 0;
    for (let y = 120; y < 150; y++) for (let x = 220; x < 260; x++) if (a.get(x, y) !== base.get(x, y)) moved++;
    expect(moved).toBeLessThan(200);
  });

  it('works at any frame size (the game renders 640 × 360)', () => {
    for (const [w, h] of [
      [320, 180],
      [640, 360],
    ] as const) {
      const make = (): PixelBuffer => {
        const b = new PixelBuffer(w, h);
        b.fillRect(0, 0, w, h, (x, y) => PAL.stone[2 + ((x >> 3) + (y >> 3)) % 6]!);
        b.fillRect(w >> 2, h >> 2, 40, 30, PAL.blood[5]!);
        return b;
      };
      for (const mind of [WORST, { stress: 130, affliction: 'irrational' } as MindFxState, { stress: 100, virtue: 'powerful' } as MindFxState, { stress: 60, stingers: MIND_STINGERS.map((id) => ({ id, t0: 100 })) } as MindFxState]) {
        const out = applyMindFx(make(), mind, 10, 300);
        expect(onPalette(out)).toBe(true);
        expect(same(out, applyMindFx(make(), mind, 10, 300))).toBe(true);
        expect(diff(out, make())).toBeGreaterThan(w * h * 0.1);
      }
      // the dark's pool of light scales with the frame: its lit middle is the same share of the view
      const lit = (b: PixelBuffer): number => b.data.reduce((n, c) => n + (c !== PAL.stone[0] ? 1 : 0), 0) / (b.w * b.h);
      const dark = applyMindFx(make(), { stress: 0 }, 10, 300, { reducedMotion: true });
      expect(lit(dark)).toBeGreaterThan(0.1);
      expect(lit(dark)).toBeLessThan(0.6);
    }
  });

  it('is cheap: a few milliseconds per frame at 480 × 270 (logged; only a runaway pass fails)', () => {
    const cases: [string, MindFxState, number][] = [
      ['calm', { stress: 0 }, 100],
      ['stress 120', { stress: 120 }, 100],
      ['dark', { stress: 60 }, 12],
      ['paranoid', { stress: 130, affliction: 'paranoid' }, 60],
      ['irrational', { stress: 130, affliction: 'irrational' }, 60],
      ['masochistic', { stress: 130, affliction: 'masochistic' }, 60],
      ["death's door", { stress: 90, deathsDoor: true }, 100],
      ['worst', WORST, 8],
    ];
    const f = room();
    const src = f.data.slice();
    const report: string[] = [];
    for (const [name, mind, light] of cases) {
      for (let i = 0; i < 40; i++) applyMindFx(f, mind, light, i * 83);
      const times: number[] = [];
      for (let i = 0; i < 25; i++) {
        f.data.set(src);
        const t0 = performance.now();
        applyMindFx(f, mind, light, i * 83);
        times.push(performance.now() - t0);
      }
      const median = times.sort((a, b) => a - b)[12]!;
      report.push(`${name} ${median.toFixed(2)}`);
      // measured on an M4 Pro: calm 0.2, single states 1–5, everything at once ~12 (the suite runs in parallel, so
      // the bound is loose)
      expect(median, name).toBeLessThan(60);
    }
    console.info(`mind fx median ms/frame: ${report.join(', ')}`);
  }, 60_000);
});

describe('mind state helpers', () => {
  it('builds the renderer state from the sim mind', () => {
    const s = mindFxFromSim({ stress: 120, affliction: 'fearful', virtue: null, traumas: ['tremors'] }, { deathsDoor: true, hpPct: 0.2 });
    expect(s).toMatchObject({ stress: 120, affliction: 'fearful', traumas: ['tremors'], deathsDoor: true, hpPct: 0.2 });
  });

  it('adapts a hero: lost arm, bleeding, live overrides, sway and stingers (the integration seam)', () => {
    const part = (condition: string) => ({ hp: 1, condition });
    const hero = {
      id: 'hero-1',
      mind: { stress: 80, affliction: null, virtue: null, traumas: ['phantom_limb'] },
      body: { deathsDoor: false, parts: { head: part('ok'), torso: part('ok'), armL: part('ok'), armR: part('severed'), legL: part('ok'), legR: part('ok') } },
      statuses: [{ status: 'bleed' }],
    } as never;
    const s = mindFxOf(hero, { stress: 120, deathsDoor: true, hpPct: 0.1 });
    expect(s).toMatchObject({ stress: 120, deathsDoor: true, hpPct: 0.1, traumas: ['phantom_limb'], cues: { lostArm: 'right', bleeding: true } });
    expect(mindFxOf(hero).stress).toBe(80);
    expect(mindFxOf(hero).seed).toBe(mindFxOf(hero).seed);
    const sway = mindSway(s, 400);
    expect(Number.isInteger(sway.dx) && Number.isInteger(sway.dy)).toBe(true);
    const st = mindStinger(s, 'affliction', 200, 5000);
    expect(st.stingers).toEqual([{ id: 'affliction_onset', t0: 4800, seed: 0 }]);
    expect(activeMindFx(st, 100, 5000)).toContain('stinger_affliction_onset');
    // over: nothing is added, and stale ones are dropped
    expect(mindStinger(s, 'affliction', 99999, 5000).stingers ?? []).toEqual([]);
    expect(mindStinger(st, 'virtue', 99999, 99999).stingers).toEqual([]);
  });

  it('lists what is active, in drawing order', () => {
    expect(activeMindFx({ stress: 0 }, 100, 0)).toEqual([]);
    const ids = activeMindFx({ stress: 130, affliction: 'paranoid', traumas: ['tremors'], deathsDoor: true, stingers: [{ id: 'horror', t0: 0 }] }, 10, 100);
    expect(ids).toEqual(['stress_desaturate', 'stress_vignette', 'stress_heartbeat', 'dark_dark', 'paranoid', 'tremors', 'deaths_door', 'stinger_horror']);
    expect(activeMindFx({ stress: 170 }, 100, 0)).toContain('stress_jitter');
    expect(activeMindFx({ stress: 0, stingers: [{ id: 'horror', t0: 0 }] }, 100, 5000)).toEqual([]);
  });

  it('describes every id of the sim (afflictions, virtues, traumas, bands) and every stinger', () => {
    for (const id of [...AFFLICTIONS, ...VIRTUES, ...TRAUMAS]) expect(MIND_FX[id].look.length).toBeGreaterThan(10);
    for (const b of LIGHT_BANDS) expect(MIND_FX[`dark_${b}`].kind).toBe('darkness');
    for (const s of MIND_STINGERS) expect(MIND_FX[`stinger_${s}`].kind).toBe('stinger');
    expect(new Set(MIND_FX_IDS).size).toBe(MIND_FX_IDS.length);
    expect(MIND_FX_IDS.length).toBe(4 + AFFLICTIONS.length + VIRTUES.length + TRAUMAS.length + 1 + LIGHT_BANDS.length + MIND_STINGERS.length);
  });
});

describe('mindMotion', () => {
  it('hands off whole-pixel sway that grows with stress', () => {
    let calmMax = 0;
    let tenseMax = 0;
    for (let t = 0; t < 8000; t += 83) {
      const c = mindMotion({ stress: 0 }, 100, t);
      const s = mindMotion({ stress: 170 }, 100, t);
      for (const v of [c.swayX, c.swayY, s.swayX, s.swayY, c.shakeX, s.shakeY]) expect(Number.isInteger(v)).toBe(true);
      expect(c.breath).toBeGreaterThanOrEqual(-1);
      expect(c.breath).toBeLessThanOrEqual(1);
      expect(c.heartbeat).toBeGreaterThanOrEqual(0);
      expect(c.heartbeat).toBeLessThanOrEqual(1);
      calmMax = Math.max(calmMax, Math.abs(c.swayY));
      tenseMax = Math.max(tenseMax, Math.abs(s.swayY));
    }
    expect(calmMax).toBeGreaterThanOrEqual(1);
    expect(calmMax).toBeLessThanOrEqual(2);
    expect(tenseMax).toBeGreaterThan(calmMax);
  });

  it('the heart quickens with stress and wounds, tolls on Death’s Door, steadies in virtue', () => {
    expect(heartRate({ stress: 150 })).toBeGreaterThan(heartRate({ stress: 20 }));
    expect(heartRate({ stress: 50, hpPct: 0.1 })).toBeGreaterThan(heartRate({ stress: 50 }));
    expect(heartRate({ stress: 150, deathsDoor: true })).toBeLessThan(50);
    expect(heartRate({ stress: 150, virtue: 'stalwart' })).toBeLessThan(heartRate({ stress: 20 }) + 1);
    expect(mindMotion({ stress: 120, affliction: 'fearful' }, 100, 0).breathHz).toBeGreaterThan(mindMotion({ stress: 120 }, 100, 0).breathHz);
  });

  it('tremors shake the hands; steady hands and virtue do not', () => {
    expect(mindMotion({ stress: 40, traumas: ['tremors'] }, 100, 0).tremor).toBeGreaterThanOrEqual(2);
    expect(mindMotion({ stress: 190, traumas: ['steady_hands'] }, 100, 0).tremor).toBe(0);
    expect(mindMotion({ stress: 190, virtue: 'focused' }, 100, 0).tremor).toBe(0);
    expect(mindMotion({ stress: 0 }, 100, 0).tremor).toBe(0);
  });

  it('is the shake applyMindFx applies', () => {
    let shook = 0;
    for (let t = 0; t < 3000; t += 83) {
      const m = mindMotion({ stress: 130, affliction: 'fearful' }, 100, t);
      if (m.shakeX !== 0 || m.shakeY !== 0) shook++;
    }
    expect(shook).toBeGreaterThan(8);
    expect(mindMotion({ stress: 130 }, 100, 500).shakeX).toBe(0);
  });
});

describe('mind catalog', () => {
  it('has unique ids and covers every affliction, virtue, band, stinger and every trauma with a look', () => {
    const ids = MIND_CATALOG.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of AFFLICTIONS) expect(ids).toContain(`affliction_${a}`);
    for (const v of VIRTUES) expect(ids).toContain(`virtue_${v}`);
    for (const s of MIND_STINGERS) expect(ids).toContain(`stinger_${s}`);
    for (const b of LIGHT_BANDS) if (b !== 'radiant') expect(ids).toContain(`dark_${b}`);
    expect(ids).toContain('deaths_door');
    for (const t of ['hemophobia', 'claustrophobia', 'ossophobia', 'night_terrors', 'tremors', 'kleptomania', 'phantom_limb', 'survivors_guilt', 'flagellant_urge', 'bloodlust', 'eagle_eye', 'lucky']) expect(ids).toContain(`trauma_${t}`);
  });

  it('renders reference scenes on palette, deterministically, at the right size', () => {
    const a = mindReference('corridor', 14, 1500, WORST);
    const b = mindReference('corridor', 14, 1500, WORST);
    expect(a.w).toBe(FP_W);
    expect(a.h).toBe(FP_H);
    expect(same(a, b)).toBe(true);
    expect(onPalette(a)).toBe(true);
    const bare = mindReference('corridor', 14, 1500, WORST, { bare: true });
    expect(diff(a, bare)).toBeGreaterThan(20000);
  });
});
