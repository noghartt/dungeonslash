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
  growth?: PixelBuffer[];
  age: number;
  wall: boolean;
}
export interface DecalMasks {
  floorMask: Uint8Array;
  wallMask: Uint8Array;
}
/** Ring of bounded stamps; old marks retire individually (never erase the entire floor). */
export class Decals {
  private slots: Stamp[] = [];
  private next = 0;
  constructor(
    readonly cap = 256,
    readonly masks?: DecalMasks,
  ) {}
  get count() {
    return this.slots.length;
  }
  stamp(x: number, y: number, im: PixelBuffer, growth?: PixelBuffer[], wall = false) {
    const slot = this.slots[this.next];
    if (slot) {
      slot.x = x;
      slot.y = y;
      slot.im = im;
      slot.growth = growth;
      slot.age = 0;
      slot.wall = wall;
    } else this.slots[this.next] = { x, y, im, growth, age: 0, wall };
    this.next = (this.next + 1) % this.cap;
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
    for (const s of this.slots)
      if (s.growth) {
        s.age += dt;
        if (s.age >= 900) s.growth = undefined;
      }
  }
  draw(g: PixelBuffer) {
    for (let i = 0; i < this.slots.length; i++) {
      let s = this.slots[(i + this.next) % this.slots.length]!;
      let b = s.growth?.[Math.floor(s.age / 300)] ?? s.im;
      const left = Math.round(s.x - b.w / 2),
        top = Math.round(s.y - b.h / 2);
      if (!this.masks) {
        g.blit(b, left, top);
        continue;
      }
      const mask = s.wall ? this.masks.wallMask : this.masks.floorMask;
      for (let j = 0; j < b.h; j++)
        for (let k = 0; k < b.w; k++) {
          const u = left + k,
            v = top + j,
            c = b.data[j * b.w + k]!;
          if (c && u >= 0 && u < g.w && v >= 0 && v < g.h && mask[v * g.w + u]) g.data[v * g.w + u] = c;
        }
    }
  }
}
