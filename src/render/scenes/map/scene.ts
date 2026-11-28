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
import type { Scene, SceneContext } from '../../stage';
import { drawChart, scrollRoller, PARCH_PAD } from './draw';
import { glyph, heroMark, nodeRadius } from './glyphs';
import { CHART, layoutChart } from './model';
import type { Chart } from './model';
import { MAP_VIEW, mapView } from './view';

const W = 640;
const H = 360;
const FRAME_MS = 100;
const B = PAL.bone;
const R = PAL.rust;
const G = PAL.gold;
const S = PAL.stone;

/** Candles on the desk: base x, base y, height. */
const CANDLES: [number, number, number][] = [
  [118, 312, 26],
  [132, 318, 16],
  [516, 300, 30],
  [530, 316, 18],
  [104, 120, 14],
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
  g.fillEllipse(70, 64, 30, 24, B[3]!);
  g.fillEllipse(70, 60, 26, 20, B[4]!);
  g.fillCircle(62, 63, 4, INK);
  g.fillCircle(78, 63, 4, INK);
  g.fillRect(66, 72, 9, 5, B[3]!);
  for (let i = 0; i < 4; i++) g.vline(67 + i * 2, 72, 76, INK);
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

  enter(_ctx: SceneContext): void {
    this.t = 0;
    this.lastFrame = -1;
    this.albedo = desk().albedo;
    this.roller = scrollRoller(CHART.w + PARCH_PAD * 2);
    this.lm = new LightMap(W, H, { ambient: [0.16, 0.13, 0.2], steps: 7, edge: 0.35, vignette: 0.55 }).setStatic([
      // a broad warm wash over the parchment: the chart must always read
      { x: 320, y: 190, radius: 250, color: LIGHT.candle, squash: 1.25, intensity: 0.95, falloff: 1.0 },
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
    const key = `${step}|${view.scroll}|${run?.id ?? ''}`;
    if (!this.frame || key !== this.presentedKey) {
      this.frame = this.compose(run, view.scroll, view.hover);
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
    const buf = drawChart(chart, { seed: run.seed, title: bossNode ? creatureLabel(bossForDepth(run.dungeon, run.depth)).toUpperCase() : '' });
    this.chart = { key, chart, buf };
    return this.chart;
  }

  private compose(run: RunState | null, scroll: number, hover: string | null): PixelBuffer {
    const g = (this.albedo as PixelBuffer).clone();
    const emissive = new Uint8Array(W * H);
    const t = this.t;
    const lights: Light[] = CANDLES.map(([x, y, h], i) => ({
      x,
      y: y - h - 4,
      radius: 120 + h * 2,
      color: LIGHT.candle,
      flicker: 0.18,
      seed: 5 + i,
      intensity: 0.8,
    }));
    if (run) {
      const { chart, buf } = this.chartFor(run);
      const top = MAP_VIEW.top;
      const viewH = MAP_VIEW.h;
      // the scroll's shadow on the desk, then the visible window of the chart
      for (let y = top + 3; y < top + viewH + 3; y++) for (let x = MAP_VIEW.x + 4; x < MAP_VIEW.x + buf.w + 4; x++) if (bayer4(x, y) < 0.75) g.set(x, y, R[0]!);
      const part = buf.crop(0, scroll, buf.w, Math.min(viewH, buf.h - scroll));
      g.blit(part, MAP_VIEW.x, top);
      // animated marks: rings around the rooms you may enter, the hero over the current room
      const pulse = Math.floor(t / 300) % 3;
      for (const n of chart.nodes) {
        const sy = n.y - scroll + top;
        if (sy < top - 20 || sy > top + viewH + 20) continue;
        const sx = n.x + MAP_VIEW.chartX;
        const r = nodeRadius(n.node.type === 'boss' ? 'boss' : n.node.type);
        if (n.state === 'reachable') {
          const rr = r + 2 + pulse;
          const col = n.id === hover ? PAL.blood[5]! : PAL.blood[3]!;
          for (let i = 0; i < 48; i++) {
            if (i % 3 === 2) continue;
            const a = (i / 48) * Math.PI * 2 + t / 900;
            const px = Math.round(sx + Math.cos(a) * rr);
            const py = Math.round(sy + Math.sin(a) * rr);
            if (py >= top && py < top + viewH) g.set(px, py, col);
          }
        }
        if (n.state === 'current') {
          const mark = heroMark();
          const bob = Math.floor(t / 600) % 2;
          const mx = sx - Math.floor(mark.w / 2) + r + 2;
          const my = sy - mark.h - r + 6 - bob;
          if (my >= top) {
            blitEmissive(g, emissive, mark, mx, my, [G[5]!]);
            lights.push({ x: mx + 8, y: my + 5, radius: 40, color: LIGHT.lantern, flicker: 0.12, seed: 9, intensity: 0.7 });
          }
        }
      }
      // the goal stays in sight: when the boss row is scrolled off, its sigil is pinned above the bottom roller
      const boss = chart.byId.get(run.map.bossId);
      if (boss && boss.y - scroll > viewH - 8) {
        const sig = glyph('boss', 'known');
        const bx = MAP_VIEW.chartX + boss.x - Math.floor(sig.w / 2);
        const by = top + viewH - sig.h - 4;
        for (let y = by - 3; y < by + sig.h + 2; y++) for (let x = bx - 3; x < bx + sig.w + 3; x++) if (bayer4(x, y) < 0.6) g.set(x, y, B[4]!);
        g.blit(sig, bx, by);
      }
      const roller = this.roller as PixelBuffer;
      g.blit(roller, MAP_VIEW.x - 8, top - 7);
      g.blit(roller, MAP_VIEW.x - 8, top + viewH - 2);
      // the parchment beyond the view curls under the rollers: a hint that it goes on
      if (scroll > 0) this.arrow(g, top + 4, -1);
      if (scroll + viewH < buf.h) this.arrow(g, top + viewH - 6, 1);
    }
    const lm = this.lm as LightMap;
    lm.render(lights, t);
    lm.apply(g, emissive);
    CANDLES.forEach(([x, y, h], i) => flame(g, x, y - h - 3, t, i));
    // a few motes of dust drifting in the candle light
    for (let i = 0; i < 18; i++) {
      const mx = Math.round((noise3(i, 1, 3) * W + t * 0.004 * (1 + (i % 3))) % W);
      const my = Math.round((noise3(i, 2, 3) * H - t * 0.006 * (1 + (i % 2)) + H * 10) % H);
      const [r] = lm.at(mx, my);
      if (r > 0.7) g.set(mx, my, B[5]!);
    }
    return quantize(g);
  }

  /** A small ink chevron telling there is more of the map above / below. */
  private arrow(g: PixelBuffer, y: number, dir: -1 | 1): void {
    const cx = MAP_VIEW.chartX + 150;
    for (let i = 0; i < 4; i++) {
      const yy = y + (dir < 0 ? i : -i);
      g.hline(cx - 3 + i, cx + 3 - i, yy, S[2]!);
    }
  }
}
