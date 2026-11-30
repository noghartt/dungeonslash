/**
 * Which place the first-person scenes show for the game state, and its staging for one frame.
 *
 * ADAPTER. The scenes ask `placeOf(state)` for a `PlaceSpec` and `stagePlace(spec, light, tMs, o)` for a `Stage`
 * (fp/scenes/kit) already framed for the game (640 × 360): map, camera, dressing, fixtures lit for the light band,
 * fog. They then add what is theirs: the hero's light, enemies, gore, effects. Behind it sits the room atlas of
 * fp/scenes/rooms-atlas.ts (owner: env): `stagePlace(biome, room, light, tMs, state)`, one diorama per room type
 * and dungeon.
 */
import { bossForDepth } from '../../../data/dungeons';
import type { DungeonId, GoreLevel, RoomType } from '../../../data/ids';
import type { GameState } from '../../../sim/types';
import type { RGB } from '../../pixel/light';
import type { FpCamera, FpFog, FpMap } from '../../fp/core';
import type { Stage } from '../../fp/scenes/kit';
import { PLACE_BIOMES, PLACE_CAMERA, placeFog as atlasFog, stagePlace as atlasPlace, type PlaceBiome, type PlaceState } from '../../fp/scenes/rooms-atlas';
import { GAME_H, GAME_HORIZON, GAME_W } from './frame';
import { v2Backdrop } from '../../v2/cels';
import { stageV2Ambient } from './v2-ambient';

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
  /**
   * A fight is (or may be) staged here: the floor down the middle is kept free for the battle fan (RANK_DIST /
   * RANK_LANE) and the room's dressing stands beyond it. Rooms without a fight bring their centrepiece close.
   */
  lane?: boolean;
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
  // the room looks the same before, during and after its fight
  spec.lane = !!room?.combat || FIGHT_ROOMS.has(roomType) || (d?.type === 'treasure' && d.mimic && d.mimicRevealed);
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
  return `${p.dungeon}|${p.roomType}|${p.depth}|${p.variant}|${p.seed}|${p.opened ? 1 : 0}${p.used ? 1 : 0}${p.sprung ? 1 : 0}${p.cleared ? 1 : 0}${p.lane ? 1 : 0}|${p.curio ?? ''}|${p.boss ?? ''}`;
}

export interface PlaceOptions {
  /** colour of the light the hero carries (fixtures may answer it) */
  heroColor?: RGB;
  /** how much old blood lies about, 0..1 (default: what the room's state says, see `placeGore`) */
  gore?: number;
  /** the player's gore setting: `off` stages no blood at all, `reduced` half of it (default full) */
  goreLevel?: GoreLevel;
}

/** The old blood a place is staged with, 0..1: a room where a fight was won is bloodied; the gore setting scales it. */
export function placeGore(p: PlaceSpec, level: GoreLevel = 'full', amount: number = p.cleared ? 0.5 : 0): number {
  return level === 'off' ? 0 : level === 'reduced' ? amount * 0.5 : amount;
}

const biomeOf = (d: DungeonId): PlaceBiome => ((PLACE_BIOMES as readonly string[]).includes(d) ? (d as PlaceBiome) : 'ossuary');

/** Rooms where a fight is staged. */
const FIGHT_ROOMS: ReadonlySet<RoomType> = new Set<RoomType>(['combat', 'elite', 'boss']);
/** The lane the fan stands in: this far ahead of the camera, this far to either side of its axis (cells). */
export const LANE = { ahead: 5.2, side: 0.95 } as const;

/** Distance fog of the place. */
export function placeFog(p: PlaceSpec): FpFog {
  return atlasFog(biomeOf(p.dungeon));
}

/** Where the hero stands in a place and where they look, framed for the game. */
export function placeCamera(_p: PlaceSpec): FpCamera {
  return { ...PLACE_CAMERA, horizon: GAME_HORIZON, cx: GAME_W / 2 };
}

function atlasState(p: PlaceSpec, o: PlaceOptions): PlaceState {
  const detail: NonNullable<PlaceState['detail']> = {};
  if (p.opened !== undefined) detail.opened = p.opened;
  if (p.used !== undefined) detail.used = p.used;
  if (p.sprung !== undefined) detail.sprung = p.sprung;
  if (p.cleared !== undefined) detail.cleared = p.cleared;
  if (p.boss !== undefined) detail.boss = p.boss;
  if (p.curio !== undefined) detail.curio = p.curio;
  return {
    seed: p.seed,
    variant: p.variant,
    detail,
    // the scene adds the light of what the hero really carries
    heroLight: false,
    combatLane: p.lane === true,
    ...(o.heroColor ? { heroColor: o.heroColor } : {}),
    gore: placeGore(p, o.goreLevel, o.gore),
  };
}

/** The map of the place (the gore world of a fight is built on it). */
export function placeMap(p: PlaceSpec): FpMap {
  return atlasPlace(biomeOf(p.dungeon), p.roomType, 50, 0, atlasState(p, {})).map;
}

let lastAmbient = { shafts: 0, glares: 0, sprites: 0 };
/** What the v2 ambience staged in the last `stagePlace` (tools, e2e): shafts of light, glares, sprites of the pack. */
export function placeAmbient(): { shafts: number; glares: number; sprites: number } {
  return { ...lastAmbient };
}

/**
 * The place staged for one frame: dressing and fixtures for the light band, framed for the game. The hero's own
 * light, enemies, gore and effects are added by the scene.
 */
export function stagePlace(p: PlaceSpec, light: number, tMs: number, o: PlaceOptions = {}): Stage {
  const st = atlasPlace(biomeOf(p.dungeon), p.roomType, light, tMs, atlasState(p, o)).reframe(GAME_W, GAME_H, GAME_HORIZON);
  // assets v2 (ADR 0036): the dungeon's painted vista behind its openings, when the pack has one (`backdrop` in
  // its env.json, or `backdrops/<dungeon>.png`); the textures and props of the place are replaced one by one
  // behind fp/env (`ossuaryTextures`, `renderProp`) and need nothing here
  st.backdrop = v2Backdrop(biomeOf(p.dungeon));
  // … and the air of the place: shafts of light through its openings, the glare of its fires, embers, smoke, dust
  lastAmbient = stageV2Ambient(st, { dungeon: biomeOf(p.dungeon), seed: p.seed, light, lane: p.lane === true });
  return st;
}
