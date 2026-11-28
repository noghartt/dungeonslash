/**
 * The room behind the fight, behind a small port so the scene does not care who paints it.
 *
 * It is `createBackdrop` of src/render/env (art-env): the biome's room for this room type, variant and seed, the
 * boss's arena, fixtures that gutter with the light meter, fog, foreground silhouettes. The port keeps the scene
 * to four calls (`begin` → draw decals and actors into the albedo → `addHeroLight` → `finish` lights it, adds
 * glow and foreground, clamps) and keeps two battle-specific decisions in one place: the frame buffer is reused,
 * and the hero's lantern — the one big light that moves — is snapped to cached footprints.
 */
import { BOSSES } from '../../../data/ids';
import type { BossId, DungeonId, RoomType } from '../../../data/ids';
import { createBackdrop, fixtureLit } from '../../env';
import type { Backdrop, BackdropFrame } from '../../env';
import { PixelBuffer } from '../../pixel/buffer';
import { LIGHT, flickerAt, type Light, type LightMap } from '../../pixel/light';
import { lightLevel } from '../../pixel/styleframe/ossuary';
import { STAGE } from './layout';

export interface BackdropSpec {
  dungeon: DungeonId;
  roomType: RoomType;
  variant: number;
  seed: number;
  depth: number;
  /** the creature whose arena this is (boss rooms) */
  boss?: string;
}

/** A light-giving fixture of the room (flame base), as the FX system's atmosphere wants it. */
export interface PortFixture {
  kind: 'torch' | 'candle' | 'drip';
  x: number;
  y: number;
  seed: number;
}

/** A frame being composed: draw fully lit art into `g`, flag unlit pixels in `emissive` and actor pixels in `occ`. */
export interface PortFrame {
  g: PixelBuffer;
  emissive: Uint8Array;
  occ: Uint8Array;
  /** dynamic lights of this frame; the room's own are already in */
  lights: Light[];
  t: number;
  light: number;
}

export interface BattleBackdrop {
  /** true: the room paints and lights its own flames (the FX system then only adds smoke and sparks) */
  readonly lightsFixtures: boolean;
  /** true: the room draws its own fog (the FX system's fog stays off) */
  readonly drawsFog: boolean;
  /** where floor decals / wall splats may land (640×360 bytes), when the room knows */
  readonly masks?: { floorMask: Uint8Array; wallMask: Uint8Array };
  /** fixtures burning at this light meter */
  fixtures(meter: number): PortFixture[];
  /** Start a frame at scene time `t` (ms) and light meter 0..100. The returned frame is reused: do not keep it. */
  begin(t: number, meter: number): PortFrame;
  /** Add the hero's own light (lantern / torch) held at (x, y). */
  addHeroLight(frame: PortFrame, x: number, y: number): void;
  /** Light the frame, run `overlay` on the lit picture (FX glow, numbers), add the foreground, clamp to the palette. */
  finish(frame: PortFrame, overlay: (g: PixelBuffer, lm: LightMap) => void): PixelBuffer;
}

// ---- src/render/env --------------------------------------------------------------------------------------------

const W = STAGE.w;
const H = STAGE.h;

class EnvBackdrop implements BattleBackdrop {
  // the room paints and lights its own flames and draws its own (biome-tinted) fog
  readonly lightsFixtures = true;
  readonly drawsFog = true;
  readonly masks: { floorMask: Uint8Array; wallMask: Uint8Array };
  private readonly buffer = new PixelBuffer(W, H);
  private current: BackdropFrame | null = null;

  constructor(private readonly room: Backdrop) {
    this.masks = { floorMask: room.floorMask, wallMask: room.wallMask };
  }

  fixtures(meter: number): PortFixture[] {
    const all = this.room.fixtures;
    const candles = all.filter((f) => f.kind === 'candle' || f.kind === 'censer');
    const out: PortFixture[] = [];
    for (const f of all) {
      if (f.kind === 'drip') {
        out.push({ kind: 'drip', x: f.x, y: f.y, seed: f.seed });
        continue;
      }
      if (!fixtureLit(f, candles.indexOf(f), candles.length, meter)) continue;
      if (f.kind === 'torch' || f.kind === 'brazier') out.push({ kind: 'torch', x: f.x, y: f.y, seed: f.seed });
      else if (f.kind === 'candle') out.push({ kind: 'candle', x: f.x, y: f.y, seed: f.seed });
    }
    return out;
  }

  begin(t: number, meter: number): PortFrame {
    const f = this.room.begin(t, { light: meter, into: this.buffer });
    this.current = f;
    return f;
  }

  addHeroLight(frame: PortFrame, x: number, y: number): void {
    const r = lightLevel(frame.light).heroRadius;
    if (r <= 0) return;
    // The lantern is the biggest moving light on the stage, and a light's footprint is computed per pixel the first
    // time it is seen at a position and radius. So: positions on a 4 px grid and a steady radius (the flame's
    // flicker goes into the intensity alone) — a lunge then walks through footprints that are already cached.
    const qx = Math.round(x / 4) * 4;
    const qy = Math.round(y / 4) * 4;
    const k = flickerAt(frame.t, 3, 0.08);
    frame.lights.push({ x: qx, y: qy, radius: r, color: LIGHT.lantern, intensity: 0.9 * k });
    // the pool it throws on the floor stays a step under the lantern itself: blood at the hero's feet is wet, not glowing
    frame.lights.push({ x: qx, y: STAGE.floorY, radius: Math.round(r * 0.8), color: LIGHT.lantern, squash: 0.35, intensity: 0.3 * k });
  }

  finish(frame: PortFrame, overlay: (g: PixelBuffer, lm: LightMap) => void): PixelBuffer {
    const f = this.current;
    if (!f || f.g !== frame.g) throw new Error('battle backdrop: finish() without its begin()');
    this.current = null;
    return this.room.finish(f, { overlay });
  }
}

const isBoss = (id: string | undefined): id is BossId => !!id && (BOSSES as readonly string[]).includes(id);

/** The backdrop of a room: its biome, type, variant and seed decide what stands there. */
export function createBattleBackdrop(spec: BackdropSpec): BattleBackdrop {
  return new EnvBackdrop(
    createBackdrop({
      dungeon: spec.dungeon,
      roomType: spec.roomType,
      variant: spec.variant,
      seed: spec.seed,
      depth: spec.depth,
      ...(spec.roomType === 'boss' && isBoss(spec.boss) ? { boss: spec.boss } : {}),
    }),
  );
}
