import { describe, expect, it } from 'vitest';
import { PixelBuffer } from '../../pixel/buffer';
import { INK, PAL, isOnPalette } from '../../pixel/palette';
import { FP_FOCAL, RANK_DIST, RANK_LANE, TEX, type FpDecals, type FpSprite } from '../types';
import { FACING, buildFpMap, project } from '../core';
import { FP_ENEMY_IDS, fpEnemyDistance, fpEnemyHeight, renderFpEnemy, renderFpGib } from '../actors';
import { cathedralTex, flameProp, ossuaryTex, sceneProp, splitFlames } from './assets';
import { swingTime } from './battle';
import { nicheRows, walkCamera } from './corridor';
import { DRESSING_IDS, dressing } from './dressing';
import { Stage, candleLevel, ladderScale, mergeDecals, sconceLevel, stackPlates, wispToLayers } from './kit';

const plain = (): PixelBuffer => new PixelBuffer(TEX, TEX).clear(PAL.stone[5]!);
const map = () =>
  buildFpMap({ rows: ['#######', '#.....#', '#######'], legend: { '#': { wall: { id: 'w', buf: plain() } } }, floor: { id: 'f', buf: plain() }, ceiling: { id: 'c', buf: plain() }, wallHeight: 1.25 });

describe('light bands', () => {
  it('sconces: all burn when radiant / dim, low when shadowy, out in the dark', () => {
    expect(sconceLevel('radiant')).toBe(1);
    expect(sconceLevel('dim')).toBeGreaterThan(sconceLevel('shadowy'));
    expect(sconceLevel('shadowy')).toBeGreaterThan(0);
    expect(sconceLevel('dark')).toBe(0);
    expect(sconceLevel('pitch_black')).toBe(0);
  });

  it('candles: half out when shadowy, only a guttering one in the dark', () => {
    expect([0, 1, 2, 3].map((i) => candleLevel('radiant', i) > 0)).toEqual([true, true, true, true]);
    expect([0, 1, 2, 3].map((i) => candleLevel('shadowy', i) > 0)).toEqual([true, false, true, false]);
    expect(candleLevel('dark', 0)).toBe(0);
    expect(candleLevel('dark', 0, true)).toBeGreaterThan(0);
    expect(candleLevel('pitch_black', 3, true)).toBeLessThan(candleLevel('shadowy', 0));
  });

  it('niches: all lit, every other one, or only the kept one', () => {
    const rows = ['#N#N#N#', '#.....#', '#N#N###'];
    expect(nicheRows(rows, 'radiant')).toEqual(rows);
    expect(nicheRows(rows, 'shadowy').join('')).toBe('#N#n#N##.....##n#N###');
    expect(nicheRows(rows, 'dark', { cx: 3, cy: 0 }).join('')).toBe('#n#N#n##.....##n#n###');
    expect(nicheRows(rows, 'pitch_black').join('')).not.toContain('N');
  });
});

describe('Stage', () => {
  const camera = { x: 1.5, y: 1.5, angle: FACING.e };

  it('sizes a sprite for its distance so it blits 1:1', () => {
    const st = new Stage(map(), camera, 100, 0);
    const b = st.put((ppu) => ({ buf: new PixelBuffer(2, 2).clear(INK), ox: 1, oy: 1, pxPerUnit: ppu }), 4, 1.5);
    expect(st.depth(4, 1.5)).toBeCloseTo(2.5);
    expect(b.sprite.pxPerUnit).toBeCloseTo(FP_FOCAL / 2.5);
  });

  it('a moving camera takes its props off the scale ladder: few scales, each within 6 % of the exact one', () => {
    const rungs = new Set<number>();
    for (let d = 0.6; d < 12; d += 0.01) {
      const exact = FP_FOCAL / d;
      const snapped = ladderScale(exact);
      expect(Math.abs(snapped / exact - 1)).toBeLessThan(0.06);
      rungs.add(Math.round(snapped * 1000));
    }
    expect(rungs.size).toBeLessThan(28);
    const st = new Stage(map(), camera, 100, 0, { snapScales: true });
    expect(st.ppu(4.03, 1.5)).toBe(st.ppu(4.1, 1.5));
    expect(st.ppu(4.03, 1.5)).toBe(ladderScale(FP_FOCAL / 2.53));
    // the sprite keeps its own scale, so the renderer still draws it at the right size
    const b = st.put((ppu) => ({ buf: new PixelBuffer(2, 2).clear(INK), ox: 1, oy: 1, pxPerUnit: ppu }), 4.03, 1.5);
    expect(b.sprite.pxPerUnit).toBe(st.ppu(4.03, 1.5));
  });

  it('shift moves along the camera right axis and toward the camera', () => {
    const st = new Stage(map(), camera, 100, 0);
    expect(st.shift(3, 1.5, 0.2)).toEqual({ x: 3, y: 1.7 });
    expect(st.shift(3, 1.5, 0, 0.5).x).toBeCloseTo(2.5);
  });

  it('stands enemies on the rank spots and anchors their plates on the projected head', () => {
    const st = new Stage(map(), camera, 100, 0);
    for (const rank of [0, 1, 2, 3] as const) {
      const e = st.enemy('skeleton_soldier', rank, 'idle');
      expect(e.x - camera.x).toBeCloseTo(RANK_DIST[rank]);
      expect(e.y - camera.y).toBeCloseTo(RANK_LANE[rank]);
      const head = project(e.x, e.y, e.height, camera)!;
      expect(e.plate.x).toBe(Math.round(head.sx));
      expect(e.plate.y).toBe(Math.round(head.sy) - 5);
      expect(e.at(0).y).toBeGreaterThan(e.at(1).y);
      expect(e.billboard.actor).toBe(true);
    }
    // the size-2 boss stands centred at its own distance
    const boss = st.enemy('vicar_sanguis_beast', 0, 'idle');
    expect(boss.x - camera.x).toBeCloseTo(2);
    expect(boss.y).toBeCloseTo(camera.y);
  });

  it('fixtures follow the light band: flames and a light when radiant, the cold body alone in the dark', () => {
    const lit = new Stage(map(), camera, 100, 0);
    lit.sconce(3.5, 1.1);
    const dark = new Stage(map(), camera, 5, 0);
    dark.sconce(3.5, 1.1);
    expect(lit.sprites.length).toBe(2);
    expect(lit.lights.length).toBe(1);
    expect(dark.sprites.length).toBe(1);
    expect(dark.lights.length).toBe(0);
    // a guttering candle survives
    dark.fixture('candle_cluster', 3, 1.5, 0, { guttering: true });
    expect(dark.lights.length).toBe(1);
  });

  it('no hero light at light 0', () => {
    const a = new Stage(map(), camera, 0, 0);
    a.hero();
    expect(a.lights.length).toBe(0);
    const b = new Stage(map(), camera, 60, 0);
    b.hero();
    expect(b.lights.length).toBe(1);
  });
});

describe('assets', () => {
  it('an Ossuary wall is its feature tile on the base course: 1.25 units from one two-tile texture', () => {
    const t = ossuaryTex();
    for (const stack of [t.wall, t.bones, t.niche, t.nicheDark, t.loculi, t.pillar, t.gate, t.door, t.arch]) {
      expect(stack.length).toBe(1);
      expect(stack[0]!.buf.w).toBe(TEX);
      expect(stack[0]!.buf.h).toBe(TEX * 2);
    }
    // the gate is see-through above a solid course; the lit niche has a flame, the dark one does not
    const gate = t.gate[0]!.buf;
    let holes = 0;
    for (let y = 48; y < 112; y++) for (let x = 0; x < TEX; x++) if (gate.get(x, y) >>> 24 === 0) holes++;
    expect(holes).toBeGreaterThan(500);
    for (let y = 112; y < 128; y++) for (let x = 0; x < TEX; x++) expect(gate.get(x, y) >>> 24).toBe(255);
    expect(t.niche[0]!.emissive?.some((v) => v !== 0)).toBe(true);
    expect(t.nicheDark[0]!.emissive).toBeUndefined();
    expect(t.wallHeight).toBe(1.25);
  });

  it('a Cathedral wall stacks to 3 units and the channel runs east–west', () => {
    const t = cathedralTex();
    const rows = (s: readonly { buf: PixelBuffer }[]): number => s.reduce((n, x) => n + x.buf.h, 0);
    expect(rows(t.window)).toBe(TEX * 3);
    expect(rows(t.apse)).toBe(TEX * 3);
    expect(t.wallHeight).toBe(3);
    // along x the channel's middle row is one material; across it (along y) the row crosses the lips
    const ch = t.channel.buf;
    const mid = new Set<number>();
    for (let x = 0; x < TEX; x++) mid.add(ch.get(x, 32) === ch.get((x + 1) % TEX, 32) ? 1 : 0);
    const across = new Set<number>();
    for (let y = 0; y < TEX; y++) across.add(ch.get(20, y));
    expect(across.size).toBeGreaterThan(3);
  });

  it('splitFlames: the cold body has no emissive pixel left and every flame gives a wick', () => {
    const buf = new PixelBuffer(9, 12);
    const emissive = new Uint8Array(9 * 12);
    buf.fillRect(3, 6, 3, 6, PAL.bone[5]!); // a candle
    for (const [x, y] of [[4, 3], [4, 4], [4, 5]] as const) {
      buf.set(x, y, PAL.gold[6]!);
      emissive[y * 9 + x] = 1;
    }
    buf.set(3, 4, INK); // the flame's outline
    const lit: FpSprite = { buf, ox: 4, oy: 12, pxPerUnit: 100, emissive };
    const cold = splitFlames(lit);
    expect(cold.wicks.length).toBe(1);
    expect(cold.wicks[0]!.right).toBeCloseTo(0.005);
    expect(cold.wicks[0]!.up).toBeCloseTo(0.06);
    expect(cold.wicks[0]!.h).toBeCloseTo(0.03);
    expect(cold.sprite.buf.get(4, 4)).toBe(0);
    expect(cold.sprite.buf.get(3, 4)).toBe(0);
    expect(cold.sprite.buf.get(4, 7)).toBe(PAL.bone[5]!);
    expect(cold.sprite.emissive).toBeUndefined();
    expect(splitFlames(lit)).toBe(cold);
    // the original is untouched
    expect(buf.get(4, 4)).toBe(PAL.gold[6]!);
  });

  it('flame props have wicks, plain props do not; every prop is on-palette with its origin inside', () => {
    expect(flameProp('sconce', 137).wicks.length).toBe(1);
    expect(flameProp('sconce', 137).wicks[0]!.h).toBeGreaterThan(0.11);
    expect(flameProp('candle_cluster', 137).wicks.length).toBeGreaterThan(2);
    expect(flameProp('bone_pile', 137).wicks.length).toBe(0);
    for (const id of DRESSING_IDS) {
      for (const ppu of [229, 76]) {
        const s = dressing(id, ppu, 0, 1);
        expect(s.pxPerUnit).toBe(ppu);
        expect(s.buf.data.every((c) => isOnPalette(c))).toBe(true);
        expect(s.buf.bounds()).toBeDefined();
        if (s.emissive) expect(s.emissive.length).toBe(s.buf.w * s.buf.h);
      }
    }
    expect(sceneProp('pew', 137).buf.w).toBeGreaterThan(100);
  });
});

describe('actors door', () => {
  it('dispatches every enemy id of both biomes', () => {
    expect(FP_ENEMY_IDS).toContain('skeleton_soldier');
    expect(FP_ENEMY_IDS).toContain('vicar_sanguis_beast');
    for (const id of FP_ENEMY_IDS) {
      const s = renderFpEnemy(id, { rank: 2, state: 'idle', tMs: 0 });
      expect(s.pxPerUnit).toBeCloseTo(FP_FOCAL / fpEnemyDistance(id, 2));
      expect(s.buf.h).toBeGreaterThan(8);
      expect(fpEnemyHeight(id)).toBeGreaterThan(0.2);
      expect(renderFpGib(id, 'head', 2, 0).buf.w).toBeGreaterThan(2);
    }
    expect(fpEnemyDistance('vicar_sanguis_beast', 0)).toBe(2);
    expect(fpEnemyDistance('ghoul', 0)).toBe(RANK_DIST[0]);
  });
});

describe('helpers', () => {
  it('stackPlates keeps the plates of ranks standing behind each other apart and under the turn strip', () => {
    const plates = stackPlates([
      { x: 176, y: 60, rank: 0 },
      { x: 214, y: 70, rank: 2 },
      { x: 261, y: 74, rank: 3 },
      { x: 281, y: 64, rank: 1 },
    ]);
    const box = (p: { x: number; y: number; rank: number }) => {
      const [w, h] = [[74, 23], [60, 23], [46, 13], [38, 13]][p.rank]!;
      return { x0: p.x - w! / 2, x1: p.x + w! / 2, y0: p.y - h!, y1: p.y };
    };
    for (const a of plates) {
      expect(box(a).y0).toBeGreaterThanOrEqual(21);
      for (const b of plates) {
        if (a === b) continue;
        const A = box(a);
        const B = box(b);
        expect(A.x0 < B.x1 && A.x1 > B.x0 && A.y0 < B.y1 && A.y1 > B.y0).toBe(false);
      }
    }
  });

  it('mergeDecals lays the live decals over the static ones without touching either', () => {
    const base: FpDecals = { floor: new PixelBuffer(4, 4).clear(0), wall: new Map([['1,1,n', new PixelBuffer(2, 2).clear(PAL.blood[2]!)]]) };
    base.floor!.set(0, 0, PAL.blood[3]!);
    const live: FpDecals = { floor: new PixelBuffer(4, 4).clear(0), wall: new Map([['1,1,n', new PixelBuffer(2, 2)], ['2,2,s', new PixelBuffer(2, 2)]]) };
    live.floor!.set(1, 1, PAL.blood[6]!);
    live.wall!.get('1,1,n')!.set(0, 0, PAL.blood[6]!);
    const into: FpDecals = {};
    const m = mergeDecals(base, live, into);
    expect(m.floor!.get(0, 0)).toBe(PAL.blood[3]!);
    expect(m.floor!.get(1, 1)).toBe(PAL.blood[6]!);
    expect(m.wall!.get('1,1,n')!.get(0, 0)).toBe(PAL.blood[6]!);
    expect(m.wall!.get('1,1,n')!.get(1, 1)).toBe(PAL.blood[2]!);
    expect(m.wall!.get('2,2,s')).toBe(live.wall!.get('2,2,s'));
    expect(base.floor!.get(1, 1)).toBe(0);
    expect(base.wall!.get('1,1,n')!.get(0, 0)).toBe(PAL.blood[2]!);
    // a second merge after the live decal is gone must not keep it
    live.floor!.set(1, 1, 0);
    expect(mergeDecals(base, live, into).floor!.get(1, 1)).toBe(0);
  });

  it('wispToLayers nests three opaque layers of rising threshold', () => {
    const buf = new PixelBuffer(4, 1);
    [10, 40, 100, 160].forEach((a, x) => (buf.data[x] = ((a << 24) | 0x928f8f) >>> 0));
    const layers = wispToLayers({ buf, ox: 2, oy: 0, pxPerUnit: 64 });
    expect(layers.length).toBe(3);
    const count = (s: FpSprite): number => s.buf.data.filter((c) => c >>> 24 === 255).length;
    expect(layers.map((l) => count(l.sprite))).toEqual([3, 2, 1]);
    expect(layers.every((l) => l.alpha > 0 && l.alpha < 0.5)).toBe(true);
  });

  it('the decapitation swing: wind-up, the blow on the strike frame, a hit-stop that holds it, then the rest', () => {
    // the blow lands at clock 300; the clip's strike frame is 200–299 ms
    expect(swingTime(50)).toBeLessThan(0);
    expect(swingTime(100)).toBe(0);
    expect(swingTime(300)).toBe(200);
    for (const clock of [300, 400, 520, 549]) {
      expect(swingTime(clock)).toBeGreaterThanOrEqual(200);
      expect(swingTime(clock)).toBeLessThan(300);
    }
    expect(swingTime(550)).toBe(300);
    let last = -Infinity;
    for (let clock = 0; clock < 2600; clock += 10) {
      expect(swingTime(clock)).toBeGreaterThan(last);
      last = swingTime(clock);
    }
  });

  it('the walk steps one cell forward, in steps, and loops', () => {
    const xs = new Set<number>();
    for (let t = 0; t < 1500; t += 10) xs.add(walkCamera(t).x);
    expect(Math.min(...xs)).toBeCloseTo(1.5);
    expect(Math.max(...xs)).toBeCloseTo(2.5);
    expect(xs.size).toBeLessThanOrEqual(11);
    expect(walkCamera(0)).toEqual(walkCamera(1500));
  });
});
