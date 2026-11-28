import { PixelBuffer } from '../pixel/buffer';
import { gibFlight, poolDecal, splatDecal, drawWallDrips, drawSmear } from '../pixel/styleframe/gore';
import { swapRamp } from '../pixel/post';
import { ramp } from '../pixel/palette';
import type { GoreLevel } from '../../data/ids';
export type Fluid = 'fresh' | 'undead' | 'void' | 'bile' | 'ghost' | 'ichor' | 'none';
export type Mark = 'pool' | 'splat' | 'wall' | 'streak' | 'footprint';
export interface PartImage {
  buf: PixelBuffer;
  pivot: readonly [number, number];
  blood?: Fluid;
  from?: readonly [number, number];
}
export { gibFlight };
export const fluidRamp = (f: Fluid): 'violet' | 'sick' | 'teal' | 'blood' =>
  f === 'void' || f === 'ichor' ? 'violet' : f === 'bile' ? 'sick' : f === 'ghost' ? 'teal' : 'blood';
interface Stamp {
  x: number;
  y: number;
  im: PixelBuffer;
  growth: PixelBuffer[];
  age: number;
  wall: boolean;
}
export interface DecalMasks {
  floorMask: Uint8Array;
  wallMask: Uint8Array;
}
/** Persistent albedo plane. Memory is capped by viewport pixels + a small list of still-growing pools.
 * Only occupied row spans are composited, independent of how long the fight has run. */
export class Decals {
  private live: Stamp[] = [];
  private plane: PixelBuffer;
  private left: Int32Array;
  private right: Int32Array;
  private minY: number;
  private maxY = -1;
  count = 0;
  get growing() {
    return this.live.length;
  }
  constructor(
    readonly cap = 32,
    readonly masks?: DecalMasks,
    w = 640,
    h = 360,
  ) {
    this.plane = new PixelBuffer(w, h);
    this.left = new Int32Array(h).fill(w);
    this.right = new Int32Array(h).fill(-1);
    this.minY = h;
    if (masks && (masks.floorMask.length !== w * h || masks.wallMask.length !== w * h))
      throw new Error('decal masks must match the viewport');
  }
  private bake(x: number, y: number, b: PixelBuffer, wall: boolean) {
    const g = this.plane,
      u = Math.round(x - b.w / 2),
      v = Math.round(y - b.h / 2),
      mask = wall ? this.masks?.wallMask : this.masks?.floorMask;
    for (let j = Math.max(0, -v); j < Math.min(b.h, g.h - v); j++)
      for (let i = Math.max(0, -u); i < Math.min(b.w, g.w - u); i++) {
        const c = b.data[j * b.w + i]!,
          py = v + j,
          px = u + i,
          k = py * g.w + px;
        if (!c || (mask && !mask[k])) continue;
        g.data[k] = c;
        this.left[py] = Math.min(this.left[py]!, px);
        this.right[py] = Math.max(this.right[py]!, px);
        this.minY = Math.min(py, this.minY);
        this.maxY = Math.max(py, this.maxY);
      }
  }
  stamp(x: number, y: number, im: PixelBuffer, growth?: PixelBuffer[], wall = false) {
    this.count++;
    this.bake(x, y, growth?.[0] ?? im, wall);
    if (!growth) return;
    if (this.live.length >= this.cap) {
      const old = this.live.shift()!;
      this.bake(old.x, old.y, old.im, old.wall);
    }
    this.live.push({ x, y, im, growth, age: 0, wall });
  }
  mark(type: Mark, x: number, y: number, seed: number, f: Fluid, level: GoreLevel, dir: number) {
    if (level === 'off' || f === 'none') return;
    const k = f === 'undead' ? 'undead' : 'fresh';
    const tint = (b: PixelBuffer) => (fluidRamp(f) === 'blood' ? b : swapRamp(b, 'blood', fluidRamp(f)));
    const make = (s: number) => tint(poolDecal(seed, Math.round(s * 65), Math.round(s * 17), k));
    let im: PixelBuffer;
    switch (type) {
      case 'pool':
        this.stamp(
          x,
          y,
          make(level === 'full' ? 1 : 0.55),
          level === 'full' ? [make(0.35), make(0.55), make(0.78)] : undefined,
        );
        return;
      case 'splat':
        im = splatDecal(seed, level === 'full' ? 13 : 7, { kind: k, dir });
        break;
      case 'wall':
        im = new PixelBuffer(24, 30);
        drawWallDrips(im, 11, 7, seed, k);
        break;
      case 'streak':
        im = new PixelBuffer(74, 14);
        drawSmear(
          im,
          [
            [4, 7],
            [25, 4],
            [41, 7],
            [69, 9],
          ],
          5,
          seed,
          k,
        );
        if (Math.cos(dir) < 0) im = new PixelBuffer(im.w, im.h).blit(im, 0, 0, { flipX: true });
        break;
      case 'footprint':
        im = new PixelBuffer(11, 7);
        im.fillEllipse(1, 1, 6, 3, ramp('blood', k === 'fresh' ? 4 : 2));
        im.hline(7, 9, 4, ramp('blood', 3));
        break;
    }
    this.stamp(x, y, tint(im), undefined, type === 'wall');
  }
  update(dt: number) {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const s = this.live[i]!,
        old = Math.floor(s.age / 300);
      s.age += dt;
      const stage = Math.floor(s.age / 300);
      if (stage !== old) this.bake(s.x, s.y, s.growth[stage] ?? s.im, s.wall);
      if (stage >= s.growth.length) this.live.splice(i, 1);
    }
  }
  draw(g: PixelBuffer) {
    for (let y = this.minY; y <= Math.min(g.h - 1, this.maxY); y++) {
      const hi = Math.min(this.right[y]!, g.w - 1),
        src = y * this.plane.w,
        dst = y * g.w;
      for (let x = this.left[y]!; x <= hi; x++) {
        const c = this.plane.data[src + x]!;
        if (c) g.data[dst + x] = c;
      }
    }
  }
}
