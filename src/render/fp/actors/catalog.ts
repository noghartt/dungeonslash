// Catalog (group `actors`) of the registry door (src/render/fp/actors/index.ts): every sim creature id resolved
// through `renderFpActor` (drawn by its shard, or by its stand-in until the shard lands it), and the pure sim →
// sprite mapping played on a scripted fight (`fpBodyReduce` over CombatEvents).

import { PixelBuffer } from '../../pixel/buffer';
import { putBuffer } from '../../pixel/canvas';
import { drawText } from '../../pixel/font';
import { PAL } from '../../pixel/palette';
import type { GalleryEntry } from '../../pixel/gallery-types';
import type { CombatEvent } from '../../../sim/types';
import { FP_CREATURE_IDS, FP_ENEMY_IDS, FP_ENEMY_STAND_IN, fpBillboardOf, fpBodyReduce, renderFpActor, type FpBodyState } from './index';

const BG = PAL.night[1]!;
const FLOOR = PAL.night[0]!;

/** Every sim creature at rank 4 in idle, flowed into rows; stand-ins are labelled with what draws them. */
function bestiary(): GalleryEntry {
  const ids = FP_CREATURE_IDS;
  const W = 960;
  const gap = 10;
  const sprites = ids.map((id) => renderFpActor(id, { rank: 3, pose: 'idle', tMs: 0 }));
  // flow layout: each cell is as wide as its sprite (or its label), rows as tall as their tallest sprite
  const cells: { x: number; row: number; w: number }[] = [];
  const rowUp: number[] = [];
  const rowDown: number[] = [];
  let x = gap;
  let row = 0;
  sprites.forEach((sp, i) => {
    const w = Math.max(sp.buf.w, ids[i]!.length * 4 + 2);
    if (x + w > W - gap) {
      row++;
      x = gap;
    }
    cells.push({ x, row, w });
    rowUp[row] = Math.max(rowUp[row] ?? 0, sp.oy);
    rowDown[row] = Math.max(rowDown[row] ?? 0, sp.buf.h - sp.oy);
    x += w + gap;
  });
  const rowY: number[] = [];
  let y = 6;
  for (let r = 0; r <= row; r++) {
    rowY.push(y + rowUp[r]!);
    y += rowUp[r]! + rowDown[r]! + 22;
  }
  const h = y;
  return {
    id: 'bestiary_rank4',
    group: 'actors',
    w: W,
    h,
    scale: 2,
    animated: true,
    label: `every sim creature through renderFpActor at rank 4 (${ids.length} ids, ${FP_ENEMY_IDS.length} billboards drawn by their shards — size-2 bosses at their real size; a ">" label = drawn by a stand-in until its shard lands it)`,
    draw: (ctx, tMs) => {
      const g = new PixelBuffer(W, h).clear(BG);
      ids.forEach((id, i) => {
        const c = cells[i]!;
        const floor = rowY[c.row]!;
        g.fillRect(c.x - 2, floor, c.w + 4, 4, FLOOR);
        const sp = renderFpActor(id, { rank: 3, pose: 'idle', tMs });
        g.blit(sp.buf, c.x + Math.round((c.w - sp.buf.w) / 2), floor - sp.oy);
        const by = fpBillboardOf(id);
        const stand = by !== id && FP_ENEMY_STAND_IN[id];
        drawText(g, id.toUpperCase(), c.x, floor + 6, stand ? PAL.gold[4]! : PAL.stone[7]!);
        if (stand) drawText(g, `>${by.toUpperCase()}`, c.x, floor + 13, PAL.gold[3]!);
      });
      putBuffer(ctx, g);
    },
  };
}

/** A scripted fight against a fishman, folded event by event into the body state, one sprite per step. */
function scriptedFight(): GalleryEntry {
  const T = 'e1';
  const evs: [string, CombatEvent | null][] = [
    ['start', null],
    ['arm L mangled', { type: 'partDamaged', target: T, part: 'armL', hp: 0, maxHp: 6, condition: 'mangled', previous: 'ok' }],
    ['bleed', { type: 'statusApplied', target: T, status: 'bleed', severity: 'heavy', duration: 3, stacks: 1 }],
    ['arm L severed', { type: 'dismember', target: T, part: 'armL', role: 'arm', kind: 'sever', intensity: 2 }],
    ['eye lost', { type: 'wound', target: T, wound: 'eyeLost', part: 'head' }],
    ['head 30%', { type: 'partDamaged', target: T, part: 'head', hp: 2, maxHp: 7, condition: 'ok', previous: 'ok' }],
    ['leg R severed', { type: 'dismember', target: T, part: 'legR', role: 'leg', kind: 'sever', intensity: 2 }],
    ['torso 20%', { type: 'partDamaged', target: T, part: 'torso', hp: 3, maxHp: 18, condition: 'ok', previous: 'ok' }],
  ];
  const bodies: FpBodyState[] = [];
  let b: FpBodyState = {};
  for (const [, ev] of evs) {
    if (ev) b = fpBodyReduce(b, ev);
    bodies.push(b);
  }
  const cell = 96;
  const w = evs.length * cell + 8;
  const h = 150;
  return {
    id: 'sim_to_sprite_fishman',
    group: 'actors',
    w,
    h,
    scale: 2,
    animated: true,
    label: 'fpBodyReduce(body, CombatEvent) on a scripted fight: partDamaged → mangled, bleed, dismember (sever), wound eyeLost, head ≤ 35 % → jaw torn, leg severed → kneel, torso ≤ 30 % → disembowelled',
    draw: (ctx, tMs) => {
      const g = new PixelBuffer(w, h).clear(BG);
      g.fillRect(0, 128, w, h - 128, FLOOR);
      evs.forEach(([label], i) => {
        const sp = renderFpActor('fishman', { rank: 2, pose: 'idle', tMs, body: bodies[i] });
        g.blit(sp.buf, 4 + i * cell + Math.round(cell / 2) - sp.ox, 128 - sp.oy);
        drawText(g, label.toUpperCase(), 6 + i * cell, 136, PAL.stone[7]!);
      });
      putBuffer(ctx, g);
    },
  };
}

export const fpCatalogEntries: GalleryEntry[] = [bestiary(), scriptedFight()];
