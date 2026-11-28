// Gallery entries of the art toolkit: palette, toolkit demos and the style frame.

import type { GalleryEntry } from './gallery-types';
import { PixelBuffer } from './buffer';
import { putBuffer } from './canvas';
import { drawText, textWidth } from './font';
import { INK, PAL, RAMPS, RAMP_NAMES, rgba, quantizeColor } from './palette';
import { HERO_SIZE, renderHero } from './styleframe/hero';
import { SKELETON_SIZE, renderSkeleton, renderSkeletonGib } from './styleframe/skeleton-soldier';
import { ROOM_H, ROOM_W, renderOssuary, renderOssuaryBattle } from './styleframe/ossuary';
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

/** Each ramp under the dungeon light model: crypt ambient, three torch bands, full torch (palette-clamped). */
function litSheet(): PixelBuffer {
  const levels: [string, [number, number, number]][] = [
    ['AMBIENT', [0.13, 0.12, 0.2]],
    ['TORCH 1/4', [0.13 + 0.34, 0.12 + 0.25, 0.2 + 0.15]],
    ['TORCH 1/2', [0.13 + 0.68, 0.12 + 0.49, 0.2 + 0.31]],
    ['TORCH 3/4', [0.13 + 1.0, 0.12 + 0.74, 0.2 + 0.46]],
    ['TORCH FULL', [1.48, 1.1, 0.82]],
  ];
  const cw = 5;
  const colW = 11 * cw + 8;
  const left = 40;
  const w = left + levels.length * colW + 4;
  const h = 16 + RAMP_NAMES.length * 10 + 4;
  const g = new PixelBuffer(w, h).clear(PAL.stone[1]!);
  levels.forEach(([label], li) => drawText(g, label, left + li * colW, 4, PAL.bone[5]!));
  RAMP_NAMES.forEach((name, row) => {
    const y = 16 + row * 10;
    drawText(g, name.toUpperCase(), 4, y + 1, PAL.bone[5]!);
    levels.forEach(([, m], li) => {
      PAL[name].forEach((c, i) => {
        const r = Math.min(255, (c & 255) * m[0]);
        const gg = Math.min(255, ((c >>> 8) & 255) * m[1]);
        const b = Math.min(255, ((c >>> 16) & 255) * m[2]);
        g.fillRect(left + li * colW + i * cw, y, cw, 7, quantizeColor(rgba(r, gg, b)));
      });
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
function withGib(actor: PixelBuffer, bone: 'armF' | 'neck', x: number, floorY: number, angle: number): PixelBuffer {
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
    w: 40 + 5 * (11 * 5 + 8) + 4,
    h: 16 + RAMP_NAMES.length * 10 + 4,
    scale: 3,
    label: 'ramps x light map, palette-clamped',
    draw(ctx) {
      putBuffer(ctx, (litBuf ??= litSheet()));
    },
  },
  ...toolkitEntries,
  {
    id: 'ossuary_battle',
    group: 'styleframe',
    w: ROOM_W,
    h: ROOM_H,
    scale: 2,
    animated: true,
    label: 'BATTLE framing: hero + 4 ranks, decapitation, HUD-safe stage y 28-276 (2.4 s loop)',
    draw(ctx, t) {
      putBuffer(ctx, renderOssuaryBattle(t));
    },
  },
  {
    id: 'ossuary_room',
    group: 'styleframe',
    w: ROOM_W,
    h: ROOM_H,
    scale: 2,
    animated: true,
    label: 'ROOM framing (exploration): the whole hall, lit, fog, gore burst (2.4 s loop)',
    draw(ctx, t) {
      putBuffer(ctx, renderOssuary(t));
    },
  },
  actorEntry('hero_idle', 'hunter idle', (t) => renderHero('idle', t), HERO_SIZE.w, HERO_SIZE.h),
  actorEntry('hero_attack', 'hunter cleaver chop (loops 1.6 s)', (t) => renderHero('attack', t + 420), HERO_SIZE.w, HERO_SIZE.h),
  actorEntry('skeleton_soldier_idle', 'skeleton_soldier idle', (t) => renderSkeleton('idle', t), SKELETON_SIZE.w, SKELETON_SIZE.h),
  actorEntry('skeleton_soldier_hit', 'hit: flash + knockback (loops)', (t) => renderSkeleton('hit', t), SKELETON_SIZE.w, SKELETON_SIZE.h),
  actorEntry('skeleton_soldier_dismembered', 'sword arm severed: stump + gib on the floor', (t) => withGib(renderSkeleton('dismembered', t), 'armF', 30, 115, Math.PI / 2), SKELETON_SIZE.w, SKELETON_SIZE.h),
  actorEntry('skeleton_soldier_decapitated', 'decapitated: neck stump pulse, skull at rest', (t) => withGib(renderSkeleton('decapitated', t), 'neck', 106, 115, -0.6), SKELETON_SIZE.w, SKELETON_SIZE.h),
  {
    id: 'ossuary_battle_guides',
    group: 'styleframe',
    w: ROOM_W,
    h: ROOM_H,
    scale: 1,
    animated: true,
    label: 'battle framing guides: HUD-safe strips, floor line, hero/rank slots',
    draw(ctx, t) {
      putBuffer(ctx, renderOssuaryBattle(t, { guides: true }));
    },
  },
  {
    id: 'ossuary_room_unlit',
    group: 'styleframe',
    w: ROOM_W,
    h: ROOM_H,
    scale: 1,
    animated: true,
    label: 'albedo pass (before the light map)',
    draw(ctx, t) {
      putBuffer(ctx, renderOssuary(t, { unlit: true }));
    },
  },
  {
    id: 'ossuary_lightmap',
    group: 'styleframe',
    w: ROOM_W,
    h: ROOM_H,
    scale: 1,
    animated: true,
    label: 'light map (stepped, dithered)',
    draw(ctx, t) {
      putBuffer(ctx, renderOssuary(t, { lightOnly: true }));
    },
  },
];

function paletteWidth(): number {
  return 40 + 11 * 28 + 6;
}
