// Builder context shared by the biome generators: the canvas being painted, the masks, fixtures and hooks that
// become a RoomArt.

import { PixelBuffer } from '../pixel/buffer';
import type { Light, LightMap, RGB } from '../pixel/light';
import { PAL } from '../pixel/palette';
import { prng, type Prng } from '../pixel/prng';
import type { FogSpec, RimFn, Shaft } from './draw';
import { defaultAnchors, type Anchors, type Fixture, type FixtureKind, type ResolvedSpec, type RoomArt } from './room';
import { ROOM_H, ROOM_W, STAGE } from './stage';

export class Build {
  readonly g = new PixelBuffer(ROOM_W, ROOM_H);
  readonly emissive = new Uint8Array(ROOM_W * ROOM_H);
  readonly floorMask = new Uint8Array(ROOM_W * ROOM_H);
  readonly wallMask = new Uint8Array(ROOM_W * ROOM_H);
  readonly fixtures: Fixture[] = [];
  readonly windows: Light[] = [];
  readonly shafts: Shaft[] = [];
  readonly animated: ((g: PixelBuffer, t: number) => void)[] = [];
  readonly glow: ((g: PixelBuffer, lm: LightMap, t: number) => void)[] = [];
  readonly front: ((g: PixelBuffer, rim: RimFn, t: number) => void)[] = [];
  readonly rng: Prng;
  anchors: Anchors = defaultAnchors();
  fog: FogSpec = { color: PAL.stone[9]!, back: 1, front: 1, maxAlpha: 0.55 };
  ambient: { crypt: RGB; pitch: RGB } = { crypt: [0.11, 0.1, 0.17], pitch: [0.05, 0.045, 0.09] };
  fill: RGB = [0.72, 0.6, 0.52];
  rimRamp: 'rust' | 'blood' = 'rust';
  /** wall x-ranges taken by tall things (pillars, windows): keeps sconces and banners apart */
  readonly taken: [number, number][] = [];

  constructor(readonly spec: ResolvedSpec, label: string) {
    this.rng = prng(`${label}|${spec.dungeon}|${spec.roomType}|${spec.variant}|${spec.seed}|${spec.boss ?? ''}`);
  }

  /** Independent seeded stream for one feature (stable when other features change). */
  fork(label: string): Prng {
    return this.rng.fork(label);
  }

  fixture(kind: FixtureKind, x: number, y: number, size = 1, at?: Fixture['at']): void {
    this.fixtures.push({ kind, x: Math.round(x), y: Math.round(y), size, seed: this.fixtures.length * 7 + 1, at });
  }

  /** Mark the pixels of a disc / rect as emissive (stained glass, ghost bowls). */
  emissiveDisc(cx: number, cy: number, r: number): void {
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(ROOM_H - 1, cy + r); y++) {
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(ROOM_W - 1, cx + r); x++) if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) < r) this.emissive[y * ROOM_W + x] = 1;
    }
  }

  emissiveWhere(x0: number, y0: number, x1: number, y1: number, pred: (c: number, x: number, y: number) => boolean): void {
    for (let y = Math.max(0, y0); y < Math.min(ROOM_H, y1); y++) {
      for (let x = Math.max(0, x0); x < Math.min(ROOM_W, x1); x++) if (pred(this.g.data[y * ROOM_W + x]!, x, y)) this.emissive[y * ROOM_W + x] = 1;
    }
  }

  isTaken(x0: number, x1: number): boolean {
    return this.taken.some(([a, b]) => x1 > a && x0 < b);
  }

  take(x0: number, x1: number): void {
    this.taken.push([x0, x1]);
  }

  /** Default masks: floor = below the wall foot, wall = above it, minus `taken` columns. */
  defaultMasks(): void {
    for (let y = 0; y < ROOM_H; y++) {
      for (let x = 0; x < ROOM_W; x++) {
        const i = y * ROOM_W + x;
        if (y >= STAGE.wallY + 2) this.floorMask[i] = 1;
        else if (y > 20 && !this.taken.some(([a, b]) => x >= a && x < b)) this.wallMask[i] = 1;
      }
    }
  }

  /** Clear the floor mask under a prop footprint (decals do not land on top of it). */
  unfloor(x0: number, y0: number, x1: number, y1: number): void {
    for (let y = Math.max(0, y0); y < Math.min(ROOM_H, y1); y++) for (let x = Math.max(0, x0); x < Math.min(ROOM_W, x1); x++) this.floorMask[y * ROOM_W + x] = 0;
  }

  done(): RoomArt {
    return {
      albedo: this.g,
      emissive: this.emissive,
      floorMask: this.floorMask,
      wallMask: this.wallMask,
      fixtures: this.fixtures,
      windows: this.windows,
      shafts: this.shafts,
      fog: this.fog,
      anchors: this.anchors,
      ambient: this.ambient,
      fill: this.fill,
      animated: this.animated,
      glow: this.glow,
      front: this.front,
      rimRamp: this.rimRamp,
    };
  }
}
