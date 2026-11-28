// Gallery entries of the art toolkit: palette, toolkit demos and the style frame.

import type { GalleryEntry } from './gallery-types';
import { PixelBuffer } from './buffer';
import { putBuffer } from './canvas';
import { drawText, textWidth } from './font';
import { INK, PAL, RAMPS, RAMP_NAMES } from './palette';
import { LIGHT } from './light';
import { relightColor } from './relight';
import { HERO_SIZE, renderHero } from './styleframe/hero';
import { SKELETON_SIZE, renderSkeleton, renderSkeletonGib } from './styleframe/skeleton-soldier';
import { ROOM_H, ROOM_W, renderOssuary, type RoomOptions } from './styleframe/ossuary';
import { toolkitEntries } from './gallery-toolkit';

function paletteSheet(): PixelBuffer {
  const sw = 26;
  const sh = 12;
  const left = 40;
  const rowH = sh + 10;
  const w = left + 11 * (sw + 2) + 6;
  const h = 14 + RAMP_NAMES.length * rowH + 4;
  const g = new PixelBuffer(w, h).clear(PAL.stone[1]!);
  drawText(g, 'MASTER PALETTE', 6, 4, PAL.bone[6]!);
  RAMP_NAMES.forEach((name, row) => {
    const y = 14 + row * rowH;
    drawText(g, name.toUpperCase(), 6, y + 3, PAL.bone[5]!);
    RAMPS[name].forEach((hex, i) => {
      const x = left + i * (sw + 2);
      const c = PAL[name][i]!;
      g.fillRect(x, y, sw, sh, c);
      g.strokeRect(x - 1, y - 1, sw + 2, sh + 2, INK);
      drawText(g, String(i), x + 1, y + 1, i < PAL[name].length / 2 ? PAL.bone[5]! : INK);
      const label = hex.slice(1).toUpperCase();
      drawText(g, label, x + Math.floor((sw - textWidth(label)) / 2), y + sh + 2, PAL.stone[7]!);
    });
  });
  return g;
}

const LIT_LEVELS: [string, readonly [number, number, number]][] = (() => {
  const amb = [0.11, 0.1, 0.17] as const;
  const add = (f: number, c: readonly number[]) => [amb[0] + c[0]! * f, amb[1] + c[1]! * f, amb[2] + c[2]! * f] as const;
  return [
    ['AMBIENT', amb],
    ['TORCH 1/4', add(0.25, LIGHT.torch)],
    ['TORCH 1/2', add(0.5, LIGHT.torch)],
    ['TORCH 3/4', add(0.75, LIGHT.torch)],
    ['TORCH FULL', add(1.2, LIGHT.torch)],
    ['MOON', add(0.7, LIGHT.moon)],
    ['GHOST', add(0.8, LIGHT.ghost)],
  ];
})();

/** Each ramp under the dungeon light model (material-preserving relight, relight.ts). */
function litSheet(): PixelBuffer {
  const cw = 5;
  const colW = 11 * cw + 8;
  const left = 40;
  const w = left + LIT_LEVELS.length * colW + 4;
  const h = 16 + RAMP_NAMES.length * 10 + 4;
  const g = new PixelBuffer(w, h).clear(PAL.stone[1]!);
  LIT_LEVELS.forEach(([label], li) => drawText(g, label, left + li * colW, 4, PAL.bone[5]!));
  RAMP_NAMES.forEach((name, row) => {
    const y = 16 + row * 10;
    drawText(g, name.toUpperCase(), 4, y + 1, PAL.bone[5]!);
    LIT_LEVELS.forEach(([, m], li) => {
      PAL[name].forEach((c, i) => g.fillRect(left + li * colW + i * cw, y, cw, 7, relightColor(c, m[0], m[1], m[2])));
    });
  });
  return g;
}

let paletteBuf: PixelBuffer | undefined;
let litBuf: PixelBuffer | undefined;

const backdrop = (w: number, h: number): PixelBuffer => {
  const g = new PixelBuffer(w, h);
  g.fillRect(0, 0, w, h, (x, y) => (y > h - 6 ? PAL.stone[3]! : (x + y) % 2 === 0 && y > h - 10 ? PAL.stone[2]! : PAL.stone[1]!));
  return g;
};

/** Lay a severed rig subtree (gib) on the floor next to the actor: (x, floorY) = centre of its lowest edge. */
function withGib(actor: PixelBuffer, bone: 'armF' | 'head', x: number, floorY: number, angle: number): PixelBuffer {
  // a limb on the floor lies straight-ish; a head keeps its rest pose
  const gib = renderSkeletonGib(bone, bone === 'armF' ? { angles: { foreF: 0.15, handF: 0.1, weaponF: -1.25 } } : undefined);
  const step = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
  const turned = new PixelBuffer(160, 160).blitRotated(gib.buf, gib.pivot[0], gib.pivot[1], 80, 80, step, { flipX: true });
  const out = new PixelBuffer(actor.w, actor.h);
  const b = turned.bounds();
  if (b) out.blit(turned, Math.round(x - (b.x + b.w / 2)), floorY - (b.y + b.h - 1));
  out.blit(actor, 0, 0);
  return out;
}

function actorEntry(id: string, label: string, render: (t: number) => PixelBuffer, w: number, h: number): GalleryEntry {
  return {
    id,
    group: 'styleframe',
    w,
    h,
    scale: 4,
    animated: true,
    label,
    draw(ctx, t) {
      const g = backdrop(w, h);
      g.blit(render(t), 0, 0);
      putBuffer(ctx, g);
    },
  };
}

export const galleryEntries: GalleryEntry[] = [
  {
    id: 'master',
    group: 'palette',
    w: paletteWidth(),
    h: 14 + RAMP_NAMES.length * 22 + 4,
    scale: 3,
    label: 'ramps dark -> light, index + hex',
    draw(ctx) {
      putBuffer(ctx, (paletteBuf ??= paletteSheet()));
    },
  },
  {
    id: 'lit_ramps',
    group: 'palette',
    w: 40 + 7 * (11 * 5 + 8) + 4,
    h: 16 + RAMP_NAMES.length * 10 + 4,
    scale: 3,
    label: 'ramps under the light model (material-preserving relight)',
    draw(ctx) {
      putBuffer(ctx, (litBuf ??= litSheet()));
    },
  },
  ...toolkitEntries,
  roomEntry('ossuary_battle', 2, 'the fight, light 100: hunter takes rank 1\'s head, 4 ranks, HUD-safe stage y 16-290 (2.4 s loop)', {}),
  roomEntry('ossuary_room', 2, 'exploring, light 100: the hunter alone among the remains', { scene: 'explore' }),
  roomEntry('ossuary_battle_light40', 1, 'the fight at light 40 (shadowy): smaller hero light, dimmer sconces, half the candles', { light: 40 }),
  roomEntry('ossuary_battle_light0', 1, 'the fight at light 0 (pitch-black): no hero light, unlit sconces, one guttering candle, the window; actors keep their light floor', { light: 0 }),
  roomEntry('ossuary_battle_guides', 1, 'guides: HUD-safe strips, floor line y 270, hero/rank slots, plate band', { guides: true }),
  actorEntry('hero_idle', 'hunter idle', (t) => renderHero('idle', t), HERO_SIZE.w, HERO_SIZE.h),
  actorEntry('hero_attack', 'hunter cleaver chop (loops 1.6 s)', (t) => renderHero('attack', t + 420), HERO_SIZE.w, HERO_SIZE.h),
  actorEntry('skeleton_soldier_idle', 'skeleton_soldier idle', (t) => renderSkeleton('idle', t), SKELETON_SIZE.w, SKELETON_SIZE.h),
  actorEntry('skeleton_soldier_hit', 'hit: flash + knockback (loops)', (t) => renderSkeleton('hit', t), SKELETON_SIZE.w, SKELETON_SIZE.h),
  actorEntry('skeleton_soldier_dismembered', 'sword arm severed: stump + gib on the floor', (t) => withGib(renderSkeleton('dismembered', t), 'armF', 30, 115, Math.PI / 2), SKELETON_SIZE.w, SKELETON_SIZE.h),
  actorEntry('skeleton_soldier_decapitated', 'decapitated: neck stump pulse, skull at rest', (t) => withGib(renderSkeleton('decapitated', t), 'head', 106, 115, -0.6), SKELETON_SIZE.w, SKELETON_SIZE.h),
  roomEntry('ossuary_battle_unlit', 1, 'albedo pass (before the light map)', { unlit: true }),
  roomEntry('ossuary_lightmap', 1, 'light map (stepped, dithered; debug, off-palette)', { lightOnly: true }),
];

function roomEntry(id: string, scale: number, label: string, opts: RoomOptions): GalleryEntry {
  return { id, group: 'styleframe', w: ROOM_W, h: ROOM_H, scale, animated: true, label, draw: (ctx, t) => putBuffer(ctx, renderOssuary(t, opts)) };
}

function paletteWidth(): number {
  return 40 + 11 * 28 + 6;
}
