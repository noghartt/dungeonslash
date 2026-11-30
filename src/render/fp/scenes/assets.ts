// The one place the scenes get their art from (textures, props, enemies), so swapping an area in or out is a few
// lines. Everything a scene asks for is named by ROLE (what the scene needs), not by another area's id.
//
//   textures   fp/env `ossuaryTextures()` / `cathedralTextures()`, stacked into wall materials the way env
//              documents (Ossuary: the base course's bottom 16 rows under one feature tile = 1.25 units; Cathedral:
//              wainscot, a middle tile, a top tile = 3 units; the lancet is two tiles tall).
//   props      fp/env `renderProp` where env paints the prop, scenes/dressing.ts for the ones only the scenes need.
//              Props with flames are split into the unlit body + wick positions (`flameProp`), so the scene can
//              put fx flames on them and snuff them by light band.
//   enemies    fp/actors (both biomes).

import { PixelBuffer } from '../../pixel/buffer';
import { INK, PAL } from '../../pixel/palette';
import { TEX, type FpSprite, type FpTexture } from '../types';
import { fpEnemyBlood, fpEnemyDistance, fpEnemyHeight, renderFpEnemy, renderFpGib, type FpEnemyId, type FpEnemyState, type FpGibPart, type FpRank } from '../actors';
import { ArtCache } from '../../pixel/cache';
import { PROP_INFO, TEXTURE_FLAMES, cathedralTextures, ossuaryTextures, renderProp, type PropId } from '../env';
import { dressing, type DressingId } from './dressing';
import { v2PropDef, v2PropSprite } from '../../v2/cels';
import { onArtChange } from '../../v2/store';
import type { V2PropLight } from '../../v2/types';

// ---- textures ---------------------------------------------------------------------------------------------------

/** A wall as the map builder takes it: tiles bottom → up, the last one repeats. */
export type WallStack = readonly FpTexture[];

export interface OssuaryTextures {
  /** plain catacomb brick */
  wall: WallStack;
  /** stacked femur heads and skull courses */
  bones: WallStack;
  /** skull niche with a burning candle stub (emissive) … */
  niche: WallStack;
  /** … and the same niche with the stub out (for the dark light bands) */
  nicheDark: WallStack;
  /** burial shelves with shrouded bodies */
  loculi: WallStack;
  /** pier with a carved panel */
  pillar: WallStack;
  /** iron gate (see-through) */
  gate: WallStack;
  /** crypt door */
  door: WallStack;
  /** pointed arch packed with skulls / an opening (see-through) */
  arch: WallStack;
  floor: FpTexture;
  /** flagstones with a drain */
  floorAlt: FpTexture;
  ceiling: FpTexture;
  /** vault boss of bones */
  ceilingAlt: FpTexture;
  wallHeight: number;
  /** where the niche's candle burns on its face: u along the face (0..1), z above the floor */
  nicheFlame: { u: number; z: number };
}

export interface CathedralTextures {
  /**
   * The plain bay: carved wainscot under grey ashlar run with old blood. (Red marble is fp/env's most saturated
   * surface: the scenes keep it to what fp/env built it into — the glass surrounds, the wainscot's top course,
   * the checker of the aisle — and use no plain `red_marble_ashlar` bay, so blood stays the reddest thing.)
   */
  wall: WallStack;
  /** a bay with a stained-glass lancet (emissive), two tiles tall over the wainscot */
  window: WallStack;
  /** clustered column */
  column: WallStack;
  /** the east wall behind the altar: the rose window (emissive) at the top */
  apse: WallStack;
  /** crimson banners hung on the wall / rows of flagellant hooks */
  banners: WallStack;
  hooks: WallStack;
  /** checker marble (the aisle and the altar dais) */
  floor: FpTexture;
  /** checker marble with the blood channel running east–west (along x) */
  channel: FpTexture;
  /** plain flagstones under the pews */
  floorPlain: FpTexture;
  ceiling: FpTexture;
  wallHeight: number;
}

function tileOf(id: string, buf: PixelBuffer, emissive?: Uint8Array): FpTexture {
  const t: FpTexture = { id, buf };
  if (emissive && emissive.some((v) => v !== 0)) t.emissive = emissive;
  return t;
}

/** The feature tile raised on the base course: a 64 × 128 tile whose bottom 80 rows are the 1.25-unit wall. */
function onBase(id: string, feature: FpTexture, base: FpTexture, filler: FpTexture): FpTexture {
  // assets v2 (ADR 0036). A painted wall that is already a tall panel (64 × 128) IS the wall: its bottom rows
  // stand on the floor, nothing is stacked. A painted 64 × 64 tile is raised like a procedural one, but never
  // onto procedural stone: without a painted base course / filler of its own it repeats itself.
  if (feature.authored && (feature.buf.w !== TEX || feature.buf.h !== TEX)) return { ...feature, id: `${id}_v2` };
  if (feature.authored) {
    if (!base.authored) base = feature;
    if (!filler.authored) filler = feature;
    id = `${id}_v2`;
  }
  const COURSE = 16;
  // rows from the top: 48 of filler (above a 1.25 wall: only a taller wall would show them), the feature, the course
  const raise = (f: { buf: PixelBuffer; emissive?: Uint8Array }): { buf: PixelBuffer; emissive: Uint8Array } => {
    const buf = new PixelBuffer(TEX, TEX * 2);
    const em = new Uint8Array(TEX * TEX * 2);
    buf.blit(filler.buf.crop(0, COURSE, TEX, TEX - COURSE), 0, 0);
    for (let y = 0; y < TEX; y++) {
      for (let x = 0; x < TEX; x++) {
        const d = (TEX - COURSE + y) * TEX + x;
        buf.data[d] = f.buf.data[y * TEX + x]!;
        if (f.emissive?.[y * TEX + x]) em[d] = 1;
      }
    }
    // a see-through feature keeps the course solid under it
    for (let y = 0; y < COURSE; y++) for (let x = 0; x < TEX; x++) buf.data[(2 * TEX - COURSE + y) * TEX + x] = base.buf.data[(base.buf.h - COURSE + y) * TEX + x]!;
    return { buf, emissive: em };
  };
  const still = raise(feature);
  const tile = tileOf(id, still.buf, still.emissive);
  if (feature.authored) tile.authored = true;
  // assets v2: an animated feature (a flame in a niche) stays animated on its raised panel, and keeps its halo
  if (feature.frames && feature.frames.length > 1 && feature.frames.every((f) => f.buf.w === TEX && f.buf.h === TEX)) {
    tile.frames = [still, ...feature.frames.slice(1).map(raise)];
    if (feature.fps !== undefined) tile.fps = feature.fps;
  }
  if (feature.glow) tile.glow = true;
  return tile;
}

/** A copy with every emissive texel put out (candle stubs gone cold). */
function snuffedTile(t: FpTexture): FpTexture {
  if (!t.emissive) return t;
  const buf = t.buf.clone();
  for (let i = 0; i < buf.data.length; i++) if (t.emissive[i]) buf.data[i] = PAL.stone[2]!;
  return { id: `${t.id}_dark`, buf, ...(t.authored ? { authored: true } : {}) };
}

/** Rotate a square flat texture a quarter turn (what runs along y then runs along x). */
function quarterTurn(t: FpTexture): FpTexture {
  const n = t.buf.w;
  const turn = (f: { buf: PixelBuffer; emissive?: Uint8Array }): { buf: PixelBuffer; emissive?: Uint8Array } => {
    const buf = new PixelBuffer(n, n);
    const em = f.emissive ? new Uint8Array(n * n) : undefined;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        buf.data[y * n + x] = f.buf.data[x * n + (n - 1 - y)]!;
        if (em && f.emissive![x * n + (n - 1 - y)]) em[y * n + x] = 1;
      }
    }
    return em ? { buf, emissive: em } : { buf };
  };
  const still = turn(t);
  const out = tileOf(`${t.id}_ew`, still.buf, still.emissive);
  // assets v2: animated flats (water) turn with all their frames
  if (t.frames && t.frames.length > 1 && t.frames.every((f) => f.buf.w === n && f.buf.h === n)) {
    out.frames = [still, ...t.frames.slice(1).map(turn)];
    if (t.fps !== undefined) out.fps = t.fps;
  }
  if (t.glow) out.glow = true;
  if (t.authored) out.authored = true;
  return out;
}

/** Where fp/env baked the niche's candle flame (TEXTURE_FLAMES), as a place on a 1.25-unit wall face. */
function nicheFlameOf(niche?: FpTexture): { u: number; z: number } {
  // a painted niche (assets v2) burns where its emissive mask says: the middle of the mask's lowest row
  if (niche?.authored && niche.emissive) {
    const { w, h } = niche.buf;
    for (let y = h - 1; y >= 0; y--) {
      let sx = 0;
      let n = 0;
      for (let x = 0; x < w; x++) {
        if (niche.emissive[y * w + x]) {
          sx += x + 0.5;
          n++;
        }
      }
      // rows of the tile count from the wall's foot: the panel's bottom row is the floor line
      if (n > 0) return { u: sx / n / w, z: (h - y) / TEX };
    }
  }
  const f = TEXTURE_FLAMES.skull_niche?.[0] ?? { u: TEX / 2, v: 14 };
  return { u: f.u / TEX, z: 1.25 - f.v / TEX };
}

let ossuary: OssuaryTextures | undefined;
let cathedral: CathedralTextures | undefined;
// assets v2 (ADR 0036): what is derived here from the texture sets and the props follows the art set
onArtChange(() => {
  ossuary = undefined;
  cathedral = undefined;
  still.clear();
});

export function ossuaryTex(): OssuaryTextures {
  if (ossuary) return ossuary;
  const t = ossuaryTextures();
  const wall = (id: string, feature: FpTexture): WallStack => [onBase(`scene_${id}`, feature, t.catacomb_brick_base, t.catacomb_brick)];
  ossuary = {
    wall: wall('brick', t.catacomb_brick),
    bones: wall('bones', t.bone_wall),
    niche: wall('niche', t.skull_niche),
    nicheDark: wall('niche_dark', snuffedTile(t.skull_niche)),
    loculi: wall('loculi', t.loculi),
    pillar: wall('pillar', t.pillar),
    gate: wall('gate', t.iron_gate),
    door: wall('door', t.crypt_door),
    arch: wall('arch', t.arch_opening),
    floor: t.flagstone,
    floorAlt: t.flagstone_drain,
    ceiling: t.barrel_vault,
    ceilingAlt: t.ceiling_bones,
    wallHeight: 1.25,
    // env TEXTURE_FLAMES.skull_niche: a texel of the feature tile, which stands on the 0.25 course
    nicheFlame: nicheFlameOf(t.skull_niche),
  };
  return ossuary;
}

export function cathedralTex(): CathedralTextures {
  if (cathedral) return cathedral;
  const t = cathedralTextures();
  cathedral = {
    wall: [t.wainscot, t.blood_stained_ashlar],
    window: [t.wainscot, t.lancet_window],
    column: [t.column_cluster],
    apse: [t.wainscot, t.blood_stained_ashlar, t.rose_window],
    banners: [t.wainscot, t.banner_wall, t.blood_stained_ashlar],
    hooks: [t.wainscot, t.flagellant_hooks, t.blood_stained_ashlar],
    floor: t.checker_marble,
    channel: quarterTurn(t.blood_channel),
    floorPlain: ossuaryTextures().flagstone,
    ceiling: t.rib_vault,
    wallHeight: 3,
  };
  return cathedral;
}

// ---- props ------------------------------------------------------------------------------------------------------

/** Roles the scenes dress their rooms with → who paints them. */
const ENV_PROP: Partial<Record<ScenePropId, PropId>> = {
  bone_pile: 'bone_pile',
  skull_pile: 'skull_pyramid',
  coffin_lying: 'coffin',
  coffin_broken: 'coffin_broken',
  sconce: 'sconce_torch',
  candle_cluster: 'candle_cluster',
  chest_open: 'treasure_chest_open',
  chest: 'treasure_chest',
  weeping_saint: 'shrine',
  gibbet: 'gibbet_cage',
  chain: 'hanging_chain',
  pew: 'pew',
  altar: 'altar',
  candelabra: 'candelabra',
  banner: 'banner',
  censer: 'censer',
  hook: 'flagellant_hook',
};

export type ScenePropId =
  | DressingId
  | 'bone_pile'
  | 'skull_pile'
  | 'coffin_lying'
  | 'coffin_broken'
  | 'sconce'
  | 'candle_cluster'
  | 'chest'
  | 'chest_open'
  | 'weeping_saint'
  | 'gibbet'
  | 'chain'
  | 'pew'
  | 'altar'
  | 'candelabra'
  | 'banner'
  | 'censer'
  | 'hook';

/** Props whose emissive pixels are flames (the scene re-lights them with fx fire, by light band). */
const HAS_FLAMES: ReadonlySet<ScenePropId> = new Set<ScenePropId>(['sconce', 'candle_cluster', 'skull_pile', 'weeping_saint', 'altar', 'candelabra']);

export function hasFlames(id: ScenePropId): boolean {
  return HAS_FLAMES.has(id);
}

/**
 * A prop billboard authored for `pxPerUnit`. Origin: the floor point for standing props, the wall mount for the
 * sconce, the hanging point for chains / hooks / banners / cages / the censer.
 */
export function sceneProp(id: ScenePropId, pxPerUnit: number, tMs = 0, seed = 1, dungeon?: string): FpSprite {
  const env = ENV_PROP[id];
  if (!env) return v2PropSprite(id, pxPerUnit, tMs, [dungeon]) ?? dressing(id as DressingId, pxPerUnit, tMs, seed);
  // Props that sway or glint are re-rendered by fp/env per animation frame (its cache holds them). Everything that
  // does not move is kept here, so that churn never evicts a static prop (some cost several ms to repaint).
  // (a prop the v2 pack animates moves even where the procedural one stands still)
  if (tMs !== 0 && (PROP_INFO[env].animated || (v2PropDef(env, propPacks(env, dungeon))?.frames ?? 1) > 1)) return renderProp(env, pxPerUnit, tMs, dungeon);
  // (keyed by the dungeon it is staged in: the v2 pack may paint the same prop differently per dungeon)
  return still.get(`${dungeon ?? ''}:${env}:${pxPerUnit.toFixed(2)}`, () => renderProp(env, pxPerUnit, 0, dungeon));
}

/** The v2 packs a prop staged in `dungeon` is looked up in, in order (fp/env `renderProp`): there, then its home. */
const propPacks = (env: PropId, dungeon: string | undefined): readonly (string | undefined)[] => [dungeon, PROP_INFO[env].biome];

const still = new ArtCache<FpSprite>(1024);

export interface Wick {
  /** flame base relative to the prop's origin, world units */
  right: number;
  up: number;
  /** height of the flame the prop's painter drew (world units): tells a candle from a torch */
  h: number;
}

export interface FlameProp {
  /** the prop with its flames put out */
  sprite: FpSprite;
  wicks: readonly Wick[];
}

const split = new WeakMap<FpSprite, FlameProp>();

/** Split a prop with painted flames (its emissive pixels) into the cold body and the wick positions. */
export function splitFlames(lit: FpSprite): FlameProp {
  let out = split.get(lit);
  if (out) return out;
  const { w, h } = lit.buf;
  const em = lit.emissive;
  const found: (Wick & { area: number })[] = [];
  const buf = lit.buf.clone();
  if (em) {
    const seen = new Uint8Array(w * h);
    const stack: number[] = [];
    for (let i0 = 0; i0 < w * h; i0++) {
      if (!em[i0] || seen[i0]) continue;
      let minX = w;
      let maxX = 0;
      let minY = h;
      let maxY = 0;
      let area = 0;
      stack.push(i0);
      seen[i0] = 1;
      while (stack.length) {
        const i = stack.pop()!;
        area++;
        const x = i % w;
        const y = (i - x) / w;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        buf.data[i] = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const j = ny * w + nx;
            if (em[j] && !seen[j]) {
              seen[j] = 1;
              stack.push(j);
            }
          }
        }
      }
      // the base of the flame: the middle of its lowest rows
      let sx = 0;
      let n = 0;
      for (let x = minX; x <= maxX; x++) {
        if (em[maxY * w + x]) {
          sx += x + 0.5;
          n++;
        }
      }
      found.push({ right: ((n ? sx / n : (minX + maxX + 1) / 2) - lit.ox) / lit.pxPerUnit, up: (lit.oy - (maxY + 1)) / lit.pxPerUnit, h: (maxY - minY + 1) / lit.pxPerUnit, area });
    }
    // ink that only outlined a flame goes with it
    const d = buf.data;
    const solid = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < w && y < h && d[y * w + x]! >>> 24 !== 0 && d[y * w + x] !== INK;
    const orphans: number[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (d[y * w + x] !== INK) continue;
        if (!solid(x - 1, y) && !solid(x + 1, y) && !solid(x, y - 1) && !solid(x, y + 1)) orphans.push(y * w + x);
      }
    }
    for (const i of orphans) d[i] = 0;
  }
  // a pixel or two above a real flame is its spark, not another wick
  const biggest = found.reduce((m, f) => Math.max(m, f.area), 0);
  const wicks: Wick[] = found.filter((f) => f.area > 2 || biggest < 6).map(({ right, up, h: fh }) => ({ right, up, h: fh }));
  wicks.sort((a, b) => a.right - b.right);
  out = { sprite: { buf, ox: lit.ox, oy: lit.oy, pxPerUnit: lit.pxPerUnit, ...(lit.baked !== undefined ? { baked: lit.baked } : {}) }, wicks };
  split.set(lit, out);
  return out;
}

// ---- assets v2: props that burn (ADR 0036) -------------------------------------------------------------------------

export interface V2Fixture {
  /** the sheet's frame of this moment: its flames are painted in (emissive, with a halo) */
  lit: FpSprite;
  /** the same prop with its flames put out (its emissive pixels removed), for the dark light bands */
  cold: FpSprite;
  /** where it burns and like which legacy fire: the pack's `lights`, else the legacy prop's own */
  lights: readonly V2PropLight[];
}

/**
 * The v2 sheet of a burning prop, when the art set is v2 and the pack has it: the scene then shows the painted
 * flame (no fx flame is put on wicks) and lights it by the pack's lights. Null: the procedural fixture.
 */
export function v2Fixture(id: ScenePropId, pxPerUnit: number, tMs: number, dungeon?: string): V2Fixture | null {
  const env = ENV_PROP[id];
  const def = env ? v2PropDef(env, propPacks(env, dungeon)) : undefined;
  if (!env || !def) return null;
  const lit = v2PropSprite(env, pxPerUnit, tMs, propPacks(env, dungeon));
  const first = v2PropSprite(env, pxPerUnit, 0, propPacks(env, dungeon));
  if (!lit || !first) return null;
  return { lit, cold: splitFlames(first).sprite, lights: def.lights ?? PROP_INFO[env].lights };
}

/** A prop that burns: its cold body + where the flames go. (`sceneProp` gives the painter's own lit version.) */
export function flameProp(id: ScenePropId, pxPerUnit: number, seed = 1, dungeon?: string): FlameProp {
  const lit = sceneProp(id, pxPerUnit, 0, seed, dungeon);
  if (!HAS_FLAMES.has(id)) return { sprite: lit, wicks: [] };
  return splitFlames(lit);
}

// ---- enemies ----------------------------------------------------------------------------------------------------

export type SceneEnemyId = FpEnemyId;

export interface SceneEnemy {
  id: FpEnemyId;
  sprite: FpSprite;
  /** standing height (world units) */
  height: number;
  /** distance the sprite is authored for */
  dist: number;
  blood: 'fresh' | 'undead';
}

export function sceneEnemy(id: SceneEnemyId, rank: FpRank, state: FpEnemyState, tMs: number, seed = 0): SceneEnemy {
  return { id, sprite: renderFpEnemy(id, { rank, state, tMs, seed }), height: fpEnemyHeight(id), dist: fpEnemyDistance(id, rank), blood: fpEnemyBlood(id) };
}

export function sceneGib(id: SceneEnemyId, part: FpGibPart, rank: FpRank, rot = 0): FpSprite {
  return renderFpGib(id, part, rank, rot);
}
