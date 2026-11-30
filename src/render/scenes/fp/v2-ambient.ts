/**
 * The air of a v2 room (assets v2, ADR 0036): light you can see and what moves in it. Called by `place.ts` after a
 * place is staged, when the painted set is on — the legacy set stages nothing here.
 *
 *   shafts     light through the openings of the place — a grate in the vault, an open shaft to the sky, a glazed
 *              window — as a LIGHT PASS (v2/lighting `shaftPass`): what is seen through the shaft is lit by it.
 *              A dithered "shaft" billboard of the procedural art (`Stage.shafts`) is taken off the stage and
 *              shown as real light instead. `dust_motes` of the pack turn inside each shaft.
 *   glare      every flame that burns on the stage (`Stage.fires`) lifts what lies around it on screen
 *              (`glarePass`): the bloom that makes a light source read as one.
 *   fires      over a torch, a brazier or a camp fire the pack's `ember_drift` rises and `smoke_puff` climbs and
 *              thins; a bare procedural torch flame (a fixture the pack has no prop for) is the pack's
 *              `torch_flame`.
 *   water      in the Drowned Abbey drops fall from the vault and ring the puddles (`water_drip`).
 *
 * Everything is placed from what the stage already knows (its map, its fires, its shafts) and from the place's
 * seed: deterministic, nothing kept between frames. A sheet the pack does not have is simply not placed.
 */
import { LIGHT, type RGB } from '../../pixel/light';
import { PAL } from '../../pixel/palette';
import type { FpBillboard, FpLightEx, FpMap } from '../../fp/core';
import type { Stage, StageFire } from '../../fp/scenes/kit';
import type { FpSprite } from '../../fp/types';
import { frameAt, v2FxCel, v2FxDef } from '../../v2/cels';
import { glarePass, shaftPass, type V2Glare, type V2Shaft } from '../../v2/lighting';
import { v2Active } from '../../v2/store';

export interface AmbientOptions {
  /** the dungeon of the place (`ossuary`, `crimson_cathedral`, `drowned_abbey`) */
  dungeon: string;
  /** the place's seed: where its drips fall */
  seed: number;
  /** light meter 0..100: shafts and glare are what is left to see by when it runs out, so they do not fade with it */
  light: number;
  /**
   * A fight is (or may be) staged down the middle of the place: light from the windows falls short of the lane the
   * fan stands in, so no beam is drawn across a creature the player must read.
   */
  lane?: boolean;
}

/** The light that falls into each dungeon from outside. */
const OUTER_LIGHT: Record<string, RGB> = { ossuary: LIGHT.moon, crimson_cathedral: LIGHT.blood, drowned_abbey: LIGHT.ghost };
/** The lit air of a shaft in that light (v2/lighting `V2Shaft.haze`): thin and dense. */
const HAZE: Record<string, readonly [number, number]> = {
  ossuary: [PAL.night[4]!, PAL.night[6]!],
  crimson_cathedral: [PAL.blood[3]!, PAL.blood[5]!],
  drowned_abbey: [PAL.teal[3]!, PAL.teal[5]!],
};
/** Dungeons whose vault is cracked: how many shafts fall through it into a room. */
const CRACKS: Record<string, number> = { ossuary: 2, drowned_abbey: 1 };

/** Numbers of the ambience, in one place. */
export const V2_AMBIENT = {
  /** a shaft under a grate: half widths at the grate and on the floor (world units), light on its axis */
  grate: { r0: 0.2, r1: 0.42, strength: 0.95, rays: 3 },
  /** a shaft from a window: where it lands (cells into the room), widths, light */
  window: { reach: 1.15, laneReach: 0.62, r0: 0.18, r1: 0.4, strength: 0.8, rays: 2, density: 0.38 },
  /**
   * a shaft through a crack of the vault (the catacombs and the drowned vaults let the night in where no grate
   * was built): how far ahead of the eye they may fall, how far to the side (outside the lane a fight stands in),
   * widths, light, and the pool where it lands
   */
  crack: { ahead: [2.5, 4.9], side: [1.1, 1.34], lean: 0.42, r0: 0.08, r1: 0.3, strength: 0.85, rays: 2, pool: 0.9, poolRadius: 0.85, density: 0.55 },
  /** glare per kind of fire: radius (world units) and light at the flame */
  glare: { torch: [0.5, 0.85], brazier: [0.55, 0.85], campfire: [0.62, 0.9], candle: [0.26, 0.6] } as Record<StageFire['kind'], readonly [number, number]>,
  /** most shafts / glares staged in one frame (the nearest are kept) */
  maxShafts: 6,
  maxGlares: 8,
  /** how far above a flame its embers and its smoke begin (world units) */
  emberLift: 0.2,
  smokeLift: 0.3,
  smokeRise: 0.6,
  smokeMs: 2600,
} as const;

interface Opening {
  /** top of the shaft */
  x0: number;
  y0: number;
  z0: number;
  /** where it lands */
  x1: number;
  y1: number;
  kind: 'grate' | 'sky' | 'window';
}

const openings = new WeakMap<FpMap, Opening[]>();

/**
 * The openings of a map that let light in, found from its textures: a ceiling tile that is a grate (`…:oculus`,
 * `grate`), a cell open to the sky, a wall tile that is a glazed window (an id with `window` and an emissive
 * mask). Painted tiles of the pack keep the id of the tile they replace (`v2_<dungeon>_<id>`), so this holds for
 * both sets of textures.
 */
export function mapOpenings(map: FpMap, reach: number = V2_AMBIENT.window.reach): readonly Opening[] {
  if (reach !== V2_AMBIENT.window.reach) return findOpenings(map, reach);
  let out = openings.get(map);
  if (!out) openings.set(map, (out = findOpenings(map, reach)));
  return out;
}

const shortOpenings = new WeakMap<FpMap, Opening[]>();

function findOpenings(map: FpMap, reach: number): Opening[] {
  if (reach !== V2_AMBIENT.window.reach) {
    const hit = shortOpenings.get(map);
    if (hit) return hit;
  }
  const out: Opening[] = [];
  const { w, h } = map;
  const top = map.ceilingHeight;
  for (let cy = 0; cy < h; cy++) {
    for (let cx = 0; cx < w; cx++) {
      const i = cy * w + cx;
      if (map.walls[i] === 0) {
        if (map.floors[i] === 0) continue;
        const ceil = map.ceilings[i]!;
        const id = ceil === 0 ? null : (map.flatMaterials[ceil]?.id ?? '');
        if (id === null) out.push({ x0: cx + 0.5, y0: cy + 0.5, z0: top, x1: cx + 0.42, y1: cy + 0.5, kind: 'sky' });
        else if (/oculus|grate/.test(id)) out.push({ x0: cx + 0.5, y0: cy + 0.5, z0: top, x1: cx + 0.3, y1: cy + 0.2, kind: 'grate' });
        continue;
      }
      const mat = map.wallMaterials[map.walls[i]!];
      const k = mat ? mat.tiles.findIndex((t) => (t.emissive !== undefined && /window/.test(t.id)) || /grille/.test(t.id)) : -1;
      if (!mat || k < 0) continue;
      // the glass is in tile k of the stack (a tile is one unit tall); it shines into every open cell it faces
      const z0 = Math.min(map.wallHeight - 0.25, k + 0.55);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || map.walls[ny * w + nx] !== 0 || map.floors[ny * w + nx] === 0) continue;
        const fx = cx + 0.5 + dx * 0.5;
        const fy = cy + 0.5 + dy * 0.5;
        out.push({ x0: fx + dx * 0.04, y0: fy + dy * 0.04, z0, x1: fx + dx * reach, y1: fy + dy * reach, kind: 'window' });
      }
    }
  }
  if (reach !== V2_AMBIENT.window.reach) shortOpenings.set(map, out);
  return out;
}

const rebased = new WeakMap<FpSprite, FpSprite>();

/** A cel of the pack standing on another origin row (the flame sheet is anchored at its middle; a wick wants its base). */
function standing(cel: FpSprite, oy: number): FpSprite {
  let s = rebased.get(cel);
  if (!s) rebased.set(cel, (s = { ...cel, oy }));
  return s;
}

/** Row of the flame's base in a `torch_flame` cel (96 × 96, painted to stand at y 72). */
const TORCH_FLAME_BASE = 72;
/** Height of the painted flame (world units at its own scale: 40 px of 144). */
const TORCH_FLAME_UNITS = 40 / 144;

const hash = (a: number, b: number): number => {
  let h = (Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};

/**
 * Stage the ambience of a v2 place for this frame (see the head of the file). Returns what it placed, for tools
 * and tests. Does nothing under the legacy set.
 */
export function stageV2Ambient(st: Stage, o: AmbientOptions): { shafts: number; glares: number; sprites: number } {
  const placed = { shafts: 0, glares: 0, sprites: 0 };
  if (!v2Active()) return placed;
  const t = st.tMs;
  const outer = OUTER_LIGHT[o.dungeon] ?? LIGHT.moon;
  const haze = HAZE[o.dungeon] ?? HAZE.ossuary!;
  const put = (id: string, x: number, y: number, z: number, tMs: number, extra: Partial<FpBillboard> = {}, base?: number): boolean => {
    const def = v2FxDef(id);
    const cel = def ? v2FxCel(id, def.loop ? frameAt(def.frames, def.fps, tMs) : Math.min(def.frames - 1, Math.max(0, Math.floor((tMs * def.fps) / 1000)))) : null;
    if (!cel) return false;
    st.sprites.push({ sprite: base === undefined ? cel : standing(cel, base), x, y, z, ...extra });
    placed.sprites++;
    return true;
  };

  // ---- shafts ----------------------------------------------------------------------------------------------------
  const shafts: V2Shaft[] = [];
  const motes = (s: V2Shaft, seed: number): void => {
    // two clouds of motes in the shaft: one high, one low, turning at their own pace
    for (const [u, k] of [[0.3, 0], [0.68, 1]] as const) {
      const x = s.x0 + (s.x1 - s.x0) * u;
      const y = s.y0 + (s.y1 - s.y0) * u;
      const z = s.z0 + (s.z1 - s.z0) * u;
      // far shafts are small on screen: the motes are drawn larger there so some survive the distance
      const scale = Math.max(1, Math.min(2.5, st.depth(x, y) / 2.4));
      put('dust_motes', x, y, z, t + seed * 911 + k * 1300, { scale });
    }
  };
  // what the procedural art shows as a dithered sprite is real light here
  if (st.shafts.length > 0) {
    for (const leg of st.shafts) {
      const i = st.sprites.indexOf(leg.billboard);
      if (i >= 0) st.sprites.splice(i, 1);
      const topAt = st.shift(leg.x, leg.y, -leg.lean);
      const g = V2_AMBIENT.grate;
      const s: V2Shaft = { x0: topAt.x, y0: topAt.y, z0: leg.top, x1: leg.x, y1: leg.y, z1: 0, r0: g.r0, r1: g.r1, color: leg.tint === 'blood' ? LIGHT.blood : outer, strength: g.strength, rays: g.rays, seed: 3, haze: leg.tint === 'blood' ? HAZE.crimson_cathedral! : haze };
      shafts.push(s);
    }
  }
  for (const op of mapOpenings(st.map, o.lane ? V2_AMBIENT.window.laneReach : V2_AMBIENT.window.reach)) {
    // (a grate the place already gave a shaft is not given a second one)
    if (op.kind !== 'window' && shafts.some((s) => Math.abs(s.x0 - op.x0) < 1 && Math.abs(s.y0 - op.y0) < 1)) continue;
    const n = op.kind === 'window' ? V2_AMBIENT.window : V2_AMBIENT.grate;
    shafts.push({ x0: op.x0, y0: op.y0, z0: op.z0, x1: op.x1, y1: op.y1, z1: 0, r0: n.r0, r1: n.r1, color: outer, strength: n.strength * (op.kind === 'sky' ? 1.2 : 1), rays: n.rays, seed: Math.round(op.x0 * 7 + op.y0 * 13), haze, ...(op.kind === 'window' ? { density: V2_AMBIENT.window.density } : {}) });
  }
  // cracks of the vault: seeded by the place, on the flanks of the hall, leaning in from the wall side
  const cracks = CRACKS[o.dungeon] ?? 0;
  const pools: V2Shaft[] = [];
  if (cracks > 0) {
    const c = V2_AMBIENT.crack;
    const cam = st.camera;
    const fx = Math.cos(cam.angle);
    const fy = Math.sin(cam.angle);
    const open = (x: number, y: number): boolean => {
      const cx = Math.floor(x);
      const cy = Math.floor(y);
      return cx >= 0 && cy >= 0 && cx < st.map.w && cy < st.map.h && st.map.walls[cy * st.map.w + cx] === 0 && st.map.floors[cy * st.map.w + cx] !== 0 && st.map.ceilings[cy * st.map.w + cx] !== 0;
    };
    for (let k = 0; k < cracks; k++) {
      const ahead = c.ahead[0] + (c.ahead[1] - c.ahead[0]) * ((k + hash(o.seed, k * 5 + 11)) / cracks);
      const sign = hash(o.seed, k * 5 + 12) < 0.5 ? -1 : 1;
      const side = sign * (c.side[0] + (c.side[1] - c.side[0]) * hash(o.seed, k * 5 + 13));
      const x1 = cam.x + fx * ahead - fy * side;
      const y1 = cam.y + fy * ahead + fx * side;
      const x0 = cam.x + fx * (ahead + 0.15) - fy * (side + sign * c.lean);
      const y0 = cam.y + fy * (ahead + 0.15) + fx * (side + sign * c.lean);
      if (!open(x1, y1)) continue;
      const s: V2Shaft = { x0, y0, z0: st.map.ceilingHeight, x1, y1, z1: 0, r0: c.r0, r1: c.r1, color: outer, strength: c.strength, rays: c.rays, seed: k * 7 + 5, haze, density: c.density };
      shafts.push(s);
      pools.push(s);
    }
  }
  // where a crack's light lands it lies on the floor as a small cold pool
  for (const s of pools) st.lights.push({ x: s.x1, y: s.y1, z: 0.12, radius: V2_AMBIENT.crack.poolRadius, color: outer, intensity: V2_AMBIENT.crack.pool, shadow: false, falloff: 1.5 } as FpLightEx);
  if (shafts.length > 0) {
    // the nearest ones in front of the eye
    const seen = shafts.filter((s) => st.depth(s.x1, s.y1) > 0.4 || st.depth(s.x0, s.y0) > 0.4).sort((a, b) => st.depth(a.x1, a.y1) - st.depth(b.x1, b.y1)).slice(0, V2_AMBIENT.maxShafts);
    if (seen.length > 0) {
      st.passes.push(shaftPass(seen));
      placed.shafts = seen.length;
      seen.forEach((s, k) => motes(s, k + 1));
    }
  }

  // ---- fires -----------------------------------------------------------------------------------------------------
  const glares: V2Glare[] = [];
  for (const f of st.fires) {
    if (f.level <= 0) continue;
    const [radius, power] = V2_AMBIENT.glare[f.kind];
    const candle = f.kind === 'candle';
    const tall = candle ? 0.04 : f.kind === 'campfire' ? 0.16 : 0.12;
    glares.push({ x: f.x, y: f.y, z: f.z + tall, radius, color: candle ? LIGHT.candle : LIGHT.torch, strength: power * (0.5 + 0.5 * f.level), seed: f.seed });
    if (candle) continue;
    // a bare procedural torch flame: the pack's own flame
    if (f.flame && f.kind === 'torch') {
      const def = v2FxDef('torch_flame');
      const cel = def ? v2FxCel('torch_flame', frameAt(def.frames, def.fps, t + f.seed * 131)) : null;
      if (cel) {
        const was = f.flame.sprite;
        const units = (was.buf.h / was.pxPerUnit) * (f.flame.scale ?? 1);
        f.flame.sprite = standing(cel, TORCH_FLAME_BASE);
        f.flame.scale = Math.max(0.35, Math.min(1.5, units / TORCH_FLAME_UNITS));
      }
    }
    const toward = st.shift(f.x, f.y, 0, 0.012);
    put('ember_drift', toward.x, toward.y, f.z + V2_AMBIENT.emberLift + tall, t + f.seed * 173, { scale: f.kind === 'campfire' ? 0.9 : 0.6 });
    // smoke: two puffs climbing from the flame, each growing and thinning as it goes
    const smoke = v2FxDef('smoke_puff');
    if (smoke) {
      for (let k = 0; k < 2; k++) {
        const u = (((t + f.seed * 397) / V2_AMBIENT.smokeMs + k * 0.5) % 1 + 1) % 1;
        const cel = v2FxCel('smoke_puff', Math.min(smoke.frames - 1, Math.floor(u * smoke.frames)));
        if (!cel) continue;
        const back = st.shift(f.x, f.y, (hash(f.seed, k) - 0.5) * 0.08, -0.02);
        st.sprites.push({ sprite: cel, x: back.x, y: back.y, z: f.z + tall + V2_AMBIENT.smokeLift + V2_AMBIENT.smokeRise * u, scale: (f.kind === 'campfire' ? 0.75 : 0.45) * (0.7 + 0.6 * u), dither: 0.75 * (1 - u) });
        placed.sprites++;
      }
    }
  }
  if (glares.length > 0) {
    const seen = glares.filter((g) => st.depth(g.x, g.y) > 0.15).sort((a, b) => st.depth(a.x, a.y) - st.depth(b.x, b.y)).slice(0, V2_AMBIENT.maxGlares);
    if (seen.length > 0) {
      st.passes.push(glarePass(seen));
      placed.glares = seen.length;
    }
  }

  // ---- water -----------------------------------------------------------------------------------------------------
  if (o.dungeon === 'drowned_abbey' && v2FxDef('water_drip')) {
    const cam = st.camera;
    const fx = Math.cos(cam.angle);
    const fy = Math.sin(cam.angle);
    for (let k = 0; k < 3; k++) {
      // along the hall's flanks, clear of the lane a fight stands in
      const ahead = 1.9 + k * 1.55 + hash(o.seed, k * 3 + 1) * 0.8;
      const side = (k % 2 ? 1 : -1) * (1.15 + hash(o.seed, k * 3 + 2) * 0.45);
      const x = cam.x + fx * ahead - fy * side;
      const y = cam.y + fy * ahead + fx * side;
      const cx = Math.floor(x);
      const cy = Math.floor(y);
      if (cx < 0 || cy < 0 || cx >= st.map.w || cy >= st.map.h || st.map.walls[cy * st.map.w + cx] !== 0) continue;
      put('water_drip', x, y, 0, t + Math.floor(hash(o.seed, k * 3 + 3) * 4000));
    }
  }
  return placed;
}
