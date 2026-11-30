/**
 * The level-map scene: a candle-lit desk in the dark with the level's chart unrolled on it. Reads the run from the
 * store, never changes it. The static chart is rebuilt only when the map, the position or the moves change; the
 * frame is recomposed at ~10 fps (pulsing rings, the hero's flame, candle flicker) and presented in between.
 */
import { gameStore } from '../../../app/store';
import { bossForDepth } from '../../../data/dungeons';
import { availableMoves, creatureName as creatureLabel } from '../../../sim/dungeon';
import type { RunState } from '../../../sim/types';
import { PixelBuffer } from '../../pixel/buffer';
import { putBuffer } from '../../pixel/canvas';
import { bayer4 } from '../../pixel/dither';
import { LIGHT, LightMap, blitEmissive } from '../../pixel/light';
import type { Light } from '../../pixel/light';
import { INK, PAL } from '../../pixel/palette';
import { quantize } from '../../pixel/post';
import { fbm2, noise3 } from '../../pixel/prng';
import { mapArtV2, type MapArtV2 } from '../../env/v2/scenes';
import type { Scene, SceneContext } from '../../stage';
import { drawChart, scrollRoller } from './draw';
import { heroMark } from './glyphs';
import { MAP_RECT, layoutChart } from './model';
import type { Chart } from './model';
import { mapView } from './view';

const W = 640;
const H = 360;
const FRAME_MS = 100;
const B = PAL.bone;
const R = PAL.rust;
const G = PAL.gold;
const S = PAL.stone;

/** Candles on the desk: base x, base y, height. */
const CANDLES: [number, number, number][] = [
  [282, 326, 26],
  [296, 334, 16],
  [366, 330, 20],
];

function desk(): { albedo: PixelBuffer; emissive: Uint8Array } {
  const g = new PixelBuffer(W, H);
  // dark planks running left-right with grain; the desk sits in a crypt, the far edge falls into black
  for (let y = 0; y < H; y++) {
    const plank = Math.floor((y + 3) / 23);
    const seam = (y + 3) % 23 === 0;
    for (let x = 0; x < W; x++) {
      if (seam) {
        g.set(x, y, INK);
        continue;
      }
      const grain = fbm2(x / 70 + plank * 3.1, y / 3.5, 5 + plank);
      const knot = noise3(Math.floor(x / 9), plank, 77) < 0.015;
      let c = grain < 0.38 ? R[1]! : grain < 0.6 ? R[2]! : R[3]!;
      if (knot) c = R[1]!;
      g.set(x, y, c);
    }
  }
  // a skull paperweight top-left and old wax drips
  const [sx, sy] = [330, 316];
  g.fillEllipse(sx - 15, sy - 12, 30, 24, B[3]!);
  g.fillEllipse(sx - 13, sy - 14, 26, 20, B[4]!);
  g.fillCircle(sx - 8, sy - 1, 4, INK);
  g.fillCircle(sx + 8, sy - 1, 4, INK);
  g.fillRect(sx - 4, sy + 8, 9, 5, B[3]!);
  for (let i = 0; i < 4; i++) g.vline(sx - 3 + i * 2, sy + 8, sy + 12, INK);
  // candles (bone wax) with puddles
  const emissive = new Uint8Array(W * H);
  for (const [x, y, h] of CANDLES) {
    g.fillEllipse(x, y + 1, 18, 6, B[3]!);
    g.fillRect(x - 3, y - h, 7, h, B[5]!);
    g.vline(x - 3, y - h, y - 1, B[4]!);
    g.vline(x + 3, y - h, y - 1, B[3]!);
    g.hline(x - 3, x + 3, y - h, B[6]!);
    g.vline(x, y - h - 3, y - h - 1, INK);
    g.vline(x + 1, y - h + 1, y - h + 5, B[6]!);
  }
  return { albedo: g, emissive };
}

function flame(g: PixelBuffer, x: number, y: number, t: number, seed: number): void {
  const f = Math.floor(t / 110 + seed * 3) % 4;
  const sway = f === 1 ? 1 : f === 3 ? -1 : 0;
  g.set(x + sway, y - 7, G[4]!);
  g.vline(x + sway, y - 6, y - 5, G[5]!);
  g.vline(x, y - 4, y - 1, G[6]!);
  g.vline(x - 1, y - 3, y - 1, G[5]!);
  g.vline(x + 1, y - 3, y - 1, G[4]!);
  g.set(x, y - 2, G[7]!);
}

export class MapScene implements Scene {
  private t = 0;
  private lastFrame = -1;
  private albedo: PixelBuffer | null = null;
  private lm: LightMap | null = null;
  private frame: PixelBuffer | null = null;
  private chart: { key: string; chart: Chart; buf: PixelBuffer } | null = null;
  private roller: PixelBuffer | null = null;
  private presentedKey = '';
  /** assets v2 (ADR 0036): the painted desk and vellum the last frame was composed with (null: the procedural desk) */
  private painted: MapArtV2 | null = null;

  enter(_ctx: SceneContext): void {
    this.t = 0;
    this.lastFrame = -1;
    this.albedo = desk().albedo;
    this.roller = scrollRoller(MAP_RECT.h - 4);
    this.lm = new LightMap(W, H, { ambient: [0.16, 0.13, 0.2], steps: 7, edge: 0.35, vignette: 0.3 }).setStatic([
      // a broad warm wash over the whole parchment, end to end: the chart must always read
      { x: 320, y: 140, radius: 340, color: LIGHT.candle, squash: 0.6, intensity: 0.85, falloff: 1.0 },
      { x: 110, y: 140, radius: 200, color: LIGHT.candle, squash: 0.9, intensity: 0.45, falloff: 1.0 },
      { x: 530, y: 140, radius: 200, color: LIGHT.candle, squash: 0.9, intensity: 0.45, falloff: 1.0 },
    ]);
  }

  exit(): void {
    this.albedo = null;
    this.frame = null;
    this.lm = null;
    this.chart = null;
  }

  update(dtMs: number): void {
    this.t += dtMs;
  }

  render(ctx: CanvasRenderingContext2D): void {
    const step = Math.floor(this.t / FRAME_MS);
    const view = mapView.peek();
    const run = gameStore.get().run;
    // the painted desk of the v2 pack when it is there (it may arrive, or the art set change, while the map is up)
    const painted = mapArtV2(MAP_RECT.w, MAP_RECT.h) ?? null;
    if (painted !== this.painted) {
      this.painted = painted;
      this.chart = null;
      this.frame = null;
    }
    const key = `${step}|${view.hover ?? ''}|${run?.id ?? ''}`;
    if (!this.frame || key !== this.presentedKey) {
      this.frame = this.compose(run, view.hover);
      this.presentedKey = key;
    }
    putBuffer(ctx, this.frame);
  }

  private chartFor(run: RunState): { chart: Chart; buf: PixelBuffer } {
    const moves = run.status === 'map' ? availableMoves(run.map, run.position) : [];
    const key = `${run.id}|${run.depth}|${run.position}|${moves.join(',')}|${run.map.nodes.map((n) => `${n.revealed ? 1 : 0}${n.visited ? 1 : 0}`).join('')}`;
    if (this.chart?.key === key) return this.chart;
    const chart = layoutChart(run.map, run.position, moves);
    const bossNode = run.map.nodes.find((n) => n.id === run.map.bossId);
    const buf = drawChart(chart, { seed: run.seed, title: bossNode ? creatureLabel(bossForDepth(run.dungeon, run.depth)).toUpperCase() : '', ...(this.painted?.vellum ? { paper: this.painted.vellum } : {}) });
    this.chart = { key, chart, buf };
    return this.chart;
  }

  private compose(run: RunState | null, hover: string | null): PixelBuffer {
    const painted = this.painted;
    const g = (painted ? painted.desk : (this.albedo as PixelBuffer)).clone();
    const emissive = new Uint8Array(W * H);
    const t = this.t;
    // wick tips: the painted candles of the v2 desk, or the drawn ones
    const wicks: readonly (readonly [number, number])[] = painted ? painted.candles : CANDLES.map(([x, y, h]) => [x, y - h - 3] as const);
    const lights: Light[] = wicks.map(([x, y], i) => ({
      x,
      y: y - 1,
      radius: painted ? 150 : 120 + CANDLES[i]![2] * 2,
      color: LIGHT.candle,
      flicker: 0.18,
      seed: 5 + i,
      intensity: 0.8,
    }));
    if (run) {
      const { chart, buf } = this.chartFor(run);
      const R0 = MAP_RECT;
      if (painted?.vellum) {
        // a painted sheet lies flat with ragged, burnt ends: its shadow follows its own outline, and it has no rods
        const sheet = painted.vellum;
        for (let y = 0; y < R0.h; y++) for (let x = 0; x < R0.w; x++) if (sheet.data[y * sheet.w + x]! >>> 24 !== 0 && bayer4(x, y) < 0.75) g.set(R0.x + x + 4, R0.y + y + 3, R[0]!);
        g.blit(buf, R0.x, R0.y);
      } else {
        // the parchment's shadow on the desk, the chart, the rolled ends left and right
        for (let y = R0.y + 3; y < R0.y + R0.h + 3; y++) for (let x = R0.x + 4; x < R0.x + R0.w + 4; x++) if (bayer4(x, y) < 0.75) g.set(x, y, R[0]!);
        g.blit(buf, R0.x, R0.y);
        const roller = this.roller as PixelBuffer;
        g.blit(roller, R0.x - 5, R0.y - 6);
        g.blit(roller, R0.x + R0.w - 4, R0.y - 6);
      }
      // animated marks: rings around the rooms you may enter, the hero over the current room
      const pulse = Math.floor(t / 300) % 3;
      for (const n of chart.nodes) {
        if (n.state === 'reachable') {
          const rr = n.r + 2 + pulse;
          const col = n.id === hover ? PAL.blood[5]! : PAL.blood[3]!;
          for (let i = 0; i < 48; i++) {
            if (i % 3 === 2) continue;
            const a = (i / 48) * Math.PI * 2 + t / 900;
            g.set(Math.round(n.x + Math.cos(a) * rr), Math.round(n.y + Math.sin(a) * rr), col);
          }
        } else if (n.id === hover) {
          for (let i = 0; i < 40; i++) {
            const a = (i / 40) * Math.PI * 2;
            if (i % 2) g.set(Math.round(n.x + Math.cos(a) * (n.r + 2)), Math.round(n.y + Math.sin(a) * (n.r + 2)), R[2]!);
          }
        }
        if (n.state === 'current') {
          const mark = heroMark();
          const bob = Math.floor(t / 600) % 2;
          const mx = n.x - Math.floor(mark.w / 2) + n.r;
          const my = n.y - mark.h - n.r + 6 - bob;
          blitEmissive(g, emissive, mark, mx, my, [G[5]!]);
          lights.push({ x: mx + 8, y: my + 5, radius: 40, color: LIGHT.lantern, flicker: 0.12, seed: 9, intensity: 0.7 });
        }
      }
    }
    const lm = this.lm as LightMap;
    lm.render(lights, t);
    lm.apply(g, emissive);
    wicks.forEach(([x, y], i) => flame(g, x, y, t, i));
    // a few motes of dust drifting in the candle light
    for (let i = 0; i < 18; i++) {
      const mx = Math.round((noise3(i, 1, 3) * W + t * 0.004 * (1 + (i % 3))) % W);
      const my = Math.round((noise3(i, 2, 3) * H - t * 0.006 * (1 + (i % 2)) + H * 10) % H);
      const [r] = lm.at(mx, my);
      if (r > 0.7) g.set(mx, my, B[5]!);
    }
    return quantize(g);
  }


}
