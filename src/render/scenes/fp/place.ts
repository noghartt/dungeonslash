/**
 * Which place the first-person scenes show for the game state, and its staging for one frame.
 *
 * ADAPTER. The scenes ask `placeOf(state)` for a `PlaceSpec` and `stagePlace(spec, light, tMs, o)` for a `Stage`
 * (fp/scenes/kit) already framed for the game (640 × 360): map, camera, dressing, fixtures lit for the light band,
 * fog. They then add what is theirs: the hero's light, enemies, gore, effects. Behind it sit the room builders of
 * fp/env + fp/scenes (owner: env). Until its `stagePlace(biome, room, light, tMs, state)` atlas lands (board #10)
 * the halls below stand in: one hall per biome, dressed by room type and seed, with a prop-free lane down the
 * middle for the battle fan (RANK_DIST / RANK_LANE).
 */
import { bossForDepth } from '../../../data/dungeons';
import type { DungeonId, RoomType } from '../../../data/ids';
import type { GameState } from '../../../sim/types';
import { LIGHT, type RGB } from '../../pixel/light';
import { hash3 } from '../../pixel/prng';
import { FACING, FOG, buildFpMap, type FpCamera, type FpFog, type FpLightEx, type FpMap } from '../../fp/core';
import { cathedralTex, ossuaryTex } from '../../fp/scenes/assets';
import { Stage } from '../../fp/scenes/kit';
import { GAME_H, GAME_HORIZON, GAME_W } from './frame';

export interface PlaceSpec {
  dungeon: DungeonId;
  roomType: RoomType;
  depth: number;
  variant: number;
  seed: number;
  /** the room's own state: what the dressing shows */
  opened?: boolean;
  used?: boolean;
  sprung?: boolean;
  cleared?: boolean;
  curio?: string;
  boss?: string;
}

/** The place of the room the hero is in (between rooms: a corridor of the run's dungeon). */
export function placeOf(s: GameState, fallbackType: RoomType = 'combat'): PlaceSpec {
  const run = s.run;
  const room = run?.room ?? null;
  // the fight knows where it is fought (the same as the run's dungeon and depth in play)
  const where = room?.combat?.context;
  const dungeon = where?.dungeon ?? run?.dungeon ?? 'ossuary';
  const depth = where?.depth ?? run?.depth ?? 1;
  const bossFight = room?.combat?.combatants.find((c) => c.tier === 'boss' && c.side === 'enemy')?.defId;
  const roomType: RoomType = bossFight ? 'boss' : (room?.type ?? fallbackType);
  const spec: PlaceSpec = { dungeon, roomType, depth, variant: room?.variant ?? 0, seed: (room?.seed ?? run?.seed ?? 1) >>> 0 };
  const d = room?.detail;
  if (d?.type === 'treasure') spec.opened = d.opened;
  if (d?.type === 'curio') {
    spec.curio = d.curio;
    spec.used = d.searched;
  }
  if (d?.type === 'trap') spec.sprung = d.sprung;
  if (d?.type === 'shrine') spec.used = d.used !== null;
  if (d?.type === 'rest') spec.used = d.rested;
  if (room && (room.phase === 'loot' || room.phase === 'done') && (room.type === 'combat' || room.type === 'elite' || room.type === 'boss')) spec.cleared = true;
  if (roomType === 'boss') {
    try {
      spec.boss = bossFight ?? bossForDepth(dungeon, depth);
    } catch {
      /* no boss on this depth: the hall stays a hall */
    }
  }
  return spec;
}

export function placeKey(p: PlaceSpec): string {
  return `${p.dungeon}|${p.roomType}|${p.depth}|${p.variant}|${p.seed}|${p.opened ? 1 : 0}${p.used ? 1 : 0}${p.sprung ? 1 : 0}${p.cleared ? 1 : 0}|${p.curio ?? ''}|${p.boss ?? ''}`;
}

export interface PlaceOptions {
  /** colour of the light the hero carries (fixtures may answer it) */
  heroColor?: RGB;
  /** how much old blood lies about, 0..1 */
  gore?: number;
}

/** Where the camera stands in a stand-in hall: in the doorway, looking east down the lane. */
const HALL_CAMERA: FpCamera = { x: 1.3, y: 3.5, angle: FACING.e, horizon: GAME_HORIZON, cx: GAME_W / 2 };

const maps = new Map<string, FpMap>();
const rnd = (seed: number, i: number, n: number): number => hash3(i, seed & 0xffff, (seed >>> 16) + 17) % n;

function ossuaryHall(p: PlaceSpec): FpMap {
  const key = `o|${p.seed}|${p.roomType}`;
  let m = maps.get(key);
  if (m) return m;
  const t = ossuaryTex();
  const faces = 'BLNB#LBN';
  const wallRow = (k: number): string => `#${Array.from({ length: 8 }, (_, i) => faces[rnd(p.seed, i + k * 11, faces.length)]).join('')}#`;
  const open = (k: number): string => {
    const cells = Array.from({ length: 8 }, () => '.');
    // a pier beyond the last rank, on some seeds
    if (rnd(p.seed, 40 + k, 3) === 0) cells[5 + rnd(p.seed, 50 + k, 2)] = 'P';
    return `#${cells.join('')}#`;
  };
  const mid = `#${'.'.repeat(3)}${rnd(p.seed, 60, 2) ? 'd' : '.'}${'.'.repeat(4)}${p.roomType === 'exit' ? 'G' : 'D'}`;
  m = buildFpMap({
    rows: ['##########', wallRow(1), open(1), mid, open(2), wallRow(2), '##########'],
    legend: { '#': { wall: t.wall }, B: { wall: t.bones }, N: { wall: t.niche }, L: { wall: t.loculi }, P: { wall: t.pillar }, D: { wall: t.door }, G: { wall: t.gate }, d: { floor: t.floorAlt } },
    floor: t.floor,
    ceiling: t.ceiling,
    wallHeight: t.wallHeight,
  });
  maps.set(key, m);
  return m;
}

function cathedralHall(p: PlaceSpec): FpMap {
  const key = `c|${p.seed}|${p.roomType}`;
  let m = maps.get(key);
  if (m) return m;
  const t = cathedralTex();
  const faces = 'WwBwHW';
  const wallRow = (k: number): string => `#${Array.from({ length: 8 }, (_, i) => (i % 2 === 0 ? 'C' : faces[rnd(p.seed, i + k * 13, faces.length)])).join('')}#`;
  m = buildFpMap({
    rows: ['##########', wallRow(1), '#........#', '#cccccccc A', '#........#', wallRow(2), '##########'].map((r) => r.replace(' ', '')),
    legend: { '#': { wall: t.wall }, w: { wall: t.wall }, W: { wall: t.window }, C: { wall: t.column }, B: { wall: t.banners }, H: { wall: t.hooks }, A: { wall: t.apse }, c: { floor: t.channel } },
    floor: t.floor,
    ceiling: t.ceiling,
    wallHeight: t.wallHeight,
  });
  maps.set(key, m);
  return m;
}

const biomeOf = (d: DungeonId): 'ossuary' | 'crimson_cathedral' => (d === 'crimson_cathedral' ? 'crimson_cathedral' : 'ossuary');

/** Distance fog of the place. */
export function placeFog(p: PlaceSpec): FpFog {
  return FOG[biomeOf(p.dungeon)];
}

/** The map of the place (the gore world of a fight is built on it). */
export function placeMap(p: PlaceSpec): FpMap {
  return biomeOf(p.dungeon) === 'crimson_cathedral' ? cathedralHall(p) : ossuaryHall(p);
}

export function placeCamera(_p: PlaceSpec): FpCamera {
  return HALL_CAMERA;
}

/**
 * The place staged for one frame: dressing and fixtures for the light band, framed for the game. The hero's own
 * light, enemies, gore and effects are added by the scene.
 */
export function stagePlace(p: PlaceSpec, light: number, tMs: number, _o: PlaceOptions = {}): Stage {
  const map = placeMap(p);
  const st = new Stage(map, HALL_CAMERA, light, tMs).reframe(GAME_W, GAME_H, GAME_HORIZON);
  const cathedral = biomeOf(p.dungeon) === 'crimson_cathedral';
  const s = p.seed;
  const far = 8.6;
  const N = 2.12;
  const S = 4.88;
  if (cathedral) {
    // candelabra between the columns, pews along the aisle beyond the ranks, banners from the vault
    st.fixture('candelabra', 3.5, N + 0.25, 0, { seed: s % 7, index: 0, guttering: true });
    st.fixture('candelabra', 5.5, S - 0.25, 0, { seed: (s % 5) + 2, index: 1 });
    st.fixture('candelabra', 7.5, N + 0.25, 0, { seed: (s % 3) + 4, index: 0, noLight: true });
    st.prop('pew', 6.9, S - 0.45);
    st.prop('pew', 7.7, S - 0.45);
    st.prop('censer', 4.4, 2.6, map.wallHeight - 0.2);
    st.prop('banner', 6.2, N + 0.1, 2.6);
    const moon: FpLightEx = { x: 5.5, y: 3.5, z: 2.4, radius: 5, color: LIGHT.moon, intensity: 0.7, falloff: 1.1, shadow: false };
    st.lights.push(moon);
    if (p.roomType === 'boss' || p.roomType === 'shrine') st.fixture('altar', far - 0.5, 3.5, 0, { seed: 3, index: 0, guttering: true, power: 1.2 });
  } else {
    st.sconce(3.0 + rnd(s, 1, 2), S + 0.03, 0.5, { seed: 5 });
    st.sconce(5.0 + rnd(s, 2, 2), N - 0.03, 0.5, { seed: 3 });
    st.sconce(far + 0.31, 2.5, 0.5, { seed: 7 });
    st.fixture('candle_cluster', 7.6, N + 0.2, 0, { seed: (s % 6) + 1, index: 0, guttering: true });
    st.fixture('candle_cluster', 6.6, S - 0.15, 0, { seed: (s % 4) + 3, index: 1 });
    st.prop('bone_pile', 8.2, S - 0.3);
    if (rnd(s, 3, 2)) st.prop('bone_pile', 7.4, N + 0.55, 0, { flipX: true });
    st.prop('coffin_upright', 8.75, N + 0.4, 0, { seed: (s % 3) + 1 });
    if (rnd(s, 4, 2)) st.prop('gibbet', 7.3, S - 0.5, map.wallHeight);
    st.prop('chain', 4.2 + rnd(s, 5, 2), S - 0.3, map.wallHeight);
    if (rnd(s, 6, 3) === 0) st.prop('coffin_lying', 6.0, N + 0.3, 0, { seed: 2 });
    st.prop('skull', 2.6, S - 0.25, 0, { seed: (s % 4) + 1 });
  }

  // what the room is for stands on the axis, three cells in (the fight rooms keep the lane free)
  const cx = HALL_CAMERA.x + 2.6;
  const cy = 3.5;
  switch (p.roomType) {
    case 'treasure':
      st.prop(p.opened ? 'chest_open' : 'chest', cx, cy);
      if (p.opened) {
        const glow: FpLightEx = { x: cx - 0.1, y: cy, z: 0.5, radius: 2.2, color: [1.25, 0.98, 0.5], intensity: 1.1, flicker: 0.05, seed: 4, falloff: 1.5 };
        st.lights.push(glow);
        st.prop('coin_pile', cx - 0.42, cy + 0.5, 0, { seed: 2 });
        st.prop('coin_pile', cx - 0.36, cy - 0.55, 0, { seed: 5 });
        st.prop('chalice', cx - 0.45, cy + 0.2);
      }
      st.fixture('candle_cluster', cx + 0.1, cy - 0.7, 0, { seed: 3, index: 0, guttering: true });
      st.fixture('candle_cluster', cx + 0.05, cy + 0.72, 0, { seed: 8, index: 1 });
      break;
    case 'shrine':
      if (!cathedral) st.fixture('weeping_saint', cx + 0.2, cy, 0, { seed: 4, index: 0, guttering: true, power: p.used ? 0.5 : 0.9 });
      st.prop('blood_bowl', cx - 0.5, cy + 0.45);
      st.fixture('candle_cluster', cx - 0.2, cy - 0.65, 0, { seed: 4, index: 1, level: p.used ? 0 : undefined });
      st.fixture('candle_cluster', cx - 0.15, cy + 0.85, 0, { seed: 6, index: 0 });
      break;
    case 'rest':
      st.flame('campfire', cx - 0.4, cy - 0.1, 0, { seed: 5, pot: true, power: p.used ? 1.2 : 2.0, reach: 0.8, level: p.used ? 0.6 : 1 });
      st.prop('bedroll', cx + 0.2, cy + 0.9);
      st.prop('ration', cx - 0.3, cy + 0.55);
      break;
    case 'curio':
    case 'event':
      st.prop(p.used ? 'coffin_broken' : 'coffin_lying', cx + 0.1, cy, 0, { seed: (s % 3) + 1 });
      st.fixture('candle_cluster', cx - 0.3, cy - 0.7, 0, { seed: 5, index: 0, guttering: true });
      st.prop('skull', cx - 0.5, cy + 0.5, 0, { seed: 3 });
      break;
    case 'trap':
      st.prop('hook_chain', cx, cy - 0.5, map.wallHeight, { seed: 2 });
      st.prop('hook_chain', cx + 0.6, cy + 0.5, map.wallHeight, { seed: 4 });
      if (p.sprung) st.prop('skull', cx - 0.2, cy + 0.2, 0, { seed: 6 });
      break;
    case 'merchant':
      st.prop('chest', cx + 0.3, cy - 0.6);
      st.fixture('candle_cluster', cx, cy + 0.6, 0, { seed: 2, index: 0, guttering: true, power: 1.2 });
      st.prop('chalice', cx - 0.2, cy - 0.2);
      break;
    default:
      break;
  }
  st.fog({ x0: 3.2, y0: 2.2, x1: 8.6, y1: 4.8 }, cathedral ? 4 : 5, 33 + (s % 9), { strength: 0.85 });
  return st;
}
