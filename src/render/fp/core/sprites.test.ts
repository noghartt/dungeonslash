import { describe, expect, it } from 'vitest';
import { PixelBuffer } from '../../pixel/buffer';
import { AMBIENT } from '../../pixel/light';
import { PAL } from '../../pixel/palette';
import { EYE_HEIGHT, FP_FOCAL, FP_H, FP_W, HORIZON_Y, RANK_DIST, RANK_PX_PER_UNIT, TEX, type FpPoint, type FpSprite, type FpTexture } from '../types';
import { FACING, ahead, project } from './camera';
import { FOG } from './fog';
import { NC_BILLBOARD, NC_FLOOR } from './gbuffer';
import { FpRenderer, type FpBillboard, type FpScene } from './index';
import { buildFpMap } from './map';

const flat = (id: string, c: number): FpTexture => ({ id, buf: new PixelBuffer(TEX, TEX).clear(c) });
const bars: FpTexture = (() => {
  const buf = new PixelBuffer(TEX, TEX);
  for (let x = 0; x < TEX; x++) if (x % 8 < 2) buf.vline(x, 0, TEX - 1, PAL.steel[4]!);
  return { id: 'bars', buf };
})();
const WALL = PAL.stone[6]!;
const map = buildFpMap({
  rows: ['##########', '#........#', '#....G...#', '#........#', '##########'],
  legend: { '#': { wall: flat('w', WALL) }, G: { thin: { axis: 'y', wall: bars } } },
  floor: flat('f', PAL.stone[4]!),
  ceiling: flat('c', PAL.stone[3]!),
});
const camera = { x: 1.5, y: 2.5, angle: FACING.e };
const R = new FpRenderer();
const draw = (sprites: FpBillboard[], points: FpPoint[] = []) => {
  const scene: FpScene = { map, camera, sprites, points, lights: [], ambient: AMBIENT.lit, fog: FOG.none, tMs: 0, unlit: true };
  const { stats } = R.render(scene);
  return { g: R.g, stats: { ...stats } };
};

/** A sprite with a distinct colour per quadrant, an emissive pixel and a transparent corner. */
const quad = (w: number, h: number, pxPerUnit: number): FpSprite => {
  const buf = new PixelBuffer(w, h);
  buf.fillRect(0, 0, w / 2, h / 2, PAL.bone[6]!);
  buf.fillRect(w / 2, 0, w / 2, h / 2, PAL.blood[5]!);
  buf.fillRect(0, h / 2, w / 2, h / 2, PAL.teal[5]!);
  buf.fillRect(w / 2, h / 2, w / 2, h / 2, PAL.gold[5]!);
  buf.set(0, 0, 0);
  buf.set(1, 0, PAL.teal[7]!);
  const emissive = new Uint8Array(w * h);
  emissive[1] = 1;
  return { buf, ox: w / 2, oy: h, pxPerUnit, emissive };
};

describe('billboards', () => {
  it('blits a sprite 1:1 at the distance it was authored for, origin on the world point', () => {
    for (let r = 0; r < 4; r++) {
      if (r === 3) continue; // rank 4 stands behind the gate in this map (covered below)
      const sp = quad(40, 60, RANK_PX_PER_UNIT[r]!);
      const p = ahead(camera, RANK_DIST[r]!, 0.1);
      const { g, stats } = draw([{ sprite: sp, x: p.x, y: p.y, actor: true }]);
      expect(stats.spritesDrawn).toBe(1);
      const s = project(p.x, p.y, 0, camera)!;
      const left = Math.round(s.sx - sp.ox);
      const top = Math.round(s.sy - sp.oy);
      expect(top + sp.buf.h).toBe(Math.round(HORIZON_Y + (EYE_HEIGHT * FP_FOCAL) / RANK_DIST[r]!));
      for (let y = 0; y < sp.buf.h; y++) {
        for (let x = 0; x < sp.buf.w; x++) {
          const i = (top + y) * FP_W + left + x;
          if (top + y >= FP_H) continue;
          const c = sp.buf.data[y * sp.buf.w + x]!;
          if (c >>> 24 === 0) {
            expect(g.normal[i]).not.toBe(NC_BILLBOARD);
            continue;
          }
          expect(g.albedo.data[i]).toBe(c);
          expect(g.normal[i]).toBe(NC_BILLBOARD);
          expect(g.depth[i]).toBeCloseTo(RANK_DIST[r]!, 5);
          expect(g.actor[i]).toBe(1);
          expect(g.emissive[i]).toBe(x === 1 && y === 0 ? 1 : 0);
        }
      }
      // nothing outside the sprite's box
      expect(g.normal[(top + 5) * FP_W + left - 1]).not.toBe(NC_BILLBOARD);
      expect(g.normal[(top + 5) * FP_W + left + sp.buf.w]).not.toBe(NC_BILLBOARD);
    }
  });

  it('scales by (focal / depth) / pxPerUnit', () => {
    const sp = quad(20, 30, FP_FOCAL / 3); // authored for depth 3
    const p = ahead(camera, 1.5); // twice as near -> twice as big
    const { g } = draw([{ sprite: sp, x: p.x, y: p.y }]);
    let n = 0;
    for (let i = 0; i < g.normal.length; i++) if (g.normal[i] === NC_BILLBOARD) n++;
    expect(n).toBe(40 * 60 - 4); // the transparent texel is 2 x 2 now
    const feet = Math.round(HORIZON_Y + (EYE_HEIGHT * FP_FOCAL) / 1.5);
    expect(g.albedo.data[(feet - 1) * FP_W + FP_W / 2 - 20]).toBe(PAL.teal[5]!);
    expect(g.albedo.data[(feet - 1) * FP_W + FP_W / 2 + 19]).toBe(PAL.gold[5]!);
    expect(g.albedo.data[(feet - 60) * FP_W + FP_W / 2 + 19]).toBe(PAL.blood[5]!);
  });

  it('mirrors with flipX and marks whole-sprite emissives', () => {
    const sp = quad(40, 60, RANK_PX_PER_UNIT[1]!);
    const p = ahead(camera, RANK_DIST[1]!);
    const { g } = draw([{ sprite: sp, x: p.x, y: p.y, flipX: true, emissive: true }]);
    const feet = Math.round(HORIZON_Y + (EYE_HEIGHT * FP_FOCAL) / RANK_DIST[1]!);
    expect(g.albedo.data[(feet - 1) * FP_W + FP_W / 2 - 20]).toBe(PAL.gold[5]!);
    expect(g.albedo.data[(feet - 1) * FP_W + FP_W / 2 + 19]).toBe(PAL.teal[5]!);
    expect(g.emissive[(feet - 1) * FP_W + FP_W / 2]).toBe(1);
    expect(g.actor[(feet - 1) * FP_W + FP_W / 2]).toBe(0);
  });

  it('sorts back to front whatever the list order', () => {
    const near = quad(40, 60, RANK_PX_PER_UNIT[0]!);
    const far: FpSprite = { buf: new PixelBuffer(80, 80).clear(PAL.violet[5]!), ox: 40, oy: 80, pxPerUnit: RANK_PX_PER_UNIT[1]! };
    const a = ahead(camera, RANK_DIST[0]!);
    const b = ahead(camera, RANK_DIST[1]!);
    for (const list of [
      [{ sprite: near, x: a.x, y: a.y }, { sprite: far, x: b.x, y: b.y }],
      [{ sprite: far, x: b.x, y: b.y }, { sprite: near, x: a.x, y: a.y }],
    ]) {
      const { g, stats } = draw(list);
      expect(stats.spritesDrawn).toBe(2);
      const feetFar = Math.round(HORIZON_Y + (EYE_HEIGHT * FP_FOCAL) / RANK_DIST[1]!);
      const i = (feetFar - 10) * FP_W + FP_W / 2 + 5;
      expect(g.albedo.data[i]).toBe(PAL.blood[5]!); // the near sprite (its upper right quadrant) covers the far one
      expect(g.depth[i]).toBeCloseTo(RANK_DIST[0]!, 5);
      expect(g.albedo.data[(feetFar - 10) * FP_W + FP_W / 2 + 35]).toBe(PAL.violet[5]!);
    }
  });

  it('is clipped per column by closed walls and per pixel by see-through ones', () => {
    const big: FpSprite = { buf: new PixelBuffer(60, 60).clear(PAL.blood[5]!), ox: 30, oy: 60, pxPerUnit: FP_FOCAL / 5 };
    // behind the east wall (x = 9): fully hidden
    expect(draw([{ sprite: big, x: 9.6, y: 2.5 }]).stats.spritesDrawn).toBe(0);
    // behind the gate at x = 5.5: only between the bars
    const { g, stats } = draw([{ sprite: big, x: 6.5, y: 2.5 }]);
    expect(stats.spritesDrawn).toBe(1);
    const y = HORIZON_Y;
    let bar = 0;
    let seen = 0;
    for (let x = FP_W / 2 - 25; x < FP_W / 2 + 25; x++) {
      const i = y * FP_W + x;
      if (g.albedo.data[i] === PAL.steel[4]!) {
        bar++;
        expect(g.depth[i]).toBeCloseTo(4.0, 4);
      } else {
        seen++;
        expect(g.albedo.data[i]).toBe(PAL.blood[5]!);
        expect(g.depth[i]).toBeCloseTo(5.0, 4);
      }
    }
    expect(bar).toBeGreaterThan(8);
    expect(seen).toBeGreaterThan(25);
    // in front of the gate: covers the bars
    const front = draw([{ sprite: big, x: 5.0, y: 2.5 }]).g;
    for (let x = FP_W / 2 - 25; x < FP_W / 2 + 25; x++) expect(front.albedo.data[y * FP_W + x]).toBe(PAL.blood[5]!);
  });

  it('skips sprites behind the camera and survives off-screen ones', () => {
    const sp = quad(40, 60, 100);
    expect(draw([{ sprite: sp, x: 0.5, y: 2.5 }]).stats.spritesDrawn).toBe(0);
    expect(draw([{ sprite: sp, x: 1.6, y: 2.5 }, { sprite: sp, x: 2.5, y: -40 }, { sprite: sp, x: 2, y: 2.5, z: 30 }]).stats.spritesDrawn).toBe(1);
  });

  it('dither drops pixels in a Bayer pattern; alpha blends into the albedo without touching the depth', () => {
    const sp: FpSprite = { buf: new PixelBuffer(40, 40).clear(PAL.bone[7]!), ox: 20, oy: 40, pxPerUnit: RANK_PX_PER_UNIT[1]! };
    const p = ahead(camera, RANK_DIST[1]!);
    const count = (g: typeof R.g) => g.normal.reduce((n, v) => n + (v === NC_BILLBOARD ? 1 : 0), 0);
    expect(count(draw([{ sprite: sp, x: p.x, y: p.y, dither: 0.5 }]).g)).toBe(800);
    expect(count(draw([{ sprite: sp, x: p.x, y: p.y, dither: 0.25 }]).g)).toBe(400);
    const { g } = draw([{ sprite: sp, x: p.x, y: p.y, z: 0.1, alpha: 0.5 }]);
    expect(count(g)).toBe(0);
    const feet = Math.round(HORIZON_Y + ((EYE_HEIGHT - 0.1) * FP_FOCAL) / RANK_DIST[1]!);
    const c = g.albedo.data[(feet - 5) * FP_W + FP_W / 2]!;
    expect(c).not.toBe(PAL.bone[7]!);
    expect(c & 255).toBeGreaterThan(WALL & 255); // lighter than the wall behind, darker than the sprite
    expect(c & 255).toBeLessThan(PAL.bone[7]! & 255);
  });
});

describe('points', () => {
  it('draws a z-buffered square of size / depth pixels', () => {
    const p = ahead(camera, 2);
    const { g, stats } = draw([], [{ x: p.x, y: p.y, z: 0.5, color: PAL.blood[6]!, size: 8, emissive: true }]);
    expect(stats.pointsDrawn).toBe(1);
    let n = 0;
    for (let i = 0; i < g.normal.length; i++) {
      if (g.albedo.data[i] !== PAL.blood[6]!) continue;
      n++;
      expect(g.emissive[i]).toBe(1);
      expect(g.depth[i]).toBeCloseTo(2, 5);
    }
    expect(n).toBe(16); // 8 / 2 = 4 px square
    expect(g.albedo.data[HORIZON_Y * FP_W + FP_W / 2]).toBe(PAL.blood[6]!);
  });

  it('never shrinks below one pixel and hides behind walls and nearer billboards', () => {
    const far = ahead(camera, 3.4);
    const one = draw([], [{ x: far.x, y: far.y, z: 0.5, color: PAL.gold[6]!, size: 1 }]).g;
    expect(one.albedo.data.filter((c) => c === PAL.gold[6]!).length).toBe(1);
    // behind the east wall
    expect(draw([], [{ x: 9.5, y: 2.2, z: 0.5, color: PAL.gold[6]! }]).g.albedo.data.includes(PAL.gold[6]!)).toBe(false);
    // behind a billboard
    const sp: FpSprite = { buf: new PixelBuffer(40, 120).clear(PAL.bone[5]!), ox: 20, oy: 120, pxPerUnit: RANK_PX_PER_UNIT[0]! };
    const a = ahead(camera, RANK_DIST[0]!);
    const hidden = draw([{ sprite: sp, x: a.x, y: a.y }], [{ x: far.x, y: far.y, z: 0.3, color: PAL.gold[6]! }]).g;
    expect(hidden.albedo.data.includes(PAL.gold[6]!)).toBe(false);
    const shown = draw([{ sprite: sp, x: a.x, y: a.y }], [{ x: a.x - 0.2, y: a.y, z: 0.3, color: PAL.gold[6]! }]).g;
    expect(shown.albedo.data.includes(PAL.gold[6]!)).toBe(true);
  });

  it('draws a 1 px streak back along the velocity', () => {
    const p = ahead(camera, 2);
    const { g } = draw([], [{ x: p.x, y: p.y, z: 0.5, color: PAL.blood[6]!, size: 2, streak: [0, 0.2, 0] }]);
    const y = HORIZON_Y;
    const head = FP_W / 2;
    const tail = Math.floor(FP_W / 2 - (0.2 * FP_FOCAL) / 2);
    for (let x = tail; x <= head; x++) expect(g.albedo.data[y * FP_W + x]).toBe(PAL.blood[6]!);
    expect(g.albedo.data[y * FP_W + tail - 1]).not.toBe(PAL.blood[6]!);
    expect(g.albedo.data[(y + 2) * FP_W + tail + 5]).not.toBe(PAL.blood[6]!);
    expect(g.normal[(y + 70) * FP_W + head]).toBe(NC_FLOOR);
  });

  it('draws points in array order: at equal depth the later point wins (a droplet head over its own trail)', () => {
    // the fx layer emits a droplet as two points at the same spot: a dark size-1 point carrying the streak, then
    // the wet head
    const p = ahead(camera, 2);
    const trail = PAL.blood[2]!;
    const head = PAL.blood[6]!;
    const { g } = draw([], [
      { x: p.x, y: p.y, z: 0.5, color: trail, size: 1, streak: [0, 0.2, 0] },
      { x: p.x, y: p.y, z: 0.5, color: head, size: 8 },
    ]);
    // the whole 4 px head is the head's colour, the trail shows only outside it
    expect(g.albedo.data.filter((c) => c === head).length).toBe(16);
    expect(g.albedo.data[HORIZON_Y * FP_W + FP_W / 2]).toBe(head);
    expect(g.albedo.data[HORIZON_Y * FP_W + FP_W / 2 - 10]).toBe(trail);
    // the other way round the trail is drawn over the head
    const back = draw([], [
      { x: p.x, y: p.y, z: 0.5, color: head, size: 8 },
      { x: p.x, y: p.y, z: 0.5, color: trail, size: 1, streak: [0, 0.2, 0] },
    ]).g;
    expect(back.albedo.data[HORIZON_Y * FP_W + FP_W / 2]).toBe(trail);
    // a point exactly at a billboard's depth lands on it (blood on the enemy it came from), a farther one does not
    const sp: FpSprite = { buf: new PixelBuffer(40, 120).clear(PAL.bone[5]!), ox: 20, oy: 120, pxPerUnit: RANK_PX_PER_UNIT[0]! };
    const a = ahead(camera, RANK_DIST[0]!);
    expect(draw([{ sprite: sp, x: a.x, y: a.y }], [{ x: a.x, y: a.y, z: 0.3, color: head }]).g.albedo.data.includes(head)).toBe(true);
    expect(draw([{ sprite: sp, x: a.x, y: a.y }], [{ x: a.x + 0.01, y: a.y, z: 0.3, color: head }]).g.albedo.data.includes(head)).toBe(false);
  });
});
