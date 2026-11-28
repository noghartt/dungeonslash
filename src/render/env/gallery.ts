// Gallery entries of the environments (group `env`).

import type { GalleryEntry } from '../pixel/gallery-types';
import { PixelBuffer } from '../pixel/buffer';
import { putBuffer } from '../pixel/canvas';
import { shade } from '../pixel/post';
import { HERO_EMISSIVE, HERO_SIZE, renderHero } from '../pixel/styleframe/hero';
import { SKELETON_EMISSIVE, SKELETON_SIZE, renderSkeleton } from '../pixel/styleframe/skeleton-soldier';
import type { RoomType } from '../../data/ids';
import { createBackdrop } from './backdrops';
import type { BackdropFrame, BackdropSpec } from './room';
import { contactShadow } from './draw';
import { ROOM_H, ROOM_W, SLOTS, STAGE } from './stage';

const COMBAT: readonly RoomType[] = ['combat', 'elite', 'boss'];

/** Stand-in cast on the shared staging: the hunter at home, skeletons in the ranks (combat rooms). */
function cast(f: BackdropFrame, roomType: RoomType): void {
  const y = STAGE.floorY;
  const t = f.t;
  const [ox, oy] = SKELETON_SIZE.origin;
  if (COMBAT.includes(roomType)) {
    const ranks = roomType === 'boss' ? [] : SLOTS.ranks;
    for (const x of ranks) contactShadow(f.g, x, y, 17);
    ranks.forEach((x, i) => f.put(i === 3 ? shade(renderSkeleton('idle', t + 900), -1) : renderSkeleton('idle', t + i * 300), x - ox, y - oy, SKELETON_EMISSIVE));
  }
  const hx = SLOTS.heroHome;
  contactShadow(f.g, hx + 2, y, 22);
  f.put(renderHero('idle', t), hx - HERO_SIZE.origin[0], y - HERO_SIZE.origin[1], HERO_EMISSIVE);
  f.addHeroLight(hx + 14, y - 40);
}

function roomEntry(id: string, spec: BackdropSpec, label: string, light = 100): GalleryEntry {
  return {
    id,
    group: 'env',
    w: ROOM_W,
    h: ROOM_H,
    scale: 2,
    animated: true,
    label,
    draw(ctx, t) {
      const bd = createBackdrop(spec);
      putBuffer(ctx, bd.render(t, { light, compose: (f) => cast(f, spec.roomType) }));
    },
  };
}

/** Three frames stacked: light 100 / 40 / 0. */
function lightsEntry(id: string, spec: BackdropSpec, label: string): GalleryEntry {
  return {
    id,
    group: 'env',
    w: ROOM_W,
    h: ROOM_H * 3,
    scale: 1,
    animated: false,
    label,
    draw(ctx, t) {
      const bd = createBackdrop(spec);
      const out = new PixelBuffer(ROOM_W, ROOM_H * 3);
      [100, 40, 0].forEach((light, i) => out.blit(bd.render(t, { light, compose: (f) => cast(f, spec.roomType) }), 0, i * ROOM_H));
      putBuffer(ctx, out);
    },
  };
}

export const galleryEntries: GalleryEntry[] = [
  roomEntry('ossuary_combat_v0', { dungeon: 'ossuary', roomType: 'combat', variant: 0, seed: 1 }, 'ossuary combat, variant 0'),
  roomEntry('ossuary_combat_v1', { dungeon: 'ossuary', roomType: 'combat', variant: 1, seed: 2 }, 'ossuary combat, variant 1'),
  roomEntry('ossuary_combat_v2', { dungeon: 'ossuary', roomType: 'combat', variant: 2, seed: 3 }, 'ossuary combat, variant 2'),
  roomEntry('ossuary_combat_v3', { dungeon: 'ossuary', roomType: 'combat', variant: 3, seed: 4 }, 'ossuary combat, variant 3'),
  roomEntry('ossuary_boss_bone_warden', { dungeon: 'ossuary', roomType: 'boss', boss: 'bone_warden' }, 'bone warden arena'),
  roomEntry('ossuary_boss_rat_mother', { dungeon: 'ossuary', roomType: 'boss', boss: 'rat_mother' }, 'rat mother arena'),
  roomEntry('ossuary_boss_choir_of_teeth', { dungeon: 'ossuary', roomType: 'boss', boss: 'choir_of_teeth' }, 'choir of teeth arena'),
  roomEntry('cathedral_combat_v0', { dungeon: 'crimson_cathedral', roomType: 'combat', variant: 0, seed: 1 }, 'cathedral nave'),
  roomEntry('cathedral_combat_v1', { dungeon: 'crimson_cathedral', roomType: 'combat', variant: 1, seed: 2 }, 'cathedral side chapel'),
  roomEntry('cathedral_combat_v2', { dungeon: 'crimson_cathedral', roomType: 'combat', variant: 2, seed: 3 }, 'cathedral choir'),
  roomEntry('cathedral_combat_v3', { dungeon: 'crimson_cathedral', roomType: 'combat', variant: 3, seed: 4 }, 'cathedral baptistery'),
  roomEntry('cathedral_boss_vicar_sanguis', { dungeon: 'crimson_cathedral', roomType: 'boss', boss: 'vicar_sanguis' }, 'vicar sanguis arena'),
  roomEntry('cathedral_boss_bleeding_saint', { dungeon: 'crimson_cathedral', roomType: 'boss', boss: 'bleeding_saint' }, 'bleeding saint arena'),
  roomEntry('cathedral_boss_red_bride', { dungeon: 'crimson_cathedral', roomType: 'boss', boss: 'red_bride' }, 'red bride arena'),
  lightsEntry('ossuary_combat_v0_lights', { dungeon: 'ossuary', roomType: 'combat', variant: 0, seed: 1 }, 'light 100 / 40 / 0'),
];
