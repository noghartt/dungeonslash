// Catalog entries (group `enemies`) for the Ossuary first-person enemy billboards: per enemy and state a line-up
// of the 4 natively generated rank sizes on a floor line, rank-1 close-ups of the best frames, and the gibs.

import { PixelBuffer } from '../../../pixel/buffer';
import { putBuffer } from '../../../pixel/canvas';
import { drawText } from '../../../pixel/font';
import { PAL, shiftColor } from '../../../pixel/palette';
import type { GalleryEntry } from '../../../pixel/gallery-types';
import { RANK_PX_PER_UNIT, type FpSprite } from '../../types';
import { FP_ENEMY_STATES, FP_RANKS, renderFpEnemy, renderFpGib, type FpEnemyState, type FpRank, type OssuaryEnemyId } from './index';

/** Line-up extents per enemy in design units (1/100 world unit): left, right, up, down of the origin. */
const EXTENT: Record<OssuaryEnemyId, readonly [number, number, number, number]> = {
  skeleton_soldier: [37, 37, 89, 6],
  ghoul: [43, 41, 76, 6],
  bone_rat_swarm: [69, 65, 34, 9],
};

const GAP = 10;
const LABEL = 9;

interface Layout {
  w: number;
  h: number;
  floor: number;
  /** origin x per rank */
  xs: number[];
}

function lineupLayout(id: OssuaryEnemyId): Layout {
  const [l, r, u, d] = EXTENT[id];
  const s0 = RANK_PX_PER_UNIT[0] / 100;
  const xs: number[] = [];
  let x = GAP;
  for (const rank of FP_RANKS) {
    const s = RANK_PX_PER_UNIT[rank] / 100;
    xs.push(Math.round(x + l * s));
    x += (l + r) * s + GAP;
  }
  const floor = Math.ceil(u * s0) + 6;
  return { w: Math.ceil(x), h: floor + Math.ceil(d * s0) + LABEL + 2, floor, xs };
}

function stage(w: number, h: number, floor: number): PixelBuffer {
  const g = new PixelBuffer(w, h).clear(PAL.stone[2]!);
  g.fillRect(0, floor, w, h - floor, PAL.stone[1]!);
  g.hline(0, w - 1, floor, PAL.stone[3]!);
  return g;
}

function place(g: PixelBuffer, sp: FpSprite, x: number, floor: number): void {
  g.blit(sp.buf, x - sp.ox, floor - sp.oy);
}

const STATE_NOTE: Record<FpEnemyState, string> = {
  idle: 'idle loop, 10 fps',
  hit: 'hit: bone-white flash eating in from the rim + recoil (t = time since the blow)',
  severed_arm: 'severed arm',
  decapitated: 'decapitated',
  eye_gouged: 'eye gouged',
  dead: 'dead heap',
};

const SWARM_NOTE: Partial<Record<FpEnemyState, string>> = {
  severed_arm: 'severed: one rat cut in half',
  decapitated: 'decapitated: one rat headless',
  eye_gouged: 'eye gouged: the front rat',
  dead: 'dead: scattered corpses',
};

function lineupEntry(id: OssuaryEnemyId, state: FpEnemyState): GalleryEntry {
  const L = lineupLayout(id);
  return {
    id: `${id}_${state}`,
    group: 'enemies',
    w: L.w,
    h: L.h,
    scale: 2,
    animated: state !== 'dead',
    label: `${id} · ${(id === 'bone_rat_swarm' && SWARM_NOTE[state]) || STATE_NOTE[state]} · ranks 1–4 generated natively at ${RANK_PX_PER_UNIT.map((p) => Math.round(p)).join(' / ')} px per unit`,
    draw: (ctx, tMs) => {
      const g = stage(L.w, L.h, L.floor);
      FP_RANKS.forEach((rank, i) => {
        place(g, renderFpEnemy(id, { rank, state, tMs }), L.xs[i]!, L.floor);
        drawText(g, `R${rank + 1}`, L.xs[i]! - 4, L.h - LABEL + 2, PAL.stone[6]!);
      });
      putBuffer(ctx, g);
    },
  };
}

function closeupEntry(id: OssuaryEnemyId, state: FpEnemyState, rank: FpRank = 0): GalleryEntry {
  const [l, r, u, d] = EXTENT[id];
  const s = RANK_PX_PER_UNIT[rank] / 100;
  const w = Math.ceil((l + r) * s) + 8;
  const floor = Math.ceil(u * s) + 4;
  const h = floor + Math.ceil(d * s) + 3;
  const ox = Math.round(4 + l * s);
  return {
    id: `${id}_${state}_rank1`,
    group: 'enemies',
    w,
    h,
    scale: 3,
    animated: state !== 'dead',
    label: `${id} ${state} at rank 1 (${Math.round(RANK_PX_PER_UNIT[rank])} px per unit), full albedo`,
    draw: (ctx, tMs) => {
      const g = stage(w, h, floor);
      place(g, renderFpEnemy(id, { rank, state, tMs }), ox, floor);
      putBuffer(ctx, g);
    },
  };
}

function gibEntry(id: OssuaryEnemyId): GalleryEntry {
  // rows: heads at rank 1 in 8 rotations, arms at rank 1 in 8 rotations, then both at ranks 2–4 (rot 0)
  const cell = (part: 'head' | 'arm', rank: FpRank) => {
    let m = 0;
    for (let r = 0; r < 8; r++) {
      const sp = renderFpGib(id, part, rank, r);
      m = Math.max(m, sp.buf.w, sp.buf.h);
    }
    return m;
  };
  const ch = cell('head', 0);
  const ca = cell('arm', 0);
  const w = 8 * (Math.max(ch, ca) + 4) + 4;
  const h = ch + ca + Math.ceil(Math.max(ch, ca) * 0.6) + 20;
  return {
    id: `${id}_gibs`,
    group: 'enemies',
    w,
    h,
    scale: 2,
    label: `${id} gibs: head and arm (severed part) in 8 native 45° rotations at rank 1, then ranks 2–4 — renderFpGib(id, part, rank, rot)`,
    draw: (ctx) => {
      const g = new PixelBuffer(w, h).clear(PAL.stone[2]!);
      const step = Math.max(ch, ca) + 4;
      const row = (part: 'head' | 'arm', y: number, c: number) => {
        for (let r = 0; r < 8; r++) {
          const sp = renderFpGib(id, part, 0, r);
          g.blit(sp.buf, 4 + r * step + Math.round(c / 2) - sp.ox, y + Math.round(c / 2) - sp.oy);
        }
      };
      row('head', 4, ch);
      row('arm', 8 + ch, ca);
      let x = 4;
      const y0 = 12 + ch + ca;
      for (const part of ['head', 'arm'] as const) {
        for (const rank of [1, 2, 3] as const) {
          const sp = renderFpGib(id, part, rank, 0);
          g.blit(sp.buf, x, y0);
          x += sp.buf.w + 6;
        }
        x += 10;
      }
      putBuffer(ctx, g);
    },
  };
}

/**
 * The line-up as it reads at light 0: albedo pushed down two ramp steps (≈ the 50 % actor light floor, cold) while
 * the emissive mask (ghost / ember / milky eye glints) stays unlit — checks that the eyes carry the fight in the dark.
 */
function pitchBlackEntry(id: OssuaryEnemyId): GalleryEntry {
  const L = lineupLayout(id);
  return {
    id: `${id}_pitch_black`,
    group: 'enemies',
    w: L.w,
    h: L.h,
    scale: 2,
    animated: true,
    label: `${id} at light 0: albedo two steps down (the actor light floor), emissive eyes unlit (FpSprite.emissive)`,
    draw: (ctx, tMs) => {
      const g = new PixelBuffer(L.w, L.h).clear(PAL.stone[1]!);
      g.fillRect(0, L.floor, L.w, L.h - L.floor, PAL.stone[0]!);
      FP_RANKS.forEach((rank, i) => {
        const sp = renderFpEnemy(id, { rank, state: 'idle', tMs });
        const em = sp.emissive;
        g.blit(sp.buf, L.xs[i]! - sp.ox, L.floor - sp.oy, {
          map: (c, x, y) => {
            const sx = x - (L.xs[i]! - sp.ox);
            const sy = y - (L.floor - sp.oy);
            return em && em[sy * sp.buf.w + sx] ? c : shiftColor(c, -2);
          },
        });
        drawText(g, `R${rank + 1}`, L.xs[i]! - 4, L.h - LABEL + 2, PAL.stone[4]!);
      });
      putBuffer(ctx, g);
    },
  };
}

const CLOSEUPS: Record<OssuaryEnemyId, readonly FpEnemyState[]> = {
  skeleton_soldier: ['idle', 'severed_arm', 'decapitated', 'eye_gouged'],
  ghoul: ['idle', 'severed_arm', 'decapitated', 'eye_gouged'],
  bone_rat_swarm: ['idle', 'severed_arm', 'eye_gouged'],
};

const IDS: readonly OssuaryEnemyId[] = ['skeleton_soldier', 'ghoul', 'bone_rat_swarm'];

export const fpCatalogEntries: GalleryEntry[] = IDS.flatMap((id) => [
  ...FP_ENEMY_STATES.map((state) => lineupEntry(id, state)),
  ...CLOSEUPS[id].map((state) => closeupEntry(id, state)),
  gibEntry(id),
  pitchBlackEntry(id),
]);
