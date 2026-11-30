// Traversable room dioramas. The floor, ribs, furniture, light pools and tide marks all share the raycast camera.
import { v2PropSprite, v2Texture } from '../../v2/cels';
import { onArtChange } from '../../v2/store';
import { ROOM_TYPES, type RoomType } from '../../../data/ids';
import { PixelBuffer } from '../../pixel/buffer';
import { LIGHT, type RGB } from '../../pixel/light';
import { PAL } from '../../pixel/palette';
import { hash3 } from '../../pixel/prng';
import { FACING, FOG, buildFpMap, type FpCamera, type FpLightEx, type FpMap } from '../core';
import { aged, moonGrate } from '../env/weathering';
import { aisle } from '../env/pavements';
import { fitting, type Fitting } from './rooms-furnishings';
import { abbeyTextures } from '../env/abbey';
import { TEX, type FpDecals, type FpTexture } from '../types';
import { cathedralTex, ossuaryTex } from './assets';
import { lightShaft } from './dressing';
import { Stage } from './kit';
import { carving, choirScreen, type Carving } from './rooms-carvings';
import type { FpSceneDef } from './scene';

export const PLACE_BIOMES = ['ossuary', 'crimson_cathedral', 'drowned_abbey'] as const;
export type PlaceBiome = (typeof PLACE_BIOMES)[number];
export const PLACE_CAMERA: FpCamera = { x: 1.35, y: 3.5, angle: FACING.e, horizon: 151 };
export const placeFog = (b: PlaceBiome) => ({
  ...FOG.ossuary,
  start: 2.6,
  end: 7.9,
  max: 0.88,
  color: b === 'crimson_cathedral' ? PAL.violet[1]! : PAL.night[2]!,
});
const maps = new Map<string, FpMap>();
// assets v2 (ADR 0036): maps hold textures; another art set, other maps
onArtChange(() => maps.clear());
const length: Record<RoomType, number> = {
  combat: 8,
  elite: 8,
  treasure: 6,
  curio: 7,
  trap: 8,
  shrine: 7,
  rest: 6,
  merchant: 7,
  event: 8,
  exit: 8,
  boss: 9,
};
const grated = (b: PlaceBiome, r: RoomType, variant: number) =>
  b === 'ossuary' && !['rest', 'merchant', 'curio'].includes(r) && (ROOM_TYPES.indexOf(r) + variant) % 3 !== 1;
// The unchanged authored floor is significant: water keeps its animation in the nave.
const aisleId: Partial<Record<RoomType, string>> = {
  trap: 'aisle_trap', rest: 'aisle_walkboard', merchant: 'aisle_walkboard',
  boss: 'aisle_inlay', shrine: 'aisle_inlay', elite: 'aisle_inlay', exit: 'aisle_steps',
};
/**
 * assets v2 (ADR 0036): a painted floor tile laid over the floor under it. A tile without clear texels is itself
 * (it covers the floor); one WITH them (planks over water, a grating) shows the floor through its gaps — every
 * frame of an animated floor, so the water keeps moving between the boards. The tile's own frames, if it has
 * any, play over a still floor.
 */
export function laidOver(top: FpTexture, under: FpTexture): FpTexture {
  const n = top.buf.w * top.buf.h;
  let clear = false;
  for (let i = 0; i < n && !clear; i++) clear = top.buf.data[i]! >>> 24 === 0;
  if (!clear || under.buf.w !== top.buf.w || under.buf.h !== top.buf.h) return top;
  const lay = (t: { buf: PixelBuffer; emissive?: Uint8Array }, u: { buf: PixelBuffer; emissive?: Uint8Array }): { buf: PixelBuffer; emissive?: Uint8Array } => {
    const buf = u.buf.clone();
    let em: Uint8Array | undefined;
    for (let i = 0; i < n; i++) {
      const c = t.buf.data[i]!;
      const over = c >>> 24 !== 0;
      if (over) buf.data[i] = c;
      if (over ? t.emissive?.[i] : u.emissive?.[i]) (em ??= new Uint8Array(n))[i] = 1;
    }
    return em ? { buf, emissive: em } : { buf };
  };
  const whole = (f: { buf: PixelBuffer }): boolean => f.buf.w === top.buf.w && f.buf.h === top.buf.h;
  const moving = under.frames && under.frames.length > 1 && under.frames.every(whole) ? under : top.frames && top.frames.length > 1 && top.frames.every(whole) ? top : undefined;
  const still = lay(top, under);
  const out: FpTexture = { id: `${top.id}:over:${under.id}`, buf: still.buf, authored: true };
  if (still.emissive) out.emissive = still.emissive;
  if (moving) {
    out.frames = [still, ...moving.frames!.slice(1).map((f) => (moving === under ? lay(top, f) : lay(f, under)))];
    if (moving.fps !== undefined) out.fps = moving.fps;
  }
  if (top.glow || under.glow) out.glow = true;
  return out;
}

function placeMap(b: PlaceBiome, r: RoomType, w: number, variant: number) {
  const key = `${b}:${r}:${w}:${variant}`,
    old = maps.get(key);
  if (old) return old;
  const o = ossuaryTex(),
    c = cathedralTex(),
    a = abbeyTextures(),
    oss = b === 'ossuary',
    cat = b === 'crimson_cathedral';
  const wall = oss ? o.wall : cat ? c.wall : [a.limpet_course, a.tidal_ashlar],
    window = oss ? o.loculi : cat ? c.window : [a.limpet_course, a.choir_grille];
  const apse = oss ? (r === 'exit' || r === 'treasure' ? o.door : o.niche) : cat ? (r === 'event' ? c.banners : c.apse) : window,
    pier = oss ? o.bones : cat ? c.column : [a.limpet_course, a.tidal_ashlar];
  const rows = Array.from({ length: 7 }, (_, y) =>
    Array.from({ length: w + 1 }, (_, x) => {
      if (x === 0 || y === 0 || y === 6) return '#';
      if (x === w) return y === 3 ? 'A' : y % 2 === 0 ? 'P' : 'W';
      if (y === 1 || y === 5) {
        // Entrance fans outward into the cavity: no isolated wall edge splitting the front light pool.
        if (x <= 2) return '.';
        if (r === 'elite' || r === 'boss') return x === 3 || x === w - 2 ? 'P' : '.'; // open arena, corner piers
        if (r === 'rest') return y === 1 ? '#' : '.'; // camp under one eave, open eastern flank
        if (r === 'merchant') return y === 5 ? 'P' : x % 3 === 0 ? 'W' : '.';
        if (r === 'curio') return x % 2 ? 'W' : 'P';
        if (r === 'trap') return x % 3 === 0 ? 'P' : '#';
        if (x === w - 2) return 'P';
        if ((x + variant + (y === 1 ? 0 : variant >> 1)) % 2 === 1) return 'W';
        if (r !== 'shrine' && r !== 'event') return '#';
      }
      if (r === 'exit' && x === w - 1 && y === 3) return 'u';
      if (grated(b, r, variant) && x === w - 1 && y === 4) return 'o';
      // Pilgrims salvage only enough planks to keep the fire and blankets dry. Let the
      // traveller approach over the native floor rather than a runway from the doorway.
      if (r === 'rest') return x === w - 2 && y === 3 ? 'c' : '.';
      return y === 3 ? 'c' : '.';
    }).join(''),
  );
  const floor = aged(oss ? o.floor : cat ? c.floor : a.flooded_flags, cat ? 2 : 1),
    ceiling = aged(oss ? o.ceiling : cat ? c.ceiling : a.cistern_vault, 2);
  const path = cat && ['boss', 'shrine', 'combat', 'elite'].includes(r) ? aged(c.channel, 1) : floor;
  const id = aisleId[r];
  // a painted aisle tile with clear texels is laid OVER the floor (an animated floor keeps moving in its gaps)
  const painted = id ? v2Texture(b, id, true) : undefined;
  const pavement = (painted && laidOver(painted, path)) || (path.authored && !id ? path : aisle(path, r));
  const map = buildFpMap({
    rows,
    legend: {
      '#': { wall: wall.map((t) => aged(t, 2, true)) },
      P: { wall: pier.map((t) => aged(t, 2, true)) },
      W: { wall: window.map((t) => aged(t, 1, true)) },
      A: { wall: apse },
      c: { floor: pavement },
      o: { ceiling: moonGrate(ceiling) },
      u: { ceiling: null },
    },
    floor,
    ceiling,
    wallHeight:
      r === 'rest' || r === 'treasure'
        ? 1.6
        : r === 'trap'
          ? 1.85
          : r === 'elite' || r === 'boss'
            ? cat
              ? 2.85
              : 2.3
            : oss
              ? 1.75
              : cat
                ? 2.75
                : 2,
  });
  maps.set(key, map);
  return map;
}
const titles: Record<RoomType, string> = {
  combat: 'Watch of the condemned',
  elite: 'Carcer of the iron judge',
  treasure: 'Confiscated tithes',
  curio: 'Scriptorium of erased names',
  trap: 'The stake gallery',
  shrine: 'Our Lady of the last vigil',
  rest: 'The pilgrim’s shelter',
  merchant: 'The pawnbroker’s bench',
  event: 'Office of the dead',
  exit: 'Gate of absolution',
  boss: 'Throne of the last sacrament',
};
export interface PlaceState {
  seed?: number;
  variant?: number;
  detail?: { opened?: boolean; used?: boolean; sprung?: boolean; cleared?: boolean; boss?: string; curio?: string };
  /** The game supplies its carried light after staging. */
  heroLight?: false;
  /** Default reserves all four battle ranks; galleries can move dressing forward. */
  combatLane?: boolean;
  heroColor?: RGB;
  /** cumulative blood, normalized 0..1 */ gore?: number;
}
const decalCache = new Map<string, FpDecals>();
type Footprint = readonly [x: number, y: number, radius: number];
function grounded(st: Stage, key: string, blood: number, footprints: readonly Footprint[], candle?: Footprint) {
  const band = Math.round(Math.max(0, Math.min(1, blood)) * 4),
    k = `${key}:${band}`;
  const saved = decalCache.get(k);
  if (saved) {
    st.decals = saved;
    return;
  }
  const f = new PixelBuffer(st.map.w * TEX, st.map.h * TEX);
  // Wall/floor creases in world coordinates, so the vanishing point and parallax stay correct.
  const m = st.map;
  for (let cy = 1; cy < m.h - 1; cy++)
    for (let cx = 1; cx < m.w - 1; cx++) {
      const at = cy * m.w + cx;
      if (m.walls[at]) continue;
      const tx = cx * TEX,
        ty = cy * TEX;
      if (m.walls[at - m.w]) f.fillRect(tx, ty, TEX, 3, PAL.night[1]!);
      if (m.walls[at + m.w]) f.fillRect(tx, ty + TEX - 3, TEX, 3, PAL.night[1]!);
      if (m.walls[at + 1]) f.fillRect(tx + TEX - 3, ty, 3, TEX, PAL.night[1]!);
    }
  // Wax and ochre sediment catch the warm candle light; on the tidal floor this breaks into ripples.
  const wet = key.startsWith('drowned');
  if (candle)
    for (let dx = -24; dx <= 22; dx++)
      for (let dy = -27; dy <= 27; dy++) {
        const r = (dx / 24) ** 2 + (dy / 27) ** 2,
          n = hash3(dx >> 2, dy >> 1, 4) % 10;
        if (r + n * 0.045 < 0.91 && (wet ? (dx + 51) % 6 < 2 : n < 7))
          f.set(candle[0] * TEX + dx, candle[1] * TEX + dy, PAL.rust[r < 0.46 ? 4 : 2]!);
      }
  for (let i = 0; i < band * 7; i++) {
    const cx = 2 * TEX + (hash3(i, 6, 4) % ((st.map.w - 4) * TEX)),
      cy = 3 * TEX + (hash3(i, 2, 9) % TEX);
    const rx = 5 + (hash3(i, 4, 9) % 13),
      ry = 3 + (hash3(i, 2, 5) % 8);
    for (let y = -ry; y <= ry; y++)
      for (let x = -rx; x <= rx; x++) {
        const shear = (i % 2 ? 1 : -1) * x * 0.27,
          lobes = Math.sin(x * 0.41 + i) * 1.2 + Math.sin(x * 0.16 + i) * 2.2;
        const v = (x / rx) ** 2 + ((y - shear + lobes) / (ry * 0.58)) ** 2 + (hash3(x >> 1, y >> 1, i) % 22) * 0.016;
        if (v < 1)
          f.set(
            cx + x,
            cy + y,
            PAL.blood[v > 0.85 ? 2 : y === -Math.floor(ry * 0.65) && Math.abs(x) < 2 ? 7 : y < 0 && v > 0.63 ? 5 : 3]!,
          );
      }
  }
  for (let i = 0; i < band * 58; i++) {
    const tx = 2 * TEX + (hash3(i, 6, 4) % ((st.map.w - 4) * TEX)),
      ty = 3 * TEX + (hash3(i, 2, 9) % TEX) + Math.sin(i * 0.31) * 11;
    f.line(tx, ty, tx + 2 + (i % 5), ty + (i % 3) - 1, PAL.blood[2 + (i % 3)]!);
  }
  // Fixed footprints, not animated sprite bounds: cached decals are independent of first render time.
  for (const [x, y, rx] of footprints) {
    const sx = x * TEX,
      sy = y * TEX;
    f.fillEllipse(sx - rx * 0.45, sy - rx - 2, rx * 0.94, 2 * rx + 4, PAL.night[1]!);
    f.fillEllipse(sx - rx * 0.24, sy - rx, rx * 0.59, 2 * rx, PAL.stone[1]!);
  }
  st.decals = { floor: f };
  if (decalCache.size >= 18) decalCache.delete(decalCache.keys().next().value!);
  decalCache.set(k, st.decals);
}
export function stagePlace(b: PlaceBiome, r: RoomType, light: number, tMs: number, state: PlaceState = {}): Stage {
  const battle = state.combatLane !== false,
    detail = state.detail ?? {};
  let motif = 0;
  for (const ch of `${detail.boss ?? ''}:${detail.curio ?? ''}`) motif = (motif * 31 + ch.charCodeAt(0)) | 0;
  const variant =
    state.variant === undefined && state.seed === undefined && !detail.boss && !detail.curio
      ? 0
      : (state.variant ?? hash3(state.seed ?? 0, motif, 31)) & 3;
  const width = battle ? Math.max(9, length[r]) : length[r];
  const map = placeMap(b, r, width, variant),
    st = new Stage(map, PLACE_CAMERA, light, tMs, { dungeon: b }),
    end = width - 0.64,
    y = 3.5;
  const oss = b === 'ossuary',
    cat = b === 'crimson_cathedral',
    tide = !oss && !cat,
    h = map.wallHeight;
  if (state.heroLight !== false) st.hero(state.heroColor ?? LIGHT.lantern, { power: 0.45 });
  const object = (id: Carving, x: number, lane = 0) => st.put((p) => v2PropSprite(id, p, tMs, [b]) ?? carving(id, p, h * 100), x, y + lane);
  const arch = (x: number) => st.put((p) => v2PropSprite('choir_screen', p, tMs, [b]) ?? choirScreen(p, cat ? 'rust' : oss ? 'stone' : 'teal', Math.min(220, h * 100)), x, y);
  const install = (id: Fitting, x: number, lane = 0) => st.put((p) => v2PropSprite(id, p, tMs, [b]) ?? fitting(id, p), x, y + lane);
  const debrisLane = ((ROOM_TYPES.indexOf(r) + variant) % 2 ? -1 : 1) * (battle ? 1.55 : 1.06);
  const detailSeed = hash3(ROOM_TYPES.indexOf(r), variant, PLACE_BIOMES.indexOf(b));
  const debrisX = (battle ? 4.1 : 3.3) + (detailSeed % 17) * 0.067,
    debris = detailSeed % 4 !== 0;
  if (debris) object('fallen_masonry', debrisX, debrisLane);
  if (!battle && ['combat', 'shrine', 'boss', 'event', 'exit'].includes(r)) arch(3.05);
  if (['combat', 'elite', 'boss', 'shrine', 'exit'].includes(r)) arch(end - 0.15);
  // Each church has a different liturgical focus, framing the room's own activity.
  if (tide && r !== 'boss') object('tide_bell', end, 0.89);
  if (cat) st.prop('banner', end + 0.4, y + 0.92, h - 0.18);
  if (oss) st.prop('coffin_upright', end, y + 0.91);
  const x = battle ? 7.09 + variant * 0.065 : Math.min(4.28, end - 1.15);
  switch (r) {
    case 'combat':
      st.prop(detail.cleared ? 'coffin_lying' : 'coffin_broken', x, y - 0.67);
      st.prop('bone_pile', x + 0.4, y + 0.48);
      break;
    case 'elite':
      install('arena_standard', x, -0.94);
      install('arena_standard', x + 0.55, 0.94);
      st.prop('gibbet', x + 0.3, y - 0.52, h);
      object('stake_bed', x + 0.3, 0.58);
      break;
    case 'treasure':
      install('vault_screen', x + 0.5);
      st.prop('coin_pile', end - 0.45, y + 0.53);
      st.prop((detail.opened ?? !battle) ? 'chest_open' : 'chest', x, y);
      if (detail.opened ?? !battle) st.prop('coin_pile', x - 0.24, y - 0.28);
      st.prop('chalice', x - 0.31, y + 0.32);
      st.prop('chest', end, y - 0.75);
      break;
    case 'curio':
      install('reliquary_case', x);
      object('scriptorium', x + 0.3, 0.94);
      object('scriptorium', end, -0.98);
      st.prop('skull', x - 0.19, y - 0.43, 0);
      break;
    case 'trap':
      install('counterweight_blade', x + 0.1, -0.24);
      for (let i = 0; i < 3; i++)
        object(detail.sprung ? 'fallen_masonry' : 'stake_bed', x - 0.45 + i * 0.83, i % 2 ? 0.51 : -0.51);
      st.prop('hook', x + 0.3, y, h - 0.18);
      break;
    case 'shrine':
      st.fixture('weeping_saint', x + 0.25, y, 0, { guttering: true });
      st.prop(detail.used ? 'skull' : 'blood_bowl', x - 0.16, y - 0.57);
      break;
    case 'rest':
      install('sailcloth_shelter', x + 0.34, 0.53);
      if (!detail.used) st.flame('campfire', x, y - 0.22, 0, { pot: true, power: 1.4 });
      st.prop('bedroll', x + 0.15, y + 0.56);
      st.prop('ration', x - 0.33, y + 0.42);
      break;
    case 'merchant':
      install('mercers_booth', x);
      for (const side of [-1, 1])
        st.lights.push({
          x: x - 0.2,
          y: y + side * 0.59,
          z: 0.78,
          radius: 1.13,
          color: LIGHT.candle,
          intensity: 1.6,
          flicker: 0.08,
          seed: side + 3,
        });
      st.prop('ration', x - 0.012, y - 0.2, 0.45);
      st.prop('coin_pile', x, y + 0.27, 0.4);
      object('scriptorium', end, -0.48);
      break;
    case 'event':
      install('funeral_baldachin', x + 0.22);
      st.prop('skull', x, y - 0.24, 0.3);
      st.prop('coffin_lying', x, y);
      st.prop('censer', x + 0.1, y + 0.45, h - 0.25);
      st.fixture('candelabra', x + 0.24, y - 0.66);
      break;
    case 'exit':
      object('pilgrim_ladder', end + 0.12, 0.25);
      st.prop('candelabra', end, y - 0.67);
      break;
    case 'boss':
      if (tide) object('tide_bell', x + 1.1);
      else st.fixture('altar', x + 1.1, y, 0, { guttering: true, power: 1.2 });
      st.prop('blood_bowl', x, y - 0.65);
      st.prop('gibbet', x + 0.6, y + 0.75, h);
      break;
  }
  const candle: Footprint | undefined =
    r === 'rest' || r === 'trap' || r === 'merchant'
      ? undefined
      : [x - 0.09 + (detailSeed % 5) * 0.065, y + (detailSeed % 2 ? 1 : -1) * (0.61 + ((detailSeed >> 1) & 3) * 0.16), 8];
  if (candle) st.fixture('candle_cluster', candle[0], candle[1], 0, { seed: 2 + (detailSeed % 9), index: 0, guttering: true });
  st.sconce(end + 0.59, y - 0.74, 0.69, { seed: 4, power: 0.78 });
  if (light > 25) {
    const spill: FpLightEx = {
      x: end + 0.05,
      y: y - 0.74,
      z: 0.93,
      radius: 1.6,
      color: [1.4, 0.93, 0.56],
      intensity: 1.85,
      falloff: 1.45,
      shadow: false,
    };
    st.lights.push(spill);
    if (r === 'boss') st.lights.push({ x: x + 0.76, y, z: 0.66, radius: 1.8, color: LIGHT.candle, intensity: 2.1 });
  }
  const rayY = y + 0.32;
  if (grated(b, r, variant)) {
    const billboard = st.put((p) => lightShaft(p, h, -0.67, cat ? 'blood' : 'moon'), end + 0.12, rayY, 0, { emissive: true, alpha: 0.44 });
    // assets v2 (ADR 0036): say what this sprite stands for, so the painted set can show real light instead
    st.shafts.push({ billboard, x: end + 0.12, y: rayY, top: h, lean: -0.67, tint: cat ? 'blood' : 'moon' });
  }
  // The legacy centre-of-room red point floods every surface of a low vault.
  // Painted glass instead spills a little light just under each rear lancet
  // (the W cells at the east wall's y=1 and y=5). Never tint the aisle itself.
  if (cat && cathedralTex().window.some(t => t.authored && t.emissive)) {
    for (const windowY of [1.5, 5.5]) st.lights.push({
      x: width - 0.12, y: windowY, z: Math.min(h - 0.18, 1.75),
      radius: 1.08, color: [0.86, 0.48, 0.46], intensity: 0.52,
    });
  } else st.lights.push({
    x: end - 0.9,
    y: rayY,
    z: 0.78,
    color: cat ? LIGHT.blood : tide ? LIGHT.ghost : LIGHT.moon,
    radius: 2.2,
    intensity: 1.65,
  });
  st.fog({ x0: 4, y0: y - 1.2, x1: end, y1: y + 1.2 }, 4, 31, { strength: 0.55, z: 0.09 });
  const contacts: Record<RoomType, Footprint[]> = {
    combat: [
      [x, y - 0.67, 28],
      [x + 0.4, y + 0.48, 16],
    ],
    elite: [[x + 0.3, y + 0.58, 34]],
    treasure: [
      [x, y, 17],
      [x - 0.24, y - 0.28, 8],
      [x - 0.31, y + 0.32, 4],
      [end, y - 0.75, 16],
    ],
    curio: [
      [x, y, 31],
      [end, y - 0.98, 31],
    ],
    trap: [0, 1, 2].map((i) => [x - 0.45 + i * 0.83, y + (i % 2 ? 0.51 : -0.51), 34] as const),
    shrine: [
      [x + 0.25, y, 16],
      [x - 0.16, y - 0.57, 7],
    ],
    rest: [
      [x, y - 0.22, 19],
      [x + 0.15, y + 0.56, 26],
      [x - 0.33, y + 0.42, 9],
    ],
    merchant: [
      [x, y, 27],
      [end, y - 0.48, 31],
    ],
    event: [
      [x, y, 28],
      [x + 0.24, y - 0.66, 8],
    ],
    exit: [[end, y - 0.67, 8]],
    boss: [
      [x + 1.1, y, 36],
      [x, y - 0.65, 7],
    ],
  };
  grounded(
    st,
    `${b}:${r}:${battle}:${variant}`,
    state.gore ?? 0,
    [
      [end, y + 0.91, tide ? 29 : oss ? 13 : 3],
      ...(candle ? [candle] : []),
      ...(debris ? [[debrisX, y + debrisLane, 25] as const] : []),
      ...contacts[r],
    ],
    candle,
  );
  return st;
}
export const BATTLE_LANE_STUDY: FpSceneDef = {
  id: 'abbey_watch_crossing',
  label: 'Drowned Abbey · cleared watch station · battle staging with four unobstructed ranks',
  animated: false,
  compose(t) {
    return {
      scene: stagePlace('drowned_abbey', 'combat', 68, t, { detail: { cleared: true }, variant: 1 }).scene(
        placeFog('drowned_abbey'),
      ),
      overlay() {},
    };
  },
};
export const AMBIENCE_STUDIES: FpSceneDef[] = (
  [
    ['witchlight', 25, LIGHT.ghost, 0.35],
    ['blood_lantern', 77, LIGHT.blood, 1],
    ['cold_wick', 0, LIGHT.moon, 0],
  ] as const
).map(([id, light, heroColor, gore]) => ({
  id: `abbey_${id}`,
  label: `Abbey crossing · ${id.replaceAll('_', ' ')} · light ${light}`,
  animated: false,
  compose(t) {
    return {
      scene: stagePlace('drowned_abbey', 'combat', light, t, { heroColor, gore, combatLane: false }).scene(
        placeFog('drowned_abbey'),
      ),
      overlay() {},
    };
  },
}));
export const ATLAS_SCENES: FpSceneDef[] = PLACE_BIOMES.flatMap((b) =>
  ROOM_TYPES.map((r) => ({
    id: `${b}_${r}`,
    label: `${b.replaceAll('_', ' ')} · ${titles[r]}`,
    animated: false,
    compose(t: number) {
      const st = stagePlace(b, r, 55, t, { combatLane: false, gore: ['elite', 'trap', 'boss'].includes(r) ? 0.85 : 0.09 });
      return { scene: st.scene(placeFog(b)), overlay() {} };
    },
  })),
);
