/**
 * The room backdrop of the expedition scenes: art-env's `createBackdrop` (src/render/env) for the run's dungeon,
 * depth and the room's type / variant / seed (curio and boss arena included). One helper so the room, aftermath
 * and death scenes ask for the same room the battle scene shows.
 */
import { bossForDepth } from '../../../data/dungeons';
import type { BossId } from '../../../data/ids';
import { createBackdrop } from '../../env';
import type { Backdrop, BackdropSpec } from '../../env';
import type { GameState } from '../../../sim/types';

/** The spec of the room the hero is in (or, between rooms, of the last room type given). */
export function backdropSpec(s: GameState, fallbackType: BackdropSpec['roomType'] = 'combat'): BackdropSpec {
  const run = s.run;
  const room = run?.room ?? null;
  const dungeon = run?.dungeon ?? 'ossuary';
  const depth = run?.depth ?? 1;
  const roomType = room?.type ?? fallbackType;
  const spec: BackdropSpec = { dungeon, roomType, depth, variant: room?.variant ?? 0, seed: room?.seed ?? run?.seed ?? 1 };
  if (room?.detail.type === 'curio') spec.curio = room.detail.curio;
  if (roomType === 'boss') {
    try {
      spec.boss = bossForDepth(dungeon, depth) as BossId;
    } catch {
      /* the arena falls back to the depth's boss inside env */
    }
  }
  return spec;
}

export function roomBackdrop(s: GameState, fallbackType?: BackdropSpec['roomType']): Backdrop {
  return createBackdrop(backdropSpec(s, fallbackType));
}
