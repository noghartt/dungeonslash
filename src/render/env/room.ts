// Room backdrop pipeline: a biome builder paints a `RoomArt` (static albedo + masks + fixtures + hooks) once; the
// `Backdrop` turns it into lit frames (ADR 0009):
//
//   static albedo -> animated back pieces (banners, cages, censers) -> wall-foot fog
//   -> [scene: decals, props, actors via BackdropFrame.put]
//   -> floor fog -> x LightMap (fixtures gutter with the light meter, windows, stage fill, hero light)
//   -> glow (flames, halos, embers, shafts behind actors, motes) -> foreground silhouettes -> palette clamp

import { PixelBuffer } from '../pixel/buffer';
import { LIGHT, LightMap, blitEmissive, type Light, type RGB } from '../pixel/light';
import { quantize } from '../pixel/post';
import { PAL } from '../pixel/palette';
import { lightLevel } from '../pixel/styleframe/ossuary';
import type { BossId, CurioId, DungeonId, RoomType } from '../../data/ids';
import { drawFlame, drawFog, drawMotes, drawShaft, embers, halo, occlude, rimFrom, G, T, type FogSpec, type RimFn, type Shaft } from './draw';
import { PROP_ANCHOR, ROOM_H, ROOM_W, SLOTS, STAGE, type StagePoint } from './stage';

// ---- spec ------------------------------------------------------------------------------------------------------

/** What to build. Everything but `dungeon` and `roomType` is optional and seeded. */
export interface BackdropSpec {
  dungeon: DungeonId;
  roomType: RoomType;
  /** `RoomState.variant` (0..7): picks the architecture; different variants differ visibly */
  variant?: number;
  /** `RoomState.seed`: dressing (piles, cracks, cobwebs, cages, candles) */
  seed?: number;
  /** level (1-based): deeper = darker, older blood, more remains */
  depth?: number;
  /** boss rooms: which arena (default: the dungeon's boss for this depth) */
  boss?: BossId;
  /** curio rooms: which curio stands at the prop anchor (only affects dressing around it) */
  curio?: CurioId;
}

export interface ResolvedSpec {
  dungeon: 'ossuary' | 'crimson_cathedral';
  roomType: RoomType;
  variant: number;
  seed: number;
  depth: number;
  boss: BossId | null;
  curio: CurioId | null;
}

// ---- fixtures, anchors --------------------------------------------------------------------------------------------

/**
 * A light-giving or particle-emitting fixture of the room, in stage pixels (flame base / emitter point).
 * `torch`/`brazier`: lit when the meter is ≥ 26 (shadowy+); `candle`: lit per `lightLevel().candlesLit`;
 * `censer`: swinging coal pot (position moves: `at(t)`); `ghostfire`/`blightlamp`/`lamp`: always lit (magic or
 * oil); `window`: stained glass (emits colour, never gutters); `font`/`drip`: no light, emitter positions for FX.
 */
export type FixtureKind = 'torch' | 'brazier' | 'candle' | 'censer' | 'lamp' | 'ghostfire' | 'blightlamp' | 'window' | 'font' | 'drip';

export interface Fixture {
  kind: FixtureKind;
  x: number;
  y: number;
  /** flame size (1 candle … 5 brazier) */
  size: number;
  seed: number;
  /** moving fixtures (censers): position at time t */
  at?: (t: number) => StagePoint;
}

/** Where things stand on the stage (feet / base points). */
export interface Anchors {
  /** hero home (x 140) and where a melee attacker strikes (x 236) */
  hero: StagePoint;
  heroStrike: StagePoint;
  /** enemy ranks 1..4 on the floor line */
  ranks: StagePoint[];
  /** the room's main prop: chest, curio, shrine, campfire, peddler stall, trap, ladder, event prop */
  prop: StagePoint;
  /** a boss's feet (between ranks 1 and 2, bosses span two ranks) */
  boss: StagePoint;
  /** the way on (door / passage / ladder) for walk-off transitions */
  exit: StagePoint;
}

/** What a biome builder produces (internal; scenes use `Backdrop`). */
export interface RoomArt {
  albedo: PixelBuffer;
  emissive: Uint8Array;
  floorMask: Uint8Array;
  wallMask: Uint8Array;
  fixtures: Fixture[];
  /** always-on lights (moon / stained glass windows and the pools they throw) */
  windows: Light[];
  shafts: Shaft[];
  fog: FogSpec;
  anchors: Anchors;
  ambient: { crypt: RGB; pitch: RGB };
  /** warm stage-fill colour (cathedral is a touch redder) */
  fill: RGB;
  /** animated pieces drawn into the albedo behind actors */
  animated: ((g: PixelBuffer, t: number) => void)[];
  /** after lighting: extra glow (glints, glass sparkle) */
  glow: ((g: PixelBuffer, lm: LightMap, t: number) => void)[];
  /** foreground silhouettes (ink + rim) */
  front: ((g: PixelBuffer, rim: RimFn, t: number) => void)[];
  /** warm rim ramp for the foreground ('rust' / 'blood') */
  rimRamp: 'rust' | 'blood';
}

// ---- light rules -----------------------------------------------------------------------------------------------

const LS = 1.25;

/** Is this fixture burning at this light meter (ART_DIRECTION.md §7 "The light meter")? */
export function fixtureLit(f: Fixture, i: number, n: number, meter: number): boolean {
  const lv = lightLevel(meter);
  switch (f.kind) {
    case 'torch':
    case 'brazier':
      return lv.torchesLit;
    case 'candle':
    case 'censer':
      return lv.candlesLit(i, n);
    case 'lamp':
    case 'ghostfire':
    case 'blightlamp':
      return true;
    default:
      return false;
  }
}

/** The light meter as the backdrop uses it: an integer 0..100 (lights, light maps and caches all key on it). */
export function meterOf(light: number): number {
  return Math.max(0, Math.min(100, Math.round(Number.isFinite(light) ? light : 100)));
}

/** Fixtures burning at a meter, with their index in the room's list (stable seeds). Cached per fixture list. */
const litCache = new WeakMap<readonly Fixture[], Map<number, { f: Fixture; idx: number }[]>>();
function litFixtures(fixtures: readonly Fixture[], meter: number): { f: Fixture; idx: number }[] {
  let perMeter = litCache.get(fixtures);
  if (!perMeter) litCache.set(fixtures, (perMeter = new Map()));
  let lit = perMeter.get(meter);
  if (!lit) {
    const candles = fixtures.filter((f) => f.kind === 'candle' || f.kind === 'censer');
    lit = [];
    fixtures.forEach((f, idx) => {
      if (fixtureLit(f, candles.indexOf(f), candles.length, meter)) lit!.push({ f, idx });
    });
    perMeter.set(meter, lit);
  }
  return lit;
}

function fixtureLights(fixtures: readonly Fixture[], meter: number, t: number): Light[] {
  const lv = lightLevel(meter);
  const out: Light[] = [];
  for (const { f, idx } of litFixtures(fixtures, meter)) {
    const p = f.at ? f.at(t) : f;
    switch (f.kind) {
      case 'torch':
        out.push({ x: p.x, y: p.y - 2, radius: 175 * LS, color: LIGHT.torch, flicker: 0.16, seed: 10 + idx, intensity: lv.torch, falloff: 1.8 });
        out.push({ x: p.x + 6, y: STAGE.floorY - 6, radius: 120 * LS, color: LIGHT.torch, flicker: 0.16, seed: 10 + idx, squash: 0.32, intensity: 0.8 * lv.torch });
        break;
      case 'brazier':
        out.push({ x: p.x, y: p.y - 4, radius: 150 * LS, color: LIGHT.torch, flicker: 0.2, seed: 10 + idx, intensity: lv.torch * 0.95, falloff: 1.7 });
        out.push({ x: p.x, y: Math.max(p.y + 30, STAGE.floorY - 4), radius: 95 * LS, color: LIGHT.torch, flicker: 0.2, seed: 10 + idx, squash: 0.32, intensity: 0.7 * lv.torch });
        break;
      case 'candle':
        out.push({ x: p.x, y: p.y, radius: lv.candleRadius * LS, color: LIGHT.candle, flicker: 0.25, seed: 30 + idx, intensity: 0.5 * lv.candle });
        break;
      case 'censer':
        out.push({ x: p.x, y: p.y, radius: 34 * LS, color: LIGHT.candle, flicker: 0.3, seed: 30 + idx, intensity: 0.55 * lv.candle });
        break;
      case 'lamp':
        out.push({ x: p.x, y: p.y, radius: 70 * LS, color: LIGHT.lantern, flicker: 0.1, seed: 50 + idx, intensity: 0.7 });
        break;
      case 'ghostfire':
        out.push({ x: p.x, y: p.y, radius: 60 * LS, color: LIGHT.ghost, flicker: 0.22, seed: 50 + idx, intensity: 0.6 });
        break;
      case 'blightlamp':
        out.push({ x: p.x, y: p.y, radius: 110 * LS, color: LIGHT.blight, flicker: 0.18, seed: 50 + idx, intensity: 0.75 });
        break;
      default:
        break;
    }
  }
  return out;
}

/** The hero's own light (lantern or torch): radius from the light meter, none at 0, plus its floor pool. */
export function heroLight(meter: number, x: number, y: number): Light[] {
  const r = lightLevel(meter).heroRadius;
  if (r <= 0) return [];
  return [
    { x, y, radius: r, color: LIGHT.lantern, flicker: 0.08, seed: 3, intensity: 1.0 },
    { x, y: STAGE.floorY, radius: r * 0.8, color: LIGHT.lantern, flicker: 0.08, seed: 3, squash: 0.35, intensity: 0.6 },
  ];
}

// one shared pool of light maps (each is ~2.8 MB + its footprint cache): the game shows one room at a time
const LM_POOL: { key: string; lm: LightMap }[] = [];
const LM_POOL_SIZE = 3;

// ---- frames ----------------------------------------------------------------------------------------------------

/** A frame being composed on a backdrop: draw decals, props and actors into `g` between begin() and finish(). */
export interface BackdropFrame {
  /** the albedo being composed (fully lit art; the light map is applied in finish()) */
  readonly g: PixelBuffer;
  /** 1 = unlit (emissive) pixel */
  readonly emissive: Uint8Array;
  /** 1 = actor pixel: gets the actor light floor; shafts pass behind it */
  readonly occ: Uint8Array;
  /** dynamic lights (fixtures already added); push hero light, props, impact flashes */
  readonly lights: Light[];
  readonly t: number;
  /** light meter 0..100 */
  readonly light: number;
  /**
   * Blit a sprite: `emissiveColors` stay unlit (eyes, flames, glass); `actor` (default true) marks it in `occ`
   * (actor light floor, shafts behind). Props pass `actor: false`.
   */
  put(buf: PixelBuffer, x: number, y: number, emissiveColors?: readonly number[], opts?: { actor?: boolean }): void;
  /** Add the hero's lantern light at (x, y) for the current meter. */
  addHeroLight(x: number, y: number): void;
}

export interface FinishOptions {
  /** skip the palette clamp (only if you clamp yourself later) */
  noQuantize?: boolean;
  /** return the albedo unlit (debug) */
  unlit?: boolean;
  /** draw before the foreground (after lighting), e.g. FX glow, damage numbers that go under fg */
  overlay?: (g: PixelBuffer, lm: LightMap) => void;
  /** draw after the foreground (UI-ish overlays that must stay on top) */
  after?: (g: PixelBuffer) => void;
  /** skip env's floor fog (when FxSystem draws its own fog) */
  fog?: boolean;
}

export interface BeginOptions {
  /** light meter 0..100 (default 100) */
  light?: number;
  /** env's baseline wall-foot fog (default true; false when FxSystem draws fog) */
  fog?: boolean;
  /** draw into this buffer instead of a fresh clone (640×360) */
  into?: PixelBuffer;
}

export class Backdrop {
  readonly key: string;
  readonly spec: ResolvedSpec;
  readonly anchors: Anchors;
  readonly fixtures: readonly Fixture[];
  /** where floor decals may land (1 per pixel, 640×360) */
  readonly floorMask: Uint8Array;
  /** where wall splats may land */
  readonly wallMask: Uint8Array;
  readonly fogSpec: FogSpec;
  readonly stage = STAGE;
  private readonly art: RoomArt;

  constructor(key: string, spec: ResolvedSpec, art: RoomArt) {
    this.key = key;
    this.spec = spec;
    this.art = art;
    this.anchors = art.anchors;
    this.fixtures = art.fixtures;
    this.floorMask = art.floorMask;
    this.wallMask = art.wallMask;
    this.fogSpec = art.fog;
  }

  /** The static layers composed (far vault, wall, floor, back props), fully lit. Read-only: clone to draw. */
  get albedo(): PixelBuffer {
    return this.art.albedo;
  }

  /** The static emissive mask (stained glass, ghost-fire bowls). */
  get emissive(): Uint8Array {
    return this.art.emissive;
  }

  /** Dynamic lights of the room at this meter and time (torches, candles, censers, lamps). */
  lights(meter: number, t: number): Light[] {
    return fixtureLights(this.art.fixtures, meterOf(meter), t);
  }

  /** Light map for this meter with the static lights (windows, stage fill, ambient, vignette) baked in. */
  lightMap(light: number): LightMap {
    const meter = meterOf(light);
    const key = `${this.key}|${meter}`;
    const hit = LM_POOL.findIndex((e) => e.key === key);
    if (hit >= 0) {
      const [e] = LM_POOL.splice(hit, 1);
      LM_POOL.unshift(e!);
      return e!.lm;
    }
    const lv = lightLevel(meter);
    const m = meter / 100;
    const a = Math.min(1, m / 0.4);
    const { crypt, pitch } = this.art.ambient;
    const ambient: RGB = [0, 1, 2].map((i) => pitch[i]! + (crypt[i]! - pitch[i]!) * a) as unknown as RGB;
    const reuse = LM_POOL.length >= LM_POOL_SIZE ? LM_POOL.pop()!.lm : undefined;
    const lm = reuse ?? new LightMap(ROOM_W, ROOM_H, { steps: 7, edge: 0.3 });
    lm.ambient = ambient;
    lm.vignette = lv.vignette;
    lm.setStatic([
      ...this.art.windows.map((w) => ({ ...w, intensity: (w.intensity ?? 1) * (0.8 + 0.2 * m) })),
      { x: 360, y: STAGE.floorY - 26 * STAGE.k, radius: 230 * LS, color: this.art.fill, squash: 0.42, intensity: lv.fill, falloff: 1.1 },
    ]);
    LM_POOL.unshift({ key, lm });
    return lm;
  }

  /** Start a frame: static albedo + animated back pieces + wall-foot fog, fixture lights added. */
  begin(t: number, opts: BeginOptions = {}): BackdropFrame {
    const light = meterOf(opts.light ?? 100);
    const g = opts.into ? opts.into.copyFrom(this.art.albedo) : this.art.albedo.clone();
    for (const a of this.art.animated) a(g, t);
    if (opts.fog !== false) drawFog(g, this.art.fog, t, 'back');
    const emissive = this.art.emissive.slice();
    const occ = new Uint8Array(ROOM_W * ROOM_H);
    const lights = this.lights(light, t);
    return {
      g,
      emissive,
      occ,
      lights,
      t,
      light,
      put(buf, x, y, colors = [], o = {}) {
        blitEmissive(g, emissive, buf, x, y, colors);
        if (o.actor !== false) occlude(occ, buf, x, y);
      },
      addHeroLight(x, y) {
        lights.push(...heroLight(light, x, y));
      },
    };
  }

  /** Finish a frame: floor fog, light map, glow (flames, shafts, motes), foreground, palette clamp. */
  finish(f: BackdropFrame, opts: FinishOptions = {}): PixelBuffer {
    const { g, t, light } = f;
    if (opts.fog !== false) drawFog(g, this.art.fog, t, 'front');
    if (opts.unlit) return opts.noQuantize ? g : quantize(g);
    const lm = this.lightMap(light);
    lm.render(f.lights, t);
    lm.apply(g, f.emissive, { floorMask: f.occ });
    this.drawGlow(g, lm, t, light, f.occ);
    opts.overlay?.(g, lm);
    this.drawFront(g, lm, t);
    opts.after?.(g);
    return opts.noQuantize ? g : quantize(g);
  }

  /**
   * After lighting: shafts, flames, halos, embers, motes and the biome's own glow. All of it belongs to the room
   * behind the actors: with `occ` (the frame's actor mask) the actors' pixels are kept on top.
   */
  drawGlow(g: PixelBuffer, lm: LightMap, t: number, light: number, occ?: Uint8Array): void {
    const meter = meterOf(light);
    let saved: { idx: Uint32Array; col: Uint32Array } | undefined;
    if (occ) {
      let n = 0;
      for (let i = 0; i < occ.length; i++) if (occ[i]) n++;
      if (n > 0) {
        const idx = new Uint32Array(n);
        const col = new Uint32Array(n);
        for (let i = 0, k = 0; i < occ.length; i++) {
          if (!occ[i]) continue;
          idx[k] = i;
          col[k++] = g.data[i]!;
        }
        saved = { idx, col };
      }
    }
    for (const s of this.art.shafts) drawShaft(g, s, t);
    for (const { f, idx: i } of litFixtures(this.art.fixtures, meter)) {
      const p = f.at ? f.at(t) : f;
      switch (f.kind) {
        case 'torch':
          halo(g, p.x, p.y - 4, Math.round(9 * STAGE.k * (0.5 + meter / 200)));
          drawFlame(g, p.x, p.y - 1, meter >= 51 ? 4 : 3, t, i);
          embers(g, p.x, p.y - 8, t, i);
          break;
        case 'brazier':
          halo(g, p.x, p.y - 5, Math.round(12 * STAGE.k * (0.5 + meter / 200)));
          drawFlame(g, p.x - 4, p.y, 3, t, i);
          drawFlame(g, p.x + 3, p.y, meter >= 51 ? 4 : 3, t, i + 40);
          embers(g, p.x, p.y - 10, t, i, 9, 60);
          break;
        case 'candle':
          drawFlame(g, p.x, p.y + 1, 1, t, 20 + i);
          break;
        case 'censer':
          g.set(p.x - 1, p.y, G[5]!);
          g.set(p.x + 1, p.y, G[4]!);
          g.set(p.x, p.y, G[6]!);
          break;
        case 'lamp':
          halo(g, p.x, p.y, 7);
          break;
        case 'ghostfire':
          halo(g, p.x, p.y - 2, 8, T[4]!, T[2]!);
          drawFlame(g, p.x, p.y, f.size, t, 60 + i, 'ghost');
          break;
        case 'blightlamp':
          halo(g, p.x, p.y, 8, PAL.sick[5]!, PAL.sick[3]!);
          break;
        default:
          break;
      }
    }
    drawMotes(g, lm, t);
    for (const gl of this.art.glow) gl(g, lm, t);
    if (saved) for (let k = 0; k < saved.idx.length; k++) g.data[saved.idx[k]!] = saved.col[k]!;
  }

  /** Foreground silhouettes (ink with rims from the light map). Call after lighting. */
  drawFront(g: PixelBuffer, lm: LightMap, t: number): void {
    const rim = rimFrom(lm, this.art.rimRamp);
    for (const f of this.art.front) f(g, rim, t);
  }

  /**
   * Convenience: a whole lit frame. `compose(frame)` draws decals/props/actors between the fog layers; without it
   * the room is shown empty (exploration of an empty room, previews).
   */
  render(t: number, opts: BeginOptions & FinishOptions & { compose?: (f: BackdropFrame) => void } = {}): PixelBuffer {
    const f = this.begin(t, opts);
    opts.compose?.(f);
    return this.finish(f, opts);
  }
}


// ---- defaults --------------------------------------------------------------------------------------------------

/** Default anchors on the shared staging; builders override `prop` / `exit` per room. */
export function defaultAnchors(prop: StagePoint = { ...PROP_ANCHOR }, exit: StagePoint = { x: 600, y: STAGE.wallY + 6 }): Anchors {
  return {
    hero: { x: SLOTS.heroHome, y: STAGE.floorY },
    heroStrike: { x: SLOTS.heroStrike, y: STAGE.floorY },
    ranks: SLOTS.ranks.map((x) => ({ x, y: STAGE.floorY })),
    prop,
    boss: { x: Math.round((SLOTS.ranks[0] + SLOTS.ranks[1]) / 2) + 8, y: STAGE.floorY },
    exit,
  };
}

/** A moonlight window light + the cold pool where its shaft lands. */
export function moonWindow(x: number, y: number, poolX: number, radius = 210, intensity = 0.45): Light[] {
  return [
    { x, y, radius: radius * LS, color: LIGHT.moon, squash: 1.3, intensity },
    { x: poolX, y: STAGE.floorY + 2, radius: 110 * LS, color: LIGHT.moon, squash: 0.3, intensity: 0.75 },
  ];
}

/** A stained-glass window light (blood / violet tint) + its tinted floor pool. */
export function glassWindow(x: number, y: number, poolX: number, color: RGB, radius = 170, intensity = 0.42): Light[] {
  return [
    { x, y, radius: radius * LS, color, squash: 1.4, intensity },
    { x: poolX, y: STAGE.floorY - 4, radius: 90 * LS, color, squash: 0.3, intensity: intensity * 1.4 },
  ];
}

