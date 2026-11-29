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

/** Every sim creature at rank 3 in idle; stand-ins are labelled with what draws them. */
function bestiary(): GalleryEntry {
  const ids = FP_CREATURE_IDS;
  const cols = 8;
  const cell = 100;
  const rowH = 176;
  const rows = Math.ceil(ids.length / cols);
  const w = cols * cell + 8;
  const h = rows * rowH + 6;
  return {
    id: 'bestiary_rank3',
    group: 'actors',
    w,
    h,
    scale: 2,
    animated: true,
    label: `every sim creature through renderFpActor at rank 3 (${ids.length} ids, ${FP_ENEMY_IDS.length} billboards drawn by their shards; a ">" label = drawn by a stand-in until its shard lands it)`,
    draw: (ctx, tMs) => {
      const g = new PixelBuffer(w, h).clear(BG);
      ids.forEach((id, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const floor = row * rowH + 156;
        g.fillRect(col * cell + 4, floor, cell - 2, 18, FLOOR);
        const sp = renderFpActor(id, { rank: 2, pose: 'idle', tMs });
        g.blit(sp.buf, col * cell + 4 + Math.round(cell / 2) - sp.ox, floor - sp.oy);
        const by = fpBillboardOf(id);
        const stand = by !== id && FP_ENEMY_STAND_IN[id];
        drawText(g, id.toUpperCase().slice(0, 22), col * cell + 5, floor + 3, stand ? PAL.gold[4]! : PAL.stone[7]!);
        if (stand) drawText(g, `>${by.toUpperCase()}`.slice(0, 22), col * cell + 5, floor + 10, PAL.gold[3]!);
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
