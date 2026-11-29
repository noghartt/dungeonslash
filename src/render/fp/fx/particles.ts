// Ballistic world particles (STYLE.md §8): droplets with streaks, mist puffs, bone chips, gibs, embers, sparks,
// dust. World units are grid cells (x east, y south, z up, floor at z = 0), time is fixed 60 Hz steps.
//
// Droplets that reach the floor or a wall die there and DEPOSIT their volume through the injected `ParticleEnv`
// (the GoreWorld routes that into its floor / wall SandGrids, which then run). Chips come to rest and become
// powder cells of the floor decal. Gibs bounce once, roll, rest and stay as billboards.
//
//   const ps = new ParticleSystem({ isSolid, wallHeight: 1, depositFloor, depositWall }, seed);
//   ps.spawn(goreBurst({...}).particles);
//   ps.step();                       // 1/60 s
//   ps.points(); ps.billboards();    // FpPoint[] + FpBillboard[] for the renderer

import { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { PAL } from '../../pixel/palette';
import { hash3 } from '../../pixel/prng';
import { TEX, type FpPoint, type FpSprite, type WallSide } from '../types';
import type { SandMaterial } from './sand';

export const FX_HZ = 60;
const DT = 1 / FX_HZ;
/** Gravity in cells / s² (a cell is ~2 m). */
export const FX_GRAVITY = 5.2;

export type BloodKind = 'fresh' | 'undead';
export type ParticleKind = 'droplet' | 'mist' | 'chip' | 'gib' | 'ember' | 'spark' | 'dust';

export interface ParticleSpawn {
  kind: ParticleKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** wait this long after `spawn()` before it appears (arterial pulses) */
  delayMs?: number;
  /** life time (mist ≤ 420, embers 900–2600, sparks 250–600, dust ~1000); droplets / chips / gibs live until they land */
  lifeMs?: number;
  /** blood kind of droplets, mist and gib drips (default 'fresh') */
  blood?: BloodKind;
  /** volume a droplet deposits where it lands (default 4) */
  amount?: number;
  /** FpPoint size at distance 1 (default per kind) */
  size?: number;
  /** tone variant 0..3 */
  shade?: number;
  /** gib: its image (origin ignored: it turns around the centre of its opaque pixels) */
  sprite?: FpSprite;
  /** gib: spin in rad / s (drawn snapped to 45° steps) */
  spin?: number;
  /** gib: droplets shed per second while it flies (0 = dry bones) */
  bleed?: number;
  /** gib: fades out ~1.5 s after it came to rest (gore `reduced`) */
  fade?: boolean;
}

/** The world the particles collide with and deposit into. */
export interface ParticleEnv {
  /** solid cell? (out of the map must be solid) */
  isSolid(cx: number, cy: number): boolean;
  /** wall / ceiling height in world units */
  wallHeight: number;
  /** a blob lands on the floor at world (x, y) moving with (vx, vy) cells / s */
  depositFloor?(x: number, y: number, mat: SandMaterial, amount: number, vx: number, vy: number): void;
  /** a blob hits the `side` face of solid cell (cx, cy) at decal texel (u, v), moving (vu, vv) texels / s on the face */
  depositWall?(cx: number, cy: number, side: WallSide, u: number, v: number, mat: SandMaterial, amount: number, vu: number, vv: number): void;
}

/** A billboard for the renderer (ready FpSprite: gibs are already rotated). */
export interface FpBillboard {
  kind: 'gib' | 'mist';
  sprite: FpSprite;
  x: number;
  y: number;
  z: number;
  /** 0..1: draw with ordered-dither opacity (fading gibs); omitted = solid */
  opacity?: number;
  /** gib rotation step 0..7 (already applied to `sprite`) */
  rot?: number;
  phase?: 'air' | 'roll' | 'rest';
}

/**
 * Decal texel of a world point on a wall face. `side` is the direction the face looks (north = −y); u = 0 is the
 * left edge as seen from outside, v = 0 the top of the wall.
 */
export function wallFaceUV(side: WallSide, cx: number, cy: number, x: number, y: number, z: number, wallHeight: number): [number, number] {
  const u = side === 'n' ? cx + 1 - x : side === 's' ? x - cx : side === 'e' ? cy + 1 - y : y - cy;
  return [u * TEX, (wallHeight - z) * TEX];
}

/** Inverse of wallFaceUV: the world point of a decal texel, pushed `out` world units off the face. */
export function wallFacePoint(side: WallSide, cx: number, cy: number, u: number, v: number, wallHeight: number, out = 0): [number, number, number] {
  const f = u / TEX;
  const z = wallHeight - v / TEX;
  switch (side) {
    case 'n':
      return [cx + 1 - f, cy - out, z];
    case 's':
      return [cx + f, cy + 1 + out, z];
    case 'e':
      return [cx + 1 + out, cy + 1 - f, z];
    default:
      return [cx - out, cy + f, z];
  }
}

interface P {
  id: number;
  kind: ParticleKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** step at which it appears */
  from: number;
  /** steps lived */
  n: number;
  life: number;
  ichor: boolean;
  amount: number;
  size: number;
  shade: number;
  bounced: boolean;
  sprite?: FpSprite;
  rad: number;
  angle: number;
  spin: number;
  bleed: number;
  fade: boolean;
  phase: 'air' | 'roll' | 'rest';
  restAt: number;
}

const BL = PAL.blood;
// [kind] -> [trail, head, head, wet head]
const DROP_TONES: readonly (readonly number[])[] = [
  [BL[3]!, BL[4]!, BL[5]!, BL[6]!],
  [BL[1]!, BL[2]!, BL[3]!, BL[4]!],
];
/** seconds of travel a streak covers */
const STREAK_S = 1 / 48;

export class ParticleSystem {
  readonly env: ParticleEnv;
  readonly seed: number;
  steps = 0;
  private list: P[] = [];
  private nextId = 1;

  constructor(env: ParticleEnv, seed = 1) {
    this.env = env;
    this.seed = seed >>> 0;
  }

  /** Particles not yet at rest / dead (pending ones included). */
  get count(): number {
    return this.list.length;
  }

  /** True while something is still flying or waiting to spawn. */
  get busy(): boolean {
    return this.list.some((p) => p.phase !== 'rest' || p.fade);
  }

  spawn(spawns: ParticleSpawn | readonly ParticleSpawn[]): void {
    const arr = Array.isArray(spawns) ? (spawns as readonly ParticleSpawn[]) : [spawns as ParticleSpawn];
    for (const s of arr) {
      const id = this.nextId++;
      const h = hash3(id, 0x9e, this.seed);
      let rad = 0.02;
      if (s.kind === 'gib' && s.sprite) {
        const b = s.sprite.buf.bounds();
        if (b) rad = Math.max(0.02, (Math.min(b.w, b.h) / 2 - 1) / s.sprite.pxPerUnit);
      }
      const defLife = s.kind === 'mist' ? 380 : s.kind === 'ember' ? 1500 : s.kind === 'spark' ? 420 : s.kind === 'dust' ? 1000 : 1e9;
      this.list.push({
        id,
        kind: s.kind,
        x: s.x,
        y: s.y,
        z: s.z,
        vx: s.vx,
        vy: s.vy,
        vz: s.vz,
        from: this.steps + Math.round(((s.delayMs ?? 0) * FX_HZ) / 1000),
        n: 0,
        life: Math.max(1, Math.round(((s.lifeMs ?? defLife) * FX_HZ) / 1000)),
        ichor: s.blood === 'undead',
        amount: s.amount ?? 4,
        size: s.size ?? (s.kind === 'droplet' ? 3 : s.kind === 'chip' ? 4 : s.kind === 'dust' ? 3 : 3),
        shade: s.shade ?? h & 3,
        bounced: false,
        sprite: s.sprite,
        rad,
        angle: ((h >>> 4) & 7) * (Math.PI / 4),
        spin: s.spin ?? 0,
        bleed: s.bleed ?? 0,
        fade: s.fade ?? false,
        phase: 'air',
        restAt: 0,
      });
    }
  }

  step(n = 1): this {
    for (let k = 0; k < n; k++) this.step1();
    return this;
  }

  private step1(): void {
    const s = ++this.steps;
    const out: P[] = [];
    const born: ParticleSpawn[] = [];
    for (const p of this.list) {
      if (s <= p.from) {
        out.push(p);
        continue;
      }
      p.n++;
      if (this.advance(p, s, born)) out.push(p);
    }
    this.list = out;
    if (born.length) this.spawn(born);
  }

  /** One step of one particle; false = it is gone. */
  private advance(p: P, s: number, born: ParticleSpawn[]): boolean {
    const env = this.env;
    const H = env.wallHeight;
    const r = hash3(p.id, s, this.seed);
    switch (p.kind) {
      case 'mist': {
        if (p.n >= p.life) return false;
        p.vx *= 0.9;
        p.vy *= 0.9;
        p.vz = p.vz * 0.9 - 0.25 * DT;
        break;
      }
      case 'dust': {
        if (p.n >= p.life) return false;
        p.vx *= 0.94;
        p.vy *= 0.94;
        p.vz = p.vz * 0.94 - 0.5 * DT;
        break;
      }
      case 'ember': {
        if (p.n >= p.life) return false;
        // buoyant, wandering
        const k = s * 0.045 + p.id * 1.7;
        p.vx = p.vx * 0.96 + Math.sin(k) * 0.9 * DT;
        p.vy = p.vy * 0.96 + Math.cos(k * 1.31) * 0.9 * DT;
        p.vz = p.vz * 0.97 + 0.9 * DT;
        break;
      }
      case 'spark': {
        if (p.n >= p.life) return false;
        p.vz -= FX_GRAVITY * DT;
        break;
      }
      case 'gib': {
        if (p.phase === 'rest') {
          if (p.fade && s - p.restAt > 1.5 * FX_HZ) return false;
          return true;
        }
        if (p.phase === 'roll') {
          p.vx *= 0.93;
          p.vy *= 0.93;
          const sp = Math.hypot(p.vx, p.vy);
          p.angle += (sp / Math.max(0.03, p.rad)) * DT * (p.spin < 0 ? -1 : 1);
          if (sp < 0.06) {
            p.phase = 'rest';
            p.restAt = s;
            p.vx = p.vy = 0;
            if (p.bleed > 0) env.depositFloor?.(p.x, p.y, p.ichor ? 'ichor' : 'blood', 10, 0, 0);
            return true;
          }
        } else {
          p.vz -= FX_GRAVITY * 1.5 * DT;
          p.angle += p.spin * DT;
          if (p.bleed > 0 && (r & 0xffff) / 65536 < p.bleed * DT) {
            born.push({
              kind: 'droplet',
              x: p.x,
              y: p.y,
              z: p.z,
              vx: p.vx * 0.4 + (((r >>> 16) & 255) / 255 - 0.5) * 0.5,
              vy: p.vy * 0.4 + (((r >>> 24) & 255) / 255 - 0.5) * 0.5,
              vz: p.vz * 0.3,
              blood: p.ichor ? 'undead' : 'fresh',
              amount: 3,
              size: 2,
            });
          }
        }
        break;
      }
      default:
        p.vz -= FX_GRAVITY * DT;
    }

    let nx = p.x + p.vx * DT;
    let ny = p.y + p.vy * DT;
    let nz = p.z + p.vz * DT;

    // walls
    const cx0 = Math.floor(p.x);
    const cy0 = Math.floor(p.y);
    const cx1 = Math.floor(nx);
    const cy1 = Math.floor(ny);
    if ((cx1 !== cx0 || cy1 !== cy0) && env.isSolid(cx1, cy1)) {
      const hitX = cx1 !== cx0 && env.isSolid(cx1, cy0);
      const hitY = !hitX && cy1 !== cy0 && env.isSolid(cx0, cy1);
      const side: WallSide = hitX || !hitY ? (p.vx > 0 ? 'w' : 'e') : p.vy > 0 ? 'n' : 's';
      const sx = hitX || !hitY ? cx1 : cx0;
      const sy = hitX || !hitY ? cy0 : cy1;
      if (p.kind === 'droplet') {
        if (nz < H && nz > 0) {
          // the point on the face
          const fx = side === 'w' ? sx : side === 'e' ? sx + 1 : nx;
          const fy = side === 'n' ? sy : side === 's' ? sy + 1 : ny;
          const [u, v] = wallFaceUV(side, sx, sy, fx, fy, nz, H);
          const vt = side === 'n' ? -p.vx : side === 's' ? p.vx : side === 'e' ? -p.vy : p.vy;
          env.depositWall?.(sx, sy, side, u, v, p.ichor ? 'ichor' : 'blood', p.amount, vt * TEX, -p.vz * TEX);
        }
        return false;
      }
      if (p.kind === 'mist' || p.kind === 'dust' || p.kind === 'ember') {
        p.vx = 0;
        p.vy = 0;
      } else if (hitX || !hitY) p.vx = -p.vx * 0.4;
      else p.vy = -p.vy * 0.4;
      nx = p.x;
      ny = p.y;
    }

    // ceiling
    if (nz > H - 0.01) {
      nz = H - 0.01;
      if (p.vz > 0) p.vz = -p.vz * 0.2;
    }

    // floor
    const floorZ = p.kind === 'gib' ? p.rad : 0;
    if (nz <= floorZ) {
      switch (p.kind) {
        case 'droplet':
          env.depositFloor?.(nx, ny, p.ichor ? 'ichor' : 'blood', p.amount, p.vx, p.vy);
          return false;
        case 'chip':
          if (p.bounced) {
            env.depositFloor?.(nx, ny, 'bone_chip', 1 + (p.size > 3 ? 1 : 0), 0, 0);
            return false;
          }
          p.bounced = true;
          p.vz = -p.vz * 0.42;
          p.vx *= 0.6;
          p.vy *= 0.6;
          nz = 0;
          break;
        case 'spark':
          if (p.bounced) return false;
          p.bounced = true;
          p.vz = -p.vz * 0.5;
          p.vx *= 0.7;
          p.vy *= 0.7;
          nz = 0;
          break;
        case 'gib':
          nz = floorZ;
          if (p.phase === 'air') {
            if (!p.bounced && p.vz < -0.4) {
              p.bounced = true;
              if (p.bleed > 0) env.depositFloor?.(nx, ny, p.ichor ? 'ichor' : 'blood', 8, p.vx, p.vy);
              p.vz = -p.vz * 0.36;
              p.vx *= 0.6;
              p.vy *= 0.6;
            } else {
              p.phase = 'roll';
              p.vz = 0;
              if (p.bleed > 0) env.depositFloor?.(nx, ny, p.ichor ? 'ichor' : 'blood', 4, p.vx, p.vy);
            }
          } else p.vz = 0;
          break;
        default:
          nz = 0;
          p.vz = 0;
          p.vx *= 0.8;
          p.vy *= 0.8;
      }
    }
    p.x = nx;
    p.y = ny;
    p.z = nz;
    return true;
  }

  /** The point particles right now. */
  points(): FpPoint[] {
    const out: FpPoint[] = [];
    const s = this.steps;
    for (const p of this.list) {
      if (s < p.from) continue;
      const f = p.n / p.life;
      switch (p.kind) {
        case 'droplet': {
          // a dark trail first, then the wet head over it
          const tn = DROP_TONES[p.ichor ? 1 : 0]!;
          out.push({ x: p.x, y: p.y, z: p.z, color: tn[0]!, size: 1, streak: [p.vx * STREAK_S, p.vy * STREAK_S, p.vz * STREAK_S] });
          out.push({ x: p.x, y: p.y, z: p.z, color: tn[1 + (p.shade % 3)]!, size: p.size });
          break;
        }
        case 'chip':
          out.push({ x: p.x, y: p.y, z: p.z, color: PAL.bone[((s >> 2) + p.id) & 1 ? 6 : 4]!, size: p.size });
          break;
        case 'ember': {
          const fl = hash3(p.id, s >> 2, 7) & 3;
          // gutters as it dies: skipped frames near the end
          if (f > 0.75 && fl === 0) break;
          const lv = f < 0.2 ? 7 : f < 0.45 ? 6 : f < 0.7 ? 5 : f < 0.88 ? 4 : 3;
          out.push({ x: p.x, y: p.y, z: p.z, color: PAL.gold[Math.max(3, lv - (fl === 1 ? 1 : 0))]!, size: p.size, emissive: true });
          break;
        }
        case 'spark': {
          const lv = f < 0.25 ? 7 : f < 0.55 ? 6 : f < 0.8 ? 5 : 4;
          out.push({
            x: p.x,
            y: p.y,
            z: p.z,
            color: f < 0.12 ? PAL.bone[7]! : PAL.gold[lv]!,
            size: p.size,
            emissive: true,
            streak: [p.vx * STREAK_S, p.vy * STREAK_S, p.vz * STREAK_S],
          });
          break;
        }
        case 'dust': {
          // thins out as it settles (a stable per-particle threshold: no flicker)
          if (f > (hash3(p.id, 3, 5) & 255) / 255 + 0.35) break;
          out.push({ x: p.x, y: p.y, z: p.z, color: PAL.stone[7 + (p.shade % 3)]!, size: p.size });
          break;
        }
        default:
      }
    }
    return out;
  }

  /** Gibs and mist puffs right now. */
  billboards(): FpBillboard[] {
    const out: FpBillboard[] = [];
    const s = this.steps;
    for (const p of this.list) {
      if (s < p.from) continue;
      if (p.kind === 'mist') {
        const f = p.n / p.life;
        out.push({ kind: 'mist', sprite: mistSprite(p.ichor ? 'undead' : 'fresh', Math.min(MIST_FRAMES - 1, Math.floor(f * MIST_FRAMES)), p.shade & 1), x: p.x, y: p.y, z: p.z });
      } else if (p.kind === 'gib' && p.sprite) {
        const rot = ((Math.round(p.angle / (Math.PI / 4)) % 8) + 8) % 8;
        const b: FpBillboard = { kind: 'gib', sprite: rotatedSprite(p.sprite, rot), x: p.x, y: p.y, z: p.z, rot, phase: p.phase };
        if (p.fade && p.phase === 'rest') b.opacity = Math.max(0, 1 - (s - p.restAt) / (1.5 * FX_HZ));
        out.push(b);
      }
    }
    return out;
  }
}

// ---- sprites ---------------------------------------------------------------------------------------------------

const rotCache = new WeakMap<FpSprite, (FpSprite | undefined)[]>();

/**
 * The sprite turned by `step` × 45° around the centre of its opaque pixels (nearest neighbour, pixel-perfect), as
 * a new FpSprite whose origin is that centre. Cached per sprite.
 */
export function rotatedSprite(sprite: FpSprite, step: number): FpSprite {
  step = ((step % 8) + 8) % 8;
  let arr = rotCache.get(sprite);
  if (!arr) {
    arr = [];
    rotCache.set(sprite, arr);
  }
  const hit = arr[step];
  if (hit) return hit;
  const b = sprite.buf.bounds() ?? { x: 0, y: 0, w: sprite.buf.w, h: sprite.buf.h };
  const pcx = b.x + b.w / 2;
  const pcy = b.y + b.h / 2;
  const size = Math.ceil(Math.hypot(b.w, b.h)) + 4;
  const buf = new PixelBuffer(size, size);
  const c = size / 2;
  if (step === 0) buf.blit(sprite.buf, Math.round(c - pcx), Math.round(c - pcy));
  else buf.blitRotated(sprite.buf, pcx, pcy, c, c, step * (Math.PI / 4));
  let emissive: Uint8Array | undefined;
  if (sprite.emissive) {
    // rotate the mask the same way through a marker buffer
    const mk = new PixelBuffer(sprite.buf.w, sprite.buf.h);
    for (let i = 0; i < mk.data.length; i++) if (sprite.emissive[i]) mk.data[i] = 0xffffffff;
    const mr = new PixelBuffer(size, size);
    if (step === 0) mr.blit(mk, Math.round(c - pcx), Math.round(c - pcy));
    else mr.blitRotated(mk, pcx, pcy, c, c, step * (Math.PI / 4));
    emissive = new Uint8Array(size * size);
    for (let i = 0; i < emissive.length; i++) if (mr.data[i]) emissive[i] = 1;
  }
  const out: FpSprite = { buf, ox: Math.round(c), oy: Math.round(c), pxPerUnit: sprite.pxPerUnit, emissive };
  arr[step] = out;
  return out;
}

export const MIST_FRAMES = 5;
/** Mist sprites are authored for this scale (a puff grows from ~0.05 to ~0.2 units across). */
export const MIST_PX_PER_UNIT = 137;
const mistCache = new Map<string, FpSprite>();

/** What a mist sprite is a picture of (so it can be asked for again at another scale: `mistAt`). */
const mistOf = new WeakMap<FpSprite, { kind: BloodKind; frame: number; variant: number }>();

/**
 * One frame of a blood mist puff: an expanding, thinning Bayer stipple (alpha 0 / 255 only), authored for
 * `pxPerUnit` (default MIST_PX_PER_UNIT). A puff near the eye must be painted for its distance: a stipple blown
 * up by the renderer shows its dots as squares.
 */
export function mistSprite(kind: BloodKind, frame: number, variant = 0, pxPerUnit: number = MIST_PX_PER_UNIT): FpSprite {
  const key = `${kind}:${frame}:${variant}:${pxPerUnit.toFixed(1)}`;
  const hit = mistCache.get(key);
  if (hit) return hit;
  const k = (frame + 0.5) / MIST_FRAMES;
  const grow = pxPerUnit / MIST_PX_PER_UNIT;
  const r = (3.5 + k * 10) * grow;
  const size = Math.ceil(r * 2) + 2;
  const buf = new PixelBuffer(size, size);
  const dark = kind === 'fresh' ? BL[4]! : BL[2]!;
  const mid = kind === 'fresh' ? BL[5]! : BL[3]!;
  const c = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // the puff's lumps keep their place in the puff at every scale; the stipple stays one pixel fine
      const n = ((hash3(Math.floor(x / grow) >> 1, Math.floor(y / grow) >> 1, 31 + variant * 7) & 255) / 255 - 0.5) * 0.5;
      const d = Math.hypot(x + 0.5 - c, (y + 0.5 - c) * 1.15) / r + n;
      if (d > 1) continue;
      const a = (1 - d) * (1 - k * 0.9) * 1.25;
      if (a > bayer4(x + variant, y) + 0.08) buf.set(x, y, d < 0.4 && k < 0.45 ? mid : dark);
    }
  }
  const out: FpSprite = { buf, ox: Math.round(c), oy: Math.round(c), pxPerUnit };
  if (mistCache.size > 160) mistCache.delete(mistCache.keys().next().value!);
  mistCache.set(key, out);
  mistOf.set(out, { kind, frame, variant });
  return out;
}

/** The same puff as `sprite` (a `mistSprite`) painted for another scale; `sprite` itself when it is not a mist puff. */
export function mistAt(sprite: FpSprite, pxPerUnit: number): FpSprite {
  const m = mistOf.get(sprite);
  return m ? mistSprite(m.kind, m.frame, m.variant, pxPerUnit) : sprite;
}
