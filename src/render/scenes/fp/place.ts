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
import type { DungeonId, RoomType } from '../../../data/ids';
import type { GameState } from '../../../sim/types';
import type { RGB } from '../../pixel/light';
import type { FpCamera, FpFog, FpLightEx, FpMap } from '../../fp/core';
import type { Stage } from '../../fp/scenes/kit';
import { PLACE_BIOMES, PLACE_CAMERA, placeFog as atlasFog, stagePlace as atlasPlace, type PlaceBiome } from '../../fp/scenes/rooms-atlas';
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

const biomeOf = (d: DungeonId): PlaceBiome => (PLACE_BIOMES as readonly string[]).includes(d) ? (d as PlaceBiome) : 'ossuary';

/** Rooms where a fight is staged: the battle fan (RANK_DIST / RANK_LANE) needs the floor down the middle. */
const FIGHT_ROOMS: ReadonlySet<RoomType> = new Set<RoomType>(['combat', 'elite', 'boss']);
/** The lane the fan stands in: this far ahead of the camera, this far to either side of its axis (cells). */
export const LANE = { ahead: 5.3, side: 0.95 } as const;

/** Distance fog of the place. */
export function placeFog(p: PlaceSpec): FpFog {
  return atlasFog(biomeOf(p.dungeon));
}

/** Where the hero stands in a place and where they look, framed for the game. */
export function placeCamera(_p: PlaceSpec): FpCamera {
  return { ...PLACE_CAMERA, horizon: GAME_HORIZON, cx: GAME_W / 2 };
}

const maps = new Map<string, FpMap>();

/** The map of the place (the gore world of a fight is built on it). */
export function placeMap(p: PlaceSpec): FpMap {
  const key = `${biomeOf(p.dungeon)}|${p.roomType}`;
  let m = maps.get(key);
  if (!m) {
    m = atlasPlace(biomeOf(p.dungeon), p.roomType, 50, 0).map;
    maps.set(key, m);
  }
  return m;
}

/**
 * The place staged for one frame: dressing and fixtures for the light band, framed for the game. The hero's own
 * light, enemies, gore and effects are added by the scene.
 *
 * Two things the atlas does for its catalog frames are undone here, because in the game they are the scene's:
 * its stand-in hero light (the scene adds the light of what the hero really carries), and, in rooms where a fight
 * is staged, floor dressing that stands in the lane of the battle fan.
 */
export function stagePlace(p: PlaceSpec, light: number, tMs: number, o: PlaceOptions = {}): Stage {
  const st = atlasPlace(biomeOf(p.dungeon), p.roomType, light, tMs, { ...(o.heroColor ? { heroColor: o.heroColor } : {}), gore: o.gore ?? (p.cleared ? 0.5 : 0) });
  // the atlas's hero light is the first light it pushes (none at light 0)
  if (light > 0 && st.lights.length > 0 && (st.lights[0] as FpLightEx).shadow === false && st.lights[0]!.seed === 7) st.lights.shift();
  st.reframe(GAME_W, GAME_H, GAME_HORIZON);
  if (FIGHT_ROOMS.has(p.roomType)) {
    const cam = st.camera;
    const fx = Math.cos(cam.angle);
    const fy = Math.sin(cam.angle);
    for (let i = st.sprites.length - 1; i >= 0; i--) {
      const b = st.sprites[i]!;
      // fog wisps drift through; what hangs from the vault or spans the hall as an arch stays
      if (b.alpha !== undefined || (b.z ?? 0) > 0.45) continue;
      const ahead = (b.x - cam.x) * fx + (b.y - cam.y) * fy;
      const side = Math.abs(-(b.x - cam.x) * fy + (b.y - cam.y) * fx);
      const halfWidth = (Math.max(b.sprite.ox, b.sprite.buf.w - b.sprite.ox) / b.sprite.pxPerUnit) * (b.scale ?? 1);
      if (ahead > 0.4 && ahead < LANE.ahead && side < LANE.side && halfWidth < 1.2) st.sprites.splice(i, 1);
    }
  }
  return st;
}
